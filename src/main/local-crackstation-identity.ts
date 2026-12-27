import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";

import { parseConfig } from "sliver-script";

import { readBoundedRegularFile, writePrivateFileAtomic } from "./secure-file.js";

const IDENTITY_LIMIT = 8 * 1024 * 1024;
const UUID = /^(?!00000000-0000-0000-0000-000000000000$)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const OPERATOR = /^[A-Za-z0-9_.-]{1,100}$/u;

export interface LocalCrackstationIdentity {
  readonly operatorName: string;
  readonly profile: Buffer | null;
}

/** Server identity deliberately excludes endpoint and operator login credentials. */
export function crackstationServerIdentity(ca: string): string {
  if (!ca.trim()) throw new Error("Missing crackstation server CA");
  return createHash("sha256").update(ca.trim().replaceAll("\r\n", "\n")).digest("hex");
}

/** Credentials outlive deployment binaries and records, including failed installs. */
export class LocalCrackstationIdentityStore {
  readonly #directory: string;
  readonly #hostUUID: string;
  readonly #serverIdentity: string;
  readonly #key: string;

  constructor(root: string, ca: string, hostUUID: string) {
    this.#hostUUID = hostUUID.toLowerCase();
    if (!UUID.test(this.#hostUUID)) throw new Error("Invalid local crackstation host UUID");
    this.#serverIdentity = crackstationServerIdentity(ca);
    this.#key = createHash("sha256").update(`${this.#serverIdentity}:${this.#hostUUID}`).digest("hex");
    this.#directory = join(root, "crackstation-identities");
  }

  defaultOperatorName(): string {
    return `sliverguicrackstation${this.#key.slice(0, 40)}`;
  }

  async read(): Promise<LocalCrackstationIdentity | null> {
    let data: Buffer | undefined;
    try {
      await this.#verifyDirectory();
      data = (await readBoundedRegularFile(join(this.#directory, `${this.#key}.json`), {
        label: "Retained crackstation identity", maxBytes: IDENTITY_LIMIT, requirePrivateMode: true,
      })).data;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    try {
      const value = JSON.parse(data.toString("utf8")) as Record<string, unknown>;
      if (value["v"] !== 1 || value["hostUUID"] !== this.#hostUUID ||
        value["serverIdentity"] !== this.#serverIdentity || typeof value["operatorName"] !== "string" ||
        !OPERATOR.test(value["operatorName"]) ||
        (value["profile"] !== null && typeof value["profile"] !== "string")) {
        throw new Error("Invalid retained crackstation identity");
      }
      const profile = typeof value["profile"] === "string" ? Buffer.from(value["profile"], "utf8") : null;
      try {
        if (profile) this.#verifyProfile(value["operatorName"], profile);
        return { operatorName: value["operatorName"], profile };
      } catch (error) { profile?.fill(0); throw error; }
    } catch {
      throw new Error("Invalid retained crackstation identity");
    } finally { data.fill(0); }
  }

  async save(operatorName: string, profile: Buffer | null): Promise<void> {
    if (!OPERATOR.test(operatorName)) throw new Error("Invalid crackstation operator identity");
    if (profile) this.#verifyProfile(operatorName, profile);
    try { await this.#verifyDirectory(); } catch (error) { if (!isMissing(error)) throw error; }
    const data = Buffer.from(JSON.stringify({ v: 1, hostUUID: this.#hostUUID,
      serverIdentity: this.#serverIdentity, operatorName, profile: profile?.toString("utf8") ?? null }));
    try {
      if (data.length > IDENTITY_LIMIT) throw new Error("Crackstation identity exceeds the size limit");
      await writePrivateFileAtomic(join(this.#directory, `${this.#key}.json`), data);
    } finally { data.fill(0); }
  }

  #verifyProfile(operatorName: string, profile: Buffer): void {
    const config = parseConfig(profile);
    if (config.operator !== operatorName || config.wg !== undefined ||
      crackstationServerIdentity(config.ca_certificate) !== this.#serverIdentity) {
      throw new Error("Retained crackstation profile does not match its host and server identity");
    }
  }

  async #verifyDirectory(): Promise<void> {
    const info = await lstat(this.#directory);
    if (!info.isDirectory() || info.isSymbolicLink() || process.platform !== "win32" && (info.mode & 0o077) !== 0) {
      throw new Error("Crackstation identities must be a private directory");
    }
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
