# Game closed mirror — Specification

**Phase**: F3 (added on the maintainer's words, 2026-12-10; see the phase's `decisions.md`) · **Size**: Medium (no
`design.md`: one member mark beside ARL-10's "elsewhere", fed by an event the API already publishes) · **Security
review**: no (no auth, no new endpoint; the new member change carries no name) · **Rule 14**: yes, `core/src/party.rs` is a
reading module; the change there is to its run state only, never to the OCR, and still needs the real-print proof

## Problem

`agent-rejoin-fix` (PR #274, D6) made the agent window say "game closed" when the game is not running, but kept the
confirmation on the server: the site and the room still show the player "Confirmed by the agent" with the game closed.
The maintainer, 2026-12-10: "se eu fecho o jogo, é pra aparecer que tô com o jogo fechado. Se aparecer que tô confirmado,
vai gerar inconsistência no estado do sistema e jogo. O sistema tem que ser o espelho do estado do jogo (inclua isso nos
princípios do projeto)". The principle is now AGENTS.md § Product principles, 1.

## What already exists (read in `phase/F3`)

- The agent's heartbeat carries `gameRunning`; `agents/application/record-heartbeat.ts` publishes the transient event
  `AgentPresenceChanged { agentId, accountId, online, gameRunning, screen }` whenever it changes.
- `LobbyRoom` marks a confirmed member of a `created` or `active` room "elsewhere" on `OTHER_GAME_SEEN` and confirms them
  again ("returned") when the room's game name is seen again for the current run (ARL-10), without moving the stage.
- The agent keeps its Party progress `posted` for the held run (`core/src/party.rs`), so after the game reopens it would not
  post the room's game name again unless that progress is reset.

## Decisions taken

- **D1 — A mark beside "elsewhere".** A confirmed member of a `created` or `active` room whose current agent reports the
  game not running is marked **game closed**. The mark never moves the stage, the host, the ready check or the run (INV-06),
  like ARL-10. Scores and ranking are out of scope (F4).
- **D2 — Shown instead of the confirmation.** Every member's site and the room screen show "Game closed" ("Jogo fechado")
  for that member, never "Confirmed by the agent" while the mark holds. Game closed wins over "elsewhere".
- **D3 — Back through the game, not through the heartbeat.** The mark is lifted only when the member's agent posts the
  room's game name for the current run again (the same path as ARL-10's return): a running game alone does not prove the
  player is back in this room's game.
- **D4 — The agent reads again.** When the game stops running, the agent forgets the confirmed run and the Party progress
  of the assignment it holds (it keeps the assignment), so it posts the game name again when it sees it. Only the run state
  of `party.rs` moves. This replaces the last clause of `agent-rejoin-fix`'s ARJ-08 ("return to its run's state when the
  game runs again"): after the game reopens, the window waits for the new confirmation instead of showing the old one,
  which is what the principle asks. The two Rust tests that pinned the old clause (`device_state.rs`
  `a_confirmed_room_says_the_game_is_closed_while_it_does_not_run_and_returns_when_it_runs`, `watch_screen.rs`
  `a_look_with_no_game_marks_the_confirmed_room_closed_and_a_look_with_the_game_does_not`) follow the requirement that
  replaced it, each with a comment naming GCM-05; no scenario changed.
- **D5 — Conservative default, to confirm.** An agent that goes offline (no heartbeat) is not treated as a closed game in
  this feature: offline is shown as it is today. Whether an offline agent should also lift the confirmation is written in
  the phase's `decisions.md` for the maintainer.

## Requirements (EARS)

- **GCM-01** (FR-16, FR-18) — WHEN the current agent of a confirmed member of a `created` or `active` room reports that the
  game is not running THEN the room SHALL mark that member game closed and publish `room.member_changed` with the change
  `game_closed`.
- **GCM-02** (FR-18) — WHILE a member is marked game closed, every member's site and the room screen SHALL show "Game
  closed" for them and SHALL NOT show "Confirmed by the agent"; a site that loads the room then SHALL show the same.
- **GCM-03** (FR-16, ARL-10) — WHEN the agent of a member marked game closed posts the room's game name for the current
  run THEN the room SHALL lift the mark and show the member confirmed again (`room.member_changed` `returned`).
- **GCM-04** (INV-06) — The mark SHALL NOT change the room's stage, host, ready check or run, and a member who is not
  confirmed, or a room that is not `created` or `active`, SHALL NOT be marked.
- **GCM-05** (FR-16) — WHEN the game stops running THEN the agent SHALL forget its confirmed run and the Party progress of
  the assignment it holds, keep the assignment, and post the game name again when it reads it.
- **GCM-06** (ADR 020) — The new member change and the member field SHALL be in the contracts, with `asyncapi.json` and,
  if the room snapshot changes, `openapi.json` regenerated and committed.
- **GCM-07** (rule 9) — The site strings SHALL be in English and pt-BR ("Game closed" / "Jogo fechado").
- **GCM-08** (rule 10) — The mark and its lift SHALL be recorded in the room's spans with the change name only, no name or
  account id.

## Out of scope

- An offline agent (D5), scores, ranking and disputes.
- The agent window (ARJ-08 already says the game is closed).
