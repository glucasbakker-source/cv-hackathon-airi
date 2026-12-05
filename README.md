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

## Источники обучающих данных

Открытая часть `train` использует фотографии и разметку из разделов `validation` и `test` набора Open Images V7. Авторы датасета просят ссылаться на работу Kuznetsova et al., IJCV 2020. [Open Images V7, описание и публикации](https://storage.googleapis.com/openimages/web/factsfigures_v7.html)

Google LLC выпускает разметку под CC BY 4.0. Open Images указывает CC BY 2.0 для изображений. Лицензии отдельных фото проверяются по метаданным источника. [Лицензии Open Images V7](https://storage.googleapis.com/openimages/web/factsfigures_v7.html#licenses)

Для Exp 2 также используется отфильтрованная разметка LVIS v1.0 (Gupta, Dollár, Girshick, CVPR 2019) с кросс-проверкой по COCO 2017. Разметка LVIS и COCO распространяется по CC BY 4.0. Фотографии LVIS взяты из COCO, права на них определяются условиями Flickr и лицензией каждого изображения. [LVIS v1.0](https://github.com/lvis-dataset/lvis-api) · [Лицензия разметки LVIS](https://rcac-docs.s3-hosted.rcac.purdue.edu/datasets/ai/LVIS) · [Условия COCO](https://cocodataset.org/dataset/termsofuse.htm)
