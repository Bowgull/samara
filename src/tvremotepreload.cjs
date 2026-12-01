// Sheet 125: the TV remote's page says which key was pressed, and hears what is on the TV. Only these words.
const { contextBridge, ipcRenderer } = require('electron');
const ACTS = new Set(['up', 'down', 'left', 'right', 'ok', 'back', 'home', 'toggle', 'back10', 'fwd10', 'voldown', 'volup', 'more', 'pin', 'fold', 'close']);
contextBridge.exposeInMainWorld('tvRemote', {
  act(a) { if (ACTS.has(a)) ipcRenderer.send('tvremote:act', a); },
  onState(fn) { ipcRenderer.on('tvremote:state', (_e, s) => fn(s)); },
});
