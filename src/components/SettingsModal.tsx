import { SecuritySettings } from "./DesktopTools";
import { td, update, useAppStore as useApp } from "../store/useAppStore";
export default function SettingsModal() {
  const vault = useApp((x) => x.vault);
  const s = useApp((x) => x.settings);
  const toggle = (k: string, label: string) => (
    <label key={k}>
      {label}
      <input
        role="switch"
        disabled={k === "archive" && !vault}
        type="checkbox"
        checked={k === "archive" ? !!vault && s[k] : s[k]}
        onChange={() => update(k, !s[k])}
      />
    </label>
  );
  return (
    <>
      <h2>Призрак</h2>
      {Object.entries({
        ghost: "Включить режим",
        unread: "Не отмечать прочитанным",
        onReply: "Отмечать после ответа",
        typing: "Скрывать набор и запись",
        freeze: "Не отправлять статус онлайн",
        stories: "Скрывать просмотр историй",
        silent: "Скрывать прослушивание",
      }).map(([k, l]) => toggle(k, l))}
      <h2>Удалённые сообщения</h2>
      <p>
        {vault
          ? "Защищено · AES-256-GCM · ключ в системном хранилище"
          : vault === false
            ? "Архив заблокирован. Проверьте хранилище ключей и перезапустите клиент."
            : "Проверка шифрования…"}
      </p>
      {toggle("archive", "Сохранять сообщения и правки")}
      {toggle("personal", "Только личные чаты")}
      <input
        className="w-full"
        placeholder="Исключения (ID чатов через запятую)"
        value={s.except}
        onChange={(e) => update("except", e.target.value)}
      />
      <button
        className="danger"
        onClick={() => {
          if (
            confirm(
              "Удалить все локальные копии сообщений и историю правок из SQLite?",
            )
          )
            td("clear");
        }}
      >
        Очистить локальный архив удалённых
      </button>
      <SecuritySettings />
    </>
  );
}
