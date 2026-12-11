import { useId, useMemo } from "react";

// Evangelion UI (MIT), Original Waveform adapted to a compact SVG. Offset
// copies of one curve form the carrier, signal and phase-shifted tubes.
const PERIOD = 160;

function wavePoints(): string {
  // Four periods cover the viewport, one cycle of travel and all phase offsets.
  const step = 4;
  return Array.from({ length: 4 * PERIOD / step + 1 }, (_, i) => {
    const x = i * step;
    return `${x},${(32 + 22 * Math.sin(x * 2 * Math.PI / PERIOD)).toFixed(2)}`;
  }).join(" ");
}

export function EvaWaveform({ paused }: { readonly paused: boolean }) {
  const id = useId();
  const wave = useMemo(wavePoints, []);
  const tube = (phase: number, strands: number, colors: readonly string[]) =>
    Array.from({ length: strands }, (_, i) => {
      const fraction = i / (strands - 1);
      const offset = (phase + fraction * 1.25) * PERIOD / (2 * Math.PI);
      return <use key={i} href={`#${id}`} x={-offset} stroke={colors[Math.round(fraction * (colors.length - 1))]} />;
    });

  return (
    <svg className="eu-wf" viewBox="0 0 240 64" preserveAspectRatio="none" aria-hidden="true" data-paused={paused}>
      <defs>
        <polyline id={id} points={wave} fill="none" />
      </defs>
      <path d="M0 1h240M0 63h240" stroke="currentColor" strokeWidth="2" />
      <g stroke="currentColor" opacity=".65">
        {[48, 96, 144, 192].map((x) => (
          <path key={x} transform={`translate(${x} 0)`} d="M-4 12h8m-4 -4v8M-4 32h8m-4 -4v8M-4 52h8m-4 -4v8" />
        ))}
      </g>
      <g className="eu-wf-strands" strokeWidth="1.5">
        {tube(2.1, 5, ["rgba(175,22,16,.42)"])}
        {tube(0, 11, ["#487cff", "#d84eb4", "#f86024"])}
        {tube(0.63, 6, ["rgba(240,110,52,.65)"])}
      </g>
    </svg>
  );
}
