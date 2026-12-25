import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Cable, Check, Plus, Radio, RotateCw, Trash2, X } from "lucide-react";
import { useAppStore, td } from "../../store/useAppStore";
import { useLocalText } from "../../i18n/local";
import { ProxyEditor } from "./ProxyEditor";
import { labels, errorKey, type Label } from "./labels";
import type { ProxyEntry } from "./model";
import { proxyRequest, type Request } from "./transport";
import "./proxy.css";

export function ProxySettingsButton() {
  const t = useLocalText(labels),
    [open, setOpen] = useState(false);
  const session = useAppStore(
    (s) => String(s.security.slot) + ":" + String(s.security.generation),
  );
  return (
    <>
      <button
        className="proxy-open"
        type="button"
        data-testid="proxy-settings"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Cable size={16} />
        {t("open")}
      </button>
      {open &&
        createPortal(
          <ProxyDialog key={session} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}
function ProxyDialog({ close }: { close: () => void }) {
  const t = useLocalText(labels),
    dialog = useRef<HTMLDialogElement>(null),
    live = useRef(true),
    inFlight = useRef(false),
    listRevision = useRef(0);
  const slot = useAppStore((s) => s.security.slot),
    auth = useAppStore((s) => s.auth),
    stage = useAppStore((s) => s.proxyStage);
  const closing = ["LoggingOut", "Closing", "Closed"].includes(auth);
  const ready =
    !!auth &&
    !["WaitTdlibParameters", "LoggingOut", "Closing", "Closed"].includes(auth);
  const [entries, setEntries] = useState<ProxyEntry[] | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<Label | null>(null);
  const [edit, setEdit] = useState(!ready),
    [remove, setRemove] = useState<number | null>(null);
  const [pings, setPings] = useState<Record<number, number>>({});
  const [listing, setListing] = useState(false);
  const queued = stage === "queued",
    applying = stage === "applying";
  const enabled = entries?.find((x) => x.enabled);
  useEffect(() => {
    live.current = true;
    const el = dialog.current,
      focused = document.activeElement;
    el?.showModal();
    return () => {
      live.current = false;
      ++listRevision.current;
      el?.close();
      if (focused instanceof HTMLElement && focused.isConnected)
        focused.focus();
    };
  }, []);
  // Loading a saved list is informational, never a prerequisite to adding a
  // proxy. Drop older list snapshots as soon as a route mutation starts.
  const refresh = async () => {
    const revision = ++listRevision.current;
    setListing(true);
    try {
      const { proxies = [] } = await proxyRequest(td, { op: "list" });
      if (live.current && revision === listRevision.current) {
        setEntries(proxies);
        if (proxies.length === 0) setEdit(true);
      }
    } catch (e) {
      if (live.current && revision === listRevision.current)
        setError(errorKey(e));
    } finally {
      if (live.current && revision === listRevision.current) setListing(false);
    }
  };
  const execute = async (op: Request) => {
    if (closing || !live.current || inFlight.current) return;
    inFlight.current = true;
    ++listRevision.current;
    setListing(false);
    setBusy(true);
    setError(null);
    setRemove(null);
    try {
      const r = await proxyRequest(td, op);
      if (!live.current) return;
      if (op.op === "ping") {
        if (r.latencyMs !== undefined)
          setPings((prev) => ({ ...prev, [op.id]: r.latencyMs! }));
      } else {
        setEntries(null);
        setPings({});
        setEdit(op.op === "cancel");
        if (!r.queued && op.op !== "cancel") void refresh();
      }
    } catch (e) {
      if (live.current) {
        setError(errorKey(e));
        if (op.op === "ping")
          setPings((p) => {
            const c = { ...p };
            delete c[op.id];
            return c;
          });
      }
    } finally {
      inFlight.current = false;
      if (live.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (ready && !queued && !applying && !inFlight.current) void refresh();
  }, [ready, stage]);
  return (
    <dialog
      ref={dialog}
      data-testid="proxy-dialog"
      aria-labelledby="proxy-title"
      className="proxy-dialog"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.stopPropagation();
      }}
    >
      <div className="proxy-header">
        <div className="proxy-emblem">
          <Cable size={21} />
        </div>
        <div>
          <h2 id="proxy-title">{t("title")}</h2>
          <p>
            {t("account")} {slot} · Telegram
          </p>
        </div>
        <button
          className="proxy-dismiss"
          type="button"
          onClick={close}
          aria-label={t("close")}
        >
          <X size={18} />
        </button>
      </div>
      <div className="proxy-body">
        {entries !== null && !queued && !applying && (
          <div className="proxy-route">
            <Radio size={17} />
            <div>
              <small>{t("route")}</small>
              <strong>
                {enabled ? t("via") + " · " + enabled.server : t("direct")}
              </strong>
            </div>
          </div>
        )}
        {!ready && !closing && !queued && !applying && (
          <p className="proxy-hint">{t("early")}</p>
        )}
        {closing ? (
          <p role="status">{t("no_longer_current")}</p>
        ) : (
          <>
            {(queued || applying) && (
              <div className="proxy-hint">
                <p role="status">{t(queued ? "staged" : "applying")}</p>
                {queued && (
                  <button
                    type="button"
                    data-testid="proxy-cancel-stage"
                    disabled={busy}
                    onClick={() => void execute({ op: "cancel" })}
                  >
                    {t("cancel")}
                  </button>
                )}
                <button type="button" onClick={close}>
                  {t("back")}
                </button>
              </div>
            )}
            {stage === "failed" && (
              <div className="proxy-error" role="alert">
                <p>{t("route_failed")}</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void execute({ op: "disable" })}
                >
                  {t("choose_direct")}
                </button>
              </div>
            )}
            {ready && (
              <div className="proxy-section-head">
                <h3>{t("known")}</h3>
                <button
                  type="button"
                  aria-label={t("refresh")}
                  title={t("refresh")}
                  disabled={busy || listing || queued || applying}
                  onClick={() => void refresh()}
                >
                  <RotateCw size={15} />
                </button>
              </div>
            )}
            {entries?.map((p) => (
              <section
                className="proxy-row"
                data-testid={"proxy-row-" + p.id}
                key={p.id}
              >
                <div className="proxy-endpoint">
                  <strong dir="ltr">
                    {p.server.includes(":") && !p.server.startsWith("[")
                      ? "[" + p.server + "]"
                      : p.server}
                    :{p.port}
                  </strong>
                  <small>
                    {p.kind === "mtproto" ? "MTProto" : p.kind.toUpperCase()}
                    {p.enabled && (
                      <span className="proxy-enabled">
                        <Check size={12} />
                        {t("chosen")}
                      </span>
                    )}
                    {pings[p.id] !== undefined && (
                      <span data-testid="proxy-latency" role="status">
                        {pings[p.id]} {t("ms")}
                      </span>
                    )}
                  </small>
                </div>
                <div className="proxy-actions">
                  <button
                    data-testid="proxy-toggle"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void execute(
                        p.enabled
                          ? { op: "disable" }
                          : { op: "enable", id: p.id },
                      )
                    }
                  >
                    {t(p.enabled ? "disable" : "enable")}
                  </button>
                  <button
                    data-testid="proxy-test"
                    type="button"
                    disabled={busy}
                    aria-label={t("ping")}
                    title={t("ping")}
                    onClick={() => void execute({ op: "ping", id: p.id })}
                  >
                    <Radio size={16} />
                  </button>
                  <button
                    data-testid="proxy-remove"
                    type="button"
                    disabled={busy}
                    aria-label={t("remove")}
                    title={t("remove")}
                    onClick={() => setRemove(p.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                {remove === p.id && (
                  <div className="proxy-confirm">
                    <p>
                      {t("confirm")} {p.enabled && t("warningActive")}
                    </p>
                    <button type="button" onClick={() => setRemove(null)}>
                      {t("cancel")}
                    </button>
                    <button
                      type="button"
                      data-testid="proxy-confirm-remove"
                      onClick={() => void execute({ op: "remove", id: p.id })}
                    >
                      {t("remove")}
                    </button>
                  </div>
                )}
              </section>
            ))}
            {busy && (
              <p className="proxy-status" role="status">
                {t("loading")}
              </p>
            )}
            {error && (
              <p className="proxy-error" role="alert">
                {t(error)}
              </p>
            )}
            {!queued &&
              !applying &&
              (edit ? (
                <ProxyEditor
                  busy={busy}
                  onCancel={() => {
                    setEdit(false);
                    setError(null);
                  }}
                  onSave={(c) => void execute({ op: "add", ...c })}
                />
              ) : (
                <button
                  type="button"
                  className="proxy-add"
                  data-testid="proxy-add"
                  disabled={busy}
                  onClick={() => {
                    setEdit(true);
                    setError(null);
                  }}
                >
                  <Plus size={16} />
                  {t("add")}
                </button>
              ))}
          </>
        )}
        <p className="proxy-footnote">{t("trusted")}</p>
      </div>
    </dialog>
  );
}
