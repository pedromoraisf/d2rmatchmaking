# Agent window — Design (the build-channel switch only)

The rest of the feature is a window on the existing design system and needs no design. This file exists because the
diagnostics switch (AGW-13, AGW-14) crosses a layer boundary: a workflow variable, the window's bundler, the Rust app
and a test.

## Where the channel comes from

`D2RMM_CHANNEL` (`preview`, `staging`, `production`; unset is production), the variable the delivery platform already
sets for `tauri build` (ADR 033, `stage-build.yml`) and that `apps/agent/src-tauri/src/channel.rs` reads with
`option_env!`. No new name, no runtime setting.

```text
workflow ──D2RMM_CHANNEL──▶ pnpm --filter @d2rmm/agent build   (vite: reads it, defines DIAGNOSTICS_BUILD)
                      └──▶ tauri build                       (rust: option_env!, view filter)
```

## The window bundle

- `apps/agent/channel.ts` (a small module the Vite config and the tests both import, no I/O but the environment read)
  turns the variable into `{ channel, diagnostics }` with the same rules as `Channel::of`: unset is production, an
  exact name is accepted, anything else (empty, different case) throws, so the build fails.
- `vite.config.ts` calls it and sets `define: { __DIAGNOSTICS_BUILD__: <boolean literal> }`. The App imports the panel
  only inside `if (__DIAGNOSTICS_BUILD__) { … import('./diagnostics/DiagnosticsPanel.tsx') }`. With a `false` literal
  Rollup removes the branch and the module with its CSS and its locale files, which the panel alone imports
  (`locales/diagnostics.en.json`, `locales/diagnostics.pt-BR.json`). Vitest sets the flag per test file (`define`
  override) so both builds are tested.
- `build.assetsInlineLimit` is `0`: the CSP says `img-src 'self'`, and a small mascot inlined as a `data:` URL would be
  refused.

## The Rust side

- `src/channel.rs` gets one pure function, `shows_diagnostics(channel) -> bool` (preview and staging only), unit-tested
  for the three channels.
- "Compiled out" on the Rust side is a Cargo feature of the app crate, `diagnostics-panel` (off by default). With it
  off, `view_for_window(view)` sets `diagnostics` and `capture` to `None` (`#[cfg(not(feature = "diagnostics-panel"))]`)
  and with it on it passes the view through, so a production binary has no code that sends the panel's data to the
  window, even if its bundle were wrong. `stage-build.yml` passes `--features diagnostics-panel` after the `--` of
  `tauri build` for `preview` and `staging` only; `release-agent.yml` never does. The window's own commands for the
  "send diagnostics" choice (ADR 037, `get_diagnostics`/`set_diagnostics`) are not the panel and stay in every build.
- Two switches could drift (the bundle's `D2RMM_CHANNEL`, the binary's feature). `shows_diagnostics(channel)` is one
  pure function in `src/channel.rs` (preview and staging only), and the `--self-check` line gains a `diagnostics`
  check that fails when the feature and the channel disagree, so the smoke start of every installer catches it. A
  harness test also reads the two workflows and fails when one passes the channel without the feature or the reverse.
  The view type and the core do not
  change (rule 14 is untouched: `core/src/view.rs` is not a reading module, and nothing under
  `scripts/agent/reading-modules.json` changes).
- The tray menu model and the target table (`site-links`) sit beside it, also pure.

## The proof

`scripts/test/agent-window-channel.test.mjs` (harness test, runs with `pnpm test:harness`):

1. Builds the window three times with `vite.build` into temporary folders, `D2RMM_CHANNEL` unset, `preview` and
   `staging`.
2. Production output: no file contains the panel's marker (`data-diagnostics-panel`), none of the panel's locale keys
   (`diagnostics.panel.`), and no `diagnostics.*.json` chunk exists. Preview and staging outputs contain all three.
3. An unknown value (`prod`, `Production`, empty) fails the build.
4. A fixture bundle that contains the marker must be refused by the same scan function (the "rule must reject a fixture"
   pattern of `agent-source-rules`).
5. A source rule: nothing outside the panel's folder imports the panel statically, and no component reads
   `import.meta.env`, `localStorage`, the query string or a key press to decide the panel's presence.

The Windows build's `--self-check` already prints the channel; the maintainer's look at the preview installer is the
last proof (brief).

## How the agent's stories join the published Storybook (proposal, after #227 merges; a Batch 3 task that waits for the orchestrator)

- **Option 1 (recommended): a second glob in `packages/design-system/.storybook/main.ts`**:
  `'../../../apps/agent/src/**/*.stories.@(ts|tsx)'`. A glob is a path, not an import, so the dependency-cruiser rule
  `design-system-is-leaf` (the system imports no app) is not touched; to be checked on the real rule when #227 lands.
  The stories import only the agent's props-only views and fixtures (never `@tauri-apps/api`), and Storybook needs
  `storybook` and `@storybook/react-vite` as devDependencies of `@d2rmm/agent` at the system's version. Open points to
  check then: `check-stories` (it reads `packages/design-system` components, so agent stories are outside it, which is
  right), the visual-baseline flow (baselines live under `packages/design-system/visual/__screenshots__/`, the one
  place `scripts/check-images.mjs` allows; the agent's stories would write there too, named by story id), and the
  published `/design-system/` folder (it would then show the agent's states, which are drawn UI and no Blizzard asset).
- **Option 2: the agent's own small Storybook config** (`apps/agent/.storybook/main.ts`) reusing the system's preset and
  the same addons, with its own static build and no publication. Cost: a second Storybook CI job and no shared index.
- Until then, the stories exist as files, and the same fixtures run as the Vitest state gallery in both languages.
