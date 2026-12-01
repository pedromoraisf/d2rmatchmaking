import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { FitCharacter, FitRoom, LevelFloors } from '../domain/room-fit.ts';
import type { RoomListing } from '../domain/room-listing.ts';
import { createRoomListUseCases, type ListRoomsRequest } from './room-list-use-cases.ts';
import type { AccountRegions, CharacterEligibility, RoomListReader } from './ports.ts';

// Resolved through the package, not by a relative path: the mutation sandbox sits two folders deeper than the source.
const FIXTURE = '@d2rmm/contracts/fixtures/room-fit-cases.json';

const fixture = JSON.parse(readFileSync(createRequire(import.meta.url).resolve(FIXTURE), 'utf8')) as {
  floors: LevelFloors;
  cases: { name: string; room: FitRoom; character: FitCharacter; reasons: string[] }[];
};

function listing(overrides: Partial<RoomListing> = {}): RoomListing {
  return {
    id: 'room-1',
    origin: 'platform',
    region: 'americas',
    gameName: 'mmbaalh-12',
    activity: 'baal',
    difficulty: 'hell',
    ladder: 'ladder',
    core: 'softcore',
    era: 'lod',
    stage: 'created',
    members: 3,
    capacity: 8,
    tags: [],
    ...overrides,
  };
}

const sorceress: FitCharacter = {
  level: 80,
  hardcore: false,
  ladder: 'ladder',
  era: 'lod',
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
};

function setup(options: { rooms?: RoomListing[]; region?: 'americas' | 'europe' | 'asia' | null } = {}) {
  const asked: string[] = [];
  const reader: RoomListReader = {
    listLive: (region) => {
      asked.push(region);
      return Promise.resolve((options.rooms ?? []).filter((room) => room.region === region));
    },
  };
  const regions: AccountRegions = {
    regionOf: () => Promise.resolve(options.region === undefined ? 'americas' : options.region),
  };
  const characters: CharacterEligibility = {
    characterOf: (accountId, characterId) =>
      Promise.resolve(accountId === 'ana' && characterId === 'sorc' ? sorceress : null),
  };
  const useCases = createRoomListUseCases({ reader, regions, characters, floors: fixture.floors });
  return { useCases, asked };
}

function request(overrides: Partial<ListRoomsRequest> = {}): ListRoomsRequest {
  return { accountId: 'ana', filters: {}, ...overrides };
}

describe('listRooms', () => {
  it('lists the rooms of the player region with the region named (RLS-02, RLS-04)', async () => {
    const { useCases, asked } = setup({
      rooms: [listing({ id: 'a' }), listing({ id: 'b', region: 'europe' })],
    });

    const answer = await useCases.listRooms(request());

    expect(asked).toEqual(['americas']);
    expect(answer.ok && answer.value.region).toBe('americas');
    expect(answer.ok && answer.value.rooms.map((row) => row.id)).toEqual(['a']);
  });

  it('lists the region of the account, whatever it is', async () => {
    const { useCases, asked } = setup({ region: 'asia', rooms: [listing({ id: 'c', region: 'asia' })] });

    const answer = await useCases.listRooms(request());

    expect(asked).toEqual(['asia']);
    expect(answer.ok && answer.value.rooms.map((row) => row.id)).toEqual(['c']);
  });

  it('refuses an account that does not exist', async () => {
    const { useCases } = setup({ region: null });

    expect(await useCases.listRooms(request())).toEqual({ ok: false, error: 'unauthenticated' });
  });

  it('keeps the order the reader gives (oldest first)', async () => {
    const { useCases } = setup({ rooms: [listing({ id: 'old' }), listing({ id: 'new' })] });

    const answer = await useCases.listRooms(request());

    expect(answer.ok && answer.value.rooms.map((row) => row.id)).toEqual(['old', 'new']);
  });

  it('answers rows with facts and counts only, and no fit without a character (RLS-10)', async () => {
    const { useCases } = setup({ rooms: [listing()] });

    const answer = await useCases.listRooms(request());

    expect(answer.ok && answer.value.rooms[0]).toEqual({
      id: 'room-1',
      origin: 'platform',
      gameName: 'mmbaalh-12',
      activity: 'baal',
      difficulty: 'hell',
      ladder: 'ladder',
      core: 'softcore',
      era: 'lod',
      stage: 'created',
      members: 3,
      capacity: 8,
      tags: [],
      acceptsJoin: true,
    });
  });

  it('applies every filter given (RLS-05)', async () => {
    const { useCases } = setup({
      rooms: [
        listing({ id: 'baal-hell' }),
        listing({ id: 'chaos-hell', activity: 'chaos' }),
        listing({ id: 'baal-normal', difficulty: 'normal' }),
        listing({ id: 'baal-hc', core: 'hardcore' }),
      ],
    });

    const answer = await useCases.listRooms(
      request({ filters: { activity: 'baal', difficulty: 'hell', core: 'softcore' } }),
    );

    expect(answer.ok && answer.value.rooms.map((row) => row.id)).toEqual(['baal-hell']);
  });

  it('lists no spotted room (RLS-09)', async () => {
    const { useCases } = setup({ rooms: [listing()] });

    const answer = await useCases.listRooms(request({ filters: { origin: 'spotted' } }));

    expect(answer.ok && answer.value.rooms).toEqual([]);
  });

  it('keeps only the rooms that accept a join now with freeSlot (RLS-06)', async () => {
    const { useCases } = setup({
      rooms: [
        listing({ id: 'leveling-active', stage: 'active' }),
        listing({ id: 'duel-active', activity: 'duel1v1', stage: 'active', members: 1, capacity: 2 }),
        listing({ id: 'duel-forming', activity: 'duel1v1', stage: 'awaiting_host', members: 1, capacity: 2 }),
      ],
    });

    const all = await useCases.listRooms(request());
    const free = await useCases.listRooms(request({ filters: { freeSlot: true } }));

    expect(all.ok && all.value.rooms.map((row) => [row.id, row.acceptsJoin])).toEqual([
      ['leveling-active', true],
      ['duel-active', false],
      ['duel-forming', true],
    ]);
    expect(free.ok && free.value.rooms.map((row) => row.id)).toEqual(['leveling-active', 'duel-forming']);
  });
});

describe('listRooms with a character (RLS-07, RLS-08)', () => {
  it('gives each row the fit of the character', async () => {
    const { useCases } = setup({
      rooms: [listing({ id: 'fits' }), listing({ id: 'no', ladder: 'non-ladder', era: 'rotw' })],
    });

    const answer = await useCases.listRooms(request({ characterId: 'sorc' }));

    expect(answer.ok && answer.value.rooms.map((row) => [row.id, row.fit])).toEqual([
      ['fits', { ok: true }],
      ['no', { ok: false, reasons: ['ladder-mismatch', 'era-mismatch'] }],
    ]);
  });

  it('keeps only the rooms the character fits with joinable', async () => {
    const { useCases } = setup({
      rooms: [listing({ id: 'fits' }), listing({ id: 'no', ladder: 'non-ladder' })],
    });

    const answer = await useCases.listRooms(request({ characterId: 'sorc', filters: { joinable: true } }));

    expect(answer.ok && answer.value.rooms.map((row) => row.id)).toEqual(['fits']);
  });

  it('refuses joinable with no character, before it reads anything', async () => {
    const { useCases, asked } = setup({ rooms: [listing()] });

    expect(await useCases.listRooms(request({ filters: { joinable: true } }))).toEqual({
      ok: false,
      error: 'character-required',
    });
    expect(asked).toEqual([]);
  });

  it('refuses a character that is not the player’s', async () => {
    const { useCases } = setup({ rooms: [listing()] });

    expect(await useCases.listRooms(request({ characterId: 'paladin' }))).toEqual({
      ok: false,
      error: 'character-not-found',
    });
  });

  it('agrees with the shared case table on every case', async () => {
    for (const fitCase of fixture.cases) {
      const row = fitCase.room;
      const rooms = [
        listing({
          activity: row.mode === 'pvp' ? 'duel1v1' : 'baal',
          difficulty: row.difficulty,
          ladder: row.ladder,
          core: row.core,
          era: row.era,
          members: 1,
          capacity: row.mode === 'pvp' ? 2 : 8,
        }),
      ];
      const asked = createRoomListUseCases({
        reader: { listLive: () => Promise.resolve(rooms) },
        regions: { regionOf: () => Promise.resolve('americas') },
        characters: { characterOf: () => Promise.resolve(fitCase.character) },
        floors: fixture.floors,
      });

      const answer = await asked.listRooms(request({ characterId: 'any' }));

      expect(answer.ok && answer.value.rooms[0]?.fit, fitCase.name).toEqual(
        fitCase.reasons.length === 0 ? { ok: true } : { ok: false, reasons: fitCase.reasons },
      );
    }
  });
});

describe('snapshot (RLS-11)', () => {
  it('is the whole list of the region, with no filter', async () => {
    const { useCases } = setup({ rooms: [listing({ id: 'a' }), listing({ id: 'b', region: 'europe' })] });

    expect((await useCases.snapshot('europe')).map((row) => row.id)).toEqual(['b']);
  });
});
