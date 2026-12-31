# Заявки www.kubrdom.ru → CRM и Telegram

POST `/api/website-lead` — узкий серверный вход с отдельным секретом `WEBSITE_LEAD_TOKEN`. Такой же секрет задан у Pages `kubrdom-site`. Его нет в браузере; общий ADMIN_TOKEN не используется. Отсутствие секрета закрывает ручку (404). Запросы сайта проходят origin/размер/согласие/телефон/honeypot/rate-limit на стороне Pages.

`src/website-leads.js` добавляет клиента в `crmClients`, стадия `new`, источник «Сайт КубрДом». Один requestId соответствует одному содержимому: повтор не создаёт дубль, другое содержимое с тем же ID отклоняется. CRM и `website_lead_outbox` записываются одной транзакцией с проверкой версии раздела; при конфликте повторяем с новым снимком. Другие разделы не меняются.

Уведомления идут в существующую группу продаж `TG_SALES_CHAT_ID` через `TG_SALES_BOT_TOKEN`. Worker проверяет очередь раз в пять минут отдельно от напоминаний и нейропродавца. При сбое доставка повторяется с задержкой; в редком случае неизвестного результата Telegram возможен повтор уведомления, но не клиента в CRM. Очередь хранит ID, сведения берутся из CRM. Удалённому клиенту уведомление не отправляется.

Сайт показывает успех только после подтверждённого сохранения в CRM; Telegram доставляется независимо. Названия целей сайта: `lead_received` и совместимая `lead_form` — подтверждённый приём, `lead_error` — ошибка, `sketch_received` — приём с эскизом. Эскиз остаётся в закрытом R2 сайта по ссылке 7 дней.

Тесты: `tools/test-website-leads.mjs` проверяет реальный SQLite: идемпотентность, откат CRM при сбое очереди, гонку с редактором, аутентификацию и повторы Telegram.

Cloudflare Free limits cron triggers per account. The three pre-existing evening triggers are consolidated as `0 16,17,18 * * *`; worker.scheduled reconstructs the original hourly cron string from scheduledTime before runReminders. Existing hours and reminder behavior are preserved. Morning remains separate. Total for this Worker: three triggers including website retry.

Telegram layout now uses `sales-workspace.js`: a pinned topic/card per real lead plus a contact; explicitly marked tests go to the service topic. The five-minute trigger also updates Today, migrates historical Avito cards and delivers callback reminders. See `sales-workspace.md`.

## Заявки «Ступеней»

Администратор открывает `/crm?pipeline=stupeni` либо переключатель «КубрДом / Ступени» в воронке. Канал не пишет в `crmClients`, общие чаты, очередь уведомлений или снимок портала. Совпадения телефонов игнорируются. Разрешений crm и marketing недостаточно.

На каждое чтение или сохранение `POST /api/crm/stupeni/grant` после авторизации выдаёт случайный одноразовый код для list либо save на 45 секунд. В `stupeni_grants` в D1 хранятся только хеш, операция и срок. Браузер обращается напрямую к `https://remont-biznes-klass.ru/stupeni-api.php` с X-Stupeni-Grant. Приёмник обменивает код через `POST /api/stupeni/redeem`, без тела заявки. Проверка и погашение выполняются одним DELETE. Токен портала остаётся на портале.

Карточки, заметки, сроки и этапы находятся на REG.RU в отдельной SQLite вне www. Код приёмника и публикация находятся в репозитории remont-biznes-klass. Этапы — new, contact, visit, estimate, won, lost. При конкурентной записи ответ 409 требует обновить список. Проверки — npm test -- stupeni и npm test -- crm-app.

После публикации Worker скрипт `tools/check-stupeni-workspace.mjs` проверяет оба одноразовых разрешения. Чтение погашается на портале без получения списка. Попытка сохранения без идентификатора даёт 422 после авторизации и 403 при повторе. Данные клиентов в CI не запрашиваются.

### Telegram для «Ступеней»

Проверка раз в минуту в `src/stupeni-notices.js`. Старые задания КубрДома, CRM и Авито по-прежнему выполняются каждые пять минут. При смене расписания Worker понимает также прежний триггер. Для доставки используется бот портала `TG_BOT_TOKEN` и только единственная личная привязка администратора `yuriy` из `tg_links`. При отключении пользователя, утрате прав, неоднозначности привязки или групповом чате доставка приостанавливается. В общую группу продаж ничего не уходит.

Одноразовый код с областью `notice` доступен только внутри Worker. Обмен с REG.RU ограничен операциями take и ack. В уведомлении — тип из списка допустимых значений, номер и кнопка «Открыть заявку в CRM» с фильтром по точному номеру. Заявка и номер телефона в D1 не копируются. После положительного ответа Telegram в `stupeni_notice_receipts` записывается квитанция по случайному ключу события. Повтор после потери ack подтверждает сохранённую доставку. При недоступности Telegram очередь на REG.RU сохраняет задание. Неопределённый исход при обрыве связи с самим Telegram до получения ответа может привести к повторному сообщению.

Проверки через `npm test -- stupeni scheduled-dispatch`. Тестовые вызовы в этом наборе изолированы от рабочих чатов.
