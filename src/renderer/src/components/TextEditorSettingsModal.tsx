import { faGear } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  Button,
  Description,
  Label,
  ListBox,
  Modal,
  NumberField,
  ScrollShadow,
  Select,
} from "../eva/controls";

import {
  DEFAULT_TEXT_EDITOR_SETTINGS,
  TEXT_EDITOR_FONTS,
  TEXT_EDITOR_FONT_SIZE_MAX,
  TEXT_EDITOR_FONT_SIZE_MIN,
  TEXT_EDITOR_TAB_SIZE_MAX,
  TEXT_EDITOR_TAB_SIZE_MIN,
  isTextEditorFontId,
  isTextEditorLineNumbers,
  isTextEditorRenderWhitespace,
  parseTextEditorSettingsValues,
  type TextEditorSettingsValues,
} from "../../../shared/text-editor-settings-contracts";
import { SettingsSwitchRow } from "./FormControls";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { editorSettingsCopy } from "../i18n/editor-settings-copy";
import { formatMessage } from "../i18n/messages";

export interface TextEditorSettingsModalProps {
  readonly draft: TextEditorSettingsValues;
  readonly error?: string | undefined;
  readonly isOpen: boolean;
  readonly isSaving?: boolean;
  readonly onDraftChange: (settings: TextEditorSettingsValues) => void;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly onSave: () => void;
}

export function TextEditorSettingsModal({
  draft,
  error,
  isOpen,
  isSaving = false,
  onDraftChange,
  onOpenChange,
  onSave,
}: TextEditorSettingsModalProps): React.JSX.Element {
  const copy = useLocalizedCopy(editorSettingsCopy);
  const lineNumberOptions = [
    { id: "on", label: copy.on },
    { id: "relative", label: copy.relative },
    { id: "off", label: copy.off },
  ] as const;
  const whitespaceOptions = [
    { id: "none", label: copy.none },
    { id: "selection", label: copy.selection },
    { id: "boundary", label: copy.boundary },
    { id: "trailing", label: copy.trailing },
    { id: "all", label: copy.all },
  ] as const;
  const selectedFont = TEXT_EDITOR_FONTS.find(({ id }) => id === draft.fontId);
  const validFontSize = integerInRange(draft.fontSize, TEXT_EDITOR_FONT_SIZE_MIN, TEXT_EDITOR_FONT_SIZE_MAX);
  const validTabSize = integerInRange(draft.tabSize, TEXT_EDITOR_TAB_SIZE_MIN, TEXT_EDITOR_TAB_SIZE_MAX);
  const validSettings = isValidSettings(draft);

  return (
    <Modal.Backdrop
      isDismissable={!isSaving}
      isKeyboardDismissDisabled={isSaving}
      isOpen={isOpen}
      variant="blur"
      onOpenChange={(open) => {
        if (open || !isSaving) onOpenChange(open);
      }}
    >
      <Modal.Container placement="center" scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-[720px]">
          <Modal.CloseTrigger isDisabled={isSaving} />
          <Modal.Header className="flex-row items-start pr-10">
            <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden icon={faGear} />
            </Modal.Icon>
            <div className="min-w-0">
              <Modal.Heading>{copy.heading}</Modal.Heading>
              <p className="mt-1 text-sm leading-5 text-muted">
                {copy.description}
              </p>
            </div>
          </Modal.Header>

          <Modal.Body
            className="flex flex-col gap-6"
            render={(props) => <ScrollShadow {...props} hideScrollBar={false} size={28} />}
          >
            <section aria-labelledby="text-editor-settings-typography" className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground" id="text-editor-settings-typography">
                  {copy.typography}
                </h3>
                <p className="mt-1 text-xs leading-5 text-muted">
                  {copy.typographyDescription}
                </p>
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <Select
                  fullWidth
                  isDisabled={isSaving}
                  value={draft.fontId}
                  variant="secondary"
                  onChange={(value) => {
                    if (isTextEditorFontId(value)) onDraftChange({ ...draft, fontId: value });
                  }}
                >
                  <Label>{copy.fontFamily}</Label>
                  <Select.Trigger>
                    <Select.Value>{selectedFont?.label}</Select.Value>
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {TEXT_EDITOR_FONTS.map((font) => (
                        <ListBox.Item id={font.id} key={font.id} textValue={font.label}>
                          <span style={{ fontFamily: `"${font.family}", monospace` }}>{font.label}</span>
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                  <Description>{copy.embeddedFont}</Description>
                </Select>

                <NumberSetting
                  description={formatMessage(copy.pixelRange, { min: String(TEXT_EDITOR_FONT_SIZE_MIN), max: String(TEXT_EDITOR_FONT_SIZE_MAX) })}
                  invalid={!validFontSize}
                  label={copy.fontSize}
                  max={TEXT_EDITOR_FONT_SIZE_MAX}
                  min={TEXT_EDITOR_FONT_SIZE_MIN}
                  value={draft.fontSize}
                  disabled={isSaving}
                  onChange={(fontSize) => onDraftChange({ ...draft, fontSize })}
                />

                <NumberSetting
                  description={formatMessage(copy.spacesPerIndent, { min: String(TEXT_EDITOR_TAB_SIZE_MIN), max: String(TEXT_EDITOR_TAB_SIZE_MAX) })}
                  invalid={!validTabSize}
                  label={copy.tabSize}
                  max={TEXT_EDITOR_TAB_SIZE_MAX}
                  min={TEXT_EDITOR_TAB_SIZE_MIN}
                  value={draft.tabSize}
                  disabled={isSaving}
                  onChange={(tabSize) => onDraftChange({ ...draft, tabSize })}
                />

                <Select
                  fullWidth
                  isDisabled={isSaving}
                  value={draft.lineNumbers}
                  variant="secondary"
                  onChange={(value) => {
                    if (isTextEditorLineNumbers(value)) onDraftChange({ ...draft, lineNumbers: value });
                  }}
                >
                  <Label>{copy.lineNumbers}</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {lineNumberOptions.map((option) => (
                        <ListBox.Item id={option.id} key={option.id} textValue={option.label}>
                          {option.label}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>

                <Select
                  fullWidth
                  isDisabled={isSaving}
                  value={draft.renderWhitespace}
                  variant="secondary"
                  onChange={(value) => {
                    if (isTextEditorRenderWhitespace(value)) {
                      onDraftChange({ ...draft, renderWhitespace: value });
                    }
                  }}
                >
                  <Label>{copy.visibleWhitespace}</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {whitespaceOptions.map((option) => (
                        <ListBox.Item id={option.id} key={option.id} textValue={option.label}>
                          {option.label}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                  <Description>{copy.whitespaceDescription}</Description>
                </Select>
              </div>
            </section>

            <section aria-labelledby="text-editor-settings-features" className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground" id="text-editor-settings-features">
                  {copy.features}
                </h3>
                <p className="mt-1 text-xs leading-5 text-muted">
                  {copy.featuresDescription}
                </p>
              </div>
              <div className="grid gap-px overflow-hidden rounded-xl bg-surface-secondary p-1 sm:grid-cols-2">
                <SettingsSwitchRow disabled={isSaving} label={copy.minimap}
                  description={copy.minimapDescription} selected={draft.minimap}
                  onChange={(minimap) => onDraftChange({ ...draft, minimap })} />
                <SettingsSwitchRow disabled={isSaving} label={copy.wordWrap}
                  description={copy.wordWrapDescription} selected={draft.wordWrap}
                  onChange={(wordWrap) => onDraftChange({ ...draft, wordWrap })} />
                <SettingsSwitchRow disabled={isSaving} label={copy.insertSpaces}
                  description={copy.insertSpacesDescription} selected={draft.insertSpaces}
                  onChange={(insertSpaces) => onDraftChange({ ...draft, insertSpaces })} />
                <SettingsSwitchRow disabled={isSaving} label={copy.stickyScroll}
                  description={copy.stickyScrollDescription} selected={draft.stickyScroll}
                  onChange={(stickyScroll) => onDraftChange({ ...draft, stickyScroll })} />
                <SettingsSwitchRow disabled={isSaving} label={copy.bracketColors}
                  description={copy.bracketColorsDescription} selected={draft.bracketPairColorization}
                  onChange={(bracketPairColorization) => onDraftChange({ ...draft, bracketPairColorization })} />
                <SettingsSwitchRow disabled={isSaving} label={copy.fontLigatures}
                  description={copy.fontLigaturesDescription} selected={draft.fontLigatures}
                  onChange={(fontLigatures) => onDraftChange({ ...draft, fontLigatures })} />
              </div>
            </section>

            {error ? <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger-soft-foreground" role="alert">
              {error}
            </p> : null}
          </Modal.Body>

          <Modal.Footer className="flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
            <Button
              isDisabled={isSaving || sameSettings(draft, DEFAULT_TEXT_EDITOR_SETTINGS)}
              size="sm"
              variant="tertiary"
              onPress={() => onDraftChange({ ...DEFAULT_TEXT_EDITOR_SETTINGS })}
            >
              {copy.resetDefaults}
            </Button>
            <div className="flex items-center justify-end gap-2">
              <Button isDisabled={isSaving} size="sm" variant="secondary" onPress={() => onOpenChange(false)}>
                {copy.cancel}
              </Button>
              <Button isDisabled={!validSettings} isPending={isSaving} size="sm" onPress={onSave}>
                {copy.save}
              </Button>
            </div>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function NumberSetting({
  description,
  disabled,
  invalid,
  label,
  max,
  min,
  onChange,
  value,
}: {
  readonly description: string;
  readonly disabled: boolean;
  readonly invalid: boolean;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly value: number;
}): React.JSX.Element {
  return (
    <NumberField
      commitBehavior="validate"
      formatOptions={{ useGrouping: false }}
      isDisabled={disabled}
      isInvalid={invalid}
      maxValue={max}
      minValue={min}
      step={1}
      value={value}
      variant="secondary"
      onChange={(next) => onChange(Number.isFinite(next) ? Math.trunc(next) : 0)}
    >
      <Label>{label}</Label>
      <NumberField.Group className="grid-cols-1">
        <NumberField.Input />
      </NumberField.Group>
      <Description>{description}</Description>
    </NumberField>
  );
}

function isValidSettings(settings: TextEditorSettingsValues): boolean {
  try {
    parseTextEditorSettingsValues(settings);
    return true;
  } catch {
    return false;
  }
}

function integerInRange(value: number, min: number, max: number): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function sameSettings(left: TextEditorSettingsValues, right: TextEditorSettingsValues): boolean {
  return left.fontId === right.fontId &&
    left.fontSize === right.fontSize &&
    left.tabSize === right.tabSize &&
    left.insertSpaces === right.insertSpaces &&
    left.minimap === right.minimap &&
    left.wordWrap === right.wordWrap &&
    left.lineNumbers === right.lineNumbers &&
    left.renderWhitespace === right.renderWhitespace &&
    left.stickyScroll === right.stickyScroll &&
    left.bracketPairColorization === right.bracketPairColorization &&
    left.fontLigatures === right.fontLigatures;
}
