import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import type { ChatEvent } from "../../../shared/chat-contracts";
import type { useSircClient } from "./use-sirc-client";

export interface TranscriptActions {
  jumpToMarker: () => void;
  openFind: () => void;
  scrollPage: (direction: -1 | 1, byLine: boolean) => void;
}

type Client = ReturnType<typeof useSircClient>;
type TranscriptClient = Pick<Client, "locallyCleared" | "view"> & {
  chat: Pick<Client["chat"], "loading" | "history" | "refreshHistory">;
};

export function useSircTranscript(client: TranscriptClient, active: boolean,
  events: ChatEvent[], boundary: string | undefined, actions: Ref<TranscriptActions>, onBottom: (value: boolean) => void) {
  const { chat } = client;
  const transcript = useRef<HTMLDivElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const [finding, setFinding] = useState(false);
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
    else {
      setJump(false);
      setFinding(false);
    }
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

  function openFind() {
    if (!active || !transcript.current) return;
    setFinding(true);
    findInput.current?.focus();
    findInput.current?.select();
  }

  useImperativeHandle(actions, () => ({
    openFind,
    scrollPage(direction, byLine) {
      const element = transcript.current;
      if (!active || !element) return;
      const line = Number.parseFloat(getComputedStyle(element).lineHeight) || 16;
      const step = byLine ? line : Math.max(line, element.clientHeight - line);
      if (direction < 0 && element.scrollTop <= 0 && client.view === "chat" && chat.history.hasMore && !client.locallyCleared) {
        void older(step);
        return;
      }
      element.scrollTop += direction * step;
      bottom(element.scrollHeight - element.scrollTop - element.clientHeight < 8);
    },
    jumpToMarker() {
      if (boundary === undefined || !transcript.current) return;
      requested.current = undefined;
      setJump(true);
    },
  }));
  // The unread boundary can be older than one history page. Request one page
  // at a time and stop on a repeated first ID or a change of active window.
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

  async function older(step = 0) {
    const element = transcript.current;
    if (!element || !active || chat.loading) return;
    const offset = element.scrollHeight - element.scrollTop;
    bottom(false);
    await chat.refreshHistory(true);
    requestAnimationFrame(() => {
      if (element === transcript.current && !follow.current) element.scrollTop = element.scrollHeight - offset - step;
    });
  }
  function latest() {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
    bottom(true);
  }
  return { transcript, atBottom, bottom, older, latest, finding, findInput, openFind, closeFind: () => setFinding(false) };
}

/** Keep Chromium's block separators and add soft wraps only for Shift+copy. */
function wrappedText(selection: Selection, text: string) {
  if (!selection.rangeCount) return text;
  const selected = selection.getRangeAt(0);
  const range = document.createRange();
  if (!range.getClientRects) return text;
  const ancestor = selected.commonAncestorContainer;
  const walker = document.createTreeWalker(ancestor, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  let start = 0;
  let offset = 0;
  let previous: DOMRect | undefined;
  // Split only runs spanning several rows, avoiding layout queries for every character.
  function measure(node: Text, from: number, to: number, base: number) {
    if (to <= from) return;
    range.setStart(node, from);
    range.setEnd(node, to);
    const rects = range.getClientRects();
    const first = rects[0];
    const last = rects[rects.length - 1];
    if (!first || !last) return;
    if (to - from > 1 && last.top > first.top + first.height / 2) {
      const mid = Math.floor((from + to) / 2);
      measure(node, from, mid, base);
      measure(node, mid, to, base);
      return;
    }
    const index = base + from;
    if (previous && first.top > previous.top + previous.height / 2 && text[index - 1] !== "\n" && text[index] !== "\n") {
      parts.push(text.slice(start, index));
      start = index;
    }
    previous = last;
  }
  let node = ancestor instanceof Text ? ancestor : walker.nextNode();
  for (; node; node = walker.nextNode()) {
    if (!(node instanceof Text) || !selected.intersectsNode(node)) continue;
    const from = selected.startContainer === node ? selected.startOffset : 0;
    const to = selected.endContainer === node ? selected.endOffset : node.length;
    const index = text.indexOf(node.data.slice(from, to), offset);
    if (index < 0) return text; // Native whitespace normalization changed this run.
    measure(node, from, to, index - from);
    offset = index + to - from;
  }
  parts.push(text.slice(start));
  return parts.join("\n");
}

/** Only a primary-button selection that starts and ends in this transcript may copy. */
export function useSircSelection(enabled: boolean, failed: () => void) {
  const start = useRef<{ root: HTMLElement; shift: boolean } | null>(null);
  const reportFailure = useEffectEvent(failed);
  useEffect(() => {
    if (!enabled) return;
    const clear = () => { start.current = null; };
    const release = async (event: MouseEvent) => {
      const drag = start.current;
      clear();
      if (!drag || event.button !== 0) return;
      const { root } = drag;
      const selection = root.ownerDocument.getSelection();
      if (!selection || selection.isCollapsed || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;
      const text = selection.toString();
      if (!text) return;
      try { await navigator.clipboard.writeText(drag.shift || event.shiftKey ? wrappedText(selection, text) : text); }
      catch { reportFailure(); }
    };
    document.addEventListener("mouseup", release);
    window.addEventListener("blur", clear);
    return () => {
      document.removeEventListener("mouseup", release);
      window.removeEventListener("blur", clear);
    };
  }, [enabled]);
  return (event: React.MouseEvent<HTMLElement>) => {
    if (enabled && event.button === 0 && !(event.target as Element).closest("button, input")) {
      start.current = { root: event.currentTarget, shift: event.shiftKey };
    }
  };
}
