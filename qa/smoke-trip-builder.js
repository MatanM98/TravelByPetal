// End-to-end test of trip-builder.html against the local Supabase-compatible stack.
const { chromium, devices } = require('playwright');
const { install, watch } = require('./harness');
const { sql, newUser } = require('./testlib');
const fs = require('fs');
const BASE = 'http://localhost:8080/';
const SHOTS = __dirname + '/shots/tb';
const out = {}; const fails = [];
const ok = (name, cond, info) => { out[name] = cond ? 'PASS' : ('FAIL ' + (info !== undefined ? JSON.stringify(info).slice(0, 700) : '')); if (!cond) fails.push(name); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = s => Number(String(s || '').replace(/[^\d.]/g, '')) || 0;
const HEB = /[\u0590-\u05FF]/;

// Independent re-implementation of the estimate (checks the page's arithmetic).
function expected(d) {
  if (!d) return -1;
  const veh = Math.max(1, Math.ceil(d.travelers / 4));
  const nights = Math.max(0, d.days - 1);
  let tot = d.hotel ? d.hotel.price * d.rooms * nights : 0;
  for (const day of d.plan) for (const it of day.items) {
    tot += it.per === 'pp' ? it.price * d.travelers : it.per === 'veh' ? it.price * veh : it.per === 'grp' ? it.price : 0;
  }
  return tot;
}
const draft = page => page.evaluate(() => JSON.parse(localStorage.getItem('tbp_trip_draft') || 'null'));
const uiTotal = async page => num(await page.textContent('#tbTotal'));
async function totalsMatch(page) { await sleep(350); const d = await draft(page); return { ui: await uiTotal(page), exp: expected(d) }; }
const dayText = (page, i) => page.textContent(`#tbDayH${i}`).then(() => page.$eval(`section[aria-labelledby="tbDayH${i}"]`, s => s.textContent));
const dayItems = (page, i) => page.$$eval(`section[aria-labelledby="tbDayH${i}"] .tb-item .tb-item-name`, els => els.map(e => e.textContent));
const activeFk = page => page.evaluate(() => (document.activeElement && document.activeElement.getAttribute('data-fk')) || document.activeElement.id || document.activeElement.tagName);
const modalOpen = async page => !!(await page.$('.tbp-modal'));
async function events(page, type) {
  const sid = await page.evaluate(() => TBP.sessionId);
  await sleep(300);
  return sql('select event_type, event_data from analytics_events where session_id=$1 and event_type=$2 order by created_at', [sid, type]);
}
async function login(page, email, password) {
  await page.fill('#loginEmail', email); await page.fill('#loginPassword', password);
  await page.click('#loginBtn');
}
async function waitFor(page, fn, arg, timeout = 6000) {
  try { await page.waitForFunction(fn, arg, { timeout }); return true; } catch (e) { return false; }
}
async function shot(page, name, full) { await sleep(350); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: !!full }); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const created = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write'] });
    await install(ctx, {});
    const page = await ctx.newPage(); const errs = watch(page);
    await page.goto(BASE + 'trip-builder.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.reload({ waitUntil: 'networkidle' }); await sleep(300);

    /* ---------- A. first visit ---------- */
    ok('A_rtl_hebrew', (await page.getAttribute('html', 'dir')) === 'rtl' && /בונה הטיולים/.test(await page.title()), await page.title());
    ok('A_nav_current', !!(await page.$('.hdr-links a[aria-current="page"][href="trip-builder.html"]')));
    const opts = await page.$$eval('#tbDest option', o => o.map(x => x.value + ':' + x.textContent));
    ok('A_destinations', opts.length === 7 && opts.some(o => /^rome:.*רומא/.test(o)) && opts.some(o => /^vietnam:.*וייטנאם/.test(o)), opts);
    ok('A_empty_state', await page.isVisible('#tbPlan .tb-empty') && await page.isHidden('#tbSide') && await page.isHidden('#tbMobileBar') && await page.isHidden('#tbRestart') && await page.isVisible('#tbGenerate'));
    ok('A_nights_hint', (await page.textContent('#tbNights')) === '4 לילות', await page.textContent('#tbNights'));
    ok('A_optional_label_plain', await page.$eval('.tb-optional', e => getComputedStyle(e).borderTopStyle === 'none' && getComputedStyle(e).display !== 'grid'));
    ok('A_inputs_labelled', await page.$$eval('#tbSetup input, #tbSetup select', els => els.every(e => e.labels && e.labels.length > 0)));
    ok('A_date_min_today', await page.$eval('#tbStart', e => { const d = new Date(); return e.min === d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }));
    await page.click('[data-step="days"][data-dir="1"]');
    ok('A_stepper_plus', (await page.inputValue('#tbDays')) === '6' && (await page.textContent('#tbNights')) === '5 לילות');
    await page.click('[data-step="days"][data-dir="-1"]');
    await page.click('[data-step="travelers"][data-dir="-1"]');
    ok('A_stepper_min_disabled', (await page.inputValue('#tbTravelers')) === '1' && await page.$eval('[data-step="travelers"][data-dir="-1"]', b => b.disabled));
    await page.click('[data-step="travelers"][data-dir="1"]');
    ok('A_stepper_aria', await page.$$eval('[data-step]', bs => bs.every(b => (b.getAttribute('aria-label') || '').length > 3)));
    await shot(page, 'A-empty');

    /* ---------- B. generate a plan ---------- */
    await page.selectOption('#tbDest', 'rome');
    await page.fill('#tbStart', '2027-03-01');
    await page.click('#tbGenerate'); await sleep(900);
    ok('B_five_days', (await page.$$('.tb-day')).length === 5);
    ok('B_total_7150', (await uiTotal(page)) === 7150, await page.textContent('#tbTotal'));
    let tm = await totalsMatch(page);
    ok('B_total_independent', tm.ui === tm.exp, tm);
    ok('B_day1_date', /יום שני/.test(await dayText(page, 1)) && /1 במרץ/.test(await dayText(page, 1)), await dayText(page, 1));
    ok('B_day5_date', /5 במרץ/.test(await dayText(page, 5)));
    const d1 = await dayItems(page, 1), d5 = await dayItems(page, 5);
    ok('B_arrival_departure', /הגעה/.test(d1[0]) && /עזיבה/.test(d5[d5.length - 1]), { d1, d5 });
    ok('B_hotel_default', /מלון 4★ במרכז/.test(await page.textContent('.tb-stay')) && (await page.textContent('.tb-stay output')) === '1');
    ok('B_summary_rows', /₪4,400/.test(await page.textContent('#tbSumRows')) && /4 לילות · חדר אחד/.test(await page.textContent('#tbSumRows')));
    ok('B_per_person', (await page.textContent('#tbPerPerson')) === 'כ-₪3,575 לאדם', await page.textContent('#tbPerPerson'));
    ok('B_controls_switch', await page.isHidden('#tbGenerate') && await page.isVisible('#tbRestart') && await page.isVisible('#tbSide'));
    ok('B_focus_heading', (await activeFk(page)) === 'tbPlanTitle', await activeFk(page));
    ok('B_live_region', /המסלול מוכן/.test(await page.textContent('#tbLive')), await page.textContent('#tbLive'));
    let d = await draft(page);
    ok('B_draft_saved', d && d.dest === 'rome' && d.plan.length === 5 && d.start === '2027-03-01' && d.dirty === false, d && d.dest);
    ok('B_url_clean', !page.url().includes('?'), page.url());
    let ev = await events(page, 'trip_builder_generate');
    ok('B_tracked', ev.length === 1 && ev[0].event_data.destination === 'rome' && ev[0].event_data.days === 5 && ev[0].event_data.travelers === 2, ev);
    ok('B_no_day_badge_dup', (await page.$$('.tb-day-head .tb-role')).length === 0);
    await shot(page, 'B-plan', true);

    /* ---------- C. travellers and rooms ---------- */
    await page.click('[data-step="travelers"][data-dir="1"]'); await sleep(200);
    ok('C_rooms_auto_2', (await page.textContent('.tb-stay output')) === '2' && /₪8,800/.test(await page.textContent('.tb-stay-cost')));
    tm = await totalsMatch(page); ok('C_total_3', tm.ui === tm.exp, tm);
    await page.click('[data-step="travelers"][data-dir="1"]'); await page.click('[data-step="travelers"][data-dir="1"]'); await sleep(200);
    const tr1 = await page.$eval('section[aria-labelledby="tbDayH1"] .tb-item', li => li.querySelector('.tb-price').textContent);
    ok('C_two_vehicles', /₪520/.test(tr1) && /× 2/.test(tr1), tr1);
    tm = await totalsMatch(page); ok('C_total_5', tm.ui === tm.exp, tm);
    for (let i = 0; i < 3; i++) await page.click('[data-step="travelers"][data-dir="-1"]');
    await sleep(200);
    ok('C_back_to_2', (await page.inputValue('#tbTravelers')) === '2' && (await page.textContent('.tb-stay output')) === '1');
    await page.click('[data-fk="rooms+"]'); await sleep(200);
    ok('C_rooms_manual', (await page.textContent('.tb-stay output')) === '2' && /^rooms/.test(await activeFk(page)), await activeFk(page));
    await page.click('[data-step="travelers"][data-dir="1"]'); await sleep(150);
    ok('C_rooms_kept', (await page.textContent('.tb-stay output')) === '2');
    await page.click('[data-step="travelers"][data-dir="-1"]'); await sleep(150);
    await page.click('[data-fk="rooms-"]'); await sleep(200);
    ok('C_rooms_minus_focus', (await page.textContent('.tb-stay output')) === '1' && (await activeFk(page)) === 'rooms+', await activeFk(page));
    tm = await totalsMatch(page); ok('C_total_back', tm.ui === 7150 && tm.exp === 7150, tm);

    /* ---------- D. days ---------- */
    await page.click('[data-step="days"][data-dir="1"]'); await page.click('[data-step="days"][data-dir="1"]'); await sleep(250);
    ok('D_seven_days', (await page.$$('.tb-day')).length === 7 && (await page.textContent('#tbNights')) === '6 לילות');
    const d7 = await dayItems(page, 7);
    ok('D_departure_moved', d7.length === 1 && /עזיבה/.test(d7[0]) && /יום חופשי/.test(await dayText(page, 5)), d7);
    tm = await totalsMatch(page); ok('D_total_7', tm.ui === tm.exp, tm);
    await page.fill('#tbDays', '3'); await page.press('#tbDays', 'Tab'); await sleep(300);
    ok('D_shorten_confirm', await modalOpen(page) && /2 פריטים/.test(await page.textContent('.tbp-modal')), await modalOpen(page) && await page.textContent('.tbp-modal'));
    await page.click('.tbp-modal .tbp-btn-ghost'); await sleep(200);
    ok('D_shorten_cancel', (await page.$$('.tb-day')).length === 7 && (await page.inputValue('#tbDays')) === '7');
    await page.fill('#tbDays', '3'); await page.press('#tbDays', 'Tab'); await sleep(300);
    await page.click('.tbp-modal .tbp-btn-danger'); await sleep(300);
    const d3 = await dayItems(page, 3);
    ok('D_shortened', (await page.$$('.tb-day')).length === 3 && /עזיבה/.test(d3[d3.length - 1]), d3);
    tm = await totalsMatch(page); ok('D_total_3days', tm.ui === tm.exp, tm);
    await page.click('[data-step="days"][data-dir="1"]'); await page.click('[data-step="days"][data-dir="1"]'); await sleep(250);
    ok('D_back_to_5', (await page.$$('.tb-day')).length === 5 && !(await modalOpen(page)));
    d = await draft(page);
    ok('D_dirty', d.dirty === true);

    /* ---------- E. add items ---------- */
    await page.click('[data-fk="add-act-4"]'); await sleep(300);
    ok('E_dialog_open', await page.isVisible('#tbOverlay') && (await page.getAttribute('#tbDialog', 'role')) === 'dialog' && (await page.getAttribute('#tbDialog', 'aria-modal')) === 'true');
    ok('E_dialog_title', (await page.textContent('#tbDlgTitle')) === 'הוספת אטרקציה ליום 5');
    ok('E_focus_inside', await page.evaluate(() => document.getElementById('tbDialog').contains(document.activeElement)));
    ok('E_background_inert', await page.$eval('#main', m => m.hasAttribute('inert')));
    await shot(page, 'E-dialog');
    await page.keyboard.press('Escape'); await sleep(200);
    ok('E_escape_closes', await page.isHidden('#tbOverlay') && (await activeFk(page)) === 'add-act-4' && !(await page.$eval('#main', m => m.hasAttribute('inert'))), await activeFk(page));
    await page.click('[data-fk="add-act-4"]'); await sleep(300);
    let trapped = true;
    for (let i = 0; i < 25; i++) { await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab'); if (!(await page.evaluate(() => document.getElementById('tbDialog').contains(document.activeElement)))) { trapped = false; break; } }
    ok('E_focus_trap', trapped);
    await page.click('#tbDlgBody [data-pick]:has-text("גלריה בורגזה")'); await sleep(300);
    const d5b = await dayItems(page, 5);
    ok('E_added_before_departure', d5b.length === 2 && /גלריה בורגזה/.test(d5b[0]) && /עזיבה/.test(d5b[1]), d5b);
    ok('E_focus_back_on_add', (await activeFk(page)) === 'add-act-4', await activeFk(page));
    ok('E_highlight', !!(await page.$('.tb-item.is-new')));
    ok('E_announced', /נוסף ליום 5: גלריה בורגזה/.test(await page.textContent('#tbLive')), await page.textContent('#tbLive'));
    await page.click('[data-fk="add-act-4"]'); await sleep(300);
    ok('E_dup_disabled', await page.$eval('#tbDlgBody [data-pick]:has-text("גלריה בורגזה")', b => b.disabled && /כבר ביום הזה/.test(b.textContent)));
    await page.mouse.click(6, 6); await sleep(200);
    ok('E_outside_click_closes', await page.isHidden('#tbOverlay'));
    // custom item (and escaping)
    await page.click('[data-fk="add-food-0"]'); await sleep(300);
    await page.click('.tb-custom summary'); await sleep(100);
    await page.click('.tb-custom-form button[type="submit"]'); await sleep(100);
    ok('E_custom_validation', (await page.textContent('#tbCMsg')) === 'כתבו שם לפריט.' && (await page.getAttribute('#tbCName', 'aria-invalid')) === 'true');
    await page.fill('#tbCName', '<img src=x onerror="window.__xss=1">ארוחה עם חברים');
    await page.fill('#tbCPrice', '150');
    await page.click('.tb-custom-form button[type="submit"]'); await sleep(300);
    const d1b = await page.$$eval('section[aria-labelledby="tbDayH1"] .tb-item', els => els.map(e => e.textContent));
    const custom = d1b.find(x => /ארוחה עם חברים/.test(x)) || '';
    ok('E_custom_added', /פריט שלכם/.test(custom) && /₪300/.test(custom) && /₪150 לאדם × 2/.test(custom), d1b);
    ok('E_custom_escaped', (await page.innerHTML('#tbPlan')).includes('&lt;img src=x') && await page.evaluate(() => !window.__xss));
    await page.click('[data-fk="add-trans-1"]'); await sleep(300);
    await page.click('.tb-custom summary'); await sleep(100);
    await page.fill('#tbCName', 'נהג פרטי לחצי יום'); await page.fill('#tbCPrice', '500'); await page.selectOption('#tbCPer', 'grp');
    await page.click('.tb-custom-form button[type="submit"]'); await sleep(300);
    const grpItem = (await page.$$eval('section[aria-labelledby="tbDayH2"] .tb-item', els => els.map(e => e.textContent))).find(x => /נהג פרטי/.test(x)) || '';
    ok('E_custom_group_price', /₪500/.test(grpItem) && /לכל הקבוצה/.test(grpItem), grpItem);
    await page.click('[data-fk="add-act-2"]'); await sleep(300);
    await page.click('.tb-custom summary'); await sleep(100);
    await page.fill('#tbCName', 'שיטוט חופשי'); await page.fill('#tbCPrice', '0');
    await page.click('.tb-custom-form button[type="submit"]'); await sleep(300);
    ok('E_custom_free', /שיטוט חופשי.*חינם/.test((await page.$$eval('section[aria-labelledby="tbDayH3"] .tb-item', els => els.map(e => e.textContent))).join('|')));
    tm = await totalsMatch(page); ok('E_total', tm.ui === tm.exp, tm);

    /* ---------- F. remove + undo ---------- */
    await page.click('[data-fk="rm-4-0"]'); await sleep(300);
    ok('F_removed', !(await dayItems(page, 5)).some(x => /גלריה בורגזה/.test(x)) && /הוסר: גלריה בורגזה/.test(await page.textContent('.tbp-toasts')));
    ok('F_focus_next', (await activeFk(page)) === 'rm-4-0', await activeFk(page));
    await page.click('.tbp-toast-action'); await sleep(300);
    ok('F_undo', /גלריה בורגזה/.test((await dayItems(page, 5))[0]));
    tm = await totalsMatch(page); ok('F_total', tm.ui === tm.exp, tm);

    /* ---------- G. move ---------- */
    await page.click('[data-fk="mv-1-0"]'); await sleep(300);
    ok('G_move_dialog', (await page.$$('#tbDlgBody [data-to]')).length === 5 && await page.$eval('#tbDlgBody [data-to="1"]', b => b.disabled));
    await page.click('#tbDlgBody [data-to="2"]'); await sleep(300);
    ok('G_moved', (await dayItems(page, 3)).some(x => /הקולוסיאום/.test(x)) && !(await dayItems(page, 2)).some(x => /הקולוסיאום/.test(x)));
    ok('G_focus_follows', /^mv-2-/.test(await activeFk(page)), await activeFk(page));
    ok('G_announced', /הועבר ליום 3/.test(await page.textContent('#tbLive')));
    await page.click('[data-fk="mv-0-0"]'); await sleep(250); // the arrival transfer
    await page.click('#tbDlgBody [data-to="1"]'); await sleep(300);
    ok('G_role_cleared', !(await dayItems(page, 2)).some(x => /הגעה/.test(x)), await dayItems(page, 2));
    tm = await totalsMatch(page); ok('G_total', tm.ui === tm.exp, tm);

    /* ---------- H. hotel ---------- */
    await page.click('[data-fk="hotel"]'); await sleep(300);
    ok('H_current_marked', await page.$eval('#tbDlgBody [data-hotel="1"]', b => b.getAttribute('aria-current') === 'true' && /נבחר/.test(b.textContent)));
    await shot(page, 'H-hotel');
    await page.click('#tbDlgBody [data-hotel="none"]'); await sleep(300);
    ok('H_no_hotel', /בלי מלון/.test(await page.textContent('.tb-stay')) && /לא נבחר מלון/.test(await page.textContent('#tbSumRows')) && (await activeFk(page)) === 'hotel');
    tm = await totalsMatch(page); ok('H_total_none', tm.ui === tm.exp, tm);
    await page.click('[data-fk="hotel"]'); await sleep(300);
    await page.click('#tbDlgBody [data-hotel="0"]'); await sleep(300);
    ok('H_lux', /מלון יוקרה 5★/.test(await page.textContent('.tb-stay')) && /₪16,000/.test(await page.textContent('.tb-stay-cost')), await page.textContent('.tb-stay-cost'));
    await page.click('[data-fk="hotel"]'); await sleep(300);
    await page.click('#tbDlgBody [data-hotel="1"]'); await sleep(300);
    tm = await totalsMatch(page); ok('H_total', tm.ui === tm.exp, tm);

    /* ---------- I. exports ---------- */
    const totalStr = await page.textContent('#tbTotal');
    await page.click('#tbCopy'); await sleep(400);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    ok('I_copy_toast', /המסלול הועתק/.test(await page.textContent('.tbp-toasts')));
    ok('I_copy_text', /יום 1/.test(clip) && clip.includes(totalStr) && /Travel By Petal/.test(clip) && /לא כולל טיסות/.test(clip), clip.slice(0, 300));
    const wa = await page.getAttribute('#tbWhatsApp', 'href');
    const waText = decodeURIComponent((wa.split('?text=')[1] || ''));
    ok('I_whatsapp', wa.startsWith('https://wa.me/972545581269?text=') && /בניתי מסלול/.test(waText) && /רומא/.test(waText) && waText.includes(totalStr) && waText.length <= 1800, waText.slice(0, 200));
    ok('I_whatsapp_attrs', (await page.getAttribute('#tbWhatsApp', 'target')) === '_blank' && /noopener/.test(await page.getAttribute('#tbWhatsApp', 'rel')));
    const qh = await page.getAttribute('#tbQuote', 'href');
    ok('I_quote_href', qh.startsWith('index.html?dest=' + encodeURIComponent('רומא') + '&dates=') && qh.endsWith('#trip-form'), qh);
    await page.emulateMedia({ media: 'print' });
    const pr = await page.evaluate(() => ({
      setup: getComputedStyle(document.querySelector('.tb-setup')).display, add: getComputedStyle(document.querySelector('.tb-add')).display,
      side: getComputedStyle(document.getElementById('tbSide')).display, actions: getComputedStyle(document.querySelector('.tb-actions')).display,
      header: getComputedStyle(document.querySelector('.site-header')).display, bar: getComputedStyle(document.getElementById('tbMobileBar')).display
    }));
    ok('I_print_css', pr.setup === 'none' && pr.add === 'none' && pr.side !== 'none' && pr.actions === 'none' && pr.header === 'none' && pr.bar === 'none', pr);
    await page.emulateMedia({ media: 'screen' });

    /* ---------- J. quote form hand-over ---------- */
    const savedTotal = await uiTotal(page);
    await page.click('#tbQuote');
    await page.waitForURL(/index\.html\?dest=/); await page.waitForLoadState('networkidle'); await sleep(1200);
    const qf = await page.evaluate(() => ({ dest: document.getElementById('tf_dest').value, dates: document.getElementById('tf_dates').value, notes: document.getElementById('tf_notes').value, left: sessionStorage.getItem('tbp_quote_notes') }));
    ok('J_quote_prefilled', qf.dest === 'רומא' && /2027/.test(qf.dates) && /מסלול מבונה הטיולים/.test(qf.notes) && /יום 1/.test(qf.notes) && qf.left === null, qf);
    ev = await events(page, 'trip_builder_quote');
    ok('J_quote_tracked', ev.length === 1 && ev[0].event_data.destination === 'rome', ev);
    await page.goto(BASE + 'trip-builder.html', { waitUntil: 'networkidle' }); await sleep(700);
    ok('J_draft_restored', (await uiTotal(page)) === savedTotal && (await page.$$('.tb-day')).length === 5);
    ok('J_resume_toast', /המשכנו מאיפה שעצרתם/.test(await page.textContent('.tbp-toasts')) && /מסלול חדש/.test(await page.textContent('.tbp-toasts')));

    /* ---------- K. guest save → sign in → saved ---------- */
    await page.click('#tbSave'); await sleep(300);
    ok('K_signin_prompt', await modalOpen(page) && /שמירה באזור האישי/.test(await page.textContent('.tbp-modal')));
    await page.click('.tbp-modal .tbp-btn-primary');
    await page.waitForURL(/dashboard\.html/); await sleep(500);
    ok('K_after_login_set', (await page.evaluate(() => sessionStorage.getItem('tbp_after_login'))) === 'trip-builder.html?save=1');
    const u1 = await newUser('tb', { name: 'Trip Tester' }); created.push(u1.id);
    await login(page, u1.email, u1.password);
    await page.waitForURL(/trip-builder\.html/, { timeout: 10000 }).catch(() => {});
    const gotPrompt = await waitFor(page, () => !!document.querySelector('.tbp-modal input'));
    ok('K_name_prompt', gotPrompt && (await page.inputValue('.tbp-modal input')) === 'מסלול לרומא · 5 ימים', gotPrompt && await page.inputValue('.tbp-modal input'));
    ok('K_url_save_param_cleaned', !/save=1/.test(page.url()), page.url());
    await page.fill('.tbp-modal input', 'רומא באביב — QA');
    await page.click('.tbp-modal .tbp-btn-primary');
    await waitFor(page, () => /\?trip=/.test(location.search));
    await sleep(600);
    let rows = await sql('select id, title, destination, days, travelers, start_date::text as sd, total_estimate::float as tot, plan, updated_at from saved_trips where user_id=$1', [u1.id]);
    ok('K_saved_row', rows.length === 1 && rows[0].title === 'רומא באביב — QA' && rows[0].destination === 'רומא' && rows[0].days === 5 && rows[0].travelers === 2 && rows[0].sd === '2027-03-01', rows[0] && { ...rows[0], plan: undefined });
    ok('K_saved_total', rows[0] && rows[0].tot === (await uiTotal(page)), rows[0] && rows[0].tot);
    ok('K_saved_plan', rows[0] && rows[0].plan.dest === 'rome' && rows[0].plan.days.length === 5 && rows[0].plan.hotel.id === 'up' && rows[0].plan.v === 1);
    const tripId = rows[0] && rows[0].id;
    ok('K_url_trip', page.url().endsWith('trip-builder.html?trip=' + tripId), page.url());
    ok('K_toast', /המסלול נשמר באזור האישי/.test(await page.textContent('.tbp-toasts')) && !!(await page.$('.tbp-toasts a[href="dashboard.html#trips"]')));
    ok('K_saved_chip', /שמור באזור האישי/.test(await page.textContent('.tb-overview')) && (await page.getAttribute('#tbSaveStatus', 'class')).includes('ok'));
    ok('K_title_shown', /רומא באביב — QA/.test(await page.textContent('#tbPlanTitle')) && await page.isVisible('[data-act="rename"]'));
    ev = await events(page, 'trip_builder_save');
    ok('K_save_tracked', ev.length === 1 && ev[0].event_data.destination === 'rome', ev);
    await shot(page, 'K-saved');

    /* ---------- L. edit + update + rename ---------- */
    await page.click('[data-fk="add-food-2"]'); await sleep(300);
    await page.click('#tbDlgBody [data-pick]:not([disabled])'); await sleep(300);
    ok('L_dirty_chip', /יש שינויים שלא נשמרו/.test(await page.textContent('.tb-overview')) && (await page.textContent('#tbSaveLabel')) === 'שמירת השינויים');
    const before = rows[0].updated_at;
    await page.click('#tbSave'); await sleep(250);
    ok('L_no_prompt_on_update', !(await modalOpen(page)));
    await sleep(900);
    rows = await sql('select id, title, total_estimate::float as tot, updated_at from saved_trips where user_id=$1', [u1.id]);
    ok('L_updated', rows.length === 1 && rows[0].tot === (await uiTotal(page)) && new Date(rows[0].updated_at) > new Date(before), rows);
    ok('L_toast', /השינויים נשמרו/.test(await page.textContent('.tbp-toasts')));
    await page.click('[data-act="rename"]'); await sleep(250);
    await page.fill('.tbp-modal input', 'רומא — גרסה 2'); await page.click('.tbp-modal .tbp-btn-primary'); await sleep(800);
    rows = await sql('select title from saved_trips where id=$1', [tripId]);
    ok('L_renamed', rows[0].title === 'רומא — גרסה 2' && /רומא — גרסה 2/.test(await page.textContent('#tbPlanTitle')) && /השם עודכן/.test(await page.textContent('.tbp-toasts')));

    /* ---------- M. reload / unsaved changes / saved elsewhere ---------- */
    const dbTotal = (await sql('select total_estimate::float as tot from saved_trips where id=$1', [tripId]))[0].tot;
    await page.reload({ waitUntil: 'networkidle' }); await sleep(900);
    ok('M_reload_from_db', (await uiTotal(page)) === dbTotal && /שמור באזור האישי/.test(await page.textContent('.tb-overview')) && !(await page.$('.tbp-toast')), await uiTotal(page));
    await page.click('[data-step="travelers"][data-dir="1"]'); await sleep(500);
    await page.reload({ waitUntil: 'networkidle' }); await sleep(900);
    ok('M_unsaved_restored', (await page.inputValue('#tbTravelers')) === '3' && /שחזרנו שינויים שעוד לא נשמרו/.test(await page.textContent('.tbp-toasts')) && /יש שינויים שלא נשמרו/.test(await page.textContent('.tb-overview')));
    await page.click('.tbp-toast-action'); await sleep(400);
    ok('M_discard', (await page.inputValue('#tbTravelers')) === '2' && (await uiTotal(page)) === dbTotal && /שמור באזור האישי/.test(await page.textContent('.tb-overview')));
    await page.click('[data-step="travelers"][data-dir="1"]'); await sleep(500);
    await sql("update saved_trips set title='שונה במקום אחר' where id=$1", [tripId]);
    await page.reload({ waitUntil: 'networkidle' }); await sleep(900);
    ok('M_newer_elsewhere', (await page.inputValue('#tbTravelers')) === '2' && /שונה במקום אחר/.test(await page.textContent('#tbPlanTitle')) && /נשמר מאז במקום אחר/.test(await page.textContent('.tbp-toasts')));
    await page.click('.tbp-toast-action'); await sleep(400);
    ok('M_restore_mine', (await page.inputValue('#tbTravelers')) === '3' && /יש שינויים שלא נשמרו/.test(await page.textContent('.tb-overview')));
    await page.click('#tbSave'); await sleep(1000);
    rows = await sql('select travelers from saved_trips where id=$1', [tripId]);
    ok('M_saved_mine', rows[0].travelers === 3 && /שמור באזור האישי/.test(await page.textContent('.tb-overview')));

    /* ---------- N. personal area integration ---------- */
    await page.goto(BASE + 'dashboard.html#trips', { waitUntil: 'networkidle' }); await sleep(1200);
    ok('N_listed', /רומא — גרסה 2/.test(await page.textContent('#p-trips')), (await page.textContent('#p-trips')).slice(0, 200));
    await page.click(`#p-trips a[href="trip-builder.html?trip=${tripId}"]`);
    await page.waitForURL(/trip-builder\.html\?trip=/); await sleep(1000);
    ok('N_open_edit', /רומא — גרסה 2/.test(await page.textContent('#tbPlanTitle')) && (await page.inputValue('#tbTravelers')) === '3');
    await page.goto(BASE + 'dashboard.html#trips', { waitUntil: 'networkidle' }); await sleep(1000);
    ok('N_new_link', !!(await page.$('#p-trips a[href="trip-builder.html?new=1"]')));
    await page.click('#p-trips a[href="trip-builder.html?new=1"]');
    await page.waitForURL(/trip-builder\.html/); await sleep(800);
    ok('N_new_empty', await page.isVisible('#tbPlan .tb-empty') && !page.url().includes('?') && !(await modalOpen(page)), page.url());

    /* ---------- O. changing destination of a saved plan ---------- */
    await page.goto(BASE + 'trip-builder.html?trip=' + tripId, { waitUntil: 'networkidle' }); await sleep(900);
    await page.selectOption('#tbDest', 'barcelona'); await sleep(300);
    ok('O_confirm_text', await modalOpen(page) && /יישאר באזור האישי/.test(await page.textContent('.tbp-modal')));
    await page.click('.tbp-modal .tbp-btn-ghost'); await sleep(250);
    ok('O_cancel_keeps', (await page.inputValue('#tbDest')) === 'rome' && /רומא — גרסה 2/.test(await page.textContent('#tbPlanTitle')));
    await page.selectOption('#tbDest', 'barcelona'); await sleep(300);
    await page.click('.tbp-modal .tbp-btn-primary'); await sleep(900);
    ok('O_new_plan', /המסלול לברצלונה/.test(await page.textContent('#tbPlanTitle')) && !page.url().includes('?') && /רק בדפדפן הזה/.test(await page.textContent('#tbSaveStatus')));
    ok('O_saved_kept', (await sql('select 1 from saved_trips where id=$1', [tripId])).length === 1);

    /* ---------- P. bad links / other accounts ---------- */
    await page.goto(BASE + 'trip-builder.html?trip=not-a-uuid', { waitUntil: 'networkidle' }); await sleep(500);
    ok('P_bad_link', /הקישור למסלול לא תקין/.test(await page.textContent('#tbNotice')) && !page.url().includes('?'));
    await page.goto(BASE + 'trip-builder.html?trip=00000000-0000-4000-8000-000000000000', { waitUntil: 'networkidle' }); await sleep(900);
    ok('P_not_found', /המסלול לא נמצא/.test(await page.textContent('#tbNotice')));
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await install(ctx2, {});
    const p2 = await ctx2.newPage(); const errs2 = watch(p2);
    await p2.goto(BASE + 'trip-builder.html?trip=' + tripId, { waitUntil: 'networkidle' }); await sleep(800);
    ok('P_signed_out', /כדי לפתוח מסלול שמור צריך להתחבר/.test(await p2.textContent('#tbNotice')) && !!(await p2.$('#tbNotice a[href="dashboard.html"]')) &&
      (await p2.evaluate(() => sessionStorage.getItem('tbp_after_login'))) === 'trip-builder.html?trip=' + tripId);
    await p2.click('#tbNotice a[href="dashboard.html"]'); await p2.waitForURL(/dashboard/); await sleep(400);
    const u2 = await newUser('tbother', { name: 'Other' }); created.push(u2.id);
    await login(p2, u2.email, u2.password);
    await p2.waitForURL(/trip-builder\.html\?trip=/, { timeout: 10000 }).catch(() => {}); await sleep(1200);
    ok('P_other_account', /המסלול לא נמצא/.test(await p2.textContent('#tbNotice')), await p2.textContent('#tbNotice'));

    /* ---------- Q. ?dest= links ---------- */
    await p2.evaluate(() => localStorage.removeItem('tbp_trip_draft'));
    await p2.goto(BASE + 'trip-builder.html?dest=barcelona', { waitUntil: 'networkidle' }); await sleep(900);
    ok('Q_dest_slug', /המסלול לברצלונה/.test(await p2.textContent('#tbPlanTitle')) && (await p2.inputValue('#tbDest')) === 'barcelona');
    await p2.goto(BASE + 'trip-builder.html?dest=Rome', { waitUntil: 'networkidle' }); await sleep(900);
    ok('Q_dest_name', /המסלול לרומא/.test(await p2.textContent('#tbPlanTitle')));
    await p2.click('[data-fk="rm-1-0"]'); await sleep(500); // now dirty
    await p2.goto(BASE + 'trip-builder.html?dest=london', { waitUntil: 'networkidle' }); await sleep(900);
    ok('Q_dirty_kept', /המסלול לרומא/.test(await p2.textContent('#tbPlanTitle')) && /שעוד לא נשמר/.test(await p2.textContent('.tbp-toasts')));
    await p2.click('.tbp-toast-action'); await sleep(300);
    await p2.click('.tbp-modal .tbp-btn-primary'); await sleep(900);
    ok('Q_switch_london', /המסלול ללונדון/.test(await p2.textContent('#tbPlanTitle')));

    /* ---------- R. ?new=1 with unsaved work ---------- */
    await p2.click('[data-fk="rm-1-0"]'); await sleep(500);
    await p2.goto(BASE + 'trip-builder.html?new=1', { waitUntil: 'networkidle' }); await sleep(700);
    ok('R_new_confirm', await modalOpen(p2) && /להתחיל מחדש/.test(await p2.textContent('.tbp-modal')));
    await p2.click('.tbp-modal .tbp-btn-ghost'); await sleep(300);
    ok('R_keep_editing', /המסלול ללונדון/.test(await p2.textContent('#tbPlanTitle')) && !p2.url().includes('?'));
    await p2.goto(BASE + 'trip-builder.html?new=1', { waitUntil: 'networkidle' }); await sleep(700);
    await p2.click('.tbp-modal .tbp-btn-primary'); await sleep(400);
    ok('R_new_empty', await p2.isVisible('#tbPlan .tb-empty') && (await p2.inputValue('#tbDest')) === 'london');

    /* ---------- S. one-day trip ---------- */
    for (let i = 0; i < 4; i++) await p2.click('[data-step="days"][data-dir="-1"]');
    ok('S_one_day_hint', (await p2.textContent('#tbNights')) === 'ללא לינה' && await p2.$eval('[data-step="days"][data-dir="-1"]', b => b.disabled));
    await p2.click('#tbGenerate'); await sleep(900);
    const one = await dayItems(p2, 1);
    ok('S_one_day_plan', (await p2.$$('.tb-day')).length === 1 && /הגעה/.test(one[0]) && /עזיבה/.test(one[one.length - 1]) && /ללא לינה/.test(await p2.textContent('.tb-stay')) && !(await p2.$('[data-act="move"]')), one);
    tm = await totalsMatch(p2); ok('S_total', tm.ui === tm.exp, tm);

    /* ---------- T. limits ---------- */
    const u3 = await newUser('tblimit', { name: 'Limit' }); created.push(u3.id);
    await sql(`insert into saved_trips (user_id, title, destination, days, travelers, plan) select $1, 'קיים ' || g, 'רומא', 3, 2, '{}'::jsonb from generate_series(1, 100) g`, [u3.id]);
    const lim = await u3.c.from('saved_trips').insert({ user_id: u3.id, title: 'x', destination: 'y', days: 2, travelers: 1, plan: {} });
    ok('T_limit_db', !!lim.error && /itineraries limit/i.test(lim.error.message), lim.error);
    const long = await u1.c.from('saved_trips').insert({ user_id: u1.id, title: 'x'.repeat(201), destination: 'y', days: 2, travelers: 1, plan: {} });
    ok('T_title_length', !!long.error, long.error);
    const other = await u2.c.from('saved_trips').update({ title: 'hijack' }).eq('id', tripId).select('id');
    ok('T_rls_update', !other.error && other.data.length === 0 && (await sql('select title from saved_trips where id=$1', [tripId]))[0].title !== 'hijack', other);
    const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await install(ctx3, {});
    const p3 = await ctx3.newPage(); const errs3 = watch(p3);
    await p3.goto(BASE + 'dashboard.html', { waitUntil: 'networkidle' });
    await login(p3, u3.email, u3.password); await sleep(1500);
    await p3.goto(BASE + 'trip-builder.html?dest=athens', { waitUntil: 'networkidle' }); await sleep(900);
    await p3.click('#tbSave'); await sleep(300);
    await p3.click('.tbp-modal .tbp-btn-primary'); await sleep(1000);
    ok('T_limit_ui', /אפשר לשמור עד 100 מסלולים/.test(await p3.textContent('.tbp-toasts')) && (await p3.textContent('#tbSaveLabel')) === 'שמירה באזור האישי' && !(await p3.$eval('#tbSave', b => b.disabled)), await p3.textContent('.tbp-toasts'));

    /* ---------- U. English ---------- */
    const ctxE = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await install(ctxE, {});
    const pe = await ctxE.newPage(); const errsE = watch(pe);
    await pe.goto(BASE + 'trip-builder.html', { waitUntil: 'networkidle' });
    await pe.evaluate(() => { localStorage.clear(); localStorage.setItem('lang', 'en'); });
    await pe.reload({ waitUntil: 'networkidle' }); await sleep(400);
    ok('U_ltr', (await pe.getAttribute('html', 'dir')) === 'ltr' && (await pe.title()).startsWith('Trip Builder') && (await pe.textContent('h1')) === 'Trip Builder');
    ok('U_options', (await pe.$$eval('#tbDest option', o => o.map(x => x.textContent))).join('|').includes('Rome'));
    await pe.selectOption('#tbDest', 'rome'); await pe.fill('#tbStart', '2027-03-01');
    await pe.click('#tbGenerate'); await sleep(900);
    ok('U_plan_english', /Your Rome plan/.test(await pe.textContent('#tbPlanTitle')) && /Monday 1 March/.test(await pe.textContent('section[aria-labelledby="tbDayH1"]')) && /per person/.test(await pe.textContent('#tbPlan')), await pe.textContent('section[aria-labelledby="tbDayH1"]'));
    const visibleHebrew = await pe.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const bad = [];
      while (walker.nextNode()) {
        const n = walker.currentNode; const el = n.parentElement;
        if (!el || el.closest('[data-lang-toggle]') || el.closest('script,style')) continue;
        if (el.closest('[hidden]') || !el.getClientRects().length) continue;
        if (/[\u0590-\u05FF]/.test(n.textContent)) bad.push(n.textContent.trim().slice(0, 60));
      }
      return bad;
    });
    ok('U_no_hebrew', visibleHebrew.length === 0, visibleHebrew);
    await pe.click('[data-fk="add-act-0"]'); await sleep(300);
    ok('U_dialog_english', (await pe.textContent('#tbDlgTitle')) === 'Add an activity to day 1' && !HEB.test(await pe.textContent('#tbDialog')), await pe.textContent('#tbDlgTitle'));
    await shot(pe, 'U-english-dialog');
    await pe.keyboard.press('Escape');
    const waE = decodeURIComponent((await pe.getAttribute('#tbWhatsApp', 'href')).split('?text=')[1] || '');
    ok('U_whatsapp_english', /Hi! I built an itinerary/.test(waE) && /Day 1/.test(waE), waE.slice(0, 120));
    await shot(pe, 'U-english', true);

    /* ---------- V. phone ---------- */
    const ctxM = await browser.newContext({ ...devices['iPhone 13'] });
    await install(ctxM, {});
    const pm = await ctxM.newPage(); const errsM = watch(pm);
    await pm.goto(BASE + 'trip-builder.html?dest=vietnam', { waitUntil: 'networkidle' }); await sleep(1000);
    ok('V_no_overflow', await pm.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await pm.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]));
    ok('V_bar', await pm.isVisible('#tbMobileBar') && (await pm.textContent('#tbMbTotal')) === (await pm.textContent('#tbTotal')));
    await pm.evaluate(() => window.scrollTo(0, 0)); await sleep(300);
    ok('V_bar_present_top', !(await pm.$eval('#tbMobileBar', b => b.classList.contains('is-away'))));
    await pm.click('#tbMbSummary'); await sleep(1200);
    ok('V_bar_hides_at_summary', await pm.$eval('#tbMobileBar', b => b.classList.contains('is-away')) && (await activeFk(pm)) === 'tbSumTitle', await activeFk(pm));
    await pm.evaluate(() => window.scrollTo(0, 0)); await sleep(300);
    await pm.click('[data-fk="add-act-1"]'); await sleep(400);
    const sheet = await pm.$eval('.tb-dialog', d => { const r = d.getBoundingClientRect(); return { w: r.width, bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight }; });
    ok('V_bottom_sheet', Math.abs(sheet.w - sheet.vw) < 2 && Math.abs(sheet.bottom - sheet.vh) < 2, sheet);
    await shot(pm, 'V-phone-dialog');
    await pm.click('#tbDlgBody [data-pick]:not([disabled])'); await sleep(300);
    const small = await pm.$$eval('#tbPlan button, #tbSide button, #tbSide a.btn', bs => bs.filter(b => b.getClientRects().length).map(b => b.getBoundingClientRect()).filter(r => r.height < 32 || r.width < 32).length);
    ok('V_tap_targets', small === 0, small);
    await shot(pm, 'V-phone', true);

    /* ---------- W. accessibility sweep ---------- */
    const a11y = await page.evaluate(() => {
      const ids = {}; const dupIds = [];
      document.querySelectorAll('[id]').forEach(e => { if (ids[e.id]) dupIds.push(e.id); ids[e.id] = 1; });
      const unnamed = Array.from(document.querySelectorAll('button, a[href]')).filter(b => b.getClientRects().length && !(b.getAttribute('aria-label') || b.textContent).trim()).map(b => b.outerHTML.slice(0, 80));
      return { dupIds, unnamed, dlg: !!document.getElementById(document.getElementById('tbDialog').getAttribute('aria-labelledby')) };
    });
    ok('W_ids_unique', a11y.dupIds.length === 0, a11y.dupIds);
    ok('W_names', a11y.unnamed.length === 0, a11y.unnamed);
    ok('W_dialog_label', a11y.dlg);

    /* ---------- X. no errors ---------- */
    const all = [...errs, ...errs2, ...errs3, ...errsE, ...errsM];
    ok('X_no_console_errors', all.length === 0, all);
  } catch (e) {
    ok('crash', false, String(e && e.stack || e));
  } finally {
    if (created.length) await sql('delete from auth.users where id = any($1::uuid[])', [created]);
    await browser.close();
    const n = Object.keys(out).length;
    console.log(JSON.stringify(out, null, 1));
    console.log(fails.length ? `\n${fails.length}/${n} FAILED: ${fails.join(', ')}` : `\nALL ${n} PASS`);
  }
})();
