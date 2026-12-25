export type EntryKind = "note" | "tag" | "template" | "reminder";
export interface Entry {
  key: string;
  kind: EntryKind;
  chat: number;
  text: string;
  due: number;
}
export const ids = (raw: unknown): number[] =>
  Array.isArray(raw)
    ? [
        ...new Set(
          raw.filter((n): n is number => Number.isSafeInteger(n) && n !== 0),
        ),
      ].slice(0, 100)
    : [];
export function toggleId(raw: unknown, id: number) {
  const a = ids(raw);
  return a.includes(id) ? a.filter((n) => n !== id) : ids([id, ...a]);
}
export function visibleChat(
  id: number,
  enabled: unknown,
  allowed: readonly number[],
) {
  return !enabled || allowed.includes(id);
}
export function normalized(s: string) {
  return s.normalize("NFKC").trim().toLocaleLowerCase().replace(/ё/g, "е");
}
export function ranked<T>(
  rows: T[],
  text: string,
  label: (r: T) => string,
  max: number,
) {
  const q = normalized(text);
  return rows
    .map((row, i) => {
      const v = normalized(label(row));
      return {
        row,
        i,
        score: v === q ? 0 : v.startsWith(q) ? 1 : v.includes(q) ? 2 : 3,
      };
    })
    .filter((x) => x.score < 3)
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .slice(0, max)
    .map((x) => x.row);
}
export function dueEntries(items: Entry[], now: number) {
  return items
    .filter((x) => x.kind === "reminder" && x.due > 0 && x.due <= now)
    .sort((a, b) => a.due - b.due);
}

export function reorderIds(raw: unknown, from: number, to: number) {
  const a = ids(raw),
    i = a.indexOf(from),
    j = a.indexOf(to);
  if (i < 0 || j < 0 || i === j) return a;
  a.splice(i, 1);
  a.splice(j, 0, from);
  return a;
}
