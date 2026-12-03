# AIRI × НИЯУ МИФИ CV Hackathon (4–6 декабря)

Репозиторий команды для решения кейса AIRI × ИИКС НИЯУ МИФИ.

## Быстрый старт (после настройки проекта)

```powershell
# 1. Установка зависимостей (Python 3.11 через uv)
uv sync

# 2. Проверка качества кода и автотестов
uv run ruff check .
uv run pytest -v

# 3. Сборка фронтенда и запуск сервиса (UI + FastAPI на одном порту)
npm --prefix frontend run build
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

После запуска сервис доступен локально (и без Wi-Fi) на `http://localhost:8000`, Swagger API — на `http://localhost:8000/docs`.
