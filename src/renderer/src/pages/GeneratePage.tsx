import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, Checkbox, Chip, Spinner, toast } from "../eva/controls";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faAndroid,
  faApple,
  faAppStoreIos,
  faFreebsd,
  faJs,
  faLinux,
  faWindows,
} from "@fortawesome/free-brands-svg-icons";
import {
  faArrowRight,
  faArrowRotateLeft,
  faBan,
  faBolt,
  faBoxArchive,
  faCarrot,
  faChevronRight,
  faCircleExclamation,
  faCircleNotch,
  faCircleXmark,
  faCode,
  faCodeBranch,
  faCopy,
  faCube,
  faDesktop,
  faDice,
  faDownload,
  faDragon,
  faEraser,
  faFileCode,
  faFishFins,
  faFlag,
  faFloppyDisk,
  faGaugeHigh,
  faGaugeSimple,
  faGear,
  faGears,
  faGlobe,
  faListOl,
  faMicrochip,
  faPlus,
  faPuzzlePiece,
  faSatelliteDish,
  faServer,
  faShieldHalved,
  faShuffle,
  faSun,
  faTerminal,
} from "@fortawesome/free-solid-svg-icons";
import type {
  ArtifactFormat,
  CompilerTargetSummary,
  GenerateInput,
  SliverSnapshot,
} from "../../../shared/contracts";
import {
  AreaField,
  DateTimePickerField,
  Field,
  SelectField,
  SwitchRow,
  type SelectFieldOption,
} from "../components/FormControls";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ListenerEndpointSelector } from "../components/ListenerEndpointSelector";
import { cloneGenerateInput, defaultGenerateInput } from "../../../shared/generate-defaults";
import {
  firstGenerateInputError,
  validateGenerateInput,
  type GenerateInputErrors,
} from "../../../shared/generate-validation";
import { appendListenerEndpoint } from "./generate-listener-endpoint";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { GENERATE_COPY, type GenerateCopy } from "../i18n/generate-copy";
import { formatMessage } from "../i18n/messages";

interface GeneratePageProps {
  snapshot: SliverSnapshot;
}

const operatingSystemIcons: Record<string, IconDefinition> = {
  aix: faServer,
  android: faAndroid,
  darwin: faApple,
  dragonfly: faDragon,
  freebsd: faFreebsd,
  illumos: faSun,
  ios: faAppStoreIos,
  js: faJs,
  linux: faLinux,
  netbsd: faFlag,
  openbsd: faFishFins,
  plan9: faCarrot,
  solaris: faSun,
  wasip1: faCube,
  windows: faWindows,
};

const operatingSystemLabels: Record<string, string> = {
  aix: "AIX",
  android: "Android",
  windows: "Windows",
  darwin: "macOS",
  dragonfly: "DragonFly BSD",
  freebsd: "FreeBSD",
  illumos: "illumos",
  ios: "iOS",
  js: "JavaScript",
  linux: "Linux",
  netbsd: "NetBSD",
  openbsd: "OpenBSD",
  plan9: "Plan 9",
  solaris: "Solaris",
  wasip1: "WebAssembly (WASI)",
};

const operatingSystemPriority = ["windows", "linux", "darwin"] as const;

const formatPriority = [
  "executable",
  "service",
  "shared",
  "shellcode",
  "archive",
] as const satisfies readonly ArtifactFormat[];

function implantTypeOptions(copy: GenerateCopy): readonly SelectFieldOption<GenerateInput["implantType"]>[] {
  return [
    { value: "session", label: copy.interactiveSession, icon: faTerminal },
    { value: "beacon", label: copy.asynchronousBeacon, icon: faSatelliteDish },
  ];
}

function connectionStrategyOptions(copy: GenerateCopy): readonly SelectFieldOption<GenerateInput["connectionStrategy"]>[] {
  return [
    { value: "", label: copy.sequential, icon: faListOl },
    { value: "s", label: copy.randomStart, icon: faShuffle },
    { value: "r", label: copy.random, icon: faDice },
    { value: "rd", label: copy.randomDomain, icon: faGlobe },
  ];
}

const ONE_TO_THREE_VALUES = {
  "1": 1,
  "2": 2,
  "3": 3,
} as const;

const ONE_TO_TWO_VALUES = {
  "1": 1,
  "2": 2,
} as const;

type OneToThreeSelection = keyof typeof ONE_TO_THREE_VALUES;
type OneToTwoSelection = keyof typeof ONE_TO_TWO_VALUES;

function entropyOptions(copy: GenerateCopy): readonly SelectFieldOption<OneToThreeSelection>[] {
  return [
    { value: "1", label: copy.none, icon: faBan },
    { value: "2", label: copy.low, icon: faGaugeSimple },
    { value: "3", label: copy.high, icon: faGaugeHigh },
  ];
}

function exitBehaviorOptions(copy: GenerateCopy): readonly SelectFieldOption<OneToThreeSelection>[] {
  return [
    { value: "1", label: copy.thread, icon: faCodeBranch },
    { value: "2", label: copy.process, icon: faGear },
    { value: "3", label: "SEH", icon: faShieldHalved },
  ];
}

function bypassOptions(copy: GenerateCopy): readonly SelectFieldOption<OneToThreeSelection>[] {
  return [
    { value: "1", label: copy.none, icon: faBan },
    { value: "2", label: copy.abortOnFailure, icon: faCircleXmark },
    { value: "3", label: copy.continueOnFailure, icon: faArrowRight },
  ];
}

function headerOptions(copy: GenerateCopy): readonly SelectFieldOption<OneToTwoSelection>[] {
  return [
    { value: "1", label: copy.overwrite, icon: faEraser },
    { value: "2", label: copy.copy, icon: faCopy },
  ];
}

const formatIcons: Record<ArtifactFormat, IconDefinition> = {
  executable: faFileCode,
  service: faGears,
  shared: faPuzzlePiece,
  shellcode: faCode,
  archive: faBoxArchive,
};

function operatingSystemOption(os: string): SelectFieldOption {
  return {
    value: os,
    label: operatingSystemLabels[os] ?? os,
    icon: operatingSystemIcons[os] ?? faDesktop,
  };
}

function architectureOption(arch: string): SelectFieldOption {
  const normalized = arch.toLowerCase();
  return {
    value: arch,
    label:
      normalized === "386"
        ? "x86 (386)"
        : normalized === "wasm"
          ? "WebAssembly"
          : arch.toUpperCase(),
    icon: normalized.includes("arm") || normalized.includes("riscv") ? faMicrochip : faDesktop,
  };
}

function formatOption(format: ArtifactFormat, copy: GenerateCopy): SelectFieldOption<ArtifactFormat> {
  const labels: Record<ArtifactFormat, string> = {
    executable: copy.executable,
    service: copy.service,
    shared: copy.shared,
    shellcode: copy.shellcode,
    archive: copy.archive,
  };
  return { value: format, label: labels[format], icon: formatIcons[format] };
}

function prioritizedUnique<Value extends string>(
  values: readonly Value[],
  priority: readonly string[] = [],
): Value[] {
  return [...new Set(values)].sort((left, right) => {
    const leftPriority = priority.indexOf(left);
    const rightPriority = priority.indexOf(right);
    if (leftPriority >= 0 || rightPriority >= 0) {
      if (leftPriority < 0) return 1;
      if (rightPriority < 0) return -1;
      return leftPriority - rightPriority;
    }
    return left.localeCompare(right);
  });
}

function preferredArchitecture(
  os: string,
  targets: readonly CompilerTargetSummary[],
): string | undefined {
  const priority = os === "darwin" ? ["arm64", "amd64"] : ["amd64", "arm64", "386"];
  return prioritizedUnique(
    targets.filter((target) => target.os === os).map((target) => target.arch),
    priority,
  )[0];
}

function preferredFormat(
  os: string,
  arch: string,
  targets: readonly CompilerTargetSummary[],
): ArtifactFormat | undefined {
  return prioritizedUnique(
    targets
      .filter((target) => target.os === os && target.arch === arch)
      .map((target) => target.format),
    formatPriority,
  )[0];
}

function normalizeGenerateTarget(
  input: GenerateInput,
  targets: readonly CompilerTargetSummary[],
): GenerateInput {
  if (
    targets.some(
      (target) =>
        target.os === input.os && target.arch === input.arch && target.format === input.format,
    )
  ) {
    return input;
  }

  const operatingSystems = prioritizedUnique(
    targets.map((target) => target.os),
    operatingSystemPriority,
  );
  const os = targets.some((target) => target.os === input.os)
    ? input.os
    : targets.some((target) => target.os === defaultGenerateInput.os)
      ? defaultGenerateInput.os
      : operatingSystems[0];
  if (!os) return input;

  const arch = targets.some((target) => target.os === os && target.arch === input.arch)
    ? input.arch
    : preferredArchitecture(os, targets);
  if (!arch) return input;

  const format = preferredFormat(os, arch, targets);
  return format ? { ...input, os, arch, format } : input;
}

type KeysWithValue<T, Value> = {
  [Key in keyof T]-?: T[Key] extends Value ? Key : never;
}[keyof T];

type NumericGenerateInputKey = KeysWithValue<GenerateInput, number>;

export function parseNumberInput(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function oneToThreeSelection(value: 1 | 2 | 3): OneToThreeSelection {
  if (value === 1) return "1";
  if (value === 2) return "2";
  return "3";
}

function oneToTwoSelection(value: 1 | 2): OneToTwoSelection {
  return value === 1 ? "1" : "2";
}

export function GeneratePage({ snapshot }: GeneratePageProps) {
  const copy = useLocalizedCopy(GENERATE_COPY);
  const language = useApplicationLanguage();
  const number = new Intl.NumberFormat(language);
  const [form, setForm] = useState<GenerateInput>(() => cloneGenerateInput(defaultGenerateInput));
  const c2Modified = useRef(false);
  const [profileName, setProfileName] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [isListenerSelectorOpen, setIsListenerSelectorOpen] = useState(false);
  const [showAllPlatforms, setShowAllPlatforms] = useState(false);

  const compilerDomain = snapshot.domains.compiler;
  const commonTargets = useMemo(
    () => compilerDomain.items.filter((target) => target.supported),
    [compilerDomain.items],
  );
  const targets = showAllPlatforms ? compilerDomain.items : commonTargets;
  const compilerReady = compilerDomain.status === "ready" && targets.length > 0;
  const hasExtendedTargets = compilerDomain.items.some((target) => !target.supported);
  const profileInventory = snapshot.domains.profiles;
  const profileInventoryAuthoritative =
    (profileInventory.status === "ready" || profileInventory.status === "empty") &&
    !profileInventory.page.truncated;

  useEffect(() => {
    if (targets.length === 0) return;
    setForm((current) => normalizeGenerateTarget(current, targets));
  }, [targets]);

  const operatingSystems = prioritizedUnique(
    targets.map((target) => target.os),
    operatingSystemPriority,
  );
  const architectures = prioritizedUnique(
    targets.filter((target) => target.os === form.os).map((target) => target.arch),
    form.os === "darwin" ? ["arm64", "amd64"] : ["amd64", "arm64", "386"],
  );
  const formats = prioritizedUnique(
    targets
      .filter((target) => target.os === form.os && target.arch === form.arch)
      .map((target) => target.format),
    formatPriority,
  );
  const selectedTarget = targets.find(
    (target) =>
      target.os === form.os && target.arch === form.arch && target.format === form.format,
  );
  const formErrors = useMemo(() => {
    const rawErrors = validateGenerateInput(form);
    const errors = Object.fromEntries(Object.entries(rawErrors).map(([key, message]) => [key, localizeGenerateError(message, copy)])) as GenerateInputErrors;
    const targetSupported = targets.some(
      (target) =>
        target.os === form.os && target.arch === form.arch && target.format === form.format,
    );
    if (compilerReady && !targetSupported) {
      errors.target = copy.targetNotAdvertised;
    }
    return errors;
  }, [compilerReady, copy, form, targets]);
  const formValidationError = firstGenerateInputError(formErrors);
  const formIsValid = formValidationError === undefined;
  const hardeningErrorCount = [
    formErrors.maxConnectionErrors,
    formErrors.exports,
    formErrors.wgKeyExchangePort,
    formErrors.wgTcpCommsPort,
  ].filter(Boolean).length;

  function update<K extends keyof GenerateInput>(key: K, value: GenerateInput[K]) {
    if (key === "c2") c2Modified.current = true;
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateNumber(key: NumericGenerateInputKey, value: string) {
    const parsed = parseNumberInput(value);
    if (parsed === undefined) return;
    setForm((current) => ({ ...current, [key]: parsed }));
  }

  function updateShellcode<K extends keyof GenerateInput["shellcode"]>(
    key: K,
    value: GenerateInput["shellcode"][K],
  ) {
    setForm((current) => ({
      ...current,
      shellcode: { ...current.shellcode, [key]: value },
    }));
  }

  function addListenerEndpoint(endpoint: string) {
    const preserveExisting = c2Modified.current;
    c2Modified.current = true;
    setForm((current) => {
      const result = appendListenerEndpoint(preserveExisting ? current.c2 : "", endpoint, current.os);
      return result.added ? { ...current, c2: result.value } : current;
    });
  }

  function resetForm() {
    const next = cloneGenerateInput(defaultGenerateInput);
    c2Modified.current = false;
    setForm(normalizeGenerateTarget(next, targets));
  }

  function changeOperatingSystem(os: string) {
    const nextArch = preferredArchitecture(os, targets);
    if (!nextArch) return;
    const nextFormat = preferredFormat(os, nextArch, targets);
    if (!nextFormat) return;
    setForm((current) => ({ ...current, os, arch: nextArch, format: nextFormat }));
  }

  function changeArchitecture(arch: string) {
    const nextFormat = preferredFormat(form.os, arch, targets);
    if (!nextFormat) return;
    setForm((current) => ({ ...current, arch, format: nextFormat }));
  }

  async function generate() {
    if (!compilerReady) {
      toast.danger(copy.generationUnavailable, {
        description: copy.waitForTargets,
      });
      return;
    }
    if (!formIsValid) {
      toast.danger(copy.invalidGeneration, {
        description: formValidationError ?? copy.fixBeforeGenerating,
      });
      return;
    }
    setIsGenerating(true);
    try {
      const result = await window.sliver.generate(form);
      if (!result.ok || !result.value) {
        toast.danger(copy.generationFailed, { description: result.error ?? copy.serverRejected });
        return;
      }
      if (result.value.saved) {
        toast.success(copy.artifactGenerated, {
          description: `${result.value.fileName} · ${formatBytes(result.value.size)}`,
        });
      } else {
        toast.info(copy.artifactGenerated, { description: copy.saveCancelled });
      }
    } finally {
      setIsGenerating(false);
    }
  }

  async function saveProfile(overwrite: boolean) {
    if (!compilerReady) {
      toast.danger(copy.profileUnavailable, {
        description: copy.targetRequiredForProfile,
      });
      return;
    }
    if (!formIsValid) {
      toast.danger(copy.invalidProfile, {
        description: formValidationError ?? copy.fixBeforeSaving,
      });
      return;
    }
    const trimmed = profileName.trim();
    if (!trimmed) {
      toast.warning(copy.profileNameRequired, { description: copy.nameProfile });
      return;
    }
    setIsSaving(true);
    try {
      const result = await window.sliver.saveProfile({ profileName: trimmed, config: form, overwrite });
      if (!result.ok) {
        toast.danger(copy.saveProfileFailed, { description: result.error });
        return;
      }
      toast.success(copy.profileSaved, { description: formatMessage(copy.profileReady, { name: trimmed }) });
    } finally {
      setIsSaving(false);
    }
  }

  function requestProfileSave() {
    if (!profileInventoryAuthoritative) {
      toast.danger(copy.profileInventoryIncomplete, {
        description: copy.waitProfileInventory,
      });
      return;
    }
    const exists = snapshot.profiles.some((profile) => profile.name === profileName.trim());
    if (exists) {
      setConfirmOverwrite(true);
    } else {
      void saveProfile(false);
    }
  }

  return (
    <div className="generate-page">
      <fieldset
        aria-busy={isGenerating}
        aria-label={copy.configuration}
        className="contents"
        disabled={isGenerating}
      >
      <div className="generate-page__content">
        <div className="page-stack">
          <section className="page-heading">
            <div>
              <div className="eyebrow"><FontAwesomeIcon icon={faBolt} /> {copy.buildPipeline}</div>
              <h1>{copy.generateImplant}</h1>
              <p>{copy.pageDescription}</p>
            </div>
            <Chip size="sm" variant="soft" color="accent">
              {formatMessage(copy.compilerTargets, { count: number.format(targets.length) })}
            </Chip>
          </section>

          {!compilerReady ? (
            <div
              className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
                compilerDomain.status === "error" || compilerDomain.status === "unsupported"
                  ? "border-danger/25 bg-danger-soft text-danger-soft-foreground"
                  : "border-warning/25 bg-warning-soft text-warning-soft-foreground"
              }`}
              role={compilerDomain.status === "error" || compilerDomain.status === "unsupported" ? "alert" : "status"}
            >
              <FontAwesomeIcon
                aria-hidden
                icon={compilerDomain.status === "loading" ? faCircleNotch : faCircleExclamation}
                className={`mt-0.5 size-4 shrink-0 ${compilerDomain.status === "loading" ? "animate-spin" : ""}`}
              />
              <div>
                <p className="font-medium">{compilerStatusTitle(compilerDomain.status, targets.length, copy)}</p>
                <p className="mt-0.5 text-xs opacity-80">
                  {compilerDomain.error ?? compilerStatusDescription(compilerDomain.status, targets.length, copy)}
                </p>
              </div>
            </div>
          ) : null}

      <Card variant="secondary">
        <Card.Header className="flex-row items-center gap-3">
          <span aria-hidden="true" className="section-icon"><FontAwesomeIcon icon={faCode} /></span>
          <div className="min-w-0 flex-1">
            <Card.Title>{copy.artifact}</Card.Title>
            <Card.Description>{copy.artifactDescription}</Card.Description>
          </div>
        </Card.Header>
        <Card.Content className="form-grid">
          <Field
            label={copy.buildName}
            value={form.name}
            onChange={(value) => update("name", value.toLowerCase())}
            placeholder={copy.randomIfBlank}
            description={copy.nameDescription}
            error={formErrors.name}
          />
          <SelectField
            label={copy.implantType}
            value={form.implantType}
            onChange={(value) => update("implantType", value)}
            options={implantTypeOptions(copy)}
          />
          <div className="col-span-full flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">
              {copy.commonTargets}
            </p>
            <Checkbox
              aria-label={copy.allPlatforms}
              isDisabled={compilerDomain.status !== "ready" || !hasExtendedTargets}
              isSelected={showAllPlatforms}
              variant="secondary"
              onChange={setShowAllPlatforms}
            >
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                {copy.allPlatforms}
              </Checkbox.Content>
            </Checkbox>
          </div>
          <SelectField
            label={copy.operatingSystem}
            value={form.os}
            onChange={changeOperatingSystem}
            options={operatingSystems.map(operatingSystemOption)}
            disabled={!compilerReady}
            error={formErrors.os}
          />
          <SelectField
            label={copy.architecture}
            value={form.arch}
            onChange={changeArchitecture}
            options={architectures.map(architectureOption)}
            disabled={!compilerReady}
            error={formErrors.arch}
          />
          <SelectField
            label={copy.outputFormat}
            value={form.format}
            onChange={(value) => update("format", value)}
            options={formats.map((format) => formatOption(format, copy))}
            disabled={!compilerReady}
            error={formErrors.format ?? formErrors.target}
          />
          <Field
            label={copy.template}
            value={form.templateName}
            onChange={(value) => update("templateName", value)}
            placeholder="sliver"
          />
          {selectedTarget && !selectedTarget.supported ? (
            <div
              className="col-span-full flex items-start gap-2 rounded-xl border border-warning/25 bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground"
              role="status"
            >
              <FontAwesomeIcon aria-hidden icon={faCircleExclamation} className="mt-0.5 size-3.5 shrink-0" />
              {copy.extendedTarget}
            </div>
          ) : null}
        </Card.Content>
      </Card>

      <Card variant="secondary">
        <Card.Header className="flex-row items-center gap-3">
          <span aria-hidden="true" className="section-icon"><FontAwesomeIcon icon={faGlobe} /></span>
          <div className="min-w-0 flex-1">
            <Card.Title>{copy.commandControl}</Card.Title>
            <Card.Description>{copy.c2Description}</Card.Description>
          </div>
        </Card.Header>
        <Card.Content className="space-y-6">
          <AreaField
            label={copy.c2Endpoints}
            value={form.c2}
            onChange={(value) => update("c2", value)}
            placeholder={"mtls://team.example:8888\nhttps://fallback.example"}
            description={copy.c2FieldDescription}
            error={formErrors.c2}
            mono
            required
            action={
              <Button
                aria-haspopup="dialog"
                size="sm"
                variant="secondary"
                onPress={() => setIsListenerSelectorOpen(true)}
              >
                <FontAwesomeIcon aria-hidden icon={faPlus} className="size-3" />
                {copy.addListener}
              </Button>
            }
          />
          <div className="form-grid form-grid--three">
            <SelectField
              label={copy.connectionStrategy}
              value={form.connectionStrategy}
              onChange={(value) => update("connectionStrategy", value)}
              description={copy.sequentialDefault}
              options={connectionStrategyOptions(copy)}
            />
            <Field
              label={copy.reconnectDelay}
              type="number"
              min={0}
              value={String(form.reconnectSeconds)}
              onChange={(value) => updateNumber("reconnectSeconds", value)}
              error={formErrors.reconnectSeconds}
            />
            <Field
              label={copy.pollTimeout}
              type="number"
              min={0}
              value={String(form.pollTimeoutSeconds)}
              onChange={(value) => updateNumber("pollTimeoutSeconds", value)}
              error={formErrors.pollTimeoutSeconds}
            />
          </div>
          {form.implantType === "beacon" ? (
            <div className="form-grid">
              <Field
                label={copy.beaconInterval}
                type="number"
                min={5}
                value={String(form.beaconIntervalSeconds)}
                onChange={(value) => updateNumber("beaconIntervalSeconds", value)}
                error={formErrors.beaconIntervalSeconds}
              />
              <Field
                label={copy.beaconJitter}
                type="number"
                min={0}
                value={String(form.beaconJitterSeconds)}
                onChange={(value) => updateNumber("beaconJitterSeconds", value)}
                error={formErrors.beaconJitterSeconds}
              />
            </div>
          ) : null}
        </Card.Content>
      </Card>

      <details className="advanced-section">
        <summary>
          <span>
            <FontAwesomeIcon icon={faShieldHalved} /> {copy.buildHardening}
            {hardeningErrorCount > 0 ? (
              <span className="ml-2 text-xs font-medium text-danger">
                {formatMessage(hardeningErrorCount === 1 ? copy.invalidField : copy.invalidFields, { count: number.format(hardeningErrorCount) })}
              </span>
            ) : null}
          </span>
          <FontAwesomeIcon icon={faChevronRight} className="advanced-chevron" />
        </summary>
        <div className="advanced-content grid gap-x-8 gap-y-4 md:grid-cols-2">
          <SwitchRow label={copy.obfuscateSymbols} description={copy.obfuscateDescription} selected={form.obfuscateSymbols} onChange={(value) => update("obfuscateSymbols", value)} />
          <SwitchRow label={copy.pureGo} description={copy.pureGoDescription} selected={form.netGo} onChange={(value) => update("netGo", value)} />
          <SwitchRow label={copy.evasion} description={copy.evasionDescription} selected={form.evasion} onChange={(value) => update("evasion", value)} />
          <SwitchRow label={copy.debugBuild} description={copy.debugDescription} selected={form.debug} onChange={(value) => update("debug", value)} />
          <SwitchRow label={copy.runAtLoad} description={copy.runAtLoadDescription} selected={form.runAtLoad} onChange={(value) => update("runAtLoad", value)} disabled={form.format !== "shared"} />
          <Field label={copy.maxConnectionErrors} type="number" min={0} value={String(form.maxConnectionErrors)} onChange={(value) => updateNumber("maxConnectionErrors", value)} error={formErrors.maxConnectionErrors} />
          <Field label={copy.exportedSymbols} value={form.exports} onChange={(value) => update("exports", value)} placeholder="SymbolOne, SymbolTwo" description={copy.exportsDescription} error={formErrors.exports} />
          <Field label={copy.httpC2Profile} value={form.httpC2Profile} onChange={(value) => update("httpC2Profile", value)} placeholder="default" />
          <AreaField label={copy.canaryDomains} value={form.canaryDomains} onChange={(value) => update("canaryDomains", value)} placeholder="example.net" description={copy.canaryDescription} rows={3} />
          <div className="form-grid self-start">
            <Field label={copy.wireguardPeerIp} value={form.wgPeerTunIp} onChange={(value) => update("wgPeerTunIp", value)} placeholder={copy.assignedAutomatically} />
            <Field label={copy.wgKeyPort} type="number" min={1} max={65535} value={String(form.wgKeyExchangePort)} onChange={(value) => updateNumber("wgKeyExchangePort", value)} error={formErrors.wgKeyExchangePort} />
            <Field label={copy.wgTcpPort} type="number" min={1} max={65535} value={String(form.wgTcpCommsPort)} onChange={(value) => updateNumber("wgTcpCommsPort", value)} error={formErrors.wgTcpCommsPort} />
          </div>
        </div>
      </details>

      <details className="advanced-section">
        <summary>
          <span><FontAwesomeIcon icon={faShieldHalved} /> {copy.executionLimits}</span>
          <FontAwesomeIcon icon={faChevronRight} className="advanced-chevron" />
        </summary>
        <div className="advanced-content">
          <SwitchRow label={copy.requireDomain} description={copy.requireDomainDescription} selected={form.limitDomainJoined} onChange={(value) => update("limitDomainJoined", value)} />
          <div className="form-grid mt-5">
            <DateTimePickerField
              label={copy.notAfter}
              value={form.limitDatetime}
              onChange={(value) => update("limitDatetime", value)}
              disabled={isGenerating}
            />
            <Field label={copy.hostname} value={form.limitHostname} onChange={(value) => update("limitHostname", value)} />
            <Field label={copy.username} value={form.limitUsername} onChange={(value) => update("limitUsername", value)} />
            <Field label={copy.requiredFile} value={form.limitFileExists} onChange={(value) => update("limitFileExists", value)} placeholder="C:\\ProgramData\\marker" />
            <Field label={copy.locale} value={form.limitLocale} onChange={(value) => update("limitLocale", value)} placeholder="en-US" />
          </div>
        </div>
      </details>

          {form.format === "shellcode" ? (
            <details className="advanced-section" open>
              <summary>
                <span><FontAwesomeIcon icon={faCode} /> {copy.shellcode}</span>
                <FontAwesomeIcon icon={faChevronRight} className="advanced-chevron" />
              </summary>
              <div className="advanced-content">
                <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
                  <SwitchRow label={copy.compressShellcode} description={copy.compressDescription} selected={form.shellcode.compress} onChange={(value) => updateShellcode("compress", value)} />
                  <SwitchRow label={copy.newThread} description={copy.newThreadDescription} selected={form.shellcode.runInThread} onChange={(value) => updateShellcode("runInThread", value)} />
                  <SwitchRow label="Unicode" description={copy.unicodeDescription} selected={form.shellcode.unicode} onChange={(value) => updateShellcode("unicode", value)} />
                </div>
                <div className="form-grid form-grid--three mt-5">
                  <SelectField
                    label={copy.entropy}
                    value={oneToThreeSelection(form.shellcode.entropy)}
                    onChange={(value) => updateShellcode("entropy", ONE_TO_THREE_VALUES[value])}
                    options={entropyOptions(copy)}
                  />
                  <SelectField
                    label={copy.exitBehavior}
                    value={oneToThreeSelection(form.shellcode.exitOption)}
                    onChange={(value) => updateShellcode("exitOption", ONE_TO_THREE_VALUES[value])}
                    options={exitBehaviorOptions(copy)}
                  />
                  <SelectField
                    label={copy.bypass}
                    value={oneToThreeSelection(form.shellcode.bypass)}
                    onChange={(value) => updateShellcode("bypass", ONE_TO_THREE_VALUES[value])}
                    options={bypassOptions(copy)}
                  />
                  <SelectField
                    label={copy.headers}
                    value={oneToTwoSelection(form.shellcode.headers)}
                    onChange={(value) => updateShellcode("headers", ONE_TO_TWO_VALUES[value])}
                    options={headerOptions(copy)}
                  />
                  <Field
                    label={copy.originalEntryPoint}
                    type="number"
                    min={0}
                    value={String(form.shellcode.originalEntryPoint)}
                    onChange={(value) => {
                      const parsed = parseNumberInput(value);
                      if (parsed !== undefined) updateShellcode("originalEntryPoint", parsed);
                    }}
                    error={formErrors.shellcode}
                  />
                </div>
              </div>
            </details>
          ) : null}
        </div>
      </div>

      <footer aria-label={copy.generateActions} className="generate-page__footer">
        <div className="generate-page__footer-content">
          <div className="generate-page__footer-field">
            <Field
              label={copy.reusableProfileName}
              value={profileName}
              onChange={setProfileName}
              placeholder="production-windows"
              description={
                profileInventoryAuthoritative
                  ? copy.replaceRequiresConfirmation
                  : copy.savingUnavailable
              }
            />
          </div>
          <div className="generate-page__footer-actions">
            <Button variant="tertiary" onPress={resetForm}>
              <FontAwesomeIcon icon={faArrowRotateLeft} /> {copy.reset}
            </Button>
            <Button
              isDisabled={!compilerReady || !profileInventoryAuthoritative || !formIsValid}
              variant="secondary"
              isPending={isSaving}
              onPress={requestProfileSave}
            >
              <FontAwesomeIcon icon={faFloppyDisk} /> {copy.saveProfile}
            </Button>
            <Button isDisabled={!compilerReady || !formIsValid} isPending={isGenerating} onPress={() => void generate()}>
              {({ isPending }) => (
                <>
                  {isPending ? <Spinner color="current" size="sm" /> : <FontAwesomeIcon icon={faDownload} />}
                  {copy.generateAndSave}
                </>
              )}
            </Button>
          </div>
        </div>
      </footer>
      </fieldset>

      <ConfirmDialog
        isOpen={confirmOverwrite}
        onOpenChange={setConfirmOverwrite}
        title={formatMessage(copy.replaceQuestion, { name: profileName.trim() })}
        description={copy.replaceDescription}
        confirmLabel={copy.replaceProfile}
        isPending={isSaving}
        onConfirm={() => saveProfile(true)}
      />
      <ListenerEndpointSelector
        connectionIncarnation={snapshot.connection.incarnation}
        connectionServer={snapshot.connection.server}
        currentC2={form.c2}
        isOpen={isListenerSelectorOpen}
        jobs={snapshot.domains.jobs}
        managedServer={snapshot.connection.managedServer}
        targetOs={form.os}
        onAddEndpoint={addListenerEndpoint}
        onOpenChange={setIsListenerSelectorOpen}
      />
    </div>
  );
}

function compilerStatusTitle(status: SliverSnapshot["domains"]["compiler"]["status"], supportedCount: number, copy: GenerateCopy): string {
  if (status === "loading") return copy.loadingTargets;
  if (status === "error") return copy.targetsLoadFailed;
  if (status === "unsupported") return copy.unsupported;
  if (status === "empty" || (status === "ready" && supportedCount === 0)) return copy.noSupportedTargets;
  return copy.targetsNotLoaded;
}

function compilerStatusDescription(
  status: SliverSnapshot["domains"]["compiler"]["status"],
  supportedCount: number,
  copy: GenerateCopy,
): string {
  if (status === "loading") return copy.advertisingCapabilities;
  if (status === "empty" || (status === "ready" && supportedCount === 0)) {
    return copy.noFallbackTargets;
  }
  if (status === "unsupported") return copy.connectCompatibleServer;
  return copy.waitServerState;
}

/** Translate locally generated validation copy without changing shared validation contracts. */
function localizeGenerateError(message: string, copy: GenerateCopy): string {
  const simple: Record<string, string> = {
    "Target OS and architecture are required": copy.targetRequired,
    "WireGuard key exchange port must be between 1 and 65535": copy.wgKeyPortInvalid,
    "WireGuard TCP communications port must be between 1 and 65535": copy.wgTcpPortInvalid,
    "Maximum connection errors must be a non-negative whole number": copy.maxErrorsInvalid,
    "Beacon interval must be at least 5 seconds": copy.beaconIntervalInvalid,
    "Beacon jitter cannot exceed the beacon interval": copy.beaconJitterInvalid,
    "At least one C2 endpoint is required": copy.endpointRequired,
    "Named pipe C2 is supported only for Windows targets": copy.namedPipeWindowsOnly,
    "Named pipe endpoints must include a /pipe/ path": copy.namedPipePath,
    "Shared libraries and Go archives require at least one export": copy.exportsRequired,
    "Original entry point must be a non-negative whole number": copy.entryPointInvalid,
    "Invalid generation configuration": copy.invalidConfiguration,
  };
  if (simple[message]) return simple[message];

  const nameCharacters = /^Implant name must be alphanumeric or use '\.', '-', and '_' only$/u.exec(message);
  if (nameCharacters) return formatMessage(copy.nameInvalidCharacters, { label: copy.implantName });
  const nameDots = /^Implant name cannot be '\.', '\.\.', or start with '\.\.'$/u.exec(message);
  if (nameDots) return formatMessage(copy.nameInvalidDots, { label: copy.implantName });

  const nonnegativeSeconds = /^(Reconnect interval|Poll timeout|Beacon interval|Beacon jitter) must be a non-negative whole number of seconds$/u.exec(message);
  if (nonnegativeSeconds) {
    const labels: Record<string, string> = {
      "Reconnect interval": copy.reconnectInterval,
      "Poll timeout": copy.pollTimeoutShort,
      "Beacon interval": copy.beaconIntervalShort,
      "Beacon jitter": copy.beaconJitterShort,
    };
    return formatMessage(copy.nonnegativeSeconds, { label: labels[nonnegativeSeconds[1]!] ?? nonnegativeSeconds[1]! });
  }
  const patterns: readonly [RegExp, string, string][] = [
    [/^Invalid C2 endpoint: (.+)$/u, copy.invalidEndpoint, "value"],
    [/^Unsupported C2 protocol '([^']+)'$/u, copy.unsupportedProtocol, "protocol"],
    [/^C2 endpoint requires a host: (.+)$/u, copy.endpointHostRequired, "value"],
    [/^Invalid C2 port in '(.+)'$/u, copy.invalidPort, "value"],
    [/^Shellcode output is not supported for (.+)$/u, copy.unsupportedShellcode, "target"],
  ];
  for (const [pattern, template, key] of patterns) {
    const match = pattern.exec(message);
    if (match) return formatMessage(template, { [key]: match[1]! });
  }
  return message;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
