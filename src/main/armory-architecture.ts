export function normalizeArmoryArchitecture(value: string): string {
  switch (value.trim().toLowerCase()) {
    case "x64": case "x86_64": return "amd64";
    case "x86": case "i386": case "i686": return "386";
    case "aarch64": return "arm64";
    default: return value.trim().toLowerCase();
  }
}
