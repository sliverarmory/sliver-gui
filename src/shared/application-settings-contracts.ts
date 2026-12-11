import {
  isKeyboardShortcut,
  parseKeyboardShortcutOverrides,
  type KeyboardShortcutOverrides,
} from "./keyboard-shortcuts.js";

export const APPLICATION_SETTINGS_VERSION = 14 as const;
const PRE_LOGIC_FLOW_APPLICATION_SETTINGS_VERSION = 13 as const;
const PRE_INTERFACE_STYLE_APPLICATION_SETTINGS_VERSION = 12 as const;
const EXPLICIT_LANGUAGE_APPLICATION_SETTINGS_VERSION = 11 as const;
const PRE_LANGUAGE_APPLICATION_SETTINGS_VERSION = 10 as const;
const PRE_TRANSPARENT_CLIPBOARD_APPLICATION_SETTINGS_VERSION = 9 as const;
const PRE_RDP_APPLICATION_SETTINGS_VERSION = 8 as const;
const REPORT_SCREENSHOT_APPLICATION_SETTINGS_VERSION = 5 as const;
const KEYBOARD_SHORTCUTS_APPLICATION_SETTINGS_VERSION = 4 as const;
const PREVIOUS_APPLICATION_SETTINGS_VERSION = 3 as const;
const COMMAND_PALETTE_APPLICATION_SETTINGS_VERSION = 2 as const;
const LEGACY_APPLICATION_SETTINGS_VERSION = 1 as const;

export const CONSOLE_TERMINAL_FONT_SIZE_MIN = 8;
export const CONSOLE_TERMINAL_FONT_SIZE_MAX = 32;
export const CONSOLE_TERMINAL_SMOOTH_SCROLL_DURATION_MS = 100;

export const CONSOLE_TERMINAL_FONTS = [
  { id: "fira-code", label: "Fira Code", family: "Fira Code" },
  { id: "jetbrains-mono", label: "JetBrains Mono", family: "JetBrains Mono" },
  { id: "cascadia-mono", label: "Cascadia Mono", family: "Cascadia Mono" },
  { id: "source-code-pro", label: "Source Code Pro", family: "Source Code Pro" },
] as const;

export const APPLICATION_LANGUAGES = [
  { id: "en", label: "English" },
  { id: "de", label: "Deutsch" },
  { id: "es", label: "Español" },
  { id: "fr", label: "Français" },
  { id: "ja", label: "日本語" },
  { id: "pt-BR", label: "Português (Brasil)" },
  { id: "uk", label: "Українська" },
] as const;

export type ApplicationLanguage = (typeof APPLICATION_LANGUAGES)[number]["id"];
export type ApplicationLanguagePreference = ApplicationLanguage | "system";
export const DEFAULT_APPLICATION_LANGUAGE: ApplicationLanguage = "en";

export type ApplicationInterfaceStyle = "classic" | "eva";
export type ApplicationTheme = "system" | "light" | "dark";
export type ApplicationIcon = "auto" | "light" | "dark" | "passion";
export type ResolvedApplicationIcon = Exclude<ApplicationIcon, "auto">;
export type ConsoleTerminalFontId = (typeof CONSOLE_TERMINAL_FONTS)[number]["id"];
export type ConsoleTerminalCursorStyle = "block" | "underline" | "bar";

export const DEFAULT_COMMAND_PALETTE_SHORTCUT = "mod+k";

export interface ApplicationTerminalSettings {
  readonly fontId: ConsoleTerminalFontId;
  readonly fontSize: number;
  readonly cursorStyle: ConsoleTerminalCursorStyle;
  readonly cursorBlink: boolean;
  readonly smoothScrolling: boolean;
  readonly transparentWindows: boolean;
}

export type OverviewKindSelection = "default" | "all" | readonly string[];
export type OverviewStatusSelection = "all" | readonly ("healthy" | "warning" | "inactive" | "unknown")[];

export interface ApplicationOverviewSettings {
  readonly kinds: OverviewKindSelection;
  readonly statuses: OverviewStatusSelection;
  readonly lightning: boolean;
  readonly logicFlow: boolean;
  readonly sidebarDisabled: boolean;
  readonly presentation: "graph" | "list";
}

export interface ApplicationRdpSettings {
  readonly clipboard: boolean;
  readonly transparentClipboard: boolean;
}

export interface ApplicationSettingsValues {
  readonly language: ApplicationLanguagePreference;
  readonly interfaceStyle: ApplicationInterfaceStyle;
  readonly theme: ApplicationTheme;
  readonly appIcon: ApplicationIcon;
  readonly reduceMotion: boolean;
  readonly disableWindowTransparency: boolean;
  /** null uses the current user's Desktop directory when a report is captured. */
  readonly reportScreenshotDirectory: string | null;
  readonly commandPaletteShortcut: string;
  readonly keyboardShortcuts: KeyboardShortcutOverrides;
  readonly terminal: ApplicationTerminalSettings;
  readonly overview: ApplicationOverviewSettings;
  readonly rdp: ApplicationRdpSettings;
}

export interface ApplicationSettingsState extends ApplicationSettingsValues {
  readonly v: typeof APPLICATION_SETTINGS_VERSION;
  readonly revision: number;
  /** Resolved from the OS at launch and supplied by main for this run. */
  readonly systemLanguage: ApplicationLanguage;
}

export interface ApplicationSettingsUpdateInput {
  readonly expectedRevision: number;
  readonly settings: ApplicationSettingsValues;
}

export const DEFAULT_APPLICATION_TERMINAL_SETTINGS: ApplicationTerminalSettings = Object.freeze({
  fontId: "fira-code",
  fontSize: 13,
  cursorStyle: "block",
  cursorBlink: true,
  smoothScrolling: false,
  transparentWindows: true,
});

export const DEFAULT_APPLICATION_OVERVIEW_SETTINGS: ApplicationOverviewSettings = Object.freeze({
  kinds: "default",
  statuses: "all",
  lightning: false,
  logicFlow: true,
  sidebarDisabled: false,
  presentation: "graph",
});

export const DEFAULT_APPLICATION_RDP_SETTINGS: ApplicationRdpSettings = Object.freeze({
  clipboard: true,
  transparentClipboard: false,
});

export const DEFAULT_APPLICATION_SETTINGS_VALUES: ApplicationSettingsValues = Object.freeze({
  language: "system",
  interfaceStyle: "classic",
  theme: "system",
  appIcon: "auto",
  reduceMotion: false,
  disableWindowTransparency: false,
  reportScreenshotDirectory: null,
  commandPaletteShortcut: DEFAULT_COMMAND_PALETTE_SHORTCUT,
  keyboardShortcuts: Object.freeze({}),
  terminal: DEFAULT_APPLICATION_TERMINAL_SETTINGS,
  overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
  rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
});

export const DEFAULT_APPLICATION_SETTINGS_STATE: ApplicationSettingsState = Object.freeze({
  v: APPLICATION_SETTINGS_VERSION,
  revision: 0,
  systemLanguage: DEFAULT_APPLICATION_LANGUAGE,
  ...DEFAULT_APPLICATION_SETTINGS_VALUES,
});

const APPLICATION_THEMES = new Set<ApplicationTheme>(["system", "light", "dark"]);
const APPLICATION_ICONS = new Set<ApplicationIcon>(["auto", "light", "dark", "passion"]);
const CURSOR_STYLES = new Set<ConsoleTerminalCursorStyle>(["block", "underline", "bar"]);
const FONT_IDS = new Set<ConsoleTerminalFontId>(CONSOLE_TERMINAL_FONTS.map(({ id }) => id));
const TERMINAL_KEYS = [
  "fontId",
  "fontSize",
  "cursorStyle",
  "cursorBlink",
  "smoothScrolling",
  "transparentWindows",
] as const;
const PRE_LOGIC_FLOW_OVERVIEW_KEYS = ["kinds", "statuses", "lightning", "sidebarDisabled", "presentation"] as const;
const OVERVIEW_KEYS = [...PRE_LOGIC_FLOW_OVERVIEW_KEYS, "logicFlow"] as const;
const OVERVIEW_STATUSES = new Set(["healthy", "warning", "inactive", "unknown"]);
const RDP_KEYS = ["clipboard", "transparentClipboard"] as const;
const PRE_LANGUAGE_SETTINGS_VALUE_KEYS = ["theme", "appIcon", "reduceMotion", "disableWindowTransparency", "reportScreenshotDirectory", "commandPaletteShortcut", "keyboardShortcuts", "terminal", "overview", "rdp"] as const;
const PRE_INTERFACE_STYLE_VALUE_KEYS = ["language", ...PRE_LANGUAGE_SETTINGS_VALUE_KEYS] as const;
const PRE_INTERFACE_STYLE_PERSISTED_KEYS = ["v", "revision", ...PRE_INTERFACE_STYLE_VALUE_KEYS] as const;
const SETTINGS_VALUE_KEYS = ["interfaceStyle", ...PRE_INTERFACE_STYLE_VALUE_KEYS] as const;
const PERSISTED_SETTINGS_KEYS = ["v", "revision", ...SETTINGS_VALUE_KEYS] as const;
const SETTINGS_STATE_KEYS = [...PERSISTED_SETTINGS_KEYS, "systemLanguage"] as const;
const PRE_LANGUAGE_SETTINGS_STATE_KEYS = ["v", "revision", ...PRE_LANGUAGE_SETTINGS_VALUE_KEYS] as const;
const PRE_RDP_SETTINGS_STATE_KEYS = ["v", "revision", "theme", "appIcon", "reduceMotion", "disableWindowTransparency", "reportScreenshotDirectory", "commandPaletteShortcut", "keyboardShortcuts", "terminal", "overview"] as const;
const PRE_WINDOW_TRANSPARENCY_SETTINGS_STATE_KEYS = ["v", "revision", "theme", "appIcon", "reduceMotion", "reportScreenshotDirectory", "commandPaletteShortcut", "keyboardShortcuts", "terminal", "overview"] as const;
const REPORT_SCREENSHOT_SETTINGS_STATE_KEYS = ["v", "revision", "theme", "appIcon", "reduceMotion", "reportScreenshotDirectory", "commandPaletteShortcut", "keyboardShortcuts", "terminal"] as const;
const KEYBOARD_SHORTCUTS_SETTINGS_STATE_KEYS = ["v", "revision", "theme", "appIcon", "reduceMotion", "commandPaletteShortcut", "keyboardShortcuts", "terminal"] as const;
const PREVIOUS_SETTINGS_STATE_KEYS = ["v", "revision", "theme", "appIcon", "reduceMotion", "commandPaletteShortcut", "terminal"] as const;
const COMMAND_PALETTE_SETTINGS_STATE_KEYS = ["v", "revision", "theme", "reduceMotion", "commandPaletteShortcut", "terminal"] as const;
const LEGACY_SETTINGS_STATE_KEYS = ["v", "revision", "theme", "reduceMotion", "terminal"] as const;
const UPDATE_INPUT_KEYS = ["expectedRevision", "settings"] as const;
const RESERVED_COMMAND_PALETTE_SHORTCUTS = new Set([
  "alt+f4",
  "mod+0",
  "mod+1",
  "mod+2",
  "mod+3",
  "mod+4",
  "mod+5",
  "mod+6",
  "mod+7",
  "mod+8",
  "mod+9",
  "mod+a",
  "mod+c",
  "mod+h",
  "mod+alt+h",
  "mod+m",
  "mod+n",
  "mod+shift+n",
  "mod+q",
  "mod+r",
  "mod+shift+r",
  "mod+t",
  "mod+v",
  "mod+w",
  "mod+shift+w",
  "mod+x",
  "mod+y",
  "mod+z",
]);

export function isApplicationLanguage(value: unknown): value is ApplicationLanguage {
  return APPLICATION_LANGUAGES.some(({ id }) => id === value);
}

export function isApplicationLanguagePreference(value: unknown): value is ApplicationLanguagePreference {
  return value === "system" || isApplicationLanguage(value);
}

export function usesDarkEditorAndTerminalTheme(style: ApplicationInterfaceStyle | undefined, applicationDark: boolean): boolean {
  return style === "eva" || applicationDark;
}

export function resolveApplicationLanguage({ language, systemLanguage }: Pick<ApplicationSettingsState, "language" | "systemLanguage">): ApplicationLanguage {
  return language === "system" ? systemLanguage : language;
}

export function isApplicationInterfaceStyle(value: unknown): value is ApplicationInterfaceStyle {
  return value === "classic" || value === "eva";
}

export function isApplicationTheme(value: unknown): value is ApplicationTheme {
  return typeof value === "string" && APPLICATION_THEMES.has(value as ApplicationTheme);
}

export function isApplicationIcon(value: unknown): value is ApplicationIcon {
  return typeof value === "string" && APPLICATION_ICONS.has(value as ApplicationIcon);
}

export function isResolvedApplicationIcon(value: unknown): value is ResolvedApplicationIcon {
  return value !== "auto" && isApplicationIcon(value);
}

export function isReportScreenshotDirectory(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || value.length === 0 || value.length > 4096 || /[\u0000-\u001f\u007f]/u.test(value)) {
    return false;
  }
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value) || /^\\\\[^\\/]+[\\/][^\\/]+/u.test(value);
}

export function isConsoleTerminalFontId(value: unknown): value is ConsoleTerminalFontId {
  return typeof value === "string" && FONT_IDS.has(value as ConsoleTerminalFontId);
}

export function isConsoleTerminalCursorStyle(value: unknown): value is ConsoleTerminalCursorStyle {
  return typeof value === "string" && CURSOR_STYLES.has(value as ConsoleTerminalCursorStyle);
}

export function parseApplicationTerminalSettings(value: unknown): ApplicationTerminalSettings {
  if (!hasExactKeys(value, TERMINAL_KEYS)) throw new TypeError("Invalid terminal settings");
  if (
    !isConsoleTerminalFontId(value["fontId"]) ||
    !Number.isSafeInteger(value["fontSize"]) ||
    (value["fontSize"] as number) < CONSOLE_TERMINAL_FONT_SIZE_MIN ||
    (value["fontSize"] as number) > CONSOLE_TERMINAL_FONT_SIZE_MAX ||
    !isConsoleTerminalCursorStyle(value["cursorStyle"]) ||
    typeof value["cursorBlink"] !== "boolean" ||
    typeof value["smoothScrolling"] !== "boolean" ||
    typeof value["transparentWindows"] !== "boolean"
  ) {
    throw new TypeError("Invalid terminal settings");
  }
  return Object.freeze({
    fontId: value["fontId"],
    fontSize: value["fontSize"] as number,
    cursorStyle: value["cursorStyle"],
    cursorBlink: value["cursorBlink"],
    smoothScrolling: value["smoothScrolling"],
    transparentWindows: value["transparentWindows"],
  });
}

export function parseApplicationOverviewSettings(value: unknown): ApplicationOverviewSettings {
  if (!hasExactKeys(value, OVERVIEW_KEYS)) throw new TypeError("Invalid overview settings");
  const kinds = value["kinds"];
  const statuses = value["statuses"];
  if (
    !isOverviewKindSelection(kinds) ||
    !isOverviewStatusSelection(statuses) ||
    typeof value["lightning"] !== "boolean" ||
    typeof value["logicFlow"] !== "boolean" ||
    typeof value["sidebarDisabled"] !== "boolean" ||
    (value["presentation"] !== "graph" && value["presentation"] !== "list")
  ) {
    throw new TypeError("Invalid overview settings");
  }
  return Object.freeze({
    kinds: Array.isArray(kinds) ? Object.freeze([...kinds].sort()) : kinds,
    statuses: Array.isArray(statuses) ? Object.freeze([...statuses].sort()) : statuses,
    lightning: value["lightning"],
    logicFlow: value["logicFlow"],
    sidebarDisabled: value["sidebarDisabled"],
    presentation: value["presentation"],
  }) as ApplicationOverviewSettings;
}

export function parseApplicationRdpSettings(value: unknown): ApplicationRdpSettings {
  if (!hasExactKeys(value, RDP_KEYS) || typeof value["clipboard"] !== "boolean" || typeof value["transparentClipboard"] !== "boolean") {
    throw new TypeError("Invalid RDP settings");
  }
  return Object.freeze({ clipboard: value["clipboard"], transparentClipboard: value["transparentClipboard"] });
}

function isOverviewKindSelection(value: unknown): value is OverviewKindSelection {
  if (value === "default" || value === "all") return true;
  if (!Array.isArray(value) || value.length > 64) return false;
  return value.every((kind) => typeof kind === "string" && kind.length > 0 && kind.length <= 128 &&
    !/[\u0000-\u001f\u007f]/u.test(kind)) && new Set(value).size === value.length;
}

function isOverviewStatusSelection(value: unknown): value is OverviewStatusSelection {
  if (value === "all") return true;
  if (!Array.isArray(value) || value.length > OVERVIEW_STATUSES.size) return false;
  return value.every((status) => typeof status === "string" && OVERVIEW_STATUSES.has(status)) &&
    new Set(value).size === value.length;
}

export function parseApplicationSettingsValues(value: unknown): ApplicationSettingsValues {
  if (!hasExactKeys(value, SETTINGS_VALUE_KEYS)) {
    throw new TypeError("Invalid application settings");
  }
  if (
    !isApplicationLanguagePreference(value["language"]) ||
    !isApplicationInterfaceStyle(value["interfaceStyle"]) ||
    !isApplicationTheme(value["theme"]) ||
    !isApplicationIcon(value["appIcon"]) ||
    typeof value["reduceMotion"] !== "boolean" ||
    typeof value["disableWindowTransparency"] !== "boolean" ||
    !isReportScreenshotDirectory(value["reportScreenshotDirectory"]) ||
    !isKeyboardShortcut(value["commandPaletteShortcut"])
  ) {
    throw new TypeError("Invalid application settings");
  }
  let terminal: ApplicationTerminalSettings;
  let keyboardShortcuts: KeyboardShortcutOverrides;
  let overview: ApplicationOverviewSettings;
  let rdp: ApplicationRdpSettings;
  try {
    terminal = parseApplicationTerminalSettings(value["terminal"]);
    keyboardShortcuts = parseKeyboardShortcutOverrides(value["keyboardShortcuts"]);
    overview = parseApplicationOverviewSettings(value["overview"]);
    rdp = parseApplicationRdpSettings(value["rdp"]);
  } catch {
    throw new TypeError("Invalid application settings");
  }
  return Object.freeze({
    language: value["language"],
    interfaceStyle: value["interfaceStyle"],
    theme: value["theme"],
    appIcon: value["appIcon"],
    reduceMotion: value["reduceMotion"],
    disableWindowTransparency: value["disableWindowTransparency"],
    reportScreenshotDirectory: value["reportScreenshotDirectory"],
    commandPaletteShortcut: value["commandPaletteShortcut"],
    keyboardShortcuts,
    terminal,
    overview,
    rdp,
  });
}

export function parseApplicationSettingsState(value: unknown): ApplicationSettingsState {
  if (
    !hasExactKeys(value, SETTINGS_STATE_KEYS) ||
    value["v"] !== APPLICATION_SETTINGS_VERSION ||
    !isRevision(value["revision"]) ||
    !isApplicationLanguage(value["systemLanguage"])
  ) {
    throw new TypeError("Invalid application settings state");
  }
  let settings: ApplicationSettingsValues;
  try {
    settings = parseApplicationSettingsValues({
      language: value["language"],
      interfaceStyle: value["interfaceStyle"],
      theme: value["theme"],
      appIcon: value["appIcon"],
      reduceMotion: value["reduceMotion"],
      disableWindowTransparency: value["disableWindowTransparency"],
      reportScreenshotDirectory: value["reportScreenshotDirectory"],
      commandPaletteShortcut: value["commandPaletteShortcut"],
      keyboardShortcuts: value["keyboardShortcuts"],
      terminal: value["terminal"],
      overview: value["overview"],
      rdp: value["rdp"],
    });
  } catch {
    throw new TypeError("Invalid application settings state");
  }
  return Object.freeze({
    v: APPLICATION_SETTINGS_VERSION,
    revision: value["revision"] as number,
    systemLanguage: value["systemLanguage"],
    ...settings,
  });
}

export function parsePersistedApplicationSettingsState(
  value: unknown,
  systemLanguage: ApplicationLanguage = DEFAULT_APPLICATION_LANGUAGE,
): ApplicationSettingsState {
  const migrate = (legacy: Record<string, unknown>): ApplicationSettingsState => parseApplicationSettingsState({
    ...legacy,
    v: APPLICATION_SETTINGS_VERSION,
    language: DEFAULT_APPLICATION_SETTINGS_VALUES.language,
    interfaceStyle: DEFAULT_APPLICATION_SETTINGS_VALUES.interfaceStyle,
    systemLanguage,
  });
  if (isRecord(value) && Number.isInteger(value["v"]) && Number(value["v"]) >= 1 && Number(value["v"]) <= 6 &&
      hasExactKeys(value["terminal"], TERMINAL_KEYS.filter((key) => key !== "transparentWindows"))) {
    value = { ...value, terminal: { ...value["terminal"], transparentWindows: true } };
  }
  // Versions 6–13 already persisted overview preferences. Add just the new
  // renderer choice while retaining the strict schema for those older files.
  if (isRecord(value) && typeof value["v"] === "number" && value["v"] >= 6 && value["v"] <= PRE_LOGIC_FLOW_APPLICATION_SETTINGS_VERSION) {
    if (!hasExactKeys(value["overview"], PRE_LOGIC_FLOW_OVERVIEW_KEYS)) throw new TypeError("Invalid persisted application settings state");
    value = { ...value, overview: { ...value["overview"], logicFlow: DEFAULT_APPLICATION_OVERVIEW_SETTINGS.logicFlow } };
  }
  if (hasExactKeys(value, PRE_WINDOW_TRANSPARENCY_SETTINGS_STATE_KEYS) && (value["v"] === 6 || value["v"] === 7)) {
    return migrate({
      ...value, disableWindowTransparency: false, rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
    });
  }
  try {
    if (hasExactKeys(value, PERSISTED_SETTINGS_KEYS) &&
        (value["v"] === APPLICATION_SETTINGS_VERSION || value["v"] === PRE_LOGIC_FLOW_APPLICATION_SETTINGS_VERSION)) {
      return parseApplicationSettingsState({ ...value, v: APPLICATION_SETTINGS_VERSION, systemLanguage });
    }
    if (hasExactKeys(value, PRE_INTERFACE_STYLE_PERSISTED_KEYS) &&
        (value["v"] === PRE_INTERFACE_STYLE_APPLICATION_SETTINGS_VERSION ||
          (value["v"] === EXPLICIT_LANGUAGE_APPLICATION_SETTINGS_VERSION && isApplicationLanguage(value["language"])))) {
      return parseApplicationSettingsState({
        ...value, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: DEFAULT_APPLICATION_SETTINGS_VALUES.interfaceStyle, systemLanguage,
      });
    }
    if (hasExactKeys(value, PRE_LANGUAGE_SETTINGS_STATE_KEYS)) {
      if (value["v"] === PRE_LANGUAGE_APPLICATION_SETTINGS_VERSION) return migrate(value);
      if (value["v"] === PRE_TRANSPARENT_CLIPBOARD_APPLICATION_SETTINGS_VERSION &&
          hasExactKeys(value["rdp"], ["clipboard"]) && typeof value["rdp"]["clipboard"] === "boolean") {
        return migrate({ ...value, rdp: { ...value["rdp"], transparentClipboard: false } });
      }
    }
    if (hasExactKeys(value, PRE_RDP_SETTINGS_STATE_KEYS) && value["v"] === PRE_RDP_APPLICATION_SETTINGS_VERSION) {
      return migrate({ ...value, rdp: DEFAULT_APPLICATION_RDP_SETTINGS });
    }
    if (hasExactKeys(value, REPORT_SCREENSHOT_SETTINGS_STATE_KEYS) && value["v"] === REPORT_SCREENSHOT_APPLICATION_SETTINGS_VERSION) {
      return migrate({
        ...value,
        disableWindowTransparency: false,
        overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
        rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
      });
    }
    if (hasExactKeys(value, KEYBOARD_SHORTCUTS_SETTINGS_STATE_KEYS) && value["v"] === KEYBOARD_SHORTCUTS_APPLICATION_SETTINGS_VERSION) {
      return migrate({
        ...value,
        disableWindowTransparency: false,
        reportScreenshotDirectory: null,
        overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
        rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
      });
    }
    if (hasExactKeys(value, PREVIOUS_SETTINGS_STATE_KEYS) && value["v"] === PREVIOUS_APPLICATION_SETTINGS_VERSION) {
      if (!isCommandPaletteShortcut(value["commandPaletteShortcut"])) throw new TypeError("Invalid previous command palette shortcut");
      return migrate({
        ...value,
        disableWindowTransparency: false,
        keyboardShortcuts: {},
        reportScreenshotDirectory: null,
        overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
        rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
      });
    }
    if (hasExactKeys(value, COMMAND_PALETTE_SETTINGS_STATE_KEYS) && value["v"] === COMMAND_PALETTE_APPLICATION_SETTINGS_VERSION) {
      if (!isCommandPaletteShortcut(value["commandPaletteShortcut"])) throw new TypeError("Invalid previous command palette shortcut");
      return migrate({
        ...value,
        disableWindowTransparency: false,
        appIcon: DEFAULT_APPLICATION_SETTINGS_VALUES.appIcon,
        keyboardShortcuts: {},
        reportScreenshotDirectory: null,
        overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
        rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
      });
    }
    if (hasExactKeys(value, LEGACY_SETTINGS_STATE_KEYS) && value["v"] === LEGACY_APPLICATION_SETTINGS_VERSION) {
      return migrate({
        ...value,
        disableWindowTransparency: false,
        appIcon: DEFAULT_APPLICATION_SETTINGS_VALUES.appIcon,
        commandPaletteShortcut: DEFAULT_COMMAND_PALETTE_SHORTCUT,
        keyboardShortcuts: {},
        reportScreenshotDirectory: null,
        overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
        rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
      });
    }
  } catch {
    throw new TypeError("Invalid persisted application settings state");
  }
  throw new TypeError("Invalid persisted application settings state");
}

export function isCommandPaletteShortcut(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 64 || value !== value.toLowerCase()) return false;
  if (RESERVED_COMMAND_PALETTE_SHORTCUTS.has(value)) return false;
  const tokens = value.split("+");
  if (tokens.length < 2 || tokens.some((token) => token === "" || token.trim() !== token)) return false;

  const key = tokens.at(-1);
  const modifiers = tokens.slice(0, -1);
  if (!key || !isShortcutKey(key)) return false;
  if (!modifiers.includes("mod")) return false;

  const expectedOrder = ["mod", "alt", "shift"];
  return modifiers.length <= expectedOrder.length &&
    modifiers.every((modifier, index) => modifier === expectedOrder.filter((item) => modifiers.includes(item))[index]);
}

export function normalizeCommandPaletteShortcutKey(key: string, code = ""): string | undefined {
  const normalizedKey = key.toLowerCase();
  if (isShortcutKey(normalizedKey)) return normalizedKey;

  const letter = /^Key([A-Z])$/u.exec(code)?.[1];
  if (letter) return letter.toLowerCase();
  const digit = /^Digit([0-9])$/u.exec(code)?.[1];
  if (digit) return digit;
  const functionKey = /^F(?:[1-9]|1[0-2])$/u.exec(code)?.[0];
  return functionKey?.toLowerCase();
}

export function parseApplicationSettingsUpdateInput(value: unknown): ApplicationSettingsUpdateInput {
  if (!hasExactKeys(value, UPDATE_INPUT_KEYS) || !isRevision(value["expectedRevision"])) {
    throw new TypeError("Invalid application settings update");
  }
  let settings: ApplicationSettingsValues;
  try {
    settings = parseApplicationSettingsValues(value["settings"]);
  } catch {
    throw new TypeError("Invalid application settings update");
  }
  return Object.freeze({
    expectedRevision: value["expectedRevision"] as number,
    settings,
  });
}

function isRevision(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isShortcutKey(value: string): boolean {
  return /^[a-z0-9]$/u.test(value) || /^f(?:[1-9]|1[0-2])$/u.test(value);
}

function hasExactKeys<const Key extends string>(
  value: unknown,
  keys: readonly Key[],
): value is Record<Key, unknown> {
  if (!isRecord(value)) return false;
  const actualKeys = Object.keys(value);
  return actualKeys.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
