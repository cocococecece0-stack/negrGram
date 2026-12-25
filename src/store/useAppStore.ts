import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  sessionOf,
  sameSession,
  type Session,
  type SessionEvent,
} from "./session";
import { updateFilePath, type FilePaths } from "./mediaFiles";
import { migrateTheme } from "../glass/theme";
export type TD = Record<string, any>;
export const defaults: TD = {
  pins: [],
  glass: 84,
  blur: 22,
  scale: 100,
  font: 15,
  radius: 15,
  theme: "Night",
  wallpaper: "",
  accent: "#40a7e3",
  background: "#101b26",
  performance: "Баланс",
  ghost: false,
  unread: true,
  onReply: false,
  typing: true,
  freeze: true,
  stories: true,
  silent: true,
  archive: false,
  personal: false,
  except: "",
};
interface State {
  security: TD;
  switching: number | null;
  timeline: TD[];
  archiveToken: string;
  mediaId: number;
  busy: boolean;

  drafts: Record<number, string>;
  find: boolean;
  hits: TD[];
  token: string;
  searching: boolean;
  highlight?: number;

  vault?: boolean;
  viewer: number;
  stories: TD;
  story?: TD;
  network: string;
  reply?: TD;
  editing?: { chat_id: number; id: number; text: string; token?: string };
  target?: number;
  calls: TD[];
  auth: string;
  authPending: string | null;
  error: string;
  settings: TD;
  chats: TD;
  users: TD;
  userDetails: TD;
  groupDetails: TD;
  notificationScopes: TD;
  messages: TD[];
  current: number;
  modal: string;
  history: TD[];
  folders: TD[];
  folder: string;
  me: number;
  query: string;
  files: FilePaths;
  results: TD[];
  action: TD;
}
export const useAppStore = create<State>(() => ({
  security: { locked: true, slot: 1 },
  switching: null,
  timeline: [],
  archiveToken: "",
  mediaId: 0,
  busy: false,
  viewer: 0,
  drafts: {},
  find: false,
  hits: [],
  token: "",
  searching: false,
  stories: {},
  network: "",
  calls: [],
  auth: "",
  authPending: null,
  error: "",
  settings: defaults,
  chats: {},
  users: {},
  userDetails: {},
  groupDetails: {},
  notificationScopes: {},
  messages: [],
  current: 0,
  modal: "",
  history: [],
  folders: [],
  folder: "Все",
  me: 0,
  query: "",
  files: new Map(),
  results: [],
  action: {},
}));
export const { getState: get, setState: set } = useAppStore;
const outgoing = new Map<string, { id: number; text: string }>();
export function restore(id: number, text: string) {
  const old = get().drafts[id];
  draft(id, old ? text + "\n" + old : text);
}
function finish(token: string, failed: boolean) {
  const d = outgoing.get(token);
  if (!d) return;
  outgoing.delete(token);
  if (failed) restore(d.id, d.text);
}
const currentSession = () => sessionOf(get().security);
// The native switch either fails without changing the session, or commits
// and restarts the process. While awaiting that decision, hide the old UI
// and defer delivery. Nothing from the old session is replayed on success.
let deferred: (() => void)[] | null = null;
function deliver(source: Session | null, apply: () => void) {
  if (!sameSession(source, currentSession())) return;
  if (get().switching !== null) {
    deferred?.push(apply);
    return;
  }
  apply();
}
export async function switchAccount(slot: number) {
  const session = currentSession();
  if (
    !session ||
    slot === session.slot ||
    ![1, 2, 3].includes(slot) ||
    get().security.locked ||
    get().switching !== null
  )
    return;
  deferred = [];
  set({ switching: slot, error: "" });
  try {
    await invoke("request", { session, q: { "@type": "switch", slot } });
  } catch (e) {
    const queued = deferred;
    deferred = null;
    set({ switching: null });
    if (sameSession(session, currentSession())) {
      for (const apply of queued || []) deliver(session, apply);
      set({ error: String(e) });
    }
    return;
  }
  deferred = null;
  outgoing.clear();
  positions.clear();
  pendingPages.clear();
  // Retire local drafts, auth attempts, account data and files. Keep the
  // transition screen visible until the replacement process boots.
  set({ ...useAppStore.getInitialState(), switching: slot }, true);
}
export const td = (
  type: string,
  data: TD = {},
  onError?: (e: unknown) => void,
) => {
  if (type === "switch") return switchAccount(data.slot);
  const session = currentSession();
  if (!session || get().switching !== null) return Promise.resolve();
  const privacy = get().settings;
  if (
    privacy.ghost &&
    ((privacy.stories && ["openStory", "closeStory"].includes(type)) ||
      (privacy.silent && type === "openMessageContent") ||
      (privacy.typing && type === "sendChatAction"))
  )
    return Promise.resolve();
  const token = type === "sendMessage" ? crypto.randomUUID() : "";
  if (token) {
    outgoing.set(token, {
      id: data.chat_id,
      text: data.input_message_content.text.text,
    });
    data = { ...data, "@extra": { sent: token } };
  }
  return invoke("request", { session, q: { "@type": type, ...data } }).catch(
    (e) =>
      deliver(session, () => {
        finish(token, true);
        if (onError) onError(e);
        else set({ error: String(e) });
      }),
  );
};
// IPC acceptance only queues the request. Keep the form pending until TDLib
// advances the state or rejects this specific attempt, not just until invoke returns.
export function submitAuth(expected: string, type: string, data: TD) {
  const s = get();
  if (s.switching || s.security.locked || s.auth !== expected || s.authPending)
    return;
  const token = crypto.randomUUID();
  set({ authPending: token, error: "" });
  return td(type, { ...data, "@extra": { auth: token } }, (e) => {
    if (get().authPending === token)
      set({ authPending: null, error: String(e) });
  });
}
export function editMessage(message: TD) {
  const s = get();
  if (
    s.security.locked ||
    s.switching !== null ||
    s.current !== message.chat_id ||
    !message.is_outgoing ||
    message.deleted_at ||
    message.sending_state ||
    message.content?.["@type"] !== "messageText" ||
    !message.content.text?.text ||
    message.can_be_edited === false ||
    s.editing?.token
  )
    return;
  set({
    editing: {
      chat_id: message.chat_id,
      id: message.id,
      text: message.content.text.text,
    },
    reply: undefined,
  });
}
export function submitEdit() {
  const s = get(),
    edit = s.editing;
  if (
    !edit ||
    edit.token ||
    edit.chat_id !== s.current ||
    !edit.text.trim() ||
    s.security.locked ||
    s.switching !== null ||
    !currentSession()
  )
    return;
  const token = crypto.randomUUID();
  set({ editing: { ...edit, token } });
  return td(
    "editMessageText",
    {
      chat_id: edit.chat_id,
      message_id: edit.id,
      input_message_content: {
        "@type": "inputMessageText",
        text: { "@type": "formattedText", text: edit.text },
      },
      "@extra": { edit: token },
    },
    (error) => finishEdit(token, String(error)),
  );
}
function finishEdit(token: string, error?: string) {
  const edit = get().editing;
  if (edit?.token !== token) return;
  set(
    error
      ? { editing: { ...edit, token: undefined }, error }
      : { editing: undefined },
  );
}
export function update(key: string, value: any) {
  configure({ [key]: value });
}
export function configure(patch: TD) {
  const settings = { ...get().settings, ...patch };
  set({ settings });
  td("settings", { value: settings });
}
export function older(from_message_id = 0) {
  const chat_id = get().current;
  td("getChatHistory", {
    chat_id,
    from_message_id,
    offset: 0,
    limit: 60,
    "@extra": { chat_id },
  });
  td("archive", {
    chat_id,
    ...(from_message_id ? { message_id: from_message_id } : {}),
  });
}
export function draft(id: number, text: string) {
  set((s) => {
    const drafts = { ...s.drafts };
    if (text) drafts[id] = text;
    else delete drafts[id];
    return { drafts };
  });
}
export function jump(m: TD) {
  if (get().current !== m.chat_id) select(m.chat_id);
  set({ target: m.id, highlight: m.id, find: false, query: "", results: [] });
  if (!get().messages.some((x) => x.id === m.id)) {
    merge([m]);
    td("getChatHistory", {
      chat_id: m.chat_id,
      from_message_id: m.id,
      offset: -12,
      limit: 35,
      "@extra": { chat_id: m.chat_id, context: true },
    });
  }
}
export const positions = new Map<number, number>();
export function select(current: number) {
  const anchor = positions.get(current);

  set({
    current,
    find: false,
    highlight: undefined,
    reply: undefined,
    editing: undefined,
    target: anchor,
    messages: [],
    query: "",
    results: [],
  });
  older();
  if (anchor)
    td("getChatHistory", {
      chat_id: current,
      from_message_id: anchor,
      offset: -24,
      limit: 60,
      "@extra": { chat_id: current, context: true },
    });
}
export function body(c: TD = {}): string {
  return (
    c.text?.text ||
    c.caption?.text ||
    c.document?.file_name ||
    (
      {
        messagePhoto: "Фотография",
        messageVoiceNote: "Голосовое сообщение",
        messageCall: "Звонок",
        messageSticker: "Стикер",
        messageVideo: "Видео",
      } as TD
    )[c["@type"]] ||
    "Вложение"
  );
}
export function read(m: TD) {
  if (m && !m.deleted_at)
    td("viewMessages", {
      chat_id: m.chat_id,
      message_ids: [m.id],
      force_read: true,
    });
}
function merge(list: TD[], remove = 0) {
  const state = get(),
    map = new Map(state.messages.map((m) => [m.id, m]));
  map.delete(remove);
  for (const m of list) if (m.chat_id === state.current) map.set(m.id, m);
  const messages = [...map.values()].sort((a, b) => a.id - b.id);
  set({ messages });
}
function chat(id: number, patch: TD) {
  set((s) => ({
    chats: { ...s.chats, [id]: { ...s.chats[id], ...patch, id } },
  }));
}
export function load(chat_list: TD = { "@type": "chatListMain" }) {
  td("loadChats", { chat_list, limit: 100, "@extra": "load" });
  td("getChats", { chat_list, limit: 100, "@extra": chat_list.chat_folder_id });
}
function event(v: TD) {
  const k = v["@type"],
    s = get(),
    c = v.chat_id,
    active = s.current === c;
  if (v["@extra"]?.exportId) {
    const job = pendingPages.get(v["@extra"].exportId);
    if (job) {
      pendingPages.delete(v["@extra"].exportId);
      job(v);
    }
    return;
  }
  switch (k) {
    case "timeline":
      if (s.archiveToken === v.token) set({ timeline: v.items });
      break;
    case "vault":
      set({ vault: v.ready });
      break;
    case "updateConnectionState": {
      const state = v.state["@type"];
      set({
        network:
          state === "connectionStateReady"
            ? ""
            : state === "connectionStateWaitingForNetwork"
              ? "Нет сети"
              : "Подключение…",
      });
      if (state === "connectionStateReady" && s.network && s.auth === "Ready") {
        load();
        if (s.current) older();
      }
      break;
    }
    case "updateChatActiveStories": {
      const a = v.active_stories;
      set({
        stories: {
          ...s.stories,
          [a.chat_id]: a.stories.filter((x: TD) => !x.is_live),
        },
      });
      break;
    }
    case "updateStoryDeleted": {
      const key = v.story_poster_chat_id;
      set({
        stories: {
          ...s.stories,
          [key]: (s.stories[key] || []).filter(
            (x: TD) => x.story_id !== v.story_id,
          ),
        },
      });
      break;
    }
    case "story":
      if (v.poster_chat_id === s.viewer) set({ story: v });
      break;

    case "error":
      if (v["@extra"]?.edit) {
        finishEdit(v["@extra"].edit, String(v.message));
        break;
      }
      if (v["@extra"]?.authStep) {
        const { auth, authStep } = v["@extra"];
        // Saved-credentials bootstrap errors have no manual request token.
        if (s.auth === authStep && (auth ?? null) === s.authPending) {
          set({ authPending: null, error: String(v.message) });
        }
        break;
      }
      if (v["@extra"]?.find) {
        if (v["@extra"].find === s.token)
          set({ searching: false, hits: [], error: v.message });
        break;
      }
      finish(v["@extra"]?.sent, true);
      if (v["@extra"] !== "load" && v.code !== 404) set({ error: v.message });
      break;
    case "updateAuthorizationState": {
      const auth = v.authorization_state["@type"].replace(
        "authorizationState",
        "",
      );
      if (s.auth === auth) break;
      set({ auth, authPending: null, error: "" });
      if (auth === "Ready") {
        load();
        td("loadActiveStories", {
          story_list: { "@type": "storyListMain" },
          "@extra": "load",
        });
        td("getMe", { "@extra": "me" });
      }
      break;
    }
    case "chat":
      chat(v.id, v);
      if (v["@extra"] === "saved") select(v.id);
      break;
    case "user":
      set({
        users: { ...s.users, [v.id]: [v.first_name, v.last_name].join(" ") },
        userDetails: {
          ...s.userDetails,
          [v.id]: { ...s.userDetails[v.id], ...v },
        },
        ...(v["@extra"] === "me" ? { me: v.id } : {}),
      });
      break;
    case "updateBasicGroup":
    case "updateSupergroup":
    case "basicGroup":
    case "supergroup": {
      const group = v.basic_group || v.supergroup || v;
      const key =
        (["updateBasicGroup", "basicGroup"].includes(k) ? "basic:" : "super:") +
        group.id;
      set({
        groupDetails: {
          ...s.groupDetails,
          [key]: {
            member_count: group.member_count,
            verification_status: group.verification_status,
            is_verified: group.is_verified,
          },
        },
      });
      break;
    }
    case "updateChatNotificationSettings":
      chat(c, { notification_settings: v.notification_settings });
      break;
    case "updateScopeNotificationSettings":
      set({
        notificationScopes: {
          ...s.notificationScopes,
          [v.scope["@type"]]: v.notification_settings,
        },
      });
      break;
    case "updateUserStatus":
      set({
        userDetails: {
          ...s.userDetails,
          [v.user_id]: { ...s.userDetails[v.user_id], status: v.status },
        },
      });
      break;
    case "updateChatLastMessage":
      chat(c, { last_message: v.last_message });
      break;
    case "updateChatReadOutbox":
      chat(c, { last_read_outbox_message_id: v.last_read_outbox_message_id });
      break;
    case "updateChatReadInbox":
      chat(c, { unread_count: v.unread_count });
      break;
    case "updateChatTitle":
      chat(c, { title: v.title });
      break;
    case "updateChatPhoto":
      chat(c, { photo: v.photo });
      break;
    case "updateChatAction":
      set({
        action: {
          ...s.action,
          [c]: v.action["@type"] === "chatActionTyping" ? "печатает…" : "",
        },
      });
      break;
    case "updateChatFolders":
      set({ folders: v.chat_folders });
      break;
    case "chats":
      if (v["@extra"])
        set({
          folders: s.folders.map((f) =>
            f.id === v["@extra"] ? { ...f, ids: v.chat_ids } : f,
          ),
        });
      break;
    case "message":
      if (v["@extra"]?.edit) finishEdit(v["@extra"].edit);
      finish(v["@extra"]?.sent, false);
      if (active) {
        merge([v]);
        if (v["@extra"] === "jump") jump(v);
      }
      break;
    case "messages":
      if (active || v["@extra"]?.chat_id === s.current) {
        merge(v.messages);
        if (
          !v["@extra"]?.context &&
          !s.messages.some((x) => !x.deleted_at) &&
          !positions.has(s.current) &&
          !s.security.locked &&
          document.hasFocus()
        )
          read(v.messages[0]);
      }
      break;
    case "archive":
      if (active) merge(v.items);
      break;
    case "history":
      set({ modal: "history", history: v.items });
      break;
    case "clear":
      set({
        messages: s.messages.filter((m) => !m.deleted_at),
        history: [],
        timeline: [],
        archiveToken: "",
        error: "Архив очищен",
      });
      break;
    case "foundChatMessages":
    case "foundMessages":
      if (v["@extra"]?.find) {
        if (v["@extra"].find === s.token)
          set({ hits: v.messages, searching: false });
        break;
      }
      if (v["@extra"] === "calls") set({ calls: v.messages });
      else if (v["@extra"] === s.query) set({ results: v.messages });
      break;
    case "updateNewMessage":
      if (v.message.chat_id === s.current) {
        merge([v.message]);
        if (
          document.hasFocus() &&
          !positions.has(s.current) &&
          !s.security.locked
        )
          read(v.message);
      }
      break;
    case "updateMessageSendSucceeded":
    case "updateMessageSendFailed":
      if (v.message.chat_id === s.current) merge([v.message], v.old_message_id);
      if (v.error) set({ error: v.error.message });
      break;
    case "updateMessageContent":
    case "updateMessageEdited":
      if (active)
        set({
          messages: s.messages.map((m) =>
            m.id === v.message_id
              ? {
                  ...m,
                  content: v.new_content ?? m.content,
                  edit_date: v.edit_date || Date.now() / 1000,
                }
              : m,
          ),
        });
      break;
    case "updateDeleteMessages":
      if (active && v.is_permanent && !v.from_cache)
        set({
          messages: s.messages.flatMap((m) =>
            !v.message_ids.includes(m.id)
              ? [m]
              : v.retained && !m.self_destruct_type && !m.is_content_secret
                ? [{ ...m, deleted_at: Date.now() / 1000 }]
                : [],
          ),
        });
      break;
    case "file":
    case "updateFile": {
      const f = v.file || v;
      const files = updateFilePath(s.files, f);
      if (files !== s.files) set({ files });
      break;
    }
  }
}
let started = false;
async function start(session: Session) {
  if (started) return;
  started = true;
  try {
    const settings = await invoke<TD>("start", { session });
    deliver(session, () =>
      set({ settings: { ...defaults, ...migrateTheme(settings) } }),
    );
  } catch (e) {
    started = false;
    throw e;
  }
}
export async function protect(op: string, pin = "", newPin = "", minutes = 5) {
  const before = currentSession();
  if (get().switching !== null) return false;
  try {
    const security = await invoke<TD>("security", { op, pin, newPin, minutes });
    const session = sessionOf(security);
    if (get().switching !== null || (before && !sameSession(before, session)))
      return false;
    set({ security, error: "" });
    if (!security.locked && session) await start(session);
    return true;
  } catch (e) {
    if (
      get().switching === null &&
      (!before || sameSession(before, currentSession()))
    )
      set({ error: String(e) });
    return false;
  }
}
export async function boot() {
  await listen("locked", () =>
    set({
      security: { ...get().security, locked: true },
      error: "",
      modal: "",
      viewer: 0,
      mediaId: 0,
    }),
  );
  let last = 0;
  const activity = () => {
    const s = get().security;
    if (!s.locked && s.enabled && Date.now() - last > 2000) {
      last = Date.now();
      invoke("security", {
        op: "activity",
        pin: "",
        newPin: "",
        minutes: 0,
      }).catch(() =>
        deliver(sessionOf(s), () =>
          set({ security: { ...get().security, locked: true } }),
        ),
      );
    }
  };
  for (const event of ["pointerdown", "pointermove", "keydown", "wheel"])
    window.addEventListener(event, activity, { passive: true });

  await listen<SessionEvent<string>>("failure", ({ payload: e }) =>
    deliver(sessionOf(e?.session), () => set({ error: e.payload })),
  );
  await listen<SessionEvent<TD>>("td", ({ payload: e }) =>
    deliver(sessionOf(e?.session), () => event(e.payload)),
  );
  const network = () =>
    td("setNetworkType", {
      type: {
        "@type": navigator.onLine ? "networkTypeOther" : "networkTypeNone",
      },
    });
  window.addEventListener("online", network);
  window.addEventListener("offline", network);
  await protect("state");
}
export async function transfer(op: string, data: unknown = null) {
  const session = currentSession();
  if (!session || get().switching !== null) return;
  try {
    const result = await invoke<TD | null>("transfer", { op, data });
    deliver(session, () => {
      if (result && op === "import") configure(result);
      if (result)
        set({
          error: op === "import" ? "Настройки применены" : "Файл сохранён",
        });
    });
  } catch (e) {
    deliver(session, () => set({ error: String(e) }));
  }
}
const pendingPages = new Map<string, (v: TD) => void>();
export function transcript(m: TD, users: TD) {
  return {
    id: m.id,
    chat_id: m.chat_id,
    date: new Date(m.date * 1000).toISOString(),
    sender: String(
      users[m.sender_id?.user_id] ||
        m.sender_id?.user_id ||
        m.sender_id?.chat_id ||
        "",
    ),
    text: body(m.content),
    type: m.content["@type"],
  };
}
export async function exportChat(format: string) {
  const chat_id = get().current;
  const session = currentSession();
  const active = () =>
    sameSession(session, currentSession()) &&
    get().switching === null &&
    !get().security.locked;
  if (!active() || !chat_id || get().busy) return;
  set({ busy: true });
  try {
    const rows: TD[] = [];
    let cursor = 0;
    while (active()) {
      const exportId = crypto.randomUUID();
      const page = await new Promise<TD>((resolve, reject) => {
        const timeout = setTimeout(() => {
          pendingPages.delete(exportId);
          reject(Error("Истекло время ожидания Telegram"));
        }, 30000);
        pendingPages.set(exportId, (v) => {
          clearTimeout(timeout);
          resolve(v);
        });
        td("getChatHistory", {
          chat_id,
          limit: 100,
          offset: 0,
          from_message_id: cursor,
          "@extra": { exportId },
        });
      });
      if (!active()) return;
      if (!page.messages) throw Error(page.message || "Ошибка экспорта");
      const next = page.messages
        .filter((m: TD) => m.chat_id === chat_id && (!cursor || m.id < cursor))
        .sort((a: TD, b: TD) => b.id - a.id);
      if (!next.length) {
        await transfer(format, rows.reverse());
        break;
      }
      cursor = next.at(-1).id;
      for (const m of next)
        if (!m.is_content_secret && !m.self_destruct_type)
          rows.push(transcript(m, get().users));
    }
  } catch (e) {
    deliver(session, () => set({ error: String(e) }));
  } finally {
    deliver(session, () => set({ busy: false }));
  }
}
