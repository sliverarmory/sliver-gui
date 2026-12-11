import { useId, useRef, useState, type FormEvent } from "react";
import { Alert, Button, Description, FieldError, Input, Label, Modal, TextField } from "../eva/controls";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPen } from "@fortawesome/free-solid-svg-icons";
import {
  CLOUD_DEPLOYMENT_NAME_MAX_LENGTH,
  parseRenameCloudDeploymentInput,
  type CloudDeploymentRecord,
  type RenameCloudDeploymentInput,
} from "../../../shared/cloud-deployment-contracts";
import type { CloudDeploymentAPI } from "../../../shared/cloud-deployment-ipc";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { auxiliaryCopy } from "../i18n/auxiliary-copy";
import { formatMessage } from "../i18n/messages";

export function RenameCloudDeploymentModal({ api, initial, onCancel, onRenamed }: {
  readonly api: Pick<CloudDeploymentAPI, "renameDeployment">;
  readonly initial: RenameCloudDeploymentInput;
  readonly onCancel: () => void;
  readonly onRenamed: (deployment: CloudDeploymentRecord) => Promise<void>;
}): React.JSX.Element {
  const copy = useLocalizedCopy(auxiliaryCopy);
  const copyRef = useRef(copy);
  copyRef.current = copy;
  const [name, setName] = useState(initial.name);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);
  const selectedOnOpen = useRef(false);
  const formId = `rename-instance-${useId()}`;
  let parsed: RenameCloudDeploymentInput | undefined;
  try { parsed = parseRenameCloudDeploymentInput({ ...initial, name }); } catch { /* Display validation below. */ }
  const validationError = parsed ? null : formatMessage(copy.instanceNameInvalid, { max: String(CLOUD_DEPLOYMENT_NAME_MAX_LENGTH) });
  const canSave = parsed !== undefined && parsed.name !== initial.name && !isSaving;

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canSave || !parsed || saving.current) return;
    saving.current = true;
    setIsSaving(true);
    setError(null);
    try {
      const result = await api.renameDeployment(parsed);
      if (!result.ok) {
        setError(result.error ?? copyRef.current.instanceRenameUnavailable);
        return;
      }
      await onRenamed(result.value);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copyRef.current.instanceRenameUnavailable);
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  return <Modal.Backdrop
    isDismissable={!isSaving}
    isKeyboardDismissDisabled={isSaving}
    isOpen
    variant="blur"
    onOpenChange={(open) => { if (!open && !saving.current) onCancel(); }}
  >
    <Modal.Container placement="center" size="sm">
      <Modal.Dialog className="sm:max-w-[460px]">
        <Modal.CloseTrigger isDisabled={isSaving} />
        <Modal.Header className="flex-row items-start pr-10">
          <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
            <FontAwesomeIcon aria-hidden className="size-4" icon={faPen} />
          </Modal.Icon>
          <div className="min-w-0">
            <Modal.Heading>{copy.renameInstance}</Modal.Heading>
            <p className="mt-1 text-sm text-muted">{copy.renameInstanceHint}</p>
          </div>
        </Modal.Header>
        <Modal.Body>
          <form className="space-y-4" id={formId} onSubmit={(event) => void submit(event)}>
            {error ? <Alert role="alert" status="danger">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>{copy.renameInstanceFailed}</Alert.Title>
                <Alert.Description>{error}</Alert.Description>
              </Alert.Content>
            </Alert> : null}
            <TextField
              fullWidth
              isDisabled={isSaving}
              isInvalid={validationError !== null}
              isRequired
              value={name}
              variant="secondary"
              onChange={(value) => { setName(value); setError(null); }}
            >
              <Label>{copy.instanceName}</Label>
              <Input
                autoComplete="off"
                autoFocus
                maxLength={CLOUD_DEPLOYMENT_NAME_MAX_LENGTH}
                onFocus={(event) => {
                  if (selectedOnOpen.current) return;
                  selectedOnOpen.current = true;
                  event.currentTarget.select();
                }}
              />
              {validationError
                ? <FieldError>{validationError}</FieldError>
                : <Description>{formatMessage(copy.instanceNameMax, { max: String(CLOUD_DEPLOYMENT_NAME_MAX_LENGTH) })}</Description>}
            </TextField>
          </form>
        </Modal.Body>
        <Modal.Footer>
          <Button isDisabled={isSaving} variant="tertiary" onPress={onCancel}>{copy.cancel}</Button>
          <Button form={formId} isDisabled={!canSave} isPending={isSaving} type="submit" variant="primary">{copy.save}</Button>
        </Modal.Footer>
      </Modal.Dialog>
    </Modal.Container>
  </Modal.Backdrop>;
}
