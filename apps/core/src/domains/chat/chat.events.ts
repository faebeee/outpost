import { OnGatewayConnection, OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import type { SessionUser } from '../../platform/auth/auth.service';
import { UsersStore } from '../../platform/auth/users.store';
import { registerEventModels } from '../../platform/openapi/openapi';
import { socketOptions } from '../../platform/realtime/socket-options';
import { ChatDeleted, ChatMessageEvent, ChatRead, EVERYONE } from './domain/chat.dto';
import { ChatStore, members, type ChatChange, type StoredMessage } from './infrastructure/chat.store';

registerEventModels(ChatMessageEvent, ChatDeleted, ChatRead);

const room = (userId: string) => `user:${userId}`;

/**
 * Socket.IO namespace /chat (every account; the login is checked by
 * AuthIoAdapter). Each connection joins its account's room, so a private
 * message reaches its two members' devices only, never the whole
 * namespace. Events, each in the receiving account's view: `message`
 * (ChatMessageEvent), `deleted` (ChatDeleted), and `read` (ChatRead, to the
 * account's own devices).
 */
@WebSocketGateway(socketOptions('/chat'))
export class ChatEvents implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer()
  nsp!: Namespace;

  constructor(
    private readonly store: ChatStore,
    private readonly users: UsersStore,
  ) {}

  handleConnection(client: Socket) {
    const user = client.data.user as SessionUser | undefined;
    // the scripts' token has no account to chat as
    if (!user || user.local) {
      client.disconnect(true);
      return;
    }
    void client.join(room(user.id));
  }

  afterInit() {
    this.store.changes$.subscribe((c) => this.deliver(c));
  }

  private deliver(c: ChatChange) {
    if (c.type === 'read') {
      this.nsp.to(room(c.userId)).emit('read', { conversation: this.store.conversationId(c.key, c.userId), upTo: c.upTo } satisfies ChatRead);
      return;
    }
    for (const [socket, viewer] of this.recipients(c.message)) {
      if (c.type === 'message') socket.emit('message', { message: this.store.view(c.message, viewer) } satisfies ChatMessageEvent);
      else socket.emit('deleted', { conversation: this.store.conversationId(c.message.key, viewer.id), id: c.message.id } satisfies ChatDeleted);
    }
  }

  /**
   * The sockets that may see MSG, with their account as it is now (role
   * included). A socket whose account was deleted is closed instead.
   */
  private *recipients(msg: StoredMessage): Generator<[Socket, { id: string; role: string }]> {
    const pair = members(msg.key);
    for (const socket of this.nsp.sockets.values()) {
      const user = socket.data.user as SessionUser | undefined;
      if (!user) continue;
      if (msg.key !== EVERYONE && !pair?.includes(user.id)) continue;
      const account = this.users.byId(user.id);
      if (!account) {
        socket.disconnect(true);
        continue;
      }
      yield [socket, { id: account.id, role: account.role }];
    }
  }
}
