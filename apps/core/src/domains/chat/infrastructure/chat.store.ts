import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { UsersStore } from '../../../platform/auth/users.store';
import { JsonFile } from '../../../platform/storage/json-file';
import { EVERYONE, MAX_TEXT, type ChatConversation, type ChatMessage, type ChatPage, type ChatPerson } from '../domain/chat.dto';

/** The most messages kept, all conversations together; the oldest go first. */
export const MAX_MESSAGES = 5000;
/** Messages one account may send per minute. */
export const MAX_PER_MINUTE = 30;
/** Messages per page. */
export const PAGE = 50;
/** Changes are written within this time (many small ones: one write). */
const FLUSH_MS = 3000;

/** "everyone", or "dm:<id>:<id>" with the two account ids sorted. */
type Key = string;

export type StoredMessage = { id: number; key: Key; from: { id: string; name: string }; text: string; createdAt: number };
type Stored = {
  nextId: number;
  /** oldest first (ids rise) */
  messages: StoredMessage[];
  /** per account id, per conversation key: the newest message id it has read */
  reads: Record<string, Record<Key, number>>;
};

/** After every change: who must hear about it (the gateway turns it into each account's view). */
export type ChatChange =
  | { type: 'message'; message: StoredMessage }
  | { type: 'deleted'; message: StoredMessage }
  | { type: 'read'; userId: string; key: Key; upTo: number };

const now = () => Math.floor(Date.now() / 1000);
const UUID = /^[0-9a-f-]{8,64}$/;

export function directKey(a: string, b: string): Key {
  return a < b ? `dm:${a}:${b}` : `dm:${b}:${a}`;
}

/** The account ids of a private conversation; null for the room. */
export function members(key: Key): [string, string] | null {
  if (!key.startsWith('dm:')) return null;
  const [, a, b] = key.split(':');
  return [a, b];
}

/** Whether the account may read the conversation: the room is everyone's, a private one its two members'. */
export function canSee(key: Key, userId: string): boolean {
  const m = members(key);
  return !m || m.includes(userId);
}

function cleanStored(m: unknown): StoredMessage | null {
  const r = m as Partial<StoredMessage> | null;
  if (!r || typeof r !== 'object') return null;
  if (!Number.isInteger(r.id) || typeof r.key !== 'string' || typeof r.text !== 'string' || !Number.isFinite(r.createdAt)) return null;
  if (r.key !== EVERYONE && !/^dm:[0-9a-f-]{8,64}:[0-9a-f-]{8,64}$/.test(r.key)) return null;
  if (!r.from || typeof r.from.id !== 'string' || typeof r.from.name !== 'string') return null;
  return { id: r.id!, key: r.key, from: { id: r.from.id, name: r.from.name }, text: r.text.slice(0, MAX_TEXT), createdAt: r.createdAt! };
}

/**
 * Chat between the accounts of this outpost, kept by core in
 * CORE_DATA_DIR/chat.json (mode 600: private conversations are in it).
 * One room every account shares ("everyone") and private conversations of
 * two accounts. At most MAX_MESSAGES are kept, the oldest dropped first;
 * an account sends at most MAX_PER_MINUTE. Not synced with other
 * outposts: an account means something only here.
 *
 * Who reads what: the room is every account's; a private conversation
 * only its two members' (admins included: no one else reads it).
 */
@Injectable()
export class ChatStore implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('ChatStore');
  private readonly file = JsonFile.inDataDir<Partial<Stored>>('chat.json', () => ({}), { mode: 0o600 });
  private data: Stored = { nextId: 1, messages: [], reads: {} };
  private flushTimer: NodeJS.Timeout | null = null;
  /** per account: when it sent its last messages (the brake) */
  private readonly sent = new Map<string, number[]>();

  /** After every change. */
  readonly changes$ = new Subject<ChatChange>();

  constructor(private readonly users: UsersStore) {}

  async onModuleInit(): Promise<void> {
    const raw = await this.file.load();
    const messages = (Array.isArray(raw.messages) ? raw.messages : [])
      .map(cleanStored)
      .filter((m): m is StoredMessage => !!m)
      .sort((a, b) => a.id - b.id)
      .slice(-MAX_MESSAGES);
    const reads: Stored['reads'] = {};
    if (raw.reads && typeof raw.reads === 'object') {
      for (const [user, convs] of Object.entries(raw.reads)) {
        if (!UUID.test(user) || !convs || typeof convs !== 'object') continue;
        const clean: Record<Key, number> = {};
        for (const [key, id] of Object.entries(convs)) if (Number.isInteger(id)) clean[key] = id;
        reads[user] = clean;
      }
    }
    const nextId = Math.max(Number(raw.nextId) || 1, ...messages.map((m) => m.id + 1));
    this.data = { nextId, messages, reads };
    if (messages.length) this.logger.log(`Loaded ${messages.length} messages from ${this.file.path}`);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.flushTimer) await this.flush();
  }

  // ------------------------------------------------------------ views ----

  /**
   * The conversation key for the id a client uses ("everyone" or the
   * other account's id), checked: the other account exists (or, to read an
   * old conversation, existed: there are messages) and isn't the asker.
   */
  keyFor(conversation: string, user: SessionUser, forWriting = false): Key {
    if (conversation === EVERYONE) return EVERYONE;
    if (!UUID.test(conversation) || conversation === user.id) throw new NotFoundException('There is no such conversation.');
    const key = directKey(user.id, conversation);
    const exists = !!this.users.byId(conversation);
    if (!exists && (forWriting || !this.data.messages.some((m) => m.key === key))) {
      throw new NotFoundException(forWriting ? 'This account no longer exists.' : 'There is no such conversation.');
    }
    return key;
  }

  /** The id a member sees for KEY: "everyone", or the other member's id. */
  conversationId(key: Key, viewerId: string): string {
    const m = members(key);
    if (!m) return EVERYONE;
    return m[0] === viewerId ? m[1] : m[0];
  }

  /** MSG as VIEWER sees it (the caller made sure VIEWER may see it). */
  view(msg: StoredMessage, viewer: { id: string; role: string }): ChatMessage {
    const mine = msg.from.id === viewer.id;
    return {
      id: msg.id,
      conversation: this.conversationId(msg.key, viewer.id),
      from: { ...msg.from },
      text: msg.text,
      createdAt: msg.createdAt,
      mine,
      canDelete: mine || (msg.key === EVERYONE && viewer.role === 'admin'),
    };
  }

  /** Every other account, by name: whom a private conversation can be started with. */
  people(user: SessionUser): ChatPerson[] {
    return this.users
      .list()
      .filter((u) => u.id !== user.id)
      .map((u) => ({ id: u.id, name: u.username, role: u.role }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The room first, then the private conversations with messages, newest first. */
  conversations(user: SessionUser): ChatConversation[] {
    const lastByKey = new Map<Key, StoredMessage>();
    const unreadByKey = new Map<Key, number>();
    const reads = this.data.reads[user.id] ?? {};
    for (const m of this.data.messages) {
      if (!canSee(m.key, user.id)) continue;
      lastByKey.set(m.key, m);
      if (m.from.id !== user.id && m.id > (reads[m.key] ?? 0)) unreadByKey.set(m.key, (unreadByKey.get(m.key) ?? 0) + 1);
    }
    const conv = (key: Key): ChatConversation => {
      const last = lastByKey.get(key);
      const id = this.conversationId(key, user.id);
      const other = key === EVERYONE ? undefined : this.users.byId(id);
      return {
        id,
        kind: key === EVERYONE ? 'room' : 'direct',
        // a deleted account keeps the name its messages were written with
        name: key === EVERYONE ? null : (other?.username ?? this.nameIn(key, id) ?? id.slice(0, 8)),
        gone: key !== EVERYONE && !other,
        last: last ? this.view(last, user) : null,
        unread: unreadByKey.get(key) ?? 0,
      };
    };
    const direct = [...lastByKey.keys()].filter((k) => k !== EVERYONE).sort((a, b) => lastByKey.get(b)!.id - lastByKey.get(a)!.id);
    return [conv(EVERYONE), ...direct.map(conv)];
  }

  /** Unread messages in every conversation of USER. */
  unread(user: SessionUser): number {
    const reads = this.data.reads[user.id] ?? {};
    let total = 0;
    for (const m of this.data.messages) {
      if (m.from.id !== user.id && m.id > (reads[m.key] ?? 0) && canSee(m.key, user.id)) total += 1;
    }
    return total;
  }

  /** A page of KEY's messages older than BEFORE (none: the newest), oldest first. */
  page(key: Key, user: SessionUser, before?: number): ChatPage {
    const all = this.data.messages.filter((m) => m.key === key && (!before || m.id < before));
    const page = all.slice(-PAGE);
    return { messages: page.map((m) => this.view(m, user)), more: all.length > page.length };
  }

  // ---------------------------------------------------------- changes ----

  async send(key: Key, text: string, user: SessionUser): Promise<ChatMessage> {
    this.brake(user.id);
    const msg: StoredMessage = { id: this.data.nextId++, key, from: { id: user.id, name: user.username }, text: text.slice(0, MAX_TEXT), createdAt: now() };
    this.data.messages.push(msg);
    if (this.data.messages.length > MAX_MESSAGES) this.data.messages.splice(0, this.data.messages.length - MAX_MESSAGES);
    // what one writes, one has read
    this.markRead(user.id, key, msg.id);
    this.schedule();
    this.changes$.next({ type: 'message', message: msg });
    return this.view(msg, user);
  }

  /** Notes that USER read KEY up to UPTO (only ever forward). */
  read(key: Key, upTo: number, user: SessionUser): void {
    const newest = this.data.nextId - 1;
    if (!this.markRead(user.id, key, Math.min(upTo, newest))) return;
    this.schedule();
    this.changes$.next({ type: 'read', userId: user.id, key, upTo: this.data.reads[user.id][key] });
  }

  /** Deletes message ID of KEY: whoever wrote it, or an admin in the room. Returns it. */
  async remove(key: Key, id: number, user: SessionUser): Promise<StoredMessage> {
    const msg = this.data.messages.find((m) => m.id === id && m.key === key);
    if (!msg) throw new NotFoundException('This message does not exist (any more).');
    if (!this.view(msg, user).canDelete) throw new ForbiddenException('Only whoever wrote it, or an admin in the room everyone shares, can delete this message.');
    this.data.messages = this.data.messages.filter((m) => m !== msg);
    this.schedule();
    this.changes$.next({ type: 'deleted', message: msg });
    return msg;
  }

  // ---------------------------------------------------------- helpers ----

  private nameIn(key: Key, userId: string): string | undefined {
    for (let i = this.data.messages.length - 1; i >= 0; i--) {
      const m = this.data.messages[i];
      if (m.key === key && m.from.id === userId) return m.from.name;
    }
    return undefined;
  }

  private markRead(userId: string, key: Key, upTo: number): boolean {
    const reads = (this.data.reads[userId] ??= {});
    if ((reads[key] ?? 0) >= upTo) return false;
    reads[key] = upTo;
    return true;
  }

  /** Counts a message when it starts; refuses the one over MAX_PER_MINUTE. */
  private brake(userId: string): void {
    const t = Date.now();
    const recent = (this.sent.get(userId) ?? []).filter((s) => t - s < 60_000);
    if (recent.length >= MAX_PER_MINUTE) {
      this.sent.set(userId, recent);
      throw new HttpException('You are sending too fast. Wait a moment.', HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(t);
    this.sent.set(userId, recent);
  }

  private schedule(): void {
    this.flushTimer ??= setTimeout(() => void this.flush().catch((err: Error) => this.logger.error(`Could not save the chat: ${err.message}`)), FLUSH_MS).unref();
  }

  private async flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    await this.file.save(this.data);
  }
}
