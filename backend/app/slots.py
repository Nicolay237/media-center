"""Генерация слотов по расписанию. Всё время здесь — наивное, в часовом поясе центра."""

from datetime import date, datetime, timedelta

from .config import settings
from .exceptions import exc_blocks
from .models import ScheduleException
from .schedule import Schedule


def now_local() -> datetime:
    return datetime.now(settings.tz).replace(tzinfo=None)


def bookable_range(sch: Schedule, now: datetime) -> tuple[date, date]:
    today = now.date()
    return today, today + timedelta(days=sch.booking_horizon_days)


def blocked_ranges(
    sch: Schedule, day: date, exc: ScheduleException | None = None
) -> list[tuple[datetime, datetime]]:
    """Закрытое время дня: недельные перерывы и блоки исключения (весь день, если closed)."""
    if exc is not None and exc.closed:
        return [(datetime.combine(day, datetime.min.time()), datetime.combine(day + timedelta(days=1), datetime.min.time()))]
    ranges = list(sch.days[day.weekday()].breaks) + exc_blocks(exc)
    return [(datetime.combine(day, r.start), datetime.combine(day, r.end)) for r in ranges]


def day_slots(sch: Schedule, day: date, exc: ScheduleException | None = None) -> list[datetime]:
    ds = sch.days[day.weekday()]
    if not ds.enabled or (exc is not None and exc.closed):
        return []
    step = timedelta(minutes=sch.slot_minutes)
    blocked = blocked_ranges(sch, day, exc)
    cur = datetime.combine(day, ds.start)
    end = datetime.combine(day, ds.end)
    out = []
    while cur + step <= end:
        if not overlaps(cur, cur + step, blocked):
            out.append(cur)
        cur += step
    return out


def is_bookable_start(
    sch: Schedule, start: datetime, now: datetime, exc: ScheduleException | None = None
) -> str | None:
    """None, если на это время можно записаться, иначе — причина отказа."""
    first, last = bookable_range(sch, now)
    if not (first <= start.date() <= last):
        return "Запись на эту дату недоступна"
    if start not in day_slots(sch, start.date(), exc):
        return "В это время центр не принимает"
    if start < now + timedelta(minutes=sch.min_lead_minutes):
        return "Это время уже прошло или слишком близко"
    return None


def is_outside_schedule(
    sch: Schedule, start: datetime, end: datetime, exc: ScheduleException | None = None
) -> bool:
    """Запись не укладывается в расписание: день выключен, вне часов или задевает перерыв/закрытие."""
    day = start.date()
    ds = sch.days[day.weekday()]
    if not ds.enabled or end.date() != day:
        return True
    if start < datetime.combine(day, ds.start) or end > datetime.combine(day, ds.end):
        return True
    return overlaps(start, end, blocked_ranges(sch, day, exc))


def overlaps(start: datetime, end: datetime, busy: list[tuple[datetime, datetime]]) -> bool:
    # Сравниваем интервалы, а не только начало: после смены длины слота
    # старые записи продолжают блокировать пересекающееся время
    return any(b0 < end and start < b1 for b0, b1 in busy)
