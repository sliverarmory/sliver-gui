import { useEffect, useId, useRef, useState } from "react";
import { EvaCountdownDigits } from "./seven-seg";
import "./styles/evangelion-sync.css";

export interface EvaOffsetStripRow {
  id: string;
  label: string;
  detail: string;
  timestamps: readonly number[];
  deadlineMs: number | undefined;
  state: "lock" | "out" | "neutral";
  tag: string;
  tagJp?: string;
  overdueSinceMs?: number;
}

export interface EvaOffsetStripsProps {
  rows: readonly EvaOffsetStripRow[];
  startMs: number;
  endMs: number;
  caption?: string | null;
  captionJp?: string | null;
  unit?: string | null;
  ariaLabel: string;
  nowLabel: string;
  countdownLabel: string;
  className?: string;
}

function elapsedLabel(ms: number, duration: number, numbers: Intl.NumberFormat): string {
  const [divisor, unit] = duration >= 3_600_000 ? [3_600_000, "h"] as const
    : duration > 60_000 ? [60_000, "min"] as const : [1_000, "s"] as const;
  return `−${numbers.format(ms / divisor)} ${unit}`;
}

// Peak positions are observations. The shoulders give each instantaneous event a
// readable shape without joining it to another sample or implying a measured amplitude.
function waveformPath(xs: number[], start: number, end: number, middle: number): string {
  const path = [`M${start} ${middle}`];
  for (const [index, x] of xs.entries()) {
    const before = xs[index - 1] ?? start;
    const after = xs[index + 1] ?? end;
    const left = Math.min(6, (x - before) / 2);
    const right = Math.min(6, (after - x) / 2);
    path.push(`H${(x - left).toFixed(2)}L${x.toFixed(2)} ${middle - 6}`,
      `L${(x + right / 2).toFixed(2)} ${middle + 3}L${(x + right).toFixed(2)} ${middle}`);
  }
  path.push(`H${end}`);
  return path.join(" ");
}

/** Eva's strip housing with one mark per observation and a separate known overdue span. */
export function EvaOffsetStrips({
  rows, startMs, endMs, caption, captionJp, unit, ariaLabel, nowLabel, countdownLabel, className,
}: EvaOffsetStripsProps): React.JSX.Element {
  const ref = useRef<SVGSVGElement>(null);
  const descriptionId = useId();
  const grainId = `${descriptionId}-grain`;
  const [availableWidth, setAvailableWidth] = useState(1000);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) {
        setAvailableWidth(Math.round(entry.contentRect.width));
      }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  // Keep the strip full width while capping how tall the artwork can grow on wide displays.
  const scale = 0.8 * Math.min(1.5, Math.max(1, availableWidth / 1000));
  const width = Math.max(240, availableWidth / scale);
  const compact = availableWidth < 560;
  const top = compact ? 35 : 20;
  const stripHeight = 26;
  const labelHeight = compact ? 22 : 0;
  const pitch = labelHeight + stripHeight + 7;
  const tagWidth = compact ? 91 : rows.some((row) => row.tagJp) ? 174 : 111;
  const tagX = width - tagWidth - 1;
  const valueX = tagX - 10;
  const x0 = compact ? 1 : Math.min(180, Math.round(width * 0.20));
  const x1 = compact ? width - 2 : valueX - 82;
  const labelWidth = compact ? valueX - 75 : x0 - 10;
  const axisY = top + rows.length * pitch;
  const duration = endMs - startMs;
  const validWindow = Number.isFinite(duration) && duration > 0;
  const xAt = (time: number) => x0 + (time - startMs) / duration * (x1 - x0);
  const axisFractions = compact ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
  const numbers = new Intl.NumberFormat(ref.current?.ownerDocument.documentElement.lang || undefined, {
    maximumFractionDigits: 2,
  });

  return (
    <svg ref={ref} className={["eu-sync-svg", "eu-sync-part", "eu-sync-strips", className].filter(Boolean).join(" ")}
      viewBox={`0 0 ${width} ${axisY + 18}`} data-compact={compact || undefined}
      role="img" aria-label={ariaLabel} aria-describedby={descriptionId}>
      <desc id={descriptionId}>{rows.map(({ detail }) => detail).join("\n")}</desc>
      <defs>
        <pattern id={grainId} patternUnits="userSpaceOnUse" width="32" height="8">
          <path className="eu-sync-grain-stroke" d="M0 4h4l2-1 3 1.6 4-.8 3 1 2-1.8 4 1.5 3-.8 3 .3h4" />
        </pattern>
      </defs>
      {caption && <text className="eu-sync-cap" x={0} y={12}>
        {caption}{captionJp && !compact ? <> <tspan className="eu-sync-cap-jp" lang="ja">{captionJp}</tspan></> : null}
      </text>}
      {unit && <text className="eu-sync-unit" x={compact ? 0 : width - 1} y={compact ? 28 : 12}
        textAnchor={compact ? "start" : "end"}>{unit}</text>}
      {rows.map((row, index) => {
        const rowY = top + index * pitch;
        const stripY = rowY + labelHeight;
        const middle = stripY + stripHeight / 2;
        const textY = compact ? rowY + 15 : middle + 5;
        const xs = validWindow ? row.timestamps.filter((time) => time >= startMs && time <= endMs)
          .map(xAt).sort((a, b) => a - b) : [];
        const marks = xs.map((x) => `M${x.toFixed(2)} ${middle - 6}v12`).join(" ");
        const overdue = row.overdueSinceMs;
        const showOverdue = validWindow && row.state === "out" && overdue !== undefined &&
          Number.isFinite(overdue) && overdue <= endMs;
        const tagY = compact ? rowY : stripY + 1;
        const tagHeight = compact ? 20 : stripHeight - 2;
        return (
          <g key={row.id} className="eu-sync-row" data-channel-id={row.id} data-state={row.state}>
            <title>{row.detail}</title>
            <foreignObject x={0} y={textY - 14} width={labelWidth} height={19}>
              <span className="eu-sync-lbl" dir="auto" title={row.detail}>{row.label}</span>
            </foreignObject>
            <rect className="eu-sync-strip" x={x0} y={stripY} width={x1 - x0} height={stripHeight} />
            <rect className="eu-sync-band" x={x0} y={middle - 6} width={x1 - x0} height={12} />
            <line className="eu-sync-zero" x1={x0} x2={x1} y1={middle} y2={middle} />
            <line className="eu-sync-edge" x1={x0} x2={x1} y1={middle - 6} y2={middle - 6} />
            <line className="eu-sync-edge" x1={x0} x2={x1} y1={middle + 6} y2={middle + 6} />
            {validWindow && <path className="eu-sync-waveform" data-sync-waveform="" aria-hidden="true"
              d={waveformPath(xs, x0, x1, middle)} />}
            {validWindow && row.state !== "neutral" && (
              <svg x={x0} y={middle - 4} width={x1 - x0} height={8} overflow="hidden" aria-hidden="true">
                <rect data-sync-wave-noise="" width={x1 - x0 + 32} height={8} fill={`url(#${grainId})`}
                  style={{ animationDuration: `${(32 * duration) / (x1 - x0)}ms` }} />
              </svg>
            )}
            {marks && <path className="eu-sync-hist" data-sync-hist-in="" d={marks} />}
            {showOverdue && <path className="eu-sync-hist" data-sync-hist-out="" data-out=""
              d={`M${xAt(Math.max(startMs, overdue)).toFixed(2)} ${middle + 9}H${x1}`} />}
            <line className="eu-sync-now" x1={x1} x2={x1} y1={stripY - 2} y2={stripY + stripHeight + 2} />
            <EvaCountdownDigits deadlineMs={row.deadlineMs} label={countdownLabel} description={row.detail}
              right={valueX} centerY={compact ? rowY + 10 : middle} />
            <g className="eu-sync-tag">
              <rect x={tagX} y={tagY} width={tagWidth} height={tagHeight} />
              <text x={tagX + 8} y={tagY + tagHeight / 2 + 4}>
                {row.tag}{row.tagJp && !compact ? <> <tspan className="eu-sync-tag-jp" lang="ja">{row.tagJp}</tspan></> : null}
              </text>
            </g>
          </g>
        );
      })}
      {validWindow && axisFractions.map((fraction) => {
        const x = x0 + (x1 - x0) * fraction;
        return <g key={fraction}>
          <line className="eu-sync-tick" x1={x} x2={x} y1={axisY} y2={axisY + 3} />
          <text className="eu-sync-num" data-zero={fraction === 1 || undefined} x={x} y={axisY + 14}
            textAnchor={fraction === 0 ? "start" : fraction === 1 ? "end" : "middle"}>
            {fraction === 1 ? nowLabel : elapsedLabel(duration * (1 - fraction), duration, numbers)}
          </text>
        </g>;
      })}
    </svg>
  );
}
