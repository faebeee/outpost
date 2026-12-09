import type { Poi, PoiKind } from "@outpost/api-client";
import { DEFAULT_POI_KIND, POI_KINDS } from "@outpost/maps-shared";
import { iconHref } from "@outpost/ui/outpost.js";
import { translate } from "../../app/i18n";
import { mapsMessages } from "./messages";

export { POI_KINDS };

/** Each kind's icon from the sprite (DESIGN.md 1.21). */
export const KIND_ICON: Record<PoiKind, string> = {
  place: "waypoint",
  camp: "tent",
  meeting: "users",
  medical: "medical",
  water: "water",
  resource: "crate",
  power: "power",
  comms: "signal",
  landing: "landing",
  danger: "caution",
  blocked: "blocked",
};

/** Kinds drawn in the caution colour: places to keep away from. */
export const HAZARDS: ReadonlySet<PoiKind> = new Set<PoiKind>(["danger", "blocked"]);

/** The kind's message key in mapsMessages. */
export const KIND_LABEL = {
  place: "kindPlace",
  camp: "kindCamp",
  meeting: "kindMeeting",
  medical: "kindMedical",
  water: "kindWater",
  resource: "kindResource",
  power: "kindPower",
  comms: "kindComms",
  landing: "kindLanding",
  danger: "kindDanger",
  blocked: "kindBlocked",
} as const satisfies Record<PoiKind, string>;

/** A place's kind, the plain one for anything unknown (a newer outpost's). */
export function kindOf(poi: Pick<Poi, "kind"> | { kind?: string }): PoiKind {
  return (POI_KINDS as readonly string[]).includes(poi.kind ?? "") ? (poi.kind as PoiKind) : DEFAULT_POI_KIND;
}

/** The kind's name in the current language (for code outside React). */
export function kindName(kind: PoiKind): string {
  return translate(mapsMessages)(KIND_LABEL[kind]);
}

function svgIcon(name: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "i");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", iconHref(name));
  svg.append(use);
  return svg;
}

/**
 * A place's marker element: the square with its kind's icon and, with LABEL,
 * the name below. Anchor it at the top with `MARKER_OFFSET` so the square's
 * centre sits on the coordinate.
 */
export function placeMarkerElement(kind: PoiKind, label?: string, tag: "button" | "div" = "button"): HTMLElement {
  const element = document.createElement(tag);
  if (element instanceof HTMLButtonElement) element.type = "button";
  element.className = `mk mk-kind poi-mk${HAZARDS.has(kind) ? " is-hazard" : ""}`;
  element.dataset.kind = kind;
  const shape = document.createElement("span");
  shape.className = "mk-shape";
  shape.append(svgIcon(KIND_ICON[kind]));
  element.append(shape);
  if (label !== undefined) {
    const text = document.createElement("span");
    text.className = "mk-label";
    text.textContent = label;
    element.append(text);
  }
  return element;
}

/** Swaps an existing marker element's kind (icon and colour) in place. */
export function setMarkerKind(element: HTMLElement, kind: PoiKind): void {
  if (element.dataset.kind === kind) return;
  element.dataset.kind = kind;
  element.classList.toggle("is-hazard", HAZARDS.has(kind));
  element.querySelector(".mk-shape use")?.setAttribute("href", iconHref(KIND_ICON[kind]));
}

/** Half the 24 px square: anchored at the top, shifted up by this. */
export const MARKER_OFFSET: [number, number] = [0, -12];
