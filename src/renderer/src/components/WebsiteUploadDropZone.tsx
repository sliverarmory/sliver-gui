import { useRef, type ReactNode } from "react";
import { ProgressBar, Spinner } from "@heroui/react";
import { DropZone } from "@heroui-pro/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFileArrowUp } from "@fortawesome/free-solid-svg-icons";
import type { WebsiteUploadProgress } from "../../../shared/website-contracts";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { transferCopy } from "../i18n/transfer-copy";
import { formatMessage } from "../i18n/messages";

interface WebsiteUploadDropZoneProps {
  name: string;
  isDisabled: boolean;
  isPending: boolean;
  progress?: WebsiteUploadProgress | undefined;
  onDropFiles: (files: File[]) => void;
  children: ReactNode;
}

export function WebsiteUploadDropZone({ name, isDisabled, isPending, progress, onDropFiles, children }: WebsiteUploadDropZoneProps): React.JSX.Element {
  const copy = useLocalizedCopy(transferCopy);
  const language = useApplicationLanguage();
  const nativeFileDrag = useRef(false);
  const droppedFiles = useRef<File[]>([]);
  const uploadProgress = isPending && progress && progress.totalFiles > 0 ? progress : undefined;
  const uploadCount = uploadProgress ? {
    current: Math.min(uploadProgress.completedFiles + 1, uploadProgress.totalFiles).toLocaleString(language),
    total: uploadProgress.totalFiles.toLocaleString(language),
  } : undefined;
  const uploadedCount = uploadProgress ? {
    current: uploadProgress.completedFiles.toLocaleString(language),
    total: uploadProgress.totalFiles.toLocaleString(language),
  } : undefined;
  const pluralRule = uploadProgress ? new Intl.PluralRules(language).select(uploadProgress.totalFiles) : "other";
  const plural = pluralRule === "one" || pluralRule === "few" || pluralRule === "many" ? pluralRule : "other";

  return (
    <DropZone
      className="mb-20 min-w-0 self-start"
      aria-busy={isPending}
      onDragEnterCapture={(event) => { nativeFileDrag.current = event.dataTransfer.types.includes("Files"); }}
      onDragOverCapture={(event) => { nativeFileDrag.current = event.dataTransfer.types.includes("Files"); }}
      onDropCapture={(event) => {
        // Preserve native directory File objects before React Aria converts them
        // to traversal handles. Only preload resolves their local paths.
        event.preventDefault();
        droppedFiles.current = isDisabled ? [] : Array.from(event.dataTransfer.files);
      }}
    >
      <DropZone.Area
        aria-label={name ? formatMessage(copy.uploadToSite, { name }) : copy.selectWebsite}
        className="relative w-full items-stretch justify-start gap-0 rounded-2xl border-0 p-0 text-start data-[disabled=true]:opacity-100"
        isDisabled={isDisabled}
        getDropOperation={() => nativeFileDrag.current ? "copy" : "cancel"}
        onDrop={() => {
          const files = droppedFiles.current;
          droppedFiles.current = [];
          nativeFileDrag.current = false;
          if (!isDisabled && files.length) onDropFiles(files);
        }}
      >
        {({ isDropTarget }) => <>
          {children}
          {isDropTarget || isPending ? <div
            className="pointer-events-none absolute inset-2 z-20 rounded-xl border border-accent bg-accent-soft"
          >
            <div className="sticky top-4 mx-auto mt-4 flex w-fit max-w-[90%] flex-col items-center gap-2 rounded-xl bg-overlay px-6 py-4 text-center text-foreground shadow-overlay" role="status">
              {!isPending ? <FontAwesomeIcon aria-hidden className="text-xl text-accent" icon={faFileArrowUp} /> : null}
              <p className="flex items-center gap-2 text-sm font-semibold tabular-nums">
                {isPending ? <Spinner aria-hidden size="sm" /> : null}
                {uploadProgress
                  ? formatMessage(copy.uploading[plural], uploadCount!)
                  : isPending ? copy.uploadingContent : formatMessage(copy.dropToUpload, { name })}
              </p>
              {uploadProgress ? <ProgressBar aria-label={copy.uploadProgress} className="w-full" size="sm"
                value={uploadProgress.completedFiles} maxValue={uploadProgress.totalFiles}
                valueLabel={formatMessage(copy.uploaded[plural], uploadedCount!)}>
                <ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track>
              </ProgressBar> : null}
              <p className="text-xs text-muted">{copy.uploadHint}</p>
            </div>
          </div> : null}
        </>}
      </DropZone.Area>
    </DropZone>
  );
}
