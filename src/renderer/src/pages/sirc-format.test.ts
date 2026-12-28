import { describe, expect, it } from "vitest";
import type { ChatEvent } from "../../../shared/chat-contracts";
import { completeNickname, eventText, nickColor } from "./sirc-format";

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

describe("nickname completion", () => {
  it("matches without changing exact certificate case and adds the first-word address separator", () => {
    expect(completeNickname("al", 2, ["Alina", "Alice Exact", "Bob"])).toEqual({ value: "Alice Exact: ", cursor: 13 });
    expect(completeNickname("al", 2, ["Alina", "Alice Exact", "Bob"], -1)).toEqual({ value: "Alina: ", cursor: 7 });
    expect(completeNickname("hello AL", 8, ["Alice"])).toEqual({ value: "hello Alice ", cursor: 12 });
  });
  it("wraps in both directions, deduplicates exact matches, and keeps existing whitespace", () => {
    const names = ["Ava", "Alice", "Ava", "Ann", "Bob"];
    expect([-4, -3, -2, -1, 0, 1, 2, 3].map(offset => completeNickname("A hello", 1, names, offset)?.value)).toEqual([
      "Ava: hello", "Alice: hello", "Ann: hello", "Ava: hello", "Alice: hello", "Ann: hello", "Ava: hello", "Alice: hello",
    ]);
    expect(completeNickname("/msg Al hello", 7, ["Alice Exact"])).toEqual({ value: '/msg "Alice Exact" hello', cursor: 18 });
  });
  it("preserves text after the cursor and leaves unknown prefixes and command names alone", () => {
    expect(completeNickname("Al!", 2, ["Alice"])).toEqual({ value: "Alice: !", cursor: 7 });
    expect(completeNickname("/qu", 3, ["query"])).toBeUndefined();
    expect(completeNickname("", 0, ["Alice"])).toBeUndefined();
    expect(completeNickname("Zo", 2, ["Alice"])).toBeUndefined();
  });
  it("quotes multiword operator names in command destinations so their identity stays intact", () => {
    expect(completeNickname("/msg Al", 7, ["Alice Exact"])).toEqual({ value: '/msg "Alice Exact" ', cursor: 19 });
    expect(completeNickname("/query Al", 9, ["Alice Exact"])).toEqual({ value: '/query "Alice Exact" ', cursor: 21 });
  });
});
