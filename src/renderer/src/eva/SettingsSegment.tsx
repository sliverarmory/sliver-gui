import { Segment } from "@heroui-pro/react/segment";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { useLayoutEffect, useRef, type Key } from "react";

interface SettingsSegmentProps<T extends string> {
  "aria-label"?: string;
  "aria-labelledby"?: string;
  eva: boolean;
  value: T;
  options: readonly (readonly [T, string])[];
  disabled: boolean;
  onChange: (value: T) => void;
}

export function SettingsSegment<T extends string>({
  eva, value, options, disabled, onChange, ...label
}: SettingsSegmentProps<T>) {
  const group = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ value: T; eva: boolean } | null>(null);
  const select = (key: Key | null) => {
    const option = options.find(([id]) => id === key);
    if (!option || disabled) return;
    if (group.current?.contains(document.activeElement)) pendingFocus.current = { value: option[0], eva };
    onChange(option[0]);
  };

  // A save can disable the focused option, and switching interfaces replaces
  // the whole group. Restore focus only if it hasn't moved to another control.
  useLayoutEffect(() => {
    if (disabled || pendingFocus.current === null) return;
    const pending = pendingFocus.current;
    pendingFocus.current = null;
    if (pending.eva !== eva && pending.value === value && document.activeElement === document.body) {
      group.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus({ preventScroll: true });
    }
  }, [disabled, eva, value]);

  if (eva) {
    return <SegmentedControl ref={group} {...label} className="eu-seg w-fit shrink-0 aria-disabled:opacity-50"
      disabled={disabled} value={value} onValueChange={select}>
      {options.map(([id, text]) => <SegmentedControlItem className="eu-seg-item" key={id} value={id}>{text}</SegmentedControlItem>)}
    </SegmentedControl>;
  }
  return <Segment ref={group} {...label} className="w-fit shrink-0"
    isDisabled={disabled} selectedKey={value} onSelectionChange={select}>
    {options.map(([id, text]) => <Segment.Item key={id} id={id}>{text}</Segment.Item>)}
  </Segment>;
}
