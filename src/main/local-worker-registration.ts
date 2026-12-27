import { constants, type Stats } from "node:fs";
import { lstat, open, type FileHandle } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

const MAX_READ_BYTES = 128 * 1024;
const MAX_LINE_BYTES = 16 * 1024;

export interface LocalWorkerRegistrationMonitor {
  /** Returns a bounded, fixed diagnostic; raw log contents never leave the monitor. */
  checkFailure(): Promise<string | null>;
}

interface MonitorOptions {
  readonly kind: "builder" | "crackstation";
  readonly deploymentDirectory: string;
  readonly workerRootDirectory: string;
}

interface LogCursor {
  readonly device: number;
  readonly inode: number;
  readonly offset: number;
}

/** Capture before starting the worker, so previous installation errors are ignored. */
export async function createLocalWorkerRegistrationMonitor(options: MonitorOptions): Promise<LocalWorkerRegistrationMonitor> {
  if (!isAbsolute(options.deploymentDirectory) ||
    options.workerRootDirectory !== join(options.deploymentDirectory, "worker-root")) {
    throw new Error("Invalid local worker log location");
  }
  const directories = [options.deploymentDirectory, options.workerRootDirectory];
  if (options.kind === "builder") directories.push(join(options.workerRootDirectory, "logs"));
  const path = options.kind === "crackstation"
    ? join(options.workerRootDirectory, "crackstation.log")
    : join(options.workerRootDirectory, "logs", "sliver.log");
  let cursor: LogCursor | null = null;
  let skipPartialLine = false;
  let partialLine = "";

  async function baseline(handle: FileHandle, stats: Stats): Promise<void> {
    cursor = { device: stats.dev, inode: stats.ino, offset: stats.size };
    partialLine = "";
    skipPartialLine = false;
    if (stats.size > 0) {
      const lastByte = Buffer.alloc(1);
      try {
        const { bytesRead } = await handle.read(lastByte, 0, 1, stats.size - 1);
        skipPartialLine = bytesRead !== 1 || lastByte[0] !== 10;
      } finally { lastByte.fill(0); }
    }
  }

  async function inspect(captureOnly: boolean): Promise<string | null> {
    let handle: FileHandle | undefined;
    try {
      for (const directory of directories) await assertPrivateDirectory(directory);
      const before = await lstat(path);
      assertPrivateFile(before);
      handle = await open(path, constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW));
      const opened = await handle.stat();
      assertPrivateFile(opened);
      if (opened.dev !== before.dev || opened.ino !== before.ino) throw new Error("Log changed while opening");
      if (captureOnly || cursor && (cursor.device !== opened.dev || cursor.inode !== opened.ino || opened.size < cursor.offset)) {
        // Rotation/truncation has no trustworthy append boundary. Ignore the existing
        // contents of the replacement and observe subsequent writes only.
        await baseline(handle, opened);
        return null;
      }
      let start = cursor?.offset ?? 0;
      if (opened.size - start > MAX_READ_BYTES) {
        start = opened.size - MAX_READ_BYTES;
        partialLine = "";
        skipPartialLine = true;
      }
      const data = Buffer.alloc(opened.size - start);
      try {
        let total = 0;
        while (total < data.length) {
          const { bytesRead } = await handle.read(data, total, data.length - total, start + total);
          if (bytesRead === 0) break;
          total += bytesRead;
        }
        const after = await handle.stat();
        assertPrivateFile(after);
        if (after.dev !== opened.dev || after.ino !== opened.ino || after.size < start + total) {
          throw new Error("Log changed while reading");
        }
        cursor = { device: opened.dev, inode: opened.ino, offset: start + total };
        const lines = `${partialLine}${data.subarray(0, total).toString("utf8")}`.split("\n");
        partialLine = lines.pop() ?? "";
        for (const line of lines) {
          if (skipPartialLine) { skipPartialLine = false; continue; }
          if (line.length > MAX_LINE_BYTES) continue;
          const failure = registrationFailure(options.kind, line);
          if (failure) return failure;
        }
        if (partialLine.length > MAX_LINE_BYTES) {
          partialLine = "";
          skipPartialLine = true;
        }
        return null;
      } finally { data.fill(0); }
    } catch (error) {
      if (isMissing(error)) return null;
      throw new Error("Managed local worker log could not be inspected safely");
    } finally { await handle?.close(); }
  }

  await inspect(true);
  return { checkFailure: () => inspect(false) };
}

function assertPrivateDirectory(path: string): Promise<void> {
  return lstat(path).then((stats) => {
    if (stats.isSymbolicLink() || !stats.isDirectory() || !privateMode(stats.mode)) {
      throw new Error("Worker log directory is not private");
    }
  });
}

function assertPrivateFile(stats: Stats): void {
  if (stats.isSymbolicLink() || !stats.isFile() || !privateMode(stats.mode) ||
    !Number.isSafeInteger(stats.size) || stats.size < 0) {
    throw new Error("Worker log is not a private regular file");
  }
}

function privateMode(mode: number): boolean {
  return process.platform === "win32" || (mode & 0o077) === 0;
}

function isMissing(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "ENOENT";
}

const TERMINAL_CODES = new Set(["PermissionDenied", "Unauthenticated", "InvalidArgument", "FailedPrecondition", "Unimplemented", "AlreadyExists"]);
const KNOWN_DESCRIPTIONS = new Map([
  ["PermissionDenied", new Set([
    "crackstation host is owned by another client identity",
    "crackstation identity does not own host",
    "Token has insufficient permissions",
  ])],
  ["Unauthenticated", new Set(["Authentication failure", "missing crackstation client identity"])],
  ["InvalidArgument", new Set(["missing crackstation registration", "invalid host uuid", "invalid host UUID"])],
  ["AlreadyExists", new Set(["crackstation already running on host"])],
]);

function registrationFailure(kind: MonitorOptions["kind"], line: string): string | null {
  const context = kind === "crackstation"
    ? /(?:failed to register crackstation|msg="(?:Crackstation event stream closed|Connection to server failed)")/iu
    : /(?:failed to register builder|builder event stream closed)/iu;
  if (!context.test(line)) return null;
  const rpcError = /\brpc error: code = ([A-Za-z]+) desc = ([^\r\n]*)/u.exec(line);
  const code = rpcError?.[1];
  if (!code || !TERMINAL_CODES.has(code)) return null;
  const description = rpcError[2]?.replace(/"\s*$/u, "").trim() ?? "";
  const label = kind === "crackstation" ? "Crackstation" : "Builder";
  if (KNOWN_DESCRIPTIONS.get(code)?.has(description)) {
    return `${label} registration failed: ${code}: ${description}`;
  }
  return `${label} registration failed: ${code}. Check the worker logs for details`;
}
