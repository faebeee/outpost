// The Network module's data folder (NETWORK_DATA_DIR on the host,
// MODULE_DIRS.network), shared with root's Wi-Fi helper (host/wifi,
// outpost-wifi.sh):
//
// - wifi.request: a change (KEY=VALUE lines, 600, may hold a password),
//   written here; the helper's path unit applies it and removes it.
// - wifi.json: the helper's report (every interface, the networks nearby,
//   the country, the last request's error). Read only here.
// - wifi-secrets.json: the hotspots' names and passwords (600, owned like
//   the folder). Read only here.
import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';

/** what a report may weigh at most (a few interfaces, 40 networks) */
const MAX_REPORT_BYTES = 256 * 1024;

export type Report = Record<string, unknown>;

/** A change as the helper takes it (outpost-wifi.sh --request). */
export type WifiRequest =
  | { ACTION: 'set'; IFACE: string; MODE: 'join' | 'hotspot' | 'off'; SSID: string; PASSWORD: string }
  | { ACTION: 'scan' }
  | { ACTION: 'country'; COUNTRY: string };

/** seconds without an answer after which a request counts as failed */
export const ANSWER_TIMEOUT_S = 180;

interface LastRequest {
  action: string;
  iface: string | null;
  /** core's clock, unix seconds (the helper runs on the same machine) */
  at: number;
  /** answered: the helper's report for it came (its error kept, later reports have none) */
  done: boolean;
  error: string | null;
}

/** Where a request stands: still applying, or its answer's error. */
export interface RequestState {
  applying: boolean;
  applyingInterface: string | null;
  error: string | null;
  errorInterface: string | null;
}

export class WifiStore {
  private last: LastRequest | null = null;

  constructor(private readonly dir: string) {}

  private readJson(name: string): Report | null {
    try {
      const path = join(this.dir, name);
      if (statSync(path).size > MAX_REPORT_BYTES) return null;
      const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? (data as Report) : null;
    } catch {
      return null;
    }
  }

  report(): Report | null {
    return this.readJson('wifi.json');
  }

  secrets(): Report | null {
    return this.readJson('wifi-secrets.json');
  }

  /**
   * The last request against REPORT: answered once the helper wrote a
   * report for it (its "request" and a time not before it; the
   * dispatcher's reports in between have no request), failed after
   * ANSWER_TIMEOUT_S without one.
   */
  requestState(report: Report | null, now = Math.floor(Date.now() / 1000)): RequestState {
    const l = this.last;
    if (l && !l.done && report) {
      const at = typeof report.applied_at === 'number' ? report.applied_at : 0;
      if (report.request === l.action && at >= l.at) {
        l.done = true;
        l.error = typeof report.error === 'string' && report.error ? Array.from(report.error).slice(0, 300).join('') : null;
      }
    }
    if (l && !l.done && now - l.at > ANSWER_TIMEOUT_S) {
      l.done = true;
      l.error = 'The Wi-Fi helper did not answer: is it installed (./manage.sh network install-helper)?';
    }
    return {
      applying: !!l && !l.done,
      applyingInterface: l && !l.done ? l.iface : null,
      error: l?.done ? l.error : null,
      errorInterface: l?.done && l.error ? l.iface : null,
    };
  }

  /** When the last request was sent (unix seconds); 0: none. */
  lastRequestAt(): number {
    return this.last?.at ?? 0;
  }

  /** Writes wifi.request (600, through a temporary file: the path unit sees it whole). */
  request(req: WifiRequest): void {
    const text = Object.entries(req)
      .map(([k, v]) => `${k}=${v}\n`)
      .join('');
    const tmp = join(this.dir, `.wifi.request.${randomBytes(6).toString('hex')}`);
    const fd = openSync(tmp, 'wx', 0o600);
    try {
      writeSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    try {
      renameSync(tmp, join(this.dir, 'wifi.request'));
    } catch (err) {
      try {
        unlinkSync(tmp);
      } catch {
        /* gone */
      }
      throw err;
    }
    this.last = { action: req.ACTION, iface: req.ACTION === 'set' ? req.IFACE : null, at: Math.floor(Date.now() / 1000), done: false, error: null };
  }
}
