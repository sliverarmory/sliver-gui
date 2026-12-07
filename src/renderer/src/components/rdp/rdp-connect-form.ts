import { RDP_MAX_PIXELS, type RdpConnectionOptions } from "../../../../shared/rdp-contracts";
import { rdpPassword, rdpProxyPassword, rdpString } from "../../../../shared/rdp-validation";
import { rdpValidationCopy, type RdpValidationCopy } from "../../i18n/rdp-validation-copy";

export const RDP_RESOLUTIONS = ([
  [1024, 768], [1280, 720], [1280, 800], [1366, 768], [1440, 900],
  [1600, 900], [1920, 1080], [1920, 1200], [2560, 1440], [2560, 1600], [3840, 2160],
] as const).map(([width, height]) => ({ value: `${width}x${height}`, width, height }));

export interface RdpConnectFormValues {
  label: string;
  host: string;
  port: string;
  username: string;
  domain: string;
  password: string;
  width: string;
  height: string;
  signInMode?: RdpConnectionOptions["signInMode"];
  manualProxy?: boolean;
  proxyHost?: string;
  proxyPort?: string;
  proxyUsername?: string;
  proxyPassword?: string;
}

export type RdpConnectFormField = Exclude<keyof RdpConnectFormValues, "signInMode" | "manualProxy">;
export type RdpConnectFormErrors = Partial<Record<RdpConnectFormField, string>>;

export function validateRdpConnectForm(values: RdpConnectFormValues, requirePassword: boolean, requireUsername = true, copy: RdpValidationCopy = rdpValidationCopy("en")): RdpConnectFormErrors {
  const errors: RdpConnectFormErrors = {};
  if (!validText(values.label, 120, true)) errors.label = copy.labelLimit;
  if (!values.host.trim()) errors.host = copy.hostRequired;
  else if (!validHost(values.host.trim())) errors.host = copy.hostInvalid;
  if (!decimalInRange(values.port, 1, 65535)) errors.port = copy.portRange;
  if (values.signInMode !== "remote-screen") {
    if (requireUsername && !values.username.trim()) errors.username = copy.usernameRequired;
    else if (!validText(values.username, 256, !requireUsername)) errors.username = copy.accountLimit;
    if (!validText(values.domain, 256, true)) errors.domain = copy.accountLimit;
    if (requirePassword && values.password.length === 0) errors.password = copy.passwordRequired;
    else {
      try { rdpPassword(values.password); }
      catch { errors.password = copy.passwordLimit; }
    }
  }
  if (!decimalInRange(values.width, 200, 8192)) errors.width = copy.dimensionRange;
  if (!decimalInRange(values.height, 200, 8192)) errors.height = copy.dimensionRange;
  if (!errors.width && !errors.height && Number(values.width) * Number(values.height) > RDP_MAX_PIXELS) {
    errors.width = errors.height = copy.pixelLimit;
  }
  if (values.manualProxy) {
    const host = values.proxyHost?.trim() ?? "", username = values.proxyUsername?.trim() ?? "";
    if (!validHost(host)) errors.proxyHost = copy.proxyHostInvalid;
    if (!decimalInRange(values.proxyPort ?? "", 1, 65535)) errors.proxyPort = copy.portRange;
    if (!validText(values.proxyUsername ?? "", 255, true) || new TextEncoder().encode(values.proxyUsername ?? "").length > 255) {
      errors.proxyUsername = copy.proxyUsernameLimit;
    }
    if (username && (requireUsername || values.proxyPassword)) {
      try { rdpProxyPassword(values.proxyPassword); }
      catch { errors.proxyPassword = copy.proxyPasswordLimit; }
    }
  }
  return errors;
}

function validText(value: string, max: number, empty = false): boolean {
  try { rdpString(value, max, empty); return true; }
  catch { return false; }
}

function decimalInRange(value: string, min: number, max: number): boolean {
  return /^\d+$/u.test(value) && Number(value) >= min && Number(value) <= max;
}

function validHost(host: string): boolean {
  if (!validText(host, 253) || /[\s/\\@%?#\[\]]/u.test(host)) return false;
  if (host.includes(":")) {
    // URL parsing validates a bare IPv6 literal without any network access.
    try { return new URL(`http://[${host}]/`).hostname.startsWith("["); }
    catch { return false; }
  }
  if (/^[\d.]+$/u.test(host)) {
    const octets = host.split(".");
    return octets.length === 4 && octets.every((part) => /^(0|[1-9]\d{0,2})$/u.test(part) && Number(part) <= 255);
  }
  const name = host.endsWith(".") ? host.slice(0, -1) : host;
  return name.split(".").every((part) =>
    part.length > 0 && part.length <= 63 && /^[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?$/iu.test(part));
}
