import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, Card, Checkbox, Chip, Description, Dropdown, Input, Label, Modal, ScrollShadow, SearchField, Spinner, TextField, Tooltip } from "@heroui/react";
import { DataGrid } from "@heroui-pro/react/data-grid";
import type { DataGridColumn } from "@heroui-pro/react/data-grid";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faArrowRightArrowLeft, faArrowUpRightFromSquare, faChevronDown, faDownload, faEllipsisVertical, faEye, faFileArrowUp,
  faFileLines, faFloppyDisk, faFolderOpen, faGlobe, faMagnifyingGlass,
  faPenToSquare, faPlus, faRotate, faServer, faStop, faTag, faTrash, faXmark,
} from "@fortawesome/free-solid-svg-icons";

import type { OperationResult, SliverSnapshot } from "../../../shared/contracts";
import { WEBSITE_LIMITS, isWebsiteTextContentType, type WebsiteCatalogPage, type WebsiteContentDetail, type WebsiteContentSummary, type WebsiteDetail, type WebsiteUploadProgress } from "../../../shared/website-contracts";
import { ApplicationContextMenuScope } from "../components/ApplicationContextMenu";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { WebsiteContentPreview } from "../components/WebsiteContentPreview";
import { WebsitePreviewSelect } from "../components/WebsitePreviewSelect";
import { WebsiteUploadDropZone } from "../components/WebsiteUploadDropZone";
import { decodeWebsiteEditableText } from "../components/website-content-preview";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { websiteCopy } from "../i18n/website-copy";

interface WebsitesPageProps {
  snapshot: SliverSnapshot;
}

type FormKind = "create" | "text" | "file" | "directory" | "replace" | "mime";
interface ContentForm {
  kind: FormKind;
  path: string;
  contentType: string;
  name: string;
  includeHiddenDirectories: boolean;
}
type DeleteTarget = { kind: "website"; name: string } | { kind: "content"; name: string; path: string };

const EMPTY_CATALOG: WebsiteCatalogPage = { items: [], page: { limit: WEBSITE_LIMITS.pageSize, total: 0, truncated: false } };
export function WebsitesPage({ snapshot }: WebsitesPageProps): React.JSX.Element {
  const copy = useLocalizedCopy(websiteCopy);
  const format = (message: string, values: Record<string, string | number>): string =>
    message.replace(/\{(\w+)\}/gu, (_, key: string) => String(values[key] ?? ""));
  const identity = websiteBackendIdentity(snapshot);
  const connected = ["connected", "degraded", "reconnecting"].includes(snapshot.connection.status);
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState({ identity: "", value: EMPTY_CATALOG });
  const [selection, setSelection] = useState({ identity: "", name: "" });
  const name = selection.identity === identity ? selection.name : "";
  const context = `${identity}\0${name}`;
  const catalogContext = `${identity}\0${query}`;
  const [detail, setDetail] = useState<{ context: string; value: WebsiteDetail }>();
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [catalogError, setCatalogError] = useState<string>();
  const [detailError, setDetailError] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState<ContentForm>();
  const [formError, setFormError] = useState<string>();
  const [overwriteConfirmation, setOverwriteConfirmation] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>();
  const [previewTarget, setPreviewTarget] = useState<WebsiteContentSummary>();
  const [preview, setPreview] = useState<WebsiteContentDetail>();
  const previewRef = useRef<WebsiteContentDetail | undefined>(undefined);
  const [previewError, setPreviewError] = useState<string>();
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [pending, setPending] = useState(false);
  const [dropUpload, setDropUpload] = useState<{ context: string; token: object; progress?: WebsiteUploadProgress }>();
  const [serverPending, setServerPending] = useState<"open" | "stop">();
  const [serverDialogOpen, setServerDialogOpen] = useState(false);
  const serverStatusId = useId();
  const [serverError, setServerError] = useState<string>();
  const serverPendingRef = useRef<"open" | "stop" | undefined>(undefined);
  const serverSequence = useRef(0);
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const hostedPreviewRef = useRef(snapshot.websitePreview);
  hostedPreviewRef.current = snapshot.websitePreview;
  const contextRef = useRef(context);
  contextRef.current = context;
  const catalogContextRef = useRef(catalogContext);
  catalogContextRef.current = catalogContext;
  const catalogSequence = useRef(0);
  const detailSequence = useRef(0);
  const previewSequence = useRef(0);
  const mutationSequence = useRef(0);
  const pendingRef = useRef(false);
  const mounted = useRef(true);
  const visibleCatalog = catalog.identity === catalogContext ? catalog.value : EMPTY_CATALOG;
  const visibleDetail = detail?.context === context ? detail.value : undefined;
  const previewEntry = websitePreviewEntry(visibleDetail?.contents ?? []);
  const hostedPreview = snapshot.websitePreview;
  const previewActionLabel = hostedPreview?.name === name ? copy.openPreview : copy.previewWebsite;
  const websiteEventId = snapshot.recentEvents.find((event) => event.type === "website")?.id;

  const closePreview = useCallback(() => {
    previewSequence.current += 1;
    previewRef.current?.preview.fill(0);
    previewRef.current = undefined;
    setPreviewTarget(undefined);
    setPreview(undefined);
    setPreviewError(undefined);
    setLoadingPreview(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      catalogSequence.current += 1;
      detailSequence.current += 1;
      previewSequence.current += 1;
      mutationSequence.current += 1;
      serverSequence.current += 1;
      previewRef.current?.preview.fill(0);
    };
  }, []);

  useEffect(() => {
    serverSequence.current += 1;
    serverPendingRef.current = undefined;
    setServerPending(undefined);
    setServerError(undefined);
  }, [identity]);

  useEffect(() => {
    closePreview();
    setForm(undefined);
    setFormError(undefined);
    setDeleteTarget(undefined);
    setOverwriteConfirmation(false);
    setActionError(undefined);
    setNotice(undefined);
    mutationSequence.current += 1;
    pendingRef.current = false;
    setPending(false);
    setDropUpload(undefined);
  }, [closePreview, context]);

  useEffect(() => { closePreview(); }, [closePreview, websiteEventId]);

  useEffect(() => {
    const request = ++catalogSequence.current;
    const expectedContext = catalogContext;
    setCatalogError(undefined);
    setLoadingMore(false);
    if (!connected) {
      setCatalog({ identity: expectedContext, value: EMPTY_CATALOG });
      setLoadingCatalog(false);
      return;
    }
    setLoadingCatalog(true);
    const timer = window.setTimeout(() => {
      void window.sliver.listWebsites({ query, limit: WEBSITE_LIMITS.pageSize }).then((result) => {
        if (request !== catalogSequence.current || expectedContext !== catalogContextRef.current) return;
        if (!result.ok) {
          setCatalogError(result.error);
          setCatalog({ identity: expectedContext, value: EMPTY_CATALOG });
          return;
        }
        setCatalog({ identity: expectedContext, value: result.value });
        setSelection((current) => current.identity === identity && current.name
          ? current
          : { identity, name: result.value.items[0]?.name ?? "" });
      }).catch((error: unknown) => {
        if (request === catalogSequence.current && expectedContext === catalogContextRef.current) setCatalogError(errorMessage(error));
      }).finally(() => {
        if (request === catalogSequence.current && expectedContext === catalogContextRef.current) setLoadingCatalog(false);
      });
    }, query ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [catalogContext, connected, identity, query, revision, websiteEventId]);

  useEffect(() => {
    const request = ++detailSequence.current;
    const expectedContext = context;
    setDetailError(undefined);
    if (!connected || !name) {
      setDetail(undefined);
      setLoadingDetail(false);
      return;
    }
    setLoadingDetail(true);
    void window.sliver.getWebsite({ name }).then((result) => {
      if (request !== detailSequence.current || expectedContext !== contextRef.current) return;
      if (!result.ok) {
        setDetail(undefined);
        setDetailError(result.error);
        return;
      }
      setDetail({ context: expectedContext, value: result.value });
    }).catch((error: unknown) => {
      if (request === detailSequence.current && expectedContext === contextRef.current) setDetailError(errorMessage(error));
    }).finally(() => {
      if (request === detailSequence.current && expectedContext === contextRef.current) setLoadingDetail(false);
    });
  }, [connected, context, name, revision, websiteEventId]);

  const loadMore = async () => {
    const cursor = visibleCatalog.page.nextCursor;
    if (!cursor || loadingMore || loadingCatalog) return;
    const expectedContext = catalogContext;
    const request = ++catalogSequence.current;
    setLoadingMore(true);
    try {
      const result = await window.sliver.listWebsites({ query, cursor, limit: WEBSITE_LIMITS.pageSize });
      if (request !== catalogSequence.current || expectedContext !== catalogContextRef.current) return;
      if (!result.ok) { setCatalogError(result.error); return; }
      setCatalog((current) => ({ identity: expectedContext, value: {
        ...result.value,
        items: [...new Map([...current.value.items, ...result.value.items].map((item) => [item.name, item])).values()],
      } }));
    } catch (error) {
      if (request === catalogSequence.current && expectedContext === catalogContextRef.current) setCatalogError(errorMessage(error));
    } finally {
      if (request === catalogSequence.current && expectedContext === catalogContextRef.current) setLoadingMore(false);
    }
  };

  const openPreview = async (item: WebsiteContentSummary) => {
    closePreview();
    const expectedContext = context;
    const request = ++previewSequence.current;
    setPreviewTarget(item);
    setPreview(undefined);
    setPreviewError(undefined);
    setLoadingPreview(true);
    try {
      const result = await window.sliver.getWebsiteContent({ name, path: item.path });
      if (request !== previewSequence.current || expectedContext !== contextRef.current) {
        if (result.ok) result.value.preview.fill(0);
        return;
      }
      if (!result.ok) { setPreviewError(result.error); return; }
      previewRef.current = result.value;
      setPreview(result.value);
    } catch (error) {
      if (request === previewSequence.current && expectedContext === contextRef.current) setPreviewError(errorMessage(error));
    } finally {
      if (request === previewSequence.current && expectedContext === contextRef.current) setLoadingPreview(false);
    }
  };

  const openForm = (kind: FormKind, item?: WebsiteContentSummary) => {
    closePreview();
    setForm({ kind, name: "", path: item?.path ?? (kind === "directory" ? "/" : ""), contentType: item?.contentType ?? (kind === "text" ? "text/html; charset=utf-8" : ""), includeHiddenDirectories: false });
    setFormError(undefined);
    setActionError(undefined);
  };

  const runOperation = async <T,>(operation: () => Promise<OperationResult<T>>, onSuccess: (value: T) => void, isForm = false): Promise<boolean> => {
    if (pendingRef.current || !connected) return false;
    const expectedContext = context;
    const request = ++mutationSequence.current;
    pendingRef.current = true;
    setPending(true);
    setActionError(undefined);
    setFormError(undefined);
    setNotice(undefined);
    const isCurrent = () => mounted.current && expectedContext === contextRef.current && request === mutationSequence.current;
    try {
      const result = await operation();
      if (!isCurrent()) return false;
      if (!result.ok) {
        if (isForm && result.error === "Website import canceled") return false;
        (isForm ? setFormError : setActionError)(result.error);
        return false;
      }
      onSuccess(result.value as T);
      return true;
    } catch (error) {
      if (isCurrent()) (isForm ? setFormError : setActionError)(errorMessage(error));
      return false;
    } finally {
      if (isCurrent()) {
        pendingRef.current = false;
        setPending(false);
      }
    }
  };

  const submitForm = async (confirmed = false): Promise<boolean> => {
    if (!form) return false;
    const { kind, path, contentType } = form;
    if (kind === "create" && !form.name.trim()) { setFormError(copy.websiteNameRequired); return false; }
    if (kind !== "create" && (!path.startsWith("/") || /[\r\n]/u.test(path))) {
      setFormError(copy.absoluteUrlPathRequired); return false;
    }
    if (["text", "mime"].includes(kind) && !contentType.trim()) { setFormError(copy.contentTypeRequired); return false; }
    if (kind === "text") {
      if (!isWebsiteTextContentType(contentType)) { setFormError(copy.textualContentTypeRequired); return false; }
      return runOperation(async () => {
        const result = await window.sliver.openWebsiteTextEditor({ name, path, mode: "create", contentType });
        return result.ok ? { ok: true, value: true } : result;
      }, () => setForm(undefined), true);
    }
    const replacing = kind === "replace" || (kind === "file" && visibleDetail?.contents.some((item) => item.path === path));
    if (replacing && !confirmed) { setOverwriteConfirmation(true); return false; }
    return runOperation<WebsiteDetail>(async () => {
      if (kind === "create") return window.sliver.createWebsite({ name: form.name.trim() });
      if (kind === "mime") return window.sliver.updateWebsiteContentType({ name, path, contentType });
      return window.sliver.importWebsiteFiles({ name, path, contentType, overwrite: Boolean(replacing), directory: kind === "directory",
        ...(kind === "directory" ? { includeHiddenDirectories: form.includeHiddenDirectories } : {}),
      });
    }, (value) => {
      setForm(undefined);
      setOverwriteConfirmation(false);
      setQuery("");
      setSelection({ identity, name: value.site.name });
      setDetail({ context: `${identity}\0${value.site.name}`, value });
      setRevision((current) => current + 1);
      setNotice(kind === "create" ? copy.websiteCreated : copy.websiteContentSaved);
    }, true);
  };

  const importDroppedFiles = async (files: File[]) => {
    if (!name || !connected || pendingRef.current || form || deleteTarget || previewTarget) return;
    if (files.length > WEBSITE_LIMITS.importFiles) {
      setActionError(copy.importFileLimit);
      return;
    }
    if (!files.length) return;
    const upload = { context, token: {} };
    setDropUpload(upload);
    try {
      await runOperation(() => window.sliver.importDroppedWebsiteFiles(files, { name }, (progress) => {
        if (!mounted.current || contextRef.current !== context) return;
        setDropUpload((current) => current?.token === upload.token ? { ...current, progress } : current);
      }), (value) => {
        if (!value) return;
        setDetail({ context, value });
        setRevision((current) => current + 1);
        setNotice(copy.websiteContentUploaded);
      });
    } finally {
      if (mounted.current) setDropUpload((current) => current?.token === upload.token ? undefined : current);
    }
  };

  const deleteSelected = async (): Promise<boolean> => {
    if (!deleteTarget) return false;
    const target = deleteTarget;
    const deleted = await runOperation(async () => {
      const result = target.kind === "website"
        ? await window.sliver.deleteWebsite({ name: target.name })
        : await window.sliver.deleteWebsiteContent({ name: target.name, path: target.path });
      return result.ok ? { ok: true, value: true } : result;
    }, () => {
      setDeleteTarget(undefined);
      closePreview();
      if (target.kind === "website" && target.name === name) setSelection({ identity, name: "" });
      setRevision((current) => current + 1);
      setNotice(target.kind === "website" ? copy.websiteDeleted : copy.contentDeleted);
    });
    if (!deleted && contextRef.current === context) setDeleteTarget(undefined);
    return deleted;
  };

  const exportContent = async (item: WebsiteContentSummary) => runOperation(
    () => window.sliver.exportWebsiteContent({ name, path: item.path }),
    (result) => { if (result.saved) setNotice(format(copy.savedFile, { name: result.fileName })); },
  );

  const runServerOperation = async (kind: "open" | "stop", operation: (isCurrent: () => boolean) => Promise<OperationResult>) => {
    if (serverPendingRef.current && !(kind === "stop" && serverPendingRef.current === "open")) return;
    const expectedIdentity = identity;
    const request = ++serverSequence.current;
    serverPendingRef.current = kind;
    setServerPending(kind);
    setServerError(undefined);
    const isCurrent = () => mounted.current && expectedIdentity === identityRef.current && request === serverSequence.current;
    try {
      const result = await operation(isCurrent);
      if (isCurrent() && !result.ok) setServerError(result.error);
    } catch (error) {
      if (isCurrent()) setServerError(errorMessage(error));
    } finally {
      if (isCurrent()) {
        serverPendingRef.current = undefined;
        setServerPending(undefined);
      }
    }
  };

  const openRenderedPreview = (item: WebsiteContentSummary) => runServerOperation("open",
    () => window.sliver.openWebsiteRenderedPreview({ name, path: item.path }));

  const previewWebsite = (website: string) => {
    if (!mounted.current || identityRef.current !== identity || !connected || pendingRef.current) return;
    void runServerOperation("open", async (isCurrent) => {
      const result = await window.sliver.getWebsite({ name: website });
      if (!isCurrent()) return { ok: true };
      if (!result.ok) return result;
      const entry = websitePreviewEntry(result.value.contents);
      if (!entry) return { ok: false, error: copy.noContentToPreview };
      return window.sliver.openWebsiteRenderedPreview({ name: website, path: entry.path });
    });
  };

  const selectPreviewWebsite = (website: string) => {
    if (website !== hostedPreview?.name) previewWebsite(website);
  };

  const editContent = async (item: WebsiteContentSummary) => runOperation(async () => {
    const result = await window.sliver.openWebsiteTextEditor({ name, path: item.path, mode: "edit" });
    return result.ok ? { ok: true, value: true } : result;
  }, closePreview);

  const contentAction = (action: string, item: WebsiteContentSummary) => {
    if (pendingRef.current) return;
    if (action === "edit") void editContent(item);
    else if (action === "replace") openForm("replace", item);
    else if (action === "mime") openForm("mime", item);
    else if (action === "copy") void exportContent(item);
    else if (action === "delete") setDeleteTarget({ kind: "content", name, path: item.path });
  };

  const columns: DataGridColumn<WebsiteContentSummary>[] = [
    { id: "path", header: copy.urlPath, accessorKey: "path", isRowHeader: true, allowsSorting: true, minWidth: 200, cell: (item) => (
      <Button aria-label={format(copy.inspectPath, { path: item.path })} className="h-auto min-h-8 max-w-full justify-start whitespace-normal break-all px-0 text-start font-mono text-xs" variant="ghost" size="sm" isDisabled={pending} onPress={() => void openPreview(item)}>{item.path}</Button>
    ) },
    { id: "contentType", header: copy.contentType, accessorKey: "contentType", allowsSorting: true, minWidth: 180 },
    { id: "sizeBytes", header: copy.size, align: "end", minWidth: 90, cell: (item) => <span className="tabular-nums">{formatBytes(item.sizeBytes)}</span> },
    { id: "actions", header: copy.actions, align: "end", width: 112, cell: (item) => (
      <div className="flex justify-end gap-1">
        <IconButton label={format(copy.previewPath, { path: item.path })} icon={faEye} disabled={pending || Boolean(serverPending)} onPress={() => void openRenderedPreview(item)} />
        <Dropdown>
          <Tooltip><Button aria-label={format(copy.actionsForPath, { path: item.path })} isIconOnly isDisabled={pending} size="sm" variant="ghost"><FontAwesomeIcon aria-hidden icon={faEllipsisVertical} /></Button><Tooltip.Content>{copy.contentActions}</Tooltip.Content></Tooltip>
          <Dropdown.Popover placement="bottom end">
            <Dropdown.Menu aria-label={format(copy.actionsForPath, { path: item.path })} disabledKeys={isWebsiteTextContentType(item.contentType) && Number(item.sizeBytes) <= WEBSITE_LIMITS.previewBytes ? [] : ["edit"]} onAction={(key) => contentAction(String(key), item)}>
              <Dropdown.Item id="edit" textValue={copy.edit}><FontAwesomeIcon aria-hidden icon={faPenToSquare} className="size-4 shrink-0 text-muted" /><Label>{copy.edit}</Label></Dropdown.Item>
              <Dropdown.Item id="replace" textValue={copy.replace}><FontAwesomeIcon aria-hidden icon={faArrowRightArrowLeft} className="size-4 shrink-0 text-muted" /><Label>{copy.replace}</Label></Dropdown.Item>
              <Dropdown.Item id="mime" textValue={copy.changeContentType}><FontAwesomeIcon aria-hidden icon={faTag} className="size-4 shrink-0 text-muted" /><Label>{copy.changeContentType}</Label></Dropdown.Item>
              <Dropdown.Item id="copy" textValue={copy.saveCopy}><FontAwesomeIcon aria-hidden icon={faDownload} className="size-4 shrink-0 text-muted" /><Label>{copy.saveCopy}</Label></Dropdown.Item>
              <Dropdown.Item id="delete" textValue={copy.delete} variant="danger"><FontAwesomeIcon aria-hidden icon={faTrash} className="size-4 shrink-0" /><Label>{copy.delete}</Label></Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      </div>
    ) },
  ];
  const editableText = useMemo(() => preview ? decodeWebsiteEditableText(preview) : null, [preview]);

  return (
    <section className="page-stack websites-page" aria-labelledby="websites-page-heading">
      <header className="page-heading websites-page__header">
        <div className="min-w-0">
          <div className="eyebrow"><FontAwesomeIcon aria-hidden icon={faGlobe} /> {copy.hostedContent}</div>
          <h1 id="websites-page-heading">{copy.websites}</h1>
          <p>{copy.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tooltip>
            <Button aria-label={copy.localPreview} aria-describedby={serverStatusId} aria-haspopup="dialog" size="sm" variant="secondary" onPress={() => setServerDialogOpen(true)}>
              <FontAwesomeIcon aria-hidden icon={faServer} className={hostedPreview ? "text-success" : "text-muted"} /> {copy.localPreview}
            </Button>
            <Tooltip.Content>{hostedPreview ? format(copy.hostingName, { name: hostedPreview.name }) : copy.previewServerStopped}</Tooltip.Content>
          </Tooltip>
          <span id={serverStatusId} className="sr-only">{hostedPreview ? format(copy.hostingName, { name: hostedPreview.name }) : copy.previewServerStopped}</span>
          <Button variant="secondary" isDisabled={!connected || pending} onPress={() => setRevision((current) => current + 1)}><FontAwesomeIcon aria-hidden icon={faRotate} /> {copy.refresh}</Button>
          <Button isDisabled={!connected || pending} onPress={() => openForm("create")}><FontAwesomeIcon aria-hidden icon={faPlus} /> {copy.createWebsite}</Button>
        </div>
      </header>
      <ScrollShadow
        aria-label={copy.hostedWebsiteContent}
        className="websites-page__viewport min-h-0 flex-1 overflow-y-auto overscroll-contain"
        hideScrollBar={false}
        orientation="vertical"
        role="region"
        size={28}
        tabIndex={0}
      >
        <div className="page-stack websites-page__content">
          {actionError ? <InlineError message={actionError} /> : null}
          {serverError && !serverDialogOpen ? <InlineError message={serverError} /> : null}
          {notice ? <p role="status" className="text-sm text-success">{notice}</p> : null}
          {!connected ? <WebsiteEmpty title={copy.connectToServer} description={copy.availableAfterConnection} /> : (
            <div className="websites-page__columns grid min-w-0">
              <Card className="websites-page__selector min-h-0 min-w-0 self-start xl:sticky xl:top-0 xl:max-h-[100cqh]" variant="secondary">
                <Card.Header className="shrink-0"><Card.Title>{copy.websites}</Card.Title><Card.Description>{format(copy.availableCount, { count: visibleCatalog.page.total })}</Card.Description></Card.Header>
                <Card.Content className="flex min-h-0 flex-col gap-3">
                  <SearchField aria-label={copy.searchWebsites} className="shrink-0" value={query} onChange={setQuery} variant="secondary">
                    <SearchField.Group><SearchField.SearchIcon><FontAwesomeIcon aria-hidden icon={faMagnifyingGlass} /></SearchField.SearchIcon><SearchField.Input maxLength={256} placeholder={copy.searchWebsites} /><SearchField.ClearButton /></SearchField.Group>
                  </SearchField>
                  {catalogError ? <InlineError message={catalogError} /> : null}
                  {loadingCatalog ? <WebsiteLoading label={copy.loadingWebsites} className="shrink-0" /> : null}
                  <ScrollShadow aria-label={copy.websiteSelection} className="min-h-0 max-h-[520px] overflow-y-auto overscroll-contain" hideScrollBar={false} orientation="vertical" role="region" size={24} tabIndex={0}>
                    <div className="flex flex-col gap-1">
                      {visibleCatalog.items.map((site) => <ApplicationContextMenuScope key={site.name} actions={[
                        {
                          id: "preview-website", label: copy.previewWebsite, icon: faEye,
                          isDisabled: pending || Boolean(serverPending) || site.contentCount === 0,
                          onAction: () => previewWebsite(site.name),
                        },
                        ...(hostedPreview?.name === site.name ? [{
                          id: "stop-preview-server", label: copy.stopPreviewServer, icon: faStop,
                          isDisabled: serverPending === "stop",
                          onAction: () => {
                            if (mounted.current && identityRef.current === identity
                              && hostedPreviewRef.current?.name === site.name
                              && hostedPreviewRef.current?.origin === hostedPreview.origin) {
                              void runServerOperation("stop", () => window.sliver.stopWebsiteRenderedPreview());
                            }
                          },
                        }] : []),
                        {
                          id: "delete-website", label: copy.deleteWebsite, icon: faTrash, variant: "danger",
                          isDisabled: pending,
                          onAction: () => {
                            if (mounted.current && identityRef.current === identity && !pendingRef.current) {
                              setDeleteTarget({ kind: "website", name: site.name });
                            }
                          },
                        },
                      ]}>
                        <Button className="h-auto min-h-12 w-full justify-start px-3 py-2 text-start" variant={name === site.name ? "secondary" : "ghost"} aria-pressed={name === site.name} onPress={() => setSelection({ identity, name: site.name })}>
                          <span className="min-w-0 flex-1"><span className="block truncate">{site.name}</span><span className="block text-xs font-normal tabular-nums text-muted">{format(site.contentCount === 1 ? copy.fileCount : copy.filesCount, { count: site.contentCount })} · {formatBytes(site.totalSizeBytes)}</span></span>
                          {hostedPreview?.name === site.name ? <Chip size="sm" color="success" variant="soft" className="shrink-0">{copy.previewing}</Chip> : null}
                        </Button>
                      </ApplicationContextMenuScope>)}
                    </div>
                  </ScrollShadow>
                  {!loadingCatalog && visibleCatalog.items.length === 0 && !catalogError ? <p className="py-4 text-sm text-muted">{query ? copy.noMatchingWebsites : copy.noWebsitesYet}</p> : null}
                  {visibleCatalog.page.nextCursor ? <Button className="shrink-0" variant="secondary" size="sm" isPending={loadingMore} onPress={() => void loadMore()}><FontAwesomeIcon aria-hidden icon={faChevronDown} /> {copy.loadMoreWebsites}</Button> : null}
                </Card.Content>
              </Card>
              <WebsiteUploadDropZone key={context} name={name}
                isDisabled={!name || pending || loadingDetail || Boolean(form || deleteTarget || previewTarget)}
                isPending={dropUpload?.context === context && pending}
                progress={dropUpload?.context === context ? dropUpload.progress : undefined}
                onDropFiles={(files) => { void importDroppedFiles(files); }}>
                <Card className="min-w-0" variant="secondary">
                  <Card.Header>
                    <div className="min-w-0"><Card.Title className="break-all">{name || copy.websiteContent}</Card.Title>{!name && !loadingCatalog ? <Card.Description>{copy.selectWebsiteHint}</Card.Description> : null}</div>
                  </Card.Header>
                  <Card.Content className="min-w-0 p-0">
                    {name ? <div role="group" aria-label={copy.websiteActions} className="flex items-center gap-2 overflow-x-auto px-4 pt-1 pb-4">
                      <Tooltip>
                        <Button aria-label={previewActionLabel} className="shrink-0" isIconOnly size="sm" variant="secondary" isDisabled={pending || Boolean(serverPending) || loadingDetail || !previewEntry} onPress={() => { if (previewEntry) void openRenderedPreview(previewEntry); }}><FontAwesomeIcon aria-hidden icon={faEye} /></Button>
                        <Tooltip.Content>{previewActionLabel}</Tooltip.Content>
                      </Tooltip>
                      <Button className="shrink-0" size="sm" isDisabled={pending || loadingDetail} onPress={() => openForm("text")}><FontAwesomeIcon aria-hidden icon={faFileLines} /> {copy.addText}</Button>
                      <Button className="shrink-0" size="sm" variant="secondary" isDisabled={pending || loadingDetail} onPress={() => openForm("file")}><FontAwesomeIcon aria-hidden icon={faFileArrowUp} /> {copy.addLocalFile}</Button>
                      <Button className="shrink-0" size="sm" variant="secondary" isDisabled={pending || loadingDetail} onPress={() => openForm("directory")}><FontAwesomeIcon aria-hidden icon={faFolderOpen} /> {copy.importDirectory}</Button>
                      <Tooltip>
                        <Button aria-label={copy.deleteWebsite} className="ml-auto shrink-0" isIconOnly size="sm" variant="danger-soft" isDisabled={pending} onPress={() => setDeleteTarget({ kind: "website", name })}><FontAwesomeIcon aria-hidden icon={faTrash} /></Button>
                        <Tooltip.Content>{copy.deleteWebsite}</Tooltip.Content>
                      </Tooltip>
                    </div> : null}
                    {detailError ? <div className="px-4 pb-4"><InlineError message={detailError} /></div> : null}
                    {loadingDetail && Boolean(visibleDetail?.contents.length) ? <WebsiteLoading label={copy.loadingContent} className="px-4 pb-3" /> : null}
                    {name ? <DataGrid aria-label={copy.websiteContent} columns={columns} contentClassName="min-w-[620px]" data={visibleDetail?.contents ?? []} getRowId={(item) => item.path} variant="secondary" onRowAction={(key) => { const item = visibleDetail?.contents.find((entry) => entry.path === key); if (item) void openPreview(item); }} renderEmptyState={() => loadingDetail
                      ? <WebsiteLoading label={copy.loadingContent} />
                      : <WebsiteEmpty title={detailError ? copy.contentUnavailable : copy.noContentYet} description={detailError ? copy.refreshToRetry : copy.addContentHint} />}
                    /> : loadingCatalog ? <WebsiteLoading label={copy.loadingContent} /> : <WebsiteEmpty title={copy.selectWebsite} description={copy.websiteDetailsHint} />}
                    {visibleDetail?.truncated ? <p role="status" className="px-4 py-3 text-sm text-warning">{copy.listingLimit}</p> : null}
                  </Card.Content>
                </Card>
              </WebsiteUploadDropZone>
            </div>
          )}
        </div>
      </ScrollShadow>

      <Modal.Backdrop isOpen={serverDialogOpen} onOpenChange={setServerDialogOpen} variant="blur">
        <Modal.Container placement="center" scroll="inside" size="sm">
          <Modal.Dialog className="sm:max-w-[480px]">
            <Modal.CloseTrigger />
            <Modal.Header className="pr-10">
              <Modal.Heading>{copy.localPreview}</Modal.Heading>
              <p className="text-sm text-muted">{copy.manageLocalPreview}</p>
            </Modal.Header>
            <Modal.Body className="flex flex-col gap-4">
              <div className="min-w-0" aria-live="polite">
                <Chip size="sm" color={hostedPreview ? "success" : "default"} variant="soft">{hostedPreview ? copy.running : copy.stopped}</Chip>
                {hostedPreview ? <>
                  <p className="mt-3 break-all text-sm text-foreground">{copy.hosting} <strong>{hostedPreview.name}</strong></p>
                  <p className="mt-1 break-all font-mono text-xs text-muted">{hostedPreview.url}</p>
                </> : <p className="mt-3 text-sm text-muted">{copy.noWebsitePreviewed}</p>}
              </div>
              <WebsitePreviewSelect identity={identity} connected={connected} websiteEventId={websiteEventId} currentName={hostedPreview?.name} disabled={pending || Boolean(serverPending)} onChange={selectPreviewWebsite} />
              {serverPending === "open" ? <p role="status" className="text-xs text-muted">{copy.openingBrowserPreview}</p> : null}
              {serverError ? <InlineError message={serverError} /> : null}
            </Modal.Body>
            <Modal.Footer className="flex-wrap">
              <Button size="sm" variant="tertiary" onPress={() => setServerDialogOpen(false)}><FontAwesomeIcon aria-hidden icon={faXmark} /> {copy.close}</Button>
              {hostedPreview ? <>
                <Button size="sm" variant="secondary" isDisabled={!connected || pending || Boolean(serverPending)} onPress={() => void runServerOperation("open", () => window.sliver.openWebsiteRenderedPreview({ name: hostedPreview.name, path: hostedPreview.path }))}><FontAwesomeIcon aria-hidden icon={faArrowUpRightFromSquare} /> {copy.openInBrowser}</Button>
                <Button size="sm" variant="danger-soft" isDisabled={serverPending === "stop"} isPending={serverPending === "stop"} onPress={() => void runServerOperation("stop", () => window.sliver.stopWebsiteRenderedPreview())}><FontAwesomeIcon aria-hidden icon={faStop} /> {serverPending === "stop" ? copy.stopping : copy.stopServer}</Button>
              </> : null}
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      <EditorDialog form={form} error={formError} pending={pending} onChange={(next) => { setForm(next); setFormError(undefined); }} onClose={() => { if (!pending) setForm(undefined); }} onSubmit={() => void submitForm()} />

      <Modal.Backdrop isOpen={Boolean(previewTarget)} variant="blur" onOpenChange={(open) => { if (!open && !pending) closePreview(); }}>
        <Modal.Container placement="center" scroll="inside" size="lg">
          <Modal.Dialog className="sm:max-w-[900px]">
            <Modal.CloseTrigger isDisabled={pending} />
            <Modal.Header className="pr-10"><Modal.Heading className="break-all">{previewTarget?.path ?? copy.contentPreview}</Modal.Heading><p className="text-xs text-muted">{previewTarget?.contentType} · {formatBytes(previewTarget?.sizeBytes ?? "0")}</p></Modal.Header>
            <Modal.Body className="flex flex-col gap-4">
              {loadingPreview ? <p role="status">{copy.loadingContentPreview}</p> : null}
              {previewError ? <InlineError message={previewError} /> : null}
              {serverError ? <InlineError message={serverError} /> : null}
              {preview ? <WebsiteContentPreview content={preview} /> : null}
              {previewTarget?.sha256 ? <dl className="text-xs"><dt className="text-muted">SHA-256</dt><dd className="break-all font-mono">{previewTarget.sha256}</dd></dl> : null}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" isDisabled={pending || Boolean(serverPending)} onPress={() => { if (previewTarget) void openRenderedPreview(previewTarget); }}><FontAwesomeIcon aria-hidden icon={faEye} /> {copy.previewInBrowser}</Button>
                <Button size="sm" variant="secondary" isDisabled={pending || editableText === null} onPress={() => { if (previewTarget && editableText !== null) void editContent(previewTarget); }}><FontAwesomeIcon aria-hidden icon={faPenToSquare} /> {copy.editText}</Button>
                <Button size="sm" variant="secondary" isDisabled={pending} onPress={() => { if (previewTarget) openForm("replace", previewTarget); }}><FontAwesomeIcon aria-hidden icon={faArrowRightArrowLeft} /> {copy.replaceFromFile}</Button>
                <Button size="sm" variant="secondary" isDisabled={pending} onPress={() => { if (previewTarget) openForm("mime", previewTarget); }}><FontAwesomeIcon aria-hidden icon={faTag} /> {copy.changeContentType}</Button>
                <Button size="sm" variant="secondary" isPending={pending} onPress={() => { if (previewTarget) void exportContent(previewTarget); }}><FontAwesomeIcon aria-hidden icon={faDownload} /> {copy.saveCopy}</Button>
                <Button size="sm" variant="danger-soft" isDisabled={pending} onPress={() => { if (previewTarget) setDeleteTarget({ kind: "content", name, path: previewTarget.path }); }}><FontAwesomeIcon aria-hidden icon={faTrash} /> {copy.delete}</Button>
              </div>
              <p className="text-xs text-muted">{copy.browserPreviewHint}</p>
              {preview && editableText === null ? <p className="text-xs text-muted">{copy.textEditorLimitHint}</p> : null}
              {actionError ? <InlineError message={actionError} /> : null}
            </Modal.Body>
            <Modal.Footer><Button variant="tertiary" isDisabled={pending} onPress={closePreview}><FontAwesomeIcon aria-hidden icon={faXmark} /> {copy.close}</Button></Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      <ConfirmDialog isOpen={overwriteConfirmation} title={copy.replaceHostedContent} description={format(copy.replaceDescription, { path: form?.path ?? copy.thisPath })} confirmLabel={copy.replaceContent} isPending={pending} onOpenChange={(open) => { if (!pending) setOverwriteConfirmation(open); }} onConfirm={async () => { setOverwriteConfirmation(false); return submitForm(true); }} />
      <ConfirmDialog isOpen={Boolean(deleteTarget)} title={deleteTarget?.kind === "website" ? copy.deleteWebsiteQuestion : copy.deleteHostedContentQuestion} description={deleteTarget?.kind === "website" ? format(copy.deleteWebsiteDescription, { name: deleteTarget.name }) : format(copy.deleteContentDescription, { path: deleteTarget?.kind === "content" ? deleteTarget.path : copy.thisPath, name })} confirmLabel={deleteTarget?.kind === "website" ? copy.deleteWebsite : copy.deleteContent} isPending={pending} onOpenChange={(open) => { if (!open && !pending) setDeleteTarget(undefined); }} onConfirm={deleteSelected} />
    </section>
  );
}

function EditorDialog({ form, error, pending, onChange, onClose, onSubmit }: { form: ContentForm | undefined; error: string | undefined; pending: boolean; onChange: (value: ContentForm) => void; onClose: () => void; onSubmit: () => void }): React.JSX.Element {
  const copy = useLocalizedCopy(websiteCopy);
  const formTitles: Record<FormKind, string> = {
    create: copy.createWebsite, text: copy.addTextContent, file: copy.addLocalFile, directory: copy.importDirectory,
    replace: copy.replaceContent, mime: copy.changeContentType,
  };
  const kind = form?.kind;
  const update = <K extends keyof ContentForm,>(key: K, value: ContentForm[K]) => { if (form) onChange({ ...form, [key]: value }); };
  return <Modal.Backdrop isOpen={Boolean(form)} isDismissable={!pending} isKeyboardDismissDisabled={pending} variant="blur" onOpenChange={(open) => { if (!open) onClose(); }}>
    <Modal.Container placement="center" scroll="inside" size="sm">
      <Modal.Dialog>
        <Modal.CloseTrigger isDisabled={pending} />
        <Modal.Header className="pr-10"><Modal.Heading>{kind ? formTitles[kind] : copy.websiteContent}</Modal.Heading></Modal.Header>
        <Modal.Body className="flex flex-col gap-4">
          {kind === "create" ? <TextField fullWidth isDisabled={pending} value={form?.name ?? ""} variant="secondary" onChange={(value) => update("name", value)}><Label>{copy.websiteName}</Label><Input maxLength={256} autoFocus placeholder="public-site" /><Description>{copy.listenerProfileHint}</Description></TextField> : <>
            <TextField fullWidth isDisabled={pending || kind === "replace" || kind === "mime"} value={form?.path ?? ""} variant="secondary" onChange={(value) => update("path", value)}><Label>{kind === "directory" ? copy.baseUrlPath : copy.urlPath}</Label><Input maxLength={2048} placeholder={kind === "directory" ? "/assets/" : "/index.html"} /><Description>{kind === "directory" ? copy.directoryPathHint : copy.exactPathHint}</Description></TextField>
            <TextField fullWidth isDisabled={pending} value={form?.contentType ?? ""} variant="secondary" onChange={(value) => update("contentType", value)}><Label>{copy.contentType}</Label><Input maxLength={256} placeholder={kind === "text" ? "text/html; charset=utf-8" : copy.detectFromFile} /><Description>{kind === "file" || kind === "directory" ? copy.optionalContentTypeHint : copy.httpContentTypeHint}</Description></TextField>
            {kind === "directory" ? <Checkbox isDisabled={pending} isSelected={form?.includeHiddenDirectories ?? false} variant="secondary" onChange={(value) => update("includeHiddenDirectories", value)}>
              <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>{copy.includeHiddenDirectories}</Checkbox.Content>
              <Description>{copy.hiddenDirectoriesHint}</Description>
            </Checkbox> : null}
            {kind === "text" ? <p className="text-sm text-muted">{copy.separateEditorHint}</p> : null}
          </>}
          {error ? <InlineError message={error} /> : null}
        </Modal.Body>
        <Modal.Footer><Button variant="tertiary" isDisabled={pending} onPress={onClose}><FontAwesomeIcon aria-hidden icon={faXmark} /> {copy.cancel}</Button><Button isPending={pending} onPress={onSubmit}><FontAwesomeIcon aria-hidden icon={kind === "create" ? faPlus : kind === "file" || kind === "replace" ? faFileArrowUp : kind === "directory" ? faFolderOpen : kind === "text" ? faPenToSquare : faFloppyDisk} />{kind === "create" ? copy.createWebsite : kind === "file" || kind === "replace" ? copy.chooseFileAndUpload : kind === "directory" ? copy.chooseDirectoryAndUpload : kind === "text" ? copy.openEditor : copy.saveContent}</Button></Modal.Footer>
      </Modal.Dialog>
    </Modal.Container>
  </Modal.Backdrop>;
}

function WebsiteLoading({ label, className = "min-h-48 justify-center p-8" }: { label: string; className?: string }): React.JSX.Element {
  return <div role="status" aria-label={label} className={`flex items-center gap-3 text-sm text-muted ${className}`}><Spinner aria-hidden size="sm" /><span>{label}…</span></div>;
}

function WebsiteEmpty({ title, description }: { title: string; description: string }): React.JSX.Element {
  return <EmptyState className="py-8"><EmptyState.Header><EmptyState.Media variant="icon"><FontAwesomeIcon aria-hidden icon={faGlobe} /></EmptyState.Media><EmptyState.Title>{title}</EmptyState.Title><EmptyState.Description>{description}</EmptyState.Description></EmptyState.Header></EmptyState>;
}

function InlineError({ message }: { message: string }): React.JSX.Element {
  return <p role="alert" className="break-words text-sm text-danger">{message}</p>;
}

function IconButton({ label, icon, disabled, danger = false, onPress }: { label: string; icon: IconDefinition; disabled: boolean; danger?: boolean; onPress: () => void }): React.JSX.Element {
  return <Tooltip><Button aria-label={label} isIconOnly isDisabled={disabled} size="sm" variant="ghost" {...(danger ? { className: "text-danger" } : {})} onPress={onPress}><FontAwesomeIcon aria-hidden icon={icon} /></Button><Tooltip.Content>{label}</Tooltip.Content></Tooltip>;
}

function formatBytes(value: string): string {
  const size = Number(value);
  if (!Number.isFinite(size)) return value;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MiB`;
}

function websiteBackendIdentity(snapshot: SliverSnapshot): string {
  const connection = snapshot.connection;
  return [connection.status, connection.epoch, connection.incarnation, connection.server, connection.configName].join(":");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The website operation failed.";
}

function websitePreviewEntry(contents: WebsiteContentSummary[]): WebsiteContentSummary | undefined {
  for (const path of ["/", "/index.html", "/index.htm"]) {
    const entry = contents.find((item) => item.path === path);
    if (entry) return entry;
  }
  return contents.find((item) => ["text/html", "application/xhtml+xml"].includes(item.contentType.split(";", 1)[0]?.trim().toLowerCase() ?? "")) ?? contents[0];
}
