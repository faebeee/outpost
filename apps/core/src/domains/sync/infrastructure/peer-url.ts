/**
 * A paired outpost's stored address (peers.json "url", as pairing and
 * discovery note it: "http://10.42.0.5:8080") and the two ways to it on the
 * same port (core serves HTTP and HTTPS on one port, platform/tls):
 * HTTPS for everything a sync sends (secureBase), plain HTTP only for
 * pairing and the authenticated certificate exchange (plainBase).
 */
function withScheme(url: string, scheme: 'http' | 'https'): string {
  const u = new URL(url);
  // the port as it is, written out: one port serves both
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  return `${scheme}://${u.hostname}:${port}`;
}

/** "http://10.42.0.5:8080" -> "https://10.42.0.5:8080" */
export const secureBase = (url: string): string => withScheme(url, 'https');

/** "https://outpost.local" -> "http://outpost.local:443" */
export const plainBase = (url: string): string => withScheme(url, 'http');
