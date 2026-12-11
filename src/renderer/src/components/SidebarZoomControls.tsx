import { useEffect, useState } from "react";
import { Button } from "../eva/controls";
import { useSidebar } from "@heroui-pro/react/sidebar";
import type { ApplicationZoomAPI } from "../../../shared/application-zoom-contracts";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { commonDialogCopy } from "../i18n/common-dialog-copy";

export function SidebarZoomControls({ api = window.applicationZoom }: { api?: ApplicationZoomAPI }) {
  const copy = useLocalizedCopy(commonDialogCopy);
  const language = useApplicationLanguage();
  const [zoomFactor, setZoomFactor] = useState(() => api?.getFactor() ?? 1);
  const { collapsible, isMobile, isOpen } = useSidebar();
  const isIconCollapsed = collapsible === "icon" && !isMobile && !isOpen;

  useEffect(() => {
    if (!api) return;
    const unsubscribe = api.onChanged(setZoomFactor);
    setZoomFactor(api.getFactor());
    return unsubscribe;
  }, [api]);

  if (!api || Math.abs(zoomFactor - 1) < 0.0001) return null;

  return (
    <div
      aria-label={copy.windowZoom}
      className={`flex items-center text-[11px] text-muted ${isIconCollapsed
        ? "flex-col gap-0.5"
        : "justify-between gap-2 px-3"}`}
      role="group"
    >
      <span aria-live="polite" aria-atomic="true" className="whitespace-nowrap tabular-nums">
        <span className={isIconCollapsed ? "sr-only" : undefined}>{copy.zoom} </span>
        {Math.round(zoomFactor * 100).toLocaleString(language)}%
      </span>
      <Button
        aria-label={copy.resetZoom}
        className="h-6 min-w-0 shrink-0 px-2 text-[11px] font-normal text-muted"
        onPress={() => {
          api.reset();
          setZoomFactor(api.getFactor());
        }}
        size="sm"
        variant="ghost"
      >
        {copy.reset}
      </Button>
    </div>
  );
}
