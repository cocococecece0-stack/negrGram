// All controls in this profile are local. Never intercept Telegram statuses.
type Options = Record<string, unknown>;
export function minuteOfDay(value: unknown): number | null {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}
export function profileActive(s: Options, now = Date.now()) {
  if (s.ghost === true) return true;
  if (s.ghostSchedule !== true) return false;
  const a = minuteOfDay(s.ghostStart),
    b = minuteOfDay(s.ghostEnd);
  if (a === null || b === null) return false;
  const t = Math.floor(now / 60000) % 1440;
  return a <= b ? t >= a && t < b : t >= a || t < b;
}
export function maskPreview(s: Options, chat: number, now = Date.now()) {
  return (
    profileActive(s, now) &&
    !String(s.ghostExcept || "")
      .split(/[, ]+/)
      .includes(String(chat)) &&
    (s.ghostLevel !== "CUSTOM" || s.ghostMask === true)
  );
}
