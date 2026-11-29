import { describe, expect, it } from 'vitest';
import { buildShaOf, loadConfig, tierOfEnvironment } from './config.ts';

const SECRET = 'user-secret-value';

describe('the telemetry tier of D2RMM_ENV (OBT-01)', () => {
  it('maps staging and local to the full tier and production to the production tier', () => {
    expect(loadConfig({ D2RMM_ENV: 'staging' }).telemetryTier).toBe('full');
    expect(loadConfig({ D2RMM_ENV: 'local' }).telemetryTier).toBe('full');
    expect(loadConfig({ D2RMM_ENV: 'production' }).telemetryTier).toBe('production');
  });

  it('gives an unset or empty D2RMM_ENV the production tier and keeps the local environment (OBT-18)', () => {
    expect(loadConfig({}).telemetryTier).toBe('production');
    expect(loadConfig({ D2RMM_ENV: '' }).telemetryTier).toBe('production');
    expect(loadConfig({}).environment).toBe('local');
    expect(loadConfig({ D2RMM_ENV: '' }).environment).toBe('local');
  });

  it('maps any other name to the production tier', () => {
    for (const name of ['preview', 'development', 'Staging', '', 'x']) {
      expect(tierOfEnvironment(name)).toBe('production');
    }
  });
});

describe('loadConfig telemetry settings (OBS-40, OBS-43)', () => {
  it('rejects an http endpoint off loopback and an endpoint with user info', () => {
    expect(() => loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector.example:4318' })).toThrow(
      'OTEL_EXPORTER_OTLP_ENDPOINT',
    );
    expect(() =>
      loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: `https://user:${SECRET}@collector.example` }),
    ).toThrow('OTEL_EXPORTER_OTLP_ENDPOINT');
  });

  it('never echoes the endpoint credentials in the refusal', () => {
    let message = '';
    try {
      loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: `https://user:${SECRET}@collector.example` });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).not.toBe('');
    expect(message).not.toContain(SECRET);
  });

  it('accepts an https endpoint and an http endpoint on loopback', () => {
    expect(
      loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp.example.com:4318' }).telemetry.endpoint,
    ).toBe('https://otlp.example.com:4318');
    expect(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318' }).telemetry.endpoint).toBe(
      'http://127.0.0.1:4318',
    );
    expect(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318' }).telemetry.endpoint).toBe(
      'http://localhost:4318',
    );
    expect(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://[::1]:4318' }).telemetry.endpoint).toBe(
      'http://[::1]:4318',
    );
  });

  it('leaves the endpoint undefined when it is unset or empty', () => {
    expect(loadConfig({}).telemetry.endpoint).toBeUndefined();
    expect(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: '' }).telemetry.endpoint).toBeUndefined();
  });

  it('refuses a sampler argument outside [0, 1]', () => {
    expect(() => loadConfig({ OTEL_TRACES_SAMPLER_ARG: '1.5' })).toThrow('OTEL_TRACES_SAMPLER_ARG');
    expect(() => loadConfig({ OTEL_TRACES_SAMPLER_ARG: 'often' })).toThrow('OTEL_TRACES_SAMPLER_ARG');
    expect(loadConfig({ OTEL_TRACES_SAMPLER_ARG: '0' }).telemetry.samplerArg).toBe('0');
  });

  it('defaults the sampler ratio and the metric interval', () => {
    const telemetry = loadConfig({}).telemetry;

    expect(telemetry.samplerArg).toBe('0.1');
    expect(telemetry.intervalMs).toBe(60_000);
    expect(telemetry.headers).toEqual({});
  });

  it('parses the OTLP headers into a map and refuses a malformed pair without echoing it', () => {
    const parsed = loadConfig({
      OTEL_EXPORTER_OTLP_HEADERS: 'authorization=Bearer%20abc,x-team=d2r',
    }).telemetry.headers;

    expect(parsed).toEqual({ authorization: 'Bearer abc', 'x-team': 'd2r' });
    expect(() => loadConfig({ OTEL_EXPORTER_OTLP_HEADERS: `=${SECRET}` })).toThrow(
      'OTEL_EXPORTER_OTLP_HEADERS',
    );
    try {
      loadConfig({ OTEL_EXPORTER_OTLP_HEADERS: `=${SECRET}` });
    } catch (error) {
      expect(String(error)).not.toContain(SECRET);
    }
  });
});

describe('loopback hosts for plain http (IDB-06, OBS-40)', () => {
  it('refuses a hostname that only starts with 127. for both URL settings', () => {
    for (const host of ['127.evil.example', '127.0.0.1.nip.io']) {
      expect(() => loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: `http://${host}:4318` })).toThrow(
        'OTEL_EXPORTER_OTLP_ENDPOINT',
      );
      expect(() =>
        loadConfig({
          BNET_CLIENT_ID: 'public-client-id',
          BNET_CLIENT_SECRET: 'bnet-client-secret-value',
          BNET_OAUTH_BASE_URL: `http://${host}:9000`,
        }),
      ).toThrow('BNET_OAUTH_BASE_URL');
    }
  });

  it('accepts a full IPv4 address in 127.0.0.0/8 for both URL settings', () => {
    for (const host of ['127.0.0.1', '127.1.2.3']) {
      expect(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: `http://${host}:4318` }).telemetry.endpoint).toBe(
        `http://${host}:4318`,
      );
      expect(
        loadConfig({
          BNET_CLIENT_ID: 'public-client-id',
          BNET_CLIENT_SECRET: 'bnet-client-secret-value',
          BNET_OAUTH_BASE_URL: `http://${host}:9000`,
        }).bnet?.baseUrl,
      ).toBe(`http://${host}:9000`);
    }
  });

  it('refuses an IPv4 address with a part above 255', () => {
    expect(() => loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.256:4318' })).toThrow(
      'OTEL_EXPORTER_OTLP_ENDPOINT',
    );
  });
});

describe('loadConfig Battle.net settings (IDB-06, IDB-11)', () => {
  const CLIENT_SECRET = 'bnet-client-secret-value';
  const credentials = { BNET_CLIENT_ID: 'public-client-id', BNET_CLIENT_SECRET: CLIENT_SECRET };

  it('is undefined unless both the client id and the client secret are set', () => {
    expect(loadConfig({}).bnet).toBeUndefined();
    expect(loadConfig({ BNET_CLIENT_ID: 'public-client-id' }).bnet).toBeUndefined();
    expect(loadConfig({ BNET_CLIENT_SECRET: CLIENT_SECRET }).bnet).toBeUndefined();
    expect(loadConfig({ BNET_CLIENT_ID: '', BNET_CLIENT_SECRET: CLIENT_SECRET }).bnet).toBeUndefined();
    expect(loadConfig({ BNET_CLIENT_ID: 'public-client-id', BNET_CLIENT_SECRET: '' }).bnet).toBeUndefined();
  });

  it('reads the client id and secret when both are set, with the default base URL', () => {
    expect(loadConfig(credentials).bnet).toEqual({
      clientId: 'public-client-id',
      clientSecret: CLIENT_SECRET,
      baseUrl: 'https://oauth.battle.net',
    });
  });

  it('defaults the base URL to the Battle.net OAuth host when it is unset or empty', () => {
    expect(loadConfig({ ...credentials, BNET_OAUTH_BASE_URL: '' }).bnet?.baseUrl).toBe(
      'https://oauth.battle.net',
    );
  });

  it('accepts an https base URL and an http base URL on loopback, for the fake provider', () => {
    expect(
      loadConfig({ ...credentials, BNET_OAUTH_BASE_URL: 'https://oauth.example.test' }).bnet?.baseUrl,
    ).toBe('https://oauth.example.test');
    expect(loadConfig({ ...credentials, BNET_OAUTH_BASE_URL: 'http://127.0.0.1:9000' }).bnet?.baseUrl).toBe(
      'http://127.0.0.1:9000',
    );
    expect(loadConfig({ ...credentials, BNET_OAUTH_BASE_URL: 'http://localhost:9000' }).bnet?.baseUrl).toBe(
      'http://localhost:9000',
    );
  });

  it('refuses an http base URL off loopback, and one with user info, without echoing it', () => {
    expect(() => loadConfig({ ...credentials, BNET_OAUTH_BASE_URL: 'http://oauth.example.test' })).toThrow(
      'BNET_OAUTH_BASE_URL',
    );
    let message = '';
    try {
      loadConfig({ ...credentials, BNET_OAUTH_BASE_URL: `https://user:${CLIENT_SECRET}@oauth.example.test` });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('BNET_OAUTH_BASE_URL');
    expect(message).not.toContain(CLIENT_SECRET);
  });

  it('refuses a malformed base URL even when the credentials are not set', () => {
    expect(() => loadConfig({ BNET_OAUTH_BASE_URL: 'not a url' })).toThrow('BNET_OAUTH_BASE_URL');
  });
});

describe('loadConfig room drop tolerance (LBR-08)', () => {
  it('defaults to 60 seconds', () => {
    expect(loadConfig({}).roomDropToleranceSeconds).toBe(60);
  });

  it('reads ROOM_DROP_TOLERANCE_SECONDS and refuses zero and text', () => {
    expect(loadConfig({ ROOM_DROP_TOLERANCE_SECONDS: '90' }).roomDropToleranceSeconds).toBe(90);
    expect(() => loadConfig({ ROOM_DROP_TOLERANCE_SECONDS: '0' })).toThrow('ROOM_DROP_TOLERANCE_SECONDS');
    expect(() => loadConfig({ ROOM_DROP_TOLERANCE_SECONDS: 'soon' })).toThrow('ROOM_DROP_TOLERANCE_SECONDS');
  });
});

describe('build SHA (DLP-04)', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567';

  it('prefers D2RMM_BUILD_SHA over RENDER_GIT_COMMIT', () => {
    expect(buildShaOf({ D2RMM_BUILD_SHA: SHA, RENDER_GIT_COMMIT: 'fedcba9876543210' })).toBe(SHA);
  });

  it('falls back to RENDER_GIT_COMMIT when D2RMM_BUILD_SHA is unset, empty or not a SHA', () => {
    expect(buildShaOf({ RENDER_GIT_COMMIT: SHA })).toBe(SHA);
    expect(buildShaOf({ D2RMM_BUILD_SHA: '', RENDER_GIT_COMMIT: SHA })).toBe(SHA);
    expect(buildShaOf({ D2RMM_BUILD_SHA: 'not a sha', RENDER_GIT_COMMIT: SHA })).toBe(SHA);
  });

  it('trims and lowercases', () => {
    expect(buildShaOf({ D2RMM_BUILD_SHA: ` ${SHA.toUpperCase()}\n` })).toBe(SHA);
  });

  it('answers unknown when neither variable holds a SHA', () => {
    expect(buildShaOf({})).toBe('unknown');
    expect(buildShaOf({ D2RMM_BUILD_SHA: 'abc' })).toBe('unknown');
  });

  it('loadConfig carries it', () => {
    expect(loadConfig({ RENDER_GIT_COMMIT: SHA }).buildSha).toBe(SHA);
  });
});

describe('loadConfig preview sign-in (PSI-06, PSI-07)', () => {
  const DOMAIN = 'd2rmatchmaking.pages.dev';

  it('is off when the domain is unset or empty', () => {
    expect(loadConfig({}).previewSignIn).toBeUndefined();
    expect(loadConfig({ PREVIEW_SIGN_IN_DOMAIN: '' }).previewSignIn).toBeUndefined();
    expect(loadConfig({ D2RMM_ENV: 'staging' }).previewSignIn).toBeUndefined();
  });

  it('accepts the exact domain of the project and a longer one', () => {
    for (const domain of ['d2rmatchmaking.pages.dev', 'a.b.example.test']) {
      expect(loadConfig({ D2RMM_ENV: 'staging', PREVIEW_SIGN_IN_DOMAIN: domain }).previewSignIn?.domain).toBe(
        domain,
      );
    }
  });

  it('is on with a domain and a 30 second code by default, on staging and locally', () => {
    for (const D2RMM_ENV of ['staging', 'local']) {
      expect(loadConfig({ D2RMM_ENV, PREVIEW_SIGN_IN_DOMAIN: DOMAIN }).previewSignIn).toEqual({
        domain: DOMAIN,
        codeTtlSeconds: 30,
      });
    }
    expect(loadConfig({ PREVIEW_SIGN_IN_DOMAIN: DOMAIN }).previewSignIn?.domain).toBe(DOMAIN);
  });

  it('refuses to start in production with the domain set, and stays off there without it', () => {
    expect(() => loadConfig({ D2RMM_ENV: 'production', PREVIEW_SIGN_IN_DOMAIN: DOMAIN })).toThrow(
      'PREVIEW_SIGN_IN_DOMAIN must not be set',
    );
    expect(loadConfig({ D2RMM_ENV: 'production' }).previewSignIn).toBeUndefined();
    expect(loadConfig({ D2RMM_ENV: 'production', PREVIEW_SIGN_IN_DOMAIN: '' }).previewSignIn).toBeUndefined();
  });

  it.each([
    'https://d2rmatchmaking.pages.dev',
    'D2RMatchmaking.pages.dev',
    'pages',
    '.pages.dev',
    'a b.dev',
    'a.dev/x',
    'a.dev:80',
    'pages.dev',
    'com',
    'a.dev',
  ])('refuses the domain %s', (domain) => {
    expect(() => loadConfig({ D2RMM_ENV: 'staging', PREVIEW_SIGN_IN_DOMAIN: domain })).toThrow(
      'PREVIEW_SIGN_IN_DOMAIN',
    );
  });

  it.each([
    ['5', 5],
    ['60', 60],
    ['45', 45],
  ])('accepts a code lifetime of %s seconds', (raw, expected) => {
    const settings = loadConfig({
      D2RMM_ENV: 'staging',
      PREVIEW_SIGN_IN_DOMAIN: DOMAIN,
      PREVIEW_SIGN_IN_CODE_TTL_SECONDS: raw,
    }).previewSignIn;
    expect(settings?.codeTtlSeconds).toBe(expected);
  });

  it.each(['4', '61', '0', '-1', '1.5', 'abc', '3600'])('refuses a code lifetime of %s', (raw) => {
    expect(() =>
      loadConfig({
        D2RMM_ENV: 'staging',
        PREVIEW_SIGN_IN_DOMAIN: DOMAIN,
        PREVIEW_SIGN_IN_CODE_TTL_SECONDS: raw,
      }),
    ).toThrow('PREVIEW_SIGN_IN_CODE_TTL_SECONDS');
  });

  it('ignores the lifetime while the mode is off', () => {
    expect(loadConfig({ PREVIEW_SIGN_IN_CODE_TTL_SECONDS: 'abc' }).previewSignIn).toBeUndefined();
  });
});
