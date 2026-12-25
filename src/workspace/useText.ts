import { useAppStore } from "../store/useAppStore";
import { tr, type TextKey } from "./locale";
export function useText() {
  const language = useAppStore((s) => s.settings.language);
  return (key: TextKey) => tr(language, key);
}
