import { Accounts } from "./DesktopTools";
import { Send } from "lucide-react";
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
    <main className="center">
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
        <Send className="logo" size={58} />
        <h1>negrGram</h1>
        <p>Неофициальный клиент Telegram</p>
        {params ? (
          <>
            <label>Ключи приложения с my.telegram.org</label>
            <input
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
              name="hash"
              pattern="[0-9a-fA-F]{32}"
              type="password"
              placeholder="api_hash"
            />
          </>
        ) : step ? (
          <>
            <label>{step[0]}</label>
            <input
              disabled={pending}
              name="value"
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
            {pending ? "Ожидаем ответ…" : "Продолжить"}
          </button>
        )}
      </form>
      <Accounts />
    </main>
  );
}
