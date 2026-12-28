import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import type { ChatEvent } from "../../../shared/chat-contracts";
import type { useSircClient } from "./use-sirc-client";

export interface TranscriptActions { jumpToMarker: () => void }

export function useSircTranscript(client: ReturnType<typeof useSircClient>, active: boolean,
  events: ChatEvent[], boundary: string | undefined, actions: Ref<TranscriptActions>, onBottom: (value: boolean) => void) {
  const { chat } = client;
  const transcript = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const follow = useRef(true);
  const [jump, setJump] = useState(false);
  const requested = useRef<string | undefined>(undefined);
  function bottom(value: boolean) {
    follow.current = value;
    setAtBottom(value);
    if (active) onBottom(value);
  }
  useLayoutEffect(() => {
    if (active) bottom(follow.current);
    else setJump(false);
  }, [active]);
  const reconcile = useEffectEvent(() => {
    const element = transcript.current;
    if (!element) return;
    if (follow.current) element.scrollTop = element.scrollHeight;
    else if (!jump && !chat.loading && element.scrollHeight <= element.clientHeight) bottom(true);
  });
  useLayoutEffect(() => { reconcile(); });
  useEffect(() => {
    const element = transcript.current;
    if (!element) return;
    const observer = new ResizeObserver(() => reconcile());
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The unread boundary can be older than one history page. Request one page
  // at a time and stop on a repeated first ID or a change of active window.
  useImperativeHandle(actions, () => ({
    jumpToMarker() {
      if (boundary === undefined || !transcript.current) return;
      requested.current = undefined;
      setJump(true);
    },
  }));
  useLayoutEffect(() => {
    const element = transcript.current;
    if (!active || !jump || !element || chat.loading) return;
    const first = events[0]?.id;
    if (boundary !== undefined && first && BigInt(first) > BigInt(boundary) && chat.history.hasMore &&
        !client.locallyCleared && requested.current !== first) {
      requested.current = first;
      bottom(false);
      void chat.refreshHistory(true);
      return;
    }
    const line = element.querySelector<HTMLElement>(".sirc-marker");
    if (line) {
      element.scrollTop += line.getBoundingClientRect().top - element.getBoundingClientRect().top - 8;
      bottom(element.scrollHeight - element.scrollTop - element.clientHeight < 8);
    }
    setJump(false);
  });

  async function older() {
    const element = transcript.current;
    if (!element || !active) return;
    const offset = element.scrollHeight - element.scrollTop;
    bottom(false);
    await chat.refreshHistory(true);
    requestAnimationFrame(() => {
      if (element === transcript.current && !follow.current) element.scrollTop = element.scrollHeight - offset;
    });
  }
  function latest() {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
    bottom(true);
  }
  return { transcript, atBottom, bottom, older, latest };
}

/** Only a primary-button selection that starts and ends in this transcript may copy. */
export function useSircSelection(enabled: boolean, failed: () => void) {
  const start = useRef<HTMLElement | null>(null);
  const reportFailure = useEffectEvent(failed);
  useEffect(() => {
    if (!enabled) return;
    const clear = () => { start.current = null; };
    const release = async (event: MouseEvent) => {
      const root = start.current;
      clear();
      if (!root || event.button !== 0) return;
      const selection = root.ownerDocument.getSelection();
      if (!selection || selection.isCollapsed || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;
      const text = selection.toString();
      if (!text) return;
      try { await navigator.clipboard.writeText(text); } catch { reportFailure(); }
    };
    document.addEventListener("mouseup", release);
    window.addEventListener("blur", clear);
    return () => {
      document.removeEventListener("mouseup", release);
      window.removeEventListener("blur", clear);
    };
  }, [enabled]);
  return (event: React.MouseEvent<HTMLElement>) => {
    if (enabled && event.button === 0 && !(event.target as Element).closest("button, input")) start.current = event.currentTarget;
  };
}
