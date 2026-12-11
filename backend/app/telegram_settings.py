"""Persisted Telegram administration settings with one-time legacy defaults."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .models import TelegramAdminSettings, TelegramRecipient


def ensure_telegram_admin_settings(db: Session) -> TelegramAdminSettings:
    state = db.get(TelegramAdminSettings, 1)
    if state is None:
        state = TelegramAdminSettings(id=1, reminder_minutes=None, recipients_initialized=False)
        db.add(state)
        db.flush()

    if not state.recipients_initialized:
        legacy_chat_id = settings.telegram_admin_chat_id.strip()
        if legacy_chat_id and db.get(TelegramRecipient, legacy_chat_id) is None:
            db.add(TelegramRecipient(chat_id=legacy_chat_id, name="Администратор"))
        state.recipients_initialized = True
        db.flush()

    return state


def effective_reminder_minutes(db: Session) -> int:
    state = ensure_telegram_admin_settings(db)
    return state.reminder_minutes if state.reminder_minutes is not None else settings.telegram_reminder_minutes


def list_telegram_recipients(db: Session) -> list[TelegramRecipient]:
    ensure_telegram_admin_settings(db)
    return list(db.scalars(select(TelegramRecipient).order_by(TelegramRecipient.name, TelegramRecipient.chat_id)))


def telegram_recipient_chat_ids(db: Session) -> list[str]:
    return [recipient.chat_id for recipient in list_telegram_recipients(db)]
