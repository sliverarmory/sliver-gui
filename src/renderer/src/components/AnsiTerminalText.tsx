import { useMemo, type CSSProperties } from "react";

import { escapeTerminalOutput } from "../../../shared/terminal-output";

const ESC = "\u001b";
const C1_CSI = "\u009b";
const C1_OSC = "\u009d";
const C1_DCS = "\u0090";
const C1_SOS = "\u0098";
const C1_PM = "\u009e";
const C1_APC = "\u009f";
const C1_ST = "\u009c";
const BEL = "\u0007";

// The standard dark terminal palette keeps colorized server logs readable on black.
const PALETTE = [
  "#1e1e1e", "#cd3131", "#0dbc79", "#e5e510",
  "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
  "#666666", "#f14c4c", "#23d18b", "#f5f543",
  "#3b8eea", "#d670d6", "#29b8db", "#ffffff",
] as const;

interface TerminalStyle {
  foreground: string | undefined;
  background: string | undefined;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
  strike: boolean;
}

export interface AnsiTerminalRun {
  readonly text: string;
  readonly style: CSSProperties;
}

function defaultStyle(): TerminalStyle {
  return {
    foreground: undefined, background: undefined,
    bold: false, dim: false, italic: false, underline: false, inverse: false, strike: false,
  };
}

function cssStyle(state: TerminalStyle): CSSProperties {
  const foreground = state.inverse ? state.background ?? "#000000" : state.foreground;
  const background = state.inverse ? state.foreground ?? "#e5e5e5" : state.background;
  return {
    ...(foreground ? { color: foreground } : {}),
    ...(background ? { backgroundColor: background } : {}),
    ...(state.bold ? { fontWeight: 700 } : {}),
    ...(state.dim ? { opacity: 0.65 } : {}),
    ...(state.italic ? { fontStyle: "italic" } : {}),
    ...(state.underline || state.strike ? {
      textDecorationLine: [state.underline ? "underline" : "", state.strike ? "line-through" : ""].filter(Boolean).join(" "),
    } : {}),
  };
}

function validByte(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 0 && value <= 255;
}

function indexedColor(index: number): string {
  if (index < 16) return PALETTE[index]!;
  if (index < 232) {
    const cube = index - 16;
    const channel = (value: number): number => value === 0 ? 0 : 55 + value * 40;
    return `rgb(${channel(Math.floor(cube / 36))}, ${channel(Math.floor(cube / 6) % 6)}, ${channel(cube % 6)})`;
  }
  const gray = 8 + (index - 232) * 10;
  return `rgb(${gray}, ${gray}, ${gray})`;
}

function applySgr(state: TerminalStyle, raw: string): TerminalStyle {
  if (!/^[\d;]*$/u.test(raw)) return state;
  const values = (raw ? raw.split(";") : [""]).map((value) => value === "" ? 0 : Number(value));
  let next = { ...state };
  for (let index = 0; index < values.length; index += 1) {
    const code = values[index];
    if (code === 0) next = defaultStyle();
    else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 3) next.italic = true;
    else if (code === 4 || code === 21) next.underline = true;
    else if (code === 7) next.inverse = true;
    else if (code === 9) next.strike = true;
    else if (code === 22) { next.bold = false; next.dim = false; }
    else if (code === 23) next.italic = false;
    else if (code === 24) next.underline = false;
    else if (code === 27) next.inverse = false;
    else if (code === 29) next.strike = false;
    else if (code === 39) next.foreground = undefined;
    else if (code === 49) next.background = undefined;
    else if (code !== undefined && code >= 30 && code <= 37) next.foreground = PALETTE[code - 30]!;
    else if (code !== undefined && code >= 40 && code <= 47) next.background = PALETTE[code - 40]!;
    else if (code !== undefined && code >= 90 && code <= 97) next.foreground = PALETTE[code - 90 + 8]!;
    else if (code !== undefined && code >= 100 && code <= 107) next.background = PALETTE[code - 100 + 8]!;
    else if (code === 38 || code === 48) {
      const channel = code === 38 ? "foreground" : "background";
      const mode = values[index + 1];
      if (mode === 5 && validByte(values[index + 2])) {
        next[channel] = indexedColor(values[index + 2]!);
        index += 2;
      } else if (mode === 2 && validByte(values[index + 2]) && validByte(values[index + 3]) && validByte(values[index + 4])) {
        next[channel] = `rgb(${values[index + 2]}, ${values[index + 3]}, ${values[index + 4]})`;
        index += 4;
      }
    }
  }
  return next;
}

function consumeStringControl(input: string, start: number, osc: boolean): number {
  for (let index = start; index < input.length; index += 1) {
    if (input[index] === C1_ST || (osc && input[index] === BEL)) return index + 1;
    if (input[index] === ESC && input[index + 1] === "\\") return index + 2;
  }
  return input.length;
}

/** Only SGR styling is interpreted; all other terminal commands are discarded. */
export function parseAnsiTerminalText(input: string): readonly AnsiTerminalRun[] {
  const runs: AnsiTerminalRun[] = [];
  let state = defaultStyle();
  let pending = "";
  const flush = (): void => {
    if (pending) runs.push({ text: escapeTerminalOutput(pending), style: cssStyle(state) });
    pending = "";
  };

  for (let index = 0; index < input.length;) {
    const character = input[index];
    const characterCode = input.charCodeAt(index);
    const stringControl = character === C1_OSC || character === C1_DCS || character === C1_SOS ||
      character === C1_PM || character === C1_APC;
    if (character !== ESC && character !== C1_CSI && !stringControl) {
      // Preserve line layout, but never put terminal controls into the DOM.
      if ((characterCode < 0x20 && character !== "\n" && character !== "\r" && character !== "\t") ||
        (characterCode >= 0x7f && characterCode <= 0x9f)) {
        index += 1;
        continue;
      }
      pending += character;
      index += 1;
      continue;
    }
    flush();
    const next = character === ESC ? input[index + 1] : character === C1_CSI ? "[" :
      character === C1_OSC ? "]" : "P";
    const bodyStart = character === ESC ? index + 2 : index + 1;
    if (next === "[") {
      let end = bodyStart;
      while (end < input.length && (input.charCodeAt(end) < 0x40 || input.charCodeAt(end) > 0x7e)) end += 1;
      if (end < input.length && input[end] === "m") state = applySgr(state, input.slice(bodyStart, end));
      index = Math.min(end + 1, input.length);
    } else if (next === "]" || next === "P" || next === "X" || next === "^" || next === "_") {
      index = consumeStringControl(input, bodyStart, next === "]");
    } else if (character === ESC && next && next.charCodeAt(0) >= 0x20 && next.charCodeAt(0) <= 0x2f) {
      // Character-set designators and other ESC intermediates have a final byte.
      let end = index + 2;
      while (end < input.length && input.charCodeAt(end) >= 0x20 && input.charCodeAt(end) <= 0x2f) end += 1;
      index = Math.min(end + 1, input.length);
    } else {
      index = Math.min(bodyStart, input.length);
    }
  }
  flush();
  return runs;
}

/** Render trusted styling with React text nodes; terminal output never becomes HTML. */
export function AnsiTerminalText({ text }: { readonly text: string }): React.JSX.Element {
  const runs = useMemo(() => parseAnsiTerminalText(text), [text]);
  return <>{runs.map((run, index) => <span key={index} style={run.style}>{run.text}</span>)}</>;
}
