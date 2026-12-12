import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { deferred, useRendererTestEnvironment } from "../../../tests/renderer-test-helpers";
import { SavedConfigSelector } from "./SavedConfigSelector";
import { ApplicationLocaleProvider } from "../i18n/ApplicationLocaleProvider";
import { InterfaceStyleContext } from "../eva/use-eva-interface";

useRendererTestEnvironment();

afterEach(() => {
  cleanup();
});

const CONFIGS = [
  {
    id: "config-one",
    fileName: "/Users/example/.sliver-client/configs/red-team.cfg",
    displayName: "Red team",
    operator: "alice",
    lhost: "c2.example.test",
    lport: 31337,
    transport: "mtls" as const,
    modifiedAt: "2026-08-08T12:00:00.000Z",
    origin: "preexisting" as const,
    removal: "detach" as const,
    availability: "available" as const,
  },
  {
    id: "config-two",
    fileName: "wireguard.cfg",
    displayName: "Field operator",
    operator: "bob",
    lhost: "2001:db8::8",
    lport: 51820,
    transport: "wireguard" as const,
    modifiedAt: "2026-08-07T12:00:00.000Z",
    origin: "preexisting" as const,
    removal: "detach" as const,
    availability: "deferred" as const,
    unavailableReason: "WireGuard operator connections are deferred for this milestone",
  },
  {
    id: "config-three",
    fileName: "lab.cfg",
    displayName: "Imported lab",
    operator: "charlie",
    lhost: "lab.example.test",
    lport: 8888,
    transport: "mtls" as const,
    modifiedAt: "2026-08-06T12:00:00.000Z",
    origin: "imported" as const,
    removal: "detach" as const,
    availability: "available" as const,
  },
];

function renderSelector(overrides: Partial<React.ComponentProps<typeof SavedConfigSelector>> = {}) {
  const props: React.ComponentProps<typeof SavedConfigSelector> = {
    isOpen: true,
    configs: CONFIGS,
    onChooseFile: vi.fn(),
    onConnect: vi.fn(),
    onImport: vi.fn(),
    onOpenCloudDeployment: vi.fn(),
    onOpenLocalDeployment: vi.fn(),
    onOpenChange: vi.fn(),
    onRefresh: vi.fn(),
    onRemove: vi.fn(),
    ...overrides,
  };
  return { ...render(<SavedConfigSelector {...props} />), props };
}

describe("SavedConfigSelector", () => {
  it("keeps the open import form when switching its actions back to Classic", async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderSelector();
    const dialog = (style: "eva" | "classic") => (
      <InterfaceStyleContext value={style}><SavedConfigSelector {...props} /></InterfaceStyleContext>
    );
    rerender(dialog("eva"));
    const openForm = screen.getByRole("button", { name: "Import file" });
    expect(openForm).toHaveClass("eu-btn");
    openForm.focus();
    await user.keyboard("{Enter}");
    const name = screen.getByRole("textbox", { name: "Local configuration name" });
    await user.type(name, "Local draft");
    rerender(dialog("classic"));
    expect(name).toHaveFocus();
    expect(name).toHaveValue("Local draft");
    expect(screen.getByRole("button", { name: "Import file" })).toHaveClass("button");
    await user.click(screen.getByRole("button", { name: "Cancel import" }));
    expect(name).not.toBeInTheDocument();
    expect(props.onImport).not.toHaveBeenCalled();
  });

  it("renders German and Brazilian Portuguese labels without changing configuration values", () => {
    const { rerender, props } = renderSelector();
    rerender(<ApplicationLocaleProvider language="de"><SavedConfigSelector {...props} /></ApplicationLocaleProvider>);
    expect(screen.getByRole("dialog", { name: "Gespeicherte Konfigurationen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verbinden" })).toBeInTheDocument();
    expect(screen.getByText("red-team.cfg")).toBeInTheDocument();
    expect(screen.queryByText(/Users\/example/)).not.toBeInTheDocument();

    rerender(<ApplicationLocaleProvider language="pt-BR"><SavedConfigSelector {...props} /></ApplicationLocaleProvider>);
    expect(screen.getByRole("dialog", { name: "Configurações salvas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conectar" })).toBeInTheDocument();
  });

  it("shows operator and connection metadata without exposing a source path", () => {
    renderSelector();

    expect(screen.getByRole("dialog", { name: "Saved configurations" })).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByText("red-team.cfg")).toBeInTheDocument();
    expect(screen.getByText("c2.example.test:31337")).toBeInTheDocument();
    expect(screen.getByText("WireGuard")).toBeInTheDocument();
    expect(screen.getByText("Deferred")).toBeInTheDocument();
    expect(screen.getByText("Imported")).toBeInTheDocument();
    expect(screen.queryByText(/Users\/example/)).not.toBeInTheDocument();
  });

  it("uses the selected saved configuration for the primary action", async () => {
    const user = userEvent.setup();
    const onConnect = vi.fn();
    renderSelector({ onConnect });

    await user.click(screen.getByRole("option", { name: /charlie/i }));
    await user.click(screen.getByRole("button", { name: "Connect" }));

    expect(onConnect).toHaveBeenCalledWith(CONFIGS[2]);
  });

  it("does not submit an opaque config ID while the catalog is refreshing", async () => {
    const user = userEvent.setup();
    const onConnect = vi.fn();
    renderSelector({ isLoading: true, onConnect });

    expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Connect" }));
    expect(onConnect).not.toHaveBeenCalled();
  });

  it("keeps refresh, referenced import, and one-off external selection distinct", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    const onChooseFile = vi.fn();
    const onImport = vi.fn();
    renderSelector({ onChooseFile, onImport, onRefresh });

    await user.click(screen.getByRole("button", { name: "Refresh saved configurations" }));
    await user.click(screen.getByRole("button", { name: "Open file" }));
    await user.click(screen.getByRole("button", { name: "Import file" }));
    await user.type(screen.getByRole("textbox", { name: "Local configuration name" }), "  Production west  ");
    await user.click(screen.getByRole("button", { name: "Choose file and import" }));

    expect(onRefresh).toHaveBeenCalledOnce();
    expect(onChooseFile).toHaveBeenCalledOnce();
    expect(onImport).toHaveBeenCalledWith("Production west");
  });

  it("offers Cloud as the default Deploy action and Local from the arrow", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onOpenCloudDeployment = vi.fn();
    const onOpenLocalDeployment = vi.fn();
    renderSelector({ onOpenChange, onOpenCloudDeployment, onOpenLocalDeployment });

    const configurationActions = screen.getByRole("group", { name: "Configuration actions" });
    const dialogActions = screen.getByRole("group", { name: "Dialog actions" });
    expect(within(configurationActions).getAllByRole("button").map((button) => button.textContent?.trim()))
      .toEqual(["Forget", "Import file", "Open file"]);
    expect(within(dialogActions).getAllByRole("button").map((button) => button.textContent?.trim()))
      .toEqual(["Deploy", "", "Cancel", "Connect"]);

    await user.click(within(dialogActions).getByRole("button", { name: "Deploy" }));
    expect(onOpenCloudDeployment).toHaveBeenCalledOnce();
    await user.click(within(dialogActions).getByRole("button", { name: "Choose deployment destination" }));
    await user.click(screen.getByRole("menuitem", { name: "Local Manager" }));
    expect(onOpenLocalDeployment).toHaveBeenCalledOnce();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("keeps deferred WireGuard configurations unavailable", async () => {
    const user = userEvent.setup();
    const onConnect = vi.fn();
    renderSelector({ onConnect });

    const wireGuard = screen.getByRole("option", { name: /bob/i });
    expect(wireGuard).toHaveAttribute("aria-disabled", "true");
    await user.click(wireGuard);
    await user.click(screen.getByRole("button", { name: "Connect" }));

    expect(onConnect).toHaveBeenCalledWith(CONFIGS[0]);
  });

  it("confirms detach without offering to delete a pre-existing source file", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    renderSelector({ onRemove });

    await user.click(screen.getByRole("button", { name: "Forget" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Forget this configuration?" });
    expect(dialog).toHaveClass("alert-dialog__dialog");
    expect(document.querySelector(".eu-dialog-backdrop")).toBeNull();
    expect(dialog).toHaveTextContent("source file remains on disk");
    await user.click(screen.getByRole("button", { name: "Forget only" }));

    expect(onRemove).toHaveBeenCalledWith(CONFIGS[0]);
  });

  it("keeps the Eva forget confirmation open on error and cancels without dismissing the selector", async () => {
    const user = userEvent.setup();
    const result = deferred<void>();
    const onRemove = vi.fn(() => result.promise);
    const { props, rerender } = renderSelector({ onRemove });
    rerender(<InterfaceStyleContext value="eva"><SavedConfigSelector {...props} /></InterfaceStyleContext>);

    const trigger = screen.getByRole("button", { name: "Forget" });
    await user.click(trigger);
    const dialog = await screen.findByRole("alertdialog", { name: "Forget this configuration?" });
    expect(dialog).toHaveClass("eu-dialog");
    expect(dialog).toHaveAttribute("data-variant", "emergency");
    expect(document.querySelector(".eu-dialog-backdrop")).toHaveAttribute("data-open");
    expect(dialog).toHaveAccessibleDescription(/source file remains on disk/u);
    expect(dialog.closest("[inert]")).toBeNull();
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();
    expect(onRemove).not.toHaveBeenCalled();

    const confirm = within(dialog).getByRole("button", { name: "Forget only" });
    await user.click(confirm);
    expect(cancel).toBeDisabled();
    expect(confirm).toHaveAttribute("aria-busy", "true");
    await act(async () => result.reject(new Error("Unable to save changes")));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Unable to save changes");
    await user.click(cancel);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    await waitFor(() => expect(document.querySelector(".eu-dialog-backdrop")).toBeNull());
    expect(props.onOpenChange).not.toHaveBeenCalled();
    expect(onRemove).toHaveBeenCalledOnce();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("forgets an imported reference while keeping its source file", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    renderSelector({ onRemove });

    await user.click(screen.getByRole("option", { name: /charlie/i }));
    await user.click(screen.getByRole("button", { name: "Forget" }));
    const confirmation = await screen.findByRole("alertdialog", { name: "Forget this configuration?" });
    expect(confirmation).toHaveTextContent("source file remains on disk");
    expect(confirmation).not.toHaveTextContent("Delete");
    await user.click(screen.getByRole("button", { name: "Forget only" }));

    expect(onRemove).toHaveBeenCalledWith(CONFIGS[2]);
  });

  it("closes a removal confirmation when a catalog refresh invalidates its opaque ID", async () => {
    const user = userEvent.setup();
    const { rerender, props } = renderSelector();

    await user.click(screen.getByRole("button", { name: "Forget" }));
    expect(await screen.findByRole("alertdialog", { name: "Forget this configuration?" })).toBeInTheDocument();

    rerender(
      <SavedConfigSelector
        {...props}
        configs={CONFIGS.map((config, index) => ({ ...config, id: `refreshed-config-${index}` }))}
      />,
    );
    expect(screen.queryByRole("alertdialog", { name: "Forget this configuration?" })).not.toBeInTheDocument();
  });

  it("renders loading, error, and empty states", () => {
    const { rerender, props } = renderSelector({ configs: [], isLoading: true });
    expect(screen.getByText("Finding configurations")).toBeInTheDocument();

    rerender(<SavedConfigSelector {...props} configs={[]} isLoading={false} />);
    expect(screen.getByText("No saved configurations")).toBeInTheDocument();

    rerender(
      <SavedConfigSelector
        {...props}
        configs={[]}
        error="Configuration directory could not be read"
        isLoading={false}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Configuration directory could not be read");
    expect(screen.getByText("Couldn't load configurations")).toBeInTheDocument();
    expect(screen.queryByText("No saved configurations")).not.toBeInTheDocument();
  });
});
