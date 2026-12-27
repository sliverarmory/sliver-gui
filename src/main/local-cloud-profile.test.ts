// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

import { LocalCloudProfileProvider } from "./local-cloud-profile.js";
import type { RemoteWorkerProfileInput } from "./local-deployment-service.js";

const DEPLOYMENT_ID = "47786d1a-8ab5-436b-874e-eb85c68af241";
const DIGEST = "a".repeat(64);
const target: RemoteWorkerProfileInput = {
  targetDigest: DIGEST,
  targetName: "Cloud server",
  targetEndpoint: "203.0.113.20",
  targetPort: 31337,
  managedCloudServer: { deploymentId: DEPLOYMENT_ID, provider: "aws", name: "Cloud server" },
  operatorName: "sliverguibuilder47786d1a",
  permission: "builder",
};

function fixture() {
  const generateOperatorConfig = vi.fn(async () => ({ ok: true as const, value: { data: Buffer.from("restricted-profile") } }));
  const resolveCrackstationOwner = vi.fn(async () => "sliverguicrackstation_old");
  const controller = {
    resolveCrackstationOwner,
    resolveManagedServer: (digest: string) => digest === DIGEST ? target.managedCloudServer : null,
    getSnapshot: async () => ({ ok: true as const, value: {
      state: { revision: 7, deployments: [{ id: DEPLOYMENT_ID, status: "running", spec: { multiplayerPort: 31337 } }] },
    } }),
    listSshTargets: async () => ({ ok: true as const, value: [{ deploymentId: DEPLOYMENT_ID, connectable: true }] }),
    generateOperatorConfig,
  } as unknown as ConstructorParameters<typeof LocalCloudProfileProvider>[0];
  return { provider: new LocalCloudProfileProvider(controller), generateOperatorConfig, resolveCrackstationOwner };
}

describe("LocalCloudProfileProvider", () => {
  it("provisions a restricted profile through the managed server's SSH controller", async () => {
    const { provider, generateOperatorConfig } = fixture();
    expect(await provider.availability(target)).toBe(true);
    expect(await provider.create(target)).toEqual(Buffer.from("restricted-profile"));
    expect(generateOperatorConfig).toHaveBeenCalledExactlyOnceWith({
      deploymentId: DEPLOYMENT_ID,
      expectedRevision: 7,
      operatorName: target.operatorName,
      publicIp: target.targetEndpoint,
      port: target.targetPort,
      permissions: "builder",
    });
  });

  it("recovers the exact host owner over managed SSH and keeps recovery out of renderer input", async () => {
    const { provider, generateOperatorConfig, resolveCrackstationOwner } = fixture();
    const hostUUID = "12345678-1234-1234-1234-123456789abc";
    expect(await provider.resolveCrackstationOwner(target, hostUUID)).toBe("sliverguicrackstation_old");
    expect(resolveCrackstationOwner).toHaveBeenCalledExactlyOnceWith({
      deploymentId: DEPLOYMENT_ID, expectedRevision: 7, hostUUID,
    });
    await provider.create({ ...target, permission: "crackstation", operatorName: "sliverguicrackstation_old", crackstationHostUUID: hostUUID });
    expect(generateOperatorConfig).toHaveBeenCalledExactlyOnceWith({
      deploymentId: DEPLOYMENT_ID, expectedRevision: 7, operatorName: "sliverguicrackstation_old",
      publicIp: target.targetEndpoint, port: target.targetPort, permissions: "crackstation",
    }, hostUUID);
    await expect(provider.resolveCrackstationOwner({ ...target, targetDigest: "b".repeat(64) }, hostUUID)).rejects.toThrow("unavailable");
    expect(resolveCrackstationOwner).toHaveBeenCalledOnce();
  });

  it("rejects a changed server identity and a DNS endpoint before remote provisioning", async () => {
    const { provider, generateOperatorConfig } = fixture();
    expect(await provider.availability({ ...target, targetDigest: "b".repeat(64) })).toBe(false);
    expect(await provider.availability({ ...target, targetEndpoint: "cloud.example.test" })).toBe(false);
    await expect(provider.create({ ...target, targetDigest: "b".repeat(64) })).rejects.toThrow("unavailable");
    expect(generateOperatorConfig).not.toHaveBeenCalled();
  });
});
