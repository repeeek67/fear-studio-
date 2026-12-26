(() => {
  "use strict";

  const KEY = "fearSettings";
  const PRESETS_KEY = "fearPresets";
  const BG_LOCAL_KEY = "fearBgImage";
  const CATALOG = (window.FEAR_THEMES && window.FEAR_THEMES.THEMES) || {
    default: {
      name: "Оригинал FEAR",
      hint: "Фирменные цвета сайта",
      colors: { bg: "#0F0E19", surface: "#1B1A25", surface2: "#28263C", accent: "#4D70EF", text: "#ffffff", text2: "#A5ACC7" }
    }
  };

  const ANIMATED_NAMES = ["none", "aurora", "neon", "stars", "lava", "grid", "breeze"];

  const FEATURE_DEFAULTS = {
    altBoxes: true,
    summary: true,
    spamPills: true,
    roleBadges: true,
    anticheat: true
  };
  const FEATURE_INPUTS = {
    altBoxes: "featAlts",
    summary: "featSummary",
    spamPills: "featSpam",
    roleBadges: "featRoles",
    anticheat: "featAnticheat"
  };

  const FONTS = [
    "Inter", "Roboto", "Montserrat", "Manrope", "Open Sans", "Rubik",
    "Comfortaa", "PT Sans", "Exo 2", "Unbounded", "Oswald", "Nunito",
    "Russo One", "Press Start 2P", "Segoe UI", "Arial", "Tahoma", "Trebuchet MS"
  ];

  const DEFAULT_SETTINGS = {
    enabled: true,
    preset: "default",
    colors: Object.assign({}, CATALOG.default.colors),
    fontSize: 14,
    bgImage: "",
    bgDim: 40,
    fontFamily: "original",
    headingFont: "original",
    glass: false,
    animation: "none",
    features: Object.assign({}, FEATURE_DEFAULTS),
    customCSS: ""
  };

  // ---------- Storage (chrome.storage with graceful preview fallback) ----------
  const hasChromeStorage = typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync && chrome.storage.local;
  const memoryStore = { sync: {}, local: {} };
  const storage = {
    get(area, keys) {
      if (hasChromeStorage) {
        return new Promise((resolve) => {
          chrome.storage[area].get(keys, (data) => {
            void chrome.runtime.lastError;
            resolve(data || {});
          });
        });
      }
      const out = {};
      const list = Array.isArray(keys) ? keys : [keys];
      list.forEach((k) => {
        const raw = memoryStore[area][k];
        if (raw !== undefined) out[k] = raw;
      });
      return Promise.resolve(out);
    },
    set(area, obj) {
      if (hasChromeStorage) {
        return new Promise((resolve, reject) => {
          chrome.storage[area].set(obj, () => {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message || "Ошибка сохранения"));
            else resolve();
          });
        });
      }
      Object.assign(memoryStore[area], obj);
      return Promise.resolve();
    },
    remove(area, keys) {
      if (hasChromeStorage) {
        return new Promise((resolve) => {
          chrome.storage[area].remove(keys, () => { void chrome.runtime.lastError; resolve(); });
        });
      }
      (Array.isArray(keys) ? keys : [keys]).forEach((k) => delete memoryStore[area][k]);
      return Promise.resolve();
    }
  };

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);
  const els = {
    app: $("app"),
    enabled: $("enabled"),
    powerState: $("powerState"),
    pvWindow: $("pvWindow"),
    activeThemeName: $("activeThemeName"),
    randomTheme: $("randomTheme"),
    themeGrid: $("themeGrid"),
    themeCount: $("themeCount"),
    themeFilters: $("themeFilters"),
    preset: $("preset"),
    presetName: $("presetName"),
    savePreset: $("savePreset"),
    deletePreset: $("deletePreset"),
    cBg: $("c-bg"), cSurface: $("c-surface"), cSurface2: $("c-surface2"),
    cAccent: $("c-accent"), cText: $("c-text"), cText2: $("c-text2"),
    fontSize: $("fontSize"), fontSizeVal: $("fontSizeVal"),
    fontFamily: $("fontFamily"), headingFont: $("headingFont"),
    glass: $("glass"),
    bgPreview: $("bgPreview"), bgPreviewLabel: $("bgPreviewLabel"), bgModeNote: $("bgModeNote"),
    bgImage: $("bgImage"), bgFileBtn: $("bgFileBtn"), bgClearBtn: $("bgClearBtn"), bgFile: $("bgFile"),
    bgDim: $("bgDim"), bgDimVal: $("bgDimVal"),
    customCSS: $("customCSS"),
    exportBtn: $("exportBtn"), importBtn: $("importBtn"), importFile: $("importFile"),
    status: $("status"), reset: $("reset"), openSite: $("openSite"),
    featAlts: $("featAlts"), featSummary: $("featSummary"), featSpam: $("featSpam"),
    featRoles: $("featRoles"), featAnticheat: $("featAnticheat"),
    dailyBans: $("dailyBans"), dailyMutes: $("dailyMutes"), dailyNote: $("dailyNote"), dailyRefresh: $("dailyRefresh"),
    masterNote: $("masterNote")
  };

  // Просим background перерегистрировать content-скрипты после смены
  // главного выключателя (когда выключено — они вообще не внедряются).
  function syncContentScripts() {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.sendMessage === "function") {
          chrome.runtime.sendMessage({ type: "FEAR_SYNC_SCRIPTS" }, () => {
            void chrome.runtime.lastError;
            resolve();
          });
          return;
        }
      } catch (_) {}
      resolve();
    });
  }

  const COLOR_INPUTS = {
    bg: { input: els.cBg, hex: $("hex-bg") },
    surface: { input: els.cSurface, hex: $("hex-surface") },
    surface2: { input: els.cSurface2, hex: $("hex-surface2") },
    accent: { input: els.cAccent, hex: $("hex-accent") },
    text: { input: els.cText, hex: $("hex-text") },
    text2: { input: els.cText2, hex: $("hex-text2") }
  };

  let settings = cloneDefaultSettings();
  let customPresets = {};
  let bgLocalActive = false;
  let bgLocalData = "";
  let statusTimer = null;
  let saveTimer = null;
  let themeFilter = "all";

  function themeMatchesFilter(theme) {
    if (!theme || themeFilter === "all") return true;
    if (themeFilter === "animated") return !!theme.animated;
    const isLight = theme.mood === "light";
    return themeFilter === "light" ? isLight : !isLight;
  }
  function normalizeAnimationName(value) {
    return ANIMATED_NAMES.includes(value) ? value : "none";
  }

  function openExternalUrl(url) {
    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.create) chrome.tabs.create({ url });
    else window.open(url, "_blank", "noopener");
  }

  // ---------- Статистика за сегодня: баны и муты ----------
  function countTodayPunishments(list) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() / 1000;
    let bans = 0, mutes = 0;
    (Array.isArray(list) ? list : []).forEach((item) => {
      const ts = Number(item && item.created);
      if (!Number.isFinite(ts) || ts < start || ts >= end) return;
      const type = Number(item.type);
      if (type === 0) bans += 1;
      else if (type === 1 || type === 2) mutes += 1;
    });
    return { ok: true, bans, mutes, total: bans + mutes };
  }
  function requestTabDailyStats(force) {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.tabs || !chrome.tabs.query || !chrome.tabs.sendMessage) return resolve(null);
      try {
        chrome.tabs.query({ url: "https://fearproject.ru/*" }, (tabs) => {
          void chrome.runtime.lastError;
          const list = Array.isArray(tabs) ? tabs : [];
          if (!list.length) return resolve(null);
          const active = list.find((tab) => tab.active);
          const ordered = active ? [active].concat(list.filter((tab) => tab !== active)) : list;
          let index = 0;
          const tryNext = () => {
            if (index >= ordered.length) return resolve(null);
            const tab = ordered[index++];
            try {
              chrome.tabs.sendMessage(tab.id, { type: "FEAR_GET_DAILY_STATS", force: !!force }, (resp) => {
                void chrome.runtime.lastError;
                if (resp && resp.ok) return resolve(resp);
                tryNext();
              });
            } catch (_) { tryNext(); }
          };
          tryNext();
        });
      } catch (_) { resolve(null); }
    });
  }
  async function requestDailyStatsViaBackground(force) {
    const url = "https://fearproject.ru/api/admin/punishments/my?type=0";
    try {
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        const resp = await new Promise((resolve) => {
          chrome.runtime.sendMessage({ type: "FEAR_FETCH", url, noCache: true }, (res) => {
            void chrome.runtime.lastError;
            resolve(res || null);
          });
        });
        if (resp && resp.ok) {
          const data = resp.data;
          const list = Array.isArray(data) ? data : (Array.isArray(data && data.items) ? data.items : []);
          return countTodayPunishments(list);
        }
        if (resp && (resp.status === 401 || resp.status === 403)) return { ok: false, status: resp.status };
      }
    } catch (_) {}
    try {
      const res = await fetch(url, { credentials: "include", cache: "no-store" });
      if (!res.ok) return { ok: false, status: res.status };
      const data = await res.json();
      const list = Array.isArray(data) ? data : (Array.isArray(data && data.items) ? data.items : []);
      return countTodayPunishments(list);
    } catch (_) {
      return { ok: false };
    }
  }
  async function loadDailyStats(force) {
    if (!els.dailyBans || !els.dailyMutes) return;
    if (els.dailyNote) els.dailyNote.textContent = "загружаем…";
    let result = await requestTabDailyStats(force);
    if (!result || !result.ok) result = await requestDailyStatsViaBackground(force);
    if (result && result.ok) {
      els.dailyBans.textContent = String(result.bans);
      els.dailyMutes.textContent = String(result.mutes);
      const time = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
      if (els.dailyNote) els.dailyNote.textContent = "за сегодня · обновлено в " + time;
    } else {
      els.dailyBans.textContent = "—";
      els.dailyMutes.textContent = "—";
      if (els.dailyNote) {
        els.dailyNote.textContent = result && (result.status === 401 || result.status === 403)
          ? "нет доступа к списку блокировок"
          : "нет данных — откройте fearproject.ru";
      }
    }
  }

  function cloneDefaultSettings() {
    return {
      enabled: DEFAULT_SETTINGS.enabled,
      preset: DEFAULT_SETTINGS.preset,
      colors: Object.assign({}, DEFAULT_SETTINGS.colors),
      fontSize: DEFAULT_SETTINGS.fontSize,
      bgImage: DEFAULT_SETTINGS.bgImage,
      bgDim: DEFAULT_SETTINGS.bgDim,
      fontFamily: DEFAULT_SETTINGS.fontFamily,
      headingFont: DEFAULT_SETTINGS.headingFont,
      glass: DEFAULT_SETTINGS.glass,
      animation: DEFAULT_SETTINGS.animation,
      features: Object.assign({}, FEATURE_DEFAULTS),
      customCSS: DEFAULT_SETTINGS.customCSS
    };
  }

  function isHexColor(value) {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
  }

  function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  function normalizeSettings(value) {
    const next = cloneDefaultSettings();
    if (!value || typeof value !== "object") return next;
    next.enabled = value.enabled !== false;
    next.preset = typeof value.preset === "string" ? value.preset : next.preset;
    next.fontSize = clampNumber(value.fontSize, 12, 20, next.fontSize);
    next.customCSS = typeof value.customCSS === "string" ? value.customCSS : "";
    next.bgImage = typeof value.bgImage === "string" ? value.bgImage : "";
    next.bgDim = clampNumber(value.bgDim, 0, 80, next.bgDim);
    next.fontFamily = typeof value.fontFamily === "string" ? value.fontFamily : "original";
    next.headingFont = typeof value.headingFont === "string" ? value.headingFont : "original";
    next.glass = value.glass === true;
    next.animation = normalizeAnimationName(value.animation);
    const rawFeatures = value.features && typeof value.features === "object" ? value.features : {};
    Object.keys(FEATURE_DEFAULTS).forEach((key) => {
      next.features[key] = rawFeatures[key] !== false;
    });
    if (value.colors && typeof value.colors === "object") {
      Object.keys(next.colors).forEach((key) => {
        if (isHexColor(value.colors[key])) next.colors[key] = value.colors[key];
      });
    }
    return next;
  }

  function hexToRgba(hex, alpha) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return `rgba(125,140,255,${alpha})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }

  function lighten(hex, amount) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const mix = (c) => Math.round(c + (255 - c) * amount);
    const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255);
    return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  }

  function luminance(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return 0;
    const n = parseInt(m[1], 16);
    const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  }

  function showStatus(text, ok) {
    els.status.textContent = text || "";
    els.status.className = "footer-status" + (text ? (ok ? " ok" : " err") : "");
    clearTimeout(statusTimer);
    if (text) statusTimer = setTimeout(() => { els.status.textContent = ""; els.status.className = "footer-status"; }, 1700);
  }

  // ---------- State <-> UI ----------
  function getState() {
    const urlValue = els.bgImage.value.trim();
    return {
      enabled: els.enabled.checked,
      preset: settings.preset || "custom",
      colors: {
        bg: els.cBg.value,
        surface: els.cSurface.value,
        surface2: els.cSurface2.value,
        accent: els.cAccent.value,
        text: els.cText.value,
        text2: els.cText2.value
      },
      fontSize: Number(els.fontSize.value),
      bgImage: urlValue !== "" ? urlValue : (bgLocalActive ? "local" : ""),
      bgDim: Number(els.bgDim.value),
      fontFamily: els.fontFamily.value,
      headingFont: els.headingFont.value,
      glass: els.glass.checked,
      animation: normalizeAnimationName(settings.animation),
      features: Object.keys(FEATURE_DEFAULTS).reduce((acc, key) => {
        const input = els[FEATURE_INPUTS[key]];
        acc[key] = input ? input.checked : settings.features[key] !== false;
        return acc;
      }, {}),
      customCSS: els.customCSS.value
    };
  }

  function syncStateFromUI() {
    settings = normalizeSettings(getState());
  }

  function save(silent, delay) {
    clearTimeout(saveTimer);
    const doSave = () => {
      syncStateFromUI();
      return storage.set("sync", { [KEY]: settings })
        .then(() => {
          if (!silent) showStatus("Сохранено", true);
          return true;
        })
        .catch((err) => {
          showStatus(err.message || "Не удалось сохранить", false);
          return false;
        });
    };
    if (delay) {
      saveTimer = setTimeout(doSave, delay);
      return Promise.resolve(false);
    }
    return doSave();
  }

  function renderMasterState() {
    const on = els.enabled.checked;
    els.powerState.textContent = on ? "Включено" : "Выключено";
    els.powerState.classList.toggle("on", on);
    if (els.masterNote) {
      els.masterNote.hidden = on;
      els.masterNote.textContent = on
        ? ""
        : "Fear Studio выключен, открытые вкладки fearproject.ru перезагружаются без скриптов расширения. Включить обратно можно переключателем вверху справа.";
    }
  }

  function setSliderFill(input) {
    const min = Number(input.min || 0), max = Number(input.max || 100), val = Number(input.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    input.style.setProperty("--fill", pct + "%");
  }

  function paintPreview() {
    const c = {
      bg: els.cBg.value, surface: els.cSurface.value, surface2: els.cSurface2.value,
      accent: els.cAccent.value, text: els.cText.value, text2: els.cText2.value
    };
    const accent2 = lighten(c.accent, 0.32);
    const onAccent = luminance(c.accent) > 0.5 ? "#0a0b10" : "#ffffff";
    els.app.style.setProperty("--p-accent", c.accent);
    els.app.style.setProperty("--p-accent-2", accent2);
    els.app.style.setProperty("--p-on-accent", onAccent);
    els.app.style.setProperty("--p-glow", hexToRgba(c.accent, 0.42));
    els.pvWindow.style.setProperty("--pv-bg", c.bg);
    els.pvWindow.style.setProperty("--pv-surface", c.surface);
    els.pvWindow.style.setProperty("--pv-surface2", c.surface2);
    els.pvWindow.style.setProperty("--pv-accent", c.accent);
    els.pvWindow.style.setProperty("--pv-text", c.text);
    els.pvWindow.style.setProperty("--pv-text2", c.text2);
    const animName = normalizeAnimationName(settings.animation);
    if (animName !== "none") els.pvWindow.dataset.anim = animName;
    else els.pvWindow.removeAttribute("data-anim");

    const active = CATALOG[settings.preset];
    els.activeThemeName.textContent = active ? active.name : "Своя настройка";
    els.themeGrid.querySelectorAll(".theme-card").forEach((card) => {
      const on = card.dataset.theme === settings.preset;
      card.classList.toggle("is-active", on);
      card.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function paintBgPreview() {
    const url = els.bgImage.value.trim();
    const src = url && /^https?:\/\//i.test(url) ? url : (bgLocalActive && bgLocalData ? bgLocalData : "");
    if (src) {
      els.bgPreview.style.backgroundImage = `url("${src.replace(/"/g, '\\"')}")`;
      els.bgPreviewLabel.textContent = bgLocalActive && !url ? "Фон загружен с ПК" : "Внешний фон";
      els.bgPreviewLabel.style.display = "";
      els.bgModeNote.textContent = bgLocalActive && !url ? "локальный файл" : "по ссылке";
      els.bgPreview.classList.add("has-img");
    } else {
      els.bgPreview.style.backgroundImage = "";
      els.bgPreviewLabel.textContent = "Фон не задан";
      els.bgPreviewLabel.style.display = "";
      els.bgModeNote.textContent = "";
      els.bgPreview.classList.remove("has-img");
    }
    els.bgPreview.style.setProperty("--dim", (Number(els.bgDim.value) / 100).toFixed(2));
  }

  function renderThemeGrid() {
    const allIds = Object.keys(CATALOG);
    const ids = allIds.filter((id) => themeMatchesFilter(CATALOG[id]));
    els.themeCount.textContent = themeFilter === "all"
      ? ids.length + " тем"
      : ids.length + " из " + allIds.length;
    if (els.themeFilters) {
      const filterLabels = { all: "Все", dark: "Тёмные", light: "Светлые", animated: "Анимация" };
      const filterCounts = {
        all: allIds.length,
        dark: allIds.filter((id) => CATALOG[id].mood !== "light").length,
        light: allIds.filter((id) => CATALOG[id].mood === "light").length,
        animated: allIds.filter((id) => !!CATALOG[id].animated).length
      };
      els.themeFilters.querySelectorAll("[data-theme-filter]").forEach((btn) => {
        const key = btn.dataset.themeFilter;
        const on = key === themeFilter;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.textContent = (filterLabels[key] || key) + " · " + (filterCounts[key] != null ? filterCounts[key] : 0);
      });
    }
    els.themeGrid.innerHTML = "";
    ids.forEach((id) => {
      const t = CATALOG[id];
      const c = t.colors;
      const isLight = t.mood === "light";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "theme-card" + (settings.preset === id ? " is-active" : "");
      btn.dataset.theme = id;
      btn.setAttribute("aria-pressed", settings.preset === id ? "true" : "false");
      btn.title = t.name + (t.hint ? " — " + t.hint : "");

      const preview = document.createElement("span");
      preview.className = "theme-preview";
      preview.style.cssText = `--tp-bg:${c.bg};--tp-surface:${c.surface};--tp-surface2:${c.surface2};--tp-accent:${c.accent};--tp-text:${c.text};`;
      if (t.animated) preview.dataset.anim = t.animated;
      preview.innerHTML =
        '<span class="tp-bar"><i class="tp-dot"></i><i class="tp-dot"></i><i class="tp-dot"></i><i class="tp-url"></i></span>' +
        '<span class="tp-body">' +
          '<span class="tp-side"><i class="tp-line accent"></i><i class="tp-line"></i><i class="tp-line"></i><i class="tp-line"></i></span>' +
          '<span class="tp-main">' +
            '<span class="tp-cards">' +
              '<span class="tp-card"><i class="tp-chip"></i><i class="tp-chip dim"></i></span>' +
              '<span class="tp-card feature"><i class="tp-chip"></i><i class="tp-chip dim"></i></span>' +
              '<span class="tp-card"><i class="tp-chip"></i><i class="tp-chip dim"></i></span>' +
            '</span>' +
            '<i class="tp-btn"></i>' +
          '</span>' +
        '</span>';
      const check = document.createElement("span");
      check.className = "theme-check";
      check.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4.5 4.5L19 7"/></svg>';
      const activeTag = document.createElement("span");
      activeTag.className = "theme-active-tag";
      activeTag.textContent = "Выбрана";
      preview.append(check, activeTag);

      const info = document.createElement("span");
      info.className = "theme-info";
      const nameRow = document.createElement("span");
      nameRow.className = "theme-name-row";
      const name = document.createElement("span");
      name.className = "theme-name";
      name.textContent = t.name;
      const mood = document.createElement("span");
      mood.className = "theme-mood theme-mood--" + (isLight ? "light" : "dark");
      mood.textContent = isLight ? "Светлая" : "Тёмная";
      nameRow.append(name, mood);
      const hint = document.createElement("span");
      hint.className = "theme-hint";
      const baseHint = t.hint || (isLight ? "Светлая тема" : "Тёмная тема");
      hint.textContent = (t.animated ? "✦ " : "") + baseHint;
      info.append(nameRow, hint);

      btn.append(preview, info);
      btn.addEventListener("click", () => applyThemePreset(id));
      els.themeGrid.appendChild(btn);
    });
  }

  function rebuildPresetOptions() {
    els.preset.innerHTML = "";
    const builtInGroup = document.createElement("optgroup");
    builtInGroup.label = "Встроенные темы";
    Object.keys(CATALOG).forEach((id) => {
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = CATALOG[id].name;
      builtInGroup.appendChild(opt);
    });
    els.preset.appendChild(builtInGroup);

    const customIds = Object.keys(customPresets);
    if (customIds.length) {
      const customGroup = document.createElement("optgroup");
      customGroup.label = "Мои пресеты";
      customIds.forEach((id) => {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = customPresets[id].name;
        customGroup.appendChild(opt);
      });
      els.preset.appendChild(customGroup);
    }

    const custom = document.createElement("option");
    custom.value = "custom";
    custom.disabled = true;
    custom.textContent = "Свои изменения";
    els.preset.appendChild(custom);

    if (settings.preset && (CATALOG[settings.preset] || customPresets[settings.preset] || settings.preset === "custom")) {
      els.preset.value = settings.preset;
    } else {
      els.preset.value = "custom";
    }
  }

  function render() {
    els.enabled.checked = settings.enabled;
    renderMasterState();
    els.app.style.opacity = "1";

    Object.keys(COLOR_INPUTS).forEach((key) => {
      const value = settings.colors[key];
      COLOR_INPUTS[key].input.value = value;
      COLOR_INPUTS[key].hex.textContent = String(value).toUpperCase();
    });
    els.fontSize.value = String(settings.fontSize);
    els.fontSizeVal.textContent = settings.fontSize + "px";
    setSliderFill(els.fontSize);
    els.fontFamily.value = settings.fontFamily;
    els.headingFont.value = settings.headingFont;
    els.glass.checked = settings.glass;

    const localActive = settings.bgImage === "local";
    bgLocalActive = localActive;
    els.bgImage.value = localActive ? "" : (settings.bgImage || "");
    els.bgImage.placeholder = localActive ? "Фон загружен с ПК — можно указать ссылку" : "https://example.com/background.jpg";
    els.bgDim.value = String(settings.bgDim);
    els.bgDimVal.textContent = settings.bgDim + "%";
    setSliderFill(els.bgDim);
    els.customCSS.value = settings.customCSS || "";
    Object.keys(FEATURE_INPUTS).forEach((key) => {
      const input = els[FEATURE_INPUTS[key]];
      if (input) input.checked = settings.features[key] !== false;
    });

    els.deletePreset.disabled = !(settings.preset && customPresets[settings.preset]);
    rebuildPresetOptions();
    paintPreview();
    paintBgPreview();
    renderThemeGrid();
  }

  function applyThemePreset(id) {
    const theme = CATALOG[id];
    if (!theme) return;
    settings.colors = Object.assign({}, theme.colors);
    settings.glass = theme.glass === true;
    settings.animation = theme.animated || "none";
    settings.preset = id;
    render();
    save(true);
    showStatus("Тема «" + theme.name + "» применена", true);
  }

  function applyCustomPreset(id) {
    const p = customPresets[id];
    if (!p) return;
    settings.colors = Object.assign({}, settings.colors, p.colors || {});
    if (p.fontSize != null) settings.fontSize = p.fontSize;
    if (p.bgImage != null) settings.bgImage = p.bgImage;
    if (p.bgDim != null) settings.bgDim = p.bgDim;
    if (p.fontFamily != null) settings.fontFamily = p.fontFamily;
    if (p.headingFont != null) settings.headingFont = p.headingFont;
    if (p.glass != null) settings.glass = p.glass === true;
    settings.animation = p.animation != null ? normalizeAnimationName(p.animation) : "none";
    settings.preset = id;
    render();
    save(true);
    showStatus("Пресет «" + p.name + "» применён", true);
  }

  function markCustom() {
    settings.preset = "custom";
    els.preset.value = "custom";
    els.deletePreset.disabled = true;
    paintPreview();
  }

  function saveCustomPreset() {
    const name = els.presetName.value.trim();
    if (!name) { showStatus("Введите название пресета", false); return; }
    syncStateFromUI();
    const id = "custom-" + Date.now().toString(36);
    customPresets[id] = {
      name,
      colors: Object.assign({}, settings.colors),
      fontSize: settings.fontSize,
      bgImage: settings.bgImage || "",
      bgDim: settings.bgDim,
      fontFamily: settings.fontFamily,
      headingFont: settings.headingFont,
      glass: settings.glass === true,
      animation: normalizeAnimationName(settings.animation)
    };
    storage.set("sync", { [PRESETS_KEY]: customPresets })
      .then(() => {
        settings.preset = id;
        rebuildPresetOptions();
        render();
        els.presetName.value = "";
        save(true);
        showStatus("Пресет сохранён", true);
      })
      .catch(() => showStatus("Не удалось сохранить пресет", false));
  }

  function deleteCustomPreset() {
    const id = els.preset.value;
    if (!customPresets[id]) { showStatus("Выберите свой пресет", false); return; }
    delete customPresets[id];
    storage.set("sync", { [PRESETS_KEY]: customPresets })
      .then(() => {
        settings.preset = "custom";
        rebuildPresetOptions();
        render();
        save(true);
        showStatus("Пресет удалён", true);
      })
      .catch(() => showStatus("Не удалось удалить пресет", false));
  }

  function exportSettings() {
    syncStateFromUI();
    const data = { app: "fearstudio", version: 2, exportedAt: new Date().toISOString(), settings: Object.assign({}, settings) };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fear-studio-theme.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showStatus("Настройки экспортированы", true);
  }

  function importSettings(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        let data = JSON.parse(reader.result);
        if (data && typeof data === "object" && data.settings) data = data.settings;
        if (!data || typeof data !== "object") throw new Error("bad");
        const imported = normalizeSettings(data);
        const finalize = () => {
          settings = imported;
          storage.set("sync", { [KEY]: settings })
            .then(syncContentScripts)
            .then(() => {
              rebuildPresetOptions();
              render();
              showStatus("Настройки импортированы", true);
            })
            .catch((err) => showStatus(err.message || "Не удалось сохранить", false));
        };
        if (!CATALOG[imported.preset] && !customPresets[imported.preset] && imported.preset !== "custom") {
          const id = "custom-" + Date.now().toString(36);
          const name = (file.name || "").replace(/\.json$/i, "").trim() || "Импортированный";
          customPresets[id] = {
            name: name === "fear-theme" || name === "fear-studio-theme" ? "Импортированный" : name,
            colors: Object.assign({}, imported.colors),
            fontSize: imported.fontSize,
            bgImage: imported.bgImage || "",
            bgDim: imported.bgDim,
            fontFamily: imported.fontFamily,
            headingFont: imported.headingFont,
            glass: imported.glass === true,
            animation: normalizeAnimationName(imported.animation)
          };
          imported.preset = id;
          storage.set("sync", { [PRESETS_KEY]: customPresets }).then(finalize).catch(finalize);
        } else {
          finalize();
        }
      } catch (e) {
        showStatus("Неверный файл", false);
      }
    };
    reader.readAsText(file);
  }

  function importBgFile(file) {
    if (file.size > 8 * 1024 * 1024) { showStatus("Слишком большой файл (до 8 МБ)", false); return; }
    const reader = new FileReader();
    reader.onload = () => {
      storage.set("local", { [BG_LOCAL_KEY]: reader.result })
        .then(() => {
          bgLocalData = String(reader.result || "");
          bgLocalActive = true;
          els.bgImage.value = "";
          markCustom();
          save(true);
          paintBgPreview();
          showStatus("Фон загружен с ПК", true);
        })
        .catch(() => showStatus("Не удалось сохранить фон", false));
    };
    reader.onerror = () => showStatus("Не удалось прочитать файл", false);
    reader.readAsDataURL(file);
  }

  function initFontSelect(select, originalLabel) {
    const orig = document.createElement("option");
    orig.value = "original";
    orig.textContent = originalLabel;
    select.appendChild(orig);
    FONTS.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      select.appendChild(opt);
    });
  }

  // ---------- Tabs ----------
  function activateTab(name) {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const on = btn.dataset.tab === name;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("is-active", panel.dataset.panel === name);
    });
    $("content").scrollTop = 0;
  }

  // ---------- Events ----------
  els.enabled.addEventListener("change", () => {
    renderMasterState();
    const on = els.enabled.checked;
    save(true).then((ok) => {
      if (!ok) return;
      syncContentScripts().then(() => {
        showStatus(on ? "Включено — вкладки сайта перезагружены" : "Выключено — вкладки сайта перезагружены", true);
      });
    });
  });

  els.randomTheme.addEventListener("click", () => {
    const ids = Object.keys(CATALOG).filter((id) => id !== settings.preset && themeMatchesFilter(CATALOG[id]));
    if (!ids.length) return;
    applyThemePreset(ids[Math.floor(Math.random() * ids.length)]);
  });

  if (els.themeFilters) {
    els.themeFilters.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-theme-filter]") : null;
      if (!btn) return;
      themeFilter = btn.dataset.themeFilter || "all";
      renderThemeGrid();
    });
  }

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });

  els.preset.addEventListener("change", () => {
    const id = els.preset.value;
    if (CATALOG[id]) applyThemePreset(id);
    else if (customPresets[id]) applyCustomPreset(id);
  });

  els.savePreset.addEventListener("click", saveCustomPreset);
  els.deletePreset.addEventListener("click", deleteCustomPreset);
  els.presetName.addEventListener("keydown", (e) => { if (e.key === "Enter") saveCustomPreset(); });

  Object.keys(COLOR_INPUTS).forEach((key) => {
    COLOR_INPUTS[key].input.addEventListener("input", () => {
      COLOR_INPUTS[key].hex.textContent = COLOR_INPUTS[key].input.value.toUpperCase();
      markCustom();
      paintPreview();
      save(true, 140);
    });
  });

  els.fontSize.addEventListener("input", () => {
    els.fontSizeVal.textContent = els.fontSize.value + "px";
    setSliderFill(els.fontSize);
    markCustom();
    save(true, 120);
  });
  els.fontFamily.addEventListener("change", () => { markCustom(); save(true); });
  els.headingFont.addEventListener("change", () => { markCustom(); save(true); });
  els.glass.addEventListener("change", () => { markCustom(); save(true); });
  Object.keys(FEATURE_INPUTS).forEach((key) => {
    const input = els[FEATURE_INPUTS[key]];
    if (!input) return;
    input.addEventListener("change", () => {
      const label = key === "altBoxes" ? "Блок альт-аккаунтов"
        : key === "summary" ? "Сводка"
        : key === "spamPills" ? "Метка Report spam"
        : key === "roleBadges" ? "Бейджи должностей"
        : "Улучшения «Античита»";
      save(true);
      showStatus(label + (input.checked ? ": вкл" : ": выкл"), true);
    });
  });

  els.bgImage.addEventListener("input", () => {
    markCustom();
    paintBgPreview();
    save(true, 200);
  });
  els.bgDim.addEventListener("input", () => {
    els.bgDimVal.textContent = els.bgDim.value + "%";
    setSliderFill(els.bgDim);
    markCustom();
    paintBgPreview();
    save(true, 120);
  });
  els.bgFileBtn.addEventListener("click", () => els.bgFile.click());
  els.bgFile.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importBgFile(file);
    e.target.value = "";
  });
  els.bgClearBtn.addEventListener("click", () => {
    storage.remove("local", BG_LOCAL_KEY).then(() => {
      bgLocalActive = false;
      bgLocalData = "";
      els.bgImage.value = "";
      els.bgImage.placeholder = "https://example.com/background.jpg";
      markCustom();
      paintBgPreview();
      save(true);
      showStatus("Фон убран", true);
    });
  });

  els.customCSS.addEventListener("input", () => {
    markCustom();
    save(true, 250);
  });

  els.exportBtn.addEventListener("click", exportSettings);
  els.importBtn.addEventListener("click", () => els.importFile.click());
  els.importFile.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importSettings(file);
    e.target.value = "";
  });

  els.reset.addEventListener("click", () => {
    const wasOff = !settings.enabled;
    storage.remove("sync", KEY).then(syncContentScripts).then(() => {
      settings = cloneDefaultSettings();
      render();
      showStatus(wasOff ? "Сброшено — вкладки сайта перезагружены" : "Настройки сброшены", true);
    }).catch(() => showStatus("Не удалось сбросить", false));
  });

  els.openSite.addEventListener("click", () => openExternalUrl("https://fearproject.ru/"));

  document.querySelectorAll("[data-open-url]").forEach((btn) => {
    btn.addEventListener("click", () => openExternalUrl(btn.dataset.openUrl));
  });

  if (els.dailyRefresh) {
    els.dailyRefresh.addEventListener("click", () => loadDailyStats(true));
  }

  // ---------- Boot ----------
  initFontSelect(els.fontFamily, "Оригинал сайта (Onest)");
  initFontSelect(els.headingFont, "Оригинал сайта (Bounded)");
  render();
  loadDailyStats(false);

  Promise.all([
    storage.get("sync", KEY),
    storage.get("sync", PRESETS_KEY),
    storage.get("local", BG_LOCAL_KEY)
  ]).then(([data, presetData, localData]) => {
    settings = normalizeSettings(data && data[KEY]);
    customPresets = (presetData && presetData[PRESETS_KEY]) || {};
    bgLocalData = (localData && localData[BG_LOCAL_KEY]) || "";
    if (settings.preset !== "custom" && !CATALOG[settings.preset] && !customPresets[settings.preset]) {
      settings.preset = "default";
    }
    render();
  }).catch(() => {
    showStatus("Не удалось загрузить настройки", false);
  });

  window.FearStudioPopup = { loadDailyStats, countTodayPunishments };
})();
