# Pairing code fix — Specification

**Phase**: F3 (maintainer's finding on staging and `phase-preview`, 2026-12-05) · **Size**: Small · **Security review**:
yes (it changes how `POST /v1/agents/pair` reads its input, an authenticated route that binds an agent to an account).

**Fixes**: `api-web-skeleton` (AWS-06) and `agent-window` (AGW-03). It edits no requirement of theirs; their scenarios
stay green and unedited.

## Problem

On 2026-12-05 the maintainer could not pair the F3 preview agent from `phase-preview`: every attempt answered "This code
is invalid or has expired". Traces (`POST /v1/agents/pair` → 400, `agents.pair-agent` error) and the staging database
showed fresh, unused, correctly stored six-digit codes. Reproduced against the staging API on the same day: the body
`{"code":"123 456"}` answers 400 `invalid-code`, `{"code":"123456"}` answers 200.

1. **The space.** Since `agent-window` (AGW-03) the window shows the code in two groups of three digits ("123 456").
   The site sends what was typed, the contract takes any 1–16 characters, and the API looks the text up as is, so the
   code as shown never matches the stored `char(6)`.
2. **Why no test saw it.** The scenario `@AWS-06` "A player pairs an agent with the code it shows" types `agent.code`,
   the API's raw answer, not what the window shows; the window's component tests check the grouping on its own. The two
   halves never met.
3. **The reloaded window.** The window learns the agent's state only from `agent-state` events. Reloaded (F5), it shows
   "Requesting a pairing code…" until the next event, while the agent already shows a code: the maintainer typed an
   older code from memory.

## Requirements

- **PCF-01** — WHEN a signed-in player submits a pairing code THEN the API SHALL compare only its digits: spaces,
  hyphens and other non-digit characters the player typed or pasted SHALL be ignored, and a submission that does not
  leave exactly six digits SHALL be refused as `invalid-code` (400), as today.
- **PCF-02** — The site SHALL send the pairing code with the non-digit characters removed, so the request carries the
  code as stored.
- **PCF-03** — The way the agent window groups the code SHALL be one shared function, and the acceptance step that types
  "the code the agent shows" SHALL type it through that function, so a change to the display breaks the scenario.
- **PCF-04** — WHEN the agent window loads or reloads THEN it SHALL show the agent's current state at once (a command
  that answers the last view), without waiting for the next `agent-state` event.
- **PCF-05** — Rate limiting (10 submissions per 5 minutes per account), expiry (5 minutes), single use and the 6-digit
  stored form SHALL be unchanged.

## Sources

| ID             | Source                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------- |
| PCF-01, PCF-02 | FR-03; `api-web-skeleton` AWS-06; `agent-window` AGW-03; maintainer's finding 2026-12-05 |
| PCF-03         | AGENTS.md "How to test" (scenarios derive from the criteria); lessons (this finding)     |
| PCF-04         | `agent-window` AGW-03; maintainer's finding 2026-12-05                                   |
| PCF-05         | `api-web-skeleton` AWS-06…AWS-09; AD-041                                                 |

## Decisions

- **D1** — The normalisation lives in `packages/contracts` (`normalizePairingCode`, `formatPairingCode`), the one
  package the API, the site and the acceptance suite already share; the agent's window adds it as a dependency. The
  request schema stays `string`, 1–16 characters, so `openapi.json` does not change.
- **D2** — The API normalises in the HTTP adapter before the use case, so the domain keeps receiving six digits and
  its rules are untouched.
- **D3** — The existing step "types that code on the site" types the code as the window formats it. That makes AWS-06
  stricter, not weaker: its scenario text is unchanged and now exercises what a player really types.
- **D4** — The window's current state comes from a new Tauri command `get_agent_state` that answers the last view the
  core published (or none yet); the events stay the source of every change.
