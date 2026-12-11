import { useEffect, useId, useRef, type FormEvent } from "react";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Modal,
  TextField,
} from "../eva/controls";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPen } from "@fortawesome/free-solid-svg-icons";
import {
  TERMINAL_TAB_LABEL_MAX_LENGTH,
  normalizeTerminalTabLabel,
} from "../../../shared/terminal-tab-label";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { commonDialogCopy } from "../i18n/common-dialog-copy";
import { formatMessage } from "../i18n/messages";

export const TERMINAL_TAB_NAME_MAX_LENGTH = TERMINAL_TAB_LABEL_MAX_LENGTH;

export interface RenameTabDialogProps {
  readonly description: string;
  readonly error?: string | undefined;
  readonly isOpen: boolean;
  readonly isPending?: boolean;
  readonly name: string;
  readonly originalName: string;
  readonly onNameChange: (name: string) => void;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly onRename: (name: string) => void;
}

export function RenameTabDialog({
  description,
  error,
  isOpen,
  isPending = false,
  name,
  originalName,
  onNameChange,
  onOpenChange,
  onRename,
}: RenameTabDialogProps): React.JSX.Element {
  const copy = useLocalizedCopy(commonDialogCopy);
  const formId = `rename-tab-${useId()}`;
  const selectedOnOpenRef = useRef(false);
  useEffect(() => {
    if (!isOpen) selectedOnOpenRef.current = false;
  }, [isOpen]);
  const normalizedName = normalizeTerminalTabName(name);
  const localError = isOpen && normalizedName === undefined
    ? formatMessage(copy.tabVisibleCharacters, { max: String(TERMINAL_TAB_NAME_MAX_LENGTH) })
    : undefined;
  const validationError = error ?? localError;
  const canRename = normalizedName !== undefined && normalizedName !== originalName && !isPending;
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (canRename) onRename(normalizedName);
  };

  return (
    <Modal.Backdrop
      isDismissable={!isPending}
      isKeyboardDismissDisabled={isPending}
      isOpen={isOpen}
      variant="blur"
      onOpenChange={onOpenChange}
    >
      <Modal.Container placement="center" size="sm">
        <Modal.Dialog>
          <Modal.CloseTrigger isDisabled={isPending} />
          <Modal.Header className="flex-row items-start pr-10">
            <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden className="size-4" icon={faPen} />
            </Modal.Icon>
            <div className="min-w-0">
              <Modal.Heading>{copy.renameTab}</Modal.Heading>
              <p className="mt-1 text-sm leading-5 text-muted">{description}</p>
            </div>
          </Modal.Header>
          <Modal.Body>
            <form id={formId} onSubmit={submit}>
              <TextField
                fullWidth
                isDisabled={isPending}
                isInvalid={Boolean(validationError)}
                isRequired
                value={name}
                variant="secondary"
                onChange={onNameChange}
              >
                <Label>{copy.tabName}</Label>
                <Input
                  autoFocus
                  maxLength={TERMINAL_TAB_NAME_MAX_LENGTH}
                  onFocus={(event) => {
                    if (selectedOnOpenRef.current) return;
                    selectedOnOpenRef.current = true;
                    event.currentTarget.select();
                  }}
                />
                {validationError
                  ? <FieldError>{validationError}</FieldError>
                  : <Description>{formatMessage(copy.tabMaxCharacters, { max: String(TERMINAL_TAB_NAME_MAX_LENGTH) })}</Description>}
              </TextField>
            </form>
          </Modal.Body>
          <Modal.Footer>
            <Button
              isDisabled={isPending}
              size="sm"
              variant="secondary"
              onPress={() => onOpenChange(false)}
            >
              {copy.cancel}
            </Button>
            <Button
              form={formId}
              isDisabled={!canRename}
              isPending={isPending}
              size="sm"
              type="submit"
            >
              {copy.rename}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

export function normalizeTerminalTabName(value: string): string | undefined {
  return normalizeTerminalTabLabel(value);
}
