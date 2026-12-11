import { Button as ClassicButton } from "@heroui/react";
import { Button as EvaButton } from "@ui-sdk/react/button";
import type { ReactNode } from "react";

import { useEvaInterface } from "./use-eva-interface";
import { evaButtonVariants } from "./button-variants";

interface ActionButtonProps {
  children: ReactNode;
  variant?: keyof typeof evaButtonVariants;
  size?: "sm" | "md" | "lg";
  isDisabled?: boolean;
  isPending?: boolean;
  onPress: () => void;
}

/** Standalone actions. Compound triggers have their own keyboard and popup contracts. */
export function ActionButton(props: ActionButtonProps): React.JSX.Element {
  if (!useEvaInterface()) return <ClassicButton {...props} />;
  const { children, isDisabled = false, isPending = false, onPress, size = "md", variant = "primary" } = props;
  return (
    <EvaButton
      className="eu-btn"
      data-size={size}
      data-variant={evaButtonVariants[variant]}
      data-appearance={variant}
      disabled={isDisabled || isPending}
      focusableWhenDisabled={isPending && !isDisabled}
      type="button"
      onClick={onPress}
      {...(isPending ? { "aria-busy": true, "data-pending": "" } : {})}
    >
      {children}
    </EvaButton>
  );
}
