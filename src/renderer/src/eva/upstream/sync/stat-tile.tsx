import type { HTMLAttributes, ReactNode } from "react";
import "../styles/evangelion-sync.css";

/**
 * EvaStatTile: one labelled readout. A key line, a large value with its
 * unit, and a small caption under it. Every piece is optional; tone colours
 * the value. Not tied to any model: pass whatever number you are watching.
 */

export type EvaStatTone = "default" | "ok" | "warn" | "alert";

export interface EvaStatTileProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  /** key line, e.g. "SYNC RATIO" */
  label?: ReactNode;
  /** secondary key text after the label, smaller and muted */
  labelJp?: ReactNode;
  /** the value, already formatted */
  value?: ReactNode;
  /** unit after the value */
  unit?: ReactNode;
  /** small line under the value. Pass "" to keep its height with no text. */
  caption?: ReactNode;
  /** colours the value */
  tone?: EvaStatTone;
}

export function EvaStatTile({ label, labelJp, value, unit, caption, tone = "default", className, ...rest }: EvaStatTileProps) {
  return (
    <div {...rest} className={["eu-sync-ro", "eu-sync-part", className].filter(Boolean).join(" ")} data-tone={tone}>
      {label != null || labelJp != null ? (
        <span className="eu-sync-ro-k">
          {label}
          {labelJp != null ? (
            <>
              {label != null ? " " : null}
              <i>{labelJp}</i>
            </>
          ) : null}
        </span>
      ) : null}
      {value != null || unit != null ? (
        <span className="eu-sync-ro-v" data-bloom="text">
          {value != null ? <b>{value}</b> : null}
          {unit != null ? <small>{unit}</small> : null}
        </span>
      ) : null}
      {caption != null ? <span className="eu-sync-ro-sub">{caption}</span> : null}
    </div>
  );
}
