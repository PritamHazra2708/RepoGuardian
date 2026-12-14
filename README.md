# RepoGuardian

RepoGuardian reviews a GitHub repository with six engineering agents: Architecture, Code Review, Security, Testing, Documentation, and Dependency Analysis. A Lead Engineer combines their results into a prioritized report.

## Run locally (Windows PowerShell)

Open two terminals from the project folder.

**Terminal 1 — API**

```powershell
cd backend
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

**Terminal 2 — React dashboard**

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Open **http://localhost:5173**. The API and interactive documentation are at **http://127.0.0.1:8000** and **http://127.0.0.1:8000/docs**.

## Dashboard features

- Analyze a public GitHub repository and review its architecture, code quality, security signals, testing gaps, documentation, and dependencies.
- Browse the repository file tree and filter findings by severity or search text.
- Check exact npm and Python package versions against OSV.dev advisories.
- Describe a bug to see relevant files, cause hypotheses, validation steps, and a proposed fix.
- Generate and copy GitHub issue drafts, then review them in GitHub before creating an issue.
- Reopen recent reports and export a report as JSON.

## Configuration and data handling

Backend settings belong in `backend/.env`; see `backend/.env.example` for variable names. Restart the API after changing them. Gemini is used when a key is configured; otherwise the agents use local heuristic analysis. Gemini configuration is not validated until an analysis request is made.

MongoDB stores reports when it is reachable. If MongoDB cannot be reached, the API uses a bounded in-memory history of up to 100 reports for the current process. In-memory reports are cleared when the API restarts. Bug fixes are proposals only, and issue drafts are never published automatically.

For a production bundle, run `npm.cmd run build` from `frontend`.
