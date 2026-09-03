// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readSettings, writeSettings } from './settings';

async function inTmp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'foreman-settings-'));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

describe('settings', () => {
  it('defaults the autopilot on when there is no file', async () => {
    await inTmp(async (dir) => {
      expect(readSettings(path.join(dir, 'settings.json'))).toEqual({ autopilot: true });
    });
  });

  it('defaults when the file is corrupt', async () => {
    await inTmp(async (dir) => {
      const f = path.join(dir, 'settings.json');
      await writeFile(f, '{not json');
      expect(readSettings(f)).toEqual({ autopilot: true });
    });
  });

  it('round-trips, creating the directory', async () => {
    await inTmp(async (dir) => {
      const f = path.join(dir, 'nested', 'settings.json');
      writeSettings(f, { autopilot: false, lastProject: '/p' });
      expect(readSettings(f)).toEqual({ autopilot: false, lastProject: '/p' });
    });
  });
});
