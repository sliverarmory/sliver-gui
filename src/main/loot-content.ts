export function isProbablyTextLoot(data: Uint8Array): boolean {
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(data);
    if (decoded.includes("\0")) return false;
    let controls = 0;
    for (const character of decoded) {
      const code = character.codePointAt(0) ?? 0;
      if ((code < 32 && character !== "\n" && character !== "\r" && character !== "\t") || code === 127) {
        controls += 1;
      }
    }
    return controls <= Math.max(1, Math.floor(decoded.length / 100));
  } catch {
    return false;
  }
}
