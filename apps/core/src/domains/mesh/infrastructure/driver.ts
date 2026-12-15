import type { MeshChannel, MeshFirmware, MeshLimits, MeshNode, MeshPosition, MeshRadio, MeshRadioStats } from '../domain/mesh.dto';

/** Where a text goes: a channel by index, or a node by id. */
export type MeshTarget = { kind: 'channel'; index: number } | { kind: 'node'; id: string };

/** A text the radio received. */
export interface ReceivedText {
  target: MeshTarget;
  /** the sender's node id, null when the firmware gives only a name (MeshCore channels) */
  from: string | null;
  /** the sender's name when the firmware gives one with the text */
  fromName: string | null;
  text: string;
  snr: number | null;
  hops: number | null;
}

/** What a driver reports, in the order it learns it. */
export type DriverEvent =
  | { type: 'radio'; radio: MeshRadio }
  | { type: 'channels'; channels: MeshChannel[] }
  | { type: 'node'; node: MeshNode }
  /** the radio's own position changed (after the handshake; the handshake's radio carries the first) */
  | { type: 'position'; position: MeshPosition }
  /** the radio reported about itself: the fields it gave (the rest stay as they were) */
  | { type: 'stats'; stats: RadioStatsUpdate }
  | { type: 'text'; text: ReceivedText }
  /** a sent text's fate: REF is what sendText returned */
  | { type: 'ack'; ref: string; ok: boolean; error: string | null }
  /** something worth a line in core's log */
  | { type: 'log'; level: 'log' | 'warn'; message: string };

/**
 * One firmware's protocol over the serial link. The service feeds it every
 * byte read and gives it a writer; the driver frames, parses and reports
 * through emit. Everything that comes from the radio is untrusted: a node
 * anywhere in range can send it.
 */
export interface MeshDriver {
  readonly firmware: MeshFirmware;
  readonly limits: MeshLimits;
  /** bytes read from the port */
  feed(bytes: Uint8Array): void;
  /** asks the radio who it is; resolves once it answered as this firmware, rejects after TIMEOUT_MS */
  handshake(timeoutMs: number): Promise<MeshRadio>;
  /** sends a text; resolves with a reference that a later 'ack' event names (null: no confirmation will come) */
  sendText(target: MeshTarget, text: string): Promise<string | null>;
  /** frames counted since it was made */
  readonly frames: FrameCounts;
  /** stops its timers */
  close(): void;
}

/** A driver's count of frames. */
export interface FrameCounts {
  in: number;
  out: number;
  /** came in, but couldn't be read */
  unreadable: number;
}

/** Some of MeshRadioStats, as one report gives them. */
export type RadioStatsUpdate = Partial<Omit<MeshRadioStats, 'at'>>;

/** A number from the radio for a stat: finite and within MIN..MAX, else left out. */
export function stat(v: number | undefined | null, min: number, max: number): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
}

/** V rounded to DIGITS decimals (the radio's floats are 32-bit: 4.1 arrives as 4.0999999); undefined stays. */
export function round(v: number | undefined, digits: number): number | undefined {
  if (v === undefined) return undefined;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** UPDATE without the fields left out (stat() gave undefined). */
export function defined(update: RadioStatsUpdate): RadioStatsUpdate {
  return Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined)) as RadioStatsUpdate;
}

export type Emit = (e: DriverEvent) => void;
export type Write = (bytes: Uint8Array) => Promise<void>;

/** Caps for strings from the radio: names and texts as stored and shown. */
export const MAX_NAME = 64;
export const MAX_TEXT = 1000;

/** A string from the radio, without control characters and at most MAX characters. */
export function clean(s: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max);
}

/**
 * A position from the radio, or null when it is none: out of range, or
 * exactly 0, 0 (what both firmwares report without a fix). AT is the fix's
 * time when the radio gives a plausible one, else now.
 */
export function toPosition(latitude: number, longitude: number, at?: number): MeshPosition | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (latitude === 0 && longitude === 0)) return null;
  const now = Math.floor(Date.now() / 1000);
  // a GPS time before 2020 or in the future is a clock that isn't set
  const time = at !== undefined && Number.isInteger(at) && at > 1_577_836_800 && at <= now + 300 ? at : now;
  return { latitude, longitude, at: time };
}

export const utf8Length = (s: string) => Buffer.byteLength(s, 'utf8');
