import { Module } from '@nestjs/common';
import { ChatController } from './api/chat.controller';
import { ChatEvents } from './chat.events';
import { ChatStore } from './infrastructure/chat.store';

/** Domain "chat": the accounts of this outpost write to each other (CORE_DATA_DIR/chat.json). */
@Module({
  controllers: [ChatController],
  providers: [ChatStore, ChatEvents],
  exports: [ChatStore],
})
export class ChatModule {}
