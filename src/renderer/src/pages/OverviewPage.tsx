import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { EvaStatTile } from "../eva/upstream/sync/stat-tile";
import { EvaStatusPlate } from "../eva/upstream/sync/status-plate";
import { useEvaInterface } from "../eva/use-eva-interface";
import { Button, Chip, Label, ListBox, SearchField, Select, Switch, toast } from "../eva/controls";
import { faCloudArrowUp, faCopy, faDesktop, faList, faPen, faPlay, faRotate, faServer, faShieldHalved, faStop, faTerminal, faTrashCan, faUserPlus } from "@fortawesome/free-solid-svg-icons";
import type { ManagedServerReference, SliverSnapshot } from "../../../shared/contracts";
import type { CloudDeploymentNavigationRequest } from "../../../shared/cloud-deployment-ipc";
import type { BeaconSummary, SessionSummary, TargetRef } from "../../../shared/target-contracts";
import type { TopologyDocument, TopologyEdge, TopologyNode, TopologyProperty } from "../../../shared/topology-contracts";
import {
  DEFAULT_APPLICATION_OVERVIEW_SETTINGS,
  type ApplicationOverviewSettings,
} from "../../../shared/application-settings-contracts";
import { ApplicationContextMenuScope, type ApplicationContextMenuAction } from "../components/ApplicationContextMenu";
import { useApplicationSettings } from "../components/ApplicationSettingsProvider";
import { useSessionContextActions } from "../components/useSessionContextActions";
import { sessionContextMenuActions } from "../components/session-context-menu-actions";
import { isUsableConnection } from "../connection-status";
import { createOverviewTopology, overviewTopologyScopeId } from "../topology/overview-topology";
import { OFFLINE_OPERATOR_FILTER_KIND, projectTopology, type TopologyFilters } from "../topology/topology-projection";
import { TopologyGraph, type TopologySelection } from "../topology/TopologyGraph";
import { TopologyIcon } from "../topology/TopologyIcon";
import { OverviewCheckinStrips } from "../topology/OverviewCheckinStrips";
import { useOverviewDeadlines } from "../topology/use-overview-deadlines";
import {
  localizeTopologyDocument,
  topologyEdgeStateLabel,
  topologyFreshnessLabel,
  topologyKindLabel,
} from "../topology/topology-localization";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { OVERVIEW_COPY, type OverviewCopy } from "../i18n/overview-copy";
import { TOPOLOGY_COPY } from "../i18n/topology-copy";
import { formatMessage } from "../i18n/messages";

interface OverviewPageProps {
  snapshot: SliverSnapshot;
  onSnapshot: (snapshot: SliverSnapshot) => void;
  onNavigate: (view: "operations" | "sessions" | "beacons") => void;
  onOpenSession?: (session: SessionSummary, target: TargetRef) => void;
  onOpenBeacon?: (beacon: BeaconSummary, target: TargetRef) => void;
}

export function OverviewPage({ snapshot, onSnapshot, onNavigate, onOpenSession, onOpenBeacon }: OverviewPageProps) {
  const copy = useLocalizedCopy(OVERVIEW_COPY);
  const language = useApplicationLanguage();
  const latestSnapshot = useRef(snapshot);
  latestSnapshot.current = snapshot;
  const openingRdp = useRef(false);
  const [rdpPending, setRdpPending] = useState(false);
  const { actionsForTarget, dialogs } = useSessionContextActions({
    snapshot, onSnapshot,
    ...(onOpenSession ? { onOpenSession } : {}),
    ...(onOpenBeacon ? { onOpenBeacon } : {}),
  });
  const previous = useRef<SliverSnapshot | null>(null);
  const source = useMemo(() => {
    if (overviewTopologyScopeId(snapshot) !== "disconnected") {
      previous.current = snapshot;
      return snapshot;
    }
    if (!previous.current) return snapshot;
    return {
      ...previous.current,
      connection: { ...previous.current.connection, status: snapshot.connection.status },
      eventStream: snapshot.eventStream,
    };
  }, [snapshot]);
  const topology = useMemo(() => createOverviewTopology(source), [source]);
  const decorateNode = useCallback((node: TopologyNode, content: ReactNode): ReactNode => {
    const currentScope = overviewTopologyScopeId(snapshot) === topology.scope.id;
    if (node.kind === "cloud" && node.role === "group") {
      return <ApplicationContextMenuScope builtInPolicy="inspect-only" actions={[{
        id: "cloud.deployments",
        label: copy.deployments,
        icon: faCloudArrowUp,
        onAction: async () => {
          try {
            const result = await window.sliver.openCloudDeploymentWindow();
            if (!result.ok) toast.danger(copy.openDeploymentsFailed, { description: result.error });
          } catch (error) {
            toast.danger(copy.openDeploymentsFailed, {
              description: error instanceof Error ? error.message : String(error),
            });
          }
        },
      }]}>{content}</ApplicationContextMenuScope>;
    }
    if (node.kind === "server" && node.resource?.kind === "server") {
      return <ApplicationContextMenuScope builtInPolicy="inspect-only" actions={serverContextMenuActions({
        managed: currentScope ? snapshot.connection.managedServer : null,
        canViewJobs: currentScope && isUsableConnection(snapshot.connection.status),
        onViewJobs: () => onNavigate("operations"),
        copy,
      })}>{content}</ApplicationContextMenuScope>;
    }
    // Resolve display identities against the current main-issued inventory. The
    // JSON model never carries action capabilities, including in retained views.
    // Stale event telemetry does not revoke a target's main-issued reference.
    if ((node.kind !== "session" && node.kind !== "beacon") ||
      (node.resource?.kind !== "session" && node.resource?.kind !== "beacon")) return content;
    const mode = node.resource.kind;
    const target = currentScope && isUsableConnection(snapshot.connection.status)
      ? snapshot.targetContext.selectableTargets.find((ref) =>
          ref.mode === mode && ref.id === node.resource?.id && ref.backendEpoch === snapshot.connection.epoch)
      : undefined;
    const targetActions = target ? actionsForTarget(target) : [];
    const actions = targetActions.length ? [...targetActions] : sessionContextMenuActions({
      target: undefined, mode, activeTarget: null, capabilities: [], disabled: true,
      showUnavailable: true, onAction: () => undefined, language,
    });
    const summary = (mode === "session" ? source.domains.sessions.items : source.domains.beacons.items)
      .find((item) => item.id === node.resource?.id);
    if (summary?.os.toLowerCase().startsWith("windows")) {
      actions.splice(2, 0, {
        id: "target.rdp", label: mode === "beacon" ? copy.rdpLiveSession : copy.rdp, icon: faDesktop,
        isDisabled: rdpPending || !target || !currentRdpSession(snapshot, target),
        onAction: async () => {
          if (!target || openingRdp.current) return;
          const current = latestSnapshot.current;
          const ref = current.targetContext.selectableTargets.find((item) =>
            item.mode === target.mode && item.id === target.id && item.backendEpoch === target.backendEpoch && item.fingerprint === target.fingerprint);
          if (!ref || !currentRdpSession(current, ref)) return;
          openingRdp.current = true; setRdpPending(true);
          try {
            const result = await window.sliver.openTargetRdpWindow(ref);
            if (!result.ok) toast.danger(copy.openRdpFailed, { description: result.error });
          } catch (error) {
            toast.danger(copy.openRdpFailed, { description: error instanceof Error ? error.message : String(error) });
          } finally { openingRdp.current = false; setRdpPending(false); }
        },
      });
    }
    return <ApplicationContextMenuScope actions={actions}>{content}</ApplicationContextMenuScope>;
  }, [actionsForTarget, copy, language, onNavigate, rdpPending, snapshot, source, topology.scope.id]);
  return <>
    <OverviewDocument key={topology.scope.id} document={topology} onNavigate={onNavigate} decorateNode={decorateNode}
      onDeadlineExpired={refreshDueBeaconInventory} />
    {dialogs}
  </>;
}

function currentRdpSession(snapshot: SliverSnapshot, target: TargetRef): boolean {
  if (target.mode !== "session" || target.backendEpoch !== snapshot.connection.epoch || !isUsableConnection(snapshot.connection.status)) return false;
  const session = snapshot.domains.sessions.items.find((item) => item.id === target.id);
  return session?.liveness === "active" && session.os.toLowerCase().startsWith("windows");
}

function serverContextMenuActions({ managed, canViewJobs, onViewJobs, copy }: {
  managed: ManagedServerReference | null;
  canViewJobs: boolean;
  onViewJobs: () => void;
  copy: OverviewCopy;
}): ApplicationContextMenuAction[] {
  const state = managed?.overview?.instanceState;
  const running = state === "running";
  const stopped = state === "stopped" || state === "deallocated";
  const canCopyPublicIp = Boolean(managed?.overview?.publicIpAddress?.trim());
  const sshUnavailable = state !== undefined && !running;
  const lifecycleAction = running ? "stop" : "start";
  type CloudAction = Extract<CloudDeploymentNavigationRequest, { view: "deployments" }>["action"] | "firewall" | "software";
  const cloudAction = (
    action: CloudAction,
    label: string,
    icon: ApplicationContextMenuAction["icon"],
    disabled = false,
  ): ApplicationContextMenuAction => ({
    id: `server.${action}`,
    label,
    ...(icon ? { icon } : {}),
    isDisabled: !managed || disabled,
    onAction: async () => {
      if (!managed || disabled) return;
      const request: CloudDeploymentNavigationRequest = action === "firewall" || action === "software"
        ? { view: action, deploymentId: managed.deploymentId }
        : { view: "deployments", deploymentId: managed.deploymentId, action };
      try {
        const result = await window.sliver.openCloudDeploymentWindow(request);
        if (!result.ok) toast.danger(copy.serverActionFailed, { description: result.error });
      } catch (error) {
        toast.danger(copy.serverActionFailed, {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
  });
  return [{
    id: "server.jobs",
    label: copy.viewJobs,
    icon: faList,
    isDisabled: !canViewJobs,
    onAction: () => { if (canViewJobs) onViewJobs(); },
  },
  cloudAction("ssh", copy.ssh, faTerminal, sshUnavailable),
  {
    id: "server.copy-ssh-command",
    label: copy.copySsh,
    icon: faCopy,
    isDisabled: !managed || sshUnavailable,
    onAction: async () => {
      if (!managed || sshUnavailable) return;
      try {
        const result = await window.sliver.copyManagedServerSshCommand({ deploymentId: managed.deploymentId });
        if (result.ok) toast.success(copy.sshCopied);
        else toast.danger(copy.copySshFailed, { description: result.error });
      } catch (error) {
        toast.danger(copy.copySshFailed, {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
  },
  cloudAction("firewall", copy.firewall, faShieldHalved),
  cloudAction("software", copy.deployRedirector, faServer, !running || !canCopyPublicIp),
  cloudAction("operator", copy.addOperator, faUserPlus, state !== undefined && !running),
  { ...cloudAction("rename", copy.rename, faPen), separatorBefore: true },
  {
    id: "server.copy-public-ip",
    label: copy.copyPublicIp,
    icon: faCopy,
    isDisabled: !managed || !canCopyPublicIp,
    onAction: async () => {
      if (!managed || !canCopyPublicIp) return;
      try {
        const result = await window.sliver.copyManagedServerPublicIp({ deploymentId: managed.deploymentId });
        if (result.ok) toast.success(copy.publicIpCopied);
        else toast.danger(copy.copyPublicIpFailed, { description: result.error });
      } catch (error) {
        toast.danger(copy.copyPublicIpFailed, {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
  },
  { ...cloudAction(lifecycleAction, running ? copy.stop : copy.start, running ? faStop : faPlay, !running && !stopped), separatorBefore: true },
  cloudAction("reboot", copy.reboot, faRotate, !running),
  { ...cloudAction("terminate", copy.terminate, faTrashCan), variant: "danger" },
  ];
}

function refreshDueBeaconInventory(): void {
  // Inventory arrives on the normal snapshot stream. Periodic refresh also covers a failed read.
  void window.sliver.refresh("beacons").catch(() => {});
}

/** The view consumes the JSON document only; it knows nothing about RPCs or providers. */
export function OverviewDocument({ document: sourceDocument, onNavigate, decorateNode, onDeadlineExpired }: {
  document: TopologyDocument;
  onDeadlineExpired?: () => void;
  onNavigate?: OverviewPageProps["onNavigate"];
  decorateNode?: (node: TopologyNode, content: ReactNode) => ReactNode;
}) {
  const copy = useLocalizedCopy(OVERVIEW_COPY);
  const language = useApplicationLanguage();
  const eva = useEvaInterface();
  const resourceLabelId = useId();
  const document = useOverviewDeadlines(sourceDocument, eva, onDeadlineExpired);
  const searchDocument = useMemo(() => localizeTopologyDocument(document, language), [document, language]);
  const number = new Intl.NumberFormat(language);
  const [query, setQuery] = useState("");
  const [overview, setOverview] = useOverviewSettings();
  const selectedKinds = useMemo<TopologyFilters["kinds"]>(() =>
    typeof overview.kinds === "string" ? overview.kinds : new Set(overview.kinds), [overview.kinds]);
  const selectedStatuses = useMemo<TopologyFilters["statuses"]>(() =>
    overview.statuses === "all" ? "all" : new Set(overview.statuses), [overview.statuses]);
  const presentation = overview.presentation;
  const animateSessions = overview.lightning;
  const sidebarDisabled = overview.sidebarDisabled;
  const setSelectedKinds = (value: TopologyFilters["kinds"]): void =>
    setOverview("kinds", typeof value === "string" ? value : [...value]);
  const setSelectedStatuses = (value: TopologyFilters["statuses"]): void =>
    setOverview("statuses", value === "all" ? value : [...value] as ApplicationOverviewSettings["statuses"]);
  const [selection, setSelection] = useState<TopologySelection>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const projection = useMemo(() => {
    const projected = projectTopology(document, { query, kinds: selectedKinds, statuses: selectedStatuses, expanded }, searchDocument);
    return { ...projected, document: localizeTopologyDocument(projected.document, language) };
  }, [document, query, selectedKinds, selectedStatuses, expanded, language, searchDocument]);
  const kinds = useMemo(() => [...new Set(document.nodes.flatMap((node) =>
    node.kind === "operator" ? ["operator", OFFLINE_OPERATOR_FILTER_KIND] : [node.filterKind ?? node.kind]))].sort(), [document.nodes]);
  const kindValue = selectedKinds === "default"
    ? kinds.includes(OFFLINE_OPERATOR_FILTER_KIND) ? new Set(kinds.filter((kind) => kind !== OFFLINE_OPERATOR_FILTER_KIND)) : "all"
    : selectedKinds;
  const selectedNode = selection?.type === "node" ? projection.document.nodes.find((node) => node.id === selection.id) : undefined;
  const selectedEdge = selection?.type === "edge" ? projection.document.edges.find((edge) => edge.id === selection.id) : undefined;
  const inspectorOpen = Boolean(selectedNode || selectedEdge) && (!sidebarDisabled || presentation === "list");
  const members = selectedNode ? projection.groups.get(selectedNode.id) : undefined;
  useEffect(() => {
    if (selection && !selectedNode && !selectedEdge) setSelection(null);
  }, [selection, selectedNode, selectedEdge]);

  const filtering = Boolean(query || selectedKinds !== "default" || selectedStatuses !== "all");
  const visibleNotices = searchDocument.notices.filter((notice) => notice.severity === "warning");
  const resourceCount = document.nodes.filter((node) => node.role === "resource").length;
  const connectionLabel = document.scope.connected ? copy.connected : copy.lastKnown;
  const updated = document.updatedAt ? new Date(document.updatedAt) : null;
  const updatedLabel = updated && Number.isFinite(updated.getTime()) ? updated.toLocaleTimeString(language) : copy.notObserved;

  return <section className="overview-page" aria-label={copy.overview} data-animate-sessions={animateSessions}>
    <div className="overview-page__heading">
      <div><h1>{copy.overview}</h1><p>{copy.subtitle}</p></div>
      <div className="overview-page__summary">
        {eva ? <>
          <EvaStatTile
            role="group"
            aria-labelledby={resourceLabelId}
            label={<span id={resourceLabelId}>{copy.infrastructureResources}</span>}
            value={number.format(resourceCount)}
          />
          <EvaStatusPlate label={connectionLabel} tone={document.scope.connected ? "ok" : "neutral"} live={false} />
        </> : <>
          <span>{formatMessage(copy.resourceCount, { count: number.format(resourceCount) })}</span>
          <Chip size="sm" color={document.scope.connected ? "success" : "default"} variant="soft">{connectionLabel}</Chip>
        </>}
      </div>
    </div>
    <div className="overview-toolbar">
      <SearchField aria-label={copy.search} value={query} onChange={setQuery} className="overview-search" variant="secondary">
        <SearchField.Group><SearchField.SearchIcon /><SearchField.Input placeholder={copy.searchPlaceholder} /><SearchField.ClearButton /></SearchField.Group>
      </SearchField>
      <OverviewFilter label={copy.infrastructureType} noun="types" value={kindValue} onChange={setSelectedKinds}
        options={kinds.map((value): [string, string] => [value, value === OFFLINE_OPERATOR_FILTER_KIND ? copy.operatorOffline : topologyKindLabel(value, language)])} />
      <OverviewFilter label={copy.status} noun="states" value={selectedStatuses} onChange={setSelectedStatuses}
        options={[["healthy", copy.healthy], ["warning", copy.needsAttention], ["inactive", copy.inactive], ["unknown", copy.unknown]]} />
      <Switch size="sm" className="overview-animation-toggle" isSelected={animateSessions} onChange={(value) => setOverview("lightning", value)}
        isDisabled={presentation !== "graph"}>
        <Switch.Content>
          <Label>{copy.lightning}</Label>
          <Switch.Control><Switch.Thumb /></Switch.Control>
        </Switch.Content>
      </Switch>
      <Switch size="sm" className="overview-animation-toggle" isSelected={sidebarDisabled} onChange={(value) => setOverview("sidebarDisabled", value)}
        isDisabled={presentation !== "graph"}>
        <Switch.Content>
          <Label>{copy.disableSidebar}</Label>
          <Switch.Control><Switch.Thumb /></Switch.Control>
        </Switch.Content>
      </Switch>
      <div className="overview-view-controls" role="group" aria-label={copy.presentation}>
        {eva && presentation === "graph" && <Button size="sm" variant={overview.logicFlow ? "secondary" : "ghost"}
          aria-pressed={overview.logicFlow} onPress={() => setOverview("logicFlow", !overview.logicFlow)}>{copy.logicFlow}</Button>}
        <Button size="sm" variant={presentation === "graph" ? "secondary" : "ghost"} aria-pressed={presentation === "graph"} onPress={() => setOverview("presentation", "graph")}>{copy.graph}</Button>
        <Button size="sm" variant={presentation === "list" ? "secondary" : "ghost"} aria-pressed={presentation === "list"} onPress={() => setOverview("presentation", "list")}>{copy.list}</Button>
      </div>
    </div>
    {filtering ? <div className="overview-filter-summary" role="status">
      <span>{formatMessage(copy.matchCount, { count: number.format(projection.matchCount) })}{query.trim() ? copy.contextIncluded : ""}</span>
      <Button size="sm" variant="ghost" onPress={() => { setQuery(""); setSelectedKinds("default"); setSelectedStatuses("all"); }}>{copy.clearFilters}</Button>
    </div> : null}
    {visibleNotices.length ? <div className="overview-notices" aria-label={copy.topologyStatus}>
      {visibleNotices.map((notice) => <p key={notice.id} data-severity={notice.severity}>{notice.message}</p>)}
    </div> : null}
    <div className="overview-workspace">
      <div className="overview-workspace__view">
        {presentation === "graph"
          ? <TopologyGraph logicFlow={eva && overview.logicFlow} document={projection.document} selection={selection} onSelect={setSelection} inspectorOpen={inspectorOpen}
              {...(decorateNode ? { decorateNode } : {})} />
          : <TopologyList document={projection.document} selection={selection} onSelect={setSelection} />}
      </div>
      {inspectorOpen ? <aside className="overview-inspector" aria-label={copy.infrastructureDetails}>
        <div className="overview-inspector__heading"><h2>{selectedNode ? copy.resourceDetails : copy.connectionDetails}</h2>
          <Button size="sm" variant="ghost" onPress={() => setSelection(null)}>{copy.close}</Button>
        </div>
        {selectedNode ? <>
          <div className="overview-inspector__identity"><span><TopologyIcon name={selectedNode.icon} /></span>
            <div><p>{topologyKindLabel(selectedNode.kind, language)}</p><h3>{selectedNode.label}</h3></div>
          </div>
          {selectedNode.subtitle ? <p className="overview-inspector__description">{selectedNode.subtitle}</p> : null}
          <PropertyList properties={[
            { label: copy.status, value: selectedNode.statusLabel },
            { label: copy.data, value: topologyFreshnessLabel(selectedNode.freshness, language) },
            ...selectedNode.properties,
          ]} />
          {members ? <Button variant="secondary" onPress={() => {
            setExpanded((current) => new Set([...current, selectedNode.id])); setSelection(null);
          }}>{formatMessage(copy.expandResources, { count: number.format(members.length) })}</Button> : null}
          {onNavigate && selectedNode.resource?.kind === "session" ? <Button variant="secondary" onPress={() => onNavigate("sessions")}>{copy.browseSessions}</Button> : null}
          {onNavigate && selectedNode.resource?.kind === "beacon" ? <Button variant="secondary" onPress={() => onNavigate("beacons")}>{copy.browseBeacons}</Button> : null}
          {onNavigate && selectedNode.resource?.kind === "server" ? <Button variant="secondary" onPress={() => onNavigate("operations")}>{copy.viewJobsListeners}</Button> : null}
        </> : null}
        {selectedEdge ? <ConnectionDetails edge={selectedEdge} document={projection.document} /> : null}
      </aside> : null}
    </div>
    {eva && <OverviewCheckinStrips key={document.scope.id} nodes={document.nodes}
      visibleNodes={projection.document.nodes} groups={projection.groups} />}
    <div className="overview-footer">
      <div className="overview-legend"><span><i className="overview-legend__line" />{copy.liveConnection}</span><span><i className="overview-legend__line overview-legend__line--periodic" />{copy.periodicCheckin}</span>
        {projection.document.edges.some((edge) => edge.role === "relationship") ? <span><i className="overview-legend__line overview-legend__line--association" />{copy.association}</span> : null}
        <span>{copy.pulse}</span></div>
      {expanded.size ? <Button size="sm" variant="ghost" onPress={() => { setExpanded(new Set()); setSelection(null); }}>{copy.collapseCollections}</Button> : null}
      <span title={document.updatedAt ?? undefined}>{formatMessage(copy.updated, { time: updatedLabel })}</span>
    </div>
  </section>;
}

type PendingOverviewSettings = Partial<{
  [Key in keyof ApplicationOverviewSettings]: {
    readonly id: number;
    readonly value: ApplicationOverviewSettings[Key];
  };
}>;

/** Keep controls responsive while settings load or an atomic save is pending. */
function useOverviewSettings(): [
  ApplicationOverviewSettings,
  <Key extends keyof ApplicationOverviewSettings>(key: Key, value: ApplicationOverviewSettings[Key]) => void,
] {
  const applicationSettings = useApplicationSettings();
  const [pending, setPending] = useState<PendingOverviewSettings>({});
  const nextId = useRef(0);
  const sent = useRef<Partial<Record<keyof ApplicationOverviewSettings, number>>>({});
  const saved = applicationSettings?.isReady ? applicationSettings.settings.overview : DEFAULT_APPLICATION_OVERVIEW_SETTINGS;
  const overview: ApplicationOverviewSettings = {
    kinds: pending.kinds?.value ?? saved.kinds,
    statuses: pending.statuses?.value ?? saved.statuses,
    lightning: pending.lightning?.value ?? saved.lightning,
    logicFlow: pending.logicFlow?.value ?? saved.logicFlow,
    sidebarDisabled: pending.sidebarDisabled?.value ?? saved.sidebarDisabled,
    presentation: pending.presentation?.value ?? saved.presentation,
  };

  useEffect(() => {
    if (!applicationSettings?.isReady) return;
    for (const key of Object.keys(pending) as (keyof ApplicationOverviewSettings)[]) {
      const entry = pending[key];
      if (!entry || sent.current[key] === entry.id) continue;
      sent.current[key] = entry.id;
      const clearPending = (): void => {
        setPending((current) => {
          if (current[key]?.id !== entry.id) return current;
          const next = { ...current };
          delete next[key];
          return next;
        });
      };
      void applicationSettings.updateSettings((current) => ({
        ...current,
        overview: { ...current.overview, [key]: entry.value },
      })).then(clearPending, clearPending);
    }
  }, [applicationSettings, pending]);

  const update = <Key extends keyof ApplicationOverviewSettings>(key: Key, value: ApplicationOverviewSettings[Key]): void => {
    setPending((current) => ({ ...current, [key]: { id: ++nextId.current, value } }));
  };
  return [overview, update];
}

function OverviewFilter({ label, noun, value, onChange, options }: {
  label: string;
  noun: "types" | "states";
  value: "all" | ReadonlySet<string>;
  onChange: (value: "all" | ReadonlySet<string>) => void;
  options: [string, string][];
}) {
  const copy = useLocalizedCopy(OVERVIEW_COPY);
  const language = useApplicationLanguage();
  const allKey = "__all__";
  const allLabel = noun === "types" ? copy.allTypes : copy.allStates;
  const selectedOptions = value === "all" ? options : options.filter(([id]) => value.has(id));
  const summary = value === "all" ? allLabel : selectedOptions.length === 0 ? (noun === "types" ? copy.noTypes : copy.noStates)
    : selectedOptions.length === 1 ? selectedOptions[0]![1] : formatMessage(noun === "types" ? copy.typesSelected : copy.statesSelected, {
      count: new Intl.NumberFormat(language).format(selectedOptions.length),
    });
  return <Select aria-label={label} className="overview-filter" selectionMode="multiple" shouldCloseOnSelect={false}
    value={value === "all" ? [allKey, ...options.map(([id]) => id)] : options.filter(([id]) => value.has(id)).map(([id]) => id)}
    onChange={(keys) => {
      const next = new Set(keys.map(String));
      // The aggregate option toggles all choices; individual choices remain
      // independently checked, including when starting from "All".
      if (value === "all" && !next.has(allKey)) { onChange(new Set()); return; }
      if (value !== "all" && next.has(allKey)) { onChange("all"); return; }
      const visibleKinds = new Set(options.map(([id]) => id));
      const unavailable = value === "all" ? [] : [...value].filter((id) => !visibleKinds.has(id));
      const selected = new Set([...unavailable, ...options.filter(([id]) => next.has(id)).map(([id]) => id)]);
      onChange(selected.size === options.length && unavailable.length === 0 ? "all" : selected);
    }} variant="secondary">
    <Select.Trigger><Select.Value>{summary}</Select.Value><Select.Indicator /></Select.Trigger>
    <Select.Popover className="overview-filter__popover"><ListBox selectionMode="multiple" selectionBehavior="toggle">
      <ListBox.Item id={allKey} textValue={allLabel}><Label>{allLabel}</Label><ListBox.ItemIndicator /></ListBox.Item>
      {options.map(([id, text]) =>
        <ListBox.Item key={id} id={id} textValue={text}><Label>{text}</Label><ListBox.ItemIndicator /></ListBox.Item>)}
    </ListBox></Select.Popover>
  </Select>;
}

function TopologyList({ document, selection, onSelect }: {
  document: TopologyDocument; selection: TopologySelection; onSelect: (selection: TopologySelection) => void;
}) {
  const copy = useLocalizedCopy(OVERVIEW_COPY);
  const language = useApplicationLanguage();
  return <div className="overview-list"><table aria-label={copy.infrastructureResources}>
    <thead><tr><th>{copy.resource}</th><th>{copy.type}</th><th>{copy.status}</th><th>{copy.data}</th></tr></thead>
    <tbody>{document.nodes.map((node) => <tr key={node.id} data-selected={selection?.type === "node" && selection.id === node.id}>
      <td><Button variant="ghost" onPress={() => onSelect({ type: "node", id: node.id })}><TopologyIcon name={node.icon} /><span>{node.label}</span></Button></td>
      <td>{topologyKindLabel(node.kind, language)}</td><td>{node.statusLabel}</td><td>{topologyFreshnessLabel(node.freshness, language)}</td>
    </tr>)}</tbody>
  </table>
    {!document.nodes.length ? <p className="overview-list__empty">{copy.noMatching}</p> : null}
    {document.edges.length ? <div className="overview-list__connections"><h2>{copy.connections}</h2>{document.edges.filter((edge) => edge.role !== "containment").map((edge) => <Button key={edge.id} variant="ghost" onPress={() => onSelect({ type: "edge", id: edge.id })}>
      {document.nodes.find((node) => node.id === edge.source)?.label} — {edge.label} — {document.nodes.find((node) => node.id === edge.target)?.label}
    </Button>)}</div> : null}
  </div>;
}

function ConnectionDetails({ edge, document }: { edge: TopologyEdge; document: TopologyDocument }) {
  const copy = useLocalizedCopy(OVERVIEW_COPY);
  const language = useApplicationLanguage();
  return <><h3>{edge.label}</h3><p className="overview-inspector__description">{edge.description}</p>
    <PropertyList properties={[
      { label: copy.from, value: document.nodes.find((node) => node.id === edge.source)?.label ?? edge.source },
      { label: copy.to, value: document.nodes.find((node) => node.id === edge.target)?.label ?? edge.target },
      { label: copy.state, value: topologyEdgeStateLabel(edge.state, language) }, { label: copy.data, value: topologyFreshnessLabel(edge.freshness, language) },
      ...(edge.activityAt ? [{ label: copy.lastObserved, value: edge.activityAt }] : []), ...edge.properties,
    ]} />
  </>;
}

function PropertyList({ properties }: { properties: readonly TopologyProperty[] }) {
  const copy = useLocalizedCopy(OVERVIEW_COPY);
  const topologyCopy = useLocalizedCopy(TOPOLOGY_COPY);
  const language = useApplicationLanguage();
  return <dl className="overview-properties">{properties.map((property, index) => <div key={`${index}:${property.label}`}>
    <dt>{property.label}</dt><dd>{property.value === null ? copy.notReported
      : language !== "en" && typeof property.value === "number" ? new Intl.NumberFormat(language).format(property.value)
        : language !== "en" && typeof property.value === "boolean" ? property.value ? topologyCopy.yes : topologyCopy.no
          : String(property.value)}</dd>
  </div>)}</dl>;
}
