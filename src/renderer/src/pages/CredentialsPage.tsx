import { useCallback, useEffect, useRef, useState } from "react";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faChevronDown,
  faCircleNotch,
  faCopy,
  faEye,
  faEyeSlash,
  faKey,
  faLock,
  faMagnifyingGlass,
  faPlus,
  faRotate,
  faShieldHalved,
  faTrash,
  faUnlockKeyhole,
} from "@fortawesome/free-solid-svg-icons";
import {
  Button,
  Card,
  Chip,
  Description,
  Input,
  Label,
  ListBox,
  Modal,
  SearchField,
  Select,
  ScrollShadow,
  TextField,
  Tooltip,
  Tabs,
  toast,
} from "@heroui/react";
import { DataGrid } from "@heroui-pro/react/data-grid";
import type { DataGridColumn } from "@heroui-pro/react/data-grid";
import { EmptyState } from "@heroui-pro/react/empty-state";

import type { SliverSnapshot } from "../../../shared/contracts";
import {
  OPERATOR_DATA_LIMITS,
  type CredentialCatalogPage,
  type CredentialClipboardResult,
  type CredentialHashTypeOption,
  type CredentialKindFilter,
  type CredentialSecretField,
  type CredentialSecretReveal,
  type CredentialSummary,
  type OperatorDataPageSummary,
} from "../../../shared/operator-data-contracts";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { CREDENTIALS_COPY, type CredentialsCopy } from "../i18n/credentials-copy";
import { CRACK_COPY } from "../i18n/crack-copy";
import { formatMessage } from "../i18n/messages";
import { CrackWorkspace } from "./CrackWorkspace";

interface CredentialsPageProps {
  snapshot: SliverSnapshot;
  onInventoryTotal?: (total: number) => void;
  onInventoryChanged?: () => void;
}

interface CredentialInventory {
  identity: string;
  items: CredentialSummary[];
  page: OperatorDataPageSummary;
  collections: string[];
  hashTypes: CredentialHashTypeOption[];
}

interface ClipboardNotice extends CredentialClipboardResult {
  field: CredentialSecretField;
}

const EMPTY_PAGE: OperatorDataPageSummary = {
  limit: OPERATOR_DATA_LIMITS.pageSize,
  total: 0,
  truncated: false,
};

const KIND_OPTIONS: readonly CredentialKindFilter[] = ["all", "plaintext", "hash", "cracked"];

function kindOptionLabel(kind: CredentialKindFilter, copy: CredentialsCopy): string {
  switch (kind) {
    case "all": return copy.allCredentials;
    case "plaintext": return copy.plaintextAvailable;
    case "hash": return copy.hashAvailable;
    case "cracked": return copy.crackedHashes;
  }
}

const SECRET_DECODER = new TextDecoder();

export function CredentialsPage({ snapshot, onInventoryTotal, onInventoryChanged }: CredentialsPageProps): React.JSX.Element {
  const copy = useLocalizedCopy(CREDENTIALS_COPY);
  const crackCopy = useLocalizedCopy(CRACK_COPY);
  const language = useApplicationLanguage();
  const number = new Intl.NumberFormat(language);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<CredentialKindFilter>("all");
  const [refreshSequence, setRefreshSequence] = useState(0);
  const [inventory, setInventory] = useState<CredentialInventory>(() => emptyInventory("initial"));
  const [inventoryError, setInventoryError] = useState<string>();
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [hashType, setHashType] = useState<number | null>(null);
  const [selectedCredential, setSelectedCredential] = useState<CredentialSummary>();
  const [deleteTarget, setDeleteTarget] = useState<CredentialSummary>();
  const [isDeleting, setIsDeleting] = useState(false);
  const [revealPending, setRevealPending] = useState<CredentialSecretField>();
  const [revealedSecret, setRevealedSecret] = useState<CredentialSecretReveal>();
  const [clipboardNotice, setClipboardNotice] = useState<ClipboardNotice>();
  const [activeTab, setActiveTab] = useState<"inventory" | "crack">("inventory");
  const [crackSelection, setCrackSelection] = useState<Map<string, CredentialSummary>>(() => new Map());

  const usernameInputRef = useRef<HTMLInputElement>(null);
  const collectionInputRef = useRef<HTMLInputElement>(null);
  const plaintextInputRef = useRef<HTMLInputElement>(null);
  const hashInputRef = useRef<HTMLInputElement>(null);
  const listRequestSequence = useRef(0);
  const revealRequestSequence = useRef(0);
  const revealedSecretRef = useRef<CredentialSecretReveal | undefined>(undefined);
  revealedSecretRef.current = revealedSecret;
  const selectedCredentialRef = useRef<CredentialSummary | undefined>(undefined);
  selectedCredentialRef.current = selectedCredential;

  const backendIdentity = credentialBackendIdentity(snapshot);
  const backendIdentityRef = useRef(backendIdentity);
  backendIdentityRef.current = backendIdentity;
  const catalogIdentity = `${backendIdentity}\0${query}\0${kind}`;
  const catalogIdentityRef = useRef(catalogIdentity);
  catalogIdentityRef.current = catalogIdentity;
  const isConnected = isUsableConnection(snapshot.connection.status);
  const visibleInventory = inventory.identity === catalogIdentity
    ? inventory
    : emptyInventory(catalogIdentity);

  const clearRevealedSecret = useCallback(() => {
    revealRequestSequence.current += 1;
    revealedSecretRef.current?.value.fill(0);
    revealedSecretRef.current = undefined;
    setRevealedSecret(undefined);
    setRevealPending(undefined);
  }, []);

  const clearAddInputs = useCallback(() => {
    clearNativeInput(usernameInputRef.current);
    clearNativeInput(collectionInputRef.current);
    clearNativeInput(plaintextInputRef.current);
    clearNativeInput(hashInputRef.current);
    setHashType(null);
  }, []);

  useEffect(() => {
    const requestIdentity = catalogIdentity;
    const requestSequence = ++listRequestSequence.current;
    const delay = query.length > 0 ? 180 : 0;

    if (!isConnected) {
      setInventory(emptyInventory(requestIdentity));
      setInventoryError(undefined);
      setIsLoading(false);
      setIsLoadingMore(false);
      return;
    }

    setIsLoading(true);
    setIsLoadingMore(false);
    setInventoryError(undefined);
    const timer = window.setTimeout(() => {
      void window.sliver.listCredentials({
        query,
        kind,
        limit: OPERATOR_DATA_LIMITS.pageSize,
      }).then((result) => {
        if (
          requestSequence !== listRequestSequence.current ||
          requestIdentity !== catalogIdentityRef.current
        ) return;
        if (!result.ok || !result.value) {
          setInventory(emptyInventory(requestIdentity));
          setInventoryError(result.error ?? copy.inventoryLoadFailed);
          return;
        }
        setInventory(inventoryFromPage(requestIdentity, result.value));
        if (query === "" && kind === "all") onInventoryTotal?.(result.value.page.total);
      }).catch((error: unknown) => {
        if (
          requestSequence === listRequestSequence.current &&
          requestIdentity === catalogIdentityRef.current
        ) {
          setInventory(emptyInventory(requestIdentity));
          setInventoryError(errorMessage(error));
        }
      }).finally(() => {
        if (
          requestSequence === listRequestSequence.current &&
          requestIdentity === catalogIdentityRef.current
        ) setIsLoading(false);
      });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [catalogIdentity, copy, isConnected, kind, onInventoryTotal, query, refreshSequence]);

  useEffect(() => {
    clearRevealedSecret();
    setSelectedCredential(undefined);
    setDeleteTarget(undefined);
    setClipboardNotice(undefined);
    clearAddInputs();
    setIsCreateOpen(false);
    setCrackSelection(new Map());
    setActiveTab("inventory");
  }, [backendIdentity, clearAddInputs, clearRevealedSecret]);

  useEffect(() => {
    if (!isConnected) return;
    return window.sliver.onCrackDataChanged((kind) => {
      if (kind !== "credentials") return;
      setRefreshSequence((current) => current + 1);
      onInventoryChanged?.();
    });
  }, [backendIdentity, isConnected, onInventoryChanged]);

  useEffect(() => {
    const onBlur = () => clearRevealedSecret();
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [clearRevealedSecret]);

  useEffect(() => () => {
    clearRevealedSecret();
    clearAddInputs();
  }, [clearAddInputs, clearRevealedSecret]);

  useEffect(() => {
    if (!clipboardNotice) return;
    const expiresAt = Date.parse(clipboardNotice.expiresAt);
    const delay = Number.isFinite(expiresAt)
      ? Math.max(0, Math.min(expiresAt - Date.now(), 2_147_483_647))
      : 0;
    const timer = window.setTimeout(() => setClipboardNotice(undefined), delay);
    return () => window.clearTimeout(timer);
  }, [clipboardNotice]);

  async function loadMore(): Promise<void> {
    const cursor = visibleInventory.page.nextCursor;
    if (!cursor || isLoadingMore) return;
    const requestIdentity = catalogIdentityRef.current;
    const requestSequence = ++listRequestSequence.current;
    setIsLoadingMore(true);
    try {
      const result = await window.sliver.listCredentials({
        query,
        kind,
        cursor,
        limit: OPERATOR_DATA_LIMITS.pageSize,
      });
      if (
        requestSequence !== listRequestSequence.current ||
        requestIdentity !== catalogIdentityRef.current
      ) return;
      if (!result.ok || !result.value) {
        toast.danger(copy.loadMoreFailed, {
          description: result.error ?? copy.inventoryRejected,
        });
        return;
      }
      setInventory((current) => current.identity === requestIdentity
        ? {
            identity: requestIdentity,
            items: appendUniqueCredentials(current.items, result.value.items),
            page: result.value.page,
            collections: result.value.collections,
            hashTypes: result.value.hashTypes,
          }
        : current);
    } catch (error) {
      if (
        requestSequence === listRequestSequence.current &&
        requestIdentity === catalogIdentityRef.current
      ) {
        toast.danger(copy.loadMoreFailed, { description: errorMessage(error) });
      }
    } finally {
      if (
        requestSequence === listRequestSequence.current &&
        requestIdentity === catalogIdentityRef.current
      ) setIsLoadingMore(false);
    }
  }

  function openCredential(credential: CredentialSummary): void {
    clearRevealedSecret();
    setSelectedCredential(credential);
  }

  function closeCredential(): void {
    clearRevealedSecret();
    setSelectedCredential(undefined);
  }

  async function revealSecret(field: CredentialSecretField): Promise<void> {
    const credential = selectedCredentialRef.current;
    if (!credential || revealPending) return;
    clearRevealedSecret();
    const requestSequence = ++revealRequestSequence.current;
    const requestIdentity = backendIdentityRef.current;
    const credentialId = credential.id;
    setRevealPending(field);
    try {
      const result = await window.sliver.revealCredentialSecret({ id: credentialId, field });
      const value = result.value;
      if (
        requestSequence !== revealRequestSequence.current ||
        requestIdentity !== backendIdentityRef.current ||
        selectedCredentialRef.current?.id !== credentialId
      ) {
        value?.value.fill(0);
        return;
      }
      if (!result.ok || !value) {
        toast.danger(copy.revealFailed, {
          description: result.error ?? copy.fieldMissing,
        });
        return;
      }
      if (value.item.id !== credentialId || value.field !== field) {
        value.value.fill(0);
        toast.danger(copy.revealFailed, {
          description: copy.responseMismatch,
        });
        return;
      }
      revealedSecretRef.current = value;
      setRevealedSecret(value);
    } catch (error) {
      if (
        requestSequence === revealRequestSequence.current &&
        requestIdentity === backendIdentityRef.current
      ) toast.danger(copy.revealFailed, { description: errorMessage(error) });
    } finally {
      if (requestSequence === revealRequestSequence.current) setRevealPending(undefined);
    }
  }

  async function copySecret(field: CredentialSecretField): Promise<void> {
    const credential = selectedCredentialRef.current;
    if (!credential) return;
    const requestIdentity = backendIdentityRef.current;
    try {
      const result = await window.sliver.copyCredentialSecret({ id: credential.id, field });
      if (requestIdentity !== backendIdentityRef.current || selectedCredentialRef.current?.id !== credential.id) return;
      if (!result.ok || !result.value) {
        toast.danger(copy.copyFailed, {
          description: result.error ?? copy.clipboardRejected,
        });
        return;
      }
      setClipboardNotice({ ...result.value, field });
      toast.success(formatMessage(copy.copied, { field: secretFieldLabel(field, copy) }), {
        description: formatMessage(copy.clipboardClears, { when: formatExpiry(result.value.expiresAt, copy, number) }),
      });
    } catch (error) {
      if (requestIdentity === backendIdentityRef.current) {
        toast.danger(copy.copyFailed, { description: errorMessage(error) });
      }
    }
  }

  async function clearCredentialClipboard(): Promise<void> {
    try {
      const result = await window.sliver.clearCredentialClipboard();
      if (!result.ok) {
        toast.danger(copy.clearFailed, { description: result.error });
        return;
      }
      setClipboardNotice(undefined);
      toast.success(copy.clipboardCleared);
    } catch (error) {
      toast.danger(copy.clearFailed, { description: errorMessage(error) });
    }
  }

  async function addCredential(): Promise<void> {
    if (isAdding) return;
    const username = usernameInputRef.current?.value ?? "";
    const collection = collectionInputRef.current?.value ?? "";
    const plaintext = consumeSecretInput(plaintextInputRef.current);
    const hash = consumeSecretInput(hashInputRef.current);

    if (plaintext.byteLength === 0 && hash.byteLength === 0) {
      plaintext.fill(0);
      hash.fill(0);
      toast.danger(copy.valueRequired, {
        description: copy.enterValue,
      });
      return;
    }

    const requestIdentity = backendIdentityRef.current;
    setIsAdding(true);
    try {
      const result = await window.sliver.addCredential({
        username,
        collection,
        plaintext,
        hash,
        hashType,
      });
      if (requestIdentity !== backendIdentityRef.current) return;
      if (!result.ok) {
        toast.danger(copy.addFailed, {
          description: result.error ?? copy.addRejected,
        });
        return;
      }
      clearAddInputs();
      setIsCreateOpen(false);
      setRefreshSequence((current) => current + 1);
      onInventoryChanged?.();
      toast.success(copy.added, {
        description: username || collection || copy.storeUpdated,
      });
    } catch (error) {
      if (requestIdentity === backendIdentityRef.current) {
        toast.danger(copy.addFailed, { description: errorMessage(error) });
      }
    } finally {
      plaintext.fill(0);
      hash.fill(0);
      setIsAdding(false);
    }
  }

  async function deleteCredential(): Promise<boolean> {
    if (!deleteTarget || isDeleting) return false;
    const target = deleteTarget;
    const requestIdentity = backendIdentityRef.current;
    setIsDeleting(true);
    try {
      const result = await window.sliver.deleteCredential(target.id);
      if (requestIdentity !== backendIdentityRef.current) return false;
      if (!result.ok) {
        toast.danger(copy.deleteFailed, {
          description: result.error ?? copy.deleteRejected,
        });
        return false;
      }
      if (selectedCredentialRef.current?.id === target.id) closeCredential();
      setCrackSelection((current) => {
        const next = new Map(current);
        next.delete(target.id);
        return next;
      });
      setDeleteTarget(undefined);
      setRefreshSequence((current) => current + 1);
      onInventoryChanged?.();
      toast.success(copy.deleted, { description: credentialDisplayName(target, copy.credential.toLocaleLowerCase(language)) });
      return true;
    } catch (error) {
      if (requestIdentity === backendIdentityRef.current) {
        toast.danger(copy.deleteFailed, { description: errorMessage(error) });
      }
      return false;
    } finally {
      setIsDeleting(false);
    }
  }

  const columns: DataGridColumn<CredentialSummary>[] = [
    {
      id: "credential",
      header: copy.credential,
      accessorKey: "username",
      isRowHeader: true,
      allowsSorting: true,
      minWidth: 210,
      cell: (credential) => (
        <div className="min-w-0 py-1">
          <p className="truncate font-medium text-foreground">{credential.username || copy.unnamedCredential}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{credential.id}</p>
        </div>
      ),
    },
    {
      id: "kind",
      header: copy.storedValue,
      minWidth: 150,
      cell: (credential) => <CredentialKindChips credential={credential} />,
    },
    {
      id: "hashType",
      header: copy.hashType,
      accessorKey: "hashTypeName",
      allowsSorting: true,
      minWidth: 150,
      cell: (credential) => (
        <span className="font-mono text-xs text-muted">
          {credential.hasHash ? credential.hashTypeName || formatMessage(copy.typeNumber, { number: String(credential.hashType) }) : "—"}
        </span>
      ),
    },
    {
      id: "collection",
      header: copy.collection,
      accessorKey: "collection",
      allowsSorting: true,
      minWidth: 150,
      cell: (credential) => <span className="text-sm text-muted">{credential.collection || copy.unassigned}</span>,
    },
    {
      id: "origin",
      header: copy.originHost,
      accessorKey: "originHostId",
      minWidth: 170,
      cell: (credential) => (
        <span className="block max-w-48 truncate font-mono text-[11px] text-muted">
          {credential.originHostId || "—"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      align: "end",
      width: 96,
      cell: (credential) => (
        <div className="flex justify-end gap-1">
          <IconAction label={copy.viewCredential} icon={faEye} onPress={() => openCredential(credential)} />
          <IconAction
            danger
            label={copy.deleteCredential}
            icon={faTrash}
            onPress={() => setDeleteTarget(credential)}
          />
        </div>
      ),
    },
  ];

  const renderPageHeading = () => (
    <section className="page-heading">
      <div>
        <div className="eyebrow"><FontAwesomeIcon aria-hidden icon={faKey} /> {copy.credentialStore}</div>
        <h1>{copy.credentials}</h1>
        <p>{copy.pageDescription}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Tooltip delay={350}>
          <Button
            aria-label={copy.refreshCredentials}
            isIconOnly
            isPending={isLoading}
            variant="secondary"
            onPress={() => {
              setRefreshSequence((current) => current + 1);
              onInventoryChanged?.();
            }}
          >
            <FontAwesomeIcon aria-hidden icon={faRotate} />
          </Button>
          <Tooltip.Content placement="bottom">{copy.refreshCredentials}</Tooltip.Content>
        </Tooltip>
        <Button isDisabled={!isConnected} onPress={() => setIsCreateOpen(true)}>
          <FontAwesomeIcon aria-hidden icon={faPlus} /> {copy.addCredential}
        </Button>
      </div>
    </section>
  );

  return (
    <div className="page-stack credentials-page">
      <Tabs className="credentials-page__tabs" selectedKey={activeTab} variant="secondary" onSelectionChange={(key) => {
        if (key === "inventory" || key === "crack") setActiveTab(key);
      }}>
        <Tabs.ListContainer className="w-fit max-w-full shrink-0">
          <Tabs.List aria-label={crackCopy.credentialViews}>
            <Tabs.Tab className="w-auto shrink-0 whitespace-nowrap" id="inventory">{crackCopy.inventory}<Tabs.Indicator /></Tabs.Tab>
            <Tabs.Tab className="w-auto shrink-0 whitespace-nowrap" id="crack">{crackCopy.crack}<Tabs.Indicator /></Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="credentials-page__panel" id="inventory">
          <ScrollShadow
            aria-label={copy.credentialInventory}
            className="credentials-page__viewport"
            hideScrollBar={false}
            orientation="vertical"
            role="region"
            size={28}
            tabIndex={0}
          >
            <div className="page-stack credentials-page__content">
              {renderPageHeading()}
              <Card variant="secondary" className="overflow-hidden">
                <Card.Header className="flex-row items-center gap-3">
                  <span aria-hidden="true" className="section-icon"><FontAwesomeIcon icon={faShieldHalved} /></span>
                  <div className="min-w-0 flex-1">
                    <Card.Title>{copy.credentialInventory}</Card.Title>
                    <Card.Description>
                      {inventoryCountLabel(visibleInventory.items.length, visibleInventory.page.total, copy, number)}. {copy.redacted}
                    </Card.Description>
                  </div>
                </Card.Header>

                <Card.Content className="p-0">
                  <div className="flex flex-col gap-3 border-b border-separator px-4 py-4 lg:flex-row lg:items-end lg:justify-between">
                    <SearchField
                      aria-label={copy.searchCredentials}
                      className="w-full lg:max-w-md"
                      value={query}
                      variant="secondary"
                      onChange={setQuery}
                    >
                      <SearchField.Group>
                        <SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon>
                        <SearchField.Input
                          maxLength={OPERATOR_DATA_LIMITS.queryCharacters}
                          placeholder={copy.searchPlaceholder}
                        />
                        <SearchField.ClearButton />
                      </SearchField.Group>
                    </SearchField>

                    <Select
                      aria-label={copy.filterType}
                      className="w-full lg:w-56"
                      value={kind}
                      variant="secondary"
                      onChange={(value) => {
                        if (isCredentialKind(value)) setKind(value);
                      }}
                    >
                      <Select.Trigger>
                        <Select.Value />
                        <Select.Indicator><FontAwesomeIcon aria-hidden className="size-3" icon={faChevronDown} /></Select.Indicator>
                      </Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          {KIND_OPTIONS.map((option) => (
                            <ListBox.Item id={option} key={option} textValue={kindOptionLabel(option, copy)}>
                              {kindOptionLabel(option, copy)}
                              <ListBox.ItemIndicator />
                            </ListBox.Item>
                          ))}
                        </ListBox>
                      </Select.Popover>
                    </Select>
                  </div>

                  {inventoryError ? (
                    <div className="border-b border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger-soft-foreground" role="alert">
                      <p className="font-medium">{copy.inventoryUnavailable}</p>
                      <p className="mt-0.5 text-xs opacity-85">{inventoryError}</p>
                    </div>
                  ) : null}

                  <DataGrid
                    aria-label={copy.sliverCredentials}
                    columns={columns}
                    contentClassName="min-w-[940px]"
                    data={visibleInventory.items}
                    getRowId={(credential) => credential.id}
                    scrollContainerClassName="max-h-[620px] overflow-auto"
                    variant="secondary"
                    renderEmptyState={() => (
                      <CredentialEmptyState
                        copy={copy}
                        error={inventoryError}
                        filtered={query.length > 0 || kind !== "all"}
                        loading={isLoading}
                      />
                    )}
                  />
                </Card.Content>

                {visibleInventory.page.nextCursor ? (
                  <Card.Footer className="flex items-center justify-between border-t border-separator px-4 py-3">
                    <p className="text-xs text-muted">
                      {formatMessage(copy.showing, { visible: number.format(visibleInventory.items.length), total: number.format(visibleInventory.page.total) })}
                    </p>
                    <Button size="sm" variant="tertiary" isPending={isLoadingMore} onPress={() => void loadMore()}>
                      {copy.loadMore}
                    </Button>
                  </Card.Footer>
                ) : null}
              </Card>
            </div>
          </ScrollShadow>
        </Tabs.Panel>
        <Tabs.Panel className="credentials-page__panel" id="crack" shouldForceMount>
          <ScrollShadow
            aria-label={crackCopy.crack}
            className="credentials-page__viewport"
            hideScrollBar={false}
            orientation="vertical"
            role="region"
            size={28}
            tabIndex={0}
          >
            <div className="page-stack credentials-page__content">
              {activeTab === "crack" ? renderPageHeading() : null}
              <CrackWorkspace
                key={backendIdentity}
                backendIdentity={backendIdentity}
                collections={visibleInventory.collections}
                hashTypes={visibleInventory.hashTypes}
                isConnected={isConnected}
                isActive={activeTab === "crack"}
                selectedCredentials={[...crackSelection.values()]}
                onClearSelection={() => setCrackSelection(new Map())}
                onSetCredentials={(credentials) => setCrackSelection(new Map(credentials.map((credential) => [credential.id, credential])))}
                onInventoryChanged={() => {
                  setRefreshSequence((current) => current + 1);
                  onInventoryChanged?.();
                }}
                onRemoveCredential={(id) => setCrackSelection((current) => {
                  const next = new Map(current);
                  next.delete(id);
                  return next;
                })}
              />
            </div>
          </ScrollShadow>
        </Tabs.Panel>
      </Tabs>

      <CredentialDetailModal
        copy={copy}
        clipboardNotice={clipboardNotice}
        credential={selectedCredential}
        pendingField={revealPending}
        revealedSecret={revealedSecret}
        onClearClipboard={() => void clearCredentialClipboard()}
        onCopy={(field) => void copySecret(field)}
        onDelete={(credential) => setDeleteTarget(credential)}
        onHide={clearRevealedSecret}
        onOpenChange={(open) => { if (!open) closeCredential(); }}
        onReveal={(field) => void revealSecret(field)}
      />

      <AddCredentialModal
        copy={copy}
        collectionInputRef={collectionInputRef}
        hashInputRef={hashInputRef}
        hashType={hashType}
        hashTypes={visibleInventory.hashTypes}
        isOpen={isCreateOpen}
        isPending={isAdding}
        plaintextInputRef={plaintextInputRef}
        usernameInputRef={usernameInputRef}
        onAdd={() => void addCredential()}
        onHashTypeChange={setHashType}
        onOpenChange={(open) => {
          if (isAdding) return;
          if (!open) clearAddInputs();
          setIsCreateOpen(open);
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={deleteTarget ? formatMessage(copy.deleteQuestion, { name: credentialDisplayName(deleteTarget, copy.credential.toLocaleLowerCase(language)) }) : copy.deleteDefaultQuestion}
        description={copy.deleteDescription}
        confirmLabel={copy.deleteCredential}
        isPending={isDeleting}
        onConfirm={deleteCredential}
        onOpenChange={(open) => { if (!open) setDeleteTarget(undefined); }}
      />
    </div>
  );
}

function CredentialDetailModal({
  copy,
  credential,
  pendingField,
  revealedSecret,
  clipboardNotice,
  onOpenChange,
  onReveal,
  onHide,
  onCopy,
  onClearClipboard,
  onDelete,
}: {
  copy: CredentialsCopy;
  credential: CredentialSummary | undefined;
  pendingField: CredentialSecretField | undefined;
  revealedSecret: CredentialSecretReveal | undefined;
  clipboardNotice: ClipboardNotice | undefined;
  onOpenChange: (open: boolean) => void;
  onReveal: (field: CredentialSecretField) => void;
  onHide: () => void;
  onCopy: (field: CredentialSecretField) => void;
  onClearClipboard: () => void;
  onDelete: (credential: CredentialSummary) => void;
}): React.JSX.Element {
  return (
    <Modal.Backdrop isOpen={Boolean(credential)} variant="blur" onOpenChange={onOpenChange}>
      <Modal.Container placement="center" scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-[720px]">
          <Modal.CloseTrigger />
          <Modal.Header className="flex-row items-start pr-8">
            <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden icon={faKey} className="size-4" />
            </Modal.Icon>
            <div className="min-w-0 flex-1">
              <Modal.Heading>{credential ? credentialDisplayName(credential, copy.credential.toLowerCase()) : copy.credential}</Modal.Heading>
              <p className="mt-0.5 truncate font-mono text-[11px] font-normal text-muted">{credential?.id}</p>
            </div>
          </Modal.Header>

          <Modal.Body className="flex flex-col gap-5">
            {credential ? (
              <>
                <dl className="grid gap-3 rounded-xl border border-separator bg-default/40 p-4 sm:grid-cols-2">
                  <Metadata label={copy.username} value={credential.username || copy.unnamed} />
                  <Metadata label={copy.collection} value={credential.collection || copy.unassigned} />
                  <Metadata label={copy.hashType} value={credential.hasHash ? credential.hashTypeName || formatMessage(copy.typeNumber, { number: String(credential.hashType) }) : copy.notStored} mono />
                  <Metadata label={copy.originHost} value={credential.originHostId || copy.unknown} mono />
                </dl>

                <div className="rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-sm text-warning-soft-foreground">
                  <div className="flex gap-3">
                    <FontAwesomeIcon aria-hidden icon={faLock} className="mt-0.5 size-3.5 shrink-0" />
                    <div>
                      <p className="font-medium">{copy.secretRedactedTitle}</p>
                      <p className="mt-0.5 text-xs leading-5 opacity-85">
                        {copy.secretRedactedDescription}
                      </p>
                    </div>
                  </div>
                </div>

                <SecretFieldPanel
                  copy={copy}
                  available={credential.hasPlaintext}
                  clipboardActive={clipboardNotice?.field === "plaintext"}
                  field="plaintext"
                  pending={pendingField === "plaintext"}
                  revealed={revealedSecret?.field === "plaintext" ? revealedSecret : undefined}
                  onClearClipboard={onClearClipboard}
                  onCopy={() => onCopy("plaintext")}
                  onHide={onHide}
                  onReveal={() => onReveal("plaintext")}
                />
                <SecretFieldPanel
                  copy={copy}
                  available={credential.hasHash}
                  clipboardActive={clipboardNotice?.field === "hash"}
                  field="hash"
                  pending={pendingField === "hash"}
                  revealed={revealedSecret?.field === "hash" ? revealedSecret : undefined}
                  onClearClipboard={onClearClipboard}
                  onCopy={() => onCopy("hash")}
                  onHide={onHide}
                  onReveal={() => onReveal("hash")}
                />
              </>
            ) : null}
          </Modal.Body>

          <Modal.Footer className="items-center justify-between gap-3">
            <Button
              className="text-danger"
              isDisabled={!credential}
              variant="ghost"
              onPress={() => { if (credential) onDelete(credential); }}
            >
              <FontAwesomeIcon aria-hidden icon={faTrash} /> {copy.delete}
            </Button>
            <Button variant="secondary" onPress={() => onOpenChange(false)}>{copy.done}</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function SecretFieldPanel({
  copy,
  field,
  available,
  pending,
  revealed,
  clipboardActive,
  onReveal,
  onHide,
  onCopy,
  onClearClipboard,
}: {
  copy: CredentialsCopy;
  field: CredentialSecretField;
  available: boolean;
  pending: boolean;
  revealed: CredentialSecretReveal | undefined;
  clipboardActive: boolean;
  onReveal: () => void;
  onHide: () => void;
  onCopy: () => void;
  onClearClipboard: () => void;
}): React.JSX.Element {
  const label = secretFieldLabel(field, copy);
  return (
    <section className="rounded-xl border border-separator bg-surface p-4" aria-label={formatMessage(copy.secretControls, { field: label })}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{label}</h3>
          <p className="mt-0.5 text-xs text-muted">
            {available ? copy.storedOnServer : copy.fieldAbsent}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {revealed ? (
            <Button size="sm" variant="secondary" onPress={onHide}>
              <FontAwesomeIcon aria-hidden icon={faEyeSlash} /> {copy.hide}
            </Button>
          ) : (
            <Button size="sm" isDisabled={!available} isPending={pending} variant="secondary" onPress={onReveal}>
              <FontAwesomeIcon aria-hidden icon={faEye} /> {copy.reveal}
            </Button>
          )}
          {clipboardActive ? (
            <Button size="sm" variant="tertiary" onPress={onClearClipboard}>
              <FontAwesomeIcon aria-hidden icon={faUnlockKeyhole} /> {copy.clearClipboard}
            </Button>
          ) : (
            <Button size="sm" isDisabled={!available} variant="tertiary" onPress={onCopy}>
              <FontAwesomeIcon aria-hidden icon={faCopy} /> {copy.copy}
            </Button>
          )}
        </div>
      </div>
      <div className="mt-3 min-h-14 rounded-lg border border-separator bg-default/55 px-3 py-2.5">
        {revealed ? (
          <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all font-mono text-xs leading-5 text-foreground">
            {SECRET_DECODER.decode(revealed.value)}
          </pre>
        ) : (
          <div className="flex min-h-9 items-center gap-2 text-xs text-muted">
            <FontAwesomeIcon aria-hidden icon={available ? faLock : faShieldHalved} />
            <span>{available ? copy.redactedStatus : copy.notStored}</span>
          </div>
        )}
      </div>
    </section>
  );
}

function AddCredentialModal({
  copy,
  isOpen,
  isPending,
  hashType,
  hashTypes,
  usernameInputRef,
  collectionInputRef,
  plaintextInputRef,
  hashInputRef,
  onOpenChange,
  onHashTypeChange,
  onAdd,
}: {
  copy: CredentialsCopy;
  isOpen: boolean;
  isPending: boolean;
  hashType: number | null;
  hashTypes: CredentialHashTypeOption[];
  usernameInputRef: React.RefObject<HTMLInputElement | null>;
  collectionInputRef: React.RefObject<HTMLInputElement | null>;
  plaintextInputRef: React.RefObject<HTMLInputElement | null>;
  hashInputRef: React.RefObject<HTMLInputElement | null>;
  onOpenChange: (open: boolean) => void;
  onHashTypeChange: (hashType: number | null) => void;
  onAdd: () => void;
}): React.JSX.Element {
  const selection = hashType === null ? "auto" : String(hashType);
  const selectedHashType = hashTypes.find((option) => option.value === hashType);

  return (
    <Modal.Backdrop
      isDismissable={!isPending}
      isKeyboardDismissDisabled={isPending}
      isOpen={isOpen}
      variant="blur"
      onOpenChange={onOpenChange}
    >
      <Modal.Container placement="center" scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-[680px]">
          <Modal.CloseTrigger isDisabled={isPending} />
          <Modal.Header className="flex-row items-start pr-8">
            <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
              <FontAwesomeIcon aria-hidden icon={faPlus} className="size-4" />
            </Modal.Icon>
            <div className="min-w-0 flex-1">
              <Modal.Heading>{copy.addCredential}</Modal.Heading>
              <p className="mt-0.5 text-xs font-normal leading-relaxed text-muted">
                {copy.addDescription}
              </p>
            </div>
          </Modal.Header>

          <Modal.Body className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField fullWidth variant="secondary">
                <Label>{copy.username}</Label>
                <Input
                  ref={usernameInputRef}
                  autoComplete="off"
                  maxLength={OPERATOR_DATA_LIMITS.usernameCharacters}
                  placeholder="DOMAIN\\operator"
                />
              </TextField>
              <TextField fullWidth variant="secondary">
                <Label>{copy.collection}</Label>
                <Input
                  ref={collectionInputRef}
                  autoComplete="off"
                  maxLength={OPERATOR_DATA_LIMITS.collectionCharacters}
                  placeholder={copy.collectionPlaceholder}
                />
              </TextField>
            </div>

            <TextField fullWidth variant="secondary">
              <Label>{copy.plaintextValue}</Label>
              <Input
                ref={plaintextInputRef}
                autoComplete="new-password"
                maxLength={OPERATOR_DATA_LIMITS.secretBytes}
                placeholder={copy.optional}
                spellCheck={false}
                type="password"
                onChange={(event) => { plaintextInputRef.current = event.currentTarget; }}
              />
              <Description>{copy.inputDescription}</Description>
            </TextField>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
              <TextField fullWidth variant="secondary">
                <Label>{copy.hash}</Label>
                <Input
                  ref={hashInputRef}
                  autoComplete="new-password"
                  className="font-mono text-xs"
                  maxLength={OPERATOR_DATA_LIMITS.secretBytes}
                  placeholder={copy.optional}
                  spellCheck={false}
                  type="password"
                  onChange={(event) => { hashInputRef.current = event.currentTarget; }}
                />
              </TextField>
              <Select
                fullWidth
                aria-label={copy.hashType}
                value={selection}
                variant="secondary"
                onChange={(value) => {
                  if (value === "auto") onHashTypeChange(null);
                  else {
                    const parsed = Number(value);
                    if (Number.isSafeInteger(parsed)) onHashTypeChange(parsed);
                  }
                }}
              >
                <Label>{copy.hashType}</Label>
                <Select.Trigger>
                  <Select.Value>{selectedHashType?.label ?? copy.detectAutomatically}</Select.Value>
                  <Select.Indicator><FontAwesomeIcon aria-hidden className="size-3" icon={faChevronDown} /></Select.Indicator>
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item id="auto" textValue={copy.detectAutomatically}>
                      {copy.detectAutomatically}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                    {hashTypes.map((option) => (
                      <ListBox.Item id={String(option.value)} key={option.value} textValue={option.label}>
                        {option.label}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
          </Modal.Body>

          <Modal.Footer>
            <Button isDisabled={isPending} variant="tertiary" onPress={() => onOpenChange(false)}>{copy.cancel}</Button>
            <Button isPending={isPending} onPress={onAdd}>
              <FontAwesomeIcon aria-hidden icon={faKey} /> {copy.addCredential}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function CredentialKindChips({ credential }: { credential: CredentialSummary }): React.JSX.Element {
  const copy = useLocalizedCopy(CREDENTIALS_COPY);
  if (credential.isCracked) {
    return <Chip size="sm" color="success" variant="soft">{copy.cracked}</Chip>;
  }
  if (credential.hasPlaintext && credential.hasHash) {
    return (
      <div className="flex flex-wrap gap-1">
        <Chip size="sm" variant="soft">{copy.plaintext}</Chip>
        <Chip size="sm" variant="soft">{copy.hash}</Chip>
      </div>
    );
  }
  if (credential.hasPlaintext) return <Chip size="sm" variant="soft">{copy.plaintext}</Chip>;
  if (credential.hasHash) return <Chip size="sm" variant="soft">{copy.hash}</Chip>;
  return <Chip size="sm" color="warning" variant="soft">{copy.empty}</Chip>;
}

function CredentialEmptyState({
  copy,
  loading,
  filtered,
  error,
}: {
  copy: CredentialsCopy;
  loading: boolean;
  filtered: boolean;
  error: string | undefined;
}): React.JSX.Element {
  if (loading) {
    return (
      <EmptyState size="sm" className="py-14">
        <EmptyState.Media><FontAwesomeIcon icon={faCircleNotch} className="animate-spin" /></EmptyState.Media>
        <EmptyState.Content>
          <EmptyState.Title>{copy.loading}</EmptyState.Title>
          <EmptyState.Description>{copy.requestingMetadata}</EmptyState.Description>
        </EmptyState.Content>
      </EmptyState>
    );
  }
  if (error) {
    return (
      <EmptyState size="sm" className="py-14">
        <EmptyState.Media><FontAwesomeIcon icon={faShieldHalved} /></EmptyState.Media>
        <EmptyState.Content>
          <EmptyState.Title>{copy.unavailable}</EmptyState.Title>
          <EmptyState.Description>{copy.refreshOrReconnect}</EmptyState.Description>
        </EmptyState.Content>
      </EmptyState>
    );
  }
  return (
    <EmptyState size="sm" className="py-14">
      <EmptyState.Media><FontAwesomeIcon icon={filtered ? faMagnifyingGlass : faKey} /></EmptyState.Media>
      <EmptyState.Content>
        <EmptyState.Title>{filtered ? copy.noMatching : copy.noStored}</EmptyState.Title>
        <EmptyState.Description>
          {filtered ? copy.adjustFilter : copy.addFirst}
        </EmptyState.Description>
      </EmptyState.Content>
    </EmptyState>
  );
}

function Metadata({ label, value, mono = false }: { label: string; value: string; mono?: boolean }): React.JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className={`mt-1 truncate text-sm text-foreground${mono ? " font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  );
}

function IconAction({
  label,
  icon,
  onPress,
  danger = false,
}: {
  label: string;
  icon: IconDefinition;
  onPress: () => void;
  danger?: boolean;
}): React.JSX.Element {
  return (
    <Tooltip delay={350}>
      <Button
        aria-label={label}
        isIconOnly
        size="sm"
        variant="ghost"
        {...(danger ? { className: "text-danger" } : {})}
        onPress={onPress}
      >
        <FontAwesomeIcon aria-hidden icon={icon} />
      </Button>
      <Tooltip.Content placement="top">{label}</Tooltip.Content>
    </Tooltip>
  );
}

function credentialBackendIdentity(snapshot: SliverSnapshot): string {
  const connection = snapshot.connection;
  return [
    connection.status,
    connection.epoch ?? "none",
    connection.incarnation ?? "none",
    connection.server ?? "none",
    connection.configName ?? "none",
  ].join(":");
}

function isUsableConnection(status: SliverSnapshot["connection"]["status"]): boolean {
  return status === "connected" || status === "degraded" || status === "reconnecting";
}

function emptyInventory(identity: string): CredentialInventory {
  return {
    identity,
    items: [],
    page: EMPTY_PAGE,
    collections: [],
    hashTypes: [],
  };
}

function inventoryFromPage(identity: string, page: CredentialCatalogPage): CredentialInventory {
  return {
    identity,
    items: page.items,
    page: page.page,
    collections: page.collections,
    hashTypes: page.hashTypes,
  };
}

function appendUniqueCredentials(current: CredentialSummary[], incoming: CredentialSummary[]): CredentialSummary[] {
  const ids = new Set(current.map((credential) => credential.id));
  const appended = [...current];
  for (const credential of incoming) {
    if (!ids.has(credential.id)) {
      ids.add(credential.id);
      appended.push(credential);
    }
  }
  return appended;
}

function isCredentialKind(value: unknown): value is CredentialKindFilter {
  return value === "all" || value === "plaintext" || value === "hash" || value === "cracked";
}

function credentialDisplayName(credential: CredentialSummary, fallback: string): string {
  return credential.username || credential.collection || fallback;
}

function secretFieldLabel(field: CredentialSecretField, copy: CredentialsCopy): string {
  return field === "plaintext" ? copy.plaintextValue : copy.hash;
}

function inventoryCountLabel(visible: number, total: number, copy: CredentialsCopy, number: Intl.NumberFormat): string {
  if (total === 0) return copy.noCredentials;
  if (total > visible) return formatMessage(copy.countLoaded, { visible: number.format(visible), total: number.format(total) });
  return formatMessage(total === 1 ? copy.countOne : copy.countMany, { total: number.format(total) });
}

function formatExpiry(value: string, copy: CredentialsCopy, number: Intl.NumberFormat): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return copy.safetyInterval;
  const seconds = Math.max(1, Math.ceil((timestamp - Date.now()) / 1_000));
  return formatMessage(seconds === 1 ? copy.expiryOne : copy.expiryMany, { seconds: number.format(seconds) });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function clearNativeInput(input: HTMLInputElement | null): void {
  if (!input || input.value.length === 0) return;
  const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (nativeValueSetter) nativeValueSetter.call(input, "");
  else input.value = "";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
}

function consumeSecretInput(input: HTMLInputElement | null): Uint8Array {
  const bytes = new TextEncoder().encode(input?.value ?? "");
  clearNativeInput(input);
  return bytes;
}
