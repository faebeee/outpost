import {
  ApiError,
  networkWifiSetupApply,
  networkWifiSetupScan,
  useNetworkWifiSetupState,
  type WifiSetupState,
} from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { Fragment, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AuthFrame, useMe } from "../../app/auth";
import { useLocale, useT } from "../../app/i18n";
import { Rich } from "../../app/Rich";
import { Banner, Icon } from "../../ui/outpost";
import { browserCountry, countries, isCountry } from "./countries";
import { wifiSetupMessages } from "./wifiSetupMessages";
import "./wifiSetup.css";

type Mode = "hotspot" | "wifi";

/**
 * The Wi-Fi step of the first setup (Outpost OS image): its first start
 * opened the hotspot whatever Wi-Fi the Pi has; once the admin account
 * exists, this asks whether the Pi keeps the hotspot or joins a Wi-Fi
 * network, until core (the host helper's report) says a choice applied.
 * While the hotspot is open (the image starts it without a password, so a
 * phone joins it without a screen), the step also makes the admin choose
 * its password.
 * Only admins, only with the Network module; anything else (no module, an
 * outpost installed with install.sh) goes straight to the app. Later the
 * same settings are on the Network screen (WifiCard).
 */
export function WifiSetupGate({ children }: { children: ReactNode }) {
  const t = useT(wifiSetupMessages);
  const { isAdmin } = useMe();
  const q = useNetworkWifiSetupState({ query: { enabled: isAdmin, retry: false, refetchOnWindowFocus: false } });
  if (!isAdmin) return <>{children}</>;
  if (q.isPending) return null;
  if (q.data?.pending) {
    return (
      <AuthFrame title={t("title")}>
        <WifiForm initial={q.data} setup />
      </AuthFrame>
    );
  }
  return <>{children}</>;
}

/** The Wi-Fi settings on the Network screen (admins: the whole module is theirs). */
export function WifiCard() {
  const t = useT(wifiSetupMessages);
  const q = useNetworkWifiSetupState({ query: { retry: false, refetchOnWindowFocus: false } });
  const s = q.data;
  return (
    <article className="card wifi-card">
      <div className="card-head">
        <h2 className="h2">{t("cardTitle")}</h2>
      </div>
      {q.error && (
        <Banner tone="crit" title={t("failed")}>
          {message(q.error)}
        </Banner>
      )}
      {s && !s.helper && (
        <Banner tone="info" title={t("noHelper")}>
          <Rich text={t("noHelperBody")} />
        </Banner>
      )}
      {s?.helper && !s.hotspotMode && (
        <Banner tone="info" title={t("noFallback")}>
          <Rich text={t("noFallbackBody")} />
        </Banner>
      )}
      {s?.helper && s.hotspotMode && <WifiForm initial={s} />}
    </article>
  );
}

const message = (err: unknown) => (err instanceof ApiError || err instanceof Error ? err.message : String(err));

/** The address of Outpost on the joined Wi-Fi. */
const joinedUrl = (s: WifiSetupState) => `http://${s.hostname ?? "outpost"}.local:${s.port}`;

/** The settings as they are: hotspot mode unless the Pi joins a Wi-Fi without a hotspot of its own. */
function initialChoice(s: WifiSetupState) {
  const names = s.interfaces.map((i) => i.name);
  const hotspotNow = s.interfaces.find((i) => i.hotspot)?.name;
  const first = names[0] ?? "";
  // the first that can run a hotspot (a USB stick often can't)
  const firstAp = s.interfaces.find((i) => i.ap !== false)?.name ?? first;
  const mode: Mode = s.hotspotMode === "fallback" && !!s.joinSsid && !s.pending ? "wifi" : "hotspot";
  const hotspotIface = (mode === "hotspot" ? s.hotspotInterface : null) ?? hotspotNow ?? firstAp;
  const other = names.find((n) => n !== hotspotIface) ?? "";
  return {
    mode,
    hotspotIface,
    // hotspot mode with a second interface: it may join a Wi-Fi too
    alsoJoin: mode === "hotspot" && !!s.joinSsid && !!s.joinInterface && s.joinInterface !== hotspotIface,
    extraIface: s.joinInterface && s.joinInterface !== hotspotIface ? s.joinInterface : other,
    joinIface: (mode === "wifi" ? s.joinInterface : null) ?? s.hotspotInterface ?? first,
  };
}

/**
 * The Wi-Fi settings: hotspot or a Wi-Fi network, the interfaces, the Wi-Fi
 * to join and the country. Sent to core, applied by root's host helper a
 * few seconds later (the previous settings come back when the Wi-Fi can't
 * be joined); polls until it answered.
 */
function WifiForm({ initial, setup = false }: { initial: WifiSetupState; setup?: boolean }) {
  const t = useT(wifiSetupMessages);
  const locale = useLocale();
  const id = useId();
  const countryList = useMemo(() => countries(locale), [locale]);
  // sent: the host helper's last report when the choice went out (appliedAt, the
  // Pi's clock: an offline Pi's time may be hours off this device's); polls
  // until a newer report answers it
  const [sent, setSent] = useState<number | null>(null);
  const q = useNetworkWifiSetupState({
    query: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchInterval: (query) => (sent !== null || query.state.data?.applying ? 2000 : false),
    },
  });
  const s = q.data ?? initial;
  const [choice, setChoice] = useState(() => initialChoice(initial));
  const [ssid, setSsid] = useState(initial.joinSsid ?? "");
  const [password, setPassword] = useState("");
  // the hotspot's new password: required while it is open, else optional (empty keeps it)
  const [hotspotPassword, setHotspotPassword] = useState("");
  // the Pi's own, else a guess from the browser's language settings (de-CH)
  const [country, setCountry] = useState(() => (isCountry(initial.country) ? initial.country : (browserCountry() ?? "")));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // what this device should do once it went out, worked out before (the link may be gone then)
  const [after, setAfter] = useState<string[]>([]);

  // the host helper answered: an error brings the form back; success closes
  // the first setup's step (the gate then shows the app) or the card's wait
  const answered = sent !== null && !s.applying && (s.appliedAt ?? 0) > sent;
  const answerError = s.error;
  const doneText = t("done");
  useEffect(() => {
    if (!answered) return;
    if (answerError) {
      setError(answerError);
    } else {
      toast(doneText);
      setPassword("");
      setHotspotPassword("");
    }
    setSent(null);
  }, [answered, answerError, doneText]);

  const set = (patch: Partial<ReturnType<typeof initialChoice>>) => setChoice((c) => ({ ...c, ...patch }));
  const names = s.interfaces.map((i) => i.name);
  const two = names.length >= 2;
  const others = names.filter((n) => n !== choice.hotspotIface);
  const hotspotIface = choice.mode === "hotspot" ? choice.hotspotIface || null : null;
  const joinIface =
    choice.mode === "wifi"
      ? choice.joinIface || null
      : choice.alsoJoin && two
        ? others.includes(choice.extraIface)
          ? choice.extraIface
          : (others[0] ?? null)
        : null;
  const currentHotspot = s.interfaces.find((i) => i.hotspot)?.name ?? null;
  const known = s.networks.find((n) => n.ssid === ssid);
  const saved = !!ssid && ssid === s.joinSsid;
  const wifi = ssid || t("wifiName");
  const hotspotName = s.hotspotSsid ?? "Outpost";

  // what happens to this device's connection (it may well be on the hotspot)
  const effects: string[] = [];
  if (!hotspotIface && joinIface) {
    effects.push(t("closes", { wifi, url: joinedUrl(s) }), t("fallbackNote", { wifi }));
  } else if (hotspotIface && currentHotspot && hotspotIface !== currentHotspot) {
    effects.push(t("moves", { iface: hotspotIface, ssid: hotspotName }));
  } else if (hotspotIface && !currentHotspot) {
    effects.push(t("opens", { iface: hotspotIface, ssid: hotspotName }));
  } else if (hotspotIface) {
    effects.push(t("keep", { iface: hotspotIface }));
  }
  if (hotspotIface && joinIface && ssid) effects.push(t("joinedUrl", { wifi, url: joinedUrl(s) }));
  // a new password restarts the hotspot this device may be on
  if (hotspotPassword && hotspotIface && currentHotspot) effects.push(t("rejoin", { ssid: hotspotName }));

  const noAp = (name: string | null) => !!name && s.interfaces.find((i) => i.name === name)?.ap === false;
  const hotspotPasswordOk = hotspotPassword
    ? hotspotPassword.length >= 8 && hotspotPassword.length <= 63 && /^[\x20-\x7e]+$/.test(hotspotPassword) && !hotspotPassword.includes('"')
    : !s.hotspotOpen;
  const valid = isCountry(country) && (!!hotspotIface || !!joinIface) && (!joinIface || !!ssid.trim()) && !noAp(hotspotIface) && hotspotPasswordOk;

  /** "wlan0 · runs the hotspot now" */
  const ifaceLabel = (name: string) => {
    const i = s.interfaces.find((x) => x.name === name);
    const now = !i ? "" : i.hotspot ? t("nowHotspot") : i.connection ? t("nowConnected", { name: i.connection }) : i.state;
    return now ? `${name} · ${now}` : name;
  };
  const ifaceSelect = (
    key: string,
    value: string,
    options: string[],
    onChange: (v: string) => void,
    label: string,
    forHotspot = false,
  ) => (
    <div className="field">
      <label className="label" htmlFor={`${id}-${key}`}>
        {label}
      </label>
      <select id={`${id}-${key}`} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((n) => (
          <option key={n} value={n} disabled={forHotspot && noAp(n)}>
            {forHotspot && noAp(n) ? `${n} · ${t("noApShort")}` : ifaceLabel(n)}
          </option>
        ))}
      </select>
      {forHotspot && noAp(value) && <span className="help">{t("noAp", { iface: value })}</span>}
    </div>
  );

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
    if (!valid) {
      return setError(
        !isCountry(country) ? t("noCountry") : noAp(hotspotIface) ? t("noAp", { iface: hotspotIface ?? "" }) : !hotspotPasswordOk ? t("hotspotPasswordBad") : t("noRole"),
      );
    }
    setBusy(true);
    setError(null);
    try {
      const before = await networkWifiSetupApply({
        hotspotInterface: hotspotIface,
        joinInterface: joinIface,
        ssid: joinIface ? ssid.trim() : undefined,
        password: joinIface ? password : undefined,
        hotspotPassword: hotspotPassword || undefined,
        country,
      });
      setAfter(effects);
      setSent(before.appliedAt ?? 0);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent !== null) {
    return (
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
    );
  }

  return (
    <form className="auth-form wifi-form" onSubmit={(e) => void submit(e)}>
      {setup && (
        <>
          <h2 className="h2">{t("heading")}</h2>
          <p className="body-sm fg2">{t("intro")}</p>
        </>
      )}

      {!setup && s.interfaces.length > 0 && (
        <dl className="kv">
          {s.interfaces.map((i) => (
            <Fragment key={i.name}>
              <dt>{i.name}</dt>
              <dd>{i.hotspot ? t("nowHotspotNamed", { ssid: hotspotName }) : i.connection ? t("nowConnected", { name: i.connection }) : i.state}</dd>
            </Fragment>
          ))}
        </dl>
      )}

      {!s.interfaces.length && <Banner tone="cau" title={t("noInterfaces")} />}

      <div className="field">
        <span className="label" id={`${id}-m`}>
          {t("mode")}
        </span>
        <div className="seg" role="group" aria-labelledby={`${id}-m`}>
          {(["hotspot", "wifi"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={choice.mode === m} onClick={() => set({ mode: m })}>
              {t(m === "hotspot" ? "modeHotspot" : "modeWifi")}
            </button>
          ))}
        </div>
        <span className="help">{t(choice.mode === "hotspot" ? "modeHotspotHelp" : "modeWifiHelp", { ssid: hotspotName })}</span>
      </div>

      {(s.hotspotOpen || choice.mode === "hotspot") && (
        <div className={`field${hotspotPassword && !hotspotPasswordOk ? " is-error" : ""}`}>
          <label className="label" htmlFor={`${id}-hp`}>
            {t(s.hotspotOpen ? "hotspotPassword" : "hotspotPasswordNew")}
          </label>
          {/* shown as typed: a typo would lock every device out of the hotspot */}
          <input
            id={`${id}-hp`}
            className="input mono"
            type="text"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            required={s.hotspotOpen}
            minLength={8}
            maxLength={63}
            aria-invalid={(!!hotspotPassword && !hotspotPasswordOk) || undefined}
            value={hotspotPassword}
            onChange={(e) => setHotspotPassword(e.target.value)}
          />
          <span className="help">{s.hotspotOpen ? t("hotspotPasswordOpen", { ssid: hotspotName }) : t("hotspotPasswordKeep")}</span>
        </div>
      )}

      {choice.mode === "hotspot" && two && ifaceSelect("h", choice.hotspotIface, names, (v) => set({ hotspotIface: v }), t("hotspotOn"), true)}
      {choice.mode === "hotspot" && two && (
        <div className="switch-row">
          <div className="row-main">
            <span className="row-title" id={`${id}-aj`}>
              {t("alsoJoin")}
            </span>
            <span className="row-meta body-sm fg2">{t("alsoJoinHelp")}</span>
          </div>
          <button
            type="button"
            className="switch"
            role="switch"
            aria-checked={choice.alsoJoin}
            aria-labelledby={`${id}-aj`}
            onClick={() => set({ alsoJoin: !choice.alsoJoin })}
          />
        </div>
      )}
      {choice.mode === "hotspot" &&
        choice.alsoJoin &&
        others.length > 1 &&
        ifaceSelect("x", joinIface ?? "", others, (v) => set({ extraIface: v }), t("joinWith"))}
      {choice.mode === "wifi" && two && ifaceSelect("j", choice.joinIface, names, (v) => set({ joinIface: v }), t("joinWith"))}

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
            {!two && currentHotspot && <span className="help">{t("scanBusy")}</span>}
          </div>
        </>
      )}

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
  );
}
