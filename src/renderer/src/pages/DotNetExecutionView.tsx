import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Autocomplete,
  Button,
  Chip,
  Description,
  Input,
  Label,
  ListBox,
  SearchField,
  ScrollShadow,
  Select,
  Switch,
  TextField,
  Tooltip,
  toast,
  useFilter,
} from "../eva/controls";
import { Segment } from "@heroui-pro/react";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBoxOpen,
  faCircleCheck,
  faCircleExclamation,
  faCircleQuestion,
  faClock,
  faCopy,
  faDownload,
  faFolderOpen,
  faPlay,
  faRotate,
  faTrashCan,
} from "@fortawesome/free-solid-svg-icons";

import { DEFAULT_APPLICATION_TERMINAL_SETTINGS } from "../../../shared/application-settings-contracts";
import type { DotNetCatalog } from "../../../shared/dotnet-contracts";
import type {
  AssemblySource,
  DotNetFileSelection,
  DotNetExecutionRecord,
  ExecuteAssemblyDraft,
  ExecutionActionResult,
  ExecutionCapability,
} from "../../../shared/execution-contracts";
import { EXECUTION_LIMITS } from "../../../shared/execution-contracts";
import type { TargetRef, TargetSummary } from "../../../shared/target-contracts";
import { useApplicationSettings } from "../components/ApplicationSettingsProvider";
import { ExecutionHistorySidebar } from "../components/ExecutionHistorySidebar";
import { ExecutionOutputTerminal } from "../components/ExecutionOutputTerminal";
import { consoleTerminalFontFamily } from "../components/console-terminal-settings";
import { parseProcessArgv } from "./process-argv";
import type { ExecutionComposerState } from "./execution-composer-state";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { beaconOutputCopy } from "../i18n/beacon-output-copy";
import { executionViewCopy } from "../i18n/execution-view-copy";
import { formatMessage } from "../i18n/messages";

const FORM_ID = "execution-dotnet-form";
const AUTO_REFRESH_INITIAL_DELAY_MS = 3_000;
const AUTO_REFRESH_MAX_DELAY_MS = 15_000;
const AUTO_REFRESH_MAX_ATTEMPTS = 40;
type CatalogState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; value: DotNetCatalog; refreshing?: boolean; error?: string };
type HistoryState = { identityKey: string; revision: number; records: readonly DotNetExecutionRecord[]; error?: string };
const EMPTY_HISTORY: readonly DotNetExecutionRecord[] = Object.freeze([]);

export interface DotNetExecutionViewProps {
  composerOnly?: boolean;
  formId?: string;
  onComposerStateChange?: (state: ExecutionComposerState) => void;
  capability: ExecutionCapability | undefined;
  isExecuting: boolean;
  isPreparing: boolean;
  isRefreshing: boolean;
  target: TargetSummary;
  targetRef: TargetRef;
  result?: ExecutionActionResult | undefined;
  onPrepare: (draft: ExecuteAssemblyDraft, assemblySource: AssemblySource) => Promise<void>;
}

/** Main owns native file bytes and Armory paths; this form sends only a source handle and argv. */
export function DotNetExecutionView({
  composerOnly = false,
  formId = FORM_ID,
  onComposerStateChange,
  capability,
  isExecuting,
  isPreparing,
  isRefreshing,
  target,
  targetRef,
  result,
  onPrepare,
}: DotNetExecutionViewProps): React.JSX.Element {
  const copy = useLocalizedCopy(executionViewCopy);
  const outputCopy = useLocalizedCopy(beaconOutputCopy);
  const language = useApplicationLanguage();
  const terminalFontId = useApplicationSettings()?.settings.terminal.fontId ?? DEFAULT_APPLICATION_TERMINAL_SETTINGS.fontId;
  const terminalFontFamily = consoleTerminalFontFamily(terminalFontId);
  const identity = JSON.stringify([targetRef.mode, targetRef.id, targetRef.backendEpoch, targetRef.fingerprint]);
  const [catalogState, setCatalogState] = useState<CatalogState>({ status: "loading" });
  const [historyState, setHistoryState] = useState<HistoryState>({ identityKey: identity, revision: -1, records: EMPTY_HISTORY });
  const [selectedId, setSelectedId] = useState<string | null>();
  const [assemblyId, setAssemblyId] = useState("");
  const [file, setFile] = useState<DotNetFileSelection>();
  const [isChoosingFile, setIsChoosingFile] = useState(false);
  const [argumentsText, setArgumentsText] = useState("");
  const [architecture, setArchitecture] = useState<ExecuteAssemblyDraft["architecture"]>("x84");
  const [process, setProcess] = useState("notepad.exe");
  const [processArgumentsText, setProcessArgumentsText] = useState("");
  const [className, setClassName] = useState("");
  const [method, setMethod] = useState("");
  const [appDomain, setAppDomain] = useState("");
  const [parentPid, setParentPid] = useState("");
  const [inProcess, setInProcess] = useState(false);
  const [runtime, setRuntime] = useState("");
  const [amsiBypass, setAmsiBypass] = useState(false);
  const [etwBypass, setEtwBypass] = useState(false);
  const [timeoutSeconds, setTimeoutSeconds] = useState("60");
  const [formError, setFormError] = useState<string>();
  const [addingToLoot, setAddingToLoot] = useState(false);
  const catalogSequence = useRef(0);
  const historySequence = useRef(0);
  const fileSequence = useRef(0);
  const contentViewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const { contains } = useFilter({ sensitivity: "base" });

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => () => clearOutput(historyState.records), [historyState.records]);
  useEffect(() => {
    setHistoryState((current) => current.identityKey === identity
      ? current
      : { identityKey: identity, revision: -1, records: EMPTY_HISTORY });
    setSelectedId(undefined);
  }, [identity]);

  const loadCatalog = useCallback(async (preserveCurrent = false): Promise<void> => {
    const sequence = ++catalogSequence.current;
    setCatalogState((current) => preserveCurrent && current.status === "ready" && sameTargetIdentity(current.value.target, targetRef)
      ? { status: "ready", value: current.value, refreshing: true }
      : { status: "loading" });
    try {
      const response = await window.sliver.listDotNetAssemblies();
      if (sequence !== catalogSequence.current || identity !== identityRef.current || !mountedRef.current) return;
      if (!response.ok || !response.value) throw new Error(response.error ?? copy.armoryAssembliesUnavailable);
      if (!sameTargetIdentity(response.value.target, targetRef)) {
        throw new Error(copy.assemblyCatalogMismatch);
      }
      setCatalogState({ status: "ready", value: response.value });
      setAssemblyId((current) => response.value!.assemblies.some((item) => item.id === current) ? current : "");
    } catch (error) {
      if (sequence === catalogSequence.current && identity === identityRef.current && mountedRef.current) {
        const message = errorMessage(error, copy.assemblyRequestFailed);
        setCatalogState((current) => preserveCurrent && current.status === "ready" && sameTargetIdentity(current.value.target, targetRef)
          ? { ...current, refreshing: false, error: message }
          : { status: "error", message });
      }
    }
  }, [identity, targetRef.backendEpoch, targetRef.domainRevision, targetRef.fingerprint, targetRef.id, targetRef.mode, copy]);

  const loadHistory = useCallback(async (): Promise<void> => {
    if (composerOnly) return;
    const sequence = ++historySequence.current;
    try {
      const response = await window.sliver.listDotNetExecutionHistory();
      if (sequence !== historySequence.current || identity !== identityRef.current || !mountedRef.current) {
        if (response.ok && response.value) clearOutput(response.value.records);
        return;
      }
      if (!response.ok || !response.value) throw new Error(response.error ?? copy.dotnetHistoryUnavailable);
      const snapshot = response.value;
      if (!sameTargetIdentity(snapshot.target, targetRef)) {
        clearOutput(snapshot.records);
        return;
      }
      let records: readonly DotNetExecutionRecord[];
      try {
        records = cloneRecords(snapshot.records);
      } finally {
        clearOutput(snapshot.records);
      }
      setHistoryState((current) => {
        if (current.identityKey === identity && snapshot.revision < current.revision) {
          clearOutput(records);
          return current;
        }
        return { identityKey: identity, revision: snapshot.revision, records };
      });
    } catch (error) {
      if (sequence === historySequence.current && identity === identityRef.current && mountedRef.current) {
        setHistoryState((current) => ({
          ...(current.identityKey === identity ? current : { identityKey: identity, revision: -1, records: EMPTY_HISTORY }),
          error: errorMessage(error, copy.assemblyRequestFailed),
        }));
      }
    }
  }, [composerOnly, identity, targetRef.backendEpoch, targetRef.domainRevision, targetRef.fingerprint, targetRef.id, targetRef.mode, copy]);

  useEffect(() => {
    void loadCatalog(true);
    void loadHistory();
    const unsubscribe = composerOnly ? () => undefined : window.sliver.onDotNetExecutionHistoryChanged((changedTarget) => {
      if (sameTargetIdentity(changedTarget, targetRef)) void loadHistory();
    });
    return () => {
      catalogSequence.current += 1;
      historySequence.current += 1;
      fileSequence.current += 1;
      unsubscribe();
    };
  }, [composerOnly, loadCatalog, loadHistory]);

  useEffect(() => {
    if (composerOnly || !result || result.operationId !== "execution.assembly") return;
    setSelectedId(result.requestId);
    void loadHistory();
  }, [composerOnly, result?.requestId]);

  const catalog = catalogState.status === "ready" && sameTargetIdentity(catalogState.value.target, targetRef)
    ? catalogState.value : undefined;
  const historyRecords = historyState.identityKey === identity ? historyState.records : EMPTY_HISTORY;
  const historyRecordsRef = useRef(historyRecords);
  historyRecordsRef.current = historyRecords;
  const historyError = historyState.identityKey === identity ? historyState.error : undefined;
  const selectedIndex = historyRecords.findIndex((record) => record.id === selectedId);
  const selected = composerOnly || selectedId === null ? undefined : historyRecords[selectedIndex < 0 ? 0 : selectedIndex];
  const showingNew = composerOnly || selected === undefined;
  const assembly = catalog?.assemblies.find((item) => item.id === assemblyId);
  const catalogError = catalogState.status === "error" ? catalogState.message : catalogState.status === "ready" ? catalogState.error : undefined;
  const isBusy = isPreparing || isExecuting || isChoosingFile || isRefreshing;
  const source: AssemblySource | undefined = file
    ? { kind: "file", token: file.token }
    : assembly ? { kind: "armory", id: assembly.id } : undefined;
  const isDll = file?.isDll ?? assembly?.isDll ?? false;
  const canExecute = !!source && !!capability?.available && (file !== undefined || !!assembly?.available) && !isBusy;
  const joinedArgumentBytes = parsedArgumentBytes(argumentsText);

  useEffect(() => {
    onComposerStateChange?.({
      isPending: isPreparing || isExecuting,
      isAvailable: canExecute,
      error: formError ?? catalogError ?? (!capability?.available ? capability?.reason?.message : undefined),
    });
  }, [canExecute, isPreparing, isExecuting, formError, catalogError, capability?.available, capability?.reason?.message, onComposerStateChange]);

  useEffect(() => {
    const viewport = contentViewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const observer = new ResizeObserver(() => viewport.dispatchEvent(new Event("scroll")));
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const viewport = contentViewportRef.current;
    if (!viewport) return;
    viewport.scrollTop = 0;
    viewport.dispatchEvent(new Event("scroll"));
  }, [selected?.id, showingNew]);

  const chooseFile = async (): Promise<void> => {
    const sequence = ++fileSequence.current;
    const selectedIdentity = identity;
    setIsChoosingFile(true);
    setFormError(undefined);
    try {
      const response = await window.sliver.chooseDotNetAssemblyFile();
      if (sequence !== fileSequence.current || selectedIdentity !== identityRef.current || !mountedRef.current) return;
      if (!response.ok) throw new Error(response.error ?? copy.couldNotOpenAssembly);
      if (!response.value) return;
      setFile(response.value);
      setAssemblyId("");
      setClassName("");
      setMethod("");
    } catch (error) {
      if (sequence === fileSequence.current && selectedIdentity === identityRef.current && mountedRef.current) {
        setFormError(errorMessage(error, copy.assemblyRequestFailed));
      }
    } finally {
      if (sequence === fileSequence.current && mountedRef.current) setIsChoosingFile(false);
    }
  };

  const selectAssembly = (id: string): void => {
    setAssemblyId(catalog?.assemblies.some((item) => item.id === id) ? id : "");
    setFile(undefined);
    setClassName("");
    setMethod("");
    setFormError(undefined);
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canExecute || !source) return;
    try {
      const args = parseProcessArgv(argumentsText, language);
      const processArgs = parseProcessArgv(processArgumentsText, language);
      const timeout = Number(timeoutSeconds);
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > 3_600) throw new Error(copy.timeoutRange);
      const pid = parentPid.trim() ? Number(parentPid) : undefined;
      if (pid !== undefined && (!Number.isInteger(pid) || pid < 0 || pid > EXECUTION_LIMITS.pid)) {
        throw new Error(formatMessage(copy.parentPidRange, { max: String(EXECUTION_LIMITS.pid) }));
      }
      if (!process.trim()) throw new Error(copy.hostProcessRequired);
      if (isDll && (!className.trim() || !method.trim())) throw new Error(copy.dllClassMethodRequired);
      if (!inProcess && (runtime.trim() || amsiBypass || etwBypass)) {
        throw new Error(copy.inProcessOptionsRequired);
      }
      const draft: ExecuteAssemblyDraft = {
        operationId: "execution.assembly",
        args,
        process: process.trim(),
        isDll,
        architecture,
        processArgs,
        inProcess,
        amsiBypass: inProcess && amsiBypass,
        etwBypass: inProcess && etwBypass,
        timeoutSeconds: timeout,
        ...(className.trim() ? { className: className.trim() } : {}),
        ...(method.trim() ? { method: method.trim() } : {}),
        ...(appDomain.trim() ? { appDomain: appDomain.trim() } : {}),
        ...(pid === undefined ? {} : { parentPid: pid }),
        ...(inProcess && runtime.trim() ? { runtime: runtime.trim() } : {}),
      };
      setFormError(undefined);
      await onPrepare(draft, source);
      // Main consumes a local file token while preparing the review. Require
      // another Open before the same file can be prepared a second time.
      if (source.kind === "file") setFile(undefined);
    } catch (error) {
      setFormError(errorMessage(error, copy.assemblyRequestFailed));
    }
  };

  const clearHistory = async (id?: string): Promise<void> => {
    const expectedIdentity = identity;
    try {
      const response = await window.sliver.clearDotNetExecutionHistory(id ? { id } : {});
      if (expectedIdentity !== identityRef.current || !mountedRef.current) return;
      if (!response.ok) throw new Error(response.error ?? copy.couldNotClearDotnetHistory);
      if (!id || id === selectedId) setSelectedId(undefined);
      await loadHistory();
    } catch (error) {
      if (expectedIdentity === identityRef.current && mountedRef.current) {
        toast.danger(copy.couldNotClearDotnet, { description: errorMessage(error, copy.assemblyRequestFailed) });
      }
    }
  };

  const addOutputToLoot = async (record: DotNetExecutionRecord, stream: OutputStream): Promise<void> => {
    const expectedIdentity = identity;
    const metadata = outputMetadata(record, stream);
    if (!record.result || !metadata || !canAddOutputToLoot(record, stream)) {
      toast.warning(copy.outputUnavailableLoot, { description: copy.retainedTranscriptCopied });
      return;
    }
    setAddingToLoot(true);
    try {
      const response = await window.sliver.addExecutionOutputToLoot({
        requestId: record.result.requestId,
        stream: metadata.stream,
        name: "",
      });
      if (expectedIdentity !== identityRef.current || !mountedRef.current) return;
      if (!response.ok || !response.value) throw new Error(response.error ?? copy.couldNotAddLoot);
      toast.success(copy.outputAddedLoot, { description: response.value.name });
    } catch (error) {
      if (expectedIdentity === identityRef.current && mountedRef.current) {
        toast.danger(copy.couldNotAddLoot, { description: errorMessage(error, copy.assemblyRequestFailed) });
      }
    } finally {
      if (expectedIdentity === identityRef.current && mountedRef.current) setAddingToLoot(false);
    }
  };

  return (
    <section
      aria-label={copy.dotnetExecution}
      className={composerOnly ? "min-w-0" : "mt-4 grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(20rem,1fr)] overflow-y-auto rounded-2xl border border-separator bg-surface sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:grid-rows-1 sm:overflow-hidden"}
    >
      {!composerOnly ? <ExecutionHistorySidebar
        label={copy.dotnetHistory}
        newExecutionKey="new-dotnet-execution"
        executionKeyPrefix="dotnet-execution:"
        items={historyRecords.map((record) => {
          const status = historyStatusIcon(record);
          return {
            id: record.id,
            title: `${record.assemblyName}${record.args.length ? ` ${formatArgv(record.args)}` : ""}`,
            startedAt: record.startedAt,
            stateLabel: stateLabel(record, copy),
            statusIcon: status.icon,
            statusColor: status.color,
            contextActions: [{
              id: "copy-output",
              label: outputCopy.copyOutput,
              icon: faCopy,
              isDisabled: !record.stdout?.data.byteLength,
              onAction: () => identity === identityRef.current
                ? copyOutputBytes(historyRecordsRef.current.find((item) => item.id === record.id)?.stdout?.data, outputCopy)
                : undefined,
            }, {
              id: "add-stdout-to-loot",
              label: copy.addStdoutLoot,
              icon: faBoxOpen,
              isDisabled: addingToLoot || !canAddOutputToLoot(record, "stdout"),
              onAction: () => {
                if (identity !== identityRef.current) return undefined;
                const current = historyRecordsRef.current.find((item) => item.id === record.id);
                if (current && canAddOutputToLoot(current, "stdout")) return addOutputToLoot(current, "stdout");
                return undefined;
              },
            }],
          };
        })}
        selectedId={selected?.id}
        onClearAll={() => void clearHistory()}
        onSelect={setSelectedId}
      /> : null}

      <section
        aria-label={showingNew ? copy.executeAssembly : copy.dotnetDetails}
        className="flex min-h-0 min-w-0 flex-col"
      >
        {showingNew ? (
          <header className={composerOnly ? "mb-3 flex justify-end" : "sticky top-0 z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-separator bg-surface px-4 py-3 sm:px-5"}>
            {!composerOnly ? <h3 className="text-base font-semibold text-foreground">{copy.executeAssembly}</h3> : null}
            <div className="flex items-center gap-2">
              <Tooltip delay={250}>
                <Button aria-label={copy.refreshAssemblies} isDisabled={isBusy || catalogState.status === "loading"} isIconOnly size="sm" variant="ghost" onPress={() => void loadCatalog()}>
                  <FontAwesomeIcon aria-hidden className="size-3" icon={faRotate} />
                </Button>
                <Tooltip.Content>{copy.refreshAssemblies}</Tooltip.Content>
              </Tooltip>
              <Tooltip delay={250}>
                <Button aria-label={copy.openAssemblyFile} isDisabled={isBusy} isIconOnly isPending={isChoosingFile} size="sm" variant="ghost" onPress={() => void chooseFile()}>
                  <FontAwesomeIcon aria-hidden className="size-3.5" icon={faFolderOpen} />
                </Button>
                <Tooltip.Content>{copy.openAssemblyFileHint}</Tooltip.Content>
              </Tooltip>
              {!composerOnly ? <Button form={formId} isDisabled={!canExecute} isPending={isPreparing || isExecuting} type="submit" variant="primary">
                <FontAwesomeIcon aria-hidden className="size-3.5" icon={faPlay} />{copy.execute}
              </Button> : null}
            </div>
          </header>
        ) : selected ? (
          <header className="sticky top-0 z-10 flex shrink-0 flex-wrap items-start justify-between gap-2 border-b border-separator bg-surface px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="break-all font-mono text-sm font-medium text-foreground">{selected.assemblyName}</h3>
                <Chip color={stateColor(selected)} size="sm" variant="soft">{stateLabel(selected, copy)}</Chip>
              </div>
              <p className="mt-0.5 text-xs text-muted">{new Date(selected.startedAt).toLocaleString(language)}</p>
            </div>
            <Tooltip delay={250}>
              <Button aria-label={copy.clearSelected} isIconOnly size="sm" variant="danger-soft" onPress={() => void clearHistory(selected.id)}>
                <FontAwesomeIcon aria-hidden className="size-3" icon={faTrashCan} />
              </Button>
              <Tooltip.Content>{copy.clearSelected}</Tooltip.Content>
            </Tooltip>
          </header>
        ) : null}

        <ScrollShadow
          ref={contentViewportRef}
          aria-label={copy.dotnetContent}
          className={composerOnly ? "min-w-0" : `min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5${showingNew ? " py-4 sm:py-5" : " pt-4 sm:pt-5"}`}
          hideScrollBar={false}
          orientation="vertical"
          role="region"
          size={28}
          tabIndex={0}
        >
          <div ref={contentRef} className="flex min-h-full min-w-0 flex-col">
            {historyError ? <p className="mb-3 text-xs text-danger" role="alert">{historyError}</p> : null}
            {showingNew ? (
              <div className="min-w-0">
                {!capability ? <p className="mb-4 rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground">{copy.dotnetUnavailable}</p> : !capability.available ? (
                  <p className="mb-4 rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground">{capability.reason?.message ?? copy.dotnetUnavailable}</p>
                ) : null}
                {catalogState.status === "loading" ? <p className="mb-4 text-sm text-muted" role="status">{copy.loadingAssemblies}</p> : null}
                {catalogError ? <p className="mb-4 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground" role="alert">{catalogError}</p> : null}

                <form className="flex flex-col gap-5" id={formId} onSubmit={(event) => void submit(event)}>
                  <Autocomplete
                    allowsEmptyCollection
                    fullWidth
                    placeholder={copy.selectAssembly}
                    selectionMode="single"
                    value={assemblyId || null}
                    variant="secondary"
                    onChange={(key) => selectAssembly(key === null || Array.isArray(key) ? "" : String(key))}
                  >
                    <Label>{copy.armoryAssembly}</Label>
                    <Autocomplete.Trigger>
                      <Autocomplete.Value>
                        {({ defaultChildren }) => file?.fileName ??
                          (assembly ? `${assembly.commandName} · ${assembly.packageName}` : defaultChildren)}
                      </Autocomplete.Value>
                      <Autocomplete.ClearButton />
                      <Autocomplete.Indicator />
                    </Autocomplete.Trigger>
                    <Description>{file
                      ? formatMessage(copy.localFileSize, { size: formatBytes(file.size) })
                      : assembly
                        ? assembly.description || assembly.packageName
                        : formatMessage(copy.assemblyCount, { count: String(catalog?.assemblies.length ?? 0), target: `${target.os}/${target.arch}` })}</Description>
                    <Autocomplete.Popover>
                      <Autocomplete.Filter filter={contains}>
                        <SearchField autoFocus aria-label={copy.searchAssemblies} variant="secondary">
                          <SearchField.Group>
                            <SearchField.SearchIcon />
                            <SearchField.Input placeholder={copy.searchAssembliesPlaceholder} />
                            <SearchField.ClearButton />
                          </SearchField.Group>
                        </SearchField>
                        <ListBox renderEmptyState={() => <p className="px-3 py-6 text-center text-sm text-muted">{copy.noMatchingAssemblies}</p>}>
                          {(catalog?.assemblies ?? []).map((item) => (
                            <ListBox.Item id={item.id} key={item.id} textValue={`${item.commandName} ${item.packageName} ${item.description}`}>
                              <span className="flex min-w-0 flex-1 flex-col">
                                <span className="text-sm font-medium text-foreground">{item.commandName}</span>
                                <span className="truncate text-xs text-muted">{item.packageName}{item.available ? "" : ` · ${copy.unavailable}`}</span>
                              </span>
                              <ListBox.ItemIndicator />
                            </ListBox.Item>
                          ))}
                        </ListBox>
                      </Autocomplete.Filter>
                    </Autocomplete.Popover>
                  </Autocomplete>

                  {assembly && !assembly.available ? <p className="text-xs text-warning" role="alert">{assembly.reason ?? copy.assemblyUnavailable}</p> : null}
                  {catalog && catalog.assemblies.length === 0 && !file ? <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground">{copy.noAssemblies}</p> : null}

                  <TextField fullWidth isDisabled={isBusy} variant="secondary" value={argumentsText} onChange={setArgumentsText}>
                    <Label>{copy.assemblyArguments}</Label>
                    <Input placeholder="--flag 'value with spaces'" style={{ fontFamily: terminalFontFamily }} />
                  </TextField>
                  {!inProcess && joinedArgumentBytes !== undefined && joinedArgumentBytes > 256 ? (
                    <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground" role="alert">
                      {formatMessage(copy.assemblyArgumentLimit, { count: String(joinedArgumentBytes) })}
                    </p>
                  ) : null}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Select fullWidth isDisabled={isBusy} value={architecture} variant="secondary" onChange={(value) => {
                      if (value === "x84" || value === "x64" || value === "x86") setArchitecture(value);
                    }}>
                      <Label>{copy.assemblyArchitecture}</Label>
                      <Select.Trigger>
                        <Select.Value>{architecture === "x84" ? "AnyCPU (x84)" : architecture}</Select.Value>
                        <Select.Indicator />
                      </Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          <ListBox.Item id="x84" textValue="AnyCPU (x84)">AnyCPU (x84)<ListBox.ItemIndicator /></ListBox.Item>
                          <ListBox.Item id="x64" textValue="x64">x64<ListBox.ItemIndicator /></ListBox.Item>
                          <ListBox.Item id="x86" textValue="x86">x86<ListBox.ItemIndicator /></ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                    </Select>
                    <TextField fullWidth isDisabled={isBusy} isRequired variant="secondary" value={process} onChange={setProcess}>
                      <Label>{copy.hostProcess}</Label><Input style={{ fontFamily: terminalFontFamily }} />
                    </TextField>
                  </div>
                  {isDll ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <TextField fullWidth isDisabled={isBusy} variant="secondary" value={className} onChange={setClassName}>
                        <Label>{copy.className}</Label><Input placeholder="Namespace.Class" />
                      </TextField>
                      <TextField fullWidth isDisabled={isBusy} variant="secondary" value={method} onChange={setMethod}>
                        <Label>{copy.methodName}</Label><Input />
                      </TextField>
                    </div>
                  ) : null}
                  <Switch className="flex w-full items-center rounded-xl bg-surface-secondary px-3 py-2.5" isDisabled={isBusy} isSelected={inProcess} style={{ flexDirection: "row" }} onChange={(selected) => {
                    setInProcess(selected);
                    if (!selected) { setRuntime(""); setAmsiBypass(false); setEtwBypass(false); }
                  }}>
                    <Switch.Content className="flex min-w-0 flex-1 flex-col items-start">
                      <span className="text-sm font-medium text-foreground">{copy.runInProcess}</span>
                      <span className="mt-0.5 text-xs text-muted">{copy.runInProcessHint}</span>
                    </Switch.Content>
                    <Switch.Control className="ml-3 shrink-0"><Switch.Thumb /></Switch.Control>
                  </Switch>
                  {inProcess ? (
                    <div className="grid gap-4 sm:grid-cols-3">
                      <TextField fullWidth isDisabled={isBusy} variant="secondary" value={runtime} onChange={setRuntime}>
                        <Label>{copy.dotnetRuntime}</Label><Input placeholder={copy.optionalRuntime} />
                      </TextField>
                      <Switch className="flex items-center gap-2" isDisabled={isBusy} isSelected={amsiBypass} onChange={setAmsiBypass}>
                        <Switch.Content>{copy.amsiBypass}</Switch.Content><Switch.Control><Switch.Thumb /></Switch.Control>
                      </Switch>
                      <Switch className="flex items-center gap-2" isDisabled={isBusy} isSelected={etwBypass} onChange={setEtwBypass}>
                        <Switch.Content>{copy.etwBypass}</Switch.Content><Switch.Control><Switch.Thumb /></Switch.Control>
                      </Switch>
                    </div>
                  ) : null}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextField fullWidth isDisabled={isBusy} variant="secondary" value={appDomain} onChange={setAppDomain}>
                      <Label>AppDomain</Label><Input placeholder={copy.generatedWhenOmitted} />
                    </TextField>
                    <TextField fullWidth isDisabled={isBusy} variant="secondary" value={parentPid} onChange={setParentPid}>
                      <Label>{copy.parentProcessId}</Label><Input max={EXECUTION_LIMITS.pid} min={0} type="number" />
                    </TextField>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextField fullWidth isDisabled={isBusy} variant="secondary" value={processArgumentsText} onChange={setProcessArgumentsText}>
                      <Label>{copy.hostProcessArguments}</Label><Input placeholder={copy.optionalHostArguments} />
                    </TextField>
                    <TextField fullWidth isDisabled={isBusy} isRequired variant="secondary" value={timeoutSeconds} onChange={setTimeoutSeconds}>
                      <Label>{copy.timeoutSeconds}</Label><Input max={3600} min={1} type="number" />
                    </TextField>
                  </div>
                  {formError ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground" role="alert">{formError}</p> : null}
                </form>
              </div>
            ) : selected ? (
              <div className="flex min-h-full min-w-0 flex-1 flex-col">
                <dl aria-label={copy.executionDetails} className="grid gap-3 rounded-xl bg-surface-secondary p-3 text-xs sm:grid-cols-2">
                  <Detail label={copy.assembly} value={selected.assemblyName} />
                  <Detail label={copy.arguments} value={formatArgv(selected.args) || copy.none} />
                </dl>
                {selected.error || selected.outputError ? (
                  <p className="mt-3 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground" role="alert">{selected.error ?? selected.outputError}</p>
                ) : null}
                <DotNetOutputPanel
                  key={selected.id}
                  addingToLoot={addingToLoot}
                  record={selected}
                  onAddToLoot={addOutputToLoot}
                  onHistoryChanged={loadHistory}
                />
              </div>
            ) : null}
          </div>
        </ScrollShadow>
      </section>
    </section>
  );
}

type OutputStream = "stdout" | "stderr";

function outputMetadata(record: DotNetExecutionRecord, stream: OutputStream) {
  return record.result?.output?.find((item) => item.stream === stream) ??
    (stream === "stdout" ? record.result?.output?.find((item) => item.stream === "combined") : undefined);
}

function hasRetainedOutput(record: DotNetExecutionRecord, stream: OutputStream): boolean {
  return Boolean((stream === "stdout" ? record.stdout : record.stderr)?.data.byteLength);
}

function canAddOutputToLoot(record: DotNetExecutionRecord, stream: OutputStream): boolean {
  const metadata = outputMetadata(record, stream);
  return hasRetainedOutput(record, stream) && Boolean(metadata && Date.parse(metadata.expiresAt) > Date.now());
}

function DotNetOutputPanel({
  addingToLoot,
  record,
  onAddToLoot,
  onHistoryChanged,
}: {
  addingToLoot: boolean;
  record: DotNetExecutionRecord;
  onAddToLoot: (record: DotNetExecutionRecord, stream: OutputStream) => Promise<void>;
  onHistoryChanged: () => Promise<void>;
}): React.JSX.Element {
  const copy = useLocalizedCopy(executionViewCopy);
  const outputCopy = useLocalizedCopy(beaconOutputCopy);
  const language = useApplicationLanguage();
  const [stream, setStream] = useState<OutputStream>("stdout");
  const [savingStream, setSavingStream] = useState<OutputStream>();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoRefreshPausedId, setAutoRefreshPausedId] = useState<string>();
  const resultRefreshInFlight = useRef(false);
  const output = stream === "stdout" ? record.stdout : record.stderr;
  const metadata = outputMetadata(record, stream);
  const canSave = Boolean(metadata && Date.parse(metadata.expiresAt) > Date.now());

  useEffect(() => { setStream("stdout"); }, [record.id]);

  const saveOutput = async (): Promise<void> => {
    if (!record.result || !metadata || !canSave) {
      toast.warning(copy.outputDownloadUnavailable, { description: copy.retainedTranscriptCopied });
      return;
    }
    setSavingStream(stream);
    try {
      const response = await window.sliver.saveExecutionResult({ requestId: record.result.requestId, stream: metadata.stream });
      if (!response.ok || !response.value) throw new Error(response.error ?? copy.couldNotSaveOutput);
      if (response.value.saved) toast.success(copy.outputSaved, { description: response.value.fileName });
    } catch (error) {
      toast.danger(copy.couldNotSaveOutputTitle, { description: errorMessage(error, copy.assemblyRequestFailed) });
    } finally {
      setSavingStream(undefined);
    }
  };

  const refreshResult = useCallback(async (reportFailure = true): Promise<void> => {
    if (!record.result || resultRefreshInFlight.current) return;
    resultRefreshInFlight.current = true;
    setIsRefreshing(true);
    try {
      const response = await window.sliver.getExecutionResult({ requestId: record.result.requestId });
      if (!response.ok || !response.value) throw new Error(response.error ?? copy.couldNotRefreshAssembly);
      if (response.value.requestId !== record.id || response.value.operationId !== "execution.assembly") {
        throw new Error(copy.assemblyResultMismatch);
      }
      await onHistoryChanged();
    } catch (error) {
      if (reportFailure) toast.danger(copy.couldNotRefreshAssemblyTitle, { description: errorMessage(error, copy.assemblyRequestFailed) });
    } finally {
      resultRefreshInFlight.current = false;
      setIsRefreshing(false);
    }
  }, [record.id, record.result?.requestId, onHistoryChanged, copy]);

  const pendingId = record.state === "submitted" && record.result ? record.id : undefined;
  useEffect(() => {
    setAutoRefreshPausedId(undefined);
    if (!pendingId) return;
    let disposed = false;
    let timer: number | undefined;
    let attempts = 0;
    let running = false;
    const schedule = (delay: number): void => {
      if (disposed || running || timer !== undefined || attempts >= AUTO_REFRESH_MAX_ATTEMPTS || document.visibilityState === "hidden") return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void poll();
      }, delay);
    };
    const poll = async (): Promise<void> => {
      if (disposed || running || document.visibilityState === "hidden") return;
      running = true;
      attempts += 1;
      try {
        await refreshResult(false);
      } finally {
        running = false;
        if (disposed) return;
        if (attempts >= AUTO_REFRESH_MAX_ATTEMPTS) {
          setAutoRefreshPausedId(pendingId);
          return;
        }
        schedule(Math.min(AUTO_REFRESH_INITIAL_DELAY_MS * 2 ** Math.floor(attempts / 5), AUTO_REFRESH_MAX_DELAY_MS));
      }
    };
    const onVisibilityChange = (): void => {
      if (document.visibilityState === "hidden") {
        if (timer !== undefined) window.clearTimeout(timer);
        timer = undefined;
      } else {
        schedule(AUTO_REFRESH_INITIAL_DELAY_MS);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    schedule(AUTO_REFRESH_INITIAL_DELAY_MS);
    return () => {
      disposed = true;
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [pendingId, refreshResult]);

  return (
    <section aria-label={copy.dotnetOutput} className="mt-3 flex min-h-40 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Segment aria-label={outputCopy.capturedStream} selectedKey={stream} size="sm" variant="ghost" onSelectionChange={(key) => setStream(String(key) as OutputStream)}>
            <Segment.Item id="stdout">{outputCopy.stdout}</Segment.Item>
            <Segment.Item id="stderr">{outputCopy.stderr}</Segment.Item>
          </Segment>
          <div aria-label={copy.outputActions} className="flex flex-wrap items-center gap-2" role="group">
            <Button className="h-7 px-2.5 text-xs" isDisabled={!output?.data.byteLength} size="sm" variant="tertiary" onPress={() => void copyOutputBytes(output?.data, outputCopy)}>
              <FontAwesomeIcon aria-hidden className="size-3.5" icon={faCopy} />{outputCopy.copyOutput}
            </Button>
            <Button className="h-7 px-2.5 text-xs" isDisabled={!canSave} isPending={savingStream === stream} size="sm" variant="tertiary" onPress={() => void saveOutput()}>
              <FontAwesomeIcon aria-hidden className="size-3.5" icon={faDownload} />{formatMessage(copy.saveStream, { stream: outputCopy[stream].toLocaleLowerCase(language) })}
            </Button>
            <Button className="h-7 px-2.5 text-xs" isDisabled={addingToLoot || !canAddOutputToLoot(record, stream)} isPending={addingToLoot} size="sm" variant="outline" onPress={() => void onAddToLoot(record, stream)}>
              <FontAwesomeIcon aria-hidden className="size-3.5" icon={faBoxOpen} />{formatMessage(copy.addStreamLoot, { stream: outputCopy[stream].toLocaleLowerCase(language) })}
            </Button>
            {record.result && (record.state === "submitted" || record.state === "outcome-unknown") ? (
              <Button className="h-7 px-2.5 text-xs" isPending={isRefreshing} size="sm" variant="outline" onPress={() => void refreshResult()}>
                <FontAwesomeIcon aria-hidden className="size-3.5" icon={faRotate} />{copy.refreshResult}
              </Button>
            ) : null}
          </div>
        </div>
        <span className="text-xs text-muted">{copy.capturedOutput}</span>
      </div>
      {output?.data.byteLength && !canSave ? <p className="mt-2 text-xs text-muted">{copy.expiredOutputHint}</p> : null}
      {autoRefreshPausedId === record.id ? <p className="mt-2 text-xs text-muted">{copy.autoRefreshPaused}</p> : null}
      <div className="-mr-4 mt-2 flex min-h-40 flex-1 flex-col overflow-hidden rounded-xl bg-surface-secondary sm:-mr-5">
        {output?.data.byteLength ? (
          <ExecutionOutputTerminal bytes={output.data} className="min-h-0 flex-1" resetKey={`${record.id}:${stream}`} />
        ) : (
          <div className="flex min-h-40 flex-1 items-center justify-center px-5 text-center text-sm text-muted" role="status">
            {record.state === "running" || record.state === "submitted"
              ? copy.waitingAssemblyResult
              : formatMessage(copy.noStreamInvocation, { stream: outputCopy[stream].toLocaleLowerCase(language) })}
          </div>
        )}
      </div>
      {output?.truncated ? <p className="mt-2 pb-4 text-xs text-warning sm:pb-5">{formatMessage(outputCopy.outputTruncated, { stream: outputCopy[stream].toLocaleLowerCase(language) })}</p> : null}
    </section>
  );
}

function sameTargetIdentity(left: TargetRef, right: TargetRef): boolean {
  return left.mode === right.mode && left.id === right.id &&
    left.backendEpoch === right.backendEpoch && left.fingerprint === right.fingerprint;
}

function cloneRecords(records: readonly DotNetExecutionRecord[]): readonly DotNetExecutionRecord[] {
  return records.map((record) => ({
    ...record,
    args: [...record.args],
    ...(record.result ? { result: {
      ...record.result,
      ...(record.result.output ? { output: record.result.output.map((item) => ({ ...item })) } : {}),
    } } : {}),
    ...(record.stdout ? { stdout: { ...record.stdout, data: Uint8Array.from(record.stdout.data) } } : {}),
    ...(record.stderr ? { stderr: { ...record.stderr, data: Uint8Array.from(record.stderr.data) } } : {}),
  }));
}

function clearOutput(records: readonly DotNetExecutionRecord[]): void {
  for (const record of records) {
    record.stdout?.data.fill(0);
    record.stderr?.data.fill(0);
  }
}

async function copyOutputBytes(bytes: Uint8Array | undefined, copy: (typeof beaconOutputCopy)["en"]): Promise<void> {
  if (!bytes?.byteLength) return;
  try {
    await navigator.clipboard.writeText(new TextDecoder().decode(bytes));
    toast.success(copy.outputCopied);
  } catch {
    toast.danger(copy.couldNotCopyOutput, { description: copy.terminalCopyHint });
  }
}

function formatArgv(args: readonly string[]): string {
  return args.map((argument) => !argument || /[\s"']/u.test(argument) ? JSON.stringify(argument) : argument).join(" ");
}

function historyStatusIcon(record: DotNetExecutionRecord): { icon: IconDefinition; color: string } {
  if (record.state === "running" || record.state === "submitted") return { icon: faClock, color: "text-warning" };
  if (record.state === "outcome-unknown") return { icon: faCircleQuestion, color: "text-warning" };
  if (record.state === "completed") return { icon: faCircleCheck, color: "text-success" };
  return { icon: faCircleExclamation, color: "text-danger" };
}

function stateLabel(record: DotNetExecutionRecord, copy: (typeof executionViewCopy)["en"]): string {
  if (record.state === "failed") return copy.failed;
  if (record.state === "partial") return copy.partial;
  if (record.state === "canceled") return copy.canceled;
  if (record.state === "target-disappeared") return copy.targetDisappeared;
  if (record.state === "request-failed") return copy.requestFailed;
  if (record.state === "outcome-unknown") return copy.outcomeUnknown;
  if (record.state === "running") return copy.running;
  return record.state === "completed" ? copy.completed : copy.submitted;
}

function stateColor(record: DotNetExecutionRecord): "success" | "warning" | "danger" {
  if (record.state === "completed") return "success";
  if (record.state === "running" || record.state === "submitted" || record.state === "outcome-unknown") return "warning";
  return "danger";
}

function Detail({ label, value }: { label: string; value: string }): React.JSX.Element {
  return <div className="min-w-0"><dt className="text-muted">{label}</dt><dd className="mt-1 break-all font-mono text-foreground">{value}</dd></div>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_024 * 1_024) return `${(bytes / 1_024).toFixed(1)} KiB`;
  return `${(bytes / (1_024 * 1_024)).toFixed(1)} MiB`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function parsedArgumentBytes(input: string): number | undefined {
  try {
    return new TextEncoder().encode(parseProcessArgv(input).join(" ")).length;
  } catch {
    return undefined;
  }
}
