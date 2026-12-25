# Local privacy and archive boundaries

The local privacy profile only changes what appears on **this installation**. It never intercepts read confirmations, typing/recording actions, opened-story events or playback receipts. Online presence follows foreground window activity. These limits are intentional: [Telegram API Terms §1.4](https://core.telegram.org/api/terms) explicitly prohibit misrepresenting these signals. Telegram and the user's other devices are not controlled by this client.

- **OFF**: no manual local profile. An independently configured schedule can still apply.
- **STEALTH**: hide text and drafts from ordinary chat list rows.
- **GHOST**: also silence this client's native incoming-message notifications.
- **CUSTOM**: choose either local behavior. Chat-ID exceptions and the schedule belong to the selected account. Times are UTC; the start is inclusive, end exclusive, and overnight intervals are supported.
- Automatic read receipts originate from actual visible message rows in the foreground unlocked conversation, not archive searches, fetching history or loading a background chat. Mark-as-read is an explicit user action.
- These are not anonymity features. An open chat, search results, a notification from another app, or the Telegram service may disclose information.

## Archive

Recording is off until enabled in settings; if the system credential store is unavailable, collection and decryption stay disabled. Only ordinary, actually received messages are candidates. Unknown chats, secret chats, chats forbidding content saving, and chats with auto-deletion are ineligible. An ordinary message must advertise TDLib's `can_be_saved`; TTL/self-destruct, secret media, ephemeral content/receiver/message identifiers, scheduled/sending objects and unsupported content kinds are excluded. A protected message update invalidates the stored content, attachment and prior versions for that message. Enabling chat-wide protection hides earlier eligible records; it does not destructively rewrite unrelated legacy archives. A fresh process must observe the chat again before displaying its archive.

The local copy stays on this device even if a sender later edits/deletes an eligible cloud message. Inform the other participants when appropriate. Detection time is the time this installation received the event, not an asserted server deletion time. Messages it never received cannot be recovered. Attachments are separately opt-in, only after TDLib downloads them; the archive does not fetch deleted media. Single file limit: 64 MiB. History shows the old and new text, with the changed span highlighted.

Each account has its own SQLite file and OS-keyring-managed key. Payloads, prior content versions and retained media are encrypted; IDs, event times, sizes, and SQLite metadata are not. This is not full-disk encryption. Legacy rows are preserved during schema migration; older records lacking sufficient permission evidence are not exposed. Unlimited storage and lifetime remain the default for existing installations. Opt-in limits prune oldest captures and associated versions/media. The size limit covers encrypted payload bytes, not SQLite indexes, temporary WAL contents or the system TDLib cache. Profile and database directories should remain on a protected volume.

The archive timeline filters by chat, event and text; export writes every matching eligible event in the selected filter, not just the visible page. JSON/HTML/TXT exports contain plaintext text/captions, IDs, content types and event timestamps, **not** file bytes, local paths, keys or TDLib database files. Save to a private destination. Explicit clear affects only this account's local archive, not Telegram, other accounts, previously exported files, workspace notes or TDLib's cache.

Native notifications are per account: system default, off, or soft. “Off” suppresses the notification entirely. “Soft” requests the OS resource `Glass` on macOS or `message-new-instant` on Linux; Windows uses its normal toast sound. Playback depends on the installed OS/desktop notification service, its settings and mute/focus state; it is not guaranteed.
