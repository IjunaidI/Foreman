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

import { app, BrowserWindow } from 'electron';
import path from 'node:path';

if (!app.requestSingleInstanceLock()) app.quit();
if (!app.isPackaged) app.commandLine.appendSwitch('remote-debugging-port', '9222');

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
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

app.on('second-instance', () => BrowserWindow.getAllWindows()[0]?.focus());
// The pipeline outlives the window. Quitting is Cmd-Q.
app.on('window-all-closed', () => {});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

void app.whenReady().then(() => {
  createWindow();
});
