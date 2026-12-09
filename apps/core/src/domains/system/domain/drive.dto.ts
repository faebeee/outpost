/**
 * The storage drive an admin chose for maps, books and shared files
 * (Backup > Storage), as every account's screen needs it: whether it is
 * missing. While it is, the web app blocks the screen.
 */
export class DriveState {
  /** a drive was chosen (else everything is in the data folder) */
  chosen!: boolean;
  /** it is not there: unplugged, or not mounted (yet) */
  missing!: boolean;
  /** its name (the folder it is mounted on, e.g. "Data") */
  name!: string | null;
  /** the folder on it (on the Pi) */
  folder!: string | null;
  /** core restarts by itself once it is back (else ./start.sh) */
  restartsByItself!: boolean;
  /** it is back and core is restarting to use it */
  restarting!: boolean;
  /** it is back, but core can't restart itself: run ./start.sh on the Pi */
  needsStart!: boolean;
}
