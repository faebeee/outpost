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

/** An HTTPS agent that trusts CA_PEM only. */
export function pinnedAgent(caPem: string): Agent {
  return new Agent({
    connect: {
      ca: caPem,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      // the chain must lead to CA_PEM; the name is that outpost's, whatever its address
      checkServerIdentity: () => undefined,
    },
    // a sync's requests come in bursts; nothing to keep open in between
    keepAliveTimeout: 10_000,
  });
}

/** Origins (https://host:port) of paired outposts -> their pinned agent. */
const pins = new Map<string, { fp: string; agent: Agent }>();

/** Trust CA_PEM for ORIGIN (replacing what was pinned there); null: forget ORIGIN. */
export function pinOrigin(origin: string, caPem: string | null): void {
  const old = pins.get(origin);
  if (!caPem) {
    if (old) void old.agent.close().catch(() => undefined);
    pins.delete(origin);
    return;
  }
  const fp = fingerprint(caPem);
  if (old?.fp === fp) return;
  if (old) void old.agent.close().catch(() => undefined);
  pins.set(origin, { fp, agent: pinnedAgent(caPem) });
}

/** The origins pinned now (for tidying up). */
export function pinnedOrigins(): string[] {
  return [...pins.keys()];
}

/** The agent pinned for URL's origin, if any. */
export function pinnedDispatcher(url: string): Dispatcher | undefined {
  try {
    return pins.get(new URL(url).origin)?.agent;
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
