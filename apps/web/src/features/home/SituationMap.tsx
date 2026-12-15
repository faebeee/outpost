import { useLocationCurrent, useMapsPois, useMapsRegions, useMissionsWaypoints } from "@outpost/api-client";
import { Link } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { useT } from "../../app/i18n";
import { Icon } from "../../ui/outpost";
import { isRunning, useFeatureOn, useModule } from "../modules/useModules";
import { homeMessages } from "./messages";

/** The map with MapLibre: its own chunk, fetched once Home is on screen. */
const MiniMap = lazy(() => import("./SituationMiniMap"));

/**
 * The situation: the offline map with every saved place and the waypoints
 * of open missions, framed on them (or on the downloaded regions). Pan and
 * zoom with two fingers or Ctrl + wheel, so the page still scrolls; a tap
 * on a place or waypoint opens it on its screen. Without Maps (not
 * installed, not running, no region yet) it says why instead.
 */
export function SituationMap() {
  const t = useT(homeMessages);
  const maps = useModule("maps");
  const running = isRunning(maps);
  const regions = useMapsRegions({ query: { enabled: running } });
  const pois = useMapsPois(undefined, { query: { enabled: running, refetchInterval: 30_000 } });
  // Missions may be turned off by an admin: places only then
  const missionsOn = useFeatureOn("missions");
  const waypoints = useMissionsWaypoints({ query: { enabled: running && missionsOn, refetchInterval: 30_000 } });
  // where the outpost itself is (its Mesh radio's GPS), when anything knows
  const outpost = useLocationCurrent({ query: { enabled: running, refetchInterval: 60_000 } });
  const placeList = pois.data?.pois ?? [];
  const waypointList = waypoints.data ?? [];

  let body;
  if (!maps?.installed) body = <p className="help dash-map-note">{t("mapOff")}</p>;
  else if (!running) body = <p className="help dash-map-note">{t("mapStopped")}</p>;
  else if (!regions.data) body = <p className="help dash-map-note">{t("mapLoading")}</p>;
  // showing a region needs only the region (the pmtiles tool is for downloads)
  else if (regions.data.regions.length === 0) body = <p className="help dash-map-note">{t("mapNoRegions")}</p>;
  else
    body = (
      <Suspense fallback={<p className="help dash-map-note">{t("mapLoading")}</p>}>
        <MiniMap regions={regions.data.regions} pois={placeList} waypoints={waypointList} outpost={outpost.data?.position ?? null} />
      </Suspense>
    );

  return (
    <section className="card dash-panel dash-map brackets" aria-labelledby="dash-map-title">
      <div className="card-head">
        <h2 className="h2" id="dash-map-title">
          {t("situation")}
        </h2>
        {maps?.installed && (
          <Link to="/maps" className="btn btn-ghost btn-sm">
            <Icon name="map" />
            {t("openMap")}
          </Link>
        )}
      </div>
      {body}
      {running && <span className="label">{t("mapCounts", { places: placeList.length, waypoints: waypointList.length })}</span>}
    </section>
  );
}
