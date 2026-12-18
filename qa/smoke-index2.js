const { chromium, devices } = require('playwright');
const { install, watch } = require('./harness');
const { sql, newUser } = require('./testlib');
const BASE = 'http://127.0.0.1:8080/';
const out = {}; const fails = [];
const ok = (name, cond, info) => { out[name] = cond ? 'PASS' : ('FAIL ' + (info !== undefined ? JSON.stringify(info) : '')); if (!cond) fails.push(name); };
async function fillForm(page, email) {
  await page.goto(BASE + 'index.html#trip-form', { waitUntil: 'networkidle' });
  await page.fill('#tf_name', 'בדיקת QA');
  await page.fill('#tf_phone', '050-1234567');
  if (email) await page.fill('#tf_email', email);
  await page.click('fieldset.form-step.active button[onclick="nextFormStep(2)"]');
  await page.fill('#tf_dest', 'רומא, איטליה');
  await page.fill('#tf_dates', 'אפריל 2027');
  await page.click('fieldset.form-step.active button[onclick="nextFormStep(3)"]');
  await page.click('fieldset.form-step.active button[onclick="nextFormStep(4)"]');
  await page.fill('#tf_notes', 'הערה <script>alert(1)</script>');
}
(async () => {
  const browser = await chromium.launch();
  // ---------- 1. Guest submits the trip form ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const log = await install(ctx, {});
    const page = await ctx.newPage(); const errs = watch(page);
    const email = `guest${Date.now()}@example.com`;
    await fillForm(page, email);
    await page.click('#tripForm button[type=submit]');
    await page.waitForSelector('#formSuccess', { state: 'visible', timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(800);
    const vis = await page.isVisible('#formSuccess');
    ok('form_success_visible', vis);
    ok('gform_logged', log.gform.length >= 1, log.gform.length);
    const rows = await sql('select full_name, phone, email, destination, status, user_id, special_notes from trip_requests where email=$1', [email]);
    ok('trip_request_row', rows.length === 1 && rows[0].status === 'new' && rows[0].user_id === null, rows);
    const acct = await page.textContent('#formSuccessAccount').catch(() => '');
    const acctHref = await page.getAttribute('#formSuccessAccount a', 'href').catch(() => null);
    ok('success_signup_cta', /mode=signup/.test(acctHref || ''), { acct, acctHref });
    const pre = await page.evaluate(() => sessionStorage.getItem('tbp_prefill_email'));
    ok('prefill_email_stored', pre === email, pre);
    const ev = await sql("select event_type, event_data from analytics_events where event_type in ('form_start','form_complete') and created_at > now() - interval '1 minute' order by created_at");
    ok('form_events', ev.some(e => e.event_type === 'form_start') && ev.some(e => e.event_type === 'form_complete'), ev.map(e => e.event_type));
    // invalid phone blocks step 1
    await page.click('#formSuccess button:has-text("שליחת בקשה נוספת")');
    await page.fill('#tf_name', 'x'); await page.fill('#tf_phone', 'abc'); await page.fill('#tf_email', 'a@b.co');
    await page.click('fieldset.form-step.active button[onclick="nextFormStep(2)"]');
    ok('invalid_phone_blocked', await page.isVisible('fieldset.form-step.active[data-form-step="1"]'));
    // reset button
    ok('reset_form', await page.isVisible('fieldset.form-step.active[data-form-step="1"]'));
    ok('guest_no_errors', errs.length === 0, errs);
    await ctx.close();
  }
  // ---------- 2. Signed-in customer: nav, prefill, save hearts ----------
  {
    const u = await newUser('cust', { name: 'דנה בדיקה' });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await install(ctx, {});
    const page = await ctx.newPage(); const errs = watch(page);
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    await page.evaluate(async ({ email, password }) => { const r = await TBP.sb.auth.signInWithPassword({ email, password }); return r.error && r.error.message; }, { email: u.email, password: u.password });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    ok('nav_label_signed_in', (await page.textContent('#navAccountLabel')).includes('החשבון שלי'), await page.textContent('#navAccountLabel'));
    ok('no_admin_link_for_customer', (await page.$$('.nav-admin')).length === 0);
    await page.goto(BASE + 'index.html#trip-form', { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    const pf = await page.evaluate(() => ({ n: document.querySelector('#tf_name').value, e: document.querySelector('#tf_email').value }));
    ok('form_prefilled', pf.e === u.email && pf.n.length > 0, pf);
    // heart save / unsave
    await page.locator('#destinations').scrollIntoViewIfNeeded();
    const heart = page.locator('.dest-save').first();
    await heart.click(); await page.waitForTimeout(700);
    let saved = await sql('select d.slug from saved_destinations s join destinations d on d.id=s.destination_id where s.user_id=$1', [u.id]);
    ok('heart_saves', saved.length === 1, saved);
    ok('heart_pressed', (await heart.getAttribute('aria-pressed')) === 'true');
    await heart.click(); await page.waitForTimeout(700);
    saved = await sql('select 1 from saved_destinations where user_id=$1', [u.id]);
    ok('heart_unsaves', saved.length === 0, saved);
    // submit form as signed-in user -> linked to user
    await page.fill('#tf_phone', '050-7654321');
    await page.click('fieldset.form-step.active button[onclick="nextFormStep(2)"]');
    await page.fill('#tf_dest', 'יוון');
    await page.click('fieldset.form-step.active button[onclick="nextFormStep(3)"]');
    await page.click('fieldset.form-step.active button[onclick="nextFormStep(4)"]');
    await page.click('#tripForm button[type=submit]');
    await page.waitForTimeout(1500);
    const rows = await sql('select user_id from trip_requests where email=$1', [u.email]);
    ok('signed_in_request_linked', rows.length === 1 && rows[0].user_id === u.id, rows);
    const href = await page.getAttribute('#formSuccessAccount a', 'href').catch(() => null);
    ok('success_dashboard_link', /dashboard\.html#requests/.test(href || ''), href);
    // promote to admin -> admin link
    await sql("update user_profiles set role='admin' where id=$1", [u.id]).catch(async () => { await sql('alter table user_profiles disable trigger all'); await sql("update user_profiles set role='admin' where id=$1", [u.id]); await sql('alter table user_profiles enable trigger all'); });
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(700);
    ok('admin_link_for_admin', (await page.$$('.nav-admin')).length === 1);
    await sql("update user_profiles set role='customer' where id=$1", [u.id]).catch(async () => { await sql('alter table user_profiles disable trigger all'); await sql("update user_profiles set role='customer' where id=$1", [u.id]); await sql('alter table user_profiles enable trigger all'); });
    ok('signed_in_no_errors', errs.length === 0, errs);
    await ctx.close();
  }
  // ---------- 3. English mode ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await install(ctx, {});
    const page = await ctx.newPage(); const errs = watch(page);
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    await page.click('#langToggle'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);
    const r = await page.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, title: document.title, legend: document.querySelector('.form-step-title') && document.querySelector('.form-step-title').textContent.trim(), nav: document.querySelector('#navAccountLabel').textContent.trim(), formDir: document.querySelector('#tripForm').getAttribute('dir'), heQuote: document.querySelector('.hero-quote, #heroQuote') && document.querySelector('.hero-quote, #heroQuote').textContent.trim() }));
    ok('english_mode', r.dir === 'ltr' && /Travel/.test(r.title) && !/[\u0590-\u05FF]/.test(r.legend || 'x') && r.nav === 'Sign in', r);
    // quiz in English
    await page.locator('#quiz').scrollIntoViewIfNeeded();
    for (let i = 0; i < 6; i++) { const b = page.locator('.quiz-step.active .quiz-option').first(); if (await b.count()) { await b.click(); await page.waitForTimeout(450); } }
    const res = await page.textContent('#quizResult').catch(() => '');
    ok('quiz_english', res && !/[\u0590-\u05FF]{3,}/.test(res.replace(/פטל/g, '')), res && res.slice(0, 120));
    // back to Hebrew
    await page.click('#langToggle'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(400);
    ok('back_to_hebrew', await page.evaluate(() => document.documentElement.dir === 'rtl'));
    ok('english_no_errors', errs.length === 0, errs);
    await ctx.close();
  }
  // ---------- 4. Destination cards: keyboard flip + link into the Trip Builder ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await install(ctx, {});
    const page = await ctx.newPage(); const errs = watch(page);
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' }); await page.waitForTimeout(900);
    const links = await page.$$eval('.dest-card .dest-builder', as => as.map(a => ({ slug: a.closest('.dest-card').dataset.slug, href: a.getAttribute('href'), text: a.textContent.trim() })));
    ok('cards_builder_links', links.length === 7 && links.every(l => l.href === 'trip-builder.html?dest=' + l.slug) && links.some(l => /בנו מסלול יומי לרומא/.test(l.text)), links);
    const since = (await sql('select now() t'))[0].t;
    await page.focus('.dest-card[data-slug="rome"] .dest-builder'); await page.waitForTimeout(900);
    const st = await page.evaluate(() => { const c = document.querySelector('.dest-card[data-slug="rome"]'); return { flipped: c.classList.contains('flipped'), pressed: c.hasAttribute('aria-pressed'), focus: document.activeElement.className }; });
    ok('focus_flips_card', st.flipped && !st.pressed && st.focus === 'dest-builder', st);
    await page.click('.dest-card[data-slug="london"] .dest-card-front'); await page.waitForTimeout(1500);
    const ev = await sql("select event_data->>'destination' d from analytics_events where event_type='dest_click' and created_at >= $1", [since]);
    ok('click_tracked_focus_not', ev.some(e => e.d === 'london') && !ev.some(e => e.d === 'rome'), ev);
    await page.click('.dest-card[data-slug="rome"] .dest-builder');
    await page.waitForURL(/trip-builder\.html/); await page.waitForTimeout(1200);
    const tb = await page.evaluate(() => ({ title: (document.getElementById('tbPlanTitle') || {}).textContent || '', days: document.querySelectorAll('.tb-day').length, dest: document.getElementById('tbDest').value }));
    ok('builder_opens_with_dest', tb.dest === 'rome' && tb.days === 5 && /רומא/.test(tb.title), tb);
    ok('cards_no_errors', errs.length === 0, errs);
    await ctx.close();
  }
  console.log(JSON.stringify(out, null, 1));
  console.log(fails.length ? 'FAILURES: ' + fails.join(', ') : 'ALL PASS');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
