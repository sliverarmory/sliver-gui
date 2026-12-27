import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  crackstationHostUUIDFromDarwin,
  crackstationHostUUIDFromLinuxMachineId,
  crackstationHostUUIDFromMACAddresses,
  crackstationHostUUIDFromWindows,
} from "./local-crackstation-host.js";

const HOST = "12345678-1234-1234-1234-123456789abc";

describe("local crackstation host identity", () => {
  it("extracts the macOS hardware UUID instead of a deployment-specific value", () => {
    expect(crackstationHostUUIDFromDarwin(`+-o IOPlatformExpertDevice\n  "IOPlatformUUID" = "${HOST.toUpperCase()}"\n`)).toBe(HOST);
    expect(() => crackstationHostUUIDFromDarwin('"IOPlatformUUID" = "bad"')).toThrow();
    expect(() => crackstationHostUUIDFromDarwin(`"IOPlatformUUID" = "${HOST}"\n"IOPlatformUUID" = "${HOST}"`)).toThrow();
  });

  it("matches the worker's exact Linux machine-id length and formatting", () => {
    expect(crackstationHostUUIDFromLinuxMachineId(HOST.replaceAll("-", "") + "\n")).toBe(HOST);
    expect(crackstationHostUUIDFromLinuxMachineId(HOST.replaceAll("-", ""))).toBeNull();
    expect(crackstationHostUUIDFromLinuxMachineId("short\n")).toBeNull();
    expect(() => crackstationHostUUIDFromLinuxMachineId("z".repeat(32) + "\n")).toThrow();
  });

  it("extracts the Windows hardware configuration UUID", () => {
    expect(crackstationHostUUIDFromWindows(`HKEY_LOCAL_MACHINE\\SYSTEM\\HardwareConfig\n LastConfig    REG_SZ    {${HOST.toUpperCase()}}\n`)).toBe(HOST);
    expect(() => crackstationHostUUIDFromWindows("missing")).toThrow();
  });

  it("matches the sorted hardware-address digest and ignores loopback placeholders", () => {
    const addresses = ["aa:bb:cc:dd:ee:ff", "01:02:03:04:05:06"];
    const hex = createHash("sha256").update([...addresses].sort().join("")).digest("hex").slice(0, 32);
    const expected = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    expect(crackstationHostUUIDFromMACAddresses([...addresses, "00:00:00:00:00:00"])).toBe(expected);
    expect(crackstationHostUUIDFromMACAddresses([...addresses].reverse())).toBe(expected);
    expect(() => crackstationHostUUIDFromMACAddresses([])).toThrow();
    expect(() => crackstationHostUUIDFromMACAddresses(["bad"])).toThrow();
  });
});
