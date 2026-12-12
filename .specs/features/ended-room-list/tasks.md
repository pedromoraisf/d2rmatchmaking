# Ended room list — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature`. Branch `feat/F3-ended-room-list` from `origin/phase/F3` (it already
holds this plan). Prefix every Node command with `PATH=/opt/node26/bin:$PATH` when `node -v` is not 26. No gate runs
mutation (ADR 029). This container has no Docker: the integration test and the acceptance scenarios are written and
generated here, and run in the PR's CI (`integration`, `acceptance` jobs); write that in the PR.

Rules for every task: existing tests and scenarios are never edited to pass; every new string in `en.json` and
`pt-BR.json`; `openapi.json` and `asyncapi.json` must not change (ERL-06); no existing migration edited (D4); no
screenshot committed. Conventional Commits `fix(<scope>): …` (scopes `web`, `lobby-room`).

## Batch 1 — Site (ERL-01…ERL-04)

- [x] T1 — `apps/web/src/app/App.tsx`: the list shows when the player has no room **or** the newest room is ended
      (`screenOf(room.stage, room.run)` is `expired` or `closed`, D1): extract a pure function
      `roomListShown(signedIn, ready, room)` into `apps/web/src/app/site-state.ts` (or a new colocated module) with a unit test (no room, each open
      stage, `closed`, `expired`, signed out). The stream keeps `rooms=1` while the list shows. `RoomArea` still renders
      the ended card above the list (ERL-03) — gate:
      `pnpm --filter @d2rmm/web exec vitest run src/app && pnpm --filter @d2rmm/web typecheck && pnpm --filter @d2rmm/web lint`
- [x] T2 — The notice (ERL-02, D2): a `role="status"` line in `RoomListScreen` (prop `endedNotice: boolean`, set by
      `App.tsx` while the newest room is ended, whether or not its card was put away), keys `roomList.endedNotice` in
      `en.json` ("You have no open room: your last room has ended. Join a room from the list, create one or use quick
      match.") and `pt-BR.json` ("Você não tem sala aberta: sua última sala foi encerrada. Entre numa sala da lista,
      crie uma ou use a partida rápida."), styled from design-system tokens only. Component test in
      `RoomListScreen.test.tsx` (shown with the prop, absent without) and an `App` test (`App.ended-room.test.tsx`: a
      `closed` room → list, filters, "Create a room", quick match and the notice; put away → still there; an open room
      → room screen, no list, no notice) — gate:
      `pnpm --filter @d2rmm/web exec vitest run src && pnpm --filter @d2rmm/web typecheck && pnpm --filter @d2rmm/web lint && node scripts/design/check-tokens.mjs`

## Batch 2 — The newest-room lookup (ERL-05, ERL-06)

- [x] T3 — Migration `apps/api/migrations/0016_lobby_members_account.ts` (D4): create
      `lobby_members_account_idx on lobby.members (account_id) where left_at is null`, and `down` drops it; follow `0012_room_listing.ts`'s form. Add
      `'0016_lobby_members_account'` to the two expected lists of `src/platform/postgres/migrator.int.test.ts` (they pin
      every migration, as `openapi.int.test.ts` pins every route); no other line of that test changes — gate:
      `pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api exec vitest run migrations src/main && pnpm arch`
- [x] T4 — `PostgresLobbyRoomRepository.findNewestByAccount` (D3, D5): drop the `lobby.runs` join and the game-name
      expression, order by `r.created_at desc, r.id desc`, `.limit(1)`, keep `m.left_at is null`, then `findById` as
      today. Integration test in `lobby-repositories.int.test.ts` (new `describe`, existing cases unedited): three ended
      rooms then a fourth open one → the fourth; a room the account left is never answered; and, with
      `set local enable_seqscan = off` inside a transaction, `explain` of the compiled query names
      `lobby_members_account_idx`. A unit test that the compiled SQL ends in `limit $n` with one bound row (Kysely
      `compile()`, no database) — gate:
      `pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room && pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api lint && pnpm arch && pnpm contracts:openapi && git diff --exit-code -- '*.json'`

## Batch 3 — Proof

- [x] T5 — Step definitions in `tests/acceptance/steps/ended-room-list.steps.ts` for the new steps ("Ana's last room is
      {word}", "Ana chose Portuguese" if no step has it, "she sees the room list with its filters, …", "she sees the
      notice …", "the notice … is in Portuguese", "she puts the ended room away", "she reloads the page", "she does not
      see the notice …", "Ana was in three rooms that ended, one after the other", "she then created a fourth room from
      the list", "the site reads Ana's room", "it is the fourth room"), reusing the test controls the room-screens and
      open-rooms steps use to close and expire a room; existing steps reused as they are — gate:
      `cd tests/acceptance && pnpm exec bddgen && cd ../.. && pnpm acceptance:check && pnpm specs:check`
- [x] T6 — Full local check — gate: `pnpm check`

## Batch 4 — CI fix (D3 revised, 2026-12-09)

- [x] T7 — `newestRoomIdQuery` keeps the account filter through `lobby_members_account_idx` and `limit 1`, and orders as
      before this feature: inner join `lobby.runs as u` on the room's `current_run`, order by
      `cast(substring(u.game_name from '[0-9]+$') as int)` desc (the expression of `origin/phase/F3`). Update
      `newest-room-query.test.ts` to pin the join, that order and `limit 1`. In `lobby-repositories.int.test.ts`: the
      "never answers a room the account left" case uses a room of two members where the account leaves and the other
      stays (a last member who leaves closes the room and stays a member, by the domain's rule), and the cases do not
      rely on creation instants. Then `open-room-routes.int.test.ts` "limits a player to five rooms in ten minutes with
      429" passes unedited — gate:
      `pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room && pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api lint && pnpm arch`
