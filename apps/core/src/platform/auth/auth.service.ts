import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CORE_DATA_DIR } from '../storage/json-file';
import { SessionsStore, sessionTokens } from './sessions.store';
import { type Role, UsersStore } from './users.store';

/** Who made a request. */
export interface SessionUser {
  id: string;
  username: string;
  role: Role;
  /** the scripts on the Pi (manage.sh), through CORE_DATA_DIR/cli.token */
  local?: boolean;
}

/** The scripts' identity: an admin that is no account. */
const LOCAL_ADMIN: SessionUser = { id: 'local', username: 'local', role: 'admin', local: true };

/** The peer is this machine (loopback): the only place the scripts' token is accepted. */
export function isLocalPeer(address: string | undefined): boolean {
  if (!address) return false;
  const a = address.replace(/^::ffff:/, '');
  return a === '::1' || /^127\./.test(a);
}

/** name=value pairs of a Cookie header. */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      // a malformed cookie is ignored
    }
  }
  return out;
}

/**
 * Who a request comes from: the session cookie of a logged-in browser, or
 * the local admin token the scripts send (Authorization: Bearer, read from
 * CORE_DATA_DIR/cli.token, which only the Pi's user can read), accepted
 * only on a connection from the Pi itself.
 *
 * While no account exists, the first visit to the web app creates the admin
 * (no code: an Outpost is set up without a screen, e.g. from a phone on its
 * hotspot), so whoever opens it first becomes its admin.
 */
@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger('Auth');
  private cliToken: Buffer | null = null;

  /**
   * Whether the plain HTTP session cookie (SESSION_COOKIE) counts for a
   * request from PEER. main.ts sets it: while HTTPS is enforced only from
   * loopback (the scripts, Vite's dev proxy); a browser on the network
   * logs in over HTTPS and gets the Secure cookie.
   */
  plainCookie: (peer: string | undefined) => boolean = () => true;

  constructor(
    readonly users: UsersStore,
    readonly sessions: SessionsStore,
  ) {}

  async onModuleInit(): Promise<void> {
    const file = join(CORE_DATA_DIR, 'cli.token');
    try {
      await mkdir(CORE_DATA_DIR, { recursive: true });
      let token = (await readFile(file, 'utf8').catch(() => '')).trim();
      if (token.length < 32) {
        token = randomBytes(32).toString('base64url');
        await writeFile(file, `${token}\n`, { mode: 0o600 });
      }
      await chmod(file, 0o600).catch(() => undefined);
      this.cliToken = Buffer.from(token);
    } catch (err) {
      this.logger.warn(`no local admin token for the scripts (${file}): ${(err as Error).message}`);
    }
    await this.users.ready();
    // the setup code of older versions: no longer asked for
    await rm(join(CORE_DATA_DIR, 'setup.code'), { force: true }).catch(() => undefined);
  }

  /**
   * The user behind a Cookie and Authorization header, or null. PEER is the
   * connection's remote address: the scripts' token counts only from the
   * Pi itself, so a copied token is useless from the network.
   */
  resolve(cookie: string | undefined, authorization: string | undefined, peer?: string): SessionUser | null {
    const bearer = /^Bearer\s+(\S+)$/i.exec(authorization ?? '')?.[1];
    if (bearer && this.cliToken && isLocalPeer(peer)) {
      const given = Buffer.from(bearer);
      if (given.length === this.cliToken.length && timingSafeEqual(given, this.cliToken)) return LOCAL_ADMIN;
    }
    for (const token of sessionTokens(parseCookies(cookie), this.plainCookie(peer))) {
      const userId = this.sessions.userOf(token);
      const user = userId ? this.users.byId(userId) : undefined;
      if (user) {
        this.sessions.touch(token, peer);
        return { id: user.id, username: user.username, role: user.role };
      }
    }
    return null;
  }
}
