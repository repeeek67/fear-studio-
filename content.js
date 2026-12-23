(() => {
  if (window.__FEAR_CUSTOMIZER__) return;
  window.__FEAR_CUSTOMIZER__ = true;

  const SITE = "https://fearproject.ru";
  const SETTINGS_KEY = "fearSettings";
  const PUNISHMENT_ENDPOINT = SITE + "/api/admin/punishments/ban";

  // В основной версии расширения раздел «Гайды» не используется.
  // Прячем его и по ссылке, и по подписи — сайт меняет DOM между SPA-переходами.
  const hideGuidesNavigation = () => {
    document.querySelectorAll('a, button, [role="link"], .header-nav-button').forEach((item) => {
      const text = (item.textContent || '').trim().replace(/\s+/g, ' ');
      const href = item.getAttribute && (item.getAttribute('href') || '');
      if (/гайды|guides?|manual/i.test(text) || /guide|manual/i.test(href)) {
        item.style.setProperty('display', 'none', 'important');
      }
    });
  };
  hideGuidesNavigation();
  new MutationObserver(hideGuidesNavigation).observe(document.documentElement, { childList: true, subtree: true });

  // У штатной кнопки «Принять» сайт подменяет hover на синий. Применяем
  // акцент темы напрямую, чтобы это не зависело от порядка CSS-стилей SPA.
  const keepTicketAcceptTheme = (event) => {
    const target = event.target && event.target.closest && event.target.closest('.default-button.blue');
    if (!target || !/^принять$/i.test((target.textContent || '').trim())) return;
    target.style.setProperty('background', 'var(--fp-accent)', 'important');
    target.style.setProperty('background-color', 'var(--fp-accent)', 'important');
    target.style.setProperty('border-color', 'var(--fp-accent)', 'important');
    target.style.setProperty('color', 'var(--fp-text)', 'important');
    target.style.setProperty('box-shadow', '0 6px 18px color-mix(in srgb, var(--fp-accent) 42%, transparent)', 'important');
  };
  document.addEventListener('pointerover', keepTicketAcceptTheme, true);
  document.addEventListener('focusin', keepTicketAcceptTheme, true);

  const DEFAULT_SETTINGS = {
    enabled: true,
    preset: "default",
    colors: {
      bg: "#0F0E19",
      surface: "#1B1A25",
      surface2: "#28263C",
      accent: "#4D70EF",
      text: "#ffffff",
      text2: "#A5ACC7"
    },
    fontSize: 14,
    bgImage: "",
    bgDim: 40,
    fontFamily: "original",
    headingFont: "original",
    glass: false,
    animation: "none",
    features: {
      moreButton: true,
      altBoxes: true,
      summary: true,
      rulePills: true,
      spamPills: true,
      roleBadges: true,
      anticheat: true,
      hideWarning: true
    },
    customCSS: ""
  };
  const THEME_ANIMATIONS = ["none", "aurora", "neon", "stars", "lava", "grid", "breeze"];
  const FEATURE_KEYS = ["moreButton", "altBoxes", "summary", "rulePills", "spamPills", "roleBadges", "anticheat", "hideWarning"];

  const FONT_IMPORTS = {
    "Inter": "Inter:wght@400;500;600;700;800",
    "Roboto": "Roboto:wght@400;500;700",
    "Montserrat": "Montserrat:wght@400;500;600;700;800",
    "Manrope": "Manrope:wght@400;500;600;700;800",
    "Open Sans": "Open+Sans:wght@400;500;600;700",
    "Rubik": "Rubik:wght@400;500;600;700",
    "Comfortaa": "Comfortaa:wght@400;500;600;700",
    "PT Sans": "PT+Sans:wght@400;700",
    "Exo 2": "Exo+2:wght@400;500;600;700;800",
    "Unbounded": "Unbounded:wght@400;500;600;700;800",
    "Oswald": "Oswald:wght@400;500;600;700",
    "Nunito": "Nunito:wght@400;500;600;700;800",
    "Russo One": "Russo+One",
    "Press Start 2P": "Press+Start+2P"
  };

  let settings = null;
  let localBgImage = "";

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
      features: Object.assign({}, DEFAULT_SETTINGS.features),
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
    next.animation = THEME_ANIMATIONS.includes(value.animation) ? value.animation : "none";
    const rawFeatures = value.features && typeof value.features === "object" ? value.features : {};
    FEATURE_KEYS.forEach((key) => { next.features[key] = rawFeatures[key] !== false; });

    if (value.colors && typeof value.colors === "object") {
      Object.keys(next.colors).forEach((key) => {
        if (isHexColor(value.colors[key])) next.colors[key] = value.colors[key];
      });
    }

    return next;
  }

  // ---------- THEME ----------

  function buildThemeCSS(s) {
    const normalized = normalizeSettings(s);
    const c = normalized.colors;
    const accent = c.accent;
    const border = "color-mix(in srgb, " + c.text + " 14%, transparent)";
    const r = [];
    r.push(
      ":root{" +
        "--fp-bg:" + c.bg + ";" +
        "--fp-surface:" + c.surface + ";" +
        "--fp-surface2:" + c.surface2 + ";" +
        "--fp-accent:" + accent + ";" +
        "--fp-text:" + c.text + ";" +
        "--fp-text2:" + c.text2 + ";" +
        "--fp-border:" + border + ";" +
        "--fp-font-size:" + normalized.fontSize + "px;" +
      "}"
    );
    const bgImg = normalized.bgImage === "local" ? localBgImage : normalized.bgImage;
    if (bgImg) {
      r.push("html{background:var(--fp-bg)!important}");
      r.push("html{background-image:linear-gradient(color-mix(in srgb,var(--fp-bg) " + normalized.bgDim + "%,transparent),color-mix(in srgb,var(--fp-bg) " + normalized.bgDim + "%,transparent)),url(\"" + bgImg.replace(/"/g, '\\"') + "\")!important;background-size:cover!important;background-position:center!important;background-repeat:no-repeat!important;background-attachment:fixed!important}");
      r.push("body{background:transparent!important;color:var(--fp-text)!important}");
    } else {
      r.push("html{background:var(--fp-bg)!important}");
      r.push("body{background:var(--fp-bg)!important;color:var(--fp-text)!important}");
    }
    r.push(".app,.wrapper{background:transparent!important}");
    r.push(".header-nav-buttons,nav.header-nav .header-nav-buttons{background:color-mix(in srgb,var(--fp-bg) 86%,var(--fp-accent) 14%)!important;border:1px solid color-mix(in srgb,var(--fp-accent) 34%,var(--fp-border))!important;box-shadow:0 12px 32px color-mix(in srgb,var(--fp-bg) 60%,transparent),0 0 22px color-mix(in srgb,var(--fp-accent) 10%,transparent),inset 0 1px 0 color-mix(in srgb,var(--fp-text) 7%,transparent)!important;}");
    r.push(".header-nav-buttons .header-nav-button{background:transparent!important;border-color:transparent!important;color:var(--fp-text)!important;transition:color .22s ease,background-color .22s ease,border-color .22s ease,transform .22s ease,box-shadow .22s ease!important;}");
    r.push(".header-nav-buttons .header-nav-button:hover,.header-nav-buttons .header-nav-button-active,.header-nav-buttons .header-nav-button[aria-current=page]{background:color-mix(in srgb,var(--fp-accent) 24%,var(--fp-bg) 76%)!important;border-color:color-mix(in srgb,var(--fp-accent) 46%,transparent)!important;color:var(--fp-text)!important;}");
    r.push("html,body,.wrapper{font-size:var(--fp-font-size)!important}");

    // surfaces
    r.push(".data-table__row,.promo-stat-card,.home-stats-item,.profile-box,.grp-row,.profile-stat,.friend-card{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".modal-all{background:color-mix(in srgb,var(--fp-surface) 78%,transparent)!important;backdrop-filter:blur(16px) saturate(150%)!important;-webkit-backdrop-filter:blur(16px) saturate(150%)!important}");
    r.push(".mode-card,.mode-card--open{background:color-mix(in srgb, var(--fp-surface) 42%, transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".profile-box-content-input input,.adm-input,.adm-text-input,.filemgr__inner,.adminlog__row{background:color-mix(in srgb, var(--fp-surface) 45%, transparent)!important;color:var(--fp-text)!important}");
    r.push(".segment-picker{background:var(--fp-bg)!important}");
    r.push(".profile-box-content-fast-btns{flex-wrap:wrap!important}");
    r.push(".profile-box-content-fast-btn{background-color:var(--fp-surface2)!important}");
    r.push(".profile-iconbtn,.profile-iconbtn:hover{background:color-mix(in srgb, var(--fp-surface) 45%, transparent)!important;color:var(--fp-text)!important}");
    r.push(".footer{background:color-mix(in srgb, var(--fp-surface) 42%, transparent)!important}");

    // borders
    r.push(".mode-card,.data-table__row,.promo-stat-card,.home-stats-item,.grp-row,.profile-box,.footer,.period-trigger,.adm-input,.drop-pager-btn,.sched-day,.friend-card{border-color:var(--fp-border)!important}");

    // text
    r.push(".profile-name,.modal-title-all,.profile-box-content-title,.profile-box-title,.footer-title-name,.data-table__cell{color:var(--fp-text)!important}");
    r.push(".picker-choose,.segment-picker{color:var(--fp-text)!important}");
    r.push(".profile-box-content-title span,.footer-nav-button,.footer-title-copyright,.profile-tab,.period-caret{color:var(--fp-text2)!important}");

    // statistics
    r.push(".profile-stat-value{color:var(--fp-text)!important}");
    r.push(".profile-stat-label,.profile-stat-sub{color:var(--fp-text2)!important}");
    r.push(".profile-kd-bar{background:var(--fp-border)!important}");

    // player card
    r.push(".profile-activity:not(.profile-activity--online){color:var(--fp-text2)!important}");
    r.push(".profile-level-track{background:var(--fp-border)!important}");
    r.push(".profile-level-fill{background:var(--fp-accent)!important}");
    r.push(".profile-level-xp{color:var(--fp-text2)!important}");
    r.push(".profile-banner,.profile-banner:after{display:none!important}");
    r.push(".profile-like:not(.is-active),.profile-rewards,.profile-menu-btn,.profile-badge-slot:not(.profile-badge-slot--empty){background:color-mix(in srgb,var(--fp-surface) 45%,transparent)!important}");

    // skin changer bar (inventory header)
    r.push(".profile-box-container-inv-settings{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".profile-box-container-inv-settings-list-item-group{color:var(--fp-text2)!important}");
    r.push(".profile-box-container-inv-settings-list-item-group-public{color:var(--fp-text)!important}");
    r.push(".black{background:color-mix(in srgb,var(--fp-surface) 42%,transparent)!important;color:var(--fp-text)!important}");

    // accent
    r.push(".blue,.dur-save--blue,.drop-pager-num.active,.sched-day.is-on,.ctl-btn--primary,.shop-tier-active.shop-tier-premium,.badge--premium{background:var(--fp-accent)!important;border-color:var(--fp-accent)!important}");
    r.push(".blue:hover:not(:disabled){background:color-mix(in srgb, var(--fp-accent) 82%, #000 18%)!important}");
    r.push(".profile-tab--active{border-bottom-color:var(--fp-accent)!important}");
    r.push(".online-point{background:var(--fp-accent)!important}");
    r.push(".mode-card--over{box-shadow:inset 0 0 0 1.5px var(--fp-accent)!important}");
    r.push(".adm-input:focus,.period-trigger:hover,.dur-add:hover,.drop-pager-btn:hover:not(:disabled),.drop-pager-num:hover:not(:disabled){border-color:var(--fp-accent)!important}");
    r.push(".rules-p a,.rules-punish-text a,.profile-cell-link:hover>p,.period-check,.ctl-check input:checked+.ctl-check__box{color:var(--fp-accent)!important}");
    r.push(".ctl-check input:checked+.ctl-check__box{background:var(--fp-accent)!important;border-color:var(--fp-accent)!important}");
    r.push(".picker-choose.picked,.picker-choose.picked:hover{background:color-mix(in srgb, var(--fp-accent) 26%, transparent)!important;color:var(--fp-text)!important}");

    // rules page
    r.push(".rules-left{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".rules-text{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".rules-p,.rules-num{color:var(--fp-text)!important}");
    r.push(".rules-punish{background:color-mix(in srgb,var(--fp-surface) 82%,#000 18%)!important}");
    r.push(".rules-punish-text{color:var(--fp-accent)!important}");
    r.push(".rules-item{color:var(--fp-text)!important}");
    r.push(".rules-item-active,.rules-item:hover{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important}");
    r.push(".fear-cz-rules-search{padding:12px 16px;background:color-mix(in srgb,var(--fp-surface) 58%,transparent);border-radius:12px;margin-bottom:16px;backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%)}");
    r.push(".fear-cz-rules-search input{width:100%;background:color-mix(in srgb,var(--fp-bg) 45%,transparent);border:1px solid var(--fp-border);border-radius:8px;padding:10px 12px;color:var(--fp-text);font-size:14px;outline:none}");
    r.push(".fear-cz-rules-search input::placeholder{color:var(--fp-text2)}");
    r.push(".fear-cz-rules-search input:focus{border-color:var(--fp-accent)}");
    r.push(".fear-cz-rules-counter{margin-top:8px;font-size:12px;color:var(--fp-text2)}");
    r.push(".fear-cz-rules-hints{margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}");
    r.push(".fear-cz-rules-hint-label{font-size:12px;color:var(--fp-text2)}");
    r.push(".fear-cz-rules-hint-btn{background:color-mix(in srgb,var(--fp-accent) 15%,transparent);border:1px solid color-mix(in srgb,var(--fp-accent) 40%,transparent);color:var(--fp-accent);border-radius:6px;padding:4px 10px;font-size:12px;cursor:pointer;transition:all 0.15s}");
    r.push(".fear-cz-rules-hint-btn:hover{background:color-mix(in srgb,var(--fp-accent) 25%,transparent);border-color:var(--fp-accent)}");
    r.push(".fear-cz-rules-results{display:flex;flex-direction:column;width:100%}");
    r.push(".fear-cz-rules-cat{padding:14px 4px 6px;font-weight:700;font-size:13px;text-transform:uppercase;letter-spacing:.4px;color:var(--fp-accent)!important}");

    // admin panel sidebar
    r.push(".admin-left{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".admin-item{color:var(--fp-text)!important}");
    r.push(".admin-item svg{fill:var(--fp-text2)!important}");
    r.push(".admin-item-active,.admin-item:hover{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important}");
    r.push(".admin-item-active svg,.admin-item-active svg path{fill:var(--fp-accent)!important}");
    r.push(".admin-type,.leader-type{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".admin-title{color:var(--fp-text)!important}");
    r.push(".text-input{background:var(--fp-bg)!important}");
    r.push(".text-input:hover{outline-color:var(--fp-border)!important}");
    r.push(".text-input:focus-within{outline-color:var(--fp-accent)!important}");
    r.push(".text-input input{color:var(--fp-text)!important}");
    r.push(".text-input input::placeholder{color:var(--fp-text2)!important}");

    // --- comprehensive text color overrides ---
    r.push(".profile-name,.profile-iconbtn,.profile-menu-btn,.profile-menu-item,.profile-rewards,.profile-stat-value,.profile-tab--active,.profile-box-title,.profile-box-content-title,.profile-box-content-input input,.profile-box-content-big-input input,.profile-box-content-fast-btn,.profile-box-inv,.profile-box-social-item,.profile-modal-item,.profile-badge-tip-title,.profile-promocode,.profile-box-container-inv-settings-item,.profile-box-container-inv-settings-list-item-group-public{color:var(--fp-text)!important}");
    r.push(".profile-menu-item svg,.profile-modal-item svg{fill:var(--fp-text2)!important}");
    r.push(".profile-menu-item:hover svg,.profile-modal-item:hover svg{fill:var(--fp-text)!important}");
    r.push(".shop-header,.shop-item-banner,.shop-item-title,.shop-item-price,.shop-item-discount,.shop-item-note-value,.shop-benefit,.shop-more,.shop-features-title,.shop-feature-name,.shop-feat-drop-text,.shop-feat-slot-name,.shop-feat-xp-level,.shop-admin-row,.shop-admin-badge,.shop-report-value,.shop-check-title,.shop-segment-item:hover,.shop-segment-item-active,.shop-tier:hover,.shop-tier-active.shop-tier-premium,.shop-tier-active.shop-tier-admin{color:var(--fp-text)!important}");
    r.push(".chat-block input,.chat-title,.chat-help-button,.message-title p{color:var(--fp-text)!important}");
    r.push(".admin-title,.admin-item,.admin-list-item-name,.adminlog__admin,.adminlog__detail,.adminlog__filter:hover,.adminlog__filter--active,.admin-settings-title,.admin-settings-tab.active,.admin-settings-tab:hover,.adm-input,.adm-text-input,.adm-block__title,.ctl-btn,.ctl-btn--primary,.icon-btn:hover,.filemgr__name,.filemgr__op:hover,.filemgr__op--active,.filemgr__res-name,.filemgr__chip,.filemgr__editor-name,.filemgr__textarea,.grp-row__title,.grp-section__title,.grp-perm__title,.grp-radio:hover,.data-table__cell,.dchart-pbubble,.dur-save,.durations-title,.drop-history-title,.drop-history-name,.drop-history-price,.drop-stat-value,.drop-status-text,.drop-pager-btn,.drop-pager-num,.promo-code,.promo-reward,.promo-stat-value,.promo-user-name,.promo-tip-row,.server-item,.server-info,.server-info-name,.server-bulk__title,.servers-back,.servers-gamemode,.servers-mode-name,.servers-mode-online,.servers-right-header,.sched-day.is-on,.sched-day:hover,.period-option.active,.period-option:hover,.period-trigger{color:var(--fp-text)!important}");
    r.push(".modal-heading,.modal-title-all,.modal-title-rewards,.title-promo,.confirm-dialog-title,.confirm-dialog__message,.confirm-dialog-btn,.location-modal-item,.block-info-modal-item-content,.block-info-modal-item-content-name{color:var(--fp-text)!important}");
    r.push(".skinchanger-card-title,.skinchanger-input-title,.skinchanger-addons-title,.skinchanger-close:hover,.skinchanger-float-input,.skinchanger-wear-fast-button,.skinchanger-wear-fast-skin-button,.skin-name{color:var(--fp-text)!important}");
    r.push(".storage-title,.storage-empty-title,.store-name,.store-weapon,.store-price,.store-badge,.store-action,.store-sold,.store-status,.withdraw-btn,.withdraw-name{color:var(--fp-text)!important}");
    r.push(".event-banner-title,.event-banner-desc,.event-banner-balance-num,.event-banner-rates-title,.event-banner-rate-mode,.event-banner-timer-num,.event-banner-timer-separator,.event-task-title-text,.event-task-title-reward,.event-task-desc,.event-challenges-section-title,.event-challenges-task-bar-btn,.event-challenges-task-bar-wrapper p,.event-challenges-overlay-text,.event-challenges-notstarted-text,.event-challenges-notstarted-timer,.event-challenges-done-icon,.event-reward-num,.event-reward-remaining,.event-reward-info-num,.event-reward-checkbox-not-claimed,.home-event-banner-title,.home-event-banner-info-timer p,.home-banner-title,.home-mode-title,.home-stat-item-info p{color:var(--fp-text)!important}");
    r.push(".red,.blue,.yellow,.yellow-light,.black,.badge,.trs-badge,.trs-bubble,.trs-celestial,.picker-choose,.picker-choose:visited,.segment-picker,.rules-item,.rules-num,.rules-p,.custom-checkbox-text,.ui-select-trigger,.ui-select-option.is-active,.ui-select-option.is-selected,.ui-select--field:hover,.ui-multiselect-chip-x:hover,.text-input input,.form-check,.form-search,.filter-button.active,.status-open,.nav-item,.pager__btn,.bonus-btn,.bonus-card-title,.bonuses-title,.bonus-points-val,.reward-prize,.ticket-info-text,.ticket-info-result-header,.ticket-info-result-button-player-name,.ticket-info-reason-text,.online-count,.online-tip-time,.online-tip-row b,.stats-item-block-title,.stats-item-block-num,.server-new,.discount-name,.drop-cell-total,.footer-title-name,.footer-nav-button:hover,.auth-locked-1,.auth-locked-1 p,.header-info-text-content,.header-nav-balance,.header-nav-button,.page-header,.container-tech-text,.reports-count-badge,.last-drop-price,.last-drop-title,.top-drop-price{color:var(--fp-text)!important}");

    // SVG fill overrides
    r.push(".footer-social svg:hover path{fill:var(--fp-text)!important}");
    r.push(".skinchanger-sticker:hover svg path{fill:var(--fp-text)!important}");
    r.push(".store-spinner{border-color:color-mix(in srgb,var(--fp-text) 25%,transparent)!important;border-top-color:var(--fp-text)!important}");
    r.push(".profile-box-content-input-select{color:var(--fp-text)!important}");

    // glass effects for more elements
    r.push(".header-block,.footer-block,.mobile-nav,.header-nav-balance,.profile-iconbtn,.profile-menu-btn,.profile-rewards,.profile-like,.profile-box-content-input input,.profile-box-content-input-select,.profile-box-content-big-input,.profile-box-container-inv-settings,.profile-box-container-inv-settings-item,.store-price,.store-badge,.store-action,.store-sold,.store-status,.store-timer,.shop-feat-slot,.servers-back,.servers-setting,.servers-settings,.servers-mode-online,.home-mode-online,.home-event-banner-arrow,.event-banner-timer-wrapper,.event-challenges-task-bar-fulled,.event-reward-slider,.pager__btn:hover,.pager__btn--active,.payment-promo-status,.ui-select--field{backdrop-filter:blur(16px) saturate(160%)!important;-webkit-backdrop-filter:blur(16px) saturate(160%)!important}");

    // ticket page backgrounds
    r.push(".ticket-info,.ticket-info-result{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;border-color:var(--fp-border)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".ticket-info-chat-content{background:var(--fp-bg)!important;border-color:var(--fp-border)!important}");
    r.push(".ticket-info-reason{background:color-mix(in srgb,var(--fp-text) 4%,transparent)!important}");
    r.push(".servers-back{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;color:var(--fp-text)!important;border-color:var(--fp-border)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".servers-back:hover{background:color-mix(in srgb,var(--fp-surface2) 70%,transparent)!important;border-color:var(--fp-border)!important;box-shadow:0 8px 24px rgba(0,0,0,.25)!important}");

    // servers page backgrounds
    r.push(".servers-mode,.servers-gamemode{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;color:var(--fp-text)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".servers-locations{background:color-mix(in srgb,var(--fp-surface2) 60%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".server-item{background:color-mix(in srgb,var(--fp-text) 4%,transparent)!important;color:var(--fp-text)!important;border-color:var(--fp-border)!important}");
    r.push(".server-bulk{background:var(--fp-surface)!important}");
    r.push(".server-gradient{background:linear-gradient(90deg,color-mix(in srgb,var(--fp-bg) 90%,transparent) 10%,color-mix(in srgb,var(--fp-bg) 40%,transparent) 45%,color-mix(in srgb,var(--fp-bg) 45%,transparent) 70%,transparent)!important}");
    r.push(".servers-gamemodes,.servers-gamemodes-text{color:var(--fp-text2)!important}");
    r.push(".mode-card__name{color:var(--fp-text)!important}");

    // drop cards
    r.push(".top-drop-item{background:linear-gradient(180deg,var(--rank) -35%,rgba(0,0,0,0) 60%),var(--fp-surface)!important}");
    r.push(".last-drop-item{background:linear-gradient(270deg,rgba(0,0,0,0) 35%,var(--rarity,#4D70EF) 100%),var(--fp-surface)!important}");
    r.push(".top-drop-rank{background:var(--fp-bg)!important}");

    r.push(".text-input input::placeholder{color:var(--fp-text2)!important}");
    r.push(".text-input svg path{fill:var(--fp-text2)!important}");
    r.push(".text-input.skinchanger-search{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important}");

    // header profile dropdown
    r.push(".profile-modal{background:color-mix(in srgb,var(--fp-surface) 70%,transparent)!important;border:2px solid color-mix(in srgb,var(--fp-text) 10%,transparent)!important;backdrop-filter:blur(16px) saturate(150%)!important;-webkit-backdrop-filter:blur(16px) saturate(150%)!important}");
    r.push(".profile-modal-item{color:var(--fp-text)!important}");
    r.push(".profile-modal-item svg{fill:var(--fp-text)!important}");
    r.push(".profile-modal-divider{background:var(--fp-border)!important}");
    r.push(".profile-menu-list{background:var(--fp-surface)!important;border:2px solid color-mix(in srgb,var(--fp-surface) 78%,#000 22%)!important}");
    r.push(".profile-menu-btn{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important;color:var(--fp-text)!important}");
    r.push(".profile-menu-btn.is-open,.profile-menu-btn:hover{background:color-mix(in srgb,var(--fp-text) 9%,transparent)!important}");
    r.push(".profile-menu-item{color:var(--fp-text)!important}");
    r.push(".profile-menu-item svg{color:var(--fp-text2)!important;fill:var(--fp-text2)!important}");
    r.push(".profile-menu-item:hover{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important}");
    r.push(".profile-menu-item:hover svg{color:var(--fp-text)!important;fill:var(--fp-text)!important}");

    // main menu (header + server/mode select)
    r.push(".header-nav-button{color:var(--fp-text)!important}");
    r.push(".header-nav-button-active{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important}");
    r.push(".header-nav-button:hover{border-color:var(--fp-border)!important}");
    r.push(".header-info-text-title{color:var(--fp-text2)!important}");
    r.push(".header-info-text-content{color:var(--fp-text)!important}");
    r.push(".header-nav-balance{background:linear-gradient(0deg,rgba(255,255,255,.07),rgba(255,255,255,.07)),linear-gradient(270deg,rgba(43,42,52,0),color-mix(in srgb,var(--fp-accent) 12%,transparent))!important;color:var(--fp-text)!important}");
    r.push(".home-mode-item{background:color-mix(in srgb,var(--fp-surface) 45%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".home-mode-title{color:var(--fp-text)!important}");
    r.push(".home-mode-online{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important}");
    r.push(".online-count{color:var(--fp-text)!important}");
    r.push(".online-text{color:var(--fp-text2)!important}");
    r.push(".mode-gradient{background:linear-gradient(180deg,transparent,var(--fp-bg) 100%)!important}");

    // profile settings page (trade link + discord bind)
    r.push(".profile-box-title,.profile-box-content-title{color:var(--fp-text)!important}");
    r.push(".profile-box-content-title span{color:var(--fp-text2)!important}");
    r.push(".profile-box-social-item{background:var(--fp-surface)!important;color:var(--fp-text)!important}");
    r.push(".profile-box-social-item svg path{fill:var(--fp-text2)!important}");
    r.push(".profile-box-content-input input{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important;color:var(--fp-text)!important}");
    r.push(".profile-box-content-input input:hover{outline-color:var(--fp-border)!important}");
    r.push(".profile-box-content-input input:focus-within{outline-color:var(--fp-accent)!important}");
    r.push(".profile-box-content-input input::placeholder{color:var(--fp-text2)!important}");

    // shop page
    r.push(".shop-header,.shop-features-title,.shop-feature-name,.shop-item-title,.shop-item-price,.shop-feat-slot-name,.shop-feat-drop-text,.shop-feat-xp-level,.shop-check-title,.shop-report-value,.shop-item-note-value,.confirm-dialog-title,.confirm-dialog__message{color:var(--fp-text)!important}");
    r.push(".shop-segment-item,.shop-item-oldprice,.shop-feature-desc,.shop-feat-xp-count,.shop-report-label,.shop-report-copy,.shop-rules,.shop-admin-meta svg,.shop-check-desc{color:var(--fp-text2)!important}");
    r.push(".shop-segment-item-active,.shop-segment-item-active:hover,.shop-segment-item:hover{color:var(--fp-text)!important}");
    r.push(".shop-segment-indicator{background:color-mix(in srgb,var(--fp-text) 9%,transparent)!important}");
    r.push(".shop-item{background:linear-gradient(180deg,color-mix(in srgb,var(--fp-accent) 14%,var(--fp-surface)) 0%,var(--fp-surface) 100%)!important}");
    r.push(".shop-benefit{background:color-mix(in srgb,var(--fp-text) 4%,transparent)!important}");
    r.push(".shop-item-wrap.shop-item-featured{background:var(--fp-surface)!important}");
    r.push(".shop-item-title svg,.shop-benefit svg{color:var(--fp-accent)!important}");
    r.push(".shop-item-note{background:color-mix(in srgb,var(--fp-text) 9%,transparent)!important}");
    r.push(".shop-feature-content{background:var(--fp-surface2)!important}");
    r.push(".shop-feat-xp-track{background:var(--fp-border)!important}");
    r.push(".shop-feat-xp-fill{background:var(--fp-accent)!important}");
    r.push(".shop-tier{background:var(--fp-surface2)!important;color:var(--fp-text2)!important}");
    r.push(".shop-tier:hover{color:var(--fp-text)!important}");
    r.push(".shop-tier-active.shop-tier-premium{background:var(--fp-accent)!important;color:var(--fp-text)!important}");
    r.push(".shop-tier-active.shop-tier-admin{background:#DD4242!important;color:#ffffff!important}");
    r.push(".shop-tier-active.shop-tier-admin-plus{background:#FAB13B!important;color:#0F0E19!important}");
    r.push(".shop-section-divider{background:var(--fp-border)!important}");
    r.push(".shop-report-row{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important}");
    r.push(".shop-admin-badge{background:var(--fp-surface2)!important;color:var(--fp-text)!important}");
    r.push(".default-button.blue{background:var(--fp-accent)!important}");
    r.push(".confirm-dialog-btn{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important;color:var(--fp-text)!important}");
    r.push(".confirm-dialog-btn:hover{background:color-mix(in srgb,var(--fp-text) 9%,transparent)!important}");
    r.push(".confirm-dialog-btn--blue,.confirm-dialog-btn--blue:hover{background:var(--fp-accent)!important}");
    r.push(".default-toast,.success-toast{background:linear-gradient(90deg,var(--fp-surface2),var(--fp-surface))!important}");
    r.push(".error-toast{background:linear-gradient(90deg,#453737,var(--fp-surface))!important}");

    // chat widget
    r.push(".chat{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".chat-block{background:color-mix(in srgb,var(--fp-text) 6%,transparent)!important}");
    r.push(".chat-title{color:var(--fp-text)!important}");
    r.push(".chat-title svg path{fill:var(--fp-text)!important}");
    r.push(".chat-close svg rect{fill:var(--fp-text)!important;fill-opacity:0.07!important}");
    r.push(".chat-close svg path{fill:var(--fp-text2)!important}");
    r.push(".chat-close:hover svg rect{fill:var(--fp-accent)!important;fill-opacity:0.15!important}");
    r.push(".chat-close:hover svg path{fill:var(--fp-accent)!important}");
    r.push(".message-title p{color:var(--fp-text)!important}");
    r.push(".chat-message-id span{color:var(--fp-text2)!important}");
    r.push(".message-text{color:var(--fp-text2)!important}");
    r.push(".chat-block input{color:var(--fp-text)!important}");
    r.push(".chat-block input::placeholder{color:var(--fp-text2)!important}");
    r.push(".chat-block>svg rect{fill:var(--fp-text2)!important;fill-opacity:0.1!important}");
    r.push(".chat-block>svg path{fill:var(--fp-text)!important}");
    r.push(".chat-block>svg:hover rect{fill:var(--fp-accent)!important;fill-opacity:0.2!important}");
    r.push(".chat-block>svg:hover path{fill:var(--fp-accent)!important}");
    r.push(".chat-help-button{background:var(--fp-surface)!important;border-color:var(--fp-border)!important;color:var(--fp-text)!important}");
    r.push(".chat-help-button:hover{background:var(--fp-surface2)!important}");
    r.push(".chat-modal{background:var(--fp-surface)!important;box-shadow:0 0 20px color-mix(in srgb,#000 40%,transparent)!important}");

    // fear history & profile extension buttons theme styling
    r.push(".fear-profile-nav-item{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;border:1px solid var(--fp-border)!important;color:var(--fp-text)!important}");
    r.push(".fear-profile-nav-item:hover{background:color-mix(in srgb,var(--fp-surface) 85%,transparent)!important;border-color:var(--fp-accent)!important;color:#fff!important;box-shadow:0 4px 12px color-mix(in srgb,var(--fp-accent) 30%,transparent)!important}");
    r.push("#fear-history-overlay{background:color-mix(in srgb,var(--fp-bg) 75%,rgba(0,0,0,0.85))!important}");
    r.push(".fear-history-modal{background:linear-gradient(135deg,color-mix(in srgb,var(--fp-bg) 92%,#000) 0%,color-mix(in srgb,var(--fp-surface) 92%,#000) 50%,color-mix(in srgb,var(--fp-bg) 92%,#000) 100%)!important;border:1px solid var(--fp-border)!important;box-shadow:0 25px 80px rgba(0,0,0,0.7),0 0 40px color-mix(in srgb,var(--fp-accent) 20%,transparent)!important}");
    r.push(".fear-history-header::before{background:linear-gradient(90deg,transparent,var(--fp-accent),transparent)!important}");
    r.push(".fear-history-search-box{background:color-mix(in srgb,var(--fp-surface) 50%,transparent)!important;border-color:var(--fp-border)!important;color:var(--fp-text)!important}");
    r.push(".fear-history-search-box:focus-within{border-color:var(--fp-accent)!important;box-shadow:0 0 16px color-mix(in srgb,var(--fp-accent) 25%,transparent)!important}");
    r.push(".fear-history-search-box input{color:var(--fp-text)!important}");
    r.push(".fear-history-search-box input::placeholder{color:var(--fp-text2)!important}");
    r.push(".fear-type-segment{background:color-mix(in srgb,var(--fp-surface) 35%,transparent)!important;border:1px solid var(--fp-border)!important;color:var(--fp-text2)!important}");
    r.push(".fear-type-segment:hover{background:color-mix(in srgb,var(--fp-surface) 65%,transparent)!important;color:var(--fp-text)!important}");
    r.push(".fear-type-segment.picked{background:var(--fp-accent)!important;border-color:var(--fp-accent)!important;color:#fff!important;box-shadow:0 2px 12px color-mix(in srgb,var(--fp-accent) 40%,transparent)!important}");
    r.push(".fear-period-btn{background:color-mix(in srgb,var(--fp-surface) 35%,transparent)!important;border:1px solid var(--fp-border)!important;color:var(--fp-text2)!important}");
    r.push(".fear-period-btn:hover{background:color-mix(in srgb,var(--fp-surface) 65%,transparent)!important;color:var(--fp-text)!important}");
    r.push(".fear-period-btn.active{background:color-mix(in srgb,var(--fp-accent) 28%,transparent)!important;border-color:var(--fp-accent)!important;color:var(--fp-text)!important}");
    r.push(".fear-history-table-header{background:color-mix(in srgb,var(--fp-surface) 70%,transparent)!important;border:1px solid var(--fp-border)!important}");
    r.push(".fear-history-th{color:var(--fp-text2)!important}");
    r.push(".fear-history-th:hover{color:var(--fp-text)!important}");
    r.push(".fear-history-th.is-sorted{color:var(--fp-accent)!important}");
    r.push(".fear-history-row{background:color-mix(in srgb,var(--fp-surface) 45%,transparent)!important;border:1px solid var(--fp-border)!important}");
    r.push(".fear-history-row:hover{background:color-mix(in srgb,var(--fp-surface2) 65%,transparent)!important;border-color:color-mix(in srgb,var(--fp-accent) 40%,transparent)!important}");
    r.push(".fear-pager-btn.active{background:var(--fp-accent)!important;border-color:var(--fp-accent)!important;color:#fff!important}");
    r.push(".fear-sticky-pagination{background:linear-gradient(180deg,transparent 0%,color-mix(in srgb,var(--fp-surface) 80%,#000) 35%)!important;border-top:1px solid var(--fp-border)!important}");

    // modal styling (Добавить блокировку, Редактировать блокировку, modal-all, modal-tl, etc.)
    r.push(".fixed:has(> .modal-tl),.fixed:has(> div > .modal-all),.modal-overlay{background:color-mix(in srgb,var(--fp-bg) 60%,rgba(0,0,0,0.82))!important;backdrop-filter:blur(12px)!important;-webkit-backdrop-filter:blur(12px)!important}");
    r.push(".modal-tl,.bg-secondary:has(.modal-all),div:has(> div > .modal-all),.modal-all{background:linear-gradient(145deg,color-mix(in srgb,var(--fp-bg) 95%,#000) 0%,color-mix(in srgb,var(--fp-surface) 92%,#000) 50%,color-mix(in srgb,var(--fp-bg) 97%,#000) 100%)!important;border:1px solid var(--fp-border)!important;border-radius:20px!important;box-shadow:0 25px 80px rgba(0,0,0,0.8),0 0 35px color-mix(in srgb,var(--fp-accent) 22%,transparent)!important;backdrop-filter:blur(24px) saturate(160%)!important;-webkit-backdrop-filter:blur(24px) saturate(160%)!important}");
    r.push(".modal-tl .modal-all,.bg-secondary:has(.modal-all) .modal-all,div:has(> div > .modal-all) .modal-all{background:transparent!important;border:none!important;box-shadow:none!important;padding:24px!important}");
    r.push(".modal-title-all{color:var(--fp-text)!important;font-size:22px!important;font-weight:700!important;margin:0 0 16px 0!important;padding-right:48px!important;line-height:1.3!important;word-break:break-word!important}");
    r.push(".modal-tl button[aria-label='Close'],div:has(> .modal-all) button[aria-label='Close'],div:has(> div > .modal-all) button[aria-label='Close'],.close-button{background:color-mix(in srgb,var(--fp-surface2) 65%,transparent)!important;border:1px solid var(--fp-border)!important;border-radius:50%!important;color:var(--fp-text)!important;transition:all .2s cubic-bezier(0.4,0,0.2,1)!important}");
    r.push(".modal-tl button[aria-label='Close']:hover,div:has(> .modal-all) button[aria-label='Close']:hover,div:has(> div > .modal-all) button[aria-label='Close']:hover,.close-button:hover{background:color-mix(in srgb,var(--fp-accent) 30%,transparent)!important;border-color:var(--fp-accent)!important;transform:scale(1.08)!important}");
    r.push(".modal-tl button[aria-label='Close'] svg path,div:has(> .modal-all) button[aria-label='Close'] svg path,div:has(> div > .modal-all) button[aria-label='Close'] svg path{stroke:var(--fp-text)!important}");
    r.push(".profile-box-content-title{color:var(--fp-text)!important;font-size:13px!important;font-weight:600!important;margin-bottom:6px!important;margin-top:14px!important;letter-spacing:0.2px!important}");
    r.push(".profile-box-content-title:first-child{margin-top:0!important}");
    r.push(".segment-picker{background:color-mix(in srgb,var(--fp-surface) 65%,#000 35%)!important;border:1px solid var(--fp-border)!important;border-radius:14px!important;padding:4px!important;display:flex!important}");
    r.push(".picker-choose{background:transparent!important;border:1px solid transparent!important;border-radius:10px!important;color:var(--fp-text2)!important;transition:all .2s ease!important}");
    r.push(".picker-choose p,.picker-choose span{color:inherit!important;font-weight:500!important;margin:0!important}");
    r.push(".picker-choose:hover:not(.picked){background:color-mix(in srgb,var(--fp-surface2) 60%,transparent)!important;color:var(--fp-text)!important}");
    r.push(".picker-choose.picked{background:var(--fp-accent)!important;border-color:color-mix(in srgb,var(--fp-accent) 85%,#fff 15%)!important;color:#fff!important;box-shadow:0 3px 12px color-mix(in srgb,var(--fp-accent) 45%,transparent)!important}");
    r.push(".picker-choose.picked p,.picker-choose.picked span{color:#fff!important;font-weight:700!important}");
    r.push(".profile-box-content-input,.reason-input__field{background:color-mix(in srgb,var(--fp-surface) 65%,#000 35%)!important;border:1px solid var(--fp-border)!important;border-radius:12px!important;transition:all .2s ease!important;overflow:hidden!important}");
    r.push(".profile-box-content-input:hover,.reason-input__field:hover{border-color:color-mix(in srgb,var(--fp-text2) 40%,transparent)!important}");
    r.push(".profile-box-content-input:focus-within,.reason-input__field:focus-within{border-color:var(--fp-accent)!important;box-shadow:0 0 16px color-mix(in srgb,var(--fp-accent) 30%,transparent)!important;background:color-mix(in srgb,var(--fp-surface2) 60%,transparent)!important}");
    r.push(".profile-box-content-input input,.reason-input__field input,.profile-box-content-input-select{background:transparent!important;border:none!important;color:var(--fp-text)!important;font-size:14px!important;font-weight:500!important;padding:10px 14px!important;width:100%!important;outline:none!important;box-shadow:none!important;box-sizing:border-box!important}");
    r.push(".profile-box-content-input input::placeholder,.reason-input__field input::placeholder{color:var(--fp-text2)!important;opacity:0.7!important}");
    r.push(".reason-input__toggle{color:var(--fp-text2)!important;padding-right:12px!important;transition:color .2s ease!important}");
    r.push(".reason-input__toggle:hover,.reason-input__toggle.open{color:var(--fp-accent)!important}");
    r.push(".profile-box-content-fast-btns{display:flex!important;flex-wrap:wrap!important;gap:6px!important;margin-top:8px!important}");
    r.push(".profile-box-content-fast-btn{background:color-mix(in srgb,var(--fp-surface2) 55%,transparent)!important;border:1px solid var(--fp-border)!important;border-radius:10px!important;color:var(--fp-text)!important;font-weight:600!important;font-size:13px!important;padding:8px 12px!important;flex:1 1 calc(20% - 6px)!important;min-width:65px!important;text-align:center!important;transition:all .2s cubic-bezier(0.4,0,0.2,1)!important;cursor:pointer!important}");
    r.push(".profile-box-content-fast-btn:hover{background:color-mix(in srgb,var(--fp-accent) 25%,transparent)!important;border-color:var(--fp-accent)!important;color:#fff!important;transform:translateY(-1px)!important;box-shadow:0 4px 12px color-mix(in srgb,var(--fp-accent) 30%,transparent)!important}");
    r.push(".reason-input__list{background:linear-gradient(145deg,color-mix(in srgb,var(--fp-bg) 97%,#000) 0%,color-mix(in srgb,var(--fp-surface) 97%,#000) 100%)!important;border:1px solid var(--fp-border)!important;border-radius:14px!important;box-shadow:0 20px 50px rgba(0,0,0,0.75),0 0 25px color-mix(in srgb,var(--fp-accent) 20%,transparent)!important;backdrop-filter:blur(20px) saturate(150%)!important;-webkit-backdrop-filter:blur(20px) saturate(150%)!important;padding:6px!important;z-index:99999!important}");
    r.push(".reason-input__list button{color:var(--fp-text)!important;border-radius:10px!important;padding:8px 12px!important;font-size:13px!important;transition:all .15s ease!important}");
    r.push(".reason-input__list button:hover,.reason-input__list button:focus-visible{background:color-mix(in srgb,var(--fp-surface2) 80%,transparent)!important;color:#fff!important}");
    r.push(".reason-input__list button.picked{background:color-mix(in srgb,var(--fp-accent) 30%,transparent)!important;border:1px solid var(--fp-accent)!important;color:#fff!important}");
    r.push(".reason-input__rule{color:var(--fp-accent)!important;font-weight:600!important}");
    r.push(".reason-input__time{color:var(--fp-text2)!important}");
    r.push(".buttons-container{display:flex!important;gap:12px!important;margin-top:20px!important}");
    r.push(".buttons-container .default-button,.default-button.black,.default-button.blue{height:48px!important;padding:0 20px!important;border-radius:12px!important;font-size:14px!important;font-weight:600!important;display:flex!important;align-items:center!important;justify-content:center!important;cursor:pointer!important;transition:all .2s cubic-bezier(0.4,0,0.2,1)!important;box-sizing:border-box!important}");
    r.push(".buttons-container .default-button p,.default-button.black p,.default-button.blue p{margin:0!important;font-weight:600!important}");
    r.push(".buttons-container .default-button.black,.default-button.black{background:color-mix(in srgb,var(--fp-surface2) 65%,transparent)!important;border:1px solid var(--fp-border)!important;color:var(--fp-text)!important;box-shadow:0 2px 8px rgba(0,0,0,0.2)!important}");
    r.push(".buttons-container .default-button.black p,.default-button.black p{color:var(--fp-text)!important}");
    r.push(".buttons-container .default-button.black:hover:not(:disabled):not([data-disabled]),.default-button.black:hover:not(:disabled):not([data-disabled]){background:color-mix(in srgb,var(--fp-surface2) 95%,transparent)!important;border-color:color-mix(in srgb,var(--fp-text) 30%,transparent)!important;color:#fff!important;transform:translateY(-1px)!important;box-shadow:0 4px 14px rgba(0,0,0,0.35)!important}");
    r.push(".buttons-container .default-button.black:hover:not(:disabled):not([data-disabled]) p,.default-button.black:hover:not(:disabled):not([data-disabled]) p{color:#fff!important}");
    r.push(".buttons-container .default-button.blue,.default-button.blue,.modal-all .default-button:not(.black):not(.picker-choose):not(.profile-box-content-fast-btn){background:var(--fp-accent)!important;border:1px solid color-mix(in srgb,var(--fp-accent) 85%,#fff 15%)!important;color:#fff!important;box-shadow:0 4px 16px color-mix(in srgb,var(--fp-accent) 45%,transparent)!important}");
    r.push(".buttons-container .default-button.blue p,.default-button.blue p,.modal-all .default-button:not(.black):not(.picker-choose):not(.profile-box-content-fast-btn) p{color:#fff!important;font-weight:700!important}");
    r.push(".buttons-container .default-button.blue:hover:not(:disabled):not([data-disabled]),.default-button.blue:hover:not(:disabled):not([data-disabled]),.modal-all .default-button:not(.black):not(.picker-choose):not(.profile-box-content-fast-btn):hover:not(:disabled){background:color-mix(in srgb,var(--fp-accent) 85%,#000)!important;transform:translateY(-1px)!important;box-shadow:0 6px 22px color-mix(in srgb,var(--fp-accent) 60%,transparent)!important}");

    // friends page styling
    r.push(".friend-card{background:color-mix(in srgb,var(--fp-surface) 58%,transparent)!important;border:1px solid var(--fp-border)!important;backdrop-filter:blur(14px) saturate(140%)!important;-webkit-backdrop-filter:blur(14px) saturate(140%)!important}");
    r.push(".friend-card:hover{background:color-mix(in srgb,var(--fp-surface2) 65%,transparent)!important;border-color:color-mix(in srgb,var(--fp-accent) 45%,transparent)!important}");
    r.push(".friend-card--online{background:linear-gradient(90deg,color-mix(in srgb,#42e84a 12%,transparent),color-mix(in srgb,var(--fp-surface) 58%,transparent) 60%)!important}");
    r.push(".friend-card--skeleton{background:linear-gradient(90deg,var(--fp-surface),var(--fp-surface2) 50%,var(--fp-surface))!important}");
    r.push(".friend-card-name{color:var(--fp-text)!important}");
    r.push(".friend-card-name:hover{color:var(--fp-accent)!important}");
    r.push(".friend-card-sub,.friend-card-meta{color:var(--fp-text2)!important}");
    r.push(".friends-section-title{color:var(--fp-text)!important}");
    r.push(".friends-section-count{background:color-mix(in srgb,var(--fp-surface2) 60%,transparent)!important;color:var(--fp-text2)!important;border:1px solid var(--fp-border)!important}");
    r.push(".friends-empty{border-color:var(--fp-border)!important;color:var(--fp-text2)!important}");
    r.push(".friend-action,.friend-server-btn{background:color-mix(in srgb,var(--fp-surface2) 60%,transparent)!important;color:var(--fp-text2)!important}");
    r.push(".friend-action:hover:not(:disabled),.friend-server-btn:hover{background:color-mix(in srgb,var(--fp-surface2) 90%,transparent)!important;color:var(--fp-text)!important}");
    r.push(".friend-action.is-active,.friend-action--blue{color:var(--fp-accent)!important;background:color-mix(in srgb,var(--fp-accent) 25%,transparent)!important}");
    r.push(".friend-action.is-active:hover:not(:disabled),.friend-action--blue:hover:not(:disabled){background:color-mix(in srgb,var(--fp-accent) 40%,transparent)!important;color:#fff!important}");
    r.push(".friend-confirm-btn.is-blue{background:var(--fp-accent)!important;color:#fff!important}");
    r.push(".friend-confirm-btn.is-ghost{background:color-mix(in srgb,var(--fp-surface2) 60%,transparent)!important;color:var(--fp-text2)!important}");
    r.push(".friend-confirm-player{background:color-mix(in srgb,var(--fp-surface2) 60%,transparent)!important;color:var(--fp-text)!important}");

    // liquid glass effect
    if (normalized.glass) {
      const glassSel = ".data-table__row,.modal-all,.modal-tl,.bg-secondary:has(.modal-all),.promo-stat-card,.home-stats-item,.profile-box,.grp-row,.profile-stat,.mode-card,.rules-left,.rules-text,.admin-left,.admin-type,.leader-type,.profile-modal,.profile-menu-list,.shop-item,.shop-feature-content,.home-mode-item,.chat,.chat-modal,.footer,.fear-cz-rules-search,.fear-history-modal,.fear-profile-nav-item,.fear-history-row,.friend-card";
      r.push(":root{--fp-glass:color-mix(in srgb,var(--fp-surface) 24%,transparent);--fp-glass-brd:color-mix(in srgb,var(--fp-text) 22%,transparent)}");
      r.push("html{background:radial-gradient(1100px 750px at 15% 8%,color-mix(in srgb,var(--fp-accent) 30%,transparent),transparent 60%),radial-gradient(900px 650px at 85% 88%,color-mix(in srgb,var(--fp-surface2) 60%,transparent),transparent 60%),var(--fp-bg)!important;background-attachment:fixed!important}");
      r.push("body{background:transparent!important}");
      r.push(".app,.wrapper{background:transparent!important}");
      r.push(glassSel + "{background:var(--fp-glass)!important;border:1px solid var(--fp-glass-brd)!important;backdrop-filter:blur(16px) saturate(160%)!important;-webkit-backdrop-filter:blur(16px) saturate(160%)!important;box-shadow:0 8px 32px color-mix(in srgb,#000 35%,transparent),inset 0 1px 0 color-mix(in srgb,var(--fp-text) 14%,transparent)!important}");
      r.push(".fear-cz-rules-search input{background:color-mix(in srgb,var(--fp-text) 5%,transparent)!important;border-color:var(--fp-glass-brd)!important}");
      r.push(".shop-item{background:linear-gradient(180deg,color-mix(in srgb,var(--fp-accent) 24%,transparent),color-mix(in srgb,var(--fp-surface) 22%,transparent))!important}");
      r.push(".mode-card,.mode-card--open,.profile-iconbtn,.profile-box-content-fast-btn{background:color-mix(in srgb,var(--fp-surface) 28%,transparent)!important}");
      r.push(".profile-level-track{background:color-mix(in srgb,var(--fp-text) 12%,transparent)!important}");
      r.push(".profile-like:not(.is-active),.profile-rewards,.profile-menu-btn,.profile-badge-slot:not(.profile-badge-slot--empty){background:color-mix(in srgb,var(--fp-surface) 18%,transparent)!important;border:1px solid var(--fp-glass-brd)!important}");
      r.push(".profile-box-container-inv-settings{background:color-mix(in srgb,var(--fp-surface) 26%,transparent)!important;border-bottom:1px solid var(--fp-glass-brd)!important}");
    }

    // animated theme backgrounds (отключаются, если задана своя картинка фона)
    const animName = THEME_ANIMATIONS.includes(normalized.animation) ? normalized.animation : "none";
    if (animName !== "none" && !bgImg) {
      const animBg = {
        aurora: {
          bg: "radial-gradient(70% 80% at 20% 20%, color-mix(in srgb, #3ce0c2 54%, transparent), transparent 62%), radial-gradient(55% 65% at 82% 72%, color-mix(in srgb, #8c7bff 52%, transparent), transparent 66%), radial-gradient(75% 65% at 50% 110%, color-mix(in srgb, var(--fp-accent) 38%, transparent), transparent 70%), var(--fp-bg)",
          size: "180% 180%, 180% 180%, 180% 180%, 100% 100%",
          anim: "fpThemeAurora 16s ease-in-out infinite alternate"
        },
        neon: {
          bg: "linear-gradient(120deg, color-mix(in srgb, #ff4fd8 26%, var(--fp-bg)), color-mix(in srgb, #8c7bff 26%, var(--fp-bg)), color-mix(in srgb, #38bdf8 26%, var(--fp-bg)), color-mix(in srgb, #ff4fd8 26%, var(--fp-bg)))",
          size: "300% 300%",
          anim: "fpThemeNeon 12s ease infinite"
        },
        stars: {
          bg: "radial-gradient(1.4px 1.4px at 20% 30%, rgba(255,255,255,.9), transparent 100%), radial-gradient(1.7px 1.7px at 70% 60%, rgba(255,227,160,.85), transparent 100%), radial-gradient(1.1px 1.1px at 40% 80%, rgba(197,190,255,.8), transparent 100%), radial-gradient(60% 60% at 75% 20%, color-mix(in srgb, #8c7bff 34%, transparent), transparent 70%), radial-gradient(55% 55% at 20% 85%, color-mix(in srgb, var(--fp-accent) 30%, transparent), transparent 70%), var(--fp-bg)",
          size: "210px 210px, 290px 290px, 170px 170px, 150% 150%, 150% 150%, 100% 100%",
          anim: "fpThemeStars 26s linear infinite alternate"
        },
        lava: {
          bg: "radial-gradient(55% 60% at 15% 85%, color-mix(in srgb, #ff7a3d 42%, transparent), transparent 65%), radial-gradient(50% 55% at 80% 70%, color-mix(in srgb, #ffd36b 26%, transparent), transparent 65%), radial-gradient(60% 55% at 50% 15%, color-mix(in srgb, var(--fp-accent) 32%, transparent), transparent 70%), var(--fp-bg)",
          size: "170% 170%, 170% 170%, 170% 170%, 100% 100%",
          anim: "fpThemeLava 18s ease-in-out infinite alternate"
        },
        grid: {
          bg: "linear-gradient(color-mix(in srgb, var(--fp-accent) 14%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--fp-accent) 14%, transparent) 1px, transparent 1px), radial-gradient(70% 60% at 50% 25%, color-mix(in srgb, var(--fp-accent) 20%, transparent), transparent 70%), var(--fp-bg)",
          size: "44px 44px, 44px 44px, 100% 100%, 100% 100%",
          anim: "fpThemeGrid 6s linear infinite"
        },
        breeze: {
          bg: "radial-gradient(55% 65% at 15% 20%, rgba(255,214,231,.95), transparent 65%), radial-gradient(55% 60% at 85% 30%, rgba(214,228,255,.95), transparent 65%), radial-gradient(60% 65% at 50% 95%, rgba(217,255,244,.95), transparent 70%), var(--fp-bg)",
          size: "160% 160%, 160% 160%, 160% 160%, 100% 100%",
          anim: "fpThemeBreeze 20s ease-in-out infinite alternate"
        }
      }[animName];
      if (animBg) {
        r.push("html{background:" + animBg.bg + "!important;background-size:" + animBg.size + "!important;background-attachment:fixed!important;animation:" + animBg.anim + "!important}");
        r.push("body{background:transparent!important;background-image:none!important}");
        r.push("@keyframes fpThemeAurora{0%{background-position:0% 0%,100% 100%,50% 50%,0 0}100%{background-position:35% 25%,65% 60%,40% 70%,0 0}}");
        r.push("@keyframes fpThemeNeon{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}");
        r.push("@keyframes fpThemeStars{0%{background-position:0 0,0 0,0 0,0% 0%,100% 100%,0 0}100%{background-position:210px 120px,-290px 180px,170px -210px,20% 25%,80% 60%,0 0}}");
        r.push("@keyframes fpThemeLava{0%{background-position:0% 0%,100% 100%,50% 50%,0 0}100%{background-position:30% 20%,65% 35%,45% 70%,0 0}}");
        r.push("@keyframes fpThemeGrid{0%{background-position:0 0,0 0,50% 20%,0 0}100%{background-position:44px 44px,44px 44px,50% 20%,0 0}}");
        r.push("@keyframes fpThemeBreeze{0%{background-position:0% 0%,100% 100%,50% 50%,0 0}100%{background-position:30% 25%,65% 55%,40% 75%,0 0}}");
        r.push("@media (prefers-reduced-motion: reduce){html{animation:none!important}}");
      }
    }

    // fonts
    const font = (normalized.fontFamily || "").trim();
    const heading = (normalized.headingFont || "").trim();
    const hasFont = font && font !== "original";
    const hasHeading = heading && heading !== "original";
    const headingSel = ".home-mode-title,.shop-feature-name,.shop-item-title,.shop-item-price,.shop-features-title,.shop-header,.shop-item-banner,.profile-box-title,.admin-title,.footer-title-name,.shop-check-title,.leader-type,.rules-num,.home-feature-title,.shop-feat-drop-text,.shop-feat-slot-name";
    if (hasFont || hasHeading) {
      const fonts = [];
      if (hasFont) {
        if (FONT_IMPORTS[font]) fonts.push("@import url('https://fonts.googleapis.com/css2?family=" + FONT_IMPORTS[font] + "&display=swap');");
        if (hasHeading && FONT_IMPORTS[heading]) fonts.push("@import url('https://fonts.googleapis.com/css2?family=" + FONT_IMPORTS[heading] + "&display=swap');");
        r.push("body{font-family:" + font + "!important}");
        r.push("body *{font-family:inherit!important}");
        r.push("pre,code,kbd,samp{font-family:ui-monospace,SF Mono,Consolas,monospace!important}");
        r.push(headingSel + "{font-family:" + (hasHeading ? heading : "Bounded,ui-sans-serif,system-ui") + "!important}");
      } else {
        if (FONT_IMPORTS[heading]) fonts.push("@import url('https://fonts.googleapis.com/css2?family=" + FONT_IMPORTS[heading] + "&display=swap');");
        r.push(headingSel + "{font-family:" + heading + "!important}");
      }
      r.unshift.apply(r, fonts);
    }

    const custom = normalized.customCSS.trim();
    if (custom) r.push(custom);
    return r.join("\n");
  }

  function applyTheme() {
    let style = document.getElementById("fear-theme-style");
    if (settings && !settings.enabled) {
      if (style) style.remove();
      return;
    }
    if (!style) {
      style = document.createElement("style");
      style.id = "fear-theme-style";
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = buildThemeCSS(settings || DEFAULT_SETTINGS);
  }

  // ---------- ACTIVE PUNISHMENT BADGE ----------

  function currentSteamid() {
    const m = location.pathname.match(/^\/profile\/(\d+)/);
    return m ? m[1] : null;
  }

  const PUNISH_BADGE_TTL = 60000;
  const PUNISH_BADGE_LABELS = { 0: "Бан", 1: "Мут", 2: "Голосовой мут" };
  const PUNISH_BADGE_COLORS = { 0: "#DD4242", 1: "#E8862E", 2: "#8C56F0" };

  let punishBadgeCache = null;

  function punishHumanDuration(sec) {
    sec = Math.floor(Number(sec) || 0);
    if (sec <= 0) return "";
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (d > 0) return d + " дн." + (h > 0 ? " " + h + " ч." : "");
    if (h > 0) return h + " ч." + (m > 0 ? " " + m + " мин." : "");
    if (m > 0) return m + " мин.";
    return "меньше минуты";
  }

  function punishFormatDate(sec) {
    sec = Number(sec) || 0;
    if (!sec) return "";
    try {
      if (window.FearCZ && window.FearCZ.formatDate) return window.FearCZ.formatDate(sec);
    } catch (e) {}
    try {
      return new Date(sec * 1000).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      return "";
    }
  }

  function punishFetchList(steamid, type) {
    const url = SITE + "/api/punishments/search?q=" + encodeURIComponent(steamid) + "&page=1&limit=20&type=" + type;
    return fetch(url, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { punishments: [] }))
      .catch(() => ({ punishments: [] }));
  }

  function fetchActivePunishments(steamid) {
    const key = String(steamid);
    if (punishBadgeCache && punishBadgeCache.steamid === key && Date.now() - punishBadgeCache.ts < PUNISH_BADGE_TTL) {
      return punishBadgeCache.promise;
    }
    const promise = Promise.all([punishFetchList(key, 1), punishFetchList(key, 2)]).then((lists) => {
      const now = Math.floor(Date.now() / 1000);
      const seen = new Set();
      const active = [];
      lists.forEach((data) => {
        const arr = data && Array.isArray(data.punishments) ? data.punishments : [];
        arr.forEach((p) => {
          if (!p || p.id == null || seen.has(p.id)) return;
          seen.add(p.id);
          if (String(p.steamid) !== key) return;
          if (Number(p.status) !== 1) return;
          const expires = Number(p.expires) || 0;
          if (expires !== 0 && expires <= now) return;
          active.push(p);
        });
      });
      active.sort((a, b) => (Number(a.punish_type) || 0) - (Number(b.punish_type) || 0));
      return active;
    });
    punishBadgeCache = { steamid: key, ts: Date.now(), promise };
    return promise;
  }

  function renderPunishBadges(holder, list) {
    while (holder.firstChild) holder.removeChild(holder.firstChild);
    const user = holder.closest(".profile-user");
    if (user) user.classList.toggle("fear-has-punishment", list.length > 0);
    if (!list.length) return;
    list.forEach((p) => {
      const type = Number(p.punish_type) || 0;
      const label = PUNISH_BADGE_LABELS[type] || "Наказание";
      const admin = p.admin || "неизвестно";
      const reason = p.reason || "без причины";
      const expires = Number(p.expires) || 0;
      const permanent = expires === 0;
      let durText = "навсегда";
      if (!permanent) {
        const dur = Number(p.duration) || Math.max(0, expires - (Number(p.created) || 0));
        const human = punishHumanDuration(dur);
        durText = human || "до " + punishFormatDate(expires);
      }
      const badge = document.createElement("span");
      badge.className = "fear-cz-punish-badge";
      const title = document.createElement("span");
      title.className = "fear-cz-punish-badge-title";
      title.textContent = "Причина " + (type === 0 ? "бана" : "мута") + ": " + reason;

      const sub = document.createElement("span");
      sub.className = "fear-cz-punish-badge-sub";
      sub.textContent = (type === 0 ? "Забанил: " : "Замутил: ") + admin + " — " + durText;

      badge.appendChild(title);
      badge.appendChild(sub);
      badge.title =
        label + "\nВыдал: " + admin + "\nПричина: " + reason +
        (permanent ? "\nСрок: навсегда" : "\nСрок: " + durText + "\nДо: " + punishFormatDate(expires));
      holder.appendChild(badge);
    });
  }

  function ensurePunishBadge() {
    if (location.pathname.indexOf("/profile/") !== 0) return;
    const steamid = currentSteamid();
    if (!steamid) return;
    const ident = document.querySelector(".profile-ident");
    if (!ident) return;
    const nameblock = ident.querySelector(".profile-nameblock");
    let holder = ident.querySelector(".fear-cz-punish");
    if (!holder || !holder.isConnected) {
      holder = document.createElement("span");
      holder.className = "fear-cz-punish";
      const row = document.createElement("div");
      row.className = "profile-badges fear-cz-punish-row";
      row.appendChild(holder);
      if (nameblock) {
        const nameRow = nameblock.querySelector(".profile-namerow, .profile-name");
        if (nameRow) nameblock.insertBefore(row, nameRow);
        else nameblock.insertBefore(row, nameblock.firstChild);
      }
      else ident.insertBefore(row, ident.firstChild);
    }
    if (holder.dataset.steamid && holder.dataset.steamid !== String(steamid)) {
      while (holder.firstChild) holder.removeChild(holder.firstChild);
    }
    holder.dataset.steamid = String(steamid);
    const row = holder.closest(".fear-cz-punish-row");
    if (row && nameblock && row.parentNode !== nameblock) {
      nameblock.appendChild(row);
    }
    if (row && nameblock) {
      const roleRow = Array.from(nameblock.querySelectorAll(".profile-badges"))
        .find((el) => !el.classList.contains("fear-cz-punish-row"));
      const nameRow = nameblock.querySelector(".profile-namerow, .profile-name");
      if (roleRow) roleRow.after(row);
      else if (nameRow) nameblock.insertBefore(row, nameRow);
    }
    fetchActivePunishments(steamid).then((list) => {
      if (!holder.isConnected || holder.dataset.steamid !== String(steamid) || currentSteamid() !== steamid) return;
      renderPunishBadges(holder, list);
    }).catch(() => {});
  }

  function hideProfileActionButtons() {
    if (location.pathname.indexOf("/profile/") !== 0) return;
    const ident = document.querySelector(".profile-ident");
    if (!ident) return;
    const actionText = /^(история|забанить|замутить|история админа|разморозить)$/i;
    ident.querySelectorAll("button, a").forEach((el) => {
      if (el.closest("#fear-extension-buttons") || el.classList.contains("fear-profile-nav-item")) return;
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (actionText.test(text)) el.remove();
    });
  }

  // ---------- ИСТОРИЯ НАКАЗАНИЙ В ПРОФИЛЕ ----------

  const svgHistory = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;">
    <path d="M12 8V12L14.5 14.5" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M5.60423 5.60423L5.0739 5.0739V5.0739L5.60423 5.60423ZM4.33785 6.87061L3.58786 6.87438C3.58992 7.28564 3.92281 7.61853 4.33408 7.6206L4.33785 6.87061ZM6.87963 7.63339C7.29384 7.63547 7.63131 7.30138 7.63339 6.88717C7.63547 6.47296 7.30138 6.13549 6.88717 6.13341L6.87963 7.63339ZM5.07505 4.32129C5.07296 3.90708 4.7355 3.57298 4.32129 3.57506C3.90708 3.57715 3.57298 3.91462 3.57507 4.32882L5.07505 4.32129ZM3.75 12C3.75 11.5858 3.41421 11.25 3 11.25C2.58579 11.25 2.25 11.5858 2.25 12H3.75ZM16.8755 20.4452C17.2341 20.2378 17.3566 19.779 17.1492 19.4204C16.9418 19.0619 16.483 18.9393 16.1245 19.1468L16.8755 20.4452ZM19.1468 16.1245C18.9393 16.483 19.0619 16.9418 19.4204 17.1492C19.779 17.3566 20.2378 17.2341 20.4452 16.8755L19.1468 16.1245ZM5.14033 5.07126C4.84598 5.36269 4.84361 5.83756 5.13505 6.13191C5.42648 6.42626 5.90134 6.42862 6.19569 6.13719L5.14033 5.07126ZM18.8623 5.13786C15.0421 1.31766 8.86882 1.27898 5.0739 5.0739L6.13456 6.13456C9.33366 2.93545 14.5572 2.95404 17.8017 6.19852L18.8623 5.13786ZM5.0739 5.0739L3.80752 6.34028L4.86818 7.40094L6.13456 6.13456L5.0739 5.0739ZM4.33408 7.6206L6.87963 7.63339L6.88717 6.13341L4.34162 6.12062L4.33408 7.6206ZM5.08784 6.86684L5.07505 4.32129L3.57507 4.32882L3.58786 6.87438L5.08784 6.86684ZM12 3.75C16.5563 3.75 20.25 7.44365 20.25 12H21.75C21.75 6.61522 17.3848 2.25 12 2.25V3.75ZM12 20.25C7.44365 20.25 3.75 16.5563 3.75 12H2.25C2.25 17.3848 6.61522 21.75 12 21.75V20.25ZM16.1245 19.1468C14.9118 19.8483 13.5039 20.25 12 20.25V21.75C13.7747 21.75 15.4407 21.2752 16.8755 20.4452L16.1245 19.1468ZM20.25 12C20.25 13.5039 19.8483 14.9118 19.1468 16.1245L20.4452 16.8755C21.2752 15.4407 21.75 13.7747 21.75 12H20.25ZM6.19569 6.13719C7.68707 4.66059 9.73646 3.75 12 3.75V2.25C9.32542 2.25 6.90113 3.32791 5.14033 5.07126L6.19569 6.13719Z" fill="#ffffff"/>
  </svg>`;

  const svgBan = `<svg width="18" height="18" viewBox="0 0 24 24" fill="#ffffff" style="flex-shrink:0;">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9C4.63 15.55 4 13.85 4 12zm8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1C19.37 8.45 20 10.15 20 12c0 4.42-3.58 8-8 8z"/>
  </svg>`;

  const svgMute = `<svg width="18" height="18" viewBox="0 0 1024 1024" fill="#ffffff" style="flex-shrink:0;">
    <path d="m412.16 592.128-45.44 45.44A191.232 191.232 0 0 1 320 512V256a192 192 0 1 1 384 0v44.352l-64 64V256a128 128 0 1 0-256 0v256c0 30.336 10.56 58.24 28.16 80.128zm51.968 38.592A128 128 0 0 0 640 512v-57.152l64-64V512a192 192 0 0 1-287.68 166.528l47.808-47.808zM314.88 779.968l46.144-46.08A222.976 222.976 0 0 0 480 768h64a224 224 0 0 0 224-224v-32a32 32 0 1 1 64 0v32a288 288 0 0 1-288 288v64h64a32 32 0 1 1 0 64H416a32 32 0 1 1 0-64h64v-64c-61.44 0-118.4-19.2-165.12-52.032zM266.752 737.6A286.976 286.976 0 0 1 192 544v-32a32 32 0 0 1 64 0v32c0 56.832 21.184 108.8 56.064 148.288L266.752 737.6z"/>
    <path d="M150.72 859.072a32 32 0 0 1-45.44-45.056l704-708.544a32 32 0 0 1 45.44 45.056l-704 708.544z"/>
  </svg>`;

  const svgAdminHistory = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;">
    <path d="M7 3V6M17 3V6M7.10002 20C7.56329 17.7178 9.58104 16 12 16C14.419 16 16.4367 17.7178 16.9 20M6.2 21H17.8C18.9201 21 19.4802 21 19.908 20.782C20.2843 20.5903 20.5903 20.2843 20.782 19.908C21 19.4802 21 18.9201 21 17.8V8.2C21 7.07989 21 6.51984 20.782 6.09202C20.5903 5.71569 20.2843 5.40973 19.908 5.21799C19.4802 5 18.9201 5 17.8 5H6.2C5.0799 5 4.51984 5 4.09202 5.21799C3.71569 5.40973 3.40973 5.71569 3.21799 6.09202C3 6.51984 3 7.07989 3 8.2V17.8C3 18.9201 3 19.4802 3.21799 19.908C3.40973 20.2843 3.71569 20.5903 4.09202 20.782C4.51984 21 5.07989 21 6.2 21ZM14 11C14 12.1046 13.1046 13 12 13C10.8954 13 10 12.1046 10 11C10 9.89543 10.8954 9 12 9C13.1046 9 14 9.89543 14 11Z" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

  const svgSearch = `<svg width="18" height="18" viewBox="0 0 20 21" fill="none" style="flex-shrink:0;">
    <path fill-rule="evenodd" clip-rule="evenodd" d="M8.75008 3.83333C7.31349 3.83333 5.93574 4.40401 4.91992 5.41984C3.9041 6.43566 3.33341 7.81341 3.33341 9.25C3.33341 10.6866 3.9041 12.0643 4.91992 13.0802C5.93574 14.096 7.31349 14.6667 8.75008 14.6667C10.1867 14.6667 11.5644 14.096 12.5802 13.0802C13.5961 12.0643 14.1667 10.6866 14.1667 9.25C14.1667 7.81341 13.5961 6.43566 12.5802 5.41984C11.5644 4.40401 10.1867 3.83333 8.75008 3.83333ZM1.66675 9.25C1.66684 8.12049 1.93705 7.00738 2.45483 6.00355C2.9726 4.99971 3.72293 4.13424 4.64321 3.47936C5.56349 2.82448 6.62704 2.39917 7.74512 2.23892C8.8632 2.07867 10.0034 2.18812 11.0706 2.55815C12.1377 2.92817 13.101 3.54804 13.8799 4.36603C14.6587 5.18402 15.2307 6.17642 15.5481 7.26043C15.8654 8.34443 15.919 9.48862 15.7042 10.5975C15.4894 11.7064 15.0126 12.7479 14.3134 13.635L17.3567 16.6783C17.5085 16.8355 17.5925 17.046 17.5906 17.2645C17.5887 17.483 17.5011 17.692 17.3466 17.8465C17.1921 18.001 16.9831 18.0887 16.7646 18.0906C16.5461 18.0925 16.3356 18.0085 16.1784 17.8567L13.1351 14.8133C12.0906 15.6367 10.8354 16.1493 9.51319 16.2926C8.19096 16.4359 6.8551 16.204 5.65849 15.6235C4.46189 15.043 3.45288 14.1374 2.74694 13.0102C2.041 11.8831 1.66666 10.58 1.66675 9.25ZM7.91675 6.33333C7.91675 6.11232 8.00455 5.90036 8.16083 5.74408C8.31711 5.5878 8.52907 5.5 8.75008 5.5C9.74464 5.5 10.6985 5.89509 11.4017 6.59835C12.105 7.30161 12.5001 8.25544 12.5001 9.25C12.5001 9.47101 12.4123 9.68297 12.256 9.83925C12.0997 9.99553 11.8878 10.0833 11.6667 10.0833C11.4457 10.0833 11.2338 9.99553 11.0775 9.83925C10.9212 9.68297 10.8334 9.47101 10.8334 9.25C10.8334 8.69746 10.6139 8.16756 10.2232 7.77686C9.83252 7.38616 9.30262 7.16666 8.75008 7.16666C8.52907 7.16666 8.31711 7.07887 8.16083 6.92259C8.00455 6.76631 7.91675 6.55435 7.91675 6.33333Z" fill="#A5ACC7"/>
  </svg>`;

  const svgCalendar = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" style="flex-shrink:0;">
    <path d="M17.5 10V15.8333C17.5 16.2754 17.3244 16.6993 17.0118 17.0118C16.6993 17.3244 16.2754 17.5 15.8333 17.5H4.16667C3.72464 17.5 3.30072 17.3244 2.98816 17.0118C2.67559 16.6993 2.5 16.2754 2.5 15.8333V10H17.5ZM13.3333 2.5C13.5543 2.5 13.7663 2.5878 13.9226 2.74408C14.0789 2.90036 14.1667 3.11232 14.1667 3.33333V4.16667H15.8333C16.2754 4.16667 16.6993 4.34226 17.0118 4.65482C17.3244 4.96738 17.5 5.39131 17.5 5.83333V8.33333H2.5V5.83333C2.5 5.39131 2.67559 4.96738 2.98816 4.65482C3.30072 4.34226 3.72464 4.16667 4.16667 4.16667H5.83333V3.33333C5.83333 3.11232 5.92113 2.90036 6.07741 2.74408C6.23369 2.5878 6.44565 2.5 6.66667 2.5C6.88768 2.5 7.09964 2.5878 7.25592 2.74408C7.4122 2.90036 7.5 3.11232 7.5 3.33333V4.16667H12.5V3.33333C12.5 3.11232 12.5878 2.90036 12.7441 2.74408C12.9004 2.5878 13.1123 2.5 13.3333 2.5Z" fill="white"/>
  </svg>`;

  function formatMoscowDate(ts) {
    if (!ts) return "—";
    const num = typeof ts === "number" ? ts : parseInt(ts, 10);
    if (isNaN(num)) return String(ts);
    const ms = num < 1e11 ? num * 1000 : num;
    const d = new Date(ms);
    try {
      const formatter = new Intl.DateTimeFormat("ru-RU", {
        timeZone: "Europe/Moscow",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
      return formatter.format(d);
    } catch (_) {
      const pad = (n) => String(n).padStart(2, "0");
      return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
  }

  function secondsToHuman(sec) {
    const s = parseInt(sec, 10);
    if (isNaN(s) || s === 0) return "Навсегда";
    if (s < 0) return "—";
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d >= 30) {
      const mo = Math.round(d / 30);
      return mo + " месяц" + (mo === 1 ? "" : (mo < 5 ? "а" : "ев"));
    }
    const parts = [];
    if (d > 0) parts.push(d + " дн.");
    if (h > 0) parts.push(h + " ч.");
    if (m > 0 && d === 0) parts.push(m + " мин.");
    return parts.length ? parts.join(" ") : s + " сек.";
  }

  function renderStatusCell(p, isMute) {
    const statusNum = Number(p.status);
    const expiresNum = Number(p.expires) || 0;
    const now = Math.floor(Date.now() / 1000);
    
    let label = "";
    let color = "#22C55E";
    
    if (statusNum === 2) {
      label = isMute ? "Размучен" : "Разбанен";
      color = "#22C55E";
    } else if (statusNum === 3) {
      label = "Куплен разбан";
      color = "#38bdf8";
    } else if (statusNum === 1 && (expiresNum === 0 || expiresNum > now)) {
      label = isMute ? "Замучен" : "Забанен";
      color = "#F65C5C";
    } else {
      label = "Истек срок";
      color = "rgba(255,255,255,0.45)";
    }
    
    const lockSvg = `<svg width="16" height="16" viewBox="0 0 21 20" fill="none" style="flex-shrink:0;">
      <path fill-rule="evenodd" clip-rule="evenodd" d="M5.5 6.66666C5.5 5.34057 6.02678 4.0688 6.96447 3.13112C7.90215 2.19344 9.17392 1.66666 10.5 1.66666C11.8261 1.66666 13.0979 2.19344 14.0355 3.13112C14.9732 4.0688 15.5 5.34057 15.5 6.66666H16.3333C16.7754 6.66666 17.1993 6.84225 17.5118 7.15481C17.8244 7.46737 18 7.8913 18 8.33332V16.6667C18 17.1087 17.8244 17.5326 17.5118 17.8452C17.1993 18.1577 16.7754 18.3333 16.3333 18.3333H4.66667C4.22464 18.3333 3.80072 18.1577 3.48816 17.8452C3.17559 17.5326 3 17.1087 3 16.6667V8.33332C3 7.8913 3.17559 7.46737 3.48816 7.15481C3.80072 6.84225 3.72464 6.66666 4.16667 6.66666H5.5ZM10.5 3.33332C11.3841 3.33332 12.2319 3.68451 12.857 4.30963C13.4821 4.93476 13.8333 5.7826 13.8333 6.66666H7.16667C7.16667 5.7826 7.51786 4.93476 8.14298 4.30963C8.7681 3.68451 9.61594 3.33332 10.5 3.33332ZM12.1667 11.6667C12.1667 11.9592 12.0896 12.2466 11.9434 12.5C11.7971 12.7533 11.5867 12.9637 11.3333 13.11V14.1667C11.3333 14.3877 11.2455 14.5996 11.0893 14.7559C10.933 14.9122 10.721 15 10.5 15C10.279 15 10.067 14.9122 9.91074 14.7559C9.75446 14.5996 9.66667 14.3877 9.66667 14.1667V13.11C9.34895 12.9265 9.10065 12.6434 8.96026 12.3044C8.81987 11.9655 8.79524 11.5897 8.8902 11.2353C8.98515 10.8809 9.19439 10.5678 9.48544 10.3444C9.7765 10.1211 10.1331 10 10.5 9.99999C10.942 9.99999 11.366 10.1756 11.6785 10.4881C11.9911 10.8007 12.1667 11.2246 12.1667 11.6667Z" fill="${color}"/>
    </svg>`;
    
    return `<div style="display: flex; align-items: center; gap: 8px;">${lockSvg}<span style="color: #fff; font-size: 14px; white-space: nowrap;">${label}</span></div>`;
  }

  function ensureProfileButtons() {
    if (location.pathname.indexOf("/profile/") !== 0) return;
    const steamid = currentSteamid();
    if (!steamid) return;

    // Remove unwanted ban/mute/admin buttons if present
    const oldBan = document.getElementById("fear-punish-ban-nav-item");
    if (oldBan) oldBan.remove();
    const oldMute = document.getElementById("fear-punish-mute-nav-item");
    if (oldMute) oldMute.remove();
    const oldAdmin = document.getElementById("fear-admin-history-nav-item");
    if (oldAdmin) oldAdmin.remove();
    const oldHistoryBtn = document.querySelector(".fear-history-btn");
    if (oldHistoryBtn) oldHistoryBtn.remove();

    let container = document.getElementById("fear-extension-buttons");
    if (!container) {
      container = document.createElement("div");
      container.id = "fear-extension-buttons";
      container.className = "fear-extension-buttons-container";
    }

    if (!document.getElementById("fear-history-nav-item")) {
      const btn = document.createElement("a");
      btn.className = "fear-profile-nav-item";
      btn.id = "fear-history-nav-item";
      btn.innerHTML = `${svgHistory}<p style="margin:0;white-space:nowrap;">История</p>`;
      btn.onclick = (e) => {
        e.preventDefault();
        openHistoryPanel(currentSteamid());
      };
      container.appendChild(btn);
    }

    // Place container right next to the Discord icon (or Steam / nickname row)
    const iconBtns = Array.from(document.querySelectorAll(
      ".profile-namerow .profile-iconbtn, .profile-nameblock .profile-iconbtn, .profile-user .profile-iconbtn, .profile-ident .profile-iconbtn"
    ));

    if (iconBtns.length > 0) {
      const lastIcon = iconBtns[iconBtns.length - 1];
      if (lastIcon && lastIcon.parentNode) {
        if (container.previousSibling !== lastIcon || container.parentNode !== lastIcon.parentNode) {
          lastIcon.after(container);
        }
      }
    } else {
      const nameEl = document.querySelector(".profile-name");
      if (nameEl && nameEl.parentNode) {
        if (container.previousSibling !== nameEl || container.parentNode !== nameEl.parentNode) {
          nameEl.after(container);
        }
      } else {
        const namerow = document.querySelector(".profile-namerow, .profile-nameblock");
        if (namerow && container.parentNode !== namerow) {
          namerow.appendChild(container);
        }
      }
    }
  }

  function openCustomDatePickerModal(fromVal, toVal, onApply) {
    const old = document.getElementById("fear-date-picker-overlay");
    if (old) old.remove();

    const overlay = document.createElement("div");
    overlay.id = "fear-date-picker-overlay";
    overlay.style.cssText =
      "position: fixed; inset: 0; background: rgba(0,0,0,0.65); backdrop-filter: blur(4px); z-index: 100001; " +
      "display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity 0.25s ease;";

    const modal = document.createElement("div");
    modal.style.cssText =
      "background: linear-gradient(135deg, color-mix(in srgb, var(--fp-bg, #0F1220) 92%, #000) 0%, color-mix(in srgb, var(--fp-surface, #1A1D2E) 92%, #000) 50%, color-mix(in srgb, var(--fp-bg, #0F1220) 92%, #000) 100%); " +
      "border: 1px solid var(--fp-border, rgba(255,255,255,0.12)); border-radius: 18px; padding: 24px; " +
      "max-width: 520px; width: 90vw; box-shadow: 0 25px 80px rgba(0,0,0,0.6); user-select: none;";

    modal.innerHTML = `
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; padding-bottom: 14px; border-bottom: 1px solid var(--fp-border, rgba(255,255,255,0.08));">
        <h3 style="margin: 0; color: var(--fp-text, #fff); font-size: 18px; font-weight: 600;">Выберите период</h3>
        <button class="fear-picker-close-btn" style="background: rgba(255,255,255,0.08); border: 1px solid var(--fp-border, rgba(255,255,255,0.12)); color: var(--fp-text, #fff); border-radius: 8px; width: 30px; height: 30px; cursor: pointer; font-size: 16px; display: flex; align-items: center; justify-content: center;">×</button>
      </div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 22px;">
        <div>
          <label style="display: block; color: var(--fp-text2, #A5ACC7); font-size: 12px; font-weight: 600; text-transform: uppercase; margin-bottom: 8px;">Дата начала</label>
          <input type="date" class="fear-picker-from" value="${fromVal || ""}" style="width: 100%; box-sizing: border-box; padding: 10px 12px; background: color-mix(in srgb, var(--fp-surface, #1B1A25) 50%, transparent); border: 1px solid var(--fp-border, rgba(255,255,255,0.12)); border-radius: 10px; color: var(--fp-text, #fff); font-size: 13px; outline: none;" />
        </div>
        <div>
          <label style="display: block; color: var(--fp-text2, #A5ACC7); font-size: 12px; font-weight: 600; text-transform: uppercase; margin-bottom: 8px;">Дата завершения</label>
          <input type="date" class="fear-picker-to" value="${toVal || ""}" style="width: 100%; box-sizing: border-box; padding: 10px 12px; background: color-mix(in srgb, var(--fp-surface, #1B1A25) 50%, transparent); border: 1px solid var(--fp-border, rgba(255,255,255,0.12)); border-radius: 10px; color: var(--fp-text, #fff); font-size: 13px; outline: none;" />
        </div>
      </div>
      <div style="display: flex; gap: 10px; justify-content: flex-end;">
        <button class="fear-picker-clear-btn" style="padding: 8px 16px; background: rgba(255,255,255,0.04); border: 1px solid var(--fp-border, rgba(255,255,255,0.1)); border-radius: 8px; color: var(--fp-text2, #A5ACC7); font-size: 13px; font-weight: 500; cursor: pointer;">Очистить</button>
        <button class="fear-picker-apply-btn" style="padding: 8px 18px; background: var(--fp-accent, #4D70EF); border: 1px solid var(--fp-accent, #4D70EF); border-radius: 8px; color: #fff; font-size: 13px; font-weight: 600; cursor: pointer;">Применить</button>
      </div>
    `;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => (overlay.style.opacity = "1"));

    const close = () => {
      overlay.style.opacity = "0";
      setTimeout(() => overlay.remove(), 250);
    };

    overlay.querySelector(".fear-picker-close-btn").onclick = close;
    overlay.onclick = (e) => {
      if (e.target === overlay) close();
    };

    overlay.querySelector(".fear-picker-clear-btn").onclick = () => {
      onApply("", "");
      close();
    };

    overlay.querySelector(".fear-picker-apply-btn").onclick = () => {
      const f = overlay.querySelector(".fear-picker-from").value;
      const t = overlay.querySelector(".fear-picker-to").value;
      onApply(f, t);
      close();
    };
  }

  function openHistoryPanel(steamid) {
    if (!steamid) steamid = currentSteamid();
    if (!steamid) return;

    const old = document.querySelectorAll("#fear-history-overlay");
    old.forEach((el) => el.remove());

    const overlay = document.createElement("div");
    overlay.id = "fear-history-overlay";

    const modal = document.createElement("div");
    modal.className = "fear-history-modal";

    modal.innerHTML = `
      <div class="fear-history-header">
        <h2 class="fear-history-title">История наказаний игрока</h2>
        <button class="fear-history-close" title="Закрыть">×</button>
      </div>
      <div class="fear-history-search-row">
        <div class="fear-history-search-box">
          ${svgSearch}
          <input type="text" placeholder="Поиск по нику / SteamID..." />
        </div>
        <div class="fear-type-segments">
          <button class="fear-type-segment picked" data-type="all">Все</button>
          <button class="fear-type-segment" data-type="bans">Баны</button>
          <button class="fear-type-segment" data-type="mutes">Муты</button>
        </div>
      </div>
      <div class="fear-history-controls-row">
        <div class="fear-period-container">
          <button class="fear-period-btn active" data-period="all">За всё время</button>
          <button class="fear-period-btn" data-period="1d">За 1 день</button>
          <button class="fear-period-btn" data-period="7d">7 дней</button>
          <button class="fear-period-btn" data-period="30d">За 1 месяц</button>
          <button class="fear-period-btn" data-period="custom">Свой период</button>
        </div>
        <div class="fear-history-summary">Загрузка данных...</div>
      </div>
      <div class="fear-history-table-header">
        <div class="fear-history-th" data-sort="player"><span>ИГРОК</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="admin"><span>АДМИН</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="reason"><span>ПРИЧИНА</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="status"><span>СТАТУС</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="duration"><span>СРОК</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="date"><span>ДАТА БАНА</span><span class="sort-icon">˅</span></div>
      </div>
      <div class="fear-history-list-scroll">
        <div class="fear-history-rows-container">
          <div style="text-align: center; padding: 60px 20px; color: #A5ACC7;">Загрузка истории...</div>
        </div>
      </div>
      <div class="fear-sticky-pagination"></div>
    `;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const close = () => {
      overlay.classList.remove("open");
      setTimeout(() => overlay.remove(), 250);
    };

    overlay.querySelector(".fear-history-close").onclick = close;
    overlay.onclick = (e) => {
      if (e.target === overlay) close();
    };

    requestAnimationFrame(() => overlay.classList.add("open"));

    let rawItems = [];
    let currentFilterType = "all";
    let currentPeriod = "all";
    let customFromDate = "";
    let customToDate = "";
    let searchQuery = "";
    let sortColumn = "date";
    let sortDirection = "desc";
    let currentPage = 1;
    const perPage = 10;

    const summaryEl = modal.querySelector(".fear-history-summary");
    const rowsContainer = modal.querySelector(".fear-history-rows-container");
    const paginationEl = modal.querySelector(".fear-sticky-pagination");
    const searchInput = modal.querySelector(".fear-history-search-box input");

    function renderTable() {
      let filtered = rawItems.slice();

      if (currentFilterType === "bans") {
        filtered = filtered.filter((p) => {
          const t = Number(p.type ?? p.punish_type);
          return t === 1;
        });
      } else if (currentFilterType === "mutes") {
        filtered = filtered.filter((p) => {
          const t = Number(p.type ?? p.punish_type);
          return t === 2 || t === 3;
        });
      }

      const now = Math.floor(Date.now() / 1000);
      if (currentPeriod === "1d") {
        filtered = filtered.filter((p) => Number(p.created || 0) >= now - 86400);
      } else if (currentPeriod === "7d") {
        filtered = filtered.filter((p) => Number(p.created || 0) >= now - 7 * 86400);
      } else if (currentPeriod === "30d") {
        filtered = filtered.filter((p) => Number(p.created || 0) >= now - 30 * 86400);
      } else if (currentPeriod === "custom") {
        if (customFromDate) {
          const fromTs = Math.floor(new Date(customFromDate + "T00:00:00+03:00").getTime() / 1000);
          if (!isNaN(fromTs)) filtered = filtered.filter((p) => Number(p.created || 0) >= fromTs);
        }
        if (customToDate) {
          const toTs = Math.floor(new Date(customToDate + "T23:59:59+03:00").getTime() / 1000);
          if (!isNaN(toTs)) filtered = filtered.filter((p) => Number(p.created || 0) <= toTs);
        }
      }

      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        filtered = filtered.filter((p) => {
          const name = String(p.name || "").toLowerCase();
          const sid = String(p.steamid || "").toLowerCase();
          const admin = String(p.admin || "").toLowerCase();
          const reason = String(p.reason || "").toLowerCase();
          return name.includes(q) || sid.includes(q) || admin.includes(q) || reason.includes(q);
        });
      }

      filtered.sort((a, b) => {
        let res = 0;
        if (sortColumn === "date") {
          res = Number(a.created || 0) - Number(b.created || 0);
        } else if (sortColumn === "player") {
          res = String(a.name || a.steamid || "").localeCompare(String(b.name || b.steamid || ""));
        } else if (sortColumn === "admin") {
          res = String(a.admin || "").localeCompare(String(b.admin || ""));
        } else if (sortColumn === "reason") {
          res = String(a.reason || "").localeCompare(String(b.reason || ""));
        } else if (sortColumn === "duration") {
          const da = Number(a.duration || 0) === 0 ? Infinity : Number(a.duration || 0);
          const db = Number(b.duration || 0) === 0 ? Infinity : Number(b.duration || 0);
          res = da - db;
        } else if (sortColumn === "status") {
          res = Number(a.status || 0) - Number(b.status || 0);
        }
        return sortDirection === "desc" ? -res : res;
      });

      modal.querySelectorAll(".fear-history-th").forEach((th) => {
        const key = th.dataset.sort;
        const icon = th.querySelector(".sort-icon");
        if (key === sortColumn) {
          th.style.color = "var(--fp-accent, #4D70EF)";
          if (icon) icon.textContent = sortDirection === "desc" ? "˅" : "˄";
        } else {
          th.style.color = "";
          if (icon) icon.textContent = "";
        }
      });

      const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
      if (currentPage > totalPages) currentPage = totalPages;
      if (currentPage < 1) currentPage = 1;

      const start = (currentPage - 1) * perPage;
      const slice = filtered.slice(start, start + perPage);

      rowsContainer.innerHTML = "";
      if (slice.length === 0) {
        rowsContainer.innerHTML =
          '<div style="text-align: center; padding: 60px 20px; color: #A5ACC7;">Нарушений не найдено</div>';
      } else {
        slice.forEach((p) => {
          rowsContainer.appendChild(renderHistoryRow(p));
        });
      }

      renderPagination(paginationEl, currentPage, totalPages, (p) => {
        currentPage = p;
        renderTable();
      });
    }

    function renderHistoryRow(p) {
      const row = document.createElement("div");
      row.className = "fear-history-row";

      const typeNum = Number(p.type ?? p.punish_type);
      const isMute = typeNum === 2 || typeNum === 3;

      const col1 = document.createElement("div");
      col1.style.cssText = "display: flex; align-items: center; gap: 10px; min-width: 0;";
      const pLink = document.createElement("a");
      pLink.href = "/profile/" + (p.steamid || "");
      pLink.target = "_blank";
      pLink.rel = "noopener noreferrer";
      pLink.style.cssText = "display: flex; align-items: center; gap: 10px; min-width: 0; text-decoration: none; color: inherit;";
      const pImg = document.createElement("img");
      pImg.src = p.avatar || "https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg";
      pImg.style.cssText = "width: 32px; height: 32px; border-radius: 8px; flex-shrink: 0; object-fit: cover;";
      const pName = document.createElement("span");
      pName.textContent = p.name || p.steamid || "Игрок";
      pName.style.cssText = "font-size: 14px; font-weight: 500; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
      pLink.appendChild(pImg);
      pLink.appendChild(pName);
      col1.appendChild(pLink);

      const col2 = document.createElement("div");
      col2.style.cssText = "display: flex; align-items: center; gap: 10px; min-width: 0;";
      const aLink = document.createElement("a");
      if (p.admin_steamid) {
        aLink.href = "/profile/" + p.admin_steamid;
        aLink.target = "_blank";
        aLink.rel = "noopener noreferrer";
      }
      aLink.style.cssText = "display: flex; align-items: center; gap: 10px; min-width: 0; text-decoration: none; color: inherit;";
      const aImg = document.createElement("img");
      aImg.src = p.admin_avatar || "https://avatars.steamstatic.com/019dc305659afb53059bddb249bf2d68da8a0d26_medium.jpg";
      aImg.style.cssText = "width: 32px; height: 32px; border-radius: 8px; flex-shrink: 0; object-fit: cover;";
      const aName = document.createElement("span");
      aName.textContent = p.admin || "Админ";
      aName.style.cssText = "font-size: 14px; font-weight: 500; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
      aLink.appendChild(aImg);
      aLink.appendChild(aName);
      col2.appendChild(aLink);

      const col3 = document.createElement("div");
      col3.style.cssText = "min-width: 0;";
      let reason = p.reason || "—";
      if (reason.startsWith("Бан • ")) reason = reason.substring(6);
      else if (reason.startsWith("Мут • ")) reason = reason.substring(6);
      const pReason = document.createElement("span");
      pReason.textContent = reason;
      pReason.title = reason;
      pReason.style.cssText = "display: block; font-size: 14px; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
      col3.appendChild(pReason);

      const col4 = document.createElement("div");
      col4.innerHTML = renderStatusCell(p, isMute);

      const col5 = document.createElement("div");
      col5.style.cssText = "min-width: 0;";
      const pDur = document.createElement("span");
      pDur.textContent = secondsToHuman(p.duration);
      pDur.style.cssText = "font-size: 14px; color: #fff; white-space: nowrap;";
      col5.appendChild(pDur);

      const col6 = document.createElement("div");
      col6.style.cssText = "display: flex; align-items: center; gap: 8px; white-space: nowrap;";
      col6.innerHTML = `${svgCalendar}<span style="font-size: 14px; color: #fff;">${formatMoscowDate(p.created)}</span>`;

      row.appendChild(col1);
      row.appendChild(col2);
      row.appendChild(col3);
      row.appendChild(col4);
      row.appendChild(col5);
      row.appendChild(col6);

      return row;
    }

    function renderPagination(container, cur, total, onChange) {
      container.innerHTML = "";
      if (total <= 1) {
        container.innerHTML = `
          <button type="button" class="fear-pager-btn disabled">‹</button>
          <button type="button" class="fear-pager-btn active">1</button>
          <button type="button" class="fear-pager-btn disabled">›</button>
        `;
        return;
      }

      const prev = document.createElement("button");
      prev.type = "button";
      prev.className = "fear-pager-btn" + (cur <= 1 ? " disabled" : "");
      prev.textContent = "‹";
      if (cur > 1) prev.onclick = () => onChange(cur - 1);
      container.appendChild(prev);

      const windowSize = 5;
      const start = Math.max(1, Math.min(cur - 2, total - windowSize + 1));
      const end = Math.min(total, start + windowSize - 1);
      for (let i = start; i <= end; i++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fear-pager-btn" + (i === cur ? " active" : "");
        btn.textContent = String(i);
        if (i !== cur) btn.onclick = () => onChange(i);
        container.appendChild(btn);
      }

      const next = document.createElement("button");
      next.type = "button";
      next.className = "fear-pager-btn" + (cur >= total ? " disabled" : "");
      next.textContent = "›";
      if (cur < total) next.onclick = () => onChange(cur + 1);
      container.appendChild(next);
    }

    let searchDebounce = null;
    searchInput.oninput = () => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        searchQuery = searchInput.value.trim();
        currentPage = 1;
        renderTable();
      }, 200);
    };

    modal.querySelectorAll(".fear-type-segment").forEach((btn) => {
      btn.onclick = () => {
        modal.querySelectorAll(".fear-type-segment").forEach((b) => b.classList.remove("picked"));
        btn.classList.add("picked");
        currentFilterType = btn.dataset.type;
        currentPage = 1;
        renderTable();
      };
    });

    modal.querySelectorAll(".fear-period-btn").forEach((btn) => {
      btn.onclick = () => {
        const p = btn.dataset.period;
        if (p === "custom") {
          openCustomDatePickerModal(customFromDate, customToDate, (from, to) => {
            modal.querySelectorAll(".fear-period-btn").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            currentPeriod = "custom";
            customFromDate = from;
            customToDate = to;
            currentPage = 1;
            renderTable();
          });
          return;
        }
        modal.querySelectorAll(".fear-period-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentPeriod = p;
        currentPage = 1;
        renderTable();
      };
    });

    modal.querySelectorAll(".fear-history-th").forEach((th) => {
      th.onclick = () => {
        const col = th.dataset.sort;
        if (sortColumn === col) {
          sortDirection = sortDirection === "desc" ? "asc" : "desc";
        } else {
          sortColumn = col;
          sortDirection = "desc";
        }
        renderTable();
      };
    });

    const fetchUserPunishments = async () => {
      try {
        const r1 = await fetch("https://davidonchik.online/user/" + steamid, { credentials: "omit" });
        if (r1.ok) {
          const d1 = await r1.json();
          if (d1 && Array.isArray(d1.punishments)) return d1.punishments;
        }
      } catch (_) {}

      try {
        const r2 = await fetch("https://fearproject.ru/api/punishments/search?q=" + encodeURIComponent(steamid) + "&limit=100&type=0", { credentials: "include" });
        if (r2.ok) {
          const d2 = await r2.json();
          const arr = d2 && Array.isArray(d2.punishments) ? d2.punishments : [];
          return arr.filter((p) => p && String(p.steamid) === String(steamid));
        }
      } catch (_) {}

      return [];
    };

    fetchUserPunishments().then((items) => {
      rawItems = items || [];
      const bansCount = rawItems.filter((p) => Number(p.type ?? p.punish_type) === 1).length;
      const mutesCount = rawItems.filter((p) => {
        const t = Number(p.type ?? p.punish_type);
        return t === 2 || t === 3;
      }).length;
      const totalCount = rawItems.length;

      summaryEl.textContent = `Баны: ${bansCount} • Муты: ${mutesCount} • Всего: ${totalCount}`;
      renderTable();
    });
  }

  function openAdminIssueHistory(adminSteamid, adminName) {
    if (!adminSteamid) adminSteamid = currentSteamid();
    if (!adminSteamid) return;

    const old = document.querySelectorAll("#fear-history-overlay");
    old.forEach((el) => el.remove());

    const overlay = document.createElement("div");
    overlay.id = "fear-history-overlay";

    const modal = document.createElement("div");
    modal.className = "fear-history-modal";

    modal.innerHTML = `
      <div class="fear-history-header">
        <h2 class="fear-history-title">История наказаний администратора</h2>
        <button class="fear-history-close" title="Закрыть">×</button>
      </div>
      <div class="fear-history-search-row">
        <div class="fear-history-search-box">
          ${svgSearch}
          <input type="text" placeholder="Поиск по нику / SteamID..." />
        </div>
        <div class="fear-type-segments">
          <button class="fear-type-segment picked" data-type="all">Все</button>
          <button class="fear-type-segment" data-type="bans">Баны</button>
          <button class="fear-type-segment" data-type="mutes">Муты</button>
        </div>
      </div>
      <div class="fear-history-controls-row">
        <div class="fear-period-container">
          <button class="fear-period-btn active" data-period="all">За всё время</button>
          <button class="fear-period-btn" data-period="1d">За 1 день</button>
          <button class="fear-period-btn" data-period="7d">7 дней</button>
          <button class="fear-period-btn" data-period="30d">За 1 месяц</button>
          <button class="fear-period-btn" data-period="custom">Свой период</button>
        </div>
        <div class="fear-history-summary">Загрузка данных...</div>
      </div>
      <div class="fear-history-table-header">
        <div class="fear-history-th" data-sort="player"><span>ИГРОК</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="admin"><span>АДМИН</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="reason"><span>ПРИЧИНА</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="status"><span>СТАТУС</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="duration"><span>СРОК</span><span class="sort-icon"></span></div>
        <div class="fear-history-th" data-sort="date"><span>ДАТА БАНА</span><span class="sort-icon">˅</span></div>
      </div>
      <div class="fear-history-list-scroll">
        <div class="fear-history-rows-container">
          <div style="text-align: center; padding: 60px 20px; color: #A5ACC7;">Загрузка истории...</div>
        </div>
      </div>
      <div class="fear-sticky-pagination"></div>
    `;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const close = () => {
      overlay.classList.remove("open");
      setTimeout(() => overlay.remove(), 250);
    };

    overlay.querySelector(".fear-history-close").onclick = close;
    overlay.onclick = (e) => {
      if (e.target === overlay) close();
    };

    requestAnimationFrame(() => overlay.classList.add("open"));

    let rawItems = [];
    let currentFilterType = "all";
    let currentPeriod = "all";
    let customFromDate = "";
    let customToDate = "";
    let searchQuery = "";
    let sortColumn = "date";
    let sortDirection = "desc";
    let currentPage = 1;
    const perPage = 10;

    const summaryEl = modal.querySelector(".fear-history-summary");
    const rowsContainer = modal.querySelector(".fear-history-rows-container");
    const paginationEl = modal.querySelector(".fear-sticky-pagination");
    const searchInput = modal.querySelector(".fear-history-search-box input");

    function renderTable() {
      let filtered = rawItems.slice();

      if (currentFilterType === "bans") {
        filtered = filtered.filter((p) => Number(p.type ?? p.punish_type) === 1);
      } else if (currentFilterType === "mutes") {
        filtered = filtered.filter((p) => {
          const t = Number(p.type ?? p.punish_type);
          return t === 2 || t === 3;
        });
      }

      const now = Math.floor(Date.now() / 1000);
      if (currentPeriod === "1d") {
        filtered = filtered.filter((p) => Number(p.created || 0) >= now - 86400);
      } else if (currentPeriod === "7d") {
        filtered = filtered.filter((p) => Number(p.created || 0) >= now - 7 * 86400);
      } else if (currentPeriod === "30d") {
        filtered = filtered.filter((p) => Number(p.created || 0) >= now - 30 * 86400);
      } else if (currentPeriod === "custom") {
        if (customFromDate) {
          const fromTs = Math.floor(new Date(customFromDate + "T00:00:00+03:00").getTime() / 1000);
          if (!isNaN(fromTs)) filtered = filtered.filter((p) => Number(p.created || 0) >= fromTs);
        }
        if (customToDate) {
          const toTs = Math.floor(new Date(customToDate + "T23:59:59+03:00").getTime() / 1000);
          if (!isNaN(toTs)) filtered = filtered.filter((p) => Number(p.created || 0) <= toTs);
        }
      }

      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        filtered = filtered.filter((p) => {
          const name = String(p.name || "").toLowerCase();
          const sid = String(p.steamid || "").toLowerCase();
          const admin = String(p.admin || "").toLowerCase();
          const reason = String(p.reason || "").toLowerCase();
          return name.includes(q) || sid.includes(q) || admin.includes(q) || reason.includes(q);
        });
      }

      filtered.sort((a, b) => {
        let res = 0;
        if (sortColumn === "date") {
          res = Number(a.created || 0) - Number(b.created || 0);
        } else if (sortColumn === "player") {
          res = String(a.name || a.steamid || "").localeCompare(String(b.name || b.steamid || ""));
        } else if (sortColumn === "admin") {
          res = String(a.admin || "").localeCompare(String(b.admin || ""));
        } else if (sortColumn === "reason") {
          res = String(a.reason || "").localeCompare(String(b.reason || ""));
        } else if (sortColumn === "duration") {
          const da = Number(a.duration || 0) === 0 ? Infinity : Number(a.duration || 0);
          const db = Number(b.duration || 0) === 0 ? Infinity : Number(b.duration || 0);
          res = da - db;
        } else if (sortColumn === "status") {
          res = Number(a.status || 0) - Number(b.status || 0);
        }
        return sortDirection === "desc" ? -res : res;
      });

      modal.querySelectorAll(".fear-history-th").forEach((th) => {
        const key = th.dataset.sort;
        const icon = th.querySelector(".sort-icon");
        if (key === sortColumn) {
          th.style.color = "var(--fp-accent, #4D70EF)";
          if (icon) icon.textContent = sortDirection === "desc" ? "˅" : "˄";
        } else {
          th.style.color = "";
          if (icon) icon.textContent = "";
        }
      });

      const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
      if (currentPage > totalPages) currentPage = totalPages;
      if (currentPage < 1) currentPage = 1;

      const start = (currentPage - 1) * perPage;
      const slice = filtered.slice(start, start + perPage);

      rowsContainer.innerHTML = "";
      if (slice.length === 0) {
        rowsContainer.innerHTML =
          '<div style="text-align: center; padding: 60px 20px; color: #A5ACC7;">Нарушений не найдено</div>';
      } else {
        slice.forEach((p) => {
          rowsContainer.appendChild(renderHistoryRow(p));
        });
      }

      renderPagination(paginationEl, currentPage, totalPages, (p) => {
        currentPage = p;
        renderTable();
      });
    }

    function renderHistoryRow(p) {
      const row = document.createElement("div");
      row.className = "fear-history-row";

      const typeNum = Number(p.type ?? p.punish_type);
      const isMute = typeNum === 2 || typeNum === 3;

      const col1 = document.createElement("div");
      col1.style.cssText = "display: flex; align-items: center; gap: 10px; min-width: 0;";
      const pLink = document.createElement("a");
      pLink.href = "/profile/" + (p.steamid || "");
      pLink.target = "_blank";
      pLink.rel = "noopener noreferrer";
      pLink.style.cssText = "display: flex; align-items: center; gap: 10px; min-width: 0; text-decoration: none; color: inherit;";
      const pImg = document.createElement("img");
      pImg.src = p.avatar || "https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg";
      pImg.style.cssText = "width: 32px; height: 32px; border-radius: 8px; flex-shrink: 0; object-fit: cover;";
      const pName = document.createElement("span");
      pName.textContent = p.name || p.steamid || "Игрок";
      pName.style.cssText = "font-size: 14px; font-weight: 500; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
      pLink.appendChild(pImg);
      pLink.appendChild(pName);
      col1.appendChild(pLink);

      const col2 = document.createElement("div");
      col2.style.cssText = "display: flex; align-items: center; gap: 10px; min-width: 0;";
      const aLink = document.createElement("a");
      if (p.admin_steamid) {
        aLink.href = "/profile/" + p.admin_steamid;
        aLink.target = "_blank";
        aLink.rel = "noopener noreferrer";
      }
      aLink.style.cssText = "display: flex; align-items: center; gap: 10px; min-width: 0; text-decoration: none; color: inherit;";
      const aImg = document.createElement("img");
      aImg.src = p.admin_avatar || "https://avatars.steamstatic.com/019dc305659afb53059bddb249bf2d68da8a0d26_medium.jpg";
      aImg.style.cssText = "width: 32px; height: 32px; border-radius: 8px; flex-shrink: 0; object-fit: cover;";
      const aName = document.createElement("span");
      aName.textContent = p.admin || "Админ";
      aName.style.cssText = "font-size: 14px; font-weight: 500; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
      aLink.appendChild(aImg);
      aLink.appendChild(aName);
      col2.appendChild(aLink);

      const col3 = document.createElement("div");
      col3.style.cssText = "min-width: 0;";
      let reason = p.reason || "—";
      if (reason.startsWith("Бан • ")) reason = reason.substring(6);
      else if (reason.startsWith("Мут • ")) reason = reason.substring(6);
      const pReason = document.createElement("span");
      pReason.textContent = reason;
      pReason.title = reason;
      pReason.style.cssText = "display: block; font-size: 14px; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
      col3.appendChild(pReason);

      const col4 = document.createElement("div");
      col4.innerHTML = renderStatusCell(p, isMute);

      const col5 = document.createElement("div");
      col5.style.cssText = "min-width: 0;";
      const pDur = document.createElement("span");
      pDur.textContent = secondsToHuman(p.duration);
      pDur.style.cssText = "font-size: 14px; color: #fff; white-space: nowrap;";
      col5.appendChild(pDur);

      const col6 = document.createElement("div");
      col6.style.cssText = "display: flex; align-items: center; gap: 8px; white-space: nowrap;";
      col6.innerHTML = `${svgCalendar}<span style="font-size: 14px; color: #fff;">${formatMoscowDate(p.created)}</span>`;

      row.appendChild(col1);
      row.appendChild(col2);
      row.appendChild(col3);
      row.appendChild(col4);
      row.appendChild(col5);
      row.appendChild(col6);

      return row;
    }

    function renderPagination(container, cur, total, onChange) {
      container.innerHTML = "";
      if (total <= 1) {
        container.innerHTML = `
          <button type="button" class="fear-pager-btn disabled">‹</button>
          <button type="button" class="fear-pager-btn active">1</button>
          <button type="button" class="fear-pager-btn disabled">›</button>
        `;
        return;
      }

      const prev = document.createElement("button");
      prev.type = "button";
      prev.className = "fear-pager-btn" + (cur <= 1 ? " disabled" : "");
      prev.textContent = "‹";
      if (cur > 1) prev.onclick = () => onChange(cur - 1);
      container.appendChild(prev);

      const windowSize = 5;
      const start = Math.max(1, Math.min(cur - 2, total - windowSize + 1));
      const end = Math.min(total, start + windowSize - 1);
      for (let i = start; i <= end; i++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fear-pager-btn" + (i === cur ? " active" : "");
        btn.textContent = String(i);
        if (i !== cur) btn.onclick = () => onChange(i);
        container.appendChild(btn);
      }

      const next = document.createElement("button");
      next.type = "button";
      next.className = "fear-pager-btn" + (cur >= total ? " disabled" : "");
      next.textContent = "›";
      if (cur < total) next.onclick = () => onChange(cur + 1);
      container.appendChild(next);
    }

    let searchDebounce = null;
    searchInput.oninput = () => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        searchQuery = searchInput.value.trim();
        currentPage = 1;
        renderTable();
      }, 200);
    };

    modal.querySelectorAll(".fear-type-segment").forEach((btn) => {
      btn.onclick = () => {
        modal.querySelectorAll(".fear-type-segment").forEach((b) => b.classList.remove("picked"));
        btn.classList.add("picked");
        currentFilterType = btn.dataset.type;
        currentPage = 1;
        renderTable();
      };
    });

    modal.querySelectorAll(".fear-period-btn").forEach((btn) => {
      btn.onclick = () => {
        const p = btn.dataset.period;
        if (p === "custom") {
          openCustomDatePickerModal(customFromDate, customToDate, (from, to) => {
            modal.querySelectorAll(".fear-period-btn").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            currentPeriod = "custom";
            customFromDate = from;
            customToDate = to;
            currentPage = 1;
            renderTable();
          });
          return;
        }
        modal.querySelectorAll(".fear-period-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentPeriod = p;
        currentPage = 1;
        renderTable();
      };
    });

    modal.querySelectorAll(".fear-history-th").forEach((th) => {
      th.onclick = () => {
        const col = th.dataset.sort;
        if (sortColumn === col) {
          sortDirection = sortDirection === "desc" ? "asc" : "desc";
        } else {
          sortColumn = col;
          sortDirection = "desc";
        }
        renderTable();
      };
    });

    const fetchAdminPunishments = async () => {
      try {
        const r1 = await fetch("https://davidonchik.online/admin/" + adminSteamid + "?limit=1000", { credentials: "omit" });
        if (r1.ok) {
          const d1 = await r1.json();
          if (d1 && Array.isArray(d1.punishments)) return d1.punishments;
        }
      } catch (_) {}

      try {
        const r2 = await fetch("https://fearproject.ru/api/punishments/search?q=" + encodeURIComponent(adminSteamid) + "&limit=100&type=0", { credentials: "include" });
        if (r2.ok) {
          const d2 = await r2.json();
          const arr = d2 && Array.isArray(d2.punishments) ? d2.punishments : [];
          return arr.filter((p) => p && String(p.admin_steamid) === String(adminSteamid));
        }
      } catch (_) {}

      return [];
    };

    fetchAdminPunishments().then((items) => {
      rawItems = items || [];
      const bansCount = rawItems.filter((p) => Number(p.type ?? p.punish_type) === 1).length;
      const mutesCount = rawItems.filter((p) => {
        const t = Number(p.type ?? p.punish_type);
        return t === 2 || t === 3;
      }).length;
      const totalCount = rawItems.length;

      summaryEl.textContent = `Баны: ${bansCount} • Муты: ${mutesCount} • Всего: ${totalCount}`;
      renderTable();
    });
  }

  // ---------- PUNISHMENT MODAL ----------

  let modalOpen = false;

  function buildModal(initialType, steamid) {
    const types = [
      { value: 0, label: "Бан" },
      { value: 1, label: "Мут" },
      { value: 2, label: "Голос. мут" }
    ];
    const durations = [
      { label: "+60 дней", minutes: 86400 },
      { label: "+1 минута", minutes: 1 },
      { label: "+1 час", minutes: 60 },
      { label: "+1 день", minutes: 1440 },
      { label: "+1 неделя", minutes: 43200 }
    ];

    const REASONS = [
      // БАН (по пунктам правил)
      { label: "1.1 Использование ПО, скриптов", type: 0, minutes: 86400 },
      { label: "1.2 Хранение читов / подписки на читы", type: 0, minutes: 43200 },
      { label: "1.3 Отказ от проверки на читы", type: 0, minutes: 43200 },
      { label: "1.4 Обход блокировок", type: 0, minutes: 0 },
      { label: "2.4 Пропаганда нацизма, терроризма", type: 0, minutes: 1440 },
      { label: "2.14 Реклама запрещенного ПО", type: 0, minutes: 10080 },
      { label: "3.1 Использование багов", type: 0, range: [60, 120, 180] },
      { label: "3.2 Задержка раунда", type: 0, minutes: 60 },
      { label: "3.3 Препятствие игровому процессу", type: 0, minutes: 60 },
      { label: "3.4 Частое !rank / !report", type: 0, minutes: 60 },
      { label: "3.6 Накрутка опыта", type: 0, minutes: 10080 },
      { label: "4.1 Невидимые символы в нике", type: 0, minutes: 60 },
      { label: "4.2 Реклама в нике / аватарке", type: 0, minutes: 60 },
      { label: "4.3 Никнеймы, нарушающие правила", type: 0, minutes: 60 },
      { label: "4.4 Идентичные никнеймы", type: 0, minutes: 60 },
      { label: "4.5 Ник с запрещённым ПО", type: 0, minutes: 1440 },
      { label: "5.6 Слив информации об игроке", type: 0, range: [1440, 4320, 10080] },
      { label: "7.1 Отказ от требований на проверке", type: 0, minutes: 86400 },
      { label: "7.2 Оскорбление проверяющего", type: 0, minutes: 86400 },
      { label: "7.3 Чистка ПК перед проверкой", type: 0, minutes: 86400 },
      { label: "7.4 Файлы-пародии на читы", type: 0, minutes: 20160 },
      { label: "7.10 До смены ОС", type: 0, minutes: 0 },
      // МУТ (текстовый чат)
      { label: "2.1 Оскорбления", type: 1, range: [60, 120, 180] },
      { label: "2.2 Оскорбление родных", type: 1, minutes: 480 },
      { label: "2.3 Политика / религия / раса", type: 1, minutes: 480 },
      { label: "2.5 Провокация игроков", type: 1, range: [60, 120, 180] },
      { label: "2.6 Оскорбление проекта / администрации", type: 1, range: [480, 2880, 10080] },
      { label: "2.7 Реклама", type: 1, minutes: 480 },
      { label: "2.8 Выдача себя за админа", type: 1, minutes: 180 },
      { label: "2.9 Флуд / спам", type: 1, range: [60, 120, 180] },
      { label: "2.12 Раскрытие присутствия админа", type: 1, range: [60, 120, 180] },
      { label: "2.13 Попрошайничество", type: 1, range: [60, 120, 180] },
      { label: "2.15 Обман администрации", type: 1, minutes: 240 },
      { label: "2.16 Признание в читах", type: 1, minutes: 240 },
      { label: "3.5 Общение после смерти", type: 1, range: [60, 120, 180] },
      // ГОЛОС.МУТ (голосовой чат) — те же причины, что и в муте
      { label: "2.1 Оскорбления", type: 2, range: [60, 120, 180] },
      { label: "2.2 Оскорбление родных", type: 2, minutes: 480 },
      { label: "2.3 Политика / религия / раса", type: 2, minutes: 480 },
      { label: "2.5 Провокация игроков", type: 2, range: [60, 120, 180] },
      { label: "2.6 Оскорбление проекта / администрации", type: 2, range: [480, 2880, 10080] },
      { label: "2.7 Реклама", type: 2, minutes: 480 },
      { label: "2.8 Выдача себя за админа", type: 2, minutes: 180 },
      { label: "2.9 Флуд / спам", type: 2, range: [60, 120, 180] },
      { label: "2.10 Изменение голоса", type: 2, minutes: 240 },
      { label: "2.11 Музыка / звуки в микрофон", type: 2, minutes: 240 },
      { label: "2.12 Раскрытие присутствия админа", type: 2, range: [60, 120, 180] },
      { label: "2.13 Попрошайничество", type: 2, range: [60, 120, 180] },
      { label: "2.15 Обман администрации", type: 2, minutes: 240 },
      { label: "2.16 Признание в читах", type: 2, minutes: 240 },
      { label: "3.5 Общение после смерти", type: 2, range: [60, 120, 180] }
    ];

    const overlay = document.createElement("div");
    overlay.className = "fear-cz-overlay";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:2147483001;display:flex;align-items:flex-start;justify-content:center;" +
      "padding:48px 12px 24px;overflow-y:auto;background:rgba(5,5,10,0.72);";

    const modal = document.createElement("div");
    modal.className = "modal-all";
    modal.style.cssText =
      "position:relative;width:440px;max-width:calc(100vw - 24px);background:color-mix(in srgb,var(--fp-surface) 78%,transparent);border-radius:16px;padding:20px;";

    const title = document.createElement("p");
    title.className = "modal-title-all";
    title.textContent = "Выдать наказание";

    const body = document.createElement("div");
    body.className = "modal-wrapper";

    const content = document.createElement("div");
    content.className = "profile-box-content";
    content.style.minWidth = "0";

    const mkFieldTitle = (text) => {
      const el = document.createElement("div");
      el.className = "profile-box-content-title";
      el.textContent = text;
      return el;
    };

    // type picker
    const typeTitle = mkFieldTitle("Тип наказания");
    const picker = document.createElement("div");
    picker.className = "segment-picker";
    picker.style.gap = "8px";
    let currentType = initialType;
    const typeInputs = {};
    types.forEach((t) => {
      const el = document.createElement("div");
      el.className = "picker-choose" + (t.value === currentType ? " picked" : "");
      el.style.cssText = "flex:1;min-width:0;justify-content:center";
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
      el.setAttribute("aria-pressed", String(t.value === currentType));
      const p = document.createElement("p");
      p.textContent = t.label;
      el.appendChild(p);
      const select = () => {
        currentType = t.value;
        Object.keys(typeInputs).forEach((k) => {
          const el2 = typeInputs[k];
          el2.classList.toggle("picked", Number(k) === currentType);
          el2.setAttribute("aria-pressed", String(Number(k) === currentType));
        });
        reasonTitle.textContent = "Причина " + (types.find((x) => x.value === currentType) || types[0]).label.toLowerCase();
        submitLabel.textContent = "Выдать " + (types.find((x) => x.value === currentType) || types[0]).label.toLowerCase();
        populateReasons();
      };
      el.addEventListener("click", select);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select();
        }
      });
      typeInputs[t.value] = el;
      picker.appendChild(el);
    });

    // steamid
    const steamTitle = mkFieldTitle("SteamID64 игрока");
    const steamWrap = document.createElement("div");
    steamWrap.className = "profile-box-content-input";
    const steamInput = document.createElement("input");
    steamInput.type = "text";
    steamInput.value = steamid;
    steamInput.placeholder = "Пример: 76561198388989868";
    steamWrap.appendChild(steamInput);

    // reason (выбор из списка, фильтр по типу)
    const reasonTitle = mkFieldTitle("Причина");
    const reasonWrap = document.createElement("div");
    reasonWrap.className = "profile-box-content-input";
    const reasonSelect = document.createElement("select");
    reasonSelect.className = "fear-cz-reason-select";
    reasonSelect.style.cssText = "width:100%;background:var(--fp-surface);color:var(--fp-text);border:1px solid var(--fp-border);border-radius:8px;padding:10px 12px;font:inherit;outline:none;cursor:pointer;";

    const selStyle = document.createElement("style");
    selStyle.textContent =
      ".fear-cz-reason-select{background:var(--fp-surface)!important;color:var(--fp-text)!important;color-scheme:dark}" +
      ".fear-cz-reason-select option{background:var(--fp-surface)!important;color:var(--fp-text)!important}" +
      ".fear-cz-reason-select option:checked,.fear-cz-reason-select option:hover{background:var(--fp-accent)!important;color:#fff!important}";

    // duration (автоматически / выбор при разбросе)
    const durationTitle = mkFieldTitle("Срок");
    const durationWrap = document.createElement("div");
    durationWrap.className = "profile-box-content-input";
    const durationInput = document.createElement("input");
    durationInput.type = "text";
    durationInput.readOnly = true;
    durationInput.placeholder = "Выберите причину";
    durationWrap.appendChild(durationInput);

    const fastBtns = document.createElement("div");
    fastBtns.className = "profile-box-content-fast-btns";
    fastBtns.style.display = "none";

    let reasonOptions = [];

    function fmtMinutes(min) {
      if (min === 0) return "Навсегда";
      if (min % 1440 === 0) return (min / 1440) + " дн.";
      if (min % 60 === 0) return (min / 60) + " ч.";
      return min + " мин.";
    }

    function syncTypePicker() {
      Object.keys(typeInputs).forEach((k) => {
        const el2 = typeInputs[k];
        el2.classList.toggle("picked", Number(k) === currentType);
        el2.setAttribute("aria-pressed", String(Number(k) === currentType));
      });
      reasonTitle.textContent = "Причина " + (types.find((x) => x.value === currentType) || types[0]).label.toLowerCase();
      submitLabel.textContent = "Выдать " + (types.find((x) => x.value === currentType) || types[0]).label.toLowerCase();
    }

    function populateReasons() {
      reasonSelect.innerHTML = "";
      const ph = document.createElement("option");
      ph.value = "";
      ph.textContent = "Выберите причину…";
      reasonSelect.appendChild(ph);
      reasonOptions = REASONS.filter((r) => r.type === currentType);
      reasonOptions.forEach((r, idx) => {
        const o = document.createElement("option");
        o.value = String(idx);
        o.textContent = r.label;
        reasonSelect.appendChild(o);
      });
      durationInput.value = "";
      durationInput.dataset.minutes = "";
      fastBtns.style.display = "none";
      fastBtns.innerHTML = "";
    }

    function applyReason() {
      const idx = Number(reasonSelect.value);
      const r = reasonOptions[idx];
      if (!r) {
        durationInput.value = "";
        durationInput.dataset.minutes = "";
        fastBtns.style.display = "none";
        fastBtns.innerHTML = "";
        return;
      }
      fastBtns.innerHTML = "";
      if (r.range) {
        durationInput.value = fmtMinutes(r.range[0]);
        durationInput.dataset.minutes = String(r.range[0]);
        fastBtns.style.display = "";
        r.range.forEach((min) => {
          const b = document.createElement("div");
          b.className = "profile-box-content-fast-btn";
          b.setAttribute("role", "button");
          b.setAttribute("tabindex", "0");
          b.textContent = fmtMinutes(min);
          const apply = () => {
            durationInput.value = fmtMinutes(min);
            durationInput.dataset.minutes = String(min);
          };
          b.addEventListener("click", apply);
          b.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              apply();
            }
          });
          fastBtns.appendChild(b);
        });
      } else {
        durationInput.value = fmtMinutes(r.minutes);
        durationInput.dataset.minutes = String(r.minutes);
        fastBtns.style.display = "none";
      }
    }
    reasonSelect.addEventListener("change", applyReason);

    reasonWrap.appendChild(reasonSelect);
    modal.appendChild(selStyle);
    populateReasons();

    // submit
    const submit = document.createElement("button");
    submit.type = "button";
    submit.className = "default-button blue";
    submit.style.marginTop = "4px";
    const submitLabel = document.createElement("p");
    submitLabel.textContent = "Выдать " + types.find((t) => t.value === currentType).label.toLowerCase();
    submit.appendChild(submitLabel);

    // status
    const status = document.createElement("div");
    status.className = "fear-cz-status";

    function onKey(e) {
      if (e.key === "Escape") closeModal();
    }

    function closeModal() {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      modalOpen = false;
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "fear-cz-close";
    closeBtn.textContent = "×";
    closeBtn.setAttribute("aria-label", "Закрыть");
    closeBtn.addEventListener("click", closeModal);

    submit.addEventListener("click", async () => {
      const reasonIdx = Number(reasonSelect.value);
      const reasonObj = reasonOptions[reasonIdx] || {};
      const selectedReason = reasonObj.label || "";

      // Определяем тип наказания явно:
      // 0 — бан, 1 — мут (чат), 2 — голосовой мут
      let punishType = currentType;
      let muteType = null;
      let durationMinutes = 0;

      // Берём длительность из выбранной причины
      if (reasonObj.minutes !== undefined) {
        durationMinutes = Number(reasonObj.minutes) || 0;
      } else if (reasonObj.range && reasonObj.range.length > 0) {
        durationMinutes = Number(reasonObj.range[0]) || 0;
      }

      // Корректировка: если пользователь выбрал тип "Мут" (1), но причина относится к голосу (type === 2),
      // разрешаем это неявно — позволим серверу решать. Но если тип 2 (голосовой), явно помечаем.
      if (currentType === 2) {
        muteType = 2;
      } else if (currentType === 1) {
        muteType = 1;
      }

      const payload = {
        steamid: steamInput.value.trim(),
        reason: selectedReason,
        duration: 60 * durationMinutes,
        punish_type: punishType,
        mute_type: muteType,          // ← явный тип мута (1 или 2)
        is_voice_mute: currentType === 2   // ← флаг голосового карантина
      };
      if (!payload.steamid) {
        status.textContent = "Укажите SteamID игрока";
        status.className = "fear-cz-status fear-cz-status--error";
        return;
      }
      if (!payload.reason) {
        status.textContent = "Выберите причину наказания";
        status.className = "fear-cz-status fear-cz-status--error";
        return;
      }
      if (!Number.isFinite(payload.duration) || payload.duration < 0) {
        status.textContent = "Укажите корректный срок";
        status.className = "fear-cz-status fear-cz-status--error";
        return;
      }
      submit.disabled = true;
      submitLabel.textContent = "Отправка...";
      status.className = "fear-cz-status";
      status.textContent = "";
      try {
        await postPunishment(payload);
        status.textContent = "Наказание выдано";
        status.className = "fear-cz-status fear-cz-status--ok";
        submitLabel.textContent = "Выдать";
        setTimeout(closeModal, 900);
      } catch (err) {
        status.textContent = err.message || "Ошибка запроса";
        status.className = "fear-cz-status fear-cz-status--error";
        submit.disabled = false;
        submitLabel.textContent = "Выдать " + types.find((t) => t.value === currentType).label.toLowerCase();
      }
    });

    content.appendChild(typeTitle);
    content.appendChild(picker);
    content.appendChild(steamTitle);
    content.appendChild(steamWrap);
    content.appendChild(reasonTitle);
    content.appendChild(reasonWrap);
    content.appendChild(durationTitle);
    content.appendChild(durationWrap);
    content.appendChild(fastBtns);
    content.appendChild(submit);
    content.appendChild(status);

    body.appendChild(content);
    modal.appendChild(closeBtn);
    modal.appendChild(title);
    modal.appendChild(body);
    overlay.appendChild(modal);

    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) closeModal();
    });
    document.addEventListener("keydown", onKey);

    return overlay;
  }

  async function postPunishment(payload) {
    const res = await fetch(PUNISHMENT_ENDPOINT, {
      method: "POST",
      referrer: SITE + "/admin/punishments",
      referrerPolicy: "strict-origin-when-cross-origin",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      let msg = "Ошибка " + res.status;
      try {
        const j = await res.json();
        if (j && j.message) msg = Array.isArray(j.message) ? j.message.join(", ") : j.message;
      } catch (e) {}
      throw new Error(msg);
    }
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch (e) {
      return text;
    }
  }

  function openPunishModal(initialType) {
    if (modalOpen) return;
    const steamid = currentSteamid();
    if (!steamid) return;
    let overlay = null;
    try {
      overlay = buildModal(initialType, steamid);
      document.body.appendChild(overlay);
      modalOpen = true;
      const firstInput = overlay.querySelector("input");
      if (firstInput) setTimeout(() => firstInput.focus(), 50);
    } catch (err) {
      console.error("[FEAR Customizer] Ошибка открытия модалки:", err);
      if (overlay && overlay.parentNode) overlay.remove();
      modalOpen = false;
      showFloatingError("Не удалось открыть меню: " + (err && err.message ? err.message : err));
    }
  }

  function showFloatingError(msg) {
    const el = document.createElement("div");
    el.style.cssText =
      "position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483002;" +
      "background:color-mix(in srgb,var(--fp-surface) 82%,transparent);color:#ff4757;border:1px solid rgba(255,71,87,.5);border-radius:12px;backdrop-filter:blur(14px) saturate(150%);-webkit-backdrop-filter:blur(14px) saturate(150%);" +
      "padding:12px 18px;font:600 13px Onest,ui-sans-serif,system-ui,sans-serif;max-width:90vw;" +
      "box-shadow:0 8px 30px rgba(0,0,0,.5);";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 7000);
  }

  // ---------- RULES SEARCH ----------

  const RULE_SYNONYMS = {
    "лив": ["выход", "покида", "ливает"],
    "прове": ["проверк"],
    "провер": ["проверк"],
    "чит": ["ванхак", "читер", "скрипт"],
    "ванхак": ["ванхак"],
    "wh": ["ванхак"],
    "аим": ["автострел", "aimbot"],
    "триггер": ["триггер"],
    "бхоп": ["бхоп", "bhop"],
    "мут": ["мут", "голосов"],
    "мьют": ["мут"],
    "бан": ["забанен", "разбан"],
    "разбан": ["разбан"],
    "флуд": ["флуд", "спам"],
    "спам": ["флуд", "спам"],
    "офтоп": ["офтоп"],
    "реклам": ["реклам"],
    "конфиг": ["конфиг", "cfg"],
    "cfg": ["конфиг"],
    "зоофил": ["зоофил"],
    "апекс": ["апекс"],
    "мульти": ["мульти"],
    "буст": ["буст"]
  };

  const RULE_STOPWORDS = new Set([
    "с", "и", "в", "во", "на", "при", "из", "за", "о", "об", "по", "от", "к", "до",
    "для", "не", "ни", "со", "у", "же", "бы", "ли", "то", "он", "она", "они", "мы",
    "вы", "выс", "ты", "его", "ее", "её", "их", "или", "а", "но", "да", "это", "что",
    "как", "так", "там", "тут", "все", "уже", "нет", "быть", "был", "была", "было",
    "будут", "только", "время", "дней", "дня", "день",
    "пункт", "пункта", "пункте", "пункты", "пунктов", "пунктом",
    "раздел", "раздела", "разделе"
  ]);

  function ruleNorm(s) {
    return s.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
  }

  function rootify(s) {
    return s.split(/\s+/).map((w) => w.slice(0, 5)).join(" ");
  }

  function ruleTokens(query) {
    return ruleNorm(query).split(/\s+/).filter((t) => t.length >= 2 && !RULE_STOPWORDS.has(t)).map((t) => t.slice(0, 5));
  }

  function extractRuleNumbers(query) {
    const out = new Set();
    const add = (a, b) => { if (a >= 1 && a <= 7 && b >= 1 && b <= 20) out.add(a + "." + b); };
    const cleaned = query.replace(/,/g, ".").replace(/\s+/g, " ");
    let m;
    const dotted = /(\d{1,2})\s*\.\s*(\d{1,2})/g;
    while ((m = dotted.exec(cleaned)) !== null) add(parseInt(m[1], 10), parseInt(m[2], 10));
    if (!out.size) {
      const spaced = /(?:^|\s)(\d)\s+(\d)(?=\s|$)/g;
      while ((m = spaced.exec(cleaned)) !== null) add(parseInt(m[1], 10), parseInt(m[2], 10));
    }
    if (!out.size) {
      const catRe = /(?:^|\s)(?:раздел|разделе|категория|категории|пункт|пункта)\s+(\d)(?=\s|$)/g;
      while ((m = catRe.exec(cleaned)) !== null) {
        const c = parseInt(m[1], 10);
        if (c >= 1 && c <= 7) RULES_DB.forEach((rule) => { if (rule.c === c) out.add(rule.n); });
      }
    }
    if (!out.size) {
      const norm = ruleNorm(cleaned);
      if (/^\d$/.test(norm) && +norm >= 1 && +norm <= 7) {
        RULES_DB.forEach((rule) => { if (rule.c === +norm) out.add(rule.n); });
      }
    }
    return Array.from(out);
  }

  function synMatch(tok, text) {
    return Object.keys(RULE_SYNONYMS).some((key) => {
      if (!(tok.startsWith(key) || key.startsWith(tok))) return false;
      return RULE_SYNONYMS[key].some((s) => text.indexOf(rootify(ruleNorm(s))) !== -1);
    });
  }

  function wordFuzzyMatch(tok, word) {
    if (tok === word) return true;
    const len = Math.min(tok.length, word.length);
    const need = Math.max(3, len - 1);
    if (need > len) return false;
    let i = 0;
    while (i < len && tok[i] === word[i]) i++;
    return i >= need;
  }

  function ruleMatches(block, tokens) {
    if (!tokens.length) return true;
    const words = rootify(ruleNorm(block.textContent || "")).split(/\s+/);
    const text = words.join(" ");
    return tokens.every((tok) => {
      if (text.indexOf(tok) !== -1) return true;
      if (synMatch(tok, text)) return true;
      return words.some((w) => wordFuzzyMatch(tok, w));
    });
  }

  const CATEGORY_NAMES = { 1: "Основные", 2: "Общение", 3: "Игровой процесс", 4: "Никнеймы и аватарки", 5: "Прочее", 6: "Для администрации", 7: "Условия проверки" };

  const RULES_DB = [
    { n: "1.1", c: 1, t: "Использование ПО, скриптов, которое предоставляет преимущество над другими пользователями сервера в течение последних 72 часов.", p: "Бан на 60 дней." },
    { n: "1.2", c: 1, t: "Наличие активных / замороженных подписок на читы, хранение запрещенного ПО, скриптов и прочее, которое предоставляет преимущество над другими пользователями сервера менее чем 14 дней назад включительно. В случае удаления, с этого момента должно пройти не менее 7 дней.", p: "Бан на 30 дней." },
    { n: "1.3", c: 1, t: "Выход с сервера после вызова на проверку, отказ от проверки на читы в голосовом либо текстовом чате сервера, непредоставление администратору своих контактных данных Discord в течение 180 секунд с момента вызова на проверку, предоставление недействительных контактных данных либо контактных данных другого человека.", p: "Бан на 30 дней." },
    { n: "1.4", c: 1, t: "Осуществление обхода любых видов блокировок любыми средствами запрещено.", p: "Аналогичный тип блокировки, сроком превышающая в два раза предыдущую блокировку на аккаунт с предыдущей блокировкой и на тот, с помощью которого осуществлялся обход. При попытке обойти блокировку в третий раз выдается соответствующий тип блокировки навсегда, на все аккаунты игрока, зарегистрированные на проекте." },
    { n: "2.1", c: 2, t: "Оскорбления, буллинг и угрозы в адрес конкретного игрока, проявление токсического, неадекватного поведения, сексизм.", p: "мут от 1 до 3 часов (после предупреждения)." },
    { n: "2.2", c: 2, t: "Оскорбление родных, а также любое их упоминание в негативном ключе.", p: "мут на 8 часов (без предупреждения)." },
    { n: "2.3", c: 2, t: "Оскорбления либо участие в конфликтах на тему политики, религии, расы.", p: "мут на 8 часов (без предупреждения)." },
    { n: "2.4", c: 2, t: "Пропаганда нацизма, терроризма, прославление их идей, использование их символики.", p: "Бан на 1 день (без предупреждения)." },
    { n: "2.5", c: 2, t: "Провокация других игроков на нарушение правил проекта, конфликты и так далее.", p: "мут от 1 до 3 часов (после предупреждения)." },
    { n: "2.6", c: 2, t: "Оскорбление проекта и его администрации. Наказание выдается в зависимости от тяжести нарушения. Максимальный срок выдается за оскорбление родных.", p: "мут от 8 часов до 7 дней." },
    { n: "2.7", c: 2, t: "Реклама посторонних ресурсов, за исключением ресурсов, одобренных руководством Fear.", p: "мут на 8 часов (без предупреждения)." },
    { n: "2.8", c: 2, t: "Нельзя выдавать себя за администратора проекта, если вы им не являетесь, вызывать игроков на проверку, угрожать баном / мутом от своего лица.", p: "Мут на 3 часа (после предупреждения)." },
    { n: "2.9", c: 2, t: "Флуд, спам, помехи и прочие звуки, мешающие игрокам на сервере.", p: "мут от 1 до 3 часов (после предупреждения)." },
    { n: "2.10", c: 2, t: "Использование программ для существенного изменения голоса по типу Voicemod.", p: "мут на 4 часа (после предупреждения)." },
    { n: "2.11", c: 2, t: "Использование программ для воспроизведения музыки / звуков в микрофон по типу Soundpad.", p: "мут на 4 часа (без предупреждения)." },
    { n: "2.12", c: 2, t: "Нельзя раскрывать информацию о присутствии администратора проекта на сервере, если он скрыт в режиме !hide.", p: "мут от 1 до 3 часов (без предупреждения)." },
    { n: "2.13", c: 2, t: "Многократное попрошайничество чего-либо на сервере от игроков / администраторов. Просить дроп снаряжения в адекватной форме разрешено.", p: "мут от 1 до 3 часов (после предупреждения)." },
    { n: "2.14", c: 2, t: "Реклама запрещенного ПО.", p: "бан на 7 дней (без предупреждения)." },
    { n: "2.15", c: 2, t: "Запрещается обманывать, вводить в заблуждение администрацию проекта и игроков.", p: "мут на 4 часа (после предупреждения)." },
    { n: "2.16", c: 2, t: "Признание во время игры на сервере в использовании стороннего ПО даже в шуточной форме считается нарушением. Правило действует только до момента вызова на проверку; за признание после вызова выдается наказание по пункту правил 1.1.", p: "мут на 4 часа (после предупреждения)." },
    { n: "3.1", c: 3, t: "Использование любых багов на сервере для получения преимущества над другими игроками, а также багов, мешающих работе сервера.", p: "бан от 1 до 3 часов (после предупреждения)." },
    { n: "3.2", c: 3, t: "Намеренное создание задержек раунда, кемперство там, где это не предусмотрено игрой.", p: "бан на 1 час (после предупреждения)." },
    { n: "3.3", c: 3, t: "Все действия, направленные на то, чтобы мешать игровому процессу: стрельба в тиммейтов, бросание флешек и других гранат во вред союзникам и так далее.", p: "бан на 1 час (после предупреждения)." },
    { n: "3.4", c: 3, t: "Чрезмерно частое, безосновательное использование команд !rank, !report и так далее.", p: "бан на 1 час (после предупреждения)." },
    { n: "3.5", c: 3, t: "После смерти вы не имеете права сообщать какую-либо информацию о живых игроках, кроме той, что вы получили перед смертью, как-либо помогать союзникам и так далее, за исключением игроков в AFK.", p: "мут от 1 до 3 часов (без предупреждения). Если мониторинг происходил вне сервера, то все участники процесса получают бан на 1 день." },
    { n: "3.6", c: 3, t: "Осуществление накрутки очков опыта, внутриигровых ценностей благодаря использованию багов, уязвимостей сервера, сайта, мультиаккаунтов и т.д.", p: "бан от 7 дней и обнуление внутриигровых ценностей." },
    { n: "4.1", c: 4, t: "Запрещено ставить никнеймы с использованием невидимых либо трудночитаемых символов.", p: "бан на 1 час (после предупреждения)." },
    { n: "4.2", c: 4, t: "Запрещено ставить никнеймы, теги и аватарки с рекламой сторонних серверов CS2 и других ресурсов, не одобренных руководством Fear, за исключением личных страниц, каналов, рулеток, сайтов, не относящихся к серверам CS2.", p: "бан на 1 час (после предупреждения)." },
    { n: "4.3", c: 4, t: "Запрещено использовать никнеймы и аватарки, нарушающие пункты правил: 2.1 (Токсичное / неадекватное поведение), 2.2 (Оскорбление родных), 2.3 (Политика, религия, раса), 2.4 (Нацизм, терроризм), NSFW аватарки.", p: "бан на 1 час (после предупреждения); нарушение пункта правил 2.4 приведет к блокировке на 1 день (без предупреждения)." },
    { n: "4.4", c: 4, t: "Использование идентичных никнеймов и аватарок с кем-либо из игроков проекта.", p: "бан на 1 час (после предупреждения)." },
    { n: "4.5", c: 4, t: "Запрещено ставить никнейм / аватарку с названием или логотипом запрещенного ПО.", p: "бан на 1 день (без предупреждения)." },
    { n: "5.1", c: 5, t: "Игрок может быть занесен в черный список проекта (ЧСП) за особо серьезные нарушения, направленные против проекта, его администрации и игроков.", p: "бан навсегда." },
    { n: "5.2", c: 5, t: "Игрок может быть занесен в черный список общения (ЧСО) за особо серьезные нарушения правил общения, а также за многократные их нарушения.", p: "мут текстового и голосового чата навсегда." },
    { n: "5.3", c: 5, t: "На проекте действует прецедентная система: наказания могут выноситься даже при отсутствии конкретного пункта в правилах, после чего соответствующий пункт будет добавлен.", p: "" },
    { n: "5.4", c: 5, t: "Возврат средств за приобретенные игровые ценности на проекте возможен только на баланс сайта. Возврат средств за привилегию «премиум» не предусмотрен, если вы заходили на сервер после приобретения. Возврат средств за «админ» и «админ+» возможен только в течение 30 дней с момента приобретения в случае, если отсутствуют нарушения со стороны администратора. Возвращается только 70% от суммы покупки.", p: "" },
    { n: "5.5", c: 5, t: "При повторных, длительных, множественных нарушениях наказания могут выдаваться без предупреждения, а сроки быть значительно увеличены.", p: "" },
    { n: "5.6", c: 5, t: "Слив любой информации об игроке без его разрешения.", p: "бан от 1 дня до ЧСП." },
    { n: "5.7", c: 5, t: "Оскорбительные комментарии в профиле Steam, неадекватное общение в Discord, Telegram, чате сайта и так далее тоже может быть наказуемо.", p: "по решению старшей администрации в зависимости от контекста и тяжести нарушения." },
    { n: "6.1", c: 6, t: "У администратора обязательно должен быть микрофон на проверке. Администратор обязан иметь привязанный Discord к игровому профилю на сайте, а также иметь соответствующую роль в Discord сервере Fear. За нарушение правил проекта администратор получает не только наказание, без предупреждения, которое предусмотрено пунктом правил, но и выговор.", p: "" },
    { n: "6.2", c: 6, t: "За нарушение установленных правил к администратору могут применяться меры в виде выговора. Накопление трех выговоров влечет за собой заморозку прав. Разморозка функций стоит 300 рублей и оплачивается с баланса сайта. При повторных нарушениях цена разморозки удваивается. Старшая администрация вправе полностью лишить администратора прав при систематических либо крайне грубых нарушениях.", p: "" },
    { n: "6.3", c: 6, t: "Старшая администрация может выдавать / изменять / снимать наказания и выговоры по своему усмотрению, отклоняясь от заданных правил, вплоть до полного ограничения доступа к серверу, если это необходимо для поддержания порядка.", p: "" },
    { n: "6.4", c: 6, t: "Наказание в виде мута может быть выдано только в том чате, где произошло нарушение. Если нарушение повторяется в другом чате, администратор вправе выдать наказание без предупреждения.", p: "" },
    { n: "6.5", c: 6, t: "Администратор / модератор может быть занесен в ЧСА за серьезные нарушения правил сервера и правил для администрации.", p: "" },
    { n: "6.6", c: 6, t: "Запрещается использовать функции админ-панели для троллинга обычных игроков, если они против. Ваши действия не должны серьезно мешать игрокам на сервере и влиять на исход раунда. Использование функций против читеров разрешено, но только если вы уверены, что игрок - читер. Троллинг не должен быть длительным и создавать помехи другим игрокам. После троллинга читер должен быть заблокирован.", p: "" },
    { n: "6.7", c: 6, t: "Нельзя, играя на сервере, оставаться бездействующим в случае нарушений. Администратор обязан обеспечивать порядок и комфорт для игроков, слушать и модерировать чат сервера, проверять подозрительных игроков, банить читеров.", p: "" },
    { n: "6.8", c: 6, t: "Администратор должен уважительно и адекватно общаться с игроками и коллегами, а также выполнять указания вышестоящих по должности.", p: "" },
    { n: "6.9", c: 6, t: "Администратор обязан иметь доказательства на каждое наказание, выданное им в течение 3 дней. При вызове на проверку администратор должен иметь запись проверки, на которой обязательно должен быть слышен голос администратора. Если у администратора запросили доказательства, то он обязан их предоставить в течение 24 часов с момента запроса.", p: "" },
    { n: "6.10", c: 6, t: "Администратор обязан выдавать наказания строго по правилам проекта, указывая точную и конкретную причину. Выдача наказания без предупреждения за правило, которое предусматривает такое запрещена, за исключением случаев предусмотренных пунктом правил 5.5. Предупреждение считается выданным только через админ панель.", p: "" },
    { n: "6.11", c: 6, t: "Вы не имеете права вмешиваться в вопросы, выходящие за рамки вашей компетенции.", p: "" },
    { n: "6.12", c: 6, t: "Запрещено раскрывать информацию из закрытых чатов / каналов тем, у кого к ним нет доступа, также запрещено раскрывать личную информацию членов администрации сервера (имя, место проживания, возраст и т.д.).", p: "" },
    { n: "6.13", c: 6, t: "У администратора должен быть адекватный ник / профиль / описание / аватарка.", p: "" },
    { n: "6.14", c: 6, t: "Администратору разрешено передавать свой аккаунт другому игроку или администратору только с разрешения Главного администратора или Куратора.", p: "" },
    { n: "7.1", c: 7, t: "Отказ выполнять требования администратора на проверке, если эти требования не противоречат другим правилам проекта.", p: "бан на 60 дней." },
    { n: "7.2", c: 7, t: "В случае оскорбления проверяющего, некорректного / неуважительного общения с администратором, неадекватного поведения, паясничества в грубой форме - проверка заканчивается.", p: "бан на 60 дней." },
    { n: "7.3", c: 7, t: "Запрещается чистить ПК перед проверкой любыми способами, использование любых программ, скриптов, батников или методов, мешающих проверке, в том числе сбои, эмуляции, прерывание соединения, использование виртуальных машин, технологии Remote Play, отключение ключевых служб windows и тд.", p: "Бан на 60 дней." },
    { n: "7.4", c: 7, t: "Запрещены файлы, пародирующие настоящие читы (папки по типу \"тут точно читы\", файлы с идентичными настоящим читам названиями)", p: "Бан на 14 дней." },
    { n: "7.5", c: 7, t: "В случае оскорбительного и неуважительного отношения к проверяемому со стороны администратора вы имеете право выйти из проверки и написать жалобу на того, кто вас проверял с предоставлением всех доказательств, в случае если вы окажетесь правы, по решению старшей администрации, вас проверит другой администратор; если окажется прав администратор, к вам применяется пункт правил 1.3.", p: "" },
    { n: "7.6", c: 7, t: "Проверка должна проходить строго 1 на 1 (администратор и подозреваемый) в специально отведенном канале на Discord сервере Fear; наличие посторонних на проверке строго запрещено, за исключением наборной модерации. Кто-либо еще на проверке может присутствовать только с разрешения старшей администрации.", p: "" },
    { n: "7.7", c: 7, t: "При вызове на проверку администратор обязан сразу же зайти в наблюдатели и смотреть / слушать, что пишет или говорит игрок. Если администратор находится в режиме !hide, он должен из него выйти.", p: "" },
    { n: "7.8", c: 7, t: "Если игрок отказывается от стандартной проверки через официальный Fear чекер, администратор имеет право потребовать установку программ из списка разрешенных руководством проекта по ссылкам из официального Discord сервера Fear. В случае отказа игрок получает бан по пункту правил 1.3.", p: "" },
    { n: "7.9", c: 7, t: "Во время проверки категорически запрещено: требовать от игроков открывать PowerShell, CMD, браузерную консоль; требовать предоставить доступ к личным перепискам; требовать показывать историю браузера, личные файлы; принуждать скачивать файлы / переходить по подозрительным ссылкам; использовать программы, дающие удаленный доступ к ПК. За исключением людей с ролью AnyDesk Access.", p: "" },
    { n: "7.10", c: 7, t: "Проверки проводятся только на ОС Windows; в случае наличия у проверяемого другой ОС он получает блокировку. Блокировку можно обжаловать при установке Windows после подачи тикета в Discord сервере Fear.", p: "бан до смены ОС." }
  ];

  let rulesSearchQuery = "";
  let rulesSearchEl = null;
  let rulesResultsEl = null;

  function getActiveCategory() {
    const active = document.querySelector(".rules-item-active");
    if (!active) return 1;
    const items = Array.from(document.querySelectorAll(".rules-item"));
    const idx = items.indexOf(active);
    return idx >= 0 ? idx + 1 : 1;
  }

  function switchCategory(catIdx) {
    const items = document.querySelectorAll(".rules-item");
    if (items[catIdx - 1]) items[catIdx - 1].click();
  }

  function findAllMatches(tokens, numbers) {
    if (!tokens.length && !numbers.length) return [];
    const matches = [];
    if (numbers.length) {
      RULES_DB.forEach((rule) => {
        if (numbers.indexOf(rule.n) !== -1 && matches.indexOf(rule) === -1) matches.push(rule);
      });
    }
    if (tokens.length) {
      RULES_DB.forEach((rule) => {
        if (matches.indexOf(rule) !== -1) return;
        const text = rootify(ruleNorm(rule.t + " " + rule.p));
        const words = text.split(/\s+/);
        const ok = tokens.every((tok) => {
          if (text.indexOf(tok) !== -1) return true;
          if (synMatch(tok, text)) return true;
          return words.some((w) => wordFuzzyMatch(tok, w));
        });
        if (ok) matches.push(rule);
      });
    }
    return matches;
  }

  function buildResultsContainer(matches) {
    const container = document.createElement("div");
    container.className = "rules-right fear-cz-rules-results";
    let lastCat = 0;
    matches.forEach((rule) => {
      if (rule.c !== lastCat) {
        lastCat = rule.c;
        const header = document.createElement("div");
        header.className = "fear-cz-rules-cat";
        header.textContent = CATEGORY_NAMES[rule.c] || ("Раздел " + rule.c);
        container.appendChild(header);
      }
      const block = document.createElement("div");
      block.className = "rules-block";
      const textDiv = document.createElement("div");
      textDiv.className = "rules-text";
      const num = document.createElement("p");
      num.className = "rules-num";
      num.textContent = rule.n;
      const p = document.createElement("p");
      p.className = "rules-p";
      p.textContent = rule.t;
      textDiv.appendChild(num);
      textDiv.appendChild(p);
      block.appendChild(textDiv);
      if (rule.p) {
        const punish = document.createElement("div");
        punish.className = "rules-punish";
        const punishText = document.createElement("p");
        punishText.className = "rules-punish-text";
        punishText.textContent = "Наказание: " + rule.p;
        punish.appendChild(punishText);
        block.appendChild(punish);
      }
      container.appendChild(block);
    });
    return container;
  }

  function buildRulesSearchBox() {
    const wrap = document.createElement("div");
    wrap.className = "fear-cz-rules-search";
    const input = document.createElement("input");
    input.type = "text";
    input.value = rulesSearchQuery;
    input.placeholder = "Поиск по правилам и пунктам (например: «лив при прове» или «3.2»)";
    input.setAttribute("aria-label", "Поиск по правилам");
    const counter = document.createElement("div");
    counter.className = "fear-cz-rules-counter";
    input.addEventListener("input", () => {
      rulesSearchQuery = input.value;
      applyRulesFilter(rulesSearchQuery);
    });
    wrap.appendChild(input);
    wrap.appendChild(counter);
    rulesSearchEl = wrap;
    return wrap;
  }

  function applyRulesFilter(query) {
    const counter = rulesSearchEl && rulesSearchEl.querySelector(".fear-cz-rules-counter");
    const rulesContent = document.querySelector(".rules-content");
    if (!rulesContent) return;

    const reactRight = Array.from(rulesContent.children).find((el) => el.classList && el.classList.contains("rules-right") && !el.classList.contains("fear-cz-rules-results"));
    const trimmed = query.trim();

    if (!trimmed) {
      if (rulesResultsEl) {
        rulesResultsEl.remove();
        rulesResultsEl = null;
      }
      if (reactRight) {
        reactRight.style.display = "";
        reactRight.querySelectorAll(".rules-block").forEach((b) => { b.style.display = ""; });
      }
      if (counter) counter.textContent = "";
      return;
    }

    const tokens = ruleTokens(trimmed);
    const numbers = extractRuleNumbers(trimmed);
    const matches = findAllMatches(tokens, numbers);

    if (reactRight) reactRight.style.display = "none";
    if (rulesResultsEl && rulesResultsEl.parentNode !== rulesContent) rulesResultsEl = null;
    if (!rulesResultsEl || !rulesResultsEl.isConnected) {
      rulesResultsEl = null;
      rulesResultsEl = buildResultsContainer(matches);
      rulesContent.appendChild(rulesResultsEl);
    } else {
      const fresh = buildResultsContainer(matches);
      rulesResultsEl.replaceWith(fresh);
      rulesResultsEl = fresh;
    }

    if (counter) {
      counter.textContent = matches.length === 0 ? "Ничего не найдено" : "Найдено по всем разделам: " + matches.length;
    }
  }

  function ensureRulesSearch() {
    const isRules = location.pathname.indexOf("/rules") === 0;
    if (!isRules) {
      if (rulesSearchEl) {
        rulesSearchEl.remove();
        rulesSearchEl = null;
      }
      return;
    }
    const container = document.querySelector(".rules-content");
    if (!container) return;
    if (!rulesSearchEl || !rulesSearchEl.isConnected) {
      container.parentNode.insertBefore(buildRulesSearchBox(), container);
    }
    applyRulesFilter(rulesSearchQuery);
  }

  // ---------- PRIVILEGE CROWN ----------

  const CROWN_ROLES = [
    { match: "системный админ", color: "#5200ff", label: "Системный админ" },
    { match: "сис. админ", color: "#5200ff", label: "Системный админ" },
    { match: "сис админ", color: "#5200ff", label: "Системный админ" },
    { match: "ст. администратор", color: "#22c7aa", label: "Ст. Администратор" },
    { match: "ст. админ", color: "#22c7aa", label: "Ст. Администратор" },
    { match: "ст админ", color: "#22c7aa", label: "Ст. Администратор" },
    { match: "гл. администратор", color: "#f95dff", label: "Гл. Администратор" },
    { match: "гл. админ", color: "#f95dff", label: "Гл. Администратор" },
    { match: "гл админ", color: "#f95dff", label: "Гл. Администратор" },
    { match: "ст. модератор", color: "#8c56f0", label: "Ст. Модератор" },
    { match: "ст. модер", color: "#8c56f0", label: "Ст. Модератор" },
    { match: "ст модер", color: "#8c56f0", label: "Ст. Модератор" },
    { match: "мл. модератор", color: "#e2bb6d", label: "Мл. Модератор" },
    { match: "мл. модер", color: "#e2bb6d", label: "Мл. Модератор" },
    { match: "мл модер", color: "#e2bb6d", label: "Мл. Модератор" },
    { match: "медиа", color: "#b363ff", label: "Медиа" },
    { match: "media", color: "#b363ff", label: "Медиа" },
    { match: "модератор", color: "#e75288", label: "Модератор" },
    { match: "стафф", color: "#F36959", label: "Стафф" },
    { match: "staff", color: "#F36959", label: "Стафф" },
    { match: "админ+", color: "#ffb000", label: "Админ+" },
    { match: "админ", color: "#ec760e", label: "Админ" }
  ];

  const CORNFLOWER_STEAMIDS = ["76561199741080676", "76561197741080676"];
  const HEART_STEAMIDS = ["76561199132694560"];
  const HEART_COLOR = "#ff69b4";
  const PIG_STEAMIDS = ["76561198751213959"];
  const DIAMOND_STEAMIDS = ["76561199682187148", "76561199559786627"];
  const GOAT_STEAMIDS = ["76561199886218120"];
  const CPP_STEAMIDS = ["76561198779353358"];

  // ---------- SHIELD HELPER BUTTON ----------


  const SHIELD_SVG = '<svg width="18" height="20" viewBox="0 0 24 24" fill="white" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/></svg>';
  const SHIELD_LINKS = [
    { name: "Fear Search", url: "https://fearsearch.pl/" },
    { name: "Fear Helper", url: "https://fearhelper.online/" }
  ];

  let shieldPopupOpen = false;
  let shieldStateTimer = null;

  function ensureShieldButton() {
    let wrap = document.querySelector(".fear-cz-shield");
    if (!wrap || !wrap.isConnected) {
      wrap = document.createElement("div");
      wrap.className = "fear-cz-shield";

      const label = document.createElement("div");
      label.className = "fear-cz-shield-label";
      label.textContent = "Сайты помощники";
      label.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleShieldPopup();
      });

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fear-cz-shield-btn";
      btn.setAttribute("aria-label", "Сайты помощники");
      btn.innerHTML = SHIELD_SVG;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleShieldPopup();
      });

      const popup = document.createElement("div");
      popup.className = "fear-cz-shield-popup";
      SHIELD_LINKS.forEach((l) => {
        const a = document.createElement("a");
        a.className = "fear-cz-shield-link";
        a.href = l.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.innerHTML = "<span>" + l.name + "</span><span class=\"arrow\">&#8599;</span>";
        a.addEventListener("click", (e) => e.stopPropagation());
        popup.appendChild(a);
      });

      wrap.appendChild(popup);
      wrap.appendChild(label);
      wrap.appendChild(btn);
      document.body.appendChild(wrap);

      syncShieldPosition();
      startShieldStateTracking();
    }
    syncShieldPosition();
  }

  function syncShieldPosition() {
    const wrap = document.querySelector(".fear-cz-shield");
    if (!wrap) return;
    let bottom = 16;
    const footer = document.querySelector(".footer");
    const a = window.innerHeight;
    if (footer) {
      bottom = Math.max(16, a - footer.getBoundingClientRect().top + 12);
      bottom = Math.min(bottom, a - 56);
    }
    wrap.style.bottom = bottom + 56 + "px";
  }


  function startShieldStateTracking() {
    if (shieldStateTimer) return;
    shieldStateTimer = setInterval(syncShieldState, 400);
    window.addEventListener("resize", syncShieldPosition);
    syncShieldState();
  }

  function syncShieldState() {
    const wrap = document.querySelector(".fear-cz-shield");
    if (!wrap) return;
    const container = document.querySelector(".chat-container");
    const fluid = document.querySelector(".chat-fluid");
    const overlay = document.querySelector(".fear-cz-overlay");
    let open = false;
    if (overlay) open = true;
    if (!open && container) {
      const disp = container.style.display;
      if (disp === "flex" || disp === "block") open = true;
    }
    if (!open && fluid) {
      const mw = fluid.style.minWidth;
      const op = fluid.style.opacity;
      if ((mw && mw !== "0px" && mw !== "0") || op === "1") open = true;
    }
    wrap.classList.toggle("fear-cz-shield--hidden", open);
    if (open && shieldPopupOpen) {
      shieldPopupOpen = false;
      const popup = document.querySelector(".fear-cz-shield-popup");
      if (popup) popup.classList.remove("open");
    }
  }


  function toggleShieldPopup() {
    const popup = document.querySelector(".fear-cz-shield-popup");
    if (!popup) return;
    shieldPopupOpen = !shieldPopupOpen;
    popup.classList.toggle("open", shieldPopupOpen);
  }

  function setupShieldOutsideClose() {
    document.addEventListener("click", (e) => {
      if (shieldPopupOpen) {
        const wrap = document.querySelector(".fear-cz-shield");
        if (wrap && !wrap.contains(e.target)) {
          shieldPopupOpen = false;
          const popup = document.querySelector(".fear-cz-shield-popup");
          if (popup) popup.classList.remove("open");
        }
      }
    });
  }

  function ensureCrown() {
    const isProfile = location.pathname.indexOf("/profile/") === 0;
    const existing = document.querySelector(".fear-cz-crown");
    const existingHeart = document.querySelector(".fear-cz-heart");
    const existingPig = document.querySelector(".fear-cz-pig");
    const existingDiamond = document.querySelector(".fear-cz-diamond");
    const existingGoat = document.querySelector(".fear-cz-goat");
    const existingCpp = document.querySelector(".fear-cz-cpp");
    const existingCornflower = document.querySelector(".fear-cz-cornflower");
    if (!isProfile) {
      if (existing) existing.remove();
      if (existingHeart) existingHeart.remove();
      if (existingPig) existingPig.remove();
      if (existingDiamond) existingDiamond.remove();
      if (existingGoat) existingGoat.remove();
      if (existingCpp) existingCpp.remove();
      if (existingCornflower) existingCornflower.remove();
      return;
    }
    const badges = document.querySelector(".profile-badges");
    const nameEl = document.querySelector(".profile-name");
    if (!badges || !nameEl) return;

    const steamid = currentSteamid();
    const isCornflower = (steamid && CORNFLOWER_STEAMIDS.indexOf(steamid) !== -1) ||
                         (nameEl && nameEl.textContent.trim().toUpperCase().indexOf("246MDV") !== -1) ||
                         location.pathname.indexOf("76561199741080676") !== -1 ||
                         location.pathname.indexOf("76561197741080676") !== -1;
    if (isCornflower) {
      if (existing) existing.remove();
      if (existingHeart) existingHeart.remove();
      if (existingPig) existingPig.remove();
      if (existingDiamond) existingDiamond.remove();
      if (existingGoat) existingGoat.remove();
      if (existingCpp) existingCpp.remove();
      let cornflower = existingCornflower;
      if (!cornflower || !cornflower.isConnected) {
        cornflower = document.createElement("span");
        cornflower.className = "fear-cz-cornflower";
        badges.insertBefore(cornflower, badges.firstChild);
      }
      return;
    }
    if (existingCornflower) existingCornflower.remove();
    if (steamid && GOAT_STEAMIDS.indexOf(steamid) !== -1) {
      if (existing) existing.remove();
      if (existingHeart) existingHeart.remove();
      if (existingPig) existingPig.remove();
      if (existingDiamond) existingDiamond.remove();
      if (existingCpp) existingCpp.remove();
      let goat = existingGoat;
      if (!goat || !goat.isConnected) {
        goat = document.createElement("span");
        goat.className = "fear-cz-goat";
        badges.insertBefore(goat, badges.firstChild);
      }
      return;
    }
    if (existingGoat) existingGoat.remove();
    if (steamid && PIG_STEAMIDS.indexOf(steamid) !== -1) {
      if (existing) existing.remove();
      if (existingHeart) existingHeart.remove();
      if (existingDiamond) existingDiamond.remove();
      if (existingCpp) existingCpp.remove();
      let pig = existingPig;
      if (!pig || !pig.isConnected) {
        pig = document.createElement("span");
        pig.className = "fear-cz-pig";
        badges.insertBefore(pig, badges.firstChild);
      }
      return;
    }
    if (existingPig) existingPig.remove();
    if (steamid && DIAMOND_STEAMIDS.indexOf(steamid) !== -1) {
      if (existing) existing.remove();
      if (existingHeart) existingHeart.remove();
      if (existingCpp) existingCpp.remove();
      let diamond = existingDiamond;
      if (!diamond || !diamond.isConnected) {
        diamond = document.createElement("span");
        diamond.className = "fear-cz-diamond";
        badges.insertBefore(diamond, badges.firstChild);
      }
      return;
    }
    if (existingDiamond) existingDiamond.remove();
    if (steamid && CPP_STEAMIDS.indexOf(steamid) !== -1) {
      if (existing) existing.remove();
      if (existingHeart) existingHeart.remove();
      if (existingPig) existingPig.remove();
      if (existingGoat) existingGoat.remove();
      let cpp = existingCpp;
      if (!cpp || !cpp.isConnected) {
        cpp = document.createElement("span");
        cpp.className = "fear-cz-cpp";
        badges.insertBefore(cpp, badges.firstChild);
      }
      return;
    }
    if (existingCpp) existingCpp.remove();
    if (steamid && HEART_STEAMIDS.indexOf(steamid) !== -1) {
      if (existing) existing.remove();
      let heart = existingHeart;
      if (!heart || !heart.isConnected) {
        heart = document.createElement("span");
        heart.className = "fear-cz-heart";
        badges.insertBefore(heart, badges.firstChild);
      }
      if (heart.style.background !== HEART_COLOR) {
        heart.style.background = HEART_COLOR;
      }
      return;
    }
    if (existingHeart) existingHeart.remove();

    let roleColor = null;
    let roleLabel = null;
    let roleBadgeEl = null;
    const badgeEls = badges.querySelectorAll(".badge, [class*='badge'], span, div");
    for (let b = 0; b < badgeEls.length; b++) {
      const candidate = badgeEls[b];
      if (candidate.closest(".fear-cz-punish, .fear-cz-crown, .fear-cz-heart, .fear-cz-pig, .fear-cz-diamond, .fear-cz-goat, .fear-cz-cpp, .fear-cz-cornflower")) continue;
      const txt = (candidate.textContent || "").toLowerCase();
      if (!txt) continue;
      for (let i = 0; i < CROWN_ROLES.length; i++) {
        if (txt.indexOf(CROWN_ROLES[i].match) !== -1) {
          roleColor = CROWN_ROLES[i].color;
          roleLabel = CROWN_ROLES[i].label;
          roleBadgeEl = candidate;
          break;
        }
      }
      if (roleColor) break;
    }

    if (!roleColor || !roleBadgeEl) {
      if (existing) existing.remove();
      return;
    }

    let crown = existing;
    if (!crown || !crown.isConnected) {
      crown = document.createElement("span");
      crown.className = "fear-cz-crown";
      roleBadgeEl.parentNode.insertBefore(crown, roleBadgeEl);
    }
    if (crown.style.background !== roleColor) {
      crown.style.background = roleColor;
    }
  }

  // Скрываем вариант «Выдано предупреждение» при закрытии репорта.
  // Сама кнопка остаётся в DOM (display:none), чтобы не сбивать индексы React.
  function hideWarningVerdictOption() {
    const hide = !settings || !settings.features || settings.features.hideWarning !== false;
    if (!hide) {
      document.querySelectorAll('[data-fs-hidden="warning-verdict"]').forEach((el) => {
        el.style.removeProperty("display");
        el.removeAttribute("data-fs-hidden");
      });
      return;
    }
    if (!/^\/admin\/report\/[^/]+/i.test(location.pathname || "")) return;
    document.querySelectorAll(".ticket-info-result-button").forEach((btn) => {
      const text = (btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (!/предупрежд/.test(text)) return;
      btn.style.setProperty("display", "none", "important");
      btn.setAttribute("data-fs-hidden", "warning-verdict");
      btn.setAttribute("aria-hidden", "true");
    });
  }

  function ensureFeatures() {
    ensureRulesSearch();
    ensureCrown();
    ensureShieldButton();
    ensurePunishBadge();
    hideProfileActionButtons();
    ensureProfileButtons();
    hideWarningVerdictOption();
  }

  window.openHistoryPanel = openHistoryPanel;
  window.openAdminIssueHistory = openAdminIssueHistory;

  // ---------- INIT ----------

  function init() {
    if (!document.head) return;
    chrome.storage.sync.get(SETTINGS_KEY, (data) => {
      settings = normalizeSettings(data && data[SETTINGS_KEY]);
      chrome.storage.local.get("fearBgImage", (localData) => {
        localBgImage = localData && localData.fearBgImage ? localData.fearBgImage : "";
        applyTheme();
        hideWarningVerdictOption();
      });
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync" && changes[SETTINGS_KEY]) {
        settings = normalizeSettings(changes[SETTINGS_KEY].newValue);
        applyTheme();
        hideWarningVerdictOption();
      }
      if (area === "local" && changes.fearBgImage) {
        localBgImage = changes.fearBgImage.newValue || "";
        applyTheme();
      }
    });

    let timer = null;
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(ensureFeatures, 250);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    ensureFeatures();
    setupShieldOutsideClose();
    setupDiscordCopy();
    setupGlobalDownloadInterceptor();
  }

  // ---------- DISCORD USERNAME COPY ----------

  function setupDiscordCopy() {
    document.addEventListener("click", async (e) => {
      const btn = e.target.closest(".profile-iconbtn, button, a");
      if (!btn) return;

      const title = btn.getAttribute("title") || btn.getAttribute("data-tooltip") || btn.getAttribute("aria-label") || "";
      const isDiscord = title.toLowerCase().includes("discord") ||
        Boolean(btn.querySelector("svg path[d*='107.7'], svg path[d*='discord' i], [class*='discord' i]")) ||
        (btn.className && String(btn.className).toLowerCase().includes("discord"));
      if (!isDiscord) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      let username = null;
      const match = title.match(/Discord:\s*([^-\n\r]+?)(?:\s*-\s*нажмите|$)/i);
      if (match && match[1]) {
        const candidate = match[1].trim();
        if (!/^\d{16,22}$/.test(candidate)) {
          username = candidate;
        }
      }

      if (!username) {
        const steamid = currentSteamid();
        if (steamid) {
          try {
            const resp = await fetch("https://fearproject.ru/api/profile/" + steamid, { credentials: "include" });
            if (resp && resp.ok) {
              const data = await resp.json();
              let dVal = null;
              if (data && data.discord) {
                if (typeof data.discord === "string") dVal = data.discord;
                else if (typeof data.discord === "object") {
                  dVal = data.discord.username || data.discord.nickname || data.discord.global_name || data.discord.tag || data.discord.name;
                }
              }
              if (!dVal && data && data.discord_username) dVal = data.discord_username;
              if (!dVal && data && data.discord_tag) dVal = data.discord_tag;
              if (!dVal && data && data.user && data.user.discord) {
                if (typeof data.user.discord === "string") dVal = data.user.discord;
                else if (typeof data.user.discord === "object") dVal = data.user.discord.username || data.user.discord.nickname;
              }
              if (dVal && !/^\d{16,22}$/.test(String(dVal).trim())) {
                username = String(dVal).trim();
              }
            }
          } catch (err) {}
        }
      }

      if (username) {
        navigator.clipboard.writeText(username).then(() => {
          if (window.FearCZ && window.FearCZ.showToast) {
            window.FearCZ.showToast("Discord username скопирован: " + username, "success");
          }
        }).catch(() => {
          if (window.FearCZ && window.FearCZ.showToast) {
            window.FearCZ.showToast("Не удалось скопировать", "error");
          }
        });
      } else {
        if (window.FearCZ && window.FearCZ.showToast) {
          window.FearCZ.showToast("Discord username не найден в профиле", "error");
        }
      }
    }, true);
  }

  // ---------- GLOBAL TICKET CHAT DOWNLOAD INTERCEPTOR ----------

  function setupGlobalDownloadInterceptor() {
    function fixDownloadAnchor(a) {
      if (!a) return;
      const dl = a.getAttribute("download") || a.download || "";
      if (dl && (dl.indexOf("_chat.txt") !== -1 || dl.indexOf("ticket_") !== -1)) {
        const now = new Date();
        const pad = (n) => (n < 10 ? "0" : "") + n;
        const downloadDate = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear();

        let intruderName = "";
        const nameEl = document.querySelector(".ticket-info-intruder, .fp-user-name, [data-intruder-name]");
        if (nameEl) intruderName = nameEl.textContent.trim();

        if (!intruderName) {
          const allElements = document.querySelectorAll("div, p, span, h1, h2, h3, h4, b, strong");
          for (const el of allElements) {
            if (el.children.length === 0 && el.textContent.trim().toUpperCase() === "НАРУШИТЕЛЬ") {
              const parent = el.closest(".user-card, .ticket-user, .user-block") || el.parentElement?.parentElement;
              if (parent) {
                const texts = Array.from(parent.querySelectorAll("p, span, div, a, h3, h4, b"))
                  .map((t) => t.textContent.trim())
                  .filter((t) => t && t.toUpperCase() !== "НАРУШИТЕЛЬ" && !t.startsWith("7656") && t !== "Профиль Fear" && t !== "Профиль Steam" && t.length < 50);
                if (texts.length > 0) {
                  intruderName = texts[0];
                  break;
                }
              }
            }
          }
        }

        if (intruderName) {
          const safeIntruder = intruderName.replace(/[\\/:*?"<>|]/g, "").trim() || "Игрок";
          const newName = safeIntruder + "_" + downloadDate + ".txt";
          a.setAttribute("download", newName);
          a.download = newName;
        }
      }
    }

    const origAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      try {
        fixDownloadAnchor(this);
      } catch (e) {
        console.warn("[Fear Studio] Download intercept error:", e);
      }
      return origAnchorClick.apply(this, arguments);
    };

    document.addEventListener(
      "click",
      function (e) {
        const a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
        if (a) {
          try {
            fixDownloadAnchor(a);
          } catch (err) {}
        }
      },
      true
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
