import { useMemo, type ReactNode } from "react";
import { Tabs } from "@heroui/react";
import { faPen } from "@fortawesome/free-solid-svg-icons";

import {
  useApplicationContextMenuScope,
  type ApplicationContextMenuAction,
} from "./ApplicationContextMenu";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { commonDialogCopy } from "../i18n/common-dialog-copy";

export interface RenamableTabProps {
  readonly ariaLabel: string;
  readonly children: ReactNode;
  readonly className?: string;
  readonly contextMenuActions?: readonly ApplicationContextMenuAction[];
  readonly id: string;
  readonly onRename: (id: string) => void;
}

/** A HeroUI tab that contributes actions only when its own header is right-clicked. */
export function RenamableTab({
  ariaLabel,
  children,
  className,
  contextMenuActions,
  id,
  onRename,
}: RenamableTabProps): React.JSX.Element {
  const copy = useLocalizedCopy(commonDialogCopy);
  const scopeOptions = useMemo(() => ({
    actions: [
      {
        id: "terminal-tab.rename",
        label: copy.rename,
        icon: faPen,
        onAction: () => onRename(id),
      },
      ...(contextMenuActions ?? []),
    ],
  }), [contextMenuActions, copy, id, onRename]);
  const scope = useApplicationContextMenuScope(scopeOptions);

  return (
    <Tabs.Tab
      {...scope}
      aria-label={ariaLabel}
      id={id}
      {...(className === undefined ? {} : { className })}
    >
      {children}
    </Tabs.Tab>
  );
}
