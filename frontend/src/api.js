const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
    ...options,
  });

  if (response.status === 204) {
    return null;
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const message = data?.detail || `Request failed (${response.status})`;
    throw new Error(message);
  }

  return data;
}

export function fetchHealth() {
  return request("/api/health");
}

export function fetchStats() {
  return request("/api/stats");
}

export function fetchFeedback({ sentiment = "all", query = "" } = {}) {
  const params = new URLSearchParams();
  if (sentiment && sentiment !== "all") params.set("sentiment", sentiment);
  if (query.trim()) params.set("q", query.trim());
  const qs = params.toString();
  return request(`/api/feedback${qs ? `?${qs}` : ""}`);
}

export function submitFeedback({ customer_name, rating, message }) {
  return request("/api/feedback", {
    method: "POST",
    body: JSON.stringify({ customer_name, rating, message }),
  });
}

export function retryFeedbackAnalysis(id) {
  return request(`/api/feedback/${id}/analyze`, {
    method: "POST",
  });
}

export function deleteFeedback(id) {
  return request(`/api/feedback/${id}`, {
    method: "DELETE",
  });
}
