/*
# Allow anon uploads of html files to game-files bucket

1. Security
- Add storage INSERT policy for `anon` + `authenticated` on the `game-files` bucket only, restricted to .html filenames. Uploads run directly from the browser with the anon key; reads were already granted in the previous migration.
*/

DROP POLICY IF EXISTS "game_files_insert" ON storage.objects;
CREATE POLICY "game_files_insert" ON storage.objects
FOR INSERT TO anon, authenticated
WITH CHECK (
  bucket_id = 'game-files'
  AND lower(name) LIKE '%.html'
);
