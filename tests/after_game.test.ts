import { assert, assertEquals } from "jsr:@std/assert@1";
import { handle, MAX_PEOPLE } from "../supabase/functions/after-game/handler.ts";
import QUESTIONS from "../supabase/functions/after-game/questions.json" with { type: "json" };
import { MemAfterDb } from "./after_game_memdb.ts";

const SITE = "https://site.test", FAC = "fac-code";
const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const personal = (i: number) => "PERSAA" + A[Math.floor(i / 31)] + A[i % 31];
function world() {
  const db = new MemAfterDb(), w = { db, day: "2027-01-28" };
  const call = async (method: string, path: string, code: string, body?: unknown, person = "", origin = SITE) => {
    const r = await handle(new Request("https://x.test/functions/v1/after-game" + path, { method, headers: { Origin: origin, "x-code": code, "x-person": person }, body: body === undefined ? undefined : JSON.stringify(body) }),
      { db, facilitatorCode: FAC, pepper: "p", allowedOrigins: SITE, now: () => new Date(w.day + "T10:00:00Z") });
    return { status: r.status, j: await r.json() };
  };
  const create = async (id = "room-1", more = {}) => (await call("POST", "/api/session/create", FAC, { id, game: "prepared-plant", ...QUESTIONS["prepared-plant"], later_on: "2027-03-11", delete_by: "2027-03-31", ...more }));
  return Object.assign(w, { call, create });
}
const day = (t: string) => ({ asking: "same-day", same_day: [t, "", "the dice"] });

Deno.test("a person answers, changes and deletes their own answers, and sending twice counts once", async () => {
  const w = world(), { code } = (await w.create()).j, me = personal(1);
  assertEquals((await w.call("GET", "/api/form", code.toLowerCase())).j.asking, "same-day");
  for (const t of ["one", "one", "two"]) assertEquals((await w.call("POST", "/api/answer", code, day(t), me)).status, 200);
  assertEquals(w.db.a.length, 1);
  assertEquals((await w.call("GET", "/api/form", code, undefined, me)).j.mine.same_day[0], "two");
  assertEquals((await w.call("GET", "/api/form", code, undefined, personal(2))).j.mine, null);
  assertEquals((await w.call("POST", "/api/forget", code, {}, personal(2))).j.deleted, 0);
  assertEquals((await w.call("POST", "/api/forget", code, {}, me)).j.deleted, 1);
  assertEquals(w.db.a.length, 0);
});

Deno.test("what is stored holds no code, address or time", async () => {
  const w = world(), { code } = (await w.create()).j, me = personal(1);
  await w.call("POST", "/api/answer", code, day("one"), me);
  const raw = JSON.stringify([w.db.s, w.db.a]);
  assert(!raw.includes(me) && !raw.includes(code) && !/T\d\d:\d\d/.test(raw));
  assertEquals(Object.keys(w.db.a[0]).sort(), ["did", "later", "person", "same_day", "session_id"]);
});

Deno.test("fewer than five answers to a question are counted and never shown", async () => {
  const w = world(), { code } = (await w.create()).j;
  for (let i = 0; i < 4; i++) await w.call("POST", "/api/answer", code, day("plan " + i), personal(i));
  const res = async () => (await w.call("GET", "/api/results?session=room-1", FAC)).j;
  let r = await res();
  assertEquals([r.same_day[0].people, r.same_day[0].texts], [4, null]);
  assert(!JSON.stringify(r).includes("plan "));
  await w.call("POST", "/api/answer", code, { asking: "same-day", same_day: ["plan 4", "rare secret", ""] }, personal(4));
  r = await res();
  assertEquals(r.same_day[0].texts.length, 5);
  assertEquals([r.same_day[1].people, r.same_day[1].texts, r.same_day[2].texts], [1, null, null]);
  w.day = "2027-03-11";
  for (let i = 0; i < 4; i++) await w.call("POST", "/api/answer", code, { asking: "later", did: "yes", later: "did " + i }, personal(i));
  r = await res();
  assertEquals([r.later.people, r.later.did, r.later.pairs], [4, null, null]);
  await w.call("POST", "/api/answer", code, { asking: "later", did: "not_yet", later: "" }, personal(4));
  r = await res();
  assertEquals(r.later.did, { yes: 4, part: 0, not_yet: 1, no: 0 });
  assertEquals(r.later.pairs.find((p: { did: string }) => p.did === "not_yet").planned[0], "plan 4");
  assert(!JSON.stringify(r).includes("rare secret"), "a hidden answer must not come back beside the later one");
  await w.call("POST", "/api/forget", code, {}, personal(0)); // back under five
  assert(!/plan |did \d/.test(JSON.stringify(await res())));
});

Deno.test("the question changes on its date, keeps the first answers, and refuses a stale page", async () => {
  const w = world(), { code } = (await w.create()).j, me = personal(1);
  await w.call("POST", "/api/answer", code, day("one"), me);
  assertEquals((await w.call("POST", "/api/answer", code, { asking: "later", did: "yes" }, me)).status, 409);
  w.day = "2027-03-10"; assertEquals((await w.call("GET", "/api/form", code)).j.asking, "same-day");
  w.day = "2027-03-11"; assertEquals((await w.call("GET", "/api/form", code)).j.asking, "later");
  assertEquals((await w.call("POST", "/api/answer", code, day("late"), me)).status, 409);
  assertEquals((await w.call("POST", "/api/answer", code, { asking: "later", did: "maybe" }, me)).status, 400);
  await w.call("POST", "/api/answer", code, { asking: "later", did: "part", later: "half" }, me);
  assertEquals((await w.call("GET", "/api/form", code, undefined, me)).j.mine, { same_day: ["one", "", "the dice"], did: "part", later: "half" });
});

Deno.test("the facilitator can ask the later question early", async () => {
  const w = world(), { code } = (await w.create()).j;
  await w.call("POST", "/api/session/later", FAC, { session: "room-1" });
  assertEquals((await w.call("GET", "/api/form", code)).j.asking, "later");
});

Deno.test("everything goes on the deletion date, and only that session on request", async () => {
  const w = world(), a = (await w.create()).j.code, b = (await w.create("room-2", { delete_by: "2027-05-01" })).j.code;
  assert(a !== b);
  await w.call("POST", "/api/answer", a, day("a"), personal(1));
  await w.call("POST", "/api/answer", b, day("b"), personal(1));
  assert(w.db.a[0].person !== w.db.a[1].person, "the same personal code must not link two sessions");
  assertEquals((await w.call("POST", "/api/session/delete", FAC, { session: "room-2", confirm: "room-1" })).status, 400);
  w.day = "2027-03-31";
  assertEquals((await w.call("GET", "/api/form", a)).status, 401);
  assertEquals([w.db.s.map((s) => s.id), w.db.a.length], [["room-2"], 1]);
  await w.call("POST", "/api/session/delete", FAC, { session: "room-2", confirm: "room-2" });
  assertEquals([w.db.s.length, w.db.a.length], [0, 0]);
});

Deno.test("a session code opens no facilitator page, and other sites are refused", async () => {
  const w = world(), { code } = (await w.create()).j;
  for (const [m, p] of [["GET", "/api/sessions"], ["GET", "/api/results?session=room-1"], ["POST", "/api/session/later"], ["POST", "/api/session/delete"], ["POST", "/api/session/create"]]) {
    const r = await w.call(m, p, code, m === "POST" ? { session: "room-1", confirm: "room-1" } : undefined, personal(1));
    assertEquals([p, r.status], [p, 404]);
    assertEquals((await w.call(m, p, "", m === "POST" ? {} : undefined)).status, 401);
  }
  assertEquals((await w.call("GET", "/api/form", code, undefined, "", "https://evil.test")).status, 403);
  assertEquals(w.db.s.length, 1);
});

Deno.test("bad input is refused, and a form has a limit", async () => {
  const w = world(), { code } = (await w.create()).j;
  const bad = async (body: unknown, person = personal(1)) => (await w.call("POST", "/api/answer", code, body, person)).status;
  assertEquals(await bad({ asking: "same-day", same_day: ["", " ", ""] }), 400);
  assertEquals(await bad({ asking: "same-day", same_day: ["x"] }), 400);
  assertEquals(await bad({ asking: "same-day", same_day: ["x".repeat(601), "", ""] }), 400);
  assertEquals(await bad(day("x"), "SHORT"), 400);
  assertEquals(await bad(day("x"), ""), 400);
  assertEquals(await bad([1]), 400);
  for (const more of [{ later_on: "2027-01-28" }, { delete_by: "2027-03-11" }, { delete_by: "2029-01-01" }, { later_on: "2027-02-30" }, { same_day: [] }, { game: "toString" }, { id: "Room 1" }]) assertEquals((await w.create("room-9", more)).status, 400);
  assertEquals((await w.create()).status, 409);
  for (let i = 0; i < MAX_PEOPLE; i++) await w.call("POST", "/api/answer", code, day("x"), personal(i));
  assertEquals(await bad(day("x"), "ZZZZZZZZ"), 429);
  assertEquals(await bad(day("y"), personal(3)), 200);
});
