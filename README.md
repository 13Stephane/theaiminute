# theaiminute.blog

Static pages for theaiminute.blog, served by Cloudflare from `main`. This README covers **live AI for artifacts 03, 06 and 08**: a server-side proxy that holds the Anthropic key, plus a control room that switches live AI on for course days and off otherwise.

| Piece | Where |
|---|---|
| Artifact 03, jobs vs tasks | `03_jobs_vs_tasks.html` and an identical copy, `artifacts/03_jobs_vs_tasks_decomposer.html` (a test keeps them in sync) |
| Artifact 06, pandemic policy room (v2.6) | `06_policy_room.html` and an identical copy, `artifacts/06_pandemic_policy_room.html` (a test keeps them in sync) |
| Artifact 08, the flood, the wall, and the way out | `artifacts/08_the_flood_value_chain.html` |
| AI & Finance executive programme: AkzoNobel, AB InBev / SABMiller, LEGO India | `artifacts/akzo.html`, `artifacts/sab.html`, `artifacts/lego.html` |
| ELPIS 2026 (DTU), the margin diagnostic | `artifacts/elpis_margin_diagnostic.html` |
| Control room | `admin/index.html`, at `/admin/` |
| Proxy, the only caller of Anthropic | `supabase/functions/ai/` |
| Control-room actions | `supabase/functions/admin/` |
| Tables `ai_control` and `ai_usage` | `supabase/migrations/` |
| Tests | `tests/` |

Each page has `const AI_URL = "";` at the top of its script. Empty means offline only: the page behaves as it always did. Every live failure (switched off, outside the window, wrong code, budget spent, rate limit, network) falls back to the offline text with a one-line reason.

## One-time setup

The functions run in the existing Supabase project `kcobpakjfluuyfzswtoq`, beside live-room and `course_place`. Run the commands from this repo's root.

1. **Link the project.**
   ```bash
   supabase login
   supabase link --project-ref kcobpakjfluuyfzswtoq
   ```
2. **Push the migration.** This creates `ai_control` and `ai_usage` and touches nothing else.
   ```bash
   supabase db push
   ```
   If the push complains about remote migration history, paste `supabase/migrations/20261002120000_ai_control_and_usage.sql` into the SQL editor and run it instead.
3. **Set the secrets.** Copy `.env.example` to `.env`, fill it in (`openssl rand -hex 32` makes a pepper), then:
   ```bash
   supabase secrets set --env-file .env
   ```
   `.env` is git-ignored. The key lives only in Supabase secrets.
4. **Deploy the functions.** `ai` is public; `admin` requires a signed-in session.
   ```bash
   supabase functions deploy ai --no-verify-jwt
   supabase functions deploy admin
   ```
5. **Point the pages at the proxy.** In `03_jobs_vs_tasks.html`, its copy `artifacts/03_jobs_vs_tasks_decomposer.html`, and `artifacts/06_pandemic_policy_room.html`, set
   ```js
   const AI_URL = "https://kcobpakjfluuyfzswtoq.supabase.co/functions/v1/ai";
   ```
   then commit and push `main`. Cloudflare publishes the pages.
6. **Auth.** In Supabase, open Authentication, then URL Configuration, and add `https://www.theaiminute.blog/admin/` and `https://theaiminute.blog/admin/` to the redirect URLs. Then, under Sign In / Providers, **turn off "Allow new users to sign up"** and add your admin address as a user (Users, then Add user). The control room only sends links to existing users. With sign-ups off, nobody else can create an account on this shared project.
7. **Spend backstop.** In the Claude Console, set a monthly spend limit on the workspace that owns the key.

Then check the deployment:
```bash
deno run --allow-net tests/smoke.ts https://kcobpakjfluuyfzswtoq.supabase.co/functions/v1/ai
```
Also check that the code folders are not published (the `.assetsignore` file keeps them out of the Cloudflare build):
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://www.theaiminute.blog/supabase/functions/ai/templates.ts
```
A `404` means they are hidden. A `200` means Cloudflare is not reading `.assetsignore`. That is harmless, since there are no secrets in these files, but say so if you want them hidden another way.

## Running a session

1. Open `https://www.theaiminute.blog/admin/` and sign in with the link.
2. Press **Today 08:30–16:30** (or Tomorrow), then **Save window**.
3. Set the budget (5 USD a day is plenty) and press **Reset spend to $0**.
4. **Rotate** the class code and **Copy** it.
5. Press the switch. The line under it should read **Live AI on**.
6. Put the code on a slide. Pages show a "Live AI on" badge and a class-code field.

The window switches live AI off at the end of the day even if the switch stays on. Before the class, run the smoke test with the code to see the whole path work (it costs about two cents):
```bash
deno run --allow-net tests/smoke.ts https://kcobpakjfluuyfzswtoq.supabase.co/functions/v1/ai ABC123
```

## How the proxy decides

`POST /functions/v1/ai` with `{kind, inputs}` and the headers `X-Class-Code` and `X-Device-Id`. Checked in this order:

| # | Check | Refusal |
|---|---|---|
| 1 | Origin is `https://www.theaiminute.blog` or `https://theaiminute.blog` | 403 |
| 2 | The switch is on | 423 `{reason: "off"}` |
| 3 | Now is inside `opens_at`..`closes_at`, when set | 423 `{reason: "outside window"}` |
| 4 | The class code matches | 401 |
| 5 | Spend since the last reset is below the budget | 429 `{reason: "budget"}` |
| 6 | The device is under its limit: 03 gets 4 decompositions and 3 second opinions per 10 minutes; 06 gets 10 briefings and 1 debrief an hour; 08 gets 4 feedback calls an hour; each case tool (AkzoNobel, SAB, LEGO) gets 8 questions per 10 minutes; the ELPIS margin diagnostic gets 6 an hour | 429 `{reason: "rate"}` |
| 7 | The kind is `03.decompose`, `03.review`, `06.briefing`, `06.debrief`, `08.feedback`, `akzo.ask`, `sab.ask`, `lego.ask` or `elpis.margin`, and every input has the right type, length and range | 400 |

Only then does it call Anthropic. It logs the call to `ai_usage` and returns `{result, usage, cost_usd}`. For `03.decompose` the result is the parsed task array; for `03.review`, Claude's call and weights per task plus the disagreements worth arguing about. Both are validated on the server. For `elpis.margin` the result is the sparring partner's restatement, its five assessed items in a fixed order (verdict, challenge, test, proof) and the weakest link and next step, also validated on the server. `08.feedback` answers `{text, usage, cost_usd}` instead: the page reads the reply's prose and closing JSON block itself, as it does for a reply pasted from any assistant. Failed and refused calls do not use up a device's allowance. `GET /functions/v1/ai/status` returns `{live, reason}` with no secrets; the pages use it for the badge.

The prompts live in `supabase/functions/ai/templates.ts`. The 03 decomposition and both 06 prompts are moved verbatim from the pages (a test checks this against the pages as they were); the 03 second-opinion prompt is new, and the page's copy-a-prompt version is tested to match it. 08's `buildPrompt()` stays in the page for the copy-a-prompt route, and a test checks that the server builds byte-identical text from the same work.

**Retired: the Cloudflare Worker for 08.** 08 used to send its prompt to a Worker (`flood-feedback-worker.js`, `PROXY_URL`). That Worker was never deployed and is no longer needed: 08 goes through the same `ai` function, gate, class code, budget and window as 03 and 06. The server fixes the model and `max_tokens` per kind; anything else in the request body is ignored.

**The class code** is never stored. `ai_control` holds a random salt, and the code is `HMAC-SHA256(CLASS_CODE_PEPPER, salt)` mapped to six characters. The database alone cannot reveal the code, and the control room can still show the current one at any time. Rotating writes a new salt.

**Allowing localhost** for testing: set the secret `AI_DEV=1`. Without it, only the two production origins are accepted.

## The AI & Finance case tools

`akzo.html`, `sab.html` and `lego.html` serve the five-hour executive programme (Prof. dr. Dennis Vink and Stéphane Guerraz). Each opens on a commit screen, as the deck's "commit before reveal" rule asks: AkzoNobel takes each person's value per share for the two parts (2:05), SAB the table's premium, synergies and walk-away price (3:04), LEGO the A-to-E ranking of the five assumptions (4:06). The model opens after.

Each tool then takes free questions to Claude Sonnet 5.5 at medium effort (`akzo.ask`, `sab.ask`, `lego.ask`); SAB also keeps its three red-team questions, word for word. The page sends its slider values, the table's committed numbers and the question; the server recomputes the page's model and builds the prompt, which tells Claude to answer only questions about the case. Without live AI, the same prompt appears ready to paste into any assistant. LEGO's "One change at a time" panel recomputes the deck's slide 52 (+256 down to −476 INR m) and slide 54's break-evens from the page's own model; `tests/cases.test.ts` checks every figure.

## The ELPIS margin diagnostic

`artifacts/elpis_margin_diagnostic.html` serves ELPIS 2026 at DTU (2–5 November 2026): AI move 1, Tuesday evening. A participant names the kind of opportunity (a technology, a business model, a product made whole, a change in the context: Day 3's grid, whose column shows as a hint), then answers four questions about it (what the price rests on, how long the escape holds, where profit is moving, who owns the complements) plus the highest rung of demand they can show. A precision check runs in the page with no AI. The sparring partner (`elpis.margin`, Claude Sonnet 5.5 at low effort) returns, for each of the five items, a verdict, the question a rival would ask, the cheapest 90-day test and what would count as proof, then the claim restated with units, the weakest link and one step for the next seven days. Without live AI, the page copies the same prompt for any assistant and reads the pasted reply back onto the card. Answers stay in the browser (`elpis-margin-v1`) until the participant asks; the call is logged in `ai_usage` like any other.

The prompt lives in `supabase/functions/ai/elpis.ts`; the page's prompt block builds the same text, and `tests/elpis.test.ts` checks both match, that the server's caps equal the page's `maxlength`, that bad inputs are refused, and that Claude's answer is read strictly (anything else is a 502 that does not use up the device's allowance). The Power-to-X example cannot be sent: its feedback is already on the page.

**To deploy it**, no migration is needed (the switch, window, budget and class code are shared):
```bash
supabase functions deploy ai --no-verify-jwt
```
then commit and push `main`. The page is at `https://www.theaiminute.blog/artifacts/elpis_margin_diagnostic.html`.

**On Tuesday evening**, set the control-room window to cover the evening work, not the default 08:30–16:30, then set the budget, rotate and copy the class code, switch on. Give the code in the room, not on the slide (the deck travels further than the room). Each call is estimated at one to two cents (about 1,000 input tokens and up to about 1,500 output; not yet measured on real calls).

## Constellation: the ticker console

`supabase/functions/constellation/` takes a ticker, pulls five fiscal years of filed facts from SEC EDGAR, builds the three statements and invested capital, runs three gates (required lines filed, the balance sheet balances, invested capital reconciles on both routes), and only then computes ROIC, economic profit, interest coverage and debt to EBITDA. Ask answers questions about that snapshot with Claude, streamed, citing the lines it uses.

| Route | What it does |
|---|---|
| `GET /functions/v1/constellation/filings/AMZN` | The snapshot. Cached for a day in `constellation_filings`; a fresh fetch is two SEC requests and counts against the device's 30 an hour. |
| `POST /functions/v1/constellation/ask` | `{ticker, question, history}`, answered as server-sent events: `meta`, `text`, `fallback`, `refusal`, `done` (tokens and cost), `error`. 20 questions per device a day. |
| `GET /functions/v1/constellation/status` | `{live, reason}` for the page's badge: `off`, `cap` or `on`. |

**Model and cost.** `claude-opus-5-5` at effort `medium`, `max_tokens` 4000, fixed on the server. The snapshot goes in the system prompt behind a cache breakpoint, so follow-up questions read it from the prompt cache. Server-side fallback is on (`fallbacks: "default"`): if a safety classifier declines, the API re-runs the question on the recommended model in the same call, and the row names the model that answered. Every call is priced from the usage the API returns, attempt by attempt, against the rate card in `pricing.ts`, and logged to `constellation_usage` with the card's version. The spend is kept apart from `ai_usage`, so it never eats the course-day budget.

**The control room** shows a Constellation card: the switch for Ask, the monthly cap, the month's spend by kind and model, what caching saved, and the last 25 calls. Ask starts **off with a $0 cap**: switch it on and set the cap there. At the cap Ask pauses until the 1st; statements and measures keep working. The card turns amber at 80%; no email is sent.

**To deploy it:**

1. Run `supabase/migrations/20261221120000_constellation.sql` (with `supabase db push`, or paste it into the SQL editor). It only creates new tables and functions.
2. Add `SEC_USER_AGENT` to `.env` (see `.env.example`: a name and a contact email, which the SEC requires) and run `supabase secrets set --env-file .env`. `ANTHROPIC_API_KEY` is already there.
3. Deploy: `supabase functions deploy constellation --no-verify-jwt` and `supabase functions deploy admin`.
4. In the control room, set the cap and switch Ask on.

**The console** is the static page at `constellation/index.html`, served at theaiminute.blog/constellation/. It holds no keys and calls the function by one URL, `CN_URL`. Four stages:
- **Collect:** the ticker, the fetch log and the gates.
- **Snapshot:** the three statements and invested capital, with flags computed from the figures (a capex surge, non-operating items, leases above debt, negative working capital and others) highlighted on the cells they rest on.
- **Measure:** ROIC against WACC, economic profit, interest coverage and leverage, charted with the table behind them. Valuation from a market cap the reader enters: EV, multiples at that EV on each year's figures, and the EV/GP against EV/FCF cross-check.
- **Ask:** streamed answers whose citations, such as `[CF FY2025 Purchases of property and equipment]`, jump to the cell. If the server's snapshot has expired, the page fetches it again and retries once.

The logic is in `constellation/lib.js`, tested in `tests/constellation_console.test.ts`; `?t=AMZN` opens a ticker.

**Locally:** `SEC_USER_AGENT="Name you@example.com" deno run --allow-net --allow-read --allow-env --allow-run=git tests/dev_server.ts` serves the function's routes with in-memory tables, the live SEC and a fake model that streams a cited answer (`REAL=1` for Claude). Open `http://127.0.0.1:8787/constellation/?live&t=AMZN` for the console wired to them. The tests run the engine on Amazon's filed facts (`tests/fixtures/amzn_companyfacts.json`) and check it against the figures computed separately for the mockup.

**Lenses on the page.** Stage 4, Peers, and stage 5, Bet, are computed in the browser from snapshots alone, with no model and no new data source. Peers: the reader picks up to eight (ticker, name or ISIN), each pulled like any ticker and compared on seven currency-free ratios in its own latest fiscal year; the set is kept in the browser and in the link (`?peers=WMT,COST`), and a link's set applies only to the company it opened. Bet: capex against depreciation, return on new capital (change in NOPAT over change in average invested capital, measured only when capital grew 20% over the period or 10% in a year), and how far operating profit or EBITDA can fall before ROIC meets WACC, coverage falls to 3×, or debt and leases reach 3× EBITDA.

**Known limits.** SEC filers only: US GAAP (10-K, or 20-F such as ASML) and IFRS (20-F, such as SAP or Novo Nordisk), each read in its reporting currency; a market cap for valuation must be in that currency. IFRS snapshots carry notes on IFRS 16 leases, finance costs and interest classified in financing, and add free cash flow after leases so the two bases compare. Companies that file no operating profit (Shell, TotalEnergies) fail the required-lines gate. European companies outside the SEC are not covered. The ticker box also takes a company name, matched against the SEC's ticker list, or an ISIN, resolved to its issuer through OpenFIGI (free, no key; the ISIN is the only thing sent) and matched back to that list (`GET /constellation/lookup?q=`, 60 searches per device per hour, logged at $0 with the kind and number of matches, never the query). A home-market ticker such as ABI is not resolved: the box falls back to a name search and suggests the ISIN. Lines a company tags with its own extension, such as Amazon's fulfillment and technology costs, show as one derived line. Insurers and banks fail the required-lines gate, since they file no current assets. When a company files no standard depreciation total, EBITDA stays blank and a note says why.

## Model and cost

| | |
|---|---|
| Model | `claude-sonnet-5-5` ([models overview](https://platform.claude.com/docs/en/about-claude/models/overview)) |
| API version | `anthropic-version: 2023-06-01`, sent by the official SDK |
| Price | $2 per million input tokens, $10 per million output tokens ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)), kept in one constant, `PRICE_PER_MTOK` in `templates.ts` |
| Thinking | On by default for Sonnet 5.5 (adaptive). Thinking tokens count as output: `max_tokens` caps thinking and answer together, and they are billed at the output rate. |
| Effort | `output_config: {effort: "low"}` for 03, 06 and 08, which the [effort docs](https://platform.claude.com/docs/en/build-with-claude/effort) recommend for short, scoped, latency-sensitive tasks; `medium` for the three case tools' questions, as asked for the executive programme; `low` for the ELPIS margin diagnostic |
| `max_tokens` | 03 decomposition: 3000 · 03 second opinion: 4000 · 06 briefing: 2000 · 06 debrief: 2000 · 08 feedback: 4000 · case questions (akzo, sab, lego): 5000 · ELPIS margin diagnostic: 4000. The old pages used 1000, sized for a model without thinking. |

**Cost for a course day**, from real calls on 4 October 2026:

| Calls | Tokens in / out | Cost each | Day |
|---|---|---|---|
| 20 decompositions or second opinions (03) | ~320-590 / ~600 | ~$0.007 | ~$0.14 |
| 40 briefings (5 tables × 8 quarters) | ~545 / ~585 | ~$0.0069 | ~$0.28 |
| 5 debriefs | ~640 / ~620 | ~$0.0075 | ~$0.04 |
| **Total** | | | **~$0.46** |

Set a **daily budget of $5**. A full day costs well under that even at the ceiling. The control room shows the real figures per call as they come in.

## Tests

```bash
deno test --allow-read --allow-run=git tests/
```
These run the real gate and admin handlers against an in-memory database and a fake model. They cover every refusal, the gate order, the rate limits, the verbatim prompts, and a check that 06's engine, `ACTUAL`, scoring and export are byte-identical. They also play 3,000 random games to confirm that any game passes the server's input ranges.

To try the pages in a browser without Supabase or a key:
```bash
deno run --allow-net --allow-read --allow-env --allow-run=git tests/dev_server.ts
```
Then open `http://127.0.0.1:8787/03_jobs_vs_tasks.html?live` (the `?live` points `AI_URL` at the local gate). The class code is printed at start-up. `REAL=1` with `ANTHROPIC_API_KEY` set uses the real model.
