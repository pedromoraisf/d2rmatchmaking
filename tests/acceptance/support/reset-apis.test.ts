import { describe, expect, it } from 'vitest';
import { resetApis, type ControlAnswer } from './reset-apis.ts';

const answer = (status: number, body = ''): ControlAnswer => ({ status, text: () => Promise.resolve(body) });

/** A stack of APIs on one database: records every control call and answers `statusOf(call)` (204 when it says nothing). */
function stack(statusOf: (call: string) => number | undefined = () => undefined) {
  const calls: string[] = [];
  const post = (url: string): Promise<ControlAnswer> => {
    const call = url.replace('http://', '');
    calls.push(call);
    return Promise.resolve(answer(statusOf(call) ?? 204, statusOf(call) === 503 ? '{"pgCode":"40P01"}' : ''));
  };
  return { calls, post };
}

describe('resetApis: every API of the stack is quiet before any of them truncates (40P01)', () => {
  it('quiesces every API, then resets every API, then resumes every API', async () => {
    const { calls, post } = stack();
    await resetApis(['a', 'b', 'c'], post);
    expect(calls).toEqual([
      'a/__test/quiesce',
      'b/__test/quiesce',
      'c/__test/quiesce',
      'a/__test/reset',
      'b/__test/reset',
      'c/__test/reset',
      'a/__test/resume',
      'b/__test/resume',
      'c/__test/resume',
    ]);
  });

  it('resumes every API that was quiesced when a reset fails, and throws the reset failure with its detail', async () => {
    const { calls, post } = stack((call) => (call === 'b/__test/reset' ? 503 : undefined));
    await expect(resetApis(['a', 'b'], post)).rejects.toThrow('reset of b answered 503 {"pgCode":"40P01"}');
    expect(calls).toEqual([
      'a/__test/quiesce',
      'b/__test/quiesce',
      'a/__test/reset',
      'b/__test/reset',
      'a/__test/resume',
      'b/__test/resume',
    ]);
  });

  it('stops at the API that cannot quiesce, resumes the ones already quiet, and resets nothing', async () => {
    const { calls, post } = stack((call) => (call === 'b/__test/quiesce' ? 503 : undefined));
    await expect(resetApis(['a', 'b', 'c'], post)).rejects.toThrow('quiesce of b answered 503');
    expect(calls).toEqual(['a/__test/quiesce', 'b/__test/quiesce', 'a/__test/resume']);
  });

  it('reports a refused resume when nothing else failed, and the first failure when several did', async () => {
    const resume = stack((call) => (call === 'a/__test/resume' ? 403 : undefined));
    await expect(resetApis(['a', 'b'], resume.post)).rejects.toThrow('resume of a answered 403');
    // Both still ran: one refusal does not leave the other API paused.
    expect(resume.calls.slice(-2)).toEqual(['a/__test/resume', 'b/__test/resume']);

    const both = stack((call) => (call === 'a/__test/reset' || call === 'b/__test/resume' ? 503 : undefined));
    await expect(resetApis(['a', 'b'], both.post)).rejects.toThrow('reset of a answered 503');
  });

  it('does nothing for a stack with no API', async () => {
    const { calls, post } = stack();
    await resetApis([], post);
    expect(calls).toEqual([]);
  });
});
