CREATE TABLE IF NOT EXISTS agent_chat_conversations (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT 'New chat',
  auto_title INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Register the existing chat without moving, rewriting, or deleting any turns.
-- Internal verification/benchmark namespaces deliberately stay out of the list.
INSERT OR IGNORE INTO agent_chat_conversations (id, title, auto_title)
VALUES ('main', 'Main chat', 0);
