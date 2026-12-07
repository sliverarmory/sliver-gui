import { useEffect, useRef } from "react";
import { ProgressBar, toast } from "@heroui/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCircleCheck, faDownload, faTriangleExclamation, faUpload, faXmark } from "@fortawesome/free-solid-svg-icons";
import type { RdpFileTransferProgress, RdpTab } from "../../../../shared/rdp-contracts";
import type { ApplicationLanguage } from "../../../../shared/application-settings-contracts";
import { useApplicationLanguage } from "../../i18n/ApplicationLocaleProvider";
import { formatMessage } from "../../i18n/messages";
import { rdpWindowText } from "../../i18n/rdp-window-copy";

interface TransferToast {
  id: string;
  dismissed: boolean;
  snapshot: string;
}

/** Transfer notifications live in the global toast overlay, outside desktop layout. */
export function RdpFileTransferToasts({ tabs }: { readonly tabs: readonly RdpTab[] }): null {
  const language = useApplicationLanguage();
  const entries = useRef(new Map<string, TransferToast>());

  useEffect(() => {
    const current = new Set<string>();
    for (const tab of tabs) {
      const progress = tab.fileTransfer;
      if (!progress) continue;
      const key = `${tab.id}:${tab.attempt}:${progress.id}`;
      current.add(key);
      const snapshot = JSON.stringify([language, tab.label, progress]);
      const entry = entries.current.get(key);
      if (entry?.dismissed || entry?.snapshot === snapshot) continue;
      if (entry && !toast.getQueue().visibleToasts.some(({ key: toastId }) => toastId === entry.id)) {
        entry.dismissed = true;
        continue;
      }
      const active = progress.phase === "preparing" || progress.phase === "transferring";
      const options = {
        description: <TransferContent progress={progress} label={tab.label} language={language} />,
        indicator: <FontAwesomeIcon aria-hidden className="size-4" icon={progress.phase === "completed" ? faCircleCheck
          : progress.phase === "failed" ? faTriangleExclamation : progress.phase === "canceled" ? faXmark
          : progress.direction === "send" ? faUpload : faDownload} />,
        variant: progress.phase === "completed" ? "success" as const : progress.phase === "failed" ? "danger" as const
          : progress.phase === "canceled" ? "default" as const : "accent" as const,
        timeout: active ? 0 : progress.phase === "failed" ? 8_000 : 4_000,
      };
      const heading = transferHeading(progress, language);
      if (entry) {
        toast.update(entry.id, heading, options);
        entry.snapshot = snapshot;
      } else {
        const next: TransferToast = { id: "", dismissed: false, snapshot };
        next.id = toast(heading, { ...options, onClose: () => { next.dismissed = true; } });
        entries.current.set(key, next);
      }
    }
    for (const [key, entry] of entries.current) {
      if (current.has(key)) continue;
      if (!entry.dismissed) toast.close(entry.id);
      entries.current.delete(key);
    }
  }, [language, tabs]);

  useEffect(() => {
    const owned = entries.current;
    return () => { for (const entry of owned.values()) toast.close(entry.id); owned.clear(); };
  }, []);
  return null;
}

function TransferContent({ progress, label, language }: { readonly progress: RdpFileTransferProgress; readonly label: string; readonly language: ApplicationLanguage }): React.JSX.Element {
  const active = progress.phase === "preparing" || progress.phase === "transferring";
  const percent = progress.totalBytes > 0 ? Math.min(100, Math.max(0, progress.transferredBytes / progress.totalBytes * 100))
    : progress.totalFiles > 0 ? Math.min(100, progress.completedFiles / progress.totalFiles * 100) : 0;
  return <div className="rdp-transfer-toast min-w-0 w-full space-y-2">
    <div className="flex min-w-0 items-center justify-between gap-4 text-xs leading-5">
      <span className="min-w-0 truncate">{label}</span>
      {active && <span className="shrink-0 tabular-nums">{progress.phase === "preparing" ? rdpWindowText(language, "preparing") : `${new Intl.NumberFormat(language).format(Math.round(percent))}%`}</span>}
    </div>
    {active && <ProgressBar aria-label={formatMessage(rdpWindowText(language, progress.direction === "send" ? "sendingFilesProgress" : "receivingFilesProgress"), { name: label })}
      className="w-full gap-0" isIndeterminate={progress.phase === "preparing"} maxValue={100} size="sm" value={percent}>
      <ProgressBar.Track className="h-1.5 rounded-full"><ProgressBar.Fill className="rounded-full" /></ProgressBar.Track>
    </ProgressBar>}
    {progress.phase !== "preparing" && <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs leading-5 text-muted tabular-nums">
      <span>{new Intl.NumberFormat(language).format(progress.completedFiles)} / {new Intl.NumberFormat(language).format(progress.totalFiles)} {rdpWindowText(language, new Intl.PluralRules(language).select(progress.totalFiles) === "one" ? "oneFile" : new Intl.PluralRules(language).select(progress.totalFiles) === "few" ? "fewFiles" : "manyFiles")}</span>
      <span>{formatBytes(progress.transferredBytes, language)} / {formatBytes(progress.totalBytes, language)}</span>
    </div>}
    {progress.phase === "completed" && progress.direction === "receive" && <p className="text-xs leading-5 text-muted">{rdpWindowText(language, "readyToPaste")}</p>}
    {progress.phase === "failed" && <p className="text-xs leading-5 text-muted [overflow-wrap:anywhere]">{progress.error ?? rdpWindowText(language, "copyAgainRetry")}</p>}
    {progress.phase === "canceled" && <p className="text-xs leading-5 text-muted">{rdpWindowText(language, "copyAgain")}</p>}
  </div>;
}

function transferHeading(progress: RdpFileTransferProgress, language: ApplicationLanguage): string {
  if (progress.phase === "completed") return rdpWindowText(language, progress.direction === "send" ? "filesSent" : "filesReceived");
  if (progress.phase === "failed") return rdpWindowText(language, "transferFailed");
  if (progress.phase === "canceled") return rdpWindowText(language, "transferCanceled");
  return rdpWindowText(language, progress.direction === "send" ? "sendingFiles" : "receivingFiles");
}

function formatBytes(bytes: number, language: ApplicationLanguage): string {
  if (bytes < 1024) return `${new Intl.NumberFormat(language).format(bytes)} B`;
  const formatter = new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (bytes < 1024 * 1024) return `${formatter.format(bytes / 1024)} KiB`;
  return `${formatter.format(bytes / (1024 * 1024))} MiB`;
}
