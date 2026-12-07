import type { DataGridColumn } from "@heroui-pro/react/data-grid";
import { DataGrid } from "@heroui-pro/react/data-grid";
import {
  Button,
  Card,
  Chip,
  Description,
  Disclosure,
  Input,
  Label,
  ListBox,
  Modal,
  NumberField,
  ScrollShadow,
  Select,
  Spinner,
  Switch,
  Tabs,
  TextField,
  Tooltip,
  toast,
} from "@heroui/react";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowRightArrowLeft,
  faArrowsLeftRightToLine,
  faChevronDown,
  faCircleExclamation,
  faGaugeHigh,
  faGlobe,
  faNetworkWired,
  faPlus,
  faRotate,
  faRoute,
  faShieldHalved,
  faStop,
} from "@fortawesome/free-solid-svg-icons";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ConnectionStatus } from "../../shared/contracts";
import {
  NETWORK_FORWARDING_DEFAULTS,
  NETWORK_FORWARDING_LIMITS,
  parseStartPortForwardInput,
  parseStartReversePortForwardInput,
  parseStartSocks5ProxyInput,
  type NetworkForwardingAPI,
  type NetworkForwardingSnapshot,
  type NetworkPortForwardSummary,
  type NetworkReversePortForwardSummary,
  type NetworkSessionEntry,
  type NetworkSocks5ProxySummary,
  type NetworkTabId,
  type NetworkWindowContext,
} from "../../shared/network-forwarding-contracts";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { AuxiliaryWindowFrame } from "./components/AuxiliaryWindowFrame";
import { ConnectionProvider } from "./components/ConnectionProvider";
import { useApplicationLanguage, useLocalizedCopy } from "./i18n/ApplicationLocaleProvider";
import { formatMessage } from "./i18n/messages";
import { networkWindowCopy } from "./i18n/network-window-copy";

type NetworkCopy = (typeof networkWindowCopy)["en"];
type CreateKind = "port-forward" | "reverse-port-forward" | "socks5";
type StopTarget =
  | { readonly kind: "port-forward"; readonly value: NetworkPortForwardSummary }
  | { readonly kind: "reverse-port-forward"; readonly value: NetworkReversePortForwardSummary }
  | { readonly kind: "socks5"; readonly value: NetworkSocks5ProxySummary };

export function NetworkWindowApp(): React.JSX.Element {
  const copy = useLocalizedCopy(networkWindowCopy);
  const copyRef = useRef(copy);
  copyRef.current = copy;
  const api = window.network;
  const [selectedTab, setSelectedTab] = useState<NetworkTabId>("port-forward");
  const [context, setContext] = useState<NetworkWindowContext>();
  const [snapshot, setSnapshot] = useState<NetworkForwardingSnapshot>();
  const [isRefreshing, setIsRefreshing] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [createKind, setCreateKind] = useState<CreateKind>();
  const [stopTarget, setStopTarget] = useState<StopTarget>();
  const [isStopping, setIsStopping] = useState(false);
  const refreshRequested = useRef(false);
  const refreshInFlight = useRef<Promise<void> | undefined>(undefined);

  const refresh: (showProgress?: boolean) => Promise<void> = useCallback((showProgress = false): Promise<void> => {
    if (!api) return Promise.resolve();
    refreshRequested.current = true;
    if (showProgress) setIsRefreshing(true);
    const activeRefresh = refreshInFlight.current;
    if (activeRefresh) return activeRefresh;

    const inFlight = (async (): Promise<void> => {
      while (refreshRequested.current) {
        refreshRequested.current = false;
        try {
          const contextResult = await api.getContext();
          if (!contextResult.ok || !contextResult.value) {
            setContext(undefined);
            setSnapshot(undefined);
            setLoadError(contextResult.error ?? copyRef.current.contextUnavailable);
            continue;
          }

          const nextContext = contextResult.value;
          const activeSessions = nextContext.sessions.items.filter(({ session }) => session.liveness === "active");
          setContext(nextContext);

          const forwardsResult = await api.list({ reverseTargets: activeSessions.map(({ ref }) => ref) });
          if (!forwardsResult.ok || !forwardsResult.value) {
            setSnapshot(undefined);
            setLoadError(forwardsResult.error ?? copyRef.current.inventoryUnavailable);
            continue;
          }
          setSnapshot(forwardsResult.value);
          setLoadError(undefined);
        } catch (error) {
          setContext(undefined);
          setSnapshot(undefined);
          setLoadError(errorMessage(error));
        }
      }
    })();
    refreshInFlight.current = inFlight;
    void inFlight.finally(() => {
      if (refreshInFlight.current !== inFlight) return;
      refreshInFlight.current = undefined;
      setIsRefreshing(false);
      if (refreshRequested.current) queueMicrotask(() => void refresh(false));
    });
    return inFlight;
  }, [api]);

  useEffect(() => {
    if (!api) {
      setIsRefreshing(false);
      setLoadError(copyRef.current.bridgeUnavailable);
      return;
    }
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleRefresh = (): void => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => void refresh(false), 75);
    };
    const unsubscribeChanged = api.onChanged(scheduleRefresh);
    const unsubscribeNavigation = api.onNavigationRequested(setSelectedTab);
    void refresh(true);
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      unsubscribeChanged();
      unsubscribeNavigation();
    };
  }, [api, refresh]);

  const sessions = context?.sessions.items ?? [];
  const activeSessions = useMemo(
    () => sessions.filter(({ session }) => session.liveness === "active"),
    [sessions],
  );
  const sessionNames = useMemo(
    () => new Map(sessions.map(({ session }) => [session.id, session.name || session.hostname || session.id])),
    [sessions],
  );
  const connected = isUsableConnection(context?.connection.status);
  const canCreate = connected && activeSessions.length > 0 && !isRefreshing && !loadError;

  const stopDescription = stopTarget ? stopTargetDescription(stopTarget, sessionNames, copy) : "";
  const confirmStop = async (): Promise<boolean> => {
    if (!api || !stopTarget) return false;
    setIsStopping(true);
    try {
      const reverseSession = stopTarget.kind === "reverse-port-forward"
        ? selectedSessionForId(sessions, stopTarget.value.sessionId)
        : undefined;
      if (stopTarget.kind === "reverse-port-forward" && !reverseSession) {
        toast.danger(copy.stopFailed, {
          description: copy.listenerInactive,
        });
        return false;
      }
      const result = stopTarget.kind === "port-forward"
        ? await api.stopPortForward(stopTarget.value.id)
        : stopTarget.kind === "socks5"
          ? await api.stopSocks5Proxy(stopTarget.value.id)
          : await api.stopReversePortForward({
              session: reverseSession!.ref,
              listenerId: stopTarget.value.listenerId,
              expectedBind: stopTarget.value.bind,
              expectedDestination: stopTarget.value.destination,
            });
      if (!result.ok) {
        toast.danger(copy.stopFailed, { description: result.error });
        return false;
      }
      toast.success(copy.stopped);
      setStopTarget(undefined);
      await refresh(false);
      return true;
    } catch (error) {
      toast.danger(copy.stopFailed, { description: errorMessage(error) });
      return false;
    } finally {
      setIsStopping(false);
    }
  };

  const content = (
    <AuxiliaryWindowFrame className="network-window-scroll overflow-y-auto bg-background">
      <div className="mx-auto flex min-h-full w-full max-w-[1480px] flex-col gap-6 px-5 pb-7 pt-[var(--auxiliary-window-content-top,1.75rem)] sm:px-8 sm:pb-9 sm:pt-[var(--auxiliary-window-content-top,2.25rem)]">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden icon={faNetworkWired} className="size-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">{copy.network}</h1>
                <ConnectionChip status={context?.connection.status} />
              </div>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
                {copy.networkDescription}
              </p>
              {context?.connection.server ? (
                <p className="mt-1 truncate font-mono text-xs text-muted">
                  {context.connection.operator ? `${context.connection.operator} · ` : ""}{context.connection.server}
                </p>
              ) : null}
            </div>
          </div>
          <Button
            isPending={isRefreshing}
            size="sm"
            variant="secondary"
            onPress={() => void refresh(true)}
          >
            <FontAwesomeIcon aria-hidden icon={faRotate} className="size-3" />
            {copy.refresh}
          </Button>
        </header>

        {loadError ? <Message tone="danger" title={copy.networkInventoryUnavailable} detail={loadError} /> : null}
        {context?.sessions.error ? (
          <Message tone="warning" title={copy.sessionInventoryIncomplete} detail={context.sessions.error} />
        ) : null}
        {!connected && context ? (
          <Message
            tone="warning"
            title={copy.operatorUnavailable}
            detail={copy.boundBackendHint}
          />
        ) : null}

        {!context && isRefreshing ? (
          <div className="flex min-h-80 items-center justify-center gap-2 text-sm text-muted">
            <Spinner size="sm" /> {copy.loadingNetwork}
          </div>
        ) : (
          <Tabs
            className="network-window-tabs"
            selectedKey={selectedTab}
            variant="secondary"
            onSelectionChange={(key) => setSelectedTab(key as NetworkTabId)}
          >
            <Tabs.ListContainer className="network-window-tabs__nav max-w-full">
              <Tabs.List aria-label={copy.forwardingFeatures}>
                <Tabs.Tab className="whitespace-nowrap" id="port-forward">
                  {copy.portForward}
                  <Chip className="ml-1" size="sm" variant="soft">{snapshot?.portForwards.length ?? 0}</Chip>
                  <Tabs.Indicator />
                </Tabs.Tab>
                <Tabs.Tab className="whitespace-nowrap" id="reverse-port-forward">
                  {copy.reversePortForward}
                  <Chip className="ml-1" size="sm" variant="soft">{snapshot?.reversePortForwards.items.length ?? 0}</Chip>
                  <Tabs.Indicator />
                </Tabs.Tab>
                <Tabs.Tab className="whitespace-nowrap" id="socks5">
                  {copy.socks5Proxy}
                  <Chip className="ml-1" size="sm" variant="soft">{snapshot?.socks5Proxies.length ?? 0}</Chip>
                  <Tabs.Indicator />
                </Tabs.Tab>
              </Tabs.List>
            </Tabs.ListContainer>

            <Tabs.Panel className="pt-6" id="port-forward">
              <PortForwardPanel
                items={snapshot?.portForwards ?? []}
                sessionNames={sessionNames}
                canCreate={canCreate}
                onCreate={() => setCreateKind("port-forward")}
                onStop={(value) => setStopTarget({ kind: "port-forward", value })}
              />
            </Tabs.Panel>
            <Tabs.Panel className="pt-6" id="reverse-port-forward">
              <ReversePortForwardPanel
                inventory={snapshot?.reversePortForwards}
                sessionNames={sessionNames}
                canCreate={canCreate}
                onCreate={() => setCreateKind("reverse-port-forward")}
                onStop={(value) => setStopTarget({ kind: "reverse-port-forward", value })}
              />
            </Tabs.Panel>
            <Tabs.Panel className="pt-6" id="socks5">
              <Socks5Panel
                items={snapshot?.socks5Proxies ?? []}
                sessionNames={sessionNames}
                canCreate={canCreate}
                onCreate={() => setCreateKind("socks5")}
                onStop={(value) => setStopTarget({ kind: "socks5", value })}
              />
            </Tabs.Panel>
          </Tabs>
        )}
      </div>

      {api && createKind && activeSessions.length > 0 ? (
        <CreateForwardModal
          api={api}
          kind={createKind}
          sessions={activeSessions}
          onCreated={async () => {
            setCreateKind(undefined);
            await refresh(false);
          }}
          onOpenChange={(open) => { if (!open) setCreateKind(undefined); }}
        />
      ) : null}
      <ConfirmDialog
        scrollShadow
        isOpen={Boolean(stopTarget)}
        title={stopTarget ? stopTargetTitle(stopTarget, copy) : copy.stopForwardQuestion}
        description={stopDescription}
        confirmLabel={copy.stopForward}
        isPending={isStopping}
        onOpenChange={(open) => { if (!open && !isStopping) setStopTarget(undefined); }}
        onConfirm={confirmStop}
      />
    </AuxiliaryWindowFrame>
  );

  return <ConnectionProvider connection={context?.connection}>{content}</ConnectionProvider>;
}

function PortForwardPanel({
  items,
  sessionNames,
  canCreate,
  onCreate,
  onStop,
}: {
  readonly items: readonly NetworkPortForwardSummary[];
  readonly sessionNames: ReadonlyMap<string, string>;
  readonly canCreate: boolean;
  readonly onCreate: () => void;
  readonly onStop: (item: NetworkPortForwardSummary) => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(networkWindowCopy);
  const language = useApplicationLanguage();
  const columns = useMemo<DataGridColumn<NetworkPortForwardSummary>[]>(() => [
    sessionColumn(sessionNames, copy),
    endpointColumn("bind", copy.localBind, (item) => item.bind, copy),
    endpointColumn("destination", copy.implantDestination, (item) => item.destination, copy),
    localStateColumn(copy, language),
    trafficColumn(copy, language),
    actionColumn(copy.stopPortForward, onStop, (item) => formatMessage(copy.stopPortAction, {
      bind: formatEndpoint(item.bind, copy), destination: formatEndpoint(item.destination, copy), session: sessionNames.get(item.sessionId) ?? item.sessionId,
    }), copy),
  ], [copy, language, onStop, sessionNames]);
  return (
    <InventoryCard
      title={copy.localPortForwards}
      description={copy.localPortForwardsDescription}
      icon={faArrowRightArrowLeft}
      createLabel={copy.addPortForward}
      canCreate={canCreate}
      onCreate={onCreate}
    >
      <DataGrid
        aria-label={copy.localPortForwards}
        columns={columns}
        contentClassName="min-w-[1040px]"
        data={[...items]}
        getRowId={(item) => item.id}
        scrollContainerClassName="max-h-[560px] overflow-auto"
        variant="secondary"
        renderEmptyState={() => <ForwardEmptyState icon={faArrowRightArrowLeft} title={copy.noPortForwards} detail={copy.noPortForwardsHint} />}
      />
    </InventoryCard>
  );
}

function Socks5Panel({
  items,
  sessionNames,
  canCreate,
  onCreate,
  onStop,
}: {
  readonly items: readonly NetworkSocks5ProxySummary[];
  readonly sessionNames: ReadonlyMap<string, string>;
  readonly canCreate: boolean;
  readonly onCreate: () => void;
  readonly onStop: (item: NetworkSocks5ProxySummary) => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(networkWindowCopy);
  const language = useApplicationLanguage();
  const columns = useMemo<DataGridColumn<NetworkSocks5ProxySummary>[]>(() => [
    sessionColumn(sessionNames, copy),
    endpointColumn("bind", copy.localBind, (item) => item.bind, copy),
    {
      id: "authentication",
      header: copy.authentication,
      minWidth: 150,
      cell: (item) => <Chip size="sm" variant="soft">{item.authentication === "none" ? copy.none : copy.usernamePassword}</Chip>,
    },
    localStateColumn(copy, language),
    trafficColumn(copy, language),
    actionColumn(copy.stopSocks, onStop, (item) => formatMessage(copy.stopSocksAction, {
      bind: formatEndpoint(item.bind, copy), session: sessionNames.get(item.sessionId) ?? item.sessionId,
    }), copy),
  ], [copy, language, onStop, sessionNames]);
  return (
    <InventoryCard
      title={copy.localSocks}
      description={copy.localSocksDescription}
      icon={faRoute}
      createLabel={copy.addSocks}
      canCreate={canCreate}
      onCreate={onCreate}
    >
      <DataGrid
        aria-label={copy.localSocks}
        columns={columns}
        contentClassName="min-w-[1040px]"
        data={[...items]}
        getRowId={(item) => item.id}
        scrollContainerClassName="max-h-[560px] overflow-auto"
        variant="secondary"
        renderEmptyState={() => <ForwardEmptyState icon={faRoute} title={copy.noSocks} detail={copy.noSocksHint} />}
      />
    </InventoryCard>
  );
}

function ReversePortForwardPanel({
  inventory,
  sessionNames,
  canCreate,
  onCreate,
  onStop,
}: {
  readonly inventory: NetworkForwardingSnapshot["reversePortForwards"] | undefined;
  readonly sessionNames: ReadonlyMap<string, string>;
  readonly canCreate: boolean;
  readonly onCreate: () => void;
  readonly onStop: (item: NetworkReversePortForwardSummary) => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(networkWindowCopy);
  const columns = useMemo<DataGridColumn<NetworkReversePortForwardSummary>[]>(() => [
    {
      id: "listener",
      header: copy.listener,
      minWidth: 92,
      cell: (item) => <span className="font-mono text-xs tabular-nums">#{item.listenerId}</span>,
    },
    sessionColumn(sessionNames, copy),
    endpointColumn("bind", copy.implantBind, (item) => item.bind, copy),
    endpointColumn("destination", copy.serverDestination, (item) => item.destination, copy),
    {
      id: "status",
      header: copy.status,
      minWidth: 112,
      cell: () => <Chip color="success" size="sm" variant="soft">{copy.listening}</Chip>,
    },
    actionColumn(copy.stopReverse, onStop, (item) => formatMessage(copy.stopReverseAction, {
      bind: formatEndpoint(item.bind, copy), destination: formatEndpoint(item.destination, copy), session: sessionNames.get(item.sessionId) ?? item.sessionId,
    }), copy),
  ], [copy, onStop, sessionNames]);
  return (
    <div className="space-y-4">
      {inventory?.status === "error" ? (
        <Message tone="warning" title={copy.reverseInventoryIncomplete} detail={inventory.error ?? copy.refreshTryAgain} />
      ) : null}
      <InventoryCard
        title={copy.reversePortForwards}
        description={copy.reversePortForwardsDescription}
        icon={faArrowsLeftRightToLine}
        createLabel={copy.addReverse}
        canCreate={canCreate}
        onCreate={onCreate}
      >
        <DataGrid
          aria-label={copy.reversePortForwards}
          columns={columns}
          contentClassName="min-w-[940px]"
          data={[...(inventory?.items ?? [])]}
          getRowId={(item) => `${item.sessionId}:${item.listenerId}`}
          scrollContainerClassName="max-h-[560px] overflow-auto"
          variant="secondary"
          renderEmptyState={() => <ForwardEmptyState icon={faArrowsLeftRightToLine} title={copy.noReverse} detail={copy.noReverseHint} />}
        />
      </InventoryCard>
    </div>
  );
}

function InventoryCard({
  title,
  description,
  icon,
  createLabel,
  canCreate,
  onCreate,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly icon: typeof faRoute;
  readonly createLabel: string;
  readonly canCreate: boolean;
  readonly onCreate: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Card className="overflow-hidden" variant="secondary">
      <Card.Header className="flex-row items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-default text-muted">
          <FontAwesomeIcon aria-hidden icon={icon} className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <Card.Title>{title}</Card.Title>
          <Card.Description>{description}</Card.Description>
        </div>
        <Button isDisabled={!canCreate} size="sm" onPress={onCreate}>
          <FontAwesomeIcon aria-hidden icon={faPlus} className="size-3" />
          {createLabel}
        </Button>
      </Card.Header>
      <Card.Content className="p-0">{children}</Card.Content>
    </Card>
  );
}

function CreateForwardModal({
  api,
  kind,
  sessions,
  onCreated,
  onOpenChange,
}: {
  readonly api: NetworkForwardingAPI;
  readonly kind: CreateKind;
  readonly sessions: readonly NetworkSessionEntry[];
  readonly onCreated: () => void | Promise<void>;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(networkWindowCopy);
  const isReverse = kind === "reverse-port-forward";
  const isSocks = kind === "socks5";
  const [selectedSessionId, setSelectedSessionId] = useState(sessions[0]?.session.id ?? "");
  const session = selectedSessionForId(sessions, selectedSessionId);
  const [bindHost, setBindHost] = useState<string>(isReverse
    ? NETWORK_FORWARDING_DEFAULTS.reverseBindHost
    : NETWORK_FORWARDING_DEFAULTS.localBindHost);
  const [bindPort, setBindPort] = useState<number>(isReverse ? 8080 : NETWORK_FORWARDING_DEFAULTS.localBindPort);
  const [destinationHost, setDestinationHost] = useState<string>("127.0.0.1");
  const [destinationPort, setDestinationPort] = useState<number>(80);
  const [keepAliveSeconds, setKeepAliveSeconds] = useState<number>(NETWORK_FORWARDING_DEFAULTS.keepAliveSeconds);
  const [connectTimeoutSeconds, setConnectTimeoutSeconds] = useState<number>(NETWORK_FORWARDING_DEFAULTS.connectTimeoutSeconds);
  const [closeTimeoutSeconds, setCloseTimeoutSeconds] = useState<number>(NETWORK_FORWARDING_DEFAULTS.closeTimeoutSeconds);
  const [maxConnections, setMaxConnections] = useState<number>(isSocks
    ? NETWORK_FORWARDING_DEFAULTS.socks5Connections
    : NETWORK_FORWARDING_DEFAULTS.portForwardConnections);
  const [bufferKib, setBufferKib] = useState<number>(isSocks
    ? NETWORK_FORWARDING_DEFAULTS.socks5BufferBytes / 1024
    : NETWORK_FORWARDING_DEFAULTS.portForwardBufferBytes / 1024);
  const [authenticationEnabled, setAuthenticationEnabled] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isStarting, setIsStarting] = useState(false);
  const [formError, setFormError] = useState<string>();

  useEffect(() => {
    if (session) return;
    setSelectedSessionId(sessions[0]?.session.id ?? "");
  }, [session, sessions]);

  const start = async (): Promise<void> => {
    if (isStarting) return;
    if (!session) {
      setFormError(copy.selectActiveSession);
      return;
    }
    setIsStarting(true);
    setFormError(undefined);
    try {
      const bind = { host: bindHost, port: bindPort };
      const result = kind === "port-forward"
        ? await api.startPortForward(parseStartPortForwardInput({
            session: session.ref,
            bind,
            destination: { host: destinationHost, port: destinationPort },
            keepAliveSeconds,
            connectTimeoutSeconds,
            closeTimeoutSeconds,
            maxConnections,
            maxBufferedBytesPerConnection: bufferKib * 1024,
          }))
        : kind === "reverse-port-forward"
          ? await api.startReversePortForward(parseStartReversePortForwardInput({
              session: session.ref,
              bind,
              destination: { host: destinationHost, port: destinationPort },
              keepAliveSeconds,
            }))
          : await api.startSocks5Proxy(parseStartSocks5ProxyInput({
              session: session.ref,
              bind,
              ...(authenticationEnabled ? { authentication: { username, password } } : {}),
              connectTimeoutSeconds,
              closeTimeoutSeconds,
              maxConnections,
              maxBufferedBytesPerConnection: bufferKib * 1024,
            }));
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      toast.success(formatMessage(copy.started, { title: createTitle(kind, copy) }), {
        description: formatEndpoint(result.value?.bind ?? null, copy),
      });
      await onCreated();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setPassword("");
      setIsStarting(false);
    }
  };

  return (
    <Modal.Backdrop isOpen variant="blur" onOpenChange={(open) => { if (!isStarting) onOpenChange(open); }}>
      <Modal.Container placement="center" scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-[760px]">
          <form className="contents" onSubmit={(event) => { event.preventDefault(); void start(); }}>
            <Modal.CloseTrigger isDisabled={isStarting} />
            <Modal.Header className="flex-row items-start pr-10">
              <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
                <FontAwesomeIcon aria-hidden icon={kind === "socks5" ? faRoute : kind === "reverse-port-forward" ? faArrowsLeftRightToLine : faArrowRightArrowLeft} className="size-4" />
              </Modal.Icon>
              <div className="min-w-0">
                <Modal.Heading>{createTitle(kind, copy)}</Modal.Heading>
                <p className="mt-0.5 text-xs font-normal leading-5 text-muted">
                  {copy.configureForward}
                </p>
              </div>
            </Modal.Header>
            <Modal.Body
              className="flex flex-col gap-5 [&>*]:shrink-0"
              render={(props) => <ScrollShadow {...props} hideScrollBar={false} size={28} />}
            >
              {formError ? <Message tone="danger" title={copy.startFailed} detail={formError} /> : null}
              <section className="space-y-3">
                <SectionLabel icon={faNetworkWired} title={copy.targetSession} />
                <Select
                  fullWidth
                  isRequired
                  value={selectedSessionId}
                  variant="secondary"
                  onChange={(value) => {
                    if (value !== null) setSelectedSessionId(String(value));
                  }}
                >
                  <Label>{copy.session}</Label>
                  <Select.Trigger>
                    <Select.Value>
                      {session ? sessionLabel(session) : copy.selectActiveSessionShort}
                    </Select.Value>
                    <Select.Indicator><FontAwesomeIcon aria-hidden icon={faChevronDown} className="size-3" /></Select.Indicator>
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {sessions.map((entry) => (
                        <ListBox.Item id={entry.session.id} key={entry.session.id} textValue={sessionLabel(entry)}>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{entry.session.name || entry.session.hostname || entry.session.id}</p>
                            <p className="truncate text-xs text-muted">{entry.session.username} · {entry.session.os}/{entry.session.arch}</p>
                          </div>
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                  <Description>{copy.selectedSessionHint}</Description>
                </Select>
              </section>
              <section className="space-y-3">
                <SectionLabel icon={isReverse ? faGlobe : faNetworkWired} title={isReverse ? copy.implantListener : copy.localListener} />
                <AddressFields
                  host={bindHost}
                  hostLabel={isReverse ? copy.implantBindHost : copy.localBindHost}
                  port={bindPort}
                  portLabel={isReverse ? copy.implantBindPort : copy.localBindPort}
                  allowZeroPort={!isReverse}
                  onHostChange={setBindHost}
                  onPortChange={setBindPort}
                />
              </section>
              {!isSocks ? (
                <section className="space-y-3">
                  <SectionLabel icon={faRoute} title={isReverse ? copy.teamserverDestination : copy.implantDestination} />
                  <AddressFields
                    host={destinationHost}
                    hostLabel={copy.destinationHost}
                    port={destinationPort}
                    portLabel={copy.destinationPort}
                    allowZeroPort={false}
                    onHostChange={setDestinationHost}
                    onPortChange={setDestinationPort}
                  />
                </section>
              ) : (
                <section className="space-y-3">
                  <Switch
                    className="flex w-full items-center rounded-xl bg-surface-secondary px-4 py-3"
                    isSelected={authenticationEnabled}
                    onChange={(enabled) => {
                      setAuthenticationEnabled(enabled);
                      if (!enabled) {
                        setUsername("");
                        setPassword("");
                      }
                    }}
                  >
                    <Switch.Content className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <FontAwesomeIcon aria-hidden icon={faShieldHalved} className="size-3.5 text-muted" />
                        {copy.requireAuth}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-muted">{copy.authHint}</span>
                    </Switch.Content>
                    <Switch.Control className="ml-3 shrink-0"><Switch.Thumb /></Switch.Control>
                  </Switch>
                  {!authenticationEnabled && isWildcardBindHost(bindHost) ? (
                    <Message
                      tone="warning"
                      title={copy.unauthExposure}
                      detail={copy.unauthExposureHint}
                    />
                  ) : null}
                  {authenticationEnabled ? (
                    <div className="space-y-2">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <TextControl label={copy.username} value={username} autoComplete="off" onChange={setUsername} />
                        <TextControl label={copy.password} value={password} type="password" autoComplete="new-password" onChange={setPassword} />
                      </div>
                      <p className="text-xs text-muted">{copy.credentialLimit}</p>
                    </div>
                  ) : null}
                </section>
              )}
              <Disclosure className="rounded-xl bg-surface-secondary">
                <Disclosure.Heading>
                  <Disclosure.Trigger className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-foreground">
                    <span className="flex items-center gap-2"><FontAwesomeIcon aria-hidden icon={faGaugeHigh} className="size-3.5 text-muted" />{copy.advanced}</span>
                    <Disclosure.Indicator><FontAwesomeIcon aria-hidden icon={faChevronDown} className="size-3 text-muted" /></Disclosure.Indicator>
                  </Disclosure.Trigger>
                </Disclosure.Heading>
                <Disclosure.Content>
                  <Disclosure.Body className="grid gap-3 px-4 pb-4 sm:grid-cols-2">
                    {!isSocks ? (
                      <NumberControl label={copy.keepaliveSeconds} value={keepAliveSeconds} minValue={-1} onChange={setKeepAliveSeconds} description={copy.disableWithMinusOne} />
                    ) : null}
                    {!isReverse ? (
                      <>
                        <NumberControl label={copy.connectTimeout} value={connectTimeoutSeconds} minValue={1} maxValue={NETWORK_FORWARDING_LIMITS.operationTimeoutSeconds} onChange={setConnectTimeoutSeconds} />
                        <NumberControl label={copy.closeTimeout} value={closeTimeoutSeconds} minValue={1} maxValue={NETWORK_FORWARDING_LIMITS.operationTimeoutSeconds} onChange={setCloseTimeoutSeconds} />
                        <NumberControl label={copy.maxConnections} value={maxConnections} minValue={1} maxValue={isSocks ? NETWORK_FORWARDING_LIMITS.socks5Connections : NETWORK_FORWARDING_LIMITS.portForwardConnections} onChange={setMaxConnections} />
                        <NumberControl label={copy.bufferPerConnection} value={bufferKib} minValue={1} maxValue={(isSocks ? NETWORK_FORWARDING_LIMITS.socks5BufferBytes : NETWORK_FORWARDING_LIMITS.portForwardBufferBytes) / 1024} onChange={setBufferKib} />
                      </>
                    ) : null}
                  </Disclosure.Body>
                </Disclosure.Content>
              </Disclosure>
            </Modal.Body>
            <Modal.Footer>
              <Button isDisabled={isStarting} type="button" variant="tertiary" onPress={() => onOpenChange(false)}>{copy.cancel}</Button>
              <Button isDisabled={!session} isPending={isStarting} type="submit">
                <FontAwesomeIcon aria-hidden icon={faPlus} className="size-3" />
                {copy.start}
              </Button>
            </Modal.Footer>
          </form>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function AddressFields({
  host,
  hostLabel,
  port,
  portLabel,
  allowZeroPort,
  onHostChange,
  onPortChange,
}: {
  readonly host: string;
  readonly hostLabel: string;
  readonly port: number;
  readonly portLabel: string;
  readonly allowZeroPort: boolean;
  readonly onHostChange: (value: string) => void;
  readonly onPortChange: (value: number) => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(networkWindowCopy);
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
      <TextControl label={hostLabel} value={host} onChange={onHostChange} />
      <NumberControl
        label={portLabel}
        value={port}
        minValue={allowZeroPort ? 0 : 1}
        maxValue={65_535}
        {...(allowZeroPort ? { description: copy.automaticPort } : {})}
        onChange={onPortChange}
      />
    </div>
  );
}

function TextControl({
  label,
  value,
  type = "text",
  autoComplete = "off",
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly type?: "text" | "password";
  readonly autoComplete?: string;
  readonly onChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <TextField fullWidth isRequired value={value} variant="secondary" onChange={onChange}>
      <Label>{label}</Label>
      <Input
        autoComplete={autoComplete}
        maxLength={type === "password" ? NETWORK_FORWARDING_LIMITS.socks5CredentialBytes : NETWORK_FORWARDING_LIMITS.hostCharacters}
        type={type}
      />
    </TextField>
  );
}

function NumberControl({
  label,
  value,
  minValue,
  maxValue,
  description,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly minValue: number;
  readonly maxValue?: number;
  readonly description?: string;
  readonly onChange: (value: number) => void;
}): React.JSX.Element {
  return (
    <NumberField
      commitBehavior="validate"
      fullWidth
      formatOptions={{ useGrouping: false }}
      isRequired
      minValue={minValue}
      {...(maxValue === undefined ? {} : { maxValue })}
      step={1}
      value={value}
      variant="secondary"
      onChange={(next) => onChange(Number.isFinite(next) ? next : minValue)}
    >
      <Label>{label}</Label>
      <NumberField.Group className="grid-cols-1"><NumberField.Input /></NumberField.Group>
      {description ? <Description>{description}</Description> : null}
    </NumberField>
  );
}

function SectionLabel({ icon, title }: { readonly icon: typeof faGlobe; readonly title: string }): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <FontAwesomeIcon aria-hidden icon={icon} className="size-3.5 text-muted" />
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{title}</p>
    </div>
  );
}

function ForwardEmptyState({
  icon,
  title,
  detail,
}: {
  readonly icon: typeof faRoute;
  readonly title: string;
  readonly detail: string;
}): React.JSX.Element {
  return (
    <EmptyState className="py-14" size="sm">
      <EmptyState.Media><FontAwesomeIcon aria-hidden icon={icon} /></EmptyState.Media>
      <EmptyState.Content>
        <EmptyState.Title>{title}</EmptyState.Title>
        <EmptyState.Description>{detail}</EmptyState.Description>
      </EmptyState.Content>
    </EmptyState>
  );
}

function Message({
  tone,
  title,
  detail,
}: {
  readonly tone: "danger" | "warning";
  readonly title: string;
  readonly detail: string;
}): React.JSX.Element {
  return (
    <div className={`flex gap-3 rounded-xl border px-4 py-3 ${tone === "danger" ? "border-danger/25 bg-danger-soft text-danger-soft-foreground" : "border-warning/25 bg-warning-soft text-warning-soft-foreground"}`} role={tone === "danger" ? "alert" : "status"}>
      <FontAwesomeIcon aria-hidden icon={faCircleExclamation} className="mt-0.5 size-3.5 shrink-0" />
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-xs leading-5 opacity-85">{detail}</p>
      </div>
    </div>
  );
}

function ConnectionChip({ status }: { readonly status: ConnectionStatus | undefined }): React.JSX.Element {
  const copy = useLocalizedCopy(networkWindowCopy);
  const color = status === "connected" ? "success" : status === "degraded" || status === "reconnecting" ? "warning" : "default";
  return <Chip color={color} size="sm" variant="soft">{connectionLabel(status, copy)}</Chip>;
}

function sessionColumn<T extends { readonly sessionId: string }>(
  sessionNames: ReadonlyMap<string, string>,
  copy: NetworkCopy,
): DataGridColumn<T> {
  return {
    id: "session",
    header: copy.session,
    isRowHeader: true,
    minWidth: 170,
    cell: (item) => (
      <div className="min-w-0">
        <p className="max-w-[220px] truncate text-sm font-medium text-foreground">{sessionNames.get(item.sessionId) ?? item.sessionId}</p>
        <p className="max-w-[220px] truncate font-mono text-[11px] text-muted">{item.sessionId}</p>
      </div>
    ),
  };
}

function endpointColumn<T>(
  id: string,
  header: string,
  value: (item: T) => { readonly host: string; readonly port: number } | null,
  copy: NetworkCopy,
): DataGridColumn<T> {
  return {
    id,
    header,
    minWidth: 180,
    cell: (item) => <span className="font-mono text-xs tabular-nums text-foreground">{formatEndpoint(value(item), copy)}</span>,
  };
}

function localStateColumn<T extends { readonly state: NetworkPortForwardSummary["state"] }>(copy: NetworkCopy, language: string): DataGridColumn<T> {
  return {
    id: "state",
    header: copy.state,
    minWidth: 160,
    cell: (item) => (
      <div className="space-y-1">
        <Chip color={stateColor(item.state.status)} size="sm" variant="soft">{localStateLabel(item.state.status, copy)}</Chip>
        <p className="text-[11px] tabular-nums text-muted">{formatMessage(copy.activeTotal, { active: item.state.activeConnections.toLocaleString(language), total: item.state.totalConnections.toLocaleString(language) })}</p>
        {item.state.reason ? <p className="text-[11px] text-muted">{localReasonLabel(item.state.reason, copy)}</p> : null}
      </div>
    ),
  };
}

function trafficColumn<T extends { readonly state: NetworkPortForwardSummary["state"] }>(copy: NetworkCopy, language: string): DataGridColumn<T> {
  return {
    id: "traffic",
    header: copy.traffic,
    minWidth: 145,
    cell: (item) => (
      <div className="font-mono text-[11px] leading-5 tabular-nums text-muted">
        <p>↑ {formatBytes(item.state.bytesToTarget, language)}</p>
        <p>↓ {formatBytes(item.state.bytesFromTarget, language)}</p>
      </div>
    ),
  };
}

function actionColumn<T>(
  label: string,
  onStop: (item: T) => void,
  accessibleName: (item: T) => string,
  copy: NetworkCopy,
): DataGridColumn<T> {
  return {
    id: "actions",
    header: <span className="sr-only">{copy.actions}</span>,
    align: "center",
    width: 68,
    minWidth: 68,
    maxWidth: 68,
    cell: (item) => (
      <Tooltip delay={250}>
        <Button aria-label={accessibleName(item)} isIconOnly size="sm" variant="danger-soft" onPress={() => onStop(item)}>
          <FontAwesomeIcon aria-hidden icon={faStop} className="size-3" />
        </Button>
        <Tooltip.Content>{label}</Tooltip.Content>
      </Tooltip>
    ),
  };
}

function selectedSessionForId(
  sessions: readonly NetworkSessionEntry[],
  sessionId: string,
): NetworkSessionEntry | undefined {
  return sessions.find(({ session }) => session.id === sessionId && session.liveness === "active");
}

function stopTargetTitle(target: StopTarget, copy: NetworkCopy): string {
  return target.kind === "port-forward"
    ? copy.stopPortForwardQuestion
    : target.kind === "socks5"
      ? copy.stopSocksQuestion
      : formatMessage(copy.stopReverseQuestion, { id: String(target.value.listenerId) });
}

function stopTargetDescription(target: StopTarget, sessions: ReadonlyMap<string, string>, copy: NetworkCopy): string {
  const session = sessions.get(target.value.sessionId) ?? target.value.sessionId;
  if (target.kind === "reverse-port-forward") {
    return formatMessage(copy.stopReverseDescription, { session, bind: formatEndpoint(target.value.bind, copy), destination: formatEndpoint(target.value.destination, copy) });
  }
  if (target.kind === "socks5") {
    return formatMessage(copy.stopSocksDescription, { session, bind: formatEndpoint(target.value.bind, copy) });
  }
  return formatMessage(copy.stopPortDescription, { session, bind: formatEndpoint(target.value.bind, copy), destination: formatEndpoint(target.value.destination, copy) });
}

function createTitle(kind: CreateKind, copy: NetworkCopy): string {
  return kind === "port-forward"
    ? copy.portForward
    : kind === "reverse-port-forward"
      ? copy.reversePortForward
      : copy.socks5Proxy;
}

function sessionLabel(entry: NetworkSessionEntry): string {
  const name = entry.session.name || entry.session.hostname || entry.session.id;
  return `${name} · ${entry.session.username}@${entry.session.hostname}`;
}

function formatEndpoint(value: { readonly host: string; readonly port: number } | null, copy: NetworkCopy): string {
  if (!value) return copy.legacyMetadataUnavailable;
  const host = value.host.includes(":") ? `[${value.host}]` : value.host;
  return `${host}:${value.port}`;
}

function formatBytes(value: number, language: string): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  const exponent = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const amount = value / 1024 ** exponent;
  const digits = amount >= 10 || exponent === 0 ? 0 : 1;
  return `${amount.toLocaleString(language, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })} ${units[exponent]}`;
}

function stateColor(status: NetworkPortForwardSummary["state"]["status"]): "success" | "warning" | "danger" | "default" {
  if (status === "listening") return "success";
  if (status === "starting" || status === "closing") return "warning";
  if (status === "failed") return "danger";
  return "default";
}

function connectionLabel(status: ConnectionStatus | undefined, copy: NetworkCopy): string {
  if (!status) return copy.loading;
  switch (status) {
    case "connected": return copy.statusConnected;
    case "degraded": return copy.statusDegraded;
    case "reconnecting": return copy.statusReconnecting;
    case "disconnected": return copy.statusDisconnected;
    case "connecting": return copy.statusConnecting;
    case "incompatible": return copy.statusIncompatible;
  }
}

function isUsableConnection(status: ConnectionStatus | undefined): boolean {
  return status === "connected" || status === "degraded" || status === "reconnecting";
}

function isWildcardBindHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized === "0.0.0.0" || normalized === "::" || normalized === "[::]";
}

function localStateLabel(status: NetworkPortForwardSummary["state"]["status"], copy: NetworkCopy): string {
  switch (status) {
    case "starting": return copy.statusStarting;
    case "listening": return copy.listening;
    case "closing": return copy.statusClosing;
    case "closed": return copy.statusClosed;
    case "failed": return copy.statusFailed;
  }
}

function localReasonLabel(reason: NonNullable<NetworkPortForwardSummary["state"]["reason"]>, copy: NetworkCopy): string {
  switch (reason) {
    case "requested": return copy.reasonRequested;
    case "aborted": return copy.reasonAborted;
    case "client-disconnected": return copy.reasonClientDisconnected;
    case "listener-error": return copy.reasonListenerError;
    case "transport-disconnected": return copy.reasonTransportDisconnected;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
