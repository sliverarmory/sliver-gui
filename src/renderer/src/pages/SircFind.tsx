import { useEffectEvent, useLayoutEffect, useState, type RefObject } from "react";
import { faArrowDown, faArrowUp, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Button, Input } from "@heroui/react";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { sircCopy } from "../i18n/sirc-copy";
import "./sirc-find.css";

const highlightName = "sirc-find-current";
type Match = { row: Element; start: number; end: number };
type Result = { matches: Match[]; index: number; reveal: boolean };

/** Search whole rendered lines, including matches that span the nickname and body. */
function findMatches(log: HTMLElement, query: string): Match[] {
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "giu");
  const matches: Match[] = [];
  for (const row of log.children) {
    if (row.matches("button, .sirc-join-prompt, .sirc-marker")) continue;
    for (const match of (row.textContent ?? "").matchAll(pattern)) {
      matches.push({ row, start: match.index, end: match.index + match[0].length });
    }
  }
  return matches;
}

function matchRange({ row, start, end }: Match) {
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const after = offset + (node.textContent?.length ?? 0);
    if (start >= offset && start < after) range.setStart(node, start - offset);
    if (end <= after) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset = after;
  }
  return undefined;
}

type FindProps = {
  transcript: RefObject<HTMLDivElement | null>;
  input: RefObject<HTMLInputElement | null>;
  onBottom: (value: boolean) => void;
  onClose: () => void;
};

export function SircFind({ transcript, input, onBottom, onClose }: FindProps) {
  const copy = useLocalizedCopy(sircCopy);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Result>({ matches: [], index: 0, reveal: false });
  const { matches, index } = result;
  const current = matches[index];
  const bottom = useEffectEvent(onBottom);

  useLayoutEffect(() => {
    input.current?.focus();
  }, [input]);

  useLayoutEffect(() => {
    const log = transcript.current;
    if (!log) return;
    setResult({ matches: query ? findMatches(log, query) : [], index: 0, reveal: true });
    if (!query) return;
    // History can grow at either end. Keep the same occurrence selected when it does.
    const observer = new MutationObserver(() => {
      const updated = findMatches(log, query);
      setResult(previous => {
        const at = previous.matches[previous.index];
        const next = updated.findIndex(hit => hit.row === at?.row && hit.start === at.start);
        // Background arrivals and history prepends must not steal scrollback or Ctrl+L.
        return { matches: updated, index: Math.max(0, next), reveal: false };
      });
    });
    observer.observe(log, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [transcript, query]);

  // Highlight without altering the user's selection or inserting nodes into the live log.
  useLayoutEffect(() => {
    const log = transcript.current;
    if (!log || !current) return;
    const range = matchRange(current);
    if (!range) return;
    CSS.highlights.set(highlightName, new Highlight(range));
    if (result.reveal) {
      const viewport = log.getBoundingClientRect();
      const hit = range.getBoundingClientRect();
      if (hit.top < viewport.top || hit.bottom > viewport.bottom) {
        log.scrollTop += hit.top - viewport.top - Math.max(0, (viewport.height - hit.height) / 2);
        bottom(log.scrollHeight - log.scrollTop - log.clientHeight < 8);
      }
    }
    return () => { CSS.highlights.delete(highlightName); };
  }, [transcript, current, result]);

  function move(direction: number) {
    setResult(previous => {
      const count = previous.matches.length;
      return count ? { ...previous, index: (previous.index + direction + count) % count, reveal: true } : previous;
    });
    input.current?.focus();
  }

  return <div className="sirc-find" role="search" aria-label={copy.find} onKeyDown={event => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Enter" && event.target === input.current) {
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    }
  }}>
    <Input ref={input} aria-label={copy.find} placeholder={copy.find} value={query} maxLength={4096}
      onChange={event => setQuery(event.target.value)} />
    <output aria-live="polite">{query && `${current ? index + 1 : 0} / ${matches.length}`}</output>
    <Button className="sirc-small" isIconOnly aria-label={copy.findPrevious}
      isDisabled={!current} onPress={() => move(-1)}><FontAwesomeIcon icon={faArrowUp} /></Button>
    <Button className="sirc-small" isIconOnly aria-label={copy.findNext}
      isDisabled={!current} onPress={() => move(1)}><FontAwesomeIcon icon={faArrowDown} /></Button>
    <Button className="sirc-small" isIconOnly aria-label={copy.closeFind}
      onPress={onClose}><FontAwesomeIcon icon={faXmark} /></Button>
  </div>;
}
