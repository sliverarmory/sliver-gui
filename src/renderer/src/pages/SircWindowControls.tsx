import { useContext, type ComponentPropsWithoutRef } from "react";
import { Button, Tooltip } from "@heroui/react";
import type { ChatChannel } from "../../../shared/chat-contracts";
import { useApplicationContextMenuScope } from "../components/ApplicationContextMenu";
import type { SircIconName } from "../components/sirc/SircIcon";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { sircCopy } from "../i18n/sirc-copy";
import { Menu, SircAppearance, visibleModes, type MenuItem } from "./SircControls";
import type { useSircDesktop } from "./SircDesktop";
import type { SircDialog, useSircClient } from "./use-sirc-client";

type Desktop = ReturnType<typeof useSircDesktop>;
type Client = ReturnType<typeof useSircClient>;

export function windowIcon(key: string): SircIconName {
  if (key === "status") return "server";
  if (key === "list") return "channels";
  if (key === "search") return "search";
  return key.startsWith("channel:") ? "channel" : "user";
}

export function windowCaption(name: string, channel?: ChatChannel) {
  const modes = visibleModes(channel);
  return [name, modes && `[${modes}]`, channel && `[${channel.members.length}]`, channel?.topic].filter(Boolean).join(" ");
}

export function WindowCaption({ name, channel, open }: { name: string; channel: ChatChannel | undefined; open: () => void }) {
  const copy = useLocalizedCopy(sircCopy);
  if (!channel) return <strong className="sirc-caption">{name}</strong>;
  const modes = visibleModes(channel);
  return <button className="sirc-caption" onClick={open} title={copy.channelProperties} aria-haspopup="dialog">
    <strong>{name}</strong>
    {modes && <span>[{modes}]</span>}
    <span aria-label={`${channel.members.length} ${copy.users}`}>[{channel.members.length}]</span>
    {channel.topic && <span className="sirc-caption-topic">{channel.topic}</span>}
  </button>;
}

// Menu and modifier-click actions always target the clicked window, even when it is inactive.
export function useWindowCommands(desktop: Desktop, client: Client, openDialog: (name: SircDialog) => void) {
  const copy = useLocalizedCopy(sircCopy);
  return (key: string) => {
    const minimized = desktop.isMinimized(key);
    const maximized = desktop.isMaximized(key);
    const minimize = () => { if (!minimized) desktop.minimize(key); };
    const restore = () => minimized ? desktop.activate(key) : desktop.restore(key);
    const maximize = () => desktop.maximize(key);
    const close = () => { if (key !== "status") client.closeConversation(key); };
    function settings(dialog: "window" | "channel") {
      desktop.activate(key, true);
      openDialog(dialog);
    }
    const items: MenuItem[] = [
      { label: copy.restore, action: restore, disabled: !minimized && !maximized },
      { label: copy.minimize, action: minimize, disabled: minimized },
      { label: copy.maximize, action: maximize, disabled: maximized },
      { label: copy.windowOptions, action: () => settings("window") },
    ];
    if (key.startsWith("channel:")) items.push({ label: copy.channelProperties, action: () => settings("channel") });
    if (key !== "status") items.push({ label: copy.closeConversation, action: close });
    return { key, minimized, maximized, minimize, restore, maximize, close, items, activate: () => desktop.activate(key) };
  };
}

export type WindowCommands = ReturnType<ReturnType<typeof useWindowCommands>>;

export function useWindowContextMenu({ items }: WindowCommands) {
  return useApplicationContextMenuScope({
    builtInPolicy: "inspect-only",
    actions: items.map((item, index) => ({
      id: `window-${index}`, label: item.label, isDisabled: !!item.disabled, onAction: item.action,
      separatorBefore: index === 3 || index === 5,
    })),
  });
}

export function WindowButton({ commands, ...props }: ComponentPropsWithoutRef<"button"> & { commands: WindowCommands }) {
  const scope = useWindowContextMenu(commands);
  return <button type="button" {...scope} {...props} onContextMenu={event => {
    // macOS translates a Control-click into a context menu before click fires.
    if (event.ctrlKey && navigator.platform.startsWith("Mac")) {
      event.preventDefault();
      commands.minimize();
    }
  }} onClick={event => {
    if (event.shiftKey) commands.close();
    else if (event.ctrlKey || event.metaKey) commands.minimize();
    else commands.activate();
  }} />;
}

export function WindowMenu({ commands, name }: { commands: WindowCommands; name: string }) {
  const copy = useLocalizedCopy(sircCopy);
  return <Menu label={`${copy.windowMenu} · ${name}`} items={commands.items} icon={windowIcon(commands.key)} />;
}

// All glyphs share the same 12px drawing grid and the same button box.
const glyphs = {
  minimize: <path d="M1 8h10v2H1z" />,
  maximize: <path fillRule="evenodd" d="M1 1h10v10H1zM2 4v6h8V4z" />,
  restore: <path fillRule="evenodd" d="M3 0h9v9h-2V8h1V3H4v1H3zM0 4h9v8H0zM1 6v5h7V6z" />,
  close: <path d="M2 1 6 5 10 1 11 2 7 6 11 10 10 11 6 7 2 11 1 10 5 6 1 2z" />,
};

export function WindowControls({ commands }: { commands: WindowCommands }) {
  const copy = useLocalizedCopy(sircCopy);
  const dark = useContext(SircAppearance);
  function control(icon: keyof typeof glyphs, label: string, action: () => void) {
    return <Tooltip><Button isIconOnly variant="ghost" aria-label={label} onPress={action}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 12 12" width="12" height="12" fill="currentColor">{glyphs[icon]}</svg>
    </Button><Tooltip.Content className="sirc-tooltip" data-dark={dark}>{label}</Tooltip.Content></Tooltip>;
  }
  return <span className="sirc-window-controls">
    {control("minimize", copy.minimize, commands.minimize)}
    {commands.maximized ? control("restore", copy.restore, commands.restore) : control("maximize", copy.maximize, commands.maximize)}
    {commands.key !== "status" && control("close", copy.closeConversation, commands.close)}
  </span>;
}
