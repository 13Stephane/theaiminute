// The after-game pages on this computer: the real handler, in-memory tables, a
// clock you can move. Facilitator code "dev-facilitator".
//   deno run --allow-net --allow-read --allow-env tests/after_game_dev.ts
//   /artifacts/after/console.html · /artifacts/after/#<code> · /_dev/day?2027-03-11
import { handle } from "../supabase/functions/after-game/handler.ts";
import { MemAfterDb } from "./after_game_memdb.ts";
const port = Number(Deno.env.get("PORT") ?? 8791), origin = `http://127.0.0.1:${port}`, db = new MemAfterDb();
const root = new URL("../artifacts/after/", import.meta.url), types: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css" };
let day = new Date().toISOString().slice(0, 10);
Deno.serve({ port, hostname: "127.0.0.1" }, async (req) => {
  const u = new URL(req.url);
  if (u.pathname === "/_dev/day") { day = u.search.slice(1) || day; return new Response(day); }
  if (u.pathname.startsWith("/after-game")) {
    const h = new Headers(req.headers); h.set("Origin", origin); // a browser sends none on a same-site GET
    return handle(new Request(req.url, { method: req.method, headers: h, body: req.body }), { db, facilitatorCode: "dev-facilitator", pepper: "dev", allowedOrigins: origin, now: () => new Date(day + "T10:00:00Z") });
  }
  const m = u.pathname.match(/^\/artifacts\/after\/([a-z]*(?:\.[a-z]+)?)$/);
  if (!m) return new Response("Not found", { status: 404 });
  const name = m[1] || "index.html";
  try { return new Response((await Deno.readTextFile(new URL(name, root))).replace(/const API_URL = "[^"]*"/, 'const API_URL = "/after-game"'), { headers: { "content-type": types[name.split(".")[1]] ?? "text/plain" } }); } catch { return new Response("Not found", { status: 404 }); }
});
