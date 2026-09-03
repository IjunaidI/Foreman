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
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { CALL_CHANNEL, CHANGED_CHANNEL, type ChangedEvent } from '../shared/ipc';
import { createTools } from './tools';
import { handleCall, isMutating, type Extra } from './ipc';
import { resolveProject } from './project';
import { readSettings, writeSettings } from './settings';

if (!app.requestSingleInstanceLock()) app.quit();
if (!app.isPackaged) app.commandLine.appendSwitch('remote-debugging-port', '9222');

const log = (line: string) => console.log(`[foreman] ${line}`);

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

  const tools = createTools(project);
  const extra: Extra = {
    get_project: async () => ({ path: project, name: path.basename(project) }),
    get_autopilot: async () => readSettings(settingsFile).autopilot,
    set_autopilot: async ({ on }) => {
      writeSettings(settingsFile, { ...readSettings(settingsFile), autopilot: Boolean(on) });
      notify({ reason: 'autopilot' });
      return { ok: true };
    },
    // Task 5 wires the runner.
    start_run: async () => ({ started: false, reason: 'Runs are not wired yet.' }),
  };

  ipcMain.handle(CALL_CHANNEL, async (_e, name: string, args: Record<string, unknown> = {}) => {
    const env = await handleCall(tools, extra, name, args);
    if (env.ok && isMutating(name)) {
      notify({ reason: 'store', ...(typeof args.id === 'string' ? { id: args.id } : {}) });
    }
    return env;
  });

  createWindow();
}

app.on('second-instance', () => BrowserWindow.getAllWindows()[0]?.focus());
// The pipeline outlives the window. Quitting is Cmd-Q.
app.on('window-all-closed', () => {});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

void app.whenReady().then(main);
