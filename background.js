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

// ============================================================
// Динамическая регистрация content-скриптов по главному выключателю.
// Когда Fear Studio выключен в попапе, скрипты вообще не внедряются
// после обновления страницы — расширение полностью «выгружено».
// ============================================================
function contentScriptDefs() {
  const version = chrome.runtime.getManifest().version.replace(/[^0-9A-Za-z_-]/g, "_");
  return [
    {
      id: "fear-studio-msk-" + version,
      matches: ["https://fearproject.ru/*"],
      excludeMatches: ["https://fearproject.ru/api/*"],
      js: ["msk-time.js"],
      runAt: "document_start",
      world: "MAIN",
      persistAcrossSessions: true
    },
    {
      id: "fear-studio-anticheat-main-" + version,
      matches: ["https://fearproject.ru/admin/anticheat*"],
      js: ["anticheat-main.js"],
      runAt: "document_start",
      world: "MAIN",
      persistAcrossSessions: true
    },
    {
      id: "fear-studio-main-" + version,
      matches: ["https://fearproject.ru/*"],
      excludeMatches: ["https://fearproject.ru/api/*"],
      js: [
        "themes.js", "remote-config.js", "helpers.js", "content.js", "site-theme.js",
        "snow.js", "sparkles.js", "tickets.js", "feartools-content.js",
        "reports.js", "anticheat.js", "extras.js"
      ],
      css: ["content.css", "visual-effects.css"],
      runAt: "document_idle",
      persistAcrossSessions: true
    }
  ];
}

function getMasterEnabled() {
  return new Promise((resolve) => {
    try {
      chrome.storage.sync.get("fearSettings", (data) => {
        void chrome.runtime.lastError;
        const settings = data && data.fearSettings;
        resolve(!settings || settings.enabled !== false);
      });
    } catch (_) {
      resolve(true);
    }
  });
}

async function syncRegisteredContentScripts() {
  try {
    if (!chrome.scripting) return;
    const defs = contentScriptDefs();
    const wantedIds = defs.map((d) => d.id);
    const existing = await chrome.scripting.getRegisteredContentScripts();
    const existingIds = new Set(existing.map((item) => item.id));
    // Убираем регистрации от старых версий расширения
    const stale = existing
      .filter((item) => item.id.startsWith("fear-studio-") && !wantedIds.includes(item.id))
      .map((item) => item.id);
    if (stale.length) {
      await chrome.scripting.unregisterContentScripts({ ids: stale });
    }
    const enabled = await getMasterEnabled();
    if (!enabled) {
      const ours = existing.filter((item) => wantedIds.includes(item.id)).map((item) => item.id);
      if (ours.length) await chrome.scripting.unregisterContentScripts({ ids: ours });
      return;
    }
    const missing = defs.filter((def) => !existingIds.has(def.id));
    if (missing.length) {
      // Регистрируем по одному: если Chrome не поддерживает какой-то параметр
      // (например, MAIN world), остальные скрипты всё равно заработают.
      const results = await Promise.allSettled(
        missing.map((def) => chrome.scripting.registerContentScripts([def]))
      );
      results.forEach((res, i) => {
        if (res.status === "rejected") {
          console.warn("[Fear Studio] Не удалось зарегистрировать " + missing[i].id + ":", res.reason);
        }
      });
    }
  } catch (err) {
    console.warn("[Fear Studio] Не удалось синхронизировать content-скрипты:", err);
  }
}

let scriptSyncChain = Promise.resolve();
function queueScriptSync() {
  scriptSyncChain = scriptSyncChain.then(syncRegisteredContentScripts, syncRegisteredContentScripts);
  return scriptSyncChain;
}

queueScriptSync();
chrome.runtime.onInstalled.addListener(() => { queueScriptSync(); });
chrome.runtime.onStartup.addListener(() => { queueScriptSync(); });
// Перезагружаем открытые вкладки fearproject.ru, чтобы выключение/включение
// применялось сразу и на странице не оставалось уже внедрённых скриптов.
async function reloadFearTabs() {
  try {
    if (!chrome.tabs || typeof chrome.tabs.query !== "function") return;
    const tabs = await chrome.tabs.query({});
    const targets = tabs.filter((tab) => tab && tab.url && /^https:\/\/fearproject\.ru\//i.test(tab.url));
    await Promise.allSettled(targets.map((tab) => chrome.tabs.reload(tab.id)));
  } catch (err) {
    console.warn("[Fear Studio] Не удалось перезагрузить вкладки сайта:", err);
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync" || !changes.fearSettings) return;
  const oldValue = changes.fearSettings.oldValue;
  const newValue = changes.fearSettings.newValue;
  const wasEnabled = !oldValue || oldValue.enabled !== false;
  const isEnabled = !newValue || newValue.enabled !== false;
  if (wasEnabled !== isEnabled) {
    queueScriptSync().then(reloadFearTabs);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "FEAR_SYNC_SCRIPTS") {
    queueScriptSync().then(() => sendResponse({ ok: true })).catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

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
