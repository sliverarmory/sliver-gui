import { describe, expect, it } from "vitest";

import {
  APPLICATION_LANGUAGES,
  APPLICATION_SETTINGS_VERSION,
  DEFAULT_APPLICATION_LANGUAGE,
  DEFAULT_APPLICATION_SETTINGS_STATE,
  DEFAULT_APPLICATION_SETTINGS_VALUES,
  DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
  DEFAULT_APPLICATION_RDP_SETTINGS,
  DEFAULT_APPLICATION_TERMINAL_SETTINGS,
  isApplicationIcon,
  isApplicationLanguage,
  isApplicationLanguagePreference,
  isReportScreenshotDirectory,
  parseApplicationSettingsState,
  parsePersistedApplicationSettingsState,
  parseApplicationSettingsUpdateInput,
  parseApplicationSettingsValues,
  parseApplicationTerminalSettings,
  parseApplicationOverviewSettings,
  parseApplicationRdpSettings,
  resolveApplicationLanguage,
} from "./application-settings-contracts.js";

const terminal = {
  fontId: "jetbrains-mono" as const,
  fontSize: 17,
  cursorStyle: "bar" as const,
  cursorBlink: false,
  smoothScrolling: true,
  transparentWindows: true,
};
const settings = {
  interfaceStyle: "classic" as const,
  language: "fr" as const,
  theme: "light" as const,
  appIcon: "passion" as const,
  reduceMotion: true,
  disableWindowTransparency: true,
  commandPaletteShortcut: "mod+shift+p",
  keyboardShortcuts: {},
  reportScreenshotDirectory: null,
  terminal,
  overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
  rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
};
const { logicFlow: _logicFlow, ...legacyOverview } = DEFAULT_APPLICATION_OVERVIEW_SETTINGS;
const { interfaceStyle: _style, ...preInterfaceStyleSettings } = { ...settings, overview: legacyOverview };
const { language: _language, ...preLanguageSettings } = preInterfaceStyleSettings;

describe("application settings contracts", () => {
  it("provides deeply frozen defaults with system language, native transparency, and RDP text clipboard enabled", () => {
    expect(DEFAULT_APPLICATION_SETTINGS_STATE).toEqual({
      v: APPLICATION_SETTINGS_VERSION,
      revision: 0,
      interfaceStyle: "classic",
      language: "system",
      systemLanguage: "en",
      theme: "system",
      appIcon: "auto",
      reduceMotion: false,
      disableWindowTransparency: false,
      reportScreenshotDirectory: null,
      commandPaletteShortcut: "mod+k",
      keyboardShortcuts: {},
      terminal: {
        fontId: "fira-code",
        fontSize: 13,
        cursorStyle: "block",
        cursorBlink: true,
        smoothScrolling: false,
        transparentWindows: true,
      },
      overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
      rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
    });
    expect(Object.isFrozen(DEFAULT_APPLICATION_SETTINGS_STATE)).toBe(true);
    expect(Object.isFrozen(DEFAULT_APPLICATION_SETTINGS_VALUES)).toBe(true);
    expect(Object.isFrozen(DEFAULT_APPLICATION_TERMINAL_SETTINGS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_APPLICATION_OVERVIEW_SETTINGS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_APPLICATION_RDP_SETTINGS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_APPLICATION_SETTINGS_STATE.keyboardShortcuts)).toBe(true);
  });

  it("migrates version-six terminal preferences without losing settings", () => {
    const { transparentWindows: _transparent, ...legacyTerminal } = terminal;
    const { disableWindowTransparency: _disableTransparency, rdp: _rdp, ...previousSettings } = preLanguageSettings;
    const legacy = { ...previousSettings, v: 6, revision: 25, terminal: legacyTerminal };
    expect(parsePersistedApplicationSettingsState(legacy)).toEqual({
      ...legacy, overview: { ...legacy.overview, logicFlow: true }, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", language: "system", systemLanguage: DEFAULT_APPLICATION_LANGUAGE, disableWindowTransparency: false, terminal: { ...legacyTerminal, transparentWindows: true }, rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
    });
    expect(() => parseApplicationSettingsState({ ...legacy, overview: { ...legacy.overview, logicFlow: true }, v: APPLICATION_SETTINGS_VERSION })).toThrow();
    expect(() => parseApplicationTerminalSettings({ ...terminal, transparentWindows: "yes" })).toThrow();
  });

  it("migrates version-seven settings with native transparency enabled and preserves terminal and overview preferences", () => {
    const { disableWindowTransparency: _disableTransparency, rdp: _rdp, ...previousSettings } = preLanguageSettings;
    const previous = {
      ...previousSettings,
      v: 7,
      revision: 31,
      terminal: { ...terminal, transparentWindows: false },
      keyboardShortcuts: { newWindow: "mod+alt+n" },
      overview: { kinds: ["operator"], statuses: ["inactive"], lightning: true,
        sidebarDisabled: true, presentation: "list" },
    };

    expect(parsePersistedApplicationSettingsState(previous)).toEqual({
      ...previous, overview: { ...previous.overview, logicFlow: true },
      v: APPLICATION_SETTINGS_VERSION,
      interfaceStyle: "classic",
      language: "system",
      systemLanguage: DEFAULT_APPLICATION_LANGUAGE,
      disableWindowTransparency: false,
      rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
    });
    expect(() => parseApplicationSettingsState(previous)).toThrow("Invalid application settings state");
    expect(() => parseApplicationSettingsState({ ...previous, v: APPLICATION_SETTINGS_VERSION }))
      .toThrow("Invalid application settings state");
    expect(() => parseApplicationSettingsUpdateInput({ expectedRevision: 31, settings: previousSettings }))
      .toThrow("Invalid application settings update");
    expect(() => parsePersistedApplicationSettingsState({ ...previous, disableWindowTransparency: true }))
      .toThrow("Invalid persisted application settings state");
  });

  it("migrates version-eight settings with text clipboard enabled and preserves existing preferences", () => {
    const { rdp: _rdp, ...previousSettings } = preLanguageSettings;
    const previous = { ...previousSettings, v: 8, revision: 37 };

    expect(parsePersistedApplicationSettingsState(previous)).toEqual({
      ...previous, overview: { ...previous.overview, logicFlow: true }, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", language: "system", systemLanguage: DEFAULT_APPLICATION_LANGUAGE, rdp: { clipboard: true, transparentClipboard: false },
    });
    expect(() => parseApplicationSettingsState(previous)).toThrow("Invalid application settings state");
    expect(() => parseApplicationSettingsValues(previousSettings)).toThrow("Invalid application settings");
    expect(() => parsePersistedApplicationSettingsState({ ...previous, rdp: { clipboard: false } }))
      .toThrow("Invalid persisted application settings state");
  });

  it.each([false, true])("migrates version-nine settings preserving clipboard=%s with transparent clipboard disabled", (clipboard) => {
    const previous = { ...preLanguageSettings, v: 9, revision: 41, rdp: { clipboard } };
    expect(parsePersistedApplicationSettingsState(previous)).toEqual({
      ...previous, overview: { ...previous.overview, logicFlow: true }, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", language: "system", systemLanguage: DEFAULT_APPLICATION_LANGUAGE, rdp: { clipboard, transparentClipboard: false },
    });
    expect(() => parseApplicationSettingsState(previous)).toThrow();
    expect(() => parsePersistedApplicationSettingsState({ ...previous, rdp: { clipboard, transparentClipboard: true } })).toThrow();
  });

  it("migrates exact version-ten settings to follow the system language", () => {
    const previous = {
      ...preLanguageSettings,
      v: 10,
      revision: 42,
      rdp: { clipboard: false, transparentClipboard: true },
    };
    expect(parsePersistedApplicationSettingsState(previous, "ja")).toEqual({
      ...previous, overview: { ...previous.overview, logicFlow: true },
      v: APPLICATION_SETTINGS_VERSION,
      interfaceStyle: "classic",
      language: "system",
      systemLanguage: "ja",
    });
    expect(() => parseApplicationSettingsState(previous)).toThrow("Invalid application settings state");
    expect(() => parsePersistedApplicationSettingsState({ ...previous, language: "ja" })).toThrow();
    expect(() => parseApplicationSettingsValues(preLanguageSettings)).toThrow("Invalid application settings");
  });

  it.each(APPLICATION_LANGUAGES)("accepts the $id language code", ({ id: language }) => {
    expect(isApplicationLanguage(language)).toBe(true);
    expect(isApplicationLanguagePreference(language)).toBe(true);
    expect(parseApplicationSettingsValues({ ...settings, language }).language).toBe(language);
  });

  it.each(APPLICATION_LANGUAGES)("preserves the explicit $id language from version eleven", ({ id: language }) => {
    const previous = { ...preInterfaceStyleSettings, v: 11, revision: 43, language };
    const state = parsePersistedApplicationSettingsState(previous, "uk");
    expect(state).toEqual({ ...previous, overview: { ...previous.overview, logicFlow: true }, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", systemLanguage: "uk" });
    expect(resolveApplicationLanguage(state)).toBe(language);
    expect(() => parsePersistedApplicationSettingsState({ ...previous, language: "system" })).toThrow();
  });

  it.each(["fr", "system"])("migrates version twelve with its %s language and the classic interface", (language) => {
    const previous = { ...preInterfaceStyleSettings, language, v: 12, revision: 44 };
    expect(parsePersistedApplicationSettingsState(previous, "de")).toEqual({
      ...previous, overview: { ...previous.overview, logicFlow: true }, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", systemLanguage: "de",
    });
    expect(() => parsePersistedApplicationSettingsState({ ...previous, interfaceStyle: "eva" })).toThrow();
  });

  it("defaults version-thirteen profiles to Logic Flow while preserving their chosen interface and filters", () => {
    const previous = { ...settings, interfaceStyle: "eva", overview: { ...legacyOverview, kinds: ["server"] }, v: 13, revision: 8 };
    expect(parsePersistedApplicationSettingsState(previous, "uk")).toEqual({
      ...previous, v: APPLICATION_SETTINGS_VERSION, systemLanguage: "uk", overview: { ...previous.overview, logicFlow: true },
    });
    expect(() => parsePersistedApplicationSettingsState({
      ...previous, overview: { ...previous.overview, extra: true },
    })).toThrow("Invalid persisted");
  });

  it("accepts Eva and rejects unknown interface styles", () => {
    expect(parseApplicationSettingsValues({ ...settings, interfaceStyle: "eva" }).interfaceStyle).toBe("eva");
    expect(() => parseApplicationSettingsValues({ ...settings, interfaceStyle: "other" })).toThrow();
  });

  it("uses the system language when selected and accepts only the persisted fields on disk", () => {
    const persisted = { ...settings, v: APPLICATION_SETTINGS_VERSION, revision: 44, language: "system" };
    const state = parsePersistedApplicationSettingsState(persisted, "fr");
    expect(resolveApplicationLanguage(state)).toBe("fr");
    expect(resolveApplicationLanguage(parsePersistedApplicationSettingsState(persisted))).toBe("en");
    expect(isApplicationLanguage("system")).toBe(false);
    expect(isApplicationLanguagePreference("system")).toBe(true);
    expect(() => parsePersistedApplicationSettingsState(state)).toThrow("Invalid persisted application settings state");
    expect(() => parseApplicationSettingsState(persisted)).toThrow("Invalid application settings state");
    expect(() => parseApplicationSettingsUpdateInput({ expectedRevision: 44, settings: { ...settings, systemLanguage: "fr" } }))
      .toThrow("Invalid application settings update");
  });

  it.each([undefined, null, "", "FR", "fr-CA", "pt", "../fr"])("rejects unsupported language %s", (language) => {
    expect(isApplicationLanguage(language)).toBe(false);
    expect(() => parseApplicationSettingsValues({ ...settings, language })).toThrow("Invalid application settings");
  });

  it.each([false, true])("parses and freezes the explicit RDP clipboard=%s preference", (clipboard) => {
    const rdp = parseApplicationRdpSettings({ clipboard, transparentClipboard: false });
    expect(rdp).toEqual({ clipboard, transparentClipboard: false });
    expect(Object.isFrozen(rdp)).toBe(true);
    expect(parseApplicationSettingsValues({ ...settings, rdp }).rdp).toEqual({ clipboard, transparentClipboard: false });
  });

  it.each([false, true])("accepts transparent clipboard=%s without changing the connection default", (transparentClipboard) => {
    expect(parseApplicationRdpSettings({ clipboard: false, transparentClipboard })).toEqual({ clipboard: false, transparentClipboard });
  });

  it.each([undefined, null, {}, { clipboard: "false" }, { clipboard: 0 }, { clipboard: true },
    { clipboard: true, transparentClipboard: "false" }, { clipboard: true, transparentClipboard: false, extra: true }])(
    "rejects malformed RDP preferences %#", (rdp) => {
      expect(() => parseApplicationRdpSettings(rdp)).toThrow("Invalid RDP settings");
      expect(() => parseApplicationSettingsValues({ ...settings, rdp })).toThrow("Invalid application settings");
    },
  );

  it.each([false, true])("accepts disableWindowTransparency=%s independently of terminal transparency", (disableWindowTransparency) => {
    expect(parseApplicationSettingsValues({
      ...settings,
      disableWindowTransparency,
      terminal: { ...terminal, transparentWindows: !disableWindowTransparency },
    })).toMatchObject({
      disableWindowTransparency,
      terminal: { transparentWindows: !disableWindowTransparency },
    });
  });

  it("parses and deeply freezes exact state and update schemas", () => {
    const state = parseApplicationSettingsState({
      v: APPLICATION_SETTINGS_VERSION,
      revision: 7,
      systemLanguage: "en",
      ...settings,
    });
    const update = parseApplicationSettingsUpdateInput({
      expectedRevision: 7,
      settings,
    });

    expect(state).toEqual({ v: APPLICATION_SETTINGS_VERSION, revision: 7, systemLanguage: "en", ...settings });
    expect(update).toEqual({ expectedRevision: 7, settings });
    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state.terminal)).toBe(true);
    expect(Object.isFrozen(state.keyboardShortcuts)).toBe(true);
    expect(Object.isFrozen(state.overview)).toBe(true);
    expect(Object.isFrozen(state.rdp)).toBe(true);
    expect(Object.isFrozen(update)).toBe(true);
    expect(Object.isFrozen(update.settings)).toBe(true);
    expect(Object.isFrozen(update.settings.terminal)).toBe(true);
  });

  it.each(["auto", "light", "dark", "passion"])("accepts the %s icon independently of the application theme", (appIcon) => {
    expect(isApplicationIcon(appIcon)).toBe(true);
    expect(parseApplicationSettingsValues({ ...settings, theme: "dark", appIcon })).toEqual({
      ...settings,
      theme: "dark",
      appIcon,
    });
  });

  it("migrates exact version-two state while preserving every existing preference", () => {
    const previous = {
      v: 2,
      revision: 8,
      theme: "dark",
      reduceMotion: true,
      commandPaletteShortcut: "mod+alt+shift+p",
      terminal,
    };
    expect(() => parseApplicationSettingsState(previous)).toThrow("Invalid application settings state");
    const migrated = parsePersistedApplicationSettingsState(previous);
    expect(migrated).toEqual({ ...previous, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", language: "system", systemLanguage: DEFAULT_APPLICATION_LANGUAGE, disableWindowTransparency: false, appIcon: "auto", keyboardShortcuts: {}, reportScreenshotDirectory: null, overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS, rdp: DEFAULT_APPLICATION_RDP_SETTINGS });
    expect(Object.isFrozen(migrated)).toBe(true);
    expect(Object.isFrozen(migrated.terminal)).toBe(true);
  });

  it.each(["mod+shift+p", "mod+shift+v", "mod+alt+i"])("migrates version-three settings while preserving the existing %s palette shortcut", (commandPaletteShortcut) => {
    const previous = {
      v: 3,
      revision: 12,
      theme: "dark",
      appIcon: "passion",
      reduceMotion: true,
      commandPaletteShortcut,
      terminal,
    };
    const migrated = parsePersistedApplicationSettingsState(previous);
    expect(migrated).toEqual({ ...previous, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", language: "system", systemLanguage: DEFAULT_APPLICATION_LANGUAGE, disableWindowTransparency: false, keyboardShortcuts: {}, reportScreenshotDirectory: null, overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS, rdp: DEFAULT_APPLICATION_RDP_SETTINGS });
    expect(Object.isFrozen(migrated.keyboardShortcuts)).toBe(true);
  });

  it("migrates version-four settings to the Desktop screenshot location", () => {
    const { reportScreenshotDirectory: _directory, overview: _overview, disableWindowTransparency: _disableTransparency, rdp: _rdp, ...previousSettings } = preLanguageSettings;
    const previous = { v: 4, revision: 14, ...previousSettings };
    const migrated = parsePersistedApplicationSettingsState(previous);
    expect(migrated).toEqual({ ...previous, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", language: "system", systemLanguage: DEFAULT_APPLICATION_LANGUAGE, disableWindowTransparency: false, reportScreenshotDirectory: null, overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS, rdp: DEFAULT_APPLICATION_RDP_SETTINGS });
  });

  it("migrates version-five settings without discarding existing preferences", () => {
    const { overview: _overview, disableWindowTransparency: _disableTransparency, rdp: _rdp, ...previousSettings } = preLanguageSettings;
    const previous = { v: 5, revision: 19, ...previousSettings };
    expect(parsePersistedApplicationSettingsState(previous)).toEqual({
      ...previous, v: APPLICATION_SETTINGS_VERSION, interfaceStyle: "classic", language: "system", systemLanguage: DEFAULT_APPLICATION_LANGUAGE, disableWindowTransparency: false, overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
      rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
    });
  });

  it("preserves selected future types and empty selections in overview settings", () => {
    const parsed = parseApplicationOverviewSettings({
      kinds: ["future-kind", "operator"], statuses: [], lightning: true,
      sidebarDisabled: true, logicFlow: false, presentation: "list",
    });
    expect(parsed).toEqual({ kinds: ["future-kind", "operator"], statuses: [], lightning: true,
      sidebarDisabled: true, logicFlow: false, presentation: "list" });
    expect(Object.isFrozen(parsed.kinds)).toBe(true);
    expect(Object.isFrozen(parsed.statuses)).toBe(true);
    expect(Object.isFrozen(parsed)).toBe(true);
    for (const invalid of [
      { ...parsed, kinds: ["operator", "operator"] },
      { ...parsed, kinds: ["future\nkind"] },
      { ...parsed, kinds: Array.from({ length: 65 }, (_, index) => `kind-${index}`) },
      { ...parsed, statuses: ["broken"] },
      { ...parsed, statuses: ["healthy", "healthy"] },
      { ...parsed, lightning: "yes" },
      { ...parsed, logicFlow: "no" },
      { ...parsed, presentation: "table" },
      { ...parsed, extra: true },
    ]) expect(() => parseApplicationOverviewSettings(invalid)).toThrow("Invalid overview settings");
  });

  it.each(["/Users/operator/Pictures", "C:\\Users\\operator\\Pictures", "\\\\server\\share\\reports"])(
    "accepts an absolute screenshot directory %s", (directory) => {
      expect(isReportScreenshotDirectory(directory)).toBe(true);
      expect(parseApplicationSettingsValues({ ...settings, reportScreenshotDirectory: directory }))
        .toMatchObject({ reportScreenshotDirectory: directory });
    },
  );

  it("accepts the expanded shortcut syntax and freezes persisted overrides", () => {
    const parsed = parseApplicationSettingsValues({
      ...settings,
      commandPaletteShortcut: "mod+;",
      keyboardShortcuts: { newWindow: "mod+alt+n", terminalSettings: "mod+shift+," },
    });
    expect(parsed.commandPaletteShortcut).toBe("mod+;");
    expect(parsed.keyboardShortcuts).toEqual({ newWindow: "mod+alt+n", terminalSettings: "mod+shift+," });
    expect(Object.isFrozen(parsed.keyboardShortcuts)).toBe(true);
  });

  it("migrates exact version-one state with automatic icons and the default command palette shortcut", () => {
    const legacy = {
      v: 1,
      revision: 4,
      theme: "dark",
      reduceMotion: true,
      terminal,
    };
    expect(() => parseApplicationSettingsState(legacy)).toThrow("Invalid application settings state");
    expect(parsePersistedApplicationSettingsState(legacy)).toEqual({
      v: APPLICATION_SETTINGS_VERSION,
      revision: 4,
      interfaceStyle: "classic",
      language: "system",
      systemLanguage: DEFAULT_APPLICATION_LANGUAGE,
      theme: "dark",
      appIcon: "auto",
      reduceMotion: true,
      disableWindowTransparency: false,
      reportScreenshotDirectory: null,
      commandPaletteShortcut: "mod+k",
      keyboardShortcuts: {},
      terminal,
      overview: DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
      rdp: DEFAULT_APPLICATION_RDP_SETTINGS,
    });
  });

  it.each([
    { v: 1, revision: 0, theme: "dark", reduceMotion: true, terminal, extra: true },
    { v: 1, revision: 0, theme: "dark", reduceMotion: true, terminal, appIcon: "passion" },
    { v: 1, revision: -1, theme: "dark", reduceMotion: true, terminal },
    { v: 2, revision: 0, theme: "dark", reduceMotion: true, terminal },
    { v: 2, revision: 0, ...settings },
    { v: 2, revision: 0, theme: "dark", reduceMotion: true, commandPaletteShortcut: "mod+n", terminal },
    { v: 2, revision: 0, theme: "dark", reduceMotion: true, commandPaletteShortcut: "mod+k", terminal: { ...terminal, fontSize: 100 } },
    { v: 3, revision: 0, ...settings },
    { v: 3, revision: 0, theme: "dark", appIcon: "auto", reduceMotion: true, commandPaletteShortcut: "mod+n", terminal },
  ])("rejects malformed legacy settings instead of silently discarding fields %#", (value) => {
    expect(() => parsePersistedApplicationSettingsState(value)).toThrow("Invalid persisted application settings state");
  });

  it.each([
    null,
    [],
    { ...terminal, extra: true },
    { ...terminal, fontId: "system" },
    { ...terminal, fontSize: 7 },
    { ...terminal, fontSize: 33 },
    { ...terminal, fontSize: 13.5 },
    { ...terminal, cursorStyle: "beam" },
    { ...terminal, cursorBlink: "yes" },
    { ...terminal, smoothScrolling: 1 },
  ])("rejects invalid terminal settings %#", (value) => {
    expect(() => parseApplicationTerminalSettings(value)).toThrow("Invalid terminal settings");
  });

  it.each([
    null,
    { theme: "system", reduceMotion: false },
    { ...settings, extra: true },
    { ...settings, theme: "sepia" },
    { ...settings, appIcon: "system" },
    { ...settings, appIcon: "Passion" },
    { ...settings, appIcon: null },
    { ...settings, appIcon: "../passion.png" },
    { ...settings, appIcon: undefined },
    { ...settings, reduceMotion: "yes" },
    { ...settings, disableWindowTransparency: "yes" },
    { ...settings, disableWindowTransparency: 1 },
    { ...settings, disableWindowTransparency: null },
    { ...settings, disableWindowTransparency: undefined },
    { ...settings, reportScreenshotDirectory: "" },
    { ...settings, reportScreenshotDirectory: "Pictures" },
    { ...settings, reportScreenshotDirectory: "../Pictures" },
    { ...settings, reportScreenshotDirectory: "/tmp/new\nfolder" },
    { ...settings, reportScreenshotDirectory: 42 },
    { ...settings, reportScreenshotDirectory: "/" + "x".repeat(4096) },
    { ...settings, commandPaletteShortcut: "k" },
    { ...settings, commandPaletteShortcut: "shift+k" },
    { ...settings, commandPaletteShortcut: "mod+alt+alt+k" },
    { ...settings, commandPaletteShortcut: "mod+space" },
    { ...settings, terminal: { ...terminal, extra: true } },
    { ...settings, keyboardShortcuts: undefined },
    { ...settings, keyboardShortcuts: { newWindow: "mod+c" } },
    { ...settings, keyboardShortcuts: { missingAction: "mod+p" } },
  ])("rejects invalid application setting values %#", (value) => {
    expect(() => parseApplicationSettingsValues(value)).toThrow("Invalid application settings");
  });

  it.each([APPLICATION_SETTINGS_VERSION - 1, APPLICATION_SETTINGS_VERSION + 1])(
    "rejects noncurrent state version %s outside the migration parser", (v) => {
      expect(() => parseApplicationSettingsState({ v, revision: 0, systemLanguage: "en", ...settings }))
        .toThrow("Invalid application settings state");
    },
  );

  it.each([
    { name: "negative revision", patch: { revision: -1 } },
    { name: "fractional revision", patch: { revision: 1.5 } },
    { name: "extra field", patch: { extra: true } },
    { name: "unknown theme", patch: { theme: "sepia" } },
    { name: "unknown icon", patch: { appIcon: "system" } },
    { name: "unknown system language", patch: { systemLanguage: "pt" } },
    { name: "unresolved system language", patch: { systemLanguage: "system" } },
  ])("rejects current state with $name", ({ patch }) => {
    expect(() => parseApplicationSettingsState({ v: APPLICATION_SETTINGS_VERSION, revision: 0, systemLanguage: "en", ...settings, ...patch }))
      .toThrow("Invalid application settings state");
  });

  it.each([
    { settings },
    { expectedRevision: -1, settings },
    { expectedRevision: 0, settings, extra: true },
    { expectedRevision: 0, settings: { ...settings, extra: true } },
    { expectedRevision: 0, settings: { ...settings, appIcon: "system" } },
  ])("rejects invalid update input %#", (value) => {
    expect(() => parseApplicationSettingsUpdateInput(value)).toThrow("Invalid application settings update");
  });
});
