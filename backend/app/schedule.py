"""Расписание центра: хранится в БД одной строкой (JSON) и редактируется из админки."""

import logging
from datetime import time

from pydantic import BaseModel, Field, ValidationError, field_validator, model_validator
from sqlalchemy.orm import Session

from .models import ScheduleRow


class TimeRange(BaseModel):
    start: time
    end: time

    @field_validator("start", "end")
    @classmethod
    def check_minutes(cls, v: time):
        if v.second or v.microsecond or v.tzinfo is not None:
            raise ValueError("Время в формате ЧЧ:ММ")
        return v

    @model_validator(mode="after")
    def check_order(self):
        if self.end <= self.start:
            raise ValueError("Время окончания должно быть позже начала")
        return self


def check_no_overlap(ranges: list[TimeRange]) -> None:
    ordered = sorted(ranges, key=lambda r: r.start)
    for a, b in zip(ordered, ordered[1:]):
        if b.start < a.end:
            raise ValueError("Интервалы не должны пересекаться")


class DaySchedule(BaseModel):
    enabled: bool
    start: time
    end: time
    # Перерывы внутри рабочего дня (обед и т. п.); в старых сохранённых расписаниях их нет
    breaks: list[TimeRange] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def check_range(self):
        if self.enabled:
            if self.end <= self.start:
                raise ValueError("Время окончания должно быть позже начала")
            if any(b.start < self.start or b.end > self.end for b in self.breaks):
                raise ValueError("Перерыв должен лежать внутри рабочего времени")
            check_no_overlap(self.breaks)
        return self


class Schedule(BaseModel):
    # Индекс = день недели, 0 = понедельник
    days: list[DaySchedule] = Field(min_length=7, max_length=7)
    slot_minutes: int = Field(ge=5, le=240)
    booking_horizon_days: int = Field(ge=1, le=365)
    min_lead_minutes: int = Field(ge=0, le=7 * 24 * 60)


DEFAULT_SCHEDULE = Schedule(
    days=[DaySchedule(enabled=True, start=time(9), end=time(21)) for _ in range(5)]
    + [DaySchedule(enabled=False, start=time(10), end=time(18)) for _ in range(2)],
    slot_minutes=30,
    booking_horizon_days=30,
    min_lead_minutes=60,
)


def get_schedule(db: Session) -> Schedule:
    row = db.get(ScheduleRow, 1)
    if row is None:
        return DEFAULT_SCHEDULE
    try:
        return Schedule.model_validate_json(row.data)
    except ValidationError:
        # Не роняем публичный сайт из-за несовместимой сохранённой версии расписания
        logging.getLogger(__name__).exception("Сохранённое расписание не читается — используются значения по умолчанию")
        return DEFAULT_SCHEDULE


def save_schedule(db: Session, schedule: Schedule) -> Schedule:
    row = db.get(ScheduleRow, 1)
    if row is None:
        row = ScheduleRow(id=1)
        db.add(row)
    row.data = schedule.model_dump_json()
    db.commit()
    return schedule
