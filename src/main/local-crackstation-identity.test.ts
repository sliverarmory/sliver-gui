// @vitest-environment node

import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { crackstationServerIdentity, LocalCrackstationIdentityStore } from "./local-crackstation-identity.js";

const HOST = "12345678-1234-5678-90ab-123456789abc";
const OTHER_HOST = "23456789-1234-5678-90ab-123456789abc";
const CA = "-----BEGIN CERTIFICATE-----\nSERVER-CA\n-----END CERTIFICATE-----";
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("LocalCrackstationIdentityStore", () => {
  it("scopes stable operator names to host and CA, independent of surrounding whitespace and line endings", async () => {
    const root = await temporaryRoot();
    const first = new LocalCrackstationIdentityStore(root, CA, HOST);
    const normalized = new LocalCrackstationIdentityStore(root, ` \r\n${CA.replaceAll("\n", "\r\n")}\r\n`, HOST.toUpperCase());
    const anotherHost = new LocalCrackstationIdentityStore(root, CA, OTHER_HOST);
    const anotherServer = new LocalCrackstationIdentityStore(root, "DIFFERENT-SERVER-CA", HOST);
    expect(normalized.defaultOperatorName()).toBe(first.defaultOperatorName());
    expect(anotherHost.defaultOperatorName()).not.toBe(first.defaultOperatorName());
    expect(anotherServer.defaultOperatorName()).not.toBe(first.defaultOperatorName());
    expect(crackstationServerIdentity(CA)).toBe(crackstationServerIdentity(`\n${CA}\n`));

    const bytes = profile("legacy.worker");
    try {
      await first.save("legacy.worker", bytes);
      const retained = await normalized.read();
      try {
        expect(retained?.operatorName).toBe("legacy.worker");
        expect(retained?.profile).toEqual(bytes);
      } finally { retained?.profile?.fill(0); }
    } finally { bytes.fill(0); }
    expect(await anotherHost.read()).toBeNull();
    expect(await anotherServer.read()).toBeNull();
  });

  it("retains a reserved operator name before provisioning and stores credentials with private modes", async () => {
    const fixture = await createFixture();
    expect(await fixture.store.read()).toBeNull();
    const name = fixture.store.defaultOperatorName();
    await fixture.store.save(name, null);
    expect(await fixture.store.read()).toEqual({ operatorName: name, profile: null });
    if (process.platform !== "win32") {
      expect((await lstat(fixture.directory)).mode & 0o777).toBe(0o700);
      expect((await lstat(await cacheFile(fixture.directory))).mode & 0o777).toBe(0o600);
    }
  });

  it.each([
    ["operator", () => profile("different-owner")],
    ["CA", () => profile("worker", "DIFFERENT-SERVER-CA")],
    ["malformed config", () => Buffer.from('{"operator":"worker","private_key":"SECRET"}')],
  ])("rejects a mismatched %s profile without overwriting the retained identity", async (_label, makeProfile) => {
    const fixture = await createFixture();
    await fixture.store.save("worker", null);
    const bytes = makeProfile();
    try {
      await expect(fixture.store.save("worker", bytes)).rejects.toThrow();
    } finally { bytes.fill(0); }
    expect(await fixture.store.read()).toEqual({ operatorName: "worker", profile: null });
  });

  it.each([
    ["host", { hostUUID: OTHER_HOST }],
    ["server", { serverIdentity: "0".repeat(64) }],
    ["operator", { operatorName: "../../owner" }],
    ["profile operator", { profile: profile("different-owner").toString("utf8") }],
    ["profile CA", { profile: profile("worker", "DIFFERENT-SERVER-CA").toString("utf8") }],
    ["malformed profile", { profile: '{"operator":"worker","private_key":"SECRET"}' }],
  ])("rejects a corrupted cached %s without exposing profile contents", async (_label, change) => {
    const fixture = await createFixture();
    await fixture.store.save("worker", null);
    const path = await cacheFile(fixture.directory);
    const value = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
    await writeFile(path, JSON.stringify({ ...value, ...change }), { mode: 0o600 });
    await expect(fixture.store.read()).rejects.toThrow("Invalid retained crackstation identity");
  });

  it.each(["not-json", "null", "[]"])("rejects a malformed cache record: %s", async (data) => {
    const fixture = await createFixture();
    await fixture.store.save("worker", null);
    await writeFile(await cacheFile(fixture.directory), data, { mode: 0o600 });
    await expect(fixture.store.read()).rejects.toThrow("Invalid retained crackstation identity");
  });

  it("rejects a symlinked cache directory for both reads and writes", async () => {
    const fixture = await createFixture();
    const outside = join(fixture.root, "outside");
    await mkdir(outside, { mode: 0o700 });
    await symlink(outside, fixture.directory);
    await expect(fixture.store.read()).rejects.toThrow("private directory");
    await expect(fixture.store.save("worker", null)).rejects.toThrow("private directory");
    expect(await readdir(outside)).toEqual([]);
  });

  it("rejects reading a symlinked identity file and never follows its target when saving", async () => {
    const fixture = await createFixture();
    await fixture.store.save("worker", null);
    const path = await cacheFile(fixture.directory);
    const outside = join(fixture.root, "outside.json");
    await rename(path, outside);
    await symlink(outside, path);
    await expect(fixture.store.read()).rejects.toThrow();
    await fixture.store.save("changed", null);
    expect((await lstat(path)).isSymbolicLink()).toBe(false);
    expect(await fixture.store.read()).toEqual({ operatorName: "changed", profile: null });
    expect(JSON.parse(await readFile(outside, "utf8"))).toMatchObject({ operatorName: "worker", profile: null });
  });

  it.skipIf(process.platform === "win32")("rejects a public cache directory and public identity file", async () => {
    const fixture = await createFixture();
    await fixture.store.save("worker", null);
    await chmod(fixture.directory, 0o755);
    await expect(fixture.store.read()).rejects.toThrow("private directory");
    await expect(fixture.store.save("worker", null)).rejects.toThrow("private directory");
    await chmod(fixture.directory, 0o700);
    const path = await cacheFile(fixture.directory);
    await chmod(path, 0o644);
    await expect(fixture.store.read()).rejects.toThrow();
  });

  it("rejects an empty CA or invalid host before creating an identity", async () => {
    const root = await temporaryRoot();
    expect(() => new LocalCrackstationIdentityStore(root, "  ", HOST)).toThrow("Missing crackstation server CA");
    for (const host of ["", "../../host", "00000000-0000-0000-0000-000000000000"]) {
      expect(() => new LocalCrackstationIdentityStore(root, CA, host)).toThrow("Invalid local crackstation host UUID");
    }
    expect(await readdir(root)).toEqual([]);
  });
});

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sliver-crackstation-identity-"));
  roots.push(root);
  return root;
}

async function createFixture() {
  const root = await temporaryRoot();
  return { root, directory: join(root, "crackstation-identities"), store: new LocalCrackstationIdentityStore(root, CA, HOST) };
}

async function cacheFile(directory: string): Promise<string> {
  const files = await readdir(directory);
  expect(files).toHaveLength(1);
  return join(directory, files[0]!);
}

function profile(operator: string, ca = CA): Buffer {
  return Buffer.from(JSON.stringify({ operator, lhost: "127.0.0.1", lport: 31337, ca_certificate: ca,
    certificate: "CLIENT-CERTIFICATE", private_key: "CLIENT-PRIVATE-KEY", token: "token" }));
}
