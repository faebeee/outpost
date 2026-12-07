import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiHeader, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ActivityStore } from '../../../platform/activity/activity.store';
import { CurrentUser } from '../../../platform/auth/current-user.decorator';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { ChatConversation, ChatMessage, ChatPage, ChatPerson, ChatUnread, EVERYONE, MarkReadRequest, SendMessageRequest } from '../domain/chat.dto';
import { ChatStore } from '../infrastructure/chat.store';

const csrf = () => ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' });

/** Every route needs an account (the scripts' local token has none to chat as). */
function account(user: SessionUser | undefined): SessionUser {
  if (!user || user.local) throw new UnauthorizedException('Chat needs an account: log in first.');
  return user;
}

/**
 * Domain "chat": messages between the accounts of this outpost, in the room
 * everyone shares ("everyone") and in private conversations of two
 * accounts (the conversation id is the other account's id). Core keeps it
 * itself (CORE_DATA_DIR/chat.json); new messages arrive live on /chat.
 * A private conversation is read by its two members only, admins included.
 * The CSRF header of every change is checked by the global guard.
 */
@ApiTags('chat')
@Controller('api/chat')
export class ChatController {
  constructor(
    private readonly chat: ChatStore,
    private readonly activity: ActivityStore,
  ) {}

  /** The other accounts: whom a private conversation can be started with. */
  @Get('people')
  people(@CurrentUser() user: SessionUser | undefined): ChatPerson[] {
    return this.chat.people(account(user));
  }

  /** The room everyone shares, then the private conversations of the one asking, newest first. */
  @Get('conversations')
  conversations(@CurrentUser() user: SessionUser | undefined): ChatConversation[] {
    return this.chat.conversations(account(user));
  }

  /** Unread messages in every conversation together (the nav's badge). */
  @Get('unread')
  unread(@CurrentUser() user: SessionUser | undefined): ChatUnread {
    return { total: this.chat.unread(account(user)) };
  }

  /** A page of a conversation's messages, oldest first: the newest, or those older than `before`. */
  @Get('conversations/:id/messages')
  @ApiQuery({ name: 'before', required: false, type: Number })
  messages(@Param('id') id: string, @Query('before') before: string | undefined, @CurrentUser() user: SessionUser | undefined): ChatPage {
    const me = account(user);
    const b = before === undefined ? undefined : Number(before);
    return this.chat.page(this.chat.keyFor(id, me), me, Number.isInteger(b) && b! > 0 ? b : undefined);
  }

  /** Send a message to the room ("everyone") or to another account (its id). */
  @Post('conversations/:id/messages')
  @csrf()
  send(@Param('id') id: string, @Body() body: SendMessageRequest, @CurrentUser() user: SessionUser | undefined): Promise<ChatMessage> {
    const me = account(user);
    return this.chat.send(this.chat.keyFor(id, me, true), body.text, me);
  }

  /** Note what the one asking has read, up to a message id (its other devices hear it too). */
  @Post('conversations/:id/read')
  @HttpCode(204)
  @csrf()
  read(@Param('id') id: string, @Body() body: MarkReadRequest, @CurrentUser() user: SessionUser | undefined): void {
    const me = account(user);
    this.chat.read(this.chat.keyFor(id, me), body.upTo, me);
  }

  /** Delete a message: whoever wrote it, or an admin in the room everyone shares. */
  @Delete('conversations/:id/messages/:messageId')
  @HttpCode(204)
  @csrf()
  async remove(
    @Param('id') id: string,
    @Param('messageId', ParseIntPipe) messageId: number,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): Promise<void> {
    const me = account(user);
    const msg = await this.chat.remove(this.chat.keyFor(id, me), messageId, me);
    // an admin removing someone else's message is moderation: logged; one's own is not
    if (id === EVERYONE && msg.from.id !== me.id) this.activity.record(req, 'chat.delete', msg.from.name);
  }
}
