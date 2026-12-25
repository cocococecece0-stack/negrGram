import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import {
  ExternalLink,
  FileCheck2,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import { get, useAppStore as useApp } from "../store/useAppStore";
import { sessionOf, sameSession } from "../store/session";
import { useLocalText } from "../i18n/local";

const labels = {
  official: ["Официальные релизы", "Офіційні релізи", "Official releases"],
  note: [
    "Проверяйте новые версии только на официальной странице проекта. Автоматическая установка отключена, пока сборки не подписаны издателем.",
    "Перевіряйте нові версії лише на офіційній сторінці проєкту. Автоматичне встановлення вимкнено, поки збірки не підписано видавцем.",
    "Check for new versions only on the official project page. Automatic installation is disabled until builds are publisher-signed.",
  ],
  verify: [
    "Проверка файла обновления",
    "Перевірка файлу оновлення",
    "Verify an update file",
  ],
  instructions: [
    "Выберите скачанный установщик, затем SHA256SUMS из того же официального релиза. Проверка выполняется локально и не запускает файл.",
    "Виберіть завантажений інсталятор, потім SHA256SUMS із того самого офіційного релізу. Перевірка виконується локально й не запускає файл.",
    "Choose the downloaded installer, then SHA256SUMS from the same official release. Verification is local and does not execute the file.",
  ],
  working: ["Проверка…", "Перевірка…", "Verifying…"],
  verifyButton: ["Проверить SHA-256", "Перевірити SHA-256", "Verify SHA-256"],
  matches: [
    "Контрольная сумма совпадает",
    "Контрольна сума збігається",
    "Checksum matches",
  ],
  mismatch: [
    "Контрольная сумма не совпадает — не запускайте файл",
    "Контрольна сума не збігається — не запускайте файл",
    "Checksum mismatch — do not run the file",
  ],
  signature: [
    "Совпадение контрольной суммы проверяет целостность, но не заменяет цифровую подпись издателя.",
    "Збіг контрольної суми перевіряє цілісність, але не замінює цифровий підпис видавця.",
    "A matching checksum verifies integrity, but does not replace a publisher's digital signature.",
  ],
} as const;
type Verification = { filename: string; sha256: string; matches: boolean };
export default function UpdatesPanel() {
  const t = useLocalText(labels);
  const [version, setVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<Verification | null>(null);
  const locked = useApp((s) => s.security.locked || s.switching !== null);
  useEffect(() => {
    getVersion()
      .then((v) => setVersion(v || ""))
      .catch(() => {});
  }, []);
  async function act(command: "open_releases" | "verify_installer") {
    const state = get();
    const session = sessionOf(state.security);
    if (!session || state.security.locked || state.switching !== null || busy)
      return;
    setBusy(true);
    setMessage("");
    setResult(null);
    try {
      const value = await invoke<Verification | null>(command, { session });
      if (
        sameSession(session, sessionOf(get().security)) &&
        !get().security.locked &&
        command === "verify_installer"
      )
        setResult(value);
    } catch (error) {
      if (
        sameSession(session, sessionOf(get().security)) &&
        !get().security.locked
      )
        setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="updates-panel">
      <h2>negrGram {version}</h2>
      <p>{t("note")}</p>
      <button
        className="primary"
        disabled={locked || busy}
        onClick={() => act("open_releases")}
      >
        <ExternalLink size={18} /> {t("official")}
      </button>
      <h3>{t("verify")}</h3>
      <p>{t("instructions")}</p>
      <button disabled={locked || busy} onClick={() => act("verify_installer")}>
        <FileCheck2 size={18} /> {busy ? t("working") : t("verifyButton")}
      </button>
      {message && <p role="alert">{message}</p>}
      {result && (
        <div role="status" className="update-verification">
          {result.matches ? (
            <ShieldCheck size={20} />
          ) : (
            <AlertTriangle size={20} />
          )}
          <b>{result.matches ? t("matches") : t("mismatch")}</b>
          <p>{result.filename}</p>
          <code style={{ overflowWrap: "anywhere" }}>{result.sha256}</code>
        </div>
      )}
      <small>{t("signature")}</small>
    </section>
  );
}
