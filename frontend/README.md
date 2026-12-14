# RepoGuardian Frontend

React + Vite dashboard for the RepoGuardian FastAPI service.

## Start

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`). Start the backend separately from `../backend` with `uvicorn app.main:app --reload`.

If the API is not at `http://127.0.0.1:8000`, copy `.env.example` to `.env`, set `VITE_API_BASE_URL`, and restart Vite.
