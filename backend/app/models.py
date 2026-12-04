from datetime import UTC, datetime
from enum import StrEnum

from sqlalchemy import DateTime, Index, String, Text, text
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


class Booking(Base):
    __tablename__ = "bookings"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Время хранится «наивным» в часовом поясе центра (settings.timezone)
    start_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    end_at: Mapped[datetime] = mapped_column(DateTime)

    name: Mapped[str] = mapped_column(String(100))
    phone: Mapped[str] = mapped_column(String(30))
    email: Mapped[str | None] = mapped_column(String(254))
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
