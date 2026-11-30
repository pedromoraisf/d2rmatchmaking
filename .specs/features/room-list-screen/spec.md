# Room list screen — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Medium · **Security review**: no (a screen over routes and
events that `room-list` already built and reviewed).

**Depends on**: `design-system` (its tokens and components) and `room-list` (the route, the stream and the contracts). The brief's
table is the only place `pnpm phase:status` reads dependencies from, so this feature has no row there yet: the orchestrator holds
it until both have merged.

Split off from `room-list` (its Part B). Its requirements, sources, decisions and design notes moved here unchanged; its
scenarios are in `acceptance.feature` with their steps (`tests/acceptance/steps/room-list-screen.steps.ts`).

## Problem

A signed-in player lands on the list of open rooms (FR-25). `room-list` serves the rooms and their changes; this feature is
the screen: rows, filters, the fit of the player's character, the empty state with its two calls, and the live update, in the
approved identity (ADR 041, canvas artboard 03 `Rooms.dc.html`).

## Out of scope

| Out of scope                                                        | Why / who                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------- |
| What "Create a room" and "Quick match" open                         | `open-rooms`, `quick-match`; here they are entry points |
| Spotted rooms (the "Spotted in game" section and its filter option) | F4                                                      |
| A public view, a region filter, a light theme                       | brief, "Out of scope"                                   |

## Requirements

- **RLU-01** — WHEN a signed-in player opens the site THEN the room list SHALL be the screen they land on, in the page
  shell with the agent status and the profile chip.
- **RLU-02** — Each row SHALL show the origin mark, the game name, the activity, the difficulty, the ladder and core, the
  era, the stage and the slots taken of the capacity, and SHALL show a full or not-joinable room as such.
- **RLU-03** — The screen SHALL offer the filters origin, activity, difficulty, ladder and core, "only rooms with a free
  slot" and "only rooms my character can join", and SHALL show the rooms that match all of them as the stream changes.
- **RLU-04** — The screen SHALL show, per row, whether the active character fits, with the reason when it does not,
  and SHALL show it for the same rule as RLS-07 on rows that arrive from the stream.
- **RLU-05** — WHEN no room matches THEN the screen SHALL show the empty state with its two calls, "Create a room" and
  "Quick match", which here are entry points the `open-rooms` and `quick-match` features connect; until they merge the
  two buttons are disabled with their reason shown.
  Revised by `open-rooms-screen`, 2026-11-29: "Create a room" is connected there, so it is enabled and opens the room form; only
  "Quick match" stays disabled with its reason until `quick-match` merges, and the scenario says so in two steps. Revised again by
  `quick-match`, 2026-11-30: "Quick match" is connected there too, so the scenario's second step says it is enabled and opens the
  quick match step; both calls work.
- **RLU-06** — The screen SHALL follow the stream: the snapshot replaces the list, each `rooms.changed` applies only when
  its `seq` is higher than the snapshot's, and a reconnect takes a new snapshot.
- **RLU-07** — Every string of the screen SHALL exist in English and pt-BR.
- **RLU-08** — The screen SHALL be operable by keyboard alone, and at 390 px wide SHALL not scroll sideways except the
  room table inside its own box (NFR-13).

## Sources

| ID     | Source                                                                             |
| ------ | ---------------------------------------------------------------------------------- |
| RLU-01 | FR-25; brief exit criterion "The room list is the main screen"; ADR 041; canvas 03 |
| RLU-02 | FR-25; FR-35 (origin mark); canvas 03; ADR 041                                     |
| RLU-03 | FR-25                                                                              |
| RLU-04 | FR-25; RLS-07                                                                      |
| RLU-05 | FR-25; brief ("the empty state with its two calls"; entry points only); canvas 03  |
| RLU-06 | NFR-01; RLS-14                                                                     |
| RLU-07 | NFR-12; AGENTS.md rule 9                                                           |
| RLU-08 | NFR-13; ADR 041; brief exit criterion "Identity and design system"                 |

## Requirement Traceability

| Requirement ID | Story              | Proof                                                                    |
| -------------- | ------------------ | ------------------------------------------------------------------------ |
| RLU-01         | Main screen        | component test + acceptance `@RLU-01`                                    |
| RLU-02         | Row                | component tests + acceptance `@RLU-02`                                   |
| RLU-03         | Filters on screen  | component tests + acceptance `@RLU-03`                                   |
| RLU-04         | Fit badge          | component tests + shared case table + acceptance `@RLU-04`               |
| RLU-05         | Empty state        | component test + acceptance `@RLU-05`                                    |
| RLU-06         | Live               | reducer unit tests + acceptance `@RLU-06 @NFR-01`                        |
| RLU-07         | Language           | i18n key test (en and pt-BR have the same keys) + acceptance `@RLU-07`   |
| RLU-08         | Keyboard and phone | Playwright viewport check + keyboard test + acceptance `@RLU-08 @NFR-13` |

## Decisions (conservative defaults; ★ = the maintainer should see it)

- **D-06 ★ The origin filter shows "All" and "D2RMM rooms" in F3**; "Spotted in game" is added by F4. The contract and the
  query accept `spotted` already (empty answer), so F4 changes no route.
- **D-07 Rows have no tags, host or age yet.** Tags are `open-rooms'`, the host and the age are not in FR-25; adding a
  field later is additive.
- **D-09 The list stream is opt-in per stream (`rooms=1`)** (`room-list`): the site opens its stream with it while the list screen is
  shown and reopens it without when the player leaves for the room or in-game screen. A new `EventSource` sends no `Last-Event-ID`, so a reopen takes a new snapshot, and `onOpen` calls `refreshSite()` to read what the gap may have missed.

## Design notes

`apps/web/src/features/room-list/`: `RoomListScreen.tsx`, `RoomRow.tsx`, `RoomFilters.tsx`, `EmptyState.tsx`,
`room-list-state.ts` (a pure reducer: `snapshot`, `changed`; applies an event only when `seq` exceeds the snapshot's; a `rooms.changed`
`added` row replaces the row with its id; filters and fit are selectors), `room-fit.ts` (the mirror of `fitOf`, run against
`packages/contracts/fixtures/room-fit-cases.json`). Built from `packages/design-system` tokens and components (table row, chip,
select, switch, status dot, page shell), never the canvas's inline styles (ADR 041); strings in `i18n` (en, pt-BR). The list state
comes from the stream only, so a read cannot undo an event (SSR-01 does not apply to it). `app/site-state.ts` already ignores
the two list events; this feature makes the reducer read them.
