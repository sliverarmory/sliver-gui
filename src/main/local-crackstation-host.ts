import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;

function normalizeUUID(value: string): string {
  if (!UUID.test(value) || /^0{8}-0{4}-0{4}-0{4}-0{12}$/u.test(value)) {
    throw new Error("Could not determine the local crackstation host UUID");
  }
  return value.toLowerCase();
}

export function crackstationHostUUIDFromDarwin(output: string): string {
  const matches = [...output.matchAll(/"IOPlatformUUID"\s*=\s*"([A-Fa-f0-9-]+)"/gu)];
  if (matches.length !== 1) throw new Error("Could not determine the local crackstation host UUID");
  return normalizeUUID(matches[0]![1]!);
}

export function crackstationHostUUIDFromLinuxMachineId(value: Buffer | string): string | null {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  if (bytes.length !== 33) return null;
  const id = bytes.subarray(0, 32).toString("ascii");
  return normalizeUUID(`${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`);
}

export function crackstationHostUUIDFromWindows(output: string): string {
  const match = /\bLastConfig\s+REG_SZ\s+\{([A-Fa-f0-9-]+)\}/u.exec(output);
  if (!match) throw new Error("Could not determine the local crackstation host UUID");
  return normalizeUUID(match[1]!);
}

/** Mirrors the worker's sorted net.Interfaces hardware-address SHA-256 fallback. */
export function crackstationHostUUIDFromMACAddresses(addresses: readonly string[]): string {
  const valid = addresses.filter((address) => address !== "00:00:00:00:00:00");
  if (!valid.length || valid.some((address) => !/^[a-f0-9]{2}(?::[a-f0-9]{2})+$/iu.test(address))) {
    throw new Error("Could not determine the local crackstation host UUID");
  }
  const digest = createHash("sha256").update(valid.map((value) => value.toLowerCase()).sort().join("")).digest("hex").slice(0, 32);
  return normalizeUUID(`${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20)}`);
}

export async function resolveLocalCrackstationHostUUID(): Promise<string> {
  const options = { timeout: 5_000, maxBuffer: 128 * 1024, encoding: "utf8" as const };
  if (process.platform === "darwin") {
    const { stdout } = await execFileAsync("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], options);
    return crackstationHostUUIDFromDarwin(stdout);
  }
  if (process.platform === "linux") {
    for (const path of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
      let value: Buffer;
      try { value = await readFile(path); } catch { continue; }
      const uuid = crackstationHostUUIDFromLinuxMachineId(value);
      if (uuid) return uuid;
    }
    // net.Interfaces includes links with no IP address. Node's
    // networkInterfaces omits them, so use the kernel's complete link list.
    const names = await readdir("/sys/class/net");
    const addresses = await Promise.all(names.map(async (name) =>
      (await readFile(`/sys/class/net/${name}/address`, "utf8")).trim()));
    return crackstationHostUUIDFromMACAddresses(addresses);
  } else if (process.platform === "win32") {
    try {
      const { stdout } = await execFileAsync("reg.exe", ["query", "HKLM\\SYSTEM\\HardwareConfig", "/v", "LastConfig"], options);
      return crackstationHostUUIDFromWindows(stdout);
    } catch { /* The worker uses its MAC-address fallback when this key is unavailable. */ }
  } else {
    throw new Error("Local crackstation host identity is unavailable on this platform");
  }
  return crackstationHostUUIDFromMACAddresses(Object.values(networkInterfaces()).flatMap((entries) => entries?.[0]?.mac ? [entries[0].mac] : []));
}
