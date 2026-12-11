import { useId } from "react";

// Evangelion UI (MIT), compact, still version of the Original Hex Field.
// A tiled SVG keeps the lattice sharp without a canvas loop or pointer handlers.
export function EvaHexField() {
  const id = useId();
  return (
    <svg className="eu-hex-field" viewBox="0 0 240 64" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-wire`} x2="0" y2="1">
          <stop stopColor="#2f3ac2" />
          <stop offset=".32" stopColor="#1f6192" />
          <stop offset=".68" stopColor="#1e8e62" />
          <stop offset="1" stopColor="#2ac448" />
        </linearGradient>
        <pattern id={`${id}-hex`} width="16" height="27" patternUnits="userSpaceOnUse">
          <path d="M0 4.5 8 0 16 4.5v9L8 18 0 13.5ZM8 18v9" stroke="white" fill="none" />
        </pattern>
        <mask id={`${id}-grid`}>
          <rect width="240" height="64" fill={`url(#${id}-hex)`} />
        </mask>
      </defs>
      <g stroke={`url(#${id}-wire)`} opacity=".92">
        <rect width="240" height="64" fill={`url(#${id}-wire)`} mask={`url(#${id}-grid)`} opacity=".72" />
        <path fill="none" strokeWidth="1.5" d="M6 0v64M234 0v64M6 8h5m-5 8h5m-5 8h5m-5 8h10m-10 8h5m-5 8h5m-5 8h5
          M234 8h-5m5 8h-5m5 8h-5m5 8h-10m10 8h-5m5 8h-5m5 8h-5" />
      </g>
    </svg>
  );
}
