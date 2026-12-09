import type { Route, RouteTravel } from "@outpost/api-client";
import { pathMetres, type Bbox } from "./lib";

export type LonLat = [number, number];

/** At most this many points in one route (core's ROUTE_POINTS_MAX). */
export const ROUTE_POINTS_MAX = 500;
export const ROUTE_NAME_MAX = 80;
export const ROUTE_NOTE_MAX = 1000;

export const TRAVEL: readonly RouteTravel[] = ["foot", "bike", "car"];

/**
 * Average speeds for the estimate, in km/h: careful ones, for a planned line
 * over roads that may be damaged or blocked, not a router's figures.
 */
export const SPEED_KMH: Record<RouteTravel, number> = { foot: 4, bike: 12, car: 30 };

/** The route being drawn or changed: nothing is saved until SAVE. */
export type RouteDraft = {
  /** null: a new route */
  id: string | null;
  name: string;
  note: string;
  travel: RouteTravel;
  points: LonLat[];
};

export const toLonLat = (points: number[][]): LonLat[] => points.map((p) => [p[0] ?? 0, p[1] ?? 0]);

/** Length in metres. */
export function routeMetres(points: readonly (readonly [number, number])[]): number {
  return points.length < 2 ? 0 : pathMetres(points);
}

/** Minutes the route takes at the travel's speed, rounded up to 5 (never 0 for a real line). */
export function routeMinutes(metres: number, travel: RouteTravel): number {
  if (metres <= 0) return 0;
  const minutes = (metres / 1000 / SPEED_KMH[travel]) * 60;
  return Math.max(5, Math.ceil(minutes / 5) * 5);
}

/** The box around POINTS, for framing the map on a route. */
export function routeBbox(points: readonly (readonly [number, number])[]): Bbox | undefined {
  if (!points.length) return undefined;
  let [minLon, minLat] = points[0]!;
  let [maxLon, maxLat] = points[0]!;
  for (const [lon, lat] of points) {
    minLon = Math.min(minLon, lon);
    minLat = Math.min(minLat, lat);
    maxLon = Math.max(maxLon, lon);
    maxLat = Math.max(maxLat, lat);
  }
  return [minLon, minLat, maxLon, maxLat];
}

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A GPX 1.1 file with the route (<rte>), for a phone's own map app or a GPS device. */
export function routeGpx(route: Pick<Route, "name" | "note" | "points">): string {
  const points = route.points
    .map(([lon, lat]) => `    <rtept lat="${Number(lat).toFixed(6)}" lon="${Number(lon).toFixed(6)}"/>`)
    .join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Outpost" xmlns="http://www.topografix.com/GPX/1/1">',
    "  <rte>",
    `    <name>${xml(route.name)}</name>`,
    route.note ? `    <desc>${xml(route.note)}</desc>` : "",
    points,
    "  </rte>",
    "</gpx>",
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

/** Saves the route as NAME.gpx (made in the browser, nothing leaves the Pi). */
export function downloadGpx(route: Pick<Route, "name" | "note" | "points">): void {
  const blob = new Blob([routeGpx(route)], { type: "application/gpx+xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${route.name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "route"}.gpx`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
