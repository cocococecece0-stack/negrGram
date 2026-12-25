import { Send, LoaderCircle } from "lucide-react";

export const authLabels = {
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
  profiles: ["Локальные профили", "Локальні профілі", "Local profiles"],
  language: ["Язык", "Мова", "Language"],
} as const;
export type AuthAction =
  | "params"
  | "setAuthenticationPhoneNumber"
  | "checkAuthenticationCode"
  | "checkAuthenticationPassword";
export type AuthValues = Record<string, string | number>;
const steps: Record<
  string,
  [keyof typeof authLabels, keyof typeof authLabels, AuthAction, string]
> = {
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

/** Shared by the desktop client and the explicitly login-only web test. */
export function AuthForm({
  auth: a,
  pending,
  submitAuth,
  language,
  privateEntry = false,
}: {
  auth: string;
  pending: boolean;
  submitAuth: (
    expected: string,
    action: AuthAction,
    values: AuthValues,
  ) => void;
  language: string;
  privateEntry?: boolean;
}) {
  const t = (key: keyof typeof authLabels) =>
    authLabels[key][language === "uk" ? 1 : language === "en" ? 2 : 0];
  const step = steps[a],
    params = a === "WaitTdlibParameters";
  return (
    <form
      className="panel auth"
      key={a}
      method="post"
      autoComplete={privateEntry ? "off" : undefined}
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || (!params && !step)) return;
        const d = new FormData(e.currentTarget);
        if (params)
          submitAuth(a, "params", {
            id: Number(d.get("id")),
            hash: String(d.get("hash") ?? ""),
          });
        else
          submitAuth(a, step[2], { [step[3]]: String(d.get("value") ?? "") });
      }}
    >
      <div className="auth-mark">
        <Send size={34} />
      </div>
      <h1>negrGram</h1>
      <p className="auth-subtitle">{t("signIn")}</p>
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
          <label htmlFor="auth-value">{t(step[0])}</label>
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
              privateEntry
                ? "off"
                : a === "WaitCode"
                  ? "one-time-code"
                  : a === "WaitPhoneNumber"
                    ? "tel"
                    : "current-password"
            }
            required
            autoFocus
            type={a === "WaitPassword" ? "password" : "text"}
            placeholder={t(step[1])}
          />
        </>
      ) : (
        <p>{a ? t("other") + " · " + a : t("connecting")}</p>
      )}
      {(params || step) && (
        <button type="submit" className="primary" disabled={pending}>
          {pending && <LoaderCircle className="spin" size={18} />}
          {pending ? t("pending") : t("next")}
        </button>
      )}
    </form>
  );
}
