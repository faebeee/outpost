import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { CORE_DATA_DIR } from '../../../platform/storage/json-file';
import type { SshState } from '../domain/ssh.dto';

/** a request the helper hasn't taken after this long is "stuck" (ms) */
export const STUCK_AFTER = 30_000;
/** the helper's report is a line; anything bigger is not its */
const MAX_REPORT = 4096;

/**
 * CORE_DATA_DIR/ssh/: the SSH switch's files, shared with root's host
 * helper (host/ssh/outpost-ssh.sh, run by a systemd path unit):
 * - ssh.request: "on" or "off", written here; the helper applies and removes it.
 * - ssh.json: the helper's report (server installed, running, error), read only.
 * The folder is made by the helper's installer: without it there is no switch.
 * This device's own: not in backups (backup.ts, coreLocal).
 */
@Injectable()
export class SshStore {
  private dir = join(CORE_DATA_DIR, 'ssh');

  /** A store on another folder (tests). */
  static at(dir: string): SshStore {
    const store = new SshStore();
    store.dir = dir;
    return store;
  }

  state(now = Date.now()): SshState {
    const report = this.report();
    const request = this.request();
    return {
      available: report !== null,
      server: report?.server === true,
      on: report?.on === true,
      requested: request ? request.on : null,
      stuck: !!request && now - request.at > STUCK_AFTER,
      error: typeof report?.error === 'string' && report.error ? report.error.slice(0, 300) : null,
      reportedAt: typeof report?.applied_at === 'number' ? report.applied_at * 1000 : null,
    };
  }

  /** Writes the switch for the helper (atomically: it runs as soon as the file changes). */
  ask(on: boolean): void {
    const name = 'ssh.request';
    const tmp = join(this.dir, `.${name}.${randomBytes(6).toString('hex')}`);
    try {
      const fd = openSync(tmp, 'wx', 0o600);
      try {
        writeSync(fd, on ? 'on\n' : 'off\n');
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
    const text = this.read('ssh.json', MAX_REPORT);
    if (text === null) return null;
    try {
      const data: unknown = JSON.parse(text);
      return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  private request(): { on: boolean; at: number } | null {
    const path = join(this.dir, 'ssh.request');
    const text = this.read('ssh.request', 64)?.trim();
    if (text !== 'on' && text !== 'off') return null;
    try {
      return { on: text === 'on', at: lstatSync(path).mtimeMs };
    } catch {
      return null;
    }
  }

  /** A plain file of at most MAX bytes, or null. */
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
