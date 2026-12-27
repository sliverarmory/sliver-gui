import { isIP } from "node:net";

import type { CloudDeploymentController } from "./cloud-deployment-ipc.js";
import type { RemoteWorkerProfileInput, RemoteWorkerProfileProvider, RemoteWorkerProfileTarget } from "./local-deployment-service.js";
import type { ManagedSshTarget } from "../shared/ssh-contracts.js";

interface CloudProfileController extends Pick<CloudDeploymentController, "getSnapshot" | "generateOperatorConfig" | "resolveManagedServer" | "resolveCrackstationOwner"> {
  listSshTargets?(): Promise<{ ok: true; value: readonly ManagedSshTarget[] } | { ok: false; error: string }>;
}

/** Reuses the cloud manager's pinned SSH provisioning and operator permissions. */
export class LocalCloudProfileProvider implements RemoteWorkerProfileProvider {
  constructor(private readonly controller: CloudProfileController) {}

  async availability(target: RemoteWorkerProfileTarget): Promise<boolean> {
    if (!target.managedCloudServer || isIP(target.targetEndpoint) !== 4 || !this.controller.listSshTargets) return false;
    if (this.controller.resolveManagedServer?.(target.targetDigest)?.deploymentId !== target.managedCloudServer.deploymentId) return false;
    const [snapshot, sshTargets] = await Promise.all([
      this.controller.getSnapshot(),
      this.controller.listSshTargets(),
    ]);
    if (!snapshot.ok || !sshTargets.ok) return false;
    const server = snapshot.value.state.deployments.find(({ id }) => id === target.managedCloudServer?.deploymentId);
    const ssh = sshTargets.value.find(({ deploymentId }) => deploymentId === server?.id);
    return server?.status === "running" && server.spec.multiplayerPort === target.targetPort && ssh?.connectable === true;
  }

  async resolveCrackstationOwner(target: RemoteWorkerProfileTarget, hostUUID: string): Promise<string | null> {
    if (!await this.availability(target) || !this.controller.resolveCrackstationOwner) {
      throw new Error("Managed server SSH access is unavailable for crackstation identity recovery");
    }
    const snapshot = await this.controller.getSnapshot();
    if (!snapshot.ok) throw new Error("Managed server state could not be read");
    return this.controller.resolveCrackstationOwner({
      deploymentId: target.managedCloudServer!.deploymentId,
      expectedRevision: snapshot.value.state.revision,
      hostUUID,
    });
  }

  async create(input: RemoteWorkerProfileInput): Promise<Buffer> {
    if (!await this.availability(input)) throw new Error("Managed server SSH access is unavailable for restricted profile creation");
    const managed = input.managedCloudServer!;
    const snapshot = await this.controller.getSnapshot();
    if (!snapshot.ok) throw new Error("Managed server state could not be read");
    const request = {
      deploymentId: managed.deploymentId,
      expectedRevision: snapshot.value.state.revision,
      operatorName: input.operatorName,
      publicIp: input.targetEndpoint,
      port: input.targetPort,
      permissions: input.permission,
    };
    const generated = input.crackstationHostUUID === undefined
      ? await this.controller.generateOperatorConfig(request)
      : await this.controller.generateOperatorConfig(request, input.crackstationHostUUID);
    if (!generated.ok) {
      const suffix = generated.mutationState === "not-started" ? "" : " Check the managed server before retrying.";
      throw new Error(`${generated.error}${suffix}`);
    }
    return generated.value.data;
  }
}
