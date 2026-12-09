import { IsIn, IsOptional, Matches } from 'class-validator';

/**
 * Where the data that grows (maps, books, shared files) is kept: in the
 * data folder (usually the SD card) or on a USB drive an admin chose. Core
 * runs without root: it writes the choice for the host helper
 * (host/storage, outpost-storage.sh), which mounts the drive, moves the
 * data (./install.sh, core restarts) and reports back.
 */
export class StorageDrive {
  /** the file system's UUID: what a choice names */
  uuid!: string;
  /** the drive's name (its file system label) */
  label!: string | null;
  /** its file system: exfat, vfat, ntfs, ext4, ... */
  fsType!: string | null;
  /** bytes */
  size!: number | null;
  /** where it is mounted; null while it isn't */
  mountPoint!: string | null;
  /** free bytes, while mounted */
  free!: number | null;
  /** Outpost can use its file system (exFAT, FAT32, NTFS, ext4, XFS, Btrfs) */
  supported!: boolean;
  /** maps, books and files are on it */
  inUse!: boolean;
}

/** The helper's last move (or none yet). */
export class StorageRun {
  state!: 'idle' | 'running' | 'done' | 'failed';
  /** where it moved the data: "data" (back to the data folder) or a drive's UUID */
  target!: string | null;
  /** ms since epoch */
  startedAt!: number | null;
  finishedAt!: number | null;
  /** why it failed */
  error!: string | null;
}

export class StorageState {
  /** the host helper is installed (./manage.sh storage setup): a drive can be chosen here */
  available!: boolean;
  /** where maps, books and shared files are: the data folder, or a drive */
  location!: 'data' | 'drive';
  /** the folder on the drive (on the Pi); null in the data folder */
  largeDir!: string | null;
  /** that folder is there (false: the drive is unplugged) */
  largePresent!: boolean;
  /** the data folder (on the Pi) */
  dataDir!: string | null;
  /** free bytes in the data folder */
  dataFree!: number | null;
  /** the USB drives plugged in */
  drives!: StorageDrive[];
  run!: StorageRun;
  /** a choice waiting for the helper: "data", a drive's UUID or "scan"; null when none */
  requested!: string | null;
  /** the helper has not taken the waiting choice for a while (is outpost-storage.path running?) */
  stuck!: boolean;
  /** an admin chose where the data goes (a drive, or to keep it in the data folder) */
  chosen!: boolean;
  /** when the helper last reported (ms since epoch) */
  reportedAt!: number | null;
}

export class StorageChoice {
  /** data: keep maps, books and files in the data folder (moves them back from a drive); drive: on the drive `uuid` */
  @IsIn(['data', 'drive'])
  target!: 'data' | 'drive';
  /** the drive's file system UUID (target drive) */
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{1,40}$/)
  uuid?: string;
}
