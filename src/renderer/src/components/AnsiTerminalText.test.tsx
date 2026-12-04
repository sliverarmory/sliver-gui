import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AnsiTerminalText, parseAnsiTerminalText } from "./AnsiTerminalText";

describe("AnsiTerminalText", () => {
  it("renders Sliver SGR colors and restores the default foreground", () => {
    const runs = parseAnsiTerminalText("before \u001b[36mINFO\u001b[0m after");
    expect(runs.map(({ text }) => text)).toEqual(["before ", "INFO", " after"]);
    expect(runs[0]?.style).not.toHaveProperty("color");
    expect(runs[1]?.style).toMatchObject({ color: "#11a8cd" });
    expect(runs[2]?.style).not.toHaveProperty("color");
  });

  it("handles SGR split between installation output chunks", () => {
    const chunks = ["start \u001b[3", "6mINFO\u001b[", "0m done"];
    expect(parseAnsiTerminalText(chunks.join(""))).toEqual([
      { text: "start ", style: {} },
      { text: "INFO", style: { color: "#11a8cd" } },
      { text: " done", style: {} },
    ]);
  });

  it("supports bold, background, indexed, and RGB colors", () => {
    const runs = parseAnsiTerminalText("\u001b[1;43mA\u001b[38;5;196mB\u001b[48;2;1;2;3mC\u001b[22;39;49mD");
    expect(runs[0]?.style).toMatchObject({ fontWeight: 700, backgroundColor: "#e5e510" });
    expect(runs[1]?.style).toMatchObject({ color: "rgb(255, 0, 0)" });
    expect(runs[2]?.style).toMatchObject({ backgroundColor: "rgb(1, 2, 3)" });
    expect(runs[3]?.style).toEqual({});
  });

  it("discards non-text terminal controls and keeps output as escaped React text", () => {
    const output = "\u001b]52;c;clipboard\u0007\u001b[2J\u001b(0\u0090hidden\u009c<script>alert(1)</script>\u202e";
    const view = render(<div data-testid="terminal"><AnsiTerminalText text={output} /></div>);
    const terminal = screen.getByTestId("terminal");
    expect(terminal.textContent).toBe("<script>alert(1)</script>\\u202e");
    expect(terminal.querySelector("script")).toBeNull();
    view.unmount();
  });

  it("drops incomplete escape sequences until a later complete render", () => {
    expect(parseAnsiTerminalText("ready \u001b[36").map(({ text }) => text)).toEqual(["ready "]);
    expect(parseAnsiTerminalText("ready \u001b[36mINFO")[1]).toMatchObject({ text: "INFO", style: { color: "#11a8cd" } });
  });
});
