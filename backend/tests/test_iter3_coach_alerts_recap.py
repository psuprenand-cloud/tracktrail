"""Iteration 3 backend tests: Coach Mode workouts + team digest, Rival Alerts, Season Recap Video Script."""
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]

# Primary (iteration-1 seeded) user
PRIMARY_TOKEN = "test-token-abc"
PRIMARY_UID = "user_test_abc123"
PRIMARY_AUTH = {"Authorization": f"Bearer {PRIMARY_TOKEN}"}

# Rival user (fresh, same county Miami-Dade + gender M, slow 1600m PR)
RIVAL_TOKEN = "test-token-rival-iter3"
RIVAL_UID = "user_test_rival_iter3"
RIVAL_AUTH = {"Authorization": f"Bearer {RIVAL_TOKEN}"}

# Non-member user (also fresh) for team 403 testing
OUTSIDER_TOKEN = "test-token-outsider-iter3"
OUTSIDER_UID = "user_test_outsider_iter3"
OUTSIDER_AUTH = {"Authorization": f"Bearer {OUTSIDER_TOKEN}"}

mc = MongoClient(MONGO_URL)
db = mc[DB_NAME]


def _iso_now():
    return datetime.now(timezone.utc)


@pytest.fixture(scope="module", autouse=True)
def _seed_and_cleanup():
    # Ensure primary user exists (may exist from iter1)
    db.users.update_one(
        {"user_id": PRIMARY_UID},
        {"$setOnInsert": {
            "user_id": PRIMARY_UID, "email": "test@example.com", "name": "Test Runner",
            "grade": "11", "school": "Test HS", "county": "Miami-Dade", "state": "FL",
            "region": "South", "gender": "M", "role": "athlete", "created_at": _iso_now(),
        }},
        upsert=True,
    )
    # Ensure primary user has county/gender set even if iter1 changed them
    db.users.update_one(
        {"user_id": PRIMARY_UID},
        {"$set": {"county": "Miami-Dade", "gender": "M", "state": "FL", "region": "South", "name": "Test Runner"}},
    )
    db.user_sessions.update_one(
        {"session_token": PRIMARY_TOKEN},
        {"$set": {"session_token": PRIMARY_TOKEN, "user_id": PRIMARY_UID,
                  "created_at": _iso_now(), "expires_at": _iso_now() + timedelta(days=7)}},
        upsert=True,
    )

    # Seed rival user + session
    db.users.update_one(
        {"user_id": RIVAL_UID},
        {"$set": {
            "user_id": RIVAL_UID, "email": "TEST_rival_iter3@example.com", "name": "TEST_Rival Runner",
            "grade": "11", "school": "TEST_Rival HS", "county": "Miami-Dade", "state": "FL",
            "region": "South", "gender": "M", "role": "athlete", "created_at": _iso_now(),
        }},
        upsert=True,
    )
    db.user_sessions.update_one(
        {"session_token": RIVAL_TOKEN},
        {"$set": {"session_token": RIVAL_TOKEN, "user_id": RIVAL_UID,
                  "created_at": _iso_now(), "expires_at": _iso_now() + timedelta(days=7)}},
        upsert=True,
    )

    # Seed outsider user
    db.users.update_one(
        {"user_id": OUTSIDER_UID},
        {"$set": {
            "user_id": OUTSIDER_UID, "email": "TEST_outsider_iter3@example.com", "name": "TEST_Outsider",
            "county": "Broward", "state": "FL", "region": "South", "gender": "M",
            "role": "athlete", "created_at": _iso_now(),
        }},
        upsert=True,
    )
    db.user_sessions.update_one(
        {"session_token": OUTSIDER_TOKEN},
        {"$set": {"session_token": OUTSIDER_TOKEN, "user_id": OUTSIDER_UID,
                  "created_at": _iso_now(), "expires_at": _iso_now() + timedelta(days=7)}},
        upsert=True,
    )

    # Clear rival's races & alerts so we control 1600m PR
    db.races.delete_many({"user_id": RIVAL_UID})
    db.rival_alerts.delete_many({"user_id": {"$in": [RIVAL_UID, PRIMARY_UID, OUTSIDER_UID]}})

    # Seed rival's 1600m PR = 5:30 (330s) — slow
    db.races.insert_one({
        "race_id": uuid.uuid4().hex,
        "user_id": RIVAL_UID,
        "event": "1600m",
        "time_seconds": 330.0,
        "time_display": "5:30.00",
        "meet_name": "TEST_Rival Baseline",
        "date": "2026-01-05",
        "created_at": _iso_now(),
    })

    # Ensure primary user has at least one race for recap/script (iter1 usually seeded some)
    if db.races.count_documents({"user_id": PRIMARY_UID}) == 0:
        db.races.insert_one({
            "race_id": uuid.uuid4().hex,
            "user_id": PRIMARY_UID,
            "event": "800m",
            "time_seconds": 130.5,
            "time_display": "2:10.50",
            "meet_name": "TEST_Iter3 Seed",
            "date": "2026-01-01",
            "created_at": _iso_now(),
        })

    yield

    # Teardown: only remove test-created rival/outsider stuff
    db.rival_alerts.delete_many({"user_id": {"$in": [RIVAL_UID, PRIMARY_UID, OUTSIDER_UID]}})
    db.rival_alerts.delete_many({"rival_user_id": {"$in": [RIVAL_UID, PRIMARY_UID, OUTSIDER_UID]}})
    db.races.delete_many({"user_id": RIVAL_UID})
    db.races.delete_many({"user_id": PRIMARY_UID, "meet_name": {"$regex": "^TEST_"}})
    db.workouts.delete_many({"coach_id": {"$in": [PRIMARY_UID, RIVAL_UID, OUTSIDER_UID]}})
    # Clean up any teams created by these users
    teams = list(db.teams.find({"owner_id": {"$in": [PRIMARY_UID, OUTSIDER_UID]}, "name": {"$regex": "^TEST_"}}))
    tids = [t["team_id"] for t in teams]
    if tids:
        db.workouts.delete_many({"team_id": {"$in": tids}})
        db.team_members.delete_many({"team_id": {"$in": tids}})
        db.teams.delete_many({"team_id": {"$in": tids}})
    db.user_sessions.delete_many({"session_token": {"$in": [RIVAL_TOKEN, OUTSIDER_TOKEN]}})
    db.users.delete_many({"user_id": {"$in": [RIVAL_UID, OUTSIDER_UID]}})


# ---------- shared team state ----------
_state = {}


# ---------- Coach Mode: workouts ----------
class TestCoachWorkouts:
    def test_00_primary_creates_team(self):
        r = requests.post(f"{BASE_URL}/api/teams",
                          headers=PRIMARY_AUTH,
                          json={"name": "TEST_Iter3 Coach Team"}, timeout=15)
        assert r.status_code == 200, r.text
        team = r.json()["team"]
        assert team["owner_id"] == PRIMARY_UID
        _state["team_id"] = team["team_id"]
        _state["team_code"] = team["code"]

    def test_01_rival_joins_team(self):
        # Rival joins so they can be tested as non-owner member
        r = requests.post(f"{BASE_URL}/api/teams/join",
                          headers=RIVAL_AUTH,
                          json={"code": _state["team_code"]}, timeout=15)
        assert r.status_code == 200, r.text

    def test_02_create_workout_owner_ok(self):
        r = requests.post(f"{BASE_URL}/api/workouts", headers=PRIMARY_AUTH,
                          json={"team_id": _state["team_id"],
                                "title": "TEST_400m repeats",
                                "description": "6x400m @ 70s w/ 90s rest",
                                "date": "2026-01-15",
                                "target_event": "1600m",
                                "target_pace": "70s"}, timeout=15)
        assert r.status_code == 200, r.text
        wo = r.json()["workout"]
        assert wo["coach_id"] == PRIMARY_UID
        assert wo["team_id"] == _state["team_id"]
        assert wo["title"] == "TEST_400m repeats"
        _state["workout_id"] = wo["workout_id"]

    def test_03_create_workout_non_owner_403(self):
        # Rival is a member but NOT the owner
        r = requests.post(f"{BASE_URL}/api/workouts", headers=RIVAL_AUTH,
                          json={"team_id": _state["team_id"],
                                "title": "TEST_hijack",
                                "description": "no",
                                "date": "2026-01-15"}, timeout=15)
        assert r.status_code == 403, r.text

    def test_04_create_workout_team_not_found_404(self):
        r = requests.post(f"{BASE_URL}/api/workouts", headers=PRIMARY_AUTH,
                          json={"team_id": "team_does_not_exist_zzz",
                                "title": "TEST_nope",
                                "description": "x",
                                "date": "2026-01-15"}, timeout=15)
        assert r.status_code == 404, r.text

    def test_05_list_team_workouts_member_ok(self):
        r = requests.get(f"{BASE_URL}/api/workouts/team/{_state['team_id']}",
                         headers=RIVAL_AUTH, timeout=15)
        assert r.status_code == 200, r.text
        ws = r.json()["workouts"]
        assert any(w["workout_id"] == _state["workout_id"] for w in ws)

    def test_06_list_team_workouts_non_member_403(self):
        r = requests.get(f"{BASE_URL}/api/workouts/team/{_state['team_id']}",
                         headers=OUTSIDER_AUTH, timeout=15)
        assert r.status_code == 403, r.text

    def test_07_workouts_me_across_teams(self):
        # Rival is a member — should see the workout
        r = requests.get(f"{BASE_URL}/api/workouts/me", headers=RIVAL_AUTH, timeout=15)
        assert r.status_code == 200, r.text
        ws = r.json()["workouts"]
        assert any(w["workout_id"] == _state["workout_id"] for w in ws)
        # Outsider (no teams) should get empty list
        r2 = requests.get(f"{BASE_URL}/api/workouts/me", headers=OUTSIDER_AUTH, timeout=15)
        assert r2.status_code == 200
        assert r2.json()["workouts"] == []

    def test_08_delete_workout_non_coach_403(self):
        r = requests.delete(f"{BASE_URL}/api/workouts/{_state['workout_id']}",
                            headers=RIVAL_AUTH, timeout=15)
        assert r.status_code == 403, r.text

    def test_09_delete_workout_coach_ok(self):
        r = requests.delete(f"{BASE_URL}/api/workouts/{_state['workout_id']}",
                            headers=PRIMARY_AUTH, timeout=15)
        assert r.status_code == 200, r.text
        # verify gone
        r2 = requests.get(f"{BASE_URL}/api/workouts/team/{_state['team_id']}",
                          headers=PRIMARY_AUTH, timeout=15)
        assert all(w["workout_id"] != _state["workout_id"] for w in r2.json()["workouts"])


# ---------- Team digest ----------
class TestTeamDigest:
    def test_10_digest_non_member_403(self):
        r = requests.get(f"{BASE_URL}/api/teams/{_state['team_id']}/digest",
                         headers=OUTSIDER_AUTH, timeout=15)
        assert r.status_code == 403, r.text

    def test_11_digest_member_ok_shape(self):
        r = requests.get(f"{BASE_URL}/api/teams/{_state['team_id']}/digest",
                         headers=PRIMARY_AUTH, timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert "week_race_count" in d
        assert "athlete_count" in d
        assert "top_athletes" in d
        assert isinstance(d["top_athletes"], list)
        assert d["athlete_count"] == 2  # primary + rival
        # each athlete must have user_id, name, week_race_count, prs
        for a in d["top_athletes"]:
            assert "user_id" in a
            assert "name" in a
            assert "week_race_count" in a
            assert "prs" in a


# ---------- Rival Alerts ----------
class TestRivalAlerts:
    def test_20_slower_time_does_not_fire_alert(self):
        # Ensure no pre-existing rival alerts for rival user
        db.rival_alerts.delete_many({"user_id": RIVAL_UID})
        # Primary posts a 1600m SLOWER than rival's 5:30 PR (e.g. 6:00 = 360s)
        r = requests.post(f"{BASE_URL}/api/races", headers=PRIMARY_AUTH,
                          json={"event": "1600m",
                                "time_seconds": 360.0,
                                "time_display": "6:00.00",
                                "meet_name": "TEST_Slow Meet",
                                "date": "2026-01-10"}, timeout=15)
        assert r.status_code == 200, r.text
        _state.setdefault("primary_race_ids", []).append(r.json()["race"]["race_id"])

        # Rival should NOT have new alerts
        g = requests.get(f"{BASE_URL}/api/alerts/me", headers=RIVAL_AUTH, timeout=15)
        assert g.status_code == 200
        assert g.json()["alerts"] == []
        assert g.json()["unread"] == 0

    def test_21_faster_time_fires_alert(self):
        # Primary posts a 1600m FASTER than rival's 5:30 (4:30 = 270s)
        r = requests.post(f"{BASE_URL}/api/races", headers=PRIMARY_AUTH,
                          json={"event": "1600m",
                                "time_seconds": 270.0,
                                "time_display": "4:30.00",
                                "meet_name": "TEST_Fast Meet",
                                "date": "2026-01-12"}, timeout=15)
        assert r.status_code == 200, r.text
        _state.setdefault("primary_race_ids", []).append(r.json()["race"]["race_id"])

        # Rival should have exactly one alert
        g = requests.get(f"{BASE_URL}/api/alerts/me", headers=RIVAL_AUTH, timeout=15)
        assert g.status_code == 200, g.text
        payload = g.json()
        alerts = payload["alerts"]
        assert len(alerts) == 1, f"expected 1 alert, got {alerts}"
        a = alerts[0]
        assert a["rival_name"] == "Test Runner"
        assert a["event"] == "1600m"
        assert a["rival_time_display"] == "4:30.00"
        assert a["your_time_display"] == "5:30.00"
        assert a["read"] is False
        assert payload["unread"] == 1
        _state["alert_id"] = a["alert_id"]

    def test_22_mark_single_alert_read(self):
        r = requests.post(f"{BASE_URL}/api/alerts/{_state['alert_id']}/read",
                          headers=RIVAL_AUTH, timeout=15)
        assert r.status_code == 200, r.text
        g = requests.get(f"{BASE_URL}/api/alerts/me", headers=RIVAL_AUTH, timeout=15)
        alerts = g.json()["alerts"]
        assert alerts[0]["read"] is True
        assert g.json()["unread"] == 0

    def test_23_read_all_flips_all(self):
        # Fire another alert: primary posts another faster 1600m (e.g. 4:20 = 260s)
        r = requests.post(f"{BASE_URL}/api/races", headers=PRIMARY_AUTH,
                          json={"event": "1600m",
                                "time_seconds": 260.0,
                                "time_display": "4:20.00",
                                "meet_name": "TEST_Faster Meet",
                                "date": "2026-01-13"}, timeout=15)
        assert r.status_code == 200
        _state["primary_race_ids"].append(r.json()["race"]["race_id"])
        # rival should now have 1 unread
        g = requests.get(f"{BASE_URL}/api/alerts/me", headers=RIVAL_AUTH, timeout=15)
        assert g.json()["unread"] >= 1
        # read all
        ra = requests.post(f"{BASE_URL}/api/alerts/read-all", headers=RIVAL_AUTH, timeout=15)
        assert ra.status_code == 200
        g2 = requests.get(f"{BASE_URL}/api/alerts/me", headers=RIVAL_AUTH, timeout=15)
        assert g2.json()["unread"] == 0
        assert all(a["read"] is True for a in g2.json()["alerts"])


# ---------- Season Recap Video Script ----------
class TestRecapScript:
    def test_30_recap_script_ok(self):
        r = requests.get(f"{BASE_URL}/api/recap/script", headers=PRIMARY_AUTH, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert "frames" in d and "total_ms" in d
        assert isinstance(d["frames"], list)
        assert 5 <= len(d["frames"]) <= 6, f"expected 5-6 frames, got {len(d['frames'])}"
        assert d["total_ms"] > 0
        for f in d["frames"]:
            assert "kind" in f
            assert "duration_ms" in f and f["duration_ms"] > 0
        kinds = [f["kind"] for f in d["frames"]]
        assert kinds[0] == "intro"
        assert kinds[-1] == "outro"

    def test_31_recap_script_no_races_400(self):
        # Outsider has no races
        r = requests.get(f"{BASE_URL}/api/recap/script", headers=OUTSIDER_AUTH, timeout=15)
        assert r.status_code == 400, r.text


# Cleanup primary races created for alerts (leave rest of primary races intact)
@pytest.fixture(scope="module", autouse=True)
def _cleanup_primary_races(_seed_and_cleanup):
    yield
    for rid in _state.get("primary_race_ids", []):
        db.races.delete_one({"race_id": rid})
