"""Arfa Safety App API: auth, school-van tracking, pilgrim groups, alerts, SOS, files, push."""
import asyncio
import logging
import math
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Literal, Optional

import httpx
import jwt
import requests
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from jwt.exceptions import InvalidTokenError
from motor.motor_asyncio import AsyncIOMotorClient
from pwdlib import PasswordHash
from pydantic import BaseModel, EmailStr, Field
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent / ".env")
logger = logging.getLogger("arfa")

_mongo_url = (os.environ.get("MONGO_URL") or os.environ.get("MONGODB_URI") or "").strip()
db = AsyncIOMotorClient(_mongo_url, tz_aware=True)[os.environ.get("DB_NAME", "arfa_safety")] if _mongo_url else None

JWT_SECRET = os.environ.get("JWT_SECRET", "")
JWT_ISSUER = os.environ.get("JWT_ISSUER", "arfa-safety-api")
JWT_ALG = "HS256"
TOKEN_MINUTES = int(os.environ.get("ACCESS_TOKEN_MINUTES", "10080"))
LOCATION_RETENTION = timedelta(hours=72)

password_hash = PasswordHash.recommended()
DUMMY_HASH = password_hash.hash("not-a-real-password")
oauth2 = OAuth2PasswordBearer(tokenUrl="/api/auth/login")
router = APIRouter(prefix="/api")

Role = Literal["parent", "driver", "pilgrim"]

ARFA_INDEXES: dict[str, list[IndexModel]] = {
    "users": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("email", ASCENDING)], name="email", unique=True),
        IndexModel([("checkin_interval_min", ASCENDING)], name="checkin_interval"),
    ],
    "login_attempts": [IndexModel([("email", ASCENDING)], name="email", unique=True)],
    "children": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("parent_id", ASCENDING)], name="parent"),
        IndexModel([("van_id", ASCENDING)], name="van"),
    ],
    "vans": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("owner_id", ASCENDING)], name="owner"),
        IndexModel([("driver_id", ASCENDING)], name="driver"),
        IndexModel([("viewer_ids", ASCENDING)], name="viewers"),
        IndexModel([("van_code", ASCENDING)], name="van_code", unique=True),
        IndexModel([("invite_code", ASCENDING)], name="invite_code", unique=True),
    ],
    "groups": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("member_ids", ASCENDING)], name="members"),
        IndexModel([("join_code", ASCENDING)], name="join_code", unique=True),
    ],
    "alerts": [
        IndexModel([("recipient_ids", ASCENDING), ("created_at", DESCENDING)], name="recipient_created"),
        IndexModel([("actor_id", ASCENDING)], name="actor"),
        IndexModel([("created_at", ASCENDING)], name="created"),
    ],
    "files": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "messages": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("scope", ASCENDING), ("scope_id", ASCENDING), ("created_at", ASCENDING)], name="thread"),
    ],
}


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


def new_code() -> str:
    return "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(6))


def normalize_phone(raw: str) -> str:
    """Pakistani numbers are stored as +92XXXXXXXXXX; other international numbers keep their + prefix."""
    p = re.sub(r"[\s\-()]", "", raw or "")
    if not p:
        return ""
    if p.startswith("00"):
        p = "+" + p[2:]
    elif p.startswith("0"):
        p = "+92" + p[1:]
    elif p.startswith("92"):
        p = "+" + p
    if not re.fullmatch(r"\+\d{8,15}", p):
        raise HTTPException(422, "Enter a valid phone number, e.g. +923001234567")
    return p


def haversine_m(lat1, lng1, lat2, lng2) -> float:
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


# ----------------------------------------------------------------------------- auth
class Contact(BaseModel):
    name: str = Field(max_length=80)
    phone: str = Field(max_length=20)


class Medical(BaseModel):
    blood_type: str = Field("", max_length=10)
    allergies: str = Field("", max_length=500)
    conditions: str = Field("", max_length=500)


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=1, max_length=100)
    role: Role
    phone: str = Field("", max_length=20)
    consent: bool


class ProfileIn(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    phone: Optional[str] = Field(None, max_length=20)
    emergency_contacts: Optional[list[Contact]] = Field(None, max_length=3)
    medical: Optional[Medical] = None
    share_location: Optional[bool] = None
    checkin_interval_min: Optional[int] = Field(None, ge=0, le=1440)


PRO_PRICE_PKR = 50
PRO_DAYS = 30
FREE_SEATS = 3
SEAT_PRICE_PKR = 50


def is_pro(u: dict) -> bool:
    until = u.get("pro_until")
    if not until:
        return False
    if isinstance(until, str):
        until = datetime.fromisoformat(until)
    if until.tzinfo is None:
        until = until.replace(tzinfo=timezone.utc)
    return until > now()


def pub(u: dict) -> dict:
    until = u.get("pro_until")
    return {
        "id": u["id"], "email": u["email"], "name": u["name"], "role": u["role"], "phone": u.get("phone", ""),
        "emergency_contacts": u.get("emergency_contacts", []),
        "medical": u.get("medical", {"blood_type": "", "allergies": "", "conditions": ""}),
        "share_location": u.get("share_location", False),
        "checkin_interval_min": u.get("checkin_interval_min", 0),
        "last_checkin_at": u.get("last_checkin_at"),
        "pro": is_pro(u),
        "pro_until": until.isoformat() if hasattr(until, "isoformat") else until,
        "extra_seats": int(u.get("extra_seats") or 0),
    }


def make_token(user: dict) -> str:
    t = now()
    return jwt.encode({"sub": user["id"], "role": user["role"], "iss": JWT_ISSUER, "iat": t,
                       "exp": t + timedelta(minutes=TOKEN_MINUTES)}, JWT_SECRET, algorithm=JWT_ALG)


async def current_user(token: Annotated[str, Depends(oauth2)]) -> dict:
    err = HTTPException(401, "Invalid or expired token")
    try:
        claims = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG], issuer=JWT_ISSUER)
    except InvalidTokenError:
        raise err
    if claims.get("scope") or not claims.get("sub"):
        raise err
    user = await db.users.find_one({"id": claims["sub"]}, {"_id": 0})
    if not user:
        raise err
    return user


User = Annotated[dict, Depends(current_user)]


def need_role(user: dict, *roles: str):
    if user["role"] not in roles:
        raise HTTPException(403, "Your account type cannot do this")


@router.post("/auth/register", status_code=201)
async def register(body: RegisterIn):
    if body.role == "pilgrim":
        raise HTTPException(422, "Choose Parent or Driver. Umrah is a service inside the app.")
    if not body.consent:
        raise HTTPException(422, "Consent is required to create an account")
    email = str(body.email).lower()
    if await db.users.find_one({"email": email}, {"_id": 1}):
        raise HTTPException(409, "Email already registered")
    user = {
        "id": new_id(), "email": email, "name": body.name.strip(), "role": body.role,
        "phone": normalize_phone(body.phone), "password_hash": password_hash.hash(body.password),
        "emergency_contacts": [], "medical": Medical().model_dump(), "share_location": False,
        "checkin_interval_min": 0, "consent_at": now(), "created_at": now(),
    }
    await db.users.insert_one(dict(user))
    return {"access_token": make_token(user), "token_type": "bearer", "user": pub(user)}


@router.post("/auth/login")
async def login(form: Annotated[OAuth2PasswordRequestForm, Depends()]):
    email = form.username.strip().lower()
    att = await db.login_attempts.find_one({"email": email}, {"_id": 0})
    if att and att.get("until") and att["until"] > now():
        raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
    user = await db.users.find_one({"email": email}, {"_id": 0})
    ok = password_hash.verify(form.password, user["password_hash"] if user else DUMMY_HASH)
    if not user or not ok:
        count = (att or {}).get("count", 0) + 1
        upd = {"count": 0, "until": now() + timedelta(minutes=15)} if count >= 5 else {"count": count, "until": None}
        await db.login_attempts.update_one({"email": email}, {"$set": upd}, upsert=True)
        raise HTTPException(401, "Incorrect email or password")
    await db.login_attempts.update_one({"email": email}, {"$set": {"count": 0, "until": None}}, upsert=True)
    return {"access_token": make_token(user), "token_type": "bearer", "user": pub(user)}


@router.get("/auth/me")
async def me(user: User):
    return pub(user)


async def seat_snapshot(owner_id: str) -> tuple[int, int]:
    """Children plus family viewers. The parent and the van driver do not use a seat."""
    owner = await db.users.find_one({"id": owner_id}, {"_id": 0, "extra_seats": 1})
    allowed = FREE_SEATS + int((owner or {}).get("extra_seats") or 0)
    kids = await db.children.count_documents({"parent_id": owner_id})
    viewers: set[str] = set()
    async for van in db.vans.find({"owner_id": owner_id}, {"_id": 0, "viewer_ids": 1}):
        viewers.update(van.get("viewer_ids") or [])
    return kids + len(viewers), allowed


async def ensure_seat(owner_id: str) -> None:
    used, allowed = await seat_snapshot(owner_id)
    if used >= allowed:
        raise HTTPException(402, f"This family already includes {FREE_SEATS} people. Each extra member is Rs {SEAT_PRICE_PKR}.")


@router.get("/billing")
async def billing(user: User):
    used, allowed = await seat_snapshot(user["id"])
    return {
        "price_pkr": PRO_PRICE_PKR, "days": PRO_DAYS, "pro": is_pro(user), "pro_until": pub(user)["pro_until"],
        "seats_used": used, "seats_free": FREE_SEATS, "seats_allowed": allowed,
        "extra_seats": int(user.get("extra_seats") or 0), "seat_price_pkr": SEAT_PRICE_PKR,
        "covers": ["van", "umrah", "hajj"],
        "whatsapp": bool(os.environ.get("WHATSAPP_TOKEN") and os.environ.get("WHATSAPP_PHONE_ID")),
        "push": bool(os.environ.get("EMERGENT_PUSH_KEY")),
    }


@router.post("/billing/subscribe")
async def subscribe(user: User):
    """One month of full monitoring. Store receipt checks can call this after Play / App Store billing."""
    start = user.get("pro_until")
    if isinstance(start, str):
        start = datetime.fromisoformat(start)
    if start is not None and start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    base = start if start and start > now() else now()
    until = base + timedelta(days=PRO_DAYS)
    await db.users.update_one({"id": user["id"]}, {"$set": {"pro_until": until}})
    user["pro_until"] = until
    return {"price_pkr": PRO_PRICE_PKR, "days": PRO_DAYS, "user": pub(user)}


@router.post("/billing/seat")
async def buy_seat(user: User):
    """One extra family member. The same Rs 50 monitoring month covers the van and Hajj / Umrah."""
    need_role(user, "parent")
    extra = int(user.get("extra_seats") or 0) + 1
    await db.users.update_one({"id": user["id"]}, {"$set": {"extra_seats": extra}})
    user["extra_seats"] = extra
    used, allowed = await seat_snapshot(user["id"])
    return {"seat_price_pkr": SEAT_PRICE_PKR, "seats_used": used, "seats_allowed": allowed, "user": pub(user)}


@router.put("/me")
async def update_me(body: ProfileIn, user: User):
    upd: dict = {}
    if body.name is not None:
        upd["name"] = body.name.strip()
    if body.phone is not None:
        upd["phone"] = normalize_phone(body.phone)
    if body.emergency_contacts is not None:
        upd["emergency_contacts"] = [{"name": c.name.strip(), "phone": normalize_phone(c.phone)}
                                     for c in body.emergency_contacts if c.phone.strip()]
    if body.medical is not None:
        upd["medical"] = body.medical.model_dump()
    unset: dict = {}
    if body.share_location is not None:
        upd["share_location"] = body.share_location
        if not body.share_location:
            unset["last_location"] = ""
    if body.checkin_interval_min is not None:
        upd.update(checkin_interval_min=body.checkin_interval_min, last_checkin_at=now(), missed_alerted=False)
    ops: dict = {}
    if upd:
        ops["$set"] = upd
    if unset:
        ops["$unset"] = unset
    if ops:
        await db.users.update_one({"id": user["id"]}, ops)
    return pub(await db.users.find_one({"id": user["id"]}, {"_id": 0}))


@router.delete("/me")
async def delete_me(user: User):
    uid = user["id"]
    owned = [v["id"] async for v in db.vans.find({"owner_id": uid}, {"_id": 0, "id": 1})]
    await db.children.delete_many({"parent_id": uid})
    await db.vans.delete_many({"owner_id": uid})
    if owned:
        await db.children.update_many({"van_id": {"$in": owned}}, {"$set": {"van_id": None}})
    await db.vans.update_many({"driver_id": uid}, {"$set": {"driver_id": None, "trip_active": False}})
    await db.vans.update_many({"viewer_ids": uid}, {"$pull": {"viewer_ids": uid}})
    await db.groups.delete_many({"leader_id": uid})
    await db.groups.update_many({"member_ids": uid}, {"$pull": {"member_ids": uid}})
    await db.alerts.delete_many({"actor_id": uid})
    await db.alerts.update_many({"recipient_ids": uid}, {"$pull": {"recipient_ids": uid}})
    await db.files.update_many({"owner_id": uid}, {"$set": {"deleted": True}})
    await db.messages.delete_many({"sender_id": uid})
    await db.users.delete_one({"id": uid})
    return {"deleted": True}


# ----------------------------------------------------------------------------- push (Emergent managed relay)
PUSH_KEY = os.environ.get("EMERGENT_PUSH_KEY", "placeholder")
_push = httpx.AsyncClient(base_url="https://integrations.emergentagent.com", headers={"X-Push-Key": PUSH_KEY}, timeout=10.0)


class RegisterPushBody(BaseModel):
    user_id: str
    platform: str
    device_token: str


@router.post("/register-push", status_code=201)
async def register_push(body: RegisterPushBody, user: User):
    payload = {"user_id": user["id"], "platform": body.platform, "device_token": body.device_token}
    resp = await _push.post("/api/v1/push/users/register", json=payload)
    if resp.status_code == 401:
        raise HTTPException(500, "EMERGENT_PUSH_KEY missing or invalid")
    if resp.status_code >= 500:
        raise HTTPException(502, "Push provider unavailable")
    resp.raise_for_status()
    return {"status": "registered"}


async def send_push(recipients: list[str], data: dict, idempotency_key: str | None = None) -> None:
    for i in range(0, len(recipients), 100):
        payload: dict = {"recipients": recipients[i:i + 100], "data": data}
        if idempotency_key:
            payload["$idempotency_key"] = f"{idempotency_key}-{i}"
        resp = await _push.post("/api/v1/push/trigger", json=payload)
        if resp.status_code >= 400:
            logger.warning("Push not delivered (%s): %s", resp.status_code, resp.text[:200])


PUSH_TEXT = {
    "trip_started": ("Van started", "{van} has started its trip."),
    "trip_ended": ("Trip ended", "{van} has ended its trip."),
    "stop_approaching": ("Van approaching", "{van} is approaching {stop}."),
    "stop_arrived": ("Van arrived", "{van} has arrived at {stop}."),
    "child_boarded": ("Child boarded", "{name} boarded {van}."),
    "child_dropped": ("Child dropped off", "{name} got off {van}."),
    "sos": ("EMERGENCY!", "{name} pressed SOS. Open the app to see the last location."),
    "lost": ("Pilgrim needs help", "{name} is lost and needs help. Open the app to see the last location."),
    "schedule_proposed": ("School-run hours", "{van}: the parent proposed {hours}. Open the app and accept if you agree."),
    "schedule_start": ("Start the school run", "{van}: you agreed to {hours}. Start the trip when you pick up the child."),
    "schedule_accepted": ("Driver accepted", "{name} accepted the school-run hours for {van}."),
    "tracking_stopped": ("Driver closed the app", "{van} stopped sharing. This alert has the last location."),
    "school_arrived": ("Van reached school", "{van} arrived at school. Sharing for this run is off."),
    "home_arrived": ("Van reached home", "{van} arrived home. Sharing for this run is off."),
    "checkin_ok": ("I'm OK", "{name} checked in: I'm OK."),
    "checkin_missed": ("Missed check-in", "{name} missed a scheduled check-in."),
}


async def emit(kind: str, actor_id: str, recipients: set, params: dict, loc: dict | None = None) -> dict:
    """Store an in-app alert and relay it as a phone push; push failure never blocks the event."""
    recipients = {r for r in recipients if r}
    alert = {"id": new_id(), "type": kind, "params": params, "actor_id": actor_id,
             "lat": (loc or {}).get("lat"), "lng": (loc or {}).get("lng"),
             "recipient_ids": list(recipients), "created_at": now()}
    await db.alerts.insert_one(dict(alert))
    others = [r for r in recipients if r != actor_id]
    if others:
        title, msg = PUSH_TEXT[kind]
        try:
            filled = {"name": "", "van": "", "stop": "", "hours": "", **params}
            await send_push(others, {"title": title, "message": msg.format(**filled),
                                     "action_url": "/alerts"}, idempotency_key=alert["id"])
        except Exception as exc:  # noqa: BLE001
            logger.warning("Push failed (non-blocking): %s", exc)
        if kind in {"sos", "lost", "trip_started", "child_boarded", "child_dropped", "schedule_proposed", "schedule_start", "tracking_stopped", "school_arrived", "home_arrived"}:
            try:
                await notify_whatsapp(others, f"{title}. {msg.format(**filled)}")
            except Exception as exc:  # noqa: BLE001
                logger.warning("WhatsApp failed (non-blocking): %s", exc)
    return alert


async def notify_whatsapp(user_ids: list[str], text: str, extra_phones: list[str] | None = None) -> None:
    """Meta WhatsApp Cloud API. No-op until WHATSAPP_TOKEN and WHATSAPP_PHONE_ID are set."""
    token = os.environ.get("WHATSAPP_TOKEN", "").strip()
    phone_id = os.environ.get("WHATSAPP_PHONE_ID", "").strip()
    if not token or not phone_id or (not user_ids and not extra_phones):
        return
    rows = await db.users.find({"id": {"$in": user_ids}}, {"_id": 0, "phone": 1}).to_list(100) if user_ids else []
    phones = []
    for row in rows:
        digits = re.sub(r"\D", "", row.get("phone") or "")
        if len(digits) >= 10:
            phones.append(digits)
    for raw in extra_phones or []:
        digits = re.sub(r"\D", "", raw or "")
        if len(digits) >= 10 and digits not in phones:
            phones.append(digits)
    if not phones:
        return
    async with httpx.AsyncClient(timeout=10.0) as client:
        for to in phones:
            resp = await client.post(
                f"https://graph.facebook.com/v21.0/{phone_id}/messages",
                headers={"Authorization": f"Bearer {token}"},
                json={"messaging_product": "whatsapp", "to": to, "type": "text", "text": {"body": text[:1000]}},
            )
            if resp.status_code >= 400:
                logger.warning("WhatsApp not delivered (%s)", resp.status_code)


async def audience(user: dict) -> set:
    """Everyone allowed to receive this user's safety alerts: their van circle and their pilgrim group."""
    uid = user["id"]
    ids = {uid}
    async for v in db.vans.find({"$or": [{"owner_id": uid}, {"driver_id": uid}, {"viewer_ids": uid}]}, {"_id": 0}):
        ids |= van_audience(v)
    async for g in db.groups.find({"member_ids": uid}, {"_id": 0, "member_ids": 1}):
        ids |= set(g["member_ids"])
    return ids


@router.get("/alerts")
async def list_alerts(user: User):
    rows = await db.alerts.find({"recipient_ids": user["id"]}, {"_id": 0, "recipient_ids": 0}) \
        .sort("created_at", -1).limit(100).to_list(100)
    return {"alerts": rows}


# ----------------------------------------------------------------------------- object storage (child photos)
STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
EMERGENT_KEY = os.environ.get("EMERGENT_LLM_KEY")
APP_NAME = "arfa-safety"
storage_key = None


def init_storage():
    global storage_key
    if storage_key:
        return storage_key
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_KEY}, timeout=30)
    resp.raise_for_status()
    storage_key = resp.json()["storage_key"]
    return storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    key = init_storage()
    resp = requests.put(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key, "Content-Type": content_type},
                        data=data, timeout=120)
    resp.raise_for_status()
    return resp.json()


def get_object(path: str) -> tuple[bytes, str]:
    key = init_storage()
    resp = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    resp.raise_for_status()
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")


def file_url(file_id: str | None) -> str | None:
    if not file_id:
        return None
    tok = jwt.encode({"sub": file_id, "scope": "file", "iss": JWT_ISSUER, "exp": now() + timedelta(hours=1)},
                     JWT_SECRET, algorithm=JWT_ALG)
    return f"/api/files/{file_id}?token={tok}"


@router.get("/files/{file_id}")
async def download_file(file_id: str, token: str = Query(...)):
    try:
        claims = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG], issuer=JWT_ISSUER)
    except InvalidTokenError:
        raise HTTPException(401, "Invalid or expired link")
    if claims.get("scope") != "file" or claims.get("sub") != file_id:
        raise HTTPException(401, "Invalid or expired link")
    rec = await db.files.find_one({"id": file_id, "deleted": {"$ne": True}}, {"_id": 0})
    if not rec:
        raise HTTPException(404, "File not found")
    try:
        content, ctype = await run_in_threadpool(get_object, rec["storage_path"])
    except Exception:  # noqa: BLE001
        raise HTTPException(502, "Photo storage is unavailable")
    return Response(content=content, media_type=rec.get("content_type") or ctype,
                    headers={"Cache-Control": "private, max-age=3600"})


# ----------------------------------------------------------------------------- children
class ChildIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    age: Optional[int] = Field(None, ge=0, le=25)
    medical_notes: str = Field("", max_length=500)
    van_id: Optional[str] = None


def child_view(c: dict) -> dict:
    return {"id": c["id"], "name": c["name"], "age": c.get("age"), "medical_notes": c.get("medical_notes", ""),
            "van_id": c.get("van_id"), "status": c.get("status", "waiting"), "photo_url": file_url(c.get("photo_file_id"))}


async def own_child(child_id: str, user: dict) -> dict:
    c = await db.children.find_one({"id": child_id, "parent_id": user["id"]}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Child not found")
    return c


async def check_own_van(van_id: str | None, user: dict):
    if van_id and not await db.vans.find_one({"id": van_id, "owner_id": user["id"]}, {"_id": 1}):
        raise HTTPException(403, "You can only assign children to a van you registered")


@router.get("/children")
async def list_children(user: User):
    rows = await db.children.find({"parent_id": user["id"]}, {"_id": 0}).sort("name", 1).to_list(100)
    used, allowed = await seat_snapshot(user["id"])
    return {"children": [child_view(c) for c in rows], "seats_used": used, "seats_free": FREE_SEATS,
            "seats_allowed": allowed, "seat_price_pkr": SEAT_PRICE_PKR}


@router.post("/children", status_code=201)
async def add_child(body: ChildIn, user: User):
    need_role(user, "parent")
    await ensure_seat(user["id"])
    await check_own_van(body.van_id, user)
    c = {"id": new_id(), "parent_id": user["id"], **body.model_dump(), "status": "waiting", "created_at": now()}
    await db.children.insert_one(dict(c))
    return child_view(c)


@router.put("/children/{child_id}")
async def update_child(child_id: str, body: ChildIn, user: User):
    await own_child(child_id, user)
    await check_own_van(body.van_id, user)
    await db.children.update_one({"id": child_id}, {"$set": body.model_dump()})
    return child_view(await own_child(child_id, user))


@router.delete("/children/{child_id}")
async def delete_child(child_id: str, user: User):
    c = await own_child(child_id, user)
    if c.get("photo_file_id"):
        await db.files.update_one({"id": c["photo_file_id"]}, {"$set": {"deleted": True}})
    await db.children.delete_one({"id": child_id})
    return {"deleted": True}


@router.post("/children/{child_id}/photo")
async def upload_child_photo(child_id: str, user: User, file: UploadFile = File(...)):
    await own_child(child_id, user)
    ctype = file.content_type or ""
    if not ctype.startswith("image/"):
        raise HTTPException(415, "Please choose an image")
    data = await file.read()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Photo must be smaller than 5 MB")
    ext = {"image/png": "png", "image/webp": "webp", "image/heic": "heic"}.get(ctype, "jpg")
    path = f"{APP_NAME}/uploads/{user['id']}/{uuid.uuid4()}.{ext}"
    try:
        result = await run_in_threadpool(put_object, path, data, ctype)
    except requests.HTTPError as exc:
        if exc.response is not None and exc.response.status_code == 402:
            raise HTTPException(402, "Photo storage is out of credits. Please try again later.")
        raise HTTPException(502, "Photo storage is unavailable")
    except Exception:  # noqa: BLE001
        raise HTTPException(502, "Photo storage is unavailable")
    fid = new_id()
    await db.files.insert_one({"id": fid, "owner_id": user["id"], "storage_path": result["path"],
                               "content_type": ctype, "created_at": now()})
    await db.children.update_one({"id": child_id}, {"$set": {"photo_file_id": fid}})
    return child_view(await own_child(child_id, user))


# ----------------------------------------------------------------------------- vans
class VanIn(BaseModel):
    vehicle_id: str = Field(min_length=1, max_length=60)
    plate: str = Field("", max_length=20)
    driver_phone: str = Field("", max_length=20)


class StopIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    time: str = Field("", max_length=10)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    radius: int = Field(150, ge=50, le=1000)


class StopsIn(BaseModel):
    stops: list[StopIn] = Field(max_length=30)


class CodeIn(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class Point(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    ts: Optional[datetime] = None


class PointsIn(BaseModel):
    points: list[Point] = Field(min_length=1, max_length=200)


class StatusIn(BaseModel):
    status: Literal["waiting", "boarded", "dropped"]


def van_audience(v: dict) -> set:
    return {x for x in [v.get("owner_id"), v.get("driver_id"), *v.get("viewer_ids", [])] if x}


def van_role(v: dict, uid: str) -> str | None:
    if v.get("owner_id") == uid:
        return "owner"
    if v.get("driver_id") == uid:
        return "driver"
    if uid in v.get("viewer_ids", []):
        return "viewer"
    return None


async def get_van(van_id: str, user: dict, *roles: str) -> dict:
    v = await db.vans.find_one({"id": van_id}, {"_id": 0})
    role = van_role(v, user["id"]) if v else None
    if not role or (roles and role not in roles):
        raise HTTPException(404, "Van not found")
    return v


PKT = timezone(timedelta(hours=5))  # Pakistan Standard Time, no daylight saving


def _hhmm(value: str) -> str:
    if not re.fullmatch(r"\d{2}:\d{2}", value or ""):
        raise HTTPException(422, "Use times like 07:00")
    hour, minute = int(value[:2]), int(value[3:])
    if hour > 23 or minute > 59:
        raise HTTPException(422, "Use times like 07:00")
    return value


def hours_label(schedule: dict) -> str:
    return f"{schedule['morning_start']}–{schedule['morning_end']}, {schedule['afternoon_start']}–{schedule['afternoon_end']}"


def window_open(schedule: dict | None, which: str, moment: datetime | None = None) -> bool:
    if not schedule or schedule.get("status") != "accepted":
        return False
    local = (moment or now()).astimezone(PKT)
    if local.weekday() not in schedule.get("days", []):
        return False
    hm = f"{local.hour:02d}:{local.minute:02d}"
    return schedule[f"{which}_start"] <= hm <= schedule[f"{which}_end"]


def pin_view(pin: dict | None) -> dict | None:
    if not pin:
        return None
    return {"name": pin.get("name", ""), "lat": pin["lat"], "lng": pin["lng"]}


async def tell_driver(v: dict, kind: str, actor_id: str) -> None:
    driver_id = v.get("driver_id")
    if not driver_id or not v.get("schedule"):
        return
    await emit(kind, actor_id, {driver_id}, {"van": v["vehicle_id"], "hours": hours_label(v["schedule"])}, None)
    owner = await db.users.find_one({"id": v["owner_id"]}, {"_id": 0, "name": 1})
    text = {
        "schedule_proposed": f"{v['vehicle_id']}: school-run hours {hours_label(v['schedule'])} are waiting for your acceptance. Location is shared only during a trip you start.",
        "schedule_start": f"{v['vehicle_id']}: you agreed to {hours_label(v['schedule'])}. Start the trip when you pick up the child.",
    }[kind]
    await db.messages.insert_one({"id": new_id(), "scope": "van", "scope_id": v["id"], "sender_id": actor_id,
                                  "sender_name": (owner or {}).get("name", "Parent"), "body": text, "created_at": now()})
    driver = await db.users.find_one({"id": driver_id}, {"_id": 0, "phone": 1})
    if not (driver or {}).get("phone") and v.get("driver_phone"):
        title, msg = PUSH_TEXT[kind]
        notice = f"{title}. {msg.format(name='', van=v['vehicle_id'], stop='', hours=hours_label(v['schedule']))}"
        try:
            await notify_whatsapp([], notice, [v["driver_phone"]])
        except Exception as exc:  # noqa: BLE001
            logger.warning("WhatsApp failed (non-blocking): %s", exc)


async def close_trip(v: dict, actor_id: str, kind: str, loc: dict | None) -> None:
    await db.vans.update_one({"id": v["id"]}, {"$set": {"trip_active": False, "trip_ended_at": now(), "tracking_paused_at": None},
                                               "$unset": {"last_location": ""}})
    await emit(kind, actor_id, van_audience(v), {"van": v["vehicle_id"]}, loc)


async def van_view(v: dict, uid: str) -> dict:
    role = van_role(v, uid)
    # Driver sees every child on the van (name and status only); the family sees only the owner's children.
    q = {"van_id": v["id"]} if role == "driver" else {"van_id": v["id"], "parent_id": v["owner_id"]}
    kids = await db.children.find(q, {"_id": 0}).sort("name", 1).to_list(100)
    driver = await db.users.find_one({"id": v.get("driver_id")}, {"_id": 0, "name": 1}) if v.get("driver_id") else None
    out = {"id": v["id"], "vehicle_id": v["vehicle_id"], "plate": v.get("plate", ""), "role": role,
           "driver_name": driver["name"] if driver else None,
           "trip_active": v.get("trip_active", False), "trip_started_at": v.get("trip_started_at"),
           "trip_ended_at": v.get("trip_ended_at"),
           "last_location": v.get("last_location") if v.get("trip_active") else None,
           "tracking_paused": bool(v.get("tracking_paused_at")),
           "home_pin": pin_view(v.get("home_pin")), "school_pin": pin_view(v.get("school_pin")),
           "schedule": v.get("schedule"), "stops": v.get("stops", []),
           "children": [{"id": k["id"], "name": k["name"], "status": k.get("status", "waiting")} for k in kids]}
    if role == "owner":
        out.update(van_code=v["van_code"], invite_code=v["invite_code"], driver_phone=v.get("driver_phone", ""))
    return out


@router.get("/vans")
async def list_vans(user: User):
    uid = user["id"]
    rows = await db.vans.find({"$or": [{"owner_id": uid}, {"driver_id": uid}, {"viewer_ids": uid}]}, {"_id": 0}) \
        .sort("created_at", 1).to_list(50)
    return {"vans": [await van_view(v, uid) for v in rows]}


@router.post("/vans", status_code=201)
async def add_van(body: VanIn, user: User):
    need_role(user, "parent")
    v = {"id": new_id(), "owner_id": user["id"], "vehicle_id": body.vehicle_id.strip(), "plate": body.plate.strip(),
         "driver_phone": normalize_phone(body.driver_phone), "van_code": new_code(), "invite_code": new_code(),
         "driver_id": None, "viewer_ids": [], "stops": [], "trip_active": False, "stop_state": {}, "created_at": now()}
    await db.vans.insert_one(dict(v))
    return await van_view(v, user["id"])


@router.delete("/vans/{van_id}")
async def delete_van(van_id: str, user: User):
    await get_van(van_id, user, "owner")
    await db.children.update_many({"van_id": van_id}, {"$set": {"van_id": None}})
    await db.vans.delete_one({"id": van_id})
    return {"deleted": True}


@router.put("/vans/{van_id}/stops")
async def set_stops(van_id: str, body: StopsIn, user: User):
    await get_van(van_id, user, "owner")
    stops = [{"id": new_id(), **s.model_dump()} for s in body.stops]
    await db.vans.update_one({"id": van_id}, {"$set": {"stops": stops, "stop_state": {}}})
    return await van_view(await get_van(van_id, user), user["id"])


@router.post("/vans/join")
async def join_van(body: CodeIn, user: User):
    code = body.code.strip().upper()
    uid = user["id"]
    v = await db.vans.find_one({"van_code": code}, {"_id": 0})
    if v:
        need_role(user, "driver")
        if v.get("driver_id") and v["driver_id"] != uid:
            raise HTTPException(409, "This van already has a driver")
        new_driver = v.get("driver_id") != uid
        await db.vans.update_one({"id": v["id"]}, {"$set": {"driver_id": uid}})
        if new_driver and v.get("schedule") and v["schedule"].get("status") == "accepted":
            v["schedule"]["status"] = "pending"
            v["schedule"]["accepted_at"] = None
            v["schedule"]["accepted_by"] = None
            await db.vans.update_one({"id": v["id"]}, {"$set": {"schedule": v["schedule"]}})
        if new_driver and v.get("schedule") and v.get("schedule", {}).get("status") == "pending":
            v["driver_id"] = uid
            await tell_driver(v, "schedule_proposed", v["owner_id"])
    else:
        v = await db.vans.find_one({"invite_code": code}, {"_id": 0})
        if not v:
            raise HTTPException(404, "No van found for this code")
        if van_role(v, uid) is None:
            await ensure_seat(v["owner_id"])
            await db.vans.update_one({"id": v["id"]}, {"$addToSet": {"viewer_ids": uid}})
    return await van_view(await get_van(v["id"], user), uid)


class PinIn(BaseModel):
    name: str = Field(default="", max_length=60)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class PlacesIn(BaseModel):
    home: Optional[PinIn] = None
    school: Optional[PinIn] = None


class ScheduleIn(BaseModel):
    morning_start: str
    morning_end: str
    afternoon_start: str
    afternoon_end: str
    days: list[int] = Field(min_length=1, max_length=7)


def place_dict(pin: PinIn, fallback: str) -> dict:
    return {"name": pin.name.strip() or fallback, "lat": pin.lat, "lng": pin.lng}


@router.put("/vans/{van_id}/places")
async def set_places(van_id: str, body: PlacesIn, user: User):
    v = await get_van(van_id, user, "owner")
    upd = {}
    if body.home:
        upd["home_pin"] = place_dict(body.home, "Home")
    if body.school:
        upd["school_pin"] = place_dict(body.school, "School")
    if upd:
        await db.vans.update_one({"id": v["id"]}, {"$set": upd})
    return await van_view(await get_van(van_id, user), user["id"])


@router.put("/vans/{van_id}/schedule")
async def propose_schedule(van_id: str, body: ScheduleIn, user: User):
    v = await get_van(van_id, user, "owner")
    if not v.get("home_pin") or not v.get("school_pin"):
        raise HTTPException(422, "Set the home and school pins first")
    days = sorted({d for d in body.days if 0 <= d <= 6})
    if not days:
        raise HTTPException(422, "Choose at least one school day")
    schedule = {
        "morning_start": _hhmm(body.morning_start), "morning_end": _hhmm(body.morning_end),
        "afternoon_start": _hhmm(body.afternoon_start), "afternoon_end": _hhmm(body.afternoon_end),
        "days": days, "status": "pending", "proposed_at": now(), "accepted_at": None,
    }
    await db.vans.update_one({"id": v["id"]}, {"$set": {"schedule": schedule}})
    v["schedule"] = schedule
    await tell_driver(v, "schedule_proposed", user["id"])
    return await van_view(await get_van(van_id, user), user["id"])


@router.post("/vans/{van_id}/schedule/accept")
async def accept_schedule(van_id: str, user: User):
    v = await get_van(van_id, user, "driver")
    schedule = v.get("schedule")
    if not schedule or schedule.get("status") not in {"pending", "accepted"}:
        raise HTTPException(404, "There is no school-run proposal to accept")
    schedule["status"] = "accepted"
    schedule["accepted_at"] = now()
    schedule["accepted_by"] = user["id"]
    await db.vans.update_one({"id": v["id"]}, {"$set": {"schedule": schedule}})
    v["schedule"] = schedule
    await tell_driver(v, "schedule_start", v["owner_id"])
    await emit("schedule_accepted", user["id"], van_audience(v) - {user["id"]}, {"van": v["vehicle_id"], "name": user["name"], "hours": hours_label(schedule)}, None)
    return await van_view(await get_van(van_id, user), user["id"])


@router.post("/vans/{van_id}/schedule/decline")
async def decline_schedule(van_id: str, user: User):
    v = await get_van(van_id, user, "driver")
    schedule = v.get("schedule")
    if not schedule:
        raise HTTPException(404, "There is no school-run proposal")
    schedule["status"] = "declined"
    schedule["accepted_at"] = None
    await db.vans.update_one({"id": v["id"]}, {"$set": {"schedule": schedule}})
    return await van_view(await get_van(van_id, user), user["id"])


@router.post("/vans/{van_id}/trip/start")
async def start_trip(van_id: str, user: User):
    v = await get_van(van_id, user, "driver")
    await db.vans.update_one({"id": van_id}, {"$set": {"trip_active": True, "trip_started_at": now(),
                                                      "trip_ended_at": None, "tracking_paused_at": None, "stop_state": {}}})
    await db.children.update_many({"van_id": van_id}, {"$set": {"status": "waiting"}})
    await emit("trip_started", user["id"], van_audience(v), {"van": v["vehicle_id"]}, v.get("last_location"))
    return await van_view(await get_van(van_id, user), user["id"])


@router.post("/vans/{van_id}/trip/end")
async def end_trip(van_id: str, user: User):
    v = await get_van(van_id, user, "driver")
    await close_trip(v, user["id"], "trip_ended", v.get("last_location"))
    return await van_view(await get_van(van_id, user), user["id"])


class StoppedIn(BaseModel):
    lat: Optional[float] = Field(None, ge=-90, le=90)
    lng: Optional[float] = Field(None, ge=-180, le=180)


@router.post("/vans/{van_id}/tracking-stopped")
async def tracking_stopped(van_id: str, body: StoppedIn, user: User):
    """The driver left the app during a trip. Parents keep the last pin and are told sharing stopped."""
    v = await get_van(van_id, user, "driver")
    if not v.get("trip_active"):
        return {"ok": True}
    paused = v.get("tracking_paused_at")
    if paused is not None and getattr(paused, "tzinfo", None) is None:
        paused = paused.replace(tzinfo=timezone.utc)
    if paused and now() - paused < timedelta(minutes=2):
        return {"ok": True}
    loc = {"lat": body.lat, "lng": body.lng, "ts": now()} if body.lat is not None and body.lng is not None else v.get("last_location")
    upd = {"tracking_paused_at": now()}
    if loc:
        upd["last_location"] = loc
    await db.vans.update_one({"id": v["id"]}, {"$set": upd})
    await emit("tracking_stopped", user["id"], van_audience(v) - {user["id"]}, {"van": v["vehicle_id"]}, loc)
    return {"ok": True}


@router.post("/vans/{van_id}/location")
async def van_location(van_id: str, body: PointsIn, user: User):
    v = await get_van(van_id, user, "driver")
    if not v.get("trip_active"):
        raise HTTPException(409, "Trip is not active")
    p = max(body.points, key=lambda x: x.ts or now())
    loc = {"lat": p.lat, "lng": p.lng, "ts": p.ts or now()}
    state = dict(v.get("stop_state", {}))
    for s in v.get("stops", []):
        d = haversine_m(p.lat, p.lng, s["lat"], s["lng"])
        prev = state.get(s["id"])
        kind = None
        if d <= s["radius"] and prev != "arrived":
            state[s["id"]], kind = "arrived", "stop_arrived"
        elif s["radius"] < d <= max(500, s["radius"] * 3) and prev is None:
            state[s["id"]], kind = "approaching", "stop_approaching"
        if kind:
            await emit(kind, user["id"], van_audience(v), {"van": v["vehicle_id"], "stop": s["name"]}, loc)
    schedule = v.get("schedule")
    school, home = v.get("school_pin"), v.get("home_pin")
    if school and window_open(schedule, "morning") and state.get("school") != "arrived" and haversine_m(p.lat, p.lng, school["lat"], school["lng"]) <= 150:
        state["school"] = "arrived"
        await db.vans.update_one({"id": van_id}, {"$set": {"last_location": loc, "stop_state": state, "tracking_paused_at": None}})
        await close_trip(v, user["id"], "school_arrived", loc)
        return {"ok": True}
    if home and window_open(schedule, "afternoon") and state.get("home") != "arrived" and haversine_m(p.lat, p.lng, home["lat"], home["lng"]) <= 150:
        state["home"] = "arrived"
        await db.vans.update_one({"id": van_id}, {"$set": {"last_location": loc, "stop_state": state, "tracking_paused_at": None}})
        await close_trip(v, user["id"], "home_arrived", loc)
        return {"ok": True}
    await db.vans.update_one({"id": van_id}, {"$set": {"last_location": loc, "stop_state": state, "tracking_paused_at": None}})
    return {"ok": True}


@router.post("/vans/{van_id}/children/{child_id}/status")
async def set_child_status(van_id: str, child_id: str, body: StatusIn, user: User):
    v = await get_van(van_id, user, "driver")
    c = await db.children.find_one({"id": child_id, "van_id": van_id}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Child not found")
    await db.children.update_one({"id": child_id}, {"$set": {"status": body.status}})
    if body.status in ("boarded", "dropped"):
        await emit("child_boarded" if body.status == "boarded" else "child_dropped", user["id"], van_audience(v),
                   {"name": c["name"], "van": v["vehicle_id"]}, v.get("last_location"))
    return {"ok": True}


# ----------------------------------------------------------------------------- pilgrim groups
class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class MeetingPointIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    time: str = Field("", max_length=40)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class ItineraryIn(BaseModel):
    day: str = Field(min_length=1, max_length=40)
    time: str = Field("", max_length=20)
    title: str = Field(min_length=1, max_length=120)


async def my_group(user: dict, leader: bool = False) -> dict:
    g = await db.groups.find_one({"member_ids": user["id"]}, {"_id": 0})
    if not g:
        raise HTTPException(404, "You are not in a group")
    if leader and g["leader_id"] != user["id"]:
        raise HTTPException(403, "Only the group leader can do this")
    return g


async def group_view(g: dict, user: dict) -> dict:
    uid = user["id"]
    viewer_pro = is_pro(user)
    members = await db.users.find({"id": {"$in": g["member_ids"]}}, {"_id": 0, "password_hash": 0}).to_list(500)
    out = []
    for m in members:
        visible = m.get("share_location") or m.get("lost_at")
        # Free accounts see that someone is sharing. Live pins for a full month need Pro, except an SOS / lost alert.
        show_live = visible and (viewer_pro or m.get("lost_at"))
        out.append({"id": m["id"], "name": m["name"], "phone": m.get("phone", ""),
                    "is_leader": m["id"] == g["leader_id"], "sharing": bool(m.get("share_location")),
                    "location": m.get("last_location") if show_live else None, "lost_at": m.get("lost_at")})
    out.sort(key=lambda x: (not x["is_leader"], x["name"].lower()))
    return {"id": g["id"], "name": g["name"], "join_code": g["join_code"], "leader_id": g["leader_id"],
            "is_leader": g["leader_id"] == uid, "members": out,
            "meeting_points": g.get("meeting_points", []), "itinerary": g.get("itinerary", [])}


@router.get("/group")
async def get_group(user: User):
    g = await db.groups.find_one({"member_ids": user["id"]}, {"_id": 0})
    return {"group": await group_view(g, user) if g else None}


@router.post("/groups", status_code=201)
async def create_group(body: GroupIn, user: User):
    if await db.groups.find_one({"member_ids": user["id"]}, {"_id": 1}):
        raise HTTPException(409, "Leave your current group first")
    g = {"id": new_id(), "name": body.name.strip(), "leader_id": user["id"], "join_code": new_code(),
         "member_ids": [user["id"]], "meeting_points": [], "itinerary": [], "created_at": now()}
    await db.groups.insert_one(dict(g))
    return {"group": await group_view(g, user)}


@router.post("/groups/join")
async def join_group(body: CodeIn, user: User):
    if await db.groups.find_one({"member_ids": user["id"]}, {"_id": 1}):
        raise HTTPException(409, "Leave your current group first")
    g = await db.groups.find_one({"join_code": body.code.strip().upper()}, {"_id": 0})
    if not g:
        raise HTTPException(404, "No group found for this code")
    await db.groups.update_one({"id": g["id"]}, {"$addToSet": {"member_ids": user["id"]}})
    return {"group": await group_view(await my_group(user), user)}


@router.post("/groups/leave")
async def leave_group(user: User):
    g = await my_group(user)
    if g["leader_id"] == user["id"]:
        await db.groups.delete_one({"id": g["id"]})
    else:
        await db.groups.update_one({"id": g["id"]}, {"$pull": {"member_ids": user["id"]}})
    return {"group": None}


@router.delete("/groups/members/{member_id}")
async def remove_member(member_id: str, user: User):
    g = await my_group(user, leader=True)
    if member_id == user["id"]:
        raise HTTPException(400, "The leader cannot be removed")
    await db.groups.update_one({"id": g["id"]}, {"$pull": {"member_ids": member_id}})
    return {"group": await group_view(await my_group(user), user)}


@router.get("/groups/members/{member_id}/medical")
async def member_medical(member_id: str, user: User):
    g = await my_group(user, leader=True)
    if member_id not in g["member_ids"]:
        raise HTTPException(404, "Member not found")
    m = await db.users.find_one({"id": member_id}, {"_id": 0})
    p = pub(m)
    return {"name": p["name"], "phone": p["phone"], "medical": p["medical"], "emergency_contacts": p["emergency_contacts"]}


@router.post("/groups/meeting-points", status_code=201)
async def add_meeting_point(body: MeetingPointIn, user: User):
    g = await my_group(user, leader=True)
    await db.groups.update_one({"id": g["id"]}, {"$push": {"meeting_points": {"id": new_id(), **body.model_dump()}}})
    return {"group": await group_view(await my_group(user), user)}


@router.delete("/groups/meeting-points/{item_id}")
async def delete_meeting_point(item_id: str, user: User):
    g = await my_group(user, leader=True)
    await db.groups.update_one({"id": g["id"]}, {"$pull": {"meeting_points": {"id": item_id}}})
    return {"group": await group_view(await my_group(user), user)}


@router.post("/groups/itinerary", status_code=201)
async def add_itinerary(body: ItineraryIn, user: User):
    g = await my_group(user, leader=True)
    await db.groups.update_one({"id": g["id"]}, {"$push": {"itinerary": {"id": new_id(), **body.model_dump()}}})
    return {"group": await group_view(await my_group(user), user)}


@router.delete("/groups/itinerary/{item_id}")
async def delete_itinerary(item_id: str, user: User):
    g = await my_group(user, leader=True)
    await db.groups.update_one({"id": g["id"]}, {"$pull": {"itinerary": {"id": item_id}}})
    return {"group": await group_view(await my_group(user), user)}


# ----------------------------------------------------------------------------- personal location, SOS, check-in
class SosIn(BaseModel):
    type: Literal["sos", "lost"] = "sos"
    lat: Optional[float] = Field(None, ge=-90, le=90)
    lng: Optional[float] = Field(None, ge=-180, le=180)
    ts: Optional[datetime] = None


@router.post("/location")
async def my_location(body: PointsIn, user: User):
    if not user.get("share_location"):
        raise HTTPException(409, "Location sharing is turned off")
    p = max(body.points, key=lambda x: x.ts or now())
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_location": {"lat": p.lat, "lng": p.lng, "ts": p.ts or now()}}})
    return {"ok": True}


@router.post("/sos")
async def sos(body: SosIn, user: User):
    loc = {"lat": body.lat, "lng": body.lng, "ts": body.ts or now()} if body.lat is not None and body.lng is not None \
        else user.get("last_location")
    upd: dict = {}
    if loc:
        upd["last_location"] = loc
    if body.type == "lost":
        upd["lost_at"] = now()
    if upd:
        await db.users.update_one({"id": user["id"]}, {"$set": upd})
    alert = await emit(body.type, user["id"], await audience(user), {"name": user["name"]}, loc)
    return {"ok": True, "notified": len(alert["recipient_ids"]) - 1}


@router.post("/checkin")
async def checkin(user: User):
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_checkin_at": now(), "missed_alerted": False},
                                                   "$unset": {"lost_at": ""}})
    await emit("checkin_ok", user["id"], await audience(user), {"name": user["name"]}, None)
    return {"ok": True}


# ----------------------------------------------------------------------------- messages
class MessageIn(BaseModel):
    scope: Literal["van", "group"]
    id: str = Field(min_length=8, max_length=80)
    body: str = Field(min_length=1, max_length=500)


async def thread_member_ids(scope: str, scope_id: str, user: dict) -> list[str]:
    if scope == "van":
        v = await get_van(scope_id, user)
        return list(van_audience(v))
    g = await db.groups.find_one({"id": scope_id, "member_ids": user["id"]}, {"_id": 0, "member_ids": 1})
    if not g:
        raise HTTPException(404, "Group not found")
    return list(g["member_ids"])


@router.get("/messages")
async def list_messages(scope: Literal["van", "group"], id: str, user: User):
    await thread_member_ids(scope, id, user)
    rows = await db.messages.find({"scope": scope, "scope_id": id}, {"_id": 0}).sort("created_at", 1).to_list(100)
    return {"messages": rows}


@router.post("/messages", status_code=201)
async def post_message(body: MessageIn, user: User):
    members = await thread_member_ids(body.scope, body.id, user)
    text = body.body.strip()
    if not text:
        raise HTTPException(422, "Write a message first")
    msg = {"id": new_id(), "scope": body.scope, "scope_id": body.id, "sender_id": user["id"],
           "sender_name": user["name"], "body": text, "created_at": now()}
    await db.messages.insert_one(dict(msg))
    others = [m for m in members if m != user["id"]]
    if others:
        try:
            await send_push(others, {"title": user["name"], "message": text[:140], "action_url": "/alerts"})
        except Exception as exc:  # noqa: BLE001
            logger.warning("Message push failed (non-blocking): %s", exc)
    return {k: v for k, v in msg.items() if k != "_id"}


# ----------------------------------------------------------------------------- background jobs
async def run_maintenance_once() -> None:
    """Missed check-ins and the 72-hour location privacy wipe. One pass, no sleep."""
    if db is None:
        return
    t = now()
    async for u in db.users.find({"checkin_interval_min": {"$gt": 0}, "missed_alerted": {"$ne": True}}, {"_id": 0}):
        last = u.get("last_checkin_at") or u.get("created_at") or t
        if last + timedelta(minutes=u["checkin_interval_min"]) < t:
            await db.users.update_one({"id": u["id"]}, {"$set": {"missed_alerted": True}})
            await emit("checkin_missed", u["id"], await audience(u), {"name": u["name"]}, u.get("last_location"))
    cutoff = t - LOCATION_RETENTION
    await db.vans.update_many({"trip_active": False, "trip_ended_at": {"$lt": cutoff}, "last_location": {"$ne": None}},
                              {"$set": {"last_location": None}})
    await db.users.update_many({"last_location.ts": {"$lt": cutoff}}, {"$unset": {"last_location": ""}})
    await db.alerts.update_many({"created_at": {"$lt": cutoff}, "lat": {"$ne": None}}, {"$set": {"lat": None, "lng": None}})


async def background_loop():
    while True:
        try:
            await run_maintenance_once()
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            logger.error("background_loop: %s", exc)
        await asyncio.sleep(60)


def startup_storage():
    try:
        init_storage()
    except Exception as exc:  # noqa: BLE001
        logger.error("Object storage init failed: %s", exc)
