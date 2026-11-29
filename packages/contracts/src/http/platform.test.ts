import { describe, expect, it } from 'vitest';
import {
  ConfigResponse,
  ErrorResponse,
  MatchFormedRequest,
  BnetLoginQuery,
  MeResponse,
  PreviewSignInExchangeRequest,
  SetRegionRequest,
  TestLoginRequest,
} from './platform.ts';

describe('TestLoginRequest', () => {
  it('accepts a player name', () => {
    expect(TestLoginRequest.parse({ name: 'PlayerOne' })).toStrictEqual({ name: 'PlayerOne' });
  });

  it('rejects a name longer than 64 characters', () => {
    expect(TestLoginRequest.safeParse({ name: 'x'.repeat(65) }).success).toBe(false);
  });
});

describe('MeResponse', () => {
  it('accepts the signed-in account', () => {
    const me = { accountId: 'acc-1', displayName: 'PlayerOne', region: 'americas' };
    expect(MeResponse.parse(me)).toStrictEqual(me);
  });
});

describe('ConfigResponse', () => {
  it('accepts the feature flags, the minimum agent version and the Battle.net sign-in flag', () => {
    const config = {
      stagingEndpoints: true,
      minAgentVersion: '0.0.1',
      bnetSignIn: true,
      telemetryTier: 'full',
    };
    expect(ConfigResponse.parse(config)).toStrictEqual(config);
  });

  it('accepts the two telemetry tiers and rejects any other value or none (OBT-01)', () => {
    const base = { stagingEndpoints: false, minAgentVersion: '1.0.0', bnetSignIn: false };
    expect(ConfigResponse.safeParse({ ...base, telemetryTier: 'production' }).success).toBe(true);
    expect(ConfigResponse.safeParse({ ...base, telemetryTier: 'staging' }).success).toBe(false);
    expect(ConfigResponse.safeParse(base).success).toBe(false);
  });

  it('rejects a minimum agent version that is not semantic', () => {
    expect(
      ConfigResponse.safeParse({
        stagingEndpoints: false,
        minAgentVersion: '1.0',
        bnetSignIn: false,
        telemetryTier: 'production',
      }).success,
    ).toBe(false);
  });

  it('rejects a config that does not say whether Battle.net sign-in is offered', () => {
    expect(
      ConfigResponse.safeParse({
        stagingEndpoints: false,
        minAgentVersion: '1.0.0',
        telemetryTier: 'production',
      }).success,
    ).toBe(false);
  });
});

describe('ErrorResponse', () => {
  it('accepts an invalid-request error that lists field paths only', () => {
    const body = { error: 'invalid-request', fields: ['code'] };
    expect(ErrorResponse.parse(body)).toStrictEqual(body);
  });
});

describe('MatchFormedRequest', () => {
  it('accepts the empty JSON object', () => {
    expect(MatchFormedRequest.parse({})).toStrictEqual({});
  });
});

describe('SetRegionRequest (PRF-11)', () => {
  it.each(['americas', 'europe', 'asia'])('accepts %s', (region) => {
    expect(SetRegionRequest.parse({ region })).toStrictEqual({ region });
  });

  it.each([
    {},
    { region: 'mars' },
    { region: 'Europe' },
    { region: '' },
    { region: null },
    { region: 'europe', extra: 1 },
  ])('rejects %j', (body) => {
    expect(SetRegionRequest.safeParse(body).success).toBe(false);
  });
});

describe('PreviewSignInExchangeRequest', () => {
  it('takes one code of 1 to 128 characters and nothing else', () => {
    expect(PreviewSignInExchangeRequest.safeParse({ code: 'abc' }).success).toBe(true);
    expect(PreviewSignInExchangeRequest.safeParse({ code: 'a'.repeat(128) }).success).toBe(true);
    expect(PreviewSignInExchangeRequest.safeParse({ code: '' }).success).toBe(false);
    expect(PreviewSignInExchangeRequest.safeParse({ code: 'a'.repeat(129) }).success).toBe(false);
    expect(PreviewSignInExchangeRequest.safeParse({ code: 'abc', extra: 1 }).success).toBe(false);
    expect(PreviewSignInExchangeRequest.safeParse({}).success).toBe(false);
  });
});

describe('BnetLoginQuery', () => {
  it('has an optional bounded return address', () => {
    expect(BnetLoginQuery.safeParse({}).success).toBe(true);
    expect(BnetLoginQuery.safeParse({ return: 'https://a.example' }).success).toBe(true);
    expect(BnetLoginQuery.safeParse({ return: 'a'.repeat(257) }).success).toBe(false);
    expect(BnetLoginQuery.safeParse({ return: ['a', 'b'] }).success).toBe(false);
  });
});
