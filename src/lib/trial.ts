const STORAGE_KEY = 'npg_trial_usage';
export const TRIAL_LIMIT = 3;

export interface TrialInfo {
  plays: number;
  remaining: number;
}

interface StoredUsage {
  date: string;
  plays: number;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function read(): StoredUsage {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredUsage;
      if (parsed.date === today() && typeof parsed.plays === 'number') {
        return parsed;
      }
    }
  } catch {
    // corrupted or unavailable storage: treat as fresh trial
  }
  return { date: today(), plays: 0 };
}

function write(usage: StoredUsage): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(usage));
  } catch {
    // storage unavailable (private mode): trial limit simply won't persist
  }
}

export function getTrial(): TrialInfo {
  const usage = read();
  return { plays: usage.plays, remaining: Math.max(0, TRIAL_LIMIT - usage.plays) };
}

export function consumePlay(): void {
  const usage = read();
  write({ date: today(), plays: usage.plays + 1 });
}
