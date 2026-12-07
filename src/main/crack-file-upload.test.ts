import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clientpb } from "sliver-script";
import { uploadCrackFileFromPath } from "./crack-file-upload.js";
import type { SliverClientAdapter } from "./sliver-client-adapter.js";

const FILE_ID = "5a7d9e11-5249-4db2-a7df-43c83acfa622";
let directory: string;

beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "sliver-crack-upload-")); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

function client(overrides: Partial<SliverClientAdapter> = {}): SliverClientAdapter {
  return {
    crackFileCreate: vi.fn(async () => clientpb.CrackFile.create({ ID: FILE_ID, ChunkSize: String(64 * 1024 * 1024) })),
    crackFileChunkUpload: vi.fn(async () => undefined),
    crackFileComplete: vi.fn(async () => undefined),
    crackFileDelete: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as SliverClientAdapter;
}

describe("streamed crack file upload", () => {
  it("sends control-safe chunks and completes with the original file digest", async () => {
    const path = join(directory, "wordlist.txt");
    const bytes = Buffer.alloc(5 * 1024 * 1024 + 7, 0x61);
    await writeFile(path, bytes);
    const rpc = client();
    const progress = vi.fn();
    const result = await uploadCrackFileFromPath(rpc, path, "wordlist", undefined, () => undefined, () => false, progress);
    expect(result.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(rpc.crackFileChunkUpload).toHaveBeenCalledTimes(2);
    const chunks = vi.mocked(rpc.crackFileChunkUpload! ).mock.calls.map(([chunk]) => chunk);
    expect(chunks.map((chunk) => chunk.N)).toEqual([0, 1]);
    expect(chunks.map((chunk) => chunk.Data.length)).toEqual([4 * 1024 * 1024, 1024 * 1024 + 7]);
    expect(rpc.crackFileComplete).toHaveBeenCalledWith(expect.objectContaining({ ID: FILE_ID, Sha2256: result.sha256 }));
    expect(rpc.crackFileDelete).not.toHaveBeenCalled();
    expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({ state: "complete", sentBytes: bytes.length }));
  });

  it("deletes an incomplete reservation after an upload failure or cancellation", async () => {
    const path = join(directory, "rules.txt");
    await writeFile(path, Buffer.alloc(100, 0x62));
    const failed = client({ crackFileChunkUpload: vi.fn(async () => { throw new Error("transport closed"); }) });
    await expect(uploadCrackFileFromPath(failed, path, "rules", undefined, () => undefined, () => false, () => undefined))
      .rejects.toThrow("transport closed");
    expect(failed.crackFileDelete).toHaveBeenCalledWith(expect.objectContaining({ ID: FILE_ID }));
    const cancelled = client();
    let isCancelled = false;
    await expect(uploadCrackFileFromPath(cancelled, path, "rules", undefined, () => undefined, () => isCancelled,
      (event) => { if (event.state === "uploading") isCancelled = true; }))
      .rejects.toThrow("cancelled");
    expect(cancelled.crackFileDelete).toHaveBeenCalledWith(expect.objectContaining({ ID: FILE_ID }));
  });

  it("keeps a reservation for reconciliation when completion response is lost", async () => {
    const path = join(directory, "markov.hcstat2");
    await writeFile(path, Buffer.from("fixture"));
    const rpc = client({ crackFileComplete: vi.fn(async () => { throw new Error("transport closed"); }) });
    await expect(uploadCrackFileFromPath(rpc, path, "hcstat2", undefined, () => undefined, () => false, () => undefined))
      .rejects.toThrow("outcome is unknown");
    expect(rpc.crackFileDelete).not.toHaveBeenCalled();
  });
});
