import type { Kysely, Selectable } from 'kysely';
import { sql } from 'kysely';
import type { Clock, MatchMember, Transaction } from '../../../../shared-kernel/index.ts';
import { GameName } from '../../domain/game-name.ts';
import { LobbyRoom, type RoomMember } from '../../domain/lobby-room.ts';
import { knownTags } from '../../domain/room-tags.ts';
import type { LobbyRoomRepository, RoomRunRecord } from '../../application/ports.ts';
import { executorOf } from './executor.ts';
import type { LobbyDatabase } from './schema.ts';

type RoomRow = Selectable<LobbyDatabase['lobby.rooms']>;

/** The game name's number is its trailing digits (`mm{activity}{difficulty}-{n}`, ADR 017). */
function gameNumber(gameName: string): number {
  const match = /-(\d+)$/.exec(gameName);
  if (match === null) {
    throw new Error('a stored game name has no number');
  }
  return Number(match[1]);
}

/**
 * Kysely LobbyRoomRepository (rooms, members, runs). A room is written with its members and its current run; it is read
 * back through `LobbyRoom.restore`, so the aggregate's invariants are checked on every read.
 */
export class PostgresLobbyRoomRepository implements LobbyRoomRepository {
  readonly #db: Kysely<LobbyDatabase>;
  readonly #clock: Clock;

  constructor(db: Kysely<LobbyDatabase>, clock: Clock) {
    this.#db = db;
    this.#clock = clock;
  }

  async insert(tx: Transaction, room: LobbyRoom): Promise<void> {
    const executor = executorOf(tx);
    const now = this.#clock.now();
    await executor
      .insertInto('lobby.rooms')
      .values({
        id: room.id,
        match_id: room.matchId,
        mode: room.mode,
        activity: room.activity,
        difficulty: room.difficulty,
        host_account_id: room.hostAccountId,
        stage: room.stage,
        current_run: room.currentRun,
        created_at: room.createdAt,
        awaiting_since: room.awaitingSince,
        closed_at: null,
        region: room.listing?.region ?? null,
        ladder: room.listing?.ladder ?? null,
        era: room.listing?.era ?? null,
        capacity: room.listing?.capacity ?? null,
        next_game_number: room.nextGameName?.number ?? null,
        tags: [...room.tags],
        source: room.source,
      })
      .execute();
    await executor
      .insertInto('lobby.members')
      .values(room.members.map((member) => toMemberRow(room.id, member, room.currentRun)))
      .execute();
    await this.#insertRun(tx, room, now);
  }

  async save(tx: Transaction, room: LobbyRoom): Promise<void> {
    const executor = executorOf(tx);
    const now = this.#clock.now();
    const over = room.stage === 'closed' || room.stage === 'expired';
    await executor
      .updateTable('lobby.rooms')
      .set({
        stage: room.stage,
        current_run: room.currentRun,
        host_account_id: room.hostAccountId,
        awaiting_since: room.awaitingSince,
        next_game_number: room.nextGameName?.number ?? null,
        closed_at: over ? now : null,
      })
      .where('id', '=', room.id)
      .execute();
    // A member the room lists is written whole: a new one is inserted (a join, OPR-06), one who left and came back is
    // present again, and the others are unchanged but for their role and confirmations.
    for (const member of room.members) {
      const row = toMemberRow(room.id, member, room.currentRun);
      await executor
        .insertInto('lobby.members')
        .values(row)
        .onConflict((conflict) =>
          conflict.columns(['room_id', 'account_id']).doUpdateSet({
            character_id: row.character_id,
            role: row.role,
            join_order: row.join_order,
            confirmed_run: row.confirmed_run,
            elsewhere_run: row.elsewhere_run,
            left_at: null,
          }),
        )
        .execute();
    }
    // A stored member the room no longer lists has left it (FR-32); the last one to leave stays listed.
    await executor
      .updateTable('lobby.members')
      .set({ left_at: now })
      .where('room_id', '=', room.id)
      .where('left_at', 'is', null)
      .where(
        'account_id',
        'not in',
        room.members.map((member) => member.accountId),
      )
      .execute();
    await this.#insertRun(tx, room, now);
  }

  async findById(roomId: string): Promise<LobbyRoom | null> {
    return this.#load('id', roomId);
  }

  async findByMatchId(matchId: string): Promise<LobbyRoom | null> {
    return this.#load('match_id', matchId);
  }

  /** The room with the highest game name number among the rooms the account is a member of (AWS-25). */
  async findNewestByAccount(accountId: string): Promise<LobbyRoom | null> {
    const row = await this.#db
      .selectFrom('lobby.rooms as r')
      .innerJoin('lobby.members as m', 'm.room_id', 'r.id')
      .innerJoin('lobby.runs as u', (join) =>
        join.onRef('u.room_id', '=', 'r.id').onRef('u.number', '=', 'r.current_run'),
      )
      .select(['r.id'])
      .where('m.account_id', '=', accountId)
      .where('m.left_at', 'is', null)
      .orderBy(sql`cast(substring(u.game_name from '[0-9]+$') as int)`, 'desc')
      .executeTakeFirst();
    return row === undefined ? null : this.findById(row.id);
  }

  async openedAt(roomId: string): Promise<Date | undefined> {
    const row = await this.#db
      .selectFrom('lobby.rooms')
      .select('created_at')
      .where('id', '=', roomId)
      .executeTakeFirst();
    return row?.created_at;
  }

  async findOpen(): Promise<LobbyRoom[]> {
    const rows = await this.#db
      .selectFrom('lobby.rooms')
      .select('id')
      .where('stage', 'not in', ['closed', 'expired'])
      .execute();
    const loaded = await Promise.all(rows.map((row) => this.#load('id', row.id)));
    return loaded.filter((room): room is LobbyRoom => room !== null);
  }

  async runsOf(roomId: string): Promise<readonly RoomRunRecord[]> {
    const rows = await this.#db
      .selectFrom('lobby.runs')
      .select(['number', 'game_name', 'opened_at'])
      .where('room_id', '=', roomId)
      .orderBy('number', 'asc')
      .execute();
    return rows.map((row) => ({ run: row.number, gameName: row.game_name, openedAt: row.opened_at }));
  }

  async #insertRun(tx: Transaction, room: LobbyRoom, openedAt: Date): Promise<void> {
    await executorOf(tx)
      .insertInto('lobby.runs')
      .values({
        room_id: room.id,
        number: room.currentRun,
        game_name: room.gameName.value,
        opened_at: openedAt,
      })
      .onConflict((conflict) => conflict.columns(['room_id', 'number']).doNothing())
      .execute();
  }

  /**
   * Reads the room, its members and its current run in one repeatable-read transaction: a save that commits between
   * the statements (a host who leaves hands the role on) must not show a host row without its member, or the restore
   * refuses the room and the read answers 500.
   */
  async #load(column: 'id' | 'match_id', value: string): Promise<LobbyRoom | null> {
    return this.#db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        const row = await trx
          .selectFrom('lobby.rooms')
          .selectAll()
          .where(column, '=', value)
          .executeTakeFirst();
        return row === undefined ? null : this.#restore(trx, row);
      });
  }

  async #restore(db: Kysely<LobbyDatabase>, row: RoomRow): Promise<LobbyRoom> {
    const members = await db
      .selectFrom('lobby.members')
      .select(['account_id', 'character_id', 'role', 'join_order', 'confirmed_run', 'elsewhere_run'])
      .where('room_id', '=', row.id)
      .where('left_at', 'is', null)
      .execute();
    const run = await db
      .selectFrom('lobby.runs')
      .select('game_name')
      .where('room_id', '=', row.id)
      .where('number', '=', row.current_run)
      .executeTakeFirst();
    if (run === undefined) {
      throw new Error('a stored room has no run for its current run number');
    }
    const gameName = GameName.of(row.activity, row.difficulty, gameNumber(run.game_name));
    if (!gameName.ok) {
      throw new Error('a stored room has an unsupported difficulty');
    }
    const reservedName =
      row.next_game_number === null ? null : GameName.of(row.activity, row.difficulty, row.next_game_number);
    const reserved = reservedName?.ok === true ? reservedName.value : null;
    const restored = LobbyRoom.restore({
      id: row.id,
      matchId: row.match_id,
      mode: row.mode,
      activity: row.activity,
      difficulty: row.difficulty,
      hostAccountId: row.host_account_id,
      stage: row.stage,
      currentRun: row.current_run,
      gameName: gameName.value,
      awaitingSince: row.awaiting_since,
      createdAt: row.created_at,
      nextGameName: reserved,
      listing:
        row.region !== null && row.ladder !== null && row.era !== null && row.capacity !== null
          ? { region: row.region, ladder: row.ladder, era: row.era, capacity: row.capacity }
          : null,
      // A tag that left the set since it was stored is dropped on read (spec D-01).
      tags: knownTags(row.tags),
      source: row.source,
      members: members.map((member) => ({
        accountId: member.account_id,
        characterId: member.character_id,
        joinOrder: member.join_order,
        role: member.role,
        confirmed: member.confirmed_run === row.current_run,
        elsewhere: member.elsewhere_run === row.current_run,
      })),
    });
    if (!restored.ok) {
      throw new Error('a stored room breaks the aggregate invariants');
    }
    return restored.value;
  }
}

function toMemberRow(roomId: string, member: MatchMember | RoomMember, run: number) {
  return {
    room_id: roomId,
    account_id: member.accountId,
    character_id: member.characterId,
    role: member.role,
    join_order: member.joinOrder,
    confirmed_run: member.confirmed === true ? run : null,
    elsewhere_run: member.elsewhere === true ? run : null,
    left_at: null,
  };
}
