import type { MeshChannel, MeshLimits, MeshNode, MeshPosition, MeshRadio } from '../domain/mesh.dto';
import { clean, MAX_NAME, MAX_TEXT, toPosition, utf8Length, type Emit, type FrameCounts, type MeshDriver, type MeshTarget, type Write } from './driver';
import { MeshCoreFramer, meshcoreFrame } from './framing';

// The companion protocol's codes (MeshCore's companion_radio firmware;
// reference: meshcore.js by Liam Cottle, MIT).
export const CMD = { appStart: 1, sendTxt: 2, sendChannelTxt: 3, getContacts: 4, syncNext: 10, deviceQuery: 22, getChannel: 31 } as const;
export const RESP = {
  ok: 0,
  err: 1,
  contactsStart: 2,
  contact: 3,
  endOfContacts: 4,
  selfInfo: 5,
  sent: 6,
  contactMsg: 7,
  channelMsg: 8,
  noMoreMessages: 10,
  deviceInfo: 13,
  contactMsgV3: 16,
  channelMsgV3: 17,
  channelInfo: 18,
} as const;
export const PUSH = { advert: 0x80, sendConfirmed: 0x82, msgWaiting: 0x83, newAdvert: 0x8a } as const;
const ERRORS: Record<number, string> = { 1: 'unsupported command', 2: 'not found', 3: 'table full', 4: 'bad state', 5: 'file error', 6: 'illegal argument' };
const KINDS: Record<number, string> = { 1: 'chat', 2: 'repeater', 3: 'room', 4: 'sensor' };
const TXT_PLAIN = 0;
const TXT_SIGNED = 2;

/** MeshCore's longest text (MAX_TEXT_LEN, 160) less a margin; a channel's text also carries "<name>: ". */
export const TEXT_BYTES = 150;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_CONTACTS = 2000;
/** at most this many waiting messages fetched in one go */
const MAX_SYNC = 200;
/** The radio tells its own position only when asked (app start): this often. */
export const SELF_REFRESH_MS = 5 * 60_000;

/** A frame's fields, read with bounds: every read past the end throws. */
class Reader {
  private pos = 0;
  constructor(private readonly b: Buffer) {}
  get left(): number {
    return this.b.length - this.pos;
  }
  private need(n: number) {
    if (this.pos + n > this.b.length) throw new Error('frame too short');
  }
  u8(): number {
    this.need(1);
    return this.b[this.pos++];
  }
  i8(): number {
    this.need(1);
    return this.b.readInt8(this.pos++);
  }
  u32(): number {
    this.need(4);
    const v = this.b.readUInt32LE(this.pos);
    this.pos += 4;
    return v;
  }
  i32(): number {
    this.need(4);
    const v = this.b.readInt32LE(this.pos);
    this.pos += 4;
    return v;
  }
  bytes(n: number): Buffer {
    this.need(n);
    const v = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }
  skip(n: number) {
    this.bytes(n);
  }
  /** a fixed field of N bytes holding a NUL-terminated string */
  cstr(n: number): string {
    const raw = this.bytes(n);
    const end = raw.indexOf(0);
    return raw.subarray(0, end < 0 ? raw.length : end).toString('utf8');
  }
  rest(): string {
    return this.bytes(this.left).toString('utf8');
  }
}

const hex = (b: Buffer) => b.toString('hex');
const now = () => Math.floor(Date.now() / 1000);

interface Waiting {
  frames: Buffer[];
  last: (code: number) => boolean;
  resolve: (frames: Buffer[]) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * MeshCore's companion protocol over serial. Commands are answered in
 * order, one at a time (a queue here); codes from 0x80 are pushes the
 * radio sends by itself: a message is waiting, a sent message was
 * confirmed, a node advertised itself. Waiting messages are fetched one by
 * one until the radio has none left.
 */
export class MeshCoreDriver implements MeshDriver {
  readonly firmware = 'meshcore' as const;
  readonly frames: FrameCounts = { in: 0, out: 0, unreadable: 0 };
  private readonly framer = new MeshCoreFramer((f) => this.frame(f));
  private queue: Promise<unknown> = Promise.resolve();
  private waiting: Waiting | null = null;
  private name = '';
  private readonly contacts = new Map<string, MeshNode>();
  private syncing = false;
  private syncAgain = false;
  private refreshTimer: NodeJS.Timeout | null = null;
  private selfTimer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(
    private readonly write: Write,
    private readonly emit: Emit,
  ) {}

  get limits(): MeshLimits {
    return { direct: TEXT_BYTES, channel: Math.max(0, TEXT_BYTES - utf8Length(this.name) - 2) };
  }

  feed(bytes: Uint8Array): void {
    this.framer.push(bytes);
  }

  /** App start: the radio answers with who it is (SelfInfo). */
  private async self(timeoutMs = REQUEST_TIMEOUT_MS): Promise<{ publicKey: Buffer; name: string; position: MeshPosition | null }> {
    const start = Buffer.concat([Buffer.from([CMD.appStart, 1, 0, 0, 0, 0, 0, 0]), Buffer.from('outpost')]);
    const r = new Reader(await this.ask(start, (c) => c === RESP.selfInfo, timeoutMs));
    r.u8(); // code
    r.u8(); // advert type
    r.u8(); // tx power
    r.u8(); // max tx power
    const publicKey = r.bytes(32);
    // the position it advertises: its GPS's, or the one set on it; 0, 0 for none
    const position = toPosition(r.i32() / 1e6, r.i32() / 1e6);
    r.skip(3 + 1 + 4 + 4 + 1 + 1); // reserved, manual add, freq, bandwidth, sf, cr
    return { publicKey, name: clean(r.rest(), MAX_NAME), position };
  }

  async handshake(timeoutMs: number): Promise<MeshRadio> {
    const { publicKey, name, position } = await this.self(timeoutMs);
    this.name = name;
    let firmwareVersion: string | null = null;
    let model: string | null = null;
    try {
      const info = await this.ask(Buffer.from([CMD.deviceQuery, 3]), (c) => c === RESP.deviceInfo);
      // code, firmware version, 6 bytes (reserved, or newer firmware's limits and BLE pin), build date (12), model (40), version (20, newer firmware)
      const d = new Reader(info);
      d.u8();
      const ver = d.u8();
      d.skip(6);
      const built = clean(d.cstr(12), 16);
      model = clean(d.left >= 40 ? d.cstr(40) : d.rest(), MAX_NAME) || null;
      const semver = d.left >= 20 ? clean(d.cstr(20), 20) : '';
      firmwareVersion = semver || [`v${ver}`, built].filter(Boolean).join(' ');
    } catch (err) {
      this.emit({ type: 'log', level: 'warn', message: `MeshCore device query: ${(err as Error).message}` });
    }
    const radio: MeshRadio = { id: hex(publicKey.subarray(0, 6)), name: this.name || 'MeshCore', shortName: null, firmware: 'meshcore', firmwareVersion, model, position };
    this.emit({ type: 'radio', radio });
    await this.loadChannels();
    await this.loadContacts();
    void this.sync();
    this.selfTimer ??= setInterval(() => void this.refreshSelf(), SELF_REFRESH_MS);
    return radio;
  }

  /** Asks the radio where it is again (a GPS moves); a position it still has counts as new. */
  private async refreshSelf(): Promise<void> {
    try {
      const { position } = await this.self();
      if (position && !this.closed) this.emit({ type: 'position', position });
    } catch (err) {
      if (!this.closed) this.emit({ type: 'log', level: 'warn', message: `MeshCore self info: ${(err as Error).message}` });
    }
  }

  async sendText(target: MeshTarget, text: string): Promise<string | null> {
    const ts = Buffer.alloc(4);
    ts.writeUInt32LE(now());
    const body = Buffer.from(text, 'utf8');
    if (target.kind === 'channel') {
      await this.ask(Buffer.concat([Buffer.from([CMD.sendChannelTxt, TXT_PLAIN, target.index]), ts, body]), (c) => c === RESP.ok);
      // channel messages get no confirmation
      return null;
    }
    const prefix = Buffer.from(target.id, 'hex');
    if (prefix.length !== 6) throw new Error(`not a MeshCore node id: ${target.id}`);
    const sent = await this.ask(Buffer.concat([Buffer.from([CMD.sendTxt, TXT_PLAIN, 0]), ts, prefix, body]), (c) => c === RESP.sent);
    const r = new Reader(sent);
    r.u8();
    r.i8(); // 1: sent by flood, 0: by its known path
    return r.u32().toString(16);
  }

  close(): void {
    this.closed = true;
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    if (this.selfTimer) clearInterval(this.selfTimer);
    this.selfTimer = null;
    if (this.waiting) {
      clearTimeout(this.waiting.timer);
      this.waiting.reject(new Error('the radio was disconnected'));
      this.waiting = null;
    }
  }

  /** A command answered by one frame: that frame. */
  private async ask(payload: Buffer, last: (code: number) => boolean, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Buffer> {
    const frames = await this.request(payload, last, timeoutMs);
    return frames[frames.length - 1];
  }

  /** Sends a command (after the ones before it) and collects the answers until LAST says one ends it; an error answer rejects. */
  private request(payload: Buffer, last: (code: number) => boolean, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Buffer[]> {
    const run = () =>
      new Promise<Buffer[]>((resolve, reject) => {
        if (this.closed) return reject(new Error('the radio was disconnected'));
        const timer = setTimeout(() => {
          this.waiting = null;
          reject(new Error('no answer from a MeshCore radio'));
        }, timeoutMs);
        this.waiting = { frames: [], last, resolve, reject, timer };
        this.frames.out++;
        this.write(meshcoreFrame(payload)).catch((err: Error) => {
          clearTimeout(timer);
          this.waiting = null;
          reject(err);
        });
      });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private frame(f: Buffer): void {
    this.frames.in++;
    const code = f[0];
    if (code >= 0x80) {
      this.push(code, f);
      return;
    }
    const w = this.waiting;
    if (!w) {
      // an answer nobody waits for (one that came after its timeout): a message is still a message
      this.maybeMessage(code, f);
      return;
    }
    if (code === RESP.err) {
      clearTimeout(w.timer);
      this.waiting = null;
      w.reject(new Error(`the radio refused: ${ERRORS[f[1]] ?? `error ${f[1]}`}`));
      return;
    }
    if (w.frames.length < MAX_CONTACTS + 2) w.frames.push(f);
    if (w.last(code)) {
      clearTimeout(w.timer);
      this.waiting = null;
      w.resolve(w.frames);
    }
  }

  private push(code: number, f: Buffer): void {
    try {
      if (code === PUSH.msgWaiting) void this.sync();
      else if (code === PUSH.sendConfirmed) {
        const r = new Reader(f);
        r.u8();
        this.emit({ type: 'ack', ref: r.u32().toString(16), ok: true, error: null });
      } else if (code === PUSH.advert || code === PUSH.newAdvert) {
        // a node advertised itself: read the contacts again, once for a burst
        if (this.refreshTimer) clearTimeout(this.refreshTimer);
        this.refreshTimer = setTimeout(() => void this.loadContacts().catch(() => undefined), 2000);
      }
    } catch (err) {
      this.frames.unreadable++;
      this.emit({ type: 'log', level: 'warn', message: `a MeshCore push couldn't be read: ${(err as Error).message}` });
    }
  }

  private async loadChannels(): Promise<void> {
    const channels: MeshChannel[] = [];
    for (let i = 0; i < 8; i++) {
      try {
        const info = await this.ask(Buffer.from([CMD.getChannel, i]), (c) => c === RESP.channelInfo);
        const r = new Reader(info);
        r.u8();
        const index = r.u8();
        const name = clean(r.cstr(32), MAX_NAME);
        if (index === i && (name || i === 0)) channels.push({ index: i, name: name || 'Public' });
      } catch {
        // not set up (or an older firmware without channels): the primary channel is still there
        if (i === 0) channels.push({ index: 0, name: 'Public' });
        break;
      }
    }
    this.emit({ type: 'channels', channels });
  }

  private async loadContacts(): Promise<void> {
    const frames = await this.request(Buffer.from([CMD.getContacts]), (c) => c === RESP.endOfContacts, 20_000);
    for (const f of frames) {
      if (f[0] !== RESP.contact) continue;
      try {
        const node = this.contact(f);
        if (!this.contacts.has(node.id) && this.contacts.size >= MAX_CONTACTS) continue;
        this.contacts.set(node.id, node);
        this.emit({ type: 'node', node });
      } catch (err) {
        this.frames.unreadable++;
        this.emit({ type: 'log', level: 'warn', message: `a MeshCore contact couldn't be read: ${(err as Error).message}` });
      }
    }
  }

  private contact(f: Buffer): MeshNode {
    const r = new Reader(f);
    r.u8();
    const key = r.bytes(32);
    const type = r.u8();
    r.u8(); // flags
    const pathLen = r.i8();
    r.skip(64); // out path
    const name = clean(r.cstr(32), MAX_NAME);
    const lastAdvert = r.u32();
    const lat = r.i32() / 1e6;
    const lon = r.i32() / 1e6;
    const id = hex(key.subarray(0, 6));
    const located = (lat !== 0 || lon !== 0) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    return {
      id,
      name: name || id,
      shortName: null,
      lastHeard: lastAdvert || null,
      snr: null,
      hops: pathLen >= 0 ? pathLen : null,
      battery: null,
      latitude: located ? lat : null,
      longitude: located ? lon : null,
      kind: KINDS[type] ?? null,
    };
  }

  /** Fetches the waiting messages one by one until the radio has none left. */
  private async sync(): Promise<void> {
    if (this.syncing) {
      this.syncAgain = true;
      return;
    }
    this.syncing = true;
    try {
      do {
        this.syncAgain = false;
        for (let i = 0; i < MAX_SYNC; i++) {
          const f = await this.ask(Buffer.from([CMD.syncNext]), (c) => c !== RESP.ok);
          if ( f[0] === RESP.noMoreMessages) break;
          this.maybeMessage(f[0], f);
        }
      } while (this.syncAgain && !this.closed);
    } catch (err) {
      if (!this.closed) this.emit({ type: 'log', level: 'warn', message: `fetching MeshCore messages: ${(err as Error).message}` });
    } finally {
      this.syncing = false;
    }
  }

  private maybeMessage(code: number, f: Buffer): void {
    const v3 = code === RESP.contactMsgV3 || code === RESP.channelMsgV3;
    const direct = code === RESP.contactMsg || code === RESP.contactMsgV3;
    if (!v3 && code !== RESP.contactMsg && code !== RESP.channelMsg) return;
    try {
      const r = new Reader(f);
      r.u8();
      let snr: number | null = null;
      if (v3) {
        snr = r.i8() / 4;
        r.skip(2);
      }
      if (direct) {
        const id = hex(r.bytes(6));
        const pathLen = r.u8();
        const type = r.u8();
        r.u32(); // the sender's clock
        if (type === TXT_SIGNED) r.skip(4);
        else if (type !== TXT_PLAIN) return;
        const text = clean(r.rest(), MAX_TEXT);
        if (!text) return;
        const contact = this.contacts.get(id);
        this.emit({
          type: 'text',
          text: { target: { kind: 'node', id }, from: id, fromName: contact?.name ?? null, text, snr, hops: pathLen === 0xff ? 0 : pathLen },
        });
      } else {
        const index = r.i8();
        const pathLen = r.u8();
        const type = r.u8();
        r.u32();
        if (type !== TXT_PLAIN || index < 0 || index > 7) return;
        const raw = clean(r.rest(), MAX_TEXT);
        // a channel's text is "<sender's name>: <text>"
        const sep = raw.indexOf(': ');
        const fromName = sep > 0 && sep <= MAX_NAME ? raw.slice(0, sep) : null;
        const text = fromName ? raw.slice(sep + 2) : raw;
        if (!text) return;
        this.emit({ type: 'text', text: { target: { kind: 'channel', index }, from: null, fromName, text, snr, hops: pathLen === 0xff ? 0 : pathLen } });
      }
    } catch (err) {
      this.frames.unreadable++;
      this.emit({ type: 'log', level: 'warn', message: `a MeshCore message couldn't be read: ${(err as Error).message}` });
    }
  }
}
