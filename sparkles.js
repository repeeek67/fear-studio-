(() => {
  'use strict';
  if (window.__fearSparklesInited) return;
  window.__fearSparklesInited = true;

  const STORAGE_KEY = 'fearproject_sparkles_enabled';
  let enabled = localStorage.getItem(STORAGE_KEY) === 'true';
  let canvas = null;
  let ctx = null;
  let particles = [];
  let frame = null;
  let observer = null;
  let guardObserver = null;
  let scanTimer = 0;
  let bodyWatch = null;
  let ensureTimer = 0;
  let dpr = 1;

  const resize = () => {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const resizeHandler = () => {
    resize();
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (let i = 0; i < particles.length; i++) {
      if (particles[i].x > w) particles[i].x = Math.random() * w;
      if (particles[i].y > h) particles[i].y = Math.random() * h;
    }
  };

  const animate = () => {
    if (!ctx || !canvas) { frame = null; return; }
    if (!canvas.isConnected) { frame = null; scheduleEnsure(); return; }
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.phase += p.speed;
      p.x += p.drift;
      p.y += Math.sin(p.phase) * 0.35 + 0.15;
      if (p.y > h + 10) { p.y = -10; p.x = Math.random() * w; }
      if (p.x < -10) p.x = w + 10;
      if (p.x > w + 10) p.x = -10;
      const alpha = p.opacity * (0.55 + 0.45 * Math.sin(p.phase * 1.7));
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220, 235, 255,' + alpha + ')';
      ctx.fill();
    }
    frame = requestAnimationFrame(animate);
  };

  const startLoop = () => {
    if (frame) return;
    frame = requestAnimationFrame(animate);
  };

  const createCanvas = () => {
    if (canvas && canvas.isConnected) { startLoop(); return; }
    if (canvas && !canvas.isConnected) {
      if (document.body) document.body.appendChild(canvas);
      startLoop();
      return;
    }
    if (!document.body) return;
    canvas = document.createElement('canvas');
    canvas.className = 'fearproject-sparkles-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-fear-visual', 'sparkles');
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d', { alpha: true });
    resize();
    const count = Math.min(70, Math.max(30, Math.floor(window.innerWidth / 20)));
    particles = new Array(count);
    for (let i = 0; i < count; i++) {
      particles[i] = {
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        size: Math.random() * 2 + 0.6,
        opacity: Math.random() * 0.7 + 0.2,
        phase: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.025 + 0.008,
        drift: (Math.random() - 0.5) * 0.15,
      };
    }
    window.addEventListener('resize', resizeHandler, { passive: true });
    startLoop();
  };

  const destroyCanvas = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    window.removeEventListener('resize', resizeHandler);
    if (canvas) canvas.remove();
    canvas = null;
    ctx = null;
    particles = [];
  };

  const ensureSparklesAlive = () => {
    if (!enabled) return;
    if (!canvas || !canvas.isConnected) { createCanvas(); return; }
    if (!frame) startLoop();
  };

  const scheduleEnsure = () => {
    if (ensureTimer) return;
    ensureTimer = setTimeout(() => {
      ensureTimer = 0;
      ensureSparklesAlive();
    }, 80);
  };

  const setEnabled = (next) => {
    enabled = !!next;
    try { localStorage.setItem(STORAGE_KEY, String(enabled)); } catch (_) {}
    if (enabled) createCanvas();
    else destroyCanvas();
    document.querySelectorAll('.fearproject-sparkle-switch').forEach((item) => {
      item.classList.toggle('active', enabled);
    });
  };

  window.__fearSparklesSet = setEnabled;
  window.__fearSparklesEnabled = () => enabled;

  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    const next = e.newValue === 'true';
    if (next === enabled) return;
    enabled = next;
    if (enabled) createCanvas();
    else destroyCanvas();
    document.querySelectorAll('.fearproject-sparkle-switch').forEach((item) => {
      item.classList.toggle('active', enabled);
    });
  });

  const addSetting = () => {
    const snow = document.querySelector('.fearproject-snow-setting');
    if (!snow || snow.parentElement.querySelector('.fearproject-sparkle-setting')) return;
    const item = document.createElement('div');
    item.className = 'profile-modal-item fearproject-sparkle-setting';
    item.tabIndex = 0;
    item.setAttribute('role', 'button');
    item.innerHTML =
      '<span class="fear-visual-icon">✧</span><p>Искорки</p><span class="fearproject-sparkle-switch"><span></span></span>';
    const toggle = () => setEnabled(!enabled);
    item.addEventListener('click', toggle);
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggle();
      }
    });
    snow.insertAdjacentElement('afterend', item);
    document.querySelectorAll('.fearproject-sparkle-switch').forEach((el) => {
      el.classList.toggle('active', enabled);
    });
  };

  const scheduleSettingScan = () => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      addSetting();
      scheduleEnsure();
    }, 40);
  };

  const startSettingObserver = () => {
    if (observer) return;
    const root = document.body || document.documentElement;
    if (!root) return;
    observer = new MutationObserver(scheduleSettingScan);
    observer.observe(root, { childList: true, subtree: true });
  };

  const startGuardObserver = () => {
    if (guardObserver) return;
    const root = document.body || document.documentElement;
    if (!root) return;
    guardObserver = new MutationObserver((mutations) => {
      if (!enabled) return;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type !== 'childList' || !m.removedNodes || !m.removedNodes.length) continue;
        for (let j = 0; j < m.removedNodes.length; j++) {
          const n = m.removedNodes[j];
          if (n === canvas || (n.nodeType === 1 && n.classList && n.classList.contains('fearproject-sparkles-canvas'))) {
            canvas = null;
            ctx = null;
            frame = null;
            scheduleEnsure();
            return;
          }
        }
      }
      if (enabled && canvas && !canvas.isConnected) scheduleEnsure();
    });
    guardObserver.observe(root, { childList: true, subtree: true });
  };

  setInterval(() => { if (enabled) ensureSparklesAlive(); }, 2500);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && enabled) ensureSparklesAlive();
  });
  window.addEventListener('pageshow', () => { if (enabled) ensureSparklesAlive(); });

  const bootVisuals = () => {
    enabled = localStorage.getItem(STORAGE_KEY) === 'true';
    if (enabled) createCanvas();
    startSettingObserver();
    startGuardObserver();
    addSetting();
  };

  if (document.body) {
    bootVisuals();
  } else {
    bodyWatch = new MutationObserver(() => {
      if (document.body) {
        bodyWatch.disconnect();
        bodyWatch = null;
        bootVisuals();
      }
    });
    try { bodyWatch.observe(document.documentElement, { childList: true }); } catch (_) {}
    document.addEventListener('DOMContentLoaded', () => {
      if (bodyWatch) { bodyWatch.disconnect(); bodyWatch = null; }
      bootVisuals();
    }, { once: true });
  }
})();
