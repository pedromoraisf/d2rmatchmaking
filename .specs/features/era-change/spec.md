# Era change — Specification

**Phase**: F3 (brief Revision 3, approved by the maintainer on 2026-12-01) · **Size**: Medium · **Security review**: yes (a new
account write route) · **Design**: none (no new aggregate; one use case, one route, one control on an existing card)

## Problem

A player declares ladder and era once per character (FR-02, CHR-15, PRF-03). The site shows a declared character's ladder and
era read-only and offers no way back, and nothing in the API stops a second `PATCH` from overwriting both: "once" is only the
screen's habit. A player who declared the wrong era, or whose character moves to Reign of the Warlock, is stuck. The maintainer
accepted that the **era** (classic, Lord of Destruction, Reign of the Warlock) can change after it is declared, through a
"Change" button beside the declared value on the profile. The ladder stays declared once.

## Goals

- The era of a declared character changes through one route and one control; the ladder cannot change.
- The change is refused while the character sits in a queue ticket, an open ready check or an open room, with a reason the
  player reads in words (English and pt-BR). Nothing else about a refusal changes anything.
- The rules live in Identity's domain and use case; Matchmaking and Lobby Room answer one port; no module reads another's tables.

## Out of scope

| What                                            | Where it goes                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| Changing the ladder                             | not wanted: declared once (FR-02); a different ladder is a different character's rating |
| Moving a rating when the era changes            | none: ratings stay with the character (INV-15); Ranking is F5 and nothing changes there |
| The first declaration (ladder and era together) | unchanged: `PATCH /v1/me/characters/{id}` (CHR-15, PRF-03)                              |
| Changing softcore or hardcore                   | read from the game by the agent (CHR-10); never declared                                |

## Requirements

- **ERC-01** — WHEN a signed-in player asks `PUT /v1/me/characters/{id}/era` with an era (`classic`, `lod` or `rotw`) for one of
  their characters that has ladder and era declared THEN the API SHALL store the new era, keep the ladder, answer 204, and the
  character SHALL read as the new era from the next request on (the room list's fit, the queue's entry rules, a new room).
- **ERC-02** — The era route SHALL carry no ladder, and IF the request carries one THEN the API SHALL refuse it as invalid. WHEN a
  `PATCH /v1/me/characters/{id}` declares a character that already has ladder and era THEN the API SHALL answer 409
  `already-declared` and change nothing; the first declaration is unchanged (CHR-15). ★1
- **ERC-03** — IF the character has no ladder or no era declared yet THEN the era route SHALL answer 409 `not-declared` and change
  nothing: the first declaration goes through `PATCH`.
- **ERC-04** — IF the account's waiting queue ticket, open ready check or open room names this character THEN the era route SHALL
  answer 409 `character-in-use` and change nothing. A closed or expired room, a left room and a ticket that left do not count. ★2
- **ERC-05** — IF the era asked is the era already declared THEN the era route SHALL answer 204 and change nothing, and no
  record of a change is kept. ★5
- **ERC-06** — IF the character is not the player's, or there is none at that id THEN the era route SHALL answer 404; IF the request
  has no session or comes from another origin THEN it SHALL answer 401 or 403; IF the era is not one of the three THEN it SHALL
  answer 400. Each changes nothing (CHR-16).
- **ERC-07** — The profile SHALL show a "Change" control beside the declared era of each character that has one, and none beside
  the ladder. WHEN the player chooses it THEN the card SHALL show the three eras as native radio buttons, the declared one chosen,
  with "Save" off until a different era is chosen and "Cancel" always on. WHEN the API refuses THEN the card SHALL say why in
  words, in the player's language, and keep the choice open. WHEN it accepts THEN the card SHALL read the new era without a reload.
- **ERC-08** — Ratings SHALL stay with the character: the change touches no rating, no ticket and no room. ★3
- **ERC-09** — Every new string SHALL exist in English and pt-BR; the control SHALL be reachable and operable by keyboard alone;
  nothing SHALL scroll the page sideways at 390 px (NFR-12, NFR-13, AGENTS rule 9).
- **ERC-10** — The route SHALL have a span (`identity.change-era`) with bounded attributes (the new era and the outcome, never a
  character name or an id of a person), and the site's change a browser span (`site.change-era`) (AGENTS rule 10).
- **ERC-11** — `openapi.json` SHALL list the route, its request and its refusal codes, committed with the code
  (`pnpm contracts:openapi`, AGENTS rule 2); the Rust types generated from the contracts SHALL not change.

## Sources

| ID     | Source                                                                                                                                  |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| ERC-01 | FR-02; brief F3 Revision 3 (2026-12-01); PRF-03; CHR-15                                                                                 |
| ERC-02 | FR-02 ("uma vez por personagem", the ladder); CHR-15; the current `declare` overwrites silently (`character-ports.ts`)                  |
| ERC-03 | CHR-15; PRF-03                                                                                                                          |
| ERC-04 | INV-01 (a ticket matches by ladder and era), INV-04 (one of ticket, ready check, room at a time); open-rooms (a room fixes ladder, era) |
| ERC-05 | conservative default (idempotent write)                                                                                                 |
| ERC-06 | CHR-16; NFR-06; ADR 012                                                                                                                 |
| ERC-07 | PRF-03, PRF-12, PRF-13; artboard 07 (the canvas's Edit, which PRF-03 had set aside); brief Revision 3                                   |
| ERC-08 | INV-15 (ratings per character × difficulty × season)                                                                                    |
| ERC-09 | NFR-12, NFR-13; AGENTS rule 9                                                                                                           |
| ERC-10 | AGENTS rule 10; `docs/engineering/telemetry.md`                                                                                         |
| ERC-11 | AGENTS rule 2; ADR 020                                                                                                                  |

## Decisions (conservative defaults ★, confirm in `decisions.md`)

| ★   | Decision                                                                                                                                                                                                                                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ★1  | The ladder stays declared once, and the API enforces it: `PATCH` refuses a second declaration (409 `already-declared`). Until now only the screen kept "once"; this closes the route a changed era could otherwise go around. It changes CHR-15's route for a character that is already declared; no scenario declares twice. |
| ★2  | "In use" means the character is named by the account's waiting ticket, an open ready check, or the account's seat in an open room (not closed, not expired). One port, `CharacterUse`, answers it; `main/` builds it from Matchmaking's and Lobby Room's public ports.                                                        |
| ★3  | Ratings stay with the character: the era is not part of a rating's key (INV-15), so a character that changes era keeps its rating. Ranking is F5 and not touched.                                                                                                                                                             |
| ★4  | A new route, `PUT /v1/me/characters/{id}/era` with `{ era }`, rather than a second shape on `PATCH`: the ladder cannot ride along, and the refusals (409) have their own codes.                                                                                                                                               |
| ★5  | Asking for the era a character already has answers 204 and does nothing.                                                                                                                                                                                                                                                      |
| ★6  | PRF-03 says a declared character "SHALL offer no way to change [ladder and era]" and its scenario 2 ends "offers no control to change ladder or era". Both stay true for the ladder and become false for the era. This feature does not edit PRF-03 or its scenario; the orchestrator decides.                                |

## Proof plan

The `## Requirement Traceability` table, and the `acceptance.feature` it needs, arrive with the steps in this feature's last
task (lessons); until then the scenarios are in `acceptance.draft.feature` and `acceptance.feature` is a stub.

| Requirement | Story                   | Proof                                                                           |
| ----------- | ----------------------- | ------------------------------------------------------------------------------- |
| ERC-01      | The era changes         | domain + use-case unit tests, route integration test, acceptance `@ERC-01`      |
| ERC-02      | The ladder does not     | use-case unit tests, route integration test, acceptance `@ERC-02`               |
| ERC-03      | Not declared yet        | use-case unit tests, acceptance `@ERC-03`                                       |
| ERC-04      | In use                  | use-case unit tests (each of the three), integration test, acceptance `@ERC-04` |
| ERC-05      | The same era            | use-case unit test, acceptance `@ERC-05`                                        |
| ERC-06      | Not the player's        | route integration test, acceptance `@ERC-06`                                    |
| ERC-07      | The "Change" control    | component tests, acceptance `@ERC-07`                                           |
| ERC-08      | Ratings stay            | unit test: the use case holds no ratings port (no scenario)                     |
| ERC-09      | Language, keyboard, 390 | i18n key parity + component tests + acceptance `@ERC-09 @NFR-13`                |
| ERC-10      | Telemetry               | unit tests with an in-memory exporter (no scenario)                             |
| ERC-11      | Contracts first         | `pnpm contracts:check` + `openapi.int.test.ts` (no scenario)                    |
