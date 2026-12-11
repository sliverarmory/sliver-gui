import { EmptyState } from "@heroui-pro/react/empty-state";
import { NativeSelect } from "@heroui-pro/react/native-select";
import {
  Alert,
  Button,
  Chip,
  Input,
  Label,
  Link,
  Modal,
  ProgressBar,
  ScrollShadow,
  SearchField,
  Spinner,
  Switch,
  Tabs,
  TextField,
  toast,
} from "@heroui/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBoxOpen,
  faCodeBranch,
  faFolderOpen,
  faGlobe,
  faKey,
  faMagnifyingGlass,
  faShieldHalved,
  faTerminal,
  faUser,
  faUserPen,
} from "@fortawesome/free-solid-svg-icons";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type {
  ArmoryBundle,
  ArmoryInstalledPackage,
  ArmoryPackage,
  ArmoryPackageKind,
  ArmoryPackageTarget,
  ArmoryProgress,
  ArmorySaveSourceInput,
  ArmorySnapshot,
  ArmorySource,
  ArmoryTabId,
} from "../../shared/armory-contracts";
import { isArmoryTab } from "../../shared/armory-contracts";
import type { OperationResult } from "../../shared/contracts";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Field } from "./components/FormControls";
import { AuxiliaryWindowFrame } from "./components/AuxiliaryWindowFrame";
import { ArmoryPlatformBadges } from "./components/ArmoryPlatformBadges";
import { formatBytes } from "./components/ReleaseDownloadToasts";
import { armoryArchitectureLabel, armoryOperatingSystemLabel, armoryTargetOptions, matchesArmoryPlatform } from "./armory-platforms";
import { useApplicationLanguage, useLocalizedCopy } from "./i18n/ApplicationLocaleProvider";
import { armoryCopy } from "./i18n/armory-copy";

type ArmoryCopy = typeof armoryCopy.en;
function format(message: string, values: Record<string, string | number>): string {
  return message.replace(/\{(\w+)\}/gu, (_, key: string) => String(values[key] ?? ""));
}

type PackageFilter = "all" | ArmoryPackageKind | "bundle";
type Removal = { kind: "package"; value: ArmoryInstalledPackage } | { kind: "source"; value: ArmorySource };
type Detail = { kind: "installed"; value: ArmoryInstalledPackage } | { kind: "catalog"; value: ArmoryPackage };
type Operation = () => Promise<OperationResult<ArmorySnapshot>>;
const ARMORY_SUCCESS_TOAST_TIMEOUT_MS = 20_000;
const DETAIL_FIELD_ICONS = {
  Commands: faTerminal,
  "Original Author": faUser,
  "Extension Author": faUserPen,
  Repository: faCodeBranch,
  "Installed Directory": faFolderOpen,
  Source: faGlobe,
  "Package Public Key": faKey,
} as const;

export function ArmoryWindowApp(): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  const language = useApplicationLanguage();
  const api = window.armory;
  const [tab, setTab] = useState<ArmoryTabId>("manage");
  const [snapshot, setSnapshot] = useState<ArmorySnapshot>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string>();
  const [progress, setProgress] = useState<ArmoryProgress | null>(null);
  const [error, setError] = useState<string>();
  const [loadError, setLoadError] = useState<string>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PackageFilter>("all");
  const [osFilter, setOSFilter] = useState("");
  const [archFilter, setArchFilter] = useState("");
  const [sourceEditor, setSourceEditor] = useState<ArmorySource | "new">();
  const [localImport, setLocalImport] = useState(false);
  const [removal, setRemoval] = useState<Removal>();
  const [detail, setDetail] = useState<Detail>();
  const loadGeneration = useRef(0);
  const busyRef = useRef(false);
  const activeProgressOperation = useRef<ArmoryProgress["operation"] | null>(null);
  const mounted = useRef(false);
  const refreshAfterOperation = useRef(false);
  const autoRefreshed = useRef(false);
  const successToastIds = useRef(new Set<string>());

  useEffect(() => {
    const activeToastIds = successToastIds.current;
    return () => {
      for (const toastId of activeToastIds) toast.close(toastId);
      activeToastIds.clear();
    };
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    if (!api) return;
    if (busyRef.current) {
      refreshAfterOperation.current = true;
      return;
    }
    const generation = ++loadGeneration.current;
    try {
      const result = await api.snapshot();
      if (!mounted.current || generation !== loadGeneration.current) return;
      if (!result.ok || !result.value) throw new Error(result.error ?? copy.inventoryUnavailable);
      setSnapshot(result.value);
      setLoadError(undefined);
    } catch (caught) {
      if (mounted.current && generation === loadGeneration.current) setLoadError(errorMessage(caught));
    } finally {
      if (mounted.current && generation === loadGeneration.current) setLoading(false);
    }
  }, [api, copy]);

  const perform = useCallback(async (label: string, operation: Operation, success?: string, progressOperation?: ArmoryProgress["operation"]): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    activeProgressOperation.current = progressOperation ?? null;
    ++loadGeneration.current;
    setBusy(label);
    setProgress(null);
    setError(undefined);
    try {
      const result = await operation();
      if (!result.ok) throw new Error(result.error ?? copy.operationFailed);
      // Cancelling the main-owned file chooser returns success without a snapshot.
      if (mounted.current && result.value) {
        setSnapshot(result.value);
        if (success) {
          const toastId = toast.success(success, {
            timeout: ARMORY_SUCCESS_TOAST_TIMEOUT_MS,
            onClose: () => { successToastIds.current.delete(toastId); },
          });
          successToastIds.current.add(toastId);
        }
      }
      return true;
    } catch (caught) {
      if (mounted.current) setError(errorMessage(caught));
      return false;
    } finally {
      busyRef.current = false;
      activeProgressOperation.current = null;
      if (mounted.current) {
        setBusy(undefined);
        setProgress(null);
        setLoading(false);
        if (refreshAfterOperation.current) {
          refreshAfterOperation.current = false;
          void refresh();
        }
      }
    }
  }, [refresh, copy]);

  useEffect(() => {
    mounted.current = true;
    if (!api) {
      setLoading(false);
      setLoadError(copy.bridgeUnavailable);
      return () => { mounted.current = false; };
    }
    let disposed = false;
    let navigationReceived = false;
    const unsubscribeNavigation = api.onNavigationRequested((next) => {
      navigationReceived = true;
      setTab(next);
    });
    const unsubscribeChanged = api.onChanged(() => { void refresh(); });
    const unsubscribeProgress = api.onProgress((event) => {
      if (mounted.current && busyRef.current && activeProgressOperation.current === event.operation) setProgress(event);
    });
    const onFocus = (): void => { void refresh(); };
    window.addEventListener("focus", onFocus);
    // The console writes these directories independently of this process.
    // Poll only local state while this window is visible; catalog downloads stay explicit.
    const localRefreshTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 5_000);
    void api.getContext().then((result) => {
      if (disposed) return;
      if (!result.ok || !result.value) {
        setLoadError(result.error ?? copy.contextUnavailable);
      } else if (!navigationReceived) setTab(result.value.tab);
    }).catch((caught: unknown) => { if (!disposed) setLoadError(errorMessage(caught)); });
    void refresh();
    return () => {
      disposed = true;
      mounted.current = false;
      activeProgressOperation.current = null;
      ++loadGeneration.current;
      unsubscribeNavigation();
      unsubscribeChanged();
      unsubscribeProgress();
      window.removeEventListener("focus", onFocus);
      window.clearInterval(localRefreshTimer);
    };
  }, [api, refresh, copy]);

  useEffect(() => {
    if (!api || tab !== "install" || !snapshot || snapshot.refreshedAt || autoRefreshed.current || busyRef.current) return;
    autoRefreshed.current = true;
    void perform(copy.refreshingCatalog, () => api.refreshCatalog());
  }, [api, perform, snapshot, tab, copy]);

  const installed = useMemo(() => (snapshot?.installed ?? []).filter((item) =>
    matches(item, query, filter === "bundle" ? "all" : filter, item.commandNames.join(" ")) &&
    matchesArmoryPlatform(item.targets, osFilter, archFilter)), [snapshot, query, filter, osFilter, archFilter]);
  const packages = useMemo(() => (snapshot?.packages ?? []).filter((item) =>
    matches(item, query, filter, `${item.commandName} ${item.sourceName}`) &&
    matchesArmoryPlatform(item.targets, osFilter, archFilter)), [snapshot, query, filter, osFilter, archFilter]);
  const bundles = useMemo(() => (snapshot?.bundles ?? []).filter((item) =>
    !osFilter && !archFilter && (filter === "all" || filter === "bundle") &&
    searchMatches(query, item.name, item.sourceName, ...item.packageNames)), [snapshot, query, filter, osFilter, archFilter]);
  const updatesAvailable = snapshot?.installed.some((item) => item.updateAvailable && item.packageId) ?? false;
  // ScrollShadow observes its viewport size, but result changes can alter only scrollHeight.
  // Remount changed result sets so its initial overflow check and shadow state stay current.
  const installedResultsKey = useMemo(() => JSON.stringify([
    loading && !snapshot, query, filter === "bundle" ? "all" : filter, osFilter, archFilter,
    ...installed.map((item) => [item.id, item.name, item.version, item.description, item.commandNames, item.targets, item.updateAvailable]),
  ]), [filter, installed, loading, query, snapshot, osFilter, archFilter]);
  const availableResultsKey = useMemo(() => JSON.stringify([
    loading && !snapshot, query, filter, osFilter, archFilter,
    ...packages.map((item) => [item.id, item.name, item.version, item.description, item.commandName, item.sourceName, item.targets, item.error, item.installedId, item.updateAvailable]),
    ...bundles.map((item) => [item.id, item.name, item.packageNames]),
  ]), [bundles, filter, loading, packages, query, snapshot, osFilter, archFilter]);

  const install = (item: ArmoryPackage): void => {
    if (!api) return;
    const updating = Boolean(item.installedId);
    void perform(format(updating ? copy.updatingNamed : copy.installingNamed, { name: item.name }),
      () => api.install({ packageId: item.id, ...(updating ? { replace: true } : {}) }),
      format(updating ? copy.packageUpdated : copy.packageInstalled, { name: item.name }), "install");
  };

  const confirmRemoval = async (): Promise<boolean> => {
    if (!api || !removal) return false;
    const result = await perform(format(copy.removingNamed, { name: removal.value.name }),
      () => removal.kind === "package"
        ? api.uninstall({ installedId: removal.value.id })
        : api.removeSource({ sourceId: removal.value.id }),
      format(copy.packageRemoved, { name: removal.value.name }));
    if (result) setRemoval(undefined);
    return result;
  };
  const removalDescription = removal?.kind === "source"
    ? copy.removeSourceHint
    : copy.removePackageHint;

  return (
    <AuxiliaryWindowFrame className="overflow-hidden bg-background">
      <div className="auxiliary-window-content mx-auto flex h-full min-h-0 w-full max-w-[1240px] flex-col gap-3 px-5 pb-8 sm:px-8">
        <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden icon={faBoxOpen} className="size-5" />
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Armory</h1>
              <p className="mt-1 text-sm text-muted">{copy.localPackagesHint}</p>
            </div>
          </div>
          <Button variant="outline" isDisabled={!api || Boolean(busy)} isPending={loading} onPress={() => { setLoading(true); void refresh(); }}>
            {copy.refreshInstalled}
          </Button>
        </header>

        {error || loadError ? <Notice tone="danger" title={copy.requestFailedTitle}>{error ?? loadError}</Notice> : null}
        {snapshot?.warnings.length ? (
          <Notice tone="warning" title={copy.dataUnavailableTitle}>
            {snapshot.warnings.length === 1 ? snapshot.warnings[0] : (
              <ul className="list-inside list-disc space-y-1">{snapshot.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
            )}
          </Notice>
        ) : null}

        <Tabs className="flex min-h-0 flex-1 flex-col gap-0" selectedKey={tab} variant="secondary" onSelectionChange={(key) => { if (isArmoryTab(key)) setTab(key); }}>
          <Tabs.ListContainer className="w-fit max-w-full shrink-0">
            <Tabs.List aria-label={copy.features}>
              <Tabs.Tab id="manage">{copy.manage}<Tabs.Indicator /></Tabs.Tab>
              <Tabs.Tab id="install">{copy.install}<Tabs.Indicator /></Tabs.Tab>
              <Tabs.Tab id="sources">{copy.armories}<Tabs.Indicator /></Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>

          <Tabs.Panel id="manage" className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden pt-0">
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <div className="shrink-0 space-y-2" data-testid="armory-manage-controls">
                <SectionHeading title={copy.installedPackages} description={copy.installedPackagesHint}>
                  {updatesAvailable ? (
                    <Button variant="primary" isDisabled={!api || Boolean(busy)} isPending={busy === copy.updatingAll} onPress={() => { if (api) void perform(copy.updatingAll, () => api.updateAll(), copy.allPackagesUpdated, "update-all"); }}>
                      {copy.updateAll}
                    </Button>
                  ) : null}
                  <Button variant="outline" isDisabled={!api || Boolean(busy) || !snapshot} onPress={() => { if (api) void perform(copy.checkingUpdates, () => api.refreshCatalog(), copy.catalogRefreshed); }}>
                    {copy.checkUpdates}
                  </Button>
                </SectionHeading>
                <PackageFilters query={query} filter={filter === "bundle" ? "all" : filter} onQuery={setQuery} onFilter={setFilter}
                  items={snapshot?.installed ?? []} os={osFilter} arch={archFilter} onOS={setOSFilter} onArch={setArchFilter} />
              </div>
              <ScrollShadow key={installedResultsKey} aria-label={copy.installedResults} className="-mx-1 h-0 max-h-full min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1" data-testid="armory-manage-scroll" role="region" tabIndex={0}>
                {loading && !snapshot ? <Loading /> : installed.length > 0 ? (
                  <ul aria-label={copy.installedPackagesAria} className="divide-y divide-separator">
                    {installed.map((item) => (
                      <PackageRow key={item.id} name={item.name} kind={item.kind} version={item.version} description={item.description} secondary={item.commandNames.join(", ")} targets={item.targets}>
                        {item.updateAvailable && item.packageId ? (
                          <Button variant="outline" isDisabled={Boolean(busy)} onPress={() => {
                            const available = snapshot?.packages.find((pkg) => pkg.id === item.packageId);
                            if (available) install(available);
                          }}>{copy.update}</Button>
                        ) : null}
                        <Button variant="ghost" onPress={() => setDetail({ kind: "installed", value: item })}>{copy.details}</Button>
                        <Button aria-label={format(copy.removeNamed, { name: item.name })} variant="danger-soft" isDisabled={Boolean(busy)} onPress={() => { setError(undefined); setRemoval({ kind: "package", value: item }); }}>{copy.remove}</Button>
                      </PackageRow>
                    ))}
                  </ul>
                ) : (
                  <PackageEmpty title={snapshot?.installed.length ? copy.noMatchingPackages : copy.noPackagesInstalled} description={snapshot?.installed.length ? copy.adjustFilters : copy.browseOrImportHint}>
                    {!snapshot?.installed.length ? <Button onPress={() => setTab("install")}>{copy.browsePackages}</Button> : null}
                  </PackageEmpty>
                )}
              </ScrollShadow>
            </div>
          </Tabs.Panel>

          <Tabs.Panel id="install" className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden pt-0">
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <div className="shrink-0 space-y-2" data-testid="armory-install-controls">
                <SectionHeading title={copy.packageCatalog} description={snapshot?.refreshedAt ? format(copy.lastRefreshed, { date: formatDate(snapshot.refreshedAt, language) }) : copy.browseSourcesHint}>
                  <Button variant="ghost" isDisabled={!api || Boolean(busy)} onPress={() => { setError(undefined); setLocalImport(true); }}>{copy.importSignedPackage}</Button>
                  <Button variant="outline" isDisabled={!api || Boolean(busy)} onPress={() => { if (api) void perform(copy.refreshingCatalog, () => api.refreshCatalog(), copy.catalogRefreshed); }}>{copy.refreshCatalog}</Button>
                </SectionHeading>
                <PackageFilters query={query} filter={filter} onQuery={setQuery} onFilter={setFilter} includeBundles
                  items={snapshot?.packages ?? []} os={osFilter} arch={archFilter} onOS={setOSFilter} onArch={setArchFilter} />
                {snapshot?.sources.some((source) => source.error) ? <Notice tone="warning" title={copy.sourcesRefreshFailed}>
                  <ul className="space-y-1">{snapshot.sources.filter((source) => source.error).map((source) => <li key={source.id}>{source.name}: {source.error}</li>)}</ul>
                  <Button className="mt-3" size="sm" variant="outline" onPress={() => setTab("sources")}>{copy.manageSources}</Button>
                </Notice> : null}
                <p className="flex items-center gap-2 text-xs text-muted"><FontAwesomeIcon aria-hidden icon={faShieldHalved} className="text-success" />{copy.signaturesVerified}</p>
              </div>
              <ScrollShadow key={availableResultsKey} aria-label={copy.availableResults} className="-mx-1 h-0 max-h-full min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1" data-testid="armory-install-scroll" role="region" tabIndex={0}>
                {loading && !snapshot ? <Loading /> : packages.length + bundles.length > 0 ? (
                  <ul aria-label={copy.availablePackagesAria} className="divide-y divide-separator">
                    {packages.map((item) => (
                      <PackageRow key={item.id} name={item.name} kind={item.kind} version={item.version} description={item.description} secondary={item.sourceName} targets={item.targets}>
                        {item.error ? <span className="max-w-56 break-words text-xs text-danger">{item.error}</span> : null}
                        <Button variant="ghost" onPress={() => setDetail({ kind: "catalog", value: item })}>{copy.details}</Button>
                        <Button aria-label={`${item.installedId ? item.updateAvailable ? copy.update : copy.installed : copy.install} ${item.name}`} variant={item.installedId ? "outline" : "primary"} isDisabled={Boolean(busy) || Boolean(item.error) || Boolean(item.installedId && !item.updateAvailable)} onPress={() => install(item)}>
                          {item.installedId ? item.updateAvailable ? copy.update : copy.installed : copy.install}
                        </Button>
                      </PackageRow>
                    ))}
                    {bundles.map((item) => <BundleRow key={item.id} item={item} disabled={Boolean(busy)} onInstall={() => { if (api) void perform(format(copy.installingNamed, { name: item.name }), () => api.installBundle({ bundleId: item.id }), format(copy.packageInstalled, { name: item.name }), "install-bundle"); }} />)}
                  </ul>
                ) : (
                  <PackageEmpty title={busy ? copy.refreshingPackageCatalog : copy.noPackagesFound} description={busy ? copy.fetchingPackages : query || filter !== "all" || osFilter || archFilter ? copy.adjustFilters : copy.refreshOrAddSource}>
                    {!busy && !query && filter === "all" && !osFilter && !archFilter ? <Button variant="outline" onPress={() => setTab("sources")}>{copy.manageSources}</Button> : null}
                  </PackageEmpty>
                )}
              </ScrollShadow>
            </div>
          </Tabs.Panel>

          <Tabs.Panel id="sources" className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pt-0">
            <div className="space-y-6">
              <SectionHeading title={copy.armorySources} description={copy.sourcesHint}>
                <Button isDisabled={!api || Boolean(busy)} onPress={() => { setError(undefined); setSourceEditor("new"); }}>{copy.addArmory}</Button>
              </SectionHeading>
              {loading && !snapshot ? <Loading /> : snapshot?.sources.length ? (
                <ul aria-label={copy.sources} className="divide-y divide-separator">
                  {snapshot.sources.map((source) => (
                    <li key={source.id} className="flex flex-col gap-4 py-5 first:pt-0 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <h3 className="font-medium">{source.name}</h3>
                        <p className="break-all text-sm text-muted">{source.repoUrl}</p>
                        <p className="break-all font-mono text-xs text-muted" aria-label={format(copy.publicKeyForName, { name: source.name })}>{source.publicKey}</p>
                        {source.hasAuthorization || source.hasAuthorizationCommand ? <p className="text-xs text-muted">{source.hasAuthorization ? copy.savedAuthorization : copy.consoleAuthorization}</p> : null}
                        {source.error ? <p className="text-sm text-danger">{source.error}</p> : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Button variant="ghost" aria-label={`${source.name === "Default" ? copy.view : copy.edit} ${source.name}`} isDisabled={Boolean(busy)} onPress={() => { setError(undefined); setSourceEditor(source); }}>{source.name === "Default" ? copy.details : copy.edit}</Button>
                        <Button variant="danger-soft" aria-label={format(copy.removeSourceNamed, { name: source.name })} isDisabled={Boolean(busy)} onPress={() => { setError(undefined); setRemoval({ kind: "source", value: source }); }}>{copy.remove}</Button>
                        <Switch aria-label={format(copy.enableNamed, { name: source.name })} className="ml-2" isSelected={source.enabled} isDisabled={Boolean(busy) || source.name === "Default"} onChange={(enabled) => {
                          if (api) void perform(format(copy.savingNamed, { name: source.name }), () => api.saveSource({ id: source.id, name: source.name, repoUrl: source.repoUrl, publicKey: source.publicKey, enabled }), format(enabled ? copy.sourceEnabled : copy.sourceDisabled, { name: source.name }));
                        }}><Switch.Control><Switch.Thumb /></Switch.Control></Switch>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <PackageEmpty title={copy.noArmorySources} description={copy.addSourceHint} />}
            </div>
          </Tabs.Panel>
        </Tabs>

        {snapshot ? <footer className="shrink-0 truncate text-xs text-muted" title={snapshot.rootPath}>{copy.sharedDirectory} <span className="font-mono">{snapshot.rootPath}</span></footer> : null}
      </div>

      {busy ? activeProgressOperation.current ? <ArmoryProgressCard label={busy} progress={progress} /> : <div role="status" className="fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-full bg-overlay px-5 py-3 text-sm text-overlay-foreground shadow-overlay"><Spinner size="sm" /><span className="truncate">{busy}…</span></div> : null}
      {sourceEditor && api ? <SourceEditor key={sourceEditor === "new" ? "new" : sourceEditor.id} source={sourceEditor === "new" ? undefined : sourceEditor} busy={Boolean(busy)} error={error} onClose={() => setSourceEditor(undefined)} onSave={async (input) => {
        const saved = await perform(copy.savingSource, () => api.saveSource(input), copy.sourceSaved);
        if (saved) setSourceEditor(undefined);
        return saved;
      }} /> : null}
      {localImport && api ? <LocalImportDialog busy={Boolean(busy)} error={error} onClose={() => setLocalImport(false)} onImport={async (publicKey, replace) => {
        const imported = await perform(copy.importingSignedPackage, () => api.installLocal({ publicKey, replace }), copy.signedPackageInstalled);
        if (imported) setLocalImport(false);
        return imported;
      }} /> : null}
      {detail ? <PackageDetails detail={detail} onClose={() => setDetail(undefined)} /> : null}
      <ConfirmDialog isOpen={Boolean(removal)} title={format(copy.removeQuestion, { name: removal?.value.name ?? copy.package })} description={`${removalDescription}${error ? ` ${error}` : ""}`} confirmLabel={copy.remove} isPending={Boolean(busy)} onOpenChange={(open) => { if (!open && !busyRef.current) setRemoval(undefined); }} onConfirm={confirmRemoval} />
    </AuxiliaryWindowFrame>
  );
}

function ArmoryProgressCard({ label, progress }: { readonly label: string; readonly progress: ArmoryProgress | null }): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  const phaseLabel = progress?.phase === "downloading" ? copy.downloading
    : progress?.phase === "verifying" ? copy.verifyingPackage
      : progress?.phase === "installing" ? copy.installing : copy.preparing;
  const packageCount = progress && progress.totalPackages > 0
    ? format(copy.countOf, { done: progress.completedPackages, total: progress.totalPackages })
    : copy.findingPackages;
  const downloading = progress?.phase === "downloading";
  const knownTotal = downloading && progress.currentTotalBytes !== null && progress.currentTotalBytes > 0
    ? progress.currentTotalBytes : null;
  const downloadIndeterminate = downloading && knownTotal === null;
  const downloadPercentage = progress?.phase === "verifying" ? 100
    : knownTotal === null || !progress ? 0 : Math.min(100, (progress.currentBytes / knownTotal) * 100);
  const downloadDetail = downloading && progress
    ? knownTotal === null ? `${formatBytes(progress.currentBytes)} · ${copy.totalUnknown}`
      : `${formatBytes(progress.currentBytes)} / ${formatBytes(knownTotal)} · ${Math.round(downloadPercentage)}%`
    : progress?.phase === "verifying"
      ? progress.currentTotalBytes === null ? `${formatBytes(progress.currentBytes)} · ${copy.complete}`
        : `${formatBytes(progress.currentBytes)} / ${formatBytes(progress.currentTotalBytes)} · 100%`
      : progress?.phase === "installing" ? copy.noActiveDownload : copy.waitingForDownload;

  return (
    <div aria-label={format(copy.progress, { label })} className="fixed bottom-5 left-1/2 z-40 h-48 w-[28rem] max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-2xl bg-overlay px-5 py-4 text-sm text-overlay-foreground shadow-overlay" role="region">
      <p className="truncate font-medium">{label}…</p>
      <p aria-atomic="true" aria-live="polite" className="mt-1 truncate text-xs" role="status">
        {phaseLabel}{progress?.packageName ? ` ${progress.packageName}` : ""}
      </p>
      <div className="mt-3 space-y-3">
        <div className="space-y-1">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-xs">
            <span className="truncate">{copy.packagesProcessed}</span>
            <span aria-atomic="true" aria-live="polite" className="tabular-nums">{packageCount}</span>
          </div>
          <ProgressBar aria-label={`${label} ${copy.packagesProcessed.toLowerCase()}`} maxValue={Math.max(progress?.totalPackages ?? 0, 1)} size="sm" value={progress?.completedPackages ?? 0}>
            <ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track>
          </ProgressBar>
        </div>
        <div className="space-y-1">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-xs">
            <span>{copy.currentDownload}</span>
            <span className="truncate text-right tabular-nums" title={downloadDetail}>{downloadDetail}</span>
          </div>
          <ProgressBar aria-label={`${label} ${copy.currentDownload.toLowerCase()}`} isIndeterminate={downloadIndeterminate} maxValue={100} size="sm" value={downloadPercentage}>
            <ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track>
          </ProgressBar>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-xs tabular-nums">
          <span className="truncate" title={format(copy.archiveBytesDownloaded, { size: formatBytes(progress?.downloadedBytes ?? 0) })}>{format(copy.archiveBytesDownloaded, { size: formatBytes(progress?.downloadedBytes ?? 0) })}</span>
          <span className="w-24 text-right">{downloading && progress ? `${formatBytes(progress.bytesPerSecond)}/s` : "—"}</span>
        </div>
      </div>
    </div>
  );
}

interface PackageFiltersProps {
  query: string;
  filter: PackageFilter;
  os: string;
  arch: string;
  items: readonly { readonly targets?: readonly ArmoryPackageTarget[] }[];
  onQuery: (value: string) => void;
  onFilter: (value: PackageFilter) => void;
  onOS: (value: string) => void;
  onArch: (value: string) => void;
  includeBundles?: boolean;
}

function PackageFilters({ query, filter, os, arch, items, onQuery, onFilter, onOS, onArch, includeBundles = false }: PackageFiltersProps): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  const operatingSystems = useMemo(() => armoryTargetOptions(items, "os", os), [items, os]);
  const architectures = useMemo(() => armoryTargetOptions(items, "arch", arch), [items, arch]);
  return <div className="flex items-center gap-3" role="group" aria-label={copy.packageFilters}>
    <SearchField aria-label={copy.searchPackages} className="min-w-0 flex-1" value={query} onChange={onQuery}>
      <SearchField.Group><SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon><SearchField.Input placeholder={copy.searchPackagesOrCommands} /></SearchField.Group>
    </SearchField>
    <NativeSelect className="w-36 shrink-0"><NativeSelect.Trigger aria-label={copy.packageType} value={filter} onChange={(event) => onFilter(event.target.value as PackageFilter)}>
      <NativeSelect.Option value="all">{copy.allTypes}</NativeSelect.Option><NativeSelect.Option value="alias">{copy.aliases}</NativeSelect.Option><NativeSelect.Option value="extension">{copy.extensions}</NativeSelect.Option><NativeSelect.Option value="bof">BOFs</NativeSelect.Option>
      {includeBundles ? <NativeSelect.Option value="bundle">{copy.bundles}</NativeSelect.Option> : null}<NativeSelect.Indicator />
    </NativeSelect.Trigger></NativeSelect>
    <NativeSelect className="w-36 shrink-0"><NativeSelect.Trigger aria-label={copy.operatingSystem} value={os} onChange={(event) => onOS(event.target.value)}>
      <NativeSelect.Option value="">{copy.allOs}</NativeSelect.Option>
      {operatingSystems.map((value) => <NativeSelect.Option key={value} value={value}>{armoryOperatingSystemLabel(value)}</NativeSelect.Option>)}
      <NativeSelect.Indicator />
    </NativeSelect.Trigger></NativeSelect>
    <NativeSelect className="w-32 shrink-0"><NativeSelect.Trigger aria-label={copy.architecture} value={arch} onChange={(event) => onArch(event.target.value)}>
      <NativeSelect.Option value="">{copy.allArch}</NativeSelect.Option>
      {architectures.map((value) => <NativeSelect.Option key={value} value={value}>{armoryArchitectureLabel(value)}</NativeSelect.Option>)}
      <NativeSelect.Indicator />
    </NativeSelect.Trigger></NativeSelect>
  </div>;
}

function SectionHeading({ title, description, children }: { title: string; description: string; children?: ReactNode }): React.JSX.Element {
  return <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 max-w-xl"><h2 className="text-lg font-semibold">{title}</h2><p className="mt-1 text-sm leading-5 text-muted">{description}</p></div><div className="flex flex-wrap items-center gap-2">{children}</div></div>;
}

function PackageRow({ name, kind, version, description, secondary, targets, children }: { name: string; kind: ArmoryPackageKind | "bundle"; version: string; description: string; secondary: string; targets?: readonly ArmoryPackageTarget[] | undefined; children: ReactNode }): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  return <li className="flex flex-col gap-4 py-5 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="break-words font-medium">{name}</h3>
        <Chip size="sm" variant="soft">{kindLabel(kind, copy)}</Chip>
        {version ? <span className="text-xs tabular-nums text-muted">{version}</span> : null}
        {kind !== "bundle" ? <ArmoryPlatformBadges targets={targets} /> : null}
      </div>
      {description ? <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted">{description}</p> : null}
      {secondary ? <p className="mt-1 truncate text-xs text-muted">{secondary}</p> : null}
    </div>
    <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
  </li>;
}

function BundleRow({ item, disabled, onInstall }: { item: ArmoryBundle; disabled: boolean; onInstall: () => void }): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  return <PackageRow name={item.name} kind="bundle" version="" description={item.packageNames.join(", ")} secondary={`${item.sourceName} · ${format(copy.packageCount, { count: item.packageNames.length })}`}><Button aria-label={format(copy.installBundleNamed, { name: item.name })} isDisabled={disabled} onPress={onInstall}>{copy.installBundle}</Button></PackageRow>;
}

function PackageEmpty({ title, description, children }: { title: string; description: string; children?: ReactNode }): React.JSX.Element {
  return <EmptyState className="py-12"><EmptyState.Header><EmptyState.Title>{title}</EmptyState.Title><EmptyState.Description className="max-w-md">{description}</EmptyState.Description></EmptyState.Header>{children ? <EmptyState.Content>{children}</EmptyState.Content> : null}</EmptyState>;
}

function Loading(): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  return <div role="status" className="flex min-h-48 items-center justify-center gap-3 text-sm text-muted"><Spinner size="sm" />{copy.loadingLocalPackages}</div>;
}

function Notice({ tone, title, children }: { tone: "danger" | "warning"; title: string; children: ReactNode }): React.JSX.Element {
  return <Alert className="shrink-0" status={tone}><Alert.Indicator /><Alert.Content><Alert.Title>{title}</Alert.Title><Alert.Description className="break-words">{children}</Alert.Description></Alert.Content></Alert>;
}

function SourceEditor({ source, busy, error, onClose, onSave }: { source: ArmorySource | undefined; busy: boolean; error: string | undefined; onClose: () => void; onSave: (input: ArmorySaveSourceInput) => Promise<boolean> }): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  const [name, setName] = useState(source?.name ?? "");
  const [repoUrl, setRepoUrl] = useState(source?.repoUrl ?? "");
  const [publicKey, setPublicKey] = useState(source?.publicKey ?? "");
  const [enabled, setEnabled] = useState(source?.enabled ?? true);
  const [authorization, setAuthorization] = useState("");
  const [authorizationChanged, setAuthorizationChanged] = useState(false);
  const pinned = source?.name === "Default";
  return <Modal.Backdrop isOpen variant="blur" isDismissable={!busy} isKeyboardDismissDisabled={busy} onOpenChange={(open) => { if (!open && !busy) onClose(); }}><Modal.Container size="md"><Modal.Dialog>
    <form onSubmit={(event) => { event.preventDefault(); void onSave({ ...(source ? { id: source.id } : {}), name: name.trim(), repoUrl: repoUrl.trim(), publicKey: publicKey.trim(), enabled, ...(authorizationChanged ? { authorization } : {}) }); }}>
      <Modal.Header><Modal.Heading>{pinned ? copy.defaultSource : source ? copy.editSource : copy.addSource}</Modal.Heading></Modal.Header>
      <Modal.Body className="space-y-4">
        <Field label={copy.name} value={name} onChange={setName} required disabled={busy || pinned} />
        <Field label={copy.repositoryUrl} value={repoUrl} onChange={setRepoUrl} placeholder="https://example.com/armory.json" required disabled={busy || pinned} />
        <Field label={copy.trustedPublicKey} value={publicKey} onChange={setPublicKey} description={copy.sourceMinisignHint} required disabled={busy || pinned} mono />
        {!pinned ? <Field label={copy.authorization} value={authorization} onChange={(value) => { setAuthorization(value); setAuthorizationChanged(true); }} type="password" disabled={busy} description={source?.hasAuthorization ? copy.keepSavedAuthorizationHint : copy.optionalAuthorizationHint} /> : null}
        {!pinned && source?.hasAuthorization ? <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => { setAuthorization(""); setAuthorizationChanged(true); }}>{authorizationChanged && !authorization ? copy.savedAuthorizationCleared : copy.clearSavedAuthorization}</Button> : null}
        {!pinned && source?.hasAuthorizationCommand ? <p className="text-sm text-muted">{copy.consoleAuthHint}</p> : null}
        <Switch className="flex w-full flex-row-reverse justify-between" isSelected={enabled} isDisabled={busy || pinned} onChange={setEnabled}><Switch.Control><Switch.Thumb /></Switch.Control><Switch.Content><Label>{copy.enableSource}</Label></Switch.Content></Switch>
        {pinned ? <p className="text-xs text-muted">{copy.pinnedSourceHint}</p> : null}
        {error ? <p role="alert" className="break-words text-sm text-danger">{error}</p> : null}
      </Modal.Body>
      <Modal.Footer><Button variant="tertiary" isDisabled={busy} onPress={onClose}>{pinned ? copy.close : copy.cancel}</Button>{!pinned ? <Button type="submit" isPending={busy} isDisabled={!name.trim() || !repoUrl.trim() || !publicKey.trim()}>{copy.saveSource}</Button> : null}</Modal.Footer>
    </form>
  </Modal.Dialog></Modal.Container></Modal.Backdrop>;
}

function LocalImportDialog({ busy, error, onClose, onImport }: { busy: boolean; error: string | undefined; onClose: () => void; onImport: (publicKey: string, replace: boolean) => Promise<boolean> }): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  const [publicKey, setPublicKey] = useState("");
  const [replace, setReplace] = useState(false);
  return <Modal.Backdrop isOpen variant="blur" isDismissable={!busy} isKeyboardDismissDisabled={busy} onOpenChange={(open) => { if (!open && !busy) onClose(); }}><Modal.Container size="md"><Modal.Dialog>
    <form onSubmit={(event) => { event.preventDefault(); void onImport(publicKey.trim(), replace); }}>
      <Modal.Header><Modal.Heading>{copy.importSignedPackage}</Modal.Heading></Modal.Header>
      <Modal.Body className="space-y-4"><p className="text-sm leading-6 text-muted">{copy.importHint}</p>
        <TextField fullWidth isRequired variant="secondary" value={publicKey} onChange={setPublicKey} isDisabled={busy}><Label>{copy.trustedPublicKey}</Label><Input className="font-mono text-xs" /></TextField>
        <Switch className="flex w-full flex-row-reverse justify-between" isSelected={replace} isDisabled={busy} onChange={setReplace}><Switch.Control><Switch.Thumb /></Switch.Control><Switch.Content><Label>{copy.replaceExistingPackage}</Label></Switch.Content></Switch>
        {error ? <p role="alert" className="break-words text-sm text-danger">{error}</p> : null}
      </Modal.Body><Modal.Footer><Button variant="tertiary" isDisabled={busy} onPress={onClose}>{copy.cancel}</Button><Button type="submit" isPending={busy} isDisabled={!publicKey.trim()}>{copy.chooseArchiveAndSignature}</Button></Modal.Footer>
    </form>
  </Modal.Dialog></Modal.Container></Modal.Backdrop>;
}

function PackageDetails({ detail, onClose }: { detail: Detail; onClose: () => void }): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  const item = detail.value;
  const repositoryHref = safeRepositoryHref(item.repoUrl);
  const [repositoryError, setRepositoryError] = useState<string>();
  const openRepository = async (): Promise<void> => {
    if (!repositoryHref) return;
    setRepositoryError(undefined);
    try {
      if (!window.armory) throw new Error(copy.bridgeUnavailable);
      const result = await window.armory.openRepository({ url: repositoryHref });
      if (!result.ok) throw new Error(result.error ?? copy.repositoryOpenFailed);
    } catch (caught) {
      setRepositoryError(errorMessage(caught));
    }
  };
  return <Modal.Backdrop isOpen variant="blur" onOpenChange={(open) => { if (!open) onClose(); }}><Modal.Container size="md"><Modal.Dialog>
    <Modal.Header><Modal.Heading>{item.name}</Modal.Heading></Modal.Header>
    <Modal.Body className="space-y-5"><div className="flex flex-wrap items-center gap-3"><Chip variant="soft">{kindLabel(item.kind, copy)}</Chip><span className="text-sm tabular-nums text-muted">{item.version || copy.versionUnspecified}</span><ArmoryPlatformBadges targets={item.targets} /></div>
      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted">{item.description || copy.noDescription}</p>
      <dl className="space-y-4 text-sm"><DetailField label="Commands" value={detail.kind === "installed" ? detail.value.commandNames.join(", ") : detail.value.commandName} />
        {item.originalAuthor ? <DetailField label="Original Author" value={item.originalAuthor} /> : null}
        {item.kind !== "alias" && item.extensionAuthor ? <DetailField label="Extension Author" value={item.extensionAuthor} /> : null}
        <DetailField label="Repository" value={repositoryHref ? (
          <Link
            aria-label={format(copy.opensInBrowser, { url: item.repoUrl })}
            className="break-all"
            href={repositoryHref}
            rel="noopener noreferrer"
            onClickCapture={(event) => event.preventDefault()}
            onAuxClick={(event) => event.preventDefault()}
            onPress={() => { void openRepository(); }}
          >{item.repoUrl}</Link>
        ) : item.repoUrl || copy.notRecorded} />
        {detail.kind === "installed" ? <DetailField label="Installed Directory" value={detail.value.installPath} /> : <><DetailField label="Source" value={detail.value.sourceName} /><DetailField label="Package Public Key" value={<CopyablePublicKey publicKey={detail.value.publicKey} />} /></>}
      </dl>
      {repositoryError ? <p role="alert" className="break-words text-sm text-danger">{repositoryError}</p> : null}
    </Modal.Body><Modal.Footer><Button variant="outline" onPress={onClose}>{copy.close}</Button></Modal.Footer>
  </Modal.Dialog></Modal.Container></Modal.Backdrop>;
}

function DetailField({ label, value }: { label: keyof typeof DETAIL_FIELD_ICONS; value: ReactNode }): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  const labels: Record<keyof typeof DETAIL_FIELD_ICONS, string> = {
    Commands: copy.commands, "Original Author": copy.originalAuthor, "Extension Author": copy.extensionAuthor,
    Repository: copy.repository, "Installed Directory": copy.installedDirectory, Source: copy.source,
    "Package Public Key": copy.packagePublicKey,
  };
  return <div><dt className="flex items-center gap-2 font-medium"><FontAwesomeIcon aria-hidden icon={DETAIL_FIELD_ICONS[label]} className="size-3.5 shrink-0 text-muted" /><span>{labels[label]}</span></dt><dd className="mt-1 select-text break-all text-muted">{value}</dd></div>;
}

function CopyablePublicKey({ publicKey }: { publicKey: string }): React.JSX.Element {
  const copy = useLocalizedCopy(armoryCopy);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string>();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const copyPublicKey = async (): Promise<void> => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setCopied(false);
    setCopyError(undefined);
    try {
      if (!window.armory) throw new Error(copy.bridgeUnavailable);
      const result = await window.armory.copyPublicKey({ publicKey });
      if (!result.ok) throw new Error(result.error ?? copy.copyPublicKeyFailed);
      setCopied(true);
    } catch (caught) {
      setCopyError(errorMessage(caught));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };
  return <div>
    <Button
      aria-label={copy.copyPackagePublicKey}
      className="h-auto min-h-0 justify-start whitespace-normal px-3 py-2 text-left"
      fullWidth
      isPending={pending}
      variant="secondary"
      onPress={() => { void copyPublicKey(); }}
    >
      <code className="min-w-0 whitespace-normal break-all font-mono text-xs leading-5">{publicKey}</code>
    </Button>
    <p aria-atomic="true" aria-live={copyError ? "assertive" : "polite"} className={`mt-1 min-h-4 text-xs ${copyError ? "text-danger" : copied ? "text-success" : "text-muted"}`} role={copyError ? "alert" : "status"}>
      {copyError ?? (copied ? copy.copiedToClipboard : copy.clickToCopy)}
    </p>
  </div>;
}

function safeRepositoryHref(value: string): string | undefined {
  try {
    const input = value.trim();
    const authority = /^https?:\/\/([^/?#]+)/iu.exec(input)?.[1];
    if (!authority || authority.includes("@") || /[\\\x00-\x20\x7f]/u.test(input)) return undefined;
    const url = new URL(input);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname || url.username || url.password) return undefined;
    return url.href.length <= 2048 ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function matches(item: { name: string; kind: ArmoryPackageKind; description: string }, query: string, filter: PackageFilter, extra: string): boolean {
  return (filter === "all" || filter === item.kind) && searchMatches(query, item.name, item.description, extra);
}

function searchMatches(query: string, ...values: readonly string[]): boolean {
  const text = values.join(" ").toLocaleLowerCase();
  return query.toLocaleLowerCase().trim().split(/\s+/u).every((word) => text.includes(word));
}

function kindLabel(kind: ArmoryPackageKind | "bundle", copy: ArmoryCopy): string {
  return kind === "bof" ? "BOF" : kind === "alias" ? copy.alias : kind === "bundle" ? copy.bundle : copy.extension;
}

function formatDate(value: string, language: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(language);
}

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }
