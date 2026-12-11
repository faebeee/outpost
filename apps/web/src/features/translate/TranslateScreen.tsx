import {
  getTranslateLanguagesQueryKey,
  useTranslateInstall,
  useTranslateLanguages,
  useTranslateRefreshCatalog,
  useTranslateRemove,
  useTranslateTranslate,
  type TranslateLanguage,
  type TranslateLanguages,
} from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState, type KeyboardEvent } from "react";
import { useMe } from "../../app/auth";
import { useConfirm } from "../../app/Dialog";
import { bytes } from "../../app/format";
import { formatDate, formatNumber, useLocale, useT, type Locale, type T } from "../../app/i18n";
import { Screen } from "../../app/Screen";
import { Badge, Banner, Icon, Illustration, Progress } from "../../ui/outpost";
import { ModuleGate } from "../modules/ModuleGate";
import { moduleMessages } from "../modules/messages";
import { isRunning, useModule } from "../modules/useModules";
import { translateMessages } from "./messages";
import { setupMessages } from "../setup/messages";
import "./translate.css";

type TT = T<(typeof translateMessages)["en"]>;

const PIVOT = "en";
const MAX_TEXT = 5000;
const PAIR_KEY = "outpost-translate-pair";

/** A language's name in the language in use ("Deutsch" in German, "German" in English). */
function useLanguageName(): (code: string) => string {
  const locale = useLocale();
  return useMemo(() => languageName(locale), [locale]);
}

function languageName(locale: Locale): (code: string) => string {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([locale], { type: "language" });
  } catch {
    /* an old browser: codes */
  }
  return (code) => {
    const n = names?.of(code);
    return n ? n.charAt(0).toLocaleUpperCase(locale) + n.slice(1) : code.toUpperCase();
  };
}

/** Translate: text translation on the Pi (Bergamot). The languages are an admin's, in Setup > Translate (TranslateLanguagesSetup). */
export function TranslateScreen() {
  const title = useT(moduleMessages)("label.translate");
  const t = useT(translateMessages);
  const running = isRunning(useModule("translate"));
  const langs = useTranslateLanguages({ query: { enabled: running } });
  const count = langs.data?.languages.filter((l) => l.toEnglish || l.fromEnglish).length;
  return (
    <Screen module="translate" title={title} context={running && count !== undefined ? <span>{t("installedCount", { count })}</span> : undefined}>
      <ModuleGate id="translate">
        <Translate />
      </ModuleGate>
    </Screen>
  );
}

function Translate() {
  const t = useT(translateMessages);
  const ts = useT(setupMessages);
  const { isAdmin } = useMe();
  const langs = useTranslateLanguages({
    query: {
      // every few seconds while a language downloads, so its progress moves
      refetchInterval: (q) => (q.state.data?.languages.some((l) => l.state === "downloading" || l.state === "queued") ? 2_000 : 60_000),
    },
  });

  if (langs.error) {
    return (
      <Banner tone="crit" title={t("cantRead")}>
        {langs.error.message}
      </Banner>
    );
  }
  if (!langs.data) return <p className="label">{t("loading")}…</p>;
  const data = langs.data;
  const usable = data.languages.some((l) => l.toEnglish || l.fromEnglish);

  return (
    <div className="translate">
      {!data.engine && (
        <Banner tone="crit" title={t("failed")}>
          {t("noEngine")}
        </Banner>
      )}
      {usable ? (
        <Translator data={data} />
      ) : (
        <div className="empty">
          <Illustration name="generic" />
          <p className="empty-title">{t("noLanguages")}</p>
          <p>{ts("noLanguagesUser")}</p>
          {isAdmin && (
            <Link to="/setup/translate" className="btn btn-primary">
              <Icon name="download" />
              {ts("manageLanguages")}
            </Link>
          )}
        </div>
      )}
      {usable && isAdmin && (
        <div className="translate-actions">
          <Link to="/setup/translate" className="btn btn-ghost btn-sm">
            <Icon name="download" />
            {ts("manageLanguages")}
          </Link>
        </div>
      )}
    </div>
  );
}

function readPair(): { from: string; to: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(PAIR_KEY) ?? "null") as unknown;
    if (v && typeof v === "object" && "from" in v && "to" in v && typeof v.from === "string" && typeof v.to === "string") return { from: v.from, to: v.to };
  } catch {
    /* storage unavailable */
  }
  return null;
}

function savePair(from: string, to: string) {
  try {
    localStorage.setItem(PAIR_KEY, JSON.stringify({ from, to }));
  } catch {
    /* storage unavailable */
  }
}

/** Which languages can be translated from and into, and whether one pair works. */
function directions(languages: TranslateLanguage[]) {
  const into = new Set(languages.filter((l) => l.toEnglish).map((l) => l.code));
  const outOf = new Set(languages.filter((l) => l.fromEnglish).map((l) => l.code));
  const sources = [...(outOf.size ? [PIVOT] : []), ...into];
  const targets = [...(into.size ? [PIVOT] : []), ...outOf];
  const works = (from: string, to: string) =>
    from !== to && (from === PIVOT ? outOf.has(to) : to === PIVOT ? into.has(from) : into.has(from) && outOf.has(to));
  return { sources, targets, works };
}

function Translator({ data }: { data: TranslateLanguages }) {
  const t = useT(translateMessages);
  const name = useLanguageName();
  const { sources, targets, works } = directions(data.languages);
  const saved = useMemo(readPair, []);
  const [pick, setPick] = useState<{ from: string; to: string }>(() => saved ?? { from: sources.find((c) => c !== PIVOT) ?? PIVOT, to: PIVOT });
  const from = sources.includes(pick.from) ? pick.from : (sources[0] ?? PIVOT);
  const to = targets.includes(pick.to) && pick.to !== from ? pick.to : (targets.find((c) => c !== from) ?? PIVOT);
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const run = useTranslateTranslate();
  const result = run.data && run.data.from === from && run.data.to === to ? run.data : null;

  const choose = (next: { from: string; to: string }) => {
    setPick(next);
    savePair(next.from, next.to);
    run.reset();
  };
  const ok = works(from, to);
  const canSwap = works(to, from);
  const swap = () => {
    if (!canSwap) return;
    if (result) setText(result.text);
    choose({ from: to, to: from });
  };
  const go = () => {
    if (!ok || !text.trim() || run.isPending) return;
    setCopied(false);
    run.mutate({ data: { from, to, text } });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      go();
    }
  };
  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.text);
      setCopied(true);
    } catch {
      /* no clipboard (plain HTTP): the text is selectable */
    }
  };
  const clipboard = typeof window !== "undefined" && window.isSecureContext && !!navigator.clipboard;

  return (
    <div className="card translate-card">
      <div className="translate-bar">
        <label className="field translate-lang">
          <span className="label">{t("from")}</span>
          <select className="select" value={from} onChange={(e) => choose({ from: e.target.value, to })}>
            {sources.map((c) => (
              <option key={c} value={c}>
                {name(c)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-icon" onClick={swap} disabled={!canSwap} aria-label={t("swap")} title={t("swap")}>
          <Icon name="refresh" />
        </button>
        <label className="field translate-lang">
          <span className="label">{t("to")}</span>
          <select className="select" value={to} onChange={(e) => choose({ from, to: e.target.value })}>
            {targets
              .filter((c) => c !== from)
              .map((c) => (
                <option key={c} value={c}>
                  {name(c)}
                </option>
              ))}
          </select>
        </label>
      </div>

      <div className="translate-panes">
        <label className="field">
          <span className="label">{t("source")}</span>
          <textarea
            className="textarea translate-text"
            lang={from}
            value={text}
            maxLength={MAX_TEXT}
            placeholder={t("sourcePlaceholder")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            rows={8}
          />
          <span className="help translate-meta">
            <span>{t("shortcut")}</span>
            <span className="mono">{t("chars", { count: formatNumber(text.length), max: formatNumber(MAX_TEXT) })}</span>
          </span>
        </label>
        <div className="field">
          <span className="label">{t("translation")}</span>
          <output className="translate-text translate-out" lang={to} aria-live="polite" aria-busy={run.isPending}>
            {run.isPending ? <span className="fg2">{t("translating")}</span> : result?.text}
          </output>
          {result && (
            <span className="help translate-meta">
              <span>
                {[result.via ? t("via", { lang: name(result.via) }) : null, t("took", { seconds: formatNumber(result.ms / 1000, undefined, { maximumFractionDigits: 1 }) })]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          )}
        </div>
      </div>

      {!ok && <p className="help">{t("noRoute", { from: name(from), to: name(to) })}</p>}
      {run.error && (
        <Banner tone="crit" title={t("failed")}>
          {run.error.message}
        </Banner>
      )}

      <div className="translate-actions">
        <button type="button" className="btn btn-primary" onClick={go} disabled={!ok || !text.trim() || run.isPending}>
          {run.isPending ? t("translating") : t("translate")}
        </button>
        {clipboard && (
          <button type="button" className="btn" onClick={() => void copy()} disabled={!result}>
            {copied ? <Icon name="ok" /> : null}
            {copied ? t("copied") : t("copy")}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            setText("");
            run.reset();
          }}
          disabled={!text && !result}
        >
          <Icon name="close" />
          {t("clear")}
        </button>
      </div>
      <p className="help">{t("firstRun")}</p>
    </div>
  );
}

const STATE_BADGE: Record<TranslateLanguage["state"], "ok" | "info" | "cau" | "crit" | "off"> = {
  installed: "ok",
  partial: "cau",
  downloading: "info",
  queued: "info",
  failed: "crit",
  missing: "off",
};

/** Setup > Translate (admins): the languages, the engine's state, download and delete. */
export function TranslateLanguagesSetup() {
  const t = useT(translateMessages);
  const langs = useTranslateLanguages({
    query: {
      refetchInterval: (q) => (q.state.data?.languages.some((l) => l.state === "downloading" || l.state === "queued") ? 2_000 : 60_000),
    },
  });
  if (langs.error) {
    return (
      <Banner tone="crit" title={t("cantRead")}>
        {langs.error.message}
      </Banner>
    );
  }
  if (!langs.data) return <p className="label">{t("loading")}…</p>;
  return (
    <div className="translate">
      {!langs.data.engine && (
        <Banner tone="crit" title={t("failed")}>
          {t("noEngine")}
        </Banner>
      )}
      <Languages data={langs.data} />
    </div>
  );
}

/** Admins: download and delete languages. */
function Languages({ data }: { data: TranslateLanguages }) {
  const t = useT(translateMessages);
  const name = useLanguageName();
  const qc = useQueryClient();
  const [confirmEl, confirm] = useConfirm();
  const update = { onSuccess: (next: TranslateLanguages) => qc.setQueryData(getTranslateLanguagesQueryKey(), next) };
  const install = useTranslateInstall({ mutation: update });
  const remove = useTranslateRemove({ mutation: update });
  const refresh = useTranslateRefreshCatalog({ mutation: update });
  const error = install.error ?? remove.error ?? refresh.error;
  const busy = install.isPending || remove.isPending;

  const [query, setQuery] = useState("");
  const q = query.trim().toLocaleLowerCase();
  // ready or in progress first, then by name in the language in use
  const rank = (l: TranslateLanguage) => (l.state === "missing" ? 1 : 0);
  const shown = data.languages
    .map((l) => ({ l, label: name(l.code) }))
    .filter(({ l, label }) => !q || label.toLocaleLowerCase().includes(q) || l.code.toLowerCase().startsWith(q))
    .sort((a, b) => rank(a.l) - rank(b.l) || a.label.localeCompare(b.label));

  const ask = async (l: TranslateLanguage) => {
    if (await confirm({ message: t("confirmRemove", { name: name(l.code) }), confirm: t("remove") })) remove.mutate({ code: l.code });
  };

  return (
    <section className="card translate-langs">
      <div className="card-head">
        <h2 className="h2">{t("languages")}</h2>
        <span className="label">
          {[data.free !== null ? t("free", { size: bytes(data.free) }) : null, data.catalogUpdatedAt ? t("catalogAt", { date: formatDate(data.catalogUpdatedAt, { dateStyle: "medium" }) }) : null]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <p className="help">{t("languagesHelp")}</p>
      {data.catalogError && (
        <Banner
          tone={data.catalogUpdatedAt ? "cau" : "crit"}
          title={t("catalogFailed")}
          action={
            <button type="button" className="btn" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
              <Icon name="refresh" />
              {t("refresh")}
            </button>
          }
        >
          {data.catalogUpdatedAt ? data.catalogError : `${t("catalogNever")} (${data.catalogError})`}
        </Banner>
      )}
      {error && (
        <Banner tone="crit" title={t("failed")}>
          {error.message}
        </Banner>
      )}
      {data.languages.length > 8 && (
        <label className="field">
          <span className="label">{t("filter")}</span>
          <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        </label>
      )}
      {q && !shown.length && <p className="help">{t("noMatch", { q: query.trim() })}</p>}
      <ul className="list">
        {shown.map(({ l }) => (
          <li key={l.code}>
            <div className="row-actions">
              <div className="row static">
                <span className="row-main">
                  <span className="row-title">
                    {name(l.code)} <span className="mono fg2">{l.code}</span>
                  </span>
                  <span className="row-meta">{languageMeta(t, l)}</span>
                  {l.state === "downloading" && l.size ? <Progress ratio={Math.min(1, (l.downloadedBytes ?? 0) / l.size)} /> : null}
                  {l.state === "failed" && l.error ? <span className="field-error">{l.error}</span> : null}
                </span>
                <Badge state={STATE_BADGE[l.state]} className="badge-sm">
                  {t(`state.${l.state}`)}
                </Badge>
              </div>
              <div className="row-acts">
                {(l.state === "missing" || l.state === "partial" || l.state === "failed") && l.offered && (
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={() => install.mutate({ code: l.code })} aria-label={t("downloadName", { name: name(l.code) })}>
                    <Icon name="download" />
                    {l.state === "failed" ? t("retry") : t("download")}
                  </button>
                )}
                {l.update && l.offered && l.state === "installed" && (
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={() => install.mutate({ code: l.code })} aria-label={t("updateName", { name: name(l.code) })}>
                    <Icon name="refresh" />
                    {t("update")}
                  </button>
                )}
                {(l.state === "downloading" || l.state === "queued") && (
                  <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => remove.mutate({ code: l.code })}>
                    <Icon name="close" />
                    {t("cancel")}
                  </button>
                )}
                {l.installedBytes > 0 && l.state !== "downloading" && l.state !== "queued" && (
                  <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={busy} onClick={() => void ask(l)} aria-label={t("removeName", { name: name(l.code) })} title={t("remove")}>
                    <Icon name="trash" />
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {!data.catalogError && (
        <div className="translate-actions">
          <button type="button" className="btn btn-ghost btn-sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            <Icon name="refresh" />
            {t("refresh")}
          </button>
        </div>
      )}
      {confirmEl}
    </section>
  );
}

function languageMeta(t: TT, l: TranslateLanguage): string {
  const parts: string[] = [];
  if (l.state === "downloading" && l.size) parts.push(t("aboutOf", { done: bytes(l.downloadedBytes ?? 0), total: bytes(l.size) }));
  else if (l.installedBytes > 0) parts.push(bytes(l.installedBytes));
  else if (l.size) parts.push(bytes(l.size));
  if (l.state === "partial") parts.push(l.toEnglish ? t("toEnglishOnly") : t("fromEnglishOnly"));
  if (l.update) parts.push(t("newer"));
  if (!l.offered) parts.push(t("notOffered"));
  return parts.join(" · ");
}
