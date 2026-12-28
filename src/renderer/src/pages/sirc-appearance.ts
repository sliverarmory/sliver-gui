import { useEffect, useState } from "react";

export const fontFaces = ["Fixedsys", "Courier New", "Consolas", "monospace"] as const;
export const activityColors = ["red", "blue", "green", "purple", "orange"] as const;
export const heights = ["single", "double", "auto"] as const;
type Color = typeof activityColors[number];
export interface WindowSettings {
  fontSize: number;
  font: typeof fontFaces[number];
  spacing: number;
  inputHeight: typeof heights[number];
  timestamps: boolean;
}
export interface Preferences extends WindowSettings {
  treebar: boolean;
  nicklist: boolean;
  colors: boolean;
  dark: boolean;
  copyOnSelect: boolean;
  eventColor: Color;
  messageColor: Color;
  mentionColor: Color;
}

const defaults: Preferences = {
  treebar: true, nicklist: true, colors: false, dark: false, copyOnSelect: true,
  timestamps: false, fontSize: 16, font: "Fixedsys", spacing: 0, inputHeight: "auto",
  eventColor: "green", messageColor: "red", mentionColor: "blue",
};

function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem("sliver:sirc:appearance") ?? "{}");
    const result = { ...defaults };
    for (const key of ["treebar", "nicklist", "colors", "dark", "copyOnSelect", "timestamps"] as const) {
      if (typeof value[key] === "boolean") result[key] = value[key];
    }
    for (const key of ["eventColor", "messageColor", "mentionColor"] as const) {
      if (activityColors.includes(value[key])) result[key] = value[key];
    }
    if (fontFaces.includes(value.font)) result.font = value.font;
    if (heights.includes(value.inputHeight)) result.inputHeight = value.inputHeight;
    if (Number.isInteger(value.spacing) && value.spacing >= 0 && value.spacing <= 6) result.spacing = value.spacing;
    if (Number.isInteger(value.fontSize) && value.fontSize >= 11 && value.fontSize <= 22) result.fontSize = value.fontSize;
    return result;
  } catch { return defaults; }
}

export function useSircAppearance() {
  const [preferences, setPreferences] = useState(readPreferences);
  // Keep conversation names and identifiers out of persistent storage.
  const [overrides, setOverrides] = useState(new Map<string, Partial<WindowSettings>>());
  useEffect(() => {
    try { localStorage.setItem("sliver:sirc:appearance", JSON.stringify(preferences)); } catch { /* Optional. */ }
  }, [preferences]);

  function changeWindow(key: string, changes?: Partial<WindowSettings>) {
    setOverrides(previous => {
      const next = new Map(previous);
      if (changes) next.set(key, { ...next.get(key), ...changes });
      else next.delete(key);
      return next;
    });
  }
  return { preferences, setPreferences, changeWindow, settingsFor: (key: string) => ({ ...preferences, ...overrides.get(key) }) };
}
