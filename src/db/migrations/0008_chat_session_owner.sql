-- LANTIP Per-Account Chat History Isolation (0008_chat_session_owner)
-- Binds each chat_sessions row to its owning authenticated user account (users.id)
-- with a composite index for fast per-user history queries and strict IDOR prevention.

ALTER TABLE chat_sessions
  ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS chat_sessions_user_updated_idx
  ON chat_sessions (user_id, updated_at DESC);
