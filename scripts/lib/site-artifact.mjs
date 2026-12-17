// What the built site must carry once the design system's Storybook is published with it (ADR 041, DSY-15): the static
// Storybook under /design-system/, a noindex header for it, the package's fonts inside it, and nothing that is not drawn UI.
// The rules take a file list and a reader, so the tests build no site.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export const STORYBOOK_DIR = 'design-system';
/** Images and videos never ship in the published Storybook: the system is drawn UI, never game art (AGENTS.md). */
export const MEDIA = /\.(png|jpe?g|webp|gif|bmp|tiff?|avif|heic|mp4|webm|mov)$/i;
const FONT_FAMILIES = ['cinzel', 'alegreya-sans', 'saira-condensed'];
/**
 * Storybook's own interface ships its Nunito Sans files, self-hosted and served from the same origin. They are the only
 * font files besides the three families: a fourth family would be a font nobody chose, so it fails the check.
 */
const STORYBOOK_UI_FONT = 'nunito-sans';

const EXTERNAL = /^https?:\/\//i;
// Where a built file loads something. A link a person can follow (`<a href>`, a documentation URL in a string) is not a load.
const HTML_LOAD =
  /<(?:script|link|img|source|iframe|video|audio|embed|object)\b[^>]*?\s(?:src|href|data)=["'](https?:\/\/[^"']+)["']/gi;
const CSS_LOAD = /(?:url\(\s*["']?|@import\s+(?:url\(\s*)?["']?)(https?:\/\/[^"')\s]+)/gi;
const JS_LOAD =
  /(?:\bimport|\bimportScripts|\bnew\s+Worker)\(\s*["'`](https?:\/\/[^"'`]+)|(https?:\/\/[^"'`\s)\\]+\.(?:woff2?|ttf|otf))\b/gi;

/** The absolute URLs a built file loads from another host (fonts, scripts, styles, images). */
export function externalLoads(file, text) {
  const pattern = file.endsWith('.html')
    ? HTML_LOAD
    : file.endsWith('.css')
      ? CSS_LOAD
      : /\.m?js$/.test(file)
        ? JS_LOAD
        : null;
  if (pattern === null) return [];
  return [...text.matchAll(new RegExp(pattern.source, pattern.flags))]
    .map((match) => match[1] ?? match[2] ?? '')
    .filter((url) => EXTERNAL.test(url));
}

/**
 * @param {string[]} files paths relative to the site's dist folder, with forward slashes
 * @param {(file: string) => string} read the text of a file of the list
 * @returns {string[]} problems
 */
export function checkSiteArtifact(files, read) {
  const problems = [];
  const set = new Set(files);
  for (const page of ['index.html', 'iframe.html', 'index.json']) {
    if (!set.has(`${STORYBOOK_DIR}/${page}`))
      problems.push(`${STORYBOOK_DIR}/${page} is missing: the Storybook was not built into the site`);
  }
  if (!set.has('index.html')) problems.push('index.html is missing: the site itself was not built');
  const inside = files.filter((f) => f.startsWith(`${STORYBOOK_DIR}/`));
  for (const family of FONT_FAMILIES) {
    if (!inside.some((f) => f.endsWith('.woff2') && path.posix.basename(f).startsWith(`${family}-latin-`))) {
      problems.push(`the Storybook carries no ${family} font file`);
    }
  }
  for (const file of inside.filter((f) => f.endsWith('.woff2') || /\.(woff|ttf|otf|eot)$/.test(f))) {
    const name = path.posix.basename(file);
    const known = [...FONT_FAMILIES.map((family) => `${family}-latin-`), STORYBOOK_UI_FONT];
    if (!known.some((prefix) => name.startsWith(prefix)) || !file.endsWith('.woff2')) {
      problems.push(
        `${file}: a font that is neither one of the three families nor Storybook's own interface font`,
      );
    }
  }
  // The guarantee is that no request leaves the origin: nothing the Storybook loads names another host.
  for (const file of inside.filter((f) => /\.(html|css|m?js)$/.test(f))) {
    for (const url of externalLoads(file, read(file)))
      problems.push(`${file}: loads ${url} from another host`);
  }
  for (const file of inside.filter((f) => MEDIA.test(f))) {
    problems.push(`${file}: no image or video ships in the published Storybook`);
  }
  if (!set.has('_headers')) {
    problems.push('_headers is missing: the Storybook would be indexed by search engines');
  } else {
    const block = /^\/design-system\/\*\s*\n((?:[ \t]+.+\n?)+)/m.exec(read('_headers'));
    if (block === null || !/^\s*X-Robots-Tag:\s*noindex\s*$/im.test(block[1] ?? '')) {
      problems.push('_headers has no "X-Robots-Tag: noindex" rule for /design-system/*');
    }
  }
  return problems;
}

/** The files of a folder, relative to it, with forward slashes. */
export function listFiles(dir) {
  const out = [];
  const walk = (current) => {
    for (const name of readdirSync(current)) {
      const full = path.join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  };
  walk(dir);
  return out;
}

export function checkSiteDist(dir) {
  return checkSiteArtifact(listFiles(dir), (file) => readFileSync(path.join(dir, file), 'utf8'));
}
