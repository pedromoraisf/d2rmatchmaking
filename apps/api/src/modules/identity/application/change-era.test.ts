import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../../../shared-kernel/clock.ts';
import type { CharacterUse } from './character-ports.ts';
import { createChangeEra } from './change-era.ts';
import { createCharacterUseCases } from './character-use-cases.ts';
import { InMemoryCharacterRepository } from './testing/in-memory-character-repository.ts';
import { InMemoryUnitOfWork } from './testing/in-memory-unit-of-work.ts';
import { RecordingOutbox } from './testing/recording-outbox.ts';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  );
});

beforeEach(() => {
  exporter.reset();
});

const sorc = {
  name: 'Sorc',
  class: 'sorceress',
  level: 85,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
};

/** A fake use: the characters named in `busy` as `account/character` are in use. */
class FakeCharacterUse implements CharacterUse {
  readonly busy = new Set<string>();
  async inUse(accountId: string, characterId: string): Promise<boolean> {
    return this.busy.has(`${accountId}/${characterId}`);
  }
}

async function setup(declared: { ladder: string; era: string } | null = { ladder: 'ladder', era: 'lod' }) {
  const characters = new InMemoryCharacterRepository();
  const use = new FakeCharacterUse();
  const useCases = createCharacterUseCases({
    characters,
    uow: new InMemoryUnitOfWork(),
    outbox: new RecordingOutbox(),
    clock: new FakeClock(new Date('2026-12-01T12:00:00.000Z')),
  });
  await useCases.recordCharacters({ accountId: 'alice', characters: [sorc] });
  const [stored] = await characters.listByAccount('alice');
  const characterId = stored?.id ?? '';
  if (declared !== null) {
    await useCases.declareCharacter({ accountId: 'alice', characterId, ...declared });
  }
  const changeEra = createChangeEra({ characters, characterUse: use });
  return { characters, use, changeEra, characterId };
}

describe('changeEra (ERC-01 … ERC-06)', () => {
  it('stores the new era and keeps the ladder (ERC-01)', async () => {
    const { characters, changeEra, characterId } = await setup({ ladder: 'non-ladder', era: 'classic' });

    const result = await changeEra({ accountId: 'alice', characterId, era: 'rotw' });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await characters.listByAccount('alice')).toMatchObject([{ ladder: 'non-ladder', era: 'rotw' }]);
  });

  it('refuses a character that has no declaration yet (ERC-03)', async () => {
    const { characters, changeEra, characterId } = await setup(null);

    expect(await changeEra({ accountId: 'alice', characterId, era: 'lod' })).toEqual({
      ok: false,
      error: 'not-declared',
    });
    expect(await characters.listByAccount('alice')).toMatchObject([{ ladder: null, era: null }]);
  });

  it('refuses a character in use and changes nothing (ERC-04)', async () => {
    const { characters, use, changeEra, characterId } = await setup();
    use.busy.add(`alice/${characterId}`);

    expect(await changeEra({ accountId: 'alice', characterId, era: 'rotw' })).toEqual({
      ok: false,
      error: 'character-in-use',
    });
    expect(await characters.listByAccount('alice')).toMatchObject([{ ladder: 'ladder', era: 'lod' }]);
  });

  it('changes the era once the character is no longer in use (ERC-04)', async () => {
    const { characters, use, changeEra, characterId } = await setup();
    use.busy.add(`alice/${characterId}`);
    await changeEra({ accountId: 'alice', characterId, era: 'rotw' });
    use.busy.clear();

    expect(await changeEra({ accountId: 'alice', characterId, era: 'rotw' })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await characters.listByAccount('alice')).toMatchObject([{ era: 'rotw' }]);
  });

  it('answers ok and changes nothing for the era already declared, even while in use (ERC-05)', async () => {
    const { characters, use, changeEra, characterId } = await setup();
    use.busy.add(`alice/${characterId}`);

    expect(await changeEra({ accountId: 'alice', characterId, era: 'lod' })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await characters.listByAccount('alice')).toMatchObject([{ ladder: 'ladder', era: 'lod' }]);
  });

  it('answers not-found for another account and for an unknown id (ERC-06)', async () => {
    const { characters, changeEra, characterId } = await setup();

    expect(await changeEra({ accountId: 'bob', characterId, era: 'classic' })).toEqual({
      ok: false,
      error: 'not-found',
    });
    expect(await changeEra({ accountId: 'alice', characterId: 'missing', era: 'classic' })).toEqual({
      ok: false,
      error: 'not-found',
    });
    expect(await characters.listByAccount('alice')).toMatchObject([{ era: 'lod' }]);
  });

  it('refuses an era outside the three (ERC-06)', async () => {
    const { characters, changeEra, characterId } = await setup();

    expect(await changeEra({ accountId: 'alice', characterId, era: 'lod2' })).toEqual({
      ok: false,
      error: 'invalid-era',
    });
    expect(await characters.listByAccount('alice')).toMatchObject([{ era: 'lod' }]);
  });

  it('records the span with the era and the outcome, and no name or id (ERC-10)', async () => {
    const { changeEra, characterId } = await setup();
    exporter.reset();

    await changeEra({ accountId: 'alice', characterId, era: 'rotw' });

    const span = exporter.getFinishedSpans().find((finished) => finished.name === 'identity.change-era');
    expect(span?.attributes).toEqual({ era: 'rotw', outcome: 'ok' });
    expect(JSON.stringify(span?.attributes ?? {})).not.toContain('Sorc');
    expect(JSON.stringify(span?.attributes ?? {})).not.toContain(characterId);
  });

  it('records a refusal as the outcome and never an invalid era value', async () => {
    const { changeEra, characterId } = await setup();
    exporter.reset();

    await changeEra({ accountId: 'alice', characterId, era: 'not-an-era' });

    const span = exporter.getFinishedSpans().find((finished) => finished.name === 'identity.change-era');
    expect(span?.attributes).toEqual({ outcome: 'invalid-era' });
  });
});
