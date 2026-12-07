/** A server validation status is a definitive rejection; transport loss after dispatch is not. */
const DEFINITE_CODES = new Map<number, string>([
  [3, "invalid argument"],
  [5, "not found"],
  [6, "already exists"],
  [7, "permission denied"],
  [8, "resource exhausted"],
  [9, "failed precondition"],
  [12, "unsupported by this server"],
  [16, "authentication required"],
]);
const CODE_NAMES = new Map<string, number>([
  ["INVALID_ARGUMENT", 3], ["NOT_FOUND", 5], ["ALREADY_EXISTS", 6],
  ["PERMISSION_DENIED", 7], ["RESOURCE_EXHAUSTED", 8], ["FAILED_PRECONDITION", 9],
  ["UNIMPLEMENTED", 12], ["UNAUTHENTICATED", 16],
]);

export function crackMutationError(action: string, error: unknown, refresh: string): Error {
  const code = errorCode(error);
  const label = code === undefined ? undefined : DEFINITE_CODES.get(code);
  return label
    ? new Error(`${action} was rejected by the server (${label})`, { cause: error })
    : new Error(`${action} outcome is unknown; ${refresh} before trying again`, { cause: error });
}

export function crackMutationOutcomeUnknown(error: unknown): boolean {
  return error instanceof Error && error.message.includes("outcome is unknown");
}

function errorCode(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const value = error.code;
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string") return CODE_NAMES.get(value.toUpperCase().replace(/[ -]/gu, "_"));
  return undefined;
}
