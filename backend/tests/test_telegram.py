import hashlib
import asyncio
import json
import os
import tempfile
from urllib.parse import parse_qs, urlparse
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from fastapi.testclient import TestClient

os.environ.setdefault("MC_DATABASE_URL", f"sqlite:///{tempfile.mkdtemp()}/telegram-test.db")
os.environ.setdefault("MC_ADMIN_PASSWORD", "test-admin-password")
os.environ.setdefault("MC_BOOKING_MAX_PER_HOUR", "1000")
os.environ.setdefault("MC_BOOKING_MAX_PER_PHONE", "1000")

from app.main import app
from app.config import settings
from app.db import Base, SessionLocal
from app.models import TelegramLink, TelegramOutbox, TelegramRecipient
from app.telegram import TelegramWorker
from app.telegram_settings import ensure_telegram_admin_settings, effective_reminder_minutes

FORM = {
    "department": "Кафедра журналистики", "position": "Доцент", "task": "Интервью",
    "description": "Описание", "goal": "Польза", "phone": "+7 999 123-45-67",
}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def admin(client):
    token = client.post("/api/admin/login", json={"password": "test-admin-password"}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def first_free_slot(client):
    today = date.today()
    days = client.get("/api/availability", params={"from": today, "to": today + timedelta(days=14)}).json()["days"]
    return next(slot["start"] for day in days for slot in day["slots"] if slot["available"])


def test_booking_returns_one_time_telegram_link_and_saves_only_hash(client, monkeypatch):
    monkeypatch.setattr(settings, "telegram_bot_username", "media_test_bot")
    monkeypatch.setattr(settings, "telegram_bot_token", "test-token")
    response = client.post("/api/bookings", json={
        **FORM, "start": first_free_slot(client), "name": "Тест", "phone": "+7 999 123-45-67"
    })
    assert response.status_code == 201
    url = response.json()["telegram_url"]
    assert url.startswith("https://t.me/media_test_bot?start=")
    token = parse_qs(urlparse(url).query)["start"][0]
    with SessionLocal() as db:
        link = db.get(TelegramLink, response.json()["id"])
        assert link.token_hash == hashlib.sha256(token.encode()).hexdigest()
        assert link.token_hash != token

    worker = TelegramWorker()
    sent = []

    async def record_send(chat_id, text):
        sent.append((chat_id, text))

    worker.send = record_send
    asyncio.run(worker.handle_update({
        "update_id": 1,
        "message": {"text": f"/start {token}", "chat": {"id": 99001, "type": "private"}},
    }))
    assert sent[0][0] == "99001"
    with SessionLocal() as db:
        assert db.get(TelegramLink, response.json()["id"]).chat_id == "99001"


def test_outbox_retries_telegram_failure_without_logging_token(monkeypatch):
    worker = TelegramWorker()
    requests = []

    def respond(request):
        requests.append(request.url.path)
        if len(requests) == 1:
            return httpx.Response(502)
        return httpx.Response(200, json={"ok": True, "result": True})

    worker.client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    with SessionLocal() as db:
        for pending in db.scalars(select(TelegramOutbox).where(TelegramOutbox.delivered_at.is_(None))):
            pending.delivered_at = datetime.now(UTC).replace(tzinfo=None)
        for link in db.scalars(select(TelegramLink)):
            link.reminder_sent = True
        row = TelegramOutbox(event_key="telegram-retry-test", chat_id="99002", message="Тест")
        db.add(row)
        db.commit()
        row_id = row.id

    async def run_two_attempts():
        await worker.deliver_due()
        with SessionLocal() as db:
            row = db.get(TelegramOutbox, row_id)
            assert row.attempts == 1
            row.available_at = datetime.now(UTC).replace(tzinfo=None) - timedelta(seconds=1)
            db.commit()
        await worker.deliver_due()
        await worker.client.aclose()

    asyncio.run(run_two_attempts())
    with SessionLocal() as db:
        assert db.get(TelegramOutbox, row_id).delivered_at is not None
    assert len(requests) == 2


def test_admin_cancellation_queues_once_and_restore_can_cancel_again(client, admin):
    response = client.post("/api/bookings", json={
        **FORM, "start": first_free_slot(client), "name": "Тест отмены", "phone": "+7 999 222-33-44"
    })
    assert response.status_code == 201
    booking_id = response.json()["id"]
    with SessionLocal() as db:
        db.add(TelegramLink(booking_id=booking_id, token_hash=f"test-hash-{booking_id}", chat_id="123456"))
        db.commit()

    patch = {"status": "cancelled"}
    assert client.patch(f"/api/admin/bookings/{booking_id}", json=patch, headers=admin).status_code == 200
    assert client.patch(f"/api/admin/bookings/{booking_id}", json=patch, headers=admin).status_code == 200
    with SessionLocal() as db:
        assert len(list(db.scalars(select(TelegramOutbox).where(TelegramOutbox.booking_id == booking_id)))) == 1

    assert client.patch(f"/api/admin/bookings/{booking_id}", json={"status": "confirmed"}, headers=admin).status_code == 200
    assert client.patch(f"/api/admin/bookings/{booking_id}", json=patch, headers=admin).status_code == 200
    with SessionLocal() as db:
        assert len(list(db.scalars(select(TelegramOutbox).where(TelegramOutbox.booking_id == booking_id)))) == 2


def test_undelivered_reminder_can_be_requeued_after_restore(client, admin, monkeypatch):
    monkeypatch.setattr(settings, "telegram_reminder_minutes", 60 * 24 * 30)
    response = client.post("/api/bookings", json={
        **FORM, "start": first_free_slot(client), "name": "Тест напоминания", "phone": "+7 999 333-44-55"
    })
    assert response.status_code == 201
    booking_id = response.json()["id"]
    with SessionLocal() as db:
        db.add(TelegramLink(booking_id=booking_id, token_hash=f"reminder-hash-{booking_id}", chat_id="123457"))
        db.add(TelegramOutbox(
            event_key=f"reminder-{booking_id}", chat_id="123457", message="Напоминание",
            booking_id=booking_id, kind="reminder", delivered_at=datetime.now(UTC).replace(tzinfo=None),
        ))
        db.commit()

    cancelled = client.patch(
        f"/api/admin/bookings/{booking_id}", json={"status": "cancelled"}, headers=admin
    )
    assert cancelled.status_code == 200
    with SessionLocal() as db:
        TelegramWorker.enqueue_reminders(db)
        assert db.scalar(select(TelegramOutbox.id).where(
            TelegramOutbox.booking_id == booking_id,
            TelegramOutbox.kind == "reminder",
            TelegramOutbox.delivered_at.is_(None),
        )) is None

    restored = client.patch(
        f"/api/admin/bookings/{booking_id}", json={"status": "confirmed"}, headers=admin
    )
    assert restored.status_code == 200
    with SessionLocal() as db:
        TelegramWorker.enqueue_reminders(db)
        TelegramWorker.enqueue_reminders(db)
        pending = list(db.scalars(select(TelegramOutbox).where(
            TelegramOutbox.booking_id == booking_id,
            TelegramOutbox.kind == "reminder",
            TelegramOutbox.delivered_at.is_(None),
        )))
        assert len(pending) == 1
        pending[0].delivered_at = datetime.now(UTC).replace(tzinfo=None)
        db.get(TelegramLink, booking_id).reminder_sent = True
        db.commit()
        TelegramWorker.enqueue_reminders(db)
        assert len(list(db.scalars(select(TelegramOutbox).where(
            TelegramOutbox.booking_id == booking_id,
            TelegramOutbox.kind == "reminder",
        )))) == 2


def test_telegram_admin_recipient_management_and_test_send(client, admin, monkeypatch):
    monkeypatch.setattr(settings, "telegram_admin_chat_id", "-100123")
    monkeypatch.setattr(settings, "telegram_reminder_minutes", 720)
    assert client.get("/api/admin/telegram").status_code == 401

    response = client.get("/api/admin/telegram", headers=admin)
    assert response.status_code == 200
    assert response.json() == {
        "enabled": False, "bot_username": "", "reminder_minutes": 720, "recipients": []
    }

    for bad_id in ("0123", "-123", "12345678901234567", "12x"):
        assert client.post(
            "/api/admin/telegram/recipients", json={"chat_id": bad_id, "name": "Оператор"}, headers=admin
        ).status_code == 422
    assert client.post(
        "/api/admin/telegram/recipients", json={"chat_id": "123456", "name": "   "}, headers=admin
    ).status_code == 422

    first = client.post(
        "/api/admin/telegram/recipients",
        json={"chat_id": "123456", "name": "  Иван  "},
        headers=admin,
    )
    assert first.status_code == 200
    assert {r["chat_id"]: r["name"] for r in first.json()["recipients"]} == {"123456": "Иван"}
    assert client.post(
        "/api/admin/telegram/recipients", json={"chat_id": "123456", "name": "Повтор"}, headers=admin
    ).status_code == 409
    second = client.post(
        "/api/admin/telegram/recipients", json={"chat_id": "654321", "name": "Мария"}, headers=admin
    )
    assert second.status_code == 200

    interval = client.patch("/api/admin/telegram", json={"reminder_minutes": 90}, headers=admin)
    assert interval.status_code == 200
    assert interval.json()["reminder_minutes"] == 90
    assert client.patch(
        "/api/admin/telegram", json={"reminder_minutes": 10081}, headers=admin
    ).status_code == 422

    monkeypatch.setattr(settings, "telegram_bot_token", "safe-test-token")
    reminder_booking_response = client.post("/api/bookings", json={
        **FORM,
        "start": next(
            slot["start"]
            for day in client.get("/api/availability", params={
                "from": date.today() + timedelta(days=2),
                "to": date.today() + timedelta(days=14),
            }).json()["days"]
            for slot in day["slots"]
            if slot["available"]
        ),
        "name": "Тест интервала",
        "phone": "+7 999 555-66-77",
    })
    assert reminder_booking_response.status_code == 201
    reminder_booking_id = reminder_booking_response.json()["id"]
    with SessionLocal() as db:
        db.add(TelegramLink(
            booking_id=reminder_booking_id,
            token_hash=f"interval-hash-{reminder_booking_id}",
            chat_id="765432",
        ))
        pending_reminder = TelegramOutbox(
            event_key=f"interval-reminder-{reminder_booking_id}",
            chat_id="765432",
            message="Напоминание",
            booking_id=reminder_booking_id,
            kind="reminder",
            reminder_minutes=720,
        )
        db.add(pending_reminder)
        db.commit()
        pending_id = pending_reminder.id
        TelegramWorker.reconcile_reminders(db, datetime.now(UTC).replace(tzinfo=None))
        short_interval_due = db.get(TelegramOutbox, pending_id).available_at
        assert short_interval_due > datetime.now(UTC).replace(tzinfo=None)
        client.patch("/api/admin/telegram", json={"reminder_minutes": 10080}, headers=admin)
        TelegramWorker.reconcile_reminders(db, datetime.now(UTC).replace(tzinfo=None))
        assert db.get(TelegramOutbox, pending_id).available_at <= datetime.now(UTC).replace(tzinfo=None)
        booking_chat_ids = set(db.scalars(select(TelegramOutbox.chat_id).where(
            TelegramOutbox.booking_id == reminder_booking_id,
            TelegramOutbox.kind == "admin_booking",
        )))
        assert booking_chat_ids == {"123456", "654321"}

    with SessionLocal() as db:
        db.add_all([
            TelegramOutbox(event_key="admin-delete-new", chat_id="123456", message="Новая запись №1",
                           kind="admin_booking"),
            TelegramOutbox(event_key="admin-delete-old", chat_id="123456", message="Новая запись №2",
                           kind="event"),
            TelegramOutbox(event_key="personal-stays", chat_id="123456", message="Администратор отменил вашу запись",
                           kind="event", booking_id=1),
        ])
        db.commit()

    sent = []

    async def mock_send(chat_id):
        sent.append(chat_id)
        return True

    monkeypatch.setattr("app.admin.send_test_message", mock_send)
    assert client.post("/api/admin/telegram/recipients/123456/test", headers=admin).json() == {"ok": True}
    assert sent == ["123456"]
    assert client.post("/api/admin/telegram/recipients/777777/test", headers=admin).status_code == 404

    async def failed_send(chat_id):
        return False

    monkeypatch.setattr("app.admin.send_test_message", failed_send)
    failure = client.post("/api/admin/telegram/recipients/123456/test", headers=admin)
    assert failure.status_code == 502
    assert "safe-test-token" not in failure.text
    assert "Не удалось отправить" in failure.json()["detail"]

    removed = client.delete("/api/admin/telegram/recipients/123456", headers=admin)
    assert removed.status_code == 200
    assert "123456" not in {r["chat_id"] for r in removed.json()["recipients"]}
    with SessionLocal() as db:
        assert db.get(TelegramOutbox, db.scalar(select(TelegramOutbox.id).where(
            TelegramOutbox.event_key == "admin-delete-new"
        ))).delivered_at is not None
        assert db.get(TelegramOutbox, db.scalar(select(TelegramOutbox.id).where(
            TelegramOutbox.event_key == "admin-delete-old"
        ))).delivered_at is not None
        assert db.get(TelegramOutbox, db.scalar(select(TelegramOutbox.id).where(
            TelegramOutbox.event_key == "personal-stays"
        ))).delivered_at is None

    client.delete("/api/admin/telegram/recipients/654321", headers=admin)
    assert client.get("/api/admin/telegram", headers=admin).json()["recipients"] == []
    assert client.get("/api/admin/telegram", headers=admin).json()["recipients"] == []


def test_legacy_recipient_is_seeded_once_and_reminder_default_is_preserved(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "telegram_admin_chat_id", "-123456")
    monkeypatch.setattr(settings, "telegram_reminder_minutes", 1000)
    engine = create_engine(f"sqlite:///{tmp_path / 'legacy.db'}")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        assert effective_reminder_minutes(db) == 1000
        assert [(r.chat_id, r.name) for r in db.query(TelegramRecipient).all()] == [
            ("-123456", "Администратор")
        ]
        db.delete(db.get(TelegramRecipient, "-123456"))
        db.commit()
        ensure_telegram_admin_settings(db)
        assert db.query(TelegramRecipient).count() == 0
    engine.dispose()
