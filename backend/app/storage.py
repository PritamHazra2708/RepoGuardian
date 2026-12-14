"""Analysis report storage with optional MongoDB and a bounded local fallback."""

import asyncio
import logging
import os
import threading
from collections import OrderedDict

from pymongo import MongoClient
from pymongo.collection import Collection
from pymongo.errors import PyMongoError

MAX_MEMORY_REPORTS = 100
logger = logging.getLogger(__name__)
_memory_reports: OrderedDict[str, dict] = OrderedDict()
_memory_lock = threading.RLock()
_mongo_lock = threading.RLock()
_mongo_client: MongoClient | None = None
_mongo_uri: str | None = None
_mongo_unavailable = False


class StorageUnavailableError(RuntimeError):
    """Configured report storage could not be reached."""


def storage_mode() -> str:
    if not os.getenv("MONGODB_URI"):
        return "memory"
    return "memory_fallback" if _mongo_unavailable else "mongodb"


def _collection() -> Collection | None:
    global _mongo_client, _mongo_uri, _mongo_unavailable
    uri = os.getenv("MONGODB_URI")
    if not uri:
        return None
    with _mongo_lock:
        if _mongo_client is None or _mongo_uri != uri:
            if _mongo_client is not None:
                _mongo_client.close()
            _mongo_client = MongoClient(
                uri,
                appname="RepoGuardian",
                serverSelectionTimeoutMS=3_000,
                connectTimeoutMS=3_000,
                socketTimeoutMS=5_000,
            )
            _mongo_uri = uri
            _mongo_unavailable = False
        if _mongo_unavailable:
            return None
        database = os.getenv("MONGODB_DATABASE", "repoguardian")
        collection_name = os.getenv("MONGODB_ANALYSES_COLLECTION", "analyses")
        return _mongo_client[database][collection_name]


def _save_sync(report: dict) -> None:
    try:
        collection = _collection()
        if collection is None:
            report["storage"] = storage_mode()
            _save_memory(report)
            return
        report["storage"] = storage_mode()
        collection.replace_one(
            {"_id": report["analysis_id"]},
            {"_id": report["analysis_id"], "created_at": report["created_at"], "report": report},
            upsert=True,
        )
    except PyMongoError as exc:
        _mark_mongo_unavailable(exc)
        report["storage"] = storage_mode()
        _save_memory(report)


def _get_sync(analysis_id: str) -> dict | None:
    try:
        collection = _collection()
        if collection is None:
            with _memory_lock:
                return _memory_reports.get(analysis_id)
        document = collection.find_one({"_id": analysis_id}, {"report": 1})
    except PyMongoError as exc:
        _mark_mongo_unavailable(exc)
        with _memory_lock:
            return _memory_reports.get(analysis_id)
    return document.get("report") if document else None


def _list_sync(limit: int) -> list[dict]:
    try:
        collection = _collection()
        if collection is None:
            with _memory_lock:
                return list(reversed(list(_memory_reports.values())[-limit:]))
        documents = collection.find({}, {"report": 1}).sort("created_at", -1).limit(limit)
        return [document["report"] for document in documents]
    except PyMongoError as exc:
        _mark_mongo_unavailable(exc)
        with _memory_lock:
            return list(reversed(list(_memory_reports.values())[-limit:]))


def _save_memory(report: dict) -> None:
    analysis_id = report["analysis_id"]
    with _memory_lock:
        _memory_reports[analysis_id] = report
        _memory_reports.move_to_end(analysis_id)
        while len(_memory_reports) > MAX_MEMORY_REPORTS:
            _memory_reports.popitem(last=False)


def _mark_mongo_unavailable(exc: PyMongoError) -> None:
    global _mongo_unavailable
    _mongo_unavailable = True
    logger.warning(
        "MongoDB is unavailable (%s); using process memory for report history.",
        type(exc).__name__,
    )


async def save_analysis(report: dict) -> None:
    await asyncio.to_thread(_save_sync, report)


async def get_analysis(analysis_id: str) -> dict | None:
    return await asyncio.to_thread(_get_sync, analysis_id)


async def list_analyses(limit: int = 20) -> list[dict]:
    return await asyncio.to_thread(_list_sync, limit)
