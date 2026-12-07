// The chat domain's contract: messages between the accounts of this outpost,
// in the room everyone shares and in private conversations of two accounts.
// Kept by core itself (infrastructure/chat.store.ts); not synced.
import { Transform } from 'class-transformer';
import { IsInt, IsString, MaxLength, Min, MinLength } from 'class-validator';

/** The longest message, in characters. */
export const MAX_TEXT = 1000;

/** The id of the room every account shares. A private conversation's id is the other account's id. */
export const EVERYONE = 'everyone';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** An account of this outpost, as chat shows it. */
export class ChatPerson {
  id!: string;
  name!: string;
  role!: 'admin' | 'user';
}

/** Who wrote a message: kept with it, so it still reads right after the account is gone. */
export class ChatAuthor {
  id!: string;
  name!: string;
}

export class ChatMessage {
  id!: number;
  /** "everyone", or the id of the other account of a private conversation (seen from the one asking) */
  conversation!: string;
  from!: ChatAuthor;
  text!: string;
  /** unix seconds */
  createdAt!: number;
  /** written by the one asking */
  mine!: boolean;
  /** the one asking may delete it: whoever wrote it, and an admin in the room everyone shares */
  canDelete!: boolean;
}

export class ChatConversation {
  /** "everyone", or the other account's id */
  id!: string;
  /** room: everyone on this outpost; direct: a private conversation of two accounts */
  kind!: 'room' | 'direct';
  /** the other account's name (direct); null for the room */
  name!: string | null;
  /** direct: the other account was deleted (the conversation can be read, not continued) */
  gone!: boolean;
  /** the newest message, null when there is none yet */
  last!: ChatMessage | null;
  /** messages of others newer than what the one asking has read */
  unread!: number;
}

/** Messages of a conversation, oldest first. */
export class ChatPage {
  messages!: ChatMessage[];
  /** there are older ones (ask again with before = the first id) */
  more!: boolean;
}

export class ChatUnread {
  /** unread messages in every conversation together */
  total!: number;
}

export class SendMessageRequest {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_TEXT)
  text!: string;
}

export class MarkReadRequest {
  /** the newest message id seen */
  @IsInt()
  @Min(0)
  upTo!: number;
}

/** Socket.IO /chat `message`: a new message in a conversation the receiving account is in. */
export class ChatMessageEvent {
  message!: ChatMessage;
}

/** Socket.IO /chat `deleted`: a message was deleted. */
export class ChatDeleted {
  conversation!: string;
  id!: number;
}

/** Socket.IO /chat `read`: this account read a conversation (on any of its devices). */
export class ChatRead {
  conversation!: string;
  upTo!: number;
}
