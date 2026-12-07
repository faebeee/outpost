import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { isLocalPeer, parseCookies } from '../auth/auth.service';
import { SESSION_COOKIE } from '../auth/sessions.store';
import { plainVerdict, redirectHost, tlsOnly } from './https-only';
import type { TlsService } from './tls.service';

/** The certificate authority to install on a phone: GET /outpost-ca.crt. */
export const CA_PATH = '/outpost-ca.crt';

/**
 * GET /outpost-ca.crt: this outpost's certificate authority (public, like
 * any certificate: it holds no secret). Served as
 * application/x-x509-ca-cert, which phones offer to install. 404 with
 * HTTPS off.
 */
export function serveCaCert(app: NestExpressApplication, tls: TlsService): void {
  app.getHttpAdapter().getInstance().get(CA_PATH, (_req: Request, res: Response) => {
    const pem = tls.caPem();
    if (!pem) {
      res.status(404).type('text/plain').send('HTTPS is off on this outpost (TLS=false).');
      return;
    }
    res.setHeader('Content-Type', 'application/x-x509-ca-cert');
    res.setHeader('Content-Disposition', 'attachment; filename="outpost-ca.crt"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(pem);
  });
}

/**
 * HTTPS only (https-only.ts): while this outpost has a certificate, a
 * browser's page load over plain HTTP moves to the same address over HTTPS
 * and every other request over plain HTTP is refused (403), except the
 * captive portal's welcome page, the CA download, pairing and the scripts
 * on the Pi (loopback). TLS_ONLY=false turns it off.
 *
 * A plain HTTP session cookie (from a login over HTTP before, or sent
 * along by a browser that still has one) that reaches core from another
 * device is retired: its session ended (REVOKE; it may have crossed the
 * network unencrypted, and AuthService ignores it anyway) and the cookie
 * cleared, whether this request is HTTP or HTTPS.
 */
export function httpsOnly(tls: TlsService, revoke: (token: string) => Promise<boolean>) {
  const enforced = tlsOnly();
  const log = new Logger('Tls');
  if (!enforced) log.warn('TLS_ONLY=false: browsers may use this outpost over plain HTTP.');
  return (req: Request, res: Response, next: NextFunction) => {
    const local = isLocalPeer(req.socket.remoteAddress);
    const on = enforced && !!tls.cert();
    if (on && !local) {
      const plain = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (plain) {
        res.clearCookie(SESSION_COOKIE, { path: '/' });
        void revoke(plain).then(
          (ended) => ended && log.warn(`Ended a login whose cookie came over plain HTTP from ${req.socket.remoteAddress ?? 'unknown'}: log in again over HTTPS.`),
          () => undefined,
        );
      }
    }
    const verdict = plainVerdict({ path: req.path, method: req.method, accept: req.headers.accept ?? '', secure: req.secure, local }, on);
    if (verdict === 'ok') return next();
    const host = redirectHost(req.headers.host);
    if (verdict === 'redirect' && host) {
      res.redirect(302, `https://${host}${req.originalUrl}`);
      return;
    }
    res.status(403).json({ statusCode: 403, message: `Use https://${host ?? '<this outpost>'}: this outpost answers browsers only over HTTPS.` });
  };
}

/** Whether the plain HTTP session cookie counts for a request from REMOTE: from loopback, or HTTPS not enforced. */
export function plainCookieAllowed(tls: TlsService, remoteAddress: string | undefined): boolean {
  return isLocalPeer(remoteAddress) || !tlsOnly() || !tls.cert();
}

/** Whether a Socket.IO connection or a WebSocket upgrade may go on: over TLS, from loopback, or HTTPS not enforced. */
export function plainSocketAllowed(tls: TlsService, secure: boolean, remoteAddress: string | undefined): boolean {
  return secure || isLocalPeer(remoteAddress) || !tlsOnly() || !tls.cert();
}
