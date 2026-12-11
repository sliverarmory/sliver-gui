import { useId, useState } from "react";
import { Button, Input, Label, Modal, TextField } from "../../eva/controls";
import { NativeSelect } from "@heroui-pro/react/native-select";
import type { RdpCredentialPersistence, RdpProfile } from "../../../../shared/rdp-contracts";
import { useApplicationLanguage } from "../../i18n/ApplicationLocaleProvider";
import { rdpConnectCopy } from "../../i18n/rdp-connect-copy";
import { formatMessage } from "../../i18n/messages";
import { useRdpWindowText } from "../../i18n/rdp-window-copy";

interface Props {
  readonly profile: RdpProfile;
  readonly securePersistenceAvailable: boolean;
  readonly pending: boolean;
  readonly error: string | undefined;
  readonly onClose: () => void;
  readonly onConnect: (password: string, persistence: RdpCredentialPersistence) => void;
}

export function RdpProfilePasswordDialog({ profile, securePersistenceAvailable, pending, error, onClose, onConnect }: Props): React.JSX.Element {
  const language = useApplicationLanguage();
  const common = rdpConnectCopy[language];
  const t = useRdpWindowText();
  const formId = useId();
  const [password, setPassword] = useState("");
  const [persistence, setPersistence] = useState<RdpCredentialPersistence>(
    profile.credentialPersistence === "secure" && !securePersistenceAvailable ? "none" : profile.credentialPersistence,
  );
  const account = profile.domain ? `${profile.domain}\\${profile.username}` : profile.username;
  return <Modal.Backdrop isOpen isDismissable={!pending} isKeyboardDismissDisabled={pending} variant="blur"
    onOpenChange={(open) => { if (!open) onClose(); }}>
    <Modal.Container size="sm"><Modal.Dialog>
      <Modal.CloseTrigger isDisabled={pending} />
      <Modal.Header><Modal.Heading className="break-words pr-8">{formatMessage(t("passwordConnectTo"), { name: profile.label })}</Modal.Heading></Modal.Header>
      <Modal.Body>
        <form id={formId} className="grid gap-4" onSubmit={(event) => {
          event.preventDefault();
          if (pending || !password) return;
          const submitted = password;
          setPassword("");
          onConnect(submitted, persistence);
        }}>
          <p className="break-all text-sm text-muted">{formatMessage(t("enterPasswordFor"), { account, host: profile.host })}</p>
          <TextField value={password} onChange={setPassword} isRequired isDisabled={pending}>
            <Label>{common.password}</Label><Input autoFocus variant="secondary" type="password" autoComplete="new-password" maxLength={4096} />
          </TextField>
          <NativeSelect fullWidth variant="secondary">
            <Label htmlFor={`${formId}-remember`}>{common.rememberPassword}</Label>
            <NativeSelect.Trigger id={`${formId}-remember`} value={persistence} disabled={pending}
              onChange={(event) => setPersistence(event.target.value as RdpCredentialPersistence)}>
              <NativeSelect.Option value="none">{common.doNotSave}</NativeSelect.Option>
              <NativeSelect.Option value="session">{common.untilQuit}</NativeSelect.Option>
              <NativeSelect.Option value="secure" disabled={!securePersistenceAvailable}>{common.saveSecurely}</NativeSelect.Option>
            </NativeSelect.Trigger>
          </NativeSelect>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </form>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" isDisabled={pending} onPress={onClose}>{common.cancel}</Button>
        <Button type="submit" form={formId} isPending={pending} isDisabled={pending || !password}>{common.connect}</Button>
      </Modal.Footer>
    </Modal.Dialog></Modal.Container>
  </Modal.Backdrop>;
}
