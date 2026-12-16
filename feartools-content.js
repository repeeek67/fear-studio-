// ============================================================
// FearProject History Button – улучшенная версия
// ============================================================

(() => {
  'use strict';

  // ---------- Конфигурация ----------
  const CONFIG = {
    API_BASE: 'https://api.fearproject.ru/punishments/search',
    PAGE_LIMIT: 50,
    DEBOUNCE_DELAY: 150,
    RETRY_COUNT: 2,
    RETRY_DELAY: 250,
    BUTTON_ID: 'fear-history-nav-item',
    ADMIN_HISTORY_BUTTON_ID: 'fear-admin-history-nav-item',
    BAN_BUTTON_ID: 'fear-ban-nav-item',
    MUTE_BUTTON_ID: 'fear-mute-nav-item',
    PUNISH_BUTTON_ID: 'fear-punish-nav-item',
    OVERLAY_ID: 'fear-history-overlay',
    PUNISH_OVERLAY_ID: 'fear-punish-overlay',
    STYLE_ID: 'fear-history-style',
    PUNISH_STYLE_ID: 'fear-punish-style',
    DETAIL_ID: 'fear-history-detail',
    DISCORD_CARD_ID: 'fear-discord-stat-card',
    NOTE_CARD_ID: 'fear-note-stat-card',
    NOTE_OVERLAY_ID: 'fear-note-overlay',
    NOTES_STORAGE_KEY: 'fearPlayerNotes',
    THEME_STORAGE_KEY: 'fearHistoryTheme',
    OBSERVER_DEBOUNCE: 16,
    PROFILE_API: 'https://fearproject.ru/api/profile',
    // Discord-карточку тянем сразу (раньше ждал 1.5с).
    DISCORD_FETCH_DELAY_MS: 0,

    // ⚠️ ТРЕБУЕТ ПРОВЕРКИ: у меня нет спецификации приватного API
    // FearProject для выдачи наказаний, поэтому эндпоинт/поля ниже —
    // разумное предположение по аналогии с CONFIG.API_BASE. Откройте
    // DevTools → Network, выдайте бан/мут через штатную админку сайта
    // и сверьте фактический URL, метод и тело запроса с этим блоком.
    // Реальный endpoint сайта (см. admin/punishments page):
    // POST /api/admin/punishments/ban
    // body: { steamid, reason, duration: minutes*60, punish_type: 0|1|2 }
    // punish_type: 0 = бан, 1 = мут, 2 = чат-мут
    CREATE_PUNISHMENT_ENDPOINT: 'https://fearproject.ru/api/admin/punishments/ban',
    CREATE_PUNISHMENT_METHOD: 'POST',
    // Снятие: DELETE /api/admin/punishments/{id} (как в админке сайта)
    REMOVE_PUNISHMENT_ENDPOINT: 'https://fearproject.ru/api/admin/punishments',

    // Кнопки «добавить время» к полю в минутах (как в админке сайта).
    DURATION_ADD_PRESETS: [
      { label: '+1 мин', minutes: 1 },
      { label: '+1 час', minutes: 60 },
      { label: '+1 день', minutes: 60 * 24 },
      { label: '+1 месяц', minutes: 60 * 24 * 30 },
      { label: '+60 дней', minutes: 60 * 24 * 60 },
    ],

    // Сколько страниц (по PAGE_LIMIT штук) максимум подгружаем с сервера,
    // чтобы посчитать полную, отфильтрованную по роли историю профиля.
    MAX_AGGREGATE_PAGES: 16,
    // Таймаут одного запроса через background (мс).
    FETCH_TIMEOUT: 10000,
    // Параллельность при догрузке остальных страниц (после первой).
    // Низкая — API легко отдаёт 429.
    AGGREGATE_CONCURRENCY: 1,
    // TTL in-memory кэша GET-ответов (мс). Поднят с 5 до 10 минут —
    // меньше повторных запросов ради одних и тех же данных.
    CACHE_TTL: 10 * 60 * 1000,
    // Debounce поиска в модалках.
    SEARCH_DEBOUNCE: 150,
  };

  // Возвращает кнопку «История» в шапку профиля (если её убрали
  // сторонние модули). Остальные панели FearHelper отключены.
  const restoreProfileHistoryButton = () => {
    if (!/^\/profile\/\d+/i.test(location.pathname || '')) return;
    if (document.getElementById('fear-history-nav-item')) return;
    if (typeof window.openHistoryPanel !== 'function') return;
    const match = (location.pathname || '').match(/^\/profile\/(\d+)/i);
    if (!match) return;
    const steamid = match[1];
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'fear-history-nav-item';
    button.className = 'fear-profile-nav-item';
    button.innerHTML = '<span aria-hidden="true">◷</span><span>История</span>';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      window.openHistoryPanel(steamid);
    });
    const nameBlock = document.querySelector('.profile-nameblock, .profile-namerow, .profile-ident');
    const anchor = nameBlock && (nameBlock.querySelector('.profile-iconbtn:last-of-type') || nameBlock.querySelector('.profile-name'));
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(button, anchor.nextSibling);
    else if (nameBlock) nameBlock.appendChild(button);
  };

  const removeFearHelperExtras = () => {
    [
      'fear-punish-nav-item',
      'fear-admin-history-nav-item',
      'fear-copy-steamid-btn',
      'fear-evasion-profile-card',
      'fear-evasion-admin-button',
      'fear-evasion-page',
      'fear-ticket-accept-rail'
    ].forEach((id) => document.getElementById(id)?.remove());
    document.querySelectorAll('.fear-action-btn-row').forEach((row) => {
      if (!row.querySelector('.fear-ticket-detail-btn')) row.remove();
    });
    restoreProfileHistoryButton();
  };

  // ---------- Исправление нечитаемого (чёрного) текста на тёмном UI сайта ----------
  // На странице банов/мутов и в модалке «Подробнее» часть текста приходит
  // с цветом #000 / text-black / text-gray-900 и плохо читается на тёмном фоне.
  const ensureSiteReadabilityStyles = () => {
    if (document.getElementById('fear-site-readability-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-site-readability-style';
    style.textContent = `
      /* Дефолтный баннер профиля не показываем (и удаляем из DOM в content.js) */
      .profile-banner:has(> img[src*="/assets/img/banners/default.webp"]) {
        display: none !important;
      }

      /* Чёрный / почти чёрный текст → светлый на тёмном фоне */
      [class*="modal"] [class*="text-black"],
      [class*="Modal"] [class*="text-black"],
      [class*="modal"] [class*="text-gray-9"],
      [class*="Modal"] [class*="text-gray-9"],
      [class*="modal"] [class*="text-zinc-9"],
      [class*="Modal"] [class*="text-zinc-9"],
      [class*="modal"] [class*="text-neutral-9"],
      [class*="Modal"] [class*="text-neutral-9"],
      [class*="modal"] [class*="text-slate-9"],
      [class*="Modal"] [class*="text-slate-9"],
      [class*="detail"] [class*="text-black"],
      [class*="Detail"] [class*="text-black"],
      [class*="info-modal"] [class*="text-black"],
      [class*="block-info"] [class*="text-black"] {
        color: #E8EAF0 !important;
      }

      /* Inline style color: black / #000 */
      [class*="modal"] [style*="color: black"],
      [class*="modal"] [style*="color:black"],
      [class*="modal"] [style*="color:#000"],
      [class*="modal"] [style*="color: #000"],
      [class*="Modal"] [style*="color: black"],
      [class*="Modal"] [style*="color:#000"],
      [class*="detail"] [style*="color: black"],
      [class*="detail"] [style*="color:#000"] {
        color: #E8EAF0 !important;
      }

      /* Подписи/лейблы в карточках подробностей наказания — делаем приглушёнными, но читаемыми */
      [class*="modal"] [class*="label"],
      [class*="modal"] [class*="title"]:not(h1):not(h2):not(h3),
      [class*="Modal"] [class*="label"],
      [class*="info"] [class*="label"] {
        color: #9AA3B8 !important;
      }

      /* Значения в деталях — явно светлые */
      [class*="modal"] [class*="value"],
      [class*="modal"] [class*="content"]:not(button),
      [class*="Modal"] [class*="value"],
      [class*="info"] [class*="content"] {
        color: #F0F1F5 !important;
      }

      /* Общий fallback: любой p/span внутри тёмных модалок без явного светлого цвета */
      .dark [class*="modal"] p,
      .dark [class*="Modal"] p,
      [data-theme="dark"] [class*="modal"] p,
      html.dark [class*="modal"] p {
        color: #E8EAF0 !important;
      }

      /* =========================================================
         Шапка сайта: единая «пилюля» для Играть / Магазин / …
         Раньше эти стили подключались только на тикетах —
         из‑за этого на главной навигация выглядела иначе.
         ========================================================= */
      .header-nav-buttons {
        display: inline-flex !important;
        align-items: center !important;
        gap: 4px !important;
        padding: 5px !important;
        border-radius: 20px !important;
        background: rgba(18, 20, 30, 0.74) !important;
        border: 1px solid rgba(255, 255, 255, 0.075) !important;
        box-sizing: border-box !important;
        box-shadow: 0 12px 32px rgba(0,0,0,.22), inset 0 1px 0 rgba(255,255,255,.035) !important;
        backdrop-filter: blur(18px) saturate(1.18) !important;
        -webkit-backdrop-filter: blur(18px) saturate(1.18) !important;
        overflow: visible !important;
        isolation: isolate;
      }
      .header-nav-button {
        position: relative !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 8px !important;
        height: 42px !important;
        border-radius: 13px !important;
        padding: 0 15px !important;
        font-weight: 560 !important;
        font-size: 13px !important;
        line-height: 1.2 !important;
        letter-spacing: -0.012em !important;
        color: #BFC5D2 !important;
        background: transparent !important;
        border: 1px solid transparent !important;
        box-shadow: none !important;
        transition: background .16s ease, color .16s ease, border-color .16s ease, transform .16s ease, box-shadow .16s ease !important;
        white-space: nowrap !important;
      }
      .header-nav-button:hover {
        color: #FFFFFF !important;
        background: rgba(255, 255, 255, 0.055) !important;
        border-color: rgba(255,255,255,.055) !important;
        transform: translateY(-1px);
      }
      .header-nav-button-active,
      .header-nav-button.header-nav-button-active,
      .header-nav-button[aria-current="page"] {
        color: #FFFFFF !important;
        background: rgba(255,255,255,.085) !important;
        border-color: rgba(255,255,255,.075) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,.045) !important;
      }
      .header-nav-button-active::after,
      .header-nav-button.header-nav-button-active::after,
      .header-nav-button[aria-current="page"]::after {
        content: "";
        position: absolute;
        left: 32%;
        right: 32%;
        bottom: 3px;
        height: 2px;
        border-radius: 999px;
        background: rgba(255,255,255,.68);
        box-shadow: 0 0 9px rgba(255,255,255,.22);
        pointer-events: none;
      }
      .header-nav-button [class*="sale" i],
      .header-nav-button [class*="discount" i],
      .header-nav-button [class*="badge" i] {
        border-radius: 999px !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 4px 10px rgba(0,0,0,.16) !important;
      }
    `;
    document.head.appendChild(style);
  };

  // Запускаем сразу — сайт может отрисовать модалку до нашего init
  try { ensureSiteReadabilityStyles(); } catch (_) {}

  // ---------- In-memory кэш (content script) ----------
  const memoryCache = new Map();

  const getCacheKey = (type, params) => `${type}:${typeof params === 'string' ? params : JSON.stringify(params)}`;

  const getCached = (type, params) => {
    const key = getCacheKey(type, params);
    const entry = memoryCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > (CONFIG.CACHE_TTL || 300000)) {
      memoryCache.delete(key);
      return null;
    }
    return entry.data;
  };

  const setCache = (type, params, data) => {
    memoryCache.set(getCacheKey(type, params), { data, timestamp: Date.now() });
  };

  const invalidateCache = (prefix) => {
    if (!prefix) {
      memoryCache.clear();
      return;
    }
    for (const key of memoryCache.keys()) {
      if (key.startsWith(prefix)) memoryCache.delete(key);
    }
  };

  // Кэш полной истории профиля: mode:steamid → { bans, mutes, ts }
  const identityHistoryStore = new Map();
  const getIdentityStoreKey = (mode, steamId) => `${mode}:${steamId}`;

  // Firefox: browser.* (и alias chrome.*). Chromium: chrome.*.
  if (typeof globalThis.chrome === 'undefined' && typeof globalThis.browser !== 'undefined') {
    globalThis.chrome = globalThis.browser;
  }
  const HAS_BACKGROUND = typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.sendMessage;
  const HAS_STORAGE = typeof chrome !== 'undefined' && !!chrome.storage && !!chrome.storage.local;

  // ---------- SVG-иконки (единый стиль UI, без эмодзи) ----------
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const makeSvgIcon = (paths, { size = 16, stroke = 'currentColor', fill = 'none', strokeWidth = 1.75 } = {}) => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', fill);
    svg.setAttribute('aria-hidden', 'true');
    svg.style.display = 'block';
    svg.style.flexShrink = '0';
    const list = Array.isArray(paths) ? paths : [paths];
    list.forEach((d) => {
      if (!d) return;
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      if (fill === 'none') {
        p.setAttribute('stroke', stroke);
        p.setAttribute('stroke-width', String(strokeWidth));
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-linejoin', 'round');
        p.setAttribute('fill', 'none');
      } else {
        p.setAttribute('fill', fill === 'currentColor' ? stroke : fill);
      }
      svg.appendChild(p);
    });
    return svg;
  };

  // Набор path'ов под тёмный UI сайта (stroke icons)
  const ICONS = {
    id: 'M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z',
    check: 'M5 13l4 4L19 7',
    download: ['M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1', 'M12 4v12m0 0l-4-4m4 4l4-4'],
    moon: 'M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z',
    sun: ['M12 3v2m0 14v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M3 12h2m14 0h2M4.93 19.07l1.41-1.41M16.66 7.34l1.41-1.41', 'M12 8a4 4 0 100 8 4 4 0 000-8z'],
    close: 'M6 6l12 12M18 6L6 18',
    ticket: ['M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2', 'M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4'],
    shield: 'M12 3l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3z',
  };

  const setBtnIcon = (btn, name, { size = 16, label = null } = {}) => {
    if (!btn) return btn;
    const paths = ICONS[name];
    if (!paths) return btn;
    btn.textContent = '';
    btn.innerHTML = '';
    const icon = makeSvgIcon(paths, { size });
    btn.appendChild(icon);
    if (label) {
      const span = document.createElement('span');
      span.textContent = label;
      span.style.marginLeft = '6px';
      btn.appendChild(span);
      btn.style.display = 'inline-flex';
      btn.style.alignItems = 'center';
    }
    return btn;
  };

  // ---------- Вспомогательные функции ----------
  // Только страница профиля /profile/{steamid}/... — не список админов,
  // не лидерборд, не другие разделы, где тоже встречаются ссылки на профили.
  const isProfilePage = () => /\/profile\/\d{5,}(?:\/|$)/.test(location.pathname);

  const getSteamIdFromUrl = () => {
    const match = location.pathname.match(/\/profile\/(\d{5,})(?:\/|$)/);
    return match ? match[1] : null;
  };

  // SteamID владельца открытого профиля. Без fallback на «первую ссылку
  // /profile/ на странице» — иначе кнопки всплывают в списке админов и т.п.
  const getCurrentUserId = () => {
    return getSteamIdFromUrl();
  };

  // Убрать наши кнопки/карточку, если ушли со страницы профиля (SPA).
  const cleanupProfileInjects = () => {
    const row = document.getElementById('fear-action-btn-row');
    if (row) row.remove();
    const btn = document.getElementById(CONFIG.BUTTON_ID);
    if (btn) btn.remove();
    const adminBtn = document.getElementById(CONFIG.ADMIN_HISTORY_BUTTON_ID);
    if (adminBtn) adminBtn.remove();
    const banBtn = document.getElementById(CONFIG.BAN_BUTTON_ID);
    if (banBtn) banBtn.remove();
    const muteBtn = document.getElementById(CONFIG.MUTE_BUTTON_ID);
    if (muteBtn) muteBtn.remove();
    const punishBtn = document.getElementById(CONFIG.PUNISH_BUTTON_ID);
    if (punishBtn) punishBtn.remove();
    const discord = document.getElementById(CONFIG.DISCORD_CARD_ID);
    if (discord) discord.remove();
    const steamCard = document.getElementById('fear-steamid-stat-card');
    if (steamCard) steamCard.remove();
    const copySteamBtn = document.getElementById('fear-copy-steamid-btn');
    if (copySteamBtn) copySteamBtn.remove();
    const activeBan = document.getElementById('fear-active-punish-wrap');
    if (activeBan) activeBan.remove();
    const premiumExpiry = document.getElementById('fear-premium-expiry');
    if (premiumExpiry) premiumExpiry.remove();
    const noteCard = document.getElementById(CONFIG.NOTE_CARD_ID);
    if (noteCard) noteCard.remove();
    const evasionCard = document.getElementById(EVASION_PROFILE_CARD_ID);
    if (evasionCard) evasionCard.remove();
    if (evasionProfileRefreshTimer) {
      clearInterval(evasionProfileRefreshTimer);
      evasionProfileRefreshTimer = null;
    }
    if (evasionAvatarObserver) {
      evasionAvatarObserver.disconnect();
      evasionAvatarObserver = null;
    }
    const noteOverlay = document.getElementById(CONFIG.NOTE_OVERLAY_ID);
    if (noteOverlay) noteOverlay.remove();
    try { document.body.classList.remove('fear-ap-active'); } catch (_) {}
    try { document.body.classList.remove('fear-premium-active'); } catch (_) {}
    activePunishFetchToken += 1; // отменить in-flight
    profileExtraFetchToken += 1;
  };

  // ---------- Активное наказание на профиле ----------
  const ACTIVE_PUNISH_WRAP_ID = 'fear-active-punish-wrap';
  const ACTIVE_PUNISH_STYLE_ID = 'fear-active-punish-style';
  let activePunishFetchToken = 0;
  let profileExtraFetchToken = 0;
  // Кэш: steamid → { ban, mute, ts }
  const activePunishCache = new Map();
  const ACTIVE_PUNISH_CACHE_TTL = 60 * 1000;
  // Кэш профиля (balance / created / trade)
  const profileExtraCache = new Map();
  const PROFILE_EXTRA_CACHE_TTL = 2 * 60 * 1000;

  const ensureActivePunishStyles = () => {
    if (document.getElementById(ACTIVE_PUNISH_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = ACTIVE_PUNISH_STYLE_ID;
    style.textContent = `
      /* Скрываем нативный бейдж бана сайта — показываем свой */
      body.fear-ap-active .profile-badges .badge--ban,
      body.fear-ap-active .profile-badges [class*="badge--ban"],
      body.fear-ap-active .profile-namerow .badge--ban,
      body.fear-ap-active .profile-header .badge.badge--ban {
        display: none !important;
      }
      #${ACTIVE_PUNISH_WRAP_ID} {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin: 0 0 6px 0;
        max-width: min(520px, 100%);
        animation: fear-ap-in .16s cubic-bezier(.2,.8,.2,1) both;
      }
      @keyframes fear-ap-in {
        from { opacity: 0; transform: translateY(-3px); }
        to   { opacity: 1; transform: translateY(0); }
      }
      /* Одна пилюля: иконка + тип/срок · причина · админ */
      .fear-ap-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 12px 5px 10px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.01em;
        line-height: 1.25;
        font-family: inherit;
        border: none;
        user-select: none;
        max-width: 100%;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        vertical-align: middle;
        box-shadow: 0 2px 8px rgba(0,0,0,.18), inset 0 1px 0 rgba(255,255,255,.12);
      }
      .fear-ap-badge-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: 15px;
        height: 15px;
        opacity: 0.95;
      }
      .fear-ap-badge-icon svg {
        width: 14px;
        height: 14px;
        display: block;
      }
      .fear-ap-badge--ban {
        color: #FFF;
        background: linear-gradient(135deg, #E85A5A 0%, #D44545 100%);
      }
      .fear-ap-badge--mute {
        color: #1A1408;
        background: linear-gradient(135deg, #F0C45A 0%, #E8B84A 100%);
      }
      .fear-ap-badge--chatmute {
        color: #FFF;
        background: linear-gradient(135deg, #6B7AE8 0%, #5B6AE8 100%);
      }
      .fear-ap-main {
        font-weight: 700;
        flex-shrink: 0;
      }
      .fear-ap-sep {
        opacity: 0.45;
        font-weight: 400;
        flex-shrink: 0;
        margin: 0 1px;
      }
      .fear-ap-reason {
        font-weight: 500;
        opacity: 0.92;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: min(160px, 28vw);
      }
      .fear-ap-admin-label {
        font-weight: 450;
        opacity: 0.75;
        flex-shrink: 0;
      }
      .fear-ap-admin {
        color: inherit;
        text-decoration: none;
        font-weight: 650;
        opacity: 0.95;
        flex-shrink: 0;
        transition: opacity .12s ease;
      }
      .fear-ap-admin:hover {
        opacity: 1;
        text-decoration: underline;
      }
      .fear-ap-admin--plain {
        font-weight: 600;
        opacity: 0.95;
        flex-shrink: 0;
      }
    `;
    document.head.appendChild(style);
  };

  const getPunishmentExpiresMs = (item) => {
    if (!item) return null;
    if (item.expires != null) {
      const n = Number(item.expires);
      if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
      if (n === 0) return null; // permanent
    }
    const created = Number(item.created);
    const len = Number(item.length ?? item.duration ?? item.time ?? 0);
    if (Number.isFinite(created) && created > 0 && Number.isFinite(len) && len > 0) {
      const cMs = created > 1e12 ? created : created * 1000;
      // length обычно в секундах
      return cMs + (len * 1000);
    }
    return null;
  };

  const formatExpiresLabel = (item) => {
    const ms = getPunishmentExpiresMs(item);
    if (!ms) return 'навсегда';
    try {
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return 'навсегда';
      const pad = (n) => String(n).padStart(2, '0');
      return `до ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
      return 'навсегда';
    }
  };

  const detectPunishKind = (item, fallback = 'ban') => {
    if (!item) return fallback;
    const t = item.punish_type != null ? Number(item.punish_type)
      : (item.type != null ? Number(item.type) : NaN);
    if (t === 0) return 'ban';
    if (t === 1) return 'mute';
    if (t === 2) return 'chatmute';
    // type в API поиска: 1 = bans, 2 = mutes
    return fallback;
  };

  const pickLatestActive = (items, identitySteamId) => {
    if (!Array.isArray(items) || !items.length) return null;
    const active = items.filter((p) => {
      if (String(p.steamid) !== String(identitySteamId)) return false;
      // status 1 = активен (как в истории)
      const st = Number(p.status);
      if (st === 2 || st === 3 || st === 4) return false;
      if (st === 1) {
        // доп. проверка expires
        const exp = getPunishmentExpiresMs(p);
        if (exp && exp < Date.now()) return false;
        return true;
      }
      // status отсутствует — проверяем expires / unpunish
      if (p.unpunish_admin || p.unpunish_admin_steamid || p.unpunished === true) return false;
      const exp = getPunishmentExpiresMs(p);
      if (exp && exp < Date.now()) return false;
      return st === 1 || st == null;
    });
    if (!active.length) return null;
    // Самое свежее по created
    active.sort((a, b) => Number(b.created || 0) - Number(a.created || 0));
    return active[0];
  };

  const hideNativeBanBadge = (on) => {
    try {
      document.body.classList.toggle('fear-ap-active', !!on);
    } catch (_) {}
  };

  const createActivePunishBlock = (ban, mute) => {
    ensureActivePunishStyles();
    const wrap = document.createElement('div');
    wrap.id = ACTIVE_PUNISH_WRAP_ID;

    // Иконки под тип (stroke, как в кнопках расширения)
    const ICONS = {
      ban: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M6.5 6.5l11 11"/></svg>`,
      mute: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
      chatmute: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="9" y1="10" x2="15" y2="10"/></svg>`,
    };

    const addEntry = (item, kind) => {
      if (!item) return;
      const labels = { ban: 'Бан', mute: 'Мут', chatmute: 'Чат-мут' };
      const label = labels[kind] || 'Наказание';
      const expires = formatExpiresLabel(item);
      const reason = String(item.reason || item.punish_reason || '').trim();
      const rawAdminName = String(item.admin || item.admin_name || item.admin_nick || '').trim();
      const adminName = /^[\d*.\-_]{1,4}$/.test(rawAdminName) ? '' : rawAdminName;
      const adminSid = item.admin_steamid != null ? String(item.admin_steamid) : '';
      const verb = kind === 'ban' ? 'Забанил' : (kind === 'chatmute' ? 'Замутил чат' : 'Замутил');

      // Одна пилюля: [icon] Тип срок · причина · Замутил: Admin
      const badge = document.createElement('div');
      badge.className = `fear-ap-badge fear-ap-badge--${kind}`;
      badge.dataset.kind = kind;

      const badgeIcon = document.createElement('span');
      badgeIcon.className = 'fear-ap-badge-icon';
      badgeIcon.innerHTML = ICONS[kind] || ICONS.ban;
      badge.appendChild(badgeIcon);

      const main = document.createElement('span');
      main.className = 'fear-ap-main';
      main.textContent = `${label} ${expires}`;
      badge.appendChild(main);

      if (reason) {
        const sep = document.createElement('span');
        sep.className = 'fear-ap-sep';
        sep.textContent = '·';
        badge.appendChild(sep);
        const r = document.createElement('span');
        r.className = 'fear-ap-reason';
        r.textContent = reason;
        badge.appendChild(r);
      }

      if (adminName) {
        const sep2 = document.createElement('span');
        sep2.className = 'fear-ap-sep';
        sep2.textContent = '·';
        badge.appendChild(sep2);
        const lbl = document.createElement('span');
        lbl.className = 'fear-ap-admin-label';
        lbl.textContent = `${verb}:`;
        badge.appendChild(lbl);
        if (adminSid && adminSid !== '0' && adminSid !== 'null') {
          const a = document.createElement('a');
          a.className = 'fear-ap-admin';
          a.href = `/profile/${adminSid}`;
          a.textContent = adminName;
          a.title = 'Профиль администратора';
          // клик по ссылке не должен «проглатываться» родительскими handlers
          a.addEventListener('click', (e) => e.stopPropagation());
          badge.appendChild(a);
        } else {
          const span = document.createElement('span');
          span.className = 'fear-ap-admin--plain';
          span.textContent = adminName;
          badge.appendChild(span);
        }
      }

      const tipParts = [`${label} ${expires}`];
      if (reason) tipParts.push(reason);
      if (adminName) tipParts.push(`${verb}: ${adminName}`);
      badge.title = tipParts.join(' · ');

      wrap.appendChild(badge);
    };

    if (ban) addEntry(ban, detectPunishKind(ban, 'ban'));
    if (mute) addEntry(mute, detectPunishKind(mute, 'mute'));

    if (!wrap.childElementCount) return null;
    return wrap;
  };

  const mountActivePunishBlock = (block) => {
    if (!block) return false;
    const existing = document.getElementById(ACTIVE_PUNISH_WRAP_ID);
    if (existing) existing.remove();

    const applyFlexFullWidth = (el, grand) => {
      if (!grand) return;
      const grandStyle = window.getComputedStyle(grand);
      if (grandStyle.display.includes('flex') && grandStyle.flexDirection !== 'column') {
        el.style.flexBasis = '100%';
        el.style.width = '100%';
        if (!grandStyle.flexWrap || grandStyle.flexWrap === 'nowrap') {
          grand.style.flexWrap = 'wrap';
        }
      }
    };

    // Ставим в .profile-badges / .profile-namerow рядом с нативными бейджами,
    // иначе — над ником.
    const badgesRow =
      document.querySelector('.profile-badges') ||
      document.querySelector('.profile-namerow') ||
      document.querySelector('.profile-nameblock');
    if (badgesRow && badgesRow.parentNode) {
      // Бейдж наказания — отдельной строкой над рядом бейджей/ника
      const parent = badgesRow.parentNode;
      applyFlexFullWidth(block, parent);
      parent.insertBefore(block, badgesRow);
      hideNativeBanBadge(true);
      return true;
    }

    const nameEl = findNameAnchor();
    if (nameEl) {
      let anchor = nameEl;
      const parent = nameEl.parentElement;
      if (parent) {
        const parentStyle = window.getComputedStyle(parent);
        if (parentStyle.display.includes('flex') || parentStyle.display === 'inline-flex') {
          anchor = parent;
        }
      }
      if (anchor.parentNode) {
        applyFlexFullWidth(block, anchor.parentElement);
        anchor.parentNode.insertBefore(block, anchor);
        hideNativeBanBadge(true);
        return true;
      }
    }

    const btnRow = document.getElementById('fear-action-btn-row');
    if (btnRow && btnRow.parentNode) {
      applyFlexFullWidth(block, btnRow.parentElement);
      btnRow.parentNode.insertBefore(block, btnRow);
      hideNativeBanBadge(true);
      return true;
    }

    const stats = document.querySelector('.profile-stats');
    if (stats && stats.parentNode) {
      stats.parentNode.insertBefore(block, stats);
      hideNativeBanBadge(true);
      return true;
    }
    return false;
  };

  // Быстрый бейдж из /profile (expires_at), без причины — чтобы не ждать punishments API
  const banFromProfilePayload = (data) => {
    if (!data || !data.ban || !data.ban.is_banned) return null;
    const exp = data.ban.expires_at;
    return {
      status: 1,
      punish_type: 0,
      type: 0,
      expires: exp != null ? Number(exp) : 0,
      created: null,
      duration: null,
      reason: '',
      admin: '',
      admin_steamid: '0',
      steamid: data.steamid,
    };
  };

  let activePunishInFlightSid = null;

  // sessionStorage: мгновенный показ при повторном заходе (сайт может чистить —
  // это только ускоритель; источник истины для заметок — chrome.storage).
  const PROFILE_SS_KEY = 'fear_profile_payload_v1';
  const PUNISH_SS_KEY = 'fear_active_punish_v1';
  const readSessionJson = (key) => {
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) { return null; }
  };
  const writeSessionJson = (key, val) => {
    try { sessionStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  };

  // ============================================================
  // ProfileStore — единый слой данных профиля
  // - один inflight-запрос на steamid (без дублей)
  // - memory + sessionStorage кэш
  // - consumers: премиум, active punish, discord (частично)
  // ============================================================
  const ProfileStore = (() => {
    const inflight = new Map(); // sid -> Promise<data|null>

    const networkFetch = async (sid) => {
      const urls = [
        `${location.origin}/api/profile/${encodeURIComponent(sid)}`,
        `https://fearproject.ru/api/profile/${encodeURIComponent(sid)}`,
        `https://api.fearproject.ru/profile/${encodeURIComponent(sid)}`,
      ];
      const tryOne = (url) => new Promise(async (resolve, reject) => {
        try {
          let data = null;
          if (HAS_BACKGROUND && typeof fetchViaBackground === 'function') {
            data = await fetchViaBackground(url, { useCache: true, cacheType: 'get', retries: 0, priority: true });
          } else {
            const resp = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
            if (resp.ok) data = await resp.json();
          }
          if (data) resolve(data);
          else reject(new Error('empty'));
        } catch (e) { reject(e); }
      });
      try {
        return await Promise.any(urls.map(tryOne));
      } catch (_) {
        return null;
      }
    };

    const put = (sid, data) => {
      if (!data) return;
      const ts = Date.now();
      profileExtraCache.set(sid, { data, ts });
      writeSessionJson(PROFILE_SS_KEY, { sid, data, ts });
    };

    const getCached = (sid) => {
      const mem = profileExtraCache.get(sid);
      if (mem && mem.data && (Date.now() - mem.ts) < PROFILE_EXTRA_CACHE_TTL) return mem.data;
      const ss = readSessionJson(PROFILE_SS_KEY);
      if (ss && ss.sid === sid && ss.data && (Date.now() - (ss.ts || 0)) < PROFILE_EXTRA_CACHE_TTL) {
        profileExtraCache.set(sid, { data: ss.data, ts: ss.ts || Date.now() });
        return ss.data;
      }
      return null;
    };

    const getProfile = (userId, { force = false } = {}) => {
      const sid = String(userId);
      if (!force) {
        const cached = getCached(sid);
        if (cached) return Promise.resolve(cached);
      }
      if (inflight.has(sid)) return inflight.get(sid);
      const p = (async () => {
        const data = await networkFetch(sid);
        if (data) put(sid, data);
        return data;
      })().finally(() => {
        inflight.delete(sid);
      });
      inflight.set(sid, p);
      return p;
    };

    const peek = (userId) => getCached(String(userId));

    return { getProfile, peek, put };
  })();

  // Обратная совместимость: старый API → ProfileStore
  const fetchProfilePayloadFast = (userId) => ProfileStore.getProfile(userId);

  // ============================================================
  // Заметки на игрока — ТОЛЬКО chrome.storage.local (хранилище
  // расширения). Не localStorage сайта: Brave / очистка cookies
  // fearproject.ru их не трогает. Пропадают только при удалении
  // расширения или «Сбросить данные расширения».
  // ============================================================
  const NotesStore = (() => {
    /** @type {Record<string, { text: string, updatedAt: number, name?: string }>} */
    let map = Object.create(null);
    let loaded = false;
    let loadPromise = null;
    const listeners = new Set();

    const emit = (sid) => {
      listeners.forEach((fn) => {
        try { fn(sid, map[sid] || null); } catch (_) {}
      });
    };

    const persist = () => {
      if (!HAS_STORAGE) return Promise.resolve();
      return new Promise((resolve) => {
        try {
          chrome.storage.local.set({ [CONFIG.NOTES_STORAGE_KEY]: map }, () => {
            void chrome.runtime.lastError;
            resolve();
          });
        } catch (_) { resolve(); }
      });
    };

    const ensureLoaded = () => {
      if (loaded) return Promise.resolve(map);
      if (loadPromise) return loadPromise;
      if (!HAS_STORAGE) {
        loaded = true;
        return Promise.resolve(map);
      }
      loadPromise = new Promise((resolve) => {
        try {
          chrome.storage.local.get([CONFIG.NOTES_STORAGE_KEY], (data) => {
            void chrome.runtime.lastError;
            const raw = data && data[CONFIG.NOTES_STORAGE_KEY];
            if (raw && typeof raw === 'object') {
              map = Object.create(null);
              Object.keys(raw).forEach((k) => {
                const v = raw[k];
                if (v && typeof v === 'object' && typeof v.text === 'string') {
                  map[k] = {
                    text: v.text,
                    updatedAt: Number(v.updatedAt) || 0,
                    name: v.name ? String(v.name) : undefined,
                  };
                } else if (typeof v === 'string') {
                  // legacy: plain string
                  map[k] = { text: v, updatedAt: Date.now() };
                }
              });
            }
            loaded = true;
            resolve(map);
          });
        } catch (_) {
          loaded = true;
          resolve(map);
        }
      });
      return loadPromise;
    };

    // Live-sync если заметку правят в другой вкладке
    if (HAS_STORAGE && chrome.storage && chrome.storage.onChanged) {
      try {
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area !== 'local' || !changes[CONFIG.NOTES_STORAGE_KEY]) return;
          const next = changes[CONFIG.NOTES_STORAGE_KEY].newValue;
          if (!next || typeof next !== 'object') return;
          map = Object.create(null);
          Object.keys(next).forEach((k) => {
            const v = next[k];
            if (v && typeof v === 'object' && typeof v.text === 'string') {
              map[k] = {
                text: v.text,
                updatedAt: Number(v.updatedAt) || 0,
                name: v.name ? String(v.name) : undefined,
              };
            }
          });
          loaded = true;
          emit('*');
        });
      } catch (_) {}
    }

    const get = async (steamid) => {
      await ensureLoaded();
      return map[String(steamid)] || null;
    };

    const getSync = (steamid) => map[String(steamid)] || null;

    const set = async (steamid, text, name) => {
      await ensureLoaded();
      const sid = String(steamid);
      const cleaned = String(text || '').trim();
      if (!cleaned) {
        delete map[sid];
      } else {
        map[sid] = {
          text: cleaned.slice(0, 4000),
          updatedAt: Date.now(),
          name: name ? String(name).slice(0, 64) : (map[sid] && map[sid].name),
        };
      }
      await persist();
      emit(sid);
      return map[sid] || null;
    };

    const remove = async (steamid) => set(steamid, '');

    const exportAll = async () => {
      await ensureLoaded();
      return JSON.stringify(map, null, 2);
    };

    const importAll = async (jsonStr, { merge = true } = {}) => {
      await ensureLoaded();
      let parsed;
      try { parsed = JSON.parse(jsonStr); } catch (_) { throw new Error('Невалидный JSON'); }
      if (!parsed || typeof parsed !== 'object') throw new Error('Ожидался объект');
      if (!merge) map = Object.create(null);
      Object.keys(parsed).forEach((k) => {
        const v = parsed[k];
        if (v && typeof v === 'object' && typeof v.text === 'string' && v.text.trim()) {
          map[String(k)] = {
            text: String(v.text).trim().slice(0, 4000),
            updatedAt: Number(v.updatedAt) || Date.now(),
            name: v.name ? String(v.name).slice(0, 64) : undefined,
          };
        } else if (typeof v === 'string' && v.trim()) {
          map[String(k)] = { text: v.trim().slice(0, 4000), updatedAt: Date.now() };
        }
      });
      await persist();
      emit('*');
    };

    const onChange = (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    };

    // progressive load
    ensureLoaded();

    return { ensureLoaded, get, getSync, set, remove, exportAll, importAll, onChange };
  })();

  // Prefetch как только известен steamid из URL (ещё до готовности DOM)
  const prefetchProfileIfNeeded = () => {
    if (!isProfilePage()) return;
    const userId = getCurrentUserId();
    if (!userId) return;
    if (ProfileStore.peek(userId)) return;
    ProfileStore.getProfile(userId).then((data) => {
      if (!data) return;
      try { renderProfileExtra(userId, data); } catch (_) {}
      try {
        const quickBan = banFromProfilePayload(data);
        if (quickBan && !document.getElementById(ACTIVE_PUNISH_WRAP_ID)) {
          const block = createActivePunishBlock(quickBan, null);
          if (block) {
            block.dataset.steamid = String(userId);
            block.dataset.enriched = '0';
            mountActivePunishBlock(block);
          }
        }
      } catch (_) {}
    }).catch(() => {});
  };

  const injectActivePunishment = () => {
    if (!isProfilePage()) {
      hideNativeBanBadge(false);
      return;
    }
    const userId = getCurrentUserId();
    if (!userId) return;

    ensureActivePunishStyles();

    const existing = document.getElementById(ACTIVE_PUNISH_WRAP_ID);
    if (activePunishInFlightSid === String(userId)) {
      if (existing) hideNativeBanBadge(true);
      return;
    }
    const cached = activePunishCache.get(String(userId));
    if (cached && (Date.now() - cached.ts) < ACTIVE_PUNISH_CACHE_TTL) {
      if (cached.ban || cached.mute) {
        if (!existing || existing.dataset.steamid !== String(userId) || existing.dataset.enriched !== '1') {
          const block = createActivePunishBlock(cached.ban, cached.mute);
          if (block) {
            block.dataset.steamid = String(userId);
            block.dataset.enriched = '1';
            mountActivePunishBlock(block);
          }
        } else {
          hideNativeBanBadge(true);
        }
      } else {
        if (existing) existing.remove();
        hideNativeBanBadge(false);
      }
      return;
    }

    const ssPunish = readSessionJson(PUNISH_SS_KEY);
    if (ssPunish && ssPunish.sid === String(userId) && (Date.now() - (ssPunish.ts || 0)) < ACTIVE_PUNISH_CACHE_TTL) {
      if (ssPunish.ban || ssPunish.mute) {
        if (!existing || existing.dataset.steamid !== String(userId)) {
          const block = createActivePunishBlock(ssPunish.ban, ssPunish.mute);
          if (block) {
            block.dataset.steamid = String(userId);
            block.dataset.enriched = ssPunish.enriched ? '1' : '0';
            mountActivePunishBlock(block);
          }
        } else {
          hideNativeBanBadge(true);
        }
      }
      if (ssPunish.enriched) {
        activePunishCache.set(String(userId), { ban: ssPunish.ban, mute: ssPunish.mute, ts: ssPunish.ts || Date.now() });
        return;
      }
    }

    if (existing && existing.dataset.steamid === String(userId) && existing.dataset.enriched === '1') {
      hideNativeBanBadge(true);
      return;
    }

    const token = ++activePunishFetchToken;
    activePunishInFlightSid = String(userId);
    (async () => {
      try {
        const profileP = ProfileStore.getProfile(userId).catch(() => null);
        const bansP = (async () => {
          try {
            const bansData = await fetchPunishments(userId, 1, 1, 1, { priority: true });
            return (bansData && bansData.punishments) || [];
          } catch (_) { return []; }
        })();
        const mutesP = (async () => {
          try {
            const mutesData = await fetchPunishments(userId, 1, 2, 1, { priority: true });
            return (mutesData && mutesData.punishments) || [];
          } catch (_) { return []; }
        })();

        profileP.then((pdata) => {
          if (token !== activePunishFetchToken) return;
          if (!pdata) return;
          try { renderProfileExtra(userId, pdata); } catch (_) {}
          const quickBan = banFromProfilePayload(pdata);
          if (quickBan && !document.getElementById(ACTIVE_PUNISH_WRAP_ID)) {
            const block = createActivePunishBlock(quickBan, null);
            if (block) {
              block.dataset.steamid = String(userId);
              block.dataset.enriched = '0';
              mountActivePunishBlock(block);
            }
          }
        }).catch(() => {});

        const [pdata, bans, mutes] = await Promise.all([profileP, bansP, mutesP]);

        if (token !== activePunishFetchToken) return;
        if (!isProfilePage() || getCurrentUserId() !== userId) return;

        if (pdata) {
          try { renderProfileExtra(userId, pdata); } catch (_) {}
        }

        const quickBan = pdata ? banFromProfilePayload(pdata) : null;
        const ban = pickLatestActive(bans, userId) || quickBan || null;
        const mute = pickLatestActive(mutes, userId);
        const ts = Date.now();
        activePunishCache.set(String(userId), { ban, mute, ts });
        writeSessionJson(PUNISH_SS_KEY, { sid: String(userId), ban, mute, ts, enriched: true });

        const old = document.getElementById(ACTIVE_PUNISH_WRAP_ID);
        if (!ban && !mute) {
          if (old) old.remove();
          hideNativeBanBadge(false);
          return;
        }
        const block = createActivePunishBlock(ban, mute);
        if (block) {
          block.dataset.steamid = String(userId);
          block.dataset.enriched = '1';
          mountActivePunishBlock(block);
        }
      } catch (err) {
        console.warn('[FearHistory] active punish:', err);
      } finally {
        if (activePunishInFlightSid === String(userId)) activePunishInFlightSid = null;
      }
    })();
  };

      // ---------- Премиум: срок в самом бейдже «ПРЕМИУМ» ----------
  const PREMIUM_EXPIRY_ID = 'fear-premium-expiry';

  const ensurePremiumExpiryStyles = () => {
    if (document.getElementById('fear-premium-expiry-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-premium-expiry-style';
    style.textContent = `
      /* Прячем нативный бейдж премиума — вместо него наш с датой */
      /* Прячем только типичные VIP/premium бейджи сайта */
      body.fear-premium-active .profile-badges .badge--vip,
      body.fear-premium-active .profile-badges .badge--premium,
      body.fear-premium-active .profile-badges [class*="badge--vip"],
      body.fear-premium-active .profile-badges [class*="badge--premium"],
      body.fear-premium-active .profile-namerow .badge--vip,
      body.fear-premium-active .profile-header .badge.badge--vip,
      body.fear-premium-active .profile-badges .badge.vip,
      body.fear-premium-active .profile-badges .vip-badge {
        display: none !important;
      }
      #${PREMIUM_EXPIRY_ID} {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 5px 12px 5px 10px;
        margin: 0 6px 0 0;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.02em;
        line-height: 1.25;
        color: #F0E8FF;
        background: linear-gradient(135deg, #6B5CE6 0%, #5B4FDB 55%, #7C6BF0 100%);
        box-shadow:
          0 2px 10px rgba(91, 79, 219, 0.35),
          inset 0 1px 0 rgba(255,255,255,.15);
        border: none;
        user-select: none;
        max-width: 100%;
        white-space: nowrap;
        animation: fear-ap-in .2s cubic-bezier(.2,.8,.2,1) both;
        vertical-align: middle;
      }
      #${PREMIUM_EXPIRY_ID} .fear-prem-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: 16px;
        height: 16px;
        opacity: 0.95;
      }
      #${PREMIUM_EXPIRY_ID} .fear-prem-icon svg {
        width: 14px;
        height: 14px;
        display: block;
      }
      #${PREMIUM_EXPIRY_ID} .fear-prem-label {
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        font-size: 11.5px;
      }
      #${PREMIUM_EXPIRY_ID} .fear-prem-sep {
        opacity: 0.45;
        font-weight: 400;
        margin: 0 1px;
      }
      #${PREMIUM_EXPIRY_ID} .fear-prem-date {
        font-weight: 550;
        opacity: 0.92;
        font-variant-numeric: tabular-nums;
      }
      #${PREMIUM_EXPIRY_ID} .fear-prem-clock {
        display: inline-flex;
        opacity: 0.75;
        margin-left: -2px;
      }
      #${PREMIUM_EXPIRY_ID} .fear-prem-clock svg {
        width: 12px;
        height: 12px;
        display: block;
      }
    `;
    document.head.appendChild(style);
  };

  const formatPremiumExpiry = (unixSeconds) => {
    const n = Number(unixSeconds);
    if (!Number.isFinite(n) || n <= 0) return null;
    const ms = n > 1e12 ? n : n * 1000;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    const pad = (x) => String(x).padStart(2, '0');
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
  };

  const ICON_PREMIUM = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 7.2H22l-6 4.8 2.3 7L12 16.8 5.7 21l2.3-7-6-4.8h7.6z"/></svg>`;
  const ICON_CLOCK_SM = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;

  const hideNativePremiumBadge = (on) => {
    try {
      document.body.classList.toggle('fear-premium-active', !!on);
    } catch (_) {}
    // Дополнительно: ищем нативный бейдж по тексту «ПРЕМИУМ» / «PREMIUM»
    try {
      const roots = [
        document.querySelector('.profile-badges'),
        document.querySelector('.profile-namerow'),
        document.querySelector('.profile-nameblock'),
        document.querySelector('.profile-header'),
      ].filter(Boolean);
      const re = /^(премиум|premium)$/i;
      for (const root of roots) {
        root.querySelectorAll('span, div, a, button, .badge').forEach((el) => {
          if (el.id === PREMIUM_EXPIRY_ID || el.closest('#' + PREMIUM_EXPIRY_ID)) return;
          const t = (el.textContent || '').trim();
          if (re.test(t) && el.childElementCount <= 1) {
            el.style.display = on ? 'none' : '';
            if (on) el.setAttribute('data-fear-hidden-premium', '1');
            else el.removeAttribute('data-fear-hidden-premium');
          }
        });
      }
    } catch (_) {}
  };

  const renderProfileExtra = (userId, data) => {
    if (!data || !isProfilePage() || getCurrentUserId() !== String(userId)) return;

    const old = document.getElementById(PREMIUM_EXPIRY_ID);
    if (old) old.remove();

    const priv = data.privilege;
    if (!priv || !priv.is_vip || !priv.expires_at) {
      hideNativePremiumBadge(false);
      return;
    }

    const dateStr = formatPremiumExpiry(priv.expires_at);
    if (!dateStr) {
      hideNativePremiumBadge(false);
      return;
    }

    ensurePremiumExpiryStyles();
    const line = document.createElement('div');
    line.id = PREMIUM_EXPIRY_ID;
    line.dataset.steamid = String(userId);
    line.title = `Премиум истекает ${dateStr}`;

    const icon = document.createElement('span');
    icon.className = 'fear-prem-icon';
    icon.innerHTML = ICON_PREMIUM;
    line.appendChild(icon);

    const label = document.createElement('span');
    label.className = 'fear-prem-label';
    label.textContent = 'Премиум';
    line.appendChild(label);

    const sep = document.createElement('span');
    sep.className = 'fear-prem-sep';
    sep.textContent = '·';
    line.appendChild(sep);

    const clock = document.createElement('span');
    clock.className = 'fear-prem-clock';
    clock.innerHTML = ICON_CLOCK_SM;
    line.appendChild(clock);

    const dateEl = document.createElement('span');
    dateEl.className = 'fear-prem-date';
    dateEl.textContent = dateStr;
    line.appendChild(dateEl);

    // Ставим рядом с другими бейджами / вместо нативного VIP
    const badgesRow =
      document.querySelector('.profile-badges') ||
      document.querySelector('.profile-namerow') ||
      document.querySelector('.profile-nameblock');

    if (badgesRow) {
      // Вставляем в начало ряда бейджей, чтобы стоял на месте «ПРЕМИУМ»
      if (badgesRow.firstChild) {
        badgesRow.insertBefore(line, badgesRow.firstChild);
      } else {
        badgesRow.appendChild(line);
      }
      hideNativePremiumBadge(true);
      return;
    }

    // Fallback: сразу под именем
    const nameEl = findNameAnchor();
    if (nameEl && nameEl.parentElement) {
      if (nameEl.nextSibling) {
        nameEl.parentElement.insertBefore(line, nameEl.nextSibling);
      } else {
        nameEl.parentElement.appendChild(line);
      }
      hideNativePremiumBadge(true);
    }
  };


  const injectProfileExtra = () => {
    if (!isProfilePage()) return;
    const userId = getCurrentUserId();
    if (!userId) return;

    const existing = document.getElementById(PREMIUM_EXPIRY_ID);
    if (existing && existing.dataset.steamid === String(userId)) return;

    const cached = profileExtraCache.get(String(userId));
    if (cached && (Date.now() - cached.ts) < PROFILE_EXTRA_CACHE_TTL && cached.data) {
      renderProfileExtra(userId, cached.data);
      return;
    }

    const token = ++profileExtraFetchToken;
    (async () => {
      try {
        const data = await fetchProfilePayloadFast(userId);
        if (token !== profileExtraFetchToken) return;
        if (!isProfilePage() || getCurrentUserId() !== userId) return;
        if (!data) return;
        renderProfileExtra(userId, data);
      } catch (err) {
        console.warn('[FearHistory] profile extra:', err);
      }
    })();
  };


  // ---------- Стили кнопок в духе UI FearProject ----------
  // Тёмные «пилюли» с мягкой обводкой, как нативные кнопки профиля.
  const ensureButtonStyles = () => {
    if (document.getElementById('fear-action-btn-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-action-btn-style';
    // Дизайн как у навигации сайта: Играть / Магазин / Лидеры / Баны / Правила
    style.textContent = `
      /* ===== Action buttons (restored size, native-matched) ===== */
      .fear-action-btn-row {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 2px;
        margin: 8px 0 6px;
        padding: 3px 4px;
        width: fit-content;
        max-width: 100%;
        background: rgba(22, 23, 34, 0.88);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 999px;
        box-sizing: border-box;
        box-shadow: 0 2px 12px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.04);
      }
      html[data-fear-theme="on"] .fear-action-btn-row {
        background: color-mix(in srgb, var(--fp-surface, #161722) 88%, transparent);
        border-color: var(--fp-border, rgba(255,255,255,0.08));
      }
      .fear-action-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        height: 36px;
        padding: 0 16px;
        border-radius: 999px;
        background: transparent;
        color: #C8CDD9;
        text-decoration: none;
        font-family: Onest, ui-sans-serif, system-ui, sans-serif;
        font-weight: 500;
        font-size: 13px;
        line-height: 1;
        letter-spacing: -0.01em;
        border: none;
        cursor: pointer;
        transition: background .15s ease, color .15s ease, transform .12s ease;
        box-shadow: none;
        white-space: nowrap;
        user-select: none;
      }
      .fear-action-btn:hover {
        background: rgba(255, 255, 255, 0.08);
        color: #fff;
      }
      html[data-fear-theme="on"] .fear-action-btn {
        color: var(--fp-muted, #C8CDD9);
      }
      html[data-fear-theme="on"] .fear-action-btn:hover {
        background: color-mix(in srgb, var(--fp-accent, #5865f2) 16%, transparent);
        color: var(--fp-text, #fff);
      }
      .fear-action-btn:active { transform: scale(0.98); }
      .fear-action-btn svg {
        flex-shrink: 0;
        width: 15px;
        height: 15px;
        opacity: 0.85;
        color: currentColor;
      }
      .fear-action-btn:hover svg { opacity: 1; }
      .fear-action-btn--ban:hover { color: #FCA5A5; background: rgba(246, 92, 92, 0.12); }
      .fear-action-btn--mute:hover { color: #FCD34D; background: rgba(242, 166, 90, 0.12); }
      .fear-action-btn--admin:hover { color: #86EFAC; background: rgba(34, 197, 94, 0.12); }
      .fear-action-btn--history:hover { color: #C7D2FE; background: rgba(88, 101, 242, 0.14); }

      /* ===== Profile stats — centered, larger type (design system) ===== */
      .profile-stats {
        display: grid !important;
        gap: 6px !important;
        align-items: stretch;
      }
      .profile-stats .profile-stat {
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 6px !important;
        min-height: 96px;
        padding: 14px 12px !important;
        box-sizing: border-box;
        border-radius: 16px !important;
        text-align: center !important;
        background: rgba(255, 255, 255, 0.05);
        transition: background .18s ease, border-color .18s ease, box-shadow .2s ease, transform .15s ease;
      }
      .profile-stats .profile-stat:hover {
        background: rgba(255, 255, 255, 0.075);
        transform: translateY(-1px);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
      }
      .profile-stats .profile-stat-label {
        font-family: Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-size: 13px !important;
        font-weight: 500 !important;
        line-height: 1.3 !important;
        letter-spacing: -0.01em !important;
        color: #A5ACC7 !important;
        margin: 0 !important;
        text-align: center !important;
        width: 100%;
      }
      .profile-stats .profile-stat-body {
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 3px !important;
        width: 100%;
        min-width: 0;
        text-align: center !important;
      }
      .profile-stats .profile-stat-value,
      .profile-stats .profile-kd-val,
      .profile-stats .fear-kd-stat .profile-stat-value,
      .profile-stats .fear-kd-stat .profile-kd,
      .profile-stats .fear-kd-stat .profile-kd-val,
      .profile-stats .fear-kd-stat .profile-stat-value > *:not(.fear-kd-icon):not(svg):not(img),
      .profile-stats .fear-kd-stat .profile-kd > *:not(.fear-kd-icon):not(svg):not(img):not([class*="kd-bars"]),
      .profile-stats .fear-kd-stat .fear-kd-wrap > *:not(.fear-kd-icon):not(svg):not(img):not([class*="kd-bars"]) {
        font-family: Bounded, Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-size: var(--fear-stat-fs, 1.25rem) !important;
        font-weight: 700 !important;
        line-height: 1.15 !important;
        letter-spacing: -0.02em !important;
        color: #fff !important;
        margin: 0 !important;
        text-align: center !important;
      }
      /* У/С — принудительно тот же кегль, что у остальных карточек (сайт часто даёт меньший) */
      .profile-stats .fear-kd-stat .profile-stat-value,
      .profile-stats .fear-kd-stat .profile-kd,
      .profile-stats .fear-kd-stat .profile-kd-val,
      .profile-stats .fear-kd-stat .profile-stat-value span:not(.fear-kd-icon),
      .profile-stats .fear-kd-stat .profile-kd span:not(.fear-kd-icon),
      .profile-stats .fear-kd-stat .profile-kd-val span {
        font-size: 1.25rem !important;
        font-weight: 700 !important;
        line-height: 1.15 !important;
      }
      .profile-stats .profile-stat-value {
        width: 100%;
      }
      .profile-stats .profile-stat-sub {
        font-family: Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-size: 12.5px !important;
        font-weight: 500 !important;
        line-height: 1.25 !important;
        letter-spacing: -0.01em !important;
        color: #A5ACC7 !important;
        margin: 0 !important;
        text-align: center !important;
        width: 100%;
      }
      /* KD — rank bars (иконка) + число в одной строке, без растягивания bars на 100% */
      .profile-stats .profile-kd {
        display: inline-flex !important;
        flex-direction: row !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 6px !important;
        width: auto !important;
        max-width: 100%;
        flex-wrap: nowrap;
      }
      .profile-stats .profile-kd-bars,
      .profile-stats [class*="kd-bars"] {
        display: inline-flex !important;
        flex-shrink: 0 !important;
        width: auto !important;
        max-width: none !important;
        order: 0 !important;
        justify-content: center !important;
        margin: 0 !important;
      }
      .profile-stats .profile-kd-val {
        font-family: Bounded, Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-size: 1.25rem !important;
        font-weight: 700 !important;
        letter-spacing: -0.02em !important;
        text-align: center !important;
        order: 0 !important;
        flex-shrink: 0;
        line-height: 1.15 !important;
      }
      /* SVG/иконка внутри KD — не сдвигает число */
      .profile-stats .profile-kd > svg,
      .profile-stats .profile-kd > img,
      .profile-stats .profile-stat-body > svg {
        flex-shrink: 0;
        margin: 0 !important;
      }
      .profile-stats .profile-stat-body {
        align-items: center !important;
        justify-content: center !important;
      }

      /* Discord / Note — одинаковая высота и ритм подписей */
      #fear-discord-stat-card,
      #fear-note-stat-card {
        min-width: 120px;
        min-height: 96px !important;
        cursor: pointer;
      }
      #fear-discord-stat-card .profile-stat-body,
      #fear-note-stat-card .profile-stat-body {
        flex: 1 1 auto;
        justify-content: center !important;
        min-height: 44px;
      }
      #fear-discord-stat-card .fear-discord-value-row,
      #fear-note-stat-card .fear-note-value-row {
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 6px !important;
        width: 100%;
        min-width: 0;
        min-height: 22px;
      }
      #fear-discord-stat-card .profile-stat-value,
      #fear-discord-stat-card .profile-stat-value--sm,
      #fear-note-stat-card .profile-stat-value,
      #fear-note-stat-card .profile-stat-value--sm {
        font-family: Bounded, Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-size: 16px !important;
        font-weight: 500 !important;
        line-height: 1.25 !important;
        width: auto !important;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #fear-discord-stat-card .profile-stat-sub,
      #fear-note-stat-card .profile-stat-sub {
        margin-top: 4px !important;
        margin-bottom: 0 !important;
        min-height: 16px;
        line-height: 1.2 !important;
        font-size: 12px !important;
      }
      #fear-discord-stat-card .fear-discord-icon {
        color: #7289da;
        flex-shrink: 0;
        filter: drop-shadow(0 0 6px rgba(88, 101, 242, 0.35));
      }
      #fear-note-stat-card .fear-note-icon {
        color: #F0C45A;
        flex-shrink: 0;
        filter: drop-shadow(0 0 6px rgba(240, 196, 90, 0.3));
      }
      #fear-note-stat-card.fear-note-empty .profile-stat-value,
      #fear-note-stat-card.fear-note-empty .profile-stat-value--sm {
        color: #A5ACC7 !important;
        font-family: Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-size: 14px !important;
      }

      /* Identity */
      .profile-ident {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0;
        min-width: 0;
      }
      .profile-badges {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 0 0 6px;
      }
      .profile-namerow {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }
      .profile-name {
        margin: 0;
        line-height: 1.2;
        letter-spacing: -0.02em;
      }
      .profile-activity {
        margin: 4px 0 0 !important;
        font-family: Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-size: 13px !important;
        font-weight: 500 !important;
        line-height: 1.35 !important;
        letter-spacing: -0.01em !important;
        color: #A5ACC7 !important;
        opacity: 1 !important;
      }

      /* Tabs — всегда native underline (даже без кастомной темы) */
      .profile-tabs {
        display: flex;
        align-items: stretch;
        gap: 0;
        border-bottom: 1px solid rgba(255,255,255,0.08);
      }
      .profile-tab {
        background: transparent !important;
        border-radius: 0 !important;
        border-bottom: 2px solid transparent !important;
        margin-bottom: -1px !important;
        padding: 14px 18px !important;
        font-size: 15px !important;
        font-weight: 500 !important;
        letter-spacing: -0.01em;
        box-shadow: none !important;
      }
      .profile-tab--active,
      .profile-tab.active {
        background: transparent !important;
        border-bottom-color: #4d70ef !important;
        box-shadow: none !important;
      }

      /* Inventory title */
      .profile-box-container-inv-settings-list-item-group-public {
        font-family: Bounded, Onest, ui-sans-serif, system-ui, sans-serif !important;
        letter-spacing: -0.02em !important;
      }

      /* Category headers: «Ножи», «Перчатки», … */
      .fear-inv-category {
        display: flex !important;
        align-items: center !important;
        gap: 10px !important;
        margin: 18px 0 10px !important;
        padding: 0 4px 0 4px !important;
        font-family: Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-size: 15px !important;
        font-weight: 600 !important;
        letter-spacing: -0.01em !important;
        color: #E8EAF0 !important;
        line-height: 1.3 !important;
        width: 100%;
        box-sizing: border-box;
      }
      .fear-inv-category::before {
        content: "";
        display: inline-block;
        width: 3px;
        height: 14px;
        border-radius: 2px;
        background: linear-gradient(180deg, #6d7cff, #4d70ef);
        flex-shrink: 0;
      }
      .fear-inv-category::after {
        content: "";
        flex: 1 1 auto;
        height: 1px;
        background: linear-gradient(90deg, rgba(255,255,255,0.1), transparent);
        margin-left: 4px;
      }

      /* Skin cards */
      .skin-chose {
        padding-bottom: 10px !important;
        box-sizing: border-box;
      }
      .skin-data {
        padding: 6px 8px 4px !important;
        text-align: center !important;
      }
      .skin-name {
        text-align: center !important;
        font-family: Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-weight: 500 !important;
        font-size: 14px !important;
        letter-spacing: -0.01em !important;
        padding: 2px 4px 0 !important;
        margin: 0 !important;
      }
      .skin-weapon {
        text-align: center !important;
        font-family: Onest, ui-sans-serif, system-ui, sans-serif !important;
        font-weight: 500 !important;
        font-size: 13px !important;
        color: #909090 !important;
        letter-spacing: -0.01em !important;
        padding: 0 4px 2px !important;
        margin: 0 !important;
      }

      /* Toolbar / filter bar under tabs — align with card grid */
      .profile-box-container-inv,
      .profile-box-container-inv-settings-item-wp,
      .profile-box-container-inv-settings-list-item-wp {
        box-sizing: border-box;
      }

      /* Единый стиль для «Подробнее» и прочих action-кнопок расширения */
      .fear-ticket-detail-btn,
      .fear-nav-pill-btn {
        display: inline-flex !important;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 8px 14px !important;
        border-radius: 999px !important;
        border: none !important;
        background: rgba(22, 23, 34, 0.92) !important;
        color: #C8CDD9 !important;
        font-weight: 500 !important;
        font-size: 13px !important;
        font-family: inherit !important;
        cursor: pointer;
        line-height: 1.2;
        white-space: nowrap;
        transition: background .15s ease, color .15s ease, transform .12s ease;
        box-shadow: none !important;
      }
      .fear-ticket-detail-btn:hover,
      .fear-nav-pill-btn:hover {
        background: rgba(88, 101, 242, 0.22) !important;
        color: #fff !important;
      }
      .fear-ticket-detail-btn:active,
      .fear-nav-pill-btn:active { transform: scale(0.98); }
      .fear-ticket-detail-btn:disabled {
        opacity: 0.55;
        cursor: default;
        transform: none;
      }
    `;
    document.head.appendChild(style);
  };

  // ---------- Создание кнопок (общая фабрика) ----------
  // Иконки — stroke-based, как на сайте; без ярких градиентов.
  const createActionButton = ({ id, href, label, iconSvg, variant = 'history' }) => {
    ensureButtonStyles();

    const a = document.createElement('a');
    a.className = `profile-nav-item fear-action-btn fear-action-btn--${variant}`;
    a.id = id;
    if (href) a.href = href;
    a.setAttribute('role', 'button');
    // Без href ссылка не попадает в tab-order сама по себе —
    // делаем такие кнопки фокусируемыми и отвечающими на Enter/Space.
    if (!href) a.tabIndex = 0;

    const iconWrap = document.createElement('span');
    iconWrap.style.cssText = 'display:inline-flex;align-items:center;line-height:0;';
    iconWrap.innerHTML = iconSvg;

    const labelEl = document.createElement('span');
    labelEl.textContent = label;

    a.appendChild(iconWrap);
    a.appendChild(labelEl);

    // Клик обрабатывается делегированным слушателем в init().
    return a;
  };

  // Иконки в стиле сайта (stroke, 18×18)
  const ICON_HISTORY = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;

  const ICON_BAN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M6.5 6.5l11 11"/></svg>`;

  const ICON_MUTE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a4 4 0 0 1 0 7"/><path d="M18 6a7 7 0 0 1 0 12"/></svg>`;

  const ICON_ADMIN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>`;

  const createHistoryButton = (href) => createActionButton({
    id: CONFIG.BUTTON_ID,
    href,
    label: 'История',
    iconSvg: ICON_HISTORY,
    variant: 'history',
  });

  const createAdminHistoryButton = () => createActionButton({
    id: CONFIG.ADMIN_HISTORY_BUTTON_ID,
    label: 'История админа',
    iconSvg: ICON_ADMIN,
    variant: 'admin',
  });

  const createPunishButton = () => createActionButton({
    id: CONFIG.PUNISH_BUTTON_ID,
    label: 'Выдать наказание',
    iconSvg: ICON_BAN,
    variant: 'ban',
  });

  const ICON_COPY = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;

  const COPY_STEAM_BTN_ID = 'fear-copy-steamid-btn';

  const createCopySteamIdButton = () => {
    const btn = createActionButton({
      id: COPY_STEAM_BTN_ID,
      label: 'Копировать SteamID',
      iconSvg: ICON_COPY,
      variant: 'history',
    });
    btn.title = 'Скопировать SteamID64 в буфер';
    btn.href = '#';
    return btn;
  };

  // Best-effort определение SteamID залогиненного пользователя (не
  // владельца просматриваемого профиля), чтобы не показывать "Забанить"
  // /"Замутить" самому себе. Ищем ссылку на профиль именно в шапке/навбаре
  // сайта, а не в контенте страницы. Если сайт использует другую разметку,
  // просто ничего не найдётся и кнопки будут показаны всем — сервер в
  // любом случае обязан сам проверять права на выдачу наказаний.
  const getLoggedInUserId = () => {
    const headerLink = document.querySelector(
      'header a[href^="/profile/"], .navbar a[href^="/profile/"], .topbar a[href^="/profile/"], #user-menu a[href^="/profile/"], .user-dropdown a[href^="/profile/"]'
    );
    if (!headerLink) return null;
    const match = headerLink.href.match(/\/profile\/(\d{5,})/);
    return match ? match[1] : null;
  };

  // \b в JS не работает с кириллицей — нормализуем и матчим без word-boundary
  const normalizeRoleText = (t) =>
    String(t || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\u00a0/g, ' ')
      .replace(/[.,]/g, '.')
      .replace(/\s+/g, ' ')
      .trim();

  const isStaffRoleText = (raw) => {
    const t = normalizeRoleText(raw);
    if (!t || t.length > 48) return false;
    if (
      t === 'админ' || t === 'админ+' || t === 'admin' || t === 'admin+' ||
      t === 'модератор' || t === 'модер' || t === 'mod' || t === 'moderator' ||
      t === 'медиа' || t === 'media' || t === 'стафф' || t === 'staff'
    ) return true;
    if (/^(мл\.?|младший)\s*(модератор|модер)$/.test(t)) return true;
    if (/ст\.?\s*(модератор|модер)/.test(t)) return true;
    if (/ст\.?\s*админ/.test(t)) return true;
    if (/гл\.?\s*админ/.test(t)) return true;
    if (/^(главный)\s*админ/.test(t)) return true;
    if (/системн\w*\s*админ/.test(t)) return true;
    if (/system\s*admin/.test(t)) return true;
    return false;
  };

  const isProfileAdmin = () => {
    const scope =
      document.querySelector('.profile-header, .profile-title, .profile-info, .profile-card, .user-card') ||
      document.querySelector('main, .content, #app') ||
      document.body;

    const badgeNodes = scope.querySelectorAll(
      '.badge, .profile-badge, .user-badge, [class*="badge"], [class*="role"], [class*="rank"], [class*="label"], [class*="group"], [class*="tag"]'
    );
    for (const el of badgeNodes) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 48) continue;
      if (isStaffRoleText(t)) return true;
    }

    const headerEl =
      document.querySelector('.profile-header, .profile-title, .profile-info') || scope;
    const headerText = normalizeRoleText(headerEl.textContent || '');
    const probes = [
      'мл. модератор', 'мл. модер', 'младший модератор',
      'ст. модер', 'ст. модератор', 'старший модератор',
      'ст. администратор', 'ст. админстратор', 'старший администратор',
      'гл. администратор', 'гл. админстратор', 'гл. админ', 'главный администратор',
      'системный админ', 'системный администратор',
      'админ+', 'медиа', 'стафф',
    ];
    if (probes.some((p) => headerText.includes(p))) return true;
    if (/(?:^|[\s])админ\+?(?:$|[\s])/.test(headerText)) return true;
    if (/(?:^|[\s])модератор(?:$|[\s])/.test(headerText)) return true;
    return false;
  };

  // Ник / блок имени — якорь, под которым ставим кнопки.
  const findNameAnchor = () => {
    // Порядок: самый точный якорь → более общие контейнеры
    const candidates = [
      document.querySelector('.profile-namerow'),
      document.querySelector('.profile-nameblock'),
      document.querySelector('.profile-name'),
      document.querySelector('.profile-ident'),
      document.querySelector('.profile-user'),
      document.querySelector('.profile-top'),
      document.querySelector('.profile-header'),
      document.querySelector('.profile-title .profile-name'),
      document.querySelector('.profile-title h1, .profile-title h2, .profile-title .name'),
      document.querySelector('.user-name'),
      document.querySelector('.profile-header .name'),
    ].filter(Boolean);

    return candidates[0] || null;
  };

  // ---------- Карточка Discord рядом со статистикой ----------
  // Берём nickname из /api/profile/{steamid} и вставляем .profile-stat
  // в тот же ряд .profile-stats — визуально как нативные карточки.
  // Кэш: steamid → nickname | null (нет Discord) | undefined (ещё не знаем)
  const discordNickCache = new Map();
  let discordFetchInFlight = null;
  let discordFetchUserId = null;

  const ensureDiscordCardStyles = () => {
    if (document.getElementById('fear-discord-card-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-discord-card-style';
    style.textContent = `
      #${CONFIG.DISCORD_CARD_ID} {
        cursor: pointer;
        transition: background .18s ease, border-color .18s ease, transform .15s ease, box-shadow .18s ease;
        user-select: none;
        min-width: 0;
      }
      #${CONFIG.DISCORD_CARD_ID}:hover {
        background: color-mix(in srgb, var(--fp-accent, #5865F2) 12%, rgba(255,255,255,0.06)) !important;
        border-color: color-mix(in srgb, var(--fp-accent, #5865F2) 35%, transparent) !important;
      }
      #${CONFIG.DISCORD_CARD_ID}:active { transform: scale(0.985); }
      #${CONFIG.DISCORD_CARD_ID} .profile-stat-label {
        font-size: 11px;
        letter-spacing: 0.02em;
        opacity: 0.85;
      }
      #${CONFIG.DISCORD_CARD_ID} .fear-discord-value-row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        max-width: 100%;
      }
      #${CONFIG.DISCORD_CARD_ID} .fear-discord-icon {
        flex-shrink: 0;
        width: 15px;
        height: 15px;
        color: #7289da;
        filter: drop-shadow(0 0 6px rgba(88, 101, 242, 0.35));
      }
      #${CONFIG.DISCORD_CARD_ID} .profile-stat-value,
      #${CONFIG.DISCORD_CARD_ID} .profile-stat-value--sm {
        color: var(--fp-text, #fff) !important;
        font-size: 13px !important;
        font-weight: 600 !important;
        line-height: 1.25 !important;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
      }
      #${CONFIG.DISCORD_CARD_ID} .profile-stat-sub {
        font-size: 11px !important;
        color: var(--fp-muted, rgba(255,255,255,0.45)) !important;
        margin-top: 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #${CONFIG.DISCORD_CARD_ID}.fear-discord-copied .profile-stat-sub {
        color: #4ade80 !important;
      }
    `;
    document.head.appendChild(style);
  };

  const createDiscordStatCard = (nickname) => {
    ensureDiscordCardStyles();

    const card = document.createElement('div');
    card.className = 'profile-stat';
    card.id = CONFIG.DISCORD_CARD_ID;
    card.title = 'Нажмите, чтобы скопировать';
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');

    const label = document.createElement('div');
    label.className = 'profile-stat-label';

    const body = document.createElement('div');
    body.className = 'profile-stat-body';

    const valueRow = document.createElement('div');
    valueRow.className = 'fear-discord-value-row';

    const icon = document.createElement('span');
    icon.className = 'fear-discord-label-icon';
    icon.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>`;

    const value = document.createElement('div');
    value.className = 'profile-stat-value profile-stat-value--sm';
    value.textContent = nickname;

    valueRow.appendChild(value);

    const labelText = document.createElement('span');
    labelText.textContent = 'Discord';
    label.appendChild(icon);
    label.appendChild(labelText);

    const sub = document.createElement('div');
    sub.className = 'profile-stat-sub';
    sub.textContent = 'Скопировать';

    body.appendChild(valueRow);
    body.appendChild(sub);
    card.appendChild(label);
    card.appendChild(body);

    const copyNick = async () => {
      try {
        await navigator.clipboard.writeText(nickname);
        card.classList.add('fear-discord-copied');
        sub.textContent = 'Скопировано!';
        setTimeout(() => {
          card.classList.remove('fear-discord-copied');
          sub.textContent = 'Нажмите, чтобы скопировать';
        }, 1500);
      } catch (err) {
        console.warn('[FearHistory] Не удалось скопировать Discord:', err);
        sub.textContent = 'Не удалось скопировать';
      }
    };

    card.addEventListener('click', copyNick);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        copyNick();
      }
    });

    return card;
  };

  const mountDiscordCard = (nickname) => {
    if (!nickname) return false;
    const existing = document.getElementById(CONFIG.DISCORD_CARD_ID);
    if (existing) {
      // Обновить placeholder → реальное значение
      if (existing.dataset.fearPlaceholder === '1') {
        existing.replaceWith(createDiscordStatCard(nickname));
        return true;
      }
      return true;
    }
    const row = document.querySelector('.profile-stats');
    if (!row) return false;
    row.appendChild(createDiscordStatCard(nickname));
    return true;
  };

  const mountDiscordPlaceholder = () => {
    if (document.getElementById(CONFIG.DISCORD_CARD_ID)) return false;
    const row = document.querySelector('.profile-stats');
    if (!row) return false;
    ensureDiscordCardStyles();
    const card = document.createElement('div');
    card.className = 'profile-stat';
    card.id = CONFIG.DISCORD_CARD_ID;
    card.dataset.fearPlaceholder = '1';
    card.innerHTML = `
      <div class="profile-stat-label"><span class="fear-discord-label-icon" style="opacity:.5"></span><span>Discord</span></div>
      <div class="profile-stat-body">
        <div class="fear-discord-value-row">
          <div class="profile-stat-value profile-stat-value--sm" style="opacity:.55">загрузка…</div>
        </div>
        <div class="profile-stat-sub">получаем ник</div>
      </div>
    `;
    // Иконка Discord (inline, без зависимости от константы ниже)
    const iconSpan = card.querySelector('.fear-discord-label-icon');
    if (iconSpan) {
      iconSpan.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>`;
    }
    row.appendChild(card);
    return true;
  };

  const removeDiscordPlaceholder = () => {
    const el = document.getElementById(CONFIG.DISCORD_CARD_ID);
    if (el && el.dataset.fearPlaceholder === '1') el.remove();
  };

  // Долговременный кэш Discord в chrome.storage (между визитами).
  // Формат записи: { nick: string|null, ts: number } — с TTL, чтобы
  // отвязанный/смененный Discord не кэшировался бесконечно.
  const DISCORD_LOCAL_CACHE_KEY = 'fearDiscordNickBySteam';
  const DISCORD_CACHE_TTL_MS = 3 * 24 * 60 * 60 * 1000; // 3 дня
  let discordPersistCache = null; // { [steamid]: { nick, ts } }
  let discordPersistLoaded = false;

  const isDiscordEntryFresh = (entry) =>
    !!entry && typeof entry === 'object' && Number.isFinite(entry.ts) &&
    (Date.now() - entry.ts) < DISCORD_CACHE_TTL_MS;

  const loadDiscordPersistCache = () => {
    if (discordPersistLoaded) return Promise.resolve(discordPersistCache || {});
    if (!(typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local)) {
      discordPersistLoaded = true;
      discordPersistCache = {};
      return Promise.resolve({});
    }
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([DISCORD_LOCAL_CACHE_KEY], (data) => {
          const raw = (data && data[DISCORD_LOCAL_CACHE_KEY]) || {};
          discordPersistCache = {};
          Object.entries(raw).forEach(([sid, val]) => {
            // Миграция старого формата (nick|null без ts) — считаем устаревшим,
            // чтобы значение переспросилось у сервера при следующем обращении.
            if (val && typeof val === 'object' && 'nick' in val) {
              discordPersistCache[sid] = val;
            } else {
              discordPersistCache[sid] = { nick: val, ts: 0 };
            }
          });
          discordPersistLoaded = true;
          // Прогрев memory-кэша — только свежими записями. Устаревшие
          // оставляем непрогретыми, чтобы они переспросились по сети.
          Object.entries(discordPersistCache).forEach(([sid, entry]) => {
            if (isDiscordEntryFresh(entry) && !discordNickCache.has(sid)) {
              discordNickCache.set(sid, entry.nick);
            }
          });
          resolve(discordPersistCache);
        });
      } catch {
        discordPersistLoaded = true;
        discordPersistCache = {};
        resolve({});
      }
    });
  };

  const saveDiscordPersist = (steamid, nick) => {
    const sid = String(steamid);
    discordNickCache.set(sid, nick);
    if (!discordPersistCache) discordPersistCache = {};
    discordPersistCache[sid] = { nick, ts: Date.now() };
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [DISCORD_LOCAL_CACHE_KEY]: discordPersistCache });
      }
    } catch { /* ignore */ }
  };

  let discordFetchTimer = null;

  const fetchDiscordNickFast = async (userId) => {
    // 1) memory
    if (discordNickCache.has(userId)) return discordNickCache.get(userId);
    // 2) session map из поиска/админов (если уже объявлен)
    try {
      if (discordIndexBySteam && discordIndexBySteam.has(userId)) {
        const card = discordIndexBySteam.get(userId);
        if (card && card.discord) {
          saveDiscordPersist(userId, card.discord);
          return card.discord;
        }
      }
    } catch (_) { /* TDZ / not ready */ }
    // 3) network
    const resp = await fetch(`${CONFIG.PROFILE_API}/${encodeURIComponent(userId)}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const nick = data && data.discord && (data.discord.nickname || data.discord.username);
    const clean = nick && String(nick).trim() ? String(nick).trim() : null;
    saveDiscordPersist(userId, clean);
    if (clean) {
      try { rememberProfileDiscord({ steamid: userId, name: data.name || '', discord: clean }); } catch (_) {}
    }
    return clean;
  };

  const injectDiscordCard = () => {
    if (!isProfilePage()) return;
    const userId = getCurrentUserId();
    if (!userId) return;

    // Уже есть финальная карточка
    const existing = document.getElementById(CONFIG.DISCORD_CARD_ID);
    if (existing && existing.dataset.fearPlaceholder !== '1') return;

    // Показать placeholder как только есть .profile-stats
    const statsRow = document.querySelector('.profile-stats');
    if (statsRow && !existing) {
      // Не ждём конца skeleton — карточка рядом ок
      mountDiscordPlaceholder();
    }

    // Мгновенно из memory
    if (discordNickCache.has(userId)) {
      const cached = discordNickCache.get(userId);
      if (cached) mountDiscordCard(cached);
      else removeDiscordPlaceholder();
      return;
    }

    // Уже грузим этого юзера
    if (discordFetchInFlight && discordFetchUserId === userId) return;

    // Стартуем fetch НЕМЕДЛЕННО (без setTimeout)
    discordFetchUserId = userId;
    discordFetchInFlight = (async () => {
      try {
        // Сначала быстрый persist-кэш
        await loadDiscordPersistCache();
        if (discordNickCache.has(userId)) {
          const c = discordNickCache.get(userId);
          if (c) mountDiscordCard(c);
          else removeDiscordPlaceholder();
          return;
        }
        const clean = await fetchDiscordNickFast(userId);
        if (!isProfilePage() || getCurrentUserId() !== userId) return;
        if (clean) mountDiscordCard(clean);
        else removeDiscordPlaceholder();
      } catch (err) {
        console.warn('[FearHistory] Discord card:', err);
        removeDiscordPlaceholder();
      } finally {
        if (discordFetchUserId === userId) {
          discordFetchInFlight = null;
          discordFetchUserId = null;
        }
      }
    })();
  };

  // Прогрев persist-кэша при старте скрипта

  // ---------- Заметка на профиле (карточка + модалка) ----------
  const ensureNoteStyles = () => {
    if (document.getElementById('fear-note-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-note-style';
    style.textContent = `
      #${CONFIG.NOTE_CARD_ID} {
        cursor: pointer;
        transition: background .18s ease, border-color .18s ease, transform .15s ease, box-shadow .18s ease;
        user-select: none;
        min-width: 0;
      }
      #${CONFIG.NOTE_CARD_ID}:hover {
        background: color-mix(in srgb, #F0C45A 10%, rgba(255,255,255,0.06)) !important;
        border-color: color-mix(in srgb, #F0C45A 30%, transparent) !important;
      }
      #${CONFIG.NOTE_CARD_ID}:active { transform: scale(0.985); }
      #${CONFIG.NOTE_CARD_ID} .profile-stat-label {
        font-size: 11px;
        letter-spacing: 0.02em;
        opacity: 0.85;
      }
      #${CONFIG.NOTE_CARD_ID} .fear-note-value-row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        max-width: 100%;
      }
      #${CONFIG.NOTE_CARD_ID} .fear-note-icon {
        flex-shrink: 0;
        width: 14px;
        height: 14px;
        color: #F0C45A;
        filter: drop-shadow(0 0 6px rgba(240, 196, 90, 0.3));
      }
      #${CONFIG.NOTE_CARD_ID} .profile-stat-value,
      #${CONFIG.NOTE_CARD_ID} .profile-stat-value--sm {
        color: var(--fp-text, #fff) !important;
        font-size: 13px !important;
        font-weight: 600 !important;
        line-height: 1.25 !important;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
        max-width: 100%;
      }
      #${CONFIG.NOTE_CARD_ID}.fear-note-empty .profile-stat-value,
      #${CONFIG.NOTE_CARD_ID}.fear-note-empty .profile-stat-value--sm {
        color: var(--fp-muted, #9AA3B8) !important;
        font-weight: 500 !important;
        opacity: 0.9;
      }
      #${CONFIG.NOTE_CARD_ID} .profile-stat-sub {
        font-size: 11px !important;
        color: var(--fp-muted, #8B93A7) !important;
        margin-top: 2px;
        white-space: nowrap;
      }
      #${CONFIG.NOTE_OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 2147483000;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(6, 8, 16, 0.72);
        backdrop-filter: blur(4px);
        animation: fear-ap-in .15s ease both;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-panel {
        width: min(420px, calc(100vw - 32px));
        background: #161B2A;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 14px;
        box-shadow: 0 16px 48px rgba(0,0,0,0.45);
        padding: 16px 16px 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-title {
        font-size: 15px;
        font-weight: 650;
        color: #EEF1F8;
        margin: 0;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-hint {
        font-size: 11.5px;
        color: #7B8499;
        line-height: 1.35;
        margin: 0;
      }
      #${CONFIG.NOTE_OVERLAY_ID} textarea {
        width: 100%;
        min-height: 120px;
        resize: vertical;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.1);
        background: #0E1220;
        color: #E8ECF6;
        font: inherit;
        font-size: 13px;
        line-height: 1.45;
        padding: 10px 12px;
        outline: none;
      }
      #${CONFIG.NOTE_OVERLAY_ID} textarea:focus {
        border-color: rgba(240, 196, 90, 0.45);
        box-shadow: 0 0 0 3px rgba(240, 196, 90, 0.12);
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-actions button {
        appearance: none;
        border: none;
        border-radius: 8px;
        padding: 8px 12px;
        font: inherit;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        transition: background .12s ease, opacity .12s ease;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-btn-save {
        background: linear-gradient(135deg, #E8B84A, #D4A017);
        color: #1A1408;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-btn-save:hover { opacity: 0.92; }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-btn-del {
        background: rgba(232, 90, 90, 0.18);
        color: #F5A8A8;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-btn-del:hover { background: rgba(232, 90, 90, 0.28); }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-btn-ghost {
        background: rgba(255,255,255,0.06);
        color: #C4CAD8;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-btn-ghost:hover { background: rgba(255,255,255,0.1); }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-status {
        font-size: 11.5px;
        color: #8B93A7;
        margin-left: auto;
      }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-status.ok { color: #86EFAC; }
      #${CONFIG.NOTE_OVERLAY_ID} .fear-note-status.err { color: #FCA5A5; }
    `;
    document.head.appendChild(style);
  };

  const ICON_NOTE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>`;

  const previewNoteText = (text) => {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    return t.length > 28 ? t.slice(0, 27) + '…' : t;
  };

  const createNoteStatCard = (entry) => {
    ensureNoteStyles();
    const has = !!(entry && entry.text);
    const card = document.createElement('div');
    card.className = 'profile-stat' + (has ? '' : ' fear-note-empty');
    card.id = CONFIG.NOTE_CARD_ID;
    card.title = has ? 'Нажмите, чтобы редактировать заметку' : 'Добавить заметку на этого игрока';
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');

    const label = document.createElement('div');
    label.className = 'profile-stat-label';

    const body = document.createElement('div');
    body.className = 'profile-stat-body';

    const valueRow = document.createElement('div');
    valueRow.className = 'fear-note-value-row';

    const icon = document.createElement('span');
    icon.className = 'fear-note-label-icon';
    icon.innerHTML = ICON_NOTE;
    const labelText = document.createElement('span');
    labelText.textContent = 'Заметка';
    label.appendChild(icon);
    label.appendChild(labelText);

    const value = document.createElement('div');
    value.className = 'profile-stat-value profile-stat-value--sm';
    value.textContent = has ? previewNoteText(entry.text) : 'Добавить';
    valueRow.appendChild(value);

    const sub = document.createElement('div');
    sub.className = 'profile-stat-sub';
    if (has && entry.updatedAt) {
      try {
        const d = new Date(entry.updatedAt);
        const pad = (n) => String(n).padStart(2, '0');
        sub.textContent = `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
      } catch (_) {
        sub.textContent = 'только у вас';
      }
    } else {
      sub.textContent = 'только у вас';
    }

    body.appendChild(valueRow);
    body.appendChild(sub);
    card.appendChild(label);
    card.appendChild(body);

    const open = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openNoteEditor();
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') open(e);
    });
    return card;
  };

  const mountNoteCard = (entry) => {
    ensureNoteStyles();
    const existing = document.getElementById(CONFIG.NOTE_CARD_ID);
    const card = createNoteStatCard(entry);
    if (existing) {
      existing.replaceWith(card);
      return;
    }
    const row = document.querySelector('.profile-stats');
    if (!row) return;
    row.appendChild(card);
  };

  const openNoteEditor = async () => {
    if (!isProfilePage()) return;
    const userId = getCurrentUserId();
    if (!userId) return;
    ensureNoteStyles();

    const old = document.getElementById(CONFIG.NOTE_OVERLAY_ID);
    if (old) old.remove();

    await NotesStore.ensureLoaded();
    const entry = NotesStore.getSync(userId);

    const overlay = document.createElement('div');
    overlay.id = CONFIG.NOTE_OVERLAY_ID;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const panel = document.createElement('div');
    panel.className = 'fear-note-panel';
    panel.addEventListener('click', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'fear-note-head';
    const title = document.createElement('h3');
    title.className = 'fear-note-title';
    title.textContent = 'Заметка об игроке';
    head.appendChild(title);
    panel.appendChild(head);

    const hint = document.createElement('p');
    hint.className = 'fear-note-hint';
    hint.textContent = 'Хранится в данных расширения (chrome.storage), не в localStorage сайта. Brave / очистка cookies fearproject.ru заметки не сотрёт.';
    panel.appendChild(hint);

    const ta = document.createElement('textarea');
    ta.placeholder = 'Мультиакк, апелляция, не банить без пруфов…';
    ta.value = entry && entry.text ? entry.text : '';
    ta.maxLength = 4000;
    panel.appendChild(ta);

    const actions = document.createElement('div');
    actions.className = 'fear-note-actions';

    const status = document.createElement('span');
    status.className = 'fear-note-status';

    const btnSave = document.createElement('button');
    btnSave.type = 'button';
    btnSave.className = 'fear-note-btn-save';
    btnSave.textContent = 'Сохранить';
    btnSave.addEventListener('click', async () => {
      btnSave.disabled = true;
      try {
        let name = '';
        try {
          const el = document.querySelector('.profile-namerow, .profile-name, h1');
          name = (el && el.textContent || '').trim().slice(0, 64);
        } catch (_) {}
        await NotesStore.set(userId, ta.value, name);
        status.textContent = 'Сохранено';
        status.className = 'fear-note-status ok';
        mountNoteCard(NotesStore.getSync(userId));
        setTimeout(() => {
          const o = document.getElementById(CONFIG.NOTE_OVERLAY_ID);
          if (o) o.remove();
        }, 350);
      } catch (err) {
        status.textContent = 'Ошибка сохранения';
        status.className = 'fear-note-status err';
        btnSave.disabled = false;
      }
    });

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'fear-note-btn-del';
    btnDel.textContent = 'Удалить';
    btnDel.addEventListener('click', async () => {
      await NotesStore.remove(userId);
      mountNoteCard(null);
      status.textContent = 'Удалено';
      status.className = 'fear-note-status ok';
      setTimeout(() => {
        const o = document.getElementById(CONFIG.NOTE_OVERLAY_ID);
        if (o) o.remove();
      }, 300);
    });

    const btnExport = document.createElement('button');
    btnExport.type = 'button';
    btnExport.className = 'fear-note-btn-ghost';
    btnExport.textContent = 'Экспорт всех';
    btnExport.title = 'Скопировать все заметки в буфер (JSON) — запасная копия';
    btnExport.addEventListener('click', async () => {
      try {
        const json = await NotesStore.exportAll();
        await navigator.clipboard.writeText(json);
        status.textContent = 'JSON скопирован';
        status.className = 'fear-note-status ok';
      } catch (_) {
        status.textContent = 'Не удалось скопировать';
        status.className = 'fear-note-status err';
      }
    });

    const btnImport = document.createElement('button');
    btnImport.type = 'button';
    btnImport.className = 'fear-note-btn-ghost';
    btnImport.textContent = 'Импорт';
    btnImport.title = 'Вставить JSON из буфера и объединить с текущими';
    btnImport.addEventListener('click', async () => {
      try {
        const raw = await navigator.clipboard.readText();
        await NotesStore.importAll(raw, { merge: true });
        mountNoteCard(NotesStore.getSync(userId));
        const e2 = NotesStore.getSync(userId);
        ta.value = e2 && e2.text ? e2.text : ta.value;
        status.textContent = 'Импорт выполнен';
        status.className = 'fear-note-status ok';
      } catch (err) {
        status.textContent = (err && err.message) || 'Ошибка импорта';
        status.className = 'fear-note-status err';
      }
    });

    const btnClose = document.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'fear-note-btn-ghost';
    btnClose.textContent = 'Закрыть';
    btnClose.addEventListener('click', () => overlay.remove());

    actions.appendChild(btnSave);
    actions.appendChild(btnDel);
    actions.appendChild(btnExport);
    actions.appendChild(btnImport);
    actions.appendChild(btnClose);
    actions.appendChild(status);
    panel.appendChild(actions);

    overlay.appendChild(panel);
    overlay.addEventListener('click', () => overlay.remove());
    document.body.appendChild(overlay);
    setTimeout(() => ta.focus(), 30);

    const onKey = (e) => {
      if (e.key === 'Escape') {
        overlay.remove();
        document.removeEventListener('keydown', onKey, true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        btnSave.click();
      }
    };
    document.addEventListener('keydown', onKey, true);
  };

  const injectNoteCard = () => {
    if (!isProfilePage()) return;
    const userId = getCurrentUserId();
    if (!userId) return;
    if (!document.querySelector('.profile-stats')) return;

    const existing = document.getElementById(CONFIG.NOTE_CARD_ID);
    const apply = (entry) => {
      if (!isProfilePage() || getCurrentUserId() !== String(userId)) return;
      mountNoteCard(entry);
    };

    // sync path if already loaded
    const sync = NotesStore.getSync(userId);
    if (existing && existing.dataset.steamid === String(userId) && !sync) {
      // keep empty card
    }
    NotesStore.ensureLoaded().then(() => {
      apply(NotesStore.getSync(userId));
    });
    if (!existing) {
      // placeholder immediately
      mountNoteCard(sync);
    }
  };

  // обновление карточки при изменении из другой вкладки
  NotesStore.onChange((sid) => {
    if (!isProfilePage()) return;
    const uid = getCurrentUserId();
    if (!uid) return;
    if (sid !== '*' && sid !== String(uid)) return;
    mountNoteCard(NotesStore.getSync(uid));
  });


  try { loadDiscordPersistCache(); } catch (_) {}


  // ---------- Категории инвентаря («Ножи», «Перчатки», …) ----------
  const INV_CATEGORY_RE = /^(Ножи|Перчатки|Винтовки|Пистолеты|Автоматические винтовки|Снайперские винтовки|Пистолеты-пулем[её]ты|Дробовики|Пулем[её]ты|Снаряжение|Другое|Knives|Gloves|Rifles|Pistols|SMGs|Shotguns|Heavy|Equipment|Other)$/i;
  const tagInventoryCategories = () => {
    try {
      const roots = document.querySelectorAll('.profile-box-container-inv, [class*="profile-box"], main, [class*="skins"]');
      const scope = roots.length ? roots : [document.body];
      scope.forEach((root) => {
        if (!root) return;
        const nodes = root.querySelectorAll('p, h2, h3, h4, span, div');
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i];
          if (el.classList.contains('fear-inv-category')) continue;
          // только «листовые» заголовки без вложенных блоков
          if (el.children.length > 2) continue;
          const text = (el.childNodes.length === 1 && el.childNodes[0].nodeType === 3)
            ? el.textContent.trim()
            : (el.children.length === 0 ? el.textContent.trim() : '');
          if (!text || text.length > 40) continue;
          if (!INV_CATEGORY_RE.test(text)) continue;
          // не трогаем ники/статы
          if (el.closest('.profile-stat, .profile-header, .profile-tabs, .fear-action-btn-row')) continue;
          el.classList.add('fear-inv-category');
        }
      });
    } catch (_) {}
  };

  // ---------- Внедрение кнопок в DOM ----------
  const injectButton = () => {
    // Кнопки и Discord-карточка — только на странице профиля.
    // На «Списке админов», лидерборде и т.п. ничего не вставляем.
    if (!isProfilePage()) {
      cleanupProfileInjects();
      return;
    }

    try { tagInventoryCategories(); } catch (_) {}
    // Discord + заметка (карточки в .profile-stats)
    injectDiscordCard();
    try { injectNoteCard(); } catch (_) {}
    // Тяжёлые API-инъекции — один раз за проход (не дублируем)
    try { injectActivePunishment(); } catch (_) {}
    try { injectProfileExtra(); } catch (_) {}

    const existingRow = document.getElementById('fear-action-btn-row');
    // Ряд уже есть — докинуть «История админа», если бейдж роли пришёл позже
    if (existingRow) {
      if (isProfileAdmin() && !document.getElementById(CONFIG.ADMIN_HISTORY_BUTTON_ID)) {
        const copyBtn = document.getElementById('fear-copy-steamid-btn');
        const adminBtn = createAdminHistoryButton();
        if (copyBtn && copyBtn.parentElement === existingRow) {
          existingRow.insertBefore(adminBtn, copyBtn);
        } else {
          existingRow.appendChild(adminBtn);
        }
      }
      return;
    }
    if (document.getElementById(CONFIG.BUTTON_ID)) return;

    const userId = getCurrentUserId();
    if (!userId) {
      return;
    }

    ensureButtonStyles();

    const href = `/profile/${userId}/history`;
    const buttons = [createHistoryButton(href)];

    const loggedInId = getLoggedInUserId();
    const isOwnProfile = loggedInId && loggedInId === userId;
    if (!isOwnProfile) {
      buttons.push(createPunishButton());
    }

    if (isProfileAdmin()) {
      buttons.push(createAdminHistoryButton());
    }

    buttons.push(createCopySteamIdButton());

    const row = document.createElement('div');
    row.className = 'fear-action-btn-row';
    row.id = 'fear-action-btn-row';
    row.style.cssText = ''; // стили из .fear-action-btn-row
    buttons.forEach(btn => row.appendChild(btn));

    // Ставим РОВНО ПОД ником (как на скрине), а не рядом.
    const nameEl = findNameAnchor();
    if (nameEl) {
      // Ищем ближайший блок, который держит ник + бейджи, и вставляем
      // кнопки после него — отдельной строкой под именем.
      let anchor = nameEl;
      const parent = nameEl.parentElement;
      if (parent) {
        // Если родитель — горизонтальный ряд (ник + иконки), берём его
        // как якорь, чтобы кнопки пошли строкой ниже всего ряда.
        const parentStyle = window.getComputedStyle(parent);
        if (parentStyle.display.includes('flex') || parentStyle.display === 'inline-flex') {
          anchor = parent;
        }
      }

      // Обёртка-колонка: если якорь лежит в flex-row, вставляем после
      // якоря блочный ряд на всю ширину.
      if (anchor.parentElement) {
        const grand = anchor.parentElement;
        const grandStyle = window.getComputedStyle(grand);
        if (grandStyle.display.includes('flex') && grandStyle.flexDirection !== 'column') {
          // Переводим родителя в колонку через обёртку, чтобы не ломать вёрстку сайта:
          // вставляем row сразу после anchor как block-элемент с flex-basis 100%.
          row.style.flexBasis = '100%';
          row.style.width = 'fit-content';
          row.style.maxWidth = '100%';
          if (anchor.nextSibling) {
            grand.insertBefore(row, anchor.nextSibling);
          } else {
            grand.appendChild(row);
          }
          // Если родитель — flex-row, 100% basis переносит ряд на новую строку.
          if (!grandStyle.flexWrap || grandStyle.flexWrap === 'nowrap') {
            grand.style.flexWrap = 'wrap';
          }
          try { injectActivePunishment(); } catch (_) {}
          return;
        }
      }

      if (anchor.nextSibling) {
        anchor.parentNode.insertBefore(row, anchor.nextSibling);
      } else {
        anchor.parentNode.appendChild(row);
      }
      try { injectActivePunishment(); } catch (_) {}
      return;
    }

    // Fallback: старые контейнеры, если ник не нашли
    const fallback =
      document.querySelector('.profile-nav') ||
      document.querySelector('.profile-header__actions') ||
      document.querySelector('.profile-menu') ||
      document.querySelector('.user-panel .actions');

    if (fallback) {
      fallback.appendChild(row);
      try { injectActivePunishment(); } catch (_) {}
      return;
    }

    console.warn('[FearHistory] Не найден подходящий контейнер для кнопки');
  };

  // ---------- Модальное окно истории ----------

  // Глобальный «охладитель» после 429 — все запросы ждут, пока API оттает.
  let rateLimitUntil = 0;
  const noteRateLimit = (ms = 8000) => {
    rateLimitUntil = Math.max(rateLimitUntil, Date.now() + ms);
  };
  const waitIfRateLimited = async (priority = false) => {
    // История с priority не ждёт полный cooldown — максимум 400мс
    const left = rateLimitUntil - Date.now();
    if (left <= 0) return;
    if (priority) {
      await new Promise((r) => setTimeout(r, Math.min(left, 400)));
      return;
    }
    await new Promise((r) => setTimeout(r, left));
  };

  // Эксклюзивный режим истории: весь фоновый трафик (уведомления, discord, low-prio)
  // встаёт в очередь, пока открыта/грузится история.
  let historyLoadBusy = false;
  let historyExclusive = false;
  const setHistoryExclusive = (on) => {
    historyExclusive = !!on;
    historyLoadBusy = !!on;
    try {
      if (on && typeof notifPollInFlight !== 'undefined') {
        // не сбрасываем inFlight насильно — просто новые poll'ы не стартуют
      }
    } catch (_) {}
  };

  // Ограничитель: max=3; при historyExclusive low-priority не стартует.
  const netSemaphore = (() => {
    let active = 0;
    const max = 3;
    const hi = [];
    const lo = [];
    const pump = () => {
      while (active < max) {
        let next = null;
        if (hi.length) next = hi.shift();
        else if (!historyExclusive && lo.length) next = lo.shift();
        if (!next) break;
        active++;
        next();
      }
    };
    const acquire = (priority = false) => new Promise((resolve) => {
      if (priority) {
        if (active < max) {
          active++;
          resolve();
        } else {
          hi.push(resolve);
        }
        return;
      }
      // low-priority: при exclusive только в очередь
      if (historyExclusive || active >= max) {
        lo.push(resolve);
        return;
      }
      active++;
      resolve();
    });
    const release = () => {
      active = Math.max(0, active - 1);
      pump();
    };
    // Когда exclusive снимается — разгребаем low queue
    const resumeLow = () => { pump(); };
    return { acquire, release, resumeLow };
  })();

  // Будим service worker перед серией запросов
  async function wakeBackground() {
    if (!HAS_BACKGROUND) return false;
    try {
      await new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage({ type: 'FEAR_PING' }, () => {
            void chrome.runtime.lastError;
            resolve();
          });
        } catch {
          resolve();
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  // Прямой fetch (fallback, если background недоступен / CORS иногда пускает)
  async function fetchDirect(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!resp.ok) {
        const err = new Error(`HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
      }
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // Запрос к API через background service worker с таймаутом + ретраи.
  async function fetchViaBackground(url, {
    useCache = true,
    cacheType = 'get',
    noCache = false,
    retries = 1,
    priority = false,
  } = {}) {
    if (noCache) useCache = false;
    if (useCache) {
      const cached = getCached(cacheType, url);
      if (cached !== null) return cached;
    }

    const timeoutMs = CONFIG.FETCH_TIMEOUT || 10000;

    const sendOnce = () => new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ type: 'FEAR_FETCH', url, noCache: !!noCache }, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (!response) {
            reject(new Error('Пустой ответ от background. Обновите страницу.'));
            return;
          }
          if (!response.ok) {
            const err = new Error(
              response.status === 429
                ? 'Слишком много запросов (429). Подождите пару секунд.'
                : (response.status === 403 || response.status === 401)
                  ? 'Нет доступа (нужна авторизация / права админа).'
                  : (response.error || response.body || `HTTP ${response.status}: ${response.statusText}`)
            );
            err.status = response.status;
            reject(err);
            return;
          }
          resolve(response.data);
        });
      } catch (err) {
        reject(err);
      }
    });

    const attempt = async (left) => {
      // Priority (история) — без ожидания cooldown и без семафора
      if (!priority) {
        const rlLeft = rateLimitUntil - Date.now();
        if (rlLeft > 0) console.warn('[FearDiag] waiting for rate limit cooldown:', rlLeft, 'ms');
        await waitIfRateLimited(false);
        await netSemaphore.acquire(false);
      }
      let timer = null;
      let held = !priority;
      try {
        let data;
        try {
          data = await Promise.race([
            sendOnce(),
            new Promise((_, reject) => {
              timer = setTimeout(
                () => reject(new Error(`Таймаут ${timeoutMs / 1000}с — сервер не ответил`)),
                timeoutMs
              );
            }),
          ]);
        } catch (bgErr) {
          const msg = String(bgErr && bgErr.message ? bgErr.message : bgErr);
          if ((bgErr && bgErr.status === 429) || /429|Слишком много/i.test(msg)) {
            noteRateLimit(10000 + Math.random() * 4000);
            if (left > 0) {
              await waitIfRateLimited();
              return attempt(left - 1);
            }
            throw bgErr;
          }
          if (/Receiving end does not exist|Extension context invalidated|message port closed|The message port closed/i.test(msg)) {
            await wakeBackground();
            if (left > 0) {
              await new Promise((r) => setTimeout(r, 120));
              return attempt(left - 1);
            }
            data = await fetchDirect(url, timeoutMs);
          } else if (/timeout|Timeout|Таймаут/i.test(msg) && left > 0) {
            try {
              data = await fetchDirect(url, timeoutMs);
            } catch (e2) {
              if (e2 && e2.status === 429) noteRateLimit(10000);
              await new Promise((r) => setTimeout(r, 200));
              return attempt(left - 1);
            }
          } else {
            if (left > 0) {
              try {
                data = await fetchDirect(url, timeoutMs);
              } catch {
                throw bgErr;
              }
            } else {
              throw bgErr;
            }
          }
        }
        if (useCache && data !== undefined) setCache(cacheType, url, data);
        return data;
      } finally {
        if (timer) clearTimeout(timer);
        if (held) netSemaphore.release();
      }
    };

    return attempt(retries);
  }

  const normalizePunishmentsPayload = (data) => {
    const punishments = Array.isArray(data?.punishments)
      ? data.punishments
      : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.data)
          ? data.data
          : Array.isArray(data)
            ? data
            : [];
    const total = Number(data?.total ?? data?.count ?? punishments.length) || 0;
    return { punishments, total };
  };

  async function fetchPunishments(query, page, type, retries = CONFIG.RETRY_COUNT, { priority = false } = {}) {
    const url = `${CONFIG.API_BASE}?q=${encodeURIComponent(query)}&page=${page}&limit=${CONFIG.PAGE_LIMIT}&type=${type}`;
    const cacheParams = { q: query, page, type, limit: CONFIG.PAGE_LIMIT };

    const cached = getCached('punishments', cacheParams);
    if (cached) return cached;

    const finish = (data) => {
      const result = normalizePunishmentsPayload(data);
      setCache('punishments', cacheParams, result);
      return result;
    };

    try {
      // История: один запрос за раз. При 429 — пауза и один повтор.
      if (priority) {
        const once = async () => {
          try {
            return finish(await fetchDirect(url, 7000));
          } catch (directErr) {
            const dmsg = String(directErr && directErr.message ? directErr.message : directErr);
            const is429 = (directErr && directErr.status === 429) || /429/.test(dmsg);
            if (is429) throw directErr;
            // CORS / network — пробуем background один раз
            if (!HAS_BACKGROUND) throw directErr;
            return finish(await fetchViaBackground(url, {
              useCache: true,
              cacheType: 'get',
              retries: 0,
              priority: true,
            }));
          }
        };
        try {
          return await once();
        } catch (err) {
          const msg = String(err && err.message ? err.message : err);
          const is429 = (err && err.status === 429) || /429|Слишком много/i.test(msg);
          if (!is429) throw err;
          noteRateLimit(12000 + Math.random() * 4000);
          await new Promise((r) => setTimeout(r, 3500 + Math.random() * 1500));
          return await once();
        }
      }

      if (!HAS_BACKGROUND) {
        return finish(await fetchDirect(url, CONFIG.FETCH_TIMEOUT || 10000));
      }
      return finish(await fetchViaBackground(url, {
        useCache: true,
        cacheType: 'get',
        retries: 1,
        priority: false,
      }));
    } catch (err) {
      console.error('[FearHistory] Ошибка запроса:', err);
      if (retries > 0) {
        const is429 = err && (err.status === 429 || /429/.test(String(err.message || '')));
        if (is429) {
          noteRateLimit(8000 + Math.random() * 3000);
          if (!priority) await waitIfRateLimited(false);
          else await new Promise((r) => setTimeout(r, 500));
        } else {
          await new Promise((r) => setTimeout(r, priority ? 150 : CONFIG.RETRY_DELAY));
        }
        return fetchPunishments(query, page, type, retries - 1, { priority });
      }
      throw err;
    }
  }

  // Поиск по SteamID у API, похоже, ищет совпадения и по "steamid"
  // (кому выдано), и по "admin_steamid" (кто выдал) — это и было
  // причиной "пустых страниц" у админов: total считал оба случая
  // вместе, а список наказаний на конкретной странице мог относиться
  // только к одной из ролей. Поэтому для профиля мы сами подгружаем
  // все страницы и локально делим их по роли.
  function filterPunishmentsByRole(items, role, identitySteamId) {
    if (!Array.isArray(items)) return [];
    if (role === 'admin') {
      return items.filter(item => String(item.admin_steamid) === String(identitySteamId));
    }
    // role === 'violator' (по умолчанию): наказания, выданные этому игроку
    return items.filter(item => String(item.steamid) === String(identitySteamId));
  }

  // Очередь с ограниченной параллельностью (для фоновой догрузки страниц).
  async function mapPool(items, concurrency, worker) {
    if (!items.length) return [];
    const results = new Array(items.length);
    let next = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await worker(items[i], i);
      }
    });
    await Promise.all(runners);
    return results;
  }

  const openHistoryModal = (mode = 'violator') => {
    // Сразу глушим весь фоновый трафик — история забирает сеть
    setHistoryExclusive(true);
    wakeBackground().catch(() => {});

    // Удаляем старый оверлей, если есть
    const oldOverlay = document.getElementById(CONFIG.OVERLAY_ID);
    if (oldOverlay) oldOverlay.remove();

    // Стили (вставляем только один раз)
    if (!document.getElementById(CONFIG.STYLE_ID)) {
      const style = document.createElement('style');
      style.id = CONFIG.STYLE_ID;
      style.textContent = `
        /* ===== Тёмная тема (по умолчанию) ===== */
        #${CONFIG.OVERLAY_ID} {
          position: fixed; inset: 0;
          background: rgba(0,0,0,0.55);
          backdrop-filter: saturate(120%) blur(4px);
          opacity: 0;
          transition: opacity .15s ease;
          z-index: 99998;
          --fh-bg: #12131C;
          --fh-bg-elevated: #1A1B26;
          --fh-bg-row: rgba(255,255,255,0.035);
          --fh-bg-row-hover: rgba(255,255,255,0.06);
          --fh-border: rgba(255,255,255,0.08);
          --fh-text: #F0F1F5;
          --fh-text-muted: #9AA3B8;
          --fh-input-bg: #0B0E1A;
          --fh-accent: #5865F2;
        }
        #${CONFIG.OVERLAY_ID}.open { opacity: 1; }

        /* ===== Светлая тема ===== */
        #${CONFIG.OVERLAY_ID}.fear-history-light {
          --fh-bg: #F5F6FA;
          --fh-bg-elevated: #FFFFFF;
          --fh-bg-row: rgba(0,0,0,0.03);
          --fh-bg-row-hover: rgba(0,0,0,0.06);
          --fh-border: rgba(0,0,0,0.08);
          --fh-text: #1B1E2B;
          --fh-text-muted: #6B7280;
          --fh-input-bg: #FFFFFF;
          --fh-accent: #5865F2;
        }

        .fear-history-modal {
          position: absolute; left: 50%; top: 50%;
          transform: translate(-50%,-50%) scale(.98);
          transition: transform .15s ease, opacity .15s ease, background .2s ease, color .2s ease;
          opacity: .98;
          max-height: 82vh;
          width: min(980px, 94vw);
          overflow: auto;
          background: var(--fh-bg);
          color: var(--fh-text);
          border: 1px solid var(--fh-border);
          border-radius: 16px;
          box-shadow: 0 24px 64px rgba(0,0,0,0.45);
          padding: 20px 22px;
          z-index: 99999;
        }
        #${CONFIG.OVERLAY_ID}.open .fear-history-modal {
          transform: translate(-50%,-50%) scale(1);
          opacity: 1;
        }

        /* Все тексты и ссылки наследуют цвет темы — не чёрный с сайта */
        .fear-history-modal,
        .fear-history-modal p,
        .fear-history-modal span,
        .fear-history-modal a,
        .fear-history-modal div,
        .fear-history-modal button {
          color: var(--fh-text);
        }
        .fear-history-modal a { text-decoration: none; }
        .fear-history-modal a:hover { text-decoration: underline; }

        .fear-history-header {
          display: flex; align-items: center; justify-content: space-between;
          margin-bottom: 14px; gap: 12px;
        }
        .fear-history-title {
          margin: 0; font-weight: 700; font-size: 17px;
          color: var(--fh-text) !important;
        }
        .fear-history-header-actions {
          display: flex; align-items: center; gap: 6px;
        }
        .fear-history-close,
        .fear-history-icon-btn {
          cursor: pointer; font-size: 14px; line-height: 1;
          padding: 8px;
          width: 34px; height: 34px;
          box-sizing: border-box;
          border-radius: 10px;
          border: 1px solid var(--fh-border);
          background: transparent;
          color: var(--fh-muted, #A5ACC7) !important;
          transition: background .15s ease, color .15s ease, border-color .15s ease;
          display: inline-flex; align-items: center; justify-content: center;
        }
        .fear-history-close svg,
        .fear-history-icon-btn svg {
          width: 16px; height: 16px; display: block;
        }
        .fear-history-close:hover,
        .fear-history-icon-btn:hover {
          background: var(--fh-bg-row-hover);
          color: var(--fh-text) !important;
          border-color: rgba(165, 172, 199, 0.35);
        }

        .fear-history-search {
          display: flex; gap: 8px; margin: 6px 0 14px 0;
          flex-wrap: wrap; align-items: center;
        }
        .text-input.leaderboard-search {
          display: flex; align-items: center; gap: 8px;
          flex: 1; min-width: 180px;
          background: var(--fh-input-bg);
          color: var(--fh-text);
          border: 1px solid var(--fh-border);
          border-radius: 12px; padding: 10px 14px;
        }
        .text-input.leaderboard-search input {
          flex: 1; min-width: 0;
          background: transparent; border: none; outline: none;
          color: var(--fh-text) !important;
          font-size: 14px;
        }
        .text-input.leaderboard-search input::placeholder {
          color: var(--fh-text-muted);
        }

        .segment-picker {
          display: inline-flex; gap: 4px;
          background: rgba(255,255,255,0.04);
          border: 1px solid rgba(255,255,255,0.06);
          border-radius: 14px; padding: 4px;
        }
        #${CONFIG.OVERLAY_ID}.fear-history-light .segment-picker {
          background: rgba(0,0,0,0.04);
          border-color: rgba(0,0,0,0.06);
        }
        .segment-picker .picker-choose {
          cursor: pointer;
          border: none;
          border-radius: 10px;
          padding: 8px 16px;
          color: #9AA3B8 !important;
          background: transparent;
          font-size: 13px; font-weight: 600;
          transition: background .15s, color .15s, box-shadow .15s;
          font-family: inherit;
        }
        .segment-picker .picker-choose.picked {
          background: #5865F2 !important;
          color: #fff !important;
          box-shadow: 0 4px 14px rgba(88,101,242,0.35);
        }
        .segment-picker .picker-choose:not(.picked):hover {
          color: #E8EAF0 !important;
          background: rgba(255,255,255,0.06);
        }
        #${CONFIG.OVERLAY_ID}.fear-history-light .segment-picker .picker-choose {
          color: #6B7280 !important;
        }
        #${CONFIG.OVERLAY_ID}.fear-history-light .segment-picker .picker-choose:not(.picked):hover {
          color: #1B1E2B !important;
          background: rgba(0,0,0,0.05);
        }

        .fear-history-content {
          display: flex; flex-direction: column; gap: 10px;
        }
        .fear-history-section-title {
          font-weight: 600; font-size: 12px;
          letter-spacing: 0.04em; text-transform: uppercase;
          color: var(--fh-text-muted) !important;
          margin: 10px 0 4px 2px;
        }
        .fear-history-loading, .fear-history-empty, .fear-history-error {
          color: var(--fh-text-muted) !important;
          margin: 16px 2px; text-align: center;
        }
        .fear-history-loading-wrap {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          padding: 36px 16px;
          min-height: 140px;
        }
        .fear-history-spinner {
          width: 28px;
          height: 28px;
          border: 3px solid rgba(88,101,242,0.2);
          border-top-color: #5865F2;
          border-radius: 50%;
          animation: fear-hist-spin 0.7s linear infinite;
        }
        @keyframes fear-hist-spin { to { transform: rotate(360deg); } }
        .fear-history-loading-text {
          color: var(--fh-text-muted) !important;
          font-size: 13px;
          margin: 0;
        }
        .fear-history-error { color: #F65C5C !important; }

        /* Заголовок таблицы */
        .fear-history-colhead {
          display: grid;
          grid-template-columns: 1.4fr 1.2fr 1.6fr 0.9fr 0.7fr 1fr;
          gap: 10px;
          padding: 6px 14px;
          font-size: 11px; font-weight: 600;
          letter-spacing: 0.04em; text-transform: uppercase;
          color: var(--fh-text-muted) !important;
        }
        .fear-history-colhead span {
          color: var(--fh-text-muted) !important;
        }

        .leaders-list {
          display: flex; flex-direction: column; gap: 6px;
        }

        .fear-history-row {
          display: grid;
          grid-template-columns: 1.4fr 1.2fr 1.6fr 0.9fr 0.7fr 1fr;
          gap: 10px;
          align-items: center;
          padding: 10px 14px;
          background: var(--fh-bg-row);
          border: 1px solid transparent;
          border-radius: 12px;
          cursor: pointer;
          transition: background .12s ease, border-color .12s ease;
          color: var(--fh-text);
        }
        .fear-history-row:hover {
          background: var(--fh-bg-row-hover);
          border-color: var(--fh-border);
        }
        .fear-history-row p {
          margin: 0;
          color: var(--fh-text) !important;
          font-size: 13px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .fear-history-row a {
          color: var(--fh-text) !important;
        }
        .fear-history-row img {
          width: 32px; height: 32px; border-radius: 50%;
          object-fit: cover; flex-shrink: 0;
        }
        .fear-history-cell {
          display: flex; align-items: center; gap: 8px;
          min-width: 0;
        }
        .fear-history-cell--muted p,
        .fear-history-cell--muted {
          color: var(--fh-text-muted) !important;
        }
        .fear-history-status {
          display: inline-flex; align-items: center; gap: 6px;
          font-size: 13px; font-weight: 500;
        }
        .fear-history-status-dot {
          width: 8px; height: 8px; border-radius: 50%;
          flex-shrink: 0;
        }
        .fear-history-status-dot.active { background: #F65C5C; box-shadow: 0 0 0 3px rgba(246,92,92,0.2); }
        .fear-history-status-dot.inactive { background: #22C55E; box-shadow: 0 0 0 3px rgba(34,197,94,0.2); }
        .fear-history-status-dot.expired { background: #A5ACC7; box-shadow: 0 0 0 3px rgba(165,172,199,0.2); }
        .fear-history-status-dot.bought { background: #3B82F6; box-shadow: 0 0 0 3px rgba(59,130,246,0.2); }

        .nav-table-buttons {
          display: flex; justify-content: center; align-items: center;
          gap: 6px; margin-top: 16px;
        }
        .nav-button {
          padding: 7px 12px; border-radius: 8px;
          background: var(--fh-bg-row);
          color: var(--fh-text) !important;
          cursor: pointer;
          border: 1px solid var(--fh-border);
          user-select: none; font-size: 13px;
        }
        .nav-button.nav-filled {
          background: var(--fh-accent);
          border-color: var(--fh-accent);
          color: #fff !important;
        }
        .nav-button.disabled {
          opacity: 0.35;
          pointer-events: none;
        }
        .nav-button.nav-arrow {
          background: transparent;
          border: 1px solid var(--fh-border);
          padding: 6px 10px;
        }

        .fear-history-detail-overlay {
          position: fixed; inset: 0;
          background: rgba(0,0,0,0.55);
          backdrop-filter: saturate(140%) blur(6px);
          z-index: 100000;
          display: grid; place-items: center;
          padding: 16px;
          animation: fh-detail-fade .15s ease;
          --fh-bg: #16171F;
          --fh-bg-elevated: #1C1D28;
          --fh-bg-row: rgba(255,255,255,0.04);
          --fh-bg-row-hover: rgba(255,255,255,0.07);
          --fh-border: rgba(255,255,255,0.08);
          --fh-text: #F0F1F5;
          --fh-text-muted: #8B93A7;
          --fh-accent: #5865F2;
        }
        .fear-history-detail-overlay.fear-history-light {
          --fh-bg: #F5F6FA;
          --fh-bg-elevated: #FFFFFF;
          --fh-bg-row: rgba(0,0,0,0.035);
          --fh-bg-row-hover: rgba(0,0,0,0.06);
          --fh-border: rgba(0,0,0,0.08);
          --fh-text: #1B1E2B;
          --fh-text-muted: #6B7280;
        }
        @keyframes fh-detail-fade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes fh-detail-pop {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .fear-history-detail-modal {
          background: var(--fh-bg);
          color: var(--fh-text);
          border: 1px solid var(--fh-border);
          border-radius: 18px;
          padding: 20px 20px 18px;
          max-width: 420px;
          width: 100%;
          max-height: 85vh;
          overflow-y: auto;
          position: relative;
          box-shadow: 0 20px 50px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.03) inset;
          animation: fh-detail-pop .18s ease;
        }
        .fear-history-detail-modal,
        .fear-history-detail-modal p,
        .fear-history-detail-modal a,
        .fear-history-detail-modal div,
        .fear-history-detail-modal span,
        .fear-history-detail-modal button {
          color: var(--fh-text) !important;
        }
        .fear-detail-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 16px;
          gap: 12px;
        }
        .fear-detail-title-wrap {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }
        .fear-detail-title {
          margin: 0;
          font-weight: 700;
          font-size: 16px;
          letter-spacing: -0.01em;
          color: var(--fh-text) !important;
        }
        .fear-detail-type-badge {
          display: inline-flex;
          align-items: center;
          padding: 3px 8px;
          border-radius: 6px;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.02em;
          text-transform: uppercase;
        }
        .fear-detail-type-badge.ban {
          background: rgba(246, 92, 92, 0.15);
          color: #FCA5A5 !important;
        }
        .fear-detail-type-badge.mute {
          background: rgba(251, 191, 36, 0.15);
          color: #FCD34D !important;
        }
        .fear-history-detail-close {
          flex-shrink: 0;
          width: 32px; height: 32px;
          border-radius: 10px;
          background: var(--fh-bg-row);
          border: 1px solid var(--fh-border);
          display: grid; place-items: center;
          cursor: pointer;
          color: var(--fh-text-muted) !important;
          transition: background .15s ease, color .15s ease, border-color .15s ease;
        }
        .fear-history-detail-close:hover {
          background: var(--fh-bg-row-hover);
          color: var(--fh-text) !important;
          border-color: rgba(165, 172, 199, 0.3);
        }
        .fear-history-detail-close svg {
          width: 16px; height: 16px;
          stroke: currentColor;
          stroke-width: 2;
          stroke-linecap: round;
        }
        .fear-detail-rows {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .fear-detail-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 10px 14px;
          background: var(--fh-bg-row);
          border: 1px solid transparent;
          border-radius: 12px;
          min-height: 42px;
          transition: background .12s ease;
        }
        .fear-detail-row:hover {
          background: var(--fh-bg-row-hover);
        }
        .fear-detail-row-label {
          flex-shrink: 0;
          font-size: 13px;
          font-weight: 500;
          color: var(--fh-text-muted) !important;
          white-space: nowrap;
        }
        .fear-detail-row-value {
          text-align: right;
          font-size: 13px;
          font-weight: 500;
          color: var(--fh-text) !important;
          word-break: break-word;
          min-width: 0;
        }
        .fear-detail-row-value.mono {
          font-variant-numeric: tabular-nums;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 12.5px;
        }
        .fear-detail-person {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          text-decoration: none !important;
          color: var(--fh-text) !important;
          min-width: 0;
        }
        .fear-detail-person:hover .fear-detail-person-name {
          text-decoration: underline;
        }
        .fear-detail-person img {
          width: 24px; height: 24px;
          border-radius: 50%;
          object-fit: cover;
          flex-shrink: 0;
          background: var(--fh-bg-row);
        }
        .fear-detail-person-name {
          font-size: 13px;
          font-weight: 500;
          color: var(--fh-text) !important;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          max-width: 180px;
        }
        .fear-detail-status {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-top: 12px;
          padding: 10px 14px;
          background: var(--fh-bg-row);
          border-radius: 12px;
        }
        .fear-detail-status-dot {
          width: 8px; height: 8px;
          border-radius: 50%;
          flex-shrink: 0;
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--dot-color, #9AA3B8) 25%, transparent);
        }
        .fear-detail-status-text {
          font-size: 13px;
          font-weight: 600;
        }
        .fear-detail-actions {
          display: flex;
          gap: 8px;
          margin-top: 14px;
          flex-wrap: wrap;
        }
        .fear-detail-remove-btn {
          padding: 10px 16px;
          border-radius: 10px;
          border: 1px solid rgba(246, 92, 92, 0.35);
          background: rgba(246, 92, 92, 0.12);
          color: #FCA5A5 !important;
          font-size: 13px;
          font-weight: 600;
          font-family: inherit;
          cursor: pointer;
          transition: background .15s ease, border-color .15s ease, color .15s ease, transform .1s ease;
        }
        .fear-detail-remove-btn:hover {
          background: rgba(246, 92, 92, 0.22);
          border-color: rgba(246, 92, 92, 0.55);
          color: #fff !important;
        }
        .fear-detail-remove-btn.confirm {
          background: rgba(246, 92, 92, 0.35);
          border-color: rgba(246, 92, 92, 0.7);
          color: #fff !important;
        }
        .fear-detail-remove-btn:disabled {
          opacity: 0.55;
          cursor: wait;
        }
        .fear-detail-remove-btn:active:not(:disabled) {
          transform: scale(0.98);
        }
        /* legacy classes kept for safety */
        .block-info-modal-item { margin: 8px 0; }
        .block-info-modal-item-title {
          font-weight: 600; color: var(--fh-text-muted) !important;
          font-size: 0.85rem; margin: 4px 0 2px;
        }
        .block-info-modal-item-content {
          display: flex; align-items: center; gap: 10px;
          color: var(--fh-text) !important;
          text-decoration: none;
        }
        .block-info-modal-item-content img {
          width: 32px; height: 32px; border-radius: 50%;
        }
        .block-info-modal-item-content-name {
          font-weight: 500;
          color: var(--fh-text) !important;
        }
        .modal-title-all {
          text-align: left; font-weight: 700;
          margin: 0; color: var(--fh-text) !important;
        }

        @media (max-width: 720px) {
          .fear-history-colhead { display: none; }
          .fear-history-row {
            grid-template-columns: 1fr 1fr;
            gap: 8px;
          }
        }
      `;
      document.head.appendChild(style);
    }

    // Создаём оверлей
    const overlay = document.createElement('div');
    overlay.id = CONFIG.OVERLAY_ID;

    const modal = document.createElement('div');
    modal.className = 'fear-history-modal';

    // Шапка
    const header = document.createElement('div');
    header.className = 'fear-history-header';
    const title = document.createElement('p');
    title.className = 'fear-history-title';
    title.textContent = mode === 'admin' ? 'Наказания, выданные админом' : 'История наказаний';

    const headerActions = document.createElement('div');
    headerActions.style.cssText = 'display:flex; align-items:center; gap:6px;';

    const copyIdBtn = document.createElement('button');
    copyIdBtn.type = 'button';
    copyIdBtn.className = 'fear-history-icon-btn';
    copyIdBtn.title = 'Скопировать SteamID';
    setBtnIcon(copyIdBtn, 'id');
    copyIdBtn.addEventListener('click', async () => {
      const id = getCurrentUserId();
      if (!id) return;
      try {
        await navigator.clipboard.writeText(id);
        setBtnIcon(copyIdBtn, 'check');
        setTimeout(() => setBtnIcon(copyIdBtn, 'id'), 1000);
      } catch (err) {
        console.warn('[FearHistory] Не удалось скопировать SteamID:', err);
      }
    });

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'fear-history-icon-btn';
    exportBtn.title = 'Экспортировать текущий список в .txt';
    setBtnIcon(exportBtn, 'download');
    exportBtn.addEventListener('click', () => exportCurrentViewAsTxt());

    const themeBtn = document.createElement('button');
    themeBtn.type = 'button';
    themeBtn.className = 'fear-history-icon-btn';
    themeBtn.title = 'Переключить тему окна';
    setBtnIcon(themeBtn, 'moon');
    themeBtn.addEventListener('click', () => toggleTheme(overlay, themeBtn));

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fear-history-close';
    closeBtn.title = 'Закрыть';
    setBtnIcon(closeBtn, 'close');
    closeBtn.addEventListener('click', closeModal);

    headerActions.appendChild(copyIdBtn);
    headerActions.appendChild(exportBtn);
    headerActions.appendChild(themeBtn);
    headerActions.appendChild(closeBtn);

    header.appendChild(title);
    header.appendChild(headerActions);

    // Поиск и фильтры
    const searchBar = document.createElement('div');
    searchBar.className = 'fear-history-search';

    const searchInputWrapper = document.createElement('div');
    searchInputWrapper.className = 'text-input leaderboard-search';
    const svgNS2 = 'http://www.w3.org/2000/svg';
    const searchIcon = document.createElementNS(svgNS2, 'svg');
    searchIcon.setAttribute('width', '20');
    searchIcon.setAttribute('height', '21');
    searchIcon.setAttribute('viewBox', '0 0 20 21');
    searchIcon.setAttribute('fill', 'none');
    const searchPath = document.createElementNS(svgNS2, 'path');
    searchPath.setAttribute('fill-rule', 'evenodd');
    searchPath.setAttribute('clip-rule', 'evenodd');
    searchPath.setAttribute('d', 'M8.75008 3.83333C7.31349 3.83333 5.93574 4.40401 4.91992 5.41984C3.9041 6.43566 3.33341 7.81341 3.33341 9.25C3.33341 10.6866 3.9041 12.0643 4.91992 13.0802C5.93574 14.096 7.31349 14.6667 8.75008 14.6667C10.1867 14.6667 11.5644 14.096 12.5802 13.0802C13.5961 12.0643 14.1667 10.6866 14.1667 9.25C14.1667 7.81341 13.5961 6.43566 12.5802 5.41984C11.5644 4.40401 10.1867 3.83333 8.75008 3.83333ZM1.66675 9.25C1.66684 8.12049 1.93705 7.00738 2.45483 6.00355C2.9726 4.99971 3.72293 4.13424 4.64321 3.47936C5.56349 2.82448 6.62704 2.39917 7.74512 2.23892C8.8632 2.07867 10.0034 2.18812 11.0706 2.55815C12.1377 2.92817 13.101 3.54804 13.8799 4.36603C14.6587 5.18402 15.2307 6.17642 15.5481 7.26043C15.8654 8.34443 15.919 9.48862 15.7042 10.5975C15.4894 11.7064 15.0126 12.7479 14.3134 13.635L17.3567 16.6783C17.5085 16.8355 17.5925 17.046 17.5906 17.2645C17.5887 17.483 17.5011 17.692 17.3466 17.8465C17.1921 18.001 16.9831 18.0887 16.7646 18.0906C16.5461 18.0925 16.3356 18.0085 16.1784 17.8567L13.1351 14.8133C12.0906 15.6367 10.8354 16.1493 9.51319 16.2926C8.19096 16.4359 6.8551 16.204 5.65849 15.6235C4.46189 15.043 3.45288 14.1374 2.74694 13.0102C2.041 11.8831 1.66666 10.58 1.66675 9.25ZM7.91675 6.33333C7.91675 6.11232 8.00455 5.90036 8.16083 5.74408C8.31711 5.5878 8.52907 5.5 8.75008 5.5C9.74464 5.5 10.6985 5.89509 11.4017 6.59835C12.105 7.30161 12.5001 8.25544 12.5001 9.25C12.5001 9.47101 12.4123 9.68297 12.256 9.83925C12.0997 9.99553 11.8878 10.0833 11.6667 10.0833C11.4457 10.0833 11.2338 9.99553 11.0775 9.83925C10.9212 9.68297 10.8334 9.47101 10.8334 9.25C10.8334 8.69746 10.6139 8.16756 10.2232 7.77686C9.83252 7.38616 9.30262 7.16666 8.75008 7.16666C8.52907 7.16666 8.31711 7.07887 8.16083 6.92259C8.00455 6.76631 7.91675 6.55435 7.91675 6.33333Z');
    searchPath.setAttribute('fill', '#A5ACC7');
    searchIcon.appendChild(searchPath);

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = 'Поиск по нику / SteamID...';

    searchInputWrapper.appendChild(searchIcon);
    searchInputWrapper.appendChild(searchInput);

    // Фильтры (сегменты)
    const filterContainer = document.createElement('div');
    filterContainer.className = 'segment-picker';
    filterContainer.style.display = 'flex';
    filterContainer.style.gap = '8px';
    filterContainer.style.marginRight = 'auto';

    const allFilter = createFilterButton('Все', 'all', true);
    const bansFilter = createFilterButton('Баны', 'bans');
    const mutesFilter = createFilterButton('Муты', 'mutes');

    filterContainer.appendChild(allFilter);
    filterContainer.appendChild(bansFilter);
    filterContainer.appendChild(mutesFilter);

    searchBar.appendChild(filterContainer);
    searchBar.appendChild(searchInputWrapper);

    // Контент
    const content = document.createElement('div');
    content.className = 'fear-history-content';

    // Состояния
    let currentPage = 1;
    let currentFilter = 'all';
    let currentQuery = '';
    let debounceTimer = null;
    let lastBans = [];
    let lastMutes = [];

    // ---------- Тема окна (только Chromium: chrome.storage.local) ----------
    function toggleTheme(overlayEl, btn) {
      const isLight = overlayEl.classList.toggle('fear-history-light');
      setBtnIcon(btn, isLight ? 'sun' : 'moon');
      if (HAS_STORAGE) {
        chrome.storage.local.set({ [CONFIG.THEME_STORAGE_KEY]: isLight ? 'light' : 'dark' });
      }
    }

    function applyStoredTheme(overlayEl, btn) {
      if (!HAS_STORAGE) return;
      chrome.storage.local.get([CONFIG.THEME_STORAGE_KEY], (result) => {
        if (chrome.runtime.lastError) return;
        if (result && result[CONFIG.THEME_STORAGE_KEY] === 'light') {
          overlayEl.classList.add('fear-history-light');
          setBtnIcon(btn, 'sun');
        }
      });
    }

    // ---------- Экспорт текущего списка в читаемый .txt ----------
    function exportCurrentViewAsTxt() {
      const statusLabel = (st) =>
        ({ 1: 'Активно', 2: 'Снят админом', 3: 'Куплен разбан/размут', 4: 'Истёк срок' }[Number(st)] || 'Неизвестно');
      const sep = (ch = '=', w = 56) => ch.repeat(w);
      const sid = getCurrentUserId() || '—';
      const filterLabel = currentFilter === 'bans' ? 'Только баны'
        : currentFilter === 'mutes' ? 'Только муты' : 'Все наказания';
      const modeLabel = mode === 'admin' ? 'Наказания, выданные админом' : 'История наказаний игрока';

      const block = (items, typeName) => {
        const out = [];
        out.push('');
        out.push(sep('-'));
        out.push(`${typeName.toUpperCase()} (${items.length})`);
        out.push(sep('-'));
        if (!items.length) {
          out.push('(пусто)');
          return out;
        }
        items.forEach((item, i) => {
          out.push('');
          out.push(`${i + 1}. ${item.name || 'Без ника'}  [${item.steamid || '—'}]`);
          out.push(`   Админ:    ${item.admin || 'Неизвестно'}${item.admin_steamid ? ` [${item.admin_steamid}]` : ''}`);
          out.push(`   Причина:  ${item.reason || '—'}`);
          out.push(`   Статус:   ${statusLabel(item.status)}`);
          out.push(`   Срок:     ${formatDuration(item)}`);
          out.push(`   Дата:     ${formatTimestamp(item.created) || '—'}`);
          if (item.id != null) out.push(`   ID:       ${item.id}`);
        });
        return out;
      };

      const lines = [
        sep('='),
        modeLabel,
        sep('='),
        '',
        `SteamID профиля:  ${sid}`,
        `Фильтр:           ${filterLabel}${currentQuery ? ` · поиск: «${currentQuery}»` : ''}`,
        `Банов:            ${lastBans.length}`,
        `Мутов:            ${lastMutes.length}`,
        `Экспорт:          ${formatTimestamp(Math.floor(Date.now() / 1000)) || new Date().toLocaleString('ru-RU')}`,
      ];

      if (currentFilter !== 'mutes') lines.push(...block(lastBans, 'Баны'));
      if (currentFilter !== 'bans') lines.push(...block(lastMutes, 'Муты'));

      lines.push('');
      lines.push(sep('-'));
      lines.push('FearProject Tools');

      const txt = '\uFEFF' + lines.join('\n');
      const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `fear-history-${sid === '—' ? 'export' : sid}.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    }

    // Функции управления фильтрами
    function setActiveFilter(btn) {
      [allFilter, bansFilter, mutesFilter].forEach(b => b.classList.remove('picked'));
      btn.classList.add('picked');
    }

    function createFilterButton(label, type, active = false) {
      const div = document.createElement('div');
      div.className = 'picker-choose' + (active ? ' picked' : '');
      const p = document.createElement('p');
      p.textContent = label;
      div.appendChild(p);
      div.addEventListener('click', () => {
        setActiveFilter(div);
        currentFilter = type;
        currentPage = 1;
        loadHistory(content, currentPage, currentQuery, currentFilter);
      });
      return div;
    }

    // Кэш для режима "профиль целиком" (пустой поиск).
    // Загрузка двухфазная: сначала 1-я страница каждого типа (быстрый UI),
    // затем фоновая догрузка остальных страниц без блокировки интерфейса.
    let identityBans = null;
    let identityMutes = null;
    let identityTruncated = false;
    let identityLoadingMore = false;
    let identityLoadToken = 0; // инвалидирует устаревшие фоновые догрузки

    function paintIdentityPage(container, page, filter) {
      const bansSource = (filter === 'all' || filter === 'bans') ? (identityBans || []) : [];
      const mutesSource = (filter === 'all' || filter === 'mutes') ? (identityMutes || []) : [];
      const bansTotal = bansSource.length;
      const mutesTotal = mutesSource.length;
      const start = (page - 1) * CONFIG.PAGE_LIMIT;
      const bansPageItems = bansSource.slice(start, start + CONFIG.PAGE_LIMIT);
      const mutesPageItems = mutesSource.slice(start, start + CONFIG.PAGE_LIMIT);

      renderHistory(container, bansPageItems, mutesPageItems, bansTotal, mutesTotal, page, '', filter);

      if (identityLoadingMore) {
        const tip = document.createElement('p');
        tip.className = 'fear-history-empty';
        tip.textContent = 'Подгружаем остальные записи…';
        container.appendChild(tip);
      } else if (identityTruncated) {
        const warn = document.createElement('p');
        warn.className = 'fear-history-empty';
        warn.textContent = 'Показаны не все записи — их слишком много, чтобы загрузить за один раз.';
        container.appendChild(warn);
      }

      if (HAS_BACKGROUND && mode === 'violator' && filter === 'all' && page === 1 && !identityLoadingMore) {
        chrome.runtime.sendMessage({
          type: 'FEAR_BADGE',
          count: bansTotal + mutesTotal,
        }, () => void chrome.runtime.lastError);
      }
    }

    // Быстрая фаза: 1-я страница банов + мутов параллельно.
    // Если один тип упал — всё равно показываем второй + ретраим упавший.
    async function loadIdentityFirstPage(identitySteamId, onPartial) {
      console.time('[FearDiag] wakeBackground');
      wakeBackground().catch(() => {});
      console.timeEnd('[FearDiag] wakeBackground');

      let bansData = { punishments: [], total: 0 };
      let mutesData = { punishments: [], total: 0 };

      // Строго по одному: баны → муты (не долбим API параллельно)
      console.time('[FearDiag] fetch bans page1');
      try {
        bansData = await fetchPunishments(identitySteamId, 1, 1, 1, { priority: true });
      } catch (e) {
        bansData = { punishments: [], total: 0, __err: e };
      }
      console.timeEnd('[FearDiag] fetch bans page1');
      identityBans = filterPunishmentsByRole(bansData.punishments || [], mode, identitySteamId);
      if (typeof onPartial === 'function') onPartial();

      console.time('[FearDiag] fetch mutes page1');
      try {
        mutesData = await fetchPunishments(identitySteamId, 1, 2, 1, { priority: true });
      } catch (e) {
        mutesData = { punishments: [], total: 0, __err: e };
      }
      console.timeEnd('[FearDiag] fetch mutes page1');
      identityMutes = filterPunishmentsByRole(mutesData.punishments || [], mode, identitySteamId);
      if (typeof onPartial === 'function') onPartial();

      console.log('[FearDiag] bansData.total=', bansData.total, 'mutesData.total=', mutesData.total,
        'bansErr=', bansData.__err && bansData.__err.message, 'mutesErr=', mutesData.__err && mutesData.__err.message);

      if (bansData.__err && mutesData.__err) {
        throw bansData.__err || mutesData.__err || new Error('Не удалось загрузить историю');
      }

      return {
        bansTotal: Number(bansData.total) || (identityBans && identityBans.length) || 0,
        mutesTotal: Number(mutesData.total) || (identityMutes && identityMutes.length) || 0,
      };
    }

    // Фоновая догрузка остальных страниц. Не блокирует UI.
    async function loadIdentityRemaining(identitySteamId, bansServerTotal, mutesServerTotal, token, container) {
      identityLoadingMore = true;
      let anyTruncated = false;

      const loadType = async (type, serverTotal, applyItems) => {
        const totalPages = Math.ceil((serverTotal || 0) / CONFIG.PAGE_LIMIT) || 0;
        const pagesToFetch = Math.min(totalPages, CONFIG.MAX_AGGREGATE_PAGES);
        if (pagesToFetch <= 1) {
          if (totalPages > CONFIG.MAX_AGGREGATE_PAGES) anyTruncated = true;
          return;
        }
        if (totalPages > CONFIG.MAX_AGGREGATE_PAGES) anyTruncated = true;

        const pageNumbers = Array.from({ length: pagesToFetch - 1 }, (_, i) => i + 2);
        const pages = await mapPool(pageNumbers, CONFIG.AGGREGATE_CONCURRENCY, async (pageNum) => {
          if (token !== identityLoadToken) return null;
          try {
            return await fetchPunishments(identitySteamId, pageNum, type);
          } catch (err) {
            console.warn('[FearHistory] Страница', pageNum, 'типа', type, 'не загрузилась:', err);
            anyTruncated = true;
            return null;
          }
        });

        if (token !== identityLoadToken) return;

        const extra = [];
        pages.forEach(r => {
          if (r && Array.isArray(r.punishments)) extra.push(...r.punishments);
        });
        if (extra.length) {
          const filtered = filterPunishmentsByRole(extra, mode, identitySteamId);
          applyItems(filtered);
        }
      };

      try {
        await loadType(1, bansServerTotal, (filtered) => {
          identityBans = (identityBans || []).concat(filtered);
        });
        if (token !== identityLoadToken) return;

        await loadType(2, mutesServerTotal, (filtered) => {
          identityMutes = (identityMutes || []).concat(filtered);
        });
      } finally {
        if (token === identityLoadToken) {
          identityLoadingMore = false;
          identityTruncated = anyTruncated;
          // Обновляем UI, если модалка ещё открыта и мы на том же контейнере.
          if (container.isConnected) {
            paintIdentityPage(container, currentPage, currentFilter);
          }
        }
      }
    }

    // Загрузка данных
    async function loadHistory(container, page, query, filter) {
      const userId = getCurrentUserId();
      if (!userId) {
        container.innerHTML = '<p class="fear-history-error">Не удалось определить пользователя.</p>';
        return;
      }

      const trimmedQuery = query.trim();
      container.innerHTML =
        '<div class="fear-history-loading-wrap" role="status" aria-live="polite">' +
        '<div class="fear-history-spinner" aria-hidden="true"></div>' +
        '<p class="fear-history-loading-text">Загрузка истории…</p>' +
        '</div>';

      // ---- Режим "профиль целиком": без ручного поиска ----
      if (!trimmedQuery) {
        try {
          // Уже есть данные в этой сессии модалки — мгновенно.
          if (identityBans !== null && identityMutes !== null) {
            paintIdentityPage(container, page, filter);
            setHistoryExclusive(false);
            try { netSemaphore.resumeLow(); } catch (_) {}
            return;
          }

          // Кэш между открытиями модалки (TTL).
          const storeKey = getIdentityStoreKey(mode, userId);
          const stored = identityHistoryStore.get(storeKey);
          if (stored && (Date.now() - stored.ts < CONFIG.CACHE_TTL)) {
            identityBans = stored.bans;
            identityMutes = stored.mutes;
            identityTruncated = !!stored.truncated;
            identityLoadingMore = false;
            paintIdentityPage(container, page, filter);
            setHistoryExclusive(false);
            try { netSemaphore.resumeLow(); } catch (_) {}
            return;
          }

          setHistoryExclusive(true);
          try {
            identityBans = [];
            identityMutes = [];

            const showWait = (sec) => {
              if (!container.isConnected) return;
              container.innerHTML =
                '<div class="fear-history-loading-wrap" role="status">' +
                '<div class="fear-history-spinner" aria-hidden="true"></div>' +
                '<p class="fear-history-loading-text">Сервер ограничил запросы, жду ' + sec + ' с…</p>' +
                '</div>';
            };
            const showLoading = () => {
              if (!container.isConnected) return;
              container.innerHTML =
                '<div class="fear-history-loading-wrap" role="status">' +
                '<div class="fear-history-spinner" aria-hidden="true"></div>' +
                '<p class="fear-history-loading-text">Загрузка истории…</p>' +
                '</div>';
            };

            let totals = null;
            let lastErr = null;
            for (let attempt = 0; attempt < 4; attempt++) {
              try {
                if (attempt > 0) {
                  const waitSec = 4 + attempt * 3;
                  showWait(waitSec);
                  await new Promise((r) => setTimeout(r, waitSec * 1000));
                  showLoading();
                }
                totals = await loadIdentityFirstPage(userId, () => {
                  if (container.isConnected) paintIdentityPage(container, page, filter);
                });
                lastErr = null;
                break;
              } catch (e) {
                lastErr = e;
                const msg = String(e && e.message ? e.message : e);
                if (!/429|Слишком много/i.test(msg) && !(e && e.status === 429)) throw e;
                noteRateLimit(12000);
                // следующий круг цикла
              }
            }
            if (lastErr || !totals) throw lastErr || new Error('Не удалось загрузить историю');

            if (container.isConnected) paintIdentityPage(container, page, filter);
            identityHistoryStore.set(storeKey, {
              bans: identityBans || [],
              mutes: identityMutes || [],
              truncated: false,
              ts: Date.now(),
            });

            // После первой порции можно чуть ослабить exclusive для фоновой догрузки
            // но low-priority (notif) всё ещё держим, пока needsMore
            const needsMore =
              Math.ceil(totals.bansTotal / CONFIG.PAGE_LIMIT) > 1 ||
              Math.ceil(totals.mutesTotal / CONFIG.PAGE_LIMIT) > 1;

            if (needsMore) {
              const token = ++identityLoadToken;
              loadIdentityRemaining(userId, totals.bansTotal, totals.mutesTotal, token, container).then(() => {
                if (token === identityLoadToken) {
                  identityHistoryStore.set(storeKey, {
                    bans: identityBans || [],
                    mutes: identityMutes || [],
                    truncated: !!identityTruncated,
                    ts: Date.now(),
                  });
                }
              }).finally(() => {
                if (token === identityLoadToken) {
                  setHistoryExclusive(false);
                  try { netSemaphore.resumeLow(); } catch (_) {}
                }
              });
            } else {
              setHistoryExclusive(false);
              try { netSemaphore.resumeLow(); } catch (_) {}
            }
          } catch (e) {
            setHistoryExclusive(false);
            try { netSemaphore.resumeLow(); } catch (_) {}
            throw e;
          }
        } catch (err) {
          console.error('[FearHistory] Ошибка загрузки:', err);
          const msg = (err && err.message) ? String(err.message) : '';
          let hint = 'Ошибка загрузки истории.';
          if (/429|Слишком много/i.test(msg)) {
            hint = 'Сервер временно ограничил запросы. Подождите несколько секунд и нажмите «Повторить».';
          } else if (/timeout|Timeout|Таймаут/i.test(msg)) {
            hint = 'Сервер не ответил вовремя.';
          } else if (/Extension context invalidated|message port closed|Receiving end does not exist/i.test(msg)) {
            hint = 'Service worker перезапустился. Нажмите «Повторить» или обновите страницу.';
          } else if (/401|403|Нет доступа/i.test(msg)) {
            hint = 'Нет доступа — нужна авторизация / права админа.';
          } else if (msg) {
            hint = msg.length > 140 ? 'Ошибка загрузки истории.' : msg;
          }
          container.innerHTML = '';
          const errP = document.createElement('p');
          errP.className = 'fear-history-error';
          errP.textContent = hint;
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'fear-history-icon-btn';
          retry.textContent = 'Повторить';
          retry.style.display = 'block';
          retry.style.margin = '12px auto 0';
          retry.addEventListener('click', () => {
            identityBans = null;
            identityMutes = null;
            identityHistoryStore.delete(getIdentityStoreKey(mode, userId));
            loadHistory(container, page, query, filter);
          });
          container.appendChild(errP);
          container.appendChild(retry);
        }
        return;
      }

      // ---- Режим свободного поиска по нику/SteamID (без ролевого фильтра) ----
      try {
        await wakeBackground();
        const tasks = [];
        if (filter === 'all' || filter === 'bans') {
          tasks.push(fetchPunishments(trimmedQuery, page, 1));
        } else {
          tasks.push(Promise.resolve({ total: 0, punishments: [] }));
        }
        if (filter === 'all' || filter === 'mutes') {
          tasks.push(fetchPunishments(trimmedQuery, page, 2));
        } else {
          tasks.push(Promise.resolve({ total: 0, punishments: [] }));
        }

        const settled = await Promise.allSettled(tasks);
        const bansData = settled[0].status === 'fulfilled'
          ? settled[0].value
          : { total: 0, punishments: [] };
        const mutesData = settled[1].status === 'fulfilled'
          ? settled[1].value
          : { total: 0, punishments: [] };

        if (settled[0].status === 'rejected' && settled[1].status === 'rejected') {
          throw settled[0].reason || settled[1].reason;
        }

        const bansItems = Array.isArray(bansData.punishments) ? bansData.punishments : [];
        const mutesItems = Array.isArray(mutesData.punishments) ? mutesData.punishments : [];

        if (page > 1 && bansItems.length === 0 && mutesItems.length === 0) {
          console.warn('[FearHistory] Страница', page, 'пришла пустой — возвращаемся на страницу 1');
          currentPage = 1;
          await loadHistory(container, 1, query, filter);
          return;
        }

        renderHistory(container, bansItems, mutesItems, bansData.total, mutesData.total, page, trimmedQuery, filter);
      } catch (err) {
        console.error('[FearHistory] Ошибка загрузки:', err);
        const msg = (err && err.message) ? String(err.message) : '';
        container.innerHTML = '';
        const errP = document.createElement('p');
        errP.className = 'fear-history-error';
        errP.textContent = msg && msg.length < 140 ? msg : 'Ошибка загрузки истории. Попробуйте позже.';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'fear-history-icon-btn';
        retry.textContent = 'Повторить';
        retry.style.display = 'block';
        retry.style.margin = '12px auto 0';
        retry.addEventListener('click', () => loadHistory(container, page, query, filter));
        container.appendChild(errP);
        container.appendChild(retry);
      }
    }


    function renderHistory(container, bans, mutes, bansTotal, mutesTotal, page, query, filter) {
      lastBans = bans;
      lastMutes = mutes;
      container.innerHTML = '';

      let totalPages = Math.max(Math.ceil(bansTotal / CONFIG.PAGE_LIMIT), Math.ceil(mutesTotal / CONFIG.PAGE_LIMIT));
      const hasContent = bans.length > 0 || mutes.length > 0;

      // Если для текущей страницы ничего не пришло, не доверяем "total"
      // от сервера дальше текущей страницы — иначе пагинация предлагает
      // перейти на страницы, которые заведомо тоже окажутся пустыми
      // (или вовсе вызовут рассинхрон состояния модалки).
      if (!hasContent) {
        totalPages = Math.min(totalPages, page);
      }

      const frag = document.createDocumentFragment();

      if (bans.length > 0 && (filter === 'all' || filter === 'bans')) {
        const title = document.createElement('div');
        title.className = 'fear-history-section-title';
        title.textContent = 'Баны';
        frag.appendChild(title);
        frag.appendChild(createColumnHeader());

        const list = document.createElement('div');
        list.className = 'leaders-list';
        const listFrag = document.createDocumentFragment();
        bans.forEach(ban => {
          const { text, color } = getPunishmentStatusInfo(ban, 'ban');
          listFrag.appendChild(createPunishmentRow(ban, color, text, 'Бан'));
        });
        list.appendChild(listFrag);
        frag.appendChild(list);
      }

      if (mutes.length > 0 && (filter === 'all' || filter === 'mutes')) {
        const title = document.createElement('div');
        title.className = 'fear-history-section-title';
        title.textContent = 'Муты';
        frag.appendChild(title);
        frag.appendChild(createColumnHeader());

        const list = document.createElement('div');
        list.className = 'leaders-list';
        const listFrag = document.createDocumentFragment();
        mutes.forEach(mute => {
          const { text, color } = getPunishmentStatusInfo(mute, 'mute');
          listFrag.appendChild(createPunishmentRow(mute, color, text, 'Мут'));
        });
        list.appendChild(listFrag);
        frag.appendChild(list);
      }

      container.appendChild(frag);

      if (bans.length === 0 && mutes.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'fear-history-empty';
        empty.textContent = 'Наказаний не найдено.';
        container.appendChild(empty);
      }

      if (totalPages > 1) {
        container.appendChild(createPagination(page, totalPages, (newPage) => {
          currentPage = newPage;
          loadHistory(container, newPage, query, filter);
          container.parentElement.scrollTop = 0;
        }));
      }

      // Применяем локальный поиск, если есть query
      if (query.trim()) {
        applyLocalFilter(container, query);
      }
    }

    function formatDuration(item) {
      // length/duration обычно в секундах; 0 = навсегда
      const raw = item.length ?? item.duration ?? item.time ?? null;
      if (raw == null || raw === '') return '—';
      const sec = Number(raw);
      if (!Number.isFinite(sec) || sec <= 0) return 'Навсегда';
      const mins = Math.round(sec / 60);
      if (mins < 60) return `${mins} мин.`;
      const hours = Math.round(mins / 60);
      if (hours < 24) return `${hours} ч.`;
      const days = Math.round(hours / 24);
      if (days < 30) return `${days} дн.`;
      const months = Math.round(days / 30);
      if (months < 12) return `${months} мес.`;
      return `${Math.round(months / 12)} г.`;
    }

    function createPersonCell(name, steamid, avatar, fallbackAvatar) {
      const cell = document.createElement('div');
      cell.className = 'fear-history-cell';
      const img = document.createElement('img');
      img.src = avatar || fallbackAvatar;
      img.loading = 'lazy';
      img.alt = '';
      const p = document.createElement('p');
      p.textContent = name || steamid || '—';
      if (steamid) {
        const a = document.createElement('a');
        a.href = `/profile/${steamid}`;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = 'Открыть профиль';
        a.style.display = 'flex';
        a.style.alignItems = 'center';
        a.style.gap = '8px';
        a.style.minWidth = '0';
        a.appendChild(img);
        a.appendChild(p);
        cell.appendChild(a);
      } else {
        cell.appendChild(img);
        cell.appendChild(p);
      }
      return cell;
    }

    // Статусы как на официальном бан/мут-листе:
    // 1 — активен, 2 — снят админом, 3 — куплен разбан/размут, 4 — истёк срок
    function getPunishmentStatusInfo(item, kind) {
      const s = Number(item && item.status);
      const isMute = kind === 'mute' || kind === 'Мут';
      if (s === 1) {
        return { text: isMute ? 'Замучен' : 'Забанен', color: '#F65C5C', dot: 'active' };
      }
      if (s === 2) {
        return { text: isMute ? 'Размучен' : 'Разбанен', color: '#22C55E', dot: 'inactive' };
      }
      if (s === 3) {
        return { text: isMute ? 'Куплен размут' : 'Куплен разбан', color: '#3B82F6', dot: 'bought' };
      }
      if (s === 4) {
        return { text: 'Истёк срок', color: '#A5ACC7', dot: 'expired' };
      }
      return { text: 'Неизвестно', color: '#9AA3B8', dot: 'inactive' };
    }

    function createPunishmentRow(item, color, statusText, type) {
      const row = document.createElement('div');
      row.className = 'fear-history-row';
      const searchStr = [item.name, item.steamid, item.admin, item.reason, type].join(' ').toLowerCase();
      row.dataset.search = searchStr;

      const defaultAv = 'https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg';
      const adminAv = 'https://avatars.steamstatic.com/019dc305659afb53059bddb249bf2d68da8a0d26_medium.jpg';

      // Игрок
      const player = createPersonCell(item.name, item.steamid, item.avatar, defaultAv);

      // Админ
      const admin = createPersonCell(item.admin || 'Админ', item.admin_steamid, item.admin_avatar, adminAv);

      // Причина
      const reason = document.createElement('div');
      reason.className = 'fear-history-cell';
      const reasonP = document.createElement('p');
      reasonP.textContent = `${type} • ${item.reason || '—'}`;
      reasonP.title = item.reason || '';
      reason.appendChild(reasonP);

      // Статус
      const status = document.createElement('div');
      status.className = 'fear-history-cell';
      const statusWrap = document.createElement('span');
      statusWrap.className = 'fear-history-status';
      const dot = document.createElement('span');
      const info = getPunishmentStatusInfo(item, type === 'Мут' ? 'mute' : 'ban');
      dot.className = `fear-history-status-dot ${info.dot}`;
      const statusP = document.createElement('p');
      statusP.textContent = statusText || info.text;
      statusP.style.color = color || info.color;
      statusWrap.appendChild(dot);
      statusWrap.appendChild(statusP);
      status.appendChild(statusWrap);

      // Срок
      const duration = document.createElement('div');
      duration.className = 'fear-history-cell fear-history-cell--muted';
      const durP = document.createElement('p');
      durP.textContent = formatDuration(item);
      duration.appendChild(durP);

      // Дата
      const date = document.createElement('div');
      date.className = 'fear-history-cell fear-history-cell--muted';
      const dateP = document.createElement('p');
      dateP.textContent = formatTimestamp(item.created);
      date.appendChild(dateP);

      row.appendChild(player);
      row.appendChild(admin);
      row.appendChild(reason);
      row.appendChild(status);
      row.appendChild(duration);
      row.appendChild(date);

      row.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        showDetailModal(item, type);
      });

      return row;
    }

    function createColumnHeader() {
      const head = document.createElement('div');
      head.className = 'fear-history-colhead';
      ['Игрок', 'Админ', 'Причина', 'Статус', 'Срок', 'Дата'].forEach((label) => {
        const s = document.createElement('span');
        s.textContent = label;
        head.appendChild(s);
      });
      return head;
    }

    function formatTimestamp(ts) {
      if (!ts) return '';
      try {
        const d = new Date(ts * 1000);
        const pad = n => String(n).padStart(2, '0');
        return `${pad(d.getDate())}.${pad(d.getMonth()+1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      } catch {
        return '';
      }
    }

    // Модалка деталей
    function showDetailModal(item, type) {
      const old = document.getElementById(CONFIG.DETAIL_ID);
      if (old) old.remove();

      const isMute = type === 'Мут';
      const defaultAv = 'https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg';
      const adminAv = 'https://avatars.steamstatic.com/019dc305659afb53059bddb249bf2d68da8a0d26_medium.jpg';

      const overlay = document.createElement('div');
      overlay.id = CONFIG.DETAIL_ID;
      overlay.className = 'fear-history-detail-overlay';
      const mainOverlay = document.getElementById(CONFIG.OVERLAY_ID);
      if (mainOverlay && mainOverlay.classList.contains('fear-history-light')) {
        overlay.classList.add('fear-history-light');
      }

      const modal = document.createElement('div');
      modal.className = 'fear-history-detail-modal';

      // --- Header ---
      const header = document.createElement('div');
      header.className = 'fear-detail-header';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'fear-detail-title-wrap';
      const titleEl = document.createElement('p');
      titleEl.className = 'fear-detail-title';
      titleEl.textContent = 'Подробнее';
      const typeBadge = document.createElement('span');
      typeBadge.className = 'fear-detail-type-badge ' + (isMute ? 'mute' : 'ban');
      typeBadge.textContent = isMute ? 'Мут' : 'Бан';
      titleWrap.appendChild(titleEl);
      titleWrap.appendChild(typeBadge);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'fear-history-detail-close';
      closeBtn.setAttribute('aria-label', 'Закрыть');
      closeBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
      closeBtn.onclick = () => overlay.remove();

      header.appendChild(titleWrap);
      header.appendChild(closeBtn);

      // --- Helpers ---
      const formatTs = (ts) => {
        if (ts == null || ts === '' || ts === 0) return null;
        const n = Number(ts);
        if (!Number.isFinite(n) || n <= 0) return null;
        // epoch / near-epoch = permanent or unset
        if (n < 86400) return null;
        try {
          const d = new Date(n > 1e12 ? n : n * 1000);
          if (d.getFullYear() < 2000) return null;
          const pad = (x) => String(x).padStart(2, '0');
          return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        } catch {
          return null;
        }
      };

      const rows = document.createElement('div');
      rows.className = 'fear-detail-rows';

      const addRow = (label, valueNodeOrText, opts = {}) => {
        const row = document.createElement('div');
        row.className = 'fear-detail-row';
        const lbl = document.createElement('span');
        lbl.className = 'fear-detail-row-label';
        lbl.textContent = label;
        const val = document.createElement('span');
        val.className = 'fear-detail-row-value' + (opts.mono ? ' mono' : '');
        if (typeof valueNodeOrText === 'string' || typeof valueNodeOrText === 'number') {
          // free-text from admins — textContent only (XSS-safe)
          val.textContent = String(valueNodeOrText);
        } else if (valueNodeOrText) {
          val.appendChild(valueNodeOrText);
        } else {
          val.textContent = '—';
        }
        row.appendChild(lbl);
        row.appendChild(val);
        rows.appendChild(row);
        return row;
      };

      const makePerson = (name, steamid, avatar, fallbackAv) => {
        const a = document.createElement(steamid ? 'a' : 'span');
        a.className = 'fear-detail-person';
        if (steamid) {
          a.href = `/profile/${steamid}`;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        const img = document.createElement('img');
        img.src = avatar || fallbackAv;
        img.loading = 'lazy';
        img.alt = '';
        img.onerror = () => { img.src = fallbackAv; };
        const nm = document.createElement('span');
        nm.className = 'fear-detail-person-name';
        nm.textContent = name || steamid || '—';
        nm.title = name || steamid || '';
        a.appendChild(img);
        a.appendChild(nm);
        return a;
      };

      // ID
      addRow('ID блокировки', item.id != null ? String(item.id) : '—', { mono: true });

      // Причина
      addRow('Причина', item.reason || '—');

      // Нарушитель
      addRow('Нарушитель', makePerson(
        item.name || item.steamid,
        item.steamid,
        item.avatar,
        defaultAv
      ));

      // Администратор (кто выдал)
      addRow('Администратор', makePerson(
        item.admin || item.admin_name || 'Админ',
        item.admin_steamid,
        item.admin_avatar,
        adminAv
      ));

      // Даты
      const createdStr = formatTs(item.created) || '—';
      let expiresRaw = item.expires;
      if (expiresRaw == null && item.duration && item.created) {
        expiresRaw = Number(item.created) + Number(item.duration);
      }
      const expiresStr = formatTs(expiresRaw);
      const isPermanent = !expiresStr && Number(item.status) === 1;
      addRow(isMute ? 'Дата мута' : 'Дата бана', createdStr, { mono: true });
      addRow(
        isMute ? 'Дата размута' : 'Дата разбана',
        expiresStr || (isPermanent ? 'Навсегда' : (Number(item.status) === 4 ? 'Истёк' : '—')),
        { mono: !!expiresStr }
      );

      // Кто снял наказание (status 2 = снят админом, или есть unpunish-поля)
      const unpunishName =
        item.unpunish_admin_name ||
        item.unpunish_admin ||
        item.unban_admin ||
        item.removed_by ||
        item.unban_admin_name ||
        null;
      const unpunishSid =
        item.unpunish_admin_steamid ||
        item.unban_admin_steamid ||
        item.removed_by_steamid ||
        null;
      const unpunishAvatar =
        item.unpunish_admin_avatar ||
        item.unban_admin_avatar ||
        item.removed_by_avatar ||
        null;
      const statusNum = Number(item && item.status);
      const showUnpunishAdmin =
        unpunishName ||
        unpunishSid ||
        statusNum === 2;

      if (showUnpunishAdmin) {
        addRow(
          isMute ? 'Кто размутил' : 'Кто разбанил',
          makePerson(
            unpunishName || (statusNum === 2 ? 'Админ' : '—'),
            unpunishSid,
            unpunishAvatar,
            adminAv
          )
        );
      }

      // Статус
      const st = getPunishmentStatusInfo(item, isMute ? 'mute' : 'ban');
      const statusRow = document.createElement('div');
      statusRow.className = 'fear-detail-status';
      const dot = document.createElement('span');
      dot.className = 'fear-detail-status-dot';
      dot.style.background = st.color;
      dot.style.setProperty('--dot-color', st.color);
      const text = document.createElement('span');
      text.className = 'fear-detail-status-text';
      text.textContent = st.text;
      text.style.color = st.color;
      statusRow.appendChild(dot);
      statusRow.appendChild(text);

      modal.appendChild(header);
      modal.appendChild(rows);
      modal.appendChild(statusRow);

      // Кнопка Разбан / Размут — только для активных
      const isActive = statusNum === 1;
      const canRemove = isActive && item && item.id != null;
      if (canRemove) {
        const actions = document.createElement('div');
        actions.className = 'fear-detail-actions';

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'fear-detail-remove-btn';
        removeBtn.textContent = isMute ? 'Размут' : 'Разбан';
        removeBtn.title = isMute ? 'Снять мут' : 'Снять бан';

        let armed = false;
        let armTimer = null;
        removeBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (removeBtn.disabled) return;

          if (!armed) {
            armed = true;
            removeBtn.classList.add('confirm');
            removeBtn.textContent = isMute ? 'Точно размутить?' : 'Точно разбанить?';
            armTimer = setTimeout(() => {
              armed = false;
              removeBtn.classList.remove('confirm');
              removeBtn.textContent = isMute ? 'Размут' : 'Разбан';
            }, 4000);
            return;
          }

          if (armTimer) clearTimeout(armTimer);
          removeBtn.disabled = true;
          removeBtn.classList.remove('confirm');
          removeBtn.textContent = isMute ? 'Размучиваем…' : 'Разбаниваем…';

          try {
            await submitRemovePunishment(item.id);
            showToast(isMute ? 'Мут снят' : 'Бан снят', 'success');
            item.status = 2;
            text.textContent = isMute ? 'Размучен' : 'Разбанен';
            text.style.color = '#22C55E';
            dot.style.background = '#22C55E';
            dot.style.setProperty('--dot-color', '#22C55E');
            actions.remove();
            // Добавляем строку «кто снял»
            try {
              const mySid =
                (typeof resolveMySteamId === 'function' && resolveMySteamId()) ||
                null;
              const myName = 'Вы';
              item.unpunish_admin = myName;
              item.unpunish_admin_name = myName;
              if (mySid) item.unpunish_admin_steamid = mySid;
              addRow(
                isMute ? 'Кто размутил' : 'Кто разбанил',
                makePerson(myName, mySid, null, adminAv)
              );
            } catch { /* ignore */ }
            try {
              const sid = String(item.steamid || getCurrentUserId() || '');
              for (const key of identityHistoryStore.keys()) {
                if (sid && (key.endsWith(`:${sid}`) || key.includes(sid))) {
                  identityHistoryStore.delete(key);
                }
              }
              if (sid) activePunishCache.delete(sid);
              const wrap = document.getElementById(ACTIVE_PUNISH_WRAP_ID);
              if (wrap) wrap.remove();
              if (typeof injectActivePunishment === 'function') {
                setTimeout(() => { try { injectActivePunishment(); } catch (_) {} }, 300);
              }
            } catch { /* ignore */ }
          } catch (err) {
            console.error('[FearHistory] remove punishment:', err);
            showToast(err.message || 'Не удалось снять наказание', 'error');
            removeBtn.disabled = false;
            armed = false;
            removeBtn.textContent = isMute ? 'Размут' : 'Разбан';
          }
        });

        actions.appendChild(removeBtn);
        modal.appendChild(actions);
      }

      overlay.appendChild(modal);
      document.body.appendChild(overlay);

      const closeDetail = () => {
        overlay.remove();
        document.removeEventListener('keydown', onKey);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') closeDetail();
      };
      closeBtn.onclick = closeDetail;
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeDetail();
      });
      document.addEventListener('keydown', onKey);
    }

    // Пагинация
    function createPagination(current, total, onChange) {
      const container = document.createElement('div');
      container.className = 'nav-table-buttons';

      const prev = document.createElement('div');
      prev.className = 'nav-button nav-arrow' + (current === 1 ? ' disabled' : '');
      prev.innerHTML = `<svg width="20" height="20" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M6.91086 10.5892C6.75463 10.4329 6.66687 10.221 6.66687 10C6.66687 9.77903 6.75463 9.56711 6.91086 9.41083L11.625 4.69667C11.7019 4.61708 11.7939 4.55359 11.8955 4.50992C11.9972 4.46624 12.1065 4.44325 12.2172 4.44229C12.3278 4.44133 12.4376 4.46242 12.54 4.50432C12.6424 4.54622 12.7354 4.60809 12.8137 4.68634C12.8919 4.76458 12.9538 4.85763 12.9957 4.96004C13.0376 5.06245 13.0587 5.17219 13.0577 5.28284C13.0568 5.39348 13.0338 5.50283 12.9901 5.6045C12.9464 5.70617 12.883 5.79813 12.8034 5.875L8.67836 10L12.8034 14.125C12.9552 14.2822 13.0392 14.4927 13.0373 14.7112C13.0354 14.9297 12.9477 15.1387 12.7932 15.2932C12.6387 15.4477 12.4297 15.5353 12.2112 15.5372C11.9927 15.5391 11.7822 15.4551 11.625 15.3033L6.91086 10.5892Z" fill="white"/></svg>`;
      if (current > 1) {
        prev.onclick = () => onChange(current - 1);
      }

      const mid = document.createElement('div');
      mid.className = 'nav-buttons';
      mid.style.display = 'flex';
      mid.style.gap = '6px';

      const maxVisible = 5;
      let start = Math.max(1, current - 2);
      let end = Math.min(total, start + maxVisible - 1);
      if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);

      for (let i = start; i <= end; i++) {
        const btn = document.createElement('div');
        btn.className = 'nav-button' + (i === current ? ' nav-filled' : '');
        btn.textContent = String(i);
        if (i !== current) {
          btn.onclick = () => onChange(i);
        }
        mid.appendChild(btn);
      }

      const next = document.createElement('div');
      next.className = 'nav-button nav-arrow' + (current === total ? ' disabled' : '');
      next.innerHTML = `<svg width="20" height="20" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M13.0892 9.41086C13.2454 9.56713 13.3332 9.77906 13.3332 10C13.3332 10.221 13.2454 10.4329 13.0892 10.5892L8.375 15.3034C8.29813 15.383 8.20617 15.4464 8.1045 15.4901C8.00283 15.5338 7.89348 15.5568 7.78284 15.5577C7.67219 15.5587 7.56245 15.5376 7.46004 15.4957C7.35763 15.4538 7.26458 15.3919 7.18634 15.3137C7.10809 15.2354 7.04622 15.1424 7.00432 15.04C6.96242 14.9376 6.94133 14.8278 6.94229 14.7172C6.94325 14.6065 6.96624 14.4972 7.00992 14.3955C7.05359 14.2939 7.11708 14.2019 7.19667 14.125L11.3217 10L7.19667 5.87503C7.04487 5.71786 6.96087 5.50736 6.96277 5.28886C6.96467 5.07036 7.05231 4.86135 7.20682 4.70685C7.36133 4.55234 7.57034 4.4647 7.78883 4.4628C8.00733 4.4609 8.21783 4.5449 8.375 4.6967L13.0892 9.41086Z" fill="white"/></svg>`;
      if (current < total) {
        next.onclick = () => onChange(current + 1);
      }

      container.appendChild(prev);
      container.appendChild(mid);
      container.appendChild(next);
      return container;
    }

    // Локальный фильтр по введённому тексту
    function applyLocalFilter(container, query) {
      const rows = container.querySelectorAll('.fear-history-row');
      const sections = container.querySelectorAll('.fear-history-section-title');
      const lists = container.querySelectorAll('.leaders-list');
      const lowerQuery = query.toLowerCase().trim();

      // Сначала показываем все секции
      sections.forEach(el => el.style.display = '');
      lists.forEach(el => el.style.display = '');

      let anyVisible = false;
      const listItemCount = new Map();

      rows.forEach(row => {
        const searchData = row.dataset.search || '';
        const visible = lowerQuery === '' || searchData.includes(lowerQuery);
        row.style.display = visible ? '' : 'none';
        if (visible) {
          anyVisible = true;
          const parent = row.parentElement;
          if (parent && parent.classList.contains('leaders-list')) {
            listItemCount.set(parent, (listItemCount.get(parent) || 0) + 1);
          }
        }
      });

      // Скрываем секции без видимых строк
      lists.forEach(list => {
        const count = listItemCount.get(list) || 0;
        if (count === 0) {
          list.style.display = 'none';
          const prev = list.previousElementSibling;
          if (prev && prev.classList.contains('fear-history-section-title')) {
            prev.style.display = 'none';
          }
        } else {
          list.style.display = '';
          const prev = list.previousElementSibling;
          if (prev && prev.classList.contains('fear-history-section-title')) {
            prev.style.display = '';
          }
        }
      });

      // Если ничего не видно, показываем сообщение
      const existingEmpty = container.querySelector('.fear-history-empty.local');
      if (!anyVisible && lowerQuery !== '') {
        if (!existingEmpty) {
          const msg = document.createElement('p');
          msg.className = 'fear-history-empty local';
          msg.textContent = 'Ничего не найдено.';
          container.appendChild(msg);
        }
      } else {
        if (existingEmpty) existingEmpty.remove();
      }
    }

    // ---------- Сборка модалки ----------
    modal.appendChild(header);
    modal.appendChild(searchBar);
    modal.appendChild(content);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    // Функция закрытия
    function closeModal() {
      document.removeEventListener('keydown', keyHandler);
      overlay.classList.remove('open');
      // Отпускаем сеть: фоновые poll'ы снова могут ходить
      try { identityLoadToken++; } catch (_) {}
      setHistoryExclusive(false);
      try { netSemaphore.resumeLow(); } catch (_) {}
      setTimeout(() => overlay.remove(), 150);
    }

    function keyHandler(e) {
      if (e.key === 'Escape') closeModal();
    }

    document.addEventListener('keydown', keyHandler);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });

    // Загружаем первую страницу
    loadHistory(content, currentPage, '', currentFilter);

    // Поиск с debounce
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        currentQuery = searchInput.value.trim();
        currentPage = 1;
        loadHistory(content, currentPage, currentQuery, currentFilter);
      }, CONFIG.DEBOUNCE_DELAY);
    });

    // Применяем сохранённую тему окна
    applyStoredTheme(overlay, themeBtn);

    // Показываем модалку с анимацией
    requestAnimationFrame(() => {
      overlay.classList.add('open');
    });
  };

  // ---------- Тост-уведомления ----------
  function showToast(message, type = 'success') {
    const existing = document.getElementById('fear-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'fear-toast';
    const isSuccess = type === 'success';
    const bg = isSuccess ? 'rgba(22,163,74,0.92)' : 'rgba(220,38,38,0.92)';
    const border = isSuccess ? 'rgba(34,197,94,0.4)' : 'rgba(246,92,92,0.4)';
    toast.style.cssText = `
      position: fixed; bottom: 24px; right: 24px;
      background: ${bg}; color: #fff;
      padding: 11px 18px; border-radius: 12px;
      border: 1px solid ${border};
      font-weight: 600; font-size: 13.5px;
      box-shadow: 0 8px 28px rgba(0,0,0,0.4);
      z-index: 100004;
      opacity: 0; transform: translateY(8px);
      transition: opacity .2s ease, transform .2s ease;
      max-width: 320px;
      pointer-events: none;
      backdrop-filter: blur(4px);
    `;
    toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      setTimeout(() => toast.remove(), 200);
    }, 3500);
  }

  // ---------- Отправка наказания через background (обход CORS) ----------
  async function submitPunishment(type, targetSteamId, reason, durationSeconds) {
    if (!HAS_BACKGROUND) {
      throw new Error('Background недоступен (функция работает только в Chromium-браузерах).');
    }

    // Как на /admin/punishments:
    // punish_type: 0 = бан, 1 = мут, 2 = чат-мут
    // duration: секунды (минуты * 60), 0 = навсегда
    const payload = {
      steamid: String(targetSteamId),
      reason: String(reason).trim(),
      duration: Math.max(0, Math.trunc(Number(durationSeconds) || 0)),
      punish_type: type === 'ban' ? 0 : type === 'chatmute' ? 2 : 1,
    };

    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({
        type: 'FEAR_ACTION',
        url: CONFIG.CREATE_PUNISHMENT_ENDPOINT,
        method: CONFIG.CREATE_PUNISHMENT_METHOD,
        payload,
      }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response) {
          reject(new Error('Пустой ответ от background.'));
          return;
        }
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            reject(new Error('Недостаточно прав — вы не администратор.'));
            return;
          }
          const serverMsg = response.data && (
            response.data.message ||
            response.data.error ||
            (typeof response.data === 'string' ? response.data : null)
          );
          reject(new Error(serverMsg || response.error || `HTTP ${response.status}: ${response.statusText}`));
          return;
        }
        // После выдачи наказания сбрасываем кэш истории этого профиля
        try {
          invalidateCache('punishments:');
          invalidateCache('get:');
          const sid = String(targetSteamId);
          for (const key of identityHistoryStore.keys()) {
            if (key.endsWith(`:${sid}`) || key.includes(sid)) identityHistoryStore.delete(key);
          }
          activePunishCache.delete(sid);
          // Обновить бейдж на профиле
          const wrap = document.getElementById(ACTIVE_PUNISH_WRAP_ID);
          if (wrap) wrap.remove();
          if (typeof injectActivePunishment === 'function') {
            setTimeout(() => { try { injectActivePunishment(); } catch (_) {} }, 400);
          }
        } catch { /* ignore */ }
        // Следим за разбаном/размутом «моего» наказания
        try {
          if (typeof trackIssuedPunishment === 'function') {
            trackIssuedPunishment({
              id: response.data && (response.data.id || response.data.punishment_id),
              steamid: targetSteamId,
              name: '',
              reason: payload.reason,
              kind: type === 'ban' ? 'ban' : 'mute',
            });
          }
        } catch (_) {}
        resolve(response.data);
      });
    });
  }

  // ---------- Снятие наказания (разбан / размут) ----------
  async function submitRemovePunishment(punishmentId) {
    if (!HAS_BACKGROUND) {
      throw new Error('Background недоступен (функция работает только в Chromium-браузерах).');
    }
    const id = encodeURIComponent(String(punishmentId));
    const url = `${CONFIG.REMOVE_PUNISHMENT_ENDPOINT}/${id}`;

    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({
        type: 'FEAR_ACTION',
        url,
        method: 'DELETE',
      }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response) {
          reject(new Error('Пустой ответ от background.'));
          return;
        }
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            reject(new Error('Недостаточно прав — вы не администратор.'));
            return;
          }
          if (response.status === 404) {
            reject(new Error('Наказание не найдено (уже снято?).'));
            return;
          }
          const serverMsg = response.data && (
            response.data.message ||
            response.data.error ||
            (typeof response.data === 'string' ? response.data : null)
          );
          reject(new Error(serverMsg || response.error || `HTTP ${response.status}: ${response.statusText}`));
          return;
        }
        try {
          invalidateCache('punishments:');
          invalidateCache('get:');
        } catch { /* ignore */ }
        resolve(response.data);
      });
    });
  }

  // ---------- Модальное окно «Выдать наказание» (бан / мут / чат-мут) ----------
  // ============================================================
  // Шаблоны причин наказаний (правьте здесь)
  // ban  — только для банов
  // mute — для голосового мута и чат-мута (общие)
  // title — заголовок в списке, text — что подставится в поле причины
  // ============================================================
  // Шаблоны по реальным причинам с /bans и правилам /rules (раздел «Основные» + частые муты)
  const PUNISH_REASON_TEMPLATES = {
    ban: [
      // 1.1 — читы за последние 72ч
      { title: '1.1 Использование читов', text: 'Игрок использовал читы' },
      // 1.2 — хранение / подписки
      { title: '1.2 Хранение читов', text: 'Использование/хранение читов' },
      // 1.3 — проверка
      { title: '1.3 Отказ от проверки', text: 'Отказ от проверки' },
      { title: '1.3 Выход после вызова', text: 'Выход с сервера после вызова на проверку' },
      { title: '1.3 Не указал Discord / соцсеть', text: 'Игрок не указал социальную сеть' },
      // 1.4 — обход
      { title: '1.4 Обход блокировки', text: 'Обход блокировки' },
      // частая авто-причина с /bans
      { title: 'Haron Anti-Cheat', text: 'Haron Anti-Cheat' },
    ],
    mute: [
      // реальные формулировки с вкладки «Муты»
      { title: 'Оскорбления', text: 'Оскорбления' },
      { title: 'Оскорбления родных', text: 'Оскорбления родных' },
      { title: 'Спам в чат', text: 'Спам в чат' },
      { title: 'Токсичное поведение', text: 'Токсичное/Неадекватное поведение' },
      { title: 'SoundPad / смена голоса', text: 'SoundPad/Изменение голоса' },
      { title: 'Флуд', text: 'Флуд' },
      { title: 'Реклама', text: 'Реклама' },
    ],
  };

  const openPunishmentModal = (initialType = 'ban') => {
    const targetSteamId = getCurrentUserId();
    if (!targetSteamId) {
      showToast('Не удалось определить пользователя.', 'error');
      return;
    }

    const old = document.getElementById(CONFIG.PUNISH_OVERLAY_ID);
    if (old) {
      old.remove();
      window.__fearPunishCtl = null;
    }

    if (!document.getElementById(CONFIG.PUNISH_STYLE_ID)) {
      const style = document.createElement('style');
      style.id = CONFIG.PUNISH_STYLE_ID;
      style.textContent = `
        #${CONFIG.PUNISH_OVERLAY_ID} {
          position: fixed; inset: 0;
          background: rgba(0,0,0,0.55);
          backdrop-filter: saturate(120%) blur(4px);
          opacity: 0; transition: opacity .15s ease;
          z-index: 100002;
        }
        #${CONFIG.PUNISH_OVERLAY_ID}.open { opacity: 1; }
        .fear-punish-modal {
          position: absolute; left: 50%; top: 50%;
          transform: translate(-50%,-50%) scale(.98);
          transition: transform .15s ease, opacity .15s ease;
          width: min(460px, 94vw);
          background: #12131C;
          border: 1px solid rgba(255,255,255,0.08);
          border-radius: 16px;
          box-shadow: 0 24px 64px rgba(0,0,0,0.55);
          padding: 22px 22px 20px;
          z-index: 100003;
          color: #F0F1F5;
        }
        #${CONFIG.PUNISH_OVERLAY_ID}.open .fear-punish-modal {
          transform: translate(-50%,-50%) scale(1);
        }
        .fear-punish-header {
          display: flex; align-items: center; justify-content: space-between;
          margin-bottom: 16px;
        }
        .fear-punish-title {
          margin: 0; font-weight: 700; color: #fff; font-size: 17px;
        }
        .fear-punish-close {
          cursor: pointer; line-height: 1;
          width: 34px; height: 34px; padding: 0;
          box-sizing: border-box;
          border-radius: 10px;
          border: 1px solid rgba(255,255,255,0.1);
          background: transparent; color: #A5ACC7;
          display: inline-flex; align-items: center; justify-content: center;
          transition: background .15s ease, color .15s ease;
        }
        .fear-punish-close:hover { background: rgba(255,255,255,0.06); color: #fff; }
        .fear-punish-close svg { width: 16px; height: 16px; display: block; }
        .fear-punish-label {
          display: block; color: #9AA3B8; font-weight: 600; font-size: 13px;
          margin: 14px 0 8px;
        }
        .fear-punish-types {
          display: flex; gap: 6px; padding: 4px;
          background: rgba(255,255,255,0.04);
          border: 1px solid rgba(255,255,255,0.06);
          border-radius: 14px;
        }
        .fear-punish-type {
          flex: 1; cursor: pointer; border: none;
          border-radius: 10px; padding: 10px 8px;
          background: transparent; color: #9AA3B8;
          font-size: 13px; font-weight: 600; font-family: inherit;
          transition: background .15s, color .15s, box-shadow .15s;
        }
        .fear-punish-type:hover { color: #E8EAF0; background: rgba(255,255,255,0.05); }
        .fear-punish-type.active {
          color: #fff;
          box-shadow: 0 4px 14px rgba(88,101,242,0.3);
        }
        .fear-punish-type.active[data-type="ban"] { background: #F65C5C; box-shadow: 0 4px 14px rgba(246,92,92,0.35); }
        .fear-punish-type.active[data-type="mute"] { background: #F2A65A; box-shadow: 0 4px 14px rgba(242,166,90,0.35); }
        .fear-punish-type.active[data-type="chatmute"] { background: #5865F2; box-shadow: 0 4px 14px rgba(88,101,242,0.35); }
        .fear-punish-steamid {
          font-size: 12px;
          color: #6B7280;
          margin: 14px 0 2px;
          padding: 0;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          letter-spacing: 0.01em;
          line-height: 1.3;
        }
        .fear-punish-textarea {
          width: 100%; min-height: 72px; resize: vertical;
          background: #0B0E1A; color: #fff;
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 12px; padding: 12px 14px;
          font-family: inherit; font-size: 14px;
          box-sizing: border-box; outline: none;
        }
        .fear-punish-textarea:focus { border-color: rgba(88,101,242,0.45); }
        .fear-punish-textarea::placeholder { color: #6B7280; }
        .fear-punish-minutes-input {
          width: 100%; box-sizing: border-box;
          background: #0B0E1A; color: #fff;
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 12px; padding: 12px 14px;
          font-family: inherit; font-size: 15px; outline: none;
        }
        .fear-punish-minutes-input:focus { border-color: rgba(88,101,242,0.45); }
        .fear-punish-minutes-hint {
          color: #6B7280; font-size: 12px; margin: 6px 0 0;
        }
        .fear-punish-durations {
          display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px;
        }
        .fear-punish-duration-btn {
          cursor: pointer; padding: 8px 12px; border-radius: 10px;
          border: 1px solid rgba(255,255,255,0.08);
          background: rgba(255,255,255,0.04); color: #E8EAF0;
          font-size: 13px; user-select: none; font-family: inherit;
          transition: background .15s, border-color .15s;
        }
        .fear-punish-duration-btn:hover {
          background: rgba(255,255,255,0.09);
          border-color: rgba(255,255,255,0.16);
        }
        .fear-punish-error {
          color: #F65C5C; font-size: 13px; margin-top: 12px; display: none;
        }
        .fear-punish-error.visible { display: block; }
        .fear-punish-actions {
          display: flex; gap: 10px; margin-top: 18px;
        }
        .fear-punish-submit, .fear-punish-cancel {
          flex: 1; padding: 12px 16px; border-radius: 12px;
          font-weight: 600; font-size: 14px; cursor: pointer;
          border: none; font-family: inherit;
          transition: filter .15s ease, opacity .15s ease, background .15s ease, border-color .15s ease;
        }
        .fear-punish-submit { color: #fff; background: #5865F2; }
        .fear-punish-submit:hover:not(:disabled) { filter: brightness(1.12); }
        .fear-punish-submit.type-ban { background: linear-gradient(135deg, #F65C5C, #C23A3A); }
        .fear-punish-submit.type-mute { background: linear-gradient(135deg, #F2A65A, #C97B2E); }
        .fear-punish-submit.type-chatmute { background: linear-gradient(135deg, #5865F2, #3D4BC7); }
        .fear-punish-submit:disabled { opacity: 0.6; cursor: not-allowed; }
        .fear-punish-cancel {
          background: transparent; color: #C8CDD9;
          border: 1px solid rgba(255,255,255,0.12);
        }
        .fear-punish-cancel:hover { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.2); color: #fff; }
        .fear-punish-reason-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin: 14px 0 8px;
        }
        .fear-punish-reason-head .fear-punish-label {
          margin: 0;
        }
        .fear-punish-tpl-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 34px;
          height: 34px;
          border-radius: 10px;
          border: 1px solid rgba(255,255,255,0.1);
          background: rgba(255,255,255,0.05);
          color: #C5CAD8;
          cursor: pointer;
          padding: 0;
          flex-shrink: 0;
          transition: background .15s ease, border-color .15s ease, color .15s ease;
        }
        .fear-punish-tpl-btn:hover,
        .fear-punish-tpl-btn.is-open {
          background: rgba(88,101,242,0.18);
          border-color: rgba(88,101,242,0.4);
          color: #fff;
        }
        .fear-punish-tpl-btn svg {
          width: 18px;
          height: 18px;
          display: block;
        }
        .fear-punish-reason-wrap {
          position: relative;
        }
        .fear-punish-tpl-pop {
          position: absolute;
          right: 0;
          top: calc(100% + 6px);
          width: min(320px, 100%);
          max-height: 280px;
          overflow: auto;
          background: #1A1B27;
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 14px;
          box-shadow: 0 16px 40px rgba(0,0,0,0.55);
          z-index: 20;
          padding: 8px;
          display: none;
        }
        .fear-punish-tpl-pop.open { display: block; }
        .fear-punish-tpl-pop-title {
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #9AA3B8;
          padding: 6px 10px 8px;
        }
        .fear-punish-tpl-item {
          display: block;
          width: 100%;
          text-align: left;
          border: none;
          background: transparent;
          color: #E8EAF0;
          padding: 10px 12px;
          border-radius: 10px;
          cursor: pointer;
          font-family: inherit;
          transition: background .12s ease;
        }
        .fear-punish-tpl-item:hover {
          background: rgba(255,255,255,0.06);
        }
        .fear-punish-tpl-item-title {
          display: block;
          font-size: 13px;
          font-weight: 600;
          color: #F0F1F5;
          line-height: 1.3;
        }
        .fear-punish-tpl-item-sub {
          display: block;
          margin-top: 2px;
          font-size: 12px;
          color: #8B93A7;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .fear-punish-tpl-empty {
          padding: 12px;
          font-size: 13px;
          color: #6B7280;
          text-align: center;
        }
      `;
      document.head.appendChild(style);
    }

    let currentType = initialType === 'mute' || initialType === 'chatmute' ? initialType : 'ban';

    const typeMeta = {
      ban: { title: 'Выдать наказание', reason: 'Причина бана', duration: 'Срок бана (в минутах)', submit: 'Добавить бан', toast: 'Игрок забанен.' },
      mute: { title: 'Выдать наказание', reason: 'Причина мута', duration: 'Срок мута (в минутах)', submit: 'Добавить мут', toast: 'Игрок замучен (голос).' },
      chatmute: { title: 'Выдать наказание', reason: 'Причина чат-мута', duration: 'Срок чат-мута (в минутах)', submit: 'Добавить чат-мут', toast: 'Игрок замучен (чат).' },
    };

    const overlay = document.createElement('div');
    overlay.id = CONFIG.PUNISH_OVERLAY_ID;

    const modal = document.createElement('div');
    modal.className = 'fear-punish-modal';

    const header = document.createElement('div');
    header.className = 'fear-punish-header';
    const title = document.createElement('p');
    title.className = 'fear-punish-title';
    title.textContent = 'Выдать наказание';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'fear-punish-close';
    closeBtn.type = 'button';
    closeBtn.title = 'Закрыть';
    setBtnIcon(closeBtn, 'close');
    header.appendChild(title);
    header.appendChild(closeBtn);

    const typeLabel = document.createElement('label');
    typeLabel.className = 'fear-punish-label';
    typeLabel.textContent = 'Тип блокировки';

    const typesRow = document.createElement('div');
    typesRow.className = 'fear-punish-types';
    const typeButtons = {};
    [
      { key: 'ban', label: 'Бан' },
      { key: 'mute', label: 'Мут' },
      { key: 'chatmute', label: 'Чат мут' },
    ].forEach(({ key, label }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fear-punish-type' + (key === currentType ? ' active' : '');
      btn.dataset.type = key;
      btn.textContent = label;
      typeButtons[key] = btn;
      typesRow.appendChild(btn);
    });

    const steamHint = document.createElement('p');
    steamHint.className = 'fear-punish-steamid';
    steamHint.textContent = `SteamID64: ${targetSteamId}`;

    const reasonHead = document.createElement('div');
    reasonHead.className = 'fear-punish-reason-head';
    const reasonLabel = document.createElement('label');
    reasonLabel.className = 'fear-punish-label';
    reasonLabel.textContent = typeMeta[currentType].reason;

    const tplBtn = document.createElement('button');
    tplBtn.type = 'button';
    tplBtn.className = 'fear-punish-tpl-btn';
    tplBtn.title = 'Шаблоны причин';
    tplBtn.setAttribute('aria-label', 'Шаблоны причин');
    tplBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M7 3.5h7.5L19 8v12.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.7"/>
      <path d="M14.5 3.5V8H19" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M8.5 12h7M8.5 15.5h7M8.5 19h4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    </svg>`;
    reasonHead.appendChild(reasonLabel);
    reasonHead.appendChild(tplBtn);

    const reasonWrap = document.createElement('div');
    reasonWrap.className = 'fear-punish-reason-wrap';

    const reasonInput = document.createElement('textarea');
    reasonInput.className = 'fear-punish-textarea';
    reasonInput.placeholder = 'Пример: Отказ от проверки';

    const tplPop = document.createElement('div');
    tplPop.className = 'fear-punish-tpl-pop';
    tplPop.setAttribute('role', 'listbox');
    tplPop.innerHTML = '<div class="fear-punish-tpl-pop-title">Шаблонные причины</div><div class="fear-punish-tpl-list"></div>';
    const tplList = tplPop.querySelector('.fear-punish-tpl-list');

    const getTemplatesForType = (type) => {
      if (type === 'ban') return (PUNISH_REASON_TEMPLATES && PUNISH_REASON_TEMPLATES.ban) || [];
      // mute + chatmute — одни и те же шаблоны
      return (PUNISH_REASON_TEMPLATES && PUNISH_REASON_TEMPLATES.mute) || [];
    };

    const renderTemplates = () => {
      const items = getTemplatesForType(currentType);
      tplList.innerHTML = '';
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'fear-punish-tpl-empty';
        empty.textContent = 'Нет шаблонов';
        tplList.appendChild(empty);
        return;
      }
      items.forEach((item) => {
        if (!item || !item.text) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fear-punish-tpl-item';
        btn.setAttribute('role', 'option');
        const title = document.createElement('span');
        title.className = 'fear-punish-tpl-item-title';
        title.textContent = item.title || item.text;
        const sub = document.createElement('span');
        sub.className = 'fear-punish-tpl-item-sub';
        sub.textContent = item.text;
        btn.appendChild(title);
        if ((item.title || '') !== item.text) btn.appendChild(sub);
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          reasonInput.value = item.text;
          reasonInput.dispatchEvent(new Event('input', { bubbles: true }));
          reasonInput.focus();
          closeTplPop();
        });
        tplList.appendChild(btn);
      });
    };

    const closeTplPop = () => {
      tplPop.classList.remove('open');
      tplBtn.classList.remove('is-open');
    };
    const openTplPop = () => {
      renderTemplates();
      tplPop.classList.add('open');
      tplBtn.classList.add('is-open');
    };
    const toggleTplPop = () => {
      if (tplPop.classList.contains('open')) closeTplPop();
      else openTplPop();
    };

    tplBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleTplPop();
    });
    // Клик вне попапа — закрыть
    const tplOutsideHandler = (e) => {
      if (!tplPop.classList.contains('open')) return;
      if (tplPop.contains(e.target) || tplBtn.contains(e.target)) return;
      closeTplPop();
    };
    document.addEventListener('mousedown', tplOutsideHandler, true);

    reasonWrap.appendChild(reasonInput);
    reasonWrap.appendChild(tplPop);

    const durationLabel = document.createElement('label');
    durationLabel.className = 'fear-punish-label';
    durationLabel.textContent = typeMeta[currentType].duration;

    const minutesInput = document.createElement('input');
    minutesInput.className = 'fear-punish-minutes-input';
    minutesInput.type = 'number';
    minutesInput.min = '0';
    minutesInput.step = '1';
    minutesInput.value = '0';
    minutesInput.placeholder = '0';
    minutesInput.inputMode = 'numeric';

    const minutesHint = document.createElement('p');
    minutesHint.className = 'fear-punish-minutes-hint';

    const formatDurationHint = (mins) => {
      const m = Math.max(0, Math.floor(Number(mins) || 0));
      if (m === 0) return '0 = навсегда. Кнопки ниже добавляют время к текущему значению.';
      const days = Math.floor(m / (60 * 24));
      const hours = Math.floor((m % (60 * 24)) / 60);
      const minutes = m % 60;
      const parts = [];
      if (days) parts.push(`${days} дн.`);
      if (hours) parts.push(`${hours} ч.`);
      if (minutes) parts.push(`${minutes} мин.`);
      return `Итого: ${parts.join(' ') || '0 мин.'}`;
    };
    minutesHint.textContent = formatDurationHint(0);
    minutesInput.addEventListener('input', () => {
      minutesHint.textContent = formatDurationHint(minutesInput.value);
    });

    const durationRow = document.createElement('div');
    durationRow.className = 'fear-punish-durations';
    const presets = [
      { label: '+1 час', minutes: 60 },
      { label: '+8 часов', minutes: 60 * 8 },
      { label: '+1 день', minutes: 60 * 24 },
      { label: '+7 дней', minutes: 60 * 24 * 7 },
      { label: '+30 дней', minutes: 60 * 24 * 30 },
      { label: '+60 дней', minutes: 60 * 24 * 60 },
    ];
    presets.forEach((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fear-punish-duration-btn';
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        const current = Math.max(0, Math.floor(Number(minutesInput.value) || 0));
        minutesInput.value = String(current + preset.minutes);
        minutesHint.textContent = formatDurationHint(minutesInput.value);
      });
      durationRow.appendChild(btn);
    });

    const errorEl = document.createElement('p');
    errorEl.className = 'fear-punish-error';

    const actions = document.createElement('div');
    actions.className = 'fear-punish-actions';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'fear-punish-cancel';
    cancelBtn.textContent = 'Отмена';
    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = `fear-punish-submit type-${currentType}`;
    submitBtn.textContent = typeMeta[currentType].submit;
    actions.appendChild(cancelBtn);
    actions.appendChild(submitBtn);

    const applyType = (key) => {
      currentType = key;
      Object.entries(typeButtons).forEach(([k, b]) => {
        b.classList.toggle('active', k === key);
      });
      reasonLabel.textContent = typeMeta[key].reason;
      durationLabel.textContent = typeMeta[key].duration;
      submitBtn.className = `fear-punish-submit type-${key}`;
      submitBtn.textContent = typeMeta[key].submit;
      // Обновить список шаблонов, если попап открыт
      if (tplPop.classList.contains('open')) renderTemplates();
      else closeTplPop();
    };

    Object.entries(typeButtons).forEach(([key, btn]) => {
      btn.addEventListener('click', () => applyType(key));
    });

    modal.appendChild(header);
    modal.appendChild(typeLabel);
    modal.appendChild(typesRow);
    modal.appendChild(steamHint);
    modal.appendChild(reasonHead);
    modal.appendChild(reasonWrap);
    modal.appendChild(durationLabel);
    modal.appendChild(minutesInput);
    modal.appendChild(minutesHint);
    modal.appendChild(durationRow);
    modal.appendChild(errorEl);
    modal.appendChild(actions);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    function closeModal() {
      document.removeEventListener('keydown', keyHandler);
      document.removeEventListener('mousedown', tplOutsideHandler, true);
      closeTplPop();
      if (window.__fearPunishCtl && window.__fearPunishCtl._overlay === overlay) {
        window.__fearPunishCtl = null;
      }
      overlay.classList.remove('open');
      setTimeout(() => overlay.remove(), 150);
    }
    function keyHandler(e) {
      if (e.key === 'Escape') {
        if (tplPop.classList.contains('open')) {
          closeTplPop();
          return;
        }
        closeModal();
      }
    }

    let templateIndex = -1;
    const cycleTemplate = (dir) => {
      const list = getTemplatesForType(currentType);
      if (!list || !list.length) return;
      if (dir > 0) {
        templateIndex = (templateIndex + 1) % list.length;
      } else {
        templateIndex = templateIndex <= 0 ? list.length - 1 : templateIndex - 1;
      }
      const item = list[templateIndex];
      if (!item) return;
      reasonInput.value = item.text;
      reasonInput.dispatchEvent(new Event('input', { bubbles: true }));
      if (!tplPop.classList.contains('open')) {
        renderTemplates();
        tplPop.classList.add('open');
      } else {
        renderTemplates();
      }
      const items = tplList.querySelectorAll('.fear-punish-tpl-item');
      items.forEach((el, i) => {
        el.classList.toggle('active', i === templateIndex);
      });
    };

    const doSubmit = () => {
      submitBtn.click();
    };

    closeBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);
    document.addEventListener('keydown', keyHandler);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });

    submitBtn.addEventListener('click', async () => {
      const reason = reasonInput.value.trim();
      errorEl.classList.remove('visible');
      if (reason.length < 3) {
        errorEl.textContent = 'Укажите причину (минимум 3 символа).';
        errorEl.classList.add('visible');
        return;
      }
      const minutes = Math.floor(Number(minutesInput.value));
      if (!Number.isFinite(minutes) || minutes < 0) {
        errorEl.textContent = 'Укажите срок в минутах (0 = навсегда).';
        errorEl.classList.add('visible');
        return;
      }
      const durationSeconds = minutes === 0 ? 0 : minutes * 60;
      submitBtn.disabled = true;
      cancelBtn.disabled = true;
      const originalText = submitBtn.textContent;
      submitBtn.textContent = 'Отправка...';
      try {
        await submitPunishment(currentType, targetSteamId, reason, durationSeconds);
        showToast(typeMeta[currentType].toast, 'success');
        closeModal();
      } catch (err) {
        console.error('[FearHistory] Ошибка выдачи наказания:', err);
        errorEl.textContent = err.message || 'Не удалось выполнить действие.';
        errorEl.classList.add('visible');
        submitBtn.disabled = false;
        cancelBtn.disabled = false;
        submitBtn.textContent = originalText;
      }
    });

    // Публичный контроллер для глобальных хоткеев
    window.__fearPunishCtl = {
      _overlay: overlay,
      isOpen: () => !!document.getElementById(CONFIG.PUNISH_OVERLAY_ID),
      applyType,
      cycleTemplate,
      submit: doSubmit,
      close: closeModal,
      getCurrentType: () => currentType,
    };

    requestAnimationFrame(() => {
      overlay.classList.add('open');
      reasonInput.focus();
    });
  };

  // ---------- Тикеты: кнопка «Подробнее» рядом с «Принять» ----------
  // API base сайта: https://fearproject.ru/api  (см. webpack module tE)
  const REPORTS_API = 'https://fearproject.ru/api';

  // ============================================================
  // Быстрые вердикты (пресеты) — добавляйте сюда свои кнопки.
  // label  — текст на кнопке
  // text   — что подставится в поле вердикта (можно длиннее label)
  // ============================================================
  const TICKET_VERDICT_PRESETS = [
    {
      label: 'Игрок покинул сервер',
      text: 'Игрок покинул сервер',
    },
    {
      label: 'Игроку выдано предупреждение',
      text: 'Игроку бьло выдано предупреждение, при последующем нарушении пользователь понесёт наказание',
    },
    // Пример:
    // { label: 'Нет нарушений', text: 'Нарушений не обнаружено' },
  ];

  const isTicketsPage = () =>
    /\/admin\/tickets(?:\/|$|\?)/.test(location.pathname + location.search) ||
    /\/admin\/tickets(?:\/|$)/.test(location.pathname);

  const isSingleTicketPage = () =>
    /\/admin\/ticket\/\d+/i.test(location.pathname || '');

  const isTicketRelatedPage = () => isTicketsPage() || isSingleTicketPage();

  let reportsListCache = null;
  let reportsListFetchedAt = 0;
  let reportsListInFlight = null;

  const fetchReportsList = async (force = false) => {
    const now = Date.now();
    if (!force && reportsListCache && now - reportsListFetchedAt < 15000) {
      return reportsListCache;
    }
    if (reportsListInFlight) return reportsListInFlight;

    reportsListInFlight = (async () => {
      try {
        const resp = await fetch(`${REPORTS_API}/reports/recent`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        // Ответ может быть массивом или { reports: [...] } / сгруппированным
        let list = Array.isArray(data) ? data : (Array.isArray(data?.reports) ? data.reports : []);
        // Разворачиваем группы (main + all), если есть
        const flat = [];
        list.forEach((item) => {
          if (item && item.main && item.main.id != null) {
            flat.push(item.main);
            if (Array.isArray(item.all)) {
              item.all.forEach((sub) => { if (sub && sub.id != null) flat.push(sub); });
            }
          } else if (item && item.id != null) {
            flat.push(item);
          }
        });
        reportsListCache = flat.length ? flat : list;
        reportsListFetchedAt = Date.now();
        return reportsListCache;
      } catch (err) {
        console.warn('[FearHistory] reports/recent:', err);
        return reportsListCache || [];
      } finally {
        reportsListInFlight = null;
      }
    })();

    return reportsListInFlight;
  };

  const fetchReportDetail = async (id) => {
    const url = `${REPORTS_API}/reports/${encodeURIComponent(id)}`;
    // Кэш проверяется внутри fetchViaBackground по ключу 'report:url'

    let data;
    if (HAS_BACKGROUND) {
      try {
        data = await fetchViaBackground(url, { useCache: true, cacheType: 'report' });
      } catch (err) {
        // fallback на прямой fetch
        const resp = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
        if (!resp.ok) {
          if (resp.status === 404) throw new Error('Тикет не найден');
          throw new Error(`Ошибка загрузки: ${resp.status}`);
        }
        data = await resp.json();
      }
    } else {
      const resp = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
      if (!resp.ok) {
        if (resp.status === 404) throw new Error('Тикет не найден');
        throw new Error(`Ошибка загрузки: ${resp.status}`);
      }
      data = await resp.json();
    }
    setCache('report', String(id), data);
    return data;
  };

  const formatTicketDate = (raw) => {
    if (raw == null || raw === '') return '—';
    try {
      let d;
      if (typeof raw === 'number') {
        // секунды vs миллисекунды
        d = new Date(raw > 1e12 ? raw : raw * 1000);
      } else if (typeof raw === 'string') {
        const trimmed = raw.trim();
        // Чистый unix timestamp строкой: "1786402639" или "1786402639000"
        if (/^\d{9,13}$/.test(trimmed)) {
          const num = Number(trimmed);
          d = new Date(num > 1e12 ? num : num * 1000);
        } else {
          // ISO / обычная дата
          d = new Date(trimmed);
        }
      } else {
        d = new Date(raw);
      }
      if (Number.isNaN(d.getTime())) return String(raw);
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
      return String(raw);
    }
  };

  // Удобный .txt экспорт тикета (шапка + чат) — для просмотра/архива
  const buildTicketChatTxt = (report) => {
    const n = report || {};
    const logs = Array.isArray(n.chat_logs) ? n.chat_logs : [];
    const val = (v) => (v == null || v === '' ? '—' : String(v));
    const line = (label, value) => `${label.padEnd(22)} ${val(value)}`;
    const sep = (ch = '=', w = 56) => ch.repeat(w);
    const person = (name, sid) => {
      if (name && sid) return `${name}  [${sid}]`;
      return name || sid || '—';
    };

    const header = [
      sep('='),
      `ТИКЕТ #${n.id || '—'}`,
      sep('='),
      '',
      line('Отправитель:', person(n.sender, n.sender_steamid)),
      line('Нарушитель:', person(n.intruder, n.intruder_steamid)),
      line('SteamID нарушителя:', n.intruder_steamid || '—'),
      line('SteamID отправителя:', n.sender_steamid || '—'),
      line('Сервер:', n.server_name || '—'),
      line('IP сервера:', [n.server_ip, n.server_port].filter(Boolean).join(':') || '—'),
      line('Дата создания:', formatTicketDate(n.created_at || n.created || n.date)),
      line('Причина:', n.reason || '—'),
      '',
      sep('-'),
      `ИСТОРИЯ ЧАТА  ·  ${logs.length} сообщ.`,
      sep('-'),
      '',
    ];

    const body = [];
    if (!logs.length) {
      body.push('(сообщений нет)');
    } else {
      logs.forEach((msg, i) => {
        const name = msg.player_name || msg.name || 'Игрок';
        const steam = msg.steamid || msg.steam_id || msg.player_steamid || '';
        const when = formatTicketDate(msg.created_at || msg.date || msg.time);
        const text = String(msg.message || msg.text || '').replace(/\r\n/g, '\n').trim();
        body.push(`#${i + 1}  ${when}`);
        body.push(`    ${steam ? `${name}  [${steam}]` : name}`);
        // Многострочные сообщения с отступом
        const lines = (text || '(пустое сообщение)').split('\n');
        lines.forEach((ln) => body.push(`    ${ln}`));
        if (i < logs.length - 1) body.push('');
      });
    }

    const footer = [
      '',
      sep('-'),
      `Экспорт:  ${formatTicketDate(Date.now())}`,
      'FearProject Tools',
    ];

    // UTF-8 BOM — корректное открытие в Windows Notepad
    return '\uFEFF' + [...header, ...body, ...footer].join('\n');
  };

  const sanitizeTicketFilePart = (value, fallback = 'ticket') => {
    const cleaned = String(value == null ? '' : value)
      .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '');
    return (cleaned || fallback).slice(0, 80);
  };

  const downloadTicketChatTxt = (report) => {
    const id = (report && report.id) || 'unknown';
    const intruder = report && (report.intruder || report.intruder_name || report.sender);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const date = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`;
    const baseName = sanitizeTicketFilePart(intruder, `ticket-${id}`);
    const txt = buildTicketChatTxt(report);
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    // Название: ник нарушителя + дата скачивания
    a.download = `${baseName} - ${date}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // ============================================================
  // Правило 2.2 — «Оскорбление родных»
  // Автопроверка истории чата тикета без его принятия.
  // Ищем только 2.2, остальные правила не затрагиваем.
  // ============================================================
  const RULE_22_LABEL = 'Оскорбление родных';
  const RULE_22_BADGE_TEXT = 'нарушение 2.2';

  // Слова, обозначающие родных (полные словоформы, чтобы не ловить
  // «брать», «семь», «бабочка» и т.п.).
  const RULE_22_FAMILY_TOKEN_RES = [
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
    /^сын(а|у|ом|е|овья|овей|овьям|овьями|овьях)?$/,
    /^доч(ь|ери|ерью|ка|ки|ке|ку|кой)?$/,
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
    /^тет(я|и|е|ю|ей|ька|ьки|ьке|ьку|ькой)?$/,
  ];

  // Оскорбления / негатив / пожелания смерти.
  const RULE_22_NEGATIVE_TOKEN_RES = [
    /^(хуй|хуя|хую|хуем|хуе|хуё|хуи|хуйн|нахуй|нихуя|похуй|хуев|хуёв|хуйло|хуйня)/,
    /^пизд/,
    /^(бляд|блят|бля)$/,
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
    /^туп(ой|ая|ое|ые|ых|ым|ыми|ую|а)?$/,
  ];

  // Явные фразы, которые нарушают 2.2 даже без отдельного мата.
  const RULE_22_PHRASE_RES = [
    /(?:^|\s)(?:твою|твоей|твоих|твоим|твои|вашу|вашей|ваших|вашим|ваши|его|ее|их)\s+(?:мать|маму|мамку|мамашу|матерь|матери|родителей|родителям|родню|родных|семью|отца|батю|брата|сестру|жену|дочь|сына|деда|бабушку|дедушку|бабу)(?=\s|$)/,
    /(?:^|\s)(?:мать|маму|мамку|мамашу|матерь|матери|родителей|родню|родных|семью|отца|батю|брата|сестру|жену|дочь|сына|деда|бабушку|дедушку|бабу)\s+(?:твою|твоей|твоих|твоим|твои|вашу|вашей|ваших|вашим|ваши|его|ее|их)(?=\s|$)/,
    /(?:^|\s)(?:твоя|твой|твое|твои|ваша|ваш|ваше|ваши|его|ее|их)\s+(?:мать|мама|мамка|мамаша|матушка|отец|батя|брат|сестра|жена|дочь|сын|родители|родня|семья)\s+(?:шлюха|проститутка|тварь|мразь|урод|гнида|свинья|собака|дура|идиотка|дебилка)(?=\s|$)/,
    /(?:^|\s)(?:мать|мамка|мамаша|матушка|мама)\s+(?:твоя|твоей|твою|ваша|вашей|вашу|его|ее|их)\s+(?:шлюха|проститутка|тварь|мразь|урод|гнида|свинья|собака|дура|идиотка|дебилка)(?=\s|$)/,
    /(?:^|\s)(?:сдохни|сдохла|сдохнет|умерла|умер|умри|повесься|убейся)\s+(?:твоя\s+)?(?:мать|мама|мамка|мамаша|матушка|родители|родня|семья|отец|батя|брат|сестра|жена|дочь|сын)(?=\s|$)/,
    /(?:^|\s)(?:мать|мамку|маму|мамашу|родителей|родню|семью|отца|батю|брата|сестру|жену|дочь|сына)\s+(?:в|на)\s+(?:гроб|кладбище|могилу|хуй|хер)(?=\s|$)/,
    /(?:^|\s)(?:мать|мамка|мама|мамаша|матушка|отец|батя|брат|сестра|жена|дочь|сын|родители|родня|семья)\s+(?:твоя|твоей|твою|ваша|вашей|вашу|его|ее|их)\s+(?:шлюха|проститутка|тварь|мразь|урод|гнида|свинья|собака|дура|идиотка|дебилка)(?=\s|$)/,
    /(?:^|\s)(?:твои|твоих|твоей|твоя|твой|ваши|ваших|ваша|ваш|его|ее|их)\s+(?:родители|родня|семья|мать|мама|отец|батя|брат|сестра|жена|дочь|сын)\s+(?:тебя\s+)?(?:не\s+хотели|не\s+хотел|не\s+хотела|не\s+любят|не\s+любит|бросил[а-я]*|продал[а-я]*|спил[а-я]*|алкоголик[а-я]*|наркоман[а-я]*|туп(?:ой|ая|ые)?)(?=\s|$)/,
  ];

  const RULE_22_LATIN_MAP = {
    a: 'а', b: 'б', c: 'с', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'н',
    i: 'и', j: 'й', k: 'к', l: 'л', m: 'м', n: 'п', o: 'о', p: 'р',
    q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'х',
    y: 'у', z: 'з',
  };
  const RULE_22_DIGIT_MAP = {
    0: 'о', 1: 'и', 2: 'з', 3: 'е', 4: 'а', 5: 'с', 6: 'б', 7: 'т', 8: 'в', 9: 'д',
  };

  const normalizeRule22Text = (raw) => {
    let s = String(raw == null ? '' : raw).toLowerCase().replace(/ё/g, 'е');
    // Обход фильтров латиницей и цифрами
    s = s.replace(/[a-z]/g, (ch) => RULE_22_LATIN_MAP[ch] || ch);
    s = s.replace(/[0-9]/g, (ch) => RULE_22_DIGIT_MAP[ch] || ch);
    s = s.replace(/[@#$]/g, (ch) => (ch === '@' ? 'а' : ch === '$' ? 'с' : ''));
    s = s.replace(/[^а-я]+/g, ' ');
    s = s.replace(/(.)\1{2,}/g, '$1$1');
    return s.replace(/\s+/g, ' ').trim();
  };

  const tokenizeRule22Text = (text) => {
    const out = [];
    const re = /[а-я]+/g;
    let m;
    while ((m = re.exec(text))) {
      out.push({ word: m[0], start: m.index, end: m.index + m[0].length });
    }
    return out;
  };

  const isRule22FamilyWord = (word) => RULE_22_FAMILY_TOKEN_RES.some((re) => re.test(word));
  const isRule22NegativeWord = (word) => RULE_22_NEGATIVE_TOKEN_RES.some((re) => re.test(word));

  const findRule22MatchesInText = (raw) => {
    const text = normalizeRule22Text(raw);
    if (!text) return [];
    const found = [];

    const tokens = tokenizeRule22Text(text);
    const family = tokens.filter((t) => isRule22FamilyWord(t.word));
    const negative = tokens.filter((t) => isRule22NegativeWord(t.word));

    const positiveBefore = /(?:люблю|любит|любим|любишь|уважаю|уважает|уважаем|целую|обнимаю|спасибо|благодарю|здоровья|привет|поздравляю)\s*$/;

    RULE_22_PHRASE_RES.forEach((re) => {
      const m = re.exec(text);
      if (!m || !m[0]) return;
      // «Я люблю твою мать» — не оскорбление, если рядом нет негатива.
      const before = text.slice(Math.max(0, m.index - 24), m.index);
      if (positiveBefore.test(before)) {
        const from = Math.max(0, m.index - 40);
        const to = Math.min(text.length, m.index + m[0].length + 40);
        const hasNegativeNear = tokens.some(
          (t) => t.start >= from && t.end <= to && isRule22NegativeWord(t.word)
        );
        if (!hasNegativeNear) return;
      }
      found.push(m[0].trim());
    });

    if (family.length && negative.length) {
      family.forEach((f) => {
        const hit = negative.find((n) => {
          const dist = n.start >= f.end ? n.start - f.end : f.start - n.end;
          return dist <= 55;
        });
        if (hit) found.push(`${f.word} … ${hit.word}`);
      });
    }

    return [...new Set(found)].slice(0, 6);
  };

  const analyzeTicketRule22 = (report) => {
    const n = report || {};
    const logs = Array.isArray(n.chat_logs) ? n.chat_logs : [];
    const result = {
      status: 'clean',
      matches: [],
      intruder: n.intruder || n.intruder_name || '',
      intruder_steamid: n.intruder_steamid || '',
      checkedAt: Date.now(),
    };
    if (!logs.length) return result;

    const normName = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const intruderSid = String(result.intruder_steamid || '').trim();
    const intruderName = normName(result.intruder);

    const belongsToIntruder = (msg) => {
      if (!msg || typeof msg !== 'object') return false;
      const sid = String(msg.steamid || msg.steam_id || msg.player_steamid || '').trim();
      if (intruderSid && sid) return sid === intruderSid;
      const name = normName(msg.player_name || msg.name);
      if (intruderName && name) return name === intruderName;
      return false;
    };

    const ownMessages = logs.filter(belongsToIntruder);
    // Если автора сообщений определить нельзя — проверяем весь чат.
    const scope = ownMessages.length ? ownMessages : logs;

    scope.forEach((msg) => {
      const rawText = String((msg && (msg.message || msg.text)) || '').replace(/\r\n/g, '\n').trim();
      if (!rawText) return;
      const found = findRule22MatchesInText(rawText);
      if (!found.length) return;
      result.matches.push({
        author: String((msg && (msg.player_name || msg.name)) || result.intruder || 'Игрок'),
        text: rawText,
        found,
      });
    });

    if (result.matches.length) {
      result.status = 'violation';
      result.matches = result.matches.slice(0, 8);
    }
    return result;
  };

  const rule22Cache = new Map();
  const rule22Queue = [];
  const rule22Queued = new Set();
  const RULE22_RETRY_MS = 60 * 1000;
  let rule22Running = false;

  const rule22Delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const describeRule22Result = (result) => {
    if (!result || result.status !== 'violation') return '';
    const first = result.matches && result.matches[0];
    const quote = first && first.text
      ? ` (${first.author || 'Игрок'}): «${first.text.slice(0, 140)}»`
      : '';
    return `Нарушение 2.2 — ${RULE_22_LABEL}${quote}`;
  };

  const ADMIN_ROLE_CACHE = new Map();
  const ADMIN_ROLE_IN_FLIGHT = new Map();

  const extractAdminRoleLabel = (group) => {
    const raw = typeof group === 'string'
      ? group
      : (group && (group.group_name || group.groupName || group.name || group.title || group.group || group.role)) || '';
    const role = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!role) return '';
    if (/админ\s*\+/.test(role)) return 'админ+';
    if (/(?:системн|гл\.?\s*|главн|ст\.?\s*|старш).*админ/.test(role)) return 'админ+';
    if (/админ|модер|стафф/.test(role)) return 'админ';
    // «Медиа» и прочие роли без админ-прав не помечаем
    return '';
  };

  const getAdminRoleLabel = async (steamid) => {
    const sid = String(steamid || '').trim();
    if (!/^7656119\d{10}$/.test(sid)) return '';
    if (ADMIN_ROLE_CACHE.has(sid)) return ADMIN_ROLE_CACHE.get(sid);
    if (ADMIN_ROLE_IN_FLIGHT.has(sid)) return ADMIN_ROLE_IN_FLIGHT.get(sid);

    const task = (async () => {
      try {
        const url = `${CONFIG.PROFILE_API}/${encodeURIComponent(sid)}`;
        let data = null;
        if (HAS_BACKGROUND && typeof fetchViaBackground === 'function') {
          try {
            data = await fetchViaBackground(url, { useCache: true, cacheType: 'profile' });
          } catch (_) { data = null; }
        }
        if (!data) {
          const resp = await fetch(url, {
            credentials: 'include',
            headers: { Accept: 'application/json' },
          });
          if (!resp.ok) return '';
          data = await resp.json();
        }
        return extractAdminRoleLabel(data && data.admin_group);
      } catch (_) {
        return '';
      } finally {
        ADMIN_ROLE_IN_FLIGHT.delete(sid);
      }
    })();

    ADMIN_ROLE_IN_FLIGHT.set(sid, task);
    const label = await task;
    ADMIN_ROLE_CACHE.set(sid, label);
    return label;
  };

  const appendAdminRoleTag = (container, steamid, className = 'fear-ticket-admin-tag') => {
    if (!container || !steamid) return;
    getAdminRoleLabel(steamid).then((label) => {
      if (!label || !container.isConnected) return;
      if (container.querySelector('.' + className)) return;
      const tag = document.createElement('span');
      tag.className = className;
      tag.textContent = `(${label})`;
      tag.title = `Роль в профиле: ${label === 'админ+' ? 'Админ+' : 'Админ'}`;
      container.appendChild(tag);
    }).catch(() => {});
  };

  const findTicketRowNameNode = (row, name) => {
    const needle = String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!row || !needle || needle.length < 2) return null;
    const nodes = [...row.querySelectorAll('a, span, p, div, strong, b')];
    return nodes.find((el) => {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (text !== needle) return false;
      // Предпочитаем листовой узел, а не контейнер всей строки
      return ![...el.children].some((child) =>
        (child.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase() === needle
      );
    }) || null;
  };

  const applyRule22BadgeToButton = (btn, result) => {
    if (!btn || !result) return;
    const row = getTicketRowForButton(btn);

    // Роль нарушителя рядом с ником в строке тикета
    if (result.intruder && result.intruder_steamid && row) {
      const nameNode = findTicketRowNameNode(row, result.intruder);
      if (nameNode && !row.querySelector('.fear-ticket-admin-badge')) {
        const tag = document.createElement('span');
        tag.className = 'fear-ticket-admin-badge';
        nameNode.insertAdjacentElement('afterend', tag);
        getAdminRoleLabel(result.intruder_steamid).then((label) => {
          if (!label) { tag.remove(); return; }
          tag.textContent = `(${label})`;
          tag.title = `Роль в профиле: ${label === 'админ+' ? 'Админ+' : 'Админ'}`;
        }).catch(() => { tag.remove(); });
      }
    }

    if (result.status !== 'violation') return;
    const parent = btn.parentElement;
    if (!parent) return;
    if (!row || !parent.querySelector('.fear-rule22-badge')) {
      const badge = document.createElement('span');
      badge.className = 'fear-rule22-badge';
      badge.textContent = RULE_22_BADGE_TEXT;
      badge.title = describeRule22Result(result) || 'Нарушение правила 2.2';
      btn.insertAdjacentElement('afterend', badge);
    }
    if (row) row.classList.add('fear-rule22-row');
  };

  const applyRule22ById = (id) => {
    const key = Number(id);
    const result = rule22Cache.get(key);
    if (!result) return;
    document.querySelectorAll(`.fear-ticket-detail-btn[data-report-id="${key}"]`).forEach((btn) => {
      applyRule22BadgeToButton(btn, result);
    });
  };

  const bindRule22ToButton = (id, detailBtn) => {
    const key = Number(id);
    if (!Number.isFinite(key)) return;
    if (rule22Cache.has(key)) {
      const cached = rule22Cache.get(key);
      if (cached && cached.status === 'error') {
        if (Date.now() - (cached.checkedAt || 0) < RULE22_RETRY_MS) return;
        rule22Cache.delete(key);
      } else {
        applyRule22BadgeToButton(detailBtn, cached);
        return;
      }
    }
    if (rule22Queued.has(key)) return;
    rule22Queued.add(key);
    rule22Queue.push(key);
    // Не блокируем клик/рендер — проверка идёт в фоне.
    setTimeout(runRule22Queue, 0);
  };

  const runRule22Queue = async () => {
    if (rule22Running) return;
    rule22Running = true;
    try {
      while (rule22Queue.length) {
        // Ушли со страницы тикетов — не тратим запросы
        if (!isTicketRelatedPage()) {
          rule22Queue.length = 0;
          rule22Queued.clear();
          break;
        }
        const id = rule22Queue.shift();
        if (rule22Cache.has(id)) {
          rule22Queued.delete(id);
          applyRule22ById(id);
          continue;
        }
        try {
          const report = await fetchReportDetail(id);
          const result = analyzeTicketRule22(report);
          result.intruder = result.intruder || (report && (report.intruder || report.intruder_name)) || '';
          result.intruder_steamid = result.intruder_steamid || (report && report.intruder_steamid) || '';
          rule22Cache.set(id, result);
          applyRule22ById(id);
        } catch (err) {
          console.warn('[FearHistory] rule 2.2 scan:', id, err);
          rule22Cache.set(id, { status: 'error', matches: [], checkedAt: Date.now() });
        } finally {
          rule22Queued.delete(id);
        }
        // Бережём API: не больше одного запроса раз в ~0.45 c
        await rule22Delay(450);
      }
    } finally {
      rule22Running = false;
    }
  };

  const ensureRule22BadgeForButton = (detailBtn, reportId) => {
    if (!detailBtn || reportId == null) return;
    bindRule22ToButton(reportId, detailBtn);
  };

  const getTicketIdFromUrl = () => {
    const m = (location.pathname || '').match(/\/admin\/ticket\/(\d+)/i);
    return m ? m[1] : null;
  };

  const ensureTicketModalStyles = () => {
    if (document.getElementById('fear-ticket-modal-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-ticket-modal-style';
    style.textContent = `
      #fear-ticket-overlay {
        position: fixed; inset: 0;
        background: rgba(0,0,0,0.5);
        backdrop-filter: saturate(120%) blur(3px);
        z-index: 100010;
        display: flex; align-items: center; justify-content: center;
        padding: 24px;
        opacity: 0; transition: opacity .15s ease;
      }
      #fear-ticket-overlay.open { opacity: 1; }
      .fear-ticket-modal {
        width: min(1100px, 96vw);
        max-height: 90vh;
        overflow: auto;
        background: #12121c;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 16px;
        box-shadow: 0 24px 64px rgba(0,0,0,0.55);
        padding: 20px 22px;
        color: #E8EAF0;
      }
      .fear-ticket-header {
        display: flex; align-items: center; justify-content: space-between;
        margin-bottom: 16px; gap: 12px;
      }
      .fear-ticket-title {
        margin: 0; font-weight: 700; font-size: 20px; color: #fff;
        display: flex; align-items: center; gap: 10px;
      }
      .fear-ticket-close {
        cursor: pointer; line-height: 1;
        width: 34px; height: 34px; padding: 0;
        box-sizing: border-box;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.1);
        background: transparent; color: #A5ACC7;
        display: inline-flex; align-items: center; justify-content: center;
        transition: background .15s ease, color .15s ease;
      }
      .fear-ticket-close:hover { background: rgba(255,255,255,0.06); color: #fff; }
      .fear-ticket-close svg { width: 16px; height: 16px; display: block; }
      .fear-ticket-export-btn {
        display: inline-flex; align-items: center; gap: 4px;
      }
      .fear-ticket-export-btn svg { width: 14px; height: 14px; }
      .fear-ticket-grid {
        display: grid;
        grid-template-columns: minmax(280px, 380px) 1fr;
        gap: 14px;
      }
      @media (max-width: 860px) {
        .fear-ticket-grid { grid-template-columns: 1fr; }
      }
      .fear-ticket-panel {
        background: rgba(255,255,255,0.03);
        border: 1px solid rgba(255,255,255,0.06);
        border-radius: 14px;
        padding: 14px 16px;
      }
      .fear-ticket-panel-title {
        margin: 0 0 12px; font-weight: 700; font-size: 13px;
        letter-spacing: 0.04em; color: #A5ACC7; text-transform: uppercase;
      }
      .fear-ticket-chat-header {
        display: flex; align-items: center; justify-content: space-between;
        gap: 10px; margin-bottom: 12px;
      }
      .fear-ticket-chat-header .fear-ticket-panel-title {
        margin: 0;
      }
      .fear-ticket-export-btn {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 6px 12px; border-radius: 8px;
        border: 1px solid rgba(255,255,255,0.12);
        background: rgba(255,255,255,0.06);
        color: #E8EAF0 !important;
        font-size: 12px; font-weight: 600;
        cursor: pointer; font-family: inherit;
        white-space: nowrap;
        transition: background .15s ease, border-color .15s ease;
      }
      .fear-ticket-export-btn:hover {
        background: rgba(255,255,255,0.12);
        border-color: rgba(255,255,255,0.22);
        color: #fff !important;
      }
      .fear-ticket-export-btn:disabled {
        opacity: 0.45; cursor: not-allowed;
      }
      .fear-ticket-line {
        display: flex; justify-content: space-between; align-items: center;
        gap: 12px; padding: 6px 0; font-size: 14px;
      }
      .fear-ticket-line-label { color: #A5ACC7; flex-shrink: 0; }
      .fear-ticket-line-value {
        color: #fff; text-align: right; word-break: break-all;
        display: inline-flex; align-items: center; gap: 8px;
      }
      .fear-ticket-line-value a { color: #fff; text-decoration: none; }
      .fear-ticket-line-value a:hover { text-decoration: underline; }
      .fear-ticket-avatar {
        width: 22px; height: 22px; border-radius: 50%; object-fit: cover;
      }
      .fear-ticket-reason {
        margin-top: 10px; padding: 10px 12px;
        background: rgba(255,255,255,0.04);
        border-radius: 10px; border: 1px solid rgba(255,255,255,0.06);
      }
      .fear-ticket-reason-label { color: #A5ACC7; font-size: 13px; margin-bottom: 4px; }
      .fear-ticket-reason-text { color: #fff; font-size: 14px; white-space: pre-wrap; }
      .fear-ticket-chat {
        display: flex; flex-direction: column; gap: 12px;
        max-height: 60vh; overflow-y: auto; padding-right: 4px;
      }
      .fear-ticket-chat-empty { color: #6B7280; font-size: 14px; padding: 12px 0; }
      .fear-ticket-msg-head {
        display: flex; align-items: center; gap: 8px; margin-bottom: 4px;
        font-size: 13px; color: #A5ACC7;
      }
      .fear-ticket-msg-name { color: #E8EAF0; font-weight: 500; }
      .fear-ticket-msg-bubble {
        display: inline-block; max-width: 100%;
        background: rgba(255,255,255,0.06);
        border-radius: 12px; padding: 8px 12px;
        color: #fff; font-size: 14px; white-space: pre-wrap; word-break: break-word;
      }
      .fear-ticket-loading, .fear-ticket-error {
        color: #A5ACC7; padding: 24px; text-align: center;
      }
      .fear-ticket-error { color: #F65C5C; }
      /* «Подробнее» = размер «Принять» */
      .fear-ticket-detail-btn {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        padding: 8px 14px !important;
        border-radius: 10px !important;
        border: 1px solid rgba(255,255,255,0.14) !important;
        background: rgba(255,255,255,0.06) !important;
        color: #F0F1F5 !important;
        font-size: 13px !important;
        font-weight: 600 !important;
        cursor: pointer;
        text-decoration: none !important;
        transition: background .15s ease, border-color .15s ease, transform .1s ease;
        white-space: nowrap !important;
        font-family: inherit;
        flex: 0 0 auto !important;
        min-width: 110px !important;
        width: auto !important;
        max-width: 122px !important;
        min-height: 34px !important;
        max-height: 34px !important;
        height: 34px !important;
        box-sizing: border-box !important;
        line-height: 1 !important;
      }
      .fear-ticket-detail-btn:hover {
        background: rgba(255,255,255,0.12) !important;
        border-color: rgba(255,255,255,0.25) !important;
        color: #fff !important;
      }
      .fear-ticket-detail-btn:disabled {
        opacity: 0.5; cursor: not-allowed;
      }

      /* Нарушение правила 2.2 — бейдж рядом с «Подробнее» */
      .fear-rule22-badge {
        display: inline-flex !important;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto !important;
        padding: 4px 7px;
        border-radius: 999px;
        background: rgba(239, 68, 68, 0.14);
        border: 1px solid rgba(239, 68, 68, 0.42);
        color: #FCA5A5 !important;
        font-size: 10px;
        font-weight: 700;
        line-height: 1;
        white-space: nowrap;
        letter-spacing: 0.01em;
        cursor: help;
        user-select: none;
      }
      .fear-rule22-row {
        box-shadow: inset 3px 0 0 rgba(239, 68, 68, 0.75);
      }
      .fear-ticket-admin-tag,
      .fear-ticket-admin-badge,
      .fear-th-admin-tag {
        display: inline-flex !important;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto !important;
        margin-left: 6px;
        padding: 2px 6px;
        border-radius: 999px;
        background: rgba(88, 101, 242, 0.16);
        border: 1px solid rgba(88, 101, 242, 0.32);
        color: #C7D2FE !important;
        font-size: 11px;
        font-weight: 700;
        line-height: 1.2;
        white-space: nowrap;
        user-select: none;
      }
      /* Баннер в модалке истории чата */
      .fear-ticket-rule22-banner {
        margin-bottom: 12px;
        padding: 10px 12px;
        border-radius: 12px;
        background: rgba(239, 68, 68, 0.1);
        border: 1px solid rgba(239, 68, 68, 0.38);
        color: #F3F4F8;
        font-size: 13px;
        line-height: 1.45;
      }
      .fear-ticket-rule22-banner-title {
        display: flex;
        align-items: center;
        gap: 6px;
        color: #FCA5A5;
        font-weight: 700;
        margin-bottom: 4px;
      }
      .fear-ticket-rule22-quote {
        margin-top: 6px;
        padding: 6px 9px;
        border-radius: 8px;
        background: rgba(0, 0, 0, 0.28);
        color: #E8EAF0;
        font-size: 12px;
        white-space: pre-wrap;
        word-break: break-word;
      }

      /* Фикс колонки «Действие» + одинаковый размер кнопок */
      .data-table--tickets-open {
        --cols: minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1.3fr) minmax(0, 1.1fr) 370px !important;
      }
      .data-table__cell--end {
        overflow: visible !important;
        padding-left: 16px !important;
        min-width: 0;
      }
      .data-table__cell--end > div {
        display: flex !important;
        flex-wrap: nowrap !important;
        align-items: center !important;
        justify-content: flex-end !important;
        gap: 8px !important;
        min-width: max-content !important;
        width: 100%;
      }
      .data-table__cell--end .default-button,
      .data-table__cell--end .default-button.blue {
        flex: 0 0 auto !important;
        min-width: 110px !important;
        width: auto !important;
        max-width: 122px !important;
        min-height: 34px !important;
        max-height: 34px !important;
        height: 34px !important;
        padding: 8px 14px !important;
        border-radius: 10px !important;
        font-size: 13px !important;
        font-weight: 600 !important;
        box-sizing: border-box !important;
      }
      .data-table__cell--end .reports-count-badge {
        flex: 0 0 auto !important;
        position: relative;
        z-index: 1;
      }
      .sub-report-row .data-table__cell--end > div,
      .sub-reports-container .data-table__cell--end > div {
        display: flex !important;
        flex-wrap: nowrap !important;
        align-items: center !important;
        justify-content: flex-end !important;
        gap: 8px !important;
        min-width: max-content !important;
      }

      /* Поиск в админке/тикетах: белый текст */
      .text-input input,
      .text-input.leaderboard-search input,
      input[type="search"],
      input[type="text"] {
        color: #F0F1F5 !important;
        -webkit-text-fill-color: #F0F1F5 !important;
        caret-color: #F0F1F5;
      }
      .text-input input::placeholder,
      .text-input.leaderboard-search input::placeholder,
      input[type="search"]::placeholder,
      input[type="text"]::placeholder {
        color: #6B7280 !important;
        -webkit-text-fill-color: #6B7280 !important;
        opacity: 1;
      }

      /* Фильтры тикетов — только внутри админки/таблиц, не трогаем шапку сайта
         (общие .header-nav-buttons уже в ensureSiteReadabilityStyles) */
      .data-table--tickets-open .header-nav-buttons,
      [class*="ticket"] .header-nav-buttons:not(header .header-nav-buttons) {
        gap: 4px !important;
        padding: 4px !important;
        border-radius: 14px !important;
      }

      /* Кнопка «Принять» не должна получать синий hover от сайта. */
      .data-table__cell--end .default-button.blue,
      .data-table__cell--end .default-button.blue:hover,
      .data-table__cell--end .default-button.blue:focus,
      .data-table__cell--end .default-button.blue:focus-visible {
        background: var(--fp-accent, #dd4242) !important;
        background-color: var(--fp-accent, #dd4242) !important;
        border-color: var(--fp-accent, #dd4242) !important;
        color: var(--fp-text, #fff) !important;
        box-shadow: 0 6px 18px color-mix(in srgb, var(--fp-accent, #dd4242) 42%, transparent) !important;
        outline: none !important;
      }
      .data-table__cell--end .default-button.blue p {
        color: var(--fp-text, #fff) !important;
      }
      .data-table__cell--end .default-button.blue::before,
      .data-table__cell--end .default-button.blue:hover::before,
      .data-table__cell--end .default-button.blue:focus::before,
      .data-table__cell--end .default-button.blue:focus-visible::before {
        opacity: 0 !important;
        background: none !important;
        background-image: none !important;
        box-shadow: none !important;
        pointer-events: none !important;
      }
    `;
    document.head.appendChild(style);
  };

  const openTicketPreviewModal = async (reportId, prefetchedDetail) => {
    ensureTicketModalStyles();
    const old = document.getElementById('fear-ticket-overlay');
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = 'fear-ticket-overlay';

    const modal = document.createElement('div');
    modal.className = 'fear-ticket-modal';

    const header = document.createElement('div');
    header.className = 'fear-ticket-header';
    const title = document.createElement('p');
    title.className = 'fear-ticket-title';
    title.textContent = '';
    const titleIcon = makeSvgIcon(ICONS.ticket, { size: 18, stroke: '#8B9CF7' });
    titleIcon.style.display = 'inline-block';
    titleIcon.style.verticalAlign = 'middle';
    titleIcon.style.marginRight = '8px';
    title.appendChild(titleIcon);
    title.appendChild(document.createTextNode(`ТИКЕТ #${reportId}`));
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fear-ticket-close';
    closeBtn.title = 'Закрыть';
    setBtnIcon(closeBtn, 'close');
    header.appendChild(title);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.innerHTML = '<p class="fear-ticket-loading">Загрузка...</p>';

    modal.appendChild(header);
    modal.appendChild(body);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const closeModal = () => {
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('open');
      setTimeout(() => overlay.remove(), 150);
    };
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => overlay.classList.add('open'));

    try {
      const n = prefetchedDetail || (await fetchReportDetail(reportId));
      title.textContent = '';
      const titleIcon2 = makeSvgIcon(ICONS.ticket, { size: 18, stroke: '#8B9CF7' });
      titleIcon2.style.display = 'inline-block';
      titleIcon2.style.verticalAlign = 'middle';
      titleIcon2.style.marginRight = '8px';
      title.appendChild(titleIcon2);
      title.appendChild(document.createTextNode(`ТИКЕТ #${n.id || reportId}`));

      const person = (name, steamid, avatar) => {
        const wrap = document.createElement('span');
        wrap.className = 'fear-ticket-line-value';
        if (avatar) {
          const img = document.createElement('img');
          img.className = 'fear-ticket-avatar';
          img.src = avatar;
          img.loading = 'lazy';
          img.alt = '';
          wrap.appendChild(img);
        }
        if (steamid) {
          const a = document.createElement('a');
          a.href = `/profile/${steamid}`;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = name || steamid;
          wrap.appendChild(a);
        } else {
          const span = document.createElement('span');
          span.textContent = name || '—';
          wrap.appendChild(span);
        }
        return wrap;
      };

      const line = (label, valueNode) => {
        const row = document.createElement('div');
        row.className = 'fear-ticket-line';
        const lab = document.createElement('div');
        lab.className = 'fear-ticket-line-label';
        lab.textContent = label;
        row.appendChild(lab);
        if (typeof valueNode === 'string') {
          const v = document.createElement('div');
          v.className = 'fear-ticket-line-value';
          v.textContent = valueNode;
          row.appendChild(v);
        } else {
          row.appendChild(valueNode);
        }
        return row;
      };

      const grid = document.createElement('div');
      grid.className = 'fear-ticket-grid';

      // Левая колонка — инфо (без вердикта)
      const left = document.createElement('div');
      left.className = 'fear-ticket-panel';
      left.appendChild(line('Отправитель:', person(n.sender, n.sender_steamid, n.sender_avatar)));
      const intruderValue = person(n.intruder, n.intruder_steamid, n.intruder_avatar);
      left.appendChild(line('Нарушитель:', intruderValue));
      appendAdminRoleTag(intruderValue, n.intruder_steamid);
      left.appendChild(line('SteamID64 нарушителя:', n.intruder_steamid || 'Неизвестно'));
      left.appendChild(line('SteamID64 отправителя:', n.sender_steamid || 'Неизвестно'));
      left.appendChild(line('Название сервера:', n.server_name || 'Неизвестно'));
      const ip = [n.server_ip, n.server_port].filter(Boolean).join(':') || '—';
      left.appendChild(line('IP Сервера:', ip));
      left.appendChild(line('Дата создания:', formatTicketDate(n.created_at || n.created || n.date)));

      const reasonBox = document.createElement('div');
      reasonBox.className = 'fear-ticket-reason';
      reasonBox.innerHTML = `<div class="fear-ticket-reason-label">Причина тикета:</div>`;
      const reasonText = document.createElement('div');
      reasonText.className = 'fear-ticket-reason-text';
      reasonText.textContent = n.reason || '—';
      reasonBox.appendChild(reasonText);
      left.appendChild(reasonBox);

      // Правая колонка — чат
      const right = document.createElement('div');
      right.className = 'fear-ticket-panel';

      // Автопроверка правила 2.2 (история чата уже загружена)
      const rule22 = analyzeTicketRule22(n);
      const rule22Id = Number(n.id);
      if (Number.isFinite(rule22Id)) rule22Cache.set(rule22Id, rule22);
      if (rule22.status === 'violation') {
        const banner = document.createElement('div');
        banner.className = 'fear-ticket-rule22-banner';
        const bannerTitle = document.createElement('div');
        bannerTitle.className = 'fear-ticket-rule22-banner-title';
        bannerTitle.textContent = `Нарушение 2.2 — ${RULE_22_LABEL}`;
        banner.appendChild(bannerTitle);
        const first = rule22.matches && rule22.matches[0];
        if (first) {
          const quote = document.createElement('div');
          quote.className = 'fear-ticket-rule22-quote';
          quote.textContent = `${first.author}: ${first.text.slice(0, 300)}`;
          banner.appendChild(quote);
        }
        if (rule22.matches && rule22.matches.length > 1) {
          const more = document.createElement('div');
          more.className = 'fear-ticket-rule22-quote';
          more.textContent = `Ещё совпадений: ${rule22.matches.length - 1}`;
          banner.appendChild(more);
        }
        right.appendChild(banner);
      }

      const chatHeader = document.createElement('div');
      chatHeader.className = 'fear-ticket-chat-header';
      const chatTitle = document.createElement('p');
      chatTitle.className = 'fear-ticket-panel-title';
      chatTitle.textContent = 'История чата';
      const exportBtn = document.createElement('button');
      exportBtn.type = 'button';
      exportBtn.className = 'fear-ticket-export-btn';
      exportBtn.title = 'Скачать историю чата в .txt';
      setBtnIcon(exportBtn, 'download', { size: 14, label: '.txt' });
      exportBtn.style.padding = '6px 12px';
      exportBtn.style.width = 'auto';
      exportBtn.style.height = 'auto';
      const logs = Array.isArray(n.chat_logs) ? n.chat_logs : [];
      if (!logs.length) {
        exportBtn.disabled = true;
        exportBtn.title = 'Нет сообщений для экспорта';
      } else {
        exportBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            downloadTicketChatTxt(n);
            setBtnIcon(exportBtn, 'check', { size: 14, label: 'Готово' });
            setTimeout(() => setBtnIcon(exportBtn, 'download', { size: 14, label: '.txt' }), 1200);
          } catch (err) {
            console.warn('[FearHistory] chat txt export:', err);
            exportBtn.textContent = 'Ошибка';
            setTimeout(() => setBtnIcon(exportBtn, 'download', { size: 14, label: '.txt' }), 1500);
          }
        });
      }
      chatHeader.appendChild(chatTitle);
      chatHeader.appendChild(exportBtn);
      right.appendChild(chatHeader);

      const chat = document.createElement('div');
      chat.className = 'fear-ticket-chat';
      if (!logs.length) {
        const empty = document.createElement('div');
        empty.className = 'fear-ticket-chat-empty';
        empty.textContent = 'Сообщений нет';
        chat.appendChild(empty);
      } else {
        logs.forEach((msg) => {
          const block = document.createElement('div');
          const head = document.createElement('div');
          head.className = 'fear-ticket-msg-head';
          const img = document.createElement('img');
          img.className = 'fear-ticket-avatar';
          img.src = msg.avatar || n.intruder_avatar || '/default-avatar.png';
          img.loading = 'lazy';
          img.alt = '';
          const name = document.createElement('span');
          name.className = 'fear-ticket-msg-name';
          name.textContent = msg.player_name || msg.name || 'Игрок';
          const date = document.createElement('span');
          date.textContent = formatTicketDate(msg.created_at || msg.date || msg.time);
          head.appendChild(img);
          head.appendChild(name);
          head.appendChild(date);
          const bubble = document.createElement('div');
          bubble.className = 'fear-ticket-msg-bubble';
          bubble.textContent = msg.message || msg.text || '';
          block.appendChild(head);
          block.appendChild(bubble);
          chat.appendChild(block);
        });
      }
      right.appendChild(chat);

      grid.appendChild(left);
      grid.appendChild(right);
      body.innerHTML = '';
      body.appendChild(grid);
    } catch (err) {
      console.error('[FearHistory] ticket preview:', err);
      body.innerHTML = `<p class="fear-ticket-error">${err.message || 'Не удалось загрузить тикет'}</p>`;
    }
  };

  const normalizeTicketName = (s) =>
    String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

  const getTicketRowForButton = (btn) =>
    btn.closest('tr') ||
    btn.closest('.data-table__row, .sub-report-row, [class*="report"]') ||
    btn.parentElement;

  // Сопоставить кнопку «Принять» с report id по тексту строки / порядку.
  // ВАЖНО: порядок (индексный) fallback — крайняя мера, он ненадёжен при
  // перерисовке/сортировке таблицы, поэтому сначала точные совпадения.
  const resolveReportIdForAcceptButton = (acceptBtn, reports) => {
    const row = getTicketRowForButton(acceptBtn);
    const rowText = (row && row.textContent) || '';
    const rowNorm = normalizeTicketName(rowText);

    // 1) data-атрибуты — самый надёжный источник
    const dataId =
      acceptBtn.getAttribute('data-report-id') ||
      (row && (row.getAttribute('data-id') || row.getAttribute('data-report-id')));
    if (dataId && /^\d+$/.test(dataId)) return Number(dataId);

    if (Array.isArray(reports) && reports.length) {
      // 2) Точное совпадение steamid
      const steamMatch = rowNorm.match(/\b(7656119\d{10})\b/);
      if (steamMatch) {
        const sid = steamMatch[1];
        const found = reports.find(
          (r) =>
            String(r.intruder_steamid) === sid ||
            String(r.sender_steamid) === sid
        );
        if (found) return found.id;
      }

      // 3) Точное совпадение имени нарушителя (имя целиком, нормализованное)
      const byName = reports.filter((r) => {
        const name = normalizeTicketName(r.intruder);
        return name && name.length >= 3 && rowNorm.includes(name);
      });
      if (byName.length === 1) return byName[0].id;
      if (byName.length > 1) {
        // Несколько тикетов на одного игрока — уточняем по причине
        const byReason = byName.filter(
          (r) => r.reason && rowNorm.includes(normalizeTicketName(r.reason))
        );
        if (byReason.length === 1) return byReason[0].id;
        // Самый свежий тикет (максимальный id)
        byName.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
        return byName[0].id;
      }
    }

    // 4) Прямой id в тексте (#123 / Тикет 123)
    const idMatch = rowText.match(/(?:#|тикет\s*#?\s*)(\d{3,})/i);
    if (idMatch) {
      const id = Number(idMatch[1]);
      if (!Array.isArray(reports) || !reports.length) return id;
      if (reports.some((r) => Number(r.id) === id)) return id;
    }

    // 5) Fallback по порядку — только если количества совпадают
    //    (иначе индекс почти гарантированно указывает на чужой тикет)
    const allAccept = findAcceptButtons();
    const idx = allAccept.indexOf(acceptBtn);
    if (idx >= 0 && allAccept.length === reports.length && reports[idx]) {
      return reports[idx].id;
    }
    return null;
  };

  // Проверка, что загруженный тикет действительно относится к строке,
  // из которой его открыли (защита от «модалки другого игрока»)
  const ticketDetailMatchesRow = (acceptBtn, detail) => {
    if (!detail) return false;
    const row = getTicketRowForButton(acceptBtn);
    if (!row) return true;
    const rowNorm = normalizeTicketName(row.textContent || '');
    if (!rowNorm) return true;

    const steam = (rowNorm.match(/\b(7656119\d{10})\b/) || [])[1];
    if (steam) {
      return (
        String(detail.intruder_steamid || '') === steam ||
        String(detail.sender_steamid || '') === steam
      );
    }

    const intruder = normalizeTicketName(detail.intruder);
    if (intruder && intruder.length >= 3) {
      return rowNorm.includes(intruder);
    }
    return true;
  };

  // Найти id тикета по содержимому строки (имя/steamid игрока из модалки)
  const findReportIdByRowContent = (acceptBtn, detail, reports) => {
    const row = getTicketRowForButton(acceptBtn);
    if (!row || !Array.isArray(reports)) return null;
    const rowNorm = normalizeTicketName(row.textContent || '');

    const steam = (rowNorm.match(/\b(7656119\d{10})\b/) || [])[1];
    if (steam) {
      const found = reports.find(
        (r) =>
          String(r.intruder_steamid) === steam ||
          String(r.sender_steamid) === steam
      );
      if (found && Number(found.id) !== Number(detail.id)) return found.id;
    }

    // Если в строке указано имя игрока — ищем тикет именно с этим именем
    const names = reports
      .map((r) => normalizeTicketName(r.intruder))
      .filter((n) => n && n.length >= 3 && rowNorm.includes(n));
    if (names.length) {
      const nameSet = new Set(names);
      const candidates = reports.filter((r) => nameSet.has(normalizeTicketName(r.intruder)));
      if (candidates.length) {
        candidates.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
        if (Number(candidates[0].id) !== Number(detail.id)) return candidates[0].id;
      }
    }
    return null;
  };

  // Ищем именно «внешнюю» кнопку .default-button с текстом «Принять»
  // (не вложенный <p> и не «Принять все»).
  const findAcceptButtons = () => {
    const nodes = [
      ...document.querySelectorAll('a.default-button, button.default-button, .default-button'),
    ];
    return nodes.filter((el) => {
      // Берём только «листовой» контрол: не контейнер с несколькими кнопками
      const own = (el.childNodes.length
        ? [...el.childNodes].map((n) => (n.textContent || '').trim()).join(' ')
        : el.textContent || ''
      ).replace(/\s+/g, ' ').trim();
      // textContent кнопки целиком
      const full = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (full !== 'Принять' && own !== 'Принять') return false;
      // Пропускаем disabled
      if (el.classList.contains('disabled') || el.getAttribute('aria-disabled') === 'true') {
        return false;
      }
      return true;
    });
  };

  // Экспорт .txt на странице открытого тикета (/admin/ticket/{id})
  const injectTicketPageExportButton = () => {
    if (!isSingleTicketPage()) return;
    if (document.getElementById('fear-ticket-page-export')) return;

    ensureTicketModalStyles();

    const ticketId = getTicketIdFromUrl();
    if (!ticketId) return;

    // Ищем заголовок «ИСТОРИЯ ЧАТА» или блок чата / шапку тикета
    const findMount = () => {
      const all = document.querySelectorAll('h1, h2, h3, h4, p, span, div, strong');
      for (const el of all) {
        const t = (el.textContent || '').trim();
        if (/^история\s+чата$/i.test(t) && el.children.length === 0) return el;
      }
      for (const el of all) {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (/^тикет\s*#?\s*\d+/i.test(t) && t.length < 40) return el;
      }
      return null;
    };

    const anchor = findMount();
    if (!anchor || !anchor.parentElement) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'fear-ticket-page-export';
    btn.className = 'fear-ticket-export-btn';
    btn.title = 'Скачать тикет и историю чата в .txt';
    setBtnIcon(btn, 'download', { size: 14, label: 'Экспорт .txt' });
    btn.style.marginLeft = '10px';
    btn.style.verticalAlign = 'middle';

    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.disabled) return;
      btn.disabled = true;
      const prevLabel = 'Экспорт .txt';
      setBtnIcon(btn, 'download', { size: 14, label: '…' });
      try {
        const report = await fetchReportDetail(ticketId);
        if (!report) throw new Error('Тикет не загружен');
        downloadTicketChatTxt(report);
        setBtnIcon(btn, 'check', { size: 14, label: 'Готово' });
        setTimeout(() => setBtnIcon(btn, 'download', { size: 14, label: prevLabel }), 1400);
      } catch (err) {
        console.warn('[FearHistory] ticket page export:', err);
        setBtnIcon(btn, 'download', { size: 14, label: 'Ошибка' });
        try { showToast(err.message || 'Ошибка экспорта', 'error'); } catch (_) {}
        setTimeout(() => setBtnIcon(btn, 'download', { size: 14, label: prevLabel }), 1600);
      } finally {
        btn.disabled = false;
      }
    });

    // Рядом с заголовком чата / тикета
    const parent = anchor.parentElement;
    const parentStyle = window.getComputedStyle(parent);
    if (parentStyle.display.includes('flex') || parentStyle.display === 'grid') {
      parent.appendChild(btn);
    } else {
      anchor.insertAdjacentElement('afterend', btn);
    }

    // Автопроверка истории чата на правила 2.2 (без принятия тикета)
    setTimeout(async () => {
      try {
        const report = await fetchReportDetail(ticketId);
        if (!report) return;
        const result = analyzeTicketRule22(report);
        result.intruder = result.intruder || report.intruder || report.intruder_name || '';
        result.intruder_steamid = result.intruder_steamid || report.intruder_steamid || '';
        rule22Cache.set(Number(ticketId), result);
        let ruleBadge = null;
        if (result.status === 'violation' && !document.getElementById('fear-ticket-page-rule22')) {
          const badge = document.createElement('span');
          badge.id = 'fear-ticket-page-rule22';
          badge.className = 'fear-rule22-badge';
          badge.textContent = RULE_22_BADGE_TEXT;
          badge.title = describeRule22Result(result) || 'Нарушение правила 2.2';
          badge.style.marginLeft = '8px';
          badge.style.verticalAlign = 'middle';
          btn.insertAdjacentElement('afterend', badge);
          ruleBadge = badge;
        }
        if (result.intruder_steamid) {
          // Отдельный маркер роли рядом с кнопкой (на странице тикета)
          getAdminRoleLabel(result.intruder_steamid).then((label) => {
            if (!label || document.getElementById('fear-ticket-page-admin-role')) return;
            const tag = document.createElement('span');
            tag.id = 'fear-ticket-page-admin-role';
            tag.className = 'fear-ticket-admin-tag';
            tag.textContent = `(${label})`;
            tag.title = `Роль нарушителя в профиле: ${label === 'админ+' ? 'Админ+' : 'Админ'}`;
            (ruleBadge || btn).insertAdjacentElement('afterend', tag);
          }).catch(() => {});
        }
      } catch (err) {
        console.warn('[FearHistory] ticket page rule 2.2:', err);
      }
    }, 700);
  };

  const injectTicketDetailButtons = () => {
    if (!isTicketsPage()) return;

    ensureTicketModalStyles();

    // Prefetch списка в фоне — не блокирует появление кнопок
    fetchReportsList().catch(() => {});

    const acceptButtons = findAcceptButtons().filter((el) => {
      if (el.dataset.fearTicketBound) return false;
      const parent = el.parentElement;
      if (parent && [...parent.children].some((c) => c.classList && c.classList.contains('fear-ticket-detail-btn'))) {
        return false;
      }
      if (el.nextElementSibling && el.nextElementSibling.classList.contains('fear-ticket-detail-btn')) {
        return false;
      }
      return true;
    });

    if (!acceptButtons.length) return;

    // Кнопки сразу, без ожидания API
    acceptButtons.forEach((btn) => {
      if (btn.dataset.fearTicketBound) return;
      btn.dataset.fearTicketBound = '1';

      // Штатный hover сайта красит кнопку в синий. Фиксируем цвет темы
      // непосредственно на каждой найденной кнопке, включая SPA-перерисовки.
      const applyAcceptTheme = () => {
        btn.style.setProperty('background', 'var(--fp-accent)', 'important');
        btn.style.setProperty('background-color', 'var(--fp-accent)', 'important');
        btn.style.setProperty('border-color', 'var(--fp-accent)', 'important');
        btn.style.setProperty('color', 'var(--fp-text)', 'important');
        btn.style.setProperty('box-shadow', '0 6px 18px color-mix(in srgb, var(--fp-accent) 42%, transparent)', 'important');
      };
      btn.addEventListener('mouseenter', applyAcceptTheme, true);
      btn.addEventListener('focus', applyAcceptTheme, true);

      const parent = btn.parentElement;
      if (!parent) return;

      const detailBtn = document.createElement('button');
      detailBtn.type = 'button';
      detailBtn.className = 'fear-ticket-detail-btn';
      detailBtn.textContent = 'Подробнее';
      detailBtn.style.marginLeft = '8px';

      // Разрешаем id заранее в фоне, чтобы клик открывал модалку мгновенно
      let pendingId = null;
      const resolveIdAsync = async () => {
        try {
          let reports = reportsListCache;
          if (!reports || !reports.length) {
            reports = await fetchReportsList();
          }
          let id = resolveReportIdForAcceptButton(btn, reports || []);
          if (!id && reportsListCache && reportsListCache.length) {
            // Кэш устарел/пуст по контенту — одно обновление списка
            reports = await fetchReportsList(true);
            id = resolveReportIdForAcceptButton(btn, reports || []);
          }
          if (id) {
            pendingId = id;
            detailBtn.dataset.reportId = String(id);
            ensureRule22BadgeForButton(detailBtn, id);
          }
        } catch (_) {}
      };
      resolveIdAsync();

      const openWithVerification = async () => {
        let id = pendingId || Number(detailBtn.dataset.reportId) || null;
        if (!id) {
          let reports = reportsListCache;
          if (!reports || !reports.length) reports = await fetchReportsList(true);
          id = resolveReportIdForAcceptButton(btn, reports || []);
        }
        if (!id) {
          showToast('Не удалось определить ID тикета', 'error');
          return;
        }

        let detail = await fetchReportDetail(id);
        // Защита от «модалки другого игрока»: сверяем тикет со строкой
        if (!ticketDetailMatchesRow(btn, detail)) {
          const reports = await fetchReportsList(true);
          const fixedId = findReportIdByRowContent(btn, detail, reports);
          if (fixedId) {
            id = fixedId;
            detail = await fetchReportDetail(fixedId);
          }
        }
        pendingId = id;
        detailBtn.dataset.reportId = String(id);
        ensureRule22BadgeForButton(detailBtn, id);
        await openTicketPreviewModal(id, detail);
      };

      detailBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (detailBtn.disabled) return;
        detailBtn.disabled = true;
        const original = detailBtn.textContent;
        detailBtn.textContent = '...';
        try {
          await openWithVerification();
        } catch (err) {
          console.error('[FearHistory] ticket detail:', err);
          showToast(err.message || 'Ошибка загрузки тикета', 'error');
        } finally {
          detailBtn.disabled = false;
          detailBtn.textContent = original;
        }
      });

      if (btn.nextSibling) {
        parent.insertBefore(detailBtn, btn.nextSibling);
      } else {
        parent.appendChild(detailBtn);
      }
    });
  };

  // ---------- Быстрые вердикты (пресеты) ----------
  // Встраиваются в список «ВЫБЕРИТЕ РЕШЕНИЕ» как ещё один radio-пункт
  // с тем же кружком и интервалом, что у штатных опций сайта.

  const ensureVerdictPresetStyles = () => {
    if (document.getElementById('fear-verdict-preset-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-verdict-preset-style';
    style.textContent = `
      .fear-verdict-radio-item {
        display: flex;
        align-items: center;
        gap: 10px;
        cursor: pointer;
        user-select: none;
        color: inherit;
        font: inherit;
        line-height: 1.35;
      }
      .fear-verdict-radio-item .fear-verdict-radio-dot {
        width: 18px;
        height: 18px;
        min-width: 18px;
        border-radius: 50%;
        border: 2px solid rgba(160, 168, 190, 0.55);
        background: transparent;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: border-color .15s ease, background .15s ease, box-shadow .15s ease;
      }
      .fear-verdict-radio-item .fear-verdict-radio-dot::after {
        content: '';
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: transparent;
        transition: background .15s ease;
      }
      .fear-verdict-radio-item.is-checked .fear-verdict-radio-dot {
        border-color: #5865F2;
        box-shadow: 0 0 0 3px rgba(88, 101, 242, 0.18);
      }
      .fear-verdict-radio-item.is-checked .fear-verdict-radio-dot::after {
        background: #5865F2;
      }
      .fear-verdict-radio-item:hover .fear-verdict-radio-dot {
        border-color: rgba(88, 101, 242, 0.7);
      }
      /* Старые кнопки «Быстрый вердикт» больше не показываем */
      .fear-verdict-presets { display: none !important; }
    `;
    document.head.appendChild(style);
  };

  const hasTicketCloseForm = () => {
    const bodyText = (document.body && document.body.innerText) || '';
    if (/выберите\s+решение/i.test(bodyText)) return true;
    if (/закрыть\s+тикет/i.test(bodyText)) return true;
    if (/введите\s+результат\s+рассмотрения/i.test(bodyText)) return true;
    return !!document.querySelector(
      'textarea[placeholder*="результат"], textarea[placeholder*="Вердикт"], textarea[placeholder*="вердикт"], input[placeholder*="результат рассмотрения"]'
    );
  };

  const findVerdictFields = () => {
    const out = [];
    const used = new Set();
    const push = (el) => {
      if (!el || used.has(el)) return;
      if (el.closest && el.closest('#fear-ticket-history-overlay, #fear-ticket-overlay, #fear-history-overlay')) return;
      used.add(el);
      out.push(el);
    };
    document.querySelectorAll('textarea, input[type="text"], input:not([type])').forEach((el) => {
      const ph = (el.getAttribute('placeholder') || '').toLowerCase();
      if (/результат\s*рассмотрения|вердикт|введите\s+результат/.test(ph)) push(el);
    });
    if (!out.length) {
      document.querySelectorAll('textarea').forEach((el) => {
        const block = el.closest('form, [class*="modal"], [class*="Modal"], [class*="panel"], [class*="card"], [class*="ticket"], section, div');
        const txt = ((block && block.innerText) || '').toLowerCase();
        if (/закрыть\s+тикет|выберите\s+решение|результат\s+рассмотрения/.test(txt)) push(el);
      });
    }
    return out;
  };

  const fillVerdictField = (field, text) => {
    if (!field || text == null) return;
    const value = String(text);
    if (field.isContentEditable) {
      field.focus();
      field.innerText = value;
      field.dispatchEvent(new InputEvent('input', { bubbles: true, data: value }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const proto = field.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(field, value);
    else field.value = value;
    field.focus();
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    try {
      field.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
    } catch (_) {}
  };

  // Найти список решений и последнюю штатную опцию
  const findDecisionListContext = () => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    let textNode;
    let lastOptionNode = null;

    while ((textNode = walker.nextNode())) {
      const t = (textNode.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t) continue;
      if (/^требуется\s+дополнительная\s+проверка$/i.test(t)) {
        lastOptionNode = textNode.parentElement;
      }
    }

    if (!lastOptionNode) {
      const labels = [
        'Требуется дополнительная проверка',
        'Недостаточно доказательств',
        'Нарушение не подтверждено',
        'Игрок был наказан',
      ];
      for (const label of labels) {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
        let n;
        while ((n = w.nextNode())) {
          if ((n.textContent || '').replace(/\s+/g, ' ').trim() === label) {
            lastOptionNode = n.parentElement;
            break;
          }
        }
        if (lastOptionNode) break;
      }
    }
    if (!lastOptionNode) return null;

    // Поднимаемся к строке-опции (родитель с кружком + текстом)
    let optionRow = lastOptionNode;
    for (let i = 0; i < 6 && optionRow && optionRow.parentElement; i++) {
      const parent = optionRow.parentElement;
      const siblings = [...parent.children];
      const similar = siblings.filter((s) => {
        const st = (s.textContent || '').replace(/\s+/g, ' ').trim();
        return /игрок был наказан|нарушение не подтверждено|недостаточно доказательств|требуется дополнительная/i.test(st) && st.length < 100;
      });
      if (similar.length >= 2) {
        // optionRow — одна из строк списка
        break;
      }
      optionRow = parent;
    }

    if (!optionRow || !optionRow.parentElement) return null;
    return { list: optionRow.parentElement, lastRow: optionRow };
  };

  const clearNativeDecisionSelection = (list) => {
    if (!list) return;
    list.querySelectorAll('input[type="radio"]').forEach((r) => {
      if (r.checked) {
        r.checked = false;
        r.dispatchEvent(new Event('change', { bubbles: true }));
        r.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    list.querySelectorAll('[aria-checked="true"]').forEach((el) => {
      if (el.classList && el.classList.contains('fear-verdict-radio-item')) return;
      el.setAttribute('aria-checked', 'false');
    });
  };

  const injectVerdictPresetButtons = () => {
    if (!TICKET_VERDICT_PRESETS.length) return;
    if (!isTicketRelatedPage() && !hasTicketCloseForm()) return;

    // Убрать старые кнопки под полем вердикта
    document.querySelectorAll('.fear-verdict-presets').forEach((el) => el.remove());

    ensureVerdictPresetStyles();

    const ctx = findDecisionListContext();
    if (!ctx) return;
    const { list, lastRow } = ctx;

    const existingKeys = new Set(
      [...list.querySelectorAll('.fear-verdict-radio-item')].map((el) => el.getAttribute('data-fear-preset') || '')
    );

    let insertAfter = lastRow;
    // Если уже есть наши пункты — вставляем после последнего из них
    const already = [...list.querySelectorAll('.fear-verdict-radio-item')];
    if (already.length) insertAfter = already[already.length - 1];

    TICKET_VERDICT_PRESETS.forEach((preset, idx) => {
      if (!preset || !preset.text) return;
      const key = String(preset.label || preset.text);
      if (existingKeys.has(key)) return;

      // Не дублировать, если такой текст уже есть в штатном списке
      const nativeHas = [...list.children].some((ch) => {
        if (ch.classList && ch.classList.contains('fear-verdict-radio-item')) return false;
        return (ch.textContent || '').replace(/\s+/g, ' ').trim() === key;
      });
      if (nativeHas) return;

      let row = null;
      try {
        row = lastRow.cloneNode(true);
      } catch (_) {
        row = null;
      }

      const onPick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        clearNativeDecisionSelection(list);
        list.querySelectorAll('.fear-verdict-radio-item').forEach((el) => {
          el.classList.remove('is-checked');
          el.setAttribute('aria-checked', 'false');
          el.querySelectorAll('input[type="radio"]').forEach((r) => { r.checked = false; });
        });
        row.classList.add('is-checked');
        row.setAttribute('aria-checked', 'true');
        row.querySelectorAll('input[type="radio"]').forEach((r) => {
          r.checked = true;
          try { r.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) {}
        });
        const fields = findVerdictFields();
        if (fields[0]) fillVerdictField(fields[0], preset.text);
        try {
          if (typeof pendingTicketAccept !== 'undefined' && pendingTicketAccept && pendingTicketAccept.id != null) {
            saveTicketAcceptEntry({ id: pendingTicketAccept.id, verdict: preset.text }).catch(() => {});
          } else {
            const m = (location.pathname || '').match(/\/admin\/ticket\/(\d+)/i) ||
              (location.pathname || '').match(/\/admin\/tickets?\/(\d+)/i);
            if (m) saveTicketAcceptEntry({ id: Number(m[1]), verdict: preset.text }).catch(() => {});
          }
        } catch (_) {}
      };

      if (row) {
        row.classList.add('fear-verdict-radio-item');
        row.setAttribute('data-fear-preset', key);
        row.setAttribute('aria-checked', 'false');
        row.classList.remove('is-checked');
        row.querySelectorAll('input[type="radio"]').forEach((r) => {
          r.checked = false;
          r.removeAttribute('checked');
          try {
            r.value = 'fear-preset-' + idx;
            // отдельное name, чтобы не ломать штатную форму
            if (r.name) r.name = r.name + '-fear';
          } catch (_) {}
        });
        // Заменить текст опции
        const tw = document.createTreeWalker(row, NodeFilter.SHOW_TEXT, null);
        let tn;
        let replaced = false;
        while ((tn = tw.nextNode())) {
          const t = (tn.textContent || '').replace(/\s+/g, ' ').trim();
          if (/игрок был наказан|нарушение не подтверждено|недостаточно доказательств|требуется дополнительная проверка/i.test(t)) {
            tn.textContent = preset.label || preset.text;
            replaced = true;
            break;
          }
        }
        if (!replaced) {
          const labelEl = row.querySelector('span, p, label, div');
          if (labelEl && (labelEl.textContent || '').trim().length < 100) {
            labelEl.textContent = preset.label || preset.text;
          }
        }
        row.addEventListener('click', onPick, true);
      } else {
        // Fallback: кастомная строка с кружком
        row = document.createElement('div');
        row.className = ((lastRow.className || '') + ' fear-verdict-radio-item').trim();
        row.setAttribute('data-fear-preset', key);
        row.setAttribute('role', 'radio');
        row.setAttribute('aria-checked', 'false');
        try {
          const cs = window.getComputedStyle(lastRow);
          row.style.display = cs.display || 'flex';
          row.style.alignItems = cs.alignItems || 'center';
          row.style.gap = cs.gap || '10px';
          row.style.margin = cs.margin;
          row.style.padding = cs.padding;
          row.style.fontSize = cs.fontSize;
          row.style.fontWeight = cs.fontWeight;
          row.style.color = cs.color;
          row.style.cursor = 'pointer';
        } catch (_) {
          row.style.display = 'flex';
          row.style.alignItems = 'center';
          row.style.gap = '10px';
          row.style.cursor = 'pointer';
        }
        row.innerHTML = '<span class="fear-verdict-radio-dot" aria-hidden="true"></span><span></span>';
        row.querySelector('span:last-child').textContent = preset.label || preset.text;
        row.addEventListener('click', onPick, true);
      }

      if (insertAfter.nextSibling) {
        list.insertBefore(row, insertAfter.nextSibling);
      } else {
        list.appendChild(row);
      }
      insertAfter = row;
      existingKeys.add(key);
    });
  };

  // ---------- История принятия тикетов ----------
  const TICKET_ACCEPT_HISTORY_KEY = 'fearTicketAcceptHistory';
  const TICKET_HISTORY_BTN_ID = 'fear-ticket-history-btn';
  const TICKET_HISTORY_BAR_ID = 'fear-ticket-history-bar';
  const TICKET_HISTORY_OVERLAY_ID = 'fear-ticket-history-overlay';
  const TICKET_HISTORY_MAX = 150;

  const loadTicketAcceptHistory = () => new Promise((resolve) => {
    try {
      chrome.storage.local.get([TICKET_ACCEPT_HISTORY_KEY], (data) => {
        const list = data && data[TICKET_ACCEPT_HISTORY_KEY];
        resolve(Array.isArray(list) ? list : []);
      });
    } catch {
      resolve([]);
    }
  });

  const persistTicketHistory = async (list) => {
    try {
      await chrome.storage.local.set({
        [TICKET_ACCEPT_HISTORY_KEY]: list.slice(0, TICKET_HISTORY_MAX),
      });
    } catch (err) {
      console.warn('[FearHistory] ticket history save:', err);
    }
  };

  const DEFAULT_STEAM_AVATAR = 'https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg';

  const avatarUrlFromHash = (hash) => {
    if (!hash) return '';
    const h = String(hash).trim();
    if (!h) return '';
    if (/^https?:\/\//i.test(h)) return h;
    return `https://avatars.steamstatic.com/${h}_medium.jpg`;
  };

  const extractAvatarFromMeta = (meta) => {
    if (!meta || typeof meta !== 'object') return '';
    const direct =
      meta.intruder_avatar ||
      meta.intruder_avatar_url ||
      meta.avatar ||
      meta.avatar_url ||
      meta.player_avatar ||
      (meta.intruder && typeof meta.intruder === 'object' && (meta.intruder.avatar || meta.intruder.avatar_url)) ||
      '';
    if (direct) return String(direct).trim();
    const hash =
      meta.avatar_hash ||
      meta.intruder_avatar_hash ||
      (meta.intruder && typeof meta.intruder === 'object' && meta.intruder.avatar_hash) ||
      '';
    return avatarUrlFromHash(hash);
  };

  // Кэш аватаров по steamid (сессия)
  const ticketAvatarCache = new Map();

  const fetchAvatarBySteamId = async (steamid) => {
    const sid = String(steamid || '').trim();
    if (!sid || !/^7656119\d{10}$/.test(sid)) return '';
    if (ticketAvatarCache.has(sid)) return ticketAvatarCache.get(sid) || '';
    try {
      let data = null;
      if (typeof HAS_BACKGROUND !== 'undefined' && HAS_BACKGROUND && typeof fetchViaBackground === 'function') {
        try {
          data = await fetchViaBackground(
            `${CONFIG.PROFILE_API}/${encodeURIComponent(sid)}`,
            { useCache: true, cacheType: 'profile' }
          );
        } catch (_) { data = null; }
      }
      if (!data) {
        const resp = await fetch(`${CONFIG.PROFILE_API}/${encodeURIComponent(sid)}`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (resp.ok) data = await resp.json();
      }
      const url = data
        ? (data.avatar || data.avatar_url || avatarUrlFromHash(data.avatar_hash) || '')
        : '';
      ticketAvatarCache.set(sid, url || '');
      return url || '';
    } catch (_) {
      ticketAvatarCache.set(sid, '');
      return '';
    }
  };

  const saveTicketAcceptEntry = async (entry) => {
    if (!entry || entry.id == null || !Number.isFinite(Number(entry.id))) {
      return loadTicketAcceptHistory();
    }
    const id = Number(entry.id);
    const list = await loadTicketAcceptHistory();
    // вычистить мусор прошлых версий
    const cleaned = list.filter((x) => x && x.id != null && Number.isFinite(Number(x.id)));
    const now = Date.now();
    const idx = cleaned.findIndex((x) => Number(x.id) === id);
    const prev = idx >= 0 ? cleaned[idx] : null;
    const prevVerdict = prev && prev.verdict ? String(prev.verdict).trim() : '';

    // Нормализуем входящий вердикт: пустая строка / undefined → null (не затирать)
    const incomingRaw = entry.verdict != null ? String(entry.verdict).trim() : '';
    const incomingVerdict = incomingRaw.length ? incomingRaw : null;

    const merged = {
      ...(prev || {}),
      ...entry,
      id,
      ts: (prev && prev.ts) || entry.ts || now,
    };

    // Вердикт: новый непустой побеждает; пустой/отсутствующий НЕ затирает старый
    if (incomingVerdict) {
      merged.verdict = incomingVerdict;
    } else if (prevVerdict) {
      merged.verdict = prevVerdict;
    } else {
      delete merged.verdict;
    }

    // Не затирать уже известные meta пустыми строками из свежей записи
    for (const key of ['intruder', 'reason', 'steamid', 'name', 'intruder_steamid', 'avatar']) {
      const next = entry[key];
      if ((next == null || String(next).trim() === '') && prev && prev[key]) {
        merged[key] = prev[key];
      }
    }

    if (idx >= 0) cleaned.splice(idx, 1);
    cleaned.unshift(merged);
    await persistTicketHistory(cleaned);
    try {
      const rail = document.getElementById('fear-ticket-accept-rail');
      if (rail) renderTicketAcceptRail(rail);
    } catch (_) {}
    return cleaned;
  };

  const extractVerdictFromObject = (obj) => {
    if (!obj || typeof obj !== 'object') return '';
    const keys = [
      'verdict', 'admin_verdict', 'resolution', 'admin_comment', 'comment',
      'close_reason', 'response', 'admin_response', 'result', 'decision',
      'admin_message', 'message', 'note', 'answer', 'text', 'description',
      'resolve_text', 'resolve_reason', 'close_text', 'moderator_comment',
      'решение', 'вердикт',
    ];
    for (const k of keys) {
      if (obj[k] != null && String(obj[k]).trim()) {
        const s = String(obj[k]).trim();
        if (s.length >= 1 && s.length < 4000) return s;
      }
    }
    // вложенные объекты
    for (const nest of ['data', 'report', 'payload']) {
      if (obj[nest] && typeof obj[nest] === 'object') {
        const inner = extractVerdictFromObject(obj[nest]);
        if (inner) return inner;
      }
    }
    return '';
  };

  const ensureTicketHistoryStyles = () => {
    if (document.getElementById('fear-ticket-history-style')) return;
    ensureButtonStyles();
    const style = document.createElement('style');
    style.id = 'fear-ticket-history-style';
    style.textContent = `
      #${TICKET_HISTORY_BAR_ID} {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin: 0 0 14px;
        padding: 12px 14px;
        border-radius: 16px;
        background: linear-gradient(135deg, rgba(88,101,242,0.14), rgba(22,23,34,0.95) 45%);
        border: 1px solid rgba(88, 101, 242, 0.22);
        box-shadow: 0 8px 28px rgba(0,0,0,0.25);
      }
      #${TICKET_HISTORY_BAR_ID} .fear-th-bar-text {
        min-width: 0;
      }
      #${TICKET_HISTORY_BAR_ID} .fear-th-bar-title {
        margin: 0;
        font-size: 14px;
        font-weight: 700;
        color: #E8EAF0;
        letter-spacing: 0.01em;
      }
      #${TICKET_HISTORY_BAR_ID} .fear-th-bar-sub {
        margin: 3px 0 0;
        font-size: 12px;
        color: #9AA3B8;
      }
      #${TICKET_HISTORY_BTN_ID} {
        display: inline-flex !important;
        align-items: center;
        gap: 8px;
        padding: 10px 16px !important;
        border-radius: 999px !important;
        border: none !important;
        background: #5865F2 !important;
        color: #fff !important;
        font-weight: 600 !important;
        font-size: 13px !important;
        font-family: inherit !important;
        cursor: pointer;
        white-space: nowrap;
        box-shadow: 0 6px 18px rgba(88, 101, 242, 0.35);
        transition: transform .12s ease, filter .15s ease, background .15s ease;
      }
      #${TICKET_HISTORY_BTN_ID}:hover {
        filter: brightness(1.08);
        transform: translateY(-1px);
      }
      #${TICKET_HISTORY_BTN_ID}:active { transform: scale(0.98); }

      #${TICKET_HISTORY_OVERLAY_ID} {
        position: fixed; inset: 0;
        background: rgba(6, 7, 12, 0.72);
        backdrop-filter: saturate(140%) blur(8px);
        z-index: 100030;
        display: flex; align-items: center; justify-content: center;
        padding: 20px;
        opacity: 0; transition: opacity .18s ease;
      }
      #${TICKET_HISTORY_OVERLAY_ID}.open { opacity: 1; }
      .fear-th-modal {
        width: min(780px, 100%);
        max-height: min(84vh, 820px);
        background: linear-gradient(180deg, #171822 0%, #12131A 100%);
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 20px;
        display: flex; flex-direction: column;
        overflow: hidden;
        box-shadow: 0 28px 80px rgba(0,0,0,0.55);
      }
      .fear-th-head {
        display: flex; align-items: flex-start; justify-content: space-between;
        gap: 12px; padding: 18px 18px 14px;
        border-bottom: 1px solid rgba(255,255,255,0.06);
        background: radial-gradient(120% 80% at 0% 0%, rgba(88,101,242,0.18), transparent 55%);
      }
      .fear-th-title-wrap { min-width: 0; }
      .fear-th-title {
        margin: 0;
        font-size: 17px;
        font-weight: 750;
        color: #F3F4F8;
      }
      .fear-th-subtitle {
        margin: 4px 0 0;
        font-size: 12px;
        color: #9AA3B8;
      }
      .fear-th-actions { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }
      .fear-th-actions button {
        padding: 8px 14px;
        border-radius: 999px;
        border: 1px solid rgba(255,255,255,0.08);
        background: rgba(255,255,255,0.04);
        color: #C8CDD9;
        font-size: 12px;
        font-weight: 600;
        font-family: inherit;
        cursor: pointer;
        transition: background .15s ease, color .15s ease, border-color .15s ease;
      }
      .fear-th-actions button:hover {
        background: rgba(255,255,255,0.08);
        color: #fff;
      }
      .fear-th-actions button[data-th-clear]:hover {
        border-color: rgba(246,92,92,0.35);
        color: #FCA5A5;
      }
      .fear-th-body {
        padding: 12px 14px 16px;
        overflow: auto;
        display: flex; flex-direction: column; gap: 10px;
      }
      .fear-th-empty {
        color: #9AA3B8;
        text-align: center;
        padding: 40px 16px;
        font-size: 13px;
        line-height: 1.5;
      }
      .fear-th-search {
        padding: 0 14px 10px;
        border-bottom: 1px solid rgba(255,255,255,0.05);
      }
      .fear-th-search input {
        width: 100%;
        box-sizing: border-box;
        background: rgba(0,0,0,0.28);
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 12px;
        padding: 10px 14px;
        color: #F0F1F5;
        font-size: 13px;
        font-family: inherit;
        outline: none;
      }
      .fear-th-search input:focus {
        border-color: rgba(88,101,242,0.4);
      }
      .fear-th-search input::placeholder { color: #6B7280; }
      .fear-th-count {
        padding: 8px 18px 0;
        font-size: 11px;
        color: #7B849B;
        font-weight: 600;
      }
      .fear-th-card {
        display: flex;
        gap: 12px;
        align-items: flex-start;
        border-radius: 16px;
        background: rgba(255,255,255,0.03);
        border: 1px solid rgba(255,255,255,0.06);
        padding: 12px 14px;
        transition: border-color .15s ease, background .15s ease, transform .12s ease;
      }
      .fear-th-card:hover {
        border-color: rgba(88,101,242,0.3);
        background: rgba(88,101,242,0.07);
      }
      .fear-th-avatar {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        object-fit: cover;
        flex-shrink: 0;
        background: rgba(255,255,255,0.06);
        border: 1px solid rgba(255,255,255,0.08);
      }
      .fear-th-card-main {
        flex: 1;
        min-width: 0;
      }
      .fear-th-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .fear-th-id {
        display: inline-flex;
        align-items: center;
        padding: 3px 8px;
        border-radius: 999px;
        background: rgba(88,101,242,0.16);
        color: #C7D2FE;
        font-weight: 700;
        font-size: 12px;
      }
      .fear-th-time {
        color: #7B849B;
        font-size: 11px;
        white-space: nowrap;
      }
      .fear-th-name {
        margin-top: 6px;
        color: #F3F4F8;
        font-weight: 650;
        font-size: 14px;
        line-height: 1.25;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .fear-th-meta {
        margin-top: 3px;
        color: #9AA3B8;
        font-size: 12px;
        line-height: 1.4;
        word-break: break-word;
      }
      .fear-th-verdict {
        margin-top: 8px;
        padding: 8px 11px;
        border-radius: 11px;
        background: rgba(34, 197, 94, 0.08);
        border: 1px solid rgba(34, 197, 94, 0.18);
      }
      .fear-th-verdict-label {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: #86EFAC;
        margin-bottom: 3px;
      }
      .fear-th-verdict-text {
        color: #E8EAF0;
        font-size: 13px;
        line-height: 1.4;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .fear-th-verdict.empty {
        background: rgba(255,255,255,0.03);
        border-color: rgba(255,255,255,0.06);
      }
      .fear-th-verdict.empty .fear-th-verdict-label { color: #7B849B; }
      .fear-th-verdict.empty .fear-th-verdict-text { color: #6B7280; font-style: italic; }
      .fear-th-card-actions {
        margin-top: 8px;
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }
      .fear-th-link {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        border-radius: 999px;
        background: rgba(88,101,242,0.14);
        color: #C7D2FE;
        text-decoration: none;
        font-size: 12px;
        font-weight: 600;
        border: 1px solid rgba(88,101,242,0.2);
        transition: background .15s ease, color .15s ease;
      }
      .fear-th-link:hover {
        background: rgba(88,101,242,0.25);
        color: #fff;
      }
    `;
    document.head.appendChild(style);
  };

  const openTicketAcceptHistoryModal = async () => {
    ensureTicketHistoryStyles();
    try { ensureTicketModalStyles(); } catch (_) {}
    const old = document.getElementById(TICKET_HISTORY_OVERLAY_ID);
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = TICKET_HISTORY_OVERLAY_ID;
    overlay.innerHTML = `
      <div class="fear-th-modal" role="dialog" aria-modal="true">
        <div class="fear-th-head">
          <div class="fear-th-title-wrap">
            <h2 class="fear-th-title">История принятия тикетов</h2>
            <p class="fear-th-subtitle">Локальный журнал ваших принятий и вердиктов</p>
          </div>
          <div class="fear-th-actions">
            <button type="button" data-th-clear>Очистить</button>
            <button type="button" data-th-close>Закрыть</button>
          </div>
        </div>
        <div class="fear-th-search">
          <input type="search" data-th-search placeholder="Поиск по нику, SteamID, вердикту, #тикету…" autocomplete="off" />
        </div>
        <div class="fear-th-count" data-th-count></div>
        <div class="fear-th-body"><p class="fear-th-empty">Загрузка…</p></div>
      </div>
    `;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('open'));

    const close = () => {
      overlay.classList.remove('open');
      setTimeout(() => overlay.remove(), 160);
    };
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-th-close]').addEventListener('click', close);

    let fullList = [];
    const body = overlay.querySelector('.fear-th-body');
    const countEl = overlay.querySelector('[data-th-count]');
    const searchInput = overlay.querySelector('[data-th-search]');

    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const resolveAvatar = (item) => {
      if (item && item.avatar && String(item.avatar).trim()) return String(item.avatar).trim();
      const sid = (item && (item.steamid || item.intruder_steamid)) || '';
      if (sid && ticketAvatarCache.has(String(sid))) {
        return ticketAvatarCache.get(String(sid)) || DEFAULT_STEAM_AVATAR;
      }
      return DEFAULT_STEAM_AVATAR;
    };

    const render = (list) => {
      if (countEl) {
        countEl.textContent = list.length
          ? (list.length === fullList.length
            ? `${list.length} записей`
            : `${list.length} из ${fullList.length}`)
          : '';
      }
      if (!list.length) {
        body.innerHTML = `
          <p class="fear-th-empty">
            ${fullList.length ? 'Ничего не найдено по запросу.' : 'Пока пусто.<br/>Примите тикет кнопкой «Принять» — сюда попадёт запись с вердиктом.'}
          </p>`;
        return;
      }
      body.innerHTML = '';
      list.forEach((item, index) => {
        const card = document.createElement('div');
        card.className = 'fear-th-card';
        card.dataset.ticketId = item.id != null ? String(item.id) : '';
        const when = item.ts ? new Date(item.ts).toLocaleString('ru-RU') : '—';
        const name = item.intruder || item.name || '—';
        const reason = item.reason || '';
        const sid = item.steamid || item.intruder_steamid || '';
        const verdict = (item.verdict && String(item.verdict).trim()) || '';
        const av = resolveAvatar(item);
        card.innerHTML = `
          <img class="fear-th-avatar" src="${esc(av)}" alt="" loading="lazy"
            onerror="this.src='${DEFAULT_STEAM_AVATAR}'" />
          <div class="fear-th-card-main">
            <div class="fear-th-card-top">
              <span class="fear-th-id">#${item.id != null ? item.id : '—'}</span>
              <span class="fear-th-time">${esc(when)}</span>
            </div>
            <div class="fear-th-name" title="${esc(name)}">${esc(name)}</div>
            <div class="fear-th-meta">${esc(reason)}${sid ? ' · ' + esc(sid) : ''}</div>
            <div class="fear-th-verdict ${verdict ? '' : 'empty'}">
              <div class="fear-th-verdict-label">Вердикт</div>
              <div class="fear-th-verdict-text">${verdict ? esc(verdict) : 'Вердикт не сохранён'}</div>
            </div>
            <div class="fear-th-card-actions">
              ${item.id != null
                ? `<a class="fear-th-link" href="https://fearproject.ru/admin/ticket/${encodeURIComponent(item.id)}" target="_blank" rel="noopener noreferrer">Открыть тикет</a>`
                : ''}
              ${sid ? `<a class="fear-th-link" href="/profile/${encodeURIComponent(sid)}" target="_blank" rel="noopener noreferrer">Профиль</a>` : ''}
            </div>
          </div>
        `;
        body.appendChild(card);
        if (sid && index < 12) {
          appendAdminRoleTag(card.querySelector('.fear-th-name'), sid, 'fear-th-admin-tag');
        }
      });
    };

    const applyFilter = () => {
      const q = (searchInput && searchInput.value || '').trim().toLowerCase();
      if (!q) {
        render(fullList);
        return;
      }
      const filtered = fullList.filter((item) => {
        const hay = [
          item.id,
          item.intruder,
          item.name,
          item.reason,
          item.verdict,
          item.steamid,
          item.intruder_steamid,
        ].map((x) => String(x || '').toLowerCase()).join(' ');
        return hay.includes(q);
      });
      render(filtered);
    };

    if (searchInput) {
      let t = null;
      searchInput.addEventListener('input', () => {
        clearTimeout(t);
        t = setTimeout(applyFilter, 120);
      });
    }

    overlay.querySelector('[data-th-clear]').addEventListener('click', async () => {
      try { await chrome.storage.local.set({ [TICKET_ACCEPT_HISTORY_KEY]: [] }); } catch (_) {}
      fullList = [];
      render([]);
    });

    fullList = await loadTicketAcceptHistory();
    fullList = fullList.filter((x) => x && x.id != null && Number.isFinite(Number(x.id)));
    // разово почистим storage от мусора
    if (fullList.length !== (await loadTicketAcceptHistory()).length) {
      await persistTicketHistory(fullList);
    }
    render(fullList);

    // Подтянуть аватарки для записей без avatar (старые записи)
    const needAvatar = fullList.filter((x) => {
      if (x.avatar && String(x.avatar).trim()) return false;
      const sid = x.steamid || x.intruder_steamid;
      return sid && /^7656119\d{10}$/.test(String(sid));
    });
    if (needAvatar.length) {
      // Параллельно, но не больше 6
      const queue = needAvatar.slice(0, 40);
      let i = 0;
      const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
        while (i < queue.length) {
          const item = queue[i++];
          const sid = String(item.steamid || item.intruder_steamid);
          try {
            const url = await fetchAvatarBySteamId(sid);
            if (url) {
              item.avatar = url;
              // Persist quietly
              saveTicketAcceptEntry({
                id: item.id,
                avatar: url,
                steamid: sid,
              }).catch(() => {});
              // Update img in DOM if visible
              const card = body.querySelector(`.fear-th-card[data-ticket-id="${item.id}"]`);
              if (card) {
                const img = card.querySelector('.fear-th-avatar');
                if (img) img.src = url;
              }
            }
          } catch (_) {}
        }
      });
      Promise.all(workers).catch(() => {});
    }

    // Фокус на поиск
    setTimeout(() => { try { searchInput && searchInput.focus(); } catch (_) {} }, 80);
  };

  // Ищем вердикт в DOM (модалка принятия / страница тикета)
  const scrapeVerdictFromDom = () => {
    const scored = [];

    const scoreField = (el, val) => {
      if (!val || val.length < 1) return;
      const attrs = [
        el.getAttribute('placeholder') || '',
        el.getAttribute('name') || '',
        el.getAttribute('aria-label') || '',
        el.getAttribute('id') || '',
        el.className || '',
      ].join(' ').toLowerCase();
      // подпись рядом с полем
      let labelTxt = '';
      try {
        const lab = el.closest('label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
        if (lab) labelTxt = (lab.textContent || '').toLowerCase();
        const prev = el.previousElementSibling;
        if (prev && /label|title|caption|hint/i.test(prev.className || '')) {
          labelTxt += ' ' + (prev.textContent || '').toLowerCase();
        }
      } catch (_) {}
      const hay = attrs + ' ' + labelTxt;
      let score = 0;
      if (/вердикт|verdict|решен|resolution|admin_comment|moderator_comment/.test(hay)) score += 100;
      if (/коммент|comment|response|ответ|описан|причин|reason|note|сообщен/.test(hay)) score += 40;
      if (el.tagName === 'TEXTAREA' || el.isContentEditable) score += 15;
      if (val.length >= 3) score += 5;
      if (val.length >= 12) score += 5;
      // игнор явного поиска / фильтров
      if (/search|поиск|filter|фильтр|ник|steam/.test(hay) && score < 50) return;
      if (score > 0) scored.push({ score, val });
    };

    const roots = [
      ...document.querySelectorAll('[role="dialog"], .modal, [class*="Modal"], [class*="modal"], [class*="popup"], [class*="dialog"], [class*="Drawer"]'),
      document.body,
    ];
    const seen = new Set();
    for (const root of roots) {
      if (!root || seen.has(root)) continue;
      seen.add(root);
      root.querySelectorAll('textarea, input[type="text"], input:not([type]), [contenteditable="true"]').forEach((el) => {
        let val = '';
        if (el.isContentEditable) val = (el.innerText || el.textContent || '').trim();
        else val = (el.value || '').trim();
        scoreField(el, val);
      });
    }

    if (!scored.length) return '';
    scored.sort((a, b) => b.score - a.score || b.val.length - a.val.length);
    return scored[0].val;
  };

  const enrichTicketVerdictLater = (id) => {
    if (id == null) return;
    // Чаще и дольше — вердикт часто вводят через несколько секунд после «Принять»
    const attempts = [400, 1200, 2500, 5000, 9000, 15000];
    attempts.forEach((ms) => {
      setTimeout(async () => {
        try {
          let verdict = scrapeVerdictFromDom();
          let meta = null;
          try {
            const resp = await fetch(`${REPORTS_API}/reports/${encodeURIComponent(id)}`, {
              credentials: 'include',
              headers: { Accept: 'application/json' },
            });
            if (resp.ok) {
              meta = await resp.json();
              const fromApi = extractVerdictFromObject(meta);
              if (fromApi) verdict = fromApi;
            }
          } catch (_) {}
          if (!verdict && !meta) return;
          await saveTicketAcceptEntry({
            id: Number(id),
            verdict: verdict || undefined,
            intruder: meta && (meta.intruder || meta.intruder_name) || undefined,
            reason: meta && meta.reason || undefined,
            steamid: meta && (meta.intruder_steamid || meta.steamid) || undefined,
            avatar: (meta && extractAvatarFromMeta(meta)) || undefined,
          });
        } catch (_) {}
      }, ms);
    });
  };

  // Последний тикет, который приняли — для дописывания вердикта из модалки
  let pendingTicketAccept = null; // { id, ts }

  // Перехват «Принять» + сетевых тел с вердиктом
  if (!window.__fearTicketAcceptHooked) {
    window.__fearTicketAcceptHooked = true;

    document.addEventListener('click', (e) => {
      const el = e.target && e.target.closest && e.target.closest(
        'a.default-button, button.default-button, .default-button, button, a[role="button"], [role="button"]'
      );
      if (!el) return;
      if (el.id && String(el.id).startsWith('fear-')) return;
      if (el.closest && el.closest('#fear-ticket-history-overlay, #fear-ticket-accept-rail, #fear-ticket-overlay')) return;

      const full = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const isAccept = full === 'Принять';
      // Кнопки подтверждения вердикта / закрытия тикета на сайте
      const isVerdictSubmit = /^(отправить|подтвердить|сохранить|готово|закрыть|resolve|submit|save|закрыть\s*тикет|вынести\s*вердикт)$/i.test(full)
        || /вердикт/i.test(full);

      // «Принять» — только на списке тикетов; вердикт — и на /admin/ticket/{id}
      const onTicketRelated =
        isTicketsPage() ||
        /\/admin\/ticket(?:s)?(?:\/|$)/i.test(location.pathname || '');

      if (!onTicketRelated) return;

      // «Принять» — новая запись (только с валидным id)
      if (isAccept && isTicketsPage()) {
        (async () => {
          try {
            let reports = reportsListCache || [];
            if (!reports.length) {
              try { reports = await fetchReportsList(); } catch (_) {}
            }
            let id = resolveReportIdForAcceptButton(el, reports);
            if (!id) {
              try {
                reports = await fetchReportsList(true);
                id = resolveReportIdForAcceptButton(el, reports);
              } catch (_) {}
            }
            // fallback: id из URL страницы тикета
            if (!id) {
              const m = (location.pathname || '').match(/\/admin\/ticket\/(\d+)/i);
              if (m) id = m[1];
            }
            if (id == null || !Number.isFinite(Number(id))) return;

            let meta = (reports || []).find((r) => Number(r.id) === Number(id)) || {};
            if (!meta.intruder && !meta.reason) {
              try {
                const resp = await fetch(`${REPORTS_API}/reports/${encodeURIComponent(id)}`, {
                  credentials: 'include',
                  headers: { Accept: 'application/json' },
                });
                if (resp.ok) meta = await resp.json();
              } catch (_) {}
            }

            pendingTicketAccept = { id: Number(id), ts: Date.now() };
            // При принятии вердикта ещё нет — не пишем пустую строку
            await saveTicketAcceptEntry({
              id: Number(id),
              ts: Date.now(),
              intruder: meta.intruder || meta.intruder_name || '',
              reason: meta.reason || '',
              steamid: meta.intruder_steamid || meta.steamid || '',
              avatar: extractAvatarFromMeta(meta) || '',
              verdict: extractVerdictFromObject(meta) || undefined,
            });
            enrichTicketVerdictLater(id);
          } catch (err) {
            console.warn('[FearHistory] accept history:', err);
          }
        })();
        return;
      }

      // Подтверждение вердикта в модалке / на странице тикета
      if (isVerdictSubmit) {
        // id: pending → URL → data-атрибуты рядом
        let id = pendingTicketAccept && Date.now() - pendingTicketAccept.ts < 15 * 60 * 1000
          ? pendingTicketAccept.id
          : null;
        if (!id) {
          const m = (location.pathname || '').match(/\/admin\/ticket\/(\d+)/i);
          if (m) id = Number(m[1]);
        }
        if (!id) {
          const near = el.closest('[data-report-id], [data-ticket-id], [data-id]');
          if (near) {
            id = Number(near.getAttribute('data-report-id') || near.getAttribute('data-ticket-id') || near.getAttribute('data-id'));
          }
        }
        if (!id || !Number.isFinite(Number(id))) return;

        // Чуть подождать, пока value успеет закоммититься в input
        const capture = () => {
          const verdict = scrapeVerdictFromDom();
          if (verdict) {
            saveTicketAcceptEntry({ id: Number(id), verdict });
          }
          enrichTicketVerdictLater(id);
        };
        setTimeout(capture, 0);
        setTimeout(capture, 300);
        setTimeout(capture, 1000);
      }
    }, true);

    // fetch: request + response body
    try {
      const origFetch = window.fetch;
      if (origFetch && !window.__fearTicketFetchHooked) {
        window.__fearTicketFetchHooked = true;
        window.fetch = async function(...args) {
          const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
          const opts = args[1] || {};
          const method = String((opts && opts.method) || 'GET').toUpperCase();

          // Разбор тела запроса до вызова
          let reqBody = null;
          if (opts && opts.body && /POST|PUT|PATCH/.test(method)) {
            try {
              if (typeof opts.body === 'string') {
                reqBody = JSON.parse(opts.body);
              } else if (opts.body instanceof FormData) {
                reqBody = {};
                opts.body.forEach((v, k) => { reqBody[k] = v; });
              } else if (opts.body && typeof opts.body === 'object') {
                reqBody = opts.body;
              }
            } catch {
              reqBody = null;
            }
          }

          const res = await origFetch.apply(this, args);

          try {
            const urlStr = String(url);
            const isReportApi =
              /\/api\/.*reports/i.test(urlStr) ||
              /\/reports\//i.test(urlStr) ||
              /\/api\/.*ticket/i.test(urlStr) ||
              /\/admin\/.*ticket/i.test(urlStr);
            if (!isReportApi) return res;
            if (!/POST|PUT|PATCH|DELETE/.test(method)) return res;

            const idMatch = urlStr.match(/\/(?:reports|tickets?|ticket)\/(\d+)/i);
            let id =
              (reqBody && (reqBody.id || reqBody.report_id || reqBody.reportId || reqBody.ticket_id || reqBody.ticketId)) ||
              (idMatch && idMatch[1]) ||
              (pendingTicketAccept && pendingTicketAccept.id) ||
              ((location.pathname || '').match(/\/admin\/ticket\/(\d+)/i) || [])[1];
            let verdict = reqBody ? extractVerdictFromObject(reqBody) : '';
            // FormData / плоские поля, которые extract мог пропустить
            if (!verdict && reqBody) {
              for (const k of Object.keys(reqBody)) {
                if (/verdict|comment|resolution|reason|message|text|note|решен|вердикт/i.test(k)) {
                  const v = String(reqBody[k] || '').trim();
                  if (v) { verdict = v; break; }
                }
              }
            }

            // ответ сервера
            try {
              const clone = res.clone();
              const data = await clone.json();
              if (!verdict) verdict = extractVerdictFromObject(data);
              if (id == null && data) {
                id = data.id || data.report_id || data.ticket_id ||
                  (data.report && data.report.id) || (data.ticket && data.ticket.id);
              }
              if (id != null) {
                const meta = data && (data.report || data.ticket || data.data || data);
                // Только если есть вердикт ИЛИ это accept/close — не плодим пустые записи на каждый PATCH
                if (verdict || /accept|close|resolve|verdict|status|finish/i.test(urlStr)) {
                  saveTicketAcceptEntry({
                    id: Number(id),
                    ts: Date.now(),
                    verdict: verdict || undefined,
                    intruder: meta && (meta.intruder || meta.intruder_name) || undefined,
                    reason: meta && meta.reason || undefined,
                    steamid: meta && (meta.intruder_steamid || meta.steamid) || undefined,
                    avatar: (meta && extractAvatarFromMeta(meta)) || undefined,
                  });
                  if (verdict) {
                    pendingTicketAccept = { id: Number(id), ts: Date.now() };
                  }
                }
              }
            } catch (_) {
              if (id != null && (verdict || /accept|close|resolve|verdict|status/i.test(urlStr))) {
                saveTicketAcceptEntry({
                  id: Number(id),
                  ts: Date.now(),
                  verdict: verdict || undefined,
                });
              }
            }
          } catch (_) {}
          return res;
        };
      }
    } catch (_) {}

    // XHR (некоторые сборки сайта ходят через XMLHttpRequest)
    try {
      if (!window.__fearTicketXhrHooked) {
        window.__fearTicketXhrHooked = true;
        const OrigXHR = window.XMLHttpRequest;
        if (OrigXHR) {
          const open = OrigXHR.prototype.open;
          const send = OrigXHR.prototype.send;
          OrigXHR.prototype.open = function(method, url, ...rest) {
            this.__fearMethod = String(method || 'GET').toUpperCase();
            this.__fearUrl = String(url || '');
            return open.call(this, method, url, ...rest);
          };
          OrigXHR.prototype.send = function(body) {
            try {
              const method = this.__fearMethod || 'GET';
              const urlStr = this.__fearUrl || '';
              const isReportApi =
                /\/api\/.*reports/i.test(urlStr) ||
                /\/reports\//i.test(urlStr) ||
                /\/api\/.*ticket/i.test(urlStr);
              if (isReportApi && /POST|PUT|PATCH/.test(method)) {
                let reqBody = null;
                if (typeof body === 'string') {
                  try { reqBody = JSON.parse(body); } catch (_) {}
                }
                this.addEventListener('load', () => {
                  try {
                    const idMatch = urlStr.match(/\/(?:reports|tickets?|ticket)\/(\d+)/i);
                    let id =
                      (reqBody && (reqBody.id || reqBody.report_id || reqBody.ticket_id)) ||
                      (idMatch && idMatch[1]) ||
                      (pendingTicketAccept && pendingTicketAccept.id);
                    let verdict = reqBody ? extractVerdictFromObject(reqBody) : '';
                    try {
                      const data = JSON.parse(this.responseText || '{}');
                      if (!verdict) verdict = extractVerdictFromObject(data);
                      if (id == null && data) {
                        id = data.id || data.report_id || data.ticket_id;
                      }
                    } catch (_) {}
                    if (id != null && (verdict || /accept|close|resolve|verdict/i.test(urlStr))) {
                      saveTicketAcceptEntry({
                        id: Number(id),
                        ts: Date.now(),
                        verdict: verdict || undefined,
                      });
                    }
                  } catch (_) {}
                });
              }
            } catch (_) {}
            return send.call(this, body);
          };
        }
      }
    } catch (_) {}
  }

  const removeTicketHistoryUi = () => {
    const bar = document.getElementById(TICKET_HISTORY_BAR_ID);
    if (bar) bar.remove();
    const btn = document.getElementById(TICKET_HISTORY_BTN_ID);
    if (btn) btn.remove();
    // sidebar roulette остаётся на всех admin-страницах с меню
  };

  const ensureTicketSidebarStyles = () => {
    if (document.getElementById('fear-ticket-sidebar-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-ticket-sidebar-style';
    style.textContent = `
      #fear-ticket-accept-rail {
        margin: 8px 10px 12px;
        padding: 10px 10px 8px;
        border-radius: 14px;
        background: rgba(255,255,255,0.03);
        border: 1px solid rgba(255,255,255,0.06);
      }
      #fear-ticket-accept-rail .fear-tar-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;
        padding: 0 2px;
      }
      #fear-ticket-accept-rail .fear-tar-title {
        margin: 0;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        color: #8B93A7;
      }
      #fear-ticket-accept-rail .fear-tar-all {
        border: none;
        background: transparent;
        color: #A5B4FC;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        padding: 0;
        font-family: inherit;
      }
      #fear-ticket-accept-rail .fear-tar-all:hover { color: #fff; text-decoration: underline; }
      #fear-ticket-accept-rail .fear-tar-scroll {
        max-height: 220px;
        overflow-y: auto;
        overflow-x: hidden;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding-right: 2px;
        scrollbar-width: thin;
        scrollbar-color: rgba(88,101,242,0.45) transparent;
      }
      #fear-ticket-accept-rail .fear-tar-scroll::-webkit-scrollbar { width: 4px; }
      #fear-ticket-accept-rail .fear-tar-scroll::-webkit-scrollbar-thumb {
        background: rgba(88,101,242,0.45);
        border-radius: 99px;
      }
      #fear-ticket-accept-rail .fear-tar-item {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 8px;
        border-radius: 10px;
        border: none;
        background: transparent;
        color: inherit;
        cursor: pointer;
        text-align: left;
        width: 100%;
        font-family: inherit;
        transition: background .12s ease;
      }
      #fear-ticket-accept-rail .fear-tar-item:hover {
        background: rgba(88,101,242,0.14);
      }
      #fear-ticket-accept-rail .fear-tar-av {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        object-fit: cover;
        flex-shrink: 0;
        background: rgba(255,255,255,0.06);
      }
      #fear-ticket-accept-rail .fear-tar-av.ph {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 700;
        color: #A5B4FC;
      }
      #fear-ticket-accept-rail .fear-tar-meta {
        min-width: 0;
        flex: 1;
      }
      #fear-ticket-accept-rail .fear-tar-name {
        font-size: 12px;
        font-weight: 600;
        color: #E8EAF0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #fear-ticket-accept-rail .fear-tar-sub {
        font-size: 10px;
        color: #7B849B;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #fear-ticket-accept-rail .fear-tar-badge {
        flex-shrink: 0;
        font-size: 10px;
        font-weight: 700;
        color: #A5B4FC;
        background: rgba(88,101,242,0.16);
        padding: 2px 6px;
        border-radius: 999px;
      }
      #fear-ticket-accept-rail .fear-tar-empty {
        padding: 10px 6px;
        font-size: 11px;
        color: #6B7280;
        line-height: 1.4;
      }
    `;
    document.head.appendChild(style);
  };

  const findTicketMenuItem = (root) => {
    const menuItems = [...root.querySelectorAll(
      'a, button, [role="link"], [role="button"], [class*="sidebar-item"], [class*="nav-item"], [class*="menu-item"]'
    )];
    const matchesLabel = (el) => /^тикеты$/i.test((el.textContent || '').replace(/\s+/g, ' ').trim());
    return menuItems.find(matchesLabel) ||
      [...root.querySelectorAll('div, span, p')].find(matchesLabel) ||
      null;
  };

  const findAdminSideNav = () => {
    if (!/^\/admin(?:\/|$)/i.test(location.pathname || '')) return null;
    const ticketItem = findTicketMenuItem(document);
    if (!ticketItem) return null;

    const sideNav = ticketItem.parentElement && ticketItem.parentElement.closest(
      'nav, aside, [role="navigation"]'
    );
    if (sideNav) return sideNav;

    let node = ticketItem.parentElement;
    for (let i = 0; i < 8 && node; i += 1) {
      const txt = (node.textContent || '');
      const className = typeof node.className === 'string' ? node.className : '';
      const hasAdminMenuLabels =
        /список\s*админ/i.test(txt) || /мои\s+блокиров/i.test(txt);
      if (
        /тикет/i.test(txt) && hasAdminMenuLabels &&
        (
          /sidebar|side-nav|sidenav|admin.*nav|nav.*admin|admin.*menu|menu.*admin/i.test(className) ||
          txt.length < 500
        )
      ) return node;
      node = node.parentElement;
    }
    return null;
  };

  const renderTicketAcceptRail = async (rail) => {
    const scroll = rail.querySelector('.fear-tar-scroll');
    if (!scroll) return;
    let list = await loadTicketAcceptHistory();
    list = list.filter((x) => x && x.id != null && Number.isFinite(Number(x.id)));
    const visibleList = list.slice(0, 40);
    const signature = JSON.stringify(visibleList.map((item) => [
      item.id, item.ts, item.intruder, item.name, item.reason, item.verdict, item.steamid,
    ]));
    if (rail.dataset.historySignature === signature) return;
    rail.dataset.historySignature = signature;
    if (!list.length) {
      scroll.innerHTML = '<div class="fear-tar-empty">Пока пусто — примите тикет, и он появится здесь</div>';
      return;
    }
    scroll.innerHTML = '';
    visibleList.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fear-tar-item';
      btn.title = item.verdict ? `Вердикт: ${item.verdict}` : (item.reason || '');
      const name = item.intruder || item.name || (item.id != null ? `#${item.id}` : 'Тикет');
      const initial = String(name).trim().charAt(0).toUpperCase() || '?';
      const sub = item.verdict
        ? String(item.verdict).slice(0, 42)
        : (item.reason || (item.ts ? new Date(item.ts).toLocaleString('ru-RU') : ''));
      btn.innerHTML = `
        <span class="fear-tar-av ph">${initial.replace(/</g, '')}</span>
        <span class="fear-tar-meta">
          <div class="fear-tar-name"></div>
          <div class="fear-tar-sub"></div>
        </span>
        <span class="fear-tar-badge">${item.id != null ? '#' + item.id : '·'}</span>
      `;
      btn.querySelector('.fear-tar-name').textContent = name;
      btn.querySelector('.fear-tar-sub').textContent = sub;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTicketAcceptHistoryModal();
        // подсветка конкретного — модалка уже показывает все; при id можно открыть тикет
      });
      scroll.appendChild(btn);
    });
  };

  let ticketRailRefreshTimer = null;
  const injectTicketHistoryButton = () => {
    // Старую плавающую кнопку/бар всегда убираем (баг на «Мои баны»)
    removeTicketHistoryUi();

    ensureTicketSidebarStyles();

    let rail = document.getElementById('fear-ticket-accept-rail');
    const nav = findAdminSideNav();
    if (!nav) {
      if (rail) rail.remove();
      return;
    }

    if (!rail) {
      rail = document.createElement('div');
      rail.id = 'fear-ticket-accept-rail';
      rail.innerHTML = `
        <div class="fear-tar-head">
          <p class="fear-tar-title">История принятия</p>
          <button type="button" class="fear-tar-all">Все</button>
        </div>
        <div class="fear-tar-scroll"></div>
      `;
      rail.querySelector('.fear-tar-all').addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTicketAcceptHistoryModal();
      });

      // Вставляем сразу после пункта «Тикеты»
      const ticketEl = findTicketMenuItem(nav);
      if (ticketEl) {
        let row = ticketEl;
        while (row.parentElement && row.parentElement !== nav) row = row.parentElement;
        if (row && row.parentElement === nav) {
          if (row.nextSibling) nav.insertBefore(rail, row.nextSibling);
          else nav.appendChild(rail);
        } else {
          nav.appendChild(rail);
        }
      } else {
        nav.appendChild(rail);
      }
    }

    clearTimeout(ticketRailRefreshTimer);
    ticketRailRefreshTimer = setTimeout(() => {
      renderTicketAcceptRail(rail).catch((error) => {
        console.error('[FearHistory] ticket rail:', error);
      });
    }, 50);
  };

  // ---------- Обходы наказаний из FearHelper ----------
  const EVASION_API_URL = 'https://fearhelper.online/api/evasion';
  const EVASION_ADMIN_BTN_ID = 'fear-evasion-admin-button';
  const EVASION_PROFILE_CARD_ID = 'fear-evasion-profile-card';
  const EVASION_PAGE_ID = 'fear-evasion-page';
  const EVASION_PAGE_OPEN_CLASS = 'fear-evasion-page-open';
  const EVASION_PAGE_HASH = '#fear-evasion';
  const EVASION_CACHE_TTL = 60 * 1000;
  const EVASION_AUTO_REFRESH_MS = 60 * 1000;
  const EVASION_PAGE_SIZE = 48;
  let evasionCache = null;
  let evasionCacheAt = 0;
  let evasionRequest = null;
  let evasionProfileRefreshTimer = null;
  let evasionPageRefreshTimer = null;
  let evasionOnlineRefreshTimer = null;
  let evasionPageOwnHistoryEntry = false;
  let evasionAvatarObserver = null;

  const fetchEvasionPlayers = async (force = false) => {
    if (!force && evasionCache && Date.now() - evasionCacheAt < EVASION_CACHE_TTL) {
      return evasionCache;
    }
    if (evasionRequest) return evasionRequest;

    evasionRequest = (async () => {
      let payload;
      if (HAS_BACKGROUND && typeof fetchViaBackground === 'function') {
        payload = await fetchViaBackground(EVASION_API_URL, {
          useCache: false,
          noCache: true,
          retries: 1,
        });
      } else {
        const response = await fetch(EVASION_API_URL, {
          headers: { Accept: 'application/json' },
          cache: force ? 'no-store' : 'default',
        });
        if (!response.ok) throw new Error(`FearHelper: HTTP ${response.status}`);
        payload = await response.json();
      }
      if (!payload || !Array.isArray(payload.players)) {
        throw new Error('FearHelper вернул данные обходов в неизвестном формате');
      }
      evasionCache = payload.players.filter((player) => player && player.steamid);
      evasionCacheAt = Date.now();
      return evasionCache;
    })();

    try {
      return await evasionRequest;
    } finally {
      evasionRequest = null;
    }
  };

  const normalizeSteamId = (value) => {
    const id = String(value || '').trim();
    return /^7656119\d{10}$/.test(id) ? id : '';
  };
  const findEvasionPlayer = (players, steamId) => {
    const id = normalizeSteamId(steamId);
    if (!id) return null;
    return players.find((player) =>
      String(player.steamid) === id ||
      (Array.isArray(player.related) && player.related.some((account) => String(account.steamid64) === id))
    ) || null;
  };
  const evasionAvatarUrl = (avatar) => {
    const value = String(avatar || '').trim();
    if (/^https?:\/\//i.test(value)) return value;
    if (/^[a-f0-9]{40}$/i.test(value)) return `https://avatars.steamstatic.com/${value}_medium.jpg`;
    return '';
  };
  const DEFAULT_EVASION_AVATAR = 'https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg';
  const observeEvasionAvatar = (image) => {
    if (!evasionAvatarObserver || !image.dataset.steamid || image.dataset.avatarResolved === 'true') return;
    evasionAvatarObserver.observe(image);
  };
  const createEvasionAvatar = (steamId, avatarValue = '') => {
    const image = document.createElement('img');
    const avatar = evasionAvatarUrl(avatarValue);
    image.className = 'fear-ev-avatar';
    image.src = avatar || DEFAULT_EVASION_AVATAR;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.dataset.steamid = normalizeSteamId(steamId);
    image.dataset.avatarResolved = avatar ? 'true' : 'false';
    image.addEventListener('error', () => {
      if (image.dataset.fallbackApplied === 'true') return;
      image.dataset.fallbackApplied = 'true';
      image.src = DEFAULT_EVASION_AVATAR;
    });
    if (!avatar && !evasionAvatarObserver && typeof IntersectionObserver === 'function') {
      setupEvasionAvatarObserver();
    }
    if (!avatar && typeof IntersectionObserver !== 'function') {
      const steamId = normalizeSteamId(image.dataset.steamid);
      if (steamId) {
        image.dataset.avatarResolved = 'true';
        fetchAvatarBySteamId(steamId).then((url) => {
          if (url && image.isConnected) image.src = url;
        });
      }
    }
    observeEvasionAvatar(image);
    return image;
  };
  const setupEvasionAvatarObserver = () => {
    if (evasionAvatarObserver) return;
    if (typeof IntersectionObserver !== 'function') {
      evasionAvatarObserver = null;
      return;
    }
    evasionAvatarObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const image = entry.target;
        evasionAvatarObserver.unobserve(image);
        const steamId = normalizeSteamId(image.dataset.steamid);
        if (!steamId || image.dataset.avatarResolved === 'true') return;
        image.dataset.avatarResolved = 'true';
        fetchAvatarBySteamId(steamId).then((url) => {
          if (url && image.isConnected && image.dataset.fallbackApplied !== 'true') image.src = url;
        });
      });
    }, { rootMargin: '160px' });
  };
  const evasionDate = (raw) => {
    if (raw == null || raw === '') return '';
    const value = Number(raw);
    const date = new Date(Number.isFinite(value) ? (value > 1e12 ? value : value * 1000) : raw);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ru-RU');
  };
  const evasionBanCount = (player) => {
    const related = Array.isArray(player.related) ? player.related : [];
    return related.reduce((total, account) => {
      const bans = Array.isArray(account.fearprojectBans) ? account.fearprojectBans : [];
      return total + bans.length;
    }, 0);
  };

  const ensureEvasionStyles = () => {
    if (document.getElementById('fear-evasion-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-evasion-style';
    style.textContent = `
      #${EVASION_ADMIN_BTN_ID} {
        background: transparent !important;
        color: #e8eaf0 !important;
        text-decoration: none !important;
        font-weight: 600 !important;
        border-radius: 11px !important;
        transition: background .16s ease, color .16s ease !important;
      }
      #${EVASION_ADMIN_BTN_ID}:hover,
      #${EVASION_ADMIN_BTN_ID}:focus-visible,
      #${EVASION_ADMIN_BTN_ID}[aria-current="page"] {
        background: rgba(255,255,255,.085) !important;
        color: #f4f5f8 !important;
        outline: none;
      }
      #${EVASION_ADMIN_BTN_ID} svg {
        width: 18px !important; height: 18px !important; flex: 0 0 18px !important;
        color: #aab8ff !important;
      }
      #${EVASION_PROFILE_CARD_ID} {
        grid-column: 1 / -1; min-width: 0; margin: 14px 0;
        padding: 18px; border: 1px solid rgba(135,148,255,.2);
        border-radius: 16px; color: #e8eaf0;
        background: linear-gradient(135deg, rgba(88,101,242,.10), rgba(255,255,255,.035));
        box-shadow: 0 12px 30px rgba(0,0,0,.14);
      }
      .fear-ev-head, .fear-ev-account, .fear-ev-toolbar {
        display: flex; align-items: center; gap: 12px;
      }
      .fear-ev-head { justify-content: space-between; margin-bottom: 12px; }
      .fear-ev-title { margin: 0; font-size: 15px; font-weight: 700; }
      .fear-ev-description { color: #9aa3b8; font-size: 12px; margin: 5px 0 0; }
      .fear-ev-badge {
        display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px;
        border: 1px solid rgba(255,255,255,.1); border-radius: 999px;
        background: rgba(255,255,255,.05); color: #cbd2ff; font-size: 12px;
        white-space: nowrap;
      }
      .fear-ev-badge[data-level="certain"], .fear-ev-badge[data-level="high"] {
        color: #ff9aab; border-color: rgba(255,100,130,.26); background: rgba(255,80,110,.1);
      }
      .fear-ev-badge[data-level="medium"] { color: #ffd18a; border-color: rgba(255,190,90,.25); }
      .fear-ev-facts { display: flex; flex-wrap: wrap; gap: 7px; margin: 10px 0 15px; }
      .fear-ev-section-title { margin: 14px 0 8px; color: #a5acc7; font-size: 12px; font-weight: 700; }
      .fear-ev-accounts { display: grid; gap: 7px; }
      .fear-ev-account {
        min-width: 0; padding: 10px 12px; border: 1px solid rgba(255,255,255,.06);
        border-radius: 12px; background: rgba(255,255,255,.035);
      }
      .fear-ev-avatar { width: 34px; height: 34px; flex: 0 0 auto; border-radius: 10px; object-fit: cover; background: #232535; }
      .fear-ev-account-info { min-width: 0; flex: 1; }
      .fear-ev-account-name { color: #e8eaf0; font-size: 13px; font-weight: 650; overflow-wrap: anywhere; }
      .fear-ev-account-id { color: #858da4; font-size: 11px; margin-top: 2px; overflow-wrap: anywhere; }
      .fear-ev-account-link { color: inherit; text-decoration: none; }
      .fear-ev-account-link:hover { color: #cbd2ff; text-decoration: underline; }
      .fear-ev-account-bans { margin-top: 5px; color: #ff9aab; font-size: 11px; line-height: 1.45; }
      .fear-ev-muted, .fear-ev-error { color: #9aa3b8; font-size: 12px; line-height: 1.5; }
      .fear-ev-error { color: #ff9aab; }
      .fear-ev-refresh, .fear-ev-action {
        border: 1px solid rgba(255,255,255,.12); border-radius: 9px;
        padding: 7px 10px; background: rgba(255,255,255,.06); color: #e8eaf0;
        font: inherit; font-size: 12px; cursor: pointer;
      }
      .fear-ev-refresh:hover, .fear-ev-action:hover { background: rgba(88,101,242,.2); }
      #${EVASION_PAGE_ID} {
        position: fixed !important; inset: 0 !important; z-index: 2147483647 !important;
        display: block !important; width: 100vw !important; height: 100vh !important;
        max-width: none !important; max-height: none !important; margin: 0 !important;
        padding: 0 !important; overflow: auto !important; transform: none !important;
        visibility: visible !important; opacity: 1 !important; pointer-events: auto !important;
        color: #eef0f7 !important; background: #080a10 !important;
        font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif !important;
        font-size: 14px !important; line-height: 1.45 !important;
        isolation: isolate;
      }
      body.${EVASION_PAGE_OPEN_CLASS} { overflow: hidden !important; }
      body.${EVASION_PAGE_OPEN_CLASS} > :not(#${EVASION_PAGE_ID}) {
        display: none !important; visibility: hidden !important; pointer-events: none !important;
      }
      #${EVASION_PAGE_ID} * { box-sizing: border-box; }
      #${EVASION_PAGE_ID} button, #${EVASION_PAGE_ID} input, #${EVASION_PAGE_ID} select { font: inherit; }
      .fear-ev-page-shell { min-height: 100%; display: grid; grid-template-columns: 220px minmax(0, 1fr); }
      .fear-ev-page-sidebar {
        position: sticky; top: 0; height: 100vh; padding: 20px 14px;
        border-right: 1px solid rgba(255,255,255,.07); background: #0c0e15;
        display: flex; flex-direction: column; gap: 22px;
      }
      .fear-ev-brand { padding: 4px 10px; color: #f3f4fa; font-size: 15px; font-weight: 800; letter-spacing: .04em; }
      .fear-ev-brand small { display: block; margin-top: 2px; color: #747d91; font-size: 9px; letter-spacing: .19em; }
      .fear-ev-nav-label { margin: 0 10px 7px; color: #596276; font-size: 9px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; }
      .fear-ev-page-nav { display: grid; gap: 5px; }
      .fear-ev-page-nav button {
        width: 100%; display: flex; align-items: center; gap: 10px; padding: 11px 12px;
        border: 0; border-radius: 10px; color: #9da5b8; background: transparent;
        text-align: left; cursor: pointer; transition: background .16s ease, color .16s ease;
      }
      .fear-ev-page-nav button:hover { color: #f2f3f8; background: rgba(255,255,255,.06); }
      .fear-ev-page-nav button[aria-current="page"] { color: #d9deff; background: rgba(88,101,242,.2); }
      .fear-ev-page-nav svg { width: 17px; height: 17px; flex: 0 0 auto; }
      .fear-ev-sidebar-footer { margin-top: auto; padding: 10px; color: #626b7e; font-size: 11px; }
      .fear-ev-page-main { min-width: 0; padding: 30px clamp(18px, 3vw, 46px) 48px; }
      .fear-ev-page-inner { width: min(1600px, 100%); margin: 0 auto; }
      .fear-ev-page-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; margin-bottom: 22px; }
      .fear-ev-page-heading { display: flex; align-items: flex-start; gap: 12px; }
      .fear-ev-page-icon {
        width: 42px; height: 42px; display: grid; place-items: center; flex: 0 0 auto;
        border: 1px solid rgba(255,106,126,.23); border-radius: 13px;
        color: #ff8291; background: rgba(255,92,116,.1);
      }
      .fear-ev-page-icon svg { width: 20px; height: 20px; }
      .fear-ev-page-title { margin: 0; color: #f1f2f7; font-size: clamp(22px, 2vw, 30px); font-weight: 780; letter-spacing: -.025em; }
      .fear-ev-page-subtitle { max-width: 740px; margin: 6px 0 0; color: #818a9e; font-size: 12px; }
      .fear-ev-page-actions { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
      .fear-ev-auto-status { color: #7e899e; font-size: 11px; white-space: nowrap; }
      .fear-ev-button {
        display: inline-flex; align-items: center; justify-content: center; gap: 7px;
        min-height: 36px; padding: 8px 12px; border: 1px solid rgba(255,255,255,.1);
        border-radius: 9px; color: #d8dce7; background: rgba(255,255,255,.04);
        text-decoration: none; cursor: pointer; transition: .16s ease;
      }
      .fear-ev-button:hover { border-color: rgba(125,139,255,.35); color: #fff; background: rgba(88,101,242,.16); }
      .fear-ev-button:disabled { opacity: .6; cursor: wait; }
      .fear-ev-button svg { width: 15px; height: 15px; }
      .fear-ev-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 0 0 18px; }
      .fear-ev-metric {
        min-width: 0; padding: 15px 16px; border: 1px solid rgba(255,255,255,.07);
        border-radius: 13px; background: linear-gradient(145deg, rgba(255,255,255,.045), rgba(255,255,255,.018));
      }
      .fear-ev-metric-label { color: #858ea2; font-size: 11px; }
      .fear-ev-metric-value { margin-top: 5px; color: #f2f3f8; font-size: 23px; font-weight: 750; line-height: 1.15; }
      .fear-ev-controls {
        display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
        margin-bottom: 13px; padding: 11px; border: 1px solid rgba(255,255,255,.07);
        border-radius: 13px; background: rgba(255,255,255,.025);
      }
      .fear-ev-search-wrap { position: relative; flex: 1 1 240px; min-width: 190px; }
      .fear-ev-search-wrap svg { position: absolute; top: 50%; left: 12px; width: 16px; height: 16px; transform: translateY(-50%); color: #748097; pointer-events: none; }
      .fear-ev-search {
        width: 100%; height: 38px; padding: 0 12px 0 37px; border: 1px solid rgba(255,255,255,.09);
        border-radius: 9px; outline: none; color: #edf0f7; background: #0b0d13;
      }
      .fear-ev-search::placeholder { color: #687286; }
      .fear-ev-search:focus, .fear-ev-sort:focus { border-color: rgba(115,130,255,.62); }
      .fear-ev-filter-list { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .fear-ev-filter {
        min-height: 31px; padding: 6px 10px; border: 1px solid rgba(255,255,255,.08);
        border-radius: 999px; color: #8992a6; background: transparent; font-size: 11px; cursor: pointer;
      }
      .fear-ev-filter:hover, .fear-ev-filter[aria-pressed="true"] { border-color: rgba(255,111,130,.34); color: #ffabb4; background: rgba(255,89,112,.09); }
      .fear-ev-filter--online[aria-pressed="true"] { border-color: rgba(73,207,157,.35); color: #78e2b7; background: rgba(50,185,132,.1); }
      .fear-ev-sort { height: 36px; max-width: 210px; padding: 0 10px; border: 1px solid rgba(255,255,255,.09); border-radius: 9px; outline: none; color: #cbd1de; background: #0b0d13; }
      .fear-ev-results { display: flex; justify-content: space-between; gap: 10px; margin: 0 2px 11px; color: #737e93; font-size: 11px; }
      .fear-ev-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: start; gap: 10px; }
      .fear-ev-player-card {
        min-width: 0; overflow: hidden; border: 1px solid rgba(255,255,255,.075);
        border-left: 2px solid rgba(255,111,130,.85); border-radius: 12px;
        background: linear-gradient(150deg, #12151c 0%, #0d1016 100%);
        box-shadow: 0 7px 22px rgba(0,0,0,.13); transition: border-color .16s ease, transform .16s ease;
      }
      .fear-ev-player-card--online { border-left-color: #54d6a0; }
      .fear-ev-player-card:hover { border-top-color: rgba(150,160,255,.35); transform: translateY(-1px); }
      .fear-ev-player-main { padding: 12px 12px 10px; }
      .fear-ev-player-top { display: flex; align-items: flex-start; gap: 9px; }
      .fear-ev-avatar { width: 40px; height: 40px; flex: 0 0 auto; border: 1px solid rgba(255,255,255,.1); border-radius: 10px; object-fit: cover; background: #242735; }
      .fear-ev-player-meta { min-width: 0; flex: 1; }
      .fear-ev-row-name { overflow: hidden; color: #e7eaf2; font-size: 13px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
      .fear-ev-row-id { overflow: hidden; margin-top: 3px; color: #727d92; font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
      .fear-ev-score {
        flex: 0 0 auto; padding: 4px 6px; border: 1px solid rgba(255,111,130,.25);
        border-radius: 7px; color: #ffa0aa; background: rgba(255,87,111,.09);
        font-size: 11px; font-weight: 750; line-height: 1.1;
      }
      .fear-ev-score[data-level="medium"] { border-color: rgba(255,193,101,.26); color: #ffd18a; background: rgba(255,193,101,.07); }
      .fear-ev-score[data-level="low"] { border-color: rgba(75,201,153,.22); color: #7be0b6; background: rgba(75,201,153,.07); }
      .fear-ev-card-stats { display: flex; gap: 6px; flex-wrap: wrap; margin: 9px 0 0 49px; }
      .fear-ev-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 4px 7px; border: 1px solid rgba(255,255,255,.07); border-radius: 6px; color: #9ba5b8; background: rgba(255,255,255,.035); font-size: 9px; line-height: 1.2; }
      .fear-ev-chip--network { color: #b7c1d5; }
      .fear-ev-chip--bans { border-color: rgba(255,111,130,.16); color: #ed9ba5; }
      .fear-ev-chip--online { border-color: rgba(73,207,157,.24); color: #73e2b4; background: rgba(50,185,132,.08); }
      .fear-ev-online-dot { width: 6px; height: 6px; flex: 0 0 6px; border-radius: 50%; background: #54d6a0; box-shadow: 0 0 8px rgba(84,214,160,.55); }
      .fear-ev-online-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .fear-ev-card-actions { display: flex; gap: 6px; margin-top: 10px; }
      .fear-ev-card-actions .fear-ev-button { min-height: 29px; padding: 5px 9px; border-radius: 7px; font-size: 10px; }
      .fear-ev-card-details {
        display: block; width: 100%; margin-top: 7px; padding: 7px 9px; border: 1px solid rgba(255,255,255,.09);
        border-radius: 7px; color: #929db2; background: rgba(255,255,255,.025); text-align: left; font-size: 10px; cursor: pointer;
      }
      .fear-ev-card-details:hover { border-color: rgba(125,139,255,.25); color: #d0d6ed; }
      .fear-ev-card-detail { padding: 0 12px 12px; }
      .fear-ev-card-detail[hidden] { display: none; }
      .fear-ev-detail-panel[hidden] { display: none; }
      .fear-ev-player-modal-body .fear-ev-detail-panel { max-height: min(43vh, 390px); overflow: auto; }
      .fear-ev-detail-tabs { display: flex; gap: 5px; margin: 8px 0 10px; padding: 4px; border: 1px solid rgba(255,255,255,.07); border-radius: 9px; background: rgba(0,0,0,.15); }
      .fear-ev-detail-tab { min-width: 0; padding: 7px 9px; border: 0; border-radius: 7px; color: #818ba0; background: transparent; font-size: 10px; cursor: pointer; }
      .fear-ev-detail-tab.is-active { color: #d7ddff; background: rgba(88,101,242,.2); }
      .fear-ev-detail-label { margin: 7px 0; color: #8d98ac; font-size: 10px; font-weight: 700; }
      .fear-ev-modal-backdrop {
        position: fixed; inset: 0; z-index: 20; display: grid; place-items: center;
        padding: 18px; background: rgba(3,5,10,.72); backdrop-filter: blur(7px);
      }
      .fear-ev-player-modal {
        display: flex; flex-direction: column; width: min(590px, 100%);
        max-height: min(82vh, 760px); overflow: hidden; border: 1px solid rgba(255,255,255,.12);
        border-radius: 16px; color: #edf0f7;
        background: linear-gradient(155deg, #12151d, #0d1016);
        box-shadow: 0 28px 90px rgba(0,0,0,.62);
      }
      .fear-ev-player-modal-head { display: flex; align-items: flex-start; gap: 12px; padding: 18px; border-bottom: 1px solid rgba(255,255,255,.07); }
      .fear-ev-player-modal-head .fear-ev-avatar { width: 52px; height: 52px; border-radius: 12px; }
      .fear-ev-player-modal-info { min-width: 0; flex: 1; }
      .fear-ev-player-modal-name { margin: 0; color: #f0f2f8; font-size: 20px; font-weight: 750; overflow-wrap: anywhere; }
      .fear-ev-player-modal-id { display: flex; align-items: center; gap: 6px; margin-top: 3px; color: #8792a6; font-size: 11px; }
      .fear-ev-player-modal-badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .fear-ev-player-modal-badges .fear-ev-chip { font-size: 10px; }
      .fear-ev-modal-close {
        width: 34px; height: 34px; flex: 0 0 auto; display: grid; place-items: center;
        border: 1px solid rgba(255,255,255,.09); border-radius: 9px;
        color: #9ba5b8; background: rgba(255,255,255,.035); cursor: pointer;
      }
      .fear-ev-modal-close:hover { color: #fff; background: rgba(255,255,255,.09); }
      .fear-ev-modal-close svg { width: 17px; height: 17px; }
      .fear-ev-player-modal-links { display: flex; gap: 7px; padding: 10px 16px; border-bottom: 1px solid rgba(255,255,255,.06); }
      .fear-ev-player-modal-body { padding: 12px 16px 16px; overflow: auto; }
      .fear-ev-modal-body-tabs { display: flex; gap: 6px; margin: 8px 0 12px; padding: 4px; border: 1px solid rgba(255,255,255,.07); border-radius: 9px; background: rgba(0,0,0,.18); }
      .fear-ev-modal-body-tabs .fear-ev-detail-tab { flex: 1; padding: 8px 10px; font-size: 11px; }
      .fear-ev-modal-panel { max-height: min(43vh, 390px); overflow: auto; }
      .fear-ev-modal-panel[hidden] { display: none; }
      .fear-ev-detail-account { display: flex; align-items: flex-start; gap: 10px; padding: 11px 10px; border: 1px solid rgba(255,255,255,.06); border-radius: 10px; background: rgba(255,255,255,.03); }
      .fear-ev-detail-account + .fear-ev-detail-account { margin-top: 7px; }
      .fear-ev-detail-account .fear-ev-avatar { width: 38px; height: 38px; border-radius: 9px; }
      .fear-ev-detail-account-name { color: #6de0d1; font-size: 12px; font-weight: 700; }
      .fear-ev-detail-account-id { font-size: 10px; }
      .fear-ev-detail-ban { font-size: 10px; }
      .fear-ev-modal-history { padding: 7px 0 0; }
      .fear-ev-detail-account { display: flex; align-items: flex-start; gap: 8px; padding: 8px 0; border-top: 1px solid rgba(255,255,255,.055); }
      .fear-ev-detail-account .fear-ev-avatar { width: 30px; height: 30px; border-radius: 8px; }
      .fear-ev-detail-account-info { min-width: 0; flex: 1; }
      .fear-ev-detail-account-name { color: #dce1ec; font-size: 11px; font-weight: 650; text-decoration: none; }
      .fear-ev-detail-account-id { margin-top: 2px; color: #788398; font-size: 9px; overflow-wrap: anywhere; }
      .fear-ev-detail-ban { margin-top: 5px; color: #e69da6; font-size: 9px; line-height: 1.4; }
      .fear-ev-history-entry { padding: 9px 10px; border: 1px solid rgba(255,255,255,.06); border-radius: 9px; background: rgba(255,255,255,.025); }
      .fear-ev-history-entry + .fear-ev-history-entry { margin-top: 6px; }
      .fear-ev-history-source { color: #dce1ec; font-size: 11px; font-weight: 650; }
      .fear-ev-muted, .fear-ev-error { color: #8993a8; font-size: 12px; line-height: 1.5; }
      .fear-ev-error { color: #ff9aab; }
      .fear-ev-state { padding: 34px 18px; border: 1px dashed rgba(255,255,255,.12); border-radius: 13px; color: #8b95a9; text-align: center; }
      .fear-ev-more { display: flex; justify-content: center; padding: 20px 0 4px; }
      .fear-ev-section-title { margin: 14px 0 8px; color: #a5acc7; font-size: 12px; font-weight: 700; }
      .fear-ev-facts { display: flex; flex-wrap: wrap; gap: 7px; margin: 10px 0 15px; }
      .fear-ev-badge { display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border: 1px solid rgba(255,255,255,.1); border-radius: 999px; color: #cbd2ff; background: rgba(255,255,255,.05); font-size: 12px; white-space: nowrap; }
      .fear-ev-accounts { display: grid; gap: 7px; }
      .fear-ev-account { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 10px 12px; border: 1px solid rgba(255,255,255,.06); border-radius: 12px; background: rgba(255,255,255,.035); }
      .fear-ev-account-info { min-width: 0; flex: 1; }
      .fear-ev-account-name { color: #e8eaf0; font-size: 13px; font-weight: 650; overflow-wrap: anywhere; }
      .fear-ev-account-id { color: #858da4; font-size: 11px; margin-top: 2px; overflow-wrap: anywhere; }
      .fear-ev-account-link { color: inherit; text-decoration: none; }
      .fear-ev-account-link:hover, .fear-ev-detail-account-name:hover { color: #cbd2ff; text-decoration: underline; }
      .fear-ev-account-bans { margin-top: 5px; color: #ff9aab; font-size: 11px; line-height: 1.45; }
      @media (max-width: 600px) {
        #${EVASION_PROFILE_CARD_ID} { padding: 14px; }
        #${EVASION_PAGE_ID} { position: fixed; }
        .fear-ev-page-shell { grid-template-columns: 1fr; }
        .fear-ev-page-sidebar { position: static; height: auto; padding: 12px 14px; border-right: 0; border-bottom: 1px solid rgba(255,255,255,.07); }
        .fear-ev-brand, .fear-ev-nav-label, .fear-ev-sidebar-footer { display: none; }
        .fear-ev-page-nav { display: flex; }
        .fear-ev-page-nav button { width: auto; }
        .fear-ev-page-main { padding: 18px 13px 30px; }
        .fear-ev-page-header { flex-direction: column; }
        .fear-ev-page-actions { width: 100%; justify-content: space-between; }
        .fear-ev-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .fear-ev-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .fear-ev-controls { align-items: stretch; }
        .fear-ev-search-wrap { flex-basis: 100%; }
        .fear-ev-sort { max-width: none; flex: 1; }
      }
      @media (min-width: 901px) and (max-width: 1250px) {
        .fear-ev-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      }
      @media (max-width: 900px) and (min-width: 601px) {
        .fear-ev-page-shell { grid-template-columns: 190px minmax(0, 1fr); }
        .fear-ev-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .fear-ev-page-main { padding-inline: 18px; }
      }
      @media (max-width: 420px) {
        .fear-ev-grid { grid-template-columns: 1fr; }
        .fear-ev-auto-status { font-size: 10px; }
        .fear-ev-modal-backdrop { padding: 10px; }
        .fear-ev-player-modal { max-height: 90vh; }
        .fear-ev-player-modal-head { padding: 13px; }
        .fear-ev-player-modal-body { padding: 10px 12px 13px; }
      }
    `;
    document.head.appendChild(style);
  };

  const appendEvasionAccounts = (container, related) => {
    const accounts = document.createElement('div');
    accounts.className = 'fear-ev-accounts';
    if (!related.length) {
      const empty = document.createElement('p');
      empty.className = 'fear-ev-muted';
      empty.textContent = 'Связанных аккаунтов не найдено.';
      accounts.appendChild(empty);
    } else {
      related.forEach((account) => {
        const accountRow = document.createElement('div');
        accountRow.className = 'fear-ev-account';
        accountRow.appendChild(createEvasionAvatar(account.steamid64, account.avatar || account.avatar_hash));

        const info = document.createElement('div');
        info.className = 'fear-ev-account-info';
        const accountId = normalizeSteamId(account.steamid64);
        const name = document.createElement(accountId ? 'a' : 'div');
        name.className = 'fear-ev-account-name' + (accountId ? ' fear-ev-account-link' : '');
        name.textContent = account.nick || accountId || 'Аккаунт';
        if (accountId) {
          name.href = `/profile/${encodeURIComponent(accountId)}`;
          name.target = '_blank';
          name.rel = 'noopener noreferrer';
        }
        const idText = document.createElement('div');
        idText.className = 'fear-ev-account-id';
        idText.textContent = accountId || 'SteamID не указан';
        info.append(name, idText);

        const bans = Array.isArray(account.fearprojectBans) ? account.fearprojectBans : [];
        const banText = document.createElement('div');
        banText.className = 'fear-ev-account-bans';
        if (!bans.length) {
          banText.classList.add('fear-ev-muted');
          banText.textContent = 'Банов FearProject нет';
        } else {
          banText.textContent = bans.map((ban) => {
            const details = [ban.reason || 'Наказание'];
            if (ban.admin) details.push(`админ: ${ban.admin}`);
            if (ban.created) details.push(`выдано: ${evasionDate(ban.created)}`);
            if (ban.permanent) details.push('перманентный');
            else if (ban.expires) details.push(`до ${evasionDate(ban.expires)}`);
            return details.join(' · ');
          }).join(' | ');
        }
        info.appendChild(banText);
        accountRow.appendChild(info);
        accounts.appendChild(accountRow);
      });
    }
    container.appendChild(accounts);
  };

  const getEvasionHistoryRecords = (player) => {
    const sources = [{ name: player.nick || player.steamid || 'Игрок', records: player.priorHome }];
    (Array.isArray(player.related) ? player.related : []).forEach((account) => {
      sources.push({ name: account.nick || account.steamid64 || 'Аккаунт', records: account.priorHome });
    });
    return sources.flatMap((source) =>
      (Array.isArray(source.records) ? source.records : []).map((record) => ({ source: source.name, record }))
    );
  };

  const appendEvasionHistory = (container, player) => {
    const history = getEvasionHistoryRecords(player);
    const title = document.createElement('h4');
    title.className = 'fear-ev-detail-label';
    title.textContent = `История смен IP · ${history.length}`;
    container.appendChild(title);
    if (!history.length) {
      const empty = document.createElement('p');
      empty.className = 'fear-ev-muted';
      empty.textContent = 'История смен IP пока не предоставлена FearHelper.';
      container.appendChild(empty);
      return;
    }
    history.forEach(({ source, record }) => {
      const entry = record && typeof record === 'object' ? record : {};
      const row = document.createElement('div');
      row.className = 'fear-ev-history-entry';
      const heading = document.createElement('div');
      heading.className = 'fear-ev-history-source';
      heading.textContent = source;
      const dateValue = entry.changedAt || entry.createdAt || entry.checkedAt || entry.timestamp || entry.time || entry.ts || entry.date;
      const date = document.createElement('div');
      date.className = 'fear-ev-detail-account-id';
      date.textContent = evasionDate(dateValue) || 'Дата не указана';
      row.append(heading, date);
      const related = entry.accounts || entry.related || entry.players;
      if (Array.isArray(related) && related.length) {
        const names = document.createElement('div');
        names.className = 'fear-ev-detail-ban';
        names.textContent = related.map((account) => {
          if (typeof account === 'string') return account;
          return account && (account.nick || account.name || account.steamid64) || 'Аккаунт';
        }).join(' · ');
        row.appendChild(names);
      }
      container.appendChild(row);
    });
  };

  const appendEvasionSummary = (container, player) => {
    const header = document.createElement('div');
    header.className = 'fear-ev-head';
    const titleWrap = document.createElement('div');
    const title = document.createElement('h3');
    title.className = 'fear-ev-title';
    title.textContent = player.nick || player.steamid || 'Игрок';
    const sub = document.createElement('p');
    sub.className = 'fear-ev-description';
    sub.textContent = `Проверено: ${evasionDate(player.checkedAt) || 'нет данных о дате'}`;
    titleWrap.append(title, sub);

    const score = document.createElement('span');
    score.className = 'fear-ev-badge';
    const level = player.evasion && player.evasion.level;
    score.dataset.level = level || '';
    const rawPercent = player.evasion && player.evasion.percent;
    const percent = rawPercent == null || rawPercent === '' ? NaN : Number(rawPercent);
    score.textContent = Number.isFinite(percent) ? `Оценка обхода: ${percent}%` : (level ? `Оценка: ${level}` : 'Нет оценки');
    header.append(titleWrap, score);
    container.appendChild(header);

    const facts = document.createElement('div');
    facts.className = 'fear-ev-facts';
    const networkKind = player.network && player.network.kind;
    const networkLabels = {
      home: 'Домашняя сеть', mobile: 'Мобильная сеть', hosting: 'Хостинг / VPN',
      relay: 'Relay / прокси', unknown: 'Тип сети не определён',
    };
    const sourceLabels = {
      ip: 'Общий IP', pair: 'Совпадение ника', nick: 'Совпадение ника',
      device: 'Устройство', group: 'Группа', manual: 'Проверено вручную',
    };
    const factValues = [
      networkLabels[networkKind] || '',
      player.network && Number(player.network.accounts) > 0
        ? `Аккаунтов в сети: ${Number(player.network.accounts)}`
        : '',
      player.evasion && player.evasion.source
        ? `Связь: ${sourceLabels[player.evasion.source] || String(player.evasion.source)}`
        : '',
    ].filter(Boolean);
    factValues.forEach((value) => {
      const badge = document.createElement('span');
      badge.className = 'fear-ev-badge';
      badge.textContent = value;
      facts.appendChild(badge);
    });
    if (factValues.length) container.appendChild(facts);

    if (player.transition && player.transition.from && player.transition.to) {
      const transition = document.createElement('p');
      transition.className = 'fear-ev-muted';
      transition.textContent = `Тип сети изменился: ${player.transition.from} → ${player.transition.to}`;
      container.appendChild(transition);
    }

    const related = Array.isArray(player.related) ? player.related : [];
    const sectionTitle = document.createElement('h4');
    sectionTitle.className = 'fear-ev-section-title';
    sectionTitle.textContent = `Связанные аккаунты · FearHelper (${related.length})`;
    container.appendChild(sectionTitle);
    appendEvasionAccounts(container, related);

    const note = document.createElement('p');
    note.className = 'fear-ev-description';
    note.textContent = 'Оценка FearHelper — вспомогательный сигнал, а не подтверждение нарушения.';
    container.appendChild(note);
  };

  const showEvasionProfileCard = async (card, steamId, force = false) => {
    const status = card.querySelector('.fear-ev-card-content');
    if (!status) return;
    const refresh = card.querySelector('.fear-ev-refresh');
    const keepExistingContent = force && status.childElementCount > 0;
    if (!keepExistingContent) {
      status.replaceChildren();
      const loading = document.createElement('p');
      loading.className = 'fear-ev-muted';
      loading.textContent = 'Загрузка данных FearHelper…';
      status.appendChild(loading);
    }
    if (refresh) {
      refresh.disabled = true;
      refresh.textContent = 'Обновление…';
    }
    try {
      const players = await fetchEvasionPlayers(force);
      if (!card.isConnected || card.dataset.steamid !== steamId) return;
      const player = findEvasionPlayer(players, steamId);
      status.replaceChildren();
      if (!player) {
        const empty = document.createElement('p');
        empty.className = 'fear-ev-muted';
        empty.textContent = 'FearHelper не нашёл обходы для этого профиля.';
        status.appendChild(empty);
        return;
      }
      appendEvasionSummary(status, player);
    } catch (error) {
      console.error('[FearEvasion] profile data:', error);
      if (!card.isConnected || card.dataset.steamid !== steamId) return;
      if (!keepExistingContent) status.replaceChildren();
      const message = document.createElement('p');
      message.className = 'fear-ev-error';
      message.textContent = `Не удалось загрузить данные: ${error.message}`;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'fear-ev-refresh';
      retry.textContent = 'Повторить';
      retry.addEventListener('click', () => showEvasionProfileCard(card, steamId, true));
      if (keepExistingContent) status.appendChild(message);
      else status.append(message, retry);
    } finally {
      if (refresh && card.isConnected) {
        refresh.disabled = false;
        refresh.textContent = 'Обновить';
      }
    }
  };

  const injectEvasionProfileCard = () => {
    if (!isProfilePage()) return;
    const stats = document.querySelector('.profile-stats');
    const steamId = normalizeSteamId(getCurrentUserId());
    if (!stats || !steamId) return;

    ensureEvasionStyles();
    let card = document.getElementById(EVASION_PROFILE_CARD_ID);
    if (card && card.dataset.steamid !== steamId) {
      card.remove();
      if (evasionProfileRefreshTimer) {
        clearInterval(evasionProfileRefreshTimer);
        evasionProfileRefreshTimer = null;
      }
      card = null;
    }
    if (card) return;
    if (evasionProfileRefreshTimer) {
      clearInterval(evasionProfileRefreshTimer);
      evasionProfileRefreshTimer = null;
    }

    card = document.createElement('section');
    card.id = EVASION_PROFILE_CARD_ID;
    card.dataset.steamid = steamId;
    card.innerHTML = `
      <div class="fear-ev-head">
        <div>
          <h3 class="fear-ev-title">Обходы наказаний</h3>
          <p class="fear-ev-description">Связанные аккаунты и наказания по данным FearHelper</p>
        </div>
        <button type="button" class="fear-ev-refresh">Обновить</button>
      </div>
      <div class="fear-ev-card-content"></div>
    `;
    card.querySelector('.fear-ev-refresh').addEventListener('click', () => showEvasionProfileCard(card, steamId, true));
    stats.insertAdjacentElement('afterend', card);
    void showEvasionProfileCard(card, steamId);
    evasionProfileRefreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && card.isConnected) {
        void showEvasionProfileCard(card, steamId, true);
      }
    }, EVASION_AUTO_REFRESH_MS);
  };

  const closeEvasionAdminPage = () => {
    const page = document.getElementById(EVASION_PAGE_ID);
    if (page && typeof page._fearEvasionCloseModal === 'function') {
      page._fearEvasionCloseModal();
    }
    if (evasionPageRefreshTimer) {
      clearInterval(evasionPageRefreshTimer);
      evasionPageRefreshTimer = null;
    }
    if (evasionOnlineRefreshTimer) {
      clearInterval(evasionOnlineRefreshTimer);
      evasionOnlineRefreshTimer = null;
    }
    if (evasionAvatarObserver) {
      evasionAvatarObserver.disconnect();
      evasionAvatarObserver = null;
    }
    const currentPage = document.getElementById(EVASION_PAGE_ID);
    if (currentPage) {
      if (typeof currentPage._fearEvasionCleanup === 'function') currentPage._fearEvasionCleanup();
      currentPage.remove();
    }
    if (document.body) document.body.classList.remove(EVASION_PAGE_OPEN_CLASS);
    evasionPageOwnHistoryEntry = false;
  };

  const openEvasionAdminPage = (updateHistory = true) => {
    if (document.getElementById(EVASION_PAGE_ID)) return;
    ensureEvasionStyles();
    setupEvasionAvatarObserver();

    const page = document.createElement('main');
    page.id = EVASION_PAGE_ID;
    page.setAttribute('aria-label', 'Обходы наказаний');
    page._fearEvasionCloseModal = null;
    page.innerHTML = `
      <div class="fear-ev-page-shell">
        <aside class="fear-ev-page-sidebar">
          <div class="fear-ev-brand">FEAR PROJECT<small>ADMIN WORKSPACE</small></div>
          <div>
            <p class="fear-ev-nav-label">Панель администратора</p>
            <nav class="fear-ev-page-nav" aria-label="Навигация по обходам">
              <button type="button" class="fear-ev-page-back">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/><path d="M20 12H9"/></svg>
                <span>Назад в админку</span>
              </button>
              <button type="button" aria-current="page">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.5 3.1 8.3 7.5 9.5 4.4-1.2 7.5-5 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/></svg>
                <span>Обходы</span>
              </button>
            </nav>
          </div>
          <div class="fear-ev-sidebar-footer">Данные FearHelper<br>Проверяйте связи вручную</div>
        </aside>
        <section class="fear-ev-page-main">
          <div class="fear-ev-page-inner">
            <header class="fear-ev-page-header">
              <div class="fear-ev-page-heading">
                <div class="fear-ev-page-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.5 3.1 8.3 7.5 9.5 4.4-1.2 7.5-5 7.5-9.5V6L12 3Z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>
                </div>
                <div>
                  <h1 class="fear-ev-page-title">Обходы банов</h1>
                  <p class="fear-ev-page-subtitle">Связанные аккаунты и наказания FearProject по данным FearHelper. Игроки, чьи аккаунты сейчас на сервере, идут первыми; онлайн берётся из live-списков серверов и обновляется каждые 30 секунд. Оценка обхода — только ориентир для проверки.</p>
                </div>
              </div>
              <div class="fear-ev-page-actions">
                <span class="fear-ev-auto-status" aria-live="polite">Онлайн · 30 сек. / База · 60 сек.</span>
                <button type="button" class="fear-ev-button fear-ev-page-refresh">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M4.9 9a7.5 7.5 0 0 1 12.4-2L20 12"/><path d="M4 17v-5h5"/><path d="M19.1 15a7.5 7.5 0 0 1-12.4 2L4 12"/></svg>
                  <span>Обновить</span>
                </button>
              </div>
            </header>
            <div class="fear-ev-metrics" aria-label="Сводка по найденным обходам">
              <div class="fear-ev-metric"><div class="fear-ev-metric-label">Игроков в базе</div><div class="fear-ev-metric-value" data-metric="players">—</div></div>
              <div class="fear-ev-metric"><div class="fear-ev-metric-label">Связанных аккаунтов</div><div class="fear-ev-metric-value" data-metric="related">—</div></div>
              <div class="fear-ev-metric"><div class="fear-ev-metric-label">Банов FearProject</div><div class="fear-ev-metric-value" data-metric="bans">—</div></div>
              <div class="fear-ev-metric"><div class="fear-ev-metric-label">Сейчас на серверах</div><div class="fear-ev-metric-value" data-metric="online">—</div></div>
            </div>
            <div class="fear-ev-controls">
              <label class="fear-ev-search-wrap">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg>
                <input class="fear-ev-search" type="search" autocomplete="off" placeholder="Поиск по нику, SteamID или связанному аккаунту…" aria-label="Поиск игроков">
              </label>
              <div class="fear-ev-filter-list" role="group" aria-label="Фильтр обходов">
                <button type="button" class="fear-ev-filter" data-filter="all" aria-pressed="true">Все</button>
                <button type="button" class="fear-ev-filter fear-ev-filter--online" data-filter="online" aria-pressed="false">На сервере · …</button>
                <button type="button" class="fear-ev-filter" data-filter="certain" aria-pressed="false">100%</button>
                <button type="button" class="fear-ev-filter" data-filter="hosting" aria-pressed="false">VPN / хостинг</button>
                <button type="button" class="fear-ev-filter" data-filter="bans" aria-pressed="false">С банами</button>
              </div>
              <select class="fear-ev-sort" aria-label="Сортировка">
                <option value="online" selected>Сначала на сервере</option>
                <option value="score">Сначала высокий шанс</option>
                <option value="recent">Сначала новые</option>
                <option value="accounts">Больше связей</option>
              </select>
            </div>
            <div class="fear-ev-results" aria-live="polite">
              <span class="fear-ev-results-count">Загрузка данных FearHelper…</span>
              <span class="fear-ev-updated"></span>
            </div>
            <div class="fear-ev-grid"></div>
            <div class="fear-ev-more"></div>
          </div>
        </section>
      </div>
    `;
    document.body.appendChild(page);
    document.body.classList.add(EVASION_PAGE_OPEN_CLASS);

    const search = page.querySelector('.fear-ev-search');
    const sort = page.querySelector('.fear-ev-sort');
    const grid = page.querySelector('.fear-ev-grid');
    const more = page.querySelector('.fear-ev-more');
    const countLabel = page.querySelector('.fear-ev-results-count');
    const updatedLabel = page.querySelector('.fear-ev-updated');
    const refreshButton = page.querySelector('.fear-ev-page-refresh');
    const refreshLabel = refreshButton.querySelector('span');
    const autoStatus = page.querySelector('.fear-ev-auto-status');
    let players = [];
    let activeFilter = 'all';
    let visibleLimit = EVASION_PAGE_SIZE;
    let isLoading = false;
    let isOnlineLoading = false;
    let lastUpdated = 0;
    let onlineUpdatedAt = 0;
    let loadError = '';
    let onlineLoadError = '';
    let onlineStatus = 'loading';
    let onlinePlayerIndex = new Map();
    let closeActivePlayerModal = null;
    page._fearEvasionCloseModal = () => {
      if (closeActivePlayerModal) closeActivePlayerModal();
    };
    const countRelatedAccounts = (player) => Array.isArray(player.related) ? player.related.length : 0;
    const banWord = (count) => {
      const remainder = count % 100;
      if (remainder >= 11 && remainder <= 14) return 'банов';
      if (count % 10 === 1) return 'бан';
      if (count % 10 >= 2 && count % 10 <= 4) return 'бана';
      return 'банов';
    };

    const playerPercent = (player) => {
      const rawPercent = player && player.evasion && player.evasion.percent;
      const percent = rawPercent == null || rawPercent === '' ? NaN : Number(rawPercent);
      return Number.isFinite(percent) ? percent : -1;
    };
    const playerNetworkKind = (player) => String(player && player.network && player.network.kind || '').toLowerCase();
    const getOnlineMatches = (player) => {
      if (onlineStatus !== 'ready') return [];
      const accounts = [
        { steamId: normalizeSteamId(player.steamid), nickname: player.nick || player.steamid || 'Игрок', isPrimary: true },
        ...(Array.isArray(player.related) ? player.related : []).map((account) => ({
          steamId: normalizeSteamId(account.steamid64),
          nickname: account.nick || account.steamid64 || 'Связанный аккаунт',
          isPrimary: false,
        })),
      ].filter((account) => account.steamId);
      const matches = [];
      const seen = new Set();
      accounts.forEach((account) => {
        const servers = onlinePlayerIndex.get(account.steamId) || [];
        servers.forEach((server) => {
          const key = `${account.steamId}:${server.serverId || server.serverName}`;
          if (seen.has(key)) return;
          seen.add(key);
          matches.push({ ...server, connectedAccountName: account.nickname, isPrimary: account.isPrimary });
        });
      });
      return matches;
    };
    const playerCheckedAt = (player) => {
      const raw = player && player.checkedAt;
      const value = Number(raw);
      const timestamp = raw == null ? 0 : new Date(Number.isFinite(value) ? (value > 1e12 ? value : value * 1000) : raw).getTime();
      return Number.isFinite(timestamp) ? timestamp : 0;
    };
    const renderPlayerDetails = (container, player) => {
      container.replaceChildren();
      const checkedAt = document.createElement('p');
      checkedAt.className = 'fear-ev-muted';
      checkedAt.textContent = `Последняя проверка: ${evasionDate(player.checkedAt) || 'нет данных о дате'}`;
      container.appendChild(checkedAt);
      if (player.transition && player.transition.from && player.transition.to) {
        const transition = document.createElement('p');
        transition.className = 'fear-ev-muted';
        transition.textContent = `Изменение типа сети: ${player.transition.from} → ${player.transition.to}`;
        container.appendChild(transition);
      }

      const tabs = document.createElement('div');
      tabs.className = 'fear-ev-detail-tabs';
      tabs.setAttribute('role', 'tablist');
      const accounts = Array.isArray(player.related) ? player.related : [];
      const historyCount = getEvasionHistoryRecords(player).length;
      const accountTab = document.createElement('button');
      accountTab.type = 'button';
      accountTab.className = 'fear-ev-detail-tab is-active';
      accountTab.setAttribute('role', 'tab');
      accountTab.setAttribute('aria-selected', 'true');
      accountTab.textContent = `Связанные аккаунты · ${accounts.length}`;
      const historyTab = document.createElement('button');
      historyTab.type = 'button';
      historyTab.className = 'fear-ev-detail-tab';
      historyTab.setAttribute('role', 'tab');
      historyTab.setAttribute('aria-selected', 'false');
      historyTab.textContent = `История смен IP · ${historyCount}`;
      tabs.append(accountTab, historyTab);

      const accountPanel = document.createElement('div');
      accountPanel.className = 'fear-ev-detail-panel';
      accountPanel.setAttribute('role', 'tabpanel');
      appendEvasionAccounts(accountPanel, accounts);
      const historyPanel = document.createElement('div');
      historyPanel.className = 'fear-ev-detail-panel';
      historyPanel.setAttribute('role', 'tabpanel');
      historyPanel.hidden = true;
      appendEvasionHistory(historyPanel, player);
      const selectTab = (selectedTab) => {
        const isAccounts = selectedTab === accountTab;
        accountTab.classList.toggle('is-active', isAccounts);
        accountTab.setAttribute('aria-selected', String(isAccounts));
        historyTab.classList.toggle('is-active', !isAccounts);
        historyTab.setAttribute('aria-selected', String(!isAccounts));
        accountPanel.hidden = !isAccounts;
        historyPanel.hidden = isAccounts;
      };
      accountTab.addEventListener('click', () => selectTab(accountTab));
      historyTab.addEventListener('click', () => selectTab(historyTab));
      container.append(tabs, accountPanel, historyPanel);
    };
    const openPlayerModal = (player, opener) => {
      if (closeActivePlayerModal) closeActivePlayerModal();

      const overlay = document.createElement('div');
      overlay.className = 'fear-ev-modal-backdrop';
      overlay.setAttribute('role', 'presentation');
      const modal = document.createElement('section');
      modal.className = 'fear-ev-player-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', `Обходы: ${player.nick || 'игрок'}`);

      const header = document.createElement('header');
      header.className = 'fear-ev-player-modal-head';
      const profileId = normalizeSteamId(player.steamid);
      header.appendChild(createEvasionAvatar(profileId, player.avatar || player.avatar_hash));
      const info = document.createElement('div');
      info.className = 'fear-ev-player-modal-info';
      const name = document.createElement('h2');
      name.className = 'fear-ev-player-modal-name';
      name.textContent = player.nick || profileId || 'Игрок';
      const id = document.createElement('div');
      id.className = 'fear-ev-player-modal-id';
      id.textContent = profileId || 'SteamID не указан';
      const badges = document.createElement('div');
      badges.className = 'fear-ev-player-modal-badges';
      const banCount = evasionBanCount(player);
      const summaryValues = [
        `${banCount} ${banWord(banCount)}`,
        `${countRelatedAccounts(player)} связан. акк.`,
        `Шанс обхода ${playerPercent(player) >= 0 ? `${playerPercent(player)}%` : 'не определён'}`,
      ];
      const onlineMatches = getOnlineMatches(player);
      if (onlineMatches.length) {
        summaryValues.push(`Сейчас на сервере: ${onlineMatches.map((match) =>
          `${match.connectedAccountName} · ${match.serverName}${match.mapName ? ` · ${match.mapName}` : ''}`
        ).join('; ')}`);
      }
      summaryValues.forEach((value, index) => {
        const chip = document.createElement('span');
        chip.className = `fear-ev-chip${index === 0 && banCount ? ' fear-ev-chip--bans' : ''}`;
        chip.textContent = value;
        badges.appendChild(chip);
      });
      info.append(name, id, badges);
      const closeButton = document.createElement('button');
      closeButton.type = 'button';
      closeButton.className = 'fear-ev-modal-close';
      closeButton.setAttribute('aria-label', 'Закрыть окно');
      closeButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
      header.append(info, closeButton);

      const links = document.createElement('div');
      links.className = 'fear-ev-player-modal-links';
      if (profileId) {
        const steam = document.createElement('a');
        steam.className = 'fear-ev-button';
        steam.href = `https://steamcommunity.com/profiles/${encodeURIComponent(profileId)}`;
        steam.target = '_blank';
        steam.rel = 'noopener noreferrer';
        steam.textContent = '↗ Steam';
        const profile = document.createElement('a');
        profile.className = 'fear-ev-button';
        profile.href = `/profile/${encodeURIComponent(profileId)}`;
        profile.target = '_blank';
        profile.rel = 'noopener noreferrer';
        profile.textContent = '↗ Fear';
        links.append(steam, profile);
      }

      const body = document.createElement('div');
      body.className = 'fear-ev-player-modal-body';
      renderPlayerDetails(body, player);
      modal.append(header, links, body);
      overlay.appendChild(modal);
      page.appendChild(overlay);

      const previousOverflow = page.style.overflow;
      page.style.overflow = 'hidden';
      const close = () => {
        document.removeEventListener('keydown', onKeyDown);
        overlay.remove();
        page.style.overflow = previousOverflow;
        closeActivePlayerModal = null;
        if (opener && opener.isConnected) opener.focus();
      };
      const onKeyDown = (event) => {
        if (event.key === 'Escape') close();
      };
      closeActivePlayerModal = close;
      closeButton.addEventListener('click', close);
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
      });
      document.addEventListener('keydown', onKeyDown);
      requestAnimationFrame(() => closeButton.focus());
    };
    const renderMetrics = () => {
      const onlineCount = onlineStatus === 'ready'
        ? players.filter((player) => getOnlineMatches(player).length > 0).length
        : null;
      const values = {
        players: players.length,
        related: players.reduce((total, player) => total + countRelatedAccounts(player), 0),
        bans: players.reduce((total, player) => total + evasionBanCount(player), 0),
        online: onlineCount == null ? '—' : onlineCount,
      };
      Object.entries(values).forEach(([key, value]) => {
        const node = page.querySelector(`[data-metric="${key}"]`);
        if (node) node.textContent = typeof value === 'number' ? value.toLocaleString('ru-RU') : value;
      });
      const onlineFilter = page.querySelector('.fear-ev-filter--online');
      if (onlineFilter) {
        onlineFilter.textContent = onlineStatus === 'ready'
          ? `На сервере · ${onlineCount}`
          : `На сервере · ${onlineStatus === 'error' ? '—' : '…'}`;
        onlineFilter.title = onlineLoadError || 'Показывает игроков, у которых основной или связанный аккаунт сейчас играет на сервере FearProject.';
      }
    };
    const createPlayerCard = (player) => {
      const card = document.createElement('article');
      card.className = 'fear-ev-player-card';
      const onlineMatches = getOnlineMatches(player);
      if (onlineMatches.length) card.classList.add('fear-ev-player-card--online');
      const main = document.createElement('div');
      main.className = 'fear-ev-player-main';
      const top = document.createElement('div');
      top.className = 'fear-ev-player-top';
      const profileId = normalizeSteamId(player.steamid);
      top.appendChild(createEvasionAvatar(profileId, player.avatar || player.avatar_hash));

      const info = document.createElement('div');
      info.className = 'fear-ev-player-meta';
      const name = document.createElement('div');
      name.className = 'fear-ev-row-name';
      name.title = player.nick || profileId || 'Игрок';
      name.textContent = player.nick || profileId || 'Игрок';
      const id = document.createElement('div');
      id.className = 'fear-ev-row-id';
      id.textContent = profileId || 'SteamID не указан';
      info.append(name, id);

      const score = document.createElement('span');
      score.className = 'fear-ev-score';
      const percent = playerPercent(player);
      score.textContent = percent >= 0 ? `${percent}%` : (player.evasion && player.evasion.level || '—');
      const level = String(player.evasion && player.evasion.level || '').toLowerCase();
      score.dataset.level = level === 'low' || (percent >= 0 && percent < 50)
        ? 'low'
        : (level === 'medium' || (percent >= 50 && percent < 80) ? 'medium' : 'high');
      score.title = `Оценка FearHelper: ${score.textContent}`;
      top.append(info, score);

      const relatedCount = Array.isArray(player.related) ? player.related.length : 0;
      const facts = document.createElement('div');
      facts.className = 'fear-ev-card-stats';
      const network = document.createElement('span');
      network.className = 'fear-ev-chip fear-ev-chip--network';
      const networkKind = playerNetworkKind(player);
      const networkLabel = {
        home: 'домашний IP',
        mobile: 'мобильная сеть',
        hosting: 'VPN / хостинг',
        relay: 'прокси / relay',
        unknown: 'тип сети неизвестен',
      }[networkKind] || (networkKind || 'сеть не указана');
      network.textContent = `● ${networkLabel}`;
      const accountsChip = document.createElement('span');
      accountsChip.className = 'fear-ev-chip';
      accountsChip.textContent = `${relatedCount} связ. акк.`;
      const banCount = evasionBanCount(player);
      const bans = document.createElement('span');
      bans.className = 'fear-ev-chip' + (banCount ? ' fear-ev-chip--bans' : '');
      bans.textContent = `${banCount} ${banWord(banCount)}`;
      facts.append(network, accountsChip, bans);
      if (onlineMatches.length) {
        const primaryMatch = onlineMatches.find((match) => match.isPrimary) || onlineMatches[0];
        const serverChip = document.createElement('span');
        serverChip.className = 'fear-ev-chip fear-ev-chip--online';
        serverChip.title = onlineMatches.map((match) =>
          `${match.connectedAccountName} · ${match.serverName}${match.mapName ? ` · ${match.mapName}` : ''}`
        ).join('\n');
        const dot = document.createElement('span');
        dot.className = 'fear-ev-online-dot';
        const serverLabel = document.createElement('span');
        serverLabel.className = 'fear-ev-online-text';
        serverLabel.textContent = `${primaryMatch.connectedAccountName} · ${primaryMatch.serverName}${onlineMatches.length > 1 ? ` +${onlineMatches.length - 1}` : ''}`;
        serverChip.append(dot, serverLabel);
        facts.appendChild(serverChip);
      }

      const actions = document.createElement('div');
      actions.className = 'fear-ev-card-actions';
      if (profileId) {
        const steam = document.createElement('a');
        steam.className = 'fear-ev-button';
        steam.href = `https://steamcommunity.com/profiles/${encodeURIComponent(profileId)}`;
        steam.target = '_blank';
        steam.rel = 'noopener noreferrer';
        steam.textContent = '↗ Steam';
        actions.appendChild(steam);
      }
      if (profileId) {
        const profile = document.createElement('a');
        profile.className = 'fear-ev-button';
        profile.href = `/profile/${encodeURIComponent(profileId)}`;
        profile.target = '_blank';
        profile.rel = 'noopener noreferrer';
        profile.textContent = 'Профиль';
        actions.appendChild(profile);
      }

      const detailsButton = document.createElement('button');
      detailsButton.type = 'button';
      detailsButton.className = 'fear-ev-card-details';
      detailsButton.textContent = `Показать связанные аккаунты · ${relatedCount}`;
      detailsButton.setAttribute('aria-haspopup', 'dialog');
      detailsButton.addEventListener('click', () => openPlayerModal(player, detailsButton));

      main.append(top, facts, actions, detailsButton);
      card.appendChild(main);
      return card;
    };
    const render = () => {
      const query = search.value.trim().toLocaleLowerCase('ru-RU');
      const filtered = players.filter((player) => {
        if (activeFilter === 'certain' && playerPercent(player) < 100) return false;
        if (activeFilter === 'online' && !getOnlineMatches(player).length) return false;
        if (activeFilter === 'hosting' && !['hosting', 'vpn', 'relay', 'proxy'].includes(playerNetworkKind(player))) return false;
        if (activeFilter === 'bans' && evasionBanCount(player) < 1) return false;
        if (!query) return true;
        const relatedText = (Array.isArray(player.related) ? player.related : [])
          .map((account) => `${account.nick || ''} ${account.steamid64 || ''}`).join(' ');
        return `${player.nick || ''} ${player.steamid || ''} ${relatedText}`.toLocaleLowerCase('ru-RU').includes(query);
      });
      if (sort.value === 'online') {
        filtered.sort((a, b) =>
          Number(getOnlineMatches(b).length > 0) - Number(getOnlineMatches(a).length > 0) ||
          evasionBanCount(b) - evasionBanCount(a) ||
          playerPercent(b) - playerPercent(a)
        );
      } else if (sort.value === 'recent') filtered.sort((a, b) => playerCheckedAt(b) - playerCheckedAt(a));
      else if (sort.value === 'accounts') filtered.sort((a, b) => countRelatedAccounts(b) - countRelatedAccounts(a));
      else filtered.sort((a, b) => playerPercent(b) - playerPercent(a));

      grid.replaceChildren();
      const visible = filtered.slice(0, visibleLimit);
      visible.forEach((player) => grid.appendChild(createPlayerCard(player)));
      countLabel.textContent = activeFilter === 'online' && onlineStatus === 'error'
        ? `Не удалось получить текущий онлайн: ${onlineLoadError}`
        : loadError
        ? `Не удалось обновить данные: ${loadError}`
        : `Показано ${visible.length.toLocaleString('ru-RU')} из ${filtered.length.toLocaleString('ru-RU')} игроков`;
      countLabel.classList.toggle('fear-ev-error', !!loadError || (activeFilter === 'online' && onlineStatus === 'error'));
      updatedLabel.textContent = lastUpdated
        ? `Обходы ${new Date(lastUpdated).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} · серверы ${onlineUpdatedAt ? new Date(onlineUpdatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '—'}`
        : '';
      more.replaceChildren();
      if (!players.length && loadError) {
        const errorState = document.createElement('div');
        errorState.className = 'fear-ev-state fear-ev-error';
        errorState.textContent = `Не удалось загрузить список обходов: ${loadError}`;
        grid.appendChild(errorState);
      } else if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'fear-ev-state' + (activeFilter === 'online' && onlineStatus === 'error' ? ' fear-ev-error' : '');
        empty.textContent = activeFilter === 'online' && onlineStatus === 'error'
          ? 'Текущий онлайн недоступен. Повторите обновление, прежде чем использовать этот фильтр.'
          : players.length ? 'По заданным условиям ничего не найдено.' : 'FearHelper не вернул игроков с данными об обходах.';
        grid.appendChild(empty);
      }
      if (filtered.length > visibleLimit) {
        const showMore = document.createElement('button');
        showMore.type = 'button';
        showMore.className = 'fear-ev-button';
        showMore.textContent = `Показать ещё ${Math.min(EVASION_PAGE_SIZE, filtered.length - visibleLimit)}`;
        showMore.addEventListener('click', () => {
          visibleLimit += EVASION_PAGE_SIZE;
          render();
        });
        more.appendChild(showMore);
      }
    };
    const refreshOnlineStatus = async (force = true) => {
      if (isOnlineLoading || isLoading || !page.isConnected) return;
      isOnlineLoading = true;
      try {
        onlinePlayerIndex = await fetchEvasionOnlinePlayers(force);
        onlineStatus = 'ready';
        onlineLoadError = '';
        onlineUpdatedAt = Date.now();
      } catch (error) {
        console.error('[FearEvasion] live server status:', error);
        onlinePlayerIndex = new Map();
        onlineStatus = 'error';
        onlineLoadError = error && error.message ? error.message : String(error);
      } finally {
        isOnlineLoading = false;
        autoStatus.textContent = onlineStatus === 'error'
          ? 'Онлайн недоступен · повтор через 30 сек.'
          : 'Онлайн · 30 сек. / База · 60 сек.';
        renderMetrics();
        render();
      }
    };
    const load = async (force = false) => {
      if (isLoading || !page.isConnected) return;
      isLoading = true;
      isOnlineLoading = true;
      refreshButton.disabled = true;
      refreshLabel.textContent = 'Обновление…';
      autoStatus.textContent = 'Обновляем данные и онлайн…';
      try {
        const [evasionResult, onlineResult] = await Promise.allSettled([
          fetchEvasionPlayers(force),
          fetchEvasionOnlinePlayers(force),
        ]);
        if (evasionResult.status === 'fulfilled') {
          players = evasionResult.value;
          lastUpdated = Date.now();
          loadError = '';
        } else {
          console.error('[FearEvasion] admin page data:', evasionResult.reason);
          loadError = evasionResult.reason && evasionResult.reason.message
            ? evasionResult.reason.message
            : String(evasionResult.reason);
        }
        if (onlineResult.status === 'fulfilled') {
          onlinePlayerIndex = onlineResult.value;
          onlineStatus = 'ready';
          onlineLoadError = '';
          onlineUpdatedAt = Date.now();
        } else {
          console.error('[FearEvasion] live server status:', onlineResult.reason);
          onlinePlayerIndex = new Map();
          onlineStatus = 'error';
          onlineLoadError = onlineResult.reason && onlineResult.reason.message
            ? onlineResult.reason.message
            : String(onlineResult.reason);
        }
        renderMetrics();
        render();
      } catch (error) {
        console.error('[FearEvasion] admin page data:', error);
        loadError = error && error.message ? error.message : String(error);
        render();
      } finally {
        isLoading = false;
        isOnlineLoading = false;
        refreshButton.disabled = false;
        refreshLabel.textContent = 'Обновить';
        autoStatus.textContent = loadError
          ? 'Ошибка базы · повтор через 60 сек.'
          : onlineStatus === 'error'
            ? 'Онлайн недоступен · повтор через 30 сек.'
            : 'Онлайн · 30 сек. / База · 60 сек.';
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (!onlineUpdatedAt || Date.now() - onlineUpdatedAt >= EVASION_ONLINE_CACHE_TTL) {
        void refreshOnlineStatus(true);
      }
      if (!lastUpdated || Date.now() - lastUpdated >= EVASION_AUTO_REFRESH_MS) {
        void load(true);
      }
    };
    const leavePage = () => {
      const shouldGoBack = evasionPageOwnHistoryEntry && location.hash === EVASION_PAGE_HASH;
      closeEvasionAdminPage();
      if (shouldGoBack) {
        history.back();
      } else if (location.hash === EVASION_PAGE_HASH) {
        history.replaceState(history.state, '', `${location.pathname}${location.search}`);
      }
    };
    page.querySelector('.fear-ev-page-back').addEventListener('click', leavePage);
    refreshButton.addEventListener('click', () => load(true));
    search.addEventListener('input', () => {
      visibleLimit = EVASION_PAGE_SIZE;
      render();
    });
    sort.addEventListener('change', render);
    page.querySelectorAll('.fear-ev-filter').forEach((button) => {
      button.addEventListener('click', () => {
        activeFilter = button.dataset.filter;
        visibleLimit = EVASION_PAGE_SIZE;
        page.querySelectorAll('.fear-ev-filter').forEach((filterButton) => {
          filterButton.setAttribute('aria-pressed', String(filterButton === button));
        });
        render();
      });
    });
    document.addEventListener('visibilitychange', onVisibilityChange);
    page._fearEvasionCleanup = () => document.removeEventListener('visibilitychange', onVisibilityChange);

    evasionPageOwnHistoryEntry = false;
    if (updateHistory && location.hash !== EVASION_PAGE_HASH) {
      history.pushState({ ...(history.state || {}), fearEvasionPage: true }, '', `${location.pathname}${location.search}${EVASION_PAGE_HASH}`);
      evasionPageOwnHistoryEntry = true;
    }
    void load();
    evasionPageRefreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, EVASION_AUTO_REFRESH_MS);
    evasionOnlineRefreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshOnlineStatus(true);
    }, EVASION_ONLINE_CACHE_TTL);
  };

  const syncEvasionAdminPage = () => {
    const isEvasionRoute = location.hash === EVASION_PAGE_HASH && /^\/admin(?:\/|$)/i.test(location.pathname || '');
    const page = document.getElementById(EVASION_PAGE_ID);
    if (page && !isEvasionRoute) {
      closeEvasionAdminPage();
    } else if (!page && isEvasionRoute) {
      openEvasionAdminPage(false);
    }
  };

  const injectEvasionAdminButton = () => {
    const nav = findAdminSideNav();
    const existing = document.getElementById(EVASION_ADMIN_BTN_ID);
    if (!nav) {
      if (existing) existing.remove();
      return;
    }
    const ticketItem = findTicketMenuItem(nav);
    if (!ticketItem) {
      if (existing) existing.remove();
      return;
    }
    ensureEvasionStyles();

    if (existing && existing.dataset.evasionNavTemplate === 'native') {
      if (location.hash === EVASION_PAGE_HASH) existing.setAttribute('aria-current', 'page');
      else existing.removeAttribute('aria-current');
      return;
    }
    if (existing) existing.remove();

    const item = ticketItem.cloneNode(true);
    item.id = EVASION_ADMIN_BTN_ID;
    item.dataset.evasionNavTemplate = 'native';
    item.setAttribute('aria-label', 'Обходы');
    item.removeAttribute('aria-current');
    item.removeAttribute('data-active');
    item.removeAttribute('data-state');
    item.className = String(item.className || '')
      .split(/\s+/)
      .filter((name) => name && !/(?:^|[-_])(active|selected|current)(?:$|[-_])/i.test(name))
      .join(' ');
    item.style.removeProperty('background');
    item.style.removeProperty('background-color');
    item.style.removeProperty('color');
    if (location.hash === EVASION_PAGE_HASH) item.setAttribute('aria-current', 'page');
    if (item.tagName === 'A') {
      item.href = `${location.pathname}${location.search}${EVASION_PAGE_HASH}`;
    } else if (item.tagName === 'BUTTON') {
      item.type = 'button';
    }
    item.querySelectorAll('[id]').forEach((child) => child.removeAttribute('id'));

    const shield = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    shield.setAttribute('viewBox', '0 0 24 24');
    shield.setAttribute('fill', 'none');
    shield.setAttribute('stroke', 'currentColor');
    shield.setAttribute('stroke-width', '2');
    shield.setAttribute('stroke-linecap', 'round');
    shield.setAttribute('stroke-linejoin', 'round');
    shield.setAttribute('aria-hidden', 'true');
    shield.innerHTML = '<path d="M12 3 4.5 6v5.5c0 4.5 3.1 8.3 7.5 9.5 4.4-1.2 7.5-5 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/>';
    const oldIcon = item.querySelector('svg, img, [data-icon]');
    if (oldIcon) oldIcon.replaceWith(shield);
    else item.insertBefore(shield, item.firstChild);

    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode = walker.nextNode())) {
      if ((textNode.nodeValue || '').trim().toLowerCase() === 'тикеты') {
        textNode.nodeValue = textNode.nodeValue.replace(/тикеты/i, 'Обходы');
        break;
      }
    }
    if (!(item.textContent || '').toLowerCase().includes('обходы')) {
      const label = document.createElement('span');
      label.textContent = 'Обходы';
      item.appendChild(label);
    }

    item.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openEvasionAdminPage();
    });
    ticketItem.insertAdjacentElement('afterend', item);
  };

  // ---------- Онлайн в меню режимов ----------
  const SERVER_ONLINE_API_URL = 'https://fearproject.ru/api/servers';
  const SERVER_ONLINE_BADGE_CLASS = 'fear-mode-online-count';
  const SERVER_ONLINE_CACHE_TTL = 30 * 1000;
  const SERVER_MODE_KEYS = ['public', 'wh', 'bhop', 'dm', 'minions', 'awp', 'csgo'];
  const EVASION_ONLINE_CACHE_TTL = 30 * 1000;
  let serverModeCounts = null;
  let serverModeCountsAt = 0;
  let serverModeCountsRequest = null;
  let evasionOnlinePlayers = null;
  let evasionOnlinePlayersAt = 0;
  let evasionOnlinePlayersRequest = null;

  const normalizeModeLabel = (label) =>
    String(label || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]/g, '');
  const isServersPage = () => /\/servers(?:\/|$)/i.test(location.pathname || '');

  const fetchEvasionOnlinePlayers = async (force = false) => {
    if (!force && evasionOnlinePlayers && Date.now() - evasionOnlinePlayersAt < EVASION_ONLINE_CACHE_TTL) {
      return evasionOnlinePlayers;
    }
    if (evasionOnlinePlayersRequest) return evasionOnlinePlayersRequest;

    evasionOnlinePlayersRequest = (async () => {
      let servers;
      if (HAS_BACKGROUND && typeof fetchViaBackground === 'function') {
        servers = await fetchViaBackground(SERVER_ONLINE_API_URL, {
          useCache: false,
          noCache: true,
          retries: 1,
        });
      } else {
        const response = await fetch(SERVER_ONLINE_API_URL, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
          cache: force ? 'no-store' : 'default',
        });
        if (!response.ok) throw new Error(`FearProject: HTTP ${response.status}`);
        servers = await response.json();
      }
      if (!Array.isArray(servers)) throw new Error('Ответ API серверов имеет неизвестный формат');

      const online = new Map();
      servers.forEach((server) => {
        if (!server || server.visible === false) return;
        const livePlayers = server.live_data && Array.isArray(server.live_data.players)
          ? server.live_data.players
          : [];
        const modeName = server.mode && server.mode.name || '';
        const serverName = server.site_name || server.type || modeName || `Сервер #${server.id || '?'}`;
        livePlayers.forEach((livePlayer) => {
          const steamId = normalizeSteamId(livePlayer && livePlayer.steam_id);
          if (!steamId) return;
          const entry = {
            steamId,
            nickname: String(livePlayer.nickname || steamId),
            serverId: String(server.id || ''),
            serverName,
            modeName,
            mapName: String(server.live_data.map_name || ''),
          };
          if (!online.has(steamId)) online.set(steamId, []);
          online.get(steamId).push(entry);
        });
      });
      evasionOnlinePlayers = online;
      evasionOnlinePlayersAt = Date.now();
      return online;
    })();

    try {
      return await evasionOnlinePlayersRequest;
    } finally {
      evasionOnlinePlayersRequest = null;
    }
  };

  const fetchServerModeCounts = async (force = false) => {
    if (!force && serverModeCounts && Date.now() - serverModeCountsAt < SERVER_ONLINE_CACHE_TTL) {
      return serverModeCounts;
    }
    if (serverModeCountsRequest) return serverModeCountsRequest;

    serverModeCountsRequest = (async () => {
      let servers;
      if (HAS_BACKGROUND && typeof fetchViaBackground === 'function') {
        servers = await fetchViaBackground(SERVER_ONLINE_API_URL, {
          useCache: false,
          noCache: true,
          retries: 1,
        });
      } else {
        const response = await fetch(SERVER_ONLINE_API_URL, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
          cache: force ? 'no-store' : 'default',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        servers = await response.json();
      }
      if (!Array.isArray(servers)) throw new Error('Ответ API серверов имеет неизвестный формат');

      const counts = new Map([['all', 0]]);
      SERVER_MODE_KEYS.forEach((key) => counts.set(key, 0));
      servers.forEach((server) => {
        if (!server || server.visible === false) return;
        const live = server.live_data || {};
        const players = Number(live.current_players);
        const online = Number.isFinite(players) && players >= 0
          ? players
          : (Array.isArray(live.players) ? live.players.length : 0);
        counts.set('all', counts.get('all') + online);

        const mode = server.mode || {};
        const aliases = new Set([mode.name, mode.slug, mode.description]
          .map(normalizeModeLabel).filter(Boolean));
        aliases.forEach((key) => counts.set(key, (counts.get(key) || 0) + online));
      });
      serverModeCounts = counts;
      serverModeCountsAt = Date.now();
      return counts;
    })();

    try {
      return await serverModeCountsRequest;
    } finally {
      serverModeCountsRequest = null;
    }
  };

  const renderServerModeCounts = (counts, error) => {
    const candidates = document.querySelectorAll(
      'button, a, [role="button"], [role="tab"], h1, h2, h3, h4, [class*="mode-title"], [class*="mode-item"], [class*="game-mode"], [class*="mode-nav"]'
    );
    candidates.forEach((element) => {
      if (element.closest(`#${EVASION_PAGE_ID}, #${TICKET_HISTORY_OVERLAY_ID}`)) return;
      const label = Array.from(element.childNodes).map((node) => {
        if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
        if (node.nodeType !== Node.ELEMENT_NODE || node.classList.contains(SERVER_ONLINE_BADGE_CLASS)) return '';
        return node.textContent || '';
      }).join(' ').replace(/\s+/g, ' ').trim();
      const key = normalizeModeLabel(label);
      let modeKey = key;
      if (/^(все|всемоды|всережимы|all|allmodes)$/.test(key)) modeKey = 'all';
      if (!counts.has(modeKey)) return;

      let badge = element.querySelector(`.${SERVER_ONLINE_BADGE_CLASS}`);
      if (!badge) {
        badge = document.createElement('span');
        badge.className = SERVER_ONLINE_BADGE_CLASS;
        badge.setAttribute('aria-live', 'polite');
        element.appendChild(badge);
      }
      const countText = error ? '—' : String(counts.get(modeKey) || 0);
      if (badge.textContent !== countText) badge.textContent = countText;
      const titleText = error
        ? 'Не удалось получить онлайн серверов'
        : `${counts.get(modeKey) || 0} игроков онлайн`;
      if (badge.title !== titleText) badge.title = titleText;
    });

    if (!document.getElementById('fear-mode-online-style')) {
      const style = document.createElement('style');
      style.id = 'fear-mode-online-style';
      style.textContent = `
        .${SERVER_ONLINE_BADGE_CLASS} {
          display: inline-flex; align-items: center; justify-content: center;
          min-width: 22px; margin-left: 7px; padding: 2px 7px;
          border: 1px solid rgba(115,130,255,.2); border-radius: 999px;
          background: rgba(88,101,242,.14); color: #b8c2ff;
          font-size: .78em; font-weight: 700; line-height: 1.35;
          font-variant-numeric: tabular-nums; vertical-align: middle;
        }
      `;
      document.head.appendChild(style);
    }
  };

  const updateServerModeCounts = async (force = false) => {
    if (!isServersPage()) return;
    try {
      const counts = await fetchServerModeCounts(force);
      renderServerModeCounts(counts, false);
    } catch (error) {
      console.warn('[FearServers] online count:', error);
      const fallback = new Map([['all', 0]]);
      SERVER_MODE_KEYS.forEach((key) => fallback.set(key, 0));
      renderServerModeCounts(fallback, true);
    }
  };

  setInterval(() => {
    if (isServersPage()) void updateServerModeCounts();
  }, SERVER_ONLINE_CACHE_TTL);

  // ---------- Онлайн-админы: кнопка у счётчика в шапке ----------
  const ONLINE_ADMINS_BTN_ID = 'fear-online-admins-btn';
  const ONLINE_ADMINS_OVERLAY_ID = 'fear-online-admins-overlay';

  const ensureOnlineAdminsStyles = () => {
    if (document.getElementById('fear-online-admins-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-online-admins-style';
    style.textContent = `
      #${ONLINE_ADMINS_BTN_ID} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-left: 10px;
        padding: 8px 14px;
        height: 34px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.1);
        background: rgba(255, 255, 255, 0.05);
        color: #E8EAF0;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.01em;
        cursor: pointer;
        transition: background .15s ease, border-color .15s ease, color .15s ease, transform .12s ease;
        font-family: inherit;
        white-space: nowrap;
        vertical-align: middle;
        line-height: 1;
        box-sizing: border-box;
      }
      #${ONLINE_ADMINS_BTN_ID} .fear-oa-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      #${ONLINE_ADMINS_BTN_ID} svg {
        width: 14px;
        height: 14px;
        opacity: 0.9;
        flex-shrink: 0;
      }
      #${ONLINE_ADMINS_BTN_ID}:hover {
        background: rgba(88, 101, 242, 0.2);
        border-color: rgba(88, 101, 242, 0.4);
        color: #fff;
      }
      #${ONLINE_ADMINS_BTN_ID}:active {
        transform: scale(0.98);
      }
      .header-info {
        cursor: default;
      }
      .header-info.fear-admins-clickable {
        cursor: pointer;
        border-radius: 12px;
        transition: background .15s ease;
      }
      .header-info.fear-admins-clickable:hover {
        background: rgba(255,255,255,0.04);
      }

      #${ONLINE_ADMINS_OVERLAY_ID} {
        position: fixed; inset: 0;
        background: rgba(0,0,0,0.55);
        backdrop-filter: saturate(120%) blur(4px);
        z-index: 100020;
        display: flex; align-items: center; justify-content: center;
        padding: 20px;
        opacity: 0; transition: opacity .15s ease;
      }
      #${ONLINE_ADMINS_OVERLAY_ID}.open { opacity: 1; }
      .fear-oa-modal {
        width: min(720px, 96vw);
        max-height: 85vh;
        overflow: auto;
        background: var(--fp-surface, #1B1A25) !important;
        border: 1px solid var(--fp-border, rgba(255,255,255,0.12)) !important;
        border-radius: 16px;
        box-shadow: 0 24px 64px rgba(0,0,0,0.5);
        padding: 18px 20px;
        color: var(--fp-text, #F0F1F5) !important;
      }
      .fear-oa-header {
        display: flex; align-items: center; justify-content: space-between;
        gap: 12px; margin-bottom: 14px;
      }
      .fear-oa-title {
        margin: 0; font-weight: 700; font-size: 17px; color: #fff;
        display: flex; align-items: center; gap: 8px;
      }
      .fear-oa-close {
        cursor: pointer; border: 1px solid rgba(255,255,255,0.1);
        background: transparent; color: #A5ACC7;
        border-radius: 10px; width: 34px; height: 34px; padding: 0;
        box-sizing: border-box;
        display: inline-flex; align-items: center; justify-content: center;
        transition: background .15s ease, color .15s ease;
      }
      .fear-oa-close:hover { background: rgba(255,255,255,0.06); color: #fff; }
      .fear-oa-close svg { width: 16px; height: 16px; display: block; }
      .fear-oa-toolbar {
        display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;
        align-items: center;
      }
      .fear-oa-search {
        flex: 1; min-width: 160px;
        background: #0B0E1A; border: 1px solid rgba(255,255,255,0.08);
        border-radius: 10px; padding: 9px 12px; color: #fff;
        font-size: 13px; outline: none; font-family: inherit;
      }
      .fear-oa-search::placeholder { color: #6B7280; }
      .fear-oa-refresh {
        padding: 8px 12px; border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.1);
        background: rgba(255,255,255,0.04); color: #E8EAF0;
        cursor: pointer; font-size: 13px; font-family: inherit;
      }
      .fear-oa-refresh:hover { background: rgba(255,255,255,0.08); }
      .fear-oa-refresh:disabled {
        opacity: 0.55;
        cursor: wait;
      }
      .fear-oa-stats {
        color: #9AA3B8; font-size: 13px; margin-bottom: 12px;
      }
      .fear-oa-loading, .fear-oa-empty, .fear-oa-error {
        text-align: center; color: #9AA3B8; padding: 28px 12px;
      }
      .fear-oa-error { color: #F65C5C; }
      .fear-oa-server {
        background: rgba(255,255,255,0.03);
        border: 1px solid rgba(255,255,255,0.06);
        border-radius: 12px;
        padding: 12px 14px;
        margin-bottom: 10px;
      }
      .fear-oa-server-head {
        display: flex; flex-wrap: wrap; align-items: baseline;
        justify-content: space-between; gap: 8px;
        margin-bottom: 10px;
      }
      .fear-oa-server-name {
        font-weight: 600; font-size: 14px; color: #fff;
      }
      .fear-oa-server-meta {
        font-size: 12px; color: #9AA3B8;
        display: flex; flex-wrap: wrap; align-items: center; gap: 0;
      }
      .fear-oa-server-meta .fear-oa-sep {
        margin: 0 6px;
        opacity: 0.55;
      }
      .fear-oa-ip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        margin: -2px 0;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: #A5B4FC;
        font: inherit;
        font-size: 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        cursor: pointer;
        transition: background .15s ease, border-color .15s ease, color .15s ease;
      }
      .fear-oa-ip:hover {
        background: rgba(88,101,242,0.16);
        border-color: rgba(88,101,242,0.3);
        color: #E0E7FF;
      }
      .fear-oa-ip.copied {
        color: #86EFAC;
        border-color: rgba(34,197,94,0.35);
        background: rgba(34,197,94,0.12);
      }
      .fear-oa-admin {
        display: flex; align-items: center; gap: 10px;
        padding: 8px 4px;
        border-top: 1px solid rgba(255,255,255,0.04);
      }
      .fear-oa-admin:first-of-type { border-top: none; }
      .fear-oa-avatar {
        width: 32px; height: 32px; border-radius: 50%; object-fit: cover;
        flex-shrink: 0;
      }
      .fear-oa-admin-info { min-width: 0; flex: 1; }
      .fear-oa-admin-name {
        display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      }
      .fear-oa-admin-name a {
        color: #fff; text-decoration: none; font-weight: 500; font-size: 14px;
      }
      .fear-oa-admin-name a:hover { text-decoration: underline; }
      .fear-oa-role {
        display: inline-flex; align-items: center;
        padding: 2px 8px; border-radius: 999px;
        font-size: 11px; font-weight: 600;
        background: rgba(88,101,242,0.2); color: #A5B4FC;
      }
      .fear-oa-role.role-plus {
        background: rgba(34,197,94,0.18); color: #86EFAC;
      }
      .fear-oa-role.role-staff {
        background: rgba(242,166,90,0.18); color: #FCD34D;
      }
      .fear-oa-steam {
        font-size: 12px; color: #6B7280;
        cursor: pointer; user-select: all;
      }
      .fear-oa-steam:hover { color: #A5ACC7; }
    `;
    document.head.appendChild(style);
  };

  const fetchOnlineAdmins = async ({ force = false } = {}) => {
    const url = 'https://fearproject.ru/api/servers';
    let servers;
    try {
      if (force) {
        // Сбрасываем content-кэш, чтобы «Обновить» всегда тянуло свежие данные
        invalidateCache('servers:');
      }
      if (HAS_BACKGROUND) {
        servers = await fetchViaBackground(url, {
          useCache: !force,
          cacheType: 'servers',
          noCache: !!force,
        });
      } else if (!force) {
        const cached = getCached('servers', url);
        if (cached) {
          servers = cached;
        } else {
          const resp = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          servers = await resp.json();
          setCache('servers', url, servers);
        }
      } else {
        const resp = await fetch(url, {
          credentials: 'include',
          headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
          cache: 'no-store',
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        servers = await resp.json();
        setCache('servers', url, servers);
      }
    } catch (err) {
      throw err;
    }
    if (!Array.isArray(servers)) return [];

    const groups = [];
    for (const s of servers) {
      // Пропускаем скрытые сервера, если API отдаёт флаг
      if (s && s.visible === false) continue;
      const live = s.live_data || {};
      const players = Array.isArray(live.players) ? live.players : [];
      // is_admin из live_data; на всякий случай учитываем admin_role
      const admins = players.filter((p) => p && (p.is_admin === true || !!p.admin_role));
      if (!admins.length) continue;

      // Дедуп по SteamID на одном сервере
      const seenSteam = new Set();
      const uniqueAdmins = [];
      for (const p of admins) {
        const sid = String(p.steam_id || '');
        if (!sid || seenSteam.has(sid)) continue;
        seenSteam.add(sid);
        uniqueAdmins.push(p);
      }

      // Сортировка: Админ+ выше, затем по нику
      uniqueAdmins.sort((a, b) => {
        const ra = String(a.admin_role || '');
        const rb = String(b.admin_role || '');
        const score = (r) => (r.includes('+') || /старш|глав/i.test(r) ? 0 : 1);
        const d = score(ra) - score(rb);
        if (d !== 0) return d;
        return String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ru');
      });

      groups.push({
        id: s.id,
        name: s.site_name || s.type || `Server #${s.id}`,
        mode: (s.mode && s.mode.name) || '',
        ip: s.ip && s.port ? `${s.ip}:${s.port}` : (s.ip || ''),
        map: live.map_name || '',
        players: live.current_players != null ? live.current_players : players.length,
        max: live.max_players || null,
        admins: uniqueAdmins.map((p) => ({
          steam: p.steam_id,
          nick: p.nickname || p.steam_id,
          role: p.admin_role || 'Админ',
          avatar: p.avatar || '',
          team: p.team || '',
        })),
      });
    }
    // Сервера с большим числом админов выше
    groups.sort((a, b) => b.admins.length - a.admins.length || a.name.localeCompare(b.name, 'ru'));
    return groups;
  };

  const openOnlineAdminsModal = async () => {
    ensureOnlineAdminsStyles();
    const old = document.getElementById(ONLINE_ADMINS_OVERLAY_ID);
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = ONLINE_ADMINS_OVERLAY_ID;

    const modal = document.createElement('div');
    modal.className = 'fear-oa-modal';

    const header = document.createElement('div');
    header.className = 'fear-oa-header';
    const title = document.createElement('p');
    title.className = 'fear-oa-title';
    title.textContent = '';
    const oaIcon = makeSvgIcon(ICONS.shield, { size: 18, stroke: '#8B9CF7' });
    oaIcon.style.display = 'inline-block';
    oaIcon.style.verticalAlign = 'middle';
    oaIcon.style.marginRight = '8px';
    title.appendChild(oaIcon);
    title.appendChild(document.createTextNode('Онлайн-админы'));
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fear-oa-close';
    closeBtn.title = 'Закрыть';
    setBtnIcon(closeBtn, 'close');
    header.appendChild(title);
    header.appendChild(closeBtn);

    const toolbar = document.createElement('div');
    toolbar.className = 'fear-oa-toolbar';
    const search = document.createElement('input');
    search.className = 'fear-oa-search';
    search.type = 'search';
    search.placeholder = 'Поиск по нику / серверу / роли...';
    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'fear-oa-refresh';
    refreshBtn.type = 'button';
    refreshBtn.textContent = 'Обновить';
    toolbar.appendChild(search);
    toolbar.appendChild(refreshBtn);

    const stats = document.createElement('div');
    stats.className = 'fear-oa-stats';
    stats.textContent = 'Загрузка...';

    const body = document.createElement('div');
    body.innerHTML = '<p class="fear-oa-loading">Загрузка серверов...</p>';

    modal.appendChild(header);
    modal.appendChild(toolbar);
    modal.appendChild(stats);
    modal.appendChild(body);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const closeModal = () => {
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('open');
      setTimeout(() => overlay.remove(), 150);
    };
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => overlay.classList.add('open'));

    let groupsCache = [];

    const roleClass = (role) => {
      const r = String(role || '').toLowerCase();
      if (r.includes('+') || r.includes('старш') || r.includes('глав')) return 'role-plus';
      if (r.includes('стафф') || r.includes('staff') || r.includes('модер')) return 'role-staff';
      return '';
    };

    const render = (groups, query = '') => {
      const q = query.trim().toLowerCase();
      let filtered = groups;
      if (q) {
        filtered = groups
          .map((g) => {
            const serverHit =
              g.name.toLowerCase().includes(q) ||
              g.mode.toLowerCase().includes(q) ||
              g.ip.toLowerCase().includes(q) ||
              (g.map || '').toLowerCase().includes(q);
            const admins = g.admins.filter(
              (a) =>
                serverHit ||
                (a.nick || '').toLowerCase().includes(q) ||
                (a.role || '').toLowerCase().includes(q) ||
                String(a.steam).includes(q)
            );
            if (!admins.length && !serverHit) return null;
            return { ...g, admins: serverHit && !admins.length ? g.admins : (admins.length ? admins : g.admins) };
          })
          .filter(Boolean);
      }

      const totalAdmins = filtered.reduce((sum, g) => sum + g.admins.length, 0);
      stats.textContent = `Серверов с админами: ${filtered.length} · Админов онлайн: ${totalAdmins}`;

      if (!filtered.length) {
        body.innerHTML = '<p class="fear-oa-empty">Сейчас нет онлайн-админов</p>';
        return;
      }

      body.innerHTML = '';
      filtered.forEach((g) => {
        const block = document.createElement('div');
        block.className = 'fear-oa-server';

        const head = document.createElement('div');
        head.className = 'fear-oa-server-head';
        const name = document.createElement('div');
        name.className = 'fear-oa-server-name';
        name.textContent = g.name;
        const meta = document.createElement('div');
        meta.className = 'fear-oa-server-meta';
        const appendSep = () => {
          if (!meta.childNodes.length) return;
          const sep = document.createElement('span');
          sep.className = 'fear-oa-sep';
          sep.textContent = '·';
          meta.appendChild(sep);
        };
        if (g.mode) {
          const el = document.createElement('span');
          el.textContent = g.mode;
          meta.appendChild(el);
        }
        if (g.map) {
          appendSep();
          const el = document.createElement('span');
          el.textContent = g.map;
          meta.appendChild(el);
        }
        if (g.ip) {
          appendSep();
          const ipBtn = document.createElement('button');
          ipBtn.type = 'button';
          ipBtn.className = 'fear-oa-ip';
          ipBtn.textContent = g.ip;
          ipBtn.title = `Скопировать: connect ${g.ip}`;
          ipBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const cmd = `connect ${g.ip}`;
            try {
              await navigator.clipboard.writeText(cmd);
              const prev = ipBtn.textContent;
              ipBtn.classList.add('copied');
              ipBtn.textContent = 'Скопировано';
              if (typeof showToast === 'function') {
                showToast(`Скопировано: ${cmd}`, 'success');
              }
              setTimeout(() => {
                ipBtn.classList.remove('copied');
                ipBtn.textContent = prev;
              }, 1200);
            } catch (_) {
              if (typeof showToast === 'function') {
                showToast('Не удалось скопировать IP', 'error');
              }
            }
          });
          meta.appendChild(ipBtn);
        }
        {
          appendSep();
          const el = document.createElement('span');
          el.textContent = g.max != null ? `${g.players}/${g.max}` : `${g.players} онлайн`;
          meta.appendChild(el);
        }
        head.appendChild(name);
        head.appendChild(meta);
        block.appendChild(head);

        g.admins.forEach((a) => {
          const row = document.createElement('div');
          row.className = 'fear-oa-admin';

          const img = document.createElement('img');
          img.className = 'fear-oa-avatar';
          img.src = a.avatar || 'https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg';
          img.loading = 'lazy';
          img.alt = '';

          const info = document.createElement('div');
          info.className = 'fear-oa-admin-info';

          const nameRow = document.createElement('div');
          nameRow.className = 'fear-oa-admin-name';
          const link = document.createElement('a');
          link.href = `/profile/${a.steam}`;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = a.nick;
          const role = document.createElement('span');
          role.className = `fear-oa-role ${roleClass(a.role)}`;
          role.textContent = a.role;
          nameRow.appendChild(link);
          nameRow.appendChild(role);

          const steam = document.createElement('div');
          steam.className = 'fear-oa-steam';
          steam.textContent = a.steam;
          steam.title = 'Нажмите, чтобы скопировать SteamID';
          steam.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            try {
              await navigator.clipboard.writeText(String(a.steam));
              const prev = steam.textContent;
              steam.textContent = 'Скопировано!';
              setTimeout(() => { steam.textContent = prev; }, 1200);
            } catch { /* ignore */ }
          });

          info.appendChild(nameRow);
          info.appendChild(steam);
          row.appendChild(img);
          row.appendChild(info);
          block.appendChild(row);
        });

        body.appendChild(block);
      });
    };

    let loading = false;
    const load = async ({ force = false } = {}) => {
      if (loading) return;
      loading = true;
      refreshBtn.disabled = true;
      const prevLabel = refreshBtn.textContent;
      refreshBtn.textContent = force ? 'Обновление...' : 'Загрузка...';
      body.innerHTML = '<p class="fear-oa-loading">Загрузка серверов...</p>';
      stats.textContent = 'Загрузка...';
      try {
        groupsCache = await fetchOnlineAdmins({ force });
        render(groupsCache, search.value);
      } catch (err) {
        console.error('[FearHistory] online admins:', err);
        body.innerHTML = `<p class="fear-oa-error">${err.message || 'Не удалось загрузить'}</p>`;
        stats.textContent = '';
      } finally {
        loading = false;
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Обновить';
      }
    };

    search.addEventListener('input', () => render(groupsCache, search.value));
    refreshBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      load({ force: true });
    });
    // Первое открытие — без force, чтобы не долбить API; кэш короткий
    load({ force: false });
  };

  // ---------- Discord в списке админов (справа от «Иммунитет») ----------
  // Кэш детекта (path + 800мс) — без body *
  let _adminsDetect = { path: '', ts: 0, value: false };
  const isAdminsListPage = () => {
    const p = location.pathname || '';
    const now = Date.now();
    if (_adminsDetect.path === p && now - _adminsDetect.ts < 2500) {
      return _adminsDetect.value;
    }

    let value = /\/(admins|staff|team|administration|admin\/list|admin\/staff)(?:\/|$)/i.test(p);

    // Лёгкий DOM-fallback: только span/p, максимум 200 узлов (не body *)
    if (!value) {
      const root =
        document.querySelector('main, #app, #__next, .content, [class*="layout"]') ||
        document.body;
      if (root) {
        const nodes = root.querySelectorAll('span, p');
        const limit = Math.min(nodes.length, 200);
        let hits = 0;
        for (let i = 0; i < limit; i++) {
          const el = nodes[i];
          if (el.childNodes.length !== 1) continue;
          if (/^иммунитет$/i.test((el.textContent || '').trim())) {
            hits++;
            if (hits >= 3) {
              value = true;
              break;
            }
          }
        }
      }
    }

    _adminsDetect = { path: p, ts: now, value };
    return value;
  };

  const ensureAdminListDiscordStyles = () => {
    if (document.getElementById('fear-admin-list-discord-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-admin-list-discord-style';
    style.textContent = `
      /* Ряд меты в карточке админа: Steam ID | Иммунитет | Discord */
      .fear-admin-meta-row-flex {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: flex-start !important;
        gap: 12px 20px !important;
      }
      .fear-admin-discord-cell {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        cursor: pointer;
        user-select: none;
        border-radius: 8px;
        padding: 2px 4px;
        margin: -2px -4px;
        transition: background .15s ease;
      }
      .fear-admin-discord-cell:hover {
        background: rgba(88, 101, 242, 0.12);
      }
      .fear-admin-discord-label {
        color: #A5ACC7;
        font-size: 12px;
        line-height: 1.2;
      }
      .fear-admin-discord-value {
        color: #E8EAF0;
        font-size: 13px;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        max-width: 160px;
      }
      .fear-admin-discord-value span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
      }
      .fear-admin-discord-icon {
        flex-shrink: 0;
        color: #5865F2;
        opacity: 0.95;
        display: inline-flex;
      }
      .fear-admin-discord-cell.copied .fear-admin-discord-value {
        color: #22C55E;
      }
      .fear-admin-discord-cell.loading .fear-admin-discord-value {
        color: #6B7280;
        font-weight: 400;
      }
      .fear-admin-discord-cell.empty {
        cursor: default;
        opacity: 0.55;
      }
      .fear-admin-discord-cell.empty:hover {
        background: transparent;
      }
    `;
    document.head.appendChild(style);
  };

  const DISCORD_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>`;

  const fetchDiscordNick = async (steamid) => {
    const sid = String(steamid);
    if (discordNickCache.has(sid)) return discordNickCache.get(sid);
    try {
      let data = null;
      if (HAS_BACKGROUND) {
        try {
          data = await fetchViaBackground(
            `${CONFIG.PROFILE_API}/${encodeURIComponent(sid)}`,
            { useCache: true, cacheType: 'profile' }
          );
        } catch (_) {
          data = null;
        }
      }
      if (!data) {
        const resp = await fetch(`${CONFIG.PROFILE_API}/${encodeURIComponent(sid)}`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) {
          discordNickCache.set(sid, null);
          return null;
        }
        data = await resp.json();
      }
      const nick = data && data.discord && (data.discord.nickname || data.discord.username);
      const clean = nick && String(nick).trim() ? String(nick).trim() : null;
      discordNickCache.set(sid, clean);
      if (clean) {
        try { rememberProfileDiscord({ steamid: sid, name: data.name || '', discord: clean }); } catch (_) {}
      }
      return clean;
    } catch (err) {
      console.warn('[FearHistory] admin discord fetch:', sid, err);
      discordNickCache.set(sid, null);
      return null;
    }
  };

  const createAdminDiscordCell = (nickname) => {
    const cell = document.createElement('div');
    cell.className = 'fear-admin-discord-cell';
    if (!nickname) {
      cell.classList.add('empty');
      cell.innerHTML = `
        <div class="fear-admin-discord-label">Discord</div>
        <div class="fear-admin-discord-value"><span>—</span></div>
      `;
      return cell;
    }
    cell.title = 'Нажмите, чтобы скопировать';
    cell.setAttribute('role', 'button');
    cell.setAttribute('tabindex', '0');
    // Discord-ник — произвольный текст, который пользователь задаёт себе сам,
    // поэтому вставляем безопасно через textContent, а не innerHTML.
    const label = document.createElement('div');
    label.className = 'fear-admin-discord-label';
    label.textContent = 'Discord';
    const valueRow = document.createElement('div');
    valueRow.className = 'fear-admin-discord-value';
    const iconSpan = document.createElement('span');
    iconSpan.className = 'fear-admin-discord-icon';
    iconSpan.innerHTML = DISCORD_ICON_SVG; // статичная константа SVG, не пользовательский ввод
    const nickSpan = document.createElement('span');
    nickSpan.className = 'fear-admin-discord-nick';
    nickSpan.textContent = nickname;
    valueRow.appendChild(iconSpan);
    valueRow.appendChild(nickSpan);
    cell.appendChild(label);
    cell.appendChild(valueRow);
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(nickname);
        cell.classList.add('copied');
        const nickEl = cell.querySelector('.fear-admin-discord-nick');
        if (nickEl) {
          const prev = nickEl.textContent;
          nickEl.textContent = 'Скопировано!';
          setTimeout(() => {
            cell.classList.remove('copied');
            nickEl.textContent = prev;
          }, 1200);
        }
      } catch (err) {
        console.warn('[FearHistory] copy discord:', err);
      }
    };
    cell.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      copy();
    });
    cell.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        copy();
      }
    });
    return cell;
  };

  // Находит блок «Steam ID | Иммунитет» в карточке и вставляет Discord справа
  const findAdminCardMetaRow = (card) => {
    // Ищем ячейку/колонку «Иммунитет»
    const all = card.querySelectorAll('div, span, p, dt, dd, th, td');
    let immunityLabel = null;
    for (const el of all) {
      if (el.childNodes.length <= 2 && /^иммунитет$/i.test((el.textContent || '').trim())) {
        immunityLabel = el;
        break;
      }
    }
    if (!immunityLabel) return null;

    // Поднимаемся до строки/ряда, где лежат Steam ID и Иммунитет
    let row = immunityLabel.parentElement;
    for (let i = 0; i < 4 && row; i++) {
      const text = (row.textContent || '');
      if (/steam\s*id/i.test(text) && /иммунитет/i.test(text)) {
        return { row, immunityLabel };
      }
      row = row.parentElement;
    }
    // Fallback: родитель лейбла
    return { row: immunityLabel.parentElement, immunityLabel };
  };

  const extractSteamIdFromCard = (card) => {
    const text = card.textContent || '';
    const m = text.match(/\b(7656119\d{10})\b/);
    if (m) return m[1];
    const link = card.querySelector('a[href*="/profile/"]');
    if (link) {
      const hm = (link.getAttribute('href') || '').match(/\/profile\/(\d{5,})/);
      if (hm) return hm[1];
    }
    return null;
  };

  let adminListDiscordInFlight = false;
  let adminListDiscordLastOk = 0;

  const injectAdminListDiscord = async () => {
    if (!isAdminsListPage()) return;
    if (historyExclusive || historyLoadBusy) return;
    if (adminListDiscordInFlight) return;
    // Если Discord уже расставлен — не гоняем тяжёлый скан чаще раза в 1.2с
    if (
      document.querySelector('.fear-admin-discord-cell') &&
      Date.now() - adminListDiscordLastOk < 2500
    ) {
      return;
    }

    ensureAdminListDiscordStyles();
    try { if (typeof loadDiscordPersistCache === 'function') await loadDiscordPersistCache(); } catch (_) {}

    // Карточки: та же логика, что работала (div/article/li/section)
    const candidates = [];
    const seen = new Set();
    const scanRoot =
      document.querySelector('main, #app, #__next, .content, [class*="layout"]') ||
      document.body;
    const nodes = scanRoot.querySelectorAll('div, article, li, section');
    // Ранний выход: не больше 1200 узлов за проход (кандидатов всё равно максимум 120)
    const nodeLimit = Math.min(nodes.length, 1200);
    for (let i = 0; i < nodeLimit; i++) {
      const el = nodes[i];
      if (el.querySelector('.fear-admin-discord-cell')) continue;
      const t = el.textContent || '';
      if (t.length > 6000) continue;
      if (!/иммунитет/i.test(t)) continue;
      if (!/\b7656119\d{10}\b/.test(t) && !el.querySelector('a[href*="/profile/"]')) continue;
      if (el.querySelectorAll('a[href*="/profile/"]').length > 8) continue;
      const childCards = el.querySelectorAll(':scope > div, :scope > article, :scope > li');
      let immunityKids = 0;
      for (let j = 0; j < childCards.length; j++) {
        const c = childCards[j];
        const ct = c.textContent || '';
        if (/иммунитет/i.test(ct) && /\b7656119\d{10}\b/.test(ct)) {
          immunityKids++;
          if (immunityKids >= 2) break;
        }
      }
      if (immunityKids >= 2) continue;
      if (seen.has(el)) continue;
      seen.add(el);
      candidates.push(el);
      if (candidates.length >= 120) break;
    }

    if (!candidates.length) return;
    adminListDiscordInFlight = true;

    try {
      const queue = candidates.slice();
      const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
        while (queue.length) {
          const card = queue.shift();
          if (!card || !card.isConnected) continue;
          if (card.querySelector('.fear-admin-discord-cell')) continue;

          const steamid = extractSteamIdFromCard(card);
          if (!steamid) continue;

          const meta = findAdminCardMetaRow(card);
          if (!meta || !meta.row) continue;

          const loadingCell = document.createElement('div');
          loadingCell.className = 'fear-admin-discord-cell loading';
          loadingCell.innerHTML =
            '<div class="fear-admin-discord-label">Discord</div>' +
            '<div class="fear-admin-discord-value"><span>…</span></div>';
          meta.row.classList.add('fear-admin-meta-row-flex');
          const immunityBlock =
            meta.immunityLabel.closest('div') || meta.immunityLabel.parentElement;
          if (immunityBlock && immunityBlock.parentElement === meta.row) {
            if (immunityBlock.nextSibling) {
              meta.row.insertBefore(loadingCell, immunityBlock.nextSibling);
            } else {
              meta.row.appendChild(loadingCell);
            }
          } else {
            meta.row.appendChild(loadingCell);
          }

          // Кэш → без сети; иначе fetch
          let nick;
          if (discordNickCache.has(steamid)) {
            nick = discordNickCache.get(steamid);
          } else {
            nick = await fetchDiscordNick(steamid);
          }
          if (!loadingCell.isConnected) continue;
          loadingCell.replaceWith(createAdminDiscordCell(nick));
        }
      });
      await Promise.all(workers);
      adminListDiscordLastOk = Date.now();
    } finally {
      adminListDiscordInFlight = false;
    }
  };

  // ---------- Правила: кнопка «Скопировать» в Discord-формате ----------
  const isRulesPage = () => /\/rules(?:\/|$)/i.test(location.pathname || '');

  const ensureRulesCopyStyles = () => {
    if (document.getElementById('fear-rules-copy-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-rules-copy-style';
    style.textContent = `
      .rules-block {
        position: relative !important;
        overflow: visible;
      }
      /* Место под иконку внутри карточки — текст не заходит под неё */
      .rules-block.fear-rules-has-copy > .rules-text {
        padding-right: 44px !important;
        box-sizing: border-box;
      }
      .rules-block.fear-rules-has-copy .rules-p {
        max-width: 100%;
      }
      .fear-rules-copy-btn {
        position: absolute;
        top: 14px;
        right: 14px;
        z-index: 3;
        width: 28px;
        height: 28px;
        padding: 0;
        margin: 0;
        border-radius: 8px;
        border: 1px solid rgba(255,255,255,0.10);
        background: rgba(0, 0, 0, 0.35);
        color: #A5ACC7 !important;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        opacity: 0.45;
        transition: opacity .15s ease, background .15s ease, border-color .15s ease, color .15s ease, transform .12s ease;
        backdrop-filter: blur(6px);
        font-family: inherit;
        line-height: 0;
        flex-shrink: 0;
        box-sizing: border-box;
      }
      .fear-rules-copy-btn svg {
        width: 15px;
        height: 15px;
        stroke: currentColor;
        fill: none;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
        pointer-events: none;
      }
      .rules-block:hover .fear-rules-copy-btn {
        opacity: 0.95;
      }
      .fear-rules-copy-btn:hover {
        background: rgba(88, 101, 242, 0.28);
        border-color: rgba(88, 101, 242, 0.5);
        color: #fff !important;
        transform: scale(1.05);
      }
      .fear-rules-copy-btn.copied {
        opacity: 1;
        background: rgba(34, 197, 94, 0.25);
        border-color: rgba(34, 197, 94, 0.45);
        color: #86EFAC !important;
      }
      .fear-rules-copy-btn.copied svg {
        stroke: currentColor;
      }
    `;
    document.head.appendChild(style);
  };

  const formatRuleForDiscord = (block) => {
    const textEl = block.querySelector('.rules-p');
    const punishEl = block.querySelector('.rules-punish-text');
    const ruleText = ((textEl && textEl.textContent) || '').replace(/\s+/g, ' ').trim();
    const punishText = ((punishEl && punishEl.textContent) || '').replace(/\s+/g, ' ').trim();
    if (!ruleText && !punishText) return '';
    const lines = [];
    if (ruleText) lines.push(`> ## ${ruleText}`);
    if (ruleText && punishText) lines.push('>');
    if (punishText) lines.push(`> ## ${punishText}`);
    return lines.join('\n');
  };

  const injectRulesCopyButtons = () => {
    if (!isRulesPage()) return;
    ensureRulesCopyStyles();

    const blocks = document.querySelectorAll('.rules-block');
    if (!blocks.length) return;

    blocks.forEach((block) => {
      if (block.querySelector('.fear-rules-copy-btn')) return;

      // position relative may already be set via CSS rule above
      block.classList.add('fear-rules-has-copy');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fear-rules-copy-btn';
      btn.title = 'Скопировать правило для Discord';
      btn.setAttribute('aria-label', 'Скопировать правило для Discord');
      // Иконка копирования — компактная, не перекрывает текст
      btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;

      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const payload = formatRuleForDiscord(block);
        if (!payload) return;
        try {
          await navigator.clipboard.writeText(payload);
          btn.classList.add('copied');
          btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>`;
          btn.title = 'Скопировано';
          setTimeout(() => {
            btn.classList.remove('copied');
            btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
            btn.title = 'Скопировать правило для Discord';
          }, 1400);
        } catch (err) {
          console.warn('[FearHistory] rules copy:', err);
          btn.title = 'Не удалось скопировать';
          setTimeout(() => { btn.title = 'Скопировать правило для Discord'; }, 1400);
        }
      });

      block.appendChild(btn);
    });
  };

  // ---------- Чат сайта: шаблонные ответы ----------
  // Лимит сообщения в чате — 200 символов
  const CHAT_MSG_LIMIT = 200;
  const CHAT_TPL_BTN_ID = 'fear-chat-tpl-btn';
  const CHAT_TPL_POP_ID = 'fear-chat-tpl-pop';
  const CHAT_TPL_STYLE_ID = 'fear-chat-tpl-style';

  // Короткие ответы для саппорта / чата проекта (≤ 200 символов)
  const CHAT_REPLY_TEMPLATES = [
    { title: 'Добро пожаловать', text: 'Привет! Чем могу помочь?' },
    { title: 'Проверка / Discord', text: 'Для решения проблемы вам необходимо открыть тикет на нашем Discord сервере discord.gg/fearcs2.' },
    { title: 'Как подключиться', text: 'Нажми «Играть» на сайте и выбери сервер, либо connect IP:PORT в консоли (~).' },
    { title: 'Правила', text: 'Правила проекта: https://fearproject.ru/rules — перед игрой лучше ознакомиться.' },
    { title: 'Вопрос решен', text: 'Если вопрос решён — отлично. Если что-то ещё понадобится, пиши.' },
  ];

  const setChatInputValue = (el, value) => {
    if (!el) return;
    const text = String(value || '').slice(0, CHAT_MSG_LIMIT);
    const proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, text);
    else el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    try {
      el.focus();
      if (typeof el.setSelectionRange === 'function') {
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    } catch (_) {}
  };

  const ensureChatTemplateStyles = () => {
    if (document.getElementById(CHAT_TPL_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = CHAT_TPL_STYLE_ID;
    style.textContent = `
      /* Ряд кнопок у поля ввода чата */
      .fear-chat-actions {
        display: inline-flex !important;
        align-items: center !important;
        gap: 8px !important;
        flex-shrink: 0 !important;
        margin-left: 8px !important;
      }
      #${CHAT_TPL_BTN_ID} {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        width: 36px !important;
        height: 36px !important;
        min-width: 36px !important;
        min-height: 36px !important;
        box-sizing: border-box !important;
        border-radius: 999px !important;
        border: 1px solid rgba(255,255,255,0.08) !important;
        background: rgba(255,255,255,0.06) !important;
        color: #C8CDD9 !important;
        cursor: pointer;
        padding: 0 !important;
        margin: 0 !important;
        flex-shrink: 0 !important;
        line-height: 0 !important;
        transition: background .15s ease, border-color .15s ease, color .15s ease, transform .12s ease;
      }
      #${CHAT_TPL_BTN_ID}:hover,
      #${CHAT_TPL_BTN_ID}.is-open {
        background: rgba(88,101,242,0.22) !important;
        border-color: rgba(88,101,242,0.4) !important;
        color: #fff !important;
      }
      #${CHAT_TPL_BTN_ID}:active {
        transform: scale(0.96);
      }
      #${CHAT_TPL_BTN_ID} svg {
        width: 16px !important;
        height: 16px !important;
        display: block;
        flex-shrink: 0;
      }
      /* Подтянуть кнопку отправки к тому же размеру, если рядом наша */
      .fear-chat-actions > button:not(#${CHAT_TPL_BTN_ID}),
      .fear-chat-actions > [role="button"] {
        width: 36px !important;
        height: 36px !important;
        min-width: 36px !important;
        min-height: 36px !important;
        box-sizing: border-box !important;
        border-radius: 999px !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        padding: 0 !important;
        margin: 0 !important;
        flex-shrink: 0 !important;
      }
      #${CHAT_TPL_POP_ID} {
        position: fixed;
        width: min(320px, calc(100vw - 24px));
        max-height: min(360px, 50vh);
        overflow: auto;
        background: #1A1B27;
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 14px;
        box-shadow: 0 16px 40px rgba(0,0,0,0.55);
        z-index: 100050;
        padding: 8px;
        display: none;
      }
      #${CHAT_TPL_POP_ID}.open { display: block; }
      #${CHAT_TPL_POP_ID} .fear-chat-tpl-title {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: #9AA3B8;
        padding: 6px 10px 8px;
      }
      #${CHAT_TPL_POP_ID} .fear-chat-tpl-item {
        display: block;
        width: 100%;
        text-align: left;
        border: none;
        background: transparent;
        color: #E8EAF0;
        padding: 10px 12px;
        border-radius: 10px;
        cursor: pointer;
        font-family: inherit;
        transition: background .12s ease;
      }
      #${CHAT_TPL_POP_ID} .fear-chat-tpl-item:hover {
        background: rgba(255,255,255,0.06);
      }
      #${CHAT_TPL_POP_ID} .fear-chat-tpl-item-title {
        display: block;
        font-size: 13px;
        font-weight: 600;
        color: #F0F1F5;
        line-height: 1.3;
      }
      #${CHAT_TPL_POP_ID} .fear-chat-tpl-item-sub {
        display: block;
        margin-top: 2px;
        font-size: 12px;
        color: #8B93A7;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    `;
    document.head.appendChild(style);
  };

  const findSiteChatInput = () => {
    // Типичный placeholder «Написать...»
    const candidates = Array.from(document.querySelectorAll(
      'input[placeholder], textarea[placeholder], [contenteditable="true"]'
    ));
    for (const el of candidates) {
      if (el.id && String(el.id).startsWith('fear-')) continue;
      if (el.closest && el.closest('#fear-punish-overlay, #fear-ticket-overlay, #fear-ticket-history-overlay, #fear-online-admins-overlay, #fear-player-search-overlay')) continue;
      const ph = (el.getAttribute('placeholder') || '').toLowerCase();
      if (/написать|message|сообщен|type a message|write/i.test(ph)) return el;
    }
    // Fallback: input внутри панели с заголовком «Чат»
    const chatRoots = Array.from(document.querySelectorAll('[class*="chat"], [class*="Chat"], [id*="chat"]'));
    for (const root of chatRoots) {
      if (root.closest && root.closest('[id^="fear-"]')) continue;
      const inp = root.querySelector('input:not([type="hidden"]):not([type="search"]), textarea');
      if (inp && !inp.id?.startsWith('fear-')) return inp;
    }
    return null;
  };

  const findChatSendButton = (input) => {
    if (!input) return null;
    const row = input.parentElement || input.closest('form, [class*="input"], [class*="footer"], [class*="compose"]');
    if (!row) return null;
    const buttons = Array.from(row.querySelectorAll('button, [role="button"]'));
    // Обычно кнопка отправки — последняя / со стрелкой / без текста
    const byTitle = buttons.find((b) => /отправ|send|submit/i.test(b.getAttribute('title') || b.getAttribute('aria-label') || ''));
    if (byTitle) return byTitle;
    // Кнопка справа от инпута
    return buttons[buttons.length - 1] || null;
  };

  const closeChatTplPop = () => {
    const pop = document.getElementById(CHAT_TPL_POP_ID);
    const btn = document.getElementById(CHAT_TPL_BTN_ID);
    if (pop) pop.classList.remove('open');
    if (btn) btn.classList.remove('is-open');
  };

  const positionChatTplPop = (btn) => {
    const pop = document.getElementById(CHAT_TPL_POP_ID);
    if (!pop || !btn) return;
    const rect = btn.getBoundingClientRect();
    const popW = Math.min(320, window.innerWidth - 24);
    const popH = Math.min(360, window.innerHeight * 0.5);
    let left = rect.right - popW;
    let top = rect.top - popH - 8;
    if (left < 12) left = 12;
    if (top < 12) top = rect.bottom + 8;
    if (left + popW > window.innerWidth - 12) left = window.innerWidth - popW - 12;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  };

  const openChatTplPop = (btn, input) => {
    ensureChatTemplateStyles();
    let pop = document.getElementById(CHAT_TPL_POP_ID);
    if (!pop) {
      pop = document.createElement('div');
      pop.id = CHAT_TPL_POP_ID;
      pop.setAttribute('role', 'listbox');
      document.body.appendChild(pop);
    }
    pop.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'fear-chat-tpl-title';
    title.textContent = 'Шаблонные ответы';
    pop.appendChild(title);

    CHAT_REPLY_TEMPLATES.forEach((item) => {
      if (!item || !item.text) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fear-chat-tpl-item';
      b.setAttribute('role', 'option');
      const t = document.createElement('span');
      t.className = 'fear-chat-tpl-item-title';
      t.textContent = item.title || item.text;
      const sub = document.createElement('span');
      sub.className = 'fear-chat-tpl-item-sub';
      sub.textContent = item.text;
      b.appendChild(t);
      if ((item.title || '') !== item.text) b.appendChild(sub);
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const target = findSiteChatInput() || input;
        setChatInputValue(target, item.text);
        closeChatTplPop();
        if (typeof showToast === 'function') {
          showToast('Шаблон вставлен', 'success');
        }
      });
      pop.appendChild(b);
    });

    pop.classList.add('open');
    if (btn) btn.classList.add('is-open');
    positionChatTplPop(btn);
  };

  const injectChatReplyTemplates = () => {
    ensureChatTemplateStyles();
    const input = findSiteChatInput();
    if (!input) return;

    // Уже вставлено рядом с этим инпутом
    if (document.getElementById(CHAT_TPL_BTN_ID)) {
      // Если кнопка есть, но инпут сменился (SPA) — ок
      return;
    }

    const sendBtn = findChatSendButton(input);
    const host = (sendBtn && sendBtn.parentElement) || input.parentElement;
    if (!host) return;

    // Обёртка: шаблон + отправка одного размера с gap
    let actions = host.querySelector(':scope > .fear-chat-actions');
    if (!actions) {
      actions = document.createElement('div');
      actions.className = 'fear-chat-actions';
      if (sendBtn && sendBtn.parentElement === host) {
        host.insertBefore(actions, sendBtn);
        actions.appendChild(sendBtn);
      } else {
        host.appendChild(actions);
      }
    }

    // Подогнать размер под кнопку отправки, если она уже отрисована
    let size = 36;
    try {
      if (sendBtn) {
        const r = sendBtn.getBoundingClientRect();
        const s = Math.round(Math.max(r.width, r.height));
        if (s >= 28 && s <= 48) size = s;
      }
    } catch (_) {}

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = CHAT_TPL_BTN_ID;
    btn.title = 'Шаблонные ответы';
    btn.setAttribute('aria-label', 'Шаблонные ответы');
    btn.style.width = `${size}px`;
    btn.style.height = `${size}px`;
    btn.style.minWidth = `${size}px`;
    btn.style.minHeight = `${size}px`;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M7 3.5h7.5L19 8v12.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.7"/>
      <path d="M14.5 3.5V8H19" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M8.5 12h7M8.5 15.5h7M8.5 19h4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    </svg>`;

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pop = document.getElementById(CHAT_TPL_POP_ID);
      if (pop && pop.classList.contains('open')) {
        closeChatTplPop();
      } else {
        openChatTplPop(btn, input);
      }
    });

    // Шаблон слева, отправка справа
    actions.insertBefore(btn, actions.firstChild);

    // Ряд ввода: flex, поле растягивается
    try {
      host.style.display = 'flex';
      host.style.alignItems = 'center';
      host.style.gap = '0';
      if (input && input.parentElement === host) {
        input.style.flex = '1 1 auto';
        input.style.minWidth = '0';
      }
    } catch (_) {}

    if (!window.__fearChatTplOutsideBound) {
      window.__fearChatTplOutsideBound = true;
      document.addEventListener('mousedown', (e) => {
        const pop = document.getElementById(CHAT_TPL_POP_ID);
        const b = document.getElementById(CHAT_TPL_BTN_ID);
        if (!pop || !pop.classList.contains('open')) return;
        if (pop.contains(e.target) || (b && b.contains(e.target))) return;
        closeChatTplPop();
      }, true);
      window.addEventListener('resize', () => {
        const b = document.getElementById(CHAT_TPL_BTN_ID);
        const pop = document.getElementById(CHAT_TPL_POP_ID);
        if (b && pop && pop.classList.contains('open')) positionChatTplPop(b);
      });
    }
  };

  // ---------- Нав: «Гайды» справа от «Правила» ----------
  const GUIDES_NAV_ID = 'fear-guides-nav-item';
  const GUIDES_URL = 'https://anab1os.github.io/';

  const injectGuidesNavButton = () => {
    if (document.getElementById(GUIDES_NAV_ID)) return;

    const nav =
      document.querySelector('.header-nav-buttons') ||
      document.querySelector('header nav') ||
      document.querySelector('.header-nav');
    if (!nav) return;

    // Ищем пункт «Правила»
    const links = Array.from(nav.querySelectorAll('a, button, .header-nav-button'));
    const rulesEl = links.find((el) => {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const href = (el.getAttribute('href') || '').toLowerCase();
      return t === 'правила' || href.includes('/rules');
    });
    if (!rulesEl) return;

    const a = document.createElement('a');
    a.id = GUIDES_NAV_ID;
    a.href = GUIDES_URL;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.title = 'Гайды';
    // Классы как у соседних пунктов навигации
    const baseClass = rulesEl.className || 'header-nav-button';
    a.className = baseClass
      .split(/\s+/)
      .filter((c) => c && !/active|current|selected/i.test(c))
      .join(' ') || 'header-nav-button';
    if (!/\bheader-nav-button\b/.test(a.className)) {
      a.className = (a.className + ' header-nav-button').trim();
    }
    a.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
        <path d="M8 7h8"/>
        <path d="M8 11h6"/>
      </svg>
      <span>Гайды</span>
    `;

    // Вставляем сразу после «Правила»
    if (rulesEl.nextSibling) {
      rulesEl.parentNode.insertBefore(a, rulesEl.nextSibling);
    } else {
      rulesEl.parentNode.appendChild(a);
    }
  };

  const injectOnlineAdminsButton = () => {
    // Уже есть кнопка — не трогаем DOM/стили
    if (document.getElementById(ONLINE_ADMINS_BTN_ID)) return;
    ensureOnlineAdminsStyles();

    // Блок «Админов / Игроков» в шапке
    const headerInfo =
      document.querySelector('.header-info:not(.loading)') ||
      document.querySelector('.header-block .header-info') ||
      document.querySelector('.header .header-info');

    if (!headerInfo) return;
    // Пока skeleton — ждём
    if (headerInfo.classList.contains('loading')) return;
    if (!/админ/i.test(headerInfo.textContent || '')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = ONLINE_ADMINS_BTN_ID;
    btn.title = 'Показать онлайн-админов по серверам';
    btn.innerHTML = `
      <span class="fear-oa-label">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
          <circle cx="9" cy="7" r="4"/>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
        </svg>
        Онлайн
      </span>
    `;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openOnlineAdminsModal();
    });

    // Вставляем рядом с блоком счётчиков
    if (headerInfo.parentElement) {
      headerInfo.parentElement.style.display = headerInfo.parentElement.style.display || 'flex';
      headerInfo.parentElement.style.alignItems = 'center';
      headerInfo.insertAdjacentElement('afterend', btn);
    } else {
      headerInfo.appendChild(btn);
    }

    // Клик по самому счётчику тоже открывает
    if (!headerInfo.dataset.fearAdminsBound) {
      headerInfo.dataset.fearAdminsBound = '1';
      headerInfo.classList.add('fear-admins-clickable');
      headerInfo.title = 'Показать онлайн-админов';
      headerInfo.addEventListener('click', (e) => {
        if (e.target.closest(`#${ONLINE_ADMINS_BTN_ID}`)) return;
        openOnlineAdminsModal();
      });
    }
  };

  // ---------- Поиск игроков (пункт в меню профиля) ----------
  const PLAYER_SEARCH_BTN_ID = 'fear-player-search-menu-item';
  const PLAYER_SEARCH_OVERLAY_ID = 'fear-player-search-overlay';
  const SEARCH_API = 'https://fearproject.ru/api/leaderboard/search';

  const ensurePlayerSearchStyles = () => {
    if (document.getElementById('fear-player-search-style')) return;
    const style = document.createElement('style');
    style.id = 'fear-player-search-style';
    style.textContent = `
      #${PLAYER_SEARCH_OVERLAY_ID} {
        position: fixed; inset: 0;
        background: rgba(0,0,0,0.55);
        backdrop-filter: saturate(120%) blur(4px);
        z-index: 100030;
        display: flex; align-items: center; justify-content: center;
        padding: 20px;
        opacity: 0; transition: opacity .15s ease;
      }
      #${PLAYER_SEARCH_OVERLAY_ID}.open { opacity: 1; }
      .fear-ps-modal {
        width: min(560px, 96vw);
        max-height: 85vh;
        overflow: auto;
        background: #12131C;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 16px;
        box-shadow: 0 24px 64px rgba(0,0,0,0.5);
        padding: 18px 20px;
        color: #F0F1F5;
      }
      .fear-ps-header {
        display: flex; align-items: center; justify-content: space-between;
        gap: 12px; margin-bottom: 14px;
      }
      .fear-ps-title { margin: 0; font-weight: 700; font-size: 17px; color: var(--fp-text, #fff) !important; }
      .fear-ps-close {
        cursor: pointer; border: 1px solid var(--fp-border, rgba(255,255,255,0.1));
        background: transparent; color: var(--fp-text2, #A5ACC7);
        border-radius: 10px; width: 34px; height: 34px; padding: 0;
        box-sizing: border-box;
        display: inline-flex; align-items: center; justify-content: center;
        transition: background .15s ease, color .15s ease;
      }
      .fear-ps-close:hover { background: color-mix(in srgb, var(--fp-accent, #4D70EF) 24%, transparent) !important; border-color: var(--fp-accent, #4D70EF) !important; color: var(--fp-text, #fff); }
      .fear-ps-close svg { width: 16px; height: 16px; display: block; }
      .fear-ps-input {
        width: 100%; box-sizing: border-box;
        background: var(--fp-bg, #0F0E19) !important; border: 1px solid var(--fp-border, rgba(255,255,255,0.1)) !important;
        border-radius: 12px; padding: 12px 14px;
        color: var(--fp-text, #fff) !important; font-size: 14px; outline: none;
        font-family: inherit; margin-bottom: 8px;
      }
      .fear-ps-input:focus { border-color: var(--fp-accent, #4D70EF) !important; box-shadow: 0 0 0 2px color-mix(in srgb, var(--fp-accent, #4D70EF) 18%, transparent) !important; }
      .fear-ps-input::placeholder { color: var(--fp-text2, #6B7280); }
      .fear-ps-filters {
        display: flex; flex-wrap: wrap; gap: 8px;
        margin: 0 0 10px;
      }
      .fear-ps-filter {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 6px 10px;
        border-radius: 999px;
        border: 1px solid var(--fp-border, rgba(255,255,255,0.1));
        background: color-mix(in srgb, var(--fp-surface2, #28263C) 38%, transparent) !important;
        color: var(--fp-text2, #C5CAD8);
        font-size: 12px; font-weight: 500;
        cursor: pointer; user-select: none;
        transition: background .12s, border-color .12s, color .12s;
      }
      .fear-ps-filter:hover {
        background: color-mix(in srgb, var(--fp-accent, #4D70EF) 18%, var(--fp-surface2, #28263C) 82%) !important;
        color: var(--fp-text, #fff);
      }
      .fear-ps-filter input {
        appearance: none; -webkit-appearance: none;
        width: 14px; height: 14px; margin: 0;
        border-radius: 4px;
        border: 1.5px solid color-mix(in srgb, var(--fp-text2, #A5ACC7) 55%, transparent);
        background: transparent;
        display: grid; place-items: center;
        cursor: pointer;
        flex-shrink: 0;
      }
      .fear-ps-filter input:checked {
        background: var(--fp-accent, #4D70EF) !important;
        border-color: var(--fp-accent, #4D70EF) !important;
      }
      .fear-ps-filter input:checked::after {
        content: '';
        width: 6px; height: 6px;
        border-radius: 1px;
        background: #fff;
      }
      .fear-ps-filter.is-on {
        border-color: color-mix(in srgb, var(--fp-accent, #4D70EF) 65%, transparent) !important;
        background: color-mix(in srgb, var(--fp-accent, #4D70EF) 18%, var(--fp-surface2, #28263C) 82%) !important;
        color: var(--fp-text, #fff);
      }
      .fear-ps-hint { font-size: 12px; color: #6B7280; margin: 0 0 12px; }
      .fear-ps-status { font-size: 13px; color: #9AA3B8; margin-bottom: 10px; }
      .fear-ps-loading, .fear-ps-empty, .fear-ps-error {
        text-align: center; color: #9AA3B8; padding: 24px 8px;
      }
      .fear-ps-error { color: #F65C5C; }
      .fear-ps-list { display: flex; flex-direction: column; gap: 6px; }
      .fear-ps-item {
        display: flex; align-items: center; gap: 12px;
        padding: 10px 12px;
        background: rgba(255,255,255,0.03);
        border: 1px solid rgba(255,255,255,0.05);
        border-radius: 12px;
        cursor: pointer;
        transition: background .12s ease;
        text-decoration: none; color: inherit;
      }
      .fear-ps-item:hover {
        background: rgba(255,255,255,0.07);
        border-color: rgba(255,255,255,0.1);
      }
      .fear-ps-avatar {
        width: 40px; height: 40px; border-radius: 50%;
        object-fit: cover; flex-shrink: 0;
      }
      .fear-ps-info { min-width: 0; flex: 1; }
      .fear-ps-name {
        font-weight: 600; font-size: 14px; color: #fff;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .fear-ps-meta {
        font-size: 12px; color: #9AA3B8;
        display: flex; flex-wrap: wrap; gap: 8px; margin-top: 2px;
      }
      .fear-ps-badge {
        display: inline-flex; align-items: center;
        padding: 1px 7px; border-radius: 999px;
        font-size: 11px; font-weight: 600;
        background: rgba(88,101,242,0.2); color: #A5B4FC;
      }
      .fear-ps-badge.vip { background: rgba(59,130,246,0.2); color: #93C5FD; }
      .fear-ps-badge.discord { background: rgba(88,101,242,0.25); color: #C4B5FD; }
    `;
    document.head.appendChild(style);
  };

  const isSteamId64 = (q) => /^7656119\d{10}$/.test(String(q).trim());

  // Локальный сессионный кэш профилей (только in-memory, без сети и без
  // фоновой индексации) — пополняется, когда мы и так уже запросили
  // /api/profile ради ника/SteamID-поиска или карточки на профиле.
  // steamid -> { steamid, name, avatar_medium, discord, admin_group, isVip }
  const discordIndexBySteam = new Map();

  const rememberProfileDiscord = (entry) => {
    if (!entry || !entry.steamid) return;
    discordIndexBySteam.set(String(entry.steamid), entry);
  };

  const fetchProfileCard = async (steamid) => {
    const sid = String(steamid);
    if (discordIndexBySteam.has(sid) && discordIndexBySteam.get(sid).discord !== undefined) {
      return discordIndexBySteam.get(sid);
    }
    const resp = await fetch(`https://fearproject.ru/api/profile/${encodeURIComponent(sid)}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const card = {
      steamid: data.steamid || sid,
      name: data.name || sid,
      avatar_medium: data.avatar_hash
        ? `https://avatars.steamstatic.com/${data.avatar_hash}_medium.jpg`
        : '',
      isVip: !!(data.privilege && data.privilege.is_vip),
      discord: (data.discord && (data.discord.nickname || data.discord.username)) || null,
      admin_group: data.admin_group || null,
    };
    rememberProfileDiscord(card);
    return card;
  };

  const searchPlayersApi = async (query, page = 1, limit = 20) => {
    const q = encodeURIComponent(query.trim());
    const resp = await fetch(`${SEARCH_API}?q=${q}&page=${page}&limit=${limit}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    return {
      total: Number(data.total) || 0,
      players: Array.isArray(data.players) ? data.players : [],
    };
  };

  // Лёгкое обогащение: только у кого нет discord, максимум N, с кэшем
  const enrichWithDiscord = async (players, { limit = 8, concurrency = 4 } = {}) => {
    const need = [];
    const out = players.map((p) => {
      const sid = String(p.steamid || p.steam_id || '');
      if (!sid) return p;
      if (p.discord) return p;
      const cached = discordIndexBySteam.get(sid);
      if (cached && cached.discord !== undefined) {
        return { ...p, ...cached, name: p.name || cached.name, steamid: sid };
      }
      need.push(sid);
      return { ...p, steamid: sid };
    });

    const toFetch = need.filter((sid, i, arr) => arr.indexOf(sid) === i).slice(0, limit);
    if (!toFetch.length) return out;

    const fetched = new Map();
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, toFetch.length) }, async () => {
      while (cursor < toFetch.length) {
        const i = cursor++;
        const sid = toFetch[i];
        try {
          const card = await fetchProfileCard(sid);
          if (card) fetched.set(sid, card);
        } catch { /* skip */ }
      }
    });
    await Promise.all(workers);

    return out.map((p) => {
      const sid = String(p.steamid || '');
      const card = fetched.get(sid);
      if (!card) return p;
      return {
        ...p,
        ...card,
        name: p.name || card.name,
        avatar_medium: p.avatar_medium || card.avatar_medium,
        steamid: sid,
      };
    });
  };

  const openPlayerSearchModal = () => {
    ensurePlayerSearchStyles();
    const old = document.getElementById(PLAYER_SEARCH_OVERLAY_ID);
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = PLAYER_SEARCH_OVERLAY_ID;

    const modal = document.createElement('div');
    modal.className = 'fear-ps-modal';

    const header = document.createElement('div');
    header.className = 'fear-ps-header';
    const title = document.createElement('p');
    title.className = 'fear-ps-title';
    title.textContent = 'Поиск игрока';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fear-ps-close';
    closeBtn.title = 'Закрыть';
    setBtnIcon(closeBtn, 'close');
    header.appendChild(title);
    header.appendChild(closeBtn);

    const input = document.createElement('input');
    input.className = 'fear-ps-input';
    input.type = 'search';
    input.placeholder = 'Введите запрос...';
    input.autocomplete = 'off';

    // Фильтры: ник / SteamID (Discord-поиск убран вместе с фоновым индексом —
    // он требовал массового обхода лидерборда и был основным источником 429)
    const filters = document.createElement('div');
    filters.className = 'fear-ps-filters';
    const filterState = { nick: true, steam: true };

    const makeFilter = (key, label) => {
      const lab = document.createElement('label');
      lab.className = 'fear-ps-filter is-on';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.dataset.filter = key;
      const span = document.createElement('span');
      span.textContent = label;
      lab.appendChild(cb);
      lab.appendChild(span);
      cb.addEventListener('change', () => {
        const checked = [...filters.querySelectorAll('input[type=checkbox]:checked')];
        if (!cb.checked && checked.length === 0) {
          cb.checked = true;
          return;
        }
        filterState[key] = cb.checked;
        lab.classList.toggle('is-on', cb.checked);
        updatePlaceholder();
        if (input.value.trim().length >= 2) doSearch(input.value);
      });
      filters.appendChild(lab);
      return cb;
    };
    makeFilter('nick', 'Ник');
    makeFilter('steam', 'SteamID');

    const updatePlaceholder = () => {
      const parts = [];
      if (filterState.nick) parts.push('ник');
      if (filterState.steam) parts.push('SteamID');
      input.placeholder = parts.length ? `Поиск: ${parts.join(' / ')}...` : 'Введите запрос...';
    };
    updatePlaceholder();

    const hint = document.createElement('p');
    hint.className = 'fear-ps-hint';
    hint.textContent = 'Discord игрока подтягивается автоматически в найденных карточках.';

    const status = document.createElement('div');
    status.className = 'fear-ps-status';

    const body = document.createElement('div');
    body.innerHTML = '<p class="fear-ps-empty">Введите запрос для поиска</p>';

    modal.appendChild(header);
    modal.appendChild(input);
    modal.appendChild(filters);
    modal.appendChild(hint);
    modal.appendChild(status);
    modal.appendChild(body);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const closeModal = () => {
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('open');
      setTimeout(() => overlay.remove(), 150);
    };
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => {
      overlay.classList.add('open');
      input.focus();
    });

    let debounceTimer = null;
    let requestId = 0;

    const sortList = (list, q, useDiscord) => {
      const qLower = q.toLowerCase();
      return list.slice().sort((a, b) => {
        const score = (p) => {
          let s = 0;
          const name = String(p.name || '').toLowerCase();
          if (name === qLower) s += 4;
          else if (name.startsWith(qLower)) s += 2;
          else if (name.includes(qLower)) s += 1;
          if (useDiscord && p.discord) {
            const d = String(p.discord).toLowerCase();
            if (d === qLower) s += 5;
            else if (d.startsWith(qLower)) s += 3;
            else if (d.includes(qLower)) s += 2;
          }
          if (p.admin_group) s += 0.5;
          return s;
        };
        return score(b) - score(a);
      });
    };

    const renderPlayers = (players) => {
      if (!players.length) {
        body.innerHTML = '<p class="fear-ps-empty">Ничего не найдено</p>';
        return;
      }
      body.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'fear-ps-list';

      players.forEach((p) => {
        const sid = p.steamid || p.steam_id;
        const a = document.createElement('a');
        a.className = 'fear-ps-item';
        a.href = sid ? `/profile/${sid}` : '#';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';

        const img = document.createElement('img');
        img.className = 'fear-ps-avatar';
        img.src = p.avatar_medium || p.avatar || 'https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg';
        img.loading = 'lazy';
        img.alt = '';

        const info = document.createElement('div');
        info.className = 'fear-ps-info';
        const name = document.createElement('div');
        name.className = 'fear-ps-name';
        name.textContent = p.name || sid || '—';

        const meta = document.createElement('div');
        meta.className = 'fear-ps-meta';
        if (sid) {
          const steam = document.createElement('span');
          steam.textContent = sid;
          meta.appendChild(steam);
        }
        if (p.isVip) {
          const b = document.createElement('span');
          b.className = 'fear-ps-badge vip';
          b.textContent = 'PREMIUM';
          meta.appendChild(b);
        }
        if (p.admin_group && p.admin_group.group_name) {
          const b = document.createElement('span');
          b.className = 'fear-ps-badge';
          b.textContent = p.admin_group.group_name;
          meta.appendChild(b);
        }
        if (p.discord) {
          const b = document.createElement('span');
          b.className = 'fear-ps-badge discord';
          b.textContent = `Discord: ${p.discord}`;
          meta.appendChild(b);
        }

        info.appendChild(name);
        info.appendChild(meta);
        a.appendChild(img);
        a.appendChild(info);
        wrap.appendChild(a);
      });
      body.appendChild(wrap);
    };

    const doSearch = async (query) => {
      const q = query.trim();
      if (q.length < 2) {
        body.innerHTML = '<p class="fear-ps-empty">Введите минимум 2 символа</p>';
        status.textContent = '';
        return;
      }

      const useNick = filterState.nick;
      const useSteam = filterState.steam;
      if (!useNick && !useSteam) {
        body.innerHTML = '<p class="fear-ps-empty">Включи хотя бы один фильтр</p>';
        return;
      }

      const id = ++requestId;
      body.innerHTML = '<p class="fear-ps-loading">Поиск...</p>';
      status.textContent = 'Ищем…';

      try {
        const bySteam = new Map();
        const addAll = (list) => {
          (list || []).forEach((p) => {
            const sid = String(p.steamid || p.steam_id || '');
            if (!sid) return;
            const prev = bySteam.get(sid) || {};
            bySteam.set(sid, { ...prev, ...p, steamid: sid });
          });
        };

        const tasks = [];

        // SteamID — один быстрый запрос
        if (useSteam && isSteamId64(q)) {
          tasks.push(
            fetchProfileCard(q)
              .then((card) => { if (card) addAll([card]); })
              .catch(() => {})
          );
        }

        // Ник — API лидерборда
        if (useNick && !isSteamId64(q)) {
          tasks.push(
            searchPlayersApi(q)
              .then((res) => addAll(res.players))
              .catch((err) => console.warn('[FearHistory] nick search:', err))
          );
        }

        await Promise.all(tasks);
        if (id !== requestId) return;

        let list = [...bySteam.values()];
        list = sortList(list, q, false);

        // Сразу показываем результаты
        status.textContent = list.length ? `Найдено: ${list.length}` : 'Ничего не найдено';
        renderPlayers(list);

        // Фоном дотягиваем Discord-бейджи только у первых нескольких карточек
        // (не блокирует UI, экономит запросы к /api/profile)
        if (list.length) {
          const missing = list.filter((p) => !p.discord).length;
          if (missing > 0) {
            enrichWithDiscord(list, { limit: 6, concurrency: 3 })
              .then((enriched) => {
                if (id !== requestId) return;
                const sorted = sortList(enriched, q, false);
                renderPlayers(sorted);
                status.textContent = `Найдено: ${sorted.length}`;
              })
              .catch(() => {});
          }
        }
      } catch (err) {
        if (id !== requestId) return;
        console.error('[FearHistory] player search:', err);
        body.innerHTML = `<p class="fear-ps-error">${err.message || 'Ошибка поиска'}</p>`;
      }
    };

    input.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      // Чуть короче debounce — поиск ощущается быстрее
      debounceTimer = setTimeout(() => doSearch(input.value), 120);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        clearTimeout(debounceTimer);
        doSearch(input.value);
      }
    });
  };

  // Убираем старую кнопку из шапки (если осталась после обновления)
  const removeLegacySearchHeaderBtn = () => {
    const old = document.getElementById('fear-player-search-header-btn');
    if (old) old.remove();
    const st = document.getElementById('fear-player-search-header-style');
    if (st) st.remove();
  };

  const injectPlayerSearchMenuItem = () => {
    removeLegacySearchHeaderBtn();

    // Пункт в выпадающем меню профиля (рядом с «Админ панель»)
    const existing = document.getElementById(PLAYER_SEARCH_BTN_ID);
    if (existing) {
      if (existing.closest('.profile-modal')) return;
      // Если старый экземпляр оказался во вкладках профиля — убираем его,
      // чтобы пункт существовал только в выпадающем меню.
      existing.remove();
    }

    const profileModal = document.querySelector('.profile-modal');
    // Меню закрыто — ничего не создаём: это не должно превращаться
    // в кнопку среди вкладок профиля.
    if (!profileModal) return;

    const items = [...document.querySelectorAll(
      '.profile-modal a, .profile-modal button, .profile-modal-item'
    )];
    const adminItem = items.find((el) => /админ\s*панель|admin\s*panel/i.test(el.textContent || ''));
    const anchor = adminItem || items.find((el) => /настройк|профиль|выйти|logout/i.test(el.textContent || ''));
    if (!anchor || !anchor.parentElement) return;

    const btn = document.createElement('a');
    btn.id = PLAYER_SEARCH_BTN_ID;
    btn.className = adminItem ? (adminItem.className || 'profile-modal-item') : 'profile-modal-item';
    btn.href = '#';
    btn.setAttribute('role', 'button');
    btn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="11" cy="11" r="7" stroke="white" stroke-width="2"/>
        <path d="M20 20l-3.5-3.5" stroke="white" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <p>Поиск игроков</p>
    `;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPlayerSearchModal();
    });
    if (adminItem) {
      if (adminItem.nextSibling) adminItem.parentElement.insertBefore(btn, adminItem.nextSibling);
      else adminItem.parentElement.appendChild(btn);
    } else {
      anchor.parentElement.insertBefore(btn, anchor);
    }
  };

  // ============================================================
  // Уведомления (панель справа, Insert, localStorage, звук)
  // События-триггеры подключим отдельно — сейчас каркас + API.
  // ============================================================
  const NOTIF_STORAGE_KEY = 'fearNotifications.v1';
  const NOTIF_PANEL_ID = 'fear-notif-panel';
  const NOTIF_STYLE_ID = 'fear-notif-style';
  const NOTIF_BADGE_ID = 'fear-notif-badge';
  // Без авто-очистки. Мягкий потолок только от переполнения storage (~5MB).
  const NOTIF_SOFT_CAP = 2000;

  /** @type {{ id:string, title:string, body:string, type:string, ts:number, read:boolean, href?:string, meta?:object }[]} */
  let notifCache = null;
  let notifPanelOpen = false;
  let notifPersistTimer = 0;
  let notifAudioCtx = null;

  const loadNotifications = () => {
    if (notifCache) return notifCache;
    try {
      const raw = localStorage.getItem(NOTIF_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      notifCache = Array.isArray(list) ? list : [];
    } catch (_) {
      notifCache = [];
    }
    return notifCache;
  };

  const persistNotifications = (immediate = false) => {
    if (!notifCache) return;
    const write = () => {
      try {
        // Soft cap: если совсем раздулось — срезаем самые старые, но только при переполнении
        if (notifCache.length > NOTIF_SOFT_CAP) {
          notifCache = notifCache
            .slice()
            .sort((a, b) => (b.ts || 0) - (a.ts || 0))
            .slice(0, NOTIF_SOFT_CAP);
        }
        localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(notifCache));
      } catch (err) {
        // QuotaExceeded — удаляем самые старые прочитанные
        try {
          notifCache = notifCache
            .filter((n) => n && !n.read)
            .concat(notifCache.filter((n) => n && n.read).slice(0, 100));
          localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(notifCache));
        } catch (_) {
          console.warn('[FearNotif] storage full', err);
        }
      }
    };
    if (immediate) {
      if (notifPersistTimer) {
        clearTimeout(notifPersistTimer);
        notifPersistTimer = 0;
      }
      write();
      return;
    }
    if (notifPersistTimer) return;
    notifPersistTimer = setTimeout(() => {
      notifPersistTimer = 0;
      write();
    }, 200);
  };

  const unreadNotifCount = () => loadNotifications().filter((n) => n && !n.read).length;

  const playNotifSound = () => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!notifAudioCtx) notifAudioCtx = new AC();
      const ctx = notifAudioCtx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(660, now + 0.12);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    } catch (_) {}
  };

  const ensureNotifStyles = () => {
    let style = document.getElementById(NOTIF_STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = NOTIF_STYLE_ID;
      document.head.appendChild(style);
    }
    style.textContent = `
      #${NOTIF_PANEL_ID} {
        position: fixed;
        top: 0; right: 0; bottom: 0;
        width: min(380px, 100vw);
        z-index: 100060;
        display: flex;
        flex-direction: column;
        background: linear-gradient(180deg, #161822 0%, #12131A 100%);
        border-left: 1px solid rgba(255,255,255,0.08);
        box-shadow: -20px 0 60px rgba(0,0,0,0.45);
        transform: translateX(105%);
        transition: transform .22s cubic-bezier(.2,.8,.2,1);
        font-family: inherit;
        color: #E8EAF0;
      }
      #${NOTIF_PANEL_ID}.open { transform: translateX(0); }
      .fear-notif-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 18px 18px 14px;
        border-bottom: 1px solid rgba(255,255,255,0.06);
        background: radial-gradient(120% 80% at 100% 0%, rgba(88,101,242,0.16), transparent 55%);
        flex-shrink: 0;
      }
      .fear-notif-title {
        margin: 0;
        font-size: 17px;
        font-weight: 750;
        color: #F3F4F8;
      }
      .fear-notif-sub {
        margin: 3px 0 0;
        font-size: 12px;
        color: #9AA3B8;
      }
      .fear-notif-head-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      .fear-notif-head-actions button {
        padding: 7px 12px;
        border-radius: 999px;
        border: 1px solid rgba(255,255,255,0.08);
        background: rgba(255,255,255,0.04);
        color: #C8CDD9;
        font-size: 12px;
        font-weight: 600;
        font-family: inherit;
        cursor: pointer;
        transition: background .15s, color .15s, border-color .15s;
      }
      .fear-notif-close {
        width: 32px; height: 32px; padding: 0;
        display: inline-flex; align-items: center; justify-content: center;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.08);
        background: rgba(255,255,255,0.04);
        color: #C8CDD9;
        cursor: pointer;
        font-size: 16px;
        line-height: 1;
        flex-shrink: 0;
        transition: background .15s, color .15s, border-color .15s;
      }
      .fear-notif-close svg { width: 15px; height: 15px; display: block; }
      .fear-notif-head-actions button:hover {
        background: rgba(255,255,255,0.08);
        color: #fff;
        border-color: rgba(255,255,255,0.14);
      }
      .fear-notif-head-actions button[data-n-clear]:hover {
        border-color: rgba(246,92,92,0.35);
        color: #FCA5A5;
      }
      .fear-notif-close:hover { background: rgba(255,255,255,0.08); color: #fff; border-color: rgba(255,255,255,0.14); }
      .fear-notif-body {
        flex: 1;
        overflow: auto;
        padding: 12px 12px 20px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .fear-notif-empty {
        text-align: center;
        color: #9AA3B8;
        font-size: 13px;
        line-height: 1.5;
        padding: 48px 16px;
      }
      .fear-notif-card {
        border-radius: 14px;
        background: rgba(255,255,255,0.03);
        border: 1px solid rgba(255,255,255,0.06);
        padding: 12px 14px;
        cursor: default;
        transition: border-color .15s, background .15s;
      }
      .fear-notif-card.unread {
        border-color: rgba(88,101,242,0.28);
        background: rgba(88,101,242,0.08);
      }
      .fear-notif-card:hover {
        border-color: rgba(88,101,242,0.35);
        background: rgba(88,101,242,0.1);
      }
      .fear-notif-card-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }
      .fear-notif-card-title {
        font-size: 13px;
        font-weight: 650;
        color: #F3F4F8;
        line-height: 1.3;
      }
      .fear-notif-card-time {
        font-size: 11px;
        color: #7B849B;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .fear-notif-card-body {
        margin-top: 8px;
        font-size: 12px;
        color: #B0B7C8;
        line-height: 1.45;
        word-break: break-word;
      }
      a.fear-notif-name {
        color: #A5B4FC !important;
        font-weight: 700;
        text-decoration: none !important;
        cursor: pointer !important;
        position: relative;
        z-index: 2;
        pointer-events: auto !important;
      }
      a.fear-notif-name:hover {
        color: #fff !important;
        text-decoration: underline !important;
      }
      .fear-notif-admin-row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        margin-top: 2px;
      }
      .fear-notif-crown {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        color: #F5C542;
        display: inline-block;
        vertical-align: -2px;
      }
      .fear-notif-rows {
        margin-top: 10px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .fear-notif-row {
        display: flex;
        align-items: baseline;
        gap: 8px;
        font-size: 12px;
        line-height: 1.35;
      }
      .fear-notif-row-label {
        color: #7B849B;
        flex-shrink: 0;
        min-width: 72px;
      }
      .fear-notif-row-value {
        color: #D5DAE8;
        word-break: break-word;
      }
      .fear-notif-card-meta {
        margin-top: 10px;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .fear-notif-type {
        display: inline-flex;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        background: rgba(255,255,255,0.06);
        color: #A5ACC7;
      }
      .fear-notif-type.t-ticket { background: rgba(88,101,242,0.18); color: #C7D2FE; }
      .fear-notif-type.t-ban { background: rgba(246,92,92,0.16); color: #FCA5A5; }
      .fear-notif-type.t-mute { background: rgba(242,166,90,0.16); color: #FCD34D; }
      .fear-notif-type.t-success { background: rgba(34,197,94,0.14); color: #86EFAC; }
      .fear-notif-type.t-warn { background: rgba(242,166,90,0.16); color: #FCD34D; }
      .fear-notif-link {
        font-size: 12px;
        font-weight: 600;
        color: #A5B4FC;
        text-decoration: none;
        position: relative;
        z-index: 2;
        pointer-events: auto !important;
      }
      .fear-notif-link:hover { color: #fff; text-decoration: underline; }
      #${NOTIF_BADGE_ID} {
        position: fixed;
        right: 18px;
        bottom: 88px;
        z-index: 100055;
        min-width: 22px;
        height: 22px;
        padding: 0 7px;
        border-radius: 999px;
        background: #5865F2;
        color: #fff;
        font-size: 11px;
        font-weight: 700;
        display: none;
        align-items: center;
        justify-content: center;
        box-shadow: 0 6px 18px rgba(88,101,242,0.4);
        pointer-events: none;
        font-family: inherit;
      }
      #${NOTIF_BADGE_ID}.show { display: inline-flex; }
      #fear-notif-backdrop {
        position: fixed; inset: 0;
        background: rgba(6,7,12,0.35);
        z-index: 100059;
        opacity: 0;
        pointer-events: none;
        transition: opacity .2s ease;
      }
      #fear-notif-backdrop.open {
        opacity: 1;
        pointer-events: auto;
      }
    `;
  };

  const formatNotifTime = (ts) => {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString('ru-RU', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      });
    } catch (_) {
      return '—';
    }
  };

  const updateNotifBadge = () => {
    let badge = document.getElementById(NOTIF_BADGE_ID);
    if (!badge) {
      badge = document.createElement('div');
      badge.id = NOTIF_BADGE_ID;
      document.body.appendChild(badge);
    }
    const n = unreadNotifCount();
    if (n > 0) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.classList.add('show');
    } else {
      badge.classList.remove('show');
    }
  };

  const renderNotifPanelBody = () => {
    const panel = document.getElementById(NOTIF_PANEL_ID);
    if (!panel) return;
    const body = panel.querySelector('.fear-notif-body');
    const sub = panel.querySelector('.fear-notif-sub');
    if (!body) return;
    const list = loadNotifications().slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const unread = list.filter((n) => !n.read).length;
    if (sub) {
      sub.textContent = list.length
        ? `${list.length} всего · ${unread} непрочитанных`
        : 'Пока пусто';
    }
    if (!list.length) {
      body.innerHTML = `<p class="fear-notif-empty">Уведомлений пока нет.<br/>События появятся здесь (тикеты, баны и т.д.).</p>`;
      return;
    }
    // DocumentFragment — меньше reflow
    const frag = document.createDocumentFragment();
    list.forEach((item) => {
      if (!item) return;
      const card = document.createElement('div');
      card.className = 'fear-notif-card' + (item.read ? '' : ' unread');
      card.dataset.id = item.id;
      const typeClass = item.type ? `t-${String(item.type).replace(/[^a-z0-9_-]/gi, '')}` : '';
      card.innerHTML = `
        <div class="fear-notif-card-top">
          <div class="fear-notif-card-title"></div>
          <div class="fear-notif-card-time"></div>
        </div>
        <div class="fear-notif-card-body"></div>
        <div class="fear-notif-rows"></div>
        <div class="fear-notif-card-meta">
          <span class="fear-notif-type ${typeClass}"></span>
        </div>
      `;
      const titleEl = card.querySelector('.fear-notif-card-title');
      const bodyEl = card.querySelector('.fear-notif-card-body');
      const rowsEl = card.querySelector('.fear-notif-rows');
      const meta = Object.assign({}, item.meta || {});

      // --- Обогащение meta из title/body (старые уведомления) ---
      const titleStr = String(item.title || '');
      const bodyStr = String(item.body || '');
      const mPlayer = titleStr.match(/Снят\s+(?:бан|мут):\s*(.+)$/i);
      if (!meta.player_name && mPlayer) meta.player_name = mPlayer[1].trim();
      const mAdmin = bodyStr.match(/^(.+?)\s+снял\s+(?:бан|мут)/i);
      if (!meta.unpunish_admin_name && !meta.unpunish_admin && mAdmin) {
        meta.unpunish_admin_name = mAdmin[1].trim();
      }
      const mReason = bodyStr.match(/[«"]([^»"]+)[»"]/);
      if (!meta.reason && mReason) meta.reason = mReason[1];
      // steamid из href
      if (!meta.player_steamid && item.href) {
        const hm = String(item.href).match(/\/profile\/(\d{10,})/);
        if (hm) meta.player_steamid = hm[1];
      }
      // sayonara → настроенный владельцем SteamID (см. resolveMySteamId)
      const adminNameRaw = meta.unpunish_admin_name || meta.unpunish_admin || '';
      if (!meta.unpunish_admin_steamid && adminNameRaw) {
        if (String(adminNameRaw).toLowerCase() === 'sayonara') {
          meta.unpunish_admin_steamid = (typeof resolveMySteamId === 'function' && resolveMySteamId())
            ? resolveMySteamId()
            : '76561199842060317';
        }
      }
      // время снятия ≈ время уведомления, если нет явного
      if (!meta.unpunished_at && item.ts) meta.unpunished_at = item.ts;

      const profileUrl = (steamid) => {
        const s = String(steamid || '').trim();
        if (/^7656119\d{10}$/.test(s)) return `https://fearproject.ru/profile/${s}`;
        return null;
      };

      const goProfile = (url, e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        }
        if (url) window.location.assign(url);
      };

      const mkNameLink = (name, steamid, withCrown = false) => {
        const wrap = document.createElement('span');
        wrap.style.cssText = 'display:inline-flex;align-items:center;gap:5px;';
        if (withCrown) {
          const crown = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          crown.setAttribute('class', 'fear-notif-crown');
          crown.setAttribute('viewBox', '0 0 24 24');
          crown.setAttribute('fill', 'currentColor');
          crown.setAttribute('width', '14');
          crown.setAttribute('height', '14');
          crown.innerHTML = '<path d="M3 7l4.5 5L12 4l4.5 8L21 7v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7z"/>';
          wrap.appendChild(crown);
        }
        const url = profileUrl(steamid);
        if (name && url) {
          const a = document.createElement('a');
          a.className = 'fear-notif-name';
          a.href = url;
          a.textContent = name;
          a.style.cssText = 'color:#A5B4FC;font-weight:700;text-decoration:none;cursor:pointer;';
          a.addEventListener('mousedown', (e) => goProfile(url, e), true);
          a.addEventListener('click', (e) => goProfile(url, e), true);
          wrap.appendChild(a);
        } else if (name) {
          const span = document.createElement('span');
          span.textContent = name;
          span.style.cssText = 'font-weight:700;color:#E8EAF0;';
          wrap.appendChild(span);
        }
        return wrap;
      };

      const addRow = (label, valueNodeOrText) => {
        if (valueNodeOrText == null || valueNodeOrText === '') return;
        const row = document.createElement('div');
        row.className = 'fear-notif-row';
        const lab = document.createElement('span');
        lab.className = 'fear-notif-row-label';
        lab.textContent = label;
        const val = document.createElement('span');
        val.className = 'fear-notif-row-value';
        if (typeof valueNodeOrText === 'string') val.textContent = valueNodeOrText;
        else val.appendChild(valueNodeOrText);
        row.appendChild(lab);
        row.appendChild(val);
        rowsEl.appendChild(row);
      };

      let playerSid = meta.player_steamid || meta.steamid || '';
      let playerName = meta.player_name || '';
      let adminName = meta.unpunish_admin_name || meta.unpunish_admin || '';
      let adminSid = meta.unpunish_admin_steamid || '';
      const isUnpunish = item.type === 'ban' || item.type === 'mute'
        || /Снят\s+(бан|мут)/i.test(titleStr);

      // Заголовок с кликабельным ником
      titleEl.textContent = '';
      if (isUnpunish && playerName) {
        const kindLabel = /мут/i.test(titleStr) || item.type === 'mute' ? 'мут' : 'бан';
        titleEl.appendChild(document.createTextNode(`Снят ${kindLabel}: `));
        titleEl.appendChild(mkNameLink(playerName, playerSid, false));
      } else {
        titleEl.textContent = item.title || 'Уведомление';
      }

      card.querySelector('.fear-notif-card-time').textContent = formatNotifTime(item.ts);

      // Кто снял + корона / слив админки
      bodyEl.textContent = '';
      if (isUnpunish && adminName) {
        const row = document.createElement('div');
        row.className = 'fear-notif-admin-row';
        row.appendChild(mkNameLink(adminName, adminSid, true));
        const kindLabel = item.type === 'mute' || /мут/i.test(titleStr) ? 'мут' : 'бан';
        const tail = document.createElement('span');
        tail.textContent = ` снял ${kindLabel}`;
        tail.style.color = '#B0B7C8';
        row.appendChild(tail);
        bodyEl.appendChild(row);
      } else if (item.type === 'warn' && (meta.admin_name || playerName)) {
        const row = document.createElement('div');
        row.className = 'fear-notif-admin-row';
        row.appendChild(mkNameLink(
          meta.admin_name || playerName,
          meta.admin_steamid || adminSid || playerSid,
          true
        ));
        const tail = document.createElement('span');
        const cnt = meta.count != null ? meta.count : '';
        tail.textContent = cnt
          ? ` выдал(а) ${cnt} банов за 2 мин — возможен слив админки`
          : ' — возможен слив админки';
        tail.style.color = '#B0B7C8';
        row.appendChild(tail);
        bodyEl.appendChild(row);
      } else if (item.body) {
        bodyEl.textContent = item.body;
      }

      // Причина + времена (всегда показываем, что есть)
      if (meta.reason) addRow('Причина', String(meta.reason));
      if (meta.issued_at) {
        addRow(item.type === 'mute' ? 'Время мута' : 'Время бана', formatNotifTime(meta.issued_at));
      }
      if (meta.unpunished_at) {
        addRow(item.type === 'mute' ? 'Время размута' : 'Время разбана', formatNotifTime(meta.unpunished_at));
      }

      card.querySelector('.fear-notif-type').textContent = item.type || 'info';

      const metaBox = card.querySelector('.fear-notif-card-meta');
      if (playerSid && profileUrl(playerSid)) {
        const a = document.createElement('a');
        a.className = 'fear-notif-link';
        a.href = profileUrl(playerSid);
        a.textContent = 'Профиль игрока';
        a.addEventListener('mousedown', (e) => goProfile(a.href, e), true);
        a.addEventListener('click', (e) => goProfile(a.href, e), true);
        metaBox.appendChild(a);
      }
      if (adminSid && profileUrl(adminSid)) {
        const a = document.createElement('a');
        a.className = 'fear-notif-link';
        a.href = profileUrl(adminSid);
        a.textContent = 'Профиль админа';
        a.addEventListener('mousedown', (e) => goProfile(a.href, e), true);
        a.addEventListener('click', (e) => goProfile(a.href, e), true);
        metaBox.appendChild(a);
      }

      card.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('a')) return;
        if (!item.read) {
          item.read = true;
          persistNotifications();
          card.classList.remove('unread');
          updateNotifBadge();
          const s = panel.querySelector('.fear-notif-sub');
          if (s) {
            const u = loadNotifications().filter((x) => !x.read).length;
            s.textContent = `${list.length} всего · ${u} непрочитанных`;
          }
        }
      });
      frag.appendChild(card);
    });
    body.innerHTML = '';
    body.appendChild(frag);
  };

  const closeNotifPanel = () => {
    notifPanelOpen = false;
    const panel = document.getElementById(NOTIF_PANEL_ID);
    const bd = document.getElementById('fear-notif-backdrop');
    if (panel) panel.classList.remove('open');
    if (bd) bd.classList.remove('open');
  };

  const openNotifPanel = () => {
    ensureNotifStyles();
    let bd = document.getElementById('fear-notif-backdrop');
    if (!bd) {
      bd = document.createElement('div');
      bd.id = 'fear-notif-backdrop';
      bd.addEventListener('click', closeNotifPanel);
      document.body.appendChild(bd);
    }
    let panel = document.getElementById(NOTIF_PANEL_ID);
    if (!panel) {
      panel = document.createElement('aside');
      panel.id = NOTIF_PANEL_ID;
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Уведомления');
      panel.innerHTML = `
        <div class="fear-notif-head">
          <div>
            <h2 class="fear-notif-title">Уведомления</h2>
            <p class="fear-notif-sub"></p>
          </div>
          <div class="fear-notif-head-actions">
            <button type="button" data-n-read>Прочитать всё</button>
            <button type="button" data-n-clear>Очистить</button>
            <button type="button" class="fear-notif-close" data-n-close aria-label="Закрыть"></button>
          </div>
        </div>
        <div class="fear-notif-body"></div>
      `;
      const nClose = panel.querySelector('[data-n-close]');
      if (nClose) setBtnIcon(nClose, 'close', { size: 15 });
      nClose.addEventListener('click', closeNotifPanel);
      panel.querySelector('[data-n-read]').addEventListener('click', () => {
        loadNotifications().forEach((n) => { if (n) n.read = true; });
        persistNotifications(true);
        renderNotifPanelBody();
        updateNotifBadge();
      });
      panel.querySelector('[data-n-clear]').addEventListener('click', () => {
        notifCache = [];
        persistNotifications(true);
        renderNotifPanelBody();
        updateNotifBadge();
      });
      document.body.appendChild(panel);
    }
    notifPanelOpen = true;
    renderNotifPanelBody();
    requestAnimationFrame(() => {
      panel.classList.add('open');
      bd.classList.add('open');
    });
  };

  const toggleNotifPanel = () => {
    if (notifPanelOpen) closeNotifPanel();
    else openNotifPanel();
  };

  /**
   * Добавить уведомление.
   * @param {{ title:string, body?:string, type?:string, href?:string, meta?:object, silent?:boolean, id?:string }} opts
   */
  const pushNotification = (opts = {}) => {
    const title = String(opts.title || '').trim();
    if (!title) return null;
    const list = loadNotifications();
    const id = opts.id || `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    // Дедуп по id
    if (list.some((x) => x && x.id === id)) return null;
    const entry = {
      id,
      title,
      body: String(opts.body || '').trim(),
      type: String(opts.type || 'info'),
      ts: Date.now(),
      read: false,
      href: opts.href || undefined,
      meta: opts.meta || undefined,
    };
    list.unshift(entry);
    notifCache = list;
    persistNotifications();
    updateNotifBadge();
    if (notifPanelOpen) renderNotifPanelBody();
    if (!opts.silent) {
      try { playNotifSound(); } catch (_) {}
      // Системное уведомление ОС — видно даже при свёрнутой вкладке/браузере
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({
            type: 'FEAR_SYSTEM_NOTIF',
            title: entry.title,
            body: entry.body || '',
          }, () => void chrome.runtime.lastError);
        }
      } catch (_) {}
    }
    return entry;
  };

  // Публичный API для будущих событий и отладки
  try {
    window.__fearNotifications = {
      push: pushNotification,
      open: openNotifPanel,
      close: closeNotifPanel,
      toggle: toggleNotifPanel,
      list: () => loadNotifications().slice(),
      unread: unreadNotifCount,
    };
  } catch (_) {}

  // Инициализация бейджа (лёгкая)
  const initNotifUi = () => {
    try {
      ensureNotifStyles();
      loadNotifications();
      updateNotifBadge();
    } catch (_) {}
  };
  if (document.body) initNotifUi();
  else document.addEventListener('DOMContentLoaded', initNotifUi, { once: true });

  // ============================================================
  // Мониторинг: разбан/размут МОИХ наказаний + массовые баны
  // SteamID админа зафиксирован пользователем для надёжности.
  // ============================================================
  const NOTIF_WATCH_KEY = 'fearNotifWatch.v3';
  // Интервал поднят со 120с до 180с — для уведомлений о снятии бана/мута
  // разница в 60 секунд незаметна пользователю, а нагрузка на API за час
  // падает почти на треть (меньше шансов словить 429 у всех остальных
  // фич, которые делят с поллингом один rate limit).
  const NOTIF_POLL_MS = 180 * 1000;
  const MASS_BAN_WINDOW_MS = 2 * 60 * 1000; // 2 минуты
  const MASS_BAN_THRESHOLD = 5; // ≥5 банов
  const WATCH_ACTIVE_MAX = 250;
  // SteamID владельца расширения. Настраивается в popup (хранится в
  // chrome.storage.local под ключом OWN_STEAM_ID_STORAGE_KEY); значение
  // ниже — запасной вариант по умолчанию, если в popup ничего не задано.
  const FORCED_MY_STEAM_ID = '76561199842060317';
  const OWN_STEAM_ID_STORAGE_KEY = 'fearOwnSteamId';
  const MY_STEAM_CACHE_KEY = 'fearMySteamId';
  // Ловить снятия даже если не успели увидеть «активен» (окно по created)
  const RECENT_UNPUNISH_CATCH_MS = 3 * 60 * 60 * 1000;

  const loadNotifWatch = () => {
    try {
      const raw = localStorage.getItem(NOTIF_WATCH_KEY);
      const data = raw ? JSON.parse(raw) : null;
      if (data && typeof data === 'object') {
        return {
          myActive: data.myActive && typeof data.myActive === 'object' ? data.myActive : {},
          notifiedUnpunish: data.notifiedUnpunish && typeof data.notifiedUnpunish === 'object' ? data.notifiedUnpunish : {},
          massBanData: data.massBanData && typeof data.massBanData === 'object' ? data.massBanData : {},
          seededUnpunish: !!data.seededUnpunish,
        };
      }
    } catch (_) {}
    return { myActive: {}, notifiedUnpunish: {}, massBanData: {}, seededUnpunish: false };
  };

  let notifWatch = loadNotifWatch();
  let notifWatchSaveTimer = 0;
  let cachedMySteamId = FORCED_MY_STEAM_ID;

  const applyOwnSteamId = (sid) => {
    const clean = String(sid || '').trim();
    cachedMySteamId = /^7656119\d{10}$/.test(clean) ? clean : FORCED_MY_STEAM_ID;
    try { localStorage.setItem(MY_STEAM_CACHE_KEY, cachedMySteamId); } catch (_) {}
  };

  // Подхватываем значение, заданное в popup; если ничего не настроено —
  // остаёмся на запасном FORCED_MY_STEAM_ID.
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get([OWN_STEAM_ID_STORAGE_KEY], (data) => {
        if (chrome.runtime.lastError) return;
        applyOwnSteamId(data && data[OWN_STEAM_ID_STORAGE_KEY]);
      });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[OWN_STEAM_ID_STORAGE_KEY]) return;
        applyOwnSteamId(changes[OWN_STEAM_ID_STORAGE_KEY].newValue);
      });
    } else {
      applyOwnSteamId(null);
    }
  } catch (_) {
    applyOwnSteamId(null);
  }

  const saveNotifWatch = (immediate = false) => {
    const write = () => {
      try {
        const activeIds = Object.keys(notifWatch.myActive);
        if (activeIds.length > WATCH_ACTIVE_MAX) {
          const sorted = activeIds
            .map((id) => ({ id, ts: (notifWatch.myActive[id] && notifWatch.myActive[id].ts) || 0 }))
            .sort((a, b) => b.ts - a.ts)
            .slice(0, WATCH_ACTIVE_MAX);
          const next = {};
          sorted.forEach((x) => { next[x.id] = notifWatch.myActive[x.id]; });
          notifWatch.myActive = next;
        }
        const nu = Object.keys(notifWatch.notifiedUnpunish);
        if (nu.length > 500) {
          const keep = nu.slice(-350);
          const nextNu = {};
          keep.forEach((id) => { nextNu[id] = notifWatch.notifiedUnpunish[id]; });
          notifWatch.notifiedUnpunish = nextNu;
        }
        localStorage.setItem(NOTIF_WATCH_KEY, JSON.stringify(notifWatch));
      } catch (_) {}
    };
    if (immediate) {
      if (notifWatchSaveTimer) clearTimeout(notifWatchSaveTimer);
      notifWatchSaveTimer = 0;
      write();
      return;
    }
    if (notifWatchSaveTimer) return;
    notifWatchSaveTimer = setTimeout(() => {
      notifWatchSaveTimer = 0;
      write();
    }, 300);
  };

  const resolveMySteamId = () => {
    // Значение из chrome.storage (задаётся в popup), с запасным
    // вариантом по умолчанию, если пользователь ничего не настроил.
    return cachedMySteamId || FORCED_MY_STEAM_ID;
  };

  const trackIssuedPunishment = (info = {}) => {
    const id = info.id != null ? String(info.id) : '';
    if (!id) {
      const sid = String(info.steamid || '');
      if (!sid) return;
      notifWatch.myActive[`pending:${sid}:${Date.now()}`] = {
        id: `pending:${sid}`,
        steamid: sid,
        name: info.name || '',
        reason: info.reason || '',
        kind: info.kind || 'ban',
        ts: Date.now(),
        pending: true,
      };
      saveNotifWatch(true);
      return;
    }
    notifWatch.myActive[id] = {
      id,
      steamid: String(info.steamid || ''),
      name: info.name || '',
      reason: info.reason || '',
      kind: info.kind || 'ban',
      ts: Date.now(),
    };
    // снять pending по этому игроку
    Object.keys(notifWatch.myActive).forEach((k) => {
      const w = notifWatch.myActive[k];
      if (w && w.pending && String(w.steamid) === String(info.steamid || '')) {
        delete notifWatch.myActive[k];
      }
    });
    saveNotifWatch(true);
  };

  const fetchPunishmentsQuery = async (query, type, page = 1) => {
    const q = encodeURIComponent(query == null ? '' : String(query));
    const url = `${CONFIG.API_BASE}?q=${q}&page=${page}&limit=50&type=${type}`;
    try {
      if (HAS_BACKGROUND && typeof fetchViaBackground === 'function') {
        const data = await fetchViaBackground(url, {
          useCache: false,
          cacheType: 'notif-poll',
          noCache: true,
          retries: 1,
        });
        return Array.isArray(data?.punishments) ? data.punishments
          : Array.isArray(data?.items) ? data.items
            : Array.isArray(data) ? data : [];
      }
      const resp = await fetch(url, {
        credentials: 'include',
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
        cache: 'no-store',
      });
      if (!resp.ok) return [];
      const data = await resp.json();
      return Array.isArray(data?.punishments) ? data.punishments
        : Array.isArray(data?.items) ? data.items
          : Array.isArray(data) ? data : [];
    } catch (_) {
      return [];
    }
  };

  const isPunishmentActive = (p) => {
    if (!p) return false;
    // Явные поля ручного снятия
    if (p.unpunish_admin || p.unpunish_admin_steamid || p.unban_admin || p.removed_by) return false;
    if (p.unpunished === true || p.removed === true || p.active === false) return false;
    // Истёк срок (expires в прошлом) — неактивен
    if (p.expires != null) {
      const n = Number(p.expires);
      if (Number.isFinite(n) && n > 0) {
        const ms = n > 1e12 ? n : n * 1000;
        // expires === 0 часто значит permanent — не трогаем
        if (n !== 0 && ms > 0 && ms < Date.now()) return false;
      }
    }
    const st = p.status;
    if (st == null && p.unpunish_admin == null) return true;
    // Числовые: 1 = активен (как в истории расширения)
    if (st === 1 || st === '1') return true;
    if (st === 2 || st === '2' || st === 0 || st === '0') return false;
    if (st === true) return true;
    if (st === false) return false;
    const s = String(st).toLowerCase();
    if (/разбан|размут|снят|unban|unmute|inactive|expired|removed/.test(s)) return false;
    if (/актив|active|banned|muted|забан|замут|permanent/.test(s)) return true;
    return Number(st) === 1;
  };

  // Только ручное снятие админом (не истечение срока)
  const wasManuallyUnpunished = (p) => {
    if (!p) return false;
    const sid = p.unpunish_admin_steamid || p.unban_admin_steamid || p.removed_by_steamid;
    if (sid != null && String(sid).trim() && String(sid) !== '0') return true;
    const who = p.unpunish_admin || p.unban_admin || p.removed_by || p.unpunish_admin_name;
    if (who == null) return false;
    const s = String(who).trim();
    if (!s) return false;
    if (/^(неизвестно|unknown|system|система|-|—)$/i.test(s)) return false;
    return true;
  };

  const kindFromPunish = (p, fallback = 'ban') => {
    if (!p) return fallback;
    const t = p.punish_type != null ? Number(p.punish_type)
      : (p.type != null ? Number(p.type) : NaN);
    if (t === 0) return 'ban';
    if (t === 1 || t === 2) return 'mute';
    return fallback;
  };

  const isIssuedByMe = (p, mySteamId) => {
    if (!p || !mySteamId) return false;
    const me = String(mySteamId);
    if (p.admin_steamid != null && String(p.admin_steamid) === me) return true;
    // Иногда admin_steamid = "0" / null, но admin = ник — слабый fallback не используем
    return false;
  };

  const pickSteamId = (...candidates) => {
    for (const c of candidates) {
      const s = String(c == null ? '' : c).trim();
      if (/^7656119\d{10}$/.test(s)) return s;
    }
    return '';
  };

  const notifyUnpunish = (id, watched, live) => {
    if (notifWatch.notifiedUnpunish[id]) return;
    // Истечение срока / нет кто снял → тихо убрать из watch, без уведомления
    if (live && !wasManuallyUnpunished(live)) {
      notifWatch.notifiedUnpunish[id] = Date.now();
      delete notifWatch.myActive[id];
      saveNotifWatch();
      return;
    }
    const kind = (watched && watched.kind) || kindFromPunish(live, 'ban');
    const kindLabel = kind === 'ban' ? 'бан' : 'мут';
    const who = (watched && watched.name)
      || (live && (live.name || live.player_name || live.player || live.nickname))
      || (watched && watched.steamid)
      || 'игрок';
    const reason = (watched && watched.reason)
      || (live && (live.reason || live.ban_reason || live.comment))
      || '';
    const by = (live && (live.unpunish_admin || live.unban_admin || live.removed_by || live.unpunish_admin_name))
      || '';
    if (!by) {
      notifWatch.notifiedUnpunish[id] = Date.now();
      delete notifWatch.myActive[id];
      saveNotifWatch();
      return;
    }
    const playerSid = pickSteamId(
      watched && watched.steamid,
      live && live.steamid,
      live && live.steam_id,
      live && live.player_steamid,
      live && live.userid
    );
    let bySid = pickSteamId(
      live && live.unpunish_admin_steamid,
      live && live.unban_admin_steamid,
      live && live.removed_by_steamid
    );
    if (!bySid && live && live.admin_steamid && by && live.admin
      && String(by).toLowerCase() === String(live.admin).toLowerCase()) {
      bySid = pickSteamId(live.admin_steamid);
    }
    if (!bySid && by && String(by).toLowerCase() === 'sayonara') {
      bySid = resolveMySteamId();
    }
    let issuedAt = null;
    if (live && (live.created || live.created_at || live.date)) {
      const raw = live.created || live.created_at || live.date;
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) issuedAt = n > 1e12 ? n : n * 1000;
    } else if (watched && watched.ts) {
      issuedAt = Number(watched.ts);
    }
    let unpunishedAt = Date.now();
    if (live) {
      const u = live.unpunished || live.unpunish_date || live.unbanned_at || live.removed_at || live.unpunish_time;
      if (u) {
        const n = Number(u);
        if (Number.isFinite(n) && n > 0) unpunishedAt = n > 1e12 ? n : n * 1000;
      }
    }
    pushNotification({
      id: `unpunish-${id}`,
      title: `Снят ${kindLabel}: ${who}`,
      body: `${by} снял ${kindLabel}${reason ? ` («${reason}»)` : ''}`,
      type: kind === 'ban' ? 'ban' : 'mute',
      href: playerSid ? `https://fearproject.ru/profile/${playerSid}` : undefined,
      meta: {
        punishmentId: id,
        player_name: who,
        player_steamid: playerSid || undefined,
        steamid: playerSid || undefined,
        unpunish_admin: by,
        unpunish_admin_name: by,
        unpunish_admin_steamid: bySid || resolveMySteamId(),
        reason: reason || undefined,
        issued_at: issuedAt || undefined,
        unpunished_at: unpunishedAt || undefined,
      },
    });
    notifWatch.notifiedUnpunish[id] = Date.now();
    delete notifWatch.myActive[id];
  };

  const processMyUnpunishes = (items, mySteamId) => {
    if (!mySteamId || !items || !items.length) return;
    const me = String(mySteamId);
    const mine = items.filter((p) => isIssuedByMe(p, me));
    const now = Date.now();

    // pending → id
    Object.keys(notifWatch.myActive).forEach((k) => {
      const w = notifWatch.myActive[k];
      if (!w || !w.pending) return;
      const found = mine.find(
        (p) => p.id != null && String(p.steamid) === String(w.steamid) && isPunishmentActive(p)
      );
      if (found) {
        delete notifWatch.myActive[k];
        notifWatch.myActive[String(found.id)] = {
          id: String(found.id),
          steamid: String(found.steamid || w.steamid),
          name: found.name || w.name || '',
          reason: found.reason || w.reason || '',
          kind: kindFromPunish(found, w.kind),
          ts: w.ts || Date.now(),
        };
      }
    });

    // Первый seed: активные → watch, старые снятые → notified (без спама)
    if (!notifWatch.seededUnpunish) {
      mine.forEach((p) => {
        if (p.id == null) return;
        const id = String(p.id);
        if (isPunishmentActive(p)) {
          notifWatch.myActive[id] = {
            id,
            steamid: String(p.steamid || ''),
            name: p.name || '',
            reason: p.reason || '',
            kind: kindFromPunish(p),
            ts: p.created ? Number(p.created) * 1000 : now,
          };
        } else {
          notifWatch.notifiedUnpunish[id] = 1;
        }
      });
      notifWatch.seededUnpunish = true;
      saveNotifWatch(true);
      return;
    }

    const byId = new Map();
    mine.forEach((p) => {
      if (p && p.id != null) byId.set(String(p.id), p);
    });

    // 1) Активные — в watch
    mine.forEach((p) => {
      if (p.id == null) return;
      const id = String(p.id);
      if (isPunishmentActive(p)) {
        if (!notifWatch.myActive[id]) {
          notifWatch.myActive[id] = {
            id,
            steamid: String(p.steamid || ''),
            name: p.name || '',
            reason: p.reason || '',
            kind: kindFromPunish(p),
            ts: p.created ? Number(p.created) * 1000 : now,
          };
        } else {
          const w = notifWatch.myActive[id];
          if (p.name) w.name = p.name;
          if (p.reason) w.reason = p.reason;
        }
        return;
      }

      // 2) Неактивные
      if (notifWatch.notifiedUnpunish[id]) return;

      // Истечение срока — без уведомления
      if (!wasManuallyUnpunished(p)) {
        if (notifWatch.myActive[id]) delete notifWatch.myActive[id];
        notifWatch.notifiedUnpunish[id] = now;
        return;
      }

      // 2a) Были в watch → ручное снятие
      if (notifWatch.myActive[id]) {
        notifyUnpunish(id, notifWatch.myActive[id], p);
        return;
      }

      // 2b) Не успели увидеть активным, но кто-то снял недавно
      const createdMs = p.created ? Number(p.created) * 1000 : 0;
      if (createdMs && (now - createdMs) < RECENT_UNPUNISH_CATCH_MS) {
        notifyUnpunish(id, {
          id,
          steamid: String(p.steamid || ''),
          name: p.name || '',
          reason: p.reason || '',
          kind: kindFromPunish(p),
        }, p);
      }
    });

    // 3) Watch-записи, которых нет в текущей выдаче — проверять нечем, оставляем
    //    (если уедут со страницы 1, поймаем через q=player при следующем шаге)

    saveNotifWatch();
  };

  // Точечная проверка watch-листа по steamid игрока (если id пропал из общей ленты)
  const verifyWatchedByPlayer = async (mySteamId) => {
    const watched = Object.values(notifWatch.myActive).filter((w) => w && !w.pending && w.steamid);
    if (!watched.length) return;
    // Не больше 3 запросов за poll (и так вызывается лишь раз в два цикла)
    const batch = watched.slice(0, 3);
    for (const w of batch) {
      if (notifWatch.notifiedUnpunish[w.id]) continue;
      try {
        const kindType = w.kind === 'mute' ? 2 : 1;
        const list = await fetchPunishmentsQuery(w.steamid, kindType, 1);
        const live = list.find((p) => p && String(p.id) === String(w.id));
        if (!live) continue;
        if (!isIssuedByMe(live, mySteamId)) continue;
        if (isPunishmentActive(live)) continue;
        // Только ручное снятие; истечение — тихо
        if (!wasManuallyUnpunished(live)) {
          delete notifWatch.myActive[w.id];
          notifWatch.notifiedUnpunish[w.id] = Date.now();
          continue;
        }
        notifyUnpunish(String(w.id), w, live);
      } catch (_) {}
    }
    saveNotifWatch();
  };

  const processMassBans = (bans) => {
    if (!Array.isArray(bans) || !bans.length) return;
    const now = Date.now();
    const byAdmin = new Map();

    bans.forEach((p) => {
      if (!p) return;

      const reason = String(p.reason || '').trim();
      const adminName = String(p.admin || p.admin_name || '').trim();
      const adminSidRaw = p.admin_steamid != null ? String(p.admin_steamid).trim() : '';

      // Игнор: Mangos + Haron Anti-Cheat
      if (/^mangos$/i.test(adminName) && /haron\s*anti-?cheat/i.test(reason)) {
        return;
      }

      // Окно 2 минуты по created (unix sec или ms)
      let createdMs = 0;
      if (p.created != null) {
        const n = Number(p.created);
        if (Number.isFinite(n) && n > 0) createdMs = n > 1e12 ? n : n * 1000;
      } else if (p.created_at != null) {
        const n = Number(p.created_at);
        if (Number.isFinite(n) && n > 0) createdMs = n > 1e12 ? n : n * 1000;
      }
      if (createdMs && now - createdMs > MASS_BAN_WINDOW_MS) return;
      // без даты — не берём (иначе старые схлопнутся в одну пачку)
      if (!createdMs) return;

      // Ключ: steamid, иначе ник, иначе unknown
      let key = '';
      let displayName = adminName || 'Неизвестно';
      if (/^7656119\d{10}$/.test(adminSidRaw)) {
        key = adminSidRaw;
        if (!adminName) displayName = adminSidRaw;
      } else if (adminSidRaw && adminSidRaw !== '0' && adminSidRaw !== 'null') {
        key = `sid:${adminSidRaw}`;
      } else if (adminName && !/^неизвестно$/i.test(adminName)) {
        key = `name:${adminName.toLowerCase()}`;
      } else {
        key = 'unknown';
        displayName = 'Неизвестно';
      }

      if (!byAdmin.has(key)) {
        byAdmin.set(key, {
          name: displayName,
          steamid: /^7656119\d{10}$/.test(adminSidRaw) ? adminSidRaw : '',
          count: 0,
          reasons: [],
        });
      }
      const g = byAdmin.get(key);
      g.count += 1;
      if (g.reasons.length < 3 && reason) g.reasons.push(reason);
      if (!g.steamid && /^7656119\d{10}$/.test(adminSidRaw)) g.steamid = adminSidRaw;
      if (adminName && g.name === 'Неизвестно') g.name = adminName;
    });

    byAdmin.forEach((g, key) => {
      if (g.count < MASS_BAN_THRESHOLD) return;
      const last = Number(notifWatch.massBanData[key] || 0);
      if (now - last < MASS_BAN_WINDOW_MS) return;
      notifWatch.massBanData[key] = now;

      const sid = g.steamid || '';
      pushNotification({
        id: `massban-${key}-${Math.floor(now / MASS_BAN_WINDOW_MS)}`,
        title: 'Возможный слив админки',
        body: `${g.name} выдал(а) ${g.count} банов за 2 минуты${g.reasons.length ? `. Примеры: ${g.reasons.join('; ')}` : ''}`,
        type: 'warn',
        href: sid ? `https://fearproject.ru/profile/${sid}` : 'https://fearproject.ru/bans',
        meta: {
          admin_name: g.name,
          admin_steamid: sid || undefined,
          unpunish_admin_name: g.name,
          unpunish_admin_steamid: sid || undefined,
          player_name: g.name,
          player_steamid: sid || undefined,
          count: g.count,
          reason: g.reasons[0] || undefined,
        },
      });
    });
    saveNotifWatch();
  };

  let notifPollInFlight = false;
  let notifPollTimer = 0;
  let notifPollCycle = 0;

  const runNotifPoll = async (force = false) => {
    if (notifPollInFlight) return;
    // force=true — опрос из background alarm (вкладка может быть hidden)
    if (!force && typeof document !== 'undefined' && document.hidden) return;
    // Не мешаем истории — 429 от одновременных запросов
    if (typeof historyLoadBusy !== 'undefined' && historyLoadBusy) return;
    if (typeof rateLimitUntil !== 'undefined' && Date.now() < rateLimitUntil) return;
    notifPollInFlight = true;
    try {
      const myId = resolveMySteamId();
      notifPollCycle++;

      // Глобальный список банов (для детекта массовых банов) — отдельно,
      // т.к. это единственный запрос без привязки к myId.
      const bans1 = await fetchPunishmentsQuery('', 1, 1);
      if (typeof historyLoadBusy !== 'undefined' && historyLoadBusy) return;

      // Мои баны и муты — параллельно (это один и тот же лёгкий эндпоинт
      // с разным type=, отправлять их последовательно смысла нет).
      const [myBans, myMutes] = await Promise.all([
        fetchPunishmentsQuery(myId, 1, 1),
        fetchPunishmentsQuery(myId, 2, 1),
      ]);

      const globalBans = [...(bans1 || [])];
      processMassBans(globalBans);

      const map = new Map();
      [...(myBans || []), ...(myMutes || []), ...globalBans].forEach((p) => {
        if (p && p.id != null) map.set(String(p.id), p);
      });
      processMyUnpunishes([...map.values()], myId);

      // verifyWatchedByPlayer — точечные запросы по каждому "своему"
      // активному наказанию. Запускаем раз в два цикла поллинга (не на
      // каждый), это самая "дорогая" по числу запросов часть мониторинга.
      const noRateLimit = !(typeof rateLimitUntil !== 'undefined' && Date.now() < rateLimitUntil);
      if (noRateLimit && notifPollCycle % 2 === 0) {
        await verifyWatchedByPlayer(myId);
      }
    } catch (err) {
      console.warn('[FearNotif] poll:', err);
    } finally {
      notifPollInFlight = false;
    }
  };

  const startNotifPolling = () => {
    if (window.__fearNotifPolling) return;
    window.__fearNotifPolling = true;
    // Сброс seed при смене версии watch-ключа уже через v3
    setTimeout(() => { runNotifPoll(false); }, 15000);
    notifPollTimer = setInterval(() => { runNotifPoll(false); }, NOTIF_POLL_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) setTimeout(() => { runNotifPoll(true); }, 800);
    });

    // Background alarm / клик по системному уведомлению
    if (!window.__fearNotifBgHook && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
      window.__fearNotifBgHook = true;
      chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (!message || !message.type) return;
        if (message.type === 'FEAR_NOTIF_POLL_NOW') {
          runNotifPoll(true).then(() => {
            try { sendResponse({ ok: true }); } catch (_) {}
          }).catch(() => {
            try { sendResponse({ ok: false }); } catch (_) {}
          });
          return true;
        }
        if (message.type === 'FEAR_OPEN_NOTIF_PANEL') {
          try {
            if (typeof openNotifPanel === 'function') openNotifPanel();
          } catch (_) {}
          try { sendResponse({ ok: true }); } catch (_) {}
          return false;
        }
      });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startNotifPolling, { once: true });
  } else {
    startNotifPolling();
  }

  try {
    if (window.__fearNotifications) {
      window.__fearNotifications.trackPunishment = trackIssuedPunishment;
      window.__fearNotifications.pollNow = runNotifPoll;
      window.__fearNotifications.mySteamId = resolveMySteamId;
    }
  } catch (_) {}

  // ============================================================
  // Настраиваемые хоткеи (бинды хранятся в chrome.storage.local)
  // ============================================================
  const HOTKEY_STORAGE_KEY = 'fearHotkeyBinds';

  // Описание действий: id → { label, description, defaultBind, allowInInput, run }
  // defaultBind: { alt, ctrl, shift, meta, key, code } | null
  const HOTKEY_ACTIONS = {
    openHistoryViolator: {
      label: 'История наказаний игрока',
      description: 'Открыть историю наказаний текущего профиля',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'h', code: 'KeyH' },
      allowInInput: false,
      run: () => {
        if (!getCurrentUserId()) {
          showToast('Откройте профиль игрока', 'error');
          return;
        }
        openHistoryModal('violator');
      },
    },
    openHistoryAdmin: {
      label: 'История наказаний админа',
      description: 'Наказания, выданные текущим профилем (админом)',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'a', code: 'KeyA' },
      allowInInput: false,
      run: () => {
        if (!getCurrentUserId()) {
          showToast('Откройте профиль игрока', 'error');
          return;
        }
        openHistoryModal('admin');
      },
    },
    openPunishment: {
      label: 'Форма наказания',
      description: 'Открыть общий попап выдачи бана/мута',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'p', code: 'KeyP' },
      allowInInput: false,
      run: () => {
        if (!getCurrentUserId()) {
          showToast('Откройте профиль игрока', 'error');
          return;
        }
        openPunishmentModal('ban');
      },
    },
    openTickets: {
      label: 'Тикеты',
      description: 'Перейти на страницу админ-тикетов',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 't', code: 'KeyT' },
      allowInInput: false,
      run: () => {
        window.location.href = 'https://fearproject.ru/admin/tickets';
      },
    },
    copyDiscord: {
      label: 'Копировать Discord',
      description: 'Скопировать Discord-ник текущего профиля',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'd', code: 'KeyD' },
      allowInInput: false,
      run: async () => {
        const sid = getCurrentUserId();
        if (!sid) {
          showToast('Откройте профиль игрока', 'error');
          return;
        }
        let nick = discordNickCache.has(sid) ? discordNickCache.get(sid) : null;
        if (nick == null) {
          try {
            nick = await fetchDiscordNickname(sid);
          } catch (_) {
            nick = null;
          }
        }
        if (!nick) {
          showToast('Discord не найден', 'error');
          return;
        }
        try {
          await navigator.clipboard.writeText(String(nick));
          showToast('Discord скопирован', 'success');
        } catch (_) {
          showToast('Не удалось скопировать', 'error');
        }
      },
    },
    confirmPunishment: {
      label: 'Подтвердить наказание',
      description: 'Отправить форму бана/мута (когда она открыта)',
      defaultBind: { alt: false, ctrl: true, shift: false, meta: false, key: 'Enter', code: 'Enter' },
      allowInInput: true,
      run: () => {
        const ctl = window.__fearPunishCtl;
        if (!ctl || typeof ctl.submit !== 'function') return;
        ctl.submit();
      },
    },
    setPunishTypeBan: {
      label: 'Тип: Бан',
      description: 'Выбрать тип «Бан» в форме наказания',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: '1', code: 'Digit1' },
      allowInInput: true,
      run: () => {
        const ctl = window.__fearPunishCtl;
        if (!ctl || typeof ctl.applyType !== 'function') return;
        ctl.applyType('ban');
      },
    },
    setPunishTypeMute: {
      label: 'Тип: Мут',
      description: 'Выбрать тип «Мут» в форме наказания',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: '2', code: 'Digit2' },
      allowInInput: true,
      run: () => {
        const ctl = window.__fearPunishCtl;
        if (!ctl || typeof ctl.applyType !== 'function') return;
        ctl.applyType('mute');
      },
    },
    setPunishTypeChatmute: {
      label: 'Тип: Чат-мут',
      description: 'Выбрать тип «Чат-мут» в форме наказания',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: '3', code: 'Digit3' },
      allowInInput: true,
      run: () => {
        const ctl = window.__fearPunishCtl;
        if (!ctl || typeof ctl.applyType !== 'function') return;
        ctl.applyType('chatmute');
      },
    },
    cycleTemplatePrev: {
      label: 'Шаблон причины ←',
      description: 'Предыдущий шаблон причины в форме наказания',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'ArrowUp', code: 'ArrowUp' },
      allowInInput: true,
      run: () => {
        const ctl = window.__fearPunishCtl;
        if (!ctl || typeof ctl.cycleTemplate !== 'function') return;
        ctl.cycleTemplate(-1);
      },
    },
    cycleTemplateNext: {
      label: 'Шаблон причины →',
      description: 'Следующий шаблон причины в форме наказания',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'ArrowDown', code: 'ArrowDown' },
      allowInInput: true,
      run: () => {
        const ctl = window.__fearPunishCtl;
        if (!ctl || typeof ctl.cycleTemplate !== 'function') return;
        ctl.cycleTemplate(1);
      },
    },
    closeOverlays: {
      label: 'Закрыть оверлеи',
      description: 'Закрыть модалки расширения (история, наказание, поиск, уведомления)',
      defaultBind: { alt: false, ctrl: false, shift: false, meta: false, key: 'Escape', code: 'Escape' },
      allowInInput: true,
      run: () => {
        if (typeof notifPanelOpen !== 'undefined' && notifPanelOpen && typeof closeNotifPanel === 'function') {
          closeNotifPanel();
        }
        if (typeof window.__fearSiteThemeClose === 'function') window.__fearSiteThemeClose();
        const ctl = window.__fearPunishCtl;
        if (ctl && typeof ctl.close === 'function') {
          ctl.close();
        }
        const hist = document.getElementById(CONFIG.OVERLAY_ID);
        if (hist) {
          const closeBtn = hist.querySelector('.fear-history-close, [data-fear-close], .fear-close');
          if (closeBtn) closeBtn.click();
          else hist.remove();
        }
        const searchOverlay = document.getElementById('fear-player-search-overlay');
        if (searchOverlay) searchOverlay.remove();
        const ticketOverlay = document.getElementById('fear-ticket-overlay');
        if (ticketOverlay) ticketOverlay.remove();
      },
    },
    copySteamId: {
      label: 'Копировать SteamID',
      description: 'Скопировать SteamID64 текущего профиля',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'c', code: 'KeyC' },
      allowInInput: false,
      run: async () => {
        const sid = getCurrentUserId();
        if (!sid) {
          showToast('Откройте профиль игрока', 'error');
          return;
        }
        try {
          await navigator.clipboard.writeText(String(sid));
          showToast('SteamID скопирован', 'success');
        } catch (_) {
          showToast('Не удалось скопировать', 'error');
        }
      },
    },
    copyProfileLink: {
      label: 'Копировать ссылку профиля',
      description: 'Скопировать URL профиля текущего игрока',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'l', code: 'KeyL' },
      allowInInput: false,
      run: async () => {
        const sid = getCurrentUserId();
        if (!sid) {
          showToast('Откройте профиль игрока', 'error');
          return;
        }
        const url = `https://fearproject.ru/profile/${sid}`;
        try {
          await navigator.clipboard.writeText(url);
          showToast('Ссылка скопирована', 'success');
        } catch (_) {
          showToast('Не удалось скопировать', 'error');
        }
      },
    },
    copyFullInfo: {
      label: 'Копировать полную информацию',
      description: 'SteamID + Discord + ник в буфер обмена',
      defaultBind: { alt: false, ctrl: true, shift: true, meta: false, key: 'c', code: 'KeyC' },
      allowInInput: false,
      run: async () => {
        const sid = getCurrentUserId();
        if (!sid) {
          showToast('Откройте профиль игрока', 'error');
          return;
        }
        let name = '';
        try {
          const anchor = typeof findNameAnchor === 'function' ? findNameAnchor() : null;
          if (anchor) name = (anchor.textContent || '').trim();
        } catch (_) {}
        let nick = discordNickCache.has(sid) ? discordNickCache.get(sid) : null;
        if (nick == null) {
          try {
            nick = await fetchDiscordNickname(sid);
          } catch (_) {
            nick = null;
          }
        }
        const lines = [];
        if (name) lines.push(`Ник: ${name}`);
        lines.push(`SteamID: ${sid}`);
        if (nick) lines.push(`Discord: ${nick}`);
        lines.push(`Профиль: https://fearproject.ru/profile/${sid}`);
        try {
          await navigator.clipboard.writeText(lines.join('\n'));
          showToast('Информация скопирована', 'success');
        } catch (_) {
          showToast('Не удалось скопировать', 'error');
        }
      },
    },
    openPlayerSearch: {
      label: 'Поиск игрока',
      description: 'Открыть быстрый поиск игроков',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'f', code: 'KeyF' },
      allowInInput: false,
      run: () => {
        if (typeof openPlayerSearchModal === 'function') openPlayerSearchModal();
      },
    },
    toggleNotifications: {
      label: 'Панель уведомлений',
      description: 'Открыть/закрыть панель уведомлений расширения',
      defaultBind: { alt: false, ctrl: false, shift: false, meta: false, key: 'Insert', code: 'Insert' },
      allowInInput: true,
      run: () => {
        if (typeof toggleNotifPanel === 'function') toggleNotifPanel();
      },
    },
    toggleSupportChat: {
      label: 'Чат поддержки',
      description: 'Открыть/закрыть чат поддержки (бинд без кнопки на странице)',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 's', code: 'KeyS' },
      allowInInput: true,
      run: () => {
        if (typeof window.__fearChatToggle === 'function') window.__fearChatToggle();
      },
    },
    openSiteTheme: {
      label: 'Кастомизация сайта',
      description: 'Открыть/закрыть меню кастомизации внешнего вида сайта (темы, цвета, фон)',
      defaultBind: { alt: true, ctrl: false, shift: false, meta: false, key: 'y', code: 'KeyY' },
      allowInInput: true,
      run: () => {
        if (typeof window.__fearSiteThemeToggle === 'function') window.__fearSiteThemeToggle();
      },
    },
  };

  const getDefaultBinds = () => {
    const out = {};
    Object.keys(HOTKEY_ACTIONS).forEach((id) => {
      const d = HOTKEY_ACTIONS[id].defaultBind;
      out[id] = d ? { ...d } : null;
    });
    return out;
  };

  let hotkeyBinds = getDefaultBinds();

  const keyToCode = (key) => {
    if (!key) return '';
    if (key.length === 1) {
      const ch = key.toUpperCase();
      if (ch >= 'A' && ch <= 'Z') return 'Key' + ch;
      if (ch >= '0' && ch <= '9') return 'Digit' + ch;
    }
    const map = {
      Enter: 'Enter',
      Escape: 'Escape',
      Insert: 'Insert',
      ArrowUp: 'ArrowUp',
      ArrowDown: 'ArrowDown',
      ArrowLeft: 'ArrowLeft',
      ArrowRight: 'ArrowRight',
      ' ': 'Space',
      Space: 'Space',
    };
    return map[key] || '';
  };

  const normalizeBind = (b) => {
    if (!b || typeof b !== 'object') return null;
    const key = String(b.key || '').length === 1 ? String(b.key).toLowerCase() : String(b.key || '');
    const code = b.code ? String(b.code) : keyToCode(key);
    return {
      alt: !!b.alt,
      ctrl: !!b.ctrl,
      shift: !!b.shift,
      meta: !!b.meta,
      key,
      code,
    };
  };

  const loadHotkeyBinds = () => {
    if (!HAS_STORAGE) {
      hotkeyBinds = getDefaultBinds();
      return Promise.resolve(hotkeyBinds);
    }
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([HOTKEY_STORAGE_KEY], (data) => {
          const stored = data && data[HOTKEY_STORAGE_KEY];
          const defaults = getDefaultBinds();
          if (stored && typeof stored === 'object') {
            Object.keys(defaults).forEach((id) => {
              if (Object.prototype.hasOwnProperty.call(stored, id)) {
                defaults[id] = normalizeBind(stored[id]);
              }
            });
          }
          hotkeyBinds = defaults;
          resolve(hotkeyBinds);
        });
      } catch (_) {
        hotkeyBinds = getDefaultBinds();
        resolve(hotkeyBinds);
      }
    });
  };

  const eventMatchesBind = (e, bind) => {
    if (!bind) return false;
    if (!!e.altKey !== !!bind.alt) return false;
    if (!!e.ctrlKey !== !!bind.ctrl) return false;
    if (!!e.shiftKey !== !!bind.shift) return false;
    if (!!e.metaKey !== !!bind.meta) return false;

    // Предпочитаем e.code (физическая клавиша) — иначе на RU-раскладке
    // Alt+H даёт e.key === 'р', а не 'h', и бинды «молчат».
    if (bind.code) {
      if (e.code === bind.code) return true;
      // Fallback: старые сохранённые бинды без code / рассинхрон code
      const ek = e.key || '';
      const bk = bind.key || '';
      if (!bk) return false;
      if (bk.length === 1) return ek.toLowerCase() === bk.toLowerCase();
      return ek === bk;
    }

    const ek = e.key || '';
    const bk = bind.key || '';
    if (!bk) return false;
    if (bk.length === 1) return ek.toLowerCase() === bk.toLowerCase();
    return ek === bk;
  };

  const isTypingTarget = (el) => {
    if (!el) return false;
    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return false;
  };

  // Обёртка над существующим fetch Discord
  const fetchDiscordNickname = async (userId) => {
    if (discordNickCache.has(userId)) {
      const c = discordNickCache.get(userId);
      if (c) return c;
    }
    if (typeof fetchDiscordNickFast === 'function') {
      try {
        const nick = await fetchDiscordNickFast(userId);
        if (nick) return nick;
      } catch (_) {}
    }
    if (typeof fetchDiscordNick === 'function') {
      try {
        const nick = await fetchDiscordNick(userId);
        if (nick) return nick;
      } catch (_) {}
    }
    return discordNickCache.has(userId) ? discordNickCache.get(userId) : null;
  };

  if (!window.__fearHotkeysInited) {
    window.__fearHotkeysInited = true;

    // Слушатель сразу на defaults — не ждём storage (бинды работают с первого кадра)
    document.addEventListener('keydown', (e) => {
      // Игнор повторов удержания (кроме стрелок в форме)
      if (e.repeat && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;

      const typing = isTypingTarget(e.target);
      const actionIds = Object.keys(HOTKEY_ACTIONS);

      for (let i = 0; i < actionIds.length; i++) {
        const id = actionIds[i];
        const action = HOTKEY_ACTIONS[id];
        const bind = hotkeyBinds[id];
        if (!bind) continue;
        if (!eventMatchesBind(e, bind)) continue;
        if (typing && !action.allowInInput) continue;

        // Контекстные действия формы — только когда форма открыта
        if (
          id === 'confirmPunishment' ||
          id === 'setPunishTypeBan' ||
          id === 'setPunishTypeMute' ||
          id === 'setPunishTypeChatmute' ||
          id === 'cycleTemplatePrev' ||
          id === 'cycleTemplateNext'
        ) {
          const ctl = window.__fearPunishCtl;
          if (!ctl || (typeof ctl.isOpen === 'function' && !ctl.isOpen())) continue;
        }

        e.preventDefault();
        e.stopPropagation();
        try {
          const result = action.run();
          if (result && typeof result.then === 'function') {
            result.catch((err) => console.warn('[FearHotkeys]', id, err));
          }
        } catch (err) {
          console.warn('[FearHotkeys]', id, err);
        }
        return;
      }
    }, true);

    // Подтянуть сохранённые бинды из popup (async)
    loadHotkeyBinds().catch(() => {});

    // Подхват изменений биндов из popup
    if (HAS_STORAGE && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[HOTKEY_STORAGE_KEY]) return;
        const next = changes[HOTKEY_STORAGE_KEY].newValue;
        const defaults = getDefaultBinds();
        if (next && typeof next === 'object') {
          Object.keys(defaults).forEach((id) => {
            if (Object.prototype.hasOwnProperty.call(next, id)) {
              defaults[id] = normalizeBind(next[id]);
            }
          });
        }
        hotkeyBinds = defaults;
      });
    }
  }

  // Лёгкий вызов без try в hot-path где не нужно
  const runSoon = (fn) => {
    try { fn(); } catch (_) {}
  };

  const markKdStatCard = () => {
    const stats = document.querySelector('.profile-stats');
    if (!stats) return;
    stats.querySelectorAll('.profile-stat').forEach((card) => {
      const label = card.querySelector('.profile-stat-label');
      const isKd = label && label.textContent.replace(/\s+/g, ' ').trim() === 'У/С';
      card.classList.toggle('fear-kd-stat', !!isKd);
      if (!isKd) return;
      // Помечаем иконку ранга — только классы, DOM React не трогаем.
      const val = card.querySelector('.profile-stat-value');
      if (!val) return;
      val.querySelectorAll('.fear-kd-icon').forEach((el) => el.classList.remove('fear-kd-icon'));
      card.classList.remove('fear-kd-nested');
      const bars = val.querySelector('.profile-kd-bars, [class*="kd-bars"]');
      if (bars) {
        bars.classList.add('fear-kd-icon');
        if (bars.parentElement && bars.parentElement !== val) {
          // Разметка вида value > .profile-kd > (bars + число)
          bars.parentElement.classList.add('fear-kd-wrap');
          card.classList.add('fear-kd-nested');
        }
        return;
      }
      Array.from(val.children).forEach((el) => {
        const hasDigits = /\d/.test(el.textContent || '');
        el.classList.toggle('fear-kd-icon', !hasDigits);
      });
    });
  };

  // ---------- Профиль: вкладка «Поиск игроков» в общем стиле + отступы контента ----------
  const isBlankColor = (c) => !c || c === 'transparent' || /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0(?:\.0+)?\s*\)/.test(c);

  // Самый внешний элемент, чей текст целиком равен заданному (сама «плитка» вкладки, а не span внутри)
  const findOutermostByText = (root, text) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if ((node.nodeValue || '').replace(/\s+/g, ' ').trim() !== text) continue;
      let el = node.parentElement;
      while (el && el !== root && el.parentElement && el.parentElement !== root &&
             (el.parentElement.textContent || '').replace(/\s+/g, ' ').trim() === text) {
        el = el.parentElement;
      }
      return el;
    }
    return null;
  };

  const getProfileTabsRoot = () =>
    document.querySelector('.profile-tabs') || document.querySelector('[class*="profile-tabs"]');

  const markSearchTabQuiet = () => {
    const tabsRoot = getProfileTabsRoot();
    if (!tabsRoot) return;
    const prev = tabsRoot.querySelector('.fear-tab-quiet');
    if (prev && prev.isConnected) return;

    const tab = findOutermostByText(tabsRoot, 'Поиск игроков');
    if (!tab || tab.id === PLAYER_SEARCH_BTN_ID) return;
    // Эталон — неактивная соседняя вкладка (Хранилище / Бонусы)
    const ref = findOutermostByText(tabsRoot, 'Хранилище') || findOutermostByText(tabsRoot, 'Бонусы');
    if (!ref || ref === tab || ref.contains(tab) || tab.contains(ref)) return;

    const cs = getComputedStyle(ref);
    const st = tab.style;
    st.setProperty('--fear-q-color', cs.color);
    st.setProperty('--fear-q-bg', cs.backgroundColor);
    st.setProperty('--fear-q-bgimg', cs.backgroundImage);
    st.setProperty('--fear-q-shadow', cs.boxShadow);
    st.setProperty('--fear-q-border', cs.borderTopColor);
    st.setProperty('--fear-q-fw', cs.fontWeight);
    st.setProperty('--fear-q-opacity', cs.opacity);
    tab.classList.add('fear-tab-quiet');
  };

  // Контент вкладок профиля: если у рамки/заголовка/карточки содержимое прилеплено к левому краю — добавляем внутренний отступ
  const INSET_SKIP_TAGS = new Set(['INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'SVG', 'IMG', 'CANVAS', 'VIDEO', 'STYLE', 'SCRIPT', 'PATH']);
  const getProfileContentScope = () => {
    const tabsRoot = getProfileTabsRoot();
    if (tabsRoot) {
      let node = tabsRoot;
      while (node && !node.nextElementSibling) node = node.parentElement;
      if (node && node.nextElementSibling) return node.nextElementSibling;
    }
    return document.querySelector('.profile-content');
  };

  const applyProfileInsets = () => {
    const scope = getProfileContentScope();
    if (!scope) return;
    const INSET_GAP = 10;
    let budget = 500;
    const visit = (el, depth) => {
      if (budget-- <= 0 || depth > 7) return;
      if (!(el instanceof HTMLElement) || INSET_SKIP_TAGS.has(el.tagName.toUpperCase())) return;
      if (el.id && el.id.startsWith('fear-')) return;

      if (!el.classList.contains('fear-inset')) {
        const rect = el.getBoundingClientRect();
        if (rect.width >= 120 && rect.height >= 20) {
          const cs = getComputedStyle(el);
          const hasBox =
            parseFloat(cs.borderLeftWidth) > 0 || parseFloat(cs.borderTopWidth) > 0 ||
            !isBlankColor(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== 'none');
          if (hasBox && cs.display !== 'inline') {
            let minLeft = Infinity;
            let fullBleedMedia = false;
            el.childNodes.forEach((n) => {
              if (n.nodeType === 3) {
                if (!(n.nodeValue || '').trim()) return;
                const r = document.createRange();
                r.selectNodeContents(n);
                const b = r.getBoundingClientRect();
                if (b.width > 0) minLeft = Math.min(minLeft, b.left);
              } else if (n.nodeType === 1) {
                const b = n.getBoundingClientRect();
                if (b.width <= 0 || b.height <= 0) return;
                if (/^(IMG|CANVAS|VIDEO|SVG)$/i.test(n.tagName) && b.width >= rect.width - 4) fullBleedMedia = true;
                minLeft = Math.min(minLeft, b.left);
              }
            });
            if (!fullBleedMedia && isFinite(minLeft) && (minLeft - rect.left) < INSET_GAP) {
              el.classList.add('fear-inset');
            }
          }
        }
      }
      for (let i = 0; i < el.children.length; i++) visit(el.children[i], depth + 1);
    };
    for (let i = 0; i < scope.children.length; i++) visit(scope.children[i], 0);
    // сам scope тоже может быть рамкой
    if (!scope.classList.contains('fear-inset')) {
      const r = scope.getBoundingClientRect();
      const cs = getComputedStyle(scope);
      if (r.width >= 120 && (parseFloat(cs.borderLeftWidth) > 0 || parseFloat(cs.borderTopWidth) > 0)) {
        let minLeft = Infinity;
        for (const c of scope.children) {
          const b = c.getBoundingClientRect();
          if (b.width > 0) minLeft = Math.min(minLeft, b.left);
        }
        if (isFinite(minLeft) && (minLeft - r.left) < INSET_GAP) scope.classList.add('fear-inset');
      }
    }
  };

  let insetTimer = 0;
  const scheduleProfileInsets = () => {
    if (insetTimer) return;
    insetTimer = setTimeout(() => {
      insetTimer = 0;
      try { markSearchTabQuiet(); } catch (_) {}
      try { applyProfileInsets(); } catch (_) {}
    }, 120);
  };

  // ---------- Наблюдение за DOM (для SPA) ----------
  let observer = null;
  let lastInjectPath = '';
  let injectsRunning = false;
  let injectRafId = 0;
  let injectDebounceTimer = 0;
  let injectForceTimer = 0;
  const INJECT_DEBOUNCE_MS = 16;

  // Убираем декоративный баннер профиля из DOM (default.webp)
  const removeDefaultProfileBanner = () => {
    const banners = document.querySelectorAll('.profile-banner');
    if (!banners.length) return;
    banners.forEach((el) => {
      const img = el.querySelector('img');
      if (!img) return;
      const src = String(img.getAttribute('src') || '').trim();
      if (!src || /default\.webp/i.test(src) || /\/assets\/img\/banners\/default/i.test(src)) {
        el.remove();
      }
    });
  };

  // Критичный UI (кнопки профиля, онлайн) — синхронно.
  // Тяжёлое (Discord-лист, сайдбар, правила) — следующим микротаском.
  const runInjects = () => {
    if (injectsRunning) return;
    injectsRunning = true;
    try {
      try { removeDefaultProfileBanner(); } catch (_) {}
      const path = location.pathname;
      const onProfile = isProfilePage();

      if (onProfile) {
        // Профильный UI сторонних модулей не переносим — его оставляет
        // основной модуль Fear Studio.
      } else {
        if (lastInjectPath.startsWith('/profile/')) {
          cleanupProfileInjects();
          if (discordFetchTimer) {
            clearTimeout(discordFetchTimer);
            discordFetchTimer = null;
          }
        }
      }

      // Шапку и профильные кнопки оставляем основному модулю Fear Studio.
      // Гайды отключены в настройках расширения.
      void updateServerModeCounts();
      removeFearHelperExtras();

      // Остальное — не блокируем кадр
      queueMicrotask(() => {
        try {
          if (!onProfile) {
            if (typeof isTicketsPage === 'function' && isTicketsPage()) {
              injectTicketDetailButtons();
            }
            if (typeof isSingleTicketPage === 'function' && isSingleTicketPage()) {
              try { injectTicketPageExportButton(); } catch (_) {}
            }
            try { injectVerdictPresetButtons(); } catch (_) {}
            // Остальные инструменты второго расширения здесь не подключаем.
          }
          // Поиск добавляем только в выпадающее меню профиля, не во вкладки.
          injectPlayerSearchMenuItem();
          // Гайды отключены в настройках расширения.
          removeFearHelperExtras();
        } catch (_) {}
      });

      lastInjectPath = path;
    } finally {
      injectsRunning = false;
    }
  };

  // Coalesce: не чаще ~120ms (MutationObserver SPA иначе спамит каждый кадр)
  const scheduleInjects = (force = false) => {
    if (force) {
      if (injectRafId) {
        cancelAnimationFrame(injectRafId);
        injectRafId = 0;
      }
      if (injectDebounceTimer) {
        clearTimeout(injectDebounceTimer);
        injectDebounceTimer = 0;
      }
      runInjects();
      return;
    }
    if (injectDebounceTimer) return;
    injectDebounceTimer = setTimeout(() => {
      injectDebounceTimer = 0;
      if (injectRafId) return;
      injectRafId = requestAnimationFrame(() => {
        injectRafId = 0;
        runInjects();
      });
    }, INJECT_DEBOUNCE_MS);
  };

  const startObserver = () => {
    if (observer) observer.disconnect();
    const root = document.documentElement || document.body;
    if (!root) return;

    observer = new MutationObserver((mutations) => {
      let needInject = false;
      let forceProfile = false;
      for (let i = 0; i < mutations.length; i++) {
        const nodes = mutations[i].addedNodes;
        if (!nodes || !nodes.length) continue;
        for (let j = 0; j < nodes.length; j++) {
          const n = nodes[j];
          if (!(n instanceof Element)) continue;
          const id = n.id;
          if (id && (id.startsWith('fear-') || id === ONLINE_ADMINS_BTN_ID)) continue;
          if (n.classList && (
            n.classList.contains('fear-action-btn') ||
            n.classList.contains('fear-action-btn-row') ||
            n.classList.contains('fear-ticket-detail-btn') ||
            n.classList.contains('fear-rules-copy-btn') ||
            n.classList.contains('fear-history-modal') ||
            n.classList.contains('fear-ticket-modal') ||
            n.classList.contains('fear-note-panel')
          )) continue;
          if (n.tagName === 'STYLE' && id && id.startsWith('fear-')) continue;

          // Профильные якоря появились — инжектим сразу в этом же тике
          const cls = n.className && String(n.className);
          if (cls && (
            n.classList.contains('profile-name') ||
            n.classList.contains('profile-stats') ||
            n.classList.contains('profile-header') ||
            n.classList.contains('profile-top') ||
            n.classList.contains('profile-namerow') ||
            n.classList.contains('profile-nameblock') ||
            n.classList.contains('profile-user') ||
            (typeof cls === 'string' && cls.includes('profile-'))
          )) {
            forceProfile = true;
          }
          // Потомки с profile-*
          if (!forceProfile && n.querySelector) {
            try {
              if (n.querySelector('.profile-name, .profile-stats, .profile-header, .profile-top')) {
                forceProfile = true;
              }
            } catch (_) {}
          }
          needInject = true;
        }
      }
      if (forceProfile) {
        scheduleInjects(true);
        // ещё один кадр на случай, если React дорисует siblings
        requestAnimationFrame(() => scheduleInjects(true));
      } else if (needInject) {
        scheduleInjects();
      }
    });
    observer.observe(root, { childList: true, subtree: true });
  };

  // Перехват history.pushState/replaceState для SPA-навигации
  const origPushState = history.pushState;
  history.pushState = function(...args) {
    const result = origPushState.apply(this, args);
    scheduleInjects(true);
    clearTimeout(injectForceTimer);
    // SPA: догоняем пока React монтирует профиль
    let n = 0;
    const catchUp = () => {
      scheduleInjects(true);
      n += 1;
      if (n < 20) requestAnimationFrame(catchUp);
      else if (n < 35) { n += 1; setTimeout(catchUp, 40); }
    };
    requestAnimationFrame(catchUp);
    injectForceTimer = setTimeout(() => scheduleInjects(true), 120);
    setTimeout(() => scheduleInjects(true), 400);
    return result;
  };

  const origReplaceState = history.replaceState;
  history.replaceState = function(...args) {
    const result = origReplaceState.apply(this, args);
    scheduleInjects(true);
    clearTimeout(injectForceTimer);
    requestAnimationFrame(() => scheduleInjects(true));
    injectForceTimer = setTimeout(() => scheduleInjects(true), 60);
    setTimeout(() => scheduleInjects(true), 200);
    return result;
  };

  window.addEventListener('popstate', () => {
    scheduleInjects(true);
    setTimeout(() => scheduleInjects(), 80);
  });
  window.addEventListener('hashchange', () => {
    scheduleInjects(true);
    setTimeout(() => scheduleInjects(), 80);
  });

  // ---------- Инициализация ----------
  const init = () => {
    if (window.__fearHistoryInited) return;
    window.__fearHistoryInited = true;

    // Стили — до любых инъекций (нужен <head>)
    try { ensureSiteReadabilityStyles(); } catch (_) {}
    try { ensureButtonStyles(); } catch (_) {}
    try { ensureOnlineAdminsStyles(); } catch (_) {}

    // Предотвращаем множественное внедрение обработчиков кликов
    if (!window.__fearHistoryClickHooked) {
      window.__fearHistoryClickHooked = true;

      // Клавиатурная доступность: кнопки без href (Enter/Space активируют click)
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const el = e.target && e.target.closest && e.target.closest(
          `#${CONFIG.ADMIN_HISTORY_BUTTON_ID}, #${CONFIG.PUNISH_BUTTON_ID}, #${CONFIG.BAN_BUTTON_ID}, #${CONFIG.MUTE_BUTTON_ID}, #${COPY_STEAM_BTN_ID}`
        );
        if (!el) return;
        e.preventDefault();
        el.click();
      }, true);

      document.addEventListener('click', (e) => {
        const historyTarget = e.target.closest(`#${CONFIG.BUTTON_ID}`);
        if (historyTarget) {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
          e.preventDefault();
          openHistoryModal('violator');
          return;
        }

        const adminHistoryTarget = e.target.closest(`#${CONFIG.ADMIN_HISTORY_BUTTON_ID}`);
        if (adminHistoryTarget) {
          e.preventDefault();
          openHistoryModal('admin');
          return;
        }

        const punishTarget = e.target.closest(`#${CONFIG.PUNISH_BUTTON_ID}`);
        if (punishTarget) {
          e.preventDefault();
          openPunishmentModal('ban');
          return;
        }
        const banTarget = e.target.closest(`#${CONFIG.BAN_BUTTON_ID}`);
        if (banTarget) {
          e.preventDefault();
          openPunishmentModal('ban');
          return;
        }
        const muteTarget = e.target.closest(`#${CONFIG.MUTE_BUTTON_ID}`);
        if (muteTarget) {
          e.preventDefault();
          openPunishmentModal('mute');
          return;
        }

        const copySteamTarget = e.target.closest('#fear-copy-steamid-btn');
        if (copySteamTarget) {
          e.preventDefault();
          const sid = getCurrentUserId();
          if (!sid) return;
          const labelEl = copySteamTarget.querySelector('span:last-child') || copySteamTarget;
          const prev = labelEl.textContent;
          navigator.clipboard.writeText(String(sid)).then(() => {
            labelEl.textContent = 'Скопировано!';
            setTimeout(() => { labelEl.textContent = prev || 'Копировать SteamID'; }, 1500);
          }).catch(() => {
            labelEl.textContent = 'Ошибка';
            setTimeout(() => { labelEl.textContent = prev || 'Копировать SteamID'; }, 1500);
          });
        }
      }, true);
    }

    startObserver();

    // Prefetch profile API максимально рано (steamid из URL)
    try { prefetchProfileIfNeeded(); } catch (_) {}

    // Первый проход сразу
    scheduleInjects(true);

    // Агрессивный poller: пока SPA не дорисовала профиль — долбим inject
    // каждый кадр / короткие интервалы, пока кнопки и карточки не встанут.
    let profilePollCount = 0;
    const PROFILE_POLL_MAX = 90; // ~1.5–3с в зависимости от rAF
    const profileReadyPoll = () => {
      profilePollCount += 1;
      scheduleInjects(true);
      const onProfile = isProfilePage();
      if (!onProfile) return;
      const hasButtons = !!document.getElementById('fear-action-btn-row');
      const hasStats = !!document.querySelector('.profile-stats');
      const hasDiscord = !!document.getElementById(CONFIG.DISCORD_CARD_ID);
      const hasNote = !!document.getElementById(CONFIG.NOTE_CARD_ID);
      // Готово: кнопки есть, и если stats уже в DOM — discord/note тоже (или stats ещё нет)
      if (hasButtons && (!hasStats || (hasDiscord && hasNote))) return;
      if (profilePollCount >= PROFILE_POLL_MAX) return;
      if (profilePollCount < 24) {
        requestAnimationFrame(profileReadyPoll);
      } else {
        setTimeout(profileReadyPoll, 40);
      }
    };
    requestAnimationFrame(profileReadyPoll);
    // Страховочные точки на случай очень медленного React
    [50, 100, 200, 400, 800, 1500].forEach((ms) => {
      setTimeout(() => scheduleInjects(true), ms);
    });
  };

  // document_start: стартуем максимально рано
  const boot = () => {
    if (window.__fearHistoryInited) return;
    // Стили можно в head ещё до body — UI не «мигнёт» без CSS
    try { ensureButtonStyles(); } catch (_) {}
    try { ensureSiteReadabilityStyles(); } catch (_) {}
    if (document.body || document.readyState !== 'loading') {
      init();
    } else {
      try { startObserver(); } catch (_) {}
      // Как только появляется body — init без ожидания полного DOMContentLoaded
      const earlyBodyWatch = new MutationObserver(() => {
        if (document.body && !window.__fearHistoryInited) {
          earlyBodyWatch.disconnect();
          init();
        }
      });
      try {
        earlyBodyWatch.observe(document.documentElement, { childList: true });
      } catch (_) {}
      document.addEventListener('DOMContentLoaded', init, { once: true });
      setTimeout(() => {
        if (!window.__fearHistoryInited && document.body) init();
      }, 0);
    }
  };

  boot();

})();
// ============================================================
// FearProject AI Chat Support (v1.7.0)
// ============================================================
(() => {
  'use strict';
  if (window.__fearChatInited) return;
  window.__fearChatInited = true;

  const BOT_API = 'https://fear-bot.iiuser293.workers.dev';
  const STORAGE_KEY = 'fearChatHistory';
  // ---------- Styles ----------
  // Плавающей кнопки больше нет — чат открывается только по бинду
  // (настраивается в popup, действие "Чат поддержки", по умолчанию Alt+S).
  const style = document.createElement('style');
  style.id = 'fear-chat-style';
  style.textContent = `
    #fear-chat-panel {
      position: fixed;
      bottom: 92px;
      right: 24px;
      z-index: 2147483000;
      width: 380px;
      max-width: calc(100vw - 32px);
      height: 520px;
      max-height: calc(100vh - 120px);
      background: #0F0E19;
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 16px;
      box-shadow: 0 12px 40px rgba(0,0,0,0.55);
      display: none;
      flex-direction: column;
      overflow: hidden;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    }
    #fear-chat-panel.open { display: flex; }
    #fear-chat-header {
      padding: 14px 16px;
      background: #161722;
      border-bottom: 1px solid rgba(255,255,255,0.08);
      display: flex;
      align-items: center;
      justify-content: space-between;
      color: #E8EAF0;
      font-weight: 600;
      font-size: 15px;
    }
    #fear-chat-header span { opacity: 0.7; font-size: 12px; font-weight: 400; }
    #fear-chat-close {
      background: none;
      border: none;
      color: #9AA3B8;
      font-size: 20px;
      cursor: pointer;
      padding: 0 4px;
      line-height: 1;
    }
    #fear-chat-close:hover { color: #fff; }
    #fear-chat-messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .fear-msg {
      max-width: 85%;
      padding: 10px 14px;
      border-radius: 14px;
      font-size: 14px;
      line-height: 1.45;
      word-break: break-word;
      white-space: pre-wrap;
    }
    .fear-msg.user {
      align-self: flex-end;
      background: #5865F2;
      color: #fff;
      border-bottom-right-radius: 4px;
    }
    .fear-msg.bot {
      align-self: flex-start;
      background: #1E1F2E;
      color: #E8EAF0;
      border-bottom-left-radius: 4px;
    }
    .fear-msg.bot.loading {
      opacity: 0.7;
      font-style: italic;
    }
    #fear-chat-input-wrap {
      padding: 12px;
      border-top: 1px solid rgba(255,255,255,0.08);
      display: flex;
      gap: 8px;
      background: #161722;
    }
    #fear-chat-input {
      flex: 1;
      background: #0B0E1A;
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 10px;
      padding: 10px 14px;
      color: #E8EAF0;
      font-size: 14px;
      outline: none;
      resize: none;
      min-height: 42px;
      max-height: 100px;
      font-family: inherit;
    }
    #fear-chat-input:focus { border-color: rgba(88,101,242,0.5); }
    #fear-chat-send {
      background: #5865F2;
      border: none;
      border-radius: 10px;
      color: #fff;
      width: 42px;
      height: 42px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      transition: background 0.15s;
    }
    #fear-chat-send:hover { background: #4752C4; }
    #fear-chat-send:disabled { opacity: 0.5; cursor: not-allowed; }
  `;
  document.documentElement.appendChild(style);

  // ---------- DOM ----------
  function createUI() {
    if (document.getElementById('fear-chat-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'fear-chat-panel';
    panel.innerHTML = `
      <div id="fear-chat-header">
        <div>Fear Support</div>
        <button id="fear-chat-close" title="Закрыть">×</button>
      </div>
      <div id="fear-chat-messages"></div>
      <div id="fear-chat-input-wrap">
        <textarea id="fear-chat-input" placeholder="Напиши вопрос..." rows="1"></textarea>
        <button id="fear-chat-send" title="Отправить">➤</button>
      </div>
    `;
    document.body.appendChild(panel);

    document.getElementById('fear-chat-close').addEventListener('click', () => {
      panel.classList.remove('open');
    });

    const input = document.getElementById('fear-chat-input');
    const sendBtn = document.getElementById('fear-chat-send');

    sendBtn.addEventListener('click', sendMessage);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });

    // load history
    loadHistory();
  }

  function togglePanel() {
    const panel = document.getElementById('fear-chat-panel');
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) {
      document.getElementById('fear-chat-input').focus();
    }
  }

  function addMessage(text, who, isLoading = false) {
    const box = document.getElementById('fear-chat-messages');
    const div = document.createElement('div');
    div.className = `fear-msg ${who}` + (isLoading ? ' loading' : '');
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
    return div;
  }

  function saveHistory() {
    const msgs = [...document.querySelectorAll('#fear-chat-messages .fear-msg:not(.loading)')]
      .map(el => ({ text: el.textContent, who: el.classList.contains('user') ? 'user' : 'bot' }));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(msgs.slice(-40)));
    } catch (_) {}
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        addMessage('Привет! Я бот поддержки FearProject. Спрашивай про сервера, скинченджер, баны, тикеты и т.д.', 'bot');
        return;
      }
      const msgs = JSON.parse(raw);
      msgs.forEach(m => addMessage(m.text, m.who));
    } catch (_) {
      addMessage('Привет! Я бот поддержки FearProject. Спрашивай что угодно по проекту.', 'bot');
    }
  }

  async function sendMessage() {
    const input = document.getElementById('fear-chat-input');
    const sendBtn = document.getElementById('fear-chat-send');
    const text = (input.value || '').trim();
    if (!text) return;

    input.value = '';
    addMessage(text, 'user');
    saveHistory();

    const loadingEl = addMessage('Печатает...', 'bot', true);
    sendBtn.disabled = true;

    try {
      let reply = null;
      let errText = null;

      try {
        const resp = await fetch(BOT_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        if (data.reply) reply = data.reply;
        else errText = data.error || 'нет ответа';
      } catch (e) {
        errText = 'Не удалось связаться с ботом';
        console.error('[FearChat]', e);
      }

      loadingEl.remove();
      if (reply) addMessage(reply, 'bot');
      else addMessage('Ошибка: ' + (errText || 'нет ответа'), 'bot');
    } catch (err) {
      loadingEl.remove();
      addMessage('Не удалось связаться с ботом. Попробуй позже.', 'bot');
      console.error('[FearChat]', err);
    }

    sendBtn.disabled = false;
    saveHistory();
    document.getElementById('fear-chat-input').focus();
  }

  window.__fearChatToggle = () => {
    createUI();
    togglePanel();
  };

  // boot when body ready — заранее создаём (скрытую) панель, чтобы
  // первое нажатие бинда открывало чат без задержки.
  function bootChat() {
    if (document.body) createUI();
    else document.addEventListener('DOMContentLoaded', createUI, { once: true });
  }
  bootChat();
})();

