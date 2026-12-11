import secrets
from datetime import UTC, date, datetime, timedelta
from math import ceil
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .auth import check_password, login_limiter, make_token, require_admin
from .config import settings
from .db import get_db, write_lock
from .exceptions import dump_blocks, exc_blocks, get_exceptions
from .models import (
    Booking,
    BookingStatus,
    News,
    ScheduleException,
    TelegramLink,
    TelegramAdminSettings,
    TelegramOutbox,
    TelegramRecipient,
)
from .schedule import Schedule, get_schedule, save_schedule
from .schemas import (
    AdminBookingOut,
    AffectedOut,
    BookingStatusIn,
    ExceptionIn,
    ExceptionOut,
    LoginIn,
    LoginOut,
    NewsIn,
    NewsOut,
    TelegramAdminOut,
    TelegramRecipientIn,
    TelegramRecipientOut,
    TelegramReminderIn,
    news_out,
)
from .slots import bookable_range, is_outside_schedule, now_local, overlaps
from .telegram import booking_when, queue_message, send_test_message
from .telegram_settings import ensure_telegram_admin_settings, list_telegram_recipients

router = APIRouter(prefix="/api/admin", tags=["admin"])
protected = APIRouter(dependencies=[Depends(require_admin)])

DB = Annotated[Session, Depends(get_db)]


def to_out(b: Booking) -> AdminBookingOut:
    fields = {k: getattr(b, k) for k in AdminBookingOut.model_fields if hasattr(b, k)}
    return AdminBookingOut(
        **fields,
        start=b.start_at.replace(tzinfo=settings.tz),
        end=b.end_at.replace(tzinfo=settings.tz),
    )


def too_many(seconds: int) -> HTTPException:
    minutes = ceil(seconds / 60)
    return HTTPException(
        429,
        f"Слишком много попыток. Попробуйте через {minutes} мин.",
        headers={"Retry-After": str(seconds)},
    )


def telegram_admin_out(db: Session) -> TelegramAdminOut:
    state = ensure_telegram_admin_settings(db)
    recipients = list_telegram_recipients(db)
    result = TelegramAdminOut(
        enabled=bool(settings.telegram_bot_token),
        bot_username=settings.telegram_bot_username.lstrip("@"),
        reminder_minutes=(
            state.reminder_minutes if state.reminder_minutes is not None else settings.telegram_reminder_minutes
        ),
        recipients=[TelegramRecipientOut(chat_id=r.chat_id, name=r.name) for r in recipients],
    )
    db.commit()
    return result


@protected.get("/telegram", response_model=TelegramAdminOut)
def get_telegram_admin_config(db: DB):
    return telegram_admin_out(db)


@protected.patch("/telegram", response_model=TelegramAdminOut)
def update_telegram_admin_config(body: TelegramReminderIn, db: DB):
    with write_lock:
        state = ensure_telegram_admin_settings(db)
        state.reminder_minutes = body.reminder_minutes
        db.commit()
    return telegram_admin_out(db)


@protected.post("/telegram/recipients", response_model=TelegramAdminOut)
def add_telegram_recipient(body: TelegramRecipientIn, db: DB):
    with write_lock:
        ensure_telegram_admin_settings(db)
        if db.get(TelegramRecipient, body.chat_id) is not None:
            raise HTTPException(409, "Получатель с таким Telegram ID уже добавлен")
        db.add(TelegramRecipient(chat_id=body.chat_id, name=body.name))
        db.commit()
    return telegram_admin_out(db)


@protected.delete("/telegram/recipients/{chat_id}", response_model=TelegramAdminOut)
def remove_telegram_recipient(chat_id: str, db: DB):
    with write_lock:
        recipient = db.get(TelegramRecipient, chat_id)
        if recipient is None:
            raise HTTPException(404, "Получатель не найден")
        db.delete(recipient)
        # Удаляем ожидающие новые заявки как в новой очереди, так и в формате старой версии.
        for row in db.scalars(select(TelegramOutbox).where(
            TelegramOutbox.chat_id == chat_id,
            TelegramOutbox.delivered_at.is_(None),
        )):
            if row.kind == "admin_booking" or (
                row.kind == "event" and row.message.startswith("Новая запись №")
            ):
                row.delivered_at = datetime.now(UTC).replace(tzinfo=None)
        db.commit()
    return telegram_admin_out(db)


@protected.post("/telegram/recipients/{chat_id}/test")
async def test_telegram_recipient(chat_id: str, db: DB):
    if db.get(TelegramRecipient, chat_id) is None:
        raise HTTPException(404, "Получатель не найден")
    if not settings.telegram_bot_token:
        raise HTTPException(503, "Telegram-бот не настроен")
    if not await send_test_message(chat_id):
        raise HTTPException(502, "Не удалось отправить сообщение в Telegram. Проверьте токен и доступ бота.")
    return {"ok": True}


@router.post("/login", response_model=LoginOut)
def login(body: LoginIn, request: Request):
    # За обратным прокси здесь будет его IP — тогда нужен uvicorn --proxy-headers
    ip = request.client.host if request.client else "unknown"
    if wait := login_limiter.retry_after(ip):
        raise too_many(wait)
    if not check_password(body.password):
        left = login_limiter.fail(ip)
        if left == 0:
            raise too_many(login_limiter.retry_after(ip))
        raise HTTPException(401, f"Неверный пароль. Осталось попыток: {left}")
    login_limiter.reset(ip)
    token, exp = make_token()
    return LoginOut(token=token, expires_at=exp)


@protected.get("/bookings", response_model=list[AdminBookingOut])
def list_bookings(
    db: DB,
    date_from: Annotated[date | None, Query(alias="from")] = None,
    date_to: Annotated[date | None, Query(alias="to")] = None,
):
    if (date_from and date_from >= date.max) or (date_to and date_to >= date.max):
        raise HTTPException(422, "Некорректная дата")
    q = select(Booking).order_by(Booking.start_at)
    if date_from:
        q = q.where(Booking.start_at >= datetime.combine(date_from, datetime.min.time()))
    if date_to:
        q = q.where(Booking.start_at < datetime.combine(date_to + timedelta(days=1), datetime.min.time()))
    return [to_out(b) for b in db.scalars(q.limit(1000))]


@protected.patch("/bookings/{booking_id}", response_model=AdminBookingOut)
def set_status(booking_id: int, body: BookingStatusIn, db: DB):
    b = db.get(Booking, booking_id)
    if b is None:
        raise HTTPException(404, "Запись не найдена")
    conflict = HTTPException(409, "Это время уже занято другой записью")
    with write_lock:
        return _apply_status(db, b, body, conflict)


def _apply_status(db: Session, b: Booking, body: BookingStatusIn, conflict: HTTPException) -> AdminBookingOut:
    previous_status = b.status
    restoring = body.status is not None and body.status != BookingStatus.CANCELLED
    if b.status == BookingStatus.CANCELLED and restoring:
        clash = db.scalar(
            select(Booking.id).where(
                Booking.id != b.id,
                Booking.start_at < b.end_at,
                Booking.end_at > b.start_at,
                Booking.status != BookingStatus.CANCELLED,
            )
        )
        if clash:
            raise conflict
    # Меняем только переданные поля (status, итоговый хронометраж, рабочее время, фактическая сдача)
    for field in body.model_fields_set:
        value = getattr(body, field)
        if field == "status" and value is None:
            continue
        setattr(b, field, value)
    if previous_status != BookingStatus.CANCELLED and b.status == BookingStatus.CANCELLED:
        link = db.get(TelegramLink, b.id)
        if link and link.chat_id:
            queue_message(db, f"cancel-{b.id}-{secrets.token_urlsafe(12)}", link.chat_id,
                          f"Администратор отменил вашу запись №{b.id} на {booking_when(b)}.", booking_id=b.id)
    try:
        db.commit()
    except IntegrityError:
        # Восстановить отменённую запись нельзя, если её время уже заняли
        db.rollback()
        raise conflict
    return to_out(b)


@protected.get("/schedule", response_model=Schedule)
def read_schedule(db: DB):
    return get_schedule(db)


def affected_out(b: Booking) -> AffectedOut:
    return AffectedOut(
        id=b.id,
        start=b.start_at.replace(tzinfo=settings.tz),
        end=b.end_at.replace(tzinfo=settings.tz),
        name=b.name,
        phone=b.phone,
    )


def future_active(db: Session, lo: datetime | None = None, hi: datetime | None = None) -> list[Booking]:
    q = select(Booking).where(Booking.start_at >= now_local(), Booking.status != BookingStatus.CANCELLED)
    if lo is not None:
        q = q.where(Booking.start_at >= lo)
    if hi is not None:
        q = q.where(Booking.start_at < hi)
    return list(db.scalars(q.order_by(Booking.start_at)))


class ScheduleSaved(BaseModel):
    schedule: Schedule
    affected: list[AffectedOut]


@protected.put("/schedule", response_model=ScheduleSaved)
def update_schedule(body: Schedule, db: DB):
    with write_lock:
        save_schedule(db, body)
        # Записи в горизонте бронирования, которые новое расписание не покрывает (их не отменяем)
        _, last = bookable_range(body, now_local())
        hi = datetime.combine(last + timedelta(days=1), datetime.min.time())
        bookings = future_active(db, hi=hi)
        excs = get_exceptions(db, min(b.start_at.date() for b in bookings), last) if bookings else {}
        affected = [
            affected_out(b)
            for b in bookings
            if is_outside_schedule(body, b.start_at, b.end_at, excs.get(b.start_at.date()))
        ]
    return ScheduleSaved(schedule=body, affected=affected)


# ---------- Особые дни ----------

MAX_EXCEPTIONS_RANGE_DAYS = 400


def exception_out(e: ScheduleException) -> ExceptionOut:
    return ExceptionOut(date=e.day, closed=e.closed, blocks=exc_blocks(e), note=e.note)


class ExceptionSaved(BaseModel):
    exception: ExceptionOut
    affected: list[AffectedOut]
    news: NewsOut | None


@protected.get("/exceptions", response_model=list[ExceptionOut])
def list_exceptions(
    db: DB,
    date_from: Annotated[date, Query(alias="from")],
    date_to: Annotated[date, Query(alias="to")],
):
    if date_to < date_from:
        raise HTTPException(422, "Параметр 'to' раньше 'from'")
    if (date_to - date_from).days > MAX_EXCEPTIONS_RANGE_DAYS:
        raise HTTPException(422, f"Диапазон не больше {MAX_EXCEPTIONS_RANGE_DAYS} дней")
    excs = get_exceptions(db, date_from, date_to)
    return [exception_out(excs[d]) for d in sorted(excs)]


@protected.put("/exceptions/{day}", response_model=ExceptionSaved)
def put_exception(day: date, body: ExceptionIn, db: DB):
    if not 2000 <= day.year <= 2100:
        raise HTTPException(422, "Некорректная дата")
    with write_lock:
        exc = db.get(ScheduleException, day)
        if exc is None:
            exc = ScheduleException(day=day)
            db.add(exc)
        exc.closed = body.closed
        exc.blocks = dump_blocks(body.blocks)
        exc.note = body.note
        news = None
        if body.announce is not None:
            news = News(**body.announce.model_dump())
            db.add(news)
        db.commit()

        # Закрытое время: весь день или блоки. Записи не отменяем — только показываем
        midnight = datetime.combine(day, datetime.min.time())
        if exc.closed:
            closed = [(midnight, midnight + timedelta(days=1))]
        else:
            closed = [(datetime.combine(day, r.start), datetime.combine(day, r.end)) for r in exc_blocks(exc)]
        bookings = future_active(db, lo=midnight, hi=midnight + timedelta(days=1))
        affected = [affected_out(b) for b in bookings if overlaps(b.start_at, b.end_at, closed)]
        result = ExceptionSaved(
            exception=exception_out(exc), affected=affected, news=news_out(news) if news else None
        )
    return result


@protected.delete("/exceptions/{day}", status_code=204)
def delete_exception(day: date, db: DB):
    with write_lock:
        exc = db.get(ScheduleException, day)
        if exc is not None:
            db.delete(exc)
            db.commit()


# ---------- Новости ----------


@protected.get("/news", response_model=list[NewsOut])
def admin_list_news(db: DB):
    q = select(News).order_by(News.created_at.desc(), News.id.desc())
    return [news_out(n) for n in db.scalars(q)]


@protected.post("/news", response_model=NewsOut, status_code=201)
def create_news(body: NewsIn, db: DB):
    n = News(**body.model_dump())
    db.add(n)
    db.commit()
    return news_out(n)


@protected.put("/news/{news_id}", response_model=NewsOut)
def update_news(news_id: int, body: NewsIn, db: DB):
    n = db.get(News, news_id)
    if n is None:
        raise HTTPException(404, "Новость не найдена")
    n.title, n.body, n.visible_until = body.title, body.body, body.visible_until
    db.commit()
    return news_out(n)


@protected.delete("/news/{news_id}", status_code=204)
def delete_news(news_id: int, db: DB):
    n = db.get(News, news_id)
    if n is None:
        raise HTTPException(404, "Новость не найдена")
    db.delete(n)
    db.commit()


router.include_router(protected)
