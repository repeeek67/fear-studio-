// ============================================================
// Fear Studio — общий каталог тем
// Используется popup-ом и внутристраничным редактором тем (site-theme.js).
// ============================================================
(function (root) {
  "use strict";

  // Порядок ключей важен: первые 8 — совместимость со старыми пресетами.
  const THEMES = {
    default: {
      name: "Оригинал FEAR",
      hint: "Фирменные цвета сайта",
      mood: "dark",
      colors: { bg: "#0F0E19", surface: "#1B1A25", surface2: "#28263C", accent: "#4D70EF", text: "#ffffff", text2: "#A5ACC7" }
    },
    glass: {
      name: "Liquid Glass",
      hint: "Стекло и холодное свечение",
      mood: "dark",
      glass: true,
      colors: { bg: "#0B0E17", surface: "#1A2136", surface2: "#263152", accent: "#6FC9FF", text: "#EAF3FF", text2: "#9DB1D4" }
    },
    aurora: {
      name: "Аврора",
      hint: "Северное сияние",
      mood: "dark",
      colors: { bg: "#061119", surface: "#0C1C29", surface2: "#143247", accent: "#3CE0C2", text: "#ECFFFA", text2: "#7FB5AE" }
    },
    sakura: {
      name: "Сакура",
      hint: "Тёплый розовый неон",
      mood: "dark",
      colors: { bg: "#160A12", surface: "#24101D", surface2: "#361A2C", accent: "#FF6FAE", text: "#FFF0F7", text2: "#C79AB3" }
    },
    ember: {
      name: "Пламя",
      hint: "Раскалённый янтарь",
      mood: "dark",
      colors: { bg: "#150B08", surface: "#23130E", surface2: "#35201A", accent: "#FF8A4C", text: "#FFF1E8", text2: "#B8907E" }
    },
    cobalt: {
      name: "Кобальт",
      hint: "Глубокий электрик",
      mood: "dark",
      colors: { bg: "#060B1F", surface: "#0D1633", surface2: "#172451", accent: "#4D8DFF", text: "#EAF1FF", text2: "#8597C4" }
    },
    purple: {
      name: "Аметист",
      hint: "Мягкий фиолет",
      mood: "dark",
      colors: { bg: "#0E0918", surface: "#1A1029", surface2: "#2A1C42", accent: "#A07BFF", text: "#F0EAFB", text2: "#9785B5" }
    },
    sunset: {
      name: "Сумерки",
      hint: "Персик и лиловый",
      mood: "dark",
      colors: { bg: "#140D1C", surface: "#21142C", surface2: "#33203F", accent: "#FF9E5E", text: "#FFF3EA", text2: "#B79BB5" }
    },
    cyber: {
      name: "Кибер",
      hint: "Маджента на ультрамарине",
      mood: "dark",
      colors: { bg: "#05070F", surface: "#0B1020", surface2: "#141C3A", accent: "#FF3EA5", text: "#F2F5FF", text2: "#8E97C7" }
    },
    frost: {
      name: "Иней",
      hint: "Ледяной голубой",
      mood: "dark",
      colors: { bg: "#0A1118", surface: "#111C27", surface2: "#1A2B3A", accent: "#7CC7FF", text: "#F0F8FF", text2: "#8FA8BD" }
    },
    noir: {
      name: "Нуар",
      hint: "Чёрный и золото",
      mood: "dark",
      colors: { bg: "#0A0A0B", surface: "#151517", surface2: "#222226", accent: "#E8C468", text: "#F5F1E8", text2: "#9B9587" }
    },
    toxic: {
      name: "Токсин",
      hint: "Кислотный лайм",
      mood: "dark",
      colors: { bg: "#0A1005", surface: "#131C0A", surface2: "#1E2C10", accent: "#B6FF3D", text: "#F2FFE3", text2: "#93A87B" }
    },
    darkblue: {
      name: "Глубина",
      hint: "Тёмно-синий океан",
      mood: "dark",
      colors: { bg: "#070B16", surface: "#0F1728", surface2: "#1B2740", accent: "#38BDF8", text: "#E6EDF7", text2: "#7E8CA3" }
    },
    amber: {
      name: "Янтарь",
      hint: "Тёплое золото",
      mood: "dark",
      colors: { bg: "#120F08", surface: "#1D180D", surface2: "#2C2416", accent: "#FFBD54", text: "#F7EFDF", text2: "#9A8F75" }
    },
    green: {
      name: "Хвоя",
      hint: "Хвойный зелёный",
      mood: "dark",
      colors: { bg: "#08120B", surface: "#102014", surface2: "#1B3321", accent: "#48E835", text: "#E4F5E5", text2: "#7FA684" }
    },
    red: {
      name: "Багрец",
      hint: "Насыщенный красный",
      mood: "dark",
      colors: { bg: "#140707", surface: "#22100E", surface2: "#361A16", accent: "#DD4242", text: "#FBE9E8", text2: "#A87F7C" }
    },
    monochrome: {
      name: "Графит",
      hint: "Строгий монохром",
      mood: "dark",
      colors: { bg: "#0B0B0E", surface: "#17171B", surface2: "#24242A", accent: "#B9B9C7", text: "#E3E3E8", text2: "#7E7E88" }
    },
    daylight: {
      name: "Дневная",
      hint: "Светлая тема",
      mood: "light",
      colors: { bg: "#F2F5FB", surface: "#FFFFFF", surface2: "#E7EDF7", accent: "#2F6BFF", text: "#101828", text2: "#5B6B84" }
    },

    // --- дополнительные тёмные темы ---
    nebula: {
      name: "Небула",
      hint: "Космический фиолет и звёздный свет",
      mood: "dark",
      colors: { bg: "#0A0718", surface: "#15102B", surface2: "#211A44", accent: "#8C7BFF", text: "#F1EEFF", text2: "#A79FD0" }
    },
    synthwave: {
      name: "Синтвейв",
      hint: "Ретро-неон 80-х",
      mood: "dark",
      colors: { bg: "#13061F", surface: "#20102F", surface2: "#33194A", accent: "#FF4FD8", text: "#FFF0FB", text2: "#B596C9" }
    },
    cherry: {
      name: "Вишня",
      hint: "Тёмная вишня и рубин",
      mood: "dark",
      colors: { bg: "#16070C", surface: "#240D15", surface2: "#381522", accent: "#FF4D6D", text: "#FFECF0", text2: "#C2929E" }
    },
    coffee: {
      name: "Кофе",
      hint: "Тёплый кофейный вечер",
      mood: "dark",
      colors: { bg: "#120D0A", surface: "#1E1611", surface2: "#2E231B", accent: "#D9A066", text: "#F7EEE4", text2: "#A9957F" }
    },
    ocean: {
      name: "Океан",
      hint: "Глубокая сине-бирюзовая вода",
      mood: "dark",
      colors: { bg: "#061823", surface: "#0C2635", surface2: "#12394E", accent: "#2ED3E6", text: "#E8FBFF", text2: "#84AEBB" }
    },
    matrix: {
      name: "Матрица",
      hint: "Зелёный код на чёрном",
      mood: "dark",
      colors: { bg: "#020604", surface: "#07110A", surface2: "#0D1F12", accent: "#35FF6A", text: "#DDFFE6", text2: "#6FAE7F" }
    },
    royal: {
      name: "Роял",
      hint: "Индиго и золото",
      mood: "dark",
      colors: { bg: "#0A091C", surface: "#14122F", surface2: "#201D47", accent: "#E8B94F", text: "#F7F2E4", text2: "#A79E86" }
    },
    emerald: {
      name: "Изумруд",
      hint: "Драгоценный тёмно-зелёный",
      mood: "dark",
      colors: { bg: "#04120E", surface: "#0A2019", surface2: "#103026", accent: "#2EE6A8", text: "#E6FBF3", text2: "#7BAE9C" }
    },

    // --- дополнительные светлые темы ---
    mint: {
      name: "Мята",
      hint: "Светлая освежающая мята",
      mood: "light",
      colors: { bg: "#EEFAF5", surface: "#FFFFFF", surface2: "#D9F3E9", accent: "#0FA391", text: "#0E2A24", text2: "#557A72" }
    },
    lavender: {
      name: "Лаванда",
      hint: "Светлый сиреневый",
      mood: "light",
      colors: { bg: "#F5F2FC", surface: "#FFFFFF", surface2: "#E9E1FA", accent: "#7C4DFF", text: "#221636", text2: "#6E6288" }
    },
    peach: {
      name: "Персик",
      hint: "Тёплый светло-персиковый",
      mood: "light",
      colors: { bg: "#FFF5EE", surface: "#FFFFFF", surface2: "#FFE3D2", accent: "#FF7A3D", text: "#3A1E12", text2: "#8A6A5C" }
    },
    paper: {
      name: "Бумага",
      hint: "Бежевая классика",
      mood: "light",
      colors: { bg: "#F7F3EA", surface: "#FFFDF8", surface2: "#EFE7D7", accent: "#A1622F", text: "#2B241A", text2: "#7C705E" }
    },
    nord: {
      name: "Норд",
      hint: "Холодный скандинавский свет",
      mood: "light",
      colors: { bg: "#EEF3F8", surface: "#FFFFFF", surface2: "#DCE6F0", accent: "#3B82C4", text: "#13202E", text2: "#5E7388" }
    },
    quartz: {
      name: "Розовый кварц",
      hint: "Мягкий светлый розовый",
      mood: "light",
      colors: { bg: "#FDF2F7", surface: "#FFFFFF", surface2: "#F9DCEA", accent: "#E0457B", text: "#351322", text2: "#875E70" }
    },

    // --- анимированные темы (живой фон) ---
    auroraflow: {
      name: "Аврора Live",
      hint: "Живое северное сияние",
      mood: "dark",
      animated: "aurora",
      colors: { bg: "#05121A", surface: "#0B1F2B", surface2: "#123445", accent: "#3CE0C2", text: "#ECFFFA", text2: "#7FB5AE" }
    },
    neontide: {
      name: "Неоновый прилив",
      hint: "Плавные неоновые волны",
      mood: "dark",
      animated: "neon",
      colors: { bg: "#080614", surface: "#12102A", surface2: "#1E1A42", accent: "#FF4FD8", text: "#F6F0FF", text2: "#B29BDA" }
    },
    starfall: {
      name: "Звёздный поток",
      hint: "Мерцающее звёздное небо",
      mood: "dark",
      animated: "stars",
      colors: { bg: "#070818", surface: "#10122B", surface2: "#1A1D45", accent: "#FFD36B", text: "#F5F2FF", text2: "#9FA4D4" }
    },
    lavalamp: {
      name: "Лавовая лампа",
      hint: "Тёплые плавающие блики",
      mood: "dark",
      animated: "lava",
      colors: { bg: "#140A08", surface: "#21110E", surface2: "#341B16", accent: "#FF7A3D", text: "#FFF1E8", text2: "#C09787" }
    },
    quantumgrid: {
      name: "Квантовая сетка",
      hint: "Движущаяся кибер-сетка",
      mood: "dark",
      animated: "grid",
      colors: { bg: "#04070D", surface: "#0A111D", surface2: "#101C30", accent: "#38BDF8", text: "#EAF4FF", text2: "#8CA3C2" }
    },
    pastelbreeze: {
      name: "Пастельный бриз",
      hint: "Светлые плавные волны",
      mood: "light",
      animated: "breeze",
      colors: { bg: "#F7F4FF", surface: "#FFFFFF", surface2: "#EDE7FF", accent: "#8B6CFF", text: "#1E1635", text2: "#6B6288" }
    },

    // --- ещё 10 тем ---
    obsidian: {
      name: "Обсидиан",
      hint: "Чёрный камень и фиолетовый неон",
      mood: "dark",
      colors: { bg: "#08070C", surface: "#121018", surface2: "#1E1A2B", accent: "#A78BFA", text: "#F4F1FF", text2: "#9B93B5" }
    },
    abyss: {
      name: "Бездна",
      hint: "Глубокая синева и маяки",
      mood: "dark",
      colors: { bg: "#050C14", surface: "#0B1724", surface2: "#12263A", accent: "#2DD4BF", text: "#E9F7FF", text2: "#7F9DB5" }
    },
    rosegold: {
      name: "Розовое золото",
      hint: "Тёмный металл и нежный розовый",
      mood: "dark",
      colors: { bg: "#140D11", surface: "#21151B", surface2: "#33202A", accent: "#F4A7B9", text: "#FFF1F5", text2: "#B994A0" }
    },
    retro: {
      name: "Ретро-закат",
      hint: "Тёплый оранжевый и бирюза",
      mood: "dark",
      colors: { bg: "#100C14", surface: "#1B1421", surface2: "#2A1F33", accent: "#FF9F43", text: "#FFF4E8", text2: "#B49CAC" }
    },
    ultraviolet: {
      name: "Ультрафиолет",
      hint: "Тёмный пурпур и электрик",
      mood: "dark",
      colors: { bg: "#0B0714", surface: "#160F26", surface2: "#24183B", accent: "#C084FC", text: "#F5F0FF", text2: "#A493C2" }
    },
    sky: {
      name: "Небо",
      hint: "Светлый голубой и облака",
      mood: "light",
      colors: { bg: "#F0F7FF", surface: "#FFFFFF", surface2: "#DFEEFF", accent: "#2F80ED", text: "#10233B", text2: "#5F7791" }
    },
    sage: {
      name: "Шалфей",
      hint: "Спокойный светло-зелёный",
      mood: "light",
      colors: { bg: "#F3F8F2", surface: "#FFFFFF", surface2: "#E1EFE0", accent: "#4F9D69", text: "#142418", text2: "#647C6B" }
    },
    lemon: {
      name: "Лимонный",
      hint: "Светлый крем и цитрус",
      mood: "light",
      colors: { bg: "#FFFDF0", surface: "#FFFFFF", surface2: "#FFF3C4", accent: "#D99A00", text: "#2B2408", text2: "#857A55" }
    },
    neonsunset: {
      name: "Неоновый закат",
      hint: "Живой розово-оранжевый неон",
      mood: "dark",
      animated: "neon",
      colors: { bg: "#170A12", surface: "#251020", surface2: "#3B1731", accent: "#FF7A59", text: "#FFF0F5", text2: "#C69BAD" }
    },
    sunny: {
      name: "Летний бриз",
      hint: "Тёплые светлые волны",
      mood: "light",
      animated: "breeze",
      colors: { bg: "#FFF9F0", surface: "#FFFFFF", surface2: "#FFE9D2", accent: "#FF8A4C", text: "#3B2416", text2: "#8E7562" }
    }
  };

  function getTheme(id) {
    return Object.prototype.hasOwnProperty.call(THEMES, id) ? THEMES[id] : null;
  }

  function themeIds() {
    return Object.keys(THEMES);
  }

  function themeToSiteVars(theme) {
    const c = (theme && theme.colors) || THEMES.default.colors;
    const hexToRgba = (hex, alpha) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
      if (!m) return "rgba(125,140,255," + alpha + ")";
      const n = parseInt(m[1], 16);
      return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
    };
    return {
      bg: c.bg,
      surface: c.surface,
      card: c.surface2,
      border: hexToRgba(c.accent, 0.2),
      text: c.text,
      muted: c.text2,
      accent: c.accent,
      accentHover: c.accent
    };
  }

  const api = { THEMES, getTheme, themeIds, themeToSiteVars };
  root.FEAR_THEMES = api;
})(typeof window !== "undefined" ? window : globalThis);
