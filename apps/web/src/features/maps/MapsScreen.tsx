import {
  getMapsRegionsQueryKey,
  getMapsStatusQueryKey,
  useMapsRegions,
  useMapsStatus,
  type Job,
  type Poi,
  type RegionsResponse,
} from "@outpost/api-client";
import { coords, toast } from "@outpost/ui/outpost.js";
import { bytes } from "../../app/format";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { getMeshNodesQueryKey, getMissionsWaypointsQueryKey, useLocationCurrent, useMeshNodes, useMissionsWaypoints } from "@outpost/api-client";
import { useSocketEvent } from "../../app/realtime";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LngLatBounds, type Map as MapLibreMap } from "../../app/maplibre";
import { Screen } from "../../app/Screen";
import { useMe } from "../../app/auth";
import { Banner, Icon, Illustration, useThemeMode } from "../../ui/outpost";
import { ModuleGate } from "../modules/ModuleGate";
import { isRunning, useFeatureOn, useModule } from "../modules/useModules";
import { JobBadge } from "./AddRegion";
import { JobView } from "./JobView";
import { isJobFinished, toBbox, type Bbox } from "./lib";
import { MapView, type Cursor, type Fix, type RegionFocus } from "./MapView";
import { RegionRow } from "./RegionRow";
import { setupMessages } from "../setup/messages";
import "./maps.css";
import { formatNumber, useT } from "../../app/i18n";
import { mapsMessages } from "./messages";
import { PoiDialog, type PoiDraft } from "./PoiDialog";
import { HAZARDS, KIND_ICON, KIND_LABEL, kindOf } from "./placeKinds";
import { useJob } from "./useJob";
import { usePois } from "./usePois";
import { useRoutes } from "./useRoutes";
import { RouteEditor, RouteList } from "./RoutesPanel";
import { routeMessages } from "./routeMessages";
import { routeBbox, toLonLat, type LonLat, type RouteDraft } from "./routes";
import { useConfirm } from "../../app/Dialog";

/** Side panel next to the map from this width; a bottom sheet below it. */
const WIDE = "(min-width: 720px)";

type PanelView = "regions" | "places" | "routes";

/**
 * Offline maps: the downloaded regions on one map, saved places and
 * planned routes. Regions are downloaded and deleted by admins in Setup >
 * Maps (SetupMaps); here a running download only shows its progress.
 */
const SHOW_MISSIONS_KEY = "outpost-maps-missions";
const SHOW_MESH_KEY = "outpost-maps-mesh";
/** A layer's switch, remembered per browser; on unless switched off. */
function readShown(key: string): boolean {
  try {
    return localStorage.getItem(key) !== "0";
  } catch {
    return true;
  }
}
function storeShown(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    /* storage unavailable: the choice lasts until the page is left */
  }
}

/** Keeps the mesh layer's nodes live; mounted only while Mesh runs and the layer is on. */
function MeshNodesLive(): null {
  const qc = useQueryClient();
  useSocketEvent("/mesh", "node", () => void qc.invalidateQueries({ queryKey: getMeshNodesQueryKey() }));
  return null;
}

export function MapsScreen({ place, route }: { place?: string; route?: string } = {}) {
  const t = useT(mapsMessages);
  const tr = useT(routeMessages);
  const ts = useT(setupMessages);
  const qc = useQueryClient();
  const theme = useThemeMode();
  const running = isRunning(useModule("maps"));

  const regionsQuery = useMapsRegions({ query: { enabled: running } });
  const statusQuery = useMapsStatus({ query: { enabled: running } });
  const regions = regionsQuery.data?.regions ?? null;
  const status = statusQuery.data ?? null;
  const error = regionsQuery.error ?? statusQuery.error;

  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  const [view, setView] = useState<PanelView>("regions");
  const [panelOpen, setPanelOpen] = useState(() => window.matchMedia(WIDE).matches);
  const { isAdmin } = useMe();
  // Every region renders at once, so the panel only frames one; it does not
  // select one. The timestamp lets the same row be clicked twice.
  const [regionFocus, setRegionFocus] = useState<RegionFocus | null>(null);

  // --- the waypoints of open missions (a layer, on by default, remembered per browser) ---
  const navigate = useNavigate();
  const [showMissions, setShowMissions] = useState(() => readShown(SHOW_MISSIONS_KEY));
  // Missions may be turned off by an admin: then no layer and no button for it
  const missionsOn = useFeatureOn("missions");
  const missionWaypoints = useMissionsWaypoints({ query: { enabled: running && missionsOn && showMissions, staleTime: 60_000 } });
  useSocketEvent("/missions", "changed", () => void qc.invalidateQueries({ queryKey: getMissionsWaypointsQueryKey() }));
  const toggleMissions = () => {
    const next = !showMissions;
    setShowMissions(next);
    storeShown(SHOW_MISSIONS_KEY, next);
  };

  // --- the nodes the Mesh radio heard, with a position (a layer like the waypoints) ---
  const [showMesh, setShowMesh] = useState(() => readShown(SHOW_MESH_KEY));
  const meshOn = useFeatureOn("mesh");
  const meshNodes = useMeshNodes({ query: { enabled: running && meshOn && showMesh, staleTime: 30_000, refetchInterval: 60_000 } });
  // where the outpost itself is (its Mesh radio's GPS), when anything knows
  const outpost = useLocationCurrent({ query: { enabled: running, staleTime: 30_000, refetchInterval: 60_000 } });

  const toggleMesh = () => {
    const next = !showMesh;
    setShowMesh(next);
    storeShown(SHOW_MESH_KEY, next);
  };

  // --- points of interest ---
  const pois = usePois(running);
  const [bounds, setBounds] = useState<Bbox | null>(null);
  const [poiDraft, setPoiDraft] = useState<PoiDraft | null>(null);
  const [selectedPoi, setSelectedPoi] = useState<string | null>(null);
  const [poiFocus, setPoiFocus] = useState<{ lat: number; lon: number } | null>(null);

  // --- planned routes ---
  const routes = useRoutes(running);
  const [selectedRoute, setSelectedRoute] = useState<string | null>(null);
  const [routeDraft, setRouteDraft] = useState<RouteDraft | null>(null);
  // what the draft started as, to ask before throwing changes away
  const [draftStart, setDraftStart] = useState("");
  const [confirmEl, confirm] = useConfirm();

  const frameRoute = useCallback((points: number[][]) => {
    const bbox = routeBbox(toLonLat(points));
    if (!bbox) return;
    // a margin, so its ends don't sit under the map's buttons
    const padLon = Math.max((bbox[2] - bbox[0]) * 0.2, 0.002);
    const padLat = Math.max((bbox[3] - bbox[1]) * 0.2, 0.002);
    setRegionFocus({ bbox: [bbox[0] - padLon, bbox[1] - padLat, bbox[2] + padLon, bbox[3] + padLat], at: Date.now() });
  }, []);

  const startDraft = useCallback((draft: RouteDraft) => {
    setRouteDraft(draft);
    setDraftStart(JSON.stringify(draft));
    setView("routes");
    setPanelOpen(true);
  }, []);

  const cancelDraft = useCallback(async () => {
    if (routeDraft && JSON.stringify(routeDraft) !== draftStart) {
      const ok = await confirm({ message: tr("discardQuestion"), confirm: tr("discard"), cancel: tr("keep"), tone: "crit" });
      if (!ok) return;
    }
    setRouteDraft(null);
  }, [routeDraft, draftStart, confirm, tr]);

  const saveDraft = useCallback(async () => {
    if (!routeDraft) return;
    const body = { name: routeDraft.name.trim(), note: routeDraft.note.trim(), travel: routeDraft.travel, points: routeDraft.points };
    const saved = routeDraft.id ? await routes.update(routeDraft.id, body) : await routes.create(body);
    setRouteDraft(null);
    setSelectedRoute(saved.id);
    toast(tr("saved"));
  }, [routeDraft, routes, tr]);

  const selectRoute = useCallback(
    (id: string, frame: boolean) => {
      const r = routes.routes.find((x) => x.id === id);
      if (!r) return;
      setSelectedRoute(id);
      setView("routes");
      setPanelOpen(true);
      if (frame) frameRoute(r.points);
    },
    [routes.routes, frameRoute],
  );

  // ?route=<id> (the log on Home): select it and frame it, then drop the parameter
  useEffect(() => {
    if (!route || !routes.routes.some((r) => r.id === route)) return;
    selectRoute(route, true);
    void navigate({ to: "/maps", search: {}, replace: true });
  }, [route, routes.routes, selectRoute, navigate]);

  const onDraftPoints = useCallback((points: LonLat[]) => setRouteDraft((d) => (d ? { ...d, points } : d)), []);

  const panelView = view;

  const refresh = useCallback(async () => {
    await Promise.all([
      qc.refetchQueries({ queryKey: getMapsRegionsQueryKey() }),
      qc.refetchQueries({ queryKey: getMapsStatusQueryKey() }),
    ]);
    return qc.getQueryData<RegionsResponse>(getMapsRegionsQueryKey())?.regions ?? [];
  }, [qc]);

  const onJobFinished = useCallback(
    (job: Job) => {
      void refresh().then((next) => {
        // Jump to whatever was just downloaded.
        if (job.type === "download" && job.state === "done" && job.region) {
          const added = next.find((r) => r.name === job.region?.name);
          if (added) setRegionFocus({ bbox: toBbox(added.bbox), at: Date.now() });
          setView("regions");
          toast(t("cachedToast", { label: job.region.label }));
        } else if (job.type === "import" && job.state === "done") {
          // a region copied from another outpost by sync
          toast(t("arrivedToast", { label: job.region?.label ?? t("aRegion") }));
        }
      });
    },
    [refresh, t],
  );

  const { job } = useJob(running, onJobFinished);

  const downloading = !!job && (job.type === "download" || job.type === "import") && !isJobFinished(job);
  const totalBytes = regions?.reduce((sum, r) => sum + r.bytes, 0) ?? 0;


  // POIs are global, so the panel shows the ones inside the current viewport.
  const visiblePois = useMemo(() => {
    if (!bounds) return pois.pois;
    const [minLon, minLat, maxLon, maxLat] = bounds;
    return pois.pois.filter((p) => p.lat >= minLat && p.lat <= maxLat && p.lon >= minLon && p.lon <= maxLon);
  }, [pois.pois, bounds]);

  const onPoiCreate = useCallback((lat: number, lon: number) => {
    setPoiDraft({ kind: "create", lat, lon });
  }, []);

  // Clicking a marker opens its editor; the dialog is the only place to edit.
  const onPoiSelect = useCallback(
    (id: string) => {
      setSelectedPoi(id);
      const poi = pois.pois.find((p) => p.id === id);
      if (poi) setPoiDraft((draft) => draft ?? { kind: "edit", poi });
    },
    [pois.pois],
  );

  const openPoi = useCallback((poi: Poi) => {
    setSelectedPoi(poi.id);
    setPoiFocus({ lat: poi.lat, lon: poi.lon });
    setPoiDraft({ kind: "edit", poi });
  }, []);

  // ?place=<id> (the overall search): select it, centre the map on it and
  // show it in the places list, then drop the parameter so it can be
  // asked for again
  useEffect(() => {
    if (!place) return;
    const poi = pois.pois.find((p) => p.id === place);
    if (!poi) return;
    setSelectedPoi(poi.id);
    setPoiFocus({ lat: poi.lat, lon: poi.lon });
    setView("places");
    setPanelOpen(true);
    void navigate({ to: "/maps", search: {}, replace: true });
  }, [place, pois.pois, navigate]);

  // ------------------------------------------------------------- body ---

  let body: ReactNode;
  let bleed = false;
  let title = t("offlineMap");

  if (error && !regions) {
    title = t("notConnected");
    body = (
      <Banner
        tone="crit"
        title={t("unreachable")}
        action={
          <button type="button" className="btn" onClick={() => void refresh()}>
            <Icon name="refresh" />
            {t("retry")}
          </button>
        }
      >
        {error.message}. {t("checkModule")}
      </Banner>
    );
  } else if (!regions || !status) {
    body = (
      <div className="empty">
        <Icon name="map" />
        <p className="empty-title">{t("loading")}</p>
        <p>{t("readingRegions")}</p>
      </div>
    );
  } else if (!status.ready) {
    // the first-run setup is an admin's, in Setup > Maps
    body = (
      <div className="empty">
        <Illustration name="maps" />
        <p className="empty-title">{ts("mapsNotReadyTitle")}</p>
        <p>{ts("mapsNotReadyUser")}</p>
        {isAdmin && (
          <Link to="/setup/maps" className="btn btn-primary">
            <Icon name="download" />
            {ts("openSetup")}
          </Link>
        )}
      </div>
    );
  } else {
    bleed = true;
    const showPanel = panelOpen || regions.length === 0;
    const center = bounds ? { lat: (bounds[1] + bounds[3]) / 2, lon: (bounds[0] + bounds[2]) / 2 } : null;

    body = (
      <div className={`map-stage${showPanel ? " is-open" : ""}`}>
        <aside id="maps-panel" className="map-panel" aria-label={t("regionsAndPlaces")} hidden={!showPanel}>
          {routeDraft ? (
            <RouteEditor draft={routeDraft} onDraft={setRouteDraft} onSave={saveDraft} onCancel={() => void cancelDraft()} />
          ) : (
            <>
              <div className="map-panel-head is-tabs">
                <div className="tabs" role="tablist" aria-label={t("panel")}>
                  <button
                    type="button"
                    role="tab"
                    className="tab"
                    id="tab-regions"
                    aria-controls="tabpanel-regions"
                    aria-selected={panelView === "regions"}
                    onClick={() => setView("regions")}
                  >
                    {t("regionsTab", { count: regions.length })}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className="tab"
                    id="tab-places"
                    aria-controls="tabpanel-places"
                    aria-selected={panelView === "places"}
                    onClick={() => setView("places")}
                  >
                    {t("placesTab", { count: pois.pois.length })}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className="tab"
                    id="tab-routes"
                    aria-controls="tabpanel-routes"
                    aria-selected={panelView === "routes"}
                    onClick={() => setView("routes")}
                  >
                    {tr("routesTab", { count: routes.routes.length })}
                  </button>
                </div>
                {regions.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-icon"
                    aria-label={t("hidePanel")}
                    onClick={() => setPanelOpen(false)}
                  >
                    <Icon name="close" />
                  </button>
                )}
              </div>

              {panelView === "regions" ? (
                <div className="map-panel-body" role="tabpanel" id="tabpanel-regions" aria-labelledby="tab-regions">
                  {downloading && job && (
                    <div className="card brackets">
                      <div className="card-head">
                        <span className="label">{job.region?.label ?? (job.type === "import" ? t("import") : t("download"))}</span>
                        <JobBadge job={job} />
                      </div>
                      <JobView job={job} />
                      <p className="help">{job.type === "import" ? t("copiedBySync") : ts("downloadRunning")}</p>
                    </div>
                  )}

                  {regions.length === 0 ? (
                    <div className="empty">
                      <Illustration name="maps" />
                      <p className="empty-title">{t("noRegions")}</p>
                      <p>{ts("noRegionsUser")}</p>
                    </div>
                  ) : (
                    <>
                      <p className="label">{t("onDisk", { count: regions.length, size: bytes(totalBytes) })}</p>
                      <ul className="list">
                        {regions.map((r) => (
                          <RegionRow
                            key={r.name}
                            t={t}
                            region={r}
                            onFocus={() => setRegionFocus({ bbox: toBbox(r.bbox), at: Date.now() })}
                          />
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              ) : panelView === "routes" ? (
                <div className="map-panel-body" role="tabpanel" id="tabpanel-routes" aria-labelledby="tab-routes">
                  <RouteList
                    routes={routes.routes}
                    selected={selectedRoute}
                    onSelect={(r) => (r.id === selectedRoute ? setSelectedRoute(null) : selectRoute(r.id, true))}
                    onChange={(r) => startDraft({ id: r.id, name: r.name, note: r.note, travel: r.travel, points: toLonLat(r.points) })}
                    onDelete={async (r) => {
                      await routes.remove(r.id);
                      setSelectedRoute(null);
                      toast(tr("deleted"));
                    }}
                  />
                </div>
              ) : (
                <div className="map-panel-body" role="tabpanel" id="tabpanel-places" aria-labelledby="tab-places">
                  {pois.error && (
                    <Banner
                      tone="crit"
                      title={t("placeNotSaved")}
                      action={
                        <button type="button" className="btn btn-ghost" onClick={pois.dismissError}>
                          {t("dismiss")}
                        </button>
                      }
                    >
                      {pois.error}
                    </Banner>
                  )}

                  {visiblePois.length === 0 ? (
                    <div className="empty">
                      <Icon name="waypoint" />
                      <p className="empty-title">{pois.pois.length === 0 ? t("noPlaces") : t("noneInView")}</p>
                      <p>{pois.pois.length === 0 ? t("noPlacesBody") : t("elsewhere", { count: pois.pois.length })}</p>
                    </div>
                  ) : (
                    <>
                      <p className="label">
                        {t("inView", { count: visiblePois.length })}
                        {pois.pois.length !== visiblePois.length && ` · ${t("total", { count: pois.pois.length })}`}
                      </p>
                      <ul className="list">
                        {visiblePois.map((p) => (
                          <li key={p.id}>
                            <button
                              type="button"
                              className="row"
                              aria-current={p.id === selectedPoi || undefined}
                              onClick={() => openPoi(p)}
                            >
                              <span
                                className={`row-mk has-kind${HAZARDS.has(kindOf(p)) ? " is-hazard" : ""}`}
                                aria-hidden="true"
                              >
                                <Icon name={KIND_ICON[kindOf(p)]} />
                              </span>
                              <span className="row-main">
                                <span className="row-title">{p.name}</span>
                                <span className="row-meta">
                                  {t(KIND_LABEL[kindOf(p)])} · {coords(p.lat, p.lon)}
                                </span>
                              </span>
                              <Icon name="chevron" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              <div className="map-panel-actions" hidden={panelView === "regions" && !isAdmin}>
                {panelView === "regions" ? (
                  isAdmin && (
                    <Link to="/setup/maps" className="btn btn-block">
                      <Icon name="download" />
                      {ts("manageRegions")}
                    </Link>
                  )
                ) : panelView === "routes" ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => startDraft({ id: null, name: "", note: "", travel: "foot", points: [] })}
                  >
                    <Icon name="ruler" />
                    {tr("planRoute")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-block"
                    disabled={!center}
                    onClick={() => center && onPoiCreate(center.lat, center.lon)}
                  >
                    <Icon name="waypoint" />
                    {t("savePlace")}
                  </button>
                )}
              </div>
            </>
          )}
        </aside>

        {meshOn && showMesh && <MeshNodesLive />}
        <MapView
          regions={regions}
          theme={theme}
          regionFocus={regionFocus}
          onCursor={setCursor}
          onBounds={setBounds}
          pois={pois.pois}
          selectedPoiId={selectedPoi}
          focus={poiFocus}
          onPoiCreate={onPoiCreate}
          onPoiSelect={onPoiSelect}
          panelOpen={showPanel}
          onTogglePanel={() => setPanelOpen(!showPanel)}
          onFix={setFix}
          missionWaypoints={missionWaypoints.data ?? []}
          showMissions={missionsOn && showMissions}
          onToggleMissions={missionsOn ? toggleMissions : undefined}
          onOpenMission={(id) => void navigate({ to: "/missions", search: { id } })}
          meshNodes={meshNodes.data ?? []}
          showMesh={meshOn && showMesh}
          onToggleMesh={meshOn ? toggleMesh : undefined}
          onWriteMesh={(id) => void navigate({ to: "/mesh", search: { c: `node:${id}` } })}
          outpost={outpost.data?.position ?? null}
          routes={routeDraft?.id ? routes.routes.filter((r) => r.id !== routeDraft.id) : routes.routes}
          selectedRouteId={selectedRoute}
          onRouteSelect={(id) => selectRoute(id, false)}
          draftPoints={routeDraft?.points ?? null}
          onDraftPoints={onDraftPoints}
        />
      </div>
    );
  }

  const context = bleed ? (
    <>
      {regions && <span>{regions.length ? t("regions", { count: regions.length }) : t("noRegionsShort")}</span>}
      {fix && <span>GNSS ±{Math.round(fix.accuracy)} M</span>}
      {cursor && (
        <>
          <span>Z{formatNumber(cursor.zoom, undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
          <span>{coords(cursor.lat, cursor.lon)}</span>
        </>
      )}
    </>
  ) : undefined;

  return (
    <Screen module="maps" title={title} bleed={bleed} context={context}>
      <ModuleGate id="maps">{body}</ModuleGate>
      {confirmEl}

      {poiDraft && (
        <PoiDialog
          key={poiDraft.kind === "edit" ? poiDraft.poi.id : "new"}
          draft={poiDraft}
          theme={theme}
          maxZoom={regions?.length ? Math.max(...regions.map((r) => r.maxzoom)) + 2 : 16}
          onSave={async (req) => {
            if (poiDraft.kind === "edit") await pois.update(poiDraft.poi.id, req);
            else if (await pois.create(req)) toast(t("placeSaved"));
          }}
          onDelete={
            poiDraft.kind === "edit"
              ? async () => {
                  await pois.remove(poiDraft.poi.id);
                  toast(t("placeDeleted"));
                }
              : undefined
          }
          onClose={() => {
            setPoiDraft(null);
            setSelectedPoi(null);
            setPoiFocus(null);
          }}
        />
      )}
    </Screen>
  );
}
