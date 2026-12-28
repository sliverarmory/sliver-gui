import { Fragment, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type Ref } from "react";
import { Button, Input } from "@heroui/react";
import { Resizable } from "@heroui-pro/react/resizable";
import type { SliverSnapshot } from "../../../shared/contracts";
import type { ChatEvent, ChatTarget } from "../../../shared/chat-contracts";
import { SircIcon } from "../components/sirc/SircIcon";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { sircCopy } from "../i18n/sirc-copy";
import { useApplicationContextMenuScope } from "../components/ApplicationContextMenu";
import { rolePrefix, type useSircClient, type SircDialog } from "./use-sirc-client";
import { eventText, sircTimeline, nickColor } from "./sirc-format";
import { Menu, Tool, visibleModes, type MenuItem } from "./SircControls";
import type { useSircDesktop } from "./SircDesktop";
import { SircEditLine } from "./SircEditLine";
import type { Preferences } from "./sirc-appearance";
import type { useSircActivity } from "./use-sirc-activity";
import type { useSircPreviews } from "./use-sirc-previews";
import { useSircSelection, useSircTranscript, type TranscriptActions } from "./use-sirc-transcript";

function Clock({ time }: { time: number }) {
  const date = new Date(time);
  return Number.isFinite(date.getTime()) ? <time className="sirc-time" dateTime={date.toISOString()} title={date.toLocaleString()}>
    [{date.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit" })}] </time> : null;
}
function NickRow({ name, role, colors, selected, actions, onSelect, onOpen }: { name: string; role: number; colors: boolean; selected: boolean; actions: MenuItem[]; onSelect: () => void; onOpen: () => void }) {
  const scope = useApplicationContextMenuScope({ actions: actions.map((item, index) => ({ id: `nick-${index}`, label: item.label, isDisabled: item.disabled ?? false, onAction: item.action })) });
  return <li><button {...scope} className={colors ? `sirc-nick-${nickColor(name)}` : undefined}
    data-selected={selected} onClick={onSelect} onContextMenu={onSelect} onDoubleClick={onOpen}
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

type PaneProps = {
  client: ReturnType<typeof useSircClient>;
  snapshot: SliverSnapshot;
  desktop: ReturnType<typeof useSircDesktop>;
  previews: ReturnType<typeof useSircPreviews>;
  activity: ReturnType<typeof useSircActivity>;
  name: string;
  windowKey: string;
  active: boolean;
  maximized: boolean;
  captionProps: HTMLAttributes<HTMLElement>;
  preferences: Preferences;
  choose: (target: ChatTarget) => void;
  openDialog: (dialog: SircDialog) => void;
  actions: Ref<TranscriptActions>;
  onBottom: (value: boolean) => void;
};

export function SircPane({ client, snapshot, desktop, previews, activity, name, windowKey, active,
  maximized, captionProps, preferences, choose, openDialog, actions, onBottom }: PaneProps) {
  const copy = useLocalizedCopy(sircCopy);
  const { chat } = client;
  const [filter, setFilter] = useState("");
  const [selectedNick, setSelectedNick] = useState("");
  const panelId = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const view = windowKey === "status" || windowKey === "list" || windowKey === "search" ? windowKey : "chat";
  const channel = windowKey.startsWith("channel:") ? chat.channels.find(item => item.id === windowKey.slice(8)) : undefined;
  const modes = visibleModes(channel);
  const current = windowKey === chat.key;
  const page = previews.pages.get(windowKey);
  const cursor = client.clearThrough[windowKey] ?? "0";
  // Preserve the DOM selection while active history replaces a pane's preview.
  const previous = useRef<ChatEvent[]>([]);
  const loaded = current ? chat.history.events : page?.events;
  const available = channel && !channel.readState ? [] : loaded?.length ? loaded : previous.current;
  useLayoutEffect(() => { previous.current = available; }, [available]);
  const events = available.filter(event => BigInt(event.id) > BigInt(cursor));
  const lines = client.linesFor(windowKey);
  const marker = activity.markerId(windowKey, events);
  const { transcript, atBottom, bottom, older, latest } = useSircTranscript(client, active, events, activity.markerAfter(windowKey), actions, onBottom);
  const onMouseDown = useSircSelection(preferences.copyOnSelect, () => chat.setError(copy.copyFailed));
  const busy = client.working || chat.busy;
  const loading = current ? chat.loading : !page && (channel ? channel.lastEventId !== "0" : chat.dms.some(dm => dm.operatorName === name));
  const run = (command: string) => () => { void client.execute(command); };
  const canModerate = (channel?.members.find(member => member.operatorName === chat.self)?.role ?? 0) >= 2;
  const quoted = (value: string) => JSON.stringify(value);
  function nickActions(name: string): MenuItem[] { return [
    { label: copy.query, action: () => choose({ operatorName: name }) },
    { label: copy.whois, action: run(`/whois ${quoted(name)}`) },
    { label: copy.giveVoice, action: run(`/mode +v ${quoted(name)}`), disabled: !canModerate },
    { label: copy.giveOp, action: run(`/mode +o ${quoted(name)}`), disabled: !canModerate },
    { label: copy.removeRole, action: run(`/mode -o ${quoted(name)}`), disabled: !canModerate || channel?.members.find(member => member.operatorName === name)?.role === 3 },
    { label: copy.kick, action: run(`/kick ${channel?.name} ${quoted(name)}`), disabled: !canModerate },
    { label: copy.ban, action: run(`/ban ${quoted(name)}`), disabled: !canModerate },
  ]; }
  const transcriptScope = useApplicationContextMenuScope({ actions: [
    { id: "clear", label: copy.clear, onAction: run("/clear") },
    { id: "search", label: copy.search, onAction: () => openDialog("search") },
  ] });
  const channelRows = view !== "list" ? [] : chat.channels.filter(channel => (channel.name + " " + channel.topic).toLocaleLowerCase().includes(filter.toLocaleLowerCase()));

  return <section className="sirc-conversation" aria-label={name} data-font-size={preferences.fontSize}
    data-font={preferences.font} data-spacing={preferences.spacing}>
    <header className="sirc-channel-title" {...captionProps}>
      <SircIcon name={view === "chat" ? channel ? "channel" : "user" : "server"} />
      {channel ? <button className="sirc-caption" onClick={() => openDialog("channel")} title={copy.channelProperties} aria-haspopup="dialog">
        <strong>{channel.name}</strong>
        {modes && <span>[{modes}]</span>}
        <span aria-label={`${channel.members.length} ${copy.users}`}>[{channel.members.length}]</span>
        {channel.topic && <span className="sirc-caption-topic">{channel.topic}</span>}
      </button> : <strong>{name}</strong>}
      <span className="sirc-window-controls">
        <button aria-label={copy.minimize} title={copy.minimize} onClick={() => desktop.minimize(windowKey)}><span className="sirc-minimize" /></button>
        <button aria-label={maximized ? copy.restore : copy.maximize} title={maximized ? copy.restore : copy.maximize}
          onClick={() => maximized ? desktop.restore(windowKey) : desktop.maximize(windowKey)}>
          <span className={maximized ? "sirc-restore" : "sirc-maximize"} />
        </button>
        {view !== "status" && <Tool label={copy.closeConversation} icon="close" action={client.closeConversation} />}
      </span>
    </header>
    {active && chat.error && <div className="sirc-error" role="alert"><span>{chat.error}</span><Button className="sirc-small" variant="ghost" onPress={() => chat.setError("")}>{copy.clearError}</Button></div>}
    {view === "list" ? <div className="sirc-directory">
      <Input aria-label={copy.filter} placeholder={copy.filter} value={filter} onChange={event => setFilter(event.target.value)} />
      <div className="sirc-table-scroll"><table><thead><tr><th>{copy.channelName}</th><th>{copy.members}</th><th>{copy.topic}</th><th /></tr></thead>
        <tbody>{channelRows.map(channel => <tr key={channel.id}><td><strong>{channel.name}</strong>{channel.private && " (+p)"}</td><td>{channel.members.length}</td><td>{channel.topic}</td><td>
          <Button className="sirc-small" isDisabled={busy} onPress={() => void client.perform(async () => { await client.join(channel.name); })}>{channel.readState ? copy.open : copy.join}</Button>
        </td></tr>)}</tbody></table>{!channelRows.length && <p>{copy.noResults}</p>}</div>
    </div> : view === "search" ? <div className="sirc-search-results" onMouseDown={onMouseDown}>
      <p className="sirc-search-caption">{client.search?.query} · {client.search?.result.events.length ?? 0} {copy.results.toLocaleLowerCase()}</p>
      {client.search?.result.events.map(event => <article key={event.id}><button className="sirc-result-target" onClick={() => choose(event.channelId ? { channelId: event.channelId } : { operatorName: event.actorName === chat.self ? event.targetName : event.actorName })}>
        {chat.channels.find(channel => channel.id === event.channelId)?.name ?? (event.actorName === chat.self ? event.targetName : event.actorName)}
      </button><TranscriptEvent event={event} timestamps={preferences.timestamps} colors={preferences.colors} /></article>)}
      {!client.search?.result.events.length && <p>{copy.noResults}</p>}
      {client.search?.result.hasMore && <Button className="sirc-small" isPending={busy} onPress={() => void client.perform(() => client.searchMessages(client.search!.query, false, true))}>{copy.more}</Button>}
    </div> : <Resizable orientation="horizontal" className="sirc-transcript-panels">
      <Resizable.Panel id={panelId + "-messages"} minSize="180px">
        <div className="sirc-log-wrap"><div ref={transcript} className="sirc-log" data-view={view} role="log" aria-label={copy.transcript} aria-live={active ? "polite" : "off"} onMouseDown={onMouseDown} aria-relevant="additions" tabIndex={0}
          {...transcriptScope} onScroll={event => {
            const element = event.currentTarget;
            bottom(element.scrollHeight - element.scrollTop - element.clientHeight < 8);
          }}>
          {view === "status" ? <>
            <p className="sirc-status-heading">sIRC · {copy.title}</p>
            <p>{copy.server}: {snapshot.connection.server}</p><p>{copy.identity}: {chat.self}</p>
            <p>{copy.eventStream}: {snapshot.eventStream.status}</p>
            {chat.notice && <p className="sirc-notice">{chat.notice}</p>}
            <p className="sirc-system">{copy.emptyStatus}</p>
            {client.statusLines.map(line => <div key={line.id} className={line.error ? "sirc-error-line" : "sirc-system"}>{preferences.timestamps && <Clock time={line.time} />}{line.text}</div>)}
          </> : <>
            {active && chat.history.hasMore && !client.locallyCleared && <Button className="sirc-small sirc-older" isPending={chat.loading} onPress={() => void older()}>{copy.older}</Button>}
            {active && !chat.joined && <div className="sirc-join-prompt"><Button className="sirc-small" isPending={busy} onPress={() => void client.perform(async () => { await client.join(name); })}>{copy.join}</Button></div>}
            {sircTimeline(events, lines).map(item => item.kind === "event" ? <Fragment key={item.key}>
                  {item.event.id === marker && <div className="sirc-marker" role="separator" aria-label={copy.marker} />}
                  <TranscriptEvent event={item.event} timestamps={preferences.timestamps} colors={preferences.colors} />
                </Fragment> :
              <div key={item.key} className={item.line.error ? "sirc-error-line" : "sirc-system"}>{preferences.timestamps && <Clock time={item.line.time} />}{item.line.text}</div>)}
            {!events.length && !lines.length && (!active || chat.joined) && <p className="sirc-system">{loading ? copy.loading : page?.error ?? copy.noMessages}</p>}
          </>}
        </div>{!atBottom && <Button className="sirc-small sirc-latest" onPress={latest}><SircIcon name="latest" />{copy.latest}</Button>}</div>
      </Resizable.Panel>
      {preferences.nicklist && channel && <><Resizable.Handle className="sirc-resize" />
        <Resizable.Panel id={panelId + "-members"} defaultSize="124px" minSize="90px" maxSize="280px" groupResizeBehavior="preserve-pixel-size">
          <aside className="sirc-nicklist" aria-label={copy.nicklist}>
            <ul>{[...channel.members].sort((a, b) => b.role - a.role || a.operatorName.localeCompare(b.operatorName)).map(member => <NickRow key={member.operatorName}
              name={member.operatorName} role={member.role} colors={preferences.colors} selected={selectedNick === member.operatorName} actions={nickActions(member.operatorName)}
              onSelect={() => setSelectedNick(member.operatorName)} onOpen={() => choose({ operatorName: member.operatorName })} />)}</ul>
            {selectedNick && <Menu label={copy.memberActions + " " + selectedNick} items={nickActions(selectedNick)} />}
          </aside>
        </Resizable.Panel></>}
    </Resizable>}
    <SircEditLine client={client} input={input} onSubmitted={latest} height={preferences.inputHeight}
      inactiveDraft={active ? undefined : chat.draftFor(view === "chat" ? windowKey : "sirc:" + view)} />
  </section>;
}
