"""Простой вход в админку: один пароль из настроек, подписанный токен с истечением."""

import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from math import ceil
from threading import Lock
from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import settings

bearer = HTTPBearer(auto_error=False)


# Без MC_SECRET_KEY ключ случайный на время жизни процесса: после перезапуска
# админу нужно войти заново. Ключ НЕ выводится из пароля — иначе по любому
# перехваченному токену пароль можно было бы подбирать офлайн.
_RANDOM_KEY = secrets.token_bytes(32)


def _key() -> bytes:
    if settings.secret_key:
        return hashlib.sha256(f"mc-admin-token:{settings.secret_key}".encode()).digest()
    return _RANDOM_KEY


def _sign(payload: str) -> str:
    return hmac.new(_key(), payload.encode(), hashlib.sha256).hexdigest()


def check_password(password: str) -> bool:
    if not settings.admin_password:
        raise HTTPException(503, "Вход в админку сейчас недоступен")
    return hmac.compare_digest(password.encode(), settings.admin_password.encode())


class RateLimiter:
    """Скользящее окно событий по ключу (обычно IP), в памяти процесса.

    После `max_events` событий за `window` секунд ключ блокируется, пока самое
    старое событие не выйдет из окна. Пустые ключи удаляются — память не растёт.
    """

    def __init__(self, max_events, window_seconds) -> None:
        # Лимиты читаются при каждом обращении — их можно менять в тестах
        self._max = max_events
        self._window = window_seconds
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    @property
    def max_events(self) -> int:
        return self._max() if callable(self._max) else self._max

    @property
    def window(self) -> int:
        return self._window() if callable(self._window) else self._window

    def _prune(self, key: str, now: float) -> deque[float] | None:
        q = self._events.get(key)
        if q is None:
            return None
        while q and q[0] <= now - self.window:
            q.popleft()
        if not q:
            del self._events[key]
            return None
        return q

    def _wait(self, q: deque[float] | None, now: float) -> int:
        if q is None or len(q) < self.max_events:
            return 0
        return max(1, ceil(q[0] + self.window - now))

    def retry_after(self, key: str) -> int:
        """Сколько секунд ждать; 0 — можно."""
        now = time.time()
        with self._lock:
            return self._wait(self._prune(key, now), now)

    def hit(self, key: str) -> int:
        """Записывает событие и возвращает, сколько ещё осталось до блокировки."""
        now = time.time()
        with self._lock:
            # Изредка подчищаем ключи, к которым больше не обращались
            if len(self._events) > 10_000:
                for k in list(self._events):
                    self._prune(k, now)
            self._prune(key, now)
            q = self._events[key]
            q.append(now)
            return max(0, self.max_events - len(q))

    def acquire(self, key: str) -> int:
        """Атомарно: если лимит не исчерпан — записывает событие и возвращает 0,
        иначе ничего не записывает и возвращает, сколько секунд ждать."""
        now = time.time()
        with self._lock:
            if wait := self._wait(self._prune(key, now), now):
                return wait
            self._events[key].append(now)
            return 0

    # Совместимость с прежним именем
    fail = hit

    def reset(self, ip: str | None = None) -> None:
        with self._lock:
            if ip is None:
                self._events.clear()
            else:
                self._events.pop(ip, None)


login_limiter = RateLimiter(lambda: settings.login_max_attempts, lambda: settings.login_window_minutes * 60)
# Публичная запись: не больше N новых записей с одного IP в час
booking_limiter = RateLimiter(lambda: settings.booking_max_per_hour, 3600)


def make_token() -> tuple[str, int]:
    exp = int(time.time()) + settings.admin_token_hours * 3600
    return f"{exp}.{_sign(str(exp))}", exp


def require_admin(creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> None:
    if not settings.admin_password:
        raise HTTPException(503, "Вход в админку сейчас недоступен")
    if creds is None:
        raise HTTPException(401, "Нужно войти")
    exp, _, sig = creds.credentials.partition(".")
    valid = (
        exp.isascii()
        and exp.isdecimal()
        and len(exp) <= 12
        and hmac.compare_digest(sig.encode(), _sign(exp).encode())
        and int(exp) >= time.time()
    )
    if not valid:
        raise HTTPException(401, "Сессия истекла, войдите снова")
