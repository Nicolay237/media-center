from datetime import date, datetime, timedelta
from math import ceil
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .auth import check_password, login_limiter, make_token, require_admin
from .config import settings
from .db import get_db, write_lock
from .models import Booking, BookingStatus
from .schedule import Schedule, get_schedule, save_schedule
from .schemas import AdminBookingOut, BookingStatusIn, LoginIn, LoginOut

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


@protected.put("/schedule", response_model=Schedule)
def update_schedule(body: Schedule, db: DB):
    return save_schedule(db, body)


router.include_router(protected)
