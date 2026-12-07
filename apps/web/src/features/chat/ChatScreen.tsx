import {
  chatMessages as fetchMessages,
  chatRead,
  chatRemove,
  chatSend,
  useChatConversations,
  useChatMessages,
  useChatPeople,
  type ChatConversation,
  type ChatMessage,
} from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Dialog, useConfirm } from "../../app/Dialog";
import { formatDate, useT, type T } from "../../app/i18n";
import { useSocketEvent } from "../../app/realtime";
import { Screen } from "../../app/Screen";
import { Banner, Icon, Illustration } from "../../ui/outpost";
import { ModuleGate } from "../modules/ModuleGate";
import { addToCache } from "./live";
import { chatMessages } from "./messages";
import "./chat.css";

type CT = T<(typeof chatMessages)["en"]>;

const EVERYONE = "everyone";
/** core's limit (MAX_TEXT): the counter shows from 80 % */
const MAX_TEXT = 1000;
/** this close to the bottom still counts as "at the newest" (px) */
const STICK = 120;

const DAY = 86_400_000;
const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

function dayLabel(t: CT, seconds: number): string {
  const d = dayStart(seconds * 1000);
  const today = dayStart(Date.now());
  if (d === today) return t("today");
  if (d === today - DAY) return t("yesterday");
  return formatDate(d, { weekday: "short", day: "numeric", month: "short" });
}

const clock = (seconds: number) => formatDate(seconds * 1000, { hour: "2-digit", minute: "2-digit" });

/** a message's time in the list: the clock today, else the day */
function when(seconds: number): string {
  return dayStart(seconds * 1000) === dayStart(Date.now()) ? clock(seconds) : formatDate(seconds * 1000, { day: "numeric", month: "short" });
}

/** Chat: the room everyone on this outpost shares, and private conversations of two accounts. */
export function ChatScreen({ with: open }: { with?: string }) {
  const t = useT(chatMessages);
  const conversations = useChatConversations();
  const unread = (conversations.data ?? []).reduce((n, c) => n + c.unread, 0);
  return (
    <Screen module="chat" title={t("title")} context={unread > 0 ? t("unread", { count: unread }) : undefined}>
      <ModuleGate id="chat">
        <Chat open={open} />
      </ModuleGate>
    </Screen>
  );
}

function Chat({ open }: { open?: string }) {
  const t = useT(chatMessages);
  const conversations = useChatConversations();
  const people = useChatPeople();
  const [picking, setPicking] = useState(false);
  const navigate = useNavigate();
  // on a wide screen the room is open when nothing else is
  const active = open ?? EVERYONE;
  const list = conversations.data ?? [];
  const conv = list.find((c) => c.id === active);
  const person = people.data?.find((p) => p.id === active);

  return (
    <div className={`chat${open ? " has-open" : ""}`}>
      <section className="chat-side" aria-label={t("conversations")}>
        <button type="button" className="btn btn-primary" onClick={() => setPicking(true)}>
          <Icon name="plus" />
          {t("newMessage")}
        </button>
        {conversations.error && (
          <Banner tone="crit" title={t("loadFailed")}>
            {conversations.error.message}
          </Banner>
        )}
        <ul className="list chat-list">
          {list.map((c) => (
            <li key={c.id}>
              <ConversationRow conv={c} current={c.id === active} />
            </li>
          ))}
        </ul>
      </section>

      <section className="chat-main" aria-label={conv?.name ?? person?.name ?? t("everyone")}>
        <Thread key={active} id={active} conv={conv} name={active === EVERYONE ? t("everyone") : (conv?.name ?? person?.name ?? "")} />
      </section>

      {picking && (
        <Dialog title={t("writeTo")} onClose={() => setPicking(false)}>
          {people.data?.length === 0 && <p className="help">{t("noPeople")}</p>}
          <ul className="list">
            {(people.data ?? []).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="row"
                  onClick={() => {
                    setPicking(false);
                    void navigate({ to: "/chat", search: { with: p.id } });
                  }}
                >
                  <span className="monogram" aria-hidden="true">
                    {p.name.slice(0, 2)}
                  </span>
                  <span className="row-main">
                    <span className="row-title">{p.name}</span>
                  </span>
                  <Icon name="chevron" />
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </div>
  );
}

function ConversationRow({ conv: c, current }: { conv: ChatConversation; current: boolean }) {
  const t = useT(chatMessages);
  const room = c.kind === "room";
  const name = room ? t("everyone") : (c.name ?? "");
  const preview = c.last ? `${c.last.mine ? `${t("you")}: ` : room ? `${c.last.from.name}: ` : ""}${c.last.text}` : t("noMessages");
  return (
    <Link
      to="/chat"
      search={{ with: c.id }}
      className={`row has-mono${c.unread ? " is-unread" : ""}`}
      // the room counts as open on a wide screen while no conversation is chosen; the router
      // itself marks the link of the open one aria-current="page" (see chat.css)
      aria-current={current ? "true" : undefined}
    >
      <span className="monogram" aria-hidden="true">
        {room ? <Icon name="users" /> : name.slice(0, 2)}
      </span>
      <span className="row-main">
        <span className="row-title">{name}</span>
        <span className="chat-preview">{preview}</span>
      </span>
      <span className="chat-row-end">
        {c.last && <span className="row-value">{when(c.last.createdAt)}</span>}
        {c.unread > 0 && (
          <span className="chat-unread" aria-label={t("unread", { count: c.unread })}>
            {c.unread}
          </span>
        )}
      </span>
    </Link>
  );
}

function Thread({ id, conv, name }: { id: string; conv?: ChatConversation; name: string }) {
  const t = useT(chatMessages);
  const qc = useQueryClient();
  const page = useChatMessages(id);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [olderMore, setOlderMore] = useState<boolean | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const keepFrom = useRef<number | null>(null);
  const room = id === EVERYONE;
  const gone = conv?.gone ?? false;

  const messages = [...older, ...(page.data?.messages ?? [])];
  const more = olderMore ?? page.data?.more ?? false;
  const newest = messages.at(-1);

  // a message deleted live may be one of the older ones
  useSocketEvent("/chat", "deleted", (e) => {
    if (e.conversation === id) setOlder((list) => list.filter((m) => m.id !== e.id));
  });

  const loadOlder = useMutation({
    mutationFn: () => fetchMessages(id, { before: messages[0]?.id }),
    onSuccess: (p) => {
      keepFrom.current = scroller.current ? scroller.current.scrollHeight - scroller.current.scrollTop : null;
      setOlder((list) => [...p.messages, ...list]);
      setOlderMore(p.more);
    },
  });

  // the newest in view: at the start, after one's own message, and for new ones while at the bottom;
  // older ones loaded above keep what was in view where it was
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
      if (document.visibilityState === "visible") void chatRead(id, { upTo: newest.id }).catch(() => undefined);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [id, newest?.id, unread]);

  return (
    <>
      <div className="chat-head">
        <Link to="/chat" className="btn btn-ghost chat-back">
          <Icon name="back" />
          {t("back")}
        </Link>
        <h2 className="h2">{name}</h2>
        <p className="help">{room ? t("everyoneHint") : t("privateNote", { name })}</p>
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
            <p>{room ? t("emptyRoom") : t("emptyDirect", { name })}</p>
          </div>
        )}
        <ol className="chat-messages">
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dayStart(prev.createdAt * 1000) !== dayStart(m.createdAt * 1000);
            // a run of one author within 5 minutes reads as one block
            const sameRun = !newDay && prev.from.id === m.from.id && m.createdAt - prev.createdAt < 300;
            return (
              <li key={m.id} className="chat-item">
                {newDay && <p className="chat-day label">{dayLabel(t, m.createdAt)}</p>}
                <Bubble id={id} message={m} showAuthor={!sameRun} />
              </li>
            );
          })}
        </ol>
      </div>

      {gone ? (
        <Banner tone="info" title={t("gone")} />
      ) : (
        <Composer
          id={id}
          name={name}
          onSent={(m) => {
            addToCache(qc, m);
            atBottom.current = true;
          }}
        />
      )}
    </>
  );
}

function Bubble({ id, message: m, showAuthor }: { id: string; message: ChatMessage; showAuthor: boolean }) {
  const t = useT(chatMessages);
  const [confirmEl, confirm] = useConfirm();
  const remove = useMutation({
    mutationFn: () => chatRemove(id, m.id),
    onSuccess: () => toast(t("deleted")),
    meta: { toastError: true },
  });
  return (
    <div className={`chat-msg${m.mine ? " is-mine" : ""}`}>
      {showAuthor && (
        <p className="chat-meta">
          <span className="chat-author">{m.mine ? t("you") : m.from.name}</span>
          <time dateTime={new Date(m.createdAt * 1000).toISOString()}>{clock(m.createdAt)}</time>
        </p>
      )}
      <div className="chat-bubble">
        <p className="chat-text">{m.text}</p>
        {m.canDelete && (
          <button
            type="button"
            className="btn btn-icon btn-ghost chat-delete"
            aria-label={t("delete")}
            title={t("delete")}
            disabled={remove.isPending}
            onClick={async () => {
              if (await confirm({ message: t("deleteQuestion") })) remove.mutate();
            }}
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
      {confirmEl}
    </div>
  );
}

function Composer({ id, name, onSent }: { id: string; name: string; onSent: (m: ChatMessage) => void }) {
  const t = useT(chatMessages);
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const send = useMutation({
    mutationFn: (body: string) => chatSend(id, { text: body }),
    onSuccess: (m) => {
      setText("");
      onSent(m);
      input.current?.focus();
    },
  });
  const trimmed = text.trim();
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (trimmed && trimmed.length <= MAX_TEXT && !send.isPending) send.mutate(trimmed);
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
          {id === EVERYONE ? t("placeholder") : `${t("writeTo")} ${name}`}
        </label>
        <textarea
          ref={input}
          id={inputId}
          className="textarea"
          rows={2}
          maxLength={MAX_TEXT}
          placeholder={t("placeholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
        />
        <button type="submit" className="btn btn-primary" disabled={!trimmed || send.isPending} aria-label={t("send")} title={t("send")}>
          <Icon name="send" />
        </button>
      </div>
      {text.length > MAX_TEXT * 0.8 && <p className="help chat-count">{t("tooLong", { count: text.length, max: MAX_TEXT })}</p>}
    </form>
  );
}
