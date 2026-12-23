// ============================================================
// Fear Studio — дополнительные инструменты
//  1) /admin/checks — автозаполнение поиска SteamID из ссылки «ПК: N»
//  2) /profile/<steamid> — кнопки «Скопировать SteamID» и
//     «Скопировать детекты античита»
//  3) /admin/* — плашка «Сегодня выдано: банов N · мутов M»
// ============================================================
(() => {
  "use strict";
  if (window.__FEAR_STUDIO_EXTRAS__) return;
  window.__FEAR_STUDIO_EXTRAS__ = true;

  const SITE = "https://fearproject.ru";
  const STYLE_ID = "fs-extras-style";
  const TOOLS_ID = "fs-profile-tools";
  const DAILY_ID = "fs-daily-bar";
  const DAILY_TTL = 15000;
  const DAILY_ERR_TTL = 30000;
  const DETECT_TTL = 2 * 60 * 1000;

  let scheduled = false;
  let lastPrefillSid = "";
  const detectCache = new Map(); // sid -> { ts, total, items }
  const detectPending = new Map();
  const punishCache = { ts: 0, list: null, promise: null, error: null, errorTs: 0 };

  const h = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function fmtTs(sec) {
    const n = Number(sec);
    if (!Number.isFinite(n) || n <= 0) return "—";
    try {
      return new Date(n * 1000).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (_) { return "—"; }
  }

  async function copyText(text) {
    const value = String(text || "");
    if (!value) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (_) { return false; }
  }

  function flashButton(btn, ok, okText, failText, restoreText) {
    if (!btn) return;
    const restore = restoreText || btn.dataset.fsLabel || btn.textContent;
    btn.dataset.fsLabel = restore;
    btn.classList.toggle("is-ok", ok);
    btn.classList.toggle("is-err", !ok);
    btn.textContent = ok ? okText : failText;
    clearTimeout(Number(btn.dataset.fsFlashTimer || 0));
    const timer = setTimeout(() => {
      if (!btn.isConnected) return;
      btn.textContent = btn.dataset.fsLabel || restore;
      btn.classList.remove("is-ok", "is-err");
    }, 1600);
    btn.dataset.fsFlashTimer = String(timer);
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .fs-profile-tools,
      .fs-daily-bar {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 8px !important;
        width: 100% !important;
        box-sizing: border-box !important;
        padding: 9px 11px !important;
        border-radius: 13px !important;
        border: 1px solid color-mix(in srgb, var(--fp-accent, #4d70ef) 30%, transparent) !important;
        background: color-mix(in srgb, var(--fp-surface, #1b1a25) 78%, transparent) !important;
        color: var(--fp-text, #f2f4fb) !important;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.14) !important;
        font-family: inherit !important;
        font-size: 12px !important;
        line-height: 1.3 !important;
      }
      .fs-profile-tools { margin-top: 12px !important; }
      .fs-daily-bar { margin: 0 0 12px !important; align-self: stretch !important; }
      .fs-profile-tools-title,
      .fs-daily-title {
        font-size: 10.5px !important; font-weight: 800 !important;
        letter-spacing: 0.08em !important; text-transform: uppercase !important;
        color: var(--fp-muted, #9aa1b8) !important;
        white-space: nowrap !important;
      }
      .fs-profile-id {
        font-family: ui-monospace, "Cascadia Code", Consolas, monospace !important;
        font-size: 11px !important;
        color: var(--fp-muted, #9aa1b8) !important;
        white-space: nowrap !important;
        margin-right: 2px !important;
      }
      .fs-profile-spacer { flex: 1 1 auto !important; }
      .fs-profile-btn,
      .fs-daily-refresh {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 5px !important;
        height: 30px !important;
        padding: 0 11px !important;
        border-radius: 9px !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 16%, transparent) !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 5%, transparent) !important;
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
      .fs-profile-btn:hover,
      .fs-daily-refresh:hover {
        transform: translateY(-1px) !important;
        border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 60%, transparent) !important;
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 16%, transparent) !important;
      }
      .fs-profile-btn.is-ok,
      .fs-daily-refresh.is-ok { color: #6ee7a8 !important; border-color: rgba(110, 231, 168, 0.5) !important; }
      .fs-profile-btn.is-err,
      .fs-daily-refresh.is-err { color: #ff8b8b !important; border-color: rgba(255, 92, 92, 0.5) !important; }
      .fs-profile-btn--primary {
        border-color: color-mix(in srgb, var(--fp-accent, #4d70ef) 55%, transparent) !important;
        background: color-mix(in srgb, var(--fp-accent, #4d70ef) 18%, transparent) !important;
      }
      .fs-profile-btn--disabled {
        opacity: 0.55 !important;
        cursor: default !important;
        border-style: dashed !important;
      }
      .fs-profile-btn--disabled:hover {
        transform: none !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 5%, transparent) !important;
        border-color: color-mix(in srgb, var(--fp-text, #fff) 16%, transparent) !important;
      }
      .fs-daily-chip {
        display: inline-flex !important; align-items: center !important; gap: 5px !important;
        height: 26px !important; padding: 0 9px !important;
        border-radius: 8px !important;
        border: 1px solid color-mix(in srgb, var(--fp-text, #fff) 14%, transparent) !important;
        background: color-mix(in srgb, var(--fp-text, #fff) 4%, transparent) !important;
        font-size: 11.5px !important; font-weight: 650 !important;
        white-space: nowrap !important; box-sizing: border-box !important;
      }
      .fs-daily-chip b { font-weight: 850 !important; font-size: 12.5px !important; }
      .fs-daily-chip--bans b { color: #ff9b9b !important; }
      .fs-daily-chip--mutes b { color: #ffd27a !important; }
      .fs-daily-link {
        margin-left: auto !important;
        color: var(--fp-accent, #4d70ef) !important;
        font-size: 11px !important; font-weight: 700 !important;
        text-decoration: none !important; white-space: nowrap !important;
      }
      .fs-daily-link:hover { text-decoration: underline !important; }
      .fs-daily-refresh { height: 26px !important; padding: 0 8px !important; font-size: 11px !important; }
      @media (max-width: 700px) {
        .fs-profile-tools, .fs-daily-bar { padding: 8px 9px !important; gap: 6px !important; }
        .fs-daily-link { margin-left: 0 !important; }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------- 1) /admin/checks — подстановка SteamID в поиск ----------
  function isChecksPage() {
    return /^\/admin\/checks\/?$/i.test(location.pathname || "");
  }
  function getChecksTargetSid() {
    const hash = location.hash || "";
    const mHash = hash.match(/(?:^#|&)fsq=(\d{17})(?:&|$)/);
    if (mHash) return mHash[1];
    try {
      const q = new URLSearchParams(location.search || "").get("q") || "";
      const mQ = q.match(/\d{17}/);
      if (mQ) return mQ[0];
    } catch (_) {}
    return "";
  }
  function prefillChecksSearch() {
    if (!isChecksPage()) return;
    const sid = getChecksTargetSid();
    if (!sid || sid === lastPrefillSid) return;
    const input = Array.from(document.querySelectorAll("input")).find((el) => /SteamID/i.test(el.getAttribute("placeholder") || ""));
    if (!input) return;
    lastPrefillSid = sid;
    try {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(input, sid);
    } catch (_) {
      input.value = sid;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    try { input.focus({ preventScroll: true }); } catch (_) {}
    // Сайт сам обновит URL на ?q=SteamID; убираем наш hash, не трогая query
    setTimeout(() => {
      try {
        if ((location.hash || "").includes("fsq=")) {
          history.replaceState(history.state, "", location.pathname + location.search);
        }
      } catch (_) {}
    }, 800);
  }

  // ---------- 2) Профиль: кнопки SteamID и детектов античита ----------
  function getProfileSid() {
    const m = (location.pathname || "").match(/^\/profile\/(\d{17})(?:\/|$)/);
    return m ? m[1] : "";
  }
  async function fetchAnticheatDetections(sid) {
    const cached = detectCache.get(sid);
    if (cached && Date.now() - cached.ts < DETECT_TTL) return cached;
    if (detectPending.has(sid)) return detectPending.get(sid);
    const task = (async () => {
      const items = [];
      let total = 0;
      let page = 1;
      // API сайта ограничивает limit: максимум 50 (при 100 возвращает 400)
      const limit = 50;
      while (page <= 10) {
        const res = await fetch(SITE + "/api/admin/anticheat?page=" + page + "&limit=" + limit + "&q=" + encodeURIComponent(sid), {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store"
        });
        if (!res.ok) {
          const err = new Error("HTTP " + res.status);
          err.status = res.status;
          throw err;
        }
        const data = await res.json();
        total = Number(data && data.total) || 0;
        const arr = data && Array.isArray(data.items) ? data.items : [];
        items.push(...arr);
        const pageSize = Number(data && data.limit) || limit;
        if (!arr.length || items.length >= total || arr.length < pageSize) break;
        page += 1;
      }
      // В античите несколько срабатываний одного игрока могут быть одной записью
      // с полем hits; считаем общее число детектов как сумму hits.
      const detections = items.reduce((sum, it) => sum + Math.max(1, Number(it && it.hits) || 1), 0);
      const result = { ts: Date.now(), total, detections, items };
      detectCache.set(sid, result);
      return result;
    })();
    detectPending.set(sid, task);
    try {
      return await task;
    } finally {
      detectPending.delete(sid);
    }
  }
  function countDetections(data) {
    const items = Array.isArray(data && data.items) ? data.items : [];
    if (data && Number.isFinite(Number(data.detections))) return Number(data.detections);
    return items.reduce((sum, it) => sum + Math.max(1, Number(it && it.hits) || 1), 0);
  }
  function buildDetectionsText(sid, data) {
    const items = Array.isArray(data && data.items) ? data.items : [];
    const total = Number(data && data.total) || items.length;
    const detections = countDetections(data);
    const bans = items.filter((it) => it && it.kind === "ban").length;
    const suspects = items.filter((it) => it && it.kind !== "ban").length;
    const lines = [
      "Fear Studio — детекты античита",
      "SteamID64: " + sid,
      "Всего срабатываний: " + detections + " (записей: " + total + " · баны: " + bans + ", подозрения: " + suspects + ")",
      ""
    ];
    if (!items.length) {
      lines.push("Детектов античита нет.");
      return lines.join("\n");
    }
    items.forEach((it, idx) => {
      const kind = it.kind === "ban" ? "Бан" : "Подозрение";
      const server = it.server || "—";
      const map = it.map ? " (" + it.map + ")" : "";
      lines.push("#" + (idx + 1) + " " + fmtTs(it.last_seen || it.first_seen) + " · " + kind + " · " + server + map + " · срабатываний: " + (Number(it.hits) || 1));
      if (it.first_seen && it.first_seen !== it.last_seen) lines.push("   Впервые: " + fmtTs(it.first_seen));
      if (it.ban) {
        const b = it.ban;
        const bits = [b.active ? "активен" : "неактивен"];
        if (b.reason) bits.push(b.reason);
        if (b.by_anticheat) bits.push("Античит");
        else if (b.by_antitox) bits.push("Антитокс");
        else if (b.admin_name) bits.push("админ: " + b.admin_name);
        if (b.created) bits.push(fmtTs(b.created));
        lines.push("   Бан на сайте: " + bits.join(" · "));
      } else {
        lines.push("   Бан на сайте: нет");
      }
      if (idx < items.length - 1) lines.push("");
    });
    if (total > items.length) lines.push("", "…показано " + items.length + " из " + total);
    return lines.join("\n");
  }
  function extractDiscordFromProfile(data) {
    if (!data || typeof data !== "object") return "";
    let value = null;
    const pick = (d) => {
      if (!d) return null;
      if (typeof d === "string") return d;
      if (typeof d === "object") {
        return d.username || d.nickname || d.global_name || d.tag || d.name || d.display_name || null;
      }
      return null;
    };
    value = pick(data.discord);
    if (!value) value = data.discord_username || data.discord_tag || data.discord_nickname || null;
    if (!value && data.user) value = pick(data.user.discord) || data.user.discord_username || null;
    if (!value) return "";
    const text = String(value).trim();
    if (!text || /^\d{16,22}$/.test(text)) return "";
    return text;
  }
  async function fetchProfileDiscord(sid) {
    try {
      const res = await fetch(SITE + "/api/profile/" + encodeURIComponent(sid), {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        const d = extractDiscordFromProfile(data);
        if (d) return d;
      }
    } catch (_) {}
    // Запасной вариант: кнопка Discord в шапке профиля (title="Discord: ник - ...")
    try {
      const buttons = document.querySelectorAll(".profile-iconbtn, .profile-header button, .profile-nameblock button");
      for (let i = 0; i < buttons.length; i++) {
        const title = buttons[i].getAttribute("title") || buttons[i].getAttribute("aria-label") || "";
        if (!/discord/i.test(title)) continue;
        const m = title.match(/Discord:\s*([^\-\n\r]+?)(?:\s*-\s*|$)/i);
        if (m && m[1]) {
          const candidate = m[1].trim();
          if (candidate && !/^\d{16,22}$/.test(candidate)) return candidate;
        }
      }
    } catch (_) {}
    return "";
  }
  function ensureProfileTools() {
    const sid = getProfileSid();
    const existing = document.getElementById(TOOLS_ID);
    if (!sid) {
      if (existing) existing.remove();
      return;
    }
    if (existing && existing.isConnected && existing.dataset.fsSid === sid) return;
    if (existing) existing.remove();
    const header = document.querySelector(".profile-header");
    if (!header || !header.parentElement) return;

    const bar = h("div", "fs-profile-tools");
    bar.id = TOOLS_ID;
    bar.dataset.fsExtras = "1";
    bar.dataset.fsSid = sid;
    bar.appendChild(h("span", "fs-profile-tools-title", "Fear Studio"));
    bar.appendChild(h("span", "fs-profile-id", "SteamID64: " + sid));

    const copySidBtn = h("button", "fs-profile-btn", "Скопировать SteamID");
    copySidBtn.type = "button";
    copySidBtn.title = "Скопировать SteamID64 игрока: " + sid;
    copySidBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ok = await copyText(sid);
      flashButton(copySidBtn, ok, "SteamID скопирован ✓", "Не удалось скопировать", "Скопировать SteamID");
    });
    bar.appendChild(copySidBtn);

    const discordBtn = h("button", "fs-profile-btn fs-profile-btn--disabled", "Discord: …");
    discordBtn.type = "button";
    discordBtn.dataset.fsDiscord = "";
    discordBtn.title = "Загружаем Discord…";
    discordBtn.dataset.fsLabel = "Discord: …";
    const setDiscordState = (label, title, value) => {
      discordBtn.dataset.fsLabel = label;
      if (!discordBtn.classList.contains("is-ok") && !discordBtn.classList.contains("is-err")) discordBtn.textContent = label;
      discordBtn.dataset.fsDiscord = value || "";
      discordBtn.title = title || label;
      discordBtn.classList.toggle("fs-profile-btn--disabled", !value);
      discordBtn.classList.toggle("fs-profile-btn--primary", !!value);
      discordBtn.setAttribute("aria-disabled", value ? "false" : "true");
    };
    discordBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const value = discordBtn.dataset.fsDiscord || "";
      if (!value) {
        flashButton(discordBtn, false, "Discord не привязан", "Discord не привязан", discordBtn.dataset.fsLabel || "Discord не привязан");
        return;
      }
      const ok = await copyText(value);
      flashButton(discordBtn, ok, "Discord скопирован ✓", "Не удалось скопировать", "Discord: " + value);
    });
    bar.appendChild(discordBtn);

    const acBtn = h("button", "fs-profile-btn fs-profile-btn--primary", "Детекты античита: …");
    acBtn.type = "button";
    acBtn.dataset.fsLabel = "Детекты античита: …";
    acBtn.title = "Загружаем детекты античита…";
    const setAcLabel = (text, title) => {
      acBtn.dataset.fsLabel = text;
      if (!acBtn.classList.contains("is-ok") && !acBtn.classList.contains("is-err")) acBtn.textContent = text;
      if (title) acBtn.title = title;
    };
    acBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        const data = await fetchAnticheatDetections(sid);
        const n = countDetections(data);
        setAcLabel("Детекты античита: " + n, "Скопировать детекты античита (срабатываний: " + n + ", записей: " + data.total + ")");
        const ok = await copyText(buildDetectionsText(sid, data));
        flashButton(acBtn, ok, "Детекты скопированы ✓", "Не удалось скопировать", "Детекты античита: " + n);
      } catch (err) {
        const noAccess = err && (err.status === 401 || err.status === 403);
        flashButton(acBtn, false, noAccess ? "Нет доступа" : "Ошибка загрузки", "", acBtn.dataset.fsLabel);
      }
    });
    bar.appendChild(acBtn);

    const spacer = h("span", "fs-profile-spacer");
    bar.appendChild(spacer);
    const acLink = h("a", "fs-daily-link", "Открыть античит →");
    acLink.href = "/admin/anticheat?q=" + encodeURIComponent(sid);
    acLink.target = "_blank";
    acLink.rel = "noopener noreferrer";
    bar.appendChild(acLink);

    header.insertAdjacentElement("afterend", bar);

    // Подгружаем Discord игрока
    fetchProfileDiscord(sid).then((username) => {
      if (!discordBtn.isConnected) return;
      if (username) {
        setDiscordState("Discord: " + username, "Скопировать Discord: " + username, username);
      } else {
        setDiscordState("Discord не привязан", "У игрока не привязан Discord", "");
      }
    });

    // Подгружаем количество детектов сразу
    fetchAnticheatDetections(sid).then((data) => {
      if (!acBtn.isConnected) return;
      const n = countDetections(data);
      setAcLabel("Детекты античита: " + n, n
        ? "Скопировать детекты античита (срабатываний: " + n + ", записей: " + data.total + ")"
        : "Детектов античита нет — можно скопировать пустой отчёт");
    }).catch((err) => {
      if (!acBtn.isConnected) return;
      const noAccess = err && (err.status === 401 || err.status === 403);
      setAcLabel(noAccess ? "Детекты античита: нет доступа" : "Детекты античита: ошибка", noAccess ? "Недостаточно прав для просмотра античита" : "Не удалось загрузить детекты античита");
    });
  }

  // ---------- 3) Сегодня выдано банов / мутов ----------
  function dayBounds() {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() / 1000;
    return { start, end };
  }
  function countToday(list) {
    const { start, end } = dayBounds();
    let bans = 0;
    let mutes = 0;
    (Array.isArray(list) ? list : []).forEach((item) => {
      const ts = Number(item && item.created);
      if (!Number.isFinite(ts) || ts < start || ts >= end) return;
      const type = Number(item.type);
      if (type === 0) bans += 1;
      else if (type === 1 || type === 2) mutes += 1;
    });
    return { bans, mutes, total: bans + mutes };
  }
  function fetchMyPunishments(force) {
    const now = Date.now();
    if (!force && punishCache.list && now - punishCache.ts < DAILY_TTL) return Promise.resolve(punishCache.list);
    if (!force && punishCache.error && now - punishCache.errorTs < DAILY_ERR_TTL) return Promise.reject(punishCache.error);
    if (punishCache.promise) return punishCache.promise;
    punishCache.promise = (async () => {
      try {
        const res = await fetch(SITE + "/api/admin/punishments/my?type=0", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store"
        });
        if (!res.ok) {
          const err = new Error("HTTP " + res.status);
          err.status = res.status;
          punishCache.error = err;
          punishCache.errorTs = Date.now();
          throw err;
        }
        const data = await res.json();
        const list = Array.isArray(data) ? data : (Array.isArray(data && data.items) ? data.items : []);
        punishCache.list = list;
        punishCache.ts = Date.now();
        punishCache.error = null;
        return list;
      } finally {
        punishCache.promise = null;
      }
    })();
    return punishCache.promise;
  }
  function isAdminPage() {
    return /^\/admin(?:\/|$)/i.test(location.pathname || "");
  }
  function ensureDailyBar() {
    const existing = document.getElementById(DAILY_ID);
    if (!isAdminPage()) {
      if (existing) existing.remove();
      return;
    }
    const right = document.querySelector(".admin-right");
    if (!right) return;
    const title = right.querySelector(".admin-title");
    if (!title) return;
    let bar = existing;
    if (!bar || !bar.isConnected || bar.parentElement !== right) {
      if (bar) bar.remove();
      bar = h("div", "fs-daily-bar");
      bar.id = DAILY_ID;
      bar.dataset.fsExtras = "1";
      bar.appendChild(h("span", "fs-daily-title", "Сегодня выдано"));
      const bansChip = h("span", "fs-daily-chip fs-daily-chip--bans");
      bansChip.appendChild(document.createTextNode("Банов: "));
      const bansVal = h("b", "", "…");
      bansVal.dataset.fsDaily = "bans";
      bansChip.appendChild(bansVal);
      bar.appendChild(bansChip);
      const mutesChip = h("span", "fs-daily-chip fs-daily-chip--mutes");
      mutesChip.appendChild(document.createTextNode("Мутов: "));
      const mutesVal = h("b", "", "…");
      mutesVal.dataset.fsDaily = "mutes";
      mutesChip.appendChild(mutesVal);
      bar.appendChild(mutesChip);
      const refresh = h("button", "fs-daily-refresh", "↻");
      refresh.type = "button";
      refresh.title = "Обновить статистику за сегодня";
      refresh.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        updateDailyBar(bar, true);
      });
      bar.appendChild(refresh);
      const link = h("a", "fs-daily-link", "Мои блокировки →");
      link.href = "/admin/punishments";
      bar.appendChild(link);
      title.insertAdjacentElement("afterend", bar);
      updateDailyBar(bar, false);
    } else {
      updateDailyBar(bar, false);
    }
  }
  function updateDailyBar(bar, force) {
    if (!bar || !bar.isConnected) return;
    const bansEl = bar.querySelector('[data-fs-daily="bans"]');
    const mutesEl = bar.querySelector('[data-fs-daily="mutes"]');
    const refresh = bar.querySelector(".fs-daily-refresh");
    if (force) { try { refresh && refresh.classList.add("is-ok"); setTimeout(() => refresh && refresh.classList.remove("is-ok"), 600); } catch (_) {} }
    fetchMyPunishments(!!force).then((list) => {
      if (!bar.isConnected) return;
      const counts = countToday(list);
      if (bansEl) bansEl.textContent = String(counts.bans);
      if (mutesEl) mutesEl.textContent = String(counts.mutes);
      bar.title = "Выдано вами сегодня (по местному времени): банов " + counts.bans + ", мутов " + counts.mutes;
    }).catch((err) => {
      if (!bar.isConnected) return;
      const noAccess = err && (err.status === 401 || err.status === 403);
      if (bansEl) bansEl.textContent = "—";
      if (mutesEl) mutesEl.textContent = "—";
      bar.title = noAccess ? "Нет доступа к списку своих блокировок" : "Не удалось загрузить статистику";
    });
  }

  // ---------- Общий проход / SPA ----------
  function run() {
    ensureStyles();
    prefillChecksSearch();
    ensureProfileTools();
    ensureDailyBar();
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try { run(); } catch (err) { console.warn("[Fear Studio] extras:", err); }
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
          if (n.closest && n.closest('[data-fs-extras="1"], #fs-profile-tools, #fs-daily-bar')) continue;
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
  } catch (_) {}
  window.addEventListener("popstate", () => { setTimeout(schedule, 60); setTimeout(schedule, 320); });
  window.addEventListener("hashchange", schedule);

  // Ответы попапу на запрос статистики за сегодня
  try {
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (!message || message.type !== "FEAR_GET_DAILY_STATS") return false;
        fetchMyPunishments(!!message.force)
          .then((list) => sendResponse(Object.assign({ ok: true }, countToday(list))))
          .catch((err) => sendResponse({ ok: false, status: err && err.status || 0, error: String(err && err.message || err) }));
        return true;
      });
    }
  } catch (_) {}

  startObserver();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", schedule, { once: true });
  else schedule();
  setInterval(schedule, 1800);

  window.FearStudioExtras = {
    refresh: schedule,
    clearCaches: () => {
      detectCache.clear();
      punishCache.ts = 0;
      punishCache.list = null;
      punishCache.error = null;
      punishCache.errorTs = 0;
      schedule();
    },
    countToday
  };
})();
