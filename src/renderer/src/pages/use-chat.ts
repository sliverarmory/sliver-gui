import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OperationResultWithValue, SliverSnapshot } from "../../../shared/contracts";
import type { ChatChannel, ChatDM, ChatEvent, ChatHistory, ChatTarget } from "../../../shared/chat-contracts";
import { conversationKey, mergeChatEvents } from "./chat-state";

export function chatValue<T>(result: OperationResultWithValue<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

export function useChat(snapshot: SliverSnapshot, readEnabled = true, composerScope?: string) {
  const connection = useMemo(() => ({
    connectionEpoch: snapshot.connection.epoch!,
    connectionIncarnation: snapshot.connection.incarnation!,
  }), [snapshot.connection.epoch, snapshot.connection.incarnation]);
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [dms, setDMs] = useState<ChatDM[]>([]);
  const [target, setTarget] = useState<ChatTarget>();
  const [historyState, setHistoryState] = useState<{ key: string; value: ChatHistory }>({ key: "", value: { events: [], hasMore: false } });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [self, setSelf] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const mounted = useRef(true);
  const selected = useRef("");
  const readThrough = useRef(new Map<string, string>());
  const synchronizedThrough = useRef(new Map<string, string>());
  const catalogSequence = useRef(0);
  const historySequence = useRef(0);
  const key = target ? conversationKey(target) : "";
  const history = historyState.key === key ? historyState.value : { events: [], hasMore: false };
  const historyRef = useRef(historyState);
  historyRef.current = historyState;
  selected.current = key;
  const channel = target?.channelId ? channels.find(item => item.id === target.channelId) : undefined;
  const joined = !target?.channelId || !!channel?.readState;
  const draftKey = composerScope ?? key;
  const draft = drafts[draftKey] ?? "";

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; catalogSequence.current++; historySequence.current++; };
  }, []);

  const refreshCatalog = useCallback(async () => {
    const sequence = ++catalogSequence.current;
    const allChannels: ChatChannel[] = [];
    const allDMs: ChatDM[] = [];
    async function collect(kind: "channels" | "dms") {
      let afterName = "";
      const cursors = new Set<string>();
      do {
        if (!mounted.current || sequence !== catalogSequence.current) return;
        if (cursors.has(afterName)) throw new Error("The server returned a repeated chat page cursor.");
        cursors.add(afterName);
        if (kind === "channels") {
          const page = chatValue(await window.sliver.chatListChannels({ ...connection, afterName, limit: 200 }));
          allChannels.push(...page.channels);
          afterName = page.nextName;
        } else {
          const page = chatValue(await window.sliver.chatListDMs({ ...connection, afterName, limit: 200 }));
          allDMs.push(...page.conversations);
          afterName = page.nextName;
        }
      } while (afterName);
    }
    await Promise.all([collect("channels"), collect("dms")]);
    // The channel listing intentionally excludes membership and private read state.
    // Resolve visible channel details with bounded concurrent requests.
    let nextChannel = 0;
    await Promise.all(Array.from({ length: Math.min(4, allChannels.length) }, async () => {
      while (nextChannel < allChannels.length && mounted.current && sequence === catalogSequence.current) {
        const index = nextChannel++;
        const listed = allChannels[index]!;
        allChannels[index] = chatValue(await window.sliver.chatGetChannel({ ...connection, channelId: listed.id }));
      }
    }));
    if (mounted.current && sequence === catalogSequence.current) {
      setChannels(allChannels);
      setDMs(allDMs);
      setTarget(current => current?.channelId && !allChannels.some(channel => channel.id === current.channelId) ? undefined : current);
    }
  }, [connection]);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const opened = chatValue(await window.sliver.chatOpen(connection));
        if (!current) return;
        setNotice(opened.notice);
        setSelf(opened.operatorName);
        if (opened.defaultChannel) setTarget({ channelId: opened.defaultChannel.id });
        await refreshCatalog();
        if (current) setReady(true);
      } catch (failure) {
        if (current) setError(String(failure instanceof Error ? failure.message : failure));
      }
    })();
    return () => { current = false; };
  }, [connection, refreshCatalog]);

  const refreshHistory = useCallback(async (older = false) => {
    if (!target || !joined) return;
    const requestKey = conversationKey(target);
    const sequence = historySequence.current;
    const previous = historyRef.current.key === requestKey ? historyRef.current.value : undefined;
    const beforeId = older ? previous?.events[0]?.id : undefined;
    let afterId = older ? undefined : synchronizedThrough.current.get(requestKey);
    if (older && !beforeId) return;
    setLoading(true);
    try {
      do {
        const forward = !!afterId;
        const page = chatValue(await window.sliver.chatHistory({
          ...connection, target, limit: 50, ...(beforeId ? { beforeId } : {}), ...(afterId ? { afterId } : {}),
        }));
        if (!mounted.current || selected.current !== requestKey || sequence !== historySequence.current) return;
        setHistoryState(state => {
          const value = state.key === requestKey ? state.value : { events: [], hasMore: false };
          return { key: requestKey, value: {
            ...page,
            events: mergeChatEvents(value.events, page.events),
            hasMore: older || !forward ? page.hasMore : value.hasMore,
          } };
        });
        const lastId = page.events.at(-1)?.id;
        if (!older && lastId) {
          const synced = synchronizedThrough.current.get(requestKey) ?? "0";
          if (BigInt(lastId) > BigInt(synced)) synchronizedThrough.current.set(requestKey, lastId);
        }
        if (!forward || !page.hasMore) break;
        if (!lastId || BigInt(lastId) <= BigInt(afterId!)) throw new Error("The server returned a repeated chat history cursor.");
        afterId = lastId;
      } while (mounted.current);
    } catch (failure) {
      if (mounted.current && selected.current === requestKey) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (mounted.current && selected.current === requestKey && sequence === historySequence.current) setLoading(false);
    }
  }, [connection, target, joined]);
  const refreshHistoryRef = useRef(refreshHistory);
  refreshHistoryRef.current = refreshHistory;

  useEffect(() => {
    if (!ready) return;
    void Promise.all([refreshCatalog(), refreshHistoryRef.current()]).catch(failure => {
      if (mounted.current) setError(failure instanceof Error ? failure.message : String(failure));
    });
  }, [ready, snapshot.chatRevision, snapshot.eventStream.status, refreshCatalog]);

  useEffect(() => {
    historySequence.current++;
    synchronizedThrough.current.delete(key);
    setHistoryState({ key, value: { events: [], hasMore: false } });
    setAtBottom(true);
    setError("");
    if (target && joined) {
      void refreshHistoryRef.current().catch(failure => {
        if (mounted.current && selected.current === key) setError(failure instanceof Error ? failure.message : String(failure));
      });
    }
  }, [key, joined]);

  const last = history.events.length ? synchronizedThrough.current.get(key) : undefined;
  const markRead = useCallback(async () => {
    if (!readEnabled || !target || !last || !atBottom || !document.hasFocus() || document.visibilityState !== "visible") return;
    const already = readThrough.current.get(key) ?? history.readState?.lastReadId ?? "0";
    if (BigInt(already) >= BigInt(last)) return;
    readThrough.current.set(key, last);
    try {
      chatValue(await window.sliver.chatMarkRead({ ...connection, target, throughId: last }));
      await refreshCatalog();
    } catch {
      readThrough.current.delete(key);
    }
  }, [connection, target, last, key, atBottom, history.readState?.lastReadId, refreshCatalog, readEnabled]);
  useEffect(() => {
    void markRead();
    window.addEventListener("focus", markRead);
    return () => window.removeEventListener("focus", markRead);
  }, [markRead]);

  function setDraft(value: string) {
    setDrafts(previous => ({ ...previous, [draftKey]: value }));
  }
  function clearDraft(expected: string) {
    setDrafts(previous => previous[draftKey] === expected ? { ...previous, [draftKey]: "" } : previous);
  }
  async function run(action: () => Promise<void>) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try { await action(); return true; }
    catch (failure) { if (mounted.current) setError(failure instanceof Error ? failure.message : String(failure)); return false; }
    finally { if (mounted.current) setBusy(false); }
  }
  async function send(message?: { body: string; kind?: 0 | 1 | 2; target?: ChatTarget; clearDraft?: boolean }) {
    const destination = message?.target ?? target;
    const body = message?.body ?? draft;
    if (!destination || !body.trim()) return false;
    const sendingKey = conversationKey(destination);
    return run(async () => {
      const event: ChatEvent = chatValue(await window.sliver.chatSend({ ...connection, target: destination, body, ...(message?.kind === undefined ? {} : { kind: message.kind }) }));
      if (!mounted.current) return;
      if (selected.current === sendingKey) await refreshHistoryRef.current();
      if (!mounted.current) return;
      if (message?.clearDraft !== false) setDrafts(previous => previous[draftKey] === draft ? { ...previous, [draftKey]: "" } : previous);
      if (selected.current === sendingKey) setHistoryState(previous => ({ key: sendingKey, value: {
        ...previous.value, events: mergeChatEvents(previous.key === sendingKey ? previous.value.events : [], [event]),
      } }));
      try {
        await refreshCatalog();
      } catch (failure) {
        // A confirmed send stays successful even if the follow-up catalog read
        // fails; retrying the message would create a duplicate on the server.
        if (mounted.current) setError(`Message sent, but chat could not be refreshed: ${failure instanceof Error ? failure.message : String(failure)}`);
      }
    });
  }

  return {
    connection, channels, dms, target, setTarget, channel, joined, key, history, ready,
    busy, loading, error, notice, draft, draftFor: (scope: string) => drafts[scope] ?? "",
    setDraft, clearDraft, send, run, refreshCatalog, refreshHistory,
    setError, setReady, setAtBottom, self, setSelf,
  };
}
