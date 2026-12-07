import { OnModuleDestroy } from '@nestjs/common';
import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace } from 'socket.io';
import { ModulesService } from '../../platform/modules/modules.service';
import { socketOptions } from '../../platform/realtime/socket-options';

/** How often the module list is compared while a browser listens (a local check, no network). */
const CHECK_MS = 2_000;

/**
 * Socket.IO namespace /modules: `changed` when anything in the module list
 * changed (state, a start or stop, an error), so the nav, the home tiles
 * and the module gates reload it instead of polling every few seconds.
 * The list is compared only while a browser is connected.
 */
@WebSocketGateway(socketOptions('/modules'))
export class ModulesEvents implements OnGatewayInit, OnModuleDestroy {
  @WebSocketServer()
  nsp!: Namespace;

  private timer?: NodeJS.Timeout;
  private last = '';

  constructor(private readonly modules: ModulesService) {}

  afterInit() {
    this.timer = setInterval(() => this.check(), CHECK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private check() {
    if (this.nsp.sockets.size === 0) {
      this.last = '';
      return;
    }
    const now = JSON.stringify(this.modules.list());
    if (this.last && now !== this.last) this.nsp.emit('changed');
    this.last = now;
  }
}
