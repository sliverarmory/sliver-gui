import { createContext, memo, useContext, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import type { BeaconSummary, TargetSummary } from "../../../shared/target-contracts";
import { ResponsiveTargetStatus } from "../components/ResponsiveTargetStatus";
import type { TargetsCopy } from "../i18n/targets-copy";
import { BeaconWorkspaceHeader } from "./BeaconWorkspaceHeader";
import { beaconCheckinTiming, formatTimestamp, targetStatus } from "./target-page-model";

const TargetCheckinClock = createContext<number | undefined>(undefined);
const TargetCheckinTimeZone = createContext<string | undefined>(undefined);
const StableTargetStatus = memo(ResponsiveTargetStatus);

function readCheckinClock() {
  return { nowMs: Date.now(), timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone };
}

/** One clock updates live cells without rebuilding the target table's collection. */
export function TargetCheckinClockProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [clock, setClock] = useState(readCheckinClock);
  useEffect(() => {
    if (!enabled) return;
    setClock(readCheckinClock());
    const timer = window.setInterval(() => setClock(readCheckinClock()), 1_000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return (
    <TargetCheckinClock value={clock.nowMs}>
      <TargetCheckinTimeZone value={clock.timeZone}>{children}</TargetCheckinTimeZone>
    </TargetCheckinClock>
  );
}

export function useTargetCheckinNow(): number {
  const nowMs = useContext(TargetCheckinClock);
  if (nowMs === undefined) throw new Error("Target check-in clock is unavailable");
  return nowMs;
}

export function useTargetCheckinTimeZone(): string {
  const timeZone = useContext(TargetCheckinTimeZone);
  if (timeZone === undefined) throw new Error("Target check-in timezone is unavailable");
  return timeZone;
}

export function TargetStatusCell({ target, copy }: { target: TargetSummary; copy: TargetsCopy }) {
  const status = targetStatus(target, useTargetCheckinNow(), copy);
  return <StableTargetStatus color={status.color} label={status.label} />;
}

export function BeaconCheckinCell({ beacon, language, copy }: { beacon: BeaconSummary; language: string; copy: TargetsCopy }) {
  const timing = beaconCheckinTiming(beacon, useTargetCheckinNow(), copy);
  const timeZone = useTargetCheckinTimeZone();
  const timestamp = useMemo(() => formatTimestamp(beacon.nextCheckinAt, language, copy.notReported),
    [beacon.nextCheckinAt, language, copy.notReported, timeZone]);
  return (
    <div className="text-xs tabular-nums">
      <p className={timing.status.color === "warning" ? "text-warning" : "text-foreground"}>{timing.countdown}</p>
      {timing.countdown !== copy.notReported ? <p className="mt-0.5 text-[11px] text-muted">{timestamp}</p> : null}
    </div>
  );
}

export function LiveBeaconWorkspaceHeader(props: Omit<ComponentProps<typeof BeaconWorkspaceHeader>, "nowMs">) {
  return <BeaconWorkspaceHeader {...props} nowMs={useTargetCheckinNow()} />;
}
