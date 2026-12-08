import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { faApple, faLinux, faWindows } from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowLeft,
  faBolt,
  faBullseye,
  faClock,
  faCircleInfo,
  faCircleNotch,
  faComputer,
  faCopy,
  faEye,
  faEyeSlash,
  faFileArrowUp,
  faFileLines,
  faFingerprint,
  faFolderOpen,
  faHashtag,
  faKeyboard,
  faListCheck,
  faMagnifyingGlass,
  faMicrochip,
  faPlay,
  faRotate,
  faSliders,
  faTrash,
} from "@fortawesome/free-solid-svg-icons";
import {
  Autocomplete,
  Button,
  Card,
  Checkbox,
  Chip,
  Input,
  Label,
  ListBox,
  Modal,
  ProgressBar,
  SearchField,
  Select,
  Tabs,
  TextArea,
  TextField,
  Tooltip,
  toast,
  useFilter,
} from "@heroui/react";
import { DataGrid } from "@heroui-pro/react/data-grid";
import type { DataGridColumn, DataGridSelection } from "@heroui-pro/react/data-grid";

import {
  CRACK_OPTION_DEFINITIONS,
  crackFileUri,
  type CrackBenchmarkSummary,
  type CrackCredentialPreview,
  type CrackExecutionResult,
  type CrackFileCatalog,
  type CrackFileKind,
  type CrackFileSummary,
  type CrackJobAction,
  type CrackJobDetail,
  type CrackJobSummary,
  type CrackTaskSummary,
  type CrackKeyboardMappingSelection,
  type CrackOptionDefinition,
  type CrackOptionName,
  type CrackOptionValue,
  type CrackResultReveal,
  type CrackRunInput,
  type CrackStationSummary,
  type CrackTopSnapshot,
  type CrackTopTask,
} from "../../../shared/crack-contracts";
import { OPERATOR_DATA_LIMITS, type CredentialCatalogPage, type CredentialHashTypeOption, type CredentialSummary } from "../../../shared/operator-data-contracts";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { CRACK_COPY, type CrackCopy } from "../i18n/crack-copy";
import { CREDENTIALS_COPY } from "../i18n/credentials-copy";
import { formatMessage } from "../i18n/messages";

interface CrackRunReview {
  input: CrackRunInput;
  preview?: CrackCredentialPreview | undefined;
  manualHashes: number;
  hashTypeLabel: string;
  attackModeLabel: string;
  mask: string;
  wordlistName?: string | undefined;
  rulesName?: string | undefined;
  markovName?: string | undefined;
  keyboardMappingName?: string | undefined;
  additionalInputs: number;
  additionalRules: number;
  advancedOptionNames: string[];
}

interface CrackWorkspaceProps {
  backendIdentity: string;
  collections: readonly string[];
  hashTypes: readonly CredentialHashTypeOption[];
  isConnected: boolean;
  isActive: boolean;
  selectedCredentials: readonly CredentialSummary[];
  onSetCredentials: (credentials: CredentialSummary[]) => void;
  onRemoveCredential: (id: string) => void;
  onClearSelection: () => void;
  onInventoryChanged: () => void;
}

const FILE_KINDS: readonly CrackFileKind[] = ["wordlist", "rules", "hcstat2"];
const STATION_OS_ICONS = new Map([
  ["darwin", faApple],
  ["macos", faApple],
  ["windows", faWindows],
  ["linux", faLinux],
]);
const ATTACK_MODES = [
  { value: "straight", copyKey: "straight" },
  { value: "combination", copyKey: "combination" },
  { value: "bruteforce", copyKey: "bruteForce" },
  { value: "hybrid-wordlist-mask", copyKey: "hybridWordlistMask" },
  { value: "hybrid-mask-wordlist", copyKey: "hybridMaskWordlist" },
] as const;
const QUERY_MODES = ["backend-info", "keyspace", "total-candidates", "lookup", "identify-mode", "hash-info"] as const;
type QueryMode = typeof QUERY_MODES[number];
const GUIDE_OPTIONS = new Set(["attack-mode", "credential", "credential-collection", "include-cracked-credentials", "crackstation", "hash-type", "hash", "keyboard-layout-mapping"]);
const DISABLED_OPTIONS = new Set(["segment-size"]);
const LEGACY_ALIAS_OPTIONS = new Set(["multiply-accel-disabled"]);
const SENSITIVE_OPTIONS = new Set(["brain-password", "stdin", "lookup"]);
const SECRET_DECODER = new TextDecoder();

export function CrackWorkspace(props: CrackWorkspaceProps): React.JSX.Element {
  const copy = useLocalizedCopy(CRACK_COPY);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [section, setSection] = useState<"new" | "jobs" | "resources">("new");
  const [jobsRefresh, setJobsRefresh] = useState(0);
  const [resourcesRefresh, setResourcesRefresh] = useState(0);
  const [stationsRefresh, setStationsRefresh] = useState(0);
  const [hasNoStations, setHasNoStations] = useState(false);

  useLayoutEffect(() => {
    if (!props.isActive) return;
    const viewport = workspaceRef.current?.closest<HTMLElement>(".credentials-page__viewport");
    if (viewport) viewport.scrollTop = 0;
  }, [props.isActive, section]);

  useEffect(() => {
    if (!props.isConnected) return;
    return window.sliver.onCrackDataChanged((kind) => {
      if (kind === "jobs") setJobsRefresh((value) => value + 1);
      if (kind === "stations") setStationsRefresh((value) => value + 1);
      if (kind === "stations" || kind === "files") setResourcesRefresh((value) => value + 1);
    });
  }, [props.backendIdentity, props.isConnected]);

  useEffect(() => {
    if (!props.isActive || !props.isConnected) {
      setHasNoStations(false);
      return;
    }
    let current = true;
    setHasNoStations(false);
    void window.sliver.listCrackStations().then((result) => {
      if (current && result.ok && Array.isArray(result.value)) {
        setHasNoStations(result.value.length === 0);
      }
    }).catch(() => { /* A failed lookup does not imply an empty station list. */ });
    return () => { current = false; };
  }, [props.backendIdentity, props.isActive, props.isConnected, stationsRefresh]);

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5" ref={workspaceRef}>
      {props.isActive && props.isConnected && hasNoStations ? (
        <div className="rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-sm text-warning-soft-foreground" role="alert">
          {copy.noConnectedStations}
        </div>
      ) : null}
      <Tabs className="crack-workspace__tabs" selectedKey={section} variant="primary" onSelectionChange={(key) => {
        if (key === "new" || key === "jobs" || key === "resources") setSection(key);
      }}>
        <Tabs.ListContainer className="w-fit max-w-full">
          <Tabs.List aria-label={copy.crack}>
            <Tabs.Tab id="new"><span className="whitespace-nowrap">{copy.newRun}</span><Tabs.Indicator /></Tabs.Tab>
            <Tabs.Tab id="jobs">{copy.jobs}<Tabs.Indicator /></Tabs.Tab>
            <Tabs.Tab id="resources">{copy.resources}<Tabs.Indicator /></Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="crack-workspace__panel pt-6" id="new" shouldForceMount>
          <CrackRunPanel
            {...props}
            active={props.isActive && section === "new"}
            copy={copy}
            onStarted={() => {
              setJobsRefresh((value) => value + 1);
              setSection("jobs");
            }}
          />
        </Tabs.Panel>
        <Tabs.Panel className="crack-workspace__panel pt-6" id="jobs" shouldForceMount>
          <CrackJobsPanel
            active={props.isActive && section === "jobs"}
            backendIdentity={props.backendIdentity}
            copy={copy}
            isConnected={props.isConnected}
            onInventoryChanged={props.onInventoryChanged}
            refreshToken={jobsRefresh}
          />
        </Tabs.Panel>
        <Tabs.Panel className="crack-workspace__panel pt-6" id="resources" shouldForceMount>
          <CrackResourcesPanel
            active={props.isActive && section === "resources"}
            backendIdentity={props.backendIdentity}
            copy={copy}
            hashTypes={props.hashTypes}
            isConnected={props.isConnected}
            refreshToken={resourcesRefresh}
          />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}

function CrackRunPanel({
  active,
  backendIdentity,
  collections,
  copy,
  hashTypes,
  isConnected,
  selectedCredentials,
  onSetCredentials,
  onClearSelection,
  onRemoveCredential,
  onStarted,
}: CrackWorkspaceProps & { active: boolean; copy: CrackCopy; onStarted: () => void }): React.JSX.Element {
  const language = useApplicationLanguage();
  const { contains } = useFilter({ sensitivity: "base" });
  const number = new Intl.NumberFormat(language);
  const [collection, setCollection] = useState("");
  const [includeCracked, setIncludeCracked] = useState(false);
  const [hashType, setHashType] = useState<number | null>(null);
  const [hashTypeQuery, setHashTypeQuery] = useState("");
  const [station, setStation] = useState("");
  const [attackMode, setAttackMode] = useState("straight");
  const [customAttackMode, setCustomAttackMode] = useState("");
  const [wordlist, setWordlist] = useState("");
  const [rule, setRule] = useState("");
  const [markov, setMarkov] = useState("");
  const [mask, setMask] = useState("");
  const [keyboardMapping, setKeyboardMapping] = useState<CrackKeyboardMappingSelection>();
  const [mappingPending, setMappingPending] = useState(false);
  const [stations, setStations] = useState<CrackStationSummary[]>([]);
  const [wordlists, setWordlists] = useState<CrackFileSummary[]>([]);
  const [rules, setRules] = useState<CrackFileSummary[]>([]);
  const [hcstat2, setHcstat2] = useState<CrackFileSummary[]>([]);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [optionQuery, setOptionQuery] = useState("");
  const [optionText, setOptionText] = useState<Record<string, string>>({});
  const [optionBoolean, setOptionBoolean] = useState<Set<string>>(() => new Set());
  const [optionEnabled, setOptionEnabled] = useState<Set<string>>(() => new Set());
  const secretOptionInputs = useRef<Map<string, HTMLInputElement>>(new Map());
  const secretOptionValues = useRef<Map<string, string>>(new Map());
  const [review, setReview] = useState<CrackRunReview>();
  const [reviewing, setReviewing] = useState(false);
  const [running, setRunning] = useState(false);
  const [queryMode, setQueryMode] = useState<QueryMode>("backend-info");
  const [lookupValue, setLookupValue] = useState("");
  const [queryResult, setQueryResult] = useState<CrackExecutionResult>();
  const [querying, setQuerying] = useState(false);
  const hashInputRef = useRef<HTMLTextAreaElement>(null);
  const backendIdentityRef = useRef(backendIdentity);
  backendIdentityRef.current = backendIdentity;

  const selectedHashType = selectedCredentials[0]?.hashType;
  const selectedHashTypeOption = hashTypes.find((item) => item.value === hashType);
  const orderedHashTypes = useMemo(() => {
    const exactId = hashTypeQuery.trim();
    if (!/^\d+$/.test(exactId)) return hashTypes;
    const exactMatch = hashTypes.find((item) => String(item.value) === exactId);
    return exactMatch ? [exactMatch, ...hashTypes.filter((item) => item.value !== exactMatch.value)] : hashTypes;
  }, [hashTypes, hashTypeQuery]);
  useEffect(() => {
    if (selectedHashType !== undefined) setHashType(selectedHashType);
  }, [selectedHashType]);

  useEffect(() => {
    if (!active || !isConnected) return;
    let current = true;
    void Promise.all([
      window.sliver.listCrackStations(),
      window.sliver.listCrackFiles("wordlist"),
      window.sliver.listCrackFiles("rules"),
      window.sliver.listCrackFiles("hcstat2"),
    ]).then(([stationResult, wordlistResult, ruleResult, markovResult]) => {
      if (!current) return;
      if (stationResult.ok && stationResult.value) setStations(stationResult.value);
      if (wordlistResult.ok && wordlistResult.value) setWordlists(wordlistResult.value.items);
      if (ruleResult.ok && ruleResult.value) setRules(ruleResult.value.items);
      if (markovResult.ok && markovResult.value) setHcstat2(markovResult.value.items);
    }).catch(() => { /* Individual actions surface failures when used. */ });
    return () => { current = false; };
  }, [active, isConnected]);

  const matchingOptions = useMemo(() => {
    const query = optionQuery.trim().toLocaleLowerCase(language);
    return CRACK_OPTION_DEFINITIONS.filter((item) => !query ||
      `${item.name} ${item.usage}`.toLocaleLowerCase(language).includes(query));
  }, [language, optionQuery]);

  function buildInput(): { input: CrackRunInput; manualHashes: number } | undefined {
    const options: Partial<Record<CrackOptionName, CrackOptionValue>> = {};
    for (const definition of CRACK_OPTION_DEFINITIONS) {
      if (GUIDE_OPTIONS.has(definition.name) || DISABLED_OPTIONS.has(definition.name)) continue;
      if (definition.type === "bool") {
        if (optionBoolean.has(definition.name)) options[definition.name as CrackOptionName] = true;
        continue;
      }
      if (!optionEnabled.has(definition.name)) continue;
      const raw = SENSITIVE_OPTIONS.has(definition.name)
        ? secretOptionValues.current.get(definition.name) ?? ""
        : optionText[definition.name] ?? "";
      const parsed = parseOptionText(definition, raw);
      if (parsed === undefined) {
        toast.danger(`${copy.optionValue}: --${definition.name}`);
        return undefined;
      }
      options[definition.name as CrackOptionName] = parsed;
    }
    const inputs = [
      ...(wordlist ? [wordlist] : []),
      ...(mask.trim() ? [mask.trim()] : []),
      ...(Array.isArray(options.input) ? options.input as string[] : []),
    ];
    if (inputs.length > 0) options.input = inputs;
    const ruleFiles = [
      ...(rule ? [rule] : []),
      ...(Array.isArray(options["rules-file"]) ? options["rules-file"] as string[] : []),
    ];
    if (ruleFiles.length > 0) options["rules-file"] = ruleFiles;
    if (markov) options["markov-hcstat2"] = markov;
    if (keyboardMapping) options["keyboard-layout-mapping"] = keyboardMapping.token;
    const manuallyEntered = hashInputRef.current?.value.split(/\r?\n/u).map((value) => value.trim()).filter(Boolean) ?? [];
    const hashes = [
      ...manuallyEntered,
      ...(Array.isArray(options.hash) ? options.hash as string[] : []),
    ];
    if (hashes.length > 0) options.hash = hashes;
    options["attack-mode"] = attackMode === "custom" ? customAttackMode.trim() : attackMode;
    const hashMode = options["hash-mode"];
    const resolvedMode = typeof hashMode === "number" ? hashMode : undefined;
    if ((selectedCredentials.length > 0 || collection) && resolvedMode !== undefined && resolvedMode !== hashType) {
      toast.danger(copy.hashTypeMismatch);
      return undefined;
    }
    const effectiveHashType = resolvedMode ?? hashType ?? 0;
    return {
      input: {
        credentialIds: selectedCredentials.map((credential) => credential.id),
        ...(collection ? { credentialCollection: collection } : {}),
        hashType: effectiveHashType,
        includeCracked,
        options,
      },
      manualHashes: hashes.length,
    };
  }

  async function reviewRun(): Promise<void> {
    if (reviewing) return;
    const prepared = buildInput();
    if (!prepared) return;
    if (hashType === null && prepared.input.options["hash-mode"] === undefined) {
      toast.danger(copy.hashType);
      return;
    }
    if (prepared.input.credentialIds.length === 0 && !prepared.input.credentialCollection && prepared.manualHashes === 0) {
      toast.danger(copy.chooseCredentials);
      return;
    }
    const requestIdentity = backendIdentityRef.current;
    setReviewing(true);
    try {
      let preview: CrackCredentialPreview | undefined;
      if (prepared.input.credentialIds.length > 0 || prepared.input.credentialCollection) {
        const result = await window.sliver.previewCrackCredentials({
          credentialIds: prepared.input.credentialIds,
          ...(prepared.input.credentialCollection ? { credentialCollection: prepared.input.credentialCollection } : {}),
          hashType: prepared.input.hashType,
          ...(prepared.input.includeCracked !== undefined ? { includeCracked: prepared.input.includeCracked } : {}),
        });
        if (requestIdentity !== backendIdentityRef.current) return;
        if (!result.ok || !result.value) {
          toast.danger(copy.previewFailed, { description: result.error });
          return;
        }
        preview = result.value;
        if (preview.missingIds.length > 0 || preview.mismatchedHashType > 0 ||
          (preview.eligibleCredentials === 0 && prepared.manualHashes === 0)) {
          toast.danger(copy.previewFailed, { description: `${preview.missingIds.length} missing; ${preview.mismatchedHashType} mismatched; ${preview.eligibleCredentials} eligible` });
          return;
        }
      }
      const selectedMode = String(prepared.input.options["attack-mode"] ?? "");
      const knownMode = ATTACK_MODES.find((item) => item.value === selectedMode);
      const options = prepared.input.options;
      const additionalInputs = Math.max(0, (Array.isArray(options.input) ? options.input.length : 0) - Number(Boolean(wordlist)) - Number(Boolean(mask.trim())));
      const additionalRules = Math.max(0, (Array.isArray(options["rules-file"]) ? options["rules-file"].length : 0) - Number(Boolean(rule)));
      const summarizedOptions = new Set(["attack-mode", "hash", "hash-mode", "input", "rules-file"]);
      if (markov) summarizedOptions.add("markov-hcstat2");
      if (keyboardMapping) summarizedOptions.add("keyboard-layout-mapping");
      setReview({
        ...prepared,
        preview,
        hashTypeLabel: hashTypes.find((item) => item.value === prepared.input.hashType)?.label ?? String(prepared.input.hashType),
        attackModeLabel: knownMode ? copy[knownMode.copyKey] : selectedMode,
        mask: mask.trim(),
        wordlistName: selectedFileName(wordlist, wordlists),
        rulesName: selectedFileName(rule, rules),
        markovName: selectedFileName(markov, hcstat2),
        keyboardMappingName: keyboardMapping?.name,
        additionalInputs,
        additionalRules,
        advancedOptionNames: Object.keys(options).filter((name) => !summarizedOptions.has(name)),
      });
    } catch (error) {
      if (requestIdentity === backendIdentityRef.current) toast.danger(copy.previewFailed, { description: errorMessage(error) });
    } finally {
      if (requestIdentity === backendIdentityRef.current) setReviewing(false);
    }
  }

  async function chooseKeyboardMapping(): Promise<void> {
    if (mappingPending) return;
    const identity = backendIdentityRef.current;
    setMappingPending(true);
    try {
      const result = await window.sliver.selectCrackKeyboardMapping();
      if (identity !== backendIdentityRef.current) return;
      if (!result.ok) { toast.danger(copy.failure, { description: result.error }); return; }
      if (result.value) setKeyboardMapping(result.value);
    } catch (error) {
      if (identity === backendIdentityRef.current) toast.danger(copy.failure, { description: errorMessage(error) });
    } finally {
      if (identity === backendIdentityRef.current) setMappingPending(false);
    }
  }

  async function startRun(): Promise<void> {
    if (!review || running) return;
    const requestIdentity = backendIdentityRef.current;
    setRunning(true);
    if (hashInputRef.current) hashInputRef.current.value = "";
    for (const input of secretOptionInputs.current.values()) input.value = "";
    secretOptionValues.current.clear();
    try {
      const result = await window.sliver.executeCrack(review.input);
      if (requestIdentity !== backendIdentityRef.current) return;
      if (!result.ok || !result.value) {
        toast.danger(copy.runFailed, { description: result.error });
        return;
      }
      setReview(undefined);
      setKeyboardMapping(undefined);
      if (result.value.job) {
        toast.success(copy.runStarted, { description: result.value.job.id });
        onStarted();
      } else {
        setQueryResult(result.value);
      }
    } catch (error) {
      if (requestIdentity === backendIdentityRef.current) toast.danger(copy.runFailed, { description: errorMessage(error) });
    } finally {
      if (requestIdentity === backendIdentityRef.current) setRunning(false);
    }
  }

  async function runDiagnostic(): Promise<void> {
    if (querying) return;
    const prepared = buildInput();
    if (!prepared) return;
    if (queryMode !== "backend-info" && queryMode !== "identify-mode" && queryMode !== "hash-info" && hashType === null && prepared.input.options["hash-mode"] === undefined) {
      toast.danger(copy.hashType);
      return;
    }
    const value = queryMode === "lookup" ? lookupValue.trim() : true;
    if (queryMode === "lookup" && !value) return;
    let queryOptions: CrackRunInput["options"];
    if (queryMode === "backend-info") {
      queryOptions = { "backend-info": true };
      if (prepared.input.options["backend-info-level"] !== undefined) queryOptions["backend-info-level"] = prepared.input.options["backend-info-level"];
    } else if (queryMode === "hash-info") {
      queryOptions = { "hash-info": true };
      if (prepared.input.options["hash-info-level"] !== undefined) queryOptions["hash-info-level"] = prepared.input.options["hash-info-level"];
      if (prepared.input.options["hash-mode"] !== undefined) queryOptions["hash-mode"] = prepared.input.options["hash-mode"];
    } else if (queryMode === "identify-mode") {
      queryOptions = { "identify-mode": true };
      if (prepared.input.options.hash !== undefined) queryOptions.hash = prepared.input.options.hash;
      if (!queryOptions.hash) { toast.danger(copy.chooseCredentials); return; }
    } else {
      queryOptions = { ...prepared.input.options };
      delete queryOptions.hash;
      for (const mode of QUERY_MODES) delete queryOptions[mode];
      queryOptions[queryMode] = value;
    }
    const input: CrackRunInput = {
      credentialIds: [],
      // The console's bare --hash-info asks for every mode via HashType.INVALID.
      hashType: queryMode === "hash-info" && hashType === null && prepared.input.options["hash-mode"] === undefined
        ? 9999
        : queryMode === "backend-info" || queryMode === "identify-mode" ? 0 : prepared.input.hashType,
      ...(queryMode !== "backend-info" && station ? { crackstation: station } : {}),
      options: queryOptions,
    };
    const requestIdentity = backendIdentityRef.current;
    setQuerying(true);
    setQueryResult(undefined);
    try {
      const result = await window.sliver.executeCrack(input);
      if (requestIdentity !== backendIdentityRef.current) return;
      if (!result.ok || !result.value) {
        toast.danger(copy.failure, { description: result.error });
        return;
      }
      setQueryResult(result.value);
    } catch (error) {
      if (requestIdentity === backendIdentityRef.current) toast.danger(copy.failure, { description: errorMessage(error) });
    } finally {
      if (requestIdentity === backendIdentityRef.current) setQuerying(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card variant="secondary">
        <Card.Header>
          <div>
            <Card.Title>{copy.selectedCredentials}</Card.Title>
            <Card.Description>{copy.chooseCredentials}</Card.Description>
          </div>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          {selectedCredentials.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {selectedCredentials.map((credential) => (
                <Chip key={credential.id} size="sm" variant="soft">
                  <span>{credential.username || credential.id.slice(0, 8)}</span>
                  <Button aria-label={`${copy.removeSelection}: ${credential.username || credential.id}`} isIconOnly size="sm" variant="ghost" onPress={() => onRemoveCredential(credential.id)}><FontAwesomeIcon aria-hidden icon={faTrash} /></Button>
                </Chip>
              ))}
              <Button size="sm" variant="ghost" onPress={onClearSelection}>{copy.clearSelection}</Button>
            </div>
          ) : null}
          <CrackCredentialPicker active={active} copy={copy} isConnected={isConnected} selectedCredentials={selectedCredentials} onSetCredentials={onSetCredentials} />
          <div className="grid gap-4 md:grid-cols-2">
            <Select aria-label={copy.collection} value={collection} variant="secondary" onChange={(value) => setCollection(typeof value === "string" ? value : "") }>
              <Label>{copy.collection}</Label>
              <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
              <Select.Popover><ListBox>
                <ListBox.Item id="" textValue={copy.noCollection}>{copy.noCollection}<ListBox.ItemIndicator /></ListBox.Item>
                {collections.map((item) => <ListBox.Item id={item} key={item} textValue={item}>{item}<ListBox.ItemIndicator /></ListBox.Item>)}
              </ListBox></Select.Popover>
            </Select>
            <Autocomplete
              allowsEmptyCollection
              aria-label={copy.hashType}
              fullWidth
              selectionMode="single"
              value={hashType === null ? null : String(hashType)}
              variant="secondary"
              onChange={(value) => {
                if (Array.isArray(value)) return;
                setHashType(value === null ? null : Number(value));
              }}
              onOpenChange={(open) => { if (!open) setHashTypeQuery(""); }}
            >
              <Label>{copy.hashType}</Label>
              <Autocomplete.Trigger>
                <Autocomplete.Value>
                  {({ defaultChildren, isPlaceholder }) => isPlaceholder || !selectedHashTypeOption
                    ? defaultChildren
                    : <span className="flex min-w-0 items-baseline gap-2">
                      <span className="truncate">{selectedHashTypeOption.label}</span>
                      <span className="shrink-0 font-mono text-xs text-muted">{formatMessage(copy.modeNumber, { mode: String(selectedHashTypeOption.value) })}</span>
                    </span>}
                </Autocomplete.Value>
                <Autocomplete.ClearButton />
                <Autocomplete.Indicator />
              </Autocomplete.Trigger>
              <Autocomplete.Popover>
                <Autocomplete.Filter filter={contains} inputValue={hashTypeQuery} onInputChange={setHashTypeQuery}>
                  <SearchField autoFocus aria-label={copy.searchHashTypes} variant="secondary">
                    <SearchField.Group>
                      <SearchField.SearchIcon />
                      <SearchField.Input placeholder={copy.searchHashTypes} />
                      <SearchField.ClearButton />
                    </SearchField.Group>
                  </SearchField>
                  <ListBox renderEmptyState={() => <p className="px-3 py-6 text-center text-sm text-muted">{copy.noMatchingHashTypes}</p>}>
                    {orderedHashTypes.map((item) => <ListBox.Item id={String(item.value)} key={item.value} textValue={`${item.label} ${item.name} ${item.value}`}>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-sm font-medium">{item.label}</span>
                        <span className="font-mono text-xs text-muted">{formatMessage(copy.modeNumber, { mode: String(item.value) })}</span>
                      </span>
                      <ListBox.ItemIndicator />
                    </ListBox.Item>)}
                  </ListBox>
                </Autocomplete.Filter>
              </Autocomplete.Popover>
            </Autocomplete>
          </div>
          <Checkbox isSelected={includeCracked} onChange={setIncludeCracked}>
            <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>{copy.includeCracked}</Checkbox.Content>
          </Checkbox>
          <div>
            <Label htmlFor="crack-hash-input">{copy.hashInput}</Label>
            <TextArea ref={hashInputRef} id="crack-hash-input" aria-label={copy.hashInput} className="mt-2 min-h-20 w-full" placeholder={copy.hashInput} rows={3} variant="secondary" />
          </div>
        </Card.Content>
      </Card>

      <Card variant="secondary">
        <Card.Header><Card.Title>{copy.newRun}</Card.Title></Card.Header>
        <Card.Content className="grid gap-4 md:grid-cols-2">
          <Select aria-label={copy.attackMode} value={attackMode} variant="secondary" onChange={(value) => setAttackMode(String(value))}>
            <Label>{copy.attackMode}</Label>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover><ListBox>
              {ATTACK_MODES.map((item) => <ListBox.Item id={item.value} key={item.value} textValue={copy[item.copyKey]}>{copy[item.copyKey]}<ListBox.ItemIndicator /></ListBox.Item>)}
              <ListBox.Item id="custom" textValue={copy.advancedOptions}>{copy.advancedOptions}<ListBox.ItemIndicator /></ListBox.Item>
            </ListBox></Select.Popover>
          </Select>
          {attackMode === "custom" ? <TextField className="md:col-span-2" value={customAttackMode} variant="secondary" onChange={setCustomAttackMode}><Label>{copy.attackMode}</Label><Input /></TextField> : null}
          <FileSelect copy={copy} files={wordlists} kind="wordlist" value={wordlist} onChange={setWordlist} />
          <FileSelect copy={copy} files={rules} kind="rules" value={rule} onChange={setRule} />
          <FileSelect copy={copy} files={hcstat2} kind="hcstat2" value={markov} onChange={setMarkov} />
          <TextField value={mask} variant="secondary" onChange={setMask}><Label>{copy.mask}</Label><Input /></TextField>
          <div className="flex flex-wrap items-end gap-2 md:col-span-2">
            <Button isPending={mappingPending} size="sm" variant="secondary" onPress={() => void chooseKeyboardMapping()}>{copy.keyboardMapping}</Button>
            {keyboardMapping ? <><span className="text-xs text-muted">{keyboardMapping.name}</span><Button size="sm" variant="ghost" onPress={() => setKeyboardMapping(undefined)}>{copy.remove}</Button></> : null}
          </div>
          <div className="md:col-span-2"><AdvancedOptions copy={copy} isOpen={advancedOpen} query={optionQuery} options={matchingOptions} optionBoolean={optionBoolean} optionEnabled={optionEnabled} optionText={optionText} secretOptionValues={secretOptionValues.current} onOpenChange={setAdvancedOpen} onQueryChange={setOptionQuery} onBooleanChange={setOptionBoolean} onEnabledChange={setOptionEnabled} onTextChange={setOptionText} onSecretChange={(name, value) => secretOptionValues.current.set(name, value)} registerSecretInput={(name, element) => {
            if (element) secretOptionInputs.current.set(name, element);
            else secretOptionInputs.current.delete(name);
          }} /></div>
        </Card.Content>
        <Card.Footer className="flex justify-end">
          <Button isDisabled={!isConnected} isPending={reviewing} onPress={() => void reviewRun()}>{copy.preview}</Button>
        </Card.Footer>
      </Card>

      <Card variant="secondary">
        <Card.Header><Card.Title>{copy.query}</Card.Title><Card.Description>{copy.dashboard}</Card.Description></Card.Header>
        <Card.Content className="grid gap-4 md:grid-cols-2">
          <Select aria-label={copy.station} value={station} variant="secondary" onChange={(next) => setStation(typeof next === "string" ? next : "") }>
            <Label>{copy.station}</Label>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover><ListBox>
              <ListBox.Item id="" textValue={copy.anyStation}>{copy.anyStation}<ListBox.ItemIndicator /></ListBox.Item>
              {stations.map((item) => <ListBox.Item id={item.hostUuid} key={item.id} textValue={`${item.name || item.hostUuid} ${item.hostUuid}`}>{item.name || item.hostUuid} · {item.hostUuid.slice(0, 8)}<ListBox.ItemIndicator /></ListBox.Item>)}
            </ListBox></Select.Popover>
          </Select>
          <Select aria-label={copy.queryMode} value={queryMode} variant="secondary" onChange={(value) => { if (QUERY_MODES.includes(value as QueryMode)) setQueryMode(value as QueryMode); }}>
            <Label>{copy.queryMode}</Label>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover><ListBox>
              {QUERY_MODES.map((mode) => <ListBox.Item id={mode} key={mode} textValue={queryLabel(mode, copy)}>{queryLabel(mode, copy)}<ListBox.ItemIndicator /></ListBox.Item>)}
            </ListBox></Select.Popover>
          </Select>
          {queryMode === "lookup" ? <TextField value={lookupValue} variant="secondary" onChange={setLookupValue}><Label>{copy.lookup}</Label><Input /></TextField> : null}
          {queryResult ? <div className="flex flex-col gap-2 md:col-span-2">
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-separator bg-default/40 p-4 font-mono text-xs">{queryResult.query?.value || queryResult.keyspace || "—"}</pre>
            {queryResult.query?.stderr ? <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-warning/40 bg-warning/5 p-4 font-mono text-xs">{queryResult.query.stderr}</pre> : null}
          </div> : null}
        </Card.Content>
        <Card.Footer className="flex justify-end"><Button isDisabled={!isConnected} isPending={querying} variant="secondary" onPress={() => void runDiagnostic()}>{copy.runQuery}</Button></Card.Footer>
      </Card>

      <Modal.Backdrop isOpen={Boolean(review)} variant="blur" onOpenChange={(open) => { if (!open && !running) setReview(undefined); }}>
        <Modal.Container placement="center" scroll="inside" size="lg">
          <Modal.Dialog className="sm:max-w-[640px]"><Modal.CloseTrigger />
            <Modal.Header className="flex-row items-start pr-10">
              <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
                <FontAwesomeIcon aria-hidden icon={faListCheck} className="size-4" />
              </Modal.Icon>
              <div className="min-w-0 flex-1">
                <Modal.Heading>{copy.runReview}</Modal.Heading>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">{copy.reviewDescription}</p>
              </div>
            </Modal.Header>
            <Modal.Body>{review ? <CrackRunReviewDetails copy={copy} number={number} review={review} /> : null}</Modal.Body>
            <Modal.Footer><Button variant="secondary" onPress={() => setReview(undefined)}>{copy.cancel}</Button><Button isPending={running} onPress={() => void startRun()}><FontAwesomeIcon aria-hidden icon={faPlay} /> {copy.startRun}</Button></Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}

function selectedFileName(value: string, files: readonly CrackFileSummary[]): string | undefined {
  if (!value) return undefined;
  return files.find((file) => crackFileUri(file) === value)?.name ?? value;
}

function ReviewFact({ icon, label, value, mono = false }: {
  icon: IconDefinition;
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}): React.JSX.Element {
  return <div className="flex min-w-0 items-start gap-3">
    <FontAwesomeIcon aria-hidden icon={icon} className="mt-0.5 size-4 shrink-0 text-accent" />
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={"mt-1 break-words text-sm font-medium " + (mono ? "font-mono" : "")}>{value}</dd>
    </div>
  </div>;
}

function CrackRunReviewDetails({ copy, number, review }: {
  copy: CrackCopy;
  number: Intl.NumberFormat;
  review: CrackRunReview;
}): React.JSX.Element {
  const eligible = review.manualHashes + (review.preview?.eligibleCredentials ?? 0);
  const excluded = (review.preview?.excludedNoHash ?? 0) + (review.preview?.excludedAlreadyCracked ?? 0);
  return <div className="flex flex-col gap-5">
    <div className="flex items-start gap-3">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-soft-foreground">
        <FontAwesomeIcon aria-hidden icon={faHashtag} className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted">{copy.eligibleHashes}</p>
        <p className="mt-0.5 text-2xl font-semibold tabular-nums">{number.format(eligible)}</p>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
          {review.manualHashes > 0 ? <span><span className="tabular-nums">{number.format(review.manualHashes)}</span> {copy.enteredHashes}</span> : null}
          {(review.preview?.eligibleCredentials ?? 0) > 0 ? <span><span className="tabular-nums">{number.format(review.preview?.eligibleCredentials ?? 0)}</span> {copy.savedHashes}</span> : null}
          {excluded > 0 ? <span>{formatMessage(copy.excludedCount, { count: number.format(excluded) })}</span> : null}
        </div>
      </div>
    </div>
    <dl className="grid gap-x-5 gap-y-4 rounded-2xl bg-surface-secondary p-4 sm:grid-cols-2">
      <ReviewFact icon={faFingerprint} label={copy.hashType} value={<><span>{review.hashTypeLabel}</span> · <span className="font-mono text-xs font-normal text-muted">{formatMessage(copy.modeNumber, { mode: number.format(review.input.hashType) })}</span></>} />
      <ReviewFact icon={faBullseye} label={copy.attackMode} value={review.attackModeLabel} />
      {review.mask ? <ReviewFact icon={faKeyboard} label={copy.mask} mono value={review.mask} /> : null}
      {review.wordlistName ? <ReviewFact icon={faFileLines} label={copy.wordlist} value={review.wordlistName} /> : null}
      {review.rulesName ? <ReviewFact icon={faFileLines} label={copy.rules} value={review.rulesName} /> : null}
      {review.markovName ? <ReviewFact icon={faFileLines} label={copy.hcstat2} value={review.markovName} /> : null}
      {review.keyboardMappingName ? <ReviewFact icon={faKeyboard} label={copy.keyboardMapping} value={review.keyboardMappingName} /> : null}
      {review.additionalInputs > 0 ? <ReviewFact icon={faFileLines} label={copy.additionalInputs} value={number.format(review.additionalInputs)} /> : null}
      {review.additionalRules > 0 ? <ReviewFact icon={faFileLines} label={copy.additionalRules} value={number.format(review.additionalRules)} /> : null}
      {review.advancedOptionNames.length > 0 ? <ReviewFact icon={faSliders} label={copy.advancedOptions} value={<span className="font-mono text-xs">{review.advancedOptionNames.map((name) => "--" + name).join(", ")}</span>} /> : null}
      {review.input.credentialCollection ? <ReviewFact icon={faFolderOpen} label={copy.collection} value={review.input.credentialCollection} /> : null}
      <ReviewFact icon={faMicrochip} label={copy.station} value={copy.anyStation} />
    </dl>
    {review.input.includeCracked ? <p className="text-xs text-muted">{copy.includeCracked}</p> : null}
    <p className="flex items-start gap-2 text-xs text-muted">
      <FontAwesomeIcon aria-hidden icon={faCircleInfo} className="mt-0.5 size-3.5 shrink-0" />
      <span>{copy.reviewSubmitNote}</span>
    </p>
  </div>;
}

function FileSelect({ copy, files, kind, value, onChange }: { copy: CrackCopy; files: readonly CrackFileSummary[]; kind: CrackFileKind; value: string; onChange: (value: string) => void }): React.JSX.Element {
  const label = fileKindLabel(kind, copy);
  return <Select aria-label={label} value={value} variant="secondary" onChange={(next) => onChange(typeof next === "string" ? next : "") }>
    <Label>{label}</Label><Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
    <Select.Popover><ListBox>
      <ListBox.Item id="" textValue="—">—<ListBox.ItemIndicator /></ListBox.Item>
      {files.map((file) => <ListBox.Item id={crackFileUri(file)} key={file.id} textValue={file.name}>{file.name}<ListBox.ItemIndicator /></ListBox.Item>)}
    </ListBox></Select.Popover>
  </Select>;
}

function CrackCredentialPicker({ active, copy, isConnected, selectedCredentials, onSetCredentials }: {
  active: boolean;
  copy: CrackCopy;
  isConnected: boolean;
  selectedCredentials: readonly CredentialSummary[];
  onSetCredentials: (credentials: CredentialSummary[]) => void;
}): React.JSX.Element {
  const credentialCopy = useLocalizedCopy(CREDENTIALS_COPY);
  const language = useApplicationLanguage();
  const number = new Intl.NumberFormat(language);
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState<{ query: string; value: CredentialCatalogPage }>();
  const [refreshToken, setRefreshToken] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string>();
  const requestSequence = useRef(0);
  const visible = catalog?.query === query ? catalog.value : undefined;
  const items = visible?.items ?? [];

  useEffect(() => {
    if (!isConnected) return;
    return window.sliver.onCrackDataChanged((kind) => {
      if (kind === "credentials") setRefreshToken((current) => current + 1);
    });
  }, [isConnected]);

  useEffect(() => {
    if (!active || !isConnected) return;
    let current = true;
    const sequence = ++requestSequence.current;
    setLoading(true);
    setLoadingMore(false);
    setError(undefined);
    const timer = window.setTimeout(() => {
      void window.sliver.listCredentials({ query, kind: "hash", limit: OPERATOR_DATA_LIMITS.pageSize }).then((result) => {
        if (!current || sequence !== requestSequence.current) return;
        if (!result.ok || !result.value) { setError(result.error ?? credentialCopy.inventoryLoadFailed); return; }
        setCatalog({ query, value: result.value });
      }).catch((caught: unknown) => {
        if (current && sequence === requestSequence.current) setError(errorMessage(caught));
      }).finally(() => {
        if (current && sequence === requestSequence.current) setLoading(false);
      });
    }, query ? 180 : 0);
    return () => { current = false; requestSequence.current += 1; window.clearTimeout(timer); };
  }, [active, credentialCopy.inventoryLoadFailed, isConnected, query, refreshToken]);

  async function loadMore(): Promise<void> {
    const cursor = visible?.page.nextCursor;
    if (!cursor || loadingMore) return;
    const sequence = ++requestSequence.current;
    setLoadingMore(true);
    try {
      const result = await window.sliver.listCredentials({ query, kind: "hash", cursor, limit: OPERATOR_DATA_LIMITS.pageSize });
      if (sequence !== requestSequence.current) return;
      if (!result.ok || !result.value) { setError(result.error ?? credentialCopy.inventoryLoadFailed); return; }
      setCatalog((current) => current?.query === query ? {
        query,
        value: { ...result.value!, items: [...current.value.items, ...result.value!.items] },
      } : current);
    } catch (caught) {
      if (sequence === requestSequence.current) setError(errorMessage(caught));
    } finally {
      if (sequence === requestSequence.current) setLoadingMore(false);
    }
  }

  function updateSelection(selection: DataGridSelection): void {
    const next = new Map(selectedCredentials.map((credential) => [credential.id, credential]));
    for (const item of items) next.delete(item.id);
    const selected = selection === "all" ? items : items.filter((item) => selection.has(item.id));
    let selectedType = next.values().next().value?.hashType;
    let skipped = false;
    for (const item of selected) {
      if (!item.hasHash || (selectedType !== undefined && item.hashType !== selectedType)) { skipped = true; continue; }
      selectedType ??= item.hashType;
      next.set(item.id, item);
    }
    onSetCredentials([...next.values()]);
    if (skipped) toast.warning(copy.selectionSkipped);
  }

  const columns: DataGridColumn<CredentialSummary>[] = [
    {
      id: "credential", header: credentialCopy.credential, accessorKey: "username", isRowHeader: true, allowsSorting: true, minWidth: 220,
      cell: (item) => <span className="block min-w-0"><span className="block truncate text-sm font-medium">{item.username || credentialCopy.unnamedCredential}</span><span className="block truncate font-mono text-[11px] text-muted">{item.id}</span></span>,
    },
    {
      id: "hashType", header: credentialCopy.hashType, accessorKey: "hashTypeName", allowsSorting: true, minWidth: 150,
      cell: (item) => <span className="font-mono text-xs text-muted">{item.hashTypeName || item.hashType}</span>,
    },
    {
      id: "collection", header: credentialCopy.collection, accessorKey: "collection", allowsSorting: true, minWidth: 150,
      cell: (item) => <span className="text-xs text-muted">{item.collection || credentialCopy.unassigned}</span>,
    },
  ];

  return <div className="overflow-hidden rounded-xl border border-separator">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator p-3">
      <div><h3 className="text-sm font-semibold">{copy.credentialPicker}</h3><p className="text-xs text-muted">{visible ? formatMessage(credentialCopy.showing, { visible: number.format(items.length), total: number.format(visible.page.total) }) : ""}</p></div>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <SearchField aria-label={credentialCopy.searchCredentials} className="min-w-0 flex-1 sm:w-80" value={query} variant="secondary" onChange={setQuery}>
          <SearchField.Group><SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon><SearchField.Input maxLength={OPERATOR_DATA_LIMITS.queryCharacters} placeholder={copy.searchHashPlaceholder} /><SearchField.ClearButton /></SearchField.Group>
        </SearchField>
        <Button aria-label={copy.refresh} isIconOnly size="sm" variant="tertiary" onPress={() => setRefreshToken((current) => current + 1)}><FontAwesomeIcon aria-hidden icon={faRotate} /></Button>
      </div>
    </div>
    {error ? <p className="px-3 py-2 text-xs text-danger" role="alert">{error}</p> : null}
    <DataGrid aria-label={copy.credentialPicker} columns={columns} contentClassName="min-w-[630px]" data={items} getRowId={(item) => item.id} selectionMode="multiple" selectionBehavior="toggle" showSelectionCheckboxes selectedKeys={new Set(selectedCredentials.map((item) => item.id))} onSelectionChange={updateSelection} scrollContainerClassName="max-h-72 overflow-auto" variant="secondary" renderEmptyState={() => <p className="px-4 py-6 text-center text-sm text-muted">{loading ? credentialCopy.loading : credentialCopy.noCredentials}</p>} />
    {visible?.page.nextCursor ? <div className="flex justify-end border-t border-separator p-3"><Button isPending={loadingMore} size="sm" variant="tertiary" onPress={() => void loadMore()}>{credentialCopy.loadMore}</Button></div> : null}
  </div>;
}

function AdvancedOptions({ copy, isOpen, query, options, optionBoolean, optionEnabled, optionText, secretOptionValues, onOpenChange, onQueryChange, onBooleanChange, onEnabledChange, onTextChange, onSecretChange, registerSecretInput }: {
  copy: CrackCopy;
  isOpen: boolean;
  query: string;
  options: readonly CrackOptionDefinition[];
  optionBoolean: ReadonlySet<string>;
  optionEnabled: ReadonlySet<string>;
  optionText: Readonly<Record<string, string>>;
  secretOptionValues: ReadonlyMap<string, string>;
  onOpenChange: (open: boolean) => void;
  onQueryChange: (value: string) => void;
  onBooleanChange: (value: Set<string>) => void;
  onEnabledChange: (value: Set<string>) => void;
  onTextChange: (value: Record<string, string>) => void;
  onSecretChange: (name: string, value: string) => void;
  registerSecretInput: (name: string, element: HTMLInputElement | null) => void;
}): React.JSX.Element {
  return <div className="rounded-xl border border-separator bg-default/35 p-4">
    <Button aria-expanded={isOpen} variant="tertiary" onPress={() => onOpenChange(!isOpen)}>{copy.advancedOptions} <span className="text-xs text-muted">({CRACK_OPTION_DEFINITIONS.length})</span></Button>
    {isOpen ? <div className="mt-4 flex flex-col gap-4">
      <p className="text-xs text-muted">{copy.advancedPathNote} {copy.advancedArrayNote}</p>
      <SearchField aria-label={copy.searchOptions} value={query} variant="secondary" onChange={onQueryChange}>
        <SearchField.Group><SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon><SearchField.Input placeholder={copy.searchOptions} /><SearchField.ClearButton /></SearchField.Group>
      </SearchField>
      <div className="max-h-96 overflow-y-auto rounded-xl border border-separator bg-surface">
        {options.map((definition) => {
          const unavailable = GUIDE_OPTIONS.has(definition.name) || DISABLED_OPTIONS.has(definition.name);
          return <div className="border-b border-separator px-4 py-3 last:border-b-0" key={definition.name}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs font-medium">--{definition.name} {definition.deprecated ? <Chip size="sm" color="warning" variant="soft">{copy.deprecated}</Chip> : null}</p>
                <p className="mt-1 text-xs text-muted">{definition.usage}</p>
                {unavailable ? <p className="mt-1 text-xs text-warning">{GUIDE_OPTIONS.has(definition.name) ? copy.guidedControl : copy.unavailableOption}</p> : null}
                {LEGACY_ALIAS_OPTIONS.has(definition.name) ? <p className="mt-1 text-xs text-muted">{copy.legacyAlias}</p> : null}
              </div>
              {definition.type === "bool" ? <Checkbox aria-label={`--${definition.name}`} isDisabled={unavailable} isSelected={optionBoolean.has(definition.name)} onChange={(checked) => {
                const next = new Set(optionBoolean);
                if (checked) next.add(definition.name); else next.delete(definition.name);
                onBooleanChange(next);
              }}><Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>{copy.enabled}</Checkbox.Content></Checkbox> :
                <div className="flex w-full flex-col gap-2 sm:max-w-56">
                  <Checkbox aria-label={`${copy.useOption} --${definition.name}`} isDisabled={unavailable} isSelected={optionEnabled.has(definition.name)} onChange={(checked) => {
                    const next = new Set(optionEnabled);
                    if (checked) next.add(definition.name); else next.delete(definition.name);
                    onEnabledChange(next);
                  }}><Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>{copy.useOption}</Checkbox.Content></Checkbox>
                  {definition.type === "stringArray" || definition.type === "stringSlice" ?
                    <TextArea aria-label={`--${definition.name}`} className="min-h-16 w-full" disabled={unavailable} placeholder={definition.default} rows={2} value={optionText[definition.name] ?? ""} variant="secondary" onChange={(event) => {
                      onTextChange({ ...optionText, [definition.name]: event.target.value });
                      onEnabledChange(new Set(optionEnabled).add(definition.name));
                    }} /> :
                    SENSITIVE_OPTIONS.has(definition.name) ?
                      <Input ref={(element) => registerSecretInput(definition.name, element)} aria-label={`--${definition.name}`} className="w-full" defaultValue={secretOptionValues.get(definition.name) ?? ""} disabled={unavailable} placeholder={definition.default} type="password" variant="secondary" onChange={(event) => {
                        onSecretChange(definition.name, event.target.value);
                        onEnabledChange(new Set(optionEnabled).add(definition.name));
                      }} /> :
                      <Input aria-label={`--${definition.name}`} className="w-full" disabled={unavailable} placeholder={definition.default} value={optionText[definition.name] ?? ""} variant="secondary" onChange={(event) => {
                        onTextChange({ ...optionText, [definition.name]: event.target.value });
                        onEnabledChange(new Set(optionEnabled).add(definition.name));
                      }} />}
                </div>}
            </div>
          </div>;
        })}
      </div>
    </div> : null}
  </div>;
}

function parseOptionText(definition: CrackOptionDefinition, value: string): CrackOptionValue | undefined {
  if (definition.type === "string") {
    if (value.startsWith('"')) {
      try { const parsed: unknown = JSON.parse(value); return typeof parsed === "string" ? parsed : undefined; } catch { return undefined; }
    }
    return value;
  }
  if (definition.type === "stringArray" || definition.type === "stringSlice") {
    if (value.trimStart().startsWith("[")) {
      try {
        const parsed: unknown = JSON.parse(value);
        return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed as string[] : undefined;
      } catch { return undefined; }
    }
    return value.split(/\r?\n/u).map((item) => item.trim()).filter(Boolean);
  }
  if (definition.type === "uintSlice") {
    const parts = value.split(/[\s,]+/u).filter(Boolean);
    const values = parts.map(Number);
    return values.every((item) => Number.isSafeInteger(item) && item >= 0 && item <= 0xffff_ffff) ? values : undefined;
  }
  if (definition.type === "int64" || definition.type === "uint64") return /^\d+$/u.test(value) ? value : undefined;
  const integer = Number(value);
  const minimum = definition.type === "int32" ? -0x8000_0000 : 0;
  const maximum = definition.type === "int32" ? 0x7fff_ffff : 0xffff_ffff;
  return Number.isSafeInteger(integer) && integer >= minimum && integer <= maximum ? integer : undefined;
}

function queryLabel(mode: QueryMode, copy: CrackCopy): string {
  switch (mode) {
    case "backend-info": return copy.backendInfo;
    case "keyspace": return copy.keyspace;
    case "total-candidates": return copy.totalCandidates;
    case "lookup": return copy.lookup;
    case "identify-mode": return copy.identify;
    case "hash-info": return copy.hashInfo;
  }
}

function fileKindLabel(kind: CrackFileKind, copy: CrackCopy): string {
  return kind === "wordlist" ? copy.wordlist : kind === "rules" ? copy.rules : copy.hcstat2;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function CrackJobsPanel({ active, backendIdentity, copy, isConnected, onInventoryChanged, refreshToken }: {
  active: boolean;
  backendIdentity: string;
  copy: CrackCopy;
  isConnected: boolean;
  onInventoryChanged: () => void;
  refreshToken: number;
}): React.JSX.Element {
  const language = useApplicationLanguage();
  const [jobs, setJobs] = useState<CrackJobSummary[]>([]);
  const [top, setTop] = useState<CrackTopSnapshot>();
  const [selectedId, setSelectedId] = useState<string>();
  const [detail, setDetail] = useState<CrackJobDetail>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [filter, setFilter] = useState("all");
  const [pollIntervalMs, setPollIntervalMs] = useState(3_000);
  const [timeoutText, setTimeoutText] = useState("60");
  const [pendingAction, setPendingAction] = useState<CrackJobAction>();
  const [removeTarget, setRemoveTarget] = useState<CrackJobSummary>();
  const [actionTarget, setActionTarget] = useState<{ job: CrackJobSummary; action: "pause" | "cancel" }>();
  const [revealed, setRevealed] = useState<CrackResultReveal>();
  const [revealing, setRevealing] = useState<string>();
  const revealedRef = useRef<CrackResultReveal | undefined>(undefined);
  revealedRef.current = revealed;
  const revealSequence = useRef(0);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const resultCounts = useRef<string | undefined>(undefined);
  const onInventoryChangedRef = useRef(onInventoryChanged);
  onInventoryChangedRef.current = onInventoryChanged;
  const identityRef = useRef(backendIdentity);
  identityRef.current = backendIdentity;

  const clearRevealed = useCallback(() => {
    revealSequence.current += 1;
    revealedRef.current?.plaintext.fill(0);
    revealedRef.current = undefined;
    setRevealed(undefined);
  }, []);

  useEffect(() => {
    clearRevealed();
  }, [selectedId, clearRevealed]);

  useEffect(() => {
    if (!active) clearRevealed();
  }, [active, backendIdentity, clearRevealed]);

  useEffect(() => {
    const onBlur = () => clearRevealed();
    window.addEventListener("blur", onBlur);
    return () => { window.removeEventListener("blur", onBlur); clearRevealed(); };
  }, [clearRevealed]);

  const refresh = useCallback(async (current: () => boolean): Promise<void> => {
    const timeoutSeconds = Number(timeoutText);
    if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 86_400) {
      if (current()) { setError(copy.invalidTimeout); setLoading(false); }
      return;
    }
    try {
      const [jobResult, topResult, detailResult] = await Promise.all([
        window.sliver.listCrackJobs({ timeoutSeconds }),
        window.sliver.getCrackTop(),
        selectedId ? window.sliver.getCrackJob(selectedId, { timeoutSeconds }) : Promise.resolve(undefined),
      ]);
      if (!current()) return;
      if (!jobResult.ok || !jobResult.value) {
        setError(jobResult.error ?? copy.failure);
      } else {
        setError(undefined);
        setJobs(jobResult.value);
        const signature = jobResult.value.map((job) => `${job.id}:${job.resultCount}`).join(";");
        if (resultCounts.current !== undefined && resultCounts.current !== signature) onInventoryChangedRef.current();
        resultCounts.current = signature;
      }
      if (topResult.ok && topResult.value) setTop(topResult.value);
      if (detailResult?.ok && detailResult.value) setDetail(detailResult.value);
    } catch (caught) {
      if (current()) setError(errorMessage(caught));
    } finally {
      if (current()) setLoading(false);
    }
  }, [copy.failure, copy.invalidTimeout, selectedId, timeoutText]);

  useEffect(() => {
    if (!active || !isConnected) return;
    let current = true;
    setLoading(true);
    void refresh(() => current);
    const timer = window.setInterval(() => { void refresh(() => current); }, pollIntervalMs);
    return () => { current = false; window.clearInterval(timer); };
  }, [active, isConnected, pollIntervalMs, refresh, refreshToken]);

  async function control(action: CrackJobAction, id: string): Promise<boolean> {
    if (pendingAction) return false;
    const identity = identityRef.current;
    setPendingAction(action);
    try {
      const result = await window.sliver.controlCrackJob({ id, action });
      if (identity !== identityRef.current) return false;
      if (!result.ok) {
        toast.danger(copy.failure, { description: result.error });
        return false;
      }
      if (action === "remove") {
        setRemoveTarget(undefined);
        if (selectedId === id) { setSelectedId(undefined); setDetail(undefined); }
      }
      setLoading(true);
      await refresh(() => identity === identityRef.current);
      return true;
    } catch (caught) {
      if (identity === identityRef.current) toast.danger(copy.failure, { description: errorMessage(caught) });
      return false;
    } finally {
      if (identity === identityRef.current) setPendingAction(undefined);
    }
  }

  async function revealResult(resultId: string): Promise<void> {
    if (!selectedId || revealing) return;
    clearRevealed();
    const jobId = selectedId;
    const sequence = ++revealSequence.current;
    const identity = identityRef.current;
    setRevealing(resultId);
    try {
      const result = await window.sliver.revealCrackResult({ jobId, resultId });
      if (identity !== identityRef.current || selectedIdRef.current !== jobId || sequence !== revealSequence.current) {
        result.value?.plaintext.fill(0);
        return;
      }
      if (!result.ok || !result.value || result.value.resultId !== resultId) {
        result.value?.plaintext.fill(0);
        toast.danger(copy.failure, { description: result.error });
        return;
      }
      revealedRef.current = result.value;
      setRevealed(result.value);
    } catch (caught) {
      if (identity === identityRef.current) toast.danger(copy.failure, { description: errorMessage(caught) });
    } finally {
      if (identity === identityRef.current) setRevealing(undefined);
    }
  }

  async function copyResult(resultId: string): Promise<void> {
    if (!selectedId) return;
    try {
      const result = await window.sliver.copyCrackResult({ jobId: selectedId, resultId });
      if (!result.ok || !result.value) toast.danger(copy.failure, { description: result.error });
      else toast.success(copy.copied, { description: formatMessage(copy.clipboardClears, { when: formatDate(result.value.expiresAt, language) }) });
    } catch (caught) {
      toast.danger(copy.failure, { description: errorMessage(caught) });
    }
  }

  const filteredJobs = filter === "all" ? jobs : jobs.filter((job) => job.status === filter);

  return <div className="flex flex-col gap-6">
    {selectedId ? <CrackJobDetailsPage
      copy={copy}
      detail={detail}
      language={language}
      loading={loading}
      pendingAction={pendingAction}
      revealed={revealed}
      revealing={revealing}
      selectedId={selectedId}
      top={top}
      onBack={() => { setSelectedId(undefined); setDetail(undefined); }}
      onControl={(action, id) => { void control(action, id); }}
      onCopy={(id) => { void copyResult(id); }}
      onHide={clearRevealed}
      onRefresh={() => { setLoading(true); void refresh(() => true); }}
      onRemove={setRemoveTarget}
      onReveal={(id) => { void revealResult(id); }}
      onRequestAction={setActionTarget}
    /> : <div className="flex min-w-0 flex-col gap-6">
      <Card variant="secondary">
        <Card.Header className="flex-row flex-wrap items-center justify-between gap-3">
          <div><Card.Title>{copy.dashboard}</Card.Title><Card.Description>{top?.observedAt ? formatDate(top.observedAt, language) : copy.refresh}</Card.Description></div>
          <div className="flex flex-wrap items-end justify-end gap-2">
            <TextField className="w-44 min-w-max" value={timeoutText} variant="secondary" onChange={setTimeoutText}><Label>{copy.timeoutSeconds}</Label><Input max={86400} min={1} type="number" /></TextField>
            <Select aria-label={copy.pollInterval} className="w-28" value={String(pollIntervalMs)} variant="secondary" onChange={(value) => setPollIntervalMs(Number(value))}>
              <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
              <Select.Popover><ListBox>{[250, 1000, 3000, 5000, 10000].map((milliseconds) => <ListBox.Item id={String(milliseconds)} key={milliseconds} textValue={`${milliseconds / 1000} s`}>{milliseconds / 1000} s<ListBox.ItemIndicator /></ListBox.Item>)}</ListBox></Select.Popover>
            </Select>
            <Tooltip delay={350}><Button aria-label={copy.refresh} isIconOnly isPending={loading} variant="tertiary" onPress={() => { setLoading(true); void refresh(() => true); }}><FontAwesomeIcon aria-hidden icon={faRotate} /></Button><Tooltip.Content>{copy.refresh}</Tooltip.Content></Tooltip>
          </div>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          {top ? <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-separator bg-default/35 p-3"><p className="text-xs text-muted">{copy.stations}</p><p className="mt-1 text-xl font-semibold">{top.stations.length}</p></div>
              <div className="rounded-xl border border-separator bg-default/35 p-3"><p className="text-xs text-muted">{copy.jobs}</p><p className="mt-1 text-xl font-semibold">{top.jobs.filter((job) => job.status === "in-progress").length}</p></div>
            </div>
            <div className="max-h-72 overflow-y-auto">
              {top.stations.map((station) => <div className="flex items-center justify-between gap-3 border-b border-separator py-2 text-sm last:border-0" key={station.id}><span className="truncate">{station.name || station.hostUuid}</span><span className="text-xs text-muted">{station.state}</span></div>)}
              {top.jobs.filter((job) => job.status === "in-progress").flatMap((job) => job.tasks.map((task) => <div className="border-b border-separator py-2 text-xs last:border-0" key={task.id}>
                <div className="flex items-center justify-between gap-3"><span className="truncate font-mono">{job.id.slice(0, 8)} · {task.hostUuid.slice(0, 8)}</span><span className="text-muted">{task.progressCurrent} / {task.progressTotal}</span></div>
                {task.devices.length > 0 ? <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted">{task.devices.map((device) => <span key={device.id}>#{device.id}{device.speedAvailable ? ` · ${device.speed} H/s` : ""}{device.temperatureAvailable ? ` · ${device.temperature}°C` : ""}{device.utilizationAvailable ? ` · ${device.utilization}%` : ""}</span>)}</div> : null}
              </div>))}
            </div>
          </> : <p className="text-sm text-muted">{loading ? <FontAwesomeIcon aria-hidden className="mr-2" icon={faCircleNotch} spin /> : null}{error || copy.refresh}</p>}
        </Card.Content>
      </Card>
      <Card variant="secondary">
        <Card.Header className="flex-row items-center justify-between gap-3"><Card.Title>{copy.jobs}</Card.Title>
          <Select aria-label={copy.jobs} className="w-44" value={filter} variant="secondary" onChange={(value) => setFilter(String(value))}>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover><ListBox>
              {["all", "in-progress", "paused", "completed", "failed", "cancelled"].map((status) => <ListBox.Item id={status} key={status} textValue={status}>{status}<ListBox.ItemIndicator /></ListBox.Item>)}
            </ListBox></Select.Popover>
          </Select>
        </Card.Header>
        <Card.Content className="p-0">
          {error ? <p className="px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}
          {filteredJobs.length === 0 ? <p className="px-4 py-8 text-center text-sm text-muted">{copy.noJobs}</p> :
            <div className="max-h-[580px] overflow-y-auto">{filteredJobs.map((job) => <button aria-label={`${copy.jobDetails}: ${job.id}`} className={`flex w-full cursor-[var(--cursor-interactive)] items-start justify-between gap-4 border-b border-separator px-4 py-3 text-left last:border-0 hover:bg-default/40 ${selectedId === job.id ? "bg-default/45" : ""}`} key={job.id} onClick={() => { setSelectedId(job.id); setDetail(undefined); }} type="button">
              <span className="min-w-0"><span className="block truncate font-mono text-xs">{job.id}</span><span className="mt-1 block text-xs text-muted">{formatDate(job.createdAt, language)}</span></span>
              <span className="flex shrink-0 items-center gap-2"><Chip size="sm" color={statusColor(job.status)} variant="soft">{job.status}</Chip><span className="text-xs text-muted">{job.resultCount}</span></span>
            </button>)}</div>}
        </Card.Content>
      </Card>
    </div>}
    <ConfirmDialog isOpen={Boolean(removeTarget)} title={copy.removeJobQuestion} description={copy.removeJobDescription} confirmLabel={copy.remove} isPending={pendingAction === "remove"} onConfirm={() => removeTarget ? control("remove", removeTarget.id) : Promise.resolve(false)} onOpenChange={(open) => { if (!open) setRemoveTarget(undefined); }} />
    <ConfirmDialog isOpen={Boolean(actionTarget)} title={actionTarget?.action === "pause" ? copy.pauseJobQuestion : copy.cancelJobQuestion} description={actionTarget?.action === "pause" ? copy.pauseJobDescription : copy.cancelJobDescription} confirmLabel={actionTarget?.action === "pause" ? copy.pause : copy.cancelJob} isPending={pendingAction === actionTarget?.action} onConfirm={async () => {
      if (!actionTarget) return false;
      const success = await control(actionTarget.action, actionTarget.job.id);
      if (success) setActionTarget(undefined);
      return success;
    }} onOpenChange={(open) => { if (!open) setActionTarget(undefined); }} />
  </div>;
}

function CrackJobDetailsPage({ copy, detail, language, loading, pendingAction, revealed, revealing, selectedId, top,
  onBack, onControl, onCopy, onHide, onRefresh, onRemove, onReveal, onRequestAction }: {
  copy: CrackCopy;
  detail: CrackJobDetail | undefined;
  language: string;
  loading: boolean;
  pendingAction: CrackJobAction | undefined;
  revealed: CrackResultReveal | undefined;
  revealing: string | undefined;
  selectedId: string;
  top: CrackTopSnapshot | undefined;
  onBack: () => void;
  onControl: (action: CrackJobAction, id: string) => void;
  onCopy: (resultId: string) => void;
  onHide: () => void;
  onRefresh: () => void;
  onRemove: (job: CrackJobSummary) => void;
  onReveal: (resultId: string) => void;
  onRequestAction: (target: { job: CrackJobSummary; action: "pause" | "cancel" }) => void;
}): React.JSX.Element {
  const liveJob = top?.jobs.find((job) => job.id === selectedId);
  const liveTasks = new Map(liveJob?.tasks.map((task) => [task.id, task]) ?? []);
  const workTasks = detail?.tasks.filter((task) => task.kind !== "keyspace") ?? [];
  const singleTask = workTasks.length === 1 ? workTasks[0] : undefined;
  const progress = singleTask ? exactCrackProgress(liveTasks.get(singleTask.id)) : undefined;
  const hashRate = totalCrackRate(workTasks, liveTasks);
  const activeTasks = workTasks.filter((task) => task.state === "running");
  const estimatedStop = activeTasks.find((task) => task.estimatedStop)?.estimatedStop;
  const lastUpdatedAt = liveJob && top?.observedAt ? top.observedAt : detail?.updatedAt;

  return <div className="flex min-w-0 flex-col gap-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <Button size="sm" variant="ghost" onPress={onBack}><FontAwesomeIcon aria-hidden icon={faArrowLeft} />{copy.backToJobs}</Button>
        <div className="mt-4 flex flex-wrap items-center gap-3"><h2 className="text-2xl font-semibold tracking-tight">{copy.jobDetails}</h2>{detail ? <Chip size="sm" color={statusColor(detail.status)} variant="soft">{detail.status}</Chip> : null}</div>
        <p className="mt-1 break-all font-mono text-xs text-muted">{selectedId}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {detail?.status === "in-progress" ? <>
          <Button isPending={pendingAction === "pause"} size="sm" variant="secondary" onPress={() => onRequestAction({ job: detail, action: "pause" })}>{copy.pause}</Button>
          <Button isPending={pendingAction === "cancel"} size="sm" variant="danger-soft" onPress={() => onRequestAction({ job: detail, action: "cancel" })}>{copy.cancel}</Button>
        </> : null}
        {detail?.status === "paused" ? <>
          <Button isPending={pendingAction === "resume"} size="sm" variant="secondary" onPress={() => onControl("resume", detail.id)}>{copy.resume}</Button>
          <Button isPending={pendingAction === "cancel"} size="sm" variant="danger-soft" onPress={() => onRequestAction({ job: detail, action: "cancel" })}>{copy.cancel}</Button>
        </> : null}
        {detail && ["completed", "failed", "cancelled"].includes(detail.status) ? <Button size="sm" variant="danger-soft" onPress={() => onRemove(detail)}>{copy.remove}</Button> : null}
        <Tooltip delay={350}><Button aria-label={copy.refresh} isIconOnly isPending={loading} variant="tertiary" onPress={onRefresh}><FontAwesomeIcon aria-hidden icon={faRotate} /></Button><Tooltip.Content>{copy.refresh}</Tooltip.Content></Tooltip>
      </div>
    </div>
    {detail ? <>
      {detail.error ? <p className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">{detail.error}</p> : null}
      <Card variant="secondary">
        <Card.Header><Card.Title>{copy.jobProgress}</Card.Title></Card.Header>
        <Card.Content className="flex flex-col gap-6">
          {progress !== undefined || detail.status === "in-progress" ? <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium">{copy.keyspaceProgress}</span>
              <span className="font-mono text-lg font-semibold tabular-nums">{progress === undefined ? "—" : `${new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(progress)}%`}</span>
            </div>
            <ProgressBar aria-label={copy.keyspaceProgress} isIndeterminate={progress === undefined} value={progress ?? 0}>
              <ProgressBar.Track className="h-2.5 rounded-full"><ProgressBar.Fill className="rounded-full" /></ProgressBar.Track>
            </ProgressBar>
            <p className="text-xs text-muted">{singleTask && singleTask.progressTotal ? `${copy.candidatesProcessed}: ${formatCrackCount(singleTask.progressCurrent, language)} / ${formatCrackCount(singleTask.progressTotal, language)}` : copy.progressUnavailable}</p>
            <p className="text-xs text-muted">{copy.progressContext}</p>
          </div> : <p className="text-sm text-muted">{copy.progressUnavailable}</p>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <CrackMetric icon={faHashtag} label={copy.jobKeyspace} value={formatCrackCount(detail.keyspace, language)} />
            <CrackMetric icon={faBolt} label={copy.hashRate} value={hashRate > 0n ? formatBenchmarkRate(hashRate.toString(), language) : "—"} />
            <CrackMetric icon={faComputer} label={copy.activeTasks} value={new Intl.NumberFormat(language).format(activeTasks.length)} />
            <CrackMetric icon={faBullseye} label={copy.results} value={formatCrackCount(detail.resultCount, language)} />
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-separator pt-4 text-xs text-muted">
            <span>{copy.lastUpdated}: {lastUpdatedAt ? formatDate(lastUpdatedAt, language) : "—"}</span>
            {estimatedStop ? <span><FontAwesomeIcon aria-hidden className="mr-1" icon={faClock} />{copy.estimatedStop}: {formatEpochSeconds(estimatedStop, language)}</span> : null}
          </div>
        </Card.Content>
      </Card>
      <Card variant="secondary">
        <Card.Header><Card.Title>{copy.tasks}</Card.Title><Card.Description>{workTasks.length}</Card.Description></Card.Header>
        <Card.Content className="divide-y divide-separator p-0">
          {workTasks.length === 0 ? <p className="px-5 py-6 text-sm text-muted">—</p> : workTasks.map((task) => {
            const liveTask = liveTasks.get(task.id);
            const taskProgress = exactCrackProgress(liveTask);
            const station = top?.stations.find((candidate) => candidate.hostUuid === task.hostUuid);
            const speed = totalCrackRate([task], liveTasks);
            return <div className="space-y-3 px-5 py-4" key={task.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0"><p className="font-medium">{station?.name || task.hostUuid || task.id.slice(0, 8)}</p><p className="mt-1 break-all font-mono text-xs text-muted">{task.id}</p></div>
                <Chip size="sm" variant="soft">{task.state}</Chip>
              </div>
              {workTasks.length > 1 && (taskProgress !== undefined || task.state === "running") ? <ProgressBar aria-label={`${copy.taskProgress}: ${task.id}`} isIndeterminate={taskProgress === undefined} size="sm" value={taskProgress ?? 0}><ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track></ProgressBar> : null}
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                {task.progressTotal ? <span className="font-mono tabular-nums">{copy.candidatesProcessed}: {formatCrackCount(task.progressCurrent, language)} / {formatCrackCount(task.progressTotal, language)}</span> : null}
                {speed > 0n ? <span><FontAwesomeIcon aria-hidden className="mr-1" icon={faBolt} />{formatBenchmarkRate(speed.toString(), language)}</span> : null}
                {task.temperatureC !== null ? <span>{task.temperatureC}°C</span> : null}
                {task.estimatedStop ? <span>{copy.estimatedStop}: {formatEpochSeconds(task.estimatedStop, language)}</span> : null}
              </div>
              {task.error ? <p className="text-xs text-danger">{task.error}</p> : null}
            </div>;
          })}
        </Card.Content>
      </Card>
      <Card variant="secondary">
        <Card.Header><Card.Title>{copy.results}</Card.Title><Card.Description>{formatCrackCount(detail.resultCount, language)}</Card.Description></Card.Header>
        <Card.Content className="p-0">
          {detail.results.length === 0 ? <p className="px-5 py-6 text-sm text-muted">—</p> : detail.results.map((result) => <div className="border-b border-separator px-5 py-4 last:border-0" key={result.id}>
            <p className="truncate font-mono text-xs text-muted">{result.credentialId || result.hashFingerprint || result.id}</p>
            <div className="mt-2 flex items-center justify-between gap-2"><span className="min-w-0 break-all font-mono text-xs">{revealed?.resultId === result.id ? SECRET_DECODER.decode(revealed.plaintext) : copy.secretRedacted}</span>
              <div className="flex shrink-0 gap-1">
                <Tooltip delay={350}><Button aria-label={revealed?.resultId === result.id ? copy.hide : copy.reveal} isDisabled={!result.hasPlaintext} isIconOnly isPending={revealing === result.id} size="sm" variant="ghost" onPress={() => { if (revealed?.resultId === result.id) onHide(); else onReveal(result.id); }}><FontAwesomeIcon aria-hidden icon={revealed?.resultId === result.id ? faEyeSlash : faEye} /></Button><Tooltip.Content>{revealed?.resultId === result.id ? copy.hide : copy.reveal}</Tooltip.Content></Tooltip>
                <Tooltip delay={350}><Button aria-label={copy.copy} isDisabled={!result.hasPlaintext} isIconOnly size="sm" variant="ghost" onPress={() => onCopy(result.id)}><FontAwesomeIcon aria-hidden icon={faCopy} /></Button><Tooltip.Content>{copy.copy}</Tooltip.Content></Tooltip>
              </div>
            </div>
          </div>)}
        </Card.Content>
      </Card>
    </> : <Card variant="secondary"><Card.Content className="py-12 text-center text-sm text-muted">{loading ? <FontAwesomeIcon aria-hidden className="mr-2" icon={faCircleNotch} spin /> : null}{copy.refresh}</Card.Content></Card>}
  </div>;
}

function CrackMetric({ icon, label, value }: { icon: IconDefinition; label: string; value: string }): React.JSX.Element {
  return <div className="rounded-xl border border-separator bg-default/35 px-4 py-3">
    <p className="flex items-center gap-2 text-xs text-muted"><FontAwesomeIcon aria-hidden icon={icon} />{label}</p>
    <p className="mt-2 break-all font-mono text-xl font-semibold tabular-nums">{value}</p>
  </div>;
}

function exactCrackProgress(task: CrackTopTask | undefined): number | undefined {
  if (!task?.progressExact || !/^\d+$/u.test(task.progressCurrent) || !/^\d+$/u.test(task.progressTotal)) return undefined;
  const total = BigInt(task.progressTotal);
  if (total === 0n) return undefined;
  const current = BigInt(task.progressCurrent);
  const bounded = current > total ? total : current;
  return Number((bounded * 10_000n + total / 2n) / total) / 100;
}

function totalCrackRate(tasks: CrackTaskSummary[], liveTasks: ReadonlyMap<string, CrackTopTask>): bigint {
  return tasks.reduce((sum, task) => {
    const devices = liveTasks.get(task.id)?.devices.filter((device) => device.speedAvailable) ?? [];
    if (devices.length > 0) return sum + devices.reduce((deviceSum, device) => deviceSum + parseCrackCount(device.speed), 0n);
    return sum + parseCrackCount(task.speed);
  }, 0n);
}

function parseCrackCount(value: string): bigint {
  return /^\d+$/u.test(value) ? BigInt(value) : 0n;
}

function formatCrackCount(value: string, language: string): string {
  return /^\d+$/u.test(value) ? new Intl.NumberFormat(language).format(BigInt(value)) : "—";
}

function CrackResourcesPanel({ active, backendIdentity, copy, hashTypes, isConnected, refreshToken }: {
  active: boolean;
  backendIdentity: string;
  copy: CrackCopy;
  hashTypes: readonly CredentialHashTypeOption[];
  isConnected: boolean;
  refreshToken: number;
}): React.JSX.Element {
  const language = useApplicationLanguage();
  const hashTypeLabels = useMemo(() => new Map(hashTypes.map(({ value, label }) => [String(value), label])), [hashTypes]);
  const [stations, setStations] = useState<CrackStationSummary[]>([]);
  const [benchmarks, setBenchmarks] = useState<CrackBenchmarkSummary[]>([]);
  const [benchmarkAll, setBenchmarkAll] = useState(false);
  const [showStationBenchmarks, setShowStationBenchmarks] = useState(false);
  const [kind, setKind] = useState<CrackFileKind>("wordlist");
  const [catalog, setCatalog] = useState<CrackFileCatalog>();
  const [fileName, setFileName] = useState("");
  const [adding, setAdding] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<CrackFileSummary>();
  const [removing, setRemoving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ fileName: string; sentBytes: number; totalBytes: number; state: string }>();
  const [error, setError] = useState<string>();
  const identityRef = useRef(backendIdentity);
  identityRef.current = backendIdentity;

  const refresh = useCallback(async (current: () => boolean): Promise<void> => {
    try {
      const [stationResult, benchmarkResult, fileResult] = await Promise.all([
        window.sliver.listCrackStations(),
        window.sliver.listCrackBenchmarks({ all: benchmarkAll }),
        window.sliver.listCrackFiles(kind),
      ]);
      if (!current()) return;
      if (stationResult.ok && stationResult.value) setStations(stationResult.value);
      if (benchmarkResult.ok && benchmarkResult.value) setBenchmarks(benchmarkResult.value);
      if (fileResult.ok && fileResult.value) setCatalog(fileResult.value);
      setError([stationResult, benchmarkResult, fileResult].find((result) => !result.ok)?.error);
    } catch (caught) {
      if (current()) setError(errorMessage(caught));
    }
  }, [benchmarkAll, kind]);

  useEffect(() => {
    if (!active || !isConnected) return;
    let current = true;
    void refresh(() => current);
    return () => { current = false; };
  }, [active, isConnected, refresh, refreshToken]);

  useEffect(() => {
    if (!active) return;
    const unsubscribe = window.sliver.onCrackFileUploadProgress((event) => {
      if (event.kind === kind) setUploadProgress(event);
    });
    return unsubscribe;
  }, [active, kind]);

  async function addFile(): Promise<void> {
    if (adding) return;
    const identity = identityRef.current;
    setAdding(true);
    setUploadProgress(undefined);
    try {
      const result = await window.sliver.addCrackFile({ kind, ...(fileName.trim() ? { name: fileName.trim() } : {}) });
      if (identity !== identityRef.current) return;
      if (!result.ok) {
        toast.danger(copy.failure, { description: result.error });
        return;
      }
      if (result.value?.selected) {
        setFileName("");
        await refresh(() => identity === identityRef.current);
      }
    } catch (caught) {
      if (identity === identityRef.current) toast.danger(copy.failure, { description: errorMessage(caught) });
    } finally {
      if (identity === identityRef.current) setAdding(false);
    }
  }

  async function removeFile(): Promise<boolean> {
    if (!removeTarget || removing) return false;
    const identity = identityRef.current;
    setRemoving(true);
    try {
      const result = await window.sliver.removeCrackFile({ kind: removeTarget.kind, id: removeTarget.id });
      if (identity !== identityRef.current) return false;
      if (!result.ok) {
        toast.danger(copy.failure, { description: result.error });
        return false;
      }
      setRemoveTarget(undefined);
      await refresh(() => identity === identityRef.current);
      return true;
    } catch (caught) {
      if (identity === identityRef.current) toast.danger(copy.failure, { description: errorMessage(caught) });
      return false;
    } finally {
      if (identity === identityRef.current) setRemoving(false);
    }
  }

  return <div className="flex flex-col gap-6">
    {error ? <p className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}
    <div className="grid gap-6 xl:grid-cols-2">
      <Card variant="secondary">
        <Card.Header className="flex-row items-center justify-between gap-3"><Card.Title>{copy.stations}</Card.Title><Button aria-label={copy.refresh} isIconOnly size="sm" variant="tertiary" onPress={() => void refresh(() => true)}><FontAwesomeIcon aria-hidden icon={faRotate} /></Button></Card.Header>
        <Card.Content className="max-h-80 overflow-y-auto">
          <Checkbox isSelected={showStationBenchmarks} onChange={setShowStationBenchmarks}><Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>{copy.showStationBenchmarks}</Checkbox.Content></Checkbox>
          {stations.length === 0 ? <p className="text-sm text-muted">—</p> : stations.map((station) => <div className="border-b border-separator py-3 last:border-0" key={station.id}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-default text-muted">
                  <FontAwesomeIcon aria-hidden className="size-4" icon={STATION_OS_ICONS.get(station.os.trim().toLowerCase()) ?? faComputer} />
                </span>
                <p className="truncate font-medium" title={station.name || station.hostUuid}>{station.name || station.hostUuid}</p>
              </div>
              <Chip className="shrink-0" size="sm" variant="soft">{station.state}</Chip>
            </div>
            <p className="mt-1 text-xs text-muted">{station.hashcatVersion} · {station.os}/{station.arch} · {station.hostUuid}</p>
            {station.devices.map((device) => <p className="mt-1 text-xs text-muted" key={`${station.id}:${device.backend}:${device.backendDeviceId}`}>{device.backend} #{device.backendDeviceId} · {device.name} · {formatBytes(device.memoryFree, language)} / {formatBytes(device.memoryTotal, language)}</p>)}
            {showStationBenchmarks ? <BenchmarkRateRows benchmarks={station.benchmarks} className="mt-2" copy={copy} hashTypeLabels={hashTypeLabels} language={language} /> : null}
          </div>)}
        </Card.Content>
      </Card>
      <Card variant="secondary">
        <Card.Header><Card.Title>{copy.benchmarks}</Card.Title></Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <Checkbox isSelected={benchmarkAll} onChange={setBenchmarkAll}><Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>{copy.showAllBenchmarks}</Checkbox.Content></Checkbox>
          <div className="max-h-72 overflow-y-auto">{benchmarks.length === 0 ? <p className="text-sm text-muted">—</p> : benchmarks.map((item) => <div className="border-b border-separator py-2 last:border-0" key={item.hostUuid}>
            <p className="text-sm font-medium">{item.name || item.hostUuid}</p><p className="text-xs text-muted">{item.hashcatVersion} · {item.online ? "online" : "offline"} · {Object.keys(item.benchmarks).length} {copy.benchmarks}</p>
            <BenchmarkRateRows benchmarks={item.benchmarks} className="mt-1" copy={copy} hashTypeLabels={hashTypeLabels} language={language} />
          </div>)}</div>
        </Card.Content>
      </Card>
    </div>
    <Card variant="secondary">
      <Card.Header><Card.Title>{copy.files}</Card.Title><Card.Description>{catalog ? `${formatBytes(catalog.currentDiskUsage, language)} / ${formatBytes(catalog.maxDiskUsage, language)}` : ""}</Card.Description></Card.Header>
      <Card.Content className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {FILE_KINDS.map((item) => <Button aria-pressed={kind === item} key={item} size="sm" variant={kind === item ? "secondary" : "ghost"} onPress={() => setKind(item)}>{fileKindLabel(item, copy)}</Button>)}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <TextField className="w-full sm:max-w-xs" value={fileName} variant="secondary" onChange={setFileName}><Label>{copy.name}</Label><Input maxLength={64} /></TextField>
          <Button isDisabled={!isConnected} isPending={adding} onPress={() => void addFile()}><FontAwesomeIcon aria-hidden icon={faFileArrowUp} /> {copy.addFile}</Button>
        </div>
        {uploadProgress ? <div className="flex items-center gap-3"><p className="text-xs text-muted" role="status">{uploadProgress.fileName}: {formatBytes(String(uploadProgress.sentBytes), language)} / {formatBytes(String(uploadProgress.totalBytes), language)} · {uploadProgress.state === "unknown" ? copy.uploadUnknown : uploadProgress.state}</p>{uploadProgress.state === "uploading" ? <Button size="sm" variant="danger-soft" onPress={() => void window.sliver.cancelCrackFileUpload().then((result) => { if (!result.ok) toast.danger(copy.failure, { description: result.error }); })}>{copy.cancel}</Button> : null}</div> : null}
        {catalog?.items.length ? <div className="max-h-96 overflow-y-auto rounded-xl border border-separator">{catalog.items.map((file) => <div className="flex items-start justify-between gap-4 border-b border-separator px-4 py-3 last:border-0" key={file.id}>
          <div className="min-w-0"><p className="truncate text-sm font-medium">{file.name}</p><p className="mt-1 truncate font-mono text-[11px] text-muted">{crackFileUri(file)}</p><p className="mt-1 text-xs text-muted">{formatBytes(file.sizeBytes, language)} · {formatDate(file.createdAt, language)}</p></div>
          <Tooltip delay={350}><Button aria-label={`${copy.removeFile}: ${file.name}`} isIconOnly size="sm" variant="danger-soft" onPress={() => setRemoveTarget(file)}><FontAwesomeIcon aria-hidden icon={faTrash} /></Button><Tooltip.Content>{copy.removeFile}</Tooltip.Content></Tooltip>
        </div>)}</div> : <p className="py-8 text-center text-sm text-muted">{copy.noFiles}</p>}
      </Card.Content>
    </Card>
    <ConfirmDialog isOpen={Boolean(removeTarget)} title={copy.removeFileQuestion} description={removeTarget?.name || ""} confirmLabel={copy.removeFile} isPending={removing} onConfirm={removeFile} onOpenChange={(open) => { if (!open) setRemoveTarget(undefined); }} />
  </div>;
}

function BenchmarkRateRows({ benchmarks, className, copy, hashTypeLabels, language }: {
  benchmarks: Readonly<Record<string, string>>;
  className: string;
  copy: CrackCopy;
  hashTypeLabels: ReadonlyMap<string, string>;
  language: string;
}): React.JSX.Element {
  return <div className={`${className} max-h-32 space-y-1 overflow-y-auto text-xs`}>
    {Object.entries(benchmarks).map(([mode, speed]) => <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3" key={mode}>
      <div className="min-w-0">
        <span className="font-medium">{hashTypeLabels.get(mode) ?? copy.unknownHashType}</span>
        <span className="ml-1.5 whitespace-nowrap font-mono text-muted">· {formatMessage(copy.modeNumber, { mode })}</span>
      </div>
      <span className="whitespace-nowrap text-right font-mono tabular-nums text-muted" title={`${speed} H/s`}>{formatBenchmarkRate(speed, language)}</span>
    </div>)}
  </div>;
}

function formatBenchmarkRate(rate: string, language: string): string {
  if (!/^\d+$/.test(rate)) return `${rate} H/s`;
  const value = BigInt(rate);
  const units = ["H/s", "kH/s", "MH/s", "GH/s", "TH/s", "PH/s", "EH/s"];
  let divisor = 1n;
  let unit = 0;
  while (unit < units.length - 1 && value >= divisor * 1000n) {
    divisor *= 1000n;
    unit += 1;
  }
  if (unit === 0) return `${new Intl.NumberFormat(language).format(Number(value))} H/s`;
  let hundredths = (value * 100n + divisor / 2n) / divisor;
  if (hundredths >= 100000n && unit < units.length - 1) {
    divisor *= 1000n;
    unit += 1;
    hundredths = (value * 100n + divisor / 2n) / divisor;
  }
  const amount = new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(Number(hundredths) / 100);
  return `${amount} ${units[unit]}`;
}

function statusColor(status: CrackJobSummary["status"]): "success" | "warning" | "danger" | "default" {
  if (status === "completed") return "success";
  if (status === "paused") return "warning";
  if (status === "failed" || status === "cancelled") return "danger";
  return "default";
}

function formatDate(value: string, language: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(date) : value;
}

function formatEpochSeconds(value: string, language: string): string {
  const milliseconds = Number(value) * 1000;
  return Number.isFinite(milliseconds) && milliseconds >= 0 && milliseconds <= 8.64e15
    ? formatDate(new Date(milliseconds).toISOString(), language)
    : value;
}

function formatBytes(value: string, language: string): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes)) return value;
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let amount = bytes;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index += 1; }
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: index > 0 ? 1 : 0 }).format(amount)} ${units[index]}`;
}
