import { describe, expect, it } from 'vitest';
import type { AnyDomainEvent, MatchMember } from '../shared-kernel/index.ts';
import { compareStreamIds, projectStreamEvent, type CurrentAgentLookup } from './stream-projection.ts';

const agentOf: Record<string, string> = { 'account-1': 'agent-1', 'account-2': 'agent-2' };

/** Inline lookup: platform tests cannot import a module's fakes (platform-uses-public-ports). */
const agents: CurrentAgentLookup = {
  currentAgentOf: async (accountId) => agentOf[accountId] ?? null,
};

const members: readonly MatchMember[] = [
  { accountId: 'account-1', characterId: null, joinOrder: 1, role: 'host' },
  { accountId: 'account-2', characterId: null, joinOrder: 2, role: 'member' },
];

/** The same members as the site's stream lists them: no character and no team (stream-budget SBG-03). */
const siteMembers = [
  { accountId: 'account-1', joinOrder: 1, role: 'host' },
  { accountId: 'account-2', joinOrder: 2, role: 'member' },
];

const assignment: AnyDomainEvent = {
  type: 'RoomAssignmentChanged',
  payload: { roomId: 'room-1', run: 1, expectedGameName: 'mmbaalh-1', members },
};

const stage: AnyDomainEvent = {
  type: 'RoomStageChanged',
  payload: { roomId: 'room-1', stage: 'created', members },
};

describe('what a site stream says of a member (stream-budget SBG-03)', () => {
  const kept = [
    {
      accountId: 'account-1',
      characterId: 'char-1',
      joinOrder: 1,
      role: 'host' as const,
      team: 'a' as const,
      confirmed: true,
      elsewhere: false,
    },
    {
      accountId: 'account-2',
      characterId: 'char-2',
      joinOrder: 2,
      role: 'member' as const,
      team: 'b' as const,
      confirmed: false,
    },
  ];

  it('never sends the character or the team of a member to a site, in any event that lists members', async () => {
    const events: AnyDomainEvent[] = [
      {
        type: 'RoomAssignmentChanged',
        payload: { roomId: 'r', run: 1, expectedGameName: 'mmbaalh-1', members: kept },
      },
      { type: 'RoomStageChanged', payload: { roomId: 'r', stage: 'created', members: kept } },
      {
        type: 'RoomRunOpened',
        payload: { roomId: 'r', run: 2, expectedGameName: 'mmbaalh-2', members: kept },
      },
      {
        type: 'RoomMemberChanged',
        payload: { roomId: 'r', change: 'confirmed', accountId: 'account-1', members: kept },
      },
    ];
    for (const event of events) {
      const deliveries = await projectStreamEvent(event, agents);
      const toSites = deliveries.filter((delivery) => delivery.stream === 'site');
      expect(toSites.length, event.type).toBeGreaterThan(0);
      for (const delivery of toSites) {
        const text = JSON.stringify(delivery.event);
        expect(text, event.type).not.toContain('characterId');
        expect(text, event.type).not.toContain('"team"');
        expect(text, event.type).not.toContain('char-');
      }
    }
  });

  it('keeps the account, the order, the role and the marks, and leaves a mark out when the room has none', async () => {
    const [first] = await projectStreamEvent(
      {
        type: 'RoomMemberChanged',
        payload: { roomId: 'r', change: 'confirmed', accountId: 'account-1', members: kept },
      },
      agents,
    );
    expect(first?.event.type === 'room.member_changed' && first.event.data.members).toStrictEqual([
      { accountId: 'account-1', joinOrder: 1, role: 'host', confirmed: true, elsewhere: false },
      { accountId: 'account-2', joinOrder: 2, role: 'member', confirmed: false },
    ]);
  });
});

describe('the game closed mark on a site stream (game-closed-mirror GCM-01, GCM-02)', () => {
  const closed = [
    {
      accountId: 'account-1',
      characterId: 'char-1',
      joinOrder: 1,
      role: 'host' as const,
      confirmed: true,
      elsewhere: false,
      gameClosed: true,
    },
    {
      accountId: 'account-2',
      characterId: 'char-2',
      joinOrder: 2,
      role: 'member' as const,
      confirmed: true,
      elsewhere: false,
    },
  ];

  it('sends the mark of the member that has it, to every member, and leaves it out for the others', async () => {
    const deliveries = await projectStreamEvent(
      {
        type: 'RoomMemberChanged',
        payload: { roomId: 'r', change: 'game_closed', accountId: 'account-1', members: closed },
      },
      agents,
    );
    const toSites = deliveries.filter((delivery) => delivery.stream === 'site');
    expect(toSites).toHaveLength(2);
    for (const delivery of toSites) {
      expect(delivery.event.type === 'room.member_changed' && delivery.event.data.change).toBe('game_closed');
      expect(delivery.event.type === 'room.member_changed' && delivery.event.data.members).toStrictEqual([
        {
          accountId: 'account-1',
          joinOrder: 1,
          role: 'host',
          confirmed: true,
          elsewhere: false,
          gameClosed: true,
        },
        { accountId: 'account-2', joinOrder: 2, role: 'member', confirmed: true, elsewhere: false },
      ]);
    }
  });

  it('sends no agent message for a game_closed change', async () => {
    const deliveries = await projectStreamEvent(
      {
        type: 'RoomMemberChanged',
        payload: { roomId: 'r', change: 'game_closed', accountId: 'account-1', members: closed },
      },
      agents,
    );
    expect(deliveries.filter((delivery) => delivery.stream === 'agent')).toStrictEqual([]);
  });
});

describe('projectStreamEvent', () => {
  it('a two-member assignment yields two site and two agent recipients', async () => {
    const deliveries = await projectStreamEvent(assignment, agents);

    expect(deliveries.filter((delivery) => delivery.stream === 'site')).toHaveLength(2);
    expect(deliveries.filter((delivery) => delivery.stream === 'agent')).toHaveLength(2);
    expect(deliveries.filter((delivery) => delivery.stream === 'agent')).toEqual([
      expect.objectContaining({ agentId: 'agent-1' }),
      expect.objectContaining({ agentId: 'agent-2' }),
    ]);
  });

  it("the agent's copy of an assignment keeps the key with no members; the site's keeps them (SEG-03)", async () => {
    const deliveries = await projectStreamEvent(assignment, agents);

    for (const delivery of deliveries.filter((candidate) => candidate.stream === 'agent')) {
      expect(delivery.event).toStrictEqual({
        type: 'room.assigned',
        data: { roomId: 'room-1', run: 1, expectedGameName: 'mmbaalh-1', members: [] },
      });
      expect(JSON.stringify(delivery.event)).not.toContain('account-');
    }
    for (const delivery of deliveries.filter((candidate) => candidate.stream === 'site')) {
      expect(delivery.event).toStrictEqual({
        type: 'room.assigned',
        data: { roomId: 'room-1', run: 1, expectedGameName: 'mmbaalh-1', members: siteMembers },
      });
    }
  });

  it("the agent's copy of a new run keeps the key with no members; the site's keeps them (SEG-03)", async () => {
    const opened: AnyDomainEvent = {
      type: 'RoomRunOpened',
      payload: { roomId: 'room-1', run: 2, expectedGameName: 'mmbaalh-2', members },
    };

    const deliveries = await projectStreamEvent(opened, agents);

    const toAgents = deliveries.filter((candidate) => candidate.stream === 'agent');
    expect(toAgents).toHaveLength(2);
    for (const delivery of toAgents) {
      expect(delivery.event).toStrictEqual({
        type: 'room.run_opened',
        data: { roomId: 'room-1', run: 2, expectedGameName: 'mmbaalh-2', members: [] },
      });
    }
    for (const delivery of deliveries.filter((candidate) => candidate.stream === 'site')) {
      expect(delivery.event).toStrictEqual({
        type: 'room.run_opened',
        data: { roomId: 'room-1', run: 2, expectedGameName: 'mmbaalh-2', members: siteMembers },
      });
    }
  });

  it('an assignment to a member without an agent gives only the site recipient', async () => {
    const withoutAgent: CurrentAgentLookup = { currentAgentOf: async () => null };

    const deliveries = await projectStreamEvent(assignment, withoutAgent);

    expect(deliveries.map((delivery) => delivery.stream)).toEqual(['site', 'site']);
  });

  it('a stage change yields no agent recipient', async () => {
    const deliveries = await projectStreamEvent(stage, agents);

    expect(deliveries.map((delivery) => delivery.stream)).toEqual(['site', 'site']);
    expect(deliveries.map((delivery) => delivery.event.type)).toEqual([
      'room.stage_changed',
      'room.stage_changed',
    ]);
  });

  it('an expired or closed room also goes to the current agent of each member (ARL-01)', async () => {
    for (const ended of ['expired', 'closed'] as const) {
      const event: AnyDomainEvent = {
        type: 'RoomStageChanged',
        payload: { roomId: 'room-1', stage: ended, members },
      };

      const deliveries = await projectStreamEvent(event, agents);

      expect(deliveries.map((delivery) => [delivery.stream, delivery.event.type])).toEqual([
        ['site', 'room.stage_changed'],
        ['agent', 'room.stage_changed'],
        ['site', 'room.stage_changed'],
        ['agent', 'room.stage_changed'],
      ]);
    }
  });

  it("the agent's copy of an ended room carries the room and the stage only; the site's keeps the members of an expired room and none of a closed one (SEG-01, SBG-02)", async () => {
    for (const ended of ['expired', 'closed'] as const) {
      const event: AnyDomainEvent = {
        type: 'RoomStageChanged',
        payload: { roomId: 'room-1', stage: ended, members },
      };

      const deliveries = await projectStreamEvent(event, agents);

      const toAgents = deliveries.filter((delivery) => delivery.stream === 'agent');
      const toSites = deliveries.filter((delivery) => delivery.stream === 'site');
      expect(toAgents).toHaveLength(2);
      for (const delivery of toAgents) {
        expect(delivery.event).toStrictEqual({
          type: 'room.stage_changed',
          data: { roomId: 'room-1', stage: ended },
        });
        expect(JSON.stringify(delivery.event)).not.toContain('account-');
      }
      expect(toSites).toHaveLength(2);
      for (const delivery of toSites) {
        expect(delivery.event).toStrictEqual({
          type: 'room.stage_changed',
          data: { roomId: 'room-1', stage: ended, members: ended === 'expired' ? siteMembers : [] },
        });
      }
    }
  });

  it("the site's stage change lists the members for created and expired only (SBG-02, SEG-01)", async () => {
    const stages = ['formed', 'awaiting_host', 'created', 'active', 'expired', 'closed'] as const;
    for (const next of stages) {
      const event: AnyDomainEvent = {
        type: 'RoomStageChanged',
        payload: { roomId: 'room-1', stage: next, members },
      };

      const deliveries = await projectStreamEvent(event, agents);

      const toSites = deliveries.filter((delivery) => delivery.stream === 'site');
      expect(toSites).toHaveLength(2);
      for (const delivery of toSites) {
        expect(delivery.event).toStrictEqual({
          type: 'room.stage_changed',
          data: {
            roomId: 'room-1',
            stage: next,
            members: ['created', 'expired'].includes(next) ? siteMembers : [],
          },
        });
      }
    }
  });

  it('a lean stage change is a fraction of a full one on the wire (SBG-02)', async () => {
    const wire = async (next: 'created' | 'active'): Promise<number> => {
      const [first] = await projectStreamEvent(
        { type: 'RoomStageChanged', payload: { roomId: 'room-1', stage: next, members } },
        agents,
      );
      return JSON.stringify(first?.event.data).length;
    };

    expect(await wire('active')).toBeLessThan((await wire('created')) / 2);
  });

  it('a new run goes to every member site and current agent with the new name (LBR-06)', async () => {
    const runOpened: AnyDomainEvent = {
      type: 'RoomRunOpened',
      payload: { roomId: 'room-1', run: 2, expectedGameName: 'mmbaalh-2', members },
    };

    const deliveries = await projectStreamEvent(runOpened, agents);

    expect(deliveries.map((delivery) => [delivery.stream, delivery.event.type])).toEqual([
      ['site', 'room.run_opened'],
      ['agent', 'room.run_opened'],
      ['site', 'room.run_opened'],
      ['agent', 'room.run_opened'],
    ]);
    expect(deliveries[1]).toMatchObject({
      agentId: 'agent-1',
      event: { data: { run: 2, expectedGameName: 'mmbaalh-2' } },
    });
  });

  it('a member change goes to the sites of the members, and to the member who left (LBR-04, LBR-07)', async () => {
    const confirmed: AnyDomainEvent = {
      type: 'RoomMemberChanged',
      payload: { roomId: 'room-1', change: 'confirmed', accountId: 'account-2', members },
    };
    const left: AnyDomainEvent = {
      type: 'RoomMemberChanged',
      payload: {
        roomId: 'room-1',
        change: 'left',
        accountId: 'account-3',
        members,
      },
    };

    const confirmedTo = await projectStreamEvent(confirmed, agents);
    const leftTo = await projectStreamEvent(left, agents);

    expect(confirmedTo.map((delivery) => delivery.stream)).toEqual(['site', 'site']);
    expect(confirmedTo.map((delivery) => ('accountId' in delivery ? delivery.accountId : ''))).toEqual([
      'account-1',
      'account-2',
    ]);
    expect(leftTo.map((delivery) => ('accountId' in delivery ? delivery.accountId : ''))).toEqual([
      'account-1',
      'account-2',
      'account-3',
    ]);
    expect(leftTo[2]).toMatchObject({
      event: { type: 'room.member_changed', data: { change: 'left', accountId: 'account-3' } },
    });
  });

  const withLeaver: CurrentAgentLookup = {
    currentAgentOf: async (accountId) =>
      accountId === 'account-3' ? 'agent-3' : (agentOf[accountId] ?? null),
  };

  it("a leave tells the leaving member's agent, with the room and the reason only; no other change does (ARJ-01)", async () => {
    const left: AnyDomainEvent = {
      type: 'RoomMemberChanged',
      payload: { roomId: 'room-1', change: 'left', accountId: 'account-3', members },
    };

    const deliveries = await projectStreamEvent(left, withLeaver);
    const toAgents = deliveries.filter((delivery) => delivery.stream === 'agent');

    expect(toAgents).toStrictEqual([
      {
        stream: 'agent',
        agentId: 'agent-3',
        event: { type: 'room.assignment_ended', data: { roomId: 'room-1', reason: 'left' } },
      },
    ]);
    expect(JSON.stringify(toAgents)).not.toContain('account-');
    for (const change of ['confirmed', 'host_changed', 'elsewhere', 'returned', 'joined'] as const) {
      const others = await projectStreamEvent(
        { type: 'RoomMemberChanged', payload: { roomId: 'room-1', change, accountId: 'account-3', members } },
        withLeaver,
      );
      expect(
        others.filter((delivery) => delivery.stream === 'agent'),
        change,
      ).toStrictEqual([]);
    }
  });

  it('a leave sends no agent message when the member has no current agent', async () => {
    const left: AnyDomainEvent = {
      type: 'RoomMemberChanged',
      payload: { roomId: 'room-1', change: 'left', accountId: 'account-3', members },
    };

    const deliveries = await projectStreamEvent(left, { currentAgentOf: async () => null });

    expect(deliveries.every((delivery) => delivery.stream === 'site')).toBe(true);
  });

  it('a join goes to every member\u2019s site, the joiner\u2019s included (OPR-11)', async () => {
    const joined: AnyDomainEvent = {
      type: 'RoomMemberChanged',
      payload: { roomId: 'room-1', change: 'joined', accountId: 'account-2', members },
    };

    const deliveries = await projectStreamEvent(joined, agents);

    expect(deliveries.map((delivery) => ('accountId' in delivery ? delivery.accountId : ''))).toEqual([
      'account-1',
      'account-2',
    ]);
    expect(deliveries[1]).toMatchObject({
      stream: 'site',
      event: { type: 'room.member_changed', data: { change: 'joined', accountId: 'account-2' } },
    });
  });

  it('presence goes to its owner only', async () => {
    const presence: AnyDomainEvent = {
      type: 'AgentPresenceChanged',
      payload: {
        agentId: 'agent-1',
        accountId: 'account-1',
        online: true,
        gameRunning: true,
        screen: 'UNKNOWN',
      },
    };

    const deliveries = await projectStreamEvent(presence, agents);

    expect(deliveries).toEqual([
      {
        stream: 'site',
        accountId: 'account-1',
        event: {
          type: 'agent.presence_changed',
          data: { agentId: 'agent-1', online: true, gameRunning: true, screen: 'UNKNOWN' },
        },
      },
    ]);
  });

  it('an agent that went offline is told to its owner only, never to an agent stream (SEG-04)', async () => {
    const offline: AnyDomainEvent = {
      type: 'AgentPresenceChanged',
      payload: {
        agentId: 'agent-1',
        accountId: 'account-1',
        online: false,
        gameRunning: true,
        screen: 'UNKNOWN',
      },
    };

    const deliveries = await projectStreamEvent(offline, agents);

    expect(deliveries).toEqual([
      {
        stream: 'site',
        accountId: 'account-1',
        event: {
          type: 'agent.presence_changed',
          data: { agentId: 'agent-1', online: false, gameRunning: true, screen: 'UNKNOWN' },
        },
      },
    ]);
  });

  it('CharactersRecorded goes to the owner site only, as characters.updated with no body', async () => {
    const recorded: AnyDomainEvent = { type: 'CharactersRecorded', payload: { accountId: 'account-1' } };

    expect(await projectStreamEvent(recorded, agents)).toEqual([
      { stream: 'site', accountId: 'account-1', event: { type: 'characters.updated', data: {} } },
    ]);
  });

  it('QueueUpdated goes to the owner site only, as queue.updated with the view or the left reason', async () => {
    const waiting: AnyDomainEvent = {
      type: 'QueueUpdated',
      payload: {
        accountId: 'account-1',
        update: {
          id: 'ticket-1',
          status: 'waiting',
          mode: 'pvp',
          options: {
            mode: 'pvp',
            characterId: 'char-1',
            difficulty: 'hell',
            region: 'americas',
            format: 'duel',
            rules: 'gm',
          },
          joinedAt: '2026-11-10T12:00:00.000Z',
          band: { low: 1400, high: 1600 },
          poolSize: 2,
        },
      },
    };
    const left: AnyDomainEvent = {
      type: 'QueueUpdated',
      payload: { accountId: 'account-1', update: { status: 'left', reason: 'agent-offline' } },
    };

    expect(await projectStreamEvent(waiting, agents)).toEqual([
      {
        stream: 'site',
        accountId: 'account-1',
        event: {
          type: 'queue.updated',
          data: (waiting as Extract<AnyDomainEvent, { type: 'QueueUpdated' }>).payload.update,
        },
      },
    ]);
    expect(await projectStreamEvent(left, agents)).toEqual([
      {
        stream: 'site',
        accountId: 'account-1',
        event: { type: 'queue.updated', data: { status: 'left', reason: 'agent-offline' } },
      },
    ]);
  });

  it('AgentRevoked and MatchFormed project to nothing', async () => {
    const revoked: AnyDomainEvent = {
      type: 'AgentRevoked',
      payload: { agentId: 'agent-1', accountId: 'account-1' },
    };
    const formed: AnyDomainEvent = {
      type: 'MatchFormed',
      payload: {
        matchId: 'match-1',
        mode: 'leveling',
        activity: 'baal',
        difficulty: 'hell',
        region: 'americas',
        ladder: 'sc-ladder',
        era: 'rotw',
        members,
      },
    };

    expect(await projectStreamEvent(revoked, agents)).toEqual([]);
    expect(await projectStreamEvent(formed, agents)).toEqual([]);
  });
});

describe('compareStreamIds', () => {
  it('ids increase with outbox order', () => {
    const ordered = ['12', '12.1', '12.2', '13'];

    for (let index = 1; index < ordered.length; index += 1) {
      const previous = ordered[index - 1] ?? '';
      const current = ordered[index] ?? '';
      expect(compareStreamIds(previous, current)).toBeLessThan(0);
      expect(compareStreamIds(current, previous)).toBeGreaterThan(0);
    }
  });

  it('compares equal ids as equal', () => {
    expect(compareStreamIds('12.3', '12.3')).toBe(0);
  });

  it('compares outbox ids numerically, not as text', () => {
    expect(compareStreamIds('9', '10')).toBeLessThan(0);
  });

  it('throws on a malformed id', () => {
    expect(() => compareStreamIds('12.x', '13')).toThrow(RangeError);
  });
});

describe('projectStreamEvent: ready checks (RDY-01, RDY-02, RDY-03)', () => {
  const started: AnyDomainEvent = {
    type: 'ReadyCheckStarted',
    payload: {
      readyCheckId: 'rc-1',
      mode: 'pvp',
      difficulty: 'hell',
      deadline: '2026-11-10T12:01:00.000Z',
      serverNow: '2026-11-10T12:00:00.000Z',
      members: [
        { accountId: 'account-1', position: 1, characterClass: 'sorceress', level: 90, accepted: false },
        { accountId: 'account-2', position: 2, characterClass: 'barbarian', level: 84, accepted: false },
      ],
    },
  };

  it('opens the check on each member’s site and agent, with the member’s own mark as you', async () => {
    const deliveries = await projectStreamEvent(started, agents);

    expect(deliveries.map((delivery) => delivery.stream)).toEqual(['site', 'agent', 'site', 'agent']);
    const first = deliveries[0];
    expect(first?.stream === 'site' && first.event).toStrictEqual({
      type: 'ready_check.started',
      data: {
        id: 'rc-1',
        mode: 'pvp',
        difficulty: 'hell',
        deadline: '2026-11-10T12:01:00.000Z',
        now: '2026-11-10T12:00:00.000Z',
        members: [
          { position: 1, class: 'sorceress', level: 90, accepted: false, you: true },
          { position: 2, class: 'barbarian', level: 84, accepted: false, you: false },
        ],
      },
    });
  });

  it("gives the agent's copy of the open check no members, and the site's its members (SEG-03)", async () => {
    const deliveries = await projectStreamEvent(started, agents);

    const toAgents = deliveries.filter((delivery) => delivery.stream === 'agent');
    expect(toAgents).toHaveLength(2);
    for (const delivery of toAgents) {
      expect(delivery.event).toStrictEqual({
        type: 'ready_check.started',
        data: {
          id: 'rc-1',
          mode: 'pvp',
          difficulty: 'hell',
          deadline: '2026-11-10T12:01:00.000Z',
          now: '2026-11-10T12:00:00.000Z',
          members: [],
        },
      });
    }
    for (const delivery of deliveries.filter((candidate) => candidate.stream === 'site')) {
      expect(delivery.event.type === 'ready_check.started' && delivery.event.data.members).toHaveLength(2);
    }
  });

  it('never carries an account id in the check body the recipient reads', async () => {
    const deliveries = await projectStreamEvent(started, agents);
    // The routing fields (`accountId`, `agentId`) stay in the envelope; the event body names nobody.
    expect(JSON.stringify(deliveries.map((delivery) => delivery.event))).not.toMatch(/account-\d/u);
  });

  it('sends an acceptance to the sites only, not to the agents', async () => {
    const updated: AnyDomainEvent = { ...started, type: 'ReadyCheckUpdated' };
    const deliveries = await projectStreamEvent(updated, agents);
    expect(deliveries.map((delivery) => delivery.stream)).toEqual(['site', 'site']);
  });

  it('sends the outcome to every member’s site and agent', async () => {
    const resolved: AnyDomainEvent = {
      type: 'ReadyCheckResolved',
      payload: { readyCheckId: 'rc-1', outcome: 'timed-out', accountIds: ['account-1', 'account-2'] },
    };
    const deliveries = await projectStreamEvent(resolved, agents);
    expect(deliveries.map((delivery) => delivery.stream)).toEqual(['site', 'agent', 'site', 'agent']);
    expect(deliveries[1]).toStrictEqual({
      stream: 'agent',
      agentId: 'agent-1',
      event: { type: 'ready_check.resolved', data: { id: 'rc-1', outcome: 'timed-out' } },
    });
  });
});

describe('projectStreamEvent looks the agents up together (UPK-04)', () => {
  /** A lookup that records when each call starts and answers only when released, last call first. */
  function gatedLookup() {
    const started: string[] = [];
    const release: Array<() => void> = [];
    const lookup: CurrentAgentLookup = {
      currentAgentOf: (accountId) =>
        new Promise((resolve) => {
          started.push(accountId);
          release.push(() => resolve(agentOf[accountId] ?? null));
        }),
    };
    return { lookup, started, releaseLastFirst: () => [...release].reverse().forEach((run) => run()) };
  }

  const events: Array<[string, AnyDomainEvent]> = [
    ['an assignment', assignment],
    ['an ended room', { type: 'RoomStageChanged', payload: { roomId: 'room-1', stage: 'closed', members } }],
    [
      'a new run',
      {
        type: 'RoomRunOpened',
        payload: { roomId: 'room-1', run: 2, expectedGameName: 'mmbaalh-2', members },
      },
    ],
    [
      'a resolved ready check',
      {
        type: 'ReadyCheckResolved',
        payload: { readyCheckId: 'rc-1', outcome: 'timed-out', accountIds: ['account-1', 'account-2'] },
      },
    ],
  ];

  it.each(events)(
    '%s: every lookup starts before any answers, and the order is the members’',
    async (_name, event) => {
      const { lookup, started, releaseLastFirst } = gatedLookup();

      const pending = projectStreamEvent(event, lookup);
      await Promise.resolve();
      expect(started).toEqual(['account-1', 'account-2']);
      releaseLastFirst();
      const deliveries = await pending;

      expect(
        deliveries.map((delivery) =>
          delivery.stream === 'site'
            ? delivery.accountId
            : delivery.stream === 'agent'
              ? delivery.agentId
              : 'rooms',
        ),
      ).toEqual(['account-1', 'agent-1', 'account-2', 'agent-2']);
    },
  );
});

describe('projectStreamEvent: the room list (RLS-12, RLS-13, RLS-15)', () => {
  const batch = {
    region: 'europe' as const,
    seq: 4,
    added: [
      {
        id: 'room-1',
        origin: 'platform' as const,
        gameName: 'mmbaalh-12',
        activity: 'baal' as const,
        difficulty: 'hell' as const,
        ladder: 'ladder' as const,
        core: 'softcore' as const,
        era: 'lod' as const,
        stage: 'created' as const,
        members: 3,
        capacity: 8,
        tags: ['chill' as const],
      },
    ],
    changed: [{ id: 'room-2', members: 5, stage: 'active' as const }],
    removed: [{ id: 'room-3', reason: 'full' as const }],
  };

  it('is one delivery for the region, not one per account', async () => {
    const deliveries = await projectStreamEvent(
      { type: 'RoomListingChanged', payload: batch },
      {
        currentAgentOf: () => Promise.reject(new Error('no lookup is needed')),
      },
    );

    expect(deliveries).toEqual([
      {
        stream: 'rooms',
        region: 'europe',
        event: {
          type: 'rooms.changed',
          data: { seq: 4, added: batch.added, changed: batch.changed, removed: batch.removed },
        },
      },
    ]);
  });

  it('does not carry the region inside the event body', async () => {
    const [delivery] = await projectStreamEvent(
      { type: 'RoomListingChanged', payload: batch },
      {
        currentAgentOf: () => Promise.resolve(null),
      },
    );

    expect(Object.keys(delivery?.event.data ?? {}).sort()).toEqual(['added', 'changed', 'removed', 'seq']);
  });
});
