import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ChatEvent, ChatReadState } from "../../../shared/chat-contracts";
import { conversationKey } from "./chat-state";
import type { useSircClient } from "./use-sirc-client";

type Client = ReturnType<typeof useSircClient>;
type ActivityClient = Pick<Client, "view" | "dialog" | "clearThrough"> & {
  chat: Pick<Client["chat"], "channels" | "dms" | "key" | "history" | "self">;
};
type Activity = "event" | "message" | "mention";
type WindowState = {
  seen: bigint;
  marker: bigint | undefined;
  activity: Activity | undefined;
};

function subscribeFocus(update: () => void) {
  window.addEventListener("focus", update);
  window.addEventListener("blur", update);
  document.addEventListener("visibilitychange", update);
  return () => {
    window.removeEventListener("focus", update);
    window.removeEventListener("blur", update);
    document.removeEventListener("visibilitychange", update);
  };
}

function focused() {
  return document.hasFocus() && document.visibilityState === "visible";
}

function latest(...ids: (string | bigint | undefined)[]): bigint {
  let result = 0n;
  for (const id of ids) {
    if (id !== undefined && BigInt(id) > result) result = BigInt(id);
  }
  return result;
}

/** Read counts are available before a pane's history. A loaded body can upgrade a message to a highlight. */
function classify(
  events: readonly ChatEvent[], seen: bigint, self: string, mention: RegExp | undefined,
  direct: boolean, fallback: Activity | undefined,
): Activity | undefined {
  let result = fallback;
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!;
    if (BigInt(event.id) <= seen) break;
    if (event.actorName === self) continue;
    if (event.type !== 0) result ??= "event";
    else if (direct || mention?.test(event.body)) return "mention";
    else if (result !== "mention") result = "message";
  }
  return result;
}

/**
 * The server read cursor advances on focus. Keep the previous boundary locally
 * so Ctrl+L can still find the start of the batch after that acknowledgment.
 * Each native chat connection mounts its own client and its own set of cursors.
 */
export function useSircActivity(
  client: ActivityClient, atBottom: boolean,
  inactiveEvents?: ReadonlyMap<string, readonly ChatEvent[]>,
  active = client.view === "chat" ? client.chat.key : "",
) {
  const { chat } = client;
  const viewing = useSyncExternalStore(subscribeFocus, focused) && atBottom && !client.dialog;
  const mention = useMemo(() => {
    if (!chat.self) return;
    const name = chat.self.replace(/[.*+?^$()|[\]{}\\]/gu, "\\$&");
    return new RegExp("(?:^|[^\\p{L}\\p{N}_-])" + name + "(?![\\p{L}\\p{N}_-])", "iu");
  }, [chat.self]);
  const [previous, setPrevious] = useState(() => new Map<string, WindowState>());
  const current = new Map<string, WindowState>();
  let changed = false;

  function track(key: string, read: ChatReadState | undefined, lastEventId: string) {
    const prior = previous.get(key);
    const selected = key === chat.key;
    const page = selected ? chat.history.readState : undefined;
    const events = selected ? chat.history.events : inactiveEvents?.get(key) ?? [];
    const cleared = client.clearThrough[key];
    // A separate chat view can acknowledge the same messages. Its cursor
    // seeds new panes, but must not dismiss this pane's activity or marker.
    const seen = latest(prior?.seen ?? latest(read?.lastReadId, page?.lastReadId), cleared);
    const last = latest(lastEventId, read?.lastEventId, page?.lastEventId, events.at(-1)?.id, seen);
    const direct = key.startsWith("dm:");
    const reading = active === key && viewing;
    const firstOpen = !prior && active === key;
    let marker = prior?.marker;
    if (cleared && marker !== undefined && BigInt(cleared) > marker) marker = undefined;
    let activity: Activity | undefined;
    // An initial history without a saved read cursor has no useful divider.
    if (last > seen && (!reading || firstOpen) && !(firstOpen && seen === 0n)) {
      const unread = [read, page].some(state => state && BigInt(state.lastEventId) > seen && BigInt(state.unreadCount) > 0n);
      const pending = prior?.seen === seen ? prior.activity : undefined;
      let fallback: Activity | undefined = pending === "event" ? undefined : pending;
      if (unread) fallback = direct || pending === "mention" ? "mention" : "message";
      else if (!fallback && prior && last > BigInt(events.at(-1)?.id ?? "0")) fallback = "event";
      activity = classify(events, seen, chat.self, mention, direct, fallback);
      if (activity === "message" || activity === "mention") marker = seen;
    }
    const next = {
      seen: reading || (!prior && !activity) ? last : seen,
      activity: reading ? undefined : activity,
      marker,
    };
    current.set(key, next);
    if (prior?.seen !== next.seen || prior.marker !== next.marker || prior.activity !== next.activity) changed = true;
  }

  for (const channel of chat.channels) {
    if (channel.readState) track(conversationKey({ channelId: channel.id }), channel.readState, channel.lastEventId);
  }
  for (const dm of chat.dms) track(conversationKey({ operatorName: dm.operatorName }), dm.readState, dm.lastEventId);
  // The first history response can arrive before the channel catalog.
  if (chat.key && !current.has(chat.key) && chat.history.readState) {
    track(chat.key, chat.history.readState, chat.history.readState.lastEventId);
  }
  useLayoutEffect(() => {
    if (changed || previous.size !== current.size) setPrevious(current);
  });

  return {
    activity: (key: string) => current.get(key)?.activity,
    // Keep paging while hasMore and the oldest loaded id is greater than this cursor.
    markerAfter: (key: string) => current.get(key)?.marker?.toString(),
    markerId(key: string, events: readonly ChatEvent[]) {
      const marker = current.get(key)?.marker;
      if (marker === undefined) return;
      return events.find(event => event.type === 0 && event.actorName !== chat.self && BigInt(event.id) > marker)?.id;
    },
  };
}
