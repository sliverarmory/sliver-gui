import { useState, type ReactNode } from "react";
import { Button, Input, Label, TextField } from "@heroui/react";
import { SircLogo } from "../components/sirc/SircLogo";
import type { ChatChannel } from "../../../shared/chat-contracts";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { sircCopy } from "../i18n/sirc-copy";
import { chatValue } from "./use-chat";
import type { useSircClient } from "./use-sirc-client";
import { visibleModes } from "./SircControls";
import { SircModal } from "./SircModal";
import { activityColors, fontFaces, heights, type useSircAppearance, type WindowSettings } from "./sirc-appearance";

export function SircDialogView({ client, appearance, windowKey, windowName }: {
  client: ReturnType<typeof useSircClient>;
  appearance: ReturnType<typeof useSircAppearance>;
  windowKey: string;
  windowName: string;
}) {
  const { preferences, setPreferences } = appearance;
  const copy = useLocalizedCopy(sircCopy);
  const { chat, dialog } = client;
  const [value, setValue] = useState(dialog === "join" ? "#" : dialog === "away" ? client.presence[chat.self]?.awayMessage ?? "" : "");
  const inConversation = client.view === "chat" && windowKey === chat.key && !!chat.target;
  const [globalSearch, setGlobalSearch] = useState(!inConversation);
  const [privateNew, setPrivateNew] = useState(false);
  const current = inConversation ? client.activeChannel : undefined;
  const [channel, setChannel] = useState<ChatChannel | undefined>(current);
  const modes = visibleModes(channel);
  const canEdit = (current?.members.find(member => member.operatorName === chat.self)?.role ?? 0) >= 2;
  const [actionName, setActionName] = useState("");
  const titles = {
    join: copy.join, query: copy.query, search: copy.search, channel: copy.channelProperties, away: copy.away,
    help: copy.reference, about: copy.about, options: copy.options, colors: copy.colorsDialog,
    window: copy.windowOptions, favorites: copy.favorites,
  };
  const title = titles[dialog!];
  async function submit() {
    const ok = await client.perform(async () => {
      if (dialog === "join") await client.join(value, false, privateNew);
      if (dialog === "query") client.choose({ operatorName: value });
      if (dialog === "search") await client.searchMessages(value, globalSearch);
      if (dialog === "channel" && channel) {
        chatValue(await window.sliver.chatUpdateChannel({ ...chat.connection, channelId: channel.id, changes: {
          topic: channel.topic, ...(canEdit ? { private: channel.private, inviteOnly: channel.inviteOnly, moderated: channel.moderated, topicRestricted: channel.topicRestricted, memberLimit: channel.memberLimit } : {}),
        } }));
        await chat.refreshCatalog();
      }
      if (dialog === "away") chatValue(await window.sliver.chatSetAway({ ...chat.connection, message: value }));
    });
    if (ok) client.setDialog(undefined);
  }
  function check(label: string, checked: boolean, onChange: (value: boolean) => void, disabled = false) {
    return <label className="sirc-checkbox"><input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />{label}</label>;
  }
  const perWindow = dialog === "window";
  const settings = perWindow ? appearance.settingsFor(windowKey) : preferences;
  function update(changes: Partial<WindowSettings>) {
    if (perWindow) appearance.changeWindow(windowKey, changes);
    else setPreferences({ ...preferences, ...changes });
  }
  const favorite = current && client.favorites.includes(current.id);
  let content: ReactNode;
  if (dialog === "options" || perWindow) content = <>
    <fieldset><legend>{perWindow ? windowName : copy.appearance}</legend>
      {!perWindow && (["treebar", "nicklist", "colors", "dark", "copyOnSelect"] as const).map(key =>
        <div key={key}>{check(copy[key], preferences[key], value => setPreferences({ ...preferences, [key]: value }))}</div>)}
      {check(copy.timestamps, settings.timestamps, timestamps => update({ timestamps }))}
      <label className="sirc-range">{copy.font}
        <select value={settings.font} onChange={event => update({ font: event.target.value as WindowSettings["font"] })}>
          {fontFaces.map(font => <option key={font}>{font}</option>)}
        </select>
      </label>
      <label className="sirc-range">{copy.fontSize}<input aria-label={copy.fontSize} type="range" min="11" max="22" value={settings.fontSize} onChange={event => update({ fontSize: Number(event.target.value) })} /><output>{settings.fontSize}px</output></label>
      <label className="sirc-range">{copy.spacing}<input aria-label={copy.spacing} type="range" min="0" max="6" value={settings.spacing} onChange={event => update({ spacing: Number(event.target.value) })} /><output>{settings.spacing}px</output></label>
      <label className="sirc-range">{copy.inputHeight}
        <select value={settings.inputHeight} onChange={event => update({ inputHeight: event.target.value as WindowSettings["inputHeight"] })}>
          {heights.map(height => <option key={height} value={height}>{copy[height]}</option>)}
        </select>
      </label>
    </fieldset>
    {perWindow ? <Button className="sirc-small" onPress={() => appearance.changeWindow(windowKey)}>{copy.resetWindow}</Button>
      : <p className="sirc-dialog-note">{copy.commandHint}</p>}
  </>;
  else if (dialog === "colors") content = <fieldset><legend>{copy.appearance}</legend>
    {check(copy.dark, preferences.dark, dark => setPreferences({ ...preferences, dark }))}
    {check(copy.colors, preferences.colors, colors => setPreferences({ ...preferences, colors }))}
    {(["eventColor", "messageColor", "mentionColor"] as const).map(key => <label className="sirc-range" key={key}>{copy[key]}
      <select data-color={preferences[key]} value={preferences[key]} onChange={event => setPreferences({ ...preferences, [key]: event.target.value })}>
        {activityColors.map(color => <option value={color} key={color}>{copy[color]}</option>)}
      </select>
    </label>)}
  </fieldset>;
  else if (dialog === "favorites") content = <>
    <div className="sirc-favorites">
      {!client.favorites.length && <p>{copy.noFavorites}</p>}
      {chat.channels.filter(item => client.favorites.includes(item.id)).map(item =>
        <button key={item.id} onClick={() => { client.choose({ channelId: item.id }); client.setDialog(undefined); }}>{item.name}</button>)}
    </div>
    {current && <Button className="sirc-small" onPress={() => client.setFavorites(previous => favorite
      ? previous.filter(id => id !== current.id) : [...previous, current.id])}>{favorite ? copy.removeFavorite : copy.addFavorite}</Button>}
  </>;
  else if (dialog === "help") content = <><p>{copy.helpIntro}</p><ul className="sirc-help-commands">{client.help.map(line => <li key={line}><code>{line}</code></li>)}</ul><p>{copy.limitations}</p></>;
  else if (dialog === "about") content = <><h2 className="sirc-about-title"><SircLogo /> sIRC · {copy.title}</h2><p>{copy.aboutText}</p><p>{copy.limitations}</p></>;
  else if (dialog === "channel" && channel) content = <>
    <p><strong>{channel.name}</strong>{modes && ` · ${modes}`}</p>
    <TextField value={channel.topic} onChange={topic => setChannel({ ...channel, topic })} isDisabled={channel.topicRestricted && !canEdit}><Label>{copy.topic}</Label><Input maxLength={512} /></TextField>
    <fieldset disabled={!canEdit}>{(["private", "inviteOnly", "moderated", "topicRestricted"] as const).map(key => <div key={key}>{check(copy[key], channel[key], value => setChannel({ ...channel, [key]: value }))}</div>)}
      <label className="sirc-number">{copy.memberLimit}<input aria-label={copy.memberLimit} type="number" min="0" max="1000" value={channel.memberLimit} onChange={event => setChannel({ ...channel, memberLimit: Number(event.target.value) })} /></label>
    </fieldset>
    {canEdit && <div className="sirc-member-management"><TextField value={actionName} onChange={setActionName}><Label>{copy.operator}</Label><Input /></TextField>
      <div><Button className="sirc-small" isDisabled={!actionName.trim() || client.working} onPress={() => void client.execute(`/invite ${JSON.stringify(actionName)} ${channel.name}`)}>{copy.invite}</Button>
        <Button className="sirc-small" isDisabled={!actionName.trim() || client.working} onPress={() => void client.execute(`/unban ${channel.name} ${JSON.stringify(actionName)}`)}>{copy.unban}</Button>
        <Button className="sirc-small" onPress={() => { client.setDialog(undefined); void client.execute(`/bans ${channel.name}`); }}>{copy.bans}</Button></div>
    </div>}
  </>;
  else content = <>
    <TextField autoFocus value={value} onChange={setValue}><Label>{dialog === "join" ? copy.channelName : dialog === "query" ? copy.operator : dialog === "search" ? copy.value : copy.awayMessage}</Label><Input onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); if (value.trim() || dialog === "away") void submit(); } }} /></TextField>
    {dialog === "join" && check(copy.privateNew, privateNew, setPrivateNew)}
    {dialog === "search" && check(copy.globalSearch, globalSearch, setGlobalSearch, !inConversation)}
    {dialog === "away" && <p>{copy.awayHint}</p>}
  </>;
  const informational = perWindow || dialog === "options" || dialog === "help" || dialog === "about" || dialog === "favorites" || dialog === "colors";
  return <SircModal title={title} dark={preferences.dark} isBusy={client.working} wide={dialog === "help"}
    onClose={() => client.setDialog(undefined)} footer={<>
      <Button className="sirc-small" variant="secondary" isDisabled={client.working} onPress={() => client.setDialog(undefined)}>{informational ? copy.done : copy.cancel}</Button>
      {!informational && <Button className="sirc-small" data-default-action="true" isPending={client.working} isDisabled={dialog !== "away" && dialog !== "channel" && (!value.trim() || value === "#")} onPress={() => void submit()}>{dialog === "join" ? copy.join : dialog === "query" ? copy.open : dialog === "search" ? copy.search : copy.save}</Button>}
    </>}>
    {chat.error && <p role="alert" className="sirc-error-line">{chat.error}</p>}{content}
  </SircModal>;
}
