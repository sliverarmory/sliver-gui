import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Key } from "react-aria-components";
import {
  Breadcrumbs,
  Button,
  Chip,
  Description,
  Dropdown,
  Label,
  Modal,
  SearchField,
  Switch,
  Tooltip,
  toast,
} from "@heroui/react";
import { DataGrid } from "@heroui-pro/react/data-grid";
import type { DataGridColumn } from "@heroui-pro/react/data-grid";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { ScrollShadow } from "@heroui/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowLeft,
  faArrowRight,
  faBan,
  faBolt,
  faBroom,
  faChevronDown,
  faChevronRight,
  faCircleInfo,
  faCircleNotch,
  faClockRotateLeft,
  faCodeBranch,
  faComputer,
  faFileCode,
  faList,
  faListCheck,
  faMagnifyingGlass,
  faPen,
  faPlay,
  faRotate,
  faSatellite,
  faSkullCrossbones,
  faStop,
  faTerminal,
  faTrash,
  faTriangleExclamation,
  faUpRightFromSquare,
  faUserGroup,
  faWrench,
} from "@fortawesome/free-solid-svg-icons";

import type { PageSummary, SliverSnapshot } from "../../../shared/contracts";
import type {
  BeaconSummary,
  DestructiveTargetActionId,
  SessionSummary,
  TargetActionExecutionResult,
  TargetActionPlan,
  TargetCapabilityId,
  TargetMode,
  TargetRef,
  TargetSummary,
} from "../../../shared/target-contracts";
import {
  MAX_TARGET_CATALOG_QUERY_LENGTH,
  normalizeTargetCatalogQuery,
} from "../../../shared/target-contracts";
import type {
  BeaconTaskDetail,
  BeaconTaskState,
  BeaconTaskSummary,
  OperationDisposition,
  OperationRecordId,
  TargetOperationId,
  TargetOperationInput,
  TargetOperationRecord,
} from "../../../shared/operation-contracts";
import { AreaField, Field } from "../components/FormControls";
import { useApplicationContextMenuScope } from "../components/ApplicationContextMenu";
import { RenameSessionModal } from "../components/RenameSessionModal";
import { ResponsiveTargetStatus } from "../components/ResponsiveTargetStatus";
import { sessionContextMenuActions, type SessionContextActionId } from "../components/session-context-menu-actions";
import {
  beaconCheckinTiming,
  beaconTaskCountLabel,
  capabilityFor,
  filterTargets,
  formatDuration,
  formatTimestamp,
  isOperationCancelable,
  operationLabel,
  operationStateColor,
  operationStateLabel,
  targetRowKey,
  targetStatus,
  targetTimingLabel,
  taskStateColor,
} from "./target-page-model";
import type { TargetModeFilter } from "./target-page-model";
import { BeaconInteractionWorkspace } from "./BeaconInteractionWorkspace";
import { BeaconWorkspaceHeader } from "./BeaconWorkspaceHeader";
import { getBeaconTaskPresentation } from "./beacon-task-presentation";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { TARGETS_COPY, type TargetsCopy } from "../i18n/targets-copy";
import { formatMessage } from "../i18n/messages";

export interface TargetsPageProps {
  mode: TargetMode;
  snapshot: SliverSnapshot;
  onSnapshot: (snapshot: SliverSnapshot) => void;
  onOpenSession?: (session: SessionSummary, target: TargetRef) => void;
  onOpenBeacon?: (beacon: BeaconSummary, target: TargetRef) => void;
  onBack?: () => void;
  presentation?: "catalog" | "dedicated";
  expectedTarget?: TargetRef;
}

type OperationDraft = {
  operationId: TargetOperationId;
  name: string;
  value: string;
  reconnectIntervalSeconds: string;
  intervalSeconds: string;
  jitterSeconds: string;
  delaySeconds: string;
};

interface TargetInventoryState {
  identity: string;
  sessions: TargetSummary[];
  beacons: TargetSummary[];
  refs: Record<string, TargetRef>;
  sessionPage: PageSummary;
  beaconPage: PageSummary;
}

interface TargetSearchState extends TargetInventoryState {
  contextIdentity: string;
}

interface SelectedTargetIdentity {
  ref: TargetRef;
  backendIncarnation: string;
}

interface BeaconSwitchOption {
  summary: BeaconSummary;
  ref: TargetRef;
}

interface BeaconMenuModel {
  options: BeaconSwitchOption[];
  total: number;
  isTruncated: boolean;
}

const DEFAULT_OPERATION_DRAFT: OperationDraft = {
  operationId: "target.ping",
  name: "",
  value: "",
  reconnectIntervalSeconds: "",
  intervalSeconds: "",
  jitterSeconds: "",
  delaySeconds: "0",
};

const OPERATION_CAPABILITIES: Readonly<Record<TargetOperationId, TargetCapabilityId>> = {
  "target.ping": "target.ping",
  "target.rename": "target.rename",
  "target.env-set": "target.environment.write",
  "target.env-unset": "target.environment.write",
  "beacon.reconfigure": "beacon.reconfigure",
  "beacon.open-session": "beacon.open-session",
  "beacon.filesystem.pwd": "target.task.execute",
  "beacon.filesystem.ls": "target.task.execute",
  "beacon.process.list": "target.task.execute",
  "beacon.network.interfaces": "target.task.execute",
  "beacon.environment.list": "target.task.execute",
  "beacon.identity.whoami": "target.task.execute",
  "beacon.network.netstat": "target.task.execute",
  "beacon.filesystem.mount": "target.task.execute",
  "beacon.filesystem.memfiles": "target.task.execute",
  "beacon.filesystem.cat": "target.task.execute",
  "beacon.filesystem.head": "target.task.execute",
  "beacon.filesystem.tail": "target.task.execute",
  "beacon.filesystem.grep": "target.task.execute",
  "beacon.registry.read": "target.task.execute",
  "beacon.registry.list-subkeys": "target.task.execute",
  "beacon.registry.list-values": "target.task.execute",
  "beacon.registry.write": "target.task.execute",
  "beacon.registry.create": "target.task.execute",
  "beacon.registry.delete": "target.task.execute",
  "beacon.service.list": "target.task.execute",
  "beacon.service.info": "target.task.execute",
  "beacon.service.start": "target.task.execute",
  "beacon.service.stop": "target.task.execute",
};

export function TargetsPage({
  mode,
  snapshot,
  onSnapshot,
  onOpenSession,
  onOpenBeacon,
  onBack,
  presentation = "catalog",
  expectedTarget,
}: TargetsPageProps): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const number = useMemo(() => new Intl.NumberFormat(language), [language]);
  const [query, setQuery] = useState("");
  const [checkinNow, setCheckinNow] = useState(Date.now);
  const [isSelecting, setIsSelecting] = useState(false);
  const [isChangingWatch, setIsChangingWatch] = useState(false);
  const [isOpeningInteractionWindow, setIsOpeningInteractionWindow] = useState(false);
  const [operations, setOperations] = useState<TargetOperationRecord[]>([]);
  const [operationsPage, setOperationsPage] = useState<PageSummary>();
  const [operationsError, setOperationsError] = useState<string>();
  const [isLoadingMoreOperations, setIsLoadingMoreOperations] = useState(false);
  const [selectedOperation, setSelectedOperation] = useState<TargetOperationRecord>();
  const [tasks, setTasks] = useState<BeaconTaskSummary[]>([]);
  const [tasksPage, setTasksPage] = useState<PageSummary>();
  const [tasksError, setTasksError] = useState<string>();
  const [isLoadingTasks, setIsLoadingTasks] = useState(false);
  const [isLoadingMoreTasks, setIsLoadingMoreTasks] = useState(false);
  const [selectedTask, setSelectedTask] = useState<BeaconTaskDetail>();
  const [tasksIdentity, setTasksIdentity] = useState<string>();
  const [selectedTaskIdentity, setSelectedTaskIdentity] = useState<string>();
  const [reviewPlan, setReviewPlan] = useState<TargetActionPlan>();
  const [actionResult, setActionResult] = useState<TargetActionExecutionResult>();
  const [isPreparingAction, setIsPreparingAction] = useState(false);
  const [isExecutingAction, setIsExecutingAction] = useState(false);
  const [renameSessionTarget, setRenameSessionTarget] = useState<SelectedTargetIdentity>();
  const backendIncarnation = targetBackendIncarnation(snapshot);
  const targetInventoryIdentity = targetCatalogIdentity(snapshot, mode);
  const normalizedTargetQuery = normalizeTargetCatalogQuery(query);
  const targetSearchContextIdentity = `${backendIncarnation}\0${mode}\0${normalizedTargetQuery}`;
  const targetSearchIdentity = `${targetSearchContextIdentity}\0${targetInventoryIdentity}`;
  const seededTargetInventory = useMemo(() => seedTargetInventory(snapshot, mode), [targetInventoryIdentity]);
  const [targetInventory, setTargetInventory] = useState<TargetInventoryState>(seededTargetInventory);
  const [targetSearch, setTargetSearch] = useState<TargetSearchState>();
  const [targetSearchError, setTargetSearchError] = useState<string>();
  const [loadingTargetModes, setLoadingTargetModes] = useState<ReadonlySet<TargetMode>>(new Set());
  const [searchingTargetModes, setSearchingTargetModes] = useState<ReadonlySet<TargetMode>>(new Set());
  const operationsRequestSequence = useRef(0);
  const tasksRequestSequence = useRef(0);
  const targetInventoryPageRequestSequence = useRef<Record<TargetMode, number>>({ session: 0, beacon: 0 });
  const targetSearchPageRequestSequence = useRef<Record<TargetMode, number>>({ session: 0, beacon: 0 });
  const operationDetailRequestSequence = useRef(0);
  const taskDetailRequestSequence = useRef(0);
  const targetSelectionRequestSequence = useRef(0);
  const selectedOperationIncarnationRef = useRef<string | undefined>(undefined);
  const selectedTaskIncarnationRef = useRef<string | undefined>(undefined);
  const targetInventoryIdentityRef = useRef(targetInventoryIdentity);
  targetInventoryIdentityRef.current = targetInventoryIdentity;
  const targetSearchIdentityRef = useRef(targetSearchIdentity);
  targetSearchIdentityRef.current = targetSearchIdentity;

  const searchResultsAreCurrent = targetSearch?.identity === targetSearchIdentity;
  const targetSearchIsStale = Boolean(normalizedTargetQuery) && !searchResultsAreCurrent;
  const currentTargetInventory = targetInventory.identity === targetInventoryIdentity
    ? targetInventory
    : seededTargetInventory;
  const presentedTargetInventory = useMemo(
    () => normalizedTargetQuery
      ? targetSearch?.contextIdentity === targetSearchContextIdentity
        ? searchResultsAreCurrent ? targetSearch : { ...targetSearch, refs: {} }
        : emptyTargetInventory(targetSearchIdentity)
      : currentTargetInventory,
    [currentTargetInventory, normalizedTargetQuery, searchResultsAreCurrent, targetSearch, targetSearchContextIdentity, targetSearchIdentity],
  );
  const relevantSearchModes = targetModesForFilter(mode);
  const isSearchingTargets = Boolean(normalizedTargetQuery) && (
    !searchResultsAreCurrent ||
    relevantSearchModes.some((targetMode) => searchingTargetModes.has(targetMode))
  );

  const allTargets = useMemo<TargetSummary[]>(
    () => mode === "session" ? presentedTargetInventory.sessions : presentedTargetInventory.beacons,
    [mode, presentedTargetInventory.beacons, presentedTargetInventory.sessions],
  );
  const filteredTargets = useMemo(
    () => filterTargets(allTargets, mode, query),
    [allTargets, mode, query],
  );
  const active = snapshot.targetContext.activeTargetSummary?.mode === mode
    ? snapshot.targetContext.activeTargetSummary
    : null;
  const activeRef = snapshot.targetContext.activeTarget?.mode === mode
    ? snapshot.targetContext.activeTarget
    : null;
  const beaconMenu = useMemo(() => buildBeaconMenu(snapshot), [snapshot]);
  const backendEpochRef = useRef(snapshot.connection.epoch);
  backendEpochRef.current = snapshot.connection.epoch;
  const activeIdentity = targetRefIdentity(activeRef);
  const activeIdentityRef = useRef(activeIdentity);
  activeIdentityRef.current = activeIdentity;
  const selectedOperationIdRef = useRef(selectedOperation?.requestId);
  selectedOperationIdRef.current = selectedOperation?.requestId;
  const selectedTaskIdRef = useRef(selectedTask?.taskId);
  selectedTaskIdRef.current = selectedTask?.taskId;
  const backendIncarnationRef = useRef(backendIncarnation);
  backendIncarnationRef.current = backendIncarnation;
  const renameSessionIsCurrent = presentation === "catalog" &&
    mode === "session" &&
    snapshot.targetContext.status === "selected" &&
    active?.mode === "session" &&
    activeRef?.mode === "session" &&
    active.id === activeRef.id &&
    renameSessionTarget?.backendIncarnation === backendIncarnation &&
    targetRefIdentity(renameSessionTarget.ref) === activeIdentity;
  const taskReadCapability = capabilityFor(snapshot.targetContext.capabilities, "beacon.tasks.read");
  const dedicatedTargetIsCurrent = presentation !== "dedicated" || (
    mode === "beacon" &&
    expectedTarget?.mode === "beacon" &&
    snapshot.connection.epoch === expectedTarget.backendEpoch &&
    targetRefIdentity(expectedTarget) === activeIdentity &&
    active?.mode === "beacon" &&
    active.id === expectedTarget.id
  );
  const selectedKeys = active ? new Set([targetRowKey(active)]) : new Set<string>();
  const pageLabel = mode === "session" ? copy.sessions : copy.beacons;
  const pageLabelLower = mode === "session" ? copy.sessionsLower : copy.beaconsLower;
  const pageIcon = mode === "session" ? faComputer : faSatellite;
  const pageTotal = mode === "session" ? currentTargetInventory.sessionPage.total : currentTargetInventory.beaconPage.total;
  const hasVisibleBeaconTiming = mode === "beacon" && (
    presentation === "catalog"
      ? filteredTargets.length > 0
      : dedicatedTargetIsCurrent && active?.mode === "beacon"
  );

  useEffect(() => {
    if (!hasVisibleBeaconTiming) return;
    setCheckinNow(Date.now());
    const timer = window.setInterval(() => setCheckinNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [hasVisibleBeaconTiming]);

  useEffect(() => () => {
    targetSelectionRequestSequence.current += 1;
  }, []);

  const mergeOperation = useCallback((operation: TargetOperationRecord) => {
    if (operation.backend.epoch !== backendEpochRef.current) return;
    setOperations((current) => {
      const previous = current.find((item) => item.requestId === operation.requestId);
      if (previous && !shouldReplaceOperationRecord(previous, operation)) return current;
      const next = current.filter((item) => item.requestId !== operation.requestId);
      next.unshift(operation);
      return next.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    });
    setSelectedOperation((current) => current?.requestId === operation.requestId &&
      shouldReplaceOperationRecord(current, operation) ? operation : current);
  }, []);

  const loadMoreTargets = useCallback(async (targetMode: TargetMode, cursor: string) => {
    const expectedIdentity = targetInventoryIdentityRef.current;
    const requestSequence = ++targetInventoryPageRequestSequence.current[targetMode];
    setLoadingTargetModes((current) => new Set(current).add(targetMode));
    try {
      const result = await window.sliver.listTargets({ mode: targetMode, cursor, limit: 100 });
      if (
        requestSequence !== targetInventoryPageRequestSequence.current[targetMode] ||
        expectedIdentity !== targetInventoryIdentityRef.current
      ) return;
      if (!result.ok || !result.value) {
        toast.danger(formatMessage(copy.loadMoreTargetsFailed, { targets: targetMode === "session" ? copy.sessionsLower : copy.beaconsLower }), { description: result.error });
        return;
      }
      setTargetInventory((current) => {
        if (current.identity !== expectedIdentity) return current;
        const nextRefs = { ...current.refs };
        for (const entry of result.value.items) nextRefs[targetRowKey(entry.target)] = entry.ref;
        const appended = appendUnique(
          targetMode === "session" ? current.sessions : current.beacons,
          result.value.items.map((entry) => entry.target),
          targetRowKey,
        );
        return targetMode === "session"
          ? { ...current, sessions: appended, refs: nextRefs, sessionPage: result.value.page }
          : { ...current, beacons: appended, refs: nextRefs, beaconPage: result.value.page };
      });
    } catch (error) {
      if (
        requestSequence === targetInventoryPageRequestSequence.current[targetMode] &&
        expectedIdentity === targetInventoryIdentityRef.current
      ) {
        toast.danger(formatMessage(copy.loadMoreTargetsFailed, { targets: targetMode === "session" ? copy.sessionsLower : copy.beaconsLower }), { description: errorMessage(error) });
      }
    } finally {
      if (
        requestSequence === targetInventoryPageRequestSequence.current[targetMode] &&
        expectedIdentity === targetInventoryIdentityRef.current
      ) {
        setLoadingTargetModes((current) => {
          const next = new Set(current);
          next.delete(targetMode);
          return next;
        });
      }
    }
  }, [copy]);

  const loadMoreSearchTargets = useCallback(async (
    targetMode: TargetMode,
    cursor: string,
    searchIdentity: string,
    searchQuery: string,
  ) => {
    const requestSequence = ++targetSearchPageRequestSequence.current[targetMode];
    setSearchingTargetModes((current) => new Set(current).add(targetMode));
    try {
      const result = await window.sliver.listTargets({
        mode: targetMode,
        cursor,
        limit: 100,
        query: searchQuery,
      });
      if (
        requestSequence !== targetSearchPageRequestSequence.current[targetMode] ||
        searchIdentity !== targetSearchIdentityRef.current
      ) return;
      if (!result.ok || !result.value) {
        setTargetSearchError(result.error ?? formatMessage(copy.loadSearchFailed, { targets: targetMode === "session" ? copy.sessionsLower : copy.beaconsLower }));
        return;
      }
      setTargetSearch((current) => {
        if (current?.identity !== searchIdentity) return current;
        const nextRefs = { ...current.refs };
        for (const entry of result.value.items) nextRefs[targetRowKey(entry.target)] = entry.ref;
        const appended = appendUnique(
          targetMode === "session" ? current.sessions : current.beacons,
          result.value.items.map((entry) => entry.target),
          targetRowKey,
        );
        return targetMode === "session"
          ? { ...current, sessions: appended, refs: nextRefs, sessionPage: result.value.page }
          : { ...current, beacons: appended, refs: nextRefs, beaconPage: result.value.page };
      });
      setTargetSearchError(undefined);
    } catch (error) {
      if (
        requestSequence === targetSearchPageRequestSequence.current[targetMode] &&
        searchIdentity === targetSearchIdentityRef.current
      ) setTargetSearchError(errorMessage(error));
    } finally {
      if (
        requestSequence === targetSearchPageRequestSequence.current[targetMode] &&
        searchIdentity === targetSearchIdentityRef.current
      ) {
        setSearchingTargetModes((current) => {
          const next = new Set(current);
          next.delete(targetMode);
          return next;
        });
      }
    }
  }, [copy]);

  const loadOperations = useCallback(async (cursor?: string) => {
    const append = cursor !== undefined;
    const expectedIncarnation = backendIncarnationRef.current;
    const requestSequence = ++operationsRequestSequence.current;
    if (append) {
      setIsLoadingMoreOperations(true);
    } else {
      setIsLoadingMoreOperations(false);
    }
    try {
      const result = await window.sliver.listTargetOperations({
        limit: 100,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (
        requestSequence !== operationsRequestSequence.current ||
        expectedIncarnation !== backendIncarnationRef.current
      ) return;
      if (!result.ok || !result.value) {
        if (!append) {
          setOperations([]);
          setOperationsPage(undefined);
        }
        setOperationsError(result.error ?? copy.operationHistoryUnavailable);
        return;
      }
      setOperations((current) => append
        ? appendUnique(current, result.value.items, (operation) => operation.requestId)
        : result.value.items);
      setOperationsPage(result.value.page);
      setOperationsError(undefined);
    } catch (error) {
      if (
        requestSequence !== operationsRequestSequence.current ||
        expectedIncarnation !== backendIncarnationRef.current
      ) return;
      if (!append) {
        setOperations([]);
        setOperationsPage(undefined);
      }
      setOperationsError(errorMessage(error));
    } finally {
      if (
        requestSequence === operationsRequestSequence.current &&
        expectedIncarnation === backendIncarnationRef.current
      ) {
        if (append) setIsLoadingMoreOperations(false);
      }
    }
  }, [copy]);

  const loadTasks = useCallback(async (cursor?: string) => {
    const append = cursor !== undefined;
    const expectedIncarnation = backendIncarnationRef.current;
    const expectedTargetIdentity = activeIdentity;
    const requestSequence = ++tasksRequestSequence.current;
    if (active?.mode !== "beacon" || !dedicatedTargetIsCurrent) {
      setTasks([]);
      setTasksPage(undefined);
      setTasksError(undefined);
      setIsLoadingTasks(false);
      setIsLoadingMoreTasks(false);
      return;
    }
    if (!taskReadCapability?.available) {
      setTasks([]);
      setTasksPage(undefined);
      setTasksError(taskReadCapability?.reason?.message ?? copy.taskInventoryUnavailable);
      setIsLoadingTasks(false);
      setIsLoadingMoreTasks(false);
      return;
    }
    if (append) {
      setIsLoadingTasks(false);
      setIsLoadingMoreTasks(true);
    } else {
      setIsLoadingMoreTasks(false);
      setIsLoadingTasks(true);
    }
    try {
      const result = await window.sliver.listBeaconTasks({
        limit: 100,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (
        requestSequence !== tasksRequestSequence.current ||
        expectedIncarnation !== backendIncarnationRef.current ||
        expectedTargetIdentity !== activeIdentityRef.current
      ) return;
      if (!result.ok || !result.value) {
        if (!append) {
          setTasks([]);
          setTasksPage(undefined);
        }
        setTasksError(result.error ?? copy.tasksUnavailable);
        return;
      }
      setTasksIdentity(`${expectedIncarnation}:${expectedTargetIdentity}`);
      setTasks((current) => append
        ? appendUnique(current, result.value.items, (task) => task.taskId)
        : result.value.items);
      setTasksPage(result.value.page);
      setTasksError(undefined);
    } catch (error) {
      if (
        requestSequence !== tasksRequestSequence.current ||
        expectedIncarnation !== backendIncarnationRef.current ||
        expectedTargetIdentity !== activeIdentityRef.current
      ) return;
      if (!append) {
        setTasks([]);
        setTasksPage(undefined);
      }
      setTasksError(errorMessage(error));
    } finally {
      if (
        requestSequence === tasksRequestSequence.current &&
        expectedIncarnation === backendIncarnationRef.current &&
        expectedTargetIdentity === activeIdentityRef.current
      ) {
        if (append) setIsLoadingMoreTasks(false);
        else setIsLoadingTasks(false);
      }
    }
  }, [active?.id, active?.mode, activeIdentity, copy, dedicatedTargetIsCurrent, taskReadCapability?.available, taskReadCapability?.reason?.message]);

  const selectTaskDetail = useCallback(async (task: BeaconTaskSummary): Promise<boolean | undefined> => {
    const expectedTargetIdentity = activeIdentityRef.current;
    const expectedIncarnation = backendIncarnationRef.current;
    const requestSequence = ++taskDetailRequestSequence.current;
    if (selectedTaskIdRef.current !== task.taskId) {
      selectedTaskIdRef.current = task.taskId;
      setSelectedTask(undefined);
      selectedTaskIncarnationRef.current = undefined;
      setSelectedTaskIdentity(undefined);
    }
    return openTaskDetail(
      task,
      (detail) => {
        selectedTaskIncarnationRef.current = expectedIncarnation;
        setSelectedTaskIdentity(expectedTargetIdentity);
        setSelectedTask(detail);
      },
      () => expectedTargetIdentity !== undefined &&
        expectedIncarnation === backendIncarnationRef.current &&
        expectedTargetIdentity === activeIdentityRef.current &&
        requestSequence === taskDetailRequestSequence.current,
      copy,
    );
  }, [copy]);

  const cancelSelectedTask = useCallback(async (task: BeaconTaskDetail): Promise<BeaconTaskDetail | undefined> => {
    const expectedTargetIdentity = activeIdentityRef.current;
    const expectedIncarnation = backendIncarnationRef.current;
    try {
      const result = await window.sliver.cancelBeaconTask({ taskId: task.taskId });
      if (
        expectedTargetIdentity === undefined ||
        expectedIncarnation !== backendIncarnationRef.current ||
        expectedTargetIdentity !== activeIdentityRef.current ||
        (presentation !== "dedicated" && selectedTaskIdRef.current !== task.taskId)
      ) return;
      if (!result.ok || !result.value) {
        toast.danger(copy.cancelTaskFailed, { description: result.error });
        return;
      }
      const updated = { ...task, ...result.value };
      if (presentation !== "dedicated") setSelectedTask(updated);
      setTasks((current) => current.map((item) => item.taskId === task.taskId ? updated : item));
      return updated;
    } catch (error) {
      if (
        expectedIncarnation === backendIncarnationRef.current &&
        expectedTargetIdentity === activeIdentityRef.current &&
        (presentation === "dedicated" || selectedTaskIdRef.current === task.taskId)
      ) toast.danger(copy.cancelTaskFailed, { description: errorMessage(error) });
    }
    return undefined;
  }, [copy, presentation]);

  useEffect(() => {
    targetInventoryPageRequestSequence.current.session += 1;
    targetInventoryPageRequestSequence.current.beacon += 1;
    setLoadingTargetModes(new Set());
    setTargetInventory(seededTargetInventory);
  }, [seededTargetInventory]);

  useEffect(() => {
    setSearchingTargetModes(new Set());
    setTargetSearchError(undefined);
    if (!normalizedTargetQuery) {
      setTargetSearch(undefined);
      return;
    }

    targetSearchPageRequestSequence.current.session += 1;
    targetSearchPageRequestSequence.current.beacon += 1;
    const searchModes = targetModesForFilter(mode);
    const requests = searchModes.map((targetMode) => ({
      mode: targetMode,
      sequence: targetSearchPageRequestSequence.current[targetMode],
    }));
    setTargetSearch((current) => current?.contextIdentity === targetSearchContextIdentity
      ? current
      : { ...emptyTargetInventory(targetSearchIdentity), contextIdentity: targetSearchContextIdentity });
    setSearchingTargetModes(new Set(searchModes));
    const timer = window.setTimeout(() => {
      for (const request of requests) {
        void window.sliver.listTargets({
          mode: request.mode,
          limit: 100,
          query: normalizedTargetQuery,
        }).then((result) => {
          if (
            request.sequence !== targetSearchPageRequestSequence.current[request.mode] ||
            targetSearchIdentity !== targetSearchIdentityRef.current
          ) return;
          if (!result.ok || !result.value) {
            setTargetSearchError(result.error ?? formatMessage(copy.searchFailed, { targets: request.mode === "session" ? copy.sessionsLower : copy.beaconsLower }));
            return;
          }
          setTargetSearch((current) => {
            const next = current?.identity === targetSearchIdentity
              ? current
              : { ...emptyTargetInventory(targetSearchIdentity), contextIdentity: targetSearchContextIdentity };
            const refs = { ...next.refs };
            for (const entry of result.value.items) refs[targetRowKey(entry.target)] = entry.ref;
            const items = result.value.items.map((entry) => entry.target);
            return request.mode === "session"
              ? { ...next, sessions: items, refs, sessionPage: result.value.page }
              : { ...next, beacons: items, refs, beaconPage: result.value.page };
          });
        }).catch((error: unknown) => {
          if (
            request.sequence === targetSearchPageRequestSequence.current[request.mode] &&
            targetSearchIdentity === targetSearchIdentityRef.current
          ) setTargetSearchError(errorMessage(error));
        }).finally(() => {
          if (
            request.sequence === targetSearchPageRequestSequence.current[request.mode] &&
            targetSearchIdentity === targetSearchIdentityRef.current
          ) {
            setSearchingTargetModes((current) => {
              const next = new Set(current);
              next.delete(request.mode);
              return next;
            });
          }
        });
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [copy, mode, normalizedTargetQuery, targetSearchContextIdentity, targetSearchIdentity]);

  useEffect(() => {
    targetSelectionRequestSequence.current += 1;
    setIsSelecting(false);
    operationsRequestSequence.current += 1;
    tasksRequestSequence.current += 1;
    operationDetailRequestSequence.current += 1;
    taskDetailRequestSequence.current += 1;
    setOperations([]);
    setOperationsPage(undefined);
    setOperationsError(undefined);
    setTasks([]);
    setTasksIdentity(undefined);
    setTasksPage(undefined);
    setTasksError(undefined);
    setSelectedOperation(undefined);
    selectedOperationIncarnationRef.current = undefined;
    setSelectedTask(undefined);
    selectedTaskIncarnationRef.current = undefined;
    setSelectedTaskIdentity(undefined);
    setReviewPlan(undefined);
    setActionResult(undefined);
    if (snapshot.connection.epoch !== undefined) void loadOperations();
  }, [backendIncarnation, loadOperations, snapshot.connection.epoch]);

  useEffect(() => {
    const subscribedIncarnation = backendIncarnation;
    const unsubscribeOperations = window.sliver.onOperationChanged((operation) => {
      if (subscribedIncarnation === backendIncarnationRef.current) mergeOperation(operation);
    });
    const unsubscribeTasks = window.sliver.onBeaconTasksInvalidated((target) => {
      if (
        activeRef?.mode === "beacon" &&
        target.mode === "beacon" &&
        target.id === activeRef.id &&
        target.backendEpoch === activeRef.backendEpoch &&
        target.fingerprint === activeRef.fingerprint
      ) {
        void loadTasks();
      }
    });
    return () => {
      unsubscribeOperations();
      unsubscribeTasks();
    };
  }, [activeRef?.backendEpoch, activeRef?.id, activeRef?.mode, backendIncarnation, loadOperations, loadTasks, mergeOperation]);

  useEffect(() => {
    taskDetailRequestSequence.current += 1;
    setTasks([]);
    setTasksIdentity(undefined);
    setTasksPage(undefined);
    setSelectedTask(undefined);
    selectedTaskIncarnationRef.current = undefined;
    setSelectedTaskIdentity(undefined);
  }, [activeIdentity, backendIncarnation, presentation]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    const current = selectedTask;
    if (!current) return;
    const summary = tasks.find((task) => task.taskId === current.taskId);
    if (!summary) return;
    if (summary.state === current.state && summary.resultAvailable === current.resultAvailable) return;
    void selectTaskDetail(summary);
  }, [selectTaskDetail, selectedTask, tasks]);

  useEffect(() => {
    if (renameSessionTarget && !renameSessionIsCurrent) setRenameSessionTarget(undefined);
  }, [renameSessionIsCurrent, renameSessionTarget]);

  const prepareAction = useCallback(async (actionId: DestructiveTargetActionId) => {
    setIsPreparingAction(true);
    setActionResult(undefined);
    try {
      const result = await window.sliver.prepareTargetAction({ actionId });
      if (!result.ok || !result.value) {
        toast.danger(copy.reviewFailed, { description: result.error });
        return;
      }
      setReviewPlan(result.value);
    } catch (error) {
      toast.danger(copy.reviewFailed, { description: errorMessage(error) });
    } finally {
      setIsPreparingAction(false);
    }
  }, [copy]);

  const runTargetRowAction = useCallback(async (
    ref: TargetRef,
    actionId: SessionContextActionId,
  ) => {
    const expectedIncarnation = backendIncarnationRef.current;
    const sourceTargetIdentity = activeIdentityRef.current;
    const requestedIdentity = targetRefIdentity(ref);
    const requestSequence = ++targetSelectionRequestSequence.current;
    setIsSelecting(true);
    try {
      const result = await window.sliver.selectTarget(ref);
      if (
        requestSequence !== targetSelectionRequestSequence.current ||
        expectedIncarnation !== backendIncarnationRef.current ||
        (presentation === "dedicated" &&
          activeIdentityRef.current !== sourceTargetIdentity &&
          activeIdentityRef.current !== requestedIdentity)
      ) return;
      if (!result.ok || !result.value) {
        toast.danger(copy.selectFailed, { description: result.error });
        return;
      }
      const selectedRef = result.value.targetContext.activeTarget;
      const selectedSummary = result.value.targetContext.activeTargetSummary;
      if (
        targetBackendIncarnation(result.value) !== expectedIncarnation ||
        result.value.targetContext.status !== "selected" ||
        selectedRef?.mode !== ref.mode ||
        targetRefIdentity(selectedRef) !== targetRefIdentity(ref) ||
        selectedSummary?.mode !== ref.mode ||
        selectedSummary.id !== ref.id
      ) {
        toast.warning(copy.targetChanged, {
          description: copy.serverDidNotConfirm,
        });
        return;
      }
      onSnapshot(result.value);
      if (actionId === "target.interact") {
        if (selectedSummary.mode === "session") onOpenSession?.(selectedSummary, selectedRef);
        else onOpenBeacon?.(selectedSummary, selectedRef);
        return;
      }
      if (actionId === "target.interact-popout") {
        const opened = await window.sliver.openInteractionWindow();
        if (!opened.ok && requestSequence === targetSelectionRequestSequence.current &&
          expectedIncarnation === backendIncarnationRef.current) {
          toast.danger(copy.openInteractionFailed, { description: opened.error });
        }
        return;
      }
      if (selectedRef.mode !== "session") return;
      if (actionId === "target.rename") {
        setRenameSessionTarget({ ref: selectedRef, backendIncarnation: expectedIncarnation });
        return;
      }
      const capability = capabilityFor(
        result.value.targetContext.capabilities,
        actionId === "target.kill" ? "target.terminate" : "session.close",
      );
      if (!capability?.available) {
        toast.warning(copy.sessionActionUnavailable, { description: capability?.reason?.message });
        return;
      }
      await prepareAction(actionId);
    } catch (error) {
      if (
        requestSequence === targetSelectionRequestSequence.current &&
        expectedIncarnation === backendIncarnationRef.current
      ) toast.danger(copy.selectFailed, { description: errorMessage(error) });
    } finally {
      if (
        requestSequence === targetSelectionRequestSequence.current &&
        expectedIncarnation === backendIncarnationRef.current
      ) setIsSelecting(false);
    }
  }, [copy, onSnapshot, onOpenSession, onOpenBeacon, prepareAction, presentation]);

  const selectTarget = useCallback(async (target: TargetSummary) => {
    const ref = presentedTargetInventory.refs[targetRowKey(target)];
    if (!ref) {
      toast.warning(copy.targetChanged, { description: copy.selectAgain });
      return;
    }
    await runTargetRowAction(ref, "target.interact");
  }, [copy, presentedTargetInventory.refs, runTargetRowAction]);

  const selectTargetByKey = useCallback((key: Key) => {
    const target = allTargets.find((candidate) => targetRowKey(candidate) === String(key));
    if (target) void selectTarget(target);
  }, [allTargets, selectTarget]);

  const setBeaconWatch = useCallback(async (enabled: boolean) => {
    setIsChangingWatch(true);
    try {
      const result = await window.sliver.setBeaconWatch({ enabled });
      if (!result.ok || !result.value) {
        toast.danger(copy.watchFailed, { description: result.error });
        return;
      }
      onSnapshot(result.value);
    } catch (error) {
      toast.danger(copy.watchFailed, { description: errorMessage(error) });
    } finally {
      setIsChangingWatch(false);
    }
  }, [copy, onSnapshot]);

  const openInteractionWindow = useCallback(async () => {
    const canOpenFromThisSurface = presentation === "catalog" || onBack !== undefined;
    if (mode !== "beacon" || !canOpenFromThisSurface || activeIdentityRef.current === undefined) return;
    setIsOpeningInteractionWindow(true);
    try {
      const result = await window.sliver.openInteractionWindow();
      if (!result.ok) {
        toast.danger(copy.popoutFailed, { description: result.error });
      }
    } catch (error) {
      toast.danger(copy.popoutFailed, { description: errorMessage(error) });
    } finally {
      setIsOpeningInteractionWindow(false);
    }
  }, [copy, mode, onBack, presentation]);

  const refreshSnapshot = useCallback(async () => {
    try {
      const result = await window.sliver.refresh();
      if (result.ok && result.value) onSnapshot(result.value);
    } catch (error) {
      toast.danger(copy.refreshFailed, { description: errorMessage(error) });
    }
  }, [copy, onSnapshot]);

  const executeAction = useCallback(async () => {
    if (!reviewPlan) return;
    setIsExecutingAction(true);
    try {
      const result = await window.sliver.executeTargetActionPlan({ token: reviewPlan.token });
      if (!result.ok || !result.value) {
        toast.danger(copy.targetActionFailed, { description: result.error });
        return;
      }
      setActionResult(result.value);
      const failures = result.value.outcomes.filter((outcome) => outcome.status !== "succeeded");
      if (failures.length === 0) {
        toast.success(copy.targetActionComplete, { description: formatMessage(copy.resultsRecorded, { count: number.format(result.value.outcomes.length) }) });
      } else {
        toast.warning(copy.targetActionReview, { description: formatMessage(copy.outcomesUnconfirmed, { count: number.format(failures.length) }) });
      }
      await refreshSnapshot();
    } catch (error) {
      toast.danger(copy.targetActionFailed, { description: errorMessage(error) });
    } finally {
      setIsExecutingAction(false);
    }
  }, [copy, number, refreshSnapshot, reviewPlan]);

  const targetColumns = useMemo<DataGridColumn<TargetSummary>[]>(() => [
    {
      id: "target",
      header: copy.target,
      isRowHeader: true,
      allowsSorting: true,
      minWidth: 220,
      sortFn: (left, right) => left.name.localeCompare(right.name),
      cell: (target) => (
        <div className="min-w-0 py-1">
          <p className="truncate text-sm font-medium text-foreground">{target.name || target.hostname || copy.unnamedTarget}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{target.id}</p>
        </div>
      ),
    },
    {
      id: "host",
      header: copy.hostAndUser,
      minWidth: 190,
      cell: (target) => (
        <div className="min-w-0 text-xs">
          <p className="truncate text-foreground">{target.hostname || copy.unknownHost}</p>
          <p className="mt-0.5 truncate text-muted">{target.username || copy.unknownUser} · {target.os}/{target.arch}</p>
        </div>
      ),
    },
    {
      id: "transport",
      header: copy.transport,
      accessorKey: "transport",
      allowsSorting: true,
      minWidth: 120,
      cell: (target) => (
        <div className="min-w-0 text-xs">
          <p className="uppercase text-foreground">{target.transport}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{target.remoteAddress || copy.notReported}</p>
        </div>
      ),
    },
    {
      id: "status",
      header: copy.status,
      allowsSorting: true,
      minWidth: 114,
      sortFn: (left, right) => targetStatus(left, checkinNow, copy).label.localeCompare(targetStatus(right, checkinNow, copy).label),
      cell: (target) => {
        const status = targetStatus(target, checkinNow, copy);
        return <ResponsiveTargetStatus color={status.color} label={status.label} />;
      },
    },
    ...(mode === "beacon" ? [
      {
        id: "last-checkin",
        header: copy.lastCheckin,
        minWidth: 168,
        cell: (target: TargetSummary) => (
          <span className="text-xs tabular-nums text-muted">{formatTimestamp(target.lastCheckinAt, language, copy.notReported)}</span>
        ),
      },
      {
        id: "next-checkin",
        header: copy.nextCheckin,
        minWidth: 190,
        cell: (target: TargetSummary) => {
          if (target.mode !== "beacon") return null;
          const timing = beaconCheckinTiming(target, checkinNow, copy);
          return (
            <div className="text-xs tabular-nums">
              <p className={timing.status.color === "warning" ? "text-warning" : "text-foreground"}>
                {timing.countdown}
              </p>
              {timing.countdown !== copy.notReported ? (
                <p className="mt-0.5 text-[11px] text-muted">{formatTimestamp(target.nextCheckinAt, language, copy.notReported)}</p>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "interval",
        header: copy.intervalJitter,
        minWidth: 132,
        cell: (target: TargetSummary) => target.mode === "beacon" ? (
          <span className="text-xs tabular-nums text-muted">{formatDuration(target.intervalMs, copy.notReported)} / {formatDuration(target.jitterMs, copy.notReported)}</span>
        ) : null,
      },
      {
        id: "tasks",
        header: copy.tasks,
        minWidth: 130,
        cell: (target: TargetSummary) => target.mode === "beacon"
          ? <span className="text-xs tabular-nums text-muted">{beaconTaskCountLabel(target, language, copy)}</span>
          : null,
      },
    ] : [{
      id: "timing",
      header: copy.timing,
      minWidth: 210,
      cell: (target: TargetSummary) => (
        <span className="text-xs tabular-nums text-muted">{targetTimingLabel(target, language, copy)}</span>
      ),
    }]),
    {
      id: "interact",
      header: "",
      minWidth: 124,
      ...(mode === "beacon" ? { pinned: "end" as const, width: 124 } : {}),
      cell: (target: TargetSummary) => (
        <Button
          aria-label={formatMessage(copy.interactWith, { name: target.name || target.hostname || target.id })}
          isDisabled={isSelecting || targetSearchIsStale}
          size="sm"
          variant="secondary"
          onPress={() => void selectTarget(target)}
        >
          {copy.interact} <FontAwesomeIcon aria-hidden icon={faArrowRight} />
        </Button>
      ),
    },
  ], [checkinNow, copy, isSelecting, language, mode, number, selectTarget, targetSearchIsStale]);

  if (!dedicatedTargetIsCurrent) {
    return (
      <section className="page-stack targets-page" data-presentation="dedicated">
        <div className="grid min-h-[calc(100vh-4rem)] place-items-center rounded-2xl border border-separator bg-surface px-6 py-12">
          <EmptyState size="sm">
            <EmptyState.Header>
              <EmptyState.Media variant="icon">
                <FontAwesomeIcon aria-hidden icon={faTriangleExclamation} />
              </EmptyState.Media>
              <EmptyState.Title>{copy.unavailableBeacon}</EmptyState.Title>
              <EmptyState.Description className="max-w-md text-pretty">
                {copy.unavailableBeaconDescription}
              </EmptyState.Description>
              {onBack ? (
                <Button className="mt-4" variant="secondary" onPress={onBack}>
                  <FontAwesomeIcon aria-hidden icon={faArrowLeft} /> {copy.backToBeacons}
                </Button>
              ) : null}
            </EmptyState.Header>
          </EmptyState>
        </div>
      </section>
    );
  }

  const targetDetail = mode === "beacon" && presentation === "dedicated" ? (
    <TargetDetail
      active={active}
      mode={mode}
      capabilities={snapshot.targetContext.capabilities}
      isBusy={isSelecting || isPreparingAction}
      isChangingWatch={isChangingWatch}
      isDedicated={presentation === "dedicated"}
      watchEnabled={snapshot.targetContext.beaconWatch}
      unavailableReason={snapshot.targetContext.activeTarget?.mode === mode
        ? snapshot.targetContext.unavailableReason
        : undefined}
      onPrepareAction={(action) => void prepareAction(action)}
      onWatchChange={(enabled) => void setBeaconWatch(enabled)}
      onOperationSubmitted={(operation) => {
        const submittedIncarnation = backendIncarnation;
        if (submittedIncarnation !== backendIncarnationRef.current) return false;
        mergeOperation(operation);
        return true;
      }}
      operationTargetIdentity={`${backendIncarnation}:${targetRefIdentity(activeRef) ?? `${active?.mode ?? "none"}:${active?.id ?? "none"}`}`}
    />
  ) : null;
  const isDedicatedBeacon = presentation === "dedicated" &&
    active?.mode === "beacon" &&
    activeRef?.mode === "beacon";
  const taskExecutionCapability = capabilityFor(snapshot.targetContext.capabilities, "target.task.execute");

  return (
    <section className={`page-stack targets-page${isDedicatedBeacon ? " beacon-workspace" : ""}`} data-presentation={presentation}>
      {presentation === "catalog" ? <header className="page-heading targets-page__header">
        <div className="min-w-0">
          <div className="eyebrow"><FontAwesomeIcon aria-hidden icon={pageIcon} /> {formatMessage(copy.workspace, { mode: mode === "session" ? copy.session : copy.beacon })}</div>
          <h1>{pageLabel}</h1>
          <p>{formatMessage(copy.workspaceDescription, { targets: pageLabelLower, mode: mode === "session" ? copy.session.toLocaleLowerCase(language) : copy.beacon.toLocaleLowerCase(language) })}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Chip size="sm" variant="soft">{number.format(pageTotal)} {pageLabelLower}</Chip>
          <Chip size="sm" variant="soft">{formatMessage(copy.onlineOperators, { count: number.format(snapshot.operators.filter((operator) => operator.online).length) })}</Chip>
          <MaintenanceMenu
            disabled={isPreparingAction}
            mode={mode}
            onAction={(action) => void prepareAction(action)}
          />
        </div>
      </header> : null}

      <TargetsPageContent pageLabel={pageLabel} presentation={presentation}>
      {presentation === "catalog" ? <div className="min-h-0">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-separator bg-surface" aria-labelledby="target-inventory-heading">
          <div className="flex flex-col gap-4 px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="section-icon"><FontAwesomeIcon aria-hidden icon={pageIcon} /></span>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground" id="target-inventory-heading">{formatMessage(copy.liveTargets, { targets: pageLabelLower })}</h2>
                <p className="text-xs text-muted">{copy.selectionNote}</p>
              </div>
            </div>
            <SearchField
              aria-label={formatMessage(copy.filterTargets, { targets: pageLabelLower })}
              className="w-full lg:max-w-sm"
              value={query}
              variant="secondary"
              onChange={setQuery}
            >
              <SearchField.Group>
                <SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon>
                <SearchField.Input
                  maxLength={MAX_TARGET_CATALOG_QUERY_LENGTH}
                  placeholder={copy.filterPlaceholder}
                />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
          </div>
          {targetSearchError ? (
            <InlineNotice tone="danger" message={targetSearchError} />
          ) : (
            <DomainNotice
              error={mode === "session" ? snapshot.domains.sessions.error : snapshot.domains.beacons.error}
              mode={mode}
              status={targetDomainStatus(snapshot, mode)}
              truncated={mode === "session"
                ? presentedTargetInventory.sessionPage.truncated
                : presentedTargetInventory.beaconPage.truncated}
            />
          )}
          <TargetTableContextMenu
            key={backendIncarnation}
            disabled={isSelecting || isPreparingAction || isExecutingAction || targetSearchIsStale}
            targets={filteredTargets}
            targetRefs={presentedTargetInventory.refs}
            activeTarget={activeRef}
            capabilities={snapshot.targetContext.capabilities}
            onAction={(ref, actionId) => {
              if (
                backendIncarnation === backendIncarnationRef.current &&
                targetInventoryIdentity === targetInventoryIdentityRef.current &&
                (!normalizedTargetQuery || targetSearchIdentity === targetSearchIdentityRef.current && searchResultsAreCurrent)
              ) void runTargetRowAction(ref, actionId);
            }}
          >
            <DataGrid
              aria-label={formatMessage(copy.sliverTargets, { targets: pageLabelLower })}
              {...(mode === "beacon" ? { className: "beacons-inventory-grid" } : {})}
              columns={targetColumns}
              contentClassName={mode === "session" ? "min-w-[850px]" : "min-w-[1380px]"}
              data={filteredTargets}
              disabledKeys={isSelecting || targetSearchIsStale
                ? filteredTargets.map(targetRowKey)
                : []}
              getRowId={targetRowKey}
              selectedKeys={selectedKeys}
              selectionBehavior="replace"
              selectionMode="single"
              scrollContainerClassName="max-h-[520px] overflow-auto"
              variant="secondary"
              onRowAction={selectTargetByKey}
              onSelectionChange={(selection) => {
                if (selection === "all") return;
                const key = [...selection][0];
                if (key !== undefined) selectTargetByKey(key);
              }}
              renderEmptyState={() => (
                <EmptyState className="min-h-64 px-6 py-12" size="sm">
                  <EmptyState.Media><FontAwesomeIcon aria-hidden icon={pageIcon} /></EmptyState.Media>
                  <EmptyState.Content>
                    <EmptyState.Title>
                      {isSearchingTargets
                        ? formatMessage(copy.searching, { targets: pageLabelLower })
                        : normalizedTargetQuery
                          ? formatMessage(copy.noMatches, { targets: pageLabelLower })
                          : allTargets.length === 0
                            ? formatMessage(copy.noneConnected, { targets: pageLabelLower })
                            : formatMessage(copy.noMatches, { targets: pageLabelLower })}
                    </EmptyState.Title>
                    <EmptyState.Description>
                      {isSearchingTargets
                        ? copy.searchingCatalog
                        : normalizedTargetQuery
                          ? copy.clearSearch
                          : allTargets.length === 0
                            ? formatMessage(copy.reportedTargets, { targets: pageLabel })
                            : copy.tryAnotherQuery}
                    </EmptyState.Description>
                  </EmptyState.Content>
                </EmptyState>
              )}
            />
          </TargetTableContextMenu>
          <TargetCatalogPaging
            filter={mode}
            sessionsLoaded={presentedTargetInventory.sessions.length}
            beaconsLoaded={presentedTargetInventory.beacons.length}
            sessionPage={presentedTargetInventory.sessionPage}
            beaconPage={presentedTargetInventory.beaconPage}
            loadingModes={normalizedTargetQuery ? searchingTargetModes : loadingTargetModes}
            disabled={targetDomainStatus(snapshot, mode) !== "ready" || targetSearchIsStale}
            onLoadMore={(targetMode, cursor) => {
              if (normalizedTargetQuery) {
                void loadMoreSearchTargets(
                  targetMode,
                  cursor,
                  targetSearchIdentity,
                  normalizedTargetQuery,
                );
              } else {
                void loadMoreTargets(targetMode, cursor);
              }
            }}
          />
        </section>
      </div> : isDedicatedBeacon ? (
        <>
          <header aria-label={copy.beaconNavigation} className="beacon-workspace__trail-frame flex min-w-0 items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              {onBack ? (
                <Tooltip delay={250}>
                  <Button aria-label={copy.backToBeacons} isIconOnly size="sm" variant="ghost" onPress={onBack}>
                    <FontAwesomeIcon aria-hidden icon={faArrowLeft} />
                  </Button>
                  <Tooltip.Content>{copy.backToBeacons}</Tooltip.Content>
                </Tooltip>
              ) : null}
              <nav aria-label={copy.beaconBreadcrumbs} className="min-w-0">
                <Breadcrumbs aria-label={copy.breadcrumbItems} className="min-w-0">
                  {onOpenBeacon ? (
                    <Breadcrumbs.Item>
                      {() => (
                        <>
                          <Dropdown>
                            <Button
                              aria-label={copy.beaconsSwitch}
                              className="-mx-2 px-2 text-muted"
                              isDisabled={isPreparingAction || isExecutingAction || isOpeningInteractionWindow || Boolean(reviewPlan)}
                              isPending={isSelecting}
                              size="sm"
                              variant="ghost"
                            >
                              {copy.beacons}
                              <FontAwesomeIcon aria-hidden className="size-3" icon={faChevronDown} />
                            </Button>
                            <Dropdown.Popover className="max-h-96 min-w-80" placement="bottom start">
                              <Dropdown.Menu
                                aria-label={copy.switchBeacon}
                                selectionMode="single"
                                selectedKeys={new Set([targetRowKey(active)])}
                                onAction={(key) => {
                                  if (isSelecting || isPreparingAction || isExecutingAction || reviewPlan) return;
                                  const option = beaconMenu.options.find((candidate) => targetRowKey(candidate.ref) === String(key));
                                  if (!option || targetRefIdentity(option.ref) === activeIdentity) return;
                                  void runTargetRowAction(option.ref, "target.interact");
                                }}
                              >
                                {beaconMenu.options.map((option) => {
                                  const name = option.summary.name || option.summary.hostname || option.summary.id;
                                  const status = targetStatus(option.summary, undefined, copy);
                                  const isCurrent = targetRefIdentity(option.ref) === activeIdentity;
                                  return (
                                    <Dropdown.Item
                                      id={targetRowKey(option.ref)}
                                      key={targetRowKey(option.ref)}
                                      textValue={`${name}, ${option.summary.hostname || copy.unknownHost}, ${status.label}`}
                                    >
                                      <Dropdown.ItemIndicator className="shrink-0 text-accent" />
                                      <div className="min-w-0">
                                        <Label className="block truncate">{name}{isCurrent ? ` — ${copy.current}` : ""}</Label>
                                        <Description className="block truncate">
                                          {option.summary.username || copy.unknownUser} · {option.summary.hostname || copy.unknownHost} · {status.label}
                                        </Description>
                                      </div>
                                    </Dropdown.Item>
                                  );
                                })}
                              </Dropdown.Menu>
                              {beaconMenu.isTruncated ? (
                                onBack ? (
                                  <Button
                                    className="w-full justify-start rounded-none border-t border-separator px-3 py-2 text-start"
                                    size="sm"
                                    variant="ghost"
                                    onPress={onBack}
                                  >
                                    <FontAwesomeIcon aria-hidden className="size-3.5 shrink-0 text-muted" icon={faList} />
                                    <span className="min-w-0">
                                      <span className="block text-sm font-medium">{copy.viewAllBeacons}</span>
                                      <span className="block truncate text-xs font-normal text-muted">{formatMessage(copy.showingAvailable, { visible: number.format(beaconMenu.options.length), total: number.format(beaconMenu.total) })}</span>
                                    </span>
                                  </Button>
                                ) : (
                                  <p className="border-t border-separator px-3 py-2 text-xs text-muted">
                                    {formatMessage(copy.showingAvailableMore, { visible: number.format(beaconMenu.options.length), total: number.format(beaconMenu.total) })}
                                  </p>
                                )
                              ) : null}
                            </Dropdown.Popover>
                          </Dropdown>
                          <FontAwesomeIcon aria-hidden className="mx-1 size-3 shrink-0 text-muted" data-slot="breadcrumbs-separator" icon={faChevronRight} />
                        </>
                      )}
                    </Breadcrumbs.Item>
                  ) : (
                    <Breadcrumbs.Item className="no-underline">{copy.beacons}</Breadcrumbs.Item>
                  )}
                  <Breadcrumbs.Item className="max-w-72 truncate no-underline">{active.name || active.hostname || active.id}</Breadcrumbs.Item>
                </Breadcrumbs>
              </nav>
            </div>
            {onBack ? (
              <Tooltip delay={250}>
                <Button
                  aria-label={copy.popOut}
                  isDisabled={isSelecting || isPreparingAction}
                  isIconOnly
                  isPending={isOpeningInteractionWindow}
                  size="sm"
                  variant="ghost"
                  onPress={() => void openInteractionWindow()}
                >
                  <FontAwesomeIcon aria-hidden icon={faUpRightFromSquare} />
                </Button>
                <Tooltip.Content>{copy.popOutDescription}</Tooltip.Content>
              </Tooltip>
            ) : null}
          </header>
          <BeaconWorkspaceHeader beacon={active} details={targetDetail} key={`${backendIncarnation}:${activeIdentity}`} nowMs={checkinNow}>
            <BeaconInteractionWorkspace
              expectedTarget={activeRef!}
              beacon={active}
              capabilities={snapshot.targetContext.capabilities}
              canQueue={taskExecutionCapability?.available === true}
              error={tasksError}
              isLoading={isLoadingTasks}
              isLoadingMore={isLoadingMoreTasks}
              page={tasksPage}
              targetIdentity={`beacon-dedicated:${backendIncarnation}:${targetRefIdentity(expectedTarget) ?? "missing-route"}`}
              tasks={tasksIdentity === `${backendIncarnation}:${activeIdentity}` ? tasks : []}
              unavailableReason={taskExecutionCapability?.reason?.message}
              watchEnabled={snapshot.targetContext.beaconWatch}
              operationUpdates={operations.filter((operation) =>
                targetRefIdentity(operation.target) === activeIdentity &&
                operation.backend.epoch === activeRef?.backendEpoch &&
                operation.backend.server === snapshot.connection.server &&
                (snapshot.connection.configName === undefined ||
                  operation.backend.configName === snapshot.connection.configName))}
              onCancelTask={cancelSelectedTask}
              onLoadMore={(cursor) => void loadTasks(cursor)}
              onRefresh={() => void loadTasks()}
              onSubmitted={(operation) => {
                if (
                  backendIncarnation !== backendIncarnationRef.current ||
                  activeIdentity !== activeIdentityRef.current ||
                  targetRefIdentity(operation.target) !== activeIdentity ||
                  operation.mode !== "beacon" ||
                  operation.backend.epoch !== snapshot.connection.epoch ||
                  operation.backend.server !== snapshot.connection.server ||
                  (snapshot.connection.configName !== undefined &&
                    operation.backend.configName !== snapshot.connection.configName)
                ) return false;
                mergeOperation(operation);
                return true;
              }}
            />
          </BeaconWorkspaceHeader>
        </>
      ) : targetDetail}

      {!isDedicatedBeacon ? <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <OperationHistory
          error={operationsError}
          isLoadingMore={isLoadingMoreOperations}
          operations={operations}
          page={operationsPage}
          onLoadMore={(cursor) => void loadOperations(cursor)}
          onOpen={(operation) => {
            const expectedIncarnation = backendIncarnation;
            const requestSequence = ++operationDetailRequestSequence.current;
            void openOperationDetail(
              operation,
              (detail) => {
                selectedOperationIncarnationRef.current = expectedIncarnation;
                setSelectedOperation(detail);
              },
              () => expectedIncarnation === backendIncarnationRef.current &&
                requestSequence === operationDetailRequestSequence.current,
              copy,
            );
          }}
        />
        <OperatorPresence snapshot={snapshot} />
      </div> : null}

      {active?.mode === "beacon" && !isDedicatedBeacon ? (
        <BeaconTasks
          error={tasksError}
          isLoading={isLoadingTasks}
          isLoadingMore={isLoadingMoreTasks}
          page={tasksPage}
          tasks={tasks}
          watchEnabled={snapshot.targetContext.beaconWatch}
          onLoadMore={(cursor) => void loadTasks(cursor)}
          onOpen={selectTaskDetail}
          onRefresh={() => void loadTasks()}
        />
      ) : null}
      </TargetsPageContent>

      {renameSessionIsCurrent && active?.mode === "session" ? (
        <RenameSessionModal
          key={`${backendIncarnation}:${activeIdentity}`}
          session={active}
          targetIdentity={`${backendIncarnation}:${activeIdentity}`}
          capabilities={snapshot.targetContext.capabilities}
          onClose={() => setRenameSessionTarget(undefined)}
          onSubmitted={(operation) => {
            if (
              backendIncarnation !== backendIncarnationRef.current ||
              activeIdentity !== activeIdentityRef.current ||
              targetRefIdentity(operation.target) !== activeIdentity
            ) return false;
            mergeOperation(operation);
            return true;
          }}
        />
      ) : null}

      <OperationDetailModal
        isCurrent={() => Boolean(
          selectedOperation &&
          selectedOperationIncarnationRef.current === backendIncarnationRef.current &&
          selectedOperation.backend.epoch === backendEpochRef.current &&
          selectedOperation.requestId === selectedOperationIdRef.current,
        )}
        operation={selectedOperation}
        onChanged={mergeOperation}
        onOpenChange={(open) => {
          if (!open) {
            selectedOperationIncarnationRef.current = undefined;
            setSelectedOperation(undefined);
          }
        }}
      />
      {!isDedicatedBeacon ? <TaskDetailModal
        isCurrent={() => selectedTaskIdentity !== undefined &&
          selectedTaskIncarnationRef.current === backendIncarnationRef.current &&
          selectedTaskIdentity === activeIdentityRef.current &&
          selectedTask?.taskId === selectedTaskIdRef.current}
        task={selectedTask}
        onChanged={(task) => {
          setSelectedTask(task);
          setTasks((current) => current.map((item) => item.taskId === task.taskId ? task : item));
        }}
        onOpenChange={(open) => {
          if (!open) {
            selectedTaskIncarnationRef.current = undefined;
            setSelectedTask(undefined);
            setSelectedTaskIdentity(undefined);
          }
        }}
      /> : null}
      <DestructiveReviewModal
        isExecuting={isExecutingAction}
        plan={reviewPlan}
        result={actionResult}
        onConfirm={() => void executeAction()}
        onOpenChange={(open) => {
          if (!open && !isExecutingAction) {
            setReviewPlan(undefined);
            setActionResult(undefined);
          }
        }}
      />
    </section>
  );
}

function TargetsPageContent({
  children,
  pageLabel,
  presentation,
}: {
  children: ReactNode;
  pageLabel: string;
  presentation: "catalog" | "dedicated";
}): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    // Live updates can resize the content without changing the scrollport.
    const observer = new ResizeObserver(() => viewport.dispatchEvent(new Event("scroll")));
    observer.observe(content);
    return () => observer.disconnect();
  }, [presentation]);

  if (presentation !== "catalog") return <>{children}</>;

  return (
    <ScrollShadow
      ref={viewportRef}
      aria-label={formatMessage(copy.content, { page: pageLabel })}
      className="targets-page__viewport min-h-0 flex-1 overflow-y-auto overscroll-contain"
      hideScrollBar={false}
      orientation="vertical"
      role="region"
      size={28}
    >
      <div ref={contentRef} className="page-stack targets-page__content">{children}</div>
    </ScrollShadow>
  );
}

function TargetDetail({
  active,
  mode,
  capabilities,
  isBusy,
  isChangingWatch,
  isDedicated,
  watchEnabled,
  unavailableReason,
  onPrepareAction,
  onWatchChange,
  onOperationSubmitted,
  operationTargetIdentity,
}: {
  active: TargetSummary | null;
  mode: TargetMode;
  capabilities: SliverSnapshot["targetContext"]["capabilities"];
  isBusy: boolean;
  isChangingWatch: boolean;
  isDedicated: boolean;
  watchEnabled: boolean;
  unavailableReason: string | undefined;
  onPrepareAction: (action: DestructiveTargetActionId) => void;
  onWatchChange: (enabled: boolean) => void;
  onOperationSubmitted: (operation: TargetOperationRecord) => boolean;
  operationTargetIdentity: string;
}): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const modeLabel = mode === "session" ? copy.session.toLocaleLowerCase(language) : copy.beacon.toLocaleLowerCase(language);
  if (!active) {
    return (
      <aside className={`min-w-0 rounded-2xl border border-separator bg-surface p-6 ${isDedicated ? "" : "self-start 2xl:sticky 2xl:top-0"}`}>
        <EmptyState size="sm">
          <EmptyState.Media><FontAwesomeIcon aria-hidden icon={mode === "session" ? faComputer : faSatellite} /></EmptyState.Media>
          <EmptyState.Content>
            <EmptyState.Title>{unavailableReason ? formatMessage(copy.unavailableMode, { mode: modeLabel }) : formatMessage(copy.selectMode, { mode: modeLabel })}</EmptyState.Title>
            <EmptyState.Description>
              {unavailableReason ?? formatMessage(copy.chooseMode, { mode: modeLabel })}
            </EmptyState.Description>
          </EmptyState.Content>
        </EmptyState>
      </aside>
    );
  }

  const status = targetStatus(active, undefined, copy);
  const lifecycleActions: DestructiveTargetActionId[] = active.mode === "session"
    ? ["target.kill", "session.close"]
    : ["target.kill", "beacon.remove"];

  return (
    <aside aria-label={isDedicated ? copy.beaconDetails : undefined} className={`min-w-0 overflow-hidden ${isDedicated ? "" : "rounded-2xl border border-separator bg-surface self-start 2xl:sticky 2xl:top-0"}`}>
      {!isDedicated ? <div className="flex items-start gap-3 px-4 py-4">
        <span className="section-icon"><FontAwesomeIcon aria-hidden icon={active.mode === "session" ? faComputer : faSatellite} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-sm font-semibold text-foreground">{active.name || active.hostname || copy.unnamedTarget}</h1>
            <Chip color={status.color} size="sm" variant="soft">{status.label}</Chip>
          </div>
          <p className="mt-1 truncate font-mono text-[11px] text-muted">{active.id}</p>
        </div>
      </div> : null}

      <dl className={`grid grid-cols-2 gap-x-4 gap-y-3 border-y border-separator px-4 py-4 text-xs ${isDedicated ? "sm:grid-cols-3 xl:grid-cols-4" : "bg-default"}`}>
        {!isDedicated ? (
          <>
            <DetailItem label={copy.host} value={active.hostname || copy.notReported} />
            <DetailItem label={copy.user} value={active.username || copy.notReported} />
            <DetailItem label={copy.platform} value={`${active.os || "unknown"}/${active.arch || "unknown"}`} mono />
            <DetailItem label={copy.process} value={active.pid === undefined ? copy.notReported : String(active.pid)} mono />
          </>
        ) : null}
        <DetailItem label={copy.transport} value={active.transport.toUpperCase()} />
        <DetailItem label={copy.remote} value={active.remoteAddress || copy.notReported} mono />
        <DetailItem className="col-span-2" label={copy.activeC2} value={active.activeC2 || copy.notReported} mono />
        <DetailItem className="col-span-2" label={copy.executable} value={active.executable || copy.notReported} mono />
        <DetailItem label={copy.version} value={active.version || copy.notReported} />
        <DetailItem label={copy.locale} value={active.locale || copy.notReported} mono />
        <DetailItem label={copy.integrity} value={active.integrity || copy.notReported} />
        <DetailItem label={copy.burned} value={active.burned ? copy.yes : copy.no} />
        <DetailItem label={copy.firstContact} value={formatTimestamp(active.firstContactAt, language, copy.notReported)} />
        {!isDedicated ? <DetailItem label={copy.lastCheckin} value={formatTimestamp(active.lastCheckinAt, language, copy.notReported)} /> : null}
        {active.mode === "session" ? (
          <DetailItem label={copy.reconnect} value={formatDuration(active.reconnectIntervalMs, copy.notReported)} />
        ) : (
          <>
            <DetailItem label={copy.nextCheckin} value={formatTimestamp(active.nextCheckinAt, language, copy.notReported)} />
            <DetailItem label={copy.intervalJitter} value={`${formatDuration(active.intervalMs, copy.notReported)} / ${formatDuration(active.jitterMs, copy.notReported)}`} />
            <DetailItem label={copy.tasks} value={beaconTaskCountLabel(active, language, copy)} />
          </>
        )}
      </dl>

      {active.mode === "beacon" ? (
        <div className="border-b border-separator px-4 py-3">
          <Switch
            aria-label={copy.watchActive}
            isDisabled={isChangingWatch || !capabilityFor(capabilities, "beacon.tasks.read")?.available}
            isSelected={watchEnabled}
            onChange={onWatchChange}
          >
            <Switch.Content className="min-w-0 flex-1">
              <span className="block text-xs font-medium text-foreground">{copy.watchActive}</span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">{copy.watchDescription}</span>
            </Switch.Content>
            <Switch.Control><Switch.Thumb /></Switch.Control>
          </Switch>
        </div>
      ) : null}

      <div className="px-4 py-4">
        <h3 className="text-xs font-semibold text-foreground">{copy.capabilities}</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {capabilities.map((capability) => (
            <Tooltip delay={250} key={capability.id}>
              <Chip color={capability.available ? "success" : "default"} size="sm" variant="soft">
                {capabilityLabel(capability.id, copy)}
              </Chip>
              <Tooltip.Content>{capability.available ? copy.available : capability.reason?.message ?? copy.unavailable}</Tooltip.Content>
            </Tooltip>
          ))}
        </div>
        {capabilities.some((capability) => !capability.available) ? (
          <ul className="mt-3 flex flex-col gap-1.5 text-[11px] leading-relaxed text-muted" aria-label={copy.unavailableReasons}>
            {capabilities.filter((capability) => !capability.available).map((capability) => (
              <li key={capability.id}><span className="font-medium text-foreground">{capabilityLabel(capability.id, copy)}:</span> {capability.reason?.message ?? copy.unavailable}</li>
            ))}
          </ul>
        ) : null}
      </div>

      {active.mode === "session" ? (
        <div className="border-t border-separator px-4 py-4">
          <OperationComposer
            active={active}
            targetIdentity={operationTargetIdentity}
            capabilities={capabilities}
            onSubmitted={onOperationSubmitted}
          />
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 border-t border-separator px-4 py-4">
        {lifecycleActions.map((action) => {
          const capability = capabilityFor(capabilities, lifecycleCapabilityId(action));
          const unavailableReason = capability?.reason?.message ?? copy.actionUnavailable;
          return (
            <Tooltip delay={250} key={action}>
              <Button
                isDisabled={isBusy || capability?.available !== true}
                size="sm"
                variant="danger-soft"
                onPress={() => onPrepareAction(action)}
              >
                <FontAwesomeIcon aria-hidden icon={action === "beacon.remove" ? faTrash : action === "session.close" ? faStop : faSkullCrossbones} />
                {targetActionLabel(action, copy)}
              </Button>
              <Tooltip.Content>{capability?.available ? targetActionLabel(action, copy) : unavailableReason}</Tooltip.Content>
            </Tooltip>
          );
        })}
      </div>
    </aside>
  );
}

function TargetTableContextMenu({
  children,
  disabled,
  targets,
  targetRefs,
  activeTarget,
  capabilities,
  onAction,
}: {
  children: ReactNode;
  disabled: boolean;
  targets: readonly TargetSummary[];
  targetRefs: Readonly<Record<string, TargetRef>>;
  activeTarget: TargetRef | null;
  capabilities: SliverSnapshot["targetContext"]["capabilities"];
  onAction: (target: TargetRef, actionId: SessionContextActionId) => void;
}): React.JSX.Element {
  const language = useApplicationLanguage();
  const [contextTarget, setContextTarget] = useState<TargetRef>();
  const scope = useApplicationContextMenuScope({
    actions: sessionContextMenuActions({ target: contextTarget, activeTarget, capabilities, disabled, onAction, language }),
  });

  return (
    <div
      {...scope}
      onContextMenuCapture={(event) => {
        const row = event.target instanceof Element
          ? event.target.closest<HTMLElement>('[role="row"][data-key]')
          : null;
        const key = row?.dataset["key"];
        const target = key && event.currentTarget.contains(row)
          ? targets.find((candidate) => targetRowKey(candidate) === key)
          : undefined;
        setContextTarget(target && key ? targetRefs[key] : undefined);
      }}
    >
      {children}
    </div>
  );
}

export function OperationComposer({
  active,
  targetIdentity,
  capabilities,
  operationIds,
  onSubmitted,
}: {
  active: TargetSummary;
  targetIdentity: string;
  capabilities: SliverSnapshot["targetContext"]["capabilities"];
  operationIds?: readonly [TargetOperationId, ...TargetOperationId[]];
  onSubmitted: (operation: TargetOperationRecord) => boolean;
}): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const availableOperations = useMemo<TargetOperationId[]>(() => operationIds
    ? [...operationIds]
    : active.mode === "beacon"
      ? ["target.ping", "target.rename", "target.env-set", "target.env-unset", "beacon.reconfigure", "beacon.open-session"]
      : ["target.ping", "target.env-set", "target.env-unset"], [active.mode, operationIds]);
  const firstOperationId = availableOperations[0] ?? "target.ping";
  const [draft, setDraft] = useState<OperationDraft>(() => ({
    ...DEFAULT_OPERATION_DRAFT,
    operationId: firstOperationId,
  }));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const targetIdentityRef = useRef(targetIdentity);
  targetIdentityRef.current = targetIdentity;
  const capability = capabilityFor(capabilities, OPERATION_CAPABILITIES[draft.operationId]);

  useEffect(() => {
    if (!availableOperations.includes(draft.operationId)) {
      setDraft({ ...DEFAULT_OPERATION_DRAFT, operationId: firstOperationId });
    }
  }, [availableOperations, draft.operationId, firstOperationId]);

  useEffect(() => {
    setDraft({ ...DEFAULT_OPERATION_DRAFT, operationId: firstOperationId });
    setError(undefined);
    setIsSubmitting(false);
  }, [firstOperationId, targetIdentity]);

  const submit = useCallback(async () => {
    const submittedTargetIdentity = targetIdentity;
    let input: TargetOperationInput;
    try {
      input = operationInputFromDraft(draft, copy);
      setError(undefined);
    } catch (validationError) {
      setError(errorMessage(validationError));
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await window.sliver.submitTargetOperation(input);
      if (submittedTargetIdentity !== targetIdentityRef.current) return;
      if (!result.ok || !result.value) {
        setError(result.error ?? copy.operationRejected);
        return;
      }
      if (!onSubmitted(result.value)) return;
      toast.success(copy.operationSubmitted, {
        description: `${operationLabel(result.value.operationId, language)} · ${result.value.targetName}`,
      });
      setDraft((current) => ({ ...DEFAULT_OPERATION_DRAFT, operationId: current.operationId }));
    } catch (submitError) {
      if (submittedTargetIdentity !== targetIdentityRef.current) return;
      setError(errorMessage(submitError));
    } finally {
      if (submittedTargetIdentity === targetIdentityRef.current) setIsSubmitting(false);
    }
  }, [copy, draft, language, onSubmitted, targetIdentity]);

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-foreground">
            {availableOperations.length === 1 ? operationLabel(draft.operationId, language) : copy.runOperation}
          </h3>
          <p className="mt-0.5 text-[11px] text-muted">{copy.requestBound}</p>
        </div>
        {availableOperations.length > 1 ? (
          <Dropdown>
            <Button size="sm" variant="tertiary">
              {operationLabel(draft.operationId, language)} <FontAwesomeIcon aria-hidden icon={faChevronDown} />
            </Button>
            <Dropdown.Popover className="min-w-64" placement="bottom end">
              <Dropdown.Menu
                aria-label={copy.targetOperation}
                selectionMode="single"
                selectedKeys={new Set([draft.operationId])}
                onAction={(key) => {
                  setDraft({ ...DEFAULT_OPERATION_DRAFT, operationId: String(key) as TargetOperationId });
                  setError(undefined);
                }}
              >
                {availableOperations.map((operationId) => (
                  <Dropdown.Item id={operationId} key={operationId} textValue={operationLabel(operationId, language)}>
                    <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={operationIcon(operationId)} />
                    <Label>{operationLabel(operationId, language)}</Label>
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        ) : null}
      </div>

      <div className="mt-3 flex flex-col gap-3">
        {draft.operationId === "target.rename" ? (
          <Field label={copy.newTargetName} value={draft.name} onChange={(name) => setDraft((current) => ({ ...current, name }))} />
        ) : null}
        {draft.operationId === "target.env-set" ? (
          <>
            <Field label={copy.variableName} mono value={draft.name} onChange={(name) => setDraft((current) => ({ ...current, name }))} />
            <AreaField label={copy.variableValue} mono rows={3} value={draft.value} onChange={(value) => setDraft((current) => ({ ...current, value }))} />
          </>
        ) : null}
        {draft.operationId === "target.env-unset" ? (
          <Field label={copy.variableName} mono value={draft.name} onChange={(name) => setDraft((current) => ({ ...current, name }))} />
        ) : null}
        {draft.operationId === "beacon.reconfigure" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={copy.reconnectSeconds} type="number" min={1} value={draft.reconnectIntervalSeconds} onChange={(value) => setDraft((current) => ({ ...current, reconnectIntervalSeconds: value }))} />
            <Field label={copy.intervalSeconds} type="number" min={1} value={draft.intervalSeconds} onChange={(value) => setDraft((current) => ({ ...current, intervalSeconds: value }))} />
            <Field label={copy.jitterSeconds} type="number" min={1} value={draft.jitterSeconds} onChange={(value) => setDraft((current) => ({ ...current, jitterSeconds: value }))} />
          </div>
        ) : null}
        {draft.operationId === "beacon.open-session" ? (
          <Field label={copy.delaySeconds} type="number" min={0} value={draft.delaySeconds} onChange={(value) => setDraft((current) => ({ ...current, delaySeconds: value }))} />
        ) : null}

        {!capability?.available ? (
          <p className="rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground" role="status">
            {capability?.reason?.message ?? copy.operationUnavailable}
          </p>
        ) : null}
        {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger-soft-foreground" role="alert">{error}</p> : null}

        <Button
          isDisabled={!capability?.available}
          isPending={isSubmitting}
          size="sm"
          onPress={() => void submit()}
        >
          <FontAwesomeIcon aria-hidden icon={faPlay} /> {formatMessage(copy.runNamed, { operation: operationLabel(draft.operationId, language).toLocaleLowerCase(language) })}
        </Button>
      </div>
    </div>
  );
}

function OperationHistory({
  operations,
  page,
  error,
  isLoadingMore,
  onLoadMore,
  onOpen,
}: {
  operations: TargetOperationRecord[];
  page: PageSummary | undefined;
  error: string | undefined;
  isLoadingMore: boolean;
  onLoadMore: (cursor: string) => void;
  onOpen: (operation: TargetOperationRecord) => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const columns = useMemo<DataGridColumn<TargetOperationRecord>[]>(() => [
    {
      id: "operation",
      header: copy.operation,
      isRowHeader: true,
      minWidth: 190,
      cell: (operation) => (
        <div className="min-w-0 py-1">
          <p className="truncate text-sm font-medium text-foreground">{operationLabel(operation.operationId, language)}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{operation.requestId}</p>
        </div>
      ),
    },
    {
      id: "target",
      header: copy.target,
      minWidth: 170,
      cell: (operation) => (
        <div className="min-w-0 text-xs">
          <p className="truncate text-foreground">{operation.targetName}</p>
          <p className="mt-0.5 text-muted">{operation.mode === "session" ? copy.session : copy.beacon}</p>
        </div>
      ),
    },
    {
      id: "state",
      header: copy.state,
      accessorKey: "state",
      minWidth: 150,
      cell: (operation) => <Chip color={operationStateColor(operation.state)} size="sm" variant="soft">{operationStateLabel(operation.state, copy)}</Chip>,
    },
    {
      id: "owner",
      header: copy.origin,
      minWidth: 120,
      cell: (operation) => <OwnershipChip ownership={operation.ownership} />,
    },
    {
      id: "updated",
      header: copy.updated,
      accessorKey: "updatedAt",
      allowsSorting: true,
      minWidth: 190,
      cell: (operation) => <span className="text-xs tabular-nums text-muted">{formatTimestamp(operation.updatedAt, language, copy.notReported)}</span>,
    },
  ], [copy, language]);

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-separator bg-surface" aria-labelledby="operation-history-heading">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="section-icon"><FontAwesomeIcon aria-hidden icon={faClockRotateLeft} /></span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground" id="operation-history-heading">{copy.allOperations}</h2>
            <p className="text-xs text-muted">{copy.operationsDescription}</p>
          </div>
        </div>
      </div>
      {error ? <InlineNotice tone="danger" message={error} /> : null}
      <DataGrid
        aria-label={copy.operationHistory}
        columns={columns}
        contentClassName="min-w-[820px]"
        data={operations}
        defaultSortDescriptor={{ column: "updated", direction: "descending" }}
        getRowId={(operation) => operation.requestId}
        scrollContainerClassName="max-h-[420px] overflow-auto"
        variant="secondary"
        onRowAction={(key) => {
          const operation = operations.find((item) => item.requestId === String(key));
          if (operation) onOpen(operation);
        }}
        renderEmptyState={() => (
          <EmptyState className="min-h-56 px-6 py-10" size="sm">
            <EmptyState.Media><FontAwesomeIcon aria-hidden icon={faClockRotateLeft} /></EmptyState.Media>
            <EmptyState.Content>
              <EmptyState.Title>{copy.noOperations}</EmptyState.Title>
              <EmptyState.Description>{copy.noOperationsDescription}</EmptyState.Description>
            </EmptyState.Content>
          </EmptyState>
        )}
      />
      <HistoryPagingFooter
        boundedMessage={copy.olderOperations}
        isLoadingMore={isLoadingMore}
        itemLabel={copy.operations}
        loadedCount={operations.length}
        page={page}
        onLoadMore={onLoadMore}
      />
    </section>
  );
}

function OperatorPresence({ snapshot }: { snapshot: SliverSnapshot }): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  return (
    <aside className="min-w-0 self-start overflow-hidden rounded-2xl border border-separator bg-surface" aria-labelledby="operators-heading">
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="section-icon"><FontAwesomeIcon aria-hidden icon={faUserGroup} /></span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground" id="operators-heading">{copy.operatorPresence}</h2>
          <p className="text-xs text-muted">{copy.presenceDescription}</p>
        </div>
      </div>
      {snapshot.domains.operators.error ? <InlineNotice tone="danger" message={snapshot.domains.operators.error} /> : null}
      <ScrollShadow className="max-h-[360px] overflow-y-auto" hideScrollBar={false} size={20}>
        {snapshot.operators.length > 0 ? (
          <ul className="divide-y divide-separator" aria-label={copy.connectedOperators}>
            {snapshot.operators.map((operator) => (
              <li className="flex items-center justify-between gap-3 px-4 py-3" key={operator.id}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{operator.name}</p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{operator.id}</p>
                </div>
                <Chip color={operator.online ? "success" : "default"} size="sm" variant="soft">
                  {operator.online ? copy.online : copy.offline}
                </Chip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 pb-4 text-xs leading-relaxed text-muted">{copy.noOperatorRecords}</p>
        )}
      </ScrollShadow>
    </aside>
  );
}

function BeaconTasks({
  tasks,
  page,
  error,
  isLoading,
  isLoadingMore,
  watchEnabled,
  onLoadMore,
  onOpen,
  onRefresh,
}: {
  tasks: BeaconTaskSummary[];
  page: PageSummary | undefined;
  error: string | undefined;
  isLoading: boolean;
  isLoadingMore: boolean;
  watchEnabled: boolean;
  onLoadMore: (cursor: string) => void;
  onOpen: (task: BeaconTaskSummary) => void;
  onRefresh: () => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const columns = useMemo<DataGridColumn<BeaconTaskSummary>[]>(() => [
    {
      id: "task",
      header: copy.task,
      isRowHeader: true,
      minWidth: 220,
      cell: (task) => {
        const presentation = getBeaconTaskPresentation(task, language);
        return (
          <div className="min-w-0 py-1">
            <p className="flex items-center gap-2 text-sm font-medium text-foreground">
              <FontAwesomeIcon aria-hidden className="shrink-0 text-accent" icon={presentation.icon} />
              <span className="truncate">{presentation.label}</span>
            </p>
            <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{task.taskId}</p>
          </div>
        );
      },
    },
    {
      id: "state",
      header: copy.state,
      accessorKey: "state",
      minWidth: 120,
      cell: (task) => <Chip color={taskStateColor(task.state)} size="sm" variant="soft">{beaconTaskStateLabel(task.state, copy)}</Chip>,
    },
    {
      id: "origin",
      header: copy.origin,
      minWidth: 120,
      cell: (task) => <OwnershipChip ownership={task.ownership} />,
    },
    {
      id: "created",
      header: copy.created,
      accessorKey: "createdAt",
      minWidth: 190,
      cell: (task) => <span className="text-xs tabular-nums text-muted">{formatTimestamp(task.createdAt, language, copy.notReported)}</span>,
    },
    {
      id: "result",
      header: copy.result,
      minWidth: 110,
      cell: (task) => <span className="text-xs text-muted">{task.resultAvailable ? copy.available : copy.pending}</span>,
    },
  ], [copy, language]);

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-separator bg-surface" aria-labelledby="beacon-tasks-heading">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="section-icon"><FontAwesomeIcon aria-hidden icon={faListCheck} /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground" id="beacon-tasks-heading">{copy.beaconTasks}</h2>
              {watchEnabled ? <Chip color="accent" size="sm" variant="soft">{copy.watching}</Chip> : null}
            </div>
            <p className="text-xs text-muted">{copy.taskMetadataDescription}</p>
          </div>
        </div>
        <Tooltip delay={250}>
          <Button aria-label={copy.refreshTasks} isDisabled={isLoadingMore} isIconOnly isPending={isLoading} size="sm" variant="ghost" onPress={onRefresh}>
            <FontAwesomeIcon aria-hidden icon={faRotate} />
          </Button>
          <Tooltip.Content>{copy.refreshTasks}</Tooltip.Content>
        </Tooltip>
      </div>
      {error ? <InlineNotice tone="danger" message={error} /> : null}
      <DataGrid
        aria-label={copy.activeTasks}
        columns={columns}
        contentClassName="min-w-[760px]"
        data={tasks}
        getRowId={(task) => task.taskId}
        scrollContainerClassName="max-h-[380px] overflow-auto"
        variant="secondary"
        onRowAction={(key) => {
          const task = tasks.find((item) => item.taskId === String(key));
          if (task) onOpen(task);
        }}
        renderEmptyState={() => (
          <EmptyState className="min-h-48 px-6 py-10" size="sm">
            <EmptyState.Media><FontAwesomeIcon aria-hidden icon={faListCheck} /></EmptyState.Media>
            <EmptyState.Content>
              <EmptyState.Title>{copy.noTasks}</EmptyState.Title>
              <EmptyState.Description>{copy.noTasksDescription}</EmptyState.Description>
            </EmptyState.Content>
          </EmptyState>
        )}
      />
      <HistoryPagingFooter
        boundedMessage={copy.olderTasks}
        isLoadingMore={isLoadingMore}
        itemLabel={copy.beaconTasksLower}
        loadedCount={tasks.length}
        page={page}
        onLoadMore={onLoadMore}
      />
    </section>
  );
}

function HistoryPagingFooter({
  boundedMessage,
  isLoadingMore,
  itemLabel,
  loadedCount,
  page,
  onLoadMore,
}: {
  boundedMessage: string;
  isLoadingMore: boolean;
  itemLabel: string;
  loadedCount: number;
  page: PageSummary | undefined;
  onLoadMore: (cursor: string) => void;
}): React.JSX.Element | null {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const number = new Intl.NumberFormat(language);
  if (!page) return null;
  const nextCursor = page.nextCursor;
  const total = Math.max(page.total, loadedCount);
  const isBounded = page.truncated && nextCursor === undefined;
  const boundedPrefix = loadedCount < page.total
    ? formatMessage(copy.boundedShowing, { visible: number.format(loadedCount), total: number.format(page.total), items: itemLabel })
    : copy.truncatedNoCursor;

  return (
    <>
      {isBounded ? <InlineNotice tone="warning" message={`${boundedPrefix}${boundedMessage}`} /> : null}
      <div className="flex min-h-12 items-center justify-between gap-3 border-t border-separator px-4 py-2.5">
        <p className="text-xs tabular-nums text-muted" aria-live="polite">
          {formatMessage(copy.showingCount, { visible: number.format(loadedCount), total: number.format(total), items: itemLabel })}
        </p>
        {nextCursor !== undefined ? (
          <Button
            isPending={isLoadingMore}
            size="sm"
            variant="tertiary"
            onPress={() => onLoadMore(nextCursor)}
          >
            {formatMessage(copy.loadMore, { items: itemLabel })}
          </Button>
        ) : null}
      </div>
    </>
  );
}

export function OperationDetailModal({
  isCurrent,
  operation,
  onChanged,
  onOpenChange,
}: {
  isCurrent: () => boolean;
  operation: TargetOperationRecord | undefined;
  onChanged: (operation: TargetOperationRecord) => void;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element | null {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const [isCanceling, setIsCanceling] = useState(false);
  if (!operation) return null;

  const cancel = async () => {
    setIsCanceling(true);
    try {
      const result = await window.sliver.cancelTargetOperation({ requestId: operation.requestId });
      if (!isCurrent()) return;
      if (!result.ok || !result.value) {
        toast.danger(copy.cancelOperationFailed, { description: result.error });
        return;
      }
      onChanged(result.value);
    } catch (error) {
      if (isCurrent()) toast.danger(copy.cancelOperationFailed, { description: errorMessage(error) });
    } finally {
      setIsCanceling(false);
    }
  };

  return (
    <Modal.Backdrop isOpen variant="blur" onOpenChange={onOpenChange}>
      <Modal.Container placement="center" scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-[720px]">
          <Modal.CloseTrigger isDisabled={isCanceling} />
          <Modal.Header className="flex-row items-start pr-8">
            <Modal.Icon className="bg-accent-soft text-accent-soft-foreground"><FontAwesomeIcon aria-hidden icon={operationIcon(operation.operationId)} /></Modal.Icon>
            <div className="min-w-0 flex-1">
              <Modal.Heading>{operationLabel(operation.operationId, language)}</Modal.Heading>
              <p className="mt-1 truncate font-mono text-xs text-muted">{operation.requestId}</p>
            </div>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            <div className="grid gap-3 rounded-xl bg-default p-4 text-sm sm:grid-cols-2">
              <DetailItem label={copy.target} value={operation.targetName} />
              <DetailItem label={copy.state} value={operationStateLabel(operation.state, copy)} />
              <DetailItem label={copy.backend} value={operation.backend.server} mono />
              <DetailItem label={copy.operator} value={operation.backend.operator} />
              <DetailItem label={copy.created} value={formatTimestamp(operation.createdAt, language, copy.notReported)} />
              <DetailItem label={copy.updated} value={formatTimestamp(operation.updatedAt, language, copy.notReported)} />
              <DetailItem label={copy.attempts} value={String(operation.attempts)} mono />
              <DetailItem label={copy.taskId} value={operation.taskId ?? copy.synchronous} mono />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Chip color={operationStateColor(operation.state)} size="sm" variant="soft">{operationStateLabel(operation.state, copy)}</Chip>
              <OwnershipChip ownership={operation.ownership} />
              {operation.progress ? (
                <span className="text-xs tabular-nums text-muted">
                  {operation.progress.completedUnits}{operation.progress.totalUnits === undefined ? "" : ` / ${operation.progress.totalUnits}`}
                  {operation.progress.message ? ` · ${operation.progress.message}` : ""}
                </span>
              ) : null}
            </div>
            {operation.message ? <InlineNotice tone={operation.state === "failed" ? "danger" : "default"} message={operation.message} /> : null}
            <DispositionView disposition={operation.disposition} />
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="tertiary">{copy.close}</Button>
            {isOperationCancelable(operation) ? (
              <Button isPending={isCanceling} variant="danger-soft" onPress={() => void cancel()}>
                <FontAwesomeIcon aria-hidden icon={faBan} /> {copy.cancelOperation}
              </Button>
            ) : null}
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function TaskDetailModal({
  isCurrent,
  task,
  onChanged,
  onOpenChange,
}: {
  isCurrent: () => boolean;
  task: BeaconTaskDetail | undefined;
  onChanged: (task: BeaconTaskDetail) => void;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element | null {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const [isCanceling, setIsCanceling] = useState(false);
  if (!task) return null;
  const presentation = getBeaconTaskPresentation(task, language);

  const cancel = async () => {
    setIsCanceling(true);
    try {
      const result = await window.sliver.cancelBeaconTask({ taskId: task.taskId });
      if (!isCurrent()) return;
      if (!result.ok || !result.value) {
        toast.danger(copy.cancelTaskFailed, { description: result.error });
        return;
      }
      onChanged({ ...task, ...result.value });
    } catch (error) {
      if (isCurrent()) toast.danger(copy.cancelTaskFailed, { description: errorMessage(error) });
    } finally {
      setIsCanceling(false);
    }
  };

  return (
    <Modal.Backdrop isOpen variant="blur" onOpenChange={onOpenChange}>
      <Modal.Container placement="center" scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-[680px]">
          <Modal.CloseTrigger isDisabled={isCanceling} />
          <Modal.Header className="flex-row items-start pr-8">
            <Modal.Icon className="bg-accent-soft text-accent-soft-foreground"><FontAwesomeIcon aria-hidden icon={presentation.icon} /></Modal.Icon>
            <div className="min-w-0 flex-1">
              <Modal.Heading>{presentation.label}</Modal.Heading>
              <p className="mt-1 truncate font-mono text-xs text-muted">{task.taskId}</p>
            </div>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            <div className="grid gap-3 rounded-xl bg-default p-4 text-sm sm:grid-cols-2">
              <DetailItem label={copy.state} value={beaconTaskStateLabel(task.state, copy)} />
              <DetailItem label={copy.operation} value={task.operationId ? operationLabel(task.operationId, language) : copy.externalUnknown} />
              <DetailItem label={copy.created} value={formatTimestamp(task.createdAt, language, copy.notReported)} />
              <DetailItem label={copy.sent} value={formatTimestamp(task.sentAt, language, copy.notReported)} />
              <DetailItem label={copy.completed} value={formatTimestamp(task.completedAt, language, copy.notReported)} />
              <DetailItem label={copy.localRequest} value={task.localRequestId ?? copy.notLocallyOwned} mono />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Chip color={taskStateColor(task.state)} size="sm" variant="soft">{beaconTaskStateLabel(task.state, copy)}</Chip>
              <OwnershipChip ownership={task.ownership} />
            </div>
            {task.error ? <InlineNotice tone="danger" message={task.error} /> : null}
            <DispositionView disposition={task.disposition} hideTitle />
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="tertiary">{copy.close}</Button>
            {task.state === "pending" ? (
              <>
                {!task.cancellation.available && task.cancellation.reason ? (
                  <p className="mr-auto max-w-sm text-xs text-muted">{task.cancellation.reason}</p>
                ) : null}
                <Button
                  isDisabled={!task.cancellation.available}
                  isPending={isCanceling}
                  variant="danger-soft"
                  onPress={() => void cancel()}
                >
                  <FontAwesomeIcon aria-hidden icon={faBan} /> {copy.cancelTask}
                </Button>
              </>
            ) : null}
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

export function DestructiveReviewModal({
  plan,
  result,
  isExecuting,
  onConfirm,
  onOpenChange,
}: {
  plan: TargetActionPlan | undefined;
  result: TargetActionExecutionResult | undefined;
  isExecuting: boolean;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element | null {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const number = new Intl.NumberFormat(language);
  if (!plan) return null;
  return (
    <Modal.Backdrop isOpen variant="blur" onOpenChange={onOpenChange}>
      <Modal.Container placement="center" scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-[680px]">
          <Modal.CloseTrigger isDisabled={isExecuting} />
          <Modal.Header className="flex-row items-start pr-8">
            <Modal.Icon className="bg-danger-soft text-danger-soft-foreground"><FontAwesomeIcon aria-hidden icon={faTriangleExclamation} /></Modal.Icon>
            <div className="min-w-0 flex-1">
              <Modal.Heading>{result ? copy.actionResults : formatMessage(copy.reviewAction, { action: targetActionLabel(plan.impact.actionId, copy).toLocaleLowerCase(language) })}</Modal.Heading>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                {result ? copy.serverOutcomes : plan.impact.warning}
              </p>
            </div>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            <div className="grid gap-3 rounded-xl bg-default p-4 text-sm sm:grid-cols-2">
              <DetailItem label={copy.server} value={plan.impact.backend.server} mono />
              <DetailItem label={copy.operator} value={plan.impact.backend.operator} />
              <DetailItem
                label={copy.targets}
                value={plan.impact.truncated
                  ? `${plan.impact.targets.length} of ${plan.impact.totalTargets}`
                  : String(plan.impact.totalTargets)}
                mono
              />
              <DetailItem label={copy.reviewExpires} value={formatTimestamp(plan.expiresAt, language, copy.notReported)} />
            </div>
            <ScrollShadow className="max-h-64 overflow-y-auto rounded-xl bg-default" hideScrollBar={false} size={20}>
              <ul className="divide-y divide-separator" aria-label={copy.affectedTargets}>
                {(result?.outcomes ?? plan.impact.targets.map((target) => ({ target, status: undefined }))).map((item) => (
                  <li className="flex items-center justify-between gap-3 px-4 py-3" key={targetRowKey(item.target)}>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{item.target.name || item.target.hostname}</p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{item.target.id}</p>
                      {"error" in item && item.error ? <p className="mt-1 text-xs text-danger">{item.error}</p> : null}
                    </div>
                    {item.status ? <Chip color={actionOutcomeColor(item.status)} size="sm" variant="soft">{actionOutcomeLabel(item.status, copy)}</Chip> : <Chip size="sm" variant="soft">{item.target.mode === "session" ? copy.session : copy.beacon}</Chip>}
                  </li>
                ))}
              </ul>
            </ScrollShadow>
            {!result ? (
              <InlineNotice
                tone="danger"
                message={plan.impact.truncated
                  ? formatMessage(copy.truncatedReview, { shown: number.format(plan.impact.targets.length), more: number.format(plan.impact.totalTargets - plan.impact.targets.length) })
                  : copy.exactReview}
              />
            ) : null}
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" isDisabled={isExecuting} variant="tertiary">{result ? copy.done : copy.cancel}</Button>
            {!result ? (
              <Button isPending={isExecuting} variant="danger-soft" onPress={onConfirm}>
                <FontAwesomeIcon aria-hidden icon={faTriangleExclamation} /> {targetActionLabel(plan.impact.actionId, copy)}
              </Button>
            ) : null}
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function DispositionView({ disposition, hideTitle = false }: {
  disposition: OperationDisposition | undefined;
  hideTitle?: boolean;
}): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  if (!disposition) {
    return (
      <div className="rounded-xl bg-default px-4 py-4 text-sm text-muted">
        {copy.noDecodedResult}
      </div>
    );
  }
  if (disposition.kind === "inline-text") {
    return (
      <div>
        <p className="mb-2 text-xs font-semibold text-foreground">{copy.decodedOutput}</p>
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-default p-4 font-mono text-xs leading-relaxed text-foreground">{disposition.text}</pre>
        {disposition.truncated ? <p className="mt-2 text-xs text-warning">{copy.outputTruncated}</p> : null}
      </div>
    );
  }
  if (disposition.kind === "table") {
    return (
      <div className="overflow-auto rounded-xl bg-default">
        <table className="w-full min-w-[480px] text-left text-xs">
          <thead><tr>{disposition.columns.map((column) => <th className="px-3 py-2 font-medium text-muted" key={column}>{column}</th>)}</tr></thead>
          <tbody>{disposition.rows.map((row, rowIndex) => (
            <tr className="border-t border-separator" key={rowIndex}>
              {row.map((value, columnIndex) => <td className="px-3 py-2 text-foreground" key={columnIndex}>{String(value ?? "")}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    );
  }
  if (disposition.kind === "structured-detail") {
    return (
      <div className="rounded-xl bg-default p-4">
        {!hideTitle ? <p className="text-xs font-semibold text-foreground">{disposition.title}</p> : null}
        <dl className={`${hideTitle ? "" : "mt-3 "}grid gap-3 sm:grid-cols-2`}>
          {disposition.fields.map((field) => <DetailItem key={field.label} label={field.label} value={String(field.value ?? "")} />)}
        </dl>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3 rounded-xl bg-default p-4">
      <FontAwesomeIcon aria-hidden className="mt-0.5 text-accent" icon={faFileCode} />
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{dispositionLabel(disposition.kind, copy)}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">{copy.binaryHandleDescription}</p>
        {"suggestedFileName" in disposition ? <p className="mt-2 truncate font-mono text-xs text-foreground">{disposition.suggestedFileName}</p> : null}
      </div>
    </div>
  );
}

function MaintenanceMenu({
  disabled,
  mode,
  onAction,
}: {
  disabled: boolean;
  mode: TargetMode;
  onAction: (action: DestructiveTargetActionId) => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  return (
    <Dropdown>
      <Button isDisabled={disabled} size="sm" variant="tertiary">
        <FontAwesomeIcon aria-hidden icon={faBroom} /> {copy.maintenance} <FontAwesomeIcon aria-hidden icon={faChevronDown} />
      </Button>
      <Dropdown.Popover className="min-w-60" placement="bottom end">
        <Dropdown.Menu aria-label={copy.targetMaintenance} onAction={(key) => onAction(String(key) as DestructiveTargetActionId)}>
          {mode === "session" ? (
            <Dropdown.Item id="sessions.prune-dead" textValue={copy.pruneDeadSessions} variant="danger">
              <FontAwesomeIcon aria-hidden className="text-danger" icon={faComputer} />
              <Label>{copy.pruneDeadSessions}</Label>
            </Dropdown.Item>
          ) : (
            <Dropdown.Item id="beacons.prune-overdue" textValue={copy.pruneOverdueBeacons} variant="danger">
              <FontAwesomeIcon aria-hidden className="text-danger" icon={faSatellite} />
              <Label>{copy.pruneOverdueBeacons}</Label>
            </Dropdown.Item>
          )}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function OwnershipChip({ ownership }: { ownership: TargetOperationRecord["ownership"] }): React.JSX.Element {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const verifiedActor = ownership.actor.attribution === "verified" ? ownership.actor.name : copy.unknownActor;
  return (
    <Tooltip delay={250}>
      <Chip color={ownership.origin === "local" ? "accent" : "default"} size="sm" variant="soft">
        {ownership.origin === "local"
          ? copy.thisWindow
          : ownership.origin === "external"
            ? copy.external
            : copy.unknownOrigin}
      </Chip>
      <Tooltip.Content>{verifiedActor}</Tooltip.Content>
    </Tooltip>
  );
}

function lifecycleCapabilityId(action: DestructiveTargetActionId): TargetCapabilityId {
  if (action === "target.kill") return "target.terminate";
  if (action === "session.close") return "session.close";
  if (action === "beacon.remove") return "beacon.remove";
  throw new Error(`Unsupported singular target action: ${action}`);
}

function TargetCatalogPaging({
  filter,
  sessionsLoaded,
  beaconsLoaded,
  sessionPage,
  beaconPage,
  loadingModes,
  disabled,
  onLoadMore,
}: {
  filter: TargetModeFilter;
  sessionsLoaded: number;
  beaconsLoaded: number;
  sessionPage: PageSummary;
  beaconPage: PageSummary;
  loadingModes: ReadonlySet<TargetMode>;
  disabled: boolean;
  onLoadMore: (mode: TargetMode, cursor: string) => void;
}): React.JSX.Element | null {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const language = useApplicationLanguage();
  const number = new Intl.NumberFormat(language);
  const showSessions = filter !== "beacon" && sessionPage.truncated;
  const showBeacons = filter !== "session" && beaconPage.truncated;
  const sessionCursor = sessionPage.nextCursor;
  const beaconCursor = beaconPage.nextCursor;
  if (!showSessions && !showBeacons) return null;
  const loaded = filter === "session"
    ? sessionsLoaded
    : filter === "beacon"
      ? beaconsLoaded
      : sessionsLoaded + beaconsLoaded;
  const total = filter === "session"
    ? sessionPage.total
    : filter === "beacon"
      ? beaconPage.total
      : sessionPage.total + beaconPage.total;
  const itemLabel = filter === "session" ? copy.sessionsLower : filter === "beacon" ? copy.beaconsLower : copy.targetsLower;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <p className="text-xs tabular-nums text-muted" role="status">{formatMessage(copy.showingCount, { visible: number.format(loaded), total: number.format(total), items: itemLabel })}</p>
      <div className="flex flex-wrap items-center gap-2">
        {showSessions && sessionCursor ? (
          <Button
            isDisabled={disabled || loadingModes.has("session")}
            isPending={loadingModes.has("session")}
            size="sm"
            variant="secondary"
            onPress={() => onLoadMore("session", sessionCursor)}
          >
            {formatMessage(copy.loadMore, { items: copy.sessionsLower })}
          </Button>
        ) : null}
        {showBeacons && beaconCursor ? (
          <Button
            isDisabled={disabled || loadingModes.has("beacon")}
            isPending={loadingModes.has("beacon")}
            size="sm"
            variant="secondary"
            onPress={() => onLoadMore("beacon", beaconCursor)}
          >
            {formatMessage(copy.loadMore, { items: copy.beaconsLower })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function targetCatalogIdentity(snapshot: SliverSnapshot, mode: TargetMode): string {
  return [
    snapshot.connection.epoch ?? "disconnected",
    snapshot.connection.incarnation ?? 0,
    mode,
    mode === "session" ? snapshot.domains.sessions.revision : snapshot.domains.beacons.revision,
  ].join(":");
}

function buildBeaconMenu(snapshot: SliverSnapshot): BeaconMenuModel {
  const refs = new Map<string, TargetRef>();
  for (const ref of snapshot.targetContext.selectableTargets) {
    if (ref.mode === "beacon" && ref.backendEpoch === snapshot.connection.epoch) refs.set(targetRowKey(ref), ref);
  }
  const activeRef = snapshot.targetContext.activeTarget;
  if (activeRef?.mode === "beacon" && activeRef.backendEpoch === snapshot.connection.epoch) {
    refs.set(targetRowKey(activeRef), activeRef);
  }
  const summaries = new Map<string, BeaconSummary>();
  for (const summary of [...snapshot.beacons, ...snapshot.domains.beacons.items]) {
    summaries.set(targetRowKey(summary), summary);
  }
  const activeSummary = snapshot.targetContext.activeTargetSummary;
  if (activeSummary?.mode === "beacon") summaries.set(targetRowKey(activeSummary), activeSummary);
  const options: BeaconSwitchOption[] = [];
  for (const [key, summary] of summaries) {
    const ref = refs.get(key);
    if (ref) options.push({ summary, ref });
  }
  const total = Math.max(snapshot.domains.beacons.page.total, summaries.size, refs.size);
  return {
    options,
    total,
    isTruncated: snapshot.domains.beacons.page.truncated || total > options.length,
  };
}

function seedTargetInventory(snapshot: SliverSnapshot, mode: TargetMode): TargetInventoryState {
  const refs: Record<string, TargetRef> = {};
  for (const ref of snapshot.targetContext.selectableTargets) refs[`${ref.mode}:${ref.id}`] = ref;
  if (snapshot.targetContext.activeTarget) {
    refs[`${snapshot.targetContext.activeTarget.mode}:${snapshot.targetContext.activeTarget.id}`] =
      snapshot.targetContext.activeTarget;
  }
  const sessions = [...snapshot.sessions];
  const beacons = [...snapshot.beacons];
  const active = snapshot.targetContext.activeTargetSummary;
  if (active?.mode === "session" && !sessions.some((target) => target.id === active.id)) sessions.push(active);
  if (active?.mode === "beacon" && !beacons.some((target) => target.id === active.id)) beacons.push(active);
  return {
    identity: targetCatalogIdentity(snapshot, mode),
    sessions,
    beacons,
    refs,
    sessionPage: { ...snapshot.domains.sessions.page },
    beaconPage: { ...snapshot.domains.beacons.page },
  };
}

function emptyTargetInventory(identity: string): TargetInventoryState {
  return {
    identity,
    sessions: [],
    beacons: [],
    refs: {},
    sessionPage: { limit: 100, total: 0, truncated: false },
    beaconPage: { limit: 100, total: 0, truncated: false },
  };
}

function targetModesForFilter(filter: TargetModeFilter): TargetMode[] {
  if (filter === "all") return ["session", "beacon"];
  return [filter];
}

function DomainNotice({
  status,
  error,
  mode,
  truncated,
}: {
  status: "loading" | "error" | "unsupported" | "ready";
  error: string | undefined;
  mode: TargetMode;
  truncated: boolean;
}): React.JSX.Element | null {
  const copy = useLocalizedCopy(TARGETS_COPY);
  const label = mode === "session" ? copy.session.toLowerCase() : copy.beacon.toLowerCase();
  const plural = mode === "session" ? copy.sessionsLower : copy.beaconsLower;
  if (status === "loading") return <InlineNotice tone="default" message={formatMessage(copy.updatingInventory, { mode: label })} pending />;
  if (status === "unsupported") return <InlineNotice tone="warning" message={error ?? formatMessage(copy.inventoryUnsupported, { mode: label })} />;
  if (status === "error") return <InlineNotice tone="danger" message={error ?? formatMessage(copy.inventoryUpdateFailed, { mode: label })} />;
  if (truncated) return <InlineNotice tone="default" message={formatMessage(copy.additionalAvailable, { mode: plural })} />;
  return null;
}

function InlineNotice({
  message,
  tone,
  pending = false,
}: {
  message: string;
  tone: "default" | "warning" | "danger";
  pending?: boolean;
}): React.JSX.Element {
  const style = tone === "danger"
    ? "bg-danger-soft text-danger-soft-foreground"
    : tone === "warning"
      ? "bg-warning-soft text-warning-soft-foreground"
      : "bg-default text-muted";
  return (
    <div className={`flex items-start gap-2.5 px-4 py-3 text-xs leading-relaxed ${style}`} role={tone === "danger" ? "alert" : "status"}>
      <FontAwesomeIcon aria-hidden className={pending ? "mt-0.5 animate-spin" : "mt-0.5"} icon={pending ? faCircleNotch : tone === "danger" ? faTriangleExclamation : faCircleInfo} />
      <p>{message}</p>
    </div>
  );
}

function DetailItem({ label, value, mono = false, className = "" }: { label: string; value: string; mono?: boolean; className?: string }): React.JSX.Element {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className={`mt-0.5 break-words text-xs text-foreground ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

function appendUnique<T>(current: T[], incoming: T[], keyFor: (item: T) => string): T[] {
  const seen = new Set(current.map(keyFor));
  return [
    ...current,
    ...incoming.filter((item) => {
      const key = keyFor(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  ];
}

export async function openOperationDetail(
  operation: TargetOperationRecord,
  setOperation: (operation: TargetOperationRecord) => void,
  isCurrent: () => boolean,
  copy: TargetsCopy = TARGETS_COPY.en,
): Promise<void> {
  try {
    const result = await window.sliver.getTargetOperation({ requestId: operation.requestId });
    if (!isCurrent()) return;
    if (!result.ok || !result.value) {
      toast.danger(copy.loadOperationFailed, { description: result.error });
      return;
    }
    setOperation(result.value);
  } catch (error) {
    if (!isCurrent()) return;
    toast.danger(copy.loadOperationFailed, { description: errorMessage(error) });
  }
}

async function openTaskDetail(
  task: BeaconTaskSummary,
  setTask: (task: BeaconTaskDetail) => void,
  isCurrent: () => boolean,
  copy: TargetsCopy = TARGETS_COPY.en,
): Promise<boolean | undefined> {
  try {
    const result = await window.sliver.getBeaconTask({ taskId: task.taskId });
    if (!isCurrent()) return undefined;
    if (!result.ok || !result.value) {
      toast.danger(copy.loadTaskFailed, { description: result.error });
      return false;
    }
    setTask(result.value);
    return true;
  } catch (error) {
    if (!isCurrent()) return undefined;
    toast.danger(copy.loadTaskFailed, { description: errorMessage(error) });
    return false;
  }
}

function operationInputFromDraft(draft: OperationDraft, copy: TargetsCopy): TargetOperationInput {
  switch (draft.operationId) {
    case "target.ping":
      return { operationId: "target.ping" };
    case "target.rename": {
      const name = draft.name.trim();
      if (!name) throw new Error(copy.enterTargetName);
      return { operationId: "target.rename", name };
    }
    case "target.env-set": {
      const name = draft.name.trim();
      if (!name) throw new Error(copy.enterVariableName);
      return { operationId: "target.env-set", name, value: draft.value };
    }
    case "target.env-unset": {
      const name = draft.name.trim();
      if (!name) throw new Error(copy.enterVariableName);
      return { operationId: "target.env-unset", name };
    }
    case "beacon.reconfigure": {
      const reconnectIntervalSeconds = optionalInteger(draft.reconnectIntervalSeconds, copy.reconnectSeconds, 1, copy);
      const intervalSeconds = optionalInteger(draft.intervalSeconds, copy.intervalSeconds, 1, copy);
      const jitterSeconds = optionalInteger(draft.jitterSeconds, copy.jitterSeconds, 1, copy);
      if (reconnectIntervalSeconds === undefined && intervalSeconds === undefined && jitterSeconds === undefined) {
        throw new Error(copy.changeBeaconSetting);
      }
      return {
        operationId: "beacon.reconfigure",
        ...(reconnectIntervalSeconds === undefined ? {} : { reconnectIntervalSeconds }),
        ...(intervalSeconds === undefined ? {} : { intervalSeconds }),
        ...(jitterSeconds === undefined ? {} : { jitterSeconds }),
      };
    }
    case "beacon.open-session":
      return {
        operationId: "beacon.open-session",
        delaySeconds: requiredInteger(draft.delaySeconds, copy.delaySeconds, 0, copy),
      };
    case "beacon.filesystem.pwd":
    case "beacon.filesystem.ls":
    case "beacon.process.list":
    case "beacon.network.interfaces":
    case "beacon.environment.list":
    case "beacon.identity.whoami":
    case "beacon.network.netstat":
    case "beacon.filesystem.mount":
    case "beacon.filesystem.memfiles":
    case "beacon.filesystem.cat":
    case "beacon.filesystem.head":
    case "beacon.filesystem.tail":
    case "beacon.filesystem.grep":
    case "beacon.registry.read":
    case "beacon.registry.list-subkeys":
    case "beacon.registry.list-values":
    case "beacon.registry.write":
    case "beacon.registry.create":
    case "beacon.registry.delete":
    case "beacon.service.list":
    case "beacon.service.info":
    case "beacon.service.start":
    case "beacon.service.stop":
      throw new Error(copy.useTaskWorkspace);
  }
}

function optionalInteger(value: string, label: string, minimum: number, copy: TargetsCopy): number | undefined {
  if (!value.trim()) return undefined;
  return requiredInteger(value, label, minimum, copy);
}

function requiredInteger(value: string, label: string, minimum: number, copy: TargetsCopy): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) throw new Error(formatMessage(copy.integerMinimum, { label, minimum: String(minimum) }));
  return parsed;
}

function targetDomainStatus(snapshot: SliverSnapshot, mode: TargetMode): "loading" | "error" | "unsupported" | "ready" {
  const status = mode === "session" ? snapshot.domains.sessions.status : snapshot.domains.beacons.status;
  if (status === "loading") return "loading";
  if (status === "error") return "error";
  if (status === "unsupported") return "unsupported";
  return "ready";
}

function capabilityLabel(id: TargetCapabilityId, copy: TargetsCopy): string {
  return ({
    "target.ping": copy.ping,
    "target.rename": copy.rename,
    "target.terminate": copy.terminate,
    "target.task.execute": copy.executeTasks,
    "target.environment.write": copy.environment,
    "session.close": copy.closeSession,
    "beacon.remove": copy.removeBeacon,
    "beacon.reconfigure": copy.reconfigure,
    "beacon.open-session": copy.openSession,
    "beacon.tasks.read": copy.readTasks,
    "beacon.tasks.cancel": copy.cancelTasks,
  } as const)[id];
}

function operationIcon(operationId: OperationRecordId): typeof faPlay {
  if (operationId === "target.ping") return faBolt;
  if (operationId === "target.rename") return faPen;
  if (operationId === "target.env-set" || operationId === "target.env-unset") return faTerminal;
  if (operationId === "beacon.reconfigure") return faWrench;
  return faCodeBranch;
}

function targetActionLabel(action: DestructiveTargetActionId, copy: TargetsCopy): string {
  return ({
    "target.kill": copy.killTarget,
    "session.close": copy.closeSession,
    "beacon.remove": copy.removeBeacon,
    "sessions.prune-dead": copy.pruneDeadSessions,
    "beacons.prune-overdue": copy.pruneOverdueBeacons,
  } as const)[action];
}

function targetBackendIncarnation(snapshot: SliverSnapshot): string {
  return snapshot.connection.epoch === undefined
    ? "disconnected"
    : `${snapshot.connection.epoch}:${snapshot.connection.incarnation ?? 0}:${snapshot.connection.server ?? ""}:${snapshot.connection.configName ?? ""}`;
}

function targetRefIdentity(target: TargetRef | null | undefined): string | undefined {
  return target
    ? `${target.backendEpoch}:${target.mode}:${target.id}:${target.fingerprint}`
    : undefined;
}

function shouldReplaceOperationRecord(current: TargetOperationRecord, next: TargetOperationRecord): boolean {
  if (next.updatedAt !== current.updatedAt) return next.updatedAt > current.updatedAt;
  return operationStateProgress(next.state) >= operationStateProgress(current.state);
}

function operationStateProgress(state: TargetOperationRecord["state"]): number {
  if (state === "queued") return 0;
  if (state === "submitting") return 1;
  if (state === "submitted") return 2;
  if (state === "running") return 3;
  if (state === "cancel-requested") return 4;
  return 5;
}

function actionOutcomeColor(status: TargetActionExecutionResult["outcomes"][number]["status"]): "success" | "danger" | "warning" | "default" {
  if (status === "succeeded") return "success";
  if (status === "failed") return "danger";
  if (status === "outcome-unknown") return "warning";
  return "default";
}

function dispositionLabel(kind: OperationDisposition["kind"], copy: TargetsCopy): string {
  if (kind === "native-save") return copy.nativeSave;
  if (kind === "loot-save") return copy.lootSave;
  if (kind === "binary-preview") return copy.binaryPreview;
  if (kind === "stream-attachment") return copy.streamAttachment;
  return copy.decodedResult;
}

function beaconTaskStateLabel(state: BeaconTaskState, copy: TargetsCopy): string {
  if (state === "pending") return copy.pending;
  if (state === "sent") return copy.sent;
  if (state === "completed") return copy.completedState;
  if (state === "canceled") return copy.canceled;
  if (state === "failed") return copy.failed;
  return copy.unknown;
}

function actionOutcomeLabel(status: TargetActionExecutionResult["outcomes"][number]["status"], copy: TargetsCopy): string {
  if (status === "succeeded") return copy.succeeded;
  if (status === "failed") return copy.failed;
  if (status === "skipped") return copy.skipped;
  return copy.outcomeUnknown;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
