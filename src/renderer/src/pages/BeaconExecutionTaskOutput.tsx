import { useEffect, useMemo, useRef, useState } from "react";
import { Button, toast } from "../eva/controls";
import { Segment } from "@heroui-pro/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCopy } from "@fortawesome/free-solid-svg-icons";

import type { BeaconTaskDetail } from "../../../shared/operation-contracts";
import { escapeTerminalOutput } from "../../../shared/terminal-output";
import { ExecutionOutputTerminal } from "../components/ExecutionOutputTerminal";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { beaconOutputCopy } from "../i18n/beacon-output-copy";
import { formatMessage } from "../i18n/messages";

type OutputStream = "stdout" | "stderr";
const ACCESSIBLE_TRANSCRIPT_BYTES = 64 * 1_024;

export function BeaconExecutionTaskOutput({ task }: { task: BeaconTaskDetail }): React.JSX.Element {
  return <ExecutionTaskOutput key={JSON.stringify([task.beaconId, task.taskId, task.execution?.operationId])} task={task} />;
}

function ExecutionTaskOutput({ task }: { task: BeaconTaskDetail }): React.JSX.Element {
  const copy = useLocalizedCopy(beaconOutputCopy);
  const execution = task.execution;
  const [stream, setStream] = useState<OutputStream>(
    execution?.stdout?.data.byteLength || !execution?.stderr?.data.byteLength ? "stdout" : "stderr",
  );
  const output = execution?.[stream];
  const paneRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(() => typeof IntersectionObserver === "undefined");
  const transcript = useMemo(() => {
    if (!output) return "";
    const text = escapeTerminalOutput(new TextDecoder().decode(output.data.subarray(0, ACCESSIBLE_TRANSCRIPT_BYTES)));
    return output.data.byteLength > ACCESSIBLE_TRANSCRIPT_BYTES
      ? `${text}\n[${copy.accessibleLimit}]`
      : text;
  }, [output, copy.accessibleLimit]);

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane || typeof IntersectionObserver === "undefined") return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (active && entry) setIsVisible(entry.isIntersecting);
    }, { root: pane.closest('[data-beacon-task-outputs], [aria-label="Beacon task outputs"]'), rootMargin: "200px 0px", threshold: 0 });
    observer.observe(pane);
    // Queue navigation focuses the containing article before scrolling it.
    // Mount immediately for keyboard access instead of waiting for a frame.
    const article = pane.closest("article[data-task-id]");
    const reveal = (): void => setIsVisible(true);
    article?.addEventListener("focusin", reveal);
    return () => {
      active = false;
      observer.disconnect();
      article?.removeEventListener("focusin", reveal);
    };
  }, []);

  const copyOutput = async (): Promise<void> => {
    if (!output?.data.byteLength) return;
    try {
      await navigator.clipboard.writeText(new TextDecoder().decode(output.data));
      toast.success(copy.outputCopied);
    } catch {
      toast.danger(copy.couldNotCopyOutput, { description: copy.terminalCopyHint });
    }
  };

  return (
    <section aria-label={copy.executionOutput} className="flex min-w-0 flex-col gap-3">
      {execution?.pid !== undefined || execution?.exitCode !== undefined ? (
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
          {execution.pid !== undefined ? <ResultField label="PID" value={execution.pid} /> : null}
          {execution.exitCode !== undefined ? <ResultField label={copy.exitCode} value={execution.exitCode} /> : null}
        </dl>
      ) : null}
      {execution?.outputError ? (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground" role="alert">{execution.outputError}</p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segment
          aria-label={copy.capturedStream}
          selectedKey={stream}
          size="sm"
          variant="ghost"
          onSelectionChange={(key) => setStream(String(key) as OutputStream)}
        >
          <Segment.Item id="stdout">{copy.stdout}</Segment.Item>
          <Segment.Item id="stderr">{copy.stderr}</Segment.Item>
        </Segment>
        <Button isDisabled={!output?.data.byteLength} size="sm" variant="tertiary" onPress={() => void copyOutput()}>
          <FontAwesomeIcon aria-hidden icon={faCopy} /> {copy.copyOutput}
        </Button>
      </div>
      <div className="flex h-64 min-h-0 flex-col overflow-hidden rounded-xl bg-surface-secondary" ref={paneRef}>
        {output?.data.byteLength ? (
          isVisible ? (
            <ExecutionOutputTerminal bytes={output.data} className="min-h-0 flex-1" resetKey={`${task.beaconId}:${task.taskId}:${stream}`} />
          ) : (
            <>
              <p aria-hidden className="flex h-full items-center justify-center px-5 text-center text-sm text-muted">{copy.loadingOutput}</p>
              <pre className="sr-only" aria-label={copy.outputTranscript}>{transcript}</pre>
            </>
          )
        ) : (
          <p className="flex h-full items-center justify-center px-5 text-center text-sm text-muted" role="status">{emptyOutputMessage(task, stream, copy)}</p>
        )}
      </div>
      {output?.truncated ? <p className="text-xs text-warning" role="note">{formatMessage(copy.outputTruncated, { stream: copy[stream].toLocaleLowerCase() })}</p> : null}
    </section>
  );
}

function ResultField({ label, value }: { label: string; value: number }): React.JSX.Element {
  return <div className="flex items-baseline gap-2"><dt className="text-muted">{label}</dt><dd className="font-mono text-foreground">{value}</dd></div>;
}

function emptyOutputMessage(task: BeaconTaskDetail, stream: OutputStream, copy: (typeof beaconOutputCopy)["en"]): string {
  const values = { stream: copy[stream].toLocaleLowerCase() };
  if (task.state === "pending" || task.state === "sent") return copy.waitingExecution;
  if (task.execution?.outputError) return formatMessage(copy.streamUnavailable, values);
  if (task.state === "canceled") return formatMessage(copy.canceledNoStream, values);
  if (task.state === "failed") return formatMessage(copy.failedNoStream, values);
  return formatMessage(copy.noStream, values);
}
