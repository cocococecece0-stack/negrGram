import { resolveLookup, cancelLookups } from "./lookup";
import { consumeProxyResult, cancelProxyRequests } from "../features/proxy/transport";
import { presentEvent, placeholder, ephemeral } from "../features/messages/presentationPolicy";
import { exportableChat, exportableMessage } from "./exportPrivacy";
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
import { resolveAction, cancelActions } from "../features/messages/actionBus";
import { remapMarks, type Mark } from "../features/messages/text";
import { trackFile, bytes, type FileState } from "../workspace/mediaCatalog";
import { applySplit, type SplitState } from "../workspace/splitModel";
import type { Entry } from "../workspace/model";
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
  ghostLevel: "GHOST", ghostQuiet: true, ghostMask: true, ghostExcept: "",
  ghostSchedule: false, ghostStart: "22:00", ghostEnd: "07:00",
  archiveDays: 0, archiveMB: 0, archiveMedia: false, archiveAntiDelete: true, archiveAntiEdit: true,
  notificationMode: "system",
  archive: false,
  personal: false,
  except: "",
};
interface State {
  fileTransfers:Map<number,FileState>;
  cacheStats?:{size:number;count:number};
  split:SplitState|null;
  workspaceEntries: Entry[];
  commandToken: string;
  security: TD;
  logoutPending: boolean;
  switching: number | null;
  timeline: TD[];
  archiveToken: string;
  mediaId: number;
  busy: boolean;

  drafts: Record<number, string>;
  draftMarks: Record<number, Mark[]>;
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
  editing?: { chat_id: number; id: number; text: string; entities?: Mark[]; token?: string };
  target?: number;
  calls: TD[];
  proxyStage: "idle" | "queued" | "applying" | "enabled" | "failed";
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
  historyState: "idle" | "loading" | "ready" | "empty" | "error";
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
  fileTransfers:new Map(),
  split:null,
  workspaceEntries: [], commandToken: "",
  security: { locked: true, slot: 1 },
  logoutPending:false,
  switching: null,
  timeline: [],
  archiveToken: "",
  mediaId: 0,
  busy: false,
  viewer: 0,
  drafts: {},
  draftMarks: {},
  find: false,
  hits: [],
  token: "",
  searching: false,
  stories: {},
  network: "",
  calls: [],
  proxyStage: "idle",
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
  historyState: "idle",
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
const outgoing = new Map<string, { id: number; text: string; entities?: Mark[]; reply?: TD }>();
export function restore(id: number, text: string) {
  const old = get().drafts[id];
  draft(id, old ? text + "\n" + old : text);
}
function finish(token: string, failed: boolean) {
  const d = outgoing.get(token);
  if (!d) return;
  outgoing.delete(token);
  if (failed) {
    const old=get().drafts[d.id] || "", oldMarks=get().draftMarks[d.id] || [];
    restore(d.id,d.text);
    if(d.entities?.length) set(s=>({draftMarks:{...s.draftMarks,[d.id]:[...d.entities!,...oldMarks.map(m=>({...m,offset:m.offset+d.text.length+1}))]}}));
    if(d.reply && !old && get().current===d.id && !get().reply && !get().editing && get().messages.some(m=>m.id===d.reply?.id && !m.deleted_at && !ephemeral(m)))
      set({reply:d.reply});
  }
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
export async function logoutProfile(){
  const session=currentSession(),state=get();
  if(!session || state.auth!=="Ready" || state.security.locked || state.switching!==null || state.logoutPending) return;
  set({logoutPending:true,error:""});
  try{
    const confirmed=await invoke<boolean>("logout",{session});
    if(!confirmed) deliver(session,()=>set({logoutPending:false}));
  }catch(e){deliver(session,()=>set({logoutPending:false,error:String(e)}));}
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
  cancelHistory();
  listLoads.clear();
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
  const token = type === "sendMessage" ? crypto.randomUUID() : "";
  if (token) {
    outgoing.set(token, {
      id: data.chat_id,
      text: data.input_message_content.text.text,
      entities:data.input_message_content.text.entities, reply:data.reply_to?get().reply:undefined,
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
      entities: message.content.text.entities,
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
        text: { "@type": "formattedText", text: edit.text, entities: edit.entities || [] },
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
// One bounded initial-history request chain per selected chat. TDLib can return
// an empty cached page before its cloud connection is restored on relaunch.
let historyRun=0, historyTimer:ReturnType<typeof setTimeout>|undefined, historyAttempts=0;
function cancelHistory() {
  historyRun++; historyAttempts=0; clearTimeout(historyTimer);historyTimer=undefined;
}
function settleInitial(run:number, status:"ready"|"empty"|"error") {
  if(run!==historyRun)return;
  clearTimeout(historyTimer);historyTimer=undefined;
  set({historyState:status});
}
function retryInitialHistory(chatId:number,run:number,failed=false) {
  const s=get();
  if(run!==historyRun || s.current!==chatId)return;
  // A returned ordinary message proves that the history is available. Preserve
  // any existing messages throughout refresh and errors.
  if(s.messages.some(m=>m.chat_id===chatId&&!m.deleted_at)) {settleInitial(run,"ready");return;}
  if(historyAttempts>=3){settleInitial(run,failed?"error":"empty");return;}
  const pause=[500,1500,4000][historyAttempts++];
  clearTimeout(historyTimer);
  const session=currentSession();
  historyTimer=setTimeout(()=>{
    if(run!==historyRun || get().current!==chatId || get().security.locked || get().switching!==null || !sameSession(session,currentSession())) return;
    if(get().messages.some(m=>m.chat_id===chatId&&!m.deleted_at)){settleInitial(run,"ready");return;}
    older(0,true);
  },pause);
}
export function older(from_message_id = 0, retry = false) {
  const chat_id = get().current;
  if(!chat_id)return;
  if(!from_message_id) {
    if(!retry)cancelHistory();
    else {clearTimeout(historyTimer);historyTimer=undefined;}
    set({historyState:"loading"});
  }
  const run=historyRun;
  td("getChatHistory", {
    chat_id,
    from_message_id,
    offset: 0,
    limit: 60,
    only_local: false,
    "@extra": { chat_id, action: from_message_id ? "historyOlder" : "historyInitial", historyRun:run },
  }, e=>{
    if(!from_message_id)retryInitialHistory(chat_id,run,true);
    else if(get().current===chat_id)set({error:String(e)});
  });
  if(!from_message_id && get().historyState==="loading" && !historyTimer) {
    const session=currentSession();
    historyTimer=setTimeout(()=>{
      if(run===historyRun&&sameSession(session,currentSession())&&get().current===chat_id&&!get().security.locked&&get().switching===null)
        retryInitialHistory(chat_id,run,true);
    },15000);
  }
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
    const draftMarks = { ...s.draftMarks };
    const marks = remapMarks(s.drafts[id] || "", text, draftMarks[id]);
    if (marks.length) draftMarks[id] = marks; else delete draftMarks[id];
    return { drafts, draftMarks };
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
  if (get().current===current) { set({query:"",results:[],find:false}); older(); return; }
  cancelHistory();

  set({
    current,
    find: false,
    highlight: undefined,
    reply: undefined,
    editing: undefined,
    target: anchor,
    messages: [],
    historyState: "loading",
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
    c.document?.file_name || c.poll?.question?.text || c.audio?.title ||
    (
      {
        messageUnsupportedEphemeral:"Временное сообщение",
        messagePhoto: "Фотография",
        messageVoiceNote: "Голосовое сообщение",
        messageCall: "Звонок",
        messageSticker: "Стикер",
        messageVideo: "Видео", messageAnimation: "GIF", messageAudio: "Аудио", messagePoll: "Опрос",
      } as TD
    )[c["@type"]] ||
    "Вложение"
  );
}
export function read(m: TD) {
  const s = get();
  if (!m || m.deleted_at || m.is_outgoing || m.chat_id!==s.current || s.security.locked || s.modal || s.viewer || s.mediaId || s.switching!==null || document.visibilityState!=="visible" || !document.hasFocus() || document.querySelector?.('dialog[open], [aria-modal="true"]')) return false;
  td("viewMessages", {chat_id:m.chat_id,message_ids:[m.id],force_read:true});
  return true;
}
export function markCurrentRead() {
  const s = get(), m = s.chats[s.current]?.last_message;
  if (!s.current || !m?.id || m.chat_id !== s.current || s.security.locked || s.switching !== null) return;
  return td("viewMessages", { chat_id: s.current, message_ids: [m.id], force_read: true });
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
function listToken(list: TD) {
  return list["@type"] === "chatListFolder"
    ? { action: "loadFolder", chat_id: Number(list.chat_folder_id) }
    : list["@type"] === "chatListArchive" ? "loadArchive" : "loadMain";
}
function refreshList(list: TD) {
  td("getChats", { chat_list: list, limit: 100, "@extra":
    list.chat_folder_id === undefined ? "refreshChats" : list.chat_folder_id });
}
const listLoads=new Map<string,number>();
export function load(chat_list: TD = { "@type": "chatListMain" }) {
  // Fetch cached IDs immediately, then refresh again when TDLib finishes loading.
  // Initial responses can come before the server has restored its chat list.
  const key=JSON.stringify(chat_list), now=Date.now();
  if(now-(listLoads.get(key)??0)<800)return;
  listLoads.set(key,now);
  if(listLoads.size>64)listLoads.delete(listLoads.keys().next().value!);
  refreshList(chat_list);
  td("loadChats", { chat_list, limit: 100, "@extra": listToken(chat_list) });
}
function loadedList(extra: TD | string | undefined) {
  if (extra === "loadMain") return {"@type":"chatListMain"};
  if (extra === "loadArchive") return {"@type":"chatListArchive"};
  if (extra && typeof extra === "object" && extra.action === "loadFolder" && Number.isInteger(extra.chat_id))
    return {"@type":"chatListFolder",chat_folder_id:extra.chat_id};
}
function event(v: TD) {
  if (consumeProxyResult(v)) return;
  if (v["@type"] === "proxyStage") {
    if (["idle", "queued", "applying", "enabled", "failed"].includes(v.state)) set({ proxyStage: v.state });
    return;
  }
  v = presentEvent(v);
  if (resolveLookup(v) || resolveAction(v)) return;
  const k = v["@type"],
    s = get(),
    c = v.chat_id,
    active = s.current === c;
  if(s.split && !s.security.locked && s.switching===null){
    const next=applySplit(s.split,v);if(next!==s.split)set({split:next});
  }
  if(v["@extra"]?.action==="split")return;
  if (v["@extra"]?.exportId) {
    const job = pendingPages.get(v["@extra"].exportId);
    if (job) {
      pendingPages.delete(v["@extra"].exportId);
      job(v);
    }
    return;
  }
  switch (k) {
    case "storageStatisticsFast":
      if(v["@extra"]==="cacheStats")set({cacheStats:{size:bytes(v.files_size),count:bytes(v.file_count)}});
      break;
    case "workspaceSnapshot":
      if (Array.isArray(v.entries)) set({ workspaceEntries: v.entries });
      break;
    case "users":
      if (s.modal === "commands" && s.commandToken && s.commandToken === v["@extra"]?.contacts)
        for (const user_id of (v.user_ids || []).slice(0, 12)) if (!s.userDetails[user_id]) td("getUser", { user_id });
      break;
    case "logoutRejected":
      set({logoutPending:false,error:"Telegram не подтвердил выход. Сеанс сохранён."});
      break;
    case "refreshAfterLock":
      set({ authPending: null, busy:false, editing:undefined, searching:false, history:[],timeline:[],results:[],messages:[] });
      td("refreshAfterLock");
      if(s.auth==="Ready"){
        td("getChats",{chat_list:{"@type":"chatListMain"},limit:100,"@extra":"refreshChats"});
        td("getMe",{"@extra":"me"});if(s.current) older();
      }
      break;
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
        listLoads.clear();load();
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

    case "ok": {
      const list=loadedList(v["@extra"]);
      if(list)refreshList(list);
      break;
    }
    case "error":
      if (loadedList(v["@extra"])) {
        refreshList(loadedList(v["@extra"])!);
        if(v.code!==404) set({error:String(v.message||"Не удалось обновить чаты")});
        break;
      }
      if(v["@extra"]?.action==="historyInitial") {
        retryInitialHistory(v["@extra"].chat_id, v["@extra"].historyRun, true);
        break;
      }
      if(v["@extra"]?.contacts || v["@extra"]?.openCommand) {
        if(s.modal==="commands" && v["@extra"]?.openCommand===s.commandToken)
          set({error:String(v.message||"Telegram search failed")});
        break;
      }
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
        listLoads.clear(); load();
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
      if (v["@extra"] === "saved" || (s.modal === "commands" && s.commandToken && s.commandToken === v["@extra"]?.openCommand)) {
        set({ modal: "" }); select(v.id);
      }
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
    case "updateChatDraftMessage":
      if (!v.message_thread_id) chat(c,{draft_message:v.draft_message,...(Array.isArray(v.positions)?{positions:v.positions}:{})});
      break;
    case "updateChatPosition": {
      const p=v.position, old=s.chats[c]?.positions;
      if(!p?.list) break;
      const key=(l:TD)=>String(l?.["@type"])+":"+String(l?.chat_folder_id??"");
      const next=(Array.isArray(old)?old:[]).filter((x:TD)=>key(x.list)!==key(p.list));
      if(String(p.order)!=="0")next.push(p);
      chat(c,{positions:next});break;
    }
    case "updateChatLastMessage":
      chat(c, { last_message: v.last_message,...(Array.isArray(v.positions)?{positions:v.positions}:{}) });
      break;
    case "updateChatHasProtectedContent":
    case "updateChatMessageAutoDeleteTime": {
      const key=k==="updateChatHasProtectedContent"?"has_protected_content":"message_auto_delete_time";
      chat(c,{[key]:v[key]});
      if (v[key]) {
        set({history:[],timeline:[],archiveToken:"",...(active?{messages:s.messages.filter(m=>!m.deleted_at),mediaId:0}:{})});
      }
      break;
    }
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
      if(v["@extra"]?.contacts){
        if(s.modal==="commands" && s.commandToken===v["@extra"].contacts) for(const chat_id of (v.chat_ids||[]).slice(0,20)) if(!s.chats[chat_id]?.title) td("getChat",{chat_id});
        break;
      }
      if (v["@extra"] === "refreshChats" || typeof v["@extra"] === "number" || !v["@extra"]) {
        for(const chat_id of v.chat_ids || [])
          if(Number.isSafeInteger(chat_id) && chat_id!==0 && (v["@extra"]==="refreshChats" || !s.chats[chat_id]?.title))
            td("getChat",{chat_id});
      }
      if (v["@extra"] === "refreshChats") break;
      if (v["@extra"])
        set({
          folders: s.folders.map((f) =>
            f.id === v["@extra"] ? { ...f, ids: v.chat_ids } : f,
          ),
        });
      break;
    case "message":
      if (v["@extra"]?.action === "jump") { if (s.current === v["@extra"].chat_id && s.chats[v.chat_id]) jump(v); break; }
      if (v["@extra"]?.edit) finishEdit(v["@extra"].edit);
      finish(v["@extra"]?.sent, false);
      if (active) {
        merge([v]);
        if (v["@extra"] === "jump") jump(v);
      }
      break;
    case "messages": {
      const extra=v["@extra"];
      if (active || extra?.chat_id === s.current) {
        const initial=extra?.action==="historyInitial";
        if(initial && extra.historyRun!==historyRun)break;
        if(extra?.action==="historyOlder" && extra.historyRun!==historyRun)break;
        merge(Array.isArray(v.messages) ? v.messages : []);
        if(initial) {
          if(v.messages?.length)settleInitial(historyRun,"ready");
          else retryInitialHistory(s.current,historyRun);
        }
      }
      break;
    }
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

      }
      break;
    case "updateMessageSendSucceeded":
    case "updateMessageSendFailed":
      if (v.message.chat_id === s.current) merge([v.message], v.old_message_id);
      if (v.error) set({ error: v.error.message });
      break;
    case "updateMessageEphemeralContent": {
      if (!v.unavailable) {
        // Re-fetch a fresh TDLib representation rather than restoring an old underlying body.
        if (active && s.messages.some(m=>m.id===v.message_id && ephemeral(m))) td("getMessage",{chat_id:c,message_id:v.message_id});
        break;
      }
      const isTarget=(m?:TD)=>m?.chat_id===c && m?.id===v.message_id;
      const redact=(m:TD)=>isTarget(m)?placeholder(m):m;
      const currentLast=s.chats[c]?.last_message;
      if(isTarget(currentLast)) chat(c,{last_message:placeholder(currentLast)});
      set({messages:s.messages.map(redact),hits:s.hits.map(redact),results:s.results.map(redact),timeline:s.timeline.filter(m=>!isTarget(m)),
        ...(isTarget(s.reply)?{reply:undefined}:{}),
        ...(s.editing?.chat_id===c && s.editing?.id===v.message_id?{editing:undefined}:{}),
        ...(active && s.mediaId===v.message_id?{mediaId:0}:{}),
        ...(s.modal==="history"?{history:[],modal:""}:{})});
      break;
    }
    case "updateMessageInteractionInfo":
      if (active) set({ messages: s.messages.map(m => m.id === v.message_id ? {...m, interaction_info: v.interaction_info} : m) });
      break;
    case "updateMessageContent":
    case "updateMessageEdited":
      if (active)
        set({
          messages: s.messages.map((m) =>
            m.id === v.message_id
              ? {
                  ...m,
                  content: ephemeral(m) ? m.content : (v.new_content ?? m.content),
                  edit_date: v.edit_date ?? m.edit_date,
                }
              : m,
          ),
        });
      break;
    case "updateDeleteMessages":
      if (active && v.is_permanent && !v.from_cache) {
        const removed=new Set<number>(v.message_ids), retained=new Map<number,TD>();
        for(const m of v.retained_messages || []) if(m.chat_id===c && m.deleted_at && m.can_be_saved===true) retained.set(m.id,m);
        set({messages:s.messages.flatMap(m=>!removed.has(m.id)?[m]:retained.has(m.id)?[retained.get(m.id)!]:[])});
      }
      break;
    case "file":
    case "updateFile": {
      const f = v.file || v;
      const files = updateFilePath(s.files, f);
      const fileTransfers=trackFile(s.fileTransfers,f);
      if (files !== s.files || fileTransfers!==s.fileTransfers) set({ files,fileTransfers });
      break;
    }
  }
}
useAppStore.subscribe((s,p)=>{if(s.split&&(s.security.locked||s.switching!==null||s.current===s.split.chat||s.security.generation!==p.security.generation))set({split:null});});
useAppStore.subscribe((s, p) => { if ((s.security.locked && !p.security.locked) || s.security.generation !== p.security.generation || s.switching !== p.switching) { cancelHistory();listLoads.clear();cancelActions(); cancelProxyRequests(); cancelLookups(); } });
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
    if ((op==="panic" || op==="lock") && before) set({ security:{...get().security,locked:true}, error:"", modal:"",viewer:0,mediaId:0 });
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
    const result = await invoke<TD | null>("transfer", { session, op, data });
    deliver(session, () => {
      if (result && op === "import") {
        const imported={...result}, previous=get().settings;
        const limits=["archiveDays","archiveMB"];
        if (limits.some(k=>imported[k]>0 && (previous[k]===0 || imported[k]<previous[k])) && !window.confirm("Импорт уменьшит срок или лимит архива и может необратимо удалить старые сообщения. Применить также эти лимиты?")) {
          for (const k of limits) delete imported[k];
        }
        configure(imported);
      }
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
  if (!exportableChat(get().chats[chat_id])) {set({ error: "Этот чат нельзя экспортировать" });return;}
  set({ busy: true });
  try {
    const rows: TD[] = [];
    let total=0;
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
      if (!exportableChat(get().chats[chat_id])) throw Error("Экспорт остановлен: настройки защиты чата изменились");
      if (!page.messages) throw Error(page.message || "Ошибка экспорта");
      const next = page.messages
        .filter((m: TD) => m.chat_id === chat_id && (!cursor || m.id < cursor))
        .sort((a: TD, b: TD) => b.id - a.id);
      if (!next.length) {
        await transfer(format, { chat: chat_id, rows: rows.reverse() });
        break;
      }
      cursor = next.at(-1).id;
      for (const m of next)
        if (exportableMessage(m, get().chats[chat_id]))
          {
              const row=transcript(m,get().users);
              total+=new TextEncoder().encode(row.text+row.sender+row.date+row.type).byteLength;
              if(rows.length>=100_000 || total>64*1024*1024) throw Error("Экспорт превышает 100 000 сообщений или 64 МБ");
              rows.push(row);
          }
    }
  } catch (e) {
    deliver(session, () => set({ error: String(e) }));
  } finally {
    deliver(session, () => set({ busy: false }));
  }
}
