// Samara Player (macplayer/, 2026-12-28, his pick): on the Mac the music player is its own small native app, so it opens
// on its own with no browser window. Once it is installed, every way Samara opens the music player on the Mac (the
// Dock menu, the tools key, the ☰ menu) opens Samara Player instead of Samara's own copy; without it, nothing changes.
// The PC is untouched. Both players share the same player.json and spotify.json, so it is one player either way.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export const PLAYER_APP = 'Samara Player.app';

/** Where Samara Player is installed (~/Applications first, where its build puts it), or null. */
export function findPlayerApp(home: string, exists: (p: string) => boolean = existsSync): string | null {
  for (const dir of [path.join(home, 'Applications'), '/Applications']) {
    const p = path.join(dir, PLAYER_APP);
    if (exists(p)) return p;
  }
  return null;
}

/** Opens it (or brings its player forward when it already runs). */
export function openPlayerApp(app: string, log: (s: string) => void): void {
  execFile('/usr/bin/open', ['-a', app], (e) => { if (e) log('music: Samara Player did not open: ' + e.message); });
}
