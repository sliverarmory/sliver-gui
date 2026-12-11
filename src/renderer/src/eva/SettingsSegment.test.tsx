import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRendererTestEnvironment } from "../../../tests/renderer-test-helpers";
import { SettingsSegment } from "./SettingsSegment";

useRendererTestEnvironment();
afterEach(cleanup);

describe("SettingsSegment", () => {
  it("retains keyboard focus on the selected interface after switching implementations", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    const choices = (style: "classic" | "eva", disabled = false) => (
      <SettingsSegment aria-label="Interface style" eva={style === "eva"} disabled={disabled} value={style}
        onChange={change} options={[["classic", "Classic"], ["eva", "Eva UI"]]} />
    );
    const view = render(choices("classic"));
    await user.click(screen.getByRole("radio", { name: "Eva UI" }));
    expect(change).toHaveBeenLastCalledWith("eva");
    view.rerender(choices("classic", true));
    view.rerender(choices("eva", true));
    view.rerender(choices("eva"));
    const eva = screen.getByRole("radio", { name: "Eva UI", checked: true });
    expect(eva).toHaveFocus();
    expect(eva).toHaveClass("eu-seg-item");
    expect(screen.getByRole("radiogroup", { name: "Interface style" })).toHaveClass("eu-seg");

    await user.keyboard("{ArrowLeft}");
    expect(change).toHaveBeenLastCalledWith("classic");
    view.rerender(choices("classic"));
    const classic = screen.getByRole("radio", { name: "Classic", checked: true });
    expect(classic).toHaveFocus();
    expect(classic).not.toHaveClass("eu-seg-item");
  });

  it("keeps localized choices labeled and ignores attempts to select a disabled option", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    const group = (disabled: boolean) => <>
      <p id="theme-label">Farbschema</p>
      <SettingsSegment aria-labelledby="theme-label" eva disabled={disabled} value="dark"
        options={[["system", "System"], ["light", "Hell"], ["dark", "Dunkel"]]} onChange={change} />
    </>;
    const view = render(group(true));
    const choices = within(screen.getByRole("radiogroup", { name: "Farbschema" }));
    const light = choices.getByRole("radio", { name: "Hell" });
    expect(light).toHaveAttribute("aria-disabled", "true");
    expect(choices.getByRole("radio", { name: "Dunkel" })).toBeChecked();
    await user.click(light);
    expect(change).not.toHaveBeenCalled();
    view.rerender(group(false));
    await user.click(light);
    expect(change).toHaveBeenCalledExactlyOnceWith("light");
  });

  it("leaves focus alone after a color change within Classic", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    const choices = (theme: "light" | "dark") => (
      <SettingsSegment aria-label="Color theme" eva={false} disabled={false} value={theme}
        onChange={change} options={[["light", "Light"], ["dark", "Dark"]]} />
    );
    const view = render(choices("light"));
    const dark = screen.getByRole("radio", { name: "Dark" });
    await user.click(dark);
    expect(change).toHaveBeenCalledExactlyOnceWith("dark");
    act(() => dark.blur());
    view.rerender(choices("dark"));
    expect(dark).toBeChecked();
    expect(document.body).toHaveFocus();
  });
});
