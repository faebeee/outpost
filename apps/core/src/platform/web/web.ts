import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, sep } from 'node:path';
import { Logger } from '@nestjs/common';

/** Paths that are never the web app (API, sockets, design system, passthrough). */
const NOT_WEB = /^\/(api|svc|socket\.io|ui)(\/|$)/;

function webDir(): string | null {
  if (process.env.WEB_DIR) return process.env.WEB_DIR;
  try {
    return join(dirname(require.resolve('@outpost/web/package.json')), 'dist');
  } catch {
    return null;
  }
}

/** The hashes of index.html's inline scripts (the theme boot), for script-src. */
export function inlineScriptHashes(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    if (/\ssrc\s*=/i.test(m[1] ?? '')) continue;
    out.push(`'sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}'`);
  }
  return out;
}

/**
 * The web app's Content-Security-Policy: its own scripts only (plus the
 * inline theme boot by hash), no plugins, no framing by other sites, and
 * requests to this origin only. HOST (the Host header) adds the WebSocket
 * origin for Socket.IO, which some browsers don't count as 'self'.
 * Inline styles stay allowed: components set style attributes.
 */
export function webCsp(scriptHashes: readonly string[], host: string | undefined): string {
  const ws = host && /^[a-z0-9.\-]+(:\d+)?$|^\[[0-9a-f:.]+\](:\d+)?$/i.test(host) ? ` ws://${host} wss://${host}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self'${ws}`,
    // maplibre's worker; a blob: worker in some browsers
    "worker-src 'self' blob:",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/** Hashed build output (/assets/...): a new build has new names, so a year and immutable. */
const ASSETS = /^\/assets\//;
/** Files whose new version must be seen at once. */
const FRESH = /^\/(sw\.js|manifest\.webmanifest)$/;

/** The Cache-Control of a built file, by its URL path. */
export function webCacheControl(urlPath: string): string {
  if (ASSETS.test(urlPath)) return 'public, max-age=31536000, immutable';
  if (FRESH.test(urlPath) || urlPath.endsWith('.html')) return 'no-cache';
  return 'public, max-age=3600';
}

type Encoding = 'br' | 'gzip';
const SUFFIX: Record<Encoding, string> = { br: '.br', gzip: '.gz' };

/**
 * URL path -> the encodings the build made a copy in (vite.config.ts,
 * precompress: NAME.br, NAME.gz). Read once at start: a request can only
 * ever name a file listed here, never build a path of its own.
 */
export function precompressedFiles(dir: string): Map<string, Encoding[]> {
  const out = new Map<string, Encoding[]>();
  for (const name of readdirSync(dir, { recursive: true }) as string[]) {
    const m = /^(.*)\.(br|gz)$/.exec(name);
    if (!m || !statSync(join(dir, name)).isFile()) continue;
    const url = `/${m[1].split(sep).join('/')}`;
    const enc: Encoding = m[2] === 'br' ? 'br' : 'gzip';
    out.set(url, [...(out.get(url) ?? []), enc].sort((a) => (a === 'br' ? -1 : 1)));
  }
  return out;
}

/**
 * Serves the web app (apps/web, @outpost/web) at /: its built files, and
 * index.html for every other page load (client-side routes such as /maps/
 * or /library/read), so deep links and reloads work.
 */
export function serveWeb(app: NestExpressApplication) {
  const dir = webDir();
  const index = dir && join(dir, 'index.html');
  if (!dir || !index || !existsSync(index)) {
    Logger.warn(`web app not built (${dir ?? '@outpost/web not found'}): run npm run build`, 'web');
    return;
  }
  const hashes = inlineScriptHashes(readFileSync(index, 'utf8'));
  const compressed = precompressedFiles(dir);

  /**
   * The build's file for URL_PATH in the best encoding the browser takes
   * (brotli, gzip, else as is: false). Vary: Accept-Encoding wherever a
   * copy exists, so no cache hands brotli to a browser without it.
   */
  const sendCompressed = (req: Request, res: Response, urlPath: string): boolean => {
    const have = compressed.get(urlPath);
    if (!have) return false;
    res.setHeader('Vary', 'Accept-Encoding');
    const enc = req.acceptsEncodings([...have, 'identity']);
    if (enc !== 'br' && enc !== 'gzip') return false;
    res.setHeader('Content-Encoding', enc);
    res.setHeader('Cache-Control', webCacheControl(urlPath));
    res.type(extname(urlPath));
    if (urlPath.endsWith('.html')) res.setHeader('Content-Security-Policy', webCsp(hashes, req.headers.host));
    res.sendFile(join(dir, ...urlPath.split('/').filter(Boolean)) + SUFFIX[enc], { cacheControl: false, dotfiles: 'deny' });
    return true;
  };

  app.use((req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || NOT_WEB.test(req.path)) return next();
    if (!sendCompressed(req, res, req.path)) next();
  });
  app.useStaticAssets(dir, {
    index: false,
    redirect: false,
    // Cache-Control: webCacheControl (send keeps one set here)
    setHeaders: (res, file) => {
      const urlPath = '/' + file.slice(dir.length).split(sep).filter(Boolean).join('/');
      res.setHeader('Cache-Control', webCacheControl(urlPath));
      // an HTML file asked for by name (/index.html) gets the policy too
      if (file.endsWith('.html')) res.setHeader('Content-Security-Policy', webCsp(hashes, (res as unknown as Response).req?.headers.host));
    },
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || NOT_WEB.test(req.path)) return next();
    if (!(req.headers.accept ?? '').includes('text/html')) return next();
    if (sendCompressed(req, res, '/index.html')) return;
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Security-Policy', webCsp(hashes, req.headers.host));
    res.sendFile(index);
  });
}
