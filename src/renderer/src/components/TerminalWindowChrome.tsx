import type { CSSProperties, ReactNode } from "react";
import { Button, Tooltip } from "../eva/controls";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faGear } from "@fortawesome/free-solid-svg-icons";

import type { GhosttyTerminalAppearance } from "./GhosttyTerminal";
import { useMessages } from "../i18n/ApplicationLocaleProvider";

export function TerminalWindowFrame({
  appearance,
  children,
  label,
  nativeChromeSupported,
  transparent,
}: {
  readonly appearance: GhosttyTerminalAppearance;
  readonly children: ReactNode;
  readonly label: string;
  readonly nativeChromeSupported: boolean;
  readonly transparent: boolean;
}): React.JSX.Element {
  const platform = navigator.platform;
  const nativeChrome = nativeChromeSupported
    ? /Mac/iu.test(platform) ? "macos" : /Win/iu.test(platform) ? "windows" : "standard"
    : "standard";
  const style = {
    "--terminal-background": appearance.theme?.background ?? "var(--color-background)",
    "--terminal-foreground": appearance.theme?.foreground ?? "var(--color-foreground)",
    "--terminal-background-opacity": `${(appearance.theme?.backgroundOpacity ?? 1) * 100}%`,
  } as CSSProperties;

  return (
    <main
      aria-label={label}
      className="terminal-window"
      data-native-chrome={nativeChrome}
      data-transparent={transparent}
      style={style}
    >
      {children}
    </main>
  );
}

export function TerminalWindowToolbar({
  actions,
  children,
  description,
  onOpenSettings,
}: {
  readonly actions: ReactNode;
  readonly children: ReactNode;
  readonly description: string;
  readonly onOpenSettings: () => void;
}): React.JSX.Element {
  const { shortcutActions } = useMessages();
  return (
    <header aria-label={description} className="terminal-window__toolbar">
      {children}
      <div className="terminal-window__actions">
        {actions}
        <Tooltip delay={250}>
          <Button
            aria-label={shortcutActions.terminalSettings.label}
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onOpenSettings}
          >
            <FontAwesomeIcon aria-hidden icon={faGear} />
          </Button>
          <Tooltip.Content placement="bottom">{shortcutActions.terminalSettings.label}</Tooltip.Content>
        </Tooltip>
      </div>
    </header>
  );
}
