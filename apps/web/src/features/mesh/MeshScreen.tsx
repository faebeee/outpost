import {
  getMeshConversationsQueryKey,
  getMeshMessagesQueryKey,
  getMeshNodesQueryKey,
  getMeshStatusQueryKey,
  meshCheck,
  meshMessages as fetchMessages,
  meshRead,
  meshSend,
  useMeshConversations,
  useMeshMessages,
  useMeshNodes,
  useMeshStatus,
  type MeshConversation,
  type MeshMessage,
  type MeshNode,
  type MeshPage,
  type MeshStatus,
} from "@outpost/api-client";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Dialog } from "../../app/Dialog";
import { formatDate, formatNumber, useT, type T } from "../../app/i18n";
import { useSocketEvent } from "../../app/realtime";
import { Rich } from "../../app/Rich";
import { Screen } from "../../app/Screen";
import { Badge, Banner, Icon, Illustration } from "../../ui/outpost";
import { ModuleGate } from "../modules/ModuleGate";
import { meshMessages } from "./messages";
import { RadioStatsDialog } from "./RadioStats";
import "../chat/chat.css";
import "./mesh.css";

type MT = T<(typeof meshMessages)["en"]>;

/** this close to the bottom still counts as "at the newest" (px) */
const STICK = 120;
/** core's limit on what a person types (MAX_SEND_CHARS); the radio's is in bytes */
const MAX_CHARS = 500;
const DAY = 86_400_000;
const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
const clock = (seconds: number) => formatDate(seconds * 1000, { hour: "2-digit", minute: "2-digit" });
const bytes = (s: string) => new TextEncoder().encode(s).length;

function dayLabel(t: MT, seconds: number): string {
  const d = dayStart(seconds * 1000);
  const today = dayStart(Date.now());
  if (d === today) return t("today");
  if (d === today - DAY) return t("yesterday");
  return formatDate(d, { weekday: "short", day: "numeric", month: "short" });
}

function when(seconds: number): string {
  return dayStart(seconds * 1000) === dayStart(Date.now()) ? clock(seconds) : formatDate(seconds * 1000, { day: "numeric", month: "short" });
}

/** A conversation's name: a channel's own, or a default by its index; a node's name. */
function convName(t: MT, c: Pick<MeshConversation, "id" | "kind" | "name">): string {
  if (c.kind === "direct") return c.name;
  if (c.name) return c.name;
  const n = Number(c.id.slice(3));
  return n === 0 ? t("primary") : t("channelN", { n });
}

/** Puts MSG into its conversation's newest page: replaced when it is there (a new state), else added. */
function putInCache(qc: QueryClient, msg: MeshMessage) {
  qc.setQueryData<MeshPage>(getMeshMessagesQueryKey(msg.conversation), (page) => {
    if (!page) return page;
    const i = page.messages.findIndex((m) => m.id === msg.id);
    if (i >= 0) return { ...page, messages: page.messages.map((m, j) => (j === i ? msg : m)) };
    return { ...page, messages: [...page.messages, msg] };
  });
}

/** Mesh: the channels and direct messages of the LoRa radio plugged into the Pi. */
export function MeshScreen({ conversation }: { conversation?: string }) {
  const t = useT(meshMessages);
  const status = useMeshStatus();
  const s = status.data;
  const context =
    s?.state === "connected" && s.radio ? (
      <span>{t("connected", { radio: s.radio.name, firmware: s.radio.firmware === "meshcore" ? "MeshCore" : "Meshtastic" })}</span>
    ) : s && s.state !== "off" ? (
      <span>{t("disconnected")}</span>
    ) : undefined;
  return (
    <Screen module="mesh" title={t("title")} context={context}>
      <ModuleGate id="mesh">
        <Mesh open={conversation} status={s} />
      </ModuleGate>
    </Screen>
  );
}

function RadioBanner({ status }: { status?: MeshStatus }) {
  const t = useT(meshMessages);
  const qc = useQueryClient();
  // look for the radio now rather than at core's next retry (every 10 s, longer after an error)
  const check = useMutation({
    mutationFn: () => meshCheck(),
    onSuccess: (next) => qc.setQueryData(getMeshStatusQueryKey(), next),
  });
  if (!status || status.state === "connected" || status.state === "off") return null;
  if (status.state === "connecting") return <Banner tone="info" title={t("connecting")} />;
  const action = (
    <button type="button" className="btn" disabled={check.isPending} onClick={() => check.mutate()}>
      {check.isPending ? t("checking") : t("checkAgain")}
    </button>
  );
  return (
    <>
      {status.state === "error" ? (
        <Banner tone="crit" title={t("radioError")} action={action}>
          {status.error}
        </Banner>
      ) : (
        <Banner tone="cau" title={t("noRadio")} action={action}>
          {t("noRadioText")}
        </Banner>
      )}
      {check.isError && (
        <Banner tone="crit" title={t("checkFailed")}>
          {check.error instanceof Error ? check.error.message : null}
        </Banner>
      )}
    </>
  );
}

function Mesh({ open, status }: { open?: string; status?: MeshStatus }) {
  const t = useT(meshMessages);
  const qc = useQueryClient();
  const conversations = useMeshConversations();
  const [showNodes, setShowNodes] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const list = conversations.data ?? [];
  const active = open ?? list[0]?.id;
  const conv = list.find((c) => c.id === active);

  useSocketEvent("/mesh", "message", ({ message }) => {
    putInCache(qc, message);
    void qc.invalidateQueries({ queryKey: getMeshConversationsQueryKey() });
  });
  useSocketEvent("/mesh", "status", ({ status: next }) => {
    qc.setQueryData(getMeshStatusQueryKey(), next);
    void qc.invalidateQueries({ queryKey: getMeshConversationsQueryKey() });
  });
  const { connected } = useSocketEvent("/mesh", "node", () => void qc.invalidateQueries({ queryKey: getMeshNodesQueryKey() }));
  // after a reconnect: whatever was missed meanwhile
  useEffect(() => {
    if (connected) void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/mesh/") });
  }, [connected, qc]);

  const channels = list.filter((c) => c.kind === "channel");
  const direct = list.filter((c) => c.kind === "direct");

  return (
    <>
      <RadioBanner status={status} />
      <div className={`chat${open ? " has-open" : ""}`}>
        <section className="chat-side" aria-label={t("conversations")}>
          <div className="mesh-side-actions">
            <button type="button" className="btn" onClick={() => setShowNodes(true)}>
              <Icon name="antenna" />
              {t("nodes")}
            </button>
            <button type="button" className="btn" onClick={() => setShowStats(true)}>
              <Icon name="pulse" />
              {t("radioButton")}
            </button>
          </div>
          {conversations.error && (
            <Banner tone="crit" title={t("loadFailed")}>
              {conversations.error.message}
            </Banner>
          )}
          {channels.length > 0 && <p className="label mesh-group">{t("channels")}</p>}
          <ul className="list chat-list">
            {channels.map((c) => (
              <li key={c.id}>
                <ConversationRow conv={c} current={c.id === active} />
              </li>
            ))}
          </ul>
          {direct.length > 0 && <p className="label mesh-group">{t("direct")}</p>}
          <ul className="list chat-list">
            {direct.map((c) => (
              <li key={c.id}>
                <ConversationRow conv={c} current={c.id === active} />
              </li>
            ))}
          </ul>
        </section>

        <section className="chat-main" aria-label={conv ? convName(t, conv) : t("conversations")}>
          {active && <Thread key={active} id={active} conv={conv} status={status} />}
        </section>
      </div>
      {showNodes && <NodesDialog onClose={() => setShowNodes(false)} />}
      {showStats && <RadioStatsDialog onClose={() => setShowStats(false)} />}
    </>
  );
}

function ConversationRow({ conv: c, current }: { conv: MeshConversation; current: boolean }) {
  const t = useT(meshMessages);
  const name = convName(t, c);
  const preview = c.last ? `${c.last.mine ? t("you") : c.last.fromName}: ${c.last.text}` : t("noMessages");
  return (
    <Link
      to="/mesh"
      search={{ c: c.id }}
      className={`row has-mono${c.unread ? " is-unread" : ""}`}
      aria-current={current ? "true" : undefined}
    >
      <span className="monogram" aria-hidden="true">
        {c.kind === "channel" ? <Icon name="antenna" /> : name.slice(0, 2)}
      </span>
      <span className="row-main">
        <span className="row-title">{name}</span>
        <span className="chat-preview">{preview}</span>
      </span>
      <span className="chat-row-end">
        {c.last && <span className="row-value">{when(c.last.at)}</span>}
        {c.unread > 0 && (
          <span className="chat-unread" aria-label={t("unread", { count: c.unread })}>
            {c.unread}
          </span>
        )}
      </span>
    </Link>
  );
}

function Thread({ id, conv, status }: { id: string; conv?: MeshConversation; status?: MeshStatus }) {
  const t = useT(meshMessages);
  const qc = useQueryClient();
  const page = useMeshMessages(id);
  const [older, setOlder] = useState<MeshMessage[]>([]);
  const [olderMore, setOlderMore] = useState<boolean | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const keepFrom = useRef<number | null>(null);
  const channel = id.startsWith("ch:");
  const name = conv ? convName(t, conv) : id.slice(5);

  const messages = [...older, ...(page.data?.messages ?? [])];
  const more = olderMore ?? page.data?.more ?? false;
  const newest = messages.at(-1);

  const loadOlder = useMutation({
    mutationFn: () => fetchMessages(id, { before: messages[0]?.id }),
    onSuccess: (p) => {
      keepFrom.current = scroller.current ? scroller.current.scrollHeight - scroller.current.scrollTop : null;
      setOlder((list) => [...p.messages, ...list]);
      setOlderMore(p.more);
    },
  });

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (keepFrom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFrom.current;
      keepFrom.current = null;
    } else if (atBottom.current || newest?.mine) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, newest?.id, newest?.mine]);

  // seen = read, while this tab is in front
  const unread = conv?.unread ?? 0;
  useEffect(() => {
    if (!newest || unread === 0) return;
    const mark = () => {
      if (document.visibilityState === "visible")
        void meshRead({ conversation: id, upTo: newest.id })
          .then(() => qc.invalidateQueries({ queryKey: getMeshConversationsQueryKey() }))
          .catch(() => undefined);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [id, newest?.id, unread, qc]);

  const limit = status?.state === "connected" ? (channel ? status.limits.channel : status.limits.direct) : 0;

  return (
    <>
      <div className="chat-head">
        <Link to="/mesh" className="btn btn-ghost chat-back">
          <Icon name="back" />
          {t("back")}
        </Link>
        <h2 className="h2">{name}</h2>
        <p className="help">{channel ? t("channelHint") : t("directHint", { name })}</p>
        {status?.radio && (
          <p className="help">
            <Rich text={t("sentAs", { radio: status.radio.name })} />
          </p>
        )}
      </div>

      <div
        ref={scroller}
        className="chat-scroll"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK;
        }}
      >
        {page.error && (
          <Banner tone="crit" title={t("loadFailed")}>
            {page.error.message}
          </Banner>
        )}
        {more && (
          <button type="button" className="btn btn-ghost chat-older" disabled={loadOlder.isPending} onClick={() => loadOlder.mutate()}>
            {t("loadOlder")}
          </button>
        )}
        {page.isSuccess && messages.length === 0 && (
          <div className="empty">
            <Illustration name="generic" />
            <p className="empty-title">{t("noMessages")}</p>
            <p>{channel ? t("emptyChannel") : t("emptyDirect", { name })}</p>
          </div>
        )}
        <ol className="chat-messages">
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dayStart(prev.at * 1000) !== dayStart(m.at * 1000);
            const sameRun = !newDay && prev.mine === m.mine && prev.fromName === m.fromName && m.at - prev.at < 300;
            return (
              <li key={m.id} className="chat-item">
                {newDay && <p className="chat-day label">{dayLabel(t, m.at)}</p>}
                <Bubble message={m} showAuthor={!sameRun} />
              </li>
            );
          })}
        </ol>
      </div>

      <Composer
        id={id}
        name={name}
        limit={limit}
        disabled={status?.state !== "connected"}
        onSent={(m) => {
          putInCache(qc, m);
          atBottom.current = true;
          void qc.invalidateQueries({ queryKey: getMeshConversationsQueryKey() });
        }}
      />
    </>
  );
}

function StateBadge({ message: m }: { message: MeshMessage }) {
  const t = useT(meshMessages);
  if (!m.state) return null;
  const map = {
    queued: ["info", t("stateQueued")],
    sent: ["info", t("stateSent")],
    delivered: ["ok", t("stateDelivered")],
    failed: ["crit", t("stateFailed")],
  } as const;
  const [tone, label] = map[m.state];
  return (
    <span title={m.error ?? undefined}>
      <Badge state={tone} className="badge-sm">
        {label}
      </Badge>
    </span>
  );
}

function Bubble({ message: m, showAuthor }: { message: MeshMessage; showAuthor: boolean }) {
  const t = useT(meshMessages);
  const facts = [
    m.hops !== null ? (m.hops === 0 ? t("direct0") : t("hops", { count: m.hops })) : null,
    m.snr !== null ? t("snr", { value: formatNumber(m.snr, undefined, { maximumFractionDigits: 1 }) }) : null,
  ].filter(Boolean);
  return (
    <div className={`chat-msg${m.mine ? " is-mine" : ""}`}>
      {showAuthor && (
        <p className="chat-meta">
          <span className="chat-author">{m.mine ? t("you") : m.fromName}</span>
          <time dateTime={new Date(m.at * 1000).toISOString()}>{clock(m.at)}</time>
        </p>
      )}
      <div className="chat-bubble">
        <p className="chat-text">{m.text}</p>
      </div>
      {(m.state || facts.length > 0 || m.sentBy) && (
        <p className="mesh-facts">
          <StateBadge message={m} />
          {facts.length > 0 && <span>{facts.join(" · ")}</span>}
          {m.sentBy && <span>{t("sentBy", { name: m.sentBy })}</span>}
          {m.state === "failed" && m.error && <span className="mesh-error">{m.error}</span>}
        </p>
      )}
    </div>
  );
}

function Composer({ id, name, limit, disabled, onSent }: { id: string; name: string; limit: number; disabled: boolean; onSent: (m: MeshMessage) => void }) {
  const t = useT(meshMessages);
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const send = useMutation({
    mutationFn: (body: string) => meshSend({ conversation: id, text: body }),
    onSuccess: (m) => {
      setText("");
      onSent(m);
      input.current?.focus();
    },
  });
  const trimmed = text.trim();
  const used = bytes(trimmed);
  const over = limit > 0 && used > limit;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (trimmed && !over && !disabled && !send.isPending) send.mutate(trimmed);
  };
  // Enter sends, Shift+Enter is a new line (not while an input method composes)
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  };
  return (
    <form className="chat-compose" onSubmit={submit}>
      {send.error && (
        <Banner tone="crit" title={t("sendFailed")}>
          {send.error.message}
        </Banner>
      )}
      <div className="chat-compose-row">
        <label className="sr-only" htmlFor={inputId}>
          {`${t("placeholder")}: ${name}`}
        </label>
        <textarea
          ref={input}
          id={inputId}
          className="textarea"
          rows={2}
          maxLength={MAX_CHARS}
          placeholder={t("placeholder")}
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
        />
        <button type="submit" className="btn btn-primary" disabled={!trimmed || over || disabled || send.isPending} aria-label={t("send")} title={t("send")}>
          <Icon name="send" />
        </button>
      </div>
      {limit > 0 && trimmed && (
        <p className={`help chat-count${over ? " mesh-over" : ""}`} aria-live="polite">
          {over ? t("tooLong", { count: used - limit, max: limit }) : t("bytesLeft", { count: limit - used })}
        </p>
      )}
    </form>
  );
}

function NodesDialog({ onClose }: { onClose: () => void }) {
  const t = useT(meshMessages);
  const nodes = useMeshNodes();
  const navigate = useNavigate();
  const list = nodes.data ?? [];
  return (
    <Dialog
      title={t("nodesHeard", { count: list.length })}
      onClose={onClose}
      actions={
        <button type="button" className="btn" onClick={onClose}>
          {t("closeNodes")}
        </button>
      }
    >
      {nodes.error && (
        <Banner tone="crit" title={t("loadFailed")}>
          {nodes.error.message}
        </Banner>
      )}
      {nodes.isSuccess && list.length === 0 && <p className="help">{t("noNodes")}</p>}
      <ul className="list">
        {list.map((n) => (
          <li key={n.id}>
            <NodeRow
              node={n}
              onWrite={() => {
                onClose();
                void navigate({ to: "/mesh", search: { c: `node:${n.id}` } });
              }}
            />
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function NodeRow({ node: n, onWrite }: { node: MeshNode; onWrite: () => void }) {
  const t = useT(meshMessages);
  return (
    <div className="row has-mono mesh-node">
      <span className="monogram" aria-hidden="true">
        {(n.shortName ?? n.name).slice(0, 2)}
      </span>
      <span className="row-main">
        <span className="row-title">{n.name}</span>
        <dl className="kv mesh-node-kv">
          <dt>{t("id")}</dt>
          <dd>{n.id}</dd>
          <dt>{t("lastHeard")}</dt>
          <dd>{n.lastHeard ? `${when(n.lastHeard)} ${clock(n.lastHeard)}` : t("never")}</dd>
          {(n.hops !== null || n.snr !== null) && (
            <>
              <dt>{t("route")}</dt>
              <dd>
                {[
                  n.hops !== null ? (n.hops === 0 ? t("direct0") : t("hops", { count: n.hops })) : null,
                  n.snr !== null ? t("snr", { value: formatNumber(n.snr, undefined, { maximumFractionDigits: 1 }) }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </dd>
            </>
          )}
          {n.battery !== null && (
            <>
              <dt>{t("battery")}</dt>
              <dd>{formatNumber(n.battery / 100, undefined, { style: "percent" })}</dd>
            </>
          )}
          {n.kind && (
            <>
              <dt>{t("kind")}</dt>
              <dd>{n.kind}</dd>
            </>
          )}
          {n.latitude !== null && n.longitude !== null && (
            <>
              <dt>{t("position")}</dt>
              <dd>
                {formatNumber(n.latitude, undefined, { maximumFractionDigits: 5 })}, {formatNumber(n.longitude, undefined, { maximumFractionDigits: 5 })}
              </dd>
            </>
          )}
        </dl>
      </span>
      <button type="button" className="btn btn-sm" onClick={onWrite}>
        {t("write")}
      </button>
    </div>
  );
}
