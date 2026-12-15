import type { MissionWaypoint, OutpostPosition, Poi } from "@outpost/api-client";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { LngLatBounds, Map as MapLibreMap, Marker } from "../../app/maplibre";
import { useThemeMode } from "../../ui/outpost";
import { allStyleUrl, unionBbox } from "../maps/lib";
import { MissionLayer } from "../maps/missionLayer";
import { OutpostMarker } from "../maps/outpostMarker";
import { kindName, kindOf, MARKER_OFFSET, placeMarkerElement } from "../maps/placeKinds";

/** How far the map zooms in on a few points close together. */
const FIT_MAX_ZOOM = 14;

/**
 * Home's map itself (SituationMap draws the panel around it). A file of
 * its own, loaded lazily: MapLibre is the largest part of the web app, and
 * Home shows everything else without waiting for it.
 */
export default function MiniMap({
  regions,
  pois,
  waypoints,
  outpost,
}: {
  regions: Parameters<typeof unionBbox>[0];
  pois: Poi[];
  waypoints: MissionWaypoint[];
  /** where this outpost is (GET /api/location), null when unknown */
  outpost: OutpostPosition | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const layer = useRef<MissionLayer | null>(null);
  const outpostMarker = useRef<OutpostMarker | null>(null);
  const markers = useRef<Marker[]>([]);
  const framed = useRef(false);
  const [ready, setReady] = useState(false);
  const theme = useThemeMode();
  const navigate = useNavigate();
  const go = useRef(navigate);
  go.current = navigate;
  const maxZoom = Math.max(...regions.map((r) => r.maxzoom)) + 2;

  useEffect(() => {
    if (!container.current) return;
    const instance = new MapLibreMap({
      container: container.current,
      style: allStyleUrl(theme),
      bounds: unionBbox(regions),
      fitBoundsOptions: { padding: 24 },
      maxZoom,
      attributionControl: false,
      cooperativeGestures: true,
    });
    instance.on("load", () => setReady(true));
    layer.current = new MissionLayer(instance, (id) => void go.current({ to: "/missions", search: { id } }));
    outpostMarker.current = new OutpostMarker(instance);
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(container.current);
    map.current = instance;
    return () => {
      resize.disconnect();
      layer.current?.remove();
      layer.current = null;
      outpostMarker.current?.remove();
      outpostMarker.current = null;
      for (const m of markers.current) m.remove();
      markers.current = [];
      instance.remove();
      map.current = null;
      framed.current = false;
    };
    // created once; the theme effect below swaps the style
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    map.current?.setStyle(allStyleUrl(theme));
  }, [theme]);

  // places: plain markers (not draggable here), a tap opens the place on the map screen
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    for (const m of markers.current) m.remove();
    markers.current = pois.map((p) => {
      const element = placeMarkerElement(kindOf(p), p.name);
      element.setAttribute("aria-label", `${kindName(kindOf(p))}: ${p.name}`);
      element.addEventListener("click", (e) => {
        e.stopPropagation();
        void go.current({ to: "/maps", search: { place: p.id } });
      });
      return new Marker({ element, anchor: "top", offset: MARKER_OFFSET }).setLngLat([p.lon, p.lat]).addTo(instance);
    });
  }, [pois]);

  useEffect(() => layer.current?.set(waypoints), [waypoints]);
  useEffect(() => outpostMarker.current?.set(outpost), [outpost]);

  // frame the outpost, places and waypoints once they are there (once: then it's the user's view)
  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready || framed.current) return;
    const points = [
      ...(outpost ? [[outpost.longitude, outpost.latitude] as [number, number]] : []),
      ...pois.map((p) => [p.lon, p.lat] as [number, number]),
      ...waypoints.map((w) => [w.lon, w.lat] as [number, number]),
    ];
    if (!points.length) return;
    const bounds = new LngLatBounds(points[0], points[0]);
    for (const p of points) bounds.extend(p);
    instance.fitBounds(bounds, { padding: 48, maxZoom: FIT_MAX_ZOOM, duration: 0 });
    framed.current = true;
  }, [ready, pois, waypoints, outpost]);

  return <div ref={container} className="dash-map-canvas" />;
}
