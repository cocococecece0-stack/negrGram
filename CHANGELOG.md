# Changelog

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
