import { describe, expect, it } from 'vitest';
import { knownTags, MAX_ROOM_TAGS, parseTags, ROOM_TAGS } from './room-tags.ts';

describe('parseTags (OPR-02)', () => {
  it('accepts no tag', () => {
    expect(parseTags([])).toEqual({ ok: true, value: [] });
  });

  it('accepts each predefined tag alone', () => {
    for (const tag of ROOM_TAGS) {
      expect(parseTags([tag])).toEqual({ ok: true, value: [tag] });
    }
  });

  it('keeps the order given', () => {
    expect(parseTags(['chill', 'teleporter'])).toEqual({ ok: true, value: ['chill', 'teleporter'] });
  });

  it('accepts exactly three tags and refuses four', () => {
    expect(MAX_ROOM_TAGS).toBe(3);
    expect(parseTags(['teleporter', 'chill', 'fast-runs']).ok).toBe(true);
    expect(parseTags(['teleporter', 'chill', 'fast-runs', 'no-leechers'])).toEqual({
      ok: false,
      error: 'invalid-tags',
    });
  });

  it('refuses a repeat', () => {
    expect(parseTags(['teleporter', 'teleporter'])).toEqual({ ok: false, error: 'invalid-tags' });
  });

  it.each(['meet me at the waypoint', 'Teleporter', '', 'constructor', '__proto__'])(
    'refuses free text %j',
    (text) => {
      expect(parseTags([text])).toEqual({ ok: false, error: 'invalid-tags' });
    },
  );

  it('names exactly the six agreed tags', () => {
    expect([...ROOM_TAGS]).toEqual([
      'teleporter',
      'leechers-welcome',
      'no-leechers',
      'beginners-welcome',
      'fast-runs',
      'chill',
    ]);
  });
});

describe('knownTags (D-01)', () => {
  it('keeps the tags in the set, in order, and drops the others', () => {
    expect(knownTags(['chill', 'old-tag', 'teleporter'])).toEqual(['chill', 'teleporter']);
    expect(knownTags([])).toEqual([]);
    expect(knownTags(['constructor'])).toEqual([]);
  });
});
