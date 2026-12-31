// Samara's code in one sealed file (app.asar), which a locked engine insists on (maclock.ts). The layout is Electron's
// own: a header listing every file with its SHA-256, then the files end to end. The header's own SHA-256 goes into the
// app's Info.plist, so an engine with the integrity switch on refuses a file that was changed.
// No libraries, because the Mac's update script runs it with plain Node:
//   node asar.ts pack <folder> <app.asar>     prints the header's SHA-256
//   node asar.ts unpack <app.asar> <folder>
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

interface FileNode { size: number; offset: string; integrity: { algorithm: 'SHA256'; hash: string; blockSize: number; blocks: string[] } }
interface FolderNode { files: Record<string, FileNode | FolderNode> }
const BLOCK = 4 * 1024 * 1024;
const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

export function pack(folder: string, out: string): string {
  const parts: Buffer[] = [];
  let at = 0;
  const walk = (dir: string): FolderNode => {
    const files: FolderNode['files'] = {};
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name === '.bin') continue;   // npm's shortcuts to command line tools: links, and Samara runs none of them
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { files[e.name] = walk(p); continue; }
      if (!e.isFile()) throw new Error('not a plain file: ' + p);
      const b = readFileSync(p), blocks: string[] = [];
      for (let i = 0; i < b.length || i === 0; i += BLOCK) blocks.push(sha(b.subarray(i, i + BLOCK)));
      files[e.name] = { size: b.length, offset: String(at), integrity: { algorithm: 'SHA256', hash: sha(b), blockSize: BLOCK, blocks } };
      parts.push(b); at += b.length;
    }
    return { files };
  };
  const header = Buffer.from(JSON.stringify(walk(folder))), pad = (4 - (header.length % 4)) % 4;
  const sizes = Buffer.alloc(16);
  [4, header.length + pad + 8, header.length + pad + 4, header.length].forEach((n, i) => sizes.writeUInt32LE(n, i * 4));
  writeFileSync(out, Buffer.concat([sizes, header, Buffer.alloc(pad), ...parts]));
  return sha(header);
}

export function unpack(file: string, folder: string): void {
  const all = readFileSync(file), start = 8 + all.readUInt32LE(4);
  const root = JSON.parse(all.subarray(16, 16 + all.readUInt32LE(12)).toString('utf8')) as FolderNode;
  const walk = (n: FolderNode, dir: string): void => {
    mkdirSync(dir, { recursive: true });
    for (const [name, f] of Object.entries(n.files)) {
      if (!name || name === '.' || name === '..' || /[/\\]/.test(name)) throw new Error('not a file name: ' + name);
      if ('files' in f) { walk(f, path.join(dir, name)); continue; }
      const b = all.subarray(start + Number(f.offset), start + Number(f.offset) + f.size);
      if (sha(b) !== f.integrity.hash) throw new Error('changed since it was packed: ' + name);
      writeFileSync(path.join(dir, name), b);
    }
  };
  walk(root, folder);
}

const [, self, what, a, b] = process.argv;
if (self && /asar\.ts$/.test(self) && a && b) { if (what === 'pack') console.log(pack(a, b)); else if (what === 'unpack') unpack(a, b); else process.exit(2); }
