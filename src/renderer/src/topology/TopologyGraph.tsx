import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, BaseEdge, Handle, MiniMap,
  Position, getSmoothStepPath, useNodesInitialized, useNodesStore, useReactFlow, useUpdateNodeInternals, useViewportStore,
  type Edge, type EdgeProps, type Node, type NodeProps, type OnEdgesChange, type OnNodesChange, type Viewport,
} from "@xyflow/react";
import { Button } from "../eva/controls";
import { EvaFlowLink, EvaFlowStack } from "../eva/upstream/flow";
import ELK, { type ELK as ElkEngine } from "elkjs/lib/elk-api.js";
import type { TopologyDocument, TopologyEdge, TopologyNode } from "../../../shared/topology-contracts";
import { createElkGraph, extractTopologyLayout, topologyLayoutInput, type LayoutNode, type TopologyLayoutInput } from "./topology-layout-input";
import { spreadLocalRedirectors } from "./spread-local-redirectors";
import { TopologyIcon } from "./TopologyIcon";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { TOPOLOGY_COPY, type TopologyCopy } from "../i18n/topology-copy";
import "./logic-flow.css";

type NodeDecorator = (node: TopologyNode, content: ReactNode) => ReactNode;
type GraphNode = Node<{ resource: TopologyNode; decorateNode?: NodeDecorator; connectionHandles?: string[] }, "resource" | "enclosure">;
type GraphEdge = Edge<{ relationship: TopologyEdge }, "relationship">;
export type TopologySelection = { type: "node" | "edge"; id: string } | null;
interface CachedViewport {
  value: Viewport;
  source: "automatic" | "user";
  structureKey: string;
}
interface GeometryCache { layouts: Map<string, LayoutNode[]>; viewport?: CachedViewport }
// Window-local display state only. No infrastructure data is written to disk.
const geometryCache = new Map<string, GeometryCache>();
const LogicFlowContext = createContext(false);

function topologyKindLabel(kind: string, copy: TopologyCopy): string {
  if (copy === TOPOLOGY_COPY.en) return kind.replace(/[-_]/gu, " ");
  const labels: Record<string, string> = {
    client: copy.client,
    server: copy.server,
    cloud: copy.cloud,
    session: copy.session,
    beacon: copy.beacon,
    operator: copy.operator,
    egress: copy.egress,
    crackstation: copy.crackstation,
    "external-builder": copy.externalBuilder,
    "http-redirector": copy.httpRedirector,
    relay: copy.pivotRelay,
    "aws-gpu": copy.gpu,
    "alb-redirector": copy.loadBalancer,
  };
  return labels[kind] ?? kind.replace(/[-_]/gu, " ");
}

function topologyFreshnessLabel(freshness: TopologyNode["freshness"], copy: TopologyCopy): string {
  if (copy === TOPOLOGY_COPY.en) return freshness;
  return freshness === "current" ? copy.current : freshness === "stale" ? copy.stale : copy.unknown;
}

// React Flow interpolates identifiers into DOM selectors. Keep its identifiers
// selector-safe while preserving arbitrary JSON identities in resource data.
function flowElementId(id: string): string { return encodeURIComponent(id); }

function cacheForScope(scopeId: string): GeometryCache {
  const existing = geometryCache.get(scopeId);
  if (existing) return existing;
  const cache: GeometryCache = { layouts: new Map() };
  geometryCache.set(scopeId, cache);
  while (geometryCache.size > 8) geometryCache.delete(geometryCache.keys().next().value!);
  return cache;
}

function cacheGeometry(scopeId: string, key: string, nodes: LayoutNode[]): GeometryCache {
  const cache = cacheForScope(scopeId);
  cache.layouts.delete(key);
  cache.layouts.set(key, nodes);
  while (cache.layouts.size > 24) cache.layouts.delete(cache.layouts.keys().next().value!);
  return cache;
}

const ResourceNode = memo(function ResourceNode({ id, data, selected }: NodeProps<GraphNode>) {
  const node = data.resource;
  const logicFlow = useContext(LogicFlowContext);
  const copy = useLocalizedCopy(TOPOLOGY_COPY);
  const compact = useViewportStore((state) => state.transform[2] < 0.55);
  const updateNodeInternals = useUpdateNodeInternals();
  const handlesKey = JSON.stringify(data.connectionHandles);
  useEffect(() => { updateNodeInternals(id); }, [id, handlesKey, logicFlow, updateNodeInternals]);
  const kind = topologyKindLabel(node.kind, copy);
  const status = node.freshness === "current" ? node.statusLabel : `${node.statusLabel} · ${topologyFreshnessLabel(node.freshness, copy)}`;
  const content = (
    <div className={logicFlow ? "topology-logic-node" : "topology-node"} data-testid="topology-node" data-kind={node.kind} data-selected={selected} data-status={node.status}
      data-freshness={node.freshness} data-compact={compact}>
      {node.kind === "session" ? <svg className="topology-node__lightning" aria-hidden="true" focusable="false"
        viewBox="-14 -14 264 140" preserveAspectRatio="none">
        <path pathLength="100" d="M -7 42 L -10 32 L -5 28 L -9 18 L 2 9 L 3 1 L 20 -5 L 36 -3 L 44 -10 L 51 -4 L 72 -7 L 80 -3 L 96 -8 L 108 -6" />
        <path pathLength="100" d="M 128 -6 L 143 -9 L 150 -3 L 166 -7 L 176 -4 L 187 -10 L 196 -4 L 218 -5 L 229 3 L 235 5 L 241 21 L 238 28 L 245 36 L 243 43" />
        <path pathLength="100" d="M 243 70 L 247 80 L 240 86 L 244 94 L 234 102 L 230 112 L 212 117 L 201 114 L 190 122 L 182 116 L 165 120 L 151 115 L 140 121 L 128 118" />
        <path pathLength="100" d="M 108 118 L 95 121 L 85 115 L 70 120 L 59 116 L 46 122 L 37 116 L 19 118 L 6 111 L 0 110 L -6 96 L -3 86 L -10 80 L -7 70" />
      </svg> : null}
      <Handle type="target" position={Position.Left} isConnectable={false} />
      {logicFlow ? <EvaFlowStack
        name={node.label}
        icon={<TopologyIcon name={node.icon} />}
        compact={compact}
        selected={selected}
        cells={[
          { id: "kind", label: kind, hideWhenCompact: true },
          ...(node.subtitle ? [{ id: "subtitle", label: node.subtitle, hideWhenCompact: node.kind !== "http-redirector" }] : []),
          { id: "status", label: status },
        ]}
      /> : <>
        <div className="topology-node__identity">
          <span className="topology-node__icon"><TopologyIcon name={node.icon} /></span>
          <div className="topology-node__text">
            <span className="topology-node__kind">
              {node.kind === "session" || node.kind === "beacon"
                ? <TopologyIcon name={node.kind} className="topology-node__kind-icon" /> : null}
              {kind}
            </span>
            <strong title={node.label}>{node.label}</strong>
          </div>
        </div>
        <p className="topology-node__subtitle" title={node.subtitle}>{node.subtitle || node.statusLabel}</p>
        <div className="topology-node__status"><span className="topology-status-dot" />{status}</div>
      </>}
      <Handle type="source" position={Position.Right} isConnectable={false} />
      {data.connectionHandles?.map((id, index, handles) => <Handle key={id} id={id} type="source"
        position={Position.Right} isConnectable={false} style={{ top: `${20 + (index + 1) * 60 / (handles.length + 1)}%` }} />)}
    </div>
  );
  return data.decorateNode ? data.decorateNode(node, content) : content;
});

const EnclosureNode = memo(function EnclosureNode({ data, selected }: NodeProps<GraphNode>) {
  const node = data.resource;
  const content = <div className="topology-enclosure" data-testid="topology-node" data-provider={node.provider} data-kind={node.kind} data-selected={selected}>
    {node.kind === "egress" ? <Handle type="target" position={Position.Left} isConnectable={false} /> : null}
    <div className="topology-enclosure__heading">
      <span className="topology-enclosure__icon"><TopologyIcon name={node.icon} /></span>
      <div><strong title={node.label}>{node.label}</strong><p title={node.subtitle || node.statusLabel}>{node.subtitle || node.statusLabel}</p></div>
    </div>
  </div>;
  return data.decorateNode ? data.decorateNode(node, content) : content;
});

const RelationshipEdge = memo(function RelationshipEdge(props: EdgeProps<GraphEdge>) {
  const edge = props.data?.relationship;
  const logicFlow = useContext(LogicFlowContext);
  const previousActivity = useRef(edge?.activityAt);
  const [pulsing, setPulsing] = useState(false);
  useEffect(() => {
    setPulsing(false);
    if (!edge?.activityAt || previousActivity.current === edge.activityAt) return;
    const previousTime = previousActivity.current ? Date.parse(previousActivity.current) : 0;
    previousActivity.current = edge.activityAt;
    if (edge.role !== "communication" || edge.freshness !== "current" || !(Date.parse(edge.activityAt) > previousTime)) return;
    setPulsing(true);
    const timer = window.setTimeout(() => setPulsing(false), 1400);
    return () => window.clearTimeout(timer);
  }, [edge?.activityAt, edge?.freshness]);
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX: props.sourceX, sourceY: props.sourceY, targetX: props.targetX, targetY: props.targetY,
    sourcePosition: props.sourcePosition, targetPosition: props.targetPosition, borderRadius: logicFlow ? 2 : 18,
  });
  const edgeProps = {
    id: props.id, path, label: edge?.label, labelX, labelY, interactionWidth: 24,
    className: `topology-edge topology-edge--${edge?.role === "communication" ? edge.state : "association"}${pulsing ? " topology-edge--pulse" : ""}`,
  };
  if (logicFlow) return <EvaFlowLink {...edgeProps} />;
  return <BaseEdge {...edgeProps}
    labelShowBg labelBgPadding={[7, 4]} labelBgBorderRadius={5} />;
});

const nodeTypes = { resource: ResourceNode, enclosure: EnclosureNode };
const edgeTypes = { relationship: RelationshipEdge };

interface TopologyGraphProps {
  document: TopologyDocument;
  logicFlow?: boolean;
  selection: TopologySelection;
  onSelect: (selection: TopologySelection) => void;
  /** Opening details requests a fit after the available canvas has resized. */
  inspectorOpen?: boolean;
  /** Optional UI decoration; never included in the JSON topology document. */
  decorateNode?: NodeDecorator;
}

export function TopologyGraph(props: TopologyGraphProps) {
  return <ReactFlowProvider key={props.document.scope.id}>
    <LogicFlowContext value={props.logicFlow ?? false}><GraphCanvas {...props} /></LogicFlowContext>
  </ReactFlowProvider>;
}

function GraphCanvas({ document, selection, onSelect, decorateNode, inspectorOpen = false }: TopologyGraphProps) {
  const logicFlow = useContext(LogicFlowContext);
  const copy = useLocalizedCopy(TOPOLOGY_COPY);
  const flow = useReactFlow<GraphNode, GraphEdge>();
  const canvasRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const select = useCallback((next: TopologySelection) => {
    // React Flow can emit selection and deselection in separate callbacks in
    // the same batch. Clearing the old item must not clear the new selection.
    selectionRef.current = next;
    onSelect(next);
  }, [onSelect]);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const nodesRef = useRef(nodes);
  const [geometry, setGeometry] = useState<LayoutNode[]>([]);
  const [layoutError, setLayoutError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(0);
  const [fitRevision, setFitRevision] = useState(0);
  const [fitInspector, setFitInspector] = useState(false);
  const [cancelledFitRevision, setCancelledFitRevision] = useState(0);
  const graph = topologyLayoutInput(document);
  // Snapshot ordering changes are metadata updates, not a new layout request.
  graph.nodes.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  graph.edges.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  const structureKey = JSON.stringify(graph);
  const scopeId = document.scope.id;
  const resetRef = useRef(0);
  const viewportEstablished = useRef(Boolean(geometryCache.get(scopeId)?.viewport));
  const [userViewport, setUserViewport] = useState(geometryCache.get(scopeId)?.viewport?.source === "user");
  const fitStructureKey = useRef(structureKey);
  const rememberViewport = useCallback((source: CachedViewport["source"] = "user", key = structureKey) => {
    viewportEstablished.current = true;
    cacheForScope(scopeId).viewport = { value: flow.getViewport(), source, structureKey: key };
    if (source === "user") setUserViewport(true);
  }, [flow, scopeId, structureKey]);
  const rememberAutomaticViewport = useCallback(() => {
    const source = cacheForScope(scopeId).viewport?.source === "user" ? "user" : "automatic";
    rememberViewport(source, fitStructureKey.current);
    setFitInspector(false);
  }, [rememberViewport, scopeId]);
  const fitAvailableSpace = useCallback(() => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    const controls = controlsRef.current?.getBoundingClientRect();
    const inspector = inspectorOpen
      ? canvasRef.current?.closest(".overview-workspace")?.querySelector<HTMLElement>(".overview-inspector")?.getBoundingClientRect()
      : undefined;
    // The floating controls can wrap. A docked inspector already reduces the canvas width.
    const bottom = bounds && controls?.height ? Math.max(0, bounds.bottom - controls.top) : 0;
    const right = bounds && inspector ? Math.max(0, Math.min(bounds.width, bounds.right - inspector.left)) : 0;
    return flow.fitView({
      padding: { top: "20px", bottom: `${bottom + 20}px`, left: "20px", right: `${right + 20}px` },
      maxZoom: 1,
    });
  }, [flow, inspectorOpen]);

  useEffect(() => {
    setFitInspector(inspectorOpen);
    if (inspectorOpen) {
      fitStructureKey.current = structureKey;
      setFitRevision((value) => value + 1);
    } else setCancelledFitRevision(fitRevision);
    // Selection and metadata updates while details stay open must not refit.
  }, [inspectorOpen]);

  useEffect(() => {
    let settled = false;
    const cached = geometryCache.get(scopeId);
    const force = resetRef.current !== reset;
    resetRef.current = reset;
    const cachedLayout = cached?.layouts.get(structureKey);
    if (cachedLayout && !force) {
      setBusy(false);
      setLayoutError(undefined);
      setGeometry(cachedLayout);
      if (cached?.viewport && (cached.viewport.source === "user" || cached.viewport.structureKey === structureKey)) {
        void flow.setViewport(cached.viewport.value);
      } else {
        fitStructureKey.current = structureKey;
        setFitRevision((value) => value + 1);
      }
      return;
    }
    setBusy(true);
    setLayoutError(undefined);
    if (!graph.nodes.length) {
      setBusy(false);
      setGeometry([]);
      cacheGeometry(scopeId, structureKey, []);
      return;
    }
    let engine: ElkEngine | undefined;
    let worker: Worker | undefined;
    const terminate = () => {
      if (engine) engine.terminateWorker();
      else worker?.terminate();
    };
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      terminate();
      setBusy(false);
      setLayoutError(copy.layoutTimeout);
    }, 20_000);
    const failed = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      terminate();
      setBusy(false);
      setLayoutError(copy.layoutUnavailable);
    };
    try {
      engine = new ELK({
        algorithms: ["layered"],
        workerFactory: () => {
          worker = new Worker(new URL("./elk-layout.worker.ts", import.meta.url), { type: "module" });
          worker.onerror = failed;
          worker.onmessageerror = failed;
          return worker;
        },
      });
      void engine.layout(createElkGraph(JSON.parse(structureKey) as TopologyLayoutInput)).then((result) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        setBusy(false);
        terminate();
        const next = spreadLocalRedirectors(extractTopologyLayout(result), document);
        setGeometry(next);
        const cache = cacheGeometry(scopeId, structureKey, next);
        if (cache.viewport && !force && (cache.viewport.source === "user" || cache.viewport.structureKey === structureKey)) {
          void flow.setViewport(cache.viewport.value);
        } else {
          fitStructureKey.current = structureKey;
          setFitRevision((value) => value + 1);
        }
      }, failed);
    } catch {
      failed();
    }
    return () => { settled = true; window.clearTimeout(timeout); terminate(); };
  }, [scopeId, structureKey, reset, flow, copy]);

  useEffect(() => () => {
    const cache = cacheForScope(scopeId);
    if (nodesRef.current.length && viewportEstablished.current && cache.viewport) {
      cache.viewport = { ...cache.viewport, value: flow.getViewport() };
    }
  }, [flow, scopeId]);

  useEffect(() => {
    const positions = new Map(geometry.map((node) => [node.id, node]));
    // ELK returns parents first, as required by React Flow's containment model.
    const resources = new Map(document.nodes.map((node) => [node.id, node]));
    const currentNodes = new Map(nodesRef.current.map((node) => [node.data.resource.id, node]));
    const connections = new Map<string, string[]>();
    for (const edge of document.edges) {
      if (edge.kind !== "egress-connection") continue;
      const handles = connections.get(edge.source) ?? [];
      handles.push(flowElementId(edge.target));
      connections.set(edge.source, handles);
    }
    for (const handles of connections.values()) handles.sort();
    const next = geometry.flatMap((position): GraphNode[] => {
      const resource = resources.get(position.id);
      if (!resource) return [];
      const current = currentNodes.get(resource.id);
      return [{
        id: flowElementId(resource.id), type: resource.role === "group" ? "enclosure" : "resource",
        data: { resource, ...(decorateNode ? { decorateNode } : {}), ...(connections.has(resource.id) ? { connectionHandles: connections.get(resource.id)! } : {}) }, position: current?.dragging ? current.position : { x: position.x, y: position.y },
        dragging: current?.dragging ?? false,
        width: position.width, height: position.height,
        style: { width: position.width, height: position.height },
        ...(resource.parentId && positions.has(resource.parentId) && resources.has(resource.parentId) ? { parentId: flowElementId(resource.parentId), extent: "parent" as const } : {}),
        selected: selection?.type === "node" && selection.id === resource.id,
        ariaLabel: [resource.label, topologyKindLabel(resource.kind, copy),
          ...(resource.kind === "http-redirector" ? [resource.subtitle] : []),
          resource.statusLabel, topologyFreshnessLabel(resource.freshness, copy)].filter(Boolean).join(", "),
      }];
    });
    nodesRef.current = next;
    setNodes(next);
  }, [document.nodes, document.edges, geometry, selection, decorateNode, copy]);

  const edges = useMemo((): GraphEdge[] => document.edges.filter((edge) => edge.role !== "containment").map((relationship) => ({
    id: flowElementId(relationship.id), source: flowElementId(relationship.source), target: flowElementId(relationship.target),
    type: "relationship", data: { relationship },
    ...(relationship.kind === "egress-connection" ? { sourceHandle: flowElementId(relationship.target) } : {}),
    selected: selection?.type === "edge" && selection.id === relationship.id,
    className: `topology-relationship topology-relationship--${relationship.freshness}`,
    ariaLabel: `${relationship.label}: ${relationship.description}`,
  })), [document.edges, selection]);
  const rememberNodes = useCallback((current: GraphNode[]) => {
    const next = current.map((node) => ({ id: node.data.resource.id, x: node.position.x, y: node.position.y,
      width: node.width ?? 236, height: node.height ?? 112 }));
    setGeometry(next);
    cacheGeometry(scopeId, structureKey, next);
  }, [scopeId, structureKey]);
  const onNodesChange: OnNodesChange<GraphNode> = useCallback((changes) => {
    const next = changes.applyTo(nodesRef.current);
    nodesRef.current = next;
    setNodes(next);
    if (changes.getByType("position").some((change) => change.dragging !== true)) rememberNodes(next);
    const selectionChanges = changes.getByType("select");
    const selected = selectionChanges.find((change) => change.selected);
    const selectedResource = selected && next.find((node) => node.id === selected.id)?.data.resource;
    if (selectedResource) select({ type: "node", id: selectedResource.id });
    else {
      const current = selectionRef.current;
      if (current?.type === "node" && selectionChanges.some((change) => !change.selected && change.id === flowElementId(current.id))) select(null);
    }
  }, [select, rememberNodes]);
  const onEdgesChange: OnEdgesChange<GraphEdge> = useCallback((changes) => {
    const selectionChanges = changes.getByType("select");
    const selected = selectionChanges.find((change) => change.selected);
    const selectedRelationship = selected && document.edges.find((edge) => flowElementId(edge.id) === selected.id);
    if (selectedRelationship) select({ type: "edge", id: selectedRelationship.id });
    else {
      const current = selectionRef.current;
      if (current?.type === "edge" && selectionChanges.some((change) => !change.selected && change.id === flowElementId(current.id))) select(null);
    }
  }, [document.edges, select]);

  return <div ref={canvasRef} className={logicFlow ? "topology-graph eu-flow" : "topology-graph"}
    data-renderer={logicFlow ? "logic-flow" : "topology"} data-testid="topology-graph" aria-label={copy.infrastructureTopology} aria-busy={busy}>
    <ReactFlow<GraphNode, GraphEdge>
      nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
      onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
      onNodeDragStop={() => rememberNodes(nodesRef.current)}
      onNodeClick={(_event, node) => select({ type: "node", id: node.data.resource.id })}
      onEdgeClick={(_event, edge) => { if (edge.data) select({ type: "edge", id: edge.data.relationship.id }); }}
      onPaneClick={() => select(null)}
      onMoveEnd={(event, viewport) => {
        // Startup can emit the untouched default transform before ELK finishes.
        // Only a real gesture or an established viewport should be restored.
        if (event || viewportEstablished.current) {
          viewportEstablished.current = true;
          const cache = cacheForScope(scopeId);
          if (event) {
            cache.viewport = { value: viewport, source: "user", structureKey };
            setUserViewport(true);
          } else if (cache.viewport) cache.viewport = { ...cache.viewport, value: viewport };
        }
      }}
      nodesConnectable={false} edgesReconnectable={false} deleteKeyCode={null}
      minZoom={0.15} maxZoom={1.8} fitView={false} multiSelectionKeyCode={null}
      ariaLabelConfig={{
        "node.a11yDescription.default": copy.nodeInstructions,
        "edge.a11yDescription.default": copy.edgeInstructions,
      }}
    >
      <Background variant={logicFlow ? BackgroundVariant.Lines : BackgroundVariant.Dots} gap={24} size={1} />
      {nodes.length > 16 ? <MiniMap pannable zoomable nodeColor="var(--color-surface-secondary)" maskColor="color-mix(in srgb, var(--color-background) 70%, transparent)" /> : null}
      <FitAfterLayout revision={fitRevision} expectedLayout={geometry} enabled={fitRevision !== cancelledFitRevision && (!userViewport || fitInspector)}
        fit={fitAvailableSpace} onFitted={rememberAutomaticViewport} />
    </ReactFlow>
    <div ref={controlsRef} className="topology-graph__controls">
      <Button isIconOnly size="sm" variant="secondary" aria-label={copy.zoomOut} onPress={() => {
        rememberViewport();
        void flow.zoomOut().then(() => rememberViewport());
      }}><span aria-hidden="true">−</span></Button>
      <Button isIconOnly size="sm" variant="secondary" aria-label={copy.zoomIn} onPress={() => {
        rememberViewport();
        void flow.zoomIn().then(() => rememberViewport());
      }}><span aria-hidden="true">+</span></Button>
      <Button size="sm" variant="secondary" onPress={() => {
        rememberViewport();
        void fitAvailableSpace().then(() => rememberViewport());
      }}>{copy.fitView}</Button>
      <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => {
        setUserViewport(false);
        const cache = cacheForScope(scopeId);
        if (cache.viewport) cache.viewport = { ...cache.viewport, source: "automatic" };
        setReset((value) => value + 1);
      }}>{copy.resetLayout}</Button>
    </div>
    {busy ? <div className="topology-graph__message" role="status">{copy.arranging}</div> : null}
    {layoutError ? <div className="topology-graph__message" role="alert">{layoutError}</div> : null}
    {!busy && !layoutError && !document.nodes.length ? <div className="topology-graph__message">{copy.noMatch}</div> : null}
  </div>;
}

function FitAfterLayout({ revision, expectedLayout, enabled, fit, onFitted }: {
  revision: number;
  expectedLayout: readonly LayoutNode[];
  enabled: boolean;
  fit: () => Promise<boolean>;
  onFitted: () => void;
}) {
  const initialized = useNodesInitialized();
  const { viewportInitialized } = useReactFlow();
  const viewportMeasured = useViewportStore((state) => state.width > 0 && state.height > 0);
  const nodesPositioned = useNodesStore((state) => expectedLayout.length > 0 && state.nodeLookup.size === expectedLayout.length
    && expectedLayout.every((expected) => {
      const actual = state.nodeLookup.get(flowElementId(expected.id));
      return actual?.position.x === expected.x && actual.position.y === expected.y;
    }));
  const geometryReady = viewportMeasured && nodesPositioned;
  const fittedRevision = useRef(0);
  const pendingRevision = useRef(0);
  const latestRevision = useRef(revision);
  const onFittedRef = useRef(onFitted);
  const enabledRef = useRef(enabled);
  const mounted = useRef(true);
  latestRevision.current = revision;
  onFittedRef.current = onFitted;
  enabledRef.current = enabled;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!enabled || !initialized || !viewportInitialized || !geometryReady || !revision
      || fittedRevision.current === revision || pendingRevision.current === revision) return;
    let resizeFrame = 0;
    const frame = requestAnimationFrame(() => {
      // Allow ResizeObserver/React Flow to measure the sidebar's new canvas
      // before queuing the fit, including when a user viewport was restored.
      resizeFrame = requestAnimationFrame(() => {
        pendingRevision.current = revision;
        void fit().then((fitted) => {
          if (pendingRevision.current === revision) pendingRevision.current = 0;
          if (!mounted.current || !enabledRef.current || latestRevision.current !== revision || !fitted) return;
          fittedRevision.current = revision;
          onFittedRef.current();
        }, () => {
          if (pendingRevision.current === revision) pendingRevision.current = 0;
        });
      });
    });
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(resizeFrame); };
  }, [enabled, fit, geometryReady, initialized, revision, viewportInitialized]);
  return null;
}
