# RepoGuardian Backend

FastAPI service for repository inspection, multi-agent engineering analysis, dependency vulnerability checks, bug investigation, and GitHub issue drafts.

## Run locally (Windows PowerShell)

From the `backend` directory:

```powershell
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000/docs` for interactive API documentation.

## Configuration

Set values in `backend/.env`:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Optional. Enables Gemini for the six specialist agents, Lead Engineer, bug investigations, and issue drafts. Without it, local heuristic analysis is used. |
| `GEMINI_MODEL` | Optional. Defaults to `gemini-3.8-flash`. |
| `GITHUB_TOKEN` | Optional. Needed for private repositories and helpful for GitHub API rate limits. Grant read access to repository contents. |
| `MONGODB_URI` | Optional. Enables persistent analysis history. Without it, the latest 100 reports are held in process memory. |
| `MONGODB_DATABASE` | MongoDB database name; defaults to `repoguardian`. |
| `MONGODB_ANALYSES_COLLECTION` | Collection name; defaults to `analyses`. |
| `FRONTEND_ORIGINS` | Comma-separated frontend origins allowed by CORS. |

When `GEMINI_API_KEY` is configured, repository source excerpts are sent to the Gemini API for analysis. Secret-like values and private-key blocks are redacted before those excerpts are sent. Do not put a real key in this example file; keep it in `.env`.

The dependency agent queries OSV.dev for exact npm and Python package versions found in supported manifests/lockfiles. If that service is unavailable, the report marks the vulnerability check as unavailable rather than treating the result as clean.

If MongoDB is configured but cannot be reached, the API switches to a bounded in-memory history (up to 100 reports) for the current process. Those fallback reports are cleared when the backend restarts; after restoring MongoDB connectivity, restart the backend to retry persistent storage.

## API

### Inspect a repository

`POST /api/repositories/inspect`

```json
{"repository_url":"https://github.com/PritamHazra2708/The-Biriyani-Canteen"}
```

Returns repository metadata, the default branch revision, and a flat file/folder tree.

### Run the agents

`POST /api/analyses`

```json
{"repository_url":"https://github.com/PritamHazra2708/The-Biriyani-Canteen"}
```

Runs Architecture, Code Review, Security, Testing, Documentation, and Dependency Analysis agents in parallel, then asks the Lead Engineer to synthesize their findings. The report includes severity, evidence, recommendations, coverage, revision, and prioritized actions. Reports can be listed with `GET /api/analyses?limit=20` or fetched by id with `GET /api/analyses/{analysis_id}`.

Repository source downloads are bounded to a 35 MB archive, 220 text files, and a total of 2 million captured characters. Generated folders and obvious credential files are excluded. Analysis findings are leads for human review, not proof that the repository is safe or defective.

### Investigate a bug

`POST /api/investigations`

```json
{
  "repository_url":"https://github.com/PritamHazra2708/The-Biriyani-Canteen",
  "bug_description":"Orders remain in pending after the admin marks them ready."
}
```

Returns likely files, cause hypotheses, validation steps, and a proposed fix. The backend never applies code changes; proposed fixes require approval.

### Draft a GitHub issue

`POST /api/issues/drafts`

```json
{
  "repository_url":"https://github.com/PritamHazra2708/The-Biriyani-Canteen",
  "issue_type":"bug",
  "description":"Order status does not update in the customer view."
}
```

Returns a title, Markdown body, and GitHub prefilled issue URL. It does not publish or create the issue.

Other routes: `GET /health`, `GET /api/agents`.
