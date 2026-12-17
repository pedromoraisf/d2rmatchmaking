// The labels of the diagnostics panel (AGW-13): the lines it shows, as translation keys. This file and the panel's locale
// files are imported only by the panel module, so a production build, which never builds the panel, holds none of them
// (AGW-14, AGW-15). Counts, sizes and codes only: never a name, a text read from the game or a pixel (NFR-04).
import type { CaptureDiagnostics, Diagnostics, HotkeyPress, Label, PartyLook } from '../shared/labels.ts';
import type { CaptureMethodWord } from '../shared/labels.ts';

// The key of each capture method's name in the locale files.
const METHOD_KEYS: Record<CaptureMethodWord, string> = {
  'print-window': 'diagnostics.capture.method.printWindow',
  'graphics-capture': 'diagnostics.capture.method.graphicsCapture',
  'screen-crop': 'diagnostics.capture.method.screenCrop',
  none: 'diagnostics.capture.method.none',
};

// The remote configuration the agent runs, as a line of the diagnostics: `0` is the built-in defaults (remote-config RCF-08).
export function configLabel(version: number): Label {
  return { key: 'diagnostics.config', values: { version } };
}

// The diagnostics line with the last hotkey press the agent received, or that none came since it started.
export function lastPressLabel(press: HotkeyPress | undefined): Label {
  return { key: `diagnostics.hotkeyPress.${press ?? 'none'}` };
}

// The lines of the diagnostics section, one label each, in the order the window shows them.
export function diagnosticsLabels(diagnostics: Diagnostics): Label[] {
  return [
    { key: `diagnostics.screen.${diagnostics.screen}` },
    {
      key: 'diagnostics.frame',
      values: { width: diagnostics.frameWidth, height: diagnostics.frameHeight },
    },
    { key: 'diagnostics.cards', values: { read: diagnostics.cardsRead, settled: diagnostics.cardsSettled } },
    { key: 'diagnostics.popup', values: { found: diagnostics.popupOptionsFound } },
    ...diagnostics.rejected.map((rejected) => ({
      key: 'diagnostics.rejected',
      values: { slot: rejected.slot + 1, reason: rejected.reason },
    })),
    postLabel(diagnostics.post),
  ];
}

// The outcomes of the last character post the core publishes (`error_kind` and the two answers of `watch_screen`).
const POST_OUTCOMES = new Set([
  'not-sent',
  'ok',
  'unauthorized',
  'upgrade-required',
  'rate-limited',
  'gone',
  'pending',
  'server',
  'network',
  'invalid',
  'check-ended',
]);

// The "Last send" line: a known outcome has its own translated line; one this build does not know shows its code.
function postLabel(outcome: string): Label {
  return POST_OUTCOMES.has(outcome)
    ? { key: `diagnostics.post.${outcome}` }
    : { key: 'diagnostics.post.other', values: { outcome } };
}

// The capture lines of the diagnostics: the window size beside the frame (client) size, the frame content and the last Party
// look of the held run. Shown after the lines `diagnosticsLabels` gives.
export function captureLabels(capture: CaptureDiagnostics): Label[] {
  const labels: Label[] = [{ key: METHOD_KEYS[capture.method] }];
  if (capture.reason === 'nothing') {
    labels.push({ key: 'diagnostics.capture.nothing' });
  } else if (capture.method !== 'none') {
    labels.push({ key: 'diagnostics.capture.rate', values: { percent: capture.readRatePercent } });
  }
  if (capture.windowWidth !== null && capture.windowHeight !== null) {
    labels.push({
      key: 'diagnostics.window',
      values: { width: capture.windowWidth, height: capture.windowHeight },
    });
  }
  labels.push(
    capture.blank
      ? { key: 'diagnostics.content.blank', values: { brightness: capture.brightness } }
      : { key: 'diagnostics.content.drawn', values: { brightness: capture.brightness } },
  );
  labels.push(partyLabel(capture.party));
  labels.push(...partyDetailLabels(capture.party));
  return labels;
}

function partyLabel(party: PartyLook | null): Label {
  if (party === null) {
    return { key: 'diagnostics.party.none' };
  }
  if (!party.panelOpen) {
    return { key: 'diagnostics.party.closed' };
  }
  if (party.matched) {
    return { key: 'diagnostics.party.matched' };
  }
  return { key: `diagnostics.party.${party.field}` };
}

function partyDetailLabels(party: PartyLook | null): Label[] {
  const detail = party?.detail;
  if (!party || !party.panelOpen || !detail) {
    return [];
  }
  const labels: Label[] = [
    {
      key: `diagnostics.party.source.${detail.source}`,
      values: { variants: detail.variants },
    },
  ];
  if (detail.diff !== null) {
    labels.push(
      detail.diff === 'far' || detail.diff === 'same'
        ? { key: `diagnostics.party.closest.${detail.diff}` }
        : { key: 'diagnostics.party.closest.edits', values: { edits: detail.diff } },
    );
  }
  return labels;
}
