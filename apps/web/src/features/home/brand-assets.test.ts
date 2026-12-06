// The mascot files the site serves (SHM-02, SHM-04): byte-identical copies of the project's own masters, with nothing
// embedded or referenced from outside, and no other image under public/.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB = join(import.meta.dirname, '..', '..', '..');
const MASTERS = join(WEB, '..', '..', 'docs', 'brand', 'logo', 'svg');
const BRAND = join(WEB, 'public', 'brand');
const FILES = ['d2rmm-mascot-primary.svg', 'd2rmm-mascot-wink.svg'];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

describe('the site brand files', () => {
  it.each(FILES)('%s is a byte-identical copy of its master', (file) => {
    expect(readFileSync(join(BRAND, file)).equals(readFileSync(join(MASTERS, file)))).toBe(true);
  });

  it.each(FILES)('%s embeds no raster and references nothing outside itself', (file) => {
    const svg = readFileSync(join(BRAND, file), 'utf8');
    expect(svg).not.toMatch(/<image\b/u);
    expect(svg).not.toMatch(/data:image/u);
    expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/u);
    expect(svg).not.toMatch(/<foreignObject\b/u);
  });

  it('public/ holds the two mascot files and no other image (the _headers file is not an image)', () => {
    const published = walk(join(WEB, 'public'))
      .map((path) => path.slice(join(WEB, 'public').length + 1))
      .filter((path) => /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|heic|svg|ico)$/iu.test(path));
    expect(published.sort()).toEqual(FILES.map((file) => `brand/${file}`).sort());
  });
});
