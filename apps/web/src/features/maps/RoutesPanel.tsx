import type { Route, RouteTravel } from "@outpost/api-client";
import { bearing as fmtBearing, distance as fmtDistance } from "@outpost/ui/outpost.js";
import { useState } from "react";
import { useConfirm } from "../../app/Dialog";
import { useT, type T } from "../../app/i18n";
import { Banner, Icon } from "../../ui/outpost";
import { bearingTo, metres } from "./lib";
import { routeMessages } from "./routeMessages";
import { downloadGpx, ROUTE_NAME_MAX, ROUTE_NOTE_MAX, ROUTE_POINTS_MAX, routeMetres, routeMinutes, TRAVEL, type RouteDraft } from "./routes";

type RT = T<(typeof routeMessages)["en"]>;

/** "about 2 h 15 min" */
export function estimate(t: RT, metresLong: number, travel: RouteTravel): string {
  const total = routeMinutes(metresLong, travel);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return t("estimate", { time: h ? t("hours", { h, m }) : t("minutes", { m }) });
}

/** One line about a route: length, time, how it is travelled. */
function summary(t: RT, route: Pick<Route, "points" | "travel">): string {
  const m = routeMetres(route.points as [number, number][]);
  return `${fmtDistance(m)} · ${estimate(t, m, route.travel)} · ${t(route.travel)}`;
}

/** The ROUTES tab: the saved routes, the selected one's details and actions. */
export function RouteList({
  routes,
  selected,
  onSelect,
  onChange,
  onDelete,
}: {
  routes: readonly Route[];
  selected: string | null;
  onSelect: (route: Route) => void;
  onChange: (route: Route) => void;
  onDelete: (route: Route) => Promise<void>;
}) {
  const t = useT(routeMessages);
  const [confirmEl, confirm] = useConfirm();
  const [error, setError] = useState<string | null>(null);

  if (!routes.length) {
    return (
      <div className="empty">
        <Icon name="ruler" />
        <p className="empty-title">{t("noRoutes")}</p>
        <p>{t("noRoutesBody")}</p>
      </div>
    );
  }

  const remove = async (route: Route) => {
    if (!(await confirm({ message: t("deleteQuestion", { name: route.name }), confirm: t("deleteRoute"), tone: "crit" }))) return;
    try {
      setError(null);
      await onDelete(route);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      {confirmEl}
      {error && (
        <Banner tone="crit" title={t("notSaved")}>
          {error}
        </Banner>
      )}
      <ul className="list">
        {routes.map((r) => {
          const open = r.id === selected;
          return (
            <li key={r.id}>
              <button type="button" className="row" aria-current={open || undefined} aria-expanded={open} onClick={() => onSelect(r)}>
                <span className={`row-mk has-kind route-row-mk${open ? " is-selected" : ""}`} aria-hidden="true">
                  <Icon name="ruler" />
                </span>
                <span className="row-main">
                  <span className="row-title">{r.name}</span>
                  <span className="row-meta">{summary(t, r)}</span>
                </span>
                <Icon name="chevron" />
              </button>
              {open && (
                <div className="route-detail">
                  {r.note && <p className="body-sm route-note">{r.note}</p>}
                  <p className="label">
                    {[t("points", { count: r.points.length }), r.createdBy && t("by", { name: r.createdBy }), r.originName && t("from", { outpost: r.originName })]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <div className="route-actions">
                    <button type="button" className="btn btn-sm" onClick={() => onChange(r)}>
                      <Icon name="edit" />
                      {t("change")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => downloadGpx(r)}
                    >
                      <Icon name="download" />
                      {t("exportGpx")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      disabled={!r.canDelete}
                      title={r.canDelete ? undefined : t("onlyCreator")}
                      onClick={() => void remove(r)}
                    >
                      <Icon name="trash" />
                      {t("deleteRoute")}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * Drawing a route: the points come from taps on the map (MapView); here
 * its name, how it is travelled, a note, the length and time, each leg,
 * and SAVE. Nothing is stored before SAVE.
 */
export function RouteEditor({
  draft,
  onDraft,
  onSave,
  onCancel,
}: {
  draft: RouteDraft;
  onDraft: (next: RouteDraft) => void;
  onSave: () => Promise<void>;
  onCancel: () => void;
}) {
  const t = useT(routeMessages);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { points } = draft;
  const length = routeMetres(points);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) return setError(t("needName"));
    if (points.length < 2) return setError(t("needPoints"));
    setBusy(true);
    setError(null);
    try {
      await onSave();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="route-editor" onSubmit={(e) => void save(e)} noValidate>
      <div className="map-panel-body">
        <p className="label">{draft.id ? t("editRoute") : t("newRoute")}</p>

        <div className="field">
          <label className="label" htmlFor="route-name">
            {t("name")}
          </label>
          <input
            id="route-name"
            className="input"
            value={draft.name}
            maxLength={ROUTE_NAME_MAX}
            placeholder={t("namePlaceholder")}
            onChange={(e) => onDraft({ ...draft, name: e.target.value })}
          />
        </div>

        <div className="field">
          <span className="label" id="route-travel">
            {t("travel")}
          </span>
          <div className="seg" role="group" aria-labelledby="route-travel">
            {TRAVEL.map((m) => (
              <button key={m} type="button" aria-pressed={draft.travel === m} onClick={() => onDraft({ ...draft, travel: m })}>
                {t(m)}
              </button>
            ))}
          </div>
        </div>

        <div className="route-total" aria-live="polite">
          <span className="data map-measure-total">{fmtDistance(length)}</span>
          <span className="fg2">
            {t("points", { count: points.length })}
            {points.length > 1 && ` · ${estimate(t, length, draft.travel)}`}
          </span>
        </div>
        <p className="help">{points.length >= ROUTE_POINTS_MAX ? t("tooMany", { max: ROUTE_POINTS_MAX }) : t("tapToAdd")}</p>

        {points.length > 0 && (
          <div className="route-actions">
            <button type="button" className="btn btn-sm" onClick={() => onDraft({ ...draft, points: points.slice(0, -1) })}>
              <Icon name="back" />
              {t("undo")}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onDraft({ ...draft, points: [] })}>
              {t("clear")}
            </button>
          </div>
        )}

        {points.length > 1 && (
          <details className="route-legs">
            <summary className="label">{t("legs")}</summary>
            <ol className="route-leg-list">
              {points.slice(1).map((p, i) => {
                const from = points[i]!;
                return (
                  <li key={i} className="data">
                    {t("leg", { n: i + 1, next: i + 2, distance: fmtDistance(metres(from, p)), bearing: fmtBearing(bearingTo(from, p)) })}
                  </li>
                );
              })}
            </ol>
          </details>
        )}

        <div className="field">
          <label className="label" htmlFor="route-note">
            {t("note")}
          </label>
          <textarea
            id="route-note"
            className="textarea"
            rows={3}
            value={draft.note}
            maxLength={ROUTE_NOTE_MAX}
            placeholder={t("notePlaceholder")}
            onChange={(e) => onDraft({ ...draft, note: e.target.value })}
          />
        </div>

        {error && (
          <p className="field-error" role="alert">
            <Icon name="critical" className="i-sm" />
            {error}
          </p>
        )}
      </div>

      <div className="map-panel-actions route-editor-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? t("saving") : t("save")}
        </button>
      </div>
    </form>
  );
}
