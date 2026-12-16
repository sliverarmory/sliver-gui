import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons";

import { Button, Tooltip } from "../eva/controls";
import { useMessages } from "../i18n/ApplicationLocaleProvider";
import { AppCommandPalette, type AppCommandPaletteProps } from "./AppCommandPalette";
import { CommandPaletteShortcutKbd } from "./CommandPaletteShortcut";

export type AppCommandPaletteLauncherProps = Omit<AppCommandPaletteProps, "isOpen" | "onOpenChange">;

export function AppCommandPaletteLauncher({
  commands,
  hasMoreTargets = false,
  shortcut,
}: AppCommandPaletteLauncherProps): React.JSX.Element {
  const { shell } = useMessages();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => window.sliver.onCommandPaletteRequested(() => {
    setIsOpen((current) => !current);
  }), []);

  return (
    <>
      <Tooltip delay={250}>
        <Button
          aria-label={shell.openPalette}
          isIconOnly
          size="sm"
          variant="ghost"
          onPress={() => setIsOpen(true)}
        >
          <FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} />
        </Button>
        <Tooltip.Content placement="bottom">
          <span className="flex items-center gap-2">
            {shell.commandPalette}
            <CommandPaletteShortcutKbd className="text-xs" shortcut={shortcut} />
          </span>
        </Tooltip.Content>
      </Tooltip>
      <AppCommandPalette
        commands={commands}
        hasMoreTargets={hasMoreTargets}
        isOpen={isOpen}
        shortcut={shortcut}
        onOpenChange={setIsOpen}
      />
    </>
  );
}
