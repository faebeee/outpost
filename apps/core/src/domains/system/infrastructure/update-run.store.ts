import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { HOST_ROOT } from '../../../platform/host/host';
import { CORE_DATA_DIR } from '../../../platform/storage/json-file';
import type { UpdateInstall } from '../domain/update.dto';

/** a request the runner hasn't taken after this long is "stuck" (ms) */
export const STUCK_AFTER = 60_000;
/** a run "running" longer than its unit may (TimeoutStartSec=3h) was cut off (a reboot) */
export const RUN_LIMIT = 3 * 3_600_000;
/** lines of the run's output the app gets */
export const LOG_LINES = 80;
/** bytes read from the end of run.log */
const LOG_TAIL = 32 * 1024;
const MAX_REPORT = 4096;

export const INSTALL_ENABLED = !/^(false|0|no|off)$/i.test((process.env.CORE_UPDATE_INSTALL ?? 'true').trim());

/**
 * Process mode without a systemd user manager (lib/run-core.sh sets
 * OUTPOST_UPDATE_SPAWN): no path unit watches the request, so core starts
 * the runner itself. It runs as core's own account there.
 */
const SPAWN_RUNNER = process.env.OUTPOST_UPDATE_SPAWN === 'true' && !!process.env.OUTPOST_DIR;

/** what the runner gets from core's environment: an account's basics, none of core's settings */
const RUNNER_ENV = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TMPDIR', 'XDG_RUNTIME_DIR'];

/**
 * CORE_DATA_DIR/update-run/: installing a release from the app, shared with
 * the runner on the host (lib/run-update.sh, run by the systemd user unit
 * outpost-update.service as the account Outpost runs as):
 * - request: "install", written here; the runner removes it and runs ./update.sh --yes.
 * - run.json: the runner's report (ready, running, done or failed, versions, times, error).
 * - run.log: the update's output (mode 600).
 * The folder and run.json are made when the runner is set up (./install.sh):
 * without them there is nothing to ask. Local to this device: not in backups.
 * In process mode without systemd, ask() also starts the runner (SPAWN_RUNNER).
 */
@Injectable()
export class UpdateRunStore {
  private readonly log = new Logger(UpdateRunStore.name);
  private dir = join(CORE_DATA_DIR, 'update-run');
  private enabled = INSTALL_ENABLED;
  /** the runner core starts itself, or null when a systemd unit does */
  private runner: string | null = SPAWN_RUNNER ? join(process.env.OUTPOST_DIR!, 'lib', 'run-update.sh') : null;

  /** A store on another folder (tests); RUNNER: a script core starts itself. */
  static at(dir: string, enabled = true, runner: string | null = null): UpdateRunStore {
    const store = new UpdateRunStore();
    store.dir = dir;
    store.enabled = enabled;
    store.runner = runner;
    return store;
  }

  state(now = Date.now()): UpdateInstall {
    const report = this.report();
    const requested = this.requestedAt();
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v * 1000 : null);
    const str = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 300) : null);
    const said = report?.state;
    let ran: 'ready' | 'running' | 'done' | 'failed' = said === 'running' || said === 'done' || said === 'failed' ? said : 'ready';
    const startedAt = num(report?.started_at);
    const cutOff = ran === 'running' && (startedAt === null || now - startedAt > RUN_LIMIT);
    if (cutOff) ran = 'failed';
    const state: UpdateInstall['state'] = requested !== null && ran !== 'running' ? 'requested' : ran;
    return {
      enabled: this.enabled && report !== null,
      state,
      stuck: state === 'requested' && requested !== null && now - requested > STUCK_AFTER,
      from: str(report?.from),
      to: str(report?.to),
      startedAt,
      finishedAt: num(report?.finished_at),
      error: cutOff ? 'The update was cut off (the Pi restarted?). Run ./update.sh on the Pi to finish it.' : ran === 'failed' ? (str(report?.error) ?? 'The update stopped.') : null,
      log: ran === 'ready' ? [] : this.logTail(),
      image: existsSync(join(HOST_ROOT, 'etc/outpost-image')),
    };
  }

  /**
   * Asks the runner to install the newest release: a systemd path unit runs
   * it as soon as the file changes, or core starts it here (process mode
   * without systemd).
   */
  ask(): void {
    this.writeRequest();
    if (this.runner) this.startRunner(this.runner);
  }

  /**
   * Starts the runner detached, in a session of its own: ./update.sh stops
   * and starts core on the way, the runner must go on. No shell, no
   * arguments; its output goes to run.log (the runner writes it).
   */
  private startRunner(script: string): void {
    const env: NodeJS.ProcessEnv = {};
    for (const k of RUNNER_ENV) if (process.env[k]) env[k] = process.env[k];
    const child = spawn(script, [], { cwd: join(script, '..', '..'), detached: true, stdio: 'ignore', env });
    child.on('error', (err) => this.log.error(`Could not start the update (${script}): ${err.message}`));
    child.unref();
  }

  private writeRequest(): void {
    const name = 'request';
    const tmp = join(this.dir, `.${name}.${randomBytes(6).toString('hex')}`);
    try {
      const fd = openSync(tmp, 'wx', 0o600);
      try {
        writeSync(fd, 'install\n');
      } finally {
        closeSync(fd);
      }
      chmodSync(tmp, 0o644);
      renameSync(tmp, join(this.dir, name));
    } catch (err) {
      try {
        unlinkSync(tmp);
      } catch {
        /* gone already */
      }
      throw err;
    }
  }

  private report(): Record<string, unknown> | null {
    const text = this.read('run.json', MAX_REPORT);
    if (text === null) return null;
    try {
      const data: unknown = JSON.parse(text);
      return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  private requestedAt(): number | null {
    const path = join(this.dir, 'request');
    if (this.read('request', 64)?.trim() !== 'install') return null;
    try {
      return lstatSync(path).mtimeMs;
    } catch {
      return null;
    }
  }

  /** The last lines of run.log, without terminal colours and control characters. */
  private logTail(): string[] {
    const path = join(this.dir, 'run.log');
    let fd: number | null = null;
    try {
      const st = lstatSync(path);
      if (!st.isFile()) return [];
      const size = Math.min(st.size, LOG_TAIL);
      const buf = Buffer.alloc(size);
      fd = openSync(path, 'r');
      readSync(fd, buf, 0, size, st.size - size);
      let lines = buf
        .toString('utf8')
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
        .split(/\r?\n|\r/)
        // eslint-disable-next-line no-control-regex
        .map((l) => l.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(0, 400));
      // a cut first line is half a line
      if (st.size > LOG_TAIL) lines = lines.slice(1);
      while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
      return lines.slice(-LOG_LINES);
    } catch {
      return [];
    } finally {
      if (fd !== null) closeSync(fd);
    }
  }

  private read(name: string, max: number): string | null {
    const path = join(this.dir, name);
    try {
      const st = lstatSync(path);
      if (!st.isFile() || st.size > max) return null;
      return readFileSync(path, 'utf8');
    } catch {
      return null;
    }
  }
}
