import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { basename } from "node:path";
import { clientpb } from "sliver-script";
import type { CrackFileKind, CrackFileSummary, CrackFileUploadProgress } from "../shared/crack-contracts.js";
import { fileType } from "./crack-service.js";
import { crackMutationError } from "./crack-errors.js";
import type { SliverClientAdapter } from "./sliver-client-adapter.js";

const MAX_CONTROL_CHUNK_BYTES = 4 * 1024 * 1024;

export async function uploadCrackFileFromPath(
  client: SliverClientAdapter,
  path: string,
  kind: CrackFileKind,
  requestedName: string | undefined,
  assertCurrent: () => void,
  isCancelled: () => boolean,
  progress: (event: CrackFileUploadProgress) => void,
): Promise<CrackFileSummary> {
  const create = requireMethod(client.crackFileCreate, "CrackFileCreate");
  const upload = requireMethod(client.crackFileChunkUpload, "CrackFileChunkUpload");
  const complete = requireMethod(client.crackFileComplete, "CrackFileComplete");
  const remove = requireMethod(client.crackFileDelete, "CrackFileDelete");
  const name = requestedName?.trim() || basename(path);
  if (!name || name.length > 64 || /[\/\\\u0000-\u001f\u007f]/u.test(name)) throw new Error("Crack file name must be 1–64 safe characters");
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  let reservation: clientpb.CrackFile | undefined;
  let completed = false;
  let completionAttempted = false;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size < 1) throw new Error("Select a nonempty regular crack file");
    assertCurrent();
    if (isCancelled()) throw new Error("Crack file upload cancelled");
    try {
      reservation = await create(clientpb.CrackFile.create({
        Name: name, Type: fileType(kind), UncompressedSize: String(stat.size), IsCompressed: false,
      }));
    } catch (error) {
      throw crackMutationError("Crack file reservation", error, "refresh files");
    }
    if (!reservation.ID) throw new Error("Server did not return a crack file reservation ID");
    const serverChunkBytes = Number(reservation.ChunkSize);
    if (!Number.isSafeInteger(serverChunkBytes) || serverChunkBytes < 1) throw new Error("Server returned an invalid crack upload chunk size");
    const chunkBytes = Math.min(MAX_CONTROL_CHUNK_BYTES, serverChunkBytes);
    const digest = createHash("sha256");
    let sentBytes = 0;
    let chunkIndex = 0;
    progress({ kind, fileName: name, sentBytes, totalBytes: stat.size, state: "uploading" });
    while (sentBytes < stat.size) {
      assertCurrent();
      if (isCancelled()) throw new Error("Crack file upload cancelled");
      const buffer = Buffer.allocUnsafe(Math.min(chunkBytes, stat.size - sentBytes));
      try {
        let filled = 0;
        while (filled < buffer.length) {
          const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, sentBytes + filled);
          if (bytesRead === 0) throw new Error("Crack file changed or ended during upload");
          filled += bytesRead;
        }
        const chunk = buffer.subarray(0, filled);
        digest.update(chunk);
        await upload(clientpb.CrackFileChunk.create({ CrackFileID: reservation.ID, N: chunkIndex, Data: chunk }));
      } finally { buffer.fill(0); }
      sentBytes += buffer.length;
      chunkIndex++;
      progress({ kind, fileName: name, sentBytes, totalBytes: stat.size, state: "uploading" });
    }
    assertCurrent();
    if (isCancelled()) throw new Error("Crack file upload cancelled");
    const finalStat = await handle.stat();
    if (finalStat.size !== stat.size || finalStat.dev !== stat.dev || finalStat.ino !== stat.ino || finalStat.mtimeMs !== stat.mtimeMs) {
      throw new Error("Crack file changed during upload");
    }
    const sha256 = digest.digest("hex");
    completionAttempted = true;
    try { await complete(clientpb.CrackFile.create({ ID: reservation.ID, Sha2256: sha256 })); }
    catch (error) { throw crackMutationError("Crack file completion", error, "refresh files"); }
    completed = true;
    progress({ kind, fileName: name, sentBytes: stat.size, totalBytes: stat.size, state: "complete" });
    const now = new Date().toISOString();
    return { id: reservation.ID, kind, name, sizeBytes: String(stat.size), sha256, createdAt: now, lastModified: now };
  } catch (error) {
    if (reservation?.ID && !completed && !completionAttempted) {
      try { await remove(clientpb.CrackFile.create({ ID: reservation.ID })); }
      catch { throw new Error("Crack upload failed and its server reservation could not be removed; refresh files before retrying", { cause: error }); }
    }
    throw error;
  } finally {
    await handle.close();
  }
}

function requireMethod<T extends (...args: never[]) => Promise<unknown>>(method: T | undefined, name: string): T {
  if (!method) throw new Error(`The connected Sliver client does not support ${name}`);
  return method;
}
