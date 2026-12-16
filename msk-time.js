(() => {
  if (window.__FEAR_MSK_TIME__) return;
  window.__FEAR_MSK_TIME__ = true;

  const TZ = "Europe/Moscow";

  const withTZ = (options) => {
    if (!options || typeof options !== "object") return { timeZone: TZ };
    if (options.timeZone) return options;
    return Object.assign({}, options, { timeZone: TZ });
  };

  const DP = Date.prototype;
  ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"].forEach((name) => {
    const orig = DP[name];
    if (typeof orig !== "function") return;
    const patched = function (locales, options) {
      try {
        return orig.call(this, locales, withTZ(options));
      } catch (_) {
        return orig.call(this, locales, options);
      }
    };
    try {
      Object.defineProperty(DP, name, {
        value: patched,
        writable: true,
        configurable: true,
      });
    } catch (_) {
      DP[name] = patched;
    }
  });

  try {
    const OrigDTF = Intl.DateTimeFormat;
    const patched = function (locales, options) {
      return new OrigDTF(locales, withTZ(options));
    };
    patched.prototype = OrigDTF.prototype;
    Object.defineProperty(patched, "supportedLocalesOf", {
      value: OrigDTF.supportedLocalesOf,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(Intl, "DateTimeFormat", {
      value: patched,
      writable: true,
      configurable: true,
    });
  } catch (_) {}
})();
