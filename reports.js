// ============================================================
// Fear Studio — улучшение страницы репортов (/admin/reports)
//  1) Кнопка «Ещё» рядом с «Принять»: участники репорта (отправитель и
//     нарушитель) со SteamID и ссылками на профили + история чата.
//  2) Компактный бокс альт-аккаунтов под каждым репортом:
//       • есть активный бан у альта  → красное свечение
//       • 5 и более альт-аккаунтов   → жёлтое свечение
//  3) Автопроверка истории чата на правила 2.14, 2.4, 2.3, 2.2, 2.16, 2.1:
//     поп-ап «Нарушено правило …» с цитатой сообщения, баннеры в модалке,
//     полная сводка по всем репортам (включая баны альтов) и фильтр над списком.
//  4) Бейдж должности нарушителя (Админ / Админ+ / Спонсор / Модератор …).
//  5) Report spam (3+ жалобы одного отправителя на одного игрока).
// ============================================================
(() => {
  "use strict";
  if (window.__FEAR_STUDIO_REPORTS__) return;
  window.__FEAR_STUDIO_REPORTS__ = true;

  const SITE = "https://fearproject.ru";
  const DEFAULT_AVATAR = "https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg";
  const REPORTS_TTL = 8000;
  const DETAIL_TTL = 3 * 60 * 1000;
  const RULE_CACHE_TTL = 10 * 60 * 1000;
  const ALT_TTL = 10 * 60 * 1000;
  // Короткая память между заходами: кэш проверок хранится в localStorage 10 минут,
  // чтобы после выхода из админки/с сайта не сканировать те же репорты заново.
  const SCAN_CACHE_KEY = "fearStudioScanCache.v1";
  const SCAN_CACHE_PERSIST_TTL = 10 * 60 * 1000;
  const SCAN_CACHE_MAX_ALT = 140;
  const SCAN_CACHE_MAX_RULES = 220;
  const PRESENCE_TTL = 30 * 1000;
  const SERVERS_MAP_TTL = 5 * 60 * 1000;
  const FEATURE_DEFAULTS = {
    moreButton: true,
    altBoxes: true,
    summary: true,
    rulePills: true,
    spamPills: true,
    roleBadges: true,
    anticheat: true
  };
  const ALT_CONCURRENCY = 1;
  const ALT_VISIBLE_LIMIT = 6;
  const STYLE_ID = "fs-reports-style";
  const MODAL_ID = "fs-more-modal";
  const RULE_CONCURRENCY = 2;
  const RULE_WINDOW_HOURS = 72;
  const REPORT_SPAM_THRESHOLD = 3;
  const ROLE_TTL = 5 * 60 * 1000;
  const REMOTE_CACHE_KEY = "fearStudioRemoteConfig.v1";
  const REMOTE_CONFIG_TTL = 6 * 60 * 60 * 1000;
  // Единый планировщик запросов к API: не чаще одного запроса за раз
  // + пауза между запросами + авто-ожидание при 429 (rate limit).
  const API_MIN_INTERVAL = 650;
  const API_COOLDOWN_BASE = 12000;
  const API_COOLDOWN_MAX = 45000;
  const API_RETRIES = 3;
  const API_TIMEOUT = 15000;

  // ---------- state ----------
  let reportsCache = { ts: 0, list: null, promise: null };
  const detailCache = new Map();
  const detailInflight = new Map();
  const altCache = new Map(); // steamid -> { ts, result }
  const altInflight = new Map();
  const ruleCache = new Map(); // reportId -> { ts, analysis }
  const roleCache = new Map(); // steamid -> { ts, role }
  const roleInflight = new Map();
  const ruleQueue = [];
  let ruleActive = 0;
  const expandedAlts = new Set();
  let altActive = 0;
  const altQueue = [];
  let modalState = null; // { overlay, reports, activeId, detail, ... }
  let lastFocus = null;
  let io = null;
  let scheduled = false;
  let reportFilter = ""; // "" | "2.14" | "2.4" | "2.3" | "2.2" | "2.16" | "2.1" | "spam" | "altban"
  let summaryRaf = 0;
  let summarySig = "";
  let altJobSeq = 0;
  let ruleJobSeq = 0;
  let persistTimer = 0;
  let lastRemoteConfigSig = "";
  let rowsInitialized = false;
  let featureFlags = Object.assign({}, FEATURE_DEFAULTS);
  const presenceCache = new Map(); // steamid -> { ts, online, unknown, serverId, serverName }
  const presenceInflight = new Map();
  let presenceIo = null;
  let serversMapCache = { ts: 0, map: new Map(), promise: null };
  // Удалённая конфигурация (общая для всех пользователей расширения)
  let remoteRulePatterns = { "2.14": [], "2.4": [], "2.3": [], "2.2": [], "2.16": [], "2.1": [] };
  let remoteRuleWindowHours = RULE_WINDOW_HOURS;
  let remoteSpamThreshold = REPORT_SPAM_THRESHOLD;
  const remoteDisabledRules = new Set();
  // Сообщения отправителя (если у аккаунта есть доступ к общему журналу чата)
  let senderChatSupported = true;
  const senderChatCache = new Map();

  // ---------- API rate limiter ----------
  const apiHigh = [];
  const apiLow = [];
  let apiBusy = false;
  let apiNextAt = 0;
  let apiPausedUntil = 0;
  let apiBackoff = 0;
  let rateNoticeEl = null;
  let rateNoticeTimer = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- удалённая конфигурация правил ----------
  function compileRemotePatterns(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    list.forEach((src) => {
      if (typeof src !== "string" || !src.trim() || src.length > 500) return;
      try { out.push(new RegExp(src, "u")); }
      catch (_) { try { out.push(new RegExp(src)); } catch (_) {} }
    });
    return out;
  }
  function applyRemoteConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    const extra = (cfg.extraPatterns && typeof cfg.extraPatterns === "object") ? cfg.extraPatterns : (cfg.patterns && typeof cfg.patterns === "object" ? cfg.patterns : {});
    ["2.14", "2.4", "2.3", "2.2", "2.16", "2.1"].forEach((ruleId) => {
      remoteRulePatterns[ruleId] = compileRemotePatterns(extra[ruleId] || extra["rule" + ruleId] || []);
    });
    remoteDisabledRules.clear();
    if (Array.isArray(cfg.disabledRules)) {
      cfg.disabledRules.forEach((r) => { if (RULES[r]) remoteDisabledRules.add(String(r)); });
    }
    const hours = Number(cfg.ruleWindowHours);
    if (Number.isFinite(hours) && hours >= 1 && hours <= 24 * 30) remoteRuleWindowHours = hours;
    const spam = Number(cfg.reportSpamThreshold);
    if (Number.isFinite(spam) && spam >= 2 && spam <= 50) remoteSpamThreshold = Math.floor(spam);
    const configSig = [
      ["2.14", "2.4", "2.3", "2.2", "2.16", "2.1"].map((r) => r + ":" + remoteRulePatterns[r].map((re) => re.source + "/" + re.flags).join(",")).join("|"),
      Array.from(remoteDisabledRules).sort().join(","),
      remoteRuleWindowHours,
      remoteSpamThreshold
    ].join(";");
    if (configSig !== lastRemoteConfigSig) {
      const hadConfig = !!lastRemoteConfigSig;
      lastRemoteConfigSig = configSig;
      // Сбрасываем кэш правил только если конфигурация реально изменилась.
      ruleCache.clear();
      if (hadConfig) {
        schedulePersistCaches();
        schedule();
      }
    }
  }
  function loadRemoteConfig(force) {
    if (window.__FEAR_STUDIO_NO_REMOTE__ === true) return Promise.resolve();
    const url = typeof window.FEAR_STUDIO_REMOTE_CONFIG_URL === "string" ? window.FEAR_STUDIO_REMOTE_CONFIG_URL.trim() : "";
    if (!url) return Promise.resolve();
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(REMOTE_CACHE_KEY) || "null"); } catch (_) {}
    if (cached && cached.config) {
      applyRemoteConfig(cached.config);
      if (!force && Date.now() - Number(cached.ts || 0) < REMOTE_CONFIG_TTL) {
        return Promise.resolve();
      }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    return fetch(url, { method: "GET", cache: "no-store", credentials: "omit", signal: controller.signal })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((cfg) => {
        if (!cfg || typeof cfg !== "object") return;
        applyRemoteConfig(cfg);
        try { localStorage.setItem(REMOTE_CACHE_KEY, JSON.stringify({ ts: Date.now(), config: cfg })); } catch (_) {}
        schedule();
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
  }

  function apiFetch(url, opts) {
    const priority = !!(opts && opts.priority);
    return new Promise((resolve, reject) => {
      const job = { url, priority, retriesLeft: API_RETRIES, resolve, reject };
      (priority ? apiHigh : apiLow).push(job);
      pumpApi();
    });
  }
  function pumpApi() {
    if (apiBusy) return;
    const job = apiHigh.shift() || apiLow.shift();
    if (!job) return;
    apiBusy = true;
    const wait = Math.max(0, apiNextAt - Date.now(), apiPausedUntil - Date.now());
    setTimeout(() => runApiJob(job), wait);
  }
  async function apiRawFetch(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT);
    try {
      return await fetch(url, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }
  async function runApiJob(job) {
    let resp = null;
    try {
      while (true) {
        const spacing = apiNextAt - Date.now();
        if (spacing > 0) await sleep(spacing);
        const pause = apiPausedUntil - Date.now();
        if (pause > 0) {
          updateRateNotice();
          await sleep(pause);
        }
        try {
          resp = await apiRawFetch(job.url);
        } catch (netErr) {
          if (job.retriesLeft > 0) {
            job.retriesLeft -= 1;
            apiNextAt = Math.max(apiNextAt, Date.now() + 1800);
            continue;
          }
          throw netErr;
        }
        if (resp.status === 429) {
          apiBackoff = Math.min(apiBackoff + 1, 4);
          const retryAfterRaw = Number(resp.headers.get("retry-after"));
          const retryAfterMs = Number.isFinite(retryAfterRaw) && retryAfterRaw > 0 ? retryAfterRaw * 1000 : 0;
          const cooldown = Math.min(API_COOLDOWN_MAX, Math.max(API_COOLDOWN_BASE * Math.pow(1.6, apiBackoff - 1), retryAfterMs));
          apiPausedUntil = Math.max(apiPausedUntil, Date.now() + cooldown + Math.random() * 700);
          updateRateNotice();
          if (job.retriesLeft > 0) {
            job.retriesLeft -= 1;
            continue;
          }
          const err = new Error("rate_limited");
          err.status = 429;
          err.rateLimited = true;
          err.retryAfterMs = cooldown;
          throw err;
        }
        if ((resp.status === 502 || resp.status === 503 || resp.status === 504) && job.retriesLeft > 0) {
          job.retriesLeft -= 1;
          apiNextAt = Math.max(apiNextAt, Date.now() + 2500);
          continue;
        }
        apiBackoff = 0;
        updateRateNotice();
        job.resolve(resp);
        return;
      }
    } catch (err) {
      job.reject(err);
    } finally {
      if (resp && resp.status !== 429) apiNextAt = Math.max(apiNextAt, Date.now() + API_MIN_INTERVAL);
      else apiNextAt = Math.max(apiNextAt, Date.now() + 400);
      apiBusy = false;
      pumpApi();
    }
  }
  function updateRateNotice() {
    const remaining = apiPausedUntil - Date.now();
    if (!document.body) return;
    if (remaining > 300) {
      if (!rateNoticeEl || !rateNoticeEl.isConnected) {
        rateNoticeEl = document.createElement("div");
        rateNoticeEl.id = "fs-rate-notice";
        rateNoticeEl.setAttribute("role", "status");
        document.body.appendChild(rateNoticeEl);
      }
      rateNoticeEl.style.display = "block";
      rateNoticeEl.textContent = "Fear Studio: сайт ограничил запросы (429) — ждём " + Math.ceil(remaining / 1000) + " с…";
      clearTimeout(rateNoticeTimer);
      rateNoticeTimer = setTimeout(updateRateNotice, 500);
    } else if (rateNoticeEl) {
      rateNoticeEl.style.display = "none";
    }
  }
  function friendlyApiError(err) {
    if (err && (err.rateLimited || err.status === 429 || err.message === "rate_limited")) {
      return "Слишком много запросов к сайту (429). Подождите немного — данные загрузятся автоматически.";
    }
    return err && err.message ? err.message : "Ошибка загрузки";
  }

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function svgIcon(paths, size) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    if (size) { svg.setAttribute("width", size); svg.setAttribute("height", size); }
    const parts = Array.isArray(paths) ? paths : [paths];
    svg.innerHTML = parts.join("");
    return svg;
  }
  const ICON = {
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.5 3.1 8.3 7.5 9.5 4.4-1.2 7.5-5 7.5-9.5V6L12 3Z"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    flag: '<path d="M5 21V4M5 5h11l-2 4 2 4H5"/>',
    ticket: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4Z"/><path d="M13 5v14" stroke-dasharray="2 3"/>',
    refresh: '<path d="M20 7v5h-5"/><path d="M4.9 9a7.5 7.5 0 0 1 12.4-2L20 12"/><path d="M4 17v-5h5"/><path d="M19.1 15a7.5 7.5 0 0 1-12.4 2L4 12"/>'
  };

  // ---------- helpers ----------
  function normText(s) {
    return String(s || "").replace(/\s+/g, " ").trim();
  }
  function normalizeSteamId(value) {
    const id = String(value || "").trim();
    return /^7656119\d{10}$/.test(id) ? id : "";
  }
  function parseTime(raw) {
    if (raw === null || raw === undefined || raw === "") return null;
    if (typeof raw === "number") {
      const ms = raw > 1e12 ? raw : raw * 1000;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const str = String(raw).trim();
    if (/^\d{9,13}$/.test(str)) {
      const n = Number(str);
      const d = new Date(n > 1e12 ? n : n * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function fmtDateTime(raw) {
    // Всегда показываем год, чтобы было видно, что сообщение не из прошлого года.
    const d = parseTime(raw);
    if (!d) return "—";
    try {
      return d.toLocaleString("ru-RU", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit"
      });
    } catch (_) {
      return d.toLocaleString("ru-RU");
    }
  }
  function fmtTime(raw) {
    const d = parseTime(raw);
    if (!d) return "";
    try {
      return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    } catch (_) { return ""; }
  }
  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function avatarUrl(url) {
    return (url && /^https?:\/\//i.test(url)) ? url : DEFAULT_AVATAR;
  }
  function absoluteUrl(path) {
    return /^https?:\/\//i.test(path) ? path : SITE + path;
  }

  async function copyText(text, btn) {
    const value = String(text || "");
    if (!value) return;
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      }
    } catch (_) { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch (_) { ok = false; }
    }
    if (btn) {
      const oldTitle = btn.getAttribute("title") || "Скопировать";
      btn.classList.toggle("is-copied", ok);
      btn.innerHTML = "";
      btn.appendChild(svgIcon(ok ? ICON.check : ICON.close, 14));
      btn.setAttribute("title", ok ? "Скопировано" : "Не удалось скопировать");
      setTimeout(() => {
        if (!btn.isConnected) return;
        btn.classList.remove("is-copied");
        btn.innerHTML = "";
        btn.appendChild(svgIcon(ICON.copy, 14));
        btn.setAttribute("title", oldTitle);
      }, 1400);
    }
  }

  // ============================================================
  // Правила сервера: 2.14, 2.4, 2.3, 2.2, 2.16, 2.1
  // Порядок RULE_ORDER — по тяжести наказания (приоритет при выборе
  // одного правила для сообщения).
  // ============================================================
  const RULES = {
    "2.14": { id: "2.14" },
    "2.4": { id: "2.4" },
    "2.3": { id: "2.3" },
    "2.2": { id: "2.2" },
    "2.16": { id: "2.16" },
    "2.1": { id: "2.1" }
  };
  const RULE_ORDER = ["2.14", "2.4", "2.3", "2.2", "2.16", "2.1"];

  // --- 2.2: родные + негатив ---
  const RULE22_FAMILY_RES = [
    /^мам(а|ы|е|у|ой|ка|ки|ке|ку|кой|очка|очки|очке|очку|очкой|аша|аши|аше|ашу|ашей|ан|ана|ану|аном)?$/,
    /^мать$/,
    /^матер(и|ью|ин[а-я]*)?$/,
    /^родител[а-я]*$/,
    /^родн(ые|ых|ым|ыми|ю|я|и|ей)$/,
    /^родственник[а-я]*$/,
    /^родственниц[а-я]*$/,
    /^отц(а|у|ом|е)?$/,
    /^отчим[а-я]*$/,
    /^пап(а|ы|е|у|ой|ка|ки|ке|ку|кой)?$/,
    /^бат(я|и|е|ю|ей|ька|ьки|ьке|ьку|ькой)?$/,
    /^брат(а|у|ом|е|ья|ьев|ьям|ьями|ишка|ишки|ишке|ишку|ишкой|ан|ана|ану|аном)?$/,
    /^сестр(а|ы|е|у|ой|ен|ам|ами|ах|ичка|ички|ичке|ичку|ичкой)?$/,
    /^сын(а|у|ом|е|овья|овей|овьям|овьями|овьях|ок|ка|ку|ком|ке|уля|ули|уле|улю|улей|ишка|ишки|ишке|ишку|ишкой)?$/,
    // Опечатки/искажения «сын»: «сфынн», «сфын», «свын», «сфин» и их падежи
    /^с[фв]ын[а-я]*$/,
    /^сфин(?:ок|ка|ку|ком|ке|уля|ули|уле|улю|улей|а|у|ом|е|ы|ов)?$/,
    /^доч(ь|ери|ерью|ка|ки|ке|ку|кой|енька|еньки|еньке|еньку|енькой|урка|урки|урке|урку|уркой)?$/,
    /^дет(и|ей|ям|ьми|ях|ок|ки|кам|ками|ках)$/,
    /^ребен(ок|ка|ку|ком|ке|ки|ков|кам|ками|ках)$/,
    /^дитя$/,
    /^чад(о|а|у|ом|е|ы|ам|ами|ах)?$/,
    /^отпрыск(а|у|ом|е|и|ов)?$/,
    /^предк(и|ов|ам|ами|ах)$/,
    /^родак(и|ов|ам|ами|ах)?$/,
    /^жен(а|ы|е|у|ой|ам|ами|ах)?$/,
    /^муж(а|у|ем|е|ья|ей|ьям|ьями)?$/,
    /^семь(я|и|е|ю|ей|ям|ями|ях)$/,
    /^семейн[а-я]*$/,
    /^дед(а|у|ом|е|ушка|ушки|ушке|ушку|ушкой)?$/,
    /^баб(а|ы|е|у|ой|ушка|ушки|ушке|ушку|ушкой|ка|ки|ке|ку|кой)?$/,
    /^тещ(а|и|е|у|ей)?$/,
    /^тест(ь|я|ю|ем|е)$/,
    /^свекр(овь|ови|овью|овя|овью)?$/,
    /^свекор$/,
    /^зят(ь|я|ю|ем|е)?$/,
    /^невестк(а|и|е|у|ой)?$/,
    /^племянник[а-я]*$/,
    /^племянниц[а-я]*$/,
    /^дяд(я|и|е|ю|ей|ька|ьки|ьке|ьку|ькой)?$/,
    /^тет(я|и|е|ю|ей|ька|ьки|ьке|ьку|ькой)?$/
  ];

  const RULE22_NEGATIVE_RES = [
    /^(хуй|хуя|хую|хуем|хуе|хуё|хуи|хуйн|нахуй|нихуя|похуй|хуев|хуёв|хуйло|хуйня)/,
    /^пизд/,
    /^(?:бля[дт][а-я]*|бля)$/,
    /^(еба|ебу|ебал|ебет|ебёт|ебл|ебан|ебуч|ебну|ебись|еби|заеб|уеб|выеб|наеб|отъеб|поеб|долбоеб|мудоеб|долбоёб|разъеб|съеб|подъеб|проеб|ебнут)/,
    /^сук(а|и|е|у|ой|ин)?$/,
    /^шлюх/,
    /^проститут/,
    /^твар/,
    /^мраз/,
    /^урод/,
    /^ублюд/,
    /^вырод/,
    /^гнид/,
    /^свин/,
    /^скот/,
    /^чмо/,
    /^(пидор|пидар|педик|гом(ик|осек))/,
    /^насил/,
    /^трах/,
    /^(даун|дебил|идиот|дурак|дура|кретин|имбецил|олигофрен|аутист)/,
    /^(лох|лошар)/,
    /^отброс/,
    /^мусор/,
    /^животн/,
    /^(сдох|сдохн|умер|умр|уби|убью|зареж|пореж|повесь|удав)/,
    /^(гроб|кладбищ|могил|похорон|смерт)/,
    /^(рак|раком|онколог)/,
    /^(псих|шизофрен)/,
    /^(калек|инвалид)/,
    /^(хер|хрен)/,
    /^(воня|вонь)/,
    /^алкоголик[а-я]*$/,
    /^наркоман[а-я]*$/,
    /^бросил[а-я]*$/,
    /^продал[а-я]*$/,
    /^спил(ся|ась|ись|ся)$/,
    /^туп(ой|ая|ое|ые|ых|ым|ыми|ую|а)?$/
  ];

  const RULE22_PHRASE_RES = [
    /(?:^|\s)(?:твою|твоей|твоих|твоим|твои|вашу|вашей|ваших|вашим|ваши|его|ее|их)\s+(?:мать|маму|мамку|мамашу|матерь|матери|родителей|родителям|родню|родных|семью|отца|батю|брата|сестру|жену|дочь|сына|деда|бабушку|дедушку|бабу)(?=\s|$)/,
    /(?:^|\s)(?:мать|маму|мамку|мамашу|матерь|матери|родителей|родню|родных|семью|отца|батю|брата|сестру|жену|дочь|сына|деда|бабушку|дедушку|бабу)\s+(?:твою|твоей|твоих|твоим|твои|вашу|вашей|ваших|вашим|ваши|его|ее|их)(?=\s|$)/,
    /(?:^|\s)(?:твоя|твой|твое|твои|ваша|ваш|ваше|ваши|его|ее|их)\s+(?:мать|мама|мамка|мамаша|матушка|отец|батя|брат|сестра|жена|дочь|сын|родители|родня|семья)\s+(?:шлюха|проститутка|тварь|мразь|урод|гнида|свинья|собака|дура|идиотка|дебилка)(?=\s|$)/,
    /(?:^|\s)(?:мать|мамка|мамаша|матушка|мама)\s+(?:твоя|твоей|твою|ваша|вашей|вашу|его|ее|их)\s+(?:шлюха|проститутка|тварь|мразь|урод|гнида|свинья|собака|дура|идиотка|дебилка)(?=\s|$)/,
    /(?:^|\s)(?:сдохни|сдохла|сдохнет|умерла|умер|умри|повесься|убейся)\s+(?:твоя\s+)?(?:мать|мама|мамка|мамаша|матушка|родители|родня|семья|отец|батя|брат|сестра|жена|дочь|сын)(?=\s|$)/,
    /(?:^|\s)(?:мать|мамку|маму|мамашу|родителей|родню|семью|отца|батю|брата|сестру|жену|дочь|сына)\s+(?:в|на)\s+(?:гроб|кладбище|могилу|хуй|хер)(?=\s|$)/,
    /(?:^|\s)(?:мать|мамка|мама|мамаша|матушка|отец|батя|брат|сестра|жена|дочь|сын|родители|родня|семья)\s+(?:твоя|твоей|твою|ваша|вашей|вашу|его|ее|их)\s+(?:шлюха|проститутка|тварь|мразь|урод|гнида|свинья|собака|дура|идиотка|дебилка)(?=\s|$)/,
    /(?:^|\s)(?:твои|твоих|твоей|твоя|твой|ваши|ваших|ваша|ваш|его|ее|их)\s+(?:родители|родня|семья|мать|мама|отец|батя|брат|сестра|жена|дочь|сын)\s+(?:тебя\s+)?(?:не\s+хотели|не\s+хотел|не\s+хотела|не\s+любят|не\s+любит|бросил[а-я]*|продал[а-я]*|спил[а-я]*|алкоголик[а-я]*|наркоман[а-я]*|туп(?:ой|ая|ые)?)(?=\s|$)/,
    /(?:^|\s)(?:твоя|твой|твое|твои|ваша|ваш|ваше|ваши)\s+(?:мать|мама|мамка|мамаша|матушка|отец|батя|брат|сестра|жена|дочь|сын|родители|родня|семья)\s+(?:умерла|умер|сдохла|сдох|сдохнет|умрет|умри|повесилась|повесься)(?=\s|$)/,
    /(?:^|\s)(?:умерла|умер|сдохла|сдох|сдохнет|умрет|повесилась|повесься)\s+(?:твоя\s+|ваша\s+|его\s+|ее\s+)?(?:мать|мама|мамка|мамаша|матушка|отец|батя|брат|сестра|жена|дочь|сын|родители|родня|семья)(?=\s|$)/,
    // «сукин сын», «сын шлюхи» и т.п. — оскорбление через родителей → 2.2
    /(?:^|\s)(?:сукин\s+сын|сукин\s+ты\s+сын|сукины\s+дети|сукиного\s+сына|сукиному\s+сыну|сукиным\s+сыном|сукином\s+сыне)(?=\s|$)/,
    /(?:^|\s)(?:сын|дочь|сынок|дочка|сынуля|доченька)\s+(?:шлюхи|суки|проститутки|бляди|твари)(?=\s|$)/
  ];

  // Эти слова-родственники часто используются как дружеское обращение
  // («брат, ты даун»), поэтому для пары «родня + негатив» требуем
  // притяжательное местоимение (твой/ваш/его/её/их) — иначе это 2.1, не 2.2.
  const RULE22_PAIR_REQUIRE_POSSESSIVE = new Set([
    "брат", "брата", "брату", "братом", "брате", "братья", "братьев", "братьям", "братьями",
    "братишка", "братишки", "братишке", "братишку", "братишкой", "братан", "братана", "братану", "братаном",
    "сестра", "сестры", "сестре", "сестру", "сестрой", "сестренка", "сестренки", "сестренке", "сестренку", "сестренкой",
    "сын", "сына", "сыну", "сыном", "сыне", "сыновья", "сыновей",
    "дочь", "дочери", "дочерью", "дочка", "дочки", "дочке", "дочку", "дочкой",
    "жена", "жены", "жене", "жену", "женой", "муж", "мужа", "мужу", "мужем", "муже",
    "отец", "отца", "отцу", "отцом", "отце", "отчим", "отчима", "отчиму", "отчимом",
    "папа", "папы", "папе", "папу", "папой", "папка", "папки", "папке", "папку", "папкой",
    "дед", "деда", "деду", "дедом", "деде", "дедушка", "дедушки", "дедушке", "дедушку", "дедушкой",
    "бабушка", "бабушки", "бабушке", "бабушку", "бабушкой", "баба", "бабы", "бабе", "бабу", "бабой",
    "теща", "тещи", "теще", "тещу", "тещей", "тесть", "тестя", "тестю", "тестем",
    "свекровь", "свекрови", "свекровью", "свекор", "свекра", "свекру", "свекром",
    "зять", "зятя", "зятю", "зятем", "зете", "невестка", "невестки", "невестке", "невестку", "невесткой",
    "племянник", "племянника", "племяннику", "племянником", "племянница", "племянницы", "племяннице", "племянницу", "племянницей",
    "дядя", "дяди", "дяде", "дядю", "дядей", "дьдя", "тетя", "тети", "тете", "тетю", "тетей"
  ]);

  // «сын хуесоса», «дочь блядь», «сынок пидораса» и т.п. — оскорбление через
  // родителей/ребёнка → 2.2, даже без притяжательного местоимения.
  const RULE22_OFFSPRING_WORDS = new Set([
    "сын", "сына", "сыну", "сыном", "сыне", "сынок", "сынка", "сынку", "сынком", "сынке",
    "сынуля", "сынули", "сынуле", "сынулю", "сынулей", "сынишка", "сынишки", "сынишке", "сынишку", "сынишкой",
    "дочь", "дочери", "дочерью", "дочка", "дочки", "дочке", "дочку", "дочкой",
    "доченька", "доченьки", "доченьке", "доченьку", "доченькой", "дочурка", "дочурки", "дочурке", "дочурку", "дочуркой"
  ]);

  function isRule22OffspringWord(word) {
    if (!word) return false;
    if (RULE22_OFFSPRING_WORDS.has(word)) return true;
    // Опечатки «сын» → «сфын/сфынн/свын/сфин» (после нормализации повторы схлопываются)
    return /^с[фв]ын[а-я]*$/.test(word) || /^сфин(?:ок|ка|ку|ком|ке|уля|ули|уле|улю|улей|а|у|ом|е|ы|ов)?$/.test(word);
  }
  // Между «сын» и ругательством могут стоять определения: «сын местной шлюхи».
  function isRule22OffspringModifier(word) {
    if (!word || word.length < 3) return false;
    if (/^(?:этот|эта|это|эти|тот|та|то|те|такой|такая|такое|такие|какой|какая|какое|какие|его|ее|их|свой|своя|свое|свои|своего|своей|моей|моего|мой|моя|мое|мои|твой|твоя|твое|твои|твоего|твоей|нашей|нашего|вашей|вашего|этой|этого|той|того)$/.test(word)) return true;
    if (word.length < 4) return false;
    return /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ого|его|ому|ему|ым|им|ых|их|ую|юю|ей|ою|ею|ыми|ими)$/.test(word);
  }

  const RULE_LATIN_MAP = {
    a: "а", b: "б", c: "с", d: "д", e: "е", f: "ф", g: "г", h: "н",
    i: "и", j: "й", k: "к", l: "л", m: "м", n: "п", o: "о", p: "р",
    q: "к", r: "р", s: "с", t: "т", u: "у", v: "в", w: "в", x: "х",
    y: "у", z: "з"
  };
  const RULE_DIGIT_MAP = { 0: "о", 1: "и", 2: "з", 3: "е", 4: "а", 5: "с", 6: "б", 7: "т", 8: "в", 9: "д" };

  function normalizeRuleText(raw) {
    let s = String(raw == null ? "" : raw).toLowerCase().replace(/ё/g, "е");
    s = s.replace(/[a-z]/g, (ch) => RULE_LATIN_MAP[ch] || ch);
    s = s.replace(/[0-9]/g, (ch) => RULE_DIGIT_MAP[ch] || ch);
    s = s.replace(/[@#$]/g, (ch) => (ch === "@" ? "а" : ch === "$" ? "с" : ""));
    s = s.replace(/[^а-я]+/g, " ");
    // «даааун», «сууука», «пииидор» → схлопываем повторы
    s = s.replace(/(.)\1+/g, "$1");
    return s.replace(/\s+/g, " ").trim();
  }
  function tokenizeRuleText(text) {
    const out = [];
    const re = /[а-я]+/g;
    let m;
    while ((m = re.exec(text))) out.push({ word: m[0], start: m.index, end: m.index + m[0].length });
    return out;
  }
  const isRule22FamilyWord = (word) => RULE22_FAMILY_RES.some((re) => re.test(word));
  const isRule22NegativeWord = (word) => RULE22_NEGATIVE_RES.some((re) => re.test(word));

  function findRule22Matches(text) {
    if (!text) return [];
    const found = [];
    const tokens = tokenizeRuleText(text);
    const family = tokens.filter((t) => isRule22FamilyWord(t.word));
    const negative = tokens.filter((t) => isRule22NegativeWord(t.word));
    const positiveBefore = /(?:люблю|любит|любим|любишь|уважаю|уважает|уважаем|целую|обнимаю|спасибо|благодарю|здоровья|привет|поздравляю)\s*$/;

    RULE22_PHRASE_RES.forEach((re) => {
      const m = re.exec(text);
      if (!m || !m[0]) return;
      const before = text.slice(Math.max(0, m.index - 24), m.index);
      if (positiveBefore.test(before)) {
        const from = Math.max(0, m.index - 40);
        const to = Math.min(text.length, m.index + m[0].length + 40);
        const hasNegativeNear = tokens.some((t) => t.start >= from && t.end <= to && isRule22NegativeWord(t.word));
        if (!hasNegativeNear) return;
      }
      found.push(m[0].trim());
    });

    const hasPossessive = /(?:^|\s)(?:тво(?:й|я|е|ю|его|ей|их|им|ими|ем|му)|ваш(?:а|е|у|его|ей|их|им|ими|ем|му)?|его|ее|их|у\s+тебя|у\s+вас|у\s+него|у\s+нее)(?=\s|$)/.test(text);

    if (family.length && negative.length) {
      family.forEach((f) => {
        // «сын хуесоса», «сын местной шлюхи», «сфынн шлюхи» (опечатка):
        // слово-ребёнок + (прилагательное/местоимение) + ругательство → 2.2.
        if (isRule22OffspringWord(f.word)) {
          let hitNeg = null;
          let steps = 0;
          for (const t of tokens) {
            if (t.start < f.end) continue;
            if (t.start - f.end > 48 || steps >= 4) break;
            steps += 1;
            if (t.word === f.word) continue;
            if (isRule22NegativeWord(t.word)) { hitNeg = t; break; }
            if (!isRule22OffspringModifier(t.word)) break;
          }
          if (hitNeg) {
            found.push(`${f.word} … ${hitNeg.word}`);
            return;
          }
        }
        if (RULE22_PAIR_REQUIRE_POSSESSIVE.has(f.word) && !hasPossessive) return;
        const hit = negative.find((n) => {
          if (n.word === f.word) return false;
          const dist = n.start >= f.end ? n.start - f.end : f.start - n.end;
          return dist <= 55;
        });
        if (hit) found.push(`${f.word} … ${hit.word}`);
      });
    }
    remoteRulePatterns["2.2"].forEach((re) => {
      const m = re.exec(text);
      if (m && m[0]) found.push(m[0].trim());
    });
    return [...new Set(found)].slice(0, 6);
  }

  // --- 2.1: оскорбления, буллинг, угрозы, сексизм ---
  const RULE21_STRONG_RES = [
    /^даун(а|у|ом|е|ы|ов|енок|енка|ята)?$/,
    /^пизд(а|ы|е|у|ой)$/,
    /^пиздюк/,
    /^пиздючк/,
    /^пиздюлин/,
    /^пизденыш/,
    /^пизд(?:а|о)бол/,
    /^еблец/,
    /^ебанашк/,
    /^ебач(а|у|ом|е|и|ей)?$/,
    /^гандон/,
    /^гондон/,
    /^блядин(а|ы|е|у|ой)?$/,
    /^утыр(ок|ка|ку|ком|ке|ки|ков)?$/,
    /^упыр(ь|я|ю|ем|е|и|ей)?$/,
    /^хуеплет/,
    /^хуеглот/,
    /^чурк(а|и|е|у|ой)?$/,
    /^чурбан(а|у|ом|е|ы|ов)?$/,
    /^шизоид/,
    /^дебил/,
    /^идиот(а|у|ом|е|ы|ов|ка|ки|ке|ку|кой|изм)?$/,
    /^идиотк/,
    /^идиотск/,
    /^кретин/,
    /^имбецил/,
    /^олигофрен/,
    /^аутист(а|у|ом|е|ы|ов|ка|ки|ке|ку|кой)?$/,
    /^лох(а|у|ом|е|и|ов|ушка|ушки|ушке|ушку|ушкой)?$/,
    /^лошар/,
    /^чмо/,
    /^чмошник/,
    /^урод(а|у|ом|е|ы|ов|ина|ине|ину|иной|ин)?$/,
    /^убожеств/,
    /^ублюд/,
    /^вырод/,
    /^отброс/,
    /^гнид/,
    /^мраз/,
    /^твар(ь|и|ью|ей|юга|юги|югу|югой)?$/,
    /^шлюх/,
    /^проститут/,
    /^хуесос/,
    /^хуйло/,
    /^хуила/,
    /^пидор/,
    /^пидар/,
    /^педик/,
    /^пидорас/,
    /^гомик/,
    /^гомосек/,
    /^педераст/,
    /^долбоеб/,
    /^долбаеб/,
    /^еблан/,
    /^ебанат/,
    /^мудак/,
    /^мудил/,
    /^мудозвон/,
    /^туп(ой|ая|ое|ые|ых|ым|ыми|ую|а|еньк|иц|ишк)/,
    /^дегенерат/,
    /^шизофрен/,
    /^шизик/,
    /^психопат/,
    /^далбаеб/,
    /^дебилоид/,
    /^дауниха/,
    /^уродина/
  ];
  const RULE21_WEAK_RES = [
    /^дур(ак|а|очка|очек|ень|енький|енькая)?$/,
    /^свин(ья|ьи|ью|ей|ка|ки|ке|ку|кой)?$/,
    /^собак(а|и|е|у|ой|ин)?$/,
    /^калек(а|и|е|у|ой)?$/,
    /^инвалид(а|у|ом|е|ы|ов)?$/,
    /^баран(а|у|ом|е|ы|ов)?$/,
    /^овц(а|ы|е|у|ой)?$/,
    /^осел(а|у|ом|е|ы|ов)?$/,
    /^животн(ое|ая|ые|ых|ого|ой)?$/,
    /^деревенщин/,
    /^дебильн/,
    /^тупорыл/,
    /^петух(а|у|ом|е|и|ов)?$/,
    /^лохушк/,
    /^ебаный/,
    /^ебучий/,
    /^ебанутый/,
    /^кончен(ый|ая|ое|ые)?$/
  ];
  const RULE21_TARGET_RE = /(?:^|\s)(?:ты|тебя|тебе|тобой|твой|твоя|твои|твое|ваш|ваша|ваши|вы|вас|вам|он|она|они|его|ее|их|этот|эта|это|эти|такой|такая|такие|вот|фу|иди|пошел|пошла|пошли|эй)(?=\s|$)/;
  const RULE21_THREAT_RES = [
    /(?:^|\s)(?:я\s+)?(?:тебя|те|вас|вам|его|ее|их)\s+(?:убью|зарежу|прибью|грохну|придушу|уничтожу|покалечу|изобью|задушу|закопаю|сожгу)(?=\s|$)/,
    /(?:^|\s)(?:убью|зарежу|прибью|грохну|придушу|покалечу|изобью|задушу|закопаю)\s+(?:тебя|те|вас|его|ее|их)(?=\s|$)/,
    /(?:^|\s)(?:сдохни|сдохните|сдохни\s+тварь|чтоб\s+ты\s+сдох|чтоб\s+вы\s+сдохли|чтоб\s+он\s+сдох|чтоб\s+она\s+сдохла)(?=\s|$)/,
    /(?:^|\s)(?:повесься|убейся|уебись|удавись|утопись|сдохни\s+сам)(?=\s|$)/,
    /(?:^|\s)(?:найду\s+тебя|я\s+тебя\s+найду|я\s+тебя\s+достану|найду\s+и\s+(?:убью|прибью|зарежу))(?=\s|$)/,
    /(?:^|\s)(?:сломаю|разобью|оторву|проломлю)\s+(?:тебе\s+)?(?:руки|ноги|челюсть|нос|ебало|лицо|голову|позвоночник)(?=\s|$)/,
    /(?:^|\s)(?:иди|пошел|пошла|вали|отвали|проваливай|катись|завали|заткнись)\s+(?:нахуй|на\s+хуй|в\s+пизду|на\s+хер)(?=\s|$)/,
    /(?:^|\s)(?:нахуй|на\s+хуй)\s+(?:иди|пошел|пошла|вали|завали|заткнись|закройся)(?=\s|$)/,
    /(?:^|\s)(?:завали|закрой|заткни|захлопни)\s+(?:ебало|ебало\s+свое|свое\s+ебало|рот|пасть|хлебало|хайло)(?=\s|$)/,
    /(?:^|\s)(?:завали|заткнись|закройся|свали)\s+(?:нахуй|на\s+хуй|уже|отсюда)(?=\s|$)/,
    /(?:^|\s)(?:иди\s+убейся|иди\s+повесься|иди\s+сдохни)(?=\s|$)/,
    /(?:^|\s)(?:нахуй|на\s+хуй)\s+(?:ты|тебе|вы|вас|его|ее)(?=\s|$)/
  ];
  const RULE21_PHRASE_RES = [
    /(?:^|\s)(?:место\s+(?:женщины|бабы|девушки|телки)\s+на\s+кухне|женщина\s+за\s+рулем|баба\s+за\s+рулем|иди\s+на\s+кухню|бабе\s+место\s+на\s+кухне)(?=\s|$)/,
    /(?:^|\s)(?:ты\s+никому\s+не\s+нужен|тебя\s+никто\s+не\s+любит|тебя\s+никто\s+не\s+уважает|ты\s+никому\s+не\s+интересен)(?=\s|$)/,
    /(?:^|\s)(?:чтоб\s+ты\s+(?:сдох|подавился|сгнил)|чтоб\s+вы\s+(?:сдохли|подавились))(?=\s|$)/
  ];
  // Ласковое обращение перед ругательством («милый ублюдок», «братишка лох»)
  // не считаем нарушением, если в сообщении нет других оскорблений/угроз.
  const RULE21_POSITIVE_BEFORE = /(?:^|\s)(?:мил(?:ый|ая|ое|ые|енький|енькая)|любим(?:ый|ая|ое|ые|енький)|дорог(?:ой|ая|ое|ие)|родн(?:ой|ая|ое|ые)|хорош(?:ий|ая|ее|ие|енький)|славн(?:ый|ая|ое|ые)|сладк(?:ий|ая|ое|ие|енький)|лучш(?:ий|ая|ее|ие)|крут(?:ой|ая|ое|ые)|забавн(?:ый|ая|ое|ые)|смешн(?:ой|ая|ое|ые|ной)|чудн(?:ой|ая|ое|ые)|очаровательн(?:ый|ая|ое|ые)|прекрасн(?:ый|ая|ое|ые)|золот(?:ой|ая|ое|ые)|солнышко|котик|котичка|братишка|братан|дружок|дружище)\s+$/;
  // «Сука» без контекста — это часто просто возглас («сука, опять промах»,
  // как «fuck» после смерти). Считаем 2.1 только если слово явно направлено
  // на кого-то: «ты сука», «сука ты», «вы суки», «он сука» и т.п.
  const RULE21_SUKA_CONTEXT_RES = [
    /(?:^|\s)(?:ты|вы|он|она|они|этот|эта|эти)\s+(?:(?:же|просто|такой|такая|такие|конченый|конченая|конченые|настоящий|истинный|ебаный|ебучий)\s+)?сук(а|и|у|ой|и)?(?=\s|$)/,
    /(?:^|\s)сук(а|и|у|ой|и)?\s+(?:ты|вы|он|она|они|этот|эта|эти|такой|такая|такие)(?=\s|$)/
  ];

  function findRule21Matches(text) {
    if (!text) return [];
    const found = [];
    const softFound = [];
    const tokens = tokenizeRuleText(text);
    const hasTarget = RULE21_TARGET_RE.test(text);

    tokens.forEach((t, i) => {
      const isStrong = RULE21_STRONG_RES.some((re) => re.test(t.word));
      const isWeak = !isStrong && hasTarget && RULE21_WEAK_RES.some((re) => re.test(t.word));
      if (!isStrong && !isWeak) return;
      const before = text.slice(Math.max(0, t.start - 26), t.start);
      const prevWord = i > 0 ? tokens[i - 1].word : "";
      // «я даун», «я сам тупой», «я не лох» — не оскорбление другого игрока
      const selfDirected = prevWord === "я" ||
        /(?:^|\s)я\s+(?:(?:не|вовсе\s+не|просто|сам|сама|такой|такая|такое|тут)\s+){0,3}$/.test(before);
      if (selfDirected) return;
      if (RULE21_POSITIVE_BEFORE.test(before)) {
        softFound.push(t.word);
        return;
      }
      found.push(t.word);
    });

    const otherHits = [];
    RULE21_THREAT_RES.forEach((re) => {
      const m = re.exec(text);
      if (m && m[0]) otherHits.push(m[0].trim());
    });
    RULE21_PHRASE_RES.forEach((re) => {
      const m = re.exec(text);
      if (m && m[0]) otherHits.push(m[0].trim());
    });
    RULE21_SUKA_CONTEXT_RES.forEach((re) => {
      const m = re.exec(text);
      if (m && m[0]) otherHits.push(m[0].trim());
    });
    if (otherHits.length) found.push(...otherHits);
    remoteRulePatterns["2.1"].forEach((re) => {
      const m = re.exec(text);
      if (m && m[0]) found.push(m[0].trim());
    });
    if (!found.length && softFound.length) return [];
    return [...new Set(found)].slice(0, 6);
  }

  // --- 2.3: политика, религия, раса (оскорбления / конфликты) ---
  const RULE23_HARD_RES = [
    /^хох(?:ол|ла|лы|лов|лам|лами|лах|лик|лики|лят[а-я]*)$/,
    /^хохл/,
    /^москал/,
    /^кацап/,
    /^ватник/,
    /^рашист/,
    /^рашизм/,
    /^рашк/,
    /^раш(?:а|у|е|ей|и)$/,
    /^укроп(?:а|ы|ов|ам|ами|ах|е|у|ом)?$/,
    /^чурк/,
    /^чурбан/,
    /^хач(?:а|и|ей|ам|ами|ах|ик[а-я]*)?$/,
    /^черномаз/,
    /^черножоп/,
    /^жид(?:а|ы|ов|ам|ами|ах|е|у|ом|овск[а-я]*)?$/,
    /^ниггер/,
    /^нигер(?:ы|ов|ам|ами|ах|а|у|ом)?$/,
    /^узкоглаз/,
    /^армяшк/,
    /^азер(?:ы|ов|ам|ами|ах|а|у|ом)?$/,
    /^либераст/,
    /^коммуня/,
    /^совок$/,
    /^совка$/,
    /^совки$/,
    /^совков[а-я]*$/
  ];
  const RULE23_TOPIC_RES = [
    /^полит[а-я]*$/,
    /^путин[а-я]*$/,
    /^зеленск[а-я]*$/,
    /^байден[а-я]*$/,
    /^трамп[а-я]*$/,
    /^навальн[а-я]*$/,
    /^кремл[а-я]*$/,
    /^мобилизац[а-я]*$/,
    /^оппозиц[а-я]*$/,
    /^либерал[а-я]*$/,
    /^коммунист[а-я]*$/,
    /^фашист[а-я]*$/,
    /^нацист[а-я]*$/,
    /^нацизм$/,
    /^фашизм$/,
    /^националист[а-я]*$/,
    /^бандеров[а-я]*$/,
    /^ссср$/,
    /^рф$/,
    /^сша$/,
    /^сво$/,
    /^всу$/,
    /^украин[а-я]*$/,
    /^росси[а-я]*$/,
    /^америк[а-я]*$/,
    /^америкос[а-я]*$/,
    /^религи[а-я]*$/,
    /^церк[а-я]*$/,
    /^ислам[а-я]*$/,
    /^мусульман[а-я]*$/,
    /^христиан[а-я]*$/,
    /^иуде[а-я]*$/,
    /^иудаизм$/,
    /^православ[а-я]*$/,
    /^католик[а-я]*$/,
    /^сект[а-я]*$/,
    /^аллах[а-я]*$/,
    /^иисус[а-я]*$/,
    /^христ[а-я]*$/,
    /^буддист[а-я]*$/,
    /^атеист[а-я]*$/,
    /^евре[а-я]*$/,
    /^израил[а-я]*$/,
    /^палестин[а-я]*$/,
    /^рас[аыуеой]$/,
    /^расов[а-я]*$/,
    /^расизм$/,
    /^расист[а-я]*$/,
    /^наци(?:я|и|ю|ей|ональн[а-я]*)$/,
    /^мигрант[а-я]*$/,
    /^бежен[а-я]*$/,
    /^кавказ[а-я]*$/,
    /^азербайджан[а-я]*$/,
    /^армени[а-я]*$/,
    /^армян[а-я]*$/,
    /^грузин[а-я]*$/,
    /^таджик[а-я]*$/,
    /^узбек[а-я]*$/,
    /^киргиз[а-я]*$/,
    /^казах[а-я]*$/,
    /^татар[а-я]*$/,
    /^чечен[а-я]*$/,
    /^дагестан[а-я]*$/,
    /^ингуш[а-я]*$/,
    /^осетин[а-я]*$/,
    /^цыган[а-я]*$/,
    /^китайц[а-я]*$/,
    /^корейц[а-я]*$/,
    /^негр[а-я]*$/
  ];
  const RULE23_AGGRO_RE = /(?:^|\s)(?:ненавиж[а-я]*|убива[а-я]*|убить|убил|стреля[а-я]*|зареж[а-я]*|сдохн[а-я]*|сдохни|долой|понаехал[а-я]*|убирайтесь|гоните|депортир[а-я]*|виноват[а-я]*|предател[а-я]*|оккупант[а-я]*|зомбирован[а-я]*|промыт[а-я]*|козл[а-я]*|мраз[а-я]*|твар[а-я]*|урод[а-я]*|дебил[а-я]*|даун[а-я]*|заткн[а-я]*|завали[а-я]*|нахуй|туп[а-я]*|лох[а-я]*|валите|у[её]бывай)(?=\s|$)/;
  const RULE23_TARGET_INSULT_RE = /(?:^|\s)(?:ты|вы|он|она|они|этот|эта|эти)\s+(?:(?:же|просто|такой|такая|такие|все|вот)\s+)?(?:фашист[а-я]*|нацист[а-я]*|коммунист[а-я]*|либерал[а-я]*|сектант[а-я]*|ватник[а-я]*|хох(?:ол|лы|ла)|москал[а-я]*|кацап[а-я]*|жид[а-я]*|чурк[а-я]*|хач[а-я]*|укроп[а-я]*|рашист[а-я]*|рашка|совок|совки)(?=\s|$)/;

  function findRule23Matches(text, rawText, otherRule21Found) {
    if (!text) return [];
    const found = [];
    const tokens = tokenizeRuleText(text);
    tokens.forEach((t) => {
      if (RULE23_HARD_RES.some((re) => re.test(t.word))) found.push(t.word);
    });
    const topicTokens = tokens.filter((t) => RULE23_TOPIC_RES.some((re) => re.test(t.word)));
    const targetMatch = RULE23_TARGET_INSULT_RE.exec(text);
    if (targetMatch && targetMatch[0]) found.push(targetMatch[0].trim());
    const aggro = (otherRule21Found && otherRule21Found.length > 0) || RULE23_AGGRO_RE.test(text) || !!targetMatch;
    if (topicTokens.length && aggro) {
      found.push(topicTokens[0].word);
      if (targetMatch && targetMatch[0]) found.push(targetMatch[0].trim());
    }
    remoteRulePatterns["2.3"].forEach((re) => {
      const m = re.exec(text);
      if (m && m[0]) found.push(m[0].trim());
    });
    return [...new Set(found)].slice(0, 6);
  }

  // --- 2.4: пропаганда нацизма/терроризма, символика ---
  const RULE24_PHRASE_RES = [
    /(?:^|\s)(?:зиг\s+хайль|зигхайль|хайль\s+гитлер|хайль\s+гитлера|слава\s+гитлеру|слава\s+нацист[а-я]*|слава\s+фашист[а-я]*|слава\s+нацизму|слава\s+фашизму|третий\s+рейх|гитлер\s+югенд|ваффен\s+сс|смерть\s+(?:жидам|неверным|хачам|чуркам)|зигую|зиганул|зигану|зиговать|зигует)(?=\s|$)/,
    /(?:^|\s)свастик[а-я]*(?=\s|$)/,
    /(?:^|\s)(?:нацизм|фашизм|нацист[а-я]*|фашист[а-я]*|неонацист[а-я]*|скинхед[а-я]*|гитлер[а-я]*|терроризм|террорист[а-я]*|игил|исламское\s+государство|аль\s*каид[а-я]*|хамас|хезболл[а-я]*)\s+(?:это\s+)?(?:круто|топ|хорошо|правильно|велик[а-я]*|молод(?:ец|ц[а-я]*)|красав[а-я]*|лучш[а-я]*|гениальн[а-я]*|герои|братья|наши\s+друзья|сила|жив[а-я]*|вечен|вечная\s+память)(?=\s|$)/
  ];
  const RULE24_TERM_RE = /(?:^|\s)(?:нацизм|фашизм|нацист[а-я]*|фашист[а-я]*|неонацист[а-я]*|скинхед[а-я]*|гитлер[а-я]*|терроризм|террорист[а-я]*|игил|исламское\s+государство|аль\s*каид[а-я]*|хамас|хезболл[а-я]*)(?=\s|$)/;
  const RULE24_PRAISE_RE = /(?:^|\s)(?:молод(?:ец|ц[а-я]*)|красав[а-я]*|круто|топ|лучш[а-я]*|велик[а-я]*|правильно|уважаю|обожаю|здорово|гений|гениально|поддерживаю|поддерживаем|возродим|герои|братья|братцы|вечен|вечная\s+память)(?=\s|$)/;

  function findRule24Matches(rawText, normText) {
    const raw = String(rawText || "").toLowerCase().replace(/ё/g, "е");
    const norm = String(normText || "");
    const found = [];
    if (/[\u5350\u534D]/.test(raw)) found.push("свастика");
    if (/(?:^|\D)(?:1488|14\s*[\/\-]\s*88)(?=\D|$)/.test(raw)) found.push("1488");
    if (/(?:^|[^a-z])(?:sieg\s*heil|heil\s*(?:hitler|гитлер)|swastika|white\s*power)(?:[^a-z]|$)/i.test(raw)) found.push("нацистский лозунг");
    if (found.length) return [...new Set(found)].slice(0, 6);
    RULE24_PHRASE_RES.forEach((re) => {
      const m = re.exec(norm);
      if (m && m[0]) found.push(m[0].trim());
    });
    if (!found.length && RULE24_TERM_RE.test(norm) && RULE24_PRAISE_RE.test(norm)) {
      const m = RULE24_TERM_RE.exec(norm);
      if (m) found.push(m[0].trim());
    }
    remoteRulePatterns["2.4"].forEach((re) => {
      const m = re.exec(norm) || re.exec(raw);
      if (m && m[0]) found.push(m[0].trim());
    });
    return [...new Set(found)].slice(0, 6);
  }

  // --- 2.14: реклама запрещённого ПО (только CS2-читы) ---
  // Названия/алиасы популярных CS2-читов (латиница, леет, транслит).
  const RULE214_BRAND_DEFS = [
    { id: "xone", re: /^(?:x[\s._-]*one|икс[\s._-]*он|ксон|икс[\s._-]*ван|хоне)$/ },
    { id: "midnight", re: /^(?:midnight|миднайт|миднаит|мид[\s._-]*найт)$/ },
    { id: "nixware", re: /^(?:nix[\s._-]*ware|никс[\s._-]*варе|никс[\s._-]*вар|никс[\s._-]*вейр|никс[\s._-]*варь)$/ },
    { id: "memesense", re: /^(?:meme[\s._-]*sense|меме[\s._-]*сенс|мем[\s._-]*сенс|мемы[\s._-]*сенс)$/ },
    { id: "neverlose", re: /^(?:never[\s._-]*lose|невер[\s._-]*луз|невер[\s._-]*лус)$/ },
    { id: "gamesense", re: /^(?:game[\s._-]*sense|гейм[\s._-]*сенс|гаме[\s._-]*сенс|геймсенс)$/ },
    { id: "skeet", re: /^(?:skeet|скит)$/ },
    { id: "fatality", re: /^(?:fatality|фаталити)$/ },
    { id: "iniuria", re: /^(?:iniuria|иниурия|инурия)$/ },
    { id: "legendware", re: /^(?:legend[\s._-]*ware|легенд[\s._-]*варе|легенд[\s._-]*вар|легендваре)$/ },
    { id: "aimware", re: /^(?:aim[\s._-]*ware|аим[\s._-]*варе|эйм[\s._-]*варе)$/ },
    { id: "anyx", re: /^(?:anyx|аникс|эникс|анекс)$/ },
    { id: "project infinity", re: /^(?:project[\s._-]*infinity|проект[\s._-]*инфинити|инфинити[\s._-]*чит|чит[\s._-]*инфинити)$/ },
    { id: "vanity", re: /^(?:vanity|ванити|вэнити|венити)$/ },
    { id: "predator", re: /^(?:predator(?:[\s._-]*systems)?|предатор(?:[\s._-]*системс)?)$/ },
    { id: "webradar", re: /^(?:web[\s._-]*radar|веб[\s._-]*радар|вебрадар)$/ },
    { id: "neox", re: /^(?:neox(?:[\s._-]*changer)?|неокс)$/ },
    { id: "kernaim", re: /^(?:kernaim|кернаим|керн[\s._-]*аим)$/ },
    { id: "fecurity", re: /^(?:fecurity|фекьюрити|фикьюрити)$/ },
    { id: "plague", re: /^(?:plague|плейг|плэйг)$/ },
    { id: "nonagon", re: /^(?:nonagon|нонагон)$/ },
    { id: "astral", re: /^(?:astral|астрал)$/ },
    { id: "clarity", re: /^(?:clarity|кларити)$/ },
    { id: "jupiter", re: /^(?:jupiter|юпитер)$/ },
    { id: "lethality", re: /^(?:lethality|леталити)$/ },
    { id: "interium", re: /^(?:interium|интериум)$/ },
    { id: "primordial", re: /^(?:primordial|примордиал)$/ }
  ];
  const RULE214_BRAND_SRC = RULE214_BRAND_DEFS.map((b) => b.re.source.slice(4, -2)).join("|");
  const RULE214_BRAND_TOKEN_RES = RULE214_BRAND_DEFS.map((b) => ({
    id: b.id,
    re: new RegExp("(?:^| )" + b.re.source.slice(4, -2) + "(?= |$)")
  }));
  const RULE214_LEET_MAP = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s" };
  function normalizeRule214Haystack(raw) {
    let s = String(raw || "").toLowerCase().replace(/ё/g, "е");
    s = s.replace(/[0134578@$]/g, (ch) => RULE214_LEET_MAP[ch] || ch);
    return s.replace(/[^a-zа-я]+/g, " ").trim().replace(/\s+/g, " ");
  }
  function detectRule214Brands(rawText) {
    const hay = normalizeRule214Haystack(rawText);
    if (!hay) return [];
    const found = [];
    RULE214_BRAND_TOKEN_RES.forEach((b) => { if (b.re.test(hay)) found.push(b.id); });
    return [...new Set(found)];
  }
  // Домены/ссылки на читерские сайты (бренд + зона)
  const RULE214_DOMAIN_RE = /(?:^|[^a-z0-9-])(?:xone|midnight|nixware|neverlose|fatality|gamesense|memesense|skeet|iniuria|legendware|aimware|anyx|vanity|webradar|kernaim|fecurity|plague|nonagon|astral|clarity|jupiter|lethality|interium|primordial|neox)[a-z0-9-]*\.(?:cc|win|im|pub|gg|us|com|net|io|su|top|shop|store|site|fun|online|ru|xyz|me|tv)(?![a-z0-9-])/i;
  // Похвала / рекомендация / продажа / призыв скачать — на русском (нормализованный текст)
  const RULE214_PROMO_RU_RE = /(?:^|\s)(?:лучш(?:ий|ая|ее|ие|его|ему|им|ем|ей|ую|их|ими)|наилучш[а-я]*|топ(?:овый|овая|овое|овые|ового|овой|овую|чик)?|имб(?:а|овый|овая|овое|овые|овее)|огонь|пушка|бомба|крут(?:ой|ая|ое|ые|о|енький|енькая|енько|ейший|ейшая)|офигенн[а-я]*|охуенн[а-я]*|пиздат[а-я]*|ахуенн[а-я]*|легендарн[а-я]*|шикарн[а-я]*|бомбезн[а-я]*|найс(?:овый|овая|овое|овые)?|мастхев|бест(?:овый|овая|овое|овые)?|рекомендую|рекомендуем|советую|советуем|юзайте|юзай|попробуйте|берите|качайте|скачивайте|играйте|купите|покупайте|приобретайте|заходите|переходите|подписывайтесь|продам|продаю|продается|реклама|рекламирую|раздача|дарю|бесплатно|даром|халяв[а-я]*|скидк[а-я]*|промокод|дешев[а-я]*|недорог[а-я]*|купить|скачать|качать|приобрести|заказать|подписка)(?=\s|$)/;
  // Похвала / реклама на английском (исходный текст)
  const RULE214_PROMO_EN_RE = /(?:^|[^a-z])(?:the best|best|top|on top|number one|no\.?\s*1|#1|goat|insane|overpowered|recommend(?:ed)?|try it|try|download|buy|purchase|cheap|free|undetected|perfect|amazing|godly|must[\s-]have|use it)(?=[^a-z]|$)/;

  function findRule214Matches(rawText, normText) {
    const raw = String(rawText || "").toLowerCase().replace(/ё/g, "е");
    const rawLeet = raw.replace(/[0134578@$]/g, (ch) => RULE214_LEET_MAP[ch] || ch);
    const norm = String(normText || "");
    const found = [];
    if (RULE214_DOMAIN_RE.test(raw) || RULE214_DOMAIN_RE.test(rawLeet)) found.push("ссылка на чит-сайт");
    const brands = detectRule214Brands(rawText);
    if (brands.length) {
      const promoRu = RULE214_PROMO_RU_RE.test(norm);
      const promoEn = RULE214_PROMO_EN_RE.test(raw);
      if (promoRu || promoEn) {
        brands.forEach((b) => found.push(b + " — реклама/похвала"));
      }
    }
    remoteRulePatterns["2.14"].forEach((re) => {
      const m = re.exec(norm) || re.exec(raw);
      if (m && m[0]) found.push(m[0].trim());
    });
    return [...new Set(found)].slice(0, 6);
  }

  // --- 2.16: признание в использовании стороннего ПО (даже в шутку) ---
  const RULE216_NOUN_SRC = "(?:чит(?:ы|а|у|ом|ами|ах|е|ов|ер(?:а|у|ом|е|ы|ов|ша|шу|шей|ше|ка|ки|ку|кой|ок)?|ерша|ершу|ершей)?|вх(?:шка|шку|шкой|ше|шки)?|вх|аимбот(?:а|у|ом|е|ы|ов)?|софт(?:а|у|ом|е)?|приватк(?:а|и|е|у|ой)?|инжектор(?:а|у|ом|е)?|есп|валвхак(?:а|ом)?|валв\\s*хак(?:а|ом)?|триггербот(?:а|ом)?|хак(?:и|ов|ом|ер(?:а|ом)?)?)";
  const RULE216_NOUN_RE = new RegExp(RULE216_NOUN_SRC + "(?=\\s|$)");
  const RULE216_FILLER = "(?:(?:же|просто|сам|сама|тут|такой|такая|такое|вообще|всегда|ещё|еще|раньше|иногда|постоянно|сейчас|типа|вроде|недавно|вчера|сегодня|уже|реально|правда|конечно|наверное)\\s+){0,3}";
  const RULE216_VERB_SRC = "(?:играю|играем|юзаю|юзаем|использую|используем|пользуюсь|пользуемся|сижу|сидим|купил|купила|купили|скачал|скачала|скачали|поставил|поставила|поставили|установил|установила|установили|запустил|запустила|запустили|инжектил|инжектнул|инжектила|активировал|активировала|тестил|тестирую|тестировал|тестировала|гоняю|гонял|гоняла|катаю|катал|катала|читерю|читерил|читерила)";
  const RULE216_VERB_NOUN_RE = new RegExp(RULE216_VERB_SRC + "(?:\\s+(?!(?:не|без|безо|нет|нету|никогда)\\s)[а-я]+){0,3}?\\s+" + RULE216_NOUN_SRC + "(?=\\s|$)");
  const RULE216_DIRECT_RE = new RegExp("(?:^|\\s)(?:я|мы)\\s+" + RULE216_FILLER + "читер(?:ю|им|ша|шу|шей|ше|ка|ки|ку|кой|ок|ом|ы)?(?=\\s|$)");
  const RULE216_FIRST_VERB_RE = new RegExp("(?:^|\\s)(?:я|мы)\\s+" + RULE216_FILLER + RULE216_VERB_SRC + "(?:\\s+(?!(?:не|без|безо|нет|нету|никогда)\\s)[а-я]+){0,3}?\\s+" + RULE216_NOUN_SRC + "(?=\\s|$)");
  const RULE216_POSSESS_RE = new RegExp("(?:^|\\s)у\\s+(?:меня|нас)\\s+(?:(?:же|просто|сейчас|есть|тут|в\\s+игре|на\\s+пк|на\\s+компе|на\\s+ноуте|стоит|стоят|установлен[а-я]*|запущен[а-я]*|включен[а-я]*|работает|имеется|завалялся|завалялась|был|была|было|появился|появилась|какой[\\s-]?то|такой|такая)\\s+){0,4}" + RULE216_NOUN_SRC + "(?=\\s|$)");
  const RULE216_STATE_RE = new RegExp("(?:^|\\s)(?:я|мы)\\s+" + RULE216_FILLER + "(?:с|со|на)\\s+" + RULE216_NOUN_SRC + "(?=\\s|$)");
  const RULE216_PRODROP_RE = new RegExp("(?:^|\\s)(?:играю|играем|юзаю|юзаем|использую|используем|пользуюсь|сижу|сидим|читерю|читерим|тестирую|гоняю|катаю)(?:\\s+(?!(?:не|без|безо|нет|нету|никогда)\\s)[а-я]+){0,3}?\\s+" + RULE216_NOUN_SRC + "(?=\\s|$)");
  const RULE216_CONFESS_RE = new RegExp("(?:^|\\s)(?:признаюсь|сознаюсь|каюсь)\\s+(?:что\\s+)?(?:я\\s+)?" + RULE216_FILLER + "(?:читер(?:ю|им|ша|ка|ок|ом|ы)?|" + RULE216_VERB_SRC + "(?:\\s+(?!(?:не|без|безо)\\s)[а-я]+){0,3}?\\s+" + RULE216_NOUN_SRC + ")(?=\\s|$)");
  const RULE216_NEG_BEFORE_RE = /(?:^|\s)(?:не|без|безо|нет|нету|никогда)\s+$/;
  const RULE216_EN_RES = [
    /(?:^|[^a-z])i(?:\s+am|'m|m)?\s+(?:a\s+)?cheat(?:er|ing|s)?(?=[^a-z]|$)/,
    /(?:^|[^a-z])i\s+(?:use|using|used|run|running|have|got|bought|downloaded|installed|inject(?:ed|ing)?|play\s+with|playing\s+with)\s+(?:a\s+|some\s+|the\s+)?(?:cheats?|hacks?|wh|wallhack|aimbot|esp|cheat\s*software)(?=[^a-z]|$)/,
    /(?:^|[^a-z])i(?:'m|\s+am)\s+(?:cheating|a\s+cheater)(?=[^a-z]|$)/
  ];
  // Признание с названием чита: «я играю с xone», «у меня midnight», «юзаю nixware»
  const RULE216_BRAND_FILLER = "(?:(?:же|просто|сам|сама|тут|такой|такая|вообще|всегда|еще|раньше|иногда|постоянно|сейчас|типа|вроде|недавно|вчера|сегодня|уже) ){0,3}";
  const RULE216_BRAND_VERB_RE = new RegExp("(?:^| )(?:я|мы) " + RULE216_BRAND_FILLER + "(?:играю|играем|юзаю|юзаем|использую|используем|пользуюсь|сижу|сидим|купил|купила|купили|скачал|скачала|скачали|поставил|поставила|поставили|установил|установила|установили|запустил|запустила|запустили|инжектил|инжектнул|активировал|тестил|тестирую|тестировал|гоняю|гонял|катаю|катал|читерю|читерил)(?: (?!(?:не|без|безо|нет|нету|никогда) )[а-яa-z0-9]+){0,3}? (?:" + RULE214_BRAND_SRC + ")(?= |$)");
  const RULE216_BRAND_STATE_RE = new RegExp("(?:^| )(?:я|мы) " + RULE216_BRAND_FILLER + "(?:с|со|на) (?:(?!(?:не|без|безо) )[а-яa-z0-9]+ ){0,2}?(?:" + RULE214_BRAND_SRC + ")(?= |$)");
  const RULE216_BRAND_POSSESS_RE = new RegExp("(?:^| )у (?:меня|нас)(?: (?:же|просто|сейчас|есть|тут|в игре|на пк|на компе|стоит|стоят|установлен[а-я]*|запущен[а-я]*|включен[а-я]*|работает|имеется|завалялся|завалялась|был|была|было|появился|появилась|какой то|такой|такая))* (?:" + RULE214_BRAND_SRC + ")(?= |$)");
  const RULE216_BRAND_PRODROP_RE = new RegExp("(?:^| )(?:играю|играем|юзаю|юзаем|использую|используем|пользуюсь|сижу|сидим|читерю|читерим|тестирую|гоняю|катаю)(?: (?!(?:не|без|безо|нет|нету|никогда) )[а-яa-z0-9]+){0,3}? (?:" + RULE214_BRAND_SRC + ")(?= |$)");
  const RULE216_BRAND_EN_RE = new RegExp("(?:^| )(?:i|im|we)(?: [a-z]+){0,2} (?:play|playing|use|using|used|run|running|have|got|bought|downloaded|installed|inject|injected|cheat|cheating)(?: with| on)?(?: [a-z0-9]+){0,2}? (?:" + RULE214_BRAND_SRC + ")(?= |$)");
  const RULE216_EN_NEG_RE = /(?:^| )(?:not|no|dont|don t|never|without)(?= |$)/;

  // Не считаем признанием вопросы, ставки, споры, пересказ чужих слов и условия:
  // «5000 ставишь что я с читами?)», «спорим я читер?», «он сказал что я читер».
  const RULE216_SKIP_BEFORE_RE = /(?:^|\s)(?:ставишь|ставлю|ставим|ставка|поставишь|спорим|поспорим|поспорить|спор|пари|бет|бьюсь|об\s+заклад|держишь\s+пари|думаешь|думает|думают|считаешь|считает|считают|веришь|верит|сказал|сказала|сказали|говорит|говорят|пишет|пишут|написал|написала|орет|орут|кричит|кричат|называет|называют|обвиняет|обвиняют|жалуется|утверждает|решил|решила|решили|по-твоему|разве|неужели|если|будто|якобы|как\s+будто)\s+(?:[а-я0-9]+\s+){0,3}$/;
  const RULE216_WHAT_BEFORE_RE = /(?:^|\s)что\s*$/;
  const RULE216_CONFESS_WHAT_RE = /(?:^|\s)(?:признаюсь|сознаюсь|каюсь|говорю|заявляю|подтверждаю)\s+что\s*$/;
  const RULE216_EN_SKIP_BEFORE_RE = /(?:^| )(?:bet|bets|think|thinks|thought|said|says|say|suspect|if|whether|maybe|probably|doubt)(?: [a-z]+){0,3} $/;

  function isRule216Guarded(text, raw, m) {
    if (!m) return true;
    const before = (text.slice(Math.max(0, m.index - 64), m.index).trim() + " ");
    if (RULE216_SKIP_BEFORE_RE.test(before)) return true;
    if (RULE216_WHAT_BEFORE_RE.test(before) && !RULE216_CONFESS_WHAT_RE.test(before)) return true;
    const after = text.slice(m.index + m[0].length).trim();
    const rawTrim = String(raw || "").trim();
    // Вопрос без продолжения: «я читер?», «я с читами?»
    if (!after && /[?？]\s*[)\]]*\s*$/.test(rawTrim)) return true;
    return false;
  }
  function isRule216EnGuarded(text, raw, m) {
    if (!m) return true;
    const before = text.slice(Math.max(0, m.index - 44), m.index).trim() + " ";
    if (RULE216_EN_SKIP_BEFORE_RE.test(before) || RULE216_EN_NEG_RE.test(before) || RULE216_EN_NEG_RE.test(m[0])) return true;
    const after = text.slice(m.index + m[0].length).trim();
    const rawTrim = String(raw || "").trim();
    if (!after && /[?？]\s*[)\]]*\s*$/.test(rawTrim)) return true;
    return false;
  }

  function findRule216Matches(rawText, normText) {
    const raw = String(rawText || "").toLowerCase().replace(/ё/g, "е");
    const norm = String(normText || "");
    const hay = normalizeRule214Haystack(rawText);
    const found = [];
    if (!norm && !hay) return found;
    const add = (m) => { if (m && m[0]) found.push(m[0].trim()); };
    // 1) Русские признания без названия чита: «я читер», «у меня вх», «играю с читами»
    const direct = RULE216_DIRECT_RE.exec(norm);
    if (direct && !isRule216Guarded(norm, raw, direct)) add(direct);
    const firstVerb = RULE216_FIRST_VERB_RE.exec(norm);
    if (firstVerb && !isRule216Guarded(norm, raw, firstVerb)) add(firstVerb);
    const possess = RULE216_POSSESS_RE.exec(norm);
    if (possess && !isRule216Guarded(norm, raw, possess)) add(possess);
    const state = RULE216_STATE_RE.exec(norm);
    if (state && !isRule216Guarded(norm, raw, state)) add(state);
    const confess = RULE216_CONFESS_RE.exec(norm);
    if (confess && !isRule216Guarded(norm, raw, confess)) add(confess);
    const prodrop = RULE216_PRODROP_RE.exec(norm);
    if (prodrop) {
      const before = norm.slice(Math.max(0, prodrop.index - 24), prodrop.index) + " ";
      if (!RULE216_NEG_BEFORE_RE.test(before) && !isRule216Guarded(norm, raw, prodrop)) add(prodrop);
    }
    // 2) Английские признания: «i cheat», «im cheating», «i use cheats»
    RULE216_EN_RES.forEach((re) => {
      const m = re.exec(raw);
      if (!m) return;
      if (isRule216EnGuarded(raw, raw, m)) return;
      add(m);
    });
    // 3) Признания с названием чита (бренд + 1-е лицо)
    if (hay) {
      [
        [RULE216_BRAND_VERB_RE, false],
        [RULE216_BRAND_STATE_RE, false],
        [RULE216_BRAND_POSSESS_RE, false],
        [RULE216_BRAND_PRODROP_RE, true],
        [RULE216_BRAND_EN_RE, "en"]
      ].forEach(([re, mode]) => {
        const m = re.exec(hay);
        if (!m) return;
        if (mode === "en") {
          if (isRule216EnGuarded(hay, raw, m)) return;
        } else if (mode === true) {
          const before = hay.slice(Math.max(0, m.index - 24), m.index) + " ";
          if (RULE216_NEG_BEFORE_RE.test(before) || RULE216_EN_NEG_RE.test(before) || RULE216_EN_NEG_RE.test(m[0])) return;
          if (isRule216Guarded(hay, raw, m)) return;
        } else {
          if (isRule216Guarded(hay, raw, m)) return;
        }
        add(m);
      });
    }
    remoteRulePatterns["2.16"].forEach((re) => {
      const m = re.exec(norm) || re.exec(raw);
      if (m && m[0]) found.push(m[0].trim());
    });
    // убираем дубли и слишком длинные совпадения
    return [...new Set(found)].slice(0, 6);
  }

  function getSortedLogs(detail) {
    const logs = Array.isArray(detail && detail.chat_logs) ? detail.chat_logs.slice() : [];
    return logs.sort((a, b) => {
      const at = parseTime(a && (a.created_at ?? a.date ?? a.time));
      const bt = parseTime(b && (b.created_at ?? b.date ?? b.time));
      return (at ? at.getTime() : 0) - (bt ? bt.getTime() : 0);
    });
  }

  function analyzeReportRules(detail, logsArg) {
    const n = detail || {};
    const logs = Array.isArray(logsArg) ? logsArg : getSortedLogs(n);
    const result = {
      rules: [],
      byRule: { "2.14": [], "2.4": [], "2.3": [], "2.2": [], "2.16": [], "2.1": [] },
      messageRules: new Map(),
      messageFound: new Map(),
      checkedAt: Date.now()
    };
    if (!logs.length) return result;

    const normName = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    const intruderSid = String(n.intruder_steamid || "").trim();
    const intruderName = normName(n.intruder);
    const belongsToIntruder = (msg) => {
      if (!msg || typeof msg !== "object") return false;
      const sid = String(msg.steam_id || msg.steamid || msg.player_steamid || "").trim();
      if (intruderSid && sid) return sid === intruderSid;
      const name = normName(msg.player_name || msg.name);
      if (intruderName && name) return name === intruderName;
      return true;
    };

    // Показываем нарушения только по сообщениям не старше 72 часов (настраивается удалённой конфигурацией).
    const nowMs = Date.now();
    const windowMs = remoteRuleWindowHours * 60 * 60 * 1000;
    const cutoffMs = nowMs - windowMs;
    const futureSkewMs = 5 * 60 * 1000;

    logs.forEach((msg, idx) => {
      if (!msg || typeof msg !== "object") return;
      if (!belongsToIntruder(msg)) return;
      const msgDate = parseTime(msg.created_at ?? msg.date ?? msg.time);
      if (!msgDate) return;
      const msgMs = msgDate.getTime();
      if (msgMs < cutoffMs || msgMs > nowMs + futureSkewMs) return;
      const rawText = String(msg.message || msg.text || "").replace(/\r\n/g, "\n").trim();
      if (!rawText) return;
      const norm = normalizeRuleText(rawText) || "";
      const found21 = findRule21Matches(norm);
      const found22 = findRule22Matches(norm);
      const found23 = findRule23Matches(norm, rawText, found21);
      const found24 = findRule24Matches(rawText, norm);
      const found214 = findRule214Matches(rawText, norm);
      const found216 = findRule216Matches(rawText, norm);
      // Приоритет правил (по тяжести наказания):
      // 2.14 → 2.4 → 2.3 → 2.2 → 2.16 → 2.1. В одном сообщении показываем
      // только старшее нарушение (если оно не отключено удалённой конфигурацией).
      const candidates = [
        ["2.14", found214], ["2.4", found24], ["2.3", found23],
        ["2.2", found22], ["2.16", found216], ["2.1", found21]
      ];
      const chosen = candidates.find(([id, arr]) => arr && arr.length && !remoteDisabledRules.has(id));
      if (chosen) {
        const [ruleId, found] = chosen;
        const author = String(msg.player_name || msg.name || n.intruder || "Игрок");
        const time = msg.created_at ?? msg.date ?? msg.time ?? null;
        result.byRule[ruleId].push({ index: idx, author, text: rawText, found, time });
        result.messageRules.set(idx, [ruleId]);
        result.messageFound.set(idx, { [ruleId]: found });
      }
    });
    result.rules = RULE_ORDER.filter((r) => result.byRule[r].length > 0);
    return result;
  }

  // ---------- роли / должности ----------
  function classifyRole(role) {
    const r = String(role || "").toLowerCase().replace(/\s+/g, " ").trim();
    if (!r) return "";
    if (/спонсор|sponsor/.test(r)) return "sponsor";
    if (/гл\.?\s*админ|главн[а-я]*\s*админ|ст\.?\s*админ|старш[а-я]*\s*админ|админ\s*\+|стафф|staff/.test(r)) return "adminplus";
    if (/админ|admin/.test(r)) return "admin";
    if (/модер|moder/.test(r)) return "mod";
    if (/медиа|media/.test(r)) return "media";
    return "other";
  }

  function roleIconSvg(kind) {
    if (kind === "adminplus") {
      const svg = svgIcon('<path d="M3 7l4.5 5L12 4l4.5 8L21 7v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7z" fill="currentColor" stroke="none"/>', 13);
      return svg;
    }
    if (kind === "sponsor") {
      return svgIcon('<path d="M6 3h12l3 6-9 12L3 9l3-6Z"/><path d="M3 9h18M9 3l3 18M15 3l-3 18"/>', 13);
    }
    if (kind === "mod") {
      return svgIcon('<path d="M12 3 4.5 6v5.5c0 4.5 3.1 8.3 7.5 9.5 4.4-1.2 7.5-5 7.5-9.5V6L12 3Z"/><path d="M12 8v4M12 15.5h.01"/>', 13);
    }
    if (kind === "media") {
      return svgIcon('<path d="m3 11 18-5v12L3 13v-2Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>', 13);
    }
    if (kind === "admin") {
      return svgIcon('<path d="M12 3 4.5 6v5.5c0 4.5 3.1 8.3 7.5 9.5 4.4-1.2 7.5-5 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/>', 13);
    }
    return svgIcon('<path d="M12 3 4.5 6v5.5c0 4.5 3.1 8.3 7.5 9.5 4.4-1.2 7.5-5 7.5-9.5V6L12 3Z"/>', 13);
  }

  function createRoleBox(role, small) {
    const label = String(role || "").trim();
    const kind = classifyRole(label) || "other";
    const box = h("span", "fs-role-box fs-role-box--" + kind + (small ? " fs-role-box--sm" : ""));
    box.title = "Должность игрока на проекте: " + label;
    box.appendChild(roleIconSvg(kind));
    box.appendChild(h("span", "fs-role-box-text", label));
    return box;
  }

  function getCachedRole(steamid) {
    const sid = normalizeSteamId(steamid);
    if (!sid) return null;
    const entry = roleCache.get(sid);
    if (entry && Date.now() - entry.ts < ROLE_TTL) return entry.role;
    const alt = altCache.get(sid);
    if (alt && alt.result && alt.result.player) {
      const role = alt.result.player.admin_role ? String(alt.result.player.admin_role).trim() : null;
      roleCache.set(sid, { ts: Date.now(), role });
      return role;
    }
    return undefined;
  }

  async function fetchRole(steamid) {
    const sid = normalizeSteamId(steamid);
    if (!sid) return null;
    const cached = getCachedRole(sid);
    if (cached !== undefined) return cached;
    if (roleInflight.has(sid)) return roleInflight.get(sid);
    const task = (async () => {
      try {
        const resp = await apiFetch(SITE + "/api/profile/" + encodeURIComponent(sid), { priority: true });
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        const data = await resp.json();
        let role = null;
        if (data) {
          const ag = data.admin_group;
          if (typeof ag === "string") role = ag;
          else if (ag && typeof ag === "object") role = ag.group_name || ag.groupName || ag.name || null;
          if (!role && data.admin_role) role = data.admin_role;
          if (!role && typeof data.admin === "string") role = data.admin;
          else if (!role && data.admin && typeof data.admin === "object") role = data.admin.group_name || data.admin.name || null;
        }
        role = role ? String(role).trim() : null;
        if (role && /^(игрок|player|user|нет|none)$/i.test(role)) role = null;
        roleCache.set(sid, { ts: Date.now(), role });
        return role;
      } catch (err) {
        if (!(err && (err.rateLimited || err.status === 429))) {
          roleCache.set(sid, { ts: Date.now(), role: null });
        }
        return null;
      }
    })();
    roleInflight.set(sid, task);
    try {
      return await task;
    } finally {
      roleInflight.delete(sid);
    }
  }

  function renderRoleForSid(steamid, role) {
    const sid = normalizeSteamId(steamid);
    if (!sid) return;
    if (role !== undefined) roleCache.set(sid, { ts: Date.now(), role: role || null });
    const finalRole = role !== undefined ? role : getCachedRole(sid);
    document.querySelectorAll('.fs-role-slot[data-fs-role-sid="' + sid + '"]').forEach((slot) => {
      slot.innerHTML = "";
      if (finalRole) slot.appendChild(createRoleBox(finalRole, true));
    });
  }

  function hydrateRoleSlots(root) {
    (root || document).querySelectorAll(".fs-role-slot[data-fs-role-sid]").forEach((slot) => {
      const sid = normalizeSteamId(slot.dataset.fsRoleSid);
      if (!sid) { slot.innerHTML = ""; return; }
      const cached = getCachedRole(sid);
      if (cached !== undefined) {
        slot.innerHTML = "";
        if (cached) slot.appendChild(createRoleBox(cached, true));
        return;
      }
      fetchRole(sid).then((role) => renderRoleForSid(sid, role));
    });
  }

  // ---------- styles ----------
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      /* ===== Fear Studio: reports page ===== */
      #fs-rate-notice {
        position: fixed !important;
        top: 14px !important;
        left: 50% !important;
        transform: translateX(-50%) !important;
        z-index: 2147482500 !important;
        display: none;
        max-width: calc(100vw - 24px);
        padding: 8px 15px !important;
        border-radius: 999px !important;
        background: rgba(16, 17, 26, 0.96) !important;
        border: 1px solid rgba(255, 190, 80, 0.6) !important;
        color: #ffd88a !important;
        font-family: "Segoe UI", ui-sans-serif, system-ui, sans-serif !important;
        font-size: 12px !important;
        font-weight: 700 !important;
        line-height: 1.25 !important;
        text-align: center !important;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5), 0 0 18px rgba(255, 176, 32, 0.22) !important;
        pointer-events: none !important;
        box-sizing: border-box !important;
      }
      /* Колонка действий шире, чтобы счётчик репортов и две кнопки не сжимались */
      .data-table--tickets-open {
        --cols: minmax(0, 0.9fr) minmax(0, 1.1fr) minmax(0, 1.1fr) minmax(290px, 1.4fr) 322px !important;
      }
      .data-table--tickets-open .data-table__cell--end {
        gap: 6px !important;
      }
      .data-table--tickets-open .data-table__cell--end .reports-count-badge {
        flex: 0 0 auto !important;
        min-width: max-content !important;
      }
      .fs-more-btn {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 7px !important;
        flex: 0 0 110px !important;
        height: 51px !important;
        width: 110px !important;
        min-width: 110px !important;
        max-width: 110px !important;
        padding: 14px 12px !important;
        margin: 0 !important;
        border-radius: 16px !important;
        border: 1px solid color-mix(in srgb, var(--fp-accent, #4d70ef) 50%, transparent) !important;
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 14%, transparent) !important;
        color: var(--fp-text, #f2f4fb) !important;
        font-family: inherit !important;
        font-size: 15px !important;
        font-weight: 600 !important;
        line-height: 1 !important;
        white-space: nowrap !important;
        cursor: pointer !important;
        box-sizing: border-box !important;
        text-transform: none !important;
        letter-spacing: 0 !important;
        transition: background .16s ease, border-color .16s ease, box-shadow .16s ease, transform .12s ease !important;
      }
      .fs-more-btn svg { width: 17px !important; height: 17px !important; flex: 0 0 auto !important; }
      .fs-more-btn:hover,
      .fs-more-btn:focus-visible {
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 26%, transparent) !important;
        border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 78%, transparent) !important;
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--fp-accent, #4d70ef) 18%, transparent), 0 6px 16px color-mix(in srgb, var(--fp-accent, #4d70ef) 26%, transparent) !important;
        color: var(--fp-text, #fff) !important;
        outline: none !important;
      }
      .fs-more-btn:active { transform: translateY(1px) !important; }

      .fs-alt-row {
        display: flex !important;
        justify-content: flex-start !important;
        margin: -3px 0 1px !important;
        padding: 0 2px !important;
        box-sizing: border-box !important;
        width: 100% !important;
      }
      .fs-alt-box {
        display: inline-flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 6px 8px !important;
        max-width: 100% !important;
        min-height: 34px !important;
        padding: 5px 10px !important;
        border-radius: 11px !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 12%, transparent) !important;
        background: color-mix(in srgb, var(--fp-surface, #151826) 88%, var(--fp-text, #fff) 4%) !important;
        color: var(--fp-text, #eef1f8) !important;
        font-family: inherit !important;
        font-size: 12px !important;
        line-height: 1.2 !important;
        box-sizing: border-box !important;
        transition: border-color .2s ease, box-shadow .2s ease, background .2s ease !important;
      }
      .fs-alt-head {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        flex: 0 0 auto !important;
        font-weight: 700 !important;
        font-size: 11.5px !important;
        letter-spacing: .02em !important;
        color: color-mix(in srgb, var(--fp-text, #fff) 86%, transparent) !important;
      }
      .fs-alt-head svg { width: 14px !important; height: 14px !important; color: var(--fp-accent, #6d8bff) !important; }
      .fs-alt-count {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        min-width: 20px !important;
        height: 18px !important;
        padding: 0 6px !important;
        border-radius: 999px !important;
        font-size: 10.5px !important;
        font-weight: 800 !important;
        color: color-mix(in srgb, var(--fp-text, #fff) 88%, transparent) !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 9%, transparent) !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 10%, transparent) !important;
        box-sizing: border-box !important;
      }
      .fs-alt-flag {
        display: inline-flex !important;
        align-items: center !important;
        gap: 3px !important;
        padding: 2px 6px !important;
        border-radius: 6px !important;
        font-size: 10px !important;
        font-weight: 800 !important;
        letter-spacing: .03em !important;
        text-transform: uppercase !important;
        white-space: nowrap !important;
      }
      .fs-alt-flag--ban {
        color: color-mix(in srgb, #ff4757 52%, var(--fp-text, #ffffff)) !important;
        background: rgba(255, 71, 87, 0.16) !important;
        border: 1px solid rgba(255, 71, 87, 0.5) !important;
        box-shadow: 0 0 10px rgba(255, 71, 87, 0.35) !important;
      }
      .fs-alt-flag--many {
        color: color-mix(in srgb, #b77900 62%, var(--fp-text, #ffffff)) !important;
        background: rgba(255, 210, 63, 0.14) !important;
        border: 1px solid color-mix(in srgb, #e0a800 72%, var(--fp-text, #ffffff)) !important;
        box-shadow: 0 0 10px rgba(255, 210, 63, 0.34) !important;
      }
      .fs-alt-list {
        display: inline-flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 5px !important;
        min-width: 0 !important;
      }
      .fs-alt-chip {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        max-width: 172px !important;
        padding: 2px 7px 2px 3px !important;
        border-radius: 999px !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 11%, transparent) !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 5%, transparent) !important;
        color: var(--fp-text, #f2f4fb) !important;
        text-decoration: none !important;
        font-size: 11px !important;
        line-height: 1.2 !important;
        transition: background .15s ease, border-color .15s ease, transform .12s ease !important;
      }
      .fs-alt-chip:hover {
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 18%, transparent) !important;
        border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 55%, transparent) !important;
        transform: translateY(-1px);
      }
      .fs-alt-chip img {
        width: 20px !important;
        height: 20px !important;
        border-radius: 50% !important;
        object-fit: cover !important;
        flex: 0 0 auto !important;
        background: rgba(255, 255, 255, 0.08) !important;
      }
      .fs-alt-chip-name {
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
        max-width: 94px !important;
        font-weight: 600 !important;
        color: inherit !important;
      }
      .fs-alt-chip-ban {
        flex: 0 0 auto !important;
        padding: 1px 5px !important;
        border-radius: 5px !important;
        background: rgba(255, 71, 87, 0.9) !important;
        color: #fff !important;
        font-size: 9px !important;
        font-weight: 800 !important;
        letter-spacing: .04em !important;
        text-transform: uppercase !important;
      }
      .fs-alt-chip.is-banned {
        border-color: rgba(255, 71, 87, 0.78) !important;
        background: rgba(255, 71, 87, 0.15) !important;
        color: color-mix(in srgb, #ff4757 48%, var(--fp-text, #ffffff)) !important;
        box-shadow: 0 0 10px rgba(255, 71, 87, 0.45), inset 0 0 8px rgba(255, 71, 87, 0.14) !important;
      }
      .fs-alt-chip.is-banned img { box-shadow: 0 0 0 1.5px rgba(255, 71, 87, 0.85) !important; }
      .fs-alt-chip.is-banned:hover {
        background: rgba(255, 71, 87, 0.26) !important;
        border-color: #ff6b7a !important;
      }
      .fs-alt-more {
        flex: 0 0 auto !important;
        padding: 3px 8px !important;
        height: 24px !important;
        border-radius: 999px !important;
        border: 1px dashed color-mix(in srgb, var(--fp-text, #fff) 22%, transparent) !important;
        background: transparent !important;
        color: color-mix(in srgb, var(--fp-text, #fff) 78%, transparent) !important;
        font: inherit !important;
        font-size: 10.5px !important;
        font-weight: 700 !important;
        cursor: pointer !important;
        white-space: nowrap !important;
        transition: background .15s ease, border-color .15s ease !important;
      }
      .fs-alt-more:hover {
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 16%, transparent) !important;
        border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 55%, transparent) !important;
        color: var(--fp-text, #fff) !important;
      }
      .fs-alt-muted {
        color: color-mix(in srgb, var(--fp-text, #fff) 55%, transparent) !important;
        font-size: 11.5px !important;
        font-weight: 500 !important;
      }
      .fs-alt-dots { display: inline-flex !important; gap: 4px !important; align-items: center !important; }
      .fs-alt-dots i {
        width: 6px; height: 6px; border-radius: 50%;
        background: color-mix(in srgb, var(--fp-text, #fff) 50%, transparent);
        animation: fsAltDot 1s ease-in-out infinite;
      }
      .fs-alt-dots i:nth-child(2) { animation-delay: .15s; }
      .fs-alt-dots i:nth-child(3) { animation-delay: .3s; }
      @keyframes fsAltDot { 0%, 100% { opacity: .25; transform: translateY(2px); } 50% { opacity: 1; transform: translateY(-2px); } }

      .fs-alt-box--danger {
        border-color: rgba(255, 71, 87, 0.82) !important;
        background: color-mix(in srgb, #ff4757 13%, var(--fp-surface, #151826)) !important;
        animation: fsAltRedPulse 1.9s ease-in-out infinite !important;
      }
      @keyframes fsAltRedPulse {
        0%, 100% { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.45), 0 0 12px rgba(255, 71, 87, 0.34), inset 0 0 10px rgba(255, 71, 87, 0.08); }
        50% { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.9), 0 0 26px rgba(255, 71, 87, 0.68), inset 0 0 16px rgba(255, 71, 87, 0.18); }
      }
      .fs-alt-box--many {
        border-color: color-mix(in srgb, #e0a800 74%, var(--fp-text, #ffffff)) !important;
        background: color-mix(in srgb, #ffd23f 11%, var(--fp-surface, #151826)) !important;
        animation: fsAltYellowPulse 1.9s ease-in-out infinite !important;
      }
      @keyframes fsAltYellowPulse {
        0%, 100% { box-shadow: 0 0 0 1px rgba(255, 210, 63, 0.45), 0 0 12px rgba(255, 200, 40, 0.34), inset 0 0 10px rgba(255, 210, 63, 0.08); }
        50% { box-shadow: 0 0 0 1px rgba(255, 210, 63, 0.92), 0 0 26px rgba(255, 210, 63, 0.68), inset 0 0 16px rgba(255, 210, 63, 0.18); }
      }
      .fs-alt-box--danger.fs-alt-box--many {
        border-color: rgba(255, 96, 101, 0.88) !important;
        background: color-mix(in srgb, #ff5a5f 10%, color-mix(in srgb, #ffd23f 9%, var(--fp-surface, #151826))) !important;
        animation: fsAltBothPulse 1.9s ease-in-out infinite !important;
      }
      @keyframes fsAltBothPulse {
        0%, 100% { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.55), 0 0 14px rgba(255, 71, 87, 0.36), 0 0 20px rgba(255, 210, 63, 0.26); }
        50% { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.95), 0 0 24px rgba(255, 71, 87, 0.62), 0 0 36px rgba(255, 210, 63, 0.6); }
      }
      .fs-alt-box--danger.fs-alt-box--many .fs-alt-count {
        color: color-mix(in srgb, #b77900 62%, var(--fp-text, #ffffff)) !important;
        border-color: color-mix(in srgb, #e0a800 72%, var(--fp-text, #ffffff)) !important;
        background: rgba(255, 210, 63, 0.16) !important;
        animation: fsAltYellowPulse 1.9s ease-in-out infinite !important;
      }
      .fs-alt-box--empty { opacity: .82 !important; }
      .fs-alt-box--error { border-color: rgba(255, 170, 80, 0.35) !important; }
      .fs-alt-box--error .fs-alt-muted { color: #ffc57a !important; }

      /* ===== Modal ===== */
      .fs-modal-backdrop {
        --fs-accent: var(--fp-accent, #4d70ef);
        --fs-bg: var(--fp-bg, #0b0d16);
        --fs-surface: var(--fp-surface, #141826);
        --fs-text: var(--fp-text, #eef1f8);
        --fs-text2: var(--fp-text2, #9aa3b8);
        --fs-line: color-mix(in srgb, var(--fs-text) 10%, transparent);
        --fs-panel: color-mix(in srgb, var(--fs-text) 4.5%, var(--fs-surface));
        --fs-panel-2: color-mix(in srgb, var(--fs-text) 8%, var(--fs-surface));
        position: fixed !important;
        inset: 0 !important;
        z-index: 2147482600 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        padding: 22px !important;
        background: rgba(3, 5, 10, 0.72) !important;
        backdrop-filter: blur(8px) saturate(115%) !important;
        -webkit-backdrop-filter: blur(8px) saturate(115%) !important;
        font-family: "Segoe UI", ui-sans-serif, system-ui, -apple-system, Roboto, Arial, sans-serif !important;
        color: var(--fs-text) !important;
        opacity: 0;
        transition: opacity .18s ease;
        box-sizing: border-box !important;
      }
      .fs-modal-backdrop.fs-open { opacity: 1; }
      .fs-modal-backdrop *, .fs-modal-backdrop *::before, .fs-modal-backdrop *::after { box-sizing: border-box; }
      .fs-modal {
        position: relative;
        display: flex;
        flex-direction: column;
        width: min(940px, 100%);
        max-height: min(90vh, 860px);
        border-radius: 20px;
        overflow: hidden;
        background:
          radial-gradient(120% 60% at 100% 0%, color-mix(in srgb, var(--fs-accent) 16%, transparent), transparent 55%),
          radial-gradient(80% 50% at 0% 0%, color-mix(in srgb, var(--fs-accent) 9%, transparent), transparent 60%),
          linear-gradient(165deg, color-mix(in srgb, var(--fs-surface) 92%, #fff 4%), var(--fs-surface));
        border: 1px solid color-mix(in srgb, var(--fs-text) 13%, transparent);
        box-shadow: 0 32px 90px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(0, 0, 0, 0.25), inset 0 1px 0 color-mix(in srgb, var(--fs-text) 8%, transparent);
        transform: translateY(14px) scale(0.985);
        transition: transform .2s cubic-bezier(0.2, 0.9, 0.3, 1);
        color: var(--fs-text);
      }
      .fs-modal-backdrop.fs-open .fs-modal { transform: none; }

      .fs-modal-head {
        display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
        padding: 18px 20px 14px;
        border-bottom: 1px solid var(--fs-line);
        flex-shrink: 0;
      }
      .fs-eyebrow {
        display: inline-flex; align-items: center; gap: 6px;
        font-size: 10.5px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase;
        color: var(--fs-accent);
      }
      .fs-eyebrow svg { width: 13px; height: 13px; }
      .fs-modal-title {
        margin: 5px 0 0; padding: 0;
        font-size: 21px; font-weight: 800; line-height: 1.15;
        color: var(--fs-text); letter-spacing: -0.01em;
        overflow-wrap: anywhere;
      }
      .fs-modal-sub {
        margin-top: 4px;
        font-size: 12px; color: var(--fs-text2);
        display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px;
      }
      .fs-modal-sub b { color: var(--fs-text); font-weight: 700; font-family: ui-monospace, Consolas, monospace; }
      .fs-icon-btn {
        width: 34px; height: 34px; flex: 0 0 34px;
        display: inline-flex; align-items: center; justify-content: center;
        border-radius: 10px;
        border: 1px solid var(--fs-line);
        background: color-mix(in srgb, var(--fs-text) 5%, transparent);
        color: var(--fs-text2);
        cursor: pointer;
        transition: background .15s ease, color .15s ease, border-color .15s ease;
      }
      .fs-icon-btn:hover { background: color-mix(in srgb, var(--fs-text) 11%, transparent); color: var(--fs-text); }
      .fs-icon-btn svg { width: 15px; height: 15px; }
      .fs-icon-btn.is-copied { color: #3ee08f; border-color: rgba(62, 224, 143, 0.45); }

      .fs-modal-body { overflow-y: auto; padding: 16px 20px 20px; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--fs-text) 20%, transparent) transparent; }
      .fs-modal-body::-webkit-scrollbar { width: 8px; }
      .fs-modal-body::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--fs-text) 18%, transparent); border-radius: 99px; }

      .fs-report-tabs {
        display: flex; flex-wrap: wrap; gap: 6px;
        padding: 12px 20px 0;
        flex-shrink: 0;
      }
      .fs-report-tab {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 7px 11px;
        border-radius: 10px;
        border: 1px solid var(--fs-line);
        background: color-mix(in srgb, var(--fs-text) 4%, transparent);
        color: var(--fs-text2);
        font: inherit; font-size: 11.5px; font-weight: 600;
        cursor: pointer;
        transition: .15s ease;
        white-space: nowrap;
      }
      .fs-report-tab:hover { color: var(--fs-text); border-color: color-mix(in srgb, var(--fs-accent) 40%, transparent); }
      .fs-report-tab.is-active {
        color: #fff;
        background: linear-gradient(135deg, color-mix(in srgb, var(--fs-accent) 92%, #fff 0%), color-mix(in srgb, var(--fs-accent) 70%, #000 14%));
        border-color: transparent;
        box-shadow: 0 5px 16px color-mix(in srgb, var(--fs-accent) 34%, transparent);
      }
      .fs-report-tab small { opacity: .75; font-size: 10.5px; font-weight: 600; }

      .fs-people { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
      .fs-person {
        position: relative;
        padding: 12px;
        border-radius: 14px;
        border: 1px solid var(--fs-line);
        background: var(--fs-panel);
        min-width: 0;
      }
      .fs-person--reported { border-color: color-mix(in srgb, #ff5c6c 42%, var(--fs-line)); background: linear-gradient(150deg, rgba(255, 92, 108, 0.09), var(--fs-panel) 60%); }
      .fs-person-role {
        display: inline-flex; align-items: center; gap: 5px;
        font-size: 10px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase;
        color: var(--fs-text2);
        margin-bottom: 8px;
      }
      .fs-person-role svg { width: 12px; height: 12px; }
      .fs-person--reported .fs-person-role { color: #ff9aa4; }
      .fs-person-main { display: flex; align-items: center; gap: 10px; min-width: 0; }
      .fs-person-avatar {
        width: 46px; height: 46px; flex: 0 0 46px;
        border-radius: 12px; object-fit: cover;
        border: 2px solid color-mix(in srgb, var(--fs-text) 14%, transparent);
        background: color-mix(in srgb, var(--fs-text) 8%, transparent);
      }
      .fs-person--reported .fs-person-avatar { border-color: rgba(255, 92, 108, 0.55); }
      .fs-person-info { min-width: 0; flex: 1; }
      .fs-person-name {
        font-size: 14.5px; font-weight: 750; color: var(--fs-text);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        text-decoration: none;
      }
      a.fs-person-name:hover { color: var(--fs-accent); text-decoration: underline; }
      .fs-steam-row { display: flex; align-items: center; gap: 5px; margin-top: 3px; min-width: 0; }
      .fs-steamid {
        font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
        font-size: 11px; letter-spacing: .01em;
        color: var(--fs-text2);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        user-select: all;
      }
      .fs-copy-btn {
        width: 22px; height: 22px; flex: 0 0 22px;
        display: inline-flex; align-items: center; justify-content: center;
        border-radius: 6px; border: 1px solid transparent;
        background: transparent; color: var(--fs-text2);
        cursor: pointer; transition: .15s ease;
      }
      .fs-copy-btn:hover { background: color-mix(in srgb, var(--fs-text) 10%, transparent); color: var(--fs-text); }
      .fs-copy-btn svg { width: 12px; height: 12px; }
      .fs-copy-btn.is-copied { color: #3ee08f; }
      .fs-person-links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
      .fs-link-btn {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 6px 10px;
        border-radius: 8px;
        border: 1px solid var(--fs-line);
        background: color-mix(in srgb, var(--fs-text) 5%, transparent);
        color: var(--fs-text);
        font-size: 11.5px; font-weight: 650;
        text-decoration: none;
        transition: .15s ease;
        white-space: nowrap;
      }
      .fs-link-btn svg { width: 12px; height: 12px; }
      .fs-link-btn:hover { background: color-mix(in srgb, var(--fs-text) 11%, transparent); border-color: color-mix(in srgb, var(--fs-text) 22%, transparent); color: var(--fs-text); }
      .fs-link-btn--primary {
        background: color-mix(in srgb, var(--fs-accent) 18%, transparent);
        border-color: color-mix(in srgb, var(--fs-accent) 52%, transparent);
        color: var(--fs-text);
      }
      .fs-link-btn--primary:hover {
        background: color-mix(in srgb, var(--fs-accent) 30%, transparent);
        border-color: var(--fs-accent);
        box-shadow: 0 0 16px color-mix(in srgb, var(--fs-accent) 24%, transparent);
      }

      .fs-meta { display: grid; grid-template-columns: 1.1fr 1.3fr 1fr 0.9fr; gap: 8px; margin-bottom: 14px; }
      .fs-meta-tile {
        min-width: 0;
        padding: 9px 11px;
        border-radius: 12px;
        border: 1px solid var(--fs-line);
        background: color-mix(in srgb, var(--fs-text) 3%, transparent);
      }
      .fs-meta-label { display: flex; align-items: center; gap: 5px; font-size: 10px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; color: var(--fs-text2); }
      .fs-meta-label svg { width: 11px; height: 11px; }
      .fs-meta-value { margin-top: 4px; font-size: 12.5px; font-weight: 650; color: var(--fs-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .fs-meta-value small { display: block; margin-top: 1px; font-size: 10.5px; font-weight: 500; color: var(--fs-text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .fs-meta-value a { color: var(--fs-accent); text-decoration: none; display: inline-flex; align-items: center; gap: 4px; }
      .fs-meta-value a:hover { text-decoration: underline; }
      .fs-meta-value a svg { width: 11px; height: 11px; }

      .fs-chat-section {
        border-radius: 14px;
        border: 1px solid var(--fs-line);
        background: var(--fs-panel);
        overflow: hidden;
      }
      .fs-chat-head {
        display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
        padding: 11px 13px;
        border-bottom: 1px solid var(--fs-line);
        background: color-mix(in srgb, var(--fs-text) 3%, transparent);
      }
      .fs-chat-title { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 750; color: var(--fs-text); }
      .fs-chat-title svg { width: 15px; height: 15px; color: var(--fs-accent); }
      .fs-chat-count { font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: color-mix(in srgb, var(--fs-accent) 16%, transparent); border: 1px solid color-mix(in srgb, var(--fs-accent) 30%, transparent); color: var(--fs-text); }
      .fs-chat-actions { display: inline-flex; gap: 6px; flex-wrap: wrap; }
      .fs-chat-btn {
        display: inline-flex; align-items: center; gap: 5px;
        height: 28px; padding: 0 10px;
        border-radius: 8px;
        border: 1px solid var(--fs-line);
        background: color-mix(in srgb, var(--fs-text) 5%, transparent);
        color: var(--fs-text);
        font: inherit; font-size: 11.5px; font-weight: 650;
        cursor: pointer; transition: .15s ease; white-space: nowrap;
      }
      .fs-chat-btn:hover { background: color-mix(in srgb, var(--fs-accent) 18%, transparent); border-color: color-mix(in srgb, var(--fs-accent) 45%, transparent); }
      .fs-chat-btn:disabled { opacity: .45; cursor: default; pointer-events: none; }
      .fs-chat-btn svg { width: 12px; height: 12px; }
      .fs-chat-list {
        display: flex; flex-direction: column; gap: 6px;
        padding: 10px 11px 12px;
        max-height: 360px; min-height: 90px;
        overflow-y: auto;
        scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--fs-text) 20%, transparent) transparent;
      }
      .fs-chat-list::-webkit-scrollbar { width: 7px; }
      .fs-chat-list::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--fs-text) 18%, transparent); border-radius: 99px; }
      .fs-msg {
        display: flex; align-items: flex-start; gap: 8px;
        padding: 7px 9px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--fs-text) 3.5%, transparent);
        border: 1px solid color-mix(in srgb, var(--fs-text) 6%, transparent);
        max-width: 92%;
      }
      .fs-msg--other {
        align-self: flex-end;
        background: color-mix(in srgb, var(--fs-accent) 10%, transparent);
        border-color: color-mix(in srgb, var(--fs-accent) 20%, transparent);
      }
      .fs-msg-avatar { width: 24px; height: 24px; flex: 0 0 24px; border-radius: 7px; object-fit: cover; margin-top: 1px; background: color-mix(in srgb, var(--fs-text) 8%, transparent); }
      .fs-msg-body { min-width: 0; flex: 1; }
      .fs-msg-head { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; margin-bottom: 2px; }
      .fs-msg-name { font-size: 11.5px; font-weight: 750; color: var(--fs-accent); overflow-wrap: anywhere; }
      .fs-msg-team { font-size: 9px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; padding: 1px 5px; border-radius: 4px; background: color-mix(in srgb, var(--fs-text) 10%, transparent); color: var(--fs-text2); }
      .fs-msg-time { font-size: 10px; color: var(--fs-text2); white-space: nowrap; margin-left: auto; }
      .fs-msg-text { font-size: 12.5px; line-height: 1.42; color: var(--fs-text); white-space: pre-wrap; overflow-wrap: anywhere; }
      .fs-chat-empty, .fs-chat-loading, .fs-modal-error {
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
        padding: 28px 16px; text-align: center;
        color: var(--fs-text2); font-size: 13px;
      }
      .fs-modal-error { color: #ff9aa4; }
      .fs-chat-empty svg, .fs-modal-error svg { width: 26px; height: 26px; opacity: .7; }
      .fs-spinner {
        width: 22px; height: 22px; border-radius: 50%;
        border: 2.5px solid color-mix(in srgb, var(--fs-text) 18%, transparent);
        border-top-color: var(--fs-accent);
        animation: fsSpin .8s linear infinite;
      }
      @keyframes fsSpin { to { transform: rotate(360deg); } }

      .fs-modal-footnote {
        display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
        margin-top: 10px; padding: 0 2px;
        font-size: 11px; color: var(--fs-text2);
      }
      .fs-modal-footnote a { color: var(--fs-accent); text-decoration: none; }
      .fs-modal-footnote a:hover { text-decoration: underline; }

      /* ===== Правила 2.1 / 2.2: поп-ап в строке репорта ===== */
      .data-table__row.fs-rule-broken .data-table__cell--end {
        flex-wrap: wrap !important;
        justify-content: flex-start !important;
        align-content: center !important;
        row-gap: 6px !important;
        column-gap: 6px !important;
      }
      .data-table__row.fs-rule-broken .data-table__cell--end .fs-rule-pill {
        flex: 0 0 100% !important;
        order: -1 !important;
      }
      .fs-rule-pill {
        display: flex !important;
        align-items: center !important;
        gap: 8px !important;
        width: 100% !important;
        max-width: 100% !important;
        min-width: 0 !important;
        padding: 6px 8px !important;
        margin: 0 !important;
        border-radius: 10px !important;
        border: 1px solid rgba(255, 71, 87, 0.74) !important;
        background: linear-gradient(135deg, rgba(255, 71, 87, 0.26), rgba(255, 71, 87, 0.10)) !important;
        color: color-mix(in srgb, #ff4757 42%, var(--fp-text, #ffffff)) !important;
        font-family: inherit !important;
        text-align: left !important;
        cursor: pointer !important;
        box-sizing: border-box !important;
        text-transform: none !important;
        letter-spacing: 0 !important;
        box-shadow: 0 0 14px rgba(255, 71, 87, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.08) !important;
        animation: fsRulePulseRed 2.1s ease-in-out infinite !important;
        transition: transform .12s ease, filter .15s ease !important;
      }
      .fs-rule-pill:hover { filter: brightness(1.08); transform: translateY(-1px); }
      .fs-rule-pill:active { transform: translateY(0); }
      .fs-rule-pill:focus-visible { outline: 2px solid #ff4757; outline-offset: 2px; }
      .fs-rule-pill--21 {
        border-color: color-mix(in srgb, #e0a800 72%, var(--fp-text, #ffffff)) !important;
        background: linear-gradient(135deg, rgba(255, 176, 32, 0.25), rgba(255, 176, 32, 0.09)) !important;
        color: color-mix(in srgb, #b77900 64%, var(--fp-text, #ffffff)) !important;
        box-shadow: 0 0 14px rgba(255, 176, 32, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.08) !important;
        animation: fsRulePulseAmber 2.1s ease-in-out infinite !important;
      }
      .fs-rule-pill--21:focus-visible { outline-color: #e0a100; }
      .fs-rule-pill--both {
        border-color: rgba(255, 71, 87, 0.85) !important;
        background: linear-gradient(135deg, rgba(255, 71, 87, 0.26), rgba(255, 176, 32, 0.16)) !important;
        color: color-mix(in srgb, #ff4757 42%, var(--fp-text, #ffffff)) !important;
      }
      .fs-rule-ico {
        width: 22px !important; height: 22px !important; flex: 0 0 22px !important;
        display: grid !important; place-items: center !important;
        border-radius: 7px !important;
        background: #ff4757 !important; color: #fff !important;
        font-size: 14px !important; font-weight: 900 !important; line-height: 1 !important;
        box-shadow: 0 0 10px rgba(255, 71, 87, 0.5) !important;
      }
      .fs-rule-pill--21 .fs-rule-ico { background: #e0a100 !important; color: #1a1100 !important; box-shadow: 0 0 10px rgba(255, 176, 32, 0.45) !important; }
      .fs-rule-text { display: flex !important; flex-direction: column !important; min-width: 0 !important; flex: 1 !important; gap: 1px !important; }
      .fs-rule-title { display: block !important; font-size: 12px !important; font-weight: 800 !important; line-height: 1.18 !important; color: inherit !important; overflow-wrap: anywhere; }
      .fs-rule-sub { display: block !important; font-size: 9.5px !important; font-weight: 600 !important; line-height: 1.2 !important; opacity: .88; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; color: inherit !important; }
      @keyframes fsRulePulseRed {
        0%, 100% { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.35), 0 0 10px rgba(255, 71, 87, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.08); }
        50% { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.88), 0 0 20px rgba(255, 71, 87, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.08); }
      }
      @keyframes fsRulePulseAmber {
        0%, 100% { box-shadow: 0 0 0 1px rgba(255, 176, 32, 0.32), 0 0 10px rgba(255, 176, 32, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.08); }
        50% { box-shadow: 0 0 0 1px rgba(255, 176, 32, 0.85), 0 0 20px rgba(255, 176, 32, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.08); }
      }

      /* ===== Бейдж должности ===== */
      .fs-alt-row { gap: 6px !important; flex-wrap: wrap !important; align-items: center !important; }
      .fs-spam-pill {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        height: 28px !important;
        padding: 0 10px !important;
        border-radius: 9px !important;
        border: 1px solid rgba(255, 170, 90, 0.85) !important;
        background: linear-gradient(135deg, #ffd36b, #ff8a4c) !important;
        color: #2a1300 !important;
        font-family: inherit !important;
        font-size: 11.5px !important;
        font-weight: 800 !important;
        line-height: 1 !important;
        letter-spacing: 0.01em !important;
        white-space: nowrap !important;
        box-sizing: border-box !important;
        flex: 0 0 auto !important;
        box-shadow: 0 0 12px rgba(255, 138, 76, 0.42) !important;
        text-transform: none !important;
      }
      .fs-spam-pill svg { width: 13px !important; height: 13px !important; display: block !important; flex: 0 0 auto !important; }
      .fs-role-box {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        height: 28px !important;
        padding: 0 9px !important;
        border-radius: 9px !important;
        border: 1px solid transparent !important;
        font-family: inherit !important;
        font-size: 11.5px !important;
        font-weight: 800 !important;
        letter-spacing: 0.01em !important;
        line-height: 1 !important;
        white-space: nowrap !important;
        box-sizing: border-box !important;
        flex: 0 0 auto !important;
        text-transform: none !important;
      }
      .fs-role-box svg { width: 13px !important; height: 13px !important; flex: 0 0 auto !important; display: block !important; }
      .fs-role-box--sm { height: 22px !important; padding: 0 7px !important; border-radius: 7px !important; font-size: 10px !important; gap: 4px !important; }
      .fs-role-box--sm svg { width: 11px !important; height: 11px !important; }
      .fs-role-box--adminplus { background: linear-gradient(135deg, #ffe08a, #ffb020) !important; color: #2a1a00 !important; border-color: rgba(255, 205, 90, 0.85) !important; box-shadow: 0 0 12px rgba(255, 176, 32, 0.42) !important; }
      .fs-role-box--admin { background: linear-gradient(135deg, #ffb37a, #ff8440) !important; color: #2a1200 !important; border-color: rgba(255, 150, 80, 0.85) !important; box-shadow: 0 0 12px rgba(255, 132, 64, 0.38) !important; }
      .fs-role-box--mod { background: linear-gradient(135deg, #ff9cc2, #e8528a) !important; color: #2c0617 !important; border-color: rgba(255, 120, 170, 0.8) !important; box-shadow: 0 0 12px rgba(232, 82, 138, 0.36) !important; }
      .fs-role-box--sponsor { background: linear-gradient(135deg, #6ff0e2, #19b9c9) !important; color: #032a2f !important; border-color: rgba(60, 220, 230, 0.8) !important; box-shadow: 0 0 12px rgba(40, 200, 215, 0.36) !important; }
      .fs-role-box--media { background: linear-gradient(135deg, #c7a6ff, #8a5cf6) !important; color: #170a33 !important; border-color: rgba(160, 120, 255, 0.8) !important; box-shadow: 0 0 12px rgba(138, 92, 246, 0.36) !important; }
      .fs-role-box--other { background: linear-gradient(135deg, color-mix(in srgb, var(--fp-accent, #4d70ef) 82%, #fff 18%), color-mix(in srgb, var(--fp-accent, #4d70ef) 78%, #000 22%)) !important; color: #fff !important; border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 70%, transparent) !important; box-shadow: 0 0 12px color-mix(in srgb, var(--fp-accent, #4d70ef) 36%, transparent) !important; }
      .fs-role-slot { display: inline-flex !important; align-items: center !important; min-width: 0 !important; }
      .fs-role-slot:empty { display: none !important; }

      /* ===== Модалка: баннеры правил и подсветка сообщений ===== */
      .fs-person-name-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
      .fs-person-name-row .fs-person-name { min-width: 0; }
      .fs-rule-banners { display: grid; gap: 8px; margin-bottom: 12px; }
      .fs-rule-banner {
        display: flex; align-items: flex-start; gap: 10px;
        padding: 11px 12px;
        border-radius: 13px;
        border: 1px solid rgba(255, 71, 87, 0.65);
        background: linear-gradient(135deg, color-mix(in srgb, #ff4757 18%, var(--fs-panel)), color-mix(in srgb, #ff4757 7%, var(--fs-panel)));
        box-shadow: 0 0 22px rgba(255, 71, 87, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.06);
        animation: fsBannerGlowRed 2.4s ease-in-out infinite;
      }
      .fs-rule-banner--21 {
        border-color: color-mix(in srgb, #e0a800 70%, var(--fs-text));
        background: linear-gradient(135deg, color-mix(in srgb, #ffb020 18%, var(--fs-panel)), color-mix(in srgb, #ffb020 7%, var(--fs-panel)));
        box-shadow: 0 0 22px rgba(255, 176, 32, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.06);
        animation: fsBannerGlowAmber 2.4s ease-in-out infinite;
      }
      .fs-rule-banner-ico {
        width: 34px; height: 34px; flex: 0 0 34px;
        display: grid; place-items: center;
        border-radius: 10px;
        background: #ff4757; color: #fff;
        font-size: 18px; font-weight: 900; line-height: 1;
        box-shadow: 0 0 14px rgba(255, 71, 87, 0.45);
      }
      .fs-rule-banner--21 .fs-rule-banner-ico { background: #e0a100; color: #1a1100; box-shadow: 0 0 14px rgba(255, 176, 32, 0.4); }
      .fs-rule-banner-main { min-width: 0; flex: 1; }
      .fs-rule-banner-title { font-size: 13.5px; font-weight: 800; line-height: 1.25; color: color-mix(in srgb, #ff4757 42%, var(--fs-text)); }
      .fs-rule-banner--21 .fs-rule-banner-title { color: color-mix(in srgb, #b77900 64%, var(--fs-text)); }
      .fs-rule-banner-sub { margin-top: 2px; font-size: 11.5px; color: var(--fs-text2); line-height: 1.4; }
      .fs-rule-banner-quotes { display: grid; gap: 4px; margin-top: 7px; }
      .fs-rule-quote {
        padding: 6px 9px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--fs-text) 6%, transparent);
        border-left: 3px solid rgba(255, 71, 87, 0.78);
        font-size: 12px; line-height: 1.4;
        color: var(--fs-text);
        overflow-wrap: anywhere;
        cursor: pointer;
        transition: background .15s ease, transform .12s ease;
      }
      .fs-rule-quote:hover { background: color-mix(in srgb, var(--fs-text) 11%, transparent); transform: translateX(2px); }
      .fs-rule-banner--21 .fs-rule-quote { border-left-color: #d99b00; }
      .fs-rule-quote b { font-weight: 650; color: var(--fs-text); }
      .fs-rule-quote small { display: block; margin-top: 2px; color: var(--fs-text2); font-size: 10.5px; }
      .fs-msg--flash { animation: fsMsgFlash 1.15s ease-out; }
      @keyframes fsMsgFlash {
        0% { box-shadow: 0 0 0 0 rgba(255, 255, 255, 0), inset 3px 0 0 #ff4757; }
        28% { box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.55), 0 0 26px rgba(255, 255, 255, 0.32), inset 3px 0 0 #ff4757; }
        100% { box-shadow: 0 0 0 0 rgba(255, 255, 255, 0), inset 3px 0 0 #ff4757; }
      }
      @keyframes fsBannerGlowRed {
        0%, 100% { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.25), 0 0 14px rgba(255, 71, 87, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.06); }
        50% { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.55), 0 0 26px rgba(255, 71, 87, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.06); }
      }
      @keyframes fsBannerGlowAmber {
        0%, 100% { box-shadow: 0 0 0 1px rgba(255, 176, 32, 0.25), 0 0 14px rgba(255, 176, 32, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.06); }
        50% { box-shadow: 0 0 0 1px rgba(255, 176, 32, 0.55), 0 0 26px rgba(255, 176, 32, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.06); }
      }
      .fs-msg--violation {
        border-color: color-mix(in srgb, #ff4757 52%, transparent) !important;
        background: color-mix(in srgb, #ff4757 9%, transparent) !important;
        box-shadow: inset 3px 0 0 #ff4757, 0 0 14px rgba(255, 71, 87, 0.14) !important;
      }
      .fs-msg--violation.fs-msg--violation-21 {
        border-color: color-mix(in srgb, #e0a800 55%, transparent) !important;
        background: color-mix(in srgb, #ffb020 9%, transparent) !important;
        box-shadow: inset 3px 0 0 #d99b00, 0 0 14px rgba(255, 176, 32, 0.12) !important;
      }
      .fs-msg-rule {
        display: inline-flex; align-items: center;
        padding: 1px 5px; border-radius: 5px;
        font-size: 9px; font-weight: 850; letter-spacing: 0.03em; line-height: 1.45;
        background: #ff4757; color: #fff;
      }
      .fs-msg-rule--21 { background: #e0a100; color: #1a1100; }

      /* ===== Report spam ===== */
      .fs-spam-banner {
        display: flex; align-items: flex-start; gap: 10px;
        padding: 11px 12px;
        margin-bottom: 12px;
        border-radius: 13px;
        border: 1px solid rgba(255, 138, 76, 0.65);
        background: linear-gradient(135deg, color-mix(in srgb, #ff8a4c 18%, var(--fs-panel)), color-mix(in srgb, #ff8a4c 7%, var(--fs-panel)));
        box-shadow: 0 0 20px rgba(255, 138, 76, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.06);
        color: color-mix(in srgb, #c2470e 34%, var(--fs-text));
      }
      .fs-spam-banner > svg { width: 20px; height: 20px; flex: 0 0 20px; margin-top: 2px; color: color-mix(in srgb, #c2470e 50%, var(--fs-text)); }
      .fs-spam-main { min-width: 0; flex: 1; }
      .fs-spam-banner-title { font-size: 13.5px; font-weight: 800; line-height: 1.25; color: color-mix(in srgb, #c2470e 45%, var(--fs-text)); }
      .fs-spam-banner-sub { margin-top: 2px; font-size: 11.5px; color: var(--fs-text2); line-height: 1.4; }
      .fs-chat-note {
        padding: 7px 12px;
        border-bottom: 1px solid color-mix(in srgb, var(--fs-text) 8%, transparent);
        background: color-mix(in srgb, var(--fs-text) 2.5%, transparent);
        font-size: 11px;
        line-height: 1.4;
        color: var(--fs-text2);
      }

      /* ===== Сводка и фильтр по правилам на странице репортов ===== */
      .fs-reports-summary {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 7px !important;
        width: 100% !important;
        margin: 0 0 2px !important;
        padding: 9px 11px !important;
        border-radius: 14px !important;
        border: 1px solid color-mix(in srgb, var(--fp-accent, #4d70ef) 34%, transparent) !important;
        background: color-mix(in srgb, var(--fp-card, #1b1a25) 86%, transparent) !important;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.18) !important;
        color: var(--fp-text, #f2f4fb) !important;
        font-family: inherit !important;
        font-size: 12px !important;
        box-sizing: border-box !important;
      }
      .fs-sum-label {
        font-size: 10.5px !important; font-weight: 800 !important;
        letter-spacing: .08em !important; text-transform: uppercase !important;
        color: var(--fp-muted, #9aa1b8) !important; margin-right: 2px !important;
      }
      .fs-sum-total {
        font-size: 11.5px !important; font-weight: 650 !important;
        color: var(--fp-text, #f2f4fb) !important; white-space: nowrap !important;
        margin-right: 2px !important;
      }
      .fs-sum-chip {
        display: inline-flex !important; align-items: center !important; gap: 5px !important;
        height: 28px !important; padding: 0 10px !important;
        border-radius: 9px !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 14%, transparent) !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 5%, transparent) !important;
        color: var(--fp-text, #fff) !important;
        font-family: inherit !important; font-size: 11.5px !important; font-weight: 700 !important;
        line-height: 1 !important; white-space: nowrap !important; cursor: pointer !important;
        box-sizing: border-box !important; text-transform: none !important; letter-spacing: 0 !important;
        transition: background .15s ease, border-color .15s ease, transform .12s ease, opacity .15s ease !important;
      }
      .fs-sum-chip:hover { transform: translateY(-1px); border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 55%, transparent) !important; }
      .fs-sum-chip.is-empty { opacity: .5 !important; }
      .fs-sum-chip.is-active {
        border-color: var(--fp-accent, #4d70ef) !important;
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 24%, transparent) !important;
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--fp-accent, #4d70ef) 30%, transparent) !important;
        opacity: 1 !important;
      }
      .fs-sum-chip--24 { border-color: rgba(255, 71, 87, .6) !important; color: color-mix(in srgb, #ff4757 42%, var(--fp-text, #fff)) !important; }
      .fs-sum-chip--23 { border-color: rgba(255, 71, 87, .46) !important; color: color-mix(in srgb, #ff4757 32%, var(--fp-text, #fff)) !important; }
      .fs-sum-chip--22 { border-color: rgba(255, 128, 72, .55) !important; color: color-mix(in srgb, #ff8048 36%, var(--fp-text, #fff)) !important; }
      .fs-sum-chip--21 { border-color: rgba(224, 168, 0, .62) !important; color: color-mix(in srgb, #c28a00 62%, var(--fp-text, #fff)) !important; }
      .fs-sum-chip--214 { border-color: rgba(255, 62, 165, .62) !important; color: color-mix(in srgb, #ff3ea5 44%, var(--fp-text, #fff)) !important; }
      .fs-sum-chip--216 { border-color: rgba(56, 189, 248, .55) !important; color: color-mix(in srgb, #38bdf8 48%, var(--fp-text, #fff)) !important; }
      .fs-sum-chip--altban { border-color: rgba(255, 92, 92, .62) !important; color: color-mix(in srgb, #ff5c5c 44%, var(--fp-text, #fff)) !important; }
      .fs-sum-chip--spam { border-color: rgba(255, 138, 76, .68) !important; color: color-mix(in srgb, #ff8a4c 48%, var(--fp-text, #fff)) !important; }
      .fs-sum-progress {
        font-size: 10.5px !important; font-weight: 650 !important;
        color: var(--fp-muted, #9aa1b8) !important; white-space: nowrap !important;
        animation: fsSumPulse 1.4s ease-in-out infinite !important;
      }
      @keyframes fsSumPulse { 0%, 100% { opacity: .5; } 50% { opacity: 1; } }
      .fs-sum-reset {
        display: inline-flex !important; align-items: center !important;
        height: 28px !important; padding: 0 10px !important;
        border-radius: 9px !important; border: 1px dashed color-mix(in srgb, var(--fp-text, #fff) 28%, transparent) !important;
        background: transparent !important; color: var(--fp-text, #fff) !important;
        font-family: inherit !important; font-size: 11px !important; font-weight: 650 !important;
        cursor: pointer !important; white-space: nowrap !important; box-sizing: border-box !important;
        text-transform: none !important; letter-spacing: 0 !important;
      }
      .fs-sum-reset:hover { border-color: var(--fp-accent, #4d70ef) !important; }
      .fs-sum-filter-note {
        margin-left: auto !important; font-size: 10.5px !important;
        color: var(--fp-muted, #9aa1b8) !important; white-space: nowrap !important;
      }
      .fs-row-dimmed { opacity: .24 !important; filter: grayscale(.45); transition: opacity .18s ease !important; }

      /* ===== Переключатели функций из попапа ===== */
      html.fs-feat-more-off .fs-more-btn { display: none !important; }
      html.fs-feat-alts-off .fs-alt-row { display: none !important; }
      html.fs-feat-summary-off #fs-reports-summary { display: none !important; }
      html.fs-feat-rules-off .fs-rule-pill { display: none !important; }
      html.fs-feat-spam-off .fs-spam-pill { display: none !important; }
      html.fs-feat-roles-off .fs-role-box { display: none !important; }

      /* ===== Онлайн / офлайн статус ===== */
      .fs-presence {
        display: inline-flex !important;
        align-items: center !important;
        gap: 4px !important;
        height: 20px !important;
        padding: 0 7px !important;
        border-radius: 999px !important;
        border: 1px solid color-mix(in srgb, var(--fs-text) 16%, transparent) !important;
        background: color-mix(in srgb, var(--fs-text) 4%, transparent) !important;
        font-family: inherit !important;
        font-size: 9.5px !important;
        font-weight: 750 !important;
        line-height: 1 !important;
        white-space: nowrap !important;
        box-sizing: border-box !important;
        flex: 0 0 auto !important;
      }
      .fs-presence-dot {
        width: 6px !important; height: 6px !important;
        flex: 0 0 6px !important;
        border-radius: 50% !important;
        background: #8a90a6 !important;
        display: inline-block !important;
      }
      .fs-presence--online {
        color: #6ee7a8 !important;
        border-color: rgba(110, 231, 168, 0.42) !important;
        background: rgba(110, 231, 168, 0.1) !important;
      }
      .fs-presence--online .fs-presence-dot {
        background: #4ade80 !important;
        box-shadow: 0 0 7px rgba(74, 222, 128, 0.85) !important;
        animation: fsPresencePulse 1.8s ease-in-out infinite !important;
      }
      .fs-presence--offline {
        color: var(--fs-text2) !important;
        border-color: color-mix(in srgb, var(--fs-text) 12%, transparent) !important;
        background: color-mix(in srgb, var(--fs-text) 3%, transparent) !important;
      }
      .fs-presence--offline .fs-presence-dot { background: #767c92 !important; }
      .fs-presence--loading .fs-presence-dot { animation: fsPresenceBlink 1s ease-in-out infinite !important; }
      .fs-row-presence { height: 19px !important; padding: 0 6px !important; font-size: 9px !important; gap: 3px !important; margin-left: 2px !important; }
      .fs-row-presence .fs-presence-text { font-size: 9px !important; }
      @keyframes fsPresencePulse {
        0%, 100% { box-shadow: 0 0 4px rgba(74, 222, 128, 0.55); }
        50% { box-shadow: 0 0 10px rgba(74, 222, 128, 0.95); }
      }
      @keyframes fsPresenceBlink {
        0%, 100% { opacity: 0.35; }
        50% { opacity: 1; }
      }

      @media (max-width: 760px) {
        .fs-modal-backdrop { padding: 10px !important; align-items: flex-end !important; }
        .fs-modal { max-height: 94vh; border-radius: 18px; }
        .fs-people { grid-template-columns: 1fr; }
        .fs-meta { grid-template-columns: 1fr 1fr; }
        .fs-modal-head { padding: 14px 14px 12px; }
        .fs-modal-body { padding: 12px 14px 16px; }
        .fs-report-tabs { padding: 10px 14px 0; }
        .fs-modal-title { font-size: 18px; }
        .fs-chat-list { max-height: 300px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .fs-alt-box--danger, .fs-alt-box--many, .fs-alt-box--danger.fs-alt-box--many,
        .fs-alt-box--danger.fs-alt-box--many .fs-alt-count,
        .fs-rule-pill, .fs-rule-pill--21, .fs-rule-banner { animation: none !important; }
        .fs-alt-box--danger { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.75), 0 0 18px rgba(255, 71, 87, 0.5) !important; }
        .fs-alt-box--many { box-shadow: 0 0 0 1px rgba(255, 210, 63, 0.75), 0 0 18px rgba(255, 210, 63, 0.5) !important; }
        .fs-alt-box--danger.fs-alt-box--many { box-shadow: 0 0 0 1px rgba(255, 71, 87, 0.8), 0 0 18px rgba(255, 71, 87, 0.45), 0 0 26px rgba(255, 210, 63, 0.4) !important; }
        .fs-modal, .fs-modal-backdrop { transition: none !important; }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------- Переключатели функций (из попапа) ----------
  function normalizeFeatures(raw) {
    const out = Object.assign({}, FEATURE_DEFAULTS);
    if (raw && typeof raw === "object") {
      Object.keys(out).forEach((key) => { out[key] = raw[key] !== false; });
    }
    return out;
  }
  function isFeatureOn(key) {
    return featureFlags[key] !== false;
  }
  function applyFeatureFlags() {
    const html = document.documentElement;
    if (!html) return;
    html.classList.toggle("fs-feat-more-off", !isFeatureOn("moreButton"));
    html.classList.toggle("fs-feat-alts-off", !isFeatureOn("altBoxes"));
    html.classList.toggle("fs-feat-summary-off", !isFeatureOn("summary"));
    html.classList.toggle("fs-feat-rules-off", !isFeatureOn("rulePills"));
    html.classList.toggle("fs-feat-spam-off", !isFeatureOn("spamPills"));
    html.classList.toggle("fs-feat-roles-off", !isFeatureOn("roleBadges"));
    document.querySelectorAll(".data-table__row").forEach((row) => {
      if (!isFeatureOn("rulePills")) row.classList.remove("fs-rule-broken");
      else if (row.dataset && row.dataset.fsRules) row.classList.add("fs-rule-broken");
    });
    const summary = document.getElementById("fs-reports-summary");
    if (summary) summary.style.removeProperty("display");
    schedule();
  }
  function loadFeatureFlags() {
    const applyFromSettings = (raw) => {
      const features = raw && typeof raw === "object" ? raw.features : null;
      featureFlags = normalizeFeatures(features);
      applyFeatureFlags();
    };
    try {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync && chrome.storage.sync.get) {
        chrome.storage.sync.get("fearSettings", (data) => {
          try { if (chrome.runtime && chrome.runtime.lastError) return; } catch (_) {}
          applyFromSettings(data && data.fearSettings);
        });
        if (chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
          chrome.storage.onChanged.addListener((changes, area) => {
            if (area === "sync" && changes.fearSettings) applyFromSettings(changes.fearSettings.newValue);
          });
        }
        return;
      }
    } catch (_) {}
    try {
      applyFromSettings(JSON.parse(localStorage.getItem("fearSettings") || "null"));
    } catch (_) {}
  }

  // ---------- Онлайн / офлайн статус игрока ----------
  async function fetchServersNameMap() {
    if (serversMapCache.map && Date.now() - serversMapCache.ts < SERVERS_MAP_TTL) return serversMapCache.map;
    if (serversMapCache.promise) return serversMapCache.promise;
    serversMapCache.promise = (async () => {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => { try { controller.abort(); } catch (_) {} }, 8000) : 0;
      try {
        // Отдельный прямой запрос (не через общий планировщик), чтобы карта серверов
        // не задерживала онлайн-статусы в очереди API.
        const resp = await fetch(SITE + "/api/servers/summary", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller ? controller.signal : undefined
        });
        if (!resp.ok) throw new Error("http " + resp.status);
        const data = await resp.json();
        const map = new Map();
        (Array.isArray(data) ? data : []).forEach((srv) => {
          if (srv && srv.id != null) map.set(String(srv.id), srv.site_name || srv.name || ("Сервер #" + srv.id));
        });
        serversMapCache = { ts: Date.now(), map, promise: null };
        return map;
      } catch (_) {
        serversMapCache.promise = null;
        return serversMapCache.map || new Map();
      } finally {
        if (timer) clearTimeout(timer);
      }
    })();
    return serversMapCache.promise;
  }
  async function fetchPresence(steamid) {
    const sid = normalizeSteamId(steamid);
    if (!sid) return { ts: Date.now(), online: false, unknown: true, serverId: null, serverName: "" };
    const cached = presenceCache.get(sid);
    if (cached && Date.now() - cached.ts < PRESENCE_TTL) return cached;
    if (presenceInflight.has(sid)) return presenceInflight.get(sid);
    const task = (async () => {
      try {
        const resp = await apiFetch(SITE + "/api/servers/player/" + encodeURIComponent(sid), { priority: true });
        if (!resp.ok) throw new Error("http " + resp.status);
        const data = await resp.json();
        const serverId = data && data.server_id != null ? data.server_id : null;
        // Статус показываем СРАЗУ, не дожидаясь названия сервера.
        const res = { ts: Date.now(), online: serverId != null, unknown: false, serverId, serverName: "" };
        presenceCache.set(sid, res);
        if (serverId != null) {
          const cachedMap = serversMapCache.map;
          if (cachedMap && cachedMap.size && Date.now() - serversMapCache.ts < SERVERS_MAP_TTL) {
            res.serverName = cachedMap.get(String(serverId)) || "";
            refreshPresenceBadgesForSid(sid);
          } else {
            fetchServersNameMap().then((map) => {
              const name = map && map.get(String(serverId));
              if (!name) return;
              const current = presenceCache.get(sid);
              if (current && current.serverId === serverId) current.serverName = name;
              res.serverName = name;
              refreshPresenceBadgesForSid(sid);
            }).catch(() => {});
          }
        }
        return res;
      } catch (_) {
        const res = { ts: Date.now(), online: false, unknown: true, serverId: null, serverName: "" };
        presenceCache.set(sid, res);
        return res;
      } finally {
        presenceInflight.delete(sid);
      }
    })();
    presenceInflight.set(sid, task);
    return task;
  }
  function renderPresenceBadge(el, res) {
    if (!el || !el.isConnected) return;
    el.classList.remove("fs-presence--loading", "fs-presence--online", "fs-presence--offline");
    el.innerHTML = "";
    el.appendChild(h("span", "fs-presence-dot"));
    let text = "офлайн";
    let cls = "fs-presence--offline";
    let title = "Игрок сейчас не в игре (офлайн)";
    if (res && res.unknown) {
      text = "нет данных";
      title = "Не удалось проверить онлайн-статус";
    } else if (res && res.online) {
      cls = "fs-presence--online";
      text = "в игре";
      title = "Игрок сейчас онлайн" + (res.serverName ? " · " + res.serverName : (res.serverId != null ? " · сервер #" + res.serverId : ""));
    }
    el.classList.add(cls);
    el.title = title;
    el.appendChild(h("span", "fs-presence-text", text));
  }
  function refreshPresenceBadgesForSid(sid) {
    const res = presenceCache.get(sid);
    if (!res) return;
    document.querySelectorAll('[data-fs-presence-sid="' + sid + '"][data-fs-presence-bound="1"]').forEach((el) => {
      if (el.isConnected) renderPresenceBadge(el, res);
    });
  }
  function bindPresenceBadge(el) {
    if (!el || !el.isConnected || el.dataset.fsPresenceBound === "1") return;
    const sid = normalizeSteamId(el.dataset.fsPresenceSid);
    if (!sid) return;
    el.dataset.fsPresenceBound = "1";
    fetchPresence(sid).then((res) => renderPresenceBadge(el, res));
  }
  function ensurePresenceObserver() {
    if (presenceIo || typeof IntersectionObserver !== "function") return;
    presenceIo = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        presenceIo.unobserve(el);
        el.dataset.fsPresenceObserved = "";
        bindPresenceBadge(el);
      });
    }, { rootMargin: "200px 0px" });
  }
  function hydratePresence(root, lazy) {
    (root || document).querySelectorAll("[data-fs-presence-sid]").forEach((el) => {
      if (el.dataset.fsPresenceBound === "1") return;
      if (lazy) {
        ensurePresenceObserver();
        if (presenceIo) {
          if (el.dataset.fsPresenceObserved !== "1") {
            el.dataset.fsPresenceObserved = "1";
            presenceIo.observe(el);
          }
          return;
        }
      }
      bindPresenceBadge(el);
    });
  }

  // ---------- Короткая память проверок (localStorage, 10 минут) ----------
  function serializeRuleAnalysis(analysis) {
    if (!analysis || typeof analysis !== "object") return null;
    return {
      rules: Array.isArray(analysis.rules) ? analysis.rules.slice() : [],
      byRule: analysis.byRule || {},
      messageRules: analysis.messageRules instanceof Map ? Array.from(analysis.messageRules.entries()) : [],
      messageFound: analysis.messageFound instanceof Map ? Array.from(analysis.messageFound.entries()) : [],
      checkedAt: Number(analysis.checkedAt) || Date.now()
    };
  }
  function deserializeRuleAnalysis(raw) {
    if (!raw || typeof raw !== "object") return null;
    const byRule = { "2.14": [], "2.4": [], "2.3": [], "2.2": [], "2.16": [], "2.1": [] };
    if (raw.byRule && typeof raw.byRule === "object") {
      Object.keys(byRule).forEach((ruleId) => {
        const hits = raw.byRule[ruleId];
        if (!Array.isArray(hits)) return;
        byRule[ruleId] = hits.filter((hit) => hit && typeof hit === "object").map((hit) => ({
          index: Number(hit.index) || 0,
          author: String(hit.author || ""),
          text: String(hit.text || ""),
          found: Array.isArray(hit.found) ? hit.found.map(String) : [],
          time: hit.time != null ? hit.time : null
        }));
      });
    }
    const rules = Array.isArray(raw.rules)
      ? raw.rules.filter((ruleId) => Object.prototype.hasOwnProperty.call(byRule, ruleId))
      : RULE_ORDER.filter((ruleId) => byRule[ruleId].length > 0);
    const messageRules = new Map();
    if (Array.isArray(raw.messageRules)) {
      raw.messageRules.forEach((pair) => {
        if (!Array.isArray(pair)) return;
        const idx = Number(pair[0]);
        if (Number.isFinite(idx) && Array.isArray(pair[1])) messageRules.set(idx, pair[1].map(String));
      });
    }
    const messageFound = new Map();
    if (Array.isArray(raw.messageFound)) {
      raw.messageFound.forEach((pair) => {
        if (!Array.isArray(pair)) return;
        const idx = Number(pair[0]);
        if (Number.isFinite(idx) && pair[1] && typeof pair[1] === "object") messageFound.set(idx, pair[1]);
      });
    }
    return { rules, byRule, messageRules, messageFound, checkedAt: Number(raw.checkedAt) || Date.now() };
  }
  function compactAltResult(result) {
    const accounts = (Array.isArray(result && result.accounts) ? result.accounts : []).slice(0, 20).map((acc) => ({
      steamid: normalizeSteamId(acc.steamid),
      name: String(acc.name || ""),
      avatar: String(acc.avatar || ""),
      banId: acc.banId != null ? acc.banId : null,
      adminRole: acc.adminRole || null,
      lastSeen: acc.lastSeen != null ? acc.lastSeen : null
    })).filter((acc) => acc.steamid);
    const bannedSteamIds = new Set((Array.isArray(result && result.banned) ? result.banned : []).map((acc) => normalizeSteamId(acc && acc.steamid)));
    const banned = accounts.filter((acc) => acc.banId);
    if (!banned.length) bannedSteamIds.forEach((sid) => { if (sid) banned.push({ steamid: sid, banId: true, name: "" }); });
    const player = result && result.player && typeof result.player === "object" ? { admin_role: result.player.admin_role || null } : null;
    return { accounts, banned, player };
  }
  function loadPersistedCaches() {
    try {
      const rawText = localStorage.getItem(SCAN_CACHE_KEY);
      if (!rawText) return;
      const raw = JSON.parse(rawText);
      if (!raw || typeof raw !== "object") return;
      const now = Date.now();
      if (raw.alt && typeof raw.alt === "object") {
        Object.keys(raw.alt).forEach((sid) => {
          const entry = raw.alt[sid];
          if (!entry || !entry.result || typeof entry.result !== "object") return;
          const ts = Number(entry.ts) || 0;
          if (!ts || now - ts > SCAN_CACHE_PERSIST_TTL || now - ts > ALT_TTL) return;
          const cleanSid = normalizeSteamId(sid);
          if (!cleanSid) return;
          const accounts = (Array.isArray(entry.result.accounts) ? entry.result.accounts : []).map((acc) => ({
            steamid: normalizeSteamId(acc && acc.steamid),
            name: acc && acc.name ? String(acc.name) : "",
            avatar: acc && acc.avatar ? String(acc.avatar) : "",
            banId: acc && acc.banId != null ? acc.banId : null,
            adminRole: acc && acc.adminRole ? acc.adminRole : null,
            lastSeen: acc && acc.lastSeen != null ? acc.lastSeen : null
          })).filter((acc) => acc.steamid);
          const banned = (Array.isArray(entry.result.banned) ? entry.result.banned : []).map((acc) => ({
            steamid: normalizeSteamId(acc && acc.steamid),
            name: acc && acc.name ? String(acc.name) : "",
            banId: acc && acc.banId != null ? acc.banId : true
          })).filter((acc) => acc.steamid);
          const player = entry.result.player && typeof entry.result.player === "object" ? { admin_role: entry.result.player.admin_role || null } : null;
          altCache.set(cleanSid, { ts, result: { accounts, banned, player } });
        });
      }
      if (raw.rules && typeof raw.rules === "object") {
        Object.keys(raw.rules).forEach((id) => {
          const entry = raw.rules[id];
          const ts = Number(entry && entry.ts) || 0;
          if (!ts || now - ts > SCAN_CACHE_PERSIST_TTL || now - ts > RULE_CACHE_TTL) return;
          const analysis = deserializeRuleAnalysis(entry.analysis);
          if (analysis) ruleCache.set(String(id), { ts, analysis });
        });
      }
    } catch (_) {}
  }
  function persistCachesNow() {
    persistTimer = 0;
    try {
      const now = Date.now();
      const altOut = {};
      Array.from(altCache.entries())
        .filter(([, entry]) => entry && entry.result && now - entry.ts <= ALT_TTL && now - entry.ts <= SCAN_CACHE_PERSIST_TTL)
        .sort((a, b) => b[1].ts - a[1].ts)
        .slice(0, SCAN_CACHE_MAX_ALT)
        .forEach(([sid, entry]) => { altOut[sid] = { ts: entry.ts, result: compactAltResult(entry.result) }; });
      const rulesOut = {};
      Array.from(ruleCache.entries())
        .filter(([, entry]) => entry && entry.analysis && now - entry.ts <= RULE_CACHE_TTL && now - entry.ts <= SCAN_CACHE_PERSIST_TTL)
        .sort((a, b) => b[1].ts - a[1].ts)
        .slice(0, SCAN_CACHE_MAX_RULES)
        .forEach(([id, entry]) => { rulesOut[id] = { ts: entry.ts, analysis: serializeRuleAnalysis(entry.analysis) }; });
      const payload = JSON.stringify({ v: 1, ts: now, alt: altOut, rules: rulesOut });
      try {
        localStorage.setItem(SCAN_CACHE_KEY, payload);
      } catch (_) {
        // Переполнение квоты — оставляем только правила.
        try { localStorage.setItem(SCAN_CACHE_KEY, JSON.stringify({ v: 1, ts: now, alt: {}, rules: rulesOut })); } catch (_) {}
      }
    } catch (_) {}
  }
  function schedulePersistCaches() {
    if (persistTimer) return;
    persistTimer = setTimeout(persistCachesNow, 1000);
  }
  function flushPersistCaches() {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = 0;
    }
    persistCachesNow();
  }

  // ---------- API ----------
  async function fetchRecentReports(force = false) {
    const now = Date.now();
    if (!force && reportsCache.list && now - reportsCache.ts < REPORTS_TTL) return reportsCache.list;
    if (reportsCache.promise) return reportsCache.promise;
    reportsCache.promise = (async () => {
      try {
        const resp = await apiFetch(SITE + "/api/reports/recent", { priority: true });
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        const data = await resp.json();
        const list = Array.isArray(data) ? data : (Array.isArray(data && data.reports) ? data.reports : (Array.isArray(data && data.data) ? data.data : []));
        const flat = [];
        list.forEach((item) => {
          if (item && item.main && item.main.id != null) {
            flat.push(item.main);
            if (Array.isArray(item.all)) item.all.forEach((sub) => { if (sub && sub.id != null) flat.push(sub); });
          } else if (item && item.id != null) {
            flat.push(item);
          }
        });
        reportsCache.list = flat;
        reportsCache.ts = Date.now();
        return flat;
      } catch (err) {
        if (reportsCache.list) return reportsCache.list;
        throw err;
      } finally {
        reportsCache.promise = null;
      }
    })();
    return reportsCache.promise;
  }

  async function fetchReportDetail(id, opts) {
    const key = String(id);
    const priority = !!(opts && opts.priority);
    const cached = detailCache.get(key);
    if (cached && Date.now() - cached.ts < DETAIL_TTL) return cached.data;
    if (detailInflight.has(key)) return detailInflight.get(key);
    const task = (async () => {
      let resp;
      try {
        resp = await apiFetch(SITE + "/api/reports/" + encodeURIComponent(key), { priority });
      } catch (err) {
        if (err && err.rateLimited) throw new Error(friendlyApiError(err));
        throw err;
      }
      if (!resp.ok) {
        if (resp.status === 404) throw new Error("Репорт не найден");
        if (resp.status === 401 || resp.status === 403) throw new Error("Нет доступа к репорту");
        if (resp.status === 429) throw new Error(friendlyApiError({ rateLimited: true }));
        throw new Error("Ошибка загрузки: " + resp.status);
      }
      const data = await resp.json();
      detailCache.set(key, { ts: Date.now(), data });
      return data;
    })();
    detailInflight.set(key, task);
    try {
      return await task;
    } finally {
      detailInflight.delete(key);
    }
  }

  // Пытаемся получить сообщения отправителя из общего журнала чата.
  // Если у аккаунта нет прав (403) — больше не дёргаем эндпоинт.
  async function fetchSenderChatLogs(detail) {
    if (!senderChatSupported) return { logs: [], denied: true };
    const senderSid = normalizeSteamId(detail && detail.sender_steamid);
    const intruderSid = normalizeSteamId(detail && detail.intruder_steamid);
    if (!senderSid || !intruderSid || senderSid === intruderSid) return { logs: [], denied: false };
    if (senderChatCache.has(senderSid)) return { logs: senderChatCache.get(senderSid) || [], denied: false };
    let resp;
    try {
      resp = await apiFetch(SITE + "/api/admin/chat-logs?steamid=" + encodeURIComponent(senderSid) + "&limit=30", { priority: true });
    } catch (err) {
      return { logs: [], denied: !!(err && err.rateLimited) };
    }
    if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
      senderChatSupported = false;
      senderChatCache.set(senderSid, null);
      return { logs: [], denied: true };
    }
    if (!resp.ok) return { logs: [], denied: false };
    try {
      const data = await resp.json();
      const rows = Array.isArray(data) ? data : (Array.isArray(data && data.chat_logs) ? data.chat_logs : (Array.isArray(data && data.logs) ? data.logs : (Array.isArray(data && data.messages) ? data.messages : [])));
      const mapped = rows.map((m) => {
        const text = String((m && (m.message ?? m.text ?? m.content)) || "").replace(/\r\n/g, "\n").trim();
        const sid = normalizeSteamId(m && (m.steam_id || m.steamid || m.player_steamid)) || senderSid;
        return {
          created_at: m ? (m.created_at ?? m.created ?? m.date ?? m.time ?? m.timestamp ?? null) : null,
          message: text,
          player_name: (m && (m.player_name || m.name)) || detail.sender || "Отправитель",
          steam_id: sid,
          is_team: !!(m && m.is_team),
          __sender_only: true
        };
      }).filter((m) => m.message && m.steam_id === senderSid);
      senderChatCache.set(senderSid, mapped);
      return { logs: mapped, denied: false };
    } catch (_) {
      return { logs: [], denied: false };
    }
  }

  async function fetchAltAccounts(steamid) {
    const sid = normalizeSteamId(steamid);
    if (!sid) throw new Error("bad steamid");
    const cached = altCache.get(sid);
    if (cached && Date.now() - cached.ts < ALT_TTL) return cached.result;
    if (altInflight.has(sid)) return altInflight.get(sid);
    const promise = (async () => {
      const resp = await apiFetch(SITE + "/api/admin/alt-accounts?q=" + encodeURIComponent(sid));
      if (!resp.ok) {
        const err = new Error(resp.status === 401 || resp.status === 403 ? "forbidden" : "http_" + resp.status);
        err.status = resp.status;
        if (resp.status === 429) err.rateLimited = true;
        throw err;
      }
      const data = await resp.json();
      const accounts = Array.isArray(data && data.accounts) ? data.accounts.filter((a) => a && normalizeSteamId(a.steamid)) : [];
      const normalized = accounts
        .map((a) => ({
          steamid: normalizeSteamId(a.steamid),
          name: a.name || normalizeSteamId(a.steamid),
          avatar: avatarUrl(a.avatar),
          banId: a.ban_id !== null && a.ban_id !== undefined && a.ban_id !== false && a.ban_id !== 0 && a.ban_id !== "0" ? a.ban_id : null,
          adminRole: a.admin_role || null,
          lastSeen: a.last_seen || null
        }))
        .sort((a, b) => {
          const ab = a.banId ? 1 : 0, bb = b.banId ? 1 : 0;
          if (ab !== bb) return bb - ab;
          const at = parseTime(a.lastSeen), bt = parseTime(b.lastSeen);
          return (bt ? bt.getTime() : 0) - (at ? at.getTime() : 0);
        });
      const result = {
        accounts: normalized,
        banned: normalized.filter((a) => a.banId),
        player: data && data.player ? data.player : null
      };
      altCache.set(sid, { ts: Date.now(), result });
      schedulePersistCaches();
      return result;
    })();
    altInflight.set(sid, promise);
    try {
      return await promise;
    } finally {
      altInflight.delete(sid);
    }
  }

  // Приоритетная очередь: меньшее число = раньше. Свежие репорты (новые строки)
  // получают самый высокий приоритет, видимые строки — выше старых ожидающих.
  function pickNextJob(queue) {
    if (!queue.length) return null;
    let best = 0;
    for (let i = 1; i < queue.length; i++) {
      const a = queue[i], b = queue[best];
      if (a.priority < b.priority || (a.priority === b.priority && a.seq < b.seq)) best = i;
    }
    return queue.splice(best, 1)[0];
  }

  function enqueueAltFetch(steamid, priority) {
    const sid = normalizeSteamId(steamid);
    if (!sid) return Promise.reject(new Error("bad steamid"));
    const cached = altCache.get(sid);
    if (cached && Date.now() - cached.ts < ALT_TTL) return Promise.resolve(cached.result);
    if (altInflight.has(sid)) return altInflight.get(sid);
    const prio = Number.isFinite(Number(priority)) ? Number(priority) : 0;
    return new Promise((resolve, reject) => {
      altQueue.push({ sid, priority: prio, seq: altJobSeq++, resolve, reject });
      pumpAltQueue();
    });
  }
  function pumpAltQueue() {
    while (altActive < ALT_CONCURRENCY && altQueue.length) {
      const job = pickNextJob(altQueue);
      if (!job) break;
      altActive += 1;
      fetchAltAccounts(job.sid)
        .then((res) => {
          job.resolve(res);
          renderAltBoxesForSteamId(job.sid);
        })
        .catch((err) => {
          job.reject(err);
          renderAltBoxesForSteamId(job.sid);
        })
        .finally(() => {
          altActive -= 1;
          pumpAltQueue();
        });
    }
  }

  // ---------- Alt box rendering ----------
  function altBoxStateHtml(box, state) {
    box.innerHTML = "";
    const head = h("span", "fs-alt-head");
    head.appendChild(svgIcon(ICON.users, 14));
    head.appendChild(document.createTextNode("Альты"));
    if (state === "loading") {
      const dots = h("span", "fs-alt-dots");
      dots.innerHTML = "<i></i><i></i><i></i>";
      box.appendChild(head);
      box.appendChild(dots);
      const paused = apiPausedUntil > Date.now();
      box.appendChild(h("span", "fs-alt-muted", paused ? "лимит запросов — ждём…" : "проверяем…"));
      return;
    }
    if (state === "error") {
      box.classList.add("fs-alt-box--error");
      box.appendChild(head);
      box.appendChild(h("span", "fs-alt-muted", box.dataset.fsError || "не удалось проверить"));
      return;
    }
  }

  function renderAltBox(box, result, error) {
    if (!box || !box.isConnected) return;
    const sid = box.dataset.fsSid;
    box.classList.remove("fs-alt-box--loading", "fs-alt-box--danger", "fs-alt-box--many", "fs-alt-box--empty", "fs-alt-box--error");
    box.removeAttribute("data-fs-state");
    if (error || !result) {
      box.classList.add("fs-alt-box--error");
      box.dataset.fsState = "error";
      box.dataset.fsErrorAt = String(Date.now());
      box.dataset.fsError = error && (error.status === 401 || error.status === 403 || error.message === "forbidden") ? "нет доступа" : "ошибка проверки";
      altBoxStateHtml(box, "error");
      ensureAltRowRoleFallback(box);
      requestSummaryUpdate();
      return;
    }
    const accounts = result.accounts || [];
    const banned = result.banned || [];
    const hasBan = banned.length > 0;
    const many = accounts.length >= 5;
    box.dataset.fsState = "ready";
    box.dataset.fsCount = String(accounts.length);
    box.dataset.fsBanned = String(banned.length);
    requestSummaryUpdate();
    if (hasBan) box.classList.add("fs-alt-box--danger");
    if (many) box.classList.add("fs-alt-box--many");
    if (!accounts.length) box.classList.add("fs-alt-box--empty");

    box.innerHTML = "";
    renderAltRowRole(box, result);
    const head = h("span", "fs-alt-head");
    head.appendChild(svgIcon(ICON.users, 14));
    head.appendChild(document.createTextNode("Альты"));
    const count = h("b", "fs-alt-count", accounts.length);
    head.appendChild(count);
    if (hasBan) {
      const flag = h("span", "fs-alt-flag fs-alt-flag--ban");
      flag.appendChild(svgIcon(ICON.ban, 10));
      flag.appendChild(document.createTextNode(banned.length + " в бане"));
      flag.title = "Активный бан у " + banned.length + " из " + accounts.length + " альт-аккаунтов";
      head.appendChild(flag);
    }
    if (many) {
      const flag = h("span", "fs-alt-flag fs-alt-flag--many", "5+ аккаунтов");
      flag.title = accounts.length + " возможных альт-аккаунтов — стоит проверить внимательнее";
      head.appendChild(flag);
    }
    box.appendChild(head);

    if (!accounts.length) {
      box.appendChild(h("span", "fs-alt-muted", "не найдены"));
      requestSummaryUpdate();
      return;
    }

    const expanded = expandedAlts.has(sid);
    const visible = expanded ? accounts : accounts.slice(0, ALT_VISIBLE_LIMIT);
    const list = h("span", "fs-alt-list");
    visible.forEach((acc) => {
      const chip = h("a", "fs-alt-chip" + (acc.banId ? " is-banned" : ""));
      chip.href = "/profile/" + encodeURIComponent(acc.steamid);
      chip.target = "_blank";
      chip.rel = "noopener noreferrer";
      const bits = ["SteamID: " + acc.steamid, acc.banId ? "Забанен (бан #" + acc.banId + ")" : "Без активного бана"];
      if (acc.lastSeen) bits.push("Последний заход: " + fmtDateTime(acc.lastSeen));
      chip.title = bits.join(" • ");
      const img = document.createElement("img");
      img.src = acc.avatar || DEFAULT_AVATAR;
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => { if (img.src !== DEFAULT_AVATAR) img.src = DEFAULT_AVATAR; }, { once: true });
      chip.appendChild(img);
      chip.appendChild(h("span", "fs-alt-chip-name", acc.name));
      if (acc.banId) chip.appendChild(h("span", "fs-alt-chip-ban", "бан"));
      list.appendChild(chip);
    });
    if (accounts.length > ALT_VISIBLE_LIMIT) {
      const more = h("button", "fs-alt-more", expanded ? "Свернуть" : "+" + (accounts.length - ALT_VISIBLE_LIMIT) + " ещё");
      more.type = "button";
      more.title = expanded ? "Свернуть список альтов" : "Показать все альт-аккаунты";
      more.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (expandedAlts.has(sid)) expandedAlts.delete(sid);
        else expandedAlts.add(sid);
        renderAltBoxesForSteamId(sid);
      });
      list.appendChild(more);
    }
    box.appendChild(list);
    requestSummaryUpdate();
  }

  function renderAltRowRole(box, result) {
    const altRow = box && box.closest ? box.closest(".fs-alt-row") : null;
    if (!altRow) return;
    const sid = normalizeSteamId(box.dataset.fsSid);
    const player = result && result.player ? result.player : null;
    const rawRole = player && player.admin_role ? String(player.admin_role).trim() : "";
    if (sid && player) roleCache.set(sid, { ts: Date.now(), role: rawRole || null });
    const existing = altRow.querySelector(".fs-role-box");
    if (!rawRole) {
      if (existing) existing.remove();
      return;
    }
    const fresh = createRoleBox(rawRole, false);
    if (existing) existing.replaceWith(fresh);
    else altRow.insertBefore(fresh, box);
  }

  function ensureAltRowRoleFallback(box) {
    const altRow = box && box.closest ? box.closest(".fs-alt-row") : null;
    if (!altRow) return;
    const sid = normalizeSteamId(box.dataset.fsSid);
    if (!sid) return;
    const apply = (role) => {
      if (!altRow.isConnected) return;
      const existing = altRow.querySelector(".fs-role-box");
      if (!role) {
        if (existing) existing.remove();
        return;
      }
      const fresh = createRoleBox(role, false);
      if (existing) existing.replaceWith(fresh);
      else altRow.insertBefore(fresh, box);
    };
    const cached = getCachedRole(sid);
    if (cached !== undefined) {
      apply(cached);
      return;
    }
    if (altRow.dataset.fsRoleLoading === "1") return;
    altRow.dataset.fsRoleLoading = "1";
    fetchRole(sid).then((role) => {
      altRow.dataset.fsRoleLoading = "";
      apply(role);
    }).catch(() => { altRow.dataset.fsRoleLoading = ""; });
  }

  function renderAltBoxesForSteamId(steamid) {
    const sid = normalizeSteamId(steamid);
    if (!sid) return;
    const boxes = document.querySelectorAll('.fs-alt-box[data-fs-sid="' + sid + '"]');
    if (!boxes.length) return;
    const cached = altCache.get(sid);
    boxes.forEach((box) => {
      if (box.dataset.fsState === "loading" && !cached) return;
      if (cached) renderAltBox(box, cached.result, null);
    });
  }

  function ensureAltObserver() {
    if (io || typeof IntersectionObserver !== "function") return;
    io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const box = entry.target;
        io.unobserve(box);
        box.dataset.fsObserved = "";
        onBoxVisible(box);
      });
    }, { rootMargin: "120px 0px" });
  }

  function onBoxVisible(box) {
    if (!box || !box.isConnected) return;
    const row = getRowForAltBox(box) || (box.closest && box.closest(".data-table__row"));
    const prio = getRowScanPriority(row, true);
    loadAltBox(box, prio);
    loadRuleCheck(box, prio);
  }

  function loadAltBox(box, priority) {
    if (!box || !box.isConnected) return;
    const sid = box.dataset.fsSid;
    if (!sid) return;
    if (box.dataset.fsState === "ready") return;
    const cached = altCache.get(sid);
    if (cached && Date.now() - cached.ts < ALT_TTL) {
      box.dataset.fsState = "ready";
      renderAltBox(box, cached.result, null);
      return;
    }
    if (box.dataset.fsState === "loading" && (box.dataset.fsLoading === "1")) return;
    box.dataset.fsState = "loading";
    box.dataset.fsLoading = "1";
    box.classList.add("fs-alt-box--loading");
    altBoxStateHtml(box, "loading");
    enqueueAltFetch(sid, priority)
      .then((result) => {
        box.dataset.fsLoading = "";
        renderAltBox(box, result, null);
      })
      .catch((err) => {
        box.dataset.fsLoading = "";
        if (err && (err.rateLimited || err.status === 429)) {
          box.classList.add("fs-alt-box--loading");
          altBoxStateHtml(box, "loading");
          setTimeout(() => {
            if (!box.isConnected) return;
            box.dataset.fsState = "idle";
            box.dataset.fsObserved = "";
            observeOrLoad(box);
          }, 18000);
          return;
        }
        renderAltBox(box, null, err);
      });
  }

  function createAltRow(steamid) {
    const sid = normalizeSteamId(steamid);
    const row = document.createElement("div");
    row.className = "fs-alt-row";
    row.dataset.fsAltRow = "1";
    const box = document.createElement("div");
    box.className = "fs-alt-box";
    box.dataset.fsSid = sid;
    box.dataset.fsState = "idle";
    box.dataset.fsRuleState = "idle";
    row.appendChild(box);
    return row;
  }

  function mountAltRow(rowUnit, row, steamid) {
    const sid = normalizeSteamId(steamid);
    const next = rowUnit.nextElementSibling;
    let altRow = next && next.classList && next.classList.contains("fs-alt-row") ? next : null;
    if (altRow) {
      const box = altRow.querySelector(".fs-alt-box");
      if (box && box.dataset.fsSid === sid) {
        // Уже на месте — при необходимости дозагружаем альтов/правила.
        if (box.dataset.fsState === "idle" || box.dataset.fsRuleState !== "done") {
          observeOrLoad(box);
        } else {
          const rid = box.dataset.fsReportId;
          const entry = rid ? ruleCache.get(String(rid)) : null;
          if (entry) {
            const info = collectRowInfo(row);
            if (info) applyRuleUi(row, entry.analysis, info);
          }
          const spamPair = Number(box.dataset.fsSpamPair) || 0;
          applySpamUi(row, { pair: spamPair, total: Number(box.dataset.fsSpamTotal) || 0, spam: spamPair > 0 });
        }
        return altRow;
      }
      altRow.remove();
    }
    altRow = createAltRow(sid);
    const box = altRow.querySelector(".fs-alt-box");
    altBoxStateHtml(box, "loading");
    box.classList.add("fs-alt-box--loading");
    rowUnit.insertAdjacentElement("afterend", altRow);
    observeOrLoad(box);
    return altRow;
  }

  function observeOrLoad(box) {
    if (!box || !box.isConnected) return;
    const sid = normalizeSteamId(box.dataset.fsSid);
    if (!sid) return;
    if (box.dataset.fsState === "idle") {
      const cached = altCache.get(sid);
      if (cached && Date.now() - cached.ts < ALT_TTL) {
        renderAltBox(box, cached.result, null);
      }
    }
    const needAlt = box.dataset.fsState === "idle";
    const needRule = box.dataset.fsRuleState !== "done" && box.dataset.fsRuleState !== "none";
    if (!needAlt && !needRule) return;
    ensureAltObserver();
    if (io) {
      if (box.dataset.fsObserved !== "1") {
        box.dataset.fsObserved = "1";
        io.observe(box);
      }
    } else {
      if (needAlt) loadAltBox(box);
      if (needRule) loadRuleCheck(box);
    }
  }

  // ---------- Проверка правил 2.1 / 2.2 для строки репорта ----------
  function getRowForAltBox(box) {
    const altRow = box && box.closest ? box.closest(".fs-alt-row") : null;
    const unit = altRow && altRow.previousElementSibling;
    if (!unit) return null;
    if (unit.classList && unit.classList.contains("data-table__row")) return unit;
    return unit.querySelector ? unit.querySelector(".data-table__row") : null;
  }

  function enqueueRuleJob(fn, priority) {
    const prio = Number.isFinite(Number(priority)) ? Number(priority) : 0;
    return new Promise((resolve, reject) => {
      ruleQueue.push({ fn, priority: prio, seq: ruleJobSeq++, resolve, reject });
      pumpRuleQueue();
    });
  }
  function pumpRuleQueue() {
    while (ruleActive < RULE_CONCURRENCY && ruleQueue.length) {
      const job = pickNextJob(ruleQueue);
      if (!job) break;
      ruleActive += 1;
      (async () => {
        try {
          await sleep(110);
          const res = await job.fn();
          job.resolve(res);
        } catch (err) {
          job.reject(err);
        } finally {
          ruleActive -= 1;
          pumpRuleQueue();
        }
      })();
    }
  }

  function loadRuleCheck(box, priority) {
    if (!box || !box.isConnected) return;
    const state = box.dataset.fsRuleState || "idle";
    if (state === "loading" || state === "done" || state === "none") return;
    const row = getRowForAltBox(box);
    if (!row) return;
    if (!findAcceptButton(row)) return;
    const info = collectRowInfo(row);
    if (!info) return;
    box.dataset.fsRuleState = "loading";
    enqueueRuleJob(async () => {
      try {
        let list = await fetchRecentReports(false);
        let reports = resolveReportsForRow(info, list);
        if (!reports.length) {
          list = await fetchRecentReports(true);
          reports = resolveReportsForRow(info, list);
        }
        if (!reports.length) {
          box.dataset.fsRuleState = "none";
          const curRow = getRowForAltBox(box);
          if (curRow) curRow.dataset.fsChecked = "1";
          requestSummaryUpdate();
          return;
        }
        const rep = reports[0];
        const key = String(rep.id);
        const spam = computeSpamInfo(list, rep.sender_steamid, info.steamid);
        box.dataset.fsSpamPair = spam.spam ? String(spam.pair) : "";
        box.dataset.fsSpamTotal = String(spam.total);
        const cached = ruleCache.get(key);
        let analysis;
        if (cached && Date.now() - cached.ts < RULE_CACHE_TTL) {
          analysis = cached.analysis;
        } else {
          const detail = await fetchReportDetail(rep.id);
          analysis = analyzeReportRules(detail);
          ruleCache.set(key, { ts: Date.now(), analysis });
          schedulePersistCaches();
        }
        box.dataset.fsReportId = key;
        box.dataset.fsRuleState = "done";
        const curRow = getRowForAltBox(box);
        if (curRow) {
          applyRuleUi(curRow, analysis, info);
          applySpamUi(curRow, spam);
        }
      } catch (err) {
        box.dataset.fsRuleState = "error";
        setTimeout(() => {
          if (!box.isConnected) return;
          if (box.dataset.fsRuleState === "error") {
            box.dataset.fsRuleState = "idle";
            box.dataset.fsObserved = "";
            observeOrLoad(box);
          }
        }, 20000);
      }
    }, priority);
  }

  function applyRuleUi(row, analysis, info) {
    if (!row || !row.isConnected) return;
    const accept = findAcceptButton(row);
    if (!accept || !accept.parentElement) return;
    const cell = accept.parentElement;
    const rules = (analysis && analysis.rules) || [];
    let pill = cell.querySelector(".fs-rule-pill");
    row.dataset.fsChecked = "1";
    if (!rules.length) {
      if (pill) pill.remove();
      row.classList.remove("fs-rule-broken");
      row.removeAttribute("data-fs-rules");
      requestSummaryUpdate();
      return;
    }
    row.dataset.fsRules = rules.join(",");
    if (!isFeatureOn("rulePills")) {
      if (pill) pill.remove();
      row.classList.remove("fs-rule-broken");
      requestSummaryUpdate();
      return;
    }
    row.classList.add("fs-rule-broken");
    const ordered = RULE_ORDER.filter((r) => rules.includes(r));
    const only21 = ordered.length === 1 && ordered[0] === "2.1";
    if (!pill) {
      pill = h("button", "fs-rule-pill");
      pill.type = "button";
      cell.insertBefore(pill, cell.firstElementChild);
    }
    pill.className = "fs-rule-pill " + (only21 ? "fs-rule-pill--21" : "fs-rule-pill--danger") + (ordered.length > 1 ? " fs-rule-pill--both" : "");
    pill.innerHTML = "";
    const ico = h("span", "fs-rule-ico", "!");
    ico.setAttribute("aria-hidden", "true");
    const textWrap = h("span", "fs-rule-text");
    const sortedIds = ordered.slice().sort();
    const title = (ordered.length > 1 ? "Нарушены правила " + sortedIds.join(" и ") : "Нарушено правило " + ordered[0]) + ".";
    const firstHit = (analysis.byRule && analysis.byRule[ordered[0]] && analysis.byRule[ordered[0]][0]) || null;
    textWrap.appendChild(h("span", "fs-rule-title", title));
    if (firstHit && firstHit.text) {
      const sub = h("span", "fs-rule-sub", "«" + firstHit.text + "»");
      textWrap.appendChild(sub);
    }
    pill.appendChild(ico);
    pill.appendChild(textWrap);
    pill.title = title + (firstHit && firstHit.text ? "\n«" + firstHit.text + "»" : "");
    pill.setAttribute("aria-label", title);
    pill.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const currentRow = pill.closest(".data-table__row") || row;
      const fresh = collectRowInfo(currentRow);
      if (fresh) openMoreModal(fresh);
    };
    requestSummaryUpdate();
  }

  function computeSpamInfo(list, senderSteamid, intruderSteamid) {
    const s = normalizeSteamId(senderSteamid);
    const i = normalizeSteamId(intruderSteamid);
    if (!s || !i) return { pair: 0, total: 0, spam: false };
    let pair = 0, total = 0;
    (Array.isArray(list) ? list : []).forEach((r) => {
      if (!r) return;
      if (String(r.sender_steamid || "") !== s) return;
      total += 1;
      if (String(r.intruder_steamid || "") === i) pair += 1;
    });
    return { pair, total, spam: pair >= remoteSpamThreshold };
  }

  function applySpamUi(row, spamInfo) {
    if (!row || !row.isConnected) return;
    const unit = getRowUnit(row);
    const altRow = unit && unit.nextElementSibling && unit.nextElementSibling.classList.contains("fs-alt-row") ? unit.nextElementSibling : null;
    if (!altRow) return;
    let pill = altRow.querySelector(".fs-spam-pill");
    if (!spamInfo || !spamInfo.spam) {
      if (pill) pill.remove();
      row.removeAttribute("data-fs-spam");
      requestSummaryUpdate();
      return;
    }
    row.dataset.fsSpam = String(spamInfo.pair);
    if (!pill) {
      pill = h("span", "fs-spam-pill");
      altRow.insertBefore(pill, altRow.firstElementChild);
    }
    pill.innerHTML = "";
    pill.appendChild(svgIcon(ICON.flag, 13));
    pill.appendChild(document.createTextNode("Report spam ×" + spamInfo.pair));
    pill.title = "Один и тот же игрок отправил " + spamInfo.pair + " жалобы на этого нарушителя (всего его активных жалоб: " + spamInfo.total + ") — возможен спам репортами.";
    requestSummaryUpdate();
  }

  // ---------- Сводка и фильтр по правилам на странице репортов ----------
  function requestSummaryUpdate() {
    if (summaryRaf) return;
    summaryRaf = requestAnimationFrame(() => {
      summaryRaf = 0;
      try { updateReportsSummary(); } catch (err) { console.warn("[Fear Studio] summary:", err); }
    });
  }

  function findRowAltRow(row) {
    const unit = getRowUnit(row);
    const next = unit && unit.nextElementSibling;
    if (next && next.classList && next.classList.contains("fs-alt-row")) return { unit, altRow: next };
    return { unit, altRow: null };
  }

  function applyReportFilterVisual() {
    const rows = document.querySelectorAll(".data-table__row");
    rows.forEach((row) => {
      if (!findAcceptButton(row)) return;
      const { unit, altRow } = findRowAltRow(row);
      const box = altRow && altRow.querySelector(".fs-alt-box");
      let matched = true;
      if (reportFilter) {
        if (reportFilter === "spam") matched = !!row.dataset.fsSpam;
        else if (reportFilter === "altban") matched = !!(box && Number(box.dataset.fsBanned) > 0);
        else matched = (row.dataset.fsRules || "").split(",").includes(reportFilter);
      }
      const dim = !!reportFilter && !matched;
      row.classList.toggle("fs-row-dimmed", dim);
      if (unit && unit !== row) unit.classList.toggle("fs-row-dimmed", dim);
      if (altRow) altRow.classList.toggle("fs-row-dimmed", dim);
    });
  }

  function updateReportsSummary() {
    if (!isReportsPage()) return;
    const table = document.querySelector(".data-table--tickets-open");
    if (!table) return;
    const rows = Array.from(table.querySelectorAll(".data-table__row")).filter((r) => findAcceptButton(r));
    if (!rows.length) return;
    let checked = 0;
    let spam = 0;
    let bannedAltRows = 0;
    let bannedAltsTotal = 0;
    const counts = { "2.14": 0, "2.4": 0, "2.3": 0, "2.2": 0, "2.16": 0, "2.1": 0 };
    rows.forEach((row) => {
      const altRow = findRowAltRow(row).altRow;
      const box = altRow && altRow.querySelector(".fs-alt-box");
      const st = box && box.dataset.fsRuleState;
      const ruleDone = row.dataset.fsChecked === "1" || st === "done" || st === "none";
      const altSt = box && box.dataset.fsState;
      const altDone = altSt === "ready" || altSt === "error";
      if (ruleDone) {
        const rules = (row.dataset.fsRules || "").split(",").filter(Boolean);
        rules.forEach((r) => { if (Object.prototype.hasOwnProperty.call(counts, r)) counts[r] += 1; });
        if (row.dataset.fsSpam) spam += 1;
      }
      if (box && altSt !== "error") {
        const bn = Number(box.dataset.fsBanned) || 0;
        if (bn > 0) { bannedAltRows += 1; bannedAltsTotal += bn; }
      }
      if (ruleDone && altDone) checked += 1;
    });
    const sig = [
      rows.length, checked,
      counts["2.14"], counts["2.4"], counts["2.3"], counts["2.2"], counts["2.16"], counts["2.1"],
      spam, bannedAltRows, bannedAltsTotal, reportFilter
    ].join("|");
    let bar = document.getElementById("fs-reports-summary");
    if (!bar || !bar.isConnected || bar.parentElement !== table) {
      if (bar && bar.parentElement) bar.remove();
      bar = h("div", "fs-reports-summary");
      bar.id = "fs-reports-summary";
      table.insertBefore(bar, table.firstElementChild);
      summarySig = "";
    }
    if (sig === summarySig) {
      applyReportFilterVisual();
      return;
    }
    summarySig = sig;
    bar.innerHTML = "";
    bar.appendChild(h("span", "fs-sum-label", "Сводка"));
    bar.appendChild(h("span", "fs-sum-total", "Проверено " + checked + " из " + rows.length));
    if (checked < rows.length) {
      bar.appendChild(h("span", "fs-sum-progress", "сканируем все репорты…"));
    }
    const makeChip = (key, text, cls, title) => {
      const btn = h("button", "fs-sum-chip " + cls + (reportFilter === key ? " is-active" : ""));
      btn.type = "button";
      btn.dataset.fsFilter = key;
      btn.textContent = text;
      btn.title = title;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        reportFilter = reportFilter === key ? "" : key;
        summarySig = "";
        updateReportsSummary();
      });
      return btn;
    };
    RULE_ORDER.forEach((ruleId) => {
      const n = counts[ruleId];
      const cls = "fs-sum-chip--" + ruleId.replace(".", "") + (n === 0 ? " is-empty" : "");
      bar.appendChild(makeChip(ruleId, "Правило " + ruleId + " · " + n, cls, "Показать только репорты с нарушением правила " + ruleId));
    });
    bar.appendChild(makeChip(
      "altban",
      "Альты в бане · " + bannedAltRows,
      "fs-sum-chip--altban" + (bannedAltRows === 0 ? " is-empty" : ""),
      "Найдено " + bannedAltRows + " репортов, где у нарушителя есть забаненные альт-аккаунты (всего активных банов у альтов: " + bannedAltsTotal + "). Нажмите, чтобы показать только их."
    ));
    if (spam > 0 || reportFilter === "spam") {
      bar.appendChild(makeChip("spam", "Report spam · " + spam, "fs-sum-chip--spam" + (spam === 0 ? " is-empty" : ""), "Показать только репорты с report spam"));
    }
    if (reportFilter) {
      const reset = h("button", "fs-sum-reset", "Показать все");
      reset.type = "button";
      reset.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        reportFilter = "";
        summarySig = "";
        updateReportsSummary();
      });
      bar.appendChild(reset);
      const filterLabel = reportFilter === "spam" ? "Report spam" : (reportFilter === "altban" ? "Альты в бане" : "правило " + reportFilter);
      bar.appendChild(h("span", "fs-sum-filter-note", "Фильтр: " + filterLabel + " — остальные репорты приглушены"));
    }
    applyReportFilterVisual();
  }

  function getRowDomIndex(row) {
    if (!row) return 9999;
    const table = document.querySelector(".data-table--tickets-open");
    if (!table) return 9999;
    const rows = table.querySelectorAll(".data-table__row");
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] === row) return i;
    }
    return 9999;
  }
  // Меньше = выше приоритет. Новые репорты (появившиеся после прошлого прохода)
  // сканируются первыми; видимые строки — раньше остальных; старые — сверху вниз,
  // т.е. более свежие репорты раньше более старых.
  function getRowScanPriority(row, visible) {
    const idx = getRowDomIndex(row);
    if (visible) return -2000000000 + idx;
    if (row && row.dataset.fsNewReport === "1") return -1000000000 + idx;
    return idx + 1;
  }

  // Сводка должна видеть ВСЕ репорты, а не только попавшие в зону видимости:
  // запускаем проверку правил и альт-аккаунтов для каждой строки.
  function ensureSummaryScan() {
    if (!isReportsPage()) return;
    const rows = document.querySelectorAll(".data-table__row");
    rows.forEach((row) => {
      if (!findAcceptButton(row)) return;
      const altRow = findRowAltRow(row).altRow;
      const box = altRow && altRow.querySelector(".fs-alt-box");
      if (!box) return;
      const sid = normalizeSteamId(box.dataset.fsSid);
      if (!sid) return;
      const prio = getRowScanPriority(row, false);
      const altState = box.dataset.fsState || "idle";
      if (altState === "idle") {
        const cached = altCache.get(sid);
        if (cached && Date.now() - cached.ts < ALT_TTL) {
          box.dataset.fsState = "ready";
          renderAltBox(box, cached.result, null);
        } else {
          loadAltBox(box, prio);
        }
      } else if (altState === "error" && Date.now() - Number(box.dataset.fsErrorAt || 0) > 30000) {
        box.dataset.fsState = "idle";
        box.dataset.fsErrorAt = "";
        box.classList.remove("fs-alt-box--error");
        loadAltBox(box, prio);
      }
      const ruleState = box.dataset.fsRuleState || "idle";
      if (ruleState === "idle") loadRuleCheck(box, prio);
    });
  }

  // ---------- Row helpers ----------
  function isReportsPage() {
    if (window.__FEAR_STUDIO_FORCE_REPORTS__ === true) return true;
    return /^\/admin\/reports\/?$/i.test(location.pathname || "");
  }

  function findAcceptButton(row) {
    const nodes = row.querySelectorAll("a.default-button, button.default-button, .default-button, button, a");
    for (const el of nodes) {
      const text = normText(el.textContent);
      if (text !== "Принять") continue;
      if (el.classList.contains("disabled") || el.classList.contains("is-disabled")) continue;
      if (el.getAttribute("aria-disabled") === "true" || el.hasAttribute("disabled")) continue;
      if (el.closest(".fear-custom-reports-container")) continue;
      return el;
    }
    return null;
  }

  function getProfileLink(row) {
    return row.querySelector('a.profile-cell-link[href*="/profile/"], a[href*="/profile/"]');
  }
  function steamIdFromHref(href) {
    const m = String(href || "").match(/\/profile\/(\d{17})/);
    return m ? m[1] : "";
  }

  function collectRowInfo(row) {
    const link = getProfileLink(row);
    if (!link) return null;
    const steamid = steamIdFromHref(link.getAttribute("href"));
    if (!steamid) return null;
    const nameEl = link.querySelector("p, span");
    const img = link.querySelector("img");
    const serverCell = row.querySelector('[data-label="Сервер"]') || row.querySelector('[data-label="Сервер "]');
    const serverText = serverCell ? normText(serverCell.textContent) : "";
    const serverMatch = serverText.match(/\b\d{1,3}(?:\.\d{1,3}){3}:\d+\b/);
    const reasonCell = row.querySelector('[data-label="Причина"]');
    return {
      steamid,
      name: normText((nameEl && nameEl.textContent) || link.textContent) || steamid,
      avatar: img ? img.getAttribute("src") || "" : "",
      server: serverMatch ? serverMatch[0] : "",
      reason: reasonCell ? normText(reasonCell.textContent) : "",
      row
    };
  }

  function resolveReportsForRow(info, list) {
    let items = (list || []).filter((r) => r && String(r.intruder_steamid) === info.steamid);
    if (!items.length) return [];
    const withServer = info.server ? items.filter((r) => {
      const srv = r.server_ip && r.server_port ? r.server_ip + ":" + r.server_port : "";
      return srv === info.server;
    }) : [];
    if (withServer.length) items = withServer;
    const reasonNorm = info.reason.toLowerCase();
    if (reasonNorm) {
      const withReason = items.filter((r) => normText(r.reason).toLowerCase() === reasonNorm);
      if (withReason.length) items = withReason;
    }
    return items.slice().sort((a, b) => {
      const at = parseTime(a.created_at), bt = parseTime(b.created_at);
      return (bt ? bt.getTime() : 0) - (at ? at.getTime() : 0);
    });
  }

  function getRowUnit(row) {
    const body = row.closest(".data-table__body") || row.parentElement;
    if (!body) return row;
    let unit = row;
    let guard = 0;
    while (unit.parentElement && unit.parentElement !== body && guard < 6) {
      unit = unit.parentElement;
      guard += 1;
    }
    return unit.parentElement === body ? unit : row;
  }

  // ---------- Modal ----------
  function buildExportTxt(detail) {
    const d = detail || {};
    const logs = Array.isArray(d.chat_logs) ? d.chat_logs.slice().sort((a, b) => {
      const at = parseTime(a.created_at), bt = parseTime(b.created_at);
      return (at ? at.getTime() : 0) - (bt ? bt.getTime() : 0);
    }) : [];
    const line = (label, value) => (label + ":").padEnd(26) + (value || "—");
    const sep = (ch = "=", n = 58) => ch.repeat(n);
    const out = [];
    out.push(sep());
    out.push("РЕПОРТ #" + (d.id || "—"));
    out.push(sep());
    out.push("");
    out.push(line("Отправитель", (d.sender || "—") + (d.sender_steamid ? "  [" + d.sender_steamid + "]" : "")));
    out.push(line("Профиль отправителя", d.sender_steamid ? SITE + "/profile/" + d.sender_steamid : "—"));
    out.push(line("Нарушитель", (d.intruder || "—") + (d.intruder_steamid ? "  [" + d.intruder_steamid + "]" : "")));
    out.push(line("Профиль нарушителя", d.intruder_steamid ? SITE + "/profile/" + d.intruder_steamid : "—"));
    out.push(line("Причина", d.reason || "—"));
    out.push(line("Сервер", d.server_name || "—"));
    out.push(line("IP сервера", [d.server_ip, d.server_port].filter(Boolean).join(":") || "—"));
    out.push(line("Создан", fmtDateTime(d.created_at)));
    out.push("");
    out.push(sep("-"));
    out.push("ИСТОРИЯ ЧАТА · " + logs.length + " сообщ.");
    out.push(sep("-"));
    out.push("");
    if (!logs.length) {
      out.push("(сообщений нет)");
    } else {
      logs.forEach((msg, i) => {
        const name = msg.player_name || msg.name || "Игрок";
        const steam = msg.steam_id || msg.steamid || msg.player_steamid || "";
        out.push("#" + (i + 1) + "  " + fmtDateTime(msg.created_at || msg.date || msg.time));
        out.push("    " + name + (steam ? "  [" + steam + "]" : "") + (msg.is_team ? "  (команда)" : ""));
        String(msg.message || msg.text || "").replace(/\r\n/g, "\n").split("\n").forEach((ln) => out.push("    " + ln));
        out.push("");
      });
    }
    out.push(sep("-"));
    out.push("Экспорт: " + fmtDateTime(Date.now()));
    out.push("Fear Studio");
    return "\uFEFF" + out.join("\n");
  }

  function downloadTxt(detail) {
    const id = detail && detail.id ? detail.id : "report";
    const safeName = String((detail && (detail.intruder || detail.intruder_name)) || "report").replace(/[\\/:*?"<>|\r\n\t]+/g, " ").trim().slice(0, 60) || "report";
    const blob = new Blob([buildExportTxt(detail)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "report-" + id + " - " + safeName + ".txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function buildPersonCard(kind, name, steamid, avatar) {
    const isReported = kind === "reported";
    const card = h("div", "fs-person" + (isReported ? " fs-person--reported" : ""));
    const role = h("div", "fs-person-role");
    role.appendChild(svgIcon(isReported ? ICON.flag : ICON.users, 12));
    role.appendChild(document.createTextNode(isReported ? "На кого пожаловались" : "Отправитель жалобы"));
    card.appendChild(role);

    const main = h("div", "fs-person-main");
    const img = document.createElement("img");
    img.className = "fs-person-avatar";
    img.src = avatarUrl(avatar);
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("error", () => { if (img.src !== DEFAULT_AVATAR) img.src = DEFAULT_AVATAR; }, { once: true });
    main.appendChild(img);

    const info = h("div", "fs-person-info");
    const sid = normalizeSteamId(steamid);
    const displayName = name || sid || "Неизвестно";
    const nameRow = h("div", "fs-person-name-row");
    if (sid) {
      const nameLink = h("a", "fs-person-name", displayName);
      nameLink.href = "/profile/" + encodeURIComponent(sid);
      nameLink.target = "_blank";
      nameLink.rel = "noopener noreferrer";
      nameLink.title = "Открыть профиль на fearproject.ru";
      nameRow.appendChild(nameLink);
    } else {
      nameRow.appendChild(h("div", "fs-person-name", displayName));
    }
    const roleSlot = h("span", "fs-role-slot");
    roleSlot.dataset.fsRoleSid = sid || "";
    nameRow.appendChild(roleSlot);
    if (sid) {
      const presence = h("span", "fs-presence fs-presence--loading");
      presence.dataset.fsPresenceSid = sid;
      presence.title = "Проверяем онлайн-статус…";
      presence.appendChild(h("span", "fs-presence-dot"));
      presence.appendChild(h("span", "fs-presence-text", "проверяем…"));
      nameRow.appendChild(presence);
    }
    info.appendChild(nameRow);
    const steamRow = h("div", "fs-steam-row");
    steamRow.appendChild(h("span", "fs-steamid", sid ? "SteamID64: " + sid : "SteamID64: —"));
    if (sid) {
      const copyBtn = h("button", "fs-copy-btn");
      copyBtn.type = "button";
      copyBtn.title = "Скопировать SteamID";
      copyBtn.setAttribute("aria-label", "Скопировать SteamID " + displayName);
      copyBtn.appendChild(svgIcon(ICON.copy, 12));
      copyBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        copyText(sid, copyBtn);
      });
      steamRow.appendChild(copyBtn);
    }
    info.appendChild(steamRow);
    main.appendChild(info);
    card.appendChild(main);

    const links = h("div", "fs-person-links");
    if (sid) {
      const profileLink = h("a", "fs-link-btn fs-link-btn--primary");
      profileLink.href = "/profile/" + encodeURIComponent(sid);
      profileLink.target = "_blank";
      profileLink.rel = "noopener noreferrer";
      profileLink.appendChild(svgIcon(ICON.external, 12));
      profileLink.appendChild(document.createTextNode("Профиль Fear"));
      profileLink.title = SITE + "/profile/" + sid;
      links.appendChild(profileLink);

      const steamLink = h("a", "fs-link-btn");
      steamLink.href = "https://steamcommunity.com/profiles/" + encodeURIComponent(sid);
      steamLink.target = "_blank";
      steamLink.rel = "noopener noreferrer";
      steamLink.appendChild(svgIcon(ICON.external, 12));
      steamLink.appendChild(document.createTextNode("Steam"));
      links.appendChild(steamLink);
    }
    card.appendChild(links);
    return card;
  }

  function buildMetaTile(label, icon, valueNode) {
    const tile = h("div", "fs-meta-tile");
    const lab = h("div", "fs-meta-label");
    lab.appendChild(svgIcon(icon, 11));
    lab.appendChild(document.createTextNode(label));
    tile.appendChild(lab);
    const val = h("div", "fs-meta-value");
    if (typeof valueNode === "string") val.textContent = valueNode;
    else if (valueNode) val.appendChild(valueNode);
    tile.appendChild(val);
    return tile;
  }

  function renderDetailInto(container, detail, spamInfo, options) {
    container.innerHTML = "";
    const d = detail || {};
    const opts = options || {};
    const senderSid = normalizeSteamId(d.sender_steamid);
    const intruderSid = normalizeSteamId(d.intruder_steamid);

    // --- people ---
    const people = h("section", "fs-people");
    people.appendChild(buildPersonCard("sender", d.sender, senderSid, d.sender_avatar));
    people.appendChild(buildPersonCard("reported", d.intruder, intruderSid, d.intruder_avatar));
    container.appendChild(people);

    // --- спам репортами ---
    if (spamInfo && spamInfo.spam) {
      const spamBanner = h("div", "fs-spam-banner");
      spamBanner.appendChild(svgIcon(ICON.flag, 18));
      const spamMain = h("div", "fs-spam-main");
      spamMain.appendChild(h("div", "fs-spam-banner-title", "Report spam"));
      spamMain.appendChild(h("div", "fs-spam-banner-sub", "Отправитель пожаловался на этого игрока " + spamInfo.pair + " раз(а) (всего его активных жалоб: " + spamInfo.total + "). Возможен спам репортами."));
      spamBanner.appendChild(spamMain);
      container.appendChild(spamBanner);
    }

    // --- meta ---
    const meta = h("section", "fs-meta");
    meta.appendChild(buildMetaTile("Причина", ICON.flag, normText(d.reason) || "—"));
    const serverVal = h("span");
    serverVal.textContent = d.server_name || "Неизвестный сервер";
    const ipLine = document.createElement("small");
    ipLine.textContent = [d.server_ip, d.server_port].filter((v) => v !== undefined && v !== null && v !== "").join(":") || "—";
    serverVal.appendChild(ipLine);
    meta.appendChild(buildMetaTile("Сервер", ICON.server, serverVal));
    meta.appendChild(buildMetaTile("Создан", ICON.clock, fmtDateTime(d.created_at)));
    const ticketLink = document.createElement("a");
    ticketLink.href = "/admin/ticket/" + encodeURIComponent(d.id != null ? d.id : "");
    ticketLink.target = "_blank";
    ticketLink.rel = "noopener noreferrer";
    ticketLink.appendChild(document.createTextNode("Открыть тикет"));
    ticketLink.appendChild(svgIcon(ICON.external, 11));
    meta.appendChild(buildMetaTile("Тикет", ICON.ticket, ticketLink));
    container.appendChild(meta);

    // --- правила 2.1–2.4 по истории чата ---
    const logs = getSortedLogs(d);
    const analysis = analyzeReportRules(d, logs);
    container._fsAnalysis = analysis;

    if (analysis.rules.length) {
      const banners = h("section", "fs-rule-banners");
      RULE_ORDER.forEach((ruleId) => {
        const hits = analysis.byRule[ruleId] || [];
        if (!hits.length) return;
        const clsSuffix = ruleId.replace(".", "");
        const banner = h("div", "fs-rule-banner fs-rule-banner--" + clsSuffix);
        banner.appendChild(h("div", "fs-rule-banner-ico", "!"));
        const main = h("div", "fs-rule-banner-main");
        main.appendChild(h("div", "fs-rule-banner-title", "Нарушено правило " + ruleId + "."));
        // Сообщения, в которых найдено нарушение (без описания самого правила)
        const MAX_QUOTES = 4;
        const quotes = h("div", "fs-rule-banner-quotes");
        hits.slice(0, MAX_QUOTES).forEach((hit) => {
          const q = h("div", "fs-rule-quote");
          q.title = "Показать это сообщение в чате";
          const b = document.createElement("b");
          b.textContent = "«" + hit.text + "»";
          q.appendChild(b);
          const when = fmtDateTime(hit.time);
          if (when && when !== "—") q.appendChild(h("small", "", when));
          q.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const nodes = container.querySelectorAll(".fs-msg");
            const target = nodes[hit.index];
            if (!target) return;
            try { target.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (_) { target.scrollIntoView(); }
            target.classList.remove("fs-msg--flash");
            void target.offsetWidth;
            target.classList.add("fs-msg--flash");
            setTimeout(() => { if (target.isConnected) target.classList.remove("fs-msg--flash"); }, 1400);
          });
          quotes.appendChild(q);
        });
        if (quotes.childNodes.length) main.appendChild(quotes);
        if (hits.length > MAX_QUOTES) {
          main.appendChild(h("div", "fs-rule-banner-sub", "Ещё " + (hits.length - MAX_QUOTES) + " сообщ. с нарушением — подсвечены в чате ниже."));
        }
        banner.appendChild(main);
        banners.appendChild(banner);
      });
      container.appendChild(banners);
    }

    // --- chat ---
    const section = h("section", "fs-chat-section");
    const head = h("div", "fs-chat-head");
    const title = h("div", "fs-chat-title");
    title.appendChild(svgIcon(ICON.chat, 15));
    title.appendChild(document.createTextNode("История чата"));
    title.appendChild(h("span", "fs-chat-count", logs.length));
    head.appendChild(title);

    const actions = h("div", "fs-chat-actions");
    const copyBtn = h("button", "fs-chat-btn");
    copyBtn.type = "button";
    copyBtn.appendChild(svgIcon(ICON.copy, 12));
    copyBtn.appendChild(document.createTextNode("Копировать чат"));
    copyBtn.disabled = !logs.length;
    copyBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = logs.map((msg) => {
        const t = fmtDateTime(msg.created_at || msg.date || msg.time);
        const who = msg.player_name || "Игрок";
        return "[" + t + "] " + who + ": " + String(msg.message || msg.text || "");
      }).join("\n");
      copyText(text, copyBtn);
    });
    actions.appendChild(copyBtn);

    const exportBtn = h("button", "fs-chat-btn");
    exportBtn.type = "button";
    exportBtn.appendChild(svgIcon(ICON.download, 12));
    exportBtn.appendChild(document.createTextNode("Скачать .txt"));
    exportBtn.disabled = false;
    exportBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      downloadTxt(d);
    });
    actions.appendChild(exportBtn);
    head.appendChild(actions);
    section.appendChild(head);
    if (opts.senderChatNote) {
      section.appendChild(h("div", "fs-chat-note", opts.senderChatNote));
    }

    const list = h("div", "fs-chat-list");
    if (!logs.length) {
      const empty = h("div", "fs-chat-empty");
      empty.appendChild(svgIcon(ICON.chat, 26));
      empty.appendChild(document.createTextNode("В истории чата нет сообщений"));
      list.appendChild(empty);
    } else {
      logs.forEach((msg, idx) => {
        const msgSid = normalizeSteamId(msg.steam_id || msg.steamid || msg.player_steamid || "");
        const isOther = msgSid && intruderSid && msgSid !== intruderSid;
        const flags = analysis.messageRules.get(idx) || [];
        const only21 = flags.length === 1 && flags[0] === "2.1";
        const item = h("div", "fs-msg" + (isOther ? " fs-msg--other" : "") +
          (flags.length ? " fs-msg--violation" + (only21 ? " fs-msg--violation-21" : "") : ""));
        item.dataset.fsMsgIndex = String(idx);
        if (flags.length) {
          const foundInfo = analysis.messageFound.get(idx) || {};
          const tipBits = [];
          flags.forEach((r) => {
            tipBits.push("Нарушено правило " + r + ".");
            if (foundInfo[r] && foundInfo[r].length) tipBits.push("Совпадение: " + foundInfo[r].join(", "));
          });
          item.title = tipBits.join("\n");
        }
        const avatar = document.createElement("img");
        avatar.className = "fs-msg-avatar";
        avatar.alt = "";
        avatar.loading = "lazy";
        let avSrc = DEFAULT_AVATAR;
        if (msgSid && msgSid === senderSid && d.sender_avatar) avSrc = d.sender_avatar;
        else if (msgSid && msgSid === intruderSid && d.intruder_avatar) avSrc = d.intruder_avatar;
        else if (!msgSid && d.intruder_avatar) avSrc = d.intruder_avatar;
        avatar.src = avatarUrl(avSrc);
        avatar.addEventListener("error", () => { if (avatar.src !== DEFAULT_AVATAR) avatar.src = DEFAULT_AVATAR; }, { once: true });
        item.appendChild(avatar);

        const body = h("div", "fs-msg-body");
        const mh = h("div", "fs-msg-head");
        mh.appendChild(h("span", "fs-msg-name", msg.player_name || msg.name || "Игрок"));
        flags.forEach((r) => {
          const suffix = r.replace(".", "");
          mh.appendChild(h("span", "fs-msg-rule fs-msg-rule--" + suffix, r));
        });
        if (msg.is_team) mh.appendChild(h("span", "fs-msg-team", "команда"));
        mh.appendChild(h("span", "fs-msg-time", fmtDateTime(msg.created_at || msg.date || msg.time)));
        body.appendChild(mh);
        body.appendChild(h("div", "fs-msg-text", msg.message || msg.text || ""));
        item.appendChild(body);
        list.appendChild(item);
      });
    }
    section.appendChild(list);
    container.appendChild(section);

    const foot = h("div", "fs-modal-footnote");
    foot.appendChild(h("span", "", "SteamID и ссылки на профили — для быстрой проверки обеих сторон репорта."));
    const copyIds = h("a", "", "Скопировать оба SteamID");
    copyIds.href = "#";
    copyIds.addEventListener("click", (e) => {
      e.preventDefault();
      copyText("Отправитель: " + (senderSid || "—") + "\nНарушитель: " + (intruderSid || "—"), null);
      copyIds.textContent = "SteamID скопированы ✓";
      setTimeout(() => { if (copyIds.isConnected) copyIds.textContent = "Скопировать оба SteamID"; }, 1500);
    });
    foot.appendChild(copyIds);
    container.appendChild(foot);

    // должности участников (Админ / Админ+ / Спонсор / Модератор …)
    hydrateRoleSlots(container);
    // онлайн / офлайн статус участников
    hydratePresence(container);

    // прокрутка к первому нарушению (если есть), иначе — к новым сообщениям
    requestAnimationFrame(() => {
      try {
        const firstViolation = list.querySelector(".fs-msg--violation");
        if (firstViolation) {
          const lr = list.getBoundingClientRect();
          const vr = firstViolation.getBoundingClientRect();
          list.scrollTop = Math.max(0, list.scrollTop + (vr.top - lr.top) - 8);
        } else {
          list.scrollTop = list.scrollHeight;
        }
      } catch (_) {}
    });
  }

  function closeMoreModal() {
    if (!modalState) return;
    const { overlay, onKey } = modalState;
    modalState = null;
    document.removeEventListener("keydown", onKey, true);
    try { document.documentElement.style.overflow = modalStateRestoreOverflow; } catch (_) {}
    overlay.classList.remove("fs-open");
    setTimeout(() => { if (overlay && overlay.isConnected) overlay.remove(); }, 200);
    if (lastFocus && lastFocus.isConnected && typeof lastFocus.focus === "function") {
      try { lastFocus.focus({ preventScroll: true }); } catch (_) {}
    }
    lastFocus = null;
  }
  let modalStateRestoreOverflow = "";

  function buildModalSkeleton() {
    const overlay = h("div", "fs-modal-backdrop");
    overlay.id = MODAL_ID;
    overlay.setAttribute("role", "presentation");
    const modal = h("div", "fs-modal");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "fs-modal-title");

    const head = h("header", "fs-modal-head");
    const headMain = h("div");
    const eyebrow = h("span", "fs-eyebrow");
    eyebrow.appendChild(svgIcon(ICON.eye, 13));
    eyebrow.appendChild(document.createTextNode("Fear Studio · Репорт"));
    headMain.appendChild(eyebrow);
    const title = h("h2", "fs-modal-title", "Загрузка…");
    title.id = "fs-modal-title";
    headMain.appendChild(title);
    const sub = h("div", "fs-modal-sub", "Получаем данные репорта…");
    headMain.appendChild(sub);
    head.appendChild(headMain);
    const closeBtn = h("button", "fs-icon-btn fs-modal-close");
    closeBtn.type = "button";
    closeBtn.title = "Закрыть (Esc)";
    closeBtn.setAttribute("aria-label", "Закрыть");
    closeBtn.appendChild(svgIcon(ICON.close, 15));
    closeBtn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); closeMoreModal(); });
    head.appendChild(closeBtn);
    modal.appendChild(head);

    const tabs = h("div", "fs-report-tabs");
    tabs.hidden = true;
    modal.appendChild(tabs);

    const body = h("div", "fs-modal-body");
    const loading = h("div", "fs-chat-loading");
    loading.appendChild(h("div", "fs-spinner"));
    loading.appendChild(h("span", "", "Загружаем репорт…"));
    body.appendChild(loading);
    modal.appendChild(body);

    overlay.appendChild(modal);
    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) closeMoreModal();
    });
    return { overlay, modal, head, title, sub, closeBtn, tabs, body };
  }

  async function openMoreModal(rowInfo) {
    ensureStyles();
    closeMoreModal();
    lastFocus = document.activeElement;
    modalStateRestoreOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";

    const ui = buildModalSkeleton();
    document.body.appendChild(ui.overlay);
    requestAnimationFrame(() => ui.overlay.classList.add("fs-open"));
    try { ui.closeBtn.focus({ preventScroll: true }); } catch (_) {}

    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMoreModal(); return; }
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && modalState && modalState.reports && modalState.reports.length > 1) {
        const tag = (e.target && e.target.tagName) || "";
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
        e.preventDefault();
        e.stopPropagation();
        const step = e.key === "ArrowRight" ? 1 : -1;
        const next = modalState.activeIndex + step;
        if (next >= 0 && next < modalState.reports.length) selectReport(next);
      }
    };
    document.addEventListener("keydown", onKey, true);

    modalState = {
      overlay: ui.overlay,
      onKey,
      reports: [],
      activeIndex: 0,
      detail: null,
      ui
    };

    const setLoading = (text) => {
      ui.body.innerHTML = "";
      const loading = h("div", "fs-chat-loading");
      loading.appendChild(h("div", "fs-spinner"));
      loading.appendChild(h("span", "", text || "Загружаем репорт…"));
      ui.body.appendChild(loading);
    };

    const renderError = (title, message) => {
      ui.title.textContent = title || "Не удалось открыть репорт";
      ui.sub.textContent = message || "";
      ui.body.innerHTML = "";
      const err = h("div", "fs-modal-error");
      err.appendChild(svgIcon(ICON.eye, 26));
      err.appendChild(h("span", "", message || "Попробуйте обновить страницу и повторить."));
      const retry = h("button", "fs-chat-btn", "Повторить");
      retry.type = "button";
      retry.addEventListener("click", () => { closeMoreModal(); openMoreModal(rowInfo); });
      err.appendChild(retry);
      ui.body.appendChild(err);
    };

    let reports;
    try {
      let list = await fetchRecentReports(false);
      reports = resolveReportsForRow(rowInfo, list);
      if (!reports.length) {
        list = await fetchRecentReports(true);
        reports = resolveReportsForRow(rowInfo, list);
      }
    } catch (err) {
      renderError("Ошибка загрузки", "Не удалось получить список репортов: " + friendlyApiError(err));
      return;
    }
    if (!modalState) return;
    if (!reports.length) {
      renderError("Репорт не найден", "В списке открытых репортов нет записи для «" + rowInfo.name + "». Возможно, репорт уже приняли или обновился список.");
      return;
    }
    modalState.reports = reports;

    const renderTabs = () => {
      ui.tabs.innerHTML = "";
      if (reports.length <= 1) {
        ui.tabs.hidden = true;
        return;
      }
      ui.tabs.hidden = false;
      reports.forEach((rep, idx) => {
        const tab = h("button", "fs-report-tab" + (idx === modalState.activeIndex ? " is-active" : ""));
        tab.type = "button";
        tab.appendChild(document.createTextNode("Репорт #" + rep.id));
        const time = fmtDateTime(rep.created_at);
        if (time && time !== "—") tab.appendChild(h("small", "", time));
        tab.addEventListener("click", () => selectReport(idx));
        ui.tabs.appendChild(tab);
      });
    };

    const renderHeader = (rep) => {
      ui.title.textContent = rep.intruder || rowInfo.name || "Репорт";
      ui.sub.innerHTML = "";
      ui.sub.appendChild(document.createTextNode("Репорт "));
      ui.sub.appendChild(h("b", "", "#" + rep.id));
      const when = fmtDateTime(rep.created_at);
      if (when && when !== "—") {
        ui.sub.appendChild(document.createTextNode(" · " + when));
      }
      if (rep.server_name) ui.sub.appendChild(document.createTextNode(" · " + rep.server_name));
    };

    const selectReport = async (idx) => {
      if (!modalState) return;
      modalState.activeIndex = Math.max(0, Math.min(reports.length - 1, idx));
      const rep = reports[modalState.activeIndex];
      renderHeader(rep);
      renderTabs();
      setLoading("Загружаем историю чата…");
      try {
        const detail = await fetchReportDetail(rep.id, { priority: true });
        if (!modalState) return;
        let merged = detail;
        let senderNote = "";
        try {
          const senderRes = await fetchSenderChatLogs(detail);
          if (!modalState) return;
          const existing = Array.isArray(detail.chat_logs) ? detail.chat_logs : [];
          const senderSid = normalizeSteamId(detail.sender_steamid);
          const alreadyHasSender = senderSid && existing.some((m) => normalizeSteamId(m && (m.steam_id || m.steamid || m.player_steamid)) === senderSid);
          if (senderRes.logs && senderRes.logs.length && !alreadyHasSender) {
            merged = Object.assign({}, detail, { chat_logs: existing.concat(senderRes.logs) });
          } else if (senderRes.denied && !alreadyHasSender) {
            senderNote = "Сообщения отправителя в игре недоступны: у аккаунта нет доступа к общему журналу чата.";
          }
        } catch (_) {}
        let spamInfo = null;
        try {
          const list = await fetchRecentReports(false);
          spamInfo = computeSpamInfo(list, detail.sender_steamid, detail.intruder_steamid);
        } catch (_) {}
        if (!modalState) return;
        modalState.detail = merged;
        modalState.spam = spamInfo;
        renderDetailInto(ui.body, merged, spamInfo, { senderChatNote: senderNote });
      } catch (err) {
        if (!modalState) return;
        ui.body.innerHTML = "";
        const errBox = h("div", "fs-modal-error");
        errBox.appendChild(svgIcon(ICON.chat, 26));
        errBox.appendChild(h("span", "", friendlyApiError(err) || "Не удалось загрузить репорт"));
        const retryBtn = h("button", "fs-chat-btn", "Повторить");
        retryBtn.type = "button";
        retryBtn.addEventListener("click", () => selectReport(modalState ? modalState.activeIndex : idx));
        errBox.appendChild(retryBtn);
        ui.body.appendChild(errBox);
      }
    };

    await selectReport(0);
  }

  // ---------- Main injection pass ----------
  function injectRow(row) {
    const accept = findAcceptButton(row);
    if (!accept) return;
    const info = collectRowInfo(row);
    if (!info) return;

    // 1) Кнопка «Ещё» рядом с «Принять»
    let moreBtn = accept.parentElement ? accept.parentElement.querySelector(".fs-more-btn") : null;
    if (!moreBtn && accept.nextElementSibling && accept.nextElementSibling.classList.contains("fs-more-btn")) {
      moreBtn = accept.nextElementSibling;
    }
    if (!moreBtn) {
      moreBtn = h("button", "fs-more-btn");
      moreBtn.type = "button";
      moreBtn.dataset.fsMore = "1";
      moreBtn.title = "Чат, SteamID отправителя и нарушителя со ссылками на профили";
      moreBtn.appendChild(svgIcon(ICON.eye, 14));
      moreBtn.appendChild(document.createTextNode("Ещё"));
      moreBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const currentRow = moreBtn.closest(".data-table__row") || row;
        const fresh = collectRowInfo(currentRow);
        if (!fresh) return;
        openMoreModal(fresh);
      });
      // Вставка строго после «Принять», чтобы кнопка была рядом с ней
      if (accept.parentElement) accept.insertAdjacentElement("afterend", moreBtn);
    } else if (moreBtn.previousElementSibling !== accept) {
      // Сайт перерисовал ячейку — возвращаем кнопку на место
      if (accept.parentElement) accept.insertAdjacentElement("afterend", moreBtn);
    }
    moreBtn.dataset.fsSteamid = info.steamid;

    // 2) Бокс альт-аккаунтов под строкой репорта
    const unit = getRowUnit(row);
    mountAltRow(unit, row, info.steamid);

    // 3) Онлайн / офлайн статус нарушителя прямо в строке репорта
    const profileLink = getProfileLink(row);
    if (profileLink) {
      let rowPresence = profileLink.querySelector(".fs-row-presence");
      if (!rowPresence || rowPresence.dataset.fsPresenceSid !== info.steamid) {
        if (rowPresence) rowPresence.remove();
        rowPresence = h("span", "fs-presence fs-row-presence fs-presence--loading");
        rowPresence.dataset.fsPresenceSid = info.steamid;
        rowPresence.title = "Проверяем онлайн-статус…";
        rowPresence.appendChild(h("span", "fs-presence-dot"));
        rowPresence.appendChild(h("span", "fs-presence-text", "…"));
        profileLink.appendChild(rowPresence);
      }
      // В списке репортов проверяем онлайн только у видимых строк (лениво),
      // чтобы не ставить в очередь десятки лишних запросов.
      hydratePresence(profileLink, true);
    }
  }

  function cleanupOrphans() {
    // Кнопки «Ещё», оставшиеся от уже принятых/перерисованных строк
    document.querySelectorAll(".fs-more-btn").forEach((btn) => {
      const prev = btn.previousElementSibling;
      const ok = prev && normText(prev.textContent) === "Принять" &&
        !prev.classList.contains("disabled") && prev.getAttribute("aria-disabled") !== "true";
      if (!ok) btn.remove();
    });
    document.querySelectorAll(".fs-alt-row").forEach((altRow) => {
      const prev = altRow.previousElementSibling;
      if (!prev) { altRow.remove(); return; }
      const row = prev.classList && prev.classList.contains("data-table__row") ? prev : prev.querySelector(".data-table__row");
      if (!row) { altRow.remove(); return; }
      const accept = findAcceptButton(row);
      const info = collectRowInfo(row);
      if (!accept || !info || info.steamid !== altRow.querySelector(".fs-alt-box")?.dataset.fsSid) {
        altRow.remove();
      }
    });
    // Поп-апы правил у уже принятых/перерисованных строк
    document.querySelectorAll(".fs-rule-pill").forEach((pill) => {
      const row = pill.closest(".data-table__row");
      const accept = row ? findAcceptButton(row) : null;
      if (!row || !accept || accept.parentElement !== pill.parentElement) {
        pill.remove();
        if (row) {
          row.classList.remove("fs-rule-broken");
          row.removeAttribute("data-fs-rules");
          row.removeAttribute("data-fs-checked");
        }
      }
    });
    // Строка сводки могла остаться без таблицы после перерисовки страницы
    const bar = document.getElementById("fs-reports-summary");
    const table = document.querySelector(".data-table--tickets-open");
    if (bar && (!table || bar.parentElement !== table)) bar.remove();
  }

  function run() {
    if (!isReportsPage()) {
      if (modalState) closeMoreModal();
      const oldBar = document.getElementById("fs-reports-summary");
      if (oldBar) oldBar.remove();
      return;
    }
    ensureStyles();
    const rows = document.querySelectorAll(".data-table__row");
    // После первого прохода помечаем строки, которых не было раньше: это новые
    // репорты — их проверяем первыми, затем продолжаем более старые.
    if (rowsInitialized) {
      rows.forEach((row) => {
        if (findAcceptButton(row) && row.dataset.fsKnownRow !== "1") row.dataset.fsNewReport = "1";
      });
    } else {
      rowsInitialized = true;
    }
    rows.forEach((row) => {
      try { injectRow(row); } catch (err) { console.warn("[Fear Studio] reports row:", err); }
    });
    cleanupOrphans();
    ensureSummaryScan();
    requestSummaryUpdate();
    rows.forEach((row) => {
      if (findAcceptButton(row)) row.dataset.fsKnownRow = "1";
      row.dataset.fsNewReport = "";
    });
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
          if (n.id && (n.id.startsWith("fs-") || n.id.startsWith("fear-"))) continue;
          if (n.closest && n.closest(".fs-alt-row, .fs-modal-backdrop, .fs-more-btn, .fs-reports-summary")) continue;
          schedule();
          return;
        }
      }
    });
    observer.observe(root, { childList: true, subtree: true });
  }

  // Re-trigger on SPA navigation
  const origPush = history.pushState;
  history.pushState = function (...args) {
    const res = origPush.apply(this, args);
    setTimeout(schedule, 60);
    setTimeout(schedule, 320);
    return res;
  };
  const origReplace = history.replaceState;
  history.replaceState = function (...args) {
    const res = origReplace.apply(this, args);
    setTimeout(schedule, 60);
    setTimeout(schedule, 320);
    return res;
  };
  window.addEventListener("popstate", () => { setTimeout(schedule, 60); setTimeout(schedule, 320); });
  window.addEventListener("hashchange", schedule);

  loadFeatureFlags();
  loadRemoteConfig(false);
  loadPersistedCaches();
  // На странице репортов заранее подгружаем названия серверов (один запрос),
  // чтобы онлайн-плашки сразу показывали сервер в подсказке.
  if (isReportsPage()) fetchServersNameMap();
  try {
    window.addEventListener("pagehide", flushPersistCaches);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushPersistCaches();
    });
  } catch (_) {}
  setInterval(() => loadRemoteConfig(true), REMOTE_CONFIG_TTL);
  startObserver();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedule, { once: true });
  } else {
    schedule();
  }
  // Страховка на случай поздней отрисовки React-списка
  setInterval(() => {
    if (isReportsPage() && !document.hidden) schedule();
  }, 2500);

  // Debug / ручной вызов
  window.FearStudioReports = {
    refresh: () => { reportsCache.ts = 0; schedule(); },
    openForSteamId: (sid) => openMoreModal({ steamid: sid, name: sid, server: "", reason: "", row: null }),
    clearAltCache: () => { altCache.clear(); schedulePersistCaches(); },
    clearScanCache: () => { try { localStorage.removeItem(SCAN_CACHE_KEY); } catch (_) {} },
    flushCache: flushPersistCaches,
    reloadRemoteConfig: () => loadRemoteConfig(true)
  };
})();
