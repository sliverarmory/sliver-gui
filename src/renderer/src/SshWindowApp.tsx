import {
  createRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  AlertDialog,
  Button,
  Chip,
  Modal,
  Spinner,
  Tabs,
  toast,
  Tooltip,
} from "@heroui/react";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { faAmazon, faMicrosoft } from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCopy,
  faKey,
  faPlus,
  faTerminal,
  faTriangleExclamation,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";

import type { TerminalRuntimeAsset } from "../../shared/stream-contracts";
import type { OperationResult } from "../../shared/contracts";
import { DEFAULT_APPLICATION_SETTINGS_STATE } from "../../shared/application-settings-contracts";
import {
  SSH_MAX_TABS_PER_WINDOW,
  type ManagedSshTarget,
  type SshHostKeyReview,
  type SshOpenTabResult,
  type SshTabLaunchContext,
  type SshWindowAPI,
  type SshWindowLaunchContext,
} from "../../shared/ssh-contracts";
import {
  GhosttyTerminal,
  type GhosttyTerminalHandle,
} from "./components/GhosttyTerminal";
import { applicationTerminalAppearance } from "./components/application-terminal-appearance";
import { useApplicationSettings } from "./components/ApplicationSettingsProvider";
import { ConsoleTerminalTransport } from "./components/console-terminal-transport";
import {
  loadConsoleTerminalSettings,
  saveConsoleTerminalSettings,
} from "./components/console-terminal-settings";
import { TerminalSettingsModal } from "./components/TerminalSettingsModal";
import { TerminalWindowFrame, TerminalWindowToolbar } from "./components/TerminalWindowChrome";
import { RenamableTab } from "./components/RenamableTab";
import { RenameTabDialog } from "./components/RenameTabDialog";
import { terminalKeyboardShortcutForEvent, terminalTabShortcutLabels } from "./terminal-shortcuts";
import { useApplicationLanguage, useLocalizedCopy } from "./i18n/ApplicationLocaleProvider";
import { formatMessage } from "./i18n/messages";
import { sshWindowCopy } from "./i18n/ssh-window-copy";

const EMPTY_SSH_TAB_KEY = "sliver-ssh-empty";
type SshCopy = (typeof sshWindowCopy)["en"];

type SshWindowPhase = "claiming" | "starting" | "ready";

interface SshTab {
  readonly context: SshTabLaunchContext;
  readonly transport: ConsoleTerminalTransport | undefined;
  readonly terminalRef: RefObject<GhosttyTerminalHandle | null>;
  readonly attachmentError: string | undefined;
  readonly exitMessage: string | undefined;
  readonly terminalError: string | undefined;
  readonly actionError: string | undefined;
}

interface AttachedSshTab extends SshTab {
  readonly transport: ConsoleTerminalTransport;
}

let pendingSshLaunchContext: Promise<OperationResult<SshWindowLaunchContext>> | undefined;
let cachedSshTerminalRuntime: TerminalRuntimeAsset | undefined;
let pendingSshTerminalRuntime: Promise<TerminalRuntimeAsset> | undefined;

export function SshWindowApp(): React.JSX.Element {
  const copy = useLocalizedCopy(sshWindowCopy);
  const copyRef = useRef(copy);
  copyRef.current = copy;
  const api = sshWindowApi();
  const applicationSettings = useApplicationSettings();
  const shortcutSettings = applicationSettings?.settings ?? DEFAULT_APPLICATION_SETTINGS_STATE;
  const [phase, setPhase] = useState<SshWindowPhase>("claiming");
  const [context, setContext] = useState<SshWindowLaunchContext>();
  const [runtime, setRuntime] = useState<TerminalRuntimeAsset>();
  const [tabs, setTabs] = useState<readonly SshTab[]>([]);
  const [activeTabId, setActiveTabIdState] = useState<string>();
  const [fatalError, setFatalError] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [closingTabId, setClosingTabId] = useState<string>();
  const [retryingTabId, setRetryingTabId] = useState<string>();
  const [renameTabId, setRenameTabId] = useState<string>();
  const [renameName, setRenameName] = useState("");
  const [renameError, setRenameError] = useState<string>();
  const [isRenamingTab, setIsRenamingTab] = useState(false);
  const [openingDeploymentId, setOpeningDeploymentId] = useState<string>();
  const [targets, setTargets] = useState<readonly ManagedSshTarget[]>([]);
  const [isTargetPickerOpen, setIsTargetPickerOpen] = useState(false);
  const [isLoadingTargets, setIsLoadingTargets] = useState(false);
  const [targetPickerError, setTargetPickerError] = useState<string>();
  const [hostKeyReview, setHostKeyReview] = useState<SshHostKeyReview>();
  const [hostKeyReviewError, setHostKeyReviewError] = useState<string>();
  const [isApprovingHostKey, setIsApprovingHostKey] = useState(false);
  const [localSettings, setLocalSettings] = useState(loadConsoleTerminalSettings);
  const settings = applicationSettings?.settings.terminal ?? localSettings;
  const [settingsDraft, setSettingsDraft] = useState(settings);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const tabsRef = useRef<readonly SshTab[]>([]);
  const activeTabIdRef = useRef<string | undefined>(undefined);
  const settingsRef = useRef(settings);
  const mountedRef = useRef(false);
  const tabHostReadyRef = useRef(false);
  const openingTabIdsRef = useRef(new Set<string>());
  const pendingOpenedContextsRef = useRef<SshTabLaunchContext[]>([]);
  const pendingActiveTabIdRef = useRef<string | undefined>(undefined);
  const pendingPickerRequestRef = useRef(false);
  const closingTabRef = useRef(false);
  const retryingTabRef = useRef<string | undefined>(undefined);
  const openingTargetRef = useRef(false);
  const approvingHostKeyRef = useRef(false);
  const renamingTabRef = useRef(false);

  const setActiveTabId = useCallback((tabId: string | undefined): void => {
    activeTabIdRef.current = tabId;
    setActiveTabIdState(tabId);
  }, []);

  const replaceTabs = useCallback(
    (update: (current: readonly SshTab[]) => readonly SshTab[]): void => {
      setTabs((current) => {
        const next = update(current);
        tabsRef.current = next;
        return next;
      });
    },
    [],
  );

  const updateTab = useCallback((tabId: string, update: Partial<SshTab>): void => {
    replaceTabs((current) => current.map((tab) => tab.context.tabId === tabId
      ? { ...tab, ...update }
      : tab));
  }, [replaceTabs]);

  const focusActiveTerminal = useCallback((): void => {
    const active = tabsRef.current.find(({ context: tabContext }) =>
      tabContext.tabId === activeTabIdRef.current);
    queueMicrotask(() => active?.terminalRef.current?.focus());
  }, []);

  const selectTab = useCallback((tabId: string, persist = true): void => {
    const tab = tabsRef.current.find(({ context: tabContext }) => tabContext.tabId === tabId);
    if (!tab) {
      pendingActiveTabIdRef.current = tabId;
      return;
    }
    pendingActiveTabIdRef.current = undefined;
    setActiveTabId(tabId);
    queueMicrotask(() => tab.terminalRef.current?.focus());
    if (!persist || !api) return;
    void api.selectSshTab({ tabId }).then((result) => {
      if (!result.ok && mountedRef.current) {
        setActionError(result.error ?? copyRef.current.saveActiveTabFailed);
      }
    }).catch((caught: unknown) => {
      if (mountedRef.current) setActionError(errorMessage(caught));
    });
  }, [api, setActiveTabId]);

  const adoptTabContext = useCallback(async (
    tabContext: SshTabLaunchContext,
    makeActive = true,
  ): Promise<boolean> => {
    const existing = tabsRef.current.find(({ context: current }) => current.tabId === tabContext.tabId);
    if (existing?.context.attachmentToken === tabContext.attachmentToken) {
      if (makeActive) selectTab(tabContext.tabId, false);
      return true;
    }
    if (!api || openingTabIdsRef.current.has(tabContext.tabId)) {
      if (makeActive) pendingActiveTabIdRef.current = tabContext.tabId;
      return false;
    }

    openingTabIdsRef.current.add(tabContext.tabId);
    try {
      const tab = await openSshTabWithRecovery(api, tabContext, copyRef.current);
      if (!mountedRef.current) {
        tab.transport.close();
        return false;
      }
      const currentExisting = tabsRef.current.find(({ context: current }) =>
        current.tabId === tabContext.tabId);
      if (existing && !currentExisting) {
        tab.transport.close();
        return false;
      }
      if (currentExisting) {
        replaceTabs((current) => current.map((candidate) =>
          candidate.context.tabId === tabContext.tabId ? tab : candidate));
        currentExisting.transport?.close();
      } else {
        replaceTabs((current) => current.some(({ context: candidate }) =>
          candidate.tabId === tabContext.tabId) ? current : [...current, tab]);
      }
      setActionError(undefined);
      if (makeActive || pendingActiveTabIdRef.current === tabContext.tabId) {
        pendingActiveTabIdRef.current = undefined;
        setActiveTabId(tabContext.tabId);
        queueMicrotask(() => tab.terminalRef.current?.focus());
      }
      return true;
    } catch (caught: unknown) {
      if (mountedRef.current) {
        const message = errorMessage(caught);
        const currentExisting = tabsRef.current.some(({ context: current }) =>
          current.tabId === tabContext.tabId);
        if (existing && currentExisting) {
          updateTab(tabContext.tabId, { context: tabContext, attachmentError: message });
        } else if (!existing) {
          replaceTabs((current) => current.some(({ context: candidate }) =>
            candidate.tabId === tabContext.tabId)
            ? current
            : [...current, failedSshTab(tabContext, message)]);
        }
        if (makeActive && (!existing || currentExisting)) setActiveTabId(tabContext.tabId);
      }
      return false;
    } finally {
      openingTabIdsRef.current.delete(tabContext.tabId);
    }
  }, [api, replaceTabs, selectTab, setActiveTabId, updateTab]);

  const acceptOpenResult = useCallback(async (result: SshOpenTabResult): Promise<void> => {
    if (result.status === "host-key-review") {
      setHostKeyReviewError(undefined);
      setHostKeyReview(result.review);
      setIsTargetPickerOpen(false);
      return;
    }
    if (result.context) {
      if (result.context.tabId !== result.tabId) {
        setActionError(copyRef.current.tabIdentityChangedOpening);
        return;
      }
      await adoptTabContext(result.context);
      return;
    }
    if (tabsRef.current.some(({ context: tabContext }) => tabContext.tabId === result.tabId)) {
      setActionError(undefined);
      selectTab(result.tabId, false);
      return;
    }
    if (!api) {
      setActionError(copyRef.current.bridgeUnavailable);
      return;
    }
    try {
      const reattached = await api.reattachSshTab({ tabId: result.tabId });
      if (!reattached.ok || !reattached.value) {
        throw new Error(reattached.error ?? copyRef.current.sessionReattachFailed);
      }
      if (reattached.value.tabId !== result.tabId) {
        throw new Error(copyRef.current.tabIdentityChangedReattaching);
      }
      await adoptTabContext(reattached.value);
    } catch (caught: unknown) {
      if (mountedRef.current) {
        setActionError(formatMessage(copyRef.current.recoverTabFailed, { error: errorMessage(caught) }));
      }
    }
  }, [adoptTabContext, api, selectTab]);

  const showTargetPicker = useCallback(async (): Promise<void> => {
    if (!api) {
      setActionError(copyRef.current.bridgeUnavailable);
      return;
    }
    if (!tabHostReadyRef.current) {
      pendingPickerRequestRef.current = true;
      return;
    }
    if (tabsRef.current.length >= SSH_MAX_TABS_PER_WINDOW) {
      setActionError(formatMessage(copyRef.current.windowTabLimit, { count: String(SSH_MAX_TABS_PER_WINDOW) }));
      return;
    }

    setIsTargetPickerOpen(true);
    setIsLoadingTargets(true);
    setTargetPickerError(undefined);
    setActionError(undefined);
    try {
      const result = await api.listSshTargets();
      if (!result.ok || !result.value) {
        throw new Error(result.error ?? copyRef.current.serversUnavailable);
      }
      if (!mountedRef.current) return;
      setTargets([...result.value].sort(compareSshTargets));
    } catch (caught: unknown) {
      if (mountedRef.current) setTargetPickerError(errorMessage(caught));
    } finally {
      if (mountedRef.current) setIsLoadingTargets(false);
    }
  }, [api]);

  const requestTarget = useCallback(async (deploymentId: string): Promise<void> => {
    if (!api || openingTargetRef.current) return;
    openingTargetRef.current = true;
    setOpeningDeploymentId(deploymentId);
    setTargetPickerError(undefined);
    setActionError(undefined);
    try {
      const result = await api.createSshTab({ deploymentId });
      if (!result.ok || !result.value) {
        throw new Error(result.error ?? copyRef.current.sessionOpenFailed);
      }
      if (!mountedRef.current) return;
      await acceptOpenResult(result.value);
      if (result.value.status === "opened") setIsTargetPickerOpen(false);
    } catch (caught: unknown) {
      if (mountedRef.current) setTargetPickerError(errorMessage(caught));
    } finally {
      openingTargetRef.current = false;
      if (mountedRef.current) setOpeningDeploymentId(undefined);
    }
  }, [acceptOpenResult, api]);

  const approveHostKey = useCallback(async (): Promise<void> => {
    if (!api || !hostKeyReview || approvingHostKeyRef.current) return;
    approvingHostKeyRef.current = true;
    setIsApprovingHostKey(true);
    setHostKeyReviewError(undefined);
    try {
      const result = await api.approveSshHostKey({ token: hostKeyReview.token });
      if (!result.ok || !result.value) {
        throw new Error(result.error ?? copyRef.current.trustHostKeyFailed);
      }
      if (!mountedRef.current) return;
      await acceptOpenResult(result.value);
      if (result.value.status === "opened") setHostKeyReview(undefined);
    } catch (caught: unknown) {
      if (mountedRef.current) setHostKeyReviewError(errorMessage(caught));
    } finally {
      approvingHostKeyRef.current = false;
      if (mountedRef.current) setIsApprovingHostKey(false);
    }
  }, [acceptOpenResult, api, hostKeyReview]);

  const recheckHostKey = useCallback(async (): Promise<void> => {
    if (!api || !hostKeyReview || approvingHostKeyRef.current) return;
    approvingHostKeyRef.current = true;
    setIsApprovingHostKey(true);
    setHostKeyReviewError(undefined);
    try {
      const result = await api.createSshTab({ deploymentId: hostKeyReview.deploymentId });
      if (!result.ok || !result.value) {
        throw new Error(result.error ?? copyRef.current.recheckHostFailed);
      }
      if (!mountedRef.current) return;
      await acceptOpenResult(result.value);
      if (result.value.status === "opened") setHostKeyReview(undefined);
    } catch (caught: unknown) {
      if (mountedRef.current) setHostKeyReviewError(errorMessage(caught));
    } finally {
      approvingHostKeyRef.current = false;
      if (mountedRef.current) setIsApprovingHostKey(false);
    }
  }, [acceptOpenResult, api, hostKeyReview]);

  const retryTabAttachment = useCallback(async (tabId: string): Promise<void> => {
    if (!api || retryingTabRef.current || openingTabIdsRef.current.has(tabId)) return;
    const tab = tabsRef.current.find(({ context: candidate }) => candidate.tabId === tabId);
    if (!tab?.attachmentError) return;

    retryingTabRef.current = tabId;
    setRetryingTabId(tabId);
    setActionError(undefined);
    try {
      const result = await api.reattachSshTab({ tabId });
      if (!result.ok || !result.value) {
        throw new Error(result.error ?? copyRef.current.sessionReattachFailed);
      }
      if (result.value.tabId !== tabId) {
        throw new Error(copyRef.current.tabIdentityChangedReattaching);
      }
      await adoptTabContext(result.value);
    } catch (caught: unknown) {
      if (mountedRef.current) updateTab(tabId, { attachmentError: errorMessage(caught) });
    } finally {
      retryingTabRef.current = undefined;
      if (mountedRef.current) setRetryingTabId(undefined);
    }
  }, [adoptTabContext, api, updateTab]);

  const closeActiveTab = useCallback(async (): Promise<void> => {
    if (!api || closingTabRef.current) return;
    const tabId = activeTabIdRef.current;
    const current = tabsRef.current;
    const index = current.findIndex(({ context: tabContext }) => tabContext.tabId === tabId);
    const tab = index < 0 ? undefined : current[index];
    if (!tab) return;

    closingTabRef.current = true;
    setClosingTabId(tab.context.tabId);
    setActionError(undefined);
    updateTab(tab.context.tabId, { actionError: undefined });
    try {
      const result = await api.closeSshTab({ tabId: tab.context.tabId });
      if (!result.ok) throw new Error(result.error ?? copyRef.current.closeTabFailed);
      tab.transport?.close();
      const remaining = tabsRef.current.filter(({ context: tabContext }) =>
        tabContext.tabId !== tab.context.tabId);
      tabsRef.current = remaining;
      setTabs(remaining);
      const next = remaining[Math.min(index, remaining.length - 1)];
      setActiveTabId(next?.context.tabId);
      if (next) {
        void api.selectSshTab({ tabId: next.context.tabId }).catch(() => undefined);
        queueMicrotask(() => next.terminalRef.current?.focus());
      }
    } catch (caught: unknown) {
      updateTab(tab.context.tabId, { actionError: errorMessage(caught) });
    } finally {
      closingTabRef.current = false;
      if (mountedRef.current) setClosingTabId(undefined);
    }
  }, [api, setActiveTabId, updateTab]);

  const openSettings = useCallback((): void => {
    setSettingsDraft(settingsRef.current);
    setIsSettingsOpen(true);
  }, []);

  const openRenameTab = useCallback((tabId: string): void => {
    const tab = tabsRef.current.find(({ context: tabContext }) => tabContext.tabId === tabId);
    if (!tab) return;
    setRenameTabId(tabId);
    setRenameName(tab.context.label);
    setRenameError(undefined);
  }, []);

  const copySshCommand = useCallback(async (tabId: string): Promise<void> => {
    if (!api || !tabsRef.current.some(({ context }) => context.tabId === tabId)) return;
    try {
      const result = await api.copySshCommand({ tabId });
      if (!mountedRef.current) return;
      if (result.ok) toast.success(copyRef.current.copyCommandSuccess);
      else toast.danger(copyRef.current.copyCommandFailed, { description: result.error });
    } catch (caught) {
      if (mountedRef.current) toast.danger(copyRef.current.copyCommandFailed, {
        description: errorMessage(caught),
      });
    }
  }, [api]);

  const renameTab = useCallback(async (label: string): Promise<void> => {
    if (!api || !renameTabId || renamingTabRef.current) return;
    const tabId = renameTabId;
    if (!tabsRef.current.some(({ context }) => context.tabId === tabId)) return;
    renamingTabRef.current = true;
    setIsRenamingTab(true);
    setRenameError(undefined);
    try {
      const result = await api.renameSshTab({ tabId, label });
      if (!result.ok || !result.value) {
        throw new Error(result.error ?? copyRef.current.renameTabFailed);
      }
      if (result.value.tabId !== tabId) {
        throw new Error(copyRef.current.tabIdentityChangedRenaming);
      }
      if (!mountedRef.current) return;
      replaceTabs((current) => current.map((tab) => tab.context.tabId === tabId
        ? { ...tab, context: { ...tab.context, label: result.value!.label } }
        : tab));
      setRenameTabId(undefined);
      setRenameName("");
      focusActiveTerminal();
    } catch (caught: unknown) {
      if (mountedRef.current) setRenameError(errorMessage(caught));
    } finally {
      renamingTabRef.current = false;
      if (mountedRef.current) setIsRenamingTab(false);
    }
  }, [api, focusActiveTerminal, renameTabId, replaceTabs]);

  const selectTabByShortcut = useCallback((index: number): void => {
    const tab = tabsRef.current[index];
    if (tab) selectTab(tab.context.tabId);
  }, [selectTab]);

  useEffect(() => {
    if (!api) return;
    const unsubscribers = [
      api.onSshNewTabRequested(() => {
        if (tabHostReadyRef.current) void showTargetPicker();
        else pendingPickerRequestRef.current = true;
      }),
      api.onSshCloseTabRequested(() => void closeActiveTab()),
      api.onSshSelectTabRequested(selectTabByShortcut),
      api.onSshSettingsRequested(openSettings),
      api.onSshTabOpened((tabContext) => {
        if (tabHostReadyRef.current) void adoptTabContext(tabContext);
        else pendingOpenedContextsRef.current.push(tabContext);
      }),
    ];
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, [adoptTabContext, api, closeActiveTab, openSettings, selectTabByShortcut, showTargetPicker]);

  useEffect(() => {
    mountedRef.current = true;
    tabHostReadyRef.current = false;
    if (!api) {
      setFatalError(copyRef.current.bridgeRestart);
      return () => {
        mountedRef.current = false;
      };
    }

    let mounted = true;
    let initialTabPromises: readonly Promise<AttachedSshTab>[] = [];
    let adoptedInitialTabs = false;
    const detachedTransports = new Set<ConsoleTerminalTransport>();
    const detachTab = (tab: SshTab): void => {
      if (!tab.transport) return;
      if (detachedTransports.has(tab.transport)) return;
      detachedTransports.add(tab.transport);
      tab.transport.close();
    };
    const detachStartedTabs = async (): Promise<void> => {
      const settled = await Promise.allSettled(initialTabPromises);
      for (const result of settled) {
        if (result.status === "fulfilled") detachTab(result.value);
      }
    };
    void claimSshLaunchContext(api)
      .then(async (result) => {
        if (!mounted) return;
        if (!result.ok || !result.value || result.value.kind !== "ssh") {
          throw new Error(result.error ?? copyRef.current.unauthorized);
        }
        const launchContext = result.value;
        setPhase("starting");
        initialTabPromises = launchContext.tabs.map((tabContext) => openSshTabWithRecovery(api, tabContext, copyRef.current));
        const [terminalRuntime, settledInitialTabs] = await Promise.all([
          loadSshTerminalRuntime(api, copyRef.current.runtimeUnavailable),
          Promise.allSettled(initialTabPromises),
        ]);
        const initialTabs = settledInitialTabs.map((result, index) => result.status === "fulfilled"
          ? result.value
          : failedSshTab(launchContext.tabs[index]!, errorMessage(result.reason)));
        if (!mounted) {
          for (const tab of initialTabs) detachTab(tab);
          return;
        }
        tabsRef.current = initialTabs;
        adoptedInitialTabs = true;
        setContext(launchContext);
        setRuntime(terminalRuntime);
        setTabs(initialTabs);
        const selected = initialTabs.some(({ context: tabContext }) =>
          tabContext.tabId === launchContext.activeTabId)
          ? launchContext.activeTabId
          : initialTabs[0]?.context.tabId;
        setActiveTabId(selected);
        tabHostReadyRef.current = true;
        setPhase("ready");
        setFatalError(undefined);

        const pendingContexts = pendingOpenedContextsRef.current.splice(0);
        for (const tabContext of pendingContexts) void adoptTabContext(tabContext);
        if (pendingPickerRequestRef.current) {
          pendingPickerRequestRef.current = false;
          void showTargetPicker();
        }
      })
      .catch(async (caught: unknown) => {
        if (!adoptedInitialTabs) await detachStartedTabs();
        if (mounted) {
          tabHostReadyRef.current = false;
          setFatalError(errorMessage(caught));
        }
      });

    return () => {
      mounted = false;
      mountedRef.current = false;
      tabHostReadyRef.current = false;
      if (adoptedInitialTabs) {
        for (const tab of tabsRef.current) detachTab(tab);
      } else {
        void detachStartedTabs();
      }
    };
  }, [adoptTabContext, api, setActiveTabId, showTargetPicker]);

  useEffect(() => {
    if (!context) return;
    const handleTabShortcut = (event: KeyboardEvent): void => {
      const shortcut = terminalKeyboardShortcutForEvent(shortcutSettings, event, context.shortcutModifier === "Command");
      if (!shortcut) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (shortcut.type === "new-tab") void showTargetPicker();
      else selectTabByShortcut(shortcut.index);
    };
    window.addEventListener("keydown", handleTabShortcut, true);
    return () => window.removeEventListener("keydown", handleTabShortcut, true);
  }, [context, selectTabByShortcut, shortcutSettings, showTargetPicker]);

  useEffect(() => {
    settingsRef.current = settings;
    if (!isSettingsOpen) setSettingsDraft(settings);
  }, [isSettingsOpen, settings]);

  useEffect(() => {
    if (!renameTabId || tabs.some(({ context: tabContext }) => tabContext.tabId === renameTabId)) return;
    setRenameTabId(undefined);
    setRenameName("");
    setRenameError(undefined);
  }, [renameTabId, tabs]);

  const activeTab = tabs.find(({ context: tabContext }) => tabContext.tabId === activeTabId);
  useEffect(() => {
    document.title = activeTab
      ? `SSH — ${activeTab.context.label} — ${sshEndpoint(activeTab.context.target, copy)}`
      : copy.managedSsh;
  }, [activeTab, copy.managedSsh]);

  const nativeTerminalTransparency = applicationSettings?.nativeTerminalTransparency ?? false;
  const transparentWindow = nativeTerminalTransparency && settings.transparentWindows &&
    !applicationSettings?.settings.disableWindowTransparency;
  const appearance = useMemo(() => applicationTerminalAppearance(
    settings,
    applicationSettings?.resolvedTheme ?? "dark",
    applicationSettings?.settings.reduceMotion ?? false,
    applicationSettings?.ghosttyConfig,
    transparentWindow,
  ), [applicationSettings?.ghosttyConfig, applicationSettings?.resolvedTheme, applicationSettings?.settings.reduceMotion, settings, transparentWindow]);

  if (fatalError) {
    return (
      <SshWindowState
        title={copy.managedSshUnavailable}
        description={fatalError}
        icon={faTriangleExclamation}
      />
    );
  }
  if (!context || !runtime) {
    return (
      <main className="grid min-h-screen place-items-center bg-background" aria-busy="true">
        <div className="flex items-center gap-3 text-sm text-muted" role="status">
          <Spinner size="sm" />
          <span>{phase === "claiming" ? copy.claiming : copy.starting}</span>
        </div>
      </main>
    );
  }

  const atTabLimit = tabs.length >= SSH_MAX_TABS_PER_WINDOW;

  return (
    <TerminalWindowFrame
      appearance={appearance}
      label={copy.clientWindow}
      nativeChromeSupported={nativeTerminalTransparency}
      transparent={transparentWindow}
    >
      <Tabs
        className="contents"
        selectedKey={activeTabId ?? EMPTY_SSH_TAB_KEY}
        variant="secondary"
        onSelectionChange={(key) => selectTab(String(key))}
      >
        <TerminalWindowToolbar
          description={copy.sessions}
          onOpenSettings={openSettings}
          actions={(
            <>
              <Tooltip delay={250}>
                <Button
                  aria-label={copy.newTab}
                  isDisabled={atTabLimit}
                  isIconOnly
                  isPending={isLoadingTargets}
                  size="sm"
                  variant="ghost"
                  onPress={() => void showTargetPicker()}
                >
                  <FontAwesomeIcon aria-hidden icon={faPlus} />
                </Button>
                <Tooltip.Content placement="bottom">
                  {atTabLimit ? formatMessage(copy.maxSessions, { count: String(SSH_MAX_TABS_PER_WINDOW) }) : copy.newTab}
                </Tooltip.Content>
              </Tooltip>
              <Tooltip delay={250}>
                <Button
                  aria-label={copy.closeActiveTab}
                  isDisabled={!activeTab || retryingTabId === activeTabId}
                  isIconOnly
                  isPending={closingTabId === activeTabId}
                  size="sm"
                  variant="ghost"
                  onPress={() => void closeActiveTab()}
                >
                  <FontAwesomeIcon aria-hidden icon={faXmark} />
                </Button>
                <Tooltip.Content placement="bottom">{copy.closeActiveTab}</Tooltip.Content>
              </Tooltip>
            </>
          )}
        >
          <Tabs.ListContainer className="terminal-window__tabs">
            <Tabs.List aria-label={copy.tabs} className="terminal-window__tab-list">
              {tabs.map((tab, index) => {
                const state = sshTabState(tab);
                const shortcutLabels = terminalTabShortcutLabels(index, shortcutSettings, context.shortcutModifier === "Command");
                return (
                  <RenamableTab
                    ariaLabel={formatMessage(copy.tabAccessible, { tab: tab.context.label, endpoint: sshEndpoint(tab.context.target, copy), state: tabStateLabel(state, copy), shortcut: shortcutLabels.accessible })}
                    className="terminal-window__tab max-w-64 min-w-32"
                    contextMenuActions={[{
                      id: "ssh-tab.copy-command",
                      label: copy.copyCommand,
                      icon: faCopy,
                      onAction: () => copySshCommand(tab.context.tabId),
                    }]}
                    id={tab.context.tabId}
                    key={tab.context.tabId}
                    onRename={openRenameTab}
                  >
                    <span aria-hidden className={`size-2 shrink-0 rounded-full ${tabStateColor(state)}`} />
                    <span className="truncate">{tab.context.label}</span>
                    <kbd
                      aria-hidden
                      className="terminal-window__shortcut"
                    >
                      {shortcutLabels.display}
                    </kbd>
                    <span className="sr-only"> {tabStateLabel(state, copy)}</span>
                    <Tabs.Indicator className="terminal-window__tab-indicator" />
                  </RenamableTab>
                );
              })}
            </Tabs.List>
          </Tabs.ListContainer>
        </TerminalWindowToolbar>

        <section
          aria-label={copy.terminal}
          className="terminal-window__content"
        >
          {tabs.map((tab) => {
            const isActive = tab.context.tabId === activeTabId;
            const message = tab.terminalError ?? tab.exitMessage ?? tab.actionError;
            return (
              <Tabs.Panel className="contents" id={tab.context.tabId} key={tab.context.tabId} shouldForceMount>
                <div
                  aria-hidden={!isActive}
                  className={isActive
                    ? "relative h-full min-h-0 w-full"
                    : "pointer-events-none invisible absolute inset-0 h-full min-h-0 w-full"}
                  data-ssh-terminal-tab-id={tab.context.tabId}
                  inert={isActive ? undefined : true}
                >
                  {tab.transport ? (
                    <GhosttyTerminal
                      enableClipboard
                      ref={tab.terminalRef}
                      appearance={appearance}
                      ariaLabel={formatMessage(copy.sessionTerminal, { tab: tab.context.label, endpoint: sshEndpoint(tab.context.target, copy) })}
                      className="h-full min-h-0"
                      transport={tab.transport}
                      wasmBytes={runtime.bytes}
                      onClose={(reason) => {
                        const current = tabsRef.current.find(({ context: candidate }) =>
                          candidate.tabId === tab.context.tabId);
                        if (current?.transport !== tab.transport) return;
                        updateTab(tab.context.tabId, {
                          exitMessage: reason ?? copyRef.current.sessionExited,
                        });
                      }}
                      onError={(terminalError) => {
                        const current = tabsRef.current.find(({ context: candidate }) =>
                          candidate.tabId === tab.context.tabId);
                        if (current?.transport !== tab.transport) return;
                        tab.transport?.close();
                        updateTab(tab.context.tabId, { terminalError: terminalError.message });
                      }}
                    />
                  ) : null}
                  {tab.attachmentError ? (
                    <SshTabNotice
                      action={(
                        <Button
                          isDisabled={closingTabId === tab.context.tabId}
                          isPending={retryingTabId === tab.context.tabId}
                          size="sm"
                          variant="secondary"
                          onPress={() => void retryTabAttachment(tab.context.tabId)}
                        >
                          {copy.retry}
                        </Button>
                      )}
                      message={tab.attachmentError}
                      title={copy.restoreFailed}
                    />
                  ) : message ? (
                    <SshTabNotice
                      message={message}
                      title={tab.terminalError
                        ? copy.terminalUnavailable
                        : tab.exitMessage
                          ? copy.sessionExited
                          : copy.tabCloseNotice}
                    />
                  ) : null}
                </div>
              </Tabs.Panel>
            );
          })}

          {tabs.length === 0 ? (
            <div className="terminal-window__empty grid h-full place-items-center px-6 text-center">
              <div className="flex max-w-sm flex-col items-center gap-3">
                <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent-soft-foreground">
                  <FontAwesomeIcon aria-hidden icon={faTerminal} />
                </span>
                <p className="text-sm font-semibold text-foreground">{copy.noSessions}</p>
                <p className="text-xs leading-relaxed text-muted">
                  {copy.noSessionsHint}
                </p>
                <Button size="sm" onPress={() => void showTargetPicker()}>{copy.chooseServer}</Button>
              </div>
            </div>
          ) : null}

          {actionError ? (
            <div
              aria-atomic="true"
              className="absolute inset-x-5 bottom-5 z-20 flex items-start gap-3 rounded-xl border border-danger/50 bg-overlay px-4 py-3 text-overlay-foreground shadow-overlay"
              role="alert"
            >
              <span className="grid size-8 flex-none place-items-center rounded-lg bg-danger text-danger-foreground">
                <FontAwesomeIcon aria-hidden icon={faTriangleExclamation} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{copy.tabActionFailed}</p>
                <p className="mt-1 break-words text-xs leading-relaxed">{actionError}</p>
              </div>
              <Button
                aria-label={copy.dismissError}
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={() => setActionError(undefined)}
              >
                <FontAwesomeIcon aria-hidden icon={faXmark} />
              </Button>
            </div>
          ) : null}
        </section>
      </Tabs>

      <SshTargetPicker
        activeDeploymentIds={new Set(tabs.map(({ context: tabContext }) =>
          tabContext.target.deploymentId))}
        error={targetPickerError}
        isLoading={isLoadingTargets}
        isOpen={isTargetPickerOpen}
        openingDeploymentId={openingDeploymentId}
        targets={targets}
        onChoose={(deploymentId) => void requestTarget(deploymentId)}
        onOpenChange={(open) => {
          setIsTargetPickerOpen(open);
          if (!open) setTargetPickerError(undefined);
        }}
      />

      <SshHostKeyReviewDialog
        error={hostKeyReviewError}
        isApproving={isApprovingHostKey}
        review={hostKeyReview}
        onApprove={() => void approveHostKey()}
        onCancel={() => {
          if (isApprovingHostKey) return;
          setHostKeyReview(undefined);
          setHostKeyReviewError(undefined);
          focusActiveTerminal();
        }}
        onRecheck={() => void recheckHostKey()}
      />

      <TerminalSettingsModal
        draft={settingsDraft}
        isOpen={isSettingsOpen}
        onDraftChange={setSettingsDraft}
        onOpenChange={(isOpen) => {
          setIsSettingsOpen(isOpen);
          if (!isOpen) {
            setSettingsDraft(settingsRef.current);
            focusActiveTerminal();
          }
        }}
        onSave={() => {
          const next = Object.freeze({ ...settingsDraft });
          if (applicationSettings) {
            void applicationSettings.updateSettings((current) => ({ ...current, terminal: next }))
              .then((saved) => {
                if (!saved) return;
                settingsRef.current = next;
                setIsSettingsOpen(false);
                focusActiveTerminal();
              });
            return;
          }
          saveConsoleTerminalSettings(next);
          settingsRef.current = next;
          setLocalSettings(next);
          setIsSettingsOpen(false);
          focusActiveTerminal();
        }}
      />

      <RenameTabDialog
        description={copy.renameHint}
        error={renameError}
        isOpen={renameTabId !== undefined}
        isPending={isRenamingTab}
        name={renameName}
        originalName={tabs.find(({ context: tabContext }) => tabContext.tabId === renameTabId)?.context.label ?? ""}
        onNameChange={(name) => {
          setRenameName(name);
          if (renameError) setRenameError(undefined);
        }}
        onOpenChange={(isOpen) => {
          if (isOpen || isRenamingTab) return;
          setRenameTabId(undefined);
          setRenameName("");
          setRenameError(undefined);
          focusActiveTerminal();
        }}
        onRename={(name) => void renameTab(name)}
      />
    </TerminalWindowFrame>
  );
}

function SshTargetPicker({
  activeDeploymentIds,
  error,
  isLoading,
  isOpen,
  openingDeploymentId,
  targets,
  onChoose,
  onOpenChange,
}: {
  readonly activeDeploymentIds: ReadonlySet<string>;
  readonly error: string | undefined;
  readonly isLoading: boolean;
  readonly isOpen: boolean;
  readonly openingDeploymentId: string | undefined;
  readonly targets: readonly ManagedSshTarget[];
  readonly onChoose: (deploymentId: string) => void;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(sshWindowCopy);
  return (
    <Modal.Backdrop isOpen={isOpen} variant="blur" onOpenChange={onOpenChange}>
      <Modal.Container placement="center" size="md">
        <Modal.Dialog className="sm:max-w-[560px]">
          <Modal.CloseTrigger />
          <Modal.Header className="flex-row items-start pr-10">
            <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden icon={faTerminal} />
            </Modal.Icon>
            <div className="min-w-0">
              <Modal.Heading>{copy.newSession}</Modal.Heading>
              <p className="mt-1 text-sm leading-5 text-muted">
                {copy.chooseServerHint}
              </p>
            </div>
          </Modal.Header>
          <Modal.Body>
            {isLoading ? (
              <div className="grid min-h-40 place-items-center" role="status">
                <div className="flex items-center gap-3 text-sm text-muted">
                  <Spinner size="sm" />
                  <span>{copy.loadingServers}</span>
                </div>
              </div>
            ) : error ? (
              <div className="rounded-xl border border-danger/50 bg-danger-soft px-4 py-3" role="alert">
                <p className="text-sm font-semibold text-danger-soft-foreground">{copy.serversUnavailable}</p>
                <p className="mt-1 break-words text-xs leading-5 text-danger-soft-foreground">{error}</p>
              </div>
            ) : targets.length === 0 ? (
              <div className="grid min-h-40 place-items-center text-center">
                <div className="max-w-sm">
                  <p className="text-sm font-semibold">{copy.noSshServers}</p>
                  <p className="mt-1 text-xs leading-5 text-muted">
                    {copy.noSshServersHint}
                  </p>
                </div>
              </div>
            ) : (
              <div aria-label={copy.servers} className="flex max-h-96 flex-col gap-2 overflow-y-auto" role="list">
                {targets.map((target) => {
                  const hasOpenSession = activeDeploymentIds.has(target.deploymentId);
                  const detail = !target.connectable
                    ? target.unavailableReason ?? copy.unavailable
                    : hasOpenSession
                      ? copy.openAnother
                      : sshStatusLabel(target.status, copy);
                  return (
                    <div key={target.deploymentId} role="listitem">
                      <Button
                        aria-label={formatMessage(hasOpenSession ? copy.openAnotherTo : copy.connectTo, { name: target.name, endpoint: sshEndpoint(target, copy) })}
                        className="h-auto min-h-16 justify-start px-3 py-2 text-start"
                        fullWidth
                        isDisabled={!target.connectable}
                        isPending={openingDeploymentId === target.deploymentId}
                        variant="secondary"
                        onPress={() => onChoose(target.deploymentId)}
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-tertiary text-muted">
                          <FontAwesomeIcon aria-hidden icon={target.provider === "aws" ? faAmazon : faMicrosoft} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">{target.name}</span>
                          <span className="block truncate font-mono text-xs text-muted">{sshEndpoint(target, copy)}</span>
                        </span>
                        <Chip
                          color={hasOpenSession ? "accent" : sshTargetColor(target)}
                          size="sm"
                          variant="soft"
                        >
                          {detail}
                        </Chip>
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onPress={() => onOpenChange(false)}>{copy.cancel}</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function SshHostKeyReviewDialog({
  error,
  isApproving,
  review,
  onApprove,
  onCancel,
  onRecheck,
}: {
  readonly error: string | undefined;
  readonly isApproving: boolean;
  readonly review: SshHostKeyReview | undefined;
  readonly onApprove: () => void;
  readonly onCancel: () => void;
  readonly onRecheck: () => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(sshWindowCopy);
  const language = useApplicationLanguage();
  return (
    <AlertDialog.Backdrop
      isOpen={review !== undefined}
      variant="blur"
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialog.Container placement="center" size="sm">
        <AlertDialog.Dialog className="sm:max-w-[500px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="warning">
              <FontAwesomeIcon aria-hidden className="size-5" icon={faKey} />
            </AlertDialog.Icon>
            <AlertDialog.Heading>{copy.trustHostKey}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <div className="space-y-4 text-sm leading-6 text-muted">
              <p>
                {copy.verifyFingerprint} <strong className="text-foreground">{review?.name}</strong>. {copy.pinKeyHint}
              </p>
              <dl className="space-y-3 rounded-xl bg-surface-secondary p-4">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted">{copy.server}</dt>
                  <dd className="mt-1 font-mono text-xs text-foreground">{review ? `${review.host}:${review.port}` : ""}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted">{copy.fingerprint}</dt>
                  <dd className="mt-1">
                    <input
                      aria-label={copy.fingerprintCopy}
                      className="w-full select-all rounded-lg border border-border bg-surface px-2 py-1.5 font-mono text-xs text-foreground"
                      readOnly
                      value={review?.fingerprint ?? ""}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted">{copy.approvalExpires}</dt>
                  <dd className="mt-1 text-xs text-foreground">{formatReviewExpiry(review?.expiresAt, language)}</dd>
                </div>
              </dl>
              {error ? (
                <div className="rounded-xl border border-danger/50 bg-danger-soft px-3 py-2 text-danger-soft-foreground" role="alert">
                  {error}
                </div>
              ) : null}
            </div>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button isDisabled={isApproving} variant="secondary" onPress={onCancel}>{copy.cancel}</Button>
            <Button
              isPending={isApproving}
              variant="primary"
              onPress={error ? onRecheck : onApprove}
            >
              {error ? copy.recheckHost : copy.trustConnect}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

function SshTabNotice({
  action,
  title,
  message,
}: {
  readonly action?: React.JSX.Element;
  readonly title: string;
  readonly message: string;
}): React.JSX.Element {
  return (
    <div
      aria-atomic="true"
      className="absolute inset-x-5 bottom-5 isolate flex items-start gap-3 rounded-xl border border-warning/50 bg-overlay px-4 py-3 text-overlay-foreground shadow-overlay"
      role="alert"
    >
      <span className="grid size-8 flex-none place-items-center rounded-lg bg-warning text-warning-foreground shadow-sm">
        <FontAwesomeIcon aria-hidden icon={faTriangleExclamation} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-1 break-words text-xs leading-relaxed text-overlay-foreground">{message}</p>
      </div>
      {action}
    </div>
  );
}

function SshWindowState({
  title,
  description,
  icon,
}: {
  readonly title: string;
  readonly description: string;
  readonly icon: typeof faTerminal;
}): React.JSX.Element {
  return (
    <main className="grid min-h-screen place-items-center bg-background p-8">
      <section aria-label={title} className="w-full max-w-xl rounded-2xl bg-surface px-6 py-12">
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon"><FontAwesomeIcon aria-hidden icon={icon} /></EmptyState.Media>
            <EmptyState.Title>{title}</EmptyState.Title>
            <EmptyState.Description className="max-w-md text-pretty">{description}</EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      </section>
    </main>
  );
}

type SshTabState = "connected" | "exited" | "failed";

function sshTabState(tab: SshTab): SshTabState {
  if (tab.attachmentError || tab.terminalError || tab.actionError) return "failed";
  if (tab.exitMessage) return "exited";
  return "connected";
}

function tabStateLabel(state: SshTabState, copy: SshCopy): string {
  if (state === "connected") return copy.connected;
  if (state === "failed") return copy.failed;
  return copy.exited;
}

function tabStateColor(state: SshTabState): string {
  if (state === "connected") return "bg-success";
  if (state === "failed") return "bg-danger";
  return "bg-warning";
}

function sshWindowApi(): SshWindowAPI | undefined {
  return (window as unknown as { ssh?: SshWindowAPI }).ssh;
}

function claimSshLaunchContext(api: SshWindowAPI) {
  pendingSshLaunchContext ??= api.claimSshWindow();
  return pendingSshLaunchContext;
}

async function openSshTab(api: SshWindowAPI, context: SshTabLaunchContext): Promise<AttachedSshTab> {
  return {
    context,
    transport: await ConsoleTerminalTransport.open({
      api,
      attachmentToken: context.attachmentToken,
      streamKind: "ssh",
    }),
    terminalRef: createRef<GhosttyTerminalHandle>(),
    attachmentError: undefined,
    exitMessage: undefined,
    terminalError: undefined,
    actionError: undefined,
  };
}

async function openSshTabWithRecovery(
  api: SshWindowAPI,
  context: SshTabLaunchContext,
  copy: SshCopy,
): Promise<AttachedSshTab> {
  try {
    return await openSshTab(api, context);
  } catch (initialError) {
    const replacement = await api.reattachSshTab({ tabId: context.tabId });
    if (!replacement.ok || !replacement.value) {
      throw new Error(
        replacement.error ?? formatMessage(copy.streamAttachFailed, { error: errorMessage(initialError) }),
      );
    }
    if (replacement.value.tabId !== context.tabId) {
      throw new Error(copy.tabIdentityChangedReattaching);
    }
    return await openSshTab(api, replacement.value);
  }
}

function failedSshTab(context: SshTabLaunchContext, attachmentError: string): SshTab {
  return {
    context,
    transport: undefined,
    terminalRef: createRef<GhosttyTerminalHandle>(),
    attachmentError,
    exitMessage: undefined,
    terminalError: undefined,
    actionError: undefined,
  };
}

async function loadSshTerminalRuntime(api: SshWindowAPI, unavailableMessage: string): Promise<TerminalRuntimeAsset> {
  if (cachedSshTerminalRuntime) return cachedSshTerminalRuntime;
  if (pendingSshTerminalRuntime) return pendingSshTerminalRuntime;
  const request = api.getTerminalRuntime()
    .then((result) => {
      if (!result.ok || !result.value) {
        throw new Error(result.error ?? unavailableMessage);
      }
      const source = result.value.bytes;
      const bytes = new Uint8Array(new ArrayBuffer(source.byteLength));
      bytes.set(source);
      cachedSshTerminalRuntime = Object.freeze({
        version: result.value.version,
        sha256: result.value.sha256,
        bytes,
      });
      return cachedSshTerminalRuntime;
    })
    .catch((caught: unknown) => {
      cachedSshTerminalRuntime = undefined;
      throw caught;
    })
    .finally(() => {
      if (pendingSshTerminalRuntime === request) pendingSshTerminalRuntime = undefined;
    });
  pendingSshTerminalRuntime = request;
  return request;
}

function sshEndpoint(target: ManagedSshTarget, copy: SshCopy): string {
  if (target.host.length === 0) return copy.addressUnavailable;
  return `${target.username}@${target.host}:${target.port}`;
}

function formatReviewExpiry(expiresAt: string | undefined, language: string): string {
  if (!expiresAt) return "";
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime())) return expiresAt;
  return expiry.toLocaleString(language);
}

function compareSshTargets(left: ManagedSshTarget, right: ManagedSshTarget): number {
  if (left.connectable !== right.connectable) return left.connectable ? -1 : 1;
  return left.name.localeCompare(right.name) || left.host.localeCompare(right.host);
}

function sshTargetColor(target: ManagedSshTarget): "default" | "success" | "warning" | "danger" {
  if (target.connectable) return "success";
  if (target.status === "failed") return "danger";
  if (target.status === "provisioning" || target.status === "deleting") return "warning";
  return "default";
}

function sshStatusLabel(status: ManagedSshTarget["status"], copy: SshCopy): string {
  switch (status) {
    case "provisioning": return copy.statusProvisioning;
    case "running": return copy.statusRunning;
    case "stopped": return copy.statusStopped;
    case "failed": return copy.statusFailed;
    case "deleting": return copy.statusDeleting;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function resetSshWindowStateForTest(): void {
  pendingSshLaunchContext = undefined;
  cachedSshTerminalRuntime = undefined;
  pendingSshTerminalRuntime = undefined;
}
