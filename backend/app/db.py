from collections.abc import Iterator

from threading import Lock

from sqlalchemy import create_engine, event, inspect, text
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


def add_missing_columns() -> None:
    """Простейшая миграция: добавляет в существующие таблицы новые nullable-колонки.

    create_all создаёт только отсутствующие таблицы, а у уже работающей базы
    новых полей модели не будет. Для сложных изменений (переименования, типы)
    понадобится Alembic.
    """
    insp = inspect(engine)
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            existing = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name not in existing and col.nullable:
                    ddl = col.type.compile(dialect=engine.dialect)
                    conn.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {ddl}'))
