"""Telegram polling and durable notification delivery."""

import asyncio
import hashlib
import secrets
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .db import SessionLocal
from .models import Booking, BookingStatus, TelegramLink, TelegramOutbox, TelegramRecipient
from .slots import now_local
from .telegram_settings import effective_reminder_minutes, ensure_telegram_admin_settings


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def queue_message(
    db: Session,
    key: str,
    chat_id: str,
    message: str,
    *,
    booking_id=None,
    kind="event",
    reminder_minutes: int | None = None,
) -> None:
    if db.scalar(select(TelegramOutbox.id).where(TelegramOutbox.event_key == key)):
        return
    db.add(TelegramOutbox(
        event_key=key,
        chat_id=chat_id,
        message=message,
        booking_id=booking_id,
        kind=kind,
        reminder_minutes=reminder_minutes,
    ))


def admin_booking_message(booking: Booking) -> str:
    start = booking.start_at.strftime("%d.%m.%Y %H:%M")
    return (
        f"Новая запись №{booking.id}\n{booking.name}\nТелефон: {booking.phone}\n"
        f"Дата и время: {start}\nЗадание: {booking.task or 'не указано'}"
    )


def booking_when(booking: Booking) -> str:
    return booking.start_at.strftime("%d.%m.%Y в %H:%M")


def new_link(db: Session, booking: Booking) -> str | None:
    if not settings.telegram_bot_token or not settings.telegram_bot_username:
        return None
    token = secrets.token_urlsafe(24)
    db.add(TelegramLink(booking_id=booking.id, token_hash=hashlib.sha256(token.encode()).hexdigest()))
    return f"https://t.me/{settings.telegram_bot_username.lstrip('@')}?start={token}"


class TelegramWorker:
    def __init__(self):
        self.offset = 0
        self.client: httpx.AsyncClient | None = None

    async def run(self):
        if not settings.telegram_bot_token:
            return
        self.client = httpx.AsyncClient(timeout=httpx.Timeout(25, connect=5), follow_redirects=False)
        try:
            while True:
                try:
                    await self.deliver_due()
                    updates = await self.call("getUpdates", {"offset": self.offset, "timeout": 15})
                    for update in updates:
                        self.offset = max(self.offset, int(update["update_id"]) + 1)
                        await self.handle_update(update)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    await asyncio.sleep(3)
        finally:
            await self.client.aclose()

    async def call(self, method: str, data: dict):
        assert self.client is not None
        response = await self.client.post(f"https://api.telegram.org/bot{settings.telegram_bot_token}/{method}", json=data)
        response.raise_for_status()
        body = response.json()
        if not body.get("ok"):
            raise RuntimeError("Telegram API request failed")
        return body.get("result")

    async def send(self, chat_id: str, message: str):
        await self.call("sendMessage", {"chat_id": chat_id, "text": message})

    async def handle_update(self, update: dict):
        message = update.get("message") or {}
        chat = message.get("chat") or {}
        if chat.get("type") != "private":
            return
        chat_id = str(chat.get("id", ""))
        command = (message.get("text") or "").strip().split(maxsplit=1)
        if not command:
            return
        if command[0].split("@", 1)[0] == "/id":
            await self.send(chat_id, f"Ваш chat id: {chat_id}")
            return
        if command[0].split("@", 1)[0] != "/start":
            return
        if len(command) < 2:
            await self.send(chat_id, "Чтобы получать напоминания, откройте ссылку из подтверждения заявки и нажмите «Запустить».")
            return
        digest = hashlib.sha256(command[1].encode()).hexdigest()
        with SessionLocal() as db:
            link = db.scalar(select(TelegramLink).where(TelegramLink.token_hash == digest))
            if link is None:
                reply = "Ссылка подключения недействительна или уже использована."
            elif now_local() >= db.get(Booking, link.booking_id).start_at:
                reply = "Подключиться к этой записи уже нельзя."
            elif link.chat_id is not None:
                reply = "Для этой заявки Telegram уже подключён."
            else:
                booking = db.get(Booking, link.booking_id)
                link.chat_id = chat_id
                db.flush()
                reply = f"Telegram подключён к заявке №{booking.id}. Запись {booking_when(booking)}."
                if booking.status == BookingStatus.CANCELLED:
                    reply += " Эта запись отменена администратором."
                db.commit()
        await self.send(chat_id, reply)

    async def deliver_due(self):
        now = utcnow()
        with SessionLocal() as db:
            ensure_telegram_admin_settings(db)
            self.reconcile_reminders(db, now)
            due_rows = list(db.scalars(
                select(TelegramOutbox)
                .where(TelegramOutbox.delivered_at.is_(None), TelegramOutbox.available_at <= now)
                .order_by(TelegramOutbox.id).limit(30)
            ))
            for row in due_rows:
                is_admin_booking = row.kind == "admin_booking" or (
                    row.kind == "event" and row.message.startswith("Новая запись №")
                )
                if is_admin_booking and db.get(TelegramRecipient, row.chat_id) is None:
                    row.delivered_at = now
                    db.commit()
                    continue
                if row.kind == "reminder" and row.booking_id is not None:
                    booking = db.get(Booking, row.booking_id)
                    if booking is None or booking.status == BookingStatus.CANCELLED:
                        row.delivered_at = now
                        db.commit()
                        continue
                try:
                    await self.send(row.chat_id, row.message)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    row.attempts += 1
                    row.available_at = now + timedelta(seconds=min(3600, 5 * (2 ** min(row.attempts, 9))))
                else:
                    row.delivered_at = utcnow()
                    if row.kind == "reminder" and row.booking_id is not None:
                        link = db.get(TelegramLink, row.booking_id)
                        if link:
                            link.reminder_sent = True
                db.commit()
            self.enqueue_reminders(db)

    @staticmethod
    def reconcile_reminders(db: Session, now_utc: datetime):
        current_minutes = effective_reminder_minutes(db)
        now_local_time = now_local()
        rows = db.scalars(select(TelegramOutbox).where(
            TelegramOutbox.kind == "reminder",
            TelegramOutbox.delivered_at.is_(None),
        ))
        for row in rows:
            if row.reminder_minutes == current_minutes:
                continue
            booking = db.get(Booking, row.booking_id) if row.booking_id is not None else None
            if booking is None or booking.status == BookingStatus.CANCELLED:
                row.delivered_at = now_utc
                continue
            link = db.get(TelegramLink, booking.id)
            if link is None or link.reminder_sent:
                row.delivered_at = now_utc
                continue
            due_local = booking.start_at - timedelta(minutes=current_minutes)
            if due_local <= now_local_time:
                row.available_at = now_utc
            else:
                row.available_at = due_local.replace(tzinfo=settings.tz).astimezone(UTC).replace(tzinfo=None)
            row.reminder_minutes = current_minutes
        db.commit()

    @staticmethod
    def enqueue_reminders(db: Session):
        now_local_time = now_local()
        threshold = now_local_time + timedelta(minutes=effective_reminder_minutes(db))
        rows = db.execute(
            select(Booking, TelegramLink)
            .join(TelegramLink, TelegramLink.booking_id == Booking.id)
            .where(TelegramLink.chat_id.is_not(None), TelegramLink.reminder_sent.is_(False),
                   Booking.status != BookingStatus.CANCELLED, Booking.start_at > now_local_time,
                   Booking.start_at <= threshold)
        )
        for booking, link in rows:
            pending_reminder = db.scalar(
                select(TelegramOutbox.id).where(
                    TelegramOutbox.booking_id == booking.id,
                    TelegramOutbox.kind == "reminder",
                    TelegramOutbox.delivered_at.is_(None),
                )
            )
            if pending_reminder is None:
                queue_message(
                    db,
                    f"reminder-{booking.id}-{secrets.token_urlsafe(8)}",
                    link.chat_id,
                    f"Напоминание о записи №{booking.id}: {booking_when(booking)}.",
                    booking_id=booking.id,
                    kind="reminder",
                    reminder_minutes=effective_reminder_minutes(db),
                )
        db.commit()


async def send_test_message(chat_id: str) -> bool:
    if not settings.telegram_bot_token:
        return False
    timeout = httpx.Timeout(5, connect=3)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            response = await client.post(
                f"https://api.telegram.org/bot{settings.telegram_bot_token}/sendMessage",
                json={
                    "chat_id": chat_id,
                    "text": "Медиацентр. Тестовое уведомление. Сюда будут приходить новые заявки.",
                },
            )
            response.raise_for_status()
            return bool(response.json().get("ok"))
    except (httpx.HTTPError, ValueError):
        return False

