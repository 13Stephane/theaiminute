// The key a function uses to reach its own database. Supabase injects both:
// SUPABASE_SECRET_KEYS is the current one, a JSON object keyed by name, and
// SUPABASE_SERVICE_ROLE_KEY is the legacy one. The legacy key stops working the
// day the legacy keys are deactivated, so it is only the fallback.
export type Env = { get(name: string): string | undefined };

export function serverKey(env: Env = Deno.env): string | undefined {
  try {
    const k = JSON.parse(env.get("SUPABASE_SECRET_KEYS") || "{}")?.default;
    if (typeof k === "string" && k) return k;
  } catch { /* not JSON: use the legacy key */ }
  return env.get("SUPABASE_SERVICE_ROLE_KEY") || undefined;
}
