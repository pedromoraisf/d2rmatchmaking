import type { ContrastManifest } from '../contrast.ts';

// The dot is a mark (3:1) on the page and on a panel.
export const manifest: ContrastManifest = {
  component: 'StatusDot',
  pairs: (['online', 'attention', 'error', 'offline'] as const).flatMap((status) =>
    (['page', 'panel'] as const).map((surface) => ({
      fg: `--color-status-${status}`,
      bg: `--color-surface-${surface}`,
      kind: 'mark' as const,
    })),
  ),
};
