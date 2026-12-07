import type { TLSSocket } from 'node:tls';
import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Namespace, Server, ServerOptions, Socket } from 'socket.io';
import { turnedOffFeature, turnedOffMessage } from '../modules/feature-gate';
import { access } from './auth.middleware';
import { AuthService } from './auth.service';

/**
 * Socket.IO behind the login: every namespace (/system, /maps, /logs)
 * refuses a connection without a valid session cookie, and the namespace of
 * an admin-only module (/<id> for "admin": true: /system, /logs) one that
 * is not an admin's. The main namespace "/" too, although no gateway uses
 * it: 'new_namespace' does not fire for it, so it gets the check directly.
 * The rule is authMiddleware's (access()), namespace /<id> as /api/<id>.
 */
export class AuthIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly auth: AuthService,
    private readonly adminIds: () => readonly string[],
    /** HTTPS only (platform/tls): whether a connection over plain HTTP (not SECURE) from REMOTE may go on */
    private readonly plainAllowed: (secure: boolean, remote: string | undefined) => boolean = () => true,
    /** the features an admin turned off (Module.switchable), and a feature's label: their namespace /<id> is refused */
    private readonly turnedOff: () => readonly string[] = () => [],
    private readonly label: (id: string) => string = (id) => id,
  ) {
    super(app);
  }

  /** The Socket.IO server, once created: main.ts closes a feature's connections when it is turned off. */
  server?: Server;

  createIOServer(port: number, options?: ServerOptions): Server {
    // HTTPS only: a plain HTTP connection from another device doesn't even get its handshake
    const server = super.createIOServer(port, {
      ...options,
      allowRequest: (req, done) => done(null, this.plainAllowed(!!(req.socket as TLSSocket).encrypted, req.socket.remoteAddress)),
    } as ServerOptions) as Server;
    const check = (nsp: Namespace) => (socket: Socket, next: (err?: Error) => void) => {
      if (!this.plainAllowed(socket.handshake.secure, socket.conn.remoteAddress)) return next(new Error('Use https://: this outpost answers browsers only over HTTPS.'));
      const h = socket.handshake.headers;
      const user = this.auth.resolve(h.cookie, h.authorization, socket.conn.remoteAddress);
      // every namespace needs a login, whatever the HTTP rule says about its path
      if (!user) return next(new Error('Log in first.'));
      if (access(`/api${nsp.name}`, user, this.adminIds()) !== 'ok') return next(new Error('Only an admin can open this.'));
      const off = turnedOffFeature(`/api${nsp.name}`, this.turnedOff());
      if (off) return next(new Error(turnedOffMessage(this.label(off))));
      // the account, for gateways that answer per user (Assistant: what this account may open)
      socket.data.user = user;
      next();
    };
    this.server = server;
    server.use(check(server.of('/')));
    server.on('new_namespace', (nsp: Namespace) => nsp.use(check(nsp)));
    return server;
  }
}
