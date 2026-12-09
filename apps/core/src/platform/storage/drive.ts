import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { MODULE_DIRS } from './module-dirs';

/**
 * The drive an admin chose for the data that grows (OUTPOST_LARGE_DATA_DIR,
 * Backup > Storage, host/storage): maps, map assets, books and the shared
 * files live in folders on it. install.sh puts a marker file in each of
 * them; a folder without it is not on the drive (unplugged, not mounted
 * yet: an empty mount point on the SD card, or a folder made there since).
 *
 * Checked once before core starts its modules (main.ts): when the drive is
 * missing then, the modules whose data is on it count as not installed
 * (ModulesService), so nothing writes to the SD card in their place, and
 * every screen shows that the drive is missing until it is back (core then
 * restarts itself: DriveService).
 */
export const DRIVE_MARKER = '.outpost-drive';

/** Each large folder as core sees it (its container path) and the .env variable with its host path. */
const LARGE: { dir: () => string; hostVar: string }[] = [
  { dir: () => MODULE_DIRS.maps, hostVar: 'MAPS_DATA_DIR' },
  { dir: () => MODULE_DIRS.mapsAssets, hostVar: 'MAPS_ASSETS_DIR' },
  { dir: () => MODULE_DIRS.knowledge, hostVar: 'KNOWLEDGE_CONTENT_DIR' },
  { dir: () => process.env.FILES_DIR ?? join(process.cwd(), 'data', 'files'), hostVar: 'FILES_DATA_DIR' },
];

/** The modules whose data a missing drive takes away. */
export const DRIVE_MODULES = ['maps', 'knowledge', 'files'] as const;

const hostPath = (p: string) => (isAbsolute(p) || !process.env.OUTPOST_DIR ? p : resolve(process.env.OUTPOST_DIR, p));

/** The drive's folder on the host (OUTPOST_LARGE_DATA_DIR); null: everything is in the data folder. */
export function driveDir(): string | null {
  const d = process.env.OUTPOST_LARGE_DATA_DIR?.trim();
  return d ? hostPath(d).replace(/\/+$/, '') : null;
}

/** The large folders that should be on the drive (their *_DIR is inside it), as core sees them. */
export function driveFolders(): string[] {
  const root = driveDir();
  if (!root) return [];
  return LARGE.filter((l) => {
    const host = process.env[l.hostVar];
    return !!host && hostPath(host).startsWith(`${root}/`);
  }).map((l) => l.dir());
}

/** A folder that should be on the drive isn't (no marker in it). */
export function driveMissingNow(): boolean {
  return driveFolders().some((d) => !existsSync(join(d, DRIVE_MARKER)));
}

let atStart: boolean | null = null;

/** The drive was missing when core started (fixed for this run: the modules started without it). */
export function driveMissingAtStart(): boolean {
  if (atStart === null) atStart = driveMissingNow();
  return atStart;
}

/** Tests: forget the start's answer. */
export function resetDriveCheck(): void {
  atStart = null;
}
