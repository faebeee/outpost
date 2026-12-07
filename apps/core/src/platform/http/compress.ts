import type { NextFunction, Request, Response } from 'express';
import { gzip } from 'node:zlib';
import { rulePath } from '../auth/auth.middleware';

/** Smaller answers aren't worth it (headers, the Pi's time). */
const MIN_BYTES = 1024;
/** zlib's default: most of the gain for little CPU on a Pi. */
const LEVEL = 6;

/**
 * Whether an answer is compressed: core's own JSON under /api/ (notes, the
 * board, lists), which shrinks to a fraction over the Pi's Wi-Fi. Not the
 * web app's files (built compressed already, platform/web/web.ts), not
 * /svc/ (tiles and articles are compressed or binary, and ranges must stay
 * byte-exact) and not downloads (files, backups: binary, often large).
 */
export function compressible(path: string, contentType: string): boolean {
  return rulePath(path).startsWith('/api/') && /^application\/(json|problem\+json)\b/i.test(contentType);
}

/**
 * gzip for COMPRESSIBLE answers of MIN_BYTES or more, when the client takes
 * it. Core's API answers through res.send (Nest's res.json included), so
 * that is where it compresses, off the main thread (zlib's pool); streamed
 * answers (res.write) stay as they are.
 */
export function compressApi() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!rulePath(req.path).startsWith('/api/')) return next();
    const send = res.send.bind(res);
    res.send = (body?: unknown) => {
      const type = String(res.getHeader('Content-Type') ?? '');
      if (!compressible(req.path, type)) return send(body);
      res.vary('Accept-Encoding');
      const raw = typeof body === 'string' ? Buffer.from(body) : Buffer.isBuffer(body) ? body : null;
      const wanted = req.acceptsEncodings(['gzip', 'identity']) === 'gzip';
      if (!raw || raw.length < MIN_BYTES || !wanted || req.method === 'HEAD' || res.getHeader('Content-Encoding') || res.statusCode === 204 || res.statusCode === 304) {
        return send(body);
      }
      gzip(raw, { level: LEVEL }, (err, packed) => {
        if (err || res.headersSent) return void send(body);
        res.setHeader('Content-Encoding', 'gzip');
        res.removeHeader('Content-Length');
        send(packed);
      });
      return res;
    };
    next();
  };
}
