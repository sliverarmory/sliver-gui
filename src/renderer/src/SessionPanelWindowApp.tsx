import { useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@heroui/react";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";

import type {
  OperationResult,
  SliverSnapshot,
  WindowLaunchContext,
} from "../../shared/contracts";
import type { SessionSummary, TargetRef } from "../../shared/target-contracts";
import { AuxiliaryWindowFrame } from "./components/AuxiliaryWindowFrame";
import { ConnectionProvider } from "./components/ConnectionProvider";
import type { SessionWorkspacePanelContext, SessionWorkspaceRoute } from "./pages/SessionWorkspacePage";
import { SessionFilesPanel, SessionNetworkPanel, SessionProcessesPanel, SessionRegistryPanel } from "./pages/session-workbench-panels";
import { TargetExecutionWorkbench } from "./pages/TargetExecutionWorkbench";
import { useLocalizedCopy } from "./i18n/ApplicationLocaleProvider";
import { dedicatedWindowCopy } from "./i18n/dedicated-window-copy";
import { formatMessage } from "./i18n/messages";

type SessionPanelLaunch = Extract<WindowLaunchContext, { kind: "session-panel" }>;

interface ReadySessionPanel {
  readonly route: SessionWorkspaceRoute;
  readonly session: SessionSummary;
  readonly target: TargetRef;
}

let pendingLaunchContext: Promise<OperationResult<WindowLaunchContext>> | undefined;

export function SessionPanelWindowApp(): React.JSX.Element {
  const copy = useLocalizedCopy(dedicatedWindowCopy);
  const copyRef = useRef(copy);
  copyRef.current = copy;
  const [launchContext, setLaunchContext] = useState<SessionPanelLaunch>();
  const [snapshot, setSnapshot] = useState<SliverSnapshot>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let mounted = true;
    let receivedEvent = false;
    const unsubscribe = window.sliver.onSnapshotChanged((next) => {
      receivedEvent = true;
      if (mounted) setSnapshot(next);
    });
    void claimLaunchContext().then((result) => {
      if (!mounted) return;
      if (
        !result.ok ||
        !result.value ||
        result.value.kind !== "session-panel" ||
        !isSessionPanelKind(result.value.panel)
      ) {
        setError(result.error ?? copyRef.current.panelUnauthorized);
        return;
      }
      if (
        result.value.snapshot.targetContext.activeTarget?.domainRevision !== result.value.target.domainRevision ||
        !resolveReadySessionPanel(result.value.snapshot, result.value)
      ) {
        setError(copyRef.current.panelContextMismatch);
        return;
      }
      setLaunchContext(result.value);
      if (!receivedEvent) setSnapshot(result.value.snapshot);
      setError(undefined);
    }).catch(() => {
      if (mounted) setError(copyRef.current.panelLoadFailed);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const ready = useMemo(
    () => launchContext && snapshot ? resolveReadySessionPanel(snapshot, launchContext) : undefined,
    [launchContext, snapshot],
  );

  useEffect(() => {
    if (!ready || !launchContext) return;
    const panelName = panelTitle(launchContext.panel, copy);
    document.title = `${panelName} — ${ready.session.name || ready.session.hostname || ready.session.id}`;
  }, [launchContext, ready, copy]);

  let content: React.JSX.Element;
  if (error) {
    content = <PanelWindowState title={copy.panelUnavailable} description={error} />;
  } else if (!launchContext || !snapshot) {
    content = (
      <div className="grid h-full min-h-48 place-items-center" aria-busy="true">
        <div className="flex items-center gap-3 text-sm text-muted" role="status">
          <Spinner size="sm" />
          <span>{copy.openingPanel}</span>
        </div>
      </div>
    );
  } else if (!ready) {
    content = (
      <PanelWindowState
        title={copy.sessionUnavailable}
        description={copy.panelSessionChanged}
      />
    );
  } else {
    const panelContext: SessionWorkspacePanelContext = {
      route: ready.route,
      session: ready.session,
      snapshot,
      onSnapshot: setSnapshot,
      onOperationSubmitted: () => false,
      isTargetTransitionPending: false,
    };
    content = launchContext.panel === "execution"
      ? <TargetExecutionWorkbench expectedTarget={ready.target} presentation="dedicated" targetIdentity={sessionRouteIdentity(ready.route)} />
      : launchContext.panel === "files"
        ? <SessionFilesPanel {...panelContext} />
        : launchContext.panel === "processes"
          ? <SessionProcessesPanel {...panelContext} />
          : launchContext.panel === "network"
            ? <SessionNetworkPanel {...panelContext} standalone />
            : <SessionRegistryPanel {...panelContext} />;
  }

  const panel = launchContext?.panel;
  const sessionName = ready?.session.name || ready?.session.hostname || ready?.session.id;
  const hostname = ready?.session.hostname || ready?.session.hostId || copy.unknownHost;
  const hostLabel = ready?.session.username
    ? formatMessage(copy.userOnHost, { user: ready.session.username, host: hostname })
    : hostname;
  return (
    <ConnectionProvider connection={snapshot?.connection}>
      <AuxiliaryWindowFrame
        ariaLabel={panel ? formatMessage(copy.standalonePanelNamed, { panel: panelTitle(panel, copy) }) : copy.standalonePanelWindow}
        className="session-panel-window flex min-h-0 flex-col overflow-hidden"
      >
        <header
          aria-label={copy.sessionWindowHeader}
          className="session-panel-window__header flex h-10 shrink-0 items-center gap-2 border-b border-separator bg-surface px-4 text-xs"
        >
          <span className="shrink-0 font-semibold text-foreground">
            {panel ? panelTitle(panel, copy) : copy.sessionPanel}
          </span>
          {ready ? (
            <>
              <span aria-hidden="true" className="shrink-0 text-muted">·</span>
              <span className="min-w-0 truncate font-medium text-foreground" title={sessionName}>
                {sessionName}
              </span>
              <span className="ml-auto min-w-0 truncate text-muted" title={hostLabel}>
                {hostLabel}
              </span>
            </>
          ) : null}
        </header>
        <div className="session-panel-window__body min-h-0 flex-1 overflow-hidden">
          {content}
        </div>
      </AuxiliaryWindowFrame>
    </ConnectionProvider>
  );
}

function claimLaunchContext(): Promise<OperationResult<WindowLaunchContext>> {
  pendingLaunchContext ??= window.sliver.claimSessionPanelWindow();
  return pendingLaunchContext;
}

function resolveReadySessionPanel(snapshot: SliverSnapshot, context: SessionPanelLaunch): ReadySessionPanel | undefined {
  const target = snapshot.targetContext.activeTarget;
  const summary = snapshot.targetContext.activeTargetSummary;
  const launchConnection = context.snapshot.connection;
  const connection = snapshot.connection;
  if (
    context.target.mode !== "session" ||
    target?.mode !== "session" ||
    summary?.mode !== "session" ||
    summary.liveness !== "active" ||
    summary.id !== context.target.id ||
    target.id !== context.target.id ||
    target.backendEpoch !== context.target.backendEpoch ||
    target.fingerprint !== context.target.fingerprint ||
    connection.epoch === undefined ||
    connection.epoch !== context.target.backendEpoch ||
    launchConnection.epoch !== connection.epoch ||
    (connection.incarnation ?? 0) !== (launchConnection.incarnation ?? 0) ||
    (context.panel === "registry" && !summary.os.toLocaleLowerCase().includes("windows"))
  ) return undefined;

  return {
    route: {
      sessionId: target.id,
      backendEpoch: connection.epoch,
      connectionIncarnation: connection.incarnation ?? 0,
      targetFingerprint: target.fingerprint,
    },
    session: summary,
    target,
  };
}

function sessionRouteIdentity(route: SessionWorkspaceRoute): string {
  return `${route.backendEpoch}:${route.connectionIncarnation}:session:${route.sessionId}:${route.targetFingerprint}`;
}

function panelTitle(panel: SessionPanelLaunch["panel"], copy: (typeof dedicatedWindowCopy)["en"]): string {
  switch (panel) {
    case "execution": return copy.panelExecution;
    case "files": return copy.panelFiles;
    case "processes": return copy.panelProcesses;
    case "network": return copy.panelNetwork;
    case "registry": return copy.panelRegistry;
  }
}

function isSessionPanelKind(value: unknown): value is SessionPanelLaunch["panel"] {
  return value === "execution" || value === "files" || value === "processes" || value === "network" || value === "registry";
}

function PanelWindowState({ title, description }: { readonly title: string; readonly description: string }): React.JSX.Element {
  return (
    <section className="grid h-full min-h-48 place-items-center" aria-label={title}>
      <div className="w-full max-w-xl rounded-2xl bg-surface px-6 py-12">
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon"><FontAwesomeIcon aria-hidden icon={faTriangleExclamation} /></EmptyState.Media>
            <EmptyState.Title>{title}</EmptyState.Title>
            <EmptyState.Description className="max-w-md text-pretty">{description}</EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      </div>
    </section>
  );
}

export function resetSessionPanelWindowClaimForTest(): void {
  pendingLaunchContext = undefined;
}
