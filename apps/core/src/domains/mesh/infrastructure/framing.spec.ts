import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MeshCoreFramer, meshcoreFrame, MeshtasticFramer, meshtasticFrame, MESHTASTIC_MAX_FRAME } from './framing';

test('Meshtastic frames are found between debug text, across chunks', () => {
  const frames: string[] = [];
  const f = new MeshtasticFramer((b) => frames.push(b.toString()));
  const a = meshtasticFrame(Buffer.from('hello'));
  const b = meshtasticFrame(Buffer.from('world'));
  const line = Buffer.concat([Buffer.from('INFO | booting\r\n'), a, Buffer.from([0x94, 0x00]), b]);
  for (const byte of line) f.push(Buffer.from([byte]));
  assert.deepEqual(frames, ['hello', 'world']);
});

test('a Meshtastic length over the maximum is not a frame: its marker is skipped', () => {
  const frames: Buffer[] = [];
  const f = new MeshtasticFramer((b) => frames.push(b));
  const bogus = Buffer.from([0x94, 0xc3, 0xff, 0xff]);
  f.push(Buffer.concat([bogus, meshtasticFrame(Buffer.from('ok'))]));
  assert.equal(frames.length, 1);
  assert.equal(frames[0].toString(), 'ok');
  assert.throws(() => meshtasticFrame(Buffer.alloc(MESHTASTIC_MAX_FRAME + 1)));
});

test('MeshCore frames: only those from the radio, little-endian length', () => {
  const frames: string[] = [];
  const f = new MeshCoreFramer((b) => frames.push(b.toString()));
  const fromRadio = Buffer.concat([Buffer.from([0x3e, 3, 0]), Buffer.from('abc')]);
  // our own frames ('<') echoed back are not the radio's
  f.push(Buffer.concat([meshcoreFrame(Buffer.from('xyz')), Buffer.from('junk'), fromRadio]));
  assert.deepEqual(frames, ['abc']);
});

test('a stream of junk does not grow the buffer without bound', () => {
  const f = new MeshCoreFramer(() => undefined);
  // a header that promises a frame that never ends: the marker stays, the buffer is capped
  f.push(Buffer.from([0x3e, 0x2c, 0x01]));
  for (let i = 0; i < 200; i++) f.push(Buffer.alloc(1024, 0x41));
  const buf = (f as unknown as { buf: Buffer }).buf;
  assert.ok(buf.length <= 64 * 1024);
});
