import type { DataGridColumn } from "@heroui-pro/react/data-grid";
import { DataGrid } from "@heroui-pro/react/data-grid";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  ListBox,
  Modal,
  NumberField,
  ScrollShadow,
  Select,
  TextField,
  Tooltip,
  toast,
} from "../eva/controls";
import {
  faBolt,
  faCertificate,
  faCircleCheck,
  faCircleExclamation,
  faCircleNotch,
  faClockRotateLeft,
  faGlobe,
  faKey,
  faLock,
  faNetworkWired,
  faPlus,
  faSatelliteDish,
  faServer,
  faShieldHalved,
  faStop,
  faTowerBroadcast,
  faWaveSquare,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faAmazon, faMicrosoft } from "@fortawesome/free-brands-svg-icons";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type {
  CertificatePairSelection,
  ConnectionStatus,
  JobStopPlan,
  JobSummary,
  RecentEventSummary,
  SliverSnapshot,
} from "../../../shared/contracts";
import { WEBSITE_LIMITS } from "../../../shared/website-contracts";
import { SwitchRow } from "../components/FormControls";
import { EvaAlertDialog } from "../eva/EvaAlertDialog";
import { useEvaInterface } from "../eva/use-eva-interface";
import {
  LISTENER_PROTOCOLS,
  LISTENER_PROTOCOL_BY_KIND,
  STAGE_COMPRESSION_OPTIONS,
  createListenerDraft,
  isListenerKind,
  isStageCompression,
  listenerInputFromDraft,
  validateListenerDraft,
  type ListenerDraft,
  type ListenerDraftErrors,
  type ListenerKind,
} from "./operations-listener";
import { nonBlankJobDomains, normalizedJobProtocol } from "./operations-job";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { operationsCopy } from "../i18n/operations-copy";

interface Feedback {
  message: string;
}

const OPERATIONS_SUCCESS_TOAST_TIMEOUT_MS = 20_000;
const NO_WEBSITE_OPTION = "none";
const WEBSITE_OPTION_PREFIX = "website:";

interface WebsiteOptions {
  context: string;
  status: "loading" | "ready" | "error";
  names: string[];
  error?: string;
}

type OperationsCopy = typeof operationsCopy.en;

function format(message: string, values: Record<string, string | number>): string {
  return message.replace(/\{(\w+)\}/gu, (_, key: string) => String(values[key] ?? ""));
}

function pluralUnit(language: string, count: number, one: string, few: string, other: string): string {
  const category = new Intl.PluralRules(language).select(count);
  return category === "one" ? one : category === "few" ? few : other;
}

const PROTOCOL_ICONS: Record<ListenerKind, typeof faServer> = {
  dns: faGlobe,
  http: faWaveSquare,
  https: faLock,
  mtls: faShieldHalved,
  stage: faNetworkWired,
  wireguard: faSatelliteDish,
};

export interface OperationsPageProps {
  snapshot: SliverSnapshot;
}

export function OperationsPage({ snapshot }: OperationsPageProps): React.JSX.Element {
  const copy = useLocalizedCopy(operationsCopy);
  const language = useApplicationLanguage();
  const eva = useEvaInterface();
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isChoosingCertificate, setIsChoosingCertificate] = useState(false);
  const [certificatePair, setCertificatePair] = useState<CertificatePairSelection | null>(null);
  const [draft, setDraft] = useState<ListenerDraft>(() => createListenerDraft());
  const [draftErrors, setDraftErrors] = useState<ListenerDraftErrors>({});
  const [addManagedFirewallRule, setAddManagedFirewallRule] = useState(true);
  const [confirmation, setConfirmation] = useState<JobStopPlan | null>(null);
  const [isPreparingStop, setIsPreparingStop] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [removeManagedFirewallRule, setRemoveManagedFirewallRule] = useState(true);
  const [websiteOptions, setWebsiteOptions] = useState<WebsiteOptions>({
    context: "",
    status: "loading",
    names: [],
  });
  const [websiteReload, setWebsiteReload] = useState(0);

  const jobs = snapshot.jobs;
  const profiles = snapshot.profiles;
  const recentEvents = snapshot.recentEvents;
  const isConnected = isUsableConnection(snapshot.connection.status);
  const backend = snapshot.connection;
  const backendIdentity = [backend.epoch, backend.incarnation, backend.server, backend.configName].join("\0");
  const websiteEventId = recentEvents.find((event) => event.type === "website")?.id ?? "";
  const websiteContext = [backend.status, backendIdentity, websiteEventId, websiteReload].join("\0");
  const visibleWebsiteOptions: WebsiteOptions = websiteOptions.context === websiteContext
    ? websiteOptions
    : { context: websiteContext, status: "loading", names: [] };
  const websiteRequestContext = [websiteContext, isCreateOpen, draft.kind].join("\0");
  const websiteRequestContextRef = useRef(websiteRequestContext);
  websiteRequestContextRef.current = websiteRequestContext;
  const previousBackend = useRef(backendIdentity);

  useEffect(() => {
    if (previousBackend.current === backendIdentity) return;
    previousBackend.current = backendIdentity;
    setDraft((current) => current.website ? { ...current, website: "" } : current);
    setDraftErrors((current) => clearDraftError(current, "website"));
  }, [backendIdentity]);

  useEffect(() => {
    if (!isCreateOpen || !isConnected || (draft.kind !== "http" && draft.kind !== "https")) return;
    let cancelled = false;
    const isCurrent = () => !cancelled && websiteRequestContextRef.current === websiteRequestContext;
    setWebsiteOptions({ context: websiteContext, status: "loading", names: [] });

    const loadWebsites = async () => {
      const names: string[] = [];
      const cursors = new Set<string>();
      let cursor: string | undefined;
      try {
        do {
          const result = await window.sliver.listWebsites({
            ...(cursor ? { cursor } : {}),
            limit: WEBSITE_LIMITS.maxPageSize,
          });
          if (!isCurrent()) return;
          if (!result.ok || !result.value) {
            throw new Error(result.error || copy.unableListWebsites);
          }
          names.push(...result.value.items.map((site) => site.name));
          cursor = result.value.page.nextCursor;
          if (result.value.page.truncated && !cursor) {
            throw new Error(copy.incompleteWebsiteList);
          }
          if (cursor && cursors.has(cursor)) {
            throw new Error(copy.repeatedWebsitePage);
          }
          if (cursor) cursors.add(cursor);
        } while (cursor);

        const available = [...new Set(names)].sort((left, right) => left.localeCompare(right));
        if (!isCurrent()) return;
        setWebsiteOptions({ context: websiteContext, status: "ready", names: available });
        setDraft((current) => current.website && !available.includes(current.website)
          ? { ...current, website: "" }
          : current);
      } catch (error: unknown) {
        if (isCurrent()) {
          setWebsiteOptions({ context: websiteContext, status: "error", names: [], error: errorMessage(error) });
        }
      }
    };
    void loadWebsites();
    return () => { cancelled = true; };
  }, [isCreateOpen, isConnected, draft.kind, websiteContext, websiteRequestContext, copy]);

  const openListenerDialog = useCallback(() => {
    setDraft(createListenerDraft("mtls", profiles[0]?.name ?? ""));
    setDraftErrors({});
    setCertificatePair(null);
    setAddManagedFirewallRule(true);
    setFeedback(null);
    setIsCreateOpen(true);
  }, [profiles]);

  const requestStop = useCallback(async (job: JobSummary) => {
    setIsPreparingStop(true);
    setFeedback(null);
    try {
      const result = await window.sliver.prepareStopJob(job.id);
      if (!result.ok || !result.value) {
        setFeedback({ message: result.error ?? format(copy.unableReviewJob, { id: job.id }) });
        return;
      }
      setRemoveManagedFirewallRule(true);
      setConfirmation(result.value);
    } catch (error: unknown) {
      setFeedback({ message: errorMessage(error) });
    } finally {
      setIsPreparingStop(false);
    }
  }, [copy]);

  const requestStopAll = useCallback(async () => {
    setIsPreparingStop(true);
    setFeedback(null);
    try {
      const result = await window.sliver.prepareStopAllJobs();
      if (!result.ok || !result.value) {
        setFeedback({ message: result.error ?? copy.unableReviewJobs });
        return;
      }
      setRemoveManagedFirewallRule(true);
      setConfirmation(result.value);
    } catch (error: unknown) {
      setFeedback({ message: errorMessage(error) });
    } finally {
      setIsPreparingStop(false);
    }
  }, [copy]);

  const columns = useMemo<DataGridColumn<JobSummary>[]>(
    () => [
      {
        id: "id",
        header: copy.job,
        accessorKey: "id",
        allowsSorting: true,
        minWidth: 76,
        sortFn: (left, right) => left.id - right.id,
        cell: (job) => (
          <span className="font-mono text-xs font-medium tabular-nums text-foreground">#{job.id}</span>
        ),
      },
      {
        id: "name",
        header: copy.listener,
        accessorKey: "name",
        allowsSorting: true,
        isRowHeader: true,
        minWidth: 210,
        cell: (job) => (
          <div className="min-w-0 py-0.5">
            <p className="truncate text-sm font-medium text-foreground">{listenerName(job, copy)}</p>
            <p className="max-w-[360px] truncate text-xs text-muted">
              {job.description || copy.sliverListener}
            </p>
          </div>
        ),
      },
      {
        id: "protocol",
        header: copy.protocol,
        accessorKey: "protocol",
        allowsSorting: true,
        minWidth: 112,
        cell: (job) => {
          const protocol = normalizedJobProtocol(job);
          return (
            <Chip color={protocolColor(protocol)} size="sm" variant="soft">
              <Chip.Label>{protocolLabel(protocol, copy)}</Chip.Label>
            </Chip>
          );
        },
      },
      {
        id: "endpoint",
        header: copy.endpoint,
        minWidth: 150,
        cell: (job) => {
          const domains = nonBlankJobDomains(job);
          return (
            <div className="min-w-0 text-xs">
              {domains.length > 0 ? (
                <p className="max-w-[280px] truncate text-foreground" title={domains.join(", ")}>
                  {domains.join(", ")}
                </p>
              ) : (
                <p className="font-mono tabular-nums text-foreground">0.0.0.0:{job.port}</p>
              )}
              {domains.length > 0 && (
                <p className="font-mono tabular-nums text-muted">{format(copy.port, { port: job.port })}</p>
              )}
            </div>
          );
        },
      },
      {
        id: "profile",
        header: copy.stageProfile,
        accessorKey: "profileName",
        minWidth: 140,
        cell: (job) =>
          job.profileName ? (
            <span className="max-w-[220px] truncate font-mono text-xs text-foreground" title={job.profileName}>
              {job.profileName}
            </span>
          ) : (
            <span className="text-xs text-muted">—</span>
          ),
      },
      {
        id: "actions",
        header: <span className="sr-only">{copy.actions}</span>,
        align: "center",
        width: 72,
        minWidth: 72,
        maxWidth: 72,
        pinned: "end",
        cell: (job) => (
          <Tooltip delay={250}>
            <Button
              aria-label={format(copy.stopJobAria, { id: job.id })}
              isDisabled={isPreparingStop || isStopping}
              isIconOnly
              size="sm"
              variant="danger-soft"
              onPress={() => void requestStop(job)}
            >
              <FontAwesomeIcon aria-hidden icon={faStop} className="size-3" />
            </Button>
            <Tooltip.Content>{format(copy.stopJob, { id: job.id })}</Tooltip.Content>
          </Tooltip>
        ),
      },
    ],
    [isPreparingStop, isStopping, requestStop, copy],
  );

  const changeProtocol = useCallback(
    (kind: ListenerKind) => {
      setDraft((current) => ({
        ...createListenerDraft(kind, profiles[0]?.name ?? ""),
        host: current.host,
      }));
      setCertificatePair(null);
      setDraftErrors({});
    },
    [profiles],
  );

  const chooseCertificate = useCallback(async () => {
    setIsChoosingCertificate(true);
    setDraftErrors((current) => {
      const next = { ...current };
      delete next.certificateToken;
      return next;
    });
    try {
      const result = await window.sliver.chooseCertificatePair();
      if (!result.ok || !result.value) {
        setDraftErrors((current) => ({
          ...current,
          certificateToken: result.error ?? copy.unableLoadCertificatePair,
        }));
        return;
      }
      const selectedPair = result.value;
      setCertificatePair(selectedPair);
      setDraft((current) => ({ ...current, certificateToken: selectedPair.token }));
    } catch (error: unknown) {
      setDraftErrors((current) => ({ ...current, certificateToken: errorMessage(error) }));
    } finally {
      setIsChoosingCertificate(false);
    }
  }, [copy]);

  const startListener = useCallback(async () => {
    const errors = localizeDraftErrors(validateListenerDraft(draft), copy);
    if ((draft.kind === "http" || draft.kind === "https") && draft.website &&
        (visibleWebsiteOptions.status !== "ready" || !visibleWebsiteOptions.names.includes(draft.website))) {
      errors.website = copy.chooseStoredWebsite;
    }
    setDraftErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsStarting(true);
    try {
      const shouldAddManagedFirewallRule =
        snapshot.connection.managedServer !== null && addManagedFirewallRule;
      const result = await window.sliver.startListener({
        listener: listenerInputFromDraft(draft),
        addManagedFirewallRule: shouldAddManagedFirewallRule,
      });
      if (!result.ok) {
        setDraftErrors({ form: result.error ?? copy.serverDidNotStart });
        return;
      }

      const jobLabel = result.value ? format(copy.asJob, { id: result.value.job.id }) : "";
      const protocol = LISTENER_PROTOCOL_BY_KIND[draft.kind].shortLabel;
      setIsCreateOpen(false);
      setDraftErrors({});
      setCertificatePair(null);
      if (
        result.value?.firewall.status === "failed" ||
        result.value?.firewall.status === "outcome-unknown"
      ) {
        const reason = result.value.firewall.error ? ` ${result.value.firewall.error}` : "";
        const issue = result.value.firewall.status === "outcome-unknown"
          ? copy.firewallAddUnknown
          : copy.firewallAddFailed;
        setFeedback({
          message: format(copy.listenerStartedFirewallIssue, { protocol, job: jobLabel, issue, reason }),
        });
      } else {
        const firewallMessage = startFirewallSuccessMessage(result.value?.firewall.status, copy);
        setFeedback(null);
        toast.success(`${format(copy.listenerStarted, { protocol, job: jobLabel })}${firewallMessage}`, {
          timeout: OPERATIONS_SUCCESS_TOAST_TIMEOUT_MS,
        });
      }
    } catch (error: unknown) {
      setDraftErrors({ form: errorMessage(error) });
    } finally {
      setIsStarting(false);
    }
  }, [addManagedFirewallRule, draft, snapshot.connection.managedServer, visibleWebsiteOptions, copy]);

  const confirmStop = useCallback(async () => {
    if (!confirmation) return;
    setIsStopping(true);
    setFeedback(null);
    try {
      const shouldRemoveManagedFirewallRule =
        !confirmation.impact.stopsAll &&
        confirmation.impact.managedFirewall !== null &&
        removeManagedFirewallRule;
      const result = await window.sliver.executeStopPlan({
        token: confirmation.token,
        removeManagedFirewallRule: shouldRemoveManagedFirewallRule,
      });
      if (!result.ok) {
        setFeedback({ message: result.error ?? copy.unableStopJob });
        setConfirmation(null);
        return;
      }

      if (result.value.failedJobIds.length > 0) {
        const stopped = result.value.stoppedJobIds.map((jobId) => `#${jobId}`).join(", ");
        const failed = result.value.failedJobIds.map((jobId) => `#${jobId}`).join(", ");
        setConfirmation(null);
        setFeedback({
          message: stopped
            ? format(copy.partialStop, { stopped, failed })
            : format(copy.failedStop, { failed }),
        });
        return;
      }

      const stoppedMessage = confirmation.impact.stopsAll
        ? format(copy.jobsStopped, { count: new Intl.NumberFormat(language).format(confirmation.impact.jobs.length), unit: pluralUnit(language, confirmation.impact.jobs.length, copy.jobUnit, copy.jobsFewUnit, copy.jobsUnit) })
        : format(copy.jobStopped, { id: confirmation.impact.jobs[0]?.id ?? copy.unknown });
      setConfirmation(null);
      if (
        result.value?.firewall.status === "failed" ||
        result.value?.firewall.status === "outcome-unknown"
      ) {
        const reason = result.value.firewall.error ? ` ${result.value.firewall.error}` : "";
        const issue = result.value.firewall.status === "outcome-unknown"
          ? copy.firewallRemoveUnknown
          : copy.firewallRemoveFailed;
        setFeedback({
          message: format(copy.stoppedFirewallIssue, { stopped: stoppedMessage, issue, reason }),
        });
        return;
      }

      setFeedback(null);
      toast.success(
        `${stoppedMessage}${stopFirewallSuccessMessage(
          result.value?.firewall.status,
          shouldRemoveManagedFirewallRule,
          copy,
        )}`,
        { timeout: OPERATIONS_SUCCESS_TOAST_TIMEOUT_MS },
      );
    } catch (error: unknown) {
      setFeedback({ message: errorMessage(error) });
    } finally {
      setIsStopping(false);
    }
  }, [confirmation, removeManagedFirewallRule, copy]);

  const stopReview = confirmation ? (
    <div className="space-y-3 text-sm">
      <div className="rounded-xl border border-separator bg-default px-3 py-2.5">
        <p className="font-medium text-foreground">{confirmation.impact.backend.server}</p>
        <p className="mt-0.5 text-xs text-muted">
          {confirmation.impact.backend.operator} · {confirmation.impact.backend.configName} · {format(copy.connectionEpoch, { epoch: confirmation.impact.backend.epoch })}
        </p>
        <p className="mt-1 text-xs text-muted">
          {format(copy.sharedByWindows, { count: confirmation.impact.backend.sharedWindowCount, unit: confirmation.impact.backend.sharedWindowCount === 1 ? copy.appWindow : copy.appWindows })}
        </p>
      </div>
      <p className="leading-relaxed text-danger-soft-foreground">{copy.sharedListenersWarning}</p>
      <ScrollShadow className="max-h-52 rounded-xl border border-separator" hideScrollBar={false}>
        <ul className="divide-y divide-separator" aria-label={copy.jobsToStop}>
          {confirmation.impact.jobs.map((job) => (
            <li className="px-3 py-2.5" key={job.id}>
              <p className="font-medium text-foreground">
                {copy.job} #{job.id} · {protocolLabel(normalizedJobProtocol(job), copy)}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted">
                {job.description || listenerName(job, copy)} · {job.domains.filter(Boolean).join(", ") || copy.allInterfaces} · {format(copy.port, { port: job.port })}
              </p>
            </li>
          ))}
        </ul>
      </ScrollShadow>
      {!confirmation.impact.stopsAll && confirmation.impact.managedFirewall ? (
        <div className="rounded-xl border border-separator bg-default/40 px-1">
          <SwitchRow
            description={format(copy.removeFirewallDescription, { protocol: confirmation.impact.managedFirewall.protocol.toUpperCase(), port: confirmation.impact.managedFirewall.port, server: confirmation.impact.managedFirewall.server.name })}
            disabled={isStopping}
            label={copy.removeCloudFirewallRule}
            selected={removeManagedFirewallRule}
            onChange={setRemoveManagedFirewallRule}
          />
        </div>
      ) : null}
      <p className="text-xs leading-relaxed text-muted">
        {format(copy.stopPlanHint, { time: new Date(confirmation.expiresAt).toLocaleTimeString(language) })}
      </p>
    </div>
  ) : null;
  const stopTitle = confirmation?.impact.stopsAll ? copy.stopAllReviewed : copy.stopReviewed;
  const stopLabel = isStopping
    ? copy.stopping
    : confirmation?.impact.stopsAll
      ? format(copy.stopJobs, { count: new Intl.NumberFormat(language).format(confirmation.impact.jobs.length), unit: pluralUnit(language, confirmation.impact.jobs.length, copy.jobUnit, copy.jobsFewUnit, copy.jobsUnit) })
      : format(copy.stopJob, { id: confirmation?.impact.jobs[0]?.id ?? "" });

  const selectedProtocol = LISTENER_PROTOCOL_BY_KIND[draft.kind];
  const stream = snapshot.eventStream;
  return (
    <section className="page-stack">
      <header className="page-heading">
        <div className="min-w-0">
          <div className="eyebrow flex-wrap">
            <FontAwesomeIcon aria-hidden icon={faTowerBroadcast} /> {copy.operations}
          </div>
          <h1>{copy.jobsAndListeners}</h1>
          <p>
            {copy.pageDescription}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            isDisabled={!isConnected}
            size="sm"
            variant="primary"
            onPress={openListenerDialog}
          >
            <FontAwesomeIcon aria-hidden icon={faPlus} className="size-3" />
            {copy.newListener}
          </Button>
        </div>
      </header>

      {feedback && (
        <div
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-soft-foreground"
          role="alert"
        >
          <FontAwesomeIcon
            aria-hidden
            icon={faCircleExclamation}
            className="mt-0.5 size-3.5 shrink-0"
          />
          <p>{feedback.message}</p>
        </div>
      )}

      <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 overflow-hidden rounded-2xl border border-separator bg-surface">
          <div className="flex flex-col gap-3 border-b border-separator px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-soft-foreground">
                <FontAwesomeIcon aria-hidden icon={faTowerBroadcast} className="size-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">{copy.activeServerJobs}</h2>
                <p className="text-xs text-muted">
                  {format(copy.listenerCount, { count: new Intl.NumberFormat(language).format(jobs.length), unit: pluralUnit(language, jobs.length, copy.listenerUnit, copy.listenersFewUnit, copy.listenersUnit) })}
                </p>
              </div>
            </div>
            <Button
              isDisabled={!isConnected || jobs.length === 0 || isPreparingStop || isStopping}
              size="sm"
              variant="danger-soft"
              onPress={() => void requestStopAll()}
            >
              <FontAwesomeIcon aria-hidden icon={faStop} className="size-3" />
              {copy.stopAll}
            </Button>
          </div>

          <DataGrid
              aria-label={copy.activeSliverJobs}
              className="[--background:var(--surface)]"
              columns={columns}
              contentClassName="min-w-[780px]"
              data={jobs}
              defaultSortDescriptor={{ column: "id", direction: "ascending" }}
              getRowId={(job) => job.id}
              scrollContainerClassName="max-h-[620px] overflow-auto"
              variant="secondary"
              renderEmptyState={() => (
                <div className="flex min-h-72 flex-col items-center justify-center px-6 py-12 text-center">
                  <span className="mb-3 grid size-10 place-items-center rounded-xl bg-default text-muted">
                    <FontAwesomeIcon aria-hidden icon={faNetworkWired} className="size-4" />
                  </span>
                  <p className="text-sm font-medium text-foreground">{copy.noActiveJobs}</p>
                  <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted">
                    {copy.emptyJobsHint}
                  </p>
                  <Button
                    className="mt-4"
                    isDisabled={!isConnected}
                    size="sm"
                    variant="secondary"
                    onPress={openListenerDialog}
                  >
                    <FontAwesomeIcon aria-hidden icon={faPlus} className="size-3" />
                    {copy.startListener}
                  </Button>
                </div>
              )}
          />
        </div>

        <aside className="min-w-0 self-start overflow-hidden rounded-2xl border border-separator bg-surface xl:sticky xl:top-0">
          <div className="flex items-center justify-between gap-3 border-b border-separator px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-default text-muted">
                <FontAwesomeIcon aria-hidden icon={faClockRotateLeft} className="size-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">{copy.recentEvents}</h2>
                <p className="truncate text-xs text-muted">{copy.liveGrpcEvents}</p>
              </div>
            </div>
            <Chip color={streamColor(stream?.status)} size="sm" variant="soft">
              <Chip.Label>{streamLabel(stream?.status, copy)}</Chip.Label>
            </Chip>
          </div>

          {stream?.error && (
            <div className="border-b border-separator bg-warning-soft px-4 py-2.5 text-xs text-warning-soft-foreground">
              <p className="font-medium">
                {format(copy.reconnectAttempt, { count: stream.attempt > 0 ? stream.attempt : 1 })}
              </p>
              <p className="mt-0.5 line-clamp-2 opacity-80">{stream.error}</p>
            </div>
          )}

          <ScrollShadow className="max-h-[560px] min-h-72" hideScrollBar={false} size={28}>
            {recentEvents.length > 0 ? (
              <ol aria-live="polite" aria-relevant="additions" className="divide-y divide-separator">
                {recentEvents.map((event) => (
                  <EventRow event={event} key={event.id} />
                ))}
              </ol>
            ) : (
              <div className="flex min-h-72 flex-col items-center justify-center px-6 text-center">
                <span className="mb-3 grid size-10 place-items-center rounded-xl bg-default text-muted">
                  <FontAwesomeIcon aria-hidden icon={faBolt} className="size-4" />
                </span>
                <p className="text-sm font-medium text-foreground">{copy.waitingForActivity}</p>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted">
                  {copy.emptyEventsHint}
                </p>
              </div>
            )}
          </ScrollShadow>
        </aside>
      </div>

      <Modal.Backdrop
        isDismissable={!isStarting}
        isKeyboardDismissDisabled={isStarting}
        isOpen={isCreateOpen}
        variant="blur"
        onOpenChange={(isOpen) => {
          if (!isStarting) setIsCreateOpen(isOpen);
        }}
      >
        <Modal.Container placement="center" scroll="inside" size="lg">
          <Modal.Dialog className="sm:max-w-[760px]">
            <Modal.CloseTrigger isDisabled={isStarting} />
            <Modal.Header className="flex-row items-start pr-10">
              <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
                <FontAwesomeIcon aria-hidden icon={PROTOCOL_ICONS[draft.kind]} className="size-4" />
              </Modal.Icon>
              <div className="min-w-0 flex-1">
                <Modal.Heading>{copy.startAListener}</Modal.Heading>
                <p className="mt-0.5 text-xs font-normal leading-relaxed text-muted">
                  {protocolDescription(selectedProtocol.id, copy)}
                </p>
              </div>
            </Modal.Header>

            <Modal.Body className="flex flex-col gap-5">
              {draftErrors.form && (
                <div className="flex gap-2 rounded-xl border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-soft-foreground" role="alert">
                  <FontAwesomeIcon aria-hidden icon={faCircleExclamation} className="mt-0.5 size-3.5 shrink-0" />
                  <p>{draftErrors.form}</p>
                </div>
              )}

              <Select
                fullWidth
                value={draft.kind}
                variant="secondary"
                onChange={(value) => {
                  if (isListenerKind(value)) changeProtocol(value);
                }}
              >
                <Label>{copy.protocol}</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {LISTENER_PROTOCOLS.map((protocol) => (
                      <ListBox.Item id={protocol.id} key={protocol.id} textValue={protocolName(protocol.id, copy)}>
                        <span className="flex items-center gap-2">
                          <FontAwesomeIcon aria-hidden icon={PROTOCOL_ICONS[protocol.id]} className="size-3.5 text-muted" />
                          <span>{protocolName(protocol.id, copy)}</span>
                        </span>
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>

              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
                <TextControl
                  error={draftErrors.host}
                  label={copy.bindHost}
                  placeholder="0.0.0.0"
                  value={draft.host}
                  onChange={(host) => setDraft((current) => ({ ...current, host }))}
                />
                <NumberControl
                  error={draftErrors.port}
                  label={copy.listenerPort}
                  maxValue={65_535}
                  minValue={1}
                  value={draft.port}
                  onChange={(port) => {
                    setDraft((current) => ({ ...current, port }));
                    setDraftErrors((current) => clearDraftError(current, "port"));
                  }}
                />
              </div>

              {snapshot.connection.managedServer ? (
                <div className="rounded-xl border border-separator bg-default/40 px-1">
                  <SwitchRow
                    description={format(copy.addFirewallDescription, { protocol: listenerFirewallProtocol(draft.kind), port: draft.port, server: snapshot.connection.managedServer.name })}
                    disabled={isStarting}
                    icon={snapshot.connection.managedServer.provider === "aws" ? faAmazon : faMicrosoft}
                    label={copy.addCloudFirewallRule}
                    selected={addManagedFirewallRule}
                    onChange={setAddManagedFirewallRule}
                  />
                </div>
              ) : null}

              <ProtocolFields
                copy={copy}
                certificatePair={certificatePair}
                draft={draft}
                errors={draftErrors}
                isChoosingCertificate={isChoosingCertificate}
                profiles={profiles.map((profile) => profile.name)}
                setDraft={setDraft}
                websiteOptions={visibleWebsiteOptions}
                onChooseCertificate={() => void chooseCertificate()}
                onRetryWebsites={() => setWebsiteReload((current) => current + 1)}
              />
            </Modal.Body>

            <Modal.Footer className="items-center justify-between gap-3">
              {draft.kind === "stage" ? (
                <p className="hidden text-xs text-muted sm:block">
                  {copy.stageGenerationHint}
                </p>
              ) : null}
              <div className="ml-auto flex items-center gap-2">
                <Button
                  isDisabled={isStarting}
                  size="sm"
                  variant="tertiary"
                  onPress={() => setIsCreateOpen(false)}
                >
                  {copy.cancel}
                </Button>
                <Button
                  isDisabled={!isConnected || isStarting}
                  size="sm"
                  variant="primary"
                  onPress={() => void startListener()}
                >
                  <FontAwesomeIcon
                    aria-hidden
                    icon={isStarting ? faCircleNotch : faTowerBroadcast}
                    className={`size-3 ${isStarting ? "animate-spin" : ""}`}
                  />
                  {isStarting ? copy.starting : copy.startListener}
                </Button>
              </div>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {eva ? (
        <EvaAlertDialog
          isOpen={confirmation !== null}
          isPending={isStopping}
          variant="emergency"
          backdropClassName="eu-dialog-backdrop--stop"
          title={stopTitle}
          description={copy.sharedListenersWarning}
          body={stopReview}
          cancelLabel={copy.cancel}
          confirmLabel={stopLabel}
          onCancel={() => setConfirmation(null)}
          onConfirm={() => void confirmStop()}
        />
      ) : (
        <AlertDialog.Backdrop
          isOpen={confirmation !== null}
          onOpenChange={(isOpen) => {
            if (!isOpen && !isStopping) setConfirmation(null);
          }}
        >
          <AlertDialog.Container placement="center" size="sm">
            <AlertDialog.Dialog className="sm:max-w-[420px]">
              <AlertDialog.Header>
                <AlertDialog.Icon status="danger">
                  <FontAwesomeIcon aria-hidden icon={faStop} className="size-4" />
                </AlertDialog.Icon>
                <AlertDialog.Heading>
                  {stopTitle}
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body>
                {stopReview}
              </AlertDialog.Body>
              <AlertDialog.Footer>
                <Button
                  isDisabled={isStopping}
                  size="sm"
                  variant="tertiary"
                  onPress={() => setConfirmation(null)}
                >
                  {copy.cancel}
                </Button>
                <Button
                  isDisabled={isStopping}
                  size="sm"
                  variant="danger"
                  onPress={() => void confirmStop()}
                >
                  <FontAwesomeIcon
                    aria-hidden
                    icon={isStopping ? faCircleNotch : faStop}
                    className={`size-3 ${isStopping ? "animate-spin" : ""}`}
                  />
                  {stopLabel}
                </Button>
              </AlertDialog.Footer>
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      )}
    </section>
  );
}

interface ProtocolFieldsProps {
  copy: OperationsCopy;
  certificatePair: CertificatePairSelection | null;
  draft: ListenerDraft;
  errors: ListenerDraftErrors;
  isChoosingCertificate: boolean;
  profiles: string[];
  setDraft: React.Dispatch<React.SetStateAction<ListenerDraft>>;
  websiteOptions: WebsiteOptions;
  onChooseCertificate: () => void;
  onRetryWebsites: () => void;
}

function ProtocolFields({
  copy,
  certificatePair,
  draft,
  errors,
  isChoosingCertificate,
  profiles,
  setDraft,
  websiteOptions,
  onChooseCertificate,
  onRetryWebsites,
}: ProtocolFieldsProps): ReactNode {
  switch (draft.kind) {
    case "mtls":
      return null;

    case "wireguard":
      return (
        <div className="space-y-4">
          <SectionLabel icon={faSatelliteDish} title={copy.wireguardChannels} />
          <div className="grid gap-4 sm:grid-cols-3">
            <TextControl
              error={errors.tunnelIp}
              label={copy.tunnelIp}
              placeholder="100.64.0.1"
              value={draft.tunnelIp}
              onChange={(tunnelIp) => setDraft((current) => ({ ...current, tunnelIp }))}
            />
            <NumberControl
              error={errors.tcpCommsPort}
              label={copy.tcpCommsPort}
              maxValue={65_535}
              minValue={1}
              value={draft.tcpCommsPort}
              onChange={(tcpCommsPort) => setDraft((current) => ({ ...current, tcpCommsPort }))}
            />
            <NumberControl
              error={errors.keyExchangePort}
              label={copy.keyExchangePort}
              maxValue={65_535}
              minValue={1}
              value={draft.keyExchangePort}
              onChange={(keyExchangePort) => setDraft((current) => ({ ...current, keyExchangePort }))}
            />
          </div>
        </div>
      );

    case "dns":
      return (
        <div className="space-y-4">
          <SectionLabel icon={faGlobe} title={copy.dnsTransport} />
          <TextControl
            description={copy.domainsDescription}
            error={errors.domains}
            label={copy.authoritativeDomains}
            placeholder="c2.example.com, fallback.example.net"
            value={draft.domains}
            onChange={(domains) => setDraft((current) => ({ ...current, domains }))}
          />
          <SwitchRow
            description={copy.dnsCanariesDescription}
            selected={draft.canaries}
            label={copy.dnsCanaries}
            onChange={(canaries) => setDraft((current) => ({ ...current, canaries }))}
          />
        </div>
      );

    case "http":
    case "https":
      return (
        <div className="space-y-4">
          <SectionLabel icon={draft.kind === "https" ? faLock : faWaveSquare} title={copy.httpTransport} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextControl
              description={draft.kind === "https" && draft.acme ? copy.requiredForAcme : undefined}
              error={errors.domain}
              label={copy.domain}
              placeholder="c2.example.com"
              value={draft.domain}
              onChange={(domain) => setDraft((current) => ({ ...current, domain }))}
            />
            <div className="min-w-0">
              <Select
                fullWidth
                isDisabled={websiteOptions.status === "loading"}
                isInvalid={Boolean(errors.website)}
                value={draft.website ? `${WEBSITE_OPTION_PREFIX}${draft.website}` : NO_WEBSITE_OPTION}
                variant="secondary"
                onChange={(value) => {
                  if (value === NO_WEBSITE_OPTION || value === null) {
                    setDraft((current) => ({ ...current, website: "" }));
                  } else if (typeof value === "string" && value.startsWith(WEBSITE_OPTION_PREFIX)) {
                    const website = value.slice(WEBSITE_OPTION_PREFIX.length);
                    if (websiteOptions.names.includes(website)) {
                      setDraft((current) => ({ ...current, website }));
                    }
                  }
                }}
              >
                <Label>{copy.websiteProfile}</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Description>
                  {websiteOptions.status === "loading"
                    ? copy.loadingWebsites
                    : websiteOptions.status === "error"
                      ? copy.unableLoadWebsites
                      : websiteOptions.names.length === 0
                        ? copy.noWebsitesStored
                        : copy.chooseWebsiteOrNone}
                </Description>
                {errors.website && <FieldError>{errors.website}</FieldError>}
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item id={NO_WEBSITE_OPTION} textValue={copy.noWebsite}>
                      {copy.noWebsite}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                    {websiteOptions.names.map((website) => (
                      <ListBox.Item id={`${WEBSITE_OPTION_PREFIX}${website}`} key={website} textValue={website}>
                        <span className="font-mono text-xs">{website}</span>
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
              {websiteOptions.status === "error" && (
                <div className="mt-1 flex items-center gap-2">
                  <p className="min-w-0 flex-1 text-xs text-danger" role="alert">
                    {websiteOptions.error || copy.unableListWebsites}
                  </p>
                  <Button size="sm" variant="tertiary" onPress={onRetryWebsites}>
                    {copy.retryWebsiteList}
                  </Button>
                </div>
              )}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberControl
              description={copy.maxServerWait}
              error={errors.longPollTimeoutSeconds}
              label={copy.longPollTimeout}
              minValue={0}
              value={draft.longPollTimeoutSeconds}
              onChange={(longPollTimeoutSeconds) =>
                setDraft((current) => ({ ...current, longPollTimeoutSeconds }))
              }
            />
            <NumberControl
              description={copy.longPollJitterDescription}
              error={errors.longPollJitterSeconds}
              label={copy.longPollJitter}
              minValue={0}
              value={draft.longPollJitterSeconds}
              onChange={(longPollJitterSeconds) =>
                setDraft((current) => ({ ...current, longPollJitterSeconds }))
              }
            />
          </div>
          {draft.kind === "https" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <SwitchRow
                description={copy.acmeDescription}
                selected={draft.acme}
                label={copy.acmeCertificate}
                onChange={(acme) => {
                  setDraft((current) => ({
                    ...current,
                    acme,
                    certificateToken: acme ? "" : current.certificateToken,
                  }));
                }}
              />
              <SwitchRow
                description={copy.randomizeJarmDescription}
                selected={draft.randomizeJarm}
                label={copy.randomizeJarm}
                onChange={(randomizeJarm) =>
                  setDraft((current) => ({ ...current, randomizeJarm }))
                }
              />
            </div>
          )}
          {draft.kind === "https" && (
            <div className="rounded-xl border border-separator bg-default p-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-muted">
                    <FontAwesomeIcon aria-hidden icon={faCertificate} className="size-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">{copy.customCertificatePair}</p>
                    <p className="truncate text-xs text-muted">
                      {certificatePair
                        ? `${certificatePair.certificateName} · ${certificatePair.keyName}`
                        : draft.acme
                          ? copy.disabledWithAcme
                          : copy.optionalPemPair}
                    </p>
                  </div>
                </div>
                <Button
                  isDisabled={draft.acme || isChoosingCertificate}
                  size="sm"
                  variant="secondary"
                  onPress={onChooseCertificate}
                >
                  <FontAwesomeIcon
                    aria-hidden
                    icon={isChoosingCertificate ? faCircleNotch : faCertificate}
                    className={`size-3 ${isChoosingCertificate ? "animate-spin" : ""}`}
                  />
                  {certificatePair ? copy.replacePair : copy.choosePair}
                </Button>
              </div>
              {errors.certificateToken && (
                <p className="mt-2 text-xs text-danger" role="alert">{errors.certificateToken}</p>
              )}
            </div>
          )}
        </div>
      );

    case "stage":
      return (
        <div className="space-y-4">
          <SectionLabel icon={faNetworkWired} title={copy.stagePayload} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              fullWidth
              isDisabled={profiles.length === 0}
              isInvalid={Boolean(errors.profileName)}
              placeholder={profiles.length > 0 ? copy.chooseProfile : copy.noProfilesAvailable}
              value={draft.profileName || null}
              variant="secondary"
              onChange={(value) => {
                if (value === null) {
                  setDraft((current) => ({ ...current, profileName: "" }));
                } else if (typeof value === "string" && profiles.includes(value)) {
                  setDraft((current) => ({ ...current, profileName: value }));
                }
              }}
            >
              <Label>{copy.implantProfile}</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Description>{copy.profileGeneratedDescription}</Description>
              <Select.Popover>
                <ListBox>
                  {profiles.map((profile) => (
                    <ListBox.Item id={profile} key={profile} textValue={profile}>
                      <span className="font-mono text-xs">{profile}</span>
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
            <Select
              fullWidth
              value={draft.compression}
              variant="secondary"
              onChange={(value) => {
                if (isStageCompression(value)) {
                  setDraft((current) => ({ ...current, compression: value }));
                }
              }}
            >
              <Label>{copy.compression}</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Description>{copy.beforeEncryption}</Description>
              <Select.Popover>
                <ListBox>
                  {STAGE_COMPRESSION_OPTIONS.map((option) => (
                    <ListBox.Item id={option.id} key={option.id} textValue={compressionLabel(option.id, copy)}>
                      {compressionLabel(option.id, copy)}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </div>
          {errors.profileName && <p className="-mt-2 text-xs text-danger" role="alert">{errors.profileName}</p>}
          <div className="rounded-xl border border-separator bg-default p-3">
            <div className="mb-3 flex items-center gap-2">
              <FontAwesomeIcon aria-hidden icon={faKey} className="size-3.5 text-muted" />
              <div>
                <p className="text-xs font-medium text-foreground">{copy.optionalStageEncryption}</p>
                <p className="text-xs text-muted">{copy.aesOrRc4}</p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextControl
                autoComplete="off"
                error={errors.aesKey}
                label={copy.aesKey}
                placeholder={copy.aesKeyPlaceholder}
                type="password"
                value={draft.aesKey}
                onChange={(aesKey) => setDraft((current) => ({ ...current, aesKey }))}
              />
              <TextControl
                autoComplete="off"
                description={copy.emptyIvDescription}
                error={errors.aesIv}
                label={copy.aesIv}
                placeholder={copy.optionalIvPlaceholder}
                type="password"
                value={draft.aesIv}
                onChange={(aesIv) => setDraft((current) => ({ ...current, aesIv }))}
              />
            </div>
            <div className="mt-4">
              <TextControl
                autoComplete="off"
                error={errors.rc4Key}
                label={copy.rc4Key}
                placeholder={copy.rc4KeyPlaceholder}
                type="password"
                value={draft.rc4Key}
                onChange={(rc4Key) => setDraft((current) => ({ ...current, rc4Key }))}
              />
            </div>
          </div>
        </div>
      );
  }
}

interface TextControlProps {
  autoComplete?: string | undefined;
  description?: string | undefined;
  error?: string | undefined;
  label: string;
  placeholder?: string | undefined;
  type?: "password" | "text" | undefined;
  value: string;
  onChange: (value: string) => void;
}

function TextControl({
  autoComplete,
  description,
  error,
  label,
  placeholder,
  type = "text",
  value,
  onChange,
}: TextControlProps): React.JSX.Element {
  return (
    <TextField
      fullWidth
      isInvalid={Boolean(error)}
      value={value}
      variant="secondary"
      onChange={onChange}
    >
      <Label>{label}</Label>
      <Input
        {...(autoComplete ? { autoComplete } : {})}
        {...(placeholder ? { placeholder } : {})}
        type={type}
      />
      {description && <Description>{description}</Description>}
      {error && <FieldError>{error}</FieldError>}
    </TextField>
  );
}

interface NumberControlProps {
  description?: string | undefined;
  error?: string | undefined;
  label: string;
  maxValue?: number | undefined;
  minValue: number;
  value: number;
  onChange: (value: number) => void;
}

function NumberControl({
  description,
  error,
  label,
  maxValue,
  minValue,
  value,
  onChange,
}: NumberControlProps): React.JSX.Element {
  return (
    <NumberField
      commitBehavior="validate"
      fullWidth
      formatOptions={{ useGrouping: false }}
      isRequired
      {...(error ? { isInvalid: true } : {})}
      {...(maxValue === undefined ? {} : { maxValue })}
      minValue={minValue}
      step={1}
      value={value}
      variant="secondary"
      onChange={(nextValue) => onChange(Number.isFinite(nextValue) ? nextValue : 0)}
    >
      <Label>{label}</Label>
      <NumberField.Group className="grid-cols-1">
        <NumberField.Input />
      </NumberField.Group>
      {description && <Description>{description}</Description>}
      {error && <FieldError>{error}</FieldError>}
    </NumberField>
  );
}

function SectionLabel({ icon, title }: { icon: typeof faServer; title: string }): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <FontAwesomeIcon aria-hidden icon={icon} className="size-3.5 text-muted" />
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{title}</p>
    </div>
  );
}

function EventRow({ event }: { event: RecentEventSummary }): React.JSX.Element {
  const language = useApplicationLanguage();
  const tone = eventTone(event);
  return (
    <li className="flex gap-3 px-4 py-3">
      <span
        className={`mt-1 grid size-6 shrink-0 place-items-center rounded-full ${
          tone === "danger"
            ? "bg-danger-soft text-danger-soft-foreground"
            : tone === "success"
              ? "bg-success-soft text-success-soft-foreground"
              : "bg-default text-muted"
        }`}
      >
        <FontAwesomeIcon
          aria-hidden
          icon={tone === "danger" ? faCircleExclamation : tone === "success" ? faCircleCheck : faBolt}
          className="size-2.5"
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate text-xs font-medium text-foreground" title={event.type}>
            {formatEventType(event.type)}
          </p>
          <time className="shrink-0 font-mono text-[10px] tabular-nums text-muted" dateTime={event.at}>
            {formatEventTime(event.at, language)}
          </time>
        </div>
        <p className="mt-1 break-words text-xs leading-relaxed text-muted">{event.message}</p>
      </div>
    </li>
  );
}

function listenerName(job: JobSummary, copy: OperationsCopy): string {
  const name = job.name.trim();
  if (name && !/^job$/i.test(name)) return name;
  return `${protocolLabel(normalizedJobProtocol(job), copy)} ${copy.listener.toLowerCase()}`;
}

function protocolLabel(protocol: string, copy: OperationsCopy): string {
  const labels: Record<string, string> = {
    dns: "DNS",
    http: "HTTP",
    https: "HTTPS",
    mtls: "mTLS",
    stage: copy.tcpStage,
    wireguard: "WireGuard",
  };
  return labels[protocol] ?? protocol.toUpperCase();
}

function protocolColor(protocol: string): "accent" | "default" | "success" | "warning" {
  if (protocol === "https" || protocol === "mtls") return "success";
  if (protocol === "dns" || protocol === "wireguard") return "accent";
  if (protocol === "stage") return "warning";
  return "default";
}

function listenerFirewallProtocol(kind: ListenerKind): "TCP" | "UDP" {
  return kind === "dns" || kind === "wireguard" ? "UDP" : "TCP";
}

function startFirewallSuccessMessage(status: string | undefined, copy: OperationsCopy): string {
  if (status === "applied") return copy.firewallAdded;
  if (status === "already-covered") return copy.firewallAlreadyCovered;
  return "";
}

function stopFirewallSuccessMessage(status: string | undefined, removalRequested: boolean, copy: OperationsCopy): string {
  if (status === "removed") return copy.firewallRemoved;
  if (status === "not-found") return copy.firewallNotFound;
  if (status === "retained" && removalRequested) {
    return copy.firewallRetained;
  }
  return "";
}

function isUsableConnection(status: ConnectionStatus): boolean {
  return status === "connected" || status === "degraded" || status === "reconnecting";
}

function streamColor(
  status: SliverSnapshot["eventStream"]["status"] | undefined,
): "danger" | "default" | "success" | "warning" {
  if (status === "connected") return "success";
  if (status === "connecting" || status === "retrying") return "warning";
  if (status === "stopped") return "default";
  return "danger";
}

function streamLabel(status: SliverSnapshot["eventStream"]["status"] | undefined, copy: OperationsCopy): string {
  if (status === "connected") return copy.live;
  if (status === "connecting") return copy.connecting;
  if (status === "retrying") return copy.retrying;
  return copy.offline;
}

function eventTone(event: RecentEventSummary): "danger" | "default" | "success" {
  if (event.isError || /error|failed|stopped|killed/i.test(event.type)) return "danger";
  if (/started|connected|opened|joined/i.test(event.type)) return "success";
  return "default";
}

function formatEventType(type: string): string {
  return type
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatEventTime(value: string, language: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(language, {
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).format(date);
}

function protocolName(kind: ListenerKind, copy: OperationsCopy): string {
  return kind === "mtls" ? copy.mutualTls : kind === "stage" ? copy.tcpStage : LISTENER_PROTOCOL_BY_KIND[kind].label;
}

function protocolDescription(kind: ListenerKind, copy: OperationsCopy): string {
  return ({ mtls: copy.mtlsDescription, wireguard: copy.wireguardDescription, dns: copy.dnsDescription,
    http: copy.httpDescription, https: copy.httpsDescription, stage: copy.stageDescription })[kind];
}

function compressionLabel(id: typeof STAGE_COMPRESSION_OPTIONS[number]["id"], copy: OperationsCopy): string {
  return id === "none" ? copy.none : id === "deflate" ? copy.deflateLevel9 : STAGE_COMPRESSION_OPTIONS.find((option) => option.id === id)?.label ?? id;
}

function localizeDraftErrors(errors: ListenerDraftErrors, copy: OperationsCopy): ListenerDraftErrors {
  const translations: Record<string, string> = {
    "Enter a valid bind host or address.": copy.validBindHost,
    "Use a whole number from 1 to 65535.": copy.validPort,
    "Enter an IPv4 tunnel address, such as 100.64.0.1.": copy.validTunnelIp,
    "Key exchange and TCP comms need different ports.": copy.distinctWireguardPorts,
    "Add at least one authoritative domain.": copy.authoritativeDomainRequired,
    "Use comma-separated DNS names, for example corp.example.com.": copy.validDnsNames,
    "Enter a valid domain name or leave this empty.": copy.validOptionalDomain,
    "Use a non-negative whole number.": copy.nonNegativeWholeNumber,
    "ACME requires a domain name.": copy.acmeRequiresDomain,
    "Choose ACME or a certificate pair, not both.": copy.acmeOrCertificate,
    "Choose an implant profile for the stage payload.": copy.stageProfileRequired,
    "AES and RC4 encryption cannot be enabled together.": copy.aesRc4Conflict,
    "AES key must be exactly 16 or 32 UTF-8 bytes.": copy.validAesKey,
    "An AES IV requires an AES key.": copy.aesIvRequiresKey,
    "AES IV must be exactly 16 UTF-8 bytes.": copy.validAesIv,
    "RC4 key must be between 1 and 256 UTF-8 bytes.": copy.validRc4Key,
  };
  return Object.fromEntries(Object.entries(errors).map(([key, value]) => [key, value ? translations[value] ?? value : value])) as ListenerDraftErrors;
}

function clearDraftError(
  errors: ListenerDraftErrors,
  field: keyof ListenerDraftErrors,
): ListenerDraftErrors {
  if (!errors[field]) return errors;
  const next = { ...errors };
  delete next[field];
  return next;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default OperationsPage;
