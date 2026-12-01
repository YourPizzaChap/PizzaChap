const express = require("express");
const helmet = require("helmet");
const cron = require("node-cron");
const { DEFAULT_CONFIG, normalizeConfig } = require("./config");
const { readConfig, saveConfig, readSchedule } = require("./google-sheets");
const queue = require("./job-queue");

const app = express();
const port = Number(process.env.PORT) || 3000;
const token = process.env.PARSER_ADMIN_TOKEN || "";

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "256kb" }));

function requireAdmin(req, res, next) {
  if (!token) return res.status(503).json({ error: "PARSER_ADMIN_TOKEN is not configured." });
  const supplied = (req.headers.authorization || "").replace(/^Bearer\\s+/i, "");
  if (supplied !== token) return res.status(401).json({ error: "Unauthorized" });
  next();
}

function activeCinemas() {
  return Object.entries(queue.getConfig().cinemas)
    .filter(([, cinema]) => cinema.enabled && cinema.spreadsheetId)
    .map(([key]) => key);
}

async function restoreConfig() {
  let restored = null;

  // Each cinema owns a separate spreadsheet. Read a saved config if either
  // spreadsheet has one, then make sure both enabled cinemas have their own
  // Config tab populated with the same central parser settings.
  for (const [key, cinema] of Object.entries(queue.getConfig().cinemas)) {
    if (!cinema.spreadsheetId) continue;
    try {
      const saved = await readConfig(cinema.spreadsheetId);
      if (saved && !restored) {
        restored = normalizeConfig(saved);
        console.log("[config] Restored parser config from", key, "spreadsheet");
      }
    } catch (error) {
      console.warn("[config] Could not read config from", key, "spreadsheet:", error.message);
    }
  }

  const config = restored || normalizeConfig(DEFAULT_CONFIG);
  queue.setConfig(config);

  for (const [key, cinema] of Object.entries(config.cinemas)) {
    if (!cinema.enabled || !cinema.spreadsheetId) continue;
    try {
      await saveConfig(cinema.spreadsheetId, config);
      console.log("[config] Config tab ready for", key);
    } catch (error) {
      console.error("[config] Could not initialize", key, "spreadsheet:", error.message);
    }
  }
}

app.get("/health", (_req, res) => res.status(200).json({
  ok: true,
  service: "multistaff-multiplex-parser",
  timestamp: new Date().toISOString(),
  adminTokenConfigured: Boolean(token)
}));

app.get("/", (_req, res) => res.status(200).json({
  service: "MultiStaff Multiplex Parser API",
  health: "/health"
}));

app.get("/admin/config", requireAdmin, (_req, res) => {
  res.json({ ok: true, config: queue.getConfig() });
});

app.put("/admin/config", requireAdmin, async (req, res) => {
  try {
    const config = normalizeConfig(req.body || {});
    queue.setConfig(config);
    scheduleWeeklyRun();
    const persistedToSheets = [];

    for (const [key, cinema] of Object.entries(config.cinemas)) {
      if (!cinema.enabled || !cinema.spreadsheetId) continue;
      await saveConfig(cinema.spreadsheetId, config);
      persistedToSheets.push(key);
    }

    res.json({ ok: true, config, persistedToSheets });
  } catch (error) {
    console.error("[config] Save failed:", error);
    res.status(500).json({ error: error.message || "Could not save parser configuration" });
  }
});

app.post("/admin/jobs", requireAdmin, (req, res) => {
  const requested = req.body?.cinema;
  const allowed = ["atmosfera", "karavan", "retroville"];
  const keys = requested === "all" ? activeCinemas() : [requested];

  if (!keys.length || keys.some(key => !allowed.includes(key))) {
    return res.status(400).json({ error: "Unknown cinema or no enabled cinemas." });
  }

  const ids = queue.enqueue(keys, "manual");
  if (!ids.length) {
    return res.status(409).json({ error: "No enabled cinemas with spreadsheet IDs were queued." });
  }
  res.status(202).json({ ok: true, jobIds: ids, status: queue.snapshot() });
});

app.get("/admin/jobs", requireAdmin, (_req, res) => {
  res.json({ ok: true, ...queue.snapshot() });
});

app.get("/schedules/:cinema", async (req, res) => {
  const cinema = req.params.cinema;
  if (!["atmosfera", "karavan", "retroville"].includes(cinema)) {
    return res.status(404).json({ error: "Unknown cinema" });
  }

  res.set("Cache-Control", "no-store");
  try {
    const cinemaConfig = queue.getConfig().cinemas[cinema];
    const cached = queue.getSchedule(cinema);
    const sessions = cached.length
      ? cached
      : (cinemaConfig?.spreadsheetId ? await readSchedule(cinemaConfig.spreadsheetId) : []);
    res.json({ ok: true, cinema, sessions });
  } catch (error) {
    console.error("[schedule] Could not read schedule:", error.message);
    res.status(503).json({ ok: false, error: "Could not load the saved schedule." });
  }
});

app.use((err, _req, res, _next) => {
  console.error("[http] Unhandled request error:", err);
  res.status(500).json({ error: "Internal server error" });
});

function weekdayNumber(day) {
  return ({ sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 })[day] ?? 2;
}

function scheduleWeeklyRun() {
  const config = queue.getConfig();
  const [hour, minute] = String(config.parser.startTime || "00:00").split(":").map(Number);
  const day = weekdayNumber(config.parser.weekday || "tuesday");
  const expression = `${minute} ${hour} * * ${day}`;
  cron.schedule(expression, () => {
    const current = queue.getConfig();
    if (current.parser.enabled) {
      const ids = queue.enqueue(activeCinemas(), "scheduled");
      console.log(`[scheduler] Weekly ${current.parser.weekday} ${current.parser.startTime} Europe/Kyiv run queued:`, ids.length);
    }
  }, { timezone: "Europe/Kyiv" });
  console.log("[scheduler] Registered weekly schedule:", expression, "Europe/Kyiv");
}

scheduleWeeklyRun();

async function start() {
  try {
    await restoreConfig();
  } catch (error) {
    console.error("[config] Startup restore failed; service will start with defaults:", error.message);
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`MultiStaff Multiplex Parser API listening on port ${port}`);
  });
}

start();
