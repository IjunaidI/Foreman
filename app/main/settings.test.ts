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
      expect(readSettings(path.join(dir, 'settings.json'))).toEqual({ autopilot: true, autoShip: [] });
    });
  });

  it('defaults when the file is corrupt', async () => {
    await inTmp(async (dir) => {
      const f = path.join(dir, 'settings.json');
      await writeFile(f, '{not json');
      expect(readSettings(f)).toEqual({ autopilot: true, autoShip: [] });
    });
  });

  it('round-trips, creating the directory', async () => {
    await inTmp(async (dir) => {
      const f = path.join(dir, 'nested', 'settings.json');
      writeSettings(f, { autopilot: false, lastProject: '/p', autoShip: [] });
      expect(readSettings(f)).toEqual({ autopilot: false, lastProject: '/p', autoShip: [] });
    });
  });
});

describe('settings and auto-ship (Plan 9)', () => {
  it('keeps the projects a person turned auto-ship on for, and drops anything that is not a path', async () => {
    await inTmp(async (dir) => {
      const f = path.join(dir, 'settings.json');
      writeSettings(f, { autopilot: true, autoShip: ['/Users/x/app'] });
      expect(readSettings(f).autoShip).toEqual(['/Users/x/app']);
      await writeFile(f, JSON.stringify({ autopilot: true, autoShip: ['/a', 7, null] }));
      expect(readSettings(f).autoShip).toEqual(['/a']);
      await writeFile(f, JSON.stringify({ autopilot: true, autoShip: 'nope' }));
      expect(readSettings(f).autoShip).toEqual([]);
    });
  });
});

