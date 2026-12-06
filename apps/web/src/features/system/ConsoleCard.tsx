import { getConsoleSettingsQueryKey, useConsoleSet, useConsoleSettings } from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { useT } from "../../app/i18n";
import { Banner } from "../../ui/outpost";
import { systemMessages } from "./messages";

/**
 * The Pi's own screen (Outpost OS image only): whether the note before the
 * console login shows the addresses, the setup code, the hotspot's password
 * and its QR code. Anyone who sees the screen can read it. Admins only (the
 * System screen is).
 */
export function ConsoleCard() {
  const t = useT(systemMessages);
  const id = useId();
  const qc = useQueryClient();
  const q = useConsoleSettings({ query: { retry: false } });
  const set = useConsoleSet({ mutation: { onSuccess: (s) => qc.setQueryData(getConsoleSettingsQueryKey(), s) } });
  const s = q.data;
  if (!s?.image) return null;
  return (
    <article className="card">
      <div className="card-head">
        <h2 className="h2">{t("consoleTitle")}</h2>
      </div>
      <div className="switch-row">
        <div className="row-main">
          <span className="row-title" id={id}>
            {t("consoleNote")}
          </span>
          <span className="row-meta body-sm fg2">{t("consoleHelp")}</span>
        </div>
        <button
          type="button"
          className="switch"
          role="switch"
          aria-checked={s.preLogin}
          aria-labelledby={id}
          disabled={set.isPending}
          onClick={() => set.mutate({ data: { preLogin: !s.preLogin } })}
        />
      </div>
      <p className="body-sm fg2">{s.preLogin ? t("consoleOn") : t("consoleOff")}</p>
      {set.error && (
        <Banner tone="crit" title={t("didNotWork")}>
          {set.error.message}
        </Banner>
      )}
    </article>
  );
}
