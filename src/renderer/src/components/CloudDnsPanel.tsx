import { faArrowLeft, faArrowsRotate, faPen, faTrash } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Alert, Button, Description, Input, Label, Modal, Pagination, Spinner, TextArea, TextField, Tooltip } from "@heroui/react";
import { DataGrid, type DataGridColumn, type DataGridProps, type DataGridSortDescriptor } from "@heroui-pro/react/data-grid";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { NativeSelect } from "@heroui-pro/react/native-select";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import type { CloudCredentialSummary } from "../../../shared/cloud-deployment-contracts";
import type { CloudDeploymentAPI } from "../../../shared/cloud-deployment-ipc";
import {
  CLOUD_DNS_RECORD_TYPES,
  parseCloudDnsRecordSpec,
  type CloudDnsRecord,
  type CloudDnsRecordSpec,
  type CloudDnsRecordType,
  type CloudDnsZone,
} from "../../../shared/cloud-dns-contracts";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { cloudDnsCopy } from "../i18n/cloud-dns-copy";

type CloudDnsCopy = typeof cloudDnsCopy.en;
function format(message: string, values: Record<string, string | number>): string {
  return message.replace(/\{(\w+)\}/gu, (_, key: string) => String(values[key] ?? ""));
}

type DnsAPI = Pick<CloudDeploymentAPI,
  "listDnsZones" | "listDnsRecords" | "createDnsRecord" | "updateDnsRecord" | "deleteDnsRecord">;
type DnsView = { readonly kind: "zones" } | { readonly kind: "all" } | { readonly kind: "zone"; readonly zone: CloudDnsZone };
type RecordEditor = { readonly mode: "create"; readonly zoneId: string } | { readonly mode: "edit"; readonly record: CloudDnsRecord };

type ZonesLoaded = (credentialId: string, zones: readonly CloudDnsZone[] | null) => void;

export function CloudDnsPanel({ api, credentials, onShowCredentials, onZonesLoaded }: {
  readonly api: DnsAPI;
  readonly credentials: readonly CloudCredentialSummary[];
  readonly onShowCredentials: () => void;
  readonly onZonesLoaded?: ZonesLoaded;
}): React.JSX.Element {
  const copy = useLocalizedCopy(cloudDnsCopy);
  const [credentialId, setCredentialId] = useState(credentials[0]?.id ?? "");
  const credential = credentials.find(({ id }) => id === credentialId) ?? credentials[0];

  if (!credential) return <EmptyState className="py-12">
    <EmptyState.Title>{copy.addCloudAccount}</EmptyState.Title>
    <EmptyState.Description>{copy.accountRequiredHint}</EmptyState.Description>
    <EmptyState.Content><Button onPress={onShowCredentials}>{copy.manageCredentials}</Button></EmptyState.Content>
  </EmptyState>;

  return <section aria-label={copy.dnsManagement} className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 className="text-xl font-semibold">DNS</h2>
        <p className="mt-1 text-sm text-muted">{copy.browseZonesHint}</p>
      </div>
      <NativeSelect className="w-72 max-w-full">
        <Label>{copy.dnsAccount}</Label>
        <NativeSelect.Trigger aria-label={copy.dnsAccount} value={credential.id} onChange={(event) => setCredentialId(event.target.value)}>
          {credentials.map((item) => <NativeSelect.Option key={item.id} value={item.id}>
            {item.label} · {item.provider === "aws" ? "AWS" : "Azure"}
          </NativeSelect.Option>)}
          <NativeSelect.Indicator />
        </NativeSelect.Trigger>
      </NativeSelect>
    </div>
    <AccountDnsBrowser api={api} credential={credential} key={credential.id} onZonesLoaded={onZonesLoaded} />
  </section>;
}

function AccountDnsBrowser({ api, credential, onZonesLoaded }: { readonly api: DnsAPI; readonly credential: CloudCredentialSummary; readonly onZonesLoaded?: ZonesLoaded | undefined }): React.JSX.Element {
  const copy = useLocalizedCopy(cloudDnsCopy);
  const [view, setView] = useState<DnsView>({ kind: "zones" });
  const [zones, setZones] = useState<readonly CloudDnsZone[]>([]);
  const [records, setRecords] = useState<readonly CloudDnsRecord[]>([]);
  const [zonesLoading, setZonesLoading] = useState(true);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [zonesError, setZonesError] = useState<string | null>(null);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<RecordEditor | null>(null);
  const [deleting, setDeleting] = useState<CloudDnsRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const zoneId = view.kind === "zone" ? view.zone.id : null;
  const showsRecords = view.kind !== "zones";

  useEffect(() => {
    let active = true;
    setZonesLoading(true);
    setZonesError(null);
    void (async () => {
      try {
        const result = await api.listDnsZones({ credentialId: credential.id });
        if (!active) return;
        if (!result.ok) throw new Error(result.error);
        setZones(result.value);
        onZonesLoaded?.(credential.id, result.value);
      } catch (error) {
        if (active) { setZones([]); setZonesError(errorMessage(error, copy)); onZonesLoaded?.(credential.id, null); }
      } finally { if (active) setZonesLoading(false); }
    })();
    return () => { active = false; };
  }, [api, credential.id, revision, onZonesLoaded, copy]);

  useEffect(() => {
    let active = true;
    setRecords([]);
    setRecordsError(null);
    setRecordsLoading(showsRecords);
    if (showsRecords) void (async () => {
      try {
        const result = await api.listDnsRecords({ credentialId: credential.id, zoneId });
        if (!active) return;
        if (!result.ok) throw new Error(result.error);
        setRecords(result.value);
      } catch (error) { if (active) setRecordsError(errorMessage(error, copy)); }
      finally { if (active) setRecordsLoading(false); }
    })();
    return () => { active = false; };
  }, [api, credential.id, showsRecords, zoneId, revision, copy]);

  const navigate = (next: DnsView): void => {
    setSearch("");
    setRecords([]);
    setRecordsError(null);
    setRecordsLoading(next.kind !== "zones");
    setNotice(null);
    setView(next);
  };
  const refresh = (): void => { setNotice(null); setRevision((value) => value + 1); };
  const changed = (message: string): void => {
    setEditor(null);
    setDeleting(null);
    setNotice(message);
    setRevision((value) => value + 1);
  };
  const needle = search.trim().toLowerCase();
  const visibleZones = zones.filter((zone) => `${zone.name} ${zone.id} ${zone.resourceGroupName ?? ""}`.toLowerCase().includes(needle));
  const zoneById = new Map(zones.map((zone) => [zone.id, zone]));
  const visibleRecords = records.filter((record) => `${record.name} ${record.type} ${record.zoneName} ${dnsZoneScope(zoneById.get(record.zoneId), record.zoneId, copy)} ${record.values.join(" ")}`.toLowerCase().includes(needle));
  const loading = showsRecords ? recordsLoading : zonesLoading;
  const error = showsRecords ? recordsError : zonesError;
  const zoneColumns: DataGridColumn<CloudDnsZone>[] = [
    { id: "name", header: copy.zone, accessorKey: "name", isRowHeader: true, allowsSorting: true, minWidth: 220,
      cell: (zone) => <Button className="h-auto justify-start px-0 py-1 font-mono text-sm" variant="ghost" onPress={() => navigate({ kind: "zone", zone })}>{zone.name}</Button> },
    { id: "visibility", header: copy.visibility, cell: (zone) => zone.private ? copy.private : copy.public, minWidth: 100 },
    { id: "recordCount", header: copy.recordSets, accessorKey: "recordCount", align: "end", minWidth: 110,
      cell: (zone) => <span className="tabular-nums">{zone.recordCount ?? "—"}</span> },
    { id: "scope", header: credential.provider === "azure" ? copy.resourceGroup : copy.zoneId, minWidth: 180,
      cell: (zone) => <span className="font-mono text-xs text-muted">{zone.resourceGroupName ?? zone.id}</span> },
  ];
  const recordColumns: DataGridColumn<CloudDnsRecord>[] = [
    { id: "name", header: copy.name, accessorKey: "name", isRowHeader: true, allowsSorting: true, headerClassName: "w-[22%]",
      cell: (record) => <span className="block min-w-0 break-all font-mono text-xs">{record.name}</span> },
    ...(view.kind === "all" ? [{ id: "zone", header: copy.zone, accessorKey: "zoneName" as const, allowsSorting: true, headerClassName: "w-[16%]",
      cell: (record: CloudDnsRecord) => {
        const zone = zoneById.get(record.zoneId);
        return <div className="min-w-0">
          <Button className="h-auto min-w-0 justify-start whitespace-normal break-all px-0 py-1 text-left text-sm" variant="ghost" onPress={() => {
            if (zone) navigate({ kind: "zone", zone });
          }} isDisabled={!zone}>{record.zoneName}</Button>
          <p className="break-all text-xs text-muted">{dnsZoneScope(zone, record.zoneId, copy)}</p>
        </div>;
      } }] : []),
    { id: "type", header: copy.type, accessorKey: "type", allowsSorting: true, headerClassName: "w-16" },
    { id: "ttl", header: "TTL (s)", accessorKey: "ttl", align: "end", headerClassName: "w-20",
      cell: (record) => <span className="tabular-nums">{record.ttl ?? "—"}</span> },
    { id: "values", header: copy.values,
      cell: (record) => <div className="min-w-0 space-y-1 whitespace-pre-wrap break-all font-mono text-xs">
        {record.values.map((value, index) => <div key={index}>{value}</div>)}
      </div> },
    { id: "actions", header: copy.actions, headerClassName: "w-40",
      cell: (record) => record.editable ? <div className="flex items-center justify-end gap-1">
        <Tooltip><Button aria-label={format(copy.editRecordAria, { name: record.name, type: record.type })} isIconOnly size="sm" variant="ghost" onPress={() => setEditor({ mode: "edit", record })}>
          <FontAwesomeIcon icon={faPen} />
        </Button><Tooltip.Content>{copy.editRecord}</Tooltip.Content></Tooltip>
        <Tooltip><Button aria-label={format(copy.deleteRecordAria, { name: record.name, type: record.type })} isIconOnly size="sm" variant="danger-soft" onPress={() => setDeleting(record)}>
          <FontAwesomeIcon icon={faTrash} />
        </Button><Tooltip.Content>{copy.deleteRecord}</Tooltip.Content></Tooltip>
      </div> : <div className="max-w-44 text-xs text-muted"><span className="font-medium">{copy.readOnly}</span><p>{record.readOnlyReason ?? copy.providerManaged}</p></div> },
  ];

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <div aria-label={copy.dnsViews} className="flex gap-1" role="group">
        <Button aria-pressed={view.kind === "zones"} variant={view.kind === "zones" ? "secondary" : "ghost"} onPress={() => { if (view.kind !== "zones") navigate({ kind: "zones" }); }}>{copy.zones}</Button>
        <Button aria-pressed={view.kind === "all"} variant={view.kind === "all" ? "secondary" : "ghost"} onPress={() => { if (view.kind !== "all") navigate({ kind: "all" }); }}>{copy.allRecords}</Button>
      </div>
      <div className="ml-auto flex gap-2">
        <Tooltip><Button aria-label={copy.refreshDns} isDisabled={loading} isIconOnly variant="outline" onPress={refresh}>
          <FontAwesomeIcon icon={faArrowsRotate} />
        </Button><Tooltip.Content>{copy.refreshDns}</Tooltip.Content></Tooltip>
        {showsRecords ? <Button isDisabled={zonesLoading || zones.length === 0 || loading || error !== null} onPress={() => setEditor({ mode: "create", zoneId: zoneId ?? zones[0]?.id ?? "" })}>{copy.addRecord}</Button> : null}
      </div>
    </div>
    {view.kind === "zone" ? <div className="flex items-center gap-3">
      <Tooltip><Button aria-label={copy.backToZones} isIconOnly variant="ghost" onPress={() => navigate({ kind: "zones" })}><FontAwesomeIcon icon={faArrowLeft} /></Button><Tooltip.Content>{copy.backToZones}</Tooltip.Content></Tooltip>
      <div className="min-w-0"><h3 className="break-all font-semibold">{view.zone.name}</h3><p className="break-all text-xs text-muted">{dnsZoneScope(view.zone, view.zone.id, copy)}</p></div>
    </div> : null}
    <TextField aria-label={showsRecords ? copy.searchRecords : copy.searchZones} className="max-w-md" value={search} onChange={setSearch}>
      <Input placeholder={showsRecords ? copy.searchRecordsHint : copy.searchZones} />
    </TextField>
    {notice ? <p className="text-sm text-success" role="status">{notice}</p> : null}
    {error ? <DnsError title={showsRecords ? copy.loadRecordsFailed : copy.loadZonesFailed} message={error} /> : null}
    {showsRecords && zonesError ? <DnsError title={copy.refreshZonesFailed} message={zonesError} /> : null}
    {loading ? <div className="flex items-center justify-center gap-3 py-16 text-sm text-muted" role="status"><Spinner size="sm" />{showsRecords ? copy.loadingRecords : copy.loadingZones}</div> : !error ? <>
      {showsRecords ? <DnsDataGrid key={`records:${needle}`} aria-label={copy.dnsRecords} columns={recordColumns} contentClassName={`w-full table-fixed ${view.kind === "all" ? "min-w-[940px]" : "min-w-[780px]"}`} data={[...visibleRecords]} getRowId={(record) => `${record.zoneId}:${record.id}`} renderEmptyState={() => <DnsEmpty title={needle ? copy.noMatchingRecords : copy.noDnsRecords} description={needle ? copy.differentSearch : copy.addOrChooseZone} />} />
        : <DnsDataGrid key={`zones:${needle}`} aria-label={copy.dnsZones} columns={zoneColumns} data={[...visibleZones]} getRowId={(zone) => zone.id} onRowAction={(id) => { const zone = zones.find((item) => item.id === id); if (zone) navigate({ kind: "zone", zone }); }} renderEmptyState={() => <DnsEmpty title={needle ? copy.noMatchingZones : copy.noDnsZones} description={needle ? copy.differentSearch : copy.noSupportedZones} />} />}
      <p className="text-xs text-muted tabular-nums">{showsRecords ? format(copy.recordCount, { visible: visibleRecords.length, total: records.length, scope: view.kind === "all" ? copy.acrossAllZones : "" }) : format(copy.zoneCount, { visible: visibleZones.length, total: zones.length })}</p>
    </> : null}
    {editor ? <DnsRecordEditor api={api} credentialId={credential.id} editor={editor} zones={zones} onCancel={() => setEditor(null)} onSaved={() => changed(editor.mode === "create" ? copy.recordAdded : copy.recordUpdated)} /> : null}
    {deleting ? <DeleteDnsRecordModal api={api} credentialId={credential.id} record={deleting} zone={zoneById.get(deleting.zoneId)} onCancel={() => setDeleting(null)} onDeleted={() => changed(copy.recordDeleted)} /> : null}
  </div>;
}

const DNS_PAGE_SIZE = 50;

function DnsDataGrid<T extends object>(props: DataGridProps<T>): React.JSX.Element {
  const copy = useLocalizedCopy(cloudDnsCopy);
  const [requestedPage, setPage] = useState(1);
  const [sort, setSort] = useState<DataGridSortDescriptor>({ column: "name", direction: "ascending" });
  const column = props.columns.find(({ id }) => id === sort.column);
  const sorted = [...props.data].sort((left, right) => {
    if (!column?.accessorKey) return 0;
    const compared = String(left[column.accessorKey] ?? "").localeCompare(String(right[column.accessorKey] ?? ""), undefined, { numeric: true });
    return sort.direction === "descending" ? -compared : compared;
  });
  const totalPages = Math.max(1, Math.ceil(sorted.length / DNS_PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  return <>
    <DataGrid {...props} data={sorted.slice((page - 1) * DNS_PAGE_SIZE, page * DNS_PAGE_SIZE)} sortDescriptor={sort} onSortChange={(descriptor) => { setSort(descriptor); setPage(1); }} />
    {totalPages > 1 ? <Pagination aria-label={format(copy.pages, { label: String(props["aria-label"] ?? "") })} size="sm">
      <Pagination.Summary><span className="tabular-nums">{format(copy.pageOf, { page, total: totalPages })}</span></Pagination.Summary>
      <Pagination.Content>
        <Pagination.Item><Pagination.Previous aria-label={copy.previousDnsPage} isDisabled={page === 1} onPress={() => setPage(page - 1)}><Pagination.PreviousIcon /><span>{copy.previous}</span></Pagination.Previous></Pagination.Item>
        <Pagination.Item><Pagination.Next aria-label={copy.nextDnsPage} isDisabled={page === totalPages} onPress={() => setPage(page + 1)}><span>{copy.next}</span><Pagination.NextIcon /></Pagination.Next></Pagination.Item>
      </Pagination.Content>
    </Pagination> : null}
  </>;
}

function DnsRecordEditor({ api, credentialId, editor, zones, onCancel, onSaved }: {
  readonly api: DnsAPI;
  readonly credentialId: string;
  readonly editor: RecordEditor;
  readonly zones: readonly CloudDnsZone[];
  readonly onCancel: () => void;
  readonly onSaved: () => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(cloudDnsCopy);
  const existing = editor.mode === "edit" ? editor.record : null;
  const [zoneId, setZoneId] = useState(existing?.zoneId ?? (editor.mode === "create" ? editor.zoneId : ""));
  const [name, setName] = useState(existing?.name ?? "");
  const [type, setType] = useState<CloudDnsRecordType>((existing?.type as CloudDnsRecordType | undefined) ?? "A");
  const [ttl, setTtl] = useState(String(existing?.ttl ?? 300));
  const [values, setValues] = useState(existing?.values.join("\n") ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const formId = `dns-record-${useId()}`;
  const zone = zones.find((item) => item.id === zoneId);
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (pending.current) return;
    setError(null);
    let record: CloudDnsRecordSpec;
    try {
      if (!zoneId) throw new Error(copy.chooseZone);
      if (!/^\d+$/u.test(ttl.trim())) throw new Error(copy.ttlWholeSeconds);
      record = parseCloudDnsRecordSpec({ name, type, ttl: Number(ttl), values: values.split("\n").map((value) => value.trim()).filter(Boolean) });
    } catch (caught) { setError(localizeDnsValidationError(errorMessage(caught, copy), copy)); return; }
    pending.current = true;
    setSaving(true);
    try {
      const result = existing
        ? await api.updateDnsRecord({ credentialId, zoneId, recordId: existing.id, expectedVersion: existing.version, record })
        : await api.createDnsRecord({ credentialId, zoneId, record });
      if (!result.ok) throw new Error(result.error);
      onSaved();
    } catch (caught) { setError(errorMessage(caught, copy)); }
    finally { pending.current = false; setSaving(false); }
  };
  return <Modal.Backdrop isDismissable={!saving} isKeyboardDismissDisabled={saving} isOpen variant="blur" onOpenChange={(open) => { if (!open && !pending.current) onCancel(); }}>
    <Modal.Container placement="center" size="lg"><Modal.Dialog className="sm:max-w-[600px]">
      <Modal.CloseTrigger isDisabled={saving} />
      <Modal.Header className="pr-10"><Modal.Heading>{existing ? copy.editDnsRecord : copy.addDnsRecord}</Modal.Heading></Modal.Header>
      <Modal.Body><form className="space-y-4" id={formId} onSubmit={(event) => void submit(event)}>
        {error ? <DnsError title={copy.saveRecordFailed} message={error} /> : null}
        {existing ? <p className="break-all text-sm text-muted">{format(copy.zonePrefix, { name: existing.zoneName })}<span className="mt-1 block text-xs">{dnsZoneScope(zone, existing.zoneId, copy)}</span></p> : <NativeSelect fullWidth>
          <Label>{copy.zone}</Label><NativeSelect.Trigger aria-label={copy.zone} disabled={saving} value={zoneId} onChange={(event) => setZoneId(event.target.value)}>
            {zones.map((item) => <NativeSelect.Option key={item.id} value={item.id}>{item.name} · {dnsZoneScope(item, item.id, copy)}</NativeSelect.Option>)}<NativeSelect.Indicator />
          </NativeSelect.Trigger>
        </NativeSelect>}
        <TextField fullWidth isDisabled={saving} isReadOnly={existing !== null} isRequired value={name} variant="secondary" onChange={setName}>
          <Label>{copy.recordName}</Label><Input autoComplete="off" autoFocus={!existing} placeholder="www" />
          <Description>{existing ? copy.immutableNameType : format(copy.recordNameHint, { name: zone?.name ?? copy.zoneApex })}</Description>
        </TextField>
        <div className="grid grid-cols-2 items-start gap-4">
          <NativeSelect fullWidth><Label>{copy.recordType}</Label><NativeSelect.Trigger aria-label={copy.recordType} disabled={saving || existing !== null} value={type} onChange={(event) => setType(event.target.value as CloudDnsRecordType)}>
            {CLOUD_DNS_RECORD_TYPES.map((item) => <NativeSelect.Option key={item} value={item}>{item}</NativeSelect.Option>)}<NativeSelect.Indicator />
          </NativeSelect.Trigger></NativeSelect>
          <TextField isDisabled={saving} isRequired value={ttl} variant="secondary" onChange={setTtl}>
            <Label>{copy.ttlSeconds}</Label><Input inputMode="numeric" /><Description>{copy.cacheDuration}</Description>
          </TextField>
        </div>
        <TextField fullWidth isDisabled={saving} isRequired value={values} variant="secondary" onChange={setValues}>
          <Label>{copy.values}</Label><TextArea className="min-h-32 font-mono text-sm" autoComplete="off" placeholder={VALUE_HINTS[type]} />
          <Description>{copy.oneValuePerLine} {valueDescription(type, copy)}</Description>
        </TextField>
      </form></Modal.Body>
      <Modal.Footer><Button isDisabled={saving} variant="tertiary" onPress={onCancel}>{copy.cancel}</Button><Button form={formId} isDisabled={saving} isPending={saving} type="submit">{existing ? copy.saveChanges : copy.addRecord}</Button></Modal.Footer>
    </Modal.Dialog></Modal.Container>
  </Modal.Backdrop>;
}

function DeleteDnsRecordModal({ api, credentialId, record, zone, onCancel, onDeleted }: {
  readonly api: DnsAPI;
  readonly credentialId: string;
  readonly record: CloudDnsRecord;
  readonly zone: CloudDnsZone | undefined;
  readonly onCancel: () => void;
  readonly onDeleted: () => void;
}): React.JSX.Element {
  const copy = useLocalizedCopy(cloudDnsCopy);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const remove = async (): Promise<void> => {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await api.deleteDnsRecord({ credentialId, zoneId: record.zoneId, recordId: record.id, expectedVersion: record.version });
      if (!result.ok) throw new Error(result.error);
      onDeleted();
    } catch (caught) { setError(errorMessage(caught, copy)); }
    finally { pending.current = false; setSaving(false); }
  };
  return <Modal.Backdrop isDismissable={!saving} isKeyboardDismissDisabled={saving} isOpen variant="blur" onOpenChange={(open) => { if (!open && !pending.current) onCancel(); }}>
    <Modal.Container placement="center" size="sm"><Modal.Dialog>
      <Modal.CloseTrigger isDisabled={saving} />
      <Modal.Header className="pr-10"><Modal.Heading>{copy.deleteDnsRecord}</Modal.Heading></Modal.Header>
      <Modal.Body className="space-y-4">
        {error ? <DnsError title={copy.deleteRecordFailed} message={error} /> : null}
        <p className="break-all text-sm">{format(copy.deleteRecordQuestion, { type: record.type, name: record.name, zone: record.zoneName })}</p>
        <p className="break-all text-xs text-muted">{dnsZoneScope(zone, record.zoneId, copy)}</p>
        <p className="text-sm text-muted">{copy.deleteImpact}</p>
      </Modal.Body>
      <Modal.Footer><Button isDisabled={saving} variant="tertiary" onPress={onCancel}>{copy.cancel}</Button><Button isDisabled={saving} isPending={saving} variant="danger-soft" onPress={() => void remove()}>{copy.deleteRecord}</Button></Modal.Footer>
    </Modal.Dialog></Modal.Container>
  </Modal.Backdrop>;
}

function DnsEmpty({ title, description }: { readonly title: string; readonly description: string }): React.JSX.Element {
  return <EmptyState className="py-10"><EmptyState.Title>{title}</EmptyState.Title><EmptyState.Description>{description}</EmptyState.Description></EmptyState>;
}

function DnsError({ title, message }: { readonly title: string; readonly message: string }): React.JSX.Element {
  return <Alert role="alert" status="danger"><Alert.Indicator /><Alert.Content><Alert.Title>{title}</Alert.Title><Alert.Description>{message}</Alert.Description></Alert.Content></Alert>;
}

function errorMessage(error: unknown, copy: CloudDnsCopy): string { return error instanceof Error ? error.message : copy.dnsOperationFailed; }

function dnsZoneScope(zone: CloudDnsZone | undefined, zoneId: string, copy: CloudDnsCopy): string {
  return zone ? `${zone.private ? copy.private : copy.public} · ${zone.resourceGroupName ?? zone.id}` : zoneId;
}

const VALUE_HINTS: Record<CloudDnsRecordType, string> = {
  A: "192.0.2.10", AAAA: "2001:db8::10", CNAME: "www.example.com.", MX: "10 mail.example.com.",
  TXT: '"example text"', NS: "ns1.example.com.", PTR: "host.example.com.", SRV: "10 5 443 service.example.com.", CAA: '0 issue "ca.example"',
};
function valueDescription(type: CloudDnsRecordType, copy: CloudDnsCopy): string {
  return ({ A: copy.aValue, AAAA: copy.aaaaValue, CNAME: copy.cnameValue, MX: copy.mxValue,
    TXT: copy.txtValue, NS: copy.nsValue, PTR: copy.ptrValue, SRV: copy.srvValue, CAA: copy.caaValue })[type];
}

function localizeDnsValidationError(message: string, copy: CloudDnsCopy): string {
  const messages: Record<string, string> = {
    "Enter a valid DNS record name, a relative name, or @ for the zone apex.": copy.validRecordName,
    "Unsupported DNS record type.": copy.unsupportedRecordType,
    "DNS TTL must be a whole number from 0 to 2147483647.": copy.validTtl,
    "Provide between 1 and 100 DNS record values.": copy.valueCountRequired,
    "DNS values must be nonempty single lines of at most 4096 characters.": copy.validValueLines,
    "DNS record values must be unique.": copy.uniqueValues,
    "A CNAME record must have exactly one target.": copy.cnameSingleTarget,
    "DNS record name must belong to the selected zone and fit within DNS name limits.": copy.nameWithinZone,
    'TXT values must contain quoted strings, for example "hello".': copy.txtQuoted,
    "TXT escapes must be an escaped quote or backslash.": copy.txtEscape,
    "Each TXT quoted string must be closed and at most 255 bytes.": copy.txtChunkLimit,
    "Separate TXT quoted strings with spaces.": copy.txtSeparateWithSpaces,
    "Provide at least one quoted TXT string.": copy.txtOneQuotedRequired,
  };
  const valueMatch = /^Enter a valid (A|AAAA|CNAME|MX|TXT|NS|PTR|SRV|CAA) record value\.$/u.exec(message);
  return messages[message] ?? (valueMatch ? format(copy.validRecordValue, { type: valueMatch[1]! }) : message);
}
