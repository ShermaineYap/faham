/**
 * Cost guard for the public demo. Each device (by IP) gets a small number of
 * live sessions per day; after that, or when LIVE_MODE is off, visitors use
 * the stored demo session so judges never burn the API budget.
 * In-memory only: good enough for a hackathon deployment, resets on cold start.
 */
const hits = new Map<string, { day: string; n: number }>();

export const LIVE_SESSIONS_PER_DAY = Number(process.env.LIVE_SESSIONS_PER_DAY ?? 3);

export function liveEnabled(): boolean {
  return process.env.LIVE_MODE !== "off" && Boolean(process.env.GEMINI_API_KEY);
}

export function takeSession(ip: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const cur = hits.get(ip);
  if (!cur || cur.day !== day) {
    hits.set(ip, { day, n: 1 });
    return true;
  }
  if (cur.n >= LIVE_SESSIONS_PER_DAY) return false;
  cur.n++;
  return true;
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/** Give back a session that failed, so errors do not use up a visitor's tries. */
export function refundSession(ip: string): void {
  const cur = hits.get(ip);
  if (cur && cur.n > 0) cur.n--;
}
