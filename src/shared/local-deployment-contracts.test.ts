import { describe, expect, it } from "vitest";

import {
  parseConfigureLocalRemoteSshInput,
  parseCreateLocalDeploymentInput,
  parseLocalDeploymentInstallProgressSnapshot,
  parseLocalDeploymentSnapshot,
  parseLocalServerConfigInput,
  parseLocalDeploymentLogsInput,
  parseLocalDeploymentLogsSnapshot,
} from "./local-deployment-contracts.js";

const keyToken = "f6233a3a-d2d2-4b6e-8ec1-62e1d2def4b1";
const requestId = "4c55f137-27da-440a-84c7-45a52769ed9d";
const ssh = {
  sshHost: "remote.example",
  sshPort: 22,
  sshUser: "operator",
  hostKeySha256: `SHA256:${"A".repeat(43)}`,
  keyToken,
  passphrase: null,
  serverExecutable: "/opt/sliver/sliver-server",
  serverRoot: "/var/lib/sliver",
};

describe("local deployment IPC validation", () => {
  it("accepts only a managed server identity for opening its config", () => {
    const id = "d9cc39f6-c167-4c7f-a74a-8340cf929bde";
    expect(parseLocalServerConfigInput({ id })).toEqual({ id });
    expect(() => parseLocalServerConfigInput({ id: "../../secret" })).toThrow();
    expect(() => parseLocalServerConfigInput({ id, path: "/tmp/secret" })).toThrow();
  });

  it("bounds read-only deployment log requests and responses", () => {
    const id = "d9cc39f6-c167-4c7f-a74a-8340cf929bde";
    expect(parseLocalDeploymentLogsInput({ id })).toEqual({ id });
    expect(() => parseLocalDeploymentLogsInput({ id, path: "/tmp/secret" })).toThrow();
    expect(() => parseLocalDeploymentLogsInput({ id: "../secret" })).toThrow();
    expect(parseLocalDeploymentLogsSnapshot({ text: "server ready\n", truncated: false }))
      .toEqual({ text: "server ready\n", truncated: false });
    expect(() => parseLocalDeploymentLogsSnapshot({ text: "x".repeat(128 * 1024 + 1), truncated: true })).toThrow();
    expect(() => parseLocalDeploymentLogsSnapshot({ text: "okay", truncated: false, path: "/tmp/secret" })).toThrow();
  });

  it("accepts a bounded pinned SSH setup and rejects path or fingerprint changes", () => {
    expect(parseConfigureLocalRemoteSshInput(ssh)).toEqual(ssh);
    expect(() => parseConfigureLocalRemoteSshInput({ ...ssh, serverExecutable: "../sliver-server" })).toThrow();
    expect(() => parseConfigureLocalRemoteSshInput({ ...ssh, serverRoot: "/var/lib/../sliver" })).toThrow();
    expect(() => parseConfigureLocalRemoteSshInput({ ...ssh, hostKeySha256: "SHA256:unknown" })).toThrow();
    expect(() => parseConfigureLocalRemoteSshInput({ ...ssh, extra: "secret" })).toThrow();
  });

  it("rejects renderer-selected paths and extra deployment fields", () => {
    const valid = { kind: "server", requestId, expectedRevision: 0,
      name: "Local", multiplayerPort: 31337, mode: "app" };
    expect(parseCreateLocalDeploymentInput(valid)).toEqual(valid);
    expect(() => parseCreateLocalDeploymentInput({ ...valid, requestId: "not-a-uuid" })).toThrow();
    expect(() => parseCreateLocalDeploymentInput({ kind: "server", requestId, expectedRevision: 0,
      name: "Local", multiplayerPort: 31337, mode: "app", binaryPath: "/tmp/other" })).toThrow();
    expect(() => parseCreateLocalDeploymentInput({ kind: "builder", requestId, expectedRevision: 0,
      name: "Builder", mode: "app", targetToken: "invalid" })).toThrow();
  });

  it("accepts bounded installation progress and rejects private or oversized output", () => {
    const session = { requestId, deploymentId: null, kind: "server", phase: "downloading",
      percent: 35, status: "running", truncated: false,
      chunks: [{ sequence: 1, bytes: Uint8Array.from([79, 75, 10]) }] };
    expect(parseLocalDeploymentInstallProgressSnapshot({ sessions: [session] })).toEqual({ sessions: [session] });
    expect(() => parseLocalDeploymentInstallProgressSnapshot({ sessions: [{ ...session,
      chunks: [{ sequence: 1, bytes: new Uint8Array(16 * 1024 + 1) }] }] })).toThrow();
    expect(() => parseLocalDeploymentInstallProgressSnapshot({ sessions: [{ ...session,
      chunks: [{ sequence: 1, bytes: Uint8Array.from([0xff]) }] }] })).toThrow();
    expect(() => parseLocalDeploymentInstallProgressSnapshot({ sessions: [{ ...session,
      chunks: [{ sequence: 2, bytes: new Uint8Array(1) }, { sequence: 2, bytes: new Uint8Array(1) }] }] })).toThrow();
    expect(() => parseLocalDeploymentInstallProgressSnapshot({ sessions: [{ ...session, profile: "secret" }] })).toThrow();
    expect(() => parseLocalDeploymentInstallProgressSnapshot({ sessions: [{ ...session,
      status: "complete", phase: "complete", percent: 95 }] })).toThrow();
  });

  it("rejects snapshots carrying private profile fields", () => {
    expect(() => parseLocalDeploymentSnapshot({ v: 1, revision: 0, records: [{ profile: "secret" }],
      currentTarget: { status: "none", reason: "No connection" } })).toThrow();
  });
});
