import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from './config.ts';
import { startLocal } from './local.ts';

const directory = mkdtempSync(join(tmpdir(), 'local-start-'));
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('startLocal', () => {
  it('does not start when the agent configuration file fails its schema (RCF-12)', async () => {
    const file = join(directory, 'agent-config.json');
    writeFileSync(file, '{"version":1,"cadence":{"lookIntervalMs":1}}');
    // The port 1 would refuse a connection: the rejection below is the file's, raised before any connection is tried.
    const config = loadConfig({ DATABASE_URL: 'postgres://user:pw@127.0.0.1:1/none' });
    await expect(startLocal(config, file)).rejects.toThrow(/agent configuration file is refused \(invalid\)/);
  });

  it('does not start when the agent configuration file is missing', async () => {
    const config = loadConfig({ DATABASE_URL: 'postgres://user:pw@127.0.0.1:1/none' });
    await expect(startLocal(config, join(directory, 'missing.json'))).rejects.toThrow();
  });

  it('does not start in acceptance mode without a test control secret, an empty one included', async () => {
    const database = 'postgres://user:pw@127.0.0.1:1/none';
    for (const secret of [undefined, '']) {
      const config = loadConfig({
        DATABASE_URL: database,
        D2RMM_ACCEPTANCE: 'true',
        ...(secret === undefined ? {} : { TEST_CONTROL_SECRET: secret }),
      });
      // Refused before the agent configuration is read and before any connection: the rejection below is the secret's.
      await expect(startLocal(config)).rejects.toThrow(/TEST_CONTROL_SECRET is required/);
    }
  });

  it('does not require a test control secret outside acceptance mode', async () => {
    const config = loadConfig({ DATABASE_URL: 'postgres://user:pw@127.0.0.1:1/none' });
    await expect(startLocal(config, join(directory, 'missing.json'))).rejects.not.toThrow(
      /TEST_CONTROL_SECRET/,
    );
  });
});
