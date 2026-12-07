import {
  getChatConversationsQueryKey,
  getChatMessagesQueryKey,
  getChatUnreadQueryKey,
  useChatUnread,
  type ChatMessage,
  type ChatPage,
} from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { useT } from "../../app/i18n";
import { useSocketEvent } from "../../app/realtime";
import { chatMessages } from "./messages";

/** Events arrive live; polling only catches what a lost connection missed. */
const POLL_MS = 60_000;
const PREVIEW = 80;

/** Adds MSG to its conversation's newest page (once), if that page is loaded. */
export function addToCache(qc: QueryClient, msg: ChatMessage) {
  qc.setQueryData<ChatPage>(getChatMessagesQueryKey(msg.conversation), (page) =>
    page && !page.messages.some((m) => m.id === msg.id) ? { ...page, messages: [...page.messages, msg] } : page,
  );
}

function refreshLists(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: getChatConversationsQueryKey() });
  void qc.invalidateQueries({ queryKey: getChatUnreadQueryKey() });
}

/**
 * Keeps chat live for the whole app (mounted once, in the nav): new and
 * deleted messages go into the Query cache, the conversation list and the
 * unread count reload, and a message from someone else shows a toast while
 * the Chat screen isn't open. Returns the unread count, for the nav.
 */
export function useChatLive(): number {
  const t = useT(chatMessages);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const onChat = useRouterState({
    select: (s) => s.location.pathname.startsWith("/chat"),
  });
  const unread = useChatUnread({ query: { refetchInterval: POLL_MS } }).data?.total ?? 0;

  useSocketEvent("/chat", "message", ({ message }) => {
    addToCache(qc, message);
    refreshLists(qc);
    if (message.mine || onChat) return;
    const text = message.text.length > PREVIEW ? `${message.text.slice(0, PREVIEW)}…` : message.text;
    const room = message.conversation === "everyone";
    toast(t(room ? "newFromRoom" : "newFrom", { name: message.from.name, text }), {
      action: t("open"),
      onAction: () =>
        void navigate({
          to: "/chat",
          search: { with: message.conversation },
        }),
    });
  });
  useSocketEvent("/chat", "deleted", ({ conversation, id }) => {
    qc.setQueryData<ChatPage>(getChatMessagesQueryKey(conversation), (page) => page && { ...page, messages: page.messages.filter((m) => m.id !== id) });
    refreshLists(qc);
  });
  const { connected } = useSocketEvent("/chat", "read", () => refreshLists(qc));
  // after a reconnect: whatever was missed meanwhile
  useEffect(() => {
    if (connected) {
      refreshLists(qc);
      void qc.invalidateQueries({
        predicate: (q) => String(q.queryKey[0]).startsWith("/api/chat/conversations/"),
      });
    }
  }, [connected, qc]);

  return unread;
}

/**
 * Chat kept live, as a component: the nav mounts it only while Chat is on
 * (an admin may turn it off; its namespace then refuses the connection).
 * Reports the unread count.
 */
export function ChatLive({ onUnread }: { onUnread: (count: number) => void }): null {
  const unread = useChatLive();
  useEffect(() => onUnread(unread), [unread, onUnread]);
  useEffect(() => () => onUnread(0), [onUnread]);
  return null;
}
