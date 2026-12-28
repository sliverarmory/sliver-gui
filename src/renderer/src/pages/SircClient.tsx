import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Toolbar } from "@heroui/react";
import { Resizable } from "@heroui-pro/react/resizable";
import type { GroupProps } from "react-resizable-panels";
import type { SliverSnapshot } from "../../../shared/contracts";
import type { ChatTarget } from "../../../shared/chat-contracts";
import { SircIcon } from "../components/sirc/SircIcon";
import { SircLogo } from "../components/sirc/SircLogo";
import { useLocalizedCopy, useMessages } from "../i18n/ApplicationLocaleProvider";
import { sircCopy } from "../i18n/sirc-copy";
import { conversationKey } from "./chat-state";
import { Menu, SircAppearance, Tool } from "./SircControls";
import { SircDesktop, useSircDesktop } from "./SircDesktop";
import { SircDialogView } from "./SircDialogView";
import { SircPane } from "./SircPane";
import { SircTree } from "./SircTree";
import { WindowButton, WindowCaption, WindowControls, WindowMenu, useWindowCommands, windowCaption, windowIcon } from "./SircWindowControls";
import { useSircAppearance } from "./sirc-appearance";
import { useSircActivity } from "./use-sirc-activity";
import { useSircClient, type SircDialog } from "./use-sirc-client";
import { useSircPreviews } from "./use-sirc-previews";
import type { TranscriptActions } from "./use-sirc-transcript";

// HeroUI forwards group props. Keep the splitter's expanded hit area out of
// restored panes so the west handles can be dragged away from the tree.
const restoredPanels = {
  orientation: "horizontal", resizeTargetMinimumSize: { fine: 4, coarse: 4 },
} satisfies Pick<GroupProps, "orientation" | "resizeTargetMinimumSize">;

export function SircClient({ snapshot }: { snapshot: SliverSnapshot }): React.JSX.Element {
  const copy = useLocalizedCopy(sircCopy);
  const { shell } = useMessages();
  const [readEnabled, setReadEnabled] = useState(true);
  const [atBottom, setAtBottom] = useState(true);
  const client = useSircClient(snapshot, readEnabled && atBottom);
  const { chat } = client;
  const container = useRef<HTMLDivElement>(null);
  const actions = useRef<TranscriptActions>(null);
  const appearance = useSircAppearance();
  const { preferences, setPreferences } = appearance;
  const serverName = snapshot.connection.configName || snapshot.connection.server || copy.status;
  const selected = client.view === "chat" ? chat.key || "status" : client.view;
  const conversations = new Map(client.windows.map(item => [conversationKey(item.target), item]));
  const keys = ["status", ...conversations.keys(), ...client.utilities];
  const desktop = useSircDesktop(keys, selected, activate, client.navigation);
  const { activeKey } = desktop;
  const commands = useWindowCommands(desktop, client, openDialog);
  const maximized = activeKey && desktop.maximized ? commands(activeKey) : undefined;
  const activeChannel = activeKey === chat.key ? client.activeChannel : undefined;
  const canFind = !!activeKey && activeKey !== "list" && activeKey !== "search";
  const caption = maximized ? windowCaption(nameOf(maximized.key), activeChannel) : "";
  useLayoutEffect(() => {
    document.title = caption ? `sIRC - [${caption}] — ${serverName}` : `sIRC — ${serverName}`;
  }, [caption, serverName]);
  const previews = useSircPreviews(client, desktop.visibleKeys);
  const activity = useSircActivity(client, atBottom, previews.events, activeKey ?? "");
  const busy = client.working || chat.busy;
  const connectionWarning = snapshot.connection.status === "reconnecting" ? shell.backendReconnecting
    : snapshot.connection.status === "degraded" ? copy.degraded : "";
  const progress = connectionWarning || (busy ? copy.sending : !chat.ready ? copy.loading : "");
  const currentPresence = client.presence[chat.self];
  const run = (command: string) => () => { void client.execute(command); };

  useLayoutEffect(() => {
    setReadEnabled(activeKey === chat.key);
    container.current?.querySelector('.sirc-switchbar [aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeKey, chat.key]);
  useLayoutEffect(() => {
    if (!activeKey || client.dialog || !chat.ready) return;
    const frame = requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (focused === document.body || focused?.matches('.sirc-child-window[data-active="false"] textarea')) {
        container.current?.querySelector<HTMLTextAreaElement>('.sirc-child-window[data-active="true"] .sirc-inputbar textarea')?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [activeKey, chat.ready, client.dialog]);

  function nameOf(key: string) {
    if (key === "list") return copy.channelList;
    if (key === "search") return copy.results;
    if (key === "status") return copy.status;
    return conversations.get(key)?.name ?? chat.channel?.name ?? chat.target?.operatorName ?? copy.status;
  }
  function focusInput() {
    requestAnimationFrame(() => container.current?.querySelector<HTMLTextAreaElement>('.sirc-child-window[data-active="true"] .sirc-inputbar textarea')?.focus());
  }
  function activate(key: string, fromPane: boolean) {
    if (key !== selected) {
      if (key === "status" || key === "list" || key === "search") client.setView(key);
      else {
        const conversation = conversations.get(key);
        if (conversation) client.choose(conversation.target);
      }
    }
    if (!fromPane) focusInput();
  }
  function choose(target: ChatTarget) {
    const key = conversationKey(target);
    if (conversations.has(key)) desktop.activate(key);
    else { client.choose(target); focusInput(); }
  }
  function switchWindow(direction: number, prefix?: "channel:" | "dm:") {
    const windows = prefix ? keys.filter(key => key.startsWith(prefix)) : keys;
    if (!windows.length) return;
    const start = windows.indexOf(selected);
    const index = start < 0 && direction < 0 ? 0 : start;
    desktop.activate(windows[(index + direction + windows.length) % windows.length]!);
  }
  function toggleTreeFocus() {
    const tree = container.current?.querySelector(".sirc-tree");
    if (!tree || tree.contains(document.activeElement)) { focusInput(); return; }
    const current = tree.querySelector<HTMLButtonElement>('button[aria-current="true"]');
    const target = current?.getClientRects().length ? current : tree.querySelector<HTMLButtonElement>(".sirc-tree-server");
    target?.focus();
  }
  function openDialog(dialog: SircDialog) { chat.setError(""); client.setDialog(dialog); }
  function toggle(name: "treebar" | "nicklist" | "timestamps" | "colors" | "dark") {
    setPreferences(previous => ({ ...previous, [name]: !previous[name] }));
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (client.dialog || event.defaultPrevented || event.isComposing || event.getModifierState("AltGraph")) return;
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (modifier && key === "tab") switchWindow(event.shiftKey ? -1 : 1);
      else if (key === "f1") openDialog("help");
      else if (modifier && key === "f" && !event.altKey) {
        if (event.shiftKey) openDialog("search");
        else if (canFind) actions.current?.openFind();
        else if (activeKey === "list") container.current?.querySelector<HTMLInputElement>(".sirc-directory input")?.focus();
        else openDialog("search");
      }
      else if (event.ctrlKey && !event.metaKey && !event.altKey && key === "t" && preferences.treebar) toggleTreeFocus();
      else if (event.ctrlKey && !event.metaKey && !event.altKey && (key === "n" || key === "q")) {
        switchWindow(event.shiftKey ? -1 : 1, key === "n" ? "channel:" : "dm:");
      }
      else if (canFind && (key === "pageup" || key === "pagedown") && !event.shiftKey && !event.altKey && !event.metaKey &&
        event.target instanceof HTMLTextAreaElement && event.target.closest(".sirc-inputbar")) {
        actions.current?.scrollPage(key === "pageup" ? -1 : 1, event.ctrlKey);
      }
      else if (modifier && key === "l") actions.current?.jumpToMarker();
      else if (modifier && key === "f4" && activeKey && activeKey !== "status") client.closeConversation();
      else if (event.altKey && !modifier && !event.shiftKey) {
        // Option produces composed characters on macOS, so prefer the physical key there.
        const code = event.code || key;
        if (code === "KeyJ" || key === "j") openDialog("favorites");
        else if (code === "KeyK" || key === "k") openDialog("colors");
        else if (code === "KeyL" || key === "l") run("/list")();
        else if (code === "KeyO" || key === "o") openDialog("options");
        else if ((code === "KeyX" || key === "x") && activeKey) {
          if (desktop.maximized) desktop.restore(activeKey);
          else desktop.maximize(activeKey);
        }
        else {
          const number = /^(?:Digit|Numpad)?([1-9])$/u.exec(code)?.[1];
          const target = number && keys[Number(number) - 1];
          if (!target) return;
          desktop.activate(target);
        }
      } else return;
      event.preventDefault();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  });

  return <SircAppearance value={preferences.dark}><div ref={container} className="sirc-client" data-dark={preferences.dark}
    data-application-context-menu-appearance={preferences.dark ? "sirc-dark" : "sirc-light"}>
    <div className="sirc-menubar" aria-label="sIRC menus">
      <span className="sirc-wordmark"><SircLogo /> sIRC</span>
      {maximized && <WindowMenu commands={maximized} name={nameOf(maximized.key)} />}
      <Menu label={copy.file} items={[
        { label: copy.connection, action: () => desktop.activate("status") }, { label: copy.refresh, action: run("/refresh"), disabled: busy },
        { label: copy.closeWindow, action: () => window.close() },
      ]} />
      <Menu label={copy.view} items={(["treebar", "nicklist", "timestamps", "colors", "dark"] as const).map(key => ({ label: copy[key], action: () => toggle(key), checked: preferences[key] }))} />
      <Menu label={copy.favorites} items={[
        { label: copy.favoritesDialog, action: () => openDialog("favorites") },
        { label: activeChannel && client.favorites.includes(activeChannel.id) ? copy.removeFavorite : copy.addFavorite, disabled: !activeChannel,
          action: () => { if (activeChannel) client.setFavorites(previous => previous.includes(activeChannel.id) ? previous.filter(id => id !== activeChannel.id) : [...previous, activeChannel.id]); } },
        ...client.favorites.flatMap(id => { const channel = chat.channels.find(item => item.id === id); return channel ? [{ label: channel.name, action: () => choose({ channelId: id }) }] : []; }),
      ]} />
      <Menu label={copy.tools} items={[
        { label: copy.channelList, action: run("/list") }, { label: copy.search, action: () => openDialog("search") },
        { label: copy.find, action: () => actions.current?.openFind(), disabled: !canFind },
        { label: copy.colorsDialog, action: () => openDialog("colors") }, { label: copy.options, action: () => openDialog("options") },
      ]} />
      <Menu label={copy.commands} items={[
        { label: copy.join, action: () => openDialog("join") }, { label: copy.query, action: () => openDialog("query") },
        { label: copy.channelProperties, action: () => openDialog("channel"), disabled: !activeChannel },
        { label: copy.away, action: () => openDialog("away") }, { label: copy.part, action: run("/part"), disabled: !activeChannel?.readState },
      ]} />
      <Menu label={copy.windows} items={[
        { label: copy.cascade, action: () => desktop.arrange("cascade") },
        { label: copy.tileHorizontal, action: () => desktop.arrange("horizontal") },
        { label: copy.tileVertical, action: () => desktop.arrange("vertical") },
        { label: copy.minimizeAll, action: desktop.minimizeAll },
        { label: copy.windowOptions, action: () => openDialog("window"), disabled: !activeKey },
        { label: copy.jumpUnread, action: () => actions.current?.jumpToMarker(), disabled: !activeKey || activity.markerAfter(selected) === undefined },
        { label: copy.next, action: () => switchWindow(1) }, { label: copy.previous, action: () => switchWindow(-1) },
        { label: copy.closeConversation, action: () => client.closeConversation(), disabled: !activeKey || activeKey === "status" },
        ...keys.map(key => ({ label: nameOf(key), checked: activeKey === key, action: () => desktop.activate(key) })),
      ]} />
      <Menu label={copy.help} items={[{ label: copy.reference, action: () => openDialog("help") }, { label: copy.about, action: () => openDialog("about") }]} />
      {maximized && <>
        <div className="sirc-app-caption">
          <WindowCaption name={nameOf(maximized.key)} channel={activeChannel} open={() => openDialog("channel")} />
        </div>
        <WindowControls commands={maximized} />
      </>}
    </div>
    <Toolbar className="sirc-toolbar" aria-label="sIRC toolbar">
      <Tool label={copy.connection} icon="connection" action={() => desktop.activate("status")} />
      <Tool label={copy.options} icon="options" action={() => openDialog("options")} />
      <span className="sirc-toolbar-separator" />
      <Tool label={copy.channelList} icon="channels" action={run("/list")} disabled={!chat.ready || busy} />
      <Tool label={copy.join} icon="join" action={() => openDialog("join")} disabled={!chat.ready} />
      <Tool label={copy.query} icon="query" action={() => openDialog("query")} disabled={!chat.ready} />
      <Tool label={copy.search} icon="search" action={() => openDialog("search")} disabled={!chat.ready} />
      <span className="sirc-toolbar-separator" />
      <Tool label={copy.away} icon="away" action={() => openDialog("away")} disabled={!chat.ready} />
      <Tool label={copy.treebar} icon="tree" action={() => toggle("treebar")} />
      <Tool label={copy.nicklist} icon="users" action={() => toggle("nicklist")} />
      <Tool label={copy.refresh} icon="refresh" action={run("/refresh")} disabled={!chat.ready || busy} />
      <Tool label={copy.reference} icon="help" action={() => openDialog("help")} />
      <span className="sirc-toolbar-label" title={progress || copy.ready}>
        {progress && `${progress} · `}
        {snapshot.connection.server} · {chat.self}{currentPresence?.awayMessage && ` (${copy.awayStatus})`}
      </span>
    </Toolbar>
    <div className="sirc-switchbar" role="tablist" aria-label={copy.tabs}>
      {keys.map(key => {
        const item = conversations.get(key);
        const level = activity.activity(key);
        const color = level && preferences[`${level}Color`];
        const label = nameOf(key);
        return <WindowButton key={key} commands={commands(key)} role="tab" aria-selected={activeKey === key}
          data-minimized={desktop.isMinimized(key)} data-activity={level} data-color={color}
          data-warning={key === "status" && !!connectionWarning} title={key === "status" && connectionWarning || label}>
          <SircIcon name={windowIcon(key)} />
          <span>{key === "status" ? serverName : label}</span>
          {item && BigInt(item.unread) > 0n && <small>({item.unread})</small>}
        </WindowButton>;
      })}
    </div>
    <div className="sirc-workspace">
      <Resizable className="sirc-panels" {...(desktop.maximized ? { orientation: "horizontal" as const } : restoredPanels)}>
        {preferences.treebar && <><Resizable.Panel id="tree" defaultSize="155px" minSize="115px" maxSize="320px" groupResizeBehavior="preserve-pixel-size">
          <SircTree client={client} serverName={serverName} activeKey={activeKey} commands={commands} />
        </Resizable.Panel><Resizable.Handle className="sirc-resize" /></>}
        <Resizable.Panel id="conversation" minSize="280px">
          <SircDesktop desktop={desktop} resizeLabel={copy.resizeWindow}>
            {({ key, active, maximized, captionProps }) => <SircPane client={client} snapshot={snapshot}
              commands={commands(key)} previews={previews} activity={activity} name={nameOf(key)} windowKey={key}
              active={active} maximized={maximized} captionProps={captionProps} preferences={appearance.settingsFor(key)}
              choose={choose} openDialog={openDialog} actions={active ? actions : null} onBottom={setAtBottom} />}
          </SircDesktop>
        </Resizable.Panel>
      </Resizable>
    </div>
    {client.dialog && <SircDialogView key={client.dialog + selected} client={client} appearance={appearance}
      windowKey={activeKey ?? ""} windowName={nameOf(selected)} />}
  </div></SircAppearance>;
}
