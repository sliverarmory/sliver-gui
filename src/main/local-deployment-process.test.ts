import { randomUUID } from "node:crypto";
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  LocalDeploymentProcessManager,
  type LocalDeploymentCommandResult,
  type LocalDeploymentProcessSpec,
} from "./local-deployment-process.js";

interface Call {
  file: string;
  args: readonly string[];
}

let workspace: string;
let executable: string;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), "sliver-local-process-test-"));
  executable = join(workspace, "executable");
  await writeFile(executable, "#!/bin/sh\nexit 0\n");
  await chmod(executable, 0o700);
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

function spec(overrides: Partial<LocalDeploymentProcessSpec> = {}): LocalDeploymentProcessSpec {
  return {
    id: randomUUID(),
    role: "server",
    executable,
    cwd: workspace,
    args: ["daemon"],
    environment: { SLIVER_ROOT_DIR: join(workspace, "sliver") },
    startAtLogin: false,
    ...overrides,
  };
}

function macRunner(): {
  calls: Call[];
  run: (file: string, args: readonly string[]) => Promise<LocalDeploymentCommandResult>;
} {
  const calls: Call[] = [];
  const jobs = new Map<string, { path: string; pid: number }>();
  let nextPid = 10_000;
  return {
    calls,
    async run(file, args) {
      calls.push({ file, args: [...args] });
      if (file !== "launchctl") throw new Error("Unexpected executable");
      const command = args[0];
      if (command === "bootstrap") {
        const path = args[2];
        if (!path) throw new Error("Missing plist");
        const label = path.slice(path.lastIndexOf("/") + 1, -".plist".length);
        jobs.set(`${args[1]}/${label}`, { path, pid: nextPid++ });
        return { stdout: "", stderr: "" };
      }
      if (command === "print") {
        const job = jobs.get(args[1] ?? "");
        if (!job) throw Object.assign(new Error("Could not find service"), { code: 113 });
        return { stdout: `${args[1]} = {\n\tpath = ${await realpath(job.path)}\n\tstate = running\n\tpid = ${job.pid}\n}\n`, stderr: "" };
      }
      if (command === "kickstart") {
        const job = jobs.get(args[1] ?? "");
        if (job) job.pid = nextPid++;
        return { stdout: "", stderr: "" };
      }
      if (command === "bootout") {
        jobs.delete(args[1] ?? "");
        return { stdout: "", stderr: "" };
      }
      throw new Error(`Unexpected launchctl command ${command}`);
    },
  };
}

function linuxRunner(home: string): {
  calls: Call[];
  run: (file: string, args: readonly string[]) => Promise<LocalDeploymentCommandResult>;
} {
  const calls: Call[] = [];
  const jobs = new Map<string, { active: boolean; pid: number }>();
  return {
    calls,
    async run(file, args) {
      calls.push({ file, args: [...args] });
      if (file !== "systemctl" || args[0] !== "--user") throw new Error("Unexpected native command");
      const command = args[1];
      if (command === "daemon-reload") return { stdout: "", stderr: "" };
      if (command === "show") {
        const unit = args[2] ?? "";
        const job = jobs.get(unit);
        return {
          stdout: `ActiveState=${job?.active ? "active" : "inactive"}\nMainPID=${job?.pid ?? 0}\nFragmentPath=${job ? join(home, ".config", "systemd", "user", unit) : ""}\n`,
          stderr: "",
        };
      }
      const unit = args.at(-1) ?? "";
      if (command === "enable" || command === "start") {
        jobs.set(unit, { active: true, pid: 12_345 });
      } else if (command === "disable" || command === "stop") {
        jobs.set(unit, { active: false, pid: 0 });
      } else {
        throw new Error(`Unexpected systemctl command ${command}`);
      }
      return { stdout: "", stderr: "" };
    },
  };
}

describe("LocalDeploymentProcessManager", () => {
  it.skipIf(process.platform === "win32")("starts a GUI-scoped macOS job once and stops it on normal GUI exit", async () => {
    const fake = macRunner();
    const deployment = spec({ args: ["daemon", "--name", "local <one>&two"] });
    const manager = new LocalDeploymentProcessManager({
      rootDirectory: workspace,
      homeDirectory: join(workspace, "home"),
      platform: "darwin",
      uid: 501,
      runCommand: fake.run,
    });

    await Promise.all([manager.start(deployment), manager.start(deployment)]);
    const bootstrapCalls = fake.calls.filter((call) => call.args[0] === "bootstrap");
    expect(bootstrapCalls).toHaveLength(1);
    const plistPath = bootstrapCalls[0]?.args[2];
    expect(plistPath).toContain("local-deployment-processes/agents");
    expect(await readFile(plistPath!, "utf8")).toContain("local &lt;one&gt;&amp;two");
    expect(await manager.inspect(deployment.id)).toEqual({ running: true, pid: 10_000 });

    await manager.stopAppScoped();
    expect(fake.calls.some((call) => call.args[0] === "bootout")).toBe(true);
    expect(await manager.inspect(deployment.id)).toEqual({ running: false });
    await manager.start(deployment);
    expect(fake.calls.filter((call) => call.args[0] === "bootstrap")).toHaveLength(2);
    await manager.remove(deployment.id);
  });

  it.skipIf(process.platform === "win32")("keeps login-scoped macOS jobs running when GUI-scoped jobs stop", async () => {
    const fake = macRunner();
    const deployment = spec({ startAtLogin: true, role: "crackstation" });
    const manager = new LocalDeploymentProcessManager({
      rootDirectory: workspace,
      homeDirectory: join(workspace, "home"),
      platform: "darwin",
      uid: 501,
      runCommand: fake.run,
    });

    await manager.start(deployment);
    expect(fake.calls.find((call) => call.args[0] === "bootstrap")?.args[2]).toContain("Library/LaunchAgents");
    await manager.stopAppScoped();
    expect(await manager.inspect(deployment.id)).toEqual({ running: true, pid: 10_000 });
    await manager.stop(deployment.id);
    expect(await manager.inspect(deployment.id)).toEqual({ running: false });
    await manager.remove(deployment.id);
  });

  it.skipIf(process.platform === "win32")("rejects changed ownership and a modified native service definition", async () => {
    const fake = macRunner();
    const deployment = spec();
    const manager = new LocalDeploymentProcessManager({
      rootDirectory: workspace,
      homeDirectory: join(workspace, "home"),
      platform: "darwin",
      uid: 501,
      runCommand: fake.run,
    });

    await manager.start(deployment);
    await expect(manager.start({ ...deployment, args: ["builder"] })).rejects.toThrow("already belongs");
    const path = fake.calls.find((call) => call.args[0] === "bootstrap")?.args[2];
    const original = await readFile(path!, "utf8");
    await writeFile(path!, `${original}\n<!-- changed -->\n`);
    expect(await manager.inspect(deployment.id)).toEqual({ running: false, error: "The local service definition changed outside the GUI" });
    await expect(manager.remove(deployment.id)).rejects.toThrow("changed outside the GUI");
    expect(fake.calls.filter((call) => call.args[0] === "bootout")).toHaveLength(0);
    await writeFile(path!, original);
    await manager.remove(deployment.id);
  });

  it.skipIf(process.platform === "win32")("removes a new login definition when launchd rejects bootstrap", async () => {
    const fake = macRunner();
    const deployment = spec({ startAtLogin: true });
    const home = join(workspace, "home");
    const manager = new LocalDeploymentProcessManager({
      rootDirectory: workspace, homeDirectory: home, platform: "darwin", uid: 501,
      runCommand: async (file, args) => {
        if (args[0] === "bootstrap") throw new Error("launchd rejected bootstrap");
        return fake.run(file, args);
      },
    });

    await expect(manager.start(deployment)).rejects.toThrow("launchd rejected bootstrap");
    const plist = join(home, "Library", "LaunchAgents", `com.slivergui.local-deployment.${deployment.id}.plist`);
    await expect(readFile(plist, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await manager.remove(deployment.id);
  });

  it.skipIf(process.platform === "win32")("registers and disables a Linux user service at login", async () => {
    const home = join(workspace, "home");
    const fake = linuxRunner(home);
    const deployment = spec({
      startAtLogin: true,
      role: "builder",
      args: ["builder", "--name", "a $HOME % test"],
      environment: { SLIVER_ROOT_DIR: join(workspace, "root with spaces") },
    });
    const manager = new LocalDeploymentProcessManager({ rootDirectory: workspace, homeDirectory: home, platform: "linux", runCommand: fake.run });

    await manager.start(deployment);
    const unit = `sliver-gui-local-${deployment.id}.service`;
    const body = await readFile(join(home, ".config", "systemd", "user", unit), "utf8");
    expect(body).toContain("WantedBy=default.target");
    expect(body).toContain('ExecStart=');
    expect(body).toContain('a $$HOME %% test');
    expect(body).toContain('%% test');
    expect(fake.calls.some((call) => call.args.join(" ") === `--user enable --now ${unit}`)).toBe(true);
    expect(await manager.inspect(deployment.id)).toEqual({ running: true, pid: 12_345 });

    await manager.stop(deployment.id);
    expect(fake.calls.some((call) => call.args.join(" ") === `--user disable --now ${unit}`)).toBe(true);
    expect(await manager.inspect(deployment.id)).toEqual({ running: false });
    await manager.remove(deployment.id);
  });

  it.skipIf(process.platform === "win32")("reports systemd inspection failures without treating an unavailable bus as a stopped job", async () => {
    const home = join(workspace, "home"), fake = linuxRunner(home), deployment = spec();
    let failure: Error | undefined;
    const manager = new LocalDeploymentProcessManager({
      rootDirectory: workspace, homeDirectory: home, platform: "linux",
      runCommand: async (file, args) => {
        if (args[1] === "show" && failure) throw failure;
        return fake.run(file, args);
      },
    });
    await manager.start(deployment);
    failure = new Error("Failed to connect to bus");
    expect(await manager.inspect(deployment.id)).toEqual({ running: false, error: "Unable to inspect the local deployment process" });
    await expect(manager.stop(deployment.id)).rejects.toThrow("Failed to connect to bus");
    expect(fake.calls.some((call) => call.args[1] === "stop")).toBe(false);
    failure = Object.assign(new Error("Unit could not be found"), {
      code: 1, stdout: "LoadState=not-found\nActiveState=inactive\nMainPID=0\nFragmentPath=\n",
    });
    expect(await manager.inspect(deployment.id)).toEqual({ running: false });
    failure = undefined;
    expect(await manager.inspect(deployment.id)).toEqual({ running: true, pid: 12_345 });
    await manager.remove(deployment.id);
  });

  it("reports Windows as unsupported without invoking native tools", async () => {
    const calls: Call[] = [];
    const manager = new LocalDeploymentProcessManager({
      rootDirectory: workspace,
      platform: "win32",
      runCommand: async (file, args) => { calls.push({ file, args }); return { stdout: "", stderr: "" }; },
    });
    const deployment = spec();
    await expect(manager.start(deployment)).rejects.toThrow("unsupported");
    expect(await manager.inspect(deployment.id)).toEqual({ running: false, error: "Local deployment is unsupported on this platform" });
    await manager.stopAppScoped();
    expect(calls).toHaveLength(0);
  });
});
