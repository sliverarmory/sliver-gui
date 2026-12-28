import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disconnectedSnapshot, type OperationResultWithValue, type SliverDesktopAPI } from "../../../shared/contracts";
import type { ChatChannel, ChatEvent, ChatSearchResults } from "../../../shared/chat-contracts";
import { deferred } from "../../../tests/renderer-test-helpers";
import { useSircClient } from "./use-sirc-client";

const CHANNEL_ID = "47e969b4-1aa6-44aa-b100-edf80f7e6413";
const identity = { connectionEpoch: 7, connectionIncarnation: 3 };
function ok<T>(value: T): OperationResultWithValue<T> { return { ok: true, value }; }
function channel(): ChatChannel {
  return {
    id: CHANNEL_ID, name: "#general", topic: "Welcome", private: false, inviteOnly: false, moderated: false, topicRestricted: true,
    memberLimit: 0, createdAt: "1798376400000", lastEventId: "0", members: [{ operatorName: "Alice", role: 0, joinedAt: "1798376400000" }],
    readState: { channelId: CHANNEL_ID, operatorName: "", lastReadId: "0", unreadCount: "0", lastEventId: "0" },
  };
}
function event(id = "9007199254740993", body = "Sent"): ChatEvent {
  return { id, body, type: 0, channelId: CHANNEL_ID, actorName: "Alice", targetName: "", messageKind: 0, createdAt: "1798376400000", role: 0 };
}
function connectedSnapshot() {
  const snapshot = disconnectedSnapshot();
  snapshot.connection = { status: "connected", managedServer: null, operator: "Alice", epoch: 7, incarnation: 3 };
  return snapshot;
}
function installAPI() {
  const api = {
    chatOpen: vi.fn<SliverDesktopAPI["chatOpen"]>().mockResolvedValue(ok({ notice: "", operatorName: "Alice", defaultChannel: channel() })),
    chatListChannels: vi.fn<SliverDesktopAPI["chatListChannels"]>().mockResolvedValue(ok({ channels: [channel()], nextName: "" })),
    chatGetChannel: vi.fn<SliverDesktopAPI["chatGetChannel"]>().mockResolvedValue(ok(channel())),
    chatListDMs: vi.fn<SliverDesktopAPI["chatListDMs"]>().mockResolvedValue(ok({ conversations: [], nextName: "" })),
    chatHistory: vi.fn<SliverDesktopAPI["chatHistory"]>().mockResolvedValue(ok({ events: [], hasMore: false })),
    chatSend: vi.fn<SliverDesktopAPI["chatSend"]>().mockResolvedValue(ok(event())),
    chatMarkRead: vi.fn<SliverDesktopAPI["chatMarkRead"]>().mockResolvedValue(ok(channel().readState!)),
    chatGetPresence: vi.fn<SliverDesktopAPI["chatGetPresence"]>().mockResolvedValue(ok({ operatorName: "Alice", online: true, awayMessage: "" })),
    chatUpdateChannel: vi.fn<SliverDesktopAPI["chatUpdateChannel"]>().mockResolvedValue(ok(channel())),
    chatMember: vi.fn<SliverDesktopAPI["chatMember"]>().mockResolvedValue(ok(null)),
    chatPartChannel: vi.fn<SliverDesktopAPI["chatPartChannel"]>().mockResolvedValue(ok(null)),
    chatSetAway: vi.fn<SliverDesktopAPI["chatSetAway"]>().mockResolvedValue(ok({ operatorName: "Alice", online: true, awayMessage: "Lunch" })),
    chatListBans: vi.fn<SliverDesktopAPI["chatListBans"]>().mockResolvedValue(ok({ bans: [] })),
    chatSearch: vi.fn<SliverDesktopAPI["chatSearch"]>().mockResolvedValue(ok({ events: [], hasMore: false, nextBeforeId: "0" })),
    chatJoinChannel: vi.fn<SliverDesktopAPI["chatJoinChannel"]>().mockResolvedValue(ok(channel())),
    chatCreateChannel: vi.fn<SliverDesktopAPI["chatCreateChannel"]>().mockResolvedValue(ok(channel())),
  };
  Object.defineProperty(window, "sliver", { configurable: true, value: api });
  return api;
}
async function mountedClient() {
  const hook = renderHook(() => useSircClient(connectedSnapshot()));
  await waitFor(() => expect(hook.result.current.chat.ready).toBe(true));
  await waitFor(() => expect(hook.result.current.chat.loading).toBe(false));
  return hook;
}
beforeEach(() => {
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); Reflect.deleteProperty(window, "sliver"); });

describe("sIRC command controller", () => {
  it("isolates successful history in channels, private conversations and utility views", async () => {
    const api = installAPI();
    const { result } = await mountedClient();
    await act(async () => { await result.current.execute("channel line"); });
    await act(async () => result.current.choose({ operatorName: "Bob" }));
    expect(result.current.commandHistory).toEqual([]);
    api.chatSend.mockResolvedValue(ok({ ...event(), channelId: "", targetName: "Bob", body: "private line" }));
    await act(async () => { await result.current.execute("private line"); });
    expect(result.current.commandHistory).toEqual(["private line"]);
    const views = [["status", "/who"], ["list", "/help"], ["search", "/clear"]] as const;
    for (const [view, command] of views) {
      act(() => result.current.setView(view));
      expect(result.current.commandHistory).toEqual([]);
      await act(async () => { await result.current.execute(command); });
    }
    for (const [view, command] of views) {
      act(() => result.current.setView(view));
      expect(result.current.commandHistory).toEqual([command]);
    }
    await act(async () => result.current.choose({ channelId: CHANNEL_ID }));
    expect(result.current.commandHistory).toEqual(["channel line"]);
  });

  it.each(["status", "list", "search"] as const)("requires an explicit channel outside chat in %s", async view => {
    const api = installAPI();
    const { result } = await mountedClient();
    expect(result.current.activeChannel?.name).toBe("#general");
    act(() => result.current.setView(view));
    expect(result.current.activeChannel).toBeUndefined();
    for (const raw of ["/part", "/topic changed", "/voice Bob", "/lastlog words"]) {
      await act(async () => { expect(await result.current.execute(raw)).toBe(false); });
    }
    expect(api.chatPartChannel).not.toHaveBeenCalled();
    expect(api.chatUpdateChannel).not.toHaveBeenCalled();
    expect(api.chatMember).not.toHaveBeenCalled();
    expect(api.chatSearch).not.toHaveBeenCalled();
    await act(async () => { expect(await result.current.execute("/names #general")).toBe(true); });
    expect(result.current.view).toBe(view);
  });

  it("escapes literal slash text in recall history without changing the sent message", async () => {
    const api = installAPI();
    const { result } = await mountedClient();
    act(() => result.current.chat.setDraft("/part"));
    await act(async () => { expect(await result.current.execute(undefined, true)).toBe(true); });
    expect(api.chatPartChannel).not.toHaveBeenCalled();
    expect(api.chatSend).toHaveBeenCalledExactlyOnceWith({ ...identity, target: { channelId: CHANNEL_ID }, kind: 0, body: "/part" });
    expect(result.current.chat.draft).toBe("");
    expect(result.current.commandHistory).toEqual(["//part"]);
  });

  it("closes an inactive conversation or utility without changing selection or leaving a channel", async () => {
    const api = installAPI();
    const { result } = await mountedClient();
    act(() => result.current.setView("list"));
    await act(async () => result.current.choose({ operatorName: "Bob" }));
    act(() => result.current.chat.setDraft("Keep typing"));
    act(() => result.current.closeConversation("list"));
    act(() => result.current.closeConversation("channel:" + CHANNEL_ID));
    expect(result.current.utilities).toEqual([]);
    expect(result.current.windows.map(item => item.name)).toEqual(["Bob"]);
    expect(result.current.chat.target).toEqual({ operatorName: "Bob" });
    expect(result.current.chat.draft).toBe("Keep typing");
    expect(api.chatPartChannel).not.toHaveBeenCalled();
  });

  it("leaves the new active pane untouched when a previous channel departure finishes", async () => {
    const api = installAPI();
    const pending = deferred<OperationResultWithValue<null>>();
    api.chatPartChannel.mockReturnValue(pending.promise);
    const { result } = await mountedClient();
    let leaving!: Promise<boolean>;
    act(() => { leaving = result.current.execute("/part"); });
    await act(async () => result.current.choose({ operatorName: "Bob" }));
    act(() => result.current.chat.setDraft("Private draft"));
    await act(async () => { pending.resolve(ok(null)); await leaving; });
    expect(result.current.view).toBe("chat");
    expect(result.current.chat.target).toEqual({ operatorName: "Bob" });
    expect(result.current.chat.draft).toBe("Private draft");
    expect(result.current.commandHistory).toEqual([]);
  });

  it("orders private completions by exact latest event ID and includes favorite channels even when closed", async () => {
    const api = installAPI();
    api.chatListDMs.mockResolvedValue(ok({ conversations: [
      { operatorName: "Bob", lastEventId: "9007199254740992" },
      { operatorName: "Zoe", lastEventId: "9007199254740993" },
      { operatorName: "#ambiguous", lastEventId: "9007199254740994" },
      { operatorName: "Empty", lastEventId: "0" },
    ], nextName: "" }));
    const { result } = await mountedClient();
    expect(result.current.recentQueries).toEqual(["Zoe", "Bob"]);
    expect(result.current.channelNames).toEqual(["#general"]);
    act(() => result.current.closeConversation());
    expect(result.current.channelNames).toEqual([]);
    act(() => result.current.setFavorites([CHANNEL_ID]));
    expect(result.current.channelNames).toEqual(["#general"]);
  });

  it("clears only status output when a channel is open beside Status", async () => {
    const api = installAPI();
    api.chatHistory.mockResolvedValue(ok({ events: [event()], hasMore: false }));
    const { result } = await mountedClient();
    act(() => result.current.setView("status"));
    await act(async () => { await result.current.execute("/clear"); });
    expect(result.current.statusLines).toHaveLength(0);
    expect(result.current.events).toEqual([event()]);
  });

  it("dispatches notices, actions, and exact-name DMs while clearing only successful submitted drafts", async () => {
    const api = installAPI();
    const { result } = await mountedClient();
    for (const [raw, target, body, kind] of [
      ["/me waves", { channelId: CHANNEL_ID }, "waves", 2],
      ["/notice #general heads up", { channelId: CHANNEL_ID }, "heads up", 1],
      ['/msg "Bob Exact" hello  there', { operatorName: "Bob Exact" }, "hello  there", 0],
    ] as const) {
      act(() => result.current.chat.setDraft(raw));
      await act(async () => { expect(await result.current.execute()).toBe(true); });
      expect(api.chatSend).toHaveBeenLastCalledWith({ ...identity, target, body, kind });
      expect(result.current.chat.draft).toBe("");
      expect(result.current.commandHistory.at(-1)).toBe(raw);
    }
    expect(result.current.chat.target).toEqual({ channelId: CHANNEL_ID });
    expect(result.current.lines.some(line => line.text.includes("→ Bob Exact: hello  there"))).toBe(true);
  });

  it("preserves an unrelated draft when an explicit send command is executed", async () => {
    const api = installAPI();
    const { result } = await mountedClient();
    act(() => result.current.chat.setDraft("Keep this unfinished message"));
    await act(async () => { expect(await result.current.execute("/me waves")).toBe(true); });
    expect(api.chatSend).toHaveBeenCalledWith({ ...identity, target: { channelId: CHANNEL_ID }, body: "waves", kind: 2 });
    expect(result.current.chat.draft).toBe("Keep this unfinished message");
  });

  it("keeps an acknowledged send successful when refreshing the catalog fails", async () => {
    const api = installAPI();
    const { result } = await mountedClient();
    api.chatListChannels.mockResolvedValue({ ok: false, error: "Catalog temporarily unavailable" });
    act(() => result.current.chat.setDraft("Already delivered"));
    await act(async () => { expect(await result.current.execute()).toBe(true); });
    expect(api.chatSend).toHaveBeenCalledOnce();
    expect(result.current.chat.draft).toBe("");
    expect(result.current.chat.error).toBe("Message sent, but chat could not be refreshed: Catalog temporarily unavailable");
  });

  it("keeps failed commands and failed sends in the composer", async () => {
    const api = installAPI();
    api.chatUpdateChannel.mockResolvedValue({ ok: false, error: "Only channel operators may set modes" });
    api.chatSend.mockResolvedValue({ ok: false, error: "Channel is moderated" });
    const { result } = await mountedClient();
    for (const [raw, error] of [
      ["/mode +m", "Only channel operators may set modes"],
      ["/me not permitted", "Channel is moderated"],
      ["/unsupported", "Unknown command /unsupported. Type /help for supported commands."],
    ] as const) {
      act(() => result.current.chat.setDraft(raw));
      await act(async () => { expect(await result.current.execute()).toBe(false); });
      expect(result.current.chat.draft).toBe(raw);
      expect(result.current.chat.error).toBe(error);
      expect(result.current.commandHistory).not.toContain(raw);
      expect(result.current.working).toBe(false);
    }
    expect(result.current.lines.some(line => line.error && line.text.includes("Only channel operators may set modes"))).toBe(true);
  });

  it("leaves mode and member authorization to the server using the connection identity", async () => {
    const api = installAPI();
    const { result } = await mountedClient();
    // Alice is a regular member in the hydrated catalog. The server decides authority.
    expect(result.current.chat.channel?.members[0]?.role).toBe(0);
    await act(async () => { expect(await result.current.execute("/mode #general -iml")).toBe(true); });
    expect(api.chatUpdateChannel).toHaveBeenCalledExactlyOnceWith({ ...identity, channelId: CHANNEL_ID, changes: { inviteOnly: false, moderated: false, memberLimit: 0 } });
    await act(async () => { expect(await result.current.execute('/mode #general +q "Bob Exact"')).toBe(true); });
    expect(api.chatMember).toHaveBeenCalledExactlyOnceWith({ ...identity, channelId: CHANNEL_ID, operatorName: "Bob Exact", action: "role", role: 3, reason: "" });
    api.chatMember.mockResolvedValue({ ok: false, error: "Only the owner can transfer ownership" });
    act(() => result.current.chat.setDraft('/owner "Carol Exact"'));
    await act(async () => { expect(await result.current.execute()).toBe(false); });
    expect(result.current.chat.error).toBe("Only the owner can transfer ownership");
    expect(result.current.chat.draft).toBe('/owner "Carol Exact"');
  });

  it("preserves drafts and later edits when a command finishes after changing conversations", async () => {
    const api = installAPI();
    const pending = deferred<OperationResultWithValue<ChatChannel>>();
    api.chatUpdateChannel.mockReturnValue(pending.promise);
    const { result } = await mountedClient();
    act(() => result.current.chat.setDraft("/topic new topic"));
    let operation!: Promise<boolean>;
    act(() => { operation = result.current.execute(); });
    act(() => result.current.chat.setDraft("Next channel message"));
    act(() => result.current.choose({ operatorName: "Bob" }));
    act(() => result.current.chat.setDraft("Bob draft"));
    await act(async () => { pending.resolve(ok(channel())); await operation; });
    expect(result.current.chat.target).toEqual({ operatorName: "Bob" });
    expect(result.current.chat.draft).toBe("Bob draft");
    expect(result.current.commandHistory).toEqual([]);
    act(() => result.current.choose({ channelId: CHANNEL_ID }));
    expect(result.current.chat.draft).toBe("Next channel message");
    expect(result.current.commandHistory).toEqual(["/topic new topic"]);
  });

  it("keeps a conversation draft separate from the status composer", async () => {
    installAPI();
    const { result } = await mountedClient();
    act(() => result.current.chat.setDraft("Channel draft"));
    act(() => result.current.setView("status"));
    act(() => result.current.chat.setDraft("/who"));
    act(() => result.current.choose({ channelId: CHANNEL_ID }));
    expect(result.current.chat.draft).toBe("Channel draft");
  });

  it.each(["conversation", "status"] as const)("quarantines a delayed search after navigation to %s", async navigation => {
    const api = installAPI();
    const pending = deferred<OperationResultWithValue<ChatSearchResults>>();
    api.chatSearch.mockReturnValue(pending.promise);
    const { result } = await mountedClient();
    let searching!: Promise<void>;
    act(() => { searching = result.current.searchMessages("old conversation", false); });
    expect(api.chatSearch).toHaveBeenCalledExactlyOnceWith({ ...identity, query: "old conversation", target: { channelId: CHANNEL_ID }, limit: 50 });
    act(() => navigation === "conversation" ? result.current.choose({ operatorName: "Bob" }) : result.current.setView("status"));
    await act(async () => { pending.resolve(ok({ events: [event("9007199254740993", "Stale result")], hasMore: false, nextBeforeId: "0" })); await searching; });
    expect(result.current.view).toBe(navigation === "conversation" ? "chat" : "status");
    expect(result.current.search).toBeUndefined();
    if (navigation === "conversation") expect(result.current.chat.target).toEqual({ operatorName: "Bob" });
  });

  it("paginates literal search with exact cursors and deduplicates repeated boundary events", async () => {
    const api = installAPI();
    api.chatSearch.mockResolvedValueOnce(ok({ events: [event("9007199254740995")], hasMore: true, nextBeforeId: "9007199254740995" }))
      .mockResolvedValueOnce(ok({ events: [event("9007199254740995"), event("9007199254740993")], hasMore: false, nextBeforeId: "9007199254740993" }));
    const { result } = await mountedClient();
    await act(async () => result.current.searchMessages("literal %_", true));
    await act(async () => result.current.searchMessages("literal %_", true, true));
    expect(api.chatSearch).toHaveBeenLastCalledWith({ ...identity, query: "literal %_", beforeId: "9007199254740995", limit: 50 });
    expect(result.current.search?.result.events.map(item => item.id)).toEqual(["9007199254740995", "9007199254740993"]);
  });

  it("suppresses duplicate command submission while the first request is pending", async () => {
    const api = installAPI();
    const pending = deferred<OperationResultWithValue<ChatChannel>>();
    api.chatUpdateChannel.mockReturnValue(pending.promise);
    const { result } = await mountedClient();
    let first!: Promise<boolean>;
    act(() => { first = result.current.execute("/topic first"); });
    await act(async () => { expect(await result.current.execute("/topic second")).toBe(false); });
    expect(api.chatUpdateChannel).toHaveBeenCalledOnce();
    await act(async () => { pending.resolve(ok(channel())); await first; });
    expect(result.current.working).toBe(false);
  });
});
