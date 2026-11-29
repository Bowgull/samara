// Samara's one front door (2026-11-29). package.json's "main" points here, because the same release runs on both
// machines: the Mac's Samara.app and the PC both start whatever "main" names. Before this, "main" was src/pc.ts, and from
// 1.64.0 the Mac ran the PC's Samara: no clicked links from other apps (no 'open-url'), no lantern lighting in the
// Dock, a Windows-style profile in ~/AppData, and the PC's updater, so no Mac fix could ever arrive.
if (process.platform === 'darwin') await import('./mac.ts');
else await import('./pc.ts');
