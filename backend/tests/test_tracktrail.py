"""TrackTrail backend integration tests."""
import base64
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path("/app/frontend/.env"))
load_dotenv(Path("/app/backend/.env"))

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]

TOKEN = "test-token-abc"
USER_ID = "user_test_abc123"
EMAIL = "test@example.com"
AUTH = {"Authorization": f"Bearer {TOKEN}"}

def _make_selfie_b64() -> str:
    from io import BytesIO
    from PIL import Image
    img = Image.new("RGB", (256, 256), (200, 120, 80))
    buf = BytesIO()
    img.save(buf, "JPEG")
    return base64.b64encode(buf.getvalue()).decode()

PNG_B64 = _make_selfie_b64()


@pytest.fixture(scope="session", autouse=True)
def seed_session():
    """Seed user + session directly in Mongo."""
    m = MongoClient(MONGO_URL)
    db = m[DB_NAME]
    db.users.update_one(
        {"user_id": USER_ID},
        {"$set": {
            "user_id": USER_ID, "email": EMAIL, "name": "Test Runner",
            "grade": "11", "school": "Test HS", "county": "Miami-Dade",
            "state": "FL", "region": "South", "gender": "M",
            "created_at": datetime.now(timezone.utc),
        }},
        upsert=True,
    )
    db.user_sessions.update_one(
        {"session_token": TOKEN},
        {"$set": {
            "session_token": TOKEN, "user_id": USER_ID,
            "created_at": datetime.now(timezone.utc),
            "expires_at": datetime.now(timezone.utc) + timedelta(days=7),
        }},
        upsert=True,
    )
    # clean prior test artifacts
    db.races.delete_many({"user_id": USER_ID})
    db.goals.delete_many({"user_id": USER_ID})
    yield
    db.races.delete_many({"user_id": USER_ID})
    db.goals.delete_many({"user_id": USER_ID})


# ---------- Health ----------
def test_health():
    r = requests.get(f"{BASE_URL}/api/", timeout=15)
    assert r.status_code == 200
    assert r.json().get("ok") is True


# ---------- Auth negatives ----------
def test_missing_bearer():
    r = requests.get(f"{BASE_URL}/api/auth/me", timeout=15)
    assert r.status_code == 401


def test_invalid_bearer():
    r = requests.get(f"{BASE_URL}/api/auth/me",
                     headers={"Authorization": "Bearer nope-nope"}, timeout=15)
    assert r.status_code == 401


def test_auth_session_bad_id():
    r = requests.post(f"{BASE_URL}/api/auth/session",
                      json={"session_id": "x"}, timeout=15)
    assert r.status_code == 401


def test_auth_me_ok():
    r = requests.get(f"{BASE_URL}/api/auth/me", headers=AUTH, timeout=15)
    assert r.status_code == 200
    assert r.json()["user"]["user_id"] == USER_ID


# ---------- Users ----------
def test_update_user_me():
    r = requests.put(f"{BASE_URL}/api/users/me", headers=AUTH,
                     json={"grade": "12", "school": "Test HS Updated"}, timeout=15)
    assert r.status_code == 200
    u = r.json()["user"]
    assert u["grade"] == "12"
    assert u["school"] == "Test HS Updated"


# ---------- Races + PRs ----------
_created_race_id = {"id": None}


def test_create_race():
    payload = {
        "event": "1600m", "time_seconds": 260.5, "time_display": "4:20.50",
        "meet_name": "TEST Meet", "date": "2026-01-15", "place": 3, "notes": "TEST"
    }
    r = requests.post(f"{BASE_URL}/api/races", headers=AUTH, json=payload, timeout=15)
    assert r.status_code == 200, r.text
    race = r.json()["race"]
    assert race["user_id"] == USER_ID
    assert race["event"] == "1600m"
    _created_race_id["id"] = race["race_id"]


def test_create_race_second_event():
    payload = {
        "event": "800m", "time_seconds": 120.0, "time_display": "2:00.00",
        "meet_name": "TEST Meet 2", "date": "2026-01-20"
    }
    r = requests.post(f"{BASE_URL}/api/races", headers=AUTH, json=payload, timeout=15)
    assert r.status_code == 200


def test_list_races():
    r = requests.get(f"{BASE_URL}/api/races/me", headers=AUTH, timeout=15)
    assert r.status_code == 200
    races = r.json()["races"]
    assert len(races) >= 2


def test_prs():
    r = requests.get(f"{BASE_URL}/api/prs/me", headers=AUTH, timeout=15)
    assert r.status_code == 200
    prs = r.json()["prs"]
    assert "1600m" in prs and "800m" in prs
    assert prs["1600m"]["time_seconds"] == 260.5


# ---------- Rankings ----------
def test_rankings_state_1600m():
    r = requests.get(f"{BASE_URL}/api/rankings",
                     params={"event": "1600m", "scope": "state"},
                     headers=AUTH, timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert data["event"] == "1600m"
    assert data["scope"] == "state"
    assert len(data["rows"]) > 0
    # user's row present (they logged a 1600m)
    assert any(row.get("is_you") for row in data["rows"])
    assert data["my_rank"] is not None


# ---------- Goals ----------
_goal_id = {"id": None}


def test_create_goal():
    payload = {
        "event": "1600m", "target_time_seconds": 250.0,
        "target_time_display": "4:10.00", "target_date": "2026-06-01"
    }
    r = requests.post(f"{BASE_URL}/api/goals", headers=AUTH, json=payload, timeout=15)
    assert r.status_code == 200
    g = r.json()["goal"]
    assert g["target_time_seconds"] == 250.0
    _goal_id["id"] = g["goal_id"]


def test_get_goals_trajectory():
    r = requests.get(f"{BASE_URL}/api/goals/me", headers=AUTH, timeout=15)
    assert r.status_code == 200
    goals = r.json()["goals"]
    assert len(goals) >= 1
    g = goals[0]
    assert "trajectory" in g
    assert len(g["trajectory"]) == 7
    assert g["current_pr_seconds"] == 260.5


# ---------- Recruitment forecast (Claude Sonnet 5) ----------
def test_recruitment_forecast():
    r = requests.post(f"{BASE_URL}/api/recruitment/forecast", headers=AUTH,
                      json={"focus_event": "1600m"}, timeout=120)
    assert r.status_code == 200, r.text
    data = r.json()
    assert "forecast" in data
    assert data["focus_event"] == "1600m"
    assert "prs" in data


# ---------- Avatar generation (Nano Banana) ----------
_avatar_path = {"p": None}


def test_avatar_generate():
    r = requests.post(f"{BASE_URL}/api/avatar/generate", headers=AUTH,
                      json={"selfie_base64": PNG_B64, "style": "vibrant",
                            "kit_color": "coral", "background": "stadium"},
                      timeout=120)
    if r.status_code != 200:
        pytest.skip(f"avatar gen non-200: {r.status_code} {r.text[:200]}")
    p = r.json().get("avatar_path")
    assert p
    _avatar_path["p"] = p


def test_get_file_with_token():
    if not _avatar_path["p"]:
        pytest.skip("no avatar path")
    r = requests.get(f"{BASE_URL}/api/files/{_avatar_path['p']}",
                     params={"token": TOKEN}, timeout=60)
    assert r.status_code == 200
    assert len(r.content) > 100


# ---------- Delete race ----------
def test_delete_race():
    rid = _created_race_id["id"]
    assert rid
    r = requests.delete(f"{BASE_URL}/api/races/{rid}", headers=AUTH, timeout=15)
    assert r.status_code == 200
    # verify gone
    r2 = requests.get(f"{BASE_URL}/api/races/me", headers=AUTH, timeout=15)
    ids = [x["race_id"] for x in r2.json()["races"]]
    assert rid not in ids
