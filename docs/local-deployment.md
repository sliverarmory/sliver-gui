# Local deployment

**Deploy → Local Manager** opens the Local view in the shared manager
window. Its header dropdown switches between Local Manager and Cloud Manager
without opening another window or discarding an unfinished setup. The saved
configurations dialog also has a **Deploy** button: its main action opens the
Cloud Manager; its arrow offers Local Manager.

Local deployments are available on macOS and Linux. Windows local process
management is deferred.

## Server

Choose **Server**, enter a name and multiplayer port, review the addresses,
then install. The GUI stages a verified Sliver server release into private
application state, generates an operator profile, starts the existing
`sliver-server` binary, and checks an RPC connection before marking it running.
The multiplayer listener binds to `0.0.0.0` so other machines can connect;
the GUI's saved operator profile uses `127.0.0.1`. The host firewall and network
still determine who can reach the listener. A port from 1024 through 65535 is
required.

Clicking **Install Sliver Server** opens that deployment's detail view
immediately. The same view is available from its managed deployment card. It
shows a progress bar and a read-only installation transcript while the GUI
downloads and verifies the release, creates the operator profile, starts the
service, and checks connectivity. The detail view remains open on success or
failure so the result and any error can be reviewed. The transcript is kept in
bounded memory for the current GUI session; it does not contain operator
profile contents or SSH credentials, and it does not capture the server's
runtime stdout after installation.

After a successful install, the terminal closes to keep the detail view compact.
**View installation output** reopens the transcript while it remains in the
current GUI session. **View server logs**, **View builder logs**, and
**View crackstation logs** display the latest 128 KiB of their managed process
logs in the same read-only terminal and refresh while open. ANSI colors are
rendered in the terminal without showing raw escape codes. **Hide terminal**
closes the view. Logs are available for existing managed deployments as well as
new installs. The Crackstation viewer reads its own log file; status lines
written only to stdout are not captured.

**Edit server config** opens the selected local server's private
`server-root/configs/server.yaml` in a standalone Monaco window. The editor
saves as UTF-8, preserves private file permissions, and refuses to overwrite a
file that changed since it was opened. Sliver reads its server configuration
when the process starts, so restart that server to apply saved changes.

**Keep server running in background** is off by default. When off, the GUI
stops its app scoped deployments on normal quit and reconciles any left by an
abnormal exit at next launch. When on, it installs a user LaunchAgent on macOS
or a user systemd unit on Linux and leaves that service running after the GUI
closes. The manager can start, stop, and remove its own deployments. Removal
preserves the server data directory, which can hold keys, database records, and
other operator data; it removes the owned service definition, binary, and
operator profile only.

## Builder and crackstation

Connect a workspace to the intended server first, then choose **Builder** or
**Crackstation** in Local Manager. The manager binds the request to that
active connection and rechecks it before installation. It generates a separate
operator profile with only `builder` or `crackstation` permission; it does not
change Sliver RPC. The worker starts on the GUI host and must register with the
selected server before the manager reports success. The server may itself be
local or remote. Crackstation also needs a usable hashcat device on the GUI
host; if none is available, registration fails and the manager stops its
process.

For a server owned by Local Manager, profile generation uses the local
server binary and root. For a server owned by Cloud Manager, it uses the
cloud manager's pinned SSH provisioning when the connected endpoint is an IPv4
address and managed SSH is available. For any other remote server, provide SSH
host, port, user, pinned SHA256 host key fingerprint, private key, and the
absolute paths to the remote `sliver-server` executable and its Sliver root.
The remote SSH host needs a POSIX shell; the SSH user must be able to run that
executable against the root directly.
The key is selected through a main process file chooser and retained only in
memory for the current GUI session. Remote setup is tied to the current active
operator configuration; changing connections requires a fresh setup. A server
without usable SSH access cannot receive an automatically provisioned worker
profile.

The worker's private profile is kept in the GUI's local deployment state. The
app verifies that the generated profile belongs to the active server before
starting the worker. It never sends operator profiles or SSH private key bytes
to the renderer. Cloud and Local use a shared sandboxed Deployment preload
with fixed, typed bridges. Local lifecycle operations and SSH setup pass
through validated main process IPC; only the trusted manager window can call
them.

Crackstation identities are retained separately from deployment records, keyed
by the server CA and this machine's host UUID. Removing and reinstalling a
crackstation reuses its restricted identity and credentials, including after
restarting the GUI or changing the server's endpoint or operator login.
Removing a deployment deletes its service, binary, and deployment profile;
it preserves the private identity under `crackstation-identities/` so the
server's existing host ownership remains valid. Only one managed crackstation
deployment may exist for the same host and server.

For an older installation whose local identity was already deleted, an ownership
rejection triggers one recovery attempt through the configured, pinned SSH
connection (or directly for a managed local server). The manager reads the
owner of this exact host UUID, retrieves or reissues a restricted profile under
that name, and retries registration. It does not clear ownership, revoke the
previous identity, or delete tasks and benchmarks. This recovery supports
Sliver's default SQLite database and requires `python3` or `sqlite3` on the
server; other database backends report a recovery error. Normal reinstall with
a retained identity does not require database inspection.

New registration failures are read from the worker's private log during
startup. Known terminal errors, including an ownership rejection or a worker
already running on the host, are shown immediately instead of waiting for the
registration timeout. Earlier log entries are ignored when restarting.

## Verification

`npm run typecheck`, `npm test`, and `npm run build` check the contracts, UI,
preload, process ownership, and services. A disposable macOS live test can run
with `SLIVER_LOCAL_E2E_BINARY` set to a local arm64 `sliver-server` binary and
`SLIVER_LOCAL_CRACKSTATION_E2E_BINARY` set to a local arm64
`sliver-crackstation` binary. It creates an isolated Sliver root and uses a
temporary multiplayer port. Set `SLIVER_LOCAL_E2E_LAUNCHD=1` to exercise the
real macOS LaunchAgent adapter in an interactive GUI session. The Electron
window test (`npm run test:e2e:local`) exercises the Deploy entry points,
in-window Cloud/Local switching, installation feedback, ANSI colors, the
selected server's Monaco config editor, and the sandboxed
renderer in a disposable application profile. This fast window test simulates
the install operation. On macOS, `npm run test:e2e:local-live` runs a separate
disposable Electron test that downloads the current official signed release,
verifies its Minisign signature, starts a real local server, checks RPC, and
confirms progress, output, and the generated server config in the UI. It
requires network access and an interactive macOS session. The test removes its
own service records and app
state; it does not use the operator's saved configurations.
