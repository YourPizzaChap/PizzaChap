const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeConfig, DEFAULT_CONFIG } = require("../src/config");
const { sessionUrls, parseSession, protectionPage } = require("../src/multiplex-parser");

test("default config enables Atmosfera and Karavan only", () => {
  const config = normalizeConfig();
  assert.equal(config.cinemas.atmosfera.enabled, true);
  assert.equal(config.cinemas.karavan.enabled, true);
  assert.equal(config.cinemas.retroville.enabled, false);
  assert.equal(config.parser.timezone, "Europe/Kyiv");
});

test("session links are normalized and deduplicated by session id", () => {
  const html = '<a href="//new.multiplex.ua/order/cinema/kyiv/session/123">one</a>' +
    '<a href="https://new.multiplex.ua/order/cinema/kyiv/session/123">duplicate</a>' +
    '<a href="https://new.multiplex.ua/order/cinema/kyiv/session/456?x=1">two</a>';
  const urls = sessionUrls(html);
  assert.equal(urls.length, 2);
  assert.equal(urls[0], "https://new.multiplex.ua/order/cinema/kyiv/session/123");
});

test("session HTML extracts movie, hall, date and time range", () => {
  const html = `
    <div class="movie-name mobile-hidden">Тестовий фільм</div>
    <span class="text-dscr">Зал № 4</span>
    <div class="showtime-info">
      <div class="showtime-info__date">02.12.2026</div>
      <div class="showtime-info__time"><span class="text">18:30 - 20:15</span></div>
    </div></div>
  `;
  assert.deepEqual(parseSession(html), {
    date: "2026-12-02",
    movie: "Тестовий фільм",
    hall: "Зала 4",
    startTime: "18:30",
    endTime: "20:15"
  });
});

test("protection pages are detected", () => {
  assert.equal(protectionPage("<html>Checking your browser</html>"), true);
  assert.equal(protectionPage("<html>Normal cinema schedule</html>"), false);
});

test("explicit disabled flag is respected", () => {
  const config = normalizeConfig({ cinemas: { atmosfera: { enabled: false } } });
  assert.equal(config.cinemas.atmosfera.enabled, false);
  assert.equal(config.cinemas.karavan.enabled, true);
});
