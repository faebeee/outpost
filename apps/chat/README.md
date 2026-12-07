# chat

Messages between the accounts of this outpost: **Everyone**, the room every
account shares, and private conversations of two accounts. Open
`http://<pi>:8080/chat`. User guide:
[docs/03-modules/20-chat.md](../../docs/03-modules/20-chat.md).

Chat is a screen core serves itself (like Board): this folder holds only
its manifest (`"service": "core"`, `"optional": false`, `"nav": "apps"`).
There is no container and nothing to install.

## How it works

```
browser ──> core /api/chat/*  ──> ChatStore (apps/core/src/domains/chat)
        <── core /chat (Socket.IO)   └─ CORE_DATA_DIR/chat.json (mode 600)
```

- A conversation id, as the API and the screen use it, is `everyone` or
  the **other** account's id. The store keys a private conversation as
  `dm:<id>:<id>` (the two ids sorted), so a caller can only ever name
  conversations it is in: `keyFor()` builds the key from the session's
  account. Admins get no exception: a private conversation is its two
  members' only.
- A message: `id` (rising), the conversation, `from` (`{ id, name }` from
  the session, kept with the message so it still reads right after the
  account is gone), `text` (max 1000), `createdAt`. Per account and
  conversation the store keeps the newest id read (`reads`), for the unread
  counts.
- Deleting: whoever wrote it; in `everyone` also an admin (logged as
  `chat.delete` in the activity log). Messages are removed outright; there
  is no sync and so no tombstone.
- Limits: at most `MAX_MESSAGES` (5000) messages, the oldest dropped
  first; `MAX_PER_MINUTE` (30) per account (429 past it, counted when the
  attempt starts). Changes are written within 3 s (one write for a burst
  of messages, flushed when core stops).
- Live: every socket on `/chat` joins `user:<account id>`. A private
  message goes to its two members' rooms only; a message in `everyone` goes
  to each socket with that account's view (`canDelete` depends on the role,
  looked up now). A socket whose account was deleted is closed. Events:
  `message`, `deleted`, and `read` (to the account's own devices).
- The scripts' local token has no account and gets 401 here.
- Not synced to other outposts (account ids mean nothing elsewhere), not in
  the Home journal, and not in the service worker's offline copies.

## API

| Method | Path | What |
|---|---|---|
| GET | `/api/chat/people` | The other accounts (whom to write to) |
| GET | `/api/chat/conversations` | `everyone`, then the caller's private conversations, with the newest message and unread count |
| GET | `/api/chat/unread` | Unread messages, all conversations |
| GET | `/api/chat/conversations/:id/messages?before=` | 50 messages, oldest first, and whether there are older ones |
| POST | `/api/chat/conversations/:id/messages` | Send `{ text }` |
| POST | `/api/chat/conversations/:id/read` | `{ upTo }`: read up to that message id |
| DELETE | `/api/chat/conversations/:id/messages/:messageId` | Delete a message |

## Web app

`apps/web/src/features/chat/`: `ChatScreen.tsx` (list, thread, composer),
`live.ts` (`useChatLive()`, mounted by the nav on every screen: keeps the
Query cache current from the socket, the unread count on Chat's nav item,
a toast for a new message while Chat isn't open).

## Tests

`apps/core/src/domains/chat/infrastructure/chat.store.spec.ts` (`npm test`
in `apps/core`): privacy of private conversations, unread counts, who may
delete, deleted accounts, the cap and the brake.
