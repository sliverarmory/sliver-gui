import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { deferred } from "../../../tests/renderer-test-helpers";

import { disconnectedSnapshot } from "../../../shared/contracts";
import type { OperationResult, SliverDesktopAPI } from "../../../shared/contracts";
import type { CredentialCatalogPage } from "../../../shared/operator-data-contracts";
import { ApplicationLocaleProvider } from "../i18n/ApplicationLocaleProvider";
import { CredentialsPage } from "./CredentialsPage";

const CREDENTIAL_ID = "8f45c4cd-8309-46de-88b8-1f08b92e9541";

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [] });
});

afterAll(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "getAnimations");
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "sliver");
});

describe("CredentialsPage", () => {
  it.each([
    { language: "de" as const, title: "Anmeldedaten", add: "Anmeldedaten hinzufügen", view: "Anmeldedaten anzeigen" },
    { language: "pt-BR" as const, title: "Credenciais", add: "Adicionar credencial", view: "Exibir credencial" },
  ])("localizes inventory and detail controls in $language", async ({ language, title, add, view }) => {
    const user = userEvent.setup();
    installAPI({ listCredentials: vi.fn().mockResolvedValue({ ok: true, value: credentialPage() }) });
    render(<ApplicationLocaleProvider language={language}><CredentialsPage snapshot={connectedSnapshot()} /></ApplicationLocaleProvider>);

    expect(screen.getByRole("heading", { name: title, level: 1 })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: view })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: view }));
    expect(await screen.findByRole("dialog", { name: "alice" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reveal" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: language === "de" ? "Fertig" : "Concluído" }));
    await user.click(screen.getByRole("button", { name: add }));
    expect(await screen.findByRole("dialog", { name: add })).toBeInTheDocument();
  });

  it("loads only metadata and wipes a deliberately revealed field on blur", async () => {
    const user = userEvent.setup();
    const revealedBytes = new TextEncoder().encode("operator-secret");
    const listCredentials = vi.fn().mockResolvedValue({ ok: true, value: credentialPage() });
    const revealCredentialSecret = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        item: credentialPage().items[0],
        field: "plaintext",
        value: revealedBytes,
      },
    });
    installAPI({ listCredentials, revealCredentialSecret });

    render(<CredentialsPage snapshot={connectedSnapshot()} />);

    expect(await screen.findByText("alice")).toBeInTheDocument();
    expect(listCredentials).toHaveBeenCalledWith({ query: "", kind: "all", limit: 100 });
    expect(revealCredentialSecret).not.toHaveBeenCalled();
    expect(screen.queryByText("operator-secret")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "View credential" }));
    const dialog = await screen.findByRole("dialog", { name: "alice" });
    expect(within(dialog).getAllByText("Redacted")).toHaveLength(2);

    await user.click(within(dialog).getAllByRole("button", { name: "Reveal" })[0]!);
    expect(await within(dialog).findByText("operator-secret")).toBeInTheDocument();
    expect(revealCredentialSecret).toHaveBeenCalledWith({ id: CREDENTIAL_ID, field: "plaintext" });

    fireEvent.blur(window);
    await waitFor(() => expect(screen.queryByText("operator-secret")).not.toBeInTheDocument());
    expect([...revealedBytes]).toEqual(new Array(revealedBytes.byteLength).fill(0));
  });

  it("copies by credential identity without revealing a secret to the renderer", async () => {
    const user = userEvent.setup();
    const copyCredentialSecret = vi.fn().mockResolvedValue({
      ok: true,
      value: { expiresAt: new Date(Date.now() + 30_000).toISOString() },
    });
    const clearCredentialClipboard = vi.fn().mockResolvedValue({ ok: true });
    installAPI({
      listCredentials: vi.fn().mockResolvedValue({ ok: true, value: credentialPage() }),
      copyCredentialSecret,
      clearCredentialClipboard,
    });

    render(<CredentialsPage snapshot={connectedSnapshot()} />);
    expect(await screen.findByText("alice")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View credential" }));
    const dialog = await screen.findByRole("dialog", { name: "alice" });

    await user.click(within(dialog).getAllByRole("button", { name: "Copy" })[0]!);
    expect(copyCredentialSecret).toHaveBeenCalledWith({ id: CREDENTIAL_ID, field: "plaintext" });
    expect(within(dialog).getByRole("button", { name: "Clear clipboard" })).toBeInTheDocument();
    expect(screen.queryByText("operator-secret")).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Clear clipboard" }));
    expect(clearCredentialClipboard).toHaveBeenCalledOnce();
  });

  it("clears uncontrolled secret inputs before IPC settles and zeroes the sent arrays", async () => {
    const user = userEvent.setup();
    const addition = deferred<OperationResult>();
    const addCredential = vi.fn().mockReturnValue(addition.promise);
    const onInventoryChanged = vi.fn();
    const onInventoryTotal = vi.fn();
    installAPI({
      listCredentials: vi.fn().mockResolvedValue({ ok: true, value: credentialPage() }),
      addCredential,
    });

    render(<CredentialsPage snapshot={connectedSnapshot()} onInventoryChanged={onInventoryChanged} onInventoryTotal={onInventoryTotal} />);
    expect(await screen.findByText("alice")).toBeInTheDocument();
    expect(onInventoryTotal).toHaveBeenCalledExactlyOnceWith(1);
    await user.click(screen.getByRole("button", { name: "Add credential" }));
    const dialog = await screen.findByRole("dialog", { name: "Add credential" });
    const username = within(dialog).getByRole("textbox", { name: "Username" });
    const plaintext = within(dialog).getByLabelText("Plaintext value");
    await user.type(username, "bob");
    await user.type(plaintext, "temporary-secret");

    await user.click(within(dialog).getByRole("button", { name: "Add credential" }));
    expect(plaintext).toHaveValue("");
    expect(addCredential).toHaveBeenCalledOnce();
    const input = addCredential.mock.calls[0]![0];
    expect(new TextDecoder().decode(input.plaintext)).toBe("temporary-secret");

    addition.resolve({ ok: true });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add credential" })).not.toBeInTheDocument());
    expect(onInventoryChanged).toHaveBeenCalledOnce();
    expect([...input.plaintext]).toEqual(new Array(input.plaintext.byteLength).fill(0));
    expect([...input.hash]).toEqual([]);
  });

  it("keeps the unfiltered sidebar total when viewing filtered credentials and invalidates on refresh", async () => {
    const user = userEvent.setup();
    const onInventoryTotal = vi.fn();
    const onInventoryChanged = vi.fn();
    const listCredentials = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: { ...credentialPage(), page: { limit: 100, total: 12, truncated: true } } })
      .mockResolvedValue({ ok: true, value: { ...credentialPage(), page: { limit: 100, total: 1, truncated: false } } });
    installAPI({ listCredentials });

    render(<CredentialsPage snapshot={connectedSnapshot()} onInventoryTotal={onInventoryTotal} onInventoryChanged={onInventoryChanged} />);
    expect(await screen.findByText("alice")).toBeInTheDocument();
    expect(onInventoryTotal).toHaveBeenCalledExactlyOnceWith(12);

    await user.type(screen.getByPlaceholderText("Search username, collection, host, type, or ID"), "alice");
    await waitFor(() => expect(listCredentials).toHaveBeenCalledWith({ query: "alice", kind: "all", limit: 100 }));
    expect(onInventoryTotal).toHaveBeenCalledExactlyOnceWith(12);

    await user.click(screen.getByRole("button", { name: "Refresh credentials" }));
    expect(onInventoryChanged).toHaveBeenCalledOnce();
  });

  it("invalidates the sidebar total after deleting a credential from filtered results", async () => {
    const user = userEvent.setup();
    const onInventoryChanged = vi.fn();
    const deleteCredential = vi.fn().mockResolvedValue({ ok: true });
    const listCredentials = vi.fn().mockResolvedValue({ ok: true, value: credentialPage() });
    installAPI({
      listCredentials,
      deleteCredential,
    });

    render(<CredentialsPage snapshot={connectedSnapshot()} onInventoryChanged={onInventoryChanged} />);
    expect(await screen.findByText("alice")).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText("Search username, collection, host, type, or ID"), "alice");
    await waitFor(() => expect(listCredentials).toHaveBeenCalledWith({ query: "alice", kind: "all", limit: 100 }));
    await user.click(await screen.findByRole("button", { name: "Delete credential" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete alice?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete credential" }));
    await waitFor(() => expect(deleteCredential).toHaveBeenCalledExactlyOnceWith(CREDENTIAL_ID));
    expect(onInventoryChanged).toHaveBeenCalledOnce();
  });

  it("keeps selected hashes across Crack picker searches and clears them after a backend change", async () => {
    const user = userEvent.setup();
    const secondId = "71b9a0d8-d280-46ba-aacf-189008e66ab0";
    const alice = { ...credentialPage().items[0]!, hashType: 0, hashTypeName: "MD5", isCracked: false, hasPlaintext: false };
    const bob = { ...alice, id: secondId, username: "bob" };
    const listCredentials = vi.fn().mockImplementation(async (input: { query: string }) => ({
      ok: true as const,
      value: { ...credentialPage(), items: input.query === "bob" ? [bob] : [alice], page: { limit: 100, total: 1, truncated: false } },
    }));
    installAPI({
      listCredentials,
      listCrackStations: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listCrackFiles: vi.fn().mockResolvedValue({ ok: true, value: { items: [], currentDiskUsage: "0", maxDiskUsage: "1024" } }),
    });
    const snapshot = connectedSnapshot();
    const view = render(<CredentialsPage snapshot={snapshot} />);
    await user.click(screen.getByRole("tab", { name: "Crack" }));
    expect(screen.getByRole("tab", { name: "Crack" })).toHaveAttribute("aria-selected", "true");
    const picker = screen.getByRole("grid", { name: "Crack credential picker" });
    await waitFor(() => expect(within(picker).getAllByRole("checkbox")).toHaveLength(2));
    await user.click(within(picker).getAllByRole("checkbox")[1]!);
    expect(screen.getByRole("button", { name: "Remove from run: alice" })).toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "Search credentials" }), "bob");
    await waitFor(() => expect(within(picker).getByText("bob")).toBeInTheDocument());
    await user.click(within(picker).getAllByRole("checkbox")[1]!);
    expect(screen.getByRole("button", { name: "Remove from run: alice" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove from run: bob" })).toBeInTheDocument();
    expect(listCredentials).toHaveBeenCalledWith({ query: "bob", kind: "hash", limit: 100 });

    const nextSnapshot = connectedSnapshot();
    nextSnapshot.connection.epoch = 8;
    view.rerender(<CredentialsPage snapshot={nextSnapshot} />);
    await waitFor(() => expect(screen.getByRole("tab", { name: "Inventory" })).toHaveAttribute("aria-selected", "true"));
    await user.click(screen.getByRole("tab", { name: "Crack" }));
    expect(screen.queryByRole("button", { name: "Remove from run: alice" })).not.toBeInTheDocument();
  });

  it("selects only compatible hashes with the Crack picker select-all checkbox", async () => {
    const user = userEvent.setup();
    const alice = { ...credentialPage().items[0]!, hashType: 0, hashTypeName: "MD5", isCracked: false, hasPlaintext: false };
    const bob = { ...alice, id: "71b9a0d8-d280-46ba-aacf-189008e66ab0", username: "bob", hashType: 1000, hashTypeName: "NTLM" };
    installAPI({
      listCredentials: vi.fn().mockResolvedValue({ ok: true, value: { ...credentialPage(), items: [alice, bob], page: { limit: 100, total: 2, truncated: false } } }),
      listCrackStations: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listCrackFiles: vi.fn().mockResolvedValue({ ok: true, value: { items: [], currentDiskUsage: "0", maxDiskUsage: "1024" } }),
    });
    render(<CredentialsPage snapshot={connectedSnapshot()} />);
    await user.click(screen.getByRole("tab", { name: "Crack" }));
    const picker = screen.getByRole("grid", { name: "Crack credential picker" });
    await waitFor(() => expect(within(picker).getAllByRole("checkbox")).toHaveLength(3));
<<<<<<< HEAD
    await user.click(within(picker).getByRole("checkbox", { name: /^select all$/i }));
=======
    await user.click(within(picker).getByRole("checkbox", { name: "Select All" }));
>>>>>>> feat/eva-ui
    expect(screen.getByRole("button", { name: "Remove from run: alice" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove from run: bob" })).not.toBeInTheDocument();
  });

  it("retains selected credential IDs while loading another Crack picker page", async () => {
    const user = userEvent.setup();
    const alice = { ...credentialPage().items[0]!, hashType: 0, hashTypeName: "MD5", isCracked: false, hasPlaintext: false };
    const bob = { ...alice, id: "71b9a0d8-d280-46ba-aacf-189008e66ab0", username: "bob" };
    const listCredentials = vi.fn().mockImplementation(async (input: { kind?: string; cursor?: string }) => ({
      ok: true as const,
      value: {
        ...credentialPage(),
        items: input.cursor ? [bob] : [alice],
        page: { limit: 100, total: 2, truncated: !input.cursor, ...(input.cursor ? {} : { nextCursor: "page-two" }) },
      },
    }));
    installAPI({
      listCredentials,
      listCrackStations: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listCrackFiles: vi.fn().mockResolvedValue({ ok: true, value: { items: [], currentDiskUsage: "0", maxDiskUsage: "1024" } }),
    });
    render(<CredentialsPage snapshot={connectedSnapshot()} />);
    await user.click(screen.getByRole("tab", { name: "Crack" }));
    const picker = screen.getByRole("grid", { name: "Crack credential picker" });
    await waitFor(() => expect(within(picker).getAllByRole("checkbox")).toHaveLength(2));
    await user.click(within(picker).getAllByRole("checkbox")[1]!);
    await user.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(within(picker).getByText("bob")).toBeInTheDocument());
    await user.click(within(picker).getAllByRole("checkbox")[2]!);
    expect(screen.getByRole("button", { name: "Remove from run: alice" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove from run: bob" })).toBeInTheDocument();
    expect(listCredentials).toHaveBeenCalledWith({ query: "", kind: "hash", cursor: "page-two", limit: 100 });
  });

  it("keeps Crack entry controls out of Inventory and credential details", async () => {
    const user = userEvent.setup();
    installAPI({ listCredentials: vi.fn().mockResolvedValue({ ok: true, value: credentialPage() }) });
    render(<CredentialsPage snapshot={connectedSnapshot()} />);
    const inventory = await screen.findByRole("grid", { name: "Sliver credentials" });
    await waitFor(() => expect(within(inventory).getByText("alice")).toBeInTheDocument());
    expect(within(inventory).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to run" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View credential" }));
    const dialog = await screen.findByRole("dialog", { name: /alice/ });
    expect(within(dialog).queryByRole("button", { name: "Add to run" })).not.toBeInTheDocument();
  });

  it("accepts explicit MD5 hash type zero and reviews selected IDs before a crack run", async () => {
    const user = userEvent.setup();
    const credential = { ...credentialPage().items[0]!, hashType: 0, hashTypeName: "MD5", isCracked: false, hasPlaintext: false };
    const previewCrackCredentials = vi.fn().mockResolvedValue({ ok: true, value: {
      requestedIds: 1, matchedCredentials: 1, eligibleCredentials: 1, excludedNoHash: 0,
      excludedAlreadyCracked: 0, mismatchedHashType: 0, missingIds: [],
    } });
    const executeCrack = vi.fn().mockResolvedValue({ ok: true, value: { keyspace: "", job: {
      id: "beb9e40b-dddc-489a-9c53-88db7325ca59", status: "in-progress", createdAt: "", updatedAt: "", completedAt: "", resultCount: "0", keyspace: "", error: "",
    } } });
    installAPI({
      listCredentials: vi.fn().mockResolvedValue({ ok: true, value: { ...credentialPage(), items: [credential], hashTypes: [{ value: 0, name: "MD5", label: "MD5" }] } }),
      listCrackStations: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listCrackFiles: vi.fn().mockResolvedValue({ ok: true, value: { items: [], currentDiskUsage: "0", maxDiskUsage: "1024" } }),
      previewCrackCredentials,
      executeCrack,
      listCrackJobs: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      getCrackTop: vi.fn().mockResolvedValue({ ok: true, value: { observedAt: "", jobs: [], stations: [] } }),
    });
    render(<CredentialsPage snapshot={connectedSnapshot()} />);
    await user.click(screen.getByRole("tab", { name: "Crack" }));
    const picker = screen.getByRole("grid", { name: "Crack credential picker" });
    await waitFor(() => expect(within(picker).getAllByRole("checkbox")).toHaveLength(2));
    await user.click(within(picker).getAllByRole("checkbox")[1]!);
    await user.type(screen.getByRole("textbox", { name: "Mask" }), "?d?d?d");
    await user.click(screen.getByRole("button", { name: "Review run" }));
    expect(previewCrackCredentials).toHaveBeenCalledWith({ credentialIds: [CREDENTIAL_ID], hashType: 0, includeCracked: false });
    await user.click(within(await screen.findByRole("dialog", { name: "Review crack run" })).getByRole("button", { name: "Start crack run" }));
    await waitFor(() => expect(executeCrack).toHaveBeenCalledWith(expect.objectContaining({
      credentialIds: [CREDENTIAL_ID], hashType: 0, options: expect.objectContaining({ input: ["?d?d?d"] }),
    })));
  });
});

function connectedSnapshot() {
  const snapshot = disconnectedSnapshot();
  snapshot.connection = {
    managedServer: null,
    status: "connected",
    epoch: 7,
    incarnation: 2,
    server: "server.test",
    configName: "operator",
  };
  return snapshot;
}

function credentialPage(): CredentialCatalogPage {
  return {
    items: [{
      id: CREDENTIAL_ID,
      username: "alice",
      collection: "assessment",
      originHostId: "65c591f4-3a87-419f-bc26-c8598650742c",
      hashType: 1000,
      hashTypeName: "NTLM",
      isCracked: true,
      hasPlaintext: true,
      hasHash: true,
    }],
    page: { limit: 100, total: 1, truncated: false },
    collections: ["assessment"],
    hashTypes: [{ value: 1000, name: "NTLM", label: "NTLM" }],
  };
}

function installAPI(methods: Partial<SliverDesktopAPI>): void {
  Object.defineProperty(window, "sliver", {
    configurable: true,
    value: { onCrackDataChanged: vi.fn(() => vi.fn()), ...methods } as SliverDesktopAPI,
  });
}
