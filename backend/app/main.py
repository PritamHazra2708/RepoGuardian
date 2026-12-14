"""RepoGuardian FastAPI application."""

import os
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .analysis import AGENTS, analyze_repository, draft_issue, investigate_bug
from .github import (
    GitHubRepositoryError,
    RepositoryUrlError,
    inspect_github_repository,
)
from .storage import (
    StorageUnavailableError,
    get_analysis,
    list_analyses,
    save_analysis,
    storage_mode,
)

load_dotenv()

app = FastAPI(
    title="RepoGuardian API",
    description=(
        "AI-assisted repository analysis, dependency risk checks, bug investigation, "
        "and reviewable GitHub issue drafts."
    ),
    version="1.1.0",
)

frontend_origins = [
    origin.strip()
    for origin in os.getenv(
        "FRONTEND_ORIGINS", "http://localhost:5173,http://localhost:3000"
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins,
    # Vite moves to the next port (for example 5174) when its default is busy.
    # Permit local development origins without opening CORS to other hosts.
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$",
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
)


class RepositoryInspectionRequest(BaseModel):
    repository_url: str = Field(min_length=12, max_length=500)


class AnalysisRequest(BaseModel):
    repository_url: str = Field(min_length=12, max_length=500)


class BugInvestigationRequest(BaseModel):
    repository_url: str = Field(min_length=12, max_length=500)
    bug_description: str = Field(min_length=10, max_length=5_000)


class IssueDraftRequest(BaseModel):
    repository_url: str = Field(min_length=12, max_length=500)
    description: str = Field(min_length=10, max_length=5_000)
    title: str | None = Field(default=None, max_length=200)
    issue_type: Literal["bug", "security", "improvement", "engineering task"] = "engineering task"
    finding: dict | None = None


@app.get("/")
async def home():
    return {
        "name": "RepoGuardian API",
        "status": "running",
        "docs": "/docs",
        "available_agents": len(AGENTS),
    }


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "services": {
            "github_token_configured": bool(os.getenv("GITHUB_TOKEN")),
            "gemini": "configured" if os.getenv("GEMINI_API_KEY") else "heuristic_fallback",
            "report_storage": storage_mode(),
        },
    }


@app.get("/api/agents")
async def list_agents():
    return {
        "agents": [
            {**agent, "status": "ready"}
            for agent in AGENTS
        ] + [{
            "id": "lead_engineer",
            "name": "Lead Engineer Agent",
            "focus": "deduplicate findings, assess overall risk, and prioritize engineering actions",
            "status": "ready",
        }],
        "analysis_engine": "Gemini with heuristic fallback" if os.getenv("GEMINI_API_KEY") else "heuristic",
    }


@app.post("/api/repositories/inspect")
async def inspect_repository(request: RepositoryInspectionRequest):
    """Fetch repository metadata and the default branch file/folder structure."""
    try:
        return await inspect_github_repository(request.repository_url)
    except RepositoryUrlError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except GitHubRepositoryError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@app.post("/api/analyses")
async def create_analysis(request: AnalysisRequest):
    """Run the six specialist agents and Lead Engineer, then save the report."""
    try:
        report = await analyze_repository(request.repository_url)
        report["storage"] = storage_mode()
        await save_analysis(report)
        return report
    except RepositoryUrlError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except GitHubRepositoryError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except StorageUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/analyses")
async def get_analysis_history(limit: int = Query(default=20, ge=1, le=100)):
    try:
        reports = await list_analyses(limit)
    except StorageUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"analyses": reports, "count": len(reports), "storage": storage_mode()}


@app.get("/api/analyses/{analysis_id}")
async def get_analysis_by_id(analysis_id: str):
    try:
        report = await get_analysis(analysis_id)
    except StorageUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if report is None:
        raise HTTPException(status_code=404, detail="Analysis report not found.")
    return report


@app.post("/api/investigations")
async def create_bug_investigation(request: BugInvestigationRequest):
    """Trace likely bug locations and return an uncommitted proposed fix."""
    try:
        return await investigate_bug(request.repository_url, request.bug_description)
    except RepositoryUrlError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except GitHubRepositoryError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@app.post("/api/issues/drafts")
async def create_issue_draft(request: IssueDraftRequest):
    """Generate an issue draft; this route never publishes to GitHub."""
    try:
        return await draft_issue(
            repository_url=request.repository_url,
            description=request.description,
            title=request.title,
            finding=request.finding,
            issue_type=request.issue_type,
        )
    except RepositoryUrlError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

