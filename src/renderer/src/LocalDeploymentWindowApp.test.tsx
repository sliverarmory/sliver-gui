import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useRendererTestEnvironment } from "../../tests/renderer-test-helpers";
import type {
  LocalDeploymentAPI,
  LocalDeploymentInstallProgressSnapshot,
  LocalDeploymentPreflight,
  LocalDeploymentRecord,
  LocalDeploymentSnapshot,
} from "../../shared/local-deployment-contracts";
import { DEFAULT_APPLICATION_SETTINGS_STATE } from "../../shared/application-settings-contracts";
import { LocalDeploymentWindowApp } from "./LocalDeploymentWindowApp";
import { ApplicationLocaleProvider } from "./i18n/ApplicationLocaleProvider";

useRendererTestEnvironment();

const SERVER_ID = "3c18539d-0311-41b8-b5fb-a67302be9181";
const WORKER_ID = "c9e740e7-4397-49cb-ab9a-0f4cb04d8d3d";

const server: LocalDeploymentRecord = {
  id: SERVER_ID,
  kind: "server",
  name: "Local control",
  mode: "app",
  status: "running",
  version: "v1.2.3",
  targetName: null,
  multiplayerPort: 31337,
  createdAt: "2026-12-04T12:00:00.000Z",
  updatedAt: "2026-12-04T12:00:00.000Z",
  lastError: null,
};

const emptySnapshot: LocalDeploymentSnapshot = {
  v: 1,
  revision: 4,
  records: [],
  currentTarget: { status: "none", reason: "Connect to a Sliver server first." },
};

const serverPreflight: LocalDeploymentPreflight = {
  kind: "server",
  hostOs: "darwin",
  hostArch: "arm64",
  eligible: true,
  reason: null,
  activeServer: emptySnapshot.currentTarget,
};

let currentSnapshot: LocalDeploymentSnapshot;
let changedListener: ((snapshot: LocalDeploymentSnapshot) => void) | undefined;
let progressListener: ((snapshot: LocalDeploymentInstallProgressSnapshot) => void) | undefined;
const api: LocalDeploymentAPI = {
  getApplicationSettings: vi.fn(async () => DEFAULT_APPLICATION_SETTINGS_STATE),
  onApplicationSettingsChanged: vi.fn(() => () => undefined),
  openCloudDeploymentWindow: vi.fn(async () => ({ ok: true as const })),
  chooseSshPrivateKey: vi.fn(async () => ({ ok: true as const, value: {
    token: "04c51c93-508c-4ad0-a214-c26b748bc7d8", fileName: "operator-key",
  } })),
  configureRemoteSsh: vi.fn(async () => ({ ok: true as const })),
  snapshot: vi.fn(async () => ({ ok: true as const, value: currentSnapshot })),
  getInstallProgress: vi.fn(async () => ({ ok: true as const, value: { sessions: [] } })),
  getLogs: vi.fn(async () => ({ ok: true as const, value: { text: "Server started\n", truncated: false } })),
  openServerConfig: vi.fn(async () => ({ ok: true as const })),
  preflight: vi.fn(async () => ({ ok: true as const, value: serverPreflight })),
  create: vi.fn(async () => ({ ok: true as const, value: server })),
  start: vi.fn(async () => ({ ok: true as const, value: server })),
  stop: vi.fn(async () => ({ ok: true as const, value: server })),
  remove: vi.fn(async () => ({ ok: true as const, value: currentSnapshot })),
  onChanged: vi.fn((listener) => {
    changedListener = listener;
    return () => { changedListener = undefined; };
  }),
  onInstallProgress: vi.fn((listener) => {
    progressListener = listener;
    return () => { progressListener = undefined; };
  }),
};

beforeEach(() => {
  currentSnapshot = emptySnapshot;
  changedListener = undefined;
  progressListener = undefined;
  for (const method of [api.snapshot, api.preflight, api.chooseSshPrivateKey, api.configureRemoteSsh,
    api.create, api.start, api.stop, api.remove, api.onChanged, api.getInstallProgress, api.getLogs,
    api.openServerConfig, api.onInstallProgress]) {
    vi.mocked(method).mockClear();
  }
  vi.mocked(api.openCloudDeploymentWindow).mockReset().mockResolvedValue({ ok: true });
  vi.mocked(api.snapshot).mockImplementation(async () => ({ ok: true as const, value: currentSnapshot }));
  vi.mocked(api.preflight).mockResolvedValue({ ok: true, value: serverPreflight });
  vi.mocked(api.chooseSshPrivateKey).mockResolvedValue({ ok: true, value: {
    token: "04c51c93-508c-4ad0-a214-c26b748bc7d8", fileName: "operator-key",
  } });
  vi.mocked(api.configureRemoteSsh).mockResolvedValue({ ok: true });
  vi.mocked(api.create).mockResolvedValue({ ok: true, value: server });
  vi.mocked(api.getInstallProgress).mockResolvedValue({ ok: true, value: { sessions: [] } });
  vi.mocked(api.getLogs).mockResolvedValue({ ok: true, value: { text: "Server started\n", truncated: false } });
  vi.mocked(api.openServerConfig).mockResolvedValue({ ok: true });
  vi.mocked(api.start).mockResolvedValue({ ok: true, value: server });
  vi.mocked(api.stop).mockResolvedValue({ ok: true, value: server });
  vi.mocked(api.remove).mockImplementation(async () => ({ ok: true as const, value: currentSnapshot }));
  Object.defineProperty(window, "localDeployment", { configurable: true, value: api });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "localDeployment");
});

describe("LocalDeploymentWindowApp", () => {
  it("switches to Cloud Manager from the title menu without closing the local view", async () => {
    const user = userEvent.setup();
    render(<LocalDeploymentWindowApp />);

    await user.click(await screen.findByRole("button", { name: "Local Manager" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitemradio", { name: "Local Manager" })).toHaveAttribute("aria-checked", "true");
    await user.click(within(menu).getByRole("menuitemradio", { name: "Cloud Manager" }));

    await waitFor(() => expect(api.openCloudDeploymentWindow).toHaveBeenCalledOnce());
    expect(screen.getByRole("heading", { name: "Local Manager" })).toBeInTheDocument();
  });

  it("shows a failure when Cloud Manager cannot open", async () => {
    vi.mocked(api.openCloudDeploymentWindow).mockResolvedValueOnce({ ok: false, error: "Cloud window unavailable" });
    const user = userEvent.setup();
    render(<LocalDeploymentWindowApp />);

    await user.click(await screen.findByRole("button", { name: "Local Manager" }));
    await user.click(within(await screen.findByRole("menu"))
      .getByRole("menuitemradio", { name: "Cloud Manager" }));

    expect(await screen.findByText("Cloud window unavailable")).toBeInTheDocument();
  });

  it("explains Windows support and disables new installations", async () => {
    const platform = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
    try {
      render(<LocalDeploymentWindowApp />);
      expect(await screen.findByText(/not supported on Windows yet/u)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "New Deployment" })).toBeDisabled();
    } finally {
      platform.mockRestore();
    }
  });

  it("localizes the manager's primary controls", async () => {
    render(<ApplicationLocaleProvider language="de"><LocalDeploymentWindowApp /></ApplicationLocaleProvider>);
    expect(await screen.findByRole("heading", { name: "Lokaler Manager" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Neue Bereitstellung" })).toBeInTheDocument();
    expect(document.title).toBe("Lokaler Manager");
  });

  it("uses a scroll shadow for the local deployment viewport", async () => {
    render(<LocalDeploymentWindowApp />);
    await screen.findByRole("button", { name: "New Deployment" });
    expect(screen.getByRole("region", { name: "Local deployment content" }))
      .toHaveAttribute("data-slot", "scroll-shadow");
  });

  it("checks readiness before explicit server installation and separates bind from GUI connection", async () => {
    const user = userEvent.setup();
    vi.mocked(api.create).mockImplementation(async () => {
      currentSnapshot = { ...emptySnapshot, revision: 5, records: [server] };
      return { ok: true, value: server };
    });
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "New Deployment" }));

    const keepRunning = screen.getByRole("checkbox", { name: "Keep server running in background" });
    expect(keepRunning).not.toBeChecked();
    await user.type(screen.getByRole("textbox", { name: "Deployment Name" }), "Local control");
    await user.click(screen.getByRole("button", { name: "Review and check readiness" }));

    expect(api.preflight).toHaveBeenCalledWith({ kind: "server" });
    expect(await screen.findByText("0.0.0.0:31337")).toBeInTheDocument();
    expect(screen.getByText("127.0.0.1:31337")).toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Install Sliver Server" }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      kind: "server", requestId: expect.any(String), expectedRevision: 4,
      name: "Local control", multiplayerPort: 31337, mode: "app",
    })));
    expect(await screen.findByRole("region", { name: "Deployment details" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Back to deployments" })).toBeEnabled());
    expect(screen.queryByRole("log", { name: "Deployment output" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View server logs" })).toBeInTheDocument();
  });

  it("opens installation details immediately and streams progress and output", async () => {
    const user = userEvent.setup();
    let releaseInstall: (() => void) | undefined;
    vi.mocked(api.create).mockImplementation(async () => {
      await new Promise<void>((resolve) => { releaseInstall = resolve; });
      currentSnapshot = { ...emptySnapshot, revision: 5, records: [server] };
      return { ok: true, value: server };
    });
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "New Deployment" }));
    await user.type(screen.getByRole("textbox", { name: "Deployment Name" }), "Local control");
    await user.click(screen.getByRole("button", { name: "Review and check readiness" }));
    await user.click(await screen.findByRole("button", { name: "Install Sliver Server" }));

    const details = screen.getByRole("region", { name: "Deployment details" });
    expect(details).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Install Sliver Server" })).not.toBeInTheDocument();
    expect(within(details).getByRole("button", { name: "Back to deployments" })).toBeDisabled();
    expect(within(details).getByRole("progressbar", { name: "Local control installation progress" }))
      .toHaveAttribute("aria-valuenow", "0");
    expect(within(details).getByRole("log", { name: "Deployment output" })).toHaveTextContent("Waiting for installation output");

    const requestId = vi.mocked(api.create).mock.calls[0]?.[0].requestId;
    expect(requestId).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu);
    act(() => progressListener?.({ sessions: [{
      requestId: requestId!, deploymentId: SERVER_ID, kind: "server", phase: "downloading",
      percent: 25, status: "running", truncated: false,
      chunks: [{ sequence: 1, bytes: new TextEncoder().encode("Downloading release\n") }],
    }] }));

    expect(within(details).getByRole("progressbar", { name: "Local control installation progress" }))
      .toHaveAttribute("aria-valuenow", "25");
    const output = within(details).getByRole("log", { name: "Deployment output" });
    expect(output).toHaveTextContent("Downloading release");
    expect(output.querySelector("input, textarea, [contenteditable='true']")).toBeNull();

    await act(async () => releaseInstall?.());
    await waitFor(() => expect(within(details).getByRole("button", { name: "Back to deployments" })).toBeEnabled());
    expect(details).toBeInTheDocument();
    expect(within(details).queryByRole("log", { name: "Deployment output" })).not.toBeInTheDocument();
    await user.click(within(details).getByRole("button", { name: "View installation output" }));
    expect(within(details).getByRole("log", { name: "Deployment output" })).toHaveTextContent("Downloading release");
    await user.click(within(details).getByRole("button", { name: "View server logs" }));
    await waitFor(() => expect(api.getLogs).toHaveBeenCalledWith({ id: SERVER_ID }));
    expect(within(details).getByRole("log", { name: "Server logs" })).toHaveTextContent("Server started");
    expect(within(details).getByRole("log", { name: "Server logs" })).not.toHaveTextContent("Downloading release");
    await user.click(within(details).getByRole("button", { name: "Hide terminal" }));
    expect(within(details).queryByRole("log")).not.toBeInTheDocument();
    expect(within(details).getByRole("button", { name: "Stop" })).toBeInTheDocument();
  });

  it("opens only the selected server's config in the standalone editor", async () => {
    const user = userEvent.setup();
    currentSnapshot = { ...emptySnapshot, records: [server] };
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "View details" }));
    const details = screen.getByRole("region", { name: "Deployment details" });
    await user.click(within(details).getByRole("button", { name: "Edit server config" }));
    await waitFor(() => expect(api.openServerConfig).toHaveBeenCalledExactlyOnceWith({ id: SERVER_ID }));

    vi.mocked(api.openServerConfig).mockResolvedValueOnce({ ok: false, error: "Server config has not been generated yet" });
    await user.click(within(details).getByRole("button", { name: "Edit server config" }));
    expect(await screen.findByText("Server config has not been generated yet")).toBeInTheDocument();
  });

  it("uses an opaque current-server token for a background worker", async () => {
    const user = userEvent.setup();
    currentSnapshot = {
      ...emptySnapshot,
      currentTarget: { status: "connected", name: "Remote control", endpoint: "c2.example.test:31337", source: "remote" },
    };
    const worker: LocalDeploymentRecord = {
      ...server,
      id: WORKER_ID,
      kind: "builder",
      name: "Local builder",
      mode: "login",
      targetName: "Remote control",
      multiplayerPort: null,
    };
    vi.mocked(api.preflight).mockResolvedValue({ ok: true, value: {
      kind: "builder", hostOs: "darwin", hostArch: "arm64", eligible: true, reason: null,
      activeServer: currentSnapshot.currentTarget, targetToken: "A".repeat(32),
    } });
    vi.mocked(api.create).mockResolvedValue({ ok: true, value: worker });
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "Choose deployment type" }));
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Builder/u }));

    expect(screen.getByText("Remote control · c2.example.test:31337")).toBeInTheDocument();
    expect(screen.getByText("Remote server")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Deployment Name" }), "Local builder");
    await user.click(screen.getByRole("checkbox", { name: "Keep Builder running in background" }));
    await user.click(screen.getByRole("button", { name: "Review and check readiness" }));
    await user.click(await screen.findByRole("button", { name: "Install Builder" }));

    await waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      kind: "builder", requestId: expect.any(String), expectedRevision: 4,
      name: "Local builder", mode: "login", targetToken: "A".repeat(32),
    })));
  });

  it("shows SSH prerequisites and never installs an ineligible worker", async () => {
    const user = userEvent.setup();
    vi.mocked(api.preflight).mockResolvedValue({ ok: true, value: {
      kind: "crackstation", hostOs: "darwin", hostArch: "arm64", eligible: false,
      reason: "SSH access is required to create a restricted worker profile", setupRequired: "ssh",
      activeServer: { status: "connected", name: "Remote control", endpoint: "c2.example.test:31337", source: "remote" },
    } });
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "Choose deployment type" }));
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Crackstation/u }));
    await user.type(screen.getByRole("textbox", { name: "Deployment Name" }), "Local crackstation");
    await user.click(screen.getByRole("button", { name: "Review and check readiness" }));

    expect(await screen.findByRole("status")).toHaveTextContent("SSH access is required");
    expect(screen.queryByRole("button", { name: "Install Crackstation" })).not.toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("sets up pinned SSH access without exposing key bytes, then rechecks the worker target", async () => {
    const user = userEvent.setup();
    const target = { status: "connected", name: "Remote control", endpoint: "c2.example.test:31337", source: "remote" } as const;
    currentSnapshot = { ...emptySnapshot, currentTarget: target };
    vi.mocked(api.preflight)
      .mockResolvedValueOnce({ ok: true, value: {
        kind: "builder", hostOs: "darwin", hostArch: "arm64", eligible: false,
        reason: "SSH access is required", setupRequired: "ssh", activeServer: target,
      } })
      .mockResolvedValueOnce({ ok: true, value: {
        kind: "builder", hostOs: "darwin", hostArch: "arm64", eligible: true,
        reason: null, activeServer: target, targetToken: "B".repeat(32),
      } });
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "Choose deployment type" }));
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Builder/u }));
    await user.type(screen.getByRole("textbox", { name: "Deployment Name" }), "Remote builder");
    await user.click(screen.getByRole("button", { name: "Review and check readiness" }));
    expect(await screen.findByRole("region", { name: "Set up SSH access" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "SSH Host" })).toHaveValue("c2.example.test");

    await user.type(screen.getByRole("textbox", { name: "SSH Username" }), "operator");
    await user.type(screen.getByRole("textbox", { name: "Pinned Host Key Fingerprint" }), `SHA256:${"A".repeat(43)}`);
    await user.type(screen.getByRole("textbox", { name: "Server executable on SSH host" }), "/usr/local/bin/sliver-server");
    await user.type(screen.getByRole("textbox", { name: "Sliver root on SSH host" }), "/var/lib/sliver");
    await user.click(screen.getByRole("button", { name: "Choose Key" }));
    expect(await screen.findByText("operator-key")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Key passphrase (optional)"), "secret phrase");
    await user.click(screen.getByRole("button", { name: "Save SSH access and recheck" }));

    await waitFor(() => expect(api.configureRemoteSsh).toHaveBeenCalledWith({
      sshHost: "c2.example.test", sshPort: 22, sshUser: "operator", hostKeySha256: `SHA256:${"A".repeat(43)}`,
      keyToken: "04c51c93-508c-4ad0-a214-c26b748bc7d8", passphrase: "secret phrase",
      serverExecutable: "/usr/local/bin/sliver-server", serverRoot: "/var/lib/sliver",
    }));
    expect(await screen.findByRole("button", { name: "Install Builder" })).toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue("secret phrase")).not.toBeInTheDocument();
  });

  it("discards a one-shot SSH key token and passphrase after failed setup", async () => {
    const user = userEvent.setup();
    const target = { status: "connected", name: "Remote control", endpoint: "c2.example.test:31337", source: "remote" } as const;
    currentSnapshot = { ...emptySnapshot, currentTarget: target };
    vi.mocked(api.preflight).mockResolvedValue({ ok: true, value: {
      kind: "builder", hostOs: "darwin", hostArch: "arm64", eligible: false,
      reason: "SSH access is required", setupRequired: "ssh", activeServer: target,
    } });
    vi.mocked(api.configureRemoteSsh).mockResolvedValue({ ok: false, error: "SSH setup failed" });
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "Choose deployment type" }));
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Builder/u }));
    await user.type(screen.getByRole("textbox", { name: "Deployment Name" }), "Remote builder");
    await user.click(screen.getByRole("button", { name: "Review and check readiness" }));
    await screen.findByRole("region", { name: "Set up SSH access" });

    await user.type(screen.getByRole("textbox", { name: "SSH Username" }), "operator");
    await user.type(screen.getByRole("textbox", { name: "Pinned Host Key Fingerprint" }), `SHA256:${"A".repeat(43)}`);
    await user.type(screen.getByRole("textbox", { name: "Server executable on SSH host" }), "/usr/local/bin/sliver-server");
    await user.type(screen.getByRole("textbox", { name: "Sliver root on SSH host" }), "/var/lib/sliver");
    await user.click(screen.getByRole("button", { name: "Choose Key" }));
    await screen.findByText("operator-key");
    await user.type(screen.getByLabelText("Key passphrase (optional)"), "secret phrase");
    await user.click(screen.getByRole("button", { name: "Save SSH access and recheck" }));

    expect(await screen.findByText("SSH setup failed")).toBeInTheDocument();
    expect(screen.getByText("No key selected")).toBeInTheDocument();
    expect(screen.getByLabelText("Key passphrase (optional)")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Choose Key" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save SSH access and recheck" }));
    expect(api.configureRemoteSsh).toHaveBeenCalledTimes(1);
  });

  it("keeps lifecycle actions tied to the latest snapshot revision and confirms removal", async () => {
    const user = userEvent.setup();
    currentSnapshot = { ...emptySnapshot, revision: 9, records: [server] };
    render(<LocalDeploymentWindowApp />);
    await screen.findByText("Local control");
    expect(screen.getByText("Local control").closest('[data-slot="card"]'))
      .toHaveTextContent("Listen: 0.0.0.0:31337 · GUI: 127.0.0.1:31337");
    expect(changedListener).toBeTypeOf("function");

    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(api.stop).toHaveBeenCalledWith({ id: SERVER_ID, expectedRevision: 9 }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(api.remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm removal" }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith({ id: SERVER_ID, expectedRevision: 9 }));
  });

  it("opens an existing deployment in the same detail view", async () => {
    const user = userEvent.setup();
    currentSnapshot = { ...emptySnapshot, revision: 9, records: [server] };
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "View details" }));

    const details = screen.getByRole("region", { name: "Deployment details" });
    expect(within(details).getByText("0.0.0.0:31337")).toBeInTheDocument();
    expect(within(details).queryByRole("log")).not.toBeInTheDocument();
    await user.click(within(details).getByRole("button", { name: "View server logs" }));
    expect(await within(details).findByRole("log", { name: "Server logs" })).toHaveTextContent("Server started");
    expect(within(details).getByRole("button", { name: "Stop" })).toBeInTheDocument();
    await user.click(within(details).getByRole("button", { name: "Back to deployments" }));
    expect(screen.getByRole("button", { name: "View details" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View details" }));
    expect(within(screen.getByRole("region", { name: "Deployment details" })).queryByRole("log")).not.toBeInTheDocument();
  });

  it("pauses log polling while the manager is inactive and resumes when shown", async () => {
    const user = userEvent.setup();
    currentSnapshot = { ...emptySnapshot, records: [server] };
    const view = render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "View details" }));
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await user.click(screen.getByRole("button", { name: "View server logs" }));
    await screen.findByText("Server started");
    try {
      view.rerender(<LocalDeploymentWindowApp active={false} />);
      const calls = vi.mocked(api.getLogs).mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
      expect(api.getLogs).toHaveBeenCalledTimes(calls);
      view.rerender(<LocalDeploymentWindowApp active />);
      await waitFor(() => expect(api.getLogs).toHaveBeenCalledTimes(calls + 1));
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(api.getLogs).toHaveBeenCalledTimes(calls + 2);
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });

  it("never displays another deployment's logs while loading a selected worker", async () => {
    const user = userEvent.setup();
    const worker: LocalDeploymentRecord = {
      ...server,
      id: WORKER_ID,
      kind: "builder",
      name: "Local builder",
      targetName: "Remote control",
      multiplayerPort: null,
    };
    currentSnapshot = { ...emptySnapshot, records: [server, worker] };
    let resolveWorker: ((result: Awaited<ReturnType<LocalDeploymentAPI["getLogs"]>>) => void) | undefined;
    vi.mocked(api.getLogs).mockImplementation(({ id }) => id === SERVER_ID
      ? Promise.resolve({ ok: true, value: { text: "Server only log\n", truncated: false } })
      : new Promise((resolve) => { resolveWorker = resolve; }));
    render(<LocalDeploymentWindowApp />);

    const serverCard = (await screen.findByRole("heading", { name: "Local control" })).closest<HTMLElement>('[data-slot="card"]');
    if (!serverCard) throw new Error("Missing server card");
    await user.click(within(serverCard).getByRole("button", { name: "View details" }));
    let details = screen.getByRole("region", { name: "Deployment details" });
    await user.click(within(details).getByRole("button", { name: "View server logs" }));
    expect(await within(details).findByRole("log", { name: "Server logs" })).toHaveTextContent("Server only log");
    await user.click(within(details).getByRole("button", { name: "Back to deployments" }));

    const workerCard = screen.getByRole("heading", { name: "Local builder" }).closest<HTMLElement>('[data-slot="card"]');
    if (!workerCard) throw new Error("Missing worker card");
    await user.click(within(workerCard).getByRole("button", { name: "View details" }));
    details = screen.getByRole("region", { name: "Deployment details" });
    await user.click(within(details).getByRole("button", { name: "View builder logs" }));
    const workerLog = within(details).getByRole("log", { name: "Builder logs" });
    expect(workerLog).not.toHaveTextContent("Server only log");
    expect(workerLog).toHaveTextContent("Loading logs…");

    await act(async () => {
      resolveWorker?.({ ok: true, value: { text: "Builder only log\n", truncated: false } });
    });
    expect(workerLog).toHaveTextContent("Builder only log");
    expect(workerLog).not.toHaveTextContent("Server only log");
  });

  it.each([
    ["builder", "Builder", "View builder logs", "Builder logs"],
    ["crackstation", "Crackstation", "View crackstation logs", "Crackstation logs"],
  ] as const)("shows read-only logs for an existing %s", async (kind, name, viewLogs, logTitle) => {
    const user = userEvent.setup();
    const worker: LocalDeploymentRecord = {
      ...server,
      id: WORKER_ID,
      kind,
      name,
      targetName: "Remote control",
      multiplayerPort: null,
    };
    currentSnapshot = { ...emptySnapshot, records: [worker] };
    vi.mocked(api.getLogs).mockResolvedValue({ ok: true, value: { text: "Worker started\n", truncated: true } });
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "View details" }));

    const details = screen.getByRole("region", { name: "Deployment details" });
    expect(within(details).queryByRole("button", { name: "View server logs" })).not.toBeInTheDocument();
    await user.click(within(details).getByRole("button", { name: viewLogs }));
    await waitFor(() => expect(api.getLogs).toHaveBeenCalledWith({ id: WORKER_ID }));
    const log = within(details).getByRole("log", { name: logTitle });
    expect(log).toHaveTextContent("Worker started");
    expect(log.querySelector("input, textarea, [contenteditable='true']")).toBeNull();
    expect(within(details).getByText("Showing the latest logs.")).toBeInTheDocument();
    await user.click(within(details).getByRole("button", { name: "Hide terminal" }));
    expect(within(details).queryByRole("log")).not.toBeInTheDocument();
  });

  it("keeps installation details and the failure visible when installation fails", async () => {
    const user = userEvent.setup();
    vi.mocked(api.create).mockResolvedValue({ ok: false, error: "Port 31337 is already in use" });
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "New Deployment" }));
    await user.type(screen.getByRole("textbox", { name: "Deployment Name" }), "Local control");
    await user.click(screen.getByRole("button", { name: "Review and check readiness" }));
    await user.click(await screen.findByRole("button", { name: "Install Sliver Server" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Port 31337 is already in use");
    const details = screen.getByRole("region", { name: "Deployment details" });
    expect(within(details).getByRole("log", { name: "Deployment output" })).toBeInTheDocument();
    expect(within(details).getByRole("progressbar", { name: "Local control installation progress" }))
      .toHaveAttribute("aria-valuenow", "0");
    expect(screen.queryByRole("button", { name: "Install Sliver Server" })).not.toBeInTheDocument();
    await user.click(within(details).getByRole("button", { name: "Back to deployments" }));
    expect(screen.getByRole("button", { name: "Review and check readiness" })).toBeInTheDocument();
  });

  it("invalidates an installation review after deployment state changes", async () => {
    const user = userEvent.setup();
    render(<LocalDeploymentWindowApp />);
    await user.click(await screen.findByRole("button", { name: "New Deployment" }));
    await user.type(screen.getByRole("textbox", { name: "Deployment Name" }), "Local control");
    await user.click(screen.getByRole("button", { name: "Review and check readiness" }));
    expect(await screen.findByRole("button", { name: "Install Sliver Server" })).toBeInTheDocument();

    act(() => changedListener?.({ ...emptySnapshot, revision: 5 }));
    expect(screen.queryByRole("button", { name: "Install Sliver Server" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Local deployment state changed");
    expect(api.create).not.toHaveBeenCalled();
  });
});
