import { useState, useEffect } from "react";
import { useText } from "../workspace/useText";
import {
  configure,
  td,
  update,
  useAppStore as useApp,
} from "../store/useAppStore";
import { profileActive } from "../privacy/profile";
function Switch({
  name,
  title,
  disabled = false,
}: {
  name: string;
  title: string;
  disabled?: boolean;
}) {
  const checked = useApp((s) => Boolean(s.settings[name]));
  return (
    <label>
      {title}
      <input
        type="checkbox"
        role="switch"
        checked={!disabled && checked}
        disabled={disabled}
        onChange={(e) => update(name, e.target.checked)}
      />
    </label>
  );
}
export function PrivacySettings() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const t = useText();
  const s = useApp((state) => state.settings);
  return (
    <>
      <h2>{t("pTitle")}</h2>
      <p>{t("pMeaning")}</p>
      <label>
        {t("pProfile")}
        <select
          aria-label={t("pProfile")}
          value={s.ghost ? s.ghostLevel || "GHOST" : "OFF"}
          onChange={(e) =>
            configure(
              e.target.value === "OFF"
                ? { ghost: false }
                : { ghost: true, ghostLevel: e.target.value },
            )
          }
        >
          <option value="OFF">{t("pOff")}</option>
          <option value="STEALTH">{t("pStealth")}</option>
          <option value="GHOST">{t("pGhost")}</option>
          <option value="CUSTOM">{t("pCustom")}</option>
        </select>
      </label>
      {s.ghostLevel === "CUSTOM" && (
        <>
          <Switch name="ghostMask" title={t("pMask")} />
          <Switch name="ghostQuiet" title={t("pQuiet")} />
        </>
      )}
      <label>
        {t("pExcept")}
        <input
          value={s.ghostExcept || ""}
          placeholder={t("pIds")}
          maxLength={8192}
          onChange={(e) =>
            update("ghostExcept", e.target.value.replace(/[^\d ,\-]/g, ""))
          }
        />
      </label>
      <Switch name="ghostSchedule" title={t("pSchedule")} />
      {s.ghostSchedule && (
        <>
          <label>
            {t("pBegin")}
            <input
              type="time"
              required
              value={s.ghostStart}
              onChange={(e) =>
                e.target.value && update("ghostStart", e.target.value)
              }
            />
          </label>
          <label>
            {t("pEnd")}
            <input
              type="time"
              required
              value={s.ghostEnd}
              onChange={(e) =>
                e.target.value && update("ghostEnd", e.target.value)
              }
            />
          </label>
          <p>{t("pNight")}</p>
        </>
      )}
      <p>
        {profileActive(s, now) ? t("pActive") : t("pInactive")} {t("pPer")}
      </p>
    </>
  );
}
export function ArchiveSettings() {
  const t = useText();
  const s = useApp((state) => state.settings),
    vault = useApp((state) => state.vault);
  return (
    <>
      <h2>{t("aTitle")}</h2>
      <p>
        {vault
          ? t("aUnlocked")
          : vault === false
            ? t("aLocked")
            : t("aChecking")}
      </p>
      <p>{t("aConsent")}</p>
      <Switch name="archive" title={t("aRecord")} disabled={!vault} />
      <Switch
        name="archiveAntiDelete"
        title={t("aDeleted")}
        disabled={!s.archive || !vault}
      />
      <Switch
        name="archiveAntiEdit"
        title={t("aEdit")}
        disabled={!s.archive || !vault}
      />
      <Switch
        name="archiveMedia"
        title={t("aMedia")}
        disabled={!s.archive || !vault}
      />
      <Switch name="personal" title={t("aPrivate")} />
      <label>
        {t("aExcept")}
        <input
          value={s.except || ""}
          maxLength={8192}
          placeholder={t("aIds")}
          onChange={(e) =>
            update("except", e.target.value.replace(/[^\d ,\-]/g, ""))
          }
        />
      </label>
      {(
        [
          ["archiveDays", t("aAge"), [7, 30, 90, 365]],
          ["archiveMB", t("aQuota"), [64, 256, 1024]],
        ] as const
      ).map(([key, title, opts]) => (
        <label key={key}>
          {title}
          <select
            aria-label={title}
            value={Number(s[key]) || 0}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (!n || window.confirm(t("aQuotaConfirm"))) update(key, n);
            }}
          >
            <option value={0}>{t("aUnlimited")}</option>
            {opts.map((n) => (
              <option value={n} key={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      ))}
      <p>{t("aQuotaHint")}</p>
      <button
        className="danger"
        disabled={!vault}
        onClick={() => {
          if (confirm(t("aClearConfirm"))) td("clear");
        }}
      >
        {t("aClear")}
      </button>
    </>
  );
}

export function NotificationSettings() {
  const t = useText(),
    mode = useApp((s) => s.settings.notificationMode || "system");
  return (
    <>
      <label>
        {t("pNotifLabel")}
        <select
          aria-label={t("pNotifLabel")}
          value={mode}
          onChange={(e) => update("notificationMode", e.target.value)}
        >
          <option value="system">{t("pNotifSystem")}</option>
          <option value="off">{t("pNotifOff")}</option>
          <option value="soft">{t("pNotifSoft")}</option>
        </select>
      </label>
      <p>{t("pNotifHint")}</p>
    </>
  );
}
