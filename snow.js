(() => {
  'use strict';
  if (window.__fearSnowInited) return;
  window.__fearSnowInited = true;

  const STORAGE_KEY = 'fearproject_snow_enabled';
  const readSetting = (key) => {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  };
  const writeSetting = (key, value) => {
    try { localStorage.setItem(key, value); } catch (_) {}
  };

  let enabled = readSetting(STORAGE_KEY) === 'true';
  let container = null;
  let observer = null;
  let guardObserver = null;
  let scanTimer = 0;
  let bodyWatch = null;
  let ensureTimer = 0;

  const mountTarget = () => document.documentElement || document.body;

  const createSnow = () => {
    if (container && container.isConnected) return;
    if (container && !container.isConnected) {
      const t = mountTarget();
      if (t) t.appendChild(container);
      return;
    }
    const host = mountTarget();
    if (!host) return;

    container = document.createElement('div');
    container.id = 'fearproject-snow';
    container.setAttribute('aria-hidden', 'true');
    container.setAttribute('data-fear-visual', 'snow');
    const frag = document.createDocumentFragment();
    const count = 48;
    for (let i = 0; i < count; i += 1) {
      const flake = document.createElement('span');
      flake.textContent = '•';
      flake.style.cssText =
        'left:' + (Math.random() * 100) + '%;' +
        'font-size:' + (Math.random() * 8 + 7) + 'px;' +
        'opacity:' + (Math.random() * 0.55 + 0.2) + ';' +
        'animation-delay:' + (Math.random() * -15) + 's;';
      flake.style.setProperty('animation-duration', (Math.random() * 8 + 7) + 's', 'important');
      frag.appendChild(flake);
    }
    container.appendChild(frag);
    host.appendChild(container);
  };

  const removeSnow = () => {
    if (container) {
      container.remove();
      container = null;
    }
  };

  const ensureSnowAlive = () => {
    if (!enabled) return;
    if (!container || !container.isConnected) createSnow();
  };

  const scheduleEnsure = () => {
    if (ensureTimer) return;
    ensureTimer = setTimeout(() => {
      ensureTimer = 0;
      ensureSnowAlive();
    }, 80);
  };

  const updateSwitch = () => {
    document.querySelectorAll('.fearproject-snow-switch').forEach((item) => {
      item.classList.toggle('active', enabled);
    });
  };

  const setSnow = (next) => {
    enabled = !!next;
    writeSetting(STORAGE_KEY, String(enabled));
    if (enabled) createSnow();
    else removeSnow();
    updateSwitch();
  };

  window.__fearSnowSet = setSnow;
  window.__fearSnowEnabled = () => enabled;

  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    const next = e.newValue === 'true';
    if (next === enabled) return;
    enabled = next;
    if (enabled) createSnow();
    else removeSnow();
    updateSwitch();
  });

  const addSetting = () => {
    const modal = document.querySelector('.profile-modal');
    if (!modal || modal.querySelector('.fearproject-snow-setting')) return;
    const item = document.createElement('div');
    item.className = 'profile-modal-item fearproject-snow-setting';
    item.tabIndex = 0;
    item.setAttribute('role', 'button');
    item.innerHTML =
      '<span class="fear-visual-icon">✦</span><p>Снег</p><span class="fearproject-snow-switch"><span></span></span>';
    const toggle = () => setSnow(!enabled);
    item.addEventListener('click', toggle);
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggle();
      }
    });
    modal.appendChild(item);
    updateSwitch();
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
    const root = document.documentElement || document.body;
    if (!root) return;
    guardObserver = new MutationObserver((mutations) => {
      if (!enabled) return;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type !== 'childList' || !m.removedNodes || !m.removedNodes.length) continue;
        for (let j = 0; j < m.removedNodes.length; j++) {
          const n = m.removedNodes[j];
          if (n === container || (n.nodeType === 1 && n.id === 'fearproject-snow')) {
            container = null;
            scheduleEnsure();
            return;
          }
        }
      }
      if (enabled && container && !container.isConnected) scheduleEnsure();
    });
    guardObserver.observe(root, { childList: true, subtree: true });
  };

  setInterval(() => { if (enabled) ensureSnowAlive(); }, 2500);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && enabled) ensureSnowAlive();
  });
  window.addEventListener('pageshow', () => { if (enabled) ensureSnowAlive(); });

  const bootVisuals = () => {
    enabled = readSetting(STORAGE_KEY) === 'true';
    if (enabled) createSnow();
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
