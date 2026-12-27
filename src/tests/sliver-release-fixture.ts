import { createHash, generateKeyPairSync, sign } from "node:crypto";

export function signedFixture(artifact: Uint8Array, fileName: string): {
  readonly publicKey: string;
  readonly signature: Buffer;
} {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = Buffer.from("0102030405060708", "hex");
  const exported = publicKey.export({ format: "der", type: "spki" });
  const rawPublicKey = Buffer.from(exported).subarray(-32);
  const minisignPublicKey = Buffer.concat([
    Buffer.from("Ed", "ascii"),
    keyId,
    rawPublicKey,
  ]).toString("base64");
  const digest = createHash("blake2b512").update(artifact).digest();
  const messageSignature = sign(null, digest, privateKey);
  const trustedComment = `timestamp:1788721200\tfile:${fileName}`;
  const commentSignature = sign(
    null,
    Buffer.concat([messageSignature, Buffer.from(trustedComment, "utf8")]),
    privateKey,
  );
  const rawSignature = Buffer.concat([
    Buffer.from("ED", "ascii"),
    keyId,
    messageSignature,
  ]);
  return {
    publicKey: minisignPublicKey,
    signature: Buffer.from([
      "untrusted comment: signature from test minisign key",
      rawSignature.toString("base64"),
      `trusted comment: ${trustedComment}`,
      commentSignature.toString("base64"),
      "",
    ].join("\n"), "utf8"),
  };
}
