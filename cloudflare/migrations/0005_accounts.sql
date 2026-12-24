CREATE TABLE registrations (
  email TEXT PRIMARY KEY,
  profile_cipher TEXT NOT NULL,
  verified_at INTEGER NOT NULL
);
CREATE TABLE signup_codes (
  email TEXT PRIMARY KEY,
  profile_cipher TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);
CREATE TABLE auth_limits (
  key TEXT PRIMARY KEY,
  window_at INTEGER NOT NULL,
  count INTEGER NOT NULL
);
CREATE TABLE app_sessions (
  session_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES registrations(email) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE gmail_links (
  registered_email TEXT PRIMARY KEY REFERENCES registrations(email) ON DELETE CASCADE,
  gmail_email TEXT NOT NULL UNIQUE REFERENCES gmail_accounts(email) ON DELETE CASCADE
);
