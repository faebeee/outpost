import { execFile } from 'node:child_process';
import { constants, openSync, closeSync, statSync } from 'node:fs';
import tty from 'node:tty';

/** A byte link to the radio: the serial port, or a fake in tests. */
export interface Link {
  write(bytes: Uint8Array): Promise<void>;
  /** called with every chunk read */
  onData(cb: (bytes: Buffer) => void): void;
  /** called once when the link breaks (unplugged) or is closed */
  onClose(cb: (err: Error | null) => void): void;
  close(): void;
}

/** The firmware's serial speed (USB CDC radios ignore it, CP210x and CH340 bridges need it). */
export const BAUD = 115200;
const STTY_TIMEOUT_MS = 5000;

/**
 * Whether PATH is a serial device to open: a character device, and not
 * /dev/null (what compose maps in when no radio is set up).
 */
export function isSerialDevice(path: string): boolean {
  try {
    const st = statSync(path);
    if (!st.isCharacterDevice()) return false;
    return st.rdev !== statSync('/dev/null').rdev;
  } catch {
    return false;
  }
}

/** stty's arguments: raw 8-bit, no echo, our speed, and no hang-up on close (an ESP32 would reset). */
export function sttyArgs(path: string, platform = process.platform): string[] {
  return [platform === 'darwin' ? '-f' : '-F', path, String(BAUD), 'raw', '-echo', '-hupcl', 'cs8', '-cstopb', '-parenb', 'clocal'];
}

function stty(path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('stty', sttyArgs(path), { timeout: STTY_TIMEOUT_MS }, (err, _out, stderr) => {
      if (err) reject(new Error(`stty ${path}: ${(stderr || err.message).toString().trim()}`));
      else resolve();
    });
  });
}

/**
 * Opens the radio's serial device without a native module: stty sets the
 * speed and raw mode (execFile, no shell), then Node's tty streams read
 * and write the device without blocking a thread. Two descriptors, one per
 * direction, so libuv watches each once.
 */
export async function openSerial(path: string): Promise<Link> {
  await stty(path);
  const flags = constants.O_NOCTTY | constants.O_NONBLOCK;
  const rfd = openSync(path, constants.O_RDONLY | flags);
  let wfd: number;
  try {
    wfd = openSync(path, constants.O_WRONLY | flags);
  } catch (err) {
    closeSync(rfd);
    throw err;
  }
  const reader = new tty.ReadStream(rfd);
  const writer = new tty.WriteStream(wfd);
  let closed = false;
  const closeCbs: ((err: Error | null) => void)[] = [];
  const finish = (err: Error | null) => {
    if (closed) return;
    closed = true;
    reader.destroy();
    writer.destroy();
    for (const cb of closeCbs) cb(err);
  };
  reader.on('error', (err) => finish(err));
  writer.on('error', (err) => finish(err));
  // a USB device that goes away ends the stream (EIO) or closes it
  reader.on('end', () => finish(new Error('the radio was disconnected')));
  reader.on('close', () => finish(new Error('the radio was disconnected')));
  return {
    write: (bytes) =>
      new Promise((resolve, reject) => {
        if (closed) return reject(new Error('the radio is not connected'));
        writer.write(Buffer.from(bytes), (err) => (err ? reject(err) : resolve()));
      }),
    onData: (cb) => reader.on('data', (b: Buffer | string) => cb(typeof b === 'string' ? Buffer.from(b, 'latin1') : b)),
    onClose: (cb) => closeCbs.push(cb),
    close: () => finish(null),
  };
}
