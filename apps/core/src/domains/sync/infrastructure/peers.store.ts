import { Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { CORE_DATA_DIR, JsonFile } from '../../../platform/storage/json-file';
import { parseCa, peerKey, setPins } from '../../../platform/tls/pinned-fetch';
import { secureBase } from './peer-url';
import { DATASETS, type Dataset, type DatasetProfile, type LastSync, type PeerView, type SyncProfile } from '../domain/sync.dto';

export type StoredPeer = {
  id: string;
  name: string;
  url: string;
  /** the pairing secret, base64 */
  secret: string;
  pairedAt: number;
  /** its clock minus ours (ms), learned at pairing and kept up to date */
  offsetMs: number;
  profile: SyncProfile;
  /** automatic sync with it (default off: only by hand) */
  auto: boolean;
  lastSync: LastSync | null;
  /**
   * its certificate authority (PEM), pinned: every sync with it goes over
   * HTTPS that trusts this one only (PeerClient). Fetched once after
   * pairing, vouched for by the pairing secret (caProof); absent until then.
   */
  ca?: string;
};

/** Per peer: where the last sync stopped. */
export type PeerState = {
  /** the peer's board seq up to which this instance has its changes */
  boardCursor: number;
  /** the peer's POI seq (maps container) up to which this instance has its changes */
  poiCursor: number;
  /** the peer's routes seq up to which this instance has its changes */
  routeCursor: number;
  /** the peer's notes seq up to which this instance has its changes */
  notesCursor: number;
  /** the peer's missions seq up to which this instance has its changes */
  missionsCursor: number;
  /** Files received from the peer: path -> sha256 as received (to tell an update from a local change) */
  files: Record<string, string>;
};

export const SYNC_DIR = join(CORE_DATA_DIR, 'sync');

const off = (): DatasetProfile => ({ send: false, receive: false, items: null });
export const emptyProfile = (): SyncProfile => ({ board: off(), supplies: off(), files: off(), maps: off(), library: off(), notes: off(), missions: off(), translate: off() });

const ITEM = /^[^\0\n]{1,1024}$/;

/** A profile from the web app or the file, checked: unknown keys dropped, items as strings. */
export function cleanProfile(raw: unknown): SyncProfile {
  const out = emptyProfile();
  const r = (raw ?? {}) as Partial<Record<Dataset, Partial<DatasetProfile>>>;
  for (const d of DATASETS) {
    const p = r[d];
    if (!p || typeof p !== 'object') continue;
    const items = Array.isArray(p.items) ? [...new Set(p.items.filter((i): i is string => typeof i === 'string' && ITEM.test(i)))].slice(0, 1000) : null;
    out[d] = { send: p.send === true, receive: p.receive === true, items: d === 'supplies' || d === 'notes' || d === 'missions' ? null : items };
  }
  return out;
}

/**
 * The paired instances: CORE_DATA_DIR/sync/peers.json (mode 600, it holds
 * the pairing secrets) and sync/peers/<id>.json with where the last sync
 * with each stopped.
 */
@Injectable()
export class PeersStore implements OnModuleInit, OnModuleDestroy {
  private readonly file = new JsonFile<{ peers?: StoredPeer[] }>(join(SYNC_DIR, 'peers.json'), () => ({}), { mode: 0o600, critical: true });
  private peers: StoredPeer[] = [];

  onModuleDestroy(): void {
    setPins(new Map());
  }

  async onModuleInit(): Promise<void> {
    const raw = await this.file.load();
    this.peers = (Array.isArray(raw.peers) ? raw.peers : [])
      .filter((p) => typeof p?.id === 'string' && typeof p.secret === 'string')
      .map((p) => ({
        ...p,
        profile: cleanProfile(p.profile),
        auto: p.auto === true,
        offsetMs: Number(p.offsetMs) || 0,
        lastSync: p.lastSync ? { ...p.lastSync, auto: p.lastSync.auto === true } : null,
        ca: parseCa(p.ca) ? p.ca : undefined,
      }));
    this.pin();
  }

  /**
   * Each peer's pinned CA, for the peer client (peerKey) and for its HTTPS
   * origin, which the maps and library domains' downloads of its signed
   * links use (outpostFetch). An unpaired peer's agent is closed.
   */
  private pin(): void {
    const want = new Map<string, string>();
    for (const p of this.peers) {
      if (!p.ca) continue;
      want.set(peerKey(p.id), p.ca);
      try {
        want.set(secureBase(p.url), p.ca);
      } catch {
        // not an address
      }
    }
    setPins(want);
  }

  list(): StoredPeer[] {
    return [...this.peers];
  }

  find(id: string): StoredPeer | undefined {
    return this.peers.find((p) => p.id === id);
  }

  get(id: string): StoredPeer {
    const p = this.find(id);
    if (!p) throw new NotFoundException('That device is not paired (any more).');
    return p;
  }

  secret(peer: StoredPeer): Buffer {
    return Buffer.from(peer.secret, 'base64');
  }

  view(p: StoredPeer, lastSeen: number | null = null, nearby = false): PeerView {
    return { id: p.id, name: p.name, url: p.url, pairedAt: p.pairedAt, profile: p.profile, auto: p.auto, lastSeen, lastSync: p.lastSync, nearby };
  }

  /** Adds or replaces (pairing again) a peer; a new pairing keeps the old profile and auto setting. */
  async upsert(peer: Omit<StoredPeer, 'profile' | 'lastSync' | 'auto' | 'ca'>): Promise<StoredPeer> {
    const old = this.find(peer.id);
    // a new pairing: its certificate is exchanged again (a new secret vouches for it)
    const next: StoredPeer = { ...peer, profile: old?.profile ?? emptyProfile(), auto: old?.auto ?? false, lastSync: old?.lastSync ?? null };
    this.peers = [...this.peers.filter((p) => p.id !== peer.id), next];
    await this.save();
    return next;
  }

  async update(id: string, change: Partial<Omit<StoredPeer, 'id' | 'secret'>>): Promise<StoredPeer> {
    const p = this.get(id);
    Object.assign(p, change);
    await this.save();
    return p;
  }

  async remove(id: string): Promise<void> {
    this.peers = this.peers.filter((p) => p.id !== id);
    await this.save();
    await rm(this.stateFile(id).path, { force: true });
  }

  private stateFile(id: string): JsonFile<Partial<PeerState>> {
    return new JsonFile<Partial<PeerState>>(join(SYNC_DIR, 'peers', `${id.replace(/[^0-9a-f-]/g, '')}.json`), () => ({}));
  }

  async state(id: string): Promise<PeerState> {
    const raw = await this.stateFile(id).load();
    return { boardCursor: Number(raw.boardCursor) || 0, poiCursor: Number(raw.poiCursor) || 0, routeCursor: Number(raw.routeCursor) || 0, notesCursor: Number(raw.notesCursor) || 0, missionsCursor: Number(raw.missionsCursor) || 0, files: raw.files && typeof raw.files === 'object' ? raw.files : {} };
  }

  async saveState(id: string, state: PeerState): Promise<void> {
    await this.stateFile(id).save(state);
  }

  private save(): Promise<void> {
    this.pin();
    return this.file.save({ peers: this.peers });
  }
}
