# Stream events

Audit for `stream-egress` (SEG-03). `GET /v1/stream` carries twelve event types to two kinds of reader: the site (session
cookie) and the agent (bearer token). Render's free plan has 5 GB of egress a month (ADR 005); NFR-14 needs a player-hour
to cost about 70,000 bytes. The load run measures 421,369. This page says what each event carries, who reads which field,
and what no one reads, so a field is dropped only when no consumer reads it (`spec.md` decision "Trim only what no consumer
reads").

Sources of truth: the contracts (`packages/contracts/src/events/stream.ts`), the projection that builds each message
(`apps/api/src/platform/stream-projection.ts`), the site's reducer (`apps/web/src/app/site-state.ts`, `App.tsx`) and the
agent's parser (`apps/agent/src-tauri/adapters/src/http/sse.rs`).

## How the sizes were taken

- **Frame bytes (sample)**: the bytes of one frame as the API writes it (`event:` line, `data:` line, blank line) for a
  typical payload (UUID ids, a two-member room, a ten-character game name). Computed with `frameBytes` of
  `scripts/load/lib/journey-state.mjs`. They show the order of magnitude and what a trim saves; they are not a run.
- **Measured**: the load run's `bytesByEvent` per player-hour (T1). The first column of numbers comes from a nightly
  (`load` suite, ADR 035); until one has run on this branch, the measured column of a PR is the one in its description.

## The events

| Event                    | Sent to                                           | Fields                                                                                                                                                    | Frame bytes (sample)                                             |
| ------------------------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `room.assigned`          | site; agent (members emptied, SEG-03)             | `roomId`, `run`, `expectedGameName`, `members[]`                                                                                                          | 436                                                              |
| `room.stage_changed`     | site (all stages), agent (`expired` and `closed`) | `roomId`, `stage`, `members[]` (listed for `created` and `expired` only, `[]` for every other stage, SBG-02)                                              | 419 (101 with `members: []`)                                     |
|                          | agent's copy                                      | `roomId`, `stage` (lean since SEG-01)                                                                                                                     | 101 (was 419)                                                    |
| `room.run_opened`        | site; agent (members emptied, SEG-03)             | `roomId`, `run`, `expectedGameName`, `members[]`                                                                                                          | 438                                                              |
| `room.member_changed`    | site                                              | `roomId`, `change` (`confirmed`, `left`, `host_changed`, `elsewhere`, `returned`, `joined`, `game_closed`), `accountId`, `members[]`                      | 474                                                              |
| `room.assignment_ended`  | the leaving member's agent                        | `roomId`, `reason` (`left`; `removed` is reserved, the room has no removal yet); no member, name or account id (agent-rejoin-fix ARJ-01)                  | about 80                                                         |
| `agent.presence_changed` | site (owner)                                      | `agentId`, `online`, `gameRunning`, `screen`                                                                                                              | 149                                                              |
| `characters.updated`     | site                                              | none (`{}`)                                                                                                                                               | 36                                                               |
| `queue.updated`          | site                                              | the ticket (`id`, `status`, `mode`, `options`, `joinedAt`, `band`, `poolSize`) or `left` with its reason                                                  | 250 (waiting)                                                    |
| `ready_check.started`    | site; agent (members emptied, SEG-03)             | `id`, `mode`, `difficulty`, `deadline`, `now`, `members[]`                                                                                                | 343                                                              |
| `ready_check.updated`    | site                                              | the same view with new marks                                                                                                                              | about 343                                                        |
| `ready_check.resolved`   | site, agent                                       | `id`, `outcome`                                                                                                                                           | 102                                                              |
| `rooms.snapshot`         | site opened with `rooms=1`, first event           | `region`, `seq`, `rooms[]` (a row: `id`, `origin`, `gameName`, `activity`, `difficulty`, `ladder`, `core`, `era`, `stage`, `members`, `capacity`, `tags`) | 85 empty, plus about 230 a room (2,399 with 10, `tags` included) |
| `rooms.changed`          | site watching the region of the room              | `seq`, `added[]` (whole rows), `changed[]` (`id`, `members`, `stage`), `removed[]` (`id`, `reason`)                                                       | 164 (one `changed`), 308 (one `added`), 151 (one `removed`)      |

A `members[]` entry of the room is `accountId`, `characterId`, `joinOrder`, `role`, optional `team` and `confirmed`: about 170 bytes.
In the site's stream events it is a `SiteMember` since stream-budget (SBG-03): `accountId`, `joinOrder`, `role` and the marks `confirmed`
and `elsewhere` (and `gameClosed`, sent only while set), about 110 bytes; the agent's and the HTTP shapes keep the full member.

## Who reads what

| Event                    | Site reads                                                                                     | Agent reads                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `room.assigned`          | `roomId`, `expectedGameName`, `run`; per member `accountId`, `joinOrder`, `role`, `confirmed`  | `roomId`, `run`, `expectedGameName`; **`members` not read**               |
| `room.stage_changed`     | `roomId`, `stage`; per member `accountId`, `joinOrder`, `role`, `confirmed`                    | `roomId`, `stage` only                                                    |
| `room.run_opened`        | `roomId`, `run`, `expectedGameName`; the same member fields                                    | `roomId`, `run`, `expectedGameName`; **`members` not read**               |
| `room.member_changed`    | `roomId`, `change`, `accountId`; the same member fields                                        | not sent                                                                  |
| `room.assignment_ended`  | not sent                                                                                       | `roomId`, `reason`; it drops that room's assignment as an ended room does |
| `agent.presence_changed` | all four fields                                                                                | not sent                                                                  |
| `characters.updated`     | the event name only (it refetches the list)                                                    | not sent                                                                  |
| `queue.updated`          | the whole view                                                                                 | not sent                                                                  |
| `ready_check.started`    | the whole view                                                                                 | `id`, `deadline`, `now`; **`mode`, `difficulty`, `members` not read**     |
| `ready_check.updated`    | the whole view                                                                                 | not sent                                                                  |
| `ready_check.resolved`   | `id` (the outcome is not shown)                                                                | `id`; **`outcome` not read**                                              |
| `rooms.snapshot`         | the list screen (room-list-screen): every field of every row                                   | not sent                                                                  |
| `rooms.changed`          | the list screen: `seq` (applied only above the snapshot's), the rows, the counts, the removals | not sent                                                                  |

## What no consumer reads

| Event and field                                                                                                        | Sent to | Saves per event (two members)      |
| ---------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------- |
| `room.stage_changed` `members` (agent's copy)                                                                          | agent   | 318 bytes, **done (SEG-01)**       |
| `room.assigned` `members` (agent's copy)                                                                               | agent   | about 340 bytes, **done (SEG-03)** |
| `room.run_opened` `members` (agent's copy)                                                                             | agent   | about 340 bytes, **done (SEG-03)** |
| `ready_check.started` `members` (agent's copy); `mode` and `difficulty` stay (short, and an older agent requires them) | agent   | about 150 bytes, **done (SEG-03)** |
| `ready_check.resolved` `outcome`                                                                                       | agent   | about 22 bytes                     |
| member `characterId` and `team`, in every event that lists members                                                     | site    | about 50 bytes a member            |

The site's `room.stage_changed` carries the members only so the confirmed marks stay current; a stage change that changes no
mark could carry none, which is a change to the site's reducer, not a dropped field (batch 2 decides it from the measured
sizes).

## The room list (room-list)

A stream opened with `?rooms=1` pays for the list; one opened without it, and every agent stream, pays nothing (RLS-11, RLS-15). The
list is a snapshot on connect and then one `rooms.changed` per region per one-second window (RLS-12), never one event per change:
a room that changes several times in a window appears once, and a window that leaves every room as it was sends nothing. `added` is an upsert by `id` and a `removed` id the client does not hold is ignored: a snapshot can already include a change that is sent again
later. Both events
are transient, never in the outbox, and a reconnect takes a new snapshot. The rows carry facts and counts only, no account, name or
member list (RLS-10). At 10 open rooms changing 6 times an hour each, a listed player costs about 12,000 bytes an hour (design.md § Bytes). The load run measures the changes in its window; the snapshot arrives at connect, outside the window, so the run models it as one snapshot frame times 1.5 connects an hour, and an API test holds the model's frame size to the real one.

### Open rooms (open-rooms)

A room opened from the list carries its `tags` (zero to three of six predefined labels) on every row, `[]` for a room a match formed;
a row costs about 10 bytes more (`"tags":[]`), which the load model counts. A direct join emits two durable events: the member change
`joined` (the sites of the room's members, the joiner's included, hear it as `room.member_changed`) and the assignment of the current run
(the joiner's agent hears it as `room.assigned`, game name only, `members: []`, SEG-03; the other members' agents receive the same
assignment again, which they treat as a no-op because the run is unchanged). A slot that reopens is a room entering the list again:
one `added` row of `rooms.changed`.

## Safety nets, not events

The site reads the agent's presence again every 5 minutes (12 an hour) while the page is in view, and once when it comes back
into view or the stream reconnects (SEG-05, ARL-06). The API tells the site once when an agent goes quiet (the sweep of
`agents/application/sweep.ts`, SEG-04); a stream that is down at that moment never learns it, so the read stays.

## Rules for a change

- A field leaves an event only when this page says no consumer reads it, in the same PR that changes the consumer's
  parser.
- The event name does not change. The contract (`asyncapi.json`) is regenerated and the agent's own schema (typify,
  `packages/contracts/src/documents.ts` `JSON_SCHEMA_SOURCES`) follows when the agent's copy changes.
- The agent accepts an event that still carries a dropped field, so an API and an agent of different versions work together.
- A field the agent's older parsers require stays as an empty value (`members: []`), because the agent's generated types refuse an
  unknown or a missing field: an agent from before the cut keeps reading the event.

### Two limits of the empty `members` (SEG-03, architecture review of #110)

- **An old agent accepting `members: []` is a reading of the generated types, not a proof.** The agent's types come from the
  JSON schema through typify, which carries no `minItems` check, so a list of any length, an empty one too, parses. That is
  why an agent from before the cut keeps reading the event. It has not been run against a build of an old agent. The proof
  that exists is the current agent's own tests (`an_assignment_event_holds_with_its_members_or_with_an_empty_list` and its
  ready-check twin in `adapters/src/http/sse.rs`) and the API tests that pin the exact payload. If a release ever adds a
  length check on `members`, the API's empty list breaks the agent that has it: change the two sides in one release.
- **The agent contract is stricter than the agent.** The API's schema says `members` is an array of at most 0 entries
  (`max(0)` in `packages/contracts/src/events/stream.ts`), so the API can send nothing else. The agent accepts both shapes, an
  empty list and a full one, and the Rust tests cover both on purpose: an agent must keep working with an API that has not
  been cut yet. The contract describes what the API sends now, the agent's tests what it tolerates.

## After stream-budget (NFR-14)

What the cuts of `stream-budget` did, measured by the nightly's load run (`82e9ea3b`, run 46288201529, 100 players, 60 matches a
player-hour): **418,370 → 140,482 bytes a player-hour** (the target is 125,000; what is left is in
`.specs/features/stream-budget/measure.md`).

| Cut                                                                                                             | Requirement | Saves, per player-hour (about)                         |
| --------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------ |
| The stream gzip-compressed with a sync flush after every write, for a client that sends `Accept-Encoding: gzip` | SBG-04      | 262,000 on the frames (0.19 of them reach the wire)    |
| The journey reads the character list once per player, as the site does                                          | T7b         | 25,200                                                 |
| `POST /v1/queue/tickets` answers `{ id, status }`; the view comes from the stream and the read after the join   | SBG-05      | about 14,600 of 18,400 bytes of body                   |
| The site's `room.stage_changed` lists the members only for `created` and `expired`                              | SBG-02      | a few thousand once compressed                         |
| Every member of a site event without `characterId` and `team` (`SiteMember`)                                    | SBG-03      | 3,000 to 5,000 once compressed (to be read from a run) |
| A per-account limit on stream connections (10 a minute) and on `GET /v1/rooms` (60 a minute)                    | SBG-06      | none: a cost bound on a loop                           |

- **Compression.** The API gzips a stream whose request sends `Accept-Encoding: gzip` and writes each event, and each keep-alive,
  with a sync flush, so the client reads it as soon as it is written. Without the header the stream is plain, as before. The site's
  browser and the load journey (Go's transport) ask for it on their own; the agent asks with the `gzip` feature of its HTTP client.
  The Pages Function forwards no `accept-encoding`; whether the proxy compresses toward the browser is a **staging check** still open
  (`measure.md`), and Render counts what the API sends. No frame holds a secret next to text the requester chose, and no compressor is
  shared between connections (the BREACH note of `measure.md`).
- **The empty list.** `room.stage_changed.members` may be empty for the site (the key stays, so an older site reads it). The site keeps
  the members and marks it holds when the list is empty. `created` lists them because the host's observation confirms the host in
  that one change with no other message; `expired` lists them because stream-egress SEG-01 pins them (a `closed` room needs no marks). A domain test proves
  every other stage change leaves the marks to `room.assigned`, `room.run_opened` and `room.member_changed`.
- **Held, not done.** The `Connection` and `Keep-Alive` heads Node writes on every answer (about 28,000 bytes on the meter) wait for a
  staging check of what Render's proxy sends the client.
- **What the run's by-event numbers are.** The load journey counts each frame as the API writes it. With a compressed stream the
  event rows are those frames times `streamWireRatio`, the share of them that reached the wire: an estimate that treats every event
  type alike. The total is the meter's, and exact.
