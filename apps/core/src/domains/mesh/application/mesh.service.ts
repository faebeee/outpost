import {
  BadRequestException,
  BeforeApplicationShutdown,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { join } from 'node:path';
import { Subject } from 'rxjs';
import { HOST_ROOT } from '../../../platform/host/host';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { ModulesService } from '../../../platform/modules/modules.service';
import { LocationService } from '../../location/application/location.service';
import type { MeshFirmware, MeshLimits, MeshLinkStats, MeshLoadSample, MeshMessage, MeshRadioStats, MeshStats, MeshStatus } from '../domain/mesh.dto';
import { utf8Length, type DriverEvent, type MeshDriver } from '../infrastructure/driver';
import { MeshCoreDriver } from '../infrastructure/meshcore.driver';
import { MeshtasticDriver } from '../infrastructure/meshtastic.driver';
import { MeshStore, targetOf } from '../infrastructure/mesh.store';
import { isSerialDevice, openSerial, type Link } from '../infrastructure/serial-port';
import { SendLimit } from './send-limit';

const HANDSHAKE_MS = { meshtastic: 8000, meshcore: 8000 } as const;
/** Look for a radio that isn't there this often (plugged in later). */
const NO_DEVICE_RETRY_MS = 10_000;
/** After a failure: wait this long, doubled each time, at most RETRY_MAX_MS. */
const RETRY_MS = 2000;
const RETRY_MAX_MS = 60_000;
/** Load samples kept (at the radio's default telemetry interval, 30 minutes: two days). */
const MAX_LOAD = 96;

const EMPTY_RADIO_STATS: MeshRadioStats = {
  at: null,
  uptimeSeconds: null,
  batteryLevel: null,
  voltage: null,
  channelUtilization: null,
  airUtilTx: null,
  packetsTx: null,
  packetsRx: null,
  packetsRxBad: null,
  packetsRxDupe: null,
  packetsRelayed: null,
  relaysCanceled: null,
  packetsTxDropped: null,
  nodesOnline: null,
  nodesTotal: null,
  noiseFloor: null,
  heapFreeBytes: null,
  heapTotalBytes: null,
  queueFree: null,
  queueMax: null,
};
const now = () => Math.floor(Date.now() / 1000);

export type Opener = (path: string) => Promise<Link>;

/**
 * MESH_DEVICE, the radio's serial device on the host: a path under /dev,
 * else null (none set up; /dev/null is none).
 */
export function meshDevice(value: string | undefined): string | null {
  const dev = (value ?? '').trim();
  if (!dev.startsWith('/dev/') || dev === '/dev/null' || dev.split('/').includes('..')) return null;
  return dev;
}

/**
 * The host's device DEV as core opens it: through HOST_ROOT, i.e. the
 * container's /hostfs, whose /dev is the host's live devtmpfs (a radio
 * plugged in later appears there, unlike a compose `devices:` entry, fixed
 * when the container is created); the path itself in process mode. The
 * /dev/serial/by-id links are relative, so they resolve inside /hostfs.
 */
export function hostDevicePath(dev: string, root = HOST_ROOT): string {
  return join(root, dev);
}

export interface MeshOptions {
  /** the radio's serial device on the host (MESH_DEVICE), null when none is set up */
  device: () => string | null;
  /** where core opens DEVICE (default: hostDevicePath) */
  resolve?: (device: string) => string;
  firmware: () => 'auto' | MeshFirmware;
  sendPerMinute: number;
  open?: Opener;
  /** how long each firmware gets to answer (tests shorten it) */
  handshakeMs?: number;
  isDevice?: (path: string) => boolean;
}

export function optionsFromEnv(): MeshOptions {
  const per = Number(process.env.MESH_SEND_PER_MINUTE);
  return {
    device: () => meshDevice(process.env.MESH_DEVICE),
    firmware: () => {
      const f = (process.env.MESH_FIRMWARE ?? 'auto').trim().toLowerCase();
      return f === 'meshtastic' || f === 'meshcore' ? f : 'auto';
    },
    sendPerMinute: Number.isInteger(per) && per >= 1 && per <= 60 ? per : 6,
  };
}

/** The injection token of MeshOptions. */
export const MESH_OPTIONS = 'MESH_OPTIONS';

/**
 * The Mesh module's radio: opens its serial port, finds out which firmware
 * it runs (MESH_FIRMWARE, or Meshtastic's handshake first, then
 * MeshCore's), keeps the connection (looking again when it is unplugged or
 * isn't there yet), stores what the driver reports, and sends what people
 * write: one message at a time, within the rate limit.
 *
 * Attached to the module "mesh": stopping it on the module's gate closes
 * the port; starting it opens it again.
 */
@Injectable()
export class MeshService implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger('mesh');
  private readonly limit: SendLimit;
  private wanted = false;
  private link: Link | null = null;
  private driver: MeshDriver | null = null;
  /** the firmware found on the last connection, tried first next time */
  private detected: MeshFirmware | null = null;
  private status: MeshStatus;
  private retryTimer: NodeJS.Timeout | null = null;
  private retryMs = RETRY_MS;
  /** one connection attempt at a time */
  private connecting: Promise<void> | null = null;
  /** sends go out one after the other */
  private sending: Promise<unknown> = Promise.resolve();
  /** what the radio reported about itself, for the radio with this id (another radio starts over) */
  private radioStats: MeshRadioStats | null = null;
  private statsOf: string | null = null;
  private load: MeshLoadSample[] = [];
  private readonly link$: Omit<MeshLinkStats, 'framesIn' | 'framesOut' | 'framesUnreadable'> = {
    connectedSince: null,
    connections: 0,
    bytesIn: 0,
    bytesOut: 0,
    lastFrameAt: null,
  };
  /** frames of the drivers that are gone */
  private readonly framesDone = { in: 0, out: 0, unreadable: 0 };
  private readonly retired = new WeakSet<MeshDriver>();

  readonly status$ = new Subject<MeshStatus>();

  constructor(
    private readonly modules: ModulesService,
    private readonly store: MeshStore,
    @Inject(MESH_OPTIONS) private readonly options: MeshOptions,
    private readonly location: LocationService,
  ) {
    this.limit = new SendLimit(options.sendPerMinute);
    this.status = this.makeStatus('off', null);
  }

  onModuleInit(): void {
    this.modules.attach('mesh', {
      state: () => ({ state: this.wanted ? 'running' : 'exited', health: null }),
      start: () => this.start(),
      stop: () => this.stop(),
    });
    // where the outpost is: the radio's last reported position, while Mesh is installed
    // (kept while the radio is unplugged or the module stopped: its time says how old it is)
    this.location.register('mesh', () => {
      const radio = this.store.radio;
      if (!radio?.position || !this.modules.isInstalled('mesh')) return null;
      return { ...radio.position, from: radio.name };
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  assertInstalled(): void {
    if (!this.modules.isInstalled('mesh')) {
      throw new NotFoundException({ statusCode: 404, message: 'Mesh is not installed: run ./install.sh.', module: 'mesh' });
    }
  }

  getStatus(): MeshStatus {
    return this.status;
  }

  /** What the radio reported about itself, the link as seen from here, and what is kept. */
  getStats(): MeshStats {
    const d = this.driver;
    const live = d && !this.retired.has(d) ? d.frames : { in: 0, out: 0, unreadable: 0 };
    return {
      state: this.status.state,
      firmware: this.status.radio?.firmware ?? this.store.radio?.firmware ?? null,
      radio: this.radioStats ? { ...this.radioStats } : null,
      link: {
        ...this.link$,
        framesIn: this.framesDone.in + live.in,
        framesOut: this.framesDone.out + live.out,
        framesUnreadable: this.framesDone.unreadable + live.unreadable,
      },
      messages: this.store.messageCounts(),
      nodes: this.store.nodeCounts(),
      load: this.load.map((x) => ({ ...x })),
    };
  }

  // ----------------------------------------------------- connection ----

  /** Opens the radio (idempotent: the gate and core's reconcile may both call it). */
  async start(): Promise<void> {
    if (this.wanted) return;
    this.wanted = true;
    this.retryMs = RETRY_MS;
    void this.connect();
  }

  /**
   * Looks for the radio now instead of at the next retry (the Check again
   * button): after plugging it in, or after an error. Nothing while it is
   * connected or connecting, or while the module is stopped.
   */
  async check(): Promise<MeshStatus> {
    if (this.wanted && !this.connecting && this.status.state !== 'connected') {
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.retryTimer = null;
      this.retryMs = RETRY_MS;
      await this.connect();
    } else if (this.connecting) {
      await this.connecting.catch(() => undefined);
    }
    return this.status;
  }

  async stop(): Promise<void> {
    this.wanted = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.connecting) await this.connecting.catch(() => undefined);
    this.disconnect();
    this.setStatus('off', null);
  }

  private makeStatus(state: MeshStatus['state'], error: string | null): MeshStatus {
    const radio = state === 'connected' ? this.store.radio : null;
    const limits: MeshLimits = this.driver?.limits ?? { channel: 0, direct: 0 };
    return { state, device: this.options.device(), radio, error, limits: { ...limits }, sendPerMinute: this.limit?.perMinute ?? this.options.sendPerMinute };
  }

  private setStatus(state: MeshStatus['state'], error: string | null): void {
    const before = this.status;
    this.status = this.makeStatus(state, error);
    if (before.state !== state || before.error !== error || before.radio?.id !== this.status.radio?.id) {
      if (state === 'error' || (state === 'no-device' && before.state === 'connected')) this.logger.warn(error ?? state);
      else if (state === 'connected') this.logger.log(`connected to ${this.status.radio?.name} (${this.status.radio?.firmware})`);
    }
    this.status$.next(this.status);
  }

  /** Closes DRIVER and adds its frames to the totals (once). */
  private retire(driver: MeshDriver | null): void {
    if (!driver) return;
    driver.close();
    if (this.retired.has(driver)) return;
    this.retired.add(driver);
    this.framesDone.in += driver.frames.in;
    this.framesDone.out += driver.frames.out;
    this.framesDone.unreadable += driver.frames.unreadable;
  }

  private disconnect(): void {
    this.retire(this.driver);
    this.driver = null;
    this.link$.connectedSince = null;
    const link = this.link;
    this.link = null;
    link?.close();
  }

  private retry(ms: number): void {
    if (!this.wanted) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, ms);
  }

  private connect(): Promise<void> {
    this.connecting ??= this.tryConnect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async tryConnect(): Promise<void> {
    if (!this.wanted) return;
    const device = this.options.device();
    const path = device ? (this.options.resolve ?? hostDevicePath)(device) : null;
    const isDevice = this.options.isDevice ?? isSerialDevice;
    if (!device || !path || !isDevice(path)) {
      this.setStatus('no-device', device ? `No radio at ${device}: plug it in.` : 'No radio is set up: plug it in and run ./install.sh.');
      this.retry(NO_DEVICE_RETRY_MS);
      return;
    }
    this.setStatus('connecting', null);
    let link: Link;
    try {
      link = await (this.options.open ?? openSerial)(path);
    } catch (err) {
      this.setStatus('error', `Can't open ${device}: ${(err as Error).message}`);
      this.retry(this.backoff());
      return;
    }
    if (!this.wanted) {
      link.close();
      return;
    }
    this.link = link;
    link.onData((b) => {
      this.link$.bytesIn += b.length;
      this.link$.lastFrameAt = now();
      this.driver?.feed(b);
    });
    link.onClose((err) => {
      if (this.link !== link) return;
      this.retire(this.driver);
      this.driver = null;
      this.link = null;
      this.link$.connectedSince = null;
      if (!this.wanted) return;
      this.setStatus('no-device', err?.message ?? 'The radio was disconnected.');
      this.retry(RETRY_MS);
    });

    const forced = this.options.firmware();
    const order: MeshFirmware[] = forced !== 'auto' ? [forced] : this.detected === 'meshcore' ? ['meshcore', 'meshtastic'] : ['meshtastic', 'meshcore'];
    for (const firmware of order) {
      if (this.link !== link) return;
      const driver = this.makeDriver(firmware, link);
      this.driver = driver;
      try {
        await driver.handshake(this.options.handshakeMs ?? HANDSHAKE_MS[firmware]);
      } catch (err) {
        this.retire(driver);
        if (this.driver === driver) this.driver = null;
        this.logger.debug?.(`${firmware}: ${(err as Error).message}`);
        continue;
      }
      if (this.link !== link || !this.wanted) return;
      this.detected = firmware;
      this.retryMs = RETRY_MS;
      this.link$.connections++;
      this.link$.connectedSince = now();
      this.setStatus('connected', null);
      return;
    }
    const tried = order.length === 2 ? 'neither Meshtastic nor MeshCore' : order[0] === 'meshtastic' ? 'not Meshtastic' : 'not MeshCore';
    this.disconnect();
    this.setStatus('error', `The device at ${device} answered as ${tried}. Check MESH_FIRMWARE and the radio's firmware (MeshCore needs its USB companion firmware).`);
    this.retry(this.backoff());
  }

  private backoff(): number {
    const ms = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
    return ms;
  }

  private makeDriver(firmware: MeshFirmware, link: Link): MeshDriver {
    const write = (b: Uint8Array) => {
      this.link$.bytesOut += b.length;
      return link.write(b);
    };
    const emit = (e: DriverEvent) => this.onDriver(e);
    return firmware === 'meshtastic' ? new MeshtasticDriver(write, emit) : new MeshCoreDriver(write, emit);
  }

  private onDriver(e: DriverEvent): void {
    switch (e.type) {
      case 'radio':
        if (this.statsOf !== e.radio.id) {
          this.statsOf = e.radio.id;
          this.radioStats = null;
          this.load = [];
        }
        this.store.setRadio(e.radio);
        if (this.status.state === 'connected') this.setStatus('connected', null);
        break;
      case 'position':
        this.store.setPosition(e.position);
        if (this.status.state === 'connected') this.setStatus('connected', null);
        break;
      case 'stats': {
        const at = now();
        this.radioStats = { ...(this.radioStats ?? EMPTY_RADIO_STATS), ...e.stats, at };
        if (e.stats.channelUtilization !== undefined || e.stats.airUtilTx !== undefined) {
          const sample = { at, channelUtilization: this.radioStats.channelUtilization, airUtilTx: this.radioStats.airUtilTx };
          // device metrics and local stats come together: one sample for both
          const last = this.load.at(-1);
          if (last && at - last.at < 60) this.load[this.load.length - 1] = sample;
          else this.load.push(sample);
          if (this.load.length > MAX_LOAD) this.load.shift();
        }
        break;
      }
      case 'channels':
        this.store.setChannels(e.channels);
        break;
      case 'node':
        this.store.upsertNode(e.node);
        break;
      case 'text':
        this.store.addReceived(e.text);
        break;
      case 'ack':
        this.store.confirm(e.ref, e.ok, e.error);
        break;
      case 'log':
        if (e.level === 'warn') this.logger.warn(e.message);
        else this.logger.log(e.message);
        break;
    }
  }

  // ---------------------------------------------------------- sending ----

  /**
   * Sends TEXT to a conversation as USER: checked (connected, a channel the
   * radio has or a node id of its firmware, the size in bytes, the rate
   * limit), stored as queued, then written to the radio after the messages
   * before it. Resolves with the queued message; its later states arrive
   * as events.
   */
  send(user: SessionUser, conversation: string, text: string): MeshMessage {
    const driver = this.driver;
    if (this.status.state !== 'connected' || !driver) throw new ServiceUnavailableException('The radio is not connected.');
    const target = targetOf(conversation);
    if (target.kind === 'channel' && !this.store.channels.some((c) => c.index === target.index)) {
      throw new NotFoundException('The radio has no such channel.');
    }
    if (target.kind === 'node' && (driver.firmware === 'meshtastic') !== target.id.startsWith('!')) {
      throw new NotFoundException('That node is not on this radio’s mesh.');
    }
    const max = target.kind === 'channel' ? driver.limits.channel : driver.limits.direct;
    const bytes = utf8Length(text);
    if (bytes > max) throw new BadRequestException(`The message is ${bytes} bytes; the radio takes at most ${max}.`);
    const wait = this.limit.wait(user.id);
    if (wait > 0) {
      throw new HttpException(
        { statusCode: 429, message: `Too many messages: the mesh can carry only ${this.limit.perMinute} a minute. Try again in ${wait} s.`, retryAfter: wait },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.limit.take(user.id);
    const msg = this.store.addSent(conversation, text, user);
    this.sending = this.sending.then(async () => {
      if (this.driver !== driver) {
        this.store.update(msg.id, 'failed', { error: 'The radio was disconnected.' });
        return;
      }
      try {
        const ref = await driver.sendText(target, text);
        this.store.update(msg.id, 'sent', { ref });
      } catch (err) {
        this.store.update(msg.id, 'failed', { error: (err as Error).message });
      }
    });
    return this.store.view(msg, user);
  }
}
