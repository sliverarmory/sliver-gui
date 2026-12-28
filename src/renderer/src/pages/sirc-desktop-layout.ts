export type SircArrangement = "horizontal" | "vertical" | "cascade";
export type Size = { width: number; height: number };
export type WindowRect = Size & { left: number; top: number };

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

/** Constrain the original rectangle first, including when the outer window shrinks. */
export function adjustWindow(rect: WindowRect, size: Size, resize = false, dx = 0, dy = 0): WindowRect {
  const width = Math.min(rect.width, size.width);
  const height = Math.min(rect.height, size.height);
  const left = clamp(rect.left + (resize ? 0 : dx), 0, size.width - width);
  const top = clamp(rect.top + (resize ? 0 : dy), 0, size.height - height);
  return {
    left, top,
    width: resize ? clamp(width + dx, minWidth, size.width - left) : width,
    height: resize ? clamp(height + dy, minHeight, size.height - top) : height,
  };
}
