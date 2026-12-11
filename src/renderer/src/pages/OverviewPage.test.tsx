import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@heroui/react";
import { disconnectedSnapshot, type OperationResult, type SliverSnapshot } from "../../../shared/contracts";
import type { BeaconSummary, SessionSummary } from "../../../shared/target-contracts";
import type { TopologyDocument, TopologyNode } from "../../../shared/topology-contracts";
import {
  DEFAULT_APPLICATION_SETTINGS_STATE,
  parseApplicationSettingsState,
  type ApplicationSettingsState,
} from "../../../shared/application-settings-contracts";
import { renderWithApplicationContextMenu } from "../application-context-menu-test-utils";
import { ApplicationSettingsProvider, type ApplicationSettingsAPI } from "../components/ApplicationSettingsProvider";
import { InterfaceStyleContext } from "../eva/use-eva-interface";
import { OverviewDocument, OverviewPage } from "./OverviewPage";
import { ApplicationLocaleProvider } from "../i18n/ApplicationLocaleProvider";

vi.mock("../topology/TopologyGraph", () => ({
  TopologyGraph: ({ document, selection, inspectorOpen, logicFlow, onSelect, decorateNode }: {
    logicFlow: boolean; document: TopologyDocument; onSelect: (selection: { type: "node" | "edge"; id: string }) => void;
    selection: { type: "node" | "edge"; id: string } | null; inspectorOpen: boolean;
    decorateNode?: (node: TopologyNode, content: ReactNode) => ReactNode;
  }) => <div aria-label="Test graph" data-scope={document.scope.id} data-inspector-open={inspectorOpen} data-logic-flow={logicFlow}
    data-selection={selection ? `${selection.type}:${selection.id}` : ""}>
    {document.nodes.map((node) => {
      const content = <button onClick={() => onSelect({ type: "node", id: node.id })}>{node.label}</button>;
      return <div key={node.id}>{decorateNode ? decorateNode(node, content) : content}</div>;
    })}
    {document.edges.map((edge) => <button key={edge.id} onClick={() => onSelect({ type: "edge", id: edge.id })}>Inspect connection {edge.label}</button>)}
  </div>,
}));

afterEach(cleanup);

it.each([
  ["de", "Übersicht", "Infrastruktur suchen", "Logikfluss"],
  ["pt-BR", "Visão geral", "Pesquisar infraestrutura", "Fluxo lógico"],
] as const)("localizes the overview controls in %s", (language, heading, search, logicFlow) => {
  const scene = <ApplicationLocaleProvider language={language}><OverviewDocument document={topology()} /></ApplicationLocaleProvider>;
  const view = render(scene);
  expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: search })).toBeInTheDocument();
  view.rerender(<InterfaceStyleContext value="eva">{scene}</InterfaceStyleContext>);
  expect(screen.getByRole("button", { name: logicFlow, pressed: true })).toBeInTheDocument();
});

it("shows the localized count and connection state in both interface styles", () => {
  const source = topology();
  const summary = (style: "classic" | "eva", document: TopologyDocument) =>
    <InterfaceStyleContext value={style}>
      <ApplicationLocaleProvider language="de"><OverviewDocument document={document} /></ApplicationLocaleProvider>
    </InterfaceStyleContext>;
  const empty = { ...source, scope: { ...source.scope, connected: false }, nodes: [] };
  const { rerender } = render(summary("classic", empty));
  expect(screen.getByText("0 Ressourcen")).toBeVisible();
  expect(screen.getByText("Letzter bekannter Zustand")).not.toHaveClass("eu-sync-plate");
  expect(screen.queryByRole("group", { name: "Infrastrukturressourcen" })).toBeNull();

  rerender(summary("eva", empty));
  const tile = screen.getByRole("group", { name: "Infrastrukturressourcen" });
  expect(tile).toHaveClass("eu-sync-ro");
  expect(within(tile).getByText("0")).toBeVisible();
  const plate = screen.getByText("Letzter bekannter Zustand");
  expect(plate).toHaveClass("eu-sync-plate");
  expect(plate).toHaveAttribute("data-tone", "neutral");
  expect(plate).not.toHaveAttribute("role", "status");
  expect(plate).not.toHaveAttribute("aria-live");
  rerender(summary("eva", source));
  expect(within(tile).getByText("1")).toBeVisible();
  expect(screen.getByText("Verbunden", { exact: true })).toHaveAttribute("data-tone", "ok");

  rerender(summary("classic", empty));
  expect(screen.getByText("0 Ressourcen")).toBeVisible();
  expect(tile).not.toBeInTheDocument();
  expect(plate).not.toBeInTheDocument();
});

it("localizes generated topology document content before graph presentation", () => {
  const source = topology();
  const document = {
    ...source,
    nodes: [{ ...source.nodes[0]!, kind: "client", label: "This client", subtitle: "Operator console", statusLabel: "Connected" }],
    notices: [{ id: "connection:stale", severity: "warning" as const, message: "Server connection is unavailable. Displayed infrastructure is last known; remote state is not confirmed." }],
  };
  render(<ApplicationLocaleProvider language="de"><OverviewDocument document={document} /></ApplicationLocaleProvider>);
  expect(screen.getByRole("button", { name: "Dieser Client" })).toBeInTheDocument();
  expect(screen.getByText(/Die Serververbindung ist nicht verfügbar/u)).toBeInTheDocument();
});

function sessionSnapshot(): SliverSnapshot {
  const snapshot = disconnectedSnapshot();
  snapshot.connection = { status: "connected", managedServer: null, server: "example.test:31337", configName: "example", epoch: 7 };
  snapshot.eventStream = { status: "connected", attempt: 0 };
  const session: SessionSummary = {
    mode: "session", id: "session-one", name: "workstation", hostname: "session-host", hostId: "host-one",
    username: "operator", os: "linux", arch: "amd64", transport: "mtls", remoteAddress: "192.0.2.10:4444",
    activeC2: "mtls://example.test:8888", executable: "client", version: "1.7.6", locale: "en-US",
    integrity: "Medium", burned: false, liveness: "active",
  };
  snapshot.domains.sessions = { status: "ready", revision: 1, updatedAt: "2026-09-18T12:00:00.000Z", items: [session],
    page: { limit: 100, total: 1, truncated: false } };
  snapshot.sessions = [session];
  snapshot.targetContext.selectableTargets = [{ mode: "session", id: session.id, backendEpoch: 7,
    domainRevision: 1, fingerprint: "a".repeat(64) }];
  return snapshot;
}

describe("Overview target context menu", () => {
  it("keeps node selection and the session context menu available while the sidebar is disabled", async () => {
    const user = userEvent.setup();
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={sessionSnapshot()} onNavigate={vi.fn()}
      onSnapshot={vi.fn()} onOpenSession={vi.fn()} />);
    await user.click(screen.getByRole("switch", { name: "Disable sidebar" }));
    const node = screen.getByRole("button", { name: "session-host" });
    await user.click(node);
    expect(screen.queryByRole("complementary", { name: "Infrastructure details" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Test graph")).toHaveAttribute("data-selection", expect.stringContaining("session-one"));
    fireEvent.contextMenu(node);
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu", { name: "Application context menu" });
    expect(within(menu).getByRole("menuitem", { name: "Interact" })).not.toHaveAttribute("aria-disabled", "true");
    expect(within(menu).getByRole("menuitem", { name: "Interact in new window" })).not.toHaveAttribute("aria-disabled", "true");
    expect(within(menu).getByRole("menuitem", { name: "Rename" })).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("complementary", { name: "Infrastructure details" })).not.toBeInTheDocument();
  });

  it.each(["connected", "degraded", "reconnecting"] as const)("keeps the session menu while %s and event updates are stale", async (status) => {
    const user = userEvent.setup();
    const snapshot = sessionSnapshot();
    snapshot.connection.status = status;
    snapshot.eventStream = { status: status === "reconnecting" ? "retrying" : "stopped", attempt: 0 };
    const onSnapshot = vi.fn();
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={onSnapshot} onOpenSession={vi.fn()} />);
    const node = screen.getByRole("button", { name: "session-host" });
    await user.click(node);
    expect(within(screen.getByRole("complementary", { name: "Infrastructure details" })).getByText("stale")).toBeInTheDocument();
    fireEvent.contextMenu(node);
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu", { name: "Application context menu" });
    expect(within(menu).getByRole("menuitem", { name: "Interact" })).not.toHaveAttribute("aria-disabled", "true");
    expect(within(menu).getByRole("menuitem", { name: "Interact in new window" })).not.toHaveAttribute("aria-disabled", "true");
    expect(within(menu).getByRole("menuitem", { name: "Rename" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Close Session" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Kill Session" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Rename" })).not.toHaveAttribute("aria-disabled", "true");
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it("uses the session menu only for a current session with a main-issued reference", async () => {
    const user = userEvent.setup();
    const snapshot = sessionSnapshot();
    const props = { onNavigate: vi.fn(), onSnapshot: vi.fn() };
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} {...props} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "session-host" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu", { name: "Application context menu" });
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Interact", "Interact", "Rename", "Close Session", "Kill Session", "Inspect Element",
    ]);
    expect(props.onSnapshot).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

    rendered.rerender(<OverviewPage snapshot={{ ...snapshot, targetContext: { ...snapshot.targetContext, selectableTargets: [] } }} {...props} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "session-host" }));
    rendered.contextMenu.emit();
    const missingReferenceMenu = await screen.findByRole("menu");
    for (const name of ["Interact", "Interact in new window", "Rename", "Close Session", "Kill Session"]) {
      expect(within(missingReferenceMenu).getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
    }
  });

  it("keeps unavailable session actions disabled on retained nodes after disconnect", async () => {
    const props = { onNavigate: vi.fn(), onSnapshot: vi.fn() };
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={sessionSnapshot()} {...props} />);
    rendered.rerender(<OverviewPage snapshot={disconnectedSnapshot()} {...props} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "session-host" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu", { name: "Application context menu" });
    for (const name of ["Interact", "Interact in new window", "Rename", "Close Session", "Kill Session"]) {
      expect(within(menu).getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
    }
  });

  it("offers both interactions on beacon nodes and disables them when their reference disappears", async () => {
    const user = userEvent.setup();
    const snapshot = sessionSnapshot();
    const beacon: BeaconSummary = { ...snapshot.sessions[0]!, mode: "beacon", id: "beacon-one", hostname: "beacon-host",
      checkinStatus: "on-time", intervalMs: 60_000, jitterMs: 0, taskCount: 0, completedTaskCount: 0, nonCompletedTaskCount: 0 };
    snapshot.domains.beacons = { ...snapshot.domains.sessions, items: [beacon] };
    snapshot.beacons = [beacon];
    snapshot.targetContext.selectableTargets.push({ ...snapshot.targetContext.selectableTargets[0]!, mode: "beacon", id: beacon.id });
    const props = { onNavigate: vi.fn(), onSnapshot: vi.fn(), onOpenBeacon: vi.fn() };
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} {...props} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "beacon-host" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Interact", "Interact", "Inspect Element",
    ]);
    for (const name of ["Interact", "Interact in new window"]) {
      expect(within(menu).getByRole("menuitem", { name })).not.toHaveAttribute("aria-disabled", "true");
    }
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    rendered.rerender(<OverviewPage snapshot={{ ...snapshot, targetContext: { ...snapshot.targetContext, selectableTargets: [] } }} {...props} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "beacon-host" }));
    rendered.contextMenu.emit();
    const missingReferenceMenu = await screen.findByRole("menu");
    for (const name of ["Interact", "Interact in new window"]) {
      expect(within(missingReferenceMenu).getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
    }
    expect(within(missingReferenceMenu).queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
  });
});

describe("Overview Remote Desktop action", () => {
  const openTargetRdpWindow = vi.fn(async (_target: unknown): Promise<OperationResult> => ({ ok: true }));
  beforeEach(() => { openTargetRdpWindow.mockReset().mockResolvedValue({ ok: true }); vi.stubGlobal("sliver", { openTargetRdpWindow }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  function windowsSnapshot(): SliverSnapshot {
    const snapshot = sessionSnapshot();
    snapshot.domains.sessions.items[0]!.os = "windows";
    return snapshot;
  }

  it("opens RDP for a current active Windows session using its main-issued reference", async () => {
    const user = userEvent.setup();
    const snapshot = windowsSnapshot();
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "session-host" })); rendered.contextMenu.emit();
    const item = await screen.findByRole("menuitem", { name: "RDP" });
    expect(item).not.toHaveAttribute("aria-disabled", "true");
    await user.click(item);
    await waitFor(() => expect(openTargetRdpWindow).toHaveBeenCalledExactlyOnceWith(snapshot.targetContext.selectableTargets[0]));
  });

  it.each(["dead", "missing-reference", "disconnected"])("disables RDP for a %s Windows session", async (reason) => {
    const snapshot = windowsSnapshot();
    if (reason === "dead") snapshot.domains.sessions.items[0]!.liveness = "dead";
    if (reason === "missing-reference") snapshot.targetContext.selectableTargets = [];
    const props = { onNavigate: vi.fn(), onSnapshot: vi.fn() };
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} {...props} />);
    if (reason === "disconnected") rendered.rerender(<OverviewPage snapshot={disconnectedSnapshot()} {...props} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "session-host" })); rendered.contextMenu.emit();
    expect(await screen.findByRole("menuitem", { name: "RDP" })).toHaveAttribute("aria-disabled", "true");
    expect(openTargetRdpWindow).not.toHaveBeenCalled();
  });

  it("omits RDP for other operating systems and explains the live-session requirement on Windows beacons", async () => {
    const user = userEvent.setup();
    const snapshot = sessionSnapshot();
    const beacon: BeaconSummary = { ...snapshot.sessions[0]!, os: "windows", mode: "beacon", id: "beacon-one", hostname: "beacon-host", checkinStatus: "on-time" };
    snapshot.domains.beacons = { ...snapshot.domains.sessions, items: [beacon] }; snapshot.beacons = [beacon];
    snapshot.targetContext.selectableTargets.push({ ...snapshot.targetContext.selectableTargets[0]!, mode: "beacon", id: beacon.id });
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "session-host" })); rendered.contextMenu.emit();
    await screen.findByRole("menu");
    expect(screen.queryByRole("menuitem", { name: /RDP/u })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    fireEvent.contextMenu(screen.getByRole("button", { name: "beacon-host" })); rendered.contextMenu.emit();
    expect(await screen.findByRole("menuitem", { name: "RDP (requires live session)" })).toHaveAttribute("aria-disabled", "true");
  });

  it("does not dispatch an open menu's RDP action after its target incarnation changes", async () => {
    const user = userEvent.setup();
    const snapshot = windowsSnapshot();
    const props = { onNavigate: vi.fn(), onSnapshot: vi.fn() };
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} {...props} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "session-host" })); rendered.contextMenu.emit();
    const item = await screen.findByRole("menuitem", { name: "RDP" });
    rendered.rerender(<OverviewPage snapshot={{ ...snapshot, targetContext: { ...snapshot.targetContext,
      selectableTargets: [{ ...snapshot.targetContext.selectableTargets[0]!, fingerprint: "b".repeat(64) }] } }} {...props} />);
    await user.click(item);
    expect(openTargetRdpWindow).not.toHaveBeenCalled();
  });
});

function managedServerSnapshot(state = "running"): SliverSnapshot {
  const snapshot = sessionSnapshot();
  snapshot.connection.managedServer = {
    deploymentId: "77777777-7777-4777-8777-777777777777",
    provider: state === "deallocated" ? "azure" : "aws",
    name: "managed-control",
    overview: {
      region: "us-west-2", size: "t3.micro", instanceState: state,
      publicIpAddress: "198.51.100.24", privateIpAddress: "10.0.0.4",
      updatedAt: "2026-09-19T12:00:00.000Z",
    },
  };
  return snapshot;
}

describe("Overview server context menu", () => {
  const openCloudDeploymentWindow = vi.fn(async (_request: unknown) => ({ ok: true }));
  const copyManagedServerSshCommand = vi.fn(async (_request: unknown): Promise<OperationResult> => ({ ok: true }));
  const copyManagedServerPublicIp = vi.fn(async (_request: unknown): Promise<OperationResult> => ({ ok: true }));
  beforeEach(() => {
    openCloudDeploymentWindow.mockReset().mockResolvedValue({ ok: true });
    copyManagedServerSshCommand.mockReset().mockResolvedValue({ ok: true });
    copyManagedServerPublicIp.mockReset().mockResolvedValue({ ok: true });
    vi.stubGlobal("sliver", { openCloudDeploymentWindow, copyManagedServerSshCommand, copyManagedServerPublicIp });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("groups access, metadata, and lifecycle actions and opens Jobs/Listeners", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={managedServerSnapshot()} onNavigate={onNavigate} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "View Jobs/Listeners", "SSH", "Copy SSH Command", "Firewall", "Deploy Redirector (Local)", "Add Operator", "Rename", "Copy Public IP", "Stop", "Reboot", "Terminate", "Inspect Element",
    ]);
    expect(Array.from(menu.querySelectorAll('[role="menuitem"], [role="separator"]')).map((item) =>
      item.getAttribute("role") === "separator" ? "separator" : item.textContent,
    )).toEqual([
      "View Jobs/Listeners", "SSH", "Copy SSH Command", "Firewall", "Deploy Redirector (Local)", "Add Operator", "separator", "Rename", "Copy Public IP", "separator", "Stop", "Reboot", "Terminate", "separator", "Inspect Element",
    ]);
    await user.click(within(menu).getByRole("menuitem", { name: "View Jobs/Listeners" }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledExactlyOnceWith("operations"));
    expect(openCloudDeploymentWindow).not.toHaveBeenCalled();
  });

  it.each([
    ["SSH", "ssh"], ["Firewall", "firewall"], ["Deploy Redirector (Local)", "software"], ["Add Operator", "operator"], ["Rename", "rename"],
    ["Stop", "stop"], ["Reboot", "reboot"], ["Terminate", "terminate"],
  ])("routes %s to the current managed deployment's existing cloud flow", async (label, action) => {
    const user = userEvent.setup();
    const snapshot = managedServerSnapshot();
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu");
    await user.click(within(menu).getByRole("menuitem", { name: label }));
    await waitFor(() => expect(openCloudDeploymentWindow).toHaveBeenCalledExactlyOnceWith(action === "firewall" || action === "software"
      ? { view: action, deploymentId: snapshot.connection.managedServer!.deploymentId }
      : { view: "deployments", deploymentId: snapshot.connection.managedServer!.deploymentId, action }));
  });

  it.each(["stopped", "deallocated"])("offers Start while %s and reconnecting, and disables running-only actions", async (state) => {
    const user = userEvent.setup();
    const snapshot = managedServerSnapshot(state);
    snapshot.connection.status = "reconnecting";
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu");
    for (const name of ["SSH", "Copy SSH Command", "Deploy Redirector (Local)", "Add Operator", "Reboot"]) {
      expect(within(menu).getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
    }
    for (const name of ["Rename", "Copy Public IP"]) {
      expect(within(menu).getByRole("menuitem", { name })).not.toHaveAttribute("aria-disabled", "true");
    }
    expect(within(menu).queryByRole("menuitem", { name: "Stop" })).not.toBeInTheDocument();
    await user.click(within(menu).getByRole("menuitem", { name: "Start" }));
    await waitFor(() => expect(openCloudDeploymentWindow).toHaveBeenCalledExactlyOnceWith({
      view: "deployments", deploymentId: snapshot.connection.managedServer!.deploymentId, action: "start",
    }));
  });

  it("disables cloud actions for an unmanaged server", async () => {
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={sessionSnapshot()} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "example.test:31337" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "View Jobs/Listeners" })).not.toHaveAttribute("aria-disabled", "true");
    for (const name of ["SSH", "Copy SSH Command", "Firewall", "Deploy Redirector (Local)", "Add Operator", "Rename", "Copy Public IP", "Start", "Reboot", "Terminate"]) {
      expect(within(menu).getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
    }
    expect(openCloudDeploymentWindow).not.toHaveBeenCalled();
  });

  it("disables retained server actions after their current association is lost", async () => {
    const props = { onNavigate: vi.fn(), onSnapshot: vi.fn() };
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={managedServerSnapshot()} {...props} />);
    rendered.rerender(<OverviewPage snapshot={disconnectedSnapshot()} {...props} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu");
    for (const name of ["View Jobs/Listeners", "SSH", "Copy SSH Command", "Firewall", "Deploy Redirector (Local)", "Add Operator", "Rename", "Copy Public IP", "Start", "Reboot", "Terminate"]) {
      expect(within(menu).getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
    }
    expect(openCloudDeploymentWindow).not.toHaveBeenCalled();
  });

  it("shows a toast when opening a server action fails", async () => {
    const user = userEvent.setup();
    const danger = vi.spyOn(toast, "danger");
    openCloudDeploymentWindow.mockRejectedValueOnce(new Error("The association changed"));
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={managedServerSnapshot()} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Firewall" }));
    await waitFor(() => expect(danger).toHaveBeenCalledWith("Could not open server action", { description: "The association changed" }));
  });

  it("copies the associated deployment's SSH command and announces success only after the copy completes", async () => {
    const user = userEvent.setup();
    const success = vi.spyOn(toast, "success");
    const danger = vi.spyOn(toast, "danger");
    let completeCopy!: (result: OperationResult) => void;
    copyManagedServerSshCommand.mockImplementationOnce(() => new Promise((resolve) => { completeCopy = resolve; }));
    const snapshot = managedServerSnapshot();
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Copy SSH Command" }));

    await waitFor(() => expect(copyManagedServerSshCommand).toHaveBeenCalledExactlyOnceWith({
      deploymentId: snapshot.connection.managedServer!.deploymentId,
    }));
    expect(success).not.toHaveBeenCalled();
    await act(async () => { completeCopy({ ok: true }); });
    await waitFor(() => expect(success).toHaveBeenCalledExactlyOnceWith("SSH command copied to clipboard"));
    expect(danger).not.toHaveBeenCalled();
    expect(openCloudDeploymentWindow).not.toHaveBeenCalled();
  });

  it.each(["response", "rejection"])("reports an SSH command copy %s failure without a success toast", async (failure) => {
    const user = userEvent.setup();
    const success = vi.spyOn(toast, "success");
    const danger = vi.spyOn(toast, "danger");
    if (failure === "response") copyManagedServerSshCommand.mockResolvedValueOnce({ ok: false, error: "The association changed" });
    else copyManagedServerSshCommand.mockRejectedValueOnce(new Error("The association changed"));
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={managedServerSnapshot()} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Copy SSH Command" }));
    await waitFor(() => expect(danger).toHaveBeenCalledExactlyOnceWith("Could not copy SSH command", { description: "The association changed" }));
    expect(success).not.toHaveBeenCalled();
  });

  it("copies the associated deployment's public IP and announces success only after the copy completes", async () => {
    const user = userEvent.setup();
    const success = vi.spyOn(toast, "success");
    const danger = vi.spyOn(toast, "danger");
    let completeCopy!: (result: OperationResult) => void;
    copyManagedServerPublicIp.mockImplementationOnce(() => new Promise((resolve) => { completeCopy = resolve; }));
    const snapshot = managedServerSnapshot();
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Copy Public IP" }));

    await waitFor(() => expect(copyManagedServerPublicIp).toHaveBeenCalledExactlyOnceWith({
      deploymentId: snapshot.connection.managedServer!.deploymentId,
    }));
    expect(success).not.toHaveBeenCalled();
    await act(async () => { completeCopy({ ok: true }); });
    await waitFor(() => expect(success).toHaveBeenCalledExactlyOnceWith("Public IP copied to clipboard"));
    expect(danger).not.toHaveBeenCalled();
    expect(openCloudDeploymentWindow).not.toHaveBeenCalled();
  });

  it.each(["response", "rejection"])("reports a public IP copy %s failure without a success toast", async (failure) => {
    const user = userEvent.setup();
    const success = vi.spyOn(toast, "success");
    const danger = vi.spyOn(toast, "danger");
    if (failure === "response") copyManagedServerPublicIp.mockResolvedValueOnce({ ok: false, error: "No public IP is available" });
    else copyManagedServerPublicIp.mockRejectedValueOnce(new Error("No public IP is available"));
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={managedServerSnapshot()} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Copy Public IP" }));
    await waitFor(() => expect(danger).toHaveBeenCalledExactlyOnceWith("Could not copy public IP", { description: "No public IP is available" }));
    expect(success).not.toHaveBeenCalled();
  });

  it.each([null, "", "   "])("disables Copy Public IP when the current public IP is %s", async (publicIpAddress) => {
    const snapshot = managedServerSnapshot();
    snapshot.connection.managedServer = { ...snapshot.connection.managedServer!,
      overview: { ...snapshot.connection.managedServer!.overview!, publicIpAddress } };
    const rendered = renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "managed-control" }));
    rendered.contextMenu.emit();
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Copy Public IP" })).toHaveAttribute("aria-disabled", "true");
    expect(within(menu).getByRole("menuitem", { name: "Rename" })).not.toHaveAttribute("aria-disabled", "true");
    expect(copyManagedServerPublicIp).not.toHaveBeenCalled();
  });
});

function topology(): TopologyDocument {
  return {
    schemaVersion: 1, scope: { id: "example", label: "Example", connected: true },
    updatedAt: "2026-09-18T12:00:00.000Z", edges: [], notices: [],
    nodes: [{ id: "future", kind: "queue-cluster", role: "resource", label: "Regional queue", icon: "new-icon",
      status: "healthy", statusLabel: "Available", freshness: "current", properties: [{ label: "Region", value: "west" }] }],
  };
}

describe("Overview document rendering", () => {
  it("keeps the current filter, inspector and presentation when changing the Eva graph renderer", async () => {
    const user = userEvent.setup();
    const source = topology();
    const scene = (style: "classic" | "eva") => (
      <InterfaceStyleContext value={style}><OverviewDocument document={source} /></InterfaceStyleContext>
    );
    const view = render(scene("classic"));
    expect(screen.queryByRole("button", { name: "Logic Flow" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Test graph")).toHaveAttribute("data-logic-flow", "false");
    view.rerender(scene("eva"));
    const toggle = screen.getByRole("button", { name: "Logic Flow", pressed: true });
    const graph = screen.getByLabelText("Test graph");
    expect(graph).toHaveAttribute("data-logic-flow", "true");
    const search = screen.getByRole("searchbox");
    await user.type(search, "Regional");
    await user.click(within(graph).getByRole("button", { name: "Regional queue" }));
    toggle.focus();
    await user.keyboard("[Space]");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).toHaveFocus();
    expect(screen.getByLabelText("Test graph")).toBe(graph);
    expect(graph).toHaveAttribute("data-logic-flow", "false");
    expect(graph).toHaveAttribute("data-inspector-open", "true");
    expect(graph).toHaveAttribute("data-selection", "node:future");
    expect(search).toHaveValue("Regional");
    expect(screen.getByRole("button", { name: "Graph", pressed: true })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "List" }));
    expect(screen.queryByRole("button", { name: "Logic Flow" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Graph" }));
    expect(screen.getByRole("button", { name: "Logic Flow", pressed: false })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Logic Flow" }));
    view.rerender(scene("classic"));
    expect(screen.getByLabelText("Test graph")).toHaveAttribute("data-logic-flow", "false");
  });

  it("restores saved types, states, lightning, sidebar, and presentation after remount", async () => {
    const user = userEvent.setup();
    let persisted: ApplicationSettingsState = { ...DEFAULT_APPLICATION_SETTINGS_STATE, interfaceStyle: "eva" };
    const api: ApplicationSettingsAPI = {
      getApplicationSettings: vi.fn(async () => persisted),
      updateApplicationSettings: vi.fn(async ({ expectedRevision, settings }) => {
        if (expectedRevision !== persisted.revision) return { ok: false as const, error: "Stale settings" };
        persisted = parseApplicationSettingsState({ ...persisted, revision: expectedRevision + 1, ...settings });
        return { ok: true as const, value: persisted };
      }),
      onApplicationSettingsChanged: vi.fn(() => vi.fn()),
    };
    const base = topology();
    const document = { ...base, nodes: [...base.nodes, {
      ...base.nodes[0]!, id: "server", kind: "server", label: "Control server", status: "warning" as const,
    }] };
    const mount = () => render(<ApplicationSettingsProvider api={api}><OverviewDocument document={document} /></ApplicationSettingsProvider>);
    const first = mount();
    await waitFor(() => expect(api.getApplicationSettings).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: /Infrastructure type/ }));
    await user.click(screen.getByRole("option", { name: "All types" }));
    await user.click(screen.getByRole("option", { name: "Server" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: /Status/ }));
    await user.click(screen.getByRole("option", { name: "All states" }));
    await user.click(screen.getByRole("option", { name: "Needs attention" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("switch", { name: "Lightning" }));
    await user.click(screen.getByRole("button", { name: "Logic Flow", pressed: true }));
    await user.click(screen.getByRole("switch", { name: "Disable sidebar" }));
    await user.click(screen.getByRole("button", { name: "List" }));
    await waitFor(() => expect(persisted.overview).toEqual({
      kinds: ["server"], statuses: ["warning"], lightning: true, logicFlow: false, sidebarDisabled: true, presentation: "list",
    }));
    first.unmount();

    mount();
    await waitFor(() => expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true"));
    expect(screen.getByRole("button", { name: /Infrastructure type/ })).toHaveTextContent("Server");
    expect(screen.getByRole("button", { name: /Status/ })).toHaveTextContent("Needs attention");
    expect(screen.getByRole("switch", { name: "Lightning" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Disable sidebar" })).toBeChecked();
    expect(within(screen.getByRole("table", { name: "Infrastructure resources" })).getByRole("button", { name: "Control server" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Regional queue" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Graph" }));
    expect(screen.getByLabelText("Test graph")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Logic Flow", pressed: false })).toBeInTheDocument();
  });

  it("merges a pre-load click into loaded settings and keeps the newer rapid toggle", async () => {
    const user = userEvent.setup();
    const loaded = parseApplicationSettingsState({ ...DEFAULT_APPLICATION_SETTINGS_STATE, revision: 3,
      overview: { ...DEFAULT_APPLICATION_SETTINGS_STATE.overview, kinds: ["future-kind"], statuses: ["inactive"] } });
    let resolveLoad!: (state: ApplicationSettingsState) => void;
    const initial = new Promise<ApplicationSettingsState>((resolve) => { resolveLoad = resolve; });
    let persisted = loaded;
    const api: ApplicationSettingsAPI = {
      getApplicationSettings: vi.fn(() => initial),
      updateApplicationSettings: vi.fn(async ({ expectedRevision, settings }) => {
        persisted = parseApplicationSettingsState({ ...persisted, revision: expectedRevision + 1, ...settings });
        return { ok: true as const, value: persisted };
      }),
      onApplicationSettingsChanged: vi.fn(() => vi.fn()),
    };
    render(<ApplicationSettingsProvider api={api}><OverviewDocument document={topology()} /></ApplicationSettingsProvider>);
    await user.click(screen.getByRole("switch", { name: "Lightning" }));
    expect(api.updateApplicationSettings).not.toHaveBeenCalled();
    await act(async () => { resolveLoad(loaded); });
    await waitFor(() => expect(persisted.overview).toEqual({
      kinds: ["future-kind"], statuses: ["inactive"], lightning: true,
      logicFlow: true, sidebarDisabled: false, presentation: "graph",
    }));
    await user.click(screen.getByRole("switch", { name: "Lightning" }));
    await user.click(screen.getByRole("switch", { name: "Lightning" }));
    await waitFor(() => expect(persisted.revision).toBe(6));
    expect(persisted.overview.lightning).toBe(true);
    expect(screen.getByRole("switch", { name: "Lightning" })).toBeChecked();
  });

  it("keeps temporarily absent type selections when visible types change", async () => {
    const user = userEvent.setup();
    let persisted = parseApplicationSettingsState({ ...DEFAULT_APPLICATION_SETTINGS_STATE,
      overview: { ...DEFAULT_APPLICATION_SETTINGS_STATE.overview, kinds: ["server", "future-kind"] } });
    const api: ApplicationSettingsAPI = {
      getApplicationSettings: vi.fn(async () => persisted),
      updateApplicationSettings: vi.fn(async ({ expectedRevision, settings }) => {
        persisted = parseApplicationSettingsState({ ...persisted, revision: expectedRevision + 1, ...settings });
        return { ok: true as const, value: persisted };
      }),
      onApplicationSettingsChanged: vi.fn(() => vi.fn()),
    };
    const base = topology();
    const initial = { ...base, nodes: [
      { ...base.nodes[0]!, id: "server", kind: "server", label: "Control server" },
      base.nodes[0]!,
    ] };
    const rendered = render(<ApplicationSettingsProvider api={api}><OverviewDocument document={initial} /></ApplicationSettingsProvider>);
    await waitFor(() => expect(screen.getByRole("button", { name: /Infrastructure type/ })).toHaveTextContent("Server"));
    await user.click(screen.getByRole("button", { name: /Infrastructure type/ }));
    await user.click(screen.getByRole("option", { name: "Queue Cluster" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(persisted.overview.kinds).toEqual(["future-kind", "queue-cluster", "server"]));

    const expanded = { ...initial, nodes: [...initial.nodes,
      { ...base.nodes[0]!, id: "future-service", kind: "future-kind", label: "Future service" },
    ] };
    rendered.rerender(<ApplicationSettingsProvider api={api}><OverviewDocument document={expanded} /></ApplicationSettingsProvider>);
    expect(screen.getByRole("button", { name: "Future service" })).toBeInTheDocument();
  });

  it.each(["node", "edge"] as const)("closes and suppresses the graph sidebar while preserving %s selection and re-enables current details", async (firstType) => {
    const user = userEvent.setup();
    const base = topology();
    const document: TopologyDocument = {
      ...base,
      nodes: [...base.nodes, { ...base.nodes[0]!, id: "other", label: "Other queue" }],
      edges: [{ id: "link", source: "future", target: "other", kind: "queue-link", role: "relationship",
        label: "Queue link", state: "unknown", freshness: "current", description: "Reported relationship", properties: [] }],
    };
    render(<OverviewDocument document={document} />);
    const toggle = screen.getByRole("switch", { name: "Disable sidebar" });
    const graph = screen.getByLabelText("Test graph");
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeEnabled();
    expect(graph).toHaveAttribute("data-inspector-open", "false");
    const firstName = firstType === "node" ? "Regional queue" : "Inspect connection Queue link";
    const firstSelection = firstType === "node" ? "node:future" : "edge:link";
    const nextName = firstType === "node" ? "Inspect connection Queue link" : "Other queue";
    const nextSelection = firstType === "node" ? "edge:link" : "node:other";
    await user.click(screen.getByRole("button", { name: firstName }));
    expect(screen.getByRole("complementary", { name: "Infrastructure details" })).toBeInTheDocument();
    expect(graph).toHaveAttribute("data-inspector-open", "true");
    await user.click(toggle);
    expect(toggle).toBeChecked();
    expect(screen.queryByRole("complementary", { name: "Infrastructure details" })).not.toBeInTheDocument();
    expect(graph).toHaveAttribute("data-inspector-open", "false");
    expect(graph).toHaveAttribute("data-selection", firstSelection);
    await user.click(screen.getByRole("button", { name: nextName }));
    expect(graph).toHaveAttribute("data-selection", nextSelection);
    expect(graph).toHaveAttribute("data-inspector-open", "false");
    expect(screen.queryByRole("complementary", { name: "Infrastructure details" })).not.toBeInTheDocument();
    await user.click(toggle);
    const inspector = screen.getByRole("complementary", { name: "Infrastructure details" });
    expect(within(inspector).getByRole("heading", { name: firstType === "node" ? "Connection details" : "Resource details" })).toBeInTheDocument();
    expect(graph).toHaveAttribute("data-inspector-open", "true");
    expect(graph).toHaveAttribute("data-selection", nextSelection);
    await user.click(within(inspector).getByRole("button", { name: "Close" }));
    expect(graph).toHaveAttribute("data-inspector-open", "false");
    expect(graph).toHaveAttribute("data-selection", "");
  });

  it("allows List details and disables the sidebar toggle there while preserving its Graph setting", async () => {
    const user = userEvent.setup();
    render(<OverviewDocument document={topology()} />);
    await user.click(screen.getByRole("button", { name: "Regional queue" }));
    await user.click(screen.getByRole("switch", { name: "Disable sidebar" }));
    expect(screen.queryByRole("complementary", { name: "Infrastructure details" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "List" }));
    const toggle = screen.getByRole("switch", { name: "Disable sidebar" });
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
    let inspector = screen.getByRole("complementary", { name: "Infrastructure details" });
    await user.click(within(inspector).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary", { name: "Infrastructure details" })).not.toBeInTheDocument();
    await user.click(within(screen.getByRole("table", { name: "Infrastructure resources" })).getByRole("button", { name: "Regional queue" }));
    inspector = screen.getByRole("complementary", { name: "Infrastructure details" });
    expect(within(inspector).getByRole("heading", { name: "Regional queue" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Graph" }));
    expect(toggle).toBeEnabled();
    expect(toggle).toBeChecked();
    expect(screen.queryByRole("complementary", { name: "Infrastructure details" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Test graph")).toHaveAttribute("data-inspector-open", "false");
    expect(screen.getByLabelText("Test graph")).toHaveAttribute("data-selection", "node:future");
    await user.click(toggle);
    expect(screen.getByLabelText("Test graph")).toHaveAttribute("data-inspector-open", "true");
    expect(screen.getByRole("complementary", { name: "Infrastructure details" })).toBeInTheDocument();
  });

  it("combines selected types and states in both graph and list without restoring excluded neighbors", async () => {
    const user = userEvent.setup();
    const base = topology();
    const source: TopologyDocument = {
      ...base,
      nodes: [
        { ...base.nodes[0]!, id: "server", kind: "server", label: "Control server" },
        { ...base.nodes[0]!, id: "online", kind: "operator", label: "Online operator" },
        { ...base.nodes[0]!, id: "offline", kind: "operator", filterKind: "operator-offline", label: "Offline operator", status: "inactive" },
        { ...base.nodes[0]!, id: "warning", kind: "operator", label: "Warning operator", status: "warning" },
        { ...base.nodes[0]!, id: "client", kind: "client", label: "This client" },
      ],
      edges: [{ id: "presence", source: "client", target: "server", kind: "presence", role: "relationship",
        label: "Presence", state: "unknown", freshness: "current", description: "Presence", properties: [] }],
    };
    render(<OverviewDocument document={source} />);
    expect(screen.queryByRole("button", { name: "Offline operator" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Infrastructure type/ }));
    const types = screen.getByRole("listbox", { name: "Infrastructure type" });
    expect(types).toHaveAttribute("aria-multiselectable", "true");
    expect(within(types).getByRole("option", { name: "Operator (Offline)" })).toHaveAttribute("aria-selected", "false");
    await user.click(within(types).getByRole("option", { name: "Client" }));
    expect(types).toBeInTheDocument();
    expect(within(types).getByRole("option", { name: "Operator" })).toHaveAttribute("aria-selected", "true");
    expect(within(types).getByRole("option", { name: "Server" })).toHaveAttribute("aria-selected", "true");
    expect(within(types).getByRole("option", { name: "All types" })).toHaveAttribute("aria-selected", "false");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: /Infrastructure type/ })).toHaveTextContent("2 types selected");

    await user.click(screen.getByRole("button", { name: /Status/ }));
    const states = screen.getByRole("listbox", { name: "Status" });
    await user.click(within(states).getByRole("option", { name: "All states" }));
    await user.click(within(states).getByRole("option", { name: "Healthy" }));
    await user.click(within(states).getByRole("option", { name: "Inactive" }));
    expect(states).toBeInTheDocument();
    await user.keyboard("{Escape}");
    const graph = within(screen.getByLabelText("Test graph"));
    expect(graph.getAllByRole("button").map((item) => item.textContent)).toEqual(["Control server", "Online operator"]);
    await user.click(screen.getByRole("button", { name: /Infrastructure type/ }));
    await user.click(screen.getByRole("option", { name: "Operator (Offline)" }));
    await user.keyboard("{Escape}");
    expect(graph.getAllByRole("button").map((item) => item.textContent)).toEqual(["Control server", "Online operator", "Offline operator"]);
    expect(screen.getByRole("button", { name: /Status/ })).toHaveTextContent("2 states selected");
    await user.click(screen.getByRole("button", { name: "List" }));
    const rows = within(screen.getByRole("table", { name: "Infrastructure resources" })).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.textContent).join(" ")).not.toMatch(/Warning operator|This client/);
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.queryByRole("button", { name: "Offline operator" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Online operator" })).toBeInTheDocument();
  });

  it("supports empty selections, keyboard toggles, and resetting both filters", async () => {
    const user = userEvent.setup();
    render(<OverviewDocument document={topology()} />);
    await user.click(screen.getByRole("button", { name: "Regional queue" }));
    await user.click(screen.getByRole("button", { name: /Infrastructure type/ }));
    await user.click(screen.getByRole("option", { name: "All types" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: /Infrastructure type/ })).toHaveTextContent("No types");
    expect(within(screen.getByLabelText("Test graph")).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Status/ }));
    await user.keyboard("{Home} {Escape}");
    expect(screen.getByRole("button", { name: /Status/ })).toHaveTextContent("No states");
    await user.type(screen.getByRole("searchbox", { name: "Search infrastructure" }), "missing");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("button", { name: /Infrastructure type/ })).toHaveTextContent("All types");
    expect(screen.getByRole("button", { name: /Status/ })).toHaveTextContent("All states");
    expect(screen.getByRole("searchbox", { name: "Search infrastructure" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Regional queue" })).toBeInTheDocument();
  });

  it("includes new types by default, keeps last-known offline operators hidden, and preserves an explicit subset on refresh", async () => {
    const user = userEvent.setup();
    const source = topology();
    const added: TopologyDocument = { ...source, nodes: [...source.nodes,
      { ...source.nodes[0]!, id: "server", kind: "server", label: "Control server" },
      { ...source.nodes[0]!, id: "offline", kind: "operator", filterKind: "operator-offline", label: "Offline operator",
        status: "unknown", statusLabel: "Last known: offline", freshness: "stale" },
    ] };
    const { rerender } = render(<OverviewDocument document={source} />);
    rerender(<OverviewDocument document={added} />);
    expect(screen.getByRole("button", { name: "Control server" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Offline operator" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Infrastructure type/ }));
    expect(screen.getByRole("option", { name: "Server" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("option", { name: "Server" }));
    await user.keyboard("{Escape}");
    rerender(<OverviewDocument document={{ ...added, nodes: [...added.nodes,
      { ...source.nodes[0]!, id: "new-service", kind: "new-service", label: "New service" },
    ] }} />);
    expect(screen.getByRole("button", { name: "Regional queue" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Control server" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New service" })).not.toBeInTheDocument();
  });

  it("resolves a collapsed connection's endpoints to visible resource labels", async () => {
    const user = userEvent.setup();
    const source = topology();
    const leaves = Array.from({ length: 13 }, (_, index) => ({
      ...source.nodes[0]!, id: `queue-${index}`, label: `Queue ${index}`,
    }));
    const document: TopologyDocument = {
      ...source,
      nodes: [{ ...source.nodes[0]!, id: "server", kind: "server", label: "Central server" }, ...leaves],
      edges: leaves.map((node) => ({
        id: `link-${node.id}`, source: "server", target: node.id, kind: "queue-access", role: "relationship",
        label: "Queue link", state: "live", freshness: "current", description: "Reported relationship", properties: [],
      })),
    };
    render(<OverviewDocument document={document} />);

    await user.click(screen.getByRole("button", { name: "Inspect connection Queue link" }));

    const inspector = screen.getByRole("complementary", { name: "Infrastructure details" });
    expect(within(inspector).getByText("Central server")).toBeInTheDocument();
    expect(within(inspector).getByText("13 resources")).toBeInTheDocument();
    expect(inspector).not.toHaveTextContent("collection:");
  });

  it("renders and inspects unknown future resource kinds in both graph and accessible list", async () => {
    const user = userEvent.setup();
    render(<OverviewDocument document={topology()} />);
    await user.click(screen.getByRole("button", { name: "Regional queue" }));
    const inspector = screen.getByRole("complementary", { name: "Infrastructure details" });
    expect(within(inspector).getByText("Queue Cluster")).toBeInTheDocument();
    expect(within(inspector).getByText("west")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "List" }));
    expect(within(screen.getByRole("table", { name: "Infrastructure resources" })).getByText("Regional queue")).toBeInTheDocument();
    await user.click(within(inspector).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("filters metadata, clears a hidden selection, and shows only warning notices", async () => {
    const user = userEvent.setup();
    const source = topology();
    const partialNotice = { id: "partial", severity: "info" as const, message: "Showing 1 of 30 resources; this inventory is partial." };
    const { rerender } = render(<OverviewDocument document={{ ...source, notices: [partialNotice] }} />);
    expect(screen.queryByLabelText("Topology data status")).not.toBeInTheDocument();
    rerender(<OverviewDocument document={{ ...source, notices: [partialNotice,
      { id: "sessions:error", severity: "warning", message: "Sessions could not be refreshed." },
    ] }} />);
    await user.click(screen.getByRole("button", { name: "Regional queue" }));
    await user.type(screen.getByRole("searchbox", { name: "Search infrastructure" }), "missing");
    expect(screen.getByText(/0 matches/)).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing 1 of 30/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Topology data status")).toHaveTextContent("Sessions could not be refreshed.");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await user.type(screen.getByRole("searchbox", { name: "Search infrastructure" }), "west");
    expect(screen.getByRole("button", { name: "Regional queue" })).toBeInTheDocument();
  });

  it("renders source labels as text and supports JSON serialization without renderer objects", async () => {
    const user = userEvent.setup();
    const document = topology();
    const label = '<script>alert("sample")</script>';
    const node = { ...document.nodes[0]!, label };
    const serialized = JSON.parse(JSON.stringify({ ...document, nodes: [node] })) as TopologyDocument;
    const { container } = render(<OverviewDocument document={serialized} />);
    await user.click(screen.getByRole("button", { name: label }));
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByRole("heading", { name: label })).toBeInTheDocument();
  });
});

describe("Overview connection context", () => {
  it("retains a stale display on disconnect and drops it when a different server arrives", async () => {
    const user = userEvent.setup();
    const first = disconnectedSnapshot();
    first.connection = { status: "connected", managedServer: null, server: "first.example:31337", configName: "first" };
    const { rerender } = renderWithApplicationContextMenu(<OverviewPage snapshot={first} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    rerender(<OverviewPage snapshot={disconnectedSnapshot()} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "first.example:31337" }));
    expect(within(screen.getByRole("complementary")).getByText("stale")).toBeInTheDocument();
    const second = disconnectedSnapshot();
    second.connection = { status: "connected", managedServer: null, server: "second.example:31337", configName: "second" };
    rerender(<OverviewPage snapshot={second} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "first.example:31337" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "second.example:31337" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("shows cloud metadata separately from the selected server's cached instance details", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = { status: "connected", server: "cloud.example:31337", managedServer: {
      deploymentId: "managed", provider: "aws", name: "Test deployment", overview: {
        region: "us-west-2", size: "t3.small", instanceState: "running", health: "ok",
        publicIpAddress: "192.0.2.20", privateIpAddress: "10.0.1.4", updatedAt: "2026-09-18T10:00:00Z",
        cloud: { provider: "aws", vpcId: "vpc-123" },
      },
    } };
    renderWithApplicationContextMenu(<OverviewPage snapshot={snapshot} onNavigate={vi.fn()} onSnapshot={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "vpc-123" }));
    const inspector = screen.getByRole("complementary");
    expect(within(inspector).getByText("AWS")).toBeInTheDocument();
    expect(within(inspector).getByText("us-west-2")).toBeInTheDocument();
    expect(within(inspector).getByText("VPC ID")).toBeInTheDocument();
    expect(within(inspector).queryByText("Instance state (cached)")).not.toBeInTheDocument();
    expect(within(inspector).queryByText("192.0.2.20")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Test deployment" }));
    expect(within(inspector).getByText("Instance state (cached)")).toBeInTheDocument();
    expect(within(inspector).getByText("192.0.2.20")).toBeInTheDocument();
    expect(within(inspector).queryByText("VPC ID")).not.toBeInTheDocument();
  });
});
