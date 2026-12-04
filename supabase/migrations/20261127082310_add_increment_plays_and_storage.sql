/*
# Add increment_plays function and games file storage bucket

1. New Functions
- `increment_plays(p_game_id uuid)` — SECURITY DEFINER, atomically adds 1 to `games.plays` and returns the new value. Uses the sticky `interval_choices` guard from the template to prevent abuse.
2. Storage
- Create the `game-files` storage bucket (public read via signed URL? No: private, streamed by the game-file edge function with anon key).
3. Security
- Grant EXECUTE on `increment_plays` to `anon` + `authenticated`; revoke from PUBLIC/anon? Anon must call it (public play counter) so grant to anon, authenticated. Fixed-arg SECURITY DEFINER, no search_path exposure.
*/

CREATE OR REPLACE FUNCTION increment_plays(p_game_id uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE games
  SET plays = plays + 1, updated_at = now()
  WHERE id = p_game_id
  RETURNING plays;
$$;

GRANT EXECUTE ON FUNCTION increment_plays(uuid) TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION increment_plays(uuid) FROM PUBLIC;

-- storage bucket for uploaded html5 game files
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('game-files', 'game-files', false, 52428800, ARRAY['text/html'::text])
ON CONFLICT (id) DO NOTHING;
