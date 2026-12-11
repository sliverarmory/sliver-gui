import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHECKIN_HISTORY_MS, checkinDeadline, checkinPhase, type OverviewCheckinTarget, useCheckinHistory } from "./use-checkin-history";

const now = Date.parse("2026-12-11T10:00:00Z");
const session: OverviewCheckinTarget = { id: "s", label: "Session", kind: "session", freshness: "current", status: "healthy" };
const beacon: OverviewCheckinTarget = { id: "b", label: "Beacon", kind: "beacon", freshness: "current", status: "healthy" };

describe("checkinDeadline", () => {
  it("only supplies a deadline for a current, scheduled beacon", () => {
    const scheduled = { ...beacon, nextCheckinMs: now + 10_000 };
    expect(checkinDeadline(scheduled)).toBe(scheduled.nextCheckinMs);
    expect(checkinDeadline({ ...scheduled, freshness: "stale" })).toBeUndefined();
    expect(checkinDeadline({ ...scheduled, freshness: "unknown" })).toBeUndefined();
    expect(checkinDeadline({ ...session, nextCheckinMs: now })).toBeUndefined();
    expect(checkinDeadline(beacon)).toBeUndefined();
    expect(checkinDeadline({ ...beacon, nextCheckinMs: NaN })).toBeUndefined();
  });
});

describe("checkinPhase", () => {
  it("uses the graph's current beacon status even between inventory updates", () => {
    for (const timing of [{}, { nextCheckinMs: now - 1 }, { nextCheckinMs: now + 1 }, { lastCheckinMs: now + 1 }]) {
      expect(checkinPhase({ ...beacon, ...timing }, now)).toBe("lock");
      expect(checkinPhase({ ...beacon, ...timing, status: "warning" }, now)).toBe("out");
      expect(checkinPhase({ ...beacon, ...timing, status: "unknown" }, now)).toBe("unknown");
    }
  });

  it("uses session liveness independently of last check-in age", () => {
    expect(checkinPhase(session, now)).toBe("live");
    expect(checkinPhase({ ...session, lastCheckinMs: now - 100 * CHECKIN_HISTORY_MS }, now)).toBe("live");
    expect(checkinPhase({ ...session, status: "inactive" }, now)).toBe("inactive");
    expect(checkinPhase({ ...session, status: "unknown" }, now)).toBe("unknown");
  });

  it("keeps session clock skew and stale inventory distinct from a current status", () => {
    expect(checkinPhase(session, Number.NaN)).toBe("unknown");
    expect(checkinPhase({ ...session, lastCheckinMs: now + 1 }, now)).toBe("skew");
    for (const sample of [session, beacon]) {
      expect(checkinPhase({ ...sample, freshness: "unknown" }, now)).toBe("unknown");
      expect(checkinPhase({ ...sample, freshness: "stale" }, now)).toBe("stale");
    }
    expect(checkinPhase({ ...beacon, freshness: "stale", status: "warning" }, now)).toBe("stale");
  });
});

describe("useCheckinHistory", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function observe(targets: readonly OverviewCheckinTarget[]) {
    return renderHook((rows) => useCheckinHistory(rows), { initialProps: targets });
  }

  it("records reported timestamps immediately and in order, deduplicates, and drops removed targets", () => {
    const old = now - 30_000;
    const initial = [{ ...session, lastCheckinMs: old }, { ...beacon, lastCheckinMs: now }];
    const { result, rerender } = observe(initial);
    expect(result.current.history.get("s")).toEqual([old]);
    expect(result.current.history.get("b")).toEqual([now]);

    vi.setSystemTime(now + 350);
    rerender([{ ...session, lastCheckinMs: now + 300 }]);
    expect(result.current.nowMs).toBe(now + 350);
    expect(result.current.history.has("b")).toBe(false);
    rerender([{ ...session, lastCheckinMs: now }]);
    rerender([{ ...session, lastCheckinMs: old, freshness: "stale" }]);
    expect(result.current.history.get("s")).toEqual([old, now, now + 300]);
    rerender([session, beacon]);
    expect(result.current.history.get("s")).toEqual([old, now, now + 300]);
    expect(result.current.history.has("b")).toBe(false);
    rerender([]);
    expect(result.current.history.size).toBe(0);
  });

  it("drops expired points and never turns an invalid or future report into a check-in on a tick", () => {
    const cutoff = now - CHECKIN_HISTORY_MS;
    const { result, rerender } = observe([{ ...session, lastCheckinMs: cutoff }]);
    expect(result.current.history.get("s")).toEqual([cutoff]);
    for (const value of [cutoff - 1, Number.NaN, Infinity, 0, now + 500]) {
      rerender([{ ...session, lastCheckinMs: value }]);
      expect(result.current.history.get("s")).toEqual([cutoff]);
    }
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(result.current.history.size).toBe(0);
    rerender([{ ...session, lastCheckinMs: now + 500, label: "Renamed" }]);
    expect(result.current.history.size).toBe(0);
  });

  it("shares one visible clock, catches up after a hidden window, and cleans up", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const { result, rerender, unmount } = observe([{ ...session, lastCheckinMs: now }, beacon]);
    expect(vi.getTimerCount()).toBe(0);
    const setVisible = (state: DocumentVisibilityState) => act(() => {
      visibility.mockReturnValue(state);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    setVisible("visible");
    setVisible("visible");
    expect(vi.getTimerCount()).toBe(1);
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(result.current.nowMs).toBe(now + 1_000);
    setVisible("hidden");
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(CHECKIN_HISTORY_MS); });
    expect(result.current.nowMs).toBe(now + 1_000);
    setVisible("visible");
    expect(result.current.nowMs).toBe(now + CHECKIN_HISTORY_MS + 1_000);
    expect(result.current.history.size).toBe(0);
    rerender([]);
    expect(vi.getTimerCount()).toBe(0);
    rerender([session, beacon]);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    setVisible("visible");
    expect(vi.getTimerCount()).toBe(0);
  });
});
