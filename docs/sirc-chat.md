# sIRC chat

Open **Data → Chat** from a connected workspace and press **sIRC**. The button
is available in both Classic HeroUI and Eva. It opens a dedicated native
window with compact menus and a toolbar above the conversation switchbar.
The server tree, transcript, and nickname list share the main area.
The input runs along the bottom of the conversation.
The window uses the application's HeroUI components, fixed menus, original
sIRC icons, and its own CSS. The sIRC launch button, menubar, About dialog, and
disconnected screen share a dedicated emblem. Toolbar and navigation icons are
small SVGs with scoped light/dark colors; accessible labels remain on the controls.
Asset sources and the emblem's generation prompt are recorded in the
[iconography notes](../src/renderer/src/assets/sirc/README.md).

sIRC is a from-scratch chat client for Sliver. Authentication and chat
operations use the connected Sliver server through the pinned
`sliver-script@2.0.0-rc.8` client. Operator names come from authenticated server
identity; they are not editable nicknames.

## Reference and implementation choices

The interface draws on mIRC as a research reference for familiar chat
interaction patterns. It does not embed or bundle mIRC code, prose,
screenshots, icons, or other assets. The supported behavior below is defined
by this implementation and the Sliver chat API.

- mIRC combines group channels, private conversations, and configurable
  appearance. These informed the separate channel/query views and local
  display preferences. [About mIRC](https://www.mirc.com/about.html).
- Its basic command reference informed the vocabulary for joining, leaving,
  messaging, channel modes, moderation, and away status. Sliver operations and
  permissions determine what each supported command can do here.
  [Basic IRC commands](https://www.mirc.com/help/html/basic_irc_commands.html).
- Command-history navigation and nickname completion follow the familiar
  keyboard patterns described in the official help. This client implements
  the explicit subset listed below.
  [Key combinations](https://www.mirc.com/help/html/key_combinations.html).
- Contextual actions on transcripts and nickname lists follow the popup-menu
  model. This implementation uses fixed typed actions and does not interpret
  popup scripts or aliases. [Popups](https://www.mirc.com/help/html/popups.html).

## Connection and window lifetime

There is one dedicated chat window per pooled backend connection. Repeated
launches from a workspace sharing that connection focus the existing window.
A workspace on a different backend connection opens its own chat window.

At creation, main validates the requesting window and frame, checks its
connection epoch and incarnation, and synchronously inherits the exact
connection. The chat window then owns an independent registry reference and
snapshot. A subsequent source-workspace disconnect, close, or switch to
another configuration does not change the chat window's connection.

Closing the native window or running `/quit` releases only that window's
reference. Other workspaces remain connected. If it was the final owner,
normal pool cleanup disconnects the client. There is no reconnect-to-another-
server command inside the chat window. If the chat window itself becomes
disconnected, its transcript and drafts are removed; open sIRC from a connected
Chat workspace to obtain a new bound window. Ordinary transport reconnecting
states retain the existing window and recover history through its connection.

The renderer URL contains only `?surface=chat`. The existing sandbox, context
isolation, CSP, and typed preload remain in place. Credentials and network
operations stay in Electron main. Chat IPC uses the invoking window's trusted
identity and explicit connection epoch/incarnation. Registry checks reject
stale operations and results after the window is disconnected or rebound.

## Conversations, display, and drafts

The tree and switchbar navigate joined channels and direct conversations.
Select the server name to open Status. Use the plus and minus controls to
expand or collapse the server, Channels, and Queries. Collapsing a folder
leaves its conversations open in the switchbar.
The channel list also shows accessible channels that have not been joined.
Joining an unknown valid channel name creates a channel if the server permits
it; explicit creation reports an existing channel instead of silently joining
it. Private-channel creation is available from the join dialog or `/create`.

The channel caption shows the name, active modes, member count, and topic
on one line. Click it to open **Channel properties**, even with an empty
topic. Channel properties expose topic, privacy, invitation requirements, moderation,
topic permissions, and member limit. The nickname list shows member roles and
provides query, presence, and moderation actions. Permissions are enforced by
the server even when the UI enables or disables a control.

Press **Enter** to send and **Shift+Enter** for a newline. Automatic input
height expands to fit up to five lines and then scrolls. An oversized draft
displays a warning.
Drafts and input histories are scoped to each conversation and separately
to the status, list, and search composers. Each keeps up to 100 recent
distinct successful entries during this session. A failed command or send retains its input. A completed
operation does not erase later edits or a draft in another conversation. Once
the server acknowledges a message, a follow-up refresh failure is reported as
a refresh problem rather than an unsent message. Drafts, command history,
favorites, and locally cleared transcripts live in the window's memory.

**Close conversation** and `/close` hide the selected conversation from both
the tree and switchbar; they do not leave its server channel. A newer server
event for that conversation makes it visible again. You can also reopen it
from the channel list, with `/join`, or with `/query` for a direct conversation.
**Leave channel** and `/part` change server membership.
`/clear` hides the current local transcript through its current event position;
it does not delete messages or change other clients. Reopening the native
window can load that server history again.

## Windows and appearance

sIRC starts with one maximized conversation. Its caption appears in the
application title and remains clickable in the menu bar. The window icon
opens the child window menu. Right-click a switchbar tab, tree window or
restored caption for the same actions. Ctrl+click a tab or tree window to
minimize it, or Shift+click to close it without leaving the channel.
Status can be minimized and cannot be closed separately.

**Window → Tile horizontally**,
**Tile vertically**, and **Cascade** arrange the open views inside the same
native chat window. Click a pane to activate it. Drag a caption to move it
and drag any edge or corner to resize. With the lower-right grip focused,
arrow keys resize the pane and Shift+arrows move it. Double-click a blank
part of a restored caption to maximize the child. Use Alt+X to toggle.

Minimizing keeps a conversation in the switchbar. Select its tab to bring it
back. After **Minimize all**, choosing a layout brings all views back.
Inactive panes show a recent history page without advancing read receipts.
Each conversation keeps its own draft. Only the active pane accepts edits.

**Options** controls the tree, nickname list, timestamps, nickname colors,
dark background, automatic copying, font, spacing, and input height.
Timestamps and colored nicknames start off.
Saved preferences take precedence when the window reopens. When enabled,
nickname colors match across the transcript, search results, and nickname list.

**Window → Window settings** changes the active view's font, size, line
spacing, timestamps, or input height. Choose single, double, or automatic
height. **Use global settings** removes those overrides. Global settings
persist locally. Individual overrides and window positions last for the
current chat window so names and conversation identifiers stay out of storage.

Short conversations sit just above the input. Messages, search results, the
nickname list, and the input default to Fixedsys, with Fixedsys Excelsior bundled
for systems without it. Messages and nicknames use one row per line at the
selected size, from 11 to 22 pixels. The default is 16 pixels for the classic
8×16 character grid. Resize handles adjust the tree and nickname panes.
Favorites provide local shortcuts to channels.

**Copy on selection** is on by default. Selecting transcript or search-result
text with the primary mouse button copies plain text on release. Hold
Shift when starting or ending the selection to preserve visible line wraps. Disable
the option to use manual copying. The edit line always uses manual copying.

**Tools → Colors** sets separate switchbar colors for events, messages,
and highlights. Direct messages and mentions of your name are highlights.
The unread divider marks where missed messages begin. Press **Ctrl+L** to
find it, including across older history pages. A shared read count may
change in another window while the local marker remains available.

Older history is loaded with server cursors. Incoming history and send
acknowledgments are deduplicated by their decimal event IDs; live refresh
follows all forward pages after the last synchronized event. Read state
advances only for a visible, focused conversation at the bottom, with no
covering dialog. The local clear operation does not delete server history.

## Supported commands

Commands are case-insensitive; operator names retain their exact case.
Quote operator names containing spaces, for example
`/msg "Alice Smith" Hello`. Channel names start with `#`, use letters,
digits, underscores or hyphens, and are normalized to lowercase. An omitted
`[#channel]` requires an active channel. In Status, Channels list, Search
results or a private conversation, specify the channel explicitly. This parser dispatches a fixed set of
operations; it does not evaluate scripts or execute shell commands.

| Input | Behavior |
| --- | --- |
| Plain text, `/say text` | Send a normal message to the selected conversation. |
| `//text` | Send `/text` literally rather than treating it as a command. |
| `/msg destination text` | Send to an exact operator name or a known `#channel`. |
| `/notice destination text` | Send a notice through the server's message-kind field. |
| `/me text`, `/action text` | Send an action to the selected conversation. |
| `/query operator` | Open a direct conversation. |
| `/join #channel` | Open or join a visible channel; create if the name is unknown and allowed. |
| `/create #channel [private]` | Create a new public or private channel. |
| `/part [#channel] [reason]` | Leave the channel on the server. |
| `/list` | Refresh and display accessible channels; filter names and topics in the list UI. |
| `/names [#channel]` | Retrieve channel members and display role prefixes. |
| `/topic [#channel] [text]` | Show the topic or change it; `:` clears the topic. |
| `/mode [#channel] [flags] [value]` | Display or update supported channel/member modes, detailed below. |
| `/invite operator [#channel]` | Invite the operator. |
| `/kick [#channel] operator [reason]` | Remove the operator from the channel. |
| `/ban [#channel] operator [reason]` | Ban an exact operator identity. |
| `/unban [#channel] operator` | Remove that operator's ban. |
| `/bans [#channel]` | Retrieve the ban list, including actor and reason. |
| `/op operator [#channel]`, `/deop operator [#channel]` | Set operator or ordinary-member role. |
| `/voice operator [#channel]`, `/devoice operator [#channel]` | Set voice or ordinary-member role. |
| `/owner operator [#channel]` | Request an ownership transfer. |
| `/who` | Display operators from the connection snapshot. |
| `/whois operator` | Retrieve online/offline and away information. |
| `/away [message]` | Set an away message; omit the message to clear it. |
| `/lastlog text` | Search the selected conversation's server messages. |
| `/search text` | Search all conversations accessible to the authenticated operator. |
| `/refresh` | Refresh the catalog and current history. |
| `/clear` | Clear the local display only. |
| `/close` | Close the current conversation view. |
| `/quit` | Close this native chat window. |
| `/help` | Open the built-in command reference. |

**Find in window** searches only text already displayed in the active
channel, query or Status window. Enter and Shift+Enter cycle through matches,
and Escape returns focus to the composer. **Search messages** passes query
text to the server API and displays paginated results
with deduplicated boundaries. The UI does not evaluate regular expressions
or scripts.
The UI exposes conversation/global text search; actor and timestamp filters
supported by the typed API are not separate UI controls.

Supported channel modes are `i` (invite only), `m` (moderated), `p` (private),
`s` (an alias for Sliver's same private flag), `t` (restricted topic), and `l`
(member limit). Use `+l 1` through `+l 1000`; `-l` resets to unlimited. There is
no separate IRC secret-channel flag behind `s`.

Member modes are `+o`/`-o`, `+v`/`-v`, `+b`/`-b`, and `+q` for ownership
transfer. `+b` with no operator displays bans. Apply one member mode at a time,
separately from channel settings. `-o` and `-v` assign ordinary-member role;
Sliver roles are not independent IRC privilege bits. Role prefixes are `~`
(owner), `@` (operator), and `+` (voice).

## Keyboard behavior

| Shortcut | Action |
| --- | --- |
| Enter / Shift+Enter | Submit / add a newline. |
| Ctrl+Enter | Send literal text, including a leading slash. Recalled slash-prefixed lines retain the extra escape slash. |
| Up / Down in the composer | Recall this window's entries and restore unfinished input. Start recall at the start of the input. |
| Ctrl+Up / Ctrl+Down | Recall from anywhere in a multiline draft. |
| Page Up / Page Down | Scroll the transcript by a page. Hold Ctrl for one line. At the top, Page Up can load older history. |
| Tab / Shift+Tab | Cycle through matching names or open and favorite #channels. On an empty line, cycle through recent private correspondents with a `/msg` prefix. |
| Ctrl+T | Toggle focus between the visible tree and the composer. |
| Ctrl+N / Ctrl+Q | Cycle through channels / private conversations. Hold Shift to reverse. |
| Alt+X | Maximize or restore the active child window. |
| Ctrl+Tab / Ctrl+Shift+Tab, or Cmd equivalents | Select the next or previous switchbar window. |
| Alt+1 through Alt+9 | Select a window in switchbar order. The server is first. |
| Ctrl+L or Cmd+L | Scroll to the unread marker. |
| Ctrl+F4 | Close the active conversation or utility view. |
| Ctrl+F or Cmd+F | Find in the current transcript. In Channels list, focus the filter. In Search results, reopen message search. |
| Ctrl+Shift+F or Cmd+Shift+F | Open server message search. |
| Alt+J / Alt+K / Alt+L / Alt+O | Open Favorites, Colors, the channel list, or Options. |
| F1 | Open command help. |

Message bodies are limited to 4096 UTF-8 bytes. Length and structured-input
validation also run in main; a client-side display limit does not grant server
permissions. The supported shortcuts are the subset listed above.

## Deliberate compatibility boundaries

The Sliver API does not provide arbitrary IRC server connections, IRC nickname
changes, DCC/CTCP chat or file transfers, scripting, aliases, identifiers,
scripted popup definitions, or IRC host-mask bans. Unsupported commands are
rejected and remain in the composer. There is no arbitrary script execution.
Reactions, image attachments, and persistent local transcript logging are not
implemented. Command output and protocol terms can remain English while
window controls follow the application's seven supported languages.

## Implementation map

- `src/main/chat-windows.ts` manages launch authorization and window reuse;
  `application.ts` installs the window into normal snapshot and cleanup paths.
- `src/shared/chat-contracts.ts`, `src/shared/contracts.ts`, and `src/main/ipc.ts`
  define and validate the narrow chat and launch calls.
- `src/main/connection-registry.ts` invokes the reviewed client methods;
  `chat-mapping.ts` maps protobuf responses into renderer DTOs.
- `src/renderer/src/ChatWindowApp.tsx` observes its own snapshot and keys the
  client by connection epoch/incarnation.
- `pages/use-chat.ts` provides catalog, history, drafts, sending and read state;
  `use-sirc-client.ts` adds commands, presence, search, local views and output.
- `pages/SircClient.tsx` coordinates `SircDesktop.tsx`, `SircPane.tsx`,
  `SircEditLine.tsx`, and `SircDialogView.tsx`. The activity, preview, and
  transcript hooks manage local unread boundaries and inactive views.
- `pages/sirc-commands.ts`, `sirc-format.ts`, `sirc-appearance.ts`, and
  `sirc.css` handle parsing, text presentation, and appearance.

## Verification

```sh
npm run typecheck
npx vitest run src/renderer/src/pages/SircDesktop.test.tsx src/renderer/src/pages/SircEditLine.test.tsx src/renderer/src/pages/SircFind.test.tsx src/renderer/src/pages/use-sirc-activity.test.tsx
npx vitest run src/main/chat-windows.test.ts src/main/window-options.test.ts src/main/ipc.test.ts src/preload/index.test.ts src/shared/chat-contracts.test.ts src/renderer/src/pages/use-chat.test.tsx src/renderer/src/pages/use-sirc-client.test.tsx src/renderer/src/pages/sirc-commands.test.ts src/renderer/src/pages/sirc-format.test.ts src/renderer/src/i18n/all-feature-copy.test.ts
npm run test:e2e:chat
```

These are verification entry points, not a statement that any particular
checkout or platform has passed them. The suites cover distinct layers:

| Suite | Boundary exercised |
| --- | --- |
| Window/options/IPC tests | Trusted source frames, malformed inputs, stale bindings, sandbox settings, connection inheritance, singleton/concurrent launches, and load/crash/close cleanup. |
| Chat hooks, parser, formatting and catalog tests | Scoped drafts, failed and acknowledged sends, request ordering, forward/backward history, read visibility, command dispatch, mode values, literal text, exact names, and complete localization catalogs. |
| `src/e2e/chat.e2e.ts` | Classic and Eva Chat pages through Electron, preload, typed IPC and the real connection registry, using a deterministic client fixture. |
| `src/e2e/sirc-window.e2e.ts` | Launch from both themes, native sandbox/options, window reuse, history and live deduplication, sends/failures, commands/dialogs, moderation, presence/search, compact layout, tree and switchbar navigation, multiline input, close/reopen, independent connection lifetime, and stale calls after disconnect. |
| `src/e2e/sirc-desktop-checks.ts` | Mouse selection with an intercepted clipboard write, keyboard shortcuts, activity and paged unread markers, multiple live panes, scoped settings, tiling, cascading, movement, resizing, and minimizing. |
| `src/e2e/sirc-window-checks.ts`, `sirc-edge-checks.ts`, `sirc-find-checks.ts` | Button and glyph geometry, window menus, inactive tabs, recall isolation, scrollback, highlights, wrapped copies, and eight resize handles. |
| `src/e2e/chat-client.e2e.ts` | The published `SliverClient` over real local mTLS gRPC and protobuf encoding, against a deterministic service fixture, including messages, roles, bans, presence, search and cursors beyond JavaScript's safe integer limit. |

The Electron fixture does not run the deployed Sliver server. The mTLS test
uses the real client transport, but its service behavior is still a fixture.
Neither layer proves production authorization policy, database persistence,
WireGuard behavior, or real IRC interoperability. Run disposable-server tests
only with an explicitly configured environment. Screenshots and failure
snapshots are written to `artifacts/chat/` and remain generated artifacts.
