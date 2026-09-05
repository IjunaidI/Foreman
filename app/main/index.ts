/**
 * Foreman — Electron main. Wiring only: every decision lives in a module that
 * takes its dependencies as arguments and is tested without Electron.
 *
 * The first two statements run before anything else can observe the
 * environment. A key here overrides the subscription and bills per token;
 * the runner strips it again from every env it spawns with.
 */
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;

import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { appendFileSync, mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { CALL_CHANNEL, CHANGED_CHANNEL, type ChangedEvent, type StartRunArgs } from '../shared/ipc';
import { createTools } from './tools';
import { headOf } from './store/worktree';
import { handleCall, isMutating, type Extra } from './ipc';
import { resolveProject } from './project';
import { readSettings, writeSettings } from './settings';
import { createRuns } from './runs';
import { createSendMessage } from './chat';
import { createAutopilot } from './autopilot';
import { createShips } from './ship';
import { Feed } from './session/feed';
import { createRoleServer } from './session/server';
import { run, diagnosticHooks, type RunnerDeps } from './session/runner';
import { buildSpawnEnv, loginShellEnv, nativeBinaryPath, pluginDir } from './session/env';

if (!app.requestSingleInstanceLock()) app.quit();
if (!app.isPackaged) app.commandLine.appendSwitch('remote-debugging-port', '9222');

/** Main's log goes to the console and to a file under userData, so a run's record survives the dev server's pipe. */
let logFile: string | null = null;
const log = (line: string) => {
  const stamped = `${new Date().toISOString()} ${line}`;
  console.log(`[foreman] ${stamped}`);
  if (logFile) {
    try { appendFileSync(logFile, `${stamped}\n`); } catch { /* the console line still stands */ }
  }
};

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    title: 'Foreman',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
  return win;
}

function notify(e: ChangedEvent): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(CHANGED_CHANNEL, e);
}

async function main(): Promise<void> {
  mkdirSync(app.getPath('userData'), { recursive: true });
  logFile = path.join(app.getPath('userData'), 'foreman.log');
  log(`log ${logFile}`);
  const settingsFile = path.join(app.getPath('userData'), 'settings.json');
  const project = await resolveProject({
    argv: process.argv,
    env: process.env,
    remembered: readSettings(settingsFile).lastProject,
    isDir: async (p) => (await stat(p).catch(() => null))?.isDirectory() ?? false,
    pick: async () => {
      const r = await dialog.showOpenDialog({
        title: 'Choose the project Foreman works on',
        properties: ['openDirectory', 'createDirectory'],
      });
      return r.filePaths[0] ?? null;
    },
  });
  if (!project) {
    app.quit();
    return;
  }
  writeSettings(settingsFile, { ...readSettings(settingsFile), lastProject: project });
  log(`project ${project}`);

  const feed = new Feed();
  const tools = createTools(project, { readRunLog: (id) => feed.read(id) });

  // Sourced once at startup; a GUI app's own PATH has no git or npm.
  const shellEnv = loginShellEnv();
  const runnerDeps: RunnerDeps = {
    query,
    server: (role) => createRoleServer(role, tools),
    env: async (role, worktree) => buildSpawnEnv(process.env, await shellEnv, role, worktree),
    binary: nativeBinaryPath({
      packaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      platform: process.platform,
      arch: process.arch,
      resolve: createRequire(import.meta.url).resolve,
    }),
    pluginDir: pluginDir({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }),
    onEvent: (id, ev) => feed.push(id, ev),
    onInit: (id, m) => log(
      `[run ${id}] init model=${m.model} auth=${m.apiKeySource} mcp=${m.mcp_servers.map((x) => `${x.name}:${x.status}`).join(',')} plugins=${m.plugins.map((p) => p.name).join(',')}`
    ),
    log,
    ...(process.env.FOREMAN_DIAG_HOOKS === '1' ? { hooks: diagnosticHooks(log) } : {}),
  };
  log(`binary ${runnerDeps.binary}`);
  log(`plugin ${runnerDeps.pluginDir}`);
  const runs = createRuns({ tools, runner: (req) => run(req, runnerDeps), feed, notify, log });
  await runs.reapOrphans();

  // The ship (Plan 9). QA's recorded command re-runs under the login shell's env, like a role.
  const ships = createShips({
    root: project,
    env: async () => buildSpawnEnv(process.env, await shellEnv, 'qa'),
    notify,
    log,
  });
  const autoShipOn = () => readSettings(settingsFile).autoShip.includes(project);

  const autopilot = createAutopilot({
    list: async () => (await tools.list_tickets()).tickets,
    start: async (role, id, opts) => (await runs.start({ role, id, ...opts })).started,
    // A git project builds every ticket in its own worktree, so nothing is serialised.
    isolated: async () => (await headOf(project)) !== null,
    autoShip: autoShipOn,
    ship: (id) => ships.ship(id),
    read: () => readSettings(settingsFile).autopilot,
    write: (on) => writeSettings(settingsFile, { ...readSettings(settingsFile), autopilot: on }),
    notify,
    log,
  });
  runs.onSettled(() => autopilot.schedule());

  const extra: Extra = {
    get_project: async () => ({ path: project, name: path.basename(project) }),
    get_autopilot: async () => autopilot.isOn(),
    set_autopilot: async ({ on }) => { autopilot.setOn(Boolean(on)); return { ok: true }; },
    start_run: async (a) => runs.start(a as unknown as StartRunArgs),
    // The chat (Plan 12): BA in flight is cut before the message lands.
    send_message: createSendMessage({
      interrupt: (role, id) => runs.interrupt(role, id),
      send: (id, text) => tools.send_message({ id, text }),
    }),
    ship_ticket: async ({ id }) => {
      if (typeof id !== 'string') throw new Error('id is required');
      const r = await ships.ship(id);
      autopilot.schedule();
      return r;
    },
    get_auto_ship: async () => autoShipOn(),
    set_auto_ship: async ({ on }) => {
      const s = readSettings(settingsFile);
      const rest = s.autoShip.filter((p) => p !== project);
      writeSettings(settingsFile, { ...s, autoShip: on ? [...rest, project] : rest });
      notify({ reason: 'ship' });
      if (on) autopilot.schedule();
      return { ok: true };
    },
  };

  ipcMain.handle(CALL_CHANNEL, async (_e, name: string, args: Record<string, unknown> = {}) => {
    const env = await handleCall(tools, extra, name, args);
    if (env.ok && isMutating(name)) {
      notify({ reason: 'store', ...(typeof args.id === 'string' ? { id: args.id } : {}) });
      autopilot.schedule();
    }
    return env;
  });

  app.on('before-quit', () => {
    autopilot.stop();
  });

  createWindow();
  autopilot.arm();
}

app.on('second-instance', () => BrowserWindow.getAllWindows()[0]?.focus());
// The pipeline outlives the window. Quitting is Cmd-Q.
app.on('window-all-closed', () => {});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

void app.whenReady().then(main);
