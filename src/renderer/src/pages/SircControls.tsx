import { createContext, useContext } from "react";
import { Button, Dropdown, Label, Tooltip } from "@heroui/react";
import { SircIcon, type SircIconName } from "../components/sirc/SircIcon";
import type { ChatChannel } from "../../../shared/chat-contracts";
import { channelModes } from "./use-sirc-client";

export type MenuItem = { label: string; action: () => void; disabled?: boolean; checked?: boolean };
// Portaled menus and tooltips need the client's appearance independently of the host shell.
export const SircAppearance = createContext(false);
export function visibleModes(channel?: ChatChannel): string {
  const modes = channel ? channelModes(channel) : "";
  return modes === "+" ? "" : modes;
}
export function Menu({ label, items, icon }: { label: string; items: MenuItem[]; icon?: SircIconName }) {
  const dark = useContext(SircAppearance);
  return <Dropdown><Button className={icon ? "sirc-menu-trigger sirc-system-menu" : "sirc-menu-trigger"}
    variant="ghost" isIconOnly={!!icon} aria-label={label}>
    {icon ? <SircIcon name={icon} /> : label}
  </Button>
    <Dropdown.Popover className="sirc-popup" data-dark={dark}><Dropdown.Menu aria-label={label}>
      {items.map((item, index) => <Dropdown.Item key={index} id={String(index)} textValue={item.label} isDisabled={item.disabled ?? false} onAction={item.action}>
        <span className="sirc-menu-check" aria-hidden="true">{item.checked ? "✓" : ""}</span><Label>{item.label}</Label>
      </Dropdown.Item>)}
    </Dropdown.Menu></Dropdown.Popover>
  </Dropdown>;
}
export function Tool({ label, icon, action, disabled = false }: { label: string; icon: SircIconName; action: () => void; disabled?: boolean }) {
  const dark = useContext(SircAppearance);
  return <Tooltip><Button className="sirc-tool" variant="ghost" isIconOnly aria-label={label} isDisabled={disabled} onPress={action}>
    <SircIcon name={icon} />
  </Button><Tooltip.Content className="sirc-tooltip" data-dark={dark}>{label}</Tooltip.Content></Tooltip>;
}
