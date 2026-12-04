import { supabase } from './supabase';
import type { Game } from './types';

export async function fetchGames(): Promise<Game[]> {
  const { data, error } = await supabase
    .from('games')
    .select('*')
    .eq('published', true)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as Game[];
}


export function gameEmbedUrl(slug: string): string {
  return `/main/${slug}`;
}

export async function incrementPlays(gameId: string): Promise<void> {
  const { error } = await supabase.rpc('increment_plays', { p_game_id: gameId });
  if (error) throw error;
}
