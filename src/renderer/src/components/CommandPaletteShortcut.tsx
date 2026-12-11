import { useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Button, Kbd } from "../eva/controls";

import {
  DEFAULT_COMMAND_PALETTE_SHORTCUT,
  isCommandPaletteShortcut,
  normalizeCommandPaletteShortcutKey,
} from "../../../shared/application-settings-contracts";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { shortcutRecorderCopy } from "../i18n/shortcut-recorder-copy";

interface ShortcutKeyboardEvent {
  readonly altKey: boolean;
  readonly code?: string;
  readonly ctrlKey: boolean;
  readonly key: string;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

export interface CommandPaletteShortcutRecorderProps {
  readonly isDisabled?: boolean;
  readonly shortcut: string;
  readonly onChange: (shortcut: string) => void;
}

export interface CommandPaletteShortcutFormatOptions {
  readonly macCommandKey?: "name" | "symbol";
}

export function CommandPaletteShortcutRecorder({
  isDisabled = false,
  shortcut,
  onChange,
}: CommandPaletteShortcutRecorderProps): React.JSX.Element {
  const copy = useLocalizedCopy(shortcutRecorderCopy);
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState<string>();

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (!isRecording) return;
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      setIsRecording(false);
      setError(undefined);
      return;
    }

    const next = commandPaletteShortcutFromKeyboardEvent(event);
    if (!next) {
      const hasModifier = isApplePlatform() ? event.metaKey : event.ctrlKey;
      setError(hasModifier && normalizeCommandPaletteShortcutKey(event.key, event.code)
        ? copy.reserved
        : hasModifier
          ? copy.keyRequired
          : copy.modifierRequired);
      return;
    }

    setIsRecording(false);
    setError(undefined);
    onChange(next);
  };

  return (
    <div className="flex min-w-0 flex-col items-start gap-2 sm:shrink-0 sm:items-end">
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
        <CommandPaletteShortcutKbd shortcut={shortcut} />
        <Button
          aria-pressed={isRecording}
          data-command-palette-shortcut-recorder={isRecording ? "true" : undefined}
          isDisabled={isDisabled}
          size="sm"
          variant={isRecording ? "primary" : "outline"}
          onBlur={() => {
            setIsRecording(false);
            setError(undefined);
          }}
          onKeyDown={handleKeyDown}
          onPress={() => {
            setIsRecording((current) => !current);
            setError(undefined);
          }}
        >
          {isRecording ? copy.pressShortcut : copy.changeShortcut}
        </Button>
        <Button
          isDisabled={isDisabled || shortcut === DEFAULT_COMMAND_PALETTE_SHORTCUT}
          size="sm"
          variant="tertiary"
          onPress={() => onChange(DEFAULT_COMMAND_PALETTE_SHORTCUT)}
        >
          {copy.reset}
        </Button>
      </div>
      <p
        aria-live="polite"
        className={error ? "text-xs text-danger sm:text-right" : "text-xs text-muted sm:text-right"}
      >
        {error ?? (isRecording ? copy.escapeCancels : copy.windowFocused)}
      </p>
    </div>
  );
}

export function CommandPaletteShortcutKbd({
  className,
  shortcut,
  slot,
}: {
  readonly className?: string;
  readonly shortcut: string;
  readonly slot?: string;
}): React.JSX.Element {
  const tokens = shortcut.split("+");
  const key = tokens.at(-1) ?? "";
  const modifiers = tokens.slice(0, -1);
  const apple = isApplePlatform();

  return (
    <Kbd
      aria-label={formatCommandPaletteShortcut(shortcut, apple)}
      {...(className === undefined ? {} : { className })}
      {...(slot === undefined ? {} : { slot })}
    >
      {modifiers.map((modifier) => {
        if (modifier === "mod") {
          return <Kbd.Abbr key="mod" keyValue={apple ? "command" : "ctrl"} />;
        }
        if (modifier === "alt") {
          return <Kbd.Abbr key="alt" keyValue={apple ? "option" : "alt"} />;
        }
        return <Kbd.Abbr key="shift" keyValue="shift" />;
      })}
      {key.toLowerCase() === "arrowleft" || key.toLowerCase() === "arrowright" ? (
        <Kbd.Abbr keyValue={key.toLowerCase() === "arrowleft" ? "left" : "right"} />
      ) : <Kbd.Content>{shortcutKeyLabel(key)}</Kbd.Content>}
    </Kbd>
  );
}

export function commandPaletteShortcutFromKeyboardEvent(
  event: ShortcutKeyboardEvent,
  apple = isApplePlatform(),
): string | undefined {
  const key = normalizeCommandPaletteShortcutKey(event.key, event.code);
  if (!key) return undefined;

  const primaryModifier = apple ? event.metaKey : event.ctrlKey;
  const unsupportedPrimaryModifier = apple ? event.ctrlKey : event.metaKey;
  if (unsupportedPrimaryModifier) return undefined;

  const modifiers = [
    primaryModifier ? "mod" : undefined,
    event.altKey ? "alt" : undefined,
    event.shiftKey ? "shift" : undefined,
  ].filter((modifier): modifier is string => modifier !== undefined);
  const shortcut = [...modifiers, key].join("+");
  return isCommandPaletteShortcut(shortcut) ? shortcut : undefined;
}

export function formatCommandPaletteShortcut(
  shortcut: string,
  apple = isApplePlatform(),
  options: CommandPaletteShortcutFormatOptions = {},
): string {
  const labels = shortcut.split("+").map((token) => {
    if (token === "mod") {
      return apple ? options.macCommandKey === "symbol" ? "⌘" : "Command" : "Ctrl";
    }
    if (token === "alt") return apple ? "Option" : "Alt";
    if (token === "shift") return "Shift";
    return shortcutKeyLabel(token);
  });
  return labels.join(" + ");
}

export function isApplePlatform(platform = globalThis.navigator?.platform ?? ""): boolean {
  return /Mac|iPhone|iPad/u.test(platform);
}

function shortcutKeyLabel(value: string): string {
  if (value.toLowerCase() === "arrowleft") return "Left Arrow";
  if (value.toLowerCase() === "arrowright") return "Right Arrow";
  if (value.toLowerCase() === "arrowup") return "Up Arrow";
  if (value.toLowerCase() === "arrowdown") return "Down Arrow";
  return value.toUpperCase();
}
