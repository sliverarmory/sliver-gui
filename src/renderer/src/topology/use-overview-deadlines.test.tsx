import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TopologyDocument, TopologyNode } from "../../../shared/topology-contracts";
import { useOverviewDeadlines } from "./use-overview-deadlines";

const now = Date.parse("2026-12-11T10:00:00Z");
const at = (offset: number) => new Date(now + offset).toISOString();

function beacon(id: string, fields: Partial<TopologyNode> = {}): TopologyNode {
  return { id, kind: "beacon", role: "resource", label: id, icon: "generic", status: "healthy",
    statusLabel: "On time", freshness: "current", properties: [], ...fields };
}

function snapshot(...nodes: TopologyNode[]): TopologyDocument {
  return { schemaVersion: 1, scope: { id: "local", label: "Local", connected: true },
    updatedAt: at(-10), nodes, edges: [], notices: [] };
}

function observe(topology: TopologyDocument, enabled = true) {
  return renderHook((props) => useOverviewDeadlines(props.topology, props.enabled), { initialProps: { topology, enabled } });
}

describe("useOverviewDeadlines", () => {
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

  it("changes only due nodes at each distinct boundary with one timer", () => {
    const topology = snapshot(beacon("later", { nextCheckinAt: at(50) }),
      beacon("first", { nextCheckinAt: at(20) }), beacon("same", { nextCheckinAt: at(20) }));
    const { result, rerender } = observe(topology);
    expect(result.current).toBe(topology);
    expect(vi.getTimerCount()).toBe(1);
    act(() => { vi.advanceTimersByTime(19); });
    expect(result.current).toBe(topology);
    act(() => { vi.advanceTimersByTime(1); });
    const firstChange = result.current;
    expect(firstChange.nodes[0]).toBe(topology.nodes[0]);
    for (const index of [1, 2]) {
      expect(firstChange.nodes[index]).toEqual({ ...topology.nodes[index], status: "warning", statusLabel: "Overdue" });
      expect(topology.nodes[index]?.status).toBe("healthy");
    }
    expect(firstChange.edges).toBe(topology.edges);
    expect(vi.getTimerCount()).toBe(1);
    rerender({ topology, enabled: true });
    expect(result.current).toBe(firstChange);
    act(() => { vi.advanceTimersByTime(30); });
    expect(result.current.nodes[0]?.statusLabel).toBe("Overdue");
    expect(result.current.nodes[1]).toBe(firstChange.nodes[1]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("revalidates simultaneous expiries once and catches up when the view becomes visible", () => {
    const onExpired = vi.fn();
    const topology = snapshot(beacon("one", { nextCheckinAt: at(200) }), beacon("two", { nextCheckinAt: at(200) }));
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const { rerender } = renderHook((props) => useOverviewDeadlines(props.topology, props.enabled, onExpired),
      { initialProps: { topology, enabled: true } });
    act(() => { vi.advanceTimersByTime(201); });
    expect(onExpired).not.toHaveBeenCalled();
    act(() => {
      hidden.mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(onExpired).toHaveBeenCalledTimes(1);
    rerender({ topology: { ...topology }, enabled: true });
    expect(onExpired).toHaveBeenCalledTimes(1);
    const renewed = snapshot(beacon("one", { nextCheckinAt: at(300) }));
    rerender({ topology: renewed, enabled: false });
    act(() => { vi.advanceTimersByTime(100); });
    expect(onExpired).toHaveBeenCalledTimes(1);
    rerender({ topology: { ...renewed, scope: { ...renewed.scope, connected: false } }, enabled: true });
    expect(onExpired).toHaveBeenCalledTimes(1);
    rerender({ topology: renewed, enabled: true });
    expect(onExpired).toHaveBeenCalledTimes(2);
  });

  it("honors renewed and replaced snapshots immediately and leaves Classic unchanged", () => {
    const late = snapshot(beacon("one", { nextCheckinAt: at(-1) }));
    const renewed = snapshot(beacon("one", { nextCheckinAt: at(10) }));
    const { result, rerender } = observe(late, false);
    expect(result.current).toBe(late);
    rerender({ topology: late, enabled: true });
    expect(result.current.nodes[0]?.statusLabel).toBe("Overdue");
    rerender({ topology: renewed, enabled: true });
    expect(result.current).toBe(renewed);
    expect(vi.getTimerCount()).toBe(1);
    rerender({ topology: renewed, enabled: false });
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(11); });
    expect(result.current).toBe(renewed);
    rerender({ topology: renewed, enabled: true });
    expect(result.current.nodes[0]).toMatchObject({ status: "warning", nextCheckinAt: at(10) });
  });

  it("preserves stale, unknown, unscheduled and already-overdue inventory and session liveness", () => {
    const fields = { nextCheckinAt: at(-100) };
    const topology = snapshot(beacon("missing"), beacon("invalid", { nextCheckinAt: "invalid" }),
      beacon("epoch", { nextCheckinAt: new Date(0).toISOString() }),
      beacon("stale", { ...fields, freshness: "stale" }), beacon("unconfirmed", { ...fields, freshness: "unknown" }),
      beacon("unknown", { ...fields, status: "unknown" }), beacon("inactive", { ...fields, status: "inactive" }),
      beacon("session", { ...fields, kind: "session" }), beacon("group", { ...fields, role: "group" }),
      beacon("reported-overdue", { status: "warning", statusLabel: "Overdue", nextCheckinAt: at(900) }));
    const { result } = observe(topology);
    expect(result.current).toBe(topology);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reschedules long delays, catches up on visibility, and clears its timer on unmount", () => {
    const max = 2_147_483_647;
    const topology = snapshot(beacon("one", { nextCheckinAt: at(max + 12) }), beacon("two", { nextCheckinAt: at(max + 40) }));
    const visibility = vi.spyOn(document, "visibilityState", "get");
    const setVisible = (state: DocumentVisibilityState) => act(() => {
      visibility.mockReturnValue(state);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const { result, unmount } = observe(topology);
    act(() => { vi.advanceTimersByTime(max); });
    expect(result.current).toBe(topology);
    expect(vi.getTimerCount()).toBe(1);
    setVisible("hidden");
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(now + max + 21);
    setVisible("visible");
    expect(result.current.nodes[0]?.statusLabel).toBe("Overdue");
    expect(result.current.nodes[1]).toBe(topology.nodes[1]);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    setVisible("visible");
    expect(vi.getTimerCount()).toBe(0);
  });
});
