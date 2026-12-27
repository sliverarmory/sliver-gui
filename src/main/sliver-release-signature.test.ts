// @vitest-environment node

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { signedFixture } from "../tests/sliver-release-fixture.js";

import {
  SLIVER_RELEASE_MINISIGN_PUBLIC_KEY,
  verifySliverReleaseMinisign,
} from "./sliver-release-signature.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true })));
});

describe("Sliver release Minisign verification", () => {
  it("verifies a streamed Minisign signature and its signed asset filename", async () => {
    const directory = await testDirectory();
    const fileName = "sliver-server_linux-amd64";
    const artifactPath = join(directory, fileName);
    const artifact = Buffer.from("official test release bytes", "utf8");
    const fixture = signedFixture(artifact, fileName);
    await writeFile(artifactPath, artifact);

    await expect(verifySliverReleaseMinisign(
      artifactPath,
      fixture.signature,
      fileName,
      fixture.publicKey,
    )).resolves.toBeUndefined();
  });

  it("matches Node's BLAKE2b digest across multiple file chunks", async () => {
    const directory = await testDirectory();
    const fileName = "sliver-server_darwin-arm64";
    const artifactPath = join(directory, fileName);
    const artifact = Buffer.alloc(3 * 64 * 1024 + 37);
    for (let index = 0; index < artifact.length; index += 1) artifact[index] = index % 251;
    const fixture = signedFixture(artifact, fileName);
    await writeFile(artifactPath, artifact);

    await expect(verifySliverReleaseMinisign(
      artifactPath,
      fixture.signature,
      fileName,
      fixture.publicKey,
    )).resolves.toBeUndefined();
  });

  it("rejects altered artifact bytes and an invalid signature", async () => {
    const directory = await testDirectory();
    const fileName = "sliver-server_linux-arm64";
    const artifactPath = join(directory, fileName);
    const artifact = Buffer.from("signed release bytes", "utf8");
    const fixture = signedFixture(artifact, fileName);
    await writeFile(artifactPath, Buffer.from("altered release byte", "utf8"));

    await expect(verifySliverReleaseMinisign(
      artifactPath,
      fixture.signature,
      fileName,
      fixture.publicKey,
    )).rejects.toThrow(/signature is invalid/u);
  });

  it("rejects a valid signature whose trusted comment names another asset", async () => {
    const directory = await testDirectory();
    const fileName = "sliver-server_linux-amd64";
    const artifactPath = join(directory, fileName);
    const artifact = Buffer.from("signed release bytes", "utf8");
    const fixture = signedFixture(artifact, "sliver-client_linux-amd64");
    await writeFile(artifactPath, artifact);

    await expect(verifySliverReleaseMinisign(
      artifactPath,
      fixture.signature,
      fileName,
      fixture.publicKey,
    )).rejects.toThrow(/does not match the selected asset/u);
  });

  it("uses the same pinned Sliver trust root as the bundled console", () => {
    expect(SLIVER_RELEASE_MINISIGN_PUBLIC_KEY).toBe(
      "RWTZPg959v3b7tLG7VzKHRB1/QT+d3c71Uzetfa44qAoX5rH7mGoQTTR",
    );
  });
});

async function testDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "sliver-gui-minisign-test-"));
  temporaryDirectories.push(directory);
  return directory;
}
