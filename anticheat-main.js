// ============================================================
// Fear Studio — MAIN-мир: виртуальная пагинация «Античита»
// API сайта отдаёт максимум 50 записей за запрос, а сайт просит по 20.
// Перехватываем GET /api/admin/anticheat и собираем страницу из 150
// записей (3 запроса по 50), возвращая сайту синтетический ответ.
// ============================================================
(() => {
  "use strict";
  if (window.__FEAR_STUDIO_ANTICHEAT_MAIN__) return;
  window.__FEAR_STUDIO_ANTICHEAT_MAIN__ = true;

  const origFetch = window.fetch;
  if (typeof origFetch !== "function") return;

  const API_LIMIT = 50;
  const BATCH_PAGES = 3; // 3 × 50 = 150 записей на виртуальную страницу
  const TARGET_LIMIT = API_LIMIT * BATCH_PAGES;
  const CACHE_TTL = 1500;
  const cache = new Map();
  const pending = new Map();

  function parseUrl(rawUrl) {
    try {
      const u = new URL(String(rawUrl), location.origin);
      if (u.hostname !== "fearproject.ru" && u.hostname !== "www.fearproject.ru") return null;
      if (!/^\/api\/admin\/anticheat\/?$/.test(u.pathname)) return null;
      return u;
    } catch (_) { return null; }
  }

  function paramsKey(u) {
    const parts = [];
    u.searchParams.forEach((value, key) => {
      if (key === "page" || key === "limit") return;
      parts.push(key + "=" + value);
    });
    return parts.sort().join("&");
  }

  async function fetchVirtualPage(u, page, limit) {
    const per = API_LIMIT;
    const serverPagesPerVirtual = Math.max(1, Math.round(limit / per));
    const firstServerPage = (page - 1) * serverPagesPerVirtual + 1;
    const items = [];
    let firstData = null;
    let total = 0;
    for (let i = 0; i < serverPagesPerVirtual; i++) {
      const su = new URL(u.toString());
      su.searchParams.set("page", String(firstServerPage + i));
      su.searchParams.set("limit", String(per));
      const res = await origFetch.call(window, su.pathname + su.search, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store"
      });
      if (!res.ok) return { error: res };
      const data = await res.json();
      if (!firstData) firstData = data;
      total = Number(data && data.total);
      const arr = data && Array.isArray(data.items) ? data.items : [];
      items.push(...arr);
      if (arr.length < per) break;
      if (Number.isFinite(total) && firstServerPage + i >= Math.ceil(total / per)) break;
    }
    const out = Object.assign({}, firstData || {}, {
      items,
      total: Number.isFinite(total) ? total : ((firstData && firstData.total) || 0),
      page,
      limit
    });
    return { data: out };
  }

  async function getVirtualResponse(u) {
    const reqLimit = Number(u.searchParams.get("limit"));
    const reqPage = Math.max(1, Math.floor(Number(u.searchParams.get("page")) || 1));
    const rawLimit = Number.isFinite(reqLimit) && reqLimit > API_LIMIT ? reqLimit : TARGET_LIMIT;
    const limit = Math.max(TARGET_LIMIT, Math.round(rawLimit / API_LIMIT) * API_LIMIT);
    const key = paramsKey(u) + "|" + reqPage + "|" + limit;
    const cached = cache.get(key);
    if (cached && Date.now() - cached.ts < CACHE_TTL) return cached.value;
    if (pending.has(key)) return pending.get(key);
    const promise = (async () => {
      const result = await fetchVirtualPage(u, reqPage, limit);
      let value;
      if (result.error) {
        const text = await result.error.text().catch(() => "");
        value = { __error: true, status: result.error.status, text };
      } else {
        value = result.data;
      }
      cache.set(key, { ts: Date.now(), value });
      return value;
    })().finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  }

  window.fetch = function (input, init) {
    try {
      const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
      if (method !== "GET") return origFetch.call(this, input, init);
      let url = "";
      if (typeof input === "string") url = input;
      else if (input && typeof input.url === "string") url = input.url;
      const u = parseUrl(url);
      if (!u) return origFetch.call(this, input, init);
      return getVirtualResponse(u).then((value) => {
        if (value && value.__error) {
          return new Response(value.text, { status: value.status, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
      }).catch(() => origFetch.call(this, input, init));
    } catch (_) {
      return origFetch.call(this, input, init);
    }
  };
})();
