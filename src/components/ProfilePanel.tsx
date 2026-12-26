import { useEffect, useState, useRef } from "react";
import {
  AtSign,
  Info,
  UsersRound,
  BadgeCheck,
  Phone,
  MessageCircle,
  Images,
  Copy,
  Settings2,
  Bookmark,
  Link,
} from "lucide-react";
import { loadProfile } from "../store/profiles";
import { get, set, select, useAppStore, type TD } from "../store/useAppStore";
import { Avatar } from "./ChatList";
import { conversationStatus, groupKey, isVerified } from "./chatPresentation";
import { active, query } from "../store/lookup";
import { useClientLabels } from "./clientLabels";

type Target = Parameters<typeof loadProfile>[0];
export function openProfile(kind: "me" | "chat" | "user", id = 0) {
  if (kind !== "me" && (!id || !Number.isSafeInteger(id))) return;
  set({ modal: kind === "me" ? "profile/me" : "profile/" + kind + "/" + id });
}

export default function ProfilePanel({ route }: { route: string }) {
  const [, kind, raw] = route.split("/");
  const id = Number(raw);
  const label = useClientLabels();
  const mounted = useRef(true),
    openPending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [details, loaded] = useState<Awaited<ReturnType<typeof loadProfile>>>();
  const [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  const [waiting, busy] = useState(false),
    [feedback, setFeedback] = useState("");
  const me = useAppStore((s) => s.me);
  const cachedChat = useAppStore((s) =>
    kind === "chat" ? s.chats[id] : undefined,
  );
  const cachedUser = useAppStore(
    (s) =>
      s.userDetails[
        kind === "me" ? me : kind === "user" ? id : cachedChat?.type?.user_id
      ],
  );
  const cachedGroup = useAppStore((s) => s.groupDetails[groupKey(cachedChat)]);
  const language = useAppStore((s) => s.settings.language);
  useEffect(() => {
    const target: Target | null =
      kind === "me"
        ? { kind: "me" }
        : (kind === "user" || kind === "chat") &&
            Number.isSafeInteger(id) &&
            id !== 0
          ? { kind, id }
          : null;
    if (!target) {
      fail(true);
      return;
    }
    let active = true;
    fail(false);
    loadProfile(target)
      .then((result) => {
        if (active) loaded(result);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [kind, id, attempt]);
  const user = details?.user ? { ...cachedUser, ...details.user } : cachedUser,
    chat = details?.chat ? { ...cachedChat, ...details.chat } : cachedChat;
  const group = details?.group
      ? { ...cachedGroup, ...details.group }
      : cachedGroup,
    full = details?.full;
  const name =
    chat?.title ||
    [user?.first_name, user?.last_name].filter(Boolean).join(" ");
  const avatar: TD | undefined =
    (chat && { ...chat, photo: chat.photo || user?.profile_photo }) ||
    (user && {
      id: user.id,
      title: name,
      photo: user.profile_photo,
      type: { "@type": "chatTypePrivate", user_id: user.id },
    });
  const username =
    (user || group)?.usernames?.active_usernames?.[0] ||
    (user || group)?.username;
  const about = [full?.bio?.text, full?.description].find(
    (v) => typeof v === "string" && v.trim(),
  );
  const count = group?.member_count ?? full?.member_count;
  const phone =
    typeof user?.phone_number === "string" && user.phone_number
      ? "+" + user.phone_number.replace(/^\+/, "")
      : "";
  async function openChat(media = false) {
    if (openPending.current) return;
    openPending.current = true;
    busy(true);
    setFeedback("");
    try {
      const session = active();
      let selected = chat;
      if (!selected && user?.id)
        selected = await query(
          "createPrivateChat",
          { user_id: user.id, force: false },
          session,
        );
      active(session);
      if (!mounted.current || useAppStore.getState().modal !== route) return;
      if (!selected?.id) throw Error(label("unavailable"));
      set((s) => ({
        chats: {
          ...s.chats,
          [selected!.id]: { ...s.chats[selected!.id], ...selected },
        },
        modal: "",
      }));
      select(selected.id);
      if (media) set({ modal: "chatMedia" });
    } catch (e) {
      if (mounted.current) setFeedback(String(e));
    } finally {
      openPending.current = false;
      if (mounted.current) busy(false);
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      if (mounted.current) setFeedback(label("copied"));
    } catch {
      if (mounted.current) setFeedback(label("copyFailed"));
    }
  }
  return (
    <div className="profile-card">
      <h2>{label(kind === "me" ? "me" : "profile")}</h2>
      {avatar && (
        <div className="profile-hero">
          <Avatar chat={avatar} interactive={false} />
          <h3>
            {name}
            {isVerified(user || group) && (
              <BadgeCheck className="verified" size={19} />
            )}
          </h3>
          <p>{conversationStatus(avatar, user, Date.now(), group, language)}</p>
        </div>
      )}
      {avatar && (
        <div className="profile-actions">
          <button
            className="profile-primary"
            disabled={waiting}
            onClick={() => void openChat()}
          >
            {kind === "me" ? <Bookmark /> : <MessageCircle />}
            <span>{label(kind === "me" ? "saved" : "message")}</span>
          </button>
          {kind === "me" ? (
            <button onClick={() => set({ modal: "settings" })}>
              <Settings2 />
              <span>{label("settings")}</span>
            </button>
          ) : (
            <button disabled={waiting} onClick={() => void openChat(true)}>
              <Images />
              <span>{label("media")}</span>
            </button>
          )}
          {username && (
            <button onClick={() => void copy("https://t.me/" + username)}>
              <Link />
              <span>{label("copyLink")}</span>
            </button>
          )}
        </div>
      )}
      {(username || about || phone || Number(count) > 0) && (
        <dl className="profile-details">
          {username && (
            <div>
              <AtSign />
              <dt>{label("username")}</dt>
              <dd>
                @{username}
                <button
                  className="profile-copy"
                  aria-label={label("copyUsername")}
                  onClick={() => void copy("@" + username)}
                >
                  <Copy size={16} />
                </button>
              </dd>
            </div>
          )}
          {phone && (
            <div>
              <Phone />
              <dt>{label("phone")}</dt>
              <dd>
                {phone}
                <button
                  className="profile-copy"
                  aria-label={label("copyPhone")}
                  onClick={() => void copy(phone)}
                >
                  <Copy size={16} />
                </button>
              </dd>
            </div>
          )}
          {about && (
            <div>
              <Info />
              <dt>{label("about")}</dt>
              <dd>{about}</dd>
            </div>
          )}
          {Number(count) > 0 && (
            <div>
              <UsersRound />
              <dt>{label("members")}</dt>
              <dd>{Number(count).toLocaleString()}</dd>
            </div>
          )}
        </dl>
      )}
      {feedback && (
        <small role="status" className="profile-feedback">
          {feedback}
        </small>
      )}
      {failed ? (
        <div className="media-feedback" role="status">
          {label("unavailable")}{" "}
          <button onClick={() => retry((n) => n + 1)}>{label("retry")}</button>
        </div>
      ) : (
        !details && <small role="status">{label("loading")}</small>
      )}
    </div>
  );
}
