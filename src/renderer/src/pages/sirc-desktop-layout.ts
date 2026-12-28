export type SircArrangement = "horizontal" | "vertical" | "cascade";
export type Size = { width: number; height: number };
export type WindowRect = Size & { left: number; top: number };
export type WindowAdjustment = "move" | "n" | "e" | "s" | "w" | "ne" | "se" | "sw" | "nw";

// Leave room for the transcript, member list, splitter and frame.
const minWidth = 284;
const minHeight = 180;

function segment(length: number, count: number, index: number) {
  const start = Math.round(index * length / count);
  return { start, length: Math.round((index + 1) * length / count) - start };
}

/** Fill the desktop with strips. Wrap to a grid, then scroll vertically if necessary. */
export function arrangeWindows(mode: SircArrangement, count: number, size: Size): WindowRect[] {
  if (count < 1) return [];
  const { width, height } = size;
  if (mode === "cascade") {
    const offset = Math.min(width - minWidth, height - minHeight, Math.min(width, height) * 0.4);
    const step = Math.max(0, Math.min(24, Math.floor(offset / Math.max(1, count - 1))));
    const room = step * (count - 1);
    return Array.from({ length: count }, (_, i) => ({
      left: step * i, top: step * i,
      width: Math.min(width - room, Math.max(minWidth, Math.round(width * 0.8))),
      height: Math.min(height - room, Math.max(minHeight, Math.round(height * 0.8))),
    }));
  }
  const maxColumns = Math.max(1, Math.floor(width / minWidth));
  const maxRows = Math.max(1, Math.floor(height / minHeight));
  const across = mode === "vertical";
  const strips = across ? Math.ceil(count / maxColumns) : Math.min(maxColumns, Math.ceil(count / maxRows));
  const rows = across ? strips : Math.ceil(count / strips);
  const fullHeight = Math.max(height, rows * minHeight);
  return Array.from({ length: count }, (_, i) => {
    const strip = Math.floor(i * strips / count);
    const first = Math.ceil(strip * count / strips);
    const length = Math.ceil((strip + 1) * count / strips) - first;
    const x = across ? segment(width, length, i - first) : segment(width, strips, strip);
    const y = across ? segment(fullHeight, strips, strip) : segment(fullHeight, length, i - first);
    return { left: x.start, top: y.start, width: x.length, height: y.length };
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Fit to the current desktop first, then hold the opposite edge fixed during resizing. */
export function adjustWindow(rect: WindowRect, size: Size, action: WindowAdjustment = "move", dx = 0, dy = 0): WindowRect {
  const width = clamp(rect.width, minWidth, size.width);
  const height = clamp(rect.height, minHeight, size.height);
  const left = clamp(rect.left, 0, size.width - width);
  const top = clamp(rect.top, 0, size.height - height);
  if (action === "move") {
    return { width, height, left: clamp(left + dx, 0, size.width - width), top: clamp(top + dy, 0, size.height - height) };
  }

  const right = left + width;
  const bottom = top + height;
  const nextLeft = action.includes("w") ? clamp(left + dx, 0, right - Math.min(minWidth, width)) : left;
  const nextTop = action.includes("n") ? clamp(top + dy, 0, bottom - Math.min(minHeight, height)) : top;
  return {
    left: nextLeft, top: nextTop,
    width: action.includes("e") ? clamp(width + dx, minWidth, size.width - left) : right - nextLeft,
    height: action.includes("s") ? clamp(height + dy, minHeight, size.height - top) : bottom - nextTop,
  };
}
