"""Генерация слотов по расписанию. Всё время здесь — наивное, в часовом поясе центра."""

from datetime import date, datetime, timedelta

from .config import settings
from .schedule import Schedule


def now_local() -> datetime:
    return datetime.now(settings.tz).replace(tzinfo=None)


def bookable_range(sch: Schedule, now: datetime) -> tuple[date, date]:
    today = now.date()
    return today, today + timedelta(days=sch.booking_horizon_days)


def day_slots(sch: Schedule, day: date) -> list[datetime]:
    ds = sch.days[day.weekday()]
    if not ds.enabled:
        return []
    step = timedelta(minutes=sch.slot_minutes)
    cur = datetime.combine(day, ds.start)
    end = datetime.combine(day, ds.end)
    out = []
    while cur + step <= end:
        out.append(cur)
        cur += step
    return out


def is_bookable_start(sch: Schedule, start: datetime, now: datetime) -> str | None:
    """None, если на это время можно записаться, иначе — причина отказа."""
    first, last = bookable_range(sch, now)
    if not (first <= start.date() <= last):
        return "Запись на эту дату недоступна"
    if start not in day_slots(sch, start.date()):
        return "В это время центр не принимает"
    if start < now + timedelta(minutes=sch.min_lead_minutes):
        return "Это время уже прошло или слишком близко"
    return None


def overlaps(start: datetime, end: datetime, busy: list[tuple[datetime, datetime]]) -> bool:
    # Сравниваем интервалы, а не только начало: после смены длины слота
    # старые записи продолжают блокировать пересекающееся время
    return any(b0 < end and start < b1 for b0, b1 in busy)
