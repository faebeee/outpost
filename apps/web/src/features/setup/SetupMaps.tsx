import {
  getMapsPartialDownloadsQueryKey,
  getMapsRegionsQueryKey,
  getMapsStatusQueryKey,
  mapsDeleteRegion,
  useMapsPartialDownloads,
  useMapsRegions,
  useMapsStatus,
  type Job,
  type PlaceCandidate,
  type Region,
  type RegionsResponse,
} from "@outpost/api-client";
import { coords, toast } from "@outpost/ui/outpost.js";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState, type ReactNode } from "react";
import { bytes } from "../../app/format";
import { formatNumber, useT } from "../../app/i18n";
import { Screen } from "../../app/Screen";
import { Banner, Icon, Illustration, useThemeMode } from "../../ui/outpost";
import { AddRegion, JobBadge } from "../maps/AddRegion";
import { JobView } from "../maps/JobView";
import { isJobFinished, toBbox } from "../maps/lib";
import { MapView, type Cursor, type RegionFocus } from "../maps/MapView";
import { mapsMessages } from "../maps/messages";
import { PartialDownloads } from "../maps/PartialDownloads";
import { RegionRow } from "../maps/RegionRow";
import { SetupGate } from "../maps/SetupGate";
import { useJob } from "../maps/useJob";
import "../maps/maps.css";
import { ModuleGate } from "../modules/ModuleGate";
import { moduleMessages } from "../modules/messages";
import { isRunning, useModule } from "../modules/useModules";
import { BackToSetup } from "./SetupScreen";

const noop = () => undefined;

/**
 * Setup > Maps (admins): the first-run setup (fonts, styles, the region
 * index), the regions on disk with delete, unfinished downloads, and the
 * add-region flow with its boundary drawn on the map.
 */
export function SetupMaps() {
  const t = useT(mapsMessages);
  const label = useT(moduleMessages)("label.maps");
  const qc = useQueryClient();
  const theme = useThemeMode();
  const running = isRunning(useModule("maps"));

  const regionsQuery = useMapsRegions({ query: { enabled: running } });
  const partialsQuery = useMapsPartialDownloads({ query: { enabled: running } });
  const statusQuery = useMapsStatus({ query: { enabled: running } });
  const regions = regionsQuery.data?.regions ?? null;
  const status = statusQuery.data ?? null;
  const error = regionsQuery.error ?? statusQuery.error;

  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<PlaceCandidate | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [regionError, setRegionError] = useState<string | null>(null);
  const [regionFocus, setRegionFocus] = useState<RegionFocus | null>(null);
  const [cursor, setCursor] = useState<Cursor | null>(null);

  const refresh = useCallback(async () => {
    await Promise.all([
      qc.refetchQueries({ queryKey: getMapsRegionsQueryKey() }),
      qc.refetchQueries({ queryKey: getMapsStatusQueryKey() }),
      qc.refetchQueries({ queryKey: getMapsPartialDownloadsQueryKey() }),
    ]);
    return qc.getQueryData<RegionsResponse>(getMapsRegionsQueryKey())?.regions ?? [];
  }, [qc]);

  const onJobFinished = useCallback(
    (job: Job) => {
      void refresh().then((next) => {
        if (job.type === "download" && job.state === "done" && job.region) {
          const added = next.find((r) => r.name === job.region?.name);
          if (added) setRegionFocus({ bbox: toBbox(added.bbox), at: Date.now() });
          setAdding(false);
          setPreview(null);
          toast(t("cachedToast", { label: job.region.label }));
        } else if (job.type === "import" && job.state === "done") {
          toast(t("arrivedToast", { label: job.region?.label ?? t("aRegion") }));
        }
      });
    },
    [refresh, t],
  );
  const { job, track } = useJob(running, onJobFinished);
  const downloading = !!job && (job.type === "download" || job.type === "import") && !isJobFinished(job);
  const totalBytes = regions?.reduce((sum, r) => sum + r.bytes, 0) ?? 0;

  async function remove(region: Region) {
    setPendingDelete(null);
    setRegionError(null);
    try {
      await mapsDeleteRegion(region.name);
      await refresh();
      toast(t("deletedToast", { label: region.label }));
    } catch (err) {
      setRegionError((err as Error).message);
    }
  }

  const closeAdd = useCallback(() => {
    setAdding(false);
    setPreview(null);
  }, []);

  let body: ReactNode;
  let bleed = false;
  if (error && !regions) {
    body = (
      <Banner tone="crit" title={t("unreachable")}>
        {error.message}. {t("checkModule")}
      </Banner>
    );
  } else if (!regions || !status) {
    body = <p className="label">{t("loading")}…</p>;
  } else if (!status.ready) {
    body = <SetupGate status={status} job={job} onJobStarted={track} />;
  } else {
    bleed = true;
    body = (
      <div className="map-stage is-open">
        <aside className="map-panel" aria-label={label}>
          {adding ? (
            <AddRegion job={job} onJobStarted={track} onJobDismissed={() => track(null)} onPreview={setPreview} onClose={closeAdd} />
          ) : (
            <>
              <div className="map-panel-body">
                {downloading && job && (
                  <div className="card brackets">
                    <div className="card-head">
                      <span className="label">{job.region?.label ?? (job.type === "import" ? t("import") : t("download"))}</span>
                      <JobBadge job={job} />
                    </div>
                    <JobView job={job} />
                    {job.type === "import" ? (
                      <p className="help">{t("copiedBySync")}</p>
                    ) : (
                      <button type="button" className="btn btn-block" onClick={() => setAdding(true)}>
                        {t("openDownload")}
                      </button>
                    )}
                  </div>
                )}
                <PartialDownloads
                  downloads={partialsQuery.data?.downloads ?? []}
                  busy={!!job && !isJobFinished(job)}
                  onResumed={track}
                  onChanged={() => void qc.refetchQueries({ queryKey: getMapsPartialDownloadsQueryKey() })}
                />
                {regionError && (
                  <Banner tone="crit" title={t("cantDelete")}>
                    {regionError}
                  </Banner>
                )}
                {regions.length === 0 ? (
                  <div className="empty">
                    <Illustration name="maps" />
                    <p className="empty-title">{t("noRegions")}</p>
                    <p>{t("noRegionsBody")}</p>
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
                          confirming={pendingDelete === r.name}
                          onFocus={() => setRegionFocus({ bbox: toBbox(r.bbox), at: Date.now() })}
                          onAskDelete={() => setPendingDelete(pendingDelete === r.name ? null : r.name)}
                          onDelete={() => void remove(r)}
                        />
                      ))}
                    </ul>
                  </>
                )}
              </div>
              <div className="map-panel-actions">
                <button type="button" className="btn btn-primary btn-block" onClick={() => setAdding(true)}>
                  <Icon name="plus" />
                  {downloading ? t("showDownload") : t("addRegion")}
                </button>
              </div>
            </>
          )}
        </aside>
        <MapView
          regions={regions}
          theme={theme}
          preview={preview?.preview}
          regionFocus={regionFocus}
          onCursor={setCursor}
          onBounds={noop}
          pois={[]}
          onPoiCreate={noop}
          onPoiSelect={noop}
          panelOpen
          onTogglePanel={noop}
          onFix={noop}
          missionWaypoints={[]}
          showMissions={false}
          onOpenMission={noop}
          meshNodes={[]}
          showMesh={false}
          onWriteMesh={noop}
          outpost={null}
          routes={[]}
          selectedRouteId={null}
          onRouteSelect={noop}
          draftPoints={null}
          onDraftPoints={noop}
        />
      </div>
    );
  }

  const context = bleed ? (
    <>
      {preview ? <span>{t("preview", { label: preview.label })}</span> : regions && <span>{regions.length ? t("regions", { count: regions.length }) : t("noRegionsShort")}</span>}
      {cursor && (
        <>
          <span>Z{formatNumber(cursor.zoom, undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
          <span>{coords(cursor.lat, cursor.lon)}</span>
        </>
      )}
    </>
  ) : undefined;

  return (
    <Screen module="setup" title={label} bleed={bleed} context={context} back={<BackToSetup />}>
      <ModuleGate id="maps">{body}</ModuleGate>
    </Screen>
  );
}
