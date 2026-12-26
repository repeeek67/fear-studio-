// ============================================================
// Fear Studio — улучшения страницы «Античит» (/admin/anticheat)
//  • онлайн / офлайн индикатор игрока (с названием сервера в подсказке)
//  • бейдж количества срабатываний (×N)
//  • подсветка подозрений без бана и банов
//  • кнопка копирования SteamID
//  • панель со счётчиками и фильтрами «Только онлайн» / «Подозрения без бана»
// ============================================================
(() => {
  "use strict";
  if (window.__FEAR_STUDIO_ANTICHEAT__) return;
  window.__FEAR_STUDIO_ANTICHEAT__ = true;

  const SITE = "https://fearproject.ru";
  const STYLE_ID = "fs-anticheat-style";
  const TOOLBAR_ID = "fs-anticheat-toolbar";
  const ONLINE_BAR_ID = "fs-anticheat-online";
  const PRESENCE_TTL = 30 * 1000;
  const SERVERS_TTL = 5 * 60 * 1000;
  const PRESENCE_GAP = 180;
  const CHECKS_TTL = 5 * 60 * 1000;
  const CHECKS_GAP = 150;

  let enabled = true;
  let filterOnline = false;
  let filterSuspect = false;
  let hideBanned = true; // по умолчанию скрываем забаненные аккаунты
  let scheduled = false;
  let presenceActive = 0;
  let rowIo = null;
  const presenceQueue = [];
  const presenceCache = new Map(); // sid -> { ts, online, unknown, serverId, serverName }
  const presencePending = new Map();
  let serversCache = { ts: 0, map: new Map(), promise: null };
  let checksActive = 0;
  const checksQueue = [];
  const checksCache = new Map(); // sid -> { ts, total, last, error }
  const checksPending = new Map();

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function isAnticheatPage() {
    if (window.__FEAR_STUDIO_FORCE_ANTICHEAT__ === true) return true;
    return /^\/admin\/anticheat\/?$/i.test(location.pathname || "");
  }

  // ---------- Настройка из попапа ----------
  function applySettings(raw) {
    const features = raw && typeof raw === "object" ? raw.features : null;
    const next = !(features && features.anticheat === false);
    if (next === enabled) return;
    enabled = next;
    if (!enabled) teardown();
    else schedule();
  }
  function loadSettings() {
    try {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync && chrome.storage.sync.get) {
        chrome.storage.sync.get("fearSettings", (data) => {
          try { if (chrome.runtime && chrome.runtime.lastError) return; } catch (_) {}
          applySettings(data && data.fearSettings);
        });
        if (chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
          chrome.storage.onChanged.addListener((changes, area) => {
            if (area === "sync" && changes.fearSettings) applySettings(changes.fearSettings.newValue);
          });
        }
        return;
      }
    } catch (_) {}
    try {
      applySettings(JSON.parse(localStorage.getItem("fearSettings") || "null"));
    } catch (_) {}
  }

  // ---------- Стили ----------
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .fs-ac-toolbar {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 8px !important;
        width: 100% !important;
        box-sizing: border-box !important;
        padding: 9px 11px !important;
        border-radius: 14px !important;
        border: 1px solid color-mix(in srgb, var(--fp-accent, #4d70ef) 32%, transparent) !important;
        background: color-mix(in srgb, var(--fp-surface, #1b1a25) 82%, transparent) !important;
        color: var(--fp-text, #f2f4fb) !important;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.16) !important;
        font-family: inherit !important;
        font-size: 12px !important;
      }
      .fs-ac-toolbar-title {
        font-size: 10.5px !important; font-weight: 800 !important;
        letter-spacing: 0.08em !important; text-transform: uppercase !important;
        color: var(--fp-muted, #9aa1b8) !important;
      }
      .fs-ac-online-bar {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 8px !important;
        width: 100% !important;
        box-sizing: border-box !important;
        padding: 10px 12px !important;
        border-radius: 14px !important;
        border: 1px solid rgba(74, 222, 128, 0.34) !important;
        background: linear-gradient(135deg, rgba(74, 222, 128, 0.09), color-mix(in srgb, var(--fp-surface, #1b1a25) 84%, transparent)) !important;
        color: var(--fp-text, #f2f4fb) !important;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.16), 0 0 18px rgba(74, 222, 128, 0.05) !important;
        font-family: inherit !important;
        font-size: 12px !important;
        line-height: 1.3 !important;
      }
      .fs-ac-online-title {
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        font-size: 10.5px !important;
        font-weight: 800 !important;
        letter-spacing: 0.08em !important;
        text-transform: uppercase !important;
        color: #6ee7a8 !important;
        white-space: nowrap !important;
      }
      .fs-ac-online-live-dot {
        width: 8px !important; height: 8px !important; flex: 0 0 8px !important;
        border-radius: 50% !important;
        background: #4ade80 !important;
        box-shadow: 0 0 9px rgba(74, 222, 128, 0.9) !important;
        animation: fsAcPulse 1.8s ease-in-out infinite !important;
      }
      .fs-ac-online-count {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        min-width: 22px !important;
        height: 22px !important;
        padding: 0 7px !important;
        border-radius: 999px !important;
        background: rgba(74, 222, 128, 0.16) !important;
        border: 1px solid rgba(74, 222, 128, 0.4) !important;
        color: #6ee7a8 !important;
        font-size: 11px !important;
        font-weight: 800 !important;
        line-height: 1 !important;
        box-sizing: border-box !important;
      }
      .fs-ac-online-pending {
        font-size: 10.5px !important;
        color: var(--fp-muted, #9aa1b8) !important;
        white-space: nowrap !important;
      }
      .fs-ac-online-list {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 6px !important;
        flex: 1 1 240px !important;
        min-width: 0 !important;
      }
      .fs-ac-online-chip {
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        height: 28px !important;
        padding: 0 9px 0 5px !important;
        border-radius: 999px !important;
        border: 1px solid rgba(74, 222, 128, 0.32) !important;
        background: rgba(74, 222, 128, 0.09) !important;
        color: var(--fp-text, #fff) !important;
        font-family: inherit !important;
        font-size: 11.5px !important;
        font-weight: 700 !important;
        line-height: 1 !important;
        white-space: nowrap !important;
        cursor: pointer !important;
        box-sizing: border-box !important;
        text-transform: none !important;
        letter-spacing: 0 !important;
        transition: background .15s ease, border-color .15s ease, transform .12s ease !important;
      }
      .fs-ac-online-chip:hover {
        transform: translateY(-1px) !important;
        background: rgba(74, 222, 128, 0.18) !important;
        border-color: rgba(74, 222, 128, 0.6) !important;
      }
      .fs-ac-online-chip img {
        width: 20px !important; height: 20px !important;
        border-radius: 50% !important;
        object-fit: cover !important;
        border: 1px solid rgba(74, 222, 128, 0.45) !important;
        flex: 0 0 20px !important;
        display: block !important;
      }
      .fs-ac-online-chip-name { overflow: hidden !important; text-overflow: ellipsis !important; max-width: 180px !important; }
      .fs-ac-online-empty {
        font-size: 11.5px !important;
        color: var(--fp-muted, #9aa1b8) !important;
      }
      .fs-ac-row--flash { animation: fsAcRowFlash 1.4s ease-out !important; }
      @keyframes fsAcRowFlash {
        0% { box-shadow: inset 0 0 0 2px rgba(74, 222, 128, 0.95), 0 0 26px rgba(74, 222, 128, 0.35) !important; }
        100% { box-shadow: inset 0 0 0 2px rgba(74, 222, 128, 0), 0 0 26px rgba(74, 222, 128, 0) !important; }
      }
      .fs-ac-stats {
        font-size: 11.5px !important; font-weight: 650 !important;
        color: var(--fp-text, #f2f4fb) !important; white-space: nowrap !important;
        margin-right: 2px !important;
      }
      .fs-ac-toggle {
        display: inline-flex !important; align-items: center !important; gap: 5px !important;
        height: 28px !important; padding: 0 10px !important;
        border-radius: 9px !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 16%, transparent) !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 5%, transparent) !important;
        color: var(--fp-text, #fff) !important;
        font-family: inherit !important; font-size: 11.5px !important; font-weight: 700 !important;
        line-height: 1 !important; white-space: nowrap !important; cursor: pointer !important;
        box-sizing: border-box !important; text-transform: none !important; letter-spacing: 0 !important;
        transition: background .15s ease, border-color .15s ease, transform .12s ease !important;
      }
      .fs-ac-toggle:hover { transform: translateY(-1px); border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 55%, transparent) !important; }
      .fs-ac-toggle.is-active {
        border-color: var(--fp-accent, #4d70ef) !important;
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 24%, transparent) !important;
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--fp-accent, #4d70ef) 30%, transparent) !important;
      }
      .fs-ac-toggle-dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; flex: 0 0 7px; }
      .fs-ac-toggle--online .fs-ac-toggle-dot { background: #4ade80; box-shadow: 0 0 7px rgba(74, 222, 128, .8); }
      .fs-ac-toggle--suspect .fs-ac-toggle-dot { background: #f6b95c; box-shadow: 0 0 7px rgba(246, 185, 92, .65); }
      .fs-ac-toggle--banned .fs-ac-toggle-dot { background: #ff6b6b; box-shadow: 0 0 7px rgba(255, 107, 107, .65); }
      .fs-ac-refresh {
        margin-left: auto !important;
        height: 28px !important; padding: 0 10px !important;
        border-radius: 9px !important; border: 1px dashed color-mix(in srgb, var(--fp-text, #fff) 26%, transparent) !important;
        background: transparent !important; color: var(--fp-text, #fff) !important;
        font-family: inherit !important; font-size: 11px !important; font-weight: 650 !important;
        cursor: pointer !important; white-space: nowrap !important; box-sizing: border-box !important;
      }
      .fs-ac-refresh:hover { border-color: var(--fp-accent, #4d70ef) !important; }

      .data-table--anticheat .data-table__row.fs-ac-row--actionable {
        box-shadow: inset 3px 0 0 #f6b95c, 0 0 16px rgba(246, 185, 92, 0.08) !important;
      }
      .data-table--anticheat .data-table__row.fs-ac-row--banned {
        box-shadow: inset 3px 0 0 color-mix(in srgb, #ff5c5c 65%, transparent) !important;
      }
      .data-table--anticheat .data-table__row.fs-ac-row--many-hits {
        background-image: linear-gradient(90deg, rgba(246, 92, 92, 0.07), transparent 42%) !important;
      }
      .data-table--anticheat .data-table__row.fs-ac-row--filtered { display: none !important; }

      .fs-ac-player-cell { display: flex !important; align-items: center !important; gap: 6px !important; flex-wrap: wrap !important; min-width: 0 !important; }
      .fs-ac-presence {
        display: inline-flex !important; align-items: center !important; gap: 4px !important;
        height: 20px !important; padding: 0 6px !important; border-radius: 999px !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 14%, transparent) !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 4%, transparent) !important;
        font-family: inherit !important; font-size: 9.5px !important; font-weight: 750 !important;
        line-height: 1 !important; white-space: nowrap !important; box-sizing: border-box !important;
        flex: 0 0 auto !important; color: var(--fp-muted, #9aa1b8) !important;
      }
      .fs-ac-presence-dot { width: 6px; height: 6px; border-radius: 50%; background: #767c92; flex: 0 0 6px; display: inline-block; }
      .fs-ac-presence--online { color: #6ee7a8 !important; border-color: rgba(110, 231, 168, 0.42) !important; background: rgba(110, 231, 168, 0.1) !important; }
      .fs-ac-presence--online .fs-ac-presence-dot { background: #4ade80; box-shadow: 0 0 7px rgba(74, 222, 128, 0.85); animation: fsAcPulse 1.8s ease-in-out infinite; }
      .fs-ac-presence--loading .fs-ac-presence-dot { animation: fsAcBlink 1s ease-in-out infinite; }
      @keyframes fsAcPulse { 0%, 100% { box-shadow: 0 0 4px rgba(74, 222, 128, .55); } 50% { box-shadow: 0 0 10px rgba(74, 222, 128, .95); } }
      @keyframes fsAcBlink { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }

      .fs-ac-badge {
        display: inline-flex !important; align-items: center !important; justify-content: center !important;
        height: 20px !important; padding: 0 6px !important; border-radius: 7px !important;
        font-family: inherit !important; font-size: 10px !important; font-weight: 800 !important;
        line-height: 1 !important; white-space: nowrap !important; box-sizing: border-box !important;
        flex: 0 0 auto !important;
      }
      .fs-ac-hits { color: #f6b95c !important; border: 1px solid rgba(246, 185, 92, 0.45) !important; background: rgba(246, 185, 92, 0.1) !important; }
      .fs-ac-hits--hot { color: #ff8b8b !important; border-color: rgba(255, 92, 92, 0.6) !important; background: rgba(255, 92, 92, 0.13) !important; box-shadow: 0 0 10px rgba(255, 92, 92, 0.18) !important; }
      .fs-ac-copy {
        display: inline-flex !important; align-items: center !important; justify-content: center !important;
        height: 20px !important; padding: 0 6px !important; border-radius: 6px !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 16%, transparent) !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 4%, transparent) !important;
        color: var(--fp-muted, #9aa1b8) !important;
        font-family: inherit !important; font-size: 9px !important; font-weight: 800 !important;
        line-height: 1 !important; cursor: pointer !important; box-sizing: border-box !important;
        letter-spacing: 0.03em !important; text-transform: none !important;
      }
      .fs-ac-copy:hover { color: var(--fp-text, #fff) !important; border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 55%, transparent) !important; }
      .fs-ac-copy.is-copied { color: #6ee7a8 !important; border-color: rgba(110, 231, 168, 0.45) !important; }
      .fs-ac-checks {
        display: inline-flex !important; align-items: center !important; justify-content: center !important;
        height: 20px !important; padding: 0 6px !important; border-radius: 7px !important;
        border: 1px solid rgba(130, 170, 255, 0.46) !important;
        background: rgba(130, 170, 255, 0.11) !important;
        color: #9dc2ff !important;
        font-family: inherit !important; font-size: 10px !important; font-weight: 800 !important;
        line-height: 1 !important; white-space: nowrap !important; box-sizing: border-box !important;
        flex: 0 0 auto !important; text-decoration: none !important; letter-spacing: 0 !important;
        cursor: pointer !important;
      }
      .fs-ac-checks:hover { border-color: #9dc2ff !important; background: rgba(130, 170, 255, 0.2) !important; color: #cfe1ff !important; }
      .fs-ac-checks--zero { opacity: 0.55 !important; border-color: color-mix(in srgb, var(--fp-text, #fff) 16%, transparent) !important; background: color-mix(in srgb, var(--fp-text, #fff) 4%, transparent) !important; color: var(--fp-muted, #9aa1b8) !important; }
      .fs-ac-checks--loading { opacity: 0.65 !important; }
      @media (prefers-reduced-motion: reduce) {
        .fs-ac-presence--online .fs-ac-presence-dot, .fs-ac-presence--loading .fs-ac-presence-dot { animation: none !important; }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------- Онлайн-статус ----------
  async function getServersMap() {
    if (serversCache.map && Date.now() - serversCache.ts < SERVERS_TTL) return serversCache.map;
    if (serversCache.promise) return serversCache.promise;
    serversCache.promise = (async () => {
      try {
        const resp = await fetch(SITE + "/api/servers/summary", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" });
        if (!resp.ok) throw new Error("http " + resp.status);
        const data = await resp.json();
        const map = new Map();
        (Array.isArray(data) ? data : []).forEach((srv) => {
          if (srv && srv.id != null) map.set(String(srv.id), srv.site_name || ("Сервер #" + srv.id));
        });
        serversCache = { ts: Date.now(), map, promise: null };
        return map;
      } catch (_) {
        serversCache.promise = null;
        return serversCache.map || new Map();
      }
    })();
    return serversCache.promise;
  }
  async function rawPresence(sid) {
    try {
      let resp = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        resp = await fetch(SITE + "/api/servers/player/" + encodeURIComponent(sid), { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" });
        if (resp.status === 429) { await sleep(1100); continue; }
        break;
      }
      if (!resp.ok) throw new Error("http " + resp.status);
      const data = await resp.json();
      const serverId = data && data.server_id != null ? data.server_id : null;
      let serverName = "";
      if (serverId != null) {
        try {
          const map = await getServersMap();
          serverName = map.get(String(serverId)) || "";
        } catch (_) {}
      }
      return { ts: Date.now(), online: serverId != null, unknown: false, serverId, serverName };
    } catch (_) {
      return { ts: Date.now(), online: false, unknown: true, serverId: null, serverName: "" };
    }
  }
  function pumpPresenceQueue() {
    while (presenceActive < 2 && presenceQueue.length) {
      const job = presenceQueue.shift();
      presenceActive += 1;
      rawPresence(job.sid)
        .then((res) => {
          presenceCache.set(job.sid, res);
          job.resolve(res);
        })
        .catch(() => job.resolve({ ts: Date.now(), online: false, unknown: true, serverId: null, serverName: "" }))
        .finally(() => {
          setTimeout(() => {
            presenceActive -= 1;
            pumpPresenceQueue();
          }, PRESENCE_GAP);
        });
    }
  }
  function requestPresence(sid) {
    if (!sid) return Promise.resolve(null);
    const cached = presenceCache.get(sid);
    if (cached && Date.now() - cached.ts < PRESENCE_TTL) return Promise.resolve(cached);
    if (presencePending.has(sid)) return presencePending.get(sid);
    const p = new Promise((resolve) => {
      presenceQueue.push({ sid, resolve });
      pumpPresenceQueue();
    }).then((res) => {
      presencePending.delete(sid);
      return res;
    });
    presencePending.set(sid, p);
    return p;
  }

  // ---------- Количество проверок на ПК (история проверок /admin/checks) ----------
  async function rawChecks(sid) {
    try {
      let resp = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        resp = await fetch(SITE + "/api/admin/checks?page=1&limit=1&q=" + encodeURIComponent(sid), {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store"
        });
        if (resp.status === 429) { await sleep(1200); continue; }
        break;
      }
      if (!resp.ok) throw new Error("http " + resp.status);
      const data = await resp.json();
      const total = Number(data && data.total);
      const last = data && Array.isArray(data.items) && data.items[0] ? data.items[0] : null;
      return { ts: Date.now(), total: Number.isFinite(total) ? total : 0, last, error: false };
    } catch (_) {
      return { ts: Date.now(), total: null, last: null, error: true };
    }
  }
  function pumpChecksQueue() {
    if (checksActive >= 1 || !checksQueue.length) return;
    const job = checksQueue.shift();
    checksActive += 1;
    rawChecks(job.sid)
      .then((res) => {
        checksCache.set(job.sid, res);
        job.resolve(res);
      })
      .catch(() => job.resolve({ ts: Date.now(), total: null, last: null, error: true }))
      .finally(() => {
        setTimeout(() => {
          checksActive -= 1;
          pumpChecksQueue();
        }, CHECKS_GAP);
      });
  }
  function requestChecks(sid) {
    if (!sid) return Promise.resolve(null);
    const cached = checksCache.get(sid);
    const ttl = cached && cached.error ? 30 * 1000 : CHECKS_TTL;
    if (cached && Date.now() - cached.ts < ttl) return Promise.resolve(cached);
    if (checksPending.has(sid)) return checksPending.get(sid);
    const p = new Promise((resolve) => {
      checksQueue.push({ sid, resolve });
      pumpChecksQueue();
    }).then((res) => {
      checksPending.delete(sid);
      return res;
    });
    checksPending.set(sid, p);
    return p;
  }
  function formatCheckDate(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return "";
    try {
      return new Date(n * 1000).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (_) { return ""; }
  }
  function updateChecksElements(sid, res) {
    document.querySelectorAll('.fs-ac-checks[data-fs-ac-sid="' + sid + '"]').forEach((el) => {
      if (!el.isConnected) return;
      el.classList.remove("fs-ac-checks--loading", "fs-ac-checks--zero");
      if (!res || res.error) {
        el.textContent = "ПК: ?";
        el.title = "Не удалось загрузить историю проверок";
        return;
      }
      el.textContent = "ПК: " + res.total;
      if (!res.total) el.classList.add("fs-ac-checks--zero");
      let title = "Проверок на ПК: " + res.total;
      if (res.last) {
        const when = formatCheckDate(res.last.datestart || res.last.date_end);
        if (when) title += " · последняя: " + when;
        if (res.last.verdict) title += " (" + res.last.verdict + ")";
        if (res.last.admin_name) title += " · админ: " + res.last.admin_name;
      }
      el.title = title + " · Нажмите, чтобы открыть историю проверок с этим SteamID";
    });
  }

  // ---------- Разметка ----------
  function presenceTitle(res) {
    if (!res) return "Проверяем онлайн-статус…";
    if (res.unknown) return "Не удалось проверить онлайн-статус";
    if (res.online) return "Игрок сейчас онлайн" + (res.serverName ? " · " + res.serverName : (res.serverId != null ? " · сервер #" + res.serverId : ""));
    return "Игрок сейчас не в игре (офлайн)";
  }
  function updatePresenceElements(sid, res) {
    document.querySelectorAll('.fs-ac-presence[data-fs-ac-sid="' + sid + '"]').forEach((el) => {
      if (!el.isConnected) return;
      el.classList.remove("fs-ac-presence--loading", "fs-ac-presence--online", "fs-ac-presence--offline");
      el.classList.add(res && res.online ? "fs-ac-presence--online" : "fs-ac-presence--offline");
      el.title = presenceTitle(res);
      const label = el.querySelector(".fs-ac-presence-text");
      if (label) label.textContent = res && res.unknown ? "?" : (res && res.online ? "в игре" : "офлайн");
    });
    document.querySelectorAll('.fs-ac-row[data-fs-ac-sid="' + sid + '"]').forEach((row) => {
      const online = res && res.online ? "1" : (res && res.unknown ? "unknown" : "0");
      row.dataset.fsAcOnline = online;
      if (online === "1") row.classList.add("fs-ac-row--online");
      else row.classList.remove("fs-ac-row--online");
    });
    applyFilters();
    refreshToolbar();
    updateOnlineBar();
  }

  // Онлайн-статус: для верхней панели «Онлайн сейчас» проверяем всех
  // незабаненных игроков текущей страницы (обычно 10–30 человек).
  function loadRowPresence(row) {
    if (!row || !row.isConnected) return;
    if (row.dataset.fsAcPresenceRequested === "1") return;
    const sid = row.dataset.fsAcSid;
    if (!sid) return;
    row.dataset.fsAcPresenceRequested = "1";
    if (row.dataset.fsAcOnline !== "1" && row.dataset.fsAcOnline !== "0" && row.dataset.fsAcOnline !== "unknown") {
      row.dataset.fsAcOnline = "pending";
    }
    requestPresence(sid).then((res) => updatePresenceElements(sid, res));
  }
  function loadRowChecks(row) {
    if (!row || !row.isConnected) return;
    if (row.dataset.fsAcChecksRequested === "1") return;
    const sid = row.dataset.fsAcSid;
    if (!sid) return;
    row.dataset.fsAcChecksRequested = "1";
    requestChecks(sid).then((res) => updateChecksElements(sid, res));
  }
  // Количество проверок ПК грузим только для видимых строк.
  function loadRowData(row) {
    if (!row || !row.isConnected) return;
    const sid = row.dataset.fsAcSid;
    if (!sid) return;
    row.dataset.fsAcDataRequested = "1";
    if (rowIo && row.dataset.fsAcObserved === "1") {
      try { rowIo.unobserve(row); } catch (_) {}
      row.dataset.fsAcObserved = "";
    }
    loadRowPresence(row);
    loadRowChecks(row);
  }
  function ensureRowObserver() {
    if (rowIo || typeof IntersectionObserver !== "function") return;
    rowIo = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const row = entry.target;
        if (!row.isConnected) {
          try { rowIo.unobserve(row); } catch (_) {}
          return;
        }
        if (row.classList.contains("fs-ac-row--filtered")) return;
        loadRowData(row);
      });
    }, { rootMargin: "180px 0px" });
  }
  function observeRowData(row) {
    if (!row || row.dataset.fsAcDataRequested === "1") return;
    ensureRowObserver();
    if (rowIo) {
      if (row.dataset.fsAcObserved !== "1") {
        row.dataset.fsAcObserved = "1";
        rowIo.observe(row);
      }
    } else {
      loadRowData(row);
    }
  }

  function enhanceRow(row) {
    const link = row.querySelector('a.profile-cell-link[href*="/profile/"]');
    if (!link) return;
    const match = (link.getAttribute("href") || "").match(/\/profile\/(\d{17})/);
    const sid = match ? match[1] : "";
    if (!sid) return;

    const playerCell = link.closest(".data-table__cell");
    if (!playerCell) return;

    if (row.dataset.fsAcSid === sid && row.dataset.fsAcEnhanced === "1") return;
    row.dataset.fsAcSid = sid;
    row.dataset.fsAcEnhanced = "1";
    row.classList.add("fs-ac-row");

    // Тип записи
    const typeCell = row.querySelector('[data-label="Тип"]');
    const typeText = norm(typeCell ? typeCell.textContent : "");
    const isSuspect = /подозр/i.test(typeText);
    const kind = isSuspect ? "suspect" : "ban";
    row.dataset.fsAcKind = kind;
    if (kind === "ban") row.classList.add("fs-ac-row--banned");

    // Бан на сайте
    const banCell = row.querySelector('[data-label="Бан на сайте"]');
    const banText = norm(banCell ? banCell.textContent : "");
    const noBan = /не\s+забанен/i.test(banText);
    const actionable = isSuspect && noBan;
    row.dataset.fsAcActionable = actionable ? "1" : "0";
    if (actionable) row.classList.add("fs-ac-row--actionable");
    // Забаненные аккаунты: тип «Бан» или любой бан на сайте (не «Не забанен»)
    const hasBan = kind === "ban" || !noBan;
    row.dataset.fsAcBanned = hasBan ? "1" : "0";

    // Срабатывания из title ячейки «Последний раз»
    const lastCell = row.querySelector('[data-label="Последний раз"]');
    const lastTitle = lastCell ? (lastCell.getAttribute("title") || "") : "";
    const hitsMatch = lastTitle.match(/срабатываний:\s*(\d+)/i);
    const hits = hitsMatch ? Number(hitsMatch[1]) : 0;
    row.dataset.fsAcHits = String(hits);
    if (hits >= 3) row.classList.add("fs-ac-row--many-hits");

    // Обёртка игрока: ссылка + бейджи + онлайн-индикатор + копирование SteamID
    let wrap = playerCell.querySelector(".fs-ac-player-cell");
    if (!wrap) {
      wrap = h("div", "fs-ac-player-cell");
      wrap.dataset.fsAc = "player-wrap";
      if (link.parentElement === playerCell) playerCell.insertBefore(wrap, link);
      else playerCell.appendChild(wrap);
      wrap.appendChild(link);
    }
    if (hits > 1) {
      const hitsBadge = h("span", "fs-ac-badge fs-ac-hits" + (hits >= 5 ? " fs-ac-hits--hot" : ""), "×" + hits);
      hitsBadge.dataset.fsAc = "hits";
      hitsBadge.title = "Срабатываний античита: " + hits + (lastTitle ? " · " + lastTitle : "");
      wrap.appendChild(hitsBadge);
    }
    const presence = h("span", "fs-ac-presence fs-ac-presence--loading");
    presence.dataset.fsAc = "presence";
    presence.dataset.fsAcSid = sid;
    presence.title = presenceTitle(null);
    presence.appendChild(h("span", "fs-ac-presence-dot"));
    presence.appendChild(h("span", "fs-ac-presence-text", "…"));
    wrap.appendChild(presence);

    const checksEl = document.createElement("a");
    checksEl.className = "fs-ac-checks fs-ac-checks--loading";
    // hash не сбрасывается сайтом при открытии; extras.js подставит SteamID в поиск
    checksEl.href = "/admin/checks#fsq=" + encodeURIComponent(sid);
    checksEl.target = "_blank";
    checksEl.rel = "noopener noreferrer";
    checksEl.dataset.fsAc = "checks";
    checksEl.dataset.fsAcSid = sid;
    checksEl.textContent = "ПК: …";
    checksEl.title = "Загружаем количество проверок на ПК…";
    wrap.appendChild(checksEl);

    const copyBtn = h("button", "fs-ac-copy", "ID");
    copyBtn.type = "button";
    copyBtn.dataset.fsAc = "copy";
    copyBtn.title = "Скопировать SteamID: " + sid;
    copyBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      copySteamId(sid, copyBtn);
    });
    wrap.appendChild(copyBtn);

    row.dataset.fsAcOnline = "";
    observeRowData(row);
  }

  async function copySteamId(sid, btn) {
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(sid);
        ok = true;
      }
    } catch (_) { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = sid;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch (_) { ok = false; }
    }
    if (!btn || !btn.isConnected) return;
    const old = btn.textContent;
    btn.textContent = ok ? "✓" : "!";
    btn.classList.toggle("is-copied", ok);
    btn.title = ok ? "SteamID скопирован: " + sid : "Не удалось скопировать";
    setTimeout(() => {
      if (!btn.isConnected) return;
      btn.textContent = old || "ID";
      btn.classList.remove("is-copied");
      btn.title = "Скопировать SteamID: " + sid;
    }, 1200);
  }

  // ---------- Панель и фильтры ----------
  function getRows(table) {
    return Array.from(table.querySelectorAll(".data-table__row.fs-ac-row"));
  }
  function ensureToolbar(table) {
    let bar = document.getElementById(TOOLBAR_ID);
    if (bar && bar.parentElement === table && bar.isConnected) return bar;
    if (bar && bar.parentElement) bar.remove();
    bar = h("div", "fs-ac-toolbar");
    bar.id = TOOLBAR_ID;
    bar.appendChild(h("span", "fs-ac-toolbar-title", "Fear Studio"));
    const stats = h("span", "fs-ac-stats");
    stats.dataset.fsAc = "stats";
    bar.appendChild(stats);

    const bannedBtn = h("button", "fs-ac-toggle fs-ac-toggle--banned" + (hideBanned ? " is-active" : ""));
    bannedBtn.type = "button";
    bannedBtn.dataset.fsAc = "filter-banned";
    bannedBtn.setAttribute("aria-pressed", hideBanned ? "true" : "false");
    bannedBtn.title = "Скрывать забаненные аккаунты (на вкладке «Баны» показываются все)";
    bannedBtn.appendChild(h("span", "fs-ac-toggle-dot"));
    bannedBtn.appendChild(document.createTextNode("Скрыть баны"));
    bannedBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideBanned = !hideBanned;
      applyFilters();
      refreshToolbar();
    });
    bar.appendChild(bannedBtn);

    const onlineBtn = h("button", "fs-ac-toggle fs-ac-toggle--online" + (filterOnline ? " is-active" : ""));
    onlineBtn.type = "button";
    onlineBtn.dataset.fsAc = "filter-online";
    onlineBtn.setAttribute("aria-pressed", filterOnline ? "true" : "false");
    onlineBtn.title = "Показать только игроков, которые сейчас в игре";
    onlineBtn.appendChild(h("span", "fs-ac-toggle-dot"));
    onlineBtn.appendChild(document.createTextNode("Только онлайн"));
    onlineBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      filterOnline = !filterOnline;
      applyFilters();
      refreshToolbar();
    });
    bar.appendChild(onlineBtn);

    const suspectBtn = h("button", "fs-ac-toggle fs-ac-toggle--suspect" + (filterSuspect ? " is-active" : ""));
    suspectBtn.type = "button";
    suspectBtn.dataset.fsAc = "filter-suspect";
    suspectBtn.setAttribute("aria-pressed", filterSuspect ? "true" : "false");
    suspectBtn.title = "Показать только подозрения без активного бана";
    suspectBtn.appendChild(h("span", "fs-ac-toggle-dot"));
    suspectBtn.appendChild(document.createTextNode("Подозрения без бана"));
    suspectBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      filterSuspect = !filterSuspect;
      applyFilters();
      refreshToolbar();
    });
    bar.appendChild(suspectBtn);

    const refresh = h("button", "fs-ac-refresh", "↻ Обновить");
    refresh.type = "button";
    refresh.dataset.fsAc = "refresh";
    refresh.title = "Обновить список античита";
    refresh.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      location.reload();
    });
    bar.appendChild(refresh);

    table.insertBefore(bar, table.firstElementChild);
    return bar;
  }
  function ensureOnlineBar(table) {
    let bar = document.getElementById(ONLINE_BAR_ID);
    if (bar && bar.isConnected && bar.parentElement === table) return bar;
    if (bar) bar.remove();
    bar = h("div", "fs-ac-online-bar");
    bar.id = ONLINE_BAR_ID;
    bar.dataset.fsAc = "online-bar";
    const toolbar = document.getElementById(TOOLBAR_ID);
    if (toolbar && toolbar.parentElement === table) table.insertBefore(bar, toolbar);
    else table.insertBefore(bar, table.firstElementChild);
    return bar;
  }
  function prefetchOnlinePresence(table) {
    getRows(table).forEach((row) => {
      if (row.dataset.fsAcBanned === "1") return;
      loadRowPresence(row);
    });
  }
  function updateOnlineBar() {
    const table = document.querySelector(".data-table--anticheat");
    const bar = document.getElementById(ONLINE_BAR_ID);
    if (!table || !bar) return;
    const rows = getRows(table).filter((row) => row.dataset.fsAcBanned !== "1");
    const onlineRows = rows.filter((row) => row.dataset.fsAcOnline === "1");
    const pending = rows.filter((row) => row.dataset.fsAcOnline === "pending" || !row.dataset.fsAcOnline).length;
    const sig = onlineRows.map((row) => row.dataset.fsAcSid).join(",") + "|" + pending + "|" + rows.length;
    if (bar.dataset.fsAcOnlineSig === sig) return;
    bar.dataset.fsAcOnlineSig = sig;
    bar.innerHTML = "";
    const title = h("span", "fs-ac-online-title");
    title.appendChild(h("span", "fs-ac-online-live-dot"));
    title.appendChild(document.createTextNode("Онлайн сейчас"));
    bar.appendChild(title);
    bar.appendChild(h("span", "fs-ac-online-count", String(onlineRows.length)));
    if (pending > 0) bar.appendChild(h("span", "fs-ac-online-pending", "проверяем ещё " + pending + "…"));
    const list = h("div", "fs-ac-online-list");
    if (!onlineRows.length) {
      list.appendChild(h("span", "fs-ac-online-empty", pending > 0 ? "Ищем игроков в игре…" : "Из текущей страницы сейчас никого нет в игре"));
    } else {
      onlineRows.forEach((row) => {
        const sid = row.dataset.fsAcSid || "";
        const link = row.querySelector(".profile-cell-link");
        const name = norm(link && link.querySelector("p") ? link.querySelector("p").textContent : "") || ("ID " + sid);
        const avatarImg = link ? link.querySelector("img") : null;
        const chip = h("button", "fs-ac-online-chip");
        chip.type = "button";
        chip.dataset.fsAc = "online-chip";
        chip.dataset.fsAcSid = sid;
        if (avatarImg && avatarImg.getAttribute("src")) {
          const img = document.createElement("img");
          img.src = avatarImg.getAttribute("src");
          img.alt = "";
          img.loading = "lazy";
          chip.appendChild(img);
        }
        chip.appendChild(h("span", "fs-ac-online-chip-name", name));
        const pres = presenceCache.get(sid);
        chip.title = "Показать в таблице" + (pres && pres.serverName ? " · " + pres.serverName : "");
        chip.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (row.classList.contains("fs-ac-row--filtered")) row.classList.remove("fs-ac-row--filtered");
          try { row.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) { try { row.scrollIntoView(); } catch (_) {} }
          row.classList.remove("fs-ac-row--flash");
          void row.offsetWidth;
          row.classList.add("fs-ac-row--flash");
          setTimeout(() => { try { row.classList.remove("fs-ac-row--flash"); } catch (_) {} }, 1500);
        });
        list.appendChild(chip);
      });
    }
    bar.appendChild(list);
  }

  function isSiteBansTabActive() {
    const picked = document.querySelectorAll(".picker-choose.picked");
    for (let i = 0; i < picked.length; i++) {
      const text = norm(picked[i].textContent || "");
      if (/^баны(?:\s|\(|$)/i.test(text)) return true;
    }
    return false;
  }
  function applyFilters() {
    const table = document.querySelector(".data-table--anticheat");
    if (!table) return;
    const rows = getRows(table);
    const effectiveHideBanned = hideBanned && !isSiteBansTabActive();
    rows.forEach((row) => {
      let show = true;
      // Скрываем забаненные аккаунты (кроме вкладки «Баны», где они и нужны)
      if (effectiveHideBanned && row.dataset.fsAcBanned === "1") show = false;
      if (filterOnline && row.dataset.fsAcOnline !== "1") show = false;
      if (filterSuspect && row.dataset.fsAcActionable !== "1") show = false;
      row.classList.toggle("fs-ac-row--filtered", !show);
    });
    // Если включён фильтр «Только онлайн», проверяем статус всех подходящих строк.
    if (filterOnline) {
      rows.forEach((row) => {
        if (row.dataset.fsAcBanned === "1") return;
        if (filterSuspect && row.dataset.fsAcActionable !== "1") return;
        if (row.dataset.fsAcPresenceRequested !== "1") loadRowPresence(row);
      });
    }
  }
  function refreshToolbar() {
    const table = document.querySelector(".data-table--anticheat");
    const bar = document.getElementById(TOOLBAR_ID);
    if (!table || !bar) return;
    const rows = getRows(table);
    if (!rows.length) return;
    const siteBansTab = isSiteBansTabActive();
    const effectiveHideBanned = hideBanned && !siteBansTab;
    const online = rows.filter((r) => r.dataset.fsAcOnline === "1").length;
    const pending = rows.filter((r) => r.dataset.fsAcOnline === "pending").length;
    const actionable = rows.filter((r) => r.dataset.fsAcActionable === "1").length;
    const bannedCount = rows.filter((r) => r.dataset.fsAcBanned === "1").length;
    const filtered = rows.filter((r) => r.classList.contains("fs-ac-row--filtered")).length;
    const visible = rows.length - filtered;
    const stats = bar.querySelector('[data-fs-ac="stats"]');
    if (stats) {
      let text = "Онлайн: " + online + (pending ? " (+" + pending + " провер.)" : "") + " · Подозрений без бана: " + actionable;
      if (effectiveHideBanned && bannedCount > 0) text += " · Скрыто банов: " + bannedCount;
      if (filterOnline || filterSuspect || effectiveHideBanned) text += " · Показано: " + visible + " из " + rows.length;
      if (visible === 0) text += siteBansTab ? " · На вкладке «Баны» фильтры скрыли все строки" : " · Все записи на странице скрыты";
      stats.textContent = text;
    }
    const onlineBtn = bar.querySelector('[data-fs-ac="filter-online"]');
    if (onlineBtn) {
      onlineBtn.classList.toggle("is-active", filterOnline);
      onlineBtn.setAttribute("aria-pressed", filterOnline ? "true" : "false");
    }
    const suspectBtn = bar.querySelector('[data-fs-ac="filter-suspect"]');
    if (suspectBtn) {
      suspectBtn.classList.toggle("is-active", filterSuspect);
      suspectBtn.setAttribute("aria-pressed", filterSuspect ? "true" : "false");
    }
    const bannedBtn = bar.querySelector('[data-fs-ac="filter-banned"]');
    if (bannedBtn) {
      bannedBtn.classList.toggle("is-active", hideBanned);
      bannedBtn.setAttribute("aria-pressed", hideBanned ? "true" : "false");
    }
  }
  function teardown() {
    if (rowIo) {
      try { rowIo.disconnect(); } catch (_) {}
      rowIo = null;
    }
    const toolbar = document.getElementById(TOOLBAR_ID);
    if (toolbar) toolbar.remove();
    document.querySelectorAll('[data-fs-ac="player-wrap"]').forEach((wrap) => {
      const parent = wrap.parentElement;
      const link = wrap.querySelector("a.profile-cell-link");
      if (parent && link) parent.insertBefore(link, wrap);
      wrap.remove();
    });
    document.querySelectorAll('[data-fs-ac="hits"]').forEach((el) => el.remove());
    const onlineBar = document.getElementById(ONLINE_BAR_ID);
    if (onlineBar) onlineBar.remove();
    document.querySelectorAll(".fs-ac-row").forEach((row) => {
      row.classList.remove("fs-ac-row", "fs-ac-row--actionable", "fs-ac-row--banned", "fs-ac-row--many-hits", "fs-ac-row--online", "fs-ac-row--filtered", "fs-ac-row--flash");
      delete row.dataset.fsAcSid;
      delete row.dataset.fsAcEnhanced;
      delete row.dataset.fsAcKind;
      delete row.dataset.fsAcActionable;
      delete row.dataset.fsAcBanned;
      delete row.dataset.fsAcHits;
      delete row.dataset.fsAcOnline;
      delete row.dataset.fsAcObserved;
      delete row.dataset.fsAcDataRequested;
      delete row.dataset.fsAcPresenceRequested;
      delete row.dataset.fsAcChecksRequested;
    });
  }

  // ---------- Основной проход ----------
  function run() {
    if (!enabled) return;
    if (!isAnticheatPage()) {
      const oldBar = document.getElementById(TOOLBAR_ID);
      if (oldBar) oldBar.remove();
      return;
    }
    ensureStyles();
    const table = document.querySelector(".data-table--anticheat");
    if (!table) return;
    table.querySelectorAll(".data-table__row").forEach((row) => {
      try { enhanceRow(row); } catch (err) { console.warn("[Fear Studio] anticheat row:", err); }
    });
    ensureToolbar(table);
    ensureOnlineBar(table);
    prefetchOnlinePresence(table);
    applyFilters();
    refreshToolbar();
    updateOnlineBar();
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      run();
    });
  }
  function startObserver() {
    const root = document.documentElement || document.body;
    if (!root || typeof MutationObserver !== "function") return;
    const observer = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const nodes = mutations[i].addedNodes;
        for (let j = 0; j < nodes.length; j++) {
          const n = nodes[j];
          if (!(n instanceof Element)) continue;
          if (n.id && n.id.startsWith("fs-")) continue;
          if (n.closest && n.closest("#fs-anticheat-toolbar, [data-fs-ac], .fs-ac-presence")) continue;
          schedule();
          return;
        }
      }
    });
    observer.observe(root, { childList: true, subtree: true });
  }

  try {
    const origPush = history.pushState;
    history.pushState = function (...args) {
      const res = origPush.apply(this, args);
      setTimeout(schedule, 60);
      setTimeout(schedule, 300);
      return res;
    };
    const origReplace = history.replaceState;
    history.replaceState = function (...args) {
      const res = origReplace.apply(this, args);
      setTimeout(schedule, 60);
      setTimeout(schedule, 300);
      return res;
    };
  } catch (_) {}
  window.addEventListener("popstate", () => { setTimeout(schedule, 60); setTimeout(schedule, 300); });
  window.addEventListener("hashchange", schedule);

  loadSettings();
  startObserver();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedule, { once: true });
  } else {
    schedule();
  }
  setInterval(() => {
    if (isAnticheatPage() && !document.hidden) schedule();
  }, 2200);

  window.FearStudioAnticheat = {
    refresh: schedule,
    clearPresenceCache: () => { presenceCache.clear(); schedule(); },
    clearChecksCache: () => { checksCache.clear(); schedule(); },
    setOnlineFilter: (value) => { filterOnline = !!value; applyFilters(); refreshToolbar(); },
    setSuspectFilter: (value) => { filterSuspect = !!value; applyFilters(); refreshToolbar(); },
    setHideBanned: (value) => { hideBanned = !!value; applyFilters(); refreshToolbar(); }
  };
})();
