/**
 * Общие хелперы FearStyler (перенесено из Fear Helper extension):
 * setHTML, toast-уведомления, форматирование дат, API-запросы и базовые стили.
 */
(() => {
  if (window.FearCZ) return;

  // ---------- Safe HTML (без innerHTML) ----------

  function setHTML(element, html) {
    if (!element) return;
    if (html == null) html = "";
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(html), "text/html");
    const fragment = document.createDocumentFragment();
    while (doc.body.firstChild) {
      fragment.appendChild(doc.body.firstChild);
    }
    while (element.firstChild) {
      element.removeChild(element.firstChild);
    }
    element.appendChild(fragment);
  }

  function appendHTML(element, html) {
    if (!element) return;
    if (html == null) return;
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(html), "text/html");
    const fragment = document.createDocumentFragment();
    while (doc.body.firstChild) {
      fragment.appendChild(doc.body.firstChild);
    }
    element.appendChild(fragment);
  }

  // ---------- Утилиты ----------

  function getSteamIdFromPath(pathname) {
    let m = pathname.match(/\/profile\/(\d{5,})(?:\/|$)/);
    if (m) return m[1];
    m = pathname.match(/\/user\/(\d{5,})(?:\/|$)/);
    return m ? m[1] : null;
  }

  function secondsToHuman(sec) {
    if (!sec || sec <= 0) return "—";
    const minutes = Math.floor(sec / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (days >= 30) return Math.round(days / 30) + " месяц" + (Math.round(days / 30) > 1 ? "а" : "");
    if (days > 0) return days + " д.";
    if (hours > 0) return hours + " ч.";
    if (minutes > 0) return minutes + " мин.";
    return sec + " сек.";
  }

  // created может прийти в миллисекундах (ошибка API) — нормализуем к секундам
  function normalizeCreated(ts) {
    if (!ts) return 0;
    if (typeof ts === "number") {
      return ts > 1000000000000 ? Math.floor(ts / 1000) : Math.floor(ts);
    }
    if (typeof ts === "string" && /^\d+$/.test(ts.trim())) {
      const n = Number(ts.trim());
      return n > 1000000000000 ? Math.floor(n / 1000) : Math.floor(n);
    }
    const d = new Date(typeof ts === "string" && ts.includes(" ") && !ts.includes("T") ? ts.replace(" ", "T") : ts);
    if (!isNaN(d.getTime())) return Math.floor(d.getTime() / 1000);
    return 0;
  }

  // FearProject хранит даты в московском времени (UTC+3)
  function formatDate(tsRaw) {
    if (!tsRaw) return "";
    try {
      let d = null;
      if (typeof tsRaw === "number") {
        d = new Date(tsRaw > 1000000000000 ? tsRaw : tsRaw * 1000);
      } else if (typeof tsRaw === "string" && /^\d+$/.test(tsRaw.trim())) {
        const n = Number(tsRaw.trim());
        d = new Date(n > 1000000000000 ? n : n * 1000);
      } else if (typeof tsRaw === "string") {
        d = new Date(tsRaw.includes(" ") && !tsRaw.includes("T") ? tsRaw.replace(" ", "T") : tsRaw);
      } else if (tsRaw instanceof Date) {
        d = tsRaw;
      }
      if (!d || isNaN(d.getTime())) return String(tsRaw || "");
      const pad = (n) => (n < 10 ? "0" : "") + n;
      return pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() + ", " + pad(d.getHours()) + ":" + pad(d.getMinutes());
    } catch (e) { return String(tsRaw || ""); }
  }

  function parseTimestamp(timestamp) {
    if (!timestamp) return new Date();
    if (typeof timestamp === "number") return new Date(timestamp > 1000000000000 ? timestamp : timestamp * 1000);
    if (typeof timestamp === "string" && /^\d+$/.test(timestamp.trim())) {
      const num = parseInt(timestamp.trim(), 10);
      return new Date(num > 1000000000000 ? num : num * 1000);
    }
    const d = new Date(typeof timestamp === "string" && timestamp.includes(" ") && !timestamp.includes("T") ? timestamp.replace(" ", "T") : timestamp);
    return isNaN(d.getTime()) ? new Date() : d;
  }

  function formatTimeAgo(timestamp) {
    const diffSeconds = Math.floor((Date.now() - timestamp) / 1000);
    const diffMinutes = Math.floor(diffSeconds / 60);
    const diffHours = Math.floor(diffMinutes / 60);
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays > 0) return diffDays + "д";
    if (diffHours > 0) return diffHours + "ч";
    if (diffMinutes > 0) return diffMinutes + "м";
    return diffSeconds + "с";
  }

  // ---------- API ----------

  function fetchJson(url) {
    return fetch(url, { credentials: "omit" }).then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function apiRequest(url, method, payload) {
    return fetch(url, {
      method: method || "GET",
      headers: { "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
      credentials: "include"
    }).then((r) => {
      return r.text().then((text) => {
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { /* ignore */ }
        if (!r.ok) {
          const msg = (data && (data.message || data.error)) || (r.status + " " + r.statusText) || "Ошибка запроса";
          throw new Error(msg);
        }
        return data || {};
      });
    });
  }

  // ---------- Тосты ----------

  function showToast(message, type) {
    const id = "fear-toast-container";
    let container = document.getElementById(id);
    if (!container) {
      container = document.createElement("div");
      container.id = id;
      document.body.appendChild(container);
    }
    type = type || "success";
    const t = document.createElement("div");
    t.className = "fear-toast " + type;
    const icons = {
      success: '<svg viewBox="0 0 24 24" fill="none" stroke="#2ed573" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
      error: '<svg viewBox="0 0 24 24" fill="none" stroke="#ff6b6b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
      warn: '<svg viewBox="0 0 24 24" fill="none" stroke="#ffc107" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
      info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
    };
    const iconKey = (type === "warning") ? "warn" : (type === "danger" ? "error" : type);
    const ic = icons[iconKey] || icons.success;
    const iconSpan = document.createElement("span");
    iconSpan.style.cssText = "flex-shrink:0;display:inline-flex;width:18px;height:18px;";
    setHTML(iconSpan, ic);
    const txt = document.createElement("span");
    txt.style.cssText = "flex:1;min-width:0;";
    txt.textContent = message;
    t.appendChild(iconSpan);
    t.appendChild(txt);
    container.insertBefore(t, container.firstChild);
    requestAnimationFrame(() => { t.classList.add("show"); });
    const removeToast = () => {
      if (t.__removing) return;
      t.__removing = true;
      t.classList.remove("show");
      t.classList.add("hide");
      setTimeout(() => {
        t.remove();
        if (container && !container.children.length) container.remove();
      }, 380);
    };
    setTimeout(removeToast, 3500);
    t.addEventListener("click", removeToast);
  }

  // ---------- Базовые стили (переменные + тосты + модалки истории) ----------

  function ensureBaseStyles() {
    if (document.getElementById("fear-cz-base-styles")) return;
    const style = document.createElement("style");
    style.id = "fear-cz-base-styles";
    style.textContent = "\n" +
      ":root{--fear-primary-rgb:77, 112, 239;--fear-primary:var(--fp-accent, #4d70ef);--fear-text-light:var(--fp-text, #ffffff);--fear-text-muted:var(--fp-text2, #A5ACC7);--fear-bg-input:#0B0E1A;--fear-border-light:rgba(255, 255, 255, 0.08);--fear-bg-modal:#0F1220;}\n" +

      /* Тосты */
      "#fear-toast-container{position:fixed;top:20px;right:20px;z-index:100001;display:flex;flex-direction:column;pointer-events:none;}\n" +
      ".fear-toast{position:relative;display:flex;align-items:center;gap:10px;min-width:240px;max-width:360px;padding:13px 16px;margin-bottom:0;max-height:0;overflow:hidden;border-radius:14px;font-size:14px;font-weight:600;color:var(--fp-text, #fff);pointer-events:auto;background:linear-gradient(135deg, var(--fp-bg, #0F1220) 0%, var(--fp-surface, #1A1D2E) 55%, var(--fp-bg, #0F1220) 100%);border:1px solid rgba(255, 255, 255, 0.1);box-shadow:0 12px 34px rgba(0, 0, 0, 0.5);opacity:0;transform:translateX(120%);transition:opacity 0.3s cubic-bezier(0.22, 1, 0.36, 1),transform 0.35s cubic-bezier(0.22, 1, 0.36, 1),max-height 0.35s cubic-bezier(0.22, 1, 0.36, 1),margin-bottom 0.35s cubic-bezier(0.22, 1, 0.36, 1),padding-top 0.35s ease,padding-bottom 0.35s ease;}\n" +
      ".fear-toast::before{content:'';position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:3px;background:var(--fear-primary, var(--fp-accent, #4d70ef));}\n" +
      ".fear-toast.show{opacity:1;transform:translateX(0);max-height:200px;margin-bottom:10px;}\n" +
      ".fear-toast.hide{opacity:0;transform:translateX(120%);max-height:0;margin-bottom:0;padding-top:0;padding-bottom:0;}\n" +
      ".fear-toast.success::before{background:#2ed573;}\n" +
      ".fear-toast.error::before,.fear-toast.danger::before{background:#ff6b6b;}\n" +
      ".fear-toast.warn::before,.fear-toast.warning::before{background:#ffc107;}\n" +
      ".fear-toast.info::before{background:var(--fear-primary, var(--fp-accent, #4d70ef));}\n" +

      /* Кнопки профиля (История / Забанить / Замутить / История админа) */
      ".fear-profile-nav-item::before,.fear-profile-nav-item::after{display:none !important;}\n" +
      ".fear-profile-nav-item{position:relative;overflow:hidden;}\n" +
      ".fear-profile-nav-item svg{fill:none !important;}\n" +
      ".fear-profile-nav-item svg path{stroke:rgba(255,255,255,0.7) !important;fill:none !important;}\n" +
      ".fear-profile-nav-item:hover svg path{stroke:rgba(255,255,255,0.9) !important;fill:none !important;}\n" +

      /* Оверлей и модалка истории наказаний */
      "#fear-history-overlay{position:fixed;inset:0;background:rgba(0,0,0,0.6);backdrop-filter:saturate(120%) blur(4px);opacity:0;transition:opacity 0.3s ease-out;z-index:99998;will-change:opacity;}\n" +
      "#fear-history-overlay.open{opacity:1;}\n" +
      ".fear-history-modal{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(0.95);transition:transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),opacity 0.3s ease-out;opacity:0;height:90vh;width:min(1500px,96vw);overflow:hidden;background:linear-gradient(135deg, var(--fp-bg, #0F1220) 0%, var(--fp-surface, #1A1D2E) 50%, var(--fp-bg, #0F1220) 100%);border:1px solid rgba(255,255,255,0.1);border-radius:20px;box-shadow:0 25px 80px rgba(0,0,0,0.6), 0 0 40px color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 10%, transparent);padding:24px;z-index:99999;display:flex;flex-direction:column;will-change:transform,opacity;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;}\n" +
      "#fear-history-overlay.open .fear-history-modal{transform:translate(-50%,-50%) scale(1);opacity:1;}\n" +
      ".fear-history-modal input,.fear-history-modal textarea{user-select:text;-webkit-user-select:text;}\n" +

      /* Модалка выдачи наказания */
      "#fear-history-create{position:fixed;inset:0;background:rgba(0,0,0,0.6);backdrop-filter:saturate(120%) blur(4px);opacity:0;transition:opacity 0.3s ease-out;z-index:99998;display:grid;place-items:center;}\n" +
      "#fear-history-create.open{opacity:1;}\n" +
      ".fear-create-block-modal{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(0.95);transition:transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),opacity 0.3s ease-out;opacity:0;background:linear-gradient(135deg, var(--fp-bg, #0F1220) 0%, var(--fp-surface, #1A1D2E) 50%, var(--fp-bg, #0F1220) 100%);border:1px solid rgba(255,255,255,0.1);border-radius:20px;box-shadow:0 25px 80px rgba(0,0,0,0.6), 0 0 40px color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 10%, transparent);max-height:98vh;height:auto;}\n" +
      "#fear-history-create.open .fear-create-block-modal{transform:translate(-50%,-50%) scale(1);opacity:1;}\n" +

      /* Заголовок модалок */
      ".fear-history-header{display:flex;align-items:center;justify-content:center;margin-bottom:16px;padding-bottom:16px;padding-top:20px;border-bottom:1px solid rgba(255,255,255,0.08);position:relative;padding-right:50px;padding-left:50px;}\n" +
      ".fear-history-header::before{content:'';position:absolute;bottom:0;left:50%;transform:translateX(-50%);width:400px;height:2px;background:linear-gradient(90deg, transparent, var(--fear-primary, var(--fp-accent, #4d70ef)), transparent);border-radius:1px;}\n" +
      ".fear-history-title{margin:0;font-weight:700;font-size:24px;color:#fff;text-align:center;flex:1;line-height:1.2;position:relative;}\n" +
      ".fear-history-close{position:absolute;top:12px;right:12px;cursor:pointer;font-size:20px;line-height:1;width:40px;height:40px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(255,255,255,0.05);color:var(--fear-text-muted);transition:all 0.2s ease;display:flex;align-items:center;justify-content:center;flex-shrink:0;z-index:10;}\n" +
      ".fear-history-close:hover{background:color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 15%, transparent);border-color:color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 40%, transparent);color:#fff;transform:scale(1.05);}\n" +

      /* Поисковая панель */
      ".fear-history-search{display:flex;gap:12px;margin:0 0 20px 0;padding:16px;background:linear-gradient(135deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01));border:1px solid rgba(255,255,255,0.06);border-radius:12px;align-items:center;flex-wrap:wrap;}\n" +
      ".text-input.leaderboard-search{display:flex;align-items:center;gap:10px;flex:1;min-width:200px;background:linear-gradient(135deg, color-mix(in srgb, var(--fp-surface, rgba(15,18,32,0.8)) 80%, transparent), color-mix(in srgb, var(--fp-surface2, rgba(26,29,46,0.6)) 60%, transparent));color:var(--fp-text, #fff);border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:12px 16px;transition:all 0.3s cubic-bezier(0.4, 0, 0.2, 1);box-shadow:inset 0 1px 3px rgba(0,0,0,0.2);}\n" +
      ".text-input.leaderboard-search:focus-within{border-color:color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 60%, transparent);box-shadow:0 0 20px color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 20%, transparent), inset 0 1px 3px rgba(0,0,0,0.2);transform:translateY(-1px);}\n" +
      ".text-input.leaderboard-search input{flex:1;min-width:0;background:transparent;border:none;outline:none;color:var(--fp-text, #fff);font-size:14px;}\n" +
      ".text-input.leaderboard-search svg{flex-shrink:0;width:18px;height:18px;}\n" +

      /* Сегмент-пикер */
      ".fear-history-modal .segment-picker{display:flex;gap:8px;align-items:center;flex-shrink:0;position:relative;}\n" +
      ".fear-history-modal .segment-picker .picker-choose,.fear-create-block-modal .picker-choose{cursor:pointer;border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:10px 16px;background:linear-gradient(135deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01));color:var(--fear-text-muted);font-size:14px;font-weight:500;transition:all 0.25s cubic-bezier(0.4, 0, 0.2, 1);text-align:center;min-width:80px;display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden;}\n" +
      ".fear-history-modal .segment-picker .picker-choose p{margin:0;padding:0;position:relative;z-index:1;transition:color 0.25s ease;}\n" +
      ".fear-history-modal .segment-picker .picker-choose:hover,.fear-create-block-modal .picker-choose:hover{background:linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.04));border-color:rgba(255,255,255,0.2);transform:translateY(-1px);}\n" +
      ".fear-history-modal .segment-picker .picker-choose.picked,.fear-create-block-modal .picker-choose.picked{background:linear-gradient(135deg, color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 30%, transparent), color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 20%, transparent));border-color:var(--fear-primary, var(--fp-accent, #4d70ef));color:#fff;box-shadow:0 2px 12px color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 30%, transparent);transform:translateY(-1px);}\n" +
      ".fear-history-modal .segment-picker .picker-choose.picked p{color:#fff;}\n" +

      /* Контент */
      ".fear-history-content{flex:1;overflow-y:auto;overflow-x:hidden;border-radius:12px;padding:16px;background:linear-gradient(135deg, rgba(255,255,255,0.01), rgba(255,255,255,0.005));border:1px solid rgba(255,255,255,0.04);position:relative;}\n" +
      ".fear-history-loading,.fear-history-empty,.fear-history-error{color:var(--fear-text-muted);margin:20px 0;text-align:center;font-size:15px;padding:16px;}\n" +
      ".fear-loading-spinner{display:inline-block;width:40px;height:40px;border:3px solid rgba(255,255,255,0.1);border-top-color:var(--fear-primary, var(--fp-accent, #4d70ef));border-radius:50%;animation:fear-cz-spin 0.8s linear infinite;margin:0 auto;}\n" +
      "@keyframes fear-cz-spin{to{transform:rotate(360deg);}}\n" +
      ".fear-history-loading{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:300px;}\n" +

      /* Строки наказаний */
      ".fear-punishment-row{opacity:0;animation:fear-cz-fade-in 0.4s ease-out forwards;}\n" +
      "@keyframes fear-cz-fade-in{from{opacity:0;}to{opacity:1;}}\n" +
      ".fear-punishment-list{display:flex;flex-direction:column;gap:0;}\n" +

      /* Пагинация */
      ".fear-history-modal .nav-table-buttons{background:transparent !important;border:none;border-radius:8px;padding:0;margin-top:0;display:flex !important;align-items:center;justify-content:center;gap:0;position:relative;z-index:10;min-height:auto !important;height:auto !important;user-select:none;}\n" +
      ".fear-history-modal .nav-table-buttons .nav-button{transition:all 0.2s ease;cursor:pointer;padding:0 6px;border-radius:8px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:var(--fear-text-muted);font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;min-width:32px;height:32px;user-select:none;}\n" +
      ".fear-history-modal .nav-table-buttons .nav-button:hover{background:rgba(255,255,255,0.1);border-color:rgba(255,255,255,0.2);color:#fff;transform:translateY(-1px);}\n" +
      ".fear-history-modal .nav-table-buttons .nav-button.nav-filled{background:linear-gradient(135deg, color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 30%, transparent), color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 20%, transparent));border-color:var(--fear-primary, var(--fp-accent, #4d70ef));color:#fff;box-shadow:0 2px 8px color-mix(in srgb, var(--fear-primary, var(--fp-accent, #4d70ef)) 30%, transparent);}\n" +
      ".fear-history-modal .nav-table-buttons .nav-button.disabled{opacity:0.4;cursor:not-allowed;pointer-events:none;}\n" +
      ".fear-history-modal .nav-table-buttons .nav-buttons{display:flex !important;gap:4px !important;align-items:center !important;height:auto !important;}\n" +
      ".fear-history-modal .nav-table-buttons .nav-button.nav-arrow{min-width:32px;padding:0;}\n" +
      ".fear-history-modal .nav-table-buttons .nav-button.nav-arrow.nav-prev{margin-right:18px !important;}\n" +
      ".fear-history-modal .nav-table-buttons .nav-button.nav-arrow.nav-next{margin-left:18px !important;}\n" +
      ".fear-history-modal .nav-table-buttons .nav-button.nav-arrow svg{width:18px;height:18px;}\n" +
      "";
    (document.head || document.documentElement).appendChild(style);
  }

  window.FearCZ = {
    setHTML,
    appendHTML,
    getSteamIdFromPath,
    secondsToHuman,
    normalizeCreated,
    formatDate,
    parseTimestamp,
    formatTimeAgo,
    fetchJson,
    apiRequest,
    showToast,
    ensureBaseStyles
  };

  // Удобные глобалы (совместимость со стилем extension)
  window.setHTML = window.setHTML || setHTML;
  window.showToast = window.showToast || showToast;
})();
