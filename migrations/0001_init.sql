-- CareLoop (宠家护) — Family & Pet Health Collaboration Schema v1
-- Region: APAC | Database: careloop-db

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  calendar_token TEXT NOT NULL UNIQUE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  overdue_minutes INTEGER NOT NULL DEFAULT 30,
  webhook_url TEXT NOT NULL DEFAULT '',
  webhook_platform TEXT NOT NULL DEFAULT 'generic',
  webhook_enabled INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS household_members (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'caregiver',
  nickname TEXT NOT NULL DEFAULT '',
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (household_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_household_members_user ON household_members(user_id);

CREATE TABLE IF NOT EXISTS care_profiles (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'pet_cat',
  name TEXT NOT NULL,
  species_label TEXT NOT NULL DEFAULT '',
  birth_year INTEGER,
  gender TEXT NOT NULL DEFAULT '',
  avatar_emoji TEXT NOT NULL DEFAULT '🐾',
  weight_baseline_kg REAL,
  allergies TEXT NOT NULL DEFAULT '',
  conditions TEXT NOT NULL DEFAULT '',
  doctor_info TEXT NOT NULL DEFAULT '',
  emergency_note TEXT NOT NULL DEFAULT '',
  share_slug TEXT UNIQUE,
  share_enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_profiles_household ON care_profiles(household_id);

CREATE TABLE IF NOT EXISTS care_tasks (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  profile_id TEXT NOT NULL REFERENCES care_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'medication',
  dosage TEXT NOT NULL DEFAULT '',
  schedule_type TEXT NOT NULL DEFAULT 'daily',
  slot_label TEXT NOT NULL DEFAULT 'morning',
  due_time TEXT NOT NULL DEFAULT '08:00',
  interval_days INTEGER,
  next_due_date TEXT,
  guard_hours INTEGER NOT NULL DEFAULT 4,
  stock_remaining INTEGER,
  stock_unit TEXT NOT NULL DEFAULT '粒',
  stock_alert_threshold INTEGER NOT NULL DEFAULT 7,
  notes TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tasks_household ON care_tasks(household_id, is_active);
CREATE INDEX IF NOT EXISTS idx_tasks_profile ON care_tasks(profile_id);

CREATE TABLE IF NOT EXISTS task_checkins (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES care_tasks(id) ON DELETE CASCADE,
  profile_id TEXT NOT NULL REFERENCES care_profiles(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_name TEXT NOT NULL,
  local_date TEXT NOT NULL,
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  dose_note TEXT NOT NULL DEFAULT '',
  forced_override INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_checkins_task_date ON task_checkins(task_id, local_date, checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_checkins_household_date ON task_checkins(household_id, local_date DESC);

CREATE TABLE IF NOT EXISTS vital_logs (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  profile_id TEXT NOT NULL REFERENCES care_profiles(id) ON DELETE CASCADE,
  metric_key TEXT NOT NULL,
  value REAL NOT NULL,
  unit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'normal',
  source TEXT NOT NULL DEFAULT 'manual',
  device_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  recorded_by_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_vitals_profile_metric ON vital_logs(profile_id, metric_key, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_vitals_household ON vital_logs(household_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS device_tokens (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'iPhone 快捷指令 / 手环同步',
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL DEFAULT '',
  last_used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_device_tokens_household ON device_tokens(household_id);

CREATE TABLE IF NOT EXISTS alert_dispatches (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  payload_summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
