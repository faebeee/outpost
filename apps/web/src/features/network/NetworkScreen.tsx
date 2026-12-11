import {
  getNetworkInterfacesQueryKey,
  networkSetCountry,
  useNetworkInterfaces,
  type NetworkInterface,
  type NetworkState,
} from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { useLocale, useT } from "../../app/i18n";
import { Rich } from "../../app/Rich";
import { Screen } from "../../app/Screen";
import { Badge, Banner, Icon } from "../../ui/outpost";
import { ModuleGate } from "../modules/ModuleGate";
import { isRunning, useModule } from "../modules/useModules";
import { browserCountry, countries, isCountry } from "./countries";
import { networkMessages } from "./messages";
import "./network.css";

/** The Network state, polled fast while a change is being applied. */
export function useNetworkState(enabled = true) {
  return useNetworkInterfaces({
    query: { enabled, refetchInterval: (q) => (q.state.data?.applying ? 2000 : 10_000) },
  });
}

/** What an interface does now, in a few words. */
const useNetworkT = () => useT(networkMessages);

export function jobLabel(i: NetworkInterface, s: NetworkState, t: ReturnType<typeof useNetworkT>): string {
  if (i.type === "ethernet") return t("cable");
  if (i.rescue) return t("jobRescue", { ssid: s.rescue.ssid });
  if (i.job === "join") return t("jobJoin", { ssid: i.ssid ?? "?" });
  if (i.job === "hotspot") return t("jobHotspot", { ssid: i.ssid ?? "?" });
  return i.connection ? t("jobOffOther", { name: i.connection }) : t("jobOff");
}

/** NetworkManager's device state as a badge. */
export function StateBadge({ i }: { i: NetworkInterface }) {
  const t = useT(networkMessages);
  const state = i.connected ? "ok" : i.state === "unavailable" ? "off" : "info";
  return (
    <Badge state={state} className="badge-sm">
      {i.connected ? t("connected") : i.state === "unavailable" ? t("unavailable") : t("disconnected")}
    </Badge>
  );
}

/** The banners every Network page shows: no helper, a change on its way, the last one failed. */
export function NetworkBanners({ s, iface }: { s: NetworkState; iface?: string }) {
  const t = useT(networkMessages);
  const mine = (name: string | null) => !iface || !name || name === iface;
  return (
    <>
      {!s.helper && (
        <Banner tone="cau" title={t("noHelperTitle")}>
          <Rich text={t("noHelperBody")} />
        </Banner>
      )}
      {s.applying && mine(s.applyingInterface) && (
        <Banner tone="info" title={s.applyingInterface ? t("applying", { iface: s.applyingInterface }) : t("applyingAny")} />
      )}
      {s.error && mine(s.errorInterface) && (
        <Banner tone="crit" title={t("failed")}>
          {s.error}
        </Banner>
      )}
    </>
  );
}

/** Network (admins only): every interface of the Pi; a Wi-Fi interface opens its own page. */
export function NetworkScreen() {
  const t = useT(networkMessages);
  const running = isRunning(useModule("network"));
  const s = useNetworkState(running).data;
  const context = s ? [s.hostname ? `${s.hostname}.local` : null, s.country].filter(Boolean).join(" · ") : undefined;
  return (
    <Screen module="network" title={t("title")} context={running ? context : undefined}>
      <ModuleGate id="network">
        {s ? (
          <div className="vstack network">
            <NetworkBanners s={s} />
            <Interfaces s={s} />
            <Country s={s} />
            <Rescue s={s} />
          </div>
        ) : null}
      </ModuleGate>
    </Screen>
  );
}

function Interfaces({ s }: { s: NetworkState }) {
  const t = useT(networkMessages);
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="h2">{t("interfacesTitle")}</h2>
      </div>
      <p className="body-sm fg2">{t("interfacesHelp")}</p>
      {s.interfaces.length ? (
        <ul className="list">
          {s.interfaces.map((i) => (
            <li key={i.name}>
              <InterfaceRow i={i} s={s} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="body-sm fg2">{t("noInterfaces")}</p>
      )}
    </section>
  );
}

function InterfaceRow({ i, s }: { i: NetworkInterface; s: NetworkState }) {
  const t = useT(networkMessages);
  const body = (
    <>
      <span className="monogram" aria-hidden="true">
        <Icon name={i.type === "wifi" ? "signal" : "hub"} />
      </span>
      <span className="row-main">
        <span className="row-title">
          {i.name} <span className="fg2">· {jobLabel(i, s, t)}</span>
        </span>
        <span className="row-meta">
          {[i.type === "wifi" ? t("wifi") : t("ethernet"), i.address ?? t("noAddress")].join(" · ")}
        </span>
      </span>
      <StateBadge i={i} />
    </>
  );
  // a cable is shown only: nothing to set
  if (i.type !== "wifi") return <div className="row static has-mono">{body}</div>;
  return (
    <Link to="/network/$iface" params={{ iface: i.name }} className="row has-mono">
      {body}
      <Icon name="chevron" />
    </Link>
  );
}

function Country({ s }: { s: NetworkState }) {
  const t = useT(networkMessages);
  const id = useId();
  const locale = useLocale();
  const qc = useQueryClient();
  const list = useMemo(() => countries(locale), [locale]);
  const [country, setCountry] = useState(() => s.country ?? browserCountry() ?? "");
  const save = useMutation({
    mutationFn: (c: string) => networkSetCountry({ country: c }),
    onSuccess: (data, c) => {
      qc.setQueryData(getNetworkInterfacesQueryKey(), data);
      toast(t("countrySent", { country: c }));
    },
  });
  return (
    <section className="card">
      <form
        className="network-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (isCountry(country)) save.mutate(country);
        }}
      >
        <div className="field">
          <label className="label" htmlFor={`${id}-c`}>
            {t("country")}
          </label>
          <select id={`${id}-c`} className="select" required value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">{t("countryChoose")}</option>
            {list.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          <span className="help">{t("countryHelp")}</span>
        </div>
        {save.error && (
          <Banner tone="crit" title={t("failed")}>
            {save.error.message}
          </Banner>
        )}
        <button
          type="submit"
          className="btn"
          disabled={!s.helper || s.applying || save.isPending || !isCountry(country) || country === s.country}
        >
          {t("countrySave")}
        </button>
      </form>
    </section>
  );
}

function Rescue({ s }: { s: NetworkState }) {
  const t = useT(networkMessages);
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="h2">{t("rescueTitle")}</h2>
        {s.rescue.device && (
          <Badge state="cau" className="badge-sm">
            {s.rescue.device}
          </Badge>
        )}
      </div>
      <p className="body-sm">
        <Rich text={t("rescueBody", { ssid: s.rescue.ssid })} />
      </p>
      {s.rescue.device && <p className="body-sm fg2">{t("rescueRuns", { iface: s.rescue.device })}</p>}
    </section>
  );
}
