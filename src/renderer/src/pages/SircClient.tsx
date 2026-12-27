import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Dropdown, Input, Label, Modal, TextArea, TextField, Toolbar, Tooltip } from "@heroui/react";
import { Resizable } from "@heroui-pro/react/resizable";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faAddressBook, faArrowDown, faBars, faComments, faGear, faHashtag, faList, faMagnifyingGlass, faMoon, faPlug, faQuestion, faRotate, faServer, faStar, faUser, faUsers, faXmark } from "@fortawesome/free-solid-svg-icons";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import type { SliverSnapshot } from "../../../shared/contracts";
import type { ChatChannel, ChatEvent, ChatTarget } from "../../../shared/chat-contracts";
import { CHAT_MESSAGE_MAX_BYTES } from "../../../shared/chat-contracts";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { sircCopy } from "../i18n/sirc-copy";
import { useApplicationContextMenuScope } from "../components/ApplicationContextMenu";
import { conversationKey } from "./chat-state";
import { chatValue } from "./use-chat";
import { channelModes, rolePrefix, useSircClient, type SircDialog } from "./use-sirc-client";
import { completeNickname, eventText, sircTimeline, nickColor } from "./sirc-format";

type MenuItem = { label: string; action: () => void; disabled?: boolean; checked?: boolean };
type Preferences = { treebar: boolean; nicklist: boolean; timestamps: boolean; colors: boolean; dark: boolean; fontSize: number };
const defaults: Preferences = { treebar: true, nicklist: true, timestamps: true, colors: true, dark: false, fontSize: 13 };
// Dropdown portals need the client's appearance independently of the host shell.
const SircMenuAppearance = createContext(false);
function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem("sliver:sirc:appearance") ?? "{}");
    return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key,
      key === "fontSize" ? Number.isInteger(value[key]) && value[key] >= 11 && value[key] <= 22 ? value[key] : fallback : typeof value[key] === "boolean" ? value[key] : fallback,
    ])) as Preferences;
  } catch { return defaults; }
}
function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const dark = useContext(SircMenuAppearance);
  return <Dropdown><Button className="sirc-menu-trigger" variant="ghost">{label}</Button>
    <Dropdown.Popover className="sirc-popup" data-dark={dark}><Dropdown.Menu aria-label={label}>
      {items.map((item, index) => <Dropdown.Item key={index} id={String(index)} textValue={item.label} isDisabled={item.disabled ?? false} onAction={item.action}>
        <span className="sirc-menu-check" aria-hidden="true">{item.checked ? "✓" : ""}</span><Label>{item.label}</Label>
      </Dropdown.Item>)}
    </Dropdown.Menu></Dropdown.Popover>
  </Dropdown>;
}
function Tool({ label, icon, action, disabled = false }: { label: string; icon: IconDefinition; action: () => void; disabled?: boolean }) {
  return <Tooltip><Button className="sirc-tool" variant="ghost" isIconOnly aria-label={label} isDisabled={disabled} onPress={action}>
    <FontAwesomeIcon icon={icon} />
  </Button><Tooltip.Content>{label}</Tooltip.Content></Tooltip>;
}
function Clock({ time }: { time: number }) {
  const date = new Date(time);
  return Number.isFinite(date.getTime()) ? <time className="sirc-time" dateTime={date.toISOString()} title={date.toLocaleString()}>
    [{date.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit" })}] </time> : null;
}
function NickRow({ name, role, selected, actions, onSelect, onOpen }: { name: string; role: number; selected: boolean; actions: MenuItem[]; onSelect: () => void; onOpen: () => void }) {
  const scope = useApplicationContextMenuScope({ actions: actions.map((item, index) => ({ id: `nick-${index}`, label: item.label, isDisabled: item.disabled ?? false, onAction: item.action })) });
  return <li><button {...scope} data-selected={selected} onClick={onSelect} onContextMenu={onSelect} onDoubleClick={onOpen}
    onKeyDown={event => { if (event.key === "Enter") onOpen(); }} title={name}>
    <span className="sirc-role">{rolePrefix(role)}</span>{name}
  </button></li>;
}
function TranscriptEvent({ event, timestamps, colors }: { event: ChatEvent; timestamps: boolean; colors: boolean }) {
  return <div className={`sirc-line ${event.type !== 0 ? "sirc-system" : event.messageKind === 1 ? "sirc-notice" : event.messageKind === 2 ? "sirc-action" : ""}`} data-event-id={event.id}>
    {timestamps && <Clock time={Number(event.createdAt)} />}
    {event.type === 0 && event.messageKind === 0 ? <><span className={colors ? `sirc-nick sirc-nick-${nickColor(event.actorName)}` : "sirc-nick"}>&lt;{event.actorName}&gt; </span><span dir="auto">{event.body}</span></> : eventText(event)}
  </div>;
}

export function SircClient({ snapshot }: { snapshot: SliverSnapshot }): React.JSX.Element {
  const copy = useLocalizedCopy(sircCopy);
  const client = useSircClient(snapshot);
  const { chat } = client;
  const [preferences, setPreferences] = useState(readPreferences);
  const [filter, setFilter] = useState("");
  const [selectedNick, setSelectedNick] = useState("");
  const [historyPosition, setHistoryPosition] = useState<number>();
  const [atBottom, setAtBottom] = useState(true);
  const historyDraft = useRef("");
  const input = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const scrollIntent = useRef<"bottom" | "preserve">("bottom");
  const activeName = chat.channel?.name ?? chat.target?.operatorName ?? copy.status;
  const tooLong = new TextEncoder().encode(chat.draft).byteLength > CHAT_MESSAGE_MAX_BYTES + 256;
  const busy = client.working || chat.busy;
  const currentPresence = client.presence[chat.self];
  useEffect(() => { try { localStorage.setItem("sliver:sirc:appearance", JSON.stringify(preferences)); } catch { /* Optional preferences. */ } }, [preferences]);
  useEffect(() => { setHistoryPosition(undefined); setSelectedNick(""); scrollIntent.current = "bottom"; setAtBottom(true); }, [chat.key, client.view]);
  useLayoutEffect(() => {
    if (transcript.current && scrollIntent.current === "bottom") transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [chat.key, client.view, client.events, client.lines, client.search, preferences.fontSize]);
  useEffect(() => {
    const element = transcript.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (scrollIntent.current === "bottom") element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [client.view]);

  function toggle(name: keyof Omit<Preferences, "fontSize">) { setPreferences(previous => ({ ...previous, [name]: !previous[name] })); }
  function choose(target: ChatTarget) { client.choose(target); scrollIntent.current = "bottom"; requestAnimationFrame(() => input.current?.focus()); }
  function switchWindow(direction: number) {
    const index = client.view === "status" ? -1 : client.windows.findIndex(item => conversationKey(item.target) === chat.key);
    const next = (index + direction + client.windows.length + 1) % (client.windows.length + 1);
    if (next === client.windows.length) client.setView("status");
    else if (client.windows[next]) choose(client.windows[next]!.target);
  }
  function openDialog(dialog: SircDialog) { chat.setError(""); client.setDialog(dialog); }
  async function submit() {
    if (busy || tooLong || !chat.ready) return;
    if (await client.execute()) { scrollIntent.current = "bottom"; setHistoryPosition(undefined); }
    input.current?.focus();
  }
  function inputKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    const element = event.currentTarget;
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void submit(); }
    else if (event.key === "ArrowUp" && !event.shiftKey && (historyPosition !== undefined || element.selectionStart === 0)) {
      if (!client.commandHistory.length) return;
      event.preventDefault();
      if (historyPosition === undefined) historyDraft.current = chat.draft;
      const next = Math.max(0, (historyPosition ?? client.commandHistory.length) - 1);
      setHistoryPosition(next); chat.setDraft(client.commandHistory[next]!);
    } else if (event.key === "ArrowDown" && historyPosition !== undefined) {
      event.preventDefault();
      const next = historyPosition + 1;
      setHistoryPosition(next < client.commandHistory.length ? next : undefined);
      chat.setDraft(client.commandHistory[next] ?? historyDraft.current);
    } else if (event.key === "Tab" && chat.draft) {
      const result = completeNickname(chat.draft, element.selectionStart, [...new Set([
        ...(chat.channel?.members.map(member => member.operatorName) ?? []), ...client.queryNames,
      ])], event.shiftKey);
      if (result) {
        event.preventDefault(); chat.setDraft(result.value);
        requestAnimationFrame(() => input.current?.setSelectionRange(result.cursor, result.cursor));
      }
    }
  }
  async function older() {
    if (!transcript.current) return;
    const height = transcript.current.scrollHeight;
    const top = transcript.current.scrollTop;
    scrollIntent.current = "preserve";
    chat.setAtBottom(false);
    await chat.refreshHistory(true);
    requestAnimationFrame(() => { if (transcript.current) transcript.current.scrollTop = top + transcript.current.scrollHeight - height; });
  }
  const run = (command: string) => () => { void client.execute(command); };
  const canModerate = (chat.channel?.members.find(member => member.operatorName === chat.self)?.role ?? 0) >= 2;
  const quoted = (value: string) => JSON.stringify(value);
  function nickActions(name: string): MenuItem[] { return [
    { label: copy.query, action: () => choose({ operatorName: name }) },
    { label: copy.whois, action: run(`/whois ${quoted(name)}`) },
    { label: copy.giveVoice, action: run(`/mode +v ${quoted(name)}`), disabled: !canModerate },
    { label: copy.giveOp, action: run(`/mode +o ${quoted(name)}`), disabled: !canModerate },
    { label: copy.removeRole, action: run(`/mode -o ${quoted(name)}`), disabled: !canModerate || chat.channel?.members.find(member => member.operatorName === name)?.role === 3 },
    { label: copy.kick, action: run(`/kick ${chat.channel?.name} ${quoted(name)}`), disabled: !canModerate },
    { label: copy.ban, action: run(`/ban ${quoted(name)}`), disabled: !canModerate },
  ]; }
  const transcriptScope = useApplicationContextMenuScope({ actions: [
    { id: "clear", label: copy.clear, onAction: run("/clear") },
    { id: "search", label: copy.search, onAction: () => openDialog("search") },
  ] });
  const channelRows = chat.channels.filter(channel => (channel.name + " " + channel.topic).toLocaleLowerCase().includes(filter.toLocaleLowerCase()));

  return <SircMenuAppearance value={preferences.dark}><div className="sirc-client" data-dark={preferences.dark} data-font-size={preferences.fontSize} onKeyDown={event => {
    if (client.dialog) return;
    if ((event.ctrlKey || event.metaKey) && event.key === "Tab") { event.preventDefault(); switchWindow(event.shiftKey ? -1 : 1); }
    else if (event.key === "F1") { event.preventDefault(); openDialog("help"); }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") { event.preventDefault(); openDialog("search"); }
    else if (event.altKey && event.key.toLowerCase() === "j") { event.preventDefault(); openDialog("join"); }
    else if (event.altKey && event.key.toLowerCase() === "o") { event.preventDefault(); openDialog("options"); }
  }}>
    <div className="sirc-menubar" aria-label="sIRC menus">
      <span className="sirc-wordmark"><FontAwesomeIcon icon={faComments} /> sIRC</span>
      <Menu label={copy.file} items={[
        { label: copy.connection, action: () => client.setView("status") }, { label: copy.refresh, action: run("/refresh"), disabled: busy },
        { label: copy.closeWindow, action: () => window.close() },
      ]} />
      <Menu label={copy.view} items={(["treebar", "nicklist", "timestamps", "colors", "dark"] as const).map(key => ({ label: copy[key], action: () => toggle(key), checked: preferences[key] }))} />
      <Menu label={copy.favorites} items={[
        { label: chat.channel && client.favorites.includes(chat.channel.id) ? copy.removeFavorite : copy.addFavorite, disabled: !chat.channel,
          action: () => { if (chat.channel) client.setFavorites(previous => previous.includes(chat.channel!.id) ? previous.filter(id => id !== chat.channel!.id) : [...previous, chat.channel!.id]); } },
        ...client.favorites.flatMap(id => { const channel = chat.channels.find(item => item.id === id); return channel ? [{ label: channel.name, action: () => choose({ channelId: id }) }] : []; }),
      ]} />
      <Menu label={copy.tools} items={[
        { label: copy.channelList, action: run("/list") }, { label: copy.search, action: () => openDialog("search") }, { label: copy.options, action: () => openDialog("options") },
      ]} />
      <Menu label={copy.commands} items={[
        { label: copy.join, action: () => openDialog("join") }, { label: copy.query, action: () => openDialog("query") },
        { label: copy.channelProperties, action: () => openDialog("channel"), disabled: !chat.channel },
        { label: copy.away, action: () => openDialog("away") }, { label: copy.part, action: run("/part"), disabled: !chat.channel?.readState },
      ]} />
      <Menu label={copy.windows} items={[
        { label: copy.status, action: () => client.setView("status") },
        ...client.windows.map(item => ({ label: item.name, action: () => choose(item.target), checked: client.view === "chat" && conversationKey(item.target) === chat.key })),
        { label: copy.next, action: () => switchWindow(1) }, { label: copy.closeConversation, action: client.closeConversation },
      ]} />
      <Menu label={copy.help} items={[{ label: copy.reference, action: () => openDialog("help") }, { label: copy.about, action: () => openDialog("about") }]} />
    </div>
    <Toolbar className="sirc-toolbar" aria-label="sIRC toolbar">
      <Tool label={copy.connection} icon={faPlug} action={() => client.setView("status")} />
      <Tool label={copy.options} icon={faGear} action={() => openDialog("options")} />
      <span className="sirc-toolbar-separator" />
      <Tool label={copy.channelList} icon={faList} action={run("/list")} disabled={!chat.ready || busy} />
      <Tool label={copy.join} icon={faHashtag} action={() => openDialog("join")} disabled={!chat.ready} />
      <Tool label={copy.query} icon={faAddressBook} action={() => openDialog("query")} disabled={!chat.ready} />
      <Tool label={copy.search} icon={faMagnifyingGlass} action={() => openDialog("search")} disabled={!chat.ready} />
      <span className="sirc-toolbar-separator" />
      <Tool label={copy.away} icon={faMoon} action={() => openDialog("away")} disabled={!chat.ready} />
      <Tool label={copy.treebar} icon={faBars} action={() => toggle("treebar")} />
      <Tool label={copy.nicklist} icon={faUsers} action={() => toggle("nicklist")} />
      <Tool label={copy.refresh} icon={faRotate} action={run("/refresh")} disabled={!chat.ready || busy} />
      <Tool label={copy.reference} icon={faQuestion} action={() => openDialog("help")} />
      <span className="sirc-toolbar-label">{snapshot.connection.server} · {chat.self}</span>
    </Toolbar>
    <div className="sirc-switchbar" role="tablist" aria-label={copy.tabs}>
      <button role="tab" aria-selected={client.view === "status"} onClick={() => client.setView("status")}><FontAwesomeIcon icon={faServer} /> {copy.status}</button>
      {client.windows.map(item => <button key={conversationKey(item.target)} role="tab" aria-selected={client.view === "chat" && chat.key === conversationKey(item.target)}
        data-unread={BigInt(item.unread) > 0n} onClick={() => choose(item.target)}><FontAwesomeIcon icon={item.target.channelId ? faHashtag : faUser} /> {item.name}{BigInt(item.unread) > 0n ? ` (${item.unread})` : ""}</button>)}
      {client.view === "list" && <button role="tab" aria-selected="true">{copy.channelList}</button>}
      {client.view === "search" && <button role="tab" aria-selected="true">{copy.results}</button>}
    </div>
    <div className="sirc-workspace">
      <Resizable orientation="horizontal" className="sirc-panels">
        {preferences.treebar && <><Resizable.Panel id="tree" defaultSize="190px" minSize="130px" maxSize="320px" groupResizeBehavior="preserve-pixel-size">
          <nav className="sirc-tree" aria-label={copy.tree}>
            <button className="sirc-tree-server" onClick={() => client.setView("status")}><FontAwesomeIcon icon={faServer} /><strong>{snapshot.connection.configName || "Sliver"}</strong></button>
            <p>{copy.channels} ({client.windows.filter(item => item.target.channelId).length})</p>
            {chat.channels.filter(channel => client.windows.some(item => item.target.channelId === channel.id)).map(channel => <button key={channel.id} data-active={client.view === "chat" && chat.target?.channelId === channel.id}
              data-unread={BigInt(channel.readState?.unreadCount ?? "0") > 0n} onClick={() => choose({ channelId: channel.id })}>
              <FontAwesomeIcon icon={client.favorites.includes(channel.id) ? faStar : faHashtag} /><span>{channel.name}</span>
              {BigInt(channel.readState?.unreadCount ?? "0") > 0n && <small>{channel.readState!.unreadCount}</small>}
            </button>)}
            <p>{copy.queries} ({client.windows.filter(item => item.target.operatorName).length})</p>
            {client.windows.filter(item => item.target.operatorName).map(item => <button key={item.name} data-active={client.view === "chat" && chat.target?.operatorName === item.name} onClick={() => choose(item.target)}><FontAwesomeIcon icon={faUser} /><span>{item.name}</span></button>)}
            <button className="sirc-tree-list" onClick={run("/list")}><FontAwesomeIcon icon={faList} />{copy.channelList}</button>
          </nav>
        </Resizable.Panel><Resizable.Handle className="sirc-resize" /></>}
        <Resizable.Panel id="conversation" minSize="280px">
          <section className="sirc-conversation">
            <header className="sirc-channel-title"><FontAwesomeIcon icon={client.view === "chat" ? chat.channel ? faHashtag : faUser : faServer} />
              <strong>{client.view === "chat" ? activeName : client.view === "list" ? copy.channelList : client.view === "search" ? copy.results : copy.status}</strong>
              {client.view === "chat" && chat.channel && <span>{channelModes(chat.channel)} · {chat.channel.members.length} {copy.users}</span>}
              <Tool label={copy.closeConversation} icon={faXmark} action={client.closeConversation} />
            </header>
            {chat.error && <div className="sirc-error" role="alert"><span>{chat.error}</span><Button className="sirc-small" variant="ghost" onPress={() => chat.setError("")}>{copy.clearError}</Button></div>}
            {client.view === "chat" && chat.channel && <button className="sirc-topic" onClick={() => openDialog("channel")} title={copy.channelProperties}>{copy.topic}: {chat.channel.topic || "—"}</button>}
            {client.view === "list" ? <div className="sirc-directory">
              <Input aria-label={copy.filter} placeholder={copy.filter} value={filter} onChange={event => setFilter(event.target.value)} />
              <div className="sirc-table-scroll"><table><thead><tr><th>{copy.channelName}</th><th>{copy.members}</th><th>{copy.topic}</th><th /></tr></thead>
                <tbody>{channelRows.map(channel => <tr key={channel.id}><td><strong>{channel.name}</strong>{channel.private && " (+p)"}</td><td>{channel.members.length}</td><td>{channel.topic}</td><td>
                  <Button className="sirc-small" isDisabled={busy} onPress={() => void client.perform(async () => { await client.join(channel.name); })}>{channel.readState ? copy.open : copy.join}</Button>
                </td></tr>)}</tbody></table>{!channelRows.length && <p>{copy.noResults}</p>}</div>
            </div> : client.view === "search" ? <div className="sirc-search-results">
              <p className="sirc-search-caption">{client.search?.query} · {client.search?.result.events.length ?? 0} {copy.results.toLocaleLowerCase()}</p>
              {client.search?.result.events.map(event => <article key={event.id}><button className="sirc-result-target" onClick={() => choose(event.channelId ? { channelId: event.channelId } : { operatorName: event.actorName === chat.self ? event.targetName : event.actorName })}>
                {chat.channels.find(channel => channel.id === event.channelId)?.name ?? (event.actorName === chat.self ? event.targetName : event.actorName)}
              </button><TranscriptEvent event={event} timestamps colors={preferences.colors} /></article>)}
              {!client.search?.result.events.length && <p>{copy.noResults}</p>}
              {client.search?.result.hasMore && <Button className="sirc-small" isPending={busy} onPress={() => void client.perform(() => client.searchMessages(client.search!.query, false, true))}>{copy.more}</Button>}
            </div> : <Resizable orientation="horizontal" className="sirc-transcript-panels">
              <Resizable.Panel id="messages" minSize="180px">
                <div className="sirc-log-wrap"><div ref={transcript} className="sirc-log" role="log" aria-label={copy.transcript} aria-live="polite" aria-relevant="additions" tabIndex={0}
                  {...transcriptScope} onScroll={event => {
                    const element = event.currentTarget;
                    const bottom = element.scrollHeight - element.scrollTop - element.clientHeight < 8;
                    scrollIntent.current = bottom ? "bottom" : "preserve";
                    setAtBottom(bottom); chat.setAtBottom(bottom);
                  }}>
                  {client.view === "status" ? <>
                    <p className="sirc-status-heading">sIRC · {copy.title}</p>
                    <p>{copy.server}: {snapshot.connection.server}</p><p>{copy.identity}: {chat.self}</p>
                    <p>{copy.eventStream}: {snapshot.eventStream.status}</p>
                    {chat.notice && <p className="sirc-notice">{chat.notice}</p>}
                    <p className="sirc-system">{copy.emptyStatus}</p>
                    {client.statusLines.map(line => <div key={line.id} className={line.error ? "sirc-error-line" : "sirc-system"}>{preferences.timestamps && <Clock time={line.time} />}{line.text}</div>)}
                  </> : <>
                    {chat.history.hasMore && !client.locallyCleared && <Button className="sirc-small sirc-older" isPending={chat.loading} onPress={() => void older()}>{copy.older}</Button>}
                    {!chat.joined && <div className="sirc-join-prompt"><Button className="sirc-small" isPending={busy} onPress={() => void client.perform(async () => { await client.join(activeName); })}>{copy.join}</Button></div>}
                    {sircTimeline(client.events, client.lines).map(item => item.kind === "event" ? <TranscriptEvent key={item.key} event={item.event} timestamps={preferences.timestamps} colors={preferences.colors} /> :
                      <div key={item.key} className={item.line.error ? "sirc-error-line" : "sirc-system"}>{preferences.timestamps && <Clock time={item.line.time} />}{item.line.text}</div>)}
                    {!client.events.length && !client.lines.length && chat.joined && <p className="sirc-system">{chat.loading ? copy.loading : copy.noMessages}</p>}
                  </>}
                </div>{!atBottom && <Button className="sirc-small sirc-latest" onPress={() => { scrollIntent.current = "bottom"; transcript.current?.scrollTo({ top: transcript.current.scrollHeight }); chat.setAtBottom(true); setAtBottom(true); }}><FontAwesomeIcon icon={faArrowDown} />{copy.latest}</Button>}</div>
              </Resizable.Panel>
              {preferences.nicklist && client.view === "chat" && chat.channel && <><Resizable.Handle className="sirc-resize" />
                <Resizable.Panel id="members" defaultSize="160px" minSize="110px" maxSize="280px" groupResizeBehavior="preserve-pixel-size">
                  <aside className="sirc-nicklist" aria-label={copy.nicklist}><header>{chat.channel.members.length} {copy.users}</header>
                    <ul>{[...chat.channel.members].sort((a, b) => b.role - a.role || a.operatorName.localeCompare(b.operatorName)).map(member => <NickRow key={member.operatorName}
                      name={member.operatorName} role={member.role} selected={selectedNick === member.operatorName} actions={nickActions(member.operatorName)}
                      onSelect={() => setSelectedNick(member.operatorName)} onOpen={() => choose({ operatorName: member.operatorName })} />)}</ul>
                    {selectedNick && <Menu label={copy.memberActions + " " + selectedNick} items={nickActions(selectedNick)} />}
                  </aside>
                </Resizable.Panel></>}
            </Resizable>}
            <div className="sirc-inputbar"><span className="sirc-self" title={chat.self}>{chat.self}{currentPresence?.awayMessage ? " (away)" : ""}</span>
              <TextArea ref={input} aria-label={copy.input} rows={1} value={chat.draft} disabled={!chat.ready}
                onChange={event => { chat.setDraft(event.target.value); setHistoryPosition(undefined); }} onKeyDown={inputKey} spellCheck={false} />
              <Button className="sirc-send" isPending={busy} isDisabled={!chat.ready || !chat.draft.trim() || tooLong} onPress={() => void submit()}>{copy.send}</Button>
            </div>
          </section>
        </Resizable.Panel>
      </Resizable>
    </div>
    <footer className="sirc-statusbar"><span className="sirc-connection-led" data-connected={snapshot.connection.status === "connected"} />
      <span>{busy ? copy.sending : chat.ready ? copy.ready : copy.loading}</span><span className="sirc-status-hint">{copy.commandHint}</span><span>{new TextEncoder().encode(chat.draft).byteLength} B</span>
    </footer>
    {client.dialog && <SircDialogView key={client.dialog + (chat.channel?.id ?? "")} client={client} preferences={preferences} setPreferences={setPreferences} />}
  </div></SircMenuAppearance>;
}

function SircDialogView({ client, preferences, setPreferences }: { client: ReturnType<typeof useSircClient>; preferences: Preferences; setPreferences: (value: Preferences) => void }) {
  const copy = useLocalizedCopy(sircCopy);
  const { chat, dialog } = client;
  const [value, setValue] = useState(dialog === "join" ? "#" : dialog === "away" ? client.presence[chat.self]?.awayMessage ?? "" : "");
  const [globalSearch, setGlobalSearch] = useState(false);
  const [privateNew, setPrivateNew] = useState(false);
  const [channel, setChannel] = useState<ChatChannel | undefined>(chat.channel ? { ...chat.channel } : undefined);
  const canEdit = (chat.channel?.members.find(member => member.operatorName === chat.self)?.role ?? 0) >= 2;
  const [actionName, setActionName] = useState("");
  const title = dialog === "join" ? copy.join : dialog === "query" ? copy.query : dialog === "search" ? copy.search : dialog === "channel" ? copy.channelProperties : dialog === "away" ? copy.away : dialog === "help" ? copy.reference : dialog === "about" ? copy.about : copy.options;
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
  let content: ReactNode;
  if (dialog === "options") content = <>
    <fieldset><legend>{copy.appearance}</legend>{(["treebar", "nicklist", "timestamps", "colors", "dark"] as const).map(key => <div key={key}>{check(copy[key], preferences[key], value => setPreferences({ ...preferences, [key]: value }))}</div>)}
      <label className="sirc-range">{copy.fontSize}<input aria-label={copy.fontSize} type="range" min="11" max="22" value={preferences.fontSize} onChange={event => setPreferences({ ...preferences, fontSize: Number(event.target.value) })} /><output>{preferences.fontSize}px</output></label>
    </fieldset><p className="sirc-dialog-note">{copy.commandHint}</p>
  </>;
  else if (dialog === "help") content = <><p>{copy.helpIntro}</p><ul className="sirc-help-commands">{client.help.map(line => <li key={line}><code>{line}</code></li>)}</ul><p>{copy.limitations}</p></>;
  else if (dialog === "about") content = <><h2 className="sirc-about-title"><FontAwesomeIcon icon={faComments} /> sIRC · {copy.title}</h2><p>{copy.aboutText}</p><p>{copy.limitations}</p></>;
  else if (dialog === "channel" && channel) content = <>
    <p><strong>{channel.name}</strong> · {channelModes(channel)}</p>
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
    {dialog === "search" && check(copy.globalSearch, globalSearch, setGlobalSearch)}
    {dialog === "away" && <p>{copy.awayHint}</p>}
  </>;
  const informational = dialog === "options" || dialog === "help" || dialog === "about";
  return <Modal isOpen onOpenChange={open => { if (!open && !client.working) client.setDialog(undefined); }}>
    <Modal.Backdrop><Modal.Container size={dialog === "help" ? "lg" : "md"}><Modal.Dialog className="sirc-dialog">
      <Modal.Header><Modal.Heading>{title}</Modal.Heading></Modal.Header>
      <Modal.Body>{chat.error && <p role="alert" className="sirc-error-line">{chat.error}</p>}{content}</Modal.Body>
      <Modal.Footer><Button className="sirc-small" isDisabled={client.working} onPress={() => client.setDialog(undefined)}>{informational ? copy.done : copy.cancel}</Button>
        {!informational && <Button className="sirc-small" isPending={client.working} isDisabled={dialog !== "away" && dialog !== "channel" && (!value.trim() || value === "#")} onPress={() => void submit()}>{dialog === "join" ? copy.join : dialog === "query" ? copy.open : dialog === "search" ? copy.search : copy.save}</Button>}
      </Modal.Footer>
    </Modal.Dialog></Modal.Container></Modal.Backdrop>
  </Modal>;
}
