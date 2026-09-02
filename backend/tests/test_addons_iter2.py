"""TrackTrail iteration 2 add-on tests: import, teams, recap.

Reuses seeded session (test-token-abc / user_test_abc123).
"""
import os
import uuid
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

# Primary seeded user (iteration 1)
TOKEN = "test-token-abc"
USER_ID = "user_test_abc123"
EMAIL = "test@example.com"
AUTH = {"Authorization": f"Bearer {TOKEN}"}

# Secondary user for forbidden-roster test
TOKEN2 = "test-token-second-xyz"
USER_ID2 = "user_test_second_xyz"
EMAIL2 = "second@example.com"
AUTH2 = {"Authorization": f"Bearer {TOKEN2}"}

# module-scoped state passed between tests
STATE: dict = {}


@pytest.fixture(scope="module", autouse=True)
def seed_sessions():
    """Seed primary + secondary users/sessions; also seed a race for recap."""
    m = MongoClient(MONGO_URL)
    db = m[DB_NAME]
    now = datetime.now(timezone.utc)

    # Primary user
    db.users.update_one(
        {"user_id": USER_ID},
        {"$set": {
            "user_id": USER_ID, "email": EMAIL, "name": "Test Runner",
            "grade": "11", "school": "Test HS", "county": "Miami-Dade",
            "state": "FL", "region": "South", "gender": "M",
            "milesplit_url": None, "athletic_net_url": None,
            "created_at": now,
        }},
        upsert=True,
    )
    db.user_sessions.update_one(
        {"session_token": TOKEN},
        {"$set": {
            "session_token": TOKEN, "user_id": USER_ID,
            "created_at": now, "expires_at": now + timedelta(days=7),
        }},
        upsert=True,
    )

    # Secondary user
    db.users.update_one(
        {"user_id": USER_ID2},
        {"$set": {
            "user_id": USER_ID2, "email": EMAIL2, "name": "Second Runner",
            "grade": "10", "school": "Other HS", "state": "FL", "gender": "F",
            "created_at": now,
        }},
        upsert=True,
    )
    db.user_sessions.update_one(
        {"session_token": TOKEN2},
        {"$set": {
            "session_token": TOKEN2, "user_id": USER_ID2,
            "created_at": now, "expires_at": now + timedelta(days=7),
        }},
        upsert=True,
    )

    # Clean prior test artifacts
    db.races.delete_many({"user_id": {"$in": [USER_ID, USER_ID2]}})
    db.team_members.delete_many({"user_id": {"$in": [USER_ID, USER_ID2]}})
    db.teams.delete_many({"owner_id": {"$in": [USER_ID, USER_ID2]}})

    # Seed one baseline race so recap has data (iteration 1 tests wipe races)
    db.races.insert_one({
        "race_id": uuid.uuid4().hex,
        "user_id": USER_ID,
        "event": "1600m",
        "time_seconds": 275.5,
        "time_display": "4:35.50",
        "meet_name": "TEST_Baseline Meet",
        "date": f"{datetime.now(timezone.utc).year}-03-15",
        "place": 3,
        "created_at": now,
    })

    yield

    # Cleanup
    db.races.delete_many({"user_id": {"$in": [USER_ID, USER_ID2]}})
    db.team_members.delete_many({"user_id": {"$in": [USER_ID, USER_ID2]}})
    db.teams.delete_many({"owner_id": {"$in": [USER_ID, USER_ID2]}})
    db.users.update_one({"user_id": USER_ID}, {"$unset": {"milesplit_url": "", "athletic_net_url": ""}})


# ---------- Import preview / confirm ----------
def _clear_urls():
    m = MongoClient(MONGO_URL)
    m[DB_NAME].users.update_one(
        {"user_id": USER_ID},
        {"$unset": {"milesplit_url": "", "athletic_net_url": ""}},
    )


def test_import_preview_no_milesplit_url_400():
    _clear_urls()
    r = requests.post(f"{BASE_URL}/api/import/preview",
                      json={"source": "milesplit"}, headers=AUTH, timeout=30)
    assert r.status_code == 400, r.text
    assert "milesplit" in r.json().get("detail", "").lower() or "url" in r.json().get("detail", "").lower()


def test_import_preview_athleticnet_no_url_400():
    _clear_urls()
    r = requests.post(f"{BASE_URL}/api/import/preview",
                      json={"source": "athleticnet"}, headers=AUTH, timeout=30)
    assert r.status_code == 400, r.text


def test_import_preview_with_url_returns_ok_or_blocked():
    # Set milesplit_url via PUT /api/users/me
    put = requests.put(
        f"{BASE_URL}/api/users/me",
        json={"milesplit_url": "https://fl.milesplit.com/athletes/12345"},
        headers=AUTH, timeout=30,
    )
    assert put.status_code == 200, put.text
    assert put.json()["user"]["milesplit_url"] == "https://fl.milesplit.com/athletes/12345"

    r = requests.post(f"{BASE_URL}/api/import/preview",
                      json={"source": "milesplit"}, headers=AUTH, timeout=60)
    assert r.status_code == 200, r.text
    data = r.json()
    # Either ok:true+races[] OR ok:false+reason string are both valid
    assert "ok" in data
    if data["ok"]:
        assert isinstance(data.get("races"), list)
    else:
        assert isinstance(data.get("reason"), str) and len(data["reason"]) > 0
        assert data.get("races") == []


def test_import_confirm_inserts_races_and_visible_in_races_me():
    payload = {
        "races": [
            {
                "event": "800m",
                "time_seconds": 128.4,
                "time_display": "2:08.40",
                "meet_name": "TEST_Import Meet A",
                "date": "2026-04-10",
            },
            {
                "event": "1600m",
                "time_seconds": 272.9,
                "time_display": "4:32.90",
                "meet_name": "TEST_Import Meet B",
                "date": "2026-04-24",
            },
        ]
    }
    r = requests.post(f"{BASE_URL}/api/import/confirm",
                      json=payload, headers=AUTH, timeout=30)
    assert r.status_code == 200, r.text
    assert r.json().get("inserted") == 2

    # verify via GET /api/races/me
    g = requests.get(f"{BASE_URL}/api/races/me", headers=AUTH, timeout=30)
    assert g.status_code == 200
    meets = [x["meet_name"] for x in g.json()["races"]]
    assert "TEST_Import Meet A" in meets
    assert "TEST_Import Meet B" in meets


# ---------- Teams ----------
def test_create_team_returns_6char_code():
    r = requests.post(f"{BASE_URL}/api/teams",
                      json={"name": "The Cheetahs"},
                      headers=AUTH, timeout=30)
    assert r.status_code == 200, r.text
    team = r.json()["team"]
    assert team["name"] == "The Cheetahs"
    assert isinstance(team["code"], str) and len(team["code"]) == 6
    assert team["code"].isalnum() and team["code"].isupper()
    assert team["owner_id"] == USER_ID
    assert team["team_id"].startswith("team_")
    STATE["team_id"] = team["team_id"]
    STATE["team_code"] = team["code"]


def test_join_team_wrong_code_404():
    r = requests.post(f"{BASE_URL}/api/teams/join",
                      json={"code": "ZZZZZZ"}, headers=AUTH, timeout=30)
    assert r.status_code == 404, r.text


def test_join_team_correct_code_owner_is_noop_200():
    r = requests.post(f"{BASE_URL}/api/teams/join",
                      json={"code": STATE["team_code"]},
                      headers=AUTH, timeout=30)
    assert r.status_code == 200, r.text
    assert r.json()["team"]["team_id"] == STATE["team_id"]


def test_teams_me_includes_created_team():
    r = requests.get(f"{BASE_URL}/api/teams/me", headers=AUTH, timeout=30)
    assert r.status_code == 200
    teams = r.json()["teams"]
    assert any(t["team_id"] == STATE["team_id"] for t in teams)


def test_team_roster_has_current_user_with_prs():
    tid = STATE["team_id"]
    r = requests.get(f"{BASE_URL}/api/teams/{tid}/roster",
                     headers=AUTH, timeout=30)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["team"]["team_id"] == tid
    roster = body["roster"]
    me = next((m for m in roster if m["user_id"] == USER_ID), None)
    assert me is not None
    assert "(You)" in me["name"]
    assert isinstance(me["prs"], dict)
    # We added races earlier -> should have PRs
    assert "1600m" in me["prs"] or "800m" in me["prs"]


def test_team_roster_non_member_403():
    tid = STATE["team_id"]
    r = requests.get(f"{BASE_URL}/api/teams/{tid}/roster",
                     headers=AUTH2, timeout=30)
    assert r.status_code == 403, r.text


def test_leave_team_then_not_in_my_teams():
    tid = STATE["team_id"]
    r = requests.post(f"{BASE_URL}/api/teams/{tid}/leave",
                      headers=AUTH, timeout=30)
    assert r.status_code == 200
    assert r.json().get("ok") is True

    g = requests.get(f"{BASE_URL}/api/teams/me", headers=AUTH, timeout=30)
    assert g.status_code == 200
    assert not any(t["team_id"] == tid for t in g.json()["teams"])


# ---------- Season Recap ----------
def test_recap_me_with_races_returns_stats_and_narrative():
    r = requests.get(f"{BASE_URL}/api/recap/me", headers=AUTH, timeout=90)
    assert r.status_code == 200, r.text
    body = r.json()
    stats = body["stats"]
    narrative = body["narrative"]
    assert stats["total_races"] >= 1
    assert stats["events_run"] >= 1
    assert isinstance(stats["prs"], dict) and len(stats["prs"]) >= 1
    assert isinstance(narrative.get("headline"), str) and narrative["headline"]
    assert isinstance(narrative.get("body"), str) and narrative["body"]
    hashtag = narrative.get("hashtag") or ""
    assert isinstance(hashtag, str) and hashtag.startswith("#")


def test_recap_me_no_races_400():
    # Wipe races for user
    m = MongoClient(MONGO_URL)
    m[DB_NAME].races.delete_many({"user_id": USER_ID})
    r = requests.get(f"{BASE_URL}/api/recap/me", headers=AUTH, timeout=30)
    assert r.status_code == 400, r.text
