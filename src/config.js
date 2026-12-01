const DEFAULT_CONFIG = {
  parser: {
    enabled: true,
    weekday: "tuesday",
    startTime: "00:00",
    endDay: "wednesday",
    endTime: "08:00",
    timezone: "Europe/Kyiv",
    requestDelayMs: 2000,
    retryCount: 2
  },
  cinemas: {
    atmosfera: {
      enabled: true,
      spreadsheetId: "1tuCtrz3PaKbch02XLG-10W6Ob4AwdJjpW0PjH5hCOpo",
      cinemaUrl: "https://multiplex.ua/cinema/kyiv/atmosphera"
    },
    karavan: {
      enabled: true,
      spreadsheetId: "1MW0m-soyVUkz7CKKQ-9PQkSFnwpARIS0zSdpwxPImJ0",
      cinemaUrl: "https://multiplex.ua/cinema/kyiv/karavan"
    },
    retroville: {
      enabled: false,
      spreadsheetId: "",
      cinemaUrl: ""
    }
  }
};

function normalizeConfig(input = {}) {
  const parserInput = input.parser || {};
  const parser = { ...DEFAULT_CONFIG.parser, ...parserInput };
  parser.requestDelayMs = Math.max(1000, Math.min(30000, Number(parser.requestDelayMs) || DEFAULT_CONFIG.parser.requestDelayMs));
  parser.retryCount = Math.max(0, Math.min(5, Number.isInteger(Number(parser.retryCount)) ? Number(parser.retryCount) : DEFAULT_CONFIG.parser.retryCount));
  parser.timezone = "Europe/Kyiv";

  const cinemas = {};
  for (const key of Object.keys(DEFAULT_CONFIG.cinemas)) {
    const incoming = input.cinemas?.[key] || {};
    const fallback = DEFAULT_CONFIG.cinemas[key];
    const spreadsheetId = String(incoming.spreadsheetId || fallback.spreadsheetId || "").trim();
    cinemas[key] = {
      enabled: typeof incoming.enabled === "boolean" ? incoming.enabled : fallback.enabled,
      spreadsheetId,
      cinemaUrl: String(incoming.cinemaUrl || fallback.cinemaUrl || "").trim()
    };
    if (!spreadsheetId) cinemas[key].enabled = false;
  }
  return { parser, cinemas };
}

module.exports = { DEFAULT_CONFIG, normalizeConfig };
