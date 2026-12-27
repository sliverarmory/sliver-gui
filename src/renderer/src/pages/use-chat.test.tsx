import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disconnectedSnapshot, type OperationResultWithValue, type SliverDesktopAPI } from "../../../shared/contracts";
import type { ChatChannel, ChatEvent, ChatHistory, ChatReadState } from "../../../shared/chat-contracts";
import { deferred } from "../../../tests/renderer-test-helpers";
import { conversationKey, mergeChatEvents } from "./chat-state";
import { useChat } from "./use-chat";

const CHANNEL_ID = "47e969b4-1aa6-44aa-b100-edf80f7e6413";

function connectedSnapshot() {
  const snapshot = disconnectedSnapshot();
  snapshot.connection = { status: "connected", managedServer: null, operator: "Alice", epoch: 7, incarnation: 3 };
  return snapshot;
}

function ok<T>(value: T): OperationResultWithValue<T> { return { ok: true, value }; }

function event(id: string, body = id): ChatEvent {
  return { id, body, type: 0, channelId: "", actorName: "Bob", targetName: "Alice", messageKind: 0, createdAt: "1798376400000", role: 0 };
}

function readState(lastReadId = "0"): ChatReadState {
  return { channelId: CHANNEL_ID, operatorName: "", lastReadId, unreadCount: "1", lastEventId: "9007199254740995" };
}

function channel(state = readState()): ChatChannel {
  return {
    id: CHANNEL_ID, name: "#general", topic: "", private: false, inviteOnly: false,
    moderated: false, topicRestricted: false, memberLimit: 0, createdAt: "1798376400000",
    members: [{ operatorName: "Alice", joinedAt: "1798376400000", role: 0 }],
    lastEventId: state.lastEventId, readState: state,
  };
}

function channelMetadata(value = channel()): ChatChannel {
  const metadata = { ...value, members: [] };
  delete metadata.readState;
  return metadata;
}

function installAPI() {
  const api = {
    chatOpen: vi.fn<SliverDesktopAPI["chatOpen"]>().mockResolvedValue(ok({ notice: "", operatorName: "Alice" })),
    chatListChannels: vi.fn<SliverDesktopAPI["chatListChannels"]>().mockResolvedValue(ok({ channels: [], nextName: "" })),
    chatGetChannel: vi.fn<SliverDesktopAPI["chatGetChannel"]>().mockResolvedValue(ok(channel())),
    chatListDMs: vi.fn<SliverDesktopAPI["chatListDMs"]>().mockResolvedValue(ok({ conversations: [], nextName: "" })),
    chatHistory: vi.fn<SliverDesktopAPI["chatHistory"]>().mockResolvedValue(ok({ events: [], hasMore: false })),
    chatSend: vi.fn<SliverDesktopAPI["chatSend"]>().mockResolvedValue(ok(event("50", "Sent"))),
    chatMarkRead: vi.fn<SliverDesktopAPI["chatMarkRead"]>().mockResolvedValue(ok(readState("50"))),
  };
  Object.defineProperty(window, "sliver", { configurable: true, value: api });
  return api;
}

beforeEach(() => {
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "sliver");
});

describe("chat state", () => {
  it("orders and deduplicates 64-bit event IDs without rounding and excludes ephemeral events", () => {
    const previous = [event("9007199254740993", "Original"), event("9007199254740992")];
    const incoming = [event("9223372036854775807"), event("9007199254740993", "Updated"), event("0"), event("9007199254740994")];
    const merged = mergeChatEvents(previous, incoming);
    expect(merged.map(item => item.id)).toEqual(["9007199254740992", "9007199254740993", "9007199254740994", "9223372036854775807"]);
    expect(merged[1]?.body).toBe("Updated");
    expect(previous[0]?.body).toBe("Original");
    expect(conversationKey({ operatorName: "Alice" })).not.toBe(conversationKey({ operatorName: "alice" }));
    expect(conversationKey({ channelId: CHANNEL_ID })).not.toBe(conversationKey({ operatorName: CHANNEL_ID }));
  });
});

describe("useChat", () => {
  it("ignores a previous conversation's delayed history", async () => {
    const api = installAPI();
    const oldHistory = deferred<OperationResultWithValue<ChatHistory>>();
    api.chatHistory.mockImplementation(input => input.target.operatorName === "Bob"
      ? oldHistory.promise : Promise.resolve(ok({ events: [event("24", "Carol conversation")], hasMore: false })));
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(api.chatHistory).toHaveBeenCalledWith(expect.objectContaining({ target: { operatorName: "Bob" } })));
    act(() => result.current.setTarget({ operatorName: "Carol" }));
    await waitFor(() => expect(result.current.history.events.map(item => item.body)).toEqual(["Carol conversation"]));
    await act(async () => oldHistory.resolve(ok({ events: [event("19", "Bob conversation")], hasMore: false })));
    expect(result.current.history.events.map(item => item.body)).toEqual(["Carol conversation"]);
    expect(result.current.loading).toBe(false);
  });

  it("discards an in-flight history response after unmount without marking it read", async () => {
    const api = installAPI();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    const pending = deferred<OperationResultWithValue<ChatHistory>>();
    api.chatHistory.mockReturnValue(pending.promise);
    const { result, unmount } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(api.chatHistory).toHaveBeenCalledOnce());
    const catalogRequests = api.chatListChannels.mock.calls.length;
    unmount();
    await act(async () => pending.resolve(ok({ events: [event("51")], hasMore: false })));
    expect(api.chatMarkRead).not.toHaveBeenCalled();
    expect(api.chatListChannels).toHaveBeenCalledTimes(catalogRequests);
  });

  it("retains the message draft and surfaces a failed send", async () => {
    const api = installAPI();
    api.chatSend.mockResolvedValue({ ok: false, error: "Channel is moderated" });
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setDraft("Keep my message\nand line break"));
    await act(async () => result.current.send());
    expect(result.current.draft).toBe("Keep my message\nand line break");
    expect(result.current.error).toBe("Channel is moderated");
    expect(result.current.busy).toBe(false);
    expect(result.current.history.events).toEqual([]);
    expect(api.chatSend).toHaveBeenCalledWith({
      connectionEpoch: 7, connectionIncarnation: 3, target: { operatorName: "Bob" }, body: "Keep my message\nand line break",
    });
  });

  it("preserves edits made during a pending send and does not copy its reply into another conversation", async () => {
    const api = installAPI();
    const pending = deferred<OperationResultWithValue<ChatEvent>>();
    api.chatSend.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setDraft("First message"));
    let sending!: Promise<boolean>;
    act(() => { sending = result.current.send(); });
    act(() => result.current.setDraft("Next message"));
    act(() => result.current.setTarget({ operatorName: "Carol" }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setDraft("Carol draft"));
    await act(async () => { pending.resolve(ok(event("50", "First message"))); await sending; });
    expect(result.current.history.events).toEqual([]);
    expect(result.current.draft).toBe("Carol draft");
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    expect(result.current.draft).toBe("Next message");
  });

  it.each(["result", "rejection"])("keeps an acknowledged send successful when catalog refresh fails with a %s", async (failureMode) => {
    const api = installAPI();
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setDraft("Delivered once"));
    api.chatSend.mockResolvedValue(ok(event("50", "Delivered once")));
    if (failureMode === "result") api.chatListChannels.mockResolvedValue({ ok: false, error: "Catalog temporarily unavailable" });
    else api.chatListChannels.mockRejectedValue(new Error("Catalog temporarily unavailable"));

    let sent = false;
    await act(async () => { sent = await result.current.send(); });

    expect(sent).toBe(true);
    expect(result.current.draft).toBe("");
    expect(result.current.history.events.map(item => item.body)).toEqual(["Delivered once"]);
    expect(result.current.error).toBe("Message sent, but chat could not be refreshed: Catalog temporarily unavailable");
    expect(result.current.busy).toBe(false);
    expect(api.chatSend).toHaveBeenCalledOnce();
    await act(async () => { expect(await result.current.send()).toBe(false); });
    expect(api.chatSend).toHaveBeenCalledOnce();
  });

  it("advances a read cursor once and preserves history when read-state snapshots refresh", async () => {
    const api = installAPI();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    const lastId = "9007199254740995";
    let marked = false;
    api.chatListChannels.mockResolvedValue(ok({ channels: [channelMetadata()], nextName: "" }));
    api.chatGetChannel.mockImplementation(async () => ok(channel(readState(marked ? lastId : "0"))));
    api.chatHistory.mockImplementation(async () => ok({
      events: [event("9007199254740993"), event(lastId)], hasMore: false, readState: readState(marked ? lastId : "0"),
    }));
    api.chatMarkRead.mockImplementation(async () => { marked = true; return ok(readState(lastId)); });
    const { result, rerender } = renderHook(({ snapshot }) => useChat(snapshot), { initialProps: { snapshot: connectedSnapshot() } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ channelId: CHANNEL_ID }));
    await waitFor(() => expect(api.chatMarkRead).toHaveBeenCalledOnce());
    expect(api.chatMarkRead).toHaveBeenCalledWith({ connectionEpoch: 7, connectionIncarnation: 3, target: { channelId: CHANNEL_ID }, throughId: lastId });
    await waitFor(() => expect(result.current.channel?.readState?.lastReadId).toBe(lastId));
    const historyRequests = api.chatHistory.mock.calls.length;
    rerender({ snapshot: { ...connectedSnapshot(), chatRevision: 1 } });
    await waitFor(() => expect(api.chatHistory.mock.calls.length).toBeGreaterThan(historyRequests));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(api.chatMarkRead).toHaveBeenCalledOnce();
    expect(api.chatHistory).toHaveBeenCalledTimes(historyRequests + 1);
    expect(result.current.history.events.map(item => item.id)).toEqual(["9007199254740993", lastId]);
  });

  it("recovers every forward history page after an event gap while retaining older history", async () => {
    const api = installAPI();
    api.chatHistory.mockImplementation(async input => {
      if (input.beforeId) return ok({ events: [event("9007199254740989")], hasMore: false });
      if (input.afterId === "9007199254740991") return ok({ events: [event("9007199254740992"), event("9007199254740993")], hasMore: true });
      if (input.afterId === "9007199254740993") return ok({ events: [event("9007199254740994")], hasMore: false });
      return ok({ events: [event("9007199254740991")], hasMore: true });
    });
    const { result, rerender } = renderHook(({ snapshot }) => useChat(snapshot), { initialProps: { snapshot: connectedSnapshot() } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(result.current.history.events).toHaveLength(1));
    await act(async () => result.current.refreshHistory(true));
    expect(result.current.history.events.map(item => item.id)).toEqual(["9007199254740989", "9007199254740991"]);
    expect(result.current.history.hasMore).toBe(false);
    rerender({ snapshot: { ...connectedSnapshot(), chatRevision: 2 } });
    await waitFor(() => expect(result.current.history.events).toHaveLength(5));
    expect(result.current.history.events.map(item => item.id)).toEqual([
      "9007199254740989", "9007199254740991", "9007199254740992", "9007199254740993", "9007199254740994",
    ]);
    expect(result.current.history.hasMore).toBe(false);
    expect(api.chatHistory).toHaveBeenLastCalledWith(expect.objectContaining({ afterId: "9007199254740993" }));
    expect(api.chatHistory.mock.calls.every(([input]) => !input.beforeId || !input.afterId)).toBe(true);
  });

  it("stops recovery and reports a nonadvancing history cursor", async () => {
    const api = installAPI();
    api.chatHistory.mockImplementation(async input => ok({ events: [event("10")], hasMore: !!input.afterId }));
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(result.current.history.events).toHaveLength(1));
    await act(async () => result.current.refreshHistory());
    expect(result.current.error).toContain("repeated chat history cursor");
    expect(result.current.loading).toBe(false);
    expect(api.chatHistory).toHaveBeenCalledTimes(2);
    expect(result.current.history.events.map(item => item.id)).toEqual(["10"]);
  });

  it("recovers a gap preceding a send acknowledgment after history fails without acknowledging unseen messages", async () => {
    const api = installAPI();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    let failForward = true;
    api.chatHistory.mockImplementation(async input => {
      if (!input.afterId) return ok({ events: [event("10", "Already loaded")], hasMore: false });
      if (failForward) return { ok: false, error: "History temporarily unavailable" };
      return ok({ events: [event("11", "Previously missed"), event("12", "Also missed"), event("15", "My message")], hasMore: false });
    });
    api.chatSend.mockResolvedValue(ok(event("15", "My message")));
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(api.chatMarkRead).toHaveBeenCalledOnce());
    act(() => result.current.setDraft("My message"));
    await act(async () => result.current.send());
    expect(result.current.draft).toBe("");
    expect(result.current.error).toBe("History temporarily unavailable");
    expect(result.current.history.events.map(item => item.id)).toEqual(["10", "15"]);
    expect(api.chatMarkRead.mock.calls.map(([input]) => input.throughId)).toEqual(["10"]);
    failForward = false;
    await act(async () => result.current.refreshHistory());
    expect(api.chatHistory).toHaveBeenLastCalledWith(expect.objectContaining({ afterId: "10" }));
    expect(result.current.history.events.map(item => item.id)).toEqual(["10", "11", "12", "15"]);
    await waitFor(() => expect(api.chatMarkRead.mock.calls.map(([input]) => input.throughId)).toEqual(["10", "15"]));
  });

  it("marks incoming messages read only after the reader returns to the bottom", async () => {
    const api = installAPI();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    api.chatHistory.mockResolvedValue(ok({ events: [event("10")], hasMore: false }));
    const { result, rerender } = renderHook(({ snapshot }) => useChat(snapshot), { initialProps: { snapshot: connectedSnapshot() } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(api.chatMarkRead).toHaveBeenCalledOnce());
    act(() => result.current.setAtBottom(false));
    api.chatHistory.mockResolvedValue(ok({ events: [event("11")], hasMore: false }));
    rerender({ snapshot: { ...connectedSnapshot(), chatRevision: 1 } });
    await waitFor(() => expect(result.current.history.events).toHaveLength(2));
    expect(api.chatMarkRead).toHaveBeenCalledOnce();
    act(() => result.current.setAtBottom(true));
    await waitFor(() => expect(api.chatMarkRead).toHaveBeenCalledTimes(2));
    expect(api.chatMarkRead).toHaveBeenLastCalledWith(expect.objectContaining({ throughId: "11" }));
  });

  it("does not mark a conversation read while its view is hidden or covered by a dialog", async () => {
    const api = installAPI();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    api.chatHistory.mockResolvedValue(ok({ events: [event("10")], hasMore: false }));
    const { result, rerender } = renderHook(({ snapshot, readEnabled }) => useChat(snapshot, readEnabled), {
      initialProps: { snapshot: connectedSnapshot(), readEnabled: false },
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setTarget({ operatorName: "Bob" }));
    await waitFor(() => expect(result.current.history.events).toHaveLength(1));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(api.chatMarkRead).not.toHaveBeenCalled();

    rerender({ snapshot: connectedSnapshot(), readEnabled: true });
    await waitFor(() => expect(api.chatMarkRead).toHaveBeenCalledOnce());
    api.chatHistory.mockResolvedValue(ok({ events: [event("11")], hasMore: false }));
    rerender({ snapshot: { ...connectedSnapshot(), chatRevision: 1 }, readEnabled: false });
    await waitFor(() => expect(result.current.history.events).toHaveLength(2));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(api.chatMarkRead).toHaveBeenCalledOnce();

    rerender({ snapshot: { ...connectedSnapshot(), chatRevision: 1 }, readEnabled: true });
    await waitFor(() => expect(api.chatMarkRead).toHaveBeenCalledTimes(2));
    expect(api.chatMarkRead).toHaveBeenLastCalledWith(expect.objectContaining({ throughId: "11" }));
  });

  it("loads member and private read state from channel details when the listing contains only metadata", async () => {
    const api = installAPI();
    const joined = channel({ ...readState(), unreadCount: "9007199254740993" });
    const unjoined = channelMetadata({ ...channel(), id: "47e969b4-1aa6-44aa-b100-edf80f7e6414", name: "#public" });
    api.chatListChannels.mockResolvedValue(ok({ channels: [channelMetadata(joined), unjoined], nextName: "" }));
    api.chatGetChannel.mockImplementation(async input => ok(input.channelId === joined.id ? joined : unjoined));
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.channels).toEqual([joined, unjoined]);
    expect(api.chatGetChannel).toHaveBeenCalledWith({ connectionEpoch: 7, connectionIncarnation: 3, channelId: joined.id });
    act(() => result.current.setTarget({ channelId: joined.id }));
    expect(result.current.joined).toBe(true);
    expect(result.current.channel?.members[0]?.operatorName).toBe("Alice");
    expect(result.current.channel?.readState?.unreadCount).toBe("9007199254740993");
    await waitFor(() => expect(result.current.loading).toBe(false));
    const requests = api.chatHistory.mock.calls.length;
    act(() => result.current.setTarget({ channelId: unjoined.id }));
    expect(result.current.joined).toBe(false);
    expect(result.current.channel?.readState).toBeUndefined();
    expect(api.chatHistory).toHaveBeenCalledTimes(requests);
  });

  it("reports a failed channel detail request instead of presenting membership as unknown", async () => {
    const api = installAPI();
    api.chatListChannels.mockResolvedValue(ok({ channels: [channelMetadata()], nextName: "" }));
    api.chatGetChannel.mockResolvedValue({ ok: false, error: "Channel details are unavailable" });
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(result.current.error).toBe("Channel details are unavailable"));
    expect(result.current.ready).toBe(false);
    expect(result.current.channels).toEqual([]);
    expect(api.chatGetChannel).toHaveBeenCalledOnce();
    expect(api.chatHistory).not.toHaveBeenCalled();
  });

  it("limits concurrent channel detail requests while resolving the entire catalog", async () => {
    const api = installAPI();
    const channels = Array.from({ length: 9 }, (_, index) => ({
      ...channel(), id: "47e969b4-1aa6-44aa-b100-edf80f7e641" + index, name: "#channel-" + index,
    }));
    const requests = channels.map(() => deferred<OperationResultWithValue<ChatChannel>>());
    let active = 0;
    let maximum = 0;
    api.chatListChannels.mockResolvedValue(ok({ channels: channels.map(channelMetadata), nextName: "" }));
    api.chatGetChannel.mockImplementation(input => {
      active++;
      maximum = Math.max(active, maximum);
      const index = channels.findIndex(item => item.id === input.channelId);
      return requests[index]!.promise.finally(() => { active--; });
    });
    const { result } = renderHook(() => useChat(connectedSnapshot()));
    await waitFor(() => expect(api.chatGetChannel).toHaveBeenCalledTimes(4));
    expect(active).toBe(4);
    await act(async () => requests[0]!.resolve(ok(channels[0]!)));
    await waitFor(() => expect(api.chatGetChannel).toHaveBeenCalledTimes(5));
    expect(active).toBe(4);
    await act(async () => {
      requests.forEach((request, index) => request.resolve(ok(channels[index]!)));
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.channels).toEqual(channels);
    expect(maximum).toBe(4);
    expect(active).toBe(0);
  });
});
