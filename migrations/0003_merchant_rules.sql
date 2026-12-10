CREATE TABLE IF NOT EXISTS merchant_category_rules (
  id TEXT PRIMARY KEY,
  match_key TEXT NOT NULL UNIQUE,
  display_vendor TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  hit_count INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_merchant_rules_type ON merchant_category_rules(type, match_key);
