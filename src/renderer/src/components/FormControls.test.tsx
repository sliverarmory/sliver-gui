import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { faApple, faLinux, faWindows } from "@fortawesome/free-brands-svg-icons";
import { faDice, faListOl } from "@fortawesome/free-solid-svg-icons";
import {
  CalendarDateTime,
  resetLocalTimeZone,
  setLocalTimeZone,
} from "@internationalized/date";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { useState } from "react";
import { Button } from "@heroui/react";
import { InterfaceStyleContext } from "../eva/use-eva-interface";

import {
  AreaField,
  DateTimePickerField,
  Field,
  SelectField,
  SettingsSwitchRow,
  SwitchRow,
  parseAbsoluteDateTimeValue,
  selectFieldValueFromKey,
  serializeAbsoluteDateTimeValue,
} from "./FormControls";

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  cleanup();
  resetLocalTimeZone();
});

describe("form field validation", () => {
  it("exposes text and textarea errors through HeroUI's invalid field state", () => {
    render(
      <>
        <Field
          error="Build name may use letters, numbers, dots, dashes, and underscores only."
          label="Build name"
          value="bad/name"
          onChange={() => undefined}
        />
        <AreaField
          error="Unsupported C2 protocol 'ftp'."
          label="C2 endpoints"
          value="ftp://c2.example.test"
          onChange={() => undefined}
        />
      </>,
    );

    expect(screen.getByRole("textbox", { name: "Build name" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByRole("textbox", { name: "C2 endpoints" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByText(/Build name may use letters/i)).toBeInTheDocument();
    expect(screen.getByText(/Unsupported C2 protocol/i)).toBeInTheDocument();
  });

  it("keeps an action beside a textarea label without changing its accessible name", () => {
    render(
      <AreaField
        action={<Button>Add listener</Button>}
        label="C2 endpoints"
        value="mtls://c2.example:8888"
        onChange={() => undefined}
      />,
    );

    expect(screen.getByRole("textbox", { name: "C2 endpoints" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add listener" })).toBeInTheDocument();
  });
});

describe("DateTimePickerField", () => {
  it("displays absolute values in the local zone without changing their instant", () => {
    setLocalTimeZone("America/Phoenix");

    const value = parseAbsoluteDateTimeValue("2026-09-17T04:05:00Z");

    expect(value).toMatchObject({
      year: 2026,
      month: 9,
      day: 16,
      hour: 21,
      minute: 5,
      timeZone: "America/Phoenix",
    });
    expect(serializeAbsoluteDateTimeValue(value)).toBe("2026-09-17T04:05:00.000Z");
  });

  it("serializes a locally selected date and time as RFC 3339", () => {
    setLocalTimeZone("America/Phoenix");

    expect(
      serializeAbsoluteDateTimeValue(new CalendarDateTime(2026, 9, 16, 21, 5)),
    ).toBe("2026-09-17T04:05:00.000Z");
  });

  it("renders HeroUI date segments while keeping its form input out of the tab order", () => {
    const { container } = render(
      <DateTimePickerField label="Not after" value="" onChange={() => undefined} />,
    );

    expect(screen.getByText("Not after")).toBeInTheDocument();
    expect(screen.getAllByRole("spinbutton").length).toBeGreaterThan(1);
    expect(container.querySelector('input[type="datetime-local"]')).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });

  it("opens a populated calendar and clears the selected instant", async () => {
    setLocalTimeZone("America/Phoenix");
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(
      <DateTimePickerField
        label="Not after"
        value="2026-09-17T04:05:00Z"
        onChange={onChange}
      />,
    );
    const trigger = container.querySelector('[data-slot="date-picker-trigger"]');
    if (!(trigger instanceof HTMLElement)) throw new Error("Date picker trigger is missing");

    await user.click(trigger);

    const cells = Array.from(document.querySelectorAll('[data-slot="calendar-cell"]'));
    expect(cells.length).toBeGreaterThan(20);
    expect(cells.some((cell) => cell.textContent?.trim() === "16")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenLastCalledWith("");
  });
});

describe("SelectField iconography", () => {
  it("accepts only keys represented by the first-party option set", () => {
    const options = [
      { value: "windows", label: "Windows", icon: faWindows },
      { value: "darwin", label: "macOS", icon: faApple },
    ] as const;

    expect(selectFieldValueFromKey(options, "darwin")).toBe("darwin");
    expect(selectFieldValueFromKey(options, "freebsd")).toBeUndefined();
    expect(selectFieldValueFromKey(options, ["darwin"])).toBeUndefined();
    expect(selectFieldValueFromKey(options, null)).toBeUndefined();
  });

  it("renders the selected OS brand and the icons for every OS option", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SelectField
        label="Operating system"
        value="windows"
        onChange={onChange}
        options={[
          { value: "windows", label: "Windows", icon: faWindows },
          { value: "darwin", label: "macOS", icon: faApple },
          { value: "linux", label: "Linux", icon: faLinux },
        ]}
      />,
    );

    const trigger = screen.getByRole("button", { name: /Operating system/i });
    expect(trigger.querySelector('svg[data-icon="windows"]')).toBeInTheDocument();

    await user.click(trigger);

    expect(within(screen.getByRole("option", { name: "Windows" })).getByText("Windows"))
      .toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Windows" }).querySelector('svg[data-icon="windows"]'))
      .toBeInTheDocument();
    expect(screen.getByRole("option", { name: "macOS" }).querySelector('svg[data-icon="apple"]'))
      .toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Linux" }).querySelector('svg[data-icon="linux"]'))
      .toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "macOS" }));
    expect(onChange).toHaveBeenCalledWith("darwin");
  });

  it("preserves the empty connection-strategy value", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SelectField
        label="Connection strategy"
        value="r"
        onChange={onChange}
        options={[
          { value: "", label: "Sequential", icon: faListOl },
          { value: "r", label: "Random", icon: faDice },
        ]}
      />,
    );

    const trigger = screen.getByRole("button", { name: /Connection strategy/i });
    expect(trigger.querySelector('svg[data-icon="dice"]')).toBeInTheDocument();
    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Sequential" }));

    expect(onChange).toHaveBeenCalledWith("");
  });
});

describe("SwitchRow settings layout", () => {
  it("keeps the Eva preference switch controlled, labeled and keyboard accessible", async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    const label = "Reduce motion";
    const description = "Limit animation in the interface.";
    const preference = (style: "eva" | "classic", selected: boolean, disabled = false) =>
      <InterfaceStyleContext value={style}>
        <SettingsSwitchRow label={label} description={description} selected={selected} disabled={disabled} onChange={changed} />
      </InterfaceStyleContext>;
    const { rerender } = render(preference("eva", false));
    const toggle = screen.getByRole("switch", { name: label });
    expect(toggle).toHaveClass("eu-switch");
    expect(toggle.querySelector(".eu-switch-thumb")).toBeInTheDocument();
    expect(toggle).toHaveAccessibleDescription(description);

    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard("[Space]");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith(true);
    expect(toggle).not.toBeChecked();
    rerender(preference("eva", true));
    expect(toggle).toBeChecked();
    await user.click(screen.getByText(description));
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenLastCalledWith(false);
    expect(toggle).toBeChecked();

    rerender(preference("eva", true, true));
    expect(toggle).toBeDisabled();
    await user.click(screen.getByText(label));
    expect(changed).toHaveBeenCalledTimes(2);
    rerender(preference("classic", true));
    const classic = screen.getByRole("switch", { name: label });
    expect(classic).toBeChecked();
    expect(classic.closest(".cell-switch")).toBeInTheDocument();
  });

  it("keeps the copy first, the control last, and toggles from the full row", async () => {
    const user = userEvent.setup();

    function ControlledSwitchRow() {
      const [selected, setSelected] = useState(false);
      return (
        <SwitchRow
          description="Enable target-specific defensive evasion at compile time."
          label="Evasion"
          selected={selected}
          onChange={setSelected}
        />
      );
    }

    render(<ControlledSwitchRow />);

    const toggle = screen.getByRole("switch", { name: "Evasion" });
    const trigger = toggle.closest(".cell-switch")?.querySelector('[data-slot="cell-switch-trigger"]');
    const copy = screen.getByText("Evasion").parentElement;
    const description = screen.getByText(
      "Enable target-specific defensive evasion at compile time.",
    );
    const control = trigger?.querySelector('[data-slot="cell-switch-control"]');

    expect(trigger).not.toBeNull();
    if (!(trigger instanceof HTMLElement)) throw new Error("CellSwitch trigger is missing");
    expect(trigger).toContainElement(copy);
    expect(copy).toContainElement(description);
    expect(copy?.nextElementSibling).toBe(control);
    expect(trigger?.lastElementChild).toBe(control);
    expect(toggle).not.toBeChecked();

    await user.click(trigger);
    expect(toggle).toBeChecked();
  });

  it("preserves the disabled state for unavailable configuration options", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <SwitchRow
        disabled
        description="Invoke shared-library entry behavior when the module loads."
        label="Run at load"
        selected
        onChange={onChange}
      />,
    );

    const toggle = screen.getByRole("switch", { name: "Run at load" });
    expect(toggle).toBeDisabled();
    await user.click(screen.getByText("Run at load"));
    expect(toggle).toBeChecked();
    expect(onChange).not.toHaveBeenCalled();
  });
});
