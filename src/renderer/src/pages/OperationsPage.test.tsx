import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toast, toast } from "@heroui/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { deferred, useRendererTestEnvironment } from "../../../tests/renderer-test-helpers";

import { disconnectedSnapshot } from "../../../shared/contracts";
import type { JobStopPlan, OperationResult, SliverDesktopAPI, SliverSnapshot } from "../../../shared/contracts";
import type { WebsiteCatalogPage } from "../../../shared/website-contracts";
import { ApplicationLocaleProvider } from "../i18n/ApplicationLocaleProvider";
import { InterfaceStyleContext } from "../eva/use-eva-interface";
import { OperationsPage } from "./OperationsPage";

useRendererTestEnvironment();

afterEach(() => {
  cleanup();
  toast.clear();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "sliver");
});

function connectedWebsiteSnapshot(incarnation = 1): SliverSnapshot {
  const snapshot = disconnectedSnapshot();
  snapshot.connection = {
    managedServer: null,
    status: "connected",
    epoch: 1,
    incarnation,
    server: "127.0.0.1:31337",
    configName: "operator.cfg",
  };
  return snapshot;
}

function websiteCatalog(names: string[], nextCursor?: string): OperationResult<WebsiteCatalogPage> {
  return {
    ok: true,
    value: {
      items: names.map((name, index) => ({
        id: `site-${index}-${name}`,
        name,
        contentCount: 1,
        totalSizeBytes: "12",
      })),
      page: { limit: 100, total: names.length, truncated: Boolean(nextCursor), ...(nextCursor ? { nextCursor } : {}) },
    },
  };
}

function installWebsiteListenerAPI(listWebsites: SliverDesktopAPI["listWebsites"]) {
  const startListener = vi.fn().mockResolvedValue({ ok: true });
  Object.defineProperty(window, "sliver", {
    configurable: true,
    value: { listWebsites, startListener } as Partial<SliverDesktopAPI> as SliverDesktopAPI,
  });
  return { startListener };
}

async function chooseProtocol(user: ReturnType<typeof userEvent.setup>, protocol: "HTTP" | "HTTPS") {
  await user.click(screen.getByRole("button", { name: /Protocol/i }));
  await user.click(screen.getByRole("option", { name: protocol }));
}

describe("OperationsPage listener modal", () => {
  it("updates operations copy when switching between German and Brazilian Portuguese", () => {
    const snapshot = disconnectedSnapshot();
    const { rerender } = render(<ApplicationLocaleProvider language="de"><OperationsPage snapshot={snapshot} /></ApplicationLocaleProvider>);
    expect(screen.getByRole("heading", { name: "Jobs und Listener" })).toBeInTheDocument();
    expect(screen.getByText("Keine aktiven Jobs")).toBeInTheDocument();
    rerender(<ApplicationLocaleProvider language="pt-BR"><OperationsPage snapshot={snapshot} /></ApplicationLocaleProvider>);
    expect(screen.getByRole("heading", { name: "Tarefas e listeners" })).toBeInTheDocument();
    expect(screen.getByText("Nenhuma tarefa ativa")).toBeInTheDocument();
  });
  it("keeps stop actions pinned and accessible in a compact fixed column", () => {
    const snapshot = disconnectedSnapshot();
    snapshot.connection = { managedServer: null, status: "connected" };
    snapshot.jobs = [
      { id: 4, name: "mtls", description: "mTLS listener", protocol: "mtls", port: 8888, domains: [], profileName: "" },
      { id: 9, name: "https", description: "HTTPS listener", protocol: "https", port: 443, domains: ["c2.example.test"], profileName: "" },
    ];

    render(<OperationsPage snapshot={snapshot} />);

    const grid = screen.getByRole("grid", { name: "Active Sliver jobs" });
    const actionHeader = within(grid).getByRole("columnheader", { name: "Actions" });
    const stopJob4 = within(grid).getByRole("button", { name: "Stop job 4" });
    const stopJob9 = within(grid).getByRole("button", { name: "Stop job 9" });

    expect(grid.closest('[data-slot="data-grid"]')).toHaveClass("[--background:var(--surface)]");
    expect(actionHeader).toHaveAttribute("data-pinned", "end");
    expect(stopJob4.closest('[role="gridcell"]')).toHaveAttribute("data-pinned", "end");
    expect(stopJob9.closest('[role="gridcell"]')).toHaveAttribute("data-pinned", "end");
  });

  it.each(["HTTP", "HTTPS"] as const)("selects a server website for a %s listener", async (protocol) => {
    const user = userEvent.setup();
    const listWebsites = vi.fn().mockResolvedValue(websiteCatalog(["decoy", " public "]));
    const { startListener } = installWebsiteListenerAPI(listWebsites);

    render(<OperationsPage snapshot={connectedWebsiteSnapshot()} />);
    await user.click(screen.getByRole("button", { name: "New listener" }));
    await chooseProtocol(user, protocol);

    await waitFor(() => expect(listWebsites).toHaveBeenCalledOnce());
    const dialog = screen.getByRole("dialog", { name: "Start a listener" });
    const websiteSelect = within(dialog).getByRole("button", { name: /Website profile/i });
    await waitFor(() => expect(websiteSelect).toBeEnabled());
    await user.click(websiteSelect);
    expect(screen.getByRole("option", { name: "No website" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "decoy" })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "public" }));
    expect(websiteSelect).toHaveTextContent("public");

    await user.click(within(dialog).getByRole("button", { name: "Start listener" }));
    await waitFor(() => expect(startListener).toHaveBeenCalledOnce());
    expect(startListener).toHaveBeenCalledWith({
      listener: expect.objectContaining({ kind: protocol.toLowerCase(), website: " public " }),
      addManagedFirewallRule: false,
    });
  });

  it("uses an empty website name when No website is selected", async () => {
    const user = userEvent.setup();
    const listWebsites = vi.fn().mockResolvedValue(websiteCatalog(["public"]));
    const { startListener } = installWebsiteListenerAPI(listWebsites);

    render(<OperationsPage snapshot={connectedWebsiteSnapshot()} />);
    await user.click(screen.getByRole("button", { name: "New listener" }));
    await chooseProtocol(user, "HTTP");

    const dialog = screen.getByRole("dialog", { name: "Start a listener" });
    const websiteSelect = within(dialog).getByRole("button", { name: /Website profile/i });
    await waitFor(() => expect(websiteSelect).toBeEnabled());
    await user.click(websiteSelect);
    await user.click(screen.getByRole("option", { name: "No website" }));
    await user.click(within(dialog).getByRole("button", { name: "Start listener" }));

    await waitFor(() => expect(startListener).toHaveBeenCalledOnce());
    expect(startListener).toHaveBeenCalledWith({
      listener: expect.objectContaining({ kind: "http", website: "" }),
      addManagedFirewallRule: false,
    });
  });

  it("loads every website catalog page before offering a selection", async () => {
    const user = userEvent.setup();
    const secondPage = deferred<OperationResult<WebsiteCatalogPage>>();
    const listWebsites = vi.fn()
      .mockResolvedValueOnce(websiteCatalog(["first"], "next-page"))
      .mockReturnValueOnce(secondPage.promise);
    installWebsiteListenerAPI(listWebsites);

    render(<OperationsPage snapshot={connectedWebsiteSnapshot()} />);
    await user.click(screen.getByRole("button", { name: "New listener" }));
    await chooseProtocol(user, "HTTP");

    await waitFor(() => expect(listWebsites).toHaveBeenCalledTimes(2));
    expect(listWebsites).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: "next-page" }));
    const websiteSelect = screen.getByRole("button", { name: /Website profile/i });
    expect(websiteSelect).toBeDisabled();

    await act(async () => { secondPage.resolve(websiteCatalog(["second"])); });
    await waitFor(() => expect(websiteSelect).toBeEnabled());
    await user.click(websiteSelect);
    expect(screen.getByRole("option", { name: "first" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "second" })).toBeInTheDocument();
  });

  it("ignores a late website catalog from a previous backend", async () => {
    const user = userEvent.setup();
    const oldPage = deferred<OperationResult<WebsiteCatalogPage>>();
    const listWebsites = vi.fn()
      .mockReturnValueOnce(oldPage.promise)
      .mockResolvedValueOnce(websiteCatalog(["current"]));
    installWebsiteListenerAPI(listWebsites);

    const { rerender } = render(<OperationsPage snapshot={connectedWebsiteSnapshot(1)} />);
    await user.click(screen.getByRole("button", { name: "New listener" }));
    await chooseProtocol(user, "HTTP");
    await waitFor(() => expect(listWebsites).toHaveBeenCalledOnce());

    rerender(<OperationsPage snapshot={connectedWebsiteSnapshot(2)} />);
    await waitFor(() => expect(listWebsites).toHaveBeenCalledTimes(2));
    const websiteSelect = screen.getByRole("button", { name: /Website profile/i });
    await waitFor(() => expect(websiteSelect).toBeEnabled());
    await act(async () => { oldPage.resolve(websiteCatalog(["stale"])); });

    await user.click(websiteSelect);
    expect(screen.getByRole("option", { name: "current" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "stale" })).not.toBeInTheDocument();
  });

  it("offers a retry after listing websites fails", async () => {
    const user = userEvent.setup();
    const listWebsites = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: "Server website list unavailable" })
      .mockResolvedValueOnce(websiteCatalog(["recovered"]));
    const { startListener } = installWebsiteListenerAPI(listWebsites);

    render(<OperationsPage snapshot={connectedWebsiteSnapshot()} />);
    await user.click(screen.getByRole("button", { name: "New listener" }));
    await chooseProtocol(user, "HTTP");

    const retry = await screen.findByRole("button", { name: "Retry website list" });
    expect(screen.getByText("Unable to load websites. Retry or use no website.")).toBeVisible();
    await user.click(retry);
    await waitFor(() => expect(listWebsites).toHaveBeenCalledTimes(2));
    const dialog = screen.getByRole("dialog", { name: "Start a listener" });
    const websiteSelect = within(dialog).getByRole("button", { name: /Website profile/i });
    await waitFor(() => expect(websiteSelect).toBeEnabled());
    await user.click(websiteSelect);
    await user.click(screen.getByRole("option", { name: "recovered" }));
    await user.click(within(dialog).getByRole("button", { name: "Start listener" }));

    await waitFor(() => expect(startListener).toHaveBeenCalledOnce());
    expect(startListener).toHaveBeenCalledWith({
      listener: expect.objectContaining({ kind: "http", website: "recovered" }),
      addManagedFirewallRule: false,
    });
  });

  it("accepts complete listener port values through 65535", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = { managedServer: null, status: "connected" };
    const startListener = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        job: {
          id: 7,
          name: "mtls",
          description: "mTLS listener",
          protocol: "mtls",
          port: 65_535,
          domains: [],
          profileName: "",
        },
        firewall: { status: "not-requested", ruleCount: 0 },
      },
    });
    Object.defineProperty(window, "sliver", {
      configurable: true,
      value: { startListener } as Partial<SliverDesktopAPI> as SliverDesktopAPI,
    });

    render(<OperationsPage snapshot={snapshot} />);
    await user.click(screen.getByRole("button", { name: "New listener" }));

    const portField = await screen.findByRole("textbox", { name: "Listener port" });
    expect(
      portField.closest("[data-slot='number-field']")?.querySelector("[data-slot='number-field-group']"),
    ).toHaveClass("grid-cols-1");
    const hostField = screen.getByRole("textbox", { name: "Bind host" });
    for (const port of ["1", "65", "443"]) {
      await user.clear(portField);
      await user.type(portField, port);
      await user.click(hostField);
      expect(portField).toHaveValue(port);
    }

    await user.clear(portField);
    await user.type(portField, "65535");
    expect(screen.queryByRole("switch", { name: "Add cloud firewall rule" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start listener" }));

    expect(startListener).toHaveBeenCalledOnce();
    expect(startListener).toHaveBeenCalledWith({
      listener: { kind: "mtls", host: "0.0.0.0", port: 65_535 },
      addManagedFirewallRule: false,
    });
  });

  it("preserves and rejects a listener port above 65535 instead of silently clamping it", async () => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = { managedServer: null, status: "connected" };
    const startListener = vi.fn();
    Object.defineProperty(window, "sliver", {
      configurable: true,
      value: { startListener } as Partial<SliverDesktopAPI> as SliverDesktopAPI,
    });

    render(<OperationsPage snapshot={snapshot} />);
    await user.click(screen.getByRole("button", { name: "New listener" }));

    const portField = await screen.findByRole("textbox", { name: "Listener port" });
    await user.clear(portField);
    await user.type(portField, "65536");
    await user.click(screen.getByRole("button", { name: "Start listener" }));

    expect(portField).toHaveValue("65536");
    expect(portField).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Use a whole number from 1 to 65535.")).toBeVisible();
    expect(startListener).not.toHaveBeenCalled();
  });

  it("offers a default-on cloud firewall rule for a managed listener", async () => {
    const user = userEvent.setup();
    const showSuccess = vi.spyOn(toast, "success");
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: { deploymentId: "deployment-1", provider: "aws", name: "team-c2" },
      status: "connected",
    };
    const startListener = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        job: {
          id: 17,
          name: "mtls",
          description: "mTLS listener",
          protocol: "mtls",
          port: 8888,
          domains: [],
          profileName: "",
        },
        firewall: { status: "applied", ruleCount: 1 },
      },
    });
    Object.defineProperty(window, "sliver", {
      configurable: true,
      value: { startListener } as Partial<SliverDesktopAPI> as SliverDesktopAPI,
    });

    const view = render(
      <>
        <OperationsPage snapshot={snapshot} />
        <Toast.Provider maxVisibleToasts={4} placement="bottom" />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "New listener" }));

    const firewallSwitch = await screen.findByRole("switch", { name: "Add cloud firewall rule" });
    expect(firewallSwitch).toBeChecked();
    expect(
      screen.getByText("Allow internet traffic to TCP port 8888 (0.0.0.0/0) on team-c2."),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Start listener" }));

    expect(startListener).toHaveBeenNthCalledWith(1, {
      listener: { kind: "mtls", host: "0.0.0.0", port: 8888 },
      addManagedFirewallRule: true,
    });
    expect(showSuccess).toHaveBeenCalledWith(
      "mTLS listener started as job #17. Cloud firewall rule added.",
      { timeout: 20_000 },
    );
    const successToast = screen.getByText(
      "mTLS listener started as job #17. Cloud firewall rule added.",
    );
    expect(successToast).toBeVisible();
    expect(view.container.querySelector("section")).not.toContainElement(successToast);

    await user.click(screen.getByRole("button", { name: "New listener" }));
    const reopenedFirewallSwitch = await screen.findByRole("switch", {
      name: "Add cloud firewall rule",
    });
    expect(reopenedFirewallSwitch).toBeChecked();
    await user.click(reopenedFirewallSwitch);
    expect(reopenedFirewallSwitch).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Start listener" }));
    expect(startListener).toHaveBeenNthCalledWith(2, {
      listener: { kind: "mtls", host: "0.0.0.0", port: 8888 },
      addManagedFirewallRule: false,
    });
  });

  it.each(["classic", "eva"] as const)("offers removal of the exact app-managed firewall rule for a single stop plan in %s", async (style) => {
    const user = userEvent.setup();
    const showSuccess = vi.spyOn(toast, "success");
    const snapshot = disconnectedSnapshot();
    snapshot.connection = {
      managedServer: { deploymentId: "deployment-1", provider: "aws", name: "team-c2" },
      status: "connected",
      server: "127.0.0.1:31337",
      epoch: 7,
    };
    const job = {
      id: 4,
      name: "mtls",
      description: "mTLS listener",
      protocol: "mtls",
      port: 8888,
      domains: [],
      profileName: "",
    };
    snapshot.jobs = [job];
    const plan: JobStopPlan = {
      token: "managed-plan-token",
      expiresAt: "2099-08-09T12:00:00.000Z",
      impact: {
        backend: {
          server: "127.0.0.1:31337",
          operator: "alice",
          configName: "Production",
          epoch: 7,
          sharedWindowCount: 1,
        },
        jobs: [job],
        managedFirewall: {
          server: snapshot.connection.managedServer!,
          protocol: "tcp",
          port: 8888,
        },
        stopsAll: false,
        warning: "This server-owned listener may be shared with other operators.",
      },
    };
    const prepareStopJob = vi.fn().mockResolvedValue({ ok: true, value: plan });
    const executeStopPlan = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        value: {
          stoppedJobIds: [4],
          failedJobIds: [],
          firewall: {
            status: "failed",
            ruleCount: 0,
            error: "AWS rejected the change.",
          },
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          stoppedJobIds: [4],
          failedJobIds: [],
          firewall: { status: "not-requested", ruleCount: 0 },
        },
      });
    Object.defineProperty(window, "sliver", {
      configurable: true,
      value: { prepareStopJob, executeStopPlan } as Partial<SliverDesktopAPI> as SliverDesktopAPI,
    });

    const view = render(<InterfaceStyleContext value={style}><OperationsPage snapshot={snapshot} /></InterfaceStyleContext>);
    await user.click(screen.getByRole("button", { name: "Stop job 4" }));

    const dialog = await screen.findByRole("alertdialog", { name: "Stop this reviewed server job?" });
    expect(dialog).toHaveClass(style === "eva" ? "eu-dialog" : "alert-dialog__dialog");
    if (style === "eva") {
      expect(dialog).toHaveAttribute("data-variant", "emergency");
      expect(dialog.querySelector(".eu-dialog-hazard")).toBeInTheDocument();
      expect(dialog).toHaveAccessibleDescription(/server-owned listeners may be shared/u);
      expect(document.querySelector(".eu-dialog-backdrop--stop")).toHaveAttribute("data-open");
    } else {
      expect(document.querySelector(".eu-dialog-backdrop--stop")).toBeNull();
    }
    const firewallSwitch = within(dialog).getByRole("switch", { name: "Remove cloud firewall rule" });
    expect(firewallSwitch).toBeChecked();
    expect(dialog).toHaveTextContent(
      "Remove the app-managed TCP port 8888 firewall rule from team-c2.",
    );

    await user.click(within(dialog).getByRole("button", { name: "Stop job #4" }));

    expect(executeStopPlan).toHaveBeenCalledWith({
      token: "managed-plan-token",
      removeManagedFirewallRule: true,
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    const firewallFailure = screen.getByText(
      "Job #4 stopped. However, the cloud firewall rule could not be removed. AWS rejected the change.",
    );
    expect(firewallFailure).toBeVisible();
    expect(firewallFailure.closest('[role="alert"]')).not.toBeNull();
    expect(view.container.querySelector("section")).toContainElement(firewallFailure);

    await user.click(screen.getByRole("button", { name: "Stop job 4" }));
    const reopenedDialog = await screen.findByRole("alertdialog", {
      name: "Stop this reviewed server job?",
    });
    const reopenedRemovalSwitch = within(reopenedDialog).getByRole("switch", {
      name: "Remove cloud firewall rule",
    });
    expect(reopenedRemovalSwitch).toBeChecked();
    await user.click(reopenedRemovalSwitch);
    expect(reopenedRemovalSwitch).not.toBeChecked();
    await user.click(within(reopenedDialog).getByRole("button", { name: "Stop job #4" }));
    expect(executeStopPlan).toHaveBeenNthCalledWith(2, {
      token: "managed-plan-token",
      removeManagedFirewallRule: false,
    });
    expect(showSuccess).toHaveBeenCalledWith("Job #4 stopped.", { timeout: 20_000 });
  });

  it.each(["classic", "eva"] as const)("reviews the exact backend and jobs before executing a stop-all plan in %s", async (style) => {
    const user = userEvent.setup();
    const snapshot = disconnectedSnapshot();
    snapshot.connection = { managedServer: null, status: "connected", server: "127.0.0.1:31337", epoch: 7 };
    snapshot.jobs = [
      { id: 4, name: "mtls", description: "mTLS listener", protocol: "mtls", port: 8888, domains: [], profileName: "" },
      { id: 9, name: "https", description: "HTTPS listener", protocol: "https", port: 443, domains: ["c2.example.test"], profileName: "" },
    ];
    const plan: JobStopPlan = {
      token: "plan-token",
      expiresAt: "2099-08-09T12:00:00.000Z",
      impact: {
        backend: {
          server: "127.0.0.1:31337",
          operator: "alice",
          configName: "Production",
          epoch: 7,
          sharedWindowCount: 2,
        },
        jobs: snapshot.jobs,
        managedFirewall: null,
        stopsAll: true,
        warning: "These server-owned listeners may be shared with other operators.",
      },
    };
    const prepareStopAllJobs = vi.fn().mockResolvedValue({ ok: true, value: plan });
    const executeStopPlan = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        stoppedJobIds: [4, 9],
        failedJobIds: [],
        firewall: { status: "not-requested", ruleCount: 0 },
      },
    });
    Object.defineProperty(window, "sliver", {
      configurable: true,
      value: { prepareStopAllJobs, executeStopPlan } as Partial<SliverDesktopAPI> as SliverDesktopAPI,
    });

    render(<InterfaceStyleContext value={style}><OperationsPage snapshot={snapshot} /></InterfaceStyleContext>);
    await user.click(screen.getByRole("button", { name: "Stop all" }));

    const dialog = await screen.findByRole("alertdialog", { name: "Stop all reviewed server jobs?" });
    expect(dialog).toHaveClass(style === "eva" ? "eu-dialog" : "alert-dialog__dialog");
    if (style === "eva") {
      expect(dialog).toHaveAttribute("data-variant", "emergency");
      expect(dialog).toHaveAccessibleDescription(/server-owned listeners may be shared/u);
      expect(document.querySelector(".eu-dialog-backdrop--stop")).toHaveAttribute("data-open");
    } else {
      expect(document.querySelector(".eu-dialog-backdrop--stop")).toBeNull();
    }
    expect(dialog).toHaveTextContent("127.0.0.1:31337");
    expect(dialog).toHaveTextContent("alice · Production · connection epoch 7");
    expect(dialog).toHaveTextContent("Shared by 2 application windows");
    expect(dialog).toHaveTextContent("Job #4 · mTLS");
    expect(dialog).toHaveTextContent("Job #9 · HTTPS");
    expect(dialog).toHaveTextContent("all interfaces · port 8888");
    expect(dialog).toHaveTextContent("c2.example.test · port 443");
    expect(prepareStopAllJobs).toHaveBeenCalledOnce();

    if (style === "eva") {
      await user.keyboard("{Escape}");
      expect(dialog).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      await waitFor(() => expect(document.querySelector(".eu-dialog-backdrop--stop")).toBeNull());
      expect(executeStopPlan).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Stop all" }));
      await screen.findByRole("alertdialog", { name: "Stop all reviewed server jobs?" });
    }

    await user.click(screen.getByRole("button", { name: "Stop 2 jobs" }));
    expect(executeStopPlan).toHaveBeenCalledWith({
      token: "plan-token",
      removeManagedFirewallRule: false,
    });
  });
});
