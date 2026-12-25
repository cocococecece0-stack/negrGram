import { useState } from "react";
import { ClipboardPaste, Check, X } from "lucide-react";
import { useLocalText } from "../../i18n/local";
import { labels, errorKey, type Label } from "./labels";
import {
  emptyDraft,
  parseProxyLink,
  proxyConfig,
  type ProxyConfig,
  type ProxyDraft,
} from "./model";
type Props = {
  busy: boolean;
  onSave: (c: ProxyConfig) => void;
  onCancel: () => void;
};
export function ProxyEditor({ busy, onSave, onCancel }: Props) {
  const t = useLocalText(labels);
  const [draft, set] = useState(emptyDraft),
    [link, setLink] = useState(""),
    [error, setError] = useState<Label | null>(null);
  const edit = (key: keyof ProxyDraft, value: string) => {
    set((d) => ({ ...d, [key]: value }));
    setError(null);
  };
  const field = (
    key: "username" | "password" | "secret" | "server" | "port",
    label: Label,
    hidden = false,
  ) => (
    <label className="proxy-field">
      <span>{t(label)}</span>
      <input
        data-testid={"proxy-" + key}
        value={draft[key]}
        type={hidden ? "password" : "text"}
        inputMode={key === "port" ? "numeric" : "text"}
        autoComplete={hidden ? "new-password" : "off"}
        autoCorrect="off"
        spellCheck={false}
        autoCapitalize="none"
        required={key === "server" || key === "port" || key === "secret"}
        dir="ltr"
        maxLength={key === "port" ? 5 : key === "secret" ? 544 : 255}
        placeholder={
          key === "server"
            ? "proxy.example.org"
            : key === "port"
              ? "443"
              : undefined
        }
        onChange={(e) => edit(key, e.target.value)}
      />
    </label>
  );
  return (
    <section
      className="proxy-editor"
      data-testid="proxy-editor"
      aria-label={t("editor")}
    >
      <div className="proxy-section-head">
        <h3>{t("editor")}</h3>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          aria-label={t("cancel")}
        >
          <X size={16} />
        </button>
      </div>
      <form
        className="proxy-link"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || !link) return;
          try {
            set(parseProxyLink(link));
            setLink("");
            setError(null);
          } catch (err) {
            setError(errorKey(err));
          }
        }}
      >
        <label className="proxy-field">
          <span>{t("paste")}</span>
          <input
            data-testid="proxy-link"
            type="password"
            placeholder="https://t.me/proxy?…"
            autoComplete="new-password"
            spellCheck={false}
            autoCapitalize="none"
            dir="ltr"
            maxLength={4096}
            disabled={busy}
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
        </label>
        <button
          type="submit"
          data-testid="proxy-import"
          disabled={busy || !link.trim()}
        >
          <ClipboardPaste size={15} />
          {t("parse")}
        </button>
      </form>
      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          try {
            const c = proxyConfig(draft);
            setError(null);
            onSave(c);
          } catch (err) {
            setError(errorKey(err));
          }
        }}
      >
        <fieldset disabled={busy}>
          <label className="proxy-field">
            <span>{t("kind")}</span>
            <select
              data-testid="proxy-type"
              value={draft.kind}
              onChange={(e) => {
                const kind =
                  e.target.value === "mtproto" ? "mtproto" : "socks5";
                set((d) => ({
                  ...d,
                  kind,
                  secret: "",
                  username: "",
                  password: "",
                }));
                setError(null);
              }}
            >
              <option value="socks5">SOCKS5</option>
              <option value="mtproto">MTProto</option>
            </select>
          </label>
          <div className="proxy-address">
            {field("server", "host")}
            {field("port", "port")}
          </div>
          {draft.kind === "socks5" ? (
            <div className="proxy-auth-fields">
              {field("username", "user")}
              {field("password", "pass", true)}
            </div>
          ) : (
            field("secret", "secret", true)
          )}
          {error && (
            <p role="alert" className="proxy-error">
              {t(error)}
            </p>
          )}
          <button
            data-testid="proxy-save"
            type="submit"
            className="primary proxy-save"
            disabled={busy}
          >
            <Check size={16} />
            {t("addUse")}
          </button>
        </fieldset>
      </form>
    </section>
  );
}
