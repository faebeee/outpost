import {
  ApiError,
  getLibraryCatalogQueryKey,
  getLibrarySyncQueryKey,
  librarySelect,
  useLibraryCatalog,
  type CatalogBook,
  type LibraryCatalog,
  type LibrarySync,
} from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { bytes } from "../../app/format";
import type { StatusState } from "@outpost/ui/outpost.js";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMe } from "../../app/auth";
import { Badge, Banner, HoldButton, Icon, Progress } from "../../ui/outpost";
import { langName } from "./books";
import { isRunning, useModule } from "../modules/useModules";
import { SyncStatus, useStartSync, useSync } from "./SyncStatus";
import "./library.css";
import { useT, type T } from "../../app/i18n";
import { Rich } from "../../app/Rich";
import { libraryMessages } from "./messages";

type LT = T<(typeof libraryMessages)["en"]>;

const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

const STATE: Record<CatalogBook["state"], StatusState | null> = {
  installed: "ok",
  downloading: "info",
  queued: "info",
  missing: "cau",
  available: null,
};

/** The offered books, refreshed while a sync runs (states change as books finish). */
export function useCatalog(syncing: boolean) {
  const running = isRunning(useModule("knowledge"));
  return useLibraryCatalog({ query: { enabled: running, refetchInterval: syncing ? 5_000 : false } });
}

/** Context line: "3 OF 17 BOOKS SELECTED · 120 GB FREE". */
export function CatalogContext() {
  const t = useT(libraryMessages);
  const sync = useSync();
  const { data } = useCatalog(sync?.state === "running");
  const books = data?.groups.flatMap((g) => g.books) ?? [];
  const selected = books.filter((b) => b.selected).length;
  return (
    <>
      <span>{t("downloadsHere")}</span>
      <span>
        {data
          ? [t("selectedOf", { selected, total: books.length }), data.freeBytes != null ? t("free", { size: bytes(data.freeBytes) }) : ""]
              .filter(Boolean)
              .join(" · ")
          : t("loading")}
      </span>
    </>
  );
}

/**
 * Choose which books this box keeps: tick books to download them, untick
 * installed ones to delete them, then apply. Nothing downloads before that.
 * Deleting is an admin's call: a user can only add books.
 */
export function Catalog() {
  const t = useT(libraryMessages);
  const qc = useQueryClient();
  const sync = useSync();
  const { data, error, refetch, isFetching } = useCatalog(sync?.state === "running");
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [filter, setFilter] = useState<"all" | "box">("all");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const updates = useStartSync();
  const { isAdmin } = useMe();

  const books = useMemo(() => data?.groups.flatMap((g) => g.books) ?? [], [data]);
  const saved = useMemo(() => new Set(books.filter((b) => b.selected).map((b) => b.key)), [books]);
  const chosen = draft ?? saved;

  // a book added by name shows up in "Other books" once the server knows it
  useEffect(() => {
    if (added.length && books.length) setAdded((a) => a.filter((k) => !books.some((b) => b.key === k)));
  }, [books, added.length]);

  // a user can't untick what the box keeps (core refuses: it deletes books)
  const locked = (b: CatalogBook) => !isAdmin && (saved.has(b.key) || b.state === "installed");

  const toggle = (key: string) => {
    const next = new Set(chosen);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setDraft(next);
  };

  const byKey = new Map(books.map((b) => [b.key, b]));
  const download = [...chosen].filter((k) => byKey.get(k)?.state !== "installed");
  const fresh = download.filter((k) => !saved.has(k));
  const remove = books.filter((b) => b.state === "installed" && !chosen.has(b.key));
  const freshBytes = fresh.reduce((s, k) => s + (byKey.get(k)?.size ?? 0), 0);
  const removeBytes = remove.reduce((s, b) => s + (b.size ?? 0), 0);
  const unknownSize = fresh.some((k) => byKey.get(k)?.size == null);
  const changed = chosen.size !== saved.size || [...chosen].some((k) => !saved.has(k));
  const room = data?.freeBytes != null ? data.freeBytes + removeBytes : null;
  const tooBig = room != null && freshBytes > room;

  const apply = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const next = await librarySelect({ keys: [...chosen] });
      qc.setQueryData<LibraryCatalog>(getLibraryCatalogQueryKey(), next);
      void qc.invalidateQueries({ queryKey: getLibrarySyncQueryKey() });
      setDraft(null);
      setAdded([]);
      toast(
        remove.length && download.length ? t("savedBoth") : remove.length ? t("savedRemoved") : t("savedDownloads"),
      );
    } catch (err) {
      setFailure(err instanceof ApiError || err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (error && !data) {
    return (
      <Banner
        tone="crit"
        title={t("cantReadCatalog")}
        action={
          <button type="button" className="btn btn-crit" disabled={isFetching} onClick={() => void refetch()}>
            <Icon name="refresh" />
            {t("retry")}
          </button>
        }
      >
        {error.message}
      </Banner>
    );
  }
  if (!data) return <div className="body-sm fg3">{t("loadingTheCatalog")}</div>;

  // books added by name, not saved yet
  const pending: CatalogBook[] = added
    .filter((k) => !byKey.has(k))
    .map((k) => ({ key: k, title: k, description: t("addedByName"), size: null, language: null, selected: false, state: "available" }));
  const allGroups = pending.length
    ? (() => {
        const other = data.groups.find((g) => g.id === "other");
        const rest = data.groups.filter((g) => g.id !== "other");
        return [...rest, { id: "other", label: other?.label ?? t("otherBooks"), books: [...(other?.books ?? []), ...pending] }];
      })()
    : data.groups;
  // "On this box": what it keeps or is about to change
  const onBox = (b: CatalogBook) => saved.has(b.key) || chosen.has(b.key) || b.state === "installed";
  const groups = allGroups
    .map((g) => ({ ...g, books: filter === "box" ? g.books.filter(onBox) : g.books }))
    .filter((g) => g.books.length);
  const boxCount = books.filter(onBox).length;

  return (
    <>
      <SyncStatus sync={sync} canRetry />

      <StarterSet
        books={data.starter.map((k) => byKey.get(k)).filter((b): b is CatalogBook => !!b)}
        chosen={chosen}
        saved={saved}
        onTick={() => setDraft(new Set([...chosen, ...data.starter]))}
      />

      <div className="lib-pick-bar">
        <div className="chips" role="group" aria-label={t("showBooks")}>
          <button type="button" className="chip" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
            {t("filterAll", { count: books.length })}
          </button>
          <button type="button" className="chip" aria-pressed={filter === "box"} onClick={() => setFilter("box")}>
            {t("filterBox", { count: boxCount })}
          </button>
        </div>
        <p className="help">{t("pickHelp")}</p>
      </div>

      {groups.length === 0 && (
        <div className="empty">
          <Icon name="library" />
          <h3 className="empty-title">{t("noBooksYet")}</h3>
          <p>{t("boxEmpty")}</p>
          <button type="button" className="btn" onClick={() => setFilter("all")}>
            {t("filterAll", { count: books.length })}
          </button>
        </div>
      )}

      {groups.map((g) => {
        const ticked = g.books.filter((b) => chosen.has(b.key));
        const size = ticked.reduce((s, b) => s + (b.size ?? 0), 0);
        return (
          <section key={g.id} className="lib-section" aria-labelledby={`lib-g-${g.id}`}>
            <div className="lib-section-head">
              <h2 className="h2" id={`lib-g-${g.id}`}>
                {g.label}
              </h2>
              {ticked.length > 0 && (
                <span className="label">
                  {t("groupTicked", { count: ticked.length })}
                  {size ? ` · ${bytes(size)}` : ""}
                </span>
              )}
            </div>
            <ul className="list lib-list">
              {g.books.map((b) => (
                <BookRow
                  key={b.key}
                  t={t}
                  book={b}
                  checked={chosen.has(b.key)}
                  wasChecked={saved.has(b.key)}
                  locked={locked(b) && chosen.has(b.key)}
                  sync={b.state === "downloading" ? sync : undefined}
                  onToggle={() => toggle(b.key)}
                />
              ))}
            </ul>
          </section>
        );
      })}

      <div className="lib-foot body-sm fg3">
        <AddByName
          t={t}
          known={(k) => byKey.has(k) || added.includes(k)}
          onAdd={(k) => {
            setAdded((a) => [...a, k]);
            setDraft(new Set([...chosen, k]));
            setFilter("all");
          }}
        />
        {saved.size > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={updates.busy || sync?.state === "running"}
            onClick={() => void updates.start(true)}
            title={t("newerHelp")}
          >
            <Icon name="refresh" />
            {t("checkNewer")}
          </button>
        )}
        {updates.error && <span>{updates.error}</span>}
      </div>

      {(changed || failure) && (
        <div className="card lib-apply" role="region" aria-label={t("applySelection")}>
          <div className="lib-apply-text">
            <span className="body-sm">
              {[
                fresh.length
                  ? `${t("downloadN", { count: fresh.length })} · ${t(unknownSize ? "atLeast" : "about", { size: bytes(freshBytes) })}`
                  : "",
                remove.length ? `${t("deleteN", { count: remove.length })} · ${bytes(removeBytes)}` : "",
              ]
                .filter(Boolean)
                .join(" · ") || t("noDiskChange")}
              {room != null && fresh.length > 0 && (
                <span className="fg3"> · {t("diskUse", { need: bytes(freshBytes), free: bytes(room) })}</span>
              )}
            </span>
            {room != null && fresh.length > 0 && (
              <Progress ratio={room ? Math.min(1, freshBytes / room) : 1} tone={tooBig ? "crit" : undefined} />
            )}
          </div>
          <div className="lib-apply-actions">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setDraft(null)}>
              {t("reset")}
            </button>
            {remove.length ? (
              <HoldButton
                label={t("holdDelete", { count: remove.length })}
                onConfirm={() => void apply()}
                disabled={!changed || busy}
                className="btn-crit"
              />
            ) : (
              <button type="button" className="btn btn-primary" disabled={!changed || busy} onClick={() => void apply()}>
                <Icon name="download" />
                {t("apply")}
              </button>
            )}
          </div>
          {tooBig && (
            <Banner tone="cau" title={t("notEnough")}>
              {t("notEnoughBody", { need: bytes(freshBytes), free: bytes(room) })}
            </Banner>
          )}
          {failure && (
            <Banner tone="crit" title={t("notApplied")}>
              {failure}
            </Banner>
          )}
        </div>
      )}
    </>
  );
}

function BookRow({
  t,
  book,
  checked,
  wasChecked,
  locked,
  sync,
  onToggle,
}: {
  t: LT;
  book: CatalogBook;
  checked: boolean;
  /** ticked in the saved selection */
  wasChecked: boolean;
  /** kept books a user may not untick (only an admin deletes books) */
  locked: boolean;
  /** the running sync, for the book being downloaded */
  sync?: LibrarySync;
  onToggle: () => void;
}) {
  const id = `lib-b-${book.key}`;
  const deleting = book.state === "installed" && !checked;
  const adding = checked && !wasChecked && book.state !== "installed";
  // unticked before it was downloaded: nothing to delete, it just won't come
  const dropping = !checked && wasChecked && book.state !== "installed";
  const badge: { tone: StatusState; label: string } | null = deleting
    ? { tone: "crit", label: t("willDelete") }
    : adding
      ? { tone: "info", label: t("willDownload") }
      : dropping
        ? null
        : STATE[book.state] && book.state !== "available"
          ? { tone: STATE[book.state]!, label: t(`state.${book.state}`) }
          : null;
  const ratio =
    sync?.size && sync.downloadedBytes != null && sync.phase === "downloading" ? Math.min(1, sync.downloadedBytes / sync.size) : null;
  const meta = book.language ? langName(book.language) : "";
  const size = book.size ? `${book.state === "installed" ? "" : "~"}${bytes(book.size)}` : t("sizeUnknown");
  return (
    <li>
      <label
        className={`row lib-pick${deleting ? " is-deleting" : adding ? " is-adding" : ""}`}
        htmlFor={id}
        title={locked ? t("onlyAdminRemoves") : book.key}
      >
        <input id={id} type="checkbox" checked={checked} disabled={locked} onChange={onToggle} />
        <span className="row-main">
          <span className="lib-pick-head">
            <span className="row-title">{book.title}</span>
            {badge && (
              <Badge state={badge.tone} className="badge-sm">
                {badge.label}
              </Badge>
            )}
          </span>
          <span className="lib-pick-desc body-sm fg2">{book.description}</span>
          {ratio !== null && sync?.downloadedBytes != null && sync.size ? (
            <span className="lib-pick-progress">
              <Progress ratio={ratio} />
              <span className="row-meta">{t("aboutOf", { done: bytes(sync.downloadedBytes), total: bytes(sync.size) })}</span>
            </span>
          ) : (
            meta && <span className="row-meta">{meta}</span>
          )}
        </span>
        <span className="row-value">{size}</span>
      </label>
    </li>
  );
}

function AddByName({ t, known, onAdd }: { t: LT; known: (key: string) => boolean; onAdd: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
        <Icon name="plus" />
        {t("byName")}
      </button>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const key = value.trim().replace(/\.zim$/, "").replace(/_\d{4}-\d{2}(-\d{2})?[a-z]?$/, "");
    if (!KEY.test(key)) return setError(t("badKey"));
    if (known(key)) return setError(t("already"));
    setError(null);
    setValue("");
    setOpen(false);
    onAdd(key);
  };
  return (
    <form className="lib-search card lib-add" onSubmit={submit}>
      <div className="lib-search-row">
        <div className="field">
          <label className="label" htmlFor="lib-add">
            {t("byName")}
          </label>
          <input
            className="input"
            id="lib-add"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            placeholder="e.g. wikipedia_de_all_nopic"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <button className="btn btn-ghost" type="button" onClick={() => setOpen(false)}>
          {t("cancel")}
        </button>
        <button className="btn" type="submit" disabled={!value.trim()}>
          <Icon name="plus" />
          {t("add")}
        </button>
      </div>
      <p className="help">{error ?? <Rich text={t("anyFile")} />}</p>
    </form>
  );
}

/** The starter set (first aid, medicines, water), ticked in one go; hidden once the box keeps it. */
function StarterSet({
  books,
  chosen,
  saved,
  onTick,
}: {
  books: CatalogBook[];
  chosen: Set<string>;
  saved: Set<string>;
  onTick: () => void;
}) {
  const t = useT(libraryMessages);
  const missing = books.filter((b) => !chosen.has(b.key));
  if (!books.length || books.every((b) => saved.has(b.key))) return null;
  const size = missing.reduce((s, b) => s + (b.size ?? 0), 0);
  return missing.length ? (
    <Banner
      tone="info"
      title={t("starterSet")}
      action={
        <button type="button" className="btn" onClick={onTick}>
          <Icon name="ok" />
          {missing.length === books.length ? t("tickAll") : t("tickN", { count: missing.length })}
        </button>
      }
    >
      {t("starterSetBody", { titles: books.map((b) => b.title).join(", ") })}
      {missing.length < books.length ? ` ${t("notTicked", { count: missing.length })}` : ""} {t("toDownload", { size: bytes(size) })}
    </Banner>
  ) : (
    <Banner tone="ok" title={t("starterTicked")}>
      {books.map((b) => b.title).join(", ")}.
    </Banner>
  );
}
