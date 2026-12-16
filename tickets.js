/**
 * Тикеты (перенесено из Fear Helper extension): кастомная таблица открытых
 * тикетов на /admin/tickets, окно принятия тикетов, виджет «История принятия».
 * Standalone-версия: только прямые запросы к API сайта (без WebSocket-бэкенда).
 */
(() => {
  if (window.FearCZTickets) return;
  const H = window.FearCZ;
  const setHTML = H.setHTML;
  const showToast = H.showToast;

  // Акцент берём из темы кастомизера (--fp-accent); fallback — синий Fear по умолчанию
  const THEME_COLORS = {
    primary: "color-mix(in srgb, var(--fp-accent, #4d70ef) 20%, transparent)",
    primaryHover: "color-mix(in srgb, var(--fp-accent, #4d70ef) 30%, transparent)",
    primaryBorder: "color-mix(in srgb, var(--fp-accent, #4d70ef) 50%, transparent)",
    primaryBorderHover: "color-mix(in srgb, var(--fp-accent, #4d70ef) 60%, transparent)"
  };
  const DEFAULT_AVATAR = "https://avatars.cloudflare.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_full.jpg";

  const state = window.__fearCZReportsState = window.__fearCZReportsState || {
    reports: [],
    groupedReports: {},
    acceptanceHistory: [],
    currentAdminName: null,
    currentAdminAvatar: null,
    currentAdminSteamId: null
  };

  // ---------- Локально закрытые тикеты (анти-«воскрешение») ----------

  const CLOSED_IDS_KEY = "fear.closedReportIds.v1";
  const CLOSED_IDS_TTL = 10 * 60 * 1000;
  const closedIds = window.__fearCZClosedReportIds = window.__fearCZClosedReportIds || {};

  function loadClosedReportIds() {
    try {
      const raw = localStorage.getItem(CLOSED_IDS_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw) || {};
      const now = Date.now();
      Object.keys(obj).forEach((id) => {
        if (now - obj[id] < CLOSED_IDS_TTL) closedIds[id] = obj[id];
      });
    } catch (e) { /* ignore */ }
  }

  function persistClosedReportIds() {
    try {
      const now = Date.now();
      const out = {};
      Object.keys(closedIds).forEach((id) => {
        if (now - closedIds[id] < CLOSED_IDS_TTL) out[id] = closedIds[id];
      });
      localStorage.setItem(CLOSED_IDS_KEY, JSON.stringify(out));
    } catch (e) { /* ignore */ }
  }

  function markReportClosedLocally(reportId) {
    if (reportId === undefined || reportId === null) return;
    closedIds[String(reportId)] = Date.now();
    persistClosedReportIds();
  }

  function isReportLocallyClosed(reportId) {
    if (reportId === undefined || reportId === null) return false;
    const ts = closedIds[String(reportId)];
    if (!ts) return false;
    if (Date.now() - ts >= CLOSED_IDS_TTL) {
      delete closedIds[String(reportId)];
      return false;
    }
    return true;
  }

  loadClosedReportIds();

  // ---------- История принятий (localStorage) ----------

  const ACCEPTANCE_HISTORY_KEY = "fear.acceptanceHistory.v1";
  const ACCEPTANCE_HISTORY_LIMIT = 10;

  function persistAcceptanceHistory() {
    try {
      const items = (state.acceptanceHistory || []).slice(0, ACCEPTANCE_HISTORY_LIMIT);
      localStorage.setItem(ACCEPTANCE_HISTORY_KEY, JSON.stringify(items));
    } catch (e) { /* ignore */ }
  }

  let __acceptanceHistoryLoaded = false;
  function loadAcceptanceHistory() {
    if (__acceptanceHistoryLoaded) return;
    __acceptanceHistoryLoaded = true;
    try {
      const raw = localStorage.getItem(ACCEPTANCE_HISTORY_KEY);
      if (raw) {
        const items = JSON.parse(raw);
        if (Array.isArray(items) && items.length) {
          const now = Date.now();
          items.forEach((item) => {
            if (!item) return;
            if (typeof item.timestamp === "string") item.timestamp = parseInt(item.timestamp, 10) || 0;
            if (item.timestamp > now) item.timestamp = now;
          });
          items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          state.acceptanceHistory = items.slice(0, ACCEPTANCE_HISTORY_LIMIT);
        }
      }
    } catch (e) { /* ignore */ }
    updateTicketHistoryUI();
  }

  // ---------- Стили ----------

  function addTicketsStyles() {
    if (document.getElementById("fear-cz-tickets-styles")) return;
    const style = document.createElement("style");
    style.id = "fear-cz-tickets-styles";
    style.textContent = `
      /* Кнопки в строках тикетов */
      .fear-custom-reports-container .fear-custom-report-row .default-button {
        padding: 10px 20px !important;
        border-radius: 8px !important;
        font-size: 14px !important;
        font-weight: 600 !important;
        white-space: nowrap !important;
        border: 1px solid !important;
        cursor: pointer !important;
        transition: all 0.2s ease !important;
        text-decoration: none !important;
        display: inline-block !important;
      }
      .fear-custom-reports-container .fear-custom-report-row .default-button.blue {
        background: var(--fp-accent, #4d70ef) !important;
        border-color: var(--fp-accent, #4d70ef) !important;
        color: #fff !important;
        min-width: 140px !important;
      }
      .fear-custom-reports-container .fear-custom-report-row .default-button.blue:hover {
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 85%, #000) !important;
        border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 85%, #000) !important;
        color: #fff !important;
      }
      .fear-custom-reports-container .fear-custom-report-row .default-button.black {
        background: rgba(255, 255, 255, 0.1) !important;
        border-color: rgba(255, 255, 255, 0.2) !important;
        color: rgba(255, 255, 255, 0.9) !important;
      }
      .fear-custom-reports-container .fear-custom-report-row .default-button.black:hover {
        background: rgba(255, 255, 255, 0.15) !important;
        border-color: rgba(255, 255, 255, 0.3) !important;
        color: rgba(255, 255, 255, 0.9) !important;
      }

      /* Контейнер и шапка */
      .fear-custom-reports-container {
        background: var(--fp-surface, rgba(255, 255, 255, 0.02)) !important;
        border: 1px solid var(--fp-border, rgba(255, 255, 255, 0.08)) !important;
        border-radius: 12px !important;
        overflow: hidden !important;
        margin: 20px 0 !important;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.1) !important;
      }
      .fear-custom-header {
        display: flex !important;
        background: linear-gradient(135deg, color-mix(in srgb, var(--fp-accent, #4d70ef) 8%, transparent), color-mix(in srgb, var(--fp-accent, #4d70ef) 4%, transparent)) !important;
        border: 1px solid color-mix(in srgb, var(--fp-accent, #4d70ef) 20%, transparent) !important;
        border-radius: 12px 12px 0 0 !important;
        padding: 16px 20px !important;
        font-weight: 600 !important;
        font-size: 14px !important;
        color: var(--fp-text, rgba(255, 255, 255, 0.9)) !important;
        margin-bottom: 0 !important;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1) !important;
        position: relative !important;
      }
      .fear-custom-header::after {
        content: '';
        position: absolute;
        bottom: 0; left: 0; right: 0;
        height: 1px;
        background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--fp-accent, #4d70ef) 30%, transparent), transparent);
      }
      .fear-custom-header > div {
        display: flex !important;
        align-items: center !important;
        justify-content: flex-start !important;
        font-weight: 600 !important;
        letter-spacing: 0.3px !important;
        text-transform: uppercase !important;
        font-size: 12px !important;
      }
      .fear-custom-header .col-date { flex: 0 0 160px !important; color: color-mix(in srgb, var(--fp-text, #fff) 80%, transparent) !important; }
      .fear-custom-header .col-intruder { flex: 1 1 0 !important; min-width: 220px !important; color: color-mix(in srgb, var(--fp-text, #fff) 80%, transparent) !important; }
      .fear-custom-header .col-kd { flex: 0 0 80px !important; justify-content: center !important; text-align: center !important; margin-left: 40px !important; margin-right: 60px !important; color: color-mix(in srgb, var(--fp-text, #fff) 80%, transparent) !important; }
      .fear-custom-header .col-reason { flex: 0 0 180px !important; color: color-mix(in srgb, var(--fp-text, #fff) 80%, transparent) !important; }
      .fear-custom-header .col-server { flex: 0 0 180px !important; color: color-mix(in srgb, var(--fp-text, #fff) 80%, transparent) !important; }
      .fear-custom-header .col-actions { flex: 0 0 340px !important; justify-content: flex-end !important; color: color-mix(in srgb, var(--fp-text, #fff) 80%, transparent) !important; }

      /* Строки */
      .fear-custom-reports-list { background: transparent !important; }
      .fear-custom-report-row {
        display: flex;
        align-items: center;
        padding: 16px 20px;
        background: color-mix(in srgb, var(--fp-text, #fff) 1%, transparent) !important;
        border-bottom: 1px solid var(--fp-border, rgba(255, 255, 255, 0.06)) !important;
        transition: all 0.2s ease !important;
        cursor: pointer;
        position: relative !important;
      }
      .fear-custom-report-row:last-child { border-bottom: none !important; border-radius: 0 0 12px 12px !important; }
      .fear-custom-report-row:hover {
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 5%, transparent) !important;
        border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 15%, transparent) !important;
        transform: translateX(2px) !important;
      }
      .fear-custom-report-row:hover::before {
        content: '';
        position: absolute;
        left: 0; top: 0; bottom: 0;
        width: 3px;
        background: linear-gradient(180deg, color-mix(in srgb, var(--fp-accent, #4d70ef) 80%, transparent), color-mix(in srgb, var(--fp-accent, #4d70ef) 40%, transparent));
        border-radius: 0 2px 2px 0;
      }
      .fear-custom-report-row > div { display: flex; align-items: center; }
      .fear-custom-report-row .col-date { flex: 0 0 160px; flex-direction: column; align-items: flex-start; justify-content: center; text-align: left; gap: 2px; }
      .fear-custom-report-row .col-date .date-wrap { display: inline-flex; flex-direction: column; align-items: center; }
      .fear-custom-report-row .col-intruder { flex: 1 1 0; min-width: 220px; max-width: 300px; gap: 12px; margin-right: 0; }
      .fear-custom-report-row .col-kd { flex: 0 0 80px; flex-direction: column; align-items: center; justify-content: center; margin-left: 15px; margin-right: 85px; }
      .fear-custom-report-row .col-reason { flex: 0 0 180px; overflow: hidden; }
      .fear-custom-report-row .col-server { flex: 0 0 180px; overflow: hidden; }
      .fear-custom-report-row .col-actions { flex: 0 0 340px; justify-content: flex-end; gap: 8px; margin-left: auto; }
      .fear-custom-report-row img { width: 36px; height: 36px; border-radius: 8px; flex-shrink: 0; }
      .fear-custom-report-row .intruder-info { flex: 1; min-width: 0; }
      .fear-custom-report-row .intruder-name {
        font-weight: 600 !important; font-size: 14px; color: var(--fp-text, rgba(255,255,255,0.95)) !important;
        margin: 0 0 2px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .fear-custom-report-row .intruder-steamid {
        font-size: 10px !important; color: var(--fp-text2, rgba(255, 255, 255, 0.4)) !important; margin: 0;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        font-family: 'Courier New', monospace !important;
      }
      .fear-custom-report-row .fear-intruder-card {
        display: flex; align-items: center; gap: 12px; text-decoration: none;
        transition: all 0.2s ease; flex: 1; min-width: 0; cursor: pointer;
      }
      .fear-custom-report-row .fear-intruder-card:hover .intruder-name { color: var(--fp-accent, #4d70ef) !important; text-decoration: underline; }
      .fear-custom-report-row .fear-intruder-card:hover img { opacity: 0.85; }
      .fear-custom-report-row .date-text { font-size: 13px; color: var(--fp-text, rgba(255, 255, 255, 0.95)) !important; margin: 0; font-weight: 500 !important; }
      .fear-custom-report-row .count-text {
        font-size: 10px !important; margin: 0; font-weight: 600 !important;
        padding: 2px 6px !important; border-radius: 4px !important;
        text-transform: uppercase !important; letter-spacing: 0.5px !important;
        transition: transform 0.15s ease, color 0.2s ease;
      }
      .fear-custom-report-row .reason-text,
      .fear-custom-report-row .server-text {
        font-size: 13px; color: color-mix(in srgb, var(--fp-text, #fff) 80%, transparent) !important; margin: 0;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500 !important;
      }
      .fear-custom-empty {
        text-align: center;
        padding: 60px 20px;
        color: var(--fp-text2, rgba(255, 255, 255, 0.5));
        font-size: 16px;
        font-weight: 500;
      }

      /* Анимации строк */
      .fear-custom-report-row.new-card { animation: fear-cz-card-glow 1s ease-out; }
      @keyframes fear-cz-card-glow {
        0% { box-shadow: 0 0 0 rgba(46, 213, 115, 0); }
        50% { box-shadow: 0 0 20px rgba(46, 213, 115, 0.3); }
        100% { box-shadow: 0 0 0 rgba(46, 213, 115, 0); }
      }
      .fear-custom-report-row.updated { animation: fear-cz-card-pulse 0.3s ease-out; }
      @keyframes fear-cz-card-pulse {
        0% { transform: scale(1); } 50% { transform: scale(1.02); } 100% { transform: scale(1); }
      }

      /* Анимация закрытия тикета в боковом списке */
      .report-switcher-item.fear-closing { position: relative; overflow: hidden; pointer-events: none; }
      .report-switcher-item .fear-close-sweep {
        position: absolute; inset: 0; border-radius: 10px;
        background: linear-gradient(90deg, rgba(46,213,115,0.45) 0%, rgba(46,213,115,0.25) 60%, rgba(46,213,115,0.05) 100%);
        transform: translateX(-101%);
        z-index: 1; pointer-events: none;
      }
      .report-switcher-item.fear-closing .fear-close-sweep { animation: fear-cz-close-sweep-in 0.55s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
      @keyframes fear-cz-close-sweep-in { 0% { transform: translateX(-101%); } 100% { transform: translateX(0); } }
      .report-switcher-item .fear-close-check {
        position: absolute; top: 50%; left: 50%;
        width: 38px; height: 38px; margin: -19px 0 0 -19px;
        border-radius: 50%; background: #2ed573;
        box-shadow: 0 0 0 0 rgba(46,213,115,0.55), 0 4px 14px rgba(46,213,115,0.45);
        display: flex; align-items: center; justify-content: center;
        transform: scale(0); opacity: 0; z-index: 2; pointer-events: none;
      }
      .report-switcher-item.fear-closing .fear-close-check {
        animation: fear-cz-check-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) 0.35s forwards,
                   fear-cz-check-ring 0.9s ease-out 0.55s forwards;
      }
      @keyframes fear-cz-check-pop {
        0% { transform: scale(0); opacity: 0; }
        60% { transform: scale(1.18); opacity: 1; }
        100% { transform: scale(1); opacity: 1; }
      }
      @keyframes fear-cz-check-ring {
        0% { box-shadow: 0 0 0 0 rgba(46,213,115,0.55), 0 4px 14px rgba(46,213,115,0.45); }
        100% { box-shadow: 0 0 0 14px rgba(46,213,115,0), 0 4px 14px rgba(46,213,115,0.0); }
      }
      .report-switcher-item .fear-close-check svg { width: 22px; height: 22px; }
      .report-switcher-item .fear-close-check svg path {
        stroke: #fff; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round;
        fill: none; stroke-dasharray: 26; stroke-dashoffset: 26;
      }
      .report-switcher-item.fear-closing .fear-close-check svg path { animation: fear-cz-check-draw 0.35s ease-out 0.6s forwards; }
      @keyframes fear-cz-check-draw { 0% { stroke-dashoffset: 26; } 100% { stroke-dashoffset: 0; } }
      .report-switcher-item.fear-closing > *:not(.fear-close-sweep):not(.fear-close-check) { transition: opacity 0.4s ease; opacity: 0.35; }

      /* Точечный лоадер на кнопке «Применить» */
      .fear-dot-loader { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 18px; vertical-align: middle; }
      .fear-dot-loader .fear-dot {
        width: 7px; height: 7px; border-radius: 50%; background: currentColor; display: inline-block;
        animation: fear-cz-dot-bounce 0.9s ease-in-out infinite;
      }
      .fear-dot-loader .fear-dot:nth-child(1) { animation-delay: 0s; }
      .fear-dot-loader .fear-dot:nth-child(2) { animation-delay: 0.15s; }
      .fear-dot-loader .fear-dot:nth-child(3) { animation-delay: 0.3s; }
      @keyframes fear-cz-dot-bounce {
        0%, 100% { transform: translateY(4px); opacity: 0.45; }
        50% { transform: translateY(-4px); opacity: 1; }
      }

      /* Скроллбары модалок */
      .fear-modal-content::-webkit-scrollbar { width: 10px; }
      .fear-modal-content::-webkit-scrollbar-track { background: rgba(255,255,255,0.02); border-radius: 5px; }
      .fear-modal-content::-webkit-scrollbar-thumb {
        background: linear-gradient(135deg, color-mix(in srgb, var(--fp-accent, #4d70ef) 40%, transparent), color-mix(in srgb, var(--fp-accent, #4d70ef) 20%, transparent));
        border-radius: 5px; border: 2px solid rgba(255,255,255,0.05);
      }
      button.default-button.blue:disabled { opacity: 0.5; cursor: not-allowed; pointer-events: none; }

      /* Виджет «История принятия» */
      #fear-ticket-history {
        margin-top: 20px;
        background: var(--fp-surface, linear-gradient(135deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01)));
        border: 1px solid var(--fp-border, rgba(255,255,255,0.08));
        border-radius: 12px;
        padding: 16px;
        transition: all 0.3s ease;
      }
      #fear-ticket-history h3 {
        margin: 0 0 16px 0;
        font-size: 16px;
        font-weight: 600;
        color: var(--fp-text, rgba(255,255,255,0.9));
        padding-bottom: 12px;
        border-bottom: 1px solid var(--fp-border, rgba(255,255,255,0.05));
      }
      .ticket-history-list { max-height: 400px; overflow-y: auto; padding-right: 4px; }
      .ticket-history-list::-webkit-scrollbar { width: 6px; }
      .ticket-history-list::-webkit-scrollbar-track { background: rgba(255,255,255,0.02); border-radius: 3px; }
      .ticket-history-list::-webkit-scrollbar-thumb {
        background: linear-gradient(135deg, color-mix(in srgb, var(--fp-accent, #4d70ef) 40%, transparent), color-mix(in srgb, var(--fp-accent, #4d70ef) 20%, transparent));
        border-radius: 3px; border: 1px solid rgba(255,255,255,0.05);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // Читает реальное значение CSS-переменной темы кастомизера в рантайме
  function getThemeColor(varName, fallback) {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
      return v || fallback;
    } catch (e) {
      return fallback;
    }
  }

  // ---------- Определение страницы ----------

  function isOnAdminPage() {
    return window.location.pathname.startsWith("/admin/");
  }

  function isOnMyTicketsPage() {
    const path = window.location.pathname;
    return path === "/admin/tickets/history" || path === "/admin/tickets/history/";
  }

  function isOnTicketsPage() {
    const path = window.location.pathname;
    return path === "/admin/tickets" || path === "/admin/tickets/";
  }

  function isOnTicketsArea() {
    const path = window.location.pathname;
    return path.startsWith("/admin/tickets") || path.startsWith("/admin/punishments");
  }

  function getTicketsMode() {
    try {
      const picked = document.querySelector(".leader-type .segment-picker .picker-choose.picked p, .segment-picker.leaderboard .picker-choose.picked p");
      const label = picked ? (picked.textContent || "").trim().toLowerCase() : "";
      if (label === "закрытые") return "closed";
      if (label === "все") return "all";
      if (label === "открытые") return "open";
      if (document.querySelector(".data-table--tickets-history-global")) return "all";
      if (document.querySelector(".data-table--tickets-history")) return "closed";
      if (document.querySelector(".data-table--tickets-open")) return "open";
      return "open";
    } catch (e) {
      return "open";
    }
  }

  function isOnOpenTicketsMode() {
    return isOnTicketsPage() && getTicketsMode() === "open";
  }

  // Совместимость с новой вёрсткой сайта: навешиваем старые классы-алиасы
  function aliasNewSiteTicketsDom() {
    try {
      if (!isOnTicketsPage()) return;
      const ticketTable = document.querySelector(".data-table--tickets-open");
      if (ticketTable && !ticketTable.classList.contains("leaders-list")) {
        ticketTable.classList.add("leaders-list");
      }
      if (ticketTable) {
        const head = ticketTable.querySelector(".data-table__head");
        if (head && !head.classList.contains("leader-titles")) {
          head.classList.add("leader-titles");
        }
        const rows = ticketTable.querySelectorAll(".data-table__row");
        for (let i = 0; i < rows.length; i++) {
          if (!rows[i].classList.contains("leader-my")) rows[i].classList.add("leader-my");
        }
      }
    } catch (e) { /* ignore */ }
  }

  // ---------- Данные ----------

  function isActiveReport(r) {
    if (!r) return false;
    if (r.id !== undefined && isReportLocallyClosed(r.id)) return false;
    if (typeof r.status === "string") return r.status !== "closed";
    return r.result === null || r.result === undefined || r.result === "";
  }

  function groupReportsByIntruder(reports) {
    const grouped = {};
    reports.forEach((report) => {
      const key = report.intruder_steamid || "unknown";
      if (!grouped[key]) {
        grouped[key] = {
          intruder: {
            steamid: report.intruder_steamid,
            name: report.intruder,
            avatar: report.intruder_avatar || DEFAULT_AVATAR
          },
          reports: []
        };
      }
      grouped[key].reports.push(report);
    });
    return grouped;
  }

  async function fetchReports() {
    try {
      const resp = await fetch("https://fearproject.ru/api/reports/recent", { credentials: "include" });
      if (resp && resp.ok) {
        const data = await resp.json();
        const reports = Array.isArray(data) ? data : (data.reports || data.data || data.tickets || []);
        const activeReports = reports.filter(isActiveReport);
        state.reports = activeReports;
        state.groupedReports = groupReportsByIntruder(activeReports);
        return activeReports;
      }
    } catch (e) {
      console.warn("[FearStyler TICKETS] Failed to fetch reports:", e);
    }
    if (!state.reports.length) {
      state.reports = [];
      state.groupedReports = {};
    }
    return state.reports;
  }

  async function fetchCurrentAdminProfile() {
    try {
      const resp = await fetch("https://fearproject.ru/api/profile", { credentials: "include" });
      if (resp.ok) {
        const profile = await resp.json();
        if (profile) {
          state.currentAdminName = profile.name || "Unknown";
          state.currentAdminAvatar = profile.avatar_full || profile.avatar || DEFAULT_AVATAR;
          state.currentAdminSteamId = profile.steamid || null;
        }
      }
    } catch (e) { /* ignore */ }
  }

  function removeReportFromState(reportId) {
    const exists = state.reports.some((r) => r.id === reportId);
    if (!exists) return null;
    state.reports = state.reports.filter((r) => r.id !== reportId);
    let affectedSteamId = null;
    for (const [steamid, group] of Object.entries(state.groupedReports)) {
      const originalLength = group.reports.length;
      group.reports = group.reports.filter((r) => r.id !== reportId);
      if (group.reports.length !== originalLength) affectedSteamId = steamid;
      if (group.reports.length === 0) delete state.groupedReports[steamid];
    }
    return affectedSteamId;
  }

  // ---------- K/D и онлайн-статус (прямой fetch /servers) ----------

  const serversCache = { data: null, timestamp: 0, ttl: 30000 };
  let __serversFetchPromise = null;

  function fetchServersData(force) {
    const now = Date.now();
    if (!force && serversCache.data && (now - serversCache.timestamp) < serversCache.ttl) {
      return Promise.resolve(serversCache.data);
    }
    if (__serversFetchPromise) return __serversFetchPromise;
    __serversFetchPromise = fetch("https://api.fearproject.ru/servers", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data) && data.length > 0) {
          serversCache.data = data;
          serversCache.timestamp = Date.now();
          return data;
        }
        // Фолбэк на основной домен
        return fetch("https://fearproject.ru/api/servers", { credentials: "include" })
          .then((r) => (r.ok ? r.json() : null))
          .then((d2) => {
            if (d2 && Array.isArray(d2) && d2.length > 0) {
              serversCache.data = d2;
              serversCache.timestamp = Date.now();
            }
            return serversCache.data;
          })
          .catch(() => serversCache.data);
      })
      .catch(() => serversCache.data)
      .finally(() => { __serversFetchPromise = null; });
    return __serversFetchPromise;
  }

  function findPlayerInServers(steamId, servers) {
    if (!servers || !Array.isArray(servers)) return null;
    for (const server of servers) {
      if (server.live_data && Array.isArray(server.live_data.players)) {
        const player = server.live_data.players.find((p) => p.steam_id === steamId);
        if (player) return { player, server };
      }
    }
    return null;
  }

  function calculateKD(kills, deaths) {
    if (deaths === 0) return kills > 0 ? kills.toFixed(2) : "0.00";
    return (kills / deaths).toFixed(2);
  }

  function renderKdInto(kdCol, steamId, animate) {
    if (!kdCol) return;
    fetchServersData(false).then((servers) => {
      const found = findPlayerInServers(steamId, servers);
      let html;
      let newKey;
      if (found) {
        const kd = calculateKD(found.player.kills, found.player.deaths);
        const kdValue = parseFloat(kd);
        let kdColor = "#2ed573";
        if (kdValue >= 2.0) kdColor = "#ff4757";
        else if (kdValue >= 1.0) kdColor = "#ffa502";
        html = '<p class="kd-text" style="color: ' + kdColor + '; font-weight: 600; font-size: 14px; margin: 0; text-align: center;">' + kd + '</p>' +
          '<p class="kd-stats" style="color: rgba(255,255,255,0.4); font-size: 11px; margin: 2px 0 0 0; text-align: center;">' + found.player.kills + "/" + found.player.deaths + "</p>";
        newKey = "on:" + kd + ":" + found.player.kills + "/" + found.player.deaths;
      } else {
        html = '<p class="kd-text" style="color: rgba(255,255,255,0.3); font-size: 12px; text-align: center;">Офлайн</p>';
        newKey = "off";
      }
      if (kdCol.getAttribute("data-kd-key") === newKey) return;
      kdCol.setAttribute("data-kd-key", newKey);
      setHTML(kdCol, html);
      if (animate) {
        kdCol.style.transition = "none";
        kdCol.style.background = "color-mix(in srgb, var(--fp-accent, #4d70ef) 18%, transparent)";
        kdCol.style.borderRadius = "6px";
        requestAnimationFrame(() => {
          kdCol.style.transition = "background 0.8s ease";
          kdCol.style.background = "transparent";
        });
      }
    }).catch(() => { /* ignore */ });
  }

  function refreshAllKdCells() {
    try {
      if (!isOnOpenTicketsMode()) return;
      const cells = document.querySelectorAll(".fear-custom-reports-list .col-kd[data-kd-steamid]");
      cells.forEach((cell) => {
        const sid = cell.getAttribute("data-kd-steamid");
        if (sid) renderKdInto(cell, sid, true);
      });
    } catch (e) { /* ignore */ }
  }

  async function checkIntruderOnlineStatus(intruderSteamId) {
    try {
      const servers = await fetchServersData(true);
      const found = findPlayerInServers(intruderSteamId, servers);
      if (found) {
        return {
          serverName: found.server.site_name,
          serverIp: found.server.ip,
          serverPort: found.server.port
        };
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  // ---------- Кастомный интерфейс тикетов ----------

  const HIDDEN_CSS = "display: none !important; visibility: hidden !important; opacity: 0 !important; height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; max-height: 0 !important; min-height: 0 !important; position: absolute !important; left: -9999px !important; top: -9999px !important;";

  function hideSiteElement(element, attr) {
    element.style.cssText = HIDDEN_CSS;
    element.setAttribute(attr || "data-fear-hidden", "true");
  }

  function createCustomReportsInterface() {
    if (!isOnOpenTicketsMode() || isOnMyTicketsPage()) return null;

    const existing = document.querySelector(".fear-custom-reports-container[data-fear-custom-interface='true']");
    if (existing) {
      return existing.querySelector(".fear-custom-reports-list");
    }

    aliasNewSiteTicketsDom();

    const originalContainer = document.querySelector(".leaders-list");
    if (!originalContainer) return null;

    // Скрыть оригинальную таблицу и заголовки
    originalContainer.setAttribute("data-fear-replaced", "true");
    originalContainer.style.cssText = HIDDEN_CSS;

    const leaderTitles = document.querySelector(".leader-titles");
    if (leaderTitles && !leaderTitles.closest(".fear-custom-reports-container")) {
      hideSiteElement(leaderTitles);
    }

    const leaderboardMain = document.querySelector(".leaderboard-main");
    if (leaderboardMain) {
      leaderboardMain.style.cssText = "margin: 0 !important; padding: 0 !important; min-height: 0 !important;";
    }
    const leaderLayout = document.querySelector(".leader-layout");
    if (leaderLayout) {
      leaderLayout.style.cssText = "margin: 0 !important; padding: 0 !important; min-height: 0 !important;";
    }

    originalContainer.querySelectorAll(".leader-my").forEach((el) => hideSiteElement(el));
    document.querySelectorAll(".empty-state, .empty-container, .container-not-found-content").forEach((el) => hideSiteElement(el));

    // Создать кастомный контейнер
    const customContainer = document.createElement("div");
    customContainer.className = "fear-custom-reports-container";
    customContainer.setAttribute("data-fear-custom-interface", "true");
    setHTML(customContainer, `
      <div class="fear-custom-header">
        <div class="col-date">Дата</div>
        <div class="col-intruder">Нарушитель</div>
        <div class="col-kd">K/D</div>
        <div class="col-reason">Причина</div>
        <div class="col-server">Сервер</div>
        <div class="col-actions">Действие</div>
      </div>
      <div class="fear-custom-reports-list"></div>
    `);

    originalContainer.parentNode.insertBefore(customContainer, originalContainer.nextSibling);
    return customContainer.querySelector(".fear-custom-reports-list");
  }

  function removeCustomReportsInterface() {
    try {
      const container = document.querySelector(".fear-custom-reports-container");
      if (container) container.remove();
    } catch (e) { /* ignore */ }
  }

  function createCustomReportRow(group) {
    const reports = group.reports || [];
    let steamid, intruder, intruderAvatar;
    if (group.intruder && typeof group.intruder === "object") {
      steamid = group.intruder.steamid || "unknown";
      intruder = group.intruder.name || "Неизвестно";
      intruderAvatar = group.intruder.avatar;
    } else {
      steamid = group.steamid || (reports[0] && reports[0].intruder_steamid) || "unknown";
      intruder = group.intruder || (reports[0] && reports[0].intruder) || "Неизвестно";
      intruderAvatar = group.intruder_avatar || (reports[0] && reports[0].intruder_avatar);
    }
    const reportCount = reports.length;

    const row = document.createElement("div");
    row.className = "fear-custom-report-row";
    row.setAttribute("data-intruder-steamid", steamid);
    row.setAttribute("data-report-count", reportCount.toString());

    const latestReport = reports.slice().sort((a, b) => H.parseTimestamp(b.created_at) - H.parseTimestamp(a.created_at))[0];
    const latestTs = H.parseTimestamp(latestReport.created_at).getTime();
    const dateStr = H.formatTimeAgo(latestTs);

    let reportCountColor;
    if (reportCount >= 5) reportCountColor = "#ff4757";
    else if (reportCount >= 3) reportCountColor = "#ffa502";
    else reportCountColor = "#2ed573";

    const dateCol = document.createElement("div");
    dateCol.className = "col-date";
    setHTML(dateCol, `
      <div class="date-wrap">
        <p class="date-text history-time-badge" data-timestamp="${latestTs}">${dateStr}</p>
        <p class="count-text" style="color: ${reportCountColor};">${reportCount} ${reportCount === 1 ? "репорт" : reportCount < 5 ? "репорта" : "репортов"}</p>
      </div>
    `);

    const intruderCol = document.createElement("div");
    intruderCol.className = "col-intruder";
    const avatarUrl = intruderAvatar || DEFAULT_AVATAR;
    const profileUrl = "/profile/" + encodeURIComponent(steamid);
    setHTML(intruderCol, `
      <a class="fear-intruder-card" href="${profileUrl}" target="_blank" title="Открыть профиль ${intruder}">
        <img src="${avatarUrl}" alt="">
        <div class="intruder-info">
          <p class="intruder-name">${intruder}</p>
          <p class="intruder-steamid">SteamID: ${steamid}</p>
        </div>
      </a>
    `);
    const intruderCard = intruderCol.querySelector(".fear-intruder-card");
    if (intruderCard) {
      intruderCard.addEventListener("click", (e) => { e.stopPropagation(); });
    }

    const kdCol = document.createElement("div");
    kdCol.className = "col-kd";
    kdCol.setAttribute("data-kd-steamid", steamid);
    setHTML(kdCol, '<p class="kd-text" style="color: rgba(255,255,255,0.4); font-size: 13px; text-align: center;">...</p>');
    renderKdInto(kdCol, steamid, false);

    const reasonsCol = document.createElement("div");
    reasonsCol.className = "col-reason";
    const uniqueReasons = [...new Set(reports.map((r) => r.reason))];
    setHTML(reasonsCol, `<p class="reason-text">${uniqueReasons.join(", ")}</p>`);

    const serverCol = document.createElement("div");
    serverCol.className = "col-server";
    const serverLabel = (r) => r.server_name || (r.server_ip ? (r.server_ip + (r.server_port ? ":" + r.server_port : "")) : null);
    const uniqueServers = [...new Set(reports.map(serverLabel).filter(Boolean))];
    const serversText = uniqueServers.length > 1 ? uniqueServers[0] + " +" + (uniqueServers.length - 1) : (uniqueServers[0] || "Unknown");
    setHTML(serverCol, `<p class="server-text">${serversText}</p>`);

    const actionsCol = document.createElement("div");
    actionsCol.className = "col-actions";

    const acceptAllBtn = document.createElement("button");
    acceptAllBtn.className = "default-button blue";
    setHTML(acceptAllBtn, '<span style="position:relative;z-index:2;">Принять</span>');
    acceptAllBtn.onclick = (e) => {
      e.stopPropagation();
      const freshGroup = state.groupedReports[steamid];
      if (freshGroup) showBatchProcessModal(freshGroup);
    };

    const detailsBtn = document.createElement("button");
    detailsBtn.className = "default-button black";
    setHTML(detailsBtn, '<span style="position:relative;z-index:2;">Подробнее</span>');
    detailsBtn.onclick = (e) => {
      e.stopPropagation();
      const freshGroup = state.groupedReports[steamid];
      if (freshGroup) showReportDetailsModal(freshGroup);
    };

    actionsCol.appendChild(acceptAllBtn);
    actionsCol.appendChild(detailsBtn);

    row.appendChild(dateCol);
    row.appendChild(intruderCol);
    row.appendChild(kdCol);
    row.appendChild(reasonsCol);
    row.appendChild(serverCol);
    row.appendChild(actionsCol);

    return row;
  }

  function renderCustomReportsInterface() {
    if (!isOnTicketsPage() || isOnMyTicketsPage()) return;
    if (!isOnOpenTicketsMode()) {
      removeCustomReportsInterface();
      return;
    }

    aliasNewSiteTicketsDom();

    let reportsList = document.querySelector(".fear-custom-reports-list");
    if (!reportsList) {
      reportsList = createCustomReportsInterface();
      if (!reportsList) return;
    }

    // Убедиться что оригинальный контейнер скрыт
    const originalContainer = document.querySelector(".leaders-list:not([data-fear-replaced])");
    if (originalContainer) {
      originalContainer.setAttribute("data-fear-replaced", "true");
      originalContainer.style.cssText = HIDDEN_CSS;
    }
    document.querySelectorAll(".empty-state, .empty-container, .container-not-found-content").forEach((el) => {
      if (!el.hasAttribute("data-fear-hidden")) hideSiteElement(el);
    });

    const groups = Object.values(state.groupedReports);

    if (groups.length === 0) {
      reportsList.__fearRenderSignature = "";
      setHTML(reportsList, `
        <div class="fear-custom-empty" style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 80px 20px; text-align: center; min-height: 300px;">
          <svg width="64" height="64" viewBox="0 0 21 21" fill="none" xmlns="http://www.w3.org/2000/svg" style="margin-bottom: 20px; opacity: 0.4;">
            <mask id="mask0_empty" maskUnits="userSpaceOnUse" x="0" y="0" width="21" height="21" style="mask-type: luminance;">
              <path d="M20.5 0.5H0.5V20.5H20.5V0.5Z" fill="white"></path>
            </mask>
            <g mask="url(#mask0_empty)">
              <path fill-rule="evenodd" clip-rule="evenodd" d="M5.35829 4.7537C5.49655 4.47702 5.70907 4.24428 5.97206 4.08151C6.23506 3.91873 6.53817 3.83235 6.84746 3.83203H14.1508C14.4604 3.83204 14.7638 3.91827 15.0271 4.08106C15.2905 4.24386 15.5032 4.47677 15.6416 4.7537L18.5683 10.6079C18.742 10.9545 18.8327 11.3368 18.8333 11.7245V16.332C18.8333 16.774 18.6577 17.1979 18.3451 17.5105C18.0325 17.8231 17.6086 17.9987 17.1666 17.9987H3.83329C3.39127 17.9987 2.96734 17.8231 2.65478 17.5105C2.34222 17.1979 2.16663 16.774 2.16663 16.332V11.7254C2.16678 11.3374 2.25723 10.9548 2.43079 10.6079L5.35829 4.7537ZM14.1508 5.4987H6.84829L3.93329 11.332H6.74996C7.08148 11.332 7.39943 11.4637 7.63384 11.6981C7.86826 11.9325 7.99996 12.2505 7.99996 12.582V13.4154C7.99996 13.5259 8.04386 13.6319 8.122 13.71C8.20013 13.7881 8.30612 13.832 8.41663 13.832H12.5833C12.6938 13.832 12.7998 13.7881 12.878 13.71C12.956 13.6319 13 13.5259 13 13.4154V12.582C13 12.2505 13.1316 11.9325 13.366 11.6981C13.6005 11.4637 13.9185 11.332 14.25 11.332H17.0666L14.1508 5.4987Z" fill="var(--fp-text2, #A5ACC7)"></path>
            </g>
          </svg>
          <p style="margin: 0 0 8px 0; font-size: 18px; font-weight: 600; color: var(--fp-text, rgba(255,255,255,0.9));">Нет активных тикетов</p>
          <p style="margin: 0; font-size: 14px; color: var(--fp-text2, rgba(255,255,255,0.5));">Новые репорты появятся здесь автоматически</p>
        </div>
      `);
      return;
    }

    groups.sort((a, b) => {
      const aCount = a.reports.length;
      const bCount = b.reports.length;
      if (aCount === bCount) {
        const aLatestTime = Math.max(...a.reports.map((r) => H.parseTimestamp(r.created_at).getTime()));
        const bLatestTime = Math.max(...b.reports.map((r) => H.parseTimestamp(r.created_at).getTime()));
        return bLatestTime - aLatestTime;
      }
      return bCount - aCount;
    });

    // Анти-мерцание: не пересобираем DOM при неизменном наборе тикетов
    const renderSignature = groups.map((g) => {
      const ids = g.reports.map((r) => r.id).sort().join("-");
      return (g.intruder && g.intruder.steamid ? g.intruder.steamid : "unknown") + ":" + ids;
    }).join("|");
    const existingReportRows = reportsList.querySelectorAll(".fear-custom-report-row");
    if (reportsList.__fearRenderSignature === renderSignature && existingReportRows.length > 0) {
      refreshAllKdCells();
      return;
    }
    reportsList.__fearRenderSignature = renderSignature;

    reportsList.querySelectorAll(".fear-custom-report-row, .fear-custom-empty").forEach((r) => r.remove());
    groups.forEach((group) => {
      reportsList.appendChild(createCustomReportRow(group));
    });

    startHistoryTimeUpdates();
  }

  // ---------- Модалки (общее) ----------

  function closeModal(modal) {
    if (!modal) return;
    modal.style.transition = "opacity 0.3s ease";
    modal.style.opacity = "0";
    const content = modal.querySelector(".fear-modal-content");
    if (content) {
      content.style.transition = "transform 0.3s ease, opacity 0.3s ease";
      content.style.transform = "scale(0.95)";
      content.style.opacity = "0";
    }
    setTimeout(() => {
      if (modal.parentNode) modal.remove();
    }, 300);
  }

  function styleModalButtons(container) {
    container.querySelectorAll(".default-button").forEach((button) => {
      const isBlue = button.classList.contains("blue");
      if (isBlue) {
        button.style.background = "var(--fp-accent, #4d70ef)";
        button.style.borderColor = "var(--fp-accent, #4d70ef)";
        button.style.color = "#fff";
      } else {
        button.style.background = "rgba(255, 255, 255, 0.1)";
        button.style.borderColor = "rgba(255, 255, 255, 0.2)";
        button.style.color = "rgba(255, 255, 255, 0.9)";
      }
    });
  }

  // ---------- Accept / Close ----------

  async function acceptReport(reportId, reportData, verdict = null, navigateAfter = false) {
    const body = verdict ? { result: verdict } : {};
    const affectedSteamId = reportData ? reportData.intruder_steamid : null;

    const response = await fetch(`https://fearproject.ru/api/reports/${reportId}/accept`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(error || `HTTP ${response.status}`);
    }

    const result = await response.json().catch(() => ({}));
    markReportClosedLocally(reportId);
    removeReportFromState(reportId);

    if (isOnAdminPage()) {
      if (affectedSteamId) {
        renderCustomReportsInterface();
      } else {
        fetchReports().then(() => renderCustomReportsInterface());
      }
    }

    if (navigateAfter) {
      setTimeout(() => {
        window.location.href = `https://fearproject.ru/admin/ticket/${reportId}`;
      }, 500);
    }

    return result;
  }

  async function closeReport(reportId, verdict, reportData = null) {
    if (!reportData) {
      reportData = state.reports.find((r) => r.id === reportId);
    }
    const affectedSteamId = reportData ? reportData.intruder_steamid : null;

    // Сначала принимаем тикет (409 «уже принят» терпим)
    try {
      await fetch(`https://fearproject.ru/api/reports/${reportId}/accept`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
    } catch (e) { /* продолжаем закрытие */ }

    // Закрываем с вердиктом
    let response = null;
    let alreadyDone = false;
    try {
      const r = await fetch(`https://fearproject.ru/api/reports/${reportId}/close`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ result: verdict })
      });
      if (r.ok) {
        response = r;
      } else {
        const errText = await r.text().catch(() => "");
        const lower = (errText || "").toLowerCase();
        if (r.status === 400 && lower.includes("закры")) alreadyDone = true;
        else if (r.status === 404) alreadyDone = true;
        else if (r.status === 409) alreadyDone = true;
        else throw new Error(errText || `HTTP ${r.status}`);
      }
    } catch (e) {
      if (!alreadyDone) throw e;
    }

    const result = response ? await response.json().catch(() => ({})) : { id: reportId, alreadyClosed: alreadyDone };

    markReportClosedLocally(reportId);

    const currentAdmin = {
      id: state.currentAdminSteamId || "self",
      name: state.currentAdminName || "Админ",
      avatar: state.currentAdminAvatar || DEFAULT_AVATAR,
      steamid: state.currentAdminSteamId || null
    };
    addToAcceptanceHistory(reportId, currentAdmin, reportData || (result && result.id ? result : { id: reportId }));

    removeReportFromState(reportId);

    if (isOnAdminPage()) {
      if (affectedSteamId) {
        renderCustomReportsInterface();
      } else {
        fetchReports().then(() => renderCustomReportsInterface());
      }
    }

    return result;
  }

  // ---------- Окно принятия тикетов (как на фото 3) ----------

  function playTicketCloseAnimation(sidebar, reportId) {
    return new Promise((resolve) => {
      try {
        const item = sidebar && sidebar.querySelector('.report-switcher-item[data-report-id="' + String(reportId) + '"]');
        if (!item) { resolve(); return; }
        if (item.classList.contains("fear-closing")) { resolve(); return; }

        const sweep = document.createElement("div");
        sweep.className = "fear-close-sweep";
        const check = document.createElement("div");
        check.className = "fear-close-check";
        setHTML(check, '<svg viewBox="0 0 24 24"><path d="M5 13l4 4L19 7"></path></svg>');

        item.appendChild(sweep);
        item.appendChild(check);
        item.classList.add("fear-closing");
        setTimeout(resolve, 1100);
      } catch (e) {
        resolve();
      }
    });
  }

  const adminRoleCache = new Map();
  async function fetchAdminRole(steamid) {
    if (!steamid || steamid === "0" || steamid === "—") return null;
    if (adminRoleCache.has(steamid)) return adminRoleCache.get(steamid);
    try {
      const resp = await fetch("https://fearproject.ru/api/profile/" + steamid, { credentials: "include" });
      if (resp && resp.ok) {
        const data = await resp.json();
        let role = null;
        if (data && data.admin_group) {
          if (typeof data.admin_group === "object") {
            role = data.admin_group.group_name || data.admin_group.name || null;
          } else if (typeof data.admin_group === "string") {
            role = data.admin_group;
          }
        }
        if (!role && data && data.admin) {
          if (typeof data.admin === "string") role = data.admin;
          else if (typeof data.admin === "object") role = data.admin.group_name || data.admin.name || "Админ";
        }
        if (role) {
          const lower = String(role).toLowerCase();
          if (lower.includes("премиум") || lower.includes("premium") || lower.includes("vip")) {
            role = null;
          }
        }
        const finalRole = role ? String(role).trim() : null;
        adminRoleCache.set(steamid, finalRole);
        return finalRole;
      }
    } catch (e) {}
    adminRoleCache.set(steamid, null);
    return null;
  }

  function showBatchProcessModal(group) {
    H.ensureBaseStyles();
    addTicketsStyles();
    const { intruder, reports } = group;
    const batchState = {
      currentReportIndex: 0,
      verdicts: reports.map(() => ({ type: null, text: "" })),
      intruderOnlineStatus: null,
      statusChecked: false
    };

    const modal = document.createElement("div");
    modal.className = "fear-modal-overlay";
    modal.style.cssText = "position: fixed; inset: 0; background: rgba(0,0,0,0.8); backdrop-filter: blur(4px); z-index: 100000; display: flex; align-items: center; justify-content: center; padding: 20px; opacity: 0; transition: opacity 0.3s ease;";

    const content = document.createElement("div");
    content.className = "fear-modal-content";
    const modalBg1 = getThemeColor("--fp-bg", "#0F1220");
    const modalBg2 = getThemeColor("--fp-surface", "#1A1D2E");
    content.style.cssText = `background: linear-gradient(135deg, ${modalBg1}, ${modalBg2}); border: 1px solid var(--fp-border, rgba(255,255,255,0.1)); border-radius: 20px; max-width: 1540px; width: 98%; max-height: 96vh; overflow: hidden; display: flex; flex-direction: row; transform: scale(0.9); opacity: 0; transition: transform 0.3s ease, opacity 0.3s ease;`;

    const reportChatCache = new Map();

    // Правая колонка — история чата
    const chatSidebar = document.createElement("div");
    chatSidebar.className = "batch-chat-sidebar";
    chatSidebar.style.cssText = `width: 380px; background: color-mix(in srgb, ${modalBg1} 60%, #000); border-left: 1px solid var(--fp-border, rgba(255,255,255,0.1)); padding: 20px; overflow: hidden; display: flex; flex-direction: column; flex-shrink: 0;`;
    setHTML(chatSidebar, `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.08);">
        <div>
          <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: #fff;">История чата</h3>
          <p class="batch-chat-subtitle" style="margin: 3px 0 0 0; font-size: 11px; color: rgba(255,255,255,0.5);">Загрузка...</p>
        </div>
        <button class="batch-chat-txt-btn" style="padding: 5px 12px; border-radius: 6px; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #fff; font-size: 11px; font-weight: 600; cursor: pointer; display: none; align-items: center; gap: 4px; transition: all 0.2s ease;">
          <span>.txt</span>
        </button>
      </div>
      <div class="batch-chat-logs" style="flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 4px;"></div>
    `);

    async function updateChatSidebar(report) {
      if (!report) return;
      const subtitle = chatSidebar.querySelector(".batch-chat-subtitle");
      if (subtitle) subtitle.textContent = "Тикет #" + report.id;

      const logsContainer = chatSidebar.querySelector(".batch-chat-logs");
      if (!logsContainer) return;
      const txtBtn = chatSidebar.querySelector(".batch-chat-txt-btn");

      const renderLogs = (logs) => {
        if (!logs || !logs.length) {
          setHTML(logsContainer, `
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 180px; color: rgba(255,255,255,0.4); font-size: 12px; text-align: center; padding: 20px;">
              <p style="margin: 0;">История чата отсутствует</p>
            </div>
          `);
          if (txtBtn) txtBtn.style.display = "none";
          return;
        }

        if (txtBtn) {
          txtBtn.style.display = "flex";
          txtBtn.onclick = () => {
            let textData = "=== ИСТОРИЯ ЧАТА ТИКЕТА #" + report.id + " ===\n";
            textData += "Нарушитель: " + report.intruder + " (" + report.intruder_steamid + ")\n";
            textData += "Отправитель: " + report.sender + " (" + report.sender_steamid + ")\n";
            textData += "Сервер: " + (report.server_name || "—") + "\n";
            textData += "Причина: " + (report.reason || "—") + "\n\n";
            textData += "--- СООБЩЕНИЯ ---\n";
            logs.forEach((msg) => {
              const timeVal = msg.created_at ?? msg.created ?? msg.date ?? msg.time ?? msg.timestamp;
              const timeStr = H.formatDate ? H.formatDate(timeVal) : (timeVal || "");
              textData += "[" + timeStr + "] " + (msg.player_name || report.intruder) + ": " + (msg.message || "") + "\n";
            });
            const blob = new Blob([textData], { type: "text/plain;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            const now = new Date();
            const pad = (n) => (n < 10 ? "0" : "") + n;
            const downloadDate = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`;
            const safeIntruder = (report.intruder || "Игрок").replace(/[\\/:*?"<>|]/g, "").trim() || "Игрок";
            a.download = `${safeIntruder}_${downloadDate}.txt`;
            a.click();
            URL.revokeObjectURL(a);
          };
        }

        const itemsHtml = logs.map((msg) => {
          const timeVal = msg.created_at ?? msg.created ?? msg.date ?? msg.time ?? msg.timestamp;
          const timeStr = H.formatDate ? H.formatDate(timeVal) : (timeVal || "");
          const avatar = msg.avatar || msg.player_avatar || report.intruder_avatar || DEFAULT_AVATAR;
          const name = (msg.player_name || report.intruder || "Игрок").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          const text = (msg.message || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          return `
            <div style="display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px;">
              <img src="${avatar}" style="width: 24px; height: 24px; border-radius: 6px; flex-shrink: 0; margin-top: 1px;" onerror="this.src='${DEFAULT_AVATAR}'">
              <div style="flex: 1; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 2px; gap: 6px;">
                  <span style="font-size: 12px; font-weight: 600; color: var(--fp-accent, #4d70ef); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${name}</span>
                  <span style="font-size: 10px; color: rgba(255,255,255,0.4); flex-shrink: 0;">${timeStr}</span>
                </div>
                <div style="font-size: 12px; color: rgba(255,255,255,0.9); line-height: 1.35; word-break: break-word;">${text}</div>
              </div>
            </div>
          `;
        }).join("");
        setHTML(logsContainer, itemsHtml);
      };

      if (reportChatCache.has(report.id)) {
        renderLogs(reportChatCache.get(report.id));
        return;
      }

      setHTML(logsContainer, `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 180px; color: rgba(255,255,255,0.4); font-size: 13px; gap: 8px;">
          <span class="fear-dot-loader"><span class="fear-dot"></span><span class="fear-dot"></span><span class="fear-dot"></span></span>
          <span>Загрузка чата...</span>
        </div>
      `);

      try {
        const resp = await fetch("https://fearproject.ru/api/reports/" + report.id, { credentials: "include" });
        if (resp && resp.ok) {
          const data = await resp.json();
          const logs = Array.isArray(data && data.chat_logs) ? data.chat_logs : [];
          reportChatCache.set(report.id, logs);
          renderLogs(logs);
        } else {
          setHTML(logsContainer, `
            <div style="text-align: center; padding: 30px 10px; color: rgba(255,255,255,0.4); font-size: 12px;">
              История чата отсутствует
            </div>
          `);
        }
      } catch (e) {
        setHTML(logsContainer, `
          <div style="text-align: center; padding: 30px 10px; color: rgba(255,255,255,0.4); font-size: 12px;">
            История чата отсутствует
          </div>
        `);
      }
    }

    checkIntruderOnlineStatus(intruder.steamid).then((serverInfo) => {
      batchState.intruderOnlineStatus = serverInfo;
      batchState.statusChecked = true;
      renderReportDetails();
    });

    // Левая колонка — переключатель репортов
    const sidebar = document.createElement("div");
    sidebar.className = "batch-sidebar";
    sidebar.style.cssText = `width: 300px; background: color-mix(in srgb, ${modalBg1} 60%, #000); border-right: 1px solid var(--fp-border, rgba(255,255,255,0.1)); padding: 24px; overflow-y: auto; flex-shrink: 0;`;
    setHTML(sidebar, `
      <div style="margin-bottom: 24px;">
        <h3 style="margin: 0 0 8px 0; font-size: 19px; font-weight: 700; color: #fff;">Репорты (${reports.length})</h3>
        <p style="margin: 0; font-size: 14px; color: rgba(255,255,255,0.6); font-weight: 500;">${intruder.name}</p>
      </div>
      <div class="report-list"></div>
    `);

    const mainContent = document.createElement("div");
    mainContent.className = "batch-main-content";
    mainContent.style.cssText = "flex: 1; padding: 16px 20px; overflow-y: auto; display: flex; flex-direction: column;";

    function renderReportList() {
      const reportList = sidebar.querySelector(".report-list");
      setHTML(reportList, "");

      reports.forEach((report, index) => {
        const item = document.createElement("div");
        item.className = "report-switcher-item";
        item.dataset.reportId = String(report.id);
        const isActive = index === batchState.currentReportIndex;
        const verdict = batchState.verdicts[index] || { type: null, text: "" };
        const hasVerdict = verdict.type !== null || verdict.text !== "";

        item.style.cssText = `
          padding: 14px;
          margin-bottom: 10px;
          background: ${isActive ? THEME_COLORS.primary : "rgba(255,255,255,0.03)"};
          border: 1px solid ${isActive ? THEME_COLORS.primaryBorder : "rgba(255,255,255,0.08)"};
          border-radius: 10px;
          cursor: pointer;
          transition: all 0.2s ease;
          position: relative;
        `;

        setHTML(item, `
          <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 8px;">
            <p style="margin: 0; font-weight: 600; font-size: 14px; color: #fff;">Тикет #${report.id}</p>
            ${hasVerdict ? '<span style="width: 10px; height: 10px; background: #48bb78; border-radius: 50%; flex-shrink: 0; box-shadow: 0 0 6px rgba(72, 187, 120, 0.5);"></span>' : ""}
          </div>
          <p style="margin: 0 0 6px 0; font-size: 12px; color: rgba(255,255,255,0.65); font-weight: 500;">Отправитель: ${report.sender}</p>
          <p style="margin: 0; font-size: 12px; color: rgba(255,255,255,0.5);">${report.server_name}</p>
        `);

        item.onclick = () => {
          batchState.currentReportIndex = index;
          renderReportList();
          renderReportDetails();
        };

        reportList.appendChild(item);
      });
    }

    function renderReportDetails() {
      const currentReport = reports[batchState.currentReportIndex];
      const currentVerdict = batchState.verdicts[batchState.currentReportIndex] || { type: null, text: "" };
      if (!batchState.verdicts[batchState.currentReportIndex]) {
        batchState.verdicts[batchState.currentReportIndex] = { type: null, text: "" };
      }

      const dateStr = H.parseTimestamp(currentReport.created_at).toLocaleString("ru-RU");

      const createProfileButtons = (steamId) => {
        let fearIcon = "https://fearproject.ru/favicon.ico";
        try {
          if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL) {
            fearIcon = chrome.runtime.getURL("icons/icon16.png");
          }
        } catch (e) { /* ignore */ }
        const colors = THEME_COLORS;
        return `
          <div style="display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap;">
            <a href="https://fearproject.ru/profile/${steamId}" target="_blank" class="fear-profile-link" style="padding: 6px 12px; border-radius: 6px; background: ${colors.primary}; border: 1px solid ${colors.primaryBorder}; display: inline-flex; align-items: center; gap: 6px; transition: all 0.2s ease; text-decoration: none; font-size: 11px; font-weight: 500; color: var(--fp-accent, #4d70ef); white-space: nowrap;" onmouseover="this.style.background='${colors.primaryHover}'; this.style.borderColor='${colors.primaryBorderHover}';" onmouseout="this.style.background='${colors.primary}'; this.style.borderColor='${colors.primaryBorder}';">
              <img src="${fearIcon}" alt="Fear" width="14" height="14" style="flex-shrink: 0;">
              <span>Профиль Fear</span>
            </a>
            <a href="https://steamcommunity.com/profiles/${steamId}" target="_blank" style="padding: 6px 12px; border-radius: 6px; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); display: inline-flex; align-items: center; gap: 6px; transition: all 0.2s ease; text-decoration: none; font-size: 11px; font-weight: 500; color: rgba(255,255,255,0.9); white-space: nowrap;" onmouseover="this.style.background='rgba(255,255,255,0.12)'; this.style.borderColor='rgba(255,255,255,0.25)';" onmouseout="this.style.background='rgba(255,255,255,0.08)'; this.style.borderColor='rgba(255,255,255,0.15)';">
              <img src="https://steamcommunity.com/favicon.ico" alt="Steam" width="14" height="14" style="flex-shrink: 0;">
              <span>Профиль Steam</span>
            </a>
          </div>
        `;
      };

      setHTML(mainContent, `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
          <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #fff;">Тикет #${currentReport.id}</h2>
          <button class="fear-modal-close" style="width: 36px; height: 36px; border-radius: 10px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.15); color: #fff; cursor: pointer; font-size: 20px; font-weight: 300; transition: all 0.2s ease;" onmouseover="this.style.background='rgba(255,71,87,0.2)'; this.style.borderColor='rgba(255,71,87,0.5)';" onmouseout="this.style.background='rgba(255,255,255,0.05)'; this.style.borderColor='rgba(255,255,255,0.15)';">×</button>
        </div>

        <div style="background: color-mix(in srgb, var(--fp-surface, rgba(255,255,255,0.03)) 55%, transparent); border: 1px solid var(--fp-border, rgba(255,255,255,0.08)); border-radius: 12px; padding: 14px; margin-bottom: 12px;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 12px;">
            <div>
              <p style="margin: 0 0 10px 0; font-size: 12px; color: rgba(255,255,255,0.5); font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Отправитель</p>
              <div style="display: flex; align-items: flex-start; gap: 10px;">
                <img src="${currentReport.sender_avatar || DEFAULT_AVATAR}" style="width: 44px; height: 44px; border-radius: 8px; border: 2px solid rgba(255,255,255,0.1); flex-shrink: 0;">
                <div style="flex: 1; min-width: 0;">
                  <p style="margin: 0 0 3px 0; font-size: 14px; font-weight: 600; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${currentReport.sender}<span class="batch-role-sender"></span></p>
                  <p style="margin: 0 0 6px 0; font-size: 10px; color: rgba(255,255,255,0.4); font-family: monospace;">${currentReport.sender_steamid}</p>
                  ${createProfileButtons(currentReport.sender_steamid)}
                </div>
              </div>
            </div>
            <div>
              <p style="margin: 0 0 10px 0; font-size: 12px; color: rgba(255,255,255,0.5); font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Нарушитель</p>
              <div style="display: flex; align-items: flex-start; gap: 10px;">
                <img src="${currentReport.intruder_avatar || DEFAULT_AVATAR}" style="width: 44px; height: 44px; border-radius: 8px; border: 2px solid rgba(255,255,255,0.1); flex-shrink: 0;">
                <div style="flex: 1; min-width: 0;">
                  <p style="margin: 0 0 3px 0; font-size: 14px; font-weight: 600; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${currentReport.intruder}<span class="batch-role-intruder"></span></p>
                  <p style="margin: 0 0 6px 0; font-size: 10px; color: rgba(255,255,255,0.4); font-family: monospace;">${currentReport.intruder_steamid}</p>
                  ${createProfileButtons(currentReport.intruder_steamid)}
                </div>
              </div>
            </div>
          </div>

          <div id="intruder-online-status" style="margin-top: 10px; padding: 10px 0; border-top: 1px solid rgba(255,255,255,0.05); border-bottom: 1px solid rgba(255,255,255,0.05);">
            ${!batchState.statusChecked ? '<p style="margin: 0; font-size: 11px; color: rgba(255,255,255,0.4);">Проверка статуса...</p>' : ""}
          </div>

          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin-top: 10px; margin-bottom: 12px;">
            <div>
              <p style="margin: 0 0 8px 0; font-size: 13px; color: rgba(255,255,255,0.5); font-weight: 500;">Сервер:</p>
              <p style="margin: 0 0 4px 0; font-size: 15px; font-weight: 500; color: #fff;">${currentReport.server_name}</p>
              <p style="margin: 0; font-size: 12px; color: rgba(255,255,255,0.5);">${currentReport.server_ip}:${currentReport.server_port || ""}</p>
            </div>
            <div>
              <p style="margin: 0 0 8px 0; font-size: 13px; color: rgba(255,255,255,0.5); font-weight: 500;">Дата создания:</p>
              <p style="margin: 0; font-size: 15px; font-weight: 500; color: #fff;">${dateStr}</p>
            </div>
          </div>

          <div>
            <p style="margin: 0 0 10px 0; font-size: 13px; color: rgba(255,255,255,0.5); font-weight: 500;">Причина тикета:</p>
            <p style="margin: 0; font-size: 15px; color: #fff; padding: 14px; background: rgba(255,255,255,0.05); border-radius: 10px; line-height: 1.5;">${currentReport.reason}</p>
          </div>
        </div>

        <div style="background: color-mix(in srgb, var(--fp-surface, rgba(255,255,255,0.03)) 55%, transparent); border: 1px solid var(--fp-border, rgba(255,255,255,0.08)); border-radius: 12px; padding: 14px; margin-bottom: 12px;">
          <p style="margin: 0 0 12px 0; font-size: 15px; font-weight: 600; color: #fff;">Выберите решение</p>

          <div class="verdict-options" style="margin-bottom: 12px;">
            <label style="display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; margin-bottom: 6px; cursor: pointer; transition: all 0.2s ease;">
              <input type="radio" name="verdict-${batchState.currentReportIndex}" value="Игрок был наказан" style="width: 18px; height: 18px; cursor: pointer; accent-color: var(--fp-accent, #4d70ef);">
              <span style="font-size: 13px; color: rgba(255,255,255,0.9); font-weight: 500;">Игрок был наказан</span>
            </label>
            <label style="display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; margin-bottom: 6px; cursor: pointer; transition: all 0.2s ease;">
              <input type="radio" name="verdict-${batchState.currentReportIndex}" value="Нарушение не подтверждено" style="width: 18px; height: 18px; cursor: pointer; accent-color: var(--fp-accent, #4d70ef);">
              <span style="font-size: 13px; color: rgba(255,255,255,0.9); font-weight: 500;">Нарушение не подтверждено</span>
            </label>
            <label style="display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; margin-bottom: 6px; cursor: pointer; transition: all 0.2s ease;">
              <input type="radio" name="verdict-${batchState.currentReportIndex}" value="Недостаточно доказательств" style="width: 18px; height: 18px; cursor: pointer; accent-color: var(--fp-accent, #4d70ef);">
              <span style="font-size: 13px; color: rgba(255,255,255,0.9); font-weight: 500;">Недостаточно доказательств</span>
            </label>
            <label style="display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; margin-bottom: 6px; cursor: pointer; transition: all 0.2s ease;">
              <input type="radio" name="verdict-${batchState.currentReportIndex}" value="Требуется дополнительная проверка" style="width: 18px; height: 18px; cursor: pointer; accent-color: var(--fp-accent, #4d70ef);">
              <span style="font-size: 13px; color: rgba(255,255,255,0.9); font-weight: 500;">Требуется дополнительная проверка</span>
            </label>
          </div>

          <div style="margin-bottom: 12px;">
            <p style="margin: 0 0 8px 0; font-size: 13px; color: rgba(255,255,255,0.7); font-weight: 500;">Вердикт</p>
            <textarea class="verdict-input" placeholder="Введите результат рассмотрения..." style="width: 100%; min-height: 70px; padding: 10px; background: color-mix(in srgb, var(--fp-surface2, rgba(40,43,56,0.8)) 80%, transparent); border: 1px solid var(--fp-border, rgba(255,255,255,0.15)); border-radius: 8px; color: var(--fp-text, #fff); font-size: 13px; font-family: inherit; resize: vertical; transition: all 0.2s ease; line-height: 1.4;" onfocus="this.style.borderColor='color-mix(in srgb, var(--fp-accent, #4d70ef) 50%, transparent)';" onblur="this.style.borderColor='var(--fp-border, rgba(255,255,255,0.15))';"></textarea>
          </div>

          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            <button class="apply-to-current-btn default-button blue" style="padding: 9px 18px; border-radius: 8px; font-size: 13px; font-weight: 600;">
              <p style="margin: 0;">Сохранить для текущего</p>
            </button>
            <button class="apply-to-all-btn default-button black" style="padding: 9px 18px; border-radius: 8px; font-size: 13px; font-weight: 600;">
              <p style="margin: 0;">Применить ко всем</p>
            </button>
          </div>
        </div>

        <div style="display: flex; gap: 12px; margin-top: auto; padding-top: 14px; border-top: 1px solid rgba(255,255,255,0.1);">
          <button class="accept-all-final-btn default-button blue" style="padding: 14px 32px; border-radius: 10px; font-size: 15px; font-weight: 700; flex: 2; min-width: 280px;">
            <p style="margin: 0;">Применить</p>
          </button>
          <button class="cancel-btn default-button black" style="padding: 14px 32px; border-radius: 10px; font-size: 15px; font-weight: 700; flex: 1; min-width: 140px;">
            <p style="margin: 0;">Отмена</p>
          </button>
        </div>
      `);

      mainContent.querySelector(".fear-modal-close").onclick = () => closeModal(modal);

      mainContent.querySelector(".apply-to-current-btn").onclick = () => {
        const selectedRadio = mainContent.querySelector(`input[name="verdict-${batchState.currentReportIndex}"]:checked`);
        const customText = mainContent.querySelector(".verdict-input").value.trim();

        batchState.verdicts[batchState.currentReportIndex] = {
          type: selectedRadio ? selectedRadio.value : null,
          text: customText
        };

        showToast("Вердикт сохранен для тикета #" + currentReport.id, "success");
        renderReportList();
      };

      mainContent.querySelector(".apply-to-all-btn").onclick = () => {
        const selectedRadio = mainContent.querySelector(`input[name="verdict-${batchState.currentReportIndex}"]:checked`);
        const customText = mainContent.querySelector(".verdict-input").value.trim();

        const verdict = {
          type: selectedRadio ? selectedRadio.value : null,
          text: customText
        };

        batchState.verdicts = batchState.verdicts.map(() => ({ ...verdict }));

        showToast("Вердикт применен ко всем тикетам", "success");
        renderReportList();
      };

      mainContent.querySelector(".accept-all-final-btn").onclick = async () => {
        const reportsWithVerdicts = [];
        for (let i = 0; i < reports.length; i++) {
          const verdict = batchState.verdicts[i];
          if (verdict.type || verdict.text) {
            reportsWithVerdicts.push({ report: reports[i], verdict, index: i });
          }
        }

        if (reportsWithVerdicts.length === 0) {
          showToast("Необходимо указать вердикт хотя бы для одного тикета", "error");
          return;
        }

        const btn = mainContent.querySelector(".accept-all-final-btn");
        btn.disabled = true;
        setHTML(btn, '<span class="fear-dot-loader"><span class="fear-dot"></span><span class="fear-dot"></span><span class="fear-dot"></span></span>');

        const results = [];
        for (const { report, verdict } of reportsWithVerdicts) {
          const verdictText = verdict.text || verdict.type || null;
          const animPromise = playTicketCloseAnimation(sidebar, report.id);
          try {
            await closeReport(report.id, verdictText, report);
            results.push({ success: true, reportId: report.id });
          } catch (error) {
            results.push({ success: false, reportId: report.id, error: error.message });
          }
          await animPromise;
        }

        const successCount = results.filter((r) => r.success).length;
        const totalReports = reports.length;
        const processedReports = reportsWithVerdicts.length;

        if (processedReports < totalReports) {
          showToast(`Принято ${successCount} из ${processedReports} тикетов (${totalReports - processedReports} пропущено)`, successCount === processedReports ? "success" : "warning");
        } else {
          showToast(`Принято ${successCount} из ${processedReports} тикетов`, successCount === processedReports ? "success" : "error");
        }

        fetchReports().then(() => renderCustomReportsInterface());
        closeModal(modal);
      };

      mainContent.querySelector(".cancel-btn").onclick = () => closeModal(modal);

      // Подставить сохранённый вердикт
      if (currentVerdict.type) {
        const radio = mainContent.querySelector(`input[value="${currentVerdict.type}"]`);
        if (radio) radio.checked = true;
      }
      if (currentVerdict.text) {
        mainContent.querySelector(".verdict-input").value = currentVerdict.text;
      }

      // Онлайн-статус нарушителя
      const statusContainer = mainContent.querySelector("#intruder-online-status");
      if (statusContainer && batchState.statusChecked) {
        if (batchState.intruderOnlineStatus) {
          const { serverName, serverIp, serverPort } = batchState.intruderOnlineStatus;
          const connectCommand = `connect ${serverIp}:${serverPort}`;
          const steamConnectUrl = `steam://connect/${serverIp}:${serverPort}`;
          const colors = THEME_COLORS;

          setHTML(statusContainer, `
            <div style="display: flex; gap: 12px; align-items: center;">
              <div style="display: flex; align-items: center; gap: 8px; flex: 1;">
                <div style="width: 8px; height: 8px; background: #48bb78; border-radius: 50%; box-shadow: 0 0 8px rgba(72, 187, 120, 0.5);"></div>
                <div>
                  <p style="margin: 0; font-size: 12px; color: #48bb78; font-weight: 600;">Онлайн</p>
                  <p style="margin: 0; font-size: 10px; color: rgba(255,255,255,0.5); margin-top: 2px;">${serverName}</p>
                </div>
              </div>
              <div style="display: flex; gap: 6px;">
                <button class="copy-connect-btn" style="padding: 6px 12px; background: ${colors.primary}; border: 1px solid ${colors.primaryBorder}; border-radius: 6px; color: rgba(77,112,239,1); font-size: 11px; font-weight: 500; cursor: pointer; transition: all 0.2s ease; display: flex; align-items: center; gap: 5px; white-space: nowrap;" onmouseover="this.style.background='${colors.primaryHover}';" onmouseout="this.style.background='${colors.primary}';" title="Копировать команду подключения">
                  <span>Копировать</span>
                </button>
                <a href="${steamConnectUrl}" style="padding: 6px 12px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; color: #fff; font-size: 11px; font-weight: 500; cursor: pointer; transition: all 0.2s ease; text-decoration: none; display: flex; align-items: center; gap: 5px; white-space: nowrap;" onmouseover="this.style.background='rgba(255,255,255,0.15)';" onmouseout="this.style.background='rgba(255,255,255,0.1)';" title="Подключиться через Steam">
                  <span>Подключиться</span>
                </a>
              </div>
            </div>
          `);

          const copyBtn = statusContainer.querySelector(".copy-connect-btn");
          if (copyBtn) {
            copyBtn.onclick = () => {
              navigator.clipboard.writeText(connectCommand).then(() => {
                setHTML(copyBtn, "<span>Скопировано!</span>");
                copyBtn.style.background = "rgba(72, 187, 120, 0.2)";
                copyBtn.style.borderColor = "rgba(72, 187, 120, 0.5)";
                copyBtn.style.color = "#48bb78";
                setTimeout(() => {
                  setHTML(copyBtn, "<span>Копировать</span>");
                  copyBtn.style.background = THEME_COLORS.primary;
                  copyBtn.style.borderColor = THEME_COLORS.primaryBorder;
                  copyBtn.style.color = "var(--fp-accent, #4d70ef)";
                }, 2000);
              }).catch(() => {
                showToast("Не удалось скопировать", "error");
              });
            };
          }
        } else {
          setHTML(statusContainer, `
            <div style="display: flex; align-items: center; gap: 8px;">
              <div style="width: 8px; height: 8px; background: rgba(255,255,255,0.2); border-radius: 50%;"></div>
              <p style="margin: 0; font-size: 12px; color: rgba(255,255,255,0.4); font-weight: 500;">Нарушитель офлайн</p>
            </div>
          `);
        }
      }

      if (currentReport) {
        fetchAdminRole(currentReport.sender_steamid).then((role) => {
          const el = mainContent.querySelector(".batch-role-sender");
          if (el && role) {
            el.textContent = " (" + role + ")";
            el.style.cssText = "color: #ff758f; font-size: 12px; font-weight: 700; margin-left: 6px;";
          }
        });
        fetchAdminRole(currentReport.intruder_steamid).then((role) => {
          const el = mainContent.querySelector(".batch-role-intruder");
          if (el && role) {
            el.textContent = " (" + role + ")";
            el.style.cssText = "color: #ff758f; font-size: 12px; font-weight: 700; margin-left: 6px;";
          }
        });
        updateChatSidebar(currentReport);
      }
    }

    renderReportList();
    renderReportDetails();

    content.appendChild(sidebar);
    content.appendChild(mainContent);
    content.appendChild(chatSidebar);
    modal.appendChild(content);

    modal.onclick = (e) => {
      if (e.target === modal) closeModal(modal);
    };

    document.body.appendChild(modal);
    styleModalButtons(modal);

    requestAnimationFrame(() => {
      modal.style.opacity = "1";
      content.style.transform = "scale(1)";
      content.style.opacity = "1";
    });
  }

  // ---------- Модалка «Подробнее» ----------

  function showReportDetailsModal(group, initialReportId = null) {
    H.ensureBaseStyles();
    addTicketsStyles();
    const reports = (group && group.reports && group.reports.length) ? group.reports : (group ? [group] : []);
    if (!reports.length) return;

    let activeReport = initialReportId ? (reports.find((r) => r.id === initialReportId) || reports[0]) : reports[0];

    const modal = document.createElement("div");
    modal.className = "fear-modal-overlay";
    modal.style.cssText = "position: fixed; inset: 0; background: rgba(0,0,0,0.75); backdrop-filter: blur(8px); z-index: 100000; display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity 0.25s ease;";

    const content = document.createElement("div");
    content.className = "fear-modal-content";
    const bg1 = getThemeColor("--fp-bg", "#0F1220");
    const bg2 = getThemeColor("--fp-surface", "#1A1D2E");
    content.style.cssText = "background: linear-gradient(135deg, " + bg1 + ", " + bg2 + "); border: 1px solid var(--fp-border, rgba(255,255,255,0.12)); border-radius: 18px; width: 94%; max-width: 980px; max-height: 88vh; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 24px 64px rgba(0,0,0,0.6); transform: scale(0.95); opacity: 0; transition: all 0.25s ease;";

    const header = document.createElement("div");
    header.style.cssText = "display: flex; justify-content: space-between; align-items: center; padding: 18px 24px; border-bottom: 1px solid var(--fp-border, rgba(255,255,255,0.08));";
    
    const titleWrap = document.createElement("div");
    titleWrap.style.cssText = "display: flex; align-items: center; gap: 10px;";
    
    const copyTicketBtn = document.createElement("button");
    copyTicketBtn.type = "button";
    copyTicketBtn.style.cssText = "background: none; border: none; padding: 0; cursor: pointer; color: var(--fp-accent, #4d70ef); display: flex; align-items: center;";
    copyTicketBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
    copyTicketBtn.title = "Скопировать номер тикета";
    copyTicketBtn.onclick = () => {
      navigator.clipboard.writeText(String(activeReport.id)).then(() => showToast("Номер тикета скопирован: #" + activeReport.id, "success"));
    };

    const titleEl = document.createElement("h2");
    titleEl.className = "fear-details-title";
    titleEl.style.cssText = "margin: 0; font-size: 19px; font-weight: 700; color: #fff; letter-spacing: 0.5px;";
    titleEl.textContent = "ТИКЕТ #" + activeReport.id;

    titleWrap.appendChild(copyTicketBtn);
    titleWrap.appendChild(titleEl);

    const closeBtn = document.createElement("button");
    closeBtn.className = "fear-modal-close";
    closeBtn.type = "button";
    closeBtn.style.cssText = "width: 32px; height: 32px; border-radius: 8px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); color: #fff; cursor: pointer; font-size: 16px; display: flex; align-items: center; justify-content: center;";
    closeBtn.textContent = "×";
    closeBtn.onclick = () => closeModal(modal);

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);
    content.appendChild(header);

    // Если в группе несколько репортов — панель вкладок для переключения
    let tabsBar = null;
    if (reports.length > 1) {
      tabsBar = document.createElement("div");
      tabsBar.style.cssText = "display: flex; gap: 8px; padding: 10px 24px; background: rgba(0,0,0,0.15); border-bottom: 1px solid rgba(255,255,255,0.06); overflow-x: auto;";
      reports.forEach((rep) => {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.className = "fear-details-tab" + (rep.id === activeReport.id ? " is-active" : "");
        tab.dataset.reportId = String(rep.id);
        tab.style.cssText = "padding: 6px 14px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; transition: all 0.2s ease; border: 1px solid " + (rep.id === activeReport.id ? "var(--fp-accent, #4d70ef)" : "rgba(255,255,255,0.1)") + "; background: " + (rep.id === activeReport.id ? "var(--fp-accent, #4d70ef)" : "rgba(255,255,255,0.05)") + "; color: #fff;";
        tab.textContent = "Тикет #" + rep.id;
        tab.onclick = () => {
          activeReport = rep;
          tabsBar.querySelectorAll(".fear-details-tab").forEach((t) => {
            const isActive = t.dataset.reportId === String(rep.id);
            t.style.background = isActive ? "var(--fp-accent, #4d70ef)" : "rgba(255,255,255,0.05)";
            t.style.borderColor = isActive ? "var(--fp-accent, #4d70ef)" : "rgba(255,255,255,0.1)";
          });
          titleEl.textContent = "ТИКЕТ #" + rep.id;
          renderDetailsBody();
        };
        tabsBar.appendChild(tab);
      });
      content.appendChild(tabsBar);
    }

    const bodyContainer = document.createElement("div");
    bodyContainer.style.cssText = "display: grid; grid-template-columns: 1.1fr 1fr; flex: 1; min-height: 0; overflow: hidden;";
    content.appendChild(bodyContainer);

    const leftCol = document.createElement("div");
    leftCol.style.cssText = "padding: 24px; overflow-y: auto; border-right: 1px solid var(--fp-border, rgba(255,255,255,0.08)); display: flex; flex-direction: column; gap: 14px;";

    const rightCol = document.createElement("div");
    rightCol.style.cssText = "padding: 24px; overflow: hidden; display: flex; flex-direction: column; background: rgba(0,0,0,0.15);";

    bodyContainer.appendChild(leftCol);
    bodyContainer.appendChild(rightCol);

    const detailsChatCache = new Map();

    function makeInfoRow(label, valueHtml, copyText = null) {
      const row = document.createElement("div");
      row.style.cssText = "display: flex; flex-direction: column; gap: 5px;";
      const lbl = document.createElement("div");
      lbl.style.cssText = "font-size: 12px; color: var(--fp-text2, #A5ACC7); font-weight: 500;";
      lbl.textContent = label;
      const valWrap = document.createElement("div");
      valWrap.style.cssText = "display: flex; align-items: center; justify-content: space-between; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 8px 12px;";
      
      const contentSpan = document.createElement("div");
      contentSpan.style.cssText = "display: flex; align-items: center; gap: 8px; color: #fff; font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis;";
      contentSpan.innerHTML = valueHtml;
      valWrap.appendChild(contentSpan);

      if (copyText) {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.style.cssText = "background: none; border: none; padding: 2px 4px; color: rgba(255,255,255,0.4); cursor: pointer; display: flex; align-items: center; transition: color 0.2s;";
        copyBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
        copyBtn.title = "Скопировать";
        copyBtn.onmouseover = () => { copyBtn.style.color = "#fff"; };
        copyBtn.onmouseout = () => { copyBtn.style.color = "rgba(255,255,255,0.4)"; };
        copyBtn.onclick = () => {
          navigator.clipboard.writeText(copyText).then(() => showToast("Скопировано: " + copyText, "success"));
        };
        valWrap.appendChild(copyBtn);
      }

      row.appendChild(lbl);
      row.appendChild(valWrap);
      return row;
    }

    async function renderDetailsBody() {
      const rep = activeReport;
      leftCol.innerHTML = "";

      const sAvatar = rep.sender_avatar || DEFAULT_AVATAR;
      const iAvatar = rep.intruder_avatar || (group.intruder && group.intruder.avatar) || DEFAULT_AVATAR;
      const sNick = rep.sender || "Неизвестно";
      const iNick = rep.intruder || (group.intruder && group.intruder.name) || "Неизвестно";
      const sSteamid = rep.sender_steamid || "—";
      const iSteamid = rep.intruder_steamid || (group.intruder && group.intruder.steamid) || "—";
      const srvName = rep.server_name || "Не указан";
      const srvIp = rep.server_ip ? (rep.server_ip + (rep.server_port ? ":" + rep.server_port : "")) : "—";
      const createdStr = H.formatDate ? H.formatDate(rep.created_at) : (rep.created_at || "—");
      const reasonText = rep.reason || "Не указана";

      // 1. Отправитель
      const senderHtml = '<img src="' + sAvatar + '" style="width:20px;height:20px;border-radius:50%;" onerror="this.src=\'' + DEFAULT_AVATAR + '\'">' +
        '<span>' + sNick + '</span>' +
        '<span class="details-role-sender" style="color:#ff758f;font-size:12px;font-weight:700;"></span>';
      leftCol.appendChild(makeInfoRow("Отправитель", senderHtml));

      // 2. Нарушитель
      const intruderHtml = '<img src="' + iAvatar + '" style="width:20px;height:20px;border-radius:50%;" onerror="this.src=\'' + DEFAULT_AVATAR + '\'">' +
        '<span>' + iNick + '</span>' +
        '<span class="details-role-intruder" style="color:#ff758f;font-size:12px;font-weight:700;"></span>';
      leftCol.appendChild(makeInfoRow("Нарушитель", intruderHtml));

      // 3. SteamID64 нарушителя
      leftCol.appendChild(makeInfoRow("SteamID64 нарушителя", '<span style="font-family:monospace;font-size:12px;">' + iSteamid + '</span>', iSteamid !== "—" ? iSteamid : null));

      // 4. SteamID64 отправителя
      leftCol.appendChild(makeInfoRow("SteamID64 отправителя", '<span style="font-family:monospace;font-size:12px;">' + sSteamid + '</span>', sSteamid !== "—" ? sSteamid : null));

      // 5. Название сервера
      leftCol.appendChild(makeInfoRow("Название сервера", '<span>' + srvName + '</span>'));

      // 6. IP Сервера
      leftCol.appendChild(makeInfoRow("IP Сервера", '<span style="font-family:monospace;font-size:12px;">' + srvIp + '</span>', srvIp !== "—" ? srvIp : null));

      // 7. Дата создания
      leftCol.appendChild(makeInfoRow("Дата создания", '<span>' + createdStr + '</span>'));

      // 8. Причина
      const reasonRow = document.createElement("div");
      reasonRow.style.cssText = "display: flex; flex-direction: column; gap: 5px;";
      reasonRow.innerHTML = '<div style="font-size:12px;color:var(--fp-text2,#A5ACC7);font-weight:500;">Причина тикета</div>' +
        '<div style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:10px 14px;color:#fff;font-size:13px;line-height:1.4;">' + reasonText + '</div>';
      leftCol.appendChild(reasonRow);

      // Загружаем роли администраторов
      fetchAdminRole(sSteamid).then((role) => {
        const el = leftCol.querySelector(".details-role-sender");
        if (el && role) el.textContent = " (" + role + ")";
      });
      fetchAdminRole(iSteamid).then((role) => {
        const el = leftCol.querySelector(".details-role-intruder");
        if (el && role) el.textContent = " (" + role + ")";
      });

      // Правая колонка — чат
      rightCol.innerHTML = "";
      const chatHeader = document.createElement("div");
      chatHeader.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.08);";
      chatHeader.innerHTML = '<h3 style="margin:0;font-size:15px;font-weight:700;color:#fff;letter-spacing:0.5px;">ИСТОРИЯ ЧАТА</h3>' +
        '<button class="details-chat-txt-btn" style="padding:5px 12px;border-radius:6px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#fff;font-size:11px;font-weight:600;cursor:pointer;display:none;align-items:center;gap:4px;transition:all 0.2s ease;">' +
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>' +
        '<span>.txt</span>' +
        '</button>';
      rightCol.appendChild(chatHeader);

      const logsBox = document.createElement("div");
      logsBox.style.cssText = "flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:4px;";
      rightCol.appendChild(logsBox);

      const txtBtn = chatHeader.querySelector(".details-chat-txt-btn");

      const renderLogs = (logs) => {
        if (!logs || !logs.length) {
          logsBox.innerHTML = '<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:180px;color:rgba(255,255,255,0.4);font-size:12px;text-align:center;padding:20px;"><p style="margin:0;">История чата отсутствует</p></div>';
          if (txtBtn) txtBtn.style.display = "none";
          return;
        }

        if (txtBtn) {
          txtBtn.style.display = "flex";
          txtBtn.onclick = () => {
            let textData = "=== ИСТОРИЯ ЧАТА ТИКЕТА #" + rep.id + " ===\n";
            textData += "Нарушитель: " + iNick + " (" + iSteamid + ")\n";
            textData += "Отправитель: " + sNick + " (" + sSteamid + ")\n";
            textData += "Сервер: " + srvName + " (" + srvIp + ")\n";
            textData += "Причина: " + reasonText + "\n";
            textData += "Дата создания: " + createdStr + "\n\n";
            textData += "--- СООБЩЕНИЯ ---\n";
            logs.forEach((msg) => {
              const timeVal = msg.created_at ?? msg.created ?? msg.date ?? msg.time ?? msg.timestamp;
              const timeStr = H.formatDate ? H.formatDate(timeVal) : (timeVal || "");
              textData += "[" + timeStr + "] " + (msg.player_name || iNick) + ": " + (msg.message || "") + "\n";
            });
            const blob = new Blob([textData], { type: "text/plain;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            const now = new Date();
            const pad = (n) => (n < 10 ? "0" : "") + n;
            const downloadDate = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear();
            const safeIntruder = (iNick || "Игрок").replace(/[\\/:*?"<>|]/g, "").trim() || "Игрок";
            a.download = safeIntruder + "_" + downloadDate + ".txt";
            a.click();
            URL.revokeObjectURL(a);
          };
        }

        const itemsHtml = logs.map((msg) => {
          const timeVal = msg.created_at ?? msg.created ?? msg.date ?? msg.time ?? msg.timestamp;
          const timeStr = H.formatDate ? H.formatDate(timeVal) : (timeVal || "");
          const avatar = msg.avatar || msg.player_avatar || iAvatar || DEFAULT_AVATAR;
          const name = (msg.player_name || iNick || "Игрок").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          const text = (msg.message || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          return '<div style="display:flex;gap:8px;align-items:flex-start;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;">' +
            '<img src="' + avatar + '" style="width:24px;height:24px;border-radius:6px;flex-shrink:0;margin-top:1px;" onerror="this.src=\'' + DEFAULT_AVATAR + '\'">' +
            '<div style="flex:1;min-width:0;">' +
            '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:2px;gap:6px;">' +
            '<span style="font-size:12px;font-weight:600;color:var(--fp-accent,#4d70ef);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + name + '</span>' +
            '<span style="font-size:10px;color:rgba(255,255,255,0.4);flex-shrink:0;">' + timeStr + '</span>' +
            '</div>' +
            '<div style="font-size:12px;color:rgba(255,255,255,0.9);line-height:1.35;word-break:break-word;">' + text + '</div>' +
            '</div>' +
            '</div>';
        }).join("");
        setHTML(logsBox, itemsHtml);
      };

      if (detailsChatCache.has(rep.id)) {
        renderLogs(detailsChatCache.get(rep.id));
        return;
      }

      setHTML(logsBox, '<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:180px;color:rgba(255,255,255,0.4);font-size:13px;gap:8px;"><span class="fear-dot-loader"><span class="fear-dot"></span><span class="fear-dot"></span><span class="fear-dot"></span></span><span>Загрузка чата...</span></div>');

      try {
        const resp = await fetch("https://fearproject.ru/api/reports/" + rep.id, { credentials: "include" });
        if (resp && resp.ok) {
          const data = await resp.json();
          const logs = Array.isArray(data && data.chat_logs) ? data.chat_logs : [];
          detailsChatCache.set(rep.id, logs);
          renderLogs(logs);
        } else {
          logsBox.innerHTML = '<div style="text-align:center;padding:30px 10px;color:rgba(255,255,255,0.4);font-size:12px;">История чата отсутствует</div>';
        }
      } catch (e) {
        logsBox.innerHTML = '<div style="text-align:center;padding:30px 10px;color:rgba(255,255,255,0.4);font-size:12px;">История чата отсутствует</div>';
      }
    }

    renderDetailsBody();

    modal.onclick = (e) => {
      if (e.target === modal) closeModal(modal);
    };

    modal.appendChild(content);
    document.body.appendChild(modal);

    requestAnimationFrame(() => {
      modal.style.opacity = "1";
      content.style.transform = "scale(1)";
      content.style.opacity = "1";
    });
  }

  // ---------- История принятия ----------

  function addToAcceptanceHistory(reportId, adminData, reportData) {
    const reportIdStr = String(reportId);
    const existingIndex = state.acceptanceHistory.findIndex((item) => String(item.reportId) === reportIdStr);

    let intruderData;
    if (reportData) {
      intruderData = {
        name: reportData.intruder,
        steamid: reportData.intruder_steamid,
        avatar: reportData.intruder_avatar || DEFAULT_AVATAR
      };
    } else {
      const report = state.reports.find((r) => r.id === reportId);
      if (report) {
        intruderData = {
          name: report.intruder,
          steamid: report.intruder_steamid,
          avatar: report.intruder_avatar || DEFAULT_AVATAR
        };
      }
    }

    const historyItem = {
      reportId,
      admin: adminData,
      intruder: intruderData || { name: "Unknown", steamid: "", avatar: DEFAULT_AVATAR },
      timestamp: Date.now(),
      formattedTime: new Date().toLocaleString("ru-RU")
    };

    if (existingIndex !== -1) {
      const existing = state.acceptanceHistory[existingIndex];
      if (adminData.id !== "unknown" && existing.admin.id === "unknown") {
        existing.admin = adminData;
      }
      if (!existing.intruder || existing.intruder.name === "Unknown") {
        existing.intruder = historyItem.intruder;
      }
    } else {
      state.acceptanceHistory.unshift(historyItem);
      if (state.acceptanceHistory.length > ACCEPTANCE_HISTORY_LIMIT) {
        state.acceptanceHistory = state.acceptanceHistory.slice(0, ACCEPTANCE_HISTORY_LIMIT);
      }
    }

    persistAcceptanceHistory();
    updateTicketHistoryUI();
  }

  function renderTicketHistory() {
    if (!isOnTicketsArea()) return;

    if (document.getElementById("fear-ticket-history")) {
      updateTicketHistoryUI();
      return;
    }

    const adminLeft = document.querySelector(".admin-left");
    if (!adminLeft) {
      if (!window.__fearCZHistoryRenderObserver) {
        window.__fearCZHistoryRenderObserver = new MutationObserver((mutations, obs) => {
          if (document.querySelector(".admin-left")) {
            obs.disconnect();
            window.__fearCZHistoryRenderObserver = null;
            renderTicketHistory();
          }
        });
        window.__fearCZHistoryRenderObserver.observe(document.body, { childList: true, subtree: true });
      }
      return;
    }

    if (window.__fearCZHistoryRenderObserver) {
      window.__fearCZHistoryRenderObserver.disconnect();
      window.__fearCZHistoryRenderObserver = null;
    }

    const historyContainer = document.createElement("div");
    historyContainer.id = "fear-ticket-history";
    setHTML(historyContainer, '<h3>История принятия</h3><div class="ticket-history-list"></div>');

    try {
      adminLeft.appendChild(historyContainer);
    } catch (e) {
      return;
    }

    updateTicketHistoryUI();
    loadAcceptanceHistory();
  }

  function updateTicketHistoryUI() {
    const listContainer = document.querySelector(".ticket-history-list");
    if (!listContainer) return;

    const history = state.acceptanceHistory;

    if (!history || history.length === 0) {
      setHTML(listContainer, '<p style="margin: 0; font-size: 12px; color: rgba(255,255,255,0.4); text-align: center; padding: 8px;">История пуста</p>');
      return;
    }

    setHTML(listContainer, "");
    history.slice(0, 20).forEach((item) => {
      listContainer.appendChild(createHistoryItem(item));
    });

    startHistoryTimeUpdates();
  }

  function createHistoryItem(item) {
    const historyItem = document.createElement("div");
    historyItem.setAttribute("data-report-id", item.reportId);
    historyItem.style.cssText = "display: flex; align-items: center; gap: 8px; padding: 8px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.05); border-radius: 6px; margin-bottom: 6px; transition: all 0.2s ease; position: relative;";
    historyItem.onmouseenter = function () { this.style.background = "rgba(255,255,255,0.04)"; };
    historyItem.onmouseleave = function () { this.style.background = "rgba(255,255,255,0.02)"; };

    const intruder = item.intruder || { name: "Unknown", avatar: DEFAULT_AVATAR };
    const adminData = item.admin || { name: "Unknown Admin", avatar: DEFAULT_AVATAR };
    const adminAvatar = adminData.avatar || DEFAULT_AVATAR;
    const adminName = adminData.name || `Admin #${adminData.id || "Unknown"}`;
    const timestamp = item.timestamp || Date.now();

    setHTML(historyItem, `
      <img src="${intruder.avatar}" alt="" style="width: 32px; height: 32px; border-radius: 8px; flex-shrink: 0; border: 2px solid rgba(255,255,255,0.1);">
      <div style="flex: 1; min-width: 0; padding-right: 45px;">
        <p style="margin: 0; font-size: 12px; font-weight: 500; color: rgba(255,255,255,0.9); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
          ${intruder.name}
        </p>
        <div style="display: flex; align-items: center; gap: 6px; margin-top: 4px;">
          <img src="${adminAvatar}" alt="" style="width: 16px; height: 16px; border-radius: 4px; flex-shrink: 0;">
          <p style="margin: 0; font-size: 10px; color: rgba(255,255,255,0.6); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
            ${adminName}
          </p>
        </div>
      </div>
      <div class="history-time-badge" data-timestamp="${timestamp}" style="position: absolute; top: 6px; right: 8px; font-size: 10px; color: rgba(255,255,255,0.4); font-weight: 500; background: rgba(0,0,0,0.2); padding: 2px 6px; border-radius: 4px;">
        ${H.formatTimeAgo(timestamp)}
      </div>
    `);

    return historyItem;
  }

  function updateHistoryTimes() {
    document.querySelectorAll(".history-time-badge").forEach((badge) => {
      const timestamp = parseInt(badge.getAttribute("data-timestamp"), 10);
      if (timestamp) badge.textContent = H.formatTimeAgo(timestamp);
    });
  }

  let historyTimeUpdateInterval = null;
  function startHistoryTimeUpdates() {
    if (historyTimeUpdateInterval) clearInterval(historyTimeUpdateInterval);
    historyTimeUpdateInterval = setInterval(updateHistoryTimes, 1000);
  }

  // ---------- Жизненный цикл ----------

  let __lastTicketsMode = null;
  let __lastPathname = location.pathname;

  function tick() {
    const pathChanged = location.pathname !== __lastPathname;
    if (pathChanged) {
      __lastPathname = location.pathname;
      __lastTicketsMode = null;
    }

    if (isOnTicketsArea()) {
      renderTicketHistory();
    }

    if (!isOnTicketsPage()) return;

    const mode = getTicketsMode();
    const modeChanged = mode !== __lastTicketsMode;
    __lastTicketsMode = mode;

    if (mode === "open") {
      // Рендерим, если интерфейса ещё нет, или при смене режима/страницы
      const hasCustom = !!document.querySelector(".fear-custom-reports-container");
      const hasSiteTable = !!document.querySelector(".data-table--tickets-open, .leaders-list");
      if (!hasCustom && hasSiteTable) {
        fetchReports().then(() => renderCustomReportsInterface());
      } else if (modeChanged || pathChanged) {
        renderCustomReportsInterface();
      }
    } else {
      // Вкладки «Закрытые»/«Все» — убираем кастомный интерфейс, сайт рисует свой
      if (modeChanged) removeCustomReportsInterface();
    }
  }

  function safeTick() {
    try { tick(); } catch (e) { /* не даём ошибке уйти в контекст страницы */ }
  }

  function init() {
    try {
      // Стили вставляем с небольшой задержкой, чтобы не пересекаться с
      // гидратацией React (Next.js может падать от ранних вставок в DOM)
      setTimeout(() => {
        try { H.ensureBaseStyles(); addTicketsStyles(); } catch (e) { /* ignore */ }
      }, 300);
      // Родной модуль используется только для своей истории принятия.
      // Список тикетов и его обработчики принадлежат перенесённому модулю.
      renderTicketHistory();
    } catch (e) { /* ignore */ }
  }

  window.FearCZTickets = {
    fetchReports,
    renderCustomReportsInterface,
    renderTicketHistory,
    showBatchProcessModal,
    showReportDetailsModal
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
