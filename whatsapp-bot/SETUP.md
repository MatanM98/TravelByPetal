# Travel By Petal bot — setup

One small Node service does two jobs:

- **`POST /api/chat`** — the AI chat assistant on the website (Google Gemini).
- **`/webhook`** — the WhatsApp auto-reply bot (Meta WhatsApp Cloud API).

It is deployed on Render from `render.yaml`. Each part works on its own: you can run the
website chat without WhatsApp, and the other way round.

## Environment variables

| Variable | Needed for | Notes |
|---|---|---|
| `GEMINI_API_KEY` | website chat | From Google AI Studio. Without it the website uses its built-in answers. |
| `ALLOWED_ORIGINS` | website chat | Sites allowed to call the chat, comma-separated. Default `https://matanm98.github.io`. `localhost` is always allowed. |
| `VERIFY_TOKEN` | WhatsApp | **A long random string you make up** (e.g. from a password manager). The same value goes into Meta's webhook settings. There is no default. |
| `APP_SECRET` | WhatsApp | Meta app → *App settings → Basic → App secret*. Used to check that every webhook call really comes from Meta. **Without it the webhook refuses everything.** |
| `WHATSAPP_TOKEN` | WhatsApp | Permanent access token (System User token). |
| `PHONE_NUMBER_ID` | WhatsApp | From *WhatsApp → API Setup*. |
| `OWNER_PHONE` | WhatsApp | Gets a copy of questions the bot can't fully answer. Digits with country code. |
| `CHAT_RATE_PER_MIN` / `CHAT_RATE_PER_DAY` | optional | Per-visitor chat limits. Defaults 20 / 300. |
| `CHAT_GLOBAL_PER_MIN` | optional | Limit for the whole site. Default 120. Protects the Gemini quota. |
| `TRUST_PROXY` | optional | Number of proxies in front of the app, used to find the visitor's IP. Default 1. |
| `GEMINI_MODEL`, `GRAPH_API_VERSION` | optional | Defaults `gemini-2.5-flash`, `v22.0`. |

Put secrets only in Render's **Environment** page. Never commit them.

## Deploy on Render

1. Render → **New → Blueprint** → choose this repository. Render reads `render.yaml`.
2. Fill in the variables marked *sync: false* (`GEMINI_API_KEY`, and the WhatsApp ones if you use WhatsApp).
3. After the deploy, open `https://<your-service>.onrender.com/health`. It shows what is switched on:
   `ai`, `whatsapp.verification`, `whatsapp.signatureCheck`, `whatsapp.sending`.
4. The website already points to `https://travel-by-petal-bot.onrender.com/api/chat` (`js/config.js` → `CHAT_API_URL`).
   If your service URL is different, change it there.

## Connect WhatsApp (optional)

1. https://developers.facebook.com/apps → create a **Business** app → add **WhatsApp**.
2. Copy the **Phone Number ID**, create a **permanent token** (Business settings → System users),
   and copy the **App secret** (App settings → Basic). Put all three in Render, plus a `VERIFY_TOKEN` you invent.
3. WhatsApp → **Configuration → Webhook → Edit**:
   - Callback URL: `https://<your-service>.onrender.com/webhook`
   - Verify token: the same `VERIFY_TOKEN`
   - Subscribe to the **messages** field.
4. Send "שלום" to the business number. You should get the menu.

## How the bot behaves

- Answers in Hebrew, or in English when the message is in English.
- Recognises greetings, the menu numbers 1–5, prices/quotes, flights/hotels, itineraries, existing
  bookings, the 7 destinations, thanks and "who are you". Anything else gets a polite holding reply.
- Questions that need a person are copied to `OWNER_PHONE` together with the sender's name and number.
- Photos, voice notes and files get "I can only read text for now"; the owner gets a copy. Reactions and stickers are ignored.
- It never answers the owner's own number. Duplicate deliveries from Meta are ignored.
- It never quotes prices: prices depend on dates, so it asks for details or points to the trip form.

## Privacy

The logs record only the type of message and the last 3 digits of the phone number, never the message text.
The chat assistant logs only the kind of error, never what the visitor wrote.

## Testing locally

```bash
cd whatsapp-bot && npm ci
GEMINI_API_KEY=... node server.js          # http://localhost:3001/health
```

`/api/chat` accepts calls from `http://localhost:*`, so the site can be served locally and pointed at it.
