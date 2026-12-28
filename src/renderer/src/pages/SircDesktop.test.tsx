import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRendererTestEnvironment } from "../../../tests/renderer-test-helpers";
import { SircDesktop, useSircDesktop } from "./SircDesktop";
import { adjustWindow, arrangeWindows } from "./sirc-desktop-layout";

useRendererTestEnvironment({ pointerCapture: true });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const keys = ["status", "channel", "query"];
const size = { width: 1001, height: 733 };

describe("sIRC window layout", () => {
  it("tiles in rows or columns, with adjacent edges even at odd sizes", () => {
    const horizontal = arrangeWindows("horizontal", 3, size);
    const vertical = arrangeWindows("vertical", 3, size);
    expect(horizontal.map(rect => rect.left)).toEqual([0, 0, 0]);
    expect(horizontal.map(rect => rect.top)).toEqual([0, 244, 489]);
    expect(vertical.map(rect => rect.left)).toEqual([0, 334, 667]);
    expect(vertical.map(rect => rect.top)).toEqual([0, 0, 0]);
    for (const mode of ["horizontal", "vertical"] as const) {
      for (const count of [1, 3, 5, 10, 15]) {
        const tiled = arrangeWindows(mode, count, size);
        const height = Math.max(...tiled.map(rect => rect.top + rect.height));
        expect(tiled.reduce((total, rect) => total + rect.width * rect.height, 0)).toBe(size.width * height);
        for (const [i, a] of tiled.entries()) {
          expect(a.width).toBeGreaterThanOrEqual(284);
          expect(a.height).toBeGreaterThanOrEqual(180);
          for (const b of tiled.slice(i + 1)) {
            expect(a.left + a.width <= b.left || b.left + b.width <= a.left ||
              a.top + a.height <= b.top || b.top + b.height <= a.top).toBe(true);
          }
        }
      }
    }
  });

  it("offsets cascaded captions and constrains movement and sizing to the workspace", () => {
    const frames = arrangeWindows("cascade", 3, size);
    expect(frames.map(rect => rect.left)).toEqual([0, 24, 48]);
    expect(frames.map(rect => rect.top)).toEqual([0, 24, 48]);
    const rect = frames[2]!;
    expect(adjustWindow(rect, size, false, -500, -500)).toMatchObject({ left: 0, top: 0 });
    expect(adjustWindow(rect, size, true, -5000, -5000)).toMatchObject({ width: 284, height: 180 });
    expect(adjustWindow(rect, size, true, 5000, 5000)).toMatchObject({ width: 953, height: 685 });
    expect(adjustWindow(rect, { width: 270, height: 190 })).toEqual({ left: 0, top: 0, width: 270, height: 190 });
  });

  it("minimizes without closing, restores the last active child and removes stale placement on close", () => {
    const { result, rerender } = renderHook(({ windows }) => {
      const [current, change] = useState("channel");
      return { ui: useSircDesktop(windows, current, change), change };
    }, { initialProps: { windows: keys } });
    expect(result.current.ui.visibleKeys).toEqual(["channel"]);
    act(() => result.current.ui.arrange("horizontal"));
    expect(result.current.ui.visibleKeys).toEqual(keys);
    act(() => result.current.ui.activate("query"));
    act(() => result.current.ui.minimize("query"));
    expect(result.current.ui.activeKey).toBe("channel");
    expect(result.current.ui.visibleKeys).toEqual(["status", "channel"]);
    act(() => result.current.ui.minimizeAll());
    expect(result.current.ui.activeKey).toBeUndefined();
    expect(result.current.ui.visibleKeys).toEqual([]);
    act(() => result.current.ui.activate("channel"));
    expect(result.current.ui.visibleKeys).toEqual(["channel"]);
    act(() => result.current.change("query"));
    expect(result.current.ui.visibleKeys).toEqual(["channel", "query"]);
    act(() => result.current.ui.place("channel", { ...size, left: 0, top: 0 }));
    act(() => result.current.ui.minimize("channel"));
    rerender({ windows: ["status", "query"] });
    rerender({ windows: keys });
    expect(result.current.ui.isMinimized("channel")).toBe(false);
    expect(result.current.ui.frames.has("channel")).toBe(false);
  });

  it("restores the selected child as the frontmost once the catalog is ready and when arranging after minimize all", () => {
    const { result, rerender } = renderHook(({ windows }) => useSircDesktop(windows, "channel", () => undefined),
      { initialProps: { windows: ["status"] } });
    expect(result.current.visibleKeys).toEqual(["status"]);
    rerender({ windows: keys });
    expect(result.current.stack.at(-1)).toBe("channel");
    act(() => result.current.minimizeAll());
    act(() => result.current.arrange("vertical"));
    expect(result.current.visibleKeys).toEqual(keys);
    expect(result.current.activeKey).toBe("channel");
    act(() => result.current.minimize("query"));
    act(() => result.current.arrange("horizontal"));
    expect(result.current.visibleKeys).toEqual(["status", "channel"]);
    act(() => result.current.restoreAll());
    expect(result.current.visibleKeys).toEqual(keys);
  });

  it("raises a child without rearranging it, resizes and moves by keyboard, and restores after maximizing", () => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(size.width);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(size.height);
    function Demo() {
      const [selected, select] = useState("channel");
      const desktop = useSircDesktop(keys, selected, select);
      return <>
        <button onClick={() => desktop.arrange("cascade")}>Cascade</button>
        <SircDesktop desktop={desktop} resizeLabel="Resize">
          {({ key, captionProps }) => <header {...captionProps}>{key}</header>}
        </SircDesktop>
      </>;
    }
    render(<Demo />);
    expect(screen.queryByText("query")).toBeNull();
    fireEvent.click(screen.getByText("Cascade"));
    const header = screen.getByText("status");
    const child = header.parentElement!;
    expect(screen.getByText("channel").parentElement!.style.left).toBe("48px");
    fireEvent.focus(header);
    expect(child).toHaveAttribute("data-active", "true");
    expect(child.style.left).toBe("0px");
    const grip = screen.getAllByLabelText("Resize")[0]!;
    const original = parseFloat(child.style.width);
    fireEvent.keyDown(grip, { key: "ArrowLeft" });
    expect(child.style.width).toBe(`${original - 12}px`);
    fireEvent.keyDown(grip, { key: "ArrowRight", shiftKey: true });
    expect(child.style.left).toBe("12px");
    fireEvent.doubleClick(header);
    expect(screen.queryByText("query")).toBeNull();
    expect(screen.queryByLabelText("Resize")).toBeNull();
    fireEvent.doubleClick(header);
    expect(child.style.left).toBe("12px");
    expect(child.style.width).toBe(`${original - 12}px`);
  });

  it("allows a caption click, suppresses a click following a drag, and resizes by the grip", () => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(size.width);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(size.height);
    const click = vi.fn();
    function Demo() {
      const desktop = useSircDesktop(["channel"], "channel", () => undefined);
      return <>
        <button onClick={() => desktop.restore("channel")}>Restore</button>
        <SircDesktop desktop={desktop} resizeLabel="Resize">
          {({ captionProps }) => <header {...captionProps}><button className="sirc-caption" onClick={click}>Topic</button></header>}
        </SircDesktop>
      </>;
    }
    render(<Demo />);
    fireEvent.click(screen.getByText("Restore"));
    const caption = screen.getByText("Topic");
    const child = caption.closest<HTMLElement>(".sirc-child-window")!;
    function drag(element: HTMLElement, dx: number, dy: number) {
      fireEvent.pointerDown(element, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(element, { pointerId: 1, clientX: 10 + dx, clientY: 10 + dy });
      fireEvent.lostPointerCapture(element, { pointerId: 1 });
      fireEvent.click(element, { detail: 1 });
    }
    drag(caption, 1, 1);
    expect(click).toHaveBeenCalledTimes(1);
    drag(caption, 45, 52);
    expect(click).toHaveBeenCalledTimes(1);
    expect(child.style.left).toBe("45px");
    expect(child.style.top).toBe("52px");
    const width = parseFloat(child.style.width);
    drag(screen.getByLabelText("Resize"), -20, 40);
    expect(child.style.width).toBe(`${width - 20}px`);
  });
});
