// The update check's contract: whether a newer release of Outpost exists
// (application/update.service.ts asks GitHub's /releases/latest).

export class UpdateStatus {
  /** the installed version (root package.json), e.g. "0.1.0"; null if unknown */
  installed!: string | null;
  /** the newest release, e.g. "0.2.0"; null before the first successful check or without releases */
  latest!: string | null;
  /** a release newer than the installed version exists */
  available!: boolean;
  /** when that release was published (ms since epoch) */
  releasedAt!: number | null;
  /** its notes (Markdown): the version's changelog section */
  notes!: string | null;
  /** its page on GitHub */
  url!: string | null;
  /** the notes ask the person running Outpost to do something (a line starting with "Action needed:") */
  actionNeeded!: boolean;
  /** the last check that reached GitHub (ms since epoch) */
  checkedAt!: number | null;
  /** the last attempt, successful or not (ms since epoch) */
  attemptedAt!: number | null;
  /** why the last attempt failed; null when it worked */
  error!: string | null;
  /** false when CORE_UPDATE_CHECK=false */
  enabled!: boolean;
  /** a check is running now */
  checking!: boolean;
  /** installing from the app: whether it can, and the last run */
  install!: UpdateInstall;
}

/**
 * Installing a release from the app: core asks, a systemd user unit on the
 * host runs ./update.sh --yes (lib/run-update.sh) and reports. Core
 * restarts during it; the run goes on.
 */
export class UpdateInstall {
  /** the app can install updates here (the runner is set up and CORE_UPDATE_INSTALL is not false) */
  enabled!: boolean;
  /** ready: nothing asked yet; requested: waiting for the runner; then running, done or failed (the last run) */
  state!: 'ready' | 'requested' | 'running' | 'done' | 'failed';
  /** the runner has not taken the request for a while (is outpost-update.path running?) */
  stuck!: boolean;
  /** the version before and after the last run */
  from!: string | null;
  to!: string | null;
  /** ms since epoch */
  startedAt!: number | null;
  finishedAt!: number | null;
  /** why the last run failed; null when it worked */
  error!: string | null;
  /** the end of the last run's output (./update.sh), colours removed */
  log!: string[];
  /** a device flashed with the former Outpost OS image (/etc/outpost-image): its root helpers are updated by `sudo outpost update` on the Pi, not from the app */
  image!: boolean;
}
