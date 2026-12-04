import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

export function env(key: string): string {
  const value = Deno.env.get(key);
  if (!value) throw new Error(`Missing configuration for ${key}`);
  return value;
}

export function database() {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function appUrl(): URL {
  return new URL(env('APP_URL'));
}

export function json(body: unknown, status = 200, headers = {}) {
  return Response.json(body, { status, headers });
}

export async function equalSecret(actual: string | null, expected: string): Promise<boolean> {
  if (!actual) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([actual, expected].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
  ));
  return a.reduce((difference, byte, index) => difference | (byte ^ b[index]), 0) === 0;
}

export class ProviderError extends Error {
  constructor(readonly status: number) {
    super(`Xendit replied ${status}`);
  }
}

export async function xendit<T>(path: string, init: RequestInit = {}, key = 'XENDIT_PAYMENT_KEY'): Promise<T> {
  const response = await fetch(`https://api.xendit.co${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${btoa(env(key) + ':')}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new ProviderError(response.status);
  return await response.json() as T;
}

export const validUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

export const payoutChannels: Record<string, string> = {
  '002': 'ID_BRI', '008': 'ID_MANDIRI', '009': 'ID_BNI', '014': 'ID_BCA',
  '022': 'ID_CIMB', '451': 'ID_BSI',
  DANA: 'ID_DANA', OVO: 'ID_OVO', GOPAY: 'ID_GOPAY', SHOPEEPAY: 'ID_SHOPEEPAY',
};
