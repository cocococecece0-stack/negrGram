import type { TD } from "../../store/useAppStore";
import type { MessageLabel } from "./strings";
const names: Record<string, MessageLabel> = {
  messagePhoto: "Фотография",
  messageAnimation: "Анимация",
  messageVideo: "Видео",
  messageAudio: "Аудио",
  messageVoiceNote: "Голосовое сообщение",
  messageCall: "Звонок",
  messageSticker: "Стикер",
  messagePoll: "Опрос",
  messageVideoNote: "Видеосообщение",
  messageUnsupportedEphemeral: "Временное сообщение",
};
export function conversationPreview(
  c: TD = {},
  mt: (key: MessageLabel) => string,
) {
  // Never reinterpret user text, a poll question, a filename or a title as a translation key.
  for (const v of [
    c.text?.text,
    c.caption?.text,
    c.document?.file_name,
    c.poll?.question?.text,
    c.audio?.title,
  ])
    if (typeof v === "string" && v) return v;
  return mt(names[c["@type"]] || "Вложение");
}
