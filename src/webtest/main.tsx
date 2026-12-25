import { createRoot } from "react-dom/client";
import { useSyncExternalStore } from "react";
import { Check, ShieldCheck } from "lucide-react";
import { AuthForm } from "../components/AuthForm";
import { consumeFragment, localTransport } from "./transport";
import { LoginController } from "./controller";
import "../index.css";
import "./webtest.css";

const boot = (): LoginController | null => {
  const key = consumeFragment(window.location, window.history);
  try {
    return new LoginController(localTransport(new URL(location.href), key));
  } catch {
    return null;
  }
};
const client = boot();

function Unavailable() {
  return (
    <main className="center webtest-status" data-testid="webtest-unavailable">
      <h1>Нет связи с локальным TDLib</h1>
      <p>
        Открой исходную ссылку из локального запуска. Без неё вход недоступен.
        Не пересылай эту ссылку или коды из Telegram.
      </p>
    </main>
  );
}
function Login({ client }: { client: LoginController }) {
  const v = useSyncExternalStore(client.subscribe, client.read);
  if (v.phase === "unavailable") return <Unavailable />;
  if (v.phase === "ready")
    return (
      <main className="center webtest-status" data-testid="webtest-ready">
        <span className="webtest-success">
          <Check aria-hidden="true" />
        </span>
        <h1>Вход подтверждён</h1>
        <p>
          TDLib подтвердил авторизацию. Клиент не запрашивал список чатов,
          сообщения или профиль. На этом проверка закончена.
        </p>
      </main>
    );
  return (
    <main className="center login">
      <AuthForm
        auth={v.auth}
        pending={v.pending}
        submitAuth={client.submit}
        language="ru"
        privateEntry
      />
      {v.error && (
        <p role="alert" className="webtest-error">
          TDLib не принял запрос. Проверь данные на текущем шаге входа.
        </p>
      )}
    </main>
  );
}

function BrowserTest() {
  return (
    <>
      <div className="webtest-banner" data-testid="webtest-banner">
        <ShieldCheck size={18} aria-hidden="true" />
        <div>
          <b>Локальная проверка входа</b>
          <p>negrGram · Реальный TDLib · Только авторизация</p>
        </div>
      </div>
      {client ? <Login client={client} /> : <Unavailable />}
      <p className="webtest-note">
        Доступ к перепискам отключён. Трей, PIN, архив и переключение профилей
        проверяются только в настольном приложении.
      </p>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<BrowserTest />);
if (client) {
  window.addEventListener("pagehide", () => client.stop(), { once: true });
  void client.start();
}
