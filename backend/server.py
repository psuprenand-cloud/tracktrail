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
@api_router.post("/races")
async def create_race(body: RaceCreate, authorization: Optional[str] = Header(None)):
    user = await get_current_user(authorization)
    race = Race(user_id=user["user_id"], **body.dict())
    doc = race.dict()
    await db.races.insert_one(doc.copy())
    doc.pop("_id", None)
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
    await seed_data()
    try:
        await run_in_threadpool(init_storage)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Object storage init deferred: {e}")


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
