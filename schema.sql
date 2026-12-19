CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS top_eight (
  slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 1 AND 8),
  type TEXT NOT NULL CHECK (type IN ('person', 'link', 'youtube', 'x', 'linkedin', 'audio')),
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  image_url TEXT DEFAULT '',
  note TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS user_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  permissions TEXT NOT NULL
);

INSERT OR IGNORE INTO user_groups (name, permissions) VALUES
  ('Admin', 'all'),
  ('User', 'read');

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 1,
  group_id INTEGER NOT NULL REFERENCES user_groups(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_comments_parent_id ON comments(parent_id, id);

CREATE TABLE IF NOT EXISTS comment_reactions (
  comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  reactor_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (comment_id, reactor_id, emoji)
);

CREATE TABLE IF NOT EXISTS song_history (
  track_url TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  plays INTEGER NOT NULL DEFAULT 1,
  last_played_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Default profile settings
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('display_name', 'Your Name'),
  ('tagline', '"Online Now!"'),
  ('mood', 'coding 🎧'),
  ('bio', 'Welcome to my corner of the internet. Check out my Top 8 and leave a comment on the wall.'),
  ('avatar_url', '/img/avatar.jpg'),
  ('song_title', 'Never Gonna Give You Up — Rick Astley'),
  ('song_url', 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'),
  ('song_source', 'top_fav'),
  ('fav_song_title', 'Never Gonna Give You Up — Rick Astley'),
  ('fav_song_url', 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'),
  ('comments_enabled', 'true'),
  ('github_username', 'npiesco'),
  ('github_auto_top8', 'true'),
  ('theme_preset', 'classic'),
  ('theme_brand', '#003399'),
  ('theme_accent', '#ff6600'),
  ('theme_radius', '0.125rem'),
  ('theme_bg', 'solid'),
  ('theme_font', 'verdana'),
  ('theme_layout', 'classic'),
  ('theme_density', 'normal'),
  ('theme_code', ''),
  ('theme_show_song', 'true'),
  ('theme_show_top8', 'true');

-- Example Top 8 slots (edit live from the Admin drawer)
INSERT OR IGNORE INTO top_eight (slot, type, title, url, image_url, note) VALUES
  (1, 'linkedin', 'Nicholas G. Piesco', 'https://www.linkedin.com/in/nicholas-g-piesco-7aba7b106/', '/img/linkedin.svg', 'Connect on LinkedIn'),
  (3, 'link', 'My GitHub', 'https://github.com/npiesco', 'https://avatars.githubusercontent.com/u/129314002?v=4', 'Code & projects'),
  (5, 'link', 'Orsino', 'https://npiesco.github.io/orsino/', '/img/orsino.png', 'One sharded Raft engine for history, state and live watch'),
  (6, 'link', 'Vanilla UI', 'https://npiesco.github.io/vanilla-ui/', '/img/vanilla-ui.png', 'Framework-independent Vanilla UI component library'),
  (7, 'link', 'iScope Solutions', 'https://www.iscopesolutions.net/', '/img/iscope.png', 'Web-based portfolio in desktop operating system form'),
  (8, 'youtube', 'Favorite Video', 'https://www.youtube.com/watch?v=C_lgwedINx8&t=64s', '', 'Gohan Transforms into a Super Saiyan 2 (1:04)');
