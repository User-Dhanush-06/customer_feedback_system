"""Lightweight local SQLite3 database layer for the customer feedback app."""

from __future__ import annotations

import argparse
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "feedback.db"
DB_PATH = Path(os.getenv("FEEDBACK_DB_PATH", str(DEFAULT_DB_PATH)))

SCHEMA_SQL = """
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

CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_sentiment ON feedback (sentiment_label);
"""

SAMPLE_ENTRIES = [
    (
        "Aarav Mehta",
        5,
        "Checkout was super smooth and my order arrived a day earlier than expected. Great packaging too!",
        "positive",
        9,
        "Delivery & Checkout",
    ),
    (
        "Priya Nair",
        3,
        "The product works fine for the price, though the setup instructions could be much clearer.",
        "neutral",
        6,
        "Documentation",
    ),
    (
        "Rohan Verma",
        2,
        "Support took almost two days to reply to my refund question, which was pretty frustrating.",
        "negative",
        3,
        "Customer Support",
    ),
]


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    target = Path(db_path) if db_path is not None else DB_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(target, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    return conn


@contextmanager
def connect_db(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path | None = None) -> Path:
    target = Path(db_path) if db_path is not None else DB_PATH
    with connect_db(target) as conn:
        conn.executescript(SCHEMA_SQL)
    return target


def seed_db(db_path: Path | None = None) -> int:
    target = init_db(db_path)
    with connect_db(target) as conn:
        count = conn.execute("SELECT COUNT(*) FROM feedback").fetchone()[0]
        if count > 0:
            return 0
        conn.executemany(
            """
            INSERT INTO feedback (customer_name, rating, message, sentiment_label, sentiment_score, theme)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            SAMPLE_ENTRIES,
        )
        return len(SAMPLE_ENTRIES)


def create_feedback(
    customer_name: str,
    rating: int,
    message: str,
    sentiment_label: str | None = None,
    sentiment_score: int | None = None,
    theme: str | None = None,
    db_path: Path | None = None,
) -> dict[str, Any]:
    with connect_db(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO feedback (customer_name, rating, message, sentiment_label, sentiment_score, theme)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (customer_name, rating, message, sentiment_label, sentiment_score, theme),
        )
        row_id = cursor.lastrowid
        row = conn.execute("SELECT * FROM feedback WHERE id = ?", (row_id,)).fetchone()
        return dict(row)


def update_feedback_analysis(
    feedback_id: int,
    sentiment_label: str,
    sentiment_score: int,
    theme: str,
    db_path: Path | None = None,
) -> dict[str, Any] | None:
    with connect_db(db_path) as conn:
        cursor = conn.execute(
            """
            UPDATE feedback
            SET sentiment_label = ?, sentiment_score = ?, theme = ?
            WHERE id = ?
            """,
            (sentiment_label, sentiment_score, theme, feedback_id),
        )
        if cursor.rowcount == 0:
            return None
        row = conn.execute("SELECT * FROM feedback WHERE id = ?", (feedback_id,)).fetchone()
        return dict(row)


def list_feedback(
    sentiment: str | None = None,
    query: str | None = None,
    db_path: Path | None = None,
) -> list[dict[str, Any]]:
    sql = "SELECT * FROM feedback"
    conditions: list[str] = []
    params: list[Any] = []

    if sentiment and sentiment != "all":
        if sentiment == "unanalyzed":
            conditions.append("sentiment_label IS NULL")
        else:
            conditions.append("sentiment_label = ?")
            params.append(sentiment)

    if query:
        like_term = f"%{query}%"
        conditions.append("(customer_name LIKE ? OR message LIKE ? OR COALESCE(theme, '') LIKE ?)")
        params.extend([like_term, like_term, like_term])

    if conditions:
        sql += " WHERE " + " AND ".join(conditions)

    sql += " ORDER BY created_at DESC, id DESC"

    with connect_db(db_path) as conn:
        rows = conn.execute(sql, params).fetchall()
        return [dict(row) for row in rows]


def get_feedback(feedback_id: int, db_path: Path | None = None) -> dict[str, Any] | None:
    with connect_db(db_path) as conn:
        row = conn.execute("SELECT * FROM feedback WHERE id = ?", (feedback_id,)).fetchone()
        return dict(row) if row else None


def delete_feedback(feedback_id: int, db_path: Path | None = None) -> bool:
    with connect_db(db_path) as conn:
        cursor = conn.execute("DELETE FROM feedback WHERE id = ?", (feedback_id,))
        return cursor.rowcount > 0


def get_stats(db_path: Path | None = None) -> dict[str, Any]:
    with connect_db(db_path) as conn:
        row = conn.execute(
            """
            SELECT
                COUNT(*) AS total,
                ROUND(AVG(rating), 1) AS avg_rating,
                ROUND(AVG(sentiment_score), 1) AS avg_sentiment_score,
                SUM(CASE WHEN sentiment_label = 'positive' THEN 1 ELSE 0 END) AS positive,
                SUM(CASE WHEN sentiment_label = 'neutral' THEN 1 ELSE 0 END) AS neutral,
                SUM(CASE WHEN sentiment_label = 'negative' THEN 1 ELSE 0 END) AS negative,
                SUM(CASE WHEN sentiment_label IS NULL THEN 1 ELSE 0 END) AS unanalyzed
            FROM feedback
            """
        ).fetchone()
        return {
            "total": row["total"] or 0,
            "avg_rating": row["avg_rating"] or 0.0,
            "avg_sentiment_score": row["avg_sentiment_score"],
            "positive": row["positive"] or 0,
            "neutral": row["neutral"] or 0,
            "negative": row["negative"] or 0,
            "unanalyzed": row["unanalyzed"] or 0,
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="Initialize the local SQLite feedback database.")
    parser.add_argument(
        "--seed",
        action="store_true",
        help="Insert 3 sample feedback entries if the table is empty.",
    )
    args = parser.parse_args()

    target = init_db()
    with connect_db(target) as conn:
        before = conn.execute("SELECT COUNT(*) FROM feedback").fetchone()[0]

    inserted = seed_db(target) if args.seed else 0
    print(f"Database ready at: {target}")
    print(f"Existing rows: {before} | Seeded rows: {inserted}")


if __name__ == "__main__":
    main()
