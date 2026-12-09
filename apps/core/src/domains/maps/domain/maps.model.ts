// The maps domain's internal shapes (what the maps container's
// @outpost/maps-shared described): regions on disk, search results kept on
// the server, the sync wire of the places on the map. The API contract the
// web app sees is maps.dto.ts.

export type Bbox = [minLon: number, minLat: number, maxLon: number, maxLat: number];

export type Polygon = { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] };

/** One downloaded region, as kept in MAPS_DATA_DIR/regions.json. */
export type RegionRecord = {
  /** url-safe id, e.g. "switzerland" */
  name: string;
  label: string;
  source: 'geofabrik' | 'nominatim';
  bbox: Bbox;
  center: [lon: number, lat: number];
  minzoom: number;
  maxzoom: number;
  /** protomaps build date, YYYYMMDD */
  build: string;
  bytes: number;
  addedAt: string;
  /** the boundary the extract was cut to (simplified) */
  polygon?: Polygon;
};

export const THEMES = ['light', 'dark', 'white', 'grayscale', 'black'] as const;
export type Theme = (typeof THEMES)[number];
export const isTheme = (value: string): value is Theme => (THEMES as readonly string[]).includes(value);

export const MAX_ZOOM = 15;
export const DEFAULT_MAXZOOM = 15;

/** A region id: lowercase letters, digits and dashes. It becomes a file and folder name. */
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A search result with its full boundary, kept on the server (the browser gets an id). */
export type Place = {
  name: string;
  label: string;
  detail: string;
  source: 'geofabrik' | 'nominatim';
  bbox: Bbox;
  polygon: Polygon;
};

// ------------------------------------------------- places on the map ---

export const PLACE_NAME_MAX = 80;
/** UTF-16 units, not characters: one emoji with modifiers can be several units. */
export const PLACE_EMOJI_MAX = 8;

/**
 * What a place is, for its marker's icon: the things people need to find
 * (or avoid) in an emergency. `place` is the plain one, and what a place
 * from an older outpost or with a kind this version doesn't know becomes.
 */
export const PLACE_KINDS = ['place', 'camp', 'meeting', 'medical', 'water', 'resource', 'power', 'comms', 'landing', 'danger', 'blocked'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
export const DEFAULT_PLACE_KIND: PlaceKind = 'place';
/** A kind in words, for text core writes (search; English like every text from core). */
export const PLACE_KIND_NAMES: Record<PlaceKind, string> = {
  place: 'Place',
  camp: 'Camp / shelter',
  meeting: 'Meeting point',
  medical: 'Medical',
  water: 'Water',
  resource: 'Supplies',
  power: 'Power',
  comms: 'Radio / comms',
  landing: 'Landing zone',
  danger: 'Danger',
  blocked: 'Blocked route',
};

/** A place on the map as another outpost gets it (the wire of sync, unchanged from the maps container). */
export type SyncPoi = {
  id: string;
  name: string;
  emoji: string;
  /** missing from outposts before place kinds: such a change keeps the kind it has here */
  kind?: PlaceKind;
  lat: number;
  lon: number;
  createdAt: string;
  updatedAt: string;
  origin: string;
  originName: string;
  hlc: string;
};

/** A deleted place, remembered so a sync doesn't bring it back (deletedAt: ISO time). */
export type PoiTombstoneWire = { id: string; origin: string | null; hlc: string; deletedAt: string };

/** Places and deletions changed after a seq. */
export type PoiChanges = { pois: SyncPoi[]; tombstones: PoiTombstoneWire[]; next: number; more: boolean };

export type ApplyPoisResult = { added: number; updated: number; deleted: number; skipped: number };

// ------------------------------------------------------- planned routes ---

export const ROUTE_NAME_MAX = 80;
export const ROUTE_NOTE_MAX = 1000;
/** points in one route: a planned line, not a recorded track */
export const ROUTE_POINTS_MAX = 500;
/** How a route is travelled, for the time estimate the web app shows. */
export const ROUTE_TRAVEL = ['foot', 'bike', 'car'] as const;
export type RouteTravel = (typeof ROUTE_TRAVEL)[number];

/** A planned route as another outpost gets it (its creator stays here). */
export type SyncRoute = {
  id: string;
  name: string;
  note: string;
  travel: RouteTravel;
  /** [lon, lat], in order */
  points: [number, number][];
  createdAt: string;
  updatedAt: string;
  origin: string;
  originName: string;
  hlc: string;
};

/** Routes and deletions changed after a seq (sync's peer/routes, a bundle's records/routes.json). */
export type RouteChanges = { routes: SyncRoute[]; tombstones: PoiTombstoneWire[]; next: number; more: boolean };

/** What sync hands to an import: a region archive at a URL, with its registry record. */
export type ImportRegionRequest = {
  url: string;
  region: Omit<RegionRecord, 'addedAt'> & { addedAt?: string };
  force?: boolean;
};
