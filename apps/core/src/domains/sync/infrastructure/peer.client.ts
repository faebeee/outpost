import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { fetch as undiciFetch, type Agent } from 'undici';
import { InstanceService } from '../../../platform/instance/instance.service';
import { fingerprint, parseCa, pinnedAgent } from '../../../platform/tls/pinned-fetch';
import { caProof, safeEqualHex, signedHeaders } from './peer-auth';
import { plainBase, secureBase } from './peer-url';
import { PeersStore, type StoredPeer } from './peers.store';

/** "10.42.0.1", "10.42.0.1:8080", "http://outpost.local:8080/" -> "http://10.42.0.1:8080" */
export function normalizeUrl(input: string): string {
  let s = input.trim();
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new BadGatewayException(`"${input}" is not an address.`);
  }
  if (u.username || u.password) throw new BadGatewayException('Leave user names and passwords out of the address.');
  const port = u.port || (u.protocol === 'https:' ? '' : '8080');
  return `${u.protocol}//${u.hostname}${port ? `:${port}` : ''}`;
}

/** A failure talking to the other instance, in words for the screen. */
export function peerError(name: string, err: unknown): Error {
  const e = err as Error & { cause?: { code?: string } };
  if (e.name === 'TimeoutError') return new BadGatewayException(`${name} did not answer in time.`);
  const code = e.cause?.code;
  if (certError(err)) return new BadGatewayException(`${name}'s certificate is not the one it vouched for at pairing: pair the devices again if this keeps happening.`);
  if (code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return new BadGatewayException(`Can't reach ${name}: is it on, and on the same network?`);
  }
  return e instanceof BadGatewayException ? e : new BadGatewayException(`${name}: ${e.message}`);
}

/** The largest JSON answer read from a peer (a page of notes or missions at their own limits fits well). */
export const MAX_ANSWER_BYTES = 48 * 1024 ** 2;
/** A transfer that gets no data for this long is given up (a file of any size may take as long as it needs). */
const IDLE_MS = 60_000;

const timeout = (what: string) => new DOMException(`${what} timed out`, 'TimeoutError');

/** A TLS failure because the certificate isn't trusted (not a network failure). */
export function certError(err: unknown): boolean {
  const code = (err as { cause?: { code?: unknown } })?.cause?.code;
  return typeof code === 'string' && /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/.test(code);
}

/**
 * Signed requests to a paired instance's /api/sync/peer/* (see
 * peer-auth.ts), always over HTTPS that trusts that instance's own
 * certificate authority only (pinned in peers.json). The first time, and
 * when its certificate changed (a restore on a new device), the CA is
 * fetched over plain HTTP from /api/sync/peer/tls, vouched for by the
 * pairing secret (caProof). Nothing a sync sends travels unencrypted.
 * Every answer is checked: a non-2xx becomes an error with the peer's
 * message. The peer is untrusted: a JSON answer is read up to
 * MAX_ANSWER_BYTES, and a body that stalls for IDLE_MS is cut off.
 */
@Injectable()
export class PeerClient {
  private readonly log = new Logger('Sync');
  /** per peer id: the agent that trusts its pinned CA */
  private readonly agents = new Map<string, { fp: string; agent: Agent }>();

  constructor(
    private readonly instance: InstanceService,
    private readonly peers: PeersStore,
  ) {}

  private agent(peer: StoredPeer & { ca: string }): Agent {
    const fp = fingerprint(peer.ca);
    const have = this.agents.get(peer.id);
    if (have?.fp === fp) return have.agent;
    if (have) void have.agent.close().catch(() => undefined);
    const agent = pinnedAgent(peer.ca);
    this.agents.set(peer.id, { fp, agent });
    return agent;
  }

  /**
   * PEER with its certificate authority pinned: fetched from it over plain
   * HTTP, unless it is pinned already (FORCE: fetch again). The answer
   * must carry the HMAC over our challenge and the CA's fingerprint, made
   * with the pairing secret; anything else is refused.
   */
  async ensureTls(peer: StoredPeer, force = false): Promise<StoredPeer & { ca: string }> {
    if (!force && peer.ca && parseCa(peer.ca)) return peer as StoredPeer & { ca: string };
    const challenge = randomBytes(32).toString('hex');
    const path = `/api/sync/peer/tls?challenge=${challenge}`;
    const headers = signedHeaders(this.instance.id, this.peers.secret(peer), 'GET', path);
    let res: Response;
    try {
      res = await fetch(plainBase(peer.url) + path, { headers, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      throw peerError(peer.name, err);
    }
    let body: { ca?: unknown; proof?: unknown; message?: unknown } = {};
    try {
      body = (await readLimited(res, 64 * 1024)) as typeof body;
    } catch {
      // not JSON
    }
    if (res.status === 404) throw new BadGatewayException(`${peer.name} runs an older Outpost without encrypted sync: update it.`);
    if (!res.ok) throw new BadGatewayException(`${peer.name}: ${typeof body.message === 'string' ? body.message.slice(0, 300) : `answered ${res.status}`}`);
    const ca = typeof body.ca === 'string' && parseCa(body.ca) ? body.ca : null;
    if (!ca || typeof body.proof !== 'string' || !safeEqualHex(body.proof, caProof(this.peers.secret(peer), challenge, fingerprint(ca)))) {
      throw new BadGatewayException(`${peer.name} sent a certificate the pairing doesn't vouch for: pair the devices again.`);
    }
    if (peer.ca !== ca) this.log.log(`Pinned the certificate of ${peer.name} (${fingerprint(ca).slice(0, 16)}...): syncs with it are encrypted.`);
    return (await this.peers.update(peer.id, { ca })) as StoredPeer & { ca: string };
  }

  /**
   * The answer's headers within TIMEOUT_MS; then `touch` restarts the idle
   * timer (call it on every chunk) and `done` stops it.
   */
  private async request(stored: StoredPeer, method: 'GET' | 'POST', pathWithQuery: string, timeoutMs: number, base = stored.url, retried = false): Promise<{ res: Response; touch: () => void; done: () => void }> {
    const peer = await this.ensureTls(stored);
    const headers = signedHeaders(this.instance.id, this.peers.secret(peer), method, pathWithQuery);
    const ctrl = new AbortController();
    let timer = setTimeout(() => ctrl.abort(timeout('answer')), timeoutMs);
    const done = () => clearTimeout(timer);
    const touch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => ctrl.abort(timeout('transfer')), IDLE_MS);
    };
    let res: Response;
    try {
      res = (await undiciFetch(secureBase(base) + pathWithQuery, { method, headers, redirect: 'error', signal: ctrl.signal, dispatcher: this.agent(peer) })) as unknown as Response;
    } catch (err) {
      done();
      // its certificate changed (e.g. restored on another device): ask for it again, once
      if (certError(err) && !retried) {
        await this.ensureTls(peer, true);
        return this.request(this.peers.get(peer.id), method, pathWithQuery, timeoutMs, base, true);
      }
      throw peerError(peer.name, err);
    }
    touch();
    if (!res.ok) {
      let message = `answered ${res.status}`;
      try {
        const body = (await readLimited(res, 64 * 1024, touch)) as { message?: unknown };
        if (typeof body.message === 'string') message = body.message.slice(0, 300);
      } catch {
        // not JSON
      } finally {
        done();
      }
      if (res.status === 401) message = `${message} (pair the devices again if this keeps happening)`;
      throw new BadGatewayException(`${peer.name}: ${message}`);
    }
    return { res, touch, done };
  }

  /** A JSON answer; BASE: another address of the peer than its stored one (discovery's proof). */
  async json<T>(peer: StoredPeer, path: string, method: 'GET' | 'POST' = 'GET', timeoutMs = 30_000, base?: string): Promise<T> {
    const { res, touch, done } = await this.request(peer, method, path, timeoutMs, base);
    try {
      return (await readLimited(res, MAX_ANSWER_BYTES, touch)) as T;
    } catch (err) {
      throw err instanceof BadGatewayException ? new BadGatewayException(`${peer.name}: ${err.message}`) : peerError(peer.name, err);
    } finally {
      done();
    }
  }

  /** A file's bytes as a stream (Files); no limit on the time, only on a stall. */
  async stream(peer: StoredPeer, path: string): Promise<Readable> {
    const { res, touch, done } = await this.request(peer, 'GET', path, 60_000);
    if (!res.body) {
      done();
      throw new BadGatewayException(`${peer.name} sent no data.`);
    }
    const out = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream);
    out.on('data', touch);
    out.once('end', done);
    out.once('close', done);
    out.once('error', done);
    return out;
  }
}

/** The body as JSON, refused when it is larger than MAX bytes. */
export async function readLimited(res: Response, max: number, onChunk: () => void = () => undefined): Promise<unknown> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => undefined);
    throw new BadGatewayException(`sent ${Math.round(declared / 1024 ** 2)} MB at once, more than the ${Math.round(max / 1024 ** 2)} MB allowed`);
  }
  if (!res.body) return JSON.parse('');
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onChunk();
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new BadGatewayException(`sent more than the ${Math.round(max / 1024 ** 2)} MB allowed at once`);
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
