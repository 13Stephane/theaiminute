# Editor access: setup

`editor.html` no longer carries the Supabase service-role key, the Mistral key or the placeholder passwords. Editors sign in with an emailed link; the database decides what they may do (`migrations/20261230120000_editor_access.sql`); the AI Composer calls Mistral through the `compose` edge function, which holds the key.

Do steps 1 to 7 **in this order**; step 8 can go ahead of steps 2 to 7. The old editor keeps working until step 6, because the service-role key ignores the new rules, unless step 8 switches that key off first. **Merging does not end the leak:** both keys stay in this public repository's history until steps 1 and 8 retire them.

1. **Replace the Mistral key.** Create a new key in the Mistral console, run `supabase secrets set MISTRAL_API_KEY=...`, then revoke the old one.
   *Breaks:* the live editor's Composer, until step 6. `course_place` reads the same secret and moves to the new key.
2. **Look at the rules now in force** (reads only), in the Supabase SQL editor. Keep a copy of the result.
   ```sql
   select schemaname, tablename, policyname, roles, cmd, qual, with_check
   from pg_policies where tablename in ('posts', 'objects') order by 1, 2, 3;
   ```
   The migration replaces every policy on `posts`, but only adds to `storage.objects`. If a policy there lets `anon` or `public` insert, update or delete in `media`, drop it.
3. **Apply the migration.** Paste `migrations/20261230120000_editor_access.sql` into the SQL editor and run it. Do not use `supabase db push` here: it would also run any other migration it believes is pending. It is safe to run twice.
   *Breaks:* nothing. Anyone reads published posts, and scheduled posts once their time has passed; only editors read or write the rest.
4. **Name the editors and set up sign-in.**
   ```sql
   insert into public.editors (email, author) values
     ('stephane@your-domain', 'stephane'),
     ('hanne@her-domain', 'hanne');
   ```
   Addresses must be lower case. Then, in the dashboard:
   - *Authentication → Users*: add both addresses (the page sends links only to existing users).
   - *Authentication → URL Configuration*: add `https://www.theaiminute.blog/editor` to the redirect URLs, and keep the `/admin/` ones.
   - Turn off new user sign-ups, if they are still on.

   `/editor` and `/admin/` share one sign-in in the same browser: an admin address that is not in `editors` is signed out of both when it opens `/editor`.
5. **Deploy the Composer**, from a checkout that has this branch.
   ```bash
   supabase link --project-ref kcobpakjfluuyfzswtoq
   supabase functions deploy compose
   ```
   *Breaks:* nothing; the page does not call it yet.
6. **Merge the pull request.** Cloudflare publishes the new editor.
   *Breaks:* the old passwords. Reload any open editor tab.
7. **Check the live site.** Sign in at `/editor` with each address, save a draft, upload an image, run the Composer. Then open `/` in a private window: published posts show, the draft does not.
8. **Retire the Supabase keys.** This does not wait for steps 2 to 7. It waits only for the switch to the new keys: pull request 39, merged on 23 December 2026, plus redeploying the functions and `course_place`. Supabase cannot replace the service-role key alone: switching it off also switches off the anon key. In order:
   1. Redeploy the functions and `course_place`, if that is not done yet; the pages went live with the merge. Check the blog, `/admin/`, a course page and a game.
   2. Check in the dashboard that nothing else, live-room included, still uses the legacy keys.
   3. Disable the legacy keys in *Project Settings → API keys*. This can be undone, but undoing it brings the leaked key back to life.
      *Breaks:* the old editor, completely, until steps 2 to 6 are done. If they already are, nothing.
   4. In the JWT signing keys settings, migrate and rotate, wait at least 1 hour 15 minutes, then revoke the legacy JWT secret. The leaked key is signed with that secret, so disabling the legacy keys is not the end of it.

   Supabase's own guide: <https://supabase.com/docs/guides/security/rotate-leaked-api-keys>.

## What uses the Supabase keys

| Key | Where | State |
|---|---|---|
| publishable | `editor.html` | With this pull request. |
| publishable | `config.js` (loaded by the June and AIM26 course pages), `index.html`, `admin/index.html` | On `main`. The headers stay as they are: on 23 December 2026 the blog's own read worked on the live project with this key in `apikey`, with and without the same value as `Authorization: Bearer`. |
| secret | `compose` | With this pull request: reads `SUPABASE_SECRET_KEYS`, else the legacy key. |
| secret | the functions `ai`, `admin`, `six-moves`, `prepared-plant`, `constellation` | On `main`; each uses it once redeployed. |
| secret | `course_place` | Patched in the private course repository. |
| not known | live-room, in the same project; its source is not in this repository | Check in the dashboard. |

The artifact, game and Constellation pages call edge functions without a Supabase key. They depend only on the functions.

## Checking it

```bash
tests/editor_access_test.sh     # the migration on a local Postgres: 21 checks of who may read and write
                                # (needs the Postgres server programs; PGBIN=/path/to/bin if not found)
deno test tests/compose_test.ts # the compose function
node tests/editor_e2e.mjs       # editor.html in Chromium with Supabase stubbed: 14 checks
```
