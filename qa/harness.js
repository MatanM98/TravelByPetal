// Playwright harness: routes external hosts to local stand-ins so the real
// site runs end-to-end against the local Supabase-compatible stack.
const fs = require('fs'); const path = require('path');
const keys = require('./keys.json');
const PROD_URL = 'https://audtbcwgkaybqvixfjnf.supabase.co';
const PROD_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF1ZHRiY3dna2F5YnF2aXhmam5mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUzNDYzNDYsImV4cCI6MjA5MDkyMjM0Nn0.OlxAEW_3vt5ykzdU9_PIxJGZMC4QM9RIdf7ahVTMW84';
const LOCAL = 'http://127.0.0.1:54321';
const SUPA_UMD = fs.readFileSync(path.join(__dirname, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'));
const PLACEHOLDER = fs.readFileSync(path.join(__dirname, 'placeholder.png'));
const SITE = 'http://127.0.0.1:8080';

async function install(context, opts = {}) {
  const log = { chat: [], gform: [], external: [] };
  // Registered FIRST: later routes take precedence (Playwright runs routes in reverse order).
  // Everything else external (fonts etc.) → let fonts through, block the rest quietly
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost|fonts\.googleapis\.com|fonts\.gstatic\.com)/, r => { log.external.push(r.request().url()); return r.fulfill({ status: 204, body: '' }); });
  await context.route(/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/, r => r.fulfill({ status: 200, contentType: 'application/javascript', body: SUPA_UMD }));
  await context.route(/images\.unsplash\.com/, r => r.fulfill({ status: 200, contentType: 'image/png', body: PLACEHOLDER }));
  await context.route(/www\.gstatic\.com/, r => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="9" fill="#4285F4"/></svg>' }));
  await context.route(/docs\.google\.com\/forms/, r => { log.gform.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }); });
  // Supabase: the site's js/config.js is replaced by a local config, and any request to the prod URL is redirected.
  await context.route(/\/js\/config\.js(\?.*)?$/, async r => {
    const res = await r.fetch(); let body = await res.text();
    body = body.split(PROD_URL).join(LOCAL).split(PROD_ANON).join(keys.anon);
    if (opts.chatUrl) body = body.replace(/https:\/\/travel-by-petal-bot\.onrender\.com\/api\/chat/g, opts.chatUrl);
    return r.fulfill({ status: 200, contentType: 'application/javascript', body });
  });
  await context.route(/audtbcwgkaybqvixfjnf\.supabase\.co/, async r => {
    const req = r.request(); const url = req.url().replace(PROD_URL, LOCAL);
    const headers = { ...req.headers() };
    if (headers.apikey === PROD_ANON) headers.apikey = keys.anon;
    if (headers.authorization === 'Bearer ' + PROD_ANON) headers.authorization = 'Bearer ' + keys.anon;
    try { const res = await r.fetch({ url, headers }); return r.fulfill({ response: res }); }
    catch (e) { return r.abort(); }
  });
  await context.route(/travel-by-petal-bot\.onrender\.com/, async r => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } });
    if (req.method() !== 'POST') { log.warmups = (log.warmups || 0) + 1; return r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: 'ok' }); }
    let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (e) {}
    log.chat.push(body);
    const mode = opts.chatMode || 'ai';
    if (mode === 'down') return r.abort();
    const reply = mode === 'ai' ? (opts.aiReply || 'שלום! **רומא** נהדרת באביב.\nמלאו את טופס בקשת הטיול: https://matanm98.github.io/TravelByPetal/#trip-form <img src=x onerror="window.__xss=1">') : 'fallback';
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(mode === 'ai' ? { reply, ai: true } : { reply, fallback: true }) });
  });
  // Live data APIs (weather / FX) — deterministic stand-ins
  await context.route(/api\.open-meteo\.com/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { temperature_2m: 21.4, relative_humidity_2m: 55, wind_speed_10m: 12.3, weather_code: 2 } }) }));
  await context.route(/open\.er-api\.com/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ result: 'success', time_last_update_unix: Math.floor(Date.now() / 1000), rates: { USD: 0.27, EUR: 0.25, GBP: 0.21, THB: 9.1, AED: 0.99, INR: 22.5, JPY: 41.2, VND: 6900 } }) }));
  return log;
}
function watch(page) {
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  return errors;
}
module.exports = { install, watch, SITE, LOCAL };
