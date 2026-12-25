import { useAppStore } from "../store/useAppStore";

type Translation = readonly [ru: string, uk: string, en: string];
export function localText(language: unknown, value: Translation) {
  return value[language === "uk" ? 1 : language === "en" ? 2 : 0];
}
export function useLocalText<T extends Record<string, Translation>>(
  catalog: T,
) {
  const language = useAppStore((s) => s.settings.language);
  return (key: keyof T) => localText(language, catalog[key]);
}
