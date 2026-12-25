export const labels = {
  title: ["Настройки прокси", "Налаштування проксі", "Proxy settings"],
  open: ["Настроить прокси", "Налаштувати проксі", "Configure proxy"],
  route: ["Выбранный маршрут", "Вибраний маршрут", "Selected route"],
  direct: ["Напрямую", "Напряму", "Direct connection"],
  via: ["Через прокси", "Через проксі", "Via proxy"],
  account: ["Для аккаунта", "Для облікового запису", "For account"],
  trusted: [
    "Используйте доверенный сервер: его владелец видит ваш IP-адрес. Это не системный VPN.",
    "Використовуйте довірений сервер: його власник бачить вашу IP-адресу. Це не системний VPN.",
    "Use a trusted server: its operator can see your IP address. This is not a system VPN.",
  ],
  early: [
    "Прокси можно указать прямо сейчас, до ввода номера и без соединения с Telegram.",
    "Проксі можна вказати вже зараз, до введення номера й без з’єднання з Telegram.",
    "Set a proxy now, before entering a phone number or connecting to Telegram.",
  ],
  staged: [
    "Прокси в очереди, но ещё не включён. Вернитесь ко входу. Если нужны ключи приложения, введите их. Номер пока не нужен.",
    "Проксі в черзі, але ще не ввімкнено. Поверніться до входу. Якщо потрібні ключі застосунку, введіть їх. Номер поки не потрібен.",
    "Proxy queued, not yet enabled. Return to sign-in and enter app credentials if requested. You do not need a phone number yet.",
  ],
  applying: [
    "TDLib применяет прокси…",
    "TDLib застосовує проксі…",
    "TDLib is applying this proxy…",
  ],
  back: ["Вернуться ко входу", "Повернутися до входу", "Return to sign-in"],
  already_applying: [
    "Настройка уже применяется. Проверьте выбранный маршрут.",
    "Налаштування вже застосовується. Перевірте вибраний маршрут.",
    "Setup has already started. Check the selected route.",
  ],
  route_pending: [
    "Дождитесь завершения настройки прокси.",
    "Дочекайтеся завершення налаштування проксі.",
    "Wait for the pending proxy change.",
  ],
  route_failed: [
    "Прокси не подтверждён. Проверьте настройки или выберите прямое подключение.",
    "Проксі не підтверджено. Перевірте налаштування або виберіть пряме з’єднання.",
    "Proxy not confirmed. Reconfigure it or explicitly choose a direct connection.",
  ],
  choose_direct: [
    "Подключаться напрямую",
    "Підключатися напряму",
    "Use a direct connection",
  ],
  known: ["Сохранённые прокси", "Збережені проксі", "Saved proxies"],
  chosen: ["Включён", "Увімкнено", "Enabled"],
  add: ["Добавить прокси", "Додати проксі", "Add proxy"],
  addUse: ["Сохранить и включить", "Зберегти й увімкнути", "Save and enable"],
  enable: ["Включить", "Увімкнути", "Enable"],
  disable: ["Отключить", "Вимкнути", "Disable"],
  ping: ["Проверить задержку", "Перевірити затримку", "Check latency"],
  remove: ["Удалить", "Видалити", "Remove"],
  confirm: [
    "Удалить из этого аккаунта?",
    "Видалити з цього облікового запису?",
    "Remove from this account?",
  ],
  warningActive: [
    "После удаления соединение станет прямым.",
    "Після видалення з’єднання стане прямим.",
    "Removing the enabled proxy switches to a direct connection.",
  ],
  cancel: ["Отмена", "Скасувати", "Cancel"],
  close: ["Закрыть", "Закрити", "Close"],
  loading: ["Запрос к TDLib…", "Запит до TDLib…", "Waiting for TDLib…"],
  refresh: ["Обновить список", "Оновити список", "Refresh list"],
  editor: ["Новый прокси", "Новий проксі", "New proxy"],
  paste: ["Ссылка Telegram", "Посилання Telegram", "Telegram proxy link"],
  parse: ["Заполнить", "Заповнити", "Fill fields"],
  kind: ["Тип", "Тип", "Type"],
  host: ["Сервер", "Сервер", "Server"],
  port: ["Порт", "Порт", "Port"],
  user: [
    "Логин (необязательно)",
    "Логін (необов’язково)",
    "Username (optional)",
  ],
  pass: [
    "Пароль (необязательно)",
    "Пароль (необов’язково)",
    "Password (optional)",
  ],
  secret: ["Секрет MTProto", "Секрет MTProto", "MTProto secret"],
  ms: ["мс", "мс", "ms"],
  invalid_link: [
    "Нужна ссылка t.me/proxy, t.me/socks или tg://proxy, tg://socks с параметрами сервера.",
    "Потрібне посилання t.me/proxy, t.me/socks або tg://proxy, tg://socks із параметрами сервера.",
    "Paste a t.me/proxy, t.me/socks, tg://proxy or tg://socks link with server parameters.",
  ],
  invalid_host: [
    "Введите IP-адрес или имя сервера без протокола и пути.",
    "Введіть IP-адресу або ім’я сервера без протоколу та шляху.",
    "Enter a server IP address or hostname without a protocol or path.",
  ],
  invalid_port: [
    "Укажите порт от 1 до 65535.",
    "Укажіть порт від 1 до 65535.",
    "Choose a port between 1 and 65535.",
  ],
  invalid_auth: [
    "Проверьте логин и пароль SOCKS5 (до 255 байт каждый).",
    "Перевірте логін і пароль SOCKS5 (до 255 байтів кожен).",
    "Check the SOCKS5 username and password (up to 255 bytes each).",
  ],
  invalid_secret: [
    "Введите секрет MTProto из настроек сервера.",
    "Введіть секрет MTProto з налаштувань сервера.",
    "Enter the MTProto secret provided by the server operator.",
  ],
  initialization_required: [
    "Прокси можно включить после настройки ключей приложения, ещё до ввода номера телефона.",
    "Проксі можна ввімкнути після налаштування ключів застосунку, ще до введення номера телефону.",
    "Set up the app credentials first. You can then enable a proxy before entering your phone number.",
  ],
  no_longer_current: [
    "Сеанс изменился. Откройте настройки прокси заново.",
    "Сеанс змінився. Відкрийте налаштування проксі знову.",
    "The session changed. Reopen proxy settings.",
  ],
  not_found: [
    "Этот прокси больше не сохранён. Обновите список.",
    "Цей проксі вже не збережено. Оновіть список.",
    "This proxy is no longer saved. Refresh the list.",
  ],
  ping_failed: [
    "Нет ответа от прокси. Проверьте адрес, параметры и доступность сервера.",
    "Немає відповіді від проксі. Перевірте адресу, параметри та доступність сервера.",
    "No reply from the proxy. Check its address, settings and availability.",
  ],
  invalid_proxy: [
    "TDLib отклонила параметры прокси. Проверьте поля.",
    "TDLib відхилила параметри проксі. Перевірте поля.",
    "TDLib rejected the proxy settings. Check the fields.",
  ],
  unexpected_response: [
    "Не удалось прочитать ответ TDLib. Обновите список.",
    "Не вдалося прочитати відповідь TDLib. Оновіть список.",
    "Could not read the TDLib response. Refresh the list.",
  ],
  unavailable: [
    "TDLib не выполнила запрос. Проверьте сеть и повторите.",
    "TDLib не виконала запит. Перевірте мережу та повторіть.",
    "TDLib could not complete the request. Check the network and retry.",
  ],
  timeout: [
    "Ответ не получен. Обновите список, прежде чем повторять действие.",
    "Відповіді немає. Оновіть список, перш ніж повторити дію.",
    "No response yet. Refresh the list before repeating the action.",
  ],
} as const;
export type Label = keyof typeof labels;
export function errorKey(value: unknown): Label {
  const key = value instanceof Error ? value.message : "";
  return Object.hasOwn(labels, key) ? (key as Label) : "unavailable";
}
