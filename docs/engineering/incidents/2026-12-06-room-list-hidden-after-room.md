# Incident 2026-12-06 — after a room ends, the site never shows the room list again

Status: open (closed by the F3 item `room-list-after-room`).

## Impact

On `phase-preview` (staging API), once a player's room ends (`closed` or `expired`), the site hides the room list, quick
match and every way into the queue, for good. The ended-room card shows instead, and once it is dismissed the page holds
only the characters and the test-match button. Every player who has been in one room is locked out of matchmaking from
the site. This is a regression of F2: on `main` the queue form is shown whatever the newest room is, and the F2
scenarios `@LBR-05` (room expired) and `@LBR-09` (host closes the room, a `@web` scenario) end with "can join a queue again". No user was affected (nothing is launched). The maintainer
found it on 2026-12-06: a Leveling room opened at 15:59:41 UTC and closed at 16:00:22 UTC when the host left.

## How it happens

1. `GET /v1/me/room` answers the player's newest room where they have not left (`findNewestByAccount`), ended rooms
   included, so the site can show the ended-room card. That is by design.
2. `apps/web/src/app/App.tsx` shows the list only when `boot.room === null` (`listShown`, added by `room-list-screen`
   `4b3535e9` and kept by `stream-budget` `ce2fc112`, 2026-11-29). An ended room is not `null`, so the list and quick
   match never come back.
3. Dismissing the ended-room card (`dismissRoom`) hides the card too, which leaves the empty page.

## Why no test saw it

1. **The "queue again" checks go through the API, not the site.** The step `… can join a queue again`
   (`tests/acceptance/steps/lobby-rooms.steps.ts:424`) posts to `/v1/queue` and expects 201. The API never refused; the
   site was what lost the way in. This is the same gap as `pairing-code-fix` (2026-12-05): a step proves a player's
   capability by calling the API while the scenario speaks of the player.
2. **Every list scenario starts with no room.** The 13 scenarios of `room-list-screen` and those of `quick-match` begin
   from a player who was never in a room. None begins after a room ended.
3. **No journey check ran across features.** The F3 features were each proved alone. The lesson of 2026-11-24 asks for
   a journey check from an empty database once per phase, but it was not done between features. The maintainer's test
   was the first time anyone went through queue → room → end → queue again on the F3 site.

## Actions

| Action                                                                                                                         | Owner      | State    |
| ------------------------------------------------------------------------------------------------------------------------------ | ---------- | -------- |
| Fix: an ended room no longer hides the list and quick match; the ended-room card shows above the list (`room-list-after-room`) | runner     | F3       |
| Scenario through the site: open a room, end it, see the list and quick match again (and the same after an expired room)        | runner     | F3       |
| Audit the steps of every `@web` scenario whose text speaks of a player and that proves it through the API; list them, then fix | runner     | proposed |
| A journey regression suite through the site, run on every PR: sign in, pair, queue, ready check, room, end, queue again        | runner     | proposed |
| Until fixed: reset the staging database to play again after a room                                                             | maintainer | now      |
