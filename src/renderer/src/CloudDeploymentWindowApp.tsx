import { faAmazon, faMicrosoft } from "@fortawesome/free-brands-svg-icons";
import {
  faArrowLeft,
  faArrowsRotate,
  faCheck,
  faCircleInfo,
  faChevronDown,
  faCloudArrowUp,
  faCopy,
  faEllipsisVertical,
  faKey,
  faMicrochip,
  faNetworkWired,
  faPen,
  faPlay,
  faPlus,
  faRotate,
  faServer,
  faShieldHalved,
  faStop,
  faTerminal,
  faTrash,
  faTriangleExclamation,
  faUserPlus,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  Alert,
  AlertDialog,
  Button,
  ButtonGroup,
  Card,
  Chip,
  Description,
  Dropdown,
  FieldError,
  Input,
  Label,
  ListBox,
  Modal,
  ProgressBar,
  ScrollShadow,
  Select,
  Separator,
  Sheet,
  Skeleton,
  Spinner,
  Switch,
  Tabs,
  TextArea,
  TextField,
  Tooltip,
  toast,
} from "./eva/controls";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { EmptyState } from "./eva/empty-state";
import { NativeSelect } from "@heroui-pro/react/native-select";
import { Stepper } from "@heroui-pro/react/stepper";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isApplicationLanguage } from "../../shared/application-settings-contracts";

import {
  AZURE_FIREWALL_RULE_MAX_VALUES,
  AZURE_SSH_PORT,
  AWS_SUPPORTED_INSTANCE_TYPES,
  isAwsRegion,
  isAzureSshUsername,
  type AwsCloudDeploymentRecord,
  type AwsCliProfileSummary,
  type AwsFirewallPeerType,
  type AwsFirewallRule,
  type AwsFirewallDirection,
  type AwsFirewallRuleSpec,
  type AwsFirewallSnapshot,
  type AzureCliAccountSummary,
  type AzureCloudDeploymentRecord,
  type AzureFirewallAccess,
  type AzureFirewallDirection,
  type AzureFirewallProtocol,
  type AzureFirewallRule,
  type AzureFirewallRuleSpec,
  type AzureFirewallSnapshot,
  type CloudCredentialSummary,
  type CloudDeploymentRecord,
  type CloudDependentDeploymentRecord,
  type CloudDeploymentStatus,
  type CloudProvider,
  type CreateCloudCredentialInput,
  type CreateCloudDeploymentInput,
  type CreateAwsCrackstationDeploymentInput,
  type CreateAwsAlbRedirectorDeploymentInput,
  type RenameCloudDeploymentInput,
} from "../../shared/cloud-deployment-contracts";
import type { AwsAlbRedirectorOptions, AwsCrackstationOptions, AwsDeploymentOptions, AzureDeploymentOptions } from "../../shared/cloud-provider-inventory";
import type { SshHostKeyReview } from "../../shared/ssh-contracts";
import type {
  AwsLoginProgress,
  CloudCredentialTestResult,
  CloudDeploymentAPI,
  CloudDeploymentChangeScope,
  CloudDeploymentNavigationRequest,
  CloudDeploymentSnapshot,
  CloudProvisioningTranscript,
  CloudOperatorPermission,
  CurrentEgressIpv4,
  DestroyCloudDeploymentPlan,
  SshPrivateKeySelection,
} from "../../shared/cloud-deployment-ipc";
import {
  firewallIpv4Accent,
  ipv4CidrContainsAddress,
  ipv4RangeContainsAddress,
  isAnyIpv4Cidr,
  type FirewallIpv4Accent,
} from "../../shared/ipv4-cidr";
import { CloudProvisioningTerminal } from "./components/CloudProvisioningTerminal";
import { AnsiTerminalText } from "./components/AnsiTerminalText";
import { AuxiliaryWindowFrame } from "./components/AuxiliaryWindowFrame";
import { RenameCloudDeploymentModal } from "./components/RenameCloudDeploymentModal";
import { CloudDnsPanel } from "./components/CloudDnsPanel";
import { DeploymentDestinationHeading } from "./components/DeploymentDestinationHeading";
import { ManagedSoftwarePanel } from "./components/ManagedSoftwarePanel";
import { useCloudDnsZoneCount } from "./components/useCloudDnsZoneCount";
import { useApplicationLanguage } from "./i18n/ApplicationLocaleProvider";
import { useCloudDeploymentTopText } from "./i18n/cloud-deployment-top-copy";
import { isCloudDeploymentMiddlePhrase, useCloudDeploymentMiddleText } from "./i18n/cloud-deployment-middle-copy";
import { cloudDeploymentTailText, isCloudDeploymentTailPhrase, useCloudDeploymentTailText, type CloudDeploymentTailPhrase } from "./i18n/cloud-deployment-tail-copy";
import { isCloudCredentialPhrase, useCloudCredentialText } from "./i18n/cloud-credential-copy";

type FeedbackTone = "danger" | "success" | "warning" | "info";
type CloudDetailsTab = "information" | "software" | "firewall";

interface Feedback {
  readonly tone: FeedbackTone;
  readonly title: string;
  readonly detail: string;
}

interface RefreshFailure {
  readonly scope: CloudDeploymentChangeScope;
  readonly message: string;
}

type CloudDeploymentActionRequest = Extract<CloudDeploymentNavigationRequest, { readonly view: "deployments" }>;
type CloudDeploymentCardAction = Exclude<CloudDeploymentActionRequest["action"], "ssh"> | "reboot" | "operator";

interface ActiveCloudDeploymentCardAction {
  readonly deploymentId: string;
  readonly action: CloudDeploymentCardAction;
}

interface OperatorMutationLock {
  readonly mutationState: "unknown" | "created";
  readonly error: string;
  readonly operatorName: string;
  readonly publicIp: string;
  readonly port: string;
  readonly permissions: CloudOperatorPermission;
}

const FEEDBACK_TOAST_TIMEOUT_MS = 30_000;
const CLOUD_PROVIDER_POLL_INTERVAL_MS = 30_000;
const OPERATOR_NAME_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;
const OPERATOR_PERMISSION_OPTIONS = Object.freeze([
  { value: "all" },
  { value: "builder" },
  { value: "crackstation" },
] as const satisfies readonly { readonly value: CloudOperatorPermission }[]);

type EgressIpv4Detection =
  | { readonly status: "loading" }
  | { readonly status: "success"; readonly cidr: string }
  | { readonly status: "failed"; readonly error: string };

type CurrentEgressIpv4Lookup =
  | { readonly status: "loading" }
  | { readonly status: "success"; readonly value: CurrentEgressIpv4 }
  | { readonly status: "failed" };

interface AwsDeploymentDraft {
  readonly imageMode: "catalog" | "manual";
  readonly imageId: string;
  readonly manualImageId: string;
  readonly instanceType: string;
  readonly networkMode: "existing" | "managed";
  readonly subnetId: string;
  readonly vpcId: string;
  readonly managedVpcCidr: string;
  readonly managedSubnetCidr: string;
  readonly sshKeyMode: "managed" | "existing";
  readonly existingKeyPairName: string;
  readonly sshUsername: string;
  readonly volumeSizeGiB: string;
}

interface AzureDeploymentDraft {
  readonly imageReference: string;
  readonly vmSize: string;
  readonly networkMode: "existing" | "managed";
  readonly vnetId: string;
  readonly subnetId: string;
  readonly managedVnetCidr: string;
  readonly managedSubnetCidr: string;
  readonly sshUsername: string;
  readonly osDiskSizeGiB: string;
}

type AwsFirewallPresetId =
  | "ssh"
  | "http"
  | "https"
  | "rdp"
  | "custom-tcp"
  | "custom-udp"
  | "all-traffic"
  | "all-icmp-ipv4"
  | "custom-icmp-ipv4"
  | "all-icmp-ipv6"
  | "custom-icmp-ipv6"
  | "custom-protocol";

interface AwsFirewallRuleDraft {
  readonly direction: AwsFirewallDirection;
  readonly preset: AwsFirewallPresetId;
  readonly protocol: string;
  readonly fromPort: string;
  readonly toPort: string;
  readonly peerType: AwsFirewallPeerType;
  readonly peer: string;
  readonly description: string;
}

type AwsFirewallEditorState =
  | { readonly mode: "create"; readonly draft: AwsFirewallRuleDraft }
  | { readonly mode: "edit"; readonly ruleId: string; readonly draft: AwsFirewallRuleDraft };

interface AwsFirewallPreset {
  readonly id: AwsFirewallPresetId;
  readonly label: string;
  readonly description: string;
  readonly protocol: string;
  readonly fromPort: number | null;
  readonly toPort: number | null;
}

interface AzureFirewallRuleDraft {
  readonly name: string;
  readonly priority: string;
  readonly direction: AzureFirewallDirection;
  readonly access: AzureFirewallAccess;
  readonly protocol: AzureFirewallProtocol;
  readonly sourceAddressPrefixes: string;
  readonly sourcePortRanges: string;
  readonly destinationAddressPrefixes: string;
  readonly destinationPortRanges: string;
  readonly description: string;
}

type AzureFirewallEditorState =
  | { readonly mode: "create"; readonly draft: AzureFirewallRuleDraft }
  | { readonly mode: "edit"; readonly ruleId: string; readonly draft: AzureFirewallRuleDraft };

const AWS_FIREWALL_PRESETS: readonly AwsFirewallPreset[] = [
  { id: "ssh", label: "SSH", description: "TCP port 22", protocol: "tcp", fromPort: 22, toPort: 22 },
  { id: "http", label: "HTTP", description: "TCP port 80", protocol: "tcp", fromPort: 80, toPort: 80 },
  { id: "https", label: "HTTPS", description: "TCP port 443", protocol: "tcp", fromPort: 443, toPort: 443 },
  { id: "rdp", label: "RDP", description: "TCP port 3389", protocol: "tcp", fromPort: 3_389, toPort: 3_389 },
  { id: "custom-tcp", label: "Custom TCP", description: "Choose a TCP port range", protocol: "tcp", fromPort: null, toPort: null },
  { id: "custom-udp", label: "Custom UDP", description: "Choose a UDP port range", protocol: "udp", fromPort: null, toPort: null },
  { id: "all-traffic", label: "All traffic", description: "All protocols and ports", protocol: "-1", fromPort: null, toPort: null },
  { id: "all-icmp-ipv4", label: "All ICMP IPv4", description: "All ICMP types and codes", protocol: "icmp", fromPort: -1, toPort: -1 },
  { id: "custom-icmp-ipv4", label: "Custom ICMP IPv4", description: "Choose an ICMP type and code", protocol: "icmp", fromPort: null, toPort: null },
  { id: "all-icmp-ipv6", label: "All ICMPv6", description: "All ICMPv6 types and codes", protocol: "icmpv6", fromPort: -1, toPort: -1 },
  { id: "custom-icmp-ipv6", label: "Custom ICMPv6", description: "Choose an ICMPv6 type and code", protocol: "icmpv6", fromPort: null, toPort: null },
  { id: "custom-protocol", label: "Custom protocol", description: "Enter an IP protocol number from 0 to 255", protocol: "", fromPort: null, toPort: null },
];

const INITIAL_AWS_DEPLOYMENT: AwsDeploymentDraft = {
  imageMode: "catalog",
  imageId: "",
  manualImageId: "",
  instanceType: "t3.micro",
  networkMode: "existing",
  subnetId: "",
  vpcId: "",
  managedVpcCidr: "10.0.0.0/16",
  managedSubnetCidr: "10.0.1.0/24",
  sshKeyMode: "managed",
  existingKeyPairName: "",
  sshUsername: "ubuntu",
  volumeSizeGiB: "20",
};

const MANAGED_VPC_OPTION = "__sliver_managed_vpc__";
const MANAGED_AZURE_VNET_OPTION = "__sliver_managed_vnet__";
// AWS key-pair names are strings, so a numeric collection key cannot collide
// with any real key pair returned by EC2.
const MANAGED_KEY_OPTION = -1;

function strongerRefreshScope(
  queued: CloudDeploymentChangeScope | null,
  requested: CloudDeploymentChangeScope,
): CloudDeploymentChangeScope {
  return queued === "snapshot" || requested === "snapshot" ? "snapshot" : "transcripts";
}

const INITIAL_AZURE_DEPLOYMENT: AzureDeploymentDraft = {
  imageReference: "Canonical:ubuntu-24_04-lts:server:latest",
  vmSize: "Standard_B2s",
  networkMode: "managed",
  vnetId: "",
  subnetId: "",
  managedVnetCidr: "10.0.0.0/16",
  managedSubnetCidr: "10.0.1.0/24",
  sshUsername: "azureuser",
  osDiskSizeGiB: "30",
};

export function CloudDeploymentWindowApp({ active = true }: { readonly active?: boolean } = {}): React.JSX.Element {
  const t = useCloudDeploymentTopText();
  const tRef = useRef(t);
  tRef.current = t;
  const [snapshot, setSnapshot] = useState<CloudDeploymentSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<RefreshFailure | null>(null);
  const [providerRefreshError, setProviderRefreshError] = useState<string | null>(null);
  const [isRefreshingProvider, setIsRefreshingProvider] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [selectedTab, setSelectedTab] = useState("deployments");
  const contentRef = useRef<HTMLDivElement>(null);
  const [detailsDeploymentId, setDetailsDeploymentId] = useState<string | null>(null);
  const [detailsTab, setDetailsTab] = useState<CloudDetailsTab>("information");
  const [operatorDeploymentId, setOperatorDeploymentId] = useState<string | null>(null);
  const [operatorMutationLocks, setOperatorMutationLocks] = useState<Readonly<Record<string, OperatorMutationLock>>>({});
  const [actionRequest, setActionRequest] = useState<CloudDeploymentActionRequest | null>(null);
  const refreshInFlight = useRef<Promise<void> | null>(null);
  const refreshQueued = useRef<CloudDeploymentChangeScope | null>(null);
  const snapshotRef = useRef<CloudDeploymentSnapshot | null>(null);
  const providerRefreshInFlight = useRef<Promise<void> | null>(null);
  const providerRefreshVersion = useRef(0);
  const localSnapshotVersion = useRef(0);
  const mounted = useRef(true);
  const activeCardAction = useRef<ActiveCloudDeploymentCardAction | null>(null);
  const queuedNavigationRequest = useRef<CloudDeploymentNavigationRequest | null>(null);
  const pendingOperatorReturnFocus = useRef<string | null>(null);

  const api = window.cloudDeployment;
  const dnsZones = useCloudDnsZoneCount(api, snapshot?.credentials ?? []);
  const showFeedback = useCallback((nextFeedback: Feedback): void => {
    if (nextFeedback.tone === "danger") {
      setFeedback(nextFeedback);
      return;
    }
    setFeedback(null);
    const options = {
      description: nextFeedback.detail,
      timeout: FEEDBACK_TOAST_TIMEOUT_MS,
    };
    if (nextFeedback.tone === "success") toast.success(nextFeedback.title, options);
    else if (nextFeedback.tone === "warning") toast.warning(nextFeedback.title, options);
    else toast.info(nextFeedback.title, options);
  }, []);
  const openLocalDeployment = useCallback(async (): Promise<void> => {
    try {
      const result = await api?.openLocalDeploymentWindow();
      if (!result?.ok) showFeedback({
        tone: "danger",
        title: t("Cloud action unavailable"),
        detail: result?.error ?? t("The secure Cloud Deployment bridge is unavailable. Restart the application and try again."),
      });
    } catch (error) {
      showFeedback({ tone: "danger", title: t("Cloud action unavailable"), detail: errorMessage(error) });
    }
  }, [api, showFeedback, t]);
  const applyNavigationRequest = useCallback((request: CloudDeploymentNavigationRequest): void => {
    setSelectedTab("deployments");
    setFeedback(null);
    setOperatorDeploymentId(null);
    if (request.view === "firewall") {
      setActionRequest(null);
      setDetailsTab("firewall");
      setDetailsDeploymentId(request.deploymentId);
    } else if (request.view === "software") {
      setActionRequest(null);
      setDetailsTab("software");
      setDetailsDeploymentId(request.deploymentId);
    } else {
      setDetailsDeploymentId(null);
      setActionRequest(request);
    }
  }, []);
  const handleNavigationRequest = useCallback((request: CloudDeploymentNavigationRequest): void => {
    const active = activeCardAction.current;
    if (active) {
      if (
        request.view === "deployments" &&
        request.deploymentId === active.deploymentId &&
        request.action === active.action
      ) return;
      queuedNavigationRequest.current = request;
      return;
    }
    applyNavigationRequest(request);
  }, [applyNavigationRequest]);
  const beginCardAction = useCallback((deploymentId: string, action: CloudDeploymentCardAction): boolean => {
    if (activeCardAction.current) return false;
    activeCardAction.current = { deploymentId, action };
    return true;
  }, []);
  const finishCardAction = useCallback((deploymentId: string, action: CloudDeploymentCardAction): void => {
    const active = activeCardAction.current;
    if (!active || active.deploymentId !== deploymentId || active.action !== action) return;
    activeCardAction.current = null;
    const queued = queuedNavigationRequest.current;
    queuedNavigationRequest.current = null;
    if (queued) applyNavigationRequest(queued);
  }, [applyNavigationRequest]);
  const closeOperatorForm = useCallback((): void => {
    if (operatorDeploymentId) pendingOperatorReturnFocus.current = operatorDeploymentId;
    setOperatorDeploymentId(null);
  }, [operatorDeploymentId]);

  useEffect(() => {
    if (operatorDeploymentId !== null) return;
    const deploymentId = pendingOperatorReturnFocus.current;
    if (!deploymentId) return;
    pendingOperatorReturnFocus.current = null;
    document.querySelector<HTMLButtonElement>(`[data-new-operator-trigger="${deploymentId}"]`)?.focus();
  }, [operatorDeploymentId]);
  const refresh = useCallback((requestedScope: CloudDeploymentChangeScope = "snapshot"): Promise<void> => {
    const initialScope = snapshotRef.current ? requestedScope : "snapshot";
    if (refreshInFlight.current) {
      refreshQueued.current = strongerRefreshScope(refreshQueued.current, initialScope);
      return refreshInFlight.current;
    }
    const request = (async () => {
      let scope: CloudDeploymentChangeScope | null = initialScope;
      let showedLoading = false;
      try {
        while (scope && mounted.current) {
          const activeScope = scope;
          refreshQueued.current = null;
          if (!snapshotRef.current && !showedLoading) {
            showedLoading = true;
            setIsLoading(true);
          }
          if (!api) {
            setLoadError({
              scope: "snapshot",
              message: tRef.current("The secure Cloud Deployment bridge is unavailable. Restart the application and try again."),
            });
            return;
          }
          try {
            if (activeScope === "snapshot" || !snapshotRef.current) {
              const providerVersion = providerRefreshVersion.current;
              const result = await api.getSnapshot();
              if (!mounted.current) return;
              if (!result.ok || !result.value) {
                setLoadError({
                  scope: "snapshot",
                  message: result.error ?? tRef.current("Cloud Deployment state could not be loaded."),
                });
              } else {
                const current = snapshotRef.current;
                const keepProviderState = current && (
                  result.value.state.revision < current.state.revision ||
                  (providerVersion !== providerRefreshVersion.current && result.value.state.revision === current.state.revision)
                );
                const updated = keepProviderState
                  ? { ...result.value, state: current.state, refreshErrors: current.refreshErrors }
                  : result.value;
                snapshotRef.current = updated;
                setSnapshot(updated);
                localSnapshotVersion.current += 1;
                setLoadError(null);
                setProviderRefreshError(null);
              }
            } else {
              const result = await api.getProvisioningTranscripts();
              if (!mounted.current) return;
              if (!result.ok || !result.value) {
                setLoadError((current) => current?.scope === "snapshot"
                  ? current
                  : {
                      scope: "transcripts",
                      message: result.error ?? tRef.current("Cloud provisioning output could not be loaded."),
                    });
              } else {
                const current = snapshotRef.current;
                if (current) {
                  const updated = Object.freeze({
                    ...current,
                    provisioningTranscripts: result.value.provisioningTranscripts,
                  });
                  snapshotRef.current = updated;
                  setSnapshot(updated);
                  setLoadError((failure) => failure?.scope === "transcripts" ? null : failure);
                }
              }
            }
          } catch (error) {
            if (!mounted.current) return;
            const message = errorMessage(error);
            setLoadError((current) => activeScope === "transcripts" && current?.scope === "snapshot"
              ? current
              : { scope: activeScope, message });
          }
          scope = refreshQueued.current;
        }
      } finally {
        if (showedLoading && mounted.current) setIsLoading(false);
      }
    })().finally(() => {
      if (refreshInFlight.current === request) refreshInFlight.current = null;
    });
    refreshInFlight.current = request;
    return request;
  }, [api]);

  const refreshProvider = useCallback((): Promise<void> => {
    if (!api || !mounted.current || !snapshotRef.current || document.visibilityState === "hidden") return Promise.resolve();
    if (providerRefreshInFlight.current) return providerRefreshInFlight.current;
    const snapshotVersion = localSnapshotVersion.current;
    setIsRefreshingProvider(true);
    const request = (async () => {
      try {
        const result = await api.refreshDeployments();
        if (!mounted.current) return;
        if (!result.ok || !result.value) {
          if (snapshotVersion === localSnapshotVersion.current) {
            setProviderRefreshError(result.error ?? tRef.current("Provider status could not be refreshed."));
          }
          return;
        }
        const current = snapshotRef.current;
        if (current && (result.value.state.revision > current.state.revision ||
          (result.value.state.revision === current.state.revision && snapshotVersion === localSnapshotVersion.current))) {
          const updated = { ...current, state: result.value.state, refreshErrors: result.value.refreshErrors };
          providerRefreshVersion.current += 1;
          snapshotRef.current = updated;
          setSnapshot(updated);
        }
        setProviderRefreshError(null);
      } catch (error) {
        if (mounted.current && snapshotVersion === localSnapshotVersion.current) {
          setProviderRefreshError(errorMessage(error));
        }
      } finally {
        if (mounted.current) setIsRefreshingProvider(false);
      }
    })().finally(() => {
      if (providerRefreshInFlight.current === request) providerRefreshInFlight.current = null;
    });
    providerRefreshInFlight.current = request;
    return request;
  }, [api]);

  const refreshAll = useCallback(async (): Promise<void> => {
    await refresh();
    await refreshProvider();
  }, [refresh, refreshProvider]);

  useEffect(() => {
    if (active) document.title = t("Cloud Manager");
  }, [active, t]);

  useEffect(() => {
    mounted.current = true;
    const removeChangedListener = api?.onChanged((scope) => void refresh(scope));
    const removeNavigationListener = api?.onNavigationRequested(handleNavigationRequest);
    if (active) void refreshAll();
    let timer: ReturnType<typeof setInterval> | undefined;
    const schedule = (): void => {
      if (timer !== undefined) clearInterval(timer);
      timer = !active || document.visibilityState === "hidden"
        ? undefined
        : setInterval(() => void refreshProvider(), CLOUD_PROVIDER_POLL_INTERVAL_MS);
    };
    const regainVisibility = (): void => {
      schedule();
      if (active && document.visibilityState !== "hidden") void refreshProvider();
    };
    const regainFocus = (): void => {
      if (active && document.visibilityState !== "hidden") void refreshProvider();
    };
    schedule();
    document.addEventListener("visibilitychange", regainVisibility);
    window.addEventListener("focus", regainFocus);
    return () => {
      mounted.current = false;
      refreshQueued.current = null;
      if (timer !== undefined) clearInterval(timer);
      document.removeEventListener("visibilitychange", regainVisibility);
      window.removeEventListener("focus", regainFocus);
      removeChangedListener?.();
      removeNavigationListener?.();
    };
  }, [active, api, handleNavigationRequest, refresh, refreshAll, refreshProvider]);

  useEffect(() => {
    if (!snapshot) return;
    if (actionRequest && !snapshot.state.deployments.some(({ id }) => id === actionRequest.deploymentId)) {
      setActionRequest(null);
      setFeedback({
        tone: "danger",
        title: t("Cloud action unavailable"),
        detail: t("The requested deployment ({id}) is no longer in the managed inventory.", { id: actionRequest.deploymentId }),
      });
    }
    if (detailsDeploymentId && !snapshot.state.deployments.some(({ id }) => id === detailsDeploymentId)) {
      setDetailsDeploymentId(null);
      setFeedback({
        tone: "danger",
        title: t("Deployment unavailable"),
        detail: t("The requested deployment ({id}) is no longer in the managed inventory.", { id: detailsDeploymentId }),
      });
    }
    if (operatorDeploymentId && !snapshot.state.deployments.some(({ id }) => id === operatorDeploymentId)) {
      setOperatorDeploymentId(null);
      setFeedback({
        tone: "danger",
        title: t("Deployment unavailable"),
        detail: t("The requested deployment ({id}) is no longer in the managed inventory.", { id: operatorDeploymentId }),
      });
    }
  }, [actionRequest, detailsDeploymentId, operatorDeploymentId, snapshot, t]);

  const detailsDeployment = detailsDeploymentId
    ? snapshot?.state.deployments.find(({ id }) => id === detailsDeploymentId)
    : undefined;
  const operatorDeployment = operatorDeploymentId
    ? snapshot?.state.deployments.find(({ id }) => id === operatorDeploymentId)
    : undefined;
  const showingDetails = detailsDeployment !== undefined || operatorDeployment !== undefined;
  const refreshFailureMessage = loadError?.message ?? providerRefreshError;
  const detailsRefreshError = snapshot?.refreshErrors.find(({ deploymentId }) => deploymentId === detailsDeploymentId)?.message;

  useEffect(() => {
    const scroller = contentRef.current?.parentElement;
    if (scroller) scroller.scrollTop = 0;
  }, [selectedTab, showingDetails, detailsDeploymentId, operatorDeploymentId]);

  return (
    <AuxiliaryWindowFrame className={`bg-background text-foreground ${showingDetails ? "overflow-hidden" : "cloud-deployment-manager-scroll overflow-y-auto"}`}>
      <div ref={contentRef} className={`auxiliary-window-content flex w-full flex-col px-6 lg:px-8 ${showingDetails ? "h-full min-h-0" : "gap-6 pb-12"}`}>
        {!showingDetails ? (
          <header className="flex shrink-0 flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-soft-foreground">
                <FontAwesomeIcon aria-hidden icon={faCloudArrowUp} className="size-5" />
              </span>
              <div>
                <DeploymentDestinationHeading current="cloud" title={t("Cloud Manager")} onSelect={() => void openLocalDeployment()} />
                <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
                  {t("Provision Sliver servers on AWS or Azure, then attach AWS GPU workers and load balancer redirectors.")}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Tooltip delay={0}>
                <Button
                  aria-label={t("Refresh cloud deployments")}
                  isDisabled={isLoading || isRefreshingProvider}
                  isIconOnly
                  variant="outline"
                  onPress={() => { dnsZones.refresh(); void refreshAll(); }}
                >
                  <FontAwesomeIcon aria-hidden icon={faArrowsRotate} className={isLoading || isRefreshingProvider ? "animate-spin" : ""} />
                </Button>
                <Tooltip.Content>{t("Refresh cloud deployments")}</Tooltip.Content>
              </Tooltip>
            </div>
          </header>
        ) : null}

        {!showingDetails && feedback ? <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} /> : null}
        {isLoading && !snapshot ? <LoadingSurface /> : null}
        {loadError && !snapshot ? <LoadError message={loadError.message} onRetry={() => void refreshAll()} /> : null}
        {!showingDetails && refreshFailureMessage && snapshot ? (
          <InlineMessage
            tone="warning"
            title={t("Refresh failed")}
            detail={`${refreshFailureMessage} ${t("The last successfully loaded deployment data remains visible.")}`}
          />
        ) : null}

        {snapshot && api && operatorDeployment ? (
          <NewOperatorForm
            api={api}
            deployment={operatorDeployment}
            key={operatorDeployment.id}
            mutationLock={operatorMutationLocks[operatorDeployment.id]}
            revision={snapshot.state.revision}
            onBeginMutation={() => beginCardAction(operatorDeployment.id, "operator")}
            onBack={closeOperatorForm}
            onFeedback={showFeedback}
            onFinishMutation={() => finishCardAction(operatorDeployment.id, "operator")}
            onMutationBlocked={(lock) => {
              setOperatorMutationLocks((current) => ({ ...current, [operatorDeployment.id]: lock }));
            }}
          />
        ) : snapshot && api && detailsDeployment ? (
          detailsDeployment.provider === "aws" ? (
            <AwsInstanceDetails
              active={active}
              api={api}
              deployment={detailsDeployment}
              hasSshCredential={snapshot.credentials.some(({ id, provider }) => (
                id === detailsDeployment.credentialId && provider === detailsDeployment.provider
              ))}
              key={detailsDeployment.id}
              selectedTab={detailsTab}
              onTabChange={setDetailsTab}
              notices={(
                <>
                  {feedback ? <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} /> : null}
                  {refreshFailureMessage ? (
                    <InlineMessage
                      tone="warning"
                      title={t("Refresh failed")}
                      detail={`${refreshFailureMessage} ${t("The last successfully loaded deployment data remains visible.")}`}
                    />
                  ) : null}
                  <InstanceStatusRefreshMessage
                    api={api}
                    credential={snapshot.credentials.find(({ id }) => id === detailsDeployment.credentialId)}
                    message={detailsRefreshError}
                    onFeedback={showFeedback}
                    onRefresh={refresh}
                  />
                </>
              )}
              revision={snapshot.state.revision}
              onBack={() => setDetailsDeploymentId(null)}
              onFeedback={showFeedback}
              onRefresh={refresh}
            />
          ) : (
            <AzureInstanceDetails
              active={active}
              api={api}
              deployment={detailsDeployment}
              hasSshCredential={snapshot.credentials.some(({ id, provider }) => (
                id === detailsDeployment.credentialId && provider === detailsDeployment.provider
              ))}
              key={detailsDeployment.id}
              selectedTab={detailsTab}
              onTabChange={setDetailsTab}
              notices={(
                <>
                  {feedback ? <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} /> : null}
                  {refreshFailureMessage ? (
                    <InlineMessage
                      tone="warning"
                      title={t("Refresh failed")}
                      detail={`${refreshFailureMessage} ${t("The last successfully loaded deployment data remains visible.")}`}
                    />
                  ) : null}
                  {detailsRefreshError ? <InlineMessage tone="warning" title={t("Status refresh failed")} detail={detailsRefreshError} /> : null}
                </>
              )}
              revision={snapshot.state.revision}
              onBack={() => setDetailsDeploymentId(null)}
              onFeedback={showFeedback}
              onRefresh={refresh}
            />
          )
        ) : snapshot && api ? (
          <Tabs
            className="cloud-deployment-tabs"
            selectedKey={selectedTab}
            variant="secondary"
            onSelectionChange={(key) => setSelectedTab(String(key))}
          >
            <Tabs.ListContainer className="cloud-deployment-tabs__nav">
              <Tabs.List aria-label={t("Cloud Deployment sections")}>
                <Tabs.Tab id="deployments">
                  {t("Deployments")}
                  <Chip className="ml-1" size="sm" variant="soft">{snapshot.state.deployments.length + snapshot.state.dependentDeployments.length}</Chip>
                  <Tabs.Indicator />
                </Tabs.Tab>
                <Tabs.Tab id="dns">
                  DNS
                  <Chip
                    className="ml-1"
                    size="sm"
                    variant="soft"
                    title={dnsZones.loading ? t("Loading DNS zones") : dnsZones.count === null
                      ? t("DNS zone count unavailable. Refresh or open DNS to review account access.")
                      : t("{count} DNS zones across saved accounts", { count: String(dnsZones.count) })}
                  >{dnsZones.loading ? "…" : dnsZones.count ?? "—"}</Chip>
                  <Tabs.Indicator />
                </Tabs.Tab>
                <Tabs.Tab id="credentials">
                  {t("Credentials")}
                  <Chip className="ml-1" size="sm" variant="soft">{snapshot.credentials.length}</Chip>
                  <Tabs.Indicator />
                </Tabs.Tab>
              </Tabs.List>
            </Tabs.ListContainer>

            <Tabs.Panel className="pt-6" id="deployments">
              <DeploymentsPanel
                actionRequest={actionRequest}
                api={api}
                snapshot={snapshot}
                onActionRequestHandled={(request) => {
                  setActionRequest((current) => current === request ? null : current);
                }}
                onBeginCardAction={beginCardAction}
                onFinishCardAction={finishCardAction}
                onFeedback={showFeedback}
                onOpenDetails={(deploymentId) => {
                  setFeedback(null);
                  setOperatorDeploymentId(null);
                  setDetailsTab("information");
                  setDetailsDeploymentId(deploymentId);
                }}
                onOpenNewOperator={(deploymentId) => {
                  setActionRequest(null);
                  setFeedback(null);
                  setDetailsDeploymentId(null);
                  setOperatorDeploymentId(deploymentId);
                }}
                onRefresh={refresh}
                onShowCredentials={() => setSelectedTab("credentials")}
              />
            </Tabs.Panel>
            <Tabs.Panel className="pt-6" id="dns">
              <CloudDnsPanel
                api={api}
                credentials={snapshot.credentials}
                onZonesLoaded={dnsZones.updateZones}
                onShowCredentials={() => setSelectedTab("credentials")}
              />
            </Tabs.Panel>
            <Tabs.Panel className="pt-6" id="credentials">
              <CredentialsPanel
                api={api}
                snapshot={snapshot}
                onFeedback={showFeedback}
                onRefresh={refresh}
              />
            </Tabs.Panel>
          </Tabs>
        ) : null}
      </div>
    </AuxiliaryWindowFrame>
  );
}

function DeploymentsPanel({
  actionRequest,
  api,
  snapshot,
  onActionRequestHandled,
  onBeginCardAction,
  onFinishCardAction,
  onFeedback,
  onOpenDetails,
  onOpenNewOperator,
  onRefresh,
  onShowCredentials,
}: {
  readonly actionRequest: CloudDeploymentActionRequest | null;
  readonly api: CloudDeploymentAPI;
  readonly snapshot: CloudDeploymentSnapshot;
  readonly onActionRequestHandled: (request: CloudDeploymentActionRequest) => void;
  readonly onBeginCardAction: (deploymentId: string, action: CloudDeploymentCardAction) => boolean;
  readonly onFinishCardAction: (deploymentId: string, action: CloudDeploymentCardAction) => void;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onOpenDetails: (deploymentId: string) => void;
  readonly onOpenNewOperator: (deploymentId: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onShowCredentials: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentTopText();
  const [wizardKind, setWizardKind] = useState<"server" | "crackstation" | "alb-redirector" | null>(null);
  const showWizard = wizardKind === "server";
  const setupOpen = wizardKind !== null;
  const [wizardBusy, setWizardBusy] = useState(false);
  const [activeDeploymentId, setActiveDeploymentId] = useState<string | null>(null);
  const resumedDeployment = setupOpen
    ? undefined
    : snapshot.state.deployments.find(({ status }) => status === "provisioning");
  const resumedTranscript = resumedDeployment
    ? snapshot.provisioningTranscripts.find(({ deploymentId }) => deploymentId === resumedDeployment.id)
    : undefined;
  const displayedDeploymentId = activeDeploymentId ?? resumedDeployment?.id ?? null;
  const visibleDeployments = snapshot.state.deployments.filter((deployment) =>
    deployment.id !== displayedDeploymentId &&
    !(setupOpen && wizardBusy && activeDeploymentId === null && deployment.status === "provisioning")
  );
  const deploymentInProgress = wizardBusy || resumedDeployment !== undefined || snapshot.state.dependentDeployments.some((deployment) => deployment.status === "provisioning" || deployment.status === "deleting");
  const hasEligibleAwsServer = snapshot.state.deployments.some((deployment) =>
    deployment.provider === "aws" && deployment.status === "running" && deployment.runtime.instanceState === "running"
  );

  useEffect(() => {
    if (!actionRequest || !setupOpen || wizardBusy) return;
    setWizardKind(null);
    setActiveDeploymentId(null);
  }, [actionRequest, setupOpen, wizardBusy]);

  const closeWizard = (): void => {
    setWizardKind(null);
    setWizardBusy(false);
    setActiveDeploymentId(null);
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold">{t("Managed Deployments")}</h2>
          <p className="mt-1 text-sm text-muted">{t("Provider resources are tracked by a unique management ID before any lifecycle action.")}</p>
        </div>
        <ButtonGroup variant="primary">
          <Button
            isDisabled={deploymentInProgress}
            onPress={() => {
              if (showWizard) closeWizard();
              else setWizardKind("server");
            }}
          >
            {deploymentInProgress ? t("Deployment in progress") : showWizard ? t("Close Setup") : t("New Deployment")}
          </Button>
          <Dropdown>
            <Tooltip delay={0}>
              <Button aria-label={t("Choose deployment type")} isDisabled={deploymentInProgress} isIconOnly>
                <ButtonGroup.Separator />
                <FontAwesomeIcon aria-hidden icon={faChevronDown} />
              </Button>
              <Tooltip.Content>{t("Choose deployment type")}</Tooltip.Content>
            </Tooltip>
            <Dropdown.Popover className="min-w-80" placement="bottom end">
              <Dropdown.Menu aria-label={t("Deployment types")} onAction={(key) => {
                if (key === "server" || key === "crackstation" || key === "alb-redirector") setWizardKind(key);
              }}>
                <Dropdown.Item id="server" textValue={t("Sliver Server")}>
                  <div className="flex h-8 items-start justify-center pt-px">
                    <FontAwesomeIcon aria-hidden icon={faServer} className="size-4 shrink-0 text-muted" />
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <Label>{t("Sliver Server")}</Label>
                    <Description>{t("Provision a Sliver multiplayer server.")}</Description>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item id="crackstation" isDisabled={!hasEligibleAwsServer} textValue={t("Crackstation")}>
                  <div className="flex h-8 items-start justify-center pt-px">
                    <FontAwesomeIcon aria-hidden icon={faMicrochip} className="size-4 shrink-0 text-muted" />
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <Label>{t("Crackstation")}</Label>
                    <Description>{hasEligibleAwsServer ? t("Add a GPU worker in the server VPC.") : t("Requires a running AWS Sliver server.")}</Description>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item id="alb-redirector" isDisabled={!hasEligibleAwsServer} textValue={t("Load Balancer Redirector")}>
                  <div className="flex h-8 items-start justify-center pt-px">
                    <FontAwesomeIcon aria-hidden icon={faNetworkWired} className="size-4 shrink-0 text-muted" />
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <Label>{t("Load Balancer Redirector")}</Label>
                    <Description>{hasEligibleAwsServer ? t("Route public HTTP traffic through AWS.") : t("Requires a running AWS Sliver server.")}</Description>
                  </div>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </ButtonGroup>
      </section>

      {resumedDeployment ? (
        <DeploymentCard
          actionRequest={actionRequest?.deploymentId === resumedDeployment.id ? actionRequest : null}
          api={api}
          credential={snapshot.credentials.find(({ id }) => id === resumedDeployment.credentialId)}
          deployment={resumedDeployment}
          hasSshCredential={snapshot.credentials.some(({ id, provider }) => (
            id === resumedDeployment.credentialId && provider === resumedDeployment.provider
          ))}
          isDeploymentView
          revision={snapshot.state.revision}
          refreshError={snapshot.refreshErrors.find(({ deploymentId }) => deploymentId === resumedDeployment.id)?.message}
          {...(resumedTranscript ? { transcript: resumedTranscript } : {})}
          onFeedback={onFeedback}
          onActionRequestHandled={onActionRequestHandled}
          onBeginCardAction={onBeginCardAction}
          onFinishCardAction={onFinishCardAction}
          onOpenDetails={() => onOpenDetails(resumedDeployment.id)}
          onOpenNewOperator={() => onOpenNewOperator(resumedDeployment.id)}
          onRefresh={onRefresh}
        />
      ) : null}

      {showWizard ? (
        <DeploymentWizard
          api={api}
          snapshot={snapshot}
          onActiveDeploymentChange={setActiveDeploymentId}
          onActivityChange={setWizardBusy}
          onBeginCardAction={onBeginCardAction}
          onCancel={closeWizard}
          onCreated={async (name) => {
            closeWizard();
            onFeedback({ tone: "success", title: t("Deployment ready"), detail: t("{name} is running and its operator configuration is available to the GUI.", { name }) });
            await onRefresh();
          }}
          onFeedback={onFeedback}
          onFinishCardAction={onFinishCardAction}
          onRefresh={onRefresh}
          onShowCredentials={onShowCredentials}
        />
      ) : null}

      {wizardKind === "crackstation" ? (
        <CrackstationDeploymentWizard
          api={api}
          snapshot={snapshot}
          onCancel={closeWizard}
          onActivityChange={setWizardBusy}
          onCreated={async (name) => {
            closeWizard();
            onFeedback({ tone: "success", title: t("Crackstation ready"), detail: t("{name} is connected to its Sliver server.", { name }) });
            await onRefresh();
          }}
          onShowCredentials={onShowCredentials}
        />
      ) : null}

      {wizardKind === "alb-redirector" ? (
        <AlbRedirectorDeploymentWizard
          api={api}
          snapshot={snapshot}
          onCancel={closeWizard}
          onActivityChange={setWizardBusy}
          onCreated={async (name) => {
            closeWizard();
            onFeedback({ tone: "success", title: t("Redirector ready"), detail: t("{name} forwards to its Sliver server HTTP listener.", { name }) });
            await onRefresh();
          }}
        />
      ) : null}

      {visibleDeployments.length === 0 && snapshot.state.dependentDeployments.length === 0 && !setupOpen && !resumedDeployment ? (
        <EmptyState className="min-h-72 rounded-2xl bg-surface-secondary">
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <FontAwesomeIcon aria-hidden icon={faServer} className="size-5 text-accent" />
            </EmptyState.Media>
            <EmptyState.Title>{t("No Managed Deployments")}</EmptyState.Title>
            <EmptyState.Description>{t("Add provider credentials, then launch a tagged Sliver multiplayer server.")}</EmptyState.Description>
          </EmptyState.Header>
          <EmptyState.Content>
            <Button variant="outline" onPress={onShowCredentials}>{t("Manage Credentials")}</Button>
          </EmptyState.Content>
        </EmptyState>
      ) : !setupOpen ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {visibleDeployments.map((deployment) => (
            <DeploymentCard
              actionRequest={actionRequest?.deploymentId === deployment.id ? actionRequest : null}
              api={api}
              credential={snapshot.credentials.find(({ id }) => id === deployment.credentialId)}
              deployment={deployment}
              hasSshCredential={snapshot.credentials.some(({ id, provider }) => (
                id === deployment.credentialId && provider === deployment.provider
              ))}
              key={deployment.id}
              revision={snapshot.state.revision}
              refreshError={snapshot.refreshErrors.find(({ deploymentId }) => deploymentId === deployment.id)?.message}
              onFeedback={onFeedback}
              onActionRequestHandled={onActionRequestHandled}
              onBeginCardAction={onBeginCardAction}
              onFinishCardAction={onFinishCardAction}
              onOpenDetails={() => onOpenDetails(deployment.id)}
              onOpenNewOperator={() => onOpenNewOperator(deployment.id)}
              onRefresh={onRefresh}
            />
          ))}
          {snapshot.state.dependentDeployments.map((deployment) => (
            <DependentDeploymentCard
              api={api}
              deployment={deployment}
              key={deployment.id}
              revision={snapshot.state.revision}
              server={snapshot.state.deployments.find(({ id }) => id === deployment.serverDeploymentId)}
              onFeedback={onFeedback}
              onRefresh={onRefresh}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function eligibleAwsServers(snapshot: CloudDeploymentSnapshot): AwsCloudDeploymentRecord[] {
  return snapshot.state.deployments.filter((deployment): deployment is AwsCloudDeploymentRecord => (
    deployment.provider === "aws" && deployment.status === "running" && deployment.runtime.instanceState === "running"
  ));
}

function serverVpcId(server: AwsCloudDeploymentRecord): string {
  return server.runtime.vpcId ?? server.spec.vpcId ?? "";
}

function serverVpcKey(server: AwsCloudDeploymentRecord): string {
  const vpcId = serverVpcId(server);
  return vpcId ? `${server.credentialId}:${server.spec.region}:${vpcId}` : "";
}

function ServerVpcSelect({ servers, server, onServerChange }: {
  readonly servers: readonly AwsCloudDeploymentRecord[];
  readonly server: AwsCloudDeploymentRecord | undefined;
  readonly onServerChange: (serverId: string) => void;
}): React.JSX.Element {
  const t = useCloudDeploymentTopText();
  const vpcs = new Map<string, { value: string; label: string; description: string; serverId: string }>();
  for (const candidate of servers) {
    const value = serverVpcKey(candidate);
    if (!value) continue;
    const existing = vpcs.get(value);
    vpcs.set(value, {
      value,
      label: serverVpcId(candidate),
      description: existing ? `${existing.description}, ${candidate.name}` : `${candidate.spec.region} · ${candidate.name}`,
      serverId: existing?.serverId ?? candidate.id,
    });
  }
  const selectedValue = server ? serverVpcKey(server) : "";
  return <CloudRichSelect
    label="VPC"
    value={selectedValue}
    options={[...vpcs.values()]}
    placeholder={t("Choose a server VPC")}
    selectedDescription={server ? `${server.spec.region} · ${server.name}` : undefined}
    description={t("Only VPCs with running AWS Sliver servers are available. Choosing another VPC changes the server.")}
    onChange={(value) => {
      if (value === selectedValue) return;
      const nextServerId = vpcs.get(value)?.serverId;
      if (nextServerId) onServerChange(nextServerId);
    }}
  />;
}

function normalizedDnsName(value: string): string {
  return value.trim().replace(/\.$/u, "").toLowerCase();
}

function certificateCoversDomain(certificate: AwsAlbRedirectorOptions["certificates"][number], domain: string): boolean {
  const host = normalizedDnsName(domain);
  return [certificate.domainName, ...certificate.subjectAlternativeNames].some((name) => {
    const candidate = normalizedDnsName(name);
    if (candidate === host) return true;
    if (!candidate.startsWith("*.")) return false;
    const suffix = candidate.slice(2);
    return host.endsWith(`.${suffix}`) && host.split(".").length === suffix.split(".").length + 1;
  });
}

function CrackstationDeploymentWizard({ api, snapshot, onCancel, onActivityChange, onCreated, onShowCredentials }: {
  readonly api: CloudDeploymentAPI;
  readonly snapshot: CloudDeploymentSnapshot;
  readonly onCancel: () => void;
  readonly onActivityChange: (active: boolean) => void;
  readonly onCreated: (name: string) => Promise<void>;
  readonly onShowCredentials: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentTopText();
  const tRef = useRef(t);
  tRef.current = t;
  const servers = eligibleAwsServers(snapshot);
  const [serverId, setServerId] = useState(servers[0]?.id ?? "");
  const server = servers.find(({ id }) => id === serverId);
  const [name, setName] = useState("");
  const [operatorName, setOperatorName] = useState("crackstation");
  const [options, setOptions] = useState<AwsCrackstationOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [isLoadingOptions, setIsLoadingOptions] = useState(false);
  const [retry, setRetry] = useState(0);
  const [instanceType, setInstanceType] = useState("");
  const [imageId, setImageId] = useState("");
  const [subnetId, setSubnetId] = useState("");
  const [sshUsername, setSshUsername] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshCidrs, setSshCidrs] = useState("");
  const [volumeSizeGiB, setVolumeSizeGiB] = useState("80");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!server) return;
    let active = true;
    setOptions(null);
    setOptionsError(null);
    setInstanceType("");
    setImageId("");
    setSubnetId("");
    setSshUsername("");
    setSshCidrs(server.spec.sshCidrs.join("\n"));
    setIsLoadingOptions(true);
    void api.discoverCrackstationOptions({ credentialId: server.credentialId, serverDeploymentId: server.id }).then((result) => {
      if (!active) return;
      if (!result.ok || !result.value) {
        setOptionsError(result.error ?? tRef.current("GPU instance options could not be loaded."));
        return;
      }
      const discovered = result.value;
      const vpcId = server.runtime.vpcId ?? server.spec.vpcId;
      const subnets = discovered.subnets.filter((subnet) => subnet.vpcId === vpcId);
      const image = discovered.images.find((candidate) => candidate.distribution === "ubuntu" && candidate.architecture === "x86_64")
        ?? discovered.images.find((candidate) => candidate.architecture === "x86_64");
      setOptions(discovered);
      setInstanceType(discovered.instanceTypes[0]?.name ?? "");
      setImageId(image?.id ?? "");
      setSshUsername(image?.sshUsername ?? "ubuntu");
      setSubnetId(subnets.find((subnet) => subnet.id === (server.runtime.subnetId ?? server.spec.subnetId))?.id ?? subnets[0]?.id ?? "");
    }).catch((error: unknown) => {
      if (active) setOptionsError(errorMessage(error));
    }).finally(() => {
      if (active) setIsLoadingOptions(false);
    });
    return () => { active = false; };
  }, [api, retry, server?.id, server?.credentialId]);

  const vpcId = server ? serverVpcId(server) : "";
  const subnets = options?.subnets.filter((subnet) => subnet.vpcId === vpcId) ?? [];
  const selectedInstance = options?.instanceTypes.find(({ name: optionName }) => optionName === instanceType);
  const selectedImage = options?.images.find(({ id }) => id === imageId);
  const estimate = selectedInstance ? t("~${cost}/day EC2 compute only · 24 hours", {
    cost: selectedInstance.estimatedCostPerDayUsd.toFixed(2),
  }) : undefined;

  const create = async (): Promise<void> => {
    if (!server || !options) { setValidationError(t("Choose a running AWS Sliver server and load GPU options.")); return; }
    if (!name.trim()) { setValidationError(t("Enter a deployment name.")); return; }
    if (!/^[a-zA-Z0-9._-]{1,128}$/u.test(operatorName.trim())) { setValidationError(t("Enter a valid operator name.")); return; }
    if (!selectedInstance || !selectedImage || selectedImage.architecture !== selectedInstance.architecture) {
      setValidationError(t("Choose a compatible GPU instance and machine image.")); return;
    }
    if (!vpcId || !subnets.some(({ id }) => id === subnetId)) { setValidationError(t("Choose a subnet in the selected server VPC.")); return; }
    if (!/^[a-z_][a-z0-9_-]{0,31}$/u.test(sshUsername.trim()) || !validPort(sshPort)) {
      setValidationError(t("Enter a valid Linux SSH username and port.")); return;
    }
    const parsedCidrs = parseCidrs(sshCidrs);
    if (!validCidrList(parsedCidrs)) { setValidationError(t("Add at least one valid SSH source CIDR.")); return; }
    if (!validInteger(volumeSizeGiB, 8)) { setValidationError(t("Root volume must be at least 8 GiB.")); return; }
    const input: CreateAwsCrackstationDeploymentInput = {
      expectedRevision: snapshot.state.revision,
      serverDeploymentId: server.id,
      name: name.trim(),
      spec: {
        region: server.spec.region,
        vpcId,
        subnetId,
        imageId,
        instanceType,
        sshUsername: sshUsername.trim(),
        sshPort: Number(sshPort),
        sshCidrs: parsedCidrs,
        operatorName: operatorName.trim(),
        volumeSizeGiB: Number(volumeSizeGiB),
      },
    };
    setValidationError(null);
    setIsCreating(true);
    onActivityChange(true);
    try {
      const result = await api.createCrackstationDeployment(input);
      if (!result.ok || !result.value) {
        setValidationError(result.error ?? t("Crackstation deployment failed."));
        return;
      }
      await onCreated(input.name);
    } catch (error) {
      setValidationError(errorMessage(error));
    } finally {
      setIsCreating(false);
      onActivityChange(false);
    }
  };

  return <Card>
    <Card.Header>
      <Card.Title>{t("New Crackstation")}</Card.Title>
      <Card.Description>{t("Deploy a GPU worker in an existing AWS Sliver server VPC and register it with that server.")}</Card.Description>
    </Card.Header>
    <Card.Content className="space-y-6">
      {validationError ? <InlineMessage tone="danger" title={t("Check deployment")} detail={validationError} /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <CloudNativeSelect label={t("Sliver Server")} value={serverId} options={servers.map((candidate) => ({ value: candidate.id, label: candidate.name }))} onChange={setServerId} />
        <CloudTextField label={t("Deployment Name")} value={name} placeholder="gpu-worker" onChange={setName} />
        <CloudTextField isReadOnly label={t("AWS Region")} value={server?.spec.region ?? ""} onChange={() => undefined} />
        <ServerVpcSelect servers={servers} server={server} onServerChange={setServerId} />
      </div>
      {isLoadingOptions ? <p className="text-sm text-muted">{t("Loading GPU instance options and regional prices…")}</p> : null}
      {optionsError ? <InlineMessage tone="danger" title={t("GPU options unavailable")} detail={optionsError} /> : null}
      {optionsError ? <Button variant="outline" onPress={() => setRetry((value) => value + 1)}>{t("Try Again")}</Button> : null}
      {options ? <div className="grid gap-4 md:grid-cols-2">
        <CloudRichSelect
          label={t("GPU Instance Type")}
          value={instanceType}
          options={options.instanceTypes.map((instance) => ({
            value: instance.name, label: instance.name,
            description: t("{cpu} vCPU · {memory} · ~${cost}/day EC2 compute only", {
              cpu: String(instance.vCpuCount),
              memory: formatMemory(instance.memoryMiB),
              cost: instance.estimatedCostPerDayUsd.toFixed(2),
            }),
          }))}
          selectedDescription={estimate}
          description={t("Estimated On-Demand Linux compute cost for 24 hours. Public IPv4, storage, and transfer cost extra.")}
          onChange={setInstanceType}
        />
        <CloudRichSelect
          label={t("Machine Image")}
          value={imageId}
          options={options.images.filter((image) => image.architecture === "x86_64").map((image) => ({
            value: image.id, label: image.name ?? image.id,
            description: `${image.distribution === "ubuntu" ? "Ubuntu" : "Amazon Linux"} · ${image.version} · ${image.id}`,
          }))}
          description={t("Amazon-owned Ubuntu 24.04 GPU image with NVIDIA drivers and CUDA.")}
          onChange={(value) => {
            setImageId(value);
            setSshUsername(options.images.find((image) => image.id === value)?.sshUsername ?? "ubuntu");
          }}
        />
        <CloudRichSelect
          label={t("Subnet")}
          value={subnetId}
          options={subnets.map((subnet) => ({ value: subnet.id, label: subnet.name ?? subnet.id,
            description: `${subnet.id} · ${subnet.availabilityZone ?? t("Unknown AZ")}` }))}
          onChange={setSubnetId}
        />
        <CloudTextField label={t("Operator Profile Name")} value={operatorName} onChange={setOperatorName} />
        <CloudTextField label={t("SSH Username")} value={sshUsername} onChange={setSshUsername} />
        <CloudTextField inputMode="numeric" label={t("SSH Port")} value={sshPort} onChange={setSshPort} />
        <CloudTextField inputMode="numeric" label={t("Root Volume (GiB)")} value={volumeSizeGiB} onChange={setVolumeSizeGiB} />
        <CloudTextArea
          label={t("SSH Source CIDRs")}
          value={sshCidrs}
          description={t("One CIDR per line. These sources can reach the new GPU instance over SSH.")}
          onChange={setSshCidrs}
        />
      </div> : null}
      {options ? <InlineMessage tone="info" title={t("Deployment review")} detail={t(
        "The GPU instance will join {vpcId}. The installer will deploy sliver-crackstation, create its operator profile over SSH, and allow its connection to {server} inside the VPC.",
        { vpcId, server: server?.name ?? t("the selected server") },
      )} /> : null}
      {!servers.length ? <Button variant="outline" onPress={onShowCredentials}>{t("Manage AWS Credentials")}</Button> : null}
    </Card.Content>
    <Card.Footer className="flex justify-between gap-3">
      <Button isDisabled={isCreating} variant="tertiary" onPress={onCancel}>{t("Cancel")}</Button>
      <Button isDisabled={!options || isLoadingOptions} isPending={isCreating} variant="primary" onPress={() => void create()}>{t("Deploy Crackstation")}</Button>
    </Card.Footer>
  </Card>;
}

function AlbRedirectorDeploymentWizard({ api, snapshot, onCancel, onActivityChange, onCreated }: {
  readonly api: CloudDeploymentAPI;
  readonly snapshot: CloudDeploymentSnapshot;
  readonly onCancel: () => void;
  readonly onActivityChange: (active: boolean) => void;
  readonly onCreated: (name: string) => Promise<void>;
}): React.JSX.Element {
  const t = useCloudDeploymentTopText();
  const tRef = useRef(t);
  tRef.current = t;
  const servers = eligibleAwsServers(snapshot);
  const [serverId, setServerId] = useState(servers[0]?.id ?? "");
  const server = servers.find(({ id }) => id === serverId);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [backendPort, setBackendPort] = useState("8080");
  const [listenerMode, setListenerMode] = useState<"existing" | "create">("existing");
  const [existingJobId, setExistingJobId] = useState("");
  const [certificateArn, setCertificateArn] = useState("");
  const [hostedZoneId, setHostedZoneId] = useState("");
  const [primarySubnetId, setPrimarySubnetId] = useState("");
  const [secondarySubnetId, setSecondarySubnetId] = useState("");
  const [options, setOptions] = useState<AwsAlbRedirectorOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [isLoadingOptions, setIsLoadingOptions] = useState(false);
  const [retry, setRetry] = useState(0);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!server) return;
    let active = true;
    setOptions(null);
    setOptionsError(null);
    setCertificateArn("");
    setHostedZoneId("");
    setPrimarySubnetId("");
    setSecondarySubnetId("");
    setExistingJobId("");
    setIsLoadingOptions(true);
    void api.discoverAlbRedirectorOptions({ credentialId: server.credentialId, serverDeploymentId: server.id }).then((result) => {
      if (!active) return;
      if (!result.ok || !result.value) {
        setOptionsError(result.error ?? tRef.current("ALB infrastructure options could not be loaded."));
        return;
      }
      const discovered = result.value;
      const serverAzSubnets = discovered.publicSubnets.filter(({ availabilityZone }) => availabilityZone === server.runtime.availabilityZone);
      const preferred = serverAzSubnets.find(({ id }) => id === (server.runtime.subnetId ?? server.spec.subnetId))
        ?? serverAzSubnets[0];
      const second = discovered.publicSubnets.find((subnet) => subnet.id !== preferred?.id && subnet.availabilityZone !== preferred?.availabilityZone);
      setOptions(discovered);
      setPrimarySubnetId(preferred?.id ?? "");
      setSecondarySubnetId(second?.id ?? "");
      setListenerMode(discovered.existingHttpListeners.length > 0 ? "existing" : "create");
      setExistingJobId(String(discovered.existingHttpListeners[0]?.jobId ?? ""));
    }).catch((error: unknown) => {
      if (active) setOptionsError(errorMessage(error));
    }).finally(() => {
      if (active) setIsLoadingOptions(false);
    });
    return () => { active = false; };
  }, [api, retry, server?.id, server?.credentialId]);

  const serverAzSubnets = options?.publicSubnets.filter(({ availabilityZone }) => availabilityZone === server?.runtime.availabilityZone) ?? [];
  const primarySubnet = serverAzSubnets.find(({ id }) => id === primarySubnetId);
  const secondarySubnet = options?.publicSubnets.find(({ id }) => id === secondarySubnetId);
  const additionalSubnet = server?.spec.networkMode === "managed" && options?.publicSubnets.length === 1
    ? options?.suggestedAdditionalSubnet ?? null
    : null;
  const certificate = options?.certificates.find(({ arn }) => arn === certificateArn);
  const hostedZone = options?.hostedZones.find(({ id }) => id === hostedZoneId);
  const existingListener = options?.existingHttpListeners.find(({ jobId }) => String(jobId) === existingJobId);
  const selectedBackendPort = listenerMode === "existing" ? existingListener?.port : Number(backendPort);
  const reviewedSubnets = t("{first} and {second}", {
    first: primarySubnetId || t("the first subnet"),
    second: additionalSubnet
      ? t("a new {cidr} subnet in {az}", { cidr: additionalSubnet.cidrBlock, az: additionalSubnet.availabilityZone })
      : secondarySubnetId || t("a second subnet"),
  });
  const reviewedListener = listenerMode === "existing"
    ? t("existing job #{jobId}", { jobId: String(existingListener?.jobId ?? "?") })
    : t("a new private listener");

  const create = async (): Promise<void> => {
    if (!server || !options) { setValidationError(t("Choose a running AWS Sliver server and load ALB options.")); return; }
    if (!name.trim()) { setValidationError(t("Enter a deployment name.")); return; }
    if (!/^(?=.{3,253}$)[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])$/u.test(domain.trim())) {
      setValidationError(t("Enter a valid public domain name.")); return;
    }
    if (!certificate) { setValidationError(t("Choose an issued ACM certificate.")); return; }
    if (!certificateCoversDomain(certificate, domain)) { setValidationError(t("Choose an ACM certificate that covers the public domain.")); return; }
    if (!hostedZone) { setValidationError(t("Choose a Route 53 hosted zone.")); return; }
    const normalizedDomain = normalizedDnsName(domain);
    const normalizedZone = normalizedDnsName(hostedZone.name);
    if (normalizedDomain !== normalizedZone && !normalizedDomain.endsWith(`.${normalizedZone}`)) {
      setValidationError(t("Choose a Route 53 hosted zone that contains the public domain.")); return;
    }
    if (listenerMode === "existing" && !existingListener) {
      setValidationError(t("Choose a running Sliver HTTP listener on the selected server.")); return;
    }
    if (listenerMode === "create" && (!validPort(backendPort) || Number(backendPort) === 80 || Number(backendPort) === 443)) {
      setValidationError(t("Choose a new Sliver HTTP listener port other than 80 or 443.")); return;
    }
    if (!selectedBackendPort) { setValidationError(t("Choose a Sliver HTTP listener.")); return; }
    if (!primarySubnet) {
      setValidationError(t("The ALB needs a public subnet in the server instance's availability zone{az}. Add one in this VPC, then refresh ALB options.", {
        az: server.runtime.availabilityZone ? ` (${server.runtime.availabilityZone})` : "",
      }));
      return;
    }
    if (!additionalSubnet && (!secondarySubnet || secondarySubnet.availabilityZone === primarySubnet.availabilityZone)) {
      setValidationError(t("Choose two public subnets in different availability zones.")); return;
    }
    const subnetIds: readonly [string] | readonly [string, string] = additionalSubnet
      ? [primarySubnet.id]
      : [primarySubnet.id, secondarySubnet!.id];
    const input: CreateAwsAlbRedirectorDeploymentInput = {
      expectedRevision: snapshot.state.revision,
      serverDeploymentId: server.id,
      name: name.trim(),
      spec: {
        region: options.region,
        vpcId: options.vpcId,
        subnetIds,
        additionalSubnet,
        certificateArn: certificate.arn,
        hostedZoneId,
        domain: domain.trim(),
        backendPort: selectedBackendPort,
        listener: listenerMode === "existing"
          ? { mode: "existing", port: selectedBackendPort, jobId: existingListener!.jobId }
          : { mode: "create", port: selectedBackendPort },
      },
    };
    setValidationError(null);
    setIsCreating(true);
    onActivityChange(true);
    try {
      const result = await api.createAlbRedirectorDeployment(input);
      if (!result.ok || !result.value) {
        setValidationError(result.error ?? t("Load balancer deployment failed."));
        return;
      }
      await onCreated(input.name);
    } catch (error) {
      setValidationError(errorMessage(error));
    } finally {
      setIsCreating(false);
      onActivityChange(false);
    }
  };

  return <Card>
    <Card.Header>
      <Card.Title>{t("New Load Balancer Redirector")}</Card.Title>
      <Card.Description>{t("Deploy an AWS Application Load Balancer that forwards to an HTTP listener on an existing Sliver server.")}</Card.Description>
    </Card.Header>
    <Card.Content className="space-y-6">
      {validationError ? <InlineMessage tone="danger" title={t("Check deployment")} detail={validationError} /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <CloudNativeSelect label={t("Sliver Server")} value={serverId} options={servers.map((candidate) => ({ value: candidate.id, label: candidate.name }))} onChange={setServerId} />
        <CloudTextField label={t("Deployment Name")} value={name} placeholder="edge-redirector" onChange={setName} />
        <CloudTextField isReadOnly label={t("AWS Region")} value={server?.spec.region ?? ""} onChange={() => undefined} />
        <ServerVpcSelect servers={servers} server={server} onServerChange={setServerId} />
      </div>
      {isLoadingOptions ? <p className="text-sm text-muted">{t("Loading VPC subnets and ACM certificates…")}</p> : null}
      {optionsError ? <InlineMessage tone="danger" title={t("ALB options unavailable")} detail={optionsError} /> : null}
      {options && serverAzSubnets.length === 0 ? <InlineMessage tone="danger" title={t("Public subnet required")}
        detail={t("The ALB needs a public subnet in the server instance's availability zone{az}. Add one in this VPC, then refresh ALB options.", {
          az: server?.runtime.availabilityZone ? ` (${server.runtime.availabilityZone})` : "",
        })} /> : null}
      {optionsError ? <Button variant="outline" onPress={() => setRetry((value) => value + 1)}>{t("Try Again")}</Button> : null}
      {options && serverAzSubnets.length === 0 ? <Button variant="outline" onPress={() => setRetry((value) => value + 1)}>{t("Refresh ALB Options")}</Button> : null}
      {options ? <div className="grid gap-4 md:grid-cols-2">
        <CloudTextField label={t("Public Domain")} value={domain} placeholder="c2.example.test" onChange={setDomain} />
        <CloudRichSelect
          label={t("ACM Certificate")}
          value={certificateArn}
          options={options.certificates.map((candidate) => ({
            value: candidate.arn, label: candidate.domainName,
            description: candidate.subjectAlternativeNames.join(", ") || candidate.arn,
          }))}
          placeholder={t("Choose an issued certificate")}
          selectedDescription={certificate?.arn}
          description={t("The certificate must cover the public domain.")}
          onChange={setCertificateArn}
        />
        <CloudRichSelect
          label={t("Route 53 Hosted Zone")}
          value={hostedZoneId}
          options={options.hostedZones.map((zone) => ({ value: zone.id, label: zone.name, description: zone.id }))}
          placeholder={t("Choose a hosted zone")}
          description={t("An alias record for the public domain will be created automatically.")}
          onChange={setHostedZoneId}
        />
        <CloudNativeSelect
          label={t("Sliver HTTP Listener")}
          value={listenerMode}
          options={[
            ...(options.existingHttpListeners.length > 0 ? [{ value: "existing", label: t("Use an existing HTTP listener") }] : []),
            { value: "create", label: t("Create a new private HTTP listener") },
          ]}
          description={t("An existing listener stays running when the load balancer is removed.")}
          onChange={(value) => setListenerMode(value === "existing" ? "existing" : "create")}
        />
        {listenerMode === "existing" ? <CloudRichSelect
          label={t("Existing HTTP Listener")}
          value={existingJobId}
          options={options.existingHttpListeners.map((listener) => ({
            value: String(listener.jobId), label: t("Job #{jobId} · HTTP :{port}", { jobId: String(listener.jobId), port: String(listener.port) }),
            description: listener.description,
          }))}
          description={t("The ALB will forward to this job through the server's private VPC address.")}
          onChange={setExistingJobId}
        /> : <CloudTextField inputMode="numeric" label={t("Sliver HTTP Listener Port")} value={backendPort} onChange={setBackendPort}
          description={t("A new listener will bind to the server's private VPC address.")} />}
        <CloudRichSelect
          label={t("First Public Subnet")}
          value={primarySubnetId}
          options={serverAzSubnets.map((subnet) => ({ value: subnet.id, label: subnet.id, description: subnet.availabilityZone }))}
          placeholder={t("Choose a public subnet")}
          description={t("This public subnet must be in the server instance's availability zone.")}
          onChange={(value) => {
            setPrimarySubnetId(value);
            if (options.publicSubnets.find((subnet) => subnet.id === value)?.availabilityZone === secondarySubnet?.availabilityZone) setSecondarySubnetId("");
          }}
        />
        {additionalSubnet ? <CloudTextField
          isReadOnly
          label={t("Planned Second Public Subnet")}
          value={`${additionalSubnet.cidrBlock} · ${additionalSubnet.availabilityZone}`}
          description={t("Cloud Manager will create this subnet in the same VPC and use route table {routeTableId}.", {
            routeTableId: additionalSubnet.routeTableId,
          })}
          onChange={() => undefined}
        /> : <CloudRichSelect
          label={t("Second Public Subnet")}
          value={secondarySubnetId}
          options={options.publicSubnets.filter((subnet) => subnet.id !== primarySubnetId && subnet.availabilityZone !== primarySubnet?.availabilityZone)
            .map((subnet) => ({ value: subnet.id, label: subnet.id, description: subnet.availabilityZone }))}
          placeholder={t("Choose a second public subnet")}
          description={t("The ALB requires two public subnets in different availability zones.")}
          onChange={setSecondarySubnetId}
        />}
      </div> : null}
      {options ? <InlineMessage tone="info" title={t("Deployment review")}
        detail={t("The ALB will use {subnets}. It will terminate TLS with ACM, forward HTTP to {server} through {listener} on port {port}, and create a Route 53 alias for {domain}.", {
          subnets: reviewedSubnets,
          server: server?.name ?? t("the selected server"),
          listener: reviewedListener,
          port: String(selectedBackendPort ?? "?"),
          domain: domain || t("the chosen domain"),
        })} /> : null}
    </Card.Content>
    <Card.Footer className="flex justify-between gap-3">
      <Button isDisabled={isCreating} variant="tertiary" onPress={onCancel}>{t("Cancel")}</Button>
      <Button isDisabled={!options || isLoadingOptions || options.certificates.length === 0 || options.hostedZones.length === 0 || !primarySubnet || (!secondarySubnet && !additionalSubnet) || (listenerMode === "existing" && !existingListener)}
        isPending={isCreating} variant="primary" onPress={() => void create()}>{t("Deploy Load Balancer")}</Button>
    </Card.Footer>
  </Card>;
}

function DependentDeploymentCard({ api, deployment, revision, server, onFeedback, onRefresh }: {
  readonly api: CloudDeploymentAPI;
  readonly deployment: CloudDependentDeploymentRecord;
  readonly revision: number;
  readonly server: CloudDeploymentRecord | undefined;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onRefresh: () => Promise<void>;
}): React.JSX.Element {
  const t = useCloudDeploymentTopText();
  const language = useApplicationLanguage();
  const [destroyPlan, setDestroyPlan] = useState<DestroyCloudDeploymentPlan | null>(null);
  const [pending, setPending] = useState<"prepare" | "destroy" | null>(null);
  const kindLabel = deployment.kind === "crackstation" ? t("Crackstation") : t("Load Balancer Redirector");
  const runtimeLabel = deployment.kind === "crackstation"
    ? deployment.runtime.instanceId ?? t("EC2 instance pending")
    : deployment.runtime.dnsName ?? t("ALB pending");

  const prepareDestroy = async (): Promise<void> => {
    if (pending) return;
    setPending("prepare");
    try {
      const result = await api.prepareDestroyDeployment({ deploymentId: deployment.id, expectedRevision: revision });
      if (!result.ok || !result.value) {
        onFeedback({ tone: "danger", title: t("Could not review termination"), detail: result.error ?? t("The managed resources could not be verified.") });
        return;
      }
      setDestroyPlan(result.value);
    } catch (error) {
      onFeedback({ tone: "danger", title: t("Could not review termination"), detail: errorMessage(error) });
    } finally {
      setPending(null);
    }
  };

  const executeDestroy = async (): Promise<void> => {
    if (!destroyPlan || pending) return;
    const plan = destroyPlan;
    setDestroyPlan(null);
    setPending("destroy");
    try {
      const result = await api.executeDestroyDeployment({ token: plan.token });
      if (!result.ok) {
        onFeedback({ tone: "danger", title: t("Termination failed"), detail: result.error ?? t("The reviewed termination was rejected.") });
        return;
      }
      onFeedback({
        tone: "success",
        title: t("{kind} terminated", { kind: kindLabel }),
        detail: t("{name} and its verified managed resources were removed.", { name: deployment.name }),
      });
      await onRefresh();
    } catch (error) {
      onFeedback({ tone: "danger", title: t("Termination failed"), detail: errorMessage(error) });
    } finally {
      setPending(null);
    }
  };

  return <Card>
    <Card.Header className="flex-row items-start justify-between gap-3">
      <div className="min-w-0">
        <Card.Title className="truncate">{deployment.name}</Card.Title>
        <Card.Description>{kindLabel} · AWS · {server?.name ?? t("Server unavailable")}</Card.Description>
      </div>
      <Chip color={statusColor(deployment.status)} size="sm" variant="soft">{{
        provisioning: t("Provisioning"),
        running: t("Running"),
        stopped: t("Stopped"),
        failed: t("Failed"),
        deleting: t("Deleting"),
      }[deployment.status]}</Chip>
    </Card.Header>
    <Card.Content className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2">
        <DeploymentDetail label={deployment.kind === "crackstation" ? t("EC2 instance") : t("ALB DNS name")} value={runtimeLabel} mono />
        <DeploymentDetail label={t("Region")} value={deployment.spec.region} />
        {deployment.kind === "crackstation" ? <>
          <DeploymentDetail label={t("GPU instance type")} value={deployment.spec.instanceType} />
          <DeploymentDetail label="VPC" value={deployment.spec.vpcId} mono />
          <DeploymentDetail label={t("Host UUID")} value={deployment.runtime.stationHostUuid ?? t("Pending registration")} mono />
        </> : <>
          <DeploymentDetail label={t("Domain")} value={deployment.spec.domain} />
          <DeploymentDetail label="VPC" value={deployment.spec.vpcId} mono />
          <DeploymentDetail label={t("Backend")} value={`HTTP :${deployment.spec.backendPort}`} />
          <DeploymentDetail label={t("Target health")} value={t("{health} (cached)", { health: deployment.runtime.targetHealth })} />
          <DeploymentDetail label={t("Route 53 alias")} value={deployment.runtime.aliasRecordOwned
            ? deployment.runtime.aliasRecordName ?? t("Created")
            : t("Pending")} />
        </>}
      </dl>
      {deployment.lastError ? <InlineMessage tone="warning" title={t("Deployment needs attention")} detail={deployment.lastError} /> : null}
    </Card.Content>
    <Card.Footer className="justify-end">
      <Button isDisabled={deployment.status === "provisioning" || deployment.status === "deleting" || pending !== null}
        isPending={pending === "prepare"} size="sm" variant="danger-soft" onPress={() => void prepareDestroy()}>
        {t("Terminate {kind}", { kind: kindLabel })}
      </Button>
    </Card.Footer>
    <AlertDialog.Backdrop isOpen={destroyPlan !== null} variant="blur" onOpenChange={(open) => { if (!open && pending !== "destroy") setDestroyPlan(null); }}>
      <AlertDialog.Container placement="center" size="sm">
        <AlertDialog.Dialog className="sm:max-w-[460px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="danger"><FontAwesomeIcon aria-hidden icon={faTriangleExclamation} className="size-5" /></AlertDialog.Icon>
            <AlertDialog.Heading>{t("Terminate {kind}?", { kind: destroyPlan?.deploymentName ?? kindLabel })}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <div className="space-y-3 text-sm leading-6 text-muted">
              <p>{t("The provider resources were rechecked against this deployment’s management ID.")}</p>
              <p>{t("This removes the {kind} and its managed resources. The linked Sliver server remains available.", { kind: kindLabel })}</p>
              {destroyPlan ? <p className="text-xs">{t("Review expires {time}.", { time: new Date(destroyPlan.expiresAt).toLocaleTimeString(language) })}</p> : null}
            </div>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button isDisabled={pending === "destroy"} variant="tertiary" onPress={() => setDestroyPlan(null)}>{t("Cancel")}</Button>
            <Button isPending={pending === "destroy"} variant="danger" onPress={() => void executeDestroy()}>{t("Terminate {kind}", { kind: kindLabel })}</Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  </Card>;
}

function DeploymentWizard({
  api,
  snapshot,
  onCancel,
  onActiveDeploymentChange,
  onActivityChange,
  onBeginCardAction,
  onCreated,
  onFeedback,
  onFinishCardAction,
  onRefresh,
  onShowCredentials,
}: {
  readonly api: CloudDeploymentAPI;
  readonly snapshot: CloudDeploymentSnapshot;
  readonly onCancel: () => void;
  readonly onActiveDeploymentChange: (deploymentId: string | null) => void;
  readonly onActivityChange: (active: boolean) => void;
  readonly onBeginCardAction: (deploymentId: string, action: CloudDeploymentCardAction) => boolean;
  readonly onCreated: (name: string) => Promise<void>;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onFinishCardAction: (deploymentId: string, action: CloudDeploymentCardAction) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onShowCredentials: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  const language = useApplicationLanguage();
  const textRef = useRef(t);
  textRef.current = t;
  const [step, setStep] = useState(0);
  const [provider, setProvider] = useState<CloudProvider>("aws");
  const [credentialId, setCredentialId] = useState(firstCredentialId(snapshot.credentials, "aws"));
  const [name, setName] = useState("");
  const [operatorName, setOperatorName] = useState("operator");
  const [sshPort, setSshPort] = useState("22");
  const [multiplayerPort, setMultiplayerPort] = useState("31337");
  const [sshCidrs, setSshCidrs] = useState("");
  const [operatorCidrs, setOperatorCidrs] = useState("");
  const [egressIpv4Detection, setEgressIpv4Detection] = useState<EgressIpv4Detection>({ status: "loading" });
  const [useElasticIp, setUseElasticIp] = useState(true);
  const [usePublicIp, setUsePublicIp] = useState(true);
  const [aws, setAws] = useState<AwsDeploymentDraft>(INITIAL_AWS_DEPLOYMENT);
  const [awsOptions, setAwsOptions] = useState<AwsDeploymentOptions | null>(null);
  const [awsOptionsError, setAwsOptionsError] = useState<string | null>(null);
  const [isLoadingAwsOptions, setIsLoadingAwsOptions] = useState(false);
  const [awsDiscoveryAttempt, setAwsDiscoveryAttempt] = useState(0);
  const [azure, setAzure] = useState<AzureDeploymentDraft>(INITIAL_AZURE_DEPLOYMENT);
  const [azureOptions, setAzureOptions] = useState<AzureDeploymentOptions | null>(null);
  const [azureOptionsError, setAzureOptionsError] = useState<string | null>(null);
  const [isLoadingAzureOptions, setIsLoadingAzureOptions] = useState(false);
  const [azureDiscoveryAttempt, setAzureDiscoveryAttempt] = useState(0);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [deploymentStarted, setDeploymentStarted] = useState(false);
  const [activeDeploymentId, setActiveDeploymentId] = useState<string | null>(null);
  const deploymentBaseline = useRef<ReadonlySet<string>>(new Set());
  const awsDiscoverySequence = useRef(0);
  const azureOptionsDiscoverySequence = useRef(0);
  const sshCidrsTouched = useRef(false);
  const operatorCidrsTouched = useRef(false);

  const credentials = snapshot.credentials.filter((credential) => credential.provider === provider);
  const chosenCredential = snapshot.credentials.find((credential) => credential.id === credentialId);
  const region = awsRegion(chosenCredential);
  const location = azureLocation(chosenCredential);
  const effectiveSshPort = provider === "azure" ? String(AZURE_SSH_PORT) : sshPort;
  const transcript = activeDeploymentId
    ? snapshot.provisioningTranscripts.find(({ deploymentId }) => deploymentId === activeDeploymentId)
    : undefined;
  const activeDeployment = activeDeploymentId
    ? snapshot.state.deployments.find(({ id }) => id === activeDeploymentId)
    : undefined;

  useEffect(() => {
    if (!deploymentStarted || activeDeploymentId) return;
    const transcriptMatch = snapshot.provisioningTranscripts.find(
      ({ deploymentId }) => !deploymentBaseline.current.has(deploymentId),
    );
    const deploymentMatch = transcriptMatch
      ? snapshot.state.deployments.find(({ id }) => id === transcriptMatch.deploymentId)
      : snapshot.state.deployments.find((deployment) =>
          !deploymentBaseline.current.has(deployment.id) &&
          deployment.name === name.trim() &&
          deployment.provider === provider &&
          deployment.credentialId === credentialId
        );
    if (!deploymentMatch) return;
    setActiveDeploymentId(deploymentMatch.id);
    onActiveDeploymentChange(deploymentMatch.id);
  }, [
    activeDeploymentId,
    credentialId,
    deploymentStarted,
    name,
    onActiveDeploymentChange,
    provider,
    snapshot.provisioningTranscripts,
    snapshot.state.deployments,
  ]);

  useEffect(() => {
    let isActive = true;
    void api.detectCurrentEgressIpv4().then((result) => {
      if (!isActive) return;
      if (!result.ok || !result.value) {
        setEgressIpv4Detection({
          status: "failed",
          error: result.error
            ? textRef.current("{error} Enter the source CIDRs manually before continuing.", { error: result.error })
            : textRef.current("Enter the source CIDRs manually before continuing."),
        });
        return;
      }

      const cidr = result.value.cidr;
      if (!sshCidrsTouched.current) {
        setSshCidrs((current) => current.trim().length === 0 ? cidr : current);
      }
      if (!operatorCidrsTouched.current) {
        setOperatorCidrs((current) => current.trim().length === 0 ? cidr : current);
      }
      setEgressIpv4Detection({ status: "success", cidr });
    }).catch(() => {
      if (!isActive) return;
      setEgressIpv4Detection({
        status: "failed",
        error: textRef.current("Enter the source CIDRs manually before continuing."),
      });
    });

    return () => {
      isActive = false;
    };
  }, [api]);

  useEffect(() => {
    if (step !== 1 || provider !== "aws" || !credentialId || !region) return;
    const sequence = awsDiscoverySequence.current + 1;
    awsDiscoverySequence.current = sequence;
    setAwsOptions(null);
    setAwsOptionsError(null);
    setIsLoadingAwsOptions(true);
    void api.discoverAwsOptions({ credentialId, region }).then((result) => {
      if (awsDiscoverySequence.current !== sequence) return;
      if (!result.ok || !result.value) {
        setAwsOptionsError(result.error ?? textRef.current("AWS infrastructure options could not be loaded."));
        return;
      }
      setAwsOptions(result.value);
      setAws((current) => reconcileAwsDraft(current, result.value));
    }).catch((error: unknown) => {
      if (awsDiscoverySequence.current === sequence) setAwsOptionsError(errorMessage(error));
    }).finally(() => {
      if (awsDiscoverySequence.current === sequence) setIsLoadingAwsOptions(false);
    });
    return () => {
      if (awsDiscoverySequence.current === sequence) awsDiscoverySequence.current += 1;
    };
  }, [api, awsDiscoveryAttempt, credentialId, provider, region, step]);

  useEffect(() => {
    if (step !== 1 || provider !== "azure" || !credentialId || !location) return;
    const sequence = azureOptionsDiscoverySequence.current + 1;
    azureOptionsDiscoverySequence.current = sequence;
    setAzureOptions(null);
    setAzureOptionsError(null);
    setIsLoadingAzureOptions(true);
    void api.discoverAzureOptions({ credentialId, location }).then((result) => {
      if (azureOptionsDiscoverySequence.current !== sequence) return;
      if (!result.ok || !result.value) {
        setAzureOptionsError(result.error ?? textRef.current("Azure infrastructure options could not be loaded."));
        return;
      }
      setAzureOptions(result.value);
      setAzure((current) => reconcileAzureDraft(current, result.value));
    }).catch((error: unknown) => {
      if (azureOptionsDiscoverySequence.current === sequence) setAzureOptionsError(errorMessage(error));
    }).finally(() => {
      if (azureOptionsDiscoverySequence.current === sequence) setIsLoadingAzureOptions(false);
    });
    return () => {
      if (azureOptionsDiscoverySequence.current === sequence) azureOptionsDiscoverySequence.current += 1;
    };
  }, [api, azureDiscoveryAttempt, credentialId, location, provider, step]);

  const changeProvider = (nextProvider: CloudProvider): void => {
    setProvider(nextProvider);
    setCredentialId(firstCredentialId(snapshot.credentials, nextProvider));
    setValidationError(null);
  };

  const currentValidationValues = {
    provider,
    credentialId,
    name,
    operatorName,
    sshPort: effectiveSshPort,
    multiplayerPort,
    sshCidrs,
    operatorCidrs,
    aws,
    awsOptions,
    azure,
    azureOptions,
    location,
  };

  const next = (): void => {
    const error = validateDeploymentStep(step, currentValidationValues);
    if (error) {
      setValidationError(localizedDeploymentValidation(error, t));
      return;
    }
    setValidationError(null);
    setStep((value) => Math.min(3, value + 1));
  };

  const create = async (): Promise<void> => {
    const error = validateDeploymentStep(2, currentValidationValues);
    if (error) {
      setValidationError(localizedDeploymentValidation(error, t));
      setStep(error.includes("CIDR") || error.includes("port") ? 2 : 1);
      return;
    }

    const input = deploymentInput({
      provider,
      credentialId,
      expectedRevision: snapshot.state.revision,
      name: name.trim(),
      operatorName: operatorName.trim(),
      region,
      location,
      sshPort: Number(effectiveSshPort),
      multiplayerPort: Number(multiplayerPort),
      sshCidrs: parseCidrs(sshCidrs),
      operatorCidrs: parseCidrs(operatorCidrs),
      useElasticIp,
      usePublicIp,
      aws,
      azure,
    });

    deploymentBaseline.current = new Set(snapshot.state.deployments.map(({ id }) => id));
    setActiveDeploymentId(null);
    onActiveDeploymentChange(null);
    setDeploymentStarted(true);
    setStep(3);
    setIsCreating(true);
    onActivityChange(true);
    try {
      const result = await api.createDeployment(input);
      if (!result.ok || !result.value) {
        setValidationError(result.error ?? textRef.current("The deployment request was rejected."));
        return;
      }
      await onCreated(input.name);
    } catch (caught) {
      const detail = errorMessage(caught);
      setValidationError(detail);
      onFeedback({ tone: "danger", title: textRef.current("Deployment failed"), detail });
    } finally {
      setIsCreating(false);
      onActivityChange(false);
    }
  };

  if (deploymentStarted) {
    if (activeDeployment) {
      return (
        <DeploymentCard
          api={api}
          credential={snapshot.credentials.find(({ id }) => id === activeDeployment.credentialId)}
          deployment={activeDeployment}
          hasSshCredential={snapshot.credentials.some(({ id, provider: credentialProvider }) => (
            id === activeDeployment.credentialId && credentialProvider === activeDeployment.provider
          ))}
          isDeploymentView
          revision={snapshot.state.revision}
          refreshError={snapshot.refreshErrors.find(({ deploymentId }) => deploymentId === activeDeployment.id)?.message}
          {...(transcript ? { transcript } : {})}
          onBeginCardAction={onBeginCardAction}
          onFeedback={onFeedback}
          onFinishCardAction={onFinishCardAction}
          onRefresh={onRefresh}
          onTerminated={onCancel}
        />
      );
    }
    return (
      <PendingDeploymentCard
        error={validationError}
        name={name.trim() || t("New server")}
        provider={provider}
      />
    );
  }

  return (
    <Card>
      <Card.Header>
        <Card.Title>{t("New Deployment")}</Card.Title>
        <Card.Description>{t("Review the provider, infrastructure, and ingress policy before provisioning.")}</Card.Description>
      </Card.Header>
      <Card.Content className="space-y-6">
        <DeploymentStepper
          currentStep={step}
          onStepChange={(nextStep) => {
            if (nextStep < step) {
              setStep(nextStep);
              setValidationError(null);
            }
          }}
        />

        {validationError ? <InlineMessage tone="danger" title={t("Check this step")} detail={validationError} /> : null}

        {step === 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            <CloudNativeSelect
              label={t("Provider")}
              value={provider}
              options={[
                { value: "aws", label: "AWS EC2" },
                { value: "azure", label: "Microsoft Azure" },
              ]}
              onChange={(value) => {
                if (value === "aws" || value === "azure") changeProvider(value);
              }}
            />
            <CloudNativeSelect
              description={credentials.length === 0 ? t("Add credentials before continuing.") : undefined}
              label={t("Credential")}
              value={credentialId}
              options={credentials.map((credential) => ({ value: credential.id, label: credential.label }))}
              placeholder={t("Choose a credential")}
              onChange={setCredentialId}
            />
            <CloudTextField label={t("Deployment Name")} placeholder="red-team-control" value={name} onChange={setName} />
            <CloudTextField
              description={t("Used for the generated Sliver operator profile.")}
              label={t("Operator Name")}
              placeholder="operator"
              value={operatorName}
              onChange={setOperatorName}
            />
            {credentials.length === 0 ? (
              <Button className="md:col-span-2 md:w-fit" variant="outline" onPress={onShowCredentials}>
                {t("Add {provider} Credentials", { provider: providerLabel(provider) })}
              </Button>
            ) : null}
          </div>
        ) : null}

        {step === 1 && provider === "aws" ? (
          <AwsInfrastructureFields
            draft={aws}
            error={awsOptionsError}
            isLoading={isLoadingAwsOptions}
            options={awsOptions}
            region={region}
            useElasticIp={useElasticIp}
            onChange={setAws}
            onElasticIpChange={setUseElasticIp}
            onRetry={() => setAwsDiscoveryAttempt((value) => value + 1)}
          />
        ) : null}

        {step === 1 && provider === "azure" ? (
          <AzureInfrastructureFields
            draft={azure}
            error={azureOptionsError}
            isLoading={isLoadingAzureOptions}
            location={location}
            options={azureOptions}
            usePublicIp={usePublicIp}
            onChange={setAzure}
            onPublicIpChange={setUsePublicIp}
            onRetry={() => setAzureDiscoveryAttempt((value) => value + 1)}
          />
        ) : null}

        {step === 2 ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              {egressIpv4Detection.status === "loading" ? (
                <InlineMessage
                  tone="info"
                  title={t("Detecting current egress IPv4")}
                  detail={t("The detected address will be added to both source lists as a /32.")}
                />
              ) : null}
              {egressIpv4Detection.status === "success" ? (
                <InlineMessage
                  tone="success"
                  title={t("Current egress IPv4 detected")}
                  detail={t("{cidr} was added to any empty, untouched source lists. You can edit either list before deployment.", { cidr: egressIpv4Detection.cidr })}
                />
              ) : null}
              {egressIpv4Detection.status === "failed" ? (
                <InlineMessage
                  tone="warning"
                  title={t("Current egress IPv4 unavailable")}
                  detail={egressIpv4Detection.error}
                />
              ) : null}
            </div>
            <CloudTextField
              description={provider === "azure" ? t("Azure platform images use the standard SSH port.") : undefined}
              inputMode="numeric"
              isReadOnly={provider === "azure"}
              label={t("SSH Port")}
              value={effectiveSshPort}
              onChange={setSshPort}
            />
            <CloudTextField inputMode="numeric" label={t("Sliver Multiplayer Port")} value={multiplayerPort} onChange={setMultiplayerPort} />
            <CloudTextArea
              description={t("One IPv4 or IPv6 CIDR per line. Internet-wide /0 access is not created automatically.")}
              label={t("SSH Source CIDRs")}
              placeholder={"203.0.113.8/32\n2001:db8::1/128"}
              value={sshCidrs}
              onChange={(value) => {
                sshCidrsTouched.current = true;
                setSshCidrs(value);
              }}
            />
            <CloudTextArea
              description={t("These sources can reach the generated Sliver operator endpoint.")}
              label={t("Operator Source CIDRs")}
              placeholder={"203.0.113.8/32\n2001:db8::1/128"}
              value={operatorCidrs}
              onChange={(value) => {
                operatorCidrsTouched.current = true;
                setOperatorCidrs(value);
              }}
            />
          </div>
        ) : null}

        {step === 3 ? (
          <div className="grid gap-4 md:grid-cols-2">
            <ReviewGroup title={t("Identity")} rows={[
              [t("Name"), name.trim()],
              [t("Provider"), providerLabel(provider)],
              [t("Credential"), chosenCredential?.label ?? t("Not selected")],
              [t("Operator"), operatorName.trim()],
            ]} />
            <ReviewGroup title={t("Network Policy")} rows={[
              ["SSH", t("TCP {port} · {sources}", { port: effectiveSshPort, sources: sourceCountText(parseCidrs(sshCidrs).length, language, t) })],
              [t("Multiplayer"), t("TCP {port} · {sources}", { port: multiplayerPort, sources: sourceCountText(parseCidrs(operatorCidrs).length, language, t) })],
              [t("Stable Address"), provider === "aws"
                ? (useElasticIp ? t("Elastic IP") : t("Private instance address"))
                : (usePublicIp ? t("Azure public IP") : t("Private VM address"))],
            ]} />
            <div className="md:col-span-2">
              <InlineMessage
                tone="info"
                title={t("What happens next")}
                detail={t("The provider assets are tagged with a unique management ID, Sliver is installed as a Linux daemon, and the generated operator config is copied into the local GUI config directory.")}
              />
            </div>
          </div>
        ) : null}
      </Card.Content>
      <Card.Footer className="flex justify-between gap-3">
        <Button variant="tertiary" onPress={step === 0 ? onCancel : () => { setStep((value) => Math.max(0, value - 1)); setValidationError(null); }}>
          {step === 0 ? t("Cancel") : t("Back")}
        </Button>
        {step < 3 ? (
          <Button
            isDisabled={
              (step === 0 && credentials.length === 0) ||
              (step === 1 && provider === "aws" && (isLoadingAwsOptions || Boolean(awsOptionsError) || !awsOptions)) ||
              (step === 1 && provider === "azure" && (isLoadingAzureOptions || Boolean(azureOptionsError) || !azureOptions))
            }
            variant="primary"
            onPress={next}
          >
            {t("Continue")}
          </Button>
        ) : (
          <Button isPending={isCreating} variant="primary" onPress={() => void create()}>{t("Deploy Sliver Server")}</Button>
        )}
      </Card.Footer>
    </Card>
  );
}

function sourceCountText(
  count: number,
  language: ReturnType<typeof useApplicationLanguage>,
  t: ReturnType<typeof useCloudDeploymentMiddleText>,
): string {
  const form = new Intl.PluralRules(language).select(count);
  const phrase = form === "one" ? "{count} source"
    : form === "few" ? "{count} sources few"
      : form === "many" ? "{count} sources many"
        : "{count} sources";
  return t(phrase, { count: count.toLocaleString(language) });
}

function localizedDeploymentValidation(error: string, t: ReturnType<typeof useCloudDeploymentMiddleText>): string {
  const provider = /^Choose a (.+) credential\.$/u.exec(error)?.[1];
  if (provider) return t("Choose a {provider} credential.", { provider });
  const sshPort = /^Azure deployments require SSH port (\d+)\.$/u.exec(error)?.[1];
  if (sshPort) return t("Azure deployments require SSH port {port}.", { port: sshPort });
  return isCloudDeploymentMiddlePhrase(error) ? t(error) : error;
}

function DeploymentStepper({
  currentStep,
  onStepChange,
}: {
  readonly currentStep: number;
  readonly onStepChange?: (step: number) => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  return (
    <Stepper
      aria-label={t("Deployment setup progress")}
      className="w-full"
      currentStep={currentStep}
      {...(onStepChange ? { onStepChange } : {})}
    >
      {[
        [t("Provider"), t("Account")],
        [t("Infrastructure"), t("Compute")],
        [t("Access"), t("Firewall")],
        [t("Deployment"), t("Provision")],
      ].map(([title, description]) => (
        <Stepper.Step key={title}>
          <Stepper.Indicator />
          <Stepper.Content>
            <Stepper.Title>{title}</Stepper.Title>
            <Stepper.Description>{description}</Stepper.Description>
          </Stepper.Content>
          <Stepper.Separator />
        </Stepper.Step>
      ))}
    </Stepper>
  );
}

function PendingDeploymentCard({
  error,
  name,
  provider,
}: {
  readonly error: string | null;
  readonly name: string;
  readonly provider: CloudProvider;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  return (
    <Card>
      <Card.Header className="flex-row items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-tertiary text-muted">
          <FontAwesomeIcon aria-hidden icon={providerIcon(provider)} />
        </span>
        <div className="min-w-0 flex-1">
          <Card.Title className="truncate">{name}</Card.Title>
          <Card.Description>{providerLabel(provider)} · {t("Preparing managed resources")}</Card.Description>
        </div>
        <Chip color={error ? "danger" : "warning"} size="sm" variant="soft">
          {error ? t("Failed") : t("Provisioning")}
        </Chip>
      </Card.Header>
      <Card.Content className="space-y-6">
        <DeploymentStepper currentStep={3} />
        <ProgressBar aria-label={t("{name} deployment progress", { name })} value={error ? 100 : 4}>
          <div className="mb-2 flex items-center justify-between gap-3 text-xs">
            <span className="font-medium text-foreground">{error ? t("Deployment failed") : t("Creating deployment record")}</span>
            <ProgressBar.Output className="tabular-nums text-muted">{error ? "100%" : "4%"}</ProgressBar.Output>
          </div>
          <ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track>
        </ProgressBar>
        {error ? <InlineMessage tone="danger" title={t("Deployment failed")} detail={error} /> : null}
        <div className="grid h-64 place-items-center rounded-xl border border-default bg-black text-xs text-zinc-400">
          {t("SSH output will appear after the provider status checks pass.")}
        </div>
      </Card.Content>
    </Card>
  );
}

function AwsInfrastructureFields({
  draft,
  error,
  isLoading,
  options,
  region,
  useElasticIp,
  onChange,
  onElasticIpChange,
  onRetry,
}: {
  readonly draft: AwsDeploymentDraft;
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly options: AwsDeploymentOptions | null;
  readonly region: string;
  readonly useElasticIp: boolean;
  readonly onChange: (draft: AwsDeploymentDraft) => void;
  readonly onElasticIpChange: (selected: boolean) => void;
  readonly onRetry: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  const language = useApplicationLanguage();
  if (isLoading) {
    return (
      <div aria-live="polite" className="grid gap-4 md:grid-cols-2">
        <p className="sr-only">{t("Loading AWS infrastructure options")}</p>
        {Array.from({ length: 8 }, (_, index) => (
          <div className="space-y-2" key={index}>
            <Skeleton className="h-3 w-28 rounded-lg" />
            <Skeleton className="h-11 w-full rounded-xl" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-3">
        <InlineMessage tone="danger" title={t("AWS discovery failed")} detail={error} />
        <Button variant="outline" onPress={onRetry}>{t("Try Again")}</Button>
      </div>
    );
  }

  if (!options) return <div />;

  const instanceTypes = supportedInstanceTypes(options);
  const selectedInstance = instanceTypes.find(({ name }) => name === draft.instanceType);
  const images = compatibleImages(options.images, selectedInstance?.architecture);
  const selectedImage = images.find(({ id }) => id === draft.imageId);
  const selectedVpcValue = draft.networkMode === "managed" ? MANAGED_VPC_OPTION : draft.vpcId;
  const subnets = options.subnets.filter(({ vpcId }) => vpcId === draft.vpcId);
  const selectedSubnet = subnets.find(({ id }) => id === draft.subnetId);
  const usableKeyPairs = options.keyPairs.filter(({ isCredentialMatch }) => isCredentialMatch);
  const selectedKeyValue = draft.sshKeyMode === "managed" ? MANAGED_KEY_OPTION : draft.existingKeyPairName;
  const selectedKey = usableKeyPairs.find(({ name }) => name === draft.existingKeyPairName);

  const selectInstanceType = (instanceType: string): void => {
    const architecture = instanceTypes.find(({ name }) => name === instanceType)?.architecture;
    const nextImages = compatibleImages(options.images, architecture);
    const imageStillCompatible = nextImages.some(({ id }) => id === draft.imageId);
    const nextImage = imageStillCompatible
      ? nextImages.find(({ id }) => id === draft.imageId)
      : preferredImage(nextImages);
    onChange({
      ...draft,
      instanceType,
      imageId: nextImage?.id ?? "",
      ...(imageStillCompatible ? {} : { sshUsername: nextImage?.sshUsername ?? draft.sshUsername }),
    });
  };

  const selectVpc = (value: string): void => {
    if (value === MANAGED_VPC_OPTION) {
      onChange({ ...draft, networkMode: "managed", vpcId: "", subnetId: "" });
      return;
    }
    const nextSubnets = options.subnets.filter(({ vpcId }) => vpcId === value);
    onChange({
      ...draft,
      networkMode: "existing",
      vpcId: value,
      subnetId: nextSubnets.some(({ id }) => id === draft.subnetId)
        ? draft.subnetId
        : preferredSubnet(nextSubnets)?.id ?? "",
    });
  };

  const selectKey = (value: string | number): void => {
    if (value === MANAGED_KEY_OPTION) {
      onChange({ ...draft, sshKeyMode: "managed", existingKeyPairName: "" });
      return;
    }
    if (typeof value === "string") {
      onChange({ ...draft, sshKeyMode: "existing", existingKeyPairName: value });
    }
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <CloudTextField isReadOnly label={t("Region")} value={region} onChange={() => undefined} />
      <CloudRichSelect
        label={t("Instance Type")}
        options={instanceTypes.map((instance) => ({
          value: instance.name,
          label: instance.name,
          description: t("{cpu} vCPU · {memory} · {architecture}", { cpu: instance.vCpuCount.toLocaleString(language), memory: formatMemory(instance.memoryMiB), architecture: architectureLabel(instance.architecture) }),
        }))}
        placeholder={t("Choose an instance type")}
        selectedDescription={selectedInstance
          ? t("{cpu} vCPU · {memory} · {architecture}", { cpu: selectedInstance.vCpuCount.toLocaleString(language), memory: formatMemory(selectedInstance.memoryMiB), architecture: architectureLabel(selectedInstance.architecture) })
          : undefined}
        value={draft.instanceType}
        onChange={selectInstanceType}
      />

      <div className="flex min-h-16 items-center rounded-2xl bg-surface-secondary px-4 py-3 md:col-span-2">
        <Switch
          className="w-full justify-between"
          isSelected={draft.imageMode === "manual"}
          onChange={(manual) => onChange({ ...draft, imageMode: manual ? "manual" : "catalog" })}
        >
          <Switch.Content>
            <Label>{t("Enter AMI manually")}</Label>
            <Description>{t("Use a specific AMI ID instead of a verified Ubuntu or Amazon Linux image.")}</Description>
          </Switch.Content>
          <Switch.Control><Switch.Thumb /></Switch.Control>
        </Switch>
      </div>

      {draft.imageMode === "manual" ? (
        <div className="md:col-span-2">
          <CloudTextField
            description={t("The AMI architecture must match the selected instance type.")}
            label="AMI ID"
            placeholder="ami-0123456789abcdef0"
            value={draft.manualImageId}
            onChange={(manualImageId) => onChange({ ...draft, manualImageId })}
          />
        </div>
      ) : (
        <div className="md:col-span-2">
          <CloudRichSelect
            description={t("Images are filtered to the selected instance architecture.")}
            label={t("Machine Image")}
            options={images.map((image) => ({
              value: image.id,
              label: imageLabel(image),
              description: imageDescription(image),
            }))}
            placeholder={images.length === 0 ? t("No compatible images") : t("Choose an image")}
            selectedDescription={selectedImage ? imageDescription(selectedImage) : undefined}
            value={draft.imageId}
            onChange={(imageId) => {
              const image = images.find(({ id }) => id === imageId);
              onChange({ ...draft, imageId, sshUsername: image?.sshUsername ?? draft.sshUsername });
            }}
          />
        </div>
      )}

      <CloudTextField
        description={draft.imageMode === "manual"
          ? t("Enter the default Linux account configured by this AMI.")
          : t("Expected by the selected image{account}.", { account: selectedImage?.sshUsername ? ` (${selectedImage.sshUsername})` : "" })}
        label={t("Linux SSH Username")}
        placeholder={selectedImage?.sshUsername ?? "ubuntu"}
        value={draft.sshUsername}
        onChange={(sshUsername) => onChange({ ...draft, sshUsername })}
      />

      <CloudRichSelect
        label="VPC"
        options={[
          {
            value: MANAGED_VPC_OPTION,
            label: t("Create a new VPC"),
            description: t("Cloud Deployment creates and tags an isolated VPC and subnet."),
          },
          ...options.vpcs.map((vpc) => ({
            value: vpc.id,
            label: vpc.name ? `${vpc.name} · ${vpc.id}` : vpc.id,
            description: [vpc.cidrBlock, vpc.isDefault ? t("Default VPC") : null].filter(Boolean).join(" · "),
          })),
        ]}
        placeholder={t("Choose a VPC")}
        selectedDescription={draft.networkMode === "managed"
          ? t("A new GUID-tagged network")
          : [options.vpcs.find(({ id }) => id === draft.vpcId)?.cidrBlock, options.vpcs.find(({ id }) => id === draft.vpcId)?.isDefault ? t("Default VPC") : null].filter(Boolean).join(" · ")}
        value={selectedVpcValue}
        onChange={selectVpc}
      />

      {draft.networkMode === "existing" ? (
        <CloudRichSelect
          description={t("Only subnets from the selected VPC are shown.")}
          isDisabled={!draft.vpcId || subnets.length === 0}
          label={t("Subnet")}
          options={subnets.map((subnet) => ({
            value: subnet.id,
            label: subnet.name ? `${subnet.name} · ${subnet.id}` : subnet.id,
            description: [subnet.availabilityZone, subnet.cidrBlock, subnet.mapPublicIpOnLaunch ? t("Public IP on launch") : t("Private addressing")].filter(Boolean).join(" · "),
          }))}
          placeholder={draft.vpcId && subnets.length === 0 ? t("No subnets available") : t("Choose a subnet")}
          selectedDescription={selectedSubnet
            ? [selectedSubnet.availabilityZone, selectedSubnet.cidrBlock].filter(Boolean).join(" · ")
            : undefined}
          value={draft.subnetId}
          onChange={(subnetId) => onChange({ ...draft, subnetId })}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 md:col-span-1 md:grid-cols-1 lg:grid-cols-2">
          <CloudTextField label={t("VPC CIDR")} placeholder="10.0.0.0/16" value={draft.managedVpcCidr} onChange={(managedVpcCidr) => onChange({ ...draft, managedVpcCidr })} />
          <CloudTextField label={t("Subnet CIDR")} placeholder="10.0.1.0/24" value={draft.managedSubnetCidr} onChange={(managedSubnetCidr) => onChange({ ...draft, managedSubnetCidr })} />
        </div>
      )}

      <CloudRichSelect
        description={usableKeyPairs.length === 0
          ? t("No existing AWS key pair matches this credential's private key.")
          : t("Only AWS key pairs matching this credential's private key are available.")}
        label={t("SSH Key")}
        options={[
          {
            value: MANAGED_KEY_OPTION,
            label: t("Credential key (managed)"),
            description: t("Import and GUID-tag the {type} public key stored with this credential.", { type: options.credentialKey.type }),
          },
          ...options.keyPairs.map((keyPair) => ({
            value: keyPair.name,
            label: keyPair.name,
            description: keyPair.isCredentialMatch
              ? [keyPair.keyType, shortFingerprint(keyPair.fingerprint), t("Matches credential key")].filter(Boolean).join(" · ")
              : t("Unavailable — public key does not match this credential."),
            isDisabled: !keyPair.isCredentialMatch,
          })),
        ]}
        placeholder={t("Choose an SSH key")}
        selectedDescription={draft.sshKeyMode === "managed"
          ? t("A new tagged AWS key pair")
          : [selectedKey?.keyType, shortFingerprint(selectedKey?.fingerprint), t("Existing matching key")].filter(Boolean).join(" · ")}
        value={selectedKeyValue}
        onChange={selectKey}
      />

      <CloudTextField inputMode="numeric" label={t("Root Volume (GiB)")} value={draft.volumeSizeGiB} onChange={(volumeSizeGiB) => onChange({ ...draft, volumeSizeGiB })} />

      <div className="flex min-h-16 items-center rounded-2xl bg-surface-secondary px-4 py-3 md:col-span-2">
        <Switch className="w-full justify-between" isSelected={useElasticIp} onChange={onElasticIpChange}>
          <Switch.Content>
            <Label>{t("Elastic IP")}</Label>
            <Description>{t("Keep the operator endpoint stable and publicly routable. Turn this off only when this computer can reach the VPC private address.")}</Description>
          </Switch.Content>
          <Switch.Control><Switch.Thumb /></Switch.Control>
        </Switch>
      </div>
    </div>
  );
}

function AzureInfrastructureFields({
  draft,
  error,
  isLoading,
  location,
  options,
  usePublicIp,
  onChange,
  onPublicIpChange,
  onRetry,
}: {
  readonly draft: AzureDeploymentDraft;
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly location: string;
  readonly options: AzureDeploymentOptions | null;
  readonly usePublicIp: boolean;
  readonly onChange: (draft: AzureDeploymentDraft) => void;
  readonly onPublicIpChange: (value: boolean) => void;
  readonly onRetry: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  if (isLoading) {
    return (
      <div aria-live="polite" className="grid gap-4 md:grid-cols-2">
        <p className="sr-only">{t("Loading Azure infrastructure options")}</p>
        {Array.from({ length: 8 }, (_, index) => (
          <div className="space-y-2" key={index}>
            <Skeleton className="h-3 w-28 rounded-lg" />
            <Skeleton className="h-11 w-full rounded-xl" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-3">
        <InlineMessage tone="danger" title={t("Azure discovery failed")} detail={error} />
        <Button variant="outline" onPress={onRetry}>{t("Try Again")}</Button>
      </div>
    );
  }

  if (!options) return <div />;

  const selectedVnetValue = draft.networkMode === "managed" ? MANAGED_AZURE_VNET_OPTION : draft.vnetId;
  const selectedVnet = options.virtualNetworks.find(({ id }) => id === draft.vnetId);
  const subnets = options.subnets.filter(({ vnetId }) => vnetId === draft.vnetId);
  const selectedSubnet = subnets.find(({ id }) => id === draft.subnetId);

  const selectVnet = (value: string): void => {
    if (value === MANAGED_AZURE_VNET_OPTION) {
      onChange({ ...draft, networkMode: "managed", vnetId: "", subnetId: "" });
      return;
    }
    const nextSubnets = options.subnets.filter(({ vnetId }) => vnetId === value);
    onChange({
      ...draft,
      networkMode: "existing",
      vnetId: value,
      subnetId: nextSubnets.some(({ id }) => id === draft.subnetId)
        ? draft.subnetId
        : nextSubnets[0]?.id ?? "",
    });
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <CloudTextField
        description={t("Inherited from the selected Azure CLI credential.")}
        isReadOnly
        label={t("Location")}
        value={location}
        onChange={() => undefined}
      />
      <CloudTextField
        description={t("Azure VM size available in the selected subscription and location.")}
        label={t("VM Size")}
        placeholder="Standard_B2s"
        value={draft.vmSize}
        onChange={(vmSize) => onChange({ ...draft, vmSize })}
      />
      <CloudTextField
        description={t("Publisher:offer:sku:version or a managed-image resource ID.")}
        label={t("Image Reference")}
        placeholder="Canonical:ubuntu-24_04-lts:server:latest"
        value={draft.imageReference}
        onChange={(imageReference) => onChange({ ...draft, imageReference })}
      />
      <CloudTextField
        description={t("Linux account provisioned with the selected or generated SSH public key.")}
        label={t("Linux SSH Username")}
        placeholder="azureuser"
        value={draft.sshUsername}
        onChange={(sshUsername) => onChange({ ...draft, sshUsername })}
      />
      <CloudRichSelect
        description={t("Choose a discovered VNet or create a tagged isolated network.")}
        label={t("Virtual Network")}
        value={selectedVnetValue}
        options={[
          {
            value: MANAGED_AZURE_VNET_OPTION,
            label: t("Create a new managed VNet"),
            description: t("Cloud Deployment creates and tags an isolated VNet and subnet."),
          },
          ...options.virtualNetworks.map((vnet) => ({
            value: vnet.id,
            label: `${vnet.name} · ${vnet.resourceGroupName}`,
            description: vnet.addressPrefixes.join(", ") || vnet.location,
          })),
        ]}
        selectedDescription={draft.networkMode === "managed"
          ? t("A new GUID-tagged Azure virtual network")
          : selectedVnet?.addressPrefixes.join(", ")}
        onChange={selectVnet}
      />
      <CloudTextField
        description={t("30 to 4095 GiB.")}
        inputMode="numeric"
        label={t("OS Disk (GiB)")}
        value={draft.osDiskSizeGiB}
        onChange={(osDiskSizeGiB) => onChange({ ...draft, osDiskSizeGiB })}
      />
      {draft.networkMode === "managed" ? (
        <>
          <CloudTextField
            description={t("Canonical private IPv4 CIDR between /16 and /28.")}
            label={t("Managed VNet CIDR")}
            placeholder="10.0.0.0/16"
            value={draft.managedVnetCidr}
            onChange={(managedVnetCidr) => onChange({ ...draft, managedVnetCidr })}
          />
          <CloudTextField
            description={t("Must be contained by the managed VNet CIDR.")}
            label={t("Managed Subnet CIDR")}
            placeholder="10.0.1.0/24"
            value={draft.managedSubnetCidr}
            onChange={(managedSubnetCidr) => onChange({ ...draft, managedSubnetCidr })}
          />
        </>
      ) : (
        <CloudRichSelect
          description={t("Only subnets from the selected VNet are shown.")}
          isDisabled={!draft.vnetId || subnets.length === 0}
          label={t("Subnet")}
          options={subnets.map((subnet) => ({
            value: subnet.id,
            label: `${subnet.name} · ${subnet.resourceGroupName}`,
            description: subnet.addressPrefixes.join(", ") || subnet.id,
          }))}
          placeholder={draft.vnetId && subnets.length === 0 ? t("No subnets available") : t("Choose a subnet")}
          selectedDescription={selectedSubnet?.addressPrefixes.join(", ")}
          value={draft.subnetId}
          onChange={(subnetId) => onChange({ ...draft, subnetId })}
        />
      )}
      <div className="flex min-h-16 items-center rounded-2xl bg-surface-secondary px-4 py-3 md:col-span-2">
        <Switch className="w-full justify-between" isSelected={usePublicIp} onChange={onPublicIpChange}>
          <Switch.Content>
            <Label>{t("Public IP")}</Label>
            <Description>{t("Attach a tagged Standard public IP for SSH and the Sliver operator endpoint. Turn this off only when this computer can reach the VNet private address.")}</Description>
          </Switch.Content>
          <Switch.Control><Switch.Thumb /></Switch.Control>
        </Switch>
      </div>
    </div>
  );
}

function DeploymentCard({
  actionRequest,
  api,
  credential,
  deployment,
  hasSshCredential,
  isDeploymentView = false,
  revision,
  refreshError,
  transcript,
  onActionRequestHandled,
  onBeginCardAction,
  onFinishCardAction,
  onFeedback,
  onOpenDetails,
  onOpenNewOperator,
  onRefresh,
  onTerminated,
}: {
  readonly actionRequest?: CloudDeploymentActionRequest | null;
  readonly api: CloudDeploymentAPI;
  readonly credential?: CloudCredentialSummary | undefined;
  readonly deployment: CloudDeploymentRecord;
  readonly hasSshCredential: boolean;
  readonly isDeploymentView?: boolean;
  readonly revision: number;
  readonly refreshError?: string | undefined;
  readonly transcript?: CloudProvisioningTranscript;
  readonly onActionRequestHandled?: (request: CloudDeploymentActionRequest) => void;
  readonly onBeginCardAction: (deploymentId: string, action: CloudDeploymentCardAction) => boolean;
  readonly onFinishCardAction: (deploymentId: string, action: CloudDeploymentCardAction) => void;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onOpenDetails?: () => void;
  readonly onOpenNewOperator?: () => void;
  readonly onRefresh: () => Promise<void>;
  readonly onTerminated?: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  const language = useApplicationLanguage();
  const textRef = useRef(t);
  textRef.current = t;
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [destroyPlan, setDestroyPlan] = useState<DestroyCloudDeploymentPlan | null>(null);
  const [sshHostKeyReview, setSshHostKeyReview] = useState<SshHostKeyReview | null>(null);
  const [sshHostKeyReviewError, setSshHostKeyReviewError] = useState<string | null>(null);
  const [isOpeningSsh, setIsOpeningSsh] = useState(false);
  const [serverActionsOpen, setServerActionsOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<RenameCloudDeploymentInput | null>(null);
  const handledActionRequest = useRef<CloudDeploymentActionRequest | null>(null);
  const actionInFlight = useRef(false);
  const renameLockHeld = useRef(false);
  const destroyExecutionInFlight = useRef(false);
  const sshRequestInFlight = useRef(false);
  const restoreServerActionsFocus = useRef(false);
  const serverActionsTrigger = useRef<HTMLButtonElement | null>(null);
  const runtimeIsStable = hasStableDeploymentRuntime(deployment);

  useEffect(() => () => {
    if (!renameLockHeld.current) return;
    renameLockHeld.current = false;
    onFinishCardAction(deployment.id, "rename");
  }, [deployment.id, onFinishCardAction]);

  useEffect(() => {
    if (!serverActionsOpen) return undefined;
    const rememberEscapeClose = (event: KeyboardEvent): void => {
      if (event.key === "Escape") restoreServerActionsFocus.current = true;
    };
    document.addEventListener("keydown", rememberEscapeClose, true);
    return () => document.removeEventListener("keydown", rememberEscapeClose, true);
  }, [serverActionsOpen]);

  const lifecycle = useCallback(async (action: "start" | "stop" | "reboot"): Promise<void> => {
    if ((deployment.status === "running" || deployment.status === "stopped") && !runtimeIsStable) {
      onFeedback({
        tone: "warning",
        title: textRef.current("Cloud action unavailable"),
        detail: textRef.current("Wait until the provider confirms this server is running or stopped before using power controls."),
      });
      return;
    }
    if (actionInFlight.current || !onBeginCardAction(deployment.id, action)) return;
    actionInFlight.current = true;
    setPendingAction(action);
    try {
      const result = await api.runLifecycleAction({ deploymentId: deployment.id, expectedRevision: revision, action });
      if (!result.ok) {
        onFeedback({ tone: "danger", title: textRef.current("{action} failed", { action: textRef.current(action === "start" ? "Start" : action === "stop" ? "Stop" : "Reboot") }), detail: result.error ?? textRef.current("The provider rejected the request.") });
        return;
      }
      onFeedback({ tone: "success", title: textRef.current("{action} requested", { action: textRef.current(action === "start" ? "Start" : action === "stop" ? "Stop" : "Reboot") }), detail: textRef.current("{name} was updated by {provider}.", { name: deployment.name, provider: providerLabel(deployment.provider) }) });
      await onRefresh();
    } catch (error) {
      onFeedback({ tone: "danger", title: textRef.current("{action} failed", { action: textRef.current(action === "start" ? "Start" : action === "stop" ? "Stop" : "Reboot") }), detail: errorMessage(error) });
    } finally {
      actionInFlight.current = false;
      setPendingAction(null);
      onFinishCardAction(deployment.id, action);
    }
  }, [api, deployment.id, deployment.name, deployment.provider, deployment.status, onBeginCardAction, onFeedback, onFinishCardAction, onRefresh, revision, runtimeIsStable]);

  const prepareDestroy = useCallback(async (): Promise<void> => {
    if (actionInFlight.current || !onBeginCardAction(deployment.id, "terminate")) return;
    actionInFlight.current = true;
    setPendingAction("prepare-destroy");
    try {
      const result = await api.prepareDestroyDeployment({ deploymentId: deployment.id, expectedRevision: revision });
      if (!result.ok || !result.value) {
        onFeedback({ tone: "danger", title: textRef.current("Could not review termination"), detail: result.error ?? textRef.current("The provider assets could not be verified.") });
        actionInFlight.current = false;
        onFinishCardAction(deployment.id, "terminate");
        return;
      }
      setDestroyPlan(result.value);
    } catch (error) {
      actionInFlight.current = false;
      onFeedback({ tone: "danger", title: textRef.current("Could not review termination"), detail: errorMessage(error) });
      onFinishCardAction(deployment.id, "terminate");
    } finally {
      setPendingAction(null);
    }
  }, [api, deployment.id, onBeginCardAction, onFeedback, onFinishCardAction, revision]);

  const executeDestroy = async (): Promise<void> => {
    if (!destroyPlan || destroyExecutionInFlight.current) return;
    destroyExecutionInFlight.current = true;
    const reviewedPlan = destroyPlan;
    setDestroyPlan(null);
    setPendingAction("destroy");
    try {
      const result = await api.executeDestroyDeployment({ token: reviewedPlan.token });
      if (!result.ok) {
        onFeedback({ tone: "danger", title: textRef.current("Termination failed"), detail: result.error ?? textRef.current("The reviewed termination was rejected.") });
        return;
      }
      onFeedback({ tone: "success", title: textRef.current("Instance terminated"), detail: textRef.current("{name} and its verified managed assets were removed.", { name: deployment.name }) });
      await onRefresh();
      onTerminated?.();
    } catch (error) {
      onFeedback({ tone: "danger", title: textRef.current("Termination failed"), detail: errorMessage(error) });
    } finally {
      destroyExecutionInFlight.current = false;
      actionInFlight.current = false;
      setPendingAction(null);
      onFinishCardAction(deployment.id, "terminate");
    }
  };

  const cancelDestroyReview = (): void => {
    setDestroyPlan(null);
    actionInFlight.current = false;
    onFinishCardAction(deployment.id, "terminate");
  };

  const openSsh = useCallback(async (errorSurface: "page" | "host-key-dialog" = "page"): Promise<void> => {
    if (sshRequestInFlight.current) return;
    sshRequestInFlight.current = true;
    setIsOpeningSsh(true);
    setSshHostKeyReviewError(null);
    try {
      const result = await api.openSshWindow({ deploymentId: deployment.id });
      if (!result.ok || !result.value) {
        const detail = safeSshErrorMessage(result.error, textRef.current("The SSH session could not be opened."));
        if (errorSurface === "host-key-dialog") setSshHostKeyReviewError(detail);
        else onFeedback({ tone: "danger", title: textRef.current("SSH connection failed"), detail });
        return;
      }
      if (result.value.status === "host-key-review") {
        setSshHostKeyReview(result.value.review);
      } else if (errorSurface === "host-key-dialog") {
        setSshHostKeyReview(null);
      }
    } catch (error) {
      const detail = safeSshErrorMessage(error, textRef.current("The SSH session could not be opened."));
      if (errorSurface === "host-key-dialog") setSshHostKeyReviewError(detail);
      else onFeedback({ tone: "danger", title: textRef.current("SSH connection failed"), detail });
    } finally {
      sshRequestInFlight.current = false;
      setIsOpeningSsh(false);
    }
  }, [api, deployment.id, onFeedback]);

  const approveSshHostKey = async (): Promise<void> => {
    if (!sshHostKeyReview || sshRequestInFlight.current) return;
    sshRequestInFlight.current = true;
    setIsOpeningSsh(true);
    setSshHostKeyReviewError(null);
    try {
      const result = await api.approveSshHostKey({ token: sshHostKeyReview.token });
      if (!result.ok || !result.value) {
        setSshHostKeyReviewError(safeSshErrorMessage(
          result.error,
          textRef.current("The reviewed SSH host could not be connected."),
        ));
        return;
      }
      if (result.value.status === "host-key-review") {
        setSshHostKeyReview(result.value.review);
        return;
      }
      setSshHostKeyReview(null);
    } catch (error) {
      setSshHostKeyReviewError(safeSshErrorMessage(
        error,
        textRef.current("The reviewed SSH host could not be connected."),
      ));
    } finally {
      sshRequestInFlight.current = false;
      setIsOpeningSsh(false);
    }
  };

  const progress = phaseProgress(deployment.phase);
  const lifecycleAction = deployment.status === "running" && runtimeIsStable
    ? "stop"
    : deployment.status === "stopped" && runtimeIsStable
      ? "start"
      : null;
  const lifecycleLabel = lifecycleAction === "stop" ? t("Stop") : t("Start");
  const sshUnavailableReason = localizedCloudReason(deploymentSshUnavailableReason(deployment, hasSshCredential), t);
  const sshActionDisabledReason = isOpeningSsh
    ? t("An SSH session for {name} is already opening.", { name: deployment.name })
    : pendingAction !== null
      ? t("Wait for the current {name} server action to finish.", { name: deployment.name })
      : sshUnavailableReason;
  const operatorUnavailableReason = localizedCloudReason(deploymentOperatorUnavailableReason(deployment, hasSshCredential), t);
  const operatorActionDisabledReason = !onOpenNewOperator
    ? t("Finish deployment setup before adding an operator.")
    : isOpeningSsh
      ? t("Wait for the {name} SSH session to finish opening before adding an operator.", { name: deployment.name })
      : pendingAction !== null
        ? t("Wait for the current {name} server action to finish before adding an operator.", { name: deployment.name })
        : operatorUnavailableReason;
  const renameUnavailable = deployment.status === "provisioning" || deployment.status === "deleting" ||
    !(deployment.provider === "aws" ? deployment.runtime.instanceId : deployment.runtime.vmId);
  const beginRename = useCallback((): void => {
    if (renameUnavailable) {
      onFeedback({ tone: "danger", title: textRef.current("Rename unavailable"), detail: textRef.current("Wait until this instance is ready before renaming it.") });
      return;
    }
    if (actionInFlight.current || !onBeginCardAction(deployment.id, "rename")) return;
    actionInFlight.current = true;
    renameLockHeld.current = true;
    setPendingAction("rename");
    setRenameTarget({ deploymentId: deployment.id, expectedRevision: revision, name: deployment.name });
  }, [deployment.id, deployment.name, onBeginCardAction, onFeedback, renameUnavailable, revision]);
  const closeRename = (): void => {
    setRenameTarget(null);
    setPendingAction(null);
    actionInFlight.current = false;
    renameLockHeld.current = false;
    onFinishCardAction(deployment.id, "rename");
    queueMicrotask(() => serverActionsTrigger.current?.focus());
  };

  useEffect(() => {
    if (
      !actionRequest ||
      actionRequest.deploymentId !== deployment.id ||
      handledActionRequest.current === actionRequest
    ) return;
    handledActionRequest.current = actionRequest;
    onActionRequestHandled?.(actionRequest);
    if (actionRequest.action === "operator") {
      if (operatorActionDisabledReason) {
        onFeedback({ tone: "danger", title: textRef.current("Operator creation unavailable"), detail: operatorActionDisabledReason });
      } else {
        onOpenNewOperator?.();
      }
    } else if (actionRequest.action === "rename") beginRename();
    else if (actionRequest.action === "ssh") void openSsh();
    else if (actionRequest.action === "terminate") void prepareDestroy();
    else void lifecycle(actionRequest.action);
  }, [actionRequest, beginRename, deployment.id, lifecycle, onActionRequestHandled, onFeedback, onOpenNewOperator, openSsh, operatorActionDisabledReason, prepareDestroy]);

  const loginCredential = canLoginCloudCredential(credential) ? credential : undefined;
  const cloudLogin = useCloudLoginActionController({
    api,
    credential: loginCredential,
    isDisabled: pendingAction !== null,
    onFeedback,
    onPendingChange: (pending) => setPendingAction(pending ? "cloud-login" : null),
    onRefresh,
  });
  const hasEmbeddedCloudLogin = Boolean(deployment.lastError || refreshError);
  const showCloudLogin = hasEmbeddedCloudLogin || cloudLogin.isPending || cloudLogin.error !== null;
  const cloudLoginAction = (embedded: boolean): React.JSX.Element | null => loginCredential && showCloudLogin ? (
    <CloudLoginAction
      controller={cloudLogin}
      credential={loginCredential}
      isDisabled={pendingAction !== null}
      isEmbedded={embedded}
      showDetails={embedded || !hasEmbeddedCloudLogin}
    />
  ) : embedded && showCloudLogin && credential?.provider === "aws" && "profileName" in credential ? (
    <p className="text-sm leading-6">{awsProfileRenewalGuidance(credential.authentication, language)}</p>
  ) : null;
  const sshHostIntroduction = t(
    "This is the first SSH connection to {name}. Confirm the host key with a trusted source before connecting.",
    { name: "__SSH_HOST_NAME__" },
  ).split("__SSH_HOST_NAME__");

  return (
    <Card className={isDeploymentView ? "w-full" : "h-fit"} variant="secondary">
      <Card.Header className="flex-row items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-tertiary text-muted">
          <FontAwesomeIcon aria-hidden icon={providerIcon(deployment.provider)} />
        </span>
        <div className="min-w-0 flex-1">
          <Card.Title className="truncate">{deployment.name}</Card.Title>
          <Card.Description>{providerLabel(deployment.provider)} · {deployment.remoteHost ?? t("Address pending")}</Card.Description>
        </div>
        <Chip color={(deployment.status === "running" || deployment.status === "stopped") && !runtimeIsStable ? "warning" : statusColor(deployment.status)} size="sm" variant="soft">
          {translatedDeploymentStatus(deployment, t)}
        </Chip>
      </Card.Header>
      <Card.Content className="space-y-4">
        {isDeploymentView ? <DeploymentStepper currentStep={3} /> : null}
        {deployment.status === "provisioning" || deployment.status === "deleting" || isDeploymentView ? (
          <ProgressBar aria-label={t("{name} deployment progress", { name: deployment.name })} value={progress}>
            <div className="mb-2 flex items-center justify-between gap-3 text-xs">
              <span className="font-medium text-foreground">{translatedDeploymentPhase(deployment.phase, t)}</span>
              <ProgressBar.Output className="tabular-nums text-muted">{progress}%</ProgressBar.Output>
            </div>
            <ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track>
          </ProgressBar>
        ) : null}
        {deployment.lastError ? (
          <InlineMessage
            action={cloudLoginAction(true)}
            detail={deployment.lastError}
            title={t("Last operation failed")}
            tone="danger"
          />
        ) : null}
        {refreshError ? (
          <InlineMessage
            action={deployment.lastError ? null : cloudLoginAction(true)}
            detail={refreshError}
            title={t("Status refresh failed")}
            tone="warning"
          />
        ) : null}
        {!hasEmbeddedCloudLogin ? cloudLoginAction(false) : null}
        {isDeploymentView && deployment.provider === "aws" ? <AwsStatusChecks deployment={deployment} /> : null}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <DeploymentDetail label={t("Management ID")} value={deployment.id} mono />
          <DeploymentDetail label={deployment.provider === "aws" ? t("Instance") : t("Virtual Machine")} value={runtimeId(deployment)} mono />
          <DeploymentDetail label={t("Operator Config")} value={deployment.operatorConfigFileName ?? t("Pending")} mono />
          <DeploymentDetail label={t("Managed Assets")} value={deployment.managedAssets.length.toLocaleString(language)} />
        </dl>

        {isDeploymentView ? (
          <CloudProvisioningTerminal
            api={api}
            deploymentId={deployment.id}
            transcript={transcript}
          />
        ) : null}
      </Card.Content>
      <Card.Footer className="flex w-full flex-wrap items-center gap-2">
        <div aria-label={t("Access and operator actions for {name}", { name: deployment.name })} className="flex flex-wrap items-center gap-2" role="group">
          <Tooltip delay={0}>
            <Button
              aria-disabled={sshActionDisabledReason !== undefined}
              aria-label={t("SSH to {name}", { name: deployment.name })}
              className={sshActionDisabledReason ? "cursor-not-allowed opacity-50" : ""}
              isPending={isOpeningSsh}
              size="sm"
              variant="outline"
              onPress={() => {
                if (!sshActionDisabledReason) void openSsh();
              }}
            >
              <FontAwesomeIcon aria-hidden icon={faTerminal} /> SSH
            </Button>
            <Tooltip.Content>
              {sshActionDisabledReason ?? t("Open an SSH session for {name}", { name: deployment.name })}
            </Tooltip.Content>
          </Tooltip>
          <Button
            aria-label={t("Details for {name}", { name: deployment.name })}
            isDisabled={!onOpenDetails || deployment.status === "provisioning" || deployment.status === "deleting" || pendingAction !== null}
            size="sm"
            variant="outline"
            onPress={() => onOpenDetails?.()}
          >
            <FontAwesomeIcon aria-hidden icon={faCircleInfo} /> {t("Details")}
          </Button>
          <Tooltip delay={0}>
            <Button
              aria-label={t("New Operator for {name}", { name: deployment.name })}
              aria-disabled={operatorActionDisabledReason !== undefined}
              className={operatorActionDisabledReason ? "cursor-not-allowed opacity-50" : ""}
              data-new-operator-trigger={deployment.id}
              size="sm"
              variant="outline"
              onPress={() => {
                if (!operatorActionDisabledReason) onOpenNewOperator?.();
              }}
            >
              <FontAwesomeIcon aria-hidden icon={faUserPlus} /> {t("New Operator")}
            </Button>
            <Tooltip.Content>
              {operatorActionDisabledReason ?? t("Add an operator to {name}", { name: deployment.name })}
            </Tooltip.Content>
          </Tooltip>
        </div>
        <div aria-label={t("Lifecycle actions for {name}", { name: deployment.name })} className="ml-auto flex flex-wrap items-center justify-end gap-2" role="group">
          <Dropdown
            isOpen={serverActionsOpen}
            onOpenChange={(isOpen) => {
              setServerActionsOpen(isOpen);
              if (!isOpen && restoreServerActionsFocus.current) {
                restoreServerActionsFocus.current = false;
                queueMicrotask(() => serverActionsTrigger.current?.focus());
              }
            }}
          >
            <Tooltip delay={0}>
              <Button
                aria-label={t("Server actions for {name}", { name: deployment.name })}
                isIconOnly
                isPending={pendingAction === "prepare-destroy"}
                ref={serverActionsTrigger}
                size="sm"
                variant="ghost"
              >
                <FontAwesomeIcon aria-hidden icon={faEllipsisVertical} />
              </Button>
              <Tooltip.Content>{t("Server actions")}</Tooltip.Content>
            </Tooltip>
            <Dropdown.Popover className="min-w-52" placement="bottom end">
              <Dropdown.Menu
                aria-label={t("Server actions for {name}", { name: deployment.name })}
                onAction={(key) => {
                  const action = String(key);
                  if (action === "rename") beginRename();
                  else if (action === "terminate") void prepareDestroy();
                  else if (action === "start" || action === "stop" || action === "reboot") void lifecycle(action);
                }}
              >
                <Dropdown.Item id="rename" isDisabled={renameUnavailable || pendingAction !== null} textValue={t("Rename")}>
                  <FontAwesomeIcon aria-hidden className="size-3.5 text-muted" icon={faPen} />
                  <Label>{t("Rename")}</Label>
                </Dropdown.Item>
                <Separator />
                <Dropdown.Item
                  id={lifecycleAction ?? "start"}
                  isDisabled={lifecycleAction === null || pendingAction !== null}
                  textValue={lifecycleLabel}
                >
                  <FontAwesomeIcon
                    aria-hidden
                    className={`size-3.5 ${lifecycleAction === "stop" ? "text-warning" : "text-muted"}`}
                    icon={lifecycleAction === "stop" ? faStop : faPlay}
                  />
                  <Label>{lifecycleLabel}</Label>
                </Dropdown.Item>
                <Dropdown.Item
                  id="reboot"
                  isDisabled={deployment.status !== "running" || !runtimeIsStable || pendingAction !== null}
                  textValue={t("Reboot")}
                >
                  <FontAwesomeIcon aria-hidden className="size-3.5 text-warning" icon={faRotate} />
                  <Label>{t("Reboot")}</Label>
                </Dropdown.Item>
                <Dropdown.Item
                  id="terminate"
                  isDisabled={deployment.status === "provisioning" || deployment.status === "deleting" || pendingAction !== null}
                  textValue={t("Terminate")}
                  variant="danger"
                >
                  <FontAwesomeIcon aria-hidden className="size-3.5 text-danger" icon={faTrash} />
                  <Label>{t("Terminate")}</Label>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </div>
      </Card.Footer>

      {renameTarget ? <RenameCloudDeploymentModal
        api={api}
        initial={renameTarget}
        onCancel={closeRename}
        onRenamed={async (renamed) => {
          onFeedback({ tone: "success", title: textRef.current("Instance renamed"), detail: textRef.current("{oldName} is now {newName}.", { oldName: renameTarget.name, newName: renamed.name }) });
          try { await onRefresh(); } finally { closeRename(); }
        }}
      /> : null}

      <AlertDialog.Backdrop isOpen={destroyPlan !== null} variant="blur" onOpenChange={(open) => { if (!open && pendingAction !== "destroy") cancelDestroyReview(); }}>
        <AlertDialog.Container placement="center" size="sm">
          <AlertDialog.Dialog className="sm:max-w-[460px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger"><FontAwesomeIcon aria-hidden icon={faTriangleExclamation} className="size-5" /></AlertDialog.Icon>
              <AlertDialog.Heading>{t("Terminate {name}?", { name: destroyPlan?.deploymentName ?? t("deployment") })}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <div className="space-y-3 text-sm leading-6 text-muted">
                <p>{t("The provider assets were re-checked against this deployment’s management ID.")}</p>
                <p>{t("This terminates the server and removes its verified managed infrastructure. The local operator configuration is no longer managed afterward.")}</p>
                {deployment.provider === "azure" && deployment.runtime.resourceGroupName ? (
                  <p className="text-warning">
                    {t("Azure will recursively delete the dedicated resource group {group} after confirming it is empty. Do not add unrelated resources while termination is running.", { group: deployment.runtime.resourceGroupName })}
                  </p>
                ) : null}
                {destroyPlan ? <p className="text-xs">{t("Review expires {time}.", { time: new Date(destroyPlan.expiresAt).toLocaleTimeString(language) })}</p> : null}
              </div>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button isDisabled={pendingAction === "destroy"} variant="tertiary" onPress={cancelDestroyReview}>{t("Cancel")}</Button>
              <Button isPending={pendingAction === "destroy"} variant="danger" onPress={() => void executeDestroy()}>{t("Terminate Instance")}</Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>

      <AlertDialog.Backdrop
        isOpen={sshHostKeyReview !== null}
        variant="blur"
        onOpenChange={(open) => {
          if (!open && !isOpeningSsh) {
            setSshHostKeyReview(null);
            setSshHostKeyReviewError(null);
          }
        }}
      >
        <AlertDialog.Container placement="center" size="sm">
          <AlertDialog.Dialog className="sm:max-w-[500px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="warning">
                <FontAwesomeIcon aria-hidden icon={faKey} className="size-5" />
              </AlertDialog.Icon>
              <AlertDialog.Heading>{t("Verify SSH host")}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              {sshHostKeyReview ? (
                <div className="space-y-4 text-sm leading-6 text-muted">
                  <p>
                    {sshHostIntroduction[0]}
                    <span className="font-medium text-foreground">{sshHostKeyReview.name}</span>
                    {sshHostIntroduction[1]}
                  </p>
                  <dl className="space-y-3 rounded-2xl bg-surface-secondary p-4">
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted">{t("Server")}</dt>
                      <dd className="mt-1 break-all font-mono text-foreground">{sshHostKeyReview.host}:{sshHostKeyReview.port}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted">{t("SHA-256 fingerprint")}</dt>
                      <dd className="mt-1 break-all font-mono text-foreground">{sshHostKeyReview.fingerprint}</dd>
                    </div>
                  </dl>
                  <p>
                    {t("Connecting pins this key for future sessions. A changed key will be rejected until it is reviewed separately.")}
                  </p>
                  <p className="text-xs">{t("Review expires {time}.", { time: new Date(sshHostKeyReview.expiresAt).toLocaleTimeString(language) })}</p>
                  {sshHostKeyReviewError ? (
                    <InlineMessage
                      tone="danger"
                      title={t("SSH connection failed")}
                      detail={sshHostKeyReviewError}
                    />
                  ) : null}
                </div>
              ) : null}
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button
                isDisabled={isOpeningSsh}
                variant="tertiary"
                onPress={() => {
                  setSshHostKeyReview(null);
                  setSshHostKeyReviewError(null);
                }}
              >
                {t("Cancel")}
              </Button>
              <Button
                isPending={isOpeningSsh}
                variant="primary"
                onPress={() => {
                  if (sshHostKeyReviewError) void openSsh("host-key-dialog");
                  else void approveSshHostKey();
                }}
              >
                {sshHostKeyReviewError ? t("Re-check Host") : t("Trust & Connect")}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>

      <LifecycleProgressModal action={pendingAction} deploymentName={deployment.name} />
    </Card>
  );
}

function localizedCloudReason(reason: string | undefined, t: ReturnType<typeof useCloudDeploymentMiddleText>): string | undefined {
  return reason && isCloudDeploymentMiddlePhrase(reason) ? t(reason) : reason;
}

function translatedDeploymentStatus(deployment: CloudDeploymentRecord, t: ReturnType<typeof useCloudDeploymentMiddleText>): string {
  const status = deploymentStatusLabel(deployment);
  return isCloudDeploymentMiddlePhrase(status) ? t(status) : status;
}

function translatedDeploymentPhase(phase: CloudDeploymentRecord["phase"], t: ReturnType<typeof useCloudDeploymentMiddleText>): string {
  const label = phaseLabel(phase);
  return isCloudDeploymentMiddlePhrase(label) ? t(label) : label;
}

function NewOperatorForm({
  api,
  deployment,
  mutationLock,
  revision,
  onBeginMutation,
  onBack,
  onFeedback,
  onFinishMutation,
  onMutationBlocked,
}: {
  readonly api: CloudDeploymentAPI;
  readonly deployment: CloudDeploymentRecord;
  readonly mutationLock: OperatorMutationLock | undefined;
  readonly revision: number;
  readonly onBeginMutation: () => boolean;
  readonly onBack: () => void;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onFinishMutation: () => void;
  readonly onMutationBlocked: (lock: OperatorMutationLock) => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  const textRef = useRef(t);
  textRef.current = t;
  const [operatorName, setOperatorName] = useState(mutationLock?.operatorName ?? "");
  const [publicIp, setPublicIp] = useState(
    mutationLock?.publicIp ?? deployment.runtime.publicIpAddress ?? "",
  );
  const [port, setPort] = useState(mutationLock?.port ?? String(deployment.spec.multiplayerPort));
  const [permissions, setPermissions] = useState<CloudOperatorPermission>(
    mutationLock?.permissions ?? "all",
  );
  const [error, setError] = useState<string | null>(mutationLock?.error ?? null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [mutationState, setMutationState] = useState<"not-started" | "unknown" | "created">(
    mutationLock?.mutationState ?? "not-started",
  );
  const operatorNameError = operatorName.length === 0
    ? null
    : OPERATOR_NAME_PATTERN.test(operatorName)
      ? null
      : t("Use 1–128 letters, numbers, underscores, or hyphens.");
  const publicIpError = publicIp.length === 0
    ? null
    : validIpv4Address(publicIp.trim())
      ? null
      : t("Enter a valid public IPv4 address.");
  const portError = port.length === 0
    ? null
    : validOperatorPort(port)
      ? null
      : t("Enter a TCP port from 1 to 65535.");
  const isValid = OPERATOR_NAME_PATTERN.test(operatorName) &&
    validIpv4Address(publicIp.trim()) &&
    validOperatorPort(port);
  const retryBlocked = mutationState !== "not-started";
  const blockRetry = (nextMutationState: "unknown" | "created", nextError: string): void => {
    const lock = Object.freeze({
      mutationState: nextMutationState,
      error: nextError,
      operatorName,
      publicIp: publicIp.trim(),
      port,
      permissions,
    });
    setMutationState(nextMutationState);
    setError(nextError);
    onMutationBlocked(lock);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!isValid || isSaving || retryBlocked || !onBeginMutation()) return;
    setIsSaving(true);
    setError(null);
    setSaveNotice(null);
    try {
      const result = await api.createOperatorConfig({
        deploymentId: deployment.id,
        expectedRevision: revision,
        operatorName,
        publicIp: publicIp.trim(),
        port: Number(port),
        permissions,
      });
      if (!result.ok || !result.value) {
        blockRetry("unknown", result.error ?? textRef.current("The operator configuration could not be created."));
        return;
      }
      if (!result.value.saved) {
        if (result.value.mutationState === "not-started") {
          if (result.value.error) setError(result.value.error);
          else setSaveNotice(textRef.current("The save dialog was closed before a configuration file was saved."));
        } else {
          blockRetry(result.value.mutationState, result.value.error);
        }
        return;
      }
      onBack();
      onFeedback({
        tone: "success",
        title: textRef.current("Operator config saved"),
        detail: textRef.current("{operator} now has {access} on {server}. {file} was saved to disk.", { operator: operatorName, access: localizedCloudReason(operatorPermissionAccessLabel(permissions), textRef.current) ?? "", server: deployment.name, file: result.value.fileName }),
      });
    } catch (caught) {
      blockRetry("unknown", errorMessage(caught));
    } finally {
      setIsSaving(false);
      onFinishMutation();
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header
        aria-label={t("New operator header")}
        className="sticky top-0 z-20 shrink-0 space-y-3 bg-background pb-4"
      >
        <div>
          <Button
            aria-label={t("Back to managed servers")}
            autoFocus={mutationLock !== undefined}
            isDisabled={isSaving}
            size="sm"
            variant="ghost"
            onPress={onBack}
          >
            <FontAwesomeIcon aria-hidden icon={faArrowLeft} />
            {t("Back to managed servers")}
          </Button>
        </div>
        <section aria-labelledby="new-operator-heading">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden className="size-5" icon={faUserPlus} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("Operator management")}</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight" id="new-operator-heading">{t("New Operator")}</h1>
              <p className="mt-1 truncate text-sm text-muted">{deployment.name} · {providerLabel(deployment.provider)}</p>
            </div>
          </div>
        </section>
      </header>

      <ScrollShadow
        aria-label={t("New operator form content")}
        className="min-h-0 flex-1 overflow-y-auto pb-12"
        orientation="vertical"
        role="region"
        size={48}
      >
        <form aria-label={t("New Operator for {name}", { name: deployment.name })} className="w-full" onSubmit={(event) => void submit(event)}>
          <Card variant="secondary">
            <Card.Header>
              <Card.Title>{t("Create an operator configuration")}</Card.Title>
              <Card.Description>
                {t("First choose where to save the configuration. The app then connects over SSH and uses the Sliver server CLI to create and retrieve the operator profile.")}
              </Card.Description>
            </Card.Header>
            <Card.Content className="space-y-5">
              {error ? (
                <InlineMessage
                  detail={error}
                  title={mutationState === "created"
                    ? t("Operator created — recovery required")
                    : mutationState === "unknown"
                      ? t("Operator outcome requires review")
                      : t("Operator not created")}
                  tone="danger"
                />
              ) : null}
              {saveNotice ? <InlineMessage detail={saveNotice} title={t("Configuration not saved")} tone="info" /> : null}
              <TextField
                fullWidth
                isDisabled={isSaving || retryBlocked}
                isInvalid={operatorNameError !== null}
                isRequired
                value={operatorName}
                variant="secondary"
                onChange={(value) => {
                  setOperatorName(value);
                  setError(null);
                  setSaveNotice(null);
                }}
              >
                <Label>{t("Operator Name")}</Label>
                <Input
                  autoComplete="off"
                  autoFocus={mutationLock === undefined}
                  maxLength={128}
                  pattern="[A-Za-z0-9_-]{1,128}"
                  placeholder="operator_name"
                  spellCheck={false}
                />
                {operatorNameError
                  ? <FieldError>{operatorNameError}</FieldError>
                  : <Description>{t("1–128 letters, numbers, underscores, or hyphens.")}</Description>}
              </TextField>
              <CloudNativeSelect
                description={localizedCloudReason(operatorPermissionDescription(permissions), t)}
                isDisabled={isSaving || retryBlocked}
                label={t("Permissions")}
                options={OPERATOR_PERMISSION_OPTIONS.map(({ value }) => ({ value, label: t(value === "all" ? "Full access" : value === "builder" ? "Remote builder" : "Crackstation") }))}
                value={permissions}
                onChange={(value) => {
                  if (!isCloudOperatorPermission(value)) return;
                  setPermissions(value);
                  setError(null);
                  setSaveNotice(null);
                }}
              />
              <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
                <TextField
                  fullWidth
                  isDisabled={isSaving || retryBlocked}
                  isInvalid={publicIpError !== null}
                  isRequired
                  value={publicIp}
                  variant="secondary"
                  onChange={(value) => {
                    setPublicIp(value);
                    setError(null);
                    setSaveNotice(null);
                  }}
                >
                  <Label>{t("Public IP")}</Label>
                  <Input
                    autoComplete="off"
                    inputMode="decimal"
                    maxLength={15}
                    placeholder="203.0.113.10"
                    spellCheck={false}
                  />
                  {publicIpError
                    ? <FieldError>{publicIpError}</FieldError>
                    : <Description>{t("Address embedded in the saved operator configuration.")}</Description>}
                </TextField>
                <TextField
                  fullWidth
                  isDisabled={isSaving || retryBlocked}
                  isInvalid={portError !== null}
                  isRequired
                  value={port}
                  variant="secondary"
                  onChange={(value) => {
                    setPort(value);
                    setError(null);
                    setSaveNotice(null);
                  }}
                >
                  <Label>{t("Port")}</Label>
                  <Input
                    autoComplete="off"
                    inputMode="numeric"
                    maxLength={5}
                    pattern="[0-9]{1,5}"
                    placeholder="31337"
                    spellCheck={false}
                  />
                  {portError ? <FieldError>{portError}</FieldError> : <Description>{t("TCP port.")}</Description>}
                </TextField>
              </div>
            </Card.Content>
            <Card.Footer className="flex flex-wrap justify-end gap-2">
              <Button isDisabled={isSaving} type="button" variant="tertiary" onPress={onBack}>{t("Cancel")}</Button>
              <Button isDisabled={!isValid || isSaving || retryBlocked} isPending={isSaving} type="submit" variant="primary">
                {t("Create Operator")}
              </Button>
            </Card.Footer>
          </Card>
        </form>
      </ScrollShadow>
    </div>
  );
}

function useCurrentEgressIpv4Lookup(api: CloudDeploymentAPI): {
  readonly state: CurrentEgressIpv4Lookup;
  readonly refresh: () => Promise<void>;
} {
  const [state, setState] = useState<CurrentEgressIpv4Lookup>({ status: "loading" });
  const generation = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const currentGeneration = ++generation.current;
    setState({ status: "loading" });
    try {
      const result = await api.detectCurrentEgressIpv4();
      if (currentGeneration !== generation.current) return;
      setState(result.ok && result.value
        ? { status: "success", value: result.value }
        : { status: "failed" });
    } catch {
      if (currentGeneration === generation.current) setState({ status: "failed" });
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    return () => {
      generation.current += 1;
    };
  }, [refresh]);

  return { state, refresh };
}

function InstanceStatusRefreshMessage({
  api,
  credential,
  message,
  onFeedback,
  onRefresh,
}: {
  readonly api: CloudDeploymentAPI;
  readonly credential: CloudCredentialSummary | undefined;
  readonly message: string | undefined;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onRefresh: () => Promise<void>;
}): React.JSX.Element | null {
  const t = useCloudDeploymentMiddleText();
  const language = useApplicationLanguage();
  const loginCredential = canLoginCloudCredential(credential) ? credential : undefined;
  const cloudLogin = useCloudLoginActionController({
    api,
    credential: loginCredential,
    isDisabled: false,
    onFeedback,
    onPendingChange: () => undefined,
    onRefresh,
  });
  const loginAction = loginCredential ? (
    <CloudLoginAction
      controller={cloudLogin}
      credential={loginCredential}
      isDisabled={false}
      isEmbedded={Boolean(message)}
    />
  ) : credential?.provider === "aws" && "profileName" in credential ? (
    <p className="text-sm leading-6">{awsProfileRenewalGuidance(credential.authentication, language)}</p>
  ) : null;

  if (message) {
    return <InlineMessage action={loginAction} tone="warning" title={t("Status refresh failed")} detail={message} />;
  }
  return cloudLogin.isPending || cloudLogin.error !== null ? loginAction : null;
}

function CloudServerOperations({
  active,
  api,
  deployment,
  hasSshCredential,
  onFeedback,
}: {
  readonly active: boolean;
  readonly api: CloudDeploymentAPI;
  readonly deployment: CloudDeploymentRecord;
  readonly hasSshCredential: boolean;
  readonly onFeedback: (feedback: Feedback) => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  const [logsOpen, setLogsOpen] = useState(false);
  const [logs, setLogs] = useState<{ readonly text: string; readonly truncated: boolean } | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [openingConfig, setOpeningConfig] = useState(false);
  const outputRef = useRef<HTMLDivElement | null>(null);
  const followOutputRef = useRef(true);
  const unavailableReason = localizedCloudReason(deploymentSshUnavailableReason(deployment, hasSshCredential), t);

  useEffect(() => {
    if (unavailableReason) setLogsOpen(false);
  }, [unavailableReason]);

  useEffect(() => {
    if (!active || !logsOpen || unavailableReason) return;
    let mounted = true;
    let pending = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const load = async (): Promise<void> => {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const result = await api.getServerLogs({ deploymentId: deployment.id });
        if (!mounted) return;
        if (result.ok) {
          setLogs(result.value);
          setLogsError(null);
        } else {
          setLogsError(safeSshErrorMessage(result.error, t("Server logs could not be loaded.")));
        }
      } catch (error) {
        if (mounted) setLogsError(safeSshErrorMessage(error, t("Server logs could not be loaded.")));
      } finally {
        pending = false;
        if (mounted) setLogsLoading(false);
      }
    };
    const schedule = (): void => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      if (document.visibilityState !== "hidden") {
        void load();
        timer = setInterval(() => void load(), 2_000);
      }
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      mounted = false;
      if (timer !== undefined) clearInterval(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [active, api, deployment.id, logsOpen, t, unavailableReason]);

  useEffect(() => {
    const output = outputRef.current;
    if (output && followOutputRef.current) output.scrollTop = output.scrollHeight;
  }, [logs?.text, logsOpen]);

  const showLogs = (): void => {
    followOutputRef.current = true;
    setLogs(null);
    setLogsError(null);
    setLogsLoading(true);
    setLogsOpen(true);
  };

  const openConfig = async (): Promise<void> => {
    if (openingConfig || unavailableReason) return;
    setOpeningConfig(true);
    try {
      const result = await api.openServerConfig({ deploymentId: deployment.id });
      if (!result.ok) {
        onFeedback({
          tone: "danger",
          title: t("Server config could not be opened."),
          detail: safeSshErrorMessage(result.error, t("The server config could not be opened over SSH.")),
        });
      }
    } catch (error) {
      onFeedback({
        tone: "danger",
        title: t("Server config could not be opened."),
        detail: safeSshErrorMessage(error, t("The server config could not be opened over SSH.")),
      });
    } finally {
      setOpeningConfig(false);
    }
  };

  return (
    <Card variant="secondary">
      <Card.Header>
        <Card.Title>{t("Server access")}</Card.Title>
        <Card.Description>{t("Read server logs and edit the server config over SSH.")}</Card.Description>
      </Card.Header>
      <Card.Content className="space-y-4">
        <div aria-label={t("Server actions")} className="flex flex-wrap items-center gap-2" role="group">
          <Button
            isDisabled={Boolean(unavailableReason)}
            size="sm"
            variant={logsOpen ? "secondary" : "outline"}
            onPress={showLogs}
          >{t("View server logs")}</Button>
          <Button
            isDisabled={Boolean(unavailableReason)}
            isPending={openingConfig}
            size="sm"
            variant="outline"
            onPress={() => void openConfig()}
          >{t("Edit server config")}</Button>
          {logsOpen ? (
            <Button size="sm" variant="tertiary" onPress={() => setLogsOpen(false)}>{t("Hide terminal")}</Button>
          ) : null}
        </div>
        {unavailableReason ? <p className="text-sm text-muted" role="status">{unavailableReason}</p> : null}
        {logsOpen ? (
          <section aria-label={t("Server logs")} className="space-y-2">
            <div>
              <h3 className="text-sm font-semibold">{t("Server logs")}</h3>
              <p className="mt-1 text-xs leading-5 text-muted">{t("Read-only recent output from this managed server.")}</p>
            </div>
            {logs?.truncated ? <p className="text-xs text-warning">{t("Showing the latest server logs.")}</p> : null}
            {logsError ? <p className="text-xs text-danger" role="alert">{logsError}</p> : null}
            <div
              aria-label={t("Server logs")}
              aria-live="off"
              className="h-64 overflow-auto rounded-xl border border-default bg-black p-4 font-mono text-xs leading-5 text-zinc-200 [overflow-wrap:anywhere] whitespace-pre-wrap"
              ref={outputRef}
              role="log"
              tabIndex={0}
              onScroll={(event) => {
                const output = event.currentTarget;
                followOutputRef.current = output.scrollHeight - output.scrollTop - output.clientHeight < 48;
              }}
            >
              {logs?.text ? <AnsiTerminalText text={logs.text} /> : (
                <span className="text-zinc-400">
                  {logsError ? t("Server logs could not be loaded.") : logsLoading ? t("Loading server logs…") : t("No server logs have been written yet.")}
                </span>
              )}
            </div>
          </section>
        ) : null}
      </Card.Content>
    </Card>
  );
}

function AwsInstanceDetails({
  active,
  api,
  deployment,
  hasSshCredential,
  notices,
  revision,
  selectedTab,
  onBack,
  onFeedback,
  onRefresh,
  onTabChange,
}: {
  readonly active: boolean;
  readonly api: CloudDeploymentAPI;
  readonly deployment: AwsCloudDeploymentRecord;
  readonly hasSshCredential: boolean;
  readonly notices: React.JSX.Element;
  readonly revision: number;
  readonly selectedTab: CloudDetailsTab;
  readonly onBack: () => void;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onTabChange: (tab: CloudDetailsTab) => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  const tailText = useCloudDeploymentTailText();
  const textRef = useRef(t);
  textRef.current = t;
  const language = useApplicationLanguage();
  const currentEgressIpv4 = useCurrentEgressIpv4Lookup(api);
  const [firewall, setFirewall] = useState<AwsFirewallSnapshot | null>(null);
  const [selectedDirection, setSelectedDirection] = useState<AwsFirewallDirection>("ingress");
  const [isLoadingRules, setIsLoadingRules] = useState(true);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [editor, setEditor] = useState<AwsFirewallEditorState | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [deleteRule, setDeleteRule] = useState<AwsFirewallRule | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingMutation, setPendingMutation] = useState<"create" | "update" | "delete" | "current-ip" | null>(null);
  const loadGeneration = useRef(0);

  const copyInstanceId = async (): Promise<void> => {
    try {
      const result = await api.copyInstanceId({ deploymentId: deployment.id });
      if (!result.ok) throw new Error(result.error ?? textRef.current("The instance ID could not be copied."));
      toast.success(textRef.current("Instance ID copied"));
    } catch (error) {
      toast.danger(textRef.current("Could not copy instance ID"), { description: errorMessage(error) });
    }
  };

  const loadRules = useCallback(async (): Promise<void> => {
    const generation = ++loadGeneration.current;
    setIsLoadingRules(true);
    setRulesError(null);
    try {
      const result = await api.listFirewallRules({ deploymentId: deployment.id });
      if (generation !== loadGeneration.current) return;
      if (!result.ok || !result.value || result.value.provider !== "aws") {
        setRulesError(result.error ?? textRef.current("AWS EC2 firewall rules could not be loaded."));
        return;
      }
      setFirewall(result.value);
    } catch (error) {
      if (generation === loadGeneration.current) setRulesError(errorMessage(error));
    } finally {
      if (generation === loadGeneration.current) setIsLoadingRules(false);
    }
  }, [api, deployment.id]);

  useEffect(() => {
    void loadRules();
    return () => {
      loadGeneration.current += 1;
    };
  }, [loadRules]);

  const openCreateRule = (): void => {
    setEditorError(null);
    setEditor({ mode: "create", draft: initialAwsFirewallRuleDraft(selectedDirection) });
  };

  const openEditRule = (rule: AwsFirewallRule): void => {
    setEditorError(null);
    setEditor({ mode: "edit", ruleId: rule.id, draft: awsFirewallRuleDraft(rule) });
  };

  const allowCurrentEgressIpv4 = async (): Promise<void> => {
    if (currentEgressIpv4.state.status !== "success") return;
    const { cidr } = currentEgressIpv4.state.value;
    setPendingMutation("current-ip");
    try {
      const result = await api.updateFirewall({
        deploymentId: deployment.id,
        expectedRevision: revision,
        sshCidrs: appendUniqueCidr(deployment.spec.sshCidrs, cidr),
        operatorCidrs: appendUniqueCidr(deployment.spec.operatorCidrs, cidr),
      });
      if (!result.ok || !result.value || result.value.provider !== "aws") {
        onFeedback({
          tone: "danger",
          title: textRef.current("Current IP rule failed"),
          detail: result.error ?? textRef.current("The managed access rules for {name} could not be updated.", { name: deployment.name }),
        });
        await Promise.allSettled([onRefresh(), loadRules()]);
        return;
      }
      onFeedback({
        tone: "success",
        title: textRef.current("Current IP allowed"),
        detail: textRef.current("{cidr} was added to the managed SSH and operator access ranges for {name}.", { cidr, name: deployment.name }),
      });
      await Promise.allSettled([onRefresh(), loadRules()]);
    } catch (error) {
      onFeedback({ tone: "danger", title: textRef.current("Current IP rule failed"), detail: errorMessage(error) });
      await Promise.allSettled([onRefresh(), loadRules()]);
    } finally {
      setPendingMutation(null);
    }
  };

  const saveRule = async (): Promise<void> => {
    if (!editor) return;
    const parsed = parseAwsFirewallRuleDraft(editor.draft);
    if (!parsed.ok) {
      setEditorError(parsed.error);
      return;
    }
    const action = editor.mode === "create" ? "create" : "update";
    setPendingMutation(action);
    setEditorError(null);
    try {
      const result = editor.mode === "create"
        ? await api.createFirewallRule({ deploymentId: deployment.id, expectedRevision: revision, rule: parsed.value })
        : await api.updateFirewallRule({ deploymentId: deployment.id, expectedRevision: revision, ruleId: editor.ruleId, rule: parsed.value });
      if (!result.ok || !result.value || result.value.provider !== "aws") {
        setEditorError(result.error ?? textRef.current(action === "create" ? "The firewall rule could not be created." : "The firewall rule could not be updated."));
        return;
      }
      setFirewall(result.value);
      setSelectedDirection(parsed.value.direction);
      setEditor(null);
      onFeedback({
        tone: "success",
        title: textRef.current(action === "create" ? "Firewall rule added" : "Firewall rule updated"),
        detail: textRef.current("{name} now uses the updated {direction} policy.", { name: deployment.name, direction: textRef.current(parsed.value.direction === "ingress" ? "inbound" : "outbound") }),
      });
      await onRefresh();
    } catch (error) {
      setEditorError(errorMessage(error));
    } finally {
      setPendingMutation(null);
    }
  };

  const removeRule = async (): Promise<void> => {
    if (!deleteRule) return;
    setPendingMutation("delete");
    setDeleteError(null);
    try {
      const result = await api.deleteFirewallRule({
        deploymentId: deployment.id,
        expectedRevision: revision,
        ruleId: deleteRule.id,
      });
      if (!result.ok || !result.value || result.value.provider !== "aws") {
        setDeleteError(result.error ?? textRef.current("The firewall rule could not be deleted."));
        return;
      }
      setFirewall(result.value);
      setDeleteRule(null);
      onFeedback({
        tone: "success",
        title: textRef.current("Firewall rule deleted"),
        detail: textRef.current("{rule} was removed from {name}.", { rule: ruleTypeLabel(deleteRule, tailText), name: deployment.name }),
      });
      await onRefresh();
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setPendingMutation(null);
    }
  };

  const ingressRules = firewall?.rules.filter(({ direction }) => direction === "ingress") ?? [];
  const egressRules = firewall?.rules.filter(({ direction }) => direction === "egress") ?? [];
  const visibleRules = selectedDirection === "ingress" ? ingressRules : egressRules;
  const securityGroupId = firewall?.securityGroupId ?? deployment.runtime.securityGroupIds[0] ?? t("Pending");
  const securityGroupName = firewall?.securityGroupName ?? t("Managed security group");
  const currentEgressAddress = currentEgressIpv4.state.status === "success"
    ? currentEgressIpv4.state.value.address
    : null;
  const currentEgressCidr = currentEgressIpv4.state.status === "success"
    ? currentEgressIpv4.state.value.cidr
    : null;
  const canAllowCurrentEgressIpv4 = Boolean(
    firewall &&
    currentEgressCidr &&
    currentEgressAddress &&
    !awsFirewallHasSpecificIngressRangeFor(firewall.rules, currentEgressAddress),
  );
  const columns = awsFirewallColumns({
    language,
    currentEgressAddress,
    direction: selectedDirection,
    isPending: pendingMutation !== null,
    onDelete: (rule) => {
      setDeleteError(null);
      setDeleteRule(rule);
    },
    onEdit: openEditRule,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Tabs className="flex min-h-0 flex-1 flex-col" selectedKey={selectedTab} variant="secondary" onSelectionChange={(key) => {
        if (key === "information" || key === "software" || key === "firewall") onTabChange(key);
      }}>
        <header
          aria-label={t("Instance details header")}
          className="sticky top-0 z-20 shrink-0 space-y-3 bg-background pb-4"
          data-testid="aws-instance-sticky-header"
        >
          <div>
            <Button
              aria-label={t("Back to managed servers")}
              size="sm"
              variant="ghost"
              onPress={onBack}
            >
              <FontAwesomeIcon aria-hidden icon={faArrowLeft} />
              {t("Managed Servers")}
            </Button>
          </div>
          <section aria-labelledby="aws-instance-heading" className="space-y-4">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-secondary text-muted">
                  <FontAwesomeIcon aria-hidden icon={faAmazon} className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("Instance details")}</p>
                  <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight" id="aws-instance-heading">{deployment.name}</h1>
                  <p className="mt-1 truncate text-sm text-muted">AWS EC2 · {deployment.runtime.instanceId ?? t("Instance pending")}</p>
                </div>
              </div>
              <Chip color={statusColor(deployment.status)} variant="soft">
                {translatedDeploymentStatus(deployment, t)}
              </Chip>
            </div>
          </section>
          <Tabs.ListContainer className="w-fit max-w-full">
            <Tabs.List aria-label={t("Server detail sections")} className="w-fit whitespace-nowrap">
              <Tabs.Tab id="information">{t("Information")}<Tabs.Indicator /></Tabs.Tab>
              <Tabs.Tab id="software">{t("Software")}<Tabs.Indicator /></Tabs.Tab>
              <Tabs.Tab id="firewall">{t("Firewall")}<Tabs.Indicator /></Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </header>

        <ScrollShadow
          aria-label={t("Instance details content")}
          className="min-h-0 flex-1 overflow-y-auto pb-12"
          orientation="vertical"
          role="region"
          size={48}
        >
          <div className="space-y-6">
            {notices}
            <Tabs.Panel className="space-y-6" id="information">
              <Card variant="secondary">
                <Card.Header>
                  <Card.Title>{t("Instance metadata")}</Card.Title>
                </Card.Header>
                <Card.Content>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                    <DeploymentDetail
                      label={t("Instance ID")}
                      value={deployment.runtime.instanceId ?? t("Pending")}
                      mono
                      onCopy={deployment.runtime.instanceId ? () => { void copyInstanceId(); } : undefined}
                    />
                    <DeploymentDetail label={t("Instance type")} value={deployment.spec.instanceType} mono />
                    <DeploymentDetail label={t("Availability Zone")} value={deployment.runtime.availabilityZone ?? t("Pending")} mono />
                    <DeploymentDetail
                      label={t("Public IP")}
                      value={deployment.runtime.publicIpAddress ?? t("None")}
                      mono
                      onCopy={deployment.runtime.publicIpAddress ? () => { void copyCloudIpAddress(api, deployment.id, "public", language); } : undefined}
                    />
                    <DeploymentDetail
                      label={t("Private IP")}
                      value={deployment.runtime.privateIpAddress ?? t("Pending")}
                      mono
                      onCopy={deployment.runtime.privateIpAddress ? () => { void copyCloudIpAddress(api, deployment.id, "private", language); } : undefined}
                    />
                    <DeploymentDetail label="VPC" value={firewall?.vpcId ?? deployment.runtime.vpcId ?? deployment.spec.vpcId ?? t("Pending")} mono />
                    <DeploymentDetail label={t("Subnet")} value={deployment.runtime.subnetId ?? deployment.spec.subnetId ?? t("Pending")} mono />
                    <DeploymentDetail label={t("Security group")} value={securityGroupId} mono />
                  </dl>
                </Card.Content>
              </Card>

              <CloudServerOperations
                active={active && selectedTab === "information"}
                api={api}
                deployment={deployment}
                hasSshCredential={hasSshCredential}
                onFeedback={onFeedback}
              />
            </Tabs.Panel>

            <Tabs.Panel className="space-y-4" id="software">
              {selectedTab === "software" ? (
                <ManagedSoftwarePanel
                  api={api}
                  credentialId={deployment.credentialId}
                  deploymentId={deployment.id}
                  publicIp={deployment.runtime.publicIpAddress}
                  serverRunning={deployment.status === "running" && deployment.runtime.instanceState === "running"}
                />
              ) : null}
            </Tabs.Panel>

            <Tabs.Panel id="firewall">
              {selectedTab === "firewall" ? (
                <Card variant="secondary">
                  <Card.Header className="flex-col items-stretch gap-4 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                      <Card.Title>{t("Firewall rules")}</Card.Title>
                      <Card.Description>
                        {securityGroupName} · {securityGroupId}
                      </Card.Description>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2 self-end sm:self-auto">
                      <Tooltip delay={0}>
                        <Button
                          aria-label={t("Refresh firewall rules")}
                          isDisabled={isLoadingRules || pendingMutation !== null}
                          isIconOnly
                          size="sm"
                          variant="outline"
                          onPress={() => void Promise.allSettled([
                            loadRules(),
                            currentEgressIpv4.refresh(),
                          ])}
                        >
                          <FontAwesomeIcon aria-hidden icon={faArrowsRotate} className={isLoadingRules ? "animate-spin" : ""} />
                        </Button>
                        <Tooltip.Content>{t("Refresh firewall rules")}</Tooltip.Content>
                      </Tooltip>
                      {canAllowCurrentEgressIpv4 && currentEgressCidr ? (
                        <Button
                          aria-label={t("Allow current IP {cidr}", { cidr: currentEgressCidr })}
                          className="text-success"
                          isDisabled={pendingMutation !== null}
                          isPending={pendingMutation === "current-ip"}
                          size="sm"
                          variant="outline"
                          onPress={() => void allowCurrentEgressIpv4()}
                        >
                          <FontAwesomeIcon aria-hidden icon={faShieldHalved} />
                          {t("Allow my IP")}
                        </Button>
                      ) : null}
                      <Button
                        isDisabled={!firewall || isLoadingRules || pendingMutation !== null}
                        size="sm"
                        variant="primary"
                        onPress={openCreateRule}
                      >
                        <FontAwesomeIcon aria-hidden icon={faPlus} />
                        {t("Add rule")}
                      </Button>
                    </div>
                  </Card.Header>
                  <Card.Content className="space-y-4">
                    <Tabs
                      selectedKey={selectedDirection}
                      variant="secondary"
                      onSelectionChange={(key) => {
                        if (key === "ingress" || key === "egress") setSelectedDirection(key);
                      }}
                    >
                      <Tabs.ListContainer className="w-fit max-w-full">
                        <Tabs.List aria-label={t("Firewall rule direction")} className="w-fit whitespace-nowrap">
                          <Tabs.Tab className="min-w-28 whitespace-nowrap" id="ingress">
                            {t("Inbound")}
                            <Chip className="ml-1" size="sm" variant="soft">{ingressRules.length.toLocaleString(language)}</Chip>
                            <Tabs.Indicator />
                          </Tabs.Tab>
                          <Tabs.Tab className="min-w-28 whitespace-nowrap" id="egress">
                            {t("Outbound")}
                            <Chip className="ml-1" size="sm" variant="soft">{egressRules.length.toLocaleString(language)}</Chip>
                            <Tabs.Indicator />
                          </Tabs.Tab>
                        </Tabs.List>
                      </Tabs.ListContainer>
                      <Tabs.Panel className="pt-4" id="ingress">
                        <AwsFirewallRulesContent
                          columns={columns}
                          direction="ingress"
                          firewall={firewall}
                          isLoading={isLoadingRules}
                          isPending={pendingMutation !== null}
                          rules={visibleRules}
                          rulesError={rulesError}
                          onEdit={openEditRule}
                          onRetry={() => void loadRules()}
                        />
                      </Tabs.Panel>
                      <Tabs.Panel className="pt-4" id="egress">
                        <AwsFirewallRulesContent
                          columns={columns}
                          direction="egress"
                          firewall={firewall}
                          isLoading={isLoadingRules}
                          isPending={pendingMutation !== null}
                          rules={visibleRules}
                          rulesError={rulesError}
                          onEdit={openEditRule}
                          onRetry={() => void loadRules()}
                        />
                      </Tabs.Panel>
                    </Tabs>
                  </Card.Content>
                </Card>
              ) : null}
            </Tabs.Panel>
          </div>
        </ScrollShadow>
      </Tabs>

      <AwsFirewallRuleSheet
        editor={editor}
        error={editorError}
        isPending={pendingMutation === "create" || pendingMutation === "update"}
        onChange={setEditor}
        onClose={() => {
          if (pendingMutation === null) {
            setEditor(null);
            setEditorError(null);
          }
        }}
        onSave={() => void saveRule()}
      />

      <AlertDialog.Backdrop
        isOpen={deleteRule !== null}
        variant="blur"
        onOpenChange={(open) => {
          if (!open && pendingMutation !== "delete") {
            setDeleteRule(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialog.Container placement="center" size="sm">
          <AlertDialog.Dialog className="sm:max-w-[460px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger">
                <FontAwesomeIcon aria-hidden icon={faTriangleExclamation} className="size-5" />
              </AlertDialog.Icon>
              <AlertDialog.Heading>{t("Delete firewall rule?")}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <div className="space-y-3 text-sm leading-6 text-muted">
                <p>
                  {deleteRule
                    ? t("{rule} access for {peer} will be removed from {direction}.", { rule: ruleTypeLabel(deleteRule, tailText), peer: deleteRule.peer, direction: t(deleteRule.direction === "ingress" ? "inbound" : "outbound") })
                    : t("This managed firewall rule will be removed.")}
                </p>
                <p>{t("This change takes effect immediately in AWS EC2.")}</p>
                {deleteError ? <InlineMessage tone="danger" title={t("Rule deletion failed")} detail={deleteError} /> : null}
              </div>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button isDisabled={pendingMutation === "delete"} variant="tertiary" onPress={() => setDeleteRule(null)}>{t("Cancel")}</Button>
              <Button isPending={pendingMutation === "delete"} variant="danger" onPress={() => void removeRule()}>{t("Delete rule")}</Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}

function AzureInstanceDetails({
  active,
  api,
  deployment,
  hasSshCredential,
  notices,
  revision,
  selectedTab,
  onBack,
  onFeedback,
  onRefresh,
  onTabChange,
}: {
  readonly active: boolean;
  readonly api: CloudDeploymentAPI;
  readonly deployment: AzureCloudDeploymentRecord;
  readonly hasSshCredential: boolean;
  readonly notices: React.JSX.Element;
  readonly revision: number;
  readonly selectedTab: CloudDetailsTab;
  readonly onBack: () => void;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onTabChange: (tab: CloudDetailsTab) => void;
}): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  const textRef = useRef(t);
  textRef.current = t;
  const language = useApplicationLanguage();
  const currentEgressIpv4 = useCurrentEgressIpv4Lookup(api);
  const [firewall, setFirewall] = useState<AzureFirewallSnapshot | null>(null);
  const [selectedDirection, setSelectedDirection] = useState<AzureFirewallDirection>("ingress");
  const [isLoadingRules, setIsLoadingRules] = useState(true);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [editor, setEditor] = useState<AzureFirewallEditorState | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [deleteRule, setDeleteRule] = useState<AzureFirewallRule | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingMutation, setPendingMutation] = useState<"create" | "update" | "delete" | "current-ip" | null>(null);
  const loadGeneration = useRef(0);

  const loadRules = useCallback(async (): Promise<void> => {
    const generation = ++loadGeneration.current;
    setIsLoadingRules(true);
    setRulesError(null);
    try {
      const result = await api.listFirewallRules({ deploymentId: deployment.id });
      if (generation !== loadGeneration.current) return;
      if (!result.ok || !result.value || result.value.provider !== "azure") {
        setRulesError(result.error ?? textRef.current("Azure network security group rules could not be loaded."));
        return;
      }
      setFirewall(result.value);
    } catch (error) {
      if (generation === loadGeneration.current) setRulesError(errorMessage(error));
    } finally {
      if (generation === loadGeneration.current) setIsLoadingRules(false);
    }
  }, [api, deployment.id]);

  useEffect(() => {
    void loadRules();
    return () => {
      loadGeneration.current += 1;
    };
  }, [loadRules]);

  const openCreateRule = (): void => {
    setEditorError(null);
    setEditor({ mode: "create", draft: initialAzureFirewallRuleDraft(selectedDirection) });
  };

  const openEditRule = (rule: AzureFirewallRule): void => {
    if (azureFirewallRuleEditUnsupportedReason(rule, deployment.id)) return;
    setEditorError(null);
    setEditor({ mode: "edit", ruleId: rule.id, draft: azureFirewallRuleDraft(rule) });
  };

  const allowCurrentEgressIpv4 = async (): Promise<void> => {
    if (currentEgressIpv4.state.status !== "success") return;
    const { cidr } = currentEgressIpv4.state.value;
    setPendingMutation("current-ip");
    try {
      const result = await api.updateFirewall({
        deploymentId: deployment.id,
        expectedRevision: revision,
        sshCidrs: appendUniqueCidr(deployment.spec.sshCidrs, cidr),
        operatorCidrs: appendUniqueCidr(deployment.spec.operatorCidrs, cidr),
      });
      if (!result.ok || !result.value || result.value.provider !== "azure") {
        onFeedback({
          tone: "danger",
          title: textRef.current("Current IP rule failed"),
          detail: result.error ?? textRef.current("The managed access rules for {name} could not be updated.", { name: deployment.name }),
        });
        await Promise.allSettled([onRefresh(), loadRules()]);
        return;
      }
      onFeedback({
        tone: "success",
        title: textRef.current("Current IP allowed"),
        detail: textRef.current("{cidr} was added to the managed SSH and operator access ranges for {name}.", { cidr, name: deployment.name }),
      });
      await Promise.allSettled([onRefresh(), loadRules()]);
    } catch (error) {
      onFeedback({ tone: "danger", title: textRef.current("Current IP rule failed"), detail: errorMessage(error) });
      await Promise.allSettled([onRefresh(), loadRules()]);
    } finally {
      setPendingMutation(null);
    }
  };

  const saveRule = async (): Promise<void> => {
    if (!editor) return;
    const parsed = parseAzureFirewallRuleDraft(editor.draft);
    if (!parsed.ok) {
      setEditorError(parsed.error);
      return;
    }
    const action = editor.mode === "create" ? "create" : "update";
    setPendingMutation(action);
    setEditorError(null);
    try {
      const result = editor.mode === "create"
        ? await api.createFirewallRule({ deploymentId: deployment.id, expectedRevision: revision, rule: parsed.value })
        : await api.updateFirewallRule({ deploymentId: deployment.id, expectedRevision: revision, ruleId: editor.ruleId, rule: parsed.value });
      if (!result.ok || !result.value || result.value.provider !== "azure") {
        setEditorError(result.error ?? textRef.current(action === "create" ? "The network security rule could not be created." : "The network security rule could not be updated."));
        return;
      }
      setFirewall(result.value);
      setSelectedDirection(parsed.value.direction);
      setEditor(null);
      onFeedback({
        tone: "success",
        title: textRef.current(action === "create" ? "Firewall rule added" : "Firewall rule updated"),
        detail: textRef.current("{name} now uses the updated {direction} policy.", { name: deployment.name, direction: textRef.current(parsed.value.direction === "ingress" ? "inbound" : "outbound") }),
      });
      await onRefresh();
    } catch (error) {
      setEditorError(errorMessage(error));
    } finally {
      setPendingMutation(null);
    }
  };

  const removeRule = async (): Promise<void> => {
    if (!deleteRule || azureFirewallRuleProtectionReason(deleteRule, deployment.id)) return;
    setPendingMutation("delete");
    setDeleteError(null);
    try {
      const result = await api.deleteFirewallRule({
        deploymentId: deployment.id,
        expectedRevision: revision,
        ruleId: deleteRule.id,
      });
      if (!result.ok || !result.value || result.value.provider !== "azure") {
        setDeleteError(result.error ?? textRef.current("The network security rule could not be deleted."));
        return;
      }
      setFirewall(result.value);
      setDeleteRule(null);
      onFeedback({
        tone: "success",
        title: textRef.current("Firewall rule deleted"),
        detail: textRef.current("{rule} was removed from {name}.", { rule: deleteRule.name, name: deployment.name }),
      });
      await onRefresh();
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setPendingMutation(null);
    }
  };

  const ingressRules = firewall?.rules.filter(({ direction }) => direction === "ingress") ?? [];
  const egressRules = firewall?.rules.filter(({ direction }) => direction === "egress") ?? [];
  const nsgId = firewall?.networkSecurityGroupId ?? deployment.runtime.networkSecurityGroupId ?? t("Pending");
  const nsgName = firewall?.networkSecurityGroupName ?? t("Managed network security group");
  const currentEgressAddress = currentEgressIpv4.state.status === "success"
    ? currentEgressIpv4.state.value.address
    : null;
  const currentEgressCidr = currentEgressIpv4.state.status === "success"
    ? currentEgressIpv4.state.value.cidr
    : null;
  const canAllowCurrentEgressIpv4 = Boolean(
    firewall &&
    currentEgressCidr &&
    currentEgressAddress &&
    !azureFirewallHasSpecificIngressRangeFor(firewall.rules, currentEgressAddress),
  );
  const columns = azureFirewallColumns({
    language,
    currentEgressAddress,
    deploymentId: deployment.id,
    direction: selectedDirection,
    isPending: pendingMutation !== null,
    onDelete: (rule) => {
      if (azureFirewallRuleProtectionReason(rule, deployment.id)) return;
      setDeleteError(null);
      setDeleteRule(rule);
    },
    onEdit: openEditRule,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Tabs className="flex min-h-0 flex-1 flex-col" selectedKey={selectedTab} variant="secondary" onSelectionChange={(key) => {
        if (key === "information" || key === "software" || key === "firewall") onTabChange(key);
      }}>
        <header
          aria-label={t("Virtual machine details header")}
          className="sticky top-0 z-20 shrink-0 space-y-3 bg-background pb-4"
          data-testid="azure-instance-sticky-header"
        >
          <div>
            <Button aria-label={t("Back to managed servers")} size="sm" variant="ghost" onPress={onBack}>
              <FontAwesomeIcon aria-hidden icon={faArrowLeft} />
              {t("Managed Servers")}
            </Button>
          </div>
          <section aria-labelledby="azure-instance-heading" className="space-y-4">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-secondary text-muted">
                  <FontAwesomeIcon aria-hidden icon={faMicrosoft} className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("Virtual machine details")}</p>
                  <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight" id="azure-instance-heading">{deployment.name}</h1>
                  <p className="mt-1 truncate text-sm text-muted">Microsoft Azure · {deployment.runtime.vmName ?? t("VM pending")}</p>
                </div>
              </div>
              <Chip color={statusColor(deployment.status)} variant="soft">
                {translatedDeploymentStatus(deployment, t)}
              </Chip>
            </div>
          </section>
          <Tabs.ListContainer className="w-fit max-w-full">
            <Tabs.List aria-label={t("Server detail sections")} className="w-fit whitespace-nowrap">
              <Tabs.Tab id="information">{t("Information")}<Tabs.Indicator /></Tabs.Tab>
              <Tabs.Tab id="software">{t("Software")}<Tabs.Indicator /></Tabs.Tab>
              <Tabs.Tab id="firewall">{t("Firewall")}<Tabs.Indicator /></Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </header>

        <ScrollShadow
          aria-label={t("Virtual machine details content")}
          className="min-h-0 flex-1 overflow-y-auto pb-12"
          orientation="vertical"
          role="region"
          size={48}
        >
          <div className="space-y-6">
            {notices}
            <Tabs.Panel className="space-y-6" id="information">
              <Card variant="secondary">
                <Card.Header>
                  <Card.Title>{t("Virtual machine metadata")}</Card.Title>
                  <Card.Description>{t("Compute and network identifiers for this tagged managed server.")}</Card.Description>
                </Card.Header>
                <Card.Content>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                    <DeploymentDetail label={t("VM name")} value={deployment.runtime.vmName ?? t("Pending")} mono />
                    <DeploymentDetail label={t("VM size")} value={deployment.spec.vmSize} mono />
                    <DeploymentDetail label={t("Location")} value={deployment.spec.location} mono />
                    <DeploymentDetail label={t("Resource group")} value={firewall?.resourceGroupName ?? deployment.runtime.resourceGroupName ?? t("Pending")} mono />
                    <DeploymentDetail
                      label={t("Public IP")}
                      value={deployment.runtime.publicIpAddress ?? t("None")}
                      mono
                      onCopy={deployment.runtime.publicIpAddress ? () => { void copyCloudIpAddress(api, deployment.id, "public", language); } : undefined}
                    />
                    <DeploymentDetail
                      label={t("Private IP")}
                      value={deployment.runtime.privateIpAddress ?? t("Pending")}
                      mono
                      onCopy={deployment.runtime.privateIpAddress ? () => { void copyCloudIpAddress(api, deployment.id, "private", language); } : undefined}
                    />
                    <DeploymentDetail label="VNet" value={deployment.runtime.vnetId ?? deployment.spec.vnetId ?? t("Pending")} mono />
                    <DeploymentDetail label={t("Subnet")} value={deployment.runtime.subnetId ?? deployment.spec.subnetId ?? t("Pending")} mono />
                    <DeploymentDetail label={t("Network security group")} value={nsgId} mono />
                    <DeploymentDetail label={t("Network interface")} value={deployment.runtime.networkInterfaceId ?? t("Pending")} mono />
                    <DeploymentDetail label={t("OS disk")} value={deployment.runtime.osDiskId ?? t("Pending")} mono />
                    <DeploymentDetail label={t("Provisioning")} value={deployment.runtime.provisioningState ?? t("Pending")} />
                  </dl>
                </Card.Content>
              </Card>

              <CloudServerOperations
                active={active && selectedTab === "information"}
                api={api}
                deployment={deployment}
                hasSshCredential={hasSshCredential}
                onFeedback={onFeedback}
              />
            </Tabs.Panel>

            <Tabs.Panel className="space-y-4" id="software">
              {selectedTab === "software" ? (
                <ManagedSoftwarePanel
                  api={api}
                  credentialId={deployment.credentialId}
                  deploymentId={deployment.id}
                  publicIp={deployment.runtime.publicIpAddress}
                  serverRunning={deployment.status === "running" && deployment.runtime.instanceState === "running"}
                />
              ) : null}
            </Tabs.Panel>

            <Tabs.Panel id="firewall">
              {selectedTab === "firewall" ? (
                <Card variant="secondary">
                  <Card.Header className="flex-col items-stretch gap-4 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                      <Card.Title>{t("Firewall rules")}</Card.Title>
                      <Card.Description>{nsgName} · {nsgId}</Card.Description>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2 self-end sm:self-auto">
                      <Tooltip delay={0}>
                        <Button
                          aria-label={t("Refresh firewall rules")}
                          isDisabled={isLoadingRules || pendingMutation !== null}
                          isIconOnly
                          size="sm"
                          variant="outline"
                          onPress={() => void Promise.allSettled([
                            loadRules(),
                            currentEgressIpv4.refresh(),
                          ])}
                        >
                          <FontAwesomeIcon aria-hidden icon={faArrowsRotate} className={isLoadingRules ? "animate-spin" : ""} />
                        </Button>
                        <Tooltip.Content>{t("Refresh firewall rules")}</Tooltip.Content>
                      </Tooltip>
                      {canAllowCurrentEgressIpv4 && currentEgressCidr ? (
                        <Button
                          aria-label={t("Allow current IP {cidr}", { cidr: currentEgressCidr })}
                          className="text-success"
                          isDisabled={pendingMutation !== null}
                          isPending={pendingMutation === "current-ip"}
                          size="sm"
                          variant="outline"
                          onPress={() => void allowCurrentEgressIpv4()}
                        >
                          <FontAwesomeIcon aria-hidden icon={faShieldHalved} />
                          {t("Allow my IP")}
                        </Button>
                      ) : null}
                      <Button
                        isDisabled={!firewall || isLoadingRules || pendingMutation !== null}
                        size="sm"
                        variant="primary"
                        onPress={openCreateRule}
                      >
                        <FontAwesomeIcon aria-hidden icon={faPlus} /> {t("Add rule")}
                      </Button>
                    </div>
                  </Card.Header>
                  <Card.Content className="space-y-4">
                    <Tabs
                      selectedKey={selectedDirection}
                      variant="secondary"
                      onSelectionChange={(key) => {
                        if (key === "ingress" || key === "egress") setSelectedDirection(key);
                      }}
                    >
                      <Tabs.ListContainer className="w-fit max-w-full">
                        <Tabs.List aria-label={t("Firewall rule direction")} className="w-fit whitespace-nowrap">
                          <Tabs.Tab className="min-w-28 whitespace-nowrap" id="ingress">
                            {t("Inbound")} <Chip className="ml-1" size="sm" variant="soft">{ingressRules.length.toLocaleString(language)}</Chip>
                            <Tabs.Indicator />
                          </Tabs.Tab>
                          <Tabs.Tab className="min-w-28 whitespace-nowrap" id="egress">
                            {t("Outbound")} <Chip className="ml-1" size="sm" variant="soft">{egressRules.length.toLocaleString(language)}</Chip>
                            <Tabs.Indicator />
                          </Tabs.Tab>
                        </Tabs.List>
                      </Tabs.ListContainer>
                      {(["ingress", "egress"] as const).map((direction) => (
                        <Tabs.Panel className="pt-4" id={direction} key={direction}>
                          <AzureFirewallRulesContent
                            columns={columns}
                            deploymentId={deployment.id}
                            direction={direction}
                            firewall={firewall}
                            isLoading={isLoadingRules}
                            isPending={pendingMutation !== null}
                            rules={direction === "ingress" ? ingressRules : egressRules}
                            rulesError={rulesError}
                            onEdit={openEditRule}
                            onRetry={() => void loadRules()}
                          />
                        </Tabs.Panel>
                      ))}
                    </Tabs>
                  </Card.Content>
                </Card>
              ) : null}
            </Tabs.Panel>
          </div>
        </ScrollShadow>
      </Tabs>

      <AzureFirewallRuleSheet
        editor={editor}
        error={editorError}
        isPending={pendingMutation === "create" || pendingMutation === "update"}
        onChange={setEditor}
        onClose={() => {
          if (pendingMutation === null) {
            setEditor(null);
            setEditorError(null);
          }
        }}
        onSave={() => void saveRule()}
      />

      <AlertDialog.Backdrop
        isOpen={deleteRule !== null}
        variant="blur"
        onOpenChange={(open) => {
          if (!open && pendingMutation !== "delete") {
            setDeleteRule(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialog.Container placement="center" size="sm">
          <AlertDialog.Dialog className="sm:max-w-[460px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger"><FontAwesomeIcon aria-hidden icon={faTriangleExclamation} className="size-5" /></AlertDialog.Icon>
              <AlertDialog.Heading>{t("Delete firewall rule?")}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <div className="space-y-3 text-sm leading-6 text-muted">
                <p>{deleteRule ? t("{rule} will be removed from {direction}.", { rule: deleteRule.name, direction: t(deleteRule.direction === "ingress" ? "inbound" : "outbound") }) : t("This network security rule will be removed.")}</p>
                <p>{t("This change takes effect immediately in Microsoft Azure.")}</p>
                {deleteError ? <InlineMessage tone="danger" title={t("Rule deletion failed")} detail={deleteError} /> : null}
              </div>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button isDisabled={pendingMutation === "delete"} variant="tertiary" onPress={() => setDeleteRule(null)}>{t("Cancel")}</Button>
              <Button isPending={pendingMutation === "delete"} variant="danger" onPress={() => void removeRule()}>{t("Delete rule")}</Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}

function AzureFirewallRulesContent({
  columns,
  deploymentId,
  direction,
  firewall,
  isLoading,
  isPending,
  rules,
  rulesError,
  onEdit,
  onRetry,
}: {
  readonly columns: DataGridColumn<AzureFirewallRule>[];
  readonly deploymentId: string;
  readonly direction: AzureFirewallDirection;
  readonly firewall: AzureFirewallSnapshot | null;
  readonly isLoading: boolean;
  readonly isPending: boolean;
  readonly rules: readonly AzureFirewallRule[];
  readonly rulesError: string | null;
  readonly onEdit: (rule: AzureFirewallRule) => void;
  readonly onRetry: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  const accentedColumns = useMemo(() => columns.map((column) => ({
    ...column,
    cellClassName: `firewall-rule-cell ${column.cellClassName ?? ""}`.trim(),
  })), [columns]);
  if (isLoading && !firewall) {
    return (
      <div aria-label={t("Loading {direction} rules", { direction: t(direction === "ingress" ? "Inbound" : "Outbound") })} className="space-y-2 py-2">
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    );
  }
  if (rulesError && !firewall) {
    return (
      <div className="space-y-3">
        <InlineMessage tone="danger" title={t("Firewall rules unavailable")} detail={rulesError} />
        <Button size="sm" variant="outline" onPress={onRetry}>{t("Try again")}</Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {rulesError ? <InlineMessage tone="warning" title={t("Refresh failed")} detail={t("{error} The last loaded rules remain visible.", { error: rulesError })} /> : null}
      <DataGrid
        aria-label={t("{direction} firewall rules", { direction: t(direction === "ingress" ? "Inbound" : "Outbound") })}
        className="firewall-rules-grid [&_tbody_tr]:cursor-[var(--cursor-interactive)]"
        columns={accentedColumns}
        contentClassName="min-w-[1050px]"
        data={[...rules]}
        disabledKeys={rules.filter((rule) => isPending || azureFirewallRuleEditUnsupportedReason(rule, deploymentId)).map(({ id }) => id)}
        getRowId={(rule) => rule.id}
        onRowAction={(key) => {
          const rule = rules.find(({ id }) => id === String(key));
          if (rule && !isPending && !azureFirewallRuleEditUnsupportedReason(rule, deploymentId)) onEdit(rule);
        }}
        renderEmptyState={() => (
          <div className="py-8 text-center">
            <p className="text-sm font-medium">{t(direction === "ingress" ? "No inbound rules" : "No outbound rules")}</p>
            <p className="mt-1 text-xs text-muted">{t("Add a network security rule for the traffic this server needs.")}</p>
          </div>
        )}
        verticalAlign="top"
        variant="secondary"
      />
    </div>
  );
}

function AzureFirewallRuleSheet({
  editor,
  error,
  isPending,
  onChange,
  onClose,
  onSave,
}: {
  readonly editor: AzureFirewallEditorState | null;
  readonly error: string | null;
  readonly isPending: boolean;
  readonly onChange: (editor: AzureFirewallEditorState) => void;
  readonly onClose: () => void;
  readonly onSave: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  const draft = editor?.draft;
  const isEdit = editor?.mode === "edit";
  const publicIngress = Boolean(
    draft?.direction === "ingress" &&
    draft.access === "allow" &&
    azureFirewallDraftValues(draft.sourceAddressPrefixes).some((prefix) => (
      ["*", "0.0.0.0/0", "::/0", "internet"].includes(prefix.toLowerCase())
    )),
  );
  const updateDraft = (nextDraft: AzureFirewallRuleDraft): void => {
    if (!editor) return;
    onChange(editor.mode === "edit"
      ? { mode: "edit", ruleId: editor.ruleId, draft: nextDraft }
      : { mode: "create", draft: nextDraft });
  };

  return (
    <Sheet
      isDismissable={!isPending}
      isOpen={editor !== null}
      placement="right"
      onOpenChange={(open) => { if (!open) onClose(); }}
    >
      <Sheet.Backdrop variant="blur">
        <Sheet.Content className="h-full w-full max-w-[540px]">
          <Sheet.Dialog className="h-full">
            <Sheet.CloseTrigger aria-label={t("Close firewall rule editor")} autoFocus isDisabled={isPending} />
            <Sheet.Header>
              <Sheet.Heading>{t(isEdit ? "Edit firewall rule" : "Add firewall rule")}</Sheet.Heading>
              <p className="text-sm leading-6 text-muted">
                {t(isEdit ? "Update this Azure network security rule. Its resource name stays fixed." : "Create one rule in the deployment network security group.")}
              </p>
            </Sheet.Header>
            <Sheet.Body className="min-h-0 space-y-5 overflow-auto">
              {draft ? (
                <>
                  {error ? <InlineMessage tone="danger" title={t("Firewall rule invalid")} detail={localizedTailReason(error, t) ?? error} /> : null}
                  {publicIngress ? (
                    <InlineMessage tone="warning" title={t("Public inbound access")} detail={t("This allow rule accepts inbound traffic from the public Internet. Review the source and destination ports before saving.")} />
                  ) : null}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <CloudTextField
                      description={t(isEdit ? "Rule names cannot be changed after creation." : "Unique within this network security group.")}
                      isDisabled={isEdit || isPending}
                      label={t("Name")}
                      placeholder="allow-operator-ssh"
                      value={draft.name}
                      onChange={(name) => updateDraft({ ...draft, name })}
                    />
                    <CloudTextField
                      description={t("100–4096; lower numbers run first.")}
                      inputMode="numeric"
                      isDisabled={isPending}
                      label={t("Priority")}
                      value={draft.priority}
                      onChange={(priority) => updateDraft({ ...draft, priority })}
                    />
                    <CloudNativeSelect
                      isDisabled={isPending}
                      label={t("Direction")}
                      options={[{ value: "ingress", label: t("Inbound") }, { value: "egress", label: t("Outbound") }]}
                      value={draft.direction}
                      onChange={(direction) => {
                        if (direction === "ingress" || direction === "egress") updateDraft({ ...draft, direction });
                      }}
                    />
                    <CloudNativeSelect
                      isDisabled={isPending}
                      label={t("Access")}
                      options={[{ value: "allow", label: t("Allow") }, { value: "deny", label: t("Deny") }]}
                      value={draft.access}
                      onChange={(access) => {
                        if (access === "allow" || access === "deny") updateDraft({ ...draft, access });
                      }}
                    />
                    <CloudNativeSelect
                      isDisabled={isPending}
                      label={t("Protocol")}
                      options={[
                        { value: "*", label: t("Any") },
                        { value: "tcp", label: "TCP" },
                        { value: "udp", label: "UDP" },
                        { value: "icmp", label: "ICMP" },
                        { value: "ah", label: "AH" },
                        { value: "esp", label: "ESP" },
                      ]}
                      value={draft.protocol}
                      onChange={(protocol) => {
                        if (isAzureFirewallProtocol(protocol)) updateDraft({ ...draft, protocol });
                      }}
                    />
                    <CloudTextArea
                      description={t("One port, ordered range, or * per line. Multiple values use Azure augmented-rule semantics.")}
                      isDisabled={isPending}
                      label={t("Source Port Ranges")}
                      value={draft.sourcePortRanges}
                      onChange={(sourcePortRanges) => updateDraft({ ...draft, sourcePortRanges })}
                    />
                    <CloudTextArea
                      description={t("One CIDR, IP address, *, or Azure service tag per line.")}
                      isDisabled={isPending}
                      label={t("Source Address Prefixes")}
                      value={draft.sourceAddressPrefixes}
                      onChange={(sourceAddressPrefixes) => updateDraft({ ...draft, sourceAddressPrefixes })}
                    />
                    <CloudTextArea
                      description={t("One port, ordered range, or * per line. Multiple values use Azure augmented-rule semantics.")}
                      isDisabled={isPending}
                      label={t("Destination Port Ranges")}
                      value={draft.destinationPortRanges}
                      onChange={(destinationPortRanges) => updateDraft({ ...draft, destinationPortRanges })}
                    />
                    <CloudTextArea
                      description={t("One CIDR, IP address, *, or Azure service tag per line.")}
                      isDisabled={isPending}
                      label={t("Destination Address Prefixes")}
                      value={draft.destinationAddressPrefixes}
                      onChange={(destinationAddressPrefixes) => updateDraft({ ...draft, destinationAddressPrefixes })}
                    />
                  </div>
                  <CloudTextField
                    description={t("Optional Azure network security rule description (140 characters maximum).")}
                    isDisabled={isPending}
                    label={t("Description")}
                    placeholder={t("Why this access is needed")}
                    value={draft.description}
                    onChange={(description) => updateDraft({ ...draft, description })}
                  />
                </>
              ) : null}
            </Sheet.Body>
            <Sheet.Footer>
              <Button isDisabled={isPending} variant="tertiary" onPress={onClose}>{t("Cancel")}</Button>
              <Button isPending={isPending} variant="primary" onPress={onSave}>{t(isEdit ? "Save changes" : "Add rule")}</Button>
            </Sheet.Footer>
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Sheet>
  );
}

function azureFirewallColumns({
  language,
  currentEgressAddress,
  deploymentId,
  direction,
  isPending,
  onDelete,
  onEdit,
}: {
  readonly language: ReturnType<typeof useApplicationLanguage>;
  readonly currentEgressAddress: string | null;
  readonly deploymentId: string;
  readonly direction: AzureFirewallDirection;
  readonly isPending: boolean;
  readonly onDelete: (rule: AzureFirewallRule) => void;
  readonly onEdit: (rule: AzureFirewallRule) => void;
}): DataGridColumn<AzureFirewallRule>[] {
  const t = (phrase: Parameters<typeof cloudDeploymentTailText>[1], values?: Readonly<Record<string, string>>) => cloudDeploymentTailText(language, phrase, values);
  return [
    {
      id: "name",
      header: t("Name"),
      isRowHeader: true,
      minWidth: 190,
      cell: (rule) => (
        <div
          className="flex min-w-0 flex-col items-start gap-1"
          data-firewall-rule-accent={azureFirewallRuleAccent(rule, currentEgressAddress) ?? undefined}
        >
          <span className="max-w-48 truncate font-mono text-xs" title={rule.name}>{rule.name}</span>
          <div className="flex flex-wrap gap-1">
            <Chip size="sm" variant="soft">{rule.isDefault ? t("Azure default") : azureFirewallRuleProtectionReason(rule, deploymentId) ? t("Sliver GUI baseline") : rule.managed ? "Sliver GUI" : "Azure"}</Chip>
            {rule.editUnsupportedReason ? (
              <Chip color="warning" size="sm" title={rule.editUnsupportedReason} variant="soft">{t("Edit unavailable")}</Chip>
            ) : null}
          </div>
        </div>
      ),
    },
    { id: "priority", header: t("Priority"), minWidth: 90, accessorKey: "priority" },
    { id: "access", header: t("Access"), minWidth: 90, cell: (rule) => t(rule.access === "allow" ? "Allow" : "Deny") },
    { id: "protocol", header: t("Protocol"), minWidth: 90, cell: (rule) => rule.protocol === "*" ? t("Any") : rule.protocol.toUpperCase() },
    {
      id: "source",
      header: t(direction === "ingress" ? "Source" : "Source address"),
      minWidth: 170,
      cell: (rule) => (
        <AzureFirewallEndpoint
          addressPrefixes={rule.sourceAddressPrefixes}
          applicationSecurityGroupIds={rule.sourceApplicationSecurityGroupIds}
          currentEgressAddress={currentEgressAddress}
          portRanges={rule.sourcePortRanges}
          ruleAccent={azureFirewallRuleAccent(rule, currentEgressAddress)}
        />
      ),
    },
    {
      id: "destination",
      header: t(direction === "egress" ? "Destination" : "Destination address"),
      minWidth: 190,
      cell: (rule) => (
        <AzureFirewallEndpoint
          addressPrefixes={rule.destinationAddressPrefixes}
          applicationSecurityGroupIds={rule.destinationApplicationSecurityGroupIds}
          currentEgressAddress={currentEgressAddress}
          portRanges={rule.destinationPortRanges}
          ruleAccent={azureFirewallRuleAccent(rule, currentEgressAddress)}
        />
      ),
    },
    {
      id: "actions",
      header: t("Actions"),
      align: "end",
      minWidth: 104,
      cell: (rule) => (
        <div
          className="flex justify-end gap-1"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Tooltip delay={0}>
            <Button
              aria-label={t("Edit firewall rule {name}", { name: rule.name })}
              isDisabled={isPending || Boolean(azureFirewallRuleEditUnsupportedReason(rule, deploymentId))}
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={() => onEdit(rule)}
            >
              <FontAwesomeIcon aria-hidden icon={faPen} />
            </Button>
            <Tooltip.Content>{localizedTailReason(azureFirewallRuleEditUnsupportedReason(rule, deploymentId), t) ?? t("Edit rule")}</Tooltip.Content>
          </Tooltip>
          <Tooltip delay={0}>
            <Button
              aria-label={t("Delete firewall rule {name}", { name: rule.name })}
              isDisabled={isPending || Boolean(azureFirewallRuleProtectionReason(rule, deploymentId))}
              isIconOnly
              size="sm"
              variant="danger-soft"
              onPress={() => onDelete(rule)}
            >
              <FontAwesomeIcon aria-hidden icon={faTrash} />
            </Button>
            <Tooltip.Content>{localizedTailReason(azureFirewallRuleProtectionReason(rule, deploymentId), t) ?? t("Delete rule")}</Tooltip.Content>
          </Tooltip>
        </div>
      ),
    },
  ];
}

function AzureFirewallEndpoint({
  addressPrefixes,
  applicationSecurityGroupIds,
  currentEgressAddress,
  portRanges,
  ruleAccent,
}: {
  readonly addressPrefixes: readonly string[];
  readonly applicationSecurityGroupIds: readonly string[];
  readonly currentEgressAddress: string | null;
  readonly portRanges: readonly string[];
  readonly ruleAccent: FirewallIpv4Accent;
}): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  return (
    <div className="flex min-w-0 flex-col gap-1 font-mono text-xs">
      {addressPrefixes.map((prefix, index) => (
        <FirewallIpv4Cidr
          accent={firewallIpv4ValueAccent(prefix, ruleAccent, currentEgressAddress)}
          key={`prefix-${index}-${prefix}`}
          value={prefix}
        />
      ))}
      {applicationSecurityGroupIds.map((id, index) => (
        <span className="max-w-72 truncate" key={`asg-${index}-${id}`} title={id}>{t("ASG")} · {id}</span>
      ))}
      <span className="text-muted">{t("Ports")} · {portRanges.join(", ")}</span>
    </div>
  );
}

function FirewallIpv4Cidr({
  accent,
  value,
}: {
  readonly accent: FirewallIpv4Accent;
  readonly value: string;
}): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  return (
    <span className="inline-flex w-fit flex-wrap items-center gap-1.5">
      <span>{value}</span>
      {accent ? (
        <Chip color={accent} size="sm" variant="soft">
          {t(accent === "danger" ? "Any IPv4" : "Current IP")}
        </Chip>
      ) : null}
    </span>
  );
}

function firewallIpv4ValueAccent(
  cidr: string,
  ruleAccent: FirewallIpv4Accent,
  currentEgressAddress: string | null,
): FirewallIpv4Accent {
  if (ruleAccent === "danger") return isAnyIpv4Cidr(cidr) ? "danger" : null;
  if (
    ruleAccent === "success" &&
    currentEgressAddress !== null &&
    ipv4RangeContainsAddress(cidr, currentEgressAddress)
  ) {
    return "success";
  }
  return null;
}

function awsFirewallRuleAccent(
  rule: AwsFirewallRule,
  currentEgressAddress: string | null,
): FirewallIpv4Accent {
  return firewallIpv4Accent(
    rule.peerType === "ipv4" ? [rule.peer] : [],
    currentEgressAddress,
  );
}

function azureFirewallRuleAccent(
  rule: AzureFirewallRule,
  currentEgressAddress: string | null,
): FirewallIpv4Accent {
  return firewallIpv4Accent(
    [...rule.sourceAddressPrefixes, ...rule.destinationAddressPrefixes],
    currentEgressAddress,
  );
}

function awsFirewallHasSpecificIngressRangeFor(
  rules: readonly AwsFirewallRule[],
  currentEgressAddress: string,
): boolean {
  return rules.some((rule) => (
    rule.direction === "ingress" &&
    rule.peerType === "ipv4" &&
    !isAnyIpv4Cidr(rule.peer) &&
    ipv4CidrContainsAddress(rule.peer, currentEgressAddress)
  ));
}

function azureFirewallHasSpecificIngressRangeFor(
  rules: readonly AzureFirewallRule[],
  currentEgressAddress: string,
): boolean {
  return rules.some((rule) => (
    rule.direction === "ingress" &&
    rule.access === "allow" &&
    rule.sourceAddressPrefixes.some((cidr) => (
      !isAnyIpv4Cidr(cidr) && ipv4RangeContainsAddress(cidr, currentEgressAddress)
    ))
  ));
}

function appendUniqueCidr(cidrs: readonly string[], cidr: string): readonly string[] {
  return cidrs.includes(cidr) ? cidrs : [...cidrs, cidr];
}

function azureFirewallRuleProtectionReason(rule: AzureFirewallRule, deploymentId: string): string | null {
  if (rule.isDefault) return "Azure default rules are read-only here.";
  const baselineKind = rule.name.startsWith("sliver-gui-ssh-")
    ? "ssh"
    : rule.name.startsWith("sliver-gui-operator-")
      ? "operator"
      : null;
  return baselineKind !== null && rule.description === `sliver-gui:${deploymentId}:baseline:${baselineKind}`
    ? "Sliver GUI baseline rules are managed through the deployment access settings."
    : null;
}

function azureFirewallRuleEditUnsupportedReason(rule: AzureFirewallRule, deploymentId: string): string | null {
  return azureFirewallRuleProtectionReason(rule, deploymentId) ?? rule.editUnsupportedReason;
}

function initialAzureFirewallRuleDraft(direction: AzureFirewallDirection): AzureFirewallRuleDraft {
  return {
    name: "allow-operator-ssh",
    priority: "1200",
    direction,
    access: "allow",
    protocol: "tcp",
    sourceAddressPrefixes: "",
    sourcePortRanges: "*",
    destinationAddressPrefixes: "*",
    destinationPortRanges: "22",
    description: "",
  };
}

function azureFirewallRuleDraft(rule: AzureFirewallRule): AzureFirewallRuleDraft {
  return {
    name: rule.name,
    priority: String(rule.priority),
    direction: rule.direction,
    access: rule.access,
    protocol: rule.protocol,
    sourceAddressPrefixes: rule.sourceAddressPrefixes.join("\n"),
    sourcePortRanges: rule.sourcePortRanges.join("\n"),
    destinationAddressPrefixes: rule.destinationAddressPrefixes.join("\n"),
    destinationPortRanges: rule.destinationPortRanges.join("\n"),
    description: rule.description ?? "",
  };
}

function parseAzureFirewallRuleDraft(
  draft: AzureFirewallRuleDraft,
): { readonly ok: true; readonly value: AzureFirewallRuleSpec } | { readonly ok: false; readonly error: string } {
  const name = draft.name.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u.test(name)) {
    return { ok: false, error: "Name must be 1–80 characters and use letters, numbers, dot, dash, or underscore." };
  }
  const priority = strictInteger(draft.priority);
  if (priority === null || priority < 100 || priority > 4_096) {
    return { ok: false, error: "Priority must be an integer from 100 to 4096." };
  }
  if (priority >= 1_000 && priority <= 1_199) {
    return { ok: false, error: "Priorities 1000 through 1199 are reserved for baseline access." };
  }
  const sourceAddressPrefixes = parseAzureFirewallDraftValues(
    draft.sourceAddressPrefixes,
    validAzureAddressPrefix,
  );
  const destinationAddressPrefixes = parseAzureFirewallDraftValues(
    draft.destinationAddressPrefixes,
    validAzureAddressPrefix,
  );
  if (!sourceAddressPrefixes.ok || !destinationAddressPrefixes.ok) {
    return { ok: false, error: "Enter one source and destination CIDR, IP address, *, or Azure service tag per line." };
  }
  const sourcePortRanges = parseAzureFirewallDraftValues(
    draft.sourcePortRanges,
    validAzurePortRange,
  );
  const destinationPortRanges = parseAzureFirewallDraftValues(
    draft.destinationPortRanges,
    validAzurePortRange,
  );
  if (!sourcePortRanges.ok || !destinationPortRanges.ok) {
    return { ok: false, error: "Enter one port per line as *, a value from 0 to 65535, or an ordered range such as 8000-8100." };
  }
  const description = draft.description.trim();
  if (description.length > 140 || /[\u0000-\u001f\u007f]/u.test(description)) {
    return { ok: false, error: "Description must be 140 printable characters or fewer." };
  }
  return {
    ok: true,
    value: {
      name,
      priority,
      direction: draft.direction,
      access: draft.access,
      protocol: draft.protocol,
      sourceAddressPrefixes: sourceAddressPrefixes.value,
      sourcePortRanges: sourcePortRanges.value,
      destinationAddressPrefixes: destinationAddressPrefixes.value,
      destinationPortRanges: destinationPortRanges.value,
      description: description || null,
    },
  };
}

function azureFirewallDraftValues(value: string): readonly string[] {
  return value.split(/\r?\n/u).map((entry) => entry.trim()).filter(Boolean);
}

function parseAzureFirewallDraftValues(
  value: string,
  validate: (entry: string) => boolean,
): { readonly ok: true; readonly value: readonly string[] } | { readonly ok: false } {
  const values = azureFirewallDraftValues(value);
  if (values.length === 0 || values.length > AZURE_FIREWALL_RULE_MAX_VALUES || !values.every(validate)) {
    return { ok: false };
  }
  return { ok: true, value: values };
}

function isAzureFirewallProtocol(value: string): value is AzureFirewallProtocol {
  return ["*", "tcp", "udp", "icmp", "ah", "esp"].includes(value);
}

function validAzureAddressPrefix(value: string): boolean {
  return value.length > 0 && value.length <= 128 && !/[\s\u0000-\u001f\u007f]/u.test(value);
}

function validAzurePortRange(value: string): boolean {
  if (value === "*") return true;
  const match = /^(\d{1,5})(?:-(\d{1,5}))?$/u.exec(value);
  if (!match) return false;
  const start = Number(match[1]);
  const end = Number(match[2] ?? match[1]);
  return start <= end && end <= 65_535;
}

function AwsFirewallRulesContent({
  columns,
  direction,
  firewall,
  isLoading,
  isPending,
  rules,
  rulesError,
  onEdit,
  onRetry,
}: {
  readonly columns: DataGridColumn<AwsFirewallRule>[];
  readonly direction: AwsFirewallDirection;
  readonly firewall: AwsFirewallSnapshot | null;
  readonly isLoading: boolean;
  readonly isPending: boolean;
  readonly rules: readonly AwsFirewallRule[];
  readonly rulesError: string | null;
  readonly onEdit: (rule: AwsFirewallRule) => void;
  readonly onRetry: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  const accentedColumns = useMemo(() => columns.map((column) => ({
    ...column,
    cellClassName: `firewall-rule-cell ${column.cellClassName ?? ""}`.trim(),
  })), [columns]);
  if (isLoading && !firewall) {
    return (
      <div aria-label={t("Loading {direction} rules", { direction: t(direction === "ingress" ? "Inbound" : "Outbound") })} className="space-y-2 py-2">
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    );
  }
  if (rulesError && !firewall) {
    return (
      <div className="space-y-3">
        <InlineMessage tone="danger" title={t("Firewall rules unavailable")} detail={rulesError} />
        <Button size="sm" variant="outline" onPress={onRetry}>{t("Try again")}</Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {rulesError ? <InlineMessage tone="warning" title={t("Refresh failed")} detail={t("{error} The last loaded rules remain visible.", { error: rulesError })} /> : null}
      <DataGrid
        aria-label={t("{direction} firewall rules", { direction: t(direction === "ingress" ? "Inbound" : "Outbound") })}
        className="firewall-rules-grid [&_tbody_tr]:cursor-[var(--cursor-interactive)]"
        columns={accentedColumns}
        contentClassName="min-w-[900px]"
        data={[...rules]}
        {...(isPending ? { disabledKeys: rules.map(({ id }) => id) } : {})}
        getRowId={(rule) => rule.id}
        onRowAction={(key) => {
          const rule = rules.find(({ id }) => id === String(key));
          if (rule && !isPending) onEdit(rule);
        }}
        renderEmptyState={() => (
          <div className="py-8 text-center">
            <p className="text-sm font-medium">{t(direction === "ingress" ? "No inbound rules" : "No outbound rules")}</p>
            <p className="mt-1 text-xs text-muted">{t("Add a managed rule to allow the traffic this server needs.")}</p>
          </div>
        )}
        verticalAlign="top"
        variant="secondary"
      />
    </div>
  );
}

function AwsFirewallRuleSheet({
  editor,
  error,
  isPending,
  onChange,
  onClose,
  onSave,
}: {
  readonly editor: AwsFirewallEditorState | null;
  readonly error: string | null;
  readonly isPending: boolean;
  readonly onChange: (editor: AwsFirewallEditorState) => void;
  readonly onClose: () => void;
  readonly onSave: () => void;
}): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  const draft = editor?.draft;
  const isEdit = editor?.mode === "edit";
  const selectedPreset = AWS_FIREWALL_PRESETS.find(({ id }) => id === draft?.preset);
  const publicIngress = Boolean(
    draft?.direction === "ingress" &&
    ((draft.peerType === "ipv4" && draft.peer.trim() === "0.0.0.0/0") ||
      (draft.peerType === "ipv6" && draft.peer.trim() === "::/0")),
  );

  const updateDraft = (nextDraft: AwsFirewallRuleDraft): void => {
    if (!editor) return;
    onChange(editor.mode === "edit"
      ? { mode: "edit", ruleId: editor.ruleId, draft: nextDraft }
      : { mode: "create", draft: nextDraft });
  };

  return (
    <Sheet
      isDismissable={!isPending}
      isOpen={editor !== null}
      placement="right"
      onOpenChange={(open) => { if (!open) onClose(); }}
    >
      <Sheet.Backdrop variant="blur">
        <Sheet.Content className="h-full w-full max-w-[500px]">
          <Sheet.Dialog className="h-full">
            <Sheet.CloseTrigger aria-label={t("Close firewall rule editor")} autoFocus isDisabled={isPending} />
            <Sheet.Header>
              <Sheet.Heading>{t(isEdit ? "Edit firewall rule" : "Add firewall rule")}</Sheet.Heading>
              <p className="text-sm leading-6 text-muted">
                {t(isEdit
                  ? "AWS keeps the rule direction and peer kind fixed. Other rule fields can be updated."
                  : "Create one managed rule in the deployment security group.")}
              </p>
            </Sheet.Header>
            <Sheet.Body className="min-h-0 space-y-5 overflow-auto">
              {draft ? (
                <>
                  {error ? <InlineMessage tone="danger" title={t("Firewall rule invalid")} detail={localizedTailReason(error, t) ?? error} /> : null}
                  {publicIngress ? (
                    <InlineMessage
                      tone="warning"
                      title={t("Public inbound access")}
                      detail={t("{peer} allows this port or protocol from every {version} address. Review the exposure before saving.", { peer: draft.peer.trim(), version: draft.peerType === "ipv4" ? "IPv4" : "IPv6" })}
                    />
                  ) : null}
                  <CloudNativeSelect
                    description={isEdit ? t("Direction cannot be changed after AWS creates a rule.") : undefined}
                    isDisabled={isEdit || isPending}
                    label={t("Direction")}
                    options={[
                      { value: "ingress", label: t("Inbound") },
                      { value: "egress", label: t("Outbound") },
                    ]}
                    value={draft.direction}
                    onChange={(direction) => {
                      if (direction === "ingress" || direction === "egress") updateDraft({ ...draft, direction });
                    }}
                  />
                  <CloudRichSelect
                    description={selectedPreset ? t(selectedPreset.description as Parameters<typeof t>[0]) : undefined}
                    isDisabled={isPending}
                    label={t("Type")}
                    options={AWS_FIREWALL_PRESETS.map((preset) => ({
                      value: preset.id,
                      label: t(preset.label as Parameters<typeof t>[0]),
                      description: t(preset.description as Parameters<typeof t>[0]),
                    }))}
                    value={draft.preset}
                    onChange={(presetId) => updateDraft(applyAwsFirewallPreset(draft, presetId))}
                  />
                  {draft.preset === "custom-protocol" ? (
                    <CloudTextField
                      description={t("Use the canonical IP protocol number from 0 to 255.")}
                      inputMode="numeric"
                      isDisabled={isPending}
                      label={t("Protocol number")}
                      placeholder={t("For example, 50")}
                      value={draft.protocol}
                      onChange={(protocol) => updateDraft({ ...draft, protocol })}
                    />
                  ) : null}
                  {awsFirewallPresetNeedsPorts(draft.preset) ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <CloudTextField
                        description={awsFirewallPresetUsesIcmp(draft.preset) ? t("-1 means every type.") : "0–65535"}
                        inputMode="numeric"
                        isDisabled={isPending}
                        label={t(awsFirewallPresetUsesIcmp(draft.preset) ? "ICMP type" : "From port")}
                        value={draft.fromPort}
                        onChange={(fromPort) => updateDraft({ ...draft, fromPort })}
                      />
                      <CloudTextField
                        description={awsFirewallPresetUsesIcmp(draft.preset) ? t("-1 means every code.") : "0–65535"}
                        inputMode="numeric"
                        isDisabled={isPending}
                        label={t(awsFirewallPresetUsesIcmp(draft.preset) ? "ICMP code" : "To port")}
                        value={draft.toPort}
                        onChange={(toPort) => updateDraft({ ...draft, toPort })}
                      />
                    </div>
                  ) : null}
                  <CloudNativeSelect
                    description={isEdit ? t("Peer type cannot be changed after AWS creates a rule.") : undefined}
                    isDisabled={isEdit || isPending}
                    label={t(draft.direction === "ingress" ? "Source type" : "Destination type")}
                    options={[
                      { value: "ipv4", label: "IPv4 CIDR" },
                      { value: "ipv6", label: "IPv6 CIDR" },
                      { value: "prefix-list", label: t("Prefix list") },
                      { value: "security-group", label: t("Security group") },
                    ]}
                    value={draft.peerType}
                    onChange={(peerType) => {
                      if (isAwsFirewallPeerType(peerType)) updateDraft({ ...draft, peerType, peer: "" });
                    }}
                  />
                  <CloudTextField
                    description={awsFirewallPeerDescription(draft.direction, draft.peerType, t)}
                    isDisabled={isPending}
                    label={t(draft.direction === "ingress" ? "Source" : "Destination")}
                    placeholder={awsFirewallPeerPlaceholder(draft.peerType)}
                    value={draft.peer}
                    onChange={(peer) => updateDraft({ ...draft, peer })}
                  />
                  <CloudTextField
                    description={t("Optional AWS security-group rule description.")}
                    isDisabled={isPending}
                    label={t("Description")}
                    placeholder={t("Why this access is needed")}
                    value={draft.description}
                    onChange={(description) => updateDraft({ ...draft, description })}
                  />
                </>
              ) : null}
            </Sheet.Body>
            <Sheet.Footer>
              <Button isDisabled={isPending} variant="tertiary" onPress={onClose}>{t("Cancel")}</Button>
              <Button isPending={isPending} variant="primary" onPress={onSave}>{t(isEdit ? "Save changes" : "Add rule")}</Button>
            </Sheet.Footer>
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Sheet>
  );
}

function awsFirewallColumns({
  language,
  currentEgressAddress,
  direction,
  isPending,
  onDelete,
  onEdit,
}: {
  readonly language: ReturnType<typeof useApplicationLanguage>;
  readonly currentEgressAddress: string | null;
  readonly direction: AwsFirewallDirection;
  readonly isPending: boolean;
  readonly onDelete: (rule: AwsFirewallRule) => void;
  readonly onEdit: (rule: AwsFirewallRule) => void;
}): DataGridColumn<AwsFirewallRule>[] {
  const t = (phrase: Parameters<typeof cloudDeploymentTailText>[1], values?: Readonly<Record<string, string>>) => cloudDeploymentTailText(language, phrase, values);
  return [
    {
      id: "id",
      header: t("Rule ID"),
      isRowHeader: true,
      minWidth: 180,
      cell: (rule) => (
        <div
          className="flex min-w-0 flex-col items-start gap-1"
          data-firewall-rule-accent={awsFirewallRuleAccent(rule, currentEgressAddress) ?? undefined}
        >
          <span className="max-w-44 truncate font-mono text-xs" title={rule.id}>{rule.id}</span>
          <Chip size="sm" variant="soft">{rule.managed ? "Sliver GUI" : "AWS"}</Chip>
        </div>
      ),
    },
    {
      id: "peerType",
      header: t(direction === "ingress" ? "IP version / source type" : "IP version / destination type"),
      minWidth: 155,
      cell: (rule) => awsFirewallPeerTypeLabel(rule.peerType, t),
    },
    {
      id: "type",
      header: t("Type"),
      minWidth: 130,
      cell: (rule) => ruleTypeLabel(rule, t),
    },
    {
      id: "protocol",
      header: t("Protocol"),
      minWidth: 100,
      cell: (rule) => awsFirewallProtocolLabel(rule.protocol, t),
    },
    {
      id: "ports",
      header: t("Port range"),
      minWidth: 120,
      cell: (rule) => awsFirewallPortRange(rule, t),
    },
    {
      id: "peer",
      header: t(direction === "ingress" ? "Source" : "Destination"),
      minWidth: 180,
      cellClassName: "font-mono text-xs",
      cell: (rule) => (
        <FirewallIpv4Cidr
          accent={firewallIpv4ValueAccent(
            rule.peer,
            awsFirewallRuleAccent(rule, currentEgressAddress),
            currentEgressAddress,
          )}
          value={rule.peer}
        />
      ),
    },
    {
      id: "actions",
      header: t("Actions"),
      align: "end",
      minWidth: 104,
      cell: (rule) => (
        <div
          className="flex justify-end gap-1"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Tooltip delay={0}>
            <Button
              aria-label={t("Edit firewall rule {name}", { name: rule.id })}
              isDisabled={isPending}
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={() => onEdit(rule)}
            >
              <FontAwesomeIcon aria-hidden icon={faPen} />
            </Button>
            <Tooltip.Content>{t("Edit rule")}</Tooltip.Content>
          </Tooltip>
          <Tooltip delay={0}>
            <Button
              aria-label={t("Delete firewall rule {name}", { name: rule.id })}
              isDisabled={isPending}
              isIconOnly
              size="sm"
              variant="danger-soft"
              onPress={() => onDelete(rule)}
            >
              <FontAwesomeIcon aria-hidden icon={faTrash} />
            </Button>
            <Tooltip.Content>{t("Delete rule")}</Tooltip.Content>
          </Tooltip>
        </div>
      ),
    },
  ];
}

function initialAwsFirewallRuleDraft(direction: AwsFirewallDirection): AwsFirewallRuleDraft {
  return applyAwsFirewallPreset({
    direction,
    preset: "custom-tcp",
    protocol: "tcp",
    fromPort: "",
    toPort: "",
    peerType: "ipv4",
    peer: "",
    description: "",
  }, "custom-tcp");
}

function awsFirewallRuleDraft(rule: AwsFirewallRule): AwsFirewallRuleDraft {
  return {
    direction: rule.direction,
    preset: awsFirewallPresetForRule(rule),
    protocol: rule.protocol,
    fromPort: rule.fromPort === null ? "" : String(rule.fromPort),
    toPort: rule.toPort === null ? "" : String(rule.toPort),
    peerType: rule.peerType,
    peer: rule.peer,
    description: rule.description ?? "",
  };
}

function applyAwsFirewallPreset(
  draft: AwsFirewallRuleDraft,
  presetId: AwsFirewallPresetId,
): AwsFirewallRuleDraft {
  const preset = AWS_FIREWALL_PRESETS.find(({ id }) => id === presetId)!;
  return {
    ...draft,
    preset: preset.id,
    protocol: preset.protocol,
    fromPort: preset.fromPort === null ? "" : String(preset.fromPort),
    toPort: preset.toPort === null ? "" : String(preset.toPort),
  };
}

function awsFirewallPresetForRule(rule: AwsFirewallRuleSpec): AwsFirewallPresetId {
  if (rule.protocol === "-1") return "all-traffic";
  if (rule.protocol === "icmp") {
    return rule.fromPort === -1 && rule.toPort === -1 ? "all-icmp-ipv4" : "custom-icmp-ipv4";
  }
  if (rule.protocol === "icmpv6") {
    return rule.fromPort === -1 && rule.toPort === -1 ? "all-icmp-ipv6" : "custom-icmp-ipv6";
  }
  if (rule.protocol === "tcp" && rule.fromPort === rule.toPort) {
    if (rule.fromPort === 22) return "ssh";
    if (rule.fromPort === 80) return "http";
    if (rule.fromPort === 443) return "https";
    if (rule.fromPort === 3_389) return "rdp";
  }
  if (rule.protocol === "tcp") return "custom-tcp";
  if (rule.protocol === "udp") return "custom-udp";
  return "custom-protocol";
}

function parseAwsFirewallRuleDraft(
  draft: AwsFirewallRuleDraft,
): { readonly ok: true; readonly value: AwsFirewallRuleSpec } | { readonly ok: false; readonly error: string } {
  const protocol = draft.protocol.trim();
  if (!validAwsFirewallProtocol(protocol)) {
    return { ok: false, error: "Enter a protocol number from 0 to 255." };
  }
  let fromPort: number | null = null;
  let toPort: number | null = null;
  if (protocol === "tcp" || protocol === "udp") {
    fromPort = strictInteger(draft.fromPort);
    toPort = strictInteger(draft.toPort);
    if (fromPort === null || toPort === null || fromPort < 0 || toPort > 65_535 || fromPort > toPort) {
      return { ok: false, error: "Enter an ordered port range between 0 and 65535." };
    }
  } else if (protocol === "icmp" || protocol === "icmpv6") {
    fromPort = strictInteger(draft.fromPort);
    toPort = strictInteger(draft.toPort);
    if (
      fromPort === null || toPort === null ||
      fromPort < -1 || fromPort > 255 || toPort < -1 || toPort > 255 ||
      (fromPort === -1 && toPort !== -1)
    ) {
      return { ok: false, error: "Enter an ICMP type and code from -1 to 255; type -1 requires code -1." };
    }
  }
  const peer = draft.peer.trim();
  if (!validAwsFirewallPeer(draft.peerType, peer)) {
    return { ok: false, error: `Enter a valid ${awsFirewallPeerTypeLabel(draft.peerType)} value.` };
  }
  const description = draft.description.trim();
  if (description.length > 255 || !/^[A-Za-z0-9 ._:/()#,@\[\]+=&;{}!$*-]*$/u.test(description)) {
    return { ok: false, error: "Description must be 255 characters or fewer and use AWS-supported characters." };
  }
  return {
    ok: true,
    value: {
      direction: draft.direction,
      protocol,
      fromPort,
      toPort,
      peerType: draft.peerType,
      peer,
      description: description || null,
    },
  };
}

function validAwsFirewallProtocol(value: string): boolean {
  if (["-1", "tcp", "udp", "icmp", "icmpv6"].includes(value)) return true;
  return /^(?:0|[1-9]\d{0,2})$/u.test(value) && Number(value) <= 255;
}

function validAwsFirewallPeer(peerType: AwsFirewallPeerType, value: string): boolean {
  if (peerType === "prefix-list") return /^pl-[0-9a-f]+$/u.test(value) && value.length <= 128;
  if (peerType === "security-group") return /^sg-[0-9a-f]+$/u.test(value) && value.length <= 128;
  const match = /^(.+)\/(\d{1,3})$/u.exec(value);
  if (!match) return false;
  const address = match[1] ?? "";
  const prefix = Number(match[2]);
  return peerType === "ipv6"
    ? prefix >= 0 && prefix <= 128 && validIpv6Address(address)
    : prefix >= 0 && prefix <= 32 && validIpv4Address(address);
}

function strictInteger(value: string): number | null {
  const trimmed = value.trim();
  if (!/^-?(?:0|[1-9]\d*)$/u.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function awsFirewallPresetNeedsPorts(preset: AwsFirewallPresetId): boolean {
  return preset === "custom-tcp" || preset === "custom-udp" ||
    preset === "custom-icmp-ipv4" || preset === "custom-icmp-ipv6";
}

function awsFirewallPresetUsesIcmp(preset: AwsFirewallPresetId): boolean {
  return preset === "custom-icmp-ipv4" || preset === "custom-icmp-ipv6";
}

function isAwsFirewallPeerType(value: string): value is AwsFirewallPeerType {
  return value === "ipv4" || value === "ipv6" || value === "prefix-list" || value === "security-group";
}

type CloudTailText = ReturnType<typeof useCloudDeploymentTailText>;
const englishCloudTailText: CloudTailText = (phrase, values) => cloudDeploymentTailText("en", phrase, values);

function localizedTailReason(reason: string | null | undefined, t: CloudTailText): string | null {
  if (!reason) return null;
  if (isCloudDeploymentTailPhrase(reason)) return t(reason);
  const peer = /^Enter a valid (IPv4|IPv6|Prefix list|Security group) value\.$/u.exec(reason);
  if (peer) return t("Enter a valid {type} value.", { type: t(peer[1] as CloudDeploymentTailPhrase) });
  return reason;
}

function awsFirewallPeerTypeLabel(peerType: AwsFirewallPeerType, t: CloudTailText = englishCloudTailText): string {
  const labels: Record<AwsFirewallPeerType, string> = {
    ipv4: "IPv4",
    ipv6: "IPv6",
    "prefix-list": "Prefix list",
    "security-group": "Security group",
  };
  const label = labels[peerType];
  return isCloudDeploymentTailPhrase(label) ? t(label) : label;
}

function awsFirewallProtocolLabel(protocol: string, t: CloudTailText = englishCloudTailText): string {
  if (protocol === "-1") return t("All");
  if (protocol === "icmpv6") return "ICMPv6";
  return protocol.toUpperCase();
}

function awsFirewallPortRange(rule: AwsFirewallRuleSpec, t: CloudTailText = englishCloudTailText): string {
  if (rule.fromPort === null || rule.toPort === null) return t("All");
  if (rule.protocol === "icmp" || rule.protocol === "icmpv6") {
    return rule.fromPort === -1 ? t("All types / codes") : t("Type {type} / code {code}", { type: String(rule.fromPort), code: String(rule.toPort) });
  }
  return rule.fromPort === rule.toPort ? String(rule.fromPort) : `${rule.fromPort}–${rule.toPort}`;
}

function ruleTypeLabel(rule: AwsFirewallRuleSpec, t: CloudTailText = englishCloudTailText): string {
  const presetId = awsFirewallPresetForRule(rule);
  const label = AWS_FIREWALL_PRESETS.find(({ id }) => id === presetId)?.label ?? "Custom";
  return isCloudDeploymentTailPhrase(label) ? t(label) : label;
}

function awsFirewallPeerDescription(
  direction: AwsFirewallDirection,
  peerType: AwsFirewallPeerType,
  t: CloudTailText = englishCloudTailText,
): string {
  return t(direction === "ingress"
    ? "{type} traffic may come from. Public /0 CIDRs are allowed but highlighted before saving."
    : "{type} traffic may go to. Public /0 CIDRs are allowed but highlighted before saving.", { type: awsFirewallPeerTypeLabel(peerType, t) });
}

function awsFirewallPeerPlaceholder(peerType: AwsFirewallPeerType): string {
  const placeholders: Record<AwsFirewallPeerType, string> = {
    ipv4: "203.0.113.10/32",
    ipv6: "2001:db8::/64",
    "prefix-list": "pl-0123456789abcdef0",
    "security-group": "sg-0123456789abcdef0",
  };
  return placeholders[peerType];
}

function CredentialsPanel({
  api,
  snapshot,
  onFeedback,
  onRefresh,
}: {
  readonly api: CloudDeploymentAPI;
  readonly snapshot: CloudDeploymentSnapshot;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onRefresh: () => Promise<void>;
}): React.JSX.Element {
  const t = useCloudCredentialText();
  const [showForm, setShowForm] = useState(snapshot.credentials.length === 0);

  return (
    <div className="space-y-6">
      <section className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold">{t("Provider Credentials")}</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            {t("Secrets never return to this window after saving. Existing SSH keys use a native picker and short-lived token; generated keys stay in the main process.")}
          </p>
        </div>
        <Button variant={showForm ? "tertiary" : "primary"} onPress={() => setShowForm((value) => !value)}>
          {t(showForm ? "Close Form" : "Add Credential")}
        </Button>
      </section>

      {!snapshot.secureCredentialStorage ? (
        <InlineMessage tone="warning" title={t("Session-only storage")} detail={t("OS-backed encryption is unavailable, so newly added secrets remain in memory and must be added again after restart.")} />
      ) : null}

      {showForm ? (
        <CredentialForm
          api={api}
          awsProfiles={snapshot.awsProfiles}
          awsProfileDiscoveryError={snapshot.awsProfileDiscoveryError}
          onCancel={() => setShowForm(false)}
          onCreated={async (label) => {
            setShowForm(false);
            onFeedback({ tone: "success", title: t("Credential saved"), detail: t("{label} is ready for connection testing and deployments.", { label }) });
            await onRefresh();
          }}
        />
      ) : null}

      {snapshot.credentials.length === 0 && !showForm ? (
        <EmptyState className="min-h-72 rounded-2xl bg-surface-secondary">
          <EmptyState.Header>
            <EmptyState.Media variant="icon"><FontAwesomeIcon aria-hidden icon={faKey} className="size-5 text-accent" /></EmptyState.Media>
            <EmptyState.Title>{t("No Provider Credentials")}</EmptyState.Title>
            <EmptyState.Description>{t("Add an AWS or Azure credential to start deploying.")}</EmptyState.Description>
          </EmptyState.Header>
          <EmptyState.Content><Button onPress={() => setShowForm(true)}>{t("Add Credential")}</Button></EmptyState.Content>
        </EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {snapshot.credentials.map((credential) => (
            <CredentialCard api={api} credential={credential} key={credential.id} onFeedback={onFeedback} onRefresh={onRefresh} />
          ))}
        </div>
      )}
    </div>
  );
}

function CredentialForm({
  api,
  awsProfiles,
  awsProfileDiscoveryError,
  onCancel,
  onCreated,
}: {
  readonly api: CloudDeploymentAPI;
  readonly awsProfiles: readonly AwsCliProfileSummary[];
  readonly awsProfileDiscoveryError: string | null;
  readonly onCancel: () => void;
  readonly onCreated: (label: string) => Promise<void>;
}): React.JSX.Element {
  const t = useCloudCredentialText();
  const language = useApplicationLanguage();
  const initialAwsProfile = preferredAwsProfile(awsProfiles);
  const [provider, setProvider] = useState<CloudProvider>("aws");
  const [awsAuthentication, setAwsAuthentication] = useState<"" | "login" | "profile" | "access-keys">(
    initialAwsProfile ? "profile" : "",
  );
  const [awsProfileName, setAwsProfileName] = useState(initialAwsProfile?.name ?? "");
  const [label, setLabel] = useState("");
  const [sshUsername, setSshUsername] = useState("ubuntu");
  const [defaultRegion, setDefaultRegion] = useState(initialAwsProfile?.region ?? "us-east-1");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [azureAccounts, setAzureAccounts] = useState<readonly AzureCliAccountSummary[]>([]);
  const [azureAuthentication, setAzureAuthentication] = useState<"login" | "cli">("login");
  const [azureLoginSession, setAzureLoginSession] = useState<{
    readonly token: string;
    readonly expiresAt: string;
    readonly subscriptions: readonly AzureCliAccountSummary[];
  } | null>(null);
  const [azureLoginTenantId, setAzureLoginTenantId] = useState("");
  const [azureLoginClientId, setAzureLoginClientId] = useState("");
  const [isAzureLoginPending, setIsAzureLoginPending] = useState(false);
  const [isCancellingAzureLogin, setIsCancellingAzureLogin] = useState(false);
  const [azureSubscriptionId, setAzureSubscriptionId] = useState("");
  const [azureTenantId, setAzureTenantId] = useState("");
  const [defaultLocation, setDefaultLocation] = useState("eastus");
  const [azureDiscoveryError, setAzureDiscoveryError] = useState<string | null>(null);
  const [isDiscoveringAzure, setIsDiscoveringAzure] = useState(false);
  const [sshPassphrase, setSshPassphrase] = useState("");
  const [keySelection, setKeySelection] = useState<SshPrivateKeySelection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCancellingLogin, setIsCancellingLogin] = useState(false);
  const awsLoginLink = useAwsLoginLinkCopy(api);
  const awsLoginProgress = useAwsLoginProgress(api);
  const awsConsoleSession = useAwsConsoleSessionPreparation(api);
  const saveInFlight = useRef(false);
  const loginPending = useRef(false);
  const loginCancelled = useRef(false);
  const [awsRecoveryAction, setAwsRecoveryAction] = useState<"restart" | "choose" | null>(null);
  const azureDiscoverySequence = useRef(0);
  const azureLoginSequence = useRef(0);
  const azureFlowActive = useRef(false);
  const azureModeChosen = useRef(false);
  const selectedAzureAccounts = azureAuthentication === "login" ? azureLoginSession?.subscriptions ?? [] : azureAccounts;

  useEffect(() => {
    awsConsoleSession.reset();
  }, [provider, awsAuthentication, defaultRegion, awsConsoleSession.reset]);

  useEffect(() => () => {
    if (loginPending.current) void api.cancelAwsLogin().catch(() => undefined);
    azureLoginSequence.current += 1;
    if (azureFlowActive.current) void api.cancelAzureLogin().catch(() => undefined);
  }, [api]);

  useEffect(() => {
    if (awsAuthentication !== "profile") return;
    if (awsProfiles.some(({ name }) => name === awsProfileName)) return;

    const profile = preferredAwsProfile(awsProfiles);
    if (!profile) {
      setAwsAuthentication("");
      setAwsProfileName("");
      return;
    }

    setAwsProfileName(profile.name);
    if (profile.region) setDefaultRegion(profile.region);
  }, [awsAuthentication, awsProfileName, awsProfiles]);

  useEffect(() => {
    if (provider !== "azure") return;
    const sequence = azureDiscoverySequence.current + 1;
    azureDiscoverySequence.current = sequence;
    setIsDiscoveringAzure(true);
    setAzureDiscoveryError(null);
    void api.discoverAzureAccounts().then((result) => {
      if (azureDiscoverySequence.current !== sequence) return;
      if (!result.ok || !result.value) {
        setAzureAccounts([]);
        if (!azureModeChosen.current) setAzureAuthentication("login");
        setAzureDiscoveryError(result.error ?? "Azure CLI accounts could not be discovered.");
        return;
      }
      setAzureAccounts(result.value);
      if (!azureModeChosen.current) setAzureAuthentication(result.value.length > 0 ? "cli" : "login");
    }).catch((caught: unknown) => {
      if (azureDiscoverySequence.current !== sequence) return;
      setAzureAccounts([]);
      if (!azureModeChosen.current) setAzureAuthentication("login");
      setAzureDiscoveryError(errorMessage(caught));
    }).finally(() => {
      if (azureDiscoverySequence.current === sequence) setIsDiscoveringAzure(false);
    });
    return () => {
      if (azureDiscoverySequence.current === sequence) azureDiscoverySequence.current += 1;
    };
  }, [api, provider]);

  useEffect(() => {
    const accounts = azureAuthentication === "login" ? azureLoginSession?.subscriptions ?? [] : azureAccounts;
    const account = accounts.find(({ subscriptionId }) => subscriptionId === azureSubscriptionId) ?? preferredAzureAccount(accounts);
    setAzureSubscriptionId(account?.subscriptionId ?? "");
    setAzureTenantId(account?.tenantId ?? "");
  }, [azureAccounts, azureAuthentication, azureLoginSession, azureSubscriptionId]);

  const discardAzureLogin = async (): Promise<void> => {
    const sequence = ++azureLoginSequence.current;
    setAzureLoginSession(null);
    if (!azureFlowActive.current) return;
    setIsCancellingAzureLogin(true);
    try {
      const result = await api.cancelAzureLogin();
      if (sequence !== azureLoginSequence.current) return;
      if (!result.ok) {
        setError(result.error ?? "Azure Login could not be cancelled.");
        return;
      }
      azureFlowActive.current = false;
    } catch (caught) {
      if (sequence === azureLoginSequence.current) setError(errorMessage(caught));
    } finally {
      if (sequence === azureLoginSequence.current) {
        setIsAzureLoginPending(false);
        setIsCancellingAzureLogin(false);
      }
    }
  };

  const beginAzureLogin = async (): Promise<void> => {
    if (isAzureLoginPending || isCancellingAzureLogin || isSaving) return;
    if (azureFlowActive.current) {
      await discardAzureLogin();
      if (azureFlowActive.current) return;
    }
    const sequence = ++azureLoginSequence.current;
    azureModeChosen.current = true;
    azureFlowActive.current = true;
    setAzureLoginSession(null);
    setIsAzureLoginPending(true);
    setError(null);
    try {
      const result = await api.beginAzureLogin({ tenantId: nullable(azureLoginTenantId), clientId: nullable(azureLoginClientId) });
      if (sequence !== azureLoginSequence.current) return;
      if (!result.ok || !result.value) {
        azureFlowActive.current = false;
        setError(result.error ?? "Azure Login could not be completed.");
        return;
      }
      setAzureLoginSession(result.value);
    } catch (caught) {
      if (sequence === azureLoginSequence.current) {
        azureFlowActive.current = false;
        setError(errorMessage(caught));
      }
    } finally {
      if (sequence === azureLoginSequence.current) setIsAzureLoginPending(false);
    }
  };

  const pickKey = async (): Promise<void> => {
    setIsPicking(true);
    setError(null);
    try {
      const result = await api.chooseSshPrivateKey();
      if (!result.ok || !result.value) {
        if (result.error) setError(result.error);
        return;
      }
      setKeySelection(result.value);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setIsPicking(false);
    }
  };

  const currentValidation = (): string | null => validateCredential({
      provider,
      label,
      sshUsername,
      defaultRegion,
      awsAuthentication,
      awsProfileName,
      awsProfiles,
      accessKeyId,
      secretAccessKey,
      azureAccounts: selectedAzureAccounts,
      azureSubscriptionId,
      azureTenantId,
      defaultLocation,
    });

  const beginConsoleSignIn = async (): Promise<void> => {
    if (saveInFlight.current || isSaving || isCancellingLogin || provider !== "aws" || awsAuthentication !== "login") return;
    const validation = currentValidation();
    if (validation) {
      setError(validation);
      return;
    }
    setError(null);
    await awsConsoleSession.open(defaultRegion.trim());
  };

  const save = async (): Promise<void> => {
    if (saveInFlight.current || isSaving || isCancellingLogin || isAzureLoginPending || isCancellingAzureLogin) return;
    if (provider === "azure" && azureAuthentication === "login" && !azureLoginSession) {
      setError("Complete Azure Login before saving the credential.");
      return;
    }
    const validation = currentValidation();
    if (validation) {
      setError(validation);
      return;
    }
    if (provider === "aws" && awsAuthentication === "login" && !awsConsoleSession.consume(defaultRegion.trim())) return;
    saveInFlight.current = true;
    const sshPrivateKeyToken = keySelection?.token ?? null;

    const input: CreateCloudCredentialInput = provider === "aws"
      ? awsAuthentication === "login"
        ? {
          provider: "aws",
          authentication: "login",
          label: label.trim(),
          defaultRegion: defaultRegion.trim(),
          sshUsername: sshUsername.trim(),
          sshPrivateKeyToken,
          sshPassphrase: nullable(sshPassphrase),
        }
        : awsAuthentication === "profile"
        ? {
          provider: "aws",
          label: label.trim(),
          defaultRegion: defaultRegion.trim(),
          sshUsername: sshUsername.trim(),
          sshPrivateKeyToken,
          profileName: awsProfileName,
          sshPassphrase: nullable(sshPassphrase),
        }
        : {
          provider: "aws",
          label: label.trim(),
          defaultRegion: defaultRegion.trim(),
          sshUsername: sshUsername.trim(),
          sshPrivateKeyToken,
          accessKeyId: accessKeyId.trim(),
          secretAccessKey,
          sessionToken: nullable(sessionToken),
          sshPassphrase: nullable(sshPassphrase),
        }
      : {
          provider: "azure",
          label: label.trim(),
          defaultLocation: defaultLocation.trim(),
          sshUsername: sshUsername.trim(),
          sshPrivateKeyToken,
          subscriptionId: azureSubscriptionId,
          tenantId: azureTenantId,
          sshPassphrase: nullable(sshPassphrase),
          ...(azureAuthentication === "login" && azureLoginSession
            ? { authentication: "login" as const, loginToken: azureLoginSession.token }
            : {}),
        };

    setIsSaving(true);
    awsLoginLink.reset();
    loginPending.current = provider === "aws" && awsAuthentication === "login";
    if (loginPending.current) awsLoginProgress.begin();
    loginCancelled.current = false;
    setError(null);
    try {
      const result = await api.createCredential(input);
      loginPending.current = false;
      awsLoginProgress.reset();
      awsLoginLink.reset();
      if (input.provider === "azure" && "authentication" in input) {
        azureFlowActive.current = false;
        setAzureLoginSession(null);
      }
      if (loginCancelled.current && !result.ok) return;
      if (!result.ok || !result.value) {
        setError(result.error ?? "The credential was rejected.");
        return;
      }
      setSecretAccessKey("");
      setSessionToken("");
      setSshPassphrase("");
      setKeySelection(null);
      await onCreated(result.value.label);
    } catch (caught) {
      if (!loginCancelled.current) setError(errorMessage(caught));
    } finally {
      if (input.provider === "azure" && "authentication" in input) {
        setAzureLoginSession(null);
        if (azureFlowActive.current) void discardAzureLogin();
      }
      loginPending.current = false;
      awsLoginProgress.reset();
      awsLoginLink.reset();
      scrubCredentialInput(input);
      setAccessKeyId("");
      setSecretAccessKey("");
      setSessionToken("");
      setSshPassphrase("");
      setKeySelection(null);
      setIsSaving(false);
      saveInFlight.current = false;
    }
  };

  const cancelLogin = async (recoveryAction?: "restart" | "choose"): Promise<void> => {
    if (!loginPending.current || isCancellingLogin) return;
    setIsCancellingLogin(true);
    loginCancelled.current = true;
    try {
      const result = await api.cancelAwsLogin();
      if (!result.ok) {
        loginCancelled.current = false;
        setError(result.error ?? "AWS Login could not be cancelled.");
      } else {
        setAwsRecoveryAction(recoveryAction ?? null);
      }
    } catch (caught) {
      loginCancelled.current = false;
      setError(errorMessage(caught));
    } finally {
      setIsCancellingLogin(false);
    }
  };

  useEffect(() => {
    if (isSaving || isCancellingLogin || !awsRecoveryAction) return;
    const action = awsRecoveryAction;
    setAwsRecoveryAction(null);
    setError(null);
    if (action === "choose") setAwsAuthentication("");
    else void beginConsoleSignIn();
  }, [isSaving, isCancellingLogin, awsRecoveryAction]);

  return (
    <Card>
      <Card.Header>
        <Card.Title>{t("Add Provider Credential")}</Card.Title>
        <Card.Description>{t("Connect a cloud account and choose how to authenticate.")}</Card.Description>
      </Card.Header>
      <Card.Content className="space-y-5">
        {error ? <InlineMessage tone="danger" title={t("Credential not saved")} detail={localizedCredentialReason(error, t)} /> : null}
        {provider === "aws" && awsAuthentication === "login" && (awsConsoleSession.isOpening || awsConsoleSession.isReady || awsConsoleSession.error) ? (
          <div className="space-y-3">
            <AwsConsoleSessionInstructions controller={awsConsoleSession} />
            <div className="flex flex-wrap gap-2">
              {awsConsoleSession.isReady ? <Button variant="primary" onPress={() => void save()}>{t("Continue to Authorization")}</Button> : null}
              {awsConsoleSession.isOpening || awsConsoleSession.isReady ? (
                <Button variant="tertiary" onPress={awsConsoleSession.reset}>{t("Cancel AWS Login")}</Button>
              ) : null}
            </div>
          </div>
        ) : null}
        {isSaving && loginPending.current ? (
          <div role="status" className="space-y-2 text-sm text-muted">
            <AwsLoginStatus phase={awsLoginProgress.phase} />
            <p>{t("This window will save the credential when sign-in finishes.")}</p>
            {awsLoginProgress.phase === "waiting-for-authorization" ? <AwsLoginRecoveryDetails controller={awsLoginLink} /> : null}
            <div className="flex flex-wrap gap-2 pt-2 text-foreground">
              <Button isPending={isCancellingLogin} variant="tertiary" onPress={() => void cancelLogin()}>{t("Cancel AWS Login")}</Button>
              <Button
                isDisabled={isCancellingLogin || awsLoginProgress.phase !== "waiting-for-authorization"}
                isPending={awsLoginLink.isCopying}
                variant="outline"
                onPress={() => {
                  if (loginPending.current && !isCancellingLogin && awsLoginProgress.phase === "waiting-for-authorization") void awsLoginLink.copy();
                }}
              >
                {t("Copy Sign-in Link")}
              </Button>
              <Button isDisabled={isCancellingLogin} variant="outline" onPress={() => void cancelLogin("restart")}>{t("Start Over")}</Button>
              <Button isDisabled={isCancellingLogin} variant="tertiary" onPress={() => void cancelLogin("choose")}>{t("Choose Another Method")}</Button>
            </div>
          </div>
        ) : null}
        {isAzureLoginPending ? (
          <p role="status" className="text-sm text-muted">{t("Complete Azure Login in your browser, then return here to choose a subscription.")}</p>
        ) : null}
        <fieldset className="space-y-5" disabled={isSaving || isCancellingLogin || isAzureLoginPending || isCancellingAzureLogin}>
        <div className="grid gap-4 md:grid-cols-2">
          <CloudNativeSelect
            label={t("Provider")}
            value={provider}
            options={[{ value: "aws", label: "AWS" }, { value: "azure", label: "Microsoft Azure" }]}
            onChange={(value) => {
              if (value === "aws" || value === "azure") {
                void discardAzureLogin();
                setProvider(value);
                setSshUsername(value === "aws" ? "ubuntu" : "azureuser");
                if (value === "aws") {
                  const profile = preferredAwsProfile(awsProfiles);
                  setAwsAuthentication(profile ? "profile" : "");
                  setAwsProfileName(profile?.name ?? "");
                  setDefaultRegion(profile?.region ?? "us-east-1");
                } else {
                  azureModeChosen.current = false;
                  setAzureAuthentication(azureAccounts.length > 0 ? "cli" : "login");
                }
                setAccessKeyId("");
                setSecretAccessKey("");
                setSessionToken("");
                setError(null);
              }
            }}
          />
          <CloudTextField label={t("Label")} placeholder={t(provider === "aws" ? "Production AWS" : "Production Azure")} value={label} onChange={setLabel} />
          <CloudTextField label={t("SSH Username")} placeholder={provider === "aws" ? "ubuntu" : "azureuser"} value={sshUsername} onChange={setSshUsername} />
          <div className="flex min-h-16 items-end gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t("SSH Private Key")} <span className="font-normal text-muted">{t("(optional)")}</span></p>
              <p aria-live="polite" className="mt-1 text-xs leading-5 text-muted">
                {keySelection?.fileName ?? t("No key selected — a new Ed25519 key will be generated automatically.")}
              </p>
            </div>
            {keySelection ? (
              <Button
                aria-label={t("Use an automatically generated SSH key")}
                size="sm"
                variant="tertiary"
                onPress={() => {
                  setKeySelection(null);
                  setSshPassphrase("");
                  setError(null);
                }}
              >
                {t("Use Generated Key")}
              </Button>
            ) : null}
            <Button isPending={isPicking} size="sm" variant="outline" onPress={() => void pickKey()}>{t(keySelection ? "Choose Again" : "Choose Key")}</Button>
          </div>
        </div>

        {provider === "aws" ? (
          <div className="grid gap-4 md:grid-cols-2">
            <CloudNativeSelect
              description={awsAuthentication === "profile"
                ? t("Resolve credentials from the selected local AWS CLI profile at use time.")
                : awsAuthentication === "login"
                  ? t("Sign in with your AWS console account in your browser. No AWS CLI required.")
                  : awsAuthentication === "access-keys"
                    ? t("Store access keys in Cloud Deployment's encrypted credential vault.")
                    : t("Choose the sign-in method your AWS identity uses.")}
              label={t("AWS Authentication")}
              value={awsAuthentication}
              placeholder={t("Choose an authentication method")}
              options={[
                { value: "login", label: t("AWS Login") },
                ...(awsProfiles.length > 0 ? [{ value: "profile", label: t("AWS CLI Profile") }] : []),
                { value: "access-keys", label: t("Access Keys") },
              ]}
              onChange={(value) => {
                if (value !== "" && value !== "login" && value !== "profile" && value !== "access-keys") return;
                setAwsAuthentication(value);
                if (value !== "access-keys") {
                  setAccessKeyId("");
                  setSecretAccessKey("");
                  setSessionToken("");
                }
                if (value === "profile") {
                  const profile = awsProfiles.find(({ name }) => name === awsProfileName) ?? preferredAwsProfile(awsProfiles);
                  setAwsProfileName(profile?.name ?? "");
                  if (profile?.region) setDefaultRegion(profile.region);
                }
                setError(null);
              }}
            />
            {awsAuthentication === "profile" ? (
              <CloudNativeSelect
                description={t("Only the profile name is stored; AWS credential values remain in the shared AWS files.")}
                label={t("AWS CLI Profile")}
                value={awsProfileName}
                options={awsProfiles.map((profile) => ({
                  value: profile.name,
                  label: profile.region ? `${profile.name} · ${profile.region}` : profile.name,
                }))}
                placeholder={t("Choose a local profile")}
                onChange={(value) => {
                  setAwsProfileName(value);
                  const profile = awsProfiles.find(({ name }) => name === value);
                  if (profile?.region) setDefaultRegion(profile.region);
                  setError(null);
                }}
              />
            ) : null}
            <CloudTextField label={t("Default Region")} placeholder="us-east-1" value={defaultRegion} onChange={setDefaultRegion} />
            {awsAuthentication === "access-keys" ? (
              <>
                <CloudTextField autoComplete="off" label={t("Access Key ID")} placeholder="AKIA…" type="password" value={accessKeyId} onChange={setAccessKeyId} />
                <CloudTextField autoComplete="new-password" label={t("Secret Access Key")} type="password" value={secretAccessKey} onChange={setSecretAccessKey} />
                <CloudTextField autoComplete="new-password" description={t("Optional for temporary STS credentials.")} label={t("Session Token")} type="password" value={sessionToken} onChange={setSessionToken} />
              </>
            ) : awsAuthentication === "profile" ? (
              <p className="text-sm leading-6 text-muted md:col-span-2">
                {awsProfileRenewalGuidance(awsProfiles.find(({ name }) => name === awsProfileName)?.authentication, language)}
              </p>
            ) : awsAuthentication === "login" ? (
              <div className="space-y-2 text-sm leading-6 text-muted md:col-span-2">
                <p>{t("For IAM users and supported federated console identities. IAM users and roles need SignInLocalDevelopmentAccess permission. Your AWS password stays with AWS.")}</p>
                <p>{t("Sign in to the intended AWS account in your browser first, then return here and continue to app authorization. IAM Identity Center (SSO) uses an AWS CLI profile.")}</p>
              </div>
            ) : null}
            {awsProfileDiscoveryError ? (
              <div className="md:col-span-2">
                <InlineMessage tone="warning" title={t("AWS profiles unavailable")} detail={awsProfileDiscoveryError} />
              </div>
            ) : awsProfiles.length === 0 ? (
              <div className="md:col-span-2">
                <InlineMessage tone="info" title={t("No local AWS profiles found")} detail={t("For IAM Identity Center (SSO), configure and sign in to an AWS CLI profile, then reopen this form. For a console identity, choose AWS Login; otherwise use access keys.")} />
              </div>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <CloudNativeSelect
              description={azureAuthentication === "login"
                ? t("Sign in with Microsoft in your browser. No Azure CLI required.")
                : t("Use the selected account from your local Azure CLI.")}
              label={t("Azure Authentication")}
              value={azureAuthentication}
              options={[{ value: "login", label: t("Azure Login") }, { value: "cli", label: t("Azure CLI") }]}
              onChange={(value) => {
                if (value !== "login" && value !== "cli") return;
                azureModeChosen.current = true;
                void discardAzureLogin();
                setAzureAuthentication(value);
                setError(null);
              }}
            />
            {azureAuthentication === "login" ? (
              <>
                <CloudTextField
                  description={t("Optional. Leave blank to use your current directory.")}
                  label={t("Directory (Tenant) ID")}
                  value={azureLoginTenantId}
                  onChange={(value) => {
                    void discardAzureLogin();
                    setAzureLoginTenantId(value);
                  }}
                />
                <CloudTextField
                  description={t("Optional. Use your organization's application ID if required.")}
                  label={t("Application (Client) ID")}
                  value={azureLoginClientId}
                  onChange={(value) => {
                    void discardAzureLogin();
                    setAzureLoginClientId(value);
                  }}
                />
                <div className="flex flex-col items-start justify-end gap-2">
                  <p className="text-sm text-muted">
                    {t(azureLoginSession ? "Signed in. Choose a subscription, then save this credential." : "Sign in to discover subscriptions in your Azure directory.")}
                  </p>
                  <Button variant="outline" onPress={() => void beginAzureLogin()}>
                    {t(azureLoginSession ? "Sign In Again" : "Sign In to Azure")}
                  </Button>
                </div>
              </>
            ) : null}
            <CloudNativeSelect
              description={azureAuthentication === "login"
                ? t("Choose a subscription from your signed-in directory.")
                : t("Only the selected subscription and tenant IDs are stored. Access tokens remain in the local Azure CLI cache.")}
              isDisabled={(azureAuthentication === "cli" && isDiscoveringAzure) || selectedAzureAccounts.length === 0}
              label={t(azureAuthentication === "login" ? "Azure Subscription" : "Azure CLI Subscription")}
              value={azureSubscriptionId}
              options={selectedAzureAccounts.map((account) => ({
                value: account.subscriptionId,
                label: `${account.name} · ${account.subscriptionId} · ${account.cloudName}`,
              }))}
              placeholder={t(azureAuthentication === "cli" && isDiscoveringAzure ? "Discovering Azure CLI accounts…" : "Choose a subscription")}
              onChange={(subscriptionId) => {
                const account = selectedAzureAccounts.find((candidate) => candidate.subscriptionId === subscriptionId);
                setAzureSubscriptionId(subscriptionId);
                setAzureTenantId(account?.tenantId ?? "");
                setError(null);
              }}
            />
            <CloudTextField
              description={t("Directory associated with the selected subscription.")}
              isReadOnly
              label={t("Tenant ID")}
              value={azureTenantId}
              onChange={() => undefined}
            />
            <CloudTextField
              description={t("Azure region used for new managed resources.")}
              label={t("Default Location")}
              placeholder="eastus"
              value={defaultLocation}
              onChange={setDefaultLocation}
            />
            {azureAuthentication === "cli" ? (
              <p className="self-end text-sm leading-6 text-muted">{t("Existing Azure CLI credentials are reused. Choose Azure Login to sign in through the app.")}</p>
            ) : null}
            {azureAuthentication === "cli" && azureDiscoveryError ? (
              <div className="md:col-span-2">
                <InlineMessage tone="warning" title={t("Azure CLI accounts unavailable")} detail={azureDiscoveryError} />
              </div>
            ) : azureAuthentication === "cli" && !isDiscoveringAzure && azureAccounts.length === 0 ? (
              <div className="md:col-span-2">
                <InlineMessage tone="info" title={t("No Azure CLI subscriptions found")} detail={t("Choose Azure Login to sign in through the app, or run az login and reopen this form.")} />
              </div>
            ) : null}
          </div>
        )}

        {keySelection ? (
          <CloudTextField autoComplete="new-password" description={t("Optional. Used once to unlock the selected key.")} label={t("SSH Key Passphrase")} type="password" value={sshPassphrase} onChange={setSshPassphrase} />
        ) : null}
        </fieldset>
      </Card.Content>
      <Card.Footer className="flex flex-wrap justify-end gap-2">
        {isAzureLoginPending || isCancellingAzureLogin ? (
          <Button isPending={isCancellingAzureLogin} variant="tertiary" onPress={() => void discardAzureLogin()}>{t("Cancel Azure Login")}</Button>
        ) : !(isSaving && loginPending.current) ? (
          <Button isDisabled={isSaving} variant="tertiary" onPress={onCancel}>{t("Cancel")}</Button>
        ) : null}
        {!(provider === "aws" && awsAuthentication === "login" && (awsConsoleSession.isOpening || awsConsoleSession.isReady || isSaving)) ? (
          <Button isDisabled={isCancellingLogin || isAzureLoginPending || isCancellingAzureLogin || (provider === "aws" && !awsAuthentication) || (provider === "azure" && azureAuthentication === "login" && !azureLoginSession)} isPending={isSaving} variant="primary" onPress={() => {
            if (provider === "aws" && awsAuthentication === "login") void beginConsoleSignIn();
            else void save();
          }}>
            {t(provider === "aws" && awsAuthentication === "login" ? "Sign In to AWS Console" : "Save Credential")}
          </Button>
        ) : null}
      </Card.Footer>
    </Card>
  );
}

function localizedCredentialReason(reason: string, t: ReturnType<typeof useCloudCredentialText>): string {
  if (isCloudCredentialPhrase(reason)) return t(reason);
  const loginAction = /^(AWS Login|Azure Login) could not be (completed|cancelled)\.$/u.exec(reason);
  if (loginAction) {
    const phrase = `${loginAction[1]} could not be ${loginAction[2]}.`;
    if (isCloudCredentialPhrase(phrase)) return t(phrase);
  }
  return reason;
}

function CredentialCard({
  api,
  credential,
  onFeedback,
  onRefresh,
}: {
  readonly api: CloudDeploymentAPI;
  readonly credential: CloudCredentialSummary;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onRefresh: () => Promise<void>;
}): React.JSX.Element {
  const t = useCloudCredentialText();
  const language = useApplicationLanguage();
  const [pending, setPending] = useState<"test" | "delete" | "login" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [testResult, setTestResult] = useState<CloudCredentialTestResult | null>(null);
  const loginCredential = canLoginCloudCredential(credential) ? credential : undefined;
  const cloudLogin = useCloudLoginActionController({
    api,
    credential: loginCredential,
    isDisabled: pending !== null,
    onFeedback,
    onPendingChange: (active) => {
      setPending(active ? "login" : null);
      if (active) setTestResult(null);
    },
    onRefresh,
  });

  const test = async (): Promise<void> => {
    setPending("test");
    try {
      const result = await api.testCredential({ credentialId: credential.id });
      if (!result.ok || !result.value) {
        setTestResult(null);
        onFeedback({ tone: "danger", title: t("Connection test failed"), detail: result.error ?? t("The provider rejected the credential.") });
        return;
      }
      setTestResult(result.value);
      onFeedback(permissionTestFeedback(result.value, language));
    } catch (error) {
      setTestResult(null);
      onFeedback({ tone: "danger", title: t("Connection test failed"), detail: errorMessage(error) });
    } finally {
      setPending(null);
    }
  };

  const remove = async (): Promise<void> => {
    setPending("delete");
    try {
      const result = await api.deleteCredential({ credentialId: credential.id });
      if (!result.ok) {
        onFeedback({ tone: "danger", title: t("Credential not deleted"), detail: result.error ?? t("The credential may still be used by a deployment.") });
        return;
      }
      setConfirmDelete(false);
      onFeedback({ tone: "success", title: t("Credential deleted"), detail: t("{label} was removed from Cloud Deployment.", { label: credential.label }) });
      await onRefresh();
    } catch (error) {
      onFeedback({ tone: "danger", title: t("Credential not deleted"), detail: errorMessage(error) });
    } finally {
      setPending(null);
    }
  };

  return (
    <Card variant="secondary">
      <Card.Header className="flex-row items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-tertiary text-muted">
          <FontAwesomeIcon aria-hidden icon={providerIcon(credential.provider)} />
        </span>
        <div className="min-w-0 flex-1">
          <Card.Title className="truncate">{credential.label}</Card.Title>
          <Card.Description>
            {credential.provider === "aws"
              ? `${awsCredentialAuthenticationLabel(credential, language)} · ${credential.defaultRegion}`
              : `${azureCredentialAuthenticationLabel(credential, language)} · ${credential.defaultLocation}`}
          </Card.Description>
        </div>
        {credential.persistence === "session" ? <Chip color="warning" size="sm" variant="soft">{t("Session")}</Chip> : null}
      </Card.Header>
      <Card.Content>
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <DeploymentDetail label={t("Provider")} value={providerLabel(credential.provider)} />
          {credential.provider === "aws" ? (
            <DeploymentDetail
              label={t("Authentication")}
              value={awsCredentialAuthenticationLabel(credential, language)}
            />
          ) : (
            <DeploymentDetail label={t("Subscription")} value={credential.subscriptionId} mono />
          )}
          <DeploymentDetail label={t("SSH User")} value={credential.sshUsername} mono />
          <DeploymentDetail label={t("Added")} value={new Date(credential.createdAt).toLocaleDateString(language)} />
          <DeploymentDetail label={t("Credential ID")} value={credential.id} mono />
        </dl>
        {credential.provider === "aws" && "profileName" in credential && !loginCredential ? (
          <p className="mt-4 text-sm leading-6 text-muted">{awsProfileRenewalGuidance(credential.authentication, language)}</p>
        ) : null}
        {testResult ? <CredentialPermissionSummary api={api} result={testResult} onHide={() => setTestResult(null)} /> : null}
        {loginCredential && (cloudLogin.isPending || cloudLogin.error) ? (
          <div className="mt-4">
            <CloudLoginAction
              controller={cloudLogin}
              credential={loginCredential}
              isDisabled={pending !== null}
              showLoginButton={false}
            />
          </div>
        ) : null}
      </Card.Content>
      <Card.Footer className="flex flex-wrap items-center gap-2">
        <ButtonGroup aria-label={t("Connection actions for {label}", { label: credential.label })} size="sm" variant="outline">
          {loginCredential ? (
            <Button
              aria-label={t("{login} for {label}", { login: t(credential.provider === "aws" ? "AWS Login" : "Azure Login"), label: credential.label })}
              isDisabled={pending !== null}
              isPending={cloudLogin.isAuthorizing || cloudLogin.awsConsoleSession.isOpening}
              onPress={() => void cloudLogin.login()}
            >
              {t(credential.provider === "aws" ? "AWS Login" : "Azure Login")}
            </Button>
          ) : null}
          <Button aria-label={t("Test connection for {label}", { label: credential.label })} isDisabled={pending !== null} isPending={pending === "test"} onPress={() => void test()}>
            {loginCredential ? <ButtonGroup.Separator /> : null}
            {t("Test Connection")}
          </Button>
        </ButtonGroup>
        <Button aria-label={t("Delete {label}", { label: credential.label })} className="ml-auto" isDisabled={pending !== null} size="sm" variant="danger-soft" onPress={() => setConfirmDelete(true)}>{t("Delete")}</Button>
      </Card.Footer>

      <AlertDialog.Backdrop isOpen={confirmDelete} variant="blur" onOpenChange={(open) => { if (!open && pending !== "delete") setConfirmDelete(false); }}>
        <AlertDialog.Container placement="center" size="sm">
          <AlertDialog.Dialog className="sm:max-w-[420px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger"><FontAwesomeIcon aria-hidden icon={faTriangleExclamation} /></AlertDialog.Icon>
              <AlertDialog.Heading>{t("Delete {label}?", { label: credential.label })}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm leading-6 text-muted">{t("The encrypted or in-memory secret is removed. Credentials referenced by managed deployments cannot be deleted.")}</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button isDisabled={pending === "delete"} variant="tertiary" onPress={() => setConfirmDelete(false)}>{t("Cancel")}</Button>
              <Button isPending={pending === "delete"} variant="danger" onPress={() => void remove()}>{t("Delete Credential")}</Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </Card>
  );
}

function canLoginCloudCredential(
  credential: CloudCredentialSummary | undefined,
): credential is CloudCredentialSummary {
  if (credential?.provider === "azure") return true;
  if (credential?.provider !== "aws") return false;
  if ("profileName" in credential) return credential.authentication?.canConsoleLogin === true;
  return "loginSessionArn" in credential;
}

function awsProfileRenewalGuidance(authentication: AwsCliProfileSummary["authentication"], language: ReturnType<typeof useApplicationLanguage> = "en"): string {
  const t = (phrase: Parameters<typeof cloudDeploymentTailText>[1]) => cloudDeploymentTailText(language, phrase);
  switch (authentication?.method) {
    case "sso": return t("IAM Identity Center (SSO): refresh this profile with the AWS CLI, then test the connection. Console login cannot renew an SSO session.");
    case "console-login": return authentication.canConsoleLogin
      ? t("This console-login profile supports AWS Login with its configured identity. Existing valid profile credentials are reused.")
      : t("Refresh this console-login profile with the AWS CLI, then test the connection.");
    case "static": return t("This profile uses access keys. Update its AWS credentials when needed, then test the connection.");
    case "process": return t("This profile uses an external credential process. Renew access through that tool, then test the connection.");
    case "role": return t("This profile assumes a role. Renew its source credentials with the AWS CLI or your identity provider, then test the connection. Interactive MFA prompts are unavailable here.");
    default: return t("Existing profile credentials are reused. Renew this profile with the AWS CLI or your identity provider, then test the connection. Interactive MFA prompts are unavailable here.");
  }
}

function awsCredentialAuthenticationLabel(credential: Extract<CloudCredentialSummary, { readonly provider: "aws" }>, language: ReturnType<typeof useApplicationLanguage> = "en"): string {
  const t = (phrase: Parameters<typeof cloudDeploymentTailText>[1]) => cloudDeploymentTailText(language, phrase);
  if ("profileName" in credential) {
    return `${t("loginSessionArn" in credential ? "AWS CLI + AWS Login" : "AWS CLI")} · ${credential.profileName}`;
  }
  return t("loginSessionArn" in credential ? "AWS Login" : "Access keys");
}

function azureCredentialAuthenticationLabel(credential: Extract<CloudCredentialSummary, { readonly provider: "azure" }>, language: ReturnType<typeof useApplicationLanguage> = "en"): string {
  const t = (phrase: Parameters<typeof cloudDeploymentTailText>[1]) => cloudDeploymentTailText(language, phrase);
  if ("authentication" in credential && credential.authentication === "login") return t("Azure Login");
  return t("loginAccountId" in credential ? "Azure CLI + Azure Login" : "Azure CLI");
}

interface AwsLoginLinkCopyController {
  readonly isCopying: boolean;
  readonly isCopied: boolean;
  readonly error: string | null;
  readonly copy: () => Promise<void>;
  readonly reset: () => void;
}

type AwsLoginPhase = AwsLoginProgress["phase"];

interface AwsConsoleSessionPreparationController {
  readonly isOpening: boolean;
  readonly isReady: boolean;
  readonly error: string | null;
  readonly open: (region: string) => Promise<boolean>;
  readonly consume: (region: string) => boolean;
  readonly reset: () => void;
}

function useAwsConsoleSessionPreparation(api: CloudDeploymentAPI): AwsConsoleSessionPreparationController {
  const [phase, setPhase] = useState<"idle" | "opening" | "ready">("idle");
  const [error, setError] = useState<string | null>(null);
  const currentPhase = useRef(phase);
  const region = useRef<string | null>(null);
  const sequence = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sequence.current += 1;
      currentPhase.current = "idle";
      region.current = null;
    };
  }, [api]);

  const reset = useCallback(() => {
    sequence.current += 1;
    currentPhase.current = "idle";
    region.current = null;
    if (mounted.current) {
      setPhase("idle");
      setError(null);
    }
  }, []);

  const open = useCallback(async (selectedRegion: string): Promise<boolean> => {
    if (!mounted.current || currentPhase.current === "opening") return false;
    const generation = ++sequence.current;
    currentPhase.current = "opening";
    region.current = selectedRegion;
    setPhase("opening");
    setError(null);
    try {
      const result = await api.openAwsConsole({ region: selectedRegion });
      if (!mounted.current || sequence.current !== generation) return false;
      if (!result.ok) {
        currentPhase.current = "idle";
        region.current = null;
        setPhase("idle");
        setError(result.error ?? "The AWS Console could not be opened. Try again.");
        return false;
      }
      currentPhase.current = "ready";
      setPhase("ready");
      return true;
    } catch (caught) {
      if (mounted.current && sequence.current === generation) {
        currentPhase.current = "idle";
        region.current = null;
        setPhase("idle");
        setError(errorMessage(caught));
      }
      return false;
    }
  }, [api]);

  const consume = useCallback((selectedRegion: string): boolean => {
    if (!mounted.current || currentPhase.current !== "ready" || region.current !== selectedRegion) return false;
    reset();
    return true;
  }, [reset]);

  return { isOpening: phase === "opening", isReady: phase === "ready", error, open, consume, reset };
}

function AwsConsoleSessionInstructions({ controller }: { readonly controller: AwsConsoleSessionPreparationController }): React.JSX.Element {
  const t = useCloudCredentialText();
  return (
    <div role="status" className="space-y-2 text-sm leading-6 text-muted">
      <p className="font-medium text-foreground">{t("Sign in to AWS Console")}</p>
      {controller.isOpening ? <p>{t("Opening the AWS Console in your browser…")}</p> : null}
      <ol className="list-decimal space-y-1 pl-5">
        <li>{t("Sign in to the intended AWS account and reach the console. Federated users should use their usual organization sign-in in the same browser and profile.")}</li>
        <li>{t("Return here and choose Continue to Authorization. Keep using the same browser and profile for app authorization.")}</li>
      </ol>
      <p>{t("Opening the page or returning here does not verify your session. Continue confirms that you have signed in.")}</p>
      {controller.error ? <p className="text-danger">{localizedCredentialReason(controller.error, t)}</p> : null}
    </div>
  );
}

function useAwsLoginProgress(api: CloudDeploymentAPI): {
  readonly phase: AwsLoginPhase | null;
  readonly begin: () => void;
  readonly reset: () => void;
} {
  const [phase, setPhase] = useState<AwsLoginPhase | null>(null);
  const active = useRef(false);
  useEffect(() => {
    const unsubscribe = api.onAwsLoginProgress?.((progress) => {
      if (active.current) setPhase(progress?.phase ?? null);
    });
    return () => {
      active.current = false;
      unsubscribe?.();
    };
  }, [api]);
  const begin = useCallback(() => {
    active.current = true;
    setPhase(api.onAwsLoginProgress ? "opening-browser" : "waiting-for-authorization");
  }, [api]);
  const reset = useCallback(() => {
    active.current = false;
    setPhase(null);
  }, []);
  return { phase, begin, reset };
}

function AwsLoginStatus({ phase }: { readonly phase: AwsLoginPhase | null }): React.JSX.Element {
  const t = useCloudCredentialText();
  if (phase === "opening-browser") return <p>{t("Opening your browser for AWS Login…")}</p>;
  if (phase === "exchanging-authorization") return <p>{t("AWS approval received. Completing sign-in…")}</p>;
  if (phase === null) return <p>{t("Finishing AWS Login…")}</p>;
  return <p>{t("Complete AWS Login in your browser, then return here. Waiting for AWS to return authorization; the app cannot see errors on the AWS browser page.")}</p>;
}

function useAwsLoginLinkCopy(api: CloudDeploymentAPI): AwsLoginLinkCopyController {
  const [isCopying, setIsCopying] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const copying = useRef(false);
  const sequence = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      copying.current = false;
      sequence.current += 1;
    };
  }, [api]);

  const reset = useCallback((): void => {
    sequence.current += 1;
    copying.current = false;
    if (mounted.current) {
      setIsCopying(false);
      setIsCopied(false);
      setError(null);
    }
  }, []);

  const copy = async (): Promise<void> => {
    if (copying.current || !mounted.current) return;
    const currentSequence = sequence.current + 1;
    sequence.current = currentSequence;
    copying.current = true;
    setIsCopying(true);
    setIsCopied(false);
    setError(null);
    try {
      const result = await api.copyAwsLoginLink();
      if (!mounted.current || sequence.current !== currentSequence) return;
      if (result.ok) setIsCopied(true);
      else setError(result.error ?? "The AWS sign-in link could not be copied.");
    } catch (caught) {
      if (mounted.current && sequence.current === currentSequence) setError(errorMessage(caught));
    } finally {
      if (mounted.current && sequence.current === currentSequence) {
        copying.current = false;
        setIsCopying(false);
      }
    }
  };

  return { copy, error, isCopied, isCopying, reset };
}

function AwsLoginRecoveryDetails({ controller }: { readonly controller: AwsLoginLinkCopyController }): React.JSX.Element {
  const t = useCloudCredentialText();
  return (
    <>
      <p>{t("If AWS shows 400 Bad Request after account selection, your console browser session may have expired. Start Over, sign in to the intended account until the AWS Console opens, then return and Continue to Authorization.")}</p>
      <p>{t("Start Over cancels this authorization before opening the console. You can also copy this attempt's sign-in link into a private browser window on this computer while the attempt remains open. Private browsing does not resolve missing permissions.")}</p>
      {controller.isCopied ? <p>{t("Sign-in link copied.")}</p> : null}
      {controller.error ? <p className="text-danger">{localizedCredentialReason(controller.error, t)}</p> : null}
    </>
  );
}

interface CloudLoginActionController {
  readonly awsLoginLink: AwsLoginLinkCopyController;
  readonly awsLoginPhase: AwsLoginPhase | null;
  readonly awsConsoleSession: AwsConsoleSessionPreparationController;
  readonly isAuthorizing: boolean;
  readonly continueAuthorization: () => Promise<void>;
  readonly error: string | null;
  readonly isCancelling: boolean;
  readonly isPending: boolean;
  readonly cancel: () => Promise<void>;
  readonly copyAwsLoginLink: () => Promise<void>;
  readonly login: () => Promise<void>;
  readonly restart: () => Promise<void>;
}

function useCloudLoginActionController({
  api,
  credential,
  isDisabled,
  onFeedback,
  onPendingChange,
  onRefresh,
}: {
  readonly api: CloudDeploymentAPI;
  readonly credential?: CloudCredentialSummary | undefined;
  readonly isDisabled: boolean;
  readonly onFeedback: (feedback: Feedback) => void;
  readonly onPendingChange: (pending: boolean) => void;
  readonly onRefresh: () => Promise<void>;
}): CloudLoginActionController {
  const t = useCloudCredentialText();
  const [isPending, setIsPending] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const awsLoginLink = useAwsLoginLinkCopy(api);
  const awsLoginProgress = useAwsLoginProgress(api);
  const awsConsoleSession = useAwsConsoleSessionPreparation(api);
  const preparing = useRef(false);
  const credentialRegion = credential?.provider === "aws" ? credential.defaultRegion : null;
  const active = useRef(false);
  const cancelling = useRef(false);
  const cancelled = useRef(false);
  const mounted = useRef(true);
  const attempt = useRef(0);
  const [restartRequested, setRestartRequested] = useState(false);
  const succeededAttempt = useRef<number | null>(null);
  const onPendingChangeRef = useRef(onPendingChange);
  onPendingChangeRef.current = onPendingChange;

  useEffect(() => {
    mounted.current = true;
    setIsPending(false);
    setIsCancelling(false);
    setRestartRequested(false);
    setError(null);
    awsLoginProgress.reset();
    return () => {
      mounted.current = false;
      attempt.current += 1;
      const wasActive = active.current;
      const wasPreparing = preparing.current;
      active.current = false;
      preparing.current = false;
      awsConsoleSession.reset();
      cancelling.current = false;
      awsLoginLink.reset();
      if (wasActive && credential) {
        void (credential.provider === "aws" ? api.cancelAwsLogin() : api.cancelAzureLogin()).catch(() => undefined);
      }
      if (wasActive || wasPreparing) onPendingChangeRef.current(false);
    };
  }, [api, awsLoginLink.reset, awsLoginProgress.reset, awsConsoleSession.reset, credential?.id, credential?.provider, credentialRegion]);

  const continueAuthorization = async (): Promise<void> => {
    if (!credential || active.current || cancelling.current || (isDisabled && !preparing.current)) return;
    if (credential.provider === "aws" && (!preparing.current || !awsConsoleSession.consume(credential.defaultRegion))) return;
    preparing.current = false;
    const currentAttempt = attempt.current + 1;
    attempt.current = currentAttempt;
    active.current = true;
    cancelled.current = false;
    awsLoginLink.reset();
    if (credential.provider === "aws") awsLoginProgress.begin();
    setIsPending(true);
    setError(null);
    onPendingChange(true);
    const loginName = credential.provider === "aws" ? "AWS Login" : "Azure Login";
    try {
      const result = await (credential.provider === "aws"
        ? api.loginAwsCredential({ credentialId: credential.id })
        : api.loginAzureCredential({ credentialId: credential.id }));
      if (!mounted.current || attempt.current !== currentAttempt) return;
      active.current = false;
      awsLoginProgress.reset();
      awsLoginLink.reset();
      if (!result.ok || !result.value) {
        if (!cancelled.current) setError(result.error ?? `${loginName} could not be completed.`);
        return;
      }
      succeededAttempt.current = currentAttempt;
      setRestartRequested(false);
      onFeedback({ tone: "success", title: t("{login} complete", { login: loginName }), detail: t("{label} is signed in.", { label: credential.label }) });
      await onRefresh();
    } catch (caught) {
      if (mounted.current && attempt.current === currentAttempt && !cancelled.current) setError(errorMessage(caught));
    } finally {
      if (attempt.current === currentAttempt) {
        active.current = false;
        awsLoginProgress.reset();
        awsLoginLink.reset();
        if (mounted.current) {
          setIsPending(false);
          if (!cancelling.current) {
            setIsCancelling(false);
            onPendingChange(false);
          }
        }
      }
    }
  };

  const login = async (): Promise<void> => {
    if (!credential || active.current || preparing.current || cancelling.current || isDisabled) return;
    if (credential.provider !== "aws") {
      await continueAuthorization();
      return;
    }
    const currentAttempt = ++attempt.current;
    preparing.current = true;
    setError(null);
    onPendingChange(true);
    const opened = await awsConsoleSession.open(credential.defaultRegion);
    if (!mounted.current || attempt.current !== currentAttempt) return;
    if (!opened) {
      preparing.current = false;
      onPendingChange(false);
    }
  };

  const cancel = async (restart = false): Promise<void> => {
    if (!credential || cancelling.current) return;
    if (preparing.current) {
      attempt.current += 1;
      preparing.current = false;
      awsConsoleSession.reset();
      setError(null);
      onPendingChange(false);
      return;
    }
    if (!active.current) return;
    const currentAttempt = attempt.current;
    cancelling.current = true;
    cancelled.current = true;
    setIsCancelling(true);
    const loginName = credential.provider === "aws" ? "AWS Login" : "Azure Login";
    try {
      const result = await (credential.provider === "aws" ? api.cancelAwsLogin() : api.cancelAzureLogin());
      if (!result.ok && mounted.current && attempt.current === currentAttempt) {
        cancelled.current = false;
        setError(result.error ?? `${loginName} could not be cancelled.`);
      } else if (result.ok && mounted.current && attempt.current === currentAttempt && succeededAttempt.current !== currentAttempt) {
        setRestartRequested(restart);
      }
    } catch (caught) {
      cancelled.current = false;
      if (mounted.current && attempt.current === currentAttempt) setError(errorMessage(caught));
    } finally {
      if (mounted.current && attempt.current === currentAttempt) {
        cancelling.current = false;
        setIsCancelling(false);
        if (!active.current) onPendingChange(false);
      }
    }
  };

  useEffect(() => {
    if (!isPending && !isCancelling && !isDisabled && restartRequested) {
      setRestartRequested(false);
      void login();
    }
  }, [isPending, isCancelling, isDisabled, restartRequested]);

  const copyAwsLoginLink = async (): Promise<void> => {
    if (credential?.provider !== "aws" || !active.current || cancelling.current || awsLoginProgress.phase !== "waiting-for-authorization") return;
    await awsLoginLink.copy();
  };

  return {
    awsLoginLink,
    awsLoginPhase: awsLoginProgress.phase,
    awsConsoleSession,
    cancel,
    continueAuthorization,
    copyAwsLoginLink,
    error: error ?? awsConsoleSession.error,
    isAuthorizing: isPending,
    isCancelling,
    isPending: isPending || awsConsoleSession.isOpening || awsConsoleSession.isReady,
    login,
    restart: () => cancel(true),
  };
}

function CloudLoginAction({
  controller,
  credential,
  isDisabled,
  isEmbedded = false,
  showDetails = true,
  showLoginButton = true,
}: {
  readonly controller: CloudLoginActionController;
  readonly credential: CloudCredentialSummary;
  readonly isDisabled: boolean;
  readonly isEmbedded?: boolean;
  readonly showDetails?: boolean;
  readonly showLoginButton?: boolean;
}): React.JSX.Element {
  const t = useCloudCredentialText();
  const loginName = credential.provider === "aws" ? "AWS Login" : "Azure Login";

  return (
    <div className="space-y-3">
      {showDetails && (controller.awsConsoleSession.isOpening || controller.awsConsoleSession.isReady || controller.awsConsoleSession.error) ? (
        <AwsConsoleSessionInstructions controller={controller.awsConsoleSession} />
      ) : null}
      {showDetails && controller.error && !controller.awsConsoleSession.error ? isEmbedded ? (
        <p className="text-sm leading-5 opacity-80">
          <span className="font-semibold">{t("{login} failed.", { login: loginName })}</span> {localizedCredentialReason(controller.error, t)}
        </p>
      ) : <InlineMessage tone="danger" title={t("{login} failed", { login: loginName })} detail={localizedCredentialReason(controller.error, t)} /> : null}
      {showDetails && controller.isAuthorizing ? credential.provider === "aws" ? (
        <div {...(isEmbedded ? {} : { role: "status" })} className="space-y-2 text-sm text-muted">
          <AwsLoginStatus phase={controller.awsLoginPhase} />
          {controller.awsLoginPhase === "waiting-for-authorization" ? <AwsLoginRecoveryDetails controller={controller.awsLoginLink} /> : null}
        </div>
      ) : (
        <p {...(isEmbedded ? {} : { role: "status" })} className="text-sm text-muted">
          {t("Complete {login} in your browser, then return here.", { login: loginName })}
        </p>
      ) : null}
      {showLoginButton || (showDetails && controller.isPending) ? <div className="flex flex-wrap gap-2">
        {showLoginButton && !controller.awsConsoleSession.isOpening && !controller.awsConsoleSession.isReady ? <Button
          aria-label={t(isEmbedded ? "{login} for {label} from error message" : "{login} for {label}", { login: loginName, label: credential.label })}
          isDisabled={(isDisabled && !controller.isPending) || (controller.isPending && !showDetails)}
          isPending={controller.isAuthorizing && showDetails}
          size="sm"
          variant="outline"
          onPress={() => void controller.login()}
        >
          {loginName}
        </Button> : null}
        {showDetails && controller.isPending ? (
          <>
            {controller.awsConsoleSession.isReady ? <Button size="sm" variant="primary" onPress={() => void controller.continueAuthorization()}>{t("Continue to Authorization")}</Button> : null}
            <Button isPending={controller.isCancelling} size="sm" variant="tertiary" onPress={() => void controller.cancel()}>
              {t("Cancel {login}", { login: loginName })}
            </Button>
            {credential.provider === "aws" && controller.isAuthorizing ? (
              <>
                <Button isDisabled={controller.isCancelling || controller.awsLoginPhase !== "waiting-for-authorization"} isPending={controller.awsLoginLink.isCopying} size="sm" variant="outline" onPress={() => void controller.copyAwsLoginLink()}>
                  {t("Copy Sign-in Link")}
                </Button>
                <Button isDisabled={controller.isCancelling} size="sm" variant="outline" onPress={() => void controller.restart()}>{t("Start Over")}</Button>
              </>
            ) : null}
          </>
        ) : null}
      </div> : null}
    </div>
  );
}

function CredentialPermissionSummary({
  api,
  result,
  onHide,
}: {
  readonly api: CloudDeploymentAPI;
  readonly result: CloudCredentialTestResult;
  readonly onHide: () => void;
}): React.JSX.Element {
  const t = useCloudCredentialText();
  const language = useApplicationLanguage();
  const [isCopying, setIsCopying] = useState(false);
  const { missing, required, unverifiable, verified } = result.permissions;
  const issueIds = [...missing, ...unverifiable];
  const labels = new Map(required.map(({ id, label }) => [id, label]));
  const missingIds = new Set(missing);
  const unverifiableIds = new Set(unverifiable);
  const verifiedIds = new Set(verified);
  const tone = missing.length > 0 ? "danger" : unverifiable.length > 0 ? "info" : "success";

  const copyTerraform = async (): Promise<void> => {
    if (isCopying) return;
    setIsCopying(true);
    try {
      const copied = await api.copyAwsPermissionsTerraform();
      if (!copied.ok) {
        toast.danger(t("Could not copy Terraform"), { description: copied.error ?? t("The clipboard could not be updated.") });
        return;
      }
      toast.success(t("Terraform copied to clipboard"));
    } catch (error) {
      toast.danger(t("Could not copy Terraform"), { description: errorMessage(error) });
    } finally {
      setIsCopying(false);
    }
  };

  return (
    <div className={`mt-4 rounded-2xl px-4 py-3 ${feedbackToneClass(tone)}`} role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          {t(missing.length > 0 ? "Permissions missing" : unverifiable.length > 0 ? "Some permissions remain unverified" : "Permissions verified")}
        </p>
        <span className="text-xs tabular-nums opacity-80">
          {t("{verified} verified · {missing} missing · {unverified} unverified", { verified: verified.length.toLocaleString(language), missing: missing.length.toLocaleString(language), unverified: unverifiable.length.toLocaleString(language) })}
        </span>
      </div>
      {issueIds.length === 0 ? (
        <p className="mt-1 text-xs opacity-80">{t("All required provider capabilities were confirmed.")}</p>
      ) : unverifiable.length > 0 ? (
        <p className="mt-1 text-xs opacity-80">{t("Unverified permissions need additional context or resource-specific checks.")}</p>
      ) : null}
      <details className="mt-2 text-xs">
        <summary className="cursor-[var(--cursor-interactive)] font-medium">
          {issueIds.length > 0 ? t("Review permission IDs") : t("View all {count} required permissions", { count: required.length.toLocaleString(language) })}
        </summary>
        {result.provider === "aws" ? (
          <p className="mt-2 opacity-80">{t("AWS evaluates administrator and wildcard grants, including * and ec2:*, automatically. Explicit denials still apply.")}</p>
        ) : null}
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto pl-4">
          {required.map(({ id }) => {
            const status = t(missingIds.has(id)
              ? "missing"
              : unverifiableIds.has(id)
                ? "could not verify safely"
                : verifiedIds.has(id)
                  ? "verified"
                  : "not reported");
            return (
              <li key={id}>
                <span className="font-mono">{id}</span>{labels.get(id) ? ` — ${labels.get(id)}` : ""} · {status}
              </li>
            );
          })}
        </ul>
      </details>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {result.provider === "aws" ? (
          <Button isPending={isCopying} size="sm" variant="outline" onPress={() => void copyTerraform()}>{t("Copy as Terraform")}</Button>
        ) : null}
        <Button className="ml-auto" size="sm" variant="ghost" onPress={onHide}>{t("Hide")}</Button>
      </div>
    </div>
  );
}

function CloudTextField({
  label,
  value,
  onChange,
  description,
  type = "text",
  placeholder,
  autoComplete,
  inputMode,
  isDisabled = false,
  isReadOnly = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly description?: string | undefined;
  readonly type?: "text" | "password" | undefined;
  readonly placeholder?: string | undefined;
  readonly autoComplete?: string | undefined;
  readonly inputMode?: "numeric" | undefined;
  readonly isDisabled?: boolean | undefined;
  readonly isReadOnly?: boolean | undefined;
}): React.JSX.Element {
  return (
    <TextField fullWidth isDisabled={isDisabled} isReadOnly={isReadOnly} value={value} variant="secondary" onChange={onChange}>
      <Label>{label}</Label>
      <Input
        {...(autoComplete ? { autoComplete } : {})}
        {...(inputMode ? { inputMode } : {})}
        {...(placeholder ? { placeholder } : {})}
        spellCheck={false}
        type={type}
      />
      {description ? <Description>{description}</Description> : null}
      <FieldError />
    </TextField>
  );
}

function CloudTextArea({
  label,
  value,
  onChange,
  description,
  placeholder,
  isDisabled = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly description?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly isDisabled?: boolean | undefined;
}): React.JSX.Element {
  return (
    <TextField fullWidth isDisabled={isDisabled} value={value} variant="secondary" onChange={onChange}>
      <Label>{label}</Label>
      <TextArea {...(placeholder ? { placeholder } : {})} className="min-h-24 font-mono text-xs" spellCheck={false} />
      {description ? <Description>{description}</Description> : null}
      <FieldError />
    </TextField>
  );
}

function CloudNativeSelect({
  label,
  value,
  options,
  onChange,
  description,
  isDisabled = false,
  placeholder,
}: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly onChange: (value: string) => void;
  readonly description?: string | undefined;
  readonly isDisabled?: boolean | undefined;
  readonly placeholder?: string | undefined;
}): React.JSX.Element {
  return (
    <NativeSelect fullWidth variant="secondary">
      <Label>{label}</Label>
      <NativeSelect.Trigger aria-label={label} disabled={isDisabled} value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {placeholder ? <NativeSelect.Option value="">{placeholder}</NativeSelect.Option> : null}
        {options.map((option) => <NativeSelect.Option key={option.value} value={option.value}>{option.label}</NativeSelect.Option>)}
        <NativeSelect.Indicator />
      </NativeSelect.Trigger>
      {description ? <Description>{description}</Description> : null}
    </NativeSelect>
  );
}

function CloudRichSelect<Value extends string | number>({
  label,
  value,
  options,
  onChange,
  description,
  isDisabled = false,
  placeholder,
  selectedDescription,
}: {
  readonly label: string;
  readonly value: Value;
  readonly options: readonly {
    readonly value: Value;
    readonly label: string;
    readonly description: string;
    readonly isDisabled?: boolean | undefined;
  }[];
  readonly onChange: (value: Value) => void;
  readonly description?: string | undefined;
  readonly isDisabled?: boolean | undefined;
  readonly placeholder?: string | undefined;
  readonly selectedDescription?: string | undefined;
}): React.JSX.Element {
  const selected = options.find((option) => option.value === value);
  return (
    <Select
      disabledKeys={options.filter(({ isDisabled }) => isDisabled).map(({ value: optionValue }) => optionValue)}
      fullWidth
      isDisabled={isDisabled}
      value={value === "" ? null : value}
      variant="secondary"
      {...(placeholder ? { placeholder } : {})}
      onChange={(nextValue) => {
        if (typeof nextValue === "string" || typeof nextValue === "number") onChange(nextValue as Value);
      }}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value>
          {selected ? (
            <span className="flex min-w-0 flex-col items-start py-0.5 text-left">
              <span className="w-full truncate text-sm">{selected.label}</span>
              {selectedDescription ? <span className="w-full truncate text-xs text-muted">{selectedDescription}</span> : null}
            </span>
          ) : null}
        </Select.Value>
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((option) => (
            <ListBox.Item id={option.value} key={option.value} textValue={option.label}>
              <span className="flex min-w-0 flex-1 flex-col items-start">
                <span className="text-sm font-medium">{option.label}</span>
                <span className="text-xs leading-5 text-muted">{option.description}</span>
              </span>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
      {description ? <Description>{description}</Description> : null}
    </Select>
  );
}

async function copyCloudIpAddress(api: CloudDeploymentAPI, deploymentId: string, kind: "public" | "private", language: ReturnType<typeof useApplicationLanguage> = "en"): Promise<void> {
  const t = (phrase: Parameters<typeof cloudDeploymentTailText>[1], values?: Readonly<Record<string, string>>) => cloudDeploymentTailText(language, phrase, values);
  const label = t(kind === "public" ? "Public IP" : "Private IP");
  try {
    const result = await api.copyIpAddress({ deploymentId, kind });
    if (!result.ok) throw new Error(result.error ?? t("The {label} could not be copied.", { label }));
    toast.success(t("{label} copied", { label }));
  } catch (error) {
    toast.danger(t("Could not copy {label}", { label }), { description: errorMessage(error) });
  }
}

function DeploymentDetail({ label, value, mono = false, onCopy }: {
  readonly label: string;
  readonly value: string;
  readonly mono?: boolean;
  readonly onCopy?: (() => void) | undefined;
}): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`mt-1 ${onCopy ? "flex items-center gap-1" : "truncate"} ${mono ? "font-mono text-xs" : "font-medium"}`} title={value}>
        {onCopy ? (
          <>
            <span className="min-w-0 truncate">{value}</span>
            <Tooltip delay={0}>
              <Button
                aria-label={t("Copy {label}", { label })}
                className="size-6 min-w-0 shrink-0 p-0"
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={onCopy}
              >
                <FontAwesomeIcon aria-hidden className="size-3" icon={faCopy} />
              </Button>
              <Tooltip.Content>{t("Copy {label}", { label })}</Tooltip.Content>
            </Tooltip>
          </>
        ) : value}
      </dd>
    </div>
  );
}

function AwsStatusChecks({ deployment }: { readonly deployment: AwsCloudDeploymentRecord }): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  const checksPassed = Number(deployment.runtime.instanceHealth === "ok") +
    Number(deployment.runtime.systemHealth === "ok");
  const deploymentFailed = deployment.status === "failed";
  return (
    <section aria-label={t("AWS instance status checks")} className="rounded-2xl bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{t("AWS Status Checks")}</h3>
          <p className="mt-1 text-xs leading-5 text-muted">{t("SSH starts only after the instance is running and both EC2 reachability checks pass.")}</p>
        </div>
        <Chip color={checksPassed === 2 ? "success" : "warning"} size="sm" variant="soft">
          {t("{count}/2 checks passed", { count: String(checksPassed) })}
        </Chip>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <AwsStatusCheck
          isFailed={deploymentFailed && deployment.runtime.instanceState !== "running"}
          isPassed={deployment.runtime.instanceState === "running"}
          label={t("Instance state")}
          value={awsStatusValue(deployment.runtime.instanceState, deploymentFailed, t)}
        />
        <AwsStatusCheck
          isFailed={deployment.runtime.systemHealth === "impaired" || (deploymentFailed && deployment.runtime.systemHealth !== "ok")}
          isPassed={deployment.runtime.systemHealth === "ok"}
          label={t("System reachability")}
          value={awsStatusValue(deployment.runtime.systemHealth, deploymentFailed, t)}
        />
        <AwsStatusCheck
          isFailed={deployment.runtime.instanceHealth === "impaired" || (deploymentFailed && deployment.runtime.instanceHealth !== "ok")}
          isPassed={deployment.runtime.instanceHealth === "ok"}
          label={t("Instance reachability")}
          value={awsStatusValue(deployment.runtime.instanceHealth, deploymentFailed, t)}
        />
      </div>
    </section>
  );
}

function awsStatusValue(value: string, deploymentFailed: boolean, t: CloudTailText = englishCloudTailText): string {
  const label = titleCase(value);
  const localized = isCloudDeploymentTailPhrase(label) ? t(label) : label;
  if (deploymentFailed && value !== "ok" && value !== "running") return t("{value} · did not pass", { value: localized });
  return localized;
}

function AwsStatusCheck({
  isFailed = false,
  isPassed,
  label,
  value,
}: {
  readonly isFailed?: boolean;
  readonly isPassed: boolean;
  readonly label: string;
  readonly value: string;
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-surface-secondary px-3 py-3">
      <span
        aria-hidden
        className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${
          isPassed
            ? "bg-success-soft text-success-soft-foreground"
            : isFailed
              ? "bg-danger-soft text-danger-soft-foreground"
              : "bg-warning-soft text-warning-soft-foreground"
        }`}
      >
        {isPassed ? <FontAwesomeIcon icon={faCheck} /> : "•"}
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-foreground">{label}</p>
        <p className="truncate text-xs text-muted">{value}</p>
      </div>
    </div>
  );
}

function ReviewGroup({ title, rows }: { readonly title: string; readonly rows: readonly (readonly [string, string])[] }): React.JSX.Element {
  return (
    <div className="rounded-2xl bg-surface-secondary p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      <dl className="mt-3 space-y-2">
        {rows.map(([label, value]) => (
          <div className="flex items-start justify-between gap-4 text-sm" key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="max-w-[65%] break-words text-right font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function FeedbackBanner({ feedback, onDismiss }: { readonly feedback: Feedback; readonly onDismiss: () => void }): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  return (
    <Alert status="danger" role="alert">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{feedback.title}</Alert.Title>
        <Alert.Description>{feedback.detail}</Alert.Description>
      </Alert.Content>
      <Button size="sm" variant="ghost" onPress={onDismiss}>{t("Dismiss")}</Button>
    </Alert>
  );
}

function LifecycleProgressModal({
  action,
  deploymentName,
}: {
  readonly action: string | null;
  readonly deploymentName: string;
}): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  const progressAction = action === "start" || action === "stop" || action === "destroy" ? action : null;
  const verb = progressAction === "start" ? "Starting" : progressAction === "stop" ? "Stopping" : "Terminating";
  const color = progressAction === "stop" ? "warning" : progressAction === "destroy" ? "danger" : "accent";
  return (
    <Modal.Backdrop
      isDismissable={false}
      isKeyboardDismissDisabled
      isOpen={progressAction !== null}
      variant="blur"
    >
      <Modal.Container placement="center" size="sm">
        <Modal.Dialog className="sm:max-w-[380px]">
          <Modal.Header>
            <Modal.Icon className={progressAction === "stop"
              ? "bg-warning-soft text-warning-soft-foreground"
              : progressAction === "destroy"
                ? "bg-danger-soft text-danger-soft-foreground"
                : "bg-accent-soft text-accent-soft-foreground"}
            >
              <Spinner color={color} size="sm" />
            </Modal.Icon>
            <Modal.Heading>{t("{verb} {name}", { verb: t(verb as CloudDeploymentTailPhrase), name: deploymentName })}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <p className="text-sm leading-6 text-muted">
              {t("The provider request is in progress. Deployment state will refresh when it completes.")}
            </p>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function permissionTestFeedback(result: CloudCredentialTestResult, language: ReturnType<typeof useApplicationLanguage> = "en"): Feedback {
  const t = (phrase: Parameters<typeof cloudDeploymentTailText>[1], values?: Readonly<Record<string, string>>) => cloudDeploymentTailText(language, phrase, values);
  const { missing, unverifiable } = result.permissions;
  if (missing.length > 0) {
    return {
      tone: "danger",
      title: t("Required permissions missing"),
      detail: `${t("{count} missing: {permissions}", { count: missing.length.toLocaleString(language), permissions: summarizePermissionIds(missing, language) })}${unverifiable.length > 0 ? ` · ${t("{count} unverified: {permissions}", { count: unverifiable.length.toLocaleString(language), permissions: summarizePermissionIds(unverifiable, language) })}` : ""}`,
    };
  }
  if (unverifiable.length > 0) {
    return {
      tone: "success",
      title: t("Connection verified"),
      detail: t(unverifiable.length === 1 ? "{count} permission could not be verified safely: {permissions}. See the permission details for checks that need additional context or specific resources." : "{count} permissions could not be verified safely: {permissions}. See the permission details for checks that need additional context or specific resources.", { count: unverifiable.length.toLocaleString(language), permissions: summarizePermissionIds(unverifiable, language) }),
    };
  }
  const summary = /^(.+): (\d+)\/(\d+) required (IAM permissions?|RBAC actions?) verified$/u.exec(result.summary);
  const summaryPhrase = result.provider === "aws"
    ? result.permissions.required.length === 1
      ? "{provider}: {verified}/{required} required IAM permission verified"
      : "{provider}: {verified}/{required} required IAM permissions verified"
    : result.permissions.required.length === 1
      ? "{provider}: {verified}/{required} required RBAC action verified"
      : "{provider}: {verified}/{required} required RBAC actions verified";
  return { tone: "success", title: t("Connection verified"), detail: summary
    ? t(summaryPhrase, { provider: summary[1] ?? "", verified: Number(summary[2]).toLocaleString(language), required: Number(summary[3]).toLocaleString(language) })
    : result.summary };
}

function summarizePermissionIds(ids: readonly string[], language: ReturnType<typeof useApplicationLanguage> = "en"): string {
  const visible = ids.slice(0, 3).join(", ");
  return ids.length > 3 ? `${visible}, +${cloudDeploymentTailText(language, "{count} more", { count: (ids.length - 3).toLocaleString(language) })}` : visible;
}

function InlineMessage({
  action,
  tone,
  title,
  detail,
}: Feedback & { readonly action?: React.ReactNode }): React.JSX.Element {
  return (
    <div className={`rounded-2xl px-4 py-3 ${feedbackToneClass(tone)}`} role={tone === "danger" ? "alert" : "status"}>
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-1 text-sm leading-5 opacity-80">{detail}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

function LoadingSurface(): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  return (
    <Card variant="secondary">
      <Card.Content className="flex min-h-64 flex-col items-center justify-center gap-3">
        <FontAwesomeIcon aria-hidden icon={faArrowsRotate} className="size-5 animate-spin text-accent" />
        <p className="text-sm text-muted">{t("Loading cloud deployments…")}</p>
      </Card.Content>
    </Card>
  );
}

function LoadError({ message, onRetry }: { readonly message: string; readonly onRetry: () => void }): React.JSX.Element {
  const t = useCloudDeploymentTailText();
  return (
    <Card variant="secondary">
      <Card.Content className="flex min-h-64 flex-col items-center justify-center gap-4 text-center">
        <FontAwesomeIcon aria-hidden icon={faTriangleExclamation} className="size-6 text-danger" />
        <div><h2 className="font-semibold">{t("Cloud Deployment is unavailable")}</h2><p className="mt-1 max-w-lg text-sm text-muted">{localizedTailReason(message, t)}</p></div>
        <Button variant="outline" onPress={onRetry}>{t("Try Again")}</Button>
      </Card.Content>
    </Card>
  );
}

function supportedInstanceTypes(options: AwsDeploymentOptions): AwsDeploymentOptions["instanceTypes"] {
  const supported = new Set<string>(AWS_SUPPORTED_INSTANCE_TYPES);
  return [...options.instanceTypes]
    .filter(({ name }) => supported.has(name))
    .sort((left, right) => (
      AWS_SUPPORTED_INSTANCE_TYPES.indexOf(left.name as (typeof AWS_SUPPORTED_INSTANCE_TYPES)[number]) -
      AWS_SUPPORTED_INSTANCE_TYPES.indexOf(right.name as (typeof AWS_SUPPORTED_INSTANCE_TYPES)[number])
    ));
}

function compatibleImages(
  images: AwsDeploymentOptions["images"],
  architecture: "x86_64" | "arm64" | undefined,
): AwsDeploymentOptions["images"] {
  if (!architecture) return [];
  return images.filter((image) => (
    (image.distribution === "ubuntu" || image.distribution === "amazon-linux") &&
    image.architecture === architecture
  ));
}

function preferredImage(images: AwsDeploymentOptions["images"]): AwsDeploymentOptions["images"][number] | undefined {
  return images.find(({ distribution }) => distribution === "ubuntu") ?? images[0];
}

function preferredSubnet(subnets: AwsDeploymentOptions["subnets"]): AwsDeploymentOptions["subnets"][number] | undefined {
  return subnets.find(({ mapPublicIpOnLaunch }) => mapPublicIpOnLaunch) ?? subnets[0];
}

function reconcileAwsDraft(draft: AwsDeploymentDraft, options: AwsDeploymentOptions): AwsDeploymentDraft {
  const instanceTypes = supportedInstanceTypes(options);
  const instanceType = instanceTypes.some(({ name }) => name === draft.instanceType)
    ? draft.instanceType
    : instanceTypes.find(({ name }) => name === "t3.micro")?.name ?? instanceTypes[0]?.name ?? "";
  const architecture = instanceTypes.find(({ name }) => name === instanceType)?.architecture;
  const images = compatibleImages(options.images, architecture);
  const retainedImage = images.find(({ id }) => id === draft.imageId);
  const selectedImage = retainedImage ?? preferredImage(images);
  const imageId = selectedImage?.id ?? "";
  const vpcId = options.vpcs.some(({ id }) => id === draft.vpcId)
    ? draft.vpcId
    : options.vpcs.find(({ isDefault }) => isDefault)?.id ?? options.vpcs[0]?.id ?? "";
  const subnets = options.subnets.filter((subnet) => subnet.vpcId === vpcId);
  const subnetId = subnets.some(({ id }) => id === draft.subnetId)
    ? draft.subnetId
    : preferredSubnet(subnets)?.id ?? "";
  const existingKeyPairName = options.keyPairs.some((keyPair) => (
    keyPair.name === draft.existingKeyPairName && keyPair.isCredentialMatch
  )) ? draft.existingKeyPairName : "";
  return {
    ...draft,
    instanceType,
    imageId,
    ...(retainedImage ? {} : { sshUsername: selectedImage?.sshUsername ?? draft.sshUsername }),
    ...(draft.networkMode === "existing" ? { vpcId, subnetId } : {}),
    sshKeyMode: draft.sshKeyMode === "existing" && existingKeyPairName ? "existing" : "managed",
    existingKeyPairName,
  };
}

function reconcileAzureDraft(draft: AzureDeploymentDraft, options: AzureDeploymentOptions): AzureDeploymentDraft {
  const vmSize = options.vmSizes.some(({ name }) => name === draft.vmSize)
    ? draft.vmSize
    : options.vmSizes.find(({ name }) => name === INITIAL_AZURE_DEPLOYMENT.vmSize)?.name ??
      options.vmSizes[0]?.name ?? draft.vmSize;
  const retainedImage = options.images.find(({ reference }) => reference === draft.imageReference);
  const selectedImage = retainedImage ?? (!validAzureImageReference(draft.imageReference)
    ? options.images.find(({ reference }) => reference === INITIAL_AZURE_DEPLOYMENT.imageReference) ?? options.images[0]
    : undefined);
  if (draft.networkMode !== "existing") {
    return {
      ...draft,
      vmSize,
      ...(selectedImage
        ? { imageReference: selectedImage.reference, sshUsername: selectedImage.sshUsername }
        : {}),
    };
  }
  const vnetId = options.virtualNetworks.some(({ id }) => id === draft.vnetId)
    ? draft.vnetId
    : options.virtualNetworks[0]?.id ?? "";
  const subnets = options.subnets.filter(({ vnetId: candidateVnetId }) => candidateVnetId === vnetId);
  const subnetId = subnets.some(({ id }) => id === draft.subnetId)
    ? draft.subnetId
    : subnets[0]?.id ?? "";
  return {
    ...draft,
    vmSize,
    vnetId,
    subnetId,
    ...(selectedImage
      ? { imageReference: selectedImage.reference, sshUsername: selectedImage.sshUsername }
      : {}),
  };
}

function architectureLabel(architecture: "x86_64" | "arm64"): string {
  return architecture === "arm64" ? "Arm64" : "x86-64";
}

function formatMemory(memoryMiB: number): string {
  return memoryMiB % 1024 === 0 ? `${memoryMiB / 1024} GiB` : `${memoryMiB.toLocaleString()} MiB`;
}

function imageLabel(image: AwsDeploymentOptions["images"][number]): string {
  const distribution = image.distribution === "amazon-linux" ? "Amazon Linux" : "Ubuntu";
  return image.version ? `${distribution} ${image.version}` : distribution;
}

function imageDescription(image: AwsDeploymentOptions["images"][number]): string {
  return [
    image.id,
    image.architecture === "arm64" ? "Arm64" : image.architecture === "x86_64" ? "x86-64" : null,
    image.sshUsername ? `SSH user ${image.sshUsername}` : null,
  ].filter(Boolean).join(" · ");
}

function shortFingerprint(fingerprint: string | null | undefined): string | undefined {
  if (!fingerprint) return undefined;
  return fingerprint.length > 28 ? `${fingerprint.slice(0, 25)}…` : fingerprint;
}

function selectedAwsImageId(draft: AwsDeploymentDraft): string {
  return (draft.imageMode === "manual" ? draft.manualImageId : draft.imageId).trim();
}

function deploymentInput(input: {
  readonly provider: CloudProvider;
  readonly credentialId: string;
  readonly expectedRevision: number;
  readonly name: string;
  readonly operatorName: string;
  readonly region: string;
  readonly location: string;
  readonly sshPort: number;
  readonly multiplayerPort: number;
  readonly sshCidrs: readonly string[];
  readonly operatorCidrs: readonly string[];
  readonly useElasticIp: boolean;
  readonly usePublicIp: boolean;
  readonly aws: AwsDeploymentDraft;
  readonly azure: AzureDeploymentDraft;
}): CreateCloudDeploymentInput {
  if (input.provider === "aws") {
    return {
      provider: "aws",
      expectedRevision: input.expectedRevision,
      credentialId: input.credentialId,
      name: input.name,
      spec: {
        region: input.region,
        imageId: selectedAwsImageId(input.aws),
        instanceType: input.aws.instanceType.trim(),
        subnetId: input.aws.networkMode === "existing" ? nullable(input.aws.subnetId) : null,
        vpcId: input.aws.networkMode === "existing" ? nullable(input.aws.vpcId) : null,
        // Retained in the v1 state schema for compatibility. AWS deployments
        // default to importing an isolated, GUID-tagged credential key.
        keyPairName: input.aws.sshKeyMode === "existing"
          ? input.aws.existingKeyPairName
          : "managed-by-sliver-gui",
        networkMode: input.aws.networkMode,
        managedVpcCidr: input.aws.networkMode === "managed" ? input.aws.managedVpcCidr.trim() : null,
        managedSubnetCidr: input.aws.networkMode === "managed" ? input.aws.managedSubnetCidr.trim() : null,
        sshKeyMode: input.aws.sshKeyMode,
        existingKeyPairName: input.aws.sshKeyMode === "existing" ? input.aws.existingKeyPairName : null,
        sshUsername: input.aws.sshUsername.trim(),
        operatorName: input.operatorName,
        sshPort: input.sshPort,
        multiplayerPort: input.multiplayerPort,
        volumeSizeGiB: nullableInteger(input.aws.volumeSizeGiB),
        useElasticIp: input.useElasticIp,
        sshCidrs: input.sshCidrs,
        operatorCidrs: input.operatorCidrs,
      },
    };
  }
  return {
    provider: "azure",
    expectedRevision: input.expectedRevision,
    credentialId: input.credentialId,
    name: input.name,
    spec: {
      location: input.location,
      imageReference: input.azure.imageReference.trim(),
      vmSize: input.azure.vmSize.trim(),
      networkMode: input.azure.networkMode,
      vnetId: input.azure.networkMode === "existing" ? nullable(input.azure.vnetId) : null,
      subnetId: input.azure.networkMode === "existing" ? nullable(input.azure.subnetId) : null,
      managedVnetCidr: input.azure.networkMode === "managed" ? input.azure.managedVnetCidr.trim() : null,
      managedSubnetCidr: input.azure.networkMode === "managed" ? input.azure.managedSubnetCidr.trim() : null,
      sshUsername: input.azure.sshUsername.trim(),
      operatorName: input.operatorName,
      sshPort: AZURE_SSH_PORT,
      multiplayerPort: input.multiplayerPort,
      osDiskSizeGiB: nullableInteger(input.azure.osDiskSizeGiB),
      usePublicIp: input.usePublicIp,
      sshCidrs: input.sshCidrs,
      operatorCidrs: input.operatorCidrs,
    },
  };
}

function validateDeploymentStep(
  step: number,
  values: {
    readonly provider: CloudProvider;
    readonly credentialId: string;
    readonly name: string;
    readonly operatorName: string;
    readonly sshPort: string;
    readonly multiplayerPort: string;
    readonly sshCidrs: string;
    readonly operatorCidrs: string;
    readonly aws: AwsDeploymentDraft;
    readonly awsOptions: AwsDeploymentOptions | null;
    readonly azure: AzureDeploymentDraft;
    readonly azureOptions: AzureDeploymentOptions | null;
    readonly location: string;
  },
): string | null {
  if (step === 0) {
    if (!values.credentialId) return `Choose a ${providerLabel(values.provider)} credential.`;
    if (!values.name.trim()) return "Enter a deployment name.";
    if (!/^[a-zA-Z0-9._-]{1,128}$/u.test(values.operatorName.trim())) return "Enter an operator name using letters, numbers, dot, dash, or underscore.";
  }
  if (step === 1 && values.provider === "aws") {
    if (!values.awsOptions) return "Load AWS infrastructure options before continuing.";
    const instances = supportedInstanceTypes(values.awsOptions);
    const selectedInstance = instances.find(({ name }) => name === values.aws.instanceType);
    if (!selectedInstance) return "Choose a supported EC2 instance type.";
    const imageId = selectedAwsImageId(values.aws);
    if (!/^ami-[0-9a-f]+$/u.test(imageId)) return "Choose a machine image or enter a valid AMI ID.";
    if (values.aws.imageMode === "catalog" && !compatibleImages(values.awsOptions.images, selectedInstance.architecture).some(({ id }) => id === imageId)) {
      return "Choose an Ubuntu or Amazon Linux image compatible with the instance architecture.";
    }
    if (values.aws.networkMode === "existing") {
      if (!values.awsOptions.vpcs.some(({ id }) => id === values.aws.vpcId)) return "Choose an existing VPC or create a new one.";
      if (!values.awsOptions.subnets.some(({ id, vpcId }) => id === values.aws.subnetId && vpcId === values.aws.vpcId)) {
        return "Choose a subnet in the selected VPC.";
      }
    } else {
      const vpcCidr = parseManagedIpv4Cidr(values.aws.managedVpcCidr);
      const subnetCidr = parseManagedIpv4Cidr(values.aws.managedSubnetCidr);
      if (!vpcCidr || !subnetCidr) {
        return "Enter canonical IPv4 network CIDRs between /16 and /28 for the managed VPC and subnet.";
      }
      if (!managedIpv4CidrContains(vpcCidr, subnetCidr)) {
        return "The managed subnet CIDR must be contained by the managed VPC CIDR.";
      }
    }
    if (values.aws.sshKeyMode === "existing" && !values.awsOptions.keyPairs.some(({ name, isCredentialMatch }) => (
      name === values.aws.existingKeyPairName && isCredentialMatch
    ))) return "Choose an AWS key pair that matches the credential's private key.";
    if (!/^[a-z_][a-z0-9_-]{0,31}$/u.test(values.aws.sshUsername.trim())) {
      return "Enter a valid Linux SSH username for the selected image.";
    }
    if (!validInteger(values.aws.volumeSizeGiB, 8)) return "Root volume must be at least 8 GiB.";
  }
  if (step === 1 && values.provider === "azure") {
    if (!values.azureOptions) return "Load Azure infrastructure options before continuing.";
    if (!validAzureLocation(values.location)) return "Choose an Azure credential with a valid default location.";
    if (!validAzureImageReference(values.azure.imageReference)) {
      return "Enter an Azure image as publisher:offer:sku:version or a full managed-image resource ID.";
    }
    if (!/^[A-Za-z0-9_-]{2,80}$/u.test(values.azure.vmSize.trim())) return "Enter a valid Azure VM size.";
    if (!isAzureSshUsername(values.azure.sshUsername.trim())) {
      return "Enter a valid Linux SSH username for the Azure image.";
    }
    if (values.azure.networkMode === "existing") {
      if (!values.azureOptions.virtualNetworks.some(({ id }) => id === values.azure.vnetId)) {
        return "Choose an existing Azure VNet or create a new one.";
      }
      if (!values.azureOptions.subnets.some(({ id, vnetId }) => id === values.azure.subnetId && vnetId === values.azure.vnetId)) {
        return "Choose a subnet in the selected Azure VNet.";
      }
    } else {
      const vnetCidr = parseManagedIpv4Cidr(values.azure.managedVnetCidr);
      const subnetCidr = parseManagedIpv4Cidr(values.azure.managedSubnetCidr);
      if (!vnetCidr || !subnetCidr) {
        return "Enter canonical IPv4 network CIDRs between /16 and /28 for the managed VNet and subnet.";
      }
      if (!managedIpv4CidrContains(vnetCidr, subnetCidr)) {
        return "The managed subnet CIDR must be contained by the managed VNet CIDR.";
      }
    }
    if (!validInteger(values.azure.osDiskSizeGiB, 30, 4_095)) {
      return "Azure OS disk must be between 30 and 4095 GiB.";
    }
  }
  if (step === 2) {
    if (values.provider === "azure" && Number(values.sshPort) !== AZURE_SSH_PORT) {
      return `Azure deployments require SSH port ${AZURE_SSH_PORT}.`;
    }
    if (!validPort(values.sshPort) || !validPort(values.multiplayerPort) || Number(values.sshPort) === Number(values.multiplayerPort)) return "Enter two different valid TCP ports.";
    const parsedSshCidrs = parseCidrs(values.sshCidrs);
    const parsedOperatorCidrs = parseCidrs(values.operatorCidrs);
    if (!validCidrList(parsedSshCidrs) || !validCidrList(parsedOperatorCidrs)) return "Add at least one valid SSH CIDR and one valid operator CIDR.";
  }
  return null;
}

function validateCredential(values: {
  readonly provider: CloudProvider;
  readonly label: string;
  readonly sshUsername: string;
  readonly defaultRegion: string;
  readonly awsAuthentication: "" | "login" | "profile" | "access-keys";
  readonly awsProfileName: string;
  readonly awsProfiles: readonly AwsCliProfileSummary[];
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly azureAccounts: readonly AzureCliAccountSummary[];
  readonly azureSubscriptionId: string;
  readonly azureTenantId: string;
  readonly defaultLocation: string;
}): string | null {
  if (!values.label.trim()) return "Enter a credential label.";
  if (!values.sshUsername.trim()) return "Enter the Linux SSH username.";
  if (values.provider === "aws") {
    if (!values.awsAuthentication) return "Choose an AWS authentication method.";
    if (!isAwsRegion(values.defaultRegion.trim())) return "Enter a valid AWS region.";
    if (values.awsAuthentication === "profile") {
      if (!values.awsProfileName || !values.awsProfiles.some(({ name }) => name === values.awsProfileName)) {
        return "Choose an available AWS CLI profile.";
      }
    } else if (values.awsAuthentication === "access-keys" && (values.accessKeyId.trim().length < 16 || !values.secretAccessKey)) {
      return "Enter the AWS access key ID and secret access key.";
    }
  } else {
    if (!isAzureSshUsername(values.sshUsername.trim())) {
      return "Enter a valid, non-reserved Azure Linux SSH username.";
    }
    const account = values.azureAccounts.find(({ subscriptionId }) => subscriptionId === values.azureSubscriptionId);
    if (!account || account.tenantId !== values.azureTenantId) return "Choose an available Azure subscription.";
    if (account.cloudName !== "AzureCloud") return "Only AzureCloud subscriptions are currently supported.";
    if (!validAzureLocation(values.defaultLocation)) return "Enter a valid Azure location such as eastus.";
  }
  return null;
}

function parseCidrs(value: string): readonly string[] {
  return [...new Set(value.split(/[\s,]+/u).map((entry) => entry.trim()).filter(Boolean))];
}

function validCidrList(cidrs: readonly string[]): boolean {
  return cidrs.length > 0 && cidrs.length <= 32 && cidrs.every((cidr) => {
    const match = /^(.+)\/(\d{1,3})$/u.exec(cidr);
    if (!match) return false;
    const prefix = Number(match[2]);
    const address = match[1] ?? "";
    if (address.includes(":")) return prefix > 0 && prefix <= 128 && validIpv6Address(address);
    const octets = address.split(".");
    return prefix > 0 && prefix <= 32 && octets.length === 4 && octets.every((octet) => /^\d{1,3}$/u.test(octet) && Number(octet) <= 255 && String(Number(octet)) === octet);
  });
}

function validIpv6Address(value: string): boolean {
  if (!value.includes(":") || value.includes("%") || !/^[0-9a-f:.]+$/iu.test(value)) return false;
  const compressed = value.split("::");
  if (compressed.length > 2) return false;
  const countGroups = (part: string, allowIpv4Tail: boolean): number | null => {
    if (part === "") return 0;
    const groups = part.split(":");
    let count = 0;
    for (const [index, group] of groups.entries()) {
      if (group === "") return null;
      if (group.includes(".")) {
        if (!allowIpv4Tail || index !== groups.length - 1 || !validIpv4Address(group)) return null;
        count += 2;
      } else {
        if (!/^[0-9a-f]{1,4}$/iu.test(group)) return null;
        count += 1;
      }
    }
    return count;
  };
  const left = countGroups(compressed[0] ?? "", compressed.length === 1);
  const right = countGroups(compressed[1] ?? "", true);
  if (left === null || right === null) return false;
  return compressed.length === 2 ? left + right < 8 : left + right === 8;
}

function validIpv4Address(value: string): boolean {
  const octets = value.split(".");
  return octets.length === 4 && octets.every((octet) =>
    /^\d{1,3}$/u.test(octet) && Number(octet) <= 255 && String(Number(octet)) === octet);
}

interface ManagedIpv4Cidr {
  readonly address: number;
  readonly prefix: number;
}

function parseManagedIpv4Cidr(value: string): ManagedIpv4Cidr | null {
  const match = /^([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)\/(\d{1,2})$/u.exec(value.trim());
  if (!match || !validIpv4Address(match[1] ?? "")) return null;
  const prefix = Number(match[2]);
  if (!Number.isInteger(prefix) || prefix < 16 || prefix > 28) return null;
  const address = (match[1] ?? "").split(".").reduce(
    (result, octet) => ((result << 8) | Number(octet)) >>> 0,
    0,
  );
  const mask = (0xffff_ffff << (32 - prefix)) >>> 0;
  return (address & mask) === address ? { address, prefix } : null;
}

function managedIpv4CidrContains(parent: ManagedIpv4Cidr, child: ManagedIpv4Cidr): boolean {
  const mask = (0xffff_ffff << (32 - parent.prefix)) >>> 0;
  return child.prefix >= parent.prefix && (parent.address & mask) === (child.address & mask);
}

function validAzureLocation(value: string): boolean {
  return /^[a-z0-9]{2,64}$/u.test(value.trim());
}

function validAzureImageReference(value: string): boolean {
  const trimmed = value.trim();
  if (/^\/subscriptions\/[^/]+\/resourceGroups\/[^/]+\/providers\/Microsoft\.Compute\/images\/[^/]+$/iu.test(trimmed)) {
    return trimmed.length <= 2_048;
  }
  const parts = trimmed.split(":");
  return parts.length === 4 && parts.every((part) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(part));
}

function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function nullableInteger(value: string): number | null {
  const trimmed = value.trim();
  return trimmed ? Number(trimmed) : null;
}

function validInteger(value: string, minimum: number, maximum = Number.MAX_SAFE_INTEGER): boolean {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum;
}

function validPort(value: string): boolean {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65_535;
}

function validOperatorPort(value: string): boolean {
  return /^(?:[1-9]\d{0,4})$/u.test(value) && Number(value) <= 65_535;
}

function isCloudOperatorPermission(value: string): value is CloudOperatorPermission {
  return value === "all" || value === "builder" || value === "crackstation";
}

function operatorPermissionDescription(permissions: CloudOperatorPermission): string {
  switch (permissions) {
    case "all": return "Full access to every Sliver gRPC API.";
    case "builder": return "Restricted to remote builder RPCs.";
    case "crackstation": return "Restricted to crackstation RPCs.";
  }
}

function operatorPermissionAccessLabel(permissions: CloudOperatorPermission): string {
  switch (permissions) {
    case "all": return "full access";
    case "builder": return "remote builder access";
    case "crackstation": return "crackstation access";
  }
}

function firstCredentialId(credentials: readonly CloudCredentialSummary[], provider: CloudProvider): string {
  return credentials.find((credential) => credential.provider === provider)?.id ?? "";
}

function preferredAwsProfile(profiles: readonly AwsCliProfileSummary[]): AwsCliProfileSummary | undefined {
  return profiles.find(({ name }) => name === "default") ?? profiles[0];
}

function preferredAzureAccount(accounts: readonly AzureCliAccountSummary[]): AzureCliAccountSummary | undefined {
  return accounts.find(({ isDefault }) => isDefault) ?? accounts[0];
}

function awsRegion(credential: CloudCredentialSummary | undefined): string {
  return credential?.provider === "aws" ? credential.defaultRegion : "";
}

function azureLocation(credential: CloudCredentialSummary | undefined): string {
  return credential?.provider === "azure" ? credential.defaultLocation : "";
}

function providerLabel(provider: CloudProvider): string {
  return provider === "aws" ? "AWS EC2" : "Microsoft Azure";
}

function providerIcon(provider: CloudProvider) {
  return provider === "aws" ? faAmazon : faMicrosoft;
}

function runtimeId(deployment: CloudDeploymentRecord): string {
  if (deployment.provider === "aws") return deployment.runtime.instanceId ?? "Pending";
  return deployment.runtime.vmName ?? deployment.runtime.vmId ?? "Pending";
}

function statusColor(status: CloudDeploymentStatus): "default" | "success" | "warning" | "danger" {
  if (status === "running") return "success";
  if (status === "failed") return "danger";
  if (status === "provisioning" || status === "deleting") return "warning";
  return "default";
}

function phaseProgress(phase: CloudDeploymentRecord["phase"]): number {
  const phases: readonly CloudDeploymentRecord["phase"][] = [
    "validating",
    "creating-instance",
    "configuring-firewall",
    "starting-instance",
    "waiting-instance-status",
    "waiting-system-status",
    "finalizing-network",
    "installing-sliver",
    "configuring-daemon",
    "creating-operator",
    "copying-operator-config",
    "ready",
  ];
  if (phase === "deleting") return 50;
  if (phase === "failed" || phase === "stopped") return 100;
  const index = phases.indexOf(phase);
  return index < 0 ? 0 : Math.round(((index + 1) / phases.length) * 100);
}

function phaseLabel(phase: CloudDeploymentRecord["phase"]): string {
  const labels: Record<CloudDeploymentRecord["phase"], string> = {
    validating: "Validating provider access",
    "creating-instance": "Creating compute instance",
    "configuring-firewall": "Configuring firewall",
    "starting-instance": "Starting instance",
    "waiting-instance-status": "Waiting for compute health checks",
    "waiting-system-status": "Waiting for platform health checks",
    "finalizing-network": "Finalizing instance networking",
    "installing-sliver": "Installing Sliver",
    "configuring-daemon": "Configuring Linux daemon",
    "creating-operator": "Creating operator profile",
    "copying-operator-config": "Copying operator config",
    "installing-gpu-driver": "Installing GPU driver",
    "installing-crackstation": "Installing Crackstation",
    "connecting-crackstation": "Connecting Crackstation",
    "creating-load-balancer": "Creating load balancer",
    "configuring-target-group": "Configuring target group",
    "configuring-dns": "Configuring Route 53 alias",
    "starting-listener": "Starting HTTP listener",
    "waiting-target-health": "Waiting for target health",
    ready: "Ready",
    stopped: "Stopped",
    failed: "Failed",
    deleting: "Terminating verified assets",
  };
  return labels[phase];
}

function titleCase(value: string): string {
  return value.split("-").map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`).join(" ");
}

function feedbackToneClass(tone: FeedbackTone): string {
  if (tone === "danger") return "bg-danger-soft text-danger-soft-foreground";
  if (tone === "warning") return "bg-warning-soft text-warning-soft-foreground";
  if (tone === "success") return "bg-success-soft text-success-soft-foreground";
  return "bg-accent-soft text-accent-soft-foreground";
}

function scrubCredentialInput(input: CreateCloudCredentialInput): void {
  const mutable = input as unknown as Record<string, unknown>;
  for (const key of ["accessKeyId", "secretAccessKey", "sessionToken", "sshPassphrase", "sshPrivateKeyToken", "loginToken"]) {
    if (Object.hasOwn(mutable, key)) mutable[key] = null;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  const displayedLanguage = document.documentElement.lang;
  return cloudDeploymentTailText(isApplicationLanguage(displayedLanguage) ? displayedLanguage : "en", "Cloud Deployment encountered an unexpected error.");
}

function hasDeploymentSshHost(deployment: CloudDeploymentRecord): boolean {
  const host = deployment.provider === "azure"
    ? deployment.spec.usePublicIp
      ? deployment.runtime.publicIpAddress
      : deployment.runtime.privateIpAddress
    : deployment.remoteHost ?? deployment.runtime.publicIpAddress ?? deployment.runtime.privateIpAddress;
  return Boolean(host?.trim());
}

function hasStableDeploymentRuntime(deployment: CloudDeploymentRecord): boolean {
  const state = deployment.runtime.instanceState;
  if (deployment.status === "running") return state === "running";
  return deployment.status === "stopped" && (state === "stopped" || (deployment.provider === "azure" && state === "deallocated"));
}

function deploymentStatusLabel(deployment: CloudDeploymentRecord): string {
  if (deployment.status === "deleting") return "Terminating";
  if ((deployment.status === "running" || deployment.status === "stopped") && !hasStableDeploymentRuntime(deployment)) {
    return titleCase(deployment.runtime.instanceState ?? "unknown");
  }
  return titleCase(deployment.status);
}

function deploymentSshUnavailableReason(
  deployment: CloudDeploymentRecord,
  hasSshCredential: boolean,
): string | undefined {
  if ((deployment.status === "running" || deployment.status === "stopped") && !hasStableDeploymentRuntime(deployment)) {
    return "Wait until the provider confirms this server is running before opening SSH.";
  }
  if (deployment.status === "stopped") return "Start this server before opening SSH.";
  if (deployment.status === "provisioning") return "This server is still being provisioned.";
  if (deployment.status === "deleting") return "This server is being terminated.";
  if (deployment.status === "failed") return "Resolve this server's deployment error before opening SSH.";
  if (!hasSshCredential) return "No stored SSH private key is available for this server.";
  if (!hasDeploymentSshHost(deployment)) return "This server does not have an SSH address yet.";
  return undefined;
}

function deploymentOperatorUnavailableReason(
  deployment: CloudDeploymentRecord,
  hasSshCredential: boolean,
): string | undefined {
  if ((deployment.status === "running" || deployment.status === "stopped") && !hasStableDeploymentRuntime(deployment)) {
    return "Wait until the provider confirms this server is running before adding an operator.";
  }
  if (deployment.status === "stopped") return "Start this server before adding an operator.";
  if (deployment.status === "provisioning") return "Wait for provisioning to finish before adding an operator.";
  if (deployment.status === "deleting") return "This server is being terminated; operators cannot be added.";
  if (deployment.status === "failed") return "Resolve this server's deployment error before adding an operator.";
  if (!hasSshCredential) return "No stored SSH private key is available for operator creation.";
  if (!hasDeploymentSshHost(deployment)) return "This server does not have an SSH address for operator creation.";
  return undefined;
}

function safeSshErrorMessage(error: unknown, fallback: string): string {
  const source = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  let printable = "";
  for (const character of source) {
    const codePoint = character.codePointAt(0) ?? 0;
    printable += codePoint < 32 || codePoint === 127 ? " " : character;
  }
  const normalized = printable.replace(/\s+/gu, " ").trim();
  return normalized ? normalized.slice(0, 512) : fallback;
}
