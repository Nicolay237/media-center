from collections.abc import Iterator

from threading import Lock

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=connect_args)
if settings.database_url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")  # чтение не блокируется записью
        cur.execute("PRAGMA busy_timeout=5000")
        cur.close()


# Проверка пересечений и вставка записи должны идти без вклинивания другого
# запроса (уникальный индекс ловит только одинаковое начало, а не пересечение).
# Приложение работает в одном процессе, поэтому достаточно обычной блокировки.
write_lock = Lock()

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session
