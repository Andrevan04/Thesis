ALTER TABLE users
ADD COLUMN IF NOT EXISTS full_name TEXT,
ADD COLUMN IF NOT EXISTS username TEXT,
ADD COLUMN IF NOT EXISTS password_hash TEXT,
ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS unit_id INTEGER REFERENCES rescue_unit(unit_id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_unique
ON users (LOWER(username))
WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS auth_session (
  session_id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS auth_session_expiry_idx
ON auth_session (expires_at);

ALTER TABLE dispatch
ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Assigned';

ALTER TABLE rescue_unit
ADD COLUMN IF NOT EXISTS unavailable_reason TEXT;

ALTER TABLE incident
ADD COLUMN IF NOT EXISTS reporter_name TEXT,
ADD COLUMN IF NOT EXISTS reporter_contact TEXT,
ADD COLUMN IF NOT EXISTS need_type TEXT,
ADD COLUMN IF NOT EXISTS landmark TEXT,
ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'Pending verification',
ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
ADD COLUMN IF NOT EXISTS verified_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'Barangay personnel',
ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS report_photo BYTEA,
ADD COLUMN IF NOT EXISTS report_photo_mime TEXT,
ADD COLUMN IF NOT EXISTS tracking_code_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS incident_tracking_code_hash_unique
ON incident (tracking_code_hash)
WHERE tracking_code_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS staff_notification (
  notification_id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  incident_id INTEGER REFERENCES incident(incident_id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS staff_notification_user_created_idx
ON staff_notification (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS road_report (
  road_report_id BIGSERIAL PRIMARY KEY,
  edge_id INTEGER NOT NULL REFERENCES road_edge(edge_id) ON DELETE CASCADE,
  reported_by INTEGER NOT NULL REFERENCES users(user_id),
  source TEXT NOT NULL,
  is_passable BOOLEAN NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'Pending verification',
  rejection_reason TEXT,
  verified_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  report_photo BYTEA,
  report_photo_mime TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS road_report_edge_received_idx
ON road_report (edge_id, received_at DESC);
