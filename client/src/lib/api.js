const API_BASE = "/api";

function getCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

async function ensureCsrfToken() {
  let token = getCookie("ats_csrf");
  if (token) return token;
  const res = await fetch(`${API_BASE}/auth/csrf`, { credentials: "include" });
  const data = await res.json().catch(() => ({}));
  return data.csrfToken || getCookie("ats_csrf");
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const isFormData = options.body instanceof FormData;
  const needsCsrf = !["GET", "HEAD", "OPTIONS"].includes(method) && path !== "/analyze";

  const csrfToken = needsCsrf ? await ensureCsrfToken() : null;

  const headers = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
