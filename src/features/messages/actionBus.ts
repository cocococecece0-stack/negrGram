import { localMessage, type MessageLabel } from "./strings";
import type { TD } from "../../store/useAppStore";
export type ActionName =
  | "getMessageAvailableReactions"
  | "addMessageReaction"
  | "removeMessageReaction"
  | "forwardMessages"
  | "setPollAnswer";
type Send = (type: string, data: TD, onError: (e: unknown) => void) => unknown;
const waits = new Map<
  string,
  {
    done: (value: TD) => void;
    fail: (error: unknown) => void;
    language?: unknown;
  }
>();
export function requestAction(
  send: Send,
  type: ActionName,
  data: TD,
  language: unknown = "ru",
): Promise<TD> {
  const mt = (k: MessageLabel) => localMessage(language, k);
  if (waits.size >= 32)
    return Promise.reject(Error(mt("Слишком много запросов")));
  return new Promise((resolve, reject) => {
    const token = crypto.randomUUID();
    const finish = () => {
      clearTimeout(timer);
      waits.delete(token);
    };
    const fail = (e: unknown) => {
      finish();
      reject(e instanceof Error ? e : new Error(String(e)));
    };
    const timer = setTimeout(
      () =>
        fail(
          mt("Telegram не подтвердил запрос. Проверьте состояние сообщения."),
        ),
      30000,
    );
    waits.set(token, {
      language,
      done: (v) => {
        finish();
        resolve(v);
      },
      fail,
    });
    try {
      send(type, { ...data, "@extra": { msgAction: token } }, fail);
    } catch (e) {
      fail(e);
    }
  });
}
export function resolveAction(v: TD) {
  const token = v["@extra"]?.msgAction;
  if (typeof token !== "string") return false;
  const w = waits.get(token);
  if (v["@type"] === "error")
    w?.fail(v.message || localMessage(w?.language, "Telegram отклонил запрос"));
  else w?.done(v);
  return true;
}
export function cancelActions() {
  for (const w of [...waits.values()])
    w.fail(localMessage(w.language, "Сеанс изменился"));
}
