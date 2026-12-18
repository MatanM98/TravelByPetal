// End-to-end test of the admin panel (admin.html + js/admin/*) against the local stack.
// Run from the stack dir:  node smoke-admin.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { install, watch } = require('./harness');
const { sql, newUser, mailsFor, client } = require('./testlib');

const BASE = 'http://127.0.0.1:8080/';
const SHOTS = path.join(__dirname, 'shots', 'admin2');
fs.mkdirSync(SHOTS, { recursive: true });
const out = {}; const fails = [];
const ok = (name, cond, info) => {
  out[name] = cond ? 'PASS' : ('FAIL ' + (info !== undefined ? JSON.stringify(info).slice(0, 700) : ''));
  if (!cond) fails.push(name);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TAG = 'zq' + Date.now().toString(36);
const he = s => /[\u0590-\u05FF]/.test(s || '');

async function until(fn, ms = 6000, step = 150) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { last = await fn(); if (last) return last; await sleep(step); }
  return last;
}
async function modal(page, { text, cancel } = {}) {
  await page.waitForSelector('.tbp-modal', { timeout: 5000 });
  if (text != null) await page.fill('.tbp-modal input', text);
  if (cancel) await page.click('.tbp-modal .tbp-btn-ghost');
  else await page.click('.tbp-modal .tbp-btn-primary, .tbp-modal .tbp-btn-danger');
  await page.waitForSelector('.tbp-modal', { state: 'detached', timeout: 5000 });
}
async function login(page, u) {
  await page.goto(BASE + 'admin.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#lgEmail');
  await page.fill('#lgEmail', u.email); await page.fill('#lgPass', u.password);
  await page.click('#loginBtn');
}
async function waitApp(page) { await page.waitForSelector('#app:not([hidden])', { timeout: 10000 }); await sleep(300); }
async function go(page, hash) {
  await page.evaluate(h => { location.hash = h; }, hash);
  const name = hash.split('/')[0];
  await page.waitForSelector(`section[data-section="${name}"]:not([hidden])`, { timeout: 8000 });
  await sleep(700);
}
const sec = name => `section[data-section="${name}"]`;
async function search(page, name, q) {
  await page.fill(`${sec(name)} [data-slot="q"]`, q);
  await sleep(600);
}
async function noXss(page) {
  return page.evaluate(() => !window.__xss && !document.querySelector('img[src="x"]') && !document.querySelector('script:not([src])[data-x]'));
}
const shot = async (page, name, full) => { await sleep(400); return page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full }); };

(async () => {
  // ---------------- Fixtures ----------------
  const adm = await newUser('zadm', { name: 'פטל QA' });
  const agt = await newUser('zagt', { name: 'Agent Smith' });
  const cus = await newUser('zcus', { name: '<img src=x onerror=window.__xss=1>לקוחה' });
  const unc = await newUser('zunc', { confirm: false, name: 'Unconfirmed ' + TAG });
  await sql(`update public.user_profiles set role='admin' where id=$1`, [adm.id]);
  await sql(`update public.user_profiles set role='agent' where id=$1`, [agt.id]);
  await sql(`update public.user_profiles set phone='0521234567' where id=$1`, [cus.id]);
  const ins = async (q, p) => (await sql(q, p))[0];
  const R1 = await ins(`insert into public.trip_requests (full_name, phone, email, destination, travel_dates, service_type, budget, special_notes, status, user_id)
     values ($1,'052-123-4567',$2,$3,'מאי 2027','טיסה + מלון','10,000 ₪','=HYPERLINK("http://evil.example")','new',$4) returning *`,
    [`${TAG} <script data-x>window.__xss=1</script> דנה`, cus.email, `<img src=x onerror=window.__xss=1>Paris ${TAG}`, cus.id]);
  const R2 = await ins(`insert into public.trip_requests (full_name, phone, email, destination, status, created_at, updated_at)
     values ($1,'0501112222',$2,'Rome','contacted', now()-interval '10 days', now()-interval '9 days') returning *`, [`${TAG} Moshe`, `moshe-${TAG}@example.com`]);
  const R3 = await ins(`insert into public.trip_requests (full_name, phone, email, destination, status) values ($1,'0503334444',$2,'Dubai','booked') returning *`, [`${TAG} Booked`, `booked-${TAG}@example.com`]);
  await ins(`insert into public.trip_requests (full_name, phone, email, destination, status, created_at) values ($1,'0505556666',$2,'London','closed', now()-interval '40 days') returning id`, [`${TAG} Old`, `old-${TAG}@example.com`]);
  const QD = await ins(`insert into public.quotes (customer_name, customer_email, description, items, total_amount, currency, status, request_id, created_at, updated_at)
     values ($1,$2,$3,'[{"description":"x","amount":100}]',100,'ILS','draft',$4, now()-interval '3 days', now()-interval '3 days') returning *`, [`${TAG} Moshe`, `moshe-${TAG}@example.com`, `Draft ${TAG}`, R2.id]);
  const QE = await ins(`insert into public.quotes (customer_name, customer_email, customer_phone, description, items, total_amount, currency, status, valid_until)
     values ($1,$2,'0507778888',$3,'[{"description":"y","amount":900}]',900,'ILS','sent', (now() + interval '1 day')::date) returning *`, [`${TAG} Soon`, `soon-${TAG}@example.com`, `Soon ${TAG}`]);
  const QX = await ins(`insert into public.quotes (customer_name, customer_email, description, items, total_amount, currency, status, valid_until)
     values ($1,$2,$3,'[]',500,'USD','sent', (now() - interval '2 days')::date) returning *`, [`${TAG} Expired`, `exp-${TAG}@example.com`, `Expired ${TAG}`]);
  // analytics: two home-page paths (must merge), a destination slug (must show its title), a UTM source, an old row (purge)
  for (let i = 0; i < 6; i++) await sql(`insert into public.analytics_events (event_type, page, session_id, visitor_id, event_data) values ('page_view','/TravelByPetal/',$1,$2,$3)`,
    [`${TAG}-s${i % 3}`, `${TAG}-v${i % 3}`, { device: 'mobile', lang: 'he', referrer_host: 'instagram.com', utm_source: TAG }]);
  for (let i = 0; i < 3; i++) await sql(`insert into public.analytics_events (event_type, page, session_id, visitor_id, event_data) values ('page_view','/TravelByPetal/index.html',$1,$2,$3)`,
    [`${TAG}-s9`, `${TAG}-v9`, { device: 'desktop', lang: 'en' }]);
  for (let i = 0; i < 2; i++) await sql(`insert into public.analytics_events (event_type, page, session_id, visitor_id, event_data) values ('dest_click','/TravelByPetal/',$1,$2,$3)`,
    [`${TAG}-s1`, `${TAG}-v1`, { destination: 'dubai' }]);
  await sql(`insert into public.analytics_events (event_type, page, session_id, visitor_id, event_data, created_at) values ('page_view','/TravelByPetal/',$1,$1,'{}', now()-interval '400 days')`, [`${TAG}-old`]);
  await sql(`insert into public.chatbot_logs (session_id, user_message, bot_response, was_ai, lang) values
     ($1, $2, '**רומא** מעולה. פרטים: https://example.com/rome', true, 'he'),
     ($1, 'ועוד שאלה ' || $3, 'בשמחה', true, 'he'),
     ($4, 'hello ' || $3, 'fallback answer', false, 'en')`,
    [`${TAG}-c1`, `כמה עולה ${TAG} <img src=x onerror=window.__xss=1>`, TAG, `${TAG}-c2`]);

  const browser = await chromium.launch();
  const allErrors = [];

  // ================= A. Gate =================
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await install(ctx, {});
    const page = await ctx.newPage(); const errs = watch(page);
    try {
      await page.goto(BASE + 'admin.html', { waitUntil: 'networkidle' });
      await page.waitForSelector('#lgEmail');
      ok('gate_login_shown', await page.isVisible('#loginBtn') && !(await page.isVisible('#app')));
      ok('gate_title', /ניהול/.test(await page.title()), await page.title());
      await page.click('#loginBtn'); await sleep(300);
      ok('gate_empty_login_msg', he(await page.textContent('#loginMsg')), await page.textContent('#loginMsg'));
      await page.fill('#lgEmail', adm.email); await page.fill('#lgPass', 'wrong-password');
      await page.click('#loginBtn');
      const bad = await until(async () => { const t = await page.textContent('#loginMsg'); return t && t.length > 3 ? t : null; });
      ok('gate_bad_password_hebrew', he(bad), bad);
      // password visibility toggle
      const typeBefore = await page.getAttribute('#lgPass', 'type');
      await page.click('[data-gate="pw"]');
      ok('gate_pw_toggle', typeBefore === 'password' && (await page.getAttribute('#lgPass', 'type')) === 'text');
      // customer → no access
      await page.fill('#lgEmail', cus.email); await page.fill('#lgPass', cus.password); await page.click('#loginBtn');
      await page.waitForSelector('text=אין הרשאת גישה', { timeout: 8000 });
      ok('gate_customer_no_access', !(await page.isVisible('#app')) && !(await page.isVisible('#bootstrapSql')));
      ok('gate_xss_safe_customer', await noXss(page));
      // no admin yet → bootstrap SQL for this account
      const demoted = (await sql(`update public.user_profiles set role='customer' where role='admin' returning id`)).map(r => r.id);
      try {
        await page.click('[data-gate="recheck"]');
        await page.waitForSelector('#bootstrapSql', { timeout: 8000 });
        const sqlTxt = await page.textContent('#bootstrapSql');
        ok('gate_bootstrap_sql', sqlTxt.includes(cus.email) && /role = 'admin'/.test(sqlTxt), sqlTxt);
      } finally {
        await sql(`update public.user_profiles set role='admin' where id = any($1::uuid[])`, [demoted]);
      }
      await page.click('[data-gate="logout"]');
      await page.waitForSelector('#lgEmail', { timeout: 8000 });
      ok('gate_logout_back_to_login', true);
      // forgot password
      const before = mailsFor(adm.email).length;
      await page.click('[data-gate="forgot"]');
      await page.waitForSelector('#fgEmail');
      await page.fill('#fgEmail', adm.email); await page.click('#fgBtn');
      const sent = await until(() => mailsFor(adm.email).length > before, 8000);
      ok('gate_forgot_sends_mail', !!sent && he(await page.textContent('#fgMsg')), await page.textContent('#fgMsg'));
    } catch (e) { ok('gate_phase_crash', false, e.message); }
    allErrors.push(...errs.map(e => 'gate: ' + e));
    await ctx.close();
  }

  // ================= B–K. Admin desktop =================
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  await install(ctx, {});
  const page = await ctx.newPage(); const errs = watch(page);
  let sentQuote = null;
  try {
    await login(page, adm); await waitApp(page);
    ok('admin_enters_app', await page.isVisible('#app'));
    ok('admin_no_track_set', (await page.evaluate(() => localStorage.getItem('tbp_no_track'))) === '1');

    // ---------- Overview ----------
    await go(page, 'overview');
    ok('ov_title', (await page.textContent('#pageTitle')).trim() === 'סקירה כללית');
    ok('ov_greeting_name', /פטל/.test(await page.textContent(sec('overview'))));
    ok('ov_kpis', (await page.$$(`${sec('overview')} .kpi`)).length === 5);
    const attn = await page.textContent(`${sec('overview')} .attn`).catch(() => '');
    ok('ov_attention_new', /בקש(ה|ות) טיול חדש/.test(attn), attn.slice(0, 200));
    ok('ov_attention_soon', /יפוג/.test(attn), attn.slice(0, 400));
    ok('ov_attention_drafts', /טיוט/.test(attn), attn.slice(0, 400));
    ok('ov_chart', !!(await page.$(`${sec('overview')} .chart svg`)));
    ok('ov_xss', await noXss(page));
    // attention item → filtered quotes list ("soon")
    const soonBtn = await page.$(`${sec('overview')} .attn li:has-text("יפוג") [data-act="attn"]`);
    if (soonBtn) {
      await soonBtn.click(); await sleep(900);
      const h = await page.evaluate(() => location.hash);
      const pressed = await page.getAttribute(`${sec('quotes')} .chip[data-val="soon"]`, 'aria-pressed').catch(e => 'ERR ' + e.message.slice(0, 80));
      ok('ov_attn_soon_navigates', h === '#quotes' && pressed === 'true', { h, pressed });
      await search(page, 'quotes', TAG);
      const rows = await page.$$eval(`${sec('quotes')} tbody tr`, trs => trs.map(t => t.textContent));
      ok('quotes_soon_filter', rows.length === 1 && rows[0].includes('Soon ' + TAG), rows);
      await search(page, 'quotes', '');
    } else ok('ov_attn_soon_navigates', false, 'no soon attention item');

    // ---------- Requests ----------
    await go(page, 'requests');
    await search(page, 'requests', TAG);
    let rows = await page.$$(`${sec('requests')} tbody tr`);
    ok('req_search_tag', rows.length === 4, rows.length);
    await page.click(`${sec('requests')} [data-act="status-filter"][data-val="new"]`); await sleep(300);
    rows = await page.$$(`${sec('requests')} tbody tr`);
    ok('req_chip_new', rows.length === 1, rows.length);
    const pressed = await page.$$eval(`${sec('requests')} .chip`, cs => cs.map(c => c.getAttribute('aria-pressed')));
    ok('req_chip_aria_pressed', pressed.filter(p => p === 'true').length === 1 && pressed.every(p => p === 'true' || p === 'false'), pressed);
    const r1text = await page.textContent(`${sec('requests')} tr[data-open="${R1.id}"]`);
    ok('req_xss_as_text', r1text.includes('<script data-x>') && r1text.includes('<img src=x'), r1text.slice(0, 200));
    ok('req_xss_safe', await noXss(page));
    await page.click(`${sec('requests')} [data-act="status-filter"][data-val=""]`); await sleep(200);
    await search(page, 'requests', 'no-such-thing-' + TAG);
    ok('req_empty_state', !!(await page.$(`${sec('requests')} [data-act="clear-filters"]`)));
    await page.click(`${sec('requests')} [data-act="clear-filters"]`); await sleep(300);
    ok('req_clear_filters', (await page.inputValue(`${sec('requests')} [data-slot="q"]`)) === '' && (await page.$$(`${sec('requests')} tbody tr`)).length > 4);
    // email cell is one clipped line
    const em = await page.$eval(`${sec('requests')} tr[data-open="${R1.id}"] .em`, e => ({ h: e.getBoundingClientRect().height, ws: getComputedStyle(e).whiteSpace }));
    ok('req_email_one_line', em.h < 24 && em.ws === 'nowrap', em);
    // inline status + undo
    await search(page, 'requests', TAG);
    await page.selectOption(`${sec('requests')} select[data-act="row-status"][data-id="${R2.id}"]`, 'quoted');
    ok('req_row_status_db', await until(async () => (await sql(`select status from trip_requests where id=$1`, [R2.id]))[0].status === 'quoted'));
    await page.click('.tbp-toast .tbp-toast-action');
    ok('req_status_undo_db', await until(async () => (await sql(`select status from trip_requests where id=$1`, [R2.id]))[0].status === 'contacted'));
    // drawer via row click
    await page.click(`${sec('requests')} tr[data-open="${R1.id}"] td.primary`);
    await page.waitForSelector('.drawer');
    ok('req_drawer_hash', (await page.evaluate(() => location.hash)) === '#requests/' + R1.id);
    ok('req_drawer_title', (await page.textContent('#drawerTitle')).includes(TAG));
    ok('req_drawer_wa', !!(await page.$('.drawer a[href*="wa.me/972521234567"]')));
    ok('req_drawer_user_link', !!(await page.$(`.drawer a[href="#users/${cus.id}"]`)));
    ok('req_drawer_xss_safe', await noXss(page));
    ok('req_drawer_ltr_aligned', (await page.$eval('.drawer dd.ltr', e => getComputedStyle(e).textAlign)) === 'right');
    await shot(page, 'requests-drawer');
    // notes: dirty guard, then Ctrl+Enter save
    await page.fill('#drNotes', 'הערה QA ' + TAG);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.tbp-modal');
    ok('req_dirty_guard', (await page.textContent('.tbp-modal')).includes('לסגור בלי לשמור'));
    await modal(page, { cancel: true });
    ok('req_drawer_still_open', await page.isVisible('.drawer'));
    await page.focus('#drNotes'); await page.keyboard.press('Control+Enter');
    ok('req_notes_saved_ui', !!(await until(async () => /נשמר/.test(await page.textContent('#drNotesState')))));
    ok('req_notes_saved_db', (await sql(`select admin_notes from trip_requests where id=$1`, [R1.id]))[0].admin_notes === 'הערה QA ' + TAG);
    // drawer status
    await page.selectOption('#drStatus', 'contacted');
    ok('req_drawer_status_db', await until(async () => (await sql(`select status from trip_requests where id=$1`, [R1.id]))[0].status === 'contacted'));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.drawer', { state: 'detached' });
    ok('req_drawer_closed_hash', (await page.evaluate(() => location.hash)) === '#requests');
    ok('req_row_synced', (await page.inputValue(`select[data-act="row-status"][data-id="${R1.id}"]`)) === 'contacted');
    // deep link + back button
    await page.evaluate(id => { location.hash = 'requests/' + id; }, R3.id);
    await page.waitForSelector('.drawer'); await sleep(300);
    ok('req_deeplink', (await page.textContent('#drawerTitle')).includes('Booked'));
    await page.goBack(); await sleep(700);
    ok('req_back_closes_drawer', !(await page.$('.drawer')) && (await page.evaluate(() => location.hash)) === '#requests');
    // CSV
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`${sec('requests')} [data-act="csv"]`)]);
    const csv = fs.readFileSync(await dl.path(), 'utf8');
    ok('req_csv_bom', csv.charCodeAt(0) === 0xFEFF);
    ok('req_csv_formula_guard', csv.includes(`'=HYPERLINK`) && !/(^|,)"?=HYPERLINK/m.test(csv), csv.slice(0, 300));
    ok('req_csv_hebrew_header', he(csv.split('\n')[0]));
    // quote from request
    await page.evaluate(id => { location.hash = 'requests/' + id; }, R1.id);
    await page.waitForSelector('.drawer [data-act="make-quote"]');
    await page.click('.drawer [data-act="make-quote"]');
    await page.waitForSelector('#qForm');
    ok('quote_prefill', (await page.inputValue('#qName')).includes(TAG) && (await page.inputValue('#qEmail')) === cus.email && (await page.inputValue('#qReq')) === R1.id);
    await page.click('.drawer [data-act="q-send"]'); await sleep(200);
    ok('quote_send_needs_items', he(await page.textContent('#qMsg')), await page.textContent('#qMsg'));
    await page.fill('#qItems [data-row]:nth-child(1) .desc', 'טיסות');
    await page.fill('#qItems [data-row]:nth-child(1) .amt', '3000');
    await page.focus('#qItems [data-row]:nth-child(1) .amt'); await page.keyboard.press('Enter');
    ok('quote_enter_adds_row', (await page.$$('#qItems [data-row]')).length === 2);
    await page.keyboard.type('מלון');
    await page.fill('#qItems [data-row]:nth-child(2) .amt', '4500.5');
    ok('quote_total', (await page.textContent('#qTotal')).trim() === '₪7,500.50', await page.textContent('#qTotal'));
    await page.click('.drawer [data-act="q-send"]');
    await page.waitForSelector('#qShare', { timeout: 8000 });
    ok('quote_share_panel', (await page.textContent('#qShare')).includes('נשלחה') && !(await page.$('#qForm')));
    ok('quote_share_wa', !!(await page.$('#qShare a[href*="wa.me/972521234567"]')));
    ok('quote_share_has_account', !!(await page.$('#qShare .pill.ok')));
    sentQuote = await until(async () => (await sql(`select * from quotes where request_id=$1 and status='sent'`, [R1.id]))[0]);
    ok('quote_db_sent', !!sentQuote && Number(sentQuote.total_amount) === 7500.5 && sentQuote.created_by === adm.id && sentQuote.items.length === 2, sentQuote);
    ok('quote_request_quoted', await until(async () => (await sql(`select status from trip_requests where id=$1`, [R1.id]))[0].status === 'quoted'));
    await shot(page, 'quote-share');
    await page.click('.drawer [data-drawer-close]:has-text("סיום")');
    await page.waitForSelector('.drawer', { state: 'detached' });
    ok('quote_done_closes', true);

    // ---------- Quotes ----------
    await go(page, 'quotes');
    ok('quotes_kpis_k4', !!(await page.$(`${sec('quotes')} .kpis.k4`)) && (await page.$$(`${sec('quotes')} .kpi`)).length === 4);
    await page.click(`${sec('quotes')} .chip[data-val=""]`); await sleep(200);
    await search(page, 'quotes', TAG);
    const qrows = await page.$$(`${sec('quotes')} tbody tr`);
    ok('quotes_search', qrows.length === 4, qrows.length);
    await page.click(`${sec('quotes')} .chip[data-val="expired"]`); await sleep(300);
    const exp = await page.$$eval(`${sec('quotes')} tbody tr`, trs => trs.map(t => t.textContent));
    ok('quotes_expired_filter', exp.length === 1 && exp[0].includes('Expired ' + TAG), exp);
    await page.click(`${sec('quotes')} .chip[data-val=""]`); await sleep(200);
    // manual accept → request booked
    await page.evaluate(id => { location.hash = 'quotes/' + id; }, sentQuote.id);
    await page.waitForSelector('#qStatus');
    await page.selectOption('#qStatus', 'accepted');
    await page.click('.drawer [data-act="q-save"]');
    ok('quote_manual_accept_db', await until(async () => (await sql(`select status from quotes where id=$1`, [sentQuote.id]))[0].status === 'accepted'));
    ok('quote_accept_books_request', await until(async () => (await sql(`select status from trip_requests where id=$1`, [R1.id]))[0].status === 'booked'));
    await page.waitForSelector('.drawer', { state: 'detached' });
    // duplicate + delete
    await page.evaluate(id => { location.hash = 'quotes/' + id; }, sentQuote.id);
    await page.waitForSelector('.drawer [data-act="q-dup"]');
    await page.click('.drawer [data-act="q-dup"]');
    const dup = await until(async () => (await sql(`select * from quotes where request_id=$1 and status='draft'`, [R1.id]))[0]);
    ok('quote_duplicate_db', !!dup && Number(dup.total_amount) === 7500.5);
    await until(async () => (await page.evaluate(() => location.hash)) === '#quotes/' + (dup && dup.id));
    await page.waitForSelector('.drawer [data-act="q-delete"]');
    ok('quote_duplicate_opens', (await page.evaluate(() => location.hash)) === '#quotes/' + dup.id);
    await page.click('.drawer [data-act="q-delete"]'); await modal(page);
    ok('quote_delete_db', await until(async () => (await sql(`select count(*)::int c from quotes where id=$1`, [dup.id]))[0].c === 0));
    // new quote: validation + dirty guard
    await page.waitForSelector('.drawer', { state: 'detached' });
    await page.click(`${sec('quotes')} .toolbar [data-act="new"]`);
    await page.waitForSelector('#qForm');
    await page.click('.drawer [data-act="q-save"]'); await sleep(200);
    ok('quote_new_validation', he(await page.textContent('#qMsg')) && (await page.getAttribute('#qName', 'aria-invalid')) === 'true');
    await page.fill('#qName', 'Walk-in ' + TAG); await page.fill('#qEmail', 'Walkin-' + TAG + '@Example.com'); await page.fill('#qDesc', 'Draft walk-in ' + TAG);
    await page.click('.drawer [data-act="q-save"]');
    const walk = await until(async () => (await sql(`select * from quotes where description=$1`, ['Draft walk-in ' + TAG]))[0]);
    ok('quote_draft_saved', !!walk && walk.status === 'draft' && walk.customer_email === ('walkin-' + TAG + '@example.com'), walk);
    await page.waitForSelector('.drawer', { state: 'detached' });
    await page.click(`${sec('quotes')} .toolbar [data-act="new"]`);
    await page.waitForSelector('#qForm');
    await page.fill('#qName', 'Unsaved');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.tbp-modal'); await modal(page);
    await page.waitForSelector('.drawer', { state: 'detached' });
    ok('quote_dirty_close', (await sql(`select count(*)::int c from quotes where customer_name='Unsaved'`))[0].c === 0);
    ok('quotes_xss_safe', await noXss(page));

    // ---------- Users ----------
    await go(page, 'users');
    ok('users_kpis_k6', (await page.$$(`${sec('users')} .kpis.k6 .kpi`)).length === 6);
    await search(page, 'users', cus.email);
    let urows = await page.$$(`${sec('users')} tbody tr`);
    ok('users_search', urows.length === 1, urows.length);
    ok('users_xss_text', (await page.textContent(`${sec('users')} tbody`)).includes('<img src=x') && await noXss(page));
    await page.click(`${sec('users')} tbody tr td.primary`);
    await page.waitForSelector('.drawer [data-slot="u-req"] .mini-list, .drawer [data-slot="u-req"] p', { timeout: 8000 });
    await sleep(500);
    ok('users_related_request', !!(await page.$(`.drawer [data-slot="u-req"] a[href="#requests/${R1.id}"]`)));
    ok('users_related_quote', !!(await page.$(`.drawer [data-slot="u-quotes"] a[href="#quotes/${sentQuote.id}"]`)));
    await shot(page, 'users-drawer');
    // role change
    await page.selectOption('#uRole', 'agent'); await page.click('.drawer [data-act="u-role"]'); await modal(page);
    ok('users_role_db', await until(async () => (await sql(`select role from user_profiles where id=$1`, [cus.id]))[0].role === 'agent'));
    await sleep(300);
    await page.selectOption('#uRole', 'customer'); await page.click('.drawer [data-act="u-role"]'); await modal(page);
    ok('users_role_back_db', await until(async () => (await sql(`select role from user_profiles where id=$1`, [cus.id]))[0].role === 'customer'));
    // ban / unban
    await sleep(300);
    await page.click('.drawer [data-act="u-ban"]'); await modal(page);
    ok('users_ban_db', await until(async () => !!(await sql(`select banned_until from auth.users where id=$1`, [cus.id]))[0].banned_until));
    const banLogin = await client().auth.signInWithPassword({ email: cus.email, password: cus.password });
    ok('users_banned_cannot_login', !!banLogin.error, banLogin.error && banLogin.error.message);
    await sleep(300);
    await page.click('.drawer [data-act="u-ban"]'); await modal(page);
    ok('users_unban_db', await until(async () => !(await sql(`select banned_until from auth.users where id=$1`, [cus.id]))[0].banned_until));
    // reset password mail
    const resetBefore = mailsFor(cus.email).length;
    await page.click('.drawer [data-act="u-reset"]'); await modal(page);
    ok('users_reset_mail', !!(await until(() => mailsFor(cus.email).length > resetBefore, 8000)));
    await page.keyboard.press('Escape'); await page.waitForSelector('.drawer', { state: 'detached' });
    // unconfirmed: resend + delete (requires typing)
    await search(page, 'users', unc.email);
    ok('users_unconfirmed_pill', /לא אימת/.test(await page.textContent(`${sec('users')} tbody`)));
    await page.click(`${sec('users')} tbody tr td.primary`);
    await page.waitForSelector('.drawer [data-act="u-resend"]');
    const resendBefore = mailsFor(unc.email).length;
    await page.click('.drawer [data-act="u-resend"]');
    ok('users_resend_mail', !!(await until(() => mailsFor(unc.email).length > resendBefore, 8000)));
    await page.click('.drawer [data-act="u-delete"]');
    await page.waitForSelector('.tbp-modal input');
    ok('users_delete_requires_text', await page.isDisabled('.tbp-modal .tbp-btn-danger'));
    await modal(page, { text: 'מחיקה' });
    ok('users_delete_db', await until(async () => (await sql(`select count(*)::int c from auth.users where id=$1`, [unc.id]))[0].c === 0));
    // own account: no block/delete
    await search(page, 'users', adm.email);
    await page.click(`${sec('users')} tbody tr td.primary`);
    await page.waitForSelector('.drawer #uRole');
    ok('users_self_protected', !(await page.$('.drawer [data-act="u-ban"]')) && !(await page.$('.drawer [data-act="u-delete"]')));
    await page.keyboard.press('Escape'); await page.waitForSelector('.drawer', { state: 'detached' });
    // KPI filter
    await search(page, 'users', '');
    await page.click(`${sec('users')} .kpi[data-filter="staff"]`); await sleep(300);
    const roles = await page.$$eval(`${sec('users')} tbody tr`, trs => trs.map(t => t.textContent));
    ok('users_kpi_staff_filter', roles.length > 0 && roles.every(t => /מנהל|נציג/.test(t)), roles.length);

    // ---------- Analytics ----------
    await go(page, 'analytics');
    await page.waitForSelector(`${sec('analytics')} .kpis.k4 .kpi`);
    await sleep(500);
    ok('an_kpis', (await page.$$(`${sec('analytics')} .kpi`)).length === 8);
    const barW = await page.$$eval(`${sec('analytics')} .rank .rb`, bs => bs.map(b => b.getBoundingClientRect().width));
    ok('an_rank_bars_visible', barW.length > 5 && barW.every(w => w > 1), barW.slice(0, 8));
    const pageLabels = await page.$$eval(`${sec('analytics')} .panel`, ps => {
      const p = ps.find(x => /עמודים נצפים/.test(x.querySelector('h2') ? x.querySelector('h2').textContent : ''));
      return p ? Array.from(p.querySelectorAll('.rank .rl')).map(x => x.textContent) : null;
    });
    ok('an_home_merged', pageLabels && pageLabels.filter(l => l === 'דף הבית').length === 1, pageLabels);
    const anText = await page.textContent(sec('analytics'));
    ok('an_dest_title', anText.includes('דובאי') && !/\bdubai\b/.test(anText), 'dest');
    ok('an_utm', anText.includes(TAG));
    ok('an_referrer', anText.includes('instagram.com'));
    ok('an_three_charts', (await page.$$(`${sec('analytics')} .chart svg`)).length === 3);
    const hourLabels = await page.$$eval(`${sec('analytics')} [data-chart="hours"] svg text[text-anchor="middle"]`, ts => ts.map(t => t.textContent));
    ok('an_hours_ticks', JSON.stringify(hourLabels) === JSON.stringify(['00', '04', '08', '12', '16', '20']), hourLabels);
    await page.focus(`${sec('analytics')} [data-chart="traffic"] svg`);
    await page.keyboard.press('End');
    await sleep(200);
    const tip = await page.$eval(`${sec('analytics')} [data-chart="traffic"] .chart-tip`, t => !t.hidden && t.textContent);
    const live = await page.evaluate(() => (document.getElementById('chartLive') || {}).textContent || '');
    ok('an_keyboard_announce', /מבקרים/.test(live), live);
    ok('an_keyboard_tooltip', !!tip && /מבקרים/.test(tip), tip);
    await page.click(`${sec('analytics')} .chart-table summary >> nth=0`);
    ok('an_table_view', (await page.$$(`${sec('analytics')} .chart-table[open] tbody tr`)).length >= 7);
    await page.click(`${sec('analytics')} [data-days="7"]`); await sleep(1200);
    ok('an_period_switch', (await page.getAttribute(`${sec('analytics')} [data-days="7"]`, 'aria-pressed')) === 'true' && (await page.$$(`${sec('analytics')} [data-chart="traffic"] svg`)).length === 1);
    await shot(page, 'analytics', true);

    // ---------- Chat ----------
    await go(page, 'chat');
    ok('chat_kpis_k3', (await page.$$(`${sec('chat')} .kpis.k3 .kpi`)).length === 3);
    await search(page, 'chat', TAG);
    const convos = await page.$$(`${sec('chat')} [data-convo]`);
    ok('chat_search', convos.length === 2, convos.length);
    ok('chat_singular', /הודעה אחת/.test(await page.textContent(`${sec('chat')} .convo-list`)));
    await page.click(`${sec('chat')} [data-convo="${TAG}-c1"]`); await sleep(400);
    const pane = await page.textContent(sec('chat'));
    ok('chat_user_text_escaped', pane.includes('<img src=x') && await noXss(page));
    ok('chat_bot_rich', !!(await page.$(`${sec('chat')} .bubble.bot strong`)) && !!(await page.$(`${sec('chat')} .bubble.bot a[rel~="noopener"]`)));
    await shot(page, 'chat');
    await page.click(`${sec('chat')} [data-act="del-convo"]`); await modal(page);
    ok('chat_delete_db', await until(async () => (await sql(`select count(*)::int c from chatbot_logs where session_id=$1`, [`${TAG}-c1`]))[0].c === 0));

    // ---------- Content: destinations ----------
    await go(page, 'destinations');
    const moves = await page.$$eval(`${sec('destinations')} [data-act="move"]`, bs => bs.map(b => b.disabled));
    ok('dest_move_edges_disabled', moves.length >= 4 && moves[0] === true && moves[moves.length - 1] === true && moves.filter(Boolean).length === 2, moves);
    await page.click(`${sec('destinations')} .toolbar [data-act="new"]`);
    await page.waitForSelector('#cForm');
    await page.fill('#cForm [name="title_he"]', 'יעד QA');
    await page.fill('#cForm [name="title_en"]', 'QA Land ' + TAG);
    await page.click('#cForm [data-act="slugify"]');
    ok('dest_slugify', (await page.inputValue('#cForm [name="slug"]')) === ('qa-land-' + TAG).toLowerCase(), await page.inputValue('#cForm [name="slug"]'));
    await page.fill('#cForm [name="tag_he"]', 'בדיקה'); await page.fill('#cForm [name="tag_en"]', 'Test');
    await page.fill('#cForm [name="image_url"]', 'http://insecure.example.com/a.jpg');
    await page.click('.drawer [data-act="c-save"]'); await sleep(250);
    ok('dest_https_required', he(await page.textContent('#cMsg')) && (await page.getAttribute('#cForm [name="image_url"]', 'aria-invalid')) === 'true', await page.textContent('#cMsg'));
    await page.fill('#cForm [name="image_url"]', 'https://images.unsplash.com/photo-1?w=800');
    await page.fill('#cForm [name="slug"]', 'dubai');
    await page.click('.drawer [data-act="c-save"]'); await sleep(900);
    ok('dest_dup_slug_error', (await page.getAttribute('#cForm [name="slug"]', 'aria-invalid')) === 'true' && he(await page.textContent('#cMsg')), await page.textContent('#cMsg'));
    await page.fill('#cForm [name="slug"]', ('qa-land-' + TAG).toLowerCase());
    await page.click('.drawer [data-act="c-save"]');
    const dest = await until(async () => (await sql(`select * from destinations where slug=$1`, [('qa-land-' + TAG).toLowerCase()]))[0]);
    ok('dest_saved_db', !!dest && dest.title_he === 'יעד QA', dest);
    await page.waitForSelector('.drawer', { state: 'detached' });
    const maxSort = (await sql(`select max(sort_order) m from destinations where id<>$1`, [dest.id]))[0].m;
    ok('dest_sort_last', dest.sort_order > maxSort, [dest.sort_order, maxSort]);
    const wasActive = dest.is_active;
    await page.click(`${sec('destinations')} label.switch:has([data-act="visible"][data-id="${dest.id}"])`);
    ok('dest_toggle_db', await until(async () => (await sql(`select is_active from destinations where id=$1`, [dest.id]))[0].is_active === !wasActive));
    const order = async () => (await sql(`select id from destinations order by sort_order, created_at desc`)).map(r => r.id);
    const before = await order();
    const actBefore = (await sql(`select max(id)::bigint m from activity_log`))[0].m;
    await page.click(`${sec('destinations')} [data-act="move"][data-dir="-1"][data-id="${dest.id}"]`);
    ok('dest_move_db', await until(async () => (await order()).indexOf(dest.id) === before.indexOf(dest.id) - 1), before.indexOf(dest.id));
    const tens = (await sql(`select array_agg(sort_order order by sort_order) a from destinations`))[0].a;
    ok('dest_move_renumbered', tens.every((v, k) => v === (k + 1) * 10), tens);
    const newActs = await sql(`select action from activity_log where id > $1`, [actBefore]);
    ok('dest_move_single_log', newActs.length === 1 && newActs[0].action === 'content.reorder', newActs);
    await page.click(`${sec('destinations')} [data-act="delete"][data-id="${dest.id}"]`); await modal(page);
    ok('dest_delete_db', await until(async () => (await sql(`select count(*)::int c from destinations where id=$1`, [dest.id]))[0].c === 0));

    // ---------- Content: testimonials ----------
    await go(page, 'testimonials');
    await page.click(`${sec('testimonials')} .toolbar [data-act="new"]`);
    await page.waitForSelector('#cForm');
    await page.fill('#cForm [name="author_name"]', 'Noa Levi');
    await page.fill('#cForm [name="review_text"]', 'שירות מעולה ' + TAG);
    await page.click('.drawer [data-act="c-save"]');
    const tst = await until(async () => (await sql(`select * from testimonials where review_text=$1`, ['שירות מעולה ' + TAG]))[0]);
    ok('test_saved_initials', !!tst && tst.author_initials === 'NL' && tst.stars === 5, tst);
    await page.waitForSelector('.drawer', { state: 'detached' });
    await page.click(`${sec('testimonials')} [data-act="delete"][data-id="${tst.id}"]`); await modal(page);
    ok('test_delete_db', await until(async () => (await sql(`select count(*)::int c from testimonials where id=$1`, [tst.id]))[0].c === 0));

    // ---------- Content: blog ----------
    await go(page, 'blog');
    await page.click(`${sec('blog')} [data-act="new"] >> nth=0`);
    await page.waitForSelector('#cForm');
    await page.fill('#cForm [name="title_he"]', 'פוסט QA');
    await page.fill('#cForm [name="title_en"]', 'QA Post ' + TAG);
    await page.click('#cForm [data-act="slugify"]');
    const slug = ('qa-post-' + TAG).toLowerCase();
    await page.fill('#cForm [name="content_he"]', 'תוכן **מודגש** ' + TAG);
    await page.click('.drawer [data-act="c-save"]');
    let post = await until(async () => (await sql(`select * from blog_posts where slug=$1`, [slug]))[0]);
    ok('blog_draft_saved', !!post && post.is_published === false && !post.published_at, post);
    await page.waitForSelector('.drawer', { state: 'detached' });
    // preview draft as staff
    const prevHref = await page.getAttribute(`${sec('blog')} a[href*="slug=${slug}"]`, 'href');
    ok('blog_preview_link', /preview=1/.test(prevHref || ''), prevHref);
    const pv = await ctx.newPage(); const pvErrs = watch(pv);
    await pv.goto(BASE + prevHref, { waitUntil: 'networkidle' }); await sleep(800);
    const pvText = await pv.textContent('body');
    ok('blog_preview_draft_visible', pvText.includes('פוסט QA') && /טיוטה|לא פורסם/.test(pvText), pvText.slice(0, 300));
    allErrors.push(...pvErrs.map(e => 'preview: ' + e));
    await pv.close();
    // publish via the switch → published_at set; edit keeps it
    await page.click(`${sec('blog')} label.switch:has([data-act="visible"][data-id="${post.id}"])`);
    post = await until(async () => { const p = (await sql(`select * from blog_posts where id=$1`, [post.id]))[0]; return p.is_published ? p : null; });
    ok('blog_publish_sets_date', !!post && !!post.published_at);
    const pubAt = post && String(post.published_at);
    await page.click(`${sec('blog')} [data-act="edit"][data-id="${post.id}"]`);
    await page.waitForSelector('#cForm');
    await page.fill('#cForm [name="excerpt_he"]', 'תקציר ' + TAG);
    await page.click('.drawer [data-act="c-save"]');
    const post2 = await until(async () => { const p = (await sql(`select * from blog_posts where id=$1`, [post.id]))[0]; return p.excerpt_he ? p : null; });
    ok('blog_edit_keeps_date', !!post2 && String(post2.published_at) === pubAt);
    await page.waitForSelector('.drawer', { state: 'detached' });
    await page.click(`${sec('blog')} [data-act="delete"][data-id="${post.id}"]`); await modal(page);
    ok('blog_delete_db', await until(async () => (await sql(`select count(*)::int c from blog_posts where id=$1`, [post.id]))[0].c === 0));

    // ---------- Settings ----------
    await go(page, 'settings');
    ok('set_two_stacks', (await page.$$(`${sec('settings')} .stack`)).length === 2);
    const checks = await until(async () => {
      const c = await page.$$eval(`${sec('settings')} [data-check]`, els => Object.fromEntries(els.map(e => [e.getAttribute('data-check'), e.textContent.trim()])));
      return c.chat && !/בודק/.test(c.chat) ? c : null;
    }, 12000);
    ok('set_checks', checks && /מחובר/.test(checks.db) && /מותקן/.test(checks.upgrade) && /פעיל/.test(checks.log) && /פעיל/.test(checks.chat), checks);
    await page.click(`${sec('settings')} label.switch:has([data-act="no-track"])`);
    ok('set_no_track_off', (await page.evaluate(() => localStorage.getItem('tbp_no_track'))) === '0');
    await page.click(`${sec('settings')} label.switch:has([data-act="no-track"])`);
    ok('set_no_track_on', (await page.evaluate(() => localStorage.getItem('tbp_no_track'))) === '1');
    await page.fill('#pwNew', 'short'); await page.fill('#pwNew2', 'short'); await page.click('#pwForm [type="submit"]');
    ok('set_pw_short', /8/.test(await page.textContent('#pwMsg')));
    await page.fill('#pwNew', 'newpass123'); await page.fill('#pwNew2', 'newpass124'); await page.click('#pwForm [type="submit"]');
    ok('set_pw_mismatch', /לא תואמות/.test(await page.textContent('#pwMsg')));
    await page.fill('#pwNew2', 'newpass123'); await page.click('#pwForm [type="submit"]');
    ok('set_pw_changed_ui', !!(await until(async () => /עודכנה/.test(await page.textContent('#pwMsg')))));
    const relog = await client().auth.signInWithPassword({ email: adm.email, password: 'newpass123' });
    ok('set_pw_changed_login', !relog.error, relog.error && relog.error.message);
    adm.password = 'newpass123';
    await page.waitForSelector(`${sec('settings')} [data-slot="data-stats"] .status-list`);
    await page.selectOption('#purgeMonths', '6');
    await page.click(`${sec('settings')} [data-act="purge"]`); await modal(page);
    ok('set_purge_old_gone', await until(async () => (await sql(`select count(*)::int c from analytics_events where session_id=$1`, [`${TAG}-old`]))[0].c === 0));
    ok('set_purge_recent_kept', (await sql(`select count(*)::int c from analytics_events where session_id like $1`, [`${TAG}-s%`]))[0].c >= 9);
    await shot(page, 'settings', true);

    // ---------- Activity ----------
    await go(page, 'activity');
    await search(page, 'activity', TAG);
    const feed = await page.textContent(`${sec('activity')} .feed`).catch(() => '');
    ok('act_request_status', /סטטוס הבקשה של/.test(feed) && feed.includes(TAG), feed.slice(0, 300));
    ok('act_quote_entries', /הצעת המחיר/.test(feed));
    await search(page, 'activity', '');
    await page.click(`${sec('activity')} .chip[data-type="data"]`); await sleep(300);
    const sys = await page.textContent(`${sec('activity')} [data-slot="list"]`);
    ok('act_purge_hebrew', /6 חודשים/.test(sys) && !/months/.test(sys), sys.slice(0, 200));
    await page.click(`${sec('activity')} .chip[data-type="user"]`); await sleep(300);
    const usr = await page.textContent(`${sec('activity')} [data-slot="list"]`);
    ok('act_user_entries', /נחסם|ההרשאה של|נמחק החשבון/.test(usr));

    // ---------- Polling ----------
    await go(page, 'overview');
    const badge0 = await page.evaluate(() => ADM.state.newCount);
    await sql(`insert into public.trip_requests (full_name, phone, email, destination, status) values ($1,'0509990000',$2,'Tokyo','new')`, [`${TAG} Poll`, `poll-${TAG}@example.com`]);
    await page.evaluate(() => ADM.pollNew());
    const toast = await until(async () => { const t = await page.$('.tbp-toast'); return t ? page.evaluate(() => Array.from(document.querySelectorAll('.tbp-toast')).map(x => x.textContent).join('|')) : null; });
    ok('poll_toast', /בקשת טיול חדשה/.test(toast || ''), toast);
    ok('poll_badge', (await page.textContent('[data-nav="requests"] .adm-count')).trim() === String(badge0 + 1));
    ok('poll_title', (await page.title()).startsWith('(' + (badge0 + 1) + ')'), await page.title());

    // ---------- English ----------
    await page.click('[data-lang-toggle]');
    await page.waitForLoadState('networkidle'); await waitApp(page);
    ok('en_dir', (await page.evaluate(() => document.documentElement.dir)) === 'ltr');
    await go(page, 'requests');
    const titleEn = (await page.textContent('#pageTitle')).trim();
    ok('en_title', titleEn === 'Trip requests', titleEn);
    const navEn = await page.$eval('#sidebar', e => { const c = e.cloneNode(true); c.querySelectorAll('[data-lang-toggle]').forEach(x => x.remove()); return c.textContent; });
    ok('en_nav_no_hebrew', !he(navEn), navEn.replace(/\s+/g, ' ').slice(0, 300));
    ok('en_lang_toggle_hebrew', he(await page.textContent('#sidebar [data-lang-toggle]')));
    ok('en_sidebar_left', (await page.$eval('#sidebar', e => e.getBoundingClientRect().left)) < 10);
    await go(page, 'overview');
    await shot(page, 'english-overview');
    await page.click('[data-lang-toggle]');
    await page.waitForLoadState('networkidle'); await waitApp(page);
    ok('he_back', (await page.evaluate(() => document.documentElement.dir)) === 'rtl');

    // ---------- Sign out ----------
    await page.click('#logoutBtn');
    await page.waitForSelector('#lgEmail', { timeout: 8000 });
    ok('logout_to_login', !(await page.isVisible('#app')) && !(await page.evaluate(() => Object.keys(localStorage).some(k => /^sb-.*-auth-token$/.test(k)))));
  } catch (e) { ok('admin_phase_crash', false, e.stack); await shot(page, 'crash').catch(() => {}); }
  allErrors.push(...errs.map(e => 'admin: ' + e));
  await ctx.close();

  // ================= L. Agent =================
  {
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await install(c2, {});
    const page2 = await c2.newPage(); const e2 = watch(page2);
    try {
      await login(page2, agt); await waitApp(page2);
      ok('agent_enters', await page2.isVisible('#app'));
      await go(page2, 'users');
      await search(page2, 'users', cus.email);
      await page2.click(`${sec('users')} tbody tr td.primary`);
      await page2.waitForSelector('.drawer');
      ok('agent_users_readonly', !(await page2.$('.drawer #uRole')) && /רק מנהל/.test(await page2.textContent('.drawer')));
      await page2.keyboard.press('Escape');
      await go(page2, 'settings');
      ok('agent_no_data_panel', !(await page2.isVisible(`${sec('settings')} [data-admin-only]`)));
      await go(page2, 'chat');
      await search(page2, 'chat', TAG);
      const cv = await page2.$(`${sec('chat')} [data-convo]`);
      if (cv) { await cv.click(); await sleep(300); }
      ok('agent_no_chat_delete', !(await page2.$(`${sec('chat')} [data-act="del-convo"]`)));
      const purge = await page2.evaluate(async () => (await TBP.sb.rpc('admin_purge_old_data', { p_months: 6 })).error);
      ok('agent_purge_forbidden', !!purge);
    } catch (e) { ok('agent_phase_crash', false, e.stack); }
    allErrors.push(...e2.map(e => 'agent: ' + e));
    await c2.close();
  }

  // ================= N. Mobile =================
  {
    const c3 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await install(c3, {});
    const page3 = await c3.newPage(); const e3 = watch(page3);
    try {
      await login(page3, adm); await waitApp(page3);
      const offscreen = await page3.$eval('#sidebar', e => { const r = e.getBoundingClientRect(); return r.right <= 0 || r.left >= innerWidth; });
      ok('m_sidebar_hidden', offscreen && await page3.isVisible('#menuBtn'));
      await page3.click('#menuBtn'); await sleep(400);
      const inView = await page3.$eval('#sidebar', e => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; });
      ok('m_sidebar_opens', inView);
      await shot(page3, 'mobile-nav');
      await page3.click('#sidebar [data-nav="requests"]'); await sleep(900);
      ok('m_nav_closes', !(await page3.evaluate(() => document.querySelector('.adm-app').classList.contains('nav-open'))));
      ok('m_cards', (await page3.$eval(`${sec('requests')} .tbl td`, e => getComputedStyle(e).display)) === 'flex');
      ok('m_no_hscroll', await page3.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), await page3.evaluate(() => [document.documentElement.scrollWidth, innerWidth]));
      await shot(page3, 'mobile-requests');
      await page3.click(`${sec('requests')} tbody tr td.primary >> nth=0`);
      await page3.waitForSelector('.drawer');
      const dw = await page3.$eval('.drawer', e => e.getBoundingClientRect().width);
      ok('m_drawer_full', dw >= 380, dw);
      await shot(page3, 'mobile-drawer');
      await page3.keyboard.press('Escape');
      for (const s of ['overview', 'quotes', 'users', 'analytics', 'chat', 'activity', 'destinations', 'settings']) {
        await go(page3, s);
        const sw = await page3.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (sw > 1) ok('m_no_hscroll_' + s, false, sw);
      }
      ok('m_sections_no_overflow', true);
      await go(page3, 'analytics');
      await shot(page3, 'mobile-analytics', true);
    } catch (e) { ok('mobile_phase_crash', false, e.stack); }
    allErrors.push(...e3.map(e => 'mobile: ' + e));
    await c3.close();
  }

  ok('no_console_errors', allErrors.length === 0, allErrors);
  await browser.close();

  // cleanup fixture rows
  await sql(`delete from quotes where customer_name like $1 or description like $2`, [`%${TAG}%`, `%${TAG}%`]);
  await sql(`delete from trip_requests where full_name like $1`, [`%${TAG}%`]);
  await sql(`delete from analytics_events where session_id like $1`, [`${TAG}%`]);
  await sql(`delete from chatbot_logs where session_id like $1`, [`${TAG}%`]);

  for (const [k, v] of Object.entries(out)) console.log(v.startsWith('PASS') ? '  ok ' : '  XX ', k, v.startsWith('PASS') ? '' : v);
  console.log(`\n${Object.keys(out).length - fails.length}/${Object.keys(out).length} passed`);
  console.log(fails.length ? 'FAILURES: ' + fails.join(', ') : 'ALL PASS');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
