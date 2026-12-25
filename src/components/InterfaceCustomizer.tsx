import { studioText, type StudioKey } from "../glass/strings";
import { Image as Picture, X, Check, Download, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  configure,
  get,
  set,
  update,
  useAppStore as useApp,
} from "../store/useAppStore";
import { sameSession, sessionOf, type Session } from "../store/session";
import { MAX_WALLPAPER_BYTES, wallpaperUrl } from "../glass/theme";
import {
  themes,
  studioPresets,
  legacyPresets,
  performanceLevels,
  qualityOf,
  type ThemeName,
} from "../glass/palette";
import {
  ThemeFileError,
  exportTheme,
  importTheme,
  MAX_THEME_BYTES,
  numericRules,
} from "../glass/portable";
import { walls } from "../glass/wallpapers";
import "../glass/studio.css";

const still = (session: Session | null) =>
  get().switching === null &&
  !get().security.locked &&
  sameSession(session, sessionOf(get().security));
const tabs = ["paletteTab", "glassTab", "sizesTab", "filesTab"] as const;
type Tab = (typeof tabs)[number];
type SliderKey = keyof typeof numericRules;
function Slider({
  name,
  label,
  unit = "",
  inverse = false,
  disabled = false,
}: {
  name: SliderKey;
  label: string;
  unit?: string;
  inverse?: boolean;
  disabled?: boolean;
}) {
  const raw = useApp((x) => x.settings[name]);
  const [lo, hi, def] = numericRules[name],
    v = typeof raw === "number" ? raw : def;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<Session | null>(null);
  function flush() {
    clearTimeout(timer.current);
    if (pending.current && still(pending.current)) {
      pending.current = null;
      configure({});
    }
    pending.current = null;
  }
  useEffect(() => flush, []);
  return (
    <label className="studio-slider">
      <span>{label}</span>
      <output>
        {inverse ? 100 - v : v}
        {unit}
      </output>
      <input
        aria-label={label}
        disabled={disabled}
        type="range"
        min={inverse ? 100 - hi : lo}
        max={inverse ? 100 - lo : hi}
        value={inverse ? 100 - v : v}
        onChange={(e) => {
          const val = +e.target.value;
          pending.current = sessionOf(get().security);
          set({
            settings: { ...get().settings, [name]: inverse ? 100 - val : val },
          });
          clearTimeout(timer.current);
          timer.current = setTimeout(flush, 350);
        }}
        onBlur={flush}
        onPointerUp={flush}
      />
    </label>
  );
}
const colors: Record<
  string,
  [StudioKey, "accent" | "background" | "panel" | "incoming" | "outgoing"]
> = {
  accent: ["accent", "accent"],
  background: ["background", "background"],
  panelTint: ["glassTab", "panel"],
  incomingColor: ["incoming", "incoming"],
  outgoingColor: ["outgoing", "outgoing"],
};
export default function InterfaceCustomizer() {
  const s = useApp((x) => x.settings),
    wallFile = useRef<HTMLInputElement>(null),
    themeFile = useRef<HTMLInputElement>(null);
  const t = (k: StudioKey) => studioText(s.language, k);
  const [hint, setHint] = useState<StudioKey | null>(null),
    [tab, setTab] = useState<Tab>("paletteTab"),
    [engine, setEngine] = useState(
      document.documentElement.dataset.glassRenderer,
    );
  useEffect(() => {
    const root = document.documentElement,
      observer = new MutationObserver(() =>
        setEngine(root.dataset.glassRenderer),
      );
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-glass-renderer"],
    });
    return () => observer.disconnect();
  }, []);
  const current = Object.hasOwn(themes, s.theme)
      ? (s.theme as ThemeName)
      : "Night",
    p = themes[current];
  const select = (name: ThemeName) => {
    const t = themes[name];
    configure({
      theme: name,
      accent: t.accent,
      background: t.background,
      panelTint: "",
      incomingColor: "",
      outgoingColor: "",
    });
  };
  const quality = qualityOf(s.performance);
  const flat = quality === "potato" || quality === "performance";
  async function wallpaper(file?: File) {
    if (!file) return;
    const session = sessionOf(get().security);
    if (
      file.size > MAX_WALLPAPER_BYTES ||
      !["image/png", "image/jpeg", "image/webp"].includes(file.type)
    ) {
      setHint("pickRaster");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!still(session)) return;
      const url = wallpaperUrl(reader.result);
      try {
        if (!url) throw Error();
        update("wallpaper", url);
        setHint(null);
      } catch {
        setHint("badRaster");
      }
    };
    reader.onerror = () => {
      if (still(session)) setHint("readImage");
    };
    reader.readAsDataURL(file);
  }
  async function readTheme(file?: File) {
    if (!file) return;
    const session = sessionOf(get().security);
    try {
      if (file.size > MAX_THEME_BYTES) throw new ThemeFileError("tooLarge");
      const patch = importTheme(await file.text());
      if (still(session)) {
        configure(patch);
        setHint("applied");
      }
    } catch (e) {
      if (still(session))
        setHint(
          e instanceof SyntaxError
            ? "json"
            : e instanceof ThemeFileError
              ? e.key
              : "readError",
        );
    }
  }
  async function saveTheme() {
    const session = sessionOf(get().security);
    if (!still(session)) return;
    try {
      const done = await invoke<boolean | null>("transfer", {
        session,
        op: "themeExport",
        data: exportTheme(get().settings),
      });
      if (done && still(session)) setHint("saved");
    } catch {
      if (still(session)) setHint("saveError");
    }
  }
  return (
    <>
      <div className="studio-heading">
        <small>negrGram Studio</small>
        <h2>{t("custom")}</h2>
      </div>
      <div role="tablist" aria-label={t("tabList")} className="studio-tabs">
        {tabs.map((item, i) => (
          <button
            type="button"
            key={item}
            id={"studio-tab-" + i}
            aria-controls="studio-content"
            role="tab"
            tabIndex={tab === item ? 0 : -1}
            aria-selected={tab === item}
            onKeyDown={(e) => {
              const n =
                e.key === "ArrowRight"
                  ? (i + 1) % tabs.length
                  : e.key === "ArrowLeft"
                    ? (i + tabs.length - 1) % tabs.length
                    : e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? tabs.length - 1
                        : -1;
              if (n >= 0) {
                e.preventDefault();
                setTab(tabs[n]);
                document.getElementById("studio-tab-" + n)?.focus();
              }
            }}
            onClick={() => {
              setTab(item);
              setHint(null);
            }}
          >
            {t(item)}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="studio-content"
        aria-labelledby={"studio-tab-" + tabs.indexOf(tab)}
        className="studio-content"
      >
        {tab === "paletteTab" && (
          <>
            <div className="studio-presets">
              {(
                Object.entries(studioPresets) as [
                  keyof typeof studioPresets,
                  typeof p,
                ][]
              ).map(([name, t]) => (
                <button
                  key={name}
                  aria-pressed={current === name}
                  onClick={() => select(name)}
                >
                  <span
                    className="studio-sample"
                    style={{ background: t.background, borderColor: t.panel }}
                  >
                    <i style={{ background: t.incoming }} />
                    <i style={{ background: t.outgoing }} />
                    {current === name && <Check size={14} color={t.accent} />}
                  </span>
                  <span>{name}</span>
                </button>
              ))}
            </div>
            <div className="studio-classics" aria-label={t("legacy")}>
              {(Object.keys(legacyPresets) as ThemeName[]).map((name) => (
                <button
                  key={name}
                  aria-pressed={current === name}
                  onClick={() => select(name)}
                >
                  <i style={{ background: themes[name].accent }} />
                  {name}
                </button>
              ))}
            </div>
            <div aria-label={t("builtins")} className="studio-walls">
              {Object.entries(walls).map(([key, w]) => (
                <button
                  key={key}
                  aria-pressed={
                    !s.wallpaper && (s.wallPreset || "plain") === key
                  }
                  onClick={() => configure({ wallpaper: "", wallPreset: key })}
                >
                  <i
                    style={
                      w.url
                        ? { backgroundImage: 'url("' + w.url + '")' }
                        : { background: p.background }
                    }
                  />
                  {t(w.labelKey)}
                </button>
              ))}
            </div>
            <div className="wallpaper-controls">
              <button onClick={() => wallFile.current?.click()}>
                <Picture size={16} /> {t("chatWall")}
              </button>
              {s.wallpaper && (
                <button
                  title={t("removeWall")}
                  onClick={() => update("wallpaper", "")}
                >
                  <X size={16} />
                </button>
              )}
              <span className="studio-note">{t("localWall")}</span>
              <input
                hidden
                ref={wallFile}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void wallpaper(f);
                }}
              />
            </div>
            <label>
              {t("quality")}
              <select
                aria-label={t("quality")}
                value={
                  performanceLevels[
                    ["ultra", "balanced", "performance", "potato"].indexOf(
                      quality,
                    )
                  ]
                }
                onChange={(e) => update("performance", e.target.value)}
              >
                {performanceLevels.map((v, i) => (
                  <option key={v} value={v}>
                    {["ULTRA", "BALANCED", "PERFORMANCE", t("potato")][i]}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {tab === "glassTab" && (
          <>
            <p className="studio-note">
              {flat
                ? t("flatMode")
                : engine === "webgl"
                  ? t("webgl")
                  : t("frosted")}
            </p>
            <Slider
              disabled={flat}
              name="glass"
              label={t("transparency")}
              inverse
              unit="%"
            />
            <Slider disabled={flat} name="blur" label={t("blur")} unit=" px" />
            <Slider
              disabled={flat}
              name="optics"
              label={t("optics")}
              unit="%"
            />
            <Slider
              disabled={quality !== "ultra" || engine !== "webgl"}
              name="fringe"
              label={t("fringe")}
              unit="%"
            />
            <Slider
              disabled={quality === "potato"}
              name="wallBlur"
              label={t("wallBlur")}
              unit=" px"
            />
            <div className="studio-colors">
              {Object.entries(colors).map(([k, [label, fallback]]) => (
                <label key={k}>
                  {t(label)}
                  <input
                    type="color"
                    value={s[k] || p[fallback]}
                    onChange={(e) => update(k, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </>
        )}
        {tab === "sizesTab" && (
          <>
            <label>
              {t("fontFamily")}
              <select
                value={s.typeface || "system"}
                onChange={(e) => update("typeface", e.target.value)}
              >
                <option value="system">{t("system")}</option>
                <option value="humanist">{t("humanist")}</option>
                <option value="mono">{t("mono")}</option>
              </select>
            </label>
            <label>
              {t("iconStyle")}
              <select
                value={s.iconStyle || "regular"}
                onChange={(e) => update("iconStyle", e.target.value)}
              >
                <option value="fine">{t("fine")}</option>
                <option value="regular">{t("regular")}</option>
                <option value="bold">{t("bold")}</option>
              </select>
            </label>
            <Slider name="scale" label={t("scale")} unit="%" />
            <Slider name="font" label={t("fontSize")} unit=" px" />
            <Slider name="radius" label={t("radius")} unit=" px" />
            <Slider name="messageGap" label={t("messageGap")} unit=" px" />
            <Slider name="avatarSize" label={t("avatars")} unit=" px" />
            <Slider name="rowHeight" label={t("rows")} unit=" px" />
            <Slider name="motion" label={t("motion")} unit="%" />
          </>
        )}
        {tab === "filesTab" && (
          <section className="studio-files">
            <h3>{t("transfer")}</h3>
            <p>{t("privacy")}</p>
            <div>
              <button onClick={() => themeFile.current?.click()}>
                <Upload size={16} />
                {t("open")}
              </button>
              <button onClick={() => void saveTheme()}>
                <Download size={16} />
                {t("saveAs")}
              </button>
            </div>
            <input
              hidden
              ref={themeFile}
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void readTheme(f);
              }}
            />
          </section>
        )}
        {hint && (
          <small role="status" className="studio-hint">
            {t(hint)}
          </small>
        )}
      </div>
    </>
  );
}
