import { Accounts } from "./DesktopTools";
import { Send, LoaderCircle } from "lucide-react";
import { useAppStore as useApp, submitAuth, TD } from "../store/useAppStore";
const steps: TD = {
  WaitPhoneNumber: [
    "Номер телефона",
    "+7 900 000 00 00",
    "setAuthenticationPhoneNumber",
    "phone_number",
  ],
  WaitCode: [
    "Код подтверждения",
    "Код из Telegram",
    "checkAuthenticationCode",
    "code",
  ],
  WaitPassword: [
    "Облачный пароль",
    "Пароль 2FA",
    "checkAuthenticationPassword",
    "password",
  ],
};
export default function AuthModal() {
  const a = useApp((s) => s.auth),
    pending = useApp((s) => s.authPending !== null),
    step = steps[a],
    params = a === "WaitTdlibParameters";
  return (
    <main className="center login">
      <form
        className="panel auth"
        key={a}
        aria-busy={pending}
        onSubmit={(e) => {
          e.preventDefault();
          if (pending || (!params && !step)) return;
          const d = new FormData(e.currentTarget);
          if (params)
            submitAuth(a, "params", {
              id: Number(d.get("id")),
              hash: d.get("hash"),
            });
          else submitAuth(a, step[2], { [step[3]]: d.get("value") });
        }}
      >
        <div className="auth-mark">
          <Send size={34} />
        </div>
        <h1>negrGram</h1>
        <p className="auth-subtitle">Вход в аккаунт Telegram</p>
        {params ? (
          <>
            <label htmlFor="api-id">Ключи приложения с my.telegram.org</label>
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
            <label htmlFor="auth-value">{step[0]}</label>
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
              placeholder={step[1]}
            />
          </>
        ) : (
          <p>
            {a
              ? "Требуется дополнительный этап входа · " + a
              : "Подключение к TDLib…"}
          </p>
        )}
        {(params || step) && (
          <button type="submit" className="primary" disabled={pending}>
            {pending && <LoaderCircle className="spin" size={18} />}
            {pending ? "Ожидаем ответ…" : "Продолжить"}
          </button>
        )}
      </form>
      <div className="auth-accounts">
        <p>Локальные профили</p>
        <Accounts />
      </div>
    </main>
  );
}
