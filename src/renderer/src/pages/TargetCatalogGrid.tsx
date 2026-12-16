import { memo, useCallback, useMemo, useRef, useState } from "react";
import { DataGrid, type DataGridProps, type DataGridSortDescriptor } from "@heroui-pro/react/data-grid";
import type { TargetSummary } from "../../../shared/target-contracts";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { TARGETS_COPY } from "../i18n/targets-copy";
import { targetRowKey, targetStatus } from "./target-page-model";
import { useTargetCheckinNow, useTargetCheckinTimeZone } from "./target-checkin-clock";

type TargetCatalogGridProps = Omit<DataGridProps<TargetSummary>, "sortDescriptor">;
const StableDataGrid = memo(function StableDataGrid(props: TargetCatalogGridProps) {
  return <DataGrid {...props} />;
});

export function TargetCatalogGrid(props: TargetCatalogGridProps) {
  const nowMs = useTargetCheckinNow();
  const timeZone = useTargetCheckinTimeZone();
  const latestNow = useRef(nowMs);
  latestNow.current = nowMs;
  const copy = useLocalizedCopy(TARGETS_COPY);
  const [statusSorted, setStatusSorted] = useState(props.defaultSortDescriptor?.column === "status");
  const onSortChange = useCallback((descriptor: DataGridSortDescriptor) => {
    setStatusSorted(descriptor.column === "status");
    props.onSortChange?.(descriptor);
  }, [props.onSortChange]);

  // HeroUI rebuilds every Collection item when columns change. Ordinary clock
  // ticks update only the live cells; refresh columns only when a Status sort
  // actually changes groups or the OS timezone changes displayed dates. Keep
  // HeroUI's uncontrolled sort and selection state.
  const statusLabelsKey = statusSorted
    ? JSON.stringify(props.data.map((target) => targetStatus(target, nowMs, copy).label))
    : null;
  const columns = useMemo(() => {
    const labels = statusLabelsKey === null ? undefined : JSON.parse(statusLabelsKey) as string[];
    const statuses = labels && new Map(props.data.map((target, index) => [targetRowKey(target), labels[index]!]));
    return props.columns.map((column) => column.id !== "status" ? column : {
      ...column,
      sortFn: (left: TargetSummary, right: TargetSummary) => {
        const label = (target: TargetSummary) => statuses?.get(targetRowKey(target))
          ?? targetStatus(target, latestNow.current, copy).label;
        return label(left).localeCompare(label(right));
      },
    });
  }, [props.columns, props.data, copy, statusLabelsKey, timeZone]);

  return <StableDataGrid {...props} columns={columns} onSortChange={onSortChange} />;
}
