import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import { Send } from "lucide-react";
import { useAppStore as useApp, td, TD } from "../store/useAppStore";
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
    step = steps[a],
    params = a === "WaitTdlibParameters";
  useEffect(() => {
    if (params)
      invoke<boolean>("configured").then((ok) => {
        if (ok) td("params");
      });
  }, [params]);
  return (
    <main className="center">
      <form
        className="panel auth"
        key={a}
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          if (params)
            td("params", { id: Number(d.get("id")), hash: d.get("hash") });
          else td(step[2], { [step[3]]: d.get("value") });
        }}
      >
        <Send className="logo" size={58} />
        <h1>negrGram</h1>
        <p>Неофициальный клиент Telegram</p>
        {params ? (
          <>
            <label>Ключи приложения с my.telegram.org</label>
            <input name="id" required type="number" placeholder="api_id" />
            <input
              required
              name="hash"
              type="password"
              placeholder="api_hash"
            />
          </>
        ) : step ? (
          <>
            <label>{step[0]}</label>
            <input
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
        {(params || step) && <button className="primary">Продолжить</button>}
      </form>
    </main>
  );
}
