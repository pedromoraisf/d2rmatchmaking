import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';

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
const stories = Object.values(index.entries).filter((entry) => entry.type === 'story');

for (const { id } of stories) {
  test(id, async ({ page }, info) => {
    await page.goto(`/iframe.html?id=${id}&viewMode=story`);
    await page.locator('#storybook-root > *, #storybook-root').first().waitFor();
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
