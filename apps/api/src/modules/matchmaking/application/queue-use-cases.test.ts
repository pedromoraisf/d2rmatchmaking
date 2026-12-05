import { describe, expect, it } from 'vitest';
import { createSerialLock } from './serial-lock.ts';
import { queueSetup } from './testing/queue-setup.ts';

const duel = (characterId: string) => ({
  mode: 'pvp' as const,
  characterId,
  difficulty: 'hell' as const,
  region: 'americas' as const,
  format: 'duel' as const,
  rules: 'gm' as const,
});

describe('leaveQueue (QUE-13)', () => {
  it('removes the player’s own ticket and reports the leave to the site', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    const joined = await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    const ticketId = joined.ok ? joined.value.id : '';

    const result = await t.queue.leaveQueue({ accountId: 'alice', ticketId });

    expect(result).toStrictEqual({ ok: true, value: undefined });
    expect(await t.queue.myTicket({ accountId: 'alice' })).toBeNull();
    expect(t.bus.leaveReasons()).toStrictEqual(['left-by-player']);
  });

  it('answers not-found for a ticket that is someone else’s and removes nothing', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    const joined = await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    const ticketId = joined.ok ? joined.value.id : '';

    expect(await t.queue.leaveQueue({ accountId: 'bob', ticketId })).toStrictEqual({
      ok: false,
      error: 'not-found',
    });
    expect(await t.queue.myTicket({ accountId: 'alice' })).not.toBeNull();
  });

  it('answers not-found for an unknown ticket', async () => {
    const t = queueSetup();
    expect(await t.queue.leaveQueue({ accountId: 'alice', ticketId: 'nope' })).toStrictEqual({
      ok: false,
      error: 'not-found',
    });
  });
});

describe('dropTicket (QUE-14)', () => {
  it.each(['agent-offline', 'agent-revoked', 'site-closed'] as const)(
    'removes the ticket and tells the site why (%s)',
    async (reason) => {
      const t = queueSetup();
      t.readyPlayer('alice', 'c-sorc');
      await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });

      await t.queue.dropTicket({ accountId: 'alice', reason });

      expect(await t.queue.myTicket({ accountId: 'alice' })).toBeNull();
      expect(t.bus.leaveReasons().at(-1)).toBe(reason);
    },
  );

  it('does nothing for an account with no ticket', async () => {
    const t = queueSetup();
    await t.queue.dropTicket({ accountId: 'alice', reason: 'agent-offline' });
    expect(t.bus.published).toHaveLength(0);
  });
});

describe('exclusively (open-rooms OPR-04, INV-04)', () => {
  it('removes the account\u2019s ticket and tells the site the player left', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    t.readyPlayer('bob', 'c-pal');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });

    await t.queue.exclusively((queue) => queue.leaveQueueOf('alice'));

    expect(await t.queue.myTicket({ accountId: 'alice' })).toBeNull();
    expect(t.bus.leaveReasons()).toStrictEqual(['left-by-player']);
  });

  it('leaves the tickets of other accounts alone', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    t.readyPlayer('bob', 'c-pal');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.joinQueue({ accountId: 'bob', request: { ...duel('c-pal'), difficulty: 'normal' } });

    await t.queue.exclusively((queue) => queue.leaveQueueOf('alice'));

    expect(await t.queue.myTicket({ accountId: 'bob' })).not.toBeNull();
  });

  it('does nothing for an account with no ticket', async () => {
    const t = queueSetup();
    await t.queue.exclusively((queue) => queue.leaveQueueOf('alice'));
    expect(t.bus.published).toHaveLength(0);
  });

  it('holds the queue\u2019s lock: a join that starts meanwhile waits for the work to end', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    const order: string[] = [];
    let release: () => void = () => undefined;
    const held = t.queue.exclusively(async () => {
      order.push('work starts');
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      order.push('work ends');
    });
    const joined = t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') }).then(() => {
      order.push('join ends');
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(order).toStrictEqual(['work starts']);

    release();
    await Promise.all([held, joined]);

    expect(order).toStrictEqual(['work starts', 'work ends', 'join ends']);
  });

  it('says whether the account is in an open ready check', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    t.readyPlayer('bob', 'c-pal');
    expect(await t.queue.exclusively((queue) => queue.inReadyCheck('alice'))).toBe(false);
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.joinQueue({ accountId: 'bob', request: duel('c-pal') });

    expect(await t.queue.exclusively((queue) => queue.inReadyCheck('alice'))).toBe(true);
    expect(await t.queue.exclusively((queue) => queue.inReadyCheck('carol'))).toBe(false);
  });
});

describe('myTicket (QUE-15)', () => {
  it('answers null when the player is not queued', async () => {
    const t = queueSetup();
    expect(await t.queue.myTicket({ accountId: 'alice' })).toBeNull();
  });

  it('shows the pool: the compatible tickets that wait, the ticket included, and no names', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    t.readyPlayer('cara', 'c-zon');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.joinQueue({ accountId: 'cara', request: { ...duel('c-zon'), region: 'europe' } });

    const mine = await t.queue.myTicket({ accountId: 'alice' });

    expect(mine).toMatchObject({ status: 'waiting', poolSize: 1 });
    expect(JSON.stringify(mine)).not.toContain('cara');
  });

  it('shows the band widened by the time waited', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    t.clock.advance(65_000);

    expect(await t.queue.myTicket({ accountId: 'alice' })).toMatchObject({ band: { low: 1400, high: 1600 } });
  });
});

describe('the queue lock', () => {
  it('runs the work one piece at a time, in call order', async () => {
    const lock = createSerialLock();
    const order: string[] = [];
    const slow = lock.run(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('first');
    });
    const quick = lock.run(async () => {
      order.push('second');
    });
    await Promise.all([slow, quick]);
    expect(order).toStrictEqual(['first', 'second']);
  });

  it('keeps running after a piece of work throws', async () => {
    const lock = createSerialLock();
    const failing = lock.run(async () => {
      throw new Error('boom');
    });
    const next = lock.run(async () => 'ok');
    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
  });

  it('lets two concurrent joins and a matcher run form one match, not two', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    t.readyPlayer('bob', 'c-hammer');
    t.readyPlayer('cara', 'c-zon');

    await Promise.all([
      t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') }),
      t.queue.joinQueue({ accountId: 'bob', request: duel('c-hammer') }),
      t.queue.runMatcher(),
      t.queue.joinQueue({ accountId: 'cara', request: duel('c-zon') }),
    ]);

    // One group opens one ready check (RDY-01); the third ticket waits in the queue.
    expect(t.bus.readyChecksStarted()).toHaveLength(1);
    expect(await t.store.all()).toHaveLength(1);
    const formed = t.outbox.appended.filter((event) => event.type === 'MatchFormed');
    expect(formed).toHaveLength(0);
  });
});

describe('the queue size metric (QUE-16)', () => {
  const hellPool = { mode: 'pvp', difficulty: 'hell', ladder: 'sc-ladder', era: 'rotw' } as const;
  const normalPool = { ...hellPool, difficulty: 'normal' } as const;

  it('reports the waiting count of the pool after a join', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });

    // One report from the join itself and one from the matcher run that follows it.
    expect(t.metrics.sizes).toStrictEqual([
      { attributes: hellPool, size: 1 },
      { attributes: hellPool, size: 1 },
    ]);
  });

  it('reports each pool on its own', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    t.readyPlayer('bob', 'c-hammer');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.joinQueue({ accountId: 'bob', request: { ...duel('c-hammer'), difficulty: 'normal' } });

    expect(t.metrics.sizes.slice(-2)).toStrictEqual([
      { attributes: hellPool, size: 1 },
      { attributes: normalPool, size: 1 },
    ]);
  });

  it('reports the pool as empty after the player leaves it', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    const joined = await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.leaveQueue({ accountId: 'alice', ticketId: joined.ok ? joined.value.id : '' });

    expect(t.metrics.sizes.at(-1)).toStrictEqual({ attributes: hellPool, size: 0 });
  });

  it('reports the pool as empty after the player leaves it to open or join a room', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.exclusively((queue) => queue.leaveQueueOf('alice'));

    expect(t.metrics.sizes.at(-1)).toStrictEqual({ attributes: hellPool, size: 0 });
  });

  it('reports the pool as empty after the platform drops the ticket', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.dropTicket({ accountId: 'alice', reason: 'agent-offline' });

    expect(t.metrics.sizes.at(-1)).toStrictEqual({ attributes: hellPool, size: 0 });
  });
});

describe('isCharacterInUse (era-change ERC-04)', () => {
  it('is true for the character of the waiting ticket and false for another character of the account', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });

    expect(await t.queue.isCharacterInUse({ accountId: 'alice', characterId: 'c-sorc' })).toBe(true);
    expect(await t.queue.isCharacterInUse({ accountId: 'alice', characterId: 'c-other' })).toBe(false);
    expect(await t.queue.isCharacterInUse({ accountId: 'bob', characterId: 'c-sorc' })).toBe(false);
  });

  it('is false once the ticket has left the queue', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    const joined = await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.leaveQueue({ accountId: 'alice', ticketId: joined.ok ? joined.value.id : '' });

    expect(await t.queue.isCharacterInUse({ accountId: 'alice', characterId: 'c-sorc' })).toBe(false);
  });

  it('is true for each member of an open ready check and false after it ends', async () => {
    const t = queueSetup();
    t.readyPlayer('alice', 'c-sorc');
    t.readyPlayer('bob', 'c-hammer');
    await t.queue.joinQueue({ accountId: 'alice', request: duel('c-sorc') });
    await t.queue.joinQueue({ accountId: 'bob', request: duel('c-hammer') });
    expect(await t.queue.myTicket({ accountId: 'alice' })).toBeNull();
    expect(await t.queue.openReadyCheckOf({ accountId: 'alice' })).not.toBeNull();

    expect(await t.queue.isCharacterInUse({ accountId: 'alice', characterId: 'c-sorc' })).toBe(true);
    expect(await t.queue.isCharacterInUse({ accountId: 'bob', characterId: 'c-hammer' })).toBe(true);
    expect(await t.queue.isCharacterInUse({ accountId: 'bob', characterId: 'c-sorc' })).toBe(false);

    const checkId = t.bus.readyChecksStarted()[0]?.readyCheckId ?? '';
    await t.queue.answerReadyCheck({ accountId: 'bob', checkId, answer: 'decline' });

    expect(await t.queue.isCharacterInUse({ accountId: 'bob', characterId: 'c-hammer' })).toBe(false);
  });
});
