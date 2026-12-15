/**
 * The two firmwares' serial framing. Both put a marker and a length before
 * each frame; anything else on the line (Meshtastic's debug log, noise
 * after plugging in) is skipped byte by byte until a marker comes. A frame
 * longer than the firmware's maximum is not a frame: its marker is skipped
 * too. The buffer is bounded, so a stream of junk can't grow it.
 */

const MAX_BUFFER = 64 * 1024;

abstract class Framer {
  private buf: Buffer = Buffer.alloc(0);

  constructor(private readonly onFrame: (frame: Buffer) => void) {}

  /** HEADER bytes, then the length LEN (null while the header can't be a frame's) */
  protected abstract readonly headerLength: number;
  protected abstract length(header: Buffer): number | null;

  push(bytes: Uint8Array): void {
    this.buf = this.buf.length ? Buffer.concat([this.buf, bytes]) : Buffer.from(bytes);
    if (this.buf.length > MAX_BUFFER) this.buf = this.buf.subarray(this.buf.length - MAX_BUFFER);
    for (;;) {
      if (this.buf.length < this.headerLength) return;
      const len = this.length(this.buf.subarray(0, this.headerLength));
      if (len === null) {
        this.buf = this.buf.subarray(1);
        continue;
      }
      const total = this.headerLength + len;
      if (this.buf.length < total) return;
      const frame = Buffer.from(this.buf.subarray(this.headerLength, total));
      this.buf = this.buf.subarray(total);
      this.onFrame(frame);
    }
  }
}

/** Meshtastic: 0x94 0xC3, a 16-bit big-endian length, a FromRadio protobuf. */
export const MESHTASTIC_START1 = 0x94;
export const MESHTASTIC_START2 = 0xc3;
export const MESHTASTIC_MAX_FRAME = 512;

export class MeshtasticFramer extends Framer {
  protected readonly headerLength = 4;
  protected length(h: Buffer): number | null {
    if (h[0] !== MESHTASTIC_START1 || h[1] !== MESHTASTIC_START2) return null;
    const len = h.readUInt16BE(2);
    return len > 0 && len <= MESHTASTIC_MAX_FRAME ? len : null;
  }
}

export function meshtasticFrame(payload: Uint8Array): Buffer {
  if (payload.length > MESHTASTIC_MAX_FRAME) throw new Error('frame too long');
  const h = Buffer.from([MESHTASTIC_START1, MESHTASTIC_START2, 0, 0]);
  h.writeUInt16BE(payload.length, 2);
  return Buffer.concat([h, payload]);
}

/** MeshCore's companion protocol: '>' from the radio ('<' to it), a 16-bit little-endian length, the frame. */
export const MESHCORE_FROM_RADIO = 0x3e;
export const MESHCORE_TO_RADIO = 0x3c;
export const MESHCORE_MAX_FRAME = 300;

export class MeshCoreFramer extends Framer {
  protected readonly headerLength = 3;
  protected length(h: Buffer): number | null {
    if (h[0] !== MESHCORE_FROM_RADIO) return null;
    const len = h.readUInt16LE(1);
    return len > 0 && len <= MESHCORE_MAX_FRAME ? len : null;
  }
}

export function meshcoreFrame(payload: Uint8Array): Buffer {
  if (payload.length > MESHCORE_MAX_FRAME) throw new Error('frame too long');
  const h = Buffer.from([MESHCORE_TO_RADIO, 0, 0]);
  h.writeUInt16LE(payload.length, 1);
  return Buffer.concat([h, payload]);
}
