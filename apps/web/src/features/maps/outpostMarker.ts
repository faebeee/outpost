import type { OutpostPosition } from "@outpost/api-client";
import { Marker, Popup, type Map as MapLibreMap } from "../../app/maplibre";
import { formatDate, translate } from "../../app/i18n";
import { mapsMessages } from "./messages";
import "./outpostMarker.css";

/** A position older than this is drawn faded (seconds). */
const STALE_S = 2 * 3600;

/** Whether POSITION is older than the marker shows as current. */
export function isStale(position: OutpostPosition): boolean {
  return Date.now() / 1000 - position.at > STALE_S;
}

/** When the position is from, as shown: the day and time. */
export function positionTime(position: OutpostPosition): string {
  return formatDate(position.at * 1000, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/**
 * "This outpost" on a map: where the Pi is, from GET /api/location (its
 * Mesh radio's GPS). One DOM marker, moved as the position changes; a tap
 * opens a popup with where the position came from and how old it is. DOM
 * markers survive a style change (theme).
 */
export class OutpostMarker {
  private marker: Marker | null = null;
  private popup: Popup | null = null;
  private position: OutpostPosition | null = null;

  constructor(private readonly map: MapLibreMap) {}

  /** Shows POSITION (null hides the marker). */
  set(position: OutpostPosition | null): void {
    this.position = position;
    if (!position) {
      this.remove();
      return;
    }
    const t = translate(mapsMessages);
    if (!this.marker) {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "mk mk-outpost";
      const shape = document.createElement("span");
      shape.className = "mk-shape";
      const label = document.createElement("span");
      label.className = "mk-label";
      label.textContent = t("outpostLabel");
      element.append(shape, label);
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        this.open();
      });
      this.marker = new Marker({ element, anchor: "top", offset: [0, -9] }).setLngLat([position.longitude, position.latitude]).addTo(this.map);
    }
    this.marker.setLngLat([position.longitude, position.latitude]);
    const element = this.marker.getElement();
    element.setAttribute("aria-label", t("outpostAria", { when: positionTime(position) }));
    // classList, not className: MapLibre keeps its own marker classes on it
    element.classList.toggle("is-stale", isStale(position));
    if (this.popup) this.open();
  }

  /** A popup built from text nodes only (the radio's name comes from the radio). */
  private open(): void {
    const p = this.position;
    if (!this.marker || !p) return;
    this.popup?.remove();
    const t = translate(mapsMessages);
    const root = document.createElement("div");
    root.className = "mission-popup";
    const title = document.createElement("strong");
    title.textContent = t("outpostTitle");
    const source = document.createElement("span");
    source.className = "body-sm";
    source.textContent = t("outpostFromRadio", { name: p.from });
    const when = document.createElement("span");
    when.className = "body-sm fg2";
    when.textContent = t(isStale(p) ? "outpostOld" : "outpostAt", { when: positionTime(p) });
    root.append(title, source, when);
    const popup = new Popup({ offset: 18, closeButton: true, maxWidth: "260px" }).setLngLat([p.longitude, p.latitude]).setDOMContent(root).addTo(this.map);
    popup.on("close", () => {
      if (this.popup === popup) this.popup = null;
    });
    this.popup = popup;
  }

  remove(): void {
    const popup = this.popup;
    this.popup = null;
    popup?.remove();
    this.marker?.remove();
    this.marker = null;
  }
}
