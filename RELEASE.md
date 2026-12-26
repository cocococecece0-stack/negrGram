## negrGram 1.4.4 — Conversation recovery & update preview

Bug-fix preview for `proxy-update`. See CHANGELOG. Use the official release only. The update workflow verifies the SHA-256 manifest and hands off to the OS installer; it does not guarantee a publisher signature. No account/session data migration is required. Real live-account and cross-platform update installation still need device testing.

## negrGram 1.4.3 — Media & Profiles Preview

Предварительный выпуск по результатам пользовательского тестирования 1.4.2. Стабильный 1.3.0 остаётся без изменений.

- **Медиа:** корректные вложенные типы TDLib для выбора фото/альбома и документов. Вставка изображения или файла (Ctrl+V), drag-and-drop и подтверждение перед отправкой.
- **Аватарки и профили:** чтение разрешённых файлов конкретной сессии из профильного кеша TDLib; собственный профиль, профиль собеседника/отправителя и сведения о группе.
- **Голосовые, GIF и стикеры:** правильные MIME, локальная резервная декодировка Opus, сохранённые GIF и стикеры из Telegram; для недоступного TGS-рендера используется миниатюра.
- **Интерфейс:** исправления наложений и переполнения, контекстное меню, аккуратные переходы между чатами и Reduced Motion.
- **Безопасность:** данные и сессии остаются локальными; ранняя настройка прокси, PIN и локальные функции архива сохранены.

Точные результаты тестирования и ограничения приведены в IMPLEMENTATION_STATUS.md. Реальная отправка через аккаунт тестера и доступ к Telegram из РФ не проверялись в облачном окружении; нужна повторная проверка на его устройстве. Сборки публикуются только после CI.
