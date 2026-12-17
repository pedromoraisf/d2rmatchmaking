import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// One test per story of the built Storybook (storybook-static/index.json). Run `pnpm storybook:build` first.
interface IndexEntry {
  id: string;
  type: string;
}
const index = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'storybook-static', 'index.json'), 'utf8'),
) as {
  entries: Record<string, IndexEntry>;
};

/** How long a story may take to reach its ready state; well under the test timeout, so a stuck story fails with its phase. */
const READY_MS = 20_000;

interface Ready {
  state: 'ready' | 'error';
  detail: string;
}

/**
 * Waits for the story to be rendered and its `play` function to have finished, by what Storybook's preview says about the
 * render (not by an element: a modal dialog lives in the top layer, so the story root can be empty and invisible). A story
 * that fails to render fails here with Storybook's own message; one that never gets there fails with the phase it stopped in.
 */
async function waitForStory(page: Page, id: string): Promise<void> {
  const read = (): Ready | false => {
    const preview = (window as unknown as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } })
      .__STORYBOOK_PREVIEW__;
    const phase = preview?.currentRender?.phase;
    if (document.body.classList.contains('sb-show-errordisplay')) {
      const message = document.querySelector('#error-message')?.textContent?.trim() ?? '';
      return { state: 'error', detail: message === '' ? 'Storybook shows its error display' : message };
    }
    if (phase === 'errored' || phase === 'aborted') return { state: 'error', detail: `the render ${phase}` };
    // The render phases after the play function: played, then the cleanups, then completed and finished.
    return phase === 'played' || phase === 'completed' || phase === 'finished'
      ? { state: 'ready', detail: phase }
      : false;
  };
  try {
    const result = (await (
      await page.waitForFunction(read, undefined, { timeout: READY_MS })
    ).jsonValue()) as Ready;
    if (result.state === 'error') throw new Error(`The story "${id}" did not render: ${result.detail}`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('The story "')) throw error;
    const phase = await page
      .evaluate(
        () =>
          (window as unknown as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } })
            .__STORYBOOK_PREVIEW__?.currentRender?.phase ?? 'no render (the preview did not start)',
      )
      .catch(() => 'the page is gone');
    throw new Error(
      `The story "${id}" never became ready within ${READY_MS / 1000} s: its render is at "${phase}".`,
      {
        cause: error,
      },
    );
  }
}

const stories = Object.values(index.entries).filter((entry) => entry.type === 'story');

for (const { id } of stories) {
  test(id, async ({ page }, info) => {
    await page.goto(`/iframe.html?id=${id}&viewMode=story`);
    await waitForStory(page, id);
    await page.evaluate(() => document.fonts.ready);
    // A story that needs a real hover marks its target `data-story-hover`.
    const target = page.locator('[data-story-hover]').first();
    if ((await target.count()) > 0) await target.hover();
    // Whatever the comparison says, keep the screenshot this run took (the artifact the first baselines come from).
    const actual = join(import.meta.dirname, 'actual', info.project.name, `${id}.png`);
    mkdirSync(dirname(actual), { recursive: true });
    await page.screenshot({ path: actual, animations: 'disabled', caret: 'hide' });
    const baseline = info.snapshotPath(`${id}.png`);
    // `--update-snapshots` writes the baselines (a dispatch of the workflow, after the phase merges); otherwise a missing one fails.
    if (info.config.updateSnapshots === 'none' && !existsSync(baseline)) {
      throw new Error(
        `No baseline for "${id}" (${info.project.name}). The first baselines come from the "visual-actual" artifact of the ` +
          'pull request run; see docs/engineering/design-system.md. This run saved its screenshot in visual/actual/.',
      );
    }
    await expect(page).toHaveScreenshot(`${id}.png`);
  });
}

// The guard itself: a story that cannot render fails with Storybook's own message, not a generic timeout.
test('a story that does not exist fails with a clear message', async ({ page }) => {
  await page.goto('/iframe.html?id=no-such-component--no-such-story&viewMode=story');
  await expect(waitForStory(page, 'no-such-component--no-such-story')).rejects.toThrow(
    /The story "no-such-component--no-such-story" did not render: .+/,
  );
});
