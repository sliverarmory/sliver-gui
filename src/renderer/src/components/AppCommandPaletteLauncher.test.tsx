import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { faGear } from "@fortawesome/free-solid-svg-icons";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SliverDesktopAPI } from "../../../shared/contracts";
import { useRendererTestEnvironment } from "../../../tests/renderer-test-helpers";
import { InterfaceStyleContext } from "../eva/use-eva-interface";
import { AppCommandPaletteLauncher } from "./AppCommandPaletteLauncher";
import type { AppCommandPaletteCommand } from "./AppCommandPalette";

useRendererTestEnvironment();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function installPaletteAPI() {
  const unsubscribe = vi.fn();
  const subscribe = vi.fn<SliverDesktopAPI["onCommandPaletteRequested"]>(() => unsubscribe);
  vi.stubGlobal("sliver", { onCommandPaletteRequested: subscribe });
  return { subscribe, unsubscribe };
}

function commands(): readonly AppCommandPaletteCommand[] {
  return [{
    id: "settings",
    group: "Navigate",
    icon: faGear,
    label: "Settings",
    description: "Configure the app.",
    onAction: vi.fn(),
  }];
}

describe("AppCommandPaletteLauncher", () => {
  it.each(["classic", "eva"] as const)("opens by pointer and restores trigger focus after Escape in %s", async (style) => {
    const user = userEvent.setup();
    installPaletteAPI();
    render(
      <InterfaceStyleContext value={style}>
        <AppCommandPaletteLauncher commands={commands()} shortcut="mod+k" />
      </InterfaceStyleContext>,
    );
    const trigger = screen.getByRole("button", { name: "Open command palette" });
    await user.click(trigger);
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    const search = screen.getByRole("searchbox", { name: "Search commands" });
    await waitFor(() => expect(search).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());

    await user.click(trigger);
    expect(await screen.findByRole("searchbox", { name: "Search commands" })).toHaveValue("");
  });

  it("toggles from one native subscription, restores prior focus, and unsubscribes on unmount", async () => {
    const { subscribe, unsubscribe } = installPaletteAPI();
    const { rerender, unmount } = render(
      <>
        <button type="button">Current workspace action</button>
        <AppCommandPaletteLauncher commands={commands()} shortcut="mod+k" />
      </>,
    );
    expect(subscribe).toHaveBeenCalledOnce();
    const requestPalette = subscribe.mock.calls[0]![0];
    const workspaceAction = screen.getByRole("button", { name: "Current workspace action" });
    workspaceAction.focus();
    act(() => requestPalette());
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("searchbox", { name: "Search commands" })).toHaveFocus());
    act(() => requestPalette());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument());
    await waitFor(() => expect(workspaceAction).toHaveFocus());

    rerender(
      <>
        <button type="button">Current workspace action</button>
        <AppCommandPaletteLauncher commands={commands()} shortcut="mod+shift+p" />
      </>,
    );
    expect(subscribe).toHaveBeenCalledOnce();
    expect(unsubscribe).not.toHaveBeenCalled();
    act(() => requestPalette());
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
