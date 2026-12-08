import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { describe, expect, it } from 'vitest';
import { newestRoomIdQuery } from './newest-room-query.ts';
import type { LobbyDatabase } from './schema.ts';

const db = new Kysely<LobbyDatabase>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (kysely) => new PostgresIntrospector(kysely),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});

describe('the newest room of an account (ERL-05)', () => {
  const compiled = newestRoomIdQuery(db, 'acc-1').compile();

  it('fetches one row, the limit being a bound value', () => {
    expect(compiled.sql).toMatch(/ limit \$\d+$/);
    expect(compiled.parameters).toEqual(['acc-1', 1]);
  });

  it('reads the current memberships of the account and orders by a stored column of the room', () => {
    expect(compiled.sql).toContain('"m"."account_id" = $1');
    expect(compiled.sql).toContain('"m"."left_at" is null');
    expect(compiled.sql).toContain('order by "r"."created_at" desc, "r"."id" desc');
    expect(compiled.sql).not.toContain('substring');
    expect(compiled.sql).not.toContain('lobby"."runs');
  });
});
