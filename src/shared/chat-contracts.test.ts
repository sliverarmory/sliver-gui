import { describe, expect, it } from "vitest";
import {
  parseChatChannelInput, parseChatConnectionInput, parseChatCreateChannelInput, parseChatHistoryInput,
  parseChatMarkReadInput, parseChatPageInput, parseChatSendInput, parseChatTarget,
  parseChatAwayInput, parseChatChannelChanges, parseChatMemberInput, parseChatPartChannelInput,
  parseChatPresenceInput, parseChatSearchInput, parseChatUpdateChannelInput,
} from "./chat-contracts.js";

const identity = { connectionEpoch: 2, connectionIncarnation: 3 };
const target = { operatorName: "Alice" };
const channelId = "11111111-1111-1111-1111-111111111111";

describe("chat IPC contracts", () => {
  it("keeps explicit clears and bounds channel, away, and member updates", () => {
    const changes = { topic: "", private: false, inviteOnly: false, moderated: true, topicRestricted: false, memberLimit: 0 };
    expect(parseChatUpdateChannelInput({ ...identity, channelId, changes })).toEqual({ ...identity, channelId, changes });
    expect(parseChatPartChannelInput({ ...identity, channelId, reason: "Done" })).toEqual({ ...identity, channelId, reason: "Done" });
    expect(parseChatAwayInput({ ...identity, message: "" })).toEqual({ ...identity, message: "" });
    expect(parseChatPresenceInput(identity)).toEqual(identity);
    expect(parseChatPresenceInput({ ...identity, operatorName: "Alice Exact" })).toMatchObject({ operatorName: "Alice Exact" });
    expect(parseChatMemberInput({ ...identity, channelId, action: "role", operatorName: "Alice Exact", role: 3 })).toMatchObject({ action: "role", role: 3 });
    for (const changes of [{}, { private: 0 }, { memberLimit: 1001 }, { memberLimit: -1 }, { memberLimit: 1.5 }, { topic: "🙂".repeat(129) }, { unknown: true }]) {
      expect(() => parseChatChannelChanges(changes)).toThrow();
    }
    for (const extra of [{ action: "rpc" }, { action: "role" }, { action: "role", role: 4 }, { action: "kick", role: 2 }, { action: "kick", reason: "x".repeat(513) }]) {
      expect(() => parseChatMemberInput({ ...identity, channelId, operatorName: "Alice", ...extra })).toThrow();
    }
    expect(() => parseChatAwayInput({ ...identity, message: "x\ntext" })).toThrow();
  });

  it("validates message kinds and exact search cursors and filters", () => {
    for (const kind of [0, 1, 2]) expect(parseChatSendInput({ ...identity, target, body: "Hello", kind }).kind).toBe(kind);
    for (const kind of [-1, 3, "1", true, null]) expect(() => parseChatSendInput({ ...identity, target, body: "Hello", kind })).toThrow();
    const input = { ...identity, query: "literal %_ text", target, actorName: "Alice Exact", afterTime: "1790000000000", beforeTime: "1798380000000", beforeId: "9007199254740993", limit: 200 };
    expect(parseChatSearchInput(input)).toEqual(input);
    for (const extra of [{ afterTime: "1798380000000", beforeTime: "1798380000000" }, { afterTime: "253402300800000" }, { beforeId: 9007199254740993 }, { query: "🙂".repeat(129) }, { target: {} }, { limit: 201 }, { arbitrary: true }]) {
      expect(() => parseChatSearchInput({ ...identity, query: "test", ...extra })).toThrow();
    }
  });
  it("preserves exact certificate names, Unicode messages and decimal cursors", () => {
    expect(parseChatSendInput({ ...identity, target, body: "\ufeffHello" }).body).toBe("\ufeffHello");
    expect(parseChatTarget({ operatorName: "Alice A" })).toEqual({ operatorName: "Alice A" });
    expect(parseChatSendInput({ ...identity, target, body: " Hello\n世界\t🙂 " }).body).toBe(" Hello\n世界\t🙂 ");
    expect(parseChatHistoryInput({ ...identity, target, beforeId: "9007199254740993", limit: 200 })).toMatchObject({ beforeId: "9007199254740993", limit: 200 });
    expect(parseChatMarkReadInput({ ...identity, target, throughId: "9223372036854775807" }).throughId).toBe("9223372036854775807");
  });

  it.each([
    { channelId, operatorName: "Alice" }, {}, { operatorName: "" }, { operatorName: "A\0B" },
    { operatorName: "x".repeat(129) }, { operatorName: "\ud800" }, { channelId: "random" },
    { channelId: "00000000-0000-0000-0000-000000000000" }, { operatorName: "Alice", sender: "Bob" },
  ])("rejects ambiguous or invalid conversation targets %j", input => {
    expect(() => parseChatTarget(input)).toThrow();
  });

  it.each(["", " ", "a".repeat(4097), "🙂".repeat(1025), "\ud800", "a\0b", "\u001b[31m"])("rejects invalid message text", body => {
    expect(() => parseChatSendInput({ ...identity, target, body })).toThrow();
  });

  it("validates exact input shape and connection identity before dispatch", () => {
    expect(() => parseChatSendInput({ ...identity, target, body: "Hello", actorName: "Bob" })).toThrow();
    expect(() => parseChatConnectionInput({ connectionEpoch: 0, connectionIncarnation: 1 })).toThrow();
    expect(() => parseChatConnectionInput({ connectionEpoch: 1.5, connectionIncarnation: 1 })).toThrow();
    expect(() => parseChatConnectionInput({ ...identity, method: "rpc" })).toThrow();
    expect(parseChatChannelInput({ ...identity, channelId })).toEqual({ ...identity, channelId });
  });

  it.each(["01", "-1", "1e5", "9223372036854775808", 1])("rejects invalid cursors %j", throughId => {
    expect(() => parseChatMarkReadInput({ ...identity, target, throughId })).toThrow();
  });

  it("enforces pagination and channel names", () => {
    expect(() => parseChatHistoryInput({ ...identity, target, afterId: "5", beforeId: "20" })).toThrow();
    for (const limit of [-1, 0, 201, 1.5, "50"]) expect(() => parseChatPageInput({ ...identity, limit })).toThrow();
    expect(parseChatPageInput({ ...identity, afterName: "#last", limit: 50 }, true)).toMatchObject({ afterName: "#last" });
    expect(() => parseChatPageInput({ ...identity, afterName: "#UPPER" }, true)).toThrow();
    expect(parseChatCreateChannelInput({ ...identity, name: "#Team", private: true })).toMatchObject({ name: "#Team", private: true });
    expect(() => parseChatCreateChannelInput({ ...identity, name: "missing-hash" })).toThrow();
    expect(() => parseChatCreateChannelInput({ ...identity, name: "#team", inviteOnly: "false" })).toThrow();
  });
});
