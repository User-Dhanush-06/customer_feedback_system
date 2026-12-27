# Customer Feedback System

A simple, fast, full-stack customer feedback app built with **React (Vite)**, **FastAPI**, **SQLite3**, and **Google Gemini** for automatic sentiment analysis.

Submit customer reviews with a 1–5 star rating, store them locally in SQLite, automatically tag each review with a sentiment label (`positive`, `neutral`, `negative`), a score (`1–10`), and a short theme, and search/filter everything from a clean web UI.

---

## Features

- **Customer feedback form:** Interactive 1–5 star rating picker, optional customer name (defaults to `Anonymous`), message validation, and character counter.
- **Automatic AI sentiment analysis:** Uses Gemini (`gemini-3.5-flash`) with structured JSON output to extract sentiment label, score (`1–10`), and topic theme.
- **Offline / fallback persistence:** Feedback is **still saved locally to SQLite** if `GEMINI_API_KEY` is missing or the AI call fails, with a one-click **Retry AI** button to analyze later.
- **Live summary dashboard:** Total reviews, average star rating, average AI sentiment score, and sentiment distribution bar.
- **Browse & manage:** Debounced search (by name, message, or theme), sentiment filter tabs with counts, and inline two-step delete confirmation.
- **Zero-config local database:** `feedback.db` is created automatically on backend startup using Python's built-in `sqlite3` module (WAL mode enabled).

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite 6, plain CSS |
| Backend | FastAPI, Pydantic v2, Uvicorn |
| Database | SQLite3 (Python stdlib) |
| AI Analysis | Google GenAI SDK (`google-genai`), `gemini-3.5-flash` |
| Python Tooling | `uv` / Python `>=3.15` |

---

## Project Structure

```text
.
├── api.py              # FastAPI app: CORS, Gemini analysis, feedback CRUD & stats API
├── db.py               # SQLite3 schema, connection helper, CRUD queries, optional --seed CLI
├── main.py             # Minimal starter script
├── pyproject.toml      # Python dependencies
├── uv.lock             # Locked Python dependency versions
├── .python-version     # Python version hint (3.15)
├── .gitignore          # Ignores .venv, .env, *.db*, node_modules, dist
├── README.md           # Project documentation
└── frontend/
    ├── index.html      # App HTML entry
    ├── package.json    # Frontend scripts and dependencies
    ├── vite.config.js  # Vite config with /api and /analyze proxy to port 8000
    └── src/
        ├── main.jsx    # React root mount
        ├── api.js      # Fetch client for backend endpoints
        ├── App.jsx     # Main feedback UI (stats, form, search/filter feed)
        └── index.css   # Styling and responsive layout
```

*(Running the app creates `feedback.db` in this directory; it is git-ignored.)*

---

## Prerequisites

- **Python** `>= 3.15` (and optionally [`uv`](https://docs.astral.sh/uv/))
- **Node.js** `>= 18` and **npm**
- *(Optional)* A **Google Gemini API key** for automatic sentiment analysis

---

## Setup & Installation

### 1. Clone the repository

```bash
git clone https://github.com/User-Dhanush-06/customer_feedback_system.git
cd customer_feedback_system
```

### 2. Install backend dependencies

Using `uv` (recommended):

```bash
uv sync
```

Or with a standard virtual environment and `pip`:

```bash
python -m venv .venv
# Windows (PowerShell):
.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate
pip install "fastapi[standard]>=0.136.3" "google-genai>=2.8.0" "pydantic>=2.13.4" "python-dotenv>=1.2.2"
```

### 3. Configure environment variables

Create a `.env` file in the repository root (or a parent directory):

```env
GEMINI_API_KEY=your_gemini_api_key_here
```

Optional environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(none)* | API key for Gemini sentiment analysis. If omitted, reviews still save locally without AI tags. |
| `GEMINI_MODEL` | `gemini-3.5-flash` | Gemini model used for analysis. |
| `FEEDBACK_DB_PATH` | `./feedback.db` | Custom path for the local SQLite database file. |
| `VITE_API_BASE_URL` | `""` *(uses Vite proxy)* | Override backend base URL in `frontend/`. |

### 4. Initialize the local SQLite database *(optional)*

The backend automatically initializes `feedback.db` on startup. To initialize it manually or insert 3 sample reviews (only when the table is empty):

```bash
# Windows:
.venv\Scripts\python.exe db.py
.venv\Scripts\python.exe db.py --seed

# macOS / Linux:
# .venv/bin/python db.py --seed
```

### 5. Install frontend dependencies

```bash
cd frontend
npm install
cd ..
```

---

## Running the App

Open two terminals in the repository root.

### Terminal 1 — FastAPI backend

```powershell
# Windows (PowerShell):
.venv\Scripts\uvicorn.exe api:app --reload --host 127.0.0.1 --port 8000
```

```bash
# macOS / Linux (or via uv):
uv run uvicorn api:app --reload --host 127.0.0.1 --port 8000
```

- API base URL: `http://127.0.0.1:8000`
- Interactive Swagger docs: `http://127.0.0.1:8000/docs`

### Terminal 2 — React frontend

```bash
cd frontend
npm run dev
```

- Open `http://localhost:5173` in your browser.
- Vite automatically proxies `/api` and `/analyze` requests to `http://127.0.0.1:8000`.

### Production build (frontend)

```bash
cd frontend
npm run build
npm run preview
```

---

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns server status, database path, configured model, and whether `GEMINI_API_KEY` is set. |
| `GET` | `/api/stats` | Returns `total`, `avg_rating`, `avg_sentiment_score`, `positive`, `neutral`, `negative`, and `unanalyzed`. |
| `GET` | `/api/feedback` | Lists reviews newest first. Supports `?sentiment=all\|positive\|neutral\|negative\|unanalyzed` and `?q=<search>`. |
| `POST` | `/api/feedback` | Saves a review (`{ customer_name?, rating, message }`) to SQLite and attempts Gemini analysis. |
| `POST` | `/api/feedback/{id}/analyze` | Retries Gemini sentiment analysis for an existing review. |
| `DELETE` | `/api/feedback/{id}` | Deletes a review by ID (`204 No Content`). |
| `POST` | `/analyze` | Standalone sentiment analysis endpoint (`{ text }` → `{ label, score, theme }`). |

### Example Request

```bash
curl -X POST http://127.0.0.1:8000/api/feedback \
  -H "Content-Type: application/json" \
  -d '{"customer_name":"Aarav Mehta","rating":5,"message":"Fast delivery and great quality!"}'
```

---

## Database Schema

```sql
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL DEFAULT 'Anonymous',
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    message TEXT NOT NULL,
    sentiment_label TEXT CHECK (sentiment_label IN ('positive', 'neutral', 'negative') OR sentiment_label IS NULL),
    sentiment_score INTEGER CHECK ((sentiment_score BETWEEN 1 AND 10) OR sentiment_score IS NULL),
    theme TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
```

To reset all stored feedback, stop the backend and delete `feedback.db` (plus `feedback.db-wal` / `feedback.db-shm` if present), then restart the backend.

---

## Troubleshooting

- **Status pill shows `SQLite Ready · No API Key`:** Add `GEMINI_API_KEY` to `.env` and restart the backend. Previously saved entries can then be analyzed using the **Retry AI** button.
- **Status pill shows `Backend offline`:** Make sure FastAPI is running on `http://127.0.0.1:8000`.
- **Database stays out of Git:** Local SQLite files (`*.db`, `*.db-wal`, `*.db-shm`) and `.env` are ignored in `.gitignore`.
