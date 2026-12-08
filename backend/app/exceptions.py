"""Особые дни расписания (исключения из недельного расписания)."""

import json
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import ScheduleException
from .schedule import TimeRange


def exc_blocks(exc: ScheduleException | None) -> list[TimeRange]:
    if exc is None:
        return []
    return [TimeRange.model_validate(b) for b in json.loads(exc.blocks or "[]")]


def dump_blocks(blocks: list[TimeRange]) -> str:
    return json.dumps(
        [{"start": b.start.strftime("%H:%M"), "end": b.end.strftime("%H:%M")} for b in blocks]
    )


def get_exceptions(db: Session, lo: date, hi: date) -> dict[date, ScheduleException]:
    rows = db.scalars(select(ScheduleException).where(ScheduleException.day >= lo, ScheduleException.day <= hi))
    return {e.day: e for e in rows}
