import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function checkElectronTestEnvironment({ platform = process.platform, environment = process.env } = {}) {
  if (platform === "darwin" && environment.CODEX_SANDBOX === "seatbelt") {
    throw new Error(
      "Electron tests require macOS desktop access. The Codex seatbelt sandbox blocks " +
      "application registration and causes Electron to abort before the tests start. " +
      "Rerun with desktop access or from a normal terminal. Keep Electron's Chromium sandbox enabled.",
    );
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : undefined;
if (invokedPath === import.meta.url) {
  try {
    checkElectronTestEnvironment();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
