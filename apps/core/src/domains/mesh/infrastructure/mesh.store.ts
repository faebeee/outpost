import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { join } from 'node:path';
import { Subject } from 'rxjs';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { MODULE_DIRS } from '../../../platform/storage/module-dirs';
import { JsonFile } from '../../../platform/storage/json-file';
import {
  CONVERSATION_ID,
  type MeshChannel,
  type MeshConversation,
  type MeshMessage,
  type MeshMessageCounts,
  type MeshMessageState,
  type MeshNode,
  type MeshNodeCounts,
  type MeshPage,
  type MeshPosition,
  type MeshRadio,
} from '../domain/mesh.dto';
import { clean, MAX_NAME, MAX_TEXT, toPosition, type MeshTarget, type ReceivedText } from './driver';

/*
 * The file's size is bounded by these counts alone: every string in a record
 * is cut (MAX_TEXT, MAX_NAME), so mesh.json stays under about 7 MB even when
 * every record is at its limit (a radio's frame carries far less), and no
 * ByteBudget is needed.
 */

/** The most messages kept, every conversation together; the oldest go first. */
export const MAX_MESSAGES = 5000;
/** The most nodes kept; the least recently heard go first. */
export const MAX_NODES = 2000;
/** Messages per page. */
export const PAGE = 50;
/** Changes are written within this time (a busy mesh: one write). */
const FLUSH_MS = 5000;

export type StoredMessage = {
  id: number;
  conversation: string;
  from: string | null;
  fromName: string;
  text: string;
  at: number;
  mine: boolean;
  state: MeshMessageState | null;
  error: string | null;
  snr: number | null;
  hops: number | null;
  /** the account that sent it from here (shown to admins only, never transmitted) */
  sentBy: { id: string; name: string } | null;
  /** the driver's reference of a sent message, to match its confirmation */
  ref: string | null;
};

type Stored = {
  nextId: number;
  /** oldest first (ids rise) */
  messages: StoredMessage[];
  nodes: MeshNode[];
  channels: MeshChannel[];
  radio: MeshRadio | null;
  /** per account id, per conversation: the newest message id it has read */
  reads: Record<string, Record<string, number>>;
};

export type MeshChange = { type: 'message'; message: StoredMessage } | { type: 'node'; node: MeshNode };

const now = () => Math.floor(Date.now() / 1000);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' ? clean(v, max) : null);

/** A saved position of the radio, checked again: a valid one with the time it had, else null. */
function loadPosition(v: unknown): MeshPosition | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Record<string, unknown>;
  if (typeof p.latitude !== 'number' || typeof p.longitude !== 'number' || !Number.isInteger(p.at)) return null;
  const at = p.at as number;
  const pos = toPosition(p.latitude, p.longitude, at);
  return pos && pos.at === at ? pos : null;
}
const STATES = new Set(['queued', 'sent', 'delivered', 'failed']);
const ACCOUNT = /^[0-9a-f-]{8,64}$|^local$/;

export const conversationOf = (t: MeshTarget) => (t.kind === 'channel' ? `ch:${t.index}` : `node:${t.id}`);

export function targetOf(conversation: string): MeshTarget {
  if (!CONVERSATION_ID.test(conversation)) throw new NotFoundException('There is no such conversation.');
  return conversation.startsWith('ch:') ? { kind: 'channel', index: Number(conversation.slice(3)) } : { kind: 'node', id: conversation.slice(5) };
}

function cleanMessage(m: unknown): StoredMessage | null {
  const r = m as Partial<StoredMessage> | null;
  if (!r || typeof r !== 'object' || !Number.isInteger(r.id) || typeof r.conversation !== 'string' || !CONVERSATION_ID.test(r.conversation)) return null;
  const text = str(r.text, MAX_TEXT);
  if (!text || num(r.at) === null) return null;
  const sentBy = r.sentBy && typeof r.sentBy.id === 'string' && typeof r.sentBy.name === 'string' ? { id: r.sentBy.id, name: r.sentBy.name.slice(0, MAX_NAME) } : null;
  return {
    id: r.id!,
    conversation: r.conversation,
    from: str(r.from, 32),
    fromName: str(r.fromName, MAX_NAME) ?? '',
    text,
    at: r.at!,
    mine: r.mine === true,
    state: typeof r.state === 'string' && STATES.has(r.state) ? r.state : null,
    error: str(r.error, 200),
    snr: num(r.snr),
    hops: num(r.hops),
    sentBy,
    ref: str(r.ref, 32),
  };
}

function cleanNode(n: unknown): MeshNode | null {
  const r = n as Partial<MeshNode> | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^(![0-9a-f]{8}|[0-9a-f]{12})$/.test(r.id)) return null;
  return {
    id: r.id,
    name: str(r.name, MAX_NAME) || r.id,
    shortName: str(r.shortName, 8),
    lastHeard: num(r.lastHeard),
    snr: num(r.snr),
    hops: num(r.hops),
    battery: num(r.battery),
    latitude: num(r.latitude),
    longitude: num(r.longitude),
    kind: str(r.kind, 32),
  };
}

/**
 * What the mesh said, kept in MESH_DATA_DIR/mesh.json: the messages (at
 * most MAX_MESSAGES, oldest dropped first), the nodes heard (at most
 * MAX_NODES), the radio's channels, and per account what it has read.
 * Everything here came from the radio or was sent through it; every field
 * is bounded when it arrives and again when the file is read.
 */
@Injectable()
export class MeshStore implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('MeshStore');
  private readonly file: JsonFile<Partial<Stored>>;
  private data: Stored = { nextId: 1, messages: [], nodes: [], channels: [], radio: null, reads: {} };
  private readonly nodes = new Map<string, MeshNode>();
  private flushTimer: NodeJS.Timeout | null = null;

  readonly changes$ = new Subject<MeshChange>();

  constructor(dir = MODULE_DIRS.mesh) {
    this.file = new JsonFile(join(dir, 'mesh.json'), () => ({}), { mode: 0o600 });
  }

  async onModuleInit(): Promise<void> {
    const raw = await this.file.load();
    const messages = (Array.isArray(raw.messages) ? raw.messages : [])
      .map(cleanMessage)
      .filter((m): m is StoredMessage => !!m)
      .sort((a, b) => a.id - b.id)
      .slice(-MAX_MESSAGES);
    // a message still waiting when core stopped never went out
    for (const m of messages) {
      if (m.state === 'queued') {
        m.state = 'failed';
        m.error = 'Outpost restarted before it was sent.';
      }
    }
    for (const n of (Array.isArray(raw.nodes) ? raw.nodes : []).map(cleanNode)) if (n && this.nodes.size < MAX_NODES) this.nodes.set(n.id, n);
    const channels = (Array.isArray(raw.channels) ? raw.channels : [])
      .filter((c): c is MeshChannel => !!c && Number.isInteger(c.index) && c.index >= 0 && c.index <= 7)
      .map((c) => ({ index: c.index, name: str(c.name, MAX_NAME) ?? '' }));
    // read marks only for conversations that still have messages: the rest went with them
    const present = new Set(messages.map((m) => m.conversation));
    const reads: Stored['reads'] = {};
    if (raw.reads && typeof raw.reads === 'object') {
      for (const [user, convs] of Object.entries(raw.reads)) {
        if (!ACCOUNT.test(user) || !convs || typeof convs !== 'object') continue;
        const r: Record<string, number> = {};
        for (const [key, id] of Object.entries(convs)) if (CONVERSATION_ID.test(key) && present.has(key) && Number.isInteger(id)) r[key] = id;
        reads[user] = r;
      }
    }
    const nextId = Math.max(Number(raw.nextId) || 1, ...messages.map((m) => m.id + 1));
    this.data = { nextId, messages, nodes: [], channels, radio: null, reads };
    if (raw.radio && typeof raw.radio === 'object' && typeof raw.radio.id === 'string') {
      const r = raw.radio;
      this.data.radio = {
        id: clean(r.id, 32),
        name: str(r.name, MAX_NAME) ?? '',
        shortName: str(r.shortName, 8),
        firmware: r.firmware === 'meshcore' ? 'meshcore' : 'meshtastic',
        firmwareVersion: str(r.firmwareVersion, 40),
        model: str(r.model, MAX_NAME),
        position: loadPosition(r.position),
      };
    }
    if (messages.length) this.logger.log(`Loaded ${messages.length} messages and ${this.nodes.size} nodes`);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.flushTimer) await this.flush();
  }

  // ----------------------------------------------------------- radio ----

  get radio(): MeshRadio | null {
    return this.data.radio;
  }

  get channels(): MeshChannel[] {
    return this.data.channels;
  }

  /** The radio connected; the same radio without a position now keeps the last one it reported. */
  setRadio(radio: MeshRadio): void {
    const before = this.data.radio;
    this.data.radio = { ...radio, position: radio.position ?? (before?.id === radio.id ? before.position : null) };
    // the radio itself is no node heard (it may have been stored as one before it was known)
    this.nodes.delete(radio.id);
    this.schedule();
  }

  /** The radio reported where it is now. */
  setPosition(position: MeshPosition): void {
    if (!this.data.radio) return;
    this.data.radio = { ...this.data.radio, position: { ...position } };
    this.schedule();
  }

  setChannels(channels: MeshChannel[]): void {
    this.data.channels = channels.filter((c) => c.index >= 0 && c.index <= 7).slice(0, 8);
    this.schedule();
  }

  node(id: string): MeshNode | undefined {
    return this.nodes.get(id);
  }

  /** Messages kept here, and those of the last 24 hours. */
  messageCounts(now = Math.floor(Date.now() / 1000)): MeshMessageCounts {
    const c: MeshMessageCounts = { received: 0, sent: 0, delivered: 0, failed: 0, received24h: 0, sent24h: 0 };
    const day = now - 86_400;
    for (const m of this.data.messages) {
      if (!m.mine) {
        c.received++;
        if (m.at > day) c.received24h++;
        continue;
      }
      c.sent++;
      if (m.at > day) c.sent24h++;
      if (m.state === 'delivered') c.delivered++;
      else if (m.state === 'failed') c.failed++;
    }
    return c;
  }

  /** Nodes known here, by when they were last heard. */
  nodeCounts(now = Math.floor(Date.now() / 1000)): MeshNodeCounts {
    const c: MeshNodeCounts = { total: this.nodes.size, heard15m: 0, heard1h: 0, heard24h: 0, located: 0 };
    for (const n of this.nodes.values()) {
      if (n.latitude !== null && n.longitude !== null) c.located++;
      if (!n.lastHeard) continue;
      const ago = now - n.lastHeard;
      if (ago <= 900) c.heard15m++;
      if (ago <= 3600) c.heard1h++;
      if (ago <= 86_400) c.heard24h++;
    }
    return c;
  }

  nodeList(): MeshNode[] {
    return [...this.nodes.values()].sort((a, b) => (b.lastHeard ?? 0) - (a.lastHeard ?? 0));
  }

  upsertNode(node: MeshNode): void {
    const n = cleanNode(node);
    if (!n || n.id === this.data.radio?.id) return;
    if (!this.nodes.has(n.id) && this.nodes.size >= MAX_NODES) {
      // the least recently heard makes room
      let oldest: MeshNode | null = null;
      for (const x of this.nodes.values()) if (!oldest || (x.lastHeard ?? 0) < (oldest.lastHeard ?? 0)) oldest = x;
      if (oldest) this.nodes.delete(oldest.id);
    }
    this.nodes.set(n.id, n);
    this.schedule();
    this.changes$.next({ type: 'node', node: n });
  }

  // -------------------------------------------------------- messages ----

  private add(m: Omit<StoredMessage, 'id'>): StoredMessage {
    const msg = { ...m, id: this.data.nextId++ };
    this.data.messages.push(msg);
    if (this.data.messages.length > MAX_MESSAGES) this.data.messages.splice(0, this.data.messages.length - MAX_MESSAGES);
    this.schedule();
    this.changes$.next({ type: 'message', message: msg });
    return msg;
  }

  addReceived(t: ReceivedText): StoredMessage {
    const node = t.from ? this.nodes.get(t.from) : undefined;
    return this.add({
      conversation: conversationOf(t.target),
      from: t.from,
      fromName: clean(t.fromName ?? node?.name ?? t.from ?? '?', MAX_NAME),
      text: clean(t.text, MAX_TEXT),
      at: now(),
      mine: false,
      state: null,
      error: null,
      snr: t.snr,
      hops: t.hops,
      sentBy: null,
      ref: null,
    });
  }

  addSent(conversation: string, text: string, user: SessionUser): StoredMessage {
    return this.add({
      conversation,
      from: this.data.radio?.id ?? null,
      fromName: this.data.radio?.name ?? '',
      text,
      at: now(),
      mine: true,
      state: 'queued',
      error: null,
      snr: null,
      hops: null,
      sentBy: { id: user.id, name: user.username },
      ref: null,
    });
  }

  /** A sent message's new state; REF (the driver's) to match its confirmation later. */
  update(id: number, state: MeshMessageState, patch: { ref?: string | null; error?: string | null } = {}): void {
    const m = this.data.messages.find((x) => x.id === id);
    if (!m) return;
    // a confirmation may beat the "sent" that would come before it
    if (m.state === 'delivered' && state === 'sent') return;
    m.state = state;
    if (patch.ref !== undefined) m.ref = patch.ref;
    if (patch.error !== undefined) m.error = patch.error ? clean(patch.error, 200) : null;
    this.schedule();
    this.changes$.next({ type: 'message', message: m });
  }

  /** The radio's confirmation of a sent message. */
  confirm(ref: string, ok: boolean, error: string | null): void {
    for (let i = this.data.messages.length - 1; i >= 0; i--) {
      const m = this.data.messages[i];
      if (m.mine && m.ref === ref) {
        // a channel message no radio passed on may still have been heard: it stays sent
        if (!ok && m.conversation.startsWith('ch:')) return;
        this.update(m.id, ok ? 'delivered' : 'failed', { error: ok ? null : error });
        return;
      }
    }
  }

  // ----------------------------------------------------------- views ----

  view(m: StoredMessage, viewer: { role: string }): MeshMessage {
    return {
      id: m.id,
      conversation: m.conversation,
      from: m.from,
      fromName: m.fromName,
      text: m.text,
      at: m.at,
      mine: m.mine,
      state: m.state,
      error: m.error,
      snr: m.snr,
      hops: m.hops,
      sentBy: viewer.role === 'admin' ? (m.sentBy?.name ?? null) : null,
    };
  }

  private name(conversation: string): string {
    const t = targetOf(conversation);
    if (t.kind === 'channel') return this.data.channels.find((c) => c.index === t.index)?.name ?? '';
    return this.nodes.get(t.id)?.name ?? t.id;
  }

  /** The radio's channels, then the direct conversations, newest first. */
  conversations(user: SessionUser): MeshConversation[] {
    const reads = this.data.reads[user.id] ?? {};
    const last = new Map<string, StoredMessage>();
    const unread = new Map<string, number>();
    for (const m of this.data.messages) {
      last.set(m.conversation, m);
      if (!m.mine && m.id > (reads[m.conversation] ?? 0)) unread.set(m.conversation, (unread.get(m.conversation) ?? 0) + 1);
    }
    const out: MeshConversation[] = this.data.channels.map((c) => {
      const id = `ch:${c.index}`;
      const l = last.get(id);
      return { id, kind: 'channel', name: c.name, last: l ? this.view(l, user) : null, unread: unread.get(id) ?? 0 };
    });
    const direct = [...last.values()]
      .filter((m) => m.conversation.startsWith('node:'))
      .sort((a, b) => b.id - a.id)
      .map((l) => ({ id: l.conversation, kind: 'direct' as const, name: this.name(l.conversation), last: this.view(l, user), unread: unread.get(l.conversation) ?? 0 }));
    return [...out, ...direct];
  }

  page(conversation: string, viewer: SessionUser, before?: number): MeshPage {
    targetOf(conversation);
    const all = this.data.messages.filter((m) => m.conversation === conversation && (before === undefined || m.id < before));
    const messages = all.slice(-PAGE).map((m) => this.view(m, viewer));
    return { messages, more: all.length > PAGE };
  }

  /**
   * Marks USER's messages in CONVERSATION read up to UPTO. Only a conversation
   * with messages gets a mark, so made-up ids can't grow the file.
   */
  read(user: SessionUser, conversation: string, upTo: number): void {
    targetOf(conversation);
    if (!this.data.messages.some((m) => m.conversation === conversation)) return;
    const reads = (this.data.reads[user.id] ??= {});
    if ((reads[conversation] ?? 0) >= upTo) return;
    reads[conversation] = Math.min(upTo, this.data.nextId - 1);
    this.schedule();
  }

  // ------------------------------------------------------------ disk ----

  private schedule(): void {
    this.flushTimer ??= setTimeout(() => void this.flush(), FLUSH_MS);
  }

  async flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    try {
      await this.file.save({ ...this.data, nodes: [...this.nodes.values()] });
    } catch (err) {
      this.logger.error(`Saving ${this.file.path} failed: ${(err as Error).message}`);
    }
  }
}
