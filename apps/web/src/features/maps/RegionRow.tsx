import type { Region } from "@outpost/api-client";
import { bytes } from "../../app/format";
import type { T } from "../../app/i18n";
import { HoldButton, Icon } from "../../ui/outpost";
import { formatBuild, pmtilesUrl } from "./lib";
import { mapsMessages } from "./messages";

type MT = T<(typeof mapsMessages)["en"]>;

/** A downloaded region: frame it on the map, export its file; in Setup also delete it. */
export function RegionRow({
  t,
  region: r,
  confirming = false,
  onFocus,
  onAskDelete,
  onDelete,
}: {
  t: MT;
  region: Region;
  /** the delete question is open (Setup only) */
  confirming?: boolean;
  onFocus: () => void;
  /** Setup > Maps: a delete button (admins; core refuses everyone else) */
  onAskDelete?: () => void;
  onDelete?: () => void;
}) {
  return (
    <li>
      <div className="row-actions">
        <button type="button" className="row" onClick={onFocus} aria-label={t("zoomTo", { label: r.label })}>
          <span className="monogram" aria-hidden="true">
            Z{r.maxzoom}
          </span>
          <span className="row-main">
            <span className="row-title">{r.label}</span>
            <span className="row-meta">
              Z{r.minzoom}–{r.maxzoom} · {t("build", { build: formatBuild(r.build) })}
            </span>
          </span>
          <span className="row-value">{bytes(r.bytes)}</span>
        </button>
        <a
          className="btn btn-icon"
          href={pmtilesUrl(r.name)}
          download
          title={t("exportFile", { name: r.name })}
          aria-label={t("exportLabel", { label: r.label })}
        >
          <Icon name="download" />
        </a>
        {onAskDelete && (
          <button
            type="button"
            className="btn btn-icon"
            aria-label={t(confirming ? "keep" : "delete", { label: r.label })}
            aria-expanded={confirming}
            onClick={onAskDelete}
          >
            <Icon name={confirming ? "close" : "trash"} />
          </button>
        )}
      </div>
      {confirming && onDelete && (
        <div className="region-confirm">
          <p className="help">{t("removes", { size: bytes(r.bytes) })}</p>
          <HoldButton label={t("delete", { label: r.label })} onConfirm={onDelete} className="btn-block" />
        </div>
      )}
    </li>
  );
}
