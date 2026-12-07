import { createHash, X509Certificate } from 'node:crypto';
import { Agent, fetch as undiciFetch, type Dispatcher } from 'undici';

/**
 * HTTPS to another outpost, trusting only that outpost's own certificate
 * authority (pinned at pairing, domain sync): neither the system's CAs nor
 * any other outpost's. The host name isn't checked (an outpost is reached
 * by whatever address it has today); the pinned CA is unique to it, and
 * its name constraints keep it to private addresses and .local names.
 */

/** A PEM certificate that is a certificate authority, or null. */
export function parseCa(pem: unknown): X509Certificate | null {
  if (typeof pem !== 'string' || pem.length > 16_384 || !pem.includes('BEGIN CERTIFICATE')) return null;
  try {
    const cert = new X509Certificate(pem);
    return cert.ca ? cert : null;
  } catch {
    return null;
  }
}

/** SHA-256 of a certificate's DER, hex: what is pinned and signed. */
export function fingerprint(pem: string): string {
  const cert = parseCa(pem);
  return createHash('sha256')
    .update(cert ? cert.raw : Buffer.from(pem))
    .digest('hex');
}

/**
 * An HTTPS agent that trusts CA_PEM only. TLS 1.3: both ends are outposts
 * on the same Node, so nothing older is needed (forward secrecy, no
 * renegotiation, the handshake encrypted).
 */
export function pinnedAgent(caPem: string): Agent {
  return new Agent({
    connect: {
      ca: caPem,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.3',
      // the chain must lead to CA_PEM; the name is that outpost's, whatever its address
      checkServerIdentity: () => undefined,
    },
    // a sync's requests come in bursts; nothing to keep open in between
    keepAliveTimeout: 10_000,
  });
}

/**
 * What is pinned now, set as a whole by the sync domain's PeersStore at
 * every change of peers.json: keys (a peer's HTTPS origin for its signed
 * links, peerKey(id) for the peer client) -> the CA's fingerprint, and
 * one agent per fingerprint. An agent no key uses any more (an unpaired
 * device, a replaced certificate) is closed at once.
 */
const pins = new Map<string, string>();
const agents = new Map<string, Agent>();

/** The key of a paired device's agent (its address may change, its id doesn't). */
export const peerKey = (id: string): string => `peer:${id}`;

/** Pin exactly WANT (key -> CA PEM): what isn't in it is forgotten. */
export function setPins(want: ReadonlyMap<string, string>): void {
  pins.clear();
  for (const [key, pem] of want) {
    const fp = fingerprint(pem);
    pins.set(key, fp);
    if (!agents.has(fp)) agents.set(fp, pinnedAgent(pem));
  }
  const used = new Set(pins.values());
  for (const [fp, agent] of agents) {
    if (used.has(fp)) continue;
    agents.delete(fp);
    void agent.close().catch(() => undefined);
  }
}

/** The keys pinned and the number of open agents (tests, diagnostics). */
export function pinState(): { keys: string[]; agents: number } {
  return { keys: [...pins.keys()], agents: agents.size };
}

/** The agent pinned for KEY. */
export function pinnedFor(key: string): Agent | undefined {
  const fp = pins.get(key);
  return fp ? agents.get(fp) : undefined;
}

/** The agent pinned for URL's origin, if any. */
export function pinnedDispatcher(url: string): Dispatcher | undefined {
  try {
    return pinnedFor(new URL(url).origin);
  } catch {
    return undefined;
  }
}

/**
 * fetch() that uses the pinned agent for another outpost's origin (its
 * signed links for map regions and books) and the plain global fetch for
 * everything else (downloads from the internet: the system's CAs).
 */
export function outpostFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const dispatcher = pinnedDispatcher(url);
  if (!dispatcher) return fetch(url, init);
  return undiciFetch(url, { ...(init as object), dispatcher } as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>;
}
