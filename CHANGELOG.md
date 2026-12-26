# Changelog

## 1.4.4 — Conversation recovery & update preview
- Preserve restored TDLib chat positions and reload actual IDs after initial synchronization. Retry an initially empty history with a bounded account-scoped request. Do not delete accounts, TDLib databases or local archives.
- Send real TDLib photo/document captions from clipboard attachments, file selection and photo albums; retain the text on cancellation/error.
- Full-height profile drawer with supplied contact/group information and real chat, media, Saved Messages and copy actions.
- Restore panel transparency and backdrop blur for dialog/settings surfaces. Reduced dimming and surface-specific contrast; keep flat performance fallback.
- In-app update check and bounded official GitHub download with SHA-256 manifest verification and explicit OS installer handoff. No silent execution; checksums are not publisher signatures. Windows updates in place via the verified installer; macOS/Linux retain OS-mediated installation.
- No changes to stable main or account data formats.

## 1.4.3 — Media & Profiles Preview

- Исправлены типы TDLib для отправки фото, альбомов и документов; добавлена отправка вставленных из буфера и перетащенных файлов только после явного подтверждения.
- Исправлен доступ к известным файлам профилей и медиакеша с сохранением изоляции аккаунтов; корректные MIME для медиаплеера.
- Просмотр своего профиля и профилей собеседников/отправителей, настоящие сохранённые GIF и стикеры Telegram.
- Локальный резервный Opus-декодер; компактные настройки, корректные слои и плавные переходы чатов с Reduced Motion.
- Прокси до входа и остальные функции предыдущей Preview сохраняются.

## 1.4.2 — Прокси с первого экрана

- SOCKS5 или MTProto можно указать до ключей приложения и номера телефона. Запрос списка не блокирует ввод, а смена этапа входа не сбрасывает форму.
- Отложенная настройка не включает сеть, отделена от подтверждённого маршрута и доступна для отмены. Ошибка прокси не отправляет номер напрямую.
- Регрессии: пустое начальное состояние, ручные ключи, отмена очереди, включение перед номером и ранний addProxy на реальной библиотеке TDLib без внешнего сервера.

## 1.4.1 — Proxy Preview

- SOCKS5 и MTProto через нативный TDLib: настройка до входа и после авторизации, импорт стандартных proxy-ссылок, проверка задержки, включение и отключение.
- Изоляция прокси между профилями и отсутствие автоматической отправки адресов/секретов сторонним сервисам.
- Тесты интерфейса и реального TDLib без подключения к публичным прокси.

## 1.4.0 — Ultimate milestone (кандидат)

- GPU-оптика negrGlass, Studio, палитры и безопасный импорт темы.
- Реальные действия переписки: реакции, цитаты, форматирование, пересылка, опросы, альбомы, инспектор.
- Локальная приватность, улучшенная проверка обычных сообщений, зашифрованный архив, diff и экспорт.
- Command Center, Focus, Panic, Media Center, рабочие вкладки и вторичная панель чтения.
- RU/UK/EN в ключевых пользовательских модулях, новая иконка.
- Усиленные IPC/PIN/сессии, подтверждённый выход с изоляцией старых данных, автозапуск, проверка контрольных сумм.
- Ленивые модальные модули, расширенные браузерные и нативные тесты.

Точный статус и оставшиеся ограничения — [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).
Это кандидат, не заявление о завершении всех Ultimate-функций.

## 1.3.0

- Compact Telegram-style desktop layout and configurable CSS frosted glass.
- TDLib avatar downloads with file-identity tracking and safe fallback;
  thumbnail and full-size media pipeline.
- Message grouping, search, reply/edit, local archive and multiprofile regression coverage.

## 1.2.1

- Serialized, correlated authorization requests and account-generation fencing.
- Automated cross-platform installer builds with release checksums.
