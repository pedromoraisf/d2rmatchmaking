// WCAG 2.x contrast for the token pairs a component uses (NFR-13, DSY-04). Not exported from the package: tests only.
export type PairKind = 'text' | 'large-text' | 'mark';

/** A foreground and a background token (custom property names) and what the foreground is. */
export interface ContrastPair {
  readonly fg: string;
  readonly bg: string;
  readonly kind: PairKind;
}

/**
 * What a component declares: the pairs it draws, and the colour tokens it uses only as decoration (frames, hairlines),
 * each with the reason that decoration needs no contrast. A reason is required: "decorative" is a claim.
 */
export interface ContrastManifest {
  readonly component: string;
  readonly pairs: readonly ContrastPair[];
  readonly decorative?: Readonly<Record<string, string>>;
}

/**
 * The colour tokens a stylesheet uses that its manifest covers neither as a pair nor as decoration. A token is read from
 * `var(--color-x)` and from `var(--color-x, fallback)`.
 */
export function uncoveredTokens(css: string, manifest: ContrastManifest): string[] {
  const covered = new Set([
    ...manifest.pairs.flatMap((pair) => [pair.fg, pair.bg]),
    ...Object.keys(manifest.decorative ?? {}),
  ]);
  const used = new Set(
    [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/var\(\s*(--color-[\w-]+)/g)].map((m) => m[1] ?? ''),
  );
  return [...used].filter((token) => !covered.has(token)).sort();
}

/** AA: 4.5:1 for text, 3:1 for large text and for marks (control boundaries, focus ring, status marks). */
export const MINIMUM: Record<PairKind, number> = { text: 4.5, 'large-text': 3, mark: 3 };

export function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (match === null) throw new Error(`not a #rrggbb colour: ${hex}`);
  const channels = [0, 2, 4].map((i) => parseInt((match[1] ?? '').slice(i, i + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function ratio(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export interface Failure {
  readonly pair: ContrastPair;
  readonly ratio: number;
  readonly minimum: number;
}

/** The pairs of a manifest that fall below their minimum, given each token's resolved colour. */
export function failures(pairs: readonly ContrastPair[], colourOf: (token: string) => string): Failure[] {
  const bad: Failure[] = [];
  for (const pair of pairs) {
    const r = ratio(colourOf(pair.fg), colourOf(pair.bg));
    if (r < MINIMUM[pair.kind]) bad.push({ pair, ratio: r, minimum: MINIMUM[pair.kind] });
  }
  return bad;
}
