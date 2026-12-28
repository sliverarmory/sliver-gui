import { useEffect, useMemo, useRef, useState } from "react";
import type { ChatEvent, ChatTarget } from "../../../shared/chat-contracts";
import { conversationKey } from "./chat-state";
import type { useSircClient } from "./use-sirc-client";
import { chatValue } from "./use-chat";

type Preview = { cursor: string; events: ChatEvent[]; error?: string };
type Request = { target: ChatTarget; cursor: string };

/** Inactive panes need the last page, never a read receipt or a second chat client. */
export function useSircPreviews(client: ReturnType<typeof useSircClient>, visibleKeys: string[]) {
  const { channels, dms, key, connection } = client.chat;
  const [pages, setPages] = useState(new Map<string, Preview>());
  const cursors = useRef(new Map<string, string>());
  const pending = useRef(new Map<string, Request>());
  const inFlight = useRef(new Set<string>());
  const cache = useRef(new Map<string, Preview>());

  useEffect(() => {
    // A manual catalog refresh also retries failed previews.
    for (const [id, page] of cache.current) if (page.error) cache.current.delete(id);
  }, [channels, dms]);
  useEffect(() => {
    const visible = new Set(visibleKeys);
    const needed = new Set<string>();
    const queue = pending.current;
    const loaded = cache.current;
    let changed = false;
    function request(target: ChatTarget, cursor: string) {
      const id = conversationKey(target);
      if (id === key || cursor === "0") return;
      needed.add(id);
      if (loaded.get(id)?.cursor !== cursor) queue.set(id, { target, cursor });
    }
    // Track changes locally even when another window has already acknowledged a mention.
    const previous = cursors.current;
    const next = new Map<string, string>();
    for (const channel of channels) {
      if (!channel.readState) continue;
      const target = { channelId: channel.id };
      const id = conversationKey(target);
      const baseline = id === key ? channel.lastEventId : previous.get(id) ?? channel.lastEventId;
      next.set(id, baseline);
      if (visible.has(id) || baseline !== channel.lastEventId || channel.readState.unreadCount !== "0") {
        request(target, channel.lastEventId);
      }
    }
    cursors.current = next;
    for (const dm of dms) {
      const target = { operatorName: dm.operatorName };
      if (visible.has(conversationKey(target))) request(target, dm.lastEventId);
    }
    for (const id of loaded.keys()) if (!needed.has(id)) { loaded.delete(id); changed = true; }
    for (const id of queue.keys()) if (!needed.has(id)) queue.delete(id);
    if (changed) setPages(new Map(loaded));

    // Coalesce refreshes by conversation. The latest request wins without
    // restarting unrelated reads when the catalog changes during a fetch.
    async function load(id: string, { target, cursor }: Request) {
      inFlight.current.add(id);
      let page: Preview;
      try {
        const result = chatValue(await window.sliver.chatHistory({ ...connection, target, limit: 50 }));
        page = { cursor, events: result.events };
      } catch (error) {
        page = { cursor, events: [], error: error instanceof Error ? error.message : String(error) };
      }
      inFlight.current.delete(id);
      if (queue.get(id)?.cursor === cursor) {
        queue.delete(id);
        loaded.set(id, page);
        setPages(new Map(loaded));
      }
      drain();
    }
    function drain() {
      for (const [id, job] of queue) {
        if (inFlight.current.size >= 4) break;
        if (!inFlight.current.has(id)) void load(id, job);
      }
    }
    drain();
  }, [channels, dms, connection, key, visibleKeys]);
  useEffect(() => () => pending.current.clear(), []);

  const events = useMemo(() => new Map([...pages].map(([id, page]) => [id, page.events])), [pages]);
  return { events, pages };
}
