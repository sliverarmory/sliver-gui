// Evangelion UI (MIT), Level Bars with per-column swatches instead of alarm tones.
interface EvaLevelBarsColumn {
  readonly label: string;
  readonly color: string;
  readonly value: number;
  readonly valueText: string;
}

interface EvaLevelBarsProps {
  readonly label: string;
  readonly columns: readonly EvaLevelBarsColumn[];
  readonly segments?: number;
}

export function EvaLevelBars({ label, columns, segments = 8 }: EvaLevelBarsProps) {
  return (
    <div role="group" aria-label={label} className="eu-mtr eu-mtr-lb">
      <div className="eu-life-head" aria-hidden="true">{label}</div>
      <div className="eu-mtr-lb-plot">
        {columns.map(({ label, color, value, valueText }) => {
          const lit = value <= 0 ? 0 : Math.max(1, Math.round(value * segments / 100));
          return (
            <div
              key={label}
              role="meter"
              aria-label={`${label} · ${color}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={value}
              aria-valuetext={valueText}
              title={`${color} · ${valueText}`}
              className="eu-life-segs"
              style={{ color }}
            >
              {Array.from({ length: segments }, (_, i) => (
                <span key={i} className="eu-life-seg" data-lit={segments - i <= lit} />
              ))}
            </div>
          );
        })}
      </div>
      <div className="eu-mtr-lb-labels" aria-hidden="true">
        {columns.map(({ label }) => <span key={label} className="eu-life-lbl">{label}</span>)}
      </div>
    </div>
  );
}
