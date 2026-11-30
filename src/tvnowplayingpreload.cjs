// Sheet 125: the TV's Now Playing page (tvnowplaying.ts) says which media key one pressed. Only these five words.
const { contextBridge, ipcRenderer } = require('electron');
const ACTS = new Set(['play', 'pause', 'toggle', 'back10', 'fwd10']);
contextBridge.exposeInMainWorld('tvNow', {
  act(a) { if (ACTS.has(a)) ipcRenderer.send('tvnp:act', a); },
  onMeta(fn) { ipcRenderer.on('tvnp:meta', (_e, m) => fn(m)); },
});
