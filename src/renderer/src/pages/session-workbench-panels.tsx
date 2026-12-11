import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AlertDialog,
  Button,
  Checkbox,
  Chip,
  Description,
  Dropdown,
  FieldError,
  Input,
  Label,
  ListBox,
  Modal,
  NumberField,
  SearchField,
  Select,
  Sheet,
  Spinner,
  Switch,
  Tabs,
  TextArea,
  TextField,
  Tooltip,
  toast,
} from "@heroui/react";
import { DropZone, Segment } from "@heroui-pro/react";
import { DataGrid } from "@heroui-pro/react/data-grid";
import { Resizable } from "@heroui-pro/react/resizable";
import type { DataGridColumn } from "@heroui-pro/react/data-grid";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowRight,
  faArrowUp,
  faArrowUpRightFromSquare,
  faBoxArchive,
  faCamera,
  faChevronDown,
  faClock,
  faCopy,
  faDownload,
  faEllipsisVertical,
  faEye,
  faFile,
  faFolder,
  faFolderPlus,
  faFloppyDisk,
  faMagnifyingGlass,
  faMemory,
  faMicrochip,
  faNetworkWired,
  faPen,
  faPlay,
  faPlus,
  faRotate,
  faShieldHalved,
  faStop,
  faTerminal,
  faTrash,
  faTriangleExclamation,
  faUpload,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";

import {
  SESSION_WORKBENCH_MAX_ARTIFACT_BYTES,
  SESSION_WORKBENCH_MAX_COMPLETE_FILE_BYTES,
  SESSION_EDITOR_MAX_BYTES,
  sessionOperationSupportsPlatform,
  type PrepareSessionDestructiveActionInput,
  type SessionBoundedPage,
  type SessionCapturedArtifactResult,
  type SessionDestructiveActionOutcome,
  type SessionDestructiveActionPlan,
  type SessionDirectoryListing,
  type SessionDroppedUploadInput,
  type SessionEnvironmentEntry,
  type SessionEnvironmentRevealResult,
  type SessionFileEntry,
  type SessionGrepMatch,
  type SessionHexFileView,
  type SessionIdentityDetail,
  type SessionMemoryFile,
  type SessionMount,
  type SessionNetworkConnection,
  type SessionNetworkInterface,
  type SessionPageSummary,
  type SessionProcess,
  type SessionRegistryHive,
  type SessionRegistryReadResult,
  type SessionRegistryWriteValue,
  type SessionService,
  type SessionTextFileView,
  type SessionWorkbenchInput,
  type SessionWorkbenchResultFor,
} from "../../../shared/session-contracts";
import { parseSessionProcessQuery } from "../../../shared/session-process-query";
import {
  parseTargetOperationInput,
  type TargetOperationRecord,
} from "../../../shared/operation-contracts";
import type {
  SessionWorkspacePanelContext,
  SessionWorkspacePanels,
} from "./SessionWorkspacePage";
import { DateTimePickerField } from "../components/FormControls";
import { EnvironmentVariableModal } from "../components/EnvironmentVariableModal";
import {
  useApplicationContextMenuScope,
  type ApplicationContextMenuAction,
} from "../components/ApplicationContextMenu";
import { REGISTRY_HIVE_LABELS, SessionRegistryTree } from "./SessionRegistryTree";
import {
  SessionFileTree,
  sessionFileTreePathKey,
  type SessionFileTreeSnapshot,
} from "./SessionFileTree";
import { registryValueCacheKey, useRegistryValueCache } from "./useRegistryValueCache";
import { RegistryContextMenu, type RegistryContextAction, type RegistryContextTarget } from "./RegistryContextMenu";
import { useApplicationLanguage } from "../i18n/ApplicationLocaleProvider";
import { sessionWorkbenchText, type SessionWorkbenchCopyKey } from "../i18n/session-workbench-copy";
import { isApplicationLanguage, type ApplicationLanguage } from "../../../shared/application-settings-contracts";

function activeWorkbenchLanguage(): ApplicationLanguage {
  const language = document.documentElement.lang;
  return isApplicationLanguage(language) ? language : "en";
}

function useWorkbenchText(): { language: ReturnType<typeof useApplicationLanguage>; text: (key: SessionWorkbenchCopyKey, values?: Record<string, string | number>) => string } {
  const language = useApplicationLanguage();
  const languageRef = useRef(language);
  languageRef.current = language;
  const text = useCallback((key: SessionWorkbenchCopyKey, values?: Record<string, string | number>) =>
    sessionWorkbenchText(languageRef.current, key, values), []);
  return { language, text };
}

type LoadState<T> =
  | { status: "loading" }
  | { status: "ready"; value: T }
  | { status: "error"; error: string };

interface RegistryEntry {
  id: string;
  kind: "key" | "value";
  name: string;
}

interface RegistryListing {
  entries: RegistryEntry[];
  subkeysPage: SessionPageSummary;
  valuesPage: SessionPageSummary;
}

type EnvironmentVariableEditor =
  | { mode: "add" }
  | { mode: "edit"; entry: SessionEnvironmentEntry };

type RegistryEditorMode = "create-key" | "write-value" | "modify-value";

const REGISTRY_HIVES: readonly SessionRegistryHive[] = ["HKCU", "HKLM", "HKCR", "HKU", "HKCC"];

export const defaultSessionWorkspacePanels: SessionWorkspacePanels = {
  overview: (context) => <SessionOverviewPanel key={workspaceRouteKey(context.route)} {...context} />,
  files: (context) => <SessionFilesPanel key={workspaceRouteKey(context.route)} {...context} />,
  processes: (context) => <SessionProcessesPanel key={workspaceRouteKey(context.route)} {...context} />,
  network: (context) => <SessionNetworkPanel key={workspaceRouteKey(context.route)} {...context} />,
  environment: (context) => <SessionEnvironmentPanel key={workspaceRouteKey(context.route)} {...context} />,
  registry: (context) => <SessionRegistryPanel key={workspaceRouteKey(context.route)} {...context} />,
};

export function SessionOverviewPanel({ route, session }: SessionWorkspacePanelContext): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const routeKey = workspaceRouteKey(route);
  const platform = normalizedPlatform(session.os);
  const [identity, setIdentity] = useState<LoadState<SessionIdentityDetail | undefined>>(
    platform === "windows" ? { status: "loading" } : { status: "ready", value: undefined },
  );
  const [screenshot, setScreenshot] = useState<SessionCapturedArtifactResult>();
  const [isScreenshotSaved, setIsScreenshotSaved] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSavingScreenshot, setIsSavingScreenshot] = useState(false);
  const identityRequestSequence = useRef(0);
  const isCurrent = useLatestIdentity(routeKey);

  const loadIdentity = useCallback(async () => {
    if (platform !== "windows") {
      setIdentity({ status: "ready", value: undefined });
      return;
    }
    const expected = routeKey;
    const sequence = ++identityRequestSequence.current;
    setIdentity({ status: "loading" });
    try {
      const result = await runWorkbench({ operationId: "session.identity.current-token-owner" });
      if (isCurrent(expected) && sequence === identityRequestSequence.current) setIdentity({ status: "ready", value: result });
    } catch (error) {
      if (isCurrent(expected) && sequence === identityRequestSequence.current) setIdentity({ status: "error", error: errorMessage(error) });
    }
  }, [isCurrent, platform, routeKey]);

  useEffect(() => {
    identityRequestSequence.current += 1;
    setIdentity(platform === "windows" ? { status: "loading" } : { status: "ready", value: undefined });
    setScreenshot(undefined);
    setIsScreenshotSaved(false);
    void loadIdentity();
  }, [loadIdentity, platform, routeKey]);

  useEffect(() => {
    if (!screenshot) return;
    const remaining = Date.parse(screenshot.artifact.expiresAt) - Date.now();
    if (remaining <= 0) {
      setScreenshot(undefined);
      setIsScreenshotSaved(false);
      return;
    }
    const timer = setTimeout(() => {
      setScreenshot(undefined);
      setIsScreenshotSaved(false);
    }, Math.min(remaining, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [screenshot]);

  const captureScreenshot = useCallback(async () => {
    const expected = routeKey;
    setIsCapturing(true);
    try {
      const captured = await runWorkbench({ operationId: "session.screenshot.capture" });
      if (!isCurrent(expected)) return;
      setScreenshot(captured);
      setIsScreenshotSaved(false);
      toast.success(text("screenshotCaptured"), { description: captured.artifact.suggestedBasename });
    } catch (error) {
      if (isCurrent(expected)) toast.danger(text("screenshotFailed"), { description: errorMessage(error) });
    } finally {
      if (isCurrent(expected)) setIsCapturing(false);
    }
  }, [isCurrent, routeKey, text]);

  const saveScreenshot = useCallback(async () => {
    if (!screenshot) return;
    const expected = routeKey;
    setIsSavingScreenshot(true);
    try {
      const result = await runWorkbench({
        operationId: "session.artifact.save",
        handle: screenshot.artifact.handle,
      });
      if (!isCurrent(expected)) return;
      if (result.status === "saved") {
        toast.success(text("screenshotSaved"), { description: result.suggestedBasename });
        setIsScreenshotSaved(true);
      } else {
        toast.info(text("saveCanceled"));
      }
    } catch (error) {
      if (isCurrent(expected)) toast.danger(text("screenshotSaveFailed"), { description: errorMessage(error) });
    } finally {
      if (isCurrent(expected)) setIsSavingScreenshot(false);
    }
  }, [isCurrent, routeKey, screenshot, text]);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PanelShell
        icon={faShieldHalved}
        title={text("identity")}
        description={text("identityDescription")}
        action={platform === "windows" ? <RefreshButton label={text("refreshIdentity")} pending={identity.status === "loading"} onPress={() => void loadIdentity()} /> : undefined}
      >
        {identity.status === "loading" ? <p className="mb-4 text-xs text-muted" aria-live="polite">{text("loadingWindowsIdentity")}</p> : null}
        {identity.status === "error" ? <div className="mb-5"><PanelError message={identity.error} onRetry={() => void loadIdentity()} /></div> : null}
        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
          <Detail label={text("session")} value={session.name || text("unnamedSession")} />
          <Detail label={text("sessionId")} value={session.id} mono />
          <Detail label={text("liveness")} value={text(session.liveness === "active" ? "active" : "dead")} />
          <Detail label={text("host")} value={identity.status === "ready" ? identity.value?.hostname || session.hostname || text("notReported") : session.hostname || text("notReported")} />
          <Detail label={text("hostId")} value={session.hostId || text("notReported")} mono />
          <Detail label={text("user")} value={identity.status === "ready" ? identity.value?.username || session.username || text("notReported") : session.username || text("notReported")} />
          <Detail label="UID / GID" value={[
            identity.status === "ready" ? identity.value?.uid ?? session.uid : session.uid,
            identity.status === "ready" ? identity.value?.gid ?? session.gid : session.gid,
          ].filter(Boolean).join(" / ") || text("notReported")} mono />
          <Detail label={text("tokenOwner")} value={identity.status === "ready" ? identity.value?.tokenOwner || (platform === "windows" ? text("notReported") : text("windowsOnly")) : platform === "windows" ? text("unavailable") : text("windowsOnly")} />
          <Detail label={text("executable")} value={identity.status === "ready" ? identity.value?.executable || session.executable || text("notReported") : session.executable || text("notReported")} mono />
          <Detail label="PID" value={String(identity.status === "ready" ? identity.value?.pid ?? session.pid ?? text("notReported") : session.pid ?? text("notReported"))} mono />
          <Detail label={text("platform")} value={`${identity.status === "ready" ? identity.value?.os || session.os || text("unknown") : session.os || text("unknown")} / ${identity.status === "ready" ? identity.value?.arch || session.arch || text("unknown") : session.arch || text("unknown")}`} />
          <Detail label={text("version")} value={session.version || text("notReported")} />
          <Detail label={text("locale")} value={session.locale || text("notReported")} />
          <Detail label={text("integrity")} value={session.integrity || text("notReported")} />
          <Detail label={text("transport")} value={session.transport} />
          <Detail label={text("remoteAddress")} value={session.remoteAddress || text("notReported")} mono />
          <Detail label={text("activeC2")} value={session.activeC2 || text("notReported")} mono />
          <Detail label={text("burned")} value={text(session.burned ? "yes" : "no")} />
          <Detail label={text("firstContact")} value={session.firstContactAt ? formatDate(session.firstContactAt, language) : text("notReported")} />
          <Detail label={text("lastCheckin")} value={session.lastCheckinAt ? formatDate(session.lastCheckinAt, language) : text("notReported")} />
          <Detail label={text("reconnectInterval")} value={session.reconnectIntervalMs === undefined ? text("notReported") : formatDuration(session.reconnectIntervalMs)} />
        </dl>
      </PanelShell>

      <PanelShell
        icon={faCamera}
        title={text("screenshot")}
        description={text("screenshotDescription")}
        action={sessionOperationSupportsPlatform("session.screenshot.capture", platform) ? (
          <Button isPending={isCapturing} size="sm" variant="secondary" onPress={() => void captureScreenshot()}>
            <FontAwesomeIcon aria-hidden icon={faCamera} /> {text("capture")}
          </Button>
        ) : null}
      >
        {!sessionOperationSupportsPlatform("session.screenshot.capture", platform) ? (
          <PanelUnavailable title={text("screenshotUnavailable")} description={text("screenshotPlatform")} />
        ) : screenshot ? (
          <div className="overflow-hidden rounded-xl border border-separator bg-default">
            <img
              alt={text("screenshotFrom", { name: session.name || session.hostname || session.id })}
              className="max-h-[420px] w-full object-contain"
              src={screenshot.preview.dataUrl}
            />
            <div className="flex flex-col gap-3 border-t border-separator px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{screenshot.artifact.suggestedBasename}</p>
                <p className="text-xs text-muted">{formatBytes(screenshot.artifact.size)} · {text("expires", { time: formatTime(screenshot.artifact.expiresAt, language) })}</p>
              </div>
              <Button isDisabled={isScreenshotSaved} isPending={isSavingScreenshot} size="sm" variant="secondary" onPress={() => void saveScreenshot()}>
                <FontAwesomeIcon aria-hidden icon={faFloppyDisk} /> {text(isScreenshotSaved ? "saved" : "saveAs")}
              </Button>
            </div>
          </div>
        ) : (
          <PanelEmpty icon={faCamera} title={text("noScreenshot")} description={text("noScreenshotDescription")} />
        )}
      </PanelShell>
    </div>
  );
}

export function SessionNetworkPanel({
  route,
  isTargetTransitionPending,
  onGoToProcess,
  onPopOutPanel,
  standalone = false,
}: SessionWorkspacePanelContext & { standalone?: boolean }): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const routeKey = workspaceRouteKey(route);
  const [selectedTab, setSelectedTab] = useState("interfaces");
  const [connectionQuery, setConnectionQuery] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [refreshIntervalSeconds, setRefreshIntervalSeconds] = useState(10);
  const [interfaces, setInterfaces] = useState<LoadState<SessionBoundedPage<SessionNetworkInterface>>>({ status: "loading" });
  const [connections, setConnections] = useState<LoadState<SessionBoundedPage<SessionNetworkConnection>>>({ status: "loading" });
  const [isLoadingMoreInterfaces, setIsLoadingMoreInterfaces] = useState(false);
  const [isLoadingMoreConnections, setIsLoadingMoreConnections] = useState(false);
  const [isRefreshingConnections, setIsRefreshingConnections] = useState(false);
  const [isPoppingOut, setIsPoppingOut] = useState(false);
  const interfaceRequestSequence = useRef(0);
  const connectionRequestSequence = useRef(0);
  const connectionRequestPending = useRef(false);
  const isCurrent = useLatestIdentity(routeKey);
  const popOut = useCallback(async () => {
    if (!onPopOutPanel) return;
    const expected = routeKey;
    setIsPoppingOut(true);
    try {
      await onPopOutPanel("network");
    } catch (error) {
      if (isCurrent(expected)) toast.danger(text("popOutNetworkFailed"), { description: errorMessage(error) });
    } finally {
      if (isCurrent(expected)) setIsPoppingOut(false);
    }
  }, [isCurrent, onPopOutPanel, routeKey, text]);
  const isRefreshIntervalValid = Number.isInteger(refreshIntervalSeconds) &&
    refreshIntervalSeconds >= 1 && refreshIntervalSeconds <= 3_600;

  const loadInterfaces = useCallback(async (cursor?: string) => {
    const expected = routeKey;
    const sequence = ++interfaceRequestSequence.current;
    if (cursor) setIsLoadingMoreInterfaces(true);
    else setInterfaces({ status: "loading" });
    try {
      const result = await runWorkbench({ operationId: "session.network.interfaces", limit: 100, ...(cursor ? { cursor } : {}) });
      if (!isCurrent(expected) || sequence !== interfaceRequestSequence.current) return;
      setInterfaces((current) => cursor && current.status === "ready"
        ? { status: "ready", value: mergePagedResult(result, uniqueNetworkInterfaces([...current.value.items, ...result.items])) }
        : { status: "ready", value: result });
    } catch (error) {
      if (!isCurrent(expected) || sequence !== interfaceRequestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreInterfacesFailed"), { description: errorMessage(error) });
      else setInterfaces({ status: "error", error: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && sequence === interfaceRequestSequence.current) setIsLoadingMoreInterfaces(false);
    }
  }, [isCurrent, routeKey, text]);

  const loadConnections = useCallback(async (cursor?: string) => {
    if (connectionRequestPending.current) return;
    connectionRequestPending.current = true;
    const expected = routeKey;
    const sequence = ++connectionRequestSequence.current;
    if (cursor) setIsLoadingMoreConnections(true);
    else {
      setIsRefreshingConnections(true);
      setConnections((current) => current.status === "ready" ? current : { status: "loading" });
    }
    try {
      const result = await runWorkbench({
        operationId: "session.network.connections",
        tcp: true,
        udp: true,
        ip4: true,
        ip6: true,
        listening: false,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      if (!isCurrent(expected) || sequence !== connectionRequestSequence.current) return;
      setConnections((current) => cursor && current.status === "ready"
        ? { status: "ready", value: mergePagedResult(result, uniqueNetworkConnections([...current.value.items, ...result.items])) }
        : { status: "ready", value: result });
    } catch (error) {
      if (!isCurrent(expected) || sequence !== connectionRequestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreConnectionsFailed"), { description: errorMessage(error) });
      else {
        setConnections({ status: "error", error: errorMessage(error) });
        setAutoRefresh(false);
      }
    } finally {
      if (isCurrent(expected) && sequence === connectionRequestSequence.current) {
        connectionRequestPending.current = false;
        setIsLoadingMoreConnections(false);
        setIsRefreshingConnections(false);
      }
    }
  }, [isCurrent, routeKey, text]);

  useEffect(() => {
    interfaceRequestSequence.current += 1;
    connectionRequestSequence.current += 1;
    connectionRequestPending.current = false;
    setSelectedTab("interfaces");
    setConnectionQuery("");
    setAutoRefresh(false);
    setRefreshIntervalSeconds(10);
    setInterfaces({ status: "loading" });
    setConnections({ status: "loading" });
    setIsLoadingMoreInterfaces(false);
    setIsLoadingMoreConnections(false);
    void loadInterfaces();
    void loadConnections();
  }, [loadConnections, loadInterfaces, routeKey]);

  useEffect(() => {
    if (!autoRefresh || selectedTab !== "netstat" || !isRefreshIntervalValid || isTargetTransitionPending) return;
    const interval = window.setInterval(() => void loadConnections(), refreshIntervalSeconds * 1_000);
    return () => window.clearInterval(interval);
  }, [autoRefresh, isRefreshIntervalValid, isTargetTransitionPending, loadConnections, refreshIntervalSeconds, selectedTab]);

  const connectionQueryTokens = useMemo(
    () => normalizeFuzzyQuery(connectionQuery).split(/\s+/u).filter(Boolean),
    [connectionQuery],
  );
  const connectionRows = useMemo(
    () => connections.status === "ready"
      ? connections.value.items.map((connection, index) => ({ connection, id: networkConnectionKey(connection, index) }))
        .filter(({ connection }) => fuzzyNetworkConnectionMatches(connection, connectionQueryTokens))
      : [],
    [connections, connectionQueryTokens],
  );
  const connectionColumns = useMemo<DataGridColumn<(typeof connectionRows)[number]>[]>(() => [
    {
      id: "protocol",
      header: text("protocol"),
      isRowHeader: true,
      minWidth: 100,
      cell: ({ connection }) => <span className="font-mono text-xs uppercase">{connection.protocol}</span>,
    },
    {
      id: "local",
      header: text("local"),
      minWidth: 200,
      cell: ({ connection }) => <Address value={connection.local} />,
    },
    {
      id: "remote",
      header: text("remote"),
      minWidth: 200,
      cell: ({ connection }) => <Address value={connection.remote} />,
    },
    {
      id: "state",
      header: text("state"),
      minWidth: 120,
      cell: ({ connection }) => <Chip size="sm" variant="soft">{connection.state || text("unknown")}</Chip>,
    },
    {
      id: "process",
      header: text("process"),
      minWidth: 180,
      cell: ({ connection }) => (
        <span className="text-xs text-muted">
          {connection.process ? `${connection.process.executable || text("process")} (${connection.process.pid})` : text("notReported")}
        </span>
      ),
    },
  ], [language, text]);

  return (
    <PanelShell
      fill={standalone}
      scrollBody={standalone}
      icon={faNetworkWired}
      title={text("network")}
      description={text("networkDescription")}
      action={<div className="flex items-center gap-2">
        <RefreshButton
          label={text(selectedTab === "interfaces" ? "refreshInterfaces" : "refreshNetstat")}
          pending={selectedTab === "interfaces" ? interfaces.status === "loading" : isRefreshingConnections}
          disabled={isTargetTransitionPending || (selectedTab === "interfaces" ? isLoadingMoreInterfaces : isLoadingMoreConnections)}
          onPress={() => { if (selectedTab === "interfaces") void loadInterfaces(); else void loadConnections(); }}
        />
        {onPopOutPanel ? (
          <Tooltip delay={250}>
            <Button
              aria-label={text("popOutNetwork")}
              isIconOnly
              isPending={isPoppingOut}
              size="sm"
              variant="ghost"
              onPress={() => void popOut()}
            >
              <FontAwesomeIcon aria-hidden icon={faArrowUpRightFromSquare} />
            </Button>
            <Tooltip.Content>{text("popOutNetwork")}</Tooltip.Content>
          </Tooltip>
        ) : null}
      </div>}
    >
      <Tabs className="min-w-0" selectedKey={selectedTab} onSelectionChange={(key) => setSelectedTab(String(key))}>
        <Tabs.ListContainer className="w-fit max-w-full">
          <Tabs.List aria-label={text("networkViews")} className="p-0.5">
            <Tabs.Tab className="h-6 px-2.5 text-xs" id="interfaces">{text("interfaces")}<Tabs.Indicator /></Tabs.Tab>
            <Tabs.Tab className="h-6 px-2.5 text-xs" id="netstat">Netstat<Tabs.Indicator /></Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="flex min-w-0 flex-col gap-3 pt-5" id="interfaces">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground" id="network-interfaces-heading">{text("interfaces")}</h3>
              {interfaces.status === "ready" ? <InventoryCount loaded={interfaces.value.items.length} noun={text("interfaces").toLowerCase()} page={interfaces.value.page} /> : null}
            </div>
          </div>
          {interfaces.status === "loading" ? <PanelLoading label={text("loadingInterfaces")} /> : null}
          {interfaces.status === "error" ? <PanelError message={interfaces.error} onRetry={() => void loadInterfaces()} /> : null}
          {interfaces.status === "ready" ? (
            <>
              {interfaces.value.page.truncated ? <BoundedNotice nextCursor={interfaces.value.page.nextCursor} noun={text("interfaces").toLowerCase()} /> : null}
              {interfaces.value.items.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {interfaces.value.items.map((item) => (
                    <article className="rounded-xl border border-separator bg-default px-4 py-3" key={`${item.index}:${item.name}`}>
                      <div className="flex items-center justify-between gap-3">
                        <p className="truncate text-sm font-medium text-foreground">{item.name || text("interfaceNumber", { number: item.index })}</p>
                        <span className="font-mono text-[11px] text-muted">#{item.index}</span>
                      </div>
                      <p className="mt-2 truncate font-mono text-xs text-muted">{item.macAddress || text("noMacAddress")}</p>
                      <ul className="mt-2 space-y-1">
                        {item.addresses.map((address) => <li className="truncate font-mono text-xs" key={address}>{address}</li>)}
                      </ul>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted">{text("noInterfaces")}</p>
              )}
              {interfaces.value.page.nextCursor ? (
                <div className="flex justify-center"><Button isPending={isLoadingMoreInterfaces} size="sm" variant="tertiary" onPress={() => void loadInterfaces(interfaces.value.page.nextCursor)}>{text("loadMoreInterfaces")}</Button></div>
              ) : null}
            </>
          ) : null}
        </Tabs.Panel>
        <Tabs.Panel className="flex min-w-0 flex-col gap-3 pt-5" id="netstat">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 max-w-full">
              <h3 className="text-sm font-semibold text-foreground">{text("connections")}</h3>
              {connections.status === "ready" ? connectionQueryTokens.length > 0 ? (
                <p aria-live="polite" className="break-words text-xs tabular-nums text-muted" role="status">
                  {text("showingConnections", { shown: new Intl.NumberFormat(language).format(connectionRows.length), total: new Intl.NumberFormat(language).format(connections.value.items.length), query: connectionQuery.trim() })}
                </p>
              ) : <InventoryCount loaded={connections.value.items.length} noun={text("connections").toLowerCase()} page={connections.value.page} /> : null}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-4">
              <SearchField
                aria-label={text("filterNetstat")}
                className="w-72 max-w-full"
                value={connectionQuery}
                variant="secondary"
                onChange={setConnectionQuery}
              >
                <SearchField.Group>
                  <SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon>
                  <SearchField.Input maxLength={200} placeholder={text("filterConnections")} />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted">{text("every")}</span>
                <NumberField
                  aria-label={text("refreshInterval")}
                  className="w-24"
                  isInvalid={!isRefreshIntervalValid}
                  minValue={1}
                  maxValue={3_600}
                  step={1}
                  value={refreshIntervalSeconds}
                  variant="secondary"
                  onChange={(value) => setRefreshIntervalSeconds(value ?? Number.NaN)}
                >
                  <NumberField.Group className="grid-cols-1"><NumberField.Input className="w-full tabular-nums" /></NumberField.Group>
                  <FieldError>{text("secondsLimit")}</FieldError>
                </NumberField>
                <span className="text-sm text-muted">{text("seconds")}</span>
              </div>
              <Switch isDisabled={isTargetTransitionPending} isSelected={autoRefresh} onChange={setAutoRefresh}>
                <Switch.Content>
                  <Label>{text("autoRefresh")}</Label>
                  <Switch.Control><Switch.Thumb /></Switch.Control>
                </Switch.Content>
              </Switch>
            </div>
          </div>
          {connections.status === "loading" ? <PanelLoading label={text("loadingConnections")} /> : null}
          {connections.status === "error" ? <PanelError message={connections.error} onRetry={() => void loadConnections()} /> : null}
          {connections.status === "ready" ? (
            <>
              {connections.value.page.truncated ? <BoundedNotice nextCursor={connections.value.page.nextCursor} noun={text("connections").toLowerCase()} /> : null}
              <NetworkConnectionContextMenu disabled={isTargetTransitionPending} rows={connectionRows} onGoToProcess={onGoToProcess}>
                <DataGrid
                  aria-label={text("sessionNetworkConnections")}
                  columns={connectionColumns}
                  contentClassName="min-w-[820px]"
                  data={connectionRows}
                  getRowId={(row) => row.id}
                  variant="secondary"
                  renderEmptyState={() => <GridEmpty label={text(connectionQueryTokens.length > 0 ? "noMatchingConnections" : "noConnections")} />}
                />
              </NetworkConnectionContextMenu>
              {connections.value.page.nextCursor ? (
                <div className="flex justify-center"><Button isDisabled={isRefreshingConnections || isTargetTransitionPending} isPending={isLoadingMoreConnections} size="sm" variant="tertiary" onPress={() => void loadConnections(connections.value.page.nextCursor)}>{text("loadMoreConnections")}</Button></div>
              ) : null}
            </>
          ) : null}
        </Tabs.Panel>
      </Tabs>
    </PanelShell>
  );
}

function NetworkConnectionContextMenu({
  children,
  disabled,
  rows,
  onGoToProcess,
}: {
  children: ReactNode;
  disabled: boolean;
  rows: readonly { id: string; connection: SessionNetworkConnection }[];
  onGoToProcess: ((pid: number) => void) | undefined;
}): React.JSX.Element {
  const { text } = useWorkbenchText();
  const [context, setContext] = useState<{ pid: number; onGoToProcess: (pid: number) => void }>();
  const scope = useApplicationContextMenuScope({
    actions: context ? [{
      id: "go-to-process",
      label: text("goToProcess"),
      icon: faMicrochip,
      isDisabled: disabled,
      onAction: () => context.onGoToProcess(context.pid),
    }] : [],
  });

  return (
    <div
      {...scope}
      className="contents"
      onContextMenuCapture={(event) => {
        const element = event.target instanceof Element ? event.target : undefined;
        const row = element?.closest<HTMLElement>('[role="row"][data-key]');
        const connection = row && event.currentTarget.contains(row)
          ? rows.find((candidate) => candidate.id === row.dataset["key"])?.connection
          : undefined;
        const pid = connection?.process?.pid;
        // Capture the clicked PID and route-bound callback, even if polling
        // replaces this row while its context menu remains open.
        setContext(onGoToProcess && pid !== undefined && Number.isSafeInteger(pid) && pid >= 0
          ? { pid, onGoToProcess }
          : undefined);
      }}
    >
      {children}
    </div>
  );
}

export function SessionFilesPanel({ route, session, onPopOutPanel }: SessionWorkspacePanelContext): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const routeKey = workspaceRouteKey(route);
  const platform = normalizedPlatform(session.os);
  const isWindows = platform === "windows";
  const [mode, setMode] = useState<FileWorkbenchMode>("browser");
  const [state, setState] = useState<LoadState<SessionDirectoryListing>>({ status: "loading" });
  const [stateRouteKey, setStateRouteKey] = useState(routeKey);
  const [treeCache, setTreeCache] = useState<SessionFileTreeCacheState>(() => ({
    routeKey,
    snapshots: new Map(),
  }));
  const [currentPath, setCurrentPath] = useState("");
  const [requestedPath, setRequestedPath] = useState("");
  const [pathDraft, setPathDraft] = useState("");
  const [folderName, setFolderName] = useState("");
  const [isFolderDialogOpen, setIsFolderDialogOpen] = useState(false);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isPoppingOut, setIsPoppingOut] = useState(false);
  const [droppedUpload, setDroppedUpload] = useState<PendingDroppedUpload>();
  const [droppedUploadRemotePath, setDroppedUploadRemotePath] = useState("");
  const [droppedUploadIsIOC, setDroppedUploadIsIOC] = useState(false);
  const [isNavigating, setIsNavigating] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [busyFile, setBusyFile] = useState<string>();
  const [inspector, setInspector] = useState<FileInspectorSelection>();
  const [destructiveRefreshToken, setDestructiveRefreshToken] = useState(0);
  const navigationRequestSequence = useRef(0);
  const fileActionsLocked = useRef(true);
  const isCurrent = useLatestIdentity(routeKey);
  const popOut = useCallback(async () => {
    if (!onPopOutPanel) return;
    const expected = routeKey;
    setIsPoppingOut(true);
    try {
      await onPopOutPanel("files");
    } catch (error) {
      if (isCurrent(expected)) {
        toast.danger(text("popOutFileBrowserFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (isCurrent(expected)) setIsPoppingOut(false);
    }
  }, [isCurrent, onPopOutPanel, routeKey, text]);
  const destructive = useDestructiveAction(routeKey, () => {
    setInspector(undefined);
    setDestructiveRefreshToken((current) => current + 1);
    if (currentPath) void loadPath(currentPath);
  });
  const visibleState: LoadState<SessionDirectoryListing> = stateRouteKey === routeKey ? state : { status: "loading" };
  const visibleCurrentPath = stateRouteKey === routeKey ? currentPath : "";
  const visiblePathDraft = stateRouteKey === routeKey ? pathDraft : "";
  const visibleRequestedPath = stateRouteKey === routeKey ? requestedPath : "";
  const visibleDroppedUpload = droppedUpload?.routeKey === routeKey ? droppedUpload : undefined;
  const locationActionsAvailable = visibleState.status === "ready" &&
    visibleState.value.exists === true &&
    visibleState.value.path === currentPath &&
    !isNavigating;

  const loadPath = useCallback(async (path: string, cursor?: string) => {
    const expected = routeKey;
    const requestSequence = ++navigationRequestSequence.current;
    if (cursor) setIsLoadingMore(true);
    else {
      setIsLoadingMore(false);
      setRequestedPath(path);
      setIsNavigating(true);
    }
    setState((current) => cursor && current.status === "ready" ? current : { status: "loading" });
    try {
      const listing = await runWorkbench({
        operationId: "session.filesystem.ls",
        path,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      if (!isCurrent(expected) || requestSequence !== navigationRequestSequence.current) return;
      if (!listing.exists) {
        if (cursor) {
          toast.danger(text("loadMoreFilesFailed"), { description: text("pathNoLongerExists", { path }) });
          return;
        }
        setRequestedPath(path);
        setPathDraft(path);
        setState({ status: "ready", value: listing });
        return;
      }
      setTreeCache((current) => updateSessionFileTreeCache(current, expected, listing, isWindows, cursor !== undefined));
      setCurrentPath(listing.path);
      setRequestedPath(listing.path);
      setPathDraft(listing.path);
      setState((current) => cursor && current.status === "ready"
        ? { status: "ready", value: mergePagedResult(listing, uniqueFiles([...current.value.items, ...listing.items])) }
        : { status: "ready", value: listing });
    } catch (error) {
      if (!isCurrent(expected) || requestSequence !== navigationRequestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreFilesFailed"), { description: errorMessage(error) });
      else setState({ status: "error", error: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && requestSequence === navigationRequestSequence.current) {
        if (cursor) setIsLoadingMore(false);
        else setIsNavigating(false);
      }
    }
  }, [isCurrent, isWindows, routeKey, text]);

  const initializeFiles = useCallback(async () => {
    const expected = routeKey;
    const requestSequence = ++navigationRequestSequence.current;
    setStateRouteKey(routeKey);
    setTreeCache({ routeKey, snapshots: new Map() });
    setCurrentPath("");
    setRequestedPath("");
    setPathDraft("");
    setIsNavigating(true);
    setIsLoadingMore(false);
    setState({ status: "loading" });
    try {
      const result = await runWorkbench({ operationId: "session.filesystem.pwd" });
      if (!isCurrent(expected) || requestSequence !== navigationRequestSequence.current) return;
      await loadPath(result.path);
    } catch (error) {
      if (!isCurrent(expected) || requestSequence !== navigationRequestSequence.current) return;
      setState({ status: "error", error: errorMessage(error) });
      setIsNavigating(false);
    }
  }, [isCurrent, loadPath, routeKey]);

  const refreshDirectory = useCallback(() => {
    if (!currentPath) return;
    setTreeCache({ routeKey, snapshots: new Map() });
    void loadPath(currentPath);
  }, [currentPath, loadPath, routeKey]);

  useEffect(() => {
    setMode("browser");
    setIsFolderDialogOpen(false);
    setFolderName("");
    setDroppedUpload(undefined);
    setDroppedUploadRemotePath("");
    setDroppedUploadIsIOC(false);
    setIsUploading(false);
    setInspector(undefined);
    setBusyFile(undefined);
    void initializeFiles();
    return () => {
      navigationRequestSequence.current += 1;
    };
  }, [initializeFiles, routeKey]);

  const createFolder = useCallback(async () => {
    const name = folderName.trim();
    if (!name || !currentPath || !locationActionsAvailable) return;
    const expected = routeKey;
    setIsCreatingFolder(true);
    try {
      const result = await runWorkbench({
        operationId: "session.filesystem.mkdir",
        path: joinRemotePath(currentPath, name, isWindows),
      });
      if (!isCurrent(expected)) return;
      toast.success(text("folderCreated"), { description: result.path ?? result.message });
      setFolderName("");
      setIsFolderDialogOpen(false);
      await loadPath(currentPath);
    } catch (error) {
      if (isCurrent(expected)) notifyWorkbenchFailure(text("createFolderFailed"), text("folderOutcomeUnknown"), error);
    } finally {
      if (isCurrent(expected)) setIsCreatingFolder(false);
    }
  }, [currentPath, folderName, isCurrent, isWindows, loadPath, locationActionsAvailable, routeKey]);

  const upload = useCallback(async () => {
    if (!currentPath || !locationActionsAvailable) return;
    const expected = routeKey;
    setIsUploading(true);
    try {
      const result = await runWorkbench({
        operationId: "session.filesystem.upload-open",
        remotePath: currentPath,
        isIOC: false,
        isDirectory: false,
        overwrite: false,
      });
      if (!isCurrent(expected)) return;
      if (result.status === "uploaded") {
        toast.success(text("uploadComplete"), { description: result.suggestedBasename });
        await loadPath(currentPath);
      } else {
        toast.info(text("uploadCanceled"));
      }
    } catch (error) {
      if (isCurrent(expected)) notifyWorkbenchFailure(text("uploadFailed"), text("uploadOutcomeUnknown"), error);
    } finally {
      if (isCurrent(expected)) setIsUploading(false);
    }
  }, [currentPath, isCurrent, loadPath, locationActionsAvailable, routeKey]);

  const handleDroppedUpload = useCallback(async (items: readonly unknown[]) => {
    if (
      mode !== "browser" ||
      !currentPath ||
      !locationActionsAvailable ||
      isUploading ||
      visibleDroppedUpload ||
      destructive.isPreparing ||
      destructive.isExecuting ||
      busyFile !== undefined
    ) return;
    if (items.length !== 1 || !isNativeFileDropItem(items[0])) {
      toast.danger(text("chooseOneFile"), { description: text("dropOneFile") });
      return;
    }

    const expected = routeKey;
    const expectedNavigation = navigationRequestSequence.current;
    try {
      const file = await items[0].getFile();
      if (
        !isCurrent(expected) ||
        expectedNavigation !== navigationRequestSequence.current
      ) return;
      if (file.size > SESSION_WORKBENCH_MAX_ARTIFACT_BYTES) {
        toast.danger(text("fileTooLarge"), { description: text("dropFileLimit") });
        return;
      }
      setDroppedUpload({ file, routeKey: expected });
      setDroppedUploadRemotePath(currentPath);
      setDroppedUploadIsIOC(false);
    } catch (error) {
      if (isCurrent(expected) && expectedNavigation === navigationRequestSequence.current) {
        toast.danger(text("droppedFileReadFailed"), { description: errorMessage(error) });
      }
    }
  }, [
    busyFile,
    currentPath,
    destructive.isExecuting,
    destructive.isPreparing,
    isCurrent,
    isUploading,
    locationActionsAvailable,
    mode,
    routeKey,
    visibleDroppedUpload,
  ]);

  const confirmDroppedUpload = useCallback(async () => {
    const pending = visibleDroppedUpload;
    const remotePath = droppedUploadRemotePath.trim();
    if (
      !pending ||
      !remotePath ||
      pending.file.size > SESSION_WORKBENCH_MAX_ARTIFACT_BYTES ||
      !currentPath ||
      !locationActionsAvailable ||
      isUploading
    ) return;

    const expected = routeKey;
    setIsUploading(true);
    try {
      const result = await runDroppedUpload(pending.file, {
        remotePath,
        isIOC: droppedUploadIsIOC,
        isDirectory: false,
        overwrite: false,
      });
      if (!isCurrent(expected)) return;
      setDroppedUpload(undefined);
      setDroppedUploadRemotePath("");
      setDroppedUploadIsIOC(false);
      if (result.status === "uploaded") {
        toast.success(text("uploadComplete"), { description: result.suggestedBasename });
        await loadPath(currentPath);
      } else {
        toast.info(text("uploadCanceled"));
      }
    } catch (error) {
      if (isCurrent(expected)) {
        setDroppedUpload(undefined);
        setDroppedUploadRemotePath("");
        setDroppedUploadIsIOC(false);
        notifyWorkbenchFailure(text("uploadFailed"), text("uploadOutcomeUnknown"), error);
      }
    } finally {
      if (isCurrent(expected)) setIsUploading(false);
    }
  }, [
    currentPath,
    droppedUploadIsIOC,
    droppedUploadRemotePath,
    isCurrent,
    isUploading,
    loadPath,
    locationActionsAvailable,
    routeKey,
    visibleDroppedUpload,
  ]);

  const download = useCallback(async (file: SessionFileEntry) => {
    const expected = routeKey;
    const downloadingToastId = toast(text("downloading"), {
      description: file.name,
      isLoading: true,
      timeout: 0,
    });
    setBusyFile(file.path);
    try {
      const result = await runWorkbench({
        operationId: "session.filesystem.download",
        path: file.path,
        maxBytes: SESSION_WORKBENCH_MAX_COMPLETE_FILE_BYTES,
      });
      if (!isCurrent(expected)) return;
      if (result.status === "saved") toast.success(text("fileSaved"), { description: result.suggestedBasename });
      else toast.info(text("downloadCanceled"));
    } catch (error) {
      if (isCurrent(expected)) toast.danger(text("downloadFailed"), { description: errorMessage(error) });
    } finally {
      toast.close(downloadingToastId);
      if (isCurrent(expected)) setBusyFile(undefined);
    }
  }, [isCurrent, routeKey]);

  const addToLoot = useCallback(async (file: SessionFileEntry) => {
    const expected = routeKey;
    const addingToLootToastId = toast(text("addingToLoot"), {
      description: file.name,
      isLoading: true,
      timeout: 0,
    });
    setBusyFile(file.path);
    try {
      const result = await runWorkbench({
        operationId: "session.filesystem.add-to-loot",
        path: file.path,
        maxBytes: SESSION_WORKBENCH_MAX_COMPLETE_FILE_BYTES,
      });
      if (!isCurrent(expected)) return;
      toast.success(text("fileAddedToLoot"), { description: result.fileName });
    } catch (error) {
      if (isCurrent(expected)) {
        notifyWorkbenchFailure(text("addToLootFailed"), text("lootOutcomeUnknown"), error);
      }
    } finally {
      toast.close(addingToLootToastId);
      if (isCurrent(expected)) setBusyFile(undefined);
    }
  }, [isCurrent, routeKey]);

  const openInspector = useCallback((file: SessionFileEntry, section: FileInspectorSection = "view") => {
    if (file.isDirectory && section === "view") {
      void loadPath(file.path);
      return;
    }
    setInspector({ file, routeKey, section });
  }, [loadPath, routeKey]);

  const handleFileAction = useCallback((file: SessionFileEntry, action: FileRowAction) => {
    if (!locationActionsAvailable || destructive.isPreparing || destructive.isExecuting) return;
    switch (action) {
      case "open":
        if (file.isDirectory) void loadPath(file.path);
        else openInspector(file);
        return;
      case "download":
        if (!file.isDirectory) void download(file);
        return;
      case "edit-text":
        if (!file.isDirectory) {
          const expected = routeKey;
          setBusyFile(file.path);
          void window.sliver.openRemoteTextEditor({ remotePath: file.path }).then((result) => {
            if (!isCurrent(expected)) return;
            if (!result.ok) toast.danger(text("textEditorOpenFailed"), { description: result.error });
          }).catch((error: unknown) => {
            if (isCurrent(expected)) toast.danger(text("textEditorOpenFailed"), { description: errorMessage(error) });
          }).finally(() => {
            if (isCurrent(expected)) setBusyFile(undefined);
          });
        }
        return;
      case "add-to-loot":
        if (!file.isDirectory) void addToLoot(file);
        return;
      case "copy":
      case "move":
      case "permissions":
      case "times":
        openInspector(file, action);
        return;
      case "upload-overwrite":
        if (!file.isDirectory) {
          void destructive.prepare({
            actionId: "session.filesystem.upload-overwrite",
            remotePath: file.path,
            isIOC: false,
            isDirectory: false,
            overwrite: true,
          });
        }
        return;
      case "delete":
        void destructive.prepare({
          actionId: "session.filesystem.rm",
          path: file.path,
          recursive: file.isDirectory,
          force: false,
        });
    }
  }, [addToLoot, destructive, download, isCurrent, loadPath, locationActionsAvailable, openInspector, routeKey]);

  const fileActionsDisabled = !locationActionsAvailable ||
    destructive.isPreparing ||
    destructive.isExecuting ||
    isUploading ||
    busyFile !== undefined;
  const dropUploadDisabled = fileActionsDisabled || visibleDroppedUpload !== undefined;
  fileActionsLocked.current = fileActionsDisabled;
  const contextNavigationSequence = navigationRequestSequence.current;
  const contextFileAction = (file: SessionFileEntry, action: FileContextAction) => {
    if (
      !isCurrent(routeKey) ||
      contextNavigationSequence !== navigationRequestSequence.current ||
      fileActionsLocked.current
    ) return;
    handleFileAction(file, action);
  };

  const columns = useMemo<DataGridColumn<SessionFileEntry>[]>(() => [
    {
      id: "name",
      header: text("name"),
      accessorKey: "name",
      allowsSorting: true,
      isRowHeader: true,
      minWidth: 260,
      cell: (file) => (
        <div className="flex min-w-0 items-center gap-2 py-1">
          <FontAwesomeIcon aria-hidden className={file.isDirectory ? "text-accent" : "text-muted"} icon={file.isDirectory ? faFolder : faFile} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{file.name}</p>
            {file.linkTarget ? <p className="truncate font-mono text-[11px] text-muted">→ {file.linkTarget}</p> : null}
          </div>
        </div>
      ),
    },
    {
      id: "size",
      header: text("size"),
      minWidth: 110,
      cell: (file) => <span className="font-mono text-xs text-muted">{file.isDirectory ? "—" : formatByteString(file.sizeBytes)}</span>,
    },
    {
      id: "mode",
      header: text("mode"),
      accessorKey: "mode",
      minWidth: 120,
      cell: (file) => <span className="font-mono text-xs text-muted">{file.mode || "—"}</span>,
    },
    {
      id: "modified",
      header: text("modified"),
      accessorKey: "modifiedAt",
      allowsSorting: true,
      minWidth: 180,
      cell: (file) => <span className="text-xs text-muted">{file.modifiedAt ? formatDate(file.modifiedAt, language) : text("notReported")}</span>,
    },
    {
      id: "actions",
      header: text("actions"),
      align: "end",
      minWidth: 90,
      cell: (file) => (
        <div className="flex justify-end gap-1">
          <FileMoreActions
            canManagePermissions={sessionOperationSupportsPlatform("session.filesystem.chmod", platform)}
            file={file}
            isDisabled={fileActionsDisabled}
            isPending={busyFile === file.path}
            onAction={(action) => handleFileAction(file, action)}
          />
        </div>
      ),
    },
  ], [busyFile, fileActionsDisabled, handleFileAction, language, platform, text]);

  const crumbs = useMemo(() => pathBreadcrumbs(visibleCurrentPath, isWindows), [visibleCurrentPath, isWindows]);
  const parentPath = crumbs.length > 1 ? crumbs[crumbs.length - 2]?.path : undefined;
  const treeSnapshots = useMemo(() => treeCache.routeKey === routeKey
    ? [...treeCache.snapshots.values()]
    : [], [routeKey, treeCache]);

  return (
    <>
      <section className="session-files-browser flex h-full max-h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-separator bg-surface" aria-label={text("fileBrowserRegion")}>
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-separator px-3 py-2">
          <h2 className="mr-3 px-1 text-sm font-semibold text-foreground">{text("fileBrowser")}</h2>
          {mode === "browser" ? (
            <>
              <Button isDisabled={!locationActionsAvailable} size="sm" variant="ghost" onPress={() => { setFolderName(""); setIsFolderDialogOpen(true); }}>
                <FontAwesomeIcon aria-hidden icon={faFolderPlus} /> {text("newFolder")}
              </Button>
              <Button isDisabled={!locationActionsAvailable} isPending={isUploading} size="sm" variant="ghost" onPress={() => void upload()}>
                <FontAwesomeIcon aria-hidden icon={faUpload} /> {text("upload")}
              </Button>
            </>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {mode === "browser" ? (
              <RefreshButton
                disabled={!locationActionsAvailable}
                label={text("refreshDirectory")}
                pending={isNavigating}
                onPress={refreshDirectory}
              />
            ) : null}
            <Segment aria-label={text("filesystemMode")} selectedKey={mode} size="sm" onSelectionChange={(key) => setMode(String(key) as FileWorkbenchMode)}>
              <Segment.Item id="browser">{text("browser")}</Segment.Item>
              <Segment.Item id="search">{text("search")}</Segment.Item>
              <Segment.Item id="storage">{text("mounts")}</Segment.Item>
            </Segment>
            {onPopOutPanel ? (
              <Tooltip delay={250}>
                <Button
                  aria-label={text("popOutFileBrowser")}
                  isIconOnly
                  isPending={isPoppingOut}
                  size="sm"
                  variant="ghost"
                  onPress={() => void popOut()}
                >
                  <FontAwesomeIcon aria-hidden icon={faArrowUpRightFromSquare} />
                </Button>
                <Tooltip.Content>{text("popOutFileBrowser")}</Tooltip.Content>
              </Tooltip>
            ) : null}
          </div>
        </div>
        {mode === "browser" ? (
          <>
            <form
              className="flex shrink-0 items-center gap-2 border-b border-separator px-3 py-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (pathDraft.trim() && !isNavigating) void loadPath(pathDraft.trim());
              }}
            >
              <IconButton
                isDisabled={!locationActionsAvailable || !parentPath}
                label={text("upOneFolder")}
                icon={faArrowUp}
                onPress={() => parentPath && void loadPath(parentPath)}
              />
              <TextField aria-label={text("remotePath")} className="min-w-0 flex-1" value={visiblePathDraft} variant="secondary" onChange={setPathDraft}>
                <Input className="font-mono text-xs" placeholder={isWindows ? "C:\\" : "/"} spellCheck={false} />
              </TextField>
              <Button isDisabled={!pathDraft.trim() || isNavigating} isPending={isNavigating} size="sm" type="submit" variant="secondary">{text("go")}</Button>
            </form>
            <div className="min-h-0 flex-1 overflow-hidden bg-background">
              <Resizable orientation="horizontal">
                <Resizable.Panel defaultSize="260px" groupResizeBehavior="preserve-pixel-size" maxSize="50%" minSize="160px">
                  <div className="flex h-full min-h-0 min-w-0 flex-col" aria-label={text("folderNavigation")}>
                    <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-2 py-2" data-files-scroll-region="folders">
                      <SessionFileTree
                        breadcrumbs={crumbs}
                        isDisabled={!locationActionsAvailable}
                        path={visibleCurrentPath}
                        snapshots={treeSnapshots}
                        windows={isWindows}
                        onNavigate={(path) => void loadPath(path)}
                      />
                    </div>
                  </div>
                </Resizable.Panel>
                <Resizable.Handle aria-label={text("resizeFolderNavigation")} type="line" variant="secondary" withIndicator />
                <Resizable.Panel minSize={35}>
                  <DropZone className="h-full min-h-0 min-w-0">
                    <DropZone.Area
                      aria-label={text("uploadLocalTo", { path: visibleCurrentPath })}
                      className="relative h-full min-h-0 min-w-0 items-stretch justify-start gap-0 rounded-none border-0 p-0 text-start"
                      isDisabled={dropUploadDisabled}
                      onDrop={(event) => void handleDroppedUpload(event.items)}
                    >
                      {({ isDropTarget }) => (
                        <>
                          <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col" aria-label={text("directoryContents")}>
                            {visibleState.status === "loading" ? <PanelLoading label={visibleRequestedPath ? text("loadingPath", { path: visibleRequestedPath }) : text("loadingDirectory")} /> : null}
                            {visibleState.status === "error" ? (
                              <div className="overflow-auto p-4">
                                <PanelError
                                  message={visibleState.error}
                                  onRetry={() => visibleRequestedPath ? void loadPath(visibleRequestedPath) : void initializeFiles()}
                                />
                              </div>
                            ) : null}
                            {visibleState.status === "ready" && !visibleState.value.exists ? (
                              <div className="overflow-auto p-4">
                                <PanelError
                                  message={text("remotePathMissing", { path: visibleRequestedPath || visibleState.value.path })}
                                  onRetry={() => visibleRequestedPath && void loadPath(visibleRequestedPath)}
                                />
                              </div>
                            ) : null}
                            {visibleState.status === "ready" && visibleState.value.exists ? (
                              <>
                                <div className="min-h-0 flex-1 overflow-hidden" data-files-scroll-region="entries">
                                  <FileContextMenu
                                    disabled={fileActionsDisabled}
                                    files={visibleState.value.items}
                                    onAction={contextFileAction}
                                  >
                                    <DataGrid
                                      aria-label={text("filesIn", { path: visibleState.value.path })}
                                      className="session-files-grid h-full rounded-none bg-transparent p-0"
                                      columns={columns}
                                      contentClassName="min-w-[780px]"
                                      data={visibleState.value.items}
                                      getRowId={(file) => file.path}
                                      scrollContainerClassName="h-full max-h-full overflow-auto overscroll-contain rounded-none"
                                      variant="secondary"
                                      onRowAction={(key) => {
                                        const file = visibleState.value.items.find((candidate) => candidate.path === String(key));
                                        if (file) openInspector(file);
                                      }}
                                      renderEmptyState={() => <GridEmpty label={text("directoryEmpty")} />}
                                    />
                                  </FileContextMenu>
                                </div>
                                {visibleState.value.page.nextCursor ? (
                                  <div className="shrink-0 border-t border-separator p-2">
                                    <Button isPending={isLoadingMore} size="sm" variant="ghost" onPress={() => void loadPath(visibleState.value.path, visibleState.value.page.nextCursor)}>{text("loadMore")}</Button>
                                  </div>
                                ) : null}
                              </>
                            ) : null}
                          </div>
                          {isDropTarget ? (
                            <div
                              className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-1 rounded-xl border border-accent bg-accent-soft px-6 py-4 text-center text-accent-soft-foreground"
                              role="status"
                            >
                              <FontAwesomeIcon aria-hidden className="mb-1 text-xl" icon={faUpload} />
                              <p className="text-sm font-semibold">{text("dropToUpload")}</p>
                              <p className="max-w-full truncate font-mono text-xs" title={visibleCurrentPath}>{visibleCurrentPath}</p>
                              <p className="text-xs">{text("oneFileLimit")}</p>
                            </div>
                          ) : null}
                        </>
                      )}
                    </DropZone.Area>
                  </DropZone>
                </Resizable.Panel>
              </Resizable>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-separator px-4 py-2 text-xs text-muted">
              <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={visibleRequestedPath || visibleCurrentPath}>
                {visibleRequestedPath || visibleCurrentPath || text("filesystem")}
              </span>
              {visibleState.status === "ready" && visibleState.value.exists ? (
                <InventoryCount loaded={visibleState.value.items.length} noun={text("items")} page={visibleState.value.page} />
              ) : <span role="status">{text(visibleState.status === "loading" ? "loading" : "directoryLoadFailed")}</span>}
            </div>
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-4">
            {mode === "search" ? (
              <SessionFileSearch currentPath={visibleCurrentPath} key={`${routeKey}:search`} routeKey={routeKey} />
            ) : (
              <SessionFileStorage
                destructive={destructive}
                key={`${routeKey}:storage`}
                platform={platform}
                refreshToken={destructiveRefreshToken}
                routeKey={routeKey}
              />
            )}
          </div>
        )}
      </section>
      <Modal.Backdrop
        isDismissable={!isUploading}
        isKeyboardDismissDisabled={isUploading}
        isOpen={visibleDroppedUpload !== undefined}
        onOpenChange={(open) => {
          if (!open && !isUploading) {
            setDroppedUpload(undefined);
            setDroppedUploadRemotePath("");
            setDroppedUploadIsIOC(false);
          }
        }}
      >
        <Modal.Container placement="center" size="sm">
          <Modal.Dialog>
            <Modal.CloseTrigger isDisabled={isUploading} />
            <Modal.Header className="pr-10">
              <Modal.Heading>{text("uploadFile")}</Modal.Heading>
            </Modal.Header>
            <form onSubmit={(event) => {
              event.preventDefault();
              if (!isUploading) void confirmDroppedUpload();
            }}>
              <Modal.Body className="gap-4">
                {visibleDroppedUpload ? (
                  <div className="flex min-w-0 items-center gap-3 rounded-xl border border-separator bg-default px-3 py-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-soft-foreground">
                      <FontAwesomeIcon aria-hidden icon={faFile} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground" title={visibleDroppedUpload.file.name}>
                        {visibleDroppedUpload.file.name}
                      </p>
                      <p className="text-xs tabular-nums text-muted">{formatBytes(visibleDroppedUpload.file.size)}</p>
                    </div>
                  </div>
                ) : null}
                <TextField
                  isDisabled={isUploading}
                  isRequired
                  value={droppedUploadRemotePath}
                  variant="secondary"
                  onChange={setDroppedUploadRemotePath}
                >
                  <Label>{text("remoteDestinationFolder")}</Label>
                  <Input autoFocus className="font-mono text-xs" spellCheck={false} />
                </TextField>
                <Checkbox
                  isDisabled={isUploading}
                  isSelected={droppedUploadIsIOC}
                  variant="secondary"
                  onChange={setDroppedUploadIsIOC}
                >
                  <Checkbox.Content className="gap-2 text-sm">
                    <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                    {text("markAsIoc")}
                  </Checkbox.Content>
                </Checkbox>
                <p className="text-xs text-muted">{text("noOverwrite")}</p>
              </Modal.Body>
              <Modal.Footer>
                <Button
                  isDisabled={isUploading}
                  variant="secondary"
                  onPress={() => {
                    setDroppedUpload(undefined);
                    setDroppedUploadRemotePath("");
                    setDroppedUploadIsIOC(false);
                  }}
                >
                  {text("cancel")}
                </Button>
                <Button
                  isDisabled={
                    !visibleDroppedUpload ||
                    !droppedUploadRemotePath.trim() ||
                    visibleDroppedUpload.file.size > SESSION_WORKBENCH_MAX_ARTIFACT_BYTES ||
                    !locationActionsAvailable
                  }
                  isPending={isUploading}
                  type="submit"
                >
                  {text("upload")}
                </Button>
              </Modal.Footer>
            </form>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
      <Modal.Backdrop
        isDismissable={!isCreatingFolder}
        isKeyboardDismissDisabled={isCreatingFolder}
        isOpen={isFolderDialogOpen}
        onOpenChange={(open) => { if (!isCreatingFolder) setIsFolderDialogOpen(open); }}
      >
        <Modal.Container size="sm">
          <Modal.Dialog>
            <Modal.CloseTrigger isDisabled={isCreatingFolder} />
            <Modal.Header className="pr-10">
              <Modal.Heading>{text("newFolder")}</Modal.Heading>
              <p className="mt-1 truncate font-mono text-xs text-muted" title={visibleCurrentPath}>{visibleCurrentPath}</p>
            </Modal.Header>
            <form onSubmit={(event) => {
              event.preventDefault();
              if (!isCreatingFolder) void createFolder();
            }}>
              <Modal.Body>
                <TextField isDisabled={isCreatingFolder} value={folderName} variant="secondary" onChange={setFolderName}>
                  <Label>{text("newFolderName")}</Label>
                  <Input autoFocus placeholder={text("folderName")} />
                </TextField>
              </Modal.Body>
              <Modal.Footer>
                <Button isDisabled={isCreatingFolder} variant="secondary" onPress={() => setIsFolderDialogOpen(false)}>{text("cancel")}</Button>
                <Button isDisabled={!locationActionsAvailable || !folderName.trim()} isPending={isCreatingFolder} type="submit">{text("createFolder")}</Button>
              </Modal.Footer>
            </form>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
      <SessionFileInspector
        destructive={destructive}
        isTextEditorDisabled={fileActionsDisabled}
        isTextEditorPending={busyFile !== undefined && inspector?.file.path === busyFile}
        platform={platform}
        routeKey={routeKey}
        selection={inspector?.routeKey === routeKey ? inspector : undefined}
        onClose={() => setInspector(undefined)}
        onDirectMutation={() => currentPath && void loadPath(currentPath)}
        onEditText={(file) => handleFileAction(file, "edit-text")}
      />
      <DestructiveActionDialog action={destructive} />
    </>
  );
}

type FileWorkbenchMode = "browser" | "search" | "storage";
type FileInspectorSection = "view" | "copy" | "move" | "permissions" | "times";
type FileViewMode = "cat" | "head" | "tail" | "hex";
type FileViewResult = SessionTextFileView | SessionHexFileView;
type FileContextAction = "download" | "add-to-loot" | "edit-text" | "upload-overwrite";
type FileRowAction = "open" | FileContextAction | "copy" | "move" | "permissions" | "times" | "delete";

interface FileInspectorSelection {
  file: SessionFileEntry;
  section: FileInspectorSection;
  routeKey: string;
}

interface PendingDroppedUpload {
  file: File;
  routeKey: string;
}

interface NativeFileDropItem {
  kind: "file";
  getFile: () => Promise<File>;
}

interface SessionFileTreeCacheState {
  routeKey: string;
  snapshots: ReadonlyMap<string, SessionFileTreeSnapshot>;
}

interface CapturedFileContext {
  file: SessionFileEntry;
  onAction: (file: SessionFileEntry, action: FileContextAction) => void;
}

function FileContextMenu({
  children,
  disabled,
  files,
  onAction,
}: {
  children: ReactNode;
  disabled: boolean;
  files: readonly SessionFileEntry[];
  onAction: CapturedFileContext["onAction"];
}): React.JSX.Element {
  const { text } = useWorkbenchText();
  const [context, setContext] = useState<CapturedFileContext>();
  const actions: ApplicationContextMenuAction[] = context ? [{
    id: "download",
    label: text("download"),
    icon: faDownload,
    isDisabled: disabled,
    onAction: () => context.onAction(context.file, "download"),
  }, {
    id: "add-to-loot",
    label: text("addToLoot"),
    icon: faBoxArchive,
    isDisabled: disabled,
    onAction: () => context.onAction(context.file, "add-to-loot"),
  }, {
    id: "edit-text",
    label: text("editText"),
    icon: faPen,
    isDisabled: disabled,
    separatorBefore: true,
    onAction: () => context.onAction(context.file, "edit-text"),
  }, {
    id: "upload-overwrite",
    label: text("uploadReplacement"),
    icon: faUpload,
    isDisabled: disabled,
    onAction: () => context.onAction(context.file, "upload-overwrite"),
  }] : [];
  const scope = useApplicationContextMenuScope({ actions });

  return (
    <div
      {...scope}
      className="contents"
      onContextMenuCapture={(event) => {
        const element = event.target instanceof Element ? event.target : undefined;
        const row = element?.closest<HTMLElement>('[role="row"][data-key]');
        const path = row?.dataset["key"];
        const file = row && event.currentTarget.contains(row) && path !== undefined
          ? files.find((candidate) => candidate.path === path)
          : undefined;
        // Keep the click-time callback so its route and navigation guards still
        // apply if this menu outlives the directory from which it was opened.
        setContext(file && !file.isDirectory ? { file, onAction } : undefined);
      }}
    >
      {children}
    </div>
  );
}

function FileMoreActions({
  file,
  canManagePermissions,
  isDisabled,
  isPending,
  onAction,
}: {
  file: SessionFileEntry;
  canManagePermissions: boolean;
  isDisabled: boolean;
  isPending: boolean;
  onAction: (action: FileRowAction) => void;
}): React.JSX.Element {
  const { text } = useWorkbenchText();
  return (
    <Dropdown>
      <Button
        aria-label={text("moreActionsFor", { name: file.name })}
        isDisabled={isDisabled}
        isIconOnly
        isPending={isPending}
        size="sm"
        variant="ghost"
      >
        <FontAwesomeIcon aria-hidden icon={faEllipsisVertical} />
      </Button>
      <Dropdown.Popover className="min-w-56" placement="bottom end">
        <Dropdown.Menu aria-label={text("actionsFor", { name: file.name })} onAction={(key) => onAction(String(key) as FileRowAction)}>
          {!file.isDirectory ? (
            <Dropdown.Item id="download" textValue={text("download")}>
              <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faDownload} />
              <Label>{text("download")}</Label>
            </Dropdown.Item>
          ) : null}
          {!file.isDirectory ? (
            <Dropdown.Item id="add-to-loot" textValue={text("addToLoot")}>
              <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faBoxArchive} />
              <Label>{text("addToLoot")}</Label>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item
            id="open"
            textValue={text(file.isDirectory ? "openFolder" : "inspectFile")}
            {...(file.isDirectory ? {} : { className: "mt-1 border-t border-separator pt-1" })}
          >
            <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={file.isDirectory ? faFolder : faEye} />
            <Label>{text(file.isDirectory ? "openFolder" : "inspectFile")}</Label>
          </Dropdown.Item>
          {!file.isDirectory ? (
            <Dropdown.Item id="edit-text" textValue={text("editText")}>
              <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faPen} />
              <Label>{text("editText")}…</Label>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item id="copy" textValue={text("copy")}>
            <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faCopy} />
            <Label>{text("copy")}…</Label>
          </Dropdown.Item>
          <Dropdown.Item id="move" textValue={text("move")}>
            <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faArrowRight} />
            <Label>{text("move")}…</Label>
          </Dropdown.Item>
          {!file.isDirectory ? (
            <Dropdown.Item id="upload-overwrite" textValue={text("uploadReplacement")}>
              <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faUpload} />
              <Label>{text("uploadReplacement")}…</Label>
            </Dropdown.Item>
          ) : null}
          {canManagePermissions ? (
            <Dropdown.Item id="permissions" textValue={text("permissionsOwner")}>
              <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faShieldHalved} />
              <Label>{text("permissionsOwner")}…</Label>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item id="times" textValue={text("timestamps")}>
            <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faClock} />
            <Label>{text("timestamps")}…</Label>
          </Dropdown.Item>
          <Dropdown.Item id="delete" textValue={text("delete")} variant="danger">
            <FontAwesomeIcon aria-hidden className="size-3.5" icon={faTrash} />
            <Label>{text("delete")}…</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

interface GrepRow extends SessionGrepMatch {
  id: string;
}

function SessionFileSearch({ currentPath, routeKey }: { currentPath: string; routeKey: string }): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const [path, setPath] = useState(currentPath || "/");
  const [pattern, setPattern] = useState("");
  const [recursive, setRecursive] = useState(false);
  const [linesBefore, setLinesBefore] = useState("0");
  const [linesAfter, setLinesAfter] = useState("0");
  const [state, setState] = useState<LoadState<SessionBoundedPage<GrepRow>> | { status: "idle" }>({ status: "idle" });
  const [requestedSearch, setRequestedSearch] = useState<FileSearchRequest>();
  const [committedSearch, setCommittedSearch] = useState<FileSearchRequest>();
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const requestSequence = useRef(0);
  const isCurrent = useLatestIdentity(routeKey);

  useEffect(() => {
    requestSequence.current += 1;
    setPath(currentPath || "/");
    setPattern("");
    setRecursive(false);
    setLinesBefore("0");
    setLinesAfter("0");
    setState({ status: "idle" });
    setRequestedSearch(undefined);
    setCommittedSearch(undefined);
    setIsLoadingMore(false);
  }, [currentPath, routeKey]);

  const search = useCallback(async (cursor?: string, retry?: FileSearchRequest) => {
    const request = cursor
      ? committedSearch
      : retry ?? {
          path: path.trim(),
          pattern: pattern.trim(),
          recursive,
          linesBefore: boundedContext(linesBefore),
          linesAfter: boundedContext(linesAfter),
        };
    if (!request?.path || !request.pattern) return;
    const expected = routeKey;
    const sequence = ++requestSequence.current;
    if (cursor) setIsLoadingMore(true);
    else {
      setRequestedSearch(request);
      setState({ status: "loading" });
    }
    try {
      const result = await runWorkbench({
        operationId: "session.filesystem.grep",
        ...request,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      if (!isCurrent(expected) || sequence !== requestSequence.current) return;
      const rows = result.items.map((match, index) => ({
        ...match,
        id: `${match.path}:${match.lineNumber}:${cursor ?? "0"}:${index}`,
      }));
      setCommittedSearch(request);
      setState((current) => {
        const items = cursor && current.status === "ready" ? [...current.value.items, ...rows] : rows;
        return {
          status: "ready",
          value: { ...result, items, page: cursor ? combinedPageSummary(result.page, items.length) : result.page },
        };
      });
    } catch (error) {
      if (!isCurrent(expected) || sequence !== requestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreMatchesFailed"), { description: errorMessage(error) });
      else setState({ status: "error", error: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && sequence === requestSequence.current) setIsLoadingMore(false);
    }
  }, [committedSearch, isCurrent, linesAfter, linesBefore, path, pattern, recursive, routeKey, text]);

  const columns = useMemo<DataGridColumn<GrepRow>[]>(() => [
    {
      id: "path",
      header: text("path"),
      isRowHeader: true,
      minWidth: 240,
      cell: (match) => (
        <div className="min-w-0 py-1">
          <p className="truncate font-mono text-xs text-foreground">{match.path}</p>
          <p className="mt-0.5 font-mono text-[11px] text-muted">{text("lineNumber", { number: match.lineNumber })}</p>
        </div>
      ),
    },
    {
      id: "match",
      header: text("matchContext"),
      minWidth: 420,
      cell: (match) => (
        <pre className="whitespace-pre-wrap break-all py-1 font-mono text-xs leading-relaxed text-foreground">
          {[...match.linesBefore, match.line, ...match.linesAfter].join("\n")}
        </pre>
      ),
    },
    {
      id: "kind",
      header: text("kind"),
      minWidth: 100,
      cell: (match) => <Chip color={match.binary ? "warning" : "default"} size="sm" variant="soft">{text(match.binary ? "binary" : "text")}</Chip>,
    },
  ], [language, text]);

  return (
    <section className="flex min-w-0 flex-col gap-4" aria-labelledby="file-search-heading">
      <div>
        <h3 className="text-sm font-semibold text-foreground" id="file-search-heading">{text("searchFileContents")}</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">{text("searchBounds")}</p>
      </div>
      <div className="grid gap-3 lg:grid-cols-[minmax(180px,1fr)_minmax(180px,1fr)_110px_110px_auto] lg:items-end">
        <TextField value={path} variant="secondary" onChange={setPath}>
          <Label>{text("searchPath")}</Label>
          <Input className="font-mono text-xs" />
        </TextField>
        <TextField value={pattern} variant="secondary" onChange={setPattern}>
          <Label>{text("pattern")}</Label>
          <Input placeholder={text("textOrRegex")} />
        </TextField>
        <TextField value={linesBefore} variant="secondary" onChange={setLinesBefore}>
          <Label>{text("before")}</Label>
          <Input max={100} min={0} type="number" />
        </TextField>
        <TextField value={linesAfter} variant="secondary" onChange={setLinesAfter}>
          <Label>{text("after")}</Label>
          <Input max={100} min={0} type="number" />
        </TextField>
        <Button isDisabled={!path.trim() || !pattern.trim()} isPending={state.status === "loading"} size="sm" onPress={() => void search()}>
          <FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /> {text("search")}
        </Button>
      </div>
      <Switch isSelected={recursive} onChange={setRecursive}>
        <Switch.Control><Switch.Thumb /></Switch.Control>
        <Switch.Content>
          <Label>{text("searchRecursively")}</Label>
          <Description>{text("searchRecursivelyDescription")}</Description>
        </Switch.Content>
      </Switch>
      {state.status === "idle" ? <PanelEmpty icon={faMagnifyingGlass} title={text("noSearchRun")} description={text("noSearchDescription")} /> : null}
      {state.status === "loading" ? <PanelLoading label={text("searchingPath", { path: requestedSearch?.path ?? path })} /> : null}
      {state.status === "error" ? <PanelError message={state.error} onRetry={() => requestedSearch && void search(undefined, requestedSearch)} /> : null}
      {state.status === "ready" ? (
        <div className="flex min-w-0 flex-col gap-3">
          {state.value.page.truncated ? (
            <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground" role="status">
              {text("resultsBounded")} {text(state.value.page.nextCursor ? "loadNextPage" : "truncatedResult")}
            </p>
          ) : null}
          <DataGrid
            aria-label={text("filesystemSearchResults")}
            columns={columns}
            contentClassName="min-w-[820px]"
            data={state.value.items}
            getRowId={(row) => row.id}
            variant="secondary"
            renderEmptyState={() => <GridEmpty label={text("noFilesMatched")} />}
          />
          {state.value.page.nextCursor ? (
            <div className="flex justify-center">
              <Button isPending={isLoadingMore} size="sm" variant="tertiary" onPress={() => void search(state.value.page.nextCursor)}>{text("loadMoreMatches")}</Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

interface FileSearchRequest {
  path: string;
  pattern: string;
  recursive: boolean;
  linesBefore: number;
  linesAfter: number;
}

function SessionFileStorage({
  routeKey,
  platform,
  refreshToken,
  destructive,
}: {
  routeKey: string;
  platform: string;
  refreshToken: number;
  destructive: DestructiveActionState;
}): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const isLinux = platform === "linux";
  const [mounts, setMounts] = useState<LoadState<SessionBoundedPage<SessionMount>>>({ status: "loading" });
  const [memoryFiles, setMemoryFiles] = useState<LoadState<SessionBoundedPage<SessionMemoryFile>>>({ status: "loading" });
  const [isLoadingMoreMounts, setIsLoadingMoreMounts] = useState(false);
  const [isLoadingMoreMemoryFiles, setIsLoadingMoreMemoryFiles] = useState(false);
  const [isAddingMemoryFile, setIsAddingMemoryFile] = useState(false);
  const mountRequestSequence = useRef(0);
  const memoryRequestSequence = useRef(0);
  const mutationRequestSequence = useRef(0);
  const isCurrent = useLatestIdentity(routeKey);

  const loadMounts = useCallback(async (cursor?: string) => {
    const expected = routeKey;
    const sequence = ++mountRequestSequence.current;
    if (cursor) setIsLoadingMoreMounts(true);
    else setMounts({ status: "loading" });
    try {
      const result = await runWorkbench({ operationId: "session.filesystem.mounts", limit: 100, ...(cursor ? { cursor } : {}) });
      if (!isCurrent(expected) || sequence !== mountRequestSequence.current) return;
      setMounts((current) => cursor && current.status === "ready"
        ? { status: "ready", value: mergePagedResult(result, uniqueMounts([...current.value.items, ...result.items])) }
        : { status: "ready", value: result });
    } catch (error) {
      if (!isCurrent(expected) || sequence !== mountRequestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreMountsFailed"), { description: errorMessage(error) });
      else setMounts({ status: "error", error: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && sequence === mountRequestSequence.current) setIsLoadingMoreMounts(false);
    }
  }, [isCurrent, routeKey, text]);

  const loadMemoryFiles = useCallback(async (cursor?: string) => {
    if (!isLinux) return;
    const expected = routeKey;
    const sequence = ++memoryRequestSequence.current;
    if (cursor) setIsLoadingMoreMemoryFiles(true);
    else setMemoryFiles({ status: "loading" });
    try {
      const result = await runWorkbench({ operationId: "session.filesystem.memfiles.list", limit: 100, ...(cursor ? { cursor } : {}) });
      if (!isCurrent(expected) || sequence !== memoryRequestSequence.current) return;
      setMemoryFiles((current) => cursor && current.status === "ready"
        ? { status: "ready", value: mergePagedResult(result, uniqueMemoryFiles([...current.value.items, ...result.items])) }
        : { status: "ready", value: result });
    } catch (error) {
      if (!isCurrent(expected) || sequence !== memoryRequestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreMemoryFilesFailed"), { description: errorMessage(error) });
      else setMemoryFiles({ status: "error", error: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && sequence === memoryRequestSequence.current) setIsLoadingMoreMemoryFiles(false);
    }
  }, [isCurrent, isLinux, routeKey, text]);

  useEffect(() => {
    mountRequestSequence.current += 1;
    memoryRequestSequence.current += 1;
    mutationRequestSequence.current += 1;
    setIsAddingMemoryFile(false);
    void loadMounts();
    if (isLinux) void loadMemoryFiles();
  }, [isLinux, loadMemoryFiles, loadMounts, refreshToken, routeKey]);

  const addMemoryFile = useCallback(async () => {
    if (!isLinux || isAddingMemoryFile) return;
    const expected = routeKey;
    const sequence = ++mutationRequestSequence.current;
    setIsAddingMemoryFile(true);
    try {
      const result = await runWorkbench({ operationId: "session.filesystem.memfiles.add" });
      if (!isCurrent(expected) || sequence !== mutationRequestSequence.current) return;
      toast.success(text("memoryFileAdded"), { description: result.message });
      await loadMemoryFiles();
    } catch (error) {
      if (isCurrent(expected) && sequence === mutationRequestSequence.current) {
        notifyWorkbenchFailure(text("memoryFileAddFailed"), text("memoryFileOutcomeUnknown"), error);
      }
    } finally {
      if (isCurrent(expected) && sequence === mutationRequestSequence.current) setIsAddingMemoryFile(false);
    }
  }, [isAddingMemoryFile, isCurrent, isLinux, loadMemoryFiles, routeKey, text]);

  const mountColumns = useMemo<DataGridColumn<SessionMount>[]>(() => [
    {
      id: "mount",
      header: text("mountPoint"),
      isRowHeader: true,
      minWidth: 220,
      cell: (mount) => (
        <div className="min-w-0 py-1">
          <p className="truncate font-mono text-xs text-foreground">{mount.mountPoint || text("notReported")}</p>
          <p className="mt-0.5 truncate text-[11px] text-muted">{mount.label || mount.volumeName || text("unnamedVolume")}</p>
        </div>
      ),
    },
    { id: "filesystem", header: text("filesystem"), accessorKey: "filesystem", minWidth: 130 },
    {
      id: "used",
      header: text("usedTotal"),
      minWidth: 180,
      cell: (mount) => <span className="font-mono text-xs text-muted">{formatByteString(mount.usedBytes)} / {formatByteString(mount.totalBytes)}</span>,
    },
    {
      id: "free",
      header: text("free"),
      minWidth: 120,
      cell: (mount) => <span className="font-mono text-xs text-muted">{formatByteString(mount.freeBytes)}</span>,
    },
    { id: "options", header: text("options"), accessorKey: "options", minWidth: 180 },
  ], [language, text]);

  const memoryColumns = useMemo<DataGridColumn<SessionMemoryFile>[]>(() => [
    {
      id: "name",
      header: text("name"),
      isRowHeader: true,
      minWidth: 240,
      cell: (file) => (
        <div className="min-w-0 py-1">
          <p className="truncate text-sm font-medium text-foreground">{file.name || text("unnamedMemoryFile")}</p>
          <p className="mt-0.5 font-mono text-[11px] text-muted">FD {file.fd}</p>
        </div>
      ),
    },
    {
      id: "size",
      header: text("size"),
      minWidth: 120,
      cell: (file) => <span className="font-mono text-xs text-muted">{formatByteString(file.sizeBytes)}</span>,
    },
    {
      id: "action",
      header: text("action"),
      align: "end",
      minWidth: 90,
      cell: (file) => (
        <IconButton
          danger
          isDisabled={destructive.isPreparing || destructive.isExecuting}
          label={text("removeMemoryFile", { name: file.name || file.fd })}
          icon={faTrash}
          onPress={() => void destructive.prepare({ actionId: "session.filesystem.memfiles.rm", fd: file.fd })}
        />
      ),
    },
  ], [destructive, language, text]);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="overflow-hidden rounded-xl border border-separator bg-default" aria-labelledby="mounts-heading">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground" id="mounts-heading">{text("mountedStorage")}</h3>
            <p className="mt-0.5 text-xs text-muted">{text("mountedStorageDescription")}</p>
          </div>
          <RefreshButton disabled={mounts.status === "loading"} label={text("refreshMounts")} pending={mounts.status === "loading"} onPress={() => void loadMounts()} />
        </div>
        <div className="border-t border-separator">
          {mounts.status === "loading" ? <PanelLoading label={text("loadingMountedStorage")} /> : null}
          {mounts.status === "error" ? <div className="p-4"><PanelError message={mounts.error} onRetry={() => void loadMounts()} /></div> : null}
          {mounts.status === "ready" ? (
            <>
              {mounts.value.page.truncated ? <BoundedNotice nextCursor={mounts.value.page.nextCursor} noun={text("mounts").toLowerCase()} /> : null}
              <DataGrid
                aria-label={text("sessionMounts")}
                columns={mountColumns}
                contentClassName="min-w-[860px]"
                data={mounts.value.items}
                getRowId={(mount) => mountKey(mount)}
                variant="secondary"
                renderEmptyState={() => <GridEmpty label={text("noMountedStorage")} />}
              />
              {mounts.value.page.nextCursor ? (
                <div className="flex justify-center px-4 py-3">
                  <Button isPending={isLoadingMoreMounts} size="sm" variant="tertiary" onPress={() => void loadMounts(mounts.value.page.nextCursor)}>{text("loadMoreMounts")}</Button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </section>

      {isLinux ? (
        <section className="overflow-hidden rounded-xl border border-separator bg-default" aria-labelledby="memory-files-heading">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground" id="memory-files-heading">{text("linuxMemoryFiles")}</h3>
              <p className="mt-0.5 text-xs text-muted">{text("memoryFilesDescription")}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button isPending={isAddingMemoryFile} size="sm" variant="secondary" onPress={() => void addMemoryFile()}>
                <FontAwesomeIcon aria-hidden icon={faMemory} /> {text("addFile")}
              </Button>
              <RefreshButton disabled={memoryFiles.status === "loading"} label={text("refreshMemoryFiles")} pending={memoryFiles.status === "loading"} onPress={() => void loadMemoryFiles()} />
            </div>
          </div>
          <div className="border-t border-separator">
            {memoryFiles.status === "loading" ? <PanelLoading label={text("loadingMemoryFiles")} /> : null}
            {memoryFiles.status === "error" ? <div className="p-4"><PanelError message={memoryFiles.error} onRetry={() => void loadMemoryFiles()} /></div> : null}
            {memoryFiles.status === "ready" ? (
              <>
                {memoryFiles.value.page.truncated ? <BoundedNotice nextCursor={memoryFiles.value.page.nextCursor} noun={text("linuxMemoryFiles").toLowerCase()} /> : null}
                <DataGrid
                  aria-label={text("linuxMemoryFiles")}
                  columns={memoryColumns}
                  contentClassName="min-w-[520px]"
                  data={memoryFiles.value.items}
                  getRowId={(file) => file.fd}
                  variant="secondary"
                  renderEmptyState={() => <GridEmpty label={text("noMemoryFiles")} />}
                />
                {memoryFiles.value.page.nextCursor ? (
                  <div className="flex justify-center px-4 py-3">
                    <Button isPending={isLoadingMoreMemoryFiles} size="sm" variant="tertiary" onPress={() => void loadMemoryFiles(memoryFiles.value.page.nextCursor)}>{text("loadMoreMemoryFiles")}</Button>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </section>
      ) : (
        <PanelEmpty icon={faMemory} title={text("memoryFilesUnavailable")} description={text("memoryFilesLinuxOnly")} />
      )}
    </div>
  );
}

function SessionFileInspector({
  routeKey,
  platform,
  selection,
  destructive,
  isTextEditorDisabled,
  isTextEditorPending,
  onClose,
  onDirectMutation,
  onEditText,
}: {
  routeKey: string;
  platform: string;
  selection: FileInspectorSelection | undefined;
  destructive: DestructiveActionState;
  isTextEditorDisabled: boolean;
  isTextEditorPending: boolean;
  onClose: () => void;
  onDirectMutation: () => void;
  onEditText: (file: SessionFileEntry) => void;
}): React.JSX.Element {
  const { text } = useWorkbenchText();
  const file = selection?.file;
  const canManagePermissions = sessionOperationSupportsPlatform("session.filesystem.chmod", platform);
  const [section, setSection] = useState<FileInspectorSection>(selection?.section ?? "view");
  const [viewMode, setViewMode] = useState<FileViewMode>("cat");
  const [viewState, setViewState] = useState<LoadState<FileViewResult> | { status: "idle" }>({ status: "idle" });
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState("");
  const [destination, setDestination] = useState("");
  const [fileMode, setFileMode] = useState("0600");
  const [uid, setUid] = useState("");
  const [gid, setGid] = useState("");
  const [recursive, setRecursive] = useState(false);
  const [accessTime, setAccessTime] = useState("");
  const [modificationTime, setModificationTime] = useState("");
  const [busyAction, setBusyAction] = useState<"save" | "chmod" | "chown" | "chtimes">();
  const viewRequestSequence = useRef(0);
  const actionRequestSequence = useRef(0);
  const isCurrent = useLatestIdentity(routeKey);
  const selectionIdentity = file ? `${routeKey}:${file.path}:${selection?.section ?? "view"}` : `${routeKey}:closed`;
  const activeIntent = `${selectionIdentity}:${section}:${viewMode}`;
  const activeIntentRef = useRef(activeIntent);
  activeIntentRef.current = activeIntent;

  const loadView = useCallback(async () => {
    if (!file || file.isDirectory || section !== "view") return;
    const expected = routeKey;
    const expectedIntent = `${selectionIdentity}:view:${viewMode}`;
    const sequence = ++viewRequestSequence.current;
    setViewState({ status: "loading" });
    setIsEditing(false);
    setEditDraft("");
    try {
      let result: FileViewResult;
      switch (viewMode) {
        case "cat":
          result = await runWorkbench({ operationId: "session.filesystem.cat", path: file.path, maxBytes: SESSION_EDITOR_MAX_BYTES });
          break;
        case "head":
          result = await runWorkbench({ operationId: "session.filesystem.head", path: file.path, maxBytes: SESSION_EDITOR_MAX_BYTES });
          break;
        case "tail":
          result = await runWorkbench({ operationId: "session.filesystem.tail", path: file.path, maxBytes: SESSION_EDITOR_MAX_BYTES });
          break;
        case "hex":
          result = await runWorkbench({ operationId: "session.filesystem.read-hex", path: file.path, maxBytes: SESSION_EDITOR_MAX_BYTES });
      }
      if (
        !isCurrent(expected) ||
        sequence !== viewRequestSequence.current ||
        expectedIntent !== activeIntentRef.current
      ) return;
      setViewState({ status: "ready", value: result });
      setEditDraft(fileViewContent(result));
    } catch (error) {
      if (
        isCurrent(expected) &&
        sequence === viewRequestSequence.current &&
        expectedIntent === activeIntentRef.current
      ) setViewState({ status: "error", error: errorMessage(error) });
    }
  }, [file, isCurrent, routeKey, section, selectionIdentity, viewMode]);

  useEffect(() => {
    viewRequestSequence.current += 1;
    actionRequestSequence.current += 1;
    setSection(selection?.section ?? (selection?.file.isDirectory ? "copy" : "view"));
    setViewMode("cat");
    setViewState({ status: "idle" });
    setIsEditing(false);
    setEditDraft("");
    setDestination("");
    setFileMode("0600");
    setUid(selection?.file.uid ?? "");
    setGid(selection?.file.gid ?? "");
    setRecursive(false);
    const defaultTime = selection?.file.modifiedAt ?? "";
    setAccessTime(defaultTime);
    setModificationTime(defaultTime);
    setBusyAction(undefined);
  }, [selectionIdentity]);

  useEffect(() => {
    if (file && !file.isDirectory && section === "view") void loadView();
  }, [file, loadView, section, viewMode]);

  const stageAndReview = useCallback(async () => {
    if (!file || viewState.status !== "ready" || !fileViewIsEditable(viewState.value)) return;
    const expected = routeKey;
    const expectedIntent = activeIntentRef.current;
    const expectedSha256 = viewState.value.sha256;
    if (!expectedSha256) return;
    const sequence = ++actionRequestSequence.current;
    setBusyAction("save");
    try {
      if (isHexFileView(viewState.value)) {
        const staged = await runWorkbench({ operationId: "session.filesystem.stage-hex", hex: editDraft });
        if (!isCurrent(expected) || sequence !== actionRequestSequence.current || expectedIntent !== activeIntentRef.current) return;
        await destructive.prepare({
          actionId: "session.filesystem.patch-hex",
          patchHandle: staged.artifact.handle,
          remotePath: file.path,
          expectedSha256,
        });
      } else {
        const staged = await runWorkbench({ operationId: "session.filesystem.stage-text", content: editDraft, encoding: "utf-8" });
        if (!isCurrent(expected) || sequence !== actionRequestSequence.current || expectedIntent !== activeIntentRef.current) return;
        await destructive.prepare({
          actionId: "session.filesystem.edit-text-overwrite",
          contentHandle: staged.artifact.handle,
          remotePath: file.path,
          encoding: "utf-8",
          expectedSha256,
        });
      }
    } catch (error) {
      if (isCurrent(expected) && sequence === actionRequestSequence.current && expectedIntent === activeIntentRef.current) {
        toast.danger(text("stageFileFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (isCurrent(expected) && sequence === actionRequestSequence.current && expectedIntent === activeIntentRef.current) setBusyAction(undefined);
    }
  }, [destructive, editDraft, file, isCurrent, routeKey, viewState]);

  const applyMode = useCallback(async () => {
    if (!file || !canManagePermissions || !fileMode.trim()) return;
    if (recursive) {
      await destructive.prepare({ actionId: "session.filesystem.chmod-recursive", path: file.path, fileMode: fileMode.trim(), recursive: true });
      return;
    }
    const expected = routeKey;
    const sequence = ++actionRequestSequence.current;
    setBusyAction("chmod");
    try {
      const result = await runWorkbench({ operationId: "session.filesystem.chmod", path: file.path, fileMode: fileMode.trim(), recursive: false });
      if (!isCurrent(expected) || sequence !== actionRequestSequence.current) return;
      toast.success(text("permissionsUpdated"), { description: result.message });
      onDirectMutation();
    } catch (error) {
      if (isCurrent(expected) && sequence === actionRequestSequence.current) notifyWorkbenchFailure(text("permissionsUpdateFailed"), text("permissionOutcomeUnknown"), error);
    } finally {
      if (isCurrent(expected) && sequence === actionRequestSequence.current) setBusyAction(undefined);
    }
  }, [canManagePermissions, destructive, file, fileMode, isCurrent, onDirectMutation, recursive, routeKey]);

  const applyOwner = useCallback(async () => {
    if (!file || !canManagePermissions || !uid.trim() || !gid.trim()) return;
    if (recursive) {
      await destructive.prepare({ actionId: "session.filesystem.chown-recursive", path: file.path, uid: uid.trim(), gid: gid.trim(), recursive: true });
      return;
    }
    const expected = routeKey;
    const sequence = ++actionRequestSequence.current;
    setBusyAction("chown");
    try {
      const result = await runWorkbench({ operationId: "session.filesystem.chown", path: file.path, uid: uid.trim(), gid: gid.trim(), recursive: false });
      if (!isCurrent(expected) || sequence !== actionRequestSequence.current) return;
      toast.success(text("ownerUpdated"), { description: result.message });
      onDirectMutation();
    } catch (error) {
      if (isCurrent(expected) && sequence === actionRequestSequence.current) notifyWorkbenchFailure(text("ownerUpdateFailed"), text("ownerOutcomeUnknown"), error);
    } finally {
      if (isCurrent(expected) && sequence === actionRequestSequence.current) setBusyAction(undefined);
    }
  }, [canManagePermissions, destructive, file, gid, isCurrent, onDirectMutation, recursive, routeKey, uid]);

  const applyTimes = useCallback(async () => {
    if (!file || !accessTime.trim() || !modificationTime.trim()) return;
    const expected = routeKey;
    const sequence = ++actionRequestSequence.current;
    setBusyAction("chtimes");
    try {
      const result = await runWorkbench({
        operationId: "session.filesystem.chtimes",
        path: file.path,
        accessTime: accessTime.trim(),
        modificationTime: modificationTime.trim(),
      });
      if (!isCurrent(expected) || sequence !== actionRequestSequence.current) return;
      toast.success(text("timestampsUpdated"), { description: result.message });
      onDirectMutation();
    } catch (error) {
      if (isCurrent(expected) && sequence === actionRequestSequence.current) notifyWorkbenchFailure(text("timestampsUpdateFailed"), text("timestampOutcomeUnknown"), error);
    } finally {
      if (isCurrent(expected) && sequence === actionRequestSequence.current) setBusyAction(undefined);
    }
  }, [accessTime, file, isCurrent, modificationTime, onDirectMutation, routeKey]);

  const viewEditable = viewState.status === "ready" && fileViewIsEditable(viewState.value);
  const viewingHex = viewState.status === "ready" && isHexFileView(viewState.value);
  const editValid = viewState.status === "ready" && editorDraftIsValid(viewState.value, editDraft);
  const actionLocked = busyAction !== undefined || destructive.isPreparing || destructive.isExecuting;

  return (
    <Sheet
      isDismissable={!actionLocked}
      isOpen={selection !== undefined}
      placement="right"
      onOpenChange={(open) => {
        if (!open && !actionLocked) onClose();
      }}
    >
      <Sheet.Backdrop variant="blur">
        <Sheet.Content className="h-full w-full max-w-2xl">
          <Sheet.Dialog className="h-full">
            <Sheet.CloseTrigger />
            <Sheet.Header>
              <Sheet.Heading>{file?.name || text("fileInspector")}</Sheet.Heading>
              {file ? <p className="truncate font-mono text-xs text-muted">{file.path}</p> : null}
            </Sheet.Header>
            <Sheet.Body className="min-h-0 overflow-auto">
              {file ? (
                <div className="flex min-w-0 flex-col gap-5 py-1">
                  <Segment aria-label={text("fileInspectorSection")} selectedKey={section} size="sm" onSelectionChange={(key) => setSection(String(key) as FileInspectorSection)}>
                    {!file.isDirectory ? <Segment.Item id="view">{text("view")}</Segment.Item> : null}
                    <Segment.Item id="copy">{text("copy")}</Segment.Item>
                    <Segment.Item id="move">{text("move")}</Segment.Item>
                    {canManagePermissions ? <Segment.Item id="permissions">{text("permissions")}</Segment.Item> : null}
                    <Segment.Item id="times">{text("timestamps")}</Segment.Item>
                  </Segment>

                  {section === "view" && !file.isDirectory ? (
                    <div className="flex min-w-0 flex-col gap-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <Segment aria-label={text("fileView")} selectedKey={viewMode} size="sm" onSelectionChange={(key) => setViewMode(String(key) as FileViewMode)}>
                          <Segment.Item id="cat">Cat</Segment.Item>
                          <Segment.Item id="head">Head</Segment.Item>
                          <Segment.Item id="tail">Tail</Segment.Item>
                          <Segment.Item id="hex">Hex</Segment.Item>
                        </Segment>
                        <div className="flex items-center gap-2">
                          {viewEditable ? (
                            <Button
                              isDisabled={!viewingHex && isTextEditorDisabled}
                              isPending={!viewingHex && isTextEditorPending}
                              size="sm"
                              variant="secondary"
                              onPress={() => {
                                if (viewingHex) setIsEditing((current) => !current);
                                else onEditText(file);
                              }}
                            >
                              <FontAwesomeIcon aria-hidden icon={faPen} /> {text(viewingHex
                                ? isEditing ? "cancelHexEdit" : "editHex"
                                : "edit")}
                            </Button>
                          ) : null}
                          {viewingHex && isEditing ? (
                            <Button isDisabled={!editValid || actionLocked} isPending={busyAction === "save"} size="sm" onPress={() => void stageAndReview()}>
                              {text("reviewSave")}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      {viewState.status === "loading" || viewState.status === "idle" ? <PanelLoading label={text("loadingFileView", { mode: viewMode })} /> : null}
                      {viewState.status === "error" ? <PanelError message={viewState.error} onRetry={() => void loadView()} /> : null}
                      {viewState.status === "ready" ? (
                        <div className="flex min-w-0 flex-col gap-3">
                          <FileViewSummary value={viewState.value} />
                          {viewingHex && isEditing ? (
                            <div className="flex flex-col gap-2">
                              <Label htmlFor="session-file-editor">{text(isHexFileView(viewState.value) ? "hexBytes" : "utf8Text")}</Label>
                              <TextArea
                                aria-label={text(isHexFileView(viewState.value) ? "hexBytes" : "utf8Text")}
                                className="min-h-80 w-full font-mono text-xs"
                                id="session-file-editor"
                                spellCheck={false}
                                value={editDraft}
                                variant="secondary"
                                onChange={(event) => setEditDraft(event.target.value)}
                              />
                              {!editValid ? <p className="text-xs text-danger">{text("editContentLimit")}</p> : null}
                            </div>
                          ) : (
                            <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-all rounded-xl border border-separator bg-default p-4 font-mono text-xs leading-relaxed text-foreground">
                              {fileViewContent(viewState.value) || text("emptyFile")}
                            </pre>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {section === "copy" || section === "move" ? (
                    <div className="flex flex-col gap-4">
                      <div>
                        <h3 className="text-sm font-semibold text-foreground">{text(section === "copy" ? "copyRemoteItem" : "moveRemoteItem")}</h3>
                        <p className="mt-1 text-xs text-muted">{text("reviewSourceDestination")}</p>
                      </div>
                      <TextField value={destination} variant="secondary" onChange={setDestination}>
                        <Label>{text("destinationPath")}</Label>
                        <Input className="font-mono text-xs" placeholder={file.path} />
                      </TextField>
                      <Button
                        className="self-start"
                        isDisabled={!destination.trim() || actionLocked}
                        isPending={destructive.isPreparing}
                        size="sm"
                        onPress={() => void destructive.prepare(section === "copy"
                          ? { actionId: "session.filesystem.cp", source: file.path, destination: destination.trim() }
                          : { actionId: "session.filesystem.mv", source: file.path, destination: destination.trim() })}
                      >
                        {text(section === "copy" ? "reviewCopy" : "reviewMove")}
                      </Button>
                    </div>
                  ) : null}

                  {section === "permissions" ? (
                    canManagePermissions ? (
                      <div className="flex flex-col gap-5">
                        <div>
                          <h3 className="text-sm font-semibold text-foreground">{text("permissionsOwner")}</h3>
                          <p className="mt-1 text-xs text-muted">{text("nonrecursiveNotice")}</p>
                        </div>
                        <Switch isSelected={recursive} onChange={setRecursive}>
                          <Switch.Control><Switch.Thumb /></Switch.Control>
                          <Switch.Content>
                            <Label>{text("applyRecursively")}</Label>
                            <Description>{text("includeDescendants")}</Description>
                          </Switch.Content>
                        </Switch>
                        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                          <TextField value={fileMode} variant="secondary" onChange={setFileMode}>
                            <Label>{text("fileMode")}</Label>
                            <Input className="font-mono text-xs" placeholder="0600" />
                          </TextField>
                          <Button isDisabled={!fileMode.trim() || actionLocked} isPending={busyAction === "chmod" || destructive.isPreparing} size="sm" onPress={() => void applyMode()}>
                            {text(recursive ? "reviewModeChange" : "applyMode")}
                          </Button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                          <TextField value={uid} variant="secondary" onChange={setUid}>
                            <Label>UID</Label>
                            <Input className="font-mono text-xs" />
                          </TextField>
                          <TextField value={gid} variant="secondary" onChange={setGid}>
                            <Label>GID</Label>
                            <Input className="font-mono text-xs" />
                          </TextField>
                          <Button isDisabled={!uid.trim() || !gid.trim() || actionLocked} isPending={busyAction === "chown" || destructive.isPreparing} size="sm" onPress={() => void applyOwner()}>
                            {text(recursive ? "reviewOwnerChange" : "applyOwner")}
                          </Button>
                        </div>
                      </div>
                    ) : <PanelUnavailable title={text("permissionsUnavailable")} description={text("permissionsLinuxOnly")} />
                  ) : null}

                  {section === "times" ? (
                    <div className="flex flex-col gap-4">
                      <div>
                        <h3 className="text-sm font-semibold text-foreground">{text("remoteTimestamps")}</h3>
                        <p className="mt-1 text-xs text-muted">{text("chooseLocalTimes")}</p>
                      </div>
                      <DateTimePickerField label={text("accessTime")} value={accessTime} onChange={setAccessTime} />
                      <DateTimePickerField label={text("modificationTime")} value={modificationTime} onChange={setModificationTime} />
                      <Button className="self-start" isDisabled={!accessTime.trim() || !modificationTime.trim() || actionLocked} isPending={busyAction === "chtimes"} size="sm" onPress={() => void applyTimes()}>
                        {text("applyTimestamps")}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </Sheet.Body>
            <Sheet.Footer>
              <Button isDisabled={actionLocked} size="sm" variant="secondary" onPress={onClose}>{text("close")}</Button>
            </Sheet.Footer>
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Sheet>
  );
}

function FileViewSummary({ value }: { value: FileViewResult }): React.JSX.Element {
  const { text } = useWorkbenchText();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-default px-3 py-2" aria-live="polite">
      <Chip color={value.truncated ? "warning" : "success"} size="sm" variant="soft">
        {text(value.truncated ? "truncatedAt64" : "completeFile")}
      </Chip>
      <span className="text-xs tabular-nums text-muted">{text("bytesRead", { size: formatBytes(value.bytesRead) })}</span>
      <span className="min-w-0 truncate font-mono text-[11px] text-muted">
        {value.sha256 ? `SHA-256 ${value.sha256}` : text("digestUnavailable")}
      </span>
    </div>
  );
}

export function SessionProcessesPanel({ route, session, processNavigation, onPopOutPanel }: SessionWorkspacePanelContext): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const routeKey = workspaceRouteKey(route);
  const platform = normalizedPlatform(session.os);
  const isWindows = platform === "windows";
  const canDumpProcesses = sessionOperationSupportsPlatform("session.process.dump", platform);
  const [section, setSection] = useState<"processes" | "services">("processes");
  const [processView, setProcessView] = useState<"list" | "tree">("list");
  const navigationQuery = processNavigation ? `pid:${processNavigation.pid}` : "";
  const [appliedNavigationRequestId, setAppliedNavigationRequestId] = useState(processNavigation?.requestId);
  const [query, setQuery] = useState(navigationQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(navigationQuery);
  const [processes, setProcesses] = useState<LoadState<SessionBoundedPage<SessionProcess>>>({ status: "loading" });
  const [services, setServices] = useState<LoadState<SessionBoundedPage<SessionService>>>({ status: "loading" });
  const [isLoadingMoreProcesses, setIsLoadingMoreProcesses] = useState(false);
  const [isLoadingMoreServices, setIsLoadingMoreServices] = useState(false);
  const [selectedProcess, setSelectedProcess] = useState<SessionProcess>();
  const [selectedService, setSelectedService] = useState<SessionService>();
  const [busyProcess, setBusyProcess] = useState<number>();
  const [readingServiceName, setReadingServiceName] = useState<string>();
  const [startingServiceName, setStartingServiceName] = useState<string>();
  const [isPoppingOut, setIsPoppingOut] = useState(false);
  const processRequestSequence = useRef(0);
  const serviceRequestSequence = useRef(0);
  const serviceDetailRequestSequence = useRef(0);
  const isCurrent = useLatestIdentity(routeKey);
  const popOut = useCallback(async () => {
    if (!onPopOutPanel) return;
    const expected = routeKey;
    setIsPoppingOut(true);
    try {
      await onPopOutPanel("processes");
    } catch (error) {
      if (isCurrent(expected)) toast.danger(text("popOutProcessesFailed"), { description: errorMessage(error) });
    } finally {
      if (isCurrent(expected)) setIsPoppingOut(false);
    }
  }, [isCurrent, onPopOutPanel, routeKey, text]);

  const loadProcesses = useCallback(async (cursor?: string, requestedQuery = debouncedQuery) => {
    const expected = routeKey;
    const sequence = ++processRequestSequence.current;
    setSelectedProcess(undefined);
    if (cursor) setIsLoadingMoreProcesses(true);
    else setProcesses({ status: "loading" });
    try {
      const result = await runWorkbench({
        operationId: "session.process.list",
        fullInfo: true,
        limit: 100,
        ...(requestedQuery ? { query: requestedQuery } : {}),
        ...(cursor ? { cursor } : {}),
      });
      if (!isCurrent(expected) || sequence !== processRequestSequence.current) return;
      setProcesses((current) => cursor && current.status === "ready"
        ? { status: "ready", value: mergePagedResult(result, uniqueProcesses([...current.value.items, ...result.items])) }
        : { status: "ready", value: result });
      const parsedQuery = parseSessionProcessQuery(requestedQuery);
      if (parsedQuery.valid && parsedQuery.pid !== undefined) {
        setSelectedProcess(result.items.find((process) => process.pid === parsedQuery.pid));
      }
    } catch (error) {
      if (!isCurrent(expected) || sequence !== processRequestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreProcessesFailed"), { description: errorMessage(error) });
      else setProcesses({ status: "error", error: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && sequence === processRequestSequence.current) setIsLoadingMoreProcesses(false);
    }
  }, [debouncedQuery, isCurrent, routeKey, text]);

  const loadServices = useCallback(async (cursor?: string, requestedQuery = debouncedQuery) => {
    if (!isWindows) return;
    const expected = routeKey;
    const sequence = ++serviceRequestSequence.current;
    serviceDetailRequestSequence.current += 1;
    setSelectedService(undefined);
    setReadingServiceName(undefined);
    if (cursor) setIsLoadingMoreServices(true);
    else setServices({ status: "loading" });
    try {
      const result = await runWorkbench({
        operationId: "session.service.list",
        limit: 100,
        ...(requestedQuery ? { query: requestedQuery } : {}),
        ...(cursor ? { cursor } : {}),
      });
      if (!isCurrent(expected) || sequence !== serviceRequestSequence.current) return;
      setServices((current) => cursor && current.status === "ready"
        ? { status: "ready", value: mergePagedResult(result, uniqueServices([...current.value.items, ...result.items])) }
        : { status: "ready", value: result });
    } catch (error) {
      if (!isCurrent(expected) || sequence !== serviceRequestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreServicesFailed"), { description: errorMessage(error) });
      else setServices({ status: "error", error: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && sequence === serviceRequestSequence.current) setIsLoadingMoreServices(false);
    }
  }, [debouncedQuery, isCurrent, isWindows, routeKey, text]);

  useEffect(() => {
    processRequestSequence.current += 1;
    serviceRequestSequence.current += 1;
    serviceDetailRequestSequence.current += 1;
    setSection("processes");
    setProcessView("list");
    setQuery(navigationQuery);
    setDebouncedQuery(navigationQuery);
    setAppliedNavigationRequestId(processNavigation?.requestId);
    setProcesses({ status: "loading" });
    setServices({ status: "loading" });
    setIsLoadingMoreProcesses(false);
    setIsLoadingMoreServices(false);
    setSelectedProcess(undefined);
    setSelectedService(undefined);
    setReadingServiceName(undefined);
    setStartingServiceName(undefined);
  }, [navigationQuery, processNavigation?.requestId, routeKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query, routeKey]);

  useEffect(() => {
    setSelectedProcess(undefined);
    setSelectedService(undefined);
    serviceDetailRequestSequence.current += 1;
    if (section === "services") {
      if (isWindows) void loadServices(undefined, debouncedQuery);
    } else {
      void loadProcesses(undefined, debouncedQuery);
    }
  }, [appliedNavigationRequestId, debouncedQuery, isWindows, loadProcesses, loadServices, routeKey, section]);

  const destructive = useDestructiveAction(routeKey, () => {
    if (section === "services") void loadServices(undefined, debouncedQuery);
    else void loadProcesses(undefined, debouncedQuery);
  });

  const dumpProcess = useCallback(async (process: SessionProcess) => {
    const expected = routeKey;
    setBusyProcess(process.pid);
    try {
      const result = await runWorkbench({
        operationId: "session.process.dump",
        pid: process.pid,
        dumpTimeoutSeconds: 120,
      });
      if (!isCurrent(expected)) return;
      if (result.status === "saved") toast.success(text("processDumpSaved"), { description: result.suggestedBasename });
      else toast.info(text("processDumpCanceled"));
    } catch (error) {
      if (isCurrent(expected)) toast.danger(text("processDumpFailed"), { description: errorMessage(error) });
    } finally {
      if (isCurrent(expected)) setBusyProcess(undefined);
    }
  }, [isCurrent, routeKey, text]);

  const openService = useCallback(async (service: SessionService) => {
    const expected = routeKey;
    const requestSequence = ++serviceDetailRequestSequence.current;
    setReadingServiceName(service.name);
    try {
      const detail = await runWorkbench({ operationId: "session.service.detail", name: service.name });
      if (isCurrent(expected) && requestSequence === serviceDetailRequestSequence.current) setSelectedService(detail);
    } catch (error) {
      if (isCurrent(expected) && requestSequence === serviceDetailRequestSequence.current) {
        toast.danger(text("serviceLoadFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (isCurrent(expected) && requestSequence === serviceDetailRequestSequence.current) setReadingServiceName(undefined);
    }
  }, [isCurrent, routeKey, text]);

  const startService = useCallback(async (service: SessionService) => {
    const expected = routeKey;
    if (!serviceCanStart(service.status)) return;
    setStartingServiceName(service.name);
    try {
      const result = await runWorkbench({ operationId: "session.service.start", name: service.name });
      if (!isCurrent(expected)) return;
      toast.success(text("serviceStartRequested"), { description: result.displayName || result.name });
      await loadServices(undefined, debouncedQuery);
    } catch (error) {
      if (isCurrent(expected)) notifyWorkbenchFailure(text("serviceStartFailed"), text("serviceOutcomeUnknown"), error);
    } finally {
      if (isCurrent(expected)) setStartingServiceName(undefined);
    }
  }, [debouncedQuery, isCurrent, loadServices, routeKey, text]);

  const processRows = useMemo(
    () => processes.status === "ready"
      ? processView === "tree" ? orderProcessesAsTree(processes.value.items) : processes.value.items
      : [],
    [processView, processes],
  );
  const processDepth = useMemo(() => processView === "tree" ? processTreeDepths(processRows) : new Map<number, number>(), [processRows, processView]);

  const processColumns = useMemo<DataGridColumn<SessionProcess>[]>(() => [
    {
      id: "process",
      header: text("process"),
      isRowHeader: true,
      minWidth: 240,
      cell: (process) => (
        <div className="min-w-0 py-1" style={{ paddingInlineStart: `${(processDepth.get(process.pid) ?? 0) * 16}px` }}>
          <p className="truncate text-sm font-medium text-foreground">{process.executable || text("unnamedProcess")}</p>
          <p className="truncate font-mono text-[11px] text-muted">PID {process.pid}</p>
        </div>
      ),
    },
    { id: "owner", header: text("owner"), accessorKey: "owner", allowsSorting: true, minWidth: 160 },
    {
      id: "parent",
      header: text("parentPid"),
      accessorKey: "parentPid",
      allowsSorting: true,
      minWidth: 110,
      cell: (process) => <span className="font-mono text-xs text-muted">{process.parentPid}</span>,
    },
    { id: "arch", header: text("architecture"), accessorKey: "architecture", minWidth: 130 },
    {
      id: "actions",
      header: text("actions"),
      align: "end",
      minWidth: canDumpProcesses ? 140 : 90,
      cell: (process) => (
        <div className="flex justify-end gap-1">
          {canDumpProcesses ? (
            <IconButton isPending={busyProcess === process.pid} label={text("dumpProcess", { pid: process.pid })} icon={faDownload} onPress={() => void dumpProcess(process)} />
          ) : null}
          <IconButton
            danger
            isDisabled={destructive.isPreparing || destructive.isExecuting}
            label={text("terminateProcess", { pid: process.pid })}
            icon={faStop}
            onPress={() => void destructive.prepare({ actionId: "session.process.terminate", pid: process.pid, force: false })}
          />
        </div>
      ),
    },
  ], [busyProcess, canDumpProcesses, destructive, dumpProcess, language, processDepth, text]);

  const serviceColumns = useMemo<DataGridColumn<SessionService>[]>(() => [
    {
      id: "service",
      header: text("service"),
      isRowHeader: true,
      minWidth: 260,
      cell: (service) => (
        <div className="min-w-0 py-1">
          <p className="truncate text-sm font-medium text-foreground">{service.displayName || service.name}</p>
          <p className="truncate font-mono text-[11px] text-muted">{service.name}</p>
        </div>
      ),
    },
    {
      id: "status",
      header: text("status"),
      accessorKey: "status",
      allowsSorting: true,
      minWidth: 120,
      cell: (service) => <ServiceStatus status={service.status} />,
    },
    { id: "account", header: text("account"), accessorKey: "account", minWidth: 180 },
    {
      id: "actions",
      header: text("actions"),
      align: "end",
      minWidth: 180,
      cell: (service) => (
        <div className="flex justify-end gap-1">
          <IconButton
            isPending={readingServiceName === service.name}
            label={text("viewServiceDetails", { name: service.displayName || service.name })}
            icon={faEye}
            onPress={() => void openService(service)}
          />
          {serviceCanStart(service.status) ? (
            <IconButton
              isPending={startingServiceName === service.name}
              label={text("startService", { name: service.displayName || service.name })}
              icon={faPlay}
              onPress={() => void startService(service)}
            />
          ) : null}
          {serviceCanStop(service.status) ? (
            <IconButton
              danger
              isDisabled={destructive.isPreparing || destructive.isExecuting}
              label={text("stopService", { name: service.displayName || service.name })}
              icon={faStop}
              onPress={() => void destructive.prepare({ actionId: "session.service.stop", name: service.name })}
            />
          ) : null}
        </div>
      ),
    },
  ], [destructive, language, openService, readingServiceName, startService, startingServiceName, text]);

  const activeState = section === "services" ? services : processes;

  return (
    <>
      <PanelShell
        fill
        icon={faMicrochip}
        title={text("processes")}
        description={text("processesDescription")}
        action={<div className="flex items-center gap-2">
          <RefreshButton label={text(section === "services" ? "refreshServices" : "refreshProcesses")} pending={activeState.status === "loading"} onPress={() => void (section === "services" ? loadServices(undefined, debouncedQuery) : loadProcesses(undefined, debouncedQuery))} />
          {onPopOutPanel ? (
            <Tooltip delay={250}>
              <Button
                aria-label={text("popOutProcesses")}
                isIconOnly
                isPending={isPoppingOut}
                size="sm"
                variant="ghost"
                onPress={() => void popOut()}
              >
                <FontAwesomeIcon aria-hidden icon={faArrowUpRightFromSquare} />
              </Button>
              <Tooltip.Content>{text("popOutProcesses")}</Tooltip.Content>
            </Tooltip>
          ) : null}
        </div>}
      >
        <div className="flex h-full min-h-0 min-w-0 flex-col gap-2">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              {isWindows ? (
                <Segment aria-label={text("processInventory")} className="shrink-0" selectedKey={section} size="sm" onSelectionChange={(key) => {
                  serviceDetailRequestSequence.current += 1;
                  setReadingServiceName(undefined);
                  setSelectedProcess(undefined);
                  setSelectedService(undefined);
                  setSection(String(key) as "processes" | "services");
                }}>
                  <Segment.Item id="processes">{text("processes")}</Segment.Item>
                  <Segment.Item id="services">{text("services")}</Segment.Item>
                </Segment>
              ) : null}
              {section === "processes" ? (
                <Segment aria-label={text("processView")} className="shrink-0" selectedKey={processView} size="sm" onSelectionChange={(key) => {
                  setSelectedProcess(undefined);
                  setProcessView(String(key) as "list" | "tree");
                }}>
                  <Segment.Item id="list">{text("list")}</Segment.Item>
                  <Segment.Item id="tree">{text("tree")}</Segment.Item>
                </Segment>
              ) : null}
            </div>
            <SearchField aria-label={text(section === "services" ? "filterServices" : "filterProcesses")} className="w-full min-w-0 flex-[1_1_18rem] sm:max-w-sm" value={query} variant="secondary" onChange={(value) => {
              serviceDetailRequestSequence.current += 1;
              setReadingServiceName(undefined);
              setSelectedProcess(undefined);
              setSelectedService(undefined);
              setQuery(value);
            }}>
              <SearchField.Group>
                <SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon>
                <SearchField.Input placeholder={text(section === "services" ? "filterServicePlaceholder" : "filterProcessPlaceholder")} />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
          </div>
          {activeState.status === "ready" ? (
            <div className="flex min-w-0 shrink-0 justify-end break-words text-right [&>p]:min-w-0">
              <InventoryCount loaded={activeState.value.items.length} noun={text(section === "services" ? "services" : "processes").toLowerCase()} page={activeState.value.page} query={debouncedQuery} />
            </div>
          ) : null}

          {section === "processes" ? (
            <>
              {processes.status === "loading" ? <div className="min-h-0 flex-1 overflow-auto"><PanelLoading label={text("loadingProcesses")} /></div> : null}
              {processes.status === "error" ? <div className="min-h-0 flex-1 overflow-auto"><PanelError message={processes.error} onRetry={() => void loadProcesses(undefined, debouncedQuery)} /></div> : null}
              {processes.status === "ready" ? (
                <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-separator bg-background">
                  <Resizable orientation="horizontal">
                    <Resizable.Panel id="process-table" minSize={35}>
                      <div className="flex h-full min-h-0 flex-col overflow-hidden">
                        <div className="min-h-0 flex-1 overflow-hidden">
                          <DataGrid
                            aria-label={text(processView === "tree" ? "sessionProcessTree" : "sessionProcesses")}
                            className="session-processes-grid h-full rounded-none bg-transparent p-0"
                            columns={processColumns}
                            contentClassName="min-w-[850px]"
                            data={processRows}
                            getRowId={(process) => String(process.pid)}
                            scrollContainerClassName="h-full max-h-full overflow-auto overscroll-contain rounded-none"
                            variant="secondary"
                            onRowAction={(key) => setSelectedProcess(processes.value.items.find((process) => process.pid === Number(key)))}
                            renderEmptyState={() => <GridEmpty label={text(debouncedQuery ? "noMatchingProcesses" : "noProcesses")} />}
                          />
                        </div>
                        {processes.value.page.truncated || processes.value.page.nextCursor || processView === "tree" ? (
                          <div className="flex max-h-28 shrink-0 flex-col items-center gap-2 overflow-auto border-t border-separator px-3 py-2">
                            {processes.value.page.truncated && !processes.value.page.nextCursor ? <BoundedNotice nextCursor={undefined} noun={text("processes").toLowerCase()} /> : null}
                            {processView === "tree" && processRows.length > 0 ? <p className="text-xs text-muted">{text("loadedHierarchy")}</p> : null}
                            {processes.value.page.nextCursor ? <Button className="shrink-0" isPending={isLoadingMoreProcesses} size="sm" variant="tertiary" onPress={() => void loadProcesses(processes.value.page.nextCursor, debouncedQuery)}>{text("loadMoreProcesses")}</Button> : null}
                          </div>
                        ) : null}
                      </div>
                    </Resizable.Panel>
                    {selectedProcess ? (
                      <>
                        <Resizable.Handle aria-label={text("resizeProcessDetails")} type="line" variant="secondary" withIndicator />
                        <Resizable.Panel defaultSize="340px" groupResizeBehavior="preserve-pixel-size" id="process-details" maxSize="65%" minSize="240px">
                          <ProcessDetail key={selectedProcess.pid} process={selectedProcess} onClose={() => setSelectedProcess(undefined)} />
                        </Resizable.Panel>
                      </>
                    ) : null}
                  </Resizable>
                </div>
              ) : null}
            </>
          ) : (
            <div className="min-h-0 flex-1 space-y-4 overflow-auto overscroll-contain">
              {services.status === "loading" ? <PanelLoading label={text("loadingServices")} /> : null}
              {services.status === "error" ? <PanelError message={services.error} onRetry={() => void loadServices(undefined, debouncedQuery)} /> : null}
              {services.status === "ready" ? (
                <>
                  {services.value.page.truncated ? <BoundedNotice nextCursor={services.value.page.nextCursor} noun={text("services").toLowerCase()} /> : null}
                  <DataGrid
                    aria-label={text("windowsServices")}
                    columns={serviceColumns}
                    contentClassName="min-w-[760px]"
                    data={services.value.items}
                    getRowId={(service) => service.name}
                    variant="secondary"
                    onRowAction={(key) => {
                      const service = services.value.items.find((candidate) => candidate.name === String(key));
                      if (service) void openService(service);
                    }}
                    renderEmptyState={() => <GridEmpty label={text(debouncedQuery ? "noMatchingServices" : "noServices")} />}
                  />
                  {services.value.page.nextCursor ? <div className="flex justify-center"><Button isPending={isLoadingMoreServices} size="sm" variant="tertiary" onPress={() => void loadServices(services.value.page.nextCursor, debouncedQuery)}>{text("loadMoreServices")}</Button></div> : null}
                </>
              ) : null}
              {selectedService ? <ServiceDetail service={selectedService} /> : null}
            </div>
          )}
        </div>
      </PanelShell>
      <DestructiveActionDialog action={destructive} />
    </>
  );
}

export function SessionEnvironmentPanel({
  route,
  snapshot,
  onOperationSubmitted,
  isTargetTransitionPending,
}: SessionWorkspacePanelContext): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const routeKey = workspaceRouteKey(route);
  const [state, setState] = useState<LoadState<SessionBoundedPage<SessionEnvironmentEntry>>>({ status: "loading" });
  const [environmentQuery, setEnvironmentQuery] = useState("");
  const [revealed, setRevealed] = useState<Record<string, SessionEnvironmentRevealResult>>({});
  const [revealingName, setRevealingName] = useState<string>();
  const [editor, setEditor] = useState<EnvironmentVariableEditor>();
  const [clearingName, setClearingName] = useState<string>();
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const listRequestSequence = useRef(0);
  const revealRequestSequence = useRef(0);
  const clearingNameRef = useRef<string | undefined>(undefined);
  const isCurrent = useLatestIdentity(routeKey);
  const writeCapability = snapshot.targetContext.capabilities.find((capability) => capability.id === "target.environment.write");
  const writeUnavailableReason = writeCapability?.available
    ? undefined
    : writeCapability?.reason?.message ?? text("environmentUnavailable");
  const mutationUnavailableReason = isTargetTransitionPending
    ? text("waitForSessionSwitch")
    : writeUnavailableReason;

  const load = useCallback(async (cursor?: string) => {
    const expected = routeKey;
    const sequence = ++listRequestSequence.current;
    if (cursor) setIsLoadingMore(true);
    else {
      revealRequestSequence.current += 1;
      setState({ status: "loading" });
      setRevealed({});
      setRevealingName(undefined);
    }
    try {
      const result = await runWorkbench({ operationId: "session.environment.list", limit: 100, ...(cursor ? { cursor } : {}) });
      if (!isCurrent(expected) || sequence !== listRequestSequence.current) return;
      setState((current) => cursor && current.status === "ready"
        ? { status: "ready", value: mergePagedResult(result, uniqueEnvironmentEntries([...current.value.items, ...result.items])) }
        : { status: "ready", value: result });
    } catch (error) {
      if (!isCurrent(expected) || sequence !== listRequestSequence.current) return;
      if (cursor) toast.danger(text("loadMoreEnvironmentFailed"), { description: errorMessage(error) });
      else setState({ status: "error", error: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && sequence === listRequestSequence.current) setIsLoadingMore(false);
    }
  }, [isCurrent, routeKey, text]);

  useEffect(() => {
    listRequestSequence.current += 1;
    revealRequestSequence.current += 1;
    setState({ status: "loading" });
    setEnvironmentQuery("");
    setRevealed({});
    setRevealingName(undefined);
    setEditor(undefined);
    clearingNameRef.current = undefined;
    setClearingName(undefined);
    setIsLoadingMore(false);
    void load();
  }, [load, routeKey]);

  useEffect(() => {
    if (isTargetTransitionPending) setEditor(undefined);
  }, [isTargetTransitionPending]);

  useEffect(() => {
    const expirationTimes = Object.values(revealed).map((entry) => Date.parse(entry.expiresAt)).filter(Number.isFinite);
    if (expirationTimes.length === 0) return;
    const delay = Math.max(0, Math.min(...expirationTimes) - Date.now());
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setRevealed((current) => Object.fromEntries(Object.entries(current).filter(([, value]) => Date.parse(value.expiresAt) > now)));
    }, Math.min(delay + 10, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [revealed]);

  const reveal = useCallback(async (name: string) => {
    const expected = routeKey;
    const sequence = ++revealRequestSequence.current;
    setRevealingName(name);
    try {
      const result = await runWorkbench({ operationId: "session.environment.reveal", name });
      if (isCurrent(expected) && sequence === revealRequestSequence.current) setRevealed((current) => ({ ...current, [name]: result }));
    } catch (error) {
      if (isCurrent(expected) && sequence === revealRequestSequence.current) toast.danger(text("revealValueFailed"), { description: errorMessage(error) });
    } finally {
      if (isCurrent(expected) && sequence === revealRequestSequence.current) setRevealingName(undefined);
    }
  }, [isCurrent, routeKey, text]);

  const acceptMutation = useCallback((operation: TargetOperationRecord): boolean => {
    if (!isCurrent(routeKey) || !onOperationSubmitted(operation)) return false;
    void load();
    return true;
  }, [isCurrent, load, onOperationSubmitted, routeKey]);

  const clear = useCallback(async (name: string): Promise<void> => {
    if (mutationUnavailableReason || clearingNameRef.current) return;
    const expected = routeKey;
    clearingNameRef.current = name;
    setClearingName(name);
    try {
      const input = parseTargetOperationInput({ operationId: "target.env-unset", name });
      const result = await window.sliver.submitTargetOperation(input);
      if (!isCurrent(expected) || clearingNameRef.current !== name) return;
      if (!result.ok || !result.value) {
        toast.danger(text("clearEnvironmentFailed"), {
          description: result.error ?? text("environmentRejected"),
        });
        return;
      }
      if (!acceptMutation(result.value)) return;
      if (["failed", "canceled", "partial", "outcome-unknown", "target-disappeared"].includes(result.value.state)) {
        toast.danger(text("clearEnvironmentFailed"), {
          description: result.value.message ?? text("environmentDidNotComplete"),
        });
        return;
      }
      toast.success(text("environmentCleared"), { description: name });
    } catch (error) {
      if (isCurrent(expected) && clearingNameRef.current === name) {
        toast.danger(text("clearEnvironmentFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (isCurrent(expected) && clearingNameRef.current === name) {
        clearingNameRef.current = undefined;
        setClearingName(undefined);
      }
    }
  }, [acceptMutation, isCurrent, mutationUnavailableReason, routeKey, text]);

  const columns = useMemo<DataGridColumn<SessionEnvironmentEntry>[]>(() => [
    {
      id: "name",
      header: text("name"),
      isRowHeader: true,
      minWidth: 240,
      cell: (entry) => (
        <div className="flex items-center gap-2 py-1">
          <span className="font-mono text-xs font-medium text-foreground">{entry.name}</span>
          {entry.sensitive ? <Chip color="warning" size="sm" variant="soft">{text("sensitive")}</Chip> : null}
        </div>
      ),
    },
    {
      id: "value",
      header: text("value"),
      minWidth: 360,
      cell: (entry) => {
        const revealResult = revealed[entry.name];
        if (!entry.redacted) return <span className="break-all font-mono text-xs text-muted">{entry.value}</span>;
        if (revealResult && Date.parse(revealResult.expiresAt) > Date.now()) {
          return (
            <div className="min-w-0">
              <p className="break-all font-mono text-xs text-foreground">{revealResult.value}</p>
              <p className="mt-1 text-[11px] text-warning">{text("hiddenAgainAt", { time: formatTime(revealResult.expiresAt, language) })}</p>
            </div>
          );
        }
        return <span className="font-mono text-xs text-muted">••••••••</span>;
      },
    },
    {
      id: "actions",
      header: text("actions"),
      align: "end",
      width: 200,
      minWidth: 200,
      maxWidth: 200,
      pinned: "end",
      cell: (entry) => (
        <div className="flex justify-end gap-1">
          {entry.redacted ? (
            <Button
              aria-label={text("revealNamed", { name: entry.name })}
              isPending={revealingName === entry.name}
              size="sm"
              variant="tertiary"
              onPress={() => void reveal(entry.name)}
            >
              <FontAwesomeIcon aria-hidden icon={faEye} /> {text("reveal")}
            </Button>
          ) : null}
          <IconButton
            label={text("editNamed", { name: entry.name })}
            icon={faPen}
            isDisabled={Boolean(mutationUnavailableReason) || Boolean(clearingName)}
            onPress={() => setEditor({ mode: "edit", entry })}
          />
          <IconButton
            danger
            label={text("clearNamed", { name: entry.name })}
            icon={faTrash}
            isDisabled={Boolean(mutationUnavailableReason) || (Boolean(clearingName) && clearingName !== entry.name)}
            isPending={clearingName === entry.name}
            onPress={() => void clear(entry.name)}
          />
        </div>
      ),
    },
  ], [clear, clearingName, language, mutationUnavailableReason, reveal, revealed, revealingName, text]);
  const normalizedEnvironmentQuery = normalizeFuzzyQuery(environmentQuery);
  const filteredEnvironmentEntries = useMemo(
    () => state.status === "ready"
      ? fuzzyFilterEnvironmentEntries(state.value.items, environmentQuery, revealed)
      : [],
    [environmentQuery, revealed, state],
  );

  return (
    <>
      <PanelShell
        icon={faTerminal}
        title={text("environment")}
        description={`${text("environmentDescription")}${mutationUnavailableReason ? ` ${mutationUnavailableReason}` : ""}`}
        action={(
          <div className="flex items-center gap-2">
            <Button
              isDisabled={Boolean(mutationUnavailableReason) || Boolean(clearingName)}
              size="sm"
              onPress={() => setEditor({ mode: "add" })}
            >
              <FontAwesomeIcon aria-hidden icon={faPlus} /> {text("newVariable")}
            </Button>
            <RefreshButton label={text("refreshEnvironment")} pending={state.status === "loading"} onPress={() => void load()} />
          </div>
        )}
      >
        {state.status === "loading" ? <PanelLoading label={text("loadingEnvironment")} /> : null}
        {state.status === "error" ? <PanelError message={state.error} onRetry={() => void load()} /> : null}
        {state.status === "ready" ? (
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {normalizedEnvironmentQuery ? (
                <p aria-live="polite" className="text-xs tabular-nums text-muted" role="status">
                  {text("showingEnvironment", { shown: new Intl.NumberFormat(language).format(filteredEnvironmentEntries.length), total: new Intl.NumberFormat(language).format(state.value.items.length), query: environmentQuery.trim() })}
                </p>
              ) : (
                <InventoryCount loaded={state.value.items.length} noun={text("environmentVariables")} page={state.value.page} />
              )}
              <SearchField
                aria-label={text("filterEnvironment")}
                className="w-full sm:max-w-sm"
                value={environmentQuery}
                variant="secondary"
                onChange={setEnvironmentQuery}
              >
                <SearchField.Group>
                  <SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon>
                  <SearchField.Input maxLength={200} placeholder={text("filterEnvironmentPlaceholder")} />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
            </div>
            {state.value.page.truncated ? <BoundedNotice nextCursor={state.value.page.nextCursor} noun={text("environmentVariables")} /> : null}
            <DataGrid
              aria-label={text("sessionEnvironment")}
              className="[--background:var(--surface)]"
              columns={columns}
              contentClassName="min-w-[800px]"
              data={filteredEnvironmentEntries}
              getRowId={(entry) => entry.name}
              variant="secondary"
              renderEmptyState={() => <GridEmpty label={text(normalizedEnvironmentQuery ? "noMatchingEnvironment" : "noEnvironment")} />}
            />
            {state.value.page.nextCursor ? (
              <div className="flex justify-center"><Button isPending={isLoadingMore} size="sm" variant="tertiary" onPress={() => void load(state.value.page.nextCursor)}>{text("loadMoreVariables")}</Button></div>
            ) : null}
          </div>
        ) : null}
      </PanelShell>
      {!isTargetTransitionPending && editor?.mode === "edit" ? (
        <EnvironmentVariableModal
          key={`${routeKey}:edit:${editor.entry.name}`}
          capabilities={snapshot.targetContext.capabilities}
          entry={editor.entry}
          mode="edit"
          targetIdentity={routeKey}
          onClose={() => setEditor(undefined)}
          onSubmitted={acceptMutation}
        />
      ) : !isTargetTransitionPending && editor?.mode === "add" ? (
        <EnvironmentVariableModal
          key={`${routeKey}:add`}
          capabilities={snapshot.targetContext.capabilities}
          mode="add"
          targetIdentity={routeKey}
          onClose={() => setEditor(undefined)}
          onSubmitted={acceptMutation}
        />
      ) : null}
    </>
  );
}

export function SessionRegistryPanel({ route, session, onPopOutPanel }: SessionWorkspacePanelContext): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const routeKey = workspaceRouteKey(route);
  const platform = normalizedPlatform(session.os);
  const [hive, setHive] = useState<SessionRegistryHive>("HKCU");
  const [path, setPath] = useState("");
  const [pathDraft, setPathDraft] = useState("Computer\\HKEY_CURRENT_USER");
  const [addressError, setAddressError] = useState<string>();
  const [branches, setBranches] = useState<Array<{ hive: SessionRegistryHive; path: string; subkeys: string[] }>>([]);
  const { cache: valueCache, snapshot: cachedValues } = useRegistryValueCache(routeKey, readRegistryValue);
  const [eagerLoadValues, setEagerLoadValues] = useState(false);
  const [requestedLocation, setRequestedLocation] = useState<{ hive: SessionRegistryHive; path: string }>({ hive: "HKCU", path: "" });
  const [state, setState] = useState<LoadState<RegistryListing>>({ status: "loading" });
  const [selectedValue, setSelectedValue] = useState<SessionRegistryReadResult>();
  const [readingValueKey, setReadingValueKey] = useState<string>();
  const [isSavingHive, setIsSavingHive] = useState(false);
  const [isPoppingOut, setIsPoppingOut] = useState(false);
  const [isLoadingMoreSubkeys, setIsLoadingMoreSubkeys] = useState(false);
  const [isLoadingMoreValues, setIsLoadingMoreValues] = useState(false);
  const [editor, setEditor] = useState<{
    mode: RegistryEditorMode;
    hive: SessionRegistryHive;
    path: string;
    keyName?: string;
    valueType?: SessionRegistryWriteValue["type"];
    value?: string;
  }>();
  const editorRequestSequence = useRef(0);
  const registryActionsLocked = useRef(true);
  const navigationRequestSequence = useRef(0);
  const loadedNavigationSequence = useRef<number | undefined>(undefined);
  const subkeyRequestSequence = useRef(0);
  const valueRequestSequence = useRef(0);
  const readRequestSequence = useRef(0);
  const eagerRunSequence = useRef(0);
  const activeEagerReads = useRef(new Set<Promise<unknown>>());
  const continuationRequests = useRef(new Set<string>());
  const mutationLocation = useRef({ hive: "HKCU" as SessionRegistryHive, path: "" });
  const isCurrent = useLatestIdentity(routeKey);
  const popOut = useCallback(async () => {
    if (!onPopOutPanel) return;
    const expected = routeKey;
    setIsPoppingOut(true);
    try {
      await onPopOutPanel("registry");
    } catch (error) {
      if (isCurrent(expected)) {
        toast.danger(text("popOutRegistryFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (isCurrent(expected)) setIsPoppingOut(false);
    }
  }, [isCurrent, onPopOutPanel, routeKey, text]);

  const load = useCallback(async (nextHive: SessionRegistryHive, nextPath: string) => {
    if (platform !== "windows") return;
    const expected = routeKey;
    const requestSequence = ++navigationRequestSequence.current;
    eagerRunSequence.current += 1;
    editorRequestSequence.current += 1;
    subkeyRequestSequence.current += 1;
    valueRequestSequence.current += 1;
    readRequestSequence.current += 1;
    setReadingValueKey(undefined);
    setRequestedLocation({ hive: nextHive, path: nextPath });
    setPathDraft(registryAddress(nextHive, nextPath));
    setAddressError(undefined);
    setState({ status: "loading" });
    setSelectedValue(undefined);
    setEditor(undefined);
    setIsLoadingMoreSubkeys(false);
    setIsLoadingMoreValues(false);
    try {
      const [subkeys, values] = await Promise.all([
        runWorkbench({ operationId: "session.registry.list-subkeys", hive: nextHive, path: nextPath, limit: 100 }),
        runWorkbench({ operationId: "session.registry.list-values", hive: nextHive, path: nextPath, limit: 100 }),
      ]);
      if (!isCurrent(expected) || requestSequence !== navigationRequestSequence.current) return;
      setHive(nextHive);
      setPath(nextPath);
      loadedNavigationSequence.current = requestSequence;
      // A fresh listing invalidates cached descendants, including keys that may
      // have disappeared. Windows registry paths are case insensitive.
      setBranches((current) => [
        ...current.filter((branch) => branch.hive !== nextHive || (
          nextPath !== "" &&
          branch.path.toLowerCase() !== nextPath.toLowerCase() &&
          !branch.path.toLowerCase().startsWith(`${nextPath.toLowerCase()}\\`)
        )),
        { hive: nextHive, path: nextPath, subkeys: uniqueStrings(subkeys.items) },
      ]);
      setState({
        status: "ready",
        value: {
          entries: registryEntries(subkeys.items, values.items),
          subkeysPage: subkeys.page,
          valuesPage: values.page,
        },
      });
    } catch (error) {
      if (isCurrent(expected) && requestSequence === navigationRequestSequence.current) {
        setState({ status: "error", error: errorMessage(error) });
      }
    }
  }, [isCurrent, platform, routeKey]);

  const loadRegistryContinuation = useCallback(async (kind: "key" | "value", cursor: string) => {
    if (platform !== "windows" || state.status !== "ready") return;
    const expected = routeKey;
    const navigationSequence = navigationRequestSequence.current;
    const requestKey = `${navigationSequence}:${kind}:${cursor}`;
    if (continuationRequests.current.has(requestKey)) return;
    continuationRequests.current.add(requestKey);
    const sequenceRef = kind === "key" ? subkeyRequestSequence : valueRequestSequence;
    const sequence = ++sequenceRef.current;
    if (kind === "key") setIsLoadingMoreSubkeys(true);
    else setIsLoadingMoreValues(true);
    try {
      const result = kind === "key"
        ? await runWorkbench({ operationId: "session.registry.list-subkeys", hive, path, limit: 100, cursor })
        : await runWorkbench({ operationId: "session.registry.list-values", hive, path, limit: 100, cursor });
      if (
        !isCurrent(expected) ||
        navigationSequence !== navigationRequestSequence.current ||
        sequence !== sequenceRef.current
      ) return;
      if (kind === "key") {
        setBranches((current) => current.map((branch) => branch.hive === hive && branch.path.toLowerCase() === path.toLowerCase()
          ? { ...branch, subkeys: uniqueStrings([...branch.subkeys, ...result.items]) }
          : branch));
      }
      setState((current) => {
        if (current.status !== "ready") return current;
        const existingNames = current.value.entries.filter((entry) => entry.kind === kind).map((entry) => entry.name);
        const otherEntries = current.value.entries.filter((entry) => entry.kind !== kind);
        const names = uniqueStrings([...existingNames, ...result.items]);
        const continuedEntries = names.map((name) => ({ id: `${kind}:${name}`, kind, name }));
        return {
          status: "ready",
          value: {
            ...current.value,
            entries: kind === "key" ? [...continuedEntries, ...otherEntries] : [...otherEntries, ...continuedEntries],
            ...(kind === "key"
              ? { subkeysPage: combinedPageSummary(result.page, names.length) }
              : { valuesPage: combinedPageSummary(result.page, names.length) }),
          },
        };
      });
    } catch (error) {
      if (isCurrent(expected) && navigationSequence === navigationRequestSequence.current && sequence === sequenceRef.current) {
        toast.danger(text(kind === "key" ? "loadMoreSubkeysFailed" : "loadMoreValuesFailed"), { description: errorMessage(error) });
      }
    } finally {
      continuationRequests.current.delete(requestKey);
      if (isCurrent(expected) && navigationSequence === navigationRequestSequence.current && sequence === sequenceRef.current) {
        if (kind === "key") setIsLoadingMoreSubkeys(false);
        else setIsLoadingMoreValues(false);
      }
    }
  }, [hive, isCurrent, path, platform, routeKey, state.status, text]);

  useEffect(() => {
    setHive("HKCU");
    setPath("");
    setPathDraft(registryAddress("HKCU", ""));
    setAddressError(undefined);
    setBranches([]);
    setEagerLoadValues(false);
    setRequestedLocation({ hive: "HKCU", path: "" });
    setReadingValueKey(undefined);
    setSelectedValue(undefined);
    setEditor(undefined);
    navigationRequestSequence.current += 1;
    subkeyRequestSequence.current += 1;
    valueRequestSequence.current += 1;
    readRequestSequence.current += 1;
    if (platform === "windows") void load("HKCU", "");
  }, [load, platform, routeKey]);

  const readValue = useCallback(async (key: string, force = false) => {
    const expected = routeKey;
    editorRequestSequence.current += 1;
    const requestSequence = ++readRequestSequence.current;
    const rowKey = `value:${key}`;
    setReadingValueKey(rowKey);
    setSelectedValue(undefined);
    try {
      const result = await valueCache.read(hive, path, key, force);
      if (result && isCurrent(expected) && requestSequence === readRequestSequence.current) {
        setSelectedValue({ ...result, hive, path, key });
      }
    } catch (error) {
      if (isCurrent(expected) && requestSequence === readRequestSequence.current) {
        toast.danger(text("registryReadFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (isCurrent(expected) && requestSequence === readRequestSequence.current) setReadingValueKey(undefined);
    }
  }, [hive, isCurrent, path, routeKey, text, valueCache]);

  useEffect(() => {
    if (!eagerLoadValues || state.status !== "ready" || loadedNavigationSequence.current !== navigationRequestSequence.current) return;
    let canceled = false;
    const sequence = eagerRunSequence.current;
    const isActive = () => !canceled && sequence === eagerRunSequence.current && isCurrent(routeKey);
    const listing = state.value;
    const populate = async () => {
      const pending: Promise<unknown>[] = [];
      for (const entry of listing.entries) {
        if (entry.kind !== "value") continue;
        while (isActive() && activeEagerReads.current.size >= 4) {
          await Promise.race(activeEagerReads.current);
        }
        if (!isActive()) return;
        const cached = valueCache.getSnapshot().get(registryValueCacheKey(hive, path, entry.name));
        // Failures stay visible until an explicit Read or Refresh, preventing a
        // rerender or page append from repeatedly retrying inaccessible values.
        if (cached?.status === "ready" || cached?.status === "error") continue;
        const request = valueCache.read(hive, path, entry.name).catch(() => undefined);
        activeEagerReads.current.add(request);
        pending.push(request);
        void request.then(() => { activeEagerReads.current.delete(request); });
      }
      await Promise.all(pending);
    };
    void populate();
    return () => { canceled = true; };
  }, [eagerLoadValues, hive, isCurrent, path, routeKey, state, valueCache]);

  const refreshRegistry = () => {
    valueCache.clear();
    void load(requestedLocation.hive, requestedLocation.path);
  };

  const destructive = useDestructiveAction(routeKey, () => {
    setEditor(undefined);
    const location = mutationLocation.current;
    valueCache.clear();
    setBranches([]);
    void load(location.hive, location.path);
  });

  const reviewRegistryAction = useCallback(async (input: PrepareSessionDestructiveActionInput) => {
    if (destructive.isPreparing || destructive.isExecuting) return;
    editorRequestSequence.current += 1;
    const expected = routeKey;
    if (input.actionId === "session.registry.create-key" || input.actionId === "session.registry.write" || input.actionId === "session.registry.delete-key") {
      mutationLocation.current = { hive: input.hive, path: input.path };
    }
    await destructive.prepare(input);
    if (isCurrent(expected)) setEditor(undefined);
  }, [destructive, isCurrent, routeKey]);

  const openRegistryEditor = async (target: RegistryContextTarget, mode: RegistryEditorMode) => {
    if (registryActionsLocked.current) return;
    const sequence = ++editorRequestSequence.current;
    const navigationSequence = navigationRequestSequence.current;
    const readSequence = ++readRequestSequence.current;
    setReadingValueKey(undefined);
    if (mode !== "modify-value") {
      setEditor({ mode, hive: target.hive, path: target.path });
      return;
    }
    if (target.kind !== "value") return;
    setReadingValueKey(`value:${target.key}`);
    setSelectedValue(undefined);
    try {
      const result = await valueCache.read(target.hive, target.path, target.key);
      if (
        !result || !isCurrent(routeKey) || sequence !== editorRequestSequence.current ||
        navigationSequence !== navigationRequestSequence.current
      ) return;
      setSelectedValue({ ...result, hive: target.hive, path: target.path, key: target.key });
      setEditor({
        mode,
        hive: target.hive,
        path: target.path,
        keyName: target.key,
        ...(result.type === "unknown" ? {} : { valueType: result.type }),
        value: result.value,
      });
    } catch (error) {
      if (isCurrent(routeKey) && sequence === editorRequestSequence.current) {
        toast.danger(text("registryEditLoadFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (isCurrent(routeKey) && readSequence === readRequestSequence.current) setReadingValueKey(undefined);
    }
  };

  const saveHive = useCallback(async () => {
    if (!path) return;
    const expected = routeKey;
    setIsSavingHive(true);
    try {
      const result = await runWorkbench({
        operationId: "session.registry.read-hive",
        rootHive: hive,
        requestedHive: path,
        maxBytes: SESSION_WORKBENCH_MAX_ARTIFACT_BYTES,
      });
      if (!isCurrent(expected)) return;
      if (result.status === "saved") toast.success(text("registryHiveSaved"), { description: result.suggestedBasename });
      else toast.info(text("hiveSaveCanceled"));
    } catch (error) {
      if (isCurrent(expected)) toast.danger(text("registryHiveSaveFailed"), { description: errorMessage(error) });
    } finally {
      if (isCurrent(expected)) setIsSavingHive(false);
    }
  }, [hive, isCurrent, path, routeKey, text]);

  const columns = useMemo<DataGridColumn<RegistryEntry>[]>(() => [
    {
      id: "name",
      header: text("name"),
      isRowHeader: true,
      width: "40%",
      minWidth: 180,
      cell: (entry) => (
        <div className="flex min-w-0 items-center gap-2">
          <FontAwesomeIcon aria-hidden className="shrink-0 text-muted" icon={faFile} />
          <span className="truncate font-mono text-xs text-foreground">{entry.name || text("defaultValue")}</span>
        </div>
      ),
    },
    {
      id: "type",
      header: text("type"),
      width: 104,
      minWidth: 104,
      maxWidth: 128,
      cell: (entry) => {
        const cached = cachedValues.get(registryValueCacheKey(hive, path, entry.name));
        return (
          <span className="block truncate font-mono text-xs text-muted">
            {cached?.status === "ready" ? registryReadValueTypeLabel(cached.result.type, language) : ""}
          </span>
        );
      },
    },
    {
      id: "data",
      header: text("data"),
      minWidth: 220,
      cell: (entry) => {
        const cached = cachedValues.get(registryValueCacheKey(hive, path, entry.name));
        return (
          <span className={`block truncate font-mono text-xs ${cached?.status === "ready" ? "text-foreground" : cached?.status === "error" ? "text-danger" : "text-muted"}`}>
            {cached?.status === "ready" ? <RegistryReadValueData result={cached.result} /> : text(cached?.status === "loading" ? "reading" : cached?.status === "error" ? "readFailed" : "notLoaded")}
          </span>
        );
      },
    },
    {
      id: "action",
      header: <span className="sr-only">{text("readValue")}</span>,
      align: "end",
      width: 48,
      cell: (entry) => (
        <IconButton
          isPending={readingValueKey === entry.id}
          label={text("readNamed", { name: entry.name || text("defaultValueName") })}
          icon={faEye}
          onPress={() => void readValue(entry.name, true)}
        />
      ),
    },
  ], [cachedValues, hive, language, path, readValue, readingValueKey, text]);

  if (platform !== "windows") {
    return <PanelUnavailable title={text("registryUnavailable")} description={text("registryWindowsOnly")} />;
  }

  const subkeys = state.status === "ready" ? state.value.entries.filter((entry) => entry.kind === "key") : [];
  const values = state.status === "ready" ? state.value.entries.filter((entry) => entry.kind === "value") : [];
  const parentPath = path.split("\\").slice(0, -1).join("\\");
  const keyName = path.split("\\").at(-1) ?? "";
  const isLocked = destructive.isPreparing || destructive.isExecuting || state.status !== "ready";
  registryActionsLocked.current = isLocked;
  const contextNavigationSequence = navigationRequestSequence.current;
  const contextAction = (target: RegistryContextTarget, action: RegistryContextAction) => {
    if (!isCurrent(routeKey) || contextNavigationSequence !== navigationRequestSequence.current || registryActionsLocked.current) return;
    if (action === "delete-key") {
      if (target.kind !== "key" || !target.path) return;
      const parts = target.path.split("\\");
      const key = parts.pop()!;
      void reviewRegistryAction({ actionId: "session.registry.delete-key", hive: target.hive, path: parts.join("\\"), key });
    } else {
      void openRegistryEditor(target, action);
    }
  };
  const navigateFromAddress = () => {
    const location = parseRegistryAddress(pathDraft, requestedLocation.hive);
    if (location) void load(location.hive, location.path);
    else setAddressError(text("registryAddressHint"));
  };

  return (
    <>
    <section className="session-registry-editor flex h-full max-h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-separator bg-surface" aria-label={text("registryEditorRegion")}>
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-separator px-3 py-2">
        <h2 className="mr-3 px-1 text-sm font-semibold text-foreground">{text("registryEditor")}</h2>
        <Button isDisabled={isLocked} size="sm" variant="ghost" onPress={() => void openRegistryEditor({ kind: "key", hive, path }, "create-key")}>
          <FontAwesomeIcon aria-hidden icon={faFolderPlus} /> {text("createKey")}
        </Button>
        <Button isDisabled={isLocked} size="sm" variant="ghost" onPress={() => void openRegistryEditor({ kind: "key", hive, path }, "write-value")}>
          <FontAwesomeIcon aria-hidden icon={faPen} /> {text("writeValue")}
        </Button>
        <IconButton
          danger
          isDisabled={isLocked || !path}
          label={path ? text("deleteRegistryKeyNamed", { name: keyName }) : text("deleteRegistryKey")}
          icon={faTrash}
          onPress={() => void reviewRegistryAction({ actionId: "session.registry.delete-key", hive, path: parentPath, key: keyName })}
        />
        <div className="ml-auto flex items-center gap-1">
          <Checkbox
            className="mx-2 shrink-0"
            isSelected={eagerLoadValues}
            variant="secondary"
            onChange={(selected) => {
              eagerRunSequence.current += 1;
              setEagerLoadValues(selected);
            }}
          >
            <Checkbox.Content className="gap-2 text-xs">
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              {text("loadAllValues")}
            </Checkbox.Content>
          </Checkbox>
          <Tooltip delay={250}>
            <Button isDisabled={state.status !== "ready" || !path} isPending={isSavingHive} size="sm" variant="ghost" onPress={() => void saveHive()}>
              <FontAwesomeIcon aria-hidden icon={faDownload} /> {text("saveHive")}
            </Button>
            <Tooltip.Content>{text(path ? "saveSelectedSubkey" : "selectSubkeyFirst")}</Tooltip.Content>
          </Tooltip>
          <RefreshButton disabled={state.status === "loading"} label={text("refreshRegistry")} pending={state.status === "loading"} onPress={refreshRegistry} />
          {onPopOutPanel ? (
            <Tooltip delay={250}>
              <Button
                aria-label={text("popOutRegistry")}
                isIconOnly
                isPending={isPoppingOut}
                size="sm"
                variant="ghost"
                onPress={() => void popOut()}
              >
                <FontAwesomeIcon aria-hidden icon={faArrowUpRightFromSquare} />
              </Button>
              <Tooltip.Content>{text("popOutRegistry")}</Tooltip.Content>
            </Tooltip>
          ) : null}
        </div>
      </div>
      <form
        className="flex shrink-0 items-center gap-2 border-b border-separator px-3 py-2"
        onSubmit={(event) => { event.preventDefault(); navigateFromAddress(); }}
      >
        <IconButton
          isDisabled={!requestedLocation.path}
          label={text("upRegistryKey")}
          icon={faArrowUp}
          onPress={() => void load(requestedLocation.hive, requestedLocation.path.split("\\").slice(0, -1).join("\\"))}
        />
        <TextField
          aria-label={text("registryPath")}
          className="min-w-0 flex-1"
          isInvalid={Boolean(addressError)}
          value={pathDraft}
          variant="secondary"
          onChange={(value) => { setPathDraft(value); setAddressError(undefined); }}
        >
          <Input className="font-mono text-xs" placeholder="Computer\\HKEY_CURRENT_USER\\Software" />
        </TextField>
        <Button size="sm" type="submit" variant="secondary">{text("go")}</Button>
      </form>
      {addressError ? <p className="shrink-0 px-4 py-2 text-xs text-danger" role="alert">{addressError}</p> : null}
      <RegistryContextMenu
        disabled={isLocked}
        hive={hive}
        key={routeKey}
        path={path}
        valueNames={values.map((entry) => entry.name)}
        onAction={contextAction}
      >
      <div className="min-h-0 flex-1 overflow-hidden bg-background">
        <Resizable orientation="horizontal">
          <Resizable.Panel
            defaultSize="300px"
            groupResizeBehavior="preserve-pixel-size"
            maxSize="50%"
            minSize="160px"
          >
            <div className="flex h-full min-h-0 min-w-0 flex-col" aria-label={text("registryKeyNavigation")}>
              <div
                className="min-h-0 flex-1 overflow-auto overscroll-contain px-2 py-2"
                data-registry-scroll-region="keys"
              >
                <SessionRegistryTree
                  branches={branches}
                  hive={requestedLocation.hive}
                  key={routeKey}
                  path={requestedLocation.path}
                  onNavigate={(nextHive, nextPath) => void load(nextHive, nextPath)}
                />
              </div>
              {state.status === "ready" && state.value.subkeysPage.nextCursor ? (
                <div className="shrink-0 border-t border-separator p-2">
                  <Button fullWidth isPending={isLoadingMoreSubkeys} size="sm" variant="ghost" onPress={() => void loadRegistryContinuation("key", state.value.subkeysPage.nextCursor!)}>{text("loadMoreSubkeys")}</Button>
                </div>
              ) : null}
            </div>
          </Resizable.Panel>
          <Resizable.Handle type="line" variant="secondary" withIndicator />
          <Resizable.Panel minSize={35}>
            <div className="flex h-full min-h-0 min-w-0 flex-col" aria-label={text("registryValues")}>
              <Resizable id={`registry-values-${routeKey}`} orientation="vertical">
                <Resizable.Panel minSize="160px">
                  <div className="flex h-full min-h-0 flex-col">
                    {state.status === "loading" ? <PanelLoading label={text("loadingRegistry")} /> : null}
                    {state.status === "error" ? (
                      <PanelError message={state.error} onRetry={() => void load(requestedLocation.hive, requestedLocation.path)} />
                    ) : null}
                    {state.status === "ready" ? (
                      <>
                        <div
                          className="min-h-0 flex-1 overflow-hidden"
                          data-registry-scroll-region="values"
                        >
                          <DataGrid
                            aria-label={text("registryValuesIn", { hive, path })}
                            className="session-registry-values-grid h-full rounded-none bg-transparent p-0"
                            columns={columns}
                            contentClassName="min-w-[580px]"
                            data={values}
                            getRowId={(entry) => entry.id}
                            scrollContainerClassName="h-full max-h-full overflow-auto overscroll-contain rounded-none"
                            selectedKeys={new Set(readingValueKey !== undefined ? [readingValueKey] : selectedValue ? [`value:${selectedValue.key}`] : [])}
                            selectionBehavior="replace"
                            selectionMode="single"
                            onSelectionChange={(keys) => {
                              if (keys === "all") return;
                              const entry = values.find((candidate) => keys.has(candidate.id));
                              if (entry && entry.id !== readingValueKey && entry.name !== selectedValue?.key) void readValue(entry.name);
                            }}
                            onRowAction={(key) => {
                              const entry = values.find((candidate) => candidate.id === String(key));
                              if (entry && entry.id !== readingValueKey) void readValue(entry.name);
                            }}
                            renderEmptyState={() => <GridEmpty label={text("noRegistryValues")} />}
                          />
                        </div>
                        {state.value.valuesPage.nextCursor ? (
                          <div className="shrink-0 border-t border-separator p-2">
                            <Button isPending={isLoadingMoreValues} size="sm" variant="ghost" onPress={() => void loadRegistryContinuation("value", state.value.valuesPage.nextCursor!)}>{text("loadMoreValues")}</Button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </Resizable.Panel>
                <Resizable.Handle aria-label={text("resizeValueDetails")} type="line" variant="secondary" withIndicator />
                <Resizable.Panel defaultSize="140px" minSize="80px" maxSize="70%" groupResizeBehavior="preserve-pixel-size">
                  <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden px-4 py-3" aria-label={text("selectedValueData")} aria-busy={readingValueKey !== undefined}>
                    {selectedValue ? (
                      <>
                        <div className="flex shrink-0 items-center gap-3">
                          <h3 className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-foreground">{selectedValue.key || text("defaultValue")}</h3>
                          <span className="shrink-0 font-mono text-[11px] text-muted">{registryReadValueTypeLabel(selectedValue.type, language)}</span>
                        </div>
                        <pre className="mt-2 min-h-0 flex-1 select-text overflow-auto whitespace-pre-wrap break-all font-mono text-xs text-foreground">
                          <RegistryReadValueData emptyFallback={text("emptyValue")} result={selectedValue} />
                        </pre>
                      </>
                    ) : (
                      <p className="text-xs text-muted">{text(readingValueKey !== undefined ? "readingValueData" : "selectValueToRead")}</p>
                    )}
                  </section>
                </Resizable.Panel>
              </Resizable>
            </div>
          </Resizable.Panel>
        </Resizable>
      </div>
      </RegistryContextMenu>
      <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-separator px-4 py-2 text-xs text-muted" role="status">
        <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={registryAddress(requestedLocation.hive, requestedLocation.path)}>
          {registryAddress(requestedLocation.hive, requestedLocation.path)}
        </span>
        {state.status === "ready" ? (
          <>
            <InventoryCount loaded={subkeys.length} noun={text("subkeys")} page={state.value.subkeysPage} />
            <InventoryCount loaded={values.length} noun={text("values")} page={state.value.valuesPage} />
          </>
        ) : <span>{text(state.status === "loading" ? "loading" : "keyLoadFailed")}</span>}
      </div>
    </section>
    {editor ? (
      <RegistryMutationSheet
        hive={editor.hive}
        initialKeyName={editor.keyName ?? ""}
        initialValue={editor.value ?? ""}
        {...(editor.valueType === undefined ? {} : { initialValueType: editor.valueType })}
        isLocked={destructive.isPreparing || destructive.isExecuting}
        key={`${routeKey}:${editor.hive}:${editor.path}:${editor.mode}:${editor.keyName ?? ""}`}
        mode={editor.mode}
        path={editor.path}
        onClose={() => {
          if (!destructive.isPreparing && !destructive.isExecuting) setEditor(undefined);
        }}
        onReview={reviewRegistryAction}
      />
    ) : null}
    <DestructiveActionDialog action={destructive} />
    </>
  );
}

function RegistryMutationSheet({
  hive,
  path,
  mode,
  initialKeyName,
  initialValue,
  initialValueType,
  isLocked,
  onClose,
  onReview,
}: {
  hive: SessionRegistryHive;
  path: string;
  mode: RegistryEditorMode;
  initialKeyName?: string;
  initialValue?: string;
  initialValueType?: SessionRegistryWriteValue["type"];
  isLocked: boolean;
  onClose: () => void;
  onReview: (input: PrepareSessionDestructiveActionInput) => Promise<void>;
}): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const [activeMode, setActiveMode] = useState(mode);
  const [locationDraft, setLocationDraft] = useState(() => registryAddress(hive, path));
  const [keyName, setKeyName] = useState(initialKeyName ?? "");
  const [valueType, setValueType] = useState<SessionRegistryWriteValue["type"] | undefined>(
    mode === "modify-value" ? initialValueType : "string",
  );
  const [valueDraft, setValueDraft] = useState(initialValue ?? "");
  const location = locationDraft.trim() ? parseRegistryAddress(locationDraft, hive) : undefined;
  const parsedValue = activeMode !== "create-key" && valueType ? registryWriteValueFromDraft(valueType, valueDraft) : undefined;
  const validationError = activeMode !== "create-key" && valueType ? registryWriteValueDraftError(valueType, valueDraft, language) : undefined;
  const canReview = location !== undefined && (activeMode === "create-key" ? keyName.trim().length > 0 : parsedValue !== undefined);

  const changeMode = (next: RegistryEditorMode) => {
    setActiveMode(next);
    setKeyName("");
    setValueType("string");
    setValueDraft("");
  };

  const review = async () => {
    if (!canReview || isLocked || !location) return;
    if (activeMode === "create-key") {
      await onReview({ actionId: "session.registry.create-key", ...location, key: keyName.trim() });
      return;
    }
    if (!parsedValue) return;
    await onReview({ actionId: "session.registry.write", ...location, key: keyName, value: parsedValue });
  };

  return (
    <Sheet isDismissable={!isLocked} isOpen placement="right" onOpenChange={(open) => { if (!open && !isLocked) onClose(); }}>
      <Sheet.Backdrop variant="blur">
        <Sheet.Content className="h-full w-full max-w-lg">
          <Sheet.Dialog className="h-full">
            <Sheet.CloseTrigger />
            <Sheet.Header>
              <Sheet.Heading>{text(activeMode === "modify-value" ? "modifyRegistryValue" : "reviewRegistryChange")}</Sheet.Heading>
            </Sheet.Header>
            <Sheet.Body className="min-h-0 overflow-auto">
              <div className="flex flex-col gap-5 py-1">
                {activeMode !== "modify-value" ? (
                  <Segment aria-label={text("registryChange")} selectedKey={activeMode} size="sm" onSelectionChange={(key) => changeMode(String(key) as RegistryEditorMode)}>
                    <Segment.Item id="create-key">{text("createKey")}</Segment.Item>
                    <Segment.Item id="write-value">{text("writeValue")}</Segment.Item>
                  </Segment>
                ) : null}
                <TextField isInvalid={!location} value={locationDraft} variant="secondary" onChange={setLocationDraft}>
                  <Label>{text("registryLocation")}</Label>
                  <Input className="font-mono text-xs" placeholder="Computer\\HKEY_CURRENT_USER\\Software" />
                  {!location ? <Description>{text("registryAddressHint")}</Description> : null}
                </TextField>
                {activeMode === "create-key" ? (
                  <TextField value={keyName} variant="secondary" onChange={setKeyName}>
                    <Label>{text("newSubkeyName")}</Label>
                    <Input className="font-mono text-xs" placeholder="NewKey" />
                    <Description>{text("subkeyCreationDescription")}</Description>
                  </TextField>
                ) : (
                  <>
                    <TextField value={keyName} variant="secondary" onChange={setKeyName}>
                      <Label>{text("valueName")}</Label>
                      <Input className="font-mono text-xs" placeholder={text("emptyWritesDefault")} />
                      <Description>{text("defaultValueDescription")}</Description>
                    </TextField>
                    <Select
                      aria-label={text("registryValueType")}
                      placeholder={text("selectValueType")}
                      value={valueType ?? null}
                      variant="secondary"
                      onChange={(key) => {
                        setValueType(key === null ? undefined : String(key) as SessionRegistryWriteValue["type"]);
                      }}
                    >
                      <Label>{text("valueType")}</Label>
                      <Select.Trigger><Select.Value /><Select.Indicator><FontAwesomeIcon aria-hidden className="size-3" icon={faChevronDown} /></Select.Indicator></Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          <ListBox.Item id="string" textValue={text("string")}>{text("string")}<ListBox.ItemIndicator /></ListBox.Item>
                          <ListBox.Item id="binary" textValue={text("binary")}>{text("binary")}<ListBox.ItemIndicator /></ListBox.Item>
                          <ListBox.Item id="dword" textValue="DWORD">DWORD<ListBox.ItemIndicator /></ListBox.Item>
                          <ListBox.Item id="qword" textValue="QWORD">QWORD<ListBox.ItemIndicator /></ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                      {activeMode === "modify-value" && valueType === undefined
                        ? <Description>{text("unknownValueType")}</Description>
                        : null}
                    </Select>
                    {valueType === undefined || valueType === "string" || valueType === "binary" ? (
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="registry-value-draft">{text(valueType === undefined ? "valueData" : valueType === "binary" ? "hexadecimalBytes" : "stringValue")}</Label>
                        <TextArea
                          aria-label={text(valueType === undefined ? "valueData" : valueType === "binary" ? "hexadecimalBytes" : "stringValue")}
                          className="min-h-44 font-mono text-xs"
                          id="registry-value-draft"
                          spellCheck={false}
                          value={valueDraft}
                          variant="secondary"
                          onChange={(event) => setValueDraft(event.target.value)}
                        />
                      </div>
                    ) : (
                      <TextField value={valueDraft} variant="secondary" onChange={setValueDraft}>
                        <Label>{text(valueType === "dword" ? "unsigned32" : "unsigned64")}</Label>
                        <Input className="font-mono text-xs" inputMode="numeric" placeholder="0" />
                      </TextField>
                    )}
                    {validationError ? <p className="text-xs text-danger" role="alert">{validationError}</p> : null}
                  </>
                )}
                <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning-soft-foreground">
                  {text("reviewPlanDescription")}
                </p>
              </div>
            </Sheet.Body>
            <Sheet.Footer>
              <Button isDisabled={isLocked} size="sm" variant="secondary" onPress={onClose}>{text("cancel")}</Button>
              <Button isDisabled={!canReview || isLocked} isPending={isLocked} size="sm" variant="danger" onPress={() => void review()}>
                {text(activeMode === "create-key" ? "reviewCreateKey" : "reviewWriteValue")}
              </Button>
            </Sheet.Footer>
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Sheet>
  );
}

interface DestructiveActionState {
  plan: SessionDestructiveActionPlan | undefined;
  isPreparing: boolean;
  isExecuting: boolean;
  prepare: (input: PrepareSessionDestructiveActionInput) => Promise<void>;
  execute: () => Promise<void>;
  dismiss: () => void;
}

function useDestructiveAction(routeKey: string, onSucceeded?: () => void): DestructiveActionState {
  const { text } = useWorkbenchText();
  const [plan, setPlan] = useState<SessionDestructiveActionPlan>();
  const [isPreparing, setIsPreparing] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const prepareInFlightRef = useRef(false);
  const executeInFlightRef = useRef(false);
  const prepareSequenceRef = useRef(0);
  const executeSequenceRef = useRef(0);
  const isCurrent = useLatestIdentity(routeKey);
  const onSucceededRef = useRef(onSucceeded);
  onSucceededRef.current = onSucceeded;

  useEffect(() => {
    prepareSequenceRef.current += 1;
    executeSequenceRef.current += 1;
    prepareInFlightRef.current = false;
    executeInFlightRef.current = false;
    setPlan(undefined);
    setIsPreparing(false);
    setIsExecuting(false);
  }, [routeKey]);

  const prepare = useCallback(async (input: PrepareSessionDestructiveActionInput) => {
    if (prepareInFlightRef.current || executeInFlightRef.current) return;
    prepareInFlightRef.current = true;
    const expected = routeKey;
    const sequence = ++prepareSequenceRef.current;
    setIsPreparing(true);
    try {
      const result = await window.sliver.prepareSessionDestructiveAction(input);
      if (!isCurrent(expected) || sequence !== prepareSequenceRef.current) return;
      if (!result.ok || !result.value) throw new Error(result.error ?? text("actionReviewFailedFallback"));
      if (result.value.status === "canceled") {
        toast.info(text("actionCanceled"));
        return;
      }
      setPlan(result.value.plan);
    } catch (error) {
      if (isCurrent(expected) && sequence === prepareSequenceRef.current) {
        toast.danger(text("reviewActionFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (sequence === prepareSequenceRef.current) {
        prepareInFlightRef.current = false;
        if (isCurrent(expected)) setIsPreparing(false);
      }
    }
  }, [isCurrent, routeKey, text]);

  const execute = useCallback(async () => {
    if (!plan || executeInFlightRef.current || prepareInFlightRef.current) return;
    executeInFlightRef.current = true;
    const expected = routeKey;
    const sequence = ++executeSequenceRef.current;
    setIsExecuting(true);
    try {
      const result = await window.sliver.executeSessionDestructiveActionPlan({ token: plan.token });
      if (!isCurrent(expected) || sequence !== executeSequenceRef.current) return;
      if (!result.ok || !result.value) throw new Error(result.error ?? text("reviewedActionFailed"));
      announceDestructiveOutcome(result.value, text);
      if (result.value.status === "succeeded") onSucceededRef.current?.();
      setPlan(undefined);
    } catch (error) {
      if (isCurrent(expected) && sequence === executeSequenceRef.current) {
        toast.danger(text("actionFailed"), { description: errorMessage(error) });
      }
    } finally {
      if (sequence === executeSequenceRef.current) {
        executeInFlightRef.current = false;
        if (isCurrent(expected)) setIsExecuting(false);
      }
    }
  }, [isCurrent, plan, routeKey, text]);

  return {
    plan,
    isPreparing,
    isExecuting,
    prepare,
    execute,
    dismiss: () => {
      if (!executeInFlightRef.current) setPlan(undefined);
    },
  };
}

function DestructiveActionDialog({ action }: { action: DestructiveActionState }): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  const { plan } = action;
  return (
    <AlertDialog.Backdrop
      isOpen={plan !== undefined}
      onOpenChange={(open) => {
        if (!open) action.dismiss();
      }}
      variant="blur"
    >
      <AlertDialog.Container placement="center" size="sm">
        <AlertDialog.Dialog className="sm:max-w-[440px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="danger"><FontAwesomeIcon aria-hidden className="size-4" icon={faTriangleExclamation} /></AlertDialog.Icon>
            <AlertDialog.Heading>{plan ? destructiveActionTitle(plan.action, text) : text("reviewDestructiveAction")}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            {plan ? (
              <div className="space-y-3 text-sm">
                <div className="rounded-xl border border-separator bg-default px-3 py-2.5">
                  <p className="font-medium text-foreground">{plan.target.name || plan.target.hostname || text("activeSession")}</p>
                  <p className="mt-0.5 text-xs text-muted">{plan.target.hostname} · {plan.target.os}</p>
                  <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-separator pt-2 text-xs">
                    <dt className="text-muted">{text("backend")}</dt>
                    <dd className="min-w-0 truncate text-foreground" title={`${plan.target.backend.displayName} (${plan.target.backend.id})`}>
                      <span>{plan.target.backend.displayName}</span>{" "}
                      <span className="select-all font-mono text-[11px] text-muted">({plan.target.backend.id})</span>
                    </dd>
                    <dt className="text-muted">{text("session")}</dt>
                    <dd className="select-all truncate font-mono text-[11px] text-foreground" title={plan.target.sessionId}>{plan.target.sessionId}</dd>
                    <dt className="text-muted">{text("fingerprint")}</dt>
                    <dd className="select-all truncate font-mono text-[11px] text-foreground" title={plan.target.fingerprint}>{plan.target.fingerprint}</dd>
                  </dl>
                </div>
                <p className="leading-relaxed text-danger-soft-foreground">{plan.warning}</p>
                <ActionImpact action={plan.action} />
                <p className="select-all truncate font-mono text-[11px] text-muted" title={plan.payloadDigest}>
                  {text("planPayloadDigest", { digest: plan.payloadDigest })}
                </p>
                {plan.resource?.kind === "process" ? (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-default px-3 py-2 text-xs">
                    <dt className="text-muted">{text("executable")}</dt>
                    <dd className="truncate font-mono text-foreground">{plan.resource.executable || text("unknown")}</dd>
                    <dt className="text-muted">{text("owner")}</dt>
                    <dd className="truncate text-foreground">{plan.resource.owner || text("unknown")}</dd>
                    <dt className="text-muted">{text("parentPid")}</dt>
                    <dd className="font-mono text-foreground">{plan.resource.parentPid}</dd>
                    <dt className="text-muted">{text("architecture")}</dt>
                    <dd className="text-foreground">{plan.resource.architecture || text("unknown")}</dd>
                  </dl>
                ) : null}
                {plan.artifact ? (
                  <div className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground">
                    <p>{text("nativeFile", { name: plan.artifact.suggestedBasename, size: formatBytes(plan.artifact.size) })}</p>
                    <p className="mt-1 select-all truncate font-mono text-[11px]" title={plan.artifact.sha256}>SHA-256 {plan.artifact.sha256}</p>
                  </div>
                ) : null}
                <p className="text-xs leading-relaxed text-muted">
                  {text("planExpiry", { time: formatTime(plan.expiresAt, language) })}
                </p>
              </div>
            ) : null}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button isDisabled={action.isExecuting} size="sm" variant="tertiary" onPress={action.dismiss}>{text("cancel")}</Button>
            <Button isDisabled={action.isPreparing} isPending={action.isExecuting} size="sm" variant="danger" onPress={() => void action.execute()}>
              {text("confirmAction")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

function PanelShell({
  fill = false,
  scrollBody = false,
  icon,
  title,
  description,
  action,
  children,
}: {
  fill?: boolean;
  scrollBody?: boolean;
  icon: Parameters<typeof FontAwesomeIcon>[0]["icon"];
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const headingId = useId();
  return (
    <section className={`min-w-0 overflow-hidden rounded-2xl border border-separator bg-surface ${fill ? "flex h-full max-h-full min-h-0 flex-col" : ""}`} aria-labelledby={headingId}>
      <div className="flex shrink-0 flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="section-icon"><FontAwesomeIcon aria-hidden icon={icon} /></span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground" id={headingId}>{title}</h2>
            <p className="text-xs leading-relaxed text-muted">{description}</p>
          </div>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className={`border-t border-separator ${fill
        ? `min-h-0 flex-1 px-5 py-3 sm:px-6 ${scrollBody ? "overflow-y-auto overscroll-contain" : "overflow-hidden"}`
        : "p-5 sm:p-6"}`}>{children}</div>
    </section>
  );
}

function PanelLoading({ label }: { label: string }): React.JSX.Element {
  return (
    <div aria-busy="true" aria-live="polite" className="flex min-h-48 items-center justify-center gap-3 text-sm text-muted" role="status">
      <Spinner size="sm" /> <span>{label}…</span>
    </div>
  );
}

function PanelError({ message, onRetry }: { message: string; onRetry: () => void }): React.JSX.Element {
  const { text } = useWorkbenchText();
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-xl bg-danger-soft px-6 py-8 text-center" role="alert">
      <FontAwesomeIcon aria-hidden className="text-danger" icon={faTriangleExclamation} />
      <div>
        <p className="text-sm font-medium text-danger-soft-foreground">{text("sessionDataUnavailable")}</p>
        <p className="mt-1 max-w-xl text-xs leading-relaxed text-danger-soft-foreground/80">{message}</p>
      </div>
      <Button size="sm" variant="tertiary" onPress={onRetry}>{text("tryAgain")}</Button>
    </div>
  );
}

function PanelEmpty({
  icon,
  title,
  description,
}: {
  icon: Parameters<typeof FontAwesomeIcon>[0]["icon"];
  title: string;
  description: string;
}): React.JSX.Element {
  return (
    <EmptyState className="min-h-48 px-6 py-10" size="sm">
      <EmptyState.Header>
        <EmptyState.Media variant="icon"><FontAwesomeIcon aria-hidden icon={icon} /></EmptyState.Media>
        <EmptyState.Title>{title}</EmptyState.Title>
        <EmptyState.Description className="max-w-md">{description}</EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}

function PanelUnavailable({ title, description }: { title: string; description: string }): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-separator bg-surface p-5 sm:p-6">
      <PanelEmpty icon={faTriangleExclamation} title={title} description={description} />
    </div>
  );
}

function GridEmpty({ label }: { label: string }): React.JSX.Element {
  return <div className="flex min-h-40 items-center justify-center px-6 py-10 text-center text-sm text-muted">{label}</div>;
}

function BoundedNotice({ nextCursor, noun }: { nextCursor: string | undefined; noun: string }): React.JSX.Element {
  const { text } = useWorkbenchText();
  return (
    <p className="bg-warning-soft px-4 py-2 text-xs text-warning-soft-foreground" role="status">
      {text(nextCursor ? "boundedContinue" : "boundedTruncated", { noun })}
    </p>
  );
}

function InventoryCount({
  loaded,
  noun,
  page,
  query,
}: {
  loaded: number;
  noun: string;
  page: SessionPageSummary;
  query?: string;
}): React.JSX.Element {
  const { language, text } = useWorkbenchText();
  return (
    <p aria-live="polite" className="text-xs tabular-nums text-muted" role="status">
      {text("loadedCount", { loaded: new Intl.NumberFormat(language).format(loaded), total: new Intl.NumberFormat(language).format(page.total), noun, query: query ? text("matchingQuery", { query }) : "", bounded: page.truncated ? text("boundedSuffix") : "" })}
    </p>
  );
}

function RefreshButton({
  label,
  pending,
  disabled = false,
  onPress,
}: {
  label: string;
  pending: boolean;
  disabled?: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return <IconButton isDisabled={disabled} isPending={pending} label={label} icon={faRotate} onPress={onPress} />;
}

function IconButton({
  label,
  icon,
  danger = false,
  isDisabled = false,
  isPending = false,
  onPress,
}: {
  label: string;
  icon: Parameters<typeof FontAwesomeIcon>[0]["icon"];
  danger?: boolean;
  isDisabled?: boolean;
  isPending?: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip delay={250}>
      <Button
        aria-label={label}
        isIconOnly
        isDisabled={isDisabled}
        isPending={isPending}
        size="sm"
        variant={danger ? "danger-soft" : "ghost"}
        onPress={onPress}
      >
        <FontAwesomeIcon aria-hidden icon={icon} />
      </Button>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

function Detail({ label, value, mono = false }: { label: string; value: string; mono?: boolean }): React.JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium text-muted">{label}</dt>
      <dd className={`mt-1 break-words text-sm text-foreground ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  );
}

function Address({ value }: { value: SessionNetworkConnection["local"] }): React.JSX.Element {
  const { text } = useWorkbenchText();
  return <span className="font-mono text-xs text-muted">{value ? `${value.address}:${value.port}` : text("notReported")}</span>;
}

function ProcessDetail({ process, onClose }: { process: SessionProcess; onClose: () => void }): React.JSX.Element {
  const { text } = useWorkbenchText();
  return (
    <section className="session-process-details flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface" aria-labelledby="process-detail-heading">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-separator px-4 py-2">
        <p className="text-xs font-medium text-muted">{text("processDetails")}</p>
        <IconButton label={text("closeProcessDetails")} icon={faXmark} onPress={onClose} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-4">
        <h3 className="mb-2 break-words text-sm font-semibold text-foreground" id="process-detail-heading">{process.executable || text("processDetails")}</h3>
        <Chip size="sm" variant="soft">PID {process.pid}</Chip>
        <dl className="mt-5 grid grid-cols-2 gap-4">
          <Detail label={text("owner")} value={process.owner || text("notReported")} />
          <Detail label={text("parentPid")} value={String(process.parentPid)} mono />
          <Detail label={text("architecture")} value={process.architecture || text("notReported")} />
          <Detail label={text("sessionId")} value={process.sessionId === undefined ? text("notReported") : String(process.sessionId)} mono />
        </dl>
        <p className="mt-5 text-[11px] font-medium text-muted">{text("commandLine")}</p>
        <pre className="mt-1 whitespace-pre-wrap break-all rounded-lg bg-default p-3 font-mono text-xs text-foreground">
          {process.commandLine.length > 0 ? process.commandLine.join(" ") : text("notReported")}
        </pre>
      </div>
    </section>
  );
}

function ServiceDetail({ service }: { service: SessionService }): React.JSX.Element {
  const { text } = useWorkbenchText();
  return (
    <section className="rounded-xl border border-separator bg-default px-4 py-4" aria-labelledby="service-detail-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground" id="service-detail-heading">{service.displayName || service.name}</h3>
          <p className="mt-0.5 font-mono text-[11px] text-muted">{service.name}</p>
        </div>
        <ServiceStatus status={service.status} />
      </div>
      {service.description ? <p className="mt-3 text-sm leading-relaxed text-muted">{service.description}</p> : null}
      <dl className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <Detail label={text("account")} value={service.account || text("notReported")} />
        <Detail label={text("startupType")} value={serviceStartupTypeLabel(service.startupType, text)} />
        <Detail label={text("binaryPath")} value={service.binaryPath || text("notReported")} mono />
        <Detail label={text("message")} value={service.message || text("none")} />
      </dl>
    </section>
  );
}

function ServiceStatus({ status }: { status: number }): React.JSX.Element {
  const { text } = useWorkbenchText();
  const label = serviceStateLabel(status, text);
  const color = status === 4 ? "success" : status === 1 ? "default" : "warning";
  return <Chip color={color} size="sm" variant="soft">{label}</Chip>;
}

function serviceStateLabel(status: number, text: ReturnType<typeof useWorkbenchText>["text"]): string {
  return ({
    1: text("stopped"),
    2: text("starting"),
    3: text("stopping"),
    4: text("running"),
    5: text("continuing"),
    6: text("pausing"),
    7: text("paused"),
  } as const)[status as 1 | 2 | 3 | 4 | 5 | 6 | 7] ?? text("unknownNumber", { number: status });
}

function serviceStartupTypeLabel(startupType: number, text: ReturnType<typeof useWorkbenchText>["text"]): string {
  return ({
    0: text("boot"),
    1: text("system"),
    2: text("automatic"),
    3: text("manual"),
    4: text("disabled"),
  } as const)[startupType as 0 | 1 | 2 | 3 | 4] ?? text("unknownNumber", { number: startupType });
}

function serviceCanStart(status: number): boolean {
  return status === 1;
}

function serviceCanStop(status: number): boolean {
  return status === 4 || status === 7;
}

function ActionImpact({ action }: { action: PrepareSessionDestructiveActionInput }): React.JSX.Element {
  const { text } = useWorkbenchText();
  const details = destructiveActionDetails(action, text);
  return (
    <dl className="grid gap-2 rounded-xl border border-separator bg-default px-3 py-2.5 text-xs">
      {details.map(([label, value]) => (
        <div className="grid grid-cols-[100px_minmax(0,1fr)] gap-3" key={label}>
          <dt className="text-muted">{label}</dt>
          <dd className="max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

async function runWorkbench<T extends SessionWorkbenchInput>(
  input: T,
): Promise<SessionWorkbenchResultFor<T["operationId"]>> {
  const result = await window.sliver.runSessionWorkbench(input as SessionWorkbenchInput);
  if (!result.ok || !result.value) throw new Error(result.error ?? sessionWorkbenchText(activeWorkbenchLanguage(), "workbenchRequestFailed"));
  if (result.value.status === "outcome-unknown") {
    if (result.value.operationId !== input.operationId) {
      throw new Error(sessionWorkbenchText(activeWorkbenchLanguage(), "workbenchMismatchedOutcome"));
    }
    throw new SessionOutcomeUnknownError(result.value.message);
  }
  if (result.value.status === "failed") {
    if (result.value.operationId !== input.operationId) {
      throw new Error(sessionWorkbenchText(activeWorkbenchLanguage(), "workbenchMismatchedFailure"));
    }
    throw new SessionConfirmedFailureError(result.value.message);
  }
  if (result.value.result.operationId !== input.operationId) {
    throw new Error(sessionWorkbenchText(activeWorkbenchLanguage(), "workbenchMismatchedResult"));
  }
  return result.value.result.value as SessionWorkbenchResultFor<T["operationId"]>;
}

async function runDroppedUpload(
  file: File,
  input: SessionDroppedUploadInput,
): Promise<SessionWorkbenchResultFor<"session.filesystem.upload-open">> {
  const operationId = "session.filesystem.upload-open" as const;
  const result = await window.sliver.uploadDroppedSessionFile(file, input);
  if (!result.ok || !result.value) throw new Error(result.error ?? sessionWorkbenchText(activeWorkbenchLanguage(), "droppedUploadFailed"));
  if (result.value.status === "outcome-unknown") {
    if (result.value.operationId !== operationId) {
      throw new Error(sessionWorkbenchText(activeWorkbenchLanguage(), "droppedUploadMismatchedOutcome"));
    }
    throw new SessionOutcomeUnknownError(result.value.message);
  }
  if (result.value.status === "failed") {
    if (result.value.operationId !== operationId) {
      throw new Error(sessionWorkbenchText(activeWorkbenchLanguage(), "droppedUploadMismatchedFailure"));
    }
    throw new SessionConfirmedFailureError(result.value.message);
  }
  if (result.value.result.operationId !== operationId) {
    throw new Error(sessionWorkbenchText(activeWorkbenchLanguage(), "droppedUploadMismatchedResult"));
  }
  return result.value.result.value as SessionWorkbenchResultFor<typeof operationId>;
}

class SessionOutcomeUnknownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionOutcomeUnknownError";
  }
}

class SessionConfirmedFailureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionConfirmedFailureError";
  }
}

function notifyWorkbenchFailure(failedTitle: string, unknownTitle: string, error: unknown): void {
  if (error instanceof SessionOutcomeUnknownError) {
    toast.warning(unknownTitle, { description: error.message });
  } else {
    toast.danger(failedTitle, { description: errorMessage(error) });
  }
}

function useLatestIdentity(identity: string): (expected: string) => boolean {
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return useCallback((expected: string) => mountedRef.current && identityRef.current === expected, []);
}

function workspaceRouteKey(route: SessionWorkspacePanelContext["route"]): string {
  return `${route.backendEpoch}:${route.connectionIncarnation}:${route.sessionId}:${route.targetFingerprint}`;
}

function isNativeFileDropItem(value: unknown): value is NativeFileDropItem {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<NativeFileDropItem>;
  return candidate.kind === "file" && typeof candidate.getFile === "function";
}

function normalizedPlatform(os: string): string {
  const value = os.trim().toLocaleLowerCase();
  if (value.includes("windows")) return "windows";
  if (value.includes("darwin") || value.includes("mac")) return "darwin";
  if (value.includes("linux")) return "linux";
  return value;
}

function networkConnectionKey(connection: SessionNetworkConnection, index: number): string {
  return [connection.protocol, connection.local?.address, connection.local?.port, connection.remote?.address, connection.remote?.port, index].join(":");
}

function networkConnectionIdentity(connection: SessionNetworkConnection): string {
  return [
    connection.protocol,
    connection.state,
    connection.uid,
    connection.local?.address,
    connection.local?.port,
    connection.remote?.address,
    connection.remote?.port,
    connection.process?.pid,
  ].join(":");
}

function uniqueNetworkInterfaces(items: SessionNetworkInterface[]): SessionNetworkInterface[] {
  return [...new Map(items.map((item) => [`${item.index}:${item.name}`, item])).values()];
}

function uniqueNetworkConnections(items: SessionNetworkConnection[]): SessionNetworkConnection[] {
  return [...new Map(items.map((item) => [networkConnectionIdentity(item), item])).values()];
}

function uniqueProcesses(items: SessionProcess[]): SessionProcess[] {
  return [...new Map(items.map((item) => [item.pid, item])).values()];
}

function uniqueServices(items: SessionService[]): SessionService[] {
  return [...new Map(items.map((item) => [item.name, item])).values()];
}

function uniqueEnvironmentEntries(items: SessionEnvironmentEntry[]): SessionEnvironmentEntry[] {
  return [...new Map(items.map((item) => [item.name, item])).values()];
}

function normalizeFuzzyQuery(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

function fuzzyTokenMatches(value: string, token: string): boolean {
  if (value.includes(token)) return true;
  let offset = 0;
  for (const character of token) {
    const match = value.indexOf(character, offset);
    if (match < 0) return false;
    offset = match + character.length;
  }
  return true;
}

function fuzzyNetworkConnectionMatches(connection: SessionNetworkConnection, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  const searchableValues = [
    connection.protocol,
    connection.local ? `${connection.local.address}:${connection.local.port}` : "Not reported",
    connection.remote ? `${connection.remote.address}:${connection.remote.port}` : "Not reported",
    connection.state || "Unknown",
    connection.process ? `${connection.process.executable || "Process"} (${connection.process.pid})` : "Not reported",
  ].map(normalizeFuzzyQuery);
  return tokens.every((token) => searchableValues.some((value) => fuzzyTokenMatches(value, token)));
}

function fuzzyFilterEnvironmentEntries(
  items: readonly SessionEnvironmentEntry[],
  query: string,
  revealed: Readonly<Record<string, SessionEnvironmentRevealResult>>,
  now = Date.now(),
): SessionEnvironmentEntry[] {
  const tokens = normalizeFuzzyQuery(query).split(/\s+/u).filter(Boolean);
  if (tokens.length === 0) return [...items];

  return items.filter((entry) => {
    const searchableValues = [normalizeFuzzyQuery(entry.name)];
    if (!entry.redacted) {
      searchableValues.push(normalizeFuzzyQuery(entry.value));
    } else {
      const revealResult = revealed[entry.name];
      if (revealResult && Date.parse(revealResult.expiresAt) > now) {
        searchableValues.push(normalizeFuzzyQuery(revealResult.value));
      }
    }
    return tokens.every((token) => searchableValues.some((value) => fuzzyTokenMatches(value, token)));
  });
}

function orderProcessesAsTree(items: SessionProcess[]): SessionProcess[] {
  const byPid = new Map(items.map((item) => [item.pid, item]));
  const children = new Map<number, SessionProcess[]>();
  for (const item of items) {
    const siblings = children.get(item.parentPid) ?? [];
    siblings.push(item);
    children.set(item.parentPid, siblings);
  }
  const roots = items.filter((item) => item.parentPid === item.pid || !byPid.has(item.parentPid));
  const ordered: SessionProcess[] = [];
  const seen = new Set<number>();
  const visit = (item: SessionProcess) => {
    if (seen.has(item.pid)) return;
    seen.add(item.pid);
    ordered.push(item);
    for (const child of children.get(item.pid) ?? []) visit(child);
  };
  for (const root of roots) visit(root);
  for (const item of items) visit(item);
  return ordered;
}

function processTreeDepths(items: SessionProcess[]): Map<number, number> {
  const byPid = new Map(items.map((item) => [item.pid, item]));
  const depths = new Map<number, number>();
  const depthFor = (item: SessionProcess, trail = new Set<number>()): number => {
    const known = depths.get(item.pid);
    if (known !== undefined) return known;
    if (trail.has(item.pid) || item.parentPid === item.pid) return 0;
    const parent = byPid.get(item.parentPid);
    if (!parent) return 0;
    const nextTrail = new Set(trail);
    nextTrail.add(item.pid);
    const depth = Math.min(depthFor(parent, nextTrail) + 1, 32);
    depths.set(item.pid, depth);
    return depth;
  };
  for (const item of items) depths.set(item.pid, depthFor(item));
  return depths;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function combinedPageSummary(page: SessionPageSummary, loaded: number): SessionPageSummary {
  return {
    ...page,
    truncated: Boolean(page.nextCursor) || loaded < page.total,
  };
}

function mergePagedResult<T, R extends { items: T[]; page: SessionPageSummary }>(result: R, items: T[]): R {
  return {
    ...result,
    items,
    page: combinedPageSummary(result.page, items.length),
  };
}

function readRegistryValue(hive: SessionRegistryHive, path: string, key: string): Promise<SessionRegistryReadResult> {
  return runWorkbench({ operationId: "session.registry.read", hive, path, key });
}

function registryEntries(subkeys: string[], values: string[]): RegistryEntry[] {
  return [
    ...uniqueStrings(subkeys).map((name) => ({ id: `key:${name}`, kind: "key" as const, name })),
    ...uniqueStrings(values).map((name) => ({ id: `value:${name}`, kind: "value" as const, name })),
  ];
}

function registryWriteValueFromDraft(type: SessionRegistryWriteValue["type"], draft: string): SessionRegistryWriteValue | undefined {
  if (registryWriteValueDraftError(type, draft)) return undefined;
  switch (type) {
    case "string": return { type, value: draft };
    case "binary": return { type, hex: draft.toLocaleLowerCase() };
    case "dword": return { type, value: Number(draft) };
    case "qword": return { type, value: draft };
  }
}

function registryWriteValueDraftError(type: SessionRegistryWriteValue["type"], draft: string, language: ReturnType<typeof useApplicationLanguage> = "en"): string | undefined {
  const text = (key: SessionWorkbenchCopyKey) => sessionWorkbenchText(language, key);
  if (draft.includes("\0")) return text("registryNullInvalid");
  if (draft.length > 65_536) return text("registryLengthInvalid");
  if (type === "binary" && !/^(?:[0-9a-f]{2})*$/iu.test(draft)) return text("registryBinaryInvalid");
  if (type === "dword" && (!/^\d+$/u.test(draft) || Number(draft) > 0xffff_ffff)) return text("registryDwordInvalid");
  if (type === "qword") {
    if (!/^\d{1,20}$/u.test(draft)) return text("registryQwordInvalid");
    try {
      if (BigInt(draft) > 0xffff_ffff_ffff_ffffn) return text("registryQwordInvalid");
    } catch {
      return text("registryQwordInvalid");
    }
  }
  return undefined;
}

function registryLocation(hive: SessionRegistryHive, path: string): string {
  return path ? `${hive}\\${path}` : hive;
}

function registryValueTypeLabel(type: SessionRegistryWriteValue["type"], language: ReturnType<typeof useApplicationLanguage> = "en"): string {
  return ({ string: sessionWorkbenchText(language, "string"), binary: sessionWorkbenchText(language, "binary"), dword: "DWORD", qword: "QWORD" } as const)[type];
}

function registryReadValueTypeLabel(type: SessionRegistryReadResult["type"], language: ReturnType<typeof useApplicationLanguage> = "en"): string {
  return type === "unknown" ? sessionWorkbenchText(language, "unknown") : registryValueTypeLabel(type, language);
}

function RegistryReadValueData({
  emptyFallback = "",
  result,
}: {
  emptyFallback?: string;
  result: SessionRegistryReadResult;
}): React.JSX.Element {
  const { text } = useWorkbenchText();
  if (result.type === "string") {
    if (result.value === "") return <span className="italic text-muted">{text("empty")}</span>;
    return (
      <span data-registry-string-value>
        <span aria-hidden>&quot;</span>
        <span>{result.value}</span>
        <span aria-hidden>&quot;</span>
      </span>
    );
  }
  return <>{registryReadDisplayValue(result) || emptyFallback}</>;
}

function registryReadDisplayValue(result: SessionRegistryReadResult): string {
  if (result.type === "binary") return result.value.match(/.{1,2}/gu)?.join(" ") ?? "";
  if (result.type === "dword" && /^\d+$/u.test(result.value)) {
    return `0x${Number(result.value).toString(16).padStart(8, "0")} (${result.value})`;
  }
  if (result.type === "qword" && /^\d+$/u.test(result.value)) {
    return `0x${BigInt(result.value).toString(16).padStart(16, "0")} (${result.value})`;
  }
  return result.value;
}

function registryReviewValue(value: SessionRegistryWriteValue): string {
  const rendered = value.type === "binary" ? value.hex : String(value.value);
  const unit = value.type === "binary" ? `${rendered.length / 2} bytes` : `${rendered.length} characters`;
  return rendered.length <= 512 ? rendered : `${rendered.slice(0, 512)}…\n[Preview truncated; ${unit}. The complete value is bound by the plan payload digest.]`;
}

function uniqueFiles(files: SessionFileEntry[]): SessionFileEntry[] {
  return [...new Map(files.map((file) => [file.path, file])).values()];
}

function updateSessionFileTreeCache(
  current: SessionFileTreeCacheState,
  routeKey: string,
  listing: SessionDirectoryListing,
  windows: boolean,
  append: boolean,
): SessionFileTreeCacheState {
  const snapshots = new Map(current.routeKey === routeKey ? current.snapshots : []);
  const pathKey = sessionFileTreePathKey(listing.path, windows);
  const previous = snapshots.get(pathKey);
  const pageDirectories = listing.items.filter((file) => file.isDirectory);
  const directories = append && previous
    ? uniqueTreeDirectories([...previous.directories, ...pageDirectories], windows)
    : uniqueTreeDirectories(pageDirectories, windows);

  if (!append && previous) {
    const currentChildren = new Set(directories.map((directory) => sessionFileTreePathKey(directory.path, windows)));
    const removedChildren = new Set(previous.directories
      .map((directory) => sessionFileTreePathKey(directory.path, windows))
      .filter((key) => !currentChildren.has(key)));
    if (removedChildren.size > 0) {
      for (const [key, snapshot] of snapshots) {
        if (key === pathKey) continue;
        if (snapshot.breadcrumbs.some((crumb) => removedChildren.has(sessionFileTreePathKey(crumb.path, windows)))) {
          snapshots.delete(key);
        }
      }
    }
  }

  snapshots.set(pathKey, {
    path: listing.path,
    breadcrumbs: pathBreadcrumbs(listing.path, windows),
    directories,
  });
  return { routeKey, snapshots };
}

function uniqueTreeDirectories(files: readonly SessionFileEntry[], windows: boolean): SessionFileEntry[] {
  return [...new Map(files.map((file) => [sessionFileTreePathKey(file.path, windows), file])).values()];
}

function uniqueMounts(mounts: SessionMount[]): SessionMount[] {
  return [...new Map(mounts.map((mount) => [mountKey(mount), mount])).values()];
}

function uniqueMemoryFiles(files: SessionMemoryFile[]): SessionMemoryFile[] {
  return [...new Map(files.map((file) => [file.fd, file])).values()];
}

function mountKey(mount: SessionMount): string {
  return `${mount.mountPoint}:${mount.volumeName}:${mount.filesystem}`;
}

function boundedContext(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(100, Math.trunc(parsed)));
}

function isHexFileView(value: FileViewResult): value is SessionHexFileView {
  return "hex" in value;
}

function fileViewContent(value: FileViewResult): string {
  return isHexFileView(value) ? value.hex : value.content;
}

function fileViewIsEditable(value: FileViewResult): boolean {
  return value.truncated === false && typeof value.sha256 === "string" && /^[0-9a-f]{64}$/iu.test(value.sha256);
}

function editorDraftIsValid(value: FileViewResult, draft: string): boolean {
  if (!fileViewIsEditable(value)) return false;
  if (isHexFileView(value)) {
    return draft.length <= SESSION_EDITOR_MAX_BYTES * 2 && /^(?:[0-9a-f]{2})*$/iu.test(draft);
  }
  return new TextEncoder().encode(draft).byteLength <= SESSION_EDITOR_MAX_BYTES;
}

function joinRemotePath(parent: string, child: string, windows: boolean): string {
  const separator = windows ? "\\" : "/";
  return parent.endsWith("/") || parent.endsWith("\\") ? `${parent}${child}` : `${parent}${separator}${child}`;
}

export function pathBreadcrumbs(path: string, windows: boolean): Array<{ label: string; path: string }> {
  if (!path) return [];
  if (windows) {
    const normalized = path.replaceAll("/", "\\");
    if (normalized.startsWith("\\\\")) {
      const [server, share, ...parts] = normalized.slice(2).split("\\").filter(Boolean);
      if (server && share) {
        const root = `\\\\${server}\\${share}`;
        const crumbs = [{ label: root, path: root }];
        let current = root;
        for (const part of parts) {
          current = `${current}\\${part}`;
          crumbs.push({ label: part, path: current });
        }
        return crumbs;
      }
    }
    const parts = normalized.split("\\").filter(Boolean);
    const root = /^[A-Za-z]:$/u.test(parts[0] ?? "") ? `${parts.shift()}\\` : "\\";
    const crumbs = [{ label: root, path: root }];
    let current = root;
    for (const part of parts) {
      current = current.endsWith("\\") ? `${current}${part}` : `${current}\\${part}`;
      crumbs.push({ label: part, path: current });
    }
    return crumbs;
  }
  const parts = path.split("/").filter(Boolean);
  const crumbs = [{ label: "/", path: "/" }];
  let current = "";
  for (const part of parts) {
    current += `/${part}`;
    crumbs.push({ label: part, path: current });
  }
  return crumbs;
}

function normalizeRegistryPath(path: string): string {
  return path.trim().replaceAll("/", "\\").replaceAll(/^\\+|\\+$/gu, "");
}

function registryAddress(hive: SessionRegistryHive, path: string): string {
  return `Computer\\${REGISTRY_HIVE_LABELS[hive]}${path ? `\\${path}` : ""}`;
}

function parseRegistryAddress(address: string, currentHive: SessionRegistryHive): { hive: SessionRegistryHive; path: string } | undefined {
  const parts = normalizeRegistryPath(address).split("\\").filter(Boolean);
  const hasComputer = parts[0]?.toLowerCase() === "computer";
  if (hasComputer) parts.shift();
  const root = parts[0]?.toUpperCase();
  const hive = REGISTRY_HIVES.find((candidate) => candidate === root || REGISTRY_HIVE_LABELS[candidate] === root);
  if (hive) return { hive, path: parts.slice(1).join("\\") };
  if (hasComputer || root?.startsWith("HKEY_") || root?.startsWith("HK")) return undefined;
  return { hive: currentHive, path: parts.join("\\") };
}

function destructiveActionTitle(action: PrepareSessionDestructiveActionInput, text: ReturnType<typeof useWorkbenchText>["text"]): string {
  switch (action.actionId) {
    case "session.filesystem.rm": return text("deleteRemoteItemQuestion");
    case "session.filesystem.cp": return text("copyRemoteItemQuestion");
    case "session.filesystem.mv": return text("moveRemoteItemQuestion");
    case "session.filesystem.chmod-recursive": return text("recursivePermissionsQuestion");
    case "session.filesystem.chown-recursive": return text("recursiveOwnerQuestion");
    case "session.filesystem.memfiles.rm": return text("removeMemoryFileQuestion");
    case "session.process.terminate": return text("terminateProcessQuestion", { pid: action.pid });
    case "session.service.stop": return text("stopServiceQuestion", { name: action.name });
    case "session.filesystem.upload-overwrite": return text("overwriteRemoteFileQuestion");
    case "session.filesystem.edit-text-overwrite":
    case "session.filesystem.patch-hex": return text("saveRemoteChangesQuestion");
    case "session.registry.write": return text("writeRegistryValueQuestion");
    case "session.registry.create-key": return text("createRegistryKeyQuestion");
    case "session.registry.delete-key": return text("deleteRegistryKeyQuestion");
    default: return text("runDestructiveQuestion");
  }
}

function destructiveActionDetails(action: PrepareSessionDestructiveActionInput, text: ReturnType<typeof useWorkbenchText>["text"]): Array<[string, string]> {
  switch (action.actionId) {
    case "session.filesystem.rm": return [[text("path"), action.path], [text("recursive"), text(action.recursive ? "yes" : "no")]];
    case "session.process.terminate": return [["PID", String(action.pid)], [text("force"), text(action.force ? "yes" : "no")]];
    case "session.service.stop": return [[text("service"), action.name]];
    case "session.filesystem.cp":
    case "session.filesystem.mv": return [[text("source"), action.source], [text("destination"), action.destination]];
    case "session.filesystem.chmod-recursive": return [[text("path"), action.path], [text("mode"), action.fileMode]];
    case "session.filesystem.chown-recursive": return [[text("path"), action.path], [text("owner"), `${action.uid}:${action.gid}`]];
    case "session.filesystem.memfiles.rm": return [[text("descriptor"), action.fd]];
    case "session.filesystem.upload-overwrite": return [[text("remotePath"), action.remotePath]];
    case "session.filesystem.edit-text-overwrite": return [[text("remotePath"), action.remotePath], [text("expectedSha256"), action.expectedSha256]];
    case "session.filesystem.patch-hex": return [[text("remotePath"), action.remotePath], [text("expectedSha256"), action.expectedSha256]];
    case "session.registry.write": return [
      [text("registryLocation"), registryLocation(action.hive, action.path)],
      [text("valueName"), action.key || text("defaultValue")],
      [text("valueType"), action.value.type === "string" ? text("string") : action.value.type === "binary" ? text("binary") : action.value.type.toUpperCase()],
      [text(action.value.type === "binary" ? "hexBytesLabel" : "exactValue"), registryReviewValue(action.value)],
    ];
    case "session.registry.create-key":
    case "session.registry.delete-key": return [[text("registryLocation"), registryLocation(action.hive, action.path)], [text("key"), action.key]];
  }
}

function announceDestructiveOutcome(outcome: SessionDestructiveActionOutcome, text: ReturnType<typeof useWorkbenchText>["text"]): void {
  if (outcome.status === "succeeded") toast.success(text("actionComplete"), { description: outcome.message });
  else if (outcome.status === "outcome-unknown") toast.warning(text("actionOutcomeUnknown"), { description: outcome.message });
  else toast.danger(text("actionDidNotComplete"), { description: outcome.message });
}

function formatDate(value: string, language: ApplicationLanguage = activeWorkbenchLanguage()): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(language);
}

function formatTime(value: string, language: ApplicationLanguage = activeWorkbenchLanguage()): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString(language);
}

function formatDuration(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return sessionWorkbenchText(activeWorkbenchLanguage(), "notReported");
  if (milliseconds < 1_000) return `${milliseconds} ms`;
  if (milliseconds < 60_000) return `${Math.round(milliseconds / 1_000)} s`;
  if (milliseconds < 3_600_000) return `${Math.round(milliseconds / 60_000)} min`;
  return `${Math.round(milliseconds / 3_600_000)} hr`;
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return sessionWorkbenchText(activeWorkbenchLanguage(), "unknownSize");
  const units = ["B", "KB", "MB", "GB"];
  let amount = value;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024;
    index += 1;
  }
  return `${amount >= 10 || index === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[index]}`;
}

function formatByteString(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? formatBytes(parsed) : value || sessionWorkbenchText(activeWorkbenchLanguage(), "unknown");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
