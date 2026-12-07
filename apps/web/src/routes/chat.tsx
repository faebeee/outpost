import { createFileRoute } from "@tanstack/react-router";
import { ChatScreen } from "../features/chat/ChatScreen";

type Search = { with?: string };

/** Chat: the room everyone on this outpost shares, and private conversations. */
export const Route = createFileRoute("/chat")({
  // ?with=<conversation>: "everyone" or the other account's id
  validateSearch: (search: Record<string, unknown>): Search => {
    const w = search.with;
    return typeof w === "string" && /^(everyone|[0-9a-f-]{8,64})$/.test(w) ? { with: w } : {};
  },
  component: ChatRoute,
});

function ChatRoute() {
  const { with: open } = Route.useSearch();
  return <ChatScreen with={open} />;
}
