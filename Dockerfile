# --- 1. Сборка фронтенда ---
FROM node:24-alpine AS frontend
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- 2. Бэкенд + раздача собранного сайта ---
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    MC_DATABASE_URL=sqlite:////data/mediacenter.db \
    MC_STATIC_DIR=/app/static \
    MC_DOCS_ENABLED=false
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=frontend /src/dist ./static
RUN useradd --system --uid 10001 app && mkdir /data && chown app /data
USER app
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health')"
# Один воркер: SQLite и ограничитель попыток входа живут в одном процессе.
# --proxy-headers: реальный IP клиента из X-Forwarded-For. Порт публикуется только на 127.0.0.1,
# поэтому доверять можно любому подключившемуся (это ваш nginx/Caddy). Иначе сузьте FORWARDED_ALLOW_IPS.
ENV FORWARDED_ALLOW_IPS="*"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers"]
