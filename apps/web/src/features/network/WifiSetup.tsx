import {
  ApiError,
  networkWifiSetupApply,
  networkWifiSetupScan,
  useNetworkWifiSetupState,
  type WifiSetupState,
} from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AuthFrame, useMe } from "../../app/auth";
import { useLocale, useT } from "../../app/i18n";
import { Rich } from "../../app/Rich";
import { Banner, Icon } from "../../ui/outpost";
import { browserCountry, countries, isCountry } from "./countries";
import { wifiSetupMessages } from "./wifiSetupMessages";
import "./wifiSetup.css";

type Role = "hotspot" | "join" | "off";

/**
 * The Wi-Fi step of the first setup (Outpost OS image): its first start
 * opened the hotspot whatever Wi-Fi the Pi has; once the admin account
 * exists, this asks which interface keeps running it and which joins a
 * Wi-Fi, until core (the host helper's report) says it was applied. Only
 * admins, only with the Network module; anything else (no module, an
 * outpost installed with install.sh) goes straight to the app.
 */
export function WifiSetupGate({ children }: { children: ReactNode }) {
  const { isAdmin } = useMe();
  const q = useNetworkWifiSetupState({ query: { enabled: isAdmin, retry: false, refetchOnWindowFocus: false } });
  if (!isAdmin) return <>{children}</>;
  if (q.isPending) return null;
  if (q.data?.pending) return <WifiSetupScreen state={q.data} />;
  return <>{children}</>;
}

const message = (err: unknown) => (err instanceof ApiError || err instanceof Error ? err.message : String(err));

/** The address of Outpost on the joined Wi-Fi. */
const joinedUrl = (s: WifiSetupState) => `http://${s.hostname ?? "outpost"}.local:${s.port}`;

function initialRoles(s: WifiSetupState): Record<string, Role> {
  const hotspot = s.hotspotInterface ?? s.interfaces.find((i) => i.hotspot)?.name ?? s.interfaces[0]?.name;
  const roles: Record<string, Role> = {};
  for (const i of s.interfaces) roles[i.name] = i.name === hotspot ? "hotspot" : "off";
  // a Wi-Fi from outpost.conf (or set before): offered on a second interface
  const spare = s.interfaces.find((i) => roles[i.name] === "off");
  if (s.joinSsid && spare) roles[spare.name] = "join";
  return roles;
}

function WifiSetupScreen({ state: initial }: { state: WifiSetupState }) {
  const t = useT(wifiSetupMessages);
  const locale = useLocale();
  const id = useId();
  const countryList = useMemo(() => countries(locale), [locale]);
  // sent: when the choice went out (unix seconds); polls until the host helper answered
  const [sent, setSent] = useState<number | null>(null);
  const q = useNetworkWifiSetupState({
    query: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchInterval: (query) => (sent !== null || query.state.data?.applying ? 2000 : false),
    },
  });
  const s = q.data ?? initial;
  const [roles, setRoles] = useState<Record<string, Role>>(() => initialRoles(initial));
  const [ssid, setSsid] = useState(initial.joinSsid ?? "");
  const [password, setPassword] = useState("");
  // the Pi's own, else a guess from the browser's language settings (de-CH)
  const [country, setCountry] = useState(() => (isCountry(initial.country) ? initial.country : (browserCountry() ?? "")));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // what this device should do once it went out, worked out before (the link may be gone then)
  const [after, setAfter] = useState<string[]>([]);

  // the host helper answered the choice: an error brings the form back;
  // success closes the step (the gate then shows the app)
  const answered = sent !== null && !s.applying && (s.appliedAt ?? 0) >= sent;
  const pending = s.pending;
  const answerError = s.error;
  const failedText = t("failed");
  const doneText = t("done");
  useEffect(() => {
    if (!answered) return;
    if (pending) {
      setError(answerError ?? failedText);
      setSent(null);
    } else {
      toast(doneText);
    }
  }, [answered, pending, answerError, failedText, doneText]);

  const role = (iface: string): Role => roles[iface] ?? "off";
  const setRole = (iface: string, r: Role) =>
    setRoles((old) => {
      const next: Record<string, Role> = {};
      // one hotspot and one joined Wi-Fi at most: the one chosen last wins
      for (const [k, v] of Object.entries(old)) next[k] = r !== "off" && v === r ? "off" : v;
      next[iface] = r;
      return next;
    });

  const hotspotIface = s.interfaces.find((i) => role(i.name) === "hotspot")?.name ?? null;
  const joinIface = s.interfaces.find((i) => role(i.name) === "join")?.name ?? null;
  const currentHotspot = s.interfaces.find((i) => i.hotspot)?.name ?? s.hotspotInterface;
  const known = s.networks.find((n) => n.ssid === ssid);
  const saved = !!ssid && ssid === s.joinSsid;
  const wifi = ssid || t("wifiName");

  // what happens to this device's connection (it is most likely on the hotspot)
  const effects: string[] = [];
  if (!hotspotIface && joinIface) {
    effects.push(t("closes", { wifi, url: joinedUrl(s) }), t("fallbackNote", { wifi }));
  } else if (hotspotIface && hotspotIface !== currentHotspot) {
    effects.push(t("moves", { iface: hotspotIface, ssid: s.hotspotSsid ?? "Outpost" }));
  } else if (hotspotIface) {
    effects.push(t("keep", { iface: hotspotIface }));
  }
  if (hotspotIface && joinIface && ssid) effects.push(t("joinedUrl", { wifi, url: joinedUrl(s) }));

  const valid = isCountry(country) && (!!hotspotIface || !!joinIface) && (!joinIface || !!ssid.trim());

  const scan = async () => {
    try {
      await networkWifiSetupScan();
      await q.refetch();
    } catch (err) {
      setError(message(err));
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return setError(t(isCountry(country) ? "noRole" : "noCountry"));
    setBusy(true);
    setError(null);
    try {
      const at = Math.floor(Date.now() / 1000);
      await networkWifiSetupApply({
        hotspotInterface: hotspotIface,
        joinInterface: joinIface,
        ssid: joinIface ? ssid.trim() : undefined,
        password: joinIface ? password : undefined,
        country,
      });
      setAfter(effects);
      setSent(at);
      setPassword("");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent !== null) {
    return (
      <AuthFrame title={t("title")}>
        <div className="auth-form" aria-live="polite">
          <Banner tone="info" title={t("sentTitle")}>
            {t("sentBody")}
          </Banner>
          {after.map((line) => (
            <p key={line} className="body-sm">
              <Rich text={line} />
            </p>
          ))}
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title={t("title")}>
      <form className="auth-form" onSubmit={(e) => void submit(e)}>
        <h2 className="h2">{t("heading")}</h2>
        <p className="body-sm fg2">{t("intro")}</p>

        <div className="field">
          <label className="label" htmlFor={`${id}-c`}>
            {t("country")}
          </label>
          <select id={`${id}-c`} className="select" required value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">{t("countryChoose")}</option>
            {countryList.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          <span className="help">{t("countryHelp")}</span>
        </div>

        {!s.interfaces.length && <Banner tone="cau" title={t("noInterfaces")} />}
        {s.interfaces.map((i) => (
          <div key={i.name} className="wifi-iface">
            <div className="wifi-iface-head">
              <Icon name="signal" />
              <span className="mono">{i.name}</span>
              <span className="help">
                {i.hotspot ? t("nowHotspot") : i.connection ? t("nowConnected", { name: i.connection }) : i.state}
              </span>
            </div>
            <div className="seg" role="group" aria-label={t("roles", { iface: i.name })}>
              {(["hotspot", "join", "off"] as const).map((r) => (
                <button key={r} type="button" aria-pressed={role(i.name) === r} onClick={() => setRole(i.name, r)}>
                  {t(r === "hotspot" ? "roleHotspot" : r === "join" ? "roleJoin" : "roleOff")}
                </button>
              ))}
            </div>
          </div>
        ))}

        {joinIface && (
          <>
            <div className="field">
              <label className="label" htmlFor={`${id}-s`}>
                {t("wifiName")}
              </label>
              <input
                id={`${id}-s`}
                className="input"
                list={`${id}-n`}
                autoComplete="off"
                spellCheck={false}
                required
                maxLength={32}
                value={ssid}
                onChange={(e) => setSsid(e.target.value)}
              />
              <datalist id={`${id}-n`}>
                {s.networks.map((n) => (
                  <option key={n.ssid} value={n.ssid} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label className="label" htmlFor={`${id}-p`}>
                {t("password")}
              </label>
              <input
                id={`${id}-p`}
                className="input"
                type="password"
                autoComplete="off"
                maxLength={64}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <span className="help">{saved ? t("passwordSaved") : known && !known.secure ? t("passwordOpen") : null}</span>
            </div>
            <div className="wifi-nearby">
              <span className="label">{t("nearby")}</span>
              {s.networks.length ? (
                <div className="chips">
                  {s.networks.slice(0, 12).map((n) => (
                    <button key={n.ssid} type="button" className="chip" aria-pressed={n.ssid === ssid} onClick={() => setSsid(n.ssid)}>
                      {n.ssid}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="help">{t("noNetworks")}</span>
              )}
              <button type="button" className="btn btn-sm" disabled={s.applying} onClick={() => void scan()}>
                <Icon name="refresh" />
                {t("scan")}
              </button>
              {s.interfaces.length < 2 && <span className="help">{t("scanBusy")}</span>}
            </div>
          </>
        )}

        {effects.map((line) => (
          <p key={line} className="body-sm fg2">
            <Rich text={line} />
          </p>
        ))}
        {error && (
          <Banner tone="crit" title={t("failed")}>
            {error}
          </Banner>
        )}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || s.applying || !valid}>
          {t("apply")}
        </button>
      </form>
    </AuthFrame>
  );
}
