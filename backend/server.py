"""TrackTrail backend — youth running athlete tracking + AI college forecast."""

import base64
import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional

import httpx
import requests
from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

# ---------- MongoDB ----------
mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

# ---------- App ----------
app = FastAPI(title="TrackTrail API")
api_router = APIRouter(prefix="/api")

# ---------- Env ----------
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
APP_NAME = "tracktrail"
storage_key: Optional[str] = None

# ---------- Utils ----------
def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_dt(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


# ---------- Models ----------
class SessionExchangeIn(BaseModel):
    session_id: str


class User(BaseModel):
    user_id: str
    email: str
    name: str
    picture: Optional[str] = None
    avatar_url: Optional[str] = None
    grade: Optional[str] = None  # e.g. "9", "10", "11", "12", "8"
    school: Optional[str] = None
    county: Optional[str] = None
    state: Optional[str] = None
    region: Optional[str] = None
    gender: Optional[str] = None  # "M" | "F"
    milesplit_url: Optional[str] = None
    athletic_net_url: Optional[str] = None
    strava_url: Optional[str] = None
    role: str = "athlete"  # "athlete" | "coach"
    created_at: datetime = Field(default_factory=now_utc)


class UserUpdate(BaseModel):
    name: Optional[str] = None
    grade: Optional[str] = None
    school: Optional[str] = None
    county: Optional[str] = None
    state: Optional[str] = None
    region: Optional[str] = None
    gender: Optional[str] = None
    avatar_url: Optional[str] = None
    milesplit_url: Optional[str] = None
    athletic_net_url: Optional[str] = None
    strava_url: Optional[str] = None
    role: Optional[str] = None


class Race(BaseModel):
    race_id: str = Field(default_factory=lambda: uuid.uuid4().hex)
    user_id: str
    event: str  # e.g. "800m", "1600m", "3200m", "5K", "400m", "200m", "100m"
    time_seconds: float  # canonical race time in seconds
    time_display: str  # "2:05.14" or similar
    meet_name: str
    date: str  # "2026-04-15"
    place: Optional[int] = None
    photo_path: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime = Field(default_factory=now_utc)


class RaceCreate(BaseModel):
    event: str
    time_seconds: float
    time_display: str
    meet_name: str
    date: str
    place: Optional[int] = None
    photo_path: Optional[str] = None
    notes: Optional[str] = None


class Goal(BaseModel):
    goal_id: str = Field(default_factory=lambda: uuid.uuid4().hex)
    user_id: str
    event: str
    target_time_seconds: float
    target_time_display: str
    target_date: str
    created_at: datetime = Field(default_factory=now_utc)


class GoalCreate(BaseModel):
    event: str
    target_time_seconds: float
    target_time_display: str
    target_date: str


class AvatarGenIn(BaseModel):
    selfie_base64: str  # raw base64 image
    style: str = "vibrant"  # "vibrant" | "cinematic" | "cartoon"
    kit_color: str = "coral"  # coral, blue, green, purple
    background: str = "stadium"  # stadium, track, sunset, minimal


class RecruitmentIn(BaseModel):
    focus_event: Optional[str] = None  # main event for forecast


# ---------- Auth ----------
async def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token")
    token = authorization.split(" ", 1)[1].strip()

    session = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")

    expires_at = _normalize_dt(session["expires_at"])
    if expires_at < now_utc():
        raise HTTPException(status_code=401, detail="Session expired")

    user = await db.users.find_one({"user_id": session["user_id"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


@api_router.post("/auth/session")
async def auth_session(body: SessionExchangeIn):
    """Exchange one-time session_id from Emergent Auth for a 7-day session_token."""
    if not body.session_id or len(body.session_id) < 8:
        raise HTTPException(status_code=401, detail="Invalid session_id")

    async with httpx.AsyncClient(timeout=15.0) as hx:
        r = await hx.get(
            "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
            headers={"X-Session-ID": body.session_id},
        )
    if r.status_code != 200:
        raise HTTPException(status_code=401, detail="Auth exchange failed")

    data = r.json()
    email = (data.get("email") or "").lower().strip()
    name = data.get("name") or email.split("@")[0]
    picture = data.get("picture")
    session_token = data.get("session_token")
    if not email or not session_token:
        raise HTTPException(status_code=401, detail="Malformed auth response")

    existing = await db.users.find_one({"email": email}, {"_id": 0})
    if existing:
        user_id = existing["user_id"]
        # patch picture / name if changed
        await db.users.update_one(
            {"user_id": user_id},
            {"$set": {"name": name, "picture": picture}},
        )
        user_doc = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    else:
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        user_doc = User(user_id=user_id, email=email, name=name, picture=picture).dict()
        await db.users.insert_one(user_doc.copy())

    await db.user_sessions.insert_one(
        {
            "session_token": session_token,
            "user_id": user_id,
            "created_at": now_utc(),
            "expires_at": now_utc() + timedelta(days=7),
        }
    )
    user_doc.pop("_id", None)
    return {"session_token": session_token, "user": user_doc}


@api_router.get("/auth/me")
async def auth_me(user=None, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    return {"user": user}


@api_router.post("/auth/logout")
async def auth_logout(authorization: Optional[str] = Header(None)):
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        await db.user_sessions.delete_one({"session_token": token})
    return {"ok": True}


# ---------- Users ----------
@api_router.put("/users/me")
async def update_user(body: UserUpdate, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    updates = {k: v for k, v in body.dict().items() if v is not None}
    if updates:
        await db.users.update_one({"user_id": user["user_id"]}, {"$set": updates})
    updated = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    return {"user": updated}


# ---------- Races ----------
async def _generate_rival_alerts(user: dict, race: dict) -> int:
    """Find rivals in same county+event+gender whose PR is slower than this new time.
    Ping THEM that a rival just went faster than their PR.
    Returns number of alerts inserted."""
    if not user.get("county"):
        return 0
    # find other users in same county/gender
    filt = {"county": user["county"], "user_id": {"$ne": user["user_id"]}}
    if user.get("gender"):
        filt["gender"] = user["gender"]
    inserted = 0
    async for other in db.users.find(filt, {"_id": 0}):
        # their PR for this event
        best = await db.races.find(
            {"user_id": other["user_id"], "event": race["event"]}, {"_id": 0}
        ).sort("time_seconds", 1).to_list(1)
        if not best:
            continue
        if race["time_seconds"] < best[0]["time_seconds"]:
            await db.rival_alerts.insert_one({
                "alert_id": uuid.uuid4().hex,
                "user_id": other["user_id"],
                "rival_user_id": user["user_id"],
                "rival_name": user["name"],
                "event": race["event"],
                "rival_time_seconds": race["time_seconds"],
                "rival_time_display": race["time_display"],
                "your_time_display": best[0]["time_display"],
                "county": user["county"],
                "meet_name": race.get("meet_name"),
                "read": False,
                "created_at": now_utc(),
            })
            inserted += 1
    return inserted


@api_router.post("/races")
async def create_race(body: RaceCreate, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    race = Race(user_id=user["user_id"], **body.dict())
    doc = race.dict()
    await db.races.insert_one(doc.copy())
    doc.pop("_id", None)
    # fire-and-forget rival alerts
    try:
        await _generate_rival_alerts(user, doc)
    except Exception:
        logger.exception("rival alert generation failed")
    return {"race": doc}


@api_router.get("/races/me")
async def list_my_races(authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    races = await db.races.find({"user_id": user["user_id"]}, {"_id": 0}).sort("date", -1).to_list(500)
    return {"races": races}


@api_router.delete("/races/{race_id}")
async def delete_race(race_id: str, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    await db.races.delete_one({"race_id": race_id, "user_id": user["user_id"]})
    return {"ok": True}


@api_router.get("/prs/me")
async def get_prs(authorization: Optional[str] = Header(None)):
    """Return personal record per event for the current athlete."""
    user = await get_current_user(authorization)
    races = await db.races.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(1000)
    prs: dict = {}
    for r in races:
        ev = r["event"]
        if ev not in prs or r["time_seconds"] < prs[ev]["time_seconds"]:
            prs[ev] = r
    return {"prs": prs}


# ---------- Rankings ----------
@api_router.get("/rankings")
async def rankings(
    event: str,
    scope: str = "state",  # county | region | state | national
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(authorization)
    # combine seeded athletes + real user PRs to build a ranking
    filt = {"event": event}
    gender = user.get("gender")
    if gender:
        filt["gender"] = gender
    if scope == "county" and user.get("county"):
        filt["county"] = user["county"]
    elif scope == "region" and user.get("region"):
        filt["region"] = user["region"]
    elif scope == "state" and user.get("state"):
        filt["state"] = user["state"]
    # national: no location filter

    seeded = await db.seed_athletes.find(filt, {"_id": 0}).to_list(500)
    seeded_rows = [
        {
            "user_id": s["athlete_id"],
            "name": s["name"],
            "school": s.get("school"),
            "grade": s.get("grade"),
            "county": s.get("county"),
            "state": s.get("state"),
            "time_seconds": s["time_seconds"],
            "time_display": s["time_display"],
            "is_you": False,
        }
        for s in seeded
    ]

    # add current user's PR for this event if any
    my_races = await db.races.find(
        {"user_id": user["user_id"], "event": event}, {"_id": 0}
    ).sort("time_seconds", 1).to_list(1)
    my_row = None
    if my_races:
        r = my_races[0]
        my_row = {
            "user_id": user["user_id"],
            "name": user["name"] + " (You)",
            "school": user.get("school"),
            "grade": user.get("grade"),
            "county": user.get("county"),
            "state": user.get("state"),
            "time_seconds": r["time_seconds"],
            "time_display": r["time_display"],
            "is_you": True,
        }
        seeded_rows.append(my_row)

    seeded_rows.sort(key=lambda x: x["time_seconds"])
    for i, row in enumerate(seeded_rows):
        row["rank"] = i + 1

    my_rank = next((r["rank"] for r in seeded_rows if r["is_you"]), None)
    return {"scope": scope, "event": event, "rows": seeded_rows[:100], "my_rank": my_rank, "total": len(seeded_rows)}


# ---------- Goals ----------
@api_router.post("/goals")
async def create_goal(body: GoalCreate, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    g = Goal(user_id=user["user_id"], **body.dict())
    await db.goals.insert_one(g.dict())
    return {"goal": g.dict()}


@api_router.get("/goals/me")
async def my_goals(authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    goals = await db.goals.find({"user_id": user["user_id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    # compute trajectory: linear interpolation from current PR -> target
    result = []
    for g in goals:
        best = await db.races.find(
            {"user_id": user["user_id"], "event": g["event"]}, {"_id": 0}
        ).sort("time_seconds", 1).to_list(1)
        current = best[0]["time_seconds"] if best else None
        trajectory = []
        if current is not None:
            delta = current - g["target_time_seconds"]
            for i in range(0, 7):
                trajectory.append({"week": i, "seconds": round(current - (delta * i / 6), 2)})
        result.append({**g, "current_pr_seconds": current, "trajectory": trajectory})
    return {"goals": result}


@api_router.delete("/goals/{goal_id}")
async def delete_goal(goal_id: str, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    await db.goals.delete_one({"goal_id": goal_id, "user_id": user["user_id"]})
    return {"ok": True}


# ---------- Recruitment forecast (Claude Sonnet 5) ----------
@api_router.post("/recruitment/forecast")
async def recruitment_forecast(body: RecruitmentIn, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    races = await db.races.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(1000)
    if not races:
        raise HTTPException(status_code=400, detail="Log at least one race to unlock forecast")

    prs: dict = {}
    for r in races:
        ev = r["event"]
        if ev not in prs or r["time_seconds"] < prs[ev]["time_seconds"]:
            prs[ev] = r

    prs_summary = ", ".join(f"{ev}: {v['time_display']}" for ev, v in prs.items())

    from emergentintegrations.llm.chat import LlmChat, UserMessage  # local import to avoid startup cost

    system_msg = (
        "You are a college track & field recruitment expert. Given a high-school "
        "athlete's PRs, return a concise JSON object (no prose outside JSON) with the shape: "
        "{d1: {fit_pct: 0-100, tier: 'reach|match|target|likely', notes: string, example_schools: [string]}, "
        "d2: {...same}, d3: {...same}, focus_event: string, one_line_summary: string, next_milestone: string}. "
        "Base D1 on top ~200 NCAA times, D2 mid-tier programs, D3 on strong regional programs. "
        "Be realistic and encouraging. Age-appropriate language."
    )

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"recruit_{user['user_id']}_{uuid.uuid4().hex[:6]}",
        system_message=system_msg,
    ).with_model("anthropic", "claude-sonnet-5")

    focus_event = body.focus_event or (list(prs.keys())[0] if prs else "1600m")
    prompt = (
        f"Athlete: {user['name']}, grade {user.get('grade') or 'HS'}, "
        f"gender {user.get('gender') or 'unspecified'}, state {user.get('state') or 'US'}.\n"
        f"PRs: {prs_summary}\n"
        f"Focus event for forecast: {focus_event}\n\n"
        "Return ONLY the JSON object."
    )

    try:
        resp = await chat.send_message(UserMessage(text=prompt))
        text = resp if isinstance(resp, str) else str(resp)
    except Exception as e:  # noqa: BLE001
        logger.exception("LLM forecast failed")
        raise HTTPException(status_code=502, detail=f"AI forecast failed: {e}")

    import json as _json
    import re as _re

    match = _re.search(r"\{.*\}", text, _re.DOTALL)
    parsed = None
    if match:
        try:
            parsed = _json.loads(match.group(0))
        except Exception:
            parsed = None
    if not parsed:
        parsed = {"raw": text, "focus_event": focus_event, "one_line_summary": "Forecast generated."}

    await db.forecasts.insert_one({
        "user_id": user["user_id"],
        "forecast": parsed,
        "created_at": now_utc(),
    })
    return {"forecast": parsed, "prs": prs, "focus_event": focus_event}


# ---------- Avatar generation (Nano Banana) ----------
@api_router.post("/avatar/generate")
async def avatar_generate(body: AvatarGenIn, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    if not body.selfie_base64 or len(body.selfie_base64) < 100:
        raise HTTPException(status_code=400, detail="selfie_base64 required")

    from emergentintegrations.llm.chat import ImageContent, LlmChat, UserMessage

    # strip data URI prefix if present
    b64 = body.selfie_base64.split(",", 1)[-1] if body.selfie_base64.startswith("data:") else body.selfie_base64

    style_map = {
        "vibrant": "vibrant, high-energy stylized digital illustration",
        "cinematic": "cinematic, film-like photorealistic portrait",
        "cartoon": "clean cartoon illustration, sports anime style",
    }
    bg_map = {
        "stadium": "stadium lights night background, bokeh",
        "track": "red running track background",
        "sunset": "warm sunset outdoor track",
        "minimal": "minimal dark charcoal background",
    }
    prompt = (
        f"Transform the person in this selfie into a {style_map.get(body.style, style_map['vibrant'])} "
        f"HEADSHOT avatar. Keep the same face and identity. Athletic vibe. "
        f"Wearing a {body.kit_color}-colored athletic running singlet/jersey. "
        f"{bg_map.get(body.background, bg_map['stadium'])}. Age-appropriate teenager, clean, sharp, high-quality. "
        "Square framing, portrait, well-lit."
    )

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"avatar_{user['user_id']}_{uuid.uuid4().hex[:6]}",
        system_message="You are an avatar generator for teenage athletes.",
    ).with_model("gemini", "gemini-3.1-flash-image-preview").with_params(modalities=["image", "text"])

    try:
        _text, images = await chat.send_message_multimodal_response(
            UserMessage(text=prompt, file_contents=[ImageContent(b64)])
        )
    except Exception as e:  # noqa: BLE001
        logger.exception("Avatar generation failed")
        raise HTTPException(status_code=502, detail=f"Avatar generation failed: {e}")

    if not images:
        raise HTTPException(status_code=502, detail="No avatar generated")

    img_b64 = images[0]["data"]
    img_bytes = base64.b64decode(img_b64)

    # upload to storage
    path = f"{APP_NAME}/uploads/{user['user_id']}/avatar_{uuid.uuid4().hex}.png"
    await run_in_threadpool(put_object, path, img_bytes, "image/png")

    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"avatar_url": path}})
    return {"avatar_path": path}


# ---------- Import from MileSplit / Athletic.net ----------
IMPORT_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.5 Safari/605.1.15"
)


def _parse_time_to_seconds(text: str) -> Optional[float]:
    import re as _re
    text = text.strip()
    # MM:SS.ms or SS.ms
    m = _re.match(r"^(\d{1,2}):(\d{1,2}(?:\.\d{1,3})?)$", text)
    if m:
        return int(m.group(1)) * 60 + float(m.group(2))
    m = _re.match(r"^(\d{1,3}(?:\.\d{1,3})?)$", text)
    if m:
        return float(m.group(1))
    return None


def _normalize_event(text: str) -> Optional[str]:
    t = text.strip().lower().replace(" ", "")
    if "5k" in t or "5000" in t:
        return "5K"
    if "3200" in t or "2mile" in t:
        return "3200m"
    if "3000" in t or "3k" in t:
        return "3000m"
    if "1600" in t or "mile" in t:
        return "1600m"
    if "800" in t:
        return "800m"
    if "400" in t:
        return "400m"
    if "200" in t:
        return "200m"
    if "100" in t:
        return "100m"
    return None


class ImportIn(BaseModel):
    source: str  # "milesplit" | "athleticnet"


class ImportConfirmIn(BaseModel):
    races: List[dict]  # list of {event, time_seconds, time_display, meet_name, date}


def _scrape_milesplit(url: str) -> dict:
    import re as _re
    from bs4 import BeautifulSoup
    r = requests.get(url, headers={"User-Agent": IMPORT_UA, "Accept-Language": "en-US"}, timeout=15)
    if r.status_code >= 400:
        return {"blocked": True, "status": r.status_code, "races": []}
    soup = BeautifulSoup(r.text, "lxml")
    races: list = []
    # Look for table rows containing an event name and a time-looking string
    for row in soup.select("table tr"):
        cells = [c.get_text(" ", strip=True) for c in row.find_all(["td", "th"])]
        if len(cells) < 2:
            continue
        event = None
        t_sec = None
        t_disp = None
        meet = None
        date = None
        for c in cells:
            if event is None:
                ev = _normalize_event(c)
                if ev:
                    event = ev
                    continue
            if t_sec is None:
                sec = _parse_time_to_seconds(c)
                if sec and 9 < sec < 60 * 60:
                    t_sec = sec
                    t_disp = c.strip()
                    continue
            if date is None and _re.search(r"\d{1,2}/\d{1,2}/\d{2,4}|\d{4}-\d{2}-\d{2}", c):
                date = c.strip()
                continue
            if meet is None and len(c) > 4 and not _parse_time_to_seconds(c):
                meet = c.strip()
        if event and t_sec:
            races.append({
                "event": event,
                "time_seconds": t_sec,
                "time_display": t_disp or "",
                "meet_name": (meet or "MileSplit Import")[:80],
                "date": date or "",
            })
    return {"blocked": False, "status": r.status_code, "races": races[:50]}


@api_router.post("/import/preview")
async def import_preview(body: ImportIn, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    url = None
    if body.source == "milesplit":
        url = user.get("milesplit_url")
    elif body.source == "athleticnet":
        url = user.get("athletic_net_url")
    if not url:
        raise HTTPException(status_code=400, detail=f"No {body.source} URL set. Add it in Edit Profile first.")
    try:
        data = await run_in_threadpool(_scrape_milesplit, url)
    except Exception as e:  # noqa: BLE001
        logger.exception("Scrape failed")
        raise HTTPException(status_code=502, detail=f"Fetch failed: {e}")
    if data.get("blocked") or not data.get("races"):
        return {
            "ok": False,
            "reason": (
                f"{body.source.title()} returned {data.get('status')} or no parseable races. "
                "This site blocks automated fetches or the page layout changed. "
                "For now, add races manually — a paid scraping service will enable weekly auto-sync."
            ),
            "races": [],
        }
    return {"ok": True, "races": data["races"], "count": len(data["races"])}


@api_router.post("/import/confirm")
async def import_confirm(body: ImportConfirmIn, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    inserted = 0
    for r in body.races:
        try:
            race = Race(
                user_id=user["user_id"],
                event=r["event"],
                time_seconds=float(r["time_seconds"]),
                time_display=r.get("time_display") or str(r["time_seconds"]),
                meet_name=r.get("meet_name") or "Imported",
                date=r.get("date") or "",
            )
            await db.races.insert_one(race.dict())
            inserted += 1
        except Exception:
            continue
    return {"inserted": inserted}


# ---------- Teams ----------
class TeamCreate(BaseModel):
    name: str


class TeamJoin(BaseModel):
    code: str


def _team_code() -> str:
    import random
    import string
    return "".join(random.choices(string.ascii_uppercase + string.digits, k=6))


@api_router.post("/teams")
async def create_team(body: TeamCreate, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Team name required")
    # generate unique code
    for _ in range(10):
        code = _team_code()
        if not await db.teams.find_one({"code": code}):
            break
    team = {
        "team_id": f"team_{uuid.uuid4().hex[:10]}",
        "name": body.name.strip()[:60],
        "code": code,
        "owner_id": user["user_id"],
        "created_at": now_utc(),
    }
    await db.teams.insert_one(team.copy())
    await db.team_members.insert_one({
        "team_id": team["team_id"],
        "user_id": user["user_id"],
        "joined_at": now_utc(),
    })
    team.pop("_id", None)
    return {"team": team}


@api_router.post("/teams/join")
async def join_team(body: TeamJoin, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    code = body.code.strip().upper()
    team = await db.teams.find_one({"code": code}, {"_id": 0})
    if not team:
        raise HTTPException(status_code=404, detail="Team not found. Check the code.")
    existing = await db.team_members.find_one({"team_id": team["team_id"], "user_id": user["user_id"]})
    if not existing:
        await db.team_members.insert_one({
            "team_id": team["team_id"],
            "user_id": user["user_id"],
            "joined_at": now_utc(),
        })
    return {"team": team}


@api_router.get("/teams/me")
async def my_teams(authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    memberships = await db.team_members.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(50)
    team_ids = [m["team_id"] for m in memberships]
    teams = await db.teams.find({"team_id": {"$in": team_ids}}, {"_id": 0}).to_list(50)
    return {"teams": teams}


@api_router.get("/teams/{team_id}/roster")
async def team_roster(team_id: str, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    membership = await db.team_members.find_one({"team_id": team_id, "user_id": user["user_id"]})
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this team")
    team = await db.teams.find_one({"team_id": team_id}, {"_id": 0})
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    members = await db.team_members.find({"team_id": team_id}, {"_id": 0}).to_list(200)
    roster = []
    for m in members:
        u = await db.users.find_one({"user_id": m["user_id"]}, {"_id": 0})
        if not u:
            continue
        # compute PRs
        races = await db.races.find({"user_id": m["user_id"]}, {"_id": 0}).to_list(1000)
        prs: dict = {}
        for r in races:
            ev = r["event"]
            if ev not in prs or r["time_seconds"] < prs[ev]["time_seconds"]:
                prs[ev] = {"time_seconds": r["time_seconds"], "time_display": r["time_display"]}
        roster.append({
            "user_id": u["user_id"],
            "name": u["name"] + (" (You)" if u["user_id"] == user["user_id"] else ""),
            "avatar_url": u.get("avatar_url"),
            "grade": u.get("grade"),
            "prs": prs,
        })
    return {"team": team, "roster": roster}


@api_router.post("/teams/{team_id}/leave")
async def leave_team(team_id: str, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    await db.team_members.delete_one({"team_id": team_id, "user_id": user["user_id"]})
    return {"ok": True}


# ---------- Season Recap ----------
@api_router.get("/recap/me")
async def season_recap(year: Optional[int] = None, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    races = await db.races.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(2000)
    if not races:
        raise HTTPException(status_code=400, detail="No races yet. Log a few, then check back.")

    target_year = year or now_utc().year
    year_races = [r for r in races if str(r.get("date") or "").startswith(str(target_year))]
    # Fallback: if no races match the year filter, use ALL races
    working = year_races if year_races else races

    # Aggregate PRs
    prs: dict = {}
    for r in working:
        ev = r["event"]
        if ev not in prs or r["time_seconds"] < prs[ev]["time_seconds"]:
            prs[ev] = r

    # biggest improvement: for each event, first vs best (by date sort)
    improvements = {}
    for ev in prs.keys():
        ev_races = sorted([r for r in working if r["event"] == ev], key=lambda x: x.get("date") or "")
        if len(ev_races) >= 2:
            delta = ev_races[0]["time_seconds"] - prs[ev]["time_seconds"]
            if delta > 0:
                improvements[ev] = {
                    "seconds_dropped": round(delta, 2),
                    "from": ev_races[0]["time_display"],
                    "to": prs[ev]["time_display"],
                }

    stats = {
        "year": target_year if year_races else "All-Time",
        "total_races": len(working),
        "events_run": len(prs),
        "prs": {ev: v["time_display"] for ev, v in prs.items()},
        "improvements": improvements,
    }

    # AI narrative
    from emergentintegrations.llm.chat import LlmChat, UserMessage
    system = (
        "You are an energetic sports commentator writing a short, celebratory season recap "
        "for a middle/high-school runner. Age-appropriate, uplifting, real. Return JSON only: "
        "{headline: string (max 8 words, ALL CAPS ok), body: string (2-3 sentences), hashtag: string starting with #}."
    )
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"recap_{user['user_id']}_{uuid.uuid4().hex[:6]}",
        system_message=system,
    ).with_model("anthropic", "claude-sonnet-5")
    prompt = (
        f"Athlete: {user['name']}, grade {user.get('grade') or 'HS'}, {user.get('school') or ''}.\n"
        f"Season: {stats['year']}. Total races: {stats['total_races']}. Events: {stats['events_run']}.\n"
        f"PRs: {stats['prs']}\n"
        f"Improvements (seconds dropped): {stats['improvements']}\n\n"
        "Write ONLY the JSON."
    )
    narrative = {"headline": "STRONG SEASON", "body": "You showed up and put in the work. Keep pushing.", "hashtag": "#TrackTrail"}
    try:
        resp = await chat.send_message(UserMessage(text=prompt))
        text = resp if isinstance(resp, str) else str(resp)
        import json as _json
        import re as _re
        m = _re.search(r"\{.*\}", text, _re.DOTALL)
        if m:
            narrative = _json.loads(m.group(0))
    except Exception:
        logger.exception("recap narrative failed")

    return {"stats": stats, "narrative": narrative}


# ---------- Workouts (Coach Mode) ----------
class WorkoutCreate(BaseModel):
    team_id: str
    title: str
    description: str
    date: str
    target_event: Optional[str] = None
    target_pace: Optional[str] = None


@api_router.post("/workouts")
async def create_workout(body: WorkoutCreate, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    team = await db.teams.find_one({"team_id": body.team_id}, {"_id": 0})
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    if team["owner_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only the team owner (coach) can create workouts")
    wo = {
        "workout_id": uuid.uuid4().hex,
        "team_id": body.team_id,
        "coach_id": user["user_id"],
        "title": body.title.strip()[:100],
        "description": body.description.strip()[:1000],
        "date": body.date,
        "target_event": body.target_event,
        "target_pace": body.target_pace,
        "created_at": now_utc(),
    }
    await db.workouts.insert_one(wo.copy())
    wo.pop("_id", None)
    return {"workout": wo}


@api_router.get("/workouts/team/{team_id}")
async def list_team_workouts(team_id: str, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    member = await db.team_members.find_one({"team_id": team_id, "user_id": user["user_id"]})
    if not member:
        raise HTTPException(status_code=403, detail="Not a member of this team")
    workouts = await db.workouts.find({"team_id": team_id}, {"_id": 0}).sort("date", -1).to_list(200)
    return {"workouts": workouts}


@api_router.get("/workouts/me")
async def list_my_workouts(authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    memberships = await db.team_members.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(50)
    team_ids = [m["team_id"] for m in memberships]
    if not team_ids:
        return {"workouts": []}
    workouts = await db.workouts.find({"team_id": {"$in": team_ids}}, {"_id": 0}).sort("date", -1).to_list(200)
    return {"workouts": workouts}


@api_router.delete("/workouts/{workout_id}")
async def delete_workout(workout_id: str, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    wo = await db.workouts.find_one({"workout_id": workout_id}, {"_id": 0})
    if not wo:
        raise HTTPException(status_code=404, detail="Workout not found")
    if wo["coach_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only the coach can delete")
    await db.workouts.delete_one({"workout_id": workout_id})
    return {"ok": True}


@api_router.get("/teams/{team_id}/digest")
async def team_digest(team_id: str, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    member = await db.team_members.find_one({"team_id": team_id, "user_id": user["user_id"]})
    if not member:
        raise HTTPException(status_code=403, detail="Not a member of this team")
    members = await db.team_members.find({"team_id": team_id}, {"_id": 0}).to_list(200)
    user_ids = [m["user_id"] for m in members]
    since = now_utc() - timedelta(days=7)
    week_races = await db.races.find(
        {"user_id": {"$in": user_ids}, "created_at": {"$gte": since}},
        {"_id": 0},
    ).to_list(2000)
    # per-user PRs (all-time) + per-user week race count
    users_docs = await db.users.find({"user_id": {"$in": user_ids}}, {"_id": 0}).to_list(200)
    user_map = {u["user_id"]: u for u in users_docs}
    per_athlete = []
    for uid in user_ids:
        ur = [r for r in week_races if r["user_id"] == uid]
        all_r = await db.races.find({"user_id": uid}, {"_id": 0}).to_list(1000)
        prs: dict = {}
        for r in all_r:
            ev = r["event"]
            if ev not in prs or r["time_seconds"] < prs[ev]["time_seconds"]:
                prs[ev] = r["time_display"]
        per_athlete.append({
            "user_id": uid,
            "name": user_map.get(uid, {}).get("name", "Unknown"),
            "avatar_url": user_map.get(uid, {}).get("avatar_url"),
            "week_race_count": len(ur),
            "prs": prs,
        })
    per_athlete.sort(key=lambda a: a["week_race_count"], reverse=True)
    return {
        "week_race_count": len(week_races),
        "athlete_count": len(user_ids),
        "top_athletes": per_athlete[:20],
    }


# ---------- Rival Alerts ----------
@api_router.get("/alerts/me")
async def my_alerts(authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    alerts = await db.rival_alerts.find(
        {"user_id": user["user_id"]}, {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    unread = sum(1 for a in alerts if not a.get("read"))
    return {"alerts": alerts, "unread": unread}


@api_router.post("/alerts/{alert_id}/read")
async def read_alert(alert_id: str, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    await db.rival_alerts.update_one(
        {"alert_id": alert_id, "user_id": user["user_id"]},
        {"$set": {"read": True}},
    )
    return {"ok": True}


@api_router.post("/alerts/read-all")
async def read_all_alerts(authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    await db.rival_alerts.update_many({"user_id": user["user_id"]}, {"$set": {"read": True}})
    return {"ok": True}


# ---------- Season Recap Video Script ----------
@api_router.get("/recap/script")
async def recap_script(authorization: Optional[str] = Header(None)):
    """Returns a storyboard of 5-6 frames for the in-app animated Season Recap Story player."""
    user = await get_current_user(authorization)
    races = await db.races.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(2000)
    if not races:
        raise HTTPException(status_code=400, detail="Log races to unlock your recap.")
    prs: dict = {}
    for r in races:
        ev = r["event"]
        if ev not in prs or r["time_seconds"] < prs[ev]["time_seconds"]:
            prs[ev] = r
    # improvements
    improvements = {}
    for ev in prs.keys():
        ev_races = sorted([r for r in races if r["event"] == ev], key=lambda x: x.get("date") or "")
        if len(ev_races) >= 2:
            delta = ev_races[0]["time_seconds"] - prs[ev]["time_seconds"]
            if delta > 0:
                improvements[ev] = round(delta, 2)
    biggest = max(improvements.items(), key=lambda kv: kv[1]) if improvements else None
    fastest_pr = min(prs.items(), key=lambda kv: kv[1]["time_seconds"]) if prs else None
    frames = [
        {"kind": "intro", "duration_ms": 2500, "headline": (user.get("name") or "YOUR").upper(), "subline": "SEASON RECAP"},
        {"kind": "stat", "duration_ms": 2500, "big": str(len(races)), "label": "RACES RUN"},
        {"kind": "stat", "duration_ms": 2500, "big": str(len(prs)), "label": "EVENTS COMPETED"},
    ]
    if biggest:
        frames.append({"kind": "stat", "duration_ms": 3000, "big": f"-{biggest[1]:.1f}s", "label": f"{biggest[0]} PR DROP"})
    if fastest_pr:
        frames.append({"kind": "pr", "duration_ms": 3000, "event": fastest_pr[0], "time_display": fastest_pr[1]["time_display"], "label": "TOP PR"})
    frames.append({"kind": "outro", "duration_ms": 2500, "headline": "STRONG SEASON.", "subline": "#TrackTrail"})
    total = sum(f["duration_ms"] for f in frames)
    return {"frames": frames, "total_ms": total}


# ---------- Object storage ----------
def init_storage():
    global storage_key
    if storage_key:
        return storage_key
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_LLM_KEY}, timeout=30)
    resp.raise_for_status()
    storage_key = resp.json()["storage_key"]
    return storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    key = init_storage()
    resp = requests.put(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key, "Content-Type": content_type},
        data=data,
        timeout=120,
    )
    resp.raise_for_status()
    return resp.json()


def get_object(path: str) -> tuple:
    key = init_storage()
    resp = requests.get(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key},
        timeout=60,
    )
    resp.raise_for_status()
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")


@api_router.post("/upload")
async def upload_file(file: UploadFile = File(...), authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    ext = (file.filename or "img.jpg").split(".")[-1].lower()
    if ext not in ("jpg", "jpeg", "png", "webp", "heic"):
        ext = "jpg"
    path = f"{APP_NAME}/uploads/{user['user_id']}/{uuid.uuid4().hex}.{ext}"
    data = await file.read()
    if len(data) > 12 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large (max 12MB)")
    await run_in_threadpool(put_object, path, data, file.content_type or "image/jpeg")
    await db.uploads.insert_one({
        "path": path, "user_id": user["user_id"], "size": len(data), "created_at": now_utc(),
    })
    return {"path": path}


@api_router.get("/files/{path:path}")
async def get_file(path: str, token: Optional[str] = None, authorization: Optional[str] = Header(None)):
    # accept token via query for <img> tags on web; otherwise header
    if not authorization and token:
        authorization = f"Bearer {token}"
    await get_current_user(authorization)  # any authed user; ownership relaxed for simplicity (path is uuid)
    content, ctype = await run_in_threadpool(get_object, path)
    return Response(content=content, media_type=ctype)


# ---------- Seed demo athletes ----------
SEED_ATHLETES = [
    # (name, event, time_seconds, time_display, state, county, region, grade, gender, school)
    ("Ethan Cross", "1600m", 246.5, "4:06.50", "FL", "Miami-Dade", "South", "12", "M", "Miami High"),
    ("Marcus Vega", "1600m", 251.2, "4:11.20", "FL", "Broward", "South", "11", "M", "Coral Reef HS"),
    ("Jordan Reed", "1600m", 255.9, "4:15.90", "FL", "Miami-Dade", "South", "12", "M", "Palmetto HS"),
    ("Aiden Park", "1600m", 262.4, "4:22.40", "FL", "Orange", "Central", "10", "M", "Boone HS"),
    ("Liam Hart", "1600m", 268.1, "4:28.10", "FL", "Duval", "North", "11", "M", "Sandalwood HS"),
    ("Noah Baker", "1600m", 272.6, "4:32.60", "TX", "Harris", "Gulf", "12", "M", "Bellaire HS"),
    ("Sofia Klein", "1600m", 289.3, "4:49.30", "FL", "Miami-Dade", "South", "12", "F", "Miami High"),
    ("Ava Torres", "1600m", 295.7, "4:55.70", "FL", "Broward", "South", "11", "F", "Coral Reef HS"),
    ("Mia Chen", "1600m", 303.4, "5:03.40", "FL", "Orange", "Central", "10", "F", "Boone HS"),
    ("Isla Ruiz", "1600m", 312.8, "5:12.80", "FL", "Duval", "North", "9", "F", "Sandalwood HS"),

    ("Ethan Cross", "800m", 112.8, "1:52.80", "FL", "Miami-Dade", "South", "12", "M", "Miami High"),
    ("Marcus Vega", "800m", 115.4, "1:55.40", "FL", "Broward", "South", "11", "M", "Coral Reef HS"),
    ("Aiden Park", "800m", 119.6, "1:59.60", "FL", "Orange", "Central", "10", "M", "Boone HS"),
    ("Liam Hart", "800m", 123.1, "2:03.10", "FL", "Duval", "North", "11", "M", "Sandalwood HS"),
    ("Noah Baker", "800m", 126.0, "2:06.00", "TX", "Harris", "Gulf", "12", "M", "Bellaire HS"),
    ("Sofia Klein", "800m", 133.2, "2:13.20", "FL", "Miami-Dade", "South", "12", "F", "Miami High"),
    ("Ava Torres", "800m", 136.7, "2:16.70", "FL", "Broward", "South", "11", "F", "Coral Reef HS"),
    ("Mia Chen", "800m", 141.5, "2:21.50", "FL", "Orange", "Central", "10", "F", "Boone HS"),

    ("Ethan Cross", "3200m", 528.4, "8:48.40", "FL", "Miami-Dade", "South", "12", "M", "Miami High"),
    ("Marcus Vega", "3200m", 542.9, "9:02.90", "FL", "Broward", "South", "11", "M", "Coral Reef HS"),
    ("Aiden Park", "3200m", 561.3, "9:21.30", "FL", "Orange", "Central", "10", "M", "Boone HS"),
    ("Sofia Klein", "3200m", 618.7, "10:18.70", "FL", "Miami-Dade", "South", "12", "F", "Miami High"),
    ("Ava Torres", "3200m", 632.0, "10:32.00", "FL", "Broward", "South", "11", "F", "Coral Reef HS"),

    ("Ethan Cross", "3000m", 495.2, "8:15.20", "FL", "Miami-Dade", "South", "12", "M", "Miami High"),
    ("Marcus Vega", "3000m", 508.6, "8:28.60", "FL", "Broward", "South", "11", "M", "Coral Reef HS"),
    ("Aiden Park", "3000m", 525.4, "8:45.40", "FL", "Orange", "Central", "10", "M", "Boone HS"),
    ("Liam Hart", "3000m", 538.9, "8:58.90", "FL", "Duval", "North", "11", "M", "Sandalwood HS"),
    ("Sofia Klein", "3000m", 578.3, "9:38.30", "FL", "Miami-Dade", "South", "12", "F", "Miami High"),
    ("Ava Torres", "3000m", 592.7, "9:52.70", "FL", "Broward", "South", "11", "F", "Coral Reef HS"),
    ("Mia Chen", "3000m", 611.4, "10:11.40", "FL", "Orange", "Central", "10", "F", "Boone HS"),

    ("Ethan Cross", "5K", 918.0, "15:18.00", "FL", "Miami-Dade", "South", "12", "M", "Miami High"),
    ("Marcus Vega", "5K", 944.3, "15:44.30", "FL", "Broward", "South", "11", "M", "Coral Reef HS"),
    ("Aiden Park", "5K", 978.8, "16:18.80", "FL", "Orange", "Central", "10", "M", "Boone HS"),
    ("Sofia Klein", "5K", 1068.5, "17:48.50", "FL", "Miami-Dade", "South", "12", "F", "Miami High"),
    ("Ava Torres", "5K", 1092.9, "18:12.90", "FL", "Broward", "South", "11", "F", "Coral Reef HS"),

    ("Kai Sato", "400m", 47.8, "47.80", "FL", "Miami-Dade", "South", "12", "M", "Miami High"),
    ("Marcus Vega", "400m", 49.1, "49.10", "FL", "Broward", "South", "11", "M", "Coral Reef HS"),
    ("Aiden Park", "400m", 51.4, "51.40", "FL", "Orange", "Central", "10", "M", "Boone HS"),
    ("Ava Torres", "400m", 56.2, "56.20", "FL", "Broward", "South", "11", "F", "Coral Reef HS"),
    ("Mia Chen", "400m", 58.9, "58.90", "FL", "Orange", "Central", "10", "F", "Boone HS"),
]


async def seed_data():
    # Idempotent-ish: if we don't have 3000m rows yet, wipe & re-seed to include new events.
    has_3k = await db.seed_athletes.count_documents({"event": "3000m"})
    total = await db.seed_athletes.count_documents({})
    if total > 0 and has_3k > 0:
        return
    await db.seed_athletes.delete_many({})
    docs = []
    for row in SEED_ATHLETES:
        name, event, time_seconds, time_display, state, county, region, grade, gender, school = row
        docs.append({
            "athlete_id": f"seed_{uuid.uuid4().hex[:8]}",
            "name": name,
            "event": event,
            "time_seconds": time_seconds,
            "time_display": time_display,
            "state": state,
            "county": county,
            "region": region,
            "grade": grade,
            "gender": gender,
            "school": school,
        })
    if docs:
        await db.seed_athletes.insert_many(docs)
    logger.info(f"Seeded {len(docs)} demo athletes")


# ---------- Health ----------
@api_router.get("/")
async def root():
    return {"message": "TrackTrail API", "ok": True}


# ---------- Include router + middleware ----------
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)


@app.on_event("startup")
async def startup_event():
    # indexes
    await db.users.create_index("email", unique=True)
    await db.users.create_index("user_id", unique=True)
    await db.user_sessions.create_index("session_token", unique=True)
    await db.user_sessions.create_index("expires_at", expireAfterSeconds=0)
    await db.races.create_index([("user_id", 1), ("event", 1)])
    await db.seed_athletes.create_index([("event", 1), ("state", 1), ("gender", 1)])
    await db.teams.create_index("code", unique=True)
    await db.team_members.create_index([("team_id", 1), ("user_id", 1)])
    await seed_data()
    try:
        await run_in_threadpool(init_storage)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Object storage init deferred: {e}")


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
