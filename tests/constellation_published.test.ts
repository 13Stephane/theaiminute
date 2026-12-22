// Which read the public sees: the newest that passes the gate, approved or not.
import { assertEquals } from "jsr:@std/assert@1";
import { type LensRow, pickRead } from "../supabase/functions/constellation/handler.ts";

const row = (version: number, status: string, errors: string[] = []): LensRow => ({
  ticker: "AMZN", version, status, schema: "s", content: {}, derived: {}, gate: { errors, warnings: ["w"] },
  sources: [], peers: [], model: null, created_at: "2026-12-22", approved_at: status === "approved" ? "2026-12-22" : null,
});

Deno.test("a clean draft shows, without an approval date", () => {
  const r = pickRead([row(1, "draft")])!;
  assertEquals([r.version, r.approved_at, r.gate], [1, null, { warnings: ["w"] }]);
});

Deno.test("the newest clean version wins; gate errors, failures and superseded stay hidden", () => {
  assertEquals(pickRead([row(1, "approved"), row(2, "draft"), row(3, "draft", ["bad"])])!.version, 2);
  assertEquals(pickRead([row(1, "approved"), row(2, "failed")])!.approved_at, "2026-12-22");
  assertEquals(pickRead([row(1, "superseded"), row(2, "draft", ["bad"]), row(3, "drafting")]), null);
});
