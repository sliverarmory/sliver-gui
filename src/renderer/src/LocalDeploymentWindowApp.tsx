import {
  faArrowsRotate,
  faArrowLeft,
  faChevronDown,
  faComputer,
  faMicrochip,
  faServer,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  Button,
  ButtonGroup,
  Card,
  Checkbox,
  Chip,
  Description,
  Dropdown,
  Input,
  Label,
  ProgressBar,
  ScrollShadow,
  Spinner,
  TextField,
  Tooltip,
} from "./eva/controls";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  CreateLocalDeploymentInput,
  LocalDeploymentAPI,
  LocalDeploymentKind,
  LocalDeploymentInstallPhase,
  LocalDeploymentInstallProgress,
  LocalDeploymentPreflight,
  LocalDeploymentRecord,
  LocalRemoteSshKeySelection,
  LocalDeploymentSnapshot,
} from "../../shared/local-deployment-contracts";
import { AnsiTerminalText } from "./components/AnsiTerminalText";
import { AuxiliaryWindowFrame } from "./components/AuxiliaryWindowFrame";
import { DeploymentDestinationHeading } from "./components/DeploymentDestinationHeading";
import { useLocalDeploymentText, type LocalDeploymentPhrase } from "./i18n/local-deployment-copy";

type WizardStep = "details" | "review";
type TerminalView = "installation" | "logs" | null;
type Feedback = { readonly tone: "success" | "error"; readonly message: string };
type DeploymentView = {
  readonly requestId: string | null;
  readonly recordId: string | null;
  readonly kind: LocalDeploymentKind;
  readonly name: string;
};

const KIND_LABELS: Record<LocalDeploymentKind, LocalDeploymentPhrase> = {
  server: "server",
  builder: "builder",
  crackstation: "crackstation",
};

const KIND_DESCRIPTIONS: Record<LocalDeploymentKind, LocalDeploymentPhrase> = {
  server: "serverDescription",
  builder: "builderDescription",
  crackstation: "crackstationDescription",
};

const KIND_ICONS = {
  server: faServer,
  builder: faComputer,
  crackstation: faMicrochip,
} as const;

type LogCopyKeys = Record<"button" | "title" | "description" | "loading" | "unavailable" | "truncated" | "loadFailed", LocalDeploymentPhrase>;
const LOG_COPY_KEYS = {
  server: {
    button: "viewServerLogs",
    title: "serverLogs",
    description: "serverLogDescription",
    loading: "serverLogLoading",
    unavailable: "serverLogUnavailable",
    truncated: "serverLogTruncated",
    loadFailed: "serverLogLoadFailed",
  },
  builder: {
    button: "viewBuilderLogs",
    title: "builderLogs",
    description: "builderLogDescription",
    loading: "logLoading",
    unavailable: "logUnavailable",
    truncated: "logTruncated",
    loadFailed: "logLoadFailed",
  },
  crackstation: {
    button: "viewCrackstationLogs",
    title: "crackstationLogs",
    description: "crackstationLogDescription",
    loading: "logLoading",
    unavailable: "logUnavailable",
    truncated: "logTruncated",
    loadFailed: "logLoadFailed",
  },
} as const satisfies Record<LocalDeploymentKind, LogCopyKeys>;

const INSTALL_PHASE_LABELS: Record<LocalDeploymentInstallPhase, LocalDeploymentPhrase> = {
  preparing: "phasePreparing",
  downloading: "phaseDownloading",
  verifying: "phaseVerifying",
  profile: "phaseProfile",
  starting: "phaseStarting",
  connecting: "phaseConnecting",
  complete: "phaseComplete",
  failed: "phaseFailed",
};

function decodedOutputChunks(progress: LocalDeploymentInstallProgress | undefined): readonly { sequence: number; text: string }[] {
  if (!progress) return [];
  const decoder = new TextDecoder();
  const chunks = progress.chunks.map(({ sequence, bytes }) => ({ sequence, text: decoder.decode(bytes, { stream: true }) }));
  const tail = decoder.decode();
  if (tail && chunks.length) chunks[chunks.length - 1]!.text += tail;
  return chunks;
}

function failureMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function statusColor(status: LocalDeploymentRecord["status"]): "success" | "warning" | "danger" | "default" {
  switch (status) {
    case "running": return "success";
    case "installing": return "warning";
    case "failed": return "danger";
    case "stopped": return "default";
  }
}

function statusLabel(status: LocalDeploymentRecord["status"]): LocalDeploymentPhrase {
  switch (status) {
    case "running": return "running";
    case "installing": return "installing";
    case "failed": return "failed";
    case "stopped": return "stopped";
  }
}

function targetSourceLabel(source: "local" | "cloud" | "remote"): LocalDeploymentPhrase {
  switch (source) {
    case "local": return "localTarget";
    case "cloud": return "cloudTarget";
    case "remote": return "remoteTarget";
  }
}

function hostFromOperatorEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/u.exec(trimmed);
  if (bracketed) return bracketed[1] ?? "";
  const hostAndPort = /^([^:/\s]+):\d+$/u.exec(trimmed);
  if (hostAndPort) return hostAndPort[1] ?? "";
  return trimmed.includes(":") ? "" : trimmed;
}

/** The local manager deliberately renders only public state returned by main. */
export function LocalDeploymentWindowApp({ active = true }: { readonly active?: boolean } = {}): React.JSX.Element {
  const t = useLocalDeploymentText();
  const api: LocalDeploymentAPI | undefined = window.localDeployment;
  const isWindows = globalThis.navigator?.platform.startsWith("Win") ?? false;
  const [snapshot, setSnapshot] = useState<LocalDeploymentSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [wizardKind, setWizardKind] = useState<LocalDeploymentKind | null>(null);
  const [wizardStep, setWizardStep] = useState<WizardStep>("details");
  const [name, setName] = useState("");
  const [port, setPort] = useState("31337");
  const [keepRunning, setKeepRunning] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<LocalDeploymentPreflight | null>(null);
  const [reviewRevision, setReviewRevision] = useState<number | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [selectedView, setSelectedView] = useState<DeploymentView | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installProgress, setInstallProgress] = useState<readonly LocalDeploymentInstallProgress[]>([]);
  const [terminalView, setTerminalView] = useState<TerminalView>(null);
  const [logs, setLogs] = useState<{ readonly text: string; readonly truncated: boolean } | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [pendingRecordId, setPendingRecordId] = useState<string | null>(null);
  const [openingConfigId, setOpeningConfigId] = useState<string | null>(null);
  const [removeCandidateId, setRemoveCandidateId] = useState<string | null>(null);
  const [sshHost, setSshHost] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshUser, setSshUser] = useState("");
  const [hostKeySha256, setHostKeySha256] = useState("");
  const [serverExecutable, setServerExecutable] = useState("");
  const [serverRoot, setServerRoot] = useState("");
  const [keySelection, setKeySelection] = useState<LocalRemoteSshKeySelection | null>(null);
  const [sshPassphrase, setSshPassphrase] = useState("");
  const [isChoosingKey, setIsChoosingKey] = useState(false);
  const [isConfiguringSsh, setIsConfiguringSsh] = useState(false);
  const [sshError, setSshError] = useState<string | null>(null);
  const refreshGeneration = useRef(0);
  const outputRef = useRef<HTMLDivElement>(null);
  const followOutputRef = useRef(true);

  const openCloudDeployment = async (): Promise<void> => {
    try {
      const result = await api?.openCloudDeploymentWindow();
      if (!result?.ok) setFeedback({ tone: "error", message: result?.error ?? t("bridgeUnavailable") });
    } catch (error) {
      setFeedback({ tone: "error", message: failureMessage(error, t("bridgeUnavailable")) });
    }
  };

  const editServerConfig = async (record: LocalDeploymentRecord): Promise<void> => {
    if (!api || record.kind !== "server") return;
    setOpeningConfigId(record.id);
    try {
      const result = await api.openServerConfig({ id: record.id });
      if (!result.ok) setFeedback({ tone: "error", message: result.error });
    } catch (error) {
      setFeedback({ tone: "error", message: failureMessage(error, t("bridgeUnavailable")) });
    } finally {
      setOpeningConfigId(null);
    }
  };

  const refresh = useCallback(async (showSpinner = false): Promise<void> => {
    if (!api) {
      setIsLoading(false);
      setLoadError(t("bridgeUnavailable"));
      return;
    }
    const generation = ++refreshGeneration.current;
    if (showSpinner) setIsRefreshing(true);
    try {
      const result = await api.snapshot();
      if (generation !== refreshGeneration.current) return;
      if (!result.ok) {
        setLoadError(result.error);
        return;
      }
      setSnapshot(result.value);
      setLoadError(null);
    } catch (error) {
      if (generation === refreshGeneration.current) {
        setLoadError(failureMessage(error, t("loadFailed")));
      }
    } finally {
      if (generation === refreshGeneration.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [api, t]);

  useEffect(() => {
    if (!api) return;
    let mounted = true;
    let receivedEvent = false;
    const unsubscribe = api.onInstallProgress((next) => {
      receivedEvent = true;
      setInstallProgress(next.sessions);
    });
    void api.getInstallProgress().then((result) => {
      if (mounted && !receivedEvent && result.ok) setInstallProgress(result.value.sessions);
    }).catch(() => undefined);
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [api]);

  useEffect(() => {
    if (active) {
      document.title = t("title");
      void refresh();
    }
    const unsubscribe = api?.onChanged((nextSnapshot) => {
      refreshGeneration.current += 1;
      setSnapshot(nextSnapshot);
      setLoadError(null);
      setIsLoading(false);
      setIsRefreshing(false);
    });
    return () => {
      refreshGeneration.current += 1;
      unsubscribe?.();
    };
  }, [active, api, refresh, t]);

  useEffect(() => {
    if (selectedView || wizardStep !== "review" || reviewRevision === null || snapshot?.revision === reviewRevision) return;
    setWizardStep("details");
    setPreflight(null);
    setReviewRevision(null);
    setValidationError(t("stateChanged"));
  }, [reviewRevision, selectedView, snapshot?.revision, t, wizardStep]);

  const openWizard = (kind: LocalDeploymentKind): void => {
    setWizardKind(kind);
    setWizardStep("details");
    setName("");
    setPort("31337");
    setKeepRunning(false);
    setValidationError(null);
    setPreflight(null);
    setReviewRevision(null);
    setFeedback(null);
    setSshHost("");
    setSshPort("22");
    setSshUser("");
    setHostKeySha256("");
    setServerExecutable("");
    setServerRoot("");
    setKeySelection(null);
    setSshPassphrase("");
    setSshError(null);
  };

  const closeWizard = (): void => {
    if (isChecking || isInstalling || isChoosingKey || isConfiguringSsh) return;
    setWizardKind(null);
    setPreflight(null);
    setReviewRevision(null);
    setValidationError(null);
    setKeySelection(null);
    setSshPassphrase("");
    setSshError(null);
  };

  const invalidateReview = (): void => {
    setPreflight(null);
    setReviewRevision(null);
    setValidationError(null);
    setWizardStep("details");
  };

  const checkReadiness = async (): Promise<void> => {
    if (!api || !snapshot || !wizardKind || isChecking || isInstalling || isChoosingKey || isConfiguringSsh) return;
    if (!name.trim() || name.trim().length > 120) {
      setValidationError(t("nameInvalid"));
      return;
    }
    if (wizardKind === "server" && (!/^\d{1,5}$/u.test(port) || Number(port) < 1_024 || Number(port) > 65_535)) {
      setValidationError(t("portInvalid"));
      return;
    }
    setValidationError(null);
    setPreflight(null);
    setReviewRevision(null);
    setIsChecking(true);
    try {
      const result = await api.preflight({ kind: wizardKind });
      if (!result.ok) {
        setValidationError(result.error);
      } else if (!result.value.eligible) {
        setPreflight(result.value);
        setValidationError(null);
        if (result.value.setupRequired === "ssh" && result.value.activeServer.status === "connected") {
          const inferredHost = hostFromOperatorEndpoint(result.value.activeServer.endpoint);
          setSshHost((current) => current || inferredHost);
        }
      } else {
        setPreflight(result.value);
        setReviewRevision(snapshot.revision);
        setWizardStep("review");
      }
    } catch (error) {
      setValidationError(failureMessage(error, t("readinessFailed")));
    } finally {
      setIsChecking(false);
    }
  };

  const chooseSshKey = async (): Promise<void> => {
    if (!api || isChoosingKey || isConfiguringSsh || isChecking) return;
    setIsChoosingKey(true);
    setSshError(null);
    try {
      const result = await api.chooseSshPrivateKey();
      if (!result.ok) {
        setSshError(result.error);
        return;
      }
      setKeySelection(result.value);
      setSshPassphrase("");
    } catch (error) {
      setSshError(failureMessage(error, t("sshKeyFailed")));
    } finally {
      setIsChoosingKey(false);
    }
  };

  const configureSsh = async (): Promise<void> => {
    if (!api || !snapshot || !wizardKind || wizardKind === "server" || isConfiguringSsh || isChoosingKey || isChecking) return;
    if (!sshHost.trim() || !/^\d{1,5}$/u.test(sshPort) || Number(sshPort) < 1 || Number(sshPort) > 65_535 ||
      !sshUser.trim() || !/^SHA256:[A-Za-z0-9+/]{43}$/u.test(hostKeySha256.trim()) ||
      !keySelection || !serverExecutable.startsWith("/") || !serverRoot.startsWith("/")) {
      setSshError(t("sshFieldsInvalid"));
      return;
    }
    setIsConfiguringSsh(true);
    setSshError(null);
    try {
      const result = await api.configureRemoteSsh({
        sshHost: sshHost.trim(), sshPort: Number(sshPort), sshUser: sshUser.trim(),
        hostKeySha256: hostKeySha256.trim(), keyToken: keySelection.token,
        passphrase: sshPassphrase || null, serverExecutable: serverExecutable.trim(), serverRoot: serverRoot.trim(),
      });
      if (!result.ok) {
        setSshError(result.error);
        return;
      }
      setSshPassphrase("");
      setKeySelection(null);
      const refreshedSnapshot = await api.snapshot();
      if (!refreshedSnapshot.ok) {
        setSshError(refreshedSnapshot.error);
        return;
      }
      setSnapshot(refreshedSnapshot.value);
      const readiness = await api.preflight({ kind: wizardKind });
      if (!readiness.ok) {
        setSshError(readiness.error);
      } else if (!readiness.value.eligible) {
        setPreflight(readiness.value);
        setSshError(readiness.value.reason ?? t("notReady"));
      } else {
        setPreflight(readiness.value);
        setReviewRevision(refreshedSnapshot.value.revision);
        setWizardStep("review");
      }
    } catch (error) {
      setSshError(failureMessage(error, t("sshSetupFailed")));
    } finally {
      setSshPassphrase("");
      setKeySelection(null);
      setIsConfiguringSsh(false);
    }
  };

  const install = async (): Promise<void> => {
    if (!api || !snapshot || !wizardKind || !preflight?.eligible || reviewRevision === null || isInstalling) return;
    if (snapshot.revision !== reviewRevision) {
      setValidationError(t("stateChanged"));
      setWizardStep("details");
      setPreflight(null);
      setReviewRevision(null);
      return;
    }
    const mode = keepRunning ? "login" : "app";
    const requestId = crypto.randomUUID();
    let input: CreateLocalDeploymentInput;
    if (wizardKind === "server") {
      input = { kind: "server", requestId, expectedRevision: reviewRevision, name: name.trim(), multiplayerPort: Number(port), mode };
    } else {
      if (!preflight.targetToken) {
        setValidationError(t("bindingExpired"));
        setWizardStep("details");
        setPreflight(null);
        setReviewRevision(null);
        return;
      }
      input = { kind: wizardKind, requestId, expectedRevision: reviewRevision, name: name.trim(), mode, targetToken: preflight.targetToken };
    }
    setSelectedView({ requestId, recordId: null, kind: wizardKind, name: name.trim() });
    followOutputRef.current = true;
    setTerminalView("installation");
    setIsInstalling(true);
    setInstallError(null);
    setValidationError(null);
    setFeedback(null);
    try {
      const result = await api.create(input);
      if (!result.ok) {
        setInstallError(result.error);
        setValidationError(result.error);
        await refresh();
        return;
      }
      setSelectedView({ requestId, recordId: result.value.id, kind: wizardKind, name: result.value.name });
      setTerminalView(null);
      setWizardKind(null);
      setPreflight(null);
      setReviewRevision(null);
      await refresh();
    } catch (error) {
      const message = failureMessage(error, t("installFailed"));
      setInstallError(message);
      setValidationError(message);
      await refresh();
    } finally {
      setIsInstalling(false);
    }
  };

  const runLifecycle = async (record: LocalDeploymentRecord, action: "start" | "stop" | "remove"): Promise<void> => {
    if (!api || !snapshot || pendingRecordId) return;
    setPendingRecordId(record.id);
    setFeedback(null);
    try {
      const input = { id: record.id, expectedRevision: snapshot.revision };
      const result = action === "start"
        ? await api.start(input)
        : action === "stop"
          ? await api.stop(input)
          : await api.remove(input);
      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
      } else {
        setRemoveCandidateId(null);
        if (action === "remove" && selectedView?.recordId === record.id) setSelectedView(null);
        await refresh();
      }
    } catch (error) {
      setFeedback({ tone: "error", message: failureMessage(error, t("actionFailed", { action: t(action), name: record.name })) });
    } finally {
      setPendingRecordId(null);
    }
  };

  const selectedProgress = selectedView ? installProgress.find((item) => selectedView.requestId
    ? item.requestId === selectedView.requestId
    : item.deploymentId === selectedView.recordId) : undefined;
  const selectedRecordId = selectedView?.recordId ?? selectedProgress?.deploymentId;
  const selectedRecord = snapshot?.records.find((item) => item.id === selectedRecordId);
  const logCopy = LOG_COPY_KEYS[selectedRecord?.kind ?? selectedView?.kind ?? "server"];
  const terminalLabel = t(terminalView === "logs" ? logCopy.title : "deploymentOutput");
  const outputChunks = useMemo(() => decodedOutputChunks(selectedProgress), [selectedProgress]);
  const outputText = useMemo(() => outputChunks.map(({ text }) => text).join(""), [outputChunks]);
  useEffect(() => {
    if (!active || terminalView !== "logs" || !api || !selectedRecordId) return;
    let current = true;
    let pending = false;
    setLogs(null);
    setLogsError(null);
    setLogsLoading(true);
    const load = async (): Promise<void> => {
      if (pending) return;
      pending = true;
      try {
        const result = await api.getLogs({ id: selectedRecordId });
        if (!current) return;
        if (result.ok) {
          setLogs(result.value);
          setLogsError(null);
        } else {
          setLogsError(result.error);
        }
      } catch (error) {
        if (current) setLogsError(failureMessage(error, t(logCopy.loadFailed)));
      } finally {
        pending = false;
        if (current) setLogsLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 2_000);
    return () => { current = false; clearInterval(timer); };
  }, [active, api, logCopy.loadFailed, selectedRecordId, t, terminalView]);

  useEffect(() => {
    const output = outputRef.current;
    if (output && followOutputRef.current) output.scrollTop = output.scrollHeight;
  }, [logs?.text, outputChunks, terminalView]);

  const showTerminal = (view: Exclude<TerminalView, null>): void => {
    followOutputRef.current = true;
    if (view === "logs" && terminalView !== "logs") {
      setLogs(null);
      setLogsError(null);
      setLogsLoading(true);
    }
    setTerminalView(view);
  };

  const leaveDeploymentView = (): void => {
    if (isInstalling) return;
    if (selectedView && !selectedRecord) {
      setWizardStep("details");
      setPreflight(null);
      setReviewRevision(null);
    } else if (wizardKind) {
      setWizardKind(null);
      setPreflight(null);
      setReviewRevision(null);
    }
    setSelectedView(null);
    setInstallError(null);
    setTerminalView(null);
  };

  return (
    <AuxiliaryWindowFrame className="overflow-hidden bg-background text-foreground" ariaLabel={t("title")}>
      <ScrollShadow aria-label={t("scrollContent")} className="h-full min-h-0 overflow-y-auto overscroll-contain" hideScrollBar={false} orientation="vertical" role="region" size={32} tabIndex={0}>
        <div className="auxiliary-window-content flex w-full flex-col gap-6 px-6 pb-12 lg:px-8">
        <header className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden icon={faComputer} className="size-5" />
            </span>
            <div>
              <DeploymentDestinationHeading current="local" title={t("title")} onSelect={() => void openCloudDeployment()} />
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
                {t("subtitle")}
              </p>
            </div>
          </div>
          <Tooltip delay={0}>
            <Button aria-label={t("refresh")} isDisabled={isLoading || isRefreshing} isIconOnly variant="outline" onPress={() => void refresh(true)}>
              <FontAwesomeIcon aria-hidden icon={faArrowsRotate} className={isRefreshing ? "animate-spin" : ""} />
            </Button>
            <Tooltip.Content>{t("refresh")}</Tooltip.Content>
          </Tooltip>
        </header>

        {isWindows ? (
          <div className="rounded-2xl bg-warning-soft p-4 text-sm text-warning-soft-foreground" role="status">
            {t("windowsUnsupported")}
          </div>
        ) : null}
        {feedback ? (
          <div className={`rounded-2xl p-4 text-sm ${feedback.tone === "error" ? "bg-danger-soft text-danger-soft-foreground" : "bg-success-soft text-success-soft-foreground"}`} role="status">
            {feedback.message}
          </div>
        ) : null}
        {loadError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-danger-soft p-4 text-sm text-danger-soft-foreground" role="alert">
            <span>{loadError}</span>
            <Button size="sm" variant="outline" onPress={() => void refresh(true)}>{t("retry")}</Button>
          </div>
        ) : null}

        {snapshot && selectedView ? (
          <section aria-label={t("deploymentDetails")} className="space-y-4">
            <Button isDisabled={isInstalling} size="sm" variant="ghost" onPress={leaveDeploymentView}>
              <FontAwesomeIcon aria-hidden icon={faArrowLeft} />
              {t("backToDeployments")}
            </Button>
            <Card className="w-full" variant="secondary">
              <Card.Header className="flex-row items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-tertiary text-muted">
                  <FontAwesomeIcon aria-hidden icon={KIND_ICONS[selectedView.kind]} />
                </span>
                <div className="min-w-0 flex-1">
                  <Card.Title>{selectedRecord?.name ?? selectedView.name}</Card.Title>
                  <Card.Description>{t(KIND_LABELS[selectedView.kind])}</Card.Description>
                </div>
                <Chip color={selectedRecord ? statusColor(selectedRecord.status) : installError ? "danger" : "warning"} size="sm" variant="soft">
                  {selectedRecord ? t(statusLabel(selectedRecord.status)) : t(installError ? "failed" : "installing")}
                </Chip>
              </Card.Header>
              <Card.Content className="space-y-5">
                {selectedProgress || isInstalling || installError || selectedRecord?.status === "installing" ? (
                  <ProgressBar aria-label={t("installProgress", { name: selectedView.name })}
                    value={selectedProgress?.percent ?? 0}>
                    <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-foreground">
                        {t(INSTALL_PHASE_LABELS[selectedProgress?.phase ?? (installError ? "failed" : "preparing")])}
                      </span>
                      <ProgressBar.Output className="tabular-nums text-muted">{selectedProgress?.percent ?? 0}%</ProgressBar.Output>
                    </div>
                    <ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track>
                  </ProgressBar>
                ) : null}
                {installError || selectedRecord?.lastError ? (
                  <div className="rounded-2xl bg-danger-soft p-4 text-sm text-danger-soft-foreground" role="alert">
                    {installError ?? selectedRecord?.lastError}
                  </div>
                ) : null}
                {!isInstalling && selectedRecord?.status !== "installing" && (selectedProgress || selectedRecord) ? (
                  <div aria-label={t("deploymentActions")} className="flex flex-wrap items-center gap-2" role="group">
                    {selectedProgress ? (
                      <Button size="sm" variant={terminalView === "installation" ? "secondary" : "outline"} onPress={() => showTerminal("installation")}>{t("viewInstallationOutput")}</Button>
                    ) : null}
                    {selectedRecord ? (
                      <Button size="sm" variant={terminalView === "logs" ? "secondary" : "outline"} onPress={() => showTerminal("logs")}>{t(logCopy.button)}</Button>
                    ) : null}
                    {selectedRecord?.kind === "server" ? (
                      <Button isDisabled={pendingRecordId !== null} isPending={openingConfigId === selectedRecord.id} size="sm" variant="outline" onPress={() => void editServerConfig(selectedRecord)}>{t("editServerConfig")}</Button>
                    ) : null}
                    {terminalView ? <Button size="sm" variant="tertiary" onPress={() => setTerminalView(null)}>{t("hideTerminal")}</Button> : null}
                  </div>
                ) : null}
                {terminalView ? (
                  <section aria-label={terminalLabel} className="space-y-2">
                    <div>
                      <h3 className="text-sm font-semibold">{terminalLabel}</h3>
                      <p className="mt-1 text-xs leading-5 text-muted">{t(terminalView === "logs" ? logCopy.description : "outputDescription")}</p>
                    </div>
                    {terminalView === "logs" && logs?.truncated ? <p className="text-xs text-warning">{t(logCopy.truncated)}</p> : null}
                    {terminalView === "installation" && selectedProgress?.truncated ? <p className="text-xs text-warning">{t("outputTruncated")}</p> : null}
                    <div aria-label={terminalLabel} aria-live={terminalView === "installation" ? "polite" : "off"} aria-relevant="additions" className="h-64 overflow-auto rounded-xl border border-default bg-black p-4 font-mono text-xs leading-5 text-zinc-200 [overflow-wrap:anywhere] whitespace-pre-wrap" ref={outputRef} role="log" tabIndex={0}
                      onScroll={(event) => {
                        const output = event.currentTarget;
                        followOutputRef.current = output.scrollHeight - output.scrollTop - output.clientHeight < 48;
                      }}>
                      {terminalView === "logs" ? (
                        logsError ? <span className="text-red-300">{logsError}</span> :
                          logs?.text ? <AnsiTerminalText text={logs.text} /> :
                            <span className="text-zinc-400">{logsLoading ? t(logCopy.loading) : t(logCopy.unavailable)}</span>
                      ) : outputChunks.length ? <AnsiTerminalText text={outputText} /> : (
                        <span className="text-zinc-400">{isInstalling || selectedProgress?.status === "running" ? t("outputWaiting") : t("outputUnavailable")}</span>
                      )}
                    </div>
                  </section>
                ) : null}
                {selectedRecord ? (
                  <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
                    <ReviewItem compact label={t("deployment")} value={`${t(KIND_LABELS[selectedRecord.kind])} · ${selectedRecord.name}`} />
                    <ReviewItem compact label={t("lifecycle")} value={t(selectedRecord.mode === "login" ? "afterSignIn" : "whileOpen")} />
                    {selectedRecord.targetName ? <ReviewItem compact label={t("targetServer")} value={selectedRecord.targetName} /> : null}
                    {selectedRecord.multiplayerPort ? (
                      <>
                        <ReviewItem compact label={t("listenAddress")} value={`0.0.0.0:${selectedRecord.multiplayerPort}`} />
                        <ReviewItem compact label={t("guiConnection")} value={`127.0.0.1:${selectedRecord.multiplayerPort}`} />
                      </>
                    ) : null}
                    {selectedRecord.version ? <ReviewItem compact label={t("versionPrefix")} value={selectedRecord.version} /> : null}
                  </div>
                ) : null}
              </Card.Content>
              {selectedRecord && selectedRecord.status !== "installing" ? (
                <Card.Footer className="flex flex-wrap gap-2">
                  {selectedRecord.status === "running" ? (
                    <Button isPending={pendingRecordId === selectedRecord.id} size="sm" variant="outline" onPress={() => void runLifecycle(selectedRecord, "stop")}>{t("stop")}</Button>
                  ) : (
                    <Button isPending={pendingRecordId === selectedRecord.id} size="sm" variant="outline" onPress={() => void runLifecycle(selectedRecord, "start")}>{t("start")}</Button>
                  )}
                  <Button isDisabled={pendingRecordId !== null} size="sm" variant="danger-soft" onPress={() => setRemoveCandidateId(selectedRecord.id)}>{t("remove")}</Button>
                  {removeCandidateId === selectedRecord.id ? (
                    <div aria-label={t("removeQuestion", { name: selectedRecord.name })} className="flex w-full flex-wrap items-center gap-2 pt-2 text-sm" role="group">
                      <span className="mr-auto">{t("removeQuestion", { name: selectedRecord.name })}</span>
                      <Button size="sm" variant="tertiary" onPress={() => setRemoveCandidateId(null)}>{t("cancel")}</Button>
                      <Button isPending={pendingRecordId === selectedRecord.id} size="sm" variant="danger" onPress={() => void runLifecycle(selectedRecord, "remove")}>{t("confirmRemoval")}</Button>
                    </div>
                  ) : null}
                </Card.Footer>
              ) : null}
            </Card>
          </section>
        ) : snapshot ? (
          <section className="space-y-5" aria-label={t("title")}>
            <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-semibold">{t("managedDeployments")}</h2>
                <p className="mt-1 text-sm text-muted">{t("managedDescription")}</p>
              </div>
              <ButtonGroup variant="primary">
                <Button isDisabled={isWindows || isInstalling || isChecking || isChoosingKey || isConfiguringSsh} onPress={() => wizardKind ? closeWizard() : openWizard("server")}>
                  {wizardKind ? t("closeSetup") : t("newDeployment")}
                </Button>
                <Dropdown>
                  <Tooltip delay={0}>
                    <Button aria-label={t("chooseType")} isDisabled={isWindows || isInstalling || isChecking || isChoosingKey || isConfiguringSsh} isIconOnly>
                      <ButtonGroup.Separator />
                      <FontAwesomeIcon aria-hidden icon={faChevronDown} />
                    </Button>
                    <Tooltip.Content>{t("chooseType")}</Tooltip.Content>
                  </Tooltip>
                  <Dropdown.Popover className="min-w-72" placement="bottom end">
                    <Dropdown.Menu aria-label={t("deploymentTypes")} onAction={(key) => {
                      if (key === "server" || key === "builder" || key === "crackstation") openWizard(key);
                    }}>
                      {(["server", "builder", "crackstation"] as const).map((kind) => (
                        <Dropdown.Item id={kind} key={kind} textValue={t(KIND_LABELS[kind])}>
                          <FontAwesomeIcon aria-hidden icon={KIND_ICONS[kind]} className="size-4 shrink-0 text-muted" />
                          <div className="min-w-0 flex flex-col">
                            <Label>{t(KIND_LABELS[kind])}</Label>
                            <Description>{t(KIND_DESCRIPTIONS[kind])}</Description>
                          </div>
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown>
              </ButtonGroup>
            </div>

            {wizardKind ? (
              <Card className="w-full">
                <Card.Header>
                  <Card.Title>{t(wizardStep === "review" ? "reviewKind" : "newKind", { kind: t(KIND_LABELS[wizardKind]) })}</Card.Title>
                  <Card.Description>{wizardStep === "review" ? t("reviewDescription") : t(KIND_DESCRIPTIONS[wizardKind])}</Card.Description>
                </Card.Header>
                <Card.Content className="space-y-5">
                  {wizardStep === "details" ? (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <TextField className="sm:col-span-2" value={name} onChange={(value) => { setName(value); invalidateReview(); }}>
                          <Label>{t("deploymentName")}</Label>
                          <Input placeholder={wizardKind === "server" ? "local-control" : wizardKind === "builder" ? "local-builder" : "local-crackstation"} variant="secondary" />
                        </TextField>
                        {wizardKind === "server" ? (
                          <TextField value={port} onChange={(value) => { setPort(value); invalidateReview(); }}>
                            <Label>{t("multiplayerPort")}</Label>
                            <Input inputMode="numeric" variant="secondary" />
                            <Description>{t("listenerDescription")}</Description>
                          </TextField>
                        ) : (
                          <div className="sm:col-span-2 rounded-2xl bg-surface-secondary p-4 text-sm">
                            <p className="flex items-center gap-2 font-medium">
                              {t("currentServer")}
                              {snapshot.currentTarget.status === "connected" ? (
                                <Chip size="sm" variant="soft">{t(targetSourceLabel(snapshot.currentTarget.source))}</Chip>
                              ) : null}
                            </p>
                            <p className="mt-1 text-muted">{snapshot.currentTarget.status === "connected"
                              ? `${snapshot.currentTarget.name} · ${snapshot.currentTarget.endpoint}`
                              : snapshot.currentTarget.reason}</p>
                            <p className="mt-2 text-xs text-muted">{t("sshDescription")}</p>
                          </div>
                        )}
                      </div>
                      <Checkbox isSelected={keepRunning} variant="secondary" onChange={(value) => { setKeepRunning(value); invalidateReview(); }}>
                        <Checkbox.Content>
                          <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                          {wizardKind === "server" ? t("keepServerRunning") : t("keepWorkerRunning", { kind: t(KIND_LABELS[wizardKind]) })}
                        </Checkbox.Content>
                      </Checkbox>
                      <p className="text-xs text-muted">{keepRunning
                        ? t("backgroundDescription")
                        : t("appDescription")}</p>
                      {preflight?.setupRequired === "ssh" && wizardKind !== "server" ? (
                        <section className="space-y-4 pt-2" aria-label={t("sshSetupTitle")}>
                          <div>
                            <h4 className="font-semibold">{t("sshSetupTitle")}</h4>
                            <p className="mt-1 text-sm text-muted">{t("sshSetupDescription")}</p>
                          </div>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <TextField value={sshHost} onChange={setSshHost}>
                              <Label>{t("sshHost")}</Label>
                              <Input placeholder="c2.example.test" variant="secondary" />
                            </TextField>
                            <TextField value={sshPort} onChange={setSshPort}>
                              <Label>{t("sshPort")}</Label>
                              <Input inputMode="numeric" variant="secondary" />
                            </TextField>
                            <TextField value={sshUser} onChange={setSshUser}>
                              <Label>{t("sshUser")}</Label>
                              <Input placeholder="operator" variant="secondary" />
                            </TextField>
                            <TextField value={hostKeySha256} onChange={setHostKeySha256}>
                              <Label>{t("hostFingerprint")}</Label>
                              <Input placeholder="SHA256:…" variant="secondary" />
                            </TextField>
                            <TextField value={serverExecutable} onChange={setServerExecutable}>
                              <Label>{t("serverExecutable")}</Label>
                              <Input placeholder="/usr/local/bin/sliver-server" variant="secondary" />
                            </TextField>
                            <TextField value={serverRoot} onChange={setServerRoot}>
                              <Label>{t("serverRoot")}</Label>
                              <Input placeholder="/var/lib/sliver" variant="secondary" />
                            </TextField>
                          </div>
                          <div className="flex flex-wrap items-end gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium">{t("sshPrivateKey")}</p>
                              <p className="mt-1 truncate text-xs text-muted" aria-live="polite">{keySelection?.fileName ?? t("noKeySelected")}</p>
                            </div>
                            <Button isDisabled={isConfiguringSsh || isChecking} isPending={isChoosingKey} size="sm" variant="outline" onPress={() => void chooseSshKey()}>
                              {t(keySelection ? "chooseAgain" : "chooseKey")}
                            </Button>
                          </div>
                          <TextField value={sshPassphrase} onChange={setSshPassphrase}>
                            <Label>{t("sshPassphrase")}</Label>
                            <Input type="password" variant="secondary" />
                          </TextField>
                          {sshError ? <p className="rounded-2xl bg-danger-soft p-3 text-sm text-danger-soft-foreground" role="alert">{sshError}</p> : null}
                          <Button isDisabled={isChoosingKey || isChecking} isPending={isConfiguringSsh} onPress={() => void configureSsh()}>{t("saveSsh")}</Button>
                        </section>
                      ) : null}
                    </>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <ReviewItem label={t("deployment")} value={`${t(KIND_LABELS[wizardKind])} · ${name.trim()}`} />
                      <ReviewItem label={t("lifecycle")} value={t(keepRunning ? "afterSignIn" : "whileOpen")} />
                      {wizardKind === "server" ? (
                        <>
                          <ReviewItem label={t("listenAddress")} value={`0.0.0.0:${port}`} />
                          <ReviewItem label={t("guiConnection")} value={`127.0.0.1:${port}`} />
                          <p className="sm:col-span-2 text-sm text-muted">{t("networkNotice")}</p>
                        </>
                      ) : (
                        <ReviewItem label={t("targetServer")} value={preflight?.activeServer.status === "connected"
                          ? `${preflight.activeServer.name} · ${preflight.activeServer.endpoint} · ${t(targetSourceLabel(preflight.activeServer.source))}`
                          : t("currentServer")} />
                      )}
                    </div>
                  )}
                  {validationError ? <p className="rounded-2xl bg-danger-soft p-3 text-sm text-danger-soft-foreground" role="alert">{validationError}</p> : null}
                  {preflight && !preflight.eligible && !validationError ? (
                    <p className="rounded-2xl bg-warning-soft p-3 text-sm text-warning-soft-foreground" role="status">{preflight.reason ?? t("notReady")}</p>
                  ) : null}
                </Card.Content>
                <Card.Footer className="flex justify-between gap-3">
                  <Button isDisabled={isChecking || isInstalling} variant="tertiary" onPress={wizardStep === "review" ? () => setWizardStep("details") : closeWizard}>
                    {t(wizardStep === "review" ? "back" : "cancel")}
                  </Button>
                  {wizardStep === "details" ? (
                    <Button isDisabled={isChoosingKey || isConfiguringSsh} isPending={isChecking} onPress={() => void checkReadiness()}>{t("reviewReadiness")}</Button>
                  ) : (
                    <Button isPending={isInstalling} onPress={() => void install()}>{t("installKind", { kind: t(KIND_LABELS[wizardKind]) })}</Button>
                  )}
                </Card.Footer>
              </Card>
            ) : null}

            {snapshot.records.length === 0 ? (
              <div className="rounded-2xl bg-surface-secondary px-6 py-10 text-center">
                <p className="font-medium">{t("noDeployments")}</p>
                <p className="mt-1 text-sm text-muted">{t("noDeploymentsDescription")}</p>
              </div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {snapshot.records.map((record) => (
                  <Card key={record.id} className="min-w-0">
                    <Card.Header className="flex-row items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-secondary text-muted">
                          <FontAwesomeIcon aria-hidden icon={KIND_ICONS[record.kind]} />
                        </span>
                        <div className="min-w-0">
                          <Card.Title className="truncate">{record.name}</Card.Title>
                          <Card.Description>{t(KIND_LABELS[record.kind])}</Card.Description>
                        </div>
                      </div>
                      <Chip color={statusColor(record.status)} size="sm" variant="soft">{t(statusLabel(record.status))}</Chip>
                    </Card.Header>
                    <Card.Content className="space-y-2 text-sm">
                      <p className="text-muted">{t(record.mode === "login" ? "startsAfterSignIn" : "runsWithGui")}</p>
                      {record.targetName ? <p><span className="text-muted">{t("serverPrefix")} </span>{record.targetName}</p> : null}
                      {record.kind === "server" && record.multiplayerPort ? (
                        <p><span className="text-muted">{t("listenPrefix")} </span>0.0.0.0:{record.multiplayerPort}<span className="text-muted"> · {t("guiPrefix")} </span>127.0.0.1:{record.multiplayerPort}</p>
                      ) : null}
                      {record.version ? <p><span className="text-muted">{t("versionPrefix")} </span>{record.version}</p> : null}
                      {record.lastError ? <p className="text-danger" role="status">{record.lastError}</p> : null}
                    </Card.Content>
                    <Card.Footer className="flex flex-wrap gap-2">
                      <Button size="sm" variant="tertiary" onPress={() => {
                        followOutputRef.current = true;
                        setSelectedView({ requestId: null, recordId: record.id, kind: record.kind, name: record.name });
                        setInstallError(null);
                        setTerminalView(record.status === "failed" ? "installation" : null);
                        setFeedback(null);
                      }}>{t("viewDetails")}</Button>
                      {record.status === "running" ? (
                        <Button isDisabled={pendingRecordId !== null} isPending={pendingRecordId === record.id} size="sm" variant="outline" onPress={() => void runLifecycle(record, "stop")}>{t("stop")}</Button>
                      ) : record.status !== "installing" ? (
                        <Button isDisabled={pendingRecordId !== null} isPending={pendingRecordId === record.id} size="sm" variant="outline" onPress={() => void runLifecycle(record, "start")}>{t("start")}</Button>
                      ) : <span className="flex items-center gap-2 text-sm text-muted"><Spinner size="sm" />{t("installing")}</span>}
                      {record.status !== "installing" ? (
                        <Button isDisabled={pendingRecordId !== null} size="sm" variant="danger-soft" onPress={() => setRemoveCandidateId(record.id)}>{t("remove")}</Button>
                      ) : null}
                      {removeCandidateId === record.id ? (
                        <div className="flex w-full flex-wrap items-center gap-2 pt-2 text-sm" role="group" aria-label={t("removeQuestion", { name: record.name })}>
                          <span className="mr-auto">{t("removeQuestion", { name: record.name })}</span>
                          <Button size="sm" variant="tertiary" onPress={() => setRemoveCandidateId(null)}>{t("cancel")}</Button>
                          <Button isPending={pendingRecordId === record.id} size="sm" variant="danger" onPress={() => void runLifecycle(record, "remove")}>{t("confirmRemoval")}</Button>
                        </div>
                      ) : null}
                    </Card.Footer>
                  </Card>
                ))}
              </div>
            )}
          </section>
        ) : isLoading ? (
          <div className="flex items-center gap-3 text-sm text-muted" role="status"><Spinner size="sm" />{t("loading")}</div>
        ) : null}
        </div>
      </ScrollShadow>
    </AuxiliaryWindowFrame>
  );
}

function ReviewItem({ compact = false, label, value }: { readonly compact?: boolean; readonly label: string; readonly value: string }): React.JSX.Element {
  return (
    <div className={compact ? "rounded-xl bg-surface-secondary px-3 py-1" : "rounded-2xl bg-surface-secondary p-4"}>
      <p className="text-xs text-muted">{label}</p>
      <p className={`${compact ? "mt-0.5" : "mt-1"} break-all text-sm font-medium`}>{value}</p>
    </div>
  );
}
