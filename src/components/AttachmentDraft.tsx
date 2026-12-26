import { useEffect, useRef, useState } from "react";
import { FileText, Send, X } from "lucide-react";
import { sendAttachment } from "../store/attachments";
import { get, draft, useAppStore } from "../store/useAppStore";
import { useClientLabels } from "./clientLabels";

const isPhoto = (file: File) => /^(image\/(png|jpeg|webp))$/i.test(file.type);
export default function AttachmentDraft({
  chat,
  onPending,
}: {
  chat: number;
  onPending: (value: boolean) => void;
}) {
  const label = useClientLabels();
  const caption = useAppStore((s) => s.drafts[chat] || "");
  const [files, queue] = useState<File[]>([]),
    [url, preview] = useState("");
  const [asFile, asDocument] = useState(false),
    [busy, working] = useState(false),
    [error, fail] = useState("");
  const inFlight = useRef(false),
    active = useRef(true),
    queued = useRef(0);
  const [limited, limitNotice] = useState(false);
  const file = files[0];
  const captionInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    onPending(files.length > 0);
  }, [files.length, onPending]);
  useEffect(() => {
    if (file) captionInput.current?.focus();
  }, [file]);

  useEffect(() => {
    active.current = true;
    const accepts = () => {
      const s = get();
      return (
        s.current === chat &&
        !s.security.locked &&
        s.switching === null &&
        !s.modal &&
        !s.viewer &&
        !s.mediaId &&
        !s.editing
      );
    };
    const add = (list: FileList) => {
      if (!list.length) return;
      const available = Math.max(0, 10 - queued.current),
        admitted = Array.from(
          { length: Math.min(available, list.length) },
          (_, i) => list[i],
        );
      limitNotice(list.length > available);
      queued.current += admitted.length;
      if (admitted.length) queue((prev) => [...prev, ...admitted]);
    };
    const paste = (e: ClipboardEvent) => {
      if (!accepts() || e.defaultPrevented) return;
      const el = e.target instanceof Element ? e.target : undefined;
      if (
        el?.closest("input,textarea,[contenteditable=true]") &&
        !el.closest(".composer,.attachment-draft")
      )
        return;
      if (
        el &&
        !el.closest(".chat") &&
        el !== document.body &&
        el !== document.documentElement
      )
        return;
      const files = e.clipboardData?.files;
      if (!files?.length) return;
      e.preventDefault();
      add(files);
    };
    const drag = (e: DragEvent) => {
      if (
        !accepts() ||
        !(e.target instanceof Element) ||
        !e.target.closest(".chat") ||
        !e.dataTransfer?.types.includes("Files")
      )
        return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (e.type === "drop") add(e.dataTransfer.files);
    };
    document.addEventListener("paste", paste);
    document.addEventListener("dragover", drag);
    document.addEventListener("drop", drag);
    return () => {
      active.current = false;
      document.removeEventListener("paste", paste);
      document.removeEventListener("dragover", drag);
      document.removeEventListener("drop", drag);
    };
  }, [chat]);
  useEffect(() => {
    fail("");
    asDocument(false);
    preview("");
    if (!file || !isPhoto(file) || file.size > 10 * 1024 * 1024) return;
    const object = URL.createObjectURL(file);
    preview(object);
    return () => URL.revokeObjectURL(object);
  }, [file]);
  if (!file) return null;
  const advance = () => {
    queued.current = Math.max(0, queued.current - 1);
    limitNotice(false);
    queue((prev) => prev.slice(1));
  };
  async function send() {
    if (
      inFlight.current ||
      !file ||
      caption.length > 1024 ||
      get().current !== chat
    )
      return;
    inFlight.current = true;
    working(true);
    fail("");
    try {
      await sendAttachment(file, chat, isPhoto(file) && !asFile, caption);
      // Query validates the same account/session; clear the original chat's
      // unchanged draft even if the user has opened another conversation.
      if ((get().drafts[chat] || "") === caption) draft(chat, "");
      if (active.current) advance();
    } catch (e) {
      if (active.current) fail(String(e instanceof Error ? e.message : e));
    } finally {
      inFlight.current = false;
      if (active.current) working(false);
    }
  }
  return (
    <div
      className="attachment-draft"
      aria-label={label("attachment")}
      role="group"
    >
      {url ? <img src={url} alt="" /> : <FileText aria-hidden />}
      <div className="attachment-name">
        <strong>{file.name || label("attachment")}</strong>
        <small>
          {Math.max(1, Math.ceil(file.size / 1024))} KB
          {files.length > 1 ? " · 1 / " + files.length : ""}
        </small>
        {limited && <small role="status">{label("queueLimit")}</small>}
        {error && (
          <small role="alert">
            {label("errorSend")} {error}
          </small>
        )}
      </div>
      {isPhoto(file) && (
        <label>
          <input
            type="checkbox"
            checked={asFile}
            disabled={busy}
            onChange={(e) => asDocument(e.target.checked)}
          />
          {label("asFile")}
        </label>
      )}
      <textarea
        ref={captionInput}
        className="attachment-caption"
        aria-label={label("caption")}
        placeholder={label("caption")}
        value={caption}
        maxLength={caption.length > 1024 ? caption.length : 1024}
        disabled={busy}
        onChange={(e) => draft(chat, e.target.value)}
        rows={1}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      {caption.length > 1024 && (
        <small role="alert" className="caption-limit">
          {label("captionLimit")}
        </small>
      )}
      <button disabled={busy} title={label("cancel")} onClick={advance}>
        <X size={17} />
      </button>
      <button
        disabled={busy || caption.length > 1024}
        className="primary"
        onClick={send}
      >
        <Send size={16} />
        {label(busy ? "sending" : "send")}
      </button>
    </div>
  );
}
