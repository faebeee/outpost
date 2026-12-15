// Fake radios for the mesh tests: each speaks its firmware's serial
// protocol over a Link, from the bytes up. (A .spec file, so the build
// leaves it out; it has a test of its own.)
import { create, fromBinary, toBinary } from '@bufbuild/protobuf';
import { Channel, Mesh, Portnums } from '@meshtastic/protobufs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Link } from './serial-port';
import { MeshtasticFramer, meshtasticFrame } from './framing';
import { CMD, PUSH, RESP } from './meshcore.driver';

/** A Link whose other end is a fake radio. */
export class FakeLink implements Link {
  private dataCb: ((b: Buffer) => void) | null = null;
  private closeCbs: ((err: Error | null) => void)[] = [];
  closed = false;
  constructor(private readonly radio: { receive(b: Uint8Array): void; attach(send: (b: Uint8Array) => void): void }) {
    radio.attach((b) => setImmediate(() => !this.closed && this.dataCb?.(Buffer.from(b))));
  }
  async write(bytes: Uint8Array): Promise<void> {
    if (this.closed) throw new Error('closed');
    this.radio.receive(bytes);
  }
  onData(cb: (b: Buffer) => void): void {
    this.dataCb = cb;
  }
  onClose(cb: (err: Error | null) => void): void {
    this.closeCbs.push(cb);
  }
  close(): void {
    this.unplug(null);
  }
  /** the radio goes away */
  unplug(err: Error | null = new Error('the radio was disconnected')): void {
    if (this.closed) return;
    this.closed = true;
    for (const cb of this.closeCbs) cb(err);
  }
}

export const ME = 0xa1b2c3d4;
/** when the fake Meshtastic radio's own GPS fix was taken */
export const FIX_TIME = 1_790_000_000;
export const OTHER = 0x0badcafe;

/** A Meshtastic radio: answers want_config_id, acks what it is sent. */
export class FakeMeshtastic {
  private send: (b: Uint8Array) => void = () => undefined;
  private readonly framer = new MeshtasticFramer((f) => this.toRadio(f));
  readonly sent: Mesh.MeshPacket[] = [];
  /** ack sent packets by itself */
  autoAck = true;
  attach(send: (b: Uint8Array) => void) {
    this.send = send;
  }
  receive(bytes: Uint8Array) {
    // the client's wake bytes are 0xC3s: no frame marker, skipped by the framer
    this.framer.push(bytes);
  }
  from(variant: Mesh.FromRadio['payloadVariant']) {
    this.send(meshtasticFrame(toBinary(Mesh.FromRadioSchema, create(Mesh.FromRadioSchema, { payloadVariant: variant }))));
  }
  /** raw bytes on the line (a debug log line) */
  raw(b: Uint8Array) {
    this.send(b);
  }
  packet(p: { from: number; to: number; channel?: number; rxSnr?: number; hopStart?: number; hopLimit?: number; portnum: Portnums.PortNum; payload: Uint8Array; requestId?: number }) {
    const { portnum, payload, requestId, ...rest } = p;
    this.from({
      case: 'packet',
      value: create(Mesh.MeshPacketSchema, {
        ...rest,
        payloadVariant: { case: 'decoded', value: create(Mesh.DataSchema, { portnum, payload, requestId: requestId ?? 0 }) },
      }),
    });
  }
  text(text: string, o: { from?: number; to?: number; channel?: number } = {}) {
    this.packet({ from: o.from ?? OTHER, to: o.to ?? 0xffffffff, channel: o.channel ?? 0, rxSnr: 6.5, hopStart: 3, hopLimit: 2, portnum: Portnums.PortNum.TEXT_MESSAGE_APP, payload: new TextEncoder().encode(text) });
  }
  ack(id: number, error = 0) {
    const routing = toBinary(Mesh.RoutingSchema, create(Mesh.RoutingSchema, { variant: { case: 'errorReason', value: error } }));
    this.packet({ from: ME, to: ME, portnum: Portnums.PortNum.ROUTING_APP, payload: routing, requestId: id });
  }
  private toRadio(f: Buffer) {
    const msg = fromBinary(Mesh.ToRadioSchema, f);
    const v = msg.payloadVariant;
    if (v.case === 'wantConfigId') {
      this.raw(Buffer.from('DEBUG | 12:00:00 booted\r\n'));
      this.from({ case: 'myInfo', value: create(Mesh.MyNodeInfoSchema, { myNodeNum: ME }) });
      this.from({ case: 'metadata', value: create(Mesh.DeviceMetadataSchema, { firmwareVersion: '2.6.11', hwModel: Mesh.HardwareModel.HELTEC_V3 }) });
      this.from({
        case: 'nodeInfo',
        value: create(Mesh.NodeInfoSchema, {
          num: ME,
          user: create(Mesh.UserSchema, { longName: 'Base camp', shortName: 'BASE' }),
          position: create(Mesh.PositionSchema, { latitudeI: 469_500_000, longitudeI: 74_400_000, time: FIX_TIME }),
        }),
      });
      this.from({
        case: 'nodeInfo',
        value: create(Mesh.NodeInfoSchema, { num: OTHER, lastHeard: 1_700_000_000, hopsAway: 1, user: create(Mesh.UserSchema, { longName: 'Hilltop', shortName: 'HILL' }) }),
      });
      this.from({ case: 'channel', value: create(Channel.ChannelSchema, { index: 0, role: Channel.Channel_Role.PRIMARY, settings: create(Channel.ChannelSettingsSchema, { name: '' }) }) });
      this.from({ case: 'channel', value: create(Channel.ChannelSchema, { index: 1, role: Channel.Channel_Role.SECONDARY, settings: create(Channel.ChannelSettingsSchema, { name: 'ops' }) }) });
      this.from({ case: 'channel', value: create(Channel.ChannelSchema, { index: 2, role: Channel.Channel_Role.DISABLED }) });
      this.from({ case: 'configCompleteId', value: v.value });
    } else if (v.case === 'packet') {
      this.sent.push(v.value);
      if (this.autoAck) setTimeout(() => this.ack(v.value.id), 5);
    }
  }
}

/** A MeshCore radio running the USB companion firmware. */
export class FakeMeshCore {
  private send: (b: Uint8Array) => void = () => undefined;
  private buf = Buffer.alloc(0);
  readonly publicKey = Buffer.from('c0ffee11223344556677889900aabbccddeeff00112233445566778899aabbcc', 'hex');
  readonly contactKey = Buffer.from('abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789', 'hex');
  /** frames waiting for CMD_SYNC_NEXT_MESSAGE */
  readonly inbox: Buffer[] = [];
  readonly sentTexts: { channel: number | null; to: string | null; text: string }[] = [];
  /** the position it advertises, in millionths of a degree (0, 0: none) */
  position: [number, number] = [46_950_000, 7_440_000];
  attach(send: (b: Uint8Array) => void) {
    this.send = send;
  }
  private reply(payload: Buffer) {
    const h = Buffer.from([0x3e, 0, 0]);
    h.writeUInt16LE(payload.length, 1);
    this.send(Buffer.concat([h, payload]));
  }
  push(payload: Buffer) {
    this.reply(payload);
  }
  receive(bytes: Uint8Array) {
    this.buf = Buffer.concat([this.buf, bytes]);
    while (this.buf.length >= 3) {
      if (this.buf[0] !== 0x3c) {
        // e.g. Meshtastic's wake bytes during autodetect: not ours
        this.buf = this.buf.subarray(1);
        continue;
      }
      const len = this.buf.readUInt16LE(1);
      if (this.buf.length < 3 + len) return;
      const f = this.buf.subarray(3, 3 + len);
      this.buf = this.buf.subarray(3 + len);
      this.command(Buffer.from(f));
    }
  }
  /** a message waits; the radio says so */
  queueChannelText(text: string, index = 0) {
    const f = Buffer.alloc(1 + 3 + 1 + 1 + 1 + 4);
    f[0] = RESP.channelMsgV3;
    f.writeInt8(24, 1); // snr 6 dB
    f.writeInt8(index, 4);
    f[5] = 2; // hops
    f[6] = 0; // plain
    f.writeUInt32LE(1_700_000_000, 7);
    this.inbox.push(Buffer.concat([f, Buffer.from(text)]));
    this.push(Buffer.from([PUSH.msgWaiting]));
  }
  queueDirectText(text: string) {
    const f = Buffer.alloc(1 + 3 + 6 + 1 + 1 + 4);
    f[0] = RESP.contactMsgV3;
    f.writeInt8(-8, 1);
    this.contactKey.copy(f, 4, 0, 6);
    f[10] = 0xff; // direct
    f[11] = 0;
    f.writeUInt32LE(1_700_000_000, 12);
    this.inbox.push(Buffer.concat([f, Buffer.from(text)]));
    this.push(Buffer.from([PUSH.msgWaiting]));
  }
  private command(f: Buffer) {
    switch (f[0]) {
      case CMD.appStart: {
        const self = Buffer.alloc(1 + 3 + 32 + 4 + 4 + 3 + 1 + 4 + 4 + 1 + 1);
        self[0] = RESP.selfInfo;
        self[1] = 1;
        this.publicKey.copy(self, 4);
        self.writeInt32LE(this.position[0], 36);
        self.writeInt32LE(this.position[1], 40);
        this.reply(Buffer.concat([self, Buffer.from('Valley')]));
        break;
      }
      case CMD.deviceQuery: {
        const info = Buffer.alloc(1 + 1 + 6 + 12 + 40 + 20);
        info[0] = RESP.deviceInfo;
        info[1] = 8;
        info.write('1 Dec 2026', 8);
        info.write('Heltec V3', 20);
        info.write('v1.11.0', 60);
        this.reply(info);
        break;
      }
      case CMD.getChannel: {
        if (f[1] > 1) {
          this.reply(Buffer.from([RESP.err, 2]));
          break;
        }
        const c = Buffer.alloc(1 + 1 + 32 + 16);
        c[0] = RESP.channelInfo;
        c[1] = f[1];
        c.write(f[1] === 0 ? 'Public' : 'Rescue', 2);
        this.reply(c);
        break;
      }
      case CMD.getContacts: {
        const start = Buffer.alloc(5);
        start[0] = RESP.contactsStart;
        start.writeUInt32LE(1, 1);
        this.reply(start);
        const c = Buffer.alloc(1 + 32 + 1 + 1 + 1 + 64 + 32 + 4 + 4 + 4 + 4);
        c[0] = RESP.contact;
        this.contactKey.copy(c, 1);
        c[33] = 1; // chat
        c.writeInt8(2, 35); // two hops
        c.write('Ridge', 100);
        c.writeUInt32LE(1_700_000_000, 132);
        c.writeInt32LE(46_948_000, 136);
        c.writeInt32LE(7_447_000, 140);
        this.reply(c);
        const end = Buffer.alloc(5);
        end[0] = RESP.endOfContacts;
        this.reply(end);
        break;
      }
      case CMD.syncNext:
        this.reply(this.inbox.shift() ?? Buffer.from([RESP.noMoreMessages]));
        break;
      case CMD.sendChannelTxt:
        this.sentTexts.push({ channel: f[2], to: null, text: f.subarray(7).toString() });
        this.reply(Buffer.from([RESP.ok]));
        break;
      case CMD.sendTxt: {
        this.sentTexts.push({ channel: null, to: f.subarray(7, 13).toString('hex'), text: f.subarray(13).toString() });
        const sent = Buffer.alloc(10);
        sent[0] = RESP.sent;
        sent.writeUInt32LE(0xdeadbeef, 2);
        sent.writeUInt32LE(3000, 6);
        this.reply(sent);
        setTimeout(() => {
          const confirm = Buffer.alloc(9);
          confirm[0] = PUSH.sendConfirmed;
          confirm.writeUInt32LE(0xdeadbeef, 1);
          this.push(confirm);
        }, 5);
        break;
      }
      default:
        this.reply(Buffer.from([RESP.err, 1]));
    }
  }
}

test('the fake radios frame their answers', async () => {
  const radio = new FakeMeshCore();
  const link = new FakeLink(radio);
  const got: Buffer[] = [];
  link.onData((b) => got.push(b));
  await link.write(Buffer.from([0x3c, 1, 0, CMD.syncNext]));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([...got[0]], [0x3e, 1, 0, RESP.noMoreMessages]);
});
