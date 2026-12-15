import type { MeshNode } from "@outpost/api-client";
import { Marker, Popup, type Map as MapLibreMap } from "../../app/maplibre";
import { formatDate, formatNumber, translate } from "../../app/i18n";
import { mapsMessages } from "./messages";

/** A node not heard for this long is drawn faded: its position may be old (seconds). */
const STALE_S = 2 * 3600;

type Located = MeshNode & { latitude: number; longitude: number };
type NodeElement = HTMLElement & { _node?: Located };

/** Whether NODE has a position to draw. */
export function located(node: MeshNode): node is Located {
  return node.latitude !== null && node.longitude !== null;
}

/**
 * The Maps screen's mesh layer: every node the Mesh radio heard with a
 * position, as DOM markers (a round mark with the node's short name).
 * Positions come from the mesh, so they are as old as the node's last
 * report: a node not heard for two hours is faded. A tap opens a popup
 * with what is known of the node and a button to write to it. DOM markers
 * survive a style change (theme).
 */
export class MeshLayer {
  private readonly markers = new Map<string, Marker>();
  private popup: Popup | null = null;
  private popupKey = "";

  constructor(
    private readonly map: MapLibreMap,
    private readonly onWrite: (nodeId: string) => void,
  ) {}

  /** Shows the located ones of NODES (an empty list hides the layer). */
  set(nodes: MeshNode[]): void {
    const t = translate(mapsMessages);
    const now = Date.now() / 1000;
    const seen = new Set<string>();
    for (const n of nodes) {
      if (!located(n)) continue;
      seen.add(n.id);
      let marker = this.markers.get(n.id);
      if (!marker) {
        const element = document.createElement("button");
        element.type = "button";
        element.className = "mk mesh-mk";
        const shape = document.createElement("span");
        shape.className = "mk-shape mesh-mk-shape";
        const label = document.createElement("span");
        label.className = "mk-label";
        element.append(shape, label);
        marker = new Marker({ element, anchor: "top", offset: [0, -11] }).setLngLat([n.longitude, n.latitude]).addTo(this.map);
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          this.open(n.id);
        });
        this.markers.set(n.id, marker);
      }
      marker.setLngLat([n.longitude, n.latitude]);
      const element = marker.getElement() as NodeElement;
      element._node = n;
      element.setAttribute("aria-label", t("meshNodeLabel", { name: n.name }));
      const shape = element.querySelector(".mesh-mk-shape");
      const short = (n.shortName ?? n.name).slice(0, 2);
      if (shape && shape.textContent !== short) shape.textContent = short;
      const label = element.querySelector(".mk-label");
      if (label && label.textContent !== n.name) label.textContent = n.name;
      // classList, not className: MapLibre keeps its own marker classes on it
      element.classList.toggle("is-stale", !n.lastHeard || now - n.lastHeard > STALE_S);
      if (this.popupKey === n.id) this.open(n.id);
    }
    for (const [key, marker] of this.markers) {
      if (seen.has(key)) continue;
      marker.remove();
      this.markers.delete(key);
    }
    if (this.popup && !seen.has(this.popupKey)) this.closePopup();
  }

  /** A popup built from text nodes only (names come from the radio: untrusted). */
  private open(key: string): void {
    const marker = this.markers.get(key);
    const n = (marker?.getElement() as NodeElement | undefined)?._node;
    if (!marker || !n) return;
    this.closePopup();
    const t = translate(mapsMessages);
    const root = document.createElement("div");
    root.className = "mission-popup";
    const title = document.createElement("strong");
    title.textContent = n.name;
    const meta = document.createElement("span");
    meta.className = "label";
    meta.textContent = [t("meshNode"), n.id, n.kind].filter(Boolean).join(" · ");
    const heard = document.createElement("span");
    heard.className = "body-sm";
    heard.textContent = n.lastHeard
      ? t("meshHeard", { when: formatDate(n.lastHeard * 1000, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })
      : t("meshNeverHeard");
    root.append(title, meta, heard);
    const facts = [
      n.hops !== null ? (n.hops === 0 ? t("meshDirect") : t("meshHops", { count: n.hops })) : null,
      n.snr !== null ? t("meshSnr", { value: formatNumber(n.snr, undefined, { maximumFractionDigits: 1 }) }) : null,
      n.battery !== null ? t("meshBattery", { value: formatNumber(n.battery / 100, undefined, { style: "percent" }) }) : null,
    ].filter(Boolean);
    if (facts.length > 0) {
      const line = document.createElement("span");
      line.className = "body-sm fg2";
      line.textContent = facts.join(" · ");
      root.append(line);
    }
    const write = document.createElement("button");
    write.type = "button";
    write.className = "btn btn-sm";
    write.textContent = t("meshWrite");
    write.addEventListener("click", () => this.onWrite(n.id));
    root.append(write);
    this.popupKey = key;
    this.popup = new Popup({ offset: 18, closeButton: true, maxWidth: "260px" })
      .setLngLat([n.longitude, n.latitude])
      .setDOMContent(root)
      .addTo(this.map);
    this.popup.on("close", () => {
      if (this.popupKey === key) this.popupKey = "";
    });
  }

  private closePopup(): void {
    const popup = this.popup;
    this.popup = null;
    this.popupKey = "";
    popup?.remove();
  }

  remove(): void {
    this.closePopup();
    for (const marker of this.markers.values()) marker.remove();
    this.markers.clear();
  }
}
