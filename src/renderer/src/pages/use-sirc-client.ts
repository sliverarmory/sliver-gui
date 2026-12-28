import { useEffect, useRef, useState } from "react";
import type { SliverSnapshot } from "../../../shared/contracts";
import type { ChatChannel, ChatEvent, ChatPresence, ChatSearchResults, ChatTarget } from "../../../shared/chat-contracts";
import { parseChatTarget } from "../../../shared/chat-contracts";
import { conversationKey } from "./chat-state";
import { parseSircCommand, SIRCCOMMAND_HELP } from "./sirc-commands";
import { chatValue, useChat } from "./use-chat";

export type SircView = "chat" | "status" | "list" | "search";
export type SircDialog = "join" | "query" | "search" | "options" | "channel" | "away" | "help" | "about" | "favorites" | "colors" | "window";
export interface SircLine { id: number; time: number; text: string; key: string; error?: boolean }
export const rolePrefix = (role: number) => role === 3 ? "~" : role === 2 ? "@" : role === 1 ? "+" : "";
export function channelModes(channel: ChatChannel): string {
  return "+" + (channel.private ? "p" : "") + (channel.inviteOnly ? "i" : "") +
    (channel.moderated ? "m" : "") + (channel.topicRestricted ? "t" : "") +
    (channel.memberLimit ? `l ${channel.memberLimit}` : "");
}

export function useSircClient(snapshot: SliverSnapshot, readEnabled = true) {
  const [view, setCurrentView] = useState<SircView>("chat");
  const [navigation, setNavigation] = useState(0);
  const [dialog, setDialog] = useState<SircDialog>();
  const chat = useChat(snapshot, readEnabled && view === "chat" && !dialog, view === "chat" ? undefined : `sirc:${view}`);
  const [utilities, setUtilities] = useState<("list" | "search")[]>([]);
  const [queries, setQueries] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const closedThrough = useRef(new Map<string, string>());
  const [favorites, setFavorites] = useState<string[]>([]);
  const [lines, setLines] = useState<SircLine[]>([]);
  const [clearThrough, setClearThrough] = useState<Record<string, string>>({});
  const [presence, setPresence] = useState<Record<string, ChatPresence>>({});
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [search, setSearch] = useState<{query: string; target?: ChatTarget; result: ChatSearchResults}>();
  const [working, setWorking] = useState(false);
  const commandLock = useRef(false);
  const alive = useRef(true);
  const sequence = useRef(0);
  const searchSequence = useRef(0);
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const currentKey = view === "chat" ? chat.key : "status";
  useEffect(() => { alive.current = true; return () => { alive.current = false; searchSequence.current++; }; }, []);

  function print(text: string, key = currentKey, error = false) {
    if (alive.current) setLines(previous => [...previous, { id: ++sequence.current, time: Date.now(), text, key, error }].slice(-500));
  }
  useEffect(() => {
    print(`* ${snapshot.connection.status} · ${snapshot.connection.server ?? "Sliver"}`, "status");
  }, [snapshot.connection.status, snapshot.connection.server]);
  useEffect(() => {
    if (!chat.ready) return;
    let active = true;
    void window.sliver.chatGetPresence(chat.connection).then(result => {
      if (active && result.ok) setPresence(previous => ({ ...previous, [result.value.operatorName]: result.value }));
    });
    return () => { active = false; };
  }, [chat.ready, chat.connection, snapshot.chatRevision]);
  useEffect(() => {
    const cursors = new Map([
      ...chat.channels.map(channel => [conversationKey({ channelId: channel.id }), channel.lastEventId] as const),
      ...chat.dms.map(dm => [conversationKey({ operatorName: dm.operatorName }), dm.lastEventId] as const),
    ]);
    setHidden(previous => {
      const next = previous.filter(key => BigInt(cursors.get(key) ?? "0") <= BigInt(closedThrough.current.get(key) ?? "0"));
      return next.length === previous.length ? previous : next;
    });
  }, [chat.channels, chat.dms]);

  function choose(target: ChatTarget) {
    if (!alive.current) return;
    parseChatTarget(target);
    const key = conversationKey(target);
    closedThrough.current.delete(key);
    setHidden(previous => previous.filter(item => item !== key));
    if (target.operatorName) setQueries(previous => previous.includes(target.operatorName!) ? previous : [...previous, target.operatorName!]);
    chat.setTarget(target);
    chat.setError("");
    setView("chat");
  }
  function setView(next: SircView) {
    searchSequence.current++;
    if (next === "list" || next === "search") setUtilities(previous => previous.includes(next) ? previous : [...previous, next]);
    if (alive.current) {
      setCurrentView(next);
      setNavigation(revision => revision + 1);
    }
  }
  function findChannel(name?: string): ChatChannel {
    const channel = name ? chat.channels.find(item => item.name.toLowerCase() === name.toLowerCase()) : chat.channel;
    if (!channel) throw new Error(name ? `Channel ${name} was not found. Use /list to refresh available channels.` : "Select a channel first.");
    return channel;
  }
  function destination(name?: string): ChatTarget {
    if (!name) {
      if (!chat.target || view !== "chat") throw new Error("Select a channel or query before sending a message.");
      return chat.target;
    }
    return name.startsWith("#") ? { channelId: findChannel(name).id } : { operatorName: name };
  }
  function closeConversation() {
    if (view === "list" || view === "search") setUtilities(previous => previous.filter(key => key !== view));
    if (view !== "chat" || !chat.target) { setView("status"); return; }
    const lastId = chat.channel?.lastEventId ?? chat.dms.find(dm => dm.operatorName === chat.target?.operatorName)?.lastEventId ?? chat.history.events.at(-1)?.id ?? "0";
    closedThrough.current.set(chat.key, lastId);
    setHidden(previous => previous.includes(chat.key) ? previous : [...previous, chat.key]);
    chat.setTarget(undefined);
    setView("status");
  }
  async function join(name: string, create = false, privateChannel = false) {
    let channel = chatRef.current.channels.find(item => item.name.toLowerCase() === name.toLowerCase());
    if (!channel) {
      // A complete catalog is loaded before commands are enabled. Unknown /join
      // names follow IRC's create-on-join behavior; authorization stays server-side.
      channel = chatValue(await window.sliver.chatCreateChannel({ ...chat.connection, name, private: privateChannel }));
    } else if (create) {
      throw new Error(`Channel ${name} already exists. Use /join ${name}.`);
    } else if (!channel.readState) {
      channel = chatValue(await window.sliver.chatJoinChannel({ ...chat.connection, channelId: channel.id }));
    }
    await chat.refreshCatalog();
    choose({ channelId: channel.id });
    return channel;
  }
  async function searchMessages(query: string, global = false, more = false) {
    const request = ++searchSequence.current;
    const target = more ? search?.target : global ? undefined : chat.target;
    if (more && !search?.result.hasMore) return;
    const result = chatValue(await window.sliver.chatSearch({
      ...chat.connection, query, ...(target ? { target } : {}),
      ...(more && search ? { beforeId: search.result.nextBeforeId } : {}), limit: 50,
    }));
    if (!alive.current || request !== searchSequence.current) return;
    setSearch(previous => ({ query, ...(target ? { target } : {}), result: {
      ...result, events: more && previous ? [...previous.result.events, ...result.events.filter(event => !previous.result.events.some(old => old.id === event.id))] : result.events,
    } }));
    setView("search");
  }
  async function perform(action: () => Promise<void>): Promise<boolean> {
    if (commandLock.current || chat.busy) return false;
    commandLock.current = true;
    setWorking(true);
    chat.setError("");
    try { await action(); return true; }
    catch (failure) {
      if (alive.current) {
        const message = failure instanceof Error ? failure.message : String(failure);
        chat.setError(message);
        print(`* ${message}`, currentKey, true);
      }
      return false;
    } finally {
      commandLock.current = false;
      if (alive.current) setWorking(false);
    }
  }
  async function execute(raw = chat.draft): Promise<boolean> {
    if (!raw.trim()) return false;
    let sent = false;
    let sendFailed = false;
    const ok = await perform(async () => {
      const command = parseSircCommand(raw);
      switch (command.command) {
        case "send": {
          const target = destination(command.destination);
          sent = true;
          if (!await chat.send({ body: command.body, kind: command.kind, target, clearDraft: raw === chat.draft })) { sendFailed = true; break; }
          if (command.destination && conversationKey(target) !== chat.key) print(`→ ${command.destination}: ${command.body}`);
          break;
        }
        case "join": await join(command.name, command.create, command.private); break;
        case "query": choose({ operatorName: command.operatorName }); break;
        case "part": {
          const channel = findChannel(command.channel);
          chatValue(await window.sliver.chatPartChannel({ ...chat.connection, channelId: channel.id, reason: command.reason }));
          if (chat.target?.channelId === channel.id) closeConversation();
          await chat.refreshCatalog();
          print(`* Left ${channel.name}`, "status");
          break;
        }
        case "topic": {
          const channel = findChannel(command.channel);
          if (command.topic === undefined) print(`* Topic for ${channel.name}: ${channel.topic || "(none)"}`);
          else { chatValue(await window.sliver.chatUpdateChannel({ ...chat.connection, channelId: channel.id, changes: { topic: command.topic } })); await chat.refreshCatalog(); }
          break;
        }
        case "mode": {
          const channel = findChannel(command.channel);
          if (!command.changes) print(`* ${channel.name} ${channelModes(channel)}`);
          else { chatValue(await window.sliver.chatUpdateChannel({ ...chat.connection, channelId: channel.id, changes: command.changes })); await chat.refreshCatalog(); }
          break;
        }
        case "member": {
          const channel = findChannel(command.channel);
          chatValue(await window.sliver.chatMember({ ...chat.connection, channelId: channel.id, operatorName: command.operatorName,
            action: command.action, ...(command.role === undefined ? {} : { role: command.role }), reason: command.reason }));
          await chat.refreshCatalog();
          print(`* ${command.action}: ${command.operatorName} · ${channel.name}`);
          break;
        }
        case "names": {
          const channel = chatValue(await window.sliver.chatGetChannel({ ...chat.connection, channelId: findChannel(command.channel).id }));
          print(`* ${channel.name}: ${channel.members.map(member => rolePrefix(member.role) + member.operatorName).join(" ")}`);
          break;
        }
        case "bans": {
          const channel = findChannel(command.channel);
          const result = chatValue(await window.sliver.chatListBans({ ...chat.connection, channelId: channel.id }));
          print(`* ${channel.name} ban list: ${result.bans.length ? result.bans.map(ban => `${ban.operatorName} (${ban.actorName}: ${ban.reason || "no reason"})`).join("; ") : "empty"}`);
          break;
        }
        case "away": {
          const state = chatValue(await window.sliver.chatSetAway({ ...chat.connection, message: command.message }));
          if (alive.current) setPresence(previous => ({ ...previous, [state.operatorName]: state }));
          print(state.awayMessage ? `* Away: ${state.awayMessage}` : "* You are no longer marked as away.");
          break;
        }
        case "whois": {
          const state = chatValue(await window.sliver.chatGetPresence({ ...chat.connection, operatorName: command.operatorName }));
          if (alive.current) setPresence(previous => ({ ...previous, [state.operatorName]: state }));
          print(`* ${state.operatorName} is ${state.online ? "online" : "offline"}${state.awayMessage ? " · Away: " + state.awayMessage : ""}`);
          break;
        }
        case "who": print(`* Operators: ${snapshot.operators.map(operator => operator.name).join(", ") || "(none)"}`); break;
        case "search": await searchMessages(command.query, command.global); break;
        case "list": await chat.refreshCatalog(); setView("list"); break;
        case "refresh": await Promise.all([chat.refreshCatalog(), chat.refreshHistory()]); break;
        case "clear":
          if (view === "chat") setClearThrough(previous => ({ ...previous, [chat.key]: chat.history.events.at(-1)?.id ?? "0" }));
          setLines(previous => previous.filter(line => line.key !== currentKey));
          break;
        case "help": setDialog("help"); break;
        case "close": closeConversation(); break;
        case "quit": window.close(); break;
      }
    });
    if (ok && !sendFailed && alive.current) {
      setCommandHistory(previous => [...previous.filter(item => item !== raw), raw].slice(-100));
      if (!sent) chat.clearDraft(raw);
    }
    return ok && !sendFailed;
  }
  const events: ChatEvent[] = chat.history.events.filter(event => BigInt(event.id) > BigInt(clearThrough[chat.key] ?? "0"));
  const queryNames = [...new Set([...chat.dms.map(dm => dm.operatorName), ...queries])];
  const windows = [
    ...chat.channels.filter(channel => !!channel.readState || (view === "chat" && channel.id === chat.target?.channelId))
      .map(channel => ({ target: { channelId: channel.id } as ChatTarget, name: channel.name, unread: channel.readState?.unreadCount ?? "0" })),
    ...queryNames.map(operatorName => ({ target: { operatorName } as ChatTarget, name: operatorName, unread: chat.dms.find(dm => dm.operatorName === operatorName)?.readState?.unreadCount ?? "0" })),
  ].filter(item => !hidden.includes(conversationKey(item.target)));
  return { chat, view, navigation, setView, dialog, setDialog, windows, utilities, queryNames, choose, join, execute, perform, working, locallyCleared: !!clearThrough[chat.key],
    clearThrough, linesFor: (key: string) => lines.filter(line => line.key === key),
    lines: lines.filter(line => line.key === currentKey), statusLines: lines.filter(line => line.key === "status"),
    events, presence, favorites, setFavorites, commandHistory, closeConversation, search, searchMessages,
    help: SIRCCOMMAND_HELP, print };
}
