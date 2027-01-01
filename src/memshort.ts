// Is the Mac short on memory? Plain code (no Electron) so the tests can run it.

/** On the Mac, swap in use past this counts as short on memory too (2026-11-30). */
export const SWAP_SHORT_MB = 1536;

/** sysctl -n kern.memorystatus_vm_pressure_level vm.swapusage, e.g. "1\ntotal = 4096.00M  used = 3076.50M  free = ...": short? */
export function macShort(out: string): boolean {
  const level = Number(out.trim().split(/\s+/)[0]);
  const used = /used\s*=\s*([\d.]+)([KMG])/.exec(out);
  const mb = used ? Number(used[1]) * (used[2] === 'G' ? 1024 : used[2] === 'K' ? 1 / 1024 : 1) : 0;
  return level >= 2 || mb > SWAP_SHORT_MB;
}
