-- Ari Tutor storage. No names, emails or free text from a child are stored:
-- a family is a random id made on the parent's device.
CREATE TABLE IF NOT EXISTS families (id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL, day TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT,
  counted INTEGER NOT NULL DEFAULT 1, ai INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, result TEXT,
  voice_chars INTEGER NOT NULL DEFAULT 0, voice_usd REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sessions_family_day ON sessions (family_id, day);
CREATE TABLE IF NOT EXISTS turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, at TEXT NOT NULL, phase TEXT, level INTEGER, qkey TEXT,
  answer REAL, correct INTEGER, misconception TEXT, hint_level INTEGER DEFAULT 0, voice INTEGER DEFAULT 0,
  model TEXT, in_tokens INTEGER DEFAULT 0, out_tokens INTEGER DEFAULT 0, latency_ms INTEGER DEFAULT 0, fallback INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS turns_session ON turns (session_id);
CREATE TABLE IF NOT EXISTS counters (day TEXT NOT NULL, event TEXT NOT NULL, source TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, event, source));
