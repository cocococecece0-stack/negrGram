// Telegram offsets count UTF-16 code units, exactly as String.slice and textarea selections do.
export type Mark = {
  offset: number;
  length: number;
  type: { "@type": string; [key: string]: unknown };
};
export type Formatted = { text: string; entities?: Mark[] };
export const styles = {
  textEntityTypeBold: "Жирный",
  textEntityTypeItalic: "Курсив",
  textEntityTypeUnderline: "Подчёркнутый",
  textEntityTypeStrikethrough: "Зачёркнутый",
  textEntityTypeSpoiler: "Спойлер",
  textEntityTypeCode: "Моноширинный",
} as const;
export type Style = keyof typeof styles;
export function validMarks(text: string, source?: Mark[]): Mark[] {
  const boundary = (i: number) =>
    !(text.charCodeAt(i) >= 0xdc00 && text.charCodeAt(i) <= 0xdfff);
  return (Array.isArray(source) ? source : [])
    .slice(0, 256)
    .filter(
      (e) =>
        e &&
        typeof e.type?.["@type"] === "string" &&
        Number.isInteger(e.offset) &&
        Number.isInteger(e.length) &&
        e.offset >= 0 &&
        e.length > 0 &&
        e.offset + e.length <= text.length &&
        boundary(e.offset) &&
        boundary(e.offset + e.length),
    )
    .sort((a, b) => a.offset - b.offset || b.length - a.length);
}
export function textRuns({ text, entities }: Formatted) {
  const marks = validMarks(text, entities);
  const edges = [
    ...new Set([
      0,
      text.length,
      ...marks.flatMap((m) => [m.offset, m.offset + m.length]),
    ]),
  ].sort((a, b) => a - b);
  return edges.slice(0, -1).map((start, i) => ({
    start,
    text: text.slice(start, edges[i + 1]),
    marks: marks.filter(
      (m) => m.offset <= start && start < m.offset + m.length,
    ),
  }));
}
export function toggleMark(
  text: string,
  entities: Mark[],
  a: number,
  b: number,
  style: Style,
) {
  const marks = validMarks(text, entities);
  if (a < 0 || a >= b || b > text.length) return marks;
  const same = marks.find(
    (m) => m.offset === a && m.length === b - a && m.type["@type"] === style,
  );
  if (same) return marks.filter((m) => m !== same);
  // Compose whole or nested spans only; Telegram cannot represent crossing formatting.
  const conflicts = (m: Mark) =>
    m.offset < b &&
    m.offset + m.length > a &&
    (m.type["@type"] === style ||
      style === "textEntityTypeCode" ||
      m.type["@type"] === "textEntityTypeCode" ||
      (a < m.offset && b < m.offset + m.length) ||
      (m.offset < a && m.offset + m.length < b));
  return validMarks(text, [
    ...marks.filter((m) => !conflicts(m)),
    { offset: a, length: b - a, type: { "@type": style } },
  ]);
}
export function remapMarks(
  before: string,
  after: string,
  entities?: Mark[],
): Mark[] {
  const source = validMarks(before, entities);
  if (!source.length || before === after) return source;
  let a = 0,
    oldEnd = before.length,
    newEnd = after.length;
  while (a < oldEnd && a < newEnd && before[a] === after[a]) a++;
  while (oldEnd > a && newEnd > a && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const delta = newEnd - oldEnd;
  return validMarks(
    after,
    source.flatMap((m) => {
      const b = m.offset + m.length;
      if (b <= a) return [m];
      if (m.offset >= oldEnd) return [{ ...m, offset: m.offset + delta }];
      if (m.offset <= a && b >= oldEnd)
        return [{ ...m, length: m.length + delta }];
      const left = Math.min(m.offset, a),
        right = b <= oldEnd ? a : b + delta;
      return right > left ? [{ ...m, offset: left, length: right - left }] : [];
    }),
  );
}
export function quoteAt(src: Formatted, from: number, to: number) {
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    to > src.text.length ||
    to <= from ||
    to - from > 1024
  )
    return;
  const text = src.text.slice(from, to);
  if (!text.trim() || /[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/.test(text)) return;
  const entities = validMarks(src.text, src.entities)
    .filter((m) => m.type["@type"] in styles)
    .map((m) => ({
      ...m,
      offset: Math.max(m.offset, from) - from,
      length: Math.min(m.offset + m.length, to) - Math.max(m.offset, from),
    }))
    .filter((m) => m.length > 0);
  return {
    "@type": "inputTextQuote",
    position: from,
    text: { "@type": "formattedText", text, entities },
  };
}
