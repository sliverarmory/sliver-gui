import { toast } from "@heroui/react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRendererTestEnvironment } from "../../../tests/renderer-test-helpers";
import { NotificationToasts } from "./NotificationToasts";
import { InterfaceStyleContext } from "./use-eva-interface";

useRendererTestEnvironment();
afterEach(() => {
  cleanup();
  toast.clear();
});

function notifications(style: "classic" | "eva") {
  return <InterfaceStyleContext value={style}><NotificationToasts /></InterfaceStyleContext>;
}

describe("NotificationToasts", () => {
  it("changes an open banner in place and restores the default Classic presentation", () => {
    const onClose = vi.fn();
    const key = toast.success("Saved", { description: "Appearance updated", timeout: 0, onClose });
    const view = render(notifications("classic"));
    const banner = screen.getByRole("alertdialog", { name: "Saved" });
    expect(banner).toHaveAttribute("data-placement", "bottom");
    expect(banner).not.toHaveClass("eu-toast");
    expect(banner.querySelector('[data-slot="toast-default-icon"]')).toBeInTheDocument();

    view.rerender(notifications("eva"));
    expect(screen.getByRole("alertdialog", { name: "Saved" })).toBe(banner);
    expect(banner).toHaveClass("eu-toast");
    expect(banner).toHaveAttribute("data-variant", "mint");
    expect(banner).toHaveAccessibleDescription("Appearance updated");
    expect(banner.querySelector(".eu-toast-jp")).toHaveAttribute("aria-hidden", "true");
    expect(banner.querySelector(".eu-toast-msg")).toHaveTextContent("Appearance updated");
    expect(banner.querySelector('[data-slot="toast-default-icon"]')).toBeNull();
    expect(within(banner).getByRole("button", { name: "Close" })).toHaveClass("eu-toast-x");

    act(() => { toast.update(key, "Save failed", { variant: "danger" }); });
    expect(screen.getByRole("alertdialog", { name: "Save failed" })).toBe(banner);
    expect(banner).toHaveAttribute("data-variant", "emergency");
    view.rerender(notifications("classic"));
    expect(banner).toHaveClass("toast--danger");
    expect(banner).not.toHaveClass("eu-toast");
    expect(screen.getByRole("button", { name: "Close" })).toHaveClass("toast__close-button");
    expect(toast.getQueue().visibleToasts.map((item) => item.key)).toEqual([key]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps four banners at the bottom and dismisses only the selected one", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    for (let index = 1; index <= 4; index++) toast.info(`Notice ${index}`, { timeout: 0 });
    toast.warning("Unsaved changes", { timeout: 0, onClose });
    render(notifications("eva"));
    expect(screen.getByRole("region")).toHaveClass("toast-region--bottom");
    expect(screen.getAllByRole("alertdialog")).toHaveLength(4);
    const warning = screen.getByRole("alertdialog", { name: "Unsaved changes" });
    expect(warning).toHaveAttribute("data-variant", "amber");
    within(warning).getByRole("button", { name: "Close" }).focus();
    await user.keyboard("{Enter}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(warning).not.toBeInTheDocument();
    expect(screen.getAllByRole("alertdialog")).toHaveLength(4);
  });

  it("preserves custom indicators, actions and loading updates", async () => {
    const user = userEvent.setup();
    const onPress = vi.fn();
    const key = toast("Saving", { timeout: 0, isLoading: true });
    render(notifications("eva"));
    const banner = screen.getByRole("alertdialog", { name: "Saving" });
    expect(banner.querySelector('[data-slot="spinner"]')).toBeInTheDocument();
    act(() => {
      toast.update(key, "Saved", { indicator: <span>✓</span>, actionProps: { children: "Undo", onPress } });
    });
    expect(within(banner).getByText("✓")).toBeInTheDocument();
    expect(banner.querySelector(".eu-toast-jp")).toBeNull();
    await user.click(within(banner).getByRole("button", { name: "Undo" }));
    expect(onPress).toHaveBeenCalledOnce();
  });
});
