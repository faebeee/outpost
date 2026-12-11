import { getNetworkInterfacesQueryKey, getNetworkInterfaceQueryKey, networkScan, networkSetInterface, useNetworkInterface, type NetworkInterface, type NetworkState } from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useOutpostName } from "../../app/auth";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useConfirm } from "../../app/Dialog";
import { useT } from "../../app/i18n";
import { Rich } from "../../app/Rich";
import { Screen } from "../../app/Screen";
import { Banner, Icon } from "../../ui/outpost";
import { ModuleGate } from "../modules/ModuleGate";
import { isRunning, useModule } from "../modules/useModules";
import { networkMessages } from "./messages";
import { jobLabel, NetworkBanners, StateBadge, useNetworkState } from "./NetworkScreen";
import "./network.css";

type Job = "join" | "hotspot" | "off";

/** 8 to 63 printable ASCII characters (WPA2), or 64 hex digits to join. */
const passwordOk = (job: Job, pw: string) =>
  !pw || (pw.length >= 8 && pw.length <= 63 && /^[\x20-\x7e]+$/.test(pw)) || (job === "join" && /^[0-9A-Fa-f]{64}$/.test(pw));

/** One Wi-Fi interface (admins only): join a Wi-Fi network, run a hotspot, or not used. */
export function InterfaceScreen({ iface }: { iface: string }) {
  const t = useT(networkMessages);
  const running = isRunning(useModule("network"));
  const list = useNetworkState(running).data;
  const detail = useNetworkInterface(iface, { query: { enabled: running, retry: false, refetchOnWindowFocus: false } });
  const back = (
    <Link to="/network" className="btn btn-ghost" aria-label={t("back")} title={t("back")}>
      <Icon name="back" />
    </Link>
  );
  const s = list ?? detail.data?.state;
  const i = s?.interfaces.find((x) => x.name === iface && x.type === "wifi");
  return (
    <Screen module="network" title={iface} back={back} context={i && s ? jobLabel(i, s, t) : undefined}>
      <ModuleGate id="network">
        {detail.error || (s && !i) ? (
          <Banner tone="cau" title={t("notWifi", { iface })} />
        ) : s && i && detail.data ? (
          <div className="vstack network network-iface">
            <NetworkBanners s={s} iface={iface} />
            <Now i={i} />
            <JobForm key={`${i.job}:${i.ssid}`} s={s} i={i} hotspotPassword={detail.data.hotspotPassword} />
          </div>
        ) : null}
      </ModuleGate>
    </Screen>
  );
}

/** What the interface does now. */
function Now({ i }: { i: NetworkInterface }) {
  const t = useT(networkMessages);
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="h2">{t("now")}</h2>
        <StateBadge i={i} />
      </div>
      <dl className="kv">
        <dt>{t("address")}</dt>
        <dd className="mono">{i.address ?? t("noAddress")}</dd>
        <dt>{t("state")}</dt>
        <dd>{i.state}</dd>
        {i.connection && (
          <>
            <dt>{t("profile")}</dt>
            <dd className="mono">{i.connection}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

/** A new hotspot is called like the outpost (a Wi-Fi name has at most 32 bytes). */
function defaultSsid(name: string): string {
  let out = "";
  for (const ch of name) {
    if (new TextEncoder().encode(out + ch).length > 32) break;
    out += ch;
  }
  return out.trim() || "Outpost";
}

function JobForm({ s, i, hotspotPassword }: { s: NetworkState; i: NetworkInterface; hotspotPassword: string | null }) {
  const t = useT(networkMessages);
  const id = useId();
  const qc = useQueryClient();
  const [confirmEl, confirm] = useConfirm();
  const [job, setJob] = useState<Job>((i.job as Job | null) ?? "off");
  const outpostName = useOutpostName();
  const [ssid, setSsid] = useState(i.ssid ?? "");
  const [password, setPassword] = useState(i.job === "hotspot" ? (hotspotPassword ?? "") : "");
  // a change on its way: told when the helper answered
  const sent = useRef(false);

  const pick = (j: Job) => {
    setJob(j);
    // a hotspot's name and password stay with it; switching starts the other one fresh
    setSsid(j === i.job ? (i.ssid ?? "") : j === "hotspot" ? defaultSsid(outpostName) : "");
    setPassword(j === "hotspot" && i.job === "hotspot" ? (hotspotPassword ?? "") : "");
  };

  const refresh = (data: NetworkState) => {
    qc.setQueryData(getNetworkInterfacesQueryKey(), data);
    void qc.invalidateQueries({ queryKey: getNetworkInterfaceQueryKey(i.name) });
  };
  const apply = useMutation({
    mutationFn: () => networkSetInterface(i.name, job === "off" ? { job } : { job, ssid: ssid.trim(), password }),
    onSuccess: (data) => {
      sent.current = true;
      refresh(data);
    },
  });
  const scan = useMutation({ mutationFn: () => networkScan(), onSuccess: refresh });

  // the helper answered: a toast when it worked (an error shows in the banner)
  useEffect(() => {
    if (!sent.current || s.applying) return;
    sent.current = false;
    if (!s.error) toast(t("applied", { iface: i.name }));
    void qc.invalidateQueries({ queryKey: getNetworkInterfaceQueryKey(i.name) });
  }, [s.applying, s.error, i.name, qc, t]);

  const noAp = job === "hotspot" && i.canHotspot === false;
  const pwOk = passwordOk(job, password);
  const ssidOk = job === "off" || (ssid.trim().length > 0 && new TextEncoder().encode(ssid.trim()).length <= 32);
  const valid = s.helper && !s.applying && !noAp && pwOk && ssidOk;
  // the browser may reach the Pi through this very interface
  const throughHere = !!i.address && window.location.hostname === i.address;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    if (
      throughHere &&
      !(await confirm({ title: t("confirmTitle", { iface: i.name }), message: t("dropWarning", { iface: i.name }), confirm: t("confirmGo"), tone: "primary" }))
    ) {
      return;
    }
    apply.mutate();
  };

  const help = job === "join" ? "modeJoinHelp" : job === "hotspot" ? "modeHotspotHelp" : "modeOffHelp";
  return (
    <section className="card">
      {confirmEl}
      <form className="network-form" onSubmit={(e) => void submit(e)}>
        <div className="field">
          <span className="label" id={`${id}-j`}>
            {t("job")}
          </span>
          <div className="seg" role="group" aria-labelledby={`${id}-j`}>
            {(["join", "hotspot", "off"] as const).map((j) => (
              <button key={j} type="button" aria-pressed={job === j} disabled={j === "hotspot" && i.canHotspot === false} onClick={() => pick(j)}>
                {t(j === "join" ? "modeJoin" : j === "hotspot" ? "modeHotspot" : "modeOff")}
              </button>
            ))}
          </div>
          <span className="help">{t(help, { iface: i.name })}</span>
          {i.canHotspot === false && <span className="help">{t("noAp", { iface: i.name })}</span>}
        </div>

        {job !== "off" && (
          <>
            <div className="field">
              <label className="label" htmlFor={`${id}-s`}>
                {t(job === "join" ? "networkName" : "hotspotName")}
              </label>
              <input
                id={`${id}-s`}
                className="input"
                list={job === "join" ? `${id}-n` : undefined}
                autoComplete="off"
                spellCheck={false}
                required
                maxLength={32}
                value={ssid}
                onChange={(e) => setSsid(e.target.value)}
              />
              {job === "join" && (
                <datalist id={`${id}-n`}>
                  {s.networks.map((n) => (
                    <option key={n.ssid} value={n.ssid} />
                  ))}
                </datalist>
              )}
            </div>
            <div className={`field${pwOk ? "" : " is-error"}`}>
              <label className="label" htmlFor={`${id}-p`}>
                {t("password")}
              </label>
              {/* a hotspot's password shown as typed: a typo would lock every device out */}
              <input
                id={`${id}-p`}
                className={`input${job === "hotspot" ? " mono" : ""}`}
                type={job === "hotspot" ? "text" : "password"}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={64}
                aria-invalid={!pwOk || undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <span className="help">{pwOk ? t(job === "join" ? "passwordJoinHelp" : "passwordHotspotHelp") : t("passwordBad")}</span>
            </div>
            {job === "hotspot" && !password && <Banner tone="cau" title={t("openWarning")} />}
          </>
        )}

        {job === "join" && (
          <div className="network-nearby">
            <span className="label">{t("nearby")}</span>
            {s.networks.length ? (
              <div className="chips">
                {s.networks.slice(0, 16).map((n) => (
                  <button key={n.ssid} type="button" className="chip" aria-pressed={n.ssid === ssid} onClick={() => setSsid(n.ssid)}>
                    {n.ssid}
                    {n.secure ? "" : " ○"}
                  </button>
                ))}
              </div>
            ) : (
              <span className="help">{t("noNetworks")}</span>
            )}
            <button type="button" className="btn btn-sm" disabled={!s.helper || s.applying || scan.isPending} onClick={() => scan.mutate()}>
              <Icon name="refresh" />
              {t("scan")}
            </button>
            {i.job === "hotspot" && <span className="help">{t("scanBusy")}</span>}
          </div>
        )}

        <p className="body-sm fg2">
          <Rich text={t("sentNote", { iface: i.name })} />
        </p>
        {(apply.error || scan.error) && (
          <Banner tone="crit" title={t("failed")}>
            {(apply.error ?? scan.error)?.message}
          </Banner>
        )}
        <button type="submit" className="btn btn-primary" disabled={!valid || apply.isPending}>
          {t("apply")}
        </button>
      </form>
    </section>
  );
}
