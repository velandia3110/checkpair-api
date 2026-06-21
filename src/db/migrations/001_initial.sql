-- Migration 001: Initial schema

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE users (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  display_name VARCHAR(24) NOT NULL,
  fcm_token   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE lists (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         VARCHAR(40) NOT NULL,
  category     VARCHAR(20) NOT NULL,
  icon         VARCHAR(8) NOT NULL,
  color        VARCHAR(7) NOT NULL,
  item_type    VARCHAR(10) NOT NULL CHECK (item_type IN ('task','text','number','date')),
  owner_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_token UUID NOT NULL UNIQUE DEFAULT uuid_generate_v4(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE list_members (
  list_id  UUID NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (list_id, user_id)
);

CREATE TABLE items (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  list_id      UUID NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  type         VARCHAR(10) NOT NULL CHECK (type IN ('task','text','number','date')),
  label        VARCHAR(120) NOT NULL,
  value        JSONB,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  completed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  created_by   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  deleted_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sync_events (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  list_id    UUID NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  item_id    UUID REFERENCES items(id) ON DELETE CASCADE,
  actor_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(20) NOT NULL,
  payload    JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_list_members_user ON list_members(user_id);
CREATE INDEX idx_items_list ON items(list_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_items_updated ON items(list_id, updated_at DESC);
CREATE INDEX idx_sync_events_list_time ON sync_events(list_id, created_at DESC);
CREATE INDEX idx_lists_invite ON lists(invite_token);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER lists_updated_at BEFORE UPDATE ON lists
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER items_updated_at BEFORE UPDATE ON items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
