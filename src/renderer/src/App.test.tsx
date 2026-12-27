import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { toast } from "@heroui/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { deferred } from "../../tests/renderer-test-helpers";

import { disconnectedSnapshot, SLIVER_PROTOCOL_BASELINE_COMMIT, SLIVER_PROTOCOL_COMPATIBILITY } from "../../shared/contracts";
import {
  DEFAULT_APPLICATION_SETTINGS_STATE,
  type ResolvedApplicationIcon,
} from "../../shared/application-settings-contracts";
import { CONSOLE_WINDOW_OPEN_REQUEST_ERROR } from "../../shared/console-contracts";
import type {
  OperationResult,
  SavedConfigSummary,
  SliverDesktopAPI,
  SliverSnapshot,
} from "../../shared/contracts";
import type { BeaconSummary, SessionSummary, TargetRef } from "../../shared/target-contracts";
import { App, ConnectionMenu, NavigationContent, WindowMenu } from "./App";
import { ApplicationSettingsProvider } from "./components/ApplicationSettingsProvider";
import * as connectionContext from "./components/ConnectionProvider";
import * as credentialsPage from "./pages/CredentialsPage";
import { renderWithApplicationContextMenu as render } from "./application-context-menu-test-utils";
import { navigationShortcuts, shortcutAriaKeyShortcuts } from "./navigation-shortcuts";
import { formatCommandPaletteShortcut, isApplePlatform } from "./components/CommandPaletteShortcut";
import { OPEN_CONSOLE_SHORTCUT } from "./window-shortcuts";

beforeAll(() => {
  vi.stubGlobal("IntersectionObserver", class IntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal("ResizeObserver", class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [],
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "getAnimations");
});

afterEach(() => {
  cleanup();
});

function lootCountResult(total: number) {
  return {
    ok: true as const,
    value: { items: [], page: { limit: 1, total, truncated: total > 1 } },
  };
}

function credentialCountResult(total: number) {
  return {
    ok: true as const,
    value: {
      items: [],
      page: { limit: 1, total, truncated: total > 1 },
      collections: [],
      hashTypes: [],
    },
  };
}

function expectCurrentNavigationRow(row: HTMLElement): void {
  expect(row.querySelector('[aria-current="page"]')).toBeInTheDocument();
}

function installSliverAPI(
  listSavedConfigs: SliverDesktopAPI["listSavedConfigs"],
  initialSnapshot = disconnectedSnapshot(),
  captureSnapshotListener?: (listener: (snapshot: SliverSnapshot) => void) => void,
): SliverDesktopAPI {
  const failedOperation = async () => ({ ok: false as const, error: "Not implemented by this test" });
  const api: SliverDesktopAPI = {
    chatOpen: vi.fn(failedOperation),
    chatListChannels: vi.fn(failedOperation),
    chatListDMs: vi.fn(failedOperation),
    chatGetChannel: vi.fn(failedOperation),
    chatHistory: vi.fn(failedOperation),
    chatSend: vi.fn(failedOperation),
    chatMarkRead: vi.fn(failedOperation),
    chatJoinChannel: vi.fn(failedOperation),
    chatCreateChannel: vi.fn(failedOperation),
    chatUpdateChannel: vi.fn(failedOperation),
    chatPartChannel: vi.fn(failedOperation),
    chatMember: vi.fn(failedOperation),
    chatListBans: vi.fn(failedOperation),
    chatGetPresence: vi.fn(failedOperation),
    chatSetAway: vi.fn(failedOperation),
    chatSearch: vi.fn(failedOperation),
    addDroppedLoot: vi.fn(failedOperation),
    uploadDroppedSessionFile: vi.fn(failedOperation),
    importDroppedWebsiteFiles: vi.fn(failedOperation),
    onSavedConfigsChanged: vi.fn(() => vi.fn()),
    setKeyboardShortcutRecording: vi.fn().mockResolvedValue(undefined),
    chooseConfig: vi.fn(failedOperation),
    chooseReportScreenshotDirectory: vi.fn(failedOperation),
    chooseCertificatePair: vi.fn(failedOperation),
    backgroundTarget: vi.fn(failedOperation),
    cancelBeaconTask: vi.fn(failedOperation),
    cancelTargetOperation: vi.fn(failedOperation),
    connectSavedConfig: vi.fn(failedOperation),
    deleteBuild: vi.fn(failedOperation),
    deleteProfile: vi.fn(failedOperation),
    deleteLoot: vi.fn(failedOperation),
    deleteCredential: vi.fn(failedOperation),
    disconnect: vi.fn(failedOperation),
    downloadBuild: vi.fn(failedOperation),
    downloadLoot: vi.fn(failedOperation),
    exitApp: vi.fn(failedOperation),
    getApplicationSettings: vi.fn().mockResolvedValue(DEFAULT_APPLICATION_SETTINGS_STATE),
    getApplicationIcon: vi.fn().mockResolvedValue("dark"),
    onApplicationIconChanged: vi.fn(() => vi.fn()),
    updateApplicationSettings: vi.fn(async (input) => ({
      ok: true as const,
      value: {
        v: 2 as const,
        revision: input.expectedRevision + 1,
        ...input.settings,
      },
    })),
    getApplicationUpdateState: vi.fn().mockResolvedValue({
      status: "disabled",
      revision: 0,
      currentVersion: "0.1.0",
      disabledReason: "Updates are not under test.",
    }),
    checkForApplicationUpdates: vi.fn(failedOperation),
    restartToApplyApplicationUpdate: vi.fn(failedOperation),
    generate: vi.fn(failedOperation),
    generateFromProfile: vi.fn(failedOperation),
    getBeaconTask: vi.fn(failedOperation),
    getBeaconTaskResponse: vi.fn(failedOperation),
    getLootDetail: vi.fn(failedOperation),
    revealCredentialSecret: vi.fn(failedOperation),
    getTerminalRuntime: vi.fn(failedOperation),
    getSnapshot: vi.fn().mockResolvedValue(initialSnapshot),
    getTargetOperation: vi.fn(failedOperation),
    getExecutionResult: vi.fn(failedOperation),
    readExecutionOutput: vi.fn(failedOperation),
    addExecutionOutputToLoot: vi.fn(failedOperation),
    importConfig: vi.fn(failedOperation),
    listExecutionCatalog: vi.fn(failedOperation),
    listInstalledBofs: vi.fn(failedOperation),
    listDotNetAssemblies: vi.fn(failedOperation),
    listDotNetExecutionHistory: vi.fn(failedOperation),
    clearDotNetExecutionHistory: vi.fn(failedOperation),
    chooseDotNetAssemblyFile: vi.fn(failedOperation),
    chooseBofDirectory: vi.fn(failedOperation),
    chooseBofArgumentFile: vi.fn(failedOperation),
    runBof: vi.fn(failedOperation),
    listBofExecutionHistory: vi.fn(failedOperation),
    clearBofExecutionHistory: vi.fn(failedOperation),
    getBofExecutionResult: vi.fn(failedOperation),
    saveBofOutput: vi.fn(failedOperation),
    addBofOutputToLoot: vi.fn(failedOperation),
    listProcessExecutionHistory: vi.fn(failedOperation),
    clearProcessExecutionHistory: vi.fn(failedOperation),
    listLoot: vi.fn(failedOperation),
    listWebsites: vi.fn(failedOperation),
    getWebsite: vi.fn(failedOperation),
    createWebsite: vi.fn(failedOperation),
    deleteWebsite: vi.fn(failedOperation),
    saveWebsiteText: vi.fn(failedOperation),
    importWebsiteFiles: vi.fn(failedOperation),
    updateWebsiteContentType: vi.fn(failedOperation),
    deleteWebsiteContent: vi.fn(failedOperation),
    getWebsiteContent: vi.fn(failedOperation),
    exportWebsiteContent: vi.fn(failedOperation),
    openWebsiteRenderedPreview: vi.fn(failedOperation),
    stopWebsiteRenderedPreview: vi.fn(failedOperation),
    openWebsiteTextEditor: vi.fn(failedOperation),
    listCredentials: vi.fn(failedOperation),
    previewCrackCredentials: vi.fn(failedOperation),
    executeCrack: vi.fn(failedOperation),
    listCrackJobs: vi.fn(failedOperation),
    getCrackJob: vi.fn(failedOperation),
    controlCrackJob: vi.fn(failedOperation),
    getCrackTop: vi.fn(failedOperation),
    listCrackStations: vi.fn(failedOperation),
    listCrackBenchmarks: vi.fn(failedOperation),
    listCrackFiles: vi.fn(failedOperation),
    selectCrackKeyboardMapping: vi.fn(failedOperation),
    addCrackFile: vi.fn(failedOperation),
    cancelCrackFileUpload: vi.fn(failedOperation),
    removeCrackFile: vi.fn(failedOperation),
    revealCrackResult: vi.fn(failedOperation),
    copyCrackResult: vi.fn(failedOperation),
    onCrackFileUploadProgress: vi.fn(() => vi.fn()),
    onCrackDataChanged: vi.fn(() => vi.fn()),
    listLocalNetworkInterfaces: vi.fn(failedOperation),
    listSavedConfigs,
    listSessionShells: vi.fn(failedOperation),
    listBeaconTasks: vi.fn(failedOperation),
    listTargets: vi.fn(failedOperation),
    listTargetOperations: vi.fn(failedOperation),
    onBeaconTasksInvalidated: vi.fn(() => vi.fn()),
    onSessionShellsChanged: vi.fn(() => vi.fn()),
    onReleaseDownloadChanged: vi.fn(() => vi.fn()),
    onApplicationUpdateChanged: vi.fn(() => vi.fn()),
    onApplicationSettingsChanged: vi.fn(() => vi.fn()),
    onCommandPaletteRequested: vi.fn(() => vi.fn()),
    openStream: vi.fn(),
    openConsoleStream: vi.fn(),
    onOperationChanged: vi.fn(() => vi.fn()),
    onProcessExecutionHistoryChanged: vi.fn(() => vi.fn()),
    onDotNetExecutionHistoryChanged: vi.fn(() => vi.fn()),
    onBofExecutionHistoryChanged: vi.fn(() => vi.fn()),
    onSnapshotChanged: vi.fn((listener: (snapshot: SliverSnapshot) => void) => {
      captureSnapshotListener?.(listener);
      return vi.fn();
    }),
    openInteractionWindow: vi.fn(failedOperation),
    openCloudDeploymentWindow: vi.fn(failedOperation),
    openLocalDeploymentWindow: vi.fn(failedOperation),
    openRdpWindow: vi.fn(failedOperation),
    openTargetRdpWindow: vi.fn(failedOperation),
    copyManagedServerSshCommand: vi.fn(async () => ({ ok: true as const })),
    copyManagedServerPublicIp: vi.fn(async () => ({ ok: true as const })),
    claimInteractionWindow: vi.fn(failedOperation),
    openSessionShellWindow: vi.fn(failedOperation),
    claimSessionShellWindow: vi.fn(failedOperation),
    openSessionPanelWindow: vi.fn(failedOperation),
    claimSessionPanelWindow: vi.fn(failedOperation),
    openConsoleWindow: vi.fn(failedOperation),
    claimConsoleWindow: vi.fn(failedOperation),
    createConsoleTab: vi.fn(failedOperation),
    closeConsoleTab: vi.fn(failedOperation),
    onConsoleNewTabRequested: vi.fn(() => vi.fn()),
    onConsoleCloseTabRequested: vi.fn(() => vi.fn()),
    onConsoleSelectTabRequested: vi.fn(() => vi.fn()),
    onConsoleSettingsRequested: vi.fn(() => vi.fn()),
    openChatWindow: vi.fn(failedOperation),
    openWindow: vi.fn(failedOperation),
    reportScreenshot: vi.fn(failedOperation),
    prepareStopAllJobs: vi.fn(failedOperation),
    prepareStopJob: vi.fn(failedOperation),
    prepareExecutionAction: vi.fn(failedOperation),
    prepareTargetAction: vi.fn(failedOperation),
    prepareBeaconMutation: vi.fn(failedOperation),
    executeBeaconMutation: vi.fn(failedOperation),
    discardBeaconMutation: vi.fn(failedOperation),
    refresh: vi.fn(failedOperation),
    removeSavedConfig: vi.fn(failedOperation),
    saveProfile: vi.fn(failedOperation),
    addLoot: vi.fn(failedOperation),
    renameLoot: vi.fn(failedOperation),
    addCredential: vi.fn(failedOperation),
    copyCredentialSecret: vi.fn(failedOperation),
    clearCredentialClipboard: vi.fn(failedOperation),
    selectTarget: vi.fn(failedOperation),
    setBeaconWatch: vi.fn(failedOperation),
    setStagedBuilds: vi.fn(failedOperation),
    startListener: vi.fn(failedOperation),
    executeStopPlan: vi.fn(failedOperation),
    executeTargetActionPlan: vi.fn(failedOperation),
    executeSessionDestructiveActionPlan: vi.fn(failedOperation),
    prepareSessionDestructiveAction: vi.fn(failedOperation),
    prepareSessionShell: vi.fn(failedOperation),
    runSessionWorkbench: vi.fn(failedOperation),
    openRemoteTextEditor: vi.fn(failedOperation),
    runExecutionRead: vi.fn(failedOperation),
    actOnSessionShell: vi.fn(failedOperation),
    submitTargetOperation: vi.fn(failedOperation),
    executeExecutionPlan: vi.fn(failedOperation),
    discardExecutionPlan: vi.fn(failedOperation),
    saveExecutionResult: vi.fn(failedOperation),
  };

  Object.defineProperty(window, "sliver", {
    configurable: true,
    value: api,
  });
  return api;
}

function paletteTargetSnapshot(): SliverSnapshot {
  const snapshot = disconnectedSnapshot();
  snapshot.connection = {
    managedServer: null,
    status: "connected",
    server: "sliver.example.test:31337",
    operator: "alice",
    configName: "Palette test",
    version: "1.7.6",
    epoch: 7,
    incarnation: 4,
  };
  const identity = {
    hostname: "edge-linux",
    hostId: "host-1",
    username: "alice",
    os: "linux",
    arch: "amd64",
    transport: "mtls" as const,
    remoteAddress: "127.0.0.1:4444",
    activeC2: "mtls://127.0.0.1:4444",
    executable: "/tmp/agent",
    version: "1.7.6",
    locale: "en-US",
    integrity: "High",
    burned: false,
  };
  snapshot.sessions = [{ ...identity, mode: "session", id: "session-palette", name: "payments", liveness: "active" }];
  snapshot.beacons = [{ ...identity, mode: "beacon", id: "beacon-palette", name: "warehouse", checkinStatus: "on-time" }];
  snapshot.domains.sessions = {
    status: "ready", revision: 3, items: snapshot.sessions,
    page: { limit: 500, total: 1, truncated: false },
  };
  snapshot.domains.beacons = {
    status: "ready", revision: 4, items: snapshot.beacons,
    page: { limit: 500, total: 1, truncated: false },
  };
  snapshot.targetContext.selectableTargets = [
    { mode: "session", id: "session-palette", backendEpoch: 7, domainRevision: 3, fingerprint: "a".repeat(64) },
    { mode: "beacon", id: "beacon-palette", backendEpoch: 7, domainRevision: 4, fingerprint: "b".repeat(64) },
  ];
  return snapshot;
}

function selectPaletteTarget(snapshot: SliverSnapshot, target: TargetRef): SliverSnapshot {
  const summary = [...snapshot.domains.sessions.items, ...snapshot.domains.beacons.items]
    .find((candidate) => candidate.mode === target.mode && candidate.id === target.id)!;
  return {
    ...snapshot,
    targetContext: {
      ...snapshot.targetContext,
      status: "selected",
      activeTarget: target,
      activeTargetSummary: summary,
      capabilities: [{ id: "target.ping", available: true }],
    },
  };
}

describe("App command palette targets", () => {
  it("opens and closes the palette without rerendering the underlying credentials page", async () => {
    const user = userEvent.setup();
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), paletteTargetSnapshot());
    vi.mocked(api.listCredentials).mockResolvedValue(credentialCountResult(0));
    const pageRender = vi.spyOn(credentialsPage, "CredentialsPage");
    try {
      render(<App />);
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
      await user.click(within(screen.getByRole("treegrid", { name: "Data navigation" })).getByRole("row", { name: "Credentials" }));
      expect(await screen.findByRole("heading", { name: "Credentials" })).toBeInTheDocument();
      await waitFor(() => {
        expect(api.listCredentials).toHaveBeenCalledWith({ query: "", kind: "all", limit: 100 });
        expect(screen.queryByText("Loading credentials")).not.toBeInTheDocument();
      });
      expect(pageRender).toHaveBeenCalled();
      const grid = screen.getByRole("grid", { name: "Sliver credentials" });
      pageRender.mockClear();
      const trigger = screen.getByRole("button", { name: "Open command palette" });
      await user.click(trigger);
      expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
      expect(pageRender).not.toHaveBeenCalled();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument());
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(pageRender).not.toHaveBeenCalled();
      expect(screen.getByRole("grid", { name: "Sliver credentials" })).toBe(grid);
    } finally {
      cleanup();
      pageRender.mockRestore();
    }
  });

  it.each(["session", "beacon"] as const)("opens a %s workspace by searching its name", async (mode) => {
    const user = userEvent.setup();
    const initial = paletteTargetSnapshot();
    const target = initial.targetContext.selectableTargets.find((candidate) => candidate.mode === mode)!;
    const name = mode === "session" ? "payments" : "warehouse";
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), initial);
    vi.mocked(api.selectTarget).mockResolvedValue({ ok: true, value: selectPaletteTarget(initial, target) });
    vi.mocked(api.listTargetOperations).mockResolvedValue({
      ok: true, value: { items: [], page: { limit: 100, total: 0, truncated: false } },
    });
    vi.mocked(api.listBeaconTasks).mockResolvedValue({
      ok: true, value: { items: [], page: { limit: 100, total: 0, truncated: false } },
    });
    render(<App />);

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    await user.type(await screen.findByRole("searchbox", { name: "Search commands" }), name.toUpperCase());
    const command = await screen.findByRole("menuitem", { name: new RegExp(`^${name}`, "u") });
    if (mode === "session") await user.keyboard("{ArrowDown}{Enter}");
    else await user.click(command);

    await waitFor(() => expect(api.selectTarget).toHaveBeenCalledExactlyOnceWith(target));
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
    if (mode === "session") {
      expect(await screen.findByRole("heading", { name })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Back to live sessions" })).toBeInTheDocument();
    } else {
      const breadcrumbs = await screen.findByRole("navigation", { name: "Beacon workspace breadcrumbs" });
      expect(within(breadcrumbs).getByText(name)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Back to live beacons" })).toBeInTheDocument();
    }
  });

  it("updates target additions, renames, and removals while the palette remains open", async () => {
    const user = userEvent.setup();
    const initial = paletteTargetSnapshot();
    let emitSnapshot: ((snapshot: SliverSnapshot) => void) | undefined;
    installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), initial, (listener) => { emitSnapshot = listener; });
    render(<App />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    expect(await screen.findByRole("menuitem", { name: /^payments/u })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^warehouse/u })).toBeInTheDocument();

    const renamed = { ...initial.sessions[0]!, name: "billing" };
    const added = { ...initial.sessions[0]!, id: "session-added", name: "fulfillment" };
    const next: SliverSnapshot = {
      ...initial,
      sessions: [renamed, added],
      beacons: [],
      domains: {
        ...initial.domains,
        sessions: { ...initial.domains.sessions, revision: 5, items: [renamed, added], page: { limit: 500, total: 2, truncated: false } },
        beacons: { ...initial.domains.beacons, revision: 5, items: [], page: { limit: 500, total: 0, truncated: false } },
      },
      targetContext: {
        ...initial.targetContext,
        selectableTargets: [
          { ...initial.targetContext.selectableTargets[0]!, domainRevision: 5 },
          { ...initial.targetContext.selectableTargets[0]!, id: added.id, domainRevision: 5, fingerprint: "c".repeat(64) },
        ],
      },
    };
    act(() => emitSnapshot?.(next));

    expect(await screen.findByRole("menuitem", { name: /^billing/u })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^fulfillment/u })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /^payments/u })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /^warehouse/u })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox", { name: "Search commands" }), "billing");
    expect(screen.getByRole("menuitem", { name: /^billing/u })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /^fulfillment/u })).not.toBeInTheDocument();
  });

  it.each(["sessions", "beacons"] as const)("keeps a full-inventory hint visible while searching truncated %s", async (domain) => {
    const user = userEvent.setup();
    const initial = paletteTargetSnapshot();
    initial.domains[domain].page = { limit: 500, total: 501, truncated: true };
    let emitSnapshot: ((snapshot: SliverSnapshot) => void) | undefined;
    installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), initial, (listener) => { emitSnapshot = listener; });
    render(<App />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const hint = "More targets are available. Open Sessions or Beacons to search the full inventory.";
    expect(await screen.findByText(hint)).toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "Search commands" }), "absent-target-name");
    expect(await screen.findByText("No commands found.")).toBeInTheDocument();
    expect(screen.getByText(hint)).toBeInTheDocument();

    act(() => emitSnapshot?.({
      ...initial,
      domains: {
        ...initial.domains,
        [domain]: { ...initial.domains[domain], page: { limit: 500, total: 1, truncated: false } },
      },
    }));
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search commands" })).toHaveValue("absent-target-name");
  });

  it.each(["session", "beacon"] as const)("selects the correct %s when session and beacon names and IDs overlap", async (mode) => {
    const user = userEvent.setup();
    const initial = paletteTargetSnapshot();
    initial.sessions[0]!.name = "shared-name";
    initial.beacons[0]!.name = "shared-name";
    initial.sessions[0]!.id = "shared-id";
    initial.beacons[0]!.id = "shared-id";
    initial.targetContext.selectableTargets = initial.targetContext.selectableTargets.map((target) => ({ ...target, id: "shared-id" }));
    const target = initial.targetContext.selectableTargets.find((candidate) => candidate.mode === mode)!;
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), initial);
    vi.mocked(api.selectTarget).mockResolvedValue({ ok: true, value: selectPaletteTarget(initial, target) });
    render(<App />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    await user.type(await screen.findByRole("searchbox", { name: "Search commands" }), "shared-name");

    const commands = screen.getAllByRole("menuitem", { name: /^shared-name/u });
    expect(commands).toHaveLength(2);
    const command = commands.find((item) => new RegExp(mode, "iu").test(item.textContent ?? ""))!;
    expect(command).toBeDefined();
    await user.click(command);
    await waitFor(() => expect(api.selectTarget).toHaveBeenCalledExactlyOnceWith(target));
  });

  it("omits target entries without a current main-issued reference", async () => {
    const user = userEvent.setup();
    const initial = paletteTargetSnapshot();
    initial.targetContext.selectableTargets = [{ ...initial.targetContext.selectableTargets[0]!, backendEpoch: 6 }];
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), initial);
    render(<App />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    await screen.findByRole("dialog", { name: "Command palette" });

    expect(screen.queryByRole("menuitem", { name: /^payments/u })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /^warehouse/u })).not.toBeInTheDocument();
    expect(api.selectTarget).not.toHaveBeenCalled();
  });

  it("removes target entries on disconnect even when the last inventory is retained", async () => {
    const user = userEvent.setup();
    const initial = paletteTargetSnapshot();
    let emitSnapshot: ((snapshot: SliverSnapshot) => void) | undefined;
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), initial, (listener) => { emitSnapshot = listener; });
    render(<App />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    expect(await screen.findByRole("menuitem", { name: /^payments/u })).toBeInTheDocument();

    act(() => emitSnapshot?.({ ...initial, connection: { ...initial.connection, status: "disconnected" } }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("menuitem", { name: /^payments/u })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /^warehouse/u })).not.toBeInTheDocument();
    expect(api.selectTarget).not.toHaveBeenCalled();
  });
});

describe("App startup", () => {
  it("shares history between keyboard shortcuts and palette commands with matching boundaries", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);
    const apple = navigationShortcuts().back.shortcut.startsWith("mod+");
    const backKeys = apple ? "{Meta>}[BracketLeft]{/Meta}" : "{Alt>}{ArrowLeft}{/Alt}";
    const forwardKeys = apple ? "{Meta>}[BracketRight]{/Meta}" : "{Alt>}{ArrowRight}{/Alt}";
    render(<App />);
    await screen.findByRole("heading", { name: "Overview" });

    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const initialPalette = await screen.findByRole("dialog", { name: "Command palette" });
    expect(within(initialPalette).getByRole("menuitem", { name: /^Go back/u })).toHaveAttribute("aria-disabled", "true");
    expect(within(initialPalette).getByRole("menuitem", { name: /^Go forward/u })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("row", { name: "Jobs & listeners" }));
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Settings/u }));
    await screen.findByRole("heading", { name: "Settings" });
    await user.keyboard(backKeys);
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    await user.keyboard(forwardKeys);
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const search = await screen.findByRole("searchbox", { name: "Search commands" });
    await user.keyboard(backKeys);
    expect(screen.getByRole("heading", { name: "Settings", hidden: true })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    await user.type(search, "go back");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const forward = await screen.findByRole("menuitem", { name: /^Go forward/u });
    expect(forward).not.toHaveAttribute("aria-disabled", "true");
    await user.click(forward);
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go forward" })).toBeDisabled();
  });

  it("shares back and forward history across the sidebar and command palette", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);

    render(<App />);

    await screen.findAllByRole("button", { name: "Current server: alice" });
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expectCurrentNavigationRow(screen.getByRole("row", { name: "Overview" }));
    expect(screen.queryByRole("heading", { name: "Jobs & listeners" })).not.toBeInTheDocument();
    const navigation = within(screen.getByRole("navigation", { name: "Window navigation" }));
    const back = navigation.getByRole("button", { name: "Go back" });
    const forward = navigation.getByRole("button", { name: "Go forward" });
    expect(back).toBeDisabled();
    expect(forward).toBeDisabled();

    await user.click(screen.getByRole("row", { name: "Jobs & listeners" }));
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    const overview = within(palette).getByRole("menuitem", { name: /^Overview/u });
    expect(within(palette).getAllByRole("menuitem")[0]).toBe(overview);
    expect(overview).not.toHaveAttribute("aria-disabled", "true");
    await user.click(overview);

    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expectCurrentNavigationRow(screen.getByRole("row", { name: "Overview" }));
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
    expect(back).toBeEnabled();
    expect(forward).toBeDisabled();

    await user.click(back);
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    expectCurrentNavigationRow(screen.getByRole("row", { name: "Jobs & listeners" }));
    expect(forward).toBeEnabled();
    await user.click(forward);
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(forward).toBeDisabled();

    await user.click(back);
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const reopenedPalette = await screen.findByRole("dialog", { name: "Command palette" });
    await user.click(within(reopenedPalette).getByRole("menuitem", { name: /^Settings/u }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(forward).toBeDisabled();
    await user.click(back);
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    await user.click(forward);
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(forward).toBeDisabled();
  });

  it("keeps the window navigation accessible when the sidebar is collapsed", async () => {
    const user = userEvent.setup();
    installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    render(<App />);
    await screen.findByText("No saved configurations");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    const navigation = within(screen.getByRole("navigation", { name: "Window navigation" }));
    await user.click(navigation.getByRole("button", { name: "Collapse sidebar" }));
    expect(navigation.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    expect(navigation.getByRole("button", { name: "Go back" })).toBeVisible();
    expect(navigation.getByRole("button", { name: "Go forward" })).toBeVisible();
    await user.click(navigation.getByRole("button", { name: "Expand sidebar" }));
    expect(navigation.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();
  });

  it("opens the saved configuration selector after a disconnected snapshot and keeps a dismissal closed", async () => {
    const user = userEvent.setup();
    const initialSnapshot = deferred<SliverSnapshot>();
    const initialCatalog = deferred<OperationResult<SavedConfigSummary[]>>();
    const listSavedConfigs = vi.fn()
      .mockReturnValueOnce(initialCatalog.promise)
      .mockResolvedValue({ ok: true, value: [] });
    const api = installSliverAPI(listSavedConfigs);
    vi.mocked(api.getSnapshot).mockReturnValue(initialSnapshot.promise);

    render(<App />);

    expect(document.querySelector('[data-slot="modal-backdrop"]')).not.toBeInTheDocument();
    await act(async () => { initialSnapshot.resolve(disconnectedSnapshot()); });
    expect(screen.getByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();
    expect(screen.getByText("Finding configurations")).toBeInTheDocument();
    expect(listSavedConfigs).toHaveBeenCalledOnce();

    window.dispatchEvent(new Event("focus"));
    expect(listSavedConfigs).toHaveBeenCalledOnce();

    initialCatalog.resolve({ ok: true, value: [] });
    await screen.findByText("No saved configurations");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });

    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(listSavedConfigs).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    expect(screen.queryByText("Connect an operator configuration")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
  });

  it("refreshes an open selector when the saved-config directory changes", async () => {
    const config: SavedConfigSummary = {
      id: "46a72a10-a9ad-43ac-9db4-d108a0065e1c",
      fileName: "new-operator.cfg",
      displayName: "New operator",
      operator: "alice",
      lhost: "sliver.example.test",
      lport: 31337,
      transport: "mtls",
      modifiedAt: "2026-08-09T12:00:00.000Z",
      origin: "preexisting",
      removal: "detach",
      availability: "available",
    };
    const initialCatalog = deferred<OperationResult<SavedConfigSummary[]>>();
    const listSavedConfigs = vi.fn()
      .mockReturnValueOnce(initialCatalog.promise)
      .mockResolvedValue({ ok: true, value: [config] });
    const api = installSliverAPI(listSavedConfigs);
    let notifyChanged: (() => void) | undefined;
    vi.mocked(api.onSavedConfigsChanged).mockImplementation((listener) => {
      notifyChanged = listener;
      return vi.fn();
    });

    render(<App />);
    expect(listSavedConfigs).toHaveBeenCalledOnce();
    await screen.findByRole("dialog", { name: "Saved configurations" });
    act(() => { notifyChanged?.(); notifyChanged?.(); notifyChanged?.(); });
    expect(listSavedConfigs).toHaveBeenCalledOnce();

    initialCatalog.resolve({ ok: true, value: [] });
    expect(await screen.findByRole("option", { name: /alice/i })).toBeInTheDocument();
    expect(listSavedConfigs).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();
  });

  it("subscribes only while the selector is open and scans when it reopens", async () => {
    const user = userEvent.setup();
    const listSavedConfigs = vi.fn().mockResolvedValue({ ok: true, value: [] });
    const api = installSliverAPI(listSavedConfigs);
    const unsubscribe = vi.fn();
    vi.mocked(api.onSavedConfigsChanged).mockReturnValue(unsubscribe);

    render(<App />);
    await screen.findByText("No saved configurations");
    expect(api.onSavedConfigsChanged).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(unsubscribe).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(listSavedConfigs).toHaveBeenCalledTimes(2));
    expect(api.onSavedConfigsChanged).toHaveBeenCalledTimes(2);
  });

  it("refreshes the first manually opened selector after inheriting a connection", async () => {
    const user = userEvent.setup();
    const connected = disconnectedSnapshot();
    connected.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
    };
    let catalog: SavedConfigSummary[] = [];
    const listSavedConfigs = vi.fn(async () => ({ ok: true as const, value: catalog }));
    const api = installSliverAPI(listSavedConfigs, connected);

    render(<App />);
    await screen.findAllByRole("button", { name: "Current server: alice" });
    expect(listSavedConfigs).toHaveBeenCalledOnce();
    expect(api.onSavedConfigsChanged).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();

    catalog = [{
      id: "46a72a10-a9ad-43ac-9db4-d108a0065e1c",
      fileName: "new-operator.cfg",
      displayName: "New operator",
      operator: "new-operator",
      lhost: "new.example.test",
      lport: 31337,
      transport: "mtls",
      modifiedAt: "2026-08-09T12:00:00.000Z",
      origin: "preexisting",
      removal: "detach",
      availability: "available",
    }];
    await user.click(screen.getAllByRole("button", { name: "Current server: alice" })[0]!);
    await user.click(await screen.findByRole("menuitem", { name: "Switch config" }));

    expect(await screen.findByRole("option", { name: /new-operator/u })).toBeInTheDocument();
    expect(listSavedConfigs).toHaveBeenCalledTimes(2);
    expect(api.onSavedConfigsChanged).toHaveBeenCalledOnce();
  });

  it("opens the app-wide command palette and immediately adopts its saved shortcut", async () => {
    const user = userEvent.setup();
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    let requestCommandPalette: (() => void) | undefined;
    vi.mocked(api.onCommandPaletteRequested).mockImplementation((listener) => {
      requestCommandPalette = listener;
      return vi.fn();
    });
    render(<App />);

    await screen.findByText("No saved configurations");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => requestCommandPalette?.());

    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Settings/u }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Keyboard Shortcuts" }));
    await user.click(screen.getByRole("button", { name: "Change shortcut for Open command palette" }));
    await user.keyboard("{Control>}{Shift>}p{/Shift}{/Control}");

    expect(screen.getByLabelText(/(?:Command|Ctrl) \+ Shift \+ P/u)).toBeInTheDocument();
    act(() => requestCommandPalette?.());
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
  });

  it("offers Cloud Manager by default and opens its window from the command palette", async () => {
    const user = userEvent.setup();
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    vi.mocked(api.openCloudDeploymentWindow).mockResolvedValue({ ok: true });
    let requestCommandPalette: (() => void) | undefined;
    vi.mocked(api.onCommandPaletteRequested).mockImplementation((listener) => {
      requestCommandPalette = listener;
      return vi.fn();
    });
    render(<App />);

    await screen.findByText("No saved configurations");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => requestCommandPalette?.());

    const overview = await screen.findByRole("menuitem", { name: /^Overview/u });
    expect(overview).not.toHaveAttribute("aria-disabled", "true");
    expect(overview).toHaveTextContent("Current");
    const cloudDeployment = await screen.findByRole("menuitem", { name: /Cloud Manager/u });
    expect(cloudDeployment).not.toHaveAttribute("aria-disabled", "true");
    await user.click(cloudDeployment);

    await waitFor(() => expect(api.openCloudDeploymentWindow).toHaveBeenCalledOnce());
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
    });
  });

  it("finds Remote Desktop by RDP and opens its standalone window while disconnected", async () => {
    const user = userEvent.setup();
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    vi.mocked(api.openRdpWindow).mockResolvedValue({ ok: true });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const command = await screen.findByRole("menuitem", { name: /^Remote Desktop/u });
    expect(command).not.toHaveAttribute("aria-disabled", "true");
    await user.type(screen.getByRole("searchbox", { name: "Search commands" }), "rdp");
    const matchingCommand = await screen.findByRole("menuitem", { name: /^Remote Desktop/u });
    expect(matchingCommand).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("menuitem", { name: /Cloud Manager/u })).not.toBeInTheDocument();
    await user.click(matchingCommand);

    await waitFor(() => expect(api.openRdpWindow).toHaveBeenCalledExactlyOnceWith());
    expect(api.chooseConfig).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
  });

  it("reports Remote Desktop launch failures without exposing rejected IPC details", async () => {
    const user = userEvent.setup();
    const danger = vi.spyOn(toast, "danger");
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    vi.mocked(api.openRdpWindow)
      .mockResolvedValueOnce({ ok: false, error: "Remote Desktop settings could not be loaded safely." })
      .mockRejectedValueOnce(new Error("private runtime path /Users/operator/.sliver-client/gui/rdp.json"));
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Remote Desktop/u }));
    await waitFor(() => expect(danger).toHaveBeenCalledWith("Could not open Remote Desktop", {
      description: "Remote Desktop settings could not be loaded safely.",
    }));

    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Remote Desktop/u }));
    await waitFor(() => expect(danger).toHaveBeenLastCalledWith("Could not open Remote Desktop", {
      description: "The Remote Desktop window could not be opened. Try again.",
    }));
    expect(api.openRdpWindow).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(danger.mock.calls)).not.toContain("/Users/operator");
  });

  it("captures all open windows from the command palette while disconnected", async () => {
    const user = userEvent.setup();
    const success = vi.spyOn(toast, "success");
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    vi.mocked(api.reportScreenshot).mockResolvedValue({
      ok: true,
      value: {
        directory: "/Users/operator/Desktop",
        files: ["/Users/operator/Desktop/report-1.png", "/Users/operator/Desktop/report-2.png"],
      },
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const command = await screen.findByRole("menuitem", { name: /^Report Screenshot/u });
    expect(command).not.toHaveAttribute("aria-disabled", "true");
    expect(within(command).getByLabelText(formatCommandPaletteShortcut("mod+alt+s"))).toBeInTheDocument();
    await user.click(command);

    await waitFor(() => expect(api.reportScreenshot).toHaveBeenCalledExactlyOnceWith());
    await waitFor(() => expect(success).toHaveBeenCalledWith("Report screenshots saved", {
      description: "Saved 2 windows to /Users/operator/Desktop.",
    }));
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
    success.mockRestore();
  });

  it("reports screenshot failures from the command palette", async () => {
    const user = userEvent.setup();
    const danger = vi.spyOn(toast, "danger");
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    vi.mocked(api.reportScreenshot)
      .mockResolvedValueOnce({ ok: false, error: "Screenshot folder is not writable." })
      .mockRejectedValueOnce(new Error("Capture failed."));
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Report Screenshot/u }));
    await waitFor(() => expect(danger).toHaveBeenCalledWith("Could not capture screenshots", {
      description: "Screenshot folder is not writable.",
    }));

    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Report Screenshot/u }));
    await waitFor(() => expect(danger).toHaveBeenCalledWith("Could not capture screenshots", {
      description: "Capture failed.",
    }));
    expect(api.reportScreenshot).toHaveBeenCalledTimes(2);
    danger.mockRestore();
  });

  it("removes stale opaque config IDs when a catalog refresh fails", async () => {
    const config: SavedConfigSummary = {
      id: "46a72a10-a9ad-43ac-9db4-d108a0065e1c",
      fileName: "operator.cfg",
      displayName: "Production",
      operator: "alice",
      lhost: "sliver.example.test",
      lport: 31337,
      transport: "mtls",
      modifiedAt: "2026-08-09T12:00:00.000Z",
      origin: "preexisting",
      removal: "detach",
      availability: "available",
    };
    const listSavedConfigs = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: [config] })
      .mockResolvedValueOnce({ ok: false, error: "Catalog refresh failed" });
    installSliverAPI(listSavedConfigs);

    render(<App />);

    expect(await screen.findByRole("option", { name: /alice/i })).toBeInTheDocument();
    window.dispatchEvent(new Event("focus"));
    expect(await screen.findByText("Couldn't load configurations")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /alice/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();
  });

  it("runs a trailing catalog scan after an import overlaps a focus refresh", async () => {
    const user = userEvent.setup();
    const initialConfig: SavedConfigSummary = {
      id: "46a72a10-a9ad-43ac-9db4-d108a0065e1c",
      fileName: "operator.cfg",
      displayName: "Production",
      operator: "alice",
      lhost: "sliver.example.test",
      lport: 31337,
      transport: "mtls",
      modifiedAt: "2026-08-09T12:00:00.000Z",
      origin: "preexisting",
      removal: "detach",
      availability: "available",
    };
    const importedConfig: SavedConfigSummary = {
      ...initialConfig,
      id: "fe346126-d70e-42a7-91b8-53081903014f",
      fileName: "imported.cfg",
      displayName: "Imported lab",
      operator: "bob",
      origin: "imported",
      removal: "detach",
    };
    const freshImportedConfig = {
      ...importedConfig,
      id: "59507a02-030f-4aa5-b01f-ad895458f58d",
    };
    const focusCatalog = deferred<OperationResult<SavedConfigSummary[]>>();
    const listSavedConfigs = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: [initialConfig] })
      .mockReturnValueOnce(focusCatalog.promise)
      .mockResolvedValueOnce({ ok: true, value: [freshImportedConfig] });
    const api = installSliverAPI(listSavedConfigs);
    vi.mocked(api.importConfig).mockResolvedValue({ ok: true, value: importedConfig });
    vi.mocked(api.connectSavedConfig).mockResolvedValue({ ok: false, error: "Connection not needed for this test" });

    render(<App />);

    expect(await screen.findByRole("option", { name: /alice/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import file" }));
    await user.type(screen.getByRole("textbox", { name: "Local configuration name" }), "Imported lab");
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(listSavedConfigs).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Choose file and import" }));
    await waitFor(() => expect(api.importConfig).toHaveBeenCalledWith({ displayName: "Imported lab" }));
    expect(listSavedConfigs).toHaveBeenCalledTimes(2);

    focusCatalog.resolve({ ok: true, value: [initialConfig] });
    expect(await screen.findByRole("option", { name: /bob/i })).toBeInTheDocument();
    expect(listSavedConfigs).toHaveBeenCalledTimes(3);
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(api.connectSavedConfig).toHaveBeenCalledWith(freshImportedConfig.id));
  });

  it.each(["response", "event"] as const)(
    "never mounts the startup selector for an inherited connection delivered by %s",
    async (delivery) => {
      const initialResponse = deferred<SliverSnapshot>();
      let emitSnapshot: ((snapshot: SliverSnapshot) => void) | undefined;
      const api = installSliverAPI(
        vi.fn().mockResolvedValue({ ok: true, value: [] }),
        disconnectedSnapshot(),
        (listener) => { emitSnapshot = listener; },
      );
      vi.mocked(api.getSnapshot).mockReturnValue(initialResponse.promise);
      render(<App />);

      expect(document.querySelector('[data-slot="modal-backdrop"]')).not.toBeInTheDocument();
      await act(async () => {});
      expect(document.querySelector('[data-slot="modal-backdrop"]')).not.toBeInTheDocument();

      const connected = disconnectedSnapshot();
      connected.connection = {
        status: "connected",
        managedServer: null,
        operator: "inherited-operator",
        server: "current.example.test:31337",
      };
      await act(async () => {
        if (delivery === "response") initialResponse.resolve(connected);
        else emitSnapshot?.(connected);
      });
      expect(screen.getAllByRole("button", { name: "Current server: inherited-operator" })).not.toHaveLength(0);
      expect(document.querySelector('[data-slot="modal-backdrop"]')).not.toBeInTheDocument();

      if (delivery === "event") {
        await act(async () => { initialResponse.resolve(disconnectedSnapshot()); });
        expect(document.querySelector('[data-slot="modal-backdrop"]')).not.toBeInTheDocument();
      }
      expect(api.onSavedConfigsChanged).not.toHaveBeenCalled();
    },
  );

  it("keeps connection recovery available when the initial snapshot lookup fails", async () => {
    const initialResponse = deferred<SliverSnapshot>();
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    vi.mocked(api.getSnapshot).mockReturnValue(initialResponse.promise);
    render(<App />);

    expect(document.querySelector('[data-slot="modal-backdrop"]')).not.toBeInTheDocument();
    await act(async () => { initialResponse.reject(new Error("Snapshot lookup failed")); });

    expect(screen.getByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open file" })).toBeEnabled();
  });

  it.each(["event", "rejection"] as const)(
    "preserves manual selector dismissal before a delayed startup %s",
    async (delivery) => {
      const user = userEvent.setup();
      const initialResponse = deferred<SliverSnapshot>();
      let emitSnapshot: ((snapshot: SliverSnapshot) => void) | undefined;
      const api = installSliverAPI(
        vi.fn().mockResolvedValue({ ok: true, value: [] }),
        disconnectedSnapshot(),
        (listener) => { emitSnapshot = listener; },
      );
      vi.mocked(api.getSnapshot).mockReturnValue(initialResponse.promise);
      render(<App />);
      if (delivery === "event") {
        const connecting = disconnectedSnapshot();
        connecting.connection.status = "connecting";
        await act(async () => { initialResponse.resolve(connecting); });
      }

      await user.click(screen.getByRole("button", { name: "Connect" }));
      const selector = await screen.findByRole("dialog", { name: "Saved configurations" });
      await user.click(within(selector).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());

      await act(async () => {
        if (delivery === "event") emitSnapshot?.(disconnectedSnapshot());
        else initialResponse.reject(new Error("Snapshot lookup failed"));
      });
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    },
  );

  it.each(["response", "event", "rejection"] as const)(
    "preserves manual Settings navigation before a delayed startup %s",
    async (delivery) => {
      const user = userEvent.setup();
      const initialResponse = deferred<SliverSnapshot>();
      let emitSnapshot: ((snapshot: SliverSnapshot) => void) | undefined;
      const api = installSliverAPI(
        vi.fn().mockResolvedValue({ ok: true, value: [] }),
        disconnectedSnapshot(),
        (listener) => { emitSnapshot = listener; },
      );
      vi.mocked(api.getSnapshot).mockReturnValue(initialResponse.promise);
      render(<App />);
      if (delivery === "event") {
        const connecting = disconnectedSnapshot();
        connecting.connection.status = "connecting";
        await act(async () => { initialResponse.resolve(connecting); });
      }

      await user.click(screen.getByRole("button", { name: "Open command palette" }));
      const palette = await screen.findByRole("dialog", { name: "Command palette" });
      await user.click(within(palette).getByRole("menuitem", { name: /^Settings/u }));
      expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();

      await act(async () => {
        if (delivery === "response") initialResponse.resolve(disconnectedSnapshot());
        else if (delivery === "event") emitSnapshot?.(disconnectedSnapshot());
        else initialResponse.reject(new Error("Snapshot lookup failed"));
      });
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    },
  );

  it("does not replace a newer connection event with the initial snapshot response", async () => {
    const initialResponse = deferred<SliverSnapshot>();
    let emitSnapshot: ((snapshot: SliverSnapshot) => void) | undefined;
    const api = installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      disconnectedSnapshot(),
      (listener) => { emitSnapshot = listener; },
    );
    vi.mocked(api.getSnapshot).mockReturnValue(initialResponse.promise);
    render(<App />);

    const connected = disconnectedSnapshot();
    connected.connection = {
      status: "connected",
      managedServer: { deploymentId: "deployment-1", provider: "aws", name: "Managed lab" },
      operator: "new-operator",
      server: "current.example.test:31337",
    };
    act(() => { emitSnapshot?.(connected); });
    expect(await screen.findAllByRole("button", { name: "Current server: new-operator" })).not.toHaveLength(0);

    await act(async () => { initialResponse.resolve(disconnectedSnapshot()); });
    expect(screen.getAllByRole("button", { name: "Current server: new-operator" })).not.toHaveLength(0);
  });

  it.each(["chooseConfig", "connectSavedConfig", "disconnect", "refresh"] as const)(
    "preserves newer connection metadata when a delayed %s response arrives",
    async (operation) => {
      const user = userEvent.setup();
      const snapshot = disconnectedSnapshot();
      snapshot.connection = {
        status: "connected",
        managedServer: { deploymentId: "deployment-1", provider: "aws", name: "Managed lab" },
        operator: "alice",
        server: "current.example.test:31337",
        incarnation: 4,
      };
      const config: SavedConfigSummary = {
        id: "saved-config",
        fileName: "operator.cfg",
        displayName: "Managed lab",
        operator: "alice",
        lhost: "current.example.test",
        lport: 31337,
        transport: "mtls",
        modifiedAt: "2026-09-16T12:00:00.000Z",
        origin: "preexisting",
        removal: "detach",
        availability: "available",
      };
      let emitSnapshot: ((next: SliverSnapshot) => void) | undefined;
      const api = installSliverAPI(
        vi.fn().mockResolvedValue({ ok: true, value: [config] }),
        snapshot,
        (listener) => { emitSnapshot = listener; },
      );
      let requestCommandPalette: (() => void) | undefined;
      vi.mocked(api.onCommandPaletteRequested).mockImplementation((listener) => {
        requestCommandPalette = listener;
        return vi.fn();
      });
      const response = deferred<OperationResult<SliverSnapshot>>();
      vi.mocked(api[operation]).mockReturnValue(response.promise);
      const provider = vi.spyOn(connectionContext, "ConnectionProvider");

      try {
        render(<App />);
        await waitFor(() => {
          expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
          expect(provider.mock.calls.at(-1)?.[0].connection?.managedServer).toEqual(snapshot.connection.managedServer);
        });

        if (operation === "refresh") {
          act(() => requestCommandPalette?.());
          await user.click(await screen.findByRole("menuitem", { name: /Refresh server/u }));
        } else {
          await user.click(screen.getAllByRole("button", { name: "Current server: alice" })[0]!);
          await user.click(await screen.findByRole("menuitem", {
            name: operation === "disconnect" ? "Disconnect" : "Switch config",
          }));
          if (operation !== "disconnect") {
            await user.click(await screen.findByRole("button", {
              name: operation === "chooseConfig" ? "Open file" : "Connect",
            }));
          }
        }
        await waitFor(() => expect(api[operation]).toHaveBeenCalledOnce());

        const newer: SliverSnapshot = {
          ...snapshot,
          connection: {
            ...snapshot.connection,
            managedServer: operation === "disconnect"
              ? { deploymentId: "deployment-2", provider: "azure", name: "New connection" }
              : null,
            incarnation: operation === "disconnect" ? 5 : 4,
          },
        };
        act(() => { emitSnapshot?.(newer); });
        await act(async () => {
          response.resolve({ ok: true, value: operation === "disconnect" ? disconnectedSnapshot() : snapshot });
        });

        expect(provider.mock.calls.at(-1)?.[0].connection).toEqual(newer.connection);
      } finally {
        provider.mockRestore();
      }
    },
  );

  it("keeps an operationally degraded backend usable without showing a compatibility notice", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "degraded",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.6.0",
      error: "Compiler inventory refresh failed",
    };
    installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);

    render(<App />);

    await screen.findAllByRole("button", { name: "Current server: alice" });
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Server version mismatch" })).not.toBeInTheDocument();
    expect(screen.queryByText("Backend degraded")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
    const header = document.querySelector<HTMLElement>(".app-header");
    if (!header) throw new Error("Application header is missing");
    expect(within(header).queryByRole("button", { name: "Switch config" })).not.toBeInTheDocument();
    expect(within(header).queryByRole("button", { name: "Disconnect" })).not.toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Current server: alice" })[0]!);
    await user.click(await screen.findByRole("menuitem", { name: "Switch config" }));
    expect(await screen.findByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();
  });

  it("shows a mismatched-server notice once per connection epoch and keeps it dismissed on same-epoch updates", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    const mismatchReason = "Sliver 1.8.0 is outside the compatible 1.7.x version series and may be incompatible with this client";
    snapshot.connection = {
      managedServer: null,
      status: "degraded",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.8.0",
      epoch: 41,
      error: mismatchReason,
      capabilities: {
        compatibility: "degraded",
        baselineCommit: SLIVER_PROTOCOL_BASELINE_COMMIT,
        serverVersion: "1.8.0",
        reason: mismatchReason,
        currentSlice: {
          jobs: true,
          listeners: true,
          generation: true,
          builds: true,
          profiles: true,
          events: true,
          targets: true,
          tasks: true,
        },
      },
    };
    let emitSnapshot: ((next: SliverSnapshot) => void) | undefined;
    installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      snapshot,
      (listener) => {
        emitSnapshot = listener;
      },
    );
    render(<App />);

    const dialog = await screen.findByRole("dialog", { name: "Server version mismatch" });
    expect(dialog.querySelector('[data-slot="modal-body"]')).toHaveClass("flex", "flex-col", "gap-3");
    expect(within(dialog).getByText("1.8.0")).toBeInTheDocument();
    expect(within(dialog).getByText(SLIVER_PROTOCOL_COMPATIBILITY.series)).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(SLIVER_PROTOCOL_BASELINE_COMMIT.slice(0, 12));
    expect(dialog).toHaveTextContent(mismatchReason);
    expect(dialog).not.toHaveTextContent("Current M0 features remain available");
    const header = document.querySelector<HTMLElement>(".app-header");
    if (!header) throw new Error("Application header is missing");
    expect(within(header).queryByText("Backend degraded")).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Server version mismatch" })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: "Refresh server state" })).not.toBeInTheDocument();

    if (!emitSnapshot) throw new Error("Snapshot listener was not installed");
    act(() => {
      emitSnapshot?.({
        ...snapshot,
        connection: { ...snapshot.connection, status: "reconnecting" },
      });
    });
    expect(screen.queryByRole("dialog", { name: "Server version mismatch" })).not.toBeInTheDocument();

    act(() => {
      emitSnapshot?.({
        ...snapshot,
        connection: { ...snapshot.connection, epoch: 42 },
      });
    });
    expect(await screen.findByRole("dialog", { name: "Server version mismatch" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Server version mismatch" })).not.toBeInTheDocument();
    });
  });

  it("disconnects the active backend from the current-server menu", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);
    vi.mocked(api.disconnect).mockResolvedValue({ ok: true, value: disconnectedSnapshot() });

    render(<App />);

    await screen.findAllByRole("button", { name: "Current server: alice" });
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });

    await user.click(screen.getAllByRole("button", { name: "Current server: alice" })[0]!);
    await user.click(await screen.findByRole("menuitem", { name: "Disconnect" }));

    await waitFor(() => expect(api.disconnect).toHaveBeenCalledOnce());
    expect(await screen.findByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();
    expect(screen.queryByText("Connect an operator configuration")).not.toBeInTheDocument();
  });

  it("opens the active server console from its button and advertised shortcut without config arguments", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
      incarnation: 9,
    };
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);
    vi.mocked(api.openConsoleWindow).mockResolvedValue({ ok: true });

    render(<App />);
    await screen.findAllByRole("button", { name: "Current server: alice" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "New window options" })).toBeInTheDocument();
    const consoleButton = screen.getByRole("button", { name: "Open Sliver console" });
    expect(consoleButton).toBeEnabled();
    expect(consoleButton).toHaveAttribute("aria-keyshortcuts", shortcutAriaKeyShortcuts(OPEN_CONSOLE_SHORTCUT));
    await user.hover(consoleButton);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Open console for the active server");
    expect(within(tooltip).getByLabelText(/(?:Command|Ctrl) \+ T/u)).toBeInTheDocument();
    await user.click(consoleButton);

    expect(api.openConsoleWindow).toHaveBeenCalledExactlyOnceWith();
    vi.mocked(api.openConsoleWindow).mockClear();
    await user.keyboard(isApplePlatform() ? "{Meta>}t{/Meta}" : "{Control>}t{/Control}");
    expect(api.openConsoleWindow).toHaveBeenCalledExactlyOnceWith();
  });

  it("leaves the console shortcut inactive while disconnected", async () => {
    const user = userEvent.setup();
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }));
    render(<App />);
    await screen.findByText("No saved configurations");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Open Sliver console" })).toBeDisabled();
    await user.keyboard(isApplePlatform() ? "{Meta>}t{/Meta}" : "{Control>}t{/Control}");
    expect(api.openConsoleWindow).not.toHaveBeenCalled();
  });

  it("does not expose an IPC exception when opening a console fails", async () => {
    const user = userEvent.setup();
    const danger = vi.spyOn(toast, "danger");
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
      incarnation: 9,
    };
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);
    const privateFailure = "spawn failed for /Users/operator/.sliver-client/configs/production.cfg";
    vi.mocked(api.openConsoleWindow).mockRejectedValue(new Error(privateFailure));

    render(<App />);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Open Sliver console" }));

    await waitFor(() => expect(danger).toHaveBeenCalledWith("Could not open Sliver console", {
      description: CONSOLE_WINDOW_OPEN_REQUEST_ERROR,
    }));
    expect(danger).not.toHaveBeenCalledWith("Could not open Sliver console", {
      description: expect.stringContaining(privateFailure),
    });
  });

  it("keeps the saved configuration selector closed across a delayed connecting snapshot", async () => {
    const connected = disconnectedSnapshot();
    connected.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    let emitSnapshot: ((next: SliverSnapshot) => void) | undefined;
    installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      connected,
      (listener) => { emitSnapshot = listener; },
    );

    render(<App />);

    await screen.findAllByRole("button", { name: "Current server: alice" });
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
    if (!emitSnapshot) throw new Error("Snapshot listener was not installed");

    act(() => {
      emitSnapshot?.({
        ...connected,
        connection: { ...connected.connection, status: "connecting" },
      });
    });
    expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();

    act(() => { emitSnapshot?.(connected); });
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
  });

  it("reopens the saved configuration selector when connecting ends disconnected", async () => {
    const connected = disconnectedSnapshot();
    connected.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    let emitSnapshot: ((next: SliverSnapshot) => void) | undefined;
    installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      connected,
      (listener) => { emitSnapshot = listener; },
    );

    render(<App />);

    await screen.findAllByRole("button", { name: "Current server: alice" });
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
    if (!emitSnapshot) throw new Error("Snapshot listener was not installed");

    act(() => {
      emitSnapshot?.({
        ...connected,
        connection: { ...connected.connection, status: "connecting" },
      });
    });
    expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();

    act(() => { emitSnapshot?.(disconnectedSnapshot()); });
    expect(await screen.findByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();
  });

  it("keeps a manually opened saved configuration selector across usable health changes", async () => {
    const user = userEvent.setup();
    const connected = disconnectedSnapshot();
    connected.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    let emitSnapshot: ((next: SliverSnapshot) => void) | undefined;
    installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      connected,
      (listener) => { emitSnapshot = listener; },
    );

    render(<App />);

    await screen.findAllByRole("button", { name: "Current server: alice" });
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
    if (!emitSnapshot) throw new Error("Snapshot listener was not installed");
    await user.click(screen.getAllByRole("button", { name: "Current server: alice" })[0]!);
    await user.click(await screen.findByRole("menuitem", { name: "Switch config" }));
    expect(await screen.findByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();

    act(() => {
      emitSnapshot?.({
        ...connected,
        connection: { ...connected.connection, status: "degraded", error: "Compiler refresh failed" },
      });
    });
    expect(screen.getByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();

    act(() => {
      emitSnapshot?.({
        ...connected,
        connection: { ...connected.connection, status: "reconnecting", error: "Event stream retrying" },
      });
    });
    expect(screen.getByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();
  });

  it("closes a manually opened saved configuration selector when connecting succeeds", async () => {
    const user = userEvent.setup();
    const connected = disconnectedSnapshot();
    connected.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    let emitSnapshot: ((next: SliverSnapshot) => void) | undefined;
    installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      connected,
      (listener) => { emitSnapshot = listener; },
    );

    render(<App />);

    await screen.findAllByRole("button", { name: "Current server: alice" });
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
    if (!emitSnapshot) throw new Error("Snapshot listener was not installed");
    await user.click(screen.getAllByRole("button", { name: "Current server: alice" })[0]!);
    await user.click(await screen.findByRole("menuitem", { name: "Switch config" }));
    expect(await screen.findByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();

    act(() => {
      emitSnapshot?.({
        ...connected,
        connection: { ...connected.connection, status: "connecting" },
      });
    });
    expect(screen.getByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();

    act(() => { emitSnapshot?.(connected); });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
  });
});

describe("Current server menu", () => {
  it("opens the application Settings surface from the footer menu", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);

    render(<App />);

    const trigger = await screen.findByRole("button", { name: "Current server: alice" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument();
    });
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "Settings" }));

    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("radiogroup", { name: "Color theme" })).toBeInTheDocument();
    const transparency = screen.getByRole("switch", { name: "Disable window transparency" });
    expect(transparency).not.toBeChecked();
    await user.click(transparency);
    expect(transparency).toBeChecked();
    const icons = within(screen.getByRole("radiogroup", { name: "App icon" }));
    await user.click(icons.getByRole("radio", { name: "Passion" }));
    await user.click(within(screen.getByRole("radiogroup", { name: "Color theme" }))
      .getByRole("radio", { name: "Light" }));

    expect(icons.getByRole("radio", { name: "Passion" })).toHaveAttribute("aria-checked", "true");
    expect(transparency).toBeChecked();
  });

  it("opens from the server summary and orders application and server actions nearest the trigger", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "m0-manual-verification",
      configName: "M0 manual verification",
      version: "1.7.6",
    };
    const onSwitchConfig = vi.fn();
    const onDisconnect = vi.fn();
    const onExitApp = vi.fn();
    const onSettings = vi.fn();

    render(
      <ConnectionMenu
        snapshot={snapshot}
        onDisconnect={onDisconnect}
        onExitApp={onExitApp}
        onSettings={onSettings}
        onSwitchConfig={onSwitchConfig}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Current server: m0-manual-verification" });
    expect(trigger.querySelectorAll('[data-sidebar="label"]')).toHaveLength(1);
    const menuIcon = trigger.querySelector(".connection-summary__menu-icon");
    expect(menuIcon).not.toHaveAttribute("data-sidebar");
    expect(menuIcon).toHaveClass("ms-auto");
    expect(screen.queryByRole("menuitem", { name: "Switch config" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Disconnect" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Exit app" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Settings" })).not.toBeInTheDocument();

    await user.click(trigger);
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Exit app",
      "Disconnect",
      "Switch config",
      "Settings",
    ]);
    for (const label of ["Exit app", "Disconnect"]) {
      const item = screen.getByRole("menuitem", { name: label });
      expect(item).toHaveClass("menu-item--danger");
      expect(item.querySelector("svg")).toHaveClass("text-danger");
    }
    await user.click(await screen.findByRole("menuitem", { name: "Switch config" }));
    expect(onSwitchConfig).toHaveBeenCalledOnce();
    expect(onDisconnect).not.toHaveBeenCalled();
    expect(onExitApp).not.toHaveBeenCalled();
    expect(onSettings).not.toHaveBeenCalled();

    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "Disconnect" }));
    expect(onDisconnect).toHaveBeenCalledOnce();

    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "Settings" }));
    expect(onSettings).toHaveBeenCalledOnce();

    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "Exit app" }));
    expect(onExitApp).toHaveBeenCalledOnce();
  });

  it("keeps application settings and exit available while offline", async () => {
    const user = userEvent.setup();
    const onSettings = vi.fn();
    render(
      <ConnectionMenu
        snapshot={disconnectedSnapshot()}
        onDisconnect={vi.fn()}
        onExitApp={vi.fn()}
        onSettings={onSettings}
        onSwitchConfig={vi.fn()}
      />,
    );

    expect(screen.getByText("Offline")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Application menu, offline" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Exit app",
      "Switch config",
      "Settings",
    ]);
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));
    expect(onSettings).toHaveBeenCalledOnce();
  });
});

describe("Sidebar navigation", () => {
  function renderNavigation(open: boolean, icon?: ResolvedApplicationIcon, eva = false) {
    const onViewChange = vi.fn();
    const navigation = (
      <Sidebar.Provider collapsible="icon" open={open}>
        <Sidebar className="app-sidebar">
          <NavigationContent
            eva={eva}
            snapshot={disconnectedSnapshot()}
            view="operations"
            onDisconnect={vi.fn()}
            onExitApp={vi.fn()}
            onSettings={vi.fn()}
            onSwitchConfig={vi.fn()}
            onViewChange={onViewChange}
          />
        </Sidebar>
      </Sidebar.Provider>
    );
    render(
      icon ? <ApplicationSettingsProvider api={{
        getApplicationSettings: async () => DEFAULT_APPLICATION_SETTINGS_STATE,
        onApplicationSettingsChanged: () => () => {},
        getApplicationIcon: async () => icon,
        onApplicationIconChanged: () => () => {},
      }}>{navigation}</ApplicationSettingsProvider> : navigation,
    );
    return onViewChange;
  }

  it.each([true, false])("places an available Overview first while disconnected (expanded=%s)", async (open) => {
    const user = userEvent.setup();
    const onViewChange = renderNavigation(open);

    const menus = screen.getAllByRole("treegrid");
    expect(menus.map((menu) => menu.getAttribute("aria-label"))).toEqual([
      "Overview navigation",
      "Operational navigation",
      "Interact navigation",
      "Data navigation",
    ]);
    const overview = within(menus[0]!).getByRole("row", { name: "Overview" });
    expect(overview).not.toHaveAttribute("aria-disabled", "true");
    await user.click(overview);
    expect(onViewChange).toHaveBeenCalledExactlyOnceWith("overview");
  });

  it("opens the loot and credential stores from the shared Data navigation", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      epoch: 7,
      incarnation: 3,
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);
    vi.mocked(api.listLoot).mockResolvedValue({
      ok: true,
      value: { items: [], page: { limit: 100, total: 0, truncated: false } },
    });
    vi.mocked(api.listCredentials).mockResolvedValue({
      ok: true,
      value: {
        items: [],
        page: { limit: 100, total: 0, truncated: false },
        collections: [],
        hashTypes: [],
      },
    });

    render(<App />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    const data = screen.getByRole("treegrid", { name: "Data navigation" });
    await user.click(within(data).getByRole("row", { name: "Loot" }));
    expect(await screen.findByRole("heading", { name: "Loot" })).toBeInTheDocument();
    await waitFor(() => {
      expect(api.listLoot).toHaveBeenCalledWith({ fileType: "all", limit: 1 });
      expect(api.listLoot).toHaveBeenCalledWith({ fileType: "all", limit: 100 });
    });

    await user.click(within(data).getByRole("row", { name: "Credentials" }));
    expect(await screen.findByRole("heading", { name: "Credentials" })).toBeInTheDocument();
    await waitFor(() => {
      expect(api.listCredentials).toHaveBeenCalledWith({ kind: "all", limit: 1 });
      expect(api.listCredentials).toHaveBeenCalledWith({ query: "", kind: "all", limit: 100 });
    });
  });

  it("switches Jobs & listeners tabs while preserving history and command palette access", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null, status: "connected", epoch: 7, incarnation: 3,
      server: "sliver.example.test:31337", operator: "alice", configName: "Production", version: "1.7.6",
    };
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), snapshot);
    vi.mocked(api.listWebsites).mockResolvedValue({
      ok: true, value: { items: [], page: { limit: 100, total: 0, truncated: false } },
    });
    render(<App />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    const infrastructure = within(screen.getByRole("treegrid", { name: "Operational navigation" }));
    expect(infrastructure.queryByRole("row", { name: "Websites" })).not.toBeInTheDocument();
    await user.click(infrastructure.getByRole("row", { name: "Jobs & listeners" }));
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Websites$/u })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Jobs & listeners" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Websites" })).toHaveAttribute("aria-selected", "false");
    await user.click(screen.getByRole("tab", { name: "Websites" }));
    expect(await screen.findByRole("heading", { name: /^Websites$/u, level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Websites" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Jobs & listeners" })).toHaveAttribute("aria-selected", "false");
    expectCurrentNavigationRow(infrastructure.getByRole("row", { name: "Jobs & listeners" }));
    await waitFor(() => expect(api.listWebsites).toHaveBeenCalled());

    const navigation = within(screen.getByRole("navigation", { name: "Window navigation" }));
    await user.click(navigation.getByRole("button", { name: "Go back" }));
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Jobs & listeners" })).toHaveAttribute("aria-selected", "true");
    await user.click(navigation.getByRole("button", { name: "Go forward" }));
    expect(await screen.findByRole("heading", { name: /^Websites$/u, level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Websites" })).toHaveAttribute("aria-selected", "true");
    expectCurrentNavigationRow(infrastructure.getByRole("row", { name: "Jobs & listeners" }));

    await user.click(screen.getByRole("tab", { name: "Jobs & listeners" }));
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Jobs & listeners" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowRight}{Enter}");
    expect(await screen.findByRole("heading", { name: /^Websites$/u, level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Websites" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("tab", { name: "Jobs & listeners" }));
    expect(await screen.findByRole("heading", { name: "Jobs & listeners" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open command palette" }));
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    await user.click(within(palette).getByRole("menuitem", { name: /^Websites/u }));
    expect(await screen.findByRole("heading", { name: /^Websites$/u, level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Websites" })).toHaveAttribute("aria-selected", "true");
    expectCurrentNavigationRow(infrastructure.getByRole("row", { name: "Jobs & listeners" }));
  });

  it("shows the unfiltered credential total and refreshes it after stream recovery", async () => {
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      epoch: 7,
      incarnation: 3,
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
    };
    snapshot.eventStream = { status: "connected", attempt: 1 };
    let publishSnapshot!: (next: SliverSnapshot) => void;
    const api = installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      snapshot,
      (listener) => { publishSnapshot = listener; },
    );
    let total = 4;
    vi.mocked(api.listCredentials).mockImplementation(async () => credentialCountResult(total));

    render(<App />);
    const credentialRow = () => within(screen.getByRole("treegrid", { name: "Data navigation", hidden: true }))
      .getByRole("row", { name: "Credentials", hidden: true });
    await waitFor(() => expect(within(credentialRow()).getByText("4")).toBeInTheDocument());
    expect(api.listCredentials).toHaveBeenCalledWith({ kind: "all", limit: 1 });

    total = 0;
    act(() => publishSnapshot({ ...snapshot, eventStream: { status: "retrying", attempt: 2 } }));
    await waitFor(() => expect(credentialRow().querySelector(".sidebar__menu-chip")).toBeNull());

    total = 6;
    act(() => publishSnapshot({ ...snapshot, eventStream: { status: "connected", attempt: 2 } }));
    await waitFor(() => expect(within(credentialRow()).getByText("6")).toBeInTheDocument());

    act(() => publishSnapshot(disconnectedSnapshot()));
    expect(credentialRow().querySelector(".sidebar__menu-chip")).toBeNull();
  });

  it("clears the credential count on connection switch and ignores an old in-flight result", async () => {
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      epoch: 7,
      incarnation: 3,
      server: "first.example.test:31337",
      operator: "alice",
      configName: "First",
    };
    let publishSnapshot!: (next: SliverSnapshot) => void;
    const api = installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      snapshot,
      (listener) => { publishSnapshot = listener; },
    );
    const oldRequest = deferred<ReturnType<typeof credentialCountResult>>();
    const newRequest = deferred<ReturnType<typeof credentialCountResult>>();
    vi.mocked(api.listCredentials)
      .mockResolvedValueOnce(credentialCountResult(4))
      .mockReturnValueOnce(oldRequest.promise)
      .mockReturnValueOnce(newRequest.promise);

    render(<App />);
    const credentialRow = () => within(screen.getByRole("treegrid", { name: "Data navigation", hidden: true }))
      .getByRole("row", { name: "Credentials", hidden: true });
    await waitFor(() => expect(within(credentialRow()).getByText("4")).toBeInTheDocument());

    act(() => publishSnapshot({ ...snapshot, eventStream: { status: "retrying", attempt: 2 } }));
    await waitFor(() => expect(api.listCredentials).toHaveBeenCalledTimes(2));

    act(() => publishSnapshot({
      ...snapshot,
      connection: { ...snapshot.connection, epoch: 8, incarnation: 4, server: "second.example.test:31337", configName: "Second" },
    }));
    await waitFor(() => expect(api.listCredentials).toHaveBeenCalledTimes(3));
    expect(credentialRow().querySelector(".sidebar__menu-chip")).toBeNull();

    await act(async () => { newRequest.resolve(credentialCountResult(7)); });
    await waitFor(() => expect(within(credentialRow()).getByText("7")).toBeInTheDocument());
    await act(async () => { oldRequest.resolve(credentialCountResult(99)); });
    expect(within(credentialRow()).getByText("7")).toBeInTheDocument();
    expect(within(credentialRow()).queryByText("99")).not.toBeInTheDocument();
  });

  it("shows the unfiltered loot total and refreshes it for loot events and stream recovery", async () => {
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      epoch: 7,
      incarnation: 3,
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
    };
    snapshot.eventStream = { status: "connected", attempt: 1 };
    let publishSnapshot!: (next: SliverSnapshot) => void;
    const api = installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      snapshot,
      (listener) => { publishSnapshot = listener; },
    );
    let total = 4;
    vi.mocked(api.listLoot).mockImplementation(async () => lootCountResult(total));

    render(<App />);
    const lootRow = () => within(screen.getByRole("treegrid", { name: "Data navigation", hidden: true }))
      .getByRole("row", { name: "Loot", hidden: true });
    await waitFor(() => expect(within(lootRow()).getByText("4")).toBeInTheDocument());
    expect(api.listLoot).toHaveBeenCalledWith({ fileType: "all", limit: 1 });

    total = 5;
    const added = {
      ...snapshot,
      recentEvents: [{ id: "loot-1", type: "loot-added", at: "2026-09-23T12:00:00.000Z", message: "Loot added", isError: false }],
    };
    act(() => publishSnapshot(added));
    await waitFor(() => expect(within(lootRow()).getByText("5")).toBeInTheDocument());

    total = 0;
    const removed = {
      ...added,
      recentEvents: [{ id: "loot-2", type: "loot-removed", at: "2026-09-23T12:01:00.000Z", message: "Loot removed", isError: false }],
    };
    act(() => publishSnapshot(removed));
    await waitFor(() => expect(within(lootRow()).queryByText("5")).not.toBeInTheDocument());
    expect(lootRow().querySelector(".sidebar__menu-chip")).toBeNull();

    act(() => publishSnapshot({ ...removed, eventStream: { status: "retrying", attempt: 2 } }));
    total = 6;
    act(() => publishSnapshot({ ...removed, eventStream: { status: "connected", attempt: 2 } }));
    await waitFor(() => expect(within(lootRow()).getByText("6")).toBeInTheDocument());

    act(() => publishSnapshot(disconnectedSnapshot()));
    expect(lootRow().querySelector(".sidebar__menu-chip")).toBeNull();
  });

  it("clears the loot count on connection switch and ignores an old in-flight result", async () => {
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      epoch: 7,
      incarnation: 3,
      server: "first.example.test:31337",
      operator: "alice",
      configName: "First",
    };
    let publishSnapshot!: (next: SliverSnapshot) => void;
    const api = installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      snapshot,
      (listener) => { publishSnapshot = listener; },
    );
    const oldRequest = deferred<ReturnType<typeof lootCountResult>>();
    const newRequest = deferred<ReturnType<typeof lootCountResult>>();
    vi.mocked(api.listLoot)
      .mockResolvedValueOnce(lootCountResult(4))
      .mockReturnValueOnce(oldRequest.promise)
      .mockReturnValueOnce(newRequest.promise);

    render(<App />);
    const lootRow = () => within(screen.getByRole("treegrid", { name: "Data navigation", hidden: true }))
      .getByRole("row", { name: "Loot", hidden: true });
    await waitFor(() => expect(within(lootRow()).getByText("4")).toBeInTheDocument());

    act(() => publishSnapshot({
      ...snapshot,
      recentEvents: [{ id: "loot-1", type: "loot-added", at: "2026-09-23T12:00:00.000Z", message: "Loot added", isError: false }],
    }));
    await waitFor(() => expect(api.listLoot).toHaveBeenCalledTimes(2));

    act(() => publishSnapshot({
      ...snapshot,
      connection: { ...snapshot.connection, epoch: 8, incarnation: 4, server: "second.example.test:31337", configName: "Second" },
    }));
    await waitFor(() => expect(api.listLoot).toHaveBeenCalledTimes(3));
    expect(lootRow().querySelector(".sidebar__menu-chip")).toBeNull();

    await act(async () => { newRequest.resolve(lootCountResult(7)); });
    await waitFor(() => expect(within(lootRow()).getByText("7")).toBeInTheDocument());
    await act(async () => { oldRequest.resolve(lootCountResult(99)); });
    expect(within(lootRow()).getByText("7")).toBeInTheDocument();
    expect(within(lootRow()).queryByText("99")).not.toBeInTheDocument();
  });

  it.each([
    ["dark", "icon1a-dark.png"],
    ["light", "icon1a-light.png"],
    ["passion", "passion.png"],
  ] as const)("shows the native %s icon (%s) in the Classic sidebar", async (icon, fileName) => {
    renderNavigation(true, icon);

    const image = document.querySelector<HTMLImageElement>(".brand-mark__image");
    expect(image).not.toBeNull();
    await waitFor(() => expect(image).toHaveAttribute("src", expect.stringContaining(fileName)));
    expect(image).toHaveAttribute("alt", "");
    expect(image).toHaveAttribute("draggable", "false");
  });

  it("shows the Eva sidebar wordmark without a brand icon", () => {
    renderNavigation(true, "light", true);
    const masthead = document.querySelector(".eva-masthead");
    expect(masthead).toHaveTextContent("Sliver Desktop");
    expect(masthead?.querySelector("img")).toBeNull();
  });

  it("shows labels as tooltips only while collapsed and keeps disabled items inactive", async () => {
    const user = userEvent.setup();
    const onViewChange = renderNavigation(false);
    const generateItem = screen.getByRole("row", { name: "Generate" });

    expect(generateItem).toHaveAttribute("aria-disabled", "true");
    for (const label of ["Generate", "Sessions", "Beacons"]) {
      const row = screen.getByRole("row", { name: label });
      await user.hover(row);
      expect(await screen.findByRole("tooltip", {}, { timeout: 2_000 })).toHaveTextContent(label);
      await user.unhover(row);
    }

    await user.click(generateItem);
    expect(onViewChange).not.toHaveBeenCalled();

    cleanup();
    renderNavigation(true);
    const expandedItem = screen.getByRole("row", { name: "Generate" });
    await user.hover(expandedItem);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("keeps interaction and stored operator data in distinct desktop sidebar sections", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    snapshot.domains.sessions.page = { limit: 500, total: 501, truncated: true };
    snapshot.domains.beacons.page = { limit: 500, total: 702, truncated: true };
    const onViewChange = vi.fn();

    render(
      <Sidebar.Provider collapsible="icon" open>
        <Sidebar className="app-sidebar">
          <NavigationContent
            snapshot={snapshot}
            lootCount={19}
            credentialCount={27}
            view="operations"
            onDisconnect={vi.fn()}
            onExitApp={vi.fn()}
            onSettings={vi.fn()}
            onSwitchConfig={vi.fn()}
            onViewChange={onViewChange}
          />
        </Sidebar>
      </Sidebar.Provider>,
    );

    const infrastructure = screen.getByRole("treegrid", { name: "Operational navigation" });
    const interact = screen.getByRole("treegrid", { name: "Interact navigation" });
    const data = screen.getByRole("treegrid", { name: "Data navigation" });
    expect(within(infrastructure).getAllByRole("row").map((row) => row.getAttribute("aria-label"))).toEqual([
      "Generate",
      "Builds & profiles",
      "Jobs & listeners",
    ]);
    expect(within(infrastructure).queryByRole("row", { name: "Sessions" })).not.toBeInTheDocument();
    expect(within(infrastructure).queryByRole("row", { name: "Beacons" })).not.toBeInTheDocument();
    expect(within(infrastructure).queryByRole("row", { name: "Loot" })).not.toBeInTheDocument();
    const sessionsItem = within(interact).getByRole("row", { name: "Sessions" });
    const beaconsItem = within(interact).getByRole("row", { name: "Beacons" });
    expect(sessionsItem).toBeInTheDocument();
    expect(beaconsItem).toBeInTheDocument();
    expect(within(sessionsItem).getByText("501")).toBeInTheDocument();
    expect(within(beaconsItem).getByText("702")).toBeInTheDocument();
    expect(screen.getByText("Interact")).toBeInTheDocument();
    const lootItem = within(data).getByRole("row", { name: "Loot" });
    expect(within(lootItem).getByText("19")).toBeInTheDocument();
    expect(within(within(data).getByRole("row", { name: "Credentials" })).getByText("27")).toBeInTheDocument();
    expect(within(data).queryByRole("row", { name: "Sessions" })).not.toBeInTheDocument();
    expect(screen.getByText("Data")).toBeInTheDocument();

    await user.click(sessionsItem);
    expect(onViewChange).toHaveBeenCalledWith("sessions");
    await user.click(beaconsItem);
    expect(onViewChange).toHaveBeenCalledWith("beacons");
    await user.click(lootItem);
    expect(onViewChange).toHaveBeenCalledWith("loot");
    await user.click(within(data).getByRole("row", { name: "Credentials" }));
    expect(onViewChange).toHaveBeenCalledWith("credentials");
  });

  it("keeps Sessions current while an exact row opens the dedicated session workspace", async () => {
    const user = userEvent.setup();
    const session: SessionSummary = {
      mode: "session",
      id: "session-1",
      name: "payments",
      hostname: "prod-mac",
      hostId: "host-1",
      username: "alice",
      os: "darwin",
      arch: "arm64",
      transport: "mtls",
      remoteAddress: "127.0.0.1:4444",
      activeC2: "mtls://127.0.0.1:4444",
      executable: "/tmp/agent",
      version: "1.7.6",
      locale: "en-US",
      integrity: "High",
      burned: false,
      pid: 4001,
      liveness: "active",
    };
    const ref: TargetRef = {
      mode: "session",
      id: session.id,
      backendEpoch: 7,
      domainRevision: 3,
      fingerprint: "a".repeat(64),
    };
    const initial = disconnectedSnapshot();
    initial.connection = {
      managedServer: null,
      status: "connected",
      server: "127.0.0.1:53137",
      operator: "alice",
      configName: "M2 test",
      version: "1.7.6",
      epoch: 7,
      incarnation: 4,
    };
    initial.sessions = [session];
    initial.domains.sessions = {
      status: "ready",
      revision: 3,
      items: [session],
      page: { limit: 500, total: 1, truncated: false },
    };
    initial.targetContext.selectableTargets = [ref];
    const selected: SliverSnapshot = {
      ...initial,
      targetContext: {
        status: "selected",
        activeTarget: ref,
        activeTargetSummary: session,
        selectableTargets: [ref],
        capabilities: [
          { id: "target.ping", available: true },
          { id: "target.rename", available: true },
          { id: "target.environment.write", available: true },
          { id: "target.terminate", available: true },
          { id: "session.close", available: true },
        ],
        beaconWatch: false,
      },
    };
    let emitSnapshot: ((next: SliverSnapshot) => void) | undefined;
    const api = installSliverAPI(
      vi.fn().mockResolvedValue({ ok: true, value: [] }),
      initial,
      (listener) => {
        emitSnapshot = listener;
      },
    );
    vi.mocked(api.selectTarget).mockResolvedValue({ ok: true, value: selected });
    vi.mocked(api.listTargetOperations).mockResolvedValue({
      ok: true,
      value: { items: [], page: { limit: 100, total: 0, truncated: false } },
    });

    render(<App />);

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    const interact = screen.getByRole("treegrid", { name: "Interact navigation" });
    await user.click(within(interact).getByRole("row", { name: "Sessions" }));
    await user.click(await screen.findByRole("row", { name: /payments/i }));

    expect(await screen.findByRole("heading", { name: "payments" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Live sessions" })).not.toBeInTheDocument();
    expectCurrentNavigationRow(within(interact).getByRole("row", { name: "Sessions" }));

    const replacementRef = { ...ref, fingerprint: "b".repeat(64) };
    await act(async () => {
      emitSnapshot?.({
        ...selected,
        targetContext: {
          ...selected.targetContext,
          activeTarget: replacementRef,
          selectableTargets: [replacementRef],
        },
      });
    });
    expect(await screen.findByRole("heading", { name: "Session workspace unavailable" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to live sessions" }));
    expect(await screen.findByRole("heading", { name: "Live sessions" })).toBeInTheDocument();
  });

  it("opens a beacon's Interact button in its dedicated async task workspace and returns to the table", async () => {
    const user = userEvent.setup();
    const beacon: BeaconSummary = {
      mode: "beacon",
      id: "beacon-1",
      name: "warehouse",
      hostname: "edge-linux",
      hostId: "host-2",
      username: "bob",
      os: "linux",
      arch: "amd64",
      transport: "mtls",
      remoteAddress: "127.0.0.1:4444",
      activeC2: "mtls://127.0.0.1:4444",
      executable: "/tmp/agent",
      version: "1.7.6",
      locale: "en-US",
      integrity: "High",
      burned: false,
      pid: 4002,
      checkinStatus: "on-time",
      nextCheckinAt: "2026-08-09T20:02:00.000Z",
      intervalMs: 8_000,
      jitterMs: 0,
    };
    const ref: TargetRef = {
      mode: "beacon",
      id: beacon.id,
      backendEpoch: 7,
      domainRevision: 4,
      fingerprint: "b".repeat(64),
    };
    const initial = disconnectedSnapshot();
    initial.connection = {
      managedServer: null,
      status: "connected",
      server: "127.0.0.1:53137",
      operator: "alice",
      configName: "M2 test",
      version: "1.7.6",
      epoch: 7,
      incarnation: 4,
    };
    initial.beacons = [beacon];
    initial.domains.beacons = {
      status: "ready",
      revision: 4,
      items: [beacon],
      page: { limit: 500, total: 1, truncated: false },
    };
    initial.targetContext.selectableTargets = [ref];
    const selected: SliverSnapshot = {
      ...initial,
      targetContext: {
        status: "selected",
        activeTarget: ref,
        activeTargetSummary: beacon,
        selectableTargets: [ref],
        capabilities: [
          { id: "target.task.execute", available: true },
          { id: "target.terminate", available: true },
          { id: "beacon.remove", available: true },
          { id: "beacon.tasks.read", available: true },
          { id: "beacon.tasks.cancel", available: true },
        ],
        beaconWatch: false,
      },
    };
    const api = installSliverAPI(vi.fn().mockResolvedValue({ ok: true, value: [] }), initial);
    vi.mocked(api.selectTarget).mockResolvedValue({ ok: true, value: selected });
    vi.mocked(api.listTargetOperations).mockResolvedValue({
      ok: true,
      value: { items: [], page: { limit: 100, total: 0, truncated: false } },
    });
    vi.mocked(api.listBeaconTasks).mockResolvedValue({
      ok: true,
      value: { items: [], page: { limit: 100, total: 0, truncated: false } },
    });

    render(<App />);

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Saved configurations" })).not.toBeInTheDocument());
    const interact = screen.getByRole("treegrid", { name: "Interact navigation" });
    await user.click(within(interact).getByRole("row", { name: "Beacons" }));
    const beaconsTable = await screen.findByRole("grid", { name: "Sliver beacons" });
    const inventoryFrame = beaconsTable.closest('[aria-labelledby="target-inventory-heading"]')!.parentElement!;
    expect(within(inventoryFrame).queryByRole("complementary")).not.toBeInTheDocument();
    await user.click(within(beaconsTable).getByRole("button", { name: "Interact with warehouse" }));

    const breadcrumbs = await screen.findByRole("navigation", { name: "Beacon workspace breadcrumbs" });
    expect(within(breadcrumbs).getByText("Beacons")).toBeInTheDocument();
    expect(within(breadcrumbs).getByText("warehouse")).toBeInTheDocument();
    const workspaceNavigation = breadcrumbs.closest("header")!;
    expect(workspaceNavigation).toHaveAttribute("aria-label", "Beacon workspace navigation");
    expect(within(workspaceNavigation).getByRole("button", { name: "Back to live beacons" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Async task workspace" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Task output" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Task queue" })).toHaveAttribute("aria-selected", "false");
    expect(api.selectTarget).toHaveBeenCalledWith(ref);
    expect(screen.queryByRole("grid", { name: "Sliver beacons" })).not.toBeInTheDocument();
    expectCurrentNavigationRow(within(interact).getByRole("row", { name: "Beacons" }));

    await user.click(screen.getByRole("button", { name: "Back to live beacons" }));
    expect(await screen.findByRole("heading", { name: "Live beacons" })).toBeInTheDocument();
    const restoredTable = screen.getByRole("grid", { name: "Sliver beacons" });
    expect(within(restoredTable).getByRole("button", { name: "Interact with warehouse" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Beacon workspace breadcrumbs" })).not.toBeInTheDocument();
    const restoredInventoryFrame = restoredTable.closest('[aria-labelledby="target-inventory-heading"]')!.parentElement!;
    expect(within(restoredInventoryFrame).queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("keeps the Interact section actionable in the mobile sheet", async () => {
    const originalMatchMedia = globalThis.matchMedia;
    Object.defineProperty(globalThis, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => true,
      }),
    });
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    const onViewChange = vi.fn();

    function MobileProbe() {
      const { isMobile } = useSidebar();
      return <span>{isMobile ? "mobile-ready" : "desktop-ready"}</span>;
    }

    try {
      render(
        <Sidebar.Provider collapsible="icon" defaultOpen>
          <MobileProbe />
          <Sidebar.Trigger aria-label="Open mobile navigation" />
          <Sidebar.Mobile backdrop="blur" className="app-sidebar">
            <NavigationContent
              snapshot={snapshot}
              view="operations"
              onDisconnect={vi.fn()}
              onExitApp={vi.fn()}
              onSettings={vi.fn()}
              onSwitchConfig={vi.fn()}
              onViewChange={onViewChange}
            />
          </Sidebar.Mobile>
        </Sidebar.Provider>,
      );

      await screen.findByText("mobile-ready");
      await user.click(screen.getByRole("button", { name: "Open mobile navigation" }));
      const infrastructure = await screen.findByRole("treegrid", { name: "Operational navigation" });
      const interact = await screen.findByRole("treegrid", { name: "Interact navigation" });
      const data = await screen.findByRole("treegrid", { name: "Data navigation" });
      expect(within(infrastructure).getByRole("row", { name: "Jobs & listeners" })).toBeInTheDocument();
      expect(within(infrastructure).queryByRole("row", { name: "Websites" })).not.toBeInTheDocument();
      expect(within(infrastructure).getByRole("row", { name: "Generate" })).toBeInTheDocument();
      expect(within(infrastructure).getByRole("row", { name: "Builds & profiles" })).toBeInTheDocument();
      expect(within(interact).getByRole("row", { name: "Sessions" })).toBeInTheDocument();
      expect(within(data).getByRole("row", { name: "Loot" })).toBeInTheDocument();
      expect(within(data).getByRole("row", { name: "Credentials" })).toBeInTheDocument();
      await user.click(within(interact).getByRole("row", { name: "Beacons" }));
      expect(onViewChange).toHaveBeenCalledWith("beacons");
      await waitFor(() => expect(screen.queryByRole("treegrid", { name: "Interact navigation" })).not.toBeInTheDocument());
    } finally {
      Object.defineProperty(globalThis, "matchMedia", { configurable: true, value: originalMatchMedia });
    }
  });

  it("keeps the current-server menu actionable in the collapsed rail", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: null,
      status: "connected",
      server: "sliver.example.test:31337",
      operator: "alice",
      configName: "Production",
      version: "1.7.6",
    };
    const onSwitchConfig = vi.fn();

    render(
      <Sidebar.Provider collapsible="icon" open={false}>
        <Sidebar className="app-sidebar">
          <NavigationContent
            snapshot={snapshot}
            view="operations"
            onDisconnect={vi.fn()}
            onExitApp={vi.fn()}
            onSettings={vi.fn()}
            onSwitchConfig={onSwitchConfig}
            onViewChange={vi.fn()}
          />
        </Sidebar>
      </Sidebar.Provider>,
    );

    const trigger = screen.getByRole("button", { name: "Current server: alice" });
    expect(trigger).toHaveClass("button--icon-only");
    expect(trigger).not.toHaveClass("button--full-width");
    expect(trigger.querySelector(".connection-summary__menu-icon")).not.toHaveClass("ms-auto");
    await user.hover(trigger);
    expect(await screen.findByRole("tooltip", {}, { timeout: 2_000 })).toHaveTextContent("Application menu");
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "Switch config" }));
    expect(onSwitchConfig).toHaveBeenCalledOnce();
  });
});

describe("WindowMenu", () => {
  it("shows the native new-window shortcut in its tooltip", async () => {
    const user = userEvent.setup();
    render(<WindowMenu connected onOpenWindow={vi.fn().mockResolvedValue(undefined)} />);

    await user.hover(screen.getByRole("button", { name: "New window options" }));
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("New window");
    expect(within(tooltip).getByLabelText(/(?:Command|Ctrl) \+ N/u)).toBeInTheDocument();
  });

  it("offers only a different-server window while disconnected", async () => {
    const user = userEvent.setup();
    const onOpenWindow = vi.fn().mockResolvedValue(undefined);
    render(<WindowMenu connected={false} onOpenWindow={onOpenWindow} />);

    await user.click(screen.getByRole("button", { name: "New window options" }));

    expect(screen.queryByRole("menuitem", { name: "Same server" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Different server" }));
    expect(onOpenWindow).toHaveBeenCalledWith(false);
  });

  it("offers same-server and different-server windows while connected", async () => {
    const user = userEvent.setup();
    const onOpenWindow = vi.fn().mockResolvedValue(undefined);
    render(<WindowMenu connected onOpenWindow={onOpenWindow} />);

    await user.click(screen.getByRole("button", { name: "New window options" }));
    const differentServer = screen.getByRole("menuitem", { name: "Different server" });
    const sameServer = screen.getByRole("menuitem", { name: "Same server" });
    expect(within(differentServer).getByLabelText(/(?:Command|Ctrl) \+ N/u)).toBeInTheDocument();
    expect(within(sameServer).getByLabelText(/(?:Command|Ctrl) \+ Shift \+ N/u)).toBeInTheDocument();
    await user.click(sameServer);
    expect(onOpenWindow).toHaveBeenCalledWith(true);
  });
});
