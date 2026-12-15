import { create, fromBinary, toBinary } from '@bufbuild/protobuf';
import { Channel, Config, Mesh, Portnums, Telemetry } from '@meshtastic/protobufs';
import { randomInt } from 'node:crypto';
import type { MeshChannel, MeshLimits, MeshNode, MeshPosition, MeshRadio } from '../domain/mesh.dto';
import { clean, defined, MAX_NAME, MAX_TEXT, round, stat, toPosition, type Emit, type FrameCounts, type MeshDriver, type MeshTarget, type RadioStatsUpdate, type Write } from './driver';
import { MeshtasticFramer, meshtasticFrame, MESHTASTIC_START2 } from './framing';

/** To everyone on a channel. */
export const BROADCAST = 0xffffffff;
/** The official apps' limit for a text, in bytes (a packet's payload is at most 233). */
export const TEXT_BYTES = 200;
/** The serial API drops a client it hasn't heard from for 15 minutes. */
const HEARTBEAT_MS = 5 * 60_000;
const MAX_NODES = 2000;
const MAX_PENDING = 200;

export const nodeId = (num: number) => `!${(num >>> 0).toString(16).padStart(8, '0')}`;

export function nodeNum(id: string): number {
  const m = /^!([0-9a-f]{8})$/.exec(id);
  if (!m) throw new Error(`not a Meshtastic node id: ${id}`);
  return parseInt(m[1], 16);
}

const enumName = (e: Record<number, string>, v: number | undefined): string | null => (v === undefined ? null : (e[v] ?? null));

/**
 * Meshtastic over its serial API: wake the radio, ask for its
 * configuration (want_config_id) and collect what it sends (my node, the
 * node database, metadata, channels) until it answers with the same id.
 * Texts are MeshPackets on port TEXT_MESSAGE_APP; their acks come back as
 * ROUTING_APP packets naming the text's packet id.
 */
export class MeshtasticDriver implements MeshDriver {
  readonly firmware = 'meshtastic' as const;
  readonly limits: MeshLimits = { channel: TEXT_BYTES, direct: TEXT_BYTES };
  private readonly framer = new MeshtasticFramer((f) => this.frame(f));
  readonly frames: FrameCounts = { in: 0, out: 0, unreadable: 0 };
  private myNum: number | null = null;
  private firmwareVersion: string | null = null;
  private model: string | null = null;
  private channels: MeshChannel[] = [];
  private readonly nodes = new Map<number, MeshNode>();
  /** packet ids of texts sent, waiting for their ack */
  private readonly pending = new Set<number>();
  private configId = 0;
  private configured: ((radio: MeshRadio) => void) | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  /** the radio's own position, the last it reported */
  private myPosition: MeshPosition | null = null;
  /** the first configuration is complete: changes are reported as events */
  private ready = false;

  constructor(
    private readonly write: Write,
    private readonly emit: Emit,
  ) {}

  feed(bytes: Uint8Array): void {
    this.framer.push(bytes);
  }

  async handshake(timeoutMs: number): Promise<MeshRadio> {
    // wake the radio's serial API (what the official clients send first)
    await this.write(Buffer.alloc(32, MESHTASTIC_START2));
    await new Promise((r) => setTimeout(r, 100));
    const radio = new Promise<MeshRadio>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.configured = null;
        reject(new Error('no answer from a Meshtastic radio'));
      }, timeoutMs);
      this.configured = (r) => {
        clearTimeout(timer);
        resolve(r);
      };
    });
    await this.requestConfig();
    const r = await radio;
    this.heartbeat ??= setInterval(() => {
      void this.send({ case: 'heartbeat', value: create(Mesh.HeartbeatSchema) }).catch(() => undefined);
    }, HEARTBEAT_MS);
    return r;
  }

  private requestConfig(): Promise<void> {
    this.configId = randomInt(1, 0x7fffffff);
    return this.send({ case: 'wantConfigId', value: this.configId });
  }

  async sendText(target: MeshTarget, text: string): Promise<string> {
    const id = randomInt(1, 0x7fffffff);
    const packet = create(Mesh.MeshPacketSchema, {
      to: target.kind === 'channel' ? BROADCAST : nodeNum(target.id),
      channel: target.kind === 'channel' ? target.index : 0,
      id,
      wantAck: true,
      payloadVariant: {
        case: 'decoded',
        value: create(Mesh.DataSchema, { portnum: Portnums.PortNum.TEXT_MESSAGE_APP, payload: new TextEncoder().encode(text) }),
      },
    });
    if (this.pending.size >= MAX_PENDING) this.pending.delete(this.pending.values().next().value!);
    this.pending.add(id);
    await this.send({ case: 'packet', value: packet });
    return String(id);
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.configured = null;
  }

  private send(variant: Mesh.ToRadio['payloadVariant']): Promise<void> {
    const msg = create(Mesh.ToRadioSchema, { payloadVariant: variant });
    this.frames.out++;
    return this.write(meshtasticFrame(toBinary(Mesh.ToRadioSchema, msg)));
  }

  private frame(bytes: Buffer): void {
    let msg: Mesh.FromRadio;
    this.frames.in++;
    try {
      msg = fromBinary(Mesh.FromRadioSchema, bytes);
    } catch (err) {
      this.frames.unreadable++;
      this.emit({ type: 'log', level: 'warn', message: `a frame that isn't Meshtastic's: ${(err as Error).message}` });
      return;
    }
    const v = msg.payloadVariant;
    switch (v.case) {
      case 'myInfo':
        this.myNum = v.value.myNodeNum >>> 0;
        break;
      case 'metadata':
        this.firmwareVersion = clean(v.value.firmwareVersion, MAX_NAME) || null;
        this.model = enumName(Mesh.HardwareModel, v.value.hwModel);
        break;
      case 'nodeInfo':
        this.nodeInfo(v.value);
        break;
      case 'channel':
        this.channel(v.value);
        break;
      case 'configCompleteId':
        if (v.value === this.configId) this.complete();
        break;
      case 'packet':
        this.packet(v.value);
        break;
      case 'queueStatus':
        this.stats({ queueFree: stat(v.value.free, 0, 1000), queueMax: stat(v.value.maxlen, 0, 1000) });
        break;
      case 'rebooted':
        this.emit({ type: 'log', level: 'log', message: 'the radio restarted; reading its configuration again' });
        void this.requestConfig().catch(() => undefined);
        break;
      default:
        break;
    }
  }

  private complete(): void {
    const me = this.myNum === null ? undefined : this.nodes.get(this.myNum);
    const radio: MeshRadio = {
      id: this.myNum === null ? '!00000000' : nodeId(this.myNum),
      name: me?.name || (this.myNum === null ? 'Meshtastic' : nodeId(this.myNum)),
      shortName: me?.shortName ?? null,
      firmware: 'meshtastic',
      firmwareVersion: this.firmwareVersion,
      model: this.model,
      position: this.myPosition ? { ...this.myPosition } : null,
    };
    this.ready = true;
    this.emit({ type: 'radio', radio });
    this.emit({ type: 'channels', channels: [...this.channels] });
    const done = this.configured;
    this.configured = null;
    done?.(radio);
  }

  private stats(update: RadioStatsUpdate): void {
    const known = defined(update);
    if (Object.keys(known).length > 0) this.emit({ type: 'stats', stats: known });
  }

  private channel(c: Channel.Channel): void {
    const index = c.index;
    if (!Number.isInteger(index) || index < 0 || index > 7) return;
    this.channels = this.channels.filter((x) => x.index !== index);
    if (c.role !== Channel.Channel_Role.DISABLED) this.channels.push({ index, name: clean(c.settings?.name ?? '', MAX_NAME) });
    this.channels.sort((a, b) => a.index - b.index);
    // a change after the configuration (the radio's settings changed)
    if (!this.configured) this.emit({ type: 'channels', channels: [...this.channels] });
  }

  private node(num: number): MeshNode {
    let n = this.nodes.get(num);
    if (!n) {
      if (this.nodes.size >= MAX_NODES) this.nodes.delete(this.nodes.keys().next().value!);
      n = { id: nodeId(num), name: nodeId(num), shortName: null, lastHeard: null, snr: null, hops: null, battery: null, latitude: null, longitude: null, kind: null };
      this.nodes.set(num, n);
    }
    return n;
  }

  private user(n: MeshNode, u: Mesh.User): void {
    n.name = clean(u.longName, MAX_NAME) || n.id;
    n.shortName = clean(u.shortName, 8) || null;
    n.kind = enumName(Config.Config_DeviceConfig_Role, u.role);
  }

  private position(n: MeshNode, p: Mesh.Position): void {
    if (p.latitudeI === undefined || p.longitudeI === undefined) return;
    const pos = toPosition(p.latitudeI / 1e7, p.longitudeI / 1e7, p.time || undefined);
    if (!pos) return;
    n.latitude = pos.latitude;
    n.longitude = pos.longitude;
    if (this.myNum !== null && n.id === nodeId(this.myNum)) {
      this.myPosition = pos;
      if (this.ready) this.emit({ type: 'position', position: { ...pos } });
    }
  }

  private nodeInfo(info: Mesh.NodeInfo): void {
    const n = this.node(info.num >>> 0);
    if (info.user) this.user(n, info.user);
    if (info.position) this.position(n, info.position);
    if (info.lastHeard) n.lastHeard = info.lastHeard;
    if (Number.isFinite(info.snr) && info.snr !== 0) n.snr = info.snr;
    if (info.hopsAway !== undefined) n.hops = info.hopsAway;
    const battery = info.deviceMetrics?.batteryLevel;
    if (battery !== undefined && battery > 0) n.battery = Math.min(battery, 100);
    if (info.deviceMetrics && info.num >>> 0 === this.myNum) this.stats(deviceStats(info.deviceMetrics));
    // the radio itself is not a node heard on the mesh (its NodeInfo comes before the radio is known)
    if (info.num >>> 0 !== this.myNum) this.emit({ type: 'node', node: { ...n } });
  }

  private packet(p: Mesh.MeshPacket): void {
    const from = p.from >>> 0;
    const to = p.to >>> 0;
    const hops = p.hopStart > 0 && p.hopStart >= p.hopLimit ? p.hopStart - p.hopLimit : null;
    const snr = Number.isFinite(p.rxSnr) && p.rxSnr !== 0 ? p.rxSnr : null;
    if (from && from !== this.myNum) {
      const n = this.node(from);
      n.lastHeard = Math.floor(Date.now() / 1000);
      if (snr !== null) n.snr = snr;
      if (hops !== null) n.hops = hops;
    }
    if (p.payloadVariant.case !== 'decoded') {
      if (from && from !== this.myNum) this.emit({ type: 'node', node: { ...this.node(from) } });
      return;
    }
    const data = p.payloadVariant.value;
    try {
      switch (data.portnum) {
        case Portnums.PortNum.TEXT_MESSAGE_APP: {
          const text = clean(new TextDecoder().decode(data.payload), MAX_TEXT);
          if (!text) break;
          let target: MeshTarget | null = null;
          if (to === BROADCAST) target = { kind: 'channel', index: p.channel };
          else if (to === this.myNum && from) target = { kind: 'node', id: nodeId(from) };
          if (!target || (target.kind === 'channel' && (p.channel < 0 || p.channel > 7))) break;
          this.emit({ type: 'text', text: { target, from: from ? nodeId(from) : null, fromName: null, text, snr, hops } });
          break;
        }
        case Portnums.PortNum.ROUTING_APP: {
          const id = data.requestId >>> 0;
          if (!this.pending.has(id)) break;
          const r = fromBinary(Mesh.RoutingSchema, data.payload);
          const err = r.variant.case === 'errorReason' ? r.variant.value : 0;
          this.pending.delete(id);
          this.emit({ type: 'ack', ref: String(id), ok: err === 0, error: err === 0 ? null : (enumName(Mesh.Routing_Error, err) ?? `error ${err}`) });
          break;
        }
        case Portnums.PortNum.NODEINFO_APP:
          if (from) this.user(this.node(from), fromBinary(Mesh.UserSchema, data.payload));
          break;
        case Portnums.PortNum.TELEMETRY_APP: {
          const t = fromBinary(Telemetry.TelemetrySchema, data.payload).variant;
          const who = from || this.myNum;
          if (who === this.myNum) {
            // the radio about itself: what it sends the app every telemetry interval
            if (t.case === 'deviceMetrics') this.stats(deviceStats(t.value));
            else if (t.case === 'localStats') this.stats(localStats(t.value));
          } else if (who && t.case === 'deviceMetrics') {
            const level = stat(t.value.batteryLevel, 1, 101);
            if (level !== undefined) this.node(who).battery = Math.min(level, 100);
          }
          break;
        }
        case Portnums.PortNum.POSITION_APP: {
          // from 0: sent by the radio itself, like its own number
          const who = from || this.myNum;
          if (who) this.position(this.node(who), fromBinary(Mesh.PositionSchema, data.payload));
          break;
        }
        default:
          break;
      }
    } catch (err) {
      this.emit({ type: 'log', level: 'warn', message: `a packet from ${nodeId(from)} couldn't be read: ${(err as Error).message}` });
    }
    if (from && from !== this.myNum) this.emit({ type: 'node', node: { ...this.node(from) } });
  }
}

const MAX_COUNT = 2 ** 32;

/** Device metrics (its own, from NodeInfo or telemetry): the values in range. */
function deviceStats(m: Telemetry.DeviceMetrics): RadioStatsUpdate {
  return {
    // 0: not measured (a board without a battery sensor)
    batteryLevel: stat(m.batteryLevel, 1, 101),
    voltage: round(stat(m.voltage, 0.1, 30), 3),
    channelUtilization: round(stat(m.channelUtilization, 0, 100), 2),
    airUtilTx: round(stat(m.airUtilTx, 0, 100), 2),
    uptimeSeconds: stat(m.uptimeSeconds, 0, MAX_COUNT),
  };
}

/** Local stats: the radio's counters since it started. */
function localStats(m: Telemetry.LocalStats): RadioStatsUpdate {
  return {
    uptimeSeconds: stat(m.uptimeSeconds, 0, MAX_COUNT),
    channelUtilization: round(stat(m.channelUtilization, 0, 100), 2),
    airUtilTx: round(stat(m.airUtilTx, 0, 100), 2),
    packetsTx: stat(m.numPacketsTx, 0, MAX_COUNT),
    packetsRx: stat(m.numPacketsRx, 0, MAX_COUNT),
    packetsRxBad: stat(m.numPacketsRxBad, 0, MAX_COUNT),
    packetsRxDupe: stat(m.numRxDupe, 0, MAX_COUNT),
    packetsRelayed: stat(m.numTxRelay, 0, MAX_COUNT),
    relaysCanceled: stat(m.numTxRelayCanceled, 0, MAX_COUNT),
    packetsTxDropped: stat(m.numTxDropped, 0, MAX_COUNT),
    nodesOnline: stat(m.numOnlineNodes, 0, 100_000),
    nodesTotal: stat(m.numTotalNodes, 0, 100_000),
    // 0: not measured (radios that can't)
    noiseFloor: m.noiseFloor ? stat(m.noiseFloor, -200, 0) : undefined,
    heapFreeBytes: m.heapTotalBytes ? stat(m.heapFreeBytes, 0, MAX_COUNT) : undefined,
    heapTotalBytes: m.heapTotalBytes ? stat(m.heapTotalBytes, 1, MAX_COUNT) : undefined,
  };
}
