import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace } from 'socket.io';
import type { SessionUser } from '../../platform/auth/auth.service';
import { registerEventModels } from '../../platform/openapi/openapi';
import { socketOptions } from '../../platform/realtime/socket-options';
import { MeshService } from './application/mesh.service';
import { MeshMessageEvent, MeshNodeEvent, MeshStatusEvent } from './domain/mesh.dto';
import { MeshStore } from './infrastructure/mesh.store';

registerEventModels(MeshMessageEvent, MeshNodeEvent, MeshStatusEvent);

/**
 * Socket.IO namespace /mesh (every account; the login is checked by
 * AuthIoAdapter; nothing is sent while the module is stopped). Events: `message`
 * (MeshMessageEvent: one arrived, or one sent here changed state; each
 * socket gets its role's view), `node` (MeshNodeEvent) and `status`
 * (MeshStatusEvent).
 */
@WebSocketGateway(socketOptions('/mesh'))
export class MeshEvents implements OnGatewayInit {
  @WebSocketServer()
  nsp!: Namespace;

  constructor(
    private readonly store: MeshStore,
    private readonly mesh: MeshService,
  ) {}

  afterInit() {
    this.store.changes$.subscribe((c) => {
      if (c.type === 'node') {
        this.nsp.emit('node', { node: c.node } satisfies MeshNodeEvent);
        return;
      }
      for (const socket of this.nsp.sockets.values()) {
        const user = socket.data.user as SessionUser | undefined;
        if (user) socket.emit('message', { message: this.store.view(c.message, user) } satisfies MeshMessageEvent);
      }
    });
    this.mesh.status$.subscribe((status) => this.nsp.emit('status', { status } satisfies MeshStatusEvent));
  }
}
