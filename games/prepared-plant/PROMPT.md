Paste into Claude Code, in the theaiminute repo, with this folder copied to `games/prepared-plant/`:

```
Build The Prepared Plant game app described in games/prepared-plant/SPEC.md.

Work in this order and stop after each step for me to review:
1. Port games/prepared-plant/reference/engine.py and prng.py to TypeScript
   (supabase/functions/prepared-plant/engine.ts, prng.ts), reading every number from
   rules.json. Write a Deno test that runs all 30 games in golden_games.json and
   matches them exactly. Do not change the rules to make a test pass: if a golden
   game fails, find the porting error.
2. Database tables and row-level security as in SPEC section 4, and the edge
   function endpoints, following the pattern of the six-moves function
   (codes, spend limits, health endpoint).
3. The three screens as static pages under artifacts/prepared-plant/
   (team.html, console.html, wall.html), matching the canvas designs.
4. Memo dealing for Halvøy Nitrogen from the memo JSON.
5. The debrief computations and screens.

Use the existing Six Moves deployment flow: deno test, deploy the function first,
then commit and push the pages. Never push without my go-ahead.
```
