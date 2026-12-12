import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import type { ReactNode } from "react";
import { ActionButton } from "./ActionButton";

interface EvaAlertDialogProps {
  readonly isOpen: boolean;
  readonly isPending: boolean;
  readonly variant: "default" | "emergency";
  readonly allowEscape?: boolean;
  readonly title: string;
  readonly description: string;
  readonly body?: ReactNode;
  readonly backdropClassName?: string;
  readonly error?: string | undefined;
  readonly cancelLabel: string;
  readonly confirmLabel: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

export function EvaAlertDialog({
  isOpen, isPending, variant, allowEscape = false, title, description, body, backdropClassName, error,
  cancelLabel, confirmLabel, onCancel, onConfirm,
}: EvaAlertDialogProps) {
  const emergency = variant === "emergency";
  return (
    <AlertDialog
      container={document.body}
      open={isOpen}
      dismissible={allowEscape && !isPending}
      onOpenChange={(open, details) => {
        if (isPending) details.cancel();
        else if (!open) onCancel();
      }}
    >
      {/* Keep both portals outside the app root made inert by a parent React Aria modal. */}
      <AlertDialogBackdrop
        className={backdropClassName ? `eu-dialog-backdrop ${backdropClassName}` : "eu-dialog-backdrop"}
        data-react-aria-top-layer=""
      />
      <AlertDialogContent className="eu-dialog" data-variant={variant} data-react-aria-top-layer="">
        {emergency && <div className="eu-dialog-hazard" aria-hidden="true" />}
        <div className="eu-dialog-inner">
          <span className="eu-dialog-jp" lang="ja" aria-hidden="true">{emergency ? "緊急確認" : "確認"}</span>
          <AlertDialogTitle className="eu-dialog-title">{title}</AlertDialogTitle>
          <AlertDialogDescription className={body ? "sr-only" : "eu-dialog-desc"}>
            {description}
          </AlertDialogDescription>
          {body && <div className="eu-dialog-review">{body}</div>}
          {error && <p role="alert" className="eu-dialog-error">{error}</p>}
          <div className="eu-dialog-actions">
            <AlertDialogClose className="eu-btn" data-variant="secondary" disabled={isPending}>
              {cancelLabel}
            </AlertDialogClose>
            {/* The caller closes on success. A failed operation must leave the question open. */}
            <ActionButton variant="danger" isPending={isPending} onPress={onConfirm}>
              {confirmLabel}
            </ActionButton>
          </div>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
