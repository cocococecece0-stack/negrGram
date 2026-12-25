import { useCallback } from "react";
import { useAppStore } from "../../store/useAppStore";
import { localMessage, type MessageLabel } from "./strings";
export function useMessageText() {
  const language = useAppStore((s) => s.settings.language);
  return useCallback(
    (key: MessageLabel) => localMessage(language, key),
    [language],
  );
}
