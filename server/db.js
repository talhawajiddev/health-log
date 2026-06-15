const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");

const dbPath = process.env.DATABASE_PATH || path.join(__dirname, "healthlog.db");
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(dbPath);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL DEFAULT '2026-06-15',
    start_weight REAL,
    target_cal INTEGER NOT NULL DEFAULT 2378,
    target_prot INTEGER NOT NULL DEFAULT 175,
    target_steps INTEGER NOT NULL DEFAULT 5000,
    target_sleep REAL NOT NULL DEFAULT 7,
    program_weeks INTEGER NOT NULL DEFAULT 12,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS day_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    log_date TEXT NOT NULL,
    calories INTEGER,
    protein INTEGER,
    steps INTEGER,
    sleep_time TEXT,
    wake_time TEXT,
    workout INTEGER NOT NULL DEFAULT 0,
    workout_type TEXT,
    note TEXT,
    UNIQUE(user_id, log_date)
  );

  CREATE TABLE IF NOT EXISTS week_weights (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    week_number INTEGER NOT NULL,
    weight REAL,
    UNIQUE(user_id, week_number)
  );

  CREATE TABLE IF NOT EXISTS meal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    log_date TEXT NOT NULL,
    meal_type TEXT NOT NULL,
    food_name TEXT NOT NULL,
    calories INTEGER NOT NULL DEFAULT 0,
    protein REAL NOT NULL DEFAULT 0,
    carbs REAL NOT NULL DEFAULT 0,
    fat REAL NOT NULL DEFAULT 0,
    serving TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_day_logs_user_date ON day_logs(user_id, log_date);
  CREATE INDEX IF NOT EXISTS idx_meals_user_date ON meal_entries(user_id, log_date);
`);

module.exports = db;
