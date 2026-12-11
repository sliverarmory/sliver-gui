import { useMemo, useState } from "react";
import type { TopologyNode } from "../../../shared/topology-contracts";
import { Button } from "../eva/controls";
import { EvaOffsetStrips, type EvaOffsetStripRow } from "../eva/upstream/offset-strips";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { CHECKIN_HISTORY_COPY } from "../i18n/checkin-history-copy";
import { TARGETS_COPY } from "../i18n/targets-copy";
import { CHECKIN_HISTORY_MS, checkinDeadline, checkinPhase, isOverdueBeacon, useCheckinHistory, type OverviewCheckinTarget } from "./use-checkin-history";

const ROWS_PER_PAGE = 3;

function checkinTargets(nodes: readonly TopologyNode[]): OverviewCheckinTarget[] {
  const targets: OverviewCheckinTarget[] = [];
  for (const node of nodes) {
    if (node.kind !== "beacon" && node.kind !== "session") continue;
    const last = Date.parse(node.lastCheckinAt ?? "");
    const next = Date.parse(node.nextCheckinAt ?? "");
    targets.push({
      id: node.id, kind: node.kind, label: node.label, freshness: node.freshness, status: node.status,
      ...(Number.isFinite(last) ? { lastCheckinMs: last } : {}),
      ...(Number.isFinite(next) ? { nextCheckinMs: next } : {}),
    });
  }
  return targets;
}

export function OverviewCheckinStrips({ nodes, visibleNodes, groups }: {
  nodes: readonly TopologyNode[];
  visibleNodes: readonly TopologyNode[];
  groups: ReadonlyMap<string, readonly TopologyNode[]>;
}) {
  const language = useApplicationLanguage();
  const copy = useLocalizedCopy(CHECKIN_HISTORY_COPY);
  const inventory = useLocalizedCopy(TARGETS_COPY);
  const targets = useMemo(() => checkinTargets(nodes), [nodes]);
  const { nowMs, history } = useCheckinHistory(targets);
  const visible = useMemo(() => {
    const ids = new Set(visibleNodes.flatMap((node) => groups.get(node.id)?.map((member) => member.id) ?? [node.id]));
    return targets.filter((target) => ids.has(target.id)).sort((a, b) => {
      const overdueFirst = Number(isOverdueBeacon(b)) - Number(isOverdueBeacon(a));
      return overdueFirst || a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label, language) || a.id.localeCompare(b.id);
    });
  }, [targets, visibleNodes, groups, language]);
  const [requestedPage, setPage] = useState(0);
  const pages = Math.ceil(visible.length / ROWS_PER_PAGE);
  const page = Math.max(0, Math.min(requestedPage, pages - 1));
  const formats = useMemo(() => ({
    time: new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
    date: new Intl.DateTimeFormat(language, { dateStyle: "medium" }),
  }), [language]);
  const fullTime = (ms: number | undefined) => ms === undefined
    ? inventory.notReported : `${formats.date.format(ms)} ${formats.time.format(ms)}`;
  const rows = visible.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE).map((target): EvaOffsetStripRow => {
    const phase = checkinPhase(target, nowMs);
    const label = `${inventory[target.kind]} · ${target.label}`;
    const detail = [label, `${inventory.lastCheckin} · ${fullTime(target.lastCheckinMs)}`];
    if (target.kind === "beacon") {
      detail.push(`${inventory.nextCheckin} · ${fullTime(target.nextCheckinMs)}`);
    }
    const tag = copy[phase].toLocaleUpperCase(language);
    detail.push(tag);
    return {
      id: target.id, label, detail: detail.join("\n"), timestamps: history.get(target.id) ?? [],
      deadlineMs: checkinDeadline(target),
      state: phase === "out" ? "out" : phase === "lock" || phase === "live" ? "lock" : "neutral",
      tag,
      ...(language === "en" && phase === "lock" ? { tagJp: "同期" } : {}),
      ...(language === "en" && phase === "out" ? { tagJp: "位相逸脱" } : {}),
      ...(phase === "out" && target.nextCheckinMs !== undefined ? { overdueSinceMs: target.nextCheckinMs } : {}),
    };
  });

  return <section className="overview-checkins" aria-label={copy.title}>
    {rows.length ? <EvaOffsetStrips rows={rows} startMs={nowMs - CHECKIN_HISTORY_MS} endMs={nowMs}
      caption={copy.title.toLocaleUpperCase(language)} unit={copy.window.toLocaleUpperCase(language)}
      {...(language === "ja" ? {} : { captionJp: CHECKIN_HISTORY_COPY.ja.title })}
      nowLabel={copy.now.toLocaleUpperCase(language)} countdownLabel={copy.timeRemaining} ariaLabel={copy.title} />
      : <div className="overview-checkins__empty"><strong>{copy.title}</strong><span>{copy.empty}</span></div>}
    {pages > 1 && <div className="overview-checkins__pages">
      <Button size="sm" variant="ghost" isIconOnly aria-label={copy.previous} isDisabled={page === 0}
        onPress={() => setPage(page - 1)}>‹</Button>
      <span>{page + 1} / {pages}</span>
      <Button size="sm" variant="ghost" isIconOnly aria-label={copy.next} isDisabled={page + 1 >= pages}
        onPress={() => setPage(page + 1)}>›</Button>
    </div>}
  </section>;
}
