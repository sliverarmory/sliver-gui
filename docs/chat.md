# Chat

Connect an operator configuration and open **Chat** under **Data**. Chat uses
the server API from the pinned `sliver-script@2.0.0-rc.8` package. The server
must support that API. Opening the page calls the server's chat-open operation,
which can enroll the authenticated operator in its default channel.

Select a channel or direct conversation from the inbox. Use **New message**
with an exact, case-sensitive operator name to start a direct conversation.
**New channel** creates a public or private channel. Visible channels that you
have not joined show a **Join channel** action. The server controls membership
and permission checks.

Press Enter to send or Shift+Enter for a new line. Messages are plain text,
limited to 4096 UTF-8 bytes. A failed send keeps the draft. Drafts live in
memory while the Chat page is open and are cleared when it closes or the
connection changes. A confirmed send remains successful if the following
catalog refresh fails; the UI reports the refresh problem separately. The
application appearance preference selects Classic or Eva without resetting
the conversation.

The inbox can filter unread conversations and channels or search conversation
names. **Load older messages** pages backward through history. Live events
refresh the active conversation and inbox. Reconnection recovers missed
messages by paging forward from the last synchronized history cursor.
Read positions advance only when the application is focused, the conversation
is visible, and the reader is at the bottom.

## Dedicated sIRC window

The **sIRC** button in both Classic and Eva opens a separate chat window for
the current operator connection. It provides a command line, channel and
query tabs, nickname list, appearance options, channel settings, invitations,
member roles, kicks and bans, presence, away messages, and server message
search. See [sIRC chat](sirc-chat.md) for commands and behavior.

The dedicated window keeps its own connection reference. Disconnecting or
closing the source workspace does not disconnect that chat window. Closing
the chat window releases its reference and leaves other workspaces connected.
Opening sIRC again focuses the existing window for the same backend connection.

The API has no reactions or image attachments, so neither chat surface offers
those demo actions.

## Implementation

Network calls run in Electron main through the reviewed client adapter.
Each chat IPC request includes the window's connection epoch and incarnation.
Main checks the binding before dispatch and again before returning a result.
The renderer uses the authenticated identity returned by the server.
Message IDs and read cursors remain decimal strings, including values above
JavaScript's safe integer limit.

Global snapshots carry a chat revision for refresh notifications. Message
bodies are retrieved through the conversation API. Incoming history and send
acknowledgments are deduplicated by event ID. The synchronization cursor
advances from history pages, so a send acknowledgment cannot hide missed
incoming messages.

## Verification

```sh
npm run typecheck
npm run test:e2e:chat
```

The focused E2E command includes Classic and Eva Chat page scenarios and
Classic and Eva launches of the dedicated window. The Electron scenarios use
a local client fixture through the actual preload, typed IPC, connection
registry and native window lifecycle. A separate scenario uses the published
Sliver client against a local mTLS gRPC fixture with protobuf messages.

These are two complementary test layers, not a GUI connection to a deployed
Sliver server. They do not certify live server authorization, persistence,
WireGuard transport, or interoperability with an IRC server. Screenshots are
written under `artifacts/chat/`. See [the dedicated window verification
notes](sirc-chat.md#verification) for the source suites and coverage boundaries.
