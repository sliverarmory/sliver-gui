import { useRef, useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SircEditLine } from "./SircEditLine";

function renderEditor(inactiveDraft?: string, recentQueries: string[] = []) {
  const execute = vi.fn().mockResolvedValue(true);
  const onSubmitted = vi.fn();
  function Editor({ conversation }: { conversation: string }) {
    const [draft, setDraft] = useState("");
    const input = useRef<HTMLTextAreaElement>(null);
    const client = {
      view: "chat" as const, commandHistory: ["history entry"], queryNames: ["Anna", "Alice Exact", "Anya", "Bob"],
      channelNames: ["#general", "#guides"], activeChannel: undefined, recentQueries,
      working: false, execute, chat: { key: conversation, ready: true, busy: false, draft, setDraft },
    };
    return <SircEditLine client={client} input={input} onSubmitted={onSubmitted} height="auto"
      inactiveDraft={conversation === "alice" ? inactiveDraft : undefined} />;
  }
  const { rerender } = render(<Editor conversation="alice" />);
  const input = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message or command" });
  input.focus();
  return { input, execute, onSubmitted, switchView: () => rerender(<Editor conversation="bob" />) };
}

afterEach(cleanup);

describe("sIRC edit line", () => {
  it("renders an inactive pane’s own draft without editing the active conversation", () => {
    const { input, execute, switchView } = renderEditor("é".repeat(2049));
    expect(input).toHaveAttribute("readonly");
    expect(input.tabIndex).toBe(-1);
    expect(screen.getByRole("alert")).toHaveTextContent("4098 / 4096 B");
    fireEvent.change(input, { target: { value: "ignored" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(execute).not.toHaveBeenCalled();
    switchView();
    expect(input).not.toHaveAttribute("readonly");
    expect(input.tabIndex).toBe(0);
    expect(input).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("cycles a quoted destination without consuming the rest of the message", async () => {
    const user = userEvent.setup();
    const { input } = renderEditor();
    fireEvent.change(input, { target: { value: "/msg A hello" } });
    input.setSelectionRange(6, 6);
    await user.tab();
    expect(input).toHaveValue('/msg "Alice Exact" hello');
    expect(input.selectionStart).toBe(18);
    await user.tab();
    expect(input).toHaveValue("/msg Anna hello");
    await user.tab({ shift: true });
    expect(input).toHaveValue('/msg "Alice Exact" hello');
    await user.tab({ shift: true });
    expect(input).toHaveValue("/msg Anya hello");
    await user.tab();
    expect(input).toHaveValue('/msg "Alice Exact" hello');
    expect(input).toHaveFocus();
  });

  it("leaves window switching, composition, and ordinary focus navigation to their handlers", () => {
    const { input, execute } = renderEditor();
    expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
    fireEvent.change(input, { target: { value: "A" } });
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) {
      expect(fireEvent.keyDown(input, { key: "Tab", ...modifier })).toBe(true);
    }
    expect(input).toHaveValue("A");
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(execute).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "no-match" } });
    expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
  });

  it("cycles recent private correspondents on an empty line and channels after #", async () => {
    const user = userEvent.setup();
    const { input } = renderEditor(undefined, ["Zoe", "Bob Exact"]);
    await user.tab();
    expect(input).toHaveValue("/msg Zoe ");
    await user.tab({ shift: true });
    expect(input).toHaveValue('/msg "Bob Exact" ');
    await user.clear(input);
    await user.keyboard("#g{Tab}");
    expect(input).toHaveValue("#general ");
    await user.tab();
    expect(input).toHaveValue("#guides ");
    await user.tab({ shift: true });
    expect(input).toHaveValue("#general ");
  });

  it("uses Ctrl+arrows for history from inside multiline drafts and Ctrl+Enter for literal input", () => {
    const { input, execute } = renderEditor();
    const draft = "part one\npart two";
    fireEvent.change(input, { target: { value: draft } });
    input.setSelectionRange(10, 10);
    expect(fireEvent.keyDown(input, { key: "ArrowUp" })).toBe(true);
    expect(fireEvent.keyDown(input, { key: "ArrowUp", ctrlKey: true })).toBe(false);
    expect(input).toHaveValue("history entry");
    fireEvent.keyDown(input, { key: "ArrowDown", ctrlKey: true });
    expect(input).toHaveValue(draft);
    fireEvent.change(input, { target: { value: "/help" } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(execute).toHaveBeenCalledExactlyOnceWith("/help", true);
  });

  it("abandons a completion after editing, moving the caret, or switching conversations", async () => {
    const user = userEvent.setup();
    const { input, switchView } = renderEditor();
    await user.keyboard("A{Tab}");
    expect(input).toHaveValue("Alice Exact: ");
    await user.keyboard("B{Tab}");
    expect(input).toHaveValue("Alice Exact: Bob ");
    await user.clear(input);
    await user.keyboard("A{Tab}{ArrowLeft}{ArrowRight}");
    expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
    await user.clear(input);
    await user.keyboard("A{Tab}");
    switchView();
    expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
  });

  it("restores unfinished drafts during history traversal and submits only valid input", async () => {
    const { input, execute, onSubmitted } = renderEditor();
    fireEvent.change(input, { target: { value: "draft" } });
    input.setSelectionRange(0, 0);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveValue("history entry");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveValue("draft");
    fireEvent.change(input, { target: { value: "é".repeat(2049) } });
    expect(screen.getByRole("alert")).toHaveTextContent("4098 / 4096 B");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(execute).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "edited draft" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledOnce());
  });
});
