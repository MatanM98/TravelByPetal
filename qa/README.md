# QA scripts (local test stack)

Playwright + Node scripts used for the QA pass. They run against a **local**
Supabase-like stack (never production):

- Postgres 16 on 127.0.0.1:54322 (schema + `supabase/phase3_security_upgrade.sql` applied)
- PostgREST on :3000, GoTrue on :9999 (SMTP sink `smtp-sink.js` on :2525 writes `mail/*.json`)
- `proxy.js` on :54321 (`/rest/v1` → PostgREST, `/auth/v1` → GoTrue)
- `static-server.js` serving the repo on :8080

`harness.js` routes the production Supabase URL and the chat server to the local
stack / mocks. `testlib.js` needs a local `keys.json` (anon + service JWTs signed
with the local JWT secret) — not committed on purpose.

| Script | Covers |
|---|---|
| `rls-tests.js` | 77 database-permission assertions (RLS + RPCs) |
| `smoke-index.js`, `smoke-index2.js` | home page: chat XSS, quiz, form submit, hearts, English mode |
| `smoke-pages.js` | privacy / accessibility / blog |
| `smoke-dashboard.js` | personal area: sign-up, confirm, reset, quotes, delete account |
| `audit-latin.js` | untranslated strings per language |
| `smoke-admin.js` | admin panel: access gate, every section, user management, quotes, content, settings (163 checks) |
| `audit-check.js` | admin activity log / audit triggers |
| `smoke-trip-builder.js` | Trip Builder end to end: plan, prices, dialogs, undo, save/load, drafts, English, phone, a11y (153 checks) |
| `test-bot.js` | WhatsApp bot + `/api/chat` offline (mock Meta + Gemini): signatures, replies, CORS, limits, privacy (42 checks) |
| `test-bot-browser.js` | the site's chat widget against the real server (mock Gemini) |
| `test-edge.ts` | `supabase/functions/chat` under Deno (13 checks) |
| `up.sh` | (re)starts the local stack if the container restarted |

## Running

```bash
./up.sh                                  # local stack
node rls-tests.js                        # any suite: node <file>
cd ../whatsapp-bot && npm ci && cd ../qa
NODE_PATH=../whatsapp-bot/node_modules node test-bot.js
CHAT_NO_SERVE=1 GEMINI_API_KEY=k GEMINI_API_BASE=http://127.0.0.1:4811 deno run --allow-net --allow-env --allow-read test-edge.ts
```

Suites create their own users and delete them at the end. Last full run: every suite passed.
