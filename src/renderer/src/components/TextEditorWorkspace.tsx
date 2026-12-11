import {
  faArrowPointer,
  faArrowRotateLeft,
  faArrowRotateRight,
  faCopy,
  faGear,
  faPaste,
  faScissors,
  faTrashCan,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Button, Tooltip, toast } from "../eva/controls";
import { EvaStatusPlate } from "../eva/upstream/sync/status-plate";
import { useEvaInterface } from "../eva/use-eva-interface";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { DEFAULT_APPLICATION_SETTINGS_STATE } from "../../../shared/application-settings-contracts";
import {
  DEFAULT_TEXT_EDITOR_SETTINGS,
  TEXT_EDITOR_FONTS,
  type TextEditorSettingsValues,
} from "../../../shared/text-editor-settings-contracts";
import {
  defaultKeyboardShortcut,
  matchesKeyboardShortcut,
  resolveKeyboardShortcut,
  type KeyboardShortcutAction,
  type KeyboardShortcutSettings,
} from "../../../shared/keyboard-shortcuts";
import type { TextEditorDocument } from "../../../shared/text-editor-contracts";
import { shortcutAriaKeyShortcuts } from "../navigation-shortcuts";
import {
  detectMonacoLanguage,
  monacoLanguageOptions,
  type MonacoLanguageOption,
} from "../editor/monaco-language-catalog";
import { formatCommandPaletteShortcut, isApplePlatform } from "./CommandPaletteShortcut";
import { CodeEditor, type CodeEditorHandle, type CodeEditorKeybindings } from "./CodeEditor";
import { useApplicationContextMenuScope } from "./ApplicationContextMenu";
import { TextEditorLanguageSelector } from "./TextEditorLanguageSelector";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { editorWorkspaceCopy } from "../i18n/editor-workspace-copy";
import { formatMessage } from "../i18n/messages";

export interface TextEditorWorkspaceProps {
  /** Mount with key={document.id} when replacing a document. */
  document: TextEditorDocument;
  theme?: "light" | "dark";
  onSave: (text: string, saveAs: boolean) => Promise<{ title: string } | null>;
  onOpen?: () => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
  shortcuts?: KeyboardShortcutSettings;
  editorSettings?: TextEditorSettingsValues;
  onEditorSettingsChange?: (settings: TextEditorSettingsValues) => void;
  onOpenSettings?: () => void;
}

const FALLBACK_LANGUAGES: readonly MonacoLanguageOption[] = [
  { id: "plaintext", label: "Plain Text", aliases: ["text"], extensions: [".txt"], filenames: [] },
  { id: "xml", label: "XML", aliases: [], extensions: [".xml"], filenames: [] },
  { id: "json", label: "JSON", aliases: [], extensions: [".json"], filenames: [] },
  { id: "markdown", label: "Markdown", aliases: ["md"], extensions: [".md"], filenames: [] },
  { id: "yaml", label: "YAML", aliases: ["yml"], extensions: [".yaml"], filenames: [] },
  { id: "html", label: "HTML", aliases: [], extensions: [".html"], filenames: [] },
  { id: "css", label: "CSS", aliases: [], extensions: [".css"], filenames: [] },
  { id: "shell", label: "Bash", aliases: ["shell", "sh"], extensions: [".sh", ".bash"], filenames: [] },
  { id: "powershell", label: "PowerShell", aliases: ["ps1", "pwsh"], extensions: [".ps1"], filenames: [] },
  { id: "javascript", label: "JavaScript", aliases: ["js"], extensions: [".js"], filenames: [] },
  { id: "typescript", label: "TypeScript", aliases: ["ts"], extensions: [".ts"], filenames: [] },
];

const TEXT_EDITOR_SHORTCUT_ACTIONS = [
  "textEditorOpen", "textEditorSaveAs", "textEditorSave", "textEditorUndo",
  "textEditorRedo", "textEditorFind", "textEditorReplace", "textEditorWordWrap",
  "textEditorCommandPalette", "textEditorSettings",
] as const satisfies readonly KeyboardShortcutAction[];
type TextEditorShortcutAction = (typeof TEXT_EDITOR_SHORTCUT_ACTIONS)[number];

const DOCUMENT_STATUS_TONES = { readOnly: "neutral", saving: "neutral", unsavedChanges: "warn", saved: "ok" } as const;

/** Document UI only: callers own persistence and native-window lifecycle. */
export function TextEditorWorkspace({
  document,
  theme = "dark",
  onSave,
  onOpen,
  onDirtyChange,
  shortcuts = DEFAULT_APPLICATION_SETTINGS_STATE,
  editorSettings,
  onEditorSettingsChange,
  onOpenSettings,
}: TextEditorWorkspaceProps): React.JSX.Element {
  const copy = useLocalizedCopy(editorWorkspaceCopy);
  const eva = useEvaInterface();
  const applicationLanguage = useApplicationLanguage();
  const [text, setText] = useState(document.text);
  const [savedText, setSavedText] = useState(document.text);
  const [title, setTitle] = useState(document.title);
  const [language, setLanguage] = useState(document.language || "plaintext");
  const [languages, setLanguages] = useState<readonly MonacoLanguageOption[]>(FALLBACK_LANGUAGES);
  const [localEditorSettings, setLocalEditorSettings] = useState<TextEditorSettingsValues>(DEFAULT_TEXT_EDITOR_SETTINGS);
  const [cursor, setCursor] = useState({ lineNumber: 1, column: 1 });
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState<"save" | "open" | null>(null);
  const [error, setError] = useState<string>();
  const [editorMenu, setEditorMenu] = useState({
    documentTarget: true,
    canUndo: false,
    canRedo: false,
    hasSelection: false,
    hasText: document.text.length > 0,
  });
  const editor = useRef<CodeEditorHandle>(null);
  const pendingRef = useRef(false);
  const dirtyRef = useRef(false);
  const dirty = text !== savedText;
  const documentStatus = document.readOnly ? "readOnly" : pending === "save" ? "saving" : dirty ? "unsavedChanges" : "saved";
  const readOnly = document.readOnly || pending === "open";
  const editingContext = useRef({ documentId: document.id, readOnly });
  const apple = isApplePlatform();
  const activeEditorSettings = editorSettings ?? localEditorSettings;
  const fontFamily = TEXT_EDITOR_FONTS.find(({ id }) => id === activeEditorSettings.fontId)?.family ?? "Fira Code";
  const updateEditorSettings = useCallback((next: TextEditorSettingsValues): void => {
    if (onEditorSettingsChange) onEditorSettingsChange(next);
    else setLocalEditorSettings(next);
  }, [onEditorSettingsChange]);
  const shortcutFor = (action: TextEditorShortcutAction): string => resolveKeyboardShortcut(action, shortcuts, apple);
  const shortcutLabel = (action: TextEditorShortcutAction): string => formatCommandPaletteShortcut(
    shortcutFor(action),
    apple,
    { macCommandKey: "symbol" },
  );
  const shortcutAria = (action: TextEditorShortcutAction): string => shortcutAriaKeyShortcuts(shortcutFor(action), apple);
  const editorKeybindings = useMemo<CodeEditorKeybindings>(() => ({
    save: resolveKeyboardShortcut("textEditorSave", shortcuts, apple),
    undo: resolveKeyboardShortcut("textEditorUndo", shortcuts, apple),
    redo: resolveKeyboardShortcut("textEditorRedo", shortcuts, apple),
    find: resolveKeyboardShortcut("textEditorFind", shortcuts, apple),
    replace: resolveKeyboardShortcut("textEditorReplace", shortcuts, apple),
    commandPalette: resolveKeyboardShortcut("textEditorCommandPalette", shortcuts, apple),
  }), [apple, shortcuts]);
  const standardShortcut = (key: string): string => apple ? `⌘${key}` : `Ctrl+${key}`;
  editingContext.current = { documentId: document.id, readOnly };
  const copySelection = async (cut: boolean): Promise<void> => {
    const handle = editor.current;
    const selection = handle?.captureSelection();
    if (!handle || !selection?.text || (cut && readOnly)) return;
    try {
      requireClipboardGesture();
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(selection.text);
      if (
        cut && editor.current === handle &&
        editingContext.current.documentId === document.id && !editingContext.current.readOnly
      ) handle.deleteSelection(selection.state);
    } catch {
      toast.danger(cut ? copy.cutFailed : copy.copyFailed, {
        description: copy.clipboardWriteFailed,
      });
    }
  };
  const pasteClipboard = async (): Promise<void> => {
    const handle = editor.current;
    const selection = handle?.captureSelection();
    if (!handle || !selection || readOnly) return;
    try {
      requireClipboardGesture();
      if (!navigator.clipboard?.readText) throw new Error("Clipboard unavailable");
      const clipboardText = await navigator.clipboard.readText();
      if (!clipboardText) return;
      if (
        editor.current !== handle || editingContext.current.documentId !== document.id ||
        editingContext.current.readOnly
      ) return;
      handle.pasteText(clipboardText, selection.state);
    } catch {
      toast.danger(copy.pasteFailed, {
        description: copy.clipboardReadFailed,
      });
    }
  };
  const editorMenuScope = useApplicationContextMenuScope(editorMenu.documentTarget ? {
    builtInPolicy: "inspect-only",
    signalBuiltInPolicyToMain: false,
    actions: [{
      id: "text-editor-undo",
      label: copy.undo,
      icon: faArrowRotateLeft,
      isDisabled: !ready || readOnly || !editorMenu.canUndo,
      shortcut: shortcutLabel("textEditorUndo"),
      onAction: () => editor.current?.undo(),
    }, {
      id: "text-editor-redo",
      label: copy.redo,
      icon: faArrowRotateRight,
      isDisabled: !ready || readOnly || !editorMenu.canRedo,
      shortcut: shortcutLabel("textEditorRedo"),
      onAction: () => editor.current?.redo(),
    }, {
      id: "text-editor-cut",
      label: copy.cut,
      icon: faScissors,
      isDisabled: !ready || readOnly || !editorMenu.hasSelection,
      separatorBefore: true,
      shortcut: standardShortcut("X"),
      onAction: () => copySelection(true),
    }, {
      id: "text-editor-copy",
      label: copy.copy,
      icon: faCopy,
      isDisabled: !ready || !editorMenu.hasSelection,
      shortcut: standardShortcut("C"),
      onAction: () => copySelection(false),
    }, {
      id: "text-editor-paste",
      label: copy.paste,
      icon: faPaste,
      isDisabled: !ready || readOnly,
      shortcut: standardShortcut("V"),
      onAction: pasteClipboard,
    }, {
      id: "text-editor-delete",
      label: copy.delete,
      icon: faTrashCan,
      isDisabled: !ready || readOnly || !editorMenu.hasSelection,
      onAction: () => editor.current?.deleteSelection(),
    }, {
      id: "text-editor-select-all",
      label: copy.selectAll,
      icon: faArrowPointer,
      isDisabled: !ready || !editorMenu.hasText,
      separatorBefore: true,
      shortcut: standardShortcut("A"),
      onAction: () => editor.current?.selectAll(),
    }],
  } : {
    builtInPolicy: "all",
    signalBuiltInPolicyToMain: false,
    actions: [],
  });
  dirtyRef.current = dirty;

  const updateEditorMenu = (target: EventTarget | null): void => {
    if (isMonacoOverlayEditable(target)) {
      setEditorMenu((current) => current.documentTarget ? { ...current, documentTarget: false } : current);
      return;
    }
    const state = editor.current?.contextMenuState();
    setEditorMenu({
      documentTarget: true,
      canUndo: state?.canUndo ?? false,
      canRedo: state?.canRedo ?? false,
      hasSelection: state?.hasSelection ?? false,
      hasText: state?.hasText ?? text.length > 0,
    });
  };

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    let active = true;
    void import("../editor/monaco-runtime").then((runtime) => {
      if (!active) return;
      const definitions = runtime.monaco.languages.getLanguages();
      const options = monacoLanguageOptions(definitions);
      setLanguages(options);
      setLanguage((current) => {
        if (current !== "plaintext" && options.some(({ id }) => id === current)) return current;
        return detectMonacoLanguage(document.title, document.text, definitions) ??
          (options.some(({ id }) => id === document.language) ? document.language : "plaintext");
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [document.language, document.text, document.title]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent): void => {
      if (!dirtyRef.current && !pendingRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, []);

  const save = useCallback(async (saveAs = false): Promise<void> => {
    if (pendingRef.current || document.readOnly || (saveAs && (document.remote || document.website)) || !ready || (!dirty && !saveAs)) return;
    pendingRef.current = true;
    setPending("save");
    setError(undefined);
    // This snapshot is the only saved baseline, even if typing continues.
    const snapshot = text;
    try {
      const result = await onSave(snapshot, saveAs);
      if (result) {
        setSavedText(snapshot);
        setTitle(result.title);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.saveFailed);
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }, [copy, dirty, document.readOnly, document.remote, document.website, onSave, ready, text]);

  const open = useCallback(async (): Promise<void> => {
    if (!onOpen || document.remote || document.website || pendingRef.current) return;
    pendingRef.current = true;
    setPending("open");
    setError(undefined);
    try { await onOpen(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : copy.openFailed); }
    finally { pendingRef.current = false; setPending(null); }
  }, [copy, document.remote, document.website, onOpen]);

  useEffect(() => {
    const run = (action: TextEditorShortcutAction): void => {
      switch (action) {
        case "textEditorOpen": void open(); break;
        case "textEditorSaveAs": void save(true); break;
        case "textEditorSave": void save(); break;
        case "textEditorUndo": editor.current?.undo(); break;
        case "textEditorRedo": editor.current?.redo(); break;
        case "textEditorFind": editor.current?.find(); break;
        case "textEditorReplace": editor.current?.replace(); break;
        case "textEditorWordWrap": updateEditorSettings({
          ...activeEditorSettings,
          wordWrap: !activeEditorSettings.wordWrap,
        }); break;
        case "textEditorCommandPalette": editor.current?.commandPalette(); break;
        case "textEditorSettings": onOpenSettings?.(); break;
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      if (preservesOverlayEditing(event, apple)) return;
      const action = TEXT_EDITOR_SHORTCUT_ACTIONS.find((candidate) =>
        matchesKeyboardShortcut(shortcutFor(candidate), event, apple));
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) run(action);
        return;
      }
      // When a binding is changed, consume its old default before Monaco or
      // Chromium can continue handling the stale shortcut.
      const displaced = TEXT_EDITOR_SHORTCUT_ACTIONS.some((candidate) => {
        const configured = shortcutFor(candidate);
        const original = defaultKeyboardShortcut(candidate, apple);
        return configured !== original && matchesKeyboardShortcut(original, event, apple);
      });
      if (displaced) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [activeEditorSettings, apple, onOpenSettings, open, save, shortcuts, updateEditorSettings]);
  const eol = useMemo(() => {
    const endings = new Set(text.match(/\r\n|\r|\n/gu));
    if (endings.size > 1) return copy.mixedEol;
    return endings.has("\r\n") ? "CRLF" : endings.has("\r") ? "CR" : "LF";
  }, [copy, text]);

  return <div className="text-editor-window flex h-full min-h-0 min-w-0 flex-1 flex-col" aria-label={copy.workspace}>
    <header className="text-editor-header flex shrink-0 flex-wrap items-center justify-between gap-2 pe-4 ps-[var(--text-editor-header-start,1rem)] py-2">
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <h1 className="truncate text-base font-semibold" title={title}>{title}</h1>
        {eva
          ? <EvaStatusPlate className="shrink-0" label={copy[documentStatus]} tone={DOCUMENT_STATUS_TONES[documentStatus]} />
          : <p className="shrink-0 text-xs text-muted" role="status">{copy[documentStatus]}</p>}
      </div>
      <div className="flex items-center gap-2">
        {onOpen && !document.remote && !document.website && <Tooltip delay={250}>
          <Button size="sm" variant="tertiary" onPress={() => void open()} isDisabled={pending !== null}
            render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorOpen")} />}>{copy.open}</Button>
          <Tooltip.Content>{`${copy.open} · ${shortcutLabel("textEditorOpen")}`}</Tooltip.Content>
        </Tooltip>}
        {!document.remote && !document.website && <Tooltip delay={250}>
          <Button size="sm" variant="tertiary" onPress={() => void save(true)} isDisabled={!ready || document.readOnly || pending !== null}
            render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorSaveAs")} />}>{copy.saveAs}</Button>
          <Tooltip.Content>{`${copy.saveAs} · ${shortcutLabel("textEditorSaveAs")}`}</Tooltip.Content>
        </Tooltip>}
        <Tooltip delay={250}>
          <Button size="sm" onPress={() => void save()} isPending={pending === "save"}
            isDisabled={!ready || !dirty || document.readOnly || pending !== null}
            render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorSave")} />}>{copy.save}</Button>
          <Tooltip.Content>{`${copy.save} · ${shortcutLabel("textEditorSave")}`}</Tooltip.Content>
        </Tooltip>
      </div>
    </header>
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-y border-separator px-4 py-2" role="group" aria-label={copy.controls}>
      <Tooltip delay={250}><Button isIconOnly size="sm" variant="ghost" aria-label={copy.undo} isDisabled={!ready || readOnly}
        render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorUndo")} />}
        onPress={() => editor.current?.undo()}><FontAwesomeIcon icon={faArrowRotateLeft} /></Button>
        <Tooltip.Content>{`${copy.undo} · ${shortcutLabel("textEditorUndo")}`}</Tooltip.Content></Tooltip>
      <Tooltip delay={250}><Button isIconOnly size="sm" variant="ghost" aria-label={copy.redo} isDisabled={!ready || readOnly}
        render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorRedo")} />}
        onPress={() => editor.current?.redo()}><FontAwesomeIcon icon={faArrowRotateRight} /></Button>
        <Tooltip.Content>{`${copy.redo} · ${shortcutLabel("textEditorRedo")}`}</Tooltip.Content></Tooltip>
      <Tooltip delay={250}><Button size="sm" variant="ghost" isDisabled={!ready}
        render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorFind")} />}
        onPress={() => editor.current?.find()}>{copy.find}</Button>
        <Tooltip.Content>{`${copy.find} · ${shortcutLabel("textEditorFind")}`}</Tooltip.Content></Tooltip>
      <Tooltip delay={250}><Button size="sm" variant="ghost" isDisabled={!ready || readOnly}
        render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorReplace")} />}
        onPress={() => editor.current?.replace()}>{copy.replace}</Button>
        <Tooltip.Content>{`${copy.replace} · ${shortcutLabel("textEditorReplace")}`}</Tooltip.Content></Tooltip>
      <Tooltip delay={250}><Button size="sm" variant={activeEditorSettings.wordWrap ? "secondary" : "ghost"} aria-pressed={activeEditorSettings.wordWrap}
        render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorWordWrap")} />}
        onPress={() => updateEditorSettings({ ...activeEditorSettings, wordWrap: !activeEditorSettings.wordWrap })}>{copy.wordWrap}</Button>
        <Tooltip.Content>{`${copy.wordWrap} · ${shortcutLabel("textEditorWordWrap")}`}</Tooltip.Content></Tooltip>
      <Tooltip delay={250}><Button size="sm" variant="ghost" isDisabled={!ready}
        render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorCommandPalette")} />}
        onPress={() => editor.current?.commandPalette()}>{copy.commands}</Button>
        <Tooltip.Content>{`${copy.commandPalette} · ${shortcutLabel("textEditorCommandPalette")}`}</Tooltip.Content></Tooltip>
      <div className="ml-auto flex items-center gap-2">
        <TextEditorLanguageSelector language={language} languages={languages} onChange={setLanguage} />
        <Tooltip delay={250}><Button isIconOnly size="sm" variant="ghost" aria-label={copy.editorSettings}
          render={(props) => <button {...props} aria-keyshortcuts={shortcutAria("textEditorSettings")} />}
          onPress={() => onOpenSettings?.()}><FontAwesomeIcon icon={faGear} /></Button>
          <Tooltip.Content>{`${copy.editorSettings} · ${shortcutLabel("textEditorSettings")}`}</Tooltip.Content></Tooltip>
      </div>
    </div>
    {error && <p role="alert" className="shrink-0 px-6 py-3 text-sm text-danger">{error}</p>}
    <div {...editorMenuScope} className="min-h-0 min-w-0 flex-1"
      onFocusCapture={(event) => updateEditorMenu(event.target)}
      onPointerDownCapture={(event) => updateEditorMenu(event.target)}
      onContextMenu={(event) => updateEditorMenu(event.target)}>
      <CodeEditor modelKey={document.id} value={text} language={language} theme={theme} readOnly={readOnly}
        ariaLabel={copy.documentText} editorHandleRef={editor} wordWrap={activeEditorSettings.wordWrap}
        minimap={activeEditorSettings.minimap} fontSize={activeEditorSettings.fontSize}
        fontFamily={`"${fontFamily}", monospace`} tabSize={activeEditorSettings.tabSize}
        insertSpaces={activeEditorSettings.insertSpaces} lineNumbers={activeEditorSettings.lineNumbers}
        renderWhitespace={activeEditorSettings.renderWhitespace} stickyScroll={activeEditorSettings.stickyScroll}
        bracketPairColorization={activeEditorSettings.bracketPairColorization}
        fontLigatures={activeEditorSettings.fontLigatures}
        useDefaultSaveKeybinding={false} keybindings={editorKeybindings}
        onCursorChange={setCursor} onReady={() => { setReady(true); editor.current?.focus(); }}
        onSave={() => void save()} onChange={(value) => {
          if (readOnly) return;
          dirtyRef.current = value !== savedText;
          setText(value);
        }} />
    </div>
    <footer className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-separator px-6 py-2 text-xs tabular-nums text-muted" aria-label={copy.status}>
      <span>{formatMessage(copy.lineColumn, { line: cursor.lineNumber.toLocaleString(applicationLanguage), column: cursor.column.toLocaleString(applicationLanguage) })}</span>
      <span>{formatMessage(copy.characters, { count: text.length.toLocaleString(applicationLanguage) })}</span>
      <span className="ml-auto">UTF-8</span><span>{eol}</span>
    </footer>
  </div>;
}

function preservesOverlayEditing(event: KeyboardEvent, apple: boolean): boolean {
  const target = event.target instanceof Element ? event.target : null;
  const editable = target?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
  if (!editable || editable.matches(".monaco-editor .inputarea")) return false;
  return matchesKeyboardShortcut(defaultKeyboardShortcut("textEditorUndo", apple), event, apple) ||
    matchesKeyboardShortcut(defaultKeyboardShortcut("textEditorRedo", apple), event, apple);
}

function isMonacoOverlayEditable(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  const editable = element?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
  return Boolean(editable && !editable.matches(".monaco-editor .inputarea"));
}

function requireClipboardGesture(): void {
  if (navigator.userActivation && !navigator.userActivation.isActive) {
    throw new Error("Clipboard access requires an explicit operator action");
  }
}
