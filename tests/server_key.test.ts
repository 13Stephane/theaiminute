import { assertEquals } from "jsr:@std/assert@1";
import { serverKey } from "../supabase/functions/_shared/keys.ts";

const env = (o: Record<string, string>) => ({ get: (n: string) => o[n] });

Deno.test("the current secret key is used before the legacy one", () => {
  assertEquals(serverKey(env({ SUPABASE_SECRET_KEYS: '{"default":"new","other":"x"}', SUPABASE_SERVICE_ROLE_KEY: "old" })), "new");
  assertEquals(serverKey(env({ SUPABASE_SECRET_KEYS: '{"default":"new"}' })), "new");
});

Deno.test("the legacy key is used only when there is no current one", () => {
  for (const v of ["", "{}", "null", "[]", "not json", '{"default":""}', '{"default":5}', '{"other":"x"}']) {
    assertEquals(serverKey(env({ SUPABASE_SECRET_KEYS: v, SUPABASE_SERVICE_ROLE_KEY: "old" })), "old", v);
  }
  assertEquals(serverKey(env({ SUPABASE_SERVICE_ROLE_KEY: "old" })), "old");
  assertEquals(serverKey(env({})), undefined);
});

Deno.test("no function reads the legacy key by itself, and no page carries a legacy key", async () => {
  for await (const f of Deno.readDir("supabase/functions")) {
    if (!f.isDirectory || f.name === "_shared") continue;
    const s = await Deno.readTextFile(`supabase/functions/${f.name}/index.ts`);
    assertEquals(s.includes("SERVICE_ROLE"), false, f.name);
  }
  for (const p of ["index.html", "admin/index.html", "config.js"]) {
    assertEquals(/eyJ[\w-]+\.eyJ/.test(await Deno.readTextFile(p)), false, p);
  }
});
