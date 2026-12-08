import {
  chatRead,
  chatSend,
  type ChatConversation,
  type ChatMessageEvent,
  useChatConversations,
  useChatMessages,
  useChatPeople,
} from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Box, Text, useInput } from "ink";
import { useEffect, useState } from "react";
import { refresh, useSocketEvent } from "../live";
import { clock, errorText, fit } from "../ui/format";
import { useFrame, useTyping } from "../ui/frame";
import { List, step } from "../ui/List";
import { TextInput } from "../ui/TextInput";

type Entry = { id: string; name: string; unread: number; last: string; gone: boolean };

/** Chat: Everyone and private conversations; Enter opens one, then type and Enter sends. */
export function ChatScreen() {
  const { rows, columns, username } = useFrame();
  const qc = useQueryClient();
  const conversations = useChatConversations();
  const people = useChatPeople();
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<Entry | null>(null);

  // a new message anywhere: the list's counts and the open conversation
  useSocketEvent("/chat", "message", (e: ChatMessageEvent) => {
    refresh(qc, "/api/chat/conversations");
    refresh(qc, `/api/chat/conversations/${e.message.conversation}/messages`);
  });
  useSocketEvent("/chat", "deleted", () => refresh(qc, "/api/chat"));
  useSocketEvent("/chat", "read", () => refresh(qc, "/api/chat/conversations"));

  // conversations first (Everyone on top), then the accounts not written to yet
  const label = (c: ChatConversation) => (c.kind === "room" ? "Everyone" : (c.name ?? "?"));
  const known = new Set((conversations.data ?? []).map((c) => c.id));
  const entries: Entry[] = [
    ...(conversations.data ?? []).map((c) => ({ id: c.id, name: label(c), unread: c.unread, last: c.last?.text ?? "", gone: c.gone })),
    ...(people.data ?? [])
      .filter((p) => !known.has(p.id) && p.name !== username)
      .map((p) => ({ id: p.id, name: p.name, unread: 0, last: "", gone: false })),
  ];

  useInput(
    (input, key) => {
      const next = step(key, input, at, entries.length);
      if (next !== null) return setAt(next);
      if (key.return && entries[at]) setOpen(entries[at]!);
    },
    { isActive: !open },
  );

  if (conversations.error) return <Text color="red">Can't read the chat: {errorText(conversations.error)}</Text>;
  if (!conversations.data) return <Text dimColor>Loading…</Text>;
  if (open) return <Conversation entry={open} rows={rows} columns={columns} onClose={() => setOpen(null)} />;

  return (
    <Box flexDirection="column">
      <List
        items={entries}
        selected={at}
        height={rows - 3}
        render={(e) => (
          <Text wrap="truncate-end">
            <Text bold={e.unread > 0}>{fit(e.name, 20)}</Text>
            <Text color="cyan">{fit(e.unread ? `${e.unread} new` : "", 8)}</Text>
            <Text dimColor>{fit(e.last.replace(/\s+/g, " "), Math.max(10, columns - 34))}</Text>
          </Text>
        )}
      />
      <Box marginTop={1}>
        <Text dimColor>↑↓ select · Enter open</Text>
      </Box>
    </Box>
  );
}

function Conversation({ entry, rows, columns, onClose }: { entry: Entry; rows: number; columns: number; onClose: () => void }) {
  useTyping(true);
  const qc = useQueryClient();
  const { data, error } = useChatMessages(entry.id);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // without the input (a deleted account) Escape still goes back
  useInput((_input, key) => void (key.escape && onClose()), { isActive: entry.gone });

  // oldest first; the page holds the newest messages
  const messages = [...(data?.messages ?? [])].sort((a, b) => a.id - b.id);
  const newest = messages.at(-1)?.id ?? 0;

  // read up to the newest message shown
  useEffect(() => {
    if (!newest) return;
    chatRead(entry.id, { upTo: newest })
      .then(() => refresh(qc, "/api/chat/conversations"))
      .catch(() => undefined);
  }, [entry.id, newest, qc]);

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setFailed(null);
    try {
      await chatSend(entry.id, { text: t });
      setText("");
      refresh(qc, `/api/chat/conversations/${entry.id}/messages`);
    } catch (err) {
      setFailed(errorText(err));
    } finally {
      setSending(false);
    }
  };

  // each message one line or more; keep the newest in view
  const height = Math.max(3, rows - 5);
  const width = Math.max(20, columns - 22);
  const lines = messages.flatMap((m) => {
    const chunks = m.text.split("\n").flatMap((l) => l.match(new RegExp(`.{1,${width}}`, "g")) ?? [""]);
    return chunks.map((c, i) => ({ key: `${m.id}-${i}`, head: i === 0, m, text: c }));
  });
  const shown = lines.slice(-height);

  return (
    <Box flexDirection="column">
      <Text bold>
        {entry.name}
        {entry.gone ? <Text dimColor> · account deleted</Text> : null}
      </Text>
      <Box flexDirection="column" height={height}>
        {error ? (
          <Text color="red">{errorText(error)}</Text>
        ) : !data ? (
          <Text dimColor>Loading…</Text>
        ) : !messages.length ? (
          <Text dimColor>No messages yet. Write the first one.</Text>
        ) : (
          shown.map((l) => (
            <Text key={l.key} wrap="truncate-end">
              <Text dimColor>{l.head ? fit(clock(l.m.createdAt), 6) : "      "}</Text>
              <Text color={l.m.mine ? "cyan" : "yellow"}>{l.head ? fit(l.m.from.name, 14) : " ".repeat(14)}</Text>
              {l.text}
            </Text>
          ))
        )}
      </Box>
      {entry.gone ? (
        <Text dimColor>This account was deleted: the conversation can be read, not continued. Esc back.</Text>
      ) : (
        <Box borderStyle="round" borderColor={failed ? "red" : "cyan"} paddingX={1}>
          <Text color="cyan">› </Text>
          <TextInput value={text} onChange={setText} onSubmit={() => void send()} onCancel={onClose} max={1000} placeholder="Message" />
        </Box>
      )}
      <Text dimColor wrap="truncate-end">
        {failed ? <Text color="red">Not sent: {failed}</Text> : sending ? "Sending…" : "Enter send · Esc back to the list"}
      </Text>
    </Box>
  );
}
