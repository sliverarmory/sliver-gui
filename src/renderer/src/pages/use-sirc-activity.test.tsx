import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatChannel, ChatEvent, ChatReadState } from "../../../shared/chat-contracts";
import { useSircActivity } from "./use-sirc-activity";

const key = "channel:g";
const self = "Anne.C";
const first = "9007199254740992";
const second = "9007199254740993";
const third = "9007199254740994";

function event(id: string, body = "Hello", type = 0, actorName = "Bob"): ChatEvent {
  return { id, body, type, actorName, channelId: "g", targetName: "", messageKind: 0, createdAt: "0", role: 0 };
}

interface View {
  events: ChatEvent[];
  lastRead?: string;
  unread?: string;
  lastId?: string;
  bottom?: boolean;
  active?: string;
  catalog?: boolean;
  dialog?: boolean;
  cleared?: string;
}

function useView({ events, lastRead = first, unread = "0", lastId = events.at(-1)?.id ?? lastRead,
  bottom = true, active = key, catalog = true, dialog = false, cleared }: View) {
  const readState: ChatReadState = { channelId: "g", operatorName: "", lastReadId: lastRead, lastEventId: lastId, unreadCount: unread };
  const channel: ChatChannel = {
    id: "g", name: "#general", topic: "", private: false, inviteOnly: false, moderated: false,
    topicRestricted: false, memberLimit: 0, createdAt: "0", members: [], lastEventId: lastId, readState,
  };
  const inBackground = active === "dm:Bob";
  const dm = { operatorName: "Bob", lastEventId: second, readState: { ...readState, channelId: "", operatorName: "Bob", lastEventId: second, lastReadId: first, unreadCount: "1" } };
  return useSircActivity({
    view: "chat", dialog: dialog ? "options" : undefined, clearThrough: cleared ? { [key]: cleared } : {},
    chat: {
      key: inBackground ? active : key, self, channels: catalog ? [channel] : [], dms: [dm],
      history: inBackground ? { events: [], hasMore: false } : { events, readState, hasMore: false },
    },
  }, bottom, new Map([[key, events]]), active);
}

function renderView(initialProps: View) {
  return renderHook(useView, { initialProps });
}

beforeEach(() => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("sIRC window activity", () => {
  it("omits a startup marker without a prior read point and ignores arrivals at the live edge", () => {
    const { result, rerender } = renderView({ events: [event(first)], lastRead: "0", unread: "1" });
    expect(result.current.markerAfter(key)).toBeUndefined();
    expect(result.current.activity("dm:Bob")).toBe("mention");
    rerender({ events: [event(second)], lastRead: first, unread: "1" });
    expect(result.current.activity(key)).toBeUndefined();
    expect(result.current.markerAfter(key)).toBeUndefined();
  });

  it("retains an exact read boundary through acknowledgment and earlier page loads", () => {
    const { result, rerender } = renderView({ events: [event(third)], unread: "2", catalog: false });
    expect(result.current.markerAfter(key)).toBe(first);
    expect(result.current.markerId(key, [event(third)])).toBe(third);
    const events = [event(first), event(second), event(third)];
    rerender({ events, lastRead: third });
    expect(result.current.markerAfter(key)).toBe(first);
    expect(result.current.markerId(key, events)).toBe(second);
    rerender({ events, lastRead: third, cleared: third });
    expect(result.current.markerAfter(key)).toBeUndefined();
  });

  it("tracks events, unread messages and literal whole-name highlights in inactive panes", () => {
    const inactive = { active: "dm:Bob" };
    const { result, rerender } = renderView({ ...inactive, events: [event(first)] });
    rerender({ ...inactive, events: [], lastId: second });
    expect(result.current.activity(key)).toBe("event");
    expect(result.current.markerAfter(key)).toBeUndefined();
    rerender({ ...inactive, events: [event(second, "Anne.C", 1)], unread: "1", lastId: third });
    expect(result.current.activity(key)).toBe("message");
    rerender({ ...inactive, events: [event(second, "", 1), event(third, "Anne.Carl, AnneXC, myAnne.C")], unread: "1" });
    expect(result.current.activity(key)).toBe("message");
    const events = [event(second, "", 1), event(third, "Hey @anne.c!")];
    rerender({ ...inactive, events, unread: "1" });
    expect(result.current.activity(key)).toBe("mention");
    expect(result.current.markerId(key, events)).toBe(third);
    rerender({ events, unread: "1" });
    expect(result.current.activity(key)).toBeUndefined();
    expect(result.current.markerId(key, events)).toBe(third);
  });

  it("ignores a preexisting catalog position and resolves provisional events once history loads", () => {
    const inactive = { active: "dm:Bob", lastRead: "0" };
    const { result, rerender } = renderView({ ...inactive, events: [], lastId: first });
    expect(result.current.activity(key)).toBeUndefined();
    rerender({ ...inactive, events: [], lastId: second });
    expect(result.current.activity(key)).toBe("event");
    rerender({ ...inactive, events: [event(second, "echo", 0, self)] });
    expect(result.current.activity(key)).toBeUndefined();
    expect(result.current.markerAfter(key)).toBeUndefined();
  });

  it("keeps inactive window activity when the workspace acknowledges its messages", () => {
    const inactive = { active: "dm:Bob" };
    const { result, rerender } = renderView({ ...inactive, events: [event(first)] });
    rerender({ ...inactive, events: [event(second)], lastRead: second });
    expect(result.current.activity(key)).toBe("message");
    rerender({ ...inactive, events: [event(third, "Hello Anne.C")], lastRead: third });
    expect(result.current.activity(key)).toBe("mention");
    expect(result.current.markerAfter(key)).toBe(first);
    rerender({ events: [event(third)], lastRead: third });
    expect(result.current.activity(key)).toBeUndefined();
    expect(result.current.markerAfter(key)).toBe(first);
  });

  it("moves the marker on the next unseen batch and skips own messages", () => {
    const { result, rerender } = renderView({ events: [event(first)] });
    rerender({ events: [event(second)], bottom: false, unread: "1" });
    expect(result.current.markerAfter(key)).toBe(first);
    rerender({ events: [event(second)], lastRead: second });
    rerender({ events: [event(third, "self", 0, self)], bottom: false, lastRead: second });
    expect(result.current.activity(key)).toBeUndefined();
    expect(result.current.markerAfter(key)).toBe(first);
    const events = [event(third, "self", 0, self), event("9223372036854775807")];
    rerender({ events, bottom: false, lastRead: second, unread: "1" });
    expect(result.current.markerAfter(key)).toBe(second);
    expect(result.current.markerId(key, events)).toBe("9223372036854775807");
  });

  it.each([{ dialog: true }, { active: "" }])("defers reading while obscured by %o", blocked => {
    const { result, rerender } = renderView({ events: [event(first)] });
    rerender({ events: [event(second)], ...blocked, unread: "1" });
    expect(result.current.activity(key)).toBe("message");
    rerender({ events: [event(second)], unread: "1" });
    expect(result.current.activity(key)).toBeUndefined();
    expect(result.current.markerAfter(key)).toBe(first);
  });

  it("responds to native focus and visibility separately", () => {
    const { result, rerender } = renderView({ events: [event(first)] });
    const focus = vi.mocked(document.hasFocus).mockReturnValue(false);
    act(() => { window.dispatchEvent(new Event("blur")); });
    rerender({ events: [event(second)], unread: "1" });
    expect(result.current.activity(key)).toBe("message");
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    focus.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(result.current.activity(key)).toBe("message");
    visibility.mockReturnValue("visible");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(result.current.activity(key)).toBeUndefined();
    expect(result.current.markerAfter(key)).toBe(first);
  });
});
