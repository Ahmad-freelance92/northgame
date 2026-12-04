import { createClient } from '@supabase/supabase-js';

const env = import.meta.env;
export const supabaseUrl =
  (env.VITE_SUPABASE_URL as string | undefined) ??
  'https://PLACEHOLDER.supabase.co';

export const supabaseAnonKey =
  (env.VITE_SUPABASE_ANON_KEY as string | undefined) ??
  'PLACEHOLDER_ANON_KEY';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: true },
});

export const GAME_FILES_BUCKET = 'game-files';
