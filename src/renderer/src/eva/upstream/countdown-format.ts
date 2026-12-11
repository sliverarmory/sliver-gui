/** Eva shows minutes, seconds and hundredths, with an extra hour field for long schedules. */
export function formatEvaCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs)) return "—";
  const hundredths = Math.max(0, Math.ceil(remainingMs / 10));
  const totalMinutes = Math.floor(hundredths / 6_000);
  const hours = Math.floor(totalMinutes / 60);
  const pad = (value: number) => String(value).padStart(2, "0");
  const minutes = hours ? `${hours}:${pad(totalMinutes % 60)}` : String(totalMinutes);
  return `${minutes}:${pad(Math.floor(hundredths / 100) % 60)}.${pad(hundredths % 100)}`;
}
