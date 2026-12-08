import { getSshStateQueryKey, useSshSet, useSshState } from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { useConfirm } from "../../app/Dialog";
import { useT } from "../../app/i18n";
import { Rich } from "../../app/Rich";
import { Banner } from "../../ui/outpost";
import { systemMessages } from "./messages";

/**
 * SSH on the Pi: whether its system accounts can log in from another
 * computer. Root's host helper (host/ssh) switches it; core only asks, so a
 * switch shows "Switching…" until the helper reports. Admins only (the
 * System screen is).
 */
export function SshCard() {
  const t = useT(systemMessages);
  const id = useId();
  const qc = useQueryClient();
  const [confirmEl, confirm] = useConfirm();
  const q = useSshState({
    query: { retry: false, refetchInterval: (query) => (query.state.data?.requested != null ? 1_000 : false) },
  });
  const set = useSshSet({ mutation: { onSuccess: (s) => qc.setQueryData(getSshStateQueryKey(), s) } });
  const s = q.data;
  if (!s) return null;

  const switching = s.requested != null;
  const shown = switching ? s.requested! : s.on;
  const toggle = async () => {
    const on = !shown;
    if (on && !(await confirm({ title: t("sshTitle"), message: t("sshConfirm"), confirm: t("sshTurnOn"), tone: "primary" }))) return;
    set.mutate({ data: { on } });
  };

  return (
    <article className="card">
      <div className="card-head">
        <h2 className="h2">{t("sshTitle")}</h2>
      </div>
      <div className="switch-row">
        <div className="row-main">
          <span className="row-title" id={id}>
            {t("sshSwitch")}
          </span>
          <span className="row-meta body-sm fg2">{t("sshHelp")}</span>
        </div>
        {s.available && s.server && (
          <button
            type="button"
            className="switch"
            role="switch"
            aria-checked={shown}
            aria-labelledby={id}
            disabled={set.isPending || switching}
            onClick={() => void toggle()}
          />
        )}
      </div>
      <p className="body-sm fg2">
        {!s.available ? (
          <Rich text={t("sshNotSetUp")} />
        ) : !s.server ? (
          <Rich text={t("sshNoServer")} />
        ) : switching ? (
          s.requested ? t("sshSwitchingOn") : t("sshSwitchingOff")
        ) : s.on ? (
          <Rich text={t("sshOn", { host: window.location.hostname })} />
        ) : (
          t("sshOff")
        )}
      </p>
      {s.stuck && (
        <Banner tone="cau" title={t("sshStuckTitle")}>
          <Rich text={t("sshStuck")} />
        </Banner>
      )}
      {s.error && !switching && (
        <Banner tone="crit" title={t("didNotWork")}>
          {s.error}
        </Banner>
      )}
      {set.error && (
        <Banner tone="crit" title={t("didNotWork")}>
          {set.error.message}
        </Banner>
      )}
      {confirmEl}
    </article>
  );
}
