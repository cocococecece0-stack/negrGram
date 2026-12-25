import { useText } from "../workspace/useText";
import { Accounts } from "./DesktopTools";
import { AuthForm, authLabels } from "./AuthForm";
import {
  useAppStore as useApp,
  submitAuth,
  protect,
  update,
} from "../store/useAppStore";
import { useLocalText } from "../i18n/local";
import "./auth.css";

export default function AuthModal() {
  const statusText = useText();
  const interrupted = useApp((s) => s.security.interruptedLogout);
  const t = useLocalText(authLabels);
  const language = useApp((s) => s.settings.language || "ru");
  const a = useApp((s) => s.auth),
    pending = useApp((s) => s.authPending !== null);
  return (
    <main className="center login">
      <AuthForm
        auth={a}
        pending={pending}
        submitAuth={submitAuth}
        language={language}
      />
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
