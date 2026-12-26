import { useEffect, useState, useRef } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import {
  ExternalLink,
  Download,
  RefreshCw,
  FileCheck2,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import { get, useAppStore as useApp } from "../store/useAppStore";
import { sessionOf, sameSession } from "../store/session";
import { useLocalText } from "../i18n/local";

const labels = {
  check: ["Проверить обновление", "Перевірити оновлення", "Check for updates"],
  install: ["Обновить", "Оновити", "Update"],
  cancelled: [
    "Установка отменена.",
    "Встановлення скасовано.",
    "Installation cancelled.",
  ],
  current: [
    "Установлена последняя доступная версия.",
    "Встановлено останню доступну версію.",
    "You're up to date.",
  ],
  available: ["Доступно обновление", "Доступне оновлення", "Update available"],
  downloading: [
    "Загрузка и проверка SHA-256…",
    "Завантаження та перевірка SHA-256…",
    "Downloading and verifying SHA-256…",
  ],
  opened: [
    "Проверенный файл обновления готов. Следуйте инструкциям ОС.",
    "Перевірений файл оновлення готовий. Дотримуйтеся вказівок ОС.",
    "Verified update file is ready. Follow the OS instructions.",
  ],
  official: ["Официальные релизы", "Офіційні релізи", "Official releases"],
  note: [
    "Проверяйте обновления прямо здесь. Клиент загрузит файл из официального релиза, проверит SHA-256 и запросит подтверждение перед открытием установщика. Сборки пока не подписаны издателем.",
    "Перевіряйте оновлення прямо тут. Клієнт завантажить файл з офіційного релізу, перевірить SHA-256 і запитає підтвердження перед відкриттям інсталятора. Збірки поки не підписані видавцем.",
    "Check for updates here. The client downloads from the official release, verifies SHA-256 and requests confirmation before opening the installer. Builds are not publisher-signed yet.",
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
type Update = { tag: string; filename: string; size: number };
type Verification = { filename: string; sha256: string; matches: boolean };
export default function UpdatesPanel() {
  const t = useLocalText(labels);
  const [version, setVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false),
    [verifying, setVerifying] = useState(false);
  const gate = useRef(false);
  const [message, setMessage] = useState("");
  const [available, setAvailable] = useState<Update | null>(null);
  const [downloading, setDownloading] = useState(false);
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
    if (
      !session ||
      state.security.locked ||
      state.switching !== null ||
      gate.current
    )
      return;
    gate.current = true;
    setBusy(true);
    setVerifying(command === "verify_installer");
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
      gate.current = false;
      setBusy(false);
      setVerifying(false);
    }
  }
  async function updateApp(install = false) {
    const session = sessionOf(get().security);
    if (!session || locked || gate.current) return;
    gate.current = true;
    setBusy(true);
    setMessage("");
    setResult(null);
    setDownloading(install);
    setChecking(!install);
    try {
      if (install && available) {
        const verified = await invoke<Verification | null>("download_update", {
          session,
          tag: available.tag,
        });
        if (
          sameSession(session, sessionOf(get().security)) &&
          !get().security.locked
        ) {
          if (verified) {
            setResult(verified);
            setMessage(t("opened"));
          } else setMessage(t("cancelled"));
        }
      } else {
        const update = await invoke<Update | null>("check_update", { session });
        if (
          sameSession(session, sessionOf(get().security)) &&
          !get().security.locked
        ) {
          setAvailable(update);
          setMessage(update ? t("available") + " " + update.tag : t("current"));
        }
      }
    } catch (e) {
      if (
        sameSession(session, sessionOf(get().security)) &&
        !get().security.locked
      )
        setMessage(String(e));
    } finally {
      gate.current = false;
      setBusy(false);
      setDownloading(false);
      setChecking(false);
    }
  }
  return (
    <section className="updates-panel">
      <h2>negrGram {version}</h2>
      <p>{t("note")}</p>
      <div className="update-actions">
        {available ? (
          <>
            <button
              className="primary"
              disabled={locked || busy}
              onClick={() => void updateApp(true)}
            >
              <Download size={18} />
              {downloading ? t("downloading") : t("install")} · {available.tag}{" "}
              ({Math.ceil(available.size / 1048576)} MB)
            </button>
            <button
              title={t("check")}
              aria-label={t("check")}
              disabled={locked || busy}
              onClick={() => void updateApp(false)}
            >
              <RefreshCw size={18} />
            </button>
          </>
        ) : (
          <button
            className="primary"
            disabled={locked || busy}
            onClick={() => void updateApp(false)}
          >
            <RefreshCw size={18} />
            {checking ? t("working") : t("check")}
          </button>
        )}
      </div>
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
        <FileCheck2 size={18} /> {verifying ? t("working") : t("verifyButton")}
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
