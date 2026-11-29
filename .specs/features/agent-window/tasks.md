# Agent window — Tasks

Spec: `spec.md` · Design: `design.md` (the channel switch only) · Scenarios: `acceptance.feature` · Branch:
`feat/F3-agent-window` → `phase/F3`

Placement:

- The window's new code lives in `apps/agent/src/window/` (frame, six state views, terms screens, options screen,
  `windowState.ts`, `site-links`, fixtures, stories) and `apps/agent/src/diagnostics/` (the panel and its own locale
  files). `App.tsx` stays the only file that imports `@tauri-apps/api`; every view takes props, so a story renders it.
- The Rust parts sit in the app crate (`apps/agent/src-tauri/src/`): `site_links.rs`, `tray.rs`, `channel.rs` (one
  function), `app.rs` (commands, `view_for_window`), `channels.json` (`siteBase`). Nothing in the core, domain or
  adapters crates changes, and no module of `scripts/agent/reading-modules.json`.
- Strings: `apps/agent/src/shared/locales/{en,pt-BR}.json` (`window.*`) and `diagnostics.{en,pt-BR}.json` for the panel.
- The mascot vectors are copied from `docs/brand/logo/svg/` (primary, wink, rage) to `apps/agent/src/window/assets/`.
  Never a canvas asset, never a Blizzard asset, never a screenshot.

Rules:

- Tokens and components of `@d2rmm/design-system` only (`node scripts/design/check-tokens.mjs`); a missing component is
  reported, not drawn.
- `acceptance.feature` is never edited to make code pass. Old tests are migrated, not dropped (spec Decisions, 11).
- No mutation in any gate (the nightly runs it). A task that adds a Rust crate or a `tauri` feature runs
  `cargo deny --manifest-path apps/agent/src-tauri/Cargo.toml --locked check`.
- In a fresh checkout, run `pnpm --filter @d2rmm/agent build` once before the first push (lessons). Prefix Node
  commands with `PATH=/opt/node26/bin:$PATH` in a cloud session.
- "Agent unit gate" below means
  `pnpm --filter @d2rmm/agent exec vitest run && pnpm --filter @d2rmm/agent typecheck && pnpm --filter @d2rmm/agent lint`.

## Batch 1 — the six states and the terms, as stories (before any wiring)

- [x] T1 — `windowState(view, consent)` as one pure function with the priority order of AGW-02, the state fixtures
      (`AgentView` per state and cause) and the three mascot vectors; `build.assetsInlineLimit: 0` in `vite.config.ts`
      (CSP). Unit tests over a table of views and consents (AGW-02). Gate: agent unit gate
- [x] T2 — The window's strings in English and pt-BR (`window.*`: six states, links, footer, terms, options, errors),
      with `locales.test.ts` extended: same keys in both files, no empty value (AGW-15). Gate: agent unit gate
- [x] T3 — `WindowFrame` (320 × 440 box, mascot, status line, text, one link, footer with Settings, Terms, version)
      and state 1, "pair this PC": the code in two groups, minutes left, "Get a new code" when paused or rate
      limited. Component tests in both languages and a story (AGW-01, AGW-03, AGW-16). Gate:
      `pnpm --filter @d2rmm/agent exec vitest run && pnpm --filter @d2rmm/agent typecheck && pnpm --filter @d2rmm/agent lint && node scripts/design/check-tokens.mjs`
- [x] T4 — States 2 and 3, connected and ready check: the hotkey of the view in the line, no countdown, no Accept.
      Component tests and stories (AGW-04, AGW-05). Gate: same as T3
- [x] T5 — States 4 and 5, joining and presence confirmed: the game name in the display type, the reveal hint, the
      "another game" line, the confirmed line. Component tests and stories (AGW-06, AGW-07). Gate: same as T3
- [x] T6 — State 6, needs attention: one test and one story per cause (offline, update, hotkey refused, pairing
      failed, no frame), dimmed mascot, status text beside the colour (AGW-08, NFR-13). Gate: same as T3
- [x] T7 — The first-run capture terms and the full-text screen (back control, scrolling in its own box, "I agree" /
      "Withdraw consent" by the consent given), as props-only views with tests and stories (AGW-09). Gate: same as T3

Stories are written beside the components. Storybook finds them only when its glob and the agent's devDependencies are
added (spec Decisions, 9), which waits for the design-system part 2 worker; until then the component tests render the
same fixtures in both languages as the state gallery.

## Batch 2 — wiring, the Rust side, the tray and the build-channel switch

- [x] T8 — Site links: `siteBase` per channel in `channels.json` (and the field in `agent-channel.mjs`'s check and the
      channel tests), the closed target list and URL builder (`site_links.rs`, one table of name → path, every path `/`
      until the owning feature adds its route), the `open_site` command taking a target name, opened through
      `tauri-plugin-opener` from Rust only, and a capability that grants the window `allow-open-site` and none of the
      plugin's permissions. Unit tests of every target, of an unknown name (opens nothing) and of the three channels'
      bases. Gate:
      `cargo nextest run --manifest-path apps/agent/src-tauri/Cargo.toml -p d2rmm-agent --lib && cargo deny --manifest-path apps/agent/src-tauri/Cargo.toml --locked check && cargo clippy --manifest-path apps/agent/src-tauri/Cargo.toml -p d2rmm-agent --all-targets -- -D warnings && node --test scripts/test/agent-source-rules.test.mjs scripts/test/delivery-workflows.test.mjs`
- [x] T9 — `tauri.conf.json` window 320 × 440, not resizable, with the test that pins it (AGW-01); `shows_diagnostics` for the
      three channels, the `diagnostics-panel` Cargo feature, `view_for_window` (drops `diagnostics` and `capture`
      without the feature) and the `--self-check` `diagnostics` check (AGW-14, Rust half). Gate: `cargo nextest run --manifest-path apps/agent/src-tauri/Cargo.toml -p d2rmm-agent --lib && node --test scripts/test/agent-source-rules.test.mjs`
- [x] T10 — The tray: the menu model (items and order, pure), the `tray-icon` feature of `tauri`, the tray built in the
      Windows shell, close hides the window, "Open window", "Agent options…" (emits an event the window listens to) and
      "Quit" (AGW-11). Gate: `cargo nextest run --manifest-path apps/agent/src-tauri/Cargo.toml -p d2rmm-agent --lib && cargo deny --manifest-path apps/agent/src-tauri/Cargo.toml --locked check && cargo clippy --manifest-path apps/agent/src-tauri/Cargo.toml -p d2rmm-agent --all-targets -- -D warnings`
- [x] T11 — `App.tsx` wiring: the terms first until consent, `windowState` picks the screen, the links call `open_site`
      with a target name, the full terms screen and back. The old `ConsentView`, `PairingView`, `StatusView` tests are
      migrated onto the new views (AGW-02, AGW-09, AGW-10). Gate: agent unit gate
- [x] T12 — The options screen from the tray: capture terms (state, full text link, withdraw or allow), the accept
      hotkey field with its refusal codes, and "Send diagnostics" with its tier notice and failure lines. The
      `HotkeysView`, `TelemetryView` and `ConsentView` tests are migrated one to one (AGW-12, OBT-14…17, AST-01).
      Gate: agent unit gate
- [x] T13 — The channel switch and the panel: `apps/agent/channel.ts`, the `define` in `vite.config.ts`, the
      dynamically imported `DiagnosticsPanel` open by default with its own locale files and the data of today's
      `DiagnosticsView`, tests of the panel and of the flag in both values (AGW-13, AGW-14, AGW-15). Gate: agent unit gate
      and `D2RMM_CHANNEL=preview pnpm --filter @d2rmm/agent build && pnpm --filter @d2rmm/agent build`
- [x] T14 — The source-rule test of `design.md`: builds the window for production, preview and staging, scans the
      output, fails on an unknown channel, and rejects a leaking fixture. Gate:
      `node --test scripts/test/agent-window-channel.test.mjs && pnpm test:harness`

## Batch 3 — delivery, cleanup, acceptance and the final gate

The Storybook join (`design.md`, last section) is a task of its own that waits for the orchestrator's word and for #227;
it is added here when it is cleared.

- [x] T15 — `stage-build.yml` passes `D2RMM_CHANNEL` to the step that builds the window and `--features
diagnostics-panel` to `tauri build` for preview and staging; `release-agent.yml` passes neither (production).
      `ci.yml`, `nightly.yml` and `ocr-real.yml` are not edited. Workflow tests updated, including the consistency
      test of design.md. Gate:
      `node --test scripts/test/delivery-workflows.test.mjs scripts/test/release-workflows.test.mjs scripts/test/telemetry-flags.test.mjs`
- [x] T16 — Remove the views and locale keys nothing uses any more, add the source rule that no component of the window
      holds literal text, and the keyboard and contrast tests of every state (AGW-15, AGW-16). Gate: agent unit gate and
      `node scripts/design/check-tokens.mjs && node --test scripts/test/agent-source-rules.test.mjs`
- [x] T17 — Acceptance: `@AGW-17` and `@AGW-18` pass, and the existing `@RDY-07` and `@ARL-03` scenarios still pass;
      `bddgen` runs over the whole suite after the last step-file edit. Needs Docker, the built site and API (cloud
      sessions: start `dockerd`, use an empty `DOCKER_CONFIG`, build `@d2rmm/web` and `@d2rmm/api` first). Gate:
      `pnpm --filter ./tests/acceptance run test:acceptance --grep "@AGW-1[78]|@RDY-07|@ARL-03" --trace off`
- [x] T18 — Docs: the agent README (window, tray, channels and the panel), `docs/engineering/delivery.md` (the channel
      reaches the window bundle, the site base), `docs/engineering/telemetry.md` untouched; `pnpm specs:check` green.
      Gate: `pnpm specs:check && pnpm exec prettier --check .specs/features/agent-window apps/agent/README.md docs/engineering/delivery.md`
- [x] T19 — Final gate and the AGW-17 proof: the reading modules and `packages/contracts` are identical to
      `origin/phase/F3`, then everything CI runs on the agent. Gate:
      `pnpm check && cargo nextest run --manifest-path apps/agent/src-tauri/Cargo.toml --workspace && cargo clippy --manifest-path apps/agent/src-tauri/Cargo.toml --workspace --all-targets -- -D warnings && cargo deny --manifest-path apps/agent/src-tauri/Cargo.toml --locked check && git diff --exit-code origin/phase/F3 -- packages/contracts apps/agent/src-tauri/domain/src/anchors.rs apps/agent/src-tauri/domain/src/character_screen.rs apps/agent/src-tauri/domain/src/characters.rs apps/agent/src-tauri/domain/src/layout.rs apps/agent/src-tauri/domain/src/game_name_match.rs apps/agent/src-tauri/domain/src/language.rs apps/agent/src-tauri/domain/src/vocabulary.rs apps/agent/src-tauri/domain/src/vision.rs apps/agent/src-tauri/domain/src/name_diff.rs apps/agent/src-tauri/domain/src/hud_track.rs apps/agent/src-tauri/domain/src/remote_config.rs apps/agent/src-tauri/domain/src/chat.rs apps/agent/src-tauri/core/src/party.rs apps/agent/src-tauri/core/src/screen_reader.rs apps/agent/src-tauri/core/src/automap_name.rs apps/agent/src-tauri/core/src/chat_step.rs`

Gates run once before writing (cloud session, 2026-11-29): agent unit gate, `check-tokens.mjs`,
`agent-source-rules.test.mjs`, `pnpm test:harness` (807), `pnpm specs:check`, `cargo nextest` on `d2rmm-agent-core` (374)
and `d2rmm-agent` (210), `cargo deny … check`, `cargo clippy --workspace --all-targets -D warnings`, the `git diff`
pathspec (exit 0 on a clean branch) and the acceptance command for `@AGW-17`/`@AGW-18` (2 passed). Not run, because the
files they name do not exist yet: `agent-window-channel.test.mjs`, the workflow tests after T15 and `pnpm check` (long).

- [x] T20 — The Storybook join (design.md, last section; after #227): a second glob in `packages/design-system/.storybook/main.ts`
      lists the window's stories (36, in English and pt-BR), `test:stories` runs them with axe (131 pass), and the two
      terms screens gained a heading order and a keyboard-reachable scroll box that axe asked for. Visual baselines for
      the new stories come from CI's `visual-actual` artifact, never from this container. Gate:
      `pnpm --filter @d2rmm/design-system storybook:build && pnpm --filter @d2rmm/design-system test:stories && pnpm arch`
