import { useMessageText } from "./useMessageText";
import { useState, type ReactNode } from "react";
import { textRuns, type Formatted } from "./text";
export function RichText({ value }: { value: Formatted }) {
  const mt = useMessageText();
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  return (
    <span className="message-rich-text">
      {textRuns(value).map((run) => {
        let node: ReactNode = run.text;
        for (const m of run.marks) {
          switch (m.type["@type"]) {
            case "textEntityTypeBold":
              node = <b>{node}</b>;
              break;
            case "textEntityTypeItalic":
              node = <i>{node}</i>;
              break;
            case "textEntityTypeUnderline":
              node = <u>{node}</u>;
              break;
            case "textEntityTypeStrikethrough":
              node = <s>{node}</s>;
              break;
            case "textEntityTypeCode":
            case "textEntityTypePre":
            case "textEntityTypePreCode":
              node = <code>{node}</code>;
              break;
            case "textEntityTypeBlockQuote":
            case "textEntityTypeExpandableBlockQuote":
              node = <span className="quoted-style">{node}</span>;
              break;
            case "textEntityTypeTextUrl":
              node = (
                <span className="message-link" title={String(m.type.url || "")}>
                  {node}
                </span>
              );
              break;
          }
        }
        const hidden = run.marks.find(
          (m) => m.type["@type"] === "textEntityTypeSpoiler",
        );
        if (hidden) {
          const k =
            hidden.offset +
            ":" +
            value.text.slice(hidden.offset, hidden.offset + hidden.length);
          if (!revealed.has(k))
            return (
              <button
                key={run.start}
                className="msg-spoiler"
                title={mt("Показать спойлер")}
                aria-label={mt("Показать спойлер")}
                onClick={() => setRevealed(new Set([...revealed, k]))}
              >
                <span aria-hidden="true">{run.text.replace(/\S/g, "•")}</span>
              </button>
            );
        }
        return <span key={run.start}>{node}</span>;
      })}
    </span>
  );
}
