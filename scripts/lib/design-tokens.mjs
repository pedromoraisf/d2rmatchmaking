// The design-token rule (ADR 041, DSY-03): a raw colour or a font-family name is written in
// packages/design-system/tokens.css only. Everything else reads a custom property. Files that still hold raw values sit
// in scripts/design/token-legacy.json, a list that can only shrink: each screen feature removes its files, and the phase
// review reads it empty.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const TOKENS_FILE = 'packages/design-system/tokens.css';
export const LEGACY_FILE = 'scripts/design/token-legacy.json';

const NAMED_COLOURS = (
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood ' +
  'cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray ' +
  'darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
  'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue ' +
  'firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew ' +
  'hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
  'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue ' +
  'lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
  'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise ' +
  'mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange ' +
  'orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
  'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna ' +
  'silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet ' +
  'wheat white whitesmoke yellow yellowgreen'
).split(' ');

const COLOUR_PROPERTY =
  /^(color|background|background-color|background-image|border|border-(top|right|bottom|left|block|inline)(-(start|end))?(-color)?|border-color|outline|outline-color|fill|stroke|box-shadow|text-shadow|text-decoration|text-decoration-color|caret-color|accent-color|column-rule|column-rule-color|scrollbar-color|stop-color|flood-color)$/;
const FUNCTION_COLOUR = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b/i;

/** @typedef {{ line: number, kind: 'colour' | 'font-family', text: string }} Finding */

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

const VAR_ONLY = /^(var\([^)]*\)|inherit|initial|unset|revert)$/;
const COLOUR_AT = /(^|[\s:(,])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])/i;

/** Raw colours and font names in a stylesheet. */
export function findInCss(text) {
  /** @type {Finding[]} */
  const findings = [];
  const css = stripCssComments(text);
  for (const m of css.matchAll(/([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
    const [whole, property, rawValue] = m;
    const value = rawValue.replace(/url\([^)]*\)/g, '').trim();
    const line = lineOf(css, m.index);
    const finding = (kind) => findings.push({ line, kind, text: whole.trim() });
    if (property === 'font-family' && !VAR_ONLY.test(value)) finding('font-family');
    if (property === 'font' && /["',]/.test(value.replace(/var\([^)]*\)/g, ''))) finding('font-family');
    if (HEX.test(value) || FUNCTION_COLOUR.test(value)) {
      finding('colour');
    } else if (COLOUR_PROPERTY.test(property)) {
      const words =
        value
          .replace(/var\([^)]*\)/g, '')
          .toLowerCase()
          .match(/[a-z]+/g) ?? [];
      if (words.some((w) => NAMED_COLOURS.includes(w))) finding('colour');
    }
  }
  return findings;
}

/** Raw colours and font names in an inline style or a string literal of a TS/TSX file. */
export function findInScript(text) {
  /** @type {Finding[]} */
  const findings = [];
  text.split('\n').forEach((source, i) => {
    const line = source.replace(/\/\/.*$/, '');
    const finding = (kind, snippet) => findings.push({ line: i + 1, kind, text: snippet.trim() });
    for (const lit of line.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)) {
      if (COLOUR_AT.test(lit[2]) || FUNCTION_COLOUR.test(lit[2])) finding('colour', lit[0]);
    }
    if (/\bfontFamily\s*:\s*['"`](?!\s*var\()/.test(line)) finding('font-family', line);
    const named = /\b(?:color|background(?:Color)?|borderColor|fill|stroke)\s*:\s*['"`]([a-z]+)['"`]/i.exec(
      line,
    );
    if (named && NAMED_COLOURS.includes(named[1].toLowerCase())) finding('colour', line);
  });
  return findings;
}

/** @param {string} file repo-relative, forward slashes */
export function findRawValues(file, text) {
  if (file === TOKENS_FILE) return [];
  if (file.endsWith('.css')) return findInCss(text);
  if (/\.tsx?$/.test(file)) return findInScript(text);
  return [];
}

const SKIP_DIR = new Set([
  'node_modules',
  'dist',
  'storybook-static',
  'coverage',
  'fonts',
  '.turbo',
  'target',
  '__screenshots__',
]);
const SKIP_FILE = /(\.test\.|\.spec\.|\.d\.ts$)/;

function* walk(dir, root) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full, root);
    else yield path.relative(root, full).split(path.sep).join('/');
  }
}

/** Every stylesheet and TS/TSX source the rule covers: apps/*\/src and packages/*\/src (and the design system's own root). */
export function sourceFiles(root) {
  const roots = [];
  for (const group of ['apps', 'packages']) {
    const base = path.join(root, group);
    for (const name of readdirSync(base)) {
      const src = path.join(base, name, 'src');
      try {
        if (statSync(src).isDirectory()) roots.push(src);
      } catch {
        /* no src folder */
      }
    }
  }
  roots.push(path.join(root, 'packages', 'design-system'));
  const seen = new Set();
  for (const dir of roots) {
    for (const file of walk(dir, root)) {
      if (!/\.(css|tsx?)$/.test(file) || SKIP_FILE.test(`/${file}`)) continue;
      seen.add(file);
    }
  }
  return [...seen].sort();
}

/** Files with raw values, by file. */
export function scanTree(root) {
  /** @type {Map<string, Finding[]>} */
  const offenders = new Map();
  for (const file of sourceFiles(root)) {
    const findings = findRawValues(file, readFileSync(path.join(root, file), 'utf8'));
    if (findings.length > 0) offenders.set(file, findings);
  }
  return offenders;
}

/**
 * @param {Map<string, Finding[]>} offenders
 * @param {{ ceiling: number, files: string[] }} legacy
 * @returns {string[]} errors
 */
export function checkAgainstLegacy(offenders, legacy) {
  const errors = [];
  const listed = new Set(legacy.files);
  for (const [file, findings] of offenders) {
    if (listed.has(file)) continue;
    const first = findings[0];
    errors.push(
      `${file}:${first.line} raw ${first.kind} outside tokens.css (${first.text}); use a token from ${TOKENS_FILE}.`,
    );
  }
  for (const file of listed) {
    if (!offenders.has(file))
      errors.push(`${file} is clean: remove it from scripts/design/token-legacy.json.`);
  }
  if (legacy.files.length > legacy.ceiling) {
    errors.push(
      `the legacy list has ${legacy.files.length} files, above its ceiling of ${legacy.ceiling}: the list only shrinks.`,
    );
  }
  return errors;
}

/**
 * The legacy list against the list on the base branch: a file may leave it, never join it, and the ceiling never rises. The
 * ceiling inside the file is not enough on its own, because one edit raises both (DSY-03).
 * @param {{ ceiling: number, files: string[] }} legacy
 * @param {{ ceiling: number, files: string[] }} base
 * @returns {string[]} errors
 */
export function checkAgainstBase(legacy, base) {
  const errors = [];
  // `x > undefined` is false: a base file without a numeric ceiling or a list of files must fail, never pass silently.
  if (typeof base?.ceiling !== 'number' || !Number.isFinite(base.ceiling) || !Array.isArray(base.files)) {
    return [
      'the legacy list on the base has no numeric "ceiling" or no "files" list, so it cannot be compared',
    ];
  }
  if (
    typeof legacy?.ceiling !== 'number' ||
    !Number.isFinite(legacy.ceiling) ||
    !Array.isArray(legacy.files)
  ) {
    return ['the legacy list has no numeric "ceiling" or no "files" list'];
  }
  const before = new Set(base.files);
  for (const file of legacy.files) {
    if (!before.has(file))
      errors.push(`${file} joined the legacy list; it is not on the base's list. The list only shrinks.`);
  }
  if (legacy.ceiling > base.ceiling) {
    errors.push(`the legacy ceiling rose from ${base.ceiling} to ${legacy.ceiling}; it only goes down.`);
  }
  return errors;
}

/**
 * The text of the legacy list on `ref`, or `null` when the ref is a commit that has no such file (the branch introduces
 * the list). A ref that is missing or not fetched, and any other git error, throws: the caller fails the check. The two
 * cases are told apart by asking git (`cat-file` for the commit, `ls-tree` for the file), never by an error message.
 * @param {string} root
 * @param {string} ref
 * @returns {string | null}
 */
export function legacyListOnBase(root, ref) {
  const git = (args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git(['cat-file', '-e', `${ref}^{commit}`]);
  if (git(['ls-tree', '--name-only', ref, '--', LEGACY_FILE]).trim() === '') return null;
  return git(['show', `${ref}:${LEGACY_FILE}`]);
}
