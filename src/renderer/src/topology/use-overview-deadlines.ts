import { useEffect, useMemo, useReducer, useRef } from "react";

import type { TopologyDocument, TopologyNode } from "../../../shared/topology-contracts";

const MAX_TIMEOUT_MS = 2_147_483_647;

interface Deadline {
  at: number;
  index: number;
  overdueNode: TopologyNode;
}

function reportedDeadlines(topology: TopologyDocument): Deadline[] {
  const deadlines: Deadline[] = [];
  topology.nodes.forEach((node, index) => {
    if (node.role !== "resource" || node.kind !== "beacon" || node.freshness !== "current" ||
      node.status !== "healthy" || !node.nextCheckinAt) return;
    const at = Date.parse(node.nextCheckinAt);
    if (at > 0) deadlines.push({ at, index, overdueNode: { ...node, status: "warning", statusLabel: "Overdue" } });
  });
  return deadlines.sort((a, b) => a.at - b.at);
}

export function useOverviewDeadlines(topology: TopologyDocument, enabled: boolean, onExpired?: () => void): TopologyDocument {
  const deadlines = useMemo(() => enabled ? reportedDeadlines(topology) : [], [enabled, topology]);
  const lastNotified = useRef<{ scope: string; at: number } | null>(null);
  const { id: scope, connected } = topology.scope;
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  const now = Date.now();
  const nextIndex = deadlines.findIndex(({ at }) => at > now);
  const elapsed = nextIndex < 0 ? deadlines.length : nextIndex;
  const previous = deadlines[elapsed - 1]?.at;
  const next = deadlines[elapsed]?.at;

  useEffect(() => {
    if (previous === undefined && next === undefined) return;
    let timer: number | undefined;
    function sync() {
      window.clearTimeout(timer);
      if (document.visibilityState === "hidden") return;
      const wallTime = Date.now();
      if ((previous !== undefined && wallTime < previous) || (next !== undefined && wallTime >= next)) {
        refresh();
        return;
      }
      if (connected && onExpired && previous !== undefined &&
        (lastNotified.current?.scope !== scope || previous > lastNotified.current.at)) {
        lastNotified.current = { scope, at: previous };
        onExpired();
      }
      if (next !== undefined) {
        timer = window.setTimeout(sync, Math.min(next - wallTime, MAX_TIMEOUT_MS));
      }
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [previous, next, scope, connected, onExpired]);

  return useMemo(() => {
    if (!elapsed) return topology;
    const nodes = [...topology.nodes];
    for (const { index, overdueNode } of deadlines.slice(0, elapsed)) nodes[index] = overdueNode;
    return { ...topology, nodes };
  }, [deadlines, elapsed, topology]);
}
