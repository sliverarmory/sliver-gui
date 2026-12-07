import { describe, expect, it, vi } from "vitest";
import { clientpb } from "sliver-script";
import { executeCrack, getCrackJob, previewCrackCredentials, revealCrackResult } from "./crack-service.js";
import type { SliverClientAdapter } from "./sliver-client-adapter.js";

const credentialId = "7f15c0c0-8853-4cb9-a54e-3fed62572012";
const jobId = "e758b27c-57cf-467d-a519-686a9f2f4798";
const resultId = "405e77c9-6ad9-4e76-b0c1-f6d0c34329a8";

function fakeClient(methods: Partial<SliverClientAdapter>): SliverClientAdapter {
  return methods as SliverClientAdapter;
}

describe("crack service projections", () => {
  it("previews the union of exact IDs and collection without returning hash material", async () => {
    const records = [
      clientpb.Credential.create({ ID: credentialId, Collection: "audit", Hash: "secret-hash", HashType: clientpb.HashType.MD5 }),
      clientpb.Credential.create({ ID: "bb6d78ed-cda8-4bfb-963e-4418d7392edb", Collection: "audit", Hash: "other-hash", HashType: clientpb.HashType.SHA1 }),
    ];
    const preview = await previewCrackCredentials(fakeClient({ credentialsAll: vi.fn(async () => records) }), {
      credentialIds: [credentialId], credentialCollection: "audit", hashType: clientpb.HashType.MD5,
    });
    expect(preview).toMatchObject({ requestedIds: 1, matchedCredentials: 2, eligibleCredentials: 1, mismatchedHashType: 1 });
    expect(JSON.stringify(preview)).not.toContain("secret-hash");
    expect(records[0]?.Hash).toBe("");
    expect(records[1]?.Hash).toBe("");
  });

  it("projects job detail without plaintext, hashes, worker output, or command secrets", async () => {
    const plain = Buffer.from("recovered-secret");
    const stdout = Buffer.from("worker-secret");
    const job = clientpb.CrackJob.create({
      ID: jobId,
      Status: clientpb.CrackJobStatus.COMPLETED,
      Command: clientpb.CrackCommand.create({ Hashes: ["hidden-hash"] }),
      Tasks: [clientpb.CrackTask.create({ ID: "task-1", Stdout: stdout })],
      Results: [clientpb.CrackResult.create({ ID: resultId, CredentialID: credentialId, Hash: "hidden-hash", Plaintext: plain })],
    });
    const detail = await getCrackJob(fakeClient({ crackJobById: vi.fn(async () => job) }), jobId);
    expect(detail.results[0]).toMatchObject({ id: resultId, credentialId, hasPlaintext: true });
    expect(JSON.stringify(detail)).not.toMatch(/recovered-secret|worker-secret|hidden-hash/u);
    expect(plain.every((byte) => byte === 0)).toBe(true);
    expect(stdout.every((byte) => byte === 0)).toBe(true);
    expect(job.Command?.Hashes).toEqual([]);
  });

  it("projects bounded Hashcat telemetry from the last status object", async () => {
    const status = Buffer.from(
      '{"progress":[1,10]}\n' +
      '{"target":"hidden-hash","progress":[5,10],"estimated_stop":1700000100,"devices":[{"speed":2500000,"temp":61}]}\n' +
      'worker diagnostic',
    );
    const job = clientpb.CrackJob.create({
      ID: jobId,
      Tasks: [clientpb.CrackTask.create({ ID: "task-1", LatestStatusJSON: status })],
    });
    const detail = await getCrackJob(fakeClient({ crackJobById: vi.fn(async () => job) }), jobId);
    expect(detail.tasks[0]).toMatchObject({
      progressCurrent: "5", progressTotal: "10", speed: "2500000", temperatureC: 61,
      estimatedStop: "1700000100",
    });
    expect(JSON.stringify(detail)).not.toContain("hidden-hash");
    expect(status.every((byte) => byte === 0)).toBe(true);
  });

  it("keeps useful bounded errors while removing control codes and known secrets", async () => {
    const hash = "5f4dcc3b5aa765d61d8327deb882cf99";
    const job = clientpb.CrackJob.create({
      ID: jobId,
      Err: `\u001b[31mHashcat failed for ${hash} with brain-password\u001b[0m ${"x".repeat(1000)}`,
      Command: clientpb.CrackCommand.create({ Hashes: [hash], BrainPassword: "brain-password" }),
      Tasks: [clientpb.CrackTask.create({
        ID: "task-1", Err: "stdin-value and found-password failed\nretry",
        Command: clientpb.CrackCommand.create({ Stdin: Buffer.from("stdin-value") }),
      })],
      Results: [clientpb.CrackResult.create({ ID: resultId, Plaintext: Buffer.from("found-password") })],
    });
    const detail = await getCrackJob(fakeClient({ crackJobById: vi.fn(async () => job) }), jobId);
    expect(detail.error).toContain("Hashcat failed");
    expect(detail.tasks[0]?.error).toContain("failed retry");
    expect(JSON.stringify(detail)).not.toMatch(/5f4dcc3b|brain-password|stdin-value|found-password|\u001b/u);
    expect(Buffer.byteLength(detail.error)).toBeLessThanOrEqual(512);
    expect(Buffer.byteLength(detail.tasks[0]?.error ?? "")).toBeLessThanOrEqual(512);
  });

  it("reveals one requested result and zeros the server response", async () => {
    const plain = Buffer.from("one-secret");
    const job = clientpb.CrackJob.create({
      ID: jobId, Results: [clientpb.CrackResult.create({ ID: resultId, Plaintext: plain })],
    });
    const result = await revealCrackResult(fakeClient({ crackJobById: vi.fn(async () => job) }), { jobId, resultId });
    expect(new TextDecoder().decode(result.plaintext)).toBe("one-secret");
    expect(plain.every((byte) => byte === 0)).toBe(true);
    result.plaintext.fill(0);
  });

  it("allows explicit raw hashes when selected records have become ineligible", async () => {
    const crack = vi.fn(async () => clientpb.CrackResponse.create({ Job: clientpb.CrackJob.create({ ID: jobId }) }));
    const response = await executeCrack(fakeClient({
      credentialsAll: vi.fn(async () => [clientpb.Credential.create({ ID: credentialId, Hash: "old", HashType: 0, IsCracked: true })]),
      crack,
    }), { credentialIds: [credentialId], hashType: 0, options: { hash: ["5f4dcc3b5aa765d61d8327deb882cf99"] } });
    expect(response.job?.id).toBe(jobId);
    expect(crack).toHaveBeenCalledOnce();
  });

  it("reports an unknown submission outcome when the server omits the job receipt", async () => {
    await expect(executeCrack(fakeClient({
      crack: vi.fn(async () => clientpb.CrackResponse.create()),
    }), { credentialIds: [], hashType: 0, options: { hash: ["5f4dcc3b5aa765d61d8327deb882cf99"] } }))
      .rejects.toThrow("outcome is unknown");
  });

  it("canonicalizes typed and legacy keyspace responses while preserving typed diagnostics", async () => {
    const input = { credentialIds: [], hashType: 0, options: { keyspace: true } };
    const typed = await executeCrack(fakeClient({ crack: vi.fn(async () => clientpb.CrackResponse.create({
      Query: clientpb.CrackQueryResult.create({
        Mode: clientpb.CrackQueryMode.CRACK_QUERY_KEYSPACE,
        CrackstationName: "station-one", Value: " 00100 ", Stderr: "warning\n",
      }),
    })) }), input);
    expect(typed).toMatchObject({ keyspace: "100", query: { mode: "keyspace", value: "100", stderr: "warning\n" } });
    const legacy = await executeCrack(fakeClient({ crack: vi.fn(async () => clientpb.CrackResponse.create({ Keyspace: "00042" })) }), input);
    expect(legacy).toMatchObject({ keyspace: "42", query: { mode: "keyspace", value: "42", crackstationHostUuid: "" } });
  });

  it("rejects missing, mismatched, empty, and overflowing query results", async () => {
    const query = async (response: clientpb.CrackResponse, options: Record<string, boolean>): Promise<void> => {
      await expect(executeCrack(fakeClient({ crack: vi.fn(async () => response) }), {
        credentialIds: [], hashType: 0, options,
      })).rejects.toThrow();
    };
    await query(clientpb.CrackResponse.create({ Keyspace: "42" }), { "total-candidates": true });
    await query(clientpb.CrackResponse.create({ Query: clientpb.CrackQueryResult.create({
      Mode: clientpb.CrackQueryMode.CRACK_QUERY_IDENTIFY, Value: "output",
    }) }), { lookup: true });
    await query(clientpb.CrackResponse.create({ Query: clientpb.CrackQueryResult.create({
      Mode: clientpb.CrackQueryMode.CRACK_QUERY_HASH_INFO, Value: " \n",
    }) }), { "hash-info": true });
    await query(clientpb.CrackResponse.create({ Query: clientpb.CrackQueryResult.create({
      Mode: clientpb.CrackQueryMode.CRACK_QUERY_KEYSPACE, Value: "18446744073709551616",
    }) }), { keyspace: true });
  });

  it("requires typed query metadata to prove the exact selected crackstation", async () => {
    const options = { keyspace: true };
    const run = (response: clientpb.CrackResponse, crackstation: string) => executeCrack(fakeClient({
      crack: vi.fn(async () => response),
    }), { credentialIds: [], hashType: 0, crackstation, options });
    await expect(run(clientpb.CrackResponse.create({ Keyspace: "42" }), "station-one"))
      .rejects.toThrow("empty keyspace query result");
    const mismatched = clientpb.CrackResponse.create({ Query: clientpb.CrackQueryResult.create({
      Mode: clientpb.CrackQueryMode.CRACK_QUERY_KEYSPACE, CrackstationName: "station-two", Value: "42",
    }) });
    await expect(run(mismatched, "station-one")).rejects.toThrow("different crackstation");
    const selected = clientpb.CrackResponse.create({ Query: clientpb.CrackQueryResult.create({
      Mode: clientpb.CrackQueryMode.CRACK_QUERY_KEYSPACE,
      CrackstationHostUUID: "acb122c3-e558-4328-bd49-c556ecf86619", CrackstationName: "station-one", Value: "42",
    }) });
    await expect(run(selected, "station-one")).resolves.toMatchObject({ query: { value: "42" } });
    await expect(run(selected, "ACB122C3-E558-4328-BD49-C556ECF86619")).resolves.toMatchObject({ query: { value: "42" } });
  });
});
