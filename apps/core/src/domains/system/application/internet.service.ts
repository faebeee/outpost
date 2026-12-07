import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { networkInterfaces } from 'node:os';
import { InternetInfo } from '../domain/snapshot.dto';

/**
 * Servers asked to tell whether the Pi gets out to the internet: the ones
 * Outpost downloads from anyway (map builds, library), so the check talks to
 * nobody new. CORE_INTERNET_CHECK_URLS overrides them; empty switches it off.
 */
const DEFAULT_URLS = 'https://build.protomaps.com/,https://download.kiwix.org/';

const URLS = (process.env.CORE_INTERNET_CHECK_URLS ?? DEFAULT_URLS)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const INTERVAL_MS = Math.max(10_000, Number(process.env.CORE_INTERNET_CHECK_INTERVAL_MS) || 60_000);
const TIMEOUT_MS = 5_000;
/** Offline, the checks spread out up to this (every request wakes the radio for nothing)... */
const MAX_OFFLINE_MS = 15 * 60_000;
/** ... but a new address or interface (a cable, a joined Wi-Fi) is checked at once: looked for this often, locally. */
const WATCH_MS = 30_000;

/** Every check's delay while offline: INTERVAL, then doubling up to MAX_OFFLINE_MS. */
export function offlineDelay(failures: number, interval = INTERVAL_MS): number {
  return Math.min(MAX_OFFLINE_MS, interval * 2 ** Math.max(0, Math.min(failures - 1, 10)));
}

/** The host's addresses, as one string: what changes when an uplink comes or goes. */
export function interfacesKey(ifaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): string {
  return Object.entries(ifaces)
    .flatMap(([name, addrs]) => (addrs ?? []).filter((a) => !a.internal).map((a) => `${name}/${a.address}`))
    .sort()
    .join(',');
}

/**
 * Checks outgoing internet access every CORE_INTERNET_CHECK_INTERVAL_MS
 * (1 min) while online; offline the checks spread out (offlineDelay, up to
 * 15 min), except right after the host's addresses change: a HEAD request to each URL in turn until one answers. Any HTTP
 * answer counts (even 403/404): the request got out and back. A captive
 * portal answers too, but over HTTPS its certificate fails, so it counts as
 * offline.
 */
@Injectable()
export class InternetService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(InternetService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private failures = 0;
  private nextAt = 0;
  private ifaces = '';

  state: InternetInfo = {
    state: URLS.length ? 'checking' : 'disabled',
    checkedAt: null,
    latencyMs: null,
    target: null,
  };

  onModuleInit() {
    if (!URLS.length) {
      this.log.log('Internet check switched off (CORE_INTERNET_CHECK_URLS is empty)');
      return;
    }
    this.ifaces = interfacesKey();
    void this.check();
    this.timer = setInterval(() => this.tick(), Math.min(WATCH_MS, INTERVAL_MS));
  }

  /** A check when one is due, or at once when the host's addresses changed. */
  private tick() {
    const key = interfacesKey();
    const changed = key !== this.ifaces;
    this.ifaces = key;
    if (changed) this.failures = 0;
    if (changed || Date.now() >= this.nextAt) void this.check();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async check() {
    if (this.running) return;
    this.running = true;
    try {
      const before = this.state.state;
      let next: InternetInfo = { state: 'offline', checkedAt: Date.now(), latencyMs: null, target: null };
      for (const url of URLS) {
        const started = Date.now();
        try {
          await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
          next = { state: 'online', checkedAt: Date.now(), latencyMs: Date.now() - started, target: new URL(url).host };
          break;
        } catch {
          // DNS failure, no route, timeout, TLS error: try the next one
        }
      }
      this.state = next;
      this.failures = next.state === 'online' ? 0 : this.failures + 1;
      this.nextAt = Date.now() + (next.state === 'online' ? INTERVAL_MS : offlineDelay(this.failures));
      if (before !== next.state && before !== 'checking') this.log.log(`Internet ${next.state}`);
    } finally {
      this.running = false;
    }
  }
}
