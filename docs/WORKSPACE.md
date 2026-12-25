# Workspace, commands and Focus

* Ctrl/Cmd+K opens the keyboard command palette. Search the current profile’s
  chats or contacts, type a local tag such as `#Design`, open settings, apply a
  Studio preset or switch profile. An explicit `@username` lookup queries
  Telegram only when selected. Results and late replies are session-scoped.
* Right-click a chat for local pinning, tabs or Focus. Ctrl/Cmd-click selects
  multiple rows. Reorder chat tabs by dragging. Telegram's server pins/order
  and text draft previews are read separately from these local settings.
* In settings, **Focus** limits the chat list and native notification delivery
  to an explicit allow-list. An empty allow-list shows no chats and delivers
  no incoming-message notifications. It does not change server mute settings.
* **Workspace** (header menu or palette) stores notes and tags for a chat and
  reusable draft templates. Inserting a template never sends it. Reminders
  surface *in the unlocked app* and reappear after reopening until removed.
  There is no OS wake-up or delivery while the program is closed.
* Notes, tags, template bodies and reminder dates are held in the account’s
  existing AES-GCM vault in SQLite. They are unavailable without its OS key.
  They are not included in general settings export. At most 200 entries per
  account, 2,048 characters per entry; tags are capped at 36 characters.
* Ctrl/Cmd+Shift+L (or P, configurable) invokes the native panic shield while
  the app has keyboard focus. Without a configured PIN this is a privacy
  curtain, not authentication. Ctrl/Cmd+Shift+G toggles local Ghost privacy.
* The Media Center filters **loaded, eligible history in the selected chat**,
  not every file on Telegram. It shows file name, size, available inline
  thumbnail, download progress and native cache statistics for the active
  account. Explicit downloads/cancellation use TDLib. It excludes deleted,
  expiring, protected and secret content. Navigate to the original message to
  view or play it. It does not enumerate arbitrary filesystem paths.
* Settings search is available in Russian, Ukrainian and English. The shell,
  command palette, workspace, sign-in labels and chat presence have three
  locales; this is not a claim that every pre-existing string has been translated.
* **Split conversation** (header menu or palette, 1080 px and wider) displays a
  second ordinary chat in a read-only text pane. It requests native TDLib
  history in pages of 40, virtualizes up to 120 messages and applies live
  edits/deletions. The primary composer stays on its own chat. Only visible
  incoming rows on a focused, unobscured pane trigger read acknowledgements.
  Closing, locking or switching accounts retires the pane. Multi-window
  sessions, cross-device workspace sync and system-wide hotkeys are not implied.
