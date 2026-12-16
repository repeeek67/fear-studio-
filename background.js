// ============================================================
// Fear Studio — service worker
// Проксирует API-запросы контент-скриптов к fearproject.ru
// (обход CORS, единая точка для FETCH / ACTION / PING).
// ============================================================

const ALLOWED_HOSTS = new Set([
  "fearproject.ru",
  "api.fearproject.ru",
  "www.fearproject.ru"
]);

function isAllowedUrl(raw) {
  try {
    const u = new URL(String(raw));
    return u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname.toLowerCase());
  } catch (_) {
    return false;
  }
}

async function parseResponse(response) {
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  const text = await response.text().catch(() => "");
  if (!text) return null;
  if (contentType.includes("application/json")) {
    try { return JSON.parse(text); } catch (_) { return text; }
  }
  try { return JSON.parse(text); } catch (_) { return text; }
}

function apiError(data, fallback) {
  if (data && typeof data === "object") {
    return data.error || data.message || fallback;
  }
  if (typeof data === "string" && data.trim()) return data.trim().slice(0, 300);
  return fallback;
}

async function handleFetch(message) {
  const url = String(message && message.url || "");
  if (!isAllowedUrl(url)) {
    return { ok: false, status: 400, error: "URL не разрешён" };
  }
  try {
    const response = await fetch(url, {
      method: "GET",
      credentials: "include",
      cache: message && message.noCache ? "no-store" : "default",
      headers: { Accept: "application/json" }
    });
    const data = await parseResponse(response);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        statusText: response.statusText,
        error: apiError(data, `HTTP ${response.status}`),
        data
      };
    }
    return { ok: true, status: response.status, data };
  } catch (err) {
    return { ok: false, status: 0, error: String(err && err.message || err) };
  }
}

async function handleAction(message) {
  const url = String(message && message.url || "");
  if (!isAllowedUrl(url)) {
    return { ok: false, status: 400, error: "URL не разрешён" };
  }
  const method = String(message && message.method || "POST").toUpperCase();
  if (!["POST", "PATCH", "PUT", "DELETE"].includes(method)) {
    return { ok: false, status: 400, error: "Метод не разрешён" };
  }
  const headers = { Accept: "application/json" };
  let body;
  if (message && message.body !== undefined && message.body !== null && method !== "DELETE") {
    headers["Content-Type"] = "application/json";
    body = typeof message.body === "string" ? message.body : JSON.stringify(message.body);
  }
  try {
    const response = await fetch(url, {
      method,
      credentials: "include",
      headers,
      body
    });
    const data = await parseResponse(response);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        statusText: response.statusText,
        error: apiError(data, `HTTP ${response.status}`),
        data
      };
    }
    return { ok: true, status: response.status, data };
  } catch (err) {
    return { ok: false, status: 0, error: String(err && err.message || err) };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "FEAR_PING") {
    sendResponse({ ok: true, ts: Date.now() });
    return false;
  }

  if (message.type === "FEAR_FETCH") {
    handleFetch(message).then(sendResponse).catch((err) => sendResponse({ ok: false, status: 0, error: String(err) }));
    return true;
  }

  if (message.type === "FEAR_ACTION") {
    handleAction(message).then(sendResponse).catch((err) => sendResponse({ ok: false, status: 0, error: String(err) }));
    return true;
  }

  if (message.type === "FEAR_BADGE") {
    try {
      const count = Number(message.count) || 0;
      chrome.action.setBadgeText({ text: count > 0 ? String(count > 99 ? "99+" : count) : "" });
      chrome.action.setBadgeBackgroundColor({ color: "#4D70EF" });
    } catch (_) {}
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "FEAR_SYSTEM_NOTIF") {
    // Системные уведомления ОС отключены — уведомления показываются внутри сайта.
    sendResponse({ ok: false });
    return false;
  }

  return false;
});
