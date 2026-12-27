import { useCallback, useEffect, useState } from "react";
import {
  deleteFeedback,
  fetchFeedback,
  fetchHealth,
  fetchStats,
  retryFeedbackAnalysis,
  submitFeedback,
} from "./api";

const RATING_LABELS = {
  1: "Poor",
  2: "Fair",
  3: "Good",
  4: "Very good",
  5: "Excellent",
};

const EMPTY_STATS = {
  total: 0,
  avg_rating: 0,
  avg_sentiment_score: null,
  positive: 0,
  neutral: 0,
  negative: 0,
  unanalyzed: 0,
};

function StarIcon({ filled, size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function getInitials(name) {
  const parts = (name || "A").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters
  const [sentimentFilter, setSentimentFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  // Form
  const [customerName, setCustomerName] = useState("");
  const [rating, setRating] = useState(5);
  const [hoveredRating, setHoveredRating] = useState(0);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formNotice, setFormNotice] = useState(null);

  // Per-item action states
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [retryingId, setRetryingId] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchInput), 180);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadMeta = useCallback(async () => {
    try {
      const [healthData, statsData] = await Promise.all([fetchHealth(), fetchStats()]);
      setHealth(healthData);
      setStats(statsData);
    } catch (err) {
      setHealth({ status: "offline" });
      setError(err.message || "Could not connect to the backend API.");
    }
  }, []);

  const loadFeedback = useCallback(async (sentiment, query) => {
    try {
      const data = await fetchFeedback({ sentiment, query });
      setItems(data);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load feedback.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchFeedback({ sentiment: sentimentFilter, query: debouncedQuery });
        if (!cancelled) {
          setItems(data);
          setError("");
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "Could not load feedback.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sentimentFilter, debouncedQuery]);

  async function refreshAll() {
    await Promise.all([loadMeta(), loadFeedback(sentimentFilter, debouncedQuery)]);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) {
      setFormNotice({ type: "error", text: "Please write a short message before submitting." });
      return;
    }

    setSubmitting(true);
    setFormNotice(null);

    try {
      const created = await submitFeedback({
        customer_name: customerName.trim() || "Anonymous",
        rating,
        message: trimmed,
      });

      setCustomerName("");
      setRating(5);
      setMessage("");

      if (created.analysis_error) {
        setFormNotice({
          type: "warn",
          text: created.analysis_error,
        });
      } else {
        setFormNotice({
          type: "success",
          text: "Feedback saved and analyzed!",
          item: created,
        });
      }

      if (sentimentFilter !== "all" || debouncedQuery) {
        setSentimentFilter("all");
        setSearchInput("");
        setDebouncedQuery("");
        await loadMeta();
      } else {
        await refreshAll();
      }
    } catch (err) {
      setFormNotice({
        type: "error",
        text: err.message || "Failed to save feedback. Make sure the backend is running.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetryAnalysis(id) {
    setRetryingId(id);
    setError("");
    try {
      await retryFeedbackAnalysis(id);
      await refreshAll();
    } catch (err) {
      setError(err.message || "AI analysis retry failed.");
    } finally {
      setRetryingId(null);
    }
  }

  async function handleDelete(id) {
    setDeletingId(id);
    setError("");
    try {
      await deleteFeedback(id);
      setConfirmDeleteId(null);
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not delete feedback.");
    } finally {
      setDeletingId(null);
    }
  }

  const activeStar = hoveredRating || rating;
  const analyzedTotal = stats.positive + stats.neutral + stats.negative;
  const posPct = analyzedTotal ? (stats.positive / analyzedTotal) * 100 : 0;
  const neuPct = analyzedTotal ? (stats.neutral / analyzedTotal) * 100 : 0;
  const negPct = analyzedTotal ? (stats.negative / analyzedTotal) * 100 : 0;

  const statusTone =
    !health || health.status === "offline"
      ? "offline"
      : health.ai_configured
        ? "online"
        : "warn";

  const statusText =
    !health
      ? "Connecting…"
      : health.status === "offline"
        ? "Backend offline"
        : health.ai_configured
          ? "SQLite + Gemini Ready"
          : "SQLite Ready · No API Key";

  const filterOptions = [
    { key: "all", label: "All", count: stats.total },
    { key: "positive", label: "Positive", count: stats.positive },
    { key: "neutral", label: "Neutral", count: stats.neutral },
    { key: "negative", label: "Negative", count: stats.negative },
    ...(stats.unanalyzed > 0
      ? [{ key: "unanalyzed", label: "Unanalyzed", count: stats.unanalyzed }]
      : []),
  ];

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </div>
          <div>
            <h1>Customer Feedback</h1>
            <p>Collect reviews, store them locally in SQLite, and auto-tag sentiment with Gemini.</p>
          </div>
        </div>

        <div className="status-pill" title={health?.database || ""}>
          <span className={`status-dot ${statusTone}`} />
          <span>{statusText}</span>
        </div>
      </header>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary" onClick={refreshAll}>
            Retry
          </button>
        </div>
      )}

      <section className="stats-grid" aria-label="Feedback summary">
        <div className="stat-card">
          <span className="stat-label">Total Feedback</span>
          <div className="stat-value-row">
            <span className="stat-value">{stats.total}</span>
            <span className="stat-sub">{stats.total === 1 ? "review" : "reviews"}</span>
          </div>
        </div>

        <div className="stat-card">
          <span className="stat-label">Avg Rating</span>
          <div className="stat-value-row">
            <span className="stat-value">{stats.total ? stats.avg_rating.toFixed(1) : "—"}</span>
            <span className="stat-sub">/ 5</span>
            <span className="stat-star">
              <StarIcon filled size={18} />
            </span>
          </div>
        </div>

        <div className="stat-card">
          <span className="stat-label">Avg AI Score</span>
          <div className="stat-value-row">
            <span className="stat-value">
              {stats.avg_sentiment_score != null ? stats.avg_sentiment_score.toFixed(1) : "—"}
            </span>
            <span className="stat-sub">/ 10</span>
          </div>
        </div>

        <div className="stat-card">
          <span className="stat-label">Sentiment Split</span>
          <div className="distribution-bar" aria-label="Sentiment distribution">
            <div className="dist-pos" style={{ width: `${posPct}%` }} />
            <div className="dist-neu" style={{ width: `${neuPct}%` }} />
            <div className="dist-neg" style={{ width: `${negPct}%` }} />
          </div>
          <div className="dist-legend">
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "var(--pos-dot)" }} />
              {stats.positive} Pos
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "var(--neu-dot)" }} />
              {stats.neutral} Neu
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "var(--neg-dot)" }} />
              {stats.negative} Neg
            </span>
          </div>
        </div>
      </section>

      <main className="workspace">
        <section className="card form-card" aria-labelledby="form-heading">
          <div className="card-header">
            <h2 id="form-heading">Share Feedback</h2>
            <p>Submit a review to analyze its sentiment and save it to your local database.</p>
          </div>

          <form className="feedback-form" onSubmit={handleSubmit}>
            <div className="field">
              <label>Rating</label>
              <div
                className="star-picker"
                onMouseLeave={() => setHoveredRating(0)}
                role="group"
                aria-label="Star rating"
              >
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`star-btn ${value <= activeStar ? "active" : ""}`}
                    onMouseEnter={() => setHoveredRating(value)}
                    onClick={() => setRating(value)}
                    aria-label={`${value} star${value > 1 ? "s" : ""} - ${RATING_LABELS[value]}`}
                    aria-pressed={rating === value}
                  >
                    <StarIcon filled={value <= activeStar} size={24} />
                  </button>
                ))}
                <span className="rating-caption">{RATING_LABELS[activeStar]}</span>
              </div>
            </div>

            <div className="field">
              <div className="field-label-row">
                <label htmlFor="customer-name">Name</label>
                <span className="optional-tag">Optional</span>
              </div>
              <input
                id="customer-name"
                type="text"
                className="input"
                placeholder="e.g. Aarav Mehta"
                maxLength={80}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>

            <div className="field">
              <div className="field-label-row">
                <label htmlFor="feedback-message">Feedback</label>
                <span className="char-count">{message.length} / 2000</span>
              </div>
              <textarea
                id="feedback-message"
                className="textarea"
                placeholder="What went well, or what can we improve?"
                maxLength={2000}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  <span>Analyzing &amp; Saving…</span>
                </>
              ) : (
                "Submit Feedback"
              )}
            </button>
          </form>

          {formNotice && (
            <div
              className={`alert ${
                formNotice.type === "success"
                  ? "alert-success"
                  : formNotice.type === "warn"
                    ? "alert-warn"
                    : "alert-error"
              }`}
              role="status"
            >
              <div className="alert-content">
                <span>{formNotice.text}</span>
                {formNotice.item?.sentiment_label && (
                  <div className="alert-meta">
                    <span className={`badge badge-${formNotice.item.sentiment_label}`}>
                      <span className="badge-dot" />
                      {formNotice.item.sentiment_label} · {formNotice.item.sentiment_score}/10
                    </span>
                    {formNotice.item.theme && (
                      <span className="theme-chip">{formNotice.item.theme}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="card feed-card" aria-labelledby="feed-heading">
          <div className="card-header">
            <h2 id="feed-heading">Recent Feedback</h2>
            <p>Browse, filter, and search stored entries.</p>
          </div>

          <div className="feed-controls">
            <div className="search-wrap">
              <span className="search-icon" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </span>
              <input
                type="search"
                className="input search-input"
                placeholder="Search by name, message, or theme…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search feedback"
              />
            </div>

            <div className="filter-tabs" role="tablist" aria-label="Filter by sentiment">
              {filterOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={sentimentFilter === opt.key}
                  className={`filter-tab ${sentimentFilter === opt.key ? "active" : ""}`}
                  onClick={() => setSentimentFilter(opt.key)}
                >
                  <span>{opt.label}</span>
                  <span className="tab-count">{opt.count}</span>
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="empty-state">
              <span className="spinner dark" aria-hidden="true" />
              <p>Loading feedback…</p>
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </div>
              <h3>{stats.total === 0 ? "No feedback yet" : "No matching reviews"}</h3>
              <p>
                {stats.total === 0
                  ? "Submit the first review on the left to see AI sentiment analysis in action."
                  : "Try clearing your search query or switching to another filter."}
              </p>
            </div>
          ) : (
            <div className="feedback-list">
              {items.map((item) => (
                <article key={item.id} className="feedback-item">
                  <div className="item-top">
                    <div className="author-group">
                      <div className="avatar" aria-hidden="true">
                        {getInitials(item.customer_name)}
                      </div>
                      <div>
                        <div className="author-name">{item.customer_name}</div>
                        <div className="item-time">{formatDate(item.created_at)}</div>
                      </div>
                    </div>

                    <div className="item-stars" aria-label={`${item.rating} out of 5 stars`}>
                      {[1, 2, 3, 4, 5].map((value) => (
                        <span
                          key={value}
                          style={{
                            color: value <= item.rating ? "var(--star-active)" : "var(--star-idle)",
                            display: "inline-flex",
                          }}
                        >
                          <StarIcon filled={value <= item.rating} size={15} />
                        </span>
                      ))}
                    </div>
                  </div>

                  <p className="item-message">{item.message}</p>

                  <div className="item-footer">
                    <div className="badges">
                      {item.sentiment_label ? (
                        <span className={`badge badge-${item.sentiment_label}`}>
                          <span className="badge-dot" />
                          {item.sentiment_label}
                          {item.sentiment_score != null ? ` · ${item.sentiment_score}/10` : ""}
                        </span>
                      ) : (
                        <span className="badge badge-muted">Not analyzed</span>
                      )}
                      {item.theme && <span className="theme-chip">{item.theme}</span>}
                    </div>

                    <div className="item-actions">
                      {!item.sentiment_label && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={retryingId === item.id}
                          onClick={() => handleRetryAnalysis(item.id)}
                        >
                          {retryingId === item.id ? "Analyzing…" : "Retry AI"}
                        </button>
                      )}

                      {confirmDeleteId === item.id ? (
                        <div className="confirm-group">
                          <button
                            type="button"
                            className="btn btn-danger-soft"
                            disabled={deletingId === item.id}
                            onClick={() => handleDelete(item.id)}
                          >
                            {deletingId === item.id ? "Deleting…" : "Confirm"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn-icon"
                          aria-label={`Delete feedback from ${item.customer_name}`}
                          title="Delete feedback"
                          onClick={() => setConfirmDeleteId(item.id)}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6" />
                            <path d="M14 11v6" />
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="footer">
        <span>Stored locally in SQLite3 (<code>project/feedback.db</code>)</span>
        <span>Powered by FastAPI · React · Gemini</span>
      </footer>
    </div>
  );
}
