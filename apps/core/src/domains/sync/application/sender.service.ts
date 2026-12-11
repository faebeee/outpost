import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { InstanceService } from '../../../platform/instance/instance.service';
import { BoardStore, type BoardChanges } from '../../board/infrastructure/board.store';
import { MissionsStore, type MissionChanges } from '../../missions/infrastructure/missions.store';
import { NotesStore, type NoteChanges } from '../../notes/infrastructure/notes.store';
import { POST_KINDS, type PostKind } from '../../board/domain/board.dto';
import { SharedFolder } from '../../files/infrastructure/shared-folder';
import { ContentDir, ZIM_FILE_PATTERN } from '../../library/infrastructure/content-dir';
import { assertMapsInstalled } from '../../maps/api/maps-installed.guard';
import { PlacesStore } from '../../maps/infrastructure/places.store';
import { RoutesStore } from '../../maps/infrastructure/routes.store';
import { RegistryService } from '../../maps/infrastructure/registry.service';
import { ModulesService } from '../../../platform/modules/modules.service';
import { SuppliesStore } from '../../supplies/infrastructure/supplies.store';
import { TranslateService } from '../../translate/application/translate.service';
import { parseSharedFileName, toShared } from '../../translate/infrastructure/catalog';
import { DATASETS, type Dataset, type SyncProfile } from '../domain/sync.dto';
import { WIRE_FEATURES, WIRE_VERSION, type BookWire, type FileEntryWire, type ModelWire, type Offered, type PoiChangesWire, type RouteChangesWire, type RegionWire, type SuppliesSnapshot } from '../domain/wire';
import { FilesIndex, inFolders } from '../infrastructure/files-index';

const REGION_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * What this instance gives away: to a paired peer (only what its profile
 * marks "send", with its items), or into a bundle. Every getter takes the
 * Offered it serves and refuses anything outside it, so a peer can never
 * get more than it was given.
 */
@Injectable()
export class SenderService {
  constructor(
    private readonly instance: InstanceService,
    private readonly board: BoardStore,
    private readonly supplies: SuppliesStore,
    private readonly folder: SharedFolder,
    private readonly filesIndex: FilesIndex,
    private readonly regionRegistry: RegistryService,
    private readonly places: PlacesStore,
    private readonly routes: RoutesStore,
    private readonly modules: ModulesService,
    private readonly content: ContentDir,
    private readonly notes: NotesStore,
    private readonly missions: MissionsStore,
    private readonly translate: TranslateService,
  ) {}

  /** From a peer's profile (send side), or every dataset in DATASETS (a bundle without peer). */
  offered(profile: SyncProfile | null, datasets: readonly Dataset[] = DATASETS): Offered {
    const out: Offered = { instance: { id: this.instance.id, name: this.instance.name }, version: WIRE_VERSION, datasets: {}, features: [...WIRE_FEATURES] };
    for (const d of DATASETS) {
      if (profile) {
        if (profile[d].send) out.datasets[d] = { items: d === 'supplies' ? null : profile[d].items };
      } else if (datasets.includes(d)) {
        out.datasets[d] = { items: null };
      }
    }
    return out;
  }

  private need(o: Offered, d: Dataset): { items: string[] | null } {
    const x = o.datasets[d];
    if (!x) throw new ForbiddenException(`This device doesn't share ${d} with you.`);
    return x;
  }

  boardChanges(o: Offered, since: number, limit = 200): BoardChanges {
    const { items } = this.need(o, 'board');
    const kinds = items ? (items.filter((k) => POST_KINDS.includes(k as PostKind)) as PostKind[]) : null;
    return this.board.changes(Math.max(0, since), kinds, limit);
  }

  /** The notes marked "share" (and deletions of shared ones) changed after SINCE. */
  notesChanges(o: Offered, since: number, limit = 100): NoteChanges {
    this.need(o, 'notes');
    return this.notes.changes(Math.max(0, since), limit);
  }

  /** The missions marked "share" (and deletions of shared ones) changed after SINCE. */
  missionsChanges(o: Offered, since: number, limit = 50): MissionChanges {
    this.need(o, 'missions');
    return this.missions.changes(Math.max(0, since), limit);
  }

  supplySnapshot(o: Offered): SuppliesSnapshot {
    this.need(o, 'supplies');
    return { items: this.supplies.items(), settings: this.supplies.settings(), status: this.supplies.status() };
  }

  files(o: Offered): Promise<FileEntryWire[]> {
    return this.filesIndex.list(this.need(o, 'files').items);
  }

  /** A shared file's bytes, if it is in what is offered. */
  async openFile(o: Offered, path: string): Promise<{ stream: Readable; size: number }> {
    const { items } = this.need(o, 'files');
    const [full, rel] = await this.folder.resolve(path);
    if (!rel || !inFolders(rel, items)) throw new ForbiddenException("That file isn't shared with you.");
    const st = await stat(full).catch(() => null);
    if (!st?.isFile()) throw new NotFoundException(`'${rel}' is not there (any more).`);
    return { stream: createReadStream(full), size: st.size };
  }

  /** The regions offered whose file is on disk. */
  async regions(o: Offered): Promise<RegionWire[]> {
    const { items } = this.need(o, 'maps');
    assertMapsInstalled(this.modules);
    // readAvailable: only regions whose file is on disk
    return (await this.regionRegistry.readAvailable()).filter((r) => !items || items.includes(r.name)) as RegionWire[];
  }

  /**
   * The places added on the map (POIs) changed after SINCE: all of them when
   * every region is shared, else those inside a shared region.
   */
  async poiChanges(o: Offered, since: number): Promise<PoiChangesWire> {
    const { items } = this.need(o, 'maps');
    const boxes = items ? (await this.regions(o)).map((r) => r.bbox as [number, number, number, number]) : null;
    if (boxes && !boxes.length) return { pois: [], tombstones: [], next: since, more: false };
    return this.places.changes(Math.max(0, since), boxes);
  }

  /** The planned routes changed after SINCE: all of them when every region is shared, else those touching a shared region. */
  async routeChanges(o: Offered, since: number): Promise<RouteChangesWire> {
    const { items } = this.need(o, 'maps');
    const boxes = items ? (await this.regions(o)).map((r) => r.bbox as [number, number, number, number]) : null;
    if (boxes && !boxes.length) return { routes: [], tombstones: [], next: since, more: false };
    return this.routes.changes(Math.max(0, since), boxes);
  }

  /** A region's .pmtiles file. */
  async regionPath(o: Offered, name: string): Promise<string> {
    const { items } = this.need(o, 'maps');
    if (!REGION_NAME.test(name) || (items && !items.includes(name)) || !this.modules.isInstalled('maps')) throw new ForbiddenException("That region isn't shared with you.");
    const path = this.regionRegistry.regionFile(name);
    if (!(await stat(path).then((s) => s.isFile(), () => false))) throw new NotFoundException(`Region ${name} is not there (any more).`);
    return path;
  }

  async books(o: Offered): Promise<BookWire[]> {
    const { items } = this.need(o, 'library');
    const out: BookWire[] = [];
    for (const [key, { file, size }] of await this.content.installed()) {
      if (!items || items.includes(key)) out.push({ key, file, bytes: size });
    }
    return out;
  }

  async bookPath(o: Offered, file: string): Promise<string> {
    const books = await this.books(o);
    const dir = this.content.path();
    if (!ZIM_FILE_PATTERN.test(file) || !dir || !books.some((b) => b.file === file)) throw new ForbiddenException("That book isn't shared with you.");
    return join(dir, 'zim', file);
  }

  /** Translate's models of the languages offered (both directions of each). */
  async models(o: Offered): Promise<ModelWire[]> {
    const { items } = this.need(o, 'translate');
    return (await this.translate.shared(items)).map(toShared);
  }

  /** One file of a shared model: NAME is "<pair>.<part>" ("de_en.model"). */
  async modelPath(o: Offered, name: string): Promise<string> {
    const { items } = this.need(o, 'translate');
    const f = parseSharedFileName(name);
    const path = f && this.modules.isInstalled('translate') ? await this.translate.sharedFile(items, f.pair, f.part) : null;
    if (!path) throw new ForbiddenException("That language isn't shared with you.");
    return path;
  }
}
