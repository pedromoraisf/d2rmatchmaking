# Roadmap

Source: PRD § Roadmap, replanned on 2026-11-28 around `docs/product/direction-2026-11.md` (AD-178, AD-179). Each
phase is one kickoff (brief approved with delegation) and one review (`review.md`). `pnpm specs:check` verifies that
every FR/NFR of the PRD has exactly one primary phase below, and that an approved phase brief covers every requirement
assigned to that phase.

| Phase             | Name                | Goal                                                                                                      | Exit (summary)                                                                                                                            |
| ----------------- | ------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| <a id="f0"></a>F0 | Walking skeleton    | Prove architecture, pipelines, observability and harness end to end with no real feature                  | "Test room becomes Created" across web, API, agent; three pipelines live; one trace end to end; L4; load baseline ≥ 100 players           |
| <a id="f1"></a>F1 | Match core          | Login, characters, queues, ready check, rooms, runs                                                       | J1/J2 playable with agents confirming presence                                                                                            |
| <a id="f2"></a>F2 | Agent with presence | Robust capture cascade, OCR, fusion, assisted typing, remote config                                       | Read rate ≥ 95% on fixtures and real sessions; NFR-02/03                                                                                  |
| <a id="f3"></a>F3 | Open rooms          | The new product end to end with platform rooms, in the new identity: room list, create, join, quick match | J3 playable on staging; every designed screen but the ranking built; the game-search screen read on real prints with no wrong reading     |
| <a id="f4"></a>F4 | Spotted rooms       | Regular D2R games seen by agents fill the list next to platform rooms; the product is launchable          | J6 on staging with two real PCs: a spotted room appears, goes stale, expires, and is removed when the game answers that it does not exist |
| <a id="f5"></a>F5 | Competition         | PvP score by paired observations, disputes, ELO, ranking                                                  | J1/J5; ranking boards per difficulty                                                                                                      |
| <a id="f6"></a>F6 | Closed beta         | Hardening, moderation, LGPD, signing, regions                                                             | Beta in Americas/Europe/Asia; success metrics instrumented                                                                                |

## Requirement coverage

Primary phase = the phase whose review must prove the requirement. Earlier phases may build pieces of it (e.g. F0
stubs login); later phases may harden or revise it. Proposed by the pre-foundation; each kickoff confirms or moves rows
(a move is recorded as an AD in STATE.md).

| Phase | Requirements                                                                                                                                                |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0    | FR-03, FR-29, NFR-07, NFR-08, NFR-09, NFR-10, NFR-11, NFR-14                                                                                                |
| F1    | FR-01, FR-02, FR-04, FR-05, FR-06, FR-07, FR-08, FR-09, FR-10, FR-11, FR-12, FR-13, FR-14, FR-15, FR-16, FR-17, FR-18, FR-31, FR-32, NFR-01, NFR-12, NFR-13 |
| F2    | FR-27, FR-28, NFR-02, NFR-03, NFR-04, NFR-06                                                                                                                |
| F3    | FR-25, FR-26, FR-33, FR-37                                                                                                                                  |
| F4    | FR-34, FR-35, FR-36                                                                                                                                         |
| F5    | FR-19, FR-20, FR-21, FR-22, FR-23, FR-24, FR-30                                                                                                             |
| F6    | NFR-05                                                                                                                                                      |

## Accepted for the next phase (maintainer, 2026-12-01)

- The room list filters by era (classic, expansion, Reign of the Warlock). A new requirement: the maintainer adds its
  FR to the PRD; it is planned at the next kickoff, not in F3 ("aceito todos os pontos", F3 brief Revision 3).

## Accepted for F4 (maintainer, 2026-12-08)

A harness feature, journeys on the deployed surface: "Aceito a recomendação. Pode entrar como feature de hardness na
F4." Why: phase reviews drifted from what the maintainer expected because the proofs ran on the local stack and the
maintainer tested on the deploy (F1's presence fixes #73–#81 after approval; every preview write answering 403 on
2026-12-01, F3 brief Revision 3; the pt-BR selection screen, incident 2026-11-24). It covers no PRD requirement; the
F4 kickoff sizes it and writes its exit criterion. Order accepted, cheapest first:

1. After each preview or staging deploy, a PvP journey runs against the real URL with a browser, the staging bots and
   a new account (the staging-only test sign-in), in English and pt-BR. The same run records the evidence (video,
   screenshots, result per exit criterion) for the feature PR. No real print is ever part of the evidence.
2. The headless agent (real core and HTTP gateway, drawn fixture screen) runs against staging with a new account and a
   pt-BR fixture.
3. A spike: the real installer on a Windows runner reading a stand-in window that shows a drawn fixture. Not verified
   yet: whether the hosted runner supports the agent's first capture method, and how the agent identifies the game
   window.
4. Last and optional: the journey's trace is read from Tempo by trace id, so a deploy whose site works but whose
   telemetry is broken does not pass (the rootless traces of 2026-12-01). Steps 1 to 3 need no token. The credential
   is decided only when they run ("Aceito.", 2026-12-08): reuse `GRAFANA_SA_TOKEN` if its role can query Tempo (not
   verified), or a read-only token the maintainer creates.

Also for the kickoff: each exit criterion of a brief carries how the maintainer will test it, and the runner runs that
script before asking for the review. The real game stays a short field list for the maintainer (full screen,
brightness, resolutions, one real room), done mid-phase. Not accepted here: an independent acceptance reviewer, which
changes the roles of ADR 025 and ADR 029 and needs a new ADR.

## What the replanning of 2026-11-28 changed

- The old F3 (Competition) is split. The room list (FR-25, FR-26) and the new FR-37 open F3; the score, disputes, ELO
  and ranking (FR-19…FR-24, FR-30) move to F5; the old F4 (Closed beta) becomes F6 (AD-178).
- Rooms spotted in game take their own phase, F4 (FR-34…FR-36). The reading of the game-search screen (FR-33) stays in
  F3 as an agent-only feature that sends nothing, because reading logic took the longest in F2 and needs the
  maintainer's real prints (AD-179).
- F3 revises the wording, not the primary phase, of requirements F1 already proved: FR-02, FR-06, FR-07, FR-12, FR-14,
  FR-18 and FR-31 (AD-180…AD-182). The F3 brief lists them and its review proves the revised behaviour.
- F2 carry-overs (AD-186): the 125,000 bytes per player-hour target goes to F3 (the live list changes the stream);
  the 95 % share of synthetic variations and ultrawide/4:3 go to F4; SignPath and agent promotion (delivery-platform
  T11b-2) go to F6.

Before the F5 kickoff, the maintainer settles the 1v1 dispute conflict of interest (see `docs/domain/invariants.md`).
The ready-check decliner penalty was settled on 2026-11-10 (no penalty for now).

## Direction: the agent as the source of the player's state (maintainer, 2026-11-29)

The maintainer, 2026-11-29: with the agent on, the player plays normally and moves between any games, the site shows
the player's current state in the game (which game, with whom) without being asked, the list includes games outside the
platform, and that data reaches the server "para também computar ranking e elo". F3 is not changed by it; F4 and F5
grow as below. Each item becomes requirements at its phase's kickoff, after the decisions it lists.

Already planned: games outside the platform are listed from the game-search screen (F4: FR-34…FR-36, ADR 039 and
ADR 040, both Proposed); ranking counts platform rooms whose results both sides' agents confirm (F5: ADR 018, INV-10,
INV-14). The agent already reads the game name from the Party panel and the automap and notices another game
(`party`, `automap_name`, `elsewhere`), but by design keeps and sends a name only for the room it was assigned.

| #   | Increment                                                                                                                                                                                                                                                      | Phase | Needs before the kickoff                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1  | Follow the player: with the player's consent, the agent reports the name of the game the player is in, for any game; the server attaches the player to that game's room (a spotted room, created when unknown) and the site opens it as "you are in this game" | F4    | A new FR; amend ADR 039 (a room may be created from inside a game) and ADR 036 ("only with a room held"); the name still passes the blocked-terms list (ADR 040) |
| V2  | Who is in that game: the players of the platform whose agents are in the same game, matched to their accounts, plus a count of the others                                                                                                                      | F4    | The maintainer's answer on third parties (ADR 040 keeps their names on the PC; LGPD in F6)                                                                       |
| V3  | Ranking from games outside the platform: a result counts only when every counted participant is a platform player with an agent and the agents agree (the INV-10 and INV-14 rule); any other game enters the player's history without points                   | F5    | A new ADR revising the scope of ADR 018 and the PRD exclusion of ranked outside games                                                                            |
| V4  | The follow's updates fit the stream budget (125,000 B a player-hour, NFR-14)                                                                                                                                                                                   | F4    | The `stream-budget` measure of F3 as the base                                                                                                                    |

Decided by the maintainer on 2026-11-29 (answers 1–4):

- **V2, third parties**: "Nao. Nome anonimizado como ja eh hoje." Players outside the platform are shown only as
  anonymous entries (no character name or BattleTag leaves the PC, ADR 040 stands); platform players are shown as the
  site shows them today.
- **V3, ranking order**: "Se vamos iniciar pelo ranking de leveling, por ter menor risco dados inventados. Depois
  expandimos para o ranking de pvp." F5 starts the outside-game ranking with leveling; PvP from outside games comes
  after it, in a later phase.
- **V1, consent**: "Se nao tiver nenhuma restrição legal, pode iniciar com esse botao ativado. Uma dialog ou modal no
  primeiro acesso deve mostrar isso ao usuario." One switch on the profile covers following and sightings; a dialog on
  the first visit explains it with the switch shown on. Whether "on before the player answers" is lawful (LGPD consent,
  NFR-05) is checked at the F4 kickoff; until then nothing is sent before the player confirms in that dialog.
- **Phases**: "Sim." V1, V2 and V4 in F4; V3 in F5.
