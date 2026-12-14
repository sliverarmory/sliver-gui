import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_APPLICATION_SETTINGS_STATE,
  type ApplicationSettingsState,
} from "../../../shared/application-settings-contracts";
import {
  DEFAULT_CONSOLE_TERMINAL_SETTINGS,
  type ConsoleTerminalSettings,
} from "../components/console-terminal-settings";
import { ApplicationLocaleProvider } from "../i18n/ApplicationLocaleProvider";
import { messagesForLanguage } from "../i18n/messages";
import { SettingsPage, type SettingsPageProps } from "./SettingsPage";
import { deferred } from "../../../tests/renderer-test-helpers";
import { InterfaceStyleContext } from "../eva/use-eva-interface";

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [],
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "getAnimations");
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "sliver");
});

describe("SettingsPage", () => {
  it("offers language names in their own languages and renders the active locale", async () => {
    const user = userEvent.setup();
    const onLanguageChange = vi.fn();
    const props = settingsProps({ onLanguageChange });
    const { rerender } = render(<SettingsPage {...props} />);
    const language = screen.getByRole("button", { name: /Language$/u });
    expect(language).toHaveTextContent("System language");
    expect(screen.queryByText("Applies immediately to Settings and navigation.")).not.toBeInTheDocument();
    expect(screen.queryByText("Uses the first supported language in your system preferences, or English if none match.")).not.toBeInTheDocument();
    await user.click(language);
    expect(screen.getByRole("option", { name: "System language" })).toHaveAttribute("aria-selected", "true");
    for (const [id, label] of [
      ["en", "English"], ["de", "Deutsch"], ["es", "Español"], ["fr", "Français"], ["ja", "日本語"], ["pt-BR", "Português (Brasil)"], ["uk", "Українська"],
    ] as const) {
      expect(screen.getByRole("option", { name: label }).querySelector("span[lang]")).toHaveAttribute("lang", id);
    }
    await user.click(screen.getByRole("option", { name: "日本語" }));
    expect(onLanguageChange).toHaveBeenCalledExactlyOnceWith("ja");

    rerender(
      <ApplicationLocaleProvider language="ja">
        <SettingsPage {...props} settings={{ ...props.settings, language: "ja" }} />
      </ApplicationLocaleProvider>,
    );
    const { settings, terminal } = messagesForLanguage("ja");
    expect(document.documentElement).toHaveAttribute("lang", "ja");
    expect(screen.getByRole("heading", { name: "設定" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(settings.language, "u") }));
    await user.click(screen.getByRole("option", { name: settings.systemLanguage }));
    expect(onLanguageChange).toHaveBeenLastCalledWith("system");
    await user.click(screen.getByRole("tab", { name: settings.terminal }));
    expect(screen.getByRole("textbox", { name: terminal.fontSize })).toHaveValue("13");
  });

  it("presents a concise General and Terminal hierarchy with app-wide copy", async () => {
    const user = userEvent.setup();
    renderSettings();

    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Accessibility" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Report Screenshots" })).toBeInTheDocument();
    expect(screen.getByLabelText("Report screenshot save location")).toHaveTextContent("Desktop (default)");
    expect(screen.getByRole("button", { name: "Use Desktop" })).toBeDisabled();
    expect(screen.getByRole("radiogroup", { name: "Color theme" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "App icon" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Disable window transparency" })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Reduce motion" })).toBeInTheDocument();

    const shortcutsTab = screen.getByRole("tab", { name: "Keyboard Shortcuts" });
    expect(shortcutsTab).toHaveClass("w-auto", "shrink-0", "whitespace-nowrap");
    await user.click(shortcutsTab);

    expect(screen.getByRole("heading", { name: "Keyboard Shortcuts" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change shortcut for Open command palette" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search shortcuts" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset all to defaults" })).toBeDisabled();
    expect(screen.getByLabelText(/(?:Command|Ctrl) \+ K/u)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Terminal" }));

    expect(screen.getByRole("heading", { name: "Terminal Appearance" })).toBeInTheDocument();
    expect(screen.getByText("Applied to every console, SSH session, and managed shell window.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Font size" })).toHaveValue("13");
    expect(screen.getByRole("button", { name: "Reset defaults" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Discard" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("chooses a report screenshot folder and can restore the Desktop default", async () => {
    const user = userEvent.setup();
    const directory = "/Users/operator/Documents/reports";
    const chooser = vi.fn().mockResolvedValue({ ok: true, value: { directory } });
    Object.defineProperty(window, "sliver", {
      configurable: true,
      value: { chooseReportScreenshotDirectory: chooser },
    });
    const onReportScreenshotDirectoryChange = vi.fn();
    renderSettings({ onReportScreenshotDirectoryChange });

    await user.click(screen.getByRole("button", { name: "Browse…" }));
    await waitFor(() => expect(onReportScreenshotDirectoryChange).toHaveBeenCalledExactlyOnceWith(directory));
    expect(chooser).toHaveBeenCalledOnce();

    cleanup();
    renderSettings({
      settings: { ...DEFAULT_APPLICATION_SETTINGS_STATE, reportScreenshotDirectory: directory },
      onReportScreenshotDirectoryChange,
    });
    expect(screen.getByLabelText("Report screenshot save location")).toHaveTextContent(directory);
    await user.click(screen.getByRole("button", { name: "Use Desktop" }));
    expect(onReportScreenshotDirectoryChange).toHaveBeenLastCalledWith(null);
  });

  it("keeps the Eva screenshot chooser focused and refuses repeated keyboard presses while pending", async () => {
    const user = userEvent.setup();
    const result = deferred<{ ok: true; value: { directory: string } }>();
    const chooser = vi.fn(() => result.promise);
    Object.defineProperty(window, "sliver", { configurable: true, value: { chooseReportScreenshotDirectory: chooser } });
    const onReportScreenshotDirectoryChange = vi.fn();
    const props = settingsProps({ onReportScreenshotDirectoryChange });
    const tree = (style: "classic" | "eva") =>
      <InterfaceStyleContext value={style}><SettingsPage {...props} /></InterfaceStyleContext>;
    const { rerender } = render(tree("eva"));
    const browse = screen.getByRole("button", { name: "Browse…" });
    expect(browse).toHaveClass("eu-btn");
    expect(browse).toHaveAttribute("data-variant", "secondary");
    expect(browse).not.toHaveAttribute("data-rac");
    expect(screen.getByRole("button", { name: "Use Desktop" })).toBeDisabled();

    browse.focus();
    await user.keyboard("{Enter}");
    expect(browse).toHaveFocus();
    expect(browse).toHaveAttribute("aria-busy", "true");
    expect(browse).toHaveAttribute("aria-disabled", "true");
    await user.keyboard(" {Enter}");
    expect(chooser).toHaveBeenCalledTimes(1);
    result.resolve({ ok: true, value: { directory: "/photos" } });
    await waitFor(() => expect(browse).not.toHaveAttribute("aria-busy"));
    expect(onReportScreenshotDirectoryChange).toHaveBeenCalledExactlyOnceWith("/photos");

    rerender(tree("classic"));
    expect(screen.getByRole("button", { name: "Browse…" })).toHaveClass("button");
  });

  it("leaves the setting alone when folder selection is canceled", async () => {
    const user = userEvent.setup();
    Object.defineProperty(window, "sliver", {
      configurable: true,
      value: { chooseReportScreenshotDirectory: vi.fn().mockResolvedValue({ ok: false, error: "cancelled" }) },
    });
    const onReportScreenshotDirectoryChange = vi.fn();
    renderSettings({ onReportScreenshotDirectoryChange });

    await user.click(screen.getByRole("button", { name: "Browse…" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Browse…" })).toBeEnabled());
    expect(onReportScreenshotDirectoryChange).not.toHaveBeenCalled();
  });

  it("records the app-wide command palette shortcut from Keyboard Shortcuts settings", async () => {
    const user = userEvent.setup();
    const onKeyboardShortcutChange = vi.fn();
    renderSettings({ onKeyboardShortcutChange });
    await user.click(screen.getByRole("tab", { name: "Keyboard Shortcuts" }));

    await user.click(screen.getByRole("button", { name: "Change shortcut for Open command palette" }));
    await user.keyboard("{Control>}{Shift>}p{/Shift}{/Control}");

    expect(onKeyboardShortcutChange).toHaveBeenCalledExactlyOnceWith("commandPalette", "mod+shift+p");
  });

  it("defaults to Eva UI and switches interface style independently of the color theme", async () => {
    const user = userEvent.setup();
    const onInterfaceStyleChange = vi.fn();
    const onThemeChange = vi.fn();
    const props = settingsProps({ onInterfaceStyleChange, onThemeChange });
    const { rerender } = render(<SettingsPage {...props} />);
    const options = () => within(screen.getByRole("radiogroup", { name: "Interface style" }));
    expect(options().getByRole("radio", { name: "Eva UI" })).toBeChecked();
    await user.click(options().getByRole("radio", { name: "Classic" }));
    expect(onInterfaceStyleChange).toHaveBeenLastCalledWith("classic");
    rerender(<SettingsPage {...props} settings={{ ...props.settings, interfaceStyle: "classic" }} />);
    expect(options().getByRole("radio", { name: "Classic" })).toBeChecked();
    await user.click(options().getByRole("radio", { name: "Eva UI" }));
    expect(onInterfaceStyleChange).toHaveBeenLastCalledWith("eva");
    expect(onThemeChange).not.toHaveBeenCalled();
  });

  it("mounts icon and motion previews only in Eva and follows preference changes", () => {
    const props = settingsProps();
    const tree = (settings: ApplicationSettingsState) => (
      <InterfaceStyleContext value={settings.interfaceStyle}>
        <SettingsPage {...props} settings={settings} />
      </InterfaceStyleContext>
    );
    const classic = { ...props.settings, interfaceStyle: "classic" } as const;
    const { container, rerender } = render(tree(classic));
    expect(container.querySelector(".eva-settings-preview")).toBeNull();

    const eva = { ...props.settings, interfaceStyle: "eva", appIcon: "light" } as const;
    rerender(tree(eva));
    expect(container.querySelector(".eu-hex-field")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("img", { name: "App icon · Light" }))
      .toHaveAttribute("src", expect.stringContaining("icon1a-light.png"));
    const wave = container.querySelector(".eu-wf");
    expect(wave).toHaveAttribute("aria-hidden", "true");
    expect(wave).toHaveAttribute("data-paused", "false");

    rerender(tree({ ...eva, appIcon: "passion", reduceMotion: true }));
    expect(screen.getByRole("img", { name: "App icon · Passion" }))
      .toHaveAttribute("src", expect.stringContaining("passion.png"));
    expect(wave).toHaveAttribute("data-paused", "true");

    rerender(tree(classic));
    expect(container.querySelector(".eva-settings-preview")).toBeNull();
    expect(screen.getByRole("radio", { name: "Classic" })).toBeChecked();
  });

  it("applies app-wide theme and motion choices directly", async () => {
    const user = userEvent.setup();
    const onThemeChange = vi.fn();
    const onReduceMotionChange = vi.fn();
    renderSettings({ onThemeChange, onReduceMotionChange });

    const system = screen.getByRole("radio", { name: "System" });
    expect(system).toHaveAttribute("aria-checked", "true");

    await user.click(within(screen.getByRole("radiogroup", { name: "Color theme" }))
      .getByRole("radio", { name: "Light" }));
    await user.click(screen.getByRole("switch", { name: "Reduce motion" }));

    expect(onThemeChange).toHaveBeenCalledExactlyOnceWith("light");
    expect(onReduceMotionChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each(["Light", "Dark", "Passion"])("selects the %s app icon independently of the color theme", async (label) => {
    const user = userEvent.setup();
    const onAppIconChange = vi.fn();
    const onThemeChange = vi.fn();
    renderSettings({
      settings: { ...DEFAULT_APPLICATION_SETTINGS_STATE, theme: "light" },
      onAppIconChange,
      onThemeChange,
    });

    const icons = within(screen.getByRole("radiogroup", { name: "App icon" }));
    expect(icons.getByRole("radio", { name: "Auto" })).toHaveAttribute("aria-checked", "true");
    await user.click(icons.getByRole("radio", { name: label }));

    expect(onAppIconChange).toHaveBeenCalledExactlyOnceWith(label.toLowerCase());
    expect(onThemeChange).not.toHaveBeenCalled();
  });

  it("applies the window transparency preference immediately and disables changes while saving", async () => {
    const user = userEvent.setup();
    const onDisableWindowTransparencyChange = vi.fn();
    const props = settingsProps({ onDisableWindowTransparencyChange });
    const { rerender } = render(<SettingsPage {...props} />);

    await user.click(screen.getByRole("switch", { name: "Disable window transparency" }));
    expect(onDisableWindowTransparencyChange).toHaveBeenCalledExactlyOnceWith(true);

    const settings = { ...DEFAULT_APPLICATION_SETTINGS_STATE, disableWindowTransparency: true };
    rerender(<SettingsPage {...props} settings={settings} />);
    expect(screen.getByRole("switch", { name: "Disable window transparency" })).toBeChecked();
    await user.click(screen.getByRole("switch", { name: "Disable window transparency" }));
    expect(onDisableWindowTransparencyChange).toHaveBeenLastCalledWith(false);

    rerender(<SettingsPage {...props} settings={settings} isSaving />);
    expect(screen.getByRole("switch", { name: "Disable window transparency" })).toBeDisabled();
  });

  it.each(["classic", "eva"] as const)("returns to Auto and disables icon changes while saving in %s", async (interfaceStyle) => {
    const user = userEvent.setup();
    const onAppIconChange = vi.fn();
    const props = settingsProps({
      settings: { ...DEFAULT_APPLICATION_SETTINGS_STATE, interfaceStyle, appIcon: "passion" },
      onAppIconChange,
    });
    const { rerender } = render(<SettingsPage {...props} />);

    const icons = within(screen.getByRole("radiogroup", { name: "App icon" }));
    expect(icons.getByRole("radio", { name: "Passion" })).toHaveAttribute("aria-checked", "true");
    await user.click(icons.getByRole("radio", { name: "Auto" }));
    expect(onAppIconChange).toHaveBeenCalledExactlyOnceWith("auto");

    rerender(<SettingsPage {...props} isSaving />);
    for (const radio of icons.getAllByRole("radio")) {
      if (interfaceStyle === "eva") expect(radio).toHaveAttribute("aria-disabled", "true");
      else expect(radio).toBeDisabled();
    }
    await user.click(icons.getByRole("radio", { name: "Light" }));
    expect(onAppIconChange).toHaveBeenCalledOnce();
  });

  it.each(["classic", "eva"] as const)("keeps %s terminal edits local until Save", async (style) => {
    const user = userEvent.setup();
    const onTerminalChange = vi.fn();
    render(<InterfaceStyleContext value={style}><SettingsPage {...settingsProps({ onTerminalChange })} /></InterfaceStyleContext>);
    await user.click(screen.getByRole("tab", { name: "Terminal" }));

    await user.click(screen.getByRole("switch", { name: "Smooth scrolling" }));

    expect(onTerminalChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Discard" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();

    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveClass(style === "eva" ? "eu-btn" : "button");
    save.focus();
    await user.keyboard(" ");
    expect(onTerminalChange).toHaveBeenCalledExactlyOnceWith({
      ...DEFAULT_CONSOLE_TERMINAL_SETTINGS,
      smoothScrolling: true,
    });
  });

  it("does not save an invalid terminal draft", async () => {
    const user = userEvent.setup();
    const onTerminalChange = vi.fn();
    renderSettings({
      settings: applicationSettings({ fontSize: 99 }),
      onTerminalChange,
    });
    await user.click(screen.getByRole("tab", { name: "Terminal" }));
    await user.click(screen.getByRole("switch", { name: "Smooth scrolling" }));

    expect(screen.getByRole("button", { name: "Discard" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(onTerminalChange).not.toHaveBeenCalled();
  });

  it("preserves a dirty terminal draft across external updates and discards to the latest value", async () => {
    const user = userEvent.setup();
    const initial = applicationSettings({ fontSize: 13 });
    const next = applicationSettings({ fontSize: 15 }, 2);
    const props = settingsProps({ settings: initial });
    const { rerender } = render(<SettingsPage {...props} />);
    await user.click(screen.getByRole("tab", { name: "Terminal" }));

    await user.click(screen.getByRole("switch", { name: "Blinking cursor" }));

    rerender(<SettingsPage {...props} settings={next} />);
    expect(screen.getByRole("textbox", { name: "Font size" })).toHaveValue("13");
    expect(screen.getByRole("switch", { name: "Blinking cursor" })).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByRole("textbox", { name: "Font size" })).toHaveValue("15");
    expect(screen.getByRole("switch", { name: "Blinking cursor" })).toBeChecked();
  });

  it("resets a non-default terminal draft before saving it", async () => {
    const user = userEvent.setup();
    const onTerminalChange = vi.fn();
    renderSettings({
      settings: applicationSettings({
        fontId: "jetbrains-mono",
        fontSize: 18,
        cursorStyle: "bar",
        cursorBlink: false,
        smoothScrolling: true,
      }),
      onTerminalChange,
    });
    await user.click(screen.getByRole("tab", { name: "Terminal" }));

    await user.click(screen.getByRole("button", { name: "Reset defaults" }));
    expect(screen.getByRole("textbox", { name: "Font size" })).toHaveValue("13");
    expect(onTerminalChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onTerminalChange).toHaveBeenCalledExactlyOnceWith(DEFAULT_CONSOLE_TERMINAL_SETTINGS);
  });
});

function renderSettings(overrides: Partial<SettingsPageProps> = {}): void {
  render(<SettingsPage {...settingsProps(overrides)} />);
}

function settingsProps(overrides: Partial<SettingsPageProps> = {}): SettingsPageProps {
  return {
    settings: DEFAULT_APPLICATION_SETTINGS_STATE,
    onLanguageChange: vi.fn(),
    onAppIconChange: vi.fn(),
    onInterfaceStyleChange: vi.fn(),
    onThemeChange: vi.fn(),
    onReduceMotionChange: vi.fn(),
    onDisableWindowTransparencyChange: vi.fn(),
    onReportScreenshotDirectoryChange: vi.fn(),
    onKeyboardShortcutChange: vi.fn(),
    onResetKeyboardShortcuts: vi.fn(),
    onTerminalChange: vi.fn(),
    ...overrides,
  };
}

function applicationSettings(
  terminal: Partial<ConsoleTerminalSettings>,
  revision = 1,
): ApplicationSettingsState {
  return {
    ...DEFAULT_APPLICATION_SETTINGS_STATE,
    revision,
    terminal: {
      ...DEFAULT_CONSOLE_TERMINAL_SETTINGS,
      ...terminal,
    },
  };
}
