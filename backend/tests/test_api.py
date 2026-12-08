import os
import tempfile
from datetime import date, timedelta

os.environ["MC_DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"
os.environ["MC_ADMIN_PASSWORD"] = "test-admin-password"
os.environ["MC_BOOKING_MAX_PER_HOUR"] = "1000"
os.environ["MC_BOOKING_MAX_PER_PHONE"] = "1000"

import pytest
from fastapi.testclient import TestClient

from app.main import app


# Обязательные поля заявки в медиастудию (кроме времени, имени и телефона)
FORM = {
    "department": "Кафедра журналистики",
    "position": "Доцент",
    "task": "Видеоролик ко дню открытых дверей",
    "description": "Интервью с деканом, 2 камеры",
    "goal": "Привлечение абитуриентов",
}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def admin(client):
    r = client.post("/api/admin/login", json={"password": "test-admin-password"})
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['token']}"}


def all_slots(client):
    today = date.today()
    r = client.get("/api/availability", params={"from": today, "to": today + timedelta(days=14)})
    assert r.status_code == 200
    return [s for d in r.json()["days"] for s in d["slots"]]


def first_free_slot(client) -> str:
    return next(s["start"] for s in all_slots(client) if s["available"])


def book(client, start, name="Иван"):
    return client.post("/api/bookings", json={**FORM, "start": start, "name": name, "phone": "+7 999 123-45-67"})


def test_config(client):
    r = client.get("/api/config")
    assert r.status_code == 200
    assert r.json()["slot_minutes"] > 0
    assert r.json()["max_booking_slots"] >= 1


def test_default_schedule_has_evening_slots(client):
    assert any("T20:30:00" in s["start"] for s in all_slots(client))


def test_book_and_slot_becomes_taken(client):
    start = first_free_slot(client)
    r = book(client, start)
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "confirmed"
    assert book(client, start, "Пётр").status_code == 409
    assert first_free_slot(client) != start


def test_multi_slot_booking(client):
    days = client.get(
        "/api/availability", params={"from": date.today(), "to": date.today() + timedelta(days=14)}
    ).json()["days"]
    # День, где первые четыре окна вечера свободны: берём 3 подряд, начиная со второго
    day = next(d for d in days if len(d["slots"]) > 6 and all(s["available"] for s in d["slots"][-4:]))
    s = day["slots"]
    a, b, c, d = s[-4]["start"], s[-3]["start"], s[-2]["start"], s[-1]["start"]
    body = lambda start, n, name: {**FORM, "start": start, "slots": n, "name": name, "phone": "+79990001122"}

    # Не помещается в рабочий день
    assert client.post("/api/bookings", json=body(b, 4, "Длинный")).status_code == 422
    assert client.post("/api/bookings", json=body(b, 99, "Огромный")).status_code == 422

    r = client.post("/api/bookings", json=body(b, 2, "Двойной"))
    assert r.status_code == 201, r.text
    assert r.json()["end"] == d  # конец = начало последнего окна дня

    taken = {x["start"]: x["available"] for x in all_slots(client)}
    assert not taken[b] and not taken[c] and taken[a] and taken[d]
    # Пересечение со вторым окном брони — 409
    assert client.post("/api/bookings", json=body(a, 2, "Пересёкся")).status_code == 409
    assert client.post("/api/bookings", json=body(c, 1, "Внутри")).status_code == 409
    assert client.post("/api/bookings", json=body(d, 1, "После")).status_code == 201


def test_rejects_off_grid_time(client):
    start = first_free_slot(client).replace(":00:00", ":07:00").replace(":30:00", ":07:00")
    assert book(client, start).status_code == 422


def test_rejects_bad_phone_and_naive_datetime(client):
    start = first_free_slot(client)
    assert client.post("/api/bookings", json={**FORM, "start": start, "name": "A", "phone": "abc"}).status_code == 422
    assert (
        client.post("/api/bookings", json={**FORM, "start": start[:19], "name": "A", "phone": "+79991234567"}).status_code
        == 422
    )


def test_admin_requires_auth(client):
    assert client.get("/api/admin/bookings").status_code == 401
    assert client.get("/api/admin/bookings", headers={"Authorization": "Bearer 1.bad"}).status_code == 401
    assert client.post("/api/admin/login", json={"password": "nope"}).status_code == 401


def test_admin_list_and_cancel_frees_slot(client, admin):
    start = first_free_slot(client)
    booking_id = book(client, start, "Анна").json()["id"]

    items = client.get("/api/admin/bookings", headers=admin).json()
    mine = next(b for b in items if b["id"] == booking_id)
    assert mine["phone"] == "+7 999 123-45-67"

    r = client.patch(f"/api/admin/bookings/{booking_id}", json={"status": "cancelled"}, headers=admin)
    assert r.status_code == 200
    assert first_free_slot(client) == start

    # кто-то занял освободившееся время — вернуть отменённую запись нельзя
    assert book(client, start, "Олег").status_code == 201
    r = client.patch(f"/api/admin/bookings/{booking_id}", json={"status": "confirmed"}, headers=admin)
    assert r.status_code == 409


def test_admin_schedule_update(client, admin):
    sch = client.get("/api/admin/schedule", headers=admin).json()
    for d in sch["days"]:
        d.update(enabled=True, start="10:00", end="12:00")
    sch["slot_minutes"] = 60
    r = client.put("/api/admin/schedule", json=sch, headers=admin)
    assert r.status_code == 200, r.text
    starts = {s["start"][11:16] for s in all_slots(client)}
    assert starts <= {"10:00", "11:00"}

    sch["days"][0].update(start="12:00", end="10:00")
    assert client.put("/api/admin/schedule", json=sch, headers=admin).status_code == 422


def test_login_rate_limit(client):
    from app.auth import login_limiter

    login_limiter.reset()
    try:
        codes = [client.post("/api/admin/login", json={"password": "nope"}) for _ in range(5)]
        assert [r.status_code for r in codes] == [401, 401, 401, 401, 429]
        assert "Осталось попыток: 1" in codes[3].json()["detail"]
        assert int(codes[4].headers["Retry-After"]) > 0

        # даже верный пароль не пускает, пока блокировка не снята
        r = client.post("/api/admin/login", json={"password": "test-admin-password"})
        assert r.status_code == 429
    finally:
        login_limiter.reset()

    # удачный вход сбрасывает счётчик неудач
    client.post("/api/admin/login", json={"password": "nope"})
    assert client.post("/api/admin/login", json={"password": "test-admin-password"}).status_code == 200
    r = client.post("/api/admin/login", json={"password": "nope"})
    assert "Осталось попыток: 4" in r.json()["detail"]
    login_limiter.reset()


def test_extreme_dates_are_422_not_500(client, admin):
    for start in ["0001-01-01T00:00:00+14:00", "9999-12-31T23:59:59-12:00"]:
        r = client.post("/api/bookings", json={**FORM, "start": start, "name": "A", "phone": "+79991234567"})
        assert r.status_code == 422
    assert client.get("/api/admin/bookings", params={"to": "9999-12-31"}, headers=admin).status_code == 422


def test_malformed_tokens_are_401(client):
    for token in ["12.abc", "99999999999999999999.x", ".", "abc", "²².x", "12.\xe9"]:
        header = f"Bearer {token}".encode("latin-1")
        r = client.get("/api/admin/bookings", headers={"Authorization": header})
        assert r.status_code == 401, token


def test_phone_validation(client):
    start = first_free_slot(client)
    for phone in ["-------", "()()()()()()()", "٠٩٩٩١٢٣٤٥٦٧", "+7 999"]:
        r = client.post("/api/bookings", json={**FORM, "start": start, "name": "A", "phone": phone})
        assert r.status_code == 422, phone
    r = client.post("/api/bookings", json={**FORM, "start": start, "name": "a\x00b", "phone": "+79991234567"})
    assert r.status_code == 422


def test_per_phone_cap(client, admin, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "booking_max_per_phone", 2)
    free = [s["start"] for s in all_slots(client) if s["available"]]
    body = lambda s, p: {**FORM, "start": s, "name": "Cap", "phone": p}
    ids = [client.post("/api/bookings", json=body(s, "8 (900) 555-00-11")).json()["id"] for s in free[:2]]
    r = client.post("/api/bookings", json=body(free[2], "+7 900 555 00 11"))
    assert r.status_code == 429 and "свяжитесь" in r.json()["detail"]
    for i in ids:
        client.patch(f"/api/admin/bookings/{i}", json={"status": "cancelled"}, headers=admin)


def test_booking_rate_limit(client, admin, monkeypatch):
    from app.auth import booking_limiter
    from app.config import settings

    monkeypatch.setattr(settings, "booking_max_per_hour", 2)
    booking_limiter.reset()
    free = [s["start"] for s in all_slots(client) if s["available"]]
    ids = []
    for i, s in enumerate(free[:3]):
        r = client.post("/api/bookings", json={**FORM, "start": s, "name": "Rl", "phone": f"+7900000000{i}"})
        if i < 2:
            assert r.status_code == 201
            ids.append(r.json()["id"])
        else:
            assert r.status_code == 429 and int(r.headers["Retry-After"]) > 0
    booking_limiter.reset()
    for i in ids:
        client.patch(f"/api/admin/bookings/{i}", json={"status": "cancelled"}, headers=admin)


def test_limiter_does_not_grow_on_reads():
    from app.auth import RateLimiter

    lim = RateLimiter(5, 60)
    for i in range(100):
        assert lim.retry_after(f"10.0.0.{i}") == 0
    assert lim._events == {}


def test_health_headers_and_spa(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["cache-control"] == "no-store"
    assert client.get("/api/unknown").status_code == 404
    big = client.post("/api/bookings", content=b"x" * 70_000, headers={"content-type": "application/json"})
    assert big.status_code == 413


def test_application_fields_and_lab_patch(client, admin):
    start = first_free_slot(client)
    day = start[:10]
    body = {
        **FORM,
        "start": start,
        "name": "Иванов Иван Иванович",
        "phone": "+7 999 000-11-22",
        "planned_duration": "3 минуты",
        "desired_delivery": f"{day}T08:00",  # раньше съёмки
    }
    r = client.post("/api/bookings", json=body)
    assert r.status_code == 422 and isinstance(r.json()["detail"], list)

    # Обязательные поля бланка
    for f in ("department", "position", "task", "description", "goal"):
        bad = {**body, f: "  ", "desired_delivery": None}
        assert client.post("/api/bookings", json=bad).status_code == 422, f

    body["desired_delivery"] = "2099-01-10T15:30"
    r = client.post("/api/bookings", json=body)
    assert r.status_code == 201
    bid = r.json()["id"]

    rows = client.get("/api/admin/bookings", headers=admin).json()
    mine = next(b for b in rows if b["id"] == bid)
    assert mine["department"] == FORM["department"]
    assert mine["planned_duration"] == "3 минуты"
    assert mine["desired_delivery"].startswith("2099-01-10T15:30")
    assert mine["final_duration"] is None

    # Лаборатория заполняет итоги — статус не меняется
    r = client.patch(
        f"/api/admin/bookings/{bid}",
        json={"final_duration": "3:20", "work_time": "6 часов", "actual_delivery": "2099-01-09T12:00"},
        headers=admin,
    )
    assert r.status_code == 200
    out = r.json()
    assert out["final_duration"] == "3:20" and out["work_time"] == "6 часов"
    assert out["actual_delivery"].startswith("2099-01-09T12:00") and out["status"] == "confirmed"

    # Пустая строка очищает поле
    r = client.patch(f"/api/admin/bookings/{bid}", json={"work_time": ""}, headers=admin)
    assert r.json()["work_time"] is None and r.json()["final_duration"] == "3:20"
    client.patch(f"/api/admin/bookings/{bid}", json={"status": "cancelled"}, headers=admin)


def test_migration_adds_columns(tmp_path):
    """Старая база без новых колонок дополняется при запуске."""
    import sqlite3

    from sqlalchemy import create_engine, inspect

    import app.db as db

    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.execute(
        "CREATE TABLE bookings (id INTEGER PRIMARY KEY, start_at DATETIME, end_at DATETIME, name VARCHAR(100),"
        " phone VARCHAR(30), email VARCHAR(254), comment TEXT, status VARCHAR(20), created_at DATETIME)"
    )
    con.execute("INSERT INTO bookings VALUES (1, '2026-01-01 10:00:00', '2026-01-01 10:30:00', 'Old', '+7900', NULL, NULL, 'confirmed', NULL)")
    con.commit()
    con.close()

    old_engine = db.engine
    db.engine = create_engine(f"sqlite:///{path}")
    try:
        db.add_missing_columns()
        cols = {c["name"] for c in inspect(db.engine).get_columns("bookings")}
        assert {"department", "task", "desired_delivery", "actual_delivery", "work_time"} <= cols
        with db.engine.connect() as c:
            assert c.exec_driver_sql("select name from bookings").scalar() == "Old"
    finally:
        db.engine.dispose()
        db.engine = old_engine


# ---------- Перерывы, особые дни, новости ----------

from app.schedule import Schedule  # noqa: E402


@pytest.fixture
def sched(client, admin):
    """Чистое расписание 10–14, окна по 60 минут; после теста возвращает прежнее."""
    original = client.get("/api/admin/schedule", headers=admin).json()
    sch = {**original, "days": [dict(d, enabled=True, start="10:00", end="14:00", breaks=[]) for d in original["days"]]}
    sch.update(slot_minutes=60, booking_horizon_days=60, min_lead_minutes=0)
    r = client.put("/api/admin/schedule", json=sch, headers=admin)
    assert r.status_code == 200, r.text
    yield sch
    client.put("/api/admin/schedule", json=original, headers=admin)


def day_info(client, day):
    r = client.get("/api/availability", params={"from": day, "to": day})
    assert r.status_code == 200
    return r.json()["days"][0]


def starts(day_json):
    return [s["start"][11:16] for s in day_json["slots"]]


def put_exc(client, admin, day, **body):
    r = client.put(f"/api/admin/exceptions/{day}", json=body, headers=admin)
    assert r.status_code == 200, r.text
    return r.json()


def test_weekly_break_removes_slots(client, admin, sched):
    day = date.today() + timedelta(days=20)
    assert starts(day_info(client, day)) == ["10:00", "11:00", "12:00", "13:00"]
    sched["days"][day.weekday()]["breaks"] = [{"start": "11:00", "end": "12:00"}]
    assert client.put("/api/admin/schedule", json=sched, headers=admin).status_code == 200
    assert starts(day_info(client, day)) == ["10:00", "12:00", "13:00"]


def test_break_validation_and_old_schedule_json():
    old = (
        '{"days": [' + ",".join(['{"enabled": true, "start": "09:00:00", "end": "18:00:00"}'] * 7) + "],"
        ' "slot_minutes": 30, "booking_horizon_days": 30, "min_lead_minutes": 60}'
    )
    assert Schedule.model_validate_json(old).days[0].breaks == []
    day = {"enabled": True, "start": "09:00", "end": "18:00"}
    from pydantic import ValidationError

    for bad in (
        [{"start": "08:00", "end": "10:00"}],  # выходит за рабочее время
        [{"start": "12:00", "end": "13:00"}, {"start": "12:30", "end": "14:00"}],  # пересекаются
        [{"start": "13:00", "end": "12:00"}],  # конец раньше начала
    ):
        with pytest.raises(ValidationError):
            Schedule.model_validate({**Schedule.model_validate_json(old).model_dump(), "days": [{**day, "breaks": bad}] * 7})


def test_closed_date(client, admin, sched):
    day = date.today() + timedelta(days=21)
    try:
        put_exc(client, admin, day, closed=True, note="Санитарный день")
        info = day_info(client, day)
        assert info["slots"] == [] and info["note"] == "Санитарный день"
        start = f"{day}T11:00:00+03:00"
        r = client.post("/api/bookings", json={**FORM, "start": start, "name": "А", "phone": "+7 999 123-45-67"})
        assert r.status_code == 422
        listed = client.get(
            "/api/admin/exceptions", params={"from": day, "to": day}, headers=admin
        ).json()
        assert listed == [{"date": str(day), "closed": True, "blocks": [], "note": "Санитарный день"}]
    finally:
        assert client.delete(f"/api/admin/exceptions/{day}", headers=admin).status_code == 204
    assert len(day_info(client, day)["slots"]) == 4


def test_partial_block_and_multislot_over_break(client, admin, sched):
    day = date.today() + timedelta(days=22)
    try:
        put_exc(client, admin, day, blocks=[{"start": "12:00", "end": "13:00"}], note="Съёмка в студии")
        info = day_info(client, day)
        assert starts(info) == ["10:00", "11:00", "13:00"]
        assert info["note"] == "Съёмка в студии"
        slot = next(s["start"] for s in info["slots"] if s["start"][11:16] == "11:00")
        r = client.post(
            "/api/bookings", json={**FORM, "start": slot, "slots": 2, "name": "Б", "phone": "+7 999 123-45-67"}
        )
        assert r.status_code == 422
        assert "не помещается" in r.json()["detail"]
    finally:
        client.delete(f"/api/admin/exceptions/{day}", headers=admin)


def test_exception_reports_affected_without_cancelling(client, admin, sched):
    day = date.today() + timedelta(days=23)
    slot = next(s["start"] for s in day_info(client, day)["slots"] if s["start"][11:16] == "11:00")
    b = client.post("/api/bookings", json={**FORM, "start": slot, "name": "Вера", "phone": "+7 999 123-45-67"})
    assert b.status_code == 201
    try:
        res = put_exc(client, admin, day, closed=True)
        assert [a["id"] for a in res["affected"]] == [b.json()["id"]]
        assert set(res["affected"][0]) == {"id", "start", "end", "name", "phone"}
        assert res["news"] is None
        items = client.get("/api/admin/bookings", headers=admin).json()
        assert next(i for i in items if i["id"] == b.json()["id"])["status"] == "confirmed"
        # Блок, не задевающий запись
        res = put_exc(client, admin, day, blocks=[{"start": "13:00", "end": "14:00"}])
        assert res["affected"] == []
        # Недельный перерыв поверх записи отражается в ответе PUT /schedule
        sched["days"][day.weekday()]["breaks"] = [{"start": "11:00", "end": "12:00"}]
        r = client.put("/api/admin/schedule", json=sched, headers=admin).json()
        assert b.json()["id"] in [a["id"] for a in r["affected"]]
        assert r["schedule"]["days"][0]["breaks"] is not None
    finally:
        client.delete(f"/api/admin/exceptions/{day}", headers=admin)
        client.patch(f"/api/admin/bookings/{b.json()['id']}", json={"status": "cancelled"}, headers=admin)


def test_announce_creates_news(client, admin, sched):
    day = date.today() + timedelta(days=24)
    try:
        res = put_exc(
            client, admin, day, closed=True, announce={"title": "Выходной  ", "body": "Студия закрыта\nна ремонт"}
        )
        assert res["news"]["title"] == "Выходной"
        titles = [n["title"] for n in client.get("/api/news").json()]
        assert "Выходной" in titles
        client.delete(f"/api/admin/news/{res['news']['id']}", headers=admin)
    finally:
        client.delete(f"/api/admin/exceptions/{day}", headers=admin)


def test_news_crud_and_expiry(client, admin):
    r = client.post("/api/admin/news", json={"title": "Привет", "body": "Текст\nновости"}, headers=admin)
    assert r.status_code == 201, r.text
    nid = r.json()["id"]
    assert set(r.json()) == {"id", "title", "body", "created_at", "visible_until"}
    assert nid in [n["id"] for n in client.get("/api/news").json()]

    r = client.put(f"/api/admin/news/{nid}", json={"title": "Новое", "body": "Тело"}, headers=admin)
    assert r.status_code == 200 and r.json()["title"] == "Новое"

    yesterday = str(date.today() - timedelta(days=1))
    client.put(f"/api/admin/news/{nid}", json={"title": "Старое", "body": "Тело", "visible_until": yesterday}, headers=admin)
    assert nid not in [n["id"] for n in client.get("/api/news").json()]
    assert nid in [n["id"] for n in client.get("/api/admin/news", headers=admin).json()]

    assert client.delete(f"/api/admin/news/{nid}", headers=admin).status_code == 204
    assert client.delete(f"/api/admin/news/{nid}", headers=admin).status_code == 404
    assert client.put(f"/api/admin/news/{nid}", json={"title": "x", "body": "y"}, headers=admin).status_code == 404
    assert client.post("/api/admin/news", json={"title": " ", "body": "y"}, headers=admin).status_code == 422
    assert client.get("/api/news", params={"limit": 100}).status_code == 422


def test_new_admin_endpoints_require_auth(client):
    d = date.today()
    assert client.get("/api/admin/exceptions", params={"from": d, "to": d}).status_code == 401
    assert client.put(f"/api/admin/exceptions/{d}", json={}).status_code == 401
    assert client.delete(f"/api/admin/exceptions/{d}").status_code == 401
    assert client.get("/api/admin/news").status_code == 401
    assert client.post("/api/admin/news", json={"title": "a", "body": "b"}).status_code == 401
    assert client.put("/api/admin/news/1", json={"title": "a", "body": "b"}).status_code == 401
    assert client.delete("/api/admin/news/1").status_code == 401


def test_block_with_seconds_rejected(client, admin):
    day = date.today() + timedelta(days=20)
    r = client.put(
        f"/api/admin/exceptions/{day}",
        json={"blocks": [{"start": "10:00:00", "end": "10:00:30"}]},
        headers=admin,
    )
    assert r.status_code == 422
