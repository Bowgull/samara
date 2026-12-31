// The other name the PC's launcher uses (pcupdate.ts LAUNCHER_FILES). It runs "src/main.ts" of the installed Samara for
// the companion's own windows, which left with the companion's repo. So when the launcher says Samara runs apart
// (SAMARA_APART=1), this hands over to the companion's copy, in the folder the launcher names; if that is gone, nothing
// starts (never a second Samara). When the launcher runs one program for everything, that program is Samara.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { OLD } from './dirs.ts';

const env = (name: string): string => process.env[`${OLD.toUpperCase()}_${name}`] ?? '';
if (env('SAMARA_APART') === '1') {
  const file = path.join(env('SHELL_HOME'), 'src', 'main.ts');
  if (env('SHELL_HOME') && path.resolve(file) !== import.meta.filename && existsSync(file)) await import(pathToFileURL(file).href);
  else process.exit(0);
} else await import('./start.ts');
