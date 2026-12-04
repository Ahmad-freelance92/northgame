/*
# Storage policies for game-files bucket

1. Security
- Public READ on objects in `game-files` so the browser can fetch game html directly through the storage public URL? Bucket is private, so instead allow read only to anon+authenticated (signed flow not used; edge function not used either — direct fetch with anon key works because storage RLS applies).
- INSERT/DELETE restricted to service_role only (uploads happen through the edge function using the service key, after validating file type and size).
2. Notes
- No public bucket: files are only reachable through the storage API with the anon key, subject to these policies.
*/

DROP POLICY IF EXISTS "game_files_read" ON storage.objects;
CREATE POLICY "game_files_read" ON storage.objects
FOR SELECT TO anon, authenticated
USING (bucket_id = 'game-files');

GRANT ALL ON TABLE storage.objects TO service_role;
