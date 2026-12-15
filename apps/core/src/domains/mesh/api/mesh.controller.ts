import { Body, Controller, Get, HttpCode, Param, Post, Query, UnauthorizedException } from '@nestjs/common';
import { ApiHeader, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../platform/auth/current-user.decorator';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { MeshService } from '../application/mesh.service';
import { MeshConversation, MeshMessage, MeshNode, MeshPage, MeshReadRequest, MeshSendRequest, MeshStats, MeshStatus } from '../domain/mesh.dto';
import { MeshStore, targetOf } from '../infrastructure/mesh.store';

const csrf = () => ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' });

function who(user: SessionUser | undefined): SessionUser {
  if (!user) throw new UnauthorizedException('Log in first.');
  return user;
}

/**
 * Domain "mesh": the messages and nodes of a LoRa radio (Meshtastic or
 * MeshCore) plugged into the host by USB. Every account reads and sends;
 * the radio sends under its own node name, never an account's. Live
 * updates on /mesh. 404 while the module isn't installed.
 */
@ApiTags('mesh')
@Controller('api/mesh')
export class MeshController {
  constructor(
    private readonly mesh: MeshService,
    private readonly store: MeshStore,
  ) {}

  /** The radio's connection, which radio it is, and the size and rate limits of a message. */
  @Get('status')
  status(): MeshStatus {
    this.mesh.assertInstalled();
    return this.mesh.getStatus();
  }

  /**
   * Look for the radio now instead of at the next retry (every 10 s while
   * none is found; longer after an error): after plugging it in. Answers
   * with the status once that attempt is over.
   */
  @Post('check')
  @HttpCode(200)
  @csrf()
  check(): Promise<MeshStatus> {
    this.mesh.assertInstalled();
    return this.mesh.check();
  }

  /**
   * Statistics: what the radio reports about itself (Meshtastic: battery,
   * channel load, airtime, packet counters, about every 30 minutes), the USB
   * link as seen from here, and the messages and nodes kept.
   */
  @Get('stats')
  stats(): MeshStats {
    this.mesh.assertInstalled();
    return this.mesh.getStats();
  }

  /** The radio's channels, then the direct conversations with nodes, newest first. */
  @Get('conversations')
  conversations(@CurrentUser() user: SessionUser | undefined): MeshConversation[] {
    this.mesh.assertInstalled();
    return this.store.conversations(who(user));
  }

  /** A page of a conversation's messages, oldest first: the newest, or those older than `before`. */
  @Get('conversations/:id/messages')
  @ApiQuery({ name: 'before', required: false, type: Number })
  messages(@Param('id') id: string, @Query('before') before: string | undefined, @CurrentUser() user: SessionUser | undefined): MeshPage {
    this.mesh.assertInstalled();
    targetOf(id);
    const b = before === undefined ? undefined : Number(before);
    return this.store.page(id, who(user), Number.isInteger(b) && b! > 0 ? b : undefined);
  }

  /** The nodes heard on the mesh, most recently heard first. */
  @Get('nodes')
  nodes(): MeshNode[] {
    this.mesh.assertInstalled();
    return this.store.nodeList();
  }

  /** Send a text to a channel or a node. 429 with `retryAfter` (seconds) when the mesh's rate limit is reached. */
  @Post('messages')
  @csrf()
  send(@Body() body: MeshSendRequest, @CurrentUser() user: SessionUser | undefined): MeshMessage {
    this.mesh.assertInstalled();
    return this.mesh.send(who(user), body.conversation, body.text);
  }

  /** Note what the one asking has read in a conversation, up to a message id. */
  @Post('read')
  @HttpCode(204)
  @csrf()
  read(@Body() body: MeshReadRequest, @CurrentUser() user: SessionUser | undefined): void {
    this.mesh.assertInstalled();
    this.store.read(who(user), body.conversation, body.upTo);
  }
}
