import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Chip, Dropdown, Label, Modal, Tooltip, toast } from "@heroui/react";
import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useNumberFormatter } from "@react-aria/i18n";
import { Heading } from "react-aria-components";
import {
  faArrowLeft,
  faArrowRight,
  faBolt,
  faBoxOpen,
  faBoxesStacked,
  faCamera,
  faCloudArrowUp,
  faCircleNodes,
  faComputer,
  faDesktop,
  faEllipsisVertical,
  faGear,
  faGlobe,
  faLink,
  faLinkSlash,
  faMagnifyingGlass,
  faNetworkWired,
  faKey,
  faPlus,
  faPowerOff,
  faRotate,
  faSatellite,
  faSatelliteDish,
  faTableColumns,
  faTerminal,
  faTriangleExclamation,
  faWindowRestore,
} from "@fortawesome/free-solid-svg-icons";
import { disconnectedSnapshot, SLIVER_PROTOCOL_COMPATIBILITY } from "../../shared/contracts";
import type { EventStreamStatus, SavedConfigSummary, SliverSnapshot } from "../../shared/contracts";
import { isUsableConnection } from "./connection-status";
import { useNavigationHistory } from "./use-navigation-history";
import { navigationShortcuts, shortcutAriaKeyShortcuts, useNavigationShortcuts } from "./navigation-shortcuts";
import { useConsoleShortcut } from "./window-shortcuts";
import { resolveKeyboardShortcut } from "../../shared/keyboard-shortcuts";
import {
  APPLICATION_SETTINGS_VERSION,
  DEFAULT_COMMAND_PALETTE_SHORTCUT,
  DEFAULT_APPLICATION_SETTINGS_STATE,
  resolveApplicationLanguage,
  type ApplicationSettingsState,
  type ApplicationSettingsValues,
  type ResolvedApplicationIcon,
} from "../../shared/application-settings-contracts";
import type { BeaconSummary, SessionSummary, TargetRef } from "../../shared/target-contracts";
import sliverDarkIcon from "../../../build/icon1a-dark.png";
import sliverLightIcon from "../../../build/icon1a-light.png";
import sliverPassionIcon from "../../../build/passion.png";
import {
  AppCommandPalette,
  type AppCommandPaletteCommand,
} from "./components/AppCommandPalette";
import { CommandPaletteShortcutKbd, isApplePlatform } from "./components/CommandPaletteShortcut";
import { useSessionContextActions } from "./components/useSessionContextActions";
import { SavedConfigSelector } from "./components/SavedConfigSelector";
import { SidebarZoomControls } from "./components/SidebarZoomControls";
import { useApplicationSettings } from "./components/ApplicationSettingsProvider";
import { ConnectionProvider } from "./components/ConnectionProvider";
import { BuildsPage } from "./pages/BuildsPage";
import { GeneratePage } from "./pages/GeneratePage";
import { LootPage } from "./pages/LootPage";
import { ADExplorerPage } from "./pages/ADExplorerPage";
import { CredentialsPage } from "./pages/CredentialsPage";
import { OperationsWorkspacePage } from "./pages/OperationsWorkspacePage";
import { OverviewPage } from "./pages/OverviewPage";
import { SettingsPage } from "./pages/SettingsPage";
import {
  SessionWorkspacePage,
  type SessionWorkspaceRoute,
} from "./pages/SessionWorkspacePage";
import { TargetsPage } from "./pages/TargetsPage";
import { ApplicationLocaleProvider, useMessages } from "./i18n/ApplicationLocaleProvider";
import { formatMessage, messagesForLanguage } from "./i18n/messages";
import { shellText, useShellText, type ShellCopyKey } from "./i18n/shell-copy";

type ViewId = "overview" | "operations" | "sessions" | "beacons" | "generate" | "artifacts" | "websites" | "ad-explorer" | "loot" | "credentials" | "settings";

const sidebarIcons = {
  dark: sliverDarkIcon,
  light: sliverLightIcon,
  passion: sliverPassionIcon,
} satisfies Record<ResolvedApplicationIcon, string>;

interface BeaconWorkspaceRoute {
  target: TargetRef;
  connectionIncarnation: number;
}

const overviewNavItem = { id: "overview" as const, icon: faNetworkWired };

const infrastructureNavItems = [
  { id: "generate" as const, icon: faBolt },
  {
    id: "artifacts" as const,
    icon: faBoxesStacked,
  },
  {
    id: "operations" as const,
    icon: faSatelliteDish,
  },
];

const websitesNavItem = { id: "websites" as const, icon: faGlobe };

const interactNavItems = [
  { id: "sessions" as const, icon: faComputer },
  { id: "beacons" as const, icon: faSatellite },
];

const dataNavItems = [
  { id: "ad-explorer" as const, icon: faCircleNodes },
  { id: "loot" as const, icon: faBoxOpen },
  { id: "credentials" as const, icon: faKey },
];

type NavigationItem =
  | typeof overviewNavItem
  | (typeof infrastructureNavItems)[number]
  | (typeof interactNavItems)[number]
  | (typeof dataNavItems)[number];

function SidebarNavigationItem({
  count,
  isDisabled,
  item,
  isCurrent,
  onAction,
}: {
  count?: number | undefined;
  isDisabled: boolean;
  item: NavigationItem;
  isCurrent: boolean;
  onAction: () => void;
}) {
  const { navigation } = useMessages();
  const label = navigation[item.id].label;
  const countFormatter = useNumberFormatter();
  const { collapsible, isMobile, isOpen } = useSidebar();
  const isIconCollapsed = collapsible === "icon" && !isMobile && !isOpen;

  return (
    <Sidebar.MenuItem
      id={item.id}
      aria-label={label}
      textValue={label}
      isCurrent={isCurrent}
      isDisabled={isDisabled}
      tooltip={false}
      onAction={onAction}
      {...(isIconCollapsed
        ? {
            tooltipProps: {
              content: label,
              delay: 250,
              placement: "right" as const,
            },
          }
        : {})}
    >
      <Sidebar.MenuIcon><FontAwesomeIcon icon={item.icon} /></Sidebar.MenuIcon>
      <Sidebar.MenuLabel>{label}</Sidebar.MenuLabel>
      {count && count > 0 ? <Sidebar.MenuChip>{countFormatter.format(count)}</Sidebar.MenuChip> : null}
    </Sidebar.MenuItem>
  );
}

export function App() {
  const applicationSettings = useApplicationSettings();
  const [standaloneSettings, setStandaloneSettings] = useState<ApplicationSettingsState>(
    DEFAULT_APPLICATION_SETTINGS_STATE,
  );
  const settings = applicationSettings?.settings ?? standaloneSettings;
  const language = resolveApplicationLanguage(settings);
  const t = (key: ShellCopyKey): string => shellText(language, key);
  const { settings: settingsCopy, shortcutActions, shell, navigation, palette } =
    messagesForLanguage(language);
  const [snapshot, setSnapshot] = useState<SliverSnapshot>(() => disconnectedSnapshot());
  const connected = isUsableConnection(snapshot.connection.status);
  const inventoryIdentity = connected ? [
    snapshot.connection.epoch,
    snapshot.connection.incarnation,
    snapshot.connection.server,
    snapshot.connection.configName,
  ].join("\0") : "";
  const latestLootEventId = snapshot.recentEvents.find((event) =>
    event.type === "loot-added" || event.type === "loot-removed")?.id ?? "";
  const [lootCountState, setLootCountState] = useState<{ identity: string; total: number }>();
  const [lootCountRefreshSequence, setLootCountRefreshSequence] = useState(0);
  const lootCountRequestSequence = useRef(0);
  const lootCount = lootCountState?.identity === inventoryIdentity ? lootCountState.total : undefined;
  const [credentialCountState, setCredentialCountState] = useState<{ identity: string; total: number }>();
  const [credentialCountRefreshSequence, setCredentialCountRefreshSequence] = useState(0);
  const credentialCountRequestSequence = useRef(0);
  const credentialCount = credentialCountState?.identity === inventoryIdentity ? credentialCountState.total : undefined;
  const acceptLootInventoryTotal = useCallback((total: number) => {
    if (!inventoryIdentity) return;
    lootCountRequestSequence.current += 1;
    setLootCountState({ identity: inventoryIdentity, total });
  }, [inventoryIdentity]);
  const acceptCredentialInventoryTotal = useCallback((total: number) => {
    if (!inventoryIdentity) return;
    credentialCountRequestSequence.current += 1;
    setCredentialCountState({ identity: inventoryIdentity, total });
  }, [inventoryIdentity]);
  const invalidateCredentialCount = useCallback(() => {
    setCredentialCountRefreshSequence((current) => current + 1);
  }, []);
  const isViewAvailable = useCallback((entry: ViewId) =>
    entry === "overview" || entry === "settings" || connected, [connected]);
  const { current: view, navigate: setView, goBack, goForward, canGoBack, canGoForward } =
    useNavigationHistory<ViewId>("overview", isViewAvailable);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [sessionWorkspaceRoute, setSessionWorkspaceRoute] = useState<SessionWorkspaceRoute>();
  const [beaconWorkspaceRoute, setBeaconWorkspaceRoute] = useState<BeaconWorkspaceRoute>();
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConfigSelectorOpen, setIsConfigSelectorOpen] = useState(false);
  const [isLoadingSavedConfigs, setIsLoadingSavedConfigs] = useState(true);
  const [savedConfigs, setSavedConfigs] = useState<SavedConfigSummary[]>([]);
  const [savedConfigError, setSavedConfigError] = useState<string>();
  const savedConfigLoadRef = useRef<Promise<void> | null>(null);
  const configSelectorInitializedRef = useRef(false);
  const initialSavedConfigLoadConsumedRef = useRef(false);
  const snapshotEventGenerationRef = useRef(0);
  const wasConnectedRef = useRef(false);
  const [dismissedCompatibilityKeys, setDismissedCompatibilityKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  useEffect(() => window.sliver.onCommandPaletteRequested(() => {
    setIsCommandPaletteOpen((current) => !current);
  }), []);

  const loadSavedConfigs = useCallback(async (afterInFlight = false): Promise<void> => {
    const activeRequest = savedConfigLoadRef.current;
    if (activeRequest) {
      await activeRequest;
      if (!afterInFlight) return;
      const trailingRequest = savedConfigLoadRef.current;
      if (trailingRequest) {
        await trailingRequest;
        return;
      }
    }

    const request = (async () => {
      setIsLoadingSavedConfigs(true);
      try {
        const result = await window.sliver.listSavedConfigs();
        if (!result.ok || !result.value) {
          setSavedConfigs([]);
          setSavedConfigError(result.error ?? t("loadConfigsFailed"));
          return;
        }
        setSavedConfigs(result.value);
        setSavedConfigError(undefined);
      } catch (error) {
        setSavedConfigs([]);
        setSavedConfigError(error instanceof Error ? error.message : String(error));
      } finally {
        setIsLoadingSavedConfigs(false);
      }
    })();
    savedConfigLoadRef.current = request;
    try {
      await request;
    } finally {
      if (savedConfigLoadRef.current === request) savedConfigLoadRef.current = null;
    }
  }, [language]);

  useEffect(() => {
    let mounted = true;
    let receivedEvent = false;
    const acceptSnapshot = (next: SliverSnapshot): void => {
      setSnapshot(next);
      // A new window may inherit a connection. Opening against the synthetic
      // disconnected snapshot can cancel the modal's entrance before it finishes.
      if (!configSelectorInitializedRef.current && next.connection.status !== "connecting") {
        configSelectorInitializedRef.current = true;
        const hasConnection = isUsableConnection(next.connection.status);
        if (hasConnection) initialSavedConfigLoadConsumedRef.current = true;
        setIsConfigSelectorOpen(!hasConnection);
      }
    };
    const unsubscribe = window.sliver.onSnapshotChanged((next) => {
      receivedEvent = true;
      if (mounted) {
        snapshotEventGenerationRef.current += 1;
        acceptSnapshot(next);
      }
    });
    void window.sliver.getSnapshot().then((next) => {
      if (mounted && !receivedEvent) acceptSnapshot(next);
    }).catch(() => {
      if (!mounted || receivedEvent || configSelectorInitializedRef.current) return;
      configSelectorInitializedRef.current = true;
      setIsConfigSelectorOpen(true);
    });
    void loadSavedConfigs();
    const reloadSavedConfigs = () => void loadSavedConfigs();
    window.addEventListener("focus", reloadSavedConfigs);
    return () => {
      mounted = false;
      unsubscribe();
      window.removeEventListener("focus", reloadSavedConfigs);
    };
  }, [loadSavedConfigs]);

  useEffect(() => {
    if (!isConfigSelectorOpen) return;
    // Disconnected startup shares the initial catalog request. Later openings,
    // including the first after an inherited connection, need a current scan.
    if (initialSavedConfigLoadConsumedRef.current) void loadSavedConfigs(true);
    else initialSavedConfigLoadConsumedRef.current = true;

    let active = true;
    let scheduled: number | undefined;
    let refreshing = false;
    let refreshNeeded = false;
    const scheduleRefresh = (): void => {
      refreshNeeded = true;
      if (refreshing || scheduled !== undefined) return;
      scheduled = window.setTimeout(() => void refreshCatalog(), 50);
    };
    const refreshCatalog = async (): Promise<void> => {
      scheduled = undefined;
      if (!active || !refreshNeeded) return;
      refreshNeeded = false;
      refreshing = true;
      try {
        await loadSavedConfigs(true);
      } finally {
        refreshing = false;
        if (active && refreshNeeded) scheduleRefresh();
      }
    };
    const unsubscribe = window.sliver.onSavedConfigsChanged(scheduleRefresh);
    return () => {
      active = false;
      unsubscribe();
      if (scheduled !== undefined) window.clearTimeout(scheduled);
    };
  }, [isConfigSelectorOpen, loadSavedConfigs]);

  useEffect(() => {
    const request = ++lootCountRequestSequence.current;
    if (!inventoryIdentity) {
      setLootCountState(undefined);
      return;
    }

    let active = true;
    void window.sliver.listLoot({ fileType: "all", limit: 1 }).then((result) => {
      if (!active || request !== lootCountRequestSequence.current) return;
      setLootCountState(result.ok && result.value
        ? { identity: inventoryIdentity, total: result.value.page.total }
        : undefined);
    }).catch(() => {
      if (active && request === lootCountRequestSequence.current) setLootCountState(undefined);
    });
    return () => { active = false; };
  }, [inventoryIdentity, latestLootEventId, lootCountRefreshSequence, snapshot.eventStream.status]);

  useEffect(() => {
    const request = ++credentialCountRequestSequence.current;
    if (!inventoryIdentity) {
      setCredentialCountState(undefined);
      return;
    }

    let active = true;
    void window.sliver.listCredentials({ kind: "all", limit: 1 }).then((result) => {
      if (!active || request !== credentialCountRequestSequence.current) return;
      setCredentialCountState(result.ok && result.value
        ? { identity: inventoryIdentity, total: result.value.page.total }
        : undefined);
    }).catch(() => {
      if (active && request === credentialCountRequestSequence.current) setCredentialCountState(undefined);
    });
    return () => { active = false; };
  }, [inventoryIdentity, credentialCountRefreshSequence, snapshot.eventStream.status]);

  const connect = useCallback(async (): Promise<void> => {
    const eventGeneration = snapshotEventGenerationRef.current;
    setIsConnecting(true);
    try {
      const result = await window.sliver.chooseConfig();
      if (!result.ok || !result.value) {
        if (result.error && !/cancel/i.test(result.error)) {
          toast.danger(t("connectionFailed"), { description: result.error });
        }
        return;
      }
      if (snapshotEventGenerationRef.current === eventGeneration) setSnapshot(result.value);
      setIsConfigSelectorOpen(false);
      toast.success(t("connected"), { description: result.value.connection.server });
    } catch (error) {
      toast.danger(t("connectionFailed"), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsConnecting(false);
    }
  }, [language]);

  const connectSavedConfig = useCallback(async (config: SavedConfigSummary): Promise<void> => {
    const eventGeneration = snapshotEventGenerationRef.current;
    setIsConnecting(true);
    try {
      const result = await window.sliver.connectSavedConfig(config.id);
      if (!result.ok || !result.value) {
        toast.danger(t("connectionFailed"), { description: result.error });
        return;
      }
      if (snapshotEventGenerationRef.current === eventGeneration) setSnapshot(result.value);
      setIsConfigSelectorOpen(false);
      toast.success(t("connected"), { description: result.value.connection.server });
    } catch (error) {
      toast.danger(t("connectionFailed"), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsConnecting(false);
    }
  }, [language]);

  const importConfig = useCallback(async (displayName: string): Promise<void> => {
    const result = await window.sliver.importConfig({ displayName });
    if (!result.ok || !result.value) {
      if (result.error && /cancel/i.test(result.error)) return;
      throw new Error(result.error ?? t("importConfigFailed"));
    }
    await loadSavedConfigs(true);
    toast.success(t("configImported"), { description: result.value.displayName });
  }, [language, loadSavedConfigs]);

  const removeConfig = useCallback(async (config: SavedConfigSummary): Promise<void> => {
    const result = await window.sliver.removeSavedConfig({ id: config.id });
    if (!result.ok) throw new Error(result.error ?? t("removeConfigFailed"));
    await loadSavedConfigs(true);
    toast.success(t("configForgotten"), {
      description: config.displayName,
    });
  }, [language, loadSavedConfigs]);

  const disconnect = useCallback(async () => {
    const eventGeneration = snapshotEventGenerationRef.current;
    const result = await window.sliver.disconnect();
    if (!result.ok || !result.value) {
      toast.danger(t("disconnectFailed"), { description: result.error });
      return;
    }
    if (snapshotEventGenerationRef.current === eventGeneration) setSnapshot(result.value);
  }, [language]);

  const refreshServer = useCallback(async (): Promise<void> => {
    const eventGeneration = snapshotEventGenerationRef.current;
    const result = await window.sliver.refresh();
    if (!result.ok || !result.value) {
      toast.danger(t("refreshServerFailed"), { description: result.error });
      return;
    }
    if (snapshotEventGenerationRef.current === eventGeneration) setSnapshot(result.value);
    setLootCountRefreshSequence((current) => current + 1);
    invalidateCredentialCount();
  }, [invalidateCredentialCount, language]);

  async function openWindow(inheritConnection: boolean) {
    const result = await window.sliver.openWindow({ inheritConnection });
    if (!result.ok) toast.danger(t("openWindowFailed"), { description: result.error });
  }

  async function reportScreenshot(): Promise<void> {
    try {
      const result = await window.sliver.reportScreenshot();
      if (!result.ok || !result.value) {
        toast.danger(t("captureScreenshotsFailed"), {
          description: result.error ?? t("screenshotsSaveFailed"),
        });
        return;
      }
      const count = result.value.files.length;
      const plural = new Intl.PluralRules(language).select(count);
      toast.success(t("screenshotsSaved"), {
        description: formatMessage(t(plural === "one" ? "screenshotOne" : plural === "few" ? "screenshotFew" : "screenshotMany"), {
          count: new Intl.NumberFormat(language).format(count),
          directory: result.value.directory,
        }),
      });
    } catch (error) {
      toast.danger(t("captureScreenshotsFailed"), {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function openCloudDeployment() {
    try {
      const result = await window.sliver.openCloudDeploymentWindow();
      if (!result.ok) {
        toast.danger(t("openCloudFailed"), { description: result.error });
      }
    } catch (error) {
      toast.danger(t("openCloudFailed"), {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function openLocalDeployment() {
    try {
      const result = await window.sliver.openLocalDeploymentWindow();
      if (!result.ok) toast.danger(t("openLocalFailed"), { description: result.error });
    } catch (error) {
      toast.danger(t("openLocalFailed"), {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function openRdp() {
    try {
      const result = await window.sliver.openRdpWindow();
      if (!result.ok) {
        toast.danger(t("openRdpFailed"), { description: result.error });
      }
    } catch {
      toast.danger(t("openRdpFailed"), {
        description: t("rdpOpenRequestFailed"),
      });
    }
  }

  const openConsole = useCallback(async () => {
    try {
      const result = await window.sliver.openConsoleWindow();
      if (!result.ok) {
        toast.danger(t("openConsoleFailed"), { description: result.error });
      }
    } catch {
      toast.danger(t("openConsoleFailed"), {
        description: t("consoleOpenRequestFailed"),
      });
    }
  }, [language]);

  useConsoleShortcut({ isEnabled: connected, onOpenConsole: openConsole, settings });

  const connectionInProgress = snapshot.connection.status === "connecting";

  useEffect(() => {
    if (connected) {
      setIsConfigSelectorOpen(false);
      wasConnectedRef.current = true;
      return;
    }
    if (connectionInProgress) return;
    if (wasConnectedRef.current) setIsConfigSelectorOpen(true);
    wasConnectedRef.current = false;
  }, [connected, connectionInProgress]);

  const compatibilityKey = compatibilityNoticeKey(snapshot);
  const isCompatibilityNoticeOpen = Boolean(
    connected &&
      compatibilityKey &&
      !isConnecting &&
      !isConfigSelectorOpen &&
      !dismissedCompatibilityKeys.has(compatibilityKey),
  );
  const setConfigSelectorOpen = useCallback((isOpen: boolean) => {
    // Explicit operator choices take precedence over pending startup state.
    configSelectorInitializedRef.current = true;
    initialSavedConfigLoadConsumedRef.current = true;
    setIsConfigSelectorOpen(isOpen);
  }, []);
  const setCompatibilityNoticeOpen = useCallback((isOpen: boolean) => {
    if (isOpen || !compatibilityKey) return;
    setDismissedCompatibilityKeys((current) => {
      if (current.has(compatibilityKey)) return current;
      const next = new Set(current);
      next.add(compatibilityKey);
      return next;
    });
  }, [compatibilityKey]);
  const changeView = useCallback((nextView: ViewId) => {
    setSessionWorkspaceRoute(undefined);
    setBeaconWorkspaceRoute(undefined);
    setView(nextView);
  }, [setView]);
  const navigateBack = useCallback(() => {
    if (!canGoBack) return;
    setSessionWorkspaceRoute(undefined);
    setBeaconWorkspaceRoute(undefined);
    goBack();
  }, [canGoBack, goBack]);
  const navigateForward = useCallback(() => {
    if (!canGoForward) return;
    setSessionWorkspaceRoute(undefined);
    setBeaconWorkspaceRoute(undefined);
    goForward();
  }, [canGoForward, goForward]);
  useNavigationShortcuts({
    settings,
    canGoBack,
    canGoForward,
    goBack: navigateBack,
    goForward: navigateForward,
  });
  const updateSettings = useCallback((
    updater: (current: ApplicationSettingsValues) => ApplicationSettingsValues,
  ): void => {
    if (applicationSettings) {
      void applicationSettings.updateSettings(updater);
      return;
    }
    setStandaloneSettings((current) => ({
      v: APPLICATION_SETTINGS_VERSION,
      revision: current.revision + 1,
      systemLanguage: current.systemLanguage,
      ...updater({
        language: current.language,
        theme: current.theme,
        appIcon: current.appIcon,
        reduceMotion: current.reduceMotion,
        disableWindowTransparency: current.disableWindowTransparency,
        reportScreenshotDirectory: current.reportScreenshotDirectory,
        commandPaletteShortcut: current.commandPaletteShortcut,
        keyboardShortcuts: current.keyboardShortcuts,
        terminal: current.terminal,
        overview: current.overview,
        rdp: current.rdp,
      }),
    }));
  }, [applicationSettings]);
  const openSessionWorkspace = useCallback((session: SessionSummary, target: TargetRef) => {
    const backendEpoch = snapshot.connection.epoch;
    if (
      backendEpoch === undefined ||
      target.mode !== "session" ||
      target.id !== session.id ||
      target.backendEpoch !== backendEpoch
    ) {
      toast.warning(t("sessionChanged"), { description: t("reconnectSession") });
      return;
    }
    setSessionWorkspaceRoute({
      sessionId: session.id,
      backendEpoch,
      connectionIncarnation: snapshot.connection.incarnation ?? 0,
      targetFingerprint: target.fingerprint,
    });
    setBeaconWorkspaceRoute(undefined);
    setView("sessions");
  }, [language, setView, snapshot.connection.epoch, snapshot.connection.incarnation]);
  const changeSessionWorkspace = useCallback((next: SliverSnapshot, route: SessionWorkspaceRoute) => {
    setSnapshot(next);
    setSessionWorkspaceRoute(route);
  }, []);
  const openBeaconWorkspace = useCallback((beacon: BeaconSummary, target: TargetRef) => {
    const backendEpoch = snapshot.connection.epoch;
    if (
      backendEpoch === undefined ||
      target.mode !== "beacon" ||
      target.id !== beacon.id ||
      target.backendEpoch !== backendEpoch
    ) {
      toast.warning(t("beaconChanged"), { description: t("reconnectBeacon") });
      return;
    }
    setBeaconWorkspaceRoute({
      target,
      connectionIncarnation: snapshot.connection.incarnation ?? 0,
    });
    setSessionWorkspaceRoute(undefined);
    setView("beacons");
  }, [language, setView, snapshot.connection.epoch, snapshot.connection.incarnation]);

  useEffect(() => {
    if (!sessionWorkspaceRoute) return;
    if (
      !connected ||
      snapshot.connection.epoch !== sessionWorkspaceRoute.backendEpoch ||
      (snapshot.connection.incarnation ?? 0) !== sessionWorkspaceRoute.connectionIncarnation
    ) setSessionWorkspaceRoute(undefined);
  }, [
    connected,
    sessionWorkspaceRoute,
    snapshot.connection.epoch,
    snapshot.connection.incarnation,
  ]);

  useEffect(() => {
    if (!beaconWorkspaceRoute) return;
    if (
      !connected ||
      snapshot.connection.epoch !== beaconWorkspaceRoute.target.backendEpoch ||
      (snapshot.connection.incarnation ?? 0) !== beaconWorkspaceRoute.connectionIncarnation
    ) setBeaconWorkspaceRoute(undefined);
  }, [
    beaconWorkspaceRoute,
    connected,
    snapshot.connection.epoch,
    snapshot.connection.incarnation,
  ]);

  const historyShortcuts = navigationShortcuts(isApplePlatform(), settings);
  const consoleShortcut = resolveKeyboardShortcut("openConsole", settings, isApplePlatform());
  const { actionsForTarget: targetPaletteActions, isBusy: isSelectingPaletteTarget } = useSessionContextActions({
    snapshot,
    onSnapshot: setSnapshot,
    onOpenSession: openSessionWorkspace,
    onOpenBeacon: openBeaconWorkspace,
  });
  const targetRefs = new Map(snapshot.targetContext.selectableTargets.map((target) => [
    `${target.mode}:${target.id}`, target,
  ]));
  const targetCommands: AppCommandPaletteCommand[] = connected
    ? [...snapshot.domains.sessions.items, ...snapshot.domains.beacons.items]
      .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
      .flatMap((target): AppCommandPaletteCommand[] => {
        const ref = targetRefs.get(`${target.mode}:${target.id}`);
        if (!ref || ref.backendEpoch !== snapshot.connection.epoch) return [];
        const isSession = target.mode === "session";
        return [{
          id: `navigate-target-${target.mode}-${target.id}`,
          group: isSession ? "Sessions" : "Beacons",
          icon: isSession ? faComputer : faSatellite,
          label: target.name || target.id,
          description: [isSession ? shell.session : shell.beacon, target.hostname, target.username, target.id]
            .filter(Boolean).join(" · "),
          keywords: [target.os, target.arch, target.remoteAddress],
          isCurrent: isSession
            ? view === "sessions" && sessionWorkspaceRoute?.sessionId === target.id &&
              sessionWorkspaceRoute.targetFingerprint === ref.fingerprint
            : view === "beacons" && beaconWorkspaceRoute?.target.id === target.id &&
              beaconWorkspaceRoute.target.fingerprint === ref.fingerprint,
          isDisabled: isSelectingPaletteTarget,
          onAction: () => {
            void targetPaletteActions(ref).find((action) => action.id === "target.interact")?.onAction();
          },
        }];
      })
    : [];
  const navigationCommands = [
    overviewNavItem,
    ...infrastructureNavItems,
    websitesNavItem,
    ...interactNavItems,
    ...dataNavItems,
  ].map((item): AppCommandPaletteCommand => ({
    id: `navigate-${item.id}`,
    group: "Navigate",
    icon: item.icon,
    ...navigation[item.id],
    isCurrent: view === item.id,
    isDisabled: !isViewAvailable(item.id),
    onAction: () => changeView(item.id),
  }));
  const commandPaletteCommands: readonly AppCommandPaletteCommand[] = [
    ...navigationCommands,
    ...targetCommands,
    {
      id: "navigate-settings",
      group: "Navigate",
      icon: faGear,
      label: settingsCopy.heading,
      description: palette.settingsDescription,
      keywords: ["preferences", "language", settingsCopy.language],
      isCurrent: view === "settings",
      onAction: () => {
        setConfigSelectorOpen(false);
        changeView("settings");
      },
    },
    {
      id: "navigate-back",
      group: "Navigate",
      icon: faArrowLeft,
      label: shortcutActions.navigateBack.label,
      description: palette.backDescription,
      keywords: ["previous", "history"],
      shortcut: historyShortcuts.back.shortcut,
      isDisabled: !canGoBack,
      onAction: navigateBack,
    },
    {
      id: "navigate-forward",
      group: "Navigate",
      icon: faArrowRight,
      label: shortcutActions.navigateForward.label,
      description: palette.forwardDescription,
      keywords: ["next", "history"],
      shortcut: historyShortcuts.forward.shortcut,
      isDisabled: !canGoForward,
      onAction: navigateForward,
    },
    {
      id: "server-switch-config",
      group: "Server",
      icon: faLink,
      label: shell.savedConfigurations,
      description: palette.savedDescription,
      keywords: ["switch server", "connect"],
      onAction: () => setConfigSelectorOpen(true),
    },
    {
      id: "server-console",
      group: "Server",
      icon: faTerminal,
      label: shell.openConsole,
      shortcut: consoleShortcut,
      description: connected ? palette.consoleDescription : palette.connectFirst,
      keywords: ["terminal"],
      isDisabled: !connected,
      onAction: () => void openConsole(),
    },
    {
      id: "server-disconnect",
      group: "Server",
      icon: faLinkSlash,
      label: shell.disconnect,
      description: connected ? palette.disconnectDescription : palette.noConnection,
      isDisabled: !connected,
      onAction: () => void disconnect(),
    },
    {
      id: "server-refresh",
      group: "Server",
      icon: faRotate,
      label: shortcutActions.refreshServer.label,
      shortcut: resolveKeyboardShortcut("refreshServer", settings, isApplePlatform()),
      description: connected ? palette.refreshDescription : palette.connectFirst,
      keywords: ["reload", "sync"],
      isDisabled: !connected,
      onAction: () => void refreshServer(),
    },
    {
      id: "window-cloud-deployment",
      group: "Windows",
      icon: faCloudArrowUp,
      label: palette.cloudDeployment,
      description: palette.cloudDescription,
      keywords: ["aws", "cloud infrastructure"],
      onAction: () => void openCloudDeployment(),
    },
    {
      id: "window-local-deployment",
      group: "Windows",
      icon: faComputer,
      label: t("localDeployment"),
      description: t("localDeploymentDescription"),
      keywords: ["local", "server", "builder", "crackstation"],
      onAction: () => void openLocalDeployment(),
    },
    {
      id: "window-rdp",
      group: "Windows",
      icon: faDesktop,
      label: palette.remoteDesktop,
      description: palette.remoteDesktopDescription,
      keywords: ["rdp", "remote desktop", "windows", "network"],
      onAction: () => void openRdp(),
    },
    {
      id: "report-screenshot",
      group: "Windows",
      icon: faCamera,
      label: shortcutActions.reportScreenshot.label,
      shortcut: resolveKeyboardShortcut("reportScreenshot", settings, isApplePlatform()),
      description: palette.screenshotDescription,
      keywords: ["capture", "windows", "desktop"],
      onAction: () => void reportScreenshot(),
    },
    {
      id: "window-same-server",
      group: "Windows",
      icon: faWindowRestore,
      label: palette.newConnectedWindow,
      shortcut: resolveKeyboardShortcut("duplicateWindow", settings, isApplePlatform()),
      description: connected ? palette.newConnectedDescription : palette.connectFirst,
      keywords: ["duplicate", "same server"],
      isDisabled: !connected,
      onAction: () => void openWindow(true),
    },
    {
      id: "window-different-server",
      group: "Windows",
      icon: faPlus,
      label: palette.newConnectionWindow,
      shortcut: resolveKeyboardShortcut("newWindow", settings, isApplePlatform()),
      description: palette.newConnectionDescription,
      keywords: ["different server"],
      onAction: () => void openWindow(false),
    },
  ];

  const content = (
    <Sidebar.Provider
      className="app-shell"
      collapsible="icon"
      data-platform={globalThis.navigator?.platform.startsWith("Mac") ? "mac" : "other"}
      defaultOpen
    >
      <Sidebar className="app-sidebar">
        <NavigationContent
          snapshot={snapshot}
          lootCount={lootCount}
          credentialCount={credentialCount}
          view={view}
          onDisconnect={() => void disconnect()}
          onExitApp={() => void window.sliver.exitApp()}
          onSettings={() => {
            setConfigSelectorOpen(false);
            changeView("settings");
          }}
          onSwitchConfig={() => setConfigSelectorOpen(true)}
          onViewChange={changeView}
        />
        <Sidebar.Rail />
      </Sidebar>
      <Sidebar.Mobile backdrop="blur" className="app-sidebar">
        <NavigationContent
          snapshot={snapshot}
          lootCount={lootCount}
          credentialCount={credentialCount}
          view={view}
          onDisconnect={() => void disconnect()}
          onExitApp={() => void window.sliver.exitApp()}
          onSettings={() => {
            setConfigSelectorOpen(false);
            changeView("settings");
          }}
          onSwitchConfig={() => setConfigSelectorOpen(true)}
          onViewChange={changeView}
        />
      </Sidebar.Mobile>
      <Sidebar.Main className="app-main min-w-0">
        <header className="app-header">
          <div aria-hidden="true" className="app-header-drag-region" />
          <div className="header-server">
            <div className="header-server__label hidden min-w-0 text-center sm:block">
              <p className="truncate text-sm font-medium text-foreground">
                {connected ? snapshot.connection.server : shell.noServer}
              </p>
              <p className="truncate text-xs text-muted">
                {connected
                  ? `${snapshot.connection.operator ?? shell.operator} · ${snapshot.connection.configName ?? shell.configuration}`
                  : shell.chooseConfig}
              </p>
            </div>
          </div>
          <div className="header-actions">
            {connected ? <EventStatus status={snapshot.eventStream.status} /> : null}
            {connected && snapshot.connection.status === "reconnecting" ? <ReconnectingStatus /> : null}
            <Tooltip delay={250}>
              <Button
                aria-label={shell.openPalette}
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={() => setIsCommandPaletteOpen(true)}
              >
                <FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} />
              </Button>
              <Tooltip.Content placement="bottom">
                <span className="flex items-center gap-2">
                  {shell.commandPalette}
                  <CommandPaletteShortcutKbd className="text-xs" shortcut={settings.commandPaletteShortcut} />
                </span>
              </Tooltip.Content>
            </Tooltip>
            <WindowMenu connected={connected} settings={settings} onOpenWindow={openWindow} />
            <Tooltip delay={250}>
              <Button
                aria-label={shell.openConsole}
                isDisabled={!connected}
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={() => void openConsole()}
                render={(props) => (
                  <button {...props} aria-keyshortcuts={shortcutAriaKeyShortcuts(consoleShortcut)} />
                )}
              >
                <FontAwesomeIcon aria-hidden icon={faTerminal} />
              </Button>
              <Tooltip.Content placement="bottom">
                <span className="flex items-center gap-2">
                  {connected ? shell.consoleTooltip : shell.connectFirstTooltip}
                  <CommandPaletteShortcutKbd className="text-xs" shortcut={consoleShortcut} />
                </span>
              </Tooltip.Content>
            </Tooltip>
            {!connected ? (
              <Button size="sm" isPending={isConnecting} onPress={() => setConfigSelectorOpen(true)}>
                <FontAwesomeIcon icon={faLink} /> {shell.connect}
              </Button>
            ) : null}
          </div>
        </header>
        <div
          className={view === "overview" ? "app-content app-content--overview" : view === "generate" && connected
            ? "app-content app-content--generate"
            : "app-content"}
        >
          {view === "overview" ? <OverviewPage snapshot={snapshot} onSnapshot={setSnapshot} onNavigate={changeView}
            onOpenSession={openSessionWorkspace} onOpenBeacon={openBeaconWorkspace} /> : view === "settings" ? (
            <SettingsPage
              isSaving={applicationSettings
                ? !applicationSettings.isReady || applicationSettings.isSaving
                : false}
              settings={settings}
              onDisableWindowTransparencyChange={(disableWindowTransparency) => updateSettings((current) => ({
                ...current,
                disableWindowTransparency,
              }))}
              onAppIconChange={(appIcon) => updateSettings((current) => ({
                ...current,
                appIcon,
              }))}
              onLanguageChange={(language) => updateSettings((current) => ({ ...current, language }))}
              onReportScreenshotDirectoryChange={(reportScreenshotDirectory) => updateSettings((current) => ({
                ...current,
                reportScreenshotDirectory,
              }))}
              onResetKeyboardShortcuts={() => updateSettings((current) => ({
                ...current,
                commandPaletteShortcut: DEFAULT_COMMAND_PALETTE_SHORTCUT,
                keyboardShortcuts: {},
              }))}
              onKeyboardShortcutChange={(action, shortcut) => updateSettings((current) => {
                if (action === "commandPalette") return { ...current, commandPaletteShortcut: shortcut ?? DEFAULT_COMMAND_PALETTE_SHORTCUT };
                const keyboardShortcuts = { ...current.keyboardShortcuts };
                if (shortcut === undefined) delete keyboardShortcuts[action];
                else keyboardShortcuts[action] = shortcut;
                return { ...current, keyboardShortcuts };
              })}
              onReduceMotionChange={(reduceMotion) => updateSettings((current) => ({
                ...current,
                reduceMotion,
              }))}
              onTerminalChange={(terminal) => updateSettings((current) => ({
                ...current,
                terminal,
              }))}
              onThemeChange={(theme) => updateSettings((current) => ({
                ...current,
                theme,
              }))}
            />
          ) : connected ? (
            <>
              {view === "operations" || view === "websites" ? (
                <OperationsWorkspacePage snapshot={snapshot} selectedTab={view} onTabChange={changeView} />
              ) : null}
              {view === "sessions" ? (
                sessionWorkspaceRoute ? (
                  <SessionWorkspacePage
                    key={`session-workspace:${sessionWorkspaceRoute.backendEpoch}:${sessionWorkspaceRoute.connectionIncarnation}:${sessionWorkspaceRoute.sessionId}:${sessionWorkspaceRoute.targetFingerprint}`}
                    route={sessionWorkspaceRoute}
                    session={snapshot.targetContext.activeTargetSummary?.mode === "session"
                      ? snapshot.targetContext.activeTargetSummary
                      : null}
                    snapshot={snapshot}
                    onBack={() => setSessionWorkspaceRoute(undefined)}
                    onSessionChange={changeSessionWorkspace}
                    onSnapshot={setSnapshot}
                  />
                ) : (
                  <TargetsPage
                    key="sessions"
                    mode="session"
                    snapshot={snapshot}
                    onOpenSession={openSessionWorkspace}
                    onSnapshot={setSnapshot}
                  />
                )
              ) : null}
              {view === "beacons" ? (
                beaconWorkspaceRoute ? (
                  <TargetsPage
                    key={`beacon-workspace:${beaconWorkspaceRoute.target.backendEpoch}:${beaconWorkspaceRoute.connectionIncarnation}:${beaconWorkspaceRoute.target.id}:${beaconWorkspaceRoute.target.fingerprint}`}
                    expectedTarget={beaconWorkspaceRoute.target}
                    mode="beacon"
                    presentation="dedicated"
                    snapshot={snapshot}
                    onBack={() => setBeaconWorkspaceRoute(undefined)}
                    onOpenBeacon={openBeaconWorkspace}
                    onSnapshot={setSnapshot}
                  />
                ) : (
                  <TargetsPage
                    key="beacons"
                    mode="beacon"
                    snapshot={snapshot}
                    onOpenBeacon={openBeaconWorkspace}
                    onSnapshot={setSnapshot}
                  />
                )
              ) : null}
              {view === "generate" ? <GeneratePage snapshot={snapshot} /> : null}
              {view === "artifacts" ? <BuildsPage snapshot={snapshot} /> : null}
              {view === "ad-explorer" ? <ADExplorerPage snapshot={snapshot} /> : null}
              {view === "loot" ? <LootPage snapshot={snapshot} onInventoryTotal={acceptLootInventoryTotal} /> : null}
              {view === "credentials" ? <CredentialsPage snapshot={snapshot} onInventoryTotal={acceptCredentialInventoryTotal} onInventoryChanged={invalidateCredentialCount} /> : null}
            </>
          ) : null}
        </div>
        <SavedConfigSelector
          configs={savedConfigs}
          error={savedConfigError}
          isConnecting={isConnecting}
          isLoading={isLoadingSavedConfigs}
          isOpen={isConfigSelectorOpen}
          onChooseFile={connect}
          onConnect={connectSavedConfig}
          onImport={importConfig}
          onOpenCloudDeployment={openCloudDeployment}
          onOpenLocalDeployment={openLocalDeployment}
          onOpenChange={setConfigSelectorOpen}
          onRefresh={loadSavedConfigs}
          onRemove={removeConfig}
        />
        <CompatibilityMismatchModal
          isOpen={isCompatibilityNoticeOpen}
          snapshot={snapshot}
          onOpenChange={setCompatibilityNoticeOpen}
        />
        <AppCommandPalette
          commands={commandPaletteCommands}
          hasMoreTargets={connected && (snapshot.domains.sessions.page.truncated || snapshot.domains.beacons.page.truncated)}
          isOpen={isCommandPaletteOpen}
          shortcut={settings.commandPaletteShortcut}
          onOpenChange={setIsCommandPaletteOpen}
        />
      </Sidebar.Main>
      <WindowNavigation
        settings={settings}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onBack={navigateBack}
        onForward={navigateForward}
      />
    </Sidebar.Provider>
  );

  const workspace = <ConnectionProvider connection={snapshot.connection}>{content}</ConnectionProvider>;
  return applicationSettings ? workspace : (
    <ApplicationLocaleProvider language={language}>{workspace}</ApplicationLocaleProvider>
  );
}

function WindowNavigation({ canGoBack, canGoForward, onBack, onForward, settings }: {
  settings: ApplicationSettingsState;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
}) {
  const { shell, shortcutActions } = useMessages();
  const { isMobile, isMobileOpen, isOpen, toggleSidebar } = useSidebar();
  const sidebarLabel = (isMobile ? isMobileOpen : isOpen) ? shell.collapseSidebar : shell.expandSidebar;
  const shortcuts = navigationShortcuts(isApplePlatform(), settings);
  const actions = [
    { id: "sidebar", label: sidebarLabel, icon: faTableColumns, onPress: toggleSidebar, isDisabled: false, shortcut: undefined },
    { id: "back", label: shortcutActions.navigateBack.label, icon: faArrowLeft, onPress: onBack, isDisabled: !canGoBack, shortcut: shortcuts.back },
    { id: "forward", label: shortcutActions.navigateForward.label, icon: faArrowRight, onPress: onForward, isDisabled: !canGoForward, shortcut: shortcuts.forward },
  ];

  return (
    <nav aria-label={shell.windowNavigation} className="window-navigation">
      {actions.map(({ id, label, icon, onPress, isDisabled, shortcut }) => (
        <Tooltip delay={250} key={id}>
          <Button
            aria-label={label}
            {...(id === "sidebar" ? { "aria-expanded": isMobile ? isMobileOpen : isOpen } : {})}
            className="window-navigation__button"
            isDisabled={isDisabled}
            isIconOnly
            size="sm"
            variant="ghost"
            render={(props) => (
              <button {...props} {...(shortcut ? { "aria-keyshortcuts": shortcut.ariaKeyShortcuts } : {})} />
            )}
            onPress={onPress}
          >
            <FontAwesomeIcon aria-hidden icon={icon} />
          </Button>
          <Tooltip.Content placement="bottom">
            <span className="flex items-center gap-2">
              {label}
              {shortcut ? <CommandPaletteShortcutKbd className="text-xs" shortcut={shortcut.shortcut} /> : null}
            </span>
          </Tooltip.Content>
        </Tooltip>
      ))}
    </nav>
  );
}

export function NavigationContent({
  snapshot,
  lootCount,
  credentialCount,
  view,
  onDisconnect,
  onExitApp,
  onSettings,
  onSwitchConfig,
  onViewChange,
}: {
  snapshot: SliverSnapshot;
  lootCount?: number | undefined;
  credentialCount?: number | undefined;
  view: ViewId;
  onDisconnect: () => void;
  onExitApp: () => void;
  onSettings: () => void;
  onSwitchConfig: () => void;
  onViewChange: (view: ViewId) => void;
}) {
  const applicationSettings = useApplicationSettings();
  const { shell } = useMessages();
  const sidebarIcon = applicationSettings?.resolvedAppIcon ?? "dark";
  const connected = isUsableConnection(snapshot.connection.status);
  const { setMobileOpen } = useSidebar();
  const switchConfig = () => {
    setMobileOpen(false);
    onSwitchConfig();
  };
  const disconnectCurrentServer = () => {
    setMobileOpen(false);
    onDisconnect();
  };
  const exitApp = () => {
    setMobileOpen(false);
    onExitApp();
  };
  const openSettings = () => {
    setMobileOpen(false);
    onSettings();
  };
  const navigate = (nextView: ViewId) => {
    setMobileOpen(false);
    onViewChange(nextView);
  };
  return (
    <>
      <Heading className="sr-only" slot="title">{shell.navigation}</Heading>
      <Sidebar.Header className="brand-block">
        <div className="brand-mark" aria-hidden="true">
          <img alt="" className="brand-mark__image" draggable={false} src={sidebarIcons[sidebarIcon]} />
        </div>
        <div className="min-w-0" data-sidebar="label">
          <p className="truncate text-sm font-semibold tracking-tight">Sliver Desktop</p>
          <p className="truncate text-[11px] text-muted">{shell.operatorConsole}</p>
        </div>
      </Sidebar.Header>
      <Sidebar.Content>
        <Sidebar.Group className="mt-3">
          <Sidebar.Menu aria-label={shell.overviewNavigation} showGuideLines={false}>
            <SidebarNavigationItem item={overviewNavItem} isCurrent={view === "overview"}
              isDisabled={false} onAction={() => navigate("overview")} />
          </Sidebar.Menu>
        </Sidebar.Group>
        <Sidebar.Group>
          <Sidebar.GroupLabel>{shell.operational}</Sidebar.GroupLabel>
          <Sidebar.Menu aria-label={shell.operationalNavigation} showGuideLines={false}>
            {infrastructureNavItems.map((item) => (
              <SidebarNavigationItem
                key={item.id}
                count={item.id === "operations" ? snapshot.jobs.length : undefined}
                item={item}
                isCurrent={view === item.id || (item.id === "operations" && view === "websites")}
                isDisabled={!connected}
                onAction={() => navigate(item.id)}
              />
            ))}
          </Sidebar.Menu>
        </Sidebar.Group>
        <Sidebar.Group>
          <Sidebar.GroupLabel>{shell.interact}</Sidebar.GroupLabel>
          <Sidebar.Menu aria-label={shell.interactNavigation} showGuideLines={false}>
            {interactNavItems.map((item) => (
              <SidebarNavigationItem
                key={item.id}
                count={item.id === "sessions"
                  ? snapshot.domains.sessions.page.total
                  : snapshot.domains.beacons.page.total}
                item={item}
                isCurrent={view === item.id}
                isDisabled={!connected}
                onAction={() => navigate(item.id)}
              />
            ))}
          </Sidebar.Menu>
        </Sidebar.Group>
        <Sidebar.Group>
          <Sidebar.GroupLabel>{shell.data}</Sidebar.GroupLabel>
          <Sidebar.Menu aria-label={shell.dataNavigation} showGuideLines={false}>
            {dataNavItems.map((item) => (
              <SidebarNavigationItem
                key={item.id}
                count={item.id === "loot" ? lootCount : item.id === "credentials" ? credentialCount : undefined}
                item={item}
                isCurrent={view === item.id}
                isDisabled={!connected}
                onAction={() => navigate(item.id)}
              />
            ))}
          </Sidebar.Menu>
        </Sidebar.Group>
      </Sidebar.Content>
      <Sidebar.Footer>
        <SidebarZoomControls />
        <ConnectionMenu
          snapshot={snapshot}
          onDisconnect={disconnectCurrentServer}
          onExitApp={exitApp}
          onSettings={openSettings}
          onSwitchConfig={switchConfig}
        />
      </Sidebar.Footer>
    </>
  );
}

export function ConnectionMenu({
  snapshot,
  onDisconnect,
  onExitApp,
  onSettings,
  onSwitchConfig,
}: {
  snapshot: SliverSnapshot;
  onDisconnect: () => void;
  onExitApp: () => void;
  onSettings: () => void;
  onSwitchConfig: () => void;
}) {
  const connected = isUsableConnection(snapshot.connection.status);
  const { settings: settingsCopy, shell } = useMessages();
  const operator = snapshot.connection.operator ?? shell.server;
  const { collapsible, isMobile, isOpen } = useSidebar();
  const isIconCollapsed = collapsible === "icon" && !isMobile && !isOpen;

  return (
    <Tooltip delay={250} isDisabled={!isIconCollapsed}>
      <Dropdown>
        <Button
          aria-label={connected ? formatMessage(shell.currentServer, { operator }) : shell.applicationMenuOffline}
          className="connection-summary connection-summary--trigger"
          fullWidth={!isIconCollapsed}
          isIconOnly={isIconCollapsed}
          variant="ghost"
        >
          <span
            className={`connection-summary__status status-dot status-dot--${connected ? "connected" : "stopped"}`}
          />
          <span className="min-w-0 text-left" data-sidebar="label">
            <span className="block truncate text-xs font-medium">{connected ? operator : shell.offline}</span>
            <span className="block truncate text-[11px] text-muted">
              {connected ? snapshot.connection.version : shell.noChannel}
            </span>
          </span>
          <FontAwesomeIcon
            aria-hidden
            className={`connection-summary__menu-icon size-3.5 shrink-0 text-muted${isIconCollapsed ? "" : " ms-auto"}`}
            icon={faEllipsisVertical}
          />
        </Button>
        <Dropdown.Popover className="min-w-56" placement="top start">
          <Dropdown.Menu
            aria-label={shell.applicationActions}
            onAction={(key) => {
              if (String(key) === "switch-config") onSwitchConfig();
              if (String(key) === "disconnect") onDisconnect();
              if (String(key) === "exit-app") onExitApp();
              if (String(key) === "settings") onSettings();
            }}
          >
            <Dropdown.Item id="exit-app" textValue={shell.exit} variant="danger">
              <FontAwesomeIcon aria-hidden className="size-3.5 shrink-0 text-danger" icon={faPowerOff} />
              <Label>{shell.exit}</Label>
            </Dropdown.Item>
            {connected ? (
              <Dropdown.Item id="disconnect" textValue={shell.disconnect} variant="danger">
                <FontAwesomeIcon aria-hidden className="size-3.5 shrink-0 text-danger" icon={faLinkSlash} />
                <Label>{shell.disconnect}</Label>
              </Dropdown.Item>
            ) : null}
            <Dropdown.Item id="switch-config" textValue={shell.switchConfig}>
              <FontAwesomeIcon aria-hidden className="size-3.5 shrink-0 text-muted" icon={faLink} />
              <Label>{shell.switchConfig}</Label>
            </Dropdown.Item>
            <Dropdown.Item id="settings" textValue={settingsCopy.heading}>
              <FontAwesomeIcon aria-hidden className="size-3.5 shrink-0 text-muted" icon={faGear} />
              <Label>{settingsCopy.heading}</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <Tooltip.Content placement="right">{shell.applicationMenu}</Tooltip.Content>
    </Tooltip>
  );
}

export function WindowMenu({
  connected,
  onOpenWindow,
  settings = DEFAULT_APPLICATION_SETTINGS_STATE,
}: {
  connected: boolean;
  onOpenWindow: (inherit: boolean) => Promise<void>;
  settings?: ApplicationSettingsState;
}) {
  const { shell } = useMessages();
  const newWindowShortcut = resolveKeyboardShortcut("newWindow", settings, isApplePlatform());
  const duplicateWindowShortcut = resolveKeyboardShortcut("duplicateWindow", settings, isApplePlatform());
  return (
    <Tooltip delay={250}>
      <Dropdown>
        <Button aria-label={shell.newWindowOptions} isIconOnly size="sm" variant="ghost">
          <FontAwesomeIcon aria-hidden icon={faWindowRestore} />
        </Button>
        <Dropdown.Popover className="min-w-52">
          <Dropdown.Menu
            aria-label={shell.newWindow}
            onAction={(key) => void onOpenWindow(String(key) === "same-server")}
          >
            {connected ? (
              <Dropdown.Item
                id="same-server"
                textValue={shell.sameServer}
                aria-label={shell.sameServer}
              >
                <FontAwesomeIcon aria-hidden icon={faWindowRestore} className="size-3.5 shrink-0 text-muted" />
                <Label>{shell.sameServer}</Label>
                <CommandPaletteShortcutKbd slot="keyboard" shortcut={duplicateWindowShortcut} />
              </Dropdown.Item>
            ) : null}
            <Dropdown.Item
              id="different-server"
              textValue={shell.differentServer}
              aria-label={shell.differentServer}
            >
              <FontAwesomeIcon aria-hidden icon={faPlus} className="size-3.5 shrink-0 text-muted" />
              <Label>{shell.differentServer}</Label>
              <CommandPaletteShortcutKbd slot="keyboard" shortcut={newWindowShortcut} />
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <Tooltip.Content placement="bottom">
        <span className="flex items-center gap-2">
          {shell.newWindow}
          <CommandPaletteShortcutKbd className="text-xs" shortcut={newWindowShortcut} />
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}

function EventStatus({ status }: { status: EventStreamStatus }) {
  const { shell } = useMessages();
  const metadata = {
    connected: { label: shell.live, color: "success" as const },
    connecting: { label: shell.waitingEvents, color: "accent" as const },
    retrying: { label: shell.reconnecting, color: "warning" as const },
    stopped: { label: shell.eventsOffline, color: "danger" as const },
  }[status];
  return (
    <Chip size="sm" color={metadata.color} variant="soft" className="hidden sm:inline-flex">
      <span className={`status-dot status-dot--${status}`} /> {metadata.label}
    </Chip>
  );
}

function ReconnectingStatus() {
  const { shell } = useMessages();
  return (
    <Chip size="sm" color="warning" variant="soft" className="hidden md:inline-flex">
      {shell.backendReconnecting}
    </Chip>
  );
}

function CompatibilityMismatchModal({
  isOpen,
  snapshot,
  onOpenChange,
}: {
  isOpen: boolean;
  snapshot: SliverSnapshot;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const t = useShellText();
  const capabilities = snapshot.connection.capabilities;
  if (capabilities?.compatibility !== "degraded") return null;

  const serverVersion = capabilities.serverVersion ?? snapshot.connection.version ?? t("notReported");
  const reason = capabilities.reason ?? formatMessage(t("compatibilityReason"), {
    series: SLIVER_PROTOCOL_COMPATIBILITY.series,
  });

  return (
    <Modal.Backdrop isOpen={isOpen} variant="blur" onOpenChange={onOpenChange}>
      <Modal.Container placement="center" size="sm">
        <Modal.Dialog
          aria-describedby="server-version-mismatch-description"
          className="sm:max-w-[440px]"
        >
          <Modal.CloseTrigger />
          <Modal.Header className="flex-row items-start pr-8">
            <Modal.Icon className="bg-warning-soft text-warning-soft-foreground">
              <FontAwesomeIcon aria-hidden icon={faTriangleExclamation} className="size-4" />
            </Modal.Icon>
            <div className="min-w-0 flex-1">
              <Modal.Heading>{t("mismatchHeading")}</Modal.Heading>
              <p
                className="mt-1 text-sm font-normal leading-relaxed text-muted"
                id="server-version-mismatch-description"
              >
                {t("mismatchDescription")}
              </p>
            </div>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-3">
            <dl className="grid gap-2 rounded-xl border border-separator bg-default p-3 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted">{t("connectedServer")}</dt>
                <dd className="text-right font-medium text-foreground">{serverVersion}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted">{t("compatibleSeries")}</dt>
                <dd className="font-mono text-xs text-foreground">{SLIVER_PROTOCOL_COMPATIBILITY.series}</dd>
              </div>
            </dl>
            <p className="rounded-xl bg-warning-soft px-3 py-2.5 text-sm leading-relaxed text-warning-soft-foreground">
              {reason}.
            </p>
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close">{t("continue")}</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function compatibilityNoticeKey(snapshot: SliverSnapshot): string | undefined {
  const capabilities = snapshot.connection.capabilities;
  if (capabilities?.compatibility !== "degraded") return undefined;
  const connectionIdentity = snapshot.connection.epoch === undefined
    ? `${snapshot.connection.server ?? "unknown"}:${capabilities.serverVersion ?? snapshot.connection.version ?? "unknown"}`
    : String(snapshot.connection.epoch);
  return `${connectionIdentity}:${SLIVER_PROTOCOL_COMPATIBILITY.series}`;
}
