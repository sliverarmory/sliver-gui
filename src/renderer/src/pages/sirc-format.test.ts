import { describe, expect, it } from "vitest";
import type { ChatEvent } from "../../../shared/chat-contracts";
import { completeChatInput, eventText, nickColor } from "./sirc-format";

function event(overrides: Partial<ChatEvent> = {}): ChatEvent {
  return { id: "9007199254740993", type: 0, channelId: "channel", actorName: "Alice Exact", targetName: "Bob", body: "hello <script>&", messageKind: 0, createdAt: "1798376400000", role: 0, ...overrides };
}
describe("sIRC event formatting", () => {
  it("distinguishes ordinary text, notices, and actions while keeping original text literal", () => {
    expect(eventText(event())).toBe("<Alice Exact> hello <script>&");
    expect(eventText(event({ messageKind: 1 }))).toBe("-Alice Exact- hello <script>&");
    expect(eventText(event({ messageKind: 2 }))).toBe("* Alice Exact hello <script>&");
  });
  it("renders membership, moderation, and away events distinctly", () => {
    expect(eventText(event({ type: 1 }))).toBe("* Alice Exact has joined the channel");
    expect(eventText(event({ type: 2, body: "" }))).toBe("* Alice Exact has left");
    expect(eventText(event({ type: 5, role: 3 }))).toBe("* Alice Exact changed Bob's role to owner");
    expect(eventText(event({ type: 7, body: "reason" }))).toBe("* Bob was kicked by Alice Exact (reason)");
    expect(eventText(event({ type: 9 }))).toBe("* Alice Exact removed the ban on Bob");
    expect(eventText(event({ type: 10, body: "Lunch" }))).toBe("* Alice Exact is away: Lunch");
    expect(eventText(event({ type: 10, body: "" }))).toBe("* Alice Exact is back");
    expect(eventText(event({ type: 99, body: "Future event" }))).toBe("* Alice Exact: Future event");
  });
  it("assigns stable palette indices for case-sensitive and Unicode certificate names", () => {
    for (const name of ["Alice", "alice", "Alice Exact", "世界🙂", ""]) {
      expect(nickColor(name)).toBe(nickColor(name));
      expect(nickColor(name)).toBeGreaterThanOrEqual(0);
      expect(nickColor(name)).toBeLessThan(8);
    }
  });
});

describe("chat completion", () => {
  it("matches without changing exact certificate case and adds the first-word address separator", () => {
    expect(completeChatInput("al", 2, { nicknames: ["Alina", "Alice Exact", "Bob"] })).toEqual({ value: "Alice Exact: ", cursor: 13 });
    expect(completeChatInput("al", 2, { nicknames: ["Alina", "Alice Exact", "Bob"] }, -1)).toEqual({ value: "Alina: ", cursor: 7 });
    expect(completeChatInput("hello AL", 8, { nicknames: ["Alice"] })).toEqual({ value: "hello Alice ", cursor: 12 });
  });
  it("wraps in both directions, deduplicates exact matches, and keeps existing whitespace", () => {
    const names = ["Ava", "Alice", "Ava", "Ann", "Bob"];
    expect([-4, -3, -2, -1, 0, 1, 2, 3].map(offset => completeChatInput("A hello", 1, { nicknames: names }, offset)?.value)).toEqual([
      "Ava: hello", "Alice: hello", "Ann: hello", "Ava: hello", "Alice: hello", "Ann: hello", "Ava: hello", "Alice: hello",
    ]);
    expect(completeChatInput("/msg Al hello", 7, { nicknames: ["Alice Exact"] })).toEqual({ value: '/msg "Alice Exact" hello', cursor: 18 });
  });
  it("preserves text after the cursor and leaves unknown prefixes and command names alone", () => {
    expect(completeChatInput("Al!", 2, { nicknames: ["Alice"] })).toEqual({ value: "Alice: !", cursor: 7 });
    expect(completeChatInput("/qu", 3, { nicknames: ["query"] })).toBeUndefined();
    expect(completeChatInput("", 0, { nicknames: ["Alice"] })).toBeUndefined();
    expect(completeChatInput("Zo", 2, { nicknames: ["Alice"] })).toBeUndefined();
  });
  it("quotes multiword operator names in command destinations so their identity stays intact", () => {
    expect(completeChatInput("/msg Al", 7, { nicknames: ["Alice Exact"] })).toEqual({ value: '/msg "Alice Exact" ', cursor: 19 });
    expect(completeChatInput("/query Al", 9, { nicknames: ["Alice Exact"] })).toEqual({ value: '/query "Alice Exact" ', cursor: 21 });
  });
  it("completes channel references independently from nicknames and leaves suffixes intact", () => {
    const targets = { nicknames: ["#guest"], channels: ["#guides", "#general", "#general"] };
    expect(completeChatInput("#G", 2, targets)).toEqual({ value: "#general ", cursor: 9 });
    expect(completeChatInput("/msg #g hi", 7, targets, -1)).toEqual({ value: "/msg #guides hi", cursor: 12 });
    expect(completeChatInput("#guest", 6, targets)).toBeUndefined();
  });
  it("keeps the recent query order and quotes ambiguous names only on an empty line", () => {
    const targets = { nicknames: [], recentQueries: ["Zoe", "'Ava", "Bob Exact"] };
    expect(completeChatInput("", 0, targets)?.value).toBe("/msg Zoe ");
    expect(completeChatInput("", 0, targets, 1)?.value).toBe("/msg \"'Ava\" ");
    expect(completeChatInput("", 0, targets, -1)?.value).toBe('/msg "Bob Exact" ');
    expect(completeChatInput("hello ", 6, targets)).toBeUndefined();
  });
});
