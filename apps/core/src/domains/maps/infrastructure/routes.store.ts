import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { formatHlc, plausibleHlc } from '../../../platform/instance/hlc';
import { InstanceService } from '../../../platform/instance/instance.service';
import { ByteBudget } from '../../../platform/storage/byte-budget';
import { JsonFile } from '../../../platform/storage/json-file';
import { jsonSize, pruneTombstones, remoteDeletedAt, remoteWins, type Tombstone } from '../../../platform/sync/record-merge';
import type { CreateRouteRequest, Route, UpdateRouteRequest } from '../domain/maps.dto';
import {
  ROUTE_NAME_MAX,
  ROUTE_NOTE_MAX,
  ROUTE_POINTS_MAX,
  ROUTE_TRAVEL,
  type ApplyPoisResult,
  type Bbox,
  type RouteChanges,
  type RouteTravel,
  type SyncRoute,
} from '../domain/maps.model';

/** planned routes in all */
export const MAX_ROUTES = 2_000;
/** entries one applyRemote() takes (a bundle holds everything at once) */
const MAX_APPLY = 10_000;
/** routes.json in all (ROUTES_MAX_MB); 2 000 routes of 500 points take about 30 MB, most are far shorter */
const DEFAULT_MAX_MB = 16;
const FULL = 'The planned routes are full (ROUTES_MAX_MB). Delete old ones first.';

/** One planned route, as kept in routes.json. Times are ISO strings (as the API shows them). */
export type StoredRoute = SyncRoute & {
  /** the account that drew it here; null: from another outpost. Never synced. */
  createdBy: { id: string; name: string } | null;
  seq: number;
};

export type RoutesFile = { seq: number; routes: StoredRoute[]; tombstones: Tombstone[] };

const ID = /^[0-9a-f-]{36}$/;
const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Routes people plan on the map: a line drawn through points, with a name,
 * a note and how it is travelled. Kept by core in CORE_DATA_DIR/routes.json,
 * held in memory, every change saved at once.
 *
 * Anyone may change a route (they are planned together); deleting one is
 * for whoever drew it or an admin, and a route from another outpost is an
 * admin's. Synced with the maps dataset like the places: every change gets
 * this instance's HLC and the next `seq`, a deletion leaves a tombstone,
 * per route the later HLC wins.
 */
@Injectable()
export class RoutesStore implements OnModuleInit {
  private readonly file = JsonFile.inDataDir<Partial<RoutesFile>>('routes.json', () => ({}));
  private data: RoutesFile = { seq: 0, routes: [], tombstones: [] };
  private readonly byId = new Map<string, StoredRoute>();
  private readonly budget = ByteBudget.fromEnv('ROUTES_MAX_MB', DEFAULT_MAX_MB);

  constructor(private readonly instance: InstanceService) {}

  async onModuleInit(): Promise<void> {
    await this.load();
  }

  /** (Re)reads routes.json. */
  async load(): Promise<void> {
    const raw = await this.file.load();
    const routes: StoredRoute[] = [];
    const seen = new Set<string>();
    for (const r of Array.isArray(raw.routes) ? raw.routes : []) {
      const clean = cleanStored(r);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      clean.origin ||= this.instance.id;
      clean.hlc = plausibleHlc(clean.hlc) ? clean.hlc : formatHlc(Math.max(0, Date.parse(clean.updatedAt) || 0), 0, this.instance.id);
      this.instance.receive(clean.hlc);
      routes.push(clean);
    }
    const tombstones = (Array.isArray(raw.tombstones) ? raw.tombstones : []).filter((t) => typeof t?.uid === 'string' && typeof t.hlc === 'string');
    let seq = [...routes, ...tombstones].reduce((max, r) => Math.max(max, Number(r.seq) || 0), Number(raw.seq) || 0);
    for (const r of routes) if (!r.seq) r.seq = ++seq;
    this.data = { seq, routes, tombstones };
    this.byId.clear();
    this.budget.clear();
    for (const r of routes) {
      this.byId.set(r.id, r);
      this.budget.set(r.id, jsonSize(r));
    }
  }

  count(): number {
    return this.data.routes.length;
  }

  /** Every route, oldest first. */
  list(user: SessionUser | undefined): Route[] {
    return [...this.data.routes].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).map((r) => this.view(r, user));
  }

  get(id: string, user: SessionUser | undefined): Route | undefined {
    const r = this.byId.get(id);
    return r ? this.view(r, user) : undefined;
  }

  async create(body: CreateRouteRequest, user: SessionUser | undefined): Promise<Route> {
    if (this.data.routes.length >= MAX_ROUTES) throw new ConflictException(`There are ${MAX_ROUTES} planned routes already. Delete old ones first.`);
    const at = new Date().toISOString();
    const r: StoredRoute = {
      id: randomUUID(),
      name: parseName(body?.name),
      note: parseNote(body?.note),
      travel: body?.travel === undefined ? 'foot' : parseTravel(body.travel),
      points: parsePoints(body?.points),
      createdAt: at,
      updatedAt: at,
      origin: this.instance.id,
      originName: this.instance.name,
      hlc: this.instance.now(),
      createdBy: user ? { id: user.id, name: user.username } : null,
      seq: ++this.data.seq,
    };
    const size = jsonSize(r);
    if (!this.budget.fits(r.id, size)) throw new ConflictException(FULL);
    this.data.routes.push(r);
    this.byId.set(r.id, r);
    this.budget.set(r.id, size);
    await this.save();
    return this.view(r, user);
  }

  /** Only the fields present in BODY change. Open to every account, like the places. */
  async update(id: string, body: UpdateRouteRequest, user: SessionUser | undefined): Promise<Route> {
    const r = this.find(id);
    const next = { ...r };
    if (body?.name !== undefined) next.name = parseName(body.name);
    if (body?.note !== undefined) next.note = parseNote(body.note);
    if (body?.travel !== undefined) next.travel = parseTravel(body.travel);
    if (body?.points !== undefined) next.points = parsePoints(body.points);
    const size = jsonSize(next);
    if (!this.budget.fits(id, size)) throw new ConflictException(FULL);
    Object.assign(r, next, { updatedAt: new Date().toISOString(), hlc: this.instance.now(), seq: ++this.data.seq });
    this.budget.set(id, jsonSize(r));
    await this.save();
    return this.view(r, user);
  }

  /** Deletes a route (its creator or an admin); the tombstone tells other outposts. Returns its name. */
  async remove(id: string, user: SessionUser | undefined): Promise<string> {
    const r = this.find(id);
    if (!this.owns(r, user)) throw new ForbiddenException('Only an admin or whoever drew it can delete this route.');
    this.data.routes = this.data.routes.filter((x) => x !== r);
    this.byId.delete(id);
    this.budget.delete(id);
    this.data.tombstones = this.data.tombstones.filter((t) => t.uid !== id);
    this.data.tombstones.push({ uid: id, origin: r.origin, hlc: this.instance.now(), seq: ++this.data.seq, deletedAt: nowSeconds() });
    this.data.tombstones = pruneTombstones(this.data.tombstones);
    await this.save();
    return r.name;
  }

  // ------------------------------------------------------------- sync ----

  /**
   * Routes and tombstones changed after SINCE, oldest change first, at most
   * LIMIT. BOXES limits the routes to those with a point inside one of them
   * (null: all); tombstones always go along (they carry no content).
   */
  changes(since: number, boxes: Bbox[] | null, limit = 200): RouteChanges {
    const inside = (r: StoredRoute) => !boxes || r.points.some(([lon, lat]) => boxes.some((b) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]));
    type Item = { seq: number; r?: StoredRoute; t?: Tombstone };
    const items: Item[] = [
      ...this.data.routes.filter((r) => r.seq > since).map((r) => ({ seq: r.seq, r })),
      ...this.data.tombstones.filter((t) => t.seq > since).map((t) => ({ seq: t.seq, t })),
    ].sort((a, b) => a.seq - b.seq);
    const page = items.slice(0, limit);
    const more = items.length > page.length;
    return {
      routes: page.flatMap(({ r }) => (r && inside(r) ? [toSync(r)] : [])),
      tombstones: page.flatMap(({ t }) => (t ? [{ id: t.uid, origin: t.origin || null, hlc: t.hlc, deletedAt: new Date(t.deletedAt * 1000).toISOString() }] : [])),
      next: more ? page[page.length - 1].seq : Math.max(since, this.data.seq),
      more,
    };
  }

  /** Merges routes and tombstones from another outpost (untrusted: every field checked); per route the later HLC wins. */
  async applyRemote(rawRoutes: unknown, rawTombs: unknown): Promise<ApplyPoisResult> {
    const result: ApplyPoisResult = { added: 0, updated: 0, deleted: 0, skipped: 0 };
    const routes = Array.isArray(rawRoutes) ? rawRoutes : [];
    const tombs = Array.isArray(rawTombs) ? rawTombs : [];
    if (routes.length + tombs.length > MAX_APPLY) throw new BadRequestException(`At most ${MAX_APPLY} routes and deletions at once.`);
    const tombById = new Map(this.data.tombstones.map((t) => [t.uid, t]));
    for (const raw of routes) {
      const r = cleanSync(raw);
      if (!r) {
        result.skipped += 1;
        continue;
      }
      this.instance.receive(r.hlc);
      const local = this.byId.get(r.id);
      if (!remoteWins(local ?? tombById.get(r.id), r)) continue;
      const fields = { name: r.name, note: r.note, travel: r.travel, points: r.points, origin: r.origin, originName: r.originName, hlc: r.hlc };
      if (local) {
        const size = jsonSize({ ...local, ...fields });
        if (!this.budget.fits(r.id, size)) {
          result.skipped += 1;
          continue;
        }
        Object.assign(local, fields, { updatedAt: r.updatedAt, seq: ++this.data.seq });
        this.budget.set(r.id, size);
        result.updated += 1;
      } else {
        const stored: StoredRoute = { id: r.id, ...fields, createdAt: r.createdAt, updatedAt: r.updatedAt, createdBy: null, seq: 0 };
        const size = jsonSize(stored);
        if (this.byId.size >= MAX_ROUTES || !this.budget.fits(r.id, size)) {
          result.skipped += 1;
          continue;
        }
        stored.seq = ++this.data.seq;
        tombById.delete(r.id);
        this.byId.set(r.id, stored);
        this.budget.set(r.id, size);
        result.added += 1;
      }
    }
    for (const raw of tombs) {
      const t = raw as { id?: unknown; origin?: unknown; hlc?: unknown; deletedAt?: unknown } | null;
      if (!t || typeof t.id !== 'string' || !ID.test(t.id) || !plausibleHlc(t.hlc)) {
        result.skipped += 1;
        continue;
      }
      const hlc = t.hlc;
      this.instance.receive(hlc);
      const local = this.byId.get(t.id);
      if (!remoteWins(local ?? tombById.get(t.id), { hlc })) continue;
      if (local) {
        this.byId.delete(t.id);
        this.budget.delete(t.id);
        result.deleted += 1;
      }
      const ms = typeof t.deletedAt === 'string' ? Date.parse(t.deletedAt) : NaN;
      const deletedAt = remoteDeletedAt(Number.isNaN(ms) ? undefined : Math.floor(ms / 1000));
      const origin = typeof t.origin === 'string' && ID.test(t.origin) ? t.origin : '';
      tombById.set(t.id, { uid: t.id, origin, hlc, deletedAt, seq: ++this.data.seq });
    }
    this.data.routes = [...this.byId.values()];
    this.data.tombstones = pruneTombstones([...tombById.values()]);
    if (result.added + result.updated + result.deleted > 0 || tombs.length) await this.save();
    return result;
  }

  private owns(r: StoredRoute, user: SessionUser | undefined): boolean {
    return !!user && (user.role === 'admin' || (!!r.createdBy && r.createdBy.id === user.id));
  }

  private view(r: StoredRoute, user: SessionUser | undefined): Route {
    return {
      id: r.id,
      name: r.name,
      note: r.note,
      travel: r.travel,
      points: r.points.map(([lon, lat]) => [lon, lat]),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      createdBy: r.createdBy?.name ?? null,
      originName: r.origin && r.origin !== this.instance.id ? r.originName || null : null,
      canDelete: this.owns(r, user),
    };
  }

  private find(id: string): StoredRoute {
    const r = this.byId.get(id);
    if (!r) throw new NotFoundException('That route is not planned (any more).');
    return r;
  }

  private save(): Promise<void> {
    return this.file.save(this.data);
  }
}

function toSync(r: StoredRoute): SyncRoute {
  return {
    id: r.id,
    name: r.name,
    note: r.note,
    travel: r.travel,
    points: r.points,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    origin: r.origin,
    originName: r.originName,
    hlc: r.hlc,
  };
}

const isoOrNow = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : new Date().toISOString());

/** A stored route, checked (a hand-edited file); null when unusable. */
function cleanStored(raw: unknown): StoredRoute | null {
  const r = raw as Partial<StoredRoute> | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !ID.test(r.id)) return null;
  try {
    const by = r.createdBy;
    return {
      id: r.id,
      name: parseName(r.name),
      note: parseNote(r.note),
      travel: parseTravel(r.travel ?? 'foot'),
      points: parsePoints(r.points),
      createdAt: isoOrNow(r.createdAt),
      updatedAt: isoOrNow(r.updatedAt),
      origin: typeof r.origin === 'string' && ID.test(r.origin) ? r.origin : '',
      originName: typeof r.originName === 'string' ? r.originName.slice(0, 40) : '',
      hlc: typeof r.hlc === 'string' ? r.hlc : '',
      createdBy: by && typeof by.id === 'string' && typeof by.name === 'string' ? { id: by.id, name: by.name.slice(0, 64) } : null,
      seq: Number.isSafeInteger(r.seq) && Number(r.seq) > 0 ? Number(r.seq) : 0,
    };
  } catch {
    return null;
  }
}

/** A route from another outpost: untrusted, every field checked like a request. */
function cleanSync(raw: unknown): SyncRoute | null {
  const r = raw as Partial<SyncRoute> | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !ID.test(r.id)) return null;
  if (typeof r.origin !== 'string' || !ID.test(r.origin) || !plausibleHlc(r.hlc)) return null;
  try {
    return {
      id: r.id,
      name: parseName(r.name),
      note: parseNote(r.note),
      // a way of travel this version doesn't know: on foot
      travel: (ROUTE_TRAVEL as readonly unknown[]).includes(r.travel) ? (r.travel as RouteTravel) : 'foot',
      points: parsePoints(r.points),
      createdAt: isoOrNow(r.createdAt),
      updatedAt: isoOrNow(r.updatedAt),
      origin: r.origin,
      originName: typeof r.originName === 'string' ? r.originName.slice(0, 40) : '',
      hlc: r.hlc,
    };
  } catch {
    return null;
  }
}

function parseName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException('name is required');
  const name = value.trim();
  if (name.length > ROUTE_NAME_MAX) throw new BadRequestException(`name must be at most ${ROUTE_NAME_MAX} characters`);
  return name;
}

function parseNote(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new BadRequestException('note must be text');
  const note = value.trim();
  if (note.length > ROUTE_NOTE_MAX) throw new BadRequestException(`note must be at most ${ROUTE_NOTE_MAX} characters`);
  return note;
}

function parseTravel(value: unknown): RouteTravel {
  if (!(ROUTE_TRAVEL as readonly unknown[]).includes(value)) throw new BadRequestException(`travel must be one of ${ROUTE_TRAVEL.join(', ')}`);
  return value as RouteTravel;
}

/** 2 to ROUTE_POINTS_MAX [lon, lat] pairs, rounded to 6 decimals (about 10 cm). */
export function parsePoints(value: unknown): [number, number][] {
  if (!Array.isArray(value) || value.length < 2) throw new BadRequestException('a route needs at least 2 points');
  if (value.length > ROUTE_POINTS_MAX) throw new BadRequestException(`a route has at most ${ROUTE_POINTS_MAX} points`);
  return value.map((p, i) => {
    if (!Array.isArray(p) || p.length !== 2) throw new BadRequestException(`point ${i + 1} must be [lon, lat]`);
    const [lon, lat] = p as unknown[];
    if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) throw new BadRequestException(`point ${i + 1}: lon must be between -180 and 180`);
    if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) throw new BadRequestException(`point ${i + 1}: lat must be between -90 and 90`);
    return [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];
  });
}
