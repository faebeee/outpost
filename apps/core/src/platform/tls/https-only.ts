import { rulePath } from '../auth/auth.middleware';

/**
 * HTTPS only: while this outpost has a certificate (TLS on), browsers use
 * it over HTTPS and nothing else. TLS_ONLY=false turns that off (not
 * recommended; development behind a plain HTTP proxy).
 */
export function tlsOnly(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TLS_ONLY !== 'false';
}

/** The CA download: to install it, a phone needs it before it trusts HTTPS. */
const CA_PATH = '/outpost-ca.crt';
/** The captive portal's welcome page: a phone's portal sheet doesn't trust this outpost's certificate. */
const WELCOME_PATH = '/welcome';

/**
 * Over plain HTTP all the same: the welcome page's two calls, and pairing
 * plus the certificate exchange of other outposts (authenticated by the
 * pairing code and the pairing secret, not by TLS: before them neither side
 * knows the other's certificate). The other /api/sync/peer/ routes refuse
 * plain HTTP themselves, with a message for the other outpost (PeerGuard).
 */
const PLAIN_API = new Set(['/api/connect/portal', '/api/connect/portal/accept', '/api/sync/pair', '/api/sync/peer/tls']);

export type PlainVerdict = 'ok' | 'redirect' | 'refuse';

export interface PlainRequest {
  path: string;
  method: string;
  /** the Accept header */
  accept: string;
  /** over TLS */
  secure: boolean;
  /** from this machine: the scripts (local token), Vite's dev proxy */
  local: boolean;
}

/**
 * What happens to a request while HTTPS is enforced (ENFORCED: TLS on and
 * TLS_ONLY not false): over HTTPS, from loopback or one of the exceptions
 * above it goes on; a browser's page load over HTTP moves to HTTPS; the
 * rest (API calls, /svc/, Socket.IO) is refused, so a page that stayed on
 * HTTP gets no data and no session cookie is ever used without TLS.
 * Static files (scripts, styles, icons) stay: they are public and the
 * welcome page needs them.
 */
export function plainVerdict(r: PlainRequest, enforced: boolean): PlainVerdict {
  if (!enforced || r.secure || r.local) return 'ok';
  const path = rulePath(r.path);
  const read = r.method === 'GET' || r.method === 'HEAD';
  if (path === CA_PATH || (read && path === WELCOME_PATH)) return 'ok';
  if (path.startsWith('/api/')) {
    if (PLAIN_API.has(path) || path.startsWith('/api/sync/peer/')) return 'ok';
    return 'refuse';
  }
  if (path === '/api' || path.startsWith('/socket.io') || path === '/svc' || path.startsWith('/svc/')) {
    return read && /text\/html/.test(r.accept) ? 'redirect' : 'refuse';
  }
  if (!read) return 'refuse';
  return /text\/html/.test(r.accept) ? 'redirect' : 'ok';
}

/** A Host header that may go into the redirect: a name or an address, with a port. */
export function redirectHost(host: string | undefined): string | null {
  const h = host ?? '';
  return /^[a-z0-9.-]+(:\d+)?$|^\[[0-9a-f:.]+\](:\d+)?$/i.test(h) ? h : null;
}
