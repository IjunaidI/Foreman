import { contextBridge } from 'electron';

// The bridge grows in Task 2. Exposing an empty object now proves the
// preload loads and the renderer sees `window.foreman`.
contextBridge.exposeInMainWorld('foreman', {});
