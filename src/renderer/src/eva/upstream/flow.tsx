import { BaseEdge, type BaseEdgeProps } from "@xyflow/react";
import type { HTMLAttributes, ReactNode } from "react";

import "./styles/evangelion-flow.css";

export interface EvaFlowCell {
  id: string;
  label: string;
  hideWhenCompact?: boolean;
}

export interface EvaFlowStackProps extends HTMLAttributes<HTMLDivElement> {
  name: string;
  cells: readonly EvaFlowCell[];
  icon?: ReactNode;
  compact?: boolean;
  selected?: boolean;
}

/** Eva's register stack, with the host graph supplying rows, bounds and handles. */
export function EvaFlowStack({
  name, cells, icon, compact = false, selected = false, className, children, ...rest
}: EvaFlowStackProps): React.JSX.Element {
  return (
    <div {...rest} className={className ? `eu-flow-stack ${className}` : "eu-flow-stack"}
      data-compact={compact} data-selected={selected}>
      <div className="eu-flow-name" title={name}>
        {icon != null ? <span className="eu-flow-name-icon" aria-hidden>{icon}</span> : null}
        <strong dir="auto">{name}</strong>
      </div>
      <div className="eu-flow-body">
        <div className="eu-flow-gutter" aria-hidden />
        <div className="eu-flow-column" aria-hidden />
        <div className="eu-flow-rows">
          {cells.map((cell, index) => (
            <div className="eu-flow-row" key={cell.id} data-cell={cell.id} data-index={index}
              data-hide-compact={cell.hideWhenCompact || undefined}>
              <span className="eu-flow-row-gutter" aria-hidden />
              <span className="eu-flow-cell" aria-hidden />
              <span className="eu-flow-label" dir="auto" title={cell.label}>{cell.label}</span>
            </div>
          ))}
        </div>
      </div>
      {children}
    </div>
  );
}

export interface EvaFlowLinkProps extends BaseEdgeProps {
  weight?: 1 | 2 | 3;
}

/** Paint the path and label supplied by React Flow's layout. */
export function EvaFlowLink({ weight = 1, className, ...edge }: EvaFlowLinkProps): React.JSX.Element {
  return <BaseEdge interactionWidth={24} labelShowBg labelBgPadding={[7, 4]} labelBgBorderRadius={0}
    {...edge} className={className ? `eu-flow-edge ${className}` : "eu-flow-edge"}
    data-weight={weight} />;
}
