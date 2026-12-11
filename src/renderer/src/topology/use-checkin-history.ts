import { useEffect, useLayoutEffect, useReducer } from "react";

import type { TopologyFreshness, TopologyStatus } from "../../../shared/topology-contracts";

export const CHECKIN_HISTORY_MS = 60_000;

export interface OverviewCheckinTarget {
  id: string;
  kind: "beacon" | "session";
  label: string;
  freshness: TopologyFreshness;
  status: TopologyStatus;
  lastCheckinMs?: number;
  nextCheckinMs?: number;
}

function isTimestamp(value: number | undefined): value is number {
  return value !== undefined && value > 0 && Number.isFinite(new Date(value).getTime());
}

export function checkinDeadline(target: OverviewCheckinTarget): number | undefined {
  if (target.kind === "beacon" && target.freshness === "current" && isTimestamp(target.nextCheckinMs)) {
    return target.nextCheckinMs;
  }
  return undefined;
}

export function isOverdueBeacon(target: OverviewCheckinTarget): boolean {
  return target.kind === "beacon" && target.freshness === "current" && target.status === "warning";
}

export function checkinPhase(target: OverviewCheckinTarget, nowMs: number):
  "lock" | "out" | "live" | "inactive" | "unknown" | "stale" | "skew" {
  if (isOverdueBeacon(target)) return "out";
  if (target.freshness === "stale") return "stale";
  if (target.freshness !== "current") return "unknown";
  if (target.kind === "beacon") return target.status === "healthy" ? "lock" : "unknown";
  if (!isTimestamp(nowMs)) return "unknown";
  if (isTimestamp(target.lastCheckinMs) && target.lastCheckinMs > nowMs) return "skew";
  if (target.status === "healthy") return "live";
  if (target.status === "inactive") return "inactive";
  return "unknown";
}

interface HistoryState {
  nowMs: number;
  history: ReadonlyMap<string, readonly number[]>;
  reported: ReadonlyMap<string, number | undefined>;
}

interface HistoryUpdate {
  nowMs: number;
  targets?: readonly OverviewCheckinTarget[];
}

function updateHistory(state: HistoryState, { nowMs, targets }: HistoryUpdate): HistoryState {
  let reported = state.reported;
  if (targets) {
    const next = new Map(targets.map(({ id, lastCheckinMs }) => [id, isTimestamp(lastCheckinMs) ? lastCheckinMs : undefined]));
    if (next.size === reported.size && [...next].every(([id, value]) => reported.has(id) && reported.get(id) === value)) {
      return state;
    }
    reported = next;
  } else if (nowMs === state.nowMs) {
    return state;
  }

  const cutoff = nowMs - CHECKIN_HISTORY_MS;
  const history = new Map<string, readonly number[]>();
  for (const [id, timestamp] of reported) {
    const previous = state.history.get(id) ?? [];
    let points = previous;
    if (points.length && (points[0]! < cutoff || points[points.length - 1]! > nowMs)) {
      points = points.filter((point) => point >= cutoff && point <= nowMs);
    }
    // A future report remains unplotted when the local clock eventually passes it.
    if (timestamp !== undefined && timestamp !== state.reported.get(id) &&
      timestamp >= cutoff && timestamp <= nowMs && !points.includes(timestamp)) {
      points = [...points, timestamp].sort((a, b) => a - b);
    }
    if (points.length) history.set(id, points);
  }
  return { nowMs, reported, history };
}

function initialHistory(targets: readonly OverviewCheckinTarget[]): HistoryState {
  const nowMs = Date.now();
  return updateHistory({ nowMs, reported: new Map(), history: new Map() }, { nowMs, targets });
}

export function useCheckinHistory(targets: readonly OverviewCheckinTarget[]): Pick<HistoryState, "nowMs" | "history"> {
  const [state, dispatch] = useReducer(updateHistory, targets, initialHistory);
  useLayoutEffect(() => {
    dispatch({ nowMs: Date.now(), targets });
  }, [targets]);

  const hasTargets = targets.length > 0;
  useEffect(() => {
    if (!hasTargets) return;
    let timer: number | undefined;
    const tick = () => dispatch({ nowMs: Date.now() });
    function updateVisibility() {
      window.clearInterval(timer);
      if (document.visibilityState === "visible") {
        tick();
        timer = window.setInterval(tick, 1_000);
      }
    }
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, [hasTargets]);

  return { nowMs: state.nowMs, history: state.history };
}
