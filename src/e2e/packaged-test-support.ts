import { lstat, readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron, type ElectronApplication } from "playwright-core";

export async function findPackagedExecutable(repositoryRoot: string): Promise<string> {
  const configured = process.env["SLIVER_GUI_PACKAGED_EXECUTABLE"];
  if (configured) return resolve(configured);

  const releaseDirectory = join(repositoryRoot, "release");
  const files = await listFiles(releaseDirectory);
  const matches = files.filter((path) => {
    const normalized = path.replaceAll("\\", "/");
    if (process.platform === "darwin") return normalized.endsWith(".app/Contents/MacOS/Sliver GUI");
    if (process.platform === "win32") return /\/win-unpacked\/Sliver GUI\.exe$/iu.test(normalized);
    return /\/linux-unpacked\/sliver-gui$/u.test(normalized);
  });
  if (matches.length === 0) {
    throw new Error(`No packaged ${process.platform} Sliver GUI executable was found under ${releaseDirectory}`);
  }
  const dated = await Promise.all(
    matches.map(async (path) => ({ path, modifiedAt: (await stat(path)).mtimeMs })),
  );
  dated.sort((left, right) => right.modifiedAt - left.modifiedAt || left.path.localeCompare(right.path));
  return dated[0]!.path;
}

export async function listFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

export async function launchPackagedApplication(input: {
  executablePath: string;
  isolatedHome: string;
  repositoryRoot: string;
  userDataDirectory: string;
}): Promise<ElectronApplication> {
  const environment = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] =>
      typeof entry[1] === "string" && !entry[0].startsWith("SLIVER_GUI_")),
  );
  return electron.launch({
    executablePath: input.executablePath,
    args: ["--enable-sandbox", `--user-data-dir=${input.userDataDirectory}`],
    bypassCSP: false,
    chromiumSandbox: true,
    cwd: input.repositoryRoot,
    env: {
      ...environment,
      HOME: input.isolatedHome,
      USERPROFILE: input.isolatedHome,
      XDG_CONFIG_HOME: join(input.isolatedHome, ".config"),
      ELECTRON_RENDERER_URL: "http://127.0.0.1:65535/",
    },
  } as Parameters<typeof electron.launch>[0] & { chromiumSandbox: true });
}

export async function readBoundedConfig(path: string, maxBytes: number): Promise<Buffer> {
  const info = await lstat(path);
  if (!info.isFile()) throw new Error("SLIVER_GUI_E2E_CONFIG must name a regular file");
  if (info.size < 1 || info.size > maxBytes) {
    throw new Error(`SLIVER_GUI_E2E_CONFIG must be between 1 and ${maxBytes} bytes`);
  }
  return readFile(path);
}
