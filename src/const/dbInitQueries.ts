export const CREATE_TABLE_FOLLOWED = `
  CREATE TABLE IF NOT EXISTS followed (
    username TEXT PRIMARY KEY,
    time INTEGER,
    failed INTEGER
  )
`;

export const CREATE_TABLE_UNFOLLOWED = `
  CREATE TABLE IF NOT EXISTS unfollowed (
    username TEXT PRIMARY KEY,
    time INTEGER,
    no_action_taken INTEGER
  )
`;

export const CREATE_TABLE_LIKED_PHOTOS = `
  CREATE TABLE IF NOT EXISTS liked_photos (
    username TEXT,
    href TEXT PRIMARY KEY,
    time INTEGER
  )
`;

export const CREATE_TABLE_LIKED_STORIES = `
  CREATE TABLE IF NOT EXISTS liked_stories (
    username TEXT,
    time INTEGER,
    PRIMARY KEY (username, time)
  )
`;

export const CREATE_TABLE_METADATA = `
  CREATE TABLE IF NOT EXISTS metadata (
    name TEXT PRIMARY KEY,
    value TEXT
  )
`;

export const CREATE_TABLE_STATS = `
  CREATE TABLE IF NOT EXISTS stats (
    date INTEGER PRIMARY KEY,
    followers INTEGER
  )
`;

export const CREATE_TABLE_RUNTIME_STATS = `
  CREATE TABLE IF NOT EXISTS runtime_stats (
    day TEXT PRIMARY KEY,
    duration INTEGER
  )
`;

export const CREATE_TABLE_EVENTS = `
  CREATE TABLE IF NOT EXISTS events (
    event_type INTEGER,
    id TEXT PRIMARY KEY,
    time INTEGER,
    username TEXT
  )
`;

export const CREATE_TABLE_WELCOME_MESSAGES = `
  CREATE TABLE IF NOT EXISTS welcome_messages (
    username TEXT PRIMARY KEY,
    time INTEGER
  )
`;

export const CREATE_TABLE_KEYWORDS_USERS = `
  CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY,
    created_at INTEGER,
    is_account_private INTEGER
  );
  CREATE TABLE IF NOT EXISTS user_keywords (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    keyword TEXT NOT NULL,
    FOREIGN KEY(username) REFERENCES users(username) ON DELETE CASCADE,
    UNIQUE(username, keyword)  -- Prevent duplicate keywords per user
  );
`;

export const CREATE_TABLE_CONTENT_ANALYSIS = `
  CREATE TABLE IF NOT EXISTS content_analysis (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    analysis TEXT NOT NULL,
    hashtags TEXT NOT NULL,
    timestamp INTEGER NOT NULL
  )
`;

export const CREATE_ALL_LOCAL_TABLES = `
  ${CREATE_TABLE_FOLLOWED};
  ${CREATE_TABLE_UNFOLLOWED};
  ${CREATE_TABLE_LIKED_PHOTOS};
  ${CREATE_TABLE_LIKED_STORIES};
  ${CREATE_TABLE_METADATA};
  ${CREATE_TABLE_STATS};
  ${CREATE_TABLE_RUNTIME_STATS};
  ${CREATE_TABLE_EVENTS};
  ${CREATE_TABLE_WELCOME_MESSAGES};
  ${CREATE_TABLE_CONTENT_ANALYSIS};
`;
