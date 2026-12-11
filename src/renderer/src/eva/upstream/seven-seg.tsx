import { memo, useLayoutEffect, useRef, useState } from "react";
import { formatEvaCountdown } from "./countdown-format";

/**
 * Custom beveled 7-segment display modeled after the Evangelion
 * Active Time Remaining (活動限界まで) countdown numerals.
 */

const DIGIT_MAP: Record<string, number> = {
  "0": 0b0111111,
  "1": 0b0000110,
  "2": 0b1011011,
  "3": 0b1001111,
  "4": 0b1100110,
  "5": 0b1101101,
  "6": 0b1111101,
  "7": 0b0000111,
  "8": 0b1111111,
  "9": 0b1101111,
  "-": 0b1000000,
  " ": 0b0000000,
};

const SEG_POLYS: string[] = [
  "8,2 48,2 40,14 16,14",
  "51,5 54,10 54,46 47,49 41,42 42,16",
  "47,51 54,54 54,90 51,95 42,84 41,58",
  "16,86 40,86 48,98 8,98",
  "9,51 15,58 14,84 5,95 2,90 2,54",
  "5,5 14,16 15,42 9,49 2,46 2,10",
  "11,50 18,43 38,43 45,50 38,57 18,57",
];

const SevenSegChar = memo(function SevenSegChar({ ch, x, fractional }: {
  ch: string; x: number; fractional: boolean;
}): React.JSX.Element {
  const transform = `translate(${x}, ${fractional ? 22 : 0}) scale(${fractional ? 0.78 : 1})`;
  if (ch === ":" || ch === ".") {
    return (
      <g transform={transform} data-fractional={fractional || undefined}>
        <circle cx={9} cy={31} r={5.2} className="eu-7seg-on" />
        <circle cx={9} cy={69} r={5.2} className="eu-7seg-on" />
      </g>
    );
  }
  const mask = DIGIT_MAP[ch === "—" ? "-" : ch] ?? 0;
  return (
    <g transform={transform} data-fractional={fractional || undefined}>
      {SEG_POLYS.map((points, index) => (
        <polygon key={index} points={points}
          className={(mask & (1 << index)) !== 0 ? "eu-7seg-on" : "eu-7seg-off"} />
      ))}
    </g>
  );
});

export interface EvaCountdownDigitsProps {
  deadlineMs: number | undefined;
  label: string;
  description?: string;
  right: number;
  centerY: number;
}

/** Only the digits repaint between observations; elapsed time is always read from the wall clock. */
export const EvaCountdownDigits = memo(function EvaCountdownDigits({
  deadlineMs, label, description, right, centerY,
}: EvaCountdownDigitsProps): React.JSX.Element {
  const ref = useRef<SVGSVGElement>(null);
  const [value, setValue] = useState("—");
  useLayoutEffect(() => {
    if (deadlineMs === undefined || !Number.isFinite(deadlineMs)) {
      setValue("—");
      return;
    }
    let frame: number | undefined;
    let mounted = true;
    let inView = true;
    const stop = () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
    };
    const draw = () => {
      frame = undefined;
      if (!mounted || document.visibilityState === "hidden" || !inView) return;
      const remaining = Math.max(0, deadlineMs - Date.now());
      setValue(formatEvaCountdown(remaining));
      if (remaining > 0) frame = window.requestAnimationFrame(draw);
    };
    const synchronize = () => {
      stop();
      draw();
    };
    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(([entry]) => {
      if (!entry || inView === entry.isIntersecting) return;
      inView = entry.isIntersecting;
      synchronize();
    });
    if (ref.current) observer?.observe(ref.current);
    document.addEventListener("visibilitychange", synchronize);
    draw();
    return () => {
      mounted = false;
      stop();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", synchronize);
    };
  }, [deadlineMs]);

  const height = 17;
  const decimal = value.indexOf(".");
  let cursor = 6;
  const digits = Array.from(value, (ch, index) => {
    const x = cursor;
    const fractional = decimal >= 0 && index >= decimal;
    const next = value[index + 1];
    if (fractional) cursor += ch === "." ? 18 : 50;
    else if (ch === ":") cursor += 20;
    else cursor += next === ":" ? 60 : next === "." ? 62 : 64;
    return <SevenSegChar key={index} ch={ch} x={x} fractional={fractional} />;
  });
  const viewWidth = cursor + 8;
  const width = Math.min(72, viewWidth * height / 104);
  return (
    <svg ref={ref} className="eu-sync-val" data-value={value} x={right - width} y={centerY - height / 2}
      width={width} height={height} viewBox={`0 0 ${viewWidth} 104`} preserveAspectRatio="xMaxYMid meet"
      role="img" aria-label={`${label}: ${value}`}>
      <title>{description ?? label}</title>
      <g transform="translate(8, 2) skewX(-5)">{digits}</g>
    </svg>
  );
});
