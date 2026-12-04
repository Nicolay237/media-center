import re
from datetime import UTC, date, datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field, field_validator


class ConfigOut(BaseModel):
    timezone: str
    slot_minutes: int
    booking_horizon_days: int
    first_date: date
    last_date: date


class SlotOut(BaseModel):
    start: datetime
    end: datetime
    available: bool


class DayOut(BaseModel):
    date: date
    slots: list[SlotOut]
    free_count: int


class AvailabilityOut(BaseModel):
    timezone: str
    days: list[DayOut]


CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
PHONE_RE = re.compile(r"^\+?[0-9\s\-()]{7,20}$", re.ASCII)


class BookingCreate(BaseModel):
    start: AwareDatetime
    name: str = Field(min_length=1, max_length=100)
    phone: str = Field(max_length=20)
    email: EmailStr | None = None
    comment: str | None = Field(default=None, max_length=500)

    @field_validator("name", "phone", "comment", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("start")
    @classmethod
    def sane_year(cls, v: datetime):
        # Защита от переполнения при переводе в часовой пояс центра
        if not 2000 <= v.year <= 2100:
            raise ValueError("Некорректная дата")
        return v

    @field_validator("name", "comment")
    @classmethod
    def no_control_chars(cls, v):
        if v is not None and CONTROL_CHARS.search(v):
            raise ValueError("Недопустимые символы")
        return v

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v: str):
        digits = sum(c.isdigit() for c in v)
        if not PHONE_RE.match(v) or not 7 <= digits <= 15:
            raise ValueError("Некорректный номер телефона")
        return v

    @field_validator("email", "comment", mode="before")
    @classmethod
    def empty_to_none(cls, v):
        return None if isinstance(v, str) and not v.strip() else v


class BookingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    start: datetime
    end: datetime
    name: str
    status: str


# ---------- Админка ----------


class LoginIn(BaseModel):
    password: str


class LoginOut(BaseModel):
    token: str
    expires_at: int


class AdminBookingOut(BookingOut):
    phone: str
    email: str | None
    comment: str | None
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def utc(cls, v: datetime):
        # В БД created_at хранится как наивное UTC-время
        return v.replace(tzinfo=UTC) if v.tzinfo is None else v


class BookingStatusIn(BaseModel):
    status: Literal["pending", "confirmed", "cancelled"]
