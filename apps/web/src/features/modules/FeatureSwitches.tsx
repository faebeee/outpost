import { useState } from "react";
import { useConfirm } from "../../app/Dialog";
import { useMe } from "../../app/auth";
import { useT } from "../../app/i18n";
import { Banner } from "../../ui/outpost";
import { moduleMessages } from "./messages";
import { useControlModule, useModules } from "./useModules";

/**
 * "Features": one switch per screen an admin may turn off (manifest
 * "switchable": Board, Supplies, Chat, Missions, Notes, Files). Off, it is
 * hidden for everyone and core refuses its API; its content is kept.
 * Turning one off asks first: it disappears for everyone at once.
 */
export function FeatureSwitches() {
  const t = useT(moduleMessages);
  const { data } = useModules();
  const control = useControlModule();
  const { isAdmin } = useMe();
  const [confirmEl, confirm] = useConfirm();
  const [failed, setFailed] = useState<{ label: string; message: string } | null>(null);
  const features = (data?.modules ?? []).filter((m) => m.switchable);
  if (!features.length) return null;

  const on = features.filter((m) => m.enabled).length;
  const pendingId = control.isPending ? control.variables?.id : undefined;

  const toggle = async (id: string, label: string, enabled: boolean) => {
    if (enabled && !(await confirm({ message: t("turnOffQuestion", { label }), confirm: t("turnOffConfirm") }))) return;
    setFailed(null);
    control.mutate({ id, action: enabled ? "stop" : "start" }, { onError: (err) => setFailed({ label, message: err.message }) });
  };

  return (
    <article className="card card-control">
      <div className="card-head">
        <h2 className="h2">{t("features")}</h2>
        <span className="label">{t("countOn", { on, total: features.length })}</span>
      </div>
      <p className="body-sm fg2">{t("featuresHint")}</p>
      {failed && (
        <Banner tone="crit" title={t("couldNotSwitch", { label: failed.label })}>
          {failed.message}
        </Banner>
      )}
      <div className="vstack">
        {features.map((m) => (
          <div className="switch-row" key={m.id}>
            <div className="row-main">
              <div className="row-title">{m.label}</div>
              <div className="row-meta body-sm fg2">{m.enabled ? t("featureOn") : t("featureOff")}</div>
            </div>
            <button
              type="button"
              className="switch"
              role="switch"
              aria-checked={m.enabled}
              aria-label={m.label}
              disabled={!isAdmin || m.id === pendingId}
              onClick={() => void toggle(m.id, m.label, m.enabled)}
            />
          </div>
        ))}
      </div>
      {confirmEl}
    </article>
  );
}
