from datetime import UTC, date, datetime
from enum import StrEnum

from sqlalchemy import Boolean, Date, DateTime, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class BookingStatus(StrEnum):
    # Когда понадобится подтверждение (по SMS/email или администратором),
    # новые записи можно создавать в статусе PENDING.
    PENDING = "pending"
    CONFIRMED = "confirmed"
    CANCELLED = "cancelled"


class ScheduleRow(Base):
    """Единственная строка (id=1) с расписанием в JSON — см. schedule.py"""

    __tablename__ = "schedule"

    id: Mapped[int] = mapped_column(primary_key=True)
    data: Mapped[str] = mapped_column(Text)


class ScheduleException(Base):
    """Особый день: выходной или закрытые часы (поверх недельного расписания)"""

    __tablename__ = "schedule_exceptions"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    closed: Mapped[bool] = mapped_column(Boolean, default=False)
    # JSON-список [{"start": "HH:MM", "end": "HH:MM"}]
    blocks: Mapped[str] = mapped_column(Text, default="[]")
    note: Mapped[str | None] = mapped_column(String(200))


class News(Base):
    __tablename__ = "news"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(150))
    body: Mapped[str] = mapped_column(Text)
    # Наивное UTC-время, как и у записей
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=lambda: datetime.now(UTC).replace(tzinfo=None)
    )
    visible_until: Mapped[date | None] = mapped_column(Date)


class Booking(Base):
    __tablename__ = "bookings"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Время хранится «наивным» в часовом поясе центра (settings.timezone)
    start_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    end_at: Mapped[datetime] = mapped_column(DateTime)

    # --- Сведения о заказчике (бланк заявки в медиастудию) ---
    name: Mapped[str] = mapped_column(String(100))  # ФИО
    department: Mapped[str | None] = mapped_column(String(200))  # подразделение
    position: Mapped[str | None] = mapped_column(String(150))  # должность
    phone: Mapped[str] = mapped_column(String(30))
    email: Mapped[str | None] = mapped_column(String(254))

    # --- Заявка: заполняет заказчик ---
    task: Mapped[str | None] = mapped_column(String(200))  # задание
    description: Mapped[str | None] = mapped_column(Text)  # описание задания
    goal: Mapped[str | None] = mapped_column(Text)  # цель (польза для вуза)
    planned_duration: Mapped[str | None] = mapped_column(String(100))  # планируемый хронометраж
    desired_delivery: Mapped[datetime | None] = mapped_column(DateTime)  # желаемая дата и время сдачи

    # --- Заявка: заполняет лаборатория по итогам ---
    final_duration: Mapped[str | None] = mapped_column(String(100))  # итоговый хронометраж
    work_time: Mapped[str | None] = mapped_column(String(100))  # рабочее время
    actual_delivery: Mapped[datetime | None] = mapped_column(DateTime)  # фактическая дата и время сдачи

    # Старое поле «комментарий» из первой версии формы — только для прежних записей
    comment: Mapped[str | None] = mapped_column(Text)

    status: Mapped[str] = mapped_column(String(20), default=BookingStatus.CONFIRMED)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=lambda: datetime.now(UTC).replace(tzinfo=None)
    )

    __table_args__ = (
        # Один активный (не отменённый) визит на слот — защищает от гонки двух запросов
        Index(
            "uq_bookings_active_slot",
            "start_at",
            unique=True,
            sqlite_where=text("status != 'cancelled'"),
            postgresql_where=text("status != 'cancelled'"),
        ),
    )
