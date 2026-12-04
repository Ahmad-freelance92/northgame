export interface Game {
  id: string;
  slug: string;
  title: string;
  creator: string;
  description: string;
  subject: string;
  grade_level: string;
  language: string;
  price_usd: number;
  multiplayer: boolean;
  price_idr: number | null;
  thumbnail_url: string | null;
  file_path: string;
  plays: number;
  published: boolean;
  created_at: string;
  updated_at: string;
}

export interface GameFile {
  path: string;
  url: string;
  cleanup: () => void;
}
