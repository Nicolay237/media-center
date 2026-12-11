import asyncio
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .admin import router as admin_router
from .config import settings
from .auth import booking_limiter
from .db import Base, add_missing_columns, engine, get_db, write_lock
from .exceptions import get_exceptions
from .models import Booking, BookingStatus, News
from .schedule import get_schedule
from .schemas import MAX_BOOKING_SLOTS, AvailabilityOut, BookingCreate, BookingOut, ConfigOut, DayOut, NewsOut, SlotOut, news_out
from .slots import bookable_range, day_slots, is_bookable_start, now_local, overlaps
from .telegram import TelegramWorker, admin_booking_message, new_link, queue_message
from .telegram_settings import telegram_recipient_chat_ids

MAX_RANGE_DAYS = 62


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(engine)
    add_missing_columns()
    worker = TelegramWorker()
    task = asyncio.create_task(worker.run()) if settings.telegram_bot_token else None
    try:
        yield
    finally:
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass


app = FastAPI(
    title="Медиа-центр — запись",
    lifespan=lifespan,
    docs_url="/docs" if settings.docs_enabled else None,
    redoc_url=None,
    openapi_url="/openapi.json" if settings.docs_enabled else None,
)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}


MAX_BODY_BYTES = 64 * 1024


@app.middleware("http")
async def security_headers(request: Request, call_next):
    length = request.headers.get("content-length")
    if length and (not length.isdigit() or int(length) > MAX_BODY_BYTES):
        return JSONResponse({"detail": "Слишком большой запрос"}, status_code=413)
    response = await call_next(request)
    for k, v in SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(admin_router)

DB = Annotated[Session, Depends(get_db)]


@app.get("/api/health")
def health(db: DB):
    db.execute(text("select 1"))
    return {"status": "ok"}


def aware(dt: datetime) -> datetime:
    return dt.replace(tzinfo=settings.tz)


def busy_intervals(db: Session, lo: datetime, hi: datetime) -> list[tuple[datetime, datetime]]:
    """Активные записи, пересекающие [lo, hi)."""
    rows = db.execute(
        select(Booking.start_at, Booking.end_at).where(
            Booking.start_at < hi,
            Booking.end_at > lo,
            Booking.status != BookingStatus.CANCELLED,
        )
    )
    return [(s, e) for s, e in rows]


@app.get("/api/config", response_model=ConfigOut)
def get_config(db: DB):
    sch = get_schedule(db)
    first, last = bookable_range(sch, now_local())
    return ConfigOut(
        timezone=settings.timezone,
        slot_minutes=sch.slot_minutes,
        booking_horizon_days=sch.booking_horizon_days,
        max_booking_slots=MAX_BOOKING_SLOTS,
        first_date=first,
        last_date=last,
    )


@app.get("/api/availability", response_model=AvailabilityOut)
def get_availability(
    db: DB,
    date_from: Annotated[date, Query(alias="from")],
    date_to: Annotated[date, Query(alias="to")],
):
    if date_to < date_from:
        raise HTTPException(422, "Параметр 'to' раньше 'from'")
    if (date_to - date_from).days > MAX_RANGE_DAYS:
        raise HTTPException(422, f"Диапазон не больше {MAX_RANGE_DAYS} дней")

    sch = get_schedule(db)
    now = now_local()
    first, last = bookable_range(sch, now)
    lo, hi = max(date_from, first), min(date_to, last)

    busy = []
    excs = {}
    if lo <= hi:
        excs = get_exceptions(db, lo, hi)
        busy = busy_intervals(
            db,
            datetime.combine(lo, datetime.min.time()),
            datetime.combine(hi + timedelta(days=1), datetime.min.time()),
        )

    step = timedelta(minutes=sch.slot_minutes)
    days = []
    d = lo
    while d <= hi:
        exc = excs.get(d)
        slots = [
            SlotOut(
                start=aware(s),
                end=aware(s + step),
                available=not overlaps(s, s + step, busy) and is_bookable_start(sch, s, now, exc) is None,
            )
            for s in day_slots(sch, d, exc)
        ]
        days.append(
            DayOut(date=d, slots=slots, free_count=sum(s.available for s in slots), note=exc.note if exc else None)
        )
        d += timedelta(days=1)

    return AvailabilityOut(timezone=settings.timezone, days=days)


def phone_key(phone: str) -> str:
    """Телефон без форматирования; 8XXXXXXXXXX и +7XXXXXXXXXX считаем одним номером."""
    digits = "".join(c for c in phone if c.isdigit())
    return "7" + digits[1:] if len(digits) == 11 and digits[0] == "8" else digits


@app.post("/api/bookings", response_model=BookingOut, status_code=201)
def create_booking(payload: BookingCreate, db: DB, request: Request):
    sch = get_schedule(db)
    now = now_local()
    start = payload.start.astimezone(settings.tz).replace(tzinfo=None)
    exc = get_exceptions(db, start.date(), start.date()).get(start.date())
    if reason := is_bookable_start(sch, start, now, exc):
        raise HTTPException(422, reason)

    ip = request.client.host if request.client else "unknown"
    if wait := booking_limiter.retry_after(ip):
        raise HTTPException(
            429, "Слишком много записей подряд. Попробуйте позже или позвоните нам.", headers={"Retry-After": str(wait)}
        )

    if payload.desired_delivery and payload.desired_delivery <= start:
        raise HTTPException(
            422,
            [{"loc": ["body", "desired_delivery"], "msg": "Сдача должна быть позже съёмки", "type": "value_error"}],
        )

    step = timedelta(minutes=sch.slot_minutes)
    end = start + step * payload.slots
    # Все окна должны быть рабочими и идти подряд (без перерывов и закрытых часов)
    free = set(day_slots(sch, start.date(), exc))
    if any(start + step * i not in free for i in range(payload.slots)):
        raise HTTPException(422, "Съёмка не помещается в рабочее время этого дня — выберите меньшую длительность")
    taken = HTTPException(409, "Это время только что заняли — выберите другое")
    key = phone_key(payload.phone)

    with write_lock:
        # Авторитетная проверка: исключение могли изменить после ранней проверки
        db.expire_all()
        exc = get_exceptions(db, start.date(), start.date()).get(start.date())
        if reason := is_bookable_start(sch, start, now, exc):
            raise HTTPException(422, reason)
        free = set(day_slots(sch, start.date(), exc))
        if any(start + step * i not in free for i in range(payload.slots)):
            raise HTTPException(422, "Съёмка не помещается в рабочее время этого дня — выберите меньшую длительность")
        if busy_intervals(db, start, end):
            raise taken
        # Ограничение на число активных будущих записей на один номер
        active = db.scalars(
            select(Booking.phone).where(Booking.start_at >= now, Booking.status != BookingStatus.CANCELLED)
        )
        if sum(phone_key(p) == key for p in active) >= settings.booking_max_per_phone:
            # 429, а не 409: фронт на 409 возвращает к выбору времени, а тут менять время бесполезно
            raise HTTPException(
                429,
                f"На этот номер уже есть {settings.booking_max_per_phone} предстоящие записи. "
                "Чтобы записаться ещё, свяжитесь с нами.",
            )

        booking = Booking(
            start_at=start,
            end_at=end,
            **payload.model_dump(exclude={"start", "slots"}),
            status=BookingStatus.CONFIRMED,
        )
        db.add(booking)
        try:
            db.flush()
            telegram_url = new_link(db, booking)
            if settings.telegram_bot_token:
                for chat_id in telegram_recipient_chat_ids(db):
                    queue_message(
                        db,
                        f"booking-{booking.id}-{chat_id}",
                        chat_id,
                        admin_booking_message(booking),
                        booking_id=booking.id,
                        kind="admin_booking",
                    )
            db.commit()
        except IntegrityError:
            db.rollback()
            raise taken
    booking_limiter.hit(ip)

    return BookingOut(
        id=booking.id,
        start=aware(booking.start_at),
        end=aware(booking.end_at),
        name=booking.name,
        status=booking.status,
        telegram_url=telegram_url,
    )


@app.get("/api/news", response_model=list[NewsOut])
def public_news(db: DB, limit: Annotated[int, Query(ge=1, le=50)] = 10):
    today = now_local().date()
    q = (
        select(News)
        .where(or_(News.visible_until.is_(None), News.visible_until >= today))
        .order_by(News.created_at.desc(), News.id.desc())
        .limit(limit)
    )
    return [news_out(n) for n in db.scalars(q)]


# --- Раздача собранного фронтенда (одна точка входа: и сайт, и API) ---

STATIC_DIR = settings.static_dir.resolve()


@app.get("/{path:path}", include_in_schema=False)
def spa(path: str):
    if path.startswith("api/") or path == "api":
        raise HTTPException(404, "Not Found")
    index = STATIC_DIR / "index.html"
    if not index.is_file():
        raise HTTPException(404, "Фронтенд не собран: npm --prefix frontend run build")
    if path:
        file = (STATIC_DIR / path).resolve()
        if file.is_relative_to(STATIC_DIR) and file.is_file():
            # У файлов из assets/ хэш в имени — их можно кешировать навсегда
            cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "public, max-age=3600"
            return FileResponse(file, headers={"Cache-Control": cache})
    # Всё остальное (/, /admin, …) — SPA, маршрутизирует сам фронтенд
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
