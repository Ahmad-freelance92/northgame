/*
# Add per-game subscription price to games

1. Modified Tables
- `games`: add `price_usd` (numeric(10,2), not null, default 1.99) — monthly subscription price in USD set by the creator for unlocking unlimited play of THIS game (per-game subscription, not an all-in-one plan). 0 means the game is free beyond the platform-wide daily trial.
2. Security
- No policy changes: existing table-level INSERT grant covers the new column; existing policies unaffected.
- Existing rows get 1.99 via the column default.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'games' AND column_name = 'price_usd'
  ) THEN
    ALTER TABLE games ADD COLUMN price_usd numeric(10,2) NOT NULL DEFAULT 1.99
      CHECK (price_usd >= 0 AND price_usd <= 9999);
  END IF;
END $$;
