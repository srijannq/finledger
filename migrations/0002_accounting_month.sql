ALTER TABLE transactions ADD COLUMN accounting_month TEXT NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN starts_cycle INTEGER NOT NULL DEFAULT 0;

UPDATE transactions
SET accounting_month = substr(date, 1, 7)
WHERE accounting_month = '';

CREATE INDEX IF NOT EXISTS idx_tx_accounting_month ON transactions(accounting_month, type);
CREATE INDEX IF NOT EXISTS idx_tx_cycle_anchor ON transactions(starts_cycle, date DESC);

ALTER TABLE recurring_rules ADD COLUMN counts_next_month INTEGER NOT NULL DEFAULT 0;
