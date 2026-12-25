import { SlidersHorizontal, Palette, Image, X } from "lucide-react";
import { useRef, useState } from "react";
import {
  configure,
  get,
  set,
  update,
  useAppStore as useApp,
} from "../store/useAppStore";
import { sameSession, sessionOf } from "../store/session";
import { MAX_WALLPAPER_BYTES, themes, wallpaperUrl } from "../glass/theme";

export function CustomizeButton() {
  return (
    <button className="custom" onClick={() => set({ modal: "style" })}>
      <Palette /> Настроить интерфейс <SlidersHorizontal />
    </button>
  );
}
export default function InterfaceCustomizer() {
  const s = useApp((x) => x.settings);
  const file = useRef<HTMLInputElement>(null);
  const [hint, setHint] = useState("");
  return (
    <>
      <h2>Настроить интерфейс</h2>
      <div className="themes">
        {Object.entries(themes).map(([title, theme]) => (
          <button
            key={title}
            style={{
              background:
                "linear-gradient(145deg," +
                theme.panel +
                "," +
                theme.outgoing +
                ")",
            }}
            aria-pressed={s.theme === title}
            onClick={() =>
              configure({
                theme: title,
                accent: theme.accent,
                background: theme.background,
              })
            }
          >
            <span
              className="theme-preview"
              style={{ background: theme.incoming, borderColor: theme.accent }}
            />
            {title}
          </button>
        ))}
      </div>
      <label>
        Прозрачность панелей · {100 - s.glass}%
        <input
          type="range"
          min={0}
          max={60}
          value={100 - s.glass}
          onChange={(e) => update("glass", 100 - +e.target.value)}
        />
      </label>
      {Object.entries({
        blur: ["Размытие фона", 0, 48],
        scale: ["Масштаб", 85, 130],
        font: ["Размер шрифта", 12, 24],
      }).map(([k, [label, min, max]]) => (
        <label key={k}>
          {label} · {s[k]}
          {k === "scale" ? "%" : " px"}
          <input
            type="range"
            min={min}
            max={max}
            value={s[k]}
            onChange={(e) => update(k, +e.target.value)}
          />
        </label>
      ))}
      <label>
        Акцентный цвет
        <input
          type="color"
          value={s.accent}
          onChange={(e) => update("accent", e.target.value)}
        />
      </label>
      <div className="wallpaper-controls">
        <button onClick={() => file.current?.click()}>
          <Image size={18} /> Обои чата
        </button>
        {s.wallpaper && (
          <button title="Убрать обои" onClick={() => update("wallpaper", "")}>
            <X size={18} />
          </button>
        )}
        <input
          ref={file}
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={async (e) => {
            const selected = e.target.files?.[0];
            e.target.value = "";
            if (!selected) return;
            if (selected.size > MAX_WALLPAPER_BYTES) {
              setHint("Выберите PNG, JPEG или WebP до 3 МБ.");
              return;
            }
            const session = sessionOf(get().security);
            const reader = new FileReader();
            reader.onload = () => {
              if (
                get().switching !== null ||
                get().security.locked ||
                !sameSession(session, sessionOf(get().security))
              )
                return;
              const url = wallpaperUrl(reader.result);
              if (url) {
                update("wallpaper", url);
                setHint("");
              } else setHint("Неподдерживаемый формат изображения.");
            };
            reader.onerror = () => setHint("Не удалось открыть изображение.");
            reader.readAsDataURL(selected);
          }}
        />
      </div>
      {hint && <small role="alert">{hint}</small>}
      <label>
        Производительность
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
