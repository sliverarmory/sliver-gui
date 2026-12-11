import { ProgressBar } from "@heroui/react";
import { EvaProgress } from "./upstream/progress";
import { useEvaInterface } from "./use-eva-interface";

export function DownloadProgressBar({ label, value }: {
  label: string;
  value: number | null;
}): React.JSX.Element {
  if (useEvaInterface()) return <EvaProgress aria-label={label} size="sm" tone="amber" value={value} />;
  return (
    <ProgressBar aria-label={label} className="w-full gap-0" isIndeterminate={value === null}
      maxValue={100} size="sm" value={value ?? 0}>
      <ProgressBar.Track className="h-1.5 rounded-full">
        <ProgressBar.Fill className="rounded-full" />
      </ProgressBar.Track>
    </ProgressBar>
  );
}
