import { useText } from "../workspace/useText";
import { ProxySettingsButton } from "../features/proxy/ProxySettings";
import { Accounts } from "./DesktopTools";
import { Send, LoaderCircle } from "lucide-react";
import {
  useAppStore as useApp,
  submitAuth,
  protect,
  update,
  TD,
} from "../store/useAppStore";
import { useLocalText } from "../i18n/local";
import "./auth.css";

const labels = {
  signIn: [
    "Вход в аккаунт Telegram",
    "Вхід до облікового запису Telegram",
    "Sign in to Telegram",
  ],
  phone: ["Номер телефона", "Номер телефону", "Phone number"],
  phoneExample: ["+7 900 000 00 00", "+380 00 000 00 00", "+1 555 000 0000"],
  code: ["Код подтверждения", "Код підтвердження", "Confirmation code"],
  codeHint: ["Код из Telegram", "Код із Telegram", "Code from Telegram"],
  password: ["Облачный пароль", "Хмарний пароль", "Cloud password"],
  passwordHint: ["Пароль 2FA", "Пароль 2FA", "2FA password"],
  api: [
    "Ключи приложения с my.telegram.org",
    "Ключі застосунку з my.telegram.org",
    "Application credentials from my.telegram.org",
  ],
  other: [
    "Требуется дополнительный этап входа",
    "Потрібен додатковий етап входу",
    "Additional sign-in step required",
  ],
  connecting: [
    "Подключение к TDLib…",
    "Підключення до TDLib…",
    "Connecting to TDLib…",
  ],
  pending: ["Ожидаем ответ…", "Очікуємо відповідь…", "Waiting for a response…"],
  next: ["Продолжить", "Продовжити", "Continue"],
  early: [
    "Если Telegram недоступен напрямую, настройте прокси до ввода номера.",
    "Якщо Telegram недоступний напряму, налаштуйте проксі до введення номера.",
    "If Telegram is blocked, set a proxy before entering your number.",
  ],
  queued: [
    "Прокси ожидает настройки ключей приложения.",
    "Проксі очікує налаштування ключів застосунку.",
    "Proxy queued until local app credentials are set.",
  ],
  applying: ["Применяем прокси…", "Застосовуємо проксі…", "Applying proxy…"],
  enabled: [
    "Прокси включён в настройках TDLib.",
    "Проксі ввімкнено в налаштуваннях TDLib.",
    "Proxy enabled in TDLib settings.",
  ],
  failed: [
    "Прокси не подтверждён. Откройте настройки подключения.",
    "Проксі не підтверджено. Відкрийте налаштування з’єднання.",
    "Proxy not confirmed. Open connection settings.",
  ],
  profiles: ["Локальные профили", "Локальні профілі", "Local profiles"],
  language: ["Язык", "Мова", "Language"],
} as const;
const steps: TD = {
  WaitPhoneNumber: [
    "phone",
    "phoneExample",
    "setAuthenticationPhoneNumber",
    "phone_number",
  ],
  WaitCode: ["code", "codeHint", "checkAuthenticationCode", "code"],
  WaitPassword: [
    "password",
    "passwordHint",
    "checkAuthenticationPassword",
    "password",
  ],
};
export default function AuthModal() {
  const statusText = useText();
  const interrupted = useApp((s) => s.security.interruptedLogout);
  const t = useLocalText(labels);
  const language = useApp((s) => s.settings.language || "ru");
  const stage = useApp((s) => s.proxyStage);
  const a = useApp((s) => s.auth),
    pending = useApp((s) => s.authPending !== null),
    step = steps[a],
    params = a === "WaitTdlibParameters",
    submitBlocked =
      pending || (!params && ["queued", "applying", "failed"].includes(stage));
  return (
    <main className="center login">
      <section className="panel auth auth-shell">
        <div className="auth-mark">
          <Send size={34} />
        </div>
        <h1>negrGram</h1>
        <p className="auth-subtitle">{t("signIn")}</p>
        <div className="auth-route">
          <ProxySettingsButton />
          <p role="status">{t(stage === "idle" ? "early" : stage)}</p>
        </div>
        <form
          className="auth"
          key={a}
          aria-busy={pending}
          onSubmit={(e) => {
            e.preventDefault();
            if (submitBlocked || (!params && !step)) return;
            const d = new FormData(e.currentTarget);
            if (params)
              submitAuth(a, "params", {
                id: Number(d.get("id")),
                hash: d.get("hash"),
              });
            else submitAuth(a, step[2], { [step[3]]: d.get("value") });
          }}
        >
          {params ? (
            <>
              <label htmlFor="api-id">{t("api")}</label>
              <input
                id="api-id"
                name="id"
                required
                disabled={pending}
                type="number"
                min="1"
                max="2147483647"
                placeholder="api_id"
              />
              <input
                required
                disabled={pending}
                aria-label="api_hash"
                autoComplete="off"
                name="hash"
                pattern="[0-9a-fA-F]{32}"
                type="password"
                placeholder="api_hash"
              />
            </>
          ) : step ? (
            <>
              <label htmlFor="auth-value">
                {t(step[0] as keyof typeof labels)}
              </label>
              <input
                disabled={pending}
                id="auth-value"
                name="value"
                inputMode={
                  a === "WaitCode"
                    ? "numeric"
                    : a === "WaitPhoneNumber"
                      ? "tel"
                      : "text"
                }
                autoComplete={
                  a === "WaitCode"
                    ? "one-time-code"
                    : a === "WaitPhoneNumber"
                      ? "tel"
                      : "current-password"
                }
                required
                autoFocus
                type={a === "WaitPassword" ? "password" : "text"}
                placeholder={t(step[1] as keyof typeof labels)}
              />
            </>
          ) : (
            <p>{a ? t("other") + " · " + a : t("connecting")}</p>
          )}
          {(params || step) && (
            <button type="submit" className="primary" disabled={submitBlocked}>
              {pending && <LoaderCircle className="spin" size={18} />}
              {pending ? t("pending") : t("next")}
            </button>
          )}
        </form>
      </section>
      {interrupted && (
        <section className="auth-accounts" role="alert">
          <p>{statusText("interruptedLogout")}</p>
          <button onClick={() => protect("ackLogout")}>OK</button>
        </section>
      )}
      <div className="auth-accounts">
        <p>{t("profiles")}</p>
        <Accounts />
        <label className="auth-language">
          <span>{t("language")}</span>
          <select
            value={language}
            onChange={(e) => update("language", e.target.value)}
            aria-label={t("language")}
          >
            <option value="ru">Русский</option>
            <option value="uk">Українська</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
    </main>
  );
}
