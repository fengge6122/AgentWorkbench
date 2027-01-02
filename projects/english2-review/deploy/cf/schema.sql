-- 英语二复盘系统 · Cloudflare D1 结构
-- 全部时间为毫秒时间戳；doc 以 gzip 压缩后的 BLOB 存储，避开单行体积上限。

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  pass          TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS states (
  user_id    INTEGER PRIMARY KEY,
  rev        INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  doc        BLOB
);

CREATE TABLE IF NOT EXISTS state_history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  rev        INTEGER NOT NULL,
  doc        BLOB,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hist_user ON state_history(user_id, id DESC);

CREATE TABLE IF NOT EXISTS invites (
  code      TEXT PRIMARY KEY,
  created_by INTEGER,
  used_by   INTEGER,
  used_at   INTEGER,
  expires_at INTEGER
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  ip    TEXT NOT NULL,
  at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempt_ip ON login_attempts(ip, at);
