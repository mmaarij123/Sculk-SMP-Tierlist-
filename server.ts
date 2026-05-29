import express from "express";
import fs from "fs";
import yaml from "js-yaml";
import path from "path";
import { createServer as createViteServer } from "vite";
import { DEFAULT_PLAYERS, DEFAULT_SERVER_CONFIG } from "./src/defaultData";
import type { AdminLog, CustomAdmin, Player, ServerConfig } from "./src/types";

type AppDb = {
  players: Player[];
  config: ServerConfig;
  admins: CustomAdmin[];
  logs: AdminLog[];
};

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.join(process.cwd(), "data");
const LOGS_DIR = path.join(DATA_DIR, "logs");
const DB_PATH = path.join(DATA_DIR, "database.yml");

const DEFAULT_ADMINS: CustomAdmin[] = [
  {
    username: "Owner",
    passkey: "SculkQawsqwas1",
    role: "owner",
    createdAt: "2026-05-29T12:00:00Z"
  },
  {
    username: "sculk",
    passkey: "sculk",
    role: "admin",
    createdAt: "2026-05-29T12:00:00Z"
  }
];

const DEFAULT_LOGS: AdminLog[] = [
  {
    id: "sys-boot",
    filename: "system_core_boot_20260529_113012.log",
    timestamp: "2026-05-29 11:30:12",
    adminName: "SYSTEM",
    role: "SYSTEM",
    ipAddress: "127.0.0.1",
    action: "BOOT_CORE",
    content:
      "[SYSTEM] 2026-05-29 11:30:12 - SculkTiers Core Web-Service Boot successful.\n" +
      "[DATABASE] Parsed core presets from defaultData.\n" +
      "[MODULE] Loader registered competitive GameModes.\n" +
      "[SECURITY] Loaded primary Owner credential signature hash successfully.\n" +
      "--------------------------------------------------------------\n" +
      "STATUS: ONLINE AND INTRUSION DETECTION PATRON ACTIVATED."
  }
];

app.use(express.json({ limit: "15mb" }));

function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(LOGS_DIR, { recursive: true });
}

function getDefaultDb(): AppDb {
  return {
    players: DEFAULT_PLAYERS,
    config: DEFAULT_SERVER_CONFIG,
    admins: DEFAULT_ADMINS,
    logs: DEFAULT_LOGS
  };
}

function normalizeDb(raw: unknown): AppDb {
  const defaults = getDefaultDb();
  const db = (raw && typeof raw === "object" ? raw : {}) as Partial<AppDb>;
  const admins = Array.isArray(db.admins) && db.admins.length > 0 ? db.admins : defaults.admins;

  return {
    players: Array.isArray(db.players) && db.players.length > 0 ? db.players : defaults.players,
    config: { ...defaults.config, ...(db.config || {}) },
    admins: admins.map((admin) => ({
      ...admin,
      createdAt: admin.createdAt || "2026-05-29T12:00:00Z"
    })),
    logs: Array.isArray(db.logs) && db.logs.length > 0 ? db.logs : defaults.logs
  };
}

function writeDb(db: AppDb) {
  ensureDataDirs();
  fs.writeFileSync(DB_PATH, yaml.dump(db, { indent: 2, lineWidth: -1 }), "utf8");
}

function initDb() {
  ensureDataDirs();
  if (!fs.existsSync(DB_PATH)) {
    writeDb(getDefaultDb());
  }
}

function loadDb(): AppDb {
  initDb();

  try {
    const raw = fs.readFileSync(DB_PATH, "utf8");
    return normalizeDb(yaml.load(raw));
  } catch (err) {
    console.error("Failed to parse database YAML:", err);
    return getDefaultDb();
  }
}

function createLog(action: string, content: string) {
  ensureDataDirs();
  const filename = `log_${Date.now()}.txt`;
  const filePath = path.join(LOGS_DIR, filename);

  fs.writeFileSync(filePath, `[${new Date().toISOString()}] ${action}\n${content}`, "utf8");
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get(["/api/database", "/api/data"], (_req, res) => {
  try {
    res.json(loadDb());
  } catch (err) {
    console.error("Failed to read server database:", err);
    res.status(500).json({ error: "Failed to read database" });
  }
});

app.post("/api/save", (req, res) => {
  try {
    const db = loadDb();
    const { key, data, players, config, admins, logs } = req.body || {};

    if (key) {
      if (!["players", "config", "admins", "logs"].includes(key)) {
        return res.status(400).json({ error: `Unsupported save key: ${key}` });
      }

      (db as Record<string, unknown>)[key] = data;
    } else {
      if (players !== undefined) db.players = players;
      if (config !== undefined) db.config = { ...db.config, ...config };
      if (admins !== undefined) db.admins = admins;
      if (logs !== undefined) db.logs = logs;
    }

    const nextDb = normalizeDb(db);
    writeDb(nextDb);
    createLog("SAVE_DATABASE", key ? `Saved key: ${key}` : "Saved database payload");

    res.json({ success: true });
  } catch (err) {
    console.error("Failed to save database:", err);
    res.status(500).json({ error: "Failed to save data" });
  }
});

app.post("/api/delete-player", (req, res) => {
  try {
    const { playerId } = req.body || {};
    const db = loadDb();

    db.players = db.players.filter((player) => player.id !== playerId);
    writeDb(db);
    createLog("DELETE_PLAYER", `Deleted player id: ${playerId}`);

    res.json({ success: true });
  } catch (err) {
    console.error("Failed to delete player:", err);
    res.status(500).json({ error: "Failed to delete player" });
  }
});

async function bootstrap() {
  const isBuiltServer = process.argv.some((arg) => /server\.cjs$/i.test(arg));
  const useStaticBuild = process.env.NODE_ENV === "production" || isBuiltServer;

  if (useStaticBuild) {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
