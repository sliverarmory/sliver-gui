"use client";

import "./styles/evangelion-meter.css";
import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
} from "@ui-sdk/react/progress";
import type { CSSProperties, ReactNode } from "react";

/** The colour a gauge draws in. Each theme maps it (Mono to greys only). */
export type EvaGaugeTone = "mint" | "amber" | "red" | "grey";
/** Track thickness. */
export type EvaGaugeSize = "sm" | "md" | "lg";

/** What `formatValue` receives after the value. */
export interface EvaGaugeValueDetails {
  min: number;
  max: number;
  /** Where the value sits between min and max, 0 to 100. */
  percent: number;
}

export interface EvaProgressProps {
  /** How far the task has come, between `min` and `max`. `null` is indeterminate. */
  value?: number | null;
  min?: number;
  max?: number;
  /** Text above the bar, left. Omit and nothing is reserved for it. */
  label?: ReactNode;
  /** Show the value above the bar, right. */
  showValue?: boolean;
  /** Replace the default "78%" readout. A string result is also read to screen readers. */
  formatValue?: (value: number, details: EvaGaugeValueDetails) => ReactNode;
  tone?: EvaGaugeTone;
  size?: EvaGaugeSize;
  /** Sweep an unknown-length bar (same as `value={null}`). */
  indeterminate?: boolean;
  /** Draw the framed box around the bar. */
  box?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Accessible name when there is no text `label`. */
  "aria-label"?: string;
}

export const cx = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" ");

export function gaugeValueLabel(
  formatValue: EvaProgressProps["formatValue"],
): ((value: number | null, d: { formatted: string; percent: number | null; min: number; max: number }) => string) | undefined {
  if (!formatValue) return undefined;
  return (value, d) => {
    if (value === null) return d.formatted;
    const out = formatValue(value, { min: d.min, max: d.max, percent: d.percent ?? 0 });
    return typeof out === "string" || typeof out === "number" ? String(out) : d.formatted;
  };
}

export function EvaProgress({
  value = null,
  min = 0,
  max = 100,
  label,
  showValue = false,
  formatValue,
  tone = "mint",
  size = "md",
  indeterminate = false,
  box = false,
  className,
  style,
  "aria-label": ariaLabel,
}: EvaProgressProps) {
  const v = indeterminate ? null : value;
  const hasLabel = label !== undefined && label !== null && label !== false;
  const head = hasLabel || showValue;
  const getValueLabel = gaugeValueLabel(formatValue);

  return (
    <Progress
      value={v}
      min={min}
      max={max}
      {...(getValueLabel ? { getValueLabel } : {})}
      aria-label={hasLabel ? undefined : (ariaLabel ?? "Progress")}
      className={cx("eu-progress eu-mtr", box && "eu-life-box eu-mtr-box", className)}
      style={style}
      data-tone={tone}
    >
      {head ? (
        <div className="eu-prog-head">
          {hasLabel ? <ProgressLabel className="eu-field-label">{label}</ProgressLabel> : null}
          {showValue ? (
            <ProgressValue className="eu-ctrl-val eu-mtr-val">
              {formatValue
                ? (s) =>
                    s.value === null
                      ? null
                      : formatValue(s.value, { min, max, percent: s.percent ?? 0 })
                : undefined}
            </ProgressValue>
          ) : null}
        </div>
      ) : null}
      <ProgressTrack className="eu-prog-track" data-size={size}>
        <ProgressIndicator className="eu-prog-fill eu-mtr-fill" />
      </ProgressTrack>
    </Progress>
  );
}
