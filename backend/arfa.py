"""Arfa Safety App API: auth, school-van tracking, pilgrim groups, alerts, SOS, files, push."""
import asyncio
import hashlib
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
from bson.binary import Binary
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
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

Role = Literal["parent", "driver", "pilgrim", "child"]
MANAGED = "A family admin manages this phone. You cannot change these settings."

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
        IndexModel([("device_code", ASCENDING)], name="device_code", unique=True, sparse=True),
        IndexModel([("device_user_id", ASCENDING)], name="device_user"),
    ],
    "families": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("owner_id", ASCENDING)], name="owner"),
        IndexModel([("member_ids", ASCENDING)], name="members"),
        IndexModel([("join_code", ASCENDING)], name="join_code", unique=True),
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
    "push_tokens": [
        IndexModel([("user_id", ASCENDING)], name="user"),
        IndexModel([("token", ASCENDING)], name="token", unique=True),
    ],
    "messages": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("scope", ASCENDING), ("scope_id", ASCENDING), ("created_at", ASCENDING)], name="thread"),
    ],
    "payments": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("user_id", ASCENDING), ("status", ASCENDING)], name="user_status"),
        IndexModel([("code", ASCENDING), ("status", ASCENDING)], name="code_status"),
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
BUSINESS_PHONE = re.sub(r"\D", "", os.environ.get("BUSINESS_PHONE", "03111512125")) or "03111512125"
NOTIFY_CODE = os.environ.get("NOTIFY_CODE", "2125").strip()
if not re.fullmatch(r"\d{4}", NOTIFY_CODE):
    NOTIFY_CODE = "2125"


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
        "location_requested": bool(u.get("location_requested_at")),
        "tracking_paused": bool(u.get("tracking_paused_at")),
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


def refuse_managed(user: dict):
    if user.get("role") == "child":
        raise HTTPException(403, MANAGED)


@router.post("/auth/register", status_code=201)
async def register(body: RegisterIn):
    if body.role not in ("parent", "driver"):
        raise HTTPException(422, "Choose Parent or Driver. Umrah is a service inside the app.")
    if not body.consent:
        raise HTTPException(422, "Consent is required to create an account")
    email = str(body.email).lower()
    if await db.users.find_one({"email": email}, {"_id": 1}):
        raise HTTPException(409, "Email already registered")
    phone = normalize_phone(body.phone)
    if phone and await db.children.find_one({"phone": phone}, {"_id": 1}):
        raise HTTPException(403, "This phone is managed by a family admin and cannot be registered as its own account")
    user = {
        "id": new_id(), "email": email, "name": body.name.strip(), "role": body.role,
        "phone": phone, "password_hash": password_hash.hash(body.password),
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


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6)
    password: str = Field(min_length=8, max_length=128)


def _reset_hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def mail_from() -> str:
    explicit = os.environ.get("EMAIL_FROM", "").strip()
    if explicit:
        return explicit
    domain = os.environ.get("RESEND_EMAIL_DOMAIN", "").strip()
    if domain:
        return f"Arfa Safety <noreply@{domain}>"
    return ""


def mail_configured() -> bool:
    if os.environ.get("RESEND_API_KEY", "").strip() and mail_from():
        return True
    return bool(os.environ.get("SMTP_HOST", "").strip() and os.environ.get("SMTP_USER", "").strip() and os.environ.get("SMTP_PASSWORD", "").strip())


def _smtp_send(to: str, subject: str, text: str) -> None:
    import smtplib
    from email.message import EmailMessage

    msg = EmailMessage()
    msg["From"] = mail_from() or os.environ["SMTP_USER"]
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    with smtplib.SMTP(os.environ["SMTP_HOST"], int(os.environ.get("SMTP_PORT", "587")), timeout=10) as smtp:
        smtp.starttls()
        smtp.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        smtp.send_message(msg)


async def send_mail(to: str, subject: str, text: str) -> bool:
    """Send one message from the domain. The body is never written to the log."""
    api_key = os.environ.get("RESEND_API_KEY", "").strip()
    sender = mail_from()
    try:
        if api_key and sender:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {api_key}", "User-Agent": "arfa-safety"},
                    json={"from": sender, "to": [to], "subject": subject, "text": text},
                )
            if resp.status_code >= 400:
                logger.warning("Email not delivered (%s)", resp.status_code)
                return False
            return True
        if os.environ.get("SMTP_HOST", "").strip():
            await asyncio.to_thread(_smtp_send, to, subject, text)
            return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Email failed (%s)", type(exc).__name__)
    return False


async def send_reset_email(to: str, code: str) -> bool:
    """Email the reset code. The code is never written to the log."""
    return await send_mail(to, "Arfa Safety password code", f"Your Arfa Safety password code is {code}. It expires in 20 minutes.")


@router.post("/auth/forgot")
async def forgot_password(body: ForgotIn):
    """Always answers the same way. A code is stored only for a real account, and emailed when a mail service is connected."""
    email = str(body.email).strip().lower()
    ready = mail_configured()
    user = await db.users.find_one({"email": email}, {"_id": 0, "id": 1, "role": 1}) if ready else None
    if ready and user and user.get("role") != "child":
        recent = await db.password_resets.find_one({"email": email}, {"_id": 0, "sent_at": 1})
        if not recent or recent.get("sent_at", now()) < now() - timedelta(minutes=1):
            code = f"{secrets.randbelow(1000000):06d}"
            await db.password_resets.delete_many({"email": email})
            await db.password_resets.insert_one({
                "email": email, "code_hash": _reset_hash(code), "until": now() + timedelta(minutes=20), "sent_at": now(),
            })
            await send_reset_email(email, code)
    return {"ok": True, "channel": "email" if ready else "none"}


@router.post("/auth/reset")
async def reset_password(body: ResetIn):
    email = str(body.email).strip().lower()
    row = await db.password_resets.find_one({"email": email}, {"_id": 0})
    if not row or row.get("until", now()) < now() or row.get("code_hash") != _reset_hash(body.code.strip()):
        raise HTTPException(400, "That code is not valid or it has expired")
    user = await db.users.find_one({"email": email}, {"_id": 0})
    if not user or user.get("role") == "child":
        raise HTTPException(400, "That code is not valid or it has expired")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": password_hash.hash(body.password)}})
    await db.password_resets.delete_many({"email": email})
    await db.login_attempts.update_one({"email": email}, {"$set": {"count": 0, "until": None}}, upsert=True)
    return {"ok": True}


class ChildAuth(BaseModel):
    code: str = Field(min_length=4, max_length=12)
    password: str = Field(min_length=8, max_length=128)


@router.post("/auth/child")
async def child_login(body: ChildAuth):
    """A child's phone signs in with the code and password a family admin set. It cannot change settings."""
    code = body.code.strip().upper()
    key = f"child:{code}"
    att = await db.login_attempts.find_one({"email": key}, {"_id": 0})
    if att and att.get("until") and att["until"] > now():
        raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
    child = await db.children.find_one({"device_code": code}, {"_id": 0})
    user = await db.users.find_one({"id": child.get("device_user_id")}, {"_id": 0}) if child and child.get("device_user_id") else None
    ok = bool(user) and password_hash.verify(body.password, user["password_hash"] if user else DUMMY_HASH)
    if not ok:
        count = (att or {}).get("count", 0) + 1
        upd = {"count": 0, "until": now() + timedelta(minutes=15)} if count >= 5 else {"count": count, "until": None}
        await db.login_attempts.update_one({"email": key}, {"$set": upd}, upsert=True)
        raise HTTPException(401, "Incorrect code or password")
    await db.login_attempts.update_one({"email": key}, {"$set": {"count": 0, "until": None}}, upsert=True)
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
    fam = await db.families.find_one({"owner_id": owner_id}, {"_id": 0, "member_ids": 1})
    adults = {m for m in (fam or {}).get("member_ids", []) if m and m != owner_id}
    return kids + len(viewers | adults), allowed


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
        "whatsapp": True,
        "sms": True,
        "push": True,
        "notify_code": NOTIFY_CODE,
        "pending_payment": await pending_payment(user["id"]),
    }


def extend_pro(user: dict) -> datetime:
    start = user.get("pro_until")
    if isinstance(start, str):
        start = datetime.fromisoformat(start)
    if start is not None and start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    base = start if start and start > now() else now()
    return base + timedelta(days=PRO_DAYS)


async def pending_payment(user_id: str) -> dict | None:
    row = await db.payments.find_one({"user_id": user_id, "status": "pending"}, {"_id": 0, "code": 1, "kind": 1, "amount": 1})
    return row


class PayIn(BaseModel):
    kind: Literal["seat"]


class PayConfirm(BaseModel):
    code: str = Field(min_length=4, max_length=4)


def new_pay_code() -> str:
    for _ in range(12):
        code = f"{secrets.randbelow(9000) + 1000}"
        if code != NOTIFY_CODE:
            return code
    return f"{secrets.randbelow(9000) + 1000}"


@router.post("/billing/jazzcash")
async def start_jazzcash(body: PayIn, user: User):
    """Start a JazzCash transfer for one extra family member. The number is returned only for this payment."""
    refuse_managed(user)
    need_role(user, "parent")
    amount = SEAT_PRICE_PKR
    code = new_pay_code()
    while await db.payments.find_one({"code": code, "status": "pending"}, {"_id": 1}):
        code = new_pay_code()
    await db.payments.update_many({"user_id": user["id"], "status": "pending"}, {"$set": {"status": "replaced"}})
    await db.payments.insert_one({
        "id": new_id(), "user_id": user["id"], "kind": body.kind, "amount": amount, "code": code,
        "number": BUSINESS_PHONE, "status": "pending", "created_at": now(),
    })
    return {"number": BUSINESS_PHONE, "code": code, "amount": amount, "kind": body.kind, "notify_code": NOTIFY_CODE}


@router.post("/billing/jazzcash/confirm")
async def confirm_jazzcash(body: PayConfirm, user: User):
    """The payer enters the 4-digit code from the JazzCash note. That code was shown only for this payment."""
    refuse_managed(user)
    code = body.code.strip()
    row = await db.payments.find_one({"user_id": user["id"], "code": code, "status": "pending"}, {"_id": 0})
    if not row:
        raise HTTPException(404, "No JazzCash payment is waiting for that code")
    if row["kind"] == "plan":
        until = extend_pro(user)
        await db.users.update_one({"id": user["id"]}, {"$set": {"pro_until": until}})
        user["pro_until"] = until
    else:
        need_role(user, "parent")
        extra = int(user.get("extra_seats") or 0) + 1
        await db.users.update_one({"id": user["id"]}, {"$set": {"extra_seats": extra}})
        user["extra_seats"] = extra
    await db.payments.update_one({"id": row["id"]}, {"$set": {"status": "paid", "paid_at": now()}})
    fresh = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    used, allowed = await seat_snapshot(user["id"])
    return {"user": pub(fresh), "seats_used": used, "seats_allowed": allowed, "amount": row["amount"]}


@router.put("/me")
async def update_me(body: ProfileIn, user: User):
    refuse_managed(user)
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
        if body.share_location:
            unset["location_requested_at"] = ""
        else:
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
    refuse_managed(user)
    uid = user["id"]
    owned = [v["id"] async for v in db.vans.find({"owner_id": uid}, {"_id": 0, "id": 1})]
    for child in await db.children.find({"parent_id": uid}, {"_id": 0, "device_user_id": 1}).to_list(100):
        if child.get("device_user_id"):
            await db.push_tokens.delete_many({"user_id": child["device_user_id"]})
            await db.users.delete_one({"id": child["device_user_id"]})
    await db.children.delete_many({"parent_id": uid})
    await db.vans.delete_many({"owner_id": uid})
    if owned:
        await db.children.update_many({"van_id": {"$in": owned}}, {"$set": {"van_id": None}})
    await db.vans.update_many({"driver_id": uid}, {"$set": {"driver_id": None, "trip_active": False}})
    await db.vans.update_many({"viewer_ids": uid}, {"$pull": {"viewer_ids": uid}})
    await db.groups.delete_many({"leader_id": uid})
    await db.groups.update_many({"member_ids": uid}, {"$pull": {"member_ids": uid}})
    await db.families.delete_many({"owner_id": uid})
    await db.families.update_many({"member_ids": uid}, {"$pull": {"member_ids": uid, "admin_ids": uid}})
    await db.alerts.delete_many({"actor_id": uid})
    await db.alerts.update_many({"recipient_ids": uid}, {"$pull": {"recipient_ids": uid}})
    await db.files.update_many({"owner_id": uid}, {"$set": {"deleted": True}, "$unset": {"data": ""}})
    await db.push_tokens.delete_many({"user_id": uid})
    await db.messages.delete_many({"sender_id": uid})
    await db.users.delete_one({"id": uid})
    return {"deleted": True}


# Phone alerts. Tokens are stored here. Delivery uses Expo's push service once a real phone registers.
class RegisterPushBody(BaseModel):
    user_id: str
    platform: str
    device_token: str


@router.post("/register-push", status_code=201)
async def register_push(body: RegisterPushBody, user: User):
    token = body.device_token.strip()
    if not token:
        raise HTTPException(422, "Missing device token")
    await db.push_tokens.update_one(
        {"token": token},
        {"$set": {"user_id": user["id"], "platform": body.platform, "updated_at": now()}},
        upsert=True,
    )
    return {"status": "registered"}


async def send_push(recipients: list[str], data: dict, idempotency_key: str | None = None) -> None:
    rows = await db.push_tokens.find({"user_id": {"$in": recipients}}, {"_id": 0, "token": 1}).to_list(500)
    messages = [{
        "to": row["token"],
        "title": data.get("title") or "Arfa Safety",
        "body": data.get("message") or "",
        "data": {"url": data.get("action_url") or "/alerts"},
    } for row in rows if row.get("token")]
    if not messages:
        return
    async with httpx.AsyncClient(timeout=10.0) as client:
        for i in range(0, len(messages), 100):
            resp = await client.post(
                "https://exp.host/--/api/v2/push/send",
                json=messages[i:i + 100],
                headers={"Accept": "application/json", "Content-Type": "application/json"},
            )
            if resp.status_code >= 400:
                logger.warning("Push not delivered (%s)", resp.status_code)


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
    "phone_closed": ("Phone closed", "{name} closed the app. This alert has the last location."),
    "member_joined": ("Family member joined", "{name} joined your family. Make them an admin if they should change settings."),
    "location_requested": ("Location request", "{name} asked you to share your location. Open the app and turn sharing on."),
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
        if kind in {"sos", "lost", "trip_started", "child_boarded", "child_dropped", "schedule_proposed", "schedule_start", "tracking_stopped", "school_arrived", "home_arrived", "phone_closed", "member_joined", "location_requested"}:
            try:
                await notify_channels(others, f"{title}. {msg.format(**filled)}")
            except Exception as exc:  # noqa: BLE001
                logger.warning("WhatsApp or SMS failed (non-blocking): %s", exc)
    return alert


def signed_notice(text: str) -> str:
    """Messages are signed with the 4-digit id. The business mobile number is never included."""
    body = f"Arfa {NOTIFY_CODE}: {text}"
    for secret in {BUSINESS_PHONE, BUSINESS_PHONE.lstrip("0"), f"92{BUSINESS_PHONE.lstrip('0')}"}:
        if secret:
            body = body.replace(secret, NOTIFY_CODE)
    return body[:1000]


def collect_phones(rows: list[dict], extra_phones: list[str] | None) -> list[str]:
    phones = []
    for row in rows:
        digits = re.sub(r"\D", "", row.get("phone") or "")
        if len(digits) >= 10 and digits not in phones:
            phones.append(digits)
    for raw in extra_phones or []:
        digits = re.sub(r"\D", "", raw or "")
        if len(digits) >= 10 and digits not in phones:
            phones.append(digits)
    return phones


async def notify_channels(user_ids: list[str], text: str, extra_phones: list[str] | None = None) -> None:
    """Send WhatsApp and SMS signed with the 4-digit id. SMS asks the gateway to show that id, not a mobile number."""
    if not user_ids and not extra_phones:
        return
    rows = await db.users.find({"id": {"$in": user_ids}}, {"_id": 0, "phone": 1, "email": 1}).to_list(100) if user_ids else []
    phones = collect_phones(rows, extra_phones)
    emails = []
    for row in rows:
        addr = (row.get("email") or "").strip().lower()
        if "@" in addr and not addr.endswith("@phone.arfasafety.invalid") and addr not in emails:
            emails.append(addr)
    if not phones and not emails:
        return
    body = signed_notice(text)
    if emails and mail_configured():
        for addr in emails:
            await send_mail(addr, "Arfa Safety", body)
    token = os.environ.get("WHATSAPP_TOKEN", "").strip()
    phone_id = os.environ.get("WHATSAPP_PHONE_ID", "").strip()
    sms_url = os.environ.get("SMS_API_URL", "").strip()
    sms_token = os.environ.get("SMS_API_TOKEN", "").strip()
    async with httpx.AsyncClient(timeout=10.0) as client:
        for to in phones:
            if token and phone_id:
                resp = await client.post(
                    f"https://graph.facebook.com/v21.0/{phone_id}/messages",
                    headers={"Authorization": f"Bearer {token}"},
                    json={"messaging_product": "whatsapp", "to": to, "type": "text", "text": {"body": body}},
                )
                if resp.status_code >= 400:
                    logger.warning("WhatsApp not delivered (%s)", resp.status_code)
            if sms_url and sms_token:
                resp = await client.post(
                    sms_url,
                    headers={"Authorization": f"Bearer {sms_token}"},
                    json={"from": NOTIFY_CODE, "sender": NOTIFY_CODE, "to": to, "text": body},
                )
                if resp.status_code >= 400:
                    logger.warning("SMS not delivered (%s)", resp.status_code)
            if not ((token and phone_id) or (sms_url and sms_token)):
                logger.info("Notice ready for %s as %s", to[-4:], NOTIFY_CODE)


async def notify_whatsapp(user_ids: list[str], text: str, extra_phones: list[str] | None = None) -> None:
    await notify_channels(user_ids, text, extra_phones)


async def audience(user: dict) -> set:
    """Everyone allowed to receive this user's safety alerts: their van circle and their pilgrim group."""
    uid = user["id"]
    ids = {uid}
    async for v in db.vans.find({"$or": [{"owner_id": uid}, {"driver_id": uid}, {"viewer_ids": uid}]}, {"_id": 0}):
        ids |= van_audience(v)
    async for g in db.groups.find({"member_ids": uid}, {"_id": 0, "member_ids": 1}):
        ids |= set(g["member_ids"])
    owner = user.get("managed_by") or uid
    async for fam in db.families.find({"$or": [{"member_ids": uid}, {"owner_id": owner}]}, {"_id": 0, "member_ids": 1, "owner_id": 1}):
        ids |= set(fam.get("member_ids") or [])
        if fam.get("owner_id"):
            ids.add(fam["owner_id"])
    if user.get("managed_by"):
        ids.add(user["managed_by"])
    return ids


@router.get("/alerts")
async def list_alerts(user: User):
    rows = await db.alerts.find({"recipient_ids": user["id"]}, {"_id": 0, "recipient_ids": 0}) \
        .sort("created_at", -1).limit(100).to_list(100)
    return {"alerts": rows}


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
    if not rec or not rec.get("data"):
        raise HTTPException(404, "File not found")
    return Response(content=bytes(rec["data"]), media_type=rec.get("content_type") or "image/jpeg",
                    headers={"Cache-Control": "private, max-age=3600"})


# ----------------------------------------------------------------------------- children
class ChildIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    age: Optional[int] = Field(None, ge=0, le=25)
    medical_notes: str = Field("", max_length=500)
    van_id: Optional[str] = None
    phone: str = Field("", max_length=20)


class DeviceIn(BaseModel):
    enabled: bool
    password: str = Field("", max_length=128)
    consent: bool = False


def child_fields(body: ChildIn) -> dict:
    data = body.model_dump()
    data["phone"] = normalize_phone(data.get("phone") or "")
    data["name"] = data["name"].strip()
    return data


async def household(user: dict) -> tuple[str, dict | None, bool]:
    """Whose children this account sees, the family if any, and whether they may change them."""
    if user.get("role") == "child":
        raise HTTPException(403, MANAGED)
    fam = await db.families.find_one({"member_ids": user["id"]}, {"_id": 0})
    if fam:
        return fam["owner_id"], fam, user["id"] in fam.get("admin_ids", [])
    if user.get("role") == "parent":
        return user["id"], None, True
    return user["id"], None, False


async def enrich_child(c: dict, reveal_code: bool) -> dict:
    out = {
        "id": c["id"], "name": c["name"], "age": c.get("age"), "medical_notes": c.get("medical_notes", ""),
        "van_id": c.get("van_id"), "status": c.get("status", "waiting"), "photo_url": file_url(c.get("photo_file_id")),
        "phone": c.get("phone") or "", "track_device": bool(c.get("track_device")), "linked": bool(c.get("device_user_id")),
        "device_code": c.get("device_code") if reveal_code else None, "tracking_paused": False, "last_location": None,
    }
    if c.get("device_user_id"):
        u = await db.users.find_one({"id": c["device_user_id"]}, {"_id": 0, "last_location": 1, "tracking_paused_at": 1})
        if u:
            out["tracking_paused"] = bool(u.get("tracking_paused_at"))
            loc = u.get("last_location") or {}
            if loc.get("lat") is not None:
                ts = loc.get("ts")
                out["last_location"] = {"lat": loc.get("lat"), "lng": loc.get("lng"), "ts": ts.isoformat() if hasattr(ts, "isoformat") else ts}
    return out


async def managed_child(child_id: str, user: dict) -> tuple[dict, str]:
    owner, _fam, admin = await household(user)
    if not admin:
        raise HTTPException(403, "Only a family admin can change this")
    c = await db.children.find_one({"id": child_id, "parent_id": owner}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Child not found")
    return c, owner


async def check_own_van(van_id: str | None, user: dict):
    if van_id and not await db.vans.find_one({"id": van_id, "owner_id": user["id"]}, {"_id": 1}):
        raise HTTPException(403, "You can only assign children to a van you registered")


@router.get("/children")
async def list_children(user: User):
    owner, fam, admin = await household(user)
    rows = await db.children.find({"parent_id": owner}, {"_id": 0}).sort("name", 1).to_list(100) if admin or fam or user.get("role") == "parent" else []
    if user.get("role") != "parent" and not fam:
        rows = []
    used, allowed = await seat_snapshot(owner if fam or user.get("role") == "parent" else user["id"])
    return {"children": [await enrich_child(c, admin) for c in rows], "can_edit": admin,
            "is_owner": (fam["owner_id"] == user["id"]) if fam else user.get("role") == "parent",
            "seats_used": used, "seats_free": FREE_SEATS, "seats_allowed": allowed, "seat_price_pkr": SEAT_PRICE_PKR}


@router.post("/children", status_code=201)
async def add_child(body: ChildIn, user: User):
    owner, _fam, admin = await household(user)
    if not admin:
        raise HTTPException(403, "Only a family admin can add a child")
    await ensure_seat(owner)
    await check_own_van(body.van_id, {"id": owner})
    c = {"id": new_id(), "parent_id": owner, **child_fields(body), "status": "waiting", "created_at": now()}
    await db.children.insert_one(dict(c))
    return await enrich_child(c, True)


@router.put("/children/{child_id}")
async def update_child(child_id: str, body: ChildIn, user: User):
    await managed_child(child_id, user)
    fields = child_fields(body)
    await check_own_van(fields["van_id"], {"id": (await household(user))[0]})
    await db.children.update_one({"id": child_id}, {"$set": fields})
    c = await db.children.find_one({"id": child_id}, {"_id": 0})
    if c.get("device_user_id"):
        await db.users.update_one({"id": c["device_user_id"]}, {"$set": {"name": c["name"], "phone": c.get("phone") or ""}})
    return await enrich_child(c, True)


@router.delete("/children/{child_id}")
async def delete_child(child_id: str, user: User):
    c, _owner = await managed_child(child_id, user)
    if c.get("photo_file_id"):
        await db.files.update_one({"id": c["photo_file_id"]}, {"$set": {"deleted": True}, "$unset": {"data": ""}})
    if c.get("device_user_id"):
        await db.push_tokens.delete_many({"user_id": c["device_user_id"]})
        await db.users.delete_one({"id": c["device_user_id"]})
    await db.children.delete_one({"id": child_id})
    return {"deleted": True}


@router.post("/children/{child_id}/device")
async def set_child_device(child_id: str, body: DeviceIn, user: User):
    """Turn a child's own phone into a tracked device. The child cannot switch it off."""
    c, owner = await managed_child(child_id, user)
    if body.enabled and not c.get("tracking_consent_at") and not body.consent:
        raise HTTPException(422, "A family admin must agree before this phone is tracked")
    if body.enabled:
        agreed = {"tracking_consent_at": now()} if body.consent or not c.get("tracking_consent_at") else {}
        if c.get("device_user_id"):
            upd: dict = {"share_location": True, "name": c["name"], "phone": c.get("phone") or ""}
            if body.password:
                if len(body.password) < 8:
                    raise HTTPException(422, "Password must be at least 8 characters")
                upd["password_hash"] = password_hash.hash(body.password)
            await db.users.update_one({"id": c["device_user_id"]}, {"$set": upd, "$unset": {"tracking_paused_at": ""}})
            await db.children.update_one({"id": child_id}, {"$set": {"track_device": True, **agreed}})
        else:
            if len(body.password) < 8:
                raise HTTPException(422, "Set a password of at least 8 characters for this phone")
            code = new_code()
            uid = new_id()
            device = {
                "id": uid, "email": f"device.{c['id']}@phone.arfasafety.invalid", "name": c["name"], "role": "child",
                "phone": c.get("phone") or "", "password_hash": password_hash.hash(body.password),
                "managed_by": owner, "child_id": c["id"], "share_location": True,
                "emergency_contacts": [], "medical": Medical().model_dump(), "checkin_interval_min": 0,
                "consent_at": now(), "created_at": now(),
            }
            await db.users.insert_one(dict(device))
            await db.children.update_one({"id": child_id}, {"$set": {"track_device": True, "device_code": code, "device_user_id": uid, **agreed}})
    else:
        await db.children.update_one({"id": child_id}, {"$set": {"track_device": False}})
        if c.get("device_user_id"):
            await db.users.update_one({"id": c["device_user_id"]}, {"$set": {"share_location": False}})
    return await enrich_child(await db.children.find_one({"id": child_id}, {"_id": 0}), True)


@router.post("/children/{child_id}/photo")
async def upload_child_photo(child_id: str, user: User, file: UploadFile = File(...)):
    await managed_child(child_id, user)
    ctype = file.content_type or ""
    if not ctype.startswith("image/"):
        raise HTTPException(415, "Please choose an image")
    data = await file.read()
    if len(data) > 4 * 1024 * 1024:
        raise HTTPException(413, "Photo must be smaller than 4 MB")
    current = await db.children.find_one({"id": child_id}, {"_id": 0, "photo_file_id": 1})
    previous = (current or {}).get("photo_file_id")
    if previous:
        await db.files.update_one({"id": previous}, {"$set": {"deleted": True}, "$unset": {"data": ""}})
    fid = new_id()
    await db.files.insert_one({"id": fid, "owner_id": user["id"], "content_type": ctype,
                               "data": Binary(data), "created_at": now()})
    await db.children.update_one({"id": child_id}, {"$set": {"photo_file_id": fid}})
    return await enrich_child(await db.children.find_one({"id": child_id}, {"_id": 0}), True)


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
    refuse_managed(user)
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


# ----------------------------------------------------------------------------- family (household admins)
class FamilyIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class AdminIn(BaseModel):
    admin: bool


def _shared_place(m: dict) -> dict | None:
    loc = m.get("last_location") or {}
    if not m.get("share_location") or loc.get("lat") is None or loc.get("lng") is None:
        return None
    ts = loc.get("ts")
    return {"lat": loc.get("lat"), "lng": loc.get("lng"), "ts": ts.isoformat() if hasattr(ts, "isoformat") else ts}


async def family_view(fam: dict, user: dict) -> dict:
    members = await db.users.find(
        {"id": {"$in": fam["member_ids"]}},
        {"_id": 0, "id": 1, "name": 1, "phone": 1, "role": 1, "share_location": 1, "last_location": 1, "location_requested_at": 1},
    ).to_list(50)
    admin = user["id"] in fam.get("admin_ids", [])
    out = []
    for m in members:
        if m.get("role") == "child":
            continue
        item = {
            "id": m["id"], "name": m["name"], "is_owner": m["id"] == fam["owner_id"],
            "is_admin": m["id"] in fam.get("admin_ids", []),
            "sharing": bool(m.get("share_location")), "requested": bool(m.get("location_requested_at")),
            "location": _shared_place(m),
        }
        if admin:
            item["phone"] = m.get("phone") or ""
        out.append(item)
    out.sort(key=lambda x: (not x["is_owner"], not x["is_admin"], x["name"].lower()))
    return {"id": fam["id"], "name": fam["name"], "join_code": fam["join_code"] if admin else None,
            "is_owner": user["id"] == fam["owner_id"], "is_admin": admin, "members": out}


async def require_family(user: dict, owner_only: bool = False, admin: bool = False) -> dict:
    refuse_managed(user)
    fam = await db.families.find_one({"member_ids": user["id"]}, {"_id": 0})
    if not fam:
        raise HTTPException(404, "You are not in a family")
    if owner_only and fam["owner_id"] != user["id"]:
        raise HTTPException(403, "Only the main admin can do this")
    if admin and user["id"] not in fam.get("admin_ids", []):
        raise HTTPException(403, "Only a family admin can do this")
    return fam


@router.get("/family")
async def get_family(user: User):
    if user.get("role") == "child":
        return {"family": None}
    fam = await db.families.find_one({"member_ids": user["id"]}, {"_id": 0})
    return {"family": await family_view(fam, user) if fam else None}


@router.post("/family", status_code=201)
async def create_family(body: FamilyIn, user: User):
    refuse_managed(user)
    if user.get("role") not in ("parent", "driver"):
        raise HTTPException(403, "Your account type cannot do this")
    if await db.families.find_one({"member_ids": user["id"]}, {"_id": 1}):
        raise HTTPException(409, "Leave your current family first")
    fam = {"id": new_id(), "name": body.name.strip(), "owner_id": user["id"], "admin_ids": [user["id"]],
           "member_ids": [user["id"]], "join_code": new_code(), "created_at": now()}
    await db.families.insert_one(dict(fam))
    return {"family": await family_view(fam, user)}


@router.post("/family/join")
async def join_family(body: CodeIn, user: User):
    refuse_managed(user)
    if await db.families.find_one({"member_ids": user["id"]}, {"_id": 1}):
        raise HTTPException(409, "Leave your current family first")
    if await db.children.count_documents({"parent_id": user["id"]}):
        raise HTTPException(422, "This account already has children. Create your own family instead of joining one.")
    fam = await db.families.find_one({"join_code": body.code.strip().upper()}, {"_id": 0})
    if not fam:
        raise HTTPException(404, "No family found for this code")
    await ensure_seat(fam["owner_id"])
    await db.families.update_one({"id": fam["id"]}, {"$addToSet": {"member_ids": user["id"]}})
    fam = await db.families.find_one({"id": fam["id"]}, {"_id": 0})
    await emit("member_joined", user["id"], {fam["owner_id"]}, {"name": user["name"]})
    return {"family": await family_view(fam, user)}


@router.post("/family/members/{member_id}/location")
async def request_member_location(member_id: str, user: User):
    """Ask an adult in the family to turn sharing on. This does not turn their phone on for them."""
    fam = await require_family(user, admin=True)
    if member_id == user["id"] or member_id not in fam.get("member_ids", []):
        raise HTTPException(404, "That person is not in this family")
    target = await db.users.find_one({"id": member_id}, {"_id": 0, "id": 1, "role": 1})
    if not target or target.get("role") == "child":
        raise HTTPException(404, "That person is not in this family")
    await db.users.update_one({"id": member_id}, {"$set": {"location_requested_at": now()}})
    await emit("location_requested", user["id"], {member_id, user["id"]}, {"name": user["name"]})
    return {"family": await family_view(await require_family(user), user)}


@router.post("/family/leave")
async def leave_family(user: User):
    fam = await require_family(user)
    if fam["owner_id"] == user["id"]:
        await db.families.delete_one({"id": fam["id"]})
    else:
        await db.families.update_one({"id": fam["id"]}, {"$pull": {"member_ids": user["id"], "admin_ids": user["id"]}})
    return {"family": None}


@router.post("/family/members/{member_id}/admin")
async def set_family_admin(member_id: str, body: AdminIn, user: User):
    fam = await require_family(user, owner_only=True)
    if member_id == fam["owner_id"]:
        raise HTTPException(400, "The main admin stays an admin")
    if member_id not in fam["member_ids"]:
        raise HTTPException(404, "Member not found")
    op = "$addToSet" if body.admin else "$pull"
    await db.families.update_one({"id": fam["id"]}, {op: {"admin_ids": member_id}})
    return {"family": await family_view(await db.families.find_one({"id": fam["id"]}, {"_id": 0}), user)}


@router.delete("/family/members/{member_id}")
async def remove_family_member(member_id: str, user: User):
    fam = await require_family(user, admin=True)
    if member_id == fam["owner_id"]:
        raise HTTPException(400, "The main admin cannot be removed")
    if member_id in fam.get("admin_ids", []) and user["id"] != fam["owner_id"]:
        raise HTTPException(403, "Only the main admin can remove another admin")
    await db.families.update_one({"id": fam["id"]}, {"$pull": {"member_ids": member_id, "admin_ids": member_id}})
    return {"family": await family_view(await db.families.find_one({"id": fam["id"]}, {"_id": 0}), user)}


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
    members = await db.users.find({"id": {"$in": g["member_ids"]}}, {"_id": 0, "password_hash": 0}).to_list(500)
    out = []
    for m in members:
        visible = m.get("share_location") or m.get("lost_at")
        show_live = bool(visible)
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
    refuse_managed(user)
    if await db.groups.find_one({"member_ids": user["id"]}, {"_id": 1}):
        raise HTTPException(409, "Leave your current group first")
    g = {"id": new_id(), "name": body.name.strip(), "leader_id": user["id"], "join_code": new_code(),
         "member_ids": [user["id"]], "meeting_points": [], "itinerary": [], "created_at": now()}
    await db.groups.insert_one(dict(g))
    return {"group": await group_view(g, user)}


@router.post("/groups/join")
async def join_group(body: CodeIn, user: User):
    refuse_managed(user)
    if await db.groups.find_one({"member_ids": user["id"]}, {"_id": 1}):
        raise HTTPException(409, "Leave your current group first")
    g = await db.groups.find_one({"join_code": body.code.strip().upper()}, {"_id": 0})
    if not g:
        raise HTTPException(404, "No group found for this code")
    await db.groups.update_one({"id": g["id"]}, {"$addToSet": {"member_ids": user["id"]}})
    return {"group": await group_view(await my_group(user), user)}


@router.post("/groups/leave")
async def leave_group(user: User):
    refuse_managed(user)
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
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_location": {"lat": p.lat, "lng": p.lng, "ts": p.ts or now()}},
                                                   "$unset": {"tracking_paused_at": ""}})
    return {"ok": True}


class AwayIn(BaseModel):
    lat: Optional[float] = Field(None, ge=-90, le=90)
    lng: Optional[float] = Field(None, ge=-180, le=180)


@router.post("/device/away")
async def device_away(body: AwayIn, user: User):
    """The child's phone left the foreground. Tell the family the last place, then stop collecting."""
    if user.get("role") != "child" or not user.get("share_location"):
        return {"ok": True}
    paused = user.get("tracking_paused_at")
    if paused and paused > now() - timedelta(minutes=2):
        return {"ok": True}
    loc = {"lat": body.lat, "lng": body.lng, "ts": now()} if body.lat is not None and body.lng is not None else user.get("last_location")
    upd: dict = {"tracking_paused_at": now()}
    if loc:
        upd["last_location"] = loc
    await db.users.update_one({"id": user["id"]}, {"$set": upd})
    child = await db.children.find_one({"device_user_id": user["id"]}, {"_id": 0, "name": 1})
    await emit("phone_closed", user["id"], await audience(user), {"name": (child or user)["name"]}, loc if isinstance(loc, dict) else None)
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
