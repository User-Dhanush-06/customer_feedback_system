from __future__ import annotations

import os
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

try:
    from . import db
except ImportError:
    import db

load_dotenv()

GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
ALLOWED_LABELS = {"positive", "neutral", "negative"}


@lru_cache(maxsize=1)
def get_genai_client() -> genai.Client:
    if not os.getenv("GEMINI_API_KEY"):
        raise RuntimeError("GEMINI_API_KEY is not configured in .env")
    return genai.Client()


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="Customer Feedback API", version="0.2.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class Review(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class Analysis(BaseModel):
    label: str
    score: int
    theme: str


class FeedbackCreate(BaseModel):
    customer_name: str = Field(default="Anonymous", max_length=80)
    rating: int = Field(ge=1, le=5)
    message: str = Field(min_length=1, max_length=2000)


class FeedbackResponse(BaseModel):
    id: int
    customer_name: str
    rating: int
    message: str
    sentiment_label: str | None = None
    sentiment_score: int | None = None
    theme: str | None = None
    created_at: str
    analysis_error: str | None = None


class StatsResponse(BaseModel):
    total: int
    avg_rating: float
    avg_sentiment_score: float | None = None
    positive: int
    neutral: int
    negative: int
    unanalyzed: int


def analyze_text(text: str) -> Analysis:
    prompt = (
        "Analyze the following customer review and return:\n"
        "- label: exactly one of 'positive', 'neutral', or 'negative'\n"
        "- score: an integer sentiment score from 1 (very negative) to 10 (very positive)\n"
        "- theme: a concise 1 to 3 word topic summarizing the review\n\n"
        f"Review: {text}"
    )
    response = get_genai_client().models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=Analysis,
        ),
    )

    parsed = response.parsed
    if parsed is None:
        raise RuntimeError("Model returned an empty analysis response.")

    raw_label = str(parsed.label).strip().lower()
    if raw_label not in ALLOWED_LABELS:
        raw_label = "neutral"

    clamped_score = max(1, min(10, int(parsed.score)))
    clean_theme = str(parsed.theme).strip() or "General"
    return Analysis(label=raw_label, score=clamped_score, theme=clean_theme)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "database": str(db.DB_PATH),
        "ai_configured": bool(os.getenv("GEMINI_API_KEY")),
        "model": GEMINI_MODEL,
    }


@app.post("/analyze", response_model=Analysis)
def analyze(review: Review):
    text = review.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Review text cannot be empty.")

    try:
        return analyze_text(text)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI analysis failed: {exc}") from exc


@app.get("/api/stats", response_model=StatsResponse)
def get_stats():
    return db.get_stats()


@app.get("/api/feedback", response_model=list[FeedbackResponse])
def list_feedback(
    sentiment: Literal["all", "positive", "neutral", "negative", "unanalyzed"] = Query(default="all"),
    q: str = Query(default="", max_length=120),
):
    return db.list_feedback(sentiment=sentiment, query=q.strip() or None)


@app.post("/api/feedback", response_model=FeedbackResponse, status_code=status.HTTP_201_CREATED)
def submit_feedback(payload: FeedbackCreate):
    message = payload.message.strip()
    if not message:
        raise HTTPException(status_code=400, detail="Feedback message cannot be empty.")

    customer_name = payload.customer_name.strip() or "Anonymous"
    sentiment_label: str | None = None
    sentiment_score: int | None = None
    theme: str | None = None
    analysis_error: str | None = None

    try:
        analysis = analyze_text(message)
        sentiment_label = analysis.label
        sentiment_score = analysis.score
        theme = analysis.theme
    except Exception as exc:
        analysis_error = f"Saved locally; AI analysis unavailable ({exc})."

    record = db.create_feedback(
        customer_name=customer_name,
        rating=payload.rating,
        message=message,
        sentiment_label=sentiment_label,
        sentiment_score=sentiment_score,
        theme=theme,
    )
    record["analysis_error"] = analysis_error
    return record


@app.post("/api/feedback/{feedback_id}/analyze", response_model=FeedbackResponse)
def retry_analysis(feedback_id: int):
    existing = db.get_feedback(feedback_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Feedback entry not found.")

    try:
        analysis = analyze_text(existing["message"])
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI analysis failed: {exc}") from exc

    updated = db.update_feedback_analysis(
        feedback_id=feedback_id,
        sentiment_label=analysis.label,
        sentiment_score=analysis.score,
        theme=analysis.theme,
    )
    return updated


@app.delete("/api/feedback/{feedback_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_feedback(feedback_id: int):
    if not db.delete_feedback(feedback_id):
        raise HTTPException(status_code=404, detail="Feedback entry not found.")
