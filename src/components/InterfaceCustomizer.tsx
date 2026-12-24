import { SlidersHorizontal, Palette } from "lucide-react";
import { set, update, useAppStore as useApp } from "../store/useAppStore";
export function CustomizeButton() {
  return (
    <button className="custom" onClick={() => set({ modal: "style" })}>
      <Palette />
      Настроить интерфейс
      <SlidersHorizontal />
    </button>
  );
}
export default function InterfaceCustomizer() {
  const s = useApp((x) => x.settings);
  return (
    <>
      <h2>Настроить интерфейс</h2>
      {Object.entries({
        glass: ["Плотность стекла", 40, 100],
        blur: ["Размытие фона", 0, 60],
        scale: ["Масштаб", 95, 130],
        font: ["Шрифт сообщений", 14, 24],
        radius: ["Скругление", 4, 32],
      }).map(([k, [label, min, max]]) => (
        <label key={k}>
          {label} · {s[k]}
          <input
            type="range"
            min={min}
            max={max}
            value={s[k]}
            onChange={(e) => update(k, +e.target.value)}
          />
        </label>
      ))}
      {["accent", "background"].map((k) => (
        <label key={k}>
          {k === "accent" ? "Акцент" : "Градиент"}
          <input
            type="color"
            value={s[k]}
            onChange={(e) => update(k, e.target.value)}
          />
        </label>
      ))}
      <label>
        Режим производительности
        <select
          value={s.performance}
          onChange={(e) => update("performance", e.target.value)}
        >
          {["Ультра", "Баланс", "Максимум FPS"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
    </>
  );
}
