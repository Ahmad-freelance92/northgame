/*
# Add language column to games for global audience

1. Modified Tables
- `games`: add `language` (text, not null, default 'Indonesia') — the language of the game content, so players can filter by language (e.g. Indonesia, English).
2. Security
- No policy changes: existing INSERT policy checks only `published` and `plays`; the new column is covered by the existing table-level INSERT grant.
- Backfill existing rows to 'Indonesia' via the column default.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'games' AND column_name = 'language'
  ) THEN
    ALTER TABLE games ADD COLUMN language text NOT NULL DEFAULT 'Indonesia';
  END IF;
END $$;
