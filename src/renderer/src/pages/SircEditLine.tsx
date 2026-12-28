import { useId, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { TextArea } from "@heroui/react";
import { CHAT_MESSAGE_MAX_BYTES } from "../../../shared/chat-contracts";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { sircCopy } from "../i18n/sirc-copy";
import type { WindowSettings } from "./sirc-appearance";
import { completeChatInput } from "./sirc-format";
import type { useSircClient } from "./use-sirc-client";

interface CompletionCycle {
  original: string;
  cursor: number;
  offset: number;
  result: { value: string; cursor: number };
}

type Client = ReturnType<typeof useSircClient>;
type EditorClient = Pick<Client, "view" | "activeChannel" | "queryNames" | "channelNames" | "recentQueries" | "working" | "commandHistory" | "execute"> & {
  chat: Pick<Client["chat"], "key" | "ready" | "busy" | "draft" | "setDraft">;
};

export function SircEditLine({ client, input, onSubmitted, height, inactiveDraft }: {
  client: EditorClient;
  input: RefObject<HTMLTextAreaElement | null>;
  onSubmitted: () => void;
  height: WindowSettings["inputHeight"];
  inactiveDraft?: string | undefined;
}) {
  const copy = useLocalizedCopy(sircCopy);
  const { chat, commandHistory } = client;
  const inactive = inactiveDraft !== undefined;
  const draft = inactiveDraft ?? chat.draft;
  const warning = useId();
  const history = useRef<{ position: number; draft: string } | undefined>(undefined);
  const cycle = useRef<CompletionCycle | undefined>(undefined);
  // Only slash commands need extra space for the command and destination.
  const maxDraftBytes = CHAT_MESSAGE_MAX_BYTES + (draft.startsWith("/") ? 256 : 0);
  const draftBytes = new TextEncoder().encode(draft).byteLength;
  const tooLong = draftBytes > maxDraftBytes;
  const busy = client.working || chat.busy;

  useLayoutEffect(() => {
    history.current = undefined;
    cycle.current = undefined;
  }, [chat.key, client.view, inactive]);
  useLayoutEffect(() => {
    // Position the caret before the next key event, even on fast repeated Tabs.
    const result = cycle.current?.result;
    if (result?.value === draft) input.current?.setSelectionRange(result.cursor, result.cursor);
    else cycle.current = undefined;
  }, [draft, input]);

  async function submit(literal: boolean) {
    if (busy || tooLong || !chat.ready) return;
    if (await client.execute(chat.draft, literal)) {
      history.current = undefined;
      if (input.current) onSubmitted();
    }
  }

  function complete(element: HTMLTextAreaElement, reverse: boolean) {
    const { selectionStart, selectionEnd } = element;
    const previous = selectionStart === selectionEnd && cycle.current?.result.cursor === selectionEnd ? cycle.current : undefined;
    const original = previous?.original ?? chat.draft;
    const cursor = previous?.cursor ?? selectionEnd;
    const offset = previous ? previous.offset + (reverse ? -1 : 1) : reverse ? -1 : 0;
    const result = completeChatInput(original, cursor, {
      nicknames: [...(client.activeChannel?.members.map(member => member.operatorName) ?? []), ...client.queryNames],
      channels: client.channelNames,
      recentQueries: client.recentQueries,
    }, offset);
    if (!result || result.value === chat.draft) {
      cycle.current = undefined;
      return false;
    }
    cycle.current = { original, cursor, offset, result };
    history.current = undefined;
    chat.setDraft(result.value);
    return true;
  }

  function inputKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.metaKey || event.altKey) return;
    if (event.key === "Tab") {
      if (!event.ctrlKey && complete(event.currentTarget, event.shiftKey)) event.preventDefault();
      return;
    }
    if (event.key === "Shift") return;
    cycle.current = undefined;
    if (event.shiftKey) return;
    const current = history.current;
    if (event.key === "Enter") {
      event.preventDefault();
      void submit(event.ctrlKey);
    } else if (event.key === "ArrowUp" && commandHistory.length && (event.ctrlKey || current || event.currentTarget.selectionStart === 0)) {
      event.preventDefault();
      const position = Math.max(0, (current?.position ?? commandHistory.length) - 1);
      history.current = { position, draft: current?.draft ?? chat.draft };
      chat.setDraft(commandHistory[position]!);
    } else if (event.key === "ArrowDown" && current) {
      event.preventDefault();
      const position = current.position + 1;
      history.current = position < commandHistory.length ? { ...current, position } : undefined;
      chat.setDraft(commandHistory[position] ?? current.draft);
    }
  }

  return <div className="sirc-inputbar" data-height={height}>
    {tooLong && <div id={warning} className="sirc-error-line" role="alert">{copy.draftTooLong} ({draftBytes} / {maxDraftBytes} B)</div>}
    <TextArea ref={inactive ? null : input} readOnly={inactive} tabIndex={inactive ? -1 : 0}
      aria-label={copy.input} aria-description={copy.commandHint} aria-busy={busy}
      aria-invalid={tooLong} aria-describedby={tooLong ? warning : undefined}
      rows={height === "double" ? 2 : 1} value={draft} disabled={!chat.ready} spellCheck={false}
      onKeyDown={inactive ? undefined : inputKey} onBlur={() => { cycle.current = undefined; }}
      onPointerDown={() => { cycle.current = undefined; }}
      onChange={inactive ? undefined : event => {
        cycle.current = undefined;
        history.current = undefined;
        chat.setDraft(event.target.value);
      }} />
  </div>;
}
