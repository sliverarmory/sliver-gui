import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EvaCountdownDigits } from "./seven-seg";

const start = Date.parse("2026-12-11T12:00:00Z");

function frameClock() {
  let elapsed = 0;
  let nextId = 0;
  const pending = new Map<number, FrameRequestCallback>();
  vi.spyOn(Date, "now").mockImplementation(() => start + elapsed);
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const request = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = ++nextId;
    pending.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => { pending.delete(id); });
  return {
    pending,
    request,
    frame(at: number) {
      elapsed = at;
      act(() => {
        const frame = [...pending.values()];
        pending.clear();
        for (const callback of frame) callback(elapsed);
      });
    },
    setVisibility(state: DocumentVisibilityState, at: number) {
      elapsed = at;
      visibility.mockReturnValue(state);
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    },
  };
}

function digits(deadlineMs: number | undefined) {
  return <EvaCountdownDigits deadlineMs={deadlineMs} label="Time remaining" right={100} centerY={12} />;
}

function expectValue(value: string) {
  expect(screen.getByRole("img", { name: `Time remaining: ${value}` })).toHaveAttribute("data-value", value);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EvaCountdownDigits", () => {
  it("samples the deadline on each frame, stops at zero, and resumes for a renewed deadline", () => {
    const clock = frameClock();
    const view = render(digits(start + 60_340));
    expectValue("1:00.34");
    expect(clock.pending.size).toBe(1);
    clock.frame(700);
    expectValue("0:59.64");
    clock.frame(59_890);
    expectValue("0:00.45");
    clock.frame(60_340);
    expectValue("0:00.00");
    expect(clock.pending.size).toBe(0);

    clock.frame(61_000);
    view.rerender(digits(start + 73_170));
    expectValue("0:12.17");
    expect(clock.pending.size).toBe(1);
    clock.frame(61_140);
    expectValue("0:12.03");
    view.unmount();
    expect(clock.pending.size).toBe(0);
  });

  it("releases the hidden document's frame and resumes at the actual time remaining", () => {
    const clock = frameClock();
    render(digits(start + 10_000));
    clock.setVisibility("hidden", 100);
    expect(clock.pending.size).toBe(0);
    clock.setVisibility("visible", 7_500);
    clock.frame(7_520);
    expectValue("0:02.48");
    expect(clock.pending.size).toBe(1);
    clock.setVisibility("hidden", 7_530);
    clock.setVisibility("visible", 12_000);
    clock.frame(12_010);
    expectValue("0:00.00");
    expect(clock.pending.size).toBe(0);
  });

  it("shows an unavailable reading without requesting frames until a deadline arrives", () => {
    const clock = frameClock();
    const view = render(digits(undefined));
    expectValue("—");
    view.rerender(digits(Number.NaN));
    expectValue("—");
    expect(clock.request).not.toHaveBeenCalled();
    view.rerender(digits(start + 1_000));
    expect(clock.pending.size).toBe(1);
    view.rerender(digits(undefined));
    expectValue("—");
    expect(clock.pending.size).toBe(0);
  });
});
