import { Command, Search, Hash, UserRound, ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  configure,
  get,
  select,
  set,
  switchAccount,
  td,
  update,
  useAppStore,
} from "../store/useAppStore";
import { studioPresets } from "../glass/palette";
import { ranked } from "./model";
import { useText } from "./useText";
import type { TextKey } from "./locale";
type Item = {
  id: string;
  label: string;
  group: TextKey;
  icon: "user" | "chat" | "action";
  run: () => void;
};
export default function CommandCenter() {
  const t = useText(),
    [q, change] = useState(""),
    [index, move] = useState(0);
  const chats = useAppStore((s) => s.chats),
    users = useAppStore((s) => s.users),
    slot = useAppStore((s) => s.security.slot),
    settings = useAppStore((s) => s.settings),
    entries = useAppStore((s) => s.workspaceEntries);
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const token = crypto.randomUUID();
    set({ commandToken: token });
    const timer = setTimeout(() => {
      if (q.trim().length >= 2 && !/^[@#]/.test(q.trim())) {
        td("searchChats", {
          query: q.trim(),
          limit: 20,
          "@extra": { contacts: token },
        });
        td("searchContacts", {
          query: q.trim(),
          limit: 12,
          "@extra": { contacts: token },
        });
      }
    }, 240);
    return () => {
      clearTimeout(timer);
      if (get().commandToken === token) set({ commandToken: "" });
    };
  }, [q]);
  const action = (id: string, label: string, run: () => void): Item => ({
    id,
    label,
    run,
    group: "actions",
    icon: "action",
  });
  const modal = (name: string) => () => set({ modal: name });
  const acts: Item[] = [
    action("settings", t("settings"), modal("settings")),
    action("ghost", t("ghost"), () => {
      update("ghost", !settings.ghost);
      set({ modal: "" });
    }),
    action("focus", t("focus"), modal("focus")),
    action("split", t("split"), modal("splitPicker")),
    action("workspace", t("workspace"), modal("workspace")),
    action("theme", t("studio"), modal("style")),
    action("archive", t("archive"), modal("timeline")),
    action("media", t("media"), modal("chatMedia")),
    action("updates", t("about"), modal("about")),
    ...[1, 2, 3]
      .filter((n) => n !== slot)
      .map((n) =>
        action("account" + n, t("account") + " " + n, () => {
          void switchAccount(n);
        }),
      ),
    ...Object.entries(studioPresets).map(([name, p]) =>
      action("theme" + name, t("theme") + " · " + name, () => {
        configure({
          theme: name,
          accent: p.accent,
          background: p.background,
          panelTint: "",
          incomingColor: "",
          outgoingColor: "",
        });
        set({ modal: "" });
      }),
    ),
  ];
  const closeSelect = (id: number) => {
    set({ modal: "" });
    if (get().current !== id) select(id);
  };
  const present = new Set(Object.values(chats).map((c) => c.type?.user_id));
  const tags = new Map<number, string[]>();
  for (const e of entries)
    if (e.kind === "tag")
      tags.set(e.chat, [...(tags.get(e.chat) || []), "#" + e.text]);
  const chatItems = ranked(
    Object.values(chats).filter((c) => c.title),
    q,
    (c) => [c.title, ...(tags.get(c.id) || [])].join(" "),
    12,
  ).map((c): Item => ({
    id: "c" + c.id,
    label: c.title,
    group: "all",
    icon: "chat",
    run: () => closeSelect(c.id),
  }));
  const userItems = q.trim()
    ? ranked(
        Object.entries(users).filter(
          ([id, name]) => name && !present.has(Number(id)),
        ),
        q,
        ([, name]) => String(name),
        10,
      ).map(([id, name]): Item => ({
        id: "u" + id,
        label: String(name),
        group: "contacts",
        icon: "user",
        run: () =>
          td("createPrivateChat", {
            user_id: Number(id),
            "@extra": { openCommand: get().commandToken },
          }),
      }))
    : [];
  const lookup = q.trim().match(/^@([a-zA-Z][a-zA-Z0-9_]{3,31})$/);
  const choices = [
    ...(lookup
      ? [
          action("public", t("publicUser") + " " + q.trim(), () =>
            td("searchPublicChat", {
              username: lookup[1],
              "@extra": { openCommand: get().commandToken },
            }),
          ),
        ]
      : []),
    ...chatItems,
    ...userItems,
    ...ranked(acts, q, (a) => a.label, q.trim() ? 16 : 7),
  ];
  const n = Math.min(index, Math.max(0, choices.length - 1));
  useEffect(() => {
    selected.current?.scrollIntoView({ block: "nearest" });
  }, [n]);
  return (
    <section className="command-center" aria-label={t("commands")}>
      <h2>
        <Command size={20} /> {t("commands")}
      </h2>
      <div className="search">
        <Search size={17} />
        <input
          autoFocus
          maxLength={100}
          value={q}
          role="combobox"
          aria-label={t("commandHint")}
          aria-expanded="true"
          aria-controls="command-options"
          aria-activedescendant={
            choices[n] ? "cmd-" + choices[n].id : undefined
          }
          placeholder={t("commandHint")}
          onChange={(e) => {
            change(e.target.value);
            move(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              move(
                (n + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
                  Math.max(choices.length, 1),
              );
            }
            if (e.key === "Enter" && choices[n]) {
              e.preventDefault();
              choices[n].run();
            }
          }}
        />
      </div>
      <div role="listbox" id="command-options" className="command-options">
        {!choices.length && <p>{t("empty")}</p>}
        {choices.map((a, i) => (
          <div key={a.id}>
            {(!i || a.group !== choices[i - 1].group) && (
              <small>{t(a.group)}</small>
            )}
            <button
              id={"cmd-" + a.id}
              ref={i === n ? selected : undefined}
              role="option"
              tabIndex={-1}
              aria-selected={i === n}
              onClick={a.run}
            >
              {a.icon === "user" ? (
                <UserRound size={17} />
              ) : a.icon === "chat" ? (
                <Hash size={17} />
              ) : (
                <ArrowUpRight size={17} />
              )}
              <span>{a.label}</span>
            </button>
          </div>
        ))}
      </div>
      <p className="ws-caption">{t("keyboardHint")}</p>
    </section>
  );
}
