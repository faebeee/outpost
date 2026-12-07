# Chat

Chat lets the people with an account on this outpost write to each other,
without internet: in **Everyone**, the room every account shares, or
privately, from one account to another. Open it with Chat in the module
nav (`/chat`).

## The screen

On a wide screen the conversations are on the left and the open one on the
right; Everyone is open until you choose another. On a phone you see the
list first; tap a conversation to open it and CONVERSATIONS to go back.

The list starts with Everyone, then your private conversations, the most
recent first. Each row shows the newest message and when it was written. A
number in an amber square counts the messages you haven't read yet; the
same number is on Chat in the module nav, on every screen.

The context line under the header shows how many messages you haven't read.

## Writing

Type in the field at the bottom and press Enter or the send button.
Shift+Enter starts a new line. A message holds up to 1000 characters; a
counter appears when you get close.

To write to one person, press NEW MESSAGE and choose the account. The
conversation appears in the list with its first message.

New messages appear by themselves, on every device you are logged in on.
While you are on another screen, a new message from someone else shows a
short notice at the bottom with OPEN.

A conversation counts as read when you have it open on screen.

## Private conversations

A private conversation can be read only by its two accounts. **Admins
can't read it either**: they see only their own conversations. Keep in mind
that the messages are stored on the Pi (in `chat.json` in the core data
folder) and are in its backups, so whoever has the Pi's files or a backup
can read them.

When an account is deleted, its conversations stay readable for the other
person, with a note that no answer is possible.

## Deleting a message

Point at one of your messages (on a phone: the bin is always shown) and
press the bin, then confirm. The message is gone for everyone in the
conversation.

In Everyone, an admin can delete anyone's message, for example a message
that should not be there. That is recorded in the activity log (Users).
Nobody but the writer can delete a message in a private conversation.

## Limits

- The Pi keeps the newest 5000 messages, all conversations together; older
  ones are dropped.
- An account can send 30 messages a minute. Past that the message is
  refused with "You are sending too fast" until a moment has passed.
- Chat stays on this outpost: Sync doesn't share it with other outposts.
