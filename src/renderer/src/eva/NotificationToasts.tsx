import { Spinner, Toast, type ToastProps } from "@heroui/react";
import { Button as AriaButton } from "react-aria-components/Button";
import { Button } from "./controls";
import { useEvaInterface } from "./use-eva-interface";

const banners = {
  default: { tone: "amber", label: "通知" },
  accent: { tone: "amber", label: "情報" },
  success: { tone: "mint", label: "完了" },
  warning: { tone: "amber", label: "警告" },
  danger: { tone: "emergency", label: "異常" },
} as const;

// Keep the same measured stack item and live region when switching themes.
// The EVA banner replaces the default indicator, message layout and close control.
function renderEvaToast({ toast }: Pick<ToastProps, "toast">) {
  const { title, description, variant = "default", indicator, isLoading, actionProps } = toast.content;
  const { tone, label } = banners[variant];
  const icon = isLoading ? <Spinner color="current" size="sm" /> : indicator;

  return (
    <Toast toast={toast} variant={variant} className="eu-toast" data-variant={tone}>
      {indicator !== null && (icon === undefined ? (
        <span className="eu-toast-jp" lang="ja" aria-hidden="true">{label}</span>
      ) : (
        <Toast.Indicator>{icon}</Toast.Indicator>
      ))}
      <Toast.Content className="eu-toast-msg">
        {title != null && <Toast.Title elementType="div">{title}</Toast.Title>}
        {description != null && <Toast.Description elementType="div">{description}</Toast.Description>}
      </Toast.Content>
      {actionProps?.children && <Button {...actionProps} data-toast-action="" />}
      <AriaButton slot="close" className="eu-toast-x">×</AriaButton>
    </Toast>
  );
}

export function NotificationToasts() {
  const eva = useEvaInterface();
  return (
    <Toast.Provider placement="bottom" maxVisibleToasts={4}>
      {eva ? renderEvaToast : undefined}
    </Toast.Provider>
  );
}
