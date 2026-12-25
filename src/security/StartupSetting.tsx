import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { get, set, useAppStore } from "../store/useAppStore";
import { sameSession, sessionOf } from "../store/session";
import { useText } from "../workspace/useText";
export function StartupSetting() {
  const t = useText(),
    security = useAppStore((s) => s.security);
  const [value, show] = useState<boolean | null>(null),
    [busy, wait] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    let active = true;
    const session = sessionOf(security);
    if (session && !security.locked)
      invoke<boolean>("startup", { session, enabled: null })
        .then((v) => {
          if (active && typeof v === "boolean") show(v);
        })
        .catch((e) => {
          if (active) report(String(e));
        });
    return () => {
      active = false;
    };
  }, [security.generation, security.locked]);
  const toggle = async () => {
    const session = sessionOf(get().security);
    if (!session || value === null || busy) return;
    wait(true);
    try {
      const actual = await invoke<boolean>("startup", {
        session,
        enabled: !value,
      });
      if (
        sameSession(session, sessionOf(get().security)) &&
        !get().security.locked
      ) {
        show(actual);
        report("");
      }
    } catch (e) {
      if (sameSession(session, sessionOf(get().security)))
        set({ error: String(e) });
    } finally {
      wait(false);
    }
  };
  return (
    <section>
      <label className="security-startup">
        <input
          type="checkbox"
          checked={value === true}
          disabled={value === null || busy}
          onChange={toggle}
        />
        {t("startLogin")}
      </label>
      <p>{error || t("systemSetting")}</p>
    </section>
  );
}
