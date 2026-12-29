-- GlassChat D1 schema.
-- Durable chat and DM history is intentionally not capped by row count.
-- Apply once to a new D1 database using Wrangler d1 execute with --remote and --file.

CREATE TABLE IF NOT EXISTS identities (
  identity_key TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE,
  code TEXT NOT NULL,
  client_id TEXT,
  profile_id TEXT UNIQUE,
  avatar TEXT,
  bio TEXT NOT NULL DEFAULT '',
  theme TEXT,
  followers TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_identities_name
  ON identities(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS profiles (
  ip_hash TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  avatar TEXT,
  code TEXT,
  client_id TEXT,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profiles_name
  ON profiles(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🫧',
  admin_client_id TEXT,
  admin_name TEXT,
  co_admins TEXT NOT NULL DEFAULT '[]',
  pending_requests TEXT NOT NULL DEFAULT '[]',
  bans TEXT NOT NULL DEFAULT '[]',
  invites TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS room_members (
  room_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  PRIMARY KEY(room_id, client_id)
);

CREATE INDEX IF NOT EXISTS idx_room_members_client
  ON room_members(client_id);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  avatar TEXT,
  profile_id TEXT,
  socket_id TEXT,
  ts INTEGER NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  image TEXT,
  edited INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  reply_to TEXT,
  reactions TEXT NOT NULL DEFAULT '{}',
  seen_by TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_messages_room_ts
  ON messages(room_id, ts DESC);

CREATE INDEX IF NOT EXISTS idx_messages_text_ts
  ON messages(ts DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  username_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_time
  ON notifications(username_key, created_at DESC);

CREATE TABLE IF NOT EXISTS dm_threads (
  thread_key TEXT PRIMARY KEY,
  participants TEXT NOT NULL,
  accepted INTEGER NOT NULL DEFAULT 0,
  requested_by TEXT NOT NULL,
  messages TEXT NOT NULL DEFAULT '[]',
  last_read TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dm_messages (
  id TEXT PRIMARY KEY,
  thread_key TEXT NOT NULL,
  from_profile TEXT NOT NULL,
  text TEXT NOT NULL,
  ts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dm_messages_thread_ts
  ON dm_messages(thread_key, ts DESC);

CREATE TABLE IF NOT EXISTS online_sessions (
  client_id TEXT PRIMARY KEY,
  socket_id TEXT NOT NULL,
  shard_no INTEGER NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  avatar TEXT,
  profile_id TEXT,
  room_id TEXT NOT NULL DEFAULT 'general',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_online_name
  ON online_sessions(name COLLATE NOCASE);
