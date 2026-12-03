import { createRef, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Button, Chip, FieldError, Input, Label, Modal, Tabs, TextField, Tooltip, toast } from "@heroui/react";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { NativeSelect } from "@heroui-pro/react/native-select";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowsRotate, faDesktop, faDownload, faExpand, faFileImport, faFolderOpen, faGear, faKey, faPlus, faPowerOff, faShieldHalved, faUpload, faXmark } from "@fortawesome/free-solid-svg-icons";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import type { RdpConnectInput, RdpCredentialPersistence, RdpImportResult, RdpProfile, RdpScaleMode, RdpWindowState } from "../../shared/rdp-contracts";
import type { OperationResult } from "../../shared/contracts";
import { parseRdpProxyPassword } from "../../shared/rdp-validation";
import { AuxiliaryWindowFrame } from "./components/AuxiliaryWindowFrame";
import { RenamableTab } from "./components/RenamableTab";
import { RenameTabDialog } from "./components/RenameTabDialog";
import { SwitchRow } from "./components/FormControls";
import { useApplicationSettings } from "./components/ApplicationSettingsProvider";
import { RdpConnectDialog } from "./components/rdp/RdpConnectDialog";
import { RdpProfileGrid } from "./components/rdp/RdpProfileGrid";
import { RdpProfileDropZone } from "./components/rdp/RdpProfileDropZone";
import { RdpProfilePasswordDialog } from "./components/rdp/RdpProfilePasswordDialog";
import { RdpFileTransferToasts } from "./components/rdp/RdpFileTransferToasts";
import { phaseLabel, RdpDesktop, type RdpDesktopHandle } from "./components/rdp/RdpDesktop";
import { useApplicationLanguage } from "./i18n/ApplicationLocaleProvider";
import { formatMessage } from "./i18n/messages";
import { rdpConnectCopy } from "./i18n/rdp-connect-copy";
import { rdpValidationCopy } from "./i18n/rdp-validation-copy";
import { rdpWindowText, type RdpWindowCopyKey } from "./i18n/rdp-window-copy";
import "./components/rdp/rdp.css";

const EMPTY_STATE: RdpWindowState = { tabs: [], profiles: [], securePersistenceAvailable: false, maxSessions: 4 };

export function RdpWindowApp(): React.JSX.Element {
  const language = useApplicationLanguage();
  const languageRef = useRef(language);
  languageRef.current = language;
  // A language change must not restart RDP state subscriptions or replay imports.
  const t = useCallback((key: RdpWindowCopyKey) => rdpWindowText(languageRef.current, key), []);
  const common = rdpConnectCopy[language];
  const api = window.rdp;
  const applicationSettings = useApplicationSettings();
  const [state, setState] = useState<RdpWindowState>(EMPTY_STATE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [connectOpen, setConnectOpen] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<RdpProfile>();
  const [passwordProfile, setPasswordProfile] = useState<RdpProfile>();
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [importSummary, setImportSummary] = useState<RdpImportResult>();
  const [queuedImports, setQueuedImports] = useState<readonly RdpImportResult[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renameId, setRenameId] = useState<string>();
  const [renameName, setRenameName] = useState("");
  const [reconnectId, setReconnectId] = useState<string>();
  const [reconnectPassword, setReconnectPassword] = useState("");
  const [reconnectProxyPassword, setReconnectProxyPassword] = useState("");
  const [reconnectProxyError, setReconnectProxyError] = useState<string>();
  const [pending, setPending] = useState<string>();
  const [deleteProfile, setDeleteProfile] = useState<RdpProfile>();
  const [scaleModes, setScaleModes] = useState<Readonly<Record<string, RdpScaleMode>>>({});
  const [autoResize, setAutoResize] = useState(false);
  const [highDpi, setHighDpi] = useState(false);
  const stateEvents = useRef(0);
  const latestState = useRef(state);
  const pendingRef = useRef(false);
  const refs = useRef(new Map<string, RefObject<RdpDesktopHandle | null>>());
  const warnedTabs = useRef(new Map<string, { attempt: number; message: string }>());
  const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId) ?? state.tabs[0];
  const reviewTab = state.tabs.find((tab) => tab.review !== undefined);
  const review = reviewTab?.review;
  const temporaryConnection = state.pendingConnection;
  const reconnectTab = state.tabs.find((tab) => tab.id === reconnectId);
  const reconnectNeedsProxyPassword = reconnectTab?.networking?.kind === "socks5-manual" && Boolean(reconnectTab.networking.username);
  const modalOpen = connectOpen || profilesOpen || settingsOpen || Boolean(importSummary || temporaryConnection || renameId || reconnectId || review || deleteProfile || passwordProfile);

  const acceptState = useCallback((next: RdpWindowState): void => {
    const previous = latestState.current;
    const merged = { ...next, tabs: next.tabs.map((tab) => {
      const current = previous.tabs.find((item) => item.id === tab.id && item.attempt === tab.attempt)?.fileTransfer;
      const incoming = tab.fileTransfer;
      if (!current) return tab;
      // Compact progress can arrive while a full snapshot is being read. Keep
      // one transfer monotonic without carrying progress into a new attempt.
      if (!incoming || (incoming.id === current.id && (
        current.phase === "completed" || current.phase === "failed" || current.phase === "canceled" ||
        (current.phase === "transferring" && incoming.phase === "preparing") ||
        incoming.transferredBytes < current.transferredBytes || incoming.completedFiles < current.completedFiles
      ))) return { ...tab, fileTransfer: current };
      return tab;
    }) };
    latestState.current = merged;
    setState(merged);
  }, []);

  const reportError = useCallback((message: string): void => {
    setError(message);
    toast.danger(t("actionFailed"), { description: message });
  }, [t]);

  const refresh = useCallback(async (): Promise<void> => {
    if (!api) return;
    const events = stateEvents.current;
    try {
      const result = await api.getState();
      if (!result.ok) reportError(result.error);
      else if (events === stateEvents.current) acceptState(result.value);
    } catch { reportError(t("stateRefreshFailed")); }
  }, [api, reportError, acceptState, t]);

  const presentImportResult = useCallback((result: RdpImportResult): void => {
    if (result.canceled || !result.items.length) return;
    for (const desktop of refs.current.values()) desktop.current?.release();
    const imported = result.items.filter((item) => item.profile).length;
    if (result.items.some((item) => item.error || item.warnings.length)) {
      setProfilesOpen(false); setImportSummary(result);
    } else {
      const locale = languageRef.current;
      const plural = new Intl.PluralRules(locale).select(imported);
      toast.success(formatMessage(t(plural === "one" ? "oneProfileImported" : plural === "few" ? "fewProfilesImported" : "manyProfilesImported"), {
        count: new Intl.NumberFormat(locale).format(imported),
      }));
      if (latestState.current.tabs.length) setProfilesOpen(true);
    }
  }, [t]);

  useEffect(() => {
    if (!api) { reportError(t("unavailable")); setLoading(false); return; }
    let mounted = true;
    let receivedEvent = false;
    const remove = api.onStateChanged((next) => { if (mounted) { stateEvents.current += 1; receivedEvent = true; acceptState(next); setLoading(false); } });
    const removeProgress = api.onFileTransferProgress((event) => {
      const current = latestState.current;
      if (!mounted || !current.tabs.some((tab) => tab.id === event.tabId && tab.attempt === event.attempt)) return;
      stateEvents.current += 1;
      receivedEvent = true;
      acceptState({ ...current, tabs: current.tabs.map((tab) => tab.id === event.tabId && tab.attempt === event.attempt
        ? { ...tab, fileTransfer: event.progress } : tab) });
    });
    // Register before getState: main flushes imports queued during an OS launch
    // once this window requests its initial state.
    const removeImports = api.onProfilesImported?.((result) => {
      if (!mounted) return;
      setQueuedImports((current) => [...current, result]);
      void refresh();
    });
    void api.getState().then((result) => {
      if (!mounted) return;
      if (!result.ok) reportError(result.error);
      else if (!receivedEvent) acceptState(result.value);
      setLoading(false);
    }).catch(() => { if (mounted) { reportError(t("initFailed")); setLoading(false); } });
    return () => { mounted = false; remove(); removeProgress(); removeImports?.(); };
  }, [api, reportError, acceptState, refresh, t]);

  useEffect(() => {
    if (loading || pending || modalOpen || !queuedImports.length) return;
    presentImportResult(queuedImports[0]!);
    setQueuedImports((current) => current.slice(1));
  }, [loading, pending, modalOpen, queuedImports, presentImportResult]);

  useEffect(() => {
    for (const [id, previous] of warnedTabs.current) {
      if (!state.tabs.some((tab) => tab.id === id && tab.attempt === previous.attempt && tab.error === previous.message)) warnedTabs.current.delete(id);
    }
    if (activeTab?.state !== "active" || !activeTab.error) return;
    const previous = warnedTabs.current.get(activeTab.id);
    if (previous?.attempt === activeTab.attempt && previous.message === activeTab.error) return;
    warnedTabs.current.set(activeTab.id, { attempt: activeTab.attempt, message: activeTab.error });
    toast.warning(t("warning"), { description: activeTab.error });
  }, [activeTab, state.tabs, t]);

  useEffect(() => {
    document.title = activeTab ? `${t("remoteDesktop")} — ${activeTab.label}` : t("remoteDesktop");
    const present = new Set(state.tabs.map(({ id }) => id));
    for (const id of refs.current.keys()) if (!present.has(id)) refs.current.delete(id);
  }, [activeTab, language, state.tabs, t]);

  useEffect(() => {
    if (!temporaryConnection) return;
    for (const desktop of refs.current.values()) desktop.current?.release();
    setConnectOpen(false); setSelectedProfile(undefined); setProfilesOpen(false); setSettingsOpen(false);
    setPasswordProfile(undefined); setReconnectId(undefined); setReconnectPassword(""); setReconnectProxyPassword(""); setReconnectProxyError(undefined);
    setRenameId(undefined); setDeleteProfile(undefined); setError(undefined);
    setImportSummary(undefined);
  }, [temporaryConnection?.id]);

  const act = useCallback(async (key: string, operation: () => Promise<OperationResult | OperationResult<unknown>>, success?: () => void, errorHandled?: () => boolean): Promise<boolean> => {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPending(key); setError(undefined);
    try {
      const result = await operation();
      if (!result.ok) throw new Error(result.error);
      success?.();
      await refresh();
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : t("actionFallback");
      if (errorHandled?.()) setError(message); else reportError(message);
      return false;
    }
    finally { pendingRef.current = false; setPending(undefined); }
  }, [refresh, reportError, t]);

  const transferClipboard = (direction: "send" | "receive"): void => {
    if (!activeTab || !api) return;
    const tabId = activeTab.id;
    const previousTransfer = latestState.current.tabs.find((tab) => tab.id === tabId)?.fileTransfer?.id;
    const receivingFiles = direction === "receive" && activeTab.clipboardFilesAvailable;
    const hasTransferNotice = (): boolean => {
      const progress = latestState.current.tabs.find((tab) => tab.id === tabId)?.fileTransfer;
      return progress?.direction === direction && progress.id !== previousTransfer;
    };
    void act(`clipboard-${direction}`, () => api.clipboard({ tabId, direction }), () => {
      if (direction === "send" && !hasTransferNotice()) toast.success(t("clipboardReady"));
      else if (!receivingFiles && !hasTransferNotice()) toast.success(t("remoteContentCopied"));
    }, hasTransferNotice);
  };

  const newConnection = (profile?: RdpProfile): void => {
    activeTab && refs.current.get(activeTab.id)?.current?.release();
    setSelectedProfile(profile); setProfilesOpen(false); setConnectOpen(true); setError(undefined);
  };
  const connectProfile = async (profile: RdpProfile, password?: string, persistence: RdpCredentialPersistence = profile.credentialPersistence): Promise<void> => {
    if (!api || pendingRef.current || state.tabs.length >= state.maxSessions) return;
    if (activeTab) refs.current.get(activeTab.id)?.current?.release();
    setProfilesOpen(false);
    await act("connect-profile", () => {
      const remoteScreen = profile.signInMode === "remote-screen";
      const input: RdpConnectInput = {
        profileId: profile.id, label: profile.label, host: profile.host, port: profile.port,
        username: remoteScreen ? "" : profile.username, domain: remoteScreen ? "" : profile.domain, width: profile.width, height: profile.height,
        clipboard: profile.clipboard, scaleMode: profile.scaleMode, persistence: remoteScreen ? "none" : persistence,
        ...(profile.networking ? { networking: profile.networking } : {}),
        ...(remoteScreen ? { signInMode: "remote-screen" as const } : password === undefined ? {} : { password }),
      };
      try { return api.connect(input); }
      finally { delete (input as { password?: string }).password; }
    }, () => setPasswordProfile(undefined));
  };
  const openProfile = (profile: RdpProfile): void => {
    if (!api || pendingRef.current || state.tabs.length >= state.maxSessions) return;
    const route = profile.networking;
    if ((profile.signInMode !== "remote-screen" && !profile.username.trim()) ||
      (route?.kind === "socks5-manual" && route.username) ||
      (route?.kind === "socks5" && !state.socks5Proxies?.some((proxy) => proxy.id === route.proxyId && proxy.available))) {
      newConnection(profile); return;
    }
    if (profile.signInMode === "remote-screen" || (profile.hasCredential && (profile.credentialPersistence !== "secure" || state.securePersistenceAvailable))) {
      void connectProfile(profile); return;
    }
    if (activeTab) refs.current.get(activeTab.id)?.current?.release();
    setProfilesOpen(false); setError(undefined); setPasswordProfile(profile);
  };
  const selectTab = (id: string): void => {
    if (!api || id === activeTab?.id) return;
    if (activeTab) refs.current.get(activeTab.id)?.current?.release();
    setState((current) => ({ ...current, activeTabId: id }));
    void api.selectTab(id).then((result) => { if (!result.ok) reportError(result.error); }).catch(() => reportError(t("tabSelectFailed")));
  };
  const liveCount = state.tabs.filter(({ state: phase }) => phase !== "disconnected" && phase !== "failed").length;
  const activeHandle = (): RdpDesktopHandle | null | undefined => activeTab ? refs.current.get(activeTab.id)?.current : undefined;
  const activeConnected = activeTab?.state === "active";
  const scaleMode = activeTab ? scaleModes[activeTab.id] ?? activeTab.scaleMode : "fit";
  const reconnect = (): void => {
    if (!activeTab || !api || activeTab.temporary) return;
    setError(undefined); setReconnectPassword(""); setReconnectProxyPassword(""); setReconnectProxyError(undefined);
    if (activeTab.signInMode === "remote-screen" && !(activeTab.networking?.kind === "socks5-manual" && activeTab.networking.username)) void act("reconnect", () => api.reconnect({ tabId: activeTab.id }));
    else setReconnectId(activeTab.id);
  };
  const closeReconnect = (): void => {
    if (pendingRef.current) return;
    setReconnectId(undefined); setReconnectPassword(""); setReconnectProxyPassword(""); setReconnectProxyError(undefined);
  };
  const submitReconnect = (): void => {
    if (!api || !reconnectTab || pendingRef.current) return;
    let proxyPassword: string | undefined;
    try { proxyPassword = parseRdpProxyPassword(reconnectNeedsProxyPassword ? reconnectProxyPassword : undefined, reconnectTab.networking); }
    catch (cause) {
      const message = cause instanceof Error ? cause.message : t("proxyPasswordRequired");
      setReconnectProxyError(message === "Enter a SOCKS proxy password between 1 and 255 UTF-8 bytes"
        ? rdpValidationCopy(language).proxyPasswordLimit : message);
      return;
    }
    setReconnectProxyError(undefined);
    const input = { tabId: reconnectTab.id, ...(reconnectTab.signInMode !== "remote-screen" && reconnectPassword ? { password: reconnectPassword } : {}),
      ...(proxyPassword === undefined ? {} : { proxyPassword }) };
    setReconnectPassword(""); setReconnectProxyPassword("");
    void act("reconnect", () => {
      try { return api.reconnect(input); }
      finally { delete input.password; delete input.proxyPassword; }
    }, () => setReconnectId(undefined));
  };
  const importProfiles = (files?: readonly File[]): void => {
    if (!api || pendingRef.current || temporaryConnection || connectOpen || importSummary) return;
    activeHandle()?.release();
    void act("import", async () => {
      const result = await (files ? api.importDroppedProfiles(files) : api.importProfiles());
      if (result.ok) presentImportResult(result.value);
      return result;
    });
  };
  const importDisabled = !api || loading || Boolean(pending || temporaryConnection || connectOpen || importSummary);

  const profiles = <RdpProfileDropZone disabled={importDisabled} pending={pending === "import"} onDropFiles={importProfiles}>
    <RdpProfileGrid profiles={state.profiles} tabs={state.tabs}
      disabled={Boolean(pending) || state.tabs.length >= state.maxSessions} onConnect={openProfile} onEdit={newConnection} onDelete={setDeleteProfile} />
    <p className="mt-4 text-xs text-muted">{t("dropProfilesHint")}</p>
  </RdpProfileDropZone>;

  return <AuxiliaryWindowFrame ariaLabel={t("remoteDesktop")} className="rdp-window">
    <RdpFileTransferToasts tabs={state.tabs} />
    <header className="rdp-toolbar">
      <div className="mr-auto flex items-center gap-2"><FontAwesomeIcon aria-hidden icon={faDesktop} className="text-muted" /><h1 className="text-sm font-semibold">{t("remoteDesktop")}</h1></div>
      <Button size="sm" isDisabled={!api || loading || state.tabs.length >= state.maxSessions} onPress={() => newConnection()}><FontAwesomeIcon aria-hidden icon={faPlus} />{t("newConnection")}</Button>
      <Button size="sm" variant="secondary" isDisabled={importDisabled} isPending={pending === "import"} onPress={() => importProfiles()}><FontAwesomeIcon aria-hidden icon={faFileImport} />{t("importRdp")}</Button>
      <IconButton label={t("savedProfiles")} icon={faFolderOpen} disabled={!api || loading} onPress={() => setProfilesOpen(true)} />
      <IconButton label={t("configuration")} icon={faGear} disabled={!api || loading} onPress={() => setSettingsOpen(true)} />
    </header>
    {loading ? <div className="grid flex-1 place-items-center text-sm text-muted" role="status">{t("opening")}</div> : state.tabs.length === 0 ? <div className="min-h-0 flex-1 overflow-y-auto">
      {state.profiles.length === 0 ? <RdpProfileDropZone disabled={importDisabled} pending={pending === "import"} onDropFiles={importProfiles}><EmptyState className="mx-auto max-w-lg py-12"><EmptyState.Header><EmptyState.Media variant="icon"><FontAwesomeIcon aria-hidden icon={faDesktop} /></EmptyState.Media><EmptyState.Title>{t("yourDesktops")}</EmptyState.Title><EmptyState.Description>{t("noProfilesDescription")}</EmptyState.Description></EmptyState.Header>
        <EmptyState.Content><Button isDisabled={!api} onPress={() => newConnection()}>{t("connectComputer")}</Button></EmptyState.Content>
      </EmptyState></RdpProfileDropZone> : <section className="rdp-profiles" aria-label={t("savedProfiles")}>
        <div className="rdp-profiles__heading"><h2 className="text-xl font-semibold">{t("savedConnections")}</h2><span className="text-sm tabular-nums text-muted">{new Intl.NumberFormat(language).format(state.profiles.length)}</span></div>
        <p className="mb-6 text-sm text-muted">{t("lastSavedView")}</p>
        {profiles}
      </section>}
    </div> : <>
      <Tabs className="rdp-tabs" selectedKey={activeTab?.id ?? ""} onSelectionChange={(id) => selectTab(String(id))}>
        <Tabs.ListContainer className="rdp-tabs__bar"><Tabs.List aria-label={t("sessions")} className="rdp-tabs__list">
          {state.tabs.map((tab) => <RenamableTab key={tab.id} id={tab.id} className="rdp-tabs__tab" ariaLabel={tab.label} onRename={(id) => { setRenameId(id); setRenameName(tab.label); }}>
            <span className="max-w-52 truncate">{tab.label}</span><span className="sr-only">{phaseLabel(tab.state, language)}</span><Tabs.Indicator />
          </RenamableTab>)}
        </Tabs.List></Tabs.ListContainer>
        {activeTab && <div className="rdp-toolbar" aria-label={t("controls")}>
          <Chip size="sm" color={activeTab.state === "active" ? "success" : activeTab.state === "failed" ? "danger" : "default"} variant="soft"><Chip.Label>{phaseLabel(activeTab.state, language)}</Chip.Label></Chip>
          <span className="mr-auto hidden truncate text-xs text-muted sm:block">{activeTab.temporary ? t("temporaryConnection") : `${activeTab.host}:${activeTab.port}`}</span>
          <NativeSelect className="w-28"><NativeSelect.Trigger aria-label={t("desktopScale")} value={scaleMode} onChange={(event) => setScaleModes((current) => ({ ...current, [activeTab.id]: event.target.value as RdpScaleMode }))}>
            <NativeSelect.Option value="fit">{t("fit")}</NativeSelect.Option><NativeSelect.Option value="actual">{t("actualSize")}</NativeSelect.Option>
          </NativeSelect.Trigger></NativeSelect>
          <IconButton label={t("sendCtrlAltDelete")} icon={faKey} disabled={!activeConnected} onPress={() => activeHandle()?.specialKey("ctrl-alt-delete")} />
          <IconButton label={t("sendWindowsKey")} icon={faDesktop} disabled={!activeConnected} onPress={() => activeHandle()?.specialKey("windows")} />
          <IconButton label={t("sendClipboard")} icon={faUpload} disabled={!activeConnected || !activeTab.clipboardReady || !activeTab.clipboard || Boolean(pending)} onPress={() => transferClipboard("send")} />
          <IconButton label={t("receiveClipboard")} icon={faDownload} disabled={!activeConnected || !(activeTab.clipboardAvailable || activeTab.clipboardFilesAvailable) || !activeTab.clipboard || Boolean(pending)} onPress={() => transferClipboard("receive")} />
          <IconButton label={t("toggleFullscreen")} icon={faExpand} disabled={!api} onPress={() => { void act("fullscreen", () => api!.toggleFullscreen()); }} />
          {activeTab.state === "disconnected" || activeTab.state === "failed" ? !activeTab.temporary && <IconButton label={t("reconnect")} icon={faArrowsRotate} disabled={Boolean(pending)} onPress={reconnect} /> : <IconButton label={activeConnected ? t("disconnect") : t("cancelConnection")} icon={faPowerOff} disabled={Boolean(pending)} onPress={() => { void act("disconnect", async () => { if (!activeTab.temporary) await activeHandle()?.savePreview(); return api!.disconnect(activeTab.id); }); }} />}
          <IconButton label={t("closeTab")} icon={faXmark} disabled={Boolean(pending)} onPress={() => { void act("close", async () => { if (!activeTab.temporary) await activeHandle()?.savePreview(); return api!.closeTab(activeTab.id); }); }} />
        </div>}
        <div className="rdp-tab-panels">
          {api && state.tabs.map((tab) => {
            let desktopRef = refs.current.get(tab.id);
            if (!desktopRef) { desktopRef = createRef<RdpDesktopHandle>(); refs.current.set(tab.id, desktopRef); }
            return <RdpDesktop key={`${tab.id}:${tab.attempt}`} ref={desktopRef} api={api} tab={tab} active={tab.id === activeTab?.id} inputEnabled={!modalOpen}
              scaleMode={scaleModes[tab.id] ?? tab.scaleMode} autoResize={autoResize} highDpi={highDpi} />;
          })}
        </div>
      </Tabs>
      <footer className="rdp-footer"><span>{t("footerHint")}</span><span>{formatMessage(t("connectedCount"), { current: new Intl.NumberFormat(language).format(liveCount), maximum: new Intl.NumberFormat(language).format(state.maxSessions) })}</span></footer>
    </>}
    {api && (connectOpen || temporaryConnection) && <RdpConnectDialog key={temporaryConnection?.id ?? selectedProfile?.id ?? "new"} api={api} initial={selectedProfile} temporary={temporaryConnection} socks5Proxies={state.socks5Proxies} socks5Sessions={state.socks5Sessions} securePersistenceAvailable={state.securePersistenceAvailable} onClose={() => { setConnectOpen(false); if (temporaryConnection) void refresh(); }} onProfileSaved={() => { void refresh(); }} onConnected={(id) => { setConnectOpen(false); void refresh(); void api.selectTab(id); }} />}
    {passwordProfile && <RdpProfilePasswordDialog key={passwordProfile.id} profile={passwordProfile}
      securePersistenceAvailable={state.securePersistenceAvailable} pending={Boolean(pending)} error={error}
      onClose={() => setPasswordProfile(undefined)} onConnect={(password, persistence) => { void connectProfile(passwordProfile, password, persistence); }} />}
    <Modal.Backdrop isOpen={profilesOpen && !deleteProfile} variant="blur" onOpenChange={setProfilesOpen}><Modal.Container size="lg"><Modal.Dialog className="rdp-profiles-dialog"><Modal.CloseTrigger /><Modal.Header><Modal.Heading>{t("savedConnections")}</Modal.Heading></Modal.Header><Modal.Body className="max-h-[65vh] overflow-y-auto">{profiles}</Modal.Body><Modal.Footer><Button variant="secondary" onPress={() => setProfilesOpen(false)}>{t("close")}</Button><Button variant="secondary" isDisabled={importDisabled} isPending={pending === "import"} onPress={() => importProfiles()}>{t("importRdp")}</Button><Button isDisabled={state.tabs.length >= state.maxSessions} onPress={() => newConnection()}>{t("newConnection")}</Button></Modal.Footer></Modal.Dialog></Modal.Container></Modal.Backdrop>
    {importSummary && <Modal.Backdrop isOpen variant="blur" onOpenChange={(open) => { if (!open) setImportSummary(undefined); }}><Modal.Container size="md"><Modal.Dialog><Modal.CloseTrigger /><Modal.Header><Modal.Heading>{t("importResults")}</Modal.Heading></Modal.Header>
      <Modal.Body className="grid max-h-[60vh] gap-4 overflow-y-auto">
        <p className="text-sm">{formatMessage(t("importSummary"), { imported: new Intl.NumberFormat(language).format(importSummary.items.filter((item) => item.profile).length), total: new Intl.NumberFormat(language).format(importSummary.items.length) })}</p>
        {importSummary.items.map((item, index) => <div key={index} className="grid gap-1 text-sm">
          <p className="break-all font-medium">{item.name}</p>
          {item.error && <p className="text-danger">{item.error}</p>}
          {item.warnings.map((warning, warningIndex) => <p key={warningIndex} className="text-muted">{warning}</p>)}
          {!item.error && !item.warnings.length && <p className="text-muted">{t("imported")}</p>}
        </div>)}
      </Modal.Body><Modal.Footer><Button onPress={() => setImportSummary(undefined)}>{t("done")}</Button></Modal.Footer></Modal.Dialog></Modal.Container></Modal.Backdrop>}
    <Modal.Backdrop isOpen={settingsOpen} variant="blur" onOpenChange={setSettingsOpen}><Modal.Container size="sm"><Modal.Dialog><Modal.CloseTrigger /><Modal.Header><Modal.Heading>{t("configuration")}</Modal.Heading></Modal.Header><Modal.Body className="grid max-h-[65vh] gap-4 overflow-y-auto">
      <SwitchRow label={t("transparentClipboard")} description={t("transparentClipboardDescription")}
        selected={applicationSettings?.settings.rdp.transparentClipboard ?? false} disabled={!applicationSettings?.isReady || applicationSettings.isSaving}
        onChange={(selected) => { void applicationSettings?.updateSettings((current) => ({ ...current, rdp: { ...current.rdp, transparentClipboard: selected } })); }} />
      <SwitchRow label={t("resizeDesktop")} description={t("resizeDesktopDescription")} selected={autoResize} disabled={!activeTab} onChange={setAutoResize} />
      <SwitchRow label={t("highDpi")} description={t("highDpiDescription")} selected={highDpi} disabled={!activeTab || !autoResize} onChange={setHighDpi} />
      <Button variant="secondary" isDisabled={!activeConnected} onPress={() => { activeHandle()?.resizeToWindow(); setSettingsOpen(false); }}>{t("resizeToWindow")}</Button>
      <p className="text-xs text-muted">{t("scaleDescription")}</p>
    </Modal.Body><Modal.Footer><Button onPress={() => setSettingsOpen(false)}>{t("done")}</Button></Modal.Footer></Modal.Dialog></Modal.Container></Modal.Backdrop>
    <RenameTabDialog isOpen={Boolean(renameId)} name={renameName} originalName={state.tabs.find(({ id }) => id === renameId)?.label ?? ""} description={t("renameDescription")} onNameChange={setRenameName} isPending={pending === "rename"} onOpenChange={(open) => { if (!open) setRenameId(undefined); }} onRename={(label) => { if (api && renameId) void act("rename", () => api.renameTab({ tabId: renameId, label }), () => setRenameId(undefined)); }} />
    {review && api && <Modal.Backdrop isOpen isDismissable={false} isKeyboardDismissDisabled variant="blur"><Modal.Container size="md"><Modal.Dialog><Modal.Header><Modal.Icon><FontAwesomeIcon aria-hidden icon={faShieldHalved} /></Modal.Icon><Modal.Heading>{t("reviewCertificate")}</Modal.Heading></Modal.Header>
      <Modal.Body className="grid max-h-[60vh] gap-4 overflow-y-auto"><p className="text-sm">{review.reason}</p><dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">{t("computer")}</dt><dd className="break-all">{review.host}:{review.port}</dd><dt className="text-muted">{t("subject")}</dt><dd className="break-all">{review.subject || t("notProvided")}</dd><dt className="text-muted">{t("issuer")}</dt><dd className="break-all">{review.issuer || t("notProvided")}</dd><dt className="text-muted">{t("validFrom")}</dt><dd>{review.validFrom || t("notProvided")}</dd><dt className="text-muted">{t("validUntil")}</dt><dd>{review.validTo || t("notProvided")}</dd><dt className="text-muted">SHA-256</dt><dd className="break-all font-mono text-xs">{review.fingerprint}</dd>
      </dl>{error && <p role="alert" className="text-sm text-danger">{error}</p>}<p className="text-xs text-muted">{t("verifyFingerprint")}</p>{!review.canOverride && <p className="text-sm text-danger">{t("certificateCannotAccept")}</p>}</Modal.Body>
      <Modal.Footer className="flex-wrap"><Button variant="secondary" isDisabled={Boolean(pending)} onPress={() => { void act("trust-reject", () => api.respondToCertificate({ token: review.token, decision: "reject" })); }}>{t("cancelConnection")}</Button><Button variant="secondary" isDisabled={Boolean(pending) || !review.canOverride} onPress={() => { void act("trust-once", () => api.respondToCertificate({ token: review.token, decision: "once" })); }}>{t("trustOnce")}</Button>{!reviewTab?.temporary && <Button isDisabled={Boolean(pending) || !review.canOverride} onPress={() => { void act("trust-pin", () => api.respondToCertificate({ token: review.token, decision: "pin" })); }}>{t("trustRemember")}</Button>}</Modal.Footer>
    </Modal.Dialog></Modal.Container></Modal.Backdrop>}
    <Modal.Backdrop isOpen={Boolean(reconnectId)} variant="blur" isDismissable={!pending} isKeyboardDismissDisabled={Boolean(pending)} onOpenChange={(open) => { if (!open) closeReconnect(); }}><Modal.Container size="sm"><Modal.Dialog><Modal.CloseTrigger isDisabled={Boolean(pending)} /><Modal.Header><Modal.Heading>{t("reconnectHeading")}</Modal.Heading></Modal.Header><Modal.Body className="grid gap-4">
      {reconnectTab?.signInMode !== "remote-screen" && <div><TextField value={reconnectPassword} onChange={setReconnectPassword} isDisabled={Boolean(pending)}><Label>{common.password}</Label><Input type="password" autoComplete="new-password" placeholder={t("rememberedPasswordHint")} maxLength={4096} /></TextField><p className="mt-2 text-xs text-muted">{t("enterPasswordHint")}</p></div>}
      {reconnectNeedsProxyPassword && <div><TextField value={reconnectProxyPassword} onChange={(value) => { setReconnectProxyPassword(value); setReconnectProxyError(undefined); }} isRequired isInvalid={Boolean(reconnectProxyError)} validationBehavior="aria" isDisabled={Boolean(pending)}>
        <Label>{common.proxyPassword}</Label><Input type="password" autoComplete="new-password" maxLength={255} autoFocus={reconnectTab?.signInMode === "remote-screen"} />
        {reconnectProxyError && <FieldError>{reconnectProxyError}</FieldError>}
      </TextField><p className="mt-2 text-xs text-muted">{common.proxyPasswordsNotRemembered}</p></div>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </Modal.Body><Modal.Footer><Button variant="secondary" isDisabled={Boolean(pending)} onPress={closeReconnect}>{common.cancel}</Button><Button isPending={pending === "reconnect"} isDisabled={Boolean(pending)} onPress={submitReconnect}>{t("reconnect")}</Button></Modal.Footer></Modal.Dialog></Modal.Container></Modal.Backdrop>
    <Modal.Backdrop isOpen={Boolean(deleteProfile)} variant="blur" onOpenChange={(open) => { if (!open) setDeleteProfile(undefined); }}><Modal.Container size="sm"><Modal.Dialog><Modal.CloseTrigger /><Modal.Header><Modal.Heading>{t("deleteProfileHeading")}</Modal.Heading></Modal.Header><Modal.Body><p className="text-sm">{formatMessage(t("deleteProfileDescription"), { name: deleteProfile?.label ?? "" })}</p></Modal.Body><Modal.Footer><Button variant="secondary" onPress={() => setDeleteProfile(undefined)}>{common.cancel}</Button><Button variant="danger-soft" isDisabled={Boolean(pending)} onPress={() => { if (api && deleteProfile) void act("delete-profile", () => api.deleteProfile(deleteProfile.id), () => setDeleteProfile(undefined)); }}>{t("deleteProfile")}</Button></Modal.Footer></Modal.Dialog></Modal.Container></Modal.Backdrop>
  </AuxiliaryWindowFrame>;
}

function IconButton({ label, icon, disabled = false, onPress }: { readonly label: string; readonly icon: IconDefinition; readonly disabled?: boolean; readonly onPress: () => void }): React.JSX.Element {
  return <Tooltip delay={250}><Button isIconOnly size="sm" variant="ghost" aria-label={label} isDisabled={disabled} onPress={onPress}><FontAwesomeIcon aria-hidden icon={icon} /></Button><Tooltip.Content>{label}</Tooltip.Content></Tooltip>;
}
