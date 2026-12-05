// Static rules of the agent's Rust and Tauri sources (AGS-01, AGS-04, AGS-15, AGS-21, AGS-22, AGS-33). Each rule is checked
// on the repository as it is, and on a fixture under scripts/test/fixtures/agent-rules/ that the rule must reject.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const agentTauri = 'apps/agent/src-tauri';
const readText = (file) => readFileSync(path.join(root, file), 'utf8');
const readJson = (file) => JSON.parse(readText(file));

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src ipc: http://ipc.localhost";

// The app's `windows` crate features (design.md § Read-only boundary).
const WINDOWS_FEATURE_ALLOW_LIST = [
  'Win32_Foundation',
  'Win32_System_Diagnostics_ToolHelp',
  'Media_Ocr',
  'Graphics_Imaging',
  'Globalization',
  'Foundation',
  'Storage_Streams',
  // The window capture (CHR-03): GDI for the client bitmap, PrintWindow (Storage::Xps) and the window lookup.
  'Win32_Graphics_Gdi',
  'Win32_Storage_Xps',
  'Win32_UI_WindowsAndMessaging',
  // The Windows Graphics Capture of the game window (capture-cascade CAP-01, CAP-04; maintainer exception O1, 2026-11-20).
  // The capture item, one Direct3D 11 device that copies one texture to the CPU, and the window's visible bounds: no
  // feature here reaches process memory, input, hooks or process handles.
  'Graphics', // SizeInt32, the capture item's size
  'Graphics_Capture', // GraphicsCaptureItem, Direct3D11CaptureFramePool, GraphicsCaptureSession
  'Graphics_DirectX', // DirectXPixelFormat of the frame pool (B8G8R8A8)
  'Graphics_DirectX_Direct3D11', // IDirect3DDevice, the WinRT view of the device the frame pool needs
  'Win32_Graphics_Direct3D', // D3D_DRIVER_TYPE_HARDWARE, to create the device
  'Win32_Graphics_Direct3D11', // the device, its context and the staging texture that copies one frame
  'Win32_Graphics_Dxgi', // IDXGIDevice, to make the WinRT device from the D3D device
  'Win32_Graphics_Dxgi_Common', // D3D11_TEXTURE2D_DESC is gated behind it
  'Win32_Graphics_Dwm', // DwmGetWindowAttribute(EXTENDED_FRAME_BOUNDS): where the client sits in the frame
  'Win32_System_WinRT', // RoInitialize, the capture thread's apartment
  'Win32_System_WinRT_Direct3D11', // CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess
  'Win32_System_WinRT_Graphics_Capture', // IGraphicsCaptureItemInterop::CreateForWindow, from the game window's handle
];

// The only four files that may allow unsafe_code, each with the windows:: paths it may name.
const UNSAFE_ADAPTERS = {
  // The Windows Graphics Capture of the game window (capture-cascade O1): the item is made from the game window's own
  // handle, one frame is copied through a staging texture, and the client rectangle is located in the window frame.
  'src/adapters/graphics_capture.rs': [
    'Graphics::Capture',
    'Graphics::DirectX',
    'HMODULE',
    'HWND',
    'POINT',
    'RECT',
    'E_FAIL',
    'D3D_DRIVER_TYPE_HARDWARE',
    'D3D11CreateDevice',
    'D3D11_CPU_ACCESS_READ',
    'D3D11_CREATE_DEVICE_BGRA_SUPPORT',
    'D3D11_MAP_READ',
    'D3D11_MAPPED_SUBRESOURCE',
    'D3D11_SDK_VERSION',
    'D3D11_TEXTURE2D_DESC',
    'D3D11_USAGE_STAGING',
    'ID3D11Device',
    'ID3D11DeviceContext',
    'ID3D11Texture2D',
    'DWMWA_EXTENDED_FRAME_BOUNDS',
    'DwmGetWindowAttribute',
    'IDXGIDevice',
    'ClientToScreen',
    'GetClientRect',
    'CreateDirect3D11DeviceFromDXGIDevice',
    'IDirect3DDxgiInterfaceAccess',
    'IGraphicsCaptureItemInterop',
    'RO_INIT_MULTITHREADED',
    'RoInitialize',
    'core::Interface',
    'core::factory',
    'core::Result',
    'core::Error',
  ],
  'src/adapters/window_capture.rs': [
    'HWND',
    'LPARAM',
    'RECT',
    'BOOL',
    'BI_RGB',
    'BITMAPINFO',
    'BITMAPINFOHEADER',
    'CreateCompatibleBitmap',
    'CreateCompatibleDC',
    'DIB_RGB_COLORS',
    'DeleteDC',
    'DeleteObject',
    'GetDC',
    'GetDIBits',
    'HDC',
    'HGDIOBJ',
    'ReleaseDC',
    'SelectObject',
    'PRINT_WINDOW_FLAGS',
    'PW_CLIENTONLY',
    'PrintWindow',
    'EnumWindows',
    'GetClientRect',
    'GetWindowRect',
    'GetWindowThreadProcessId',
    'IsIconic',
    'IsWindowVisible',
    'PW_RENDERFULLCONTENT',
  ],
  'src/adapters/toolhelp.rs': [
    'CreateToolhelp32Snapshot',
    'Process32FirstW',
    'Process32NextW',
    'CloseHandle',
    'PROCESSENTRY32W',
    'TH32CS_SNAPPROCESS',
    'HANDLE',
  ],
  'src/adapters/windows_ocr.rs': [
    'Media::Ocr',
    'Graphics::Imaging',
    'Globalization::Language',
    'Storage::Streams',
  ],
};

// Rust files of the app crate. Build output, generated files and the boundary fixtures are not the app's sources.
const rustFiles = (base) => {
  const crateDir = path.join(base, agentTauri);
  if (!existsSync(crateDir)) return [];
  return readdirSync(crateDir, { recursive: true })
    .map((entry) => entry.split(path.sep).join('/'))
    .filter((rel) => rel.endsWith('.rs'))
    .filter((rel) => !/^(target|gen|boundary-fixtures)\//.test(rel))
    .map((rel) => ({ rel, text: readFileSync(path.join(crateDir, rel), 'utf8') }));
};

const crateFile = (base, rel) => {
  const file = path.join(base, agentTauri, rel);
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
};

// Expands `use windows::...::{A, B}` groups and simple `windows::A::B` paths into full paths.
const windowsPathsIn = (text) => {
  const paths = [];
  const simple = text.replace(/windows::(?:([\w:]+?)::)?\{([^}]*)\}/g, (_, prefix, names) => {
    for (const name of names
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)) {
      paths.push(prefix ? `${prefix}::${name}` : name);
    }
    return '';
  });
  for (const match of simple.matchAll(/windows::([\w:]+)/g)) paths.push(match[1].replace(/::$/, ''));
  return paths;
};

const isAllowedWindowsPath = (windowsPath, allowed) =>
  allowed.some(
    (entry) =>
      windowsPath === entry || windowsPath.startsWith(`${entry}::`) || windowsPath.endsWith(`::${entry}`),
  );

// Each rule returns the violations it finds under `base`; an empty list passes.
const windowsFeatureViolations = (base) => {
  const manifest = crateFile(base, 'Cargo.toml') ?? '';
  const violations = [];
  for (const block of manifest.matchAll(/^\s*windows\s*=\s*\{([^}]*)\}/gm)) {
    const features = block[1].match(/features\s*=\s*\[([^\]]*)\]/)?.[1] ?? '';
    for (const feature of features.matchAll(/"([^"]+)"/g)) {
      if (!WINDOWS_FEATURE_ALLOW_LIST.includes(feature[1])) {
        violations.push(`windows feature ${feature[1]} is not on the allow-list`);
      }
    }
  }
  return violations;
};

const unsafeLocationViolations = (base) =>
  rustFiles(base)
    .filter(({ rel, text }) => /allow\(\s*unsafe_code\s*\)/.test(text) && !(rel in UNSAFE_ADAPTERS))
    .map(({ rel }) => `${rel} allows unsafe_code outside the four adapters`);

const adapterPathViolations = (base) =>
  Object.entries(UNSAFE_ADAPTERS).flatMap(([rel, allowed]) => {
    const text = crateFile(base, rel);
    if (text === undefined) return [];
    return windowsPathsIn(text)
      .filter((windowsPath) => !isAllowedWindowsPath(windowsPath, allowed))
      .map((windowsPath) => `${rel} references windows::${windowsPath}, which is not on its allow-list`);
  });

// ADR 010, AGENTS.md rule 5: the agent sends no input to any window and reads no key state. No file names a function that
// sends or reads input, and none allows the clippy ban on them (FR-28's typing helper was withdrawn on 2026-11-22).
const INPUT_NAMES =
  /\b(?:SendInput|GetAsyncKeyState|GetKeyState|GetKeyboardState|SetKeyboardState|SetCursorPos|keybd_event|mouse_event|KeyboardAndMouse|(?:SendMessage|PostMessage|SendNotifyMessage|SendMessageTimeout|PostThreadMessage)[AW]?)\b/;

// Comments out, string-aware: a `//` or `/*` inside a string or char literal hides nothing, and a quote inside a comment
// opens nothing. Newlines are kept so line anchors still work.
const CHAR_LITERAL = /^'(?:\\[^']+|[^\\'])'/;
const withoutComments = (text) => {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const raw = /^b?r(#*)"/.exec(rest);
    const char = CHAR_LITERAL.exec(rest);
    if (raw) {
      const close = text.indexOf(`"${raw[1]}`, i + raw[0].length);
      const end = close === -1 ? text.length : close + 1 + raw[1].length;
      out += text.slice(i, end);
      i = end;
    } else if (text[i] === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (char) {
      out += char[0];
      i += char[0].length;
    } else if (rest.startsWith('//')) {
      const eol = text.indexOf('\n', i);
      i = eol === -1 ? text.length : eol;
    } else if (rest.startsWith('/*')) {
      const close = text.indexOf('*/', i + 2);
      const end = close === -1 ? text.length : close + 2;
      out += text.slice(i, end).replace(/[^\n]/g, '');
      i = end;
    } else {
      out += text[i];
      i += 1;
    }
  }
  return out;
};

const inputViolations = (base) =>
  rustFiles(base)
    .filter(({ text }) => INPUT_NAMES.test(withoutComments(text)))
    .map(({ rel }) => `${rel} names an input function, and no file may`);

// No file allows the clippy ban on the input functions (clippy.toml disallows them everywhere).
const clippyAllowViolations = (base) =>
  rustFiles(base)
    .filter(({ text }) => /allow\(\s*clippy::disallowed_methods\s*\)/.test(text))
    .map(({ rel }) => `${rel} allows clippy::disallowed_methods, and no file may`);

const instrumentViolations = (base) =>
  rustFiles(base).flatMap(({ rel, text }) =>
    [...text.matchAll(/#\[\s*(?:tracing::)?instrument\b([^\]]*)\]/g)]
      .filter((attribute) => !/\bskip_all\b/.test(attribute[1]))
      .map(() => `${rel} has #[instrument] without skip_all`),
  );

// The app crate and the adapters crate each have a `fixture-read` feature (AGS-33, AD-096). Neither may be a default feature.
const FIXTURE_READ_MANIFESTS = ['Cargo.toml', 'adapters/Cargo.toml'];

const fixtureReadViolations = (base) =>
  FIXTURE_READ_MANIFESTS.flatMap((rel) => {
    const manifest = crateFile(base, rel) ?? '';
    const defaults = manifest.match(/^default\s*=\s*\[([^\]]*)\]/m)?.[1] ?? '';
    return /"fixture-read"/.test(defaults) ? [`${rel} enables fixture-read by default`] : [];
  });

// Trust rules (agent-trust, NFR-04, NFR-06). The token, the stream the agent accepts and what it sends are pinned so a
// change that widens one fails here and needs a reviewer's eye.

// Non-test source of a Rust file: the unit tests of a file sit in a `#[cfg(test)]` module at its end, and the crates' own
// `tests/` and `extra-tests/` folders are test code.
// The cut is the `#[cfg(test)]` that opens a module (`mod`), not the first one: a `#[cfg(test)] use` above real code would
// otherwise hide everything below it.
const nonTestText = (text) => text.split(/^#\[cfg\(test\)\]\s*(?:pub(?:\([^)]*\))?\s+)?mod\b/m)[0];
const isTestFile = (rel) => /(^|\/)(tests|extra-tests|examples)\//.test(rel);

// The files that may call `Secret::expose` (AGT-03): the wrapper, the token store, the API client and the relay client.
const EXPOSE_ALLOW_LIST = [
  'core/src/secret.rs',
  'src/adapters/token_store.rs',
  'adapters/src/http/api_client.rs',
  'adapters/src/telemetry/relay_client.rs',
];
const LOG_EVENT = /\b(?:tracing::)?(?:trace|debug|info|warn|error|event)!\s*\(/;
// Macros that print or build text. Beside `expose()` the printing ones are never right; `format!` is right only to build the
// `Bearer` header value, so a `format!` whose own arguments call `expose()` is refused unless it is that one.
const PRINT_MACRO = /\b(?:println|eprintln|dbg)!\s*\(/;

/** The text of every `format!(...)` call, up to its closing parenthesis. */
const formatCalls = (code) =>
  [...code.matchAll(/\bformat!\s*\(/g)].map((match) => {
    let depth = 1;
    let end = match.index + match[0].length;
    while (end < code.length && depth > 0) {
      if (code[end] === '(') depth += 1;
      if (code[end] === ')') depth -= 1;
      end += 1;
    }
    return code.slice(match.index, end);
  });
const BEARER_FORMAT = /^format!\s*\(\s*"Bearer \{\}"\s*,\s*[\w.]+\.expose\(\)\s*\)$/;

const secretExposureViolations = (base) =>
  rustFiles(base)
    .filter(({ rel }) => !isTestFile(rel))
    .flatMap(({ rel, text }) => {
      const code = nonTestText(text);
      if (!/\.expose\s*\(/.test(code) && !/\bexpose\s*\(/.test(code.replace(/pub fn expose/g, ''))) return [];
      if (!EXPOSE_ALLOW_LIST.includes(rel)) return [`${rel} calls expose() and is not on the allow-list`];
      return [
        ...(LOG_EVENT.test(code) ? [`${rel} calls expose() and logs an event`] : []),
        ...(PRINT_MACRO.test(code)
          ? [`${rel} calls expose() and prints with println!, eprintln! or dbg!`]
          : []),
        ...(formatCalls(code).some((call) => /expose\s*\(/.test(call) && !BEARER_FORMAT.test(call))
          ? [`${rel} calls expose() inside a format! that is not the Bearer header`]
          : []),
      ];
    });

// The variants of the two types a stream event turns into (AGT-04). A new variant is a new thing the server can make the
// agent do, so it fails until a reviewer lists it here.
const STREAM_VARIANTS = [
  {
    file: 'core/src/ports.rs',
    type: 'StreamItem',
    variants: ['RoomAssigned', 'ReadyCheckStarted', 'ReadyCheckResolved', 'RoomEnded', 'Ended'],
  },
  {
    file: 'adapters/src/http/sse.rs',
    type: 'StreamEffect',
    variants: ['SetAssignment', 'ReadyCheckStarted', 'ReadyCheckResolved', 'RoomEnded', 'Ignore'],
  },
];

const enumVariants = (text, name) => {
  const body = text.match(new RegExp(`pub enum ${name}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1];
  if (body === undefined) return undefined;
  return body
    .split('\n')
    .filter((line) => /^ {4}[A-Z]/.test(line))
    .map((line) => line.trim().match(/^[A-Za-z0-9]+/)[0]);
};

const streamVariantViolations = (base) =>
  STREAM_VARIANTS.flatMap(({ file, type, variants }) => {
    const found = enumVariants(crateFile(base, file) ?? '', type);
    if (found === undefined) return [`${file} has no enum ${type}`];
    const extra = found.filter((name) => !variants.includes(name));
    const missing = variants.filter((name) => !found.includes(name));
    return [
      ...extra.map((name) => `${file}: ${type}::${name} is not on the reviewed list`),
      ...missing.map((name) => `${file}: ${type}::${name} is on the list and gone`),
    ];
  });

// What the HTTP adapters may send (AGT-05): contract bodies only. No frame or pixel type, no raw body, no multipart.
const FRAME_TYPES = /\b(?:Rgba|FrameSource|FrameReader|FrameReading|PanelReading)\b/;
const RAW_UPLOAD = /multipart|octet-stream|\bimage\/|\.body\s*\(|Part::/;

// The span exporter's client sends the protobuf batch with one `.body(...)`: the only raw body allowed, in that one file.
const RELAY_CLIENT = 'adapters/src/telemetry/relay_client.rs';
// The chat post (server-name-match) hands the HTTP adapter a name and nothing else: it names no frame type and sends no raw body.
const CHAT_POST = 'core/src/chat_post.rs';
const RAW_BODY = /\.body\s*\(/g;

const outgoingDataViolations = (base) => {
  const files = rustFiles(base).filter(
    ({ rel }) =>
      (rel.startsWith('adapters/src/http/') || rel === RELAY_CLIENT || rel === CHAT_POST) && !isTestFile(rel),
  );
  const manifest = crateFile(base, 'adapters/Cargo.toml') ?? '';
  return [
    ...files.flatMap(({ rel, text }) => {
      const code = nonTestText(text);
      return [
        ...(FRAME_TYPES.test(code) ? [`${rel} names a frame or pixel type`] : []),
        ...((rel === RELAY_CLIENT ? code.replace(RAW_BODY, '') : code).match(RAW_UPLOAD)
          ? [`${rel} sends a raw body, a multipart part or an image`]
          : []),
        ...(rel === RELAY_CLIENT && (code.match(RAW_BODY) ?? []).length > 1
          ? [`${rel} sends more than the one protobuf batch body`]
          : []),
      ];
    }),
    ...(/reqwest[^\n]*multipart/.test(manifest) ? ['adapters/Cargo.toml enables reqwest multipart'] : []),
  ];
};

// The chat post and the HTTP adapters that carry its body put no name in a span, an event or a counter (SNM-04, ADR 036): no
// tracing call of `chat_post.rs` or of `adapters/src/http/**` names the player's name or the observation that holds it. Spans and events carry fixed words only.
const TRACING_CALL =
  /\b(?:tracing::)?(?:info_span|debug_span|trace_span|warn_span|error_span|span|info|debug|trace|warn|error|event)!\s*\(([^;]*?)\)\s*;/gs;
const NAME_IN_TELEMETRY = /\bname\b|\bnames?\(\)|\bobservation\b|\bheld\b|\bevent\s*\.\s*1/;

const chatPostTelemetryViolations = (base) =>
  rustFiles(base)
    .filter(({ rel }) => (rel === CHAT_POST || rel.startsWith('adapters/src/http/')) && !isTestFile(rel))
    .flatMap(({ rel, text }) =>
      [...codeOnly(nonTestText(text)).matchAll(TRACING_CALL)]
        .filter((call) => NAME_IN_TELEMETRY.test(call[1]))
        .map(() => `${rel} puts the name or the observation in a span, an event or a counter`),
    );

// The diagnostics switch (observability-tiers OBT-17): only the span processor and the export loop read it. The settings store and
// the composition roots build it; the gateway, the heartbeat, the observations and the rest of the adapters and core never name it.
const DIAGNOSTICS_SWITCH_ALLOW_LIST = [
  'adapters/src/telemetry/switch.rs',
  'adapters/src/telemetry/export.rs',
  'adapters/src/telemetry/mod.rs',
  'adapters/examples/headless.rs',
  'src/app.rs',
];
const DIAGNOSTICS_SWITCH = /\b(?:DiagnosticsSwitch|FileDiagnosticsStore|diagnostics_store_in)\b/;
const diagnosticsSwitchViolations = (base) =>
  rustFiles(base)
    .filter(({ rel }) => !DIAGNOSTICS_SWITCH_ALLOW_LIST.includes(rel))
    .filter(({ text }) => DIAGNOSTICS_SWITCH.test(codeOnly(text)))
    .map(
      ({ rel }) =>
        `${rel} names the diagnostics switch and is not the span processor, the export loop or a composition root`,
    );

// Span classes (agent-telemetry-fix ATF-07): production exports a span by its name's class, deny by default, so every span the
// agent starts is named in `telemetry/tier.rs` (room path or other), under the vision prefix, or under the run prefix. A span
// started in non-test code and named nowhere would silently never leave a production build.
const TIER_FILE = 'adapters/src/telemetry/tier.rs';
const SPAN_MACRO = /\b(?:info|debug|trace|warn|error)_span!\(\s*"(agent\.[A-Za-z0-9_.-]+)"/g;
const classifiedNames = (base) => {
  const text = crateFile(base, TIER_FILE);
  if (text === undefined) return undefined;
  const listed = [];
  for (const list of text.matchAll(
    /pub const (?:ROOM_PATH_SPANS|OTHER_SPANS): \[&str; \d+\] = \[([^\]]*)\]/g,
  )) {
    for (const name of list[1].matchAll(/"([^"]+)"/g)) listed.push(name[1]);
  }
  return listed;
};
const unclassifiedSpanViolations = (base) => {
  const listed = classifiedNames(base);
  if (listed === undefined) return [`${TIER_FILE} is missing`];
  const violations = [];
  const started = new Set();
  for (const { rel, text } of rustFiles(base)) {
    if (rel.startsWith('adapters/src/telemetry/')) continue;
    const production = text.split('#[cfg(test)]')[0];
    for (const match of production.matchAll(SPAN_MACRO)) {
      const name = match[1];
      started.add(name);
      const known =
        listed.includes(name) ||
        (name.startsWith('agent.vision.') && name.length > 'agent.vision.'.length) ||
        (name.startsWith('agent.run.') && name.length > 'agent.run.'.length);
      if (!known) violations.push(`${rel} starts the span ${name}, which tier.rs does not classify`);
    }
  }
  for (const name of listed) {
    if (!started.has(name)) violations.push(`tier.rs lists ${name}, which no non-test code starts`);
  }
  return violations;
};

// Capture scope (ADR 010, capture-cascade CAP-04): the capture adapters see the game window and nothing else. No monitor, no
// desktop or screen device context, no duplication of the output. The allowed `IGraphicsCaptureItemInterop` and
// `Graphics::Capture` imports reach these through method calls, so the rule matches calls and uses, not import paths.
const CAPTURE_ADAPTERS = ['src/adapters/graphics_capture.rs', 'src/adapters/window_capture.rs'];
const BANNED_CAPTURE_CALLS = [
  'CreateForMonitor',
  'TryCreateFromDisplayId',
  'DuplicateOutput',
  'GetDesktopWindow',
  'GetWindowDC',
  'MonitorFromWindow',
  'BitBlt',
];
// `GetDC(None)`, `GetDC(Some(None))`-style nulls, `GetDC(HWND(0))`, `GetDC(HWND::default())`, `GetDC(null)`: the screen's DC.
const SCREEN_DC =
  /\bGetDC\s*\(\s*(?:Some\s*\(\s*)?(?:None|0\b|(?:std::|core::)?(?:ptr::)?null(?:_mut)?\s*\(\s*\)|HWND\s*\(\s*(?:0\b[^)]*|[\w:]*null(?:_mut)?\s*\(\s*\))\)|HWND::default\s*\(\s*\))/;

// Source text without comments and string literals, so a doc line that names a call is not one.
const codeOnly = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');

// The rule runs over every `.rs` file under `src-tauri` (the app crate's `src/`, `build.rs` and `examples/`, and the adapters,
// core, domain and xtask crates with their `examples/` and `tests/`): a call in any other file would go unseen. Paths stay
// relative to `src-tauri`, so the allowances below name `src/adapters/...` exactly. The
// window-scoped forms (`CreateForWindow`, `GetDC` on a window) are allowed only in the two capture adapters. The OCR engine's
// `TryCreateFromLanguage` is not a capture item and is allowed only in its own adapter.
const OCR_ADAPTER = 'src/adapters/windows_ocr.rs';
const OCR_CONSTRUCTORS = ['TryCreateFromLanguage', 'TryCreateFromUserProfileLanguages'];
// Screen device contexts by name: `GetDCEx` and `CreateDCW` reach the screen or any display, whatever their arguments.
const SCREEN_DC_BY_NAME = ['GetDCEx', 'CreateDCW', 'CreateDCA'];

const captureScopeViolations = (base) =>
  rustFiles(base).flatMap(({ rel, text }) => {
    const inAdapter = CAPTURE_ADAPTERS.includes(rel);
    const code = codeOnly(text);
    return [
      ...[...BANNED_CAPTURE_CALLS, ...SCREEN_DC_BY_NAME]
        .filter((name) => new RegExp(`\\b${name}\\b`).test(code))
        .map((name) => `${rel} uses ${name}, which reaches beyond the game window`),
      ...(SCREEN_DC.test(code) ? [`${rel} calls GetDC on the screen, not on the game window`] : []),
      ...(!inAdapter && /\bGetDC\b/.test(code)
        ? [`${rel} calls GetDC outside the two capture adapters`]
        : []),
      ...[...code.matchAll(/\b(CreateFor\w+|TryCreateFrom\w+)\b/g)]
        .map((match) => match[1])
        .filter((name) => !(OCR_CONSTRUCTORS.includes(name) && rel === OCR_ADAPTER))
        .filter((name) => !(name === 'CreateForWindow' && inAdapter))
        .filter((name, index, all) => all.indexOf(name) === index)
        .map((name) =>
          name === 'CreateForWindow'
            ? `${rel} uses CreateForWindow outside the two capture adapters`
            : `${rel} uses ${name}; CreateForWindow is the only capture item constructor`,
        ),
    ];
  });

const fixtureBase = (name) => path.join(root, 'scripts/test/fixtures/agent-rules', name);

test('windows features stay on the allow-list', () => {
  assert.deepEqual(windowsFeatureViolations(root), []);
});

test('unsafe is allowed only in the four adapters', () => {
  assert.deepEqual(unsafeLocationViolations(root), []);
});

test('unsafe adapters reference only allowed windows paths', () => {
  assert.deepEqual(adapterPathViolations(root), []);
});

test('instrument always skips arguments', () => {
  assert.deepEqual(instrumentViolations(root), []);
});

test('fixture-read is never a default feature in either manifest', () => {
  assert.deepEqual(fixtureReadViolations(root), []);
});

test('cargo tree for the app crate holds no fixture-read', () => {
  const bundled = path.join(homedir(), '.cargo', 'bin', 'cargo');
  const cargo = existsSync(bundled) ? bundled : 'cargo';
  const tree = spawnSync(
    cargo,
    [
      'tree',
      '--locked',
      '--manifest-path',
      path.join(root, agentTauri, 'Cargo.toml'),
      '-p',
      'd2rmm-agent',
      '-e',
      'features',
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  assert.equal(tree.status, 0, `cargo tree failed: ${tree.stderr}`);
  assert.doesNotMatch(tree.stdout, /fixture-read/);
});

test('release-agent.yml builds no example and enables no all-features', () => {
  const workflow = readText('.github/workflows/release-agent.yml');
  for (const flag of ['--examples', '--all-targets', '--all-features']) {
    assert.ok(!workflow.includes(flag), `release-agent.yml must not pass ${flag}`);
  }
});

test('no file names an input function or allows the clippy ban on them', () => {
  assert.deepEqual(inputViolations(root), []);
  assert.deepEqual(clippyAllowViolations(root), []);
});

test('the input rule rejects an input function in any file and a clippy allow in any file', () => {
  assert.match(
    inputViolations(fixtureBase('input-names')).join('\n'),
    /src\/adapters\/window_capture\.rs names an input function, and no file may/,
  );
  assert.match(
    clippyAllowViolations(fixtureBase('input-names')).join('\n'),
    /src\/adapters\/window_capture\.rs allows clippy::disallowed_methods, and no file may/,
  );
});

test('a double slash inside a string literal hides no code from the input rule', () => {
  assert.equal(
    withoutComments('let a = "x // y"; // z\nlet b = 1; /* c */').trim(),
    'let a = "x // y"; \nlet b = 1;',
  );
});

test('every other way to send input or move the cursor is an input name', () => {
  const names = [
    'SendMessageA',
    'SendMessageW',
    'PostMessageA',
    'PostMessageW',
    'SendNotifyMessageA',
    'SendNotifyMessageW',
    'SendMessageTimeoutA',
    'SendMessageTimeoutW',
    'PostThreadMessageA',
    'PostThreadMessageW',
    'SetCursorPos',
    'SetKeyboardState',
    'keybd_event',
    'mouse_event',
    'GetKeyState',
    'GetKeyboardState',
    'GetAsyncKeyState',
    'SendInput',
  ];
  for (const name of names) {
    assert.ok(INPUT_NAMES.test(`let _ = ${name};`), `${name} is an input name`);
  }
  assert.match(
    inputViolations(fixtureBase('input-names-variants')).join('\n'),
    /window_capture\.rs names an input function/,
  );
});

test('the windows feature rule rejects a feature off the list', () => {
  assert.match(
    windowsFeatureViolations(fixtureBase('windows-feature')).join('\n'),
    /windows feature Win32_System_Diagnostics_Debug is not on the allow-list/,
  );
});

test('the unsafe location rule rejects an allow outside the adapters', () => {
  assert.match(
    unsafeLocationViolations(fixtureBase('unsafe-outside-adapters')).join('\n'),
    /src\/adapters\/http\.rs allows unsafe_code outside the four adapters/,
  );
});

test('the adapter path rule rejects a windows path off the list', () => {
  assert.match(
    adapterPathViolations(fixtureBase('adapter-path')).join('\n'),
    /references windows::Win32::System::Threading::OpenProcess, which is not on its allow-list/,
  );
});

test('the window capture rule rejects input, hook and blit calls', () => {
  const violations = adapterPathViolations(fixtureBase('window-capture-ffi')).join('\n');
  for (const name of ['PostMessageW', 'SendMessageW', 'SetWindowsHookExW', 'BitBlt', 'GetPixel']) {
    assert.match(
      violations,
      new RegExp(`references windows::Win32::[\\w:]+::${name}, which is not on its allow-list`),
      `${name} must fail the window capture allow-list`,
    );
  }
});

test('the capture adapters reach no monitor, no desktop DC and no constructor but CreateForWindow', () => {
  assert.deepEqual(captureScopeViolations(root), []);
});

test('the capture scope rule rejects every monitor and desktop call (ADR 010, CAP-04)', () => {
  for (const name of BANNED_CAPTURE_CALLS) {
    assert.match(
      captureScopeViolations(fixtureBase(`capture-scope-${name}`)).join('\n'),
      new RegExp(`graphics_capture\\.rs uses ${name}, which reaches beyond the game window`),
      `${name} must fail the capture scope rule`,
    );
  }
});

test('the capture scope rule rejects a screen device context and any other item constructor (CAP-04)', () => {
  for (const fixture of ['capture-scope-GetDC-None', 'capture-scope-GetDC-HWND0']) {
    assert.match(
      captureScopeViolations(fixtureBase(fixture)).join('\n'),
      /window_capture\.rs calls GetDC on the screen, not on the game window/,
      fixture,
    );
  }
  assert.match(
    captureScopeViolations(fixtureBase('capture-scope-CreateForOther')).join('\n'),
    /graphics_capture\.rs uses CreateForSomething; CreateForWindow is the only capture item constructor/,
  );
});

test('the capture scope rule runs over every app-crate file, not only the two adapters (CAP-04)', () => {
  const violations = captureScopeViolations(fixtureBase('capture-scope-other-file')).join('\n');
  assert.match(
    violations,
    /src\/other\.rs uses TryCreateFromDisplayId, which reaches beyond the game window/,
  );
  assert.match(violations, /src\/other\.rs uses GetDCEx, which reaches beyond the game window/);
  assert.match(violations, /src\/other\.rs calls GetDC outside the two capture adapters/);
  assert.match(violations, /src\/other\.rs uses CreateForWindow outside the two capture adapters/);
});

test('the capture scope rule also scans build scripts and the other agent crates (CAP-04)', () => {
  const violations = captureScopeViolations(fixtureBase('capture-scope-other-crates')).join('\n');
  assert.match(violations, /^build\.rs uses GetDCEx, which reaches beyond the game window$/m);
  assert.match(violations, /^core\/src\/x\.rs uses GetDCEx, which reaches beyond the game window$/m);
});

test('the capture scope rule accepts CreateForWindow and GetDC on the game window (CAP-04)', () => {
  assert.deepEqual(captureScopeViolations(fixtureBase('capture-scope-accepted')), []);
});

test('only the wrapper, the token store and the two clients call expose, and none logs an event', () => {
  assert.deepEqual(secretExposureViolations(root), []);
});

test('the expose rule rejects a call outside the allow-list', () => {
  assert.match(
    secretExposureViolations(fixtureBase('expose-outside')).join('\n'),
    /core\/src\/leak\.rs calls expose\(\) and is not on the allow-list/,
  );
});

test('the expose rule rejects a log event beside a call on the allow-list', () => {
  assert.match(
    secretExposureViolations(fixtureBase('expose-logged')).join('\n'),
    /adapters\/src\/http\/api_client\.rs calls expose\(\) and logs an event/,
  );
});

test('a stream event turns into one of the reviewed data variants only', () => {
  assert.deepEqual(streamVariantViolations(root), []);
});

test('the stream variant rule rejects a new variant', () => {
  assert.match(
    streamVariantViolations(fixtureBase('stream-new-variant')).join('\n'),
    /StreamItem::RunCommand is not on the reviewed list/,
  );
});

test('the HTTP adapters send contract bodies only: no frame, no raw body, no multipart', () => {
  assert.deepEqual(outgoingDataViolations(root), []);
});

test('the chat post names no frame type, sends no raw body and puts no name in telemetry', () => {
  assert.deepEqual(outgoingDataViolations(root), []);
  assert.deepEqual(chatPostTelemetryViolations(root), []);
});

test('the chat post rules reject a frame type, a raw body and a name in a span or an event', () => {
  const base = fixtureBase('chat-post-leak');
  const violations = outgoingDataViolations(base).join('\n');
  assert.match(violations, /core\/src\/chat_post\.rs names a frame or pixel type/);
  assert.match(violations, /core\/src\/chat_post\.rs sends a raw body, a multipart part or an image/);
  const telemetry = chatPostTelemetryViolations(base);
  assert.equal(telemetry.length, 3, telemetry.join('\n'));
  assert.match(telemetry.join('\n'), /core\/src\/chat_post\.rs puts the name or the observation in a span/);
});

test('the name-in-telemetry rule also rejects a name in a span or an event of the HTTP adapters', () => {
  const telemetry = chatPostTelemetryViolations(fixtureBase('adapters-http-leak'));
  assert.equal(telemetry.length, 2, telemetry.join('\n'));
  assert.match(
    telemetry.join('\n'),
    /adapters\/src\/http\/leak\.rs puts the name or the observation in a span/,
  );
});

test('the outgoing data rule rejects a frame type and a raw body', () => {
  const violations = outgoingDataViolations(fixtureBase('outgoing-frame')).join('\n');
  assert.match(violations, /names a frame or pixel type/);
  assert.match(violations, /sends a raw body, a multipart part or an image/);
});

test('the expose rule rejects a print macro and a format! that is not the Bearer header', () => {
  for (const [fixture, message] of [
    ['expose-println', /calls expose\(\) and prints/],
    ['expose-eprintln', /calls expose\(\) and prints/],
    ['expose-dbg', /calls expose\(\) and prints/],
    ['expose-format', /inside a format! that is not the Bearer header/],
  ]) {
    assert.match(secretExposureViolations(fixtureBase(fixture)).join('\n'), message, fixture);
  }
});

test('the test-module cut starts at a module, so an early cfg(test) use hides nothing', () => {
  assert.match(
    secretExposureViolations(fixtureBase('expose-after-cfg-use')).join('\n'),
    /core\/src\/early\.rs calls expose\(\) and is not on the allow-list/,
  );
  assert.equal(nonTestText('fn a() {}\n#[cfg(test)]\nmod tests {\n fn b() {}\n}\n').includes('fn b'), false);
  assert.equal(nonTestText('#[cfg(test)]\nuse x::y;\nfn real() {}\n').includes('fn real'), true);
});

test('the outgoing data rule covers the span exporter client too', () => {
  const violations = outgoingDataViolations(fixtureBase('outgoing-relay')).join('\n');
  assert.match(violations, /relay_client\.rs names a frame or pixel type/);
  assert.match(violations, /relay_client\.rs sends more than the one protobuf batch body/);
  assert.match(violations, /relay_client\.rs sends a raw body, a multipart part or an image/);
});

test('the diagnostics switch is read only by the span processor and the export loop (OBT-17)', () => {
  assert.deepEqual(diagnosticsSwitchViolations(root), []);
});

test('every span the agent starts is classified for the production export (ATF-07)', () => {
  assert.deepEqual(unclassifiedSpanViolations(root), []);
});

test('the span class rule rejects a span named nowhere and accepts the listed, vision and run names', () => {
  const violations = unclassifiedSpanViolations(fixtureBase('span-unclassified')).join('\n');
  assert.match(
    violations,
    /core\/src\/forgotten\.rs starts the span agent\.forgotten, which tier\.rs does not classify/,
  );
  assert.match(violations, /tier\.rs lists agent\.stale, which no non-test code starts/);
  assert.doesNotMatch(
    violations,
    /agent\.vision\.read|agent\.run\.confirm|agent\.heartbeat|agent\.http\.stream|agent\.only_in_a_test/,
  );
});

test('the diagnostics switch rule rejects a reference from the HTTP adapters or core', () => {
  const violations = diagnosticsSwitchViolations(fixtureBase('diagnostics-switch-leak')).join('\n');
  assert.match(violations, /adapters\/src\/http\/heartbeat\.rs names the diagnostics switch/);
  assert.match(violations, /core\/src\/gate\.rs names the diagnostics switch/);
});

test('the instrument rule rejects arguments without skip_all', () => {
  assert.match(
    instrumentViolations(fixtureBase('instrument-without-skip')).join('\n'),
    /src\/app\.rs has #\[instrument\] without skip_all/,
  );
});

test('the fixture-read rule rejects a default feature', () => {
  assert.match(
    fixtureReadViolations(fixtureBase('fixture-read-default')).join('\n'),
    /Cargo\.toml enables fixture-read by default/,
  );
});

test('the fixture-read rule rejects a default feature in the adapters manifest', () => {
  assert.match(
    fixtureReadViolations(fixtureBase('fixture-read-default-adapters')).join('\n'),
    /adapters\/Cargo\.toml enables fixture-read by default/,
  );
});

test('the AGS-01 rule rejects a [features] table in core', () => {
  const manifest = readText(
    'scripts/test/fixtures/agent-rules/core-features-table/apps/agent/src-tauri/core/Cargo.toml',
  );
  assert.match(manifest, CORE_FEATURES_TABLE);
});

test('the AGS-01 rule rejects an optional dependency in core', () => {
  const manifest = readText(
    'scripts/test/fixtures/agent-rules/core-optional-dependency/apps/agent/src-tauri/core/Cargo.toml',
  );
  assert.match(manifest, OPTIONAL_DEPENDENCY);
  assert.doesNotMatch(manifest, CORE_FEATURES_TABLE, 'this fixture is rejected by the optional rule alone');
});

test('the app registers the updater plugin whenever the updater adapter uses it', () => {
  const adapter = crateFile(root, 'src/adapters/updater.rs') ?? '';
  const app = crateFile(root, 'src/app.rs') ?? '';
  if (!adapter.includes('UpdaterExt')) return;
  assert.match(
    app,
    /tauri_plugin_updater::Builder/,
    'the updater adapter calls app.updater(), which needs the plugin registered on the builder',
  );
});

test('the AGS-01 rule accepts dependency feature lists', () => {
  const manifest = readText(`${agentTauri}/core/Cargo.toml`);
  assert.match(manifest, /features\s*=/, 'core lists features on its dependencies, which AGS-01 allows');
  assert.doesNotMatch(manifest, CORE_FEATURES_TABLE);
  assert.doesNotMatch(manifest, OPTIONAL_DEPENDENCY);
});

test('tauri.conf.json keeps the hardened shell', () => {
  const conf = readJson(`${agentTauri}/tauri.conf.json`);
  assert.equal(
    conf.version,
    '../package.json',
    'the version has one source, apps/agent/package.json (AGS-04)',
  );
  assert.equal(conf.build.frontendDist, '../dist');
  assert.equal(conf.build.beforeBuildCommand, '', 'no command runs before the build (release supply chain)');
  assert.equal(conf.build.features, undefined, 'the app enables no build features in the config');
  assert.equal(conf.app.withGlobalTauri, false);
  assert.equal(conf.app.security.csp, CSP);
  assert.deepEqual(
    conf.app.windows.map((window) => window.label),
    ['main'],
    'one window, labelled main',
  );
});

test('the window gets exactly listen, unlisten, get_agent_state, get_new_code, get_consent, set_consent, set_hotkey, get_diagnostics, set_diagnostics, open_site and set_tray_menu', () => {
  const capability = readJson(`${agentTauri}/capabilities/main.json`);
  assert.deepEqual(capability.windows, ['main']);
  assert.deepEqual(
    [...capability.permissions].sort(),
    [
      // The window asks once, on mount, for the last state the core published (PCF-04): a read; it carries no input.
      'allow-get-agent-state',
      'allow-get-consent',
      // The player's "send diagnostics" switch (OBT-14, OBT-15): read and save only; it carries no span and no secret.
      'allow-get-diagnostics',
      'allow-get-new-code',
      // The window's link out (AGW-10): the app's own command, which takes a target name from a closed list and builds
      // the address in Rust. None of the opener plugin's permissions (opener:*) reaches the window.
      'allow-open-site',
      'allow-set-consent',
      'allow-set-diagnostics',
      // The window saves the player's accept-hotkey choice (AST-01); the command sends nothing to the game.
      'allow-set-hotkey',
      // The three translated texts of the tray menu (AGW-11): the items and what they do are fixed in Rust; a text is
      // cleaned and capped there, and the window gets no tray, menu or window-control permission of its own.
      'allow-set-tray-menu',
      'core:event:allow-listen',
      'core:event:allow-unlisten',
    ],
    'no updater, shell, fs or http permission reaches the window',
  );
});

// The IPC permissions: a command the window calls needs a handler, a manifest entry and an allow-* permission, or Tauri 2
// refuses the call at run time (the capture consent button failed that way). Pure functions, checked on the sources.
const kebab = (name) => name.replaceAll('_', '-');

export function handlerCommands(appRs) {
  const body = /generate_handler!\s*\[([^\]]*)\]/.exec(appRs)?.[1] ?? '';
  return body
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
    .sort();
}

export function manifestCommands(buildRs) {
  const body = /\.commands\(\s*&\[([^\]]*)\]/.exec(buildRs)?.[1] ?? '';
  return [...body.matchAll(/"([^"]+)"/g)].map((match) => match[1]).sort();
}

export function uiCommands(sources) {
  const found = new Set();
  for (const source of sources) {
    for (const match of source.matchAll(/_COMMAND\s*=\s*'([a-z0-9_]+)'/g)) found.add(match[1]);
    for (const match of source.matchAll(/\binvoke(?:<[^>]*>)?\(\s*'([a-z0-9_]+)'/g)) found.add(match[1]);
  }
  return [...found].sort();
}

export function commandPermissionProblems({ handlers, manifest, permissions, ui }) {
  const problems = [];
  const allowed = permissions.filter((name) => name.startsWith('allow-'));
  for (const command of handlers) {
    if (!manifest.includes(command))
      problems.push(`${command} is a handler but not in the app manifest (build.rs)`);
    if (!allowed.includes(`allow-${kebab(command)}`))
      problems.push(`${command} is a handler but allow-${kebab(command)} is not in capabilities/main.json`);
  }
  for (const command of manifest)
    if (!handlers.includes(command)) problems.push(`${command} is in the app manifest but not a handler`);
  for (const permission of allowed)
    if (!handlers.some((command) => permission === `allow-${kebab(command)}`))
      problems.push(`${permission} is allowed but no handler matches it`);
  for (const command of ui)
    if (!handlers.includes(command))
      problems.push(`the UI invokes ${command}, which is not a registered handler`);
  return problems;
}

const uiSourceFiles = (dir) =>
  readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return uiSourceFiles(relative);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [relative] : [];
  });

test('every window command has a handler, a manifest entry and an IPC permission', () => {
  const capability = readJson(`${agentTauri}/capabilities/main.json`);
  const input = {
    handlers: handlerCommands(readText(`${agentTauri}/src/app.rs`)),
    manifest: manifestCommands(readText(`${agentTauri}/build.rs`)),
    permissions: capability.permissions,
    ui: uiCommands(uiSourceFiles('apps/agent/src').map(readText)),
  };
  assert.ok(input.handlers.length >= 3, 'the handler list is read');
  assert.ok(input.ui.length >= 3, 'the UI commands are read');
  assert.deepEqual(commandPermissionProblems(input), []);
});

test('the command permission check rejects a handler without manifest entry or permission', () => {
  const problems = commandPermissionProblems({
    handlers: ['get_consent', 'get_new_code', 'set_consent'],
    manifest: ['get_new_code'],
    permissions: ['allow-get-new-code', 'allow-stale', 'core:event:allow-listen'],
    ui: ['get_consent', 'unknown_command'],
  });
  assert.equal(problems.length, 6, problems.join('\n'));
});

// AGS-01: core declares no Cargo features. A `features = [...]` list on a dependency is not a feature of core; a
// `[features]` table or an `optional = true` dependency (an implicit feature) is.
const CORE_FEATURES_TABLE = /^\s*\[features\]/m;
const OPTIONAL_DEPENDENCY = /\boptional\s*=\s*true\b/;

test('core has no tauri dependency', () => {
  const manifest = readText(`${agentTauri}/core/Cargo.toml`);
  assert.doesNotMatch(manifest, /^\s*tauri[\w-]*\s*[=.]/m, 'core/Cargo.toml names no tauri crate');
  assert.doesNotMatch(manifest, CORE_FEATURES_TABLE, 'core/Cargo.toml has no [features] table (AGS-01)');
  assert.doesNotMatch(
    manifest,
    OPTIONAL_DEPENDENCY,
    'core/Cargo.toml has no optional dependency, an implicit feature (AGS-01)',
  );
  for (const file of ['core/src/lib.rs']) {
    assert.doesNotMatch(readText(`${agentTauri}/${file}`), /\btauri\b/, `${file} does not use tauri`);
  }
});

const UPDATER_ENDPOINT =
  'https://github.com/pedromoraisf/d2rmatchmaking/releases/latest/download/latest.json';
const UPDATER_PUBKEY_PENDING = 'MAINTAINER_PUBKEY_PENDING';

test('the bundle names an .ico icon that exists, which the Windows installers require', () => {
  const { icon } = readJson(`${agentTauri}/tauri.conf.json`).bundle;
  const ico = icon.find((file) => file.endsWith('.ico'));
  assert.ok(ico, 'bundle.icon lists an .ico file');
  assert.ok(existsSync(path.join(root, agentTauri, ico)), `${ico} exists`);
});

test('updater checks the latest release over https, with no insecure transport', () => {
  const conf = readJson(`${agentTauri}/tauri.conf.json`);
  assert.deepEqual(
    conf.plugins.updater.endpoints,
    [UPDATER_ENDPOINT],
    'the endpoint is the latest release (AD-049)',
  );
  assert.equal(
    conf.plugins.updater.dangerousInsecureTransportProtocol,
    undefined,
    'no insecure transport for the updater (AGS-24)',
  );
  assert.equal(
    conf.bundle.createUpdaterArtifacts,
    true,
    'the updater artifacts are signed at release (AGS-24)',
  );
});

test('updater checks the latest release with the embedded key', () => {
  const pubkey = readJson(`${agentTauri}/tauri.conf.json`).plugins.updater.pubkey;
  assert.notEqual(pubkey, UPDATER_PUBKEY_PENDING, 'the maintainer public key replaces the placeholder');
  assert.match(pubkey, /^[A-Za-z0-9+/=]{20,}$/, 'the public key is base64');
});

// AGS-21 / design.md § Mutation scope: cargo-mutants examines the domain and the migrated rule modules and nothing else.
test('mutation covers the core rule modules', () => {
  const toml = readText(`${agentTauri}/.cargo/mutants.toml`);
  const globs = toml.match(/examine_globs\s*=\s*\[([^\]]*)\]/);
  assert.ok(globs, 'mutants.toml declares examine_globs');
  const scoped = [...globs[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]).sort();
  assert.deepEqual(scoped, [
    'adapters/src/http/sse.rs',
    'adapters/src/http/translate.rs',
    'adapters/src/telemetry/queue.rs',
    'adapters/src/telemetry/relay_client.rs',
    'adapters/src/telemetry/sanitize.rs',
    'core/src/automap_name.rs',
    'core/src/beat.rs',
    'core/src/chat_step.rs',
    'core/src/check_update.rs',
    'core/src/follow_stream.rs',
    'core/src/game_search_reader.rs',
    'core/src/pair.rs',
    'core/src/party.rs',
    'core/src/post_observation.rs',
    'core/src/screen_reader.rs',
    'domain/src/**/*.rs',
  ]);
});

// The read-only boundary's ban lists (design.md § Read-only boundary; ADR 010; NFR-04). Every name below is required: a
// config without it fails. The lists may grow; they may not shrink.
const REQUIRED_BANNED_CRATES = [
  'sysinfo',
  'process-memory',
  'read-process-memory',
  'proc-maps',
  'memprocfs',
  'ntapi',
  'dll-syringe',
  'retour',
  'detour',
  'minhook',
  'enigo',
  'rdev',
  'inputbot',
  'device_query',
  'willhook',
  'rustautogui',
  'autopilot',
  'mouse-rs',
  'pcap',
  'pnet',
  'windivert',
  'winapi',
  'tauri-plugin-shell',
  'tauri-plugin-fs',
  'tauri-plugin-http',
  'tauri-plugin-global-shortcut',
];
const REQUIRED_DISALLOWED_TYPES = ['std::process::Command', 'tokio::process::Command'];
const REQUIRED_DISALLOWED_METHODS = [
  'windows::Win32::System::Diagnostics::ToolHelp::Toolhelp32ReadProcessMemory',
  'windows::Win32::System::Threading::OpenProcess',
  'windows::Win32::System::Diagnostics::Debug::ReadProcessMemory',
  'windows::Win32::System::Diagnostics::Debug::WriteProcessMemory',
  'windows::Win32::UI::Input::KeyboardAndMouse::SendInput',
  'windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState',
  // Input to other windows and screen-hook calls the capture never needs (ADR 010, AGS-20).
  'windows::Win32::UI::WindowsAndMessaging::PostMessageW',
  'windows::Win32::UI::WindowsAndMessaging::SendMessageW',
  'windows::Win32::UI::WindowsAndMessaging::SetWindowsHookExW',
  'windows::Win32::UI::WindowsAndMessaging::SetWindowsHookExA',
  'windows::Win32::UI::Accessibility::SetWinEventHook',
  'windows::Win32::Graphics::Gdi::BitBlt',
  'windows::Win32::Graphics::Gdi::StretchBlt',
  'windows::Win32::Graphics::Gdi::GetPixel',
  'windows::Win32::Graphics::Gdi::GetWindowDC',
  'reqwest::ClientBuilder::danger_accept_invalid_certs',
  'reqwest::ClientBuilder::danger_accept_invalid_hostnames',
];

// The body of one `key = [ … ]` list, from its header to the line that closes it.
const listBody = (text, header) => {
  const start = text.indexOf(header);
  if (start < 0) return '';
  return text.slice(start, text.indexOf('\n]', start));
};

const namesIn = (body, pattern) => new Set([...body.matchAll(pattern)].map((match) => match[1]));

const DENY_CRATE = /\{\s*crate\s*=\s*"([^"]+)"/g;
const CLIPPY_PATH = /\{\s*path\s*=\s*"([^"]+)"/g;

const bannedCrateViolations = (deny) => {
  const found = namesIn(listBody(deny, 'deny = ['), DENY_CRATE);
  const missing = REQUIRED_BANNED_CRATES.filter((crate) => !found.has(crate));
  const wildcards = /^wildcards\s*=\s*"deny"/m.test(deny) ? [] : ['deny.toml does not deny wildcards'];
  return [...missing.map((crate) => `deny.toml does not ban crate ${crate}`), ...wildcards];
};

const clippyViolations = (clippy) => {
  const types = namesIn(listBody(clippy, 'disallowed-types = ['), CLIPPY_PATH);
  const methods = namesIn(listBody(clippy, 'disallowed-methods = ['), CLIPPY_PATH);
  return [
    ...REQUIRED_DISALLOWED_TYPES.filter((path) => !types.has(path)).map(
      (path) => `clippy.toml does not disallow type ${path}`,
    ),
    ...REQUIRED_DISALLOWED_METHODS.filter((path) => !methods.has(path)).map(
      (path) => `clippy.toml does not disallow method ${path}`,
    ),
  ];
};

// The config with every line that names `needle` removed: one entry taken out, nothing else changed.
const without = (text, needle) =>
  text
    .split('\n')
    .filter((line) => !line.includes(needle))
    .join('\n');

test('deny.toml bans every crate of the read-only boundary', () => {
  assert.deepEqual(bannedCrateViolations(readText(`${agentTauri}/deny.toml`)), []);
});

test('removing any banned crate from deny.toml fails', () => {
  const deny = readText(`${agentTauri}/deny.toml`);
  for (const crate of REQUIRED_BANNED_CRATES) {
    assert.deepEqual(
      bannedCrateViolations(without(deny, `crate = "${crate}"`)),
      [`deny.toml does not ban crate ${crate}`],
      `removing ${crate} must fail`,
    );
  }
  assert.deepEqual(bannedCrateViolations(deny.replace('wildcards = "deny"', 'wildcards = "allow"')), [
    'deny.toml does not deny wildcards',
  ]);
});

// Clippy reads only the nearest clippy.toml, so every agent config repeats the boundary list (AGS-22, AHM-04).
const AGENT_CLIPPY_FILES = [
  `${agentTauri}/clippy.toml`,
  `${agentTauri}/domain/clippy.toml`,
  `${agentTauri}/boundary-fixtures/domain-clock/clippy.toml`,
];

test('every agent clippy.toml disallows every boundary type and method', () => {
  for (const file of AGENT_CLIPPY_FILES) {
    assert.deepEqual(clippyViolations(readText(file)), [], `${file} must disallow the whole boundary list`);
  }
});

test('removing any disallowed type or method from clippy.toml fails', () => {
  const clippy = readText(`${agentTauri}/clippy.toml`);
  for (const path of REQUIRED_DISALLOWED_TYPES) {
    assert.deepEqual(
      clippyViolations(without(clippy, `path = "${path}"`)),
      [`clippy.toml does not disallow type ${path}`],
      `removing ${path} must fail`,
    );
  }
  for (const path of REQUIRED_DISALLOWED_METHODS) {
    assert.deepEqual(
      clippyViolations(without(clippy, `path = "${path}"`)),
      [`clippy.toml does not disallow method ${path}`],
      `removing ${path} must fail`,
    );
  }
});

// game-search-reading GSR-06, GSR-12 (ADR 010, ADR 040): the agent reads the game-search screen for itself and sends nothing of
// it. Only the core and the domain name the reading; the gateway, the HTTP adapters, the wire translation, the messages the
// agent sends, the view the window shows, the generated contract and the shared contracts never do. The headless example (a
// fixture-only build that prints counts) and the OCR tooling that reads the maintainer's prints are the two other places.
const GAME_SEARCH_NAMES = /game_search|GameSearch|game-search|gameSearch|GameRow|JoinAnswer/;
// The remote configuration's own fields (game-search-reading T15): the five words and the list region the contract carries,
// spelled as the wire reader, the contract and the generated types spell them. An EXACT list, matched with word boundaries and
// applied to the three adapter files that carry the contract only (`GAME_SEARCH_CONFIG_FILES`): a name that merely starts or ends
// like one (`GameSearchListRow`, `game_search_list_rows`, `gameSearchTabs`, `GameSearchFullReading`) is still the reading.
const GAME_SEARCH_CONFIG_WORDS = ['Tab', 'Players', 'Ok', 'Missing', 'Full'];
const GAME_SEARCH_CONFIG_NAMES = [
  ...[...GAME_SEARCH_CONFIG_WORDS, 'List'].flatMap((word) => [
    `gameSearch${word}`,
    `game_search_${word.toLowerCase()}`,
  ]),
  ...GAME_SEARCH_CONFIG_WORDS.flatMap((word) => [
    `AgentConfigPhrasesEnGameSearch${word}`,
    `AgentConfigPhrasesPtBrGameSearch${word}`,
  ]),
  'AgentConfigRegionsGameSearchList',
];
const GAME_SEARCH_CONFIG_FIELDS = new RegExp(`\\b(?:${GAME_SEARCH_CONFIG_NAMES.join('|')})\\b`, 'g');
const GAME_SEARCH_CONFIG_FILES = [
  'adapters/src/remote_config.rs',
  'adapters/src/contracts/generated.rs',
  'adapters/src/contracts/schemas.rs',
];
const GAME_SEARCH_ALLOWED = [
  'adapters/examples/headless.rs', // fixture-read only: one line of counts per look
  'src/ocr_check.rs', // the maintainer's prints, read from a local folder
  'src/game_search_check.rs', // the verdict on those prints: counts and fixed words only
];
const GAME_SEARCH_ALLOWED_DIRS = ['src/ocr_variations/'];
const GAME_SEARCH_SILENT = [
  'core/src/messages.rs',
  'core/src/ports.rs',
  'core/src/view.rs',
  'core/src/hub.rs',
  'core/src/post_observation.rs',
  'adapters/src/contracts/generated.rs',
  'adapters/src/http/translate.rs',
];

// The only files of the core that may name the reading, each for a reason: the reader itself; the screen loop that asks it after
// `Unknown` (`ScreenPorts.game_search`); the device state that holds the reading in memory; the runtime handle's accessor for
// the headless agent's line; `lib.rs`'s `mod` line; and `reading_pins.rs`, whose test-only comments name the feature. Any other
// core module naming it (a sender, a message, a view) fails, so a new module cannot carry the reading out unnoticed.
const GAME_SEARCH_CORE = [
  'core/src/game_search_reader.rs',
  'core/src/watch_screen.rs',
  'core/src/device_state.rs',
  'core/src/runtime.rs',
  'core/src/lib.rs',
  'core/src/reading_pins.rs',
];

/** The text of a file without the few names it may carry: the production `None`, the `mod` line of the prints check and, in the three adapter files that carry the contract, the configuration's exact field names. */
function withoutAllowedNames(file) {
  const text = file.text.replace(/game_search:\s*None,?/g, '').replace(/pub mod game_search_check;/g, '');
  return GAME_SEARCH_CONFIG_FILES.includes(file.path) ? text.replace(GAME_SEARCH_CONFIG_FIELDS, '') : text;
}

/** The files of `files` ({ path, text }, paths relative to apps/agent/src-tauri) that name the game-search reading where they must not. */
export function gameSearchLeaks(files) {
  return (
    files
      // The production agent passes `game_search: None` in its ports: the one mention allowed anywhere. Passing a reader there
      // is F4's change, with the opt-in (ADR 040), and fails this rule until F4 amends it.
      .filter((file) => GAME_SEARCH_NAMES.test(withoutAllowedNames(file)))
      .filter((file) => {
        if (GAME_SEARCH_SILENT.includes(file.path)) return true;
        if (file.path.startsWith('core/src/')) return !GAME_SEARCH_CORE.includes(file.path);
        if (GAME_SEARCH_ALLOWED.includes(file.path)) return false;
        if (GAME_SEARCH_ALLOWED_DIRS.some((dir) => file.path.startsWith(dir))) return false;
        return file.path.startsWith('adapters/src/') || file.path.startsWith('src/');
      })
      .map((file) => file.path)
  );
}

function rustFilesUnder(dir) {
  const out = [];
  for (const entry of readdirSync(path.join(root, agentTauri, dir), { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...rustFilesUnder(relative));
    else if (entry.name.endsWith('.rs')) out.push(relative);
  }
  return out;
}

test('nothing of the game-search reading is sent: only the core and the domain name it (GSR-06)', () => {
  const files = ['adapters/src', 'adapters/examples', 'src', 'core/src']
    .flatMap((dir) => rustFilesUnder(dir))
    .map((file) => ({ path: file, text: readText(`${agentTauri}/${file}`) }));
  assert.deepEqual(gameSearchLeaks(files), []);
  const contracts = readText('packages/contracts/src/http/common.ts');
  assert.doesNotMatch(
    contracts,
    GAME_SEARCH_NAMES,
    'the shared contracts do not know the game-search screen',
  );
});

test('the game-search rule fails on each place the reading must not appear (GSR-06)', () => {
  const planted = (file) => [{ path: file, text: 'use d2rmm_agent_domain::game_search::GameRow;' }];
  for (const file of [
    'adapters/src/http/gateway.rs',
    'adapters/src/http/translate.rs',
    'adapters/src/contracts/generated.rs',
    'src/main.rs',
    'src/app.rs',
    'core/src/messages.rs',
    'core/src/ports.rs',
    'core/src/view.rs',
    'core/src/post_observation.rs',
  ]) {
    assert.deepEqual(gameSearchLeaks(planted(file)), [file], file);
  }
  for (const file of [
    'core/src/game_search_reader.rs',
    'core/src/watch_screen.rs',
    'core/src/device_state.rs',
    'core/src/runtime.rs',
    'core/src/lib.rs',
    'core/src/reading_pins.rs',
    'adapters/examples/headless.rs',
    'src/ocr_check.rs',
    'src/game_search_check.rs',
    'src/ocr_variations/run.rs',
  ]) {
    assert.deepEqual(gameSearchLeaks(planted(file)), [], file);
  }
  // The configuration's own field names are not the reading (T15): they may appear in the wire reader, the generated contract
  // and its schema; anything else of the reading still may not.
  for (const file of [
    'adapters/src/remote_config.rs',
    'adapters/src/contracts/generated.rs',
    'adapters/src/contracts/schemas.rs',
  ]) {
    const text =
      'game_search_tab: text(field(value, "gameSearchTab")), pub struct AgentConfigPhrasesEnGameSearchFull; game_search_list: area(x)';
    assert.deepEqual(gameSearchLeaks([{ path: file, text }]), [], file);
    assert.deepEqual(
      gameSearchLeaks([{ path: file, text: `${text} use game_search::GameRow;` }]),
      [file],
      file,
    );
    assert.deepEqual(
      gameSearchLeaks([{ path: file, text: `${text} let r: GameSearchReading;` }]),
      [file],
      file,
    );
    assert.deepEqual(
      gameSearchLeaks([{ path: file, text: `${text} GameSearchReader::new()` }]),
      [file],
      file,
    );
  }
  // The exemption is exact (game-search-reading T15, fix round 1): a name that only starts or ends like a configuration field is
  // still the reading, in the three adapter files too.
  for (const file of GAME_SEARCH_CONFIG_FILES) {
    for (const near of [
      'GameSearchListRow',
      'GameSearchFullReading',
      'GameSearchOkJoinAnswer',
      'game_search_list_rows',
      'game_search_okay',
      'gameSearchTabs',
      'AgentConfigPhrasesEnGameSearchFullRow',
      'AgentConfigRegionsGameSearchLists',
      'xgameSearchTab',
    ]) {
      assert.deepEqual(
        gameSearchLeaks([{ path: file, text: `let x = ${near};` }]),
        [file],
        `${file} ${near}`,
      );
    }
  }
  // The exact names are exempt in those three files only: planted anywhere else they are flagged.
  for (const file of [
    'adapters/src/http/gateway.rs',
    'adapters/src/http/client.rs',
    'src/main.rs',
    'src/app.rs',
    'core/src/sender.rs',
    'core/src/messages.rs',
    'core/src/remote_config.rs',
  ]) {
    for (const exact of GAME_SEARCH_CONFIG_NAMES) {
      assert.deepEqual(
        gameSearchLeaks([{ path: file, text: `let x = ${exact};` }]),
        [file],
        `${file} ${exact}`,
      );
    }
  }
  for (const exact of GAME_SEARCH_CONFIG_NAMES) {
    for (const file of GAME_SEARCH_CONFIG_FILES) {
      assert.deepEqual(gameSearchLeaks([{ path: file, text: `let x = ${exact};` }]), [], `${file} ${exact}`);
    }
  }
  // A new core module that names the reading, whatever it is called, is a leak until it is reviewed into the list above.
  for (const file of [
    'core/src/spotted_rooms.rs',
    'core/src/sender.rs',
    'core/src/chat_post.rs',
    'core/src/party.rs',
  ]) {
    assert.deepEqual(gameSearchLeaks(planted(file)), [file], file);
  }
  assert.deepEqual(
    gameSearchLeaks([{ path: 'core/src/spotted_rooms.rs', text: 'fn quiet() {}' }]),
    [],
    'a new core module that does not name it is fine',
  );
  assert.deepEqual(gameSearchLeaks([{ path: 'src/main.rs', text: 'fn main() {}' }]), []);
  assert.deepEqual(
    gameSearchLeaks([{ path: 'src/main.rs', text: 'game_search: None,' }]),
    [],
    'the field left empty',
  );
  assert.deepEqual(
    gameSearchLeaks([{ path: 'src/main.rs', text: 'game_search: Some(Arc::new(reader)),' }]),
    ['src/main.rs'],
    'a reader passed in production',
  );
  assert.deepEqual(
    gameSearchLeaks([{ path: 'src/lib.rs', text: 'pub mod game_search_check;' }]),
    [],
    'the app crate declares the prints check',
  );
  assert.deepEqual(
    gameSearchLeaks([
      { path: 'src/lib.rs', text: 'pub use d2rmm_agent_core::game_search_reader::GameSearchReader;' },
    ]),
    ['src/lib.rs'],
    'but not a reader',
  );
  for (const name of [
    'game_search',
    'GameSearchReading',
    'game-search',
    'gameSearch',
    'GameRow',
    'JoinAnswer',
  ]) {
    assert.deepEqual(
      gameSearchLeaks([{ path: 'src/main.rs', text: `let x = ${name};` }]),
      ['src/main.rs'],
      name,
    );
  }
});
