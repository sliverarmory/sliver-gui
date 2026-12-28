import { useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { adjustWindow, arrangeWindows, type SircArrangement, type Size, type WindowRect } from "./sirc-desktop-layout";
import "./sirc-desktop.css";

type DesktopState = {
  mode: SircArrangement;
  maximized: boolean;
  minimized: string[];
  stack: string[];
  cascadeOrder: string[];
  frames: Map<string, WindowRect>;
};

function toFront(keys: readonly string[], key: string) {
  return [...keys.filter(item => item !== key), key];
}

/** Keep window placement separate from the client's active conversation and its lifetime. */
export function useSircDesktop(keys: readonly string[], selected: string, onActivate: (key: string, fromPane: boolean) => void, navigation = 0) {
  const [state, setState] = useState<DesktopState>({
    mode: "cascade", maximized: true, minimized: [], stack: [], cascadeOrder: [], frames: new Map(),
  });
  const open = new Set(keys);
  const current = open.has(selected) ? selected : keys[0];
  const minimized = new Set(state.minimized);
  const isMinimized = (key: string) => minimized.has(key);
  const activeKey = current === undefined || isMinimized(current) ? undefined : current;
  const visibleKeys = state.maximized ? (activeKey === undefined ? [] : [activeKey]) : keys.filter(key => !isMinimized(key));
  const raised = new Set(state.stack);
  const stack = [...keys.filter(key => !raised.has(key)), ...state.stack.filter(key => open.has(key))];

  // Slash commands and the channel list can switch conversations outside of the desktop.
  useLayoutEffect(() => {
    if (current === undefined) return;
    setState(previous => ({
      ...previous,
      minimized: previous.minimized.filter(item => item !== current),
      stack: toFront(previous.stack, current),
    }));
  }, [current, navigation]);
  useLayoutEffect(() => {
    const open = new Set(keys);
    if (state.stack.every(key => open.has(key)) && state.cascadeOrder.every(key => open.has(key)) && state.minimized.every(key => open.has(key)) &&
      [...state.frames.keys()].every(key => open.has(key))) return;
    setState(previous => ({
      ...previous,
      minimized: previous.minimized.filter(key => open.has(key)),
      stack: previous.stack.filter(key => open.has(key)),
      cascadeOrder: previous.cascadeOrder.filter(key => open.has(key)),
      frames: new Map([...previous.frames].filter(([key]) => open.has(key))),
    }));
  }, [keys, state]);

  function activate(key: string, fromPane = false) {
    if (isMinimized(key)) setState(previous => ({ ...previous, minimized: previous.minimized.filter(item => item !== key) }));
    onActivate(key, fromPane);
  }
  function minimize(key: string) {
    setState(previous => ({ ...previous, minimized: [...previous.minimized, key] }));
    const next = stack.slice().reverse().find(item => item !== key && !isMinimized(item));
    if (activeKey === key && next !== undefined) activate(next);
  }
  function maximize(key: string) {
    setState(previous => ({ ...previous, maximized: true }));
    activate(key);
  }
  function restore(key: string) {
    setState(previous => ({ ...previous, maximized: false, cascadeOrder: previous.cascadeOrder.length ? previous.cascadeOrder : stack }));
    activate(key);
  }
  function restoreAll() {
    setState(previous => ({
      ...previous, minimized: [], maximized: false,
      cascadeOrder: previous.cascadeOrder.length ? previous.cascadeOrder : stack,
    }));
  }
  function arrange(mode: SircArrangement) {
    setState(previous => ({
      ...previous, mode, maximized: false, cascadeOrder: stack, frames: new Map(),
      minimized: activeKey === undefined ? [] : previous.minimized,
    }));
  }
  function place(key: string, frame: WindowRect) {
    setState(previous => ({ ...previous, frames: new Map(previous.frames).set(key, frame) }));
  }
  return {
    activate, activeKey, arrange, maximize, minimize, restore, restoreAll, visibleKeys, isMinimized,
    minimizeAll: () => setState(previous => ({ ...previous, minimized: [...keys] })),
    isMaximized: (key: string) => state.maximized && activeKey === key,
    maximized: state.maximized, mode: state.mode, frames: state.frames, cascadeOrder: state.cascadeOrder, stack, place,
  };
}

type Desktop = ReturnType<typeof useSircDesktop>;
type Child = { key: string; active: boolean; maximized: boolean; captionProps: HTMLAttributes<HTMLElement> };
type DesktopProps = { desktop: Desktop; resizeLabel: string; children: (child: Child) => ReactNode };

export function SircDesktop({ desktop, resizeLabel, children }: DesktopProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = viewport.current!;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const { visibleKeys, mode, maximized } = desktop;
  // Arrange from back to front once. Raising a child must not move the other windows.
  const order = mode === "cascade" && !maximized ? [
    ...desktop.cascadeOrder.filter(key => visibleKeys.includes(key)),
    ...visibleKeys.filter(key => !desktop.cascadeOrder.includes(key)),
  ] : visibleKeys;
  const frames = maximized ? [] : arrangeWindows(mode, visibleKeys.length, size);
  const surface = { width: size.width, height: Math.max(size.height, ...frames.map(frame => frame.top + frame.height)) };
  return <div className="sirc-desktop" data-layout={maximized ? "maximized" : mode} ref={viewport}>
    {order.map((name, index) => {
      const frame = desktop.frames.get(name);
      const rect = !maximized && frame ? adjustWindow(frame, surface) : frames[index];
      return <ChildWindow key={name} name={name} desktop={desktop} resizeLabel={resizeLabel} rect={rect} surface={surface}>
        {children}
      </ChildWindow>;
    })}
  </div>;
}

type Drag = { id: number; x: number; y: number; start: WindowRect; resize: boolean };
function ChildWindow({ name, desktop, resizeLabel, children, rect, surface }: DesktopProps & {
  name: string; rect: WindowRect | undefined; surface: Size;
}) {
  const active = desktop.activeKey === name;
  const { maximized } = desktop;
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (active && !maximized) frame.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [active, maximized, desktop.mode]);

  function focus() {
    if (!active) desktop.activate(name, true);
  }
  function begin(event: PointerEvent<HTMLElement>, resize: boolean) {
    moved.current = false;
    if (!rect || event.button !== 0) return;
    const button = (event.target as Element).closest("button");
    if (!resize && button && !button.classList.contains("sirc-caption")) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: rect, resize };
    // Preserve the original button as the click target when there was no movement.
    (button ?? event.currentTarget).setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLElement>) {
    const action = drag.current;
    if (!action || action.id !== event.pointerId) return;
    const dx = event.clientX - action.x;
    const dy = event.clientY - action.y;
    if (!moved.current && Math.abs(dx) + Math.abs(dy) < 4) return;
    moved.current = true;
    desktop.place(name, adjustWindow(action.start, surface, action.resize, dx, dy));
  }
  function keyboardResize(event: KeyboardEvent<HTMLElement>) {
    if (!rect) return;
    const dx = event.key === "ArrowLeft" ? -12 : event.key === "ArrowRight" ? 12 : 0;
    const dy = event.key === "ArrowUp" ? -12 : event.key === "ArrowDown" ? 12 : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    desktop.place(name, adjustWindow(rect, surface, !event.shiftKey, dx, dy));
  }
  const captionProps: HTMLAttributes<HTMLElement> = {
    onPointerDown: event => begin(event, false),
    onClickCapture: event => {
      if (moved.current && event.detail > 0) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onDoubleClick: event => {
      if (!(event.target as Element).closest("button")) {
        if (maximized) desktop.restore(name);
        else desktop.maximize(name);
      }
    },
  };
  return <div ref={frame} className="sirc-child-window" data-window-key={name} data-active={active} data-maximized={maximized}
    style={{ ...rect, zIndex: desktop.stack.indexOf(name) + 1 }} onFocusCapture={focus} onPointerDownCapture={focus}
    onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }}>
    {children({ key: name, active, maximized, captionProps })}
    {!maximized && <span className="sirc-window-grip" role="group" tabIndex={0} aria-label={resizeLabel} title={resizeLabel}
      onPointerDown={event => begin(event, true)} onKeyDown={keyboardResize} />}
  </div>;
}
