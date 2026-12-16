// ============================================================
// Fear Studio — Кастомизация сайта (темы, цвета, фон)
// Отдельный модуль. Открывается по биндy (по умолчанию Alt+Y,
// настраивается в popup вместе с остальными хоткеями).
// Хранилище: chrome.storage.local → 'fearSiteTheme'
// ============================================================

(() => {
  'use strict';

  if (typeof globalThis.chrome === 'undefined' && typeof globalThis.browser !== 'undefined') {
    globalThis.chrome = globalThis.browser;
  }

  const HAS_STORAGE = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  const STORAGE_KEY = 'fearSiteTheme';
  const STYLE_ID = 'fear-site-theme-style';
  const OVERLAY_ID = 'fear-site-theme-bg-overlay';
  const MODAL_ID = 'fear-site-theme-modal';
  const BACKDROP_ID = 'fear-site-theme-backdrop';
  const TOAST_ID = 'fear-site-theme-toast';
  const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // ~3MB — комфортно для chrome.storage.local

  // ---------- Пресеты ----------
  const VAR_KEYS = ['bg', 'surface', 'card', 'border', 'text', 'muted', 'accent', 'accentHover'];

  const PRESETS = {
    midnight: {
      title: 'Midnight', accentSwatch: '#8b7cff',
      vars: {
        bg: '#080a10', surface: '#12151f', card: '#1a1e2c',
        border: 'rgba(139,124,255,0.14)', text: '#eef0f7', muted: '#9aa3b8',
        accent: '#8b7cff', accentHover: '#a99bff',
      },
    },
    winter: {
      title: 'Winter', accentSwatch: '#6eb0ff',
      vars: {
        bg: '#0a1018', surface: '#131c28', card: '#1a2433',
        border: 'rgba(110,176,255,0.16)', text: '#eef4ff', muted: '#8fa8c7',
        accent: '#6eb0ff', accentHover: '#93c5ff',
      },
    },
    summer: {
      title: 'Summer', accentSwatch: '#f5b06a',
      vars: {
        bg: '#14100c', surface: '#221a13', card: '#2e2319',
        border: 'rgba(245,176,106,0.16)', text: '#fff4e8', muted: '#c9a888',
        accent: '#f5b06a', accentHover: '#ffc98a',
      },
    },
    neon: {
      title: 'Neon', accentSwatch: '#00e8f0',
      vars: {
        bg: '#04070a', surface: '#0a1215', card: '#0e1a1e',
        border: 'rgba(0,232,240,0.18)', text: '#e0fcff', muted: '#6ab8c2',
        accent: '#00e8f0', accentHover: '#5ef4fa',
      },
    },
    soft: {
      title: 'Soft', accentSwatch: '#c99bff',
      vars: {
        bg: '#100e16', surface: '#1a1524', card: '#231c30',
        border: 'rgba(201,155,255,0.16)', text: '#f4ecff', muted: '#a898c2',
        accent: '#c99bff', accentHover: '#dcb8ff',
      },
    },
    graphite: {
      title: 'Graphite', accentSwatch: '#5edfc8',
      vars: {
        bg: '#0a0e12', surface: '#12191e', card: '#1a2228',
        border: 'rgba(94,223,200,0.14)', text: '#e8f2f0', muted: '#8aa3a5',
        accent: '#5edfc8', accentHover: '#8aebd8',
      },
    },
    ember: {
      title: 'Ember', accentSwatch: '#ff7a5c',
      vars: {
        bg: '#120c0b', surface: '#1f1413', card: '#2a1a18',
        border: 'rgba(255,122,92,0.16)', text: '#fff1ec', muted: '#c09088',
        accent: '#ff7a5c', accentHover: '#ff9b82',
      },
    },
    forest: {
      title: 'Forest', accentSwatch: '#6edc8a',
      vars: {
        bg: '#090f0c', surface: '#111a15', card: '#17241c',
        border: 'rgba(110,220,138,0.15)', text: '#e8f6ec', muted: '#8aaf94',
        accent: '#6edc8a', accentHover: '#92eaa8',
      },
    },
  };

  // Дополняем набор тем из общего каталога Fear Studio (themes.js),
  // не перетирая уже существующие пресеты редактора.
  try {
    const catalog = window.FEAR_THEMES && window.FEAR_THEMES.THEMES;
    if (catalog) {
      Object.keys(catalog).forEach((id) => {
        if (PRESETS[id]) return;
        const t = catalog[id];
        PRESETS[id] = {
          title: t.name,
          accentSwatch: t.colors.accent,
          vars: window.FEAR_THEMES.themeToSiteVars(t),
        };
      });
    }
  } catch (_) {}

  const DEFAULT_STATE = {
    enabled: false,
    preset: 'midnight',
    vars: { ...PRESETS.midnight.vars },
    radius: 14,
    blur: 14,
    glass: true,
    noise: false,
    surfaceOpacity: 88,
    glow: 22,
    reduceMotion: false,
    bgImage: null,
    bgOpacity: 1,
    navOpacity: 76,
    navBlur: 18,
    navAccent: true,
    navCompact: false,
  };

  let state = deepClone(DEFAULT_STATE);
  let modalOpen = false;
  let applyRaf = null;

  function deepClone(o) { return JSON.parse(JSON.stringify(o)); }

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  function normalizeState(value) {
    const source = value && typeof value === 'object' ? value : {};
    const next = deepClone(DEFAULT_STATE);
    next.enabled = source.enabled === true;
    next.preset = typeof source.preset === 'string' ? source.preset : DEFAULT_STATE.preset;
    const rawVars = source.vars && typeof source.vars === 'object' ? source.vars : {};
    next.vars = { ...DEFAULT_STATE.vars };
    VAR_KEYS.forEach((key) => {
      const value = rawVars[key];
      if (typeof value === 'string' && value.length <= 64 && /^[#(),.%\w\s-]+$/.test(value)) {
        next.vars[key] = value;
      }
    });
    next.radius = clamp(Number.isFinite(Number(source.radius)) ? Number(source.radius) : DEFAULT_STATE.radius, 0, 40);
    next.blur = clamp(Number.isFinite(Number(source.blur)) ? Number(source.blur) : DEFAULT_STATE.blur, 0, 40);
    next.glass = source.glass !== false;
    next.noise = source.noise === true;
    next.surfaceOpacity = clamp(Number.isFinite(Number(source.surfaceOpacity)) ? Number(source.surfaceOpacity) : DEFAULT_STATE.surfaceOpacity, 45, 96);
    next.glow = clamp(Number.isFinite(Number(source.glow)) ? Number(source.glow) : DEFAULT_STATE.glow, 0, 60);
    next.reduceMotion = source.reduceMotion === true;
    next.bgOpacity = clamp(Number.isFinite(Number(source.bgOpacity)) ? Number(source.bgOpacity) : DEFAULT_STATE.bgOpacity, 0, 1);
    next.navOpacity = clamp(Number.isFinite(Number(source.navOpacity)) ? Number(source.navOpacity) : DEFAULT_STATE.navOpacity, 45, 96);
    next.navBlur = clamp(Number.isFinite(Number(source.navBlur)) ? Number(source.navBlur) : DEFAULT_STATE.navBlur, 0, 32);
    next.navAccent = source.navAccent !== false;
    next.navCompact = source.navCompact === true;
    if (typeof source.bgImage === 'string' && source.bgImage.length <= 4 * 1024 * 1024) {
      const isHttpImage = /^https?:\/\/[^\s"']+$/i.test(source.bgImage);
      const isDataImage = /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(source.bgImage);
      next.bgImage = isHttpImage || isDataImage ? source.bgImage : null;
    }
    return next;
  }

  function debounce(fn, ms) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  // ---------- Хранилище ----------
  function loadState() {
    return new Promise((resolve) => {
      if (!HAS_STORAGE) return resolve(deepClone(DEFAULT_STATE));
      try {
        chrome.storage.local.get([STORAGE_KEY], (data) => {
          void chrome.runtime.lastError;
          const stored = data && data[STORAGE_KEY];
          if (stored && typeof stored === 'object') {
            resolve(normalizeState(stored));
          } else {
            resolve(deepClone(DEFAULT_STATE));
          }
        });
      } catch (_) {
        resolve(deepClone(DEFAULT_STATE));
      }
    });
  }

  function saveState() {
    // Зеркало в localStorage — мгновенный apply при следующем document_start
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
    if (!HAS_STORAGE) return;
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: state }, () => { void chrome.runtime.lastError; });
    } catch (_) {}
  }

  if (HAS_STORAGE && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[STORAGE_KEY]) return;
      const next = changes[STORAGE_KEY].newValue;
      if (!next) return;
      // Не перетираем состояние, если это мы сами только что сохранили в этой же вкладке —
      // применение идемпотентно, так что просто переприменяем.
      state = normalizeState(next);
      applyTheme();
      if (modalOpen) refreshModalUI();
    });
  }

  // ---------- Применение темы на странице ----------
  function ensureStyleTag() {
    let tag = document.getElementById(STYLE_ID);
    if (!tag) {
      tag = document.createElement('style');
      tag.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(tag);
    }
    return tag;
  }

  function ensureOverlay() {
    let el = document.getElementById(OVERLAY_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = OVERLAY_ID;
      const mount = () => {
        if (document.body && !el.parentNode) document.body.appendChild(el);
      };
      if (document.body) mount();
      else document.addEventListener('DOMContentLoaded', mount, { once: true });
    }
    return el;
  }

  function buildCSS(s) {
    const v = s.vars;
    const safeBgImage = s.bgImage ? s.bgImage.replace(/["'\\\r\n]/g, '\\$&') : '';
    const radius = clamp(Number(s.radius) || 14, 0, 40);
    const blur = clamp(Number(s.blur) || 12, 0, 40);
    // Безопасные селекторы: только явные модалки/попапы, БЕЗ wildcard [class*="card"],
    // иначе после F5 nested inventory/skin-wrappers получают border/background и ломают вёрстку.
    const glassSelectors = [
      '[class*="modal" i]:not([id^="fear-"]):not([class^="fear-"])',
      '[class*="popup" i]:not([id^="fear-"]):not([class^="fear-"])',
      '[class*="dialog" i]:not([id^="fear-"]):not([class^="fear-"])',
      '[class*="drawer" i]:not([id^="fear-"]):not([class^="fear-"])',
    ].join(',\n      ');

    // Только реальные "карточки", НЕ layout-обёртки и НЕ вложенные inventory-контейнеры
    // (широкий [class*="profile-box-container"] давал nested borders после reload)
    const profileCardSelectors = [
      '.profile-stat',
      '.profile-likes',
      '.profile-level-bar',
      '.profile-badgecase',
    ].join(',\n      ');

    return `
    :root{
      --fp-bg: ${v.bg};
      --fp-surface: ${v.surface};
      --fp-card: ${v.card};
      --fp-border: ${v.border};
      --fp-text: ${v.text};
      --fp-muted: ${v.muted};
      --fp-accent: ${v.accent};
      --fp-accent-hover: ${v.accentHover};
      --fp-surface-opacity: ${clamp(Number(s.surfaceOpacity), 45, 96)}%;
      --fp-glow: ${clamp(Number(s.glow), 0, 60)}px;
      --fp-radius: ${radius}px;
      --fp-blur: ${blur}px;
      --fp-nav-opacity: ${clamp(Number(s.navOpacity), 45, 96)}%;
      --fp-nav-blur: ${clamp(Number(s.navBlur), 0, 32)}px;
      --fp-nav-item-height: ${s.navCompact ? 36 : 42}px;
      --fp-nav-item-pad: ${s.navCompact ? '0 12px' : '0 15px'};
    }

    /* === Base: solid theme bg (не чёрный сайт) === */
    html[data-fear-theme="on"] {
      background-color: var(--fp-bg) !important;
      background-image: none !important;
      color: var(--fp-text) !important;
    }
    html[data-fear-theme="on"] body{
      background-color: var(--fp-bg) !important;
      background-image: none !important;
      background: var(--fp-bg) !important;
      color: var(--fp-text) !important;
      min-height: 100%;
    }

    /* Reduced motion — снег/искорки восстанавливаются в visual-effects.css */
    html[data-fear-theme="on"][data-fear-motion="reduced"] *,
    html[data-fear-theme="on"][data-fear-motion="reduced"] *::before,
    html[data-fear-theme="on"][data-fear-motion="reduced"] *::after{
      animation-duration: .001ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: .001ms !important;
      scroll-behavior: auto !important;
    }

    /* Selection & scrollbar */
    html[data-fear-theme="on"] ::selection{
      background: var(--fp-accent);
      color: #fff;
    }
    html[data-fear-theme="on"] ::-webkit-scrollbar{ width: 10px; height: 10px; }
    html[data-fear-theme="on"] ::-webkit-scrollbar-track{ background: var(--fp-surface); }
    html[data-fear-theme="on"] ::-webkit-scrollbar-thumb{
      background: color-mix(in srgb, var(--fp-border) 70%, var(--fp-accent) 30%);
      border-radius: 999px;
      border: 2px solid transparent;
      background-clip: padding-box;
    }
    html[data-fear-theme="on"] ::-webkit-scrollbar-thumb:hover{ background: var(--fp-accent); }

    /* === Global site cards/panels (осторожно, без layout-обёрток) === */
    html[data-fear-theme="on"] ${glassSelectors} {
      background: color-mix(in srgb, var(--fp-card) var(--fp-surface-opacity), transparent) !important;
      border-color: var(--fp-border) !important;
      color: var(--fp-text) !important;
    }

    /* === PROFILE: только карточки, не обёртки === */
    html[data-fear-theme="on"] ${profileCardSelectors} {
      background: color-mix(in srgb, var(--fp-card) var(--fp-surface-opacity), transparent) !important;
      border: 1px solid var(--fp-border) !important;
      border-radius: calc(var(--fp-radius) * 0.85) !important;
      color: var(--fp-text) !important;
      transition: background .2s ease, border-color .2s ease, box-shadow .25s ease, transform .18s ease;
    }

    /* Stats cards — centered, elevated, premium */
    html[data-fear-theme="on"] .profile-stat {
      background: color-mix(in srgb, var(--fp-card) 72%, var(--fp-surface) 28%) !important;
      box-shadow:
        0 1px 0 color-mix(in srgb, #fff 6%, transparent),
        0 4px 16px color-mix(in srgb, var(--fp-bg) 50%, transparent),
        0 0 0 1px color-mix(in srgb, var(--fp-border) 80%, transparent);
      display: flex !important;
      flex-direction: column !important;
      align-items: center !important;
      justify-content: center !important;
      text-align: center !important;
      border-radius: 16px !important;
      border-color: color-mix(in srgb, var(--fp-border) 70%, var(--fp-accent) 8%) !important;
    }
    html[data-fear-theme="on"] .profile-stat:hover {
      border-color: color-mix(in srgb, var(--fp-accent) 45%, var(--fp-border)) !important;
      box-shadow:
        0 1px 0 color-mix(in srgb, #fff 8%, transparent),
        0 8px 28px color-mix(in srgb, var(--fp-accent) 16%, transparent),
        0 0 0 1px color-mix(in srgb, var(--fp-accent) 25%, transparent);
      transform: translateY(-1px);
    }

    /* Typography hierarchy — Onest / Bounded language */
    html[data-fear-theme="on"] .profile-name {
      color: var(--fp-text) !important;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    html[data-fear-theme="on"] .profile-activity,
    html[data-fear-theme="on"] .profile-stat-label,
    html[data-fear-theme="on"] .profile-level-xp,
    html[data-fear-theme="on"] .profile-stat-sub {
      color: var(--fp-muted) !important;
    }
    html[data-fear-theme="on"] .profile-stat-value,
    html[data-fear-theme="on"] .profile-kd-val,
    html[data-fear-theme="on"] .fear-kd-stat .profile-stat-value,
    html[data-fear-theme="on"] .fear-kd-stat .profile-kd,
    html[data-fear-theme="on"] .fear-kd-stat .profile-kd-val,
    html[data-fear-theme="on"] .fear-kd-stat .profile-stat-value > *:not(.fear-kd-icon) {
      color: var(--fp-text) !important;
      font-family: Bounded, Onest, ui-sans-serif, system-ui, sans-serif !important;
      font-size: 1.25rem !important;
      font-weight: 700 !important;
      letter-spacing: -0.02em !important;
      text-align: center !important;
      line-height: 1.15 !important;
    }
    html[data-fear-theme="on"] .fear-kd-stat .profile-stat-value,
    html[data-fear-theme="on"] .fear-kd-stat .profile-kd,
    html[data-fear-theme="on"] .fear-kd-stat .profile-kd-val,
    html[data-fear-theme="on"] .fear-kd-stat span:not(.fear-kd-icon) {
      font-size: 1.25rem !important;
      font-weight: 700 !important;
    }
    html[data-fear-theme="on"] .profile-stat-label {
      font-family: Onest, ui-sans-serif, system-ui, sans-serif !important;
      font-size: 13px !important;
      font-weight: 500 !important;
      letter-spacing: -0.01em !important;
      text-align: center !important;
      text-transform: none;
    }
    html[data-fear-theme="on"] .profile-stat-sub {
      font-size: 12.5px !important;
      text-align: center !important;
    }
    html[data-fear-theme="on"] .profile-stat-body {
      align-items: center !important;
      text-align: center !important;
    }

    /* Layout shells — прозрачные, без чёрных полос; фон = --fp-bg */
    html[data-fear-theme="on"] .profile-header,
    html[data-fear-theme="on"] .profile-top,
    html[data-fear-theme="on"] .profile-user,
    html[data-fear-theme="on"] .profile-ident,
    html[data-fear-theme="on"] .profile-nameblock,
    html[data-fear-theme="on"] .profile-namerow,
    html[data-fear-theme="on"] .profile-badges,
    html[data-fear-theme="on"] .profile-right,
    html[data-fear-theme="on"] .profile-stats,
    html[data-fear-theme="on"] .profile-levelrow,
    html[data-fear-theme="on"] .profile-level,
    html[data-fear-theme="on"] .profile-content,
    html[data-fear-theme="on"] .profile-banner,
    html[data-fear-theme="on"] .profile,
    html[data-fear-theme="on"] [class*="profile-page"],
    html[data-fear-theme="on"] [class*="profile-wrap"],
    html[data-fear-theme="on"] [class*="profile-shell"],
    html[data-fear-theme="on"] [class*="profile-main"],
    html[data-fear-theme="on"] [class*="profile-body"],
    html[data-fear-theme="on"] [class*="profile-section"],
    html[data-fear-theme="on"] main,
    html[data-fear-theme="on"] #root,
    html[data-fear-theme="on"] #app,
    html[data-fear-theme="on"] [class*="page-content"],
    html[data-fear-theme="on"] [class*="layout-content"],
    html[data-fear-theme="on"] [class*="app-content"] {
      background: transparent !important;
      background-color: transparent !important;
      background-image: none !important;
      box-shadow: none !important;
      border-color: transparent !important;
      color: var(--fp-text);
    }

    /* Kill black strips in profile header/top — only theme bg + cards.
       data-fear-profile-shell is assigned at runtime to unknown SPA wrappers,
       so a renamed site class can no longer bring the slab back. */
    html[data-fear-theme="on"] [data-fear-profile-shell="1"],
    html[data-fear-theme="on"] .profile-header,
    html[data-fear-theme="on"] .profile-header > *:not(.profile-stat):not([class*="profile-box"]):not(.profile-likes):not(.profile-level-bar):not(.profile-badgecase),
    html[data-fear-theme="on"] .profile-top,
    html[data-fear-theme="on"] .profile-top > *:not(.profile-stat):not([class*="profile-box"]):not(.profile-likes):not(.profile-level-bar):not(.profile-badgecase),
    html[data-fear-theme="on"] .profile-user,
    html[data-fear-theme="on"] .profile-right,
    html[data-fear-theme="on"] .profile-content,
    html[data-fear-theme="on"] .profile-banner,
    html[data-fear-theme="on"] .profile,
    html[data-fear-theme="on"] [class*="profile-page"],
    html[data-fear-theme="on"] [class*="profile-wrap"],
    html[data-fear-theme="on"] [class*="profile-shell"],
    html[data-fear-theme="on"] [class*="profile-main"],
    html[data-fear-theme="on"] [class*="profile-body"],
    html[data-fear-theme="on"] [class*="profile-section"],
    html[data-fear-theme="on"] [class*="ProfileHeader"],
    html[data-fear-theme="on"] [class*="profileHeader"],
    html[data-fear-theme="on"] [class*="profile-container"],
    html[data-fear-theme="on"] [class*="ProfileContainer"] {
      background: transparent !important;
      background-color: transparent !important;
      background-image: none !important;
      box-shadow: none !important;
      border-color: transparent !important;
    }

    /* The remaining black band on some profile layouts is painted by ::before/::after,
       not by the wrapper itself. Remove only decorative backgrounds from profile shells. */
    html[data-fear-theme="on"] [data-fear-profile-shell="1"]::before,
    html[data-fear-theme="on"] [data-fear-profile-shell="1"]::after,
    html[data-fear-theme="on"] .profile-header::before,
    html[data-fear-theme="on"] .profile-header::after,
    html[data-fear-theme="on"] .profile-top::before,
    html[data-fear-theme="on"] .profile-top::after,
    html[data-fear-theme="on"] [class*="profile-container"]::before,
    html[data-fear-theme="on"] [class*="profile-container"]::after,
    html[data-fear-theme="on"] [class*="ProfileContainer"]::before,
    html[data-fear-theme="on"] [class*="ProfileContainer"]::after {
      background: transparent !important;
      background-color: transparent !important;
      background-image: none !important;
      box-shadow: none !important;
      border-color: transparent !important;
    }
    /* Любые почти-чёрные сплошные полосы в зоне профиля (не карточки) */
    html[data-fear-theme="on"] .profile-header [style*="background"],
    html[data-fear-theme="on"] .profile-top [style*="background"] {
      /* не трогаем карточки stats */
    }
    html[data-fear-theme="on"] .profile-header > div:not(.profile-stat):not([class*="profile-box"]),
    html[data-fear-theme="on"] .profile-top > div:not(.profile-stat):not([class*="profile-box"]) {
      background-color: transparent !important;
      background-image: none !important;
    }

    /* Stats row spacing */
    html[data-fear-theme="on"] .profile-stats {
      gap: 8px !important;
    }

    /* Tabs — native underline style (no filled pill) */
    html[data-fear-theme="on"] .profile-tabs {
      background: transparent !important;
      border-bottom: 1px solid var(--fp-border) !important;
      gap: 0;
      align-items: stretch;
    }
    html[data-fear-theme="on"] .profile-tab {
      color: var(--fp-muted) !important;
      background: transparent !important;
      border-radius: 0 !important;
      border-bottom: 2px solid transparent !important;
      padding: 14px 18px !important;
      margin-bottom: -1px !important;
      font-weight: 500;
      font-size: 15px !important;
      letter-spacing: -0.01em;
      transition: color .15s ease, border-color .15s ease;
      box-shadow: none !important;
    }
    html[data-fear-theme="on"] .profile-tab:hover {
      color: var(--fp-text) !important;
      background: transparent !important;
    }
    html[data-fear-theme="on"] .profile-tab--active,
    html[data-fear-theme="on"] .profile-tab.active {
      color: var(--fp-text) !important;
      background: transparent !important;
      border-bottom-color: var(--fp-accent) !important;
      box-shadow: none !important;
      font-weight: 500;
    }

    /* Level bar */
    html[data-fear-theme="on"] .profile-level-track {
      background: color-mix(in srgb, var(--fp-border) 55%, transparent) !important;
      border-radius: 999px !important;
      border: none !important;
      height: 6px !important;
      overflow: hidden;
    }
    html[data-fear-theme="on"] .profile-level-fill {
      background: linear-gradient(90deg, var(--fp-accent), var(--fp-accent-hover)) !important;
      border-radius: 999px !important;
      box-shadow: 0 0 10px color-mix(in srgb, var(--fp-accent) 40%, transparent);
    }

    /* Likes */
    html[data-fear-theme="on"] .profile-like {
      border: 1px solid var(--fp-border) !important;
      color: var(--fp-muted) !important;
      background: color-mix(in srgb, var(--fp-card) 45%, transparent) !important;
      border-radius: calc(var(--fp-radius) * 0.65) !important;
      transition: all .15s ease;
    }
    html[data-fear-theme="on"] .profile-like:hover {
      color: var(--fp-text) !important;
      border-color: var(--fp-accent) !important;
      background: color-mix(in srgb, var(--fp-accent) 12%, transparent) !important;
    }

    /* Badges keep native colors, slight soft edge */
    html[data-fear-theme="on"] .profile-badges .badge,
    html[data-fear-theme="on"] .badge {
      box-shadow: 0 1px 6px rgba(0,0,0,0.2);
    }

    /* Inventory: do NOT force border/radius/bg on wrappers — matches native flat layout.
       Only retint existing borders if any; kill stacked frames after F5. */
    html[data-fear-theme="on"] .profile-box-container-inv,
    html[data-fear-theme="on"] [class*="profile-box-container"] {
      /* no forced border / radius / background */
      box-shadow: none !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    html[data-fear-theme="on"] .profile-box-container-inv [class*="profile-box-container"],
    html[data-fear-theme="on"] [class*="profile-box-container"] [class*="profile-box-container"],
    html[data-fear-theme="on"] .profile-content [class*="profile-box-container"] {
      border: none !important;
      border-color: transparent !important;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      border-radius: 0 !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }

    /* === Extension action buttons — под тему === */
    html[data-fear-theme="on"] .fear-action-btn-row {
      background: color-mix(in srgb, var(--fp-surface) 82%, transparent) !important;
      border: 1px solid var(--fp-border) !important;
      box-shadow: 0 2px 12px color-mix(in srgb, var(--fp-bg) 40%, transparent);
    }
    html[data-fear-theme="on"] .fear-action-btn {
      color: var(--fp-muted) !important;
    }
    html[data-fear-theme="on"] .fear-action-btn:hover {
      color: var(--fp-text) !important;
      background: color-mix(in srgb, var(--fp-accent) 14%, transparent) !important;
    }
    html[data-fear-theme="on"] .fear-action-btn--history:hover {
      color: var(--fp-accent) !important;
      background: color-mix(in srgb, var(--fp-accent) 16%, transparent) !important;
    }
    html[data-fear-theme="on"] .fear-action-btn--ban:hover {
      color: #FCA5A5 !important;
      background: rgba(246, 92, 92, 0.14) !important;
    }
    html[data-fear-theme="on"] .fear-action-btn--mute:hover {
      color: #FCD34D !important;
      background: rgba(242, 166, 90, 0.14) !important;
    }
    html[data-fear-theme="on"] .fear-action-btn--admin:hover {
      color: #86EFAC !important;
      background: rgba(34, 197, 94, 0.14) !important;
    }

    /* Glass mode — только на карточках */
    html[data-fear-theme="on"][data-fear-glass="on"] ${glassSelectors},
    html[data-fear-theme="on"][data-fear-glass="on"] ${profileCardSelectors} {
      background: color-mix(in srgb, var(--fp-card) var(--fp-surface-opacity), transparent) !important;
      border-color: color-mix(in srgb, var(--fp-border) 75%, var(--fp-accent) 12%) !important;
      backdrop-filter: blur(var(--fp-blur)) saturate(1.15);
      -webkit-backdrop-filter: blur(var(--fp-blur)) saturate(1.15);
      box-shadow: 0 4px 20px color-mix(in srgb, var(--fp-bg) 45%, transparent),
                  inset 0 1px 0 color-mix(in srgb, #fff 5%, transparent);
    }
    /* В glass-режиме layout всё равно прозрачный */
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-header,
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-top,
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-user,
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-ident,
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-nameblock,
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-namerow,
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-badges,
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-stats,
    html[data-fear-theme="on"][data-fear-glass="on"] .profile-tabs {
      background: transparent !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
    }

    /* Links */
    html[data-fear-theme="on"] a:not(.fear-action-btn):not(.profile-tab) {
      color: var(--fp-accent);
      transition: color .15s ease;
    }
    html[data-fear-theme="on"] a:not(.fear-action-btn):not(.profile-tab):hover {
      color: var(--fp-accent-hover);
    }
    html[data-fear-theme="on"] a:hover,
    html[data-fear-theme="on"] button:hover {
      filter: brightness(1.06);
    }

    /* Focus */
    html[data-fear-theme="on"] button:focus-visible,
    html[data-fear-theme="on"] a:focus-visible,
    html[data-fear-theme="on"] input:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    /* === Site navigation: theme-aware floating glass dock === */
    html[data-fear-theme="on"] body > header,
    html[data-fear-theme="on"] body > [class*="site-header"] {
      border-color: color-mix(in srgb, var(--fp-border) 82%, transparent) !important;
    }

    html[data-fear-theme="on"] .header-nav-buttons,
    html[data-fear-theme="on"] nav.header-nav .header-nav-buttons {
      display: inline-flex !important;
      align-items: center !important;
      gap: 4px !important;
      padding: 5px !important;
      border-radius: calc(var(--fp-radius) + 10px) !important;
      background: color-mix(in srgb, var(--fp-bg) 86%, var(--fp-accent) 14%) !important;
      border: 1px solid color-mix(in srgb, var(--fp-accent) 34%, var(--fp-border)) !important;
      box-shadow:
        0 12px 32px color-mix(in srgb, var(--fp-bg) 42%, transparent),
        0 0 22px color-mix(in srgb, var(--fp-accent) 10%, transparent),
        inset 0 1px 0 color-mix(in srgb, var(--fp-text) 7%, transparent) !important;
      backdrop-filter: blur(var(--fp-nav-blur)) saturate(1.2) !important;
      -webkit-backdrop-filter: blur(var(--fp-nav-blur)) saturate(1.2) !important;
      overflow: visible !important;
      isolation: isolate;
    }

    html[data-fear-theme="on"] .header-nav-button {
      position: relative !important;
      min-height: var(--fp-nav-item-height) !important;
      height: var(--fp-nav-item-height) !important;
      padding: var(--fp-nav-item-pad) !important;
      gap: 8px !important;
      border-radius: calc(var(--fp-radius) * .8) !important;
      color: color-mix(in srgb, var(--fp-text) 68%, var(--fp-muted)) !important;
      background: transparent !important;
      border: 1px solid transparent !important;
      box-shadow: none !important;
      font-weight: 560 !important;
      letter-spacing: -0.012em !important;
      transition: color .16s ease, background .16s ease, border-color .16s ease, transform .16s ease, box-shadow .16s ease !important;
    }
    html[data-fear-theme="on"] .header-nav-button:hover {
      color: var(--fp-text) !important;
      background: color-mix(in srgb, var(--fp-text) 7%, transparent) !important;
      border-color: color-mix(in srgb, var(--fp-border) 58%, transparent) !important;
      transform: translateY(-1px);
      filter: none !important;
    }
    html[data-fear-theme="on"] .header-nav-button-active,
    html[data-fear-theme="on"] .header-nav-button.header-nav-button-active,
    html[data-fear-theme="on"] .header-nav-button[aria-current="page"] {
      color: var(--fp-text) !important;
      background: ${s.navAccent ? 'color-mix(in srgb, var(--fp-accent) 15%, color-mix(in srgb, var(--fp-card) 62%, transparent))' : 'color-mix(in srgb, var(--fp-text) 9%, transparent)'} !important;
      border-color: ${s.navAccent ? 'color-mix(in srgb, var(--fp-accent) 30%, var(--fp-border))' : 'color-mix(in srgb, var(--fp-border) 80%, transparent)'} !important;
      box-shadow: ${s.navAccent ? '0 6px 18px color-mix(in srgb, var(--fp-accent) 12%, transparent), inset 0 1px 0 color-mix(in srgb, #fff 7%, transparent)' : 'inset 0 1px 0 color-mix(in srgb, #fff 6%, transparent)'} !important;
    }
    html[data-fear-theme="on"] .header-nav-button-active::after,
    html[data-fear-theme="on"] .header-nav-button.header-nav-button-active::after,
    html[data-fear-theme="on"] .header-nav-button[aria-current="page"]::after {
      content: "";
      position: absolute;
      left: 30%;
      right: 30%;
      bottom: 3px;
      height: 2px;
      border-radius: 999px;
      background: ${s.navAccent ? 'var(--fp-accent)' : 'color-mix(in srgb, var(--fp-text) 55%, transparent)'};
      box-shadow: ${s.navAccent ? '0 0 10px color-mix(in srgb, var(--fp-accent) 65%, transparent)' : 'none'};
      opacity: .9;
      pointer-events: none;
    }

    /* Sale/event badges keep their identity, but look integrated into the dock. */
    html[data-fear-theme="on"] .header-nav-button [class*="sale" i],
    html[data-fear-theme="on"] .header-nav-button [class*="discount" i],
    html[data-fear-theme="on"] .header-nav-button [class*="badge" i] {
      border-radius: 999px !important;
      box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 4px 10px rgba(0,0,0,.16) !important;
    }

    /* Right-side header controls: same material language as navigation. */
    html[data-fear-theme="on"] header [class*="promo" i],
    html[data-fear-theme="on"] header [class*="balance" i],
    html[data-fear-theme="on"] header [class*="wallet" i] {
      background: color-mix(in srgb, var(--fp-surface) calc(var(--fp-nav-opacity) - 4%), transparent) !important;
      border-color: color-mix(in srgb, var(--fp-border) 80%, transparent) !important;
      backdrop-filter: blur(var(--fp-nav-blur)) saturate(1.18) !important;
      -webkit-backdrop-filter: blur(var(--fp-nav-blur)) saturate(1.18) !important;
      box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 5%, transparent) !important;
    }

    /* Overlay: без картинки — прозрачный (фон уже на html/body);
       с картинкой — cover + opacity слайдера */
    #${OVERLAY_ID}{
      position: fixed;
      inset: -20px;
      z-index: -1;
      pointer-events: none;
      background-color: transparent;
      background-image: ${safeBgImage ? `url("${safeBgImage}")` : 'none'};
      background-size: cover;
      background-position: center;
      background-repeat: no-repeat;
      opacity: ${safeBgImage ? clamp(Number(s.bgOpacity), 0, 1) : 0};
      filter: blur(${s.bgImage ? Math.max(0, blur - 4) : 0}px);
      transition: opacity .2s ease, filter .25s ease;
      will-change: opacity, filter;
    }
    /* Overlay под контентом; snow/sparkles выше через свой z-index */
    #${OVERLAY_ID}::after{
      content: "";
      position: absolute;
      inset: 0;
      opacity: ${s.noise ? 0.05 : 0};
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
      mix-blend-mode: overlay;
      pointer-events: none;
    }
    `;
  }

  function clearProfileShellMarks() {
    document.querySelectorAll('[data-fear-profile-shell="1"]').forEach((el) => {
      el.removeAttribute('data-fear-profile-shell');
    });
  }

  function markProfileShells() {
    if (!state.enabled || !document.body) return;
    const anchors = Array.from(document.querySelectorAll('.profile-header, .profile-top, .profile-stats, .profile-tabs'));
    if (!anchors.length) return;

    const seen = new Set();
    anchors.forEach((anchor) => {
      let el = anchor;
      let depth = 0;
      while (el && el !== document.body && el !== document.documentElement && depth < 7) {
        if (!seen.has(el)) {
          seen.add(el);
          const rect = el.getBoundingClientRect();
          const cls = typeof el.className === 'string' ? el.className : '';
          const id = el.id || '';
          const profileNamed = /profile/i.test(`${cls} ${id}`);
          const broadShell = rect.width >= Math.min(window.innerWidth * 0.58, 760) && rect.height >= 54;
          if (profileNamed || broadShell) el.setAttribute('data-fear-profile-shell', '1');
        }
        el = el.parentElement;
        depth += 1;
      }
    });
  }

  function applyTheme() {
    if (applyRaf) cancelAnimationFrame(applyRaf);
    applyRaf = requestAnimationFrame(() => {
      const html = document.documentElement;
      if (!state.enabled) {
        html.removeAttribute('data-fear-theme');
        html.removeAttribute('data-fear-glass');
        html.removeAttribute('data-fear-motion');
        const existing = document.getElementById(STYLE_ID);
        if (existing) existing.textContent = '';
        const overlay = document.getElementById(OVERLAY_ID);
        if (overlay) overlay.remove();
        clearProfileShellMarks();
        return;
      }
      html.setAttribute('data-fear-theme', 'on');
      html.setAttribute('data-fear-glass', state.glass ? 'on' : 'off');
      html.setAttribute('data-fear-motion', state.reduceMotion ? 'reduced' : 'full');
      ensureStyleTag().textContent = buildCSS(state);
      markProfileShells();
      const ov = ensureOverlay();
      // Гарантируем, что overlay в DOM после SPA-навигации
      if (ov && !ov.isConnected && document.body) {
        document.body.prepend(ov);
      }
    });
  }

  // Периодическая страховка темы после SPA / перерисовки
  let themeGuardTimer = 0;
  const scheduleThemeGuard = () => {
    if (!state.enabled) return;
    if (themeGuardTimer) return;
    themeGuardTimer = setTimeout(() => {
      themeGuardTimer = 0;
      if (!state.enabled) return;
      const html = document.documentElement;
      if (html.getAttribute('data-fear-theme') !== 'on') {
        applyTheme();
        return;
      }
      const style = document.getElementById(STYLE_ID);
      if (!style || !style.textContent) applyTheme();
      else {
        const ov = document.getElementById(OVERLAY_ID);
        if (!ov || !ov.isConnected) applyTheme();
        else markProfileShells();
      }
    }, 120);
  };

  if (typeof MutationObserver !== 'undefined') {
    const bootThemeGuard = () => {
      const root = document.body || document.documentElement;
      if (!root || root.__fearThemeGuard) return;
      root.__fearThemeGuard = true;
      new MutationObserver(scheduleThemeGuard).observe(root, { childList: true, subtree: false });
    };
    if (document.body) bootThemeGuard();
    else document.addEventListener('DOMContentLoaded', bootThemeGuard, { once: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.enabled) applyTheme();
  });
  window.addEventListener('pageshow', () => { if (state.enabled) applyTheme(); });

  // ---------- UI helpers ----------
  function showToast(text, kind) {
    let host = document.getElementById(TOAST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = TOAST_ID;
      host.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;flex-direction:column;gap:8px;pointer-events:none;';
      document.documentElement.appendChild(host);
    }
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `
      padding:9px 16px;border-radius:10px;font:600 13px/1.3 system-ui,sans-serif;
      color:#fff;background:${kind === 'error' ? '#c0435a' : '#2f3448'};
      box-shadow:0 8px 24px rgba(0,0,0,.35);opacity:0;transform:translateY(-6px);
      transition:opacity .18s ease, transform .18s ease;
    `;
    host.appendChild(el);
    requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'translateY(0)'; });
    setTimeout(() => {
      el.style.opacity = '0'; el.style.transform = 'translateY(-6px)';
      setTimeout(() => el.remove(), 200);
    }, 2200);
  }

  function injectModalStyles() {
    if (document.getElementById('fear-site-theme-modal-style')) return;
    const tag = document.createElement('style');
    tag.id = 'fear-site-theme-modal-style';
    tag.textContent = `
    #${BACKDROP_ID}{
      position: fixed; inset: 0; z-index: 2147483600;
      background: rgba(6,7,12,0.55);
      backdrop-filter: blur(4px);
      display: flex; align-items: center; justify-content: center;
      opacity: 0; transition: opacity .16s ease;
      font: 400 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    #${BACKDROP_ID}.fear-open{ opacity: 1; }
    #${MODAL_ID}{
      width: min(560px, 92vw);
      max-height: min(680px, 88vh);
      display: flex; flex-direction: column;
      background: linear-gradient(180deg, #171a26 0%, #12141d 100%);
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 18px;
      box-shadow: 0 24px 64px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.02) inset;
      color: #e8eaf0;
      transform: translateY(10px) scale(.98);
      transition: transform .18s ease;
      overflow: hidden;
    }
    #${BACKDROP_ID}.fear-open #${MODAL_ID}{ transform: translateY(0) scale(1); }
    .fst-head{
      display:flex; align-items:center; justify-content:space-between;
      padding: 16px 18px; border-bottom: 1px solid rgba(255,255,255,0.06);
      flex-shrink: 0;
    }
    .fst-title{ display:flex; align-items:center; gap:10px; font-weight:700; font-size:15px; }
    .fst-title .fst-dot{ width:9px; height:9px; border-radius:50%; background: var(--fp-accent, #7c6cff); box-shadow: 0 0 10px var(--fp-accent, #7c6cff); }
    .fst-close{
      width: 30px; height: 30px; border-radius: 9px; border: none; cursor: pointer;
      background: rgba(255,255,255,0.06); color: #aab0c2; font-size: 16px;
      display:flex; align-items:center; justify-content:center; transition: background .12s, color .12s;
    }
    .fst-close:hover{ background: rgba(255,255,255,0.12); color:#fff; }
    .fst-body{ padding: 16px 18px 6px; overflow-y: auto; }
    .fst-row{ display:flex; align-items:center; justify-content:space-between; margin-bottom: 14px; }
    .fst-row-label{ font-size: 13px; color:#c7cbdb; }
    .fst-row-sub{ font-size: 11.5px; color:#7c8199; margin-top: 2px; }
    .fst-switch{ position:relative; width:40px; height:22px; flex-shrink:0; }
    .fst-switch input{ opacity:0; width:0; height:0; position:absolute; }
    .fst-switch .fst-track{
      position:absolute; inset:0; background: rgba(255,255,255,0.12); border-radius: 999px; cursor:pointer; transition: background .15s;
    }
    .fst-switch .fst-track::after{
      content:""; position:absolute; width:16px; height:16px; left:3px; top:3px; border-radius:50%;
      background:#fff; transition: transform .15s;
    }
    .fst-switch input:checked + .fst-track{ background: #7c6cff; }
    .fst-switch input:checked + .fst-track::after{ transform: translateX(20px); }
    .fst-section-title{ font-size:12px; font-weight:700; letter-spacing:.03em; text-transform:uppercase; color:#8b93a7; margin: 18px 0 10px; }
    .fst-presets{ display:grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap: 10px; }
    .fst-preset{
      position:relative; border-radius: 12px; padding: 10px; cursor:pointer;
      border: 1.5px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.03);
      transition: border-color .12s, transform .12s;
    }
    .fst-preset:hover{ transform: translateY(-1px); }
    .fst-preset.fear-active{ border-color: var(--fp-accent, #7c6cff); }
    .fst-swatch{ height: 34px; border-radius: 8px; margin-bottom: 8px; }
    .fst-preset-name{ font-size:12px; font-weight:600; color:#dfe2ee; }
    .fst-custom-grid{ display:grid; grid-template-columns: repeat(2, 1fr); gap: 10px 14px; }
    .fst-color-field{ display:flex; align-items:center; gap:9px; }
    .fst-color-field input[type="color"]{
      width: 30px; height: 30px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.1);
      background: none; cursor: pointer; padding: 0; flex-shrink:0;
    }
    .fst-color-field label{ font-size: 12px; color:#aab0c2; }
    .fst-slider-row{ margin-bottom: 14px; }
    .fst-slider-row .fst-slider-top{ display:flex; justify-content:space-between; font-size:12px; color:#aab0c2; margin-bottom:6px; }
    .fst-slider-row input[type="range"]{ width:100%; accent-color: #7c6cff; }
    .fst-bgimg-row{ display:flex; gap:8px; margin-bottom: 10px; }
    .fst-input{
      flex:1; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 9px; padding: 8px 10px; color:#e8eaf0; font-size:12.5px;
    }
    .fst-btn{
      border: 1px solid rgba(255,255,255,0.09); border-radius:9px; padding: 8px 13px; font-size:12.5px; font-weight:600; cursor:pointer;
      background: rgba(255,255,255,0.07); color:#dfe2ee;
      transition: background .15s, border-color .15s, color .15s;
      font-family: inherit;
    }
    .fst-btn:hover{ background: rgba(255,255,255,0.13); border-color: rgba(255,255,255,0.16); }
    .fst-btn.fst-primary{ background: #7c6cff; color:#fff; border-color: rgba(140,120,255,0.5); }
    .fst-btn.fst-primary:hover{ background: #8f81ff; border-color: rgba(160,140,255,0.6); }
    .fst-btn.fst-danger{ background: rgba(224,90,110,0.12); color:#f19aa8; border-color: rgba(224,90,110,0.22); }
    .fst-btn.fst-danger:hover{ background: rgba(224,90,110,0.22); border-color: rgba(224,90,110,0.38); color:#ffb3be; }
    .fst-foot{
      display:flex; justify-content:space-between; gap:10px; padding: 14px 18px; border-top: 1px solid rgba(255,255,255,0.06); flex-shrink:0;
    }
    .fst-foot-group{ display:flex; gap:8px; }
    .fst-hint{ font-size:11.5px; color:#6f7488; margin-top:10px; line-height:1.5; }
    .fst-hidden{ display:none !important; }
    `;
    document.head.appendChild(tag);
  }

  // ---------- Модалка ----------
  function buildModal() {
    injectModalStyles();
    const backdrop = document.createElement('div');
    backdrop.id = BACKDROP_ID;
    backdrop.innerHTML = `
      <div id="${MODAL_ID}" role="dialog" aria-modal="true" aria-label="Кастомизация сайта">
        <div class="fst-head">
          <div class="fst-title"><span class="fst-dot"></span>Fear Studio · Кастомизация сайта</div>
          <button type="button" class="fst-close" id="fst-close-btn" aria-label="Закрыть">✕</button>
        </div>
        <div class="fst-body">
          <div class="fst-row">
            <div>
              <div class="fst-row-label">Включить кастомную тему</div>
              <div class="fst-row-sub">Перекрашивает фон сайта в выбранную палитру</div>
            </div>
            <label class="fst-switch">
              <input type="checkbox" id="fst-enabled" />
              <span class="fst-track"></span>
            </label>
          </div>

          <div id="fst-theme-block">
            <div class="fst-section-title">Пресеты</div>
            <div class="fst-presets" id="fst-presets"></div>

            <div class="fst-section-title">Свой стиль</div>
            <div class="fst-custom-grid" id="fst-custom-grid"></div>

            <div class="fst-slider-row" style="margin-top:14px;">
              <div class="fst-slider-top"><span>Скругление углов</span><span id="fst-radius-val">14px</span></div>
              <input type="range" id="fst-radius" min="0" max="28" step="1" />
            </div>
            <div class="fst-slider-row">
              <div class="fst-slider-top"><span>Размытие (Glass Blur)</span><span id="fst-blur-val">12px</span></div>
              <input type="range" id="fst-blur" min="0" max="18" step="1" />
            </div>
            <div class="fst-slider-row">
              <div class="fst-slider-top"><span>Плотность поверхностей</span><span id="fst-surface-opacity-val">78%</span></div>
              <input type="range" id="fst-surface-opacity" min="45" max="96" step="1" />
            </div>
            <div class="fst-slider-row">
              <div class="fst-slider-top"><span>Свечение акцента</span><span id="fst-glow-val">18px</span></div>
              <input type="range" id="fst-glow" min="0" max="60" step="1" />
            </div>

            <div class="fst-section-title">Верхняя навигация</div>
            <div class="fst-slider-row">
              <div class="fst-slider-top"><span>Прозрачность панели</span><span id="fst-nav-opacity-val">76%</span></div>
              <input type="range" id="fst-nav-opacity" min="45" max="96" step="1" />
            </div>
            <div class="fst-slider-row">
              <div class="fst-slider-top"><span>Blur навигации</span><span id="fst-nav-blur-val">18px</span></div>
              <input type="range" id="fst-nav-blur" min="0" max="32" step="1" />
            </div>
            <div class="fst-row">
              <div>
                <div class="fst-row-label">Акцент активного раздела</div>
                <div class="fst-row-sub">Подсветка текущего пункта цветом темы</div>
              </div>
              <label class="fst-switch">
                <input type="checkbox" id="fst-nav-accent" />
                <span class="fst-track"></span>
              </label>
            </div>
            <div class="fst-row">
              <div>
                <div class="fst-row-label">Компактная навигация</div>
                <div class="fst-row-sub">Меньше высота и отступы верхней панели</div>
              </div>
              <label class="fst-switch">
                <input type="checkbox" id="fst-nav-compact" />
                <span class="fst-track"></span>
              </label>
            </div>

            <div class="fst-row">
              <div>
                <div class="fst-row-label">Glassmorphism</div>
                <div class="fst-row-sub">Полупрозрачные карточки и панели с блюром</div>
              </div>
              <label class="fst-switch">
                <input type="checkbox" id="fst-glass" />
                <span class="fst-track"></span>
              </label>
            </div>
            <div class="fst-row">
              <div>
                <div class="fst-row-label">Шум (noise texture)</div>
                <div class="fst-row-sub">Лёгкая фактура поверх фона</div>
              </div>
              <label class="fst-switch">
                <input type="checkbox" id="fst-noise" />
                <span class="fst-track"></span>
              </label>
            </div>
            <div class="fst-row">
              <div>
                <div class="fst-row-label">Уменьшить анимации</div>
                <div class="fst-row-sub">Меньше эффектов для слабых устройств</div>
              </div>
              <label class="fst-switch">
                <input type="checkbox" id="fst-reduce-motion" />
                <span class="fst-track"></span>
              </label>
            </div>

            <div class="fst-section-title">Фоновое изображение</div>
            <div class="fst-bgimg-row">
              <input type="text" class="fst-input" id="fst-bg-url" placeholder="https://... или вставьте ссылку" />
              <button type="button" class="fst-btn" id="fst-bg-upload-btn">Файл…</button>
              <input type="file" id="fst-bg-file" accept="image/*" class="fst-hidden" />
            </div>
            <div class="fst-slider-row">
              <div class="fst-slider-top"><span>Непрозрачность фона</span><span id="fst-opacity-val">35%</span></div>
              <input type="range" id="fst-opacity" min="0" max="100" step="1" />
            </div>
            <button type="button" class="fst-btn fst-danger" id="fst-bg-clear" style="margin-bottom:6px;">Убрать фоновое изображение</button>

            <div class="fst-hint">Тема применяется мгновенно и синхронизируется на всех открытых вкладках fearproject.ru. Изменения сохраняются автоматически.</div>
          </div>
        </div>
        <div class="fst-foot">
          <div class="fst-foot-group">
            <button type="button" class="fst-btn" id="fst-export">Экспорт</button>
            <button type="button" class="fst-btn" id="fst-import">Импорт</button>
            <input type="file" id="fst-import-file" accept="application/json" class="fst-hidden" />
          </div>
          <div class="fst-foot-group">
            <button type="button" class="fst-btn fst-danger" id="fst-reset">Сбросить</button>
            <button type="button" class="fst-btn fst-primary" id="fst-done">Готово</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    // Пресеты
    const presetsHost = backdrop.querySelector('#fst-presets');
    Object.keys(PRESETS).forEach((key) => {
      const p = PRESETS[key];
      const card = document.createElement('div');
      card.className = 'fst-preset';
      card.dataset.preset = key;
      card.innerHTML = `
        <div class="fst-swatch" style="background: linear-gradient(135deg, ${p.vars.bg}, ${p.vars.card} 55%, ${p.accentSwatch});"></div>
        <div class="fst-preset-name">${p.title}</div>
      `;
      card.addEventListener('click', () => {
        state.preset = key;
        state.vars = { ...PRESETS[key].vars };
        state.enabled = true;
        persistAndApply();
        refreshModalUI();
      });
      presetsHost.appendChild(card);
    });

    // Custom color fields
    const grid = backdrop.querySelector('#fst-custom-grid');
    const colorLabels = {
      bg: 'Фон', surface: 'Поверхность', card: 'Карточки', border: 'Обводка',
      text: 'Текст', muted: 'Второстепенный', accent: 'Акцент', accentHover: 'Акцент (hover)',
    };
    VAR_KEYS.forEach((key) => {
      const wrap = document.createElement('div');
      wrap.className = 'fst-color-field';
      const isRgba = key === 'border';
      wrap.innerHTML = `
        <input type="color" id="fst-color-${key}" ${isRgba ? '' : ''} />
        <label for="fst-color-${key}">${colorLabels[key]}</label>
      `;
      grid.appendChild(wrap);
      const input = wrap.querySelector('input');
      const onColor = debounce(() => {
        state.preset = 'custom';
        state.vars[key] = input.value;
        state.enabled = true;
        persistAndApply();
        highlightActivePreset();
      }, 70);
      input.addEventListener('input', onColor);
    });

    wireModalEvents(backdrop);
    return backdrop;
  }

  function rgbaToHex(val) {
    // Для отображения в <input type=color>, который принимает только hex.
    if (!val) return '#000000';
    if (val.startsWith('#')) return val.length === 7 ? val : '#000000';
    const m = val.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (!m) return '#000000';
    const toHex = (n) => Number(n).toString(16).padStart(2, '0');
    return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
  }

  function highlightActivePreset() {
    const host = document.getElementById(MODAL_ID);
    if (!host) return;
    host.querySelectorAll('.fst-preset').forEach((el) => {
      el.classList.toggle('fear-active', el.dataset.preset === state.preset);
    });
  }

  function refreshModalUI() {
    const host = document.getElementById(MODAL_ID);
    if (!host) return;
    host.querySelector('#fst-enabled').checked = !!state.enabled;
    host.querySelector('#fst-theme-block').classList.toggle('fst-hidden', !state.enabled);
    host.querySelector('#fst-glass').checked = !!state.glass;
    host.querySelector('#fst-noise').checked = !!state.noise;
    host.querySelector('#fst-radius').value = state.radius;
    host.querySelector('#fst-radius-val').textContent = `${state.radius}px`;
    host.querySelector('#fst-blur').value = state.blur;
    host.querySelector('#fst-blur-val').textContent = `${state.blur}px`;
    host.querySelector('#fst-surface-opacity').value = state.surfaceOpacity;
    host.querySelector('#fst-surface-opacity-val').textContent = `${state.surfaceOpacity}%`;
    host.querySelector('#fst-glow').value = state.glow;
    host.querySelector('#fst-glow-val').textContent = `${state.glow}px`;
    host.querySelector('#fst-nav-opacity').value = state.navOpacity;
    host.querySelector('#fst-nav-opacity-val').textContent = `${state.navOpacity}%`;
    host.querySelector('#fst-nav-blur').value = state.navBlur;
    host.querySelector('#fst-nav-blur-val').textContent = `${state.navBlur}px`;
    host.querySelector('#fst-nav-accent').checked = !!state.navAccent;
    host.querySelector('#fst-nav-compact').checked = !!state.navCompact;
    host.querySelector('#fst-opacity').value = Math.round(state.bgOpacity * 100);
    host.querySelector('#fst-opacity-val').textContent = `${Math.round(state.bgOpacity * 100)}%`;
    host.querySelector('#fst-reduce-motion').checked = !!state.reduceMotion;
    host.querySelector('#fst-bg-url').value = (state.bgImage && !state.bgImage.startsWith('data:')) ? state.bgImage : '';
    VAR_KEYS.forEach((key) => {
      const input = host.querySelector(`#fst-color-${key}`);
      if (input) input.value = rgbaToHex(state.vars[key]);
    });
    highlightActivePreset();
  }

  function persistAndApply() {
    saveState();
    applyTheme();
  }

  function wireModalEvents(backdrop) {
    const $ = (sel) => backdrop.querySelector(sel);

    $('#fst-close-btn').addEventListener('click', closeModal);
    $('#fst-done').addEventListener('click', closeModal);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) closeModal(); });

    $('#fst-enabled').addEventListener('change', (e) => {
      state.enabled = !!e.target.checked;
      $('#fst-theme-block').classList.toggle('fst-hidden', !state.enabled);
      persistAndApply();
    });

    $('#fst-glass').addEventListener('change', (e) => {
      state.glass = !!e.target.checked;
      persistAndApply();
    });
    $('#fst-noise').addEventListener('change', (e) => {
      state.noise = !!e.target.checked;
      persistAndApply();
    });

    const onRadius = debounce(() => {
      state.radius = Number($('#fst-radius').value);
      persistAndApply();
    }, 60);
    $('#fst-radius').addEventListener('input', () => {
      $('#fst-radius-val').textContent = `${$('#fst-radius').value}px`;
      onRadius();
    });

    const onBlur = debounce(() => {
      state.blur = Number($('#fst-blur').value);
      persistAndApply();
    }, 60);
    $('#fst-blur').addEventListener('input', () => {
      $('#fst-blur-val').textContent = `${$('#fst-blur').value}px`;
      onBlur();
    });

    const onSurfaceOpacity = debounce(() => {
      state.surfaceOpacity = Number($('#fst-surface-opacity').value);
      persistAndApply();
    }, 60);
    $('#fst-surface-opacity').addEventListener('input', () => {
      $('#fst-surface-opacity-val').textContent = `${$('#fst-surface-opacity').value}%`;
      onSurfaceOpacity();
    });

    const onGlow = debounce(() => {
      state.glow = Number($('#fst-glow').value);
      persistAndApply();
    }, 60);
    $('#fst-glow').addEventListener('input', () => {
      $('#fst-glow-val').textContent = `${$('#fst-glow').value}px`;
      onGlow();
    });

    const onNavOpacity = debounce(() => {
      state.navOpacity = Number($('#fst-nav-opacity').value);
      persistAndApply();
    }, 60);
    $('#fst-nav-opacity').addEventListener('input', () => {
      $('#fst-nav-opacity-val').textContent = `${$('#fst-nav-opacity').value}%`;
      onNavOpacity();
    });

    const onNavBlur = debounce(() => {
      state.navBlur = Number($('#fst-nav-blur').value);
      persistAndApply();
    }, 60);
    $('#fst-nav-blur').addEventListener('input', () => {
      $('#fst-nav-blur-val').textContent = `${$('#fst-nav-blur').value}px`;
      onNavBlur();
    });

    $('#fst-nav-accent').addEventListener('change', (e) => {
      state.navAccent = !!e.target.checked;
      persistAndApply();
    });
    $('#fst-nav-compact').addEventListener('change', (e) => {
      state.navCompact = !!e.target.checked;
      persistAndApply();
    });

    $('#fst-reduce-motion').addEventListener('change', (e) => {
      state.reduceMotion = !!e.target.checked;
      persistAndApply();
    });

    const onOpacity = debounce(() => {
      state.bgOpacity = Number($('#fst-opacity').value) / 100;
      persistAndApply();
    }, 60);
    $('#fst-opacity').addEventListener('input', () => {
      $('#fst-opacity-val').textContent = `${$('#fst-opacity').value}%`;
      onOpacity();
    });

    const onBgUrl = debounce(() => {
      const val = $('#fst-bg-url').value.trim();
      state.bgImage = val || null;
      persistAndApply();
    }, 250);
    $('#fst-bg-url').addEventListener('input', onBgUrl);

    $('#fst-bg-upload-btn').addEventListener('click', () => $('#fst-bg-file').click());
    $('#fst-bg-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > MAX_IMAGE_BYTES) {
        showToast('Файл слишком большой (макс. ~3МБ), используйте ссылку', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        state.bgImage = String(reader.result);
        persistAndApply();
        refreshModalUI();
        showToast('Фон загружен', 'success');
      };
      reader.onerror = () => showToast('Не удалось прочитать файл', 'error');
      reader.readAsDataURL(file);
    });

    $('#fst-bg-clear').addEventListener('click', () => {
      state.bgImage = null;
      persistAndApply();
      refreshModalUI();
    });

    $('#fst-reset').addEventListener('click', () => {
      state = deepClone(DEFAULT_STATE);
      persistAndApply();
      refreshModalUI();
      showToast('Тема сброшена');
    });

    $('#fst-export').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
        showToast('Тема скопирована в буфер (JSON)');
      } catch (_) {
        showToast('Не удалось скопировать', 'error');
      }
    });

    $('#fst-import').addEventListener('click', () => $('#fst-import-file').click());
    $('#fst-import-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          state = normalizeState(parsed);
          persistAndApply();
          refreshModalUI();
          showToast('Тема импортирована', 'success');
        } catch (_) {
          showToast('Некорректный файл темы', 'error');
        }
      };
      reader.readAsText(file);
    });
  }

  function openModal() {
    let backdrop = document.getElementById(BACKDROP_ID);
    if (!backdrop) backdrop = buildModal();
    refreshModalUI();
    requestAnimationFrame(() => backdrop.classList.add('fear-open'));
    modalOpen = true;
    document.addEventListener('keydown', onEscKey, true);
  }

  function closeModal() {
    const backdrop = document.getElementById(BACKDROP_ID);
    if (!backdrop) { modalOpen = false; return; }
    backdrop.classList.remove('fear-open');
    modalOpen = false;
    document.removeEventListener('keydown', onEscKey, true);
    setTimeout(() => { if (!modalOpen) backdrop.remove(); }, 180);
  }

  function onEscKey(e) {
    if (e.key === 'Escape') closeModal();
  }

  function toggleModal() {
    if (modalOpen) closeModal();
    else openModal();
  }

  // Быстрый доступ к перенесённой теме без отдельной кнопки в popup.
  document.addEventListener('keydown', (event) => {
    if (event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey && String(event.key).toLowerCase() === 'y') {
      event.preventDefault();
      toggleModal();
    }
  }, true);

  window.__fearSiteThemeToggle = toggleModal;
  window.__fearSiteThemeClose = closeModal;
  window.__fearSiteThemeOpen = openModal;

  // ---------- Инициализация ----------
  // 1) Синхронно из localStorage — тема без вспышки и без ожидания storage API
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state = normalizeState(parsed);
        applyTheme();
      }
    }
  } catch (_) {}

  // 2) chrome.storage — источник истины (может уточнить state)
  loadState().then((loaded) => {
    state = loaded;
    applyTheme();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  });
})();
