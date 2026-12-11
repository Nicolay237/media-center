from functools import cached_property
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Параметры запуска. Переопределяются переменными окружения с префиксом MC_
    или файлом backend/.env. Расписание (часы, слоты) настраивается в админке."""

    model_config = SettingsConfigDict(env_prefix="MC_", env_file=BACKEND_DIR / ".env", extra="ignore")

    database_url: str = f"sqlite:///{BACKEND_DIR / 'mediacenter.db'}"
    timezone: str = "Europe/Moscow"

    # Пароль входа в админку. Пока не задан — админка отключена.
    admin_password: str = ""
    # Ключ подписи токенов админки; по умолчанию выводится из пароля
    secret_key: str = ""
    admin_token_hours: int = 12
    # Не больше N неудачных попыток входа с одного IP за окно в M минут
    login_max_attempts: int = 5
    login_window_minutes: int = 15
    # Не больше N новых записей с одного IP в час и активных будущих записей на один телефон
    booking_max_per_hour: int = 10
    booking_max_per_phone: int = 3

    telegram_bot_token: str = ""
    telegram_bot_username: str = ""
    telegram_admin_chat_id: str = ""
    telegram_reminder_minutes: int = 1440

    cors_origins: list[str] = ["http://localhost:5180", "http://127.0.0.1:5180"]

    # Собранный фронтенд (npm run build). Если папка есть — бэкенд раздаёт сайт сам
    static_dir: Path = BACKEND_DIR.parent / "frontend" / "dist"
    # Swagger (/docs, /openapi.json). В проде лучше выключить: MC_DOCS_ENABLED=false
    docs_enabled: bool = True

    @cached_property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.timezone)


settings = Settings()
