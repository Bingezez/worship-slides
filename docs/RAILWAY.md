# Railway

Проєкт `worship-slides`, сервіси: `app` (Caddy + web + api + worker в одному контейнері, том `/data`),
`Postgres`, `Redis`. Адреса: https://app-production-1a13f484.up.railway.app

- Оновити сайт: `railway up -s app` з кореня репозиторію (збирається `Dockerfile`, 6–8 хв).
- Що не вантажиться на Railway — у `.railwayignore`.
- Змінні сервісу `app`: `railway variables -s app`. Реєстрацію нових команд вимкнено (`ALLOW_REGISTRATION=false`).
- Бот Telegram працює на Railway; у локальному `.env` його токен закоментовано (два сервери з одним ботом конфліктують).
- Локальна копія і Railway — окремі бази: зміни в одній не з'являються в іншій.
- Перенесення даних на новий сервер: тимчасово задати `RESTORE_TOKEN` (≥ 32 символи) — відкриються
  `PUT /api/v1/storage/restore/*` і `POST /api/v1/storage/restore-data`; після перенесення змінну видалити.
