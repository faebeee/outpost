import type { Route } from "@outpost/api-client";
import { coords } from "@outpost/ui/outpost.js";
import { Marker, type GeoJSONSource, type Map as MapLibreMap, type MapLayerMouseEvent } from "../../app/maplibre";
import { translate } from "../../app/i18n";
import { routeMessages } from "./routeMessages";
import type { LonLat } from "./routes";

const ROUTES = "routes";
const DRAFT = "route-draft";

/** A token's current value (the map paints with real colours, not var()). */
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * Keeps a GeoJSON source and its layers on the map: setStyle (theme, a new
 * region) drops them, so they are added again whenever the style loads.
 */
abstract class StyleBound {
  private readonly attach = () => this.draw();

  constructor(protected readonly map: MapLibreMap) {
    map.on("styledata", this.attach);
    map.on("idle", this.attach);
  }

  protected abstract draw(): void;

  /**
   * Adds the source and its layers. Before the style itself has loaded,
   * MapLibre refuses ("Style is not done loading"): the next styledata or
   * idle tries again. (isStyleLoaded() would also wait for every tile, so
   * after a pan or a fitBounds a new line would stay undrawn until idle.)
   */
  protected tryAdd(add: () => void): void {
    try {
      add();
    } catch {
      // not loaded yet
    }
  }

  protected detach(): void {
    this.map.off("styledata", this.attach);
    this.map.off("idle", this.attach);
  }
}

/**
 * The saved routes: a line each in --info on a --map casing (the selected
 * one in --acc, on top), a dot at the start and a square at the end. A tap
 * on a line selects it.
 */
export class RouteLayer extends StyleBound {
  private data: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  private readonly click = (e: MapLayerMouseEvent) => {
    if (!this.interactive) return;
    const id = e.features?.[0]?.properties?.id;
    if (typeof id === "string") this.onSelect(id);
  };
  private readonly enter = () => {
    if (this.interactive) this.map.getCanvas().style.cursor = "pointer";
  };
  private readonly leave = () => {
    if (this.interactive) this.map.getCanvas().style.cursor = "";
  };
  private interactive = true;

  constructor(
    map: MapLibreMap,
    private readonly onSelect: (id: string) => void,
  ) {
    super(map);
    map.on("click", `${ROUTES}-hit`, this.click);
    map.on("mouseenter", `${ROUTES}-hit`, this.enter);
    map.on("mouseleave", `${ROUTES}-hit`, this.leave);
  }

  /** Shows ROUTES, SELECTED drawn on top in the accent colour. */
  set(routes: readonly Route[], selected: string | null): void {
    const features: GeoJSON.Feature[] = [];
    for (const r of routes) {
      if (r.points.length < 2) continue;
      const props = { id: r.id, selected: r.id === selected ? 1 : 0 };
      features.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: r.points } });
      features.push({ type: "Feature", properties: { ...props, end: "start" }, geometry: { type: "Point", coordinates: r.points[0]! } });
      features.push({ type: "Feature", properties: { ...props, end: "finish" }, geometry: { type: "Point", coordinates: r.points.at(-1)! } });
    }
    this.data = { type: "FeatureCollection", features };
    this.draw();
  }

  /** While a route is drawn or a distance measured, a tap adds a point: the lines don't take taps then. */
  setInteractive(on: boolean): void {
    this.interactive = on;
  }

  protected draw(): void {
    const map = this.map;
    // an existing source takes new data at once, even while tiles load
    const source = map.getSource(ROUTES) as GeoJSONSource | undefined;
    if (source) {
      source.setData(this.data);
      return;
    }
    this.tryAdd(() => this.add());
  }

  private add(): void {
    const map = this.map;
    map.addSource(ROUTES, { type: "geojson", data: this.data });
    const lines = ["==", ["geometry-type"], "LineString"] as const;
    const sortKey = ["get", "selected"] as const;
    const colour = ["case", ["==", ["get", "selected"], 1], token("--acc"), token("--info")];
    map.addLayer({
      id: `${ROUTES}-casing`,
      type: "line",
      source: ROUTES,
      filter: lines as never,
      layout: { "line-join": "round", "line-cap": "round", "line-sort-key": sortKey as never },
      paint: { "line-color": token("--map") || token("--bg"), "line-width": ["case", ["==", ["get", "selected"], 1], 9, 7] as never },
    });
    map.addLayer({
      id: `${ROUTES}-line`,
      type: "line",
      source: ROUTES,
      filter: lines as never,
      layout: { "line-join": "round", "line-cap": "round", "line-sort-key": sortKey as never },
      paint: { "line-color": colour as never, "line-width": ["case", ["==", ["get", "selected"], 1], 5, 3] as never },
    });
    // wide and invisible: a line is easy to tap with a finger
    map.addLayer({
      id: `${ROUTES}-hit`,
      type: "line",
      source: ROUTES,
      filter: lines as never,
      paint: { "line-color": "#000", "line-opacity": 0, "line-width": 22 },
    });
    map.addLayer({
      id: `${ROUTES}-ends`,
      type: "circle",
      source: ROUTES,
      filter: ["==", ["geometry-type"], "Point"] as never,
      paint: {
        "circle-radius": ["case", ["==", ["get", "end"], "start"], 5, 4] as never,
        "circle-color": ["case", ["==", ["get", "end"], "start"], colour, token("--map") || token("--bg")] as never,
        "circle-stroke-color": colour as never,
        "circle-stroke-width": 2,
      },
    });
  }

  /** Whether a click on the map landed on a route (then it isn't a tap on empty map). */
  hit(e: { point: { x: number; y: number } }): boolean {
    if (!this.interactive || !this.map.getLayer(`${ROUTES}-hit`)) return false;
    return this.map.queryRenderedFeatures([e.point.x, e.point.y], { layers: [`${ROUTES}-hit`] }).length > 0;
  }

  remove(): void {
    this.detach();
    this.map.off("click", `${ROUTES}-hit`, this.click);
    this.map.off("mouseenter", `${ROUTES}-hit`, this.enter);
    this.map.off("mouseleave", `${ROUTES}-hit`, this.leave);
    for (const id of [`${ROUTES}-ends`, `${ROUTES}-hit`, `${ROUTES}-line`, `${ROUTES}-casing`]) if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (this.map.getSource(ROUTES)) this.map.removeSource(ROUTES);
  }
}

/**
 * The route being drawn: a draggable numbered square per point and the
 * dashed line through them in --acc. Dragging a point calls onMove.
 */
export class DraftLayer extends StyleBound {
  private points: LonLat[] = [];
  private readonly markers: Marker[] = [];

  constructor(
    map: MapLibreMap,
    private readonly onMove: (index: number, point: LonLat) => void,
  ) {
    super(map);
  }

  set(points: LonLat[]): void {
    this.points = points;
    const t = translate(routeMessages);
    while (this.markers.length > points.length) this.markers.pop()!.remove();
    points.forEach((p, i) => {
      let marker = this.markers[i];
      if (!marker) {
        const element = document.createElement("div");
        element.className = "mk mk-route-point";
        element.setAttribute("role", "img");
        const shape = document.createElement("span");
        shape.className = "mk-shape";
        element.append(shape);
        // a tap or the end of a drag on a point isn't a new point
        element.addEventListener("click", (event) => event.stopPropagation());
        const index = i;
        const m = new Marker({ element, anchor: "center", draggable: true }).setLngLat(p).addTo(this.map);
        m.on("dragend", () => {
          const { lng, lat } = m.getLngLat();
          this.onMove(index, [lng, lat]);
        });
        this.markers.push(m);
        marker = m;
      } else {
        marker.setLngLat(p);
      }
      const element = marker.getElement();
      const shape = element.querySelector(".mk-shape");
      if (shape) shape.textContent = String(i + 1);
      element.classList.toggle("is-start", i === 0);
      element.classList.toggle("is-finish", i > 0 && i === points.length - 1);
      element.setAttribute("aria-label", t("pointLabel", { n: i + 1, coords: coords(p[1], p[0]) }));
    });
    this.draw();
  }

  protected draw(): void {
    const map = this.map;
    const data: GeoJSON.Feature = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: this.points } };
    const source = map.getSource(DRAFT) as GeoJSONSource | undefined;
    // an existing source takes new data at once, even while tiles load
    if (source) {
      source.setData(this.points.length < 2 ? { ...data, geometry: { type: "LineString", coordinates: [] } } : data);
      return;
    }
    if (this.points.length < 2) return;
    this.tryAdd(() => {
      map.addSource(DRAFT, { type: "geojson", data });
      map.addLayer({
        id: `${DRAFT}-line`,
        type: "line",
        source: DRAFT,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": token("--acc"), "line-width": 4, "line-dasharray": [2, 1] },
      });
    });
  }

  remove(): void {
    this.detach();
    for (const m of this.markers) m.remove();
    this.markers.length = 0;
    if (this.map.getLayer(`${DRAFT}-line`)) this.map.removeLayer(`${DRAFT}-line`);
    if (this.map.getSource(DRAFT)) this.map.removeSource(DRAFT);
  }
}
