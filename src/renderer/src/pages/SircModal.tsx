import type { ReactNode } from "react";
import { Modal } from "@heroui/react";
import "./sirc-modal.css";

interface SircModalProps {
  title: string;
  dark: boolean;
  isBusy: boolean;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}

/** Keep accessible overlay behavior while isolating sIRC's portal appearance. */
export function SircModal({ title, dark, isBusy, wide = false, onClose, children, footer }: SircModalProps) {
  return <Modal isOpen onOpenChange={open => { if (!open && !isBusy) onClose(); }}>
    <Modal.Backdrop className="sirc-modal" data-dark={dark} variant="transparent"
      data-application-context-menu-appearance={dark ? "sirc-dark" : "sirc-light"}
      isDismissable={!isBusy} isKeyboardDismissDisabled={isBusy}>
      <Modal.Container className="sirc-modal-container" placement="center" scroll="inside" size={wide ? "lg" : "md"}>
        <Modal.Dialog className="sirc-dialog" data-wide={wide} aria-busy={isBusy}>
          <Modal.Header><Modal.Heading>{title}</Modal.Heading></Modal.Header>
          <Modal.Body>{children}</Modal.Body>
          <Modal.Footer>{footer}</Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  </Modal>;
}
