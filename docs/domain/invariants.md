# Domain invariants

The domain guarantees these; each one needs at least one unit test and survives mutation testing.
IDs are stable — cite them in specs (`INV-03`).

| ID     | Invariant                                                                                                                                                                                                                                                                                                                                                                   | Owner                    | Source                    |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------- |
| INV-01 | A `QueueTicket` only matches tickets with the same region, difficulty, ladder and era. The ELO band may widen with waiting time; those filters never do.                                                                                                                                                                                                                    | Matchmaking              | FR-08, FR-10              |
| INV-02 | A character only queues for a difficulty unlocked on it and, in leveling, with level ≥ that difficulty's floor.                                                                                                                                                                                                                                                             | Matchmaking              | FR-09                     |
| INV-03 | Only accounts with a paired and online agent, a linked Battle.net account and a connected site can queue, create a room or join one from the list. No manual confirmation.                                                                                                                                                                                                  | Matchmaking + Lobby Room | FR-31                     |
| INV-04 | An account has at most one active queue ticket or room at a time. Creating or joining a room removes the account's quick-match ticket; an account in an open ready check can do neither.                                                                                                                                                                                    | Matchmaking + Lobby Room | Design Doc, AD-184        |
| INV-05 | Ready check lasts 1 minute. Not answering gives a 5-minute wait; declining carries no penalty, for now; members who accepted return to the top of the queue.                                                                                                                                                                                                                | Matchmaking              | FR-12, FR-13              |
| INV-06 | A `LobbyRoom` reaches `created` only with a valid host observation of the expected game name, and `active` only when every member is confirmed by their agent. A room opened from the list also needs two members, and a PvP one every slot taken. A leveling room stays `active` when a member joins; the new member is unconfirmed until their agent reads the game name. | Lobby Room               | FR-15, FR-16, FR-26       |
| INV-07 | A room expires if the host does not create the game within 3 minutes.                                                                                                                                                                                                                                                                                                       | Lobby Room               | FR-17                     |
| INV-08 | Game names follow `mm{activity}{difficulty}-{n}`; the password is always empty.                                                                                                                                                                                                                                                                                             | Lobby Room               | FR-14, ADR 017            |
| INV-09 | Observations are idempotent: the same key never changes state twice.                                                                                                                                                                                                                                                                                                        | Lobby Room               | Design Doc                |
| INV-10 | A PvP round counts only when both sides' agents report the same reading.                                                                                                                                                                                                                                                                                                    | Lobby Room               | FR-19                     |
| INV-11 | Disputes: (1) pair both agents' observations; (2) if still divergent, the room hierarchy decides — host first, then members by ascending join order.                                                                                                                                                                                                                        | Lobby Room               | FR-20, FR-30              |
| INV-12 | If a member's site or agent drops beyond the configured tolerance, the member leaves in a controlled way; if it is the host, the host role passes to the next member by join order.                                                                                                                                                                                         | Lobby Room               | FR-32                     |
| INV-13 | Leaving an active duel is a loss by W.O. Leaving a leveling session carries no penalty.                                                                                                                                                                                                                                                                                     | Lobby Room + Ranking     | FR-21, PRD open questions |
| INV-14 | ELO changes only with a result confirmed by both sides or decided by a moderator.                                                                                                                                                                                                                                                                                           | Ranking                  | FR-22                     |
| INV-15 | Ratings are per character × difficulty × season.                                                                                                                                                                                                                                                                                                                            | Ranking                  | ADR 018                   |
| INV-16 | A room opened from the list has its creator as host and only member, carries zero to three predefined tags and no free text, and is listed while it has a free slot; a join takes the next join order and needs no ready check.                                                                                                                                             | Lobby Room               | FR-37, FR-26, FR-14       |

Decided 2026-11-10 by the maintainer: declining a ready check carries no penalty for now (INV-05, "Não. Hoje não deve
acontecer nada"). Open (pending the maintainer, before F5): how step 2 of INV-11 avoids a 1v1 host deciding their own
dispute. Until answered, specs that touch them take the
conservative default (the round is voided, no ELO) and record an assumed decision.

## Revised by the replanning of 2026-11-28 (in force when the F3 specs are approved)

The table above holds the revised wording of INV-03, INV-04 and INV-06 since `open-rooms` (F3); the rest waits for its feature.

- INV-03 also guards creating a room and joining one from the list, not only queueing. (FR-31, AD-181) In force: `open-rooms`.
- INV-04: joining or creating a room cancels the account's quick-match ticket. (AD-184) In force: `open-rooms`.
- INV-05 applies only to parties formed by quick match; a join from the list has no ready check. (FR-12, FR-26) The join has none
  since `open-rooms`; the table row changes with `quick-match`.
- INV-06: a leveling room stays `active` when a member joins it from the list; the new member is unconfirmed until
  their agent sees them. A PvP room accepts joins only before `active`. (FR-26, AD-180) In force: `open-rooms`. A room opened from
  the list becomes `active` only with at least two members, every one confirmed, and a PvP room only when full (open-rooms D-04); a
  room a match formed keeps its rule.

- Ladder and era are declared once per character (FR-02, CHR-15), and the API refuses a second declaration (409 `already-declared`).
  The era alone can change afterwards, never while a queue ticket, an open ready check or an open room names the character; the
  ladder cannot. A ticket and a room fix their era when they are made, so a change never rewrites one; ratings stay with the
  character (INV-15). In force: `era-change` (maintainer, 2026-12-01: PRF-03 holds for the ladder only).

## Proposed (not in force until their feature is specified)

Added with FR-33…FR-36 on 2026-11-28 and settled with the conservative defaults of AD-183. They take an ID and a row
in the table above when the spec is approved.

- The room list shows a player only rooms of their own region. (FR-08, FR-25)
- A spotted room is never presented as a platform room. It carries its origin everywhere it is listed, and none of
  the platform's guarantees (confirmed party, host, ready check, score) apply to it. (FR-34, FR-35)
- A spotted room enters the list only from a sighting on the game-search screen; a sighting from inside a game only
  refreshes a room already listed. (FR-34)
- A spotted room leaves the list when an agent reports that joining it by name failed because the game does not
  exist, or when its last sighting is older than 10 minutes (remote config). One report is enough. A "full" answer
  only marks it full; an unrecognised answer changes nothing. (FR-36)
- A sighting never carries the character name or BattleTag of a player who does not use the platform, and an agent
  sends sightings only after its player chose to. (FR-34, ADR 040)
