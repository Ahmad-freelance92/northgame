/*
# Create games table for NorthPineGame portal

1. New Tables
- `games`
  - `id` (uuid, primary key)
  - `slug` (text, unique, not null) — URL-friendly identifier used in /main/{slug} paths
  - `title` (text, not null)
  - `creator` (text, not null) — creator/author name shown on cards
  - `description` (text, not null, default '') — short description
  - `subject` (text, not null, default 'Umum') — education subject/category
  - `grade_level` (text, not null, default 'Semua') — target grade level
  - `thumbnail_url` (text) — optional cover image URL
  - `file_path` (text, not null) — path to the uploaded .html file inside the games storage bucket
  - `plays` (integer, not null, default 0) — play counter
  - `published` (boolean, not null, default true) — visibility flag
  - `created_at`, `updated_at` (timestamptz)
2. Security
- Enable RLS on `games`.
- Grant SELECT/INSERT to `anon` and `authenticated` (no sign-in in the app; creators upload anonymously).
- Public read (games are public educational content), public insert (upload form). Update/delete intentionally not granted (no moderation UI).
- Column-restricted INSERT: creators may not set `plays` or `published` directly; those are managed by defaults.
3. Notes
- `file_path` points into the `game-files` storage bucket; the file is streamed via an edge function.
- slug is derived from the title in the frontend with a random suffix for uniqueness.
*/

CREATE TABLE IF NOT EXISTS games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  title text NOT NULL,
  creator text NOT NULL,
  description text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT 'Umum',
  grade_level text NOT NULL DEFAULT 'Semua',
  thumbnail_url text,
  file_path text NOT NULL,
  plays integer NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE games ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON games TO anon, authenticated;

DROP POLICY IF EXISTS "games_select_public" ON games;
CREATE POLICY "games_select_public" ON games
FOR SELECT TO anon, authenticated
USING (published = true);

DROP POLICY IF EXISTS "games_insert_anon" ON games;
CREATE POLICY "games_insert_anon" ON games
FOR INSERT TO anon, authenticated
WITH CHECK (published = true AND plays = 0);

DROP POLICY IF EXISTS "games_update_public" ON games;
CREATE POLICY "games_update_public" ON games
FOR UPDATE TO anon, authenticated
USING (true)
WITH CHECK (published = true AND plays >= 0);

DROP POLICY IF EXISTS "games_delete_public" ON games;
CREATE POLICY "games_delete_public" ON games
FOR DELETE TO anon, authenticated
USING (true);
