import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  getLocalTimeZone,
  parseAbsolute,
  parseDateTime,
  toZoned,
  type DateValue,
  type ZonedDateTime,
} from "@internationalized/date";
import {
  Button,
  Calendar,
  DateField,
  DatePicker,
  Description,
  FieldError,
  Input,
  Label,
  ListBox,
  Select,
  TextArea,
  TextField,
  TimeField,
} from "../eva/controls";
import { CellSwitch } from "@heroui-pro/react";
import { Switch as EvaSwitch, SwitchThumb } from "@ui-sdk/react/switch";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { useId, type ReactNode } from "react";
import { useEvaInterface } from "../eva/use-eva-interface";
import "../eva/settings-switch.css";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { formatMessage } from "../i18n/messages";
import { terminalCommonCopy } from "../i18n/terminal-common-copy";

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  description?: string;
  error?: string | undefined;
  placeholder?: string;
  type?: "text" | "number" | "password";
  min?: number;
  max?: number;
  required?: boolean;
  disabled?: boolean;
  mono?: boolean;
  name?: string;
}

export function parseAbsoluteDateTimeValue(value: string): ZonedDateTime | null {
  const normalized = value.trim();
  if (!normalized) return null;

  try {
    return parseAbsolute(normalized, getLocalTimeZone());
  } catch {
    // Preserve legacy values produced by the former datetime-local input. New
    // selections are always serialized as absolute RFC 3339 timestamps.
    try {
      return toZoned(parseDateTime(normalized), getLocalTimeZone());
    } catch {
      return null;
    }
  }
}

export function serializeAbsoluteDateTimeValue(value: DateValue | null): string {
  if (!value) return "";
  return toZoned(value, getLocalTimeZone()).toAbsoluteString();
}

interface DateTimePickerFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  description?: string;
  error?: string | undefined;
  disabled?: boolean;
  name?: string;
}

export function DateTimePickerField({
  label,
  value,
  onChange,
  description,
  error,
  disabled,
  name,
}: DateTimePickerFieldProps) {
  const copy = useLocalizedCopy(terminalCommonCopy);
  const dateValue = parseAbsoluteDateTimeValue(value);

  return (
    <DatePicker
      className="w-full"
      granularity="minute"
      name={name ?? label.toLowerCase().replaceAll(" ", "-")}
      value={dateValue}
      isInvalid={Boolean(error)}
      {...(disabled ? { isDisabled: true } : {})}
      onChange={(nextValue) => onChange(serializeAbsoluteDateTimeValue(nextValue))}
    >
      {({ state }) => (
        <>
          <Label>{label}</Label>
          <DateField.Group fullWidth variant="secondary">
            <DateField.Input>
              {(segment) => <DateField.Segment segment={segment} />}
            </DateField.Input>
            <DateField.Suffix>
              <DatePicker.Trigger>
                <DatePicker.TriggerIndicator />
              </DatePicker.Trigger>
            </DateField.Suffix>
          </DateField.Group>
          {description ? <Description>{description}</Description> : null}
          {error ? <FieldError>{error}</FieldError> : null}
          <DatePicker.Popover>
            <Calendar aria-label={formatMessage(copy.calendar, { label })}>
              <Calendar.Header>
                <Calendar.YearPickerTrigger>
                  <Calendar.YearPickerTriggerHeading />
                  <Calendar.YearPickerTriggerIndicator />
                </Calendar.YearPickerTrigger>
                <Calendar.NavButton slot="previous" />
                <Calendar.NavButton slot="next" />
              </Calendar.Header>
              <Calendar.Grid>
                <Calendar.GridHeader>
                  {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
                </Calendar.GridHeader>
                <Calendar.GridBody>
                  {(date) => <Calendar.Cell date={date} />}
                </Calendar.GridBody>
              </Calendar.Grid>
              <Calendar.YearPickerGrid>
                <Calendar.YearPickerGridBody>
                  {({ year, formattedYear }) => (
                    <Calendar.YearPickerCell year={year}>{formattedYear}</Calendar.YearPickerCell>
                  )}
                </Calendar.YearPickerGridBody>
              </Calendar.YearPickerGrid>
            </Calendar>
            <div className="flex items-end justify-between gap-3 border-t border-separator p-3">
              <TimeField
                className="min-w-0"
                granularity="minute"
                value={state.timeValue}
                onChange={(nextValue) => {
                  if (nextValue) state.setTimeValue(nextValue);
                }}
              >
                <Label>{copy.time}</Label>
                <TimeField.Group variant="secondary">
                  <TimeField.Input>
                    {(segment) => <TimeField.Segment segment={segment} />}
                  </TimeField.Input>
                </TimeField.Group>
              </TimeField>
              <Button
                size="sm"
                variant="ghost"
                onPress={() => {
                  state.setValue(null);
                  state.setOpen(false);
                }}
              >
                {copy.clear}
              </Button>
            </div>
          </DatePicker.Popover>
        </>
      )}
    </DatePicker>
  );
}

export function Field({
  label,
  value,
  onChange,
  description,
  error,
  placeholder,
  type = "text",
  min,
  max,
  required,
  disabled,
  mono,
  name,
}: FieldProps) {
  return (
    <TextField
      fullWidth
      variant="secondary"
      name={name ?? label.toLowerCase().replaceAll(" ", "-")}
      isInvalid={Boolean(error)}
      value={value}
      onChange={onChange}
      type={type}
      {...(required ? { isRequired: true } : {})}
      {...(disabled ? { isDisabled: true } : {})}
    >
      <Label>{label}</Label>
      <Input
        {...(mono ? { className: "font-mono text-xs" } : {})}
        {...(placeholder ? { placeholder } : {})}
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
      />
      {description ? <Description>{description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}

interface AreaFieldProps extends Omit<FieldProps, "type" | "min" | "max"> {
  rows?: number;
  action?: ReactNode;
}

export function AreaField({
  label,
  value,
  onChange,
  description,
  error,
  placeholder,
  rows = 4,
  required,
  mono,
  name,
  action,
}: AreaFieldProps) {
  return (
    <TextField
      fullWidth
      variant="secondary"
      name={name ?? label.toLowerCase().replaceAll(" ", "-")}
      isInvalid={Boolean(error)}
      value={value}
      onChange={onChange}
      {...(required ? { isRequired: true } : {})}
    >
      <div className="flex items-center justify-between gap-3">
        <Label>{label}</Label>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <TextArea
        {...(mono ? { className: "font-mono text-xs" } : {})}
        {...(placeholder ? { placeholder } : {})}
        rows={rows}
      />
      {description ? <Description>{description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}

export interface SelectFieldOption<Value extends string = string> {
  value: Value;
  label: string;
  icon: IconDefinition;
}

interface SelectFieldProps<Value extends string> {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: readonly SelectFieldOption<Value>[];
  description?: string;
  disabled?: boolean;
  error?: string | undefined;
}

const EMPTY_SELECT_KEY = "__sliver_empty_option__";

function optionKey(value: string): string {
  return value === "" ? EMPTY_SELECT_KEY : value;
}

export function selectFieldValueFromKey<Value extends string>(
  options: readonly Pick<SelectFieldOption<Value>, "value">[],
  key: unknown,
): Value | undefined {
  if (typeof key !== "string" && typeof key !== "number") return undefined;
  const normalizedKey = String(key);
  return options.find((option) => optionKey(option.value) === normalizedKey)?.value;
}

export function SelectField<Value extends string>({
  label,
  value,
  onChange,
  options,
  description,
  disabled,
  error,
}: SelectFieldProps<Value>) {
  const selectedOption = options.find((option) => option.value === value);

  return (
    <Select
      fullWidth
      variant="secondary"
      value={optionKey(value)}
      isInvalid={Boolean(error)}
      {...(disabled ? { isDisabled: true } : {})}
      onChange={(nextValue) => {
        const selectedValue = selectFieldValueFromKey(options, nextValue);
        if (selectedValue !== undefined) onChange(selectedValue);
      }}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value>
          {selectedOption ? (
            <span className="flex min-w-0 items-center gap-2">
              <FontAwesomeIcon
                aria-hidden
                icon={selectedOption.icon}
                className="size-3.5 shrink-0 text-muted"
              />
              <span className="truncate">{selectedOption.label}</span>
            </span>
          ) : null}
        </Select.Value>
        <Select.Indicator>
          <FontAwesomeIcon icon={faChevronDown} className="size-3" />
        </Select.Indicator>
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((option) => (
            <ListBox.Item
              key={option.value}
              id={optionKey(option.value)}
              textValue={option.label}
            >
              <span className="flex min-w-0 items-center gap-2">
                <FontAwesomeIcon
                  aria-hidden
                  icon={option.icon}
                  className="size-3.5 shrink-0 text-muted"
                />
                <span className="truncate">{option.label}</span>
              </span>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
      {description ? <Description>{description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </Select>
  );
}

interface SwitchRowProps {
  label: string;
  description: string;
  icon?: IconDefinition;
  selected: boolean;
  onChange: (selected: boolean) => void;
  disabled?: boolean;
}

export function SettingsSwitchRow(props: SwitchRowProps) {
  const eva = useEvaInterface();
  const id = useId();
  if (!eva) return <SwitchRow {...props} />;

  const { label, description, icon, selected, onChange, disabled = false } = props;
  return (
    <div className="eva-settings-switch">
      <label className="eu-switch-row" htmlFor={id}>
        {icon ? <FontAwesomeIcon aria-hidden className="size-5 shrink-0 text-muted" icon={icon} /> : null}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="eu-check-label" id={`${id}-label`}>{label}</span>
          <span className="text-xs leading-5 text-muted" id={`${id}-description`}>{description}</span>
        </span>
      </label>
      <EvaSwitch
        id={id}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
        checked={selected}
        className="eu-switch"
        disabled={disabled}
        onCheckedChange={(checked) => onChange(checked)}
      >
        <SwitchThumb className="eu-switch-thumb" />
      </EvaSwitch>
    </div>
  );
}

export function SwitchRow({
  label,
  description,
  icon,
  selected,
  onChange,
  disabled,
}: SwitchRowProps) {
  return (
    <CellSwitch
      aria-label={label}
      className="h-full w-full"
      isSelected={selected}
      onChange={onChange}
      {...(disabled ? { isDisabled: true } : {})}
    >
      <CellSwitch.Trigger className="h-full min-h-14 items-center border-0 bg-transparent px-2 py-2.5 shadow-none data-[hovered=true]:bg-default">
        {icon ? <FontAwesomeIcon aria-hidden className="size-5 shrink-0 text-muted" icon={icon} /> : null}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-start">
          <span className="text-sm font-medium text-foreground">{label}</span>
          <span className="text-xs leading-5 text-muted">{description}</span>
        </span>
        <CellSwitch.Control className="ml-auto shrink-0" />
      </CellSwitch.Trigger>
    </CellSwitch>
  );
}
