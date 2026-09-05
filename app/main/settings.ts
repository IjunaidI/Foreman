/** Machine-local preferences. Never tickets: those live in the project's `.foreman/`. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export interface Settings {
  /** On unless a person turned it off. A11: the default is unattended. */
  autopilot: boolean;
  lastProject?: string;
  /** Projects whose fresh PASS ships itself (Plan 9). Off unless a person turned it on for that project. */
  autoShip: string[];
}

const DEFAULTS: Settings = { autopilot: true, autoShip: [] };

export function readSettings(file: string): Settings {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Settings>;
    return {
      autopilot: raw.autopilot !== false,
      autoShip: Array.isArray(raw.autoShip) ? raw.autoShip.filter((p): p is string => typeof p === 'string') : [],
      ...(typeof raw.lastProject === 'string' ? { lastProject: raw.lastProject } : {}),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function writeSettings(file: string, s: Settings): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(s, null, 2) + '\n');
}
