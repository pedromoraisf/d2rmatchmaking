// The one place that decides whether this window build has the diagnostics panel (AGW-13, AGW-14): a build-time constant
// from `D2RMM_CHANNEL` (vite.config.ts), never a setting. In production the literal is `false`, the branch is dead and the
// panel's module, labels and locale files are not part of the bundle. A module of its own so a test can stand in for the
// other build.
import type * as PanelModule from '../diagnostics/DiagnosticsPanel.tsx';

export type PanelLoader = () => Promise<typeof PanelModule>;

export const loadPanel: PanelLoader | null = __DIAGNOSTICS_BUILD__
  ? () => import('../diagnostics/DiagnosticsPanel.tsx')
  : null;
