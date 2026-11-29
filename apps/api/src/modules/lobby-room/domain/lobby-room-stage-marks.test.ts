// stream-budget SBG-02: the site's `room.stage_changed` carries the member list only for `created`, `expired` and `closed`. This test
// proves the rule is enough: a site that applies each event of a transition in order, takes the marks (`confirmed`,
// `elsewhere`) from the events that list members and takes none from a stage change to any other stage, ends with
// the marks the room really has, for every transition that emits `RoomStageChanged`.
import { describe, expect, it } from 'vitest';
import {
  SequentialIdGenerator,
  type AnyDomainEvent,
  type MatchFormedPayload,
} from '../../../shared-kernel/index.ts';
import { GameName } from './game-name.ts';
import { LobbyRoom, type RoomChange } from './lobby-room.ts';
import { Observation } from './observation.ts';

const T0 = new Date('2026-11-01T10:00:00.000Z');

/** The rule of `stream-projection.ts`: the stages whose site message lists the members. */
function listsMembers(stage: string): boolean {
  return stage === 'created' || stage === 'expired' || stage === 'closed';
}

type Marks = Record<string, string>;

function marksOf(members: readonly { accountId: string; confirmed?: boolean; elsewhere?: boolean }[]): Marks {
  return Object.fromEntries(
    members.map((member) => [
      member.accountId,
      `${member.confirmed === true ? 'confirmed' : 'unconfirmed'}/${member.elsewhere === true ? 'elsewhere' : 'here'}`,
    ]),
  );
}

/** What a site knows after the events of one transition, when it learns marks only where the rule sends them. */
function siteMarksAfter(before: Marks, events: readonly AnyDomainEvent[]): Marks {
  let known = { ...before };
  for (const event of events) {
    if (event.type === 'RoomStageChanged') {
      if (listsMembers(event.payload.stage)) known = marksOf(event.payload.members);
      else
        known = Object.fromEntries(
          Object.keys(marksOf(event.payload.members)).map((id) => [id, known[id] ?? '']),
        );
    } else if (
      event.type === 'RoomMemberChanged' ||
      event.type === 'RoomRunOpened' ||
      event.type === 'RoomAssignmentChanged'
    ) {
      known = marksOf(event.payload.members);
    }
  }
  return known;
}

function match(members: number): MatchFormedPayload {
  return {
    matchId: 'match-1',
    mode: 'leveling',
    activity: 'baal',
    difficulty: 'hell',
    region: 'americas',
    ladder: 'sc-ladder',
    era: 'rotw',
    members: Array.from({ length: members }, (_, index) => ({
      accountId: `account-${index + 1}`,
      characterId: null,
      joinOrder: index + 1,
      role: index === 0 ? ('host' as const) : ('member' as const),
    })),
  };
}

function seen(accountId: string, run = 1, value = 'mmbaalh-12'): Observation {
  const made = Observation.of({
    agentId: `agent-${accountId}`,
    idempotencyKey: `${accountId}-${run}-${value}`,
    roomId: 'room-1',
    accountId,
    type: 'GAME_NAME_SEEN',
    run,
    value,
    confidence: 0.9,
    capturedAt: T0,
  });
  if (!made.ok) throw new Error('expected an observation');
  return made.value;
}

function formed(members: number): RoomChange {
  const opened = LobbyRoom.fromMatch(match(members), 12, new SequentialIdGenerator('room'), T0);
  if (!opened.ok) throw new Error('expected the room to open');
  return opened.value;
}

function step(change: RoomChange | null): RoomChange {
  if (change === null) throw new Error('expected a change');
  return change;
}

function observed(room: LobbyRoom, accountId: string): RoomChange {
  const outcome = room.observe(seen(accountId));
  if (outcome.outcome === 'ignored') throw new Error('expected the observation to count');
  return outcome;
}

/** Every transition of a room's life with the room before it and the change it makes. */
function transitions(): { name: string; before: LobbyRoom; change: RoomChange }[] {
  const found: { name: string; before: LobbyRoom; change: RoomChange }[] = [];
  const record = (name: string, before: LobbyRoom, change: RoomChange): LobbyRoom => {
    found.push({ name, before, change });
    return change.room;
  };
  const opened = formed(3);
  const room0 = opened.room;
  const delivered = record('delivered', room0, step(room0.markAssignmentDelivered('account-1', T0)));
  const created = record('created by the host', delivered, observed(delivered, 'account-1'));
  const second = record('second member confirmed', created, observed(created, 'account-2'));
  const active = record('last member confirmed, room active', second, observed(second, 'account-3'));
  const next = GameName.of('baal', 'hell', 13);
  if (!next.ok) throw new Error('expected a game name');
  const reopened = active.openNextRun('account-1', next.value, T0);
  if (!reopened.ok) throw new Error('expected the next run');
  record('next run opened', active, reopened.value);
  const closed = active.close('account-1');
  if (!closed.ok) throw new Error('expected a close');
  record('host closes', active, closed.value);
  const left = active.leave('account-3');
  if (!left.ok) throw new Error('expected a leave');
  record('a member leaves an active room', active, left.value);
  const partial = second.leave('account-3');
  if (!partial.ok) throw new Error('expected a leave');
  record('the last unconfirmed member leaves, room active', second, partial.value);
  record(
    'expired while awaiting the host',
    delivered,
    step(delivered.expireIfDue(new Date(T0.getTime() + 4 * 60_000))),
  );
  const pair = formed(2).room;
  const pairLeft = pair.leave('account-2');
  if (!pairLeft.ok) throw new Error('expected a leave');
  const pairClosed = pairLeft.value.room.leave('account-1');
  if (!pairClosed.ok) throw new Error('expected a leave');
  record('the last member leaves, room closed', pairLeft.value.room, pairClosed.value);
  return found;
}

describe('stage changes and member marks (SBG-02)', () => {
  const all = transitions();

  it('covers the transitions that emit a stage change', () => {
    const withStage = all.filter((entry) =>
      entry.change.events.some((event) => event.type === 'RoomStageChanged'),
    );
    expect(withStage.length).toBeGreaterThanOrEqual(7);
  });

  for (const { name, before, change } of all) {
    const stages = change.events.filter((event) => event.type === 'RoomStageChanged');
    if (stages.length === 0) continue;
    it(`${name}: a site that takes marks only where the rule sends them ends with the room's marks`, () => {
      const known = siteMarksAfter(marksOf(before.members), change.events);
      const real = marksOf(change.room.members);
      // A member who left is no longer in the room: the member event of the leave lists the rest.
      expect(known).toEqual(real);
    });
  }

  it('the host observation changes a mark with a stage change alone, and so its stage lists the members', () => {
    const entry = all.find((candidate) => candidate.name === 'created by the host');
    if (entry === undefined) throw new Error('expected the transition');
    expect(entry.change.events.map((event) => event.type)).toEqual(['RoomStageChanged']);
    expect(marksOf(entry.before.members)).not.toEqual(marksOf(entry.change.room.members));
    expect(listsMembers('created')).toBe(true);
  });
});
