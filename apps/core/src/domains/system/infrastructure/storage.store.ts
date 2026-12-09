import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { CORE_DATA_DIR } from '../../../platform/storage/json-file';
import type { StorageDrive, StorageRun, StorageState } from '../domain/storage.dto';

/** a request the helper hasn't taken after this long is "stuck" (ms) */
export const STUCK_AFTER = 30_000;
/** the helper's report: a few drives; anything bigger is not its */
const MAX_REPORT = 64 * 1024;
const MAX_DRIVES = 32;
const UUID = /^[A-Za-z0-9-]{1,40}$/;
const RUN_STATES = ['idle', 'running', 'done', 'failed'] as const;

/** What core asks the helper for. */
export type StorageAsk = { target: 'data' } | { target: 'drive'; uuid: string } | { target: 'scan' };

const str = (v: unknown, max = 300): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * CORE_DATA_DIR/storage/: the storage choice's files, shared with root's
 * host helper (host/storage/outpost-storage.sh, run by a systemd path unit):
 * - storage.request: "scan", "sd" or "use <UUID>", written here; the helper
 *   applies and removes it.
 * - storage.json: the helper's report (the drives, where the data is, the
 *   last move), read only.
 * - chosen.json: core's own: an admin made the choice (the first run's
 *   question and Home's first steps are answered).
 * The folder is made by the helper's installer: without it there is no
 * choice. This device's own: not in backups (backup.ts, coreLocal).
 */
@Injectable()
export class StorageStore {
  private dir = join(CORE_DATA_DIR, 'storage');

  /** A store on another folder (tests). */
  static at(dir: string): StorageStore {
    const store = new StorageStore();
    store.dir = dir;
    return store;
  }

  state(now = Date.now()): StorageState {
    const r = this.report();
    const request = this.request();
    const largeDir = str(r?.large_dir, 4096);
    const largeUuid = str(r?.large_uuid, 64);
    const drives: StorageDrive[] = (Array.isArray(r?.drives) ? r.drives : [])
      .slice(0, MAX_DRIVES)
      .filter((d): d is Record<string, unknown> => !!d && typeof d === 'object' && typeof (d as Record<string, unknown>).uuid === 'string' && UUID.test((d as Record<string, unknown>).uuid as string))
      .map((d) => ({
        uuid: d.uuid as string,
        label: str(d.label, 64),
        fsType: str(d.fstype, 16),
        size: num(d.size),
        mountPoint: str(d.mount, 4096),
        free: num(d.free),
        supported: d.supported === true,
        inUse: !!largeDir && d.uuid === largeUuid,
      }));
    const run = (r?.run && typeof r.run === 'object' ? r.run : {}) as Record<string, unknown>;
    const runState = RUN_STATES.find((s) => s === run.state) ?? 'idle';
    const runRequest = str(run.request, 64);
    const seconds = (v: unknown) => (num(v) === null ? null : num(v)! * 1000);
    const lastRun: StorageRun = {
      state: runState,
      target: runRequest === 'sd' ? 'data' : runRequest?.startsWith('use ') ? runRequest.slice(4) : null,
      startedAt: seconds(run.started_at),
      finishedAt: seconds(run.finished_at),
      error: runState === 'failed' ? str(run.error) : null,
    };
    return {
      available: r !== null,
      location: largeDir ? 'drive' : 'data',
      largeDir,
      largePresent: !!largeDir && r?.large_present === true,
      dataDir: str(r?.data_dir, 4096),
      dataFree: num(r?.data_free),
      drives,
      run: lastRun,
      requested: request ? request.target : null,
      stuck: !!request && now - request.at > STUCK_AFTER,
      chosen: !!largeDir || this.chosen(),
      reportedAt: seconds(r?.reported_at),
    };
  }

  /** Writes the choice for the helper (atomically: it runs as soon as the file changes). */
  ask(a: StorageAsk): void {
    if (a.target === 'drive' && !UUID.test(a.uuid)) throw new Error('invalid UUID');
    const line = a.target === 'data' ? 'sd' : a.target === 'scan' ? 'scan' : `use ${a.uuid}`;
    this.write('storage.request', `${line}\n`);
  }

  /** An admin made the choice (also "keep it in the data folder", which moves nothing). */
  markChosen(now = Date.now()): void {
    this.write('chosen.json', `${JSON.stringify({ chosen: true, at: now })}\n`);
  }

  private chosen(): boolean {
    const text = this.read('chosen.json', 1024);
    if (text === null) return false;
    try {
      return (JSON.parse(text) as { chosen?: unknown }).chosen === true;
    } catch {
      return false;
    }
  }

  private write(name: string, text: string): void {
    const tmp = join(this.dir, `.${name}.${randomBytes(6).toString('hex')}`);
    try {
      const fd = openSync(tmp, 'wx', 0o600);
      try {
        writeSync(fd, text);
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
    const text = this.read('storage.json', MAX_REPORT);
    if (text === null) return null;
    try {
      const data: unknown = JSON.parse(text);
      return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  private request(): { target: string; at: number } | null {
    const text = this.read('storage.request', 128)?.trim();
    if (!text) return null;
    const target = text === 'sd' ? 'data' : text === 'scan' ? 'scan' : text.startsWith('use ') && UUID.test(text.slice(4)) ? text.slice(4) : null;
    if (!target) return null;
    try {
      return { target, at: lstatSync(join(this.dir, 'storage.request')).mtimeMs };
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
