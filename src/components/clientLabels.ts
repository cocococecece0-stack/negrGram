import { lang } from "../workspace/locale";
import { useAppStore } from "../store/useAppStore";
const labels = {
  me: ["Мой профиль", "Мій профіль", "My profile"],
  profile: ["Профиль", "Профіль", "Profile"],
  message: ["Написать", "Написати", "Message"],
  saved: ["Избранное", "Збережене", "Saved messages"],
  settings: ["Настройки", "Налаштування", "Settings"],
  media: ["Медиа", "Медіа", "Media"],
  phone: ["Телефон", "Телефон", "Phone"],
  copyLink: ["Ссылка", "Посилання", "Link"],
  copyUsername: ["Скопировать юзернейм", "Копіювати ім’я", "Copy username"],
  copyPhone: ["Скопировать телефон", "Копіювати телефон", "Copy phone"],
  copied: ["Скопировано", "Скопійовано", "Copied"],
  copyFailed: [
    "Не удалось скопировать",
    "Не вдалося скопіювати",
    "Could not copy",
  ],
  details: ["Информация", "Інформація", "Details"],
  about: ["Описание", "Опис", "About"],
  username: ["Имя пользователя", "Ім’я користувача", "Username"],
  members: ["Участники", "Учасники", "Members"],
  loading: ["Загрузка…", "Завантаження…", "Loading…"],
  retry: ["Повторить", "Повторити", "Retry"],
  cancel: ["Отмена", "Скасувати", "Cancel"],
  close: ["Закрыть", "Закрити", "Close"],
  send: ["Отправить", "Надіслати", "Send"],
  sending: ["Отправка…", "Надсилання…", "Sending…"],
  queueLimit: [
    "Можно подготовить до 10 вложений за раз.",
    "Можна підготувати до 10 вкладень за раз.",
    "You can prepare up to 10 attachments at once.",
  ],
  captionLimit: [
    "Подпись не должна быть длиннее 1024 символов.",
    "Підпис має містити не більше 1024 символів.",
    "Caption must be at most 1024 characters.",
  ],
  historyLoading: [
    "Загружаем историю Telegram…",
    "Завантажуємо історію Telegram…",
    "Loading Telegram history…",
  ],
  historyEmpty: [
    "Telegram пока не вернул сообщения.",
    "Telegram поки не повернув повідомлення.",
    "Telegram has not returned messages yet.",
  ],
  historyRetry: ["Обновить историю", "Оновити історію", "Reload history"],
  historyUnavailable: [
    "Не удалось получить историю Telegram.",
    "Не вдалося отримати історію Telegram.",
    "Couldn’t retrieve Telegram history.",
  ],
  caption: ["Подпись к вложению", "Підпис до вкладення", "Attachment caption"],
  attachment: ["Прикрепить файл", "Прикріпити файл", "Attach file"],
  asFile: ["Как файл", "Як файл", "As a file"],
  stickers: ["Стикеры", "Наліпки", "Stickers"],
  emoji: ["Эмодзи", "Емодзі", "Emoji"],
  emptyStickers: [
    "Здесь появятся ваши недавние стикеры Telegram.",
    "Тут з’являться ваші недавні наліпки Telegram.",
    "Your recent Telegram stickers appear here.",
  ],
  emptyGifs: [
    "Здесь появятся ваши сохранённые GIF из Telegram.",
    "Тут з’являться ваші збережені GIF із Telegram.",
    "Your saved Telegram GIFs appear here.",
  ],
  unavailable: [
    "Не удалось загрузить данные.",
    "Не вдалося завантажити дані.",
    "Couldn’t load this content.",
  ],
  playback: [
    "Не удалось открыть запись на этом устройстве.",
    "Не вдалося відкрити запис на цьому пристрої.",
    "This device couldn’t play the recording.",
  ],
  errorSend: [
    "Не удалось отправить.",
    "Не вдалося надіслати.",
    "Couldn’t send.",
  ],
  private: ["Личный аккаунт", "Особистий акаунт", "Personal account"],
} as const;
export function useClientLabels() {
  const language = useAppStore((s) => lang(s.settings.language));
  return (key: keyof typeof labels) =>
    labels[key][language === "en" ? 2 : language === "uk" ? 1 : 0];
}
