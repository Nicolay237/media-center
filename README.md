# Медиа-центр — онлайн-запись

Клиент выбирает в календаре свободный день и время, оставляет имя и телефон, и запись сохраняется.

- **backend/** — FastAPI + SQLAlchemy + SQLite
- **frontend/** — React + Vite + `@material/web` (M3) с палитрой и анимациями в стиле M3 Expressive

## Запуск

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python -m uvicorn app.main:app --port 8010 --reload
```

```powershell
cd frontend
npm install
npm run dev
```

Сайт откроется на http://127.0.0.1:5180, а запросы `/api` проксируются на бэкенд
(адрес бэкенда можно сменить переменной `API_URL`). Для прода см. раздел «Продакшен».

Тесты бэкенда: `cd backend; .venv\Scripts\python -m pytest`

## Админка

Адрес — http://127.0.0.1:5180/admin. Пароль задаётся в `backend/.env`:

```
MC_ADMIN_PASSWORD=ваш-пароль
```

Пока пароль не задан, админка отключена. Шаблон файла — `backend/.env.example`.
На сайт в админку ведёт кнопка «Войти» в шапке.

Вход защищён от подбора: после 5 неверных паролей за 15 минут вход с этого IP блокируется
до конца окна (`429` с заголовком `Retry-After`, на странице входа — таймер). Лимиты меняются
через `MC_LOGIN_MAX_ATTEMPTS` и `MC_LOGIN_WINDOW_MINUTES`. Счётчик хранится в памяти процесса:
если бэкенд стоит за обратным прокси, запускайте uvicorn с `--proxy-headers`, иначе все
клиенты будут выглядеть как один IP.

В админке:
- **Записи** — список по дням, фильтры (предстоящие / сегодня / 7 дней / прошедшие), отмена и возврат записи;
- **Расписание** — рабочие часы по каждому дню недели, длительность окна, на сколько дней вперёд
  открыта запись и за сколько до начала её закрывать. Изменения сразу видны клиентам.

По умолчанию: пн–пт 9:00–21:00, окна по 30 минут, запись на 30 дней вперёд, не позже чем за час.

## Переменные окружения

| Переменная | По умолчанию | Что задаёт |
|---|---|---|
| `MC_ADMIN_PASSWORD` | — | пароль админки |
| `MC_TIMEZONE` | `Europe/Moscow` | часовой пояс центра |
| `MC_DATABASE_URL` | `sqlite:///backend/mediacenter.db` | база данных |
| `MC_SECRET_KEY` | случайный при запуске | ключ подписи токенов админки; без него после перезапуска нужно войти заново |
| `MC_LOGIN_MAX_ATTEMPTS` / `MC_LOGIN_WINDOW_MINUTES` | `5` / `15` | лимит неудачных попыток входа |
| `MC_BOOKING_MAX_PER_HOUR` | `10` | новых записей с одного IP в час (антиспам) |
| `MC_BOOKING_MAX_PER_PHONE` | `3` | активных будущих записей на один телефон |
| `MC_STATIC_DIR` | `frontend/dist` | откуда раздавать собранный сайт |
| `MC_DOCS_ENABLED` | `true` | Swagger на `/docs` (в проде выключить) |
| `MC_CORS_ORIGINS` | dev-адреса | нужен, только если фронт на другом домене |

## Продакшен

Бэкенд сам раздаёт собранный фронтенд, поэтому в проде это **один процесс и один домен**:
`/api/*` — API, всё остальное (`/`, `/admin`) — сайт.

Через Docker:

```powershell
copy backend\.env.example backend\.env   # задать MC_ADMIN_PASSWORD и MC_SECRET_KEY
docker compose up -d --build
```

Контейнер слушает `127.0.0.1:8000`, база лежит в томе `mediacenter-data` (`/data/mediacenter.db`).
Снаружи поставьте nginx или Caddy с HTTPS, например Caddy:

```
zapis.example.ru {
    reverse_proxy 127.0.0.1:8000
}
```

Без Docker: `npm --prefix frontend run build`, затем
`uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --proxy-headers`.

Что важно:
- **Один воркер.** SQLite и счётчик попыток входа живут в одном процессе — не запускайте `--workers N`.
- **`--proxy-headers` только за своим прокси**, который перезаписывает `X-Forwarded-For`,
  иначе клиент сможет подделать IP и обойти лимит попыток входа.
- **Бэкапы:** достаточно копировать файл базы, например
  `sqlite3 /data/mediacenter.db ".backup /backups/mediacenter-$(date +%F).db"` по cron.
- Проверка живости — `GET /api/health`.

## API

- `GET /api/config` — параметры расписания и доступный диапазон дат
- `GET /api/availability?from=YYYY-MM-DD&to=YYYY-MM-DD` — слоты по дням (не больше 62 дней)
- `POST /api/bookings` — `{start, name, phone, email?, comment?}` → `201`; если слот уже занят → `409`
- `POST /api/admin/login` — `{password}` → токен; остальные `/api/admin/*` требуют `Authorization: Bearer <токен>`
- `GET /api/admin/bookings?from&to`, `PATCH /api/admin/bookings/{id}` — `{status}`
- `GET` / `PUT /api/admin/schedule`

Одно время может занять только одна запись: занятость проверяется по пересечению интервалов
(поэтому смена длины окна не ломает старые записи), а уникальный индекс в БД не даёт двум
одновременным запросам создать двойную запись. Для будущего подтверждения записей
уже есть статус `pending`.
