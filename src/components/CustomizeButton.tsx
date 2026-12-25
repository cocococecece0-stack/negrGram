import { Palette, SlidersHorizontal } from "lucide-react";
import { set } from "../store/useAppStore";
import { useLocalText } from "../i18n/local";

const labels = {
  title: [
    "Настроить интерфейс",
    "Налаштувати інтерфейс",
    "Customize appearance",
  ],
} as const;
export function CustomizeButton() {
  const t = useLocalText(labels);
  return (
    <button className="custom" onClick={() => set({ modal: "style" })}>
      <Palette /> {t("title")} <SlidersHorizontal />
    </button>
  );
}
