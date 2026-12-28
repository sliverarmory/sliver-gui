import { createRef, useRef } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRendererTestEnvironment } from "../../../tests/renderer-test-helpers";
import { SircFind } from "./SircFind";
import { type TranscriptActions, useSircSelection, useSircTranscript } from "./use-sirc-transcript";

useRendererTestEnvironment();
const highlights = new Map<string, { range: Range }>();
const highlighted = () => highlights.get("sirc-find-current")?.range;

beforeEach(() => {
  vi.stubGlobal("CSS", { ...CSS, highlights });
  vi.stubGlobal("Highlight", class {
    constructor(readonly range: Range) {}
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => new DOMRect() });
});

afterEach(() => {
  cleanup();
  highlights.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
  Reflect.deleteProperty(Range.prototype, "getClientRects");
});

function mount() {
  const actions = createRef<TranscriptActions>();
  const refreshHistory = vi.fn().mockResolvedValue(undefined);
  const onBottom = vi.fn();
  function Demo({ active = true, older = false, status = false }) {
    const editor = useRef<HTMLTextAreaElement>(null);
    const client = {
      view: status ? "status" as const : "chat" as const, locallyCleared: false,
      chat: { loading: false, history: { events: [], hasMore: true }, refreshHistory },
    };
    const { transcript, findInput, finding, closeFind, bottom } = useSircTranscript(client, active, [], undefined, actions, onBottom);
    return <>
      <div ref={transcript} role="log" style={{ lineHeight: "18px" }}>
        <button>Load older messages</button>
        {older && <div>Earlier chat</div>}
        <div><span>{"<Bob> "}</span><span>Chat [1] chat</span></div>
        <p>CHAT [2]</p>
      </div>
      {active && finding && <SircFind transcript={transcript} input={findInput} onBottom={bottom}
        onClose={() => { closeFind(); editor.current?.focus(); }} />}
      <textarea ref={editor} defaultValue="draft" />
    </>;
  }
  const { rerender } = render(<Demo />);
  const log = screen.getByRole("log");
  const open = () => {
    act(() => actions.current!.openFind());
    return screen.getByRole<HTMLInputElement>("textbox", { name: "Find in window" });
  };
  return { actions, log, open, refreshHistory, onBottom, deactivate: () => rerender(<Demo active={false} />),
    prepend: () => rerender(<Demo older />), status: () => rerender(<Demo status />) };
}

describe("sIRC local Find", () => {
  it("finds literal phrases across spans and cycles occurrences in both directions, preserving draft and log", () => {
    const { log, open, refreshHistory } = mount();
    const input = open();
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "bob> chat [1]" } });
    expect(highlighted()?.toString()).toBe("Bob> Chat [1]");
    fireEvent.change(input, { target: { value: "chat" } });
    expect(screen.getByRole("status")).toHaveTextContent("1 / 3");
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(highlighted()?.toString()).toBe("CHAT");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(highlighted()?.toString()).toBe("Chat");
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(highlighted()?.toString()).toBe("chat");
    expect(open()).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(4);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(highlighted()).toBeUndefined();
    expect(screen.getByRole("log")).toBe(log);
    expect(screen.getByDisplayValue("draft")).toHaveFocus();
    expect(refreshHistory).not.toHaveBeenCalled();
  });

  it("skips controls, follows added status lines and removes highlights on deactivation", async () => {
    const { open, prepend, deactivate } = mount();
    const input = open();
    fireEvent.change(input, { target: { value: "older" } });
    expect(screen.getByRole("status")).toHaveTextContent("0 / 0");
    expect(screen.getByRole("button", { name: "Previous match" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "chat" } });
    fireEvent.keyDown(input, { key: "Enter" });
    prepend();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("3 / 4"));
    expect(highlighted()?.toString()).toBe("chat");
    deactivate();
    expect(highlighted()).toBeUndefined();
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("uses the configured line height for keyboard scrollback and only pages older chat history at the top", async () => {
    const { log, actions, refreshHistory, onBottom, status } = mount();
    Object.defineProperties(log, { scrollHeight: { value: 500 }, clientHeight: { value: 180 } });
    log.scrollTop = 320;
    act(() => actions.current!.scrollPage(-1, false));
    expect(log.scrollTop).toBe(158);
    expect(onBottom).toHaveBeenLastCalledWith(false);
    act(() => actions.current!.scrollPage(1, true));
    expect(log.scrollTop).toBe(176);
    expect(refreshHistory).not.toHaveBeenCalled();
    log.scrollTop = 0;
    await act(async () => actions.current!.scrollPage(-1, true));
    expect(refreshHistory).toHaveBeenCalledWith(true);
    status();
    act(() => actions.current!.scrollPage(-1, false));
    expect(refreshHistory).toHaveBeenCalledTimes(1);
  });
});

it("copies soft wraps only on Shift+selection, preserving explicit newlines", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value(this: Range) {
    const rect = (index: number) => new DOMRect(0, Math.floor(index / 4) * 16, 20, 16);
    return [rect(this.startOffset), rect(this.endOffset - 1)];
  } });
  function Demo() {
    const start = useSircSelection(true, vi.fn());
    return <div role="log" onMouseDown={start}>{"1234abcd\n567"}</div>;
  }
  try {
    render(<Demo />);
    const log = screen.getByRole("log");
    for (const shiftKey of [false, true]) {
      fireEvent.mouseDown(log);
      document.getSelection()!.setBaseAndExtent(log.firstChild!, 1, log.firstChild!, 11);
      fireEvent.mouseUp(log, { shiftKey });
    }
    expect(writeText.mock.calls).toEqual([["234abcd\n56"], ["234\nabcd\n56"]]);
  } finally {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});
