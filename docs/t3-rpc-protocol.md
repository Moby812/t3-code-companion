# Родной RPC T3 Code 0.1.17

Контракт проверен по установленному серверному пакету T3 Code 0.1.17 и живой локальной сессии. Это внутренняя реализация, не обещание стабильного публичного API. Не копируйте токены из T3 Desktop или MCP; не публикуйте коды сопряжения. Основной код: `src/main/t3-rpc-adapter.ts`, `src/main/mcp-session.ts`, `src/main/shell-events.ts`, `src/shared/rpc-approval.ts`.

## Авторизация

- Штатная одноразовая ссылка/код подключения создаётся владельцем в Settings → Sharing & access → Authorized clients → Create link.
- Приложение выполняет стандартный обмен `POST /oauth/token` с `grant_type=urn:ietf:params:oauth:grant-type:token-exchange`, `subject_token_type=urn:t3:params:oauth:token-type:environment-bootstrap`, запрашивает только `orchestration:read orchestration:operate`. В ответе проверяются точный набор scope, тип Bearer и срок действия. Токен хранится отдельно от MCP.
- `POST /api/auth/websocket-ticket/rpc` с Bearer выдаёт короткоживущий билет; WebSocket `/ws?orchestrationProtocol=2&wsTicket=…`. Адрес совпадает с локальным origin T3, переадресации запрещены. Не помещайте сам Bearer-токен в WebSocket URL.
- MCP-сессии имеют отдельную аудиторию и намеренно отклоняются на адресах вне `/mcp` (включая получение WebSocket-билета). Увеличение scope MCP не решает эту проблему.

## Применяемые методы

| Метод | Назначение |
| --- | --- |
| `server.probe`, `server.getConfig` | Проверка, версия окружения, доступные провайдеры/модели и параметры |
| `GET /api/orchestration/shell` | Список проектов и тредов, начальный/резервный снимок |
| `orchestration.subscribeShell` | snapshot/synchronized, обновления и удаление проекта/треда, отклик на смену активного запуска |
| `orchestration.subscribeThread`, `orchestration.getThreadProjection` | События и проекция выбранного треда (runs, messages, runtimeRequests, turnItems) |
| `orchestration.searchThreads` | Поиск тредов |
| `projects.ensureScratch` | Штатная рабочая область No project |
| `orchestration.launchThread` | Создание задачи с действительной modelSelection/options, approval-required и reuseExistingThread:false; true допустимо только для уже созданного пустого треда, которого в сценарии «Новый тред» нет |
| `orchestration.dispatchCommand` / `message.dispatch` | Продолжение существующего треда; если активен запуск, постановка сообщения в очередь |
| `attachments.createUploadUrl`, `attachments.delete` | Временная загрузка изображения по локальному подписанному адресу и очистка неудачной загрузки |
| `orchestration.dispatchCommand` / `runtime-request.respond` | Ответ пользователя на конкретный активный запрос разрешения |

На уровне WebSocket подтверждены сообщения Effect RPC `Request` (id, tag, payload, headers), `Exit` (Success/Failure), `Chunk`/ `Ack`, `Ping`/ `Pong`, `Interrupt`. При разрыве связи подписка shell переподключается с возрастающей задержкой, получает свежий снимок, не воспроизводит отправленные команды.

## Ручные разрешения

Сопоставляется `runtimeRequests[]` с локальным элементом `visibleTurnItems[].item` типа `approval_request`: совпадают threadId, requestId и вид запроса, состояние должно оставаться pending/live. Проверяется полное описание, доступные one-time решения и отсутствие специальных условий. Перед отправкой выполняется повторное чтение проекции, сверка отпечатка запроса и выбранного треда. Допустимые отправляемые решения — только `accept` и `decline` после клика пользователя. `acceptForSession`, `acceptAlways` и изменение режима разрешений не используются. Неоднозначные запросы остаются доступны через ссылку на нативный экран T3.

## Проверка и совместимость

Живое соединение 0.1.17 подтвердило начальный snapshot и synchronized, чтение проектов, тредов, каталога моделей и проекции. Отправку текста через RPC подтвердил пользователь. Отправка с картинками, глубиной, решения по запросам, защита от устаревшего клика и работа UI проверяются в `test/rpc-adapter.test.cjs`, `test/rpc-approval.test.cjs`, `test/shell-events.test.cjs`, `test/rpc-settings-smoke.cjs`, `test/rpc-approval-smoke.cjs` с тестовыми данными. Реальные подтверждения автоматически не выполняются.

Сохранён исходный [снимок MCP-схемы](t3-mcp-schema.md) для резервного транспорта. При обновлении T3 сначала сверь фактический контракт, затем безопасно проверяй новую версию; не ослабляй авторизацию ради совместимости.
