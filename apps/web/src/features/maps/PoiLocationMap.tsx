import { useEffect, useRef } from "react";
import { AttributionControl, Map as MapLibreMap, Marker, type MapMouseEvent } from "../../app/maplibre";
import { translate } from "../../app/i18n";
import { allStyleUrl } from "./lib";
import { mapsMessages } from "./messages";
import { placeMarkerElement, setMarkerKind } from "./placeKinds";
import type { PoiKind } from "@outpost/api-client";

/** How close the dialog's map starts, unless the regions don't go that far. */
const START_ZOOM = 15;

type Props = {
  kind: PoiKind;
  lat: number;
  lon: number;
  theme: "dark" | "light";
  maxZoom: number;
  /** the marker was dragged, or the map tapped: the new position */
  onPick: (lat: number, lon: number) => void;
};

/**
 * The place dialog's small map: the only place a saved place is moved by
 * hand (the overview's markers don't drag, so a pan never moves one by
 * accident). Drag the marker or tap the map; typed coordinates move the
 * marker back here.
 */
export function PoiLocationMap({ kind, lat, lon, theme, maxZoom, onPick }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    if (!container.current || map.current) return;
    const instance = new MapLibreMap({
      container: container.current,
      style: allStyleUrl(theme),
      center: [lon, lat],
      zoom: Math.min(START_ZOOM, maxZoom),
      maxZoom,
      attributionControl: false,
    });
    instance.addControl(new AttributionControl({ compact: true }), "bottom-left");

    const element = placeMarkerElement(kind, undefined, "div");
    element.setAttribute("role", "img");
    element.setAttribute("aria-label", translate(mapsMessages)("newPosition"));
    const m = new Marker({ element, anchor: "center", draggable: true }).setLngLat([lon, lat]).addTo(instance);
    m.on("dragend", () => {
      const { lng, lat: la } = m.getLngLat();
      pick.current(la, lng);
    });
    instance.on("click", (e: MapMouseEvent) => {
      m.setLngLat(e.lngLat);
      pick.current(e.lngLat.lat, e.lngLat.lng);
    });

    // the dialog lays itself out after the map is made
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(container.current);

    map.current = instance;
    marker.current = m;
    return () => {
      resize.disconnect();
      m.remove();
      instance.remove();
      map.current = null;
      marker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const element = marker.current?.getElement();
    if (element) setMarkerKind(element, kind);
  }, [kind]);

  // Typed coordinates: move the marker there and keep it in view.
  useEffect(() => {
    const instance = map.current;
    const m = marker.current;
    if (!instance || !m) return;
    const at = m.getLngLat();
    if (at.lat === lat && at.lng === lon) return;
    m.setLngLat([lon, lat]);
    if (!instance.getBounds().contains([lon, lat])) instance.easeTo({ center: [lon, lat], duration: 300 });
  }, [lat, lon]);

  return <div ref={container} className="poi-location-map" />;
}
