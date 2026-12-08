import { authLogout } from "@outpost/api-client";

/**
 * The session cookie of this run, kept in memory only: the TUI logs in at
 * start and out when it quits, so no token is left on disk. Over HTTPS core
 * sets `__Secure-outpost_session` (the only one the TUI keeps: it talks
 * HTTPS only).
 */
const NAME = "__Secure-outpost_session";
let token: string | null = null;

export const session = {
  cookie(): string | null {
    return token ? `${NAME}=${token}` : null;
  },
  /** picks the session out of an answer's Set-Cookie (login sets it, logout clears it) */
  take(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const m = /^__Secure-outpost_session=([^;]*)/.exec(line);
      if (m) token = m[1] || null;
    }
  },
  loggedIn(): boolean {
    return token !== null;
  },
  /** ends the session on core (best effort: quitting must not hang) */
  async end(): Promise<void> {
    if (!token) return;
    try {
      await authLogout({ signal: AbortSignal.timeout(2000) });
    } catch {
      // core is gone or the session already ended
    }
    token = null;
  },
};
