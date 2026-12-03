import { useMemo } from "react";

import type { WebsiteContentDetail } from "../../../shared/website-contracts";
import { websitePreviewLanguage } from "../editor/website-preview-languages";
import { WebsiteSourceEditor } from "./WebsiteSourceEditor";
import { createWebsiteContentPreview } from "./website-content-preview";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { editorWindowCopy } from "../i18n/editor-window-copy";
import { formatMessage } from "../i18n/messages";

/** Source stays inert in the application; rendered content opens in the default browser. */
export function WebsiteContentPreview({ content }: { readonly content: WebsiteContentDetail }): React.JSX.Element {
  const copy = useLocalizedCopy(editorWindowCopy);
  const language = useApplicationLanguage();
  const preview = useMemo(() => createWebsiteContentPreview(content), [content]);

  return (
    <section aria-label={copy.websiteContentPreview} className="min-w-0 space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">{preview.mode === "hex" ? copy.hexPreview : copy.sourcePreview}</h3>
        <p className="text-xs leading-5 text-muted">{copy.inertSource}</p>
      </div>
      {preview.mode === "source" || preview.mode === "hex" ? (
        <>
          {preview.mode === "source" ? <WebsiteSourceEditor
            ariaLabel={copy.websiteSource}
            language={websitePreviewLanguage(content.item.contentType, content.item.path)}
            text={preview.text}
          /> : <pre
            aria-label={copy.websiteHex}
            className="max-h-[52vh] overflow-auto whitespace-pre rounded-xl border border-separator bg-surface-secondary p-4 font-mono text-xs leading-5 text-foreground"
            dir="ltr"
            tabIndex={0}
          >{preview.text}</pre>}
          {preview.truncated ? (
            <p className="text-xs tabular-nums text-muted" role="status">{formatMessage(copy.previewLimited, { count: preview.shownBytes.toLocaleString(language) })}</p>
          ) : null}
        </>
      ) : (
        <p className="rounded-xl bg-surface-secondary p-4 text-sm text-muted" role="status">
          {preview.mode === "empty" ? copy.emptyFile : preview.mode === "too-large"
            ? copy.previewTooLarge
            : copy.previewMissingBytes}
        </p>
      )}
    </section>
  );
}
