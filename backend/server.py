import asyncio
from contextlib import suppress
from fastapi import FastAPI, APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel
import os
import sys
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List
import uuid
from datetime import datetime, timezone


ROOT_DIR = Path(__file__).resolve().parent
load_dotenv(ROOT_DIR / '.env')

# Vercel loads this file as backend.server, so the backend folder is not on sys.path.
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from arfa import (  # noqa: E402
    ARFA_INDEXES,
    background_loop,
    router as arfa_router,
    run_maintenance_once,
    startup_storage,
)

# MongoDB connection. Missing settings must not crash the process, or Vercel cannot serve the web app.
mongo_url = (os.environ.get("MONGO_URL") or os.environ.get("MONGODB_URI") or "").strip()
client = AsyncIOMotorClient(mongo_url) if mongo_url else None
db = client[os.environ.get("DB_NAME", "arfa_safety")] if client is not None else None

# One entry per collection: every field a route filters, sorts or dedupes on. Add the index in the same edit as the query.
INDEXES: dict[str, list[IndexModel]] = {
    "status_checks": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("timestamp", DESCENDING)], name="timestamp_desc"),
    ],
}


INDEXES.update(ARFA_INDEXES)


async def ensure_indexes() -> None:
    if db is None:
        return
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)

# Create the main app without a prefix
app = FastAPI()

# Probe endpoint for the deployer and pod health checks: root-level (not /api), no DB call.
@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok" if client is not None else "unconfigured"}

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# Define Models
class StatusCheck(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class StatusCheckCreate(BaseModel):
    client_name: str

# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "Hello World"}

@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(input: StatusCheckCreate):
    status_dict = input.dict()
    status_obj = StatusCheck(**status_dict)
    _ = await db.status_checks.insert_one(status_obj.dict())
    return status_obj

@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks(limit: int = Query(20, ge=1, le=100)):
    status_checks = await db.status_checks.find({}, {"_id": 0}).sort("timestamp", -1).limit(limit).to_list(limit)
    return [StatusCheck(**status_check) for status_check in status_checks]

# Include the router in the main app
app.include_router(api_router)
app.include_router(arfa_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.middleware("http")
async def require_database(request: Request, call_next):
    if client is None and (request.url.path == "/api" or request.url.path.startswith("/api/")):
        return JSONResponse(
            status_code=503,
            content={"detail": "Database is not configured. Set MONGODB_URI or MONGO_URL, DB_NAME, and JWT_SECRET."},
        )
    return await call_next(request)

# Vercel Cron calls this with GET. Locally the in-process loop covers the same work.
@app.get("/api/cron/maintenance", include_in_schema=False)
async def cron_maintenance(request: Request):
    secret = os.environ.get("CRON_SECRET", "")
    if secret and request.headers.get("authorization") != f"Bearer {secret}":
        raise HTTPException(401, "Unauthorized")
    await run_maintenance_once()
    return {"ok": True}

@app.on_event("startup")
async def start_index_build():
    app.state.index_task = asyncio.create_task(ensure_indexes()) if db is not None else None
    # A while-loop cannot live inside a Vercel function. Cron hits /api/cron/maintenance instead.
    app.state.arfa_task = None if os.environ.get("VERCEL") or db is None else asyncio.create_task(background_loop())
    if client is not None:
        await asyncio.to_thread(startup_storage)

@app.on_event("shutdown")
async def shutdown_db_client():
    if app.state.arfa_task is not None:
        app.state.arfa_task.cancel()
    if app.state.index_task is not None:
        app.state.index_task.cancel()  # stop a build still running before its client closes
        with suppress(asyncio.CancelledError):
            await app.state.index_task
    if client is not None:
        client.close()

# Expo web export. Registered after API routes so /api keeps priority.
_WEB_DIST = ROOT_DIR.parent / "frontend" / "dist"
if not _WEB_DIST.is_dir() and (ROOT_DIR.parent / "public").is_dir():
    _WEB_DIST = ROOT_DIR.parent / "public"
if hasattr(app, "frontend") and _WEB_DIST.is_dir():
    app.frontend("/", directory=str(_WEB_DIST), fallback="index.html")
elif _WEB_DIST.is_dir():
    @app.get("/{full_path:path}", include_in_schema=False)
    async def web_app(full_path: str):
        root = _WEB_DIST.resolve()
        candidate = (root / full_path).resolve() if full_path else root
        if not str(candidate).startswith(str(root)):
            raise HTTPException(404)
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        index = root / "index.html"
        if index.is_file():
            return FileResponse(index)
        raise HTTPException(404)
