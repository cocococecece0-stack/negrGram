import { useEffect, useState } from "react";
import { AtSign, Info, UsersRound, BadgeCheck } from "lucide-react";
import { loadProfile } from "../store/profiles";
import { set, useAppStore, type TD } from "../store/useAppStore";
import { Avatar } from "./ChatList";
import { conversationStatus, groupKey, isVerified } from "./chatPresentation";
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
  const [details, loaded] = useState<Awaited<ReturnType<typeof loadProfile>>>();
  const [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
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
  const user = details?.user || cachedUser,
    chat = details?.chat || cachedChat;
  const group = details?.group || cachedGroup,
    full = details?.full;
  const name =
    chat?.title ||
    [user?.first_name, user?.last_name].filter(Boolean).join(" ");
  const avatar: TD | undefined =
    chat ||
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
      {(username || about || Number(count) > 0) && (
        <dl>
          {username && (
            <div>
              <AtSign />
              <dt>{label("username")}</dt>
              <dd>@{username}</dd>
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
