// Control-room actions. Every request must carry the Supabase Auth session
// of ADMIN_EMAIL; anything else gets 403 and changes nothing.
//
// POST /admin {action: "state" | "set" | "reset_budget" | "rotate_code", ...}
// Every action answers with the full state.
// POST /admin {action: "workshop" | "workshop_set", ...} answers {workshop} instead:
// the workshop tools' codes, AI allowance and spend (see workshop.ts).
// POST /admin {action: "constellation" | "constellation_set", ...} answers {constellation}:
// the Constellation console's switch, monthly cap and spend (see constellation.ts).
// POST /admin {action: "lens_*", ...} drafts, edits and approves Constellation lenses (see lenses.ts).
// POST /admin {action: "rating_*", ...} enters staff and customer ratings by hand (see ratings.ts).

import { corsHeaders, originAllowed } from "../_shared/cors.ts";
import { deriveCode, newSalt } from "../_shared/classcode.ts";
import { type Control, liveState } from "../ai/gate.ts";
import { type WorkshopDb, workshopAction, WorkshopInputError } from "./workshop.ts";
import { constellationAction, type ConstellationDb, ConstellationInputError } from "./constellation.ts";
import { lensAction, type LensDeps, LensInputError } from "./lenses.ts";
import { ratingAction, RatingInputError, type RatingsDb } from "./ratings.ts";
import { analystAction, type AnalystDb, AnalystInputError } from "./analyst.ts";

export type AdminDb = {
  control(): Promise<Control & { updated_at: string; updated_by: string | null }>;
  updateControl(patch: Record<string, unknown>): Promise<void>;
  spendSince(since: string): Promise<number>;
  spendByArtifact(since: string): Promise<{ artifact: string; calls: number; ok_calls: number; cost_usd: number }[]>;
  recent(n: number): Promise<Record<string, unknown>[]>;
  workshop?: WorkshopDb;
  constellation?: ConstellationDb;
  ratings?: RatingsDb;
  analyst?: AnalystDb;
};

export type AdminDeps = {
  db: AdminDb;
  userEmail(jwt: string): Promise<string | null>; // confirmed email of the session, or null
  adminEmail: string;
  pepper: string;
  dev: boolean;
  now?: () => Date;
  // Constellation lens drafting and approval; absent, the lens actions answer 501.
  lenses?: Omit<LensDeps, "now">;
};

const isoOrNull = (v: unknown, name: string) => {
  if (v === null) return null;
  if (typeof v !== "string" || Number.isNaN(Date.parse(v))) throw new Error(`${name} must be an ISO time or null`);
  return new Date(v).toISOString();
};

export async function handleAdmin(req: Request, deps: AdminDeps): Promise<Response> {
  const origin = req.headers.get("origin");
  const cors = corsHeaders(origin, deps.dev, "POST, OPTIONS");
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") {
    return new Response(null, { status: originAllowed(origin, deps.dev) ? 204 : 403, headers: cors });
  }
  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  if (!originAllowed(origin, deps.dev)) return json(403, { error: "origin" });

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const email = jwt ? await deps.userEmail(jwt).catch(() => null) : null;
  if (!deps.adminEmail || !email || email.toLowerCase() !== deps.adminEmail.toLowerCase()) {
    return json(403, { error: "not the admin" });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== "object") throw 0;
  } catch {
    return json(400, { error: "bad json" });
  }

  if (body.action === "workshop" || body.action === "workshop_set") {
    if (!deps.db.workshop) return json(501, { error: "workshop not configured" });
    try {
      return json(200, { workshop: await workshopAction(body, deps.db.workshop) });
    } catch (e) {
      if (e instanceof WorkshopInputError) return json(400, { error: e.message });
      return json(500, { error: "workshop data unavailable" });
    }
  }

  if (body.action === "constellation" || body.action === "constellation_set") {
    if (!deps.db.constellation) return json(501, { error: "constellation not configured" });
    try {
      const now = (deps.now ?? (() => new Date()))();
      return json(200, { constellation: await constellationAction(body, deps.db.constellation, email, now) });
    } catch (e) {
      if (e instanceof ConstellationInputError) return json(400, { error: e.message });
      return json(500, { error: "constellation data unavailable" });
    }
  }

  if (typeof body.action === "string" && body.action.startsWith("lens_")) {
    if (!deps.lenses) return json(501, { error: "lenses not configured" });
    try {
      const now = (deps.now ?? (() => new Date()))();
      return json(200, await lensAction(body, { ...deps.lenses, now }, email));
    } catch (e) {
      if (e instanceof LensInputError) return json(e.status, { error: e.message, ...e.extra });
      console.error("admin lens action", e);
      return json(500, { error: "lens data unavailable" });
    }
  }

  if (typeof body.action === "string" && body.action.startsWith("analyst_")) {
    if (!deps.db.analyst) return json(501, { error: "analyst views not configured" });
    try {
      return json(200, await analystAction(body, deps.db.analyst, email, (deps.now ?? (() => new Date()))()));
    } catch (e) {
      if (e instanceof AnalystInputError) return json(400, { error: e.message });
      console.error("admin analyst action", e);
      return json(500, { error: "analyst data unavailable" });
    }
  }
  if (typeof body.action === "string" && body.action.startsWith("rating_")) {
    if (!deps.db.ratings) return json(501, { error: "ratings not configured" });
    try {
      return json(200, await ratingAction(body, deps.db.ratings, email, (deps.now ?? (() => new Date()))()));
    } catch (e) {
      if (e instanceof RatingInputError) return json(400, { error: e.message });
      console.error("admin rating action", e);
      return json(500, { error: "ratings data unavailable" });
    }
  }

  const stamp = { updated_at: new Date().toISOString(), updated_by: email };
  try {
    switch (body.action) {
      case "state":
        break;
      case "set": {
        const patch: Record<string, unknown> = {};
        if ("enabled" in body) {
          if (typeof body.enabled !== "boolean") return json(400, { error: "enabled must be true or false" });
          patch.enabled = body.enabled;
        }
        if ("opens_at" in body) patch.opens_at = isoOrNull(body.opens_at, "opens_at");
        if ("closes_at" in body) patch.closes_at = isoOrNull(body.closes_at, "closes_at");
        if ("budget_usd" in body) {
          const b = body.budget_usd;
          if (typeof b !== "number" || !Number.isFinite(b) || b < 0 || b > 1000) {
            return json(400, { error: "budget_usd must be 0..1000" });
          }
          patch.budget_usd = Math.round(b * 100) / 100;
        }
        if (!Object.keys(patch).length) return json(400, { error: "nothing to set" });
        await deps.db.updateControl({ ...patch, ...stamp });
        break;
      }
      case "reset_budget":
        await deps.db.updateControl({ budget_since: new Date().toISOString(), ...stamp });
        break;
      case "rotate_code":
        await deps.db.updateControl({ class_code_salt: newSalt(), ...stamp });
        break;
      default:
        return json(400, { error: "unknown action" });
    }
  } catch (e) {
    return json(400, { error: String((e as Error)?.message ?? e) });
  }

  const c = await deps.db.control();
  const [spend, byArtifact, log] = await Promise.all([
    deps.db.spendSince(c.budget_since), deps.db.spendByArtifact(c.budget_since), deps.db.recent(25),
  ]);
  const { class_code_salt, ...control } = c;
  return json(200, {
    control,
    status: liveState(c, spend, (deps.now ?? (() => new Date()))()),
    code: deps.pepper ? await deriveCode(deps.pepper, class_code_salt) : null,
    spend,
    by_artifact: byArtifact,
    log,
  });
}
