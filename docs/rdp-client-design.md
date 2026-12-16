# Standalone RDP client: implementation and remaining roadmap

Status: **Implemented. Current CI and published-update evidence, historical live-RDP acceptance, and remaining verification limits are recorded separately below.** Updated: 2026-12-16.

For operation and developer setup, see [Remote Desktop usage](rdp-client.md).
The exact maintained IronRDP fork, revision, patch inventory, features and Rust
version are pinned in [provenance](../protocol/ironrdp-provenance.json).
The maintained fork is `sliverarmory/IronRDP`, with the embedding patches merged
into its default branch, `master`, based on upstream
`1f69e124e6bf85608efce3495c12eaf5f6b5a95d`. The provenance manifest is the
authority for the current fork commit. Cargo pins that exact revision from
`master` for reproducible builds; experiment/live results retain the revision
they actually exercised.

## Backend decision after R0

V1 uses the native Rust `ironrdp-client` engine and authoritative framebuffer,
with a React canvas viewer inside the sandboxed Electron renderer. It connects
directly over TCP/TLS/NLA and does not require a Sliver server, implant, operator
configuration, cloud account, external RDP installation or Devolutions Gateway.

The [R0 graphics experiment](../native/rdp/experiments/graphics-codec/README.md)
compiled the same pinned IronRDP RDP6 bitmap decoder to native Rust and WASM.
Decoded pixel hashes matched at 1280×800, 1080p and 4K. On the recorded Apple
Silicon host, 4K p95 decode was 12.64 ms native versus 33.27 ms WASM, plus 1.12 ms
p95 to copy WASM output. This is a bounded codec experiment; it does not measure
complete session processing, canvas upload, end-to-end latency or all codecs.

Native decoding is the selected baseline. WASM remains a possible graphics-only
backend, with explicit state/cache recovery and cross-platform parity gates.
There is no production WASM viewer asset in this implementation. The complete
`ironrdp-web` client would retain credentials/session security in the browser;
passing a native authenticated `ConnectionResult` into WASM is not an available
embedding API. Native session/channel processing and graphics share decompression
and cache state, so arbitrary RDP packet forwarding is not a safe extraction seam.
A WASM module that only copies decoded pixels would not improve this architecture.

## Implemented ownership and integration

```mermaid
flowchart LR
  UI[React window and canvas] <-->|typed controls and bounded MessagePort| MAIN[Electron main: sessions, credentials, trust]
  MAIN <-->|private framed pipes| HOST[Rust helper: IronRDP and framebuffer]
  HOST <-->|direct TCP, TLS, NLA| SERVER[Windows RDP server]
```

| Source | Current responsibility |
| --- | --- |
| `src/main/rdp-windows.ts` | Standalone window/session registry, attempt ownership, IPC authorization, input/clipboard focus policy, certificates and helper lifetime |
| `src/main/rdp-runtime.ts` | Fixed helper process, private-pipe framing, bounded event parsing, sanitized errors and shutdown |
| `src/main/rdp-runtime-loader.ts` | Packaged/development helper integrity, source/build provenance and ABI verification |
| `src/main/rdp-store.ts` | Profiles, endpoint certificate pins and separate credential records within an RDP-specific private store; serialized atomic persistence |
| `src/shared/rdp-contracts.ts`, `rdp-validation.ts` | Typed controls, limits, display/input schemas and validation |
| `src/preload/rdp.ts` | Frozen dedicated bridge, validated state, one-use port transfer and context-menu boundary |
| `src/renderer/src/RdpWindowApp.tsx`, `components/rdp/` | HeroUI/Font Awesome forms, profiles, tabs, trust review, desktop canvas, cursor and input capture |
| `native/rdp/` | Rust connection engine, authoritative framebuffer, dirty tiles, custom clipboard backend and offline self-tests |
| `scripts/buildRdpRuntime.mjs`, `verifyRdpRuntime.mjs` | Pinned builds, dependency/license inventory and target/ABI checks |
| `src/e2e/rdp-window.e2e.ts`, `rdp-live.e2e.ts` | Offline standalone-window checks and explicitly configured Windows interoperability |

File → Remote Desktop opens one dedicated window even with no Sliver connection.
It participates in application theme, native menu and window conventions without
registering an operator connection. The dedicated `surface=rdp` document/preload
has sandboxing, context isolation, strict CSP and a separate session partition;
it receives no generic Sliver, filesystem, socket or arbitrary-command bridge.

Main controls connection identity, credential resolution, trust, process lifetime
and attachment permissions. One bundled helper owns each live RDP connection.
It is launched without a shell or PTY, using private pipes and a sanitized
environment. Credentials never appear in argv, environment variables, renderer
URLs or startup files. Helper process separation contains failures; it is not an
OS sandbox claim. The renderer receives pixels, cursor events, bounded metadata
and operation results, and sends typed input/control requests.

## Transport boundary

The native transport is **TCP**. Hostname/IP and port are validated control
fields; the renderer does not create or receive sockets. Direct connections work
offline. Overview can also launch a temporary connection through a live Windows
Sliver session: main binds `127.0.0.1:0`, forwards to the implant's
`127.0.0.1:3389`, and supplies the allocated local port to the native helper.
The workspace sends a current `TargetRef`; the RDP renderer receives an opaque
pending ID and read-only endpoint, with no generic forwarding API. Main checks
the backend binding and target identity before and after setup and while the
route is owned. It closes the captured forwarding handle on cancellation,
startup failure, disconnect, viewer closure/reload, source loss or app shutdown.
Beacons require an interactive session. Temporary connections cannot save
profiles, credentials, previews or endpoint pins and must be reopened from
Overview after disconnecting. Certificate review permits trust for one attempt.
No supplied-stream connector, RD Gateway or local WebSocket gateway is implemented.

The Overview Electron scenario exercises the real menu, IPC, registry, route
ownership and RDP window with a simulated Sliver backend and native runtime. It
verifies the port-zero request, allocated endpoint, cancel/connect/disconnect
cleanup and absence of persisted profiles or credentials. This is separate from
the live GOAD file-transfer acceptance; the Overview forwarding path has not yet
been exercised against a live implant.

Managed SOCKS5 networking uses a typed main-owned proxy identity. Main holds the
proxy credentials, completes bounded SOCKS5 CONNECT negotiation, and exposes the
tunnel through a one-client loopback listener. The native helper receives only a
numeric loopback dial override; its logical destination remains authoritative for
TLS, certificate review, and CredSSP. A tracked patch over the pinned IronRDP
source adds that dial override and disables UDP bypass. Failure never retries the
direct destination. Each attempt owns cancellation and socket cleanup; proxy or
backend loss closes the route. Credentials, previews, and certificate pins are
scoped by route identity. Renderer APIs expose safe proxy summaries and selections,
not sockets or proxy credentials.

RDP imports read bounded regular files in main, parse supported settings, and save
profiles without connecting. Native picker, OS file association, and preload's
native File bridge share the importer. Missing NLA usernames are valid in saved
profiles but rejected at connect until supplied. Unsupported routing/security
requirements are rejected, and ignored fields produce bounded warnings.

## Display and control protocol

The [native protocol](../native/rdp/protocol.md) and
[shared contracts](../src/shared/rdp-contracts.ts) are authoritative. Main sends
bounded NDJSON commands over the private pipe; helper output uses two little-endian
length fields followed by a JSON header and optional binary payload. Runtime
protocol and build verification precede credential submission. There is no extra
magic-header or feature-bitmap negotiation beyond the implemented contract.

Renderer attachments use random, single-use, expiring capabilities bound to the
owning top-level renderer frame, session and attempt. Each port has exclusive
ownership; replacing it revokes its predecessor. Session/attempt/port identity is
bound by main's closure and ticket, rather than redundantly trusted from every
pixel header. Tiles carry sequence, frame and geometry identifiers, bounds,
`full`/`first`/`last` flags and tightly packed RGBA8 bytes with alpha 255.

| Current policy | Limit |
| --- | --- |
| Open tabs, including disconnected tabs | 4 |
| Saved profiles / remembered certificate endpoints | 100 each |
| Requested desktop dimensions | 200–8192 per axis; at most 16,777,216 pixels |
| Binary frame/cursor payload | 256 KiB |
| Outstanding native display credit | 8 MiB and 128 packets |
| Outstanding renderer cursor delivery | 1 message; latest shape and position retained separately |
| Incoming static/dynamic channel message | 64 MiB before semantic limits |
| Input batch | 64 events |
| Text clipboard | 1 MiB UTF-8 |
| File clipboard | 64 regular files; 256 MiB combined; 256 KiB per chunk |
| Retained received clipboard files | 1 GiB and 1,024 files per app lifetime |
| Attachment grant | 15 seconds, single use |
| Certificate review / startup | 60 seconds / 90 seconds |

The helper consumes every upstream dirty update into its current framebuffer
before coalescing presentation. It never drops stateful RDP data to relieve viewer
backpressure. Full snapshots are tiled; the renderer acknowledges each staged tile
and commits the full image on the final tile. Geometry changes/new snapshots can
supersede incomplete presentation. Invalid lengths, geometry, sequences, credits,
ACKs or attachments fail closed. Buffers cross helper/main/renderer boundaries;
this is not a zero-copy claim or a total-session memory guarantee.

Cursor delivery has separate credit from native framebuffer tiles. Main coalesces
the latest cursor shape/bitmap and latest position independently, sends one cursor
message at a time, and waits for the renderer's typed `cursorAck` after application.
Shape and position alternate when both change, so a stalled viewer retains bounded
cursor state without losing the bitmap when a newer position arrives. Reattachment
replays both components; reconnect clears them. Old-port, repeated and unknown
cursor acknowledgments cannot grant credit to the current attachment.

Input uses physical scan codes for modifiers/shortcuts/navigation and Unicode
for layout-aware text, plus mouse buttons/movement/wheel. Main requires a focused,
visible window, active session and granted capture. The viewer waits for capture
authorization, releases held input on blur/modal/tab change/detach, and reserves
Ctrl+Alt+Escape locally. Toolbar actions send Windows and Ctrl+Alt+Delete keys.
Pre-authentication cleanup does not send active-session input to the helper.

## Authentication, trust and persistence

The pinned fork uses rustls and strict certificate checks. NLA is the default,
including when `signInMode` is absent in existing profiles. An explicit
`remote-screen` mode advertises TLS-only RDP, disables CredSSP and autologon, and
sends empty username, domain and password values. It requires a server that
allows non-NLA connections. Both modes use the same certificate authorization
path; there is no silent fallback or Standard RDP Security support. Main rejects
credentials and password persistence in remote-screen requests and skips stored
credential lookup. Saving a profile with a changed sign-in mode clears its
credential and preview while retaining compatibility with existing NLA credential
envelopes. The reviewed fork additions include typed certificate-failure reasons,
checks of all certificates (including PKI-valid changed pins), bounded desktop
output and a custom clipboard feature without platform clipboard backends.

Main derives displayed certificate details/fingerprint from DER, binds an expiring
review token to the current challenge/attempt, and permits explicit once/pin
approval only for allowed issuer, validity, name or pin errors. Unknown and
cryptographic failures are not overridable. A rejected, expired, canceled or
replayed review cannot authenticate a different attempt. Pin persistence failure
ends the attempt; a failed/pending pin is not trusted in memory.

Profiles and pins live under the GUI client root in `gui/rdp.json`, separate from
operator/cloud schemas. Profile metadata contains no password; secure credential
envelopes are encrypted by Electron `safeStorage` and resolved only in main.
The file stores profile metadata, encrypted envelopes and pins as separate fields,
not three separate files. Linux `basic_text`/unknown backends cannot enable secure
persistence. Session-only credentials remain in main and are cleared at quit;
`none` does not retain a password for reconnect. Mutations are serialized and
published only after their atomic write succeeds. Failed edits/deletions preserve
the prior credential and metadata. A corrupt or insecure RDP file must disable
RDP without blocking the rest of Sliver GUI or silently replacing trust data;
repair permissions or restore a valid private backup while the app is stopped.

Masked password entry necessarily exists transiently in the connection/reconnect
form; it is cleared promptly and is never returned by the state/profile bridge.
Stored secrets are sent only to the owned helper. Owned byte buffers are cleared,
but neither JavaScript strings nor all upstream credential copies have perfect
zeroization guarantees. Diagnostic output must not retain credentials, clipboard
contents, authentication traffic or desktop payloads.

Pins are scoped to hostname/port independently of profiles. Deleting a profile
removes its credential, not its endpoint pin. A pin-management UI remains future
work. There is no automatic redirect credential reuse or supported redirection
workflow.

## Session and user-visible behavior

- Connection states are connecting, optional certificate review, authenticating,
  active, disconnected or failed. Reconnect is explicit and starts a new attempt;
  no automatic network/authentication retry policy is implemented.
- Disconnect/close-tab ends the connection without logging Windows off. A closed
  tab frees one of the four tab slots. Profiles can launch separate sessions.
- Closing the window preserves direct live sessions while the application runs. Reopen
  File → Remote Desktop and use Reattach viewer when requested. Reload/crash
  revokes the old port and restores a full snapshot without reauthentication.
  Pending certificate review is canceled when its viewer closes.
- Application quit terminates helpers and clears session-only secrets. Sliver
  operator disconnect/reconnect does not affect direct RDP sessions.
- Fit/Actual size scale the local presentation. These toolbar choices and the
  automatic-resize toggle are session/window preferences, not persisted profile
  edits. Dynamic resize requests are validated, debounced and deduplicated across
  viewer reattachment and server reactivation. EGFX framebuffer changes complete
  a resize without requiring classic Deactivate All. If the server cannot resize
  live, automatic resize reconnection is disabled in the embedded engine; the
  connection stops and the requested dimensions are retained for explicit reconnect;
  the active canvas retains its existing geometry until actual frames change.
- Clipboard is enabled by default for new connections. Changing its switch
  persists the new-connection preference immediately through the existing
  revisioned application settings store (`gui/application-settings.json`), even
  when the dialog is canceled. Saved profiles retain their explicit choice.
  Text and files transfer through the toolbar's Send/Receive actions by default.
  **Configuration → Transparent clipboard** opts into automatic bidirectional
  clipboard synchronization for the focused active RDP tab with an attached viewer.
  This preference is persisted separately and defaults to false, including for
  existing settings. Main polls for local clipboard changes and consumes fresh
  remote clipboard announcements; received content is tracked to avoid sending it
  back. Files take priority over text when both formats are available.
  Receiving waits for the actual server reply and local clipboard write. A ready
  channel permits sending before remote content exists; receiving additionally
  needs an advertised text or file format. Blur/tab/attempt changes cancel a
  pending receive. Sending local content clears remote availability until a fresh
  remote copy is advertised. Clipboard failures reject the operation without
  ending RDP. For text, the helper permits one outstanding wire request and drains
  stale ownership replies before accepting another, since CLIPRDR format-data
  replies do not carry request IDs.
- File clipboard uses CLIPRDR file descriptors and bounded file-content requests.
  Main owns local file access and temporary storage; paths and file bytes never
  enter the renderer. Only regular files are supported, with at most 64 files and
  256 MiB combined, transferred in chunks of at most 256 KiB. Folders and symbolic
  links are rejected. Received files are staged in a private temporary directory
  before native local file clipboard formats are written; staging lasts until
  the app quits so files remain available for local paste. Completed staging is
  bounded to 1 GiB and 1,024 files across copies; another receive fails before
  publication if it would exceed either total. App shutdown awaits cleanup of
  staged files and in-flight transfers. File clipboard does not enable drive
  redirection. [Live file-transfer acceptance](rdp-file-transfer-acceptance.md)
  on 2026-10-21 passed 14 directional transfers between the macOS arm64 client
  and Windows Explorer, including byte hashes and progress. Windows and Linux
  local clients and pasting received files through Finder's UI remain unverified.

## Platforms, packaging and evidence

| Execution target | Rust target | Package family |
| --- | --- | --- |
| macOS arm64 | `aarch64-apple-darwin` | Universal DMG/ZIP |
| macOS Intel | `x86_64-apple-darwin` | Same universal DMG/ZIP |
| Windows x64 | `x86_64-pc-windows-msvc` | NSIS and portable EXE |
| Linux x64 | `x86_64-unknown-linux-gnu` | AppImage and DEB |

The pinned build uses Rust 1.94.1, `rustls` and `clipboard-custom`, macOS deployment
target 13.0, Linux glibc baseline 2.35 and static MSVC CRT. Packaging places the
helper, provenance and license inventory outside ASAR under `resources/rdp/`.
The internal build record lives at `native/rdp/packaged-provenance.json` inside
ASAR, outside the source directory copied by Electron Builder's `extraResources`.
Its bytes must match the external helper provenance before runtime verification.
Runtime loading checks the expected architecture, protocol and artifact identity;
release signing/content verification includes nested helper code. App/helper
updates are delivered together. There is no independent helper download channel.

The [platform ADR](adr/0001-platform-support.md) records the minimum-runtime
matrix: macOS 13.7.8 on both native architectures, Windows 11 24H2 x64 and
Ubuntu 22.04.5/glibc 2.35/X11 x64. Its
[current verification evidence](adr/0001-platform-support.md#current-verification-evidence-2026-12-16)
separates tested build and update platforms from exact minimum-runtime claims.
Windows/Linux ARM64 are not targets.

### Current verification evidence (2026-12-16)

- [CI run 49706231142](https://github.com/sliverarmory/sliver-gui/actions/runs/49706231142)
  passed for GUI commit `64bda280f1af66ede16b6034aedb25e86982208e`, including all
  three platform builds and packaged mTLS smoke tests, Electron E2E, and native
  Intel RDP helper checks.
- [Release run 48867561831](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831)
  passed signed macOS/Windows packaging, Linux packaging, and all three public updater lanes for
  [v0.0.7](https://github.com/sliverarmory/sliver-gui/releases/tag/v0.0.7), at GUI
  commit `e30209dc0364e02004ec043592697ceed136a8d9`. This is published-release
  evidence for that commit, not a signed release of the December 16 CI commit.
- October 21 live-RDP acceptance on the macOS arm64 client includes
  [NLA and remote-screen sign-in](rdp-sign-in-acceptance.md),
  [file clipboard transfers](rdp-file-transfer-acceptance.md), and
  [SOCKS5 routes](rdp-client.md#socks5-interoperability), recorded
  on 2026-10-21. Those records retain the Electron version, helper identities
  and server policies actually tested; they are not new live runs of the
  December 16 commit.

The reviewed evidence does not establish full minimum-runtime matrix certification,
an installed GUI/live-RDP run on native Intel, live RDP from Windows or Linux
clients, or updating with an active RDP session. Successful package and updater
lanes are distinct from those unverified scenarios. Historical checkpoint
statements below should be read alongside this dated evidence.

### Historical implementation checkpoint (2026-10-19/20)

The following measurements and identities describe the original implementation
checkpoint. Later acceptance is linked above; these results are not current
release certification.

- R0 native/WASM codec equality and measurements are recorded in the experiment.
- Both macOS helper slices build; universal provenance/ABI/offline checks and the
  real Electron ASAR-loader probe have passed on the developer host.
- Helper-level Windows Server 2019 NLA, desktop, scan-code/Unicode input and
  clipboard negotiation have been exercised from Apple Silicon.
- **Final live GUI PASS at 2026-10-20T02:08:43.278Z:** macOS 27.0.1 arm64,
  Electron 44.5.1, Windows Server 2019 (CASTLEBLACK), 1280×800. The scenario
  verified NLA, rendering, Windows-R → Notepad, keyboard text copied back from
  Windows, Unicode clipboard local → remote → local, renderer reload retaining
  session ID/attempt, and explicit disconnect. The screenshot was inspected.
  Local ignored evidence: `artifacts/e2e/rdp-live-desktop.png` and
  `artifacts/e2e/rdp-live-result.json`.
- This final run used fork `1835457f27045d0098a4861b7b50204539539ec6`, universal
  helper SHA-256 `67360927081daaef040a0908d9cd6a190d70313919fc8bf3734a894660f807eb`,
  and build identity `ef95464090dc47197b57557b141270e2fae7d2abddf715b405e394a5947b7abd`.
  The helper includes the clipboard ownership/late-reply fix; the renderer uses
  bounded cursor acknowledgments as well as frame credits.
- The resize-loop fix pins fork `bfa5a8966fce80d659765c018895036ec775a012`.
  Its 22 selected-feature client tests passed, alongside 89 focused GUI tests,
  14 helper tests, 15 build/provenance tests and two offline Electron scenarios.
  The Apple Silicon helper rebuild, provenance/ABI/self-test and GUI
  typecheck/build passed. No live RDP configuration was available for this
  checkpoint, so these results do not establish live resize interoperability.
- The full unit checkpoint passed 5,203 tests with three skips. Subsequent
  runtime, store, loader and packaging changes passed 73 focused tests.
  Native helper tests passed 14; packaging/signing checks passed 65 with one
  platform skip. Fresh typechecks/build and all eight preload checks passed.
- Offline RDP Electron tests passed 2/2, including malformed settings recovery.
  The broader Electron suite completed with 46 passes, one BOF synchronization
  assertion failure and one Windows-only skip. That unchanged BOF case passed
  its isolated rerun; the initial failure remains recorded in
  `artifacts/e2e/rdp-regression-suite.log` and `rdp-bof-rerun.log`.
- Protocol/client provenance and parity passed against the exact pinned Sliver
  source: 269 static nodes and 269 reviewed annotations. Platform CI must
  independently verify the committed source; local proof does not replace it.
- At this checkpoint, native Intel minimum-OS, Windows and Linux installed/live
  acceptance had not been established.

## Remaining roadmap and verification limits

Implementation status is separate from scenario-specific acceptance. Use the
[current platform evidence](adr/0001-platform-support.md#current-verification-evidence-2026-12-16)
for release review; the remaining scenarios below do not negate passing build,
package or public-update results.

| Milestone | Current implementation | Remaining acceptance/work |
| --- | --- | --- |
| R0: architecture proof | Native helper/canvas path, strict TLS/NLA, fork hooks, clipboard split and bounded WASM codec comparison implemented; native selected | Broader codec/reset coverage, complete IPC-to-canvas and memory measurements on each target |
| R1: standalone vertical slice | Offline File menu/window, direct form, trust review, explicit disconnect and isolated bridge implemented | Bad-credential/cancel/startup-failure smoke on installed packages |
| R2: integrated client | Profiles, credential choices, tabs/rename, theme, fit/fullscreen/resize, input and manual/automatic text and file clipboard implemented; macOS arm64 sign-in and file-transfer acceptance recorded | Windows/Linux local-client file clipboard and Finder paste interoperability; broader local/domain account policies; cross-platform modifiers/IME/AltGr/high-DPI; multi-tab isolation; pin-management and persisted scale UX follow-ups |
| R3: lifecycle/performance | Attempts/ports/credits, framebuffer snapshots, viewer recovery, helper failure isolation and explicit reconnect implemented | Sustained screen-load/idle soak, suspended/stalled viewer tests, sleep/wake and network loss; define measured latency/memory thresholds; optional retry policy remains future work |
| R4: release matrix | Three platform build/packaged-smoke lanes and native Intel helper checks passed for the reviewed CI commit; v0.0.7 packaging/signature checks and three public updater lanes passed | Full minimum-runtime matrix certification, installed GUI/live RDP on native Intel, Windows/Linux live-RDP clients, and updates with an active RDP session remain unverified in the reviewed evidence |
| R5: optional WASM graphics | Codec experiment only; production extraction deferred | Extract after shared session decompression/channel processing; preserve caches/fragments/surfaces/ACKs; golden pixels, resize/reactivation and lost-worker recovery; comparative performance on every target |
| R6: additional capabilities | Managed SOCKS5 routes and `.rdp` imports implemented | Remaining: Kerberos/SSO, RD Gateway, UDP, multi-monitor, audio/microphone, RemoteApp, drive/printer/device/smart-card redirection and advanced codecs |

A future WASM worker must be local and integrity checked, own a precisely defined
graphics state, and keep credentials/TLS/NLA/native channel authority outside the
renderer. Preserve CSP; do not assume SharedArrayBuffer or cross-origin isolation.
Worker loss needs proven complete state resynchronization or an explicit reconnect
to native. H.264/WebCodecs and blanket upstream feature parity are not v1 claims.

Live-RDP certification results must identify GUI/fork revisions, helper/viewer
digests, toolchain, exact client OS/CPU, Windows server/policy, package, test
identifiers and terminal results. Claims should cover only the platforms and
scenarios actually exercised.

## Source references

- [Pinned upstream browser client](https://github.com/Devolutions/IronRDP/blob/1f69e124e6bf85608efce3495c12eaf5f6b5a95d/crates/ironrdp-web/README.md)
  and its [session/authentication implementation](https://github.com/Devolutions/IronRDP/blob/1f69e124e6bf85608efce3495c12eaf5f6b5a95d/crates/ironrdp-web/src/session.rs).
- [Pinned native client implementation](https://github.com/Devolutions/IronRDP/blob/1f69e124e6bf85608efce3495c12eaf5f6b5a95d/crates/ironrdp-client/src/rdp.rs).
- [Maintained embedding patch inventory](https://github.com/sliverarmory/IronRDP/blob/master/SLIVER_GUI_EMBEDDING.md);
  the local provenance manifest pins its exact commit and content hash.
