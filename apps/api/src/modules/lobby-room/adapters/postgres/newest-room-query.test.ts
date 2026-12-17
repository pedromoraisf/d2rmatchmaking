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

  it('reads the current memberships of the account and orders by the game name number of the current run', () => {
    expect(compiled.sql).toContain('"m"."account_id" = $1');
    expect(compiled.sql).toContain('"m"."left_at" is null');
    expect(compiled.sql).toContain(
      'inner join "lobby"."runs" as "u" on "u"."room_id" = "r"."id" and "u"."number" = "r"."current_run"',
    );
    expect(compiled.sql).toContain("order by cast(substring(u.game_name from '[0-9]+$') as int) desc");
    expect(compiled.sql).not.toContain('created_at');
  });
});
