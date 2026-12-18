const { chromium } = require('playwright');
const { install, watch } = require('./harness');
const { sql, newUser, mailsFor } = require('./testlib');
const BASE = 'http://localhost:8080/';
const out = {}; const fails = [];
const ok = (name, cond, info) => { out[name] = cond ? 'PASS' : ('FAIL ' + (info !== undefined ? JSON.stringify(info).slice(0, 600) : '')); if (!cond) fails.push(name); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function lastLink(email, type) {
  for (let i = 0; i < 20; i++) {
    const m = mailsFor(email).sort((a, b) => new Date(b.date) - new Date(a.date));
    const hit = m.map(x => (x.text || '').match(/\[(http[^\]]+)\]/)).filter(Boolean).map(x => x[1]).find(u => u.includes('type=' + type));
    if (hit) return hit;
    await sleep(250);
  }
  return null;
}
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await install(ctx, {});
  const page = await ctx.newPage(); const errs = watch(page);
  const email = `dash${Date.now()}@example.com`;

  // ---- signed out
  await page.goto(BASE + 'dashboard.html', { waitUntil: 'networkidle' }); await sleep(400);
  ok('auth_view_shown', await page.isVisible('#authView') && !(await page.isVisible('#dashView')));
  ok('google_hidden', !(await page.isVisible('#googleBtn')));
  // wrong login
  await page.fill('#loginEmail', 'nobody@example.com'); await page.fill('#loginPassword', 'wrongpass1');
  await page.click('#loginBtn'); await sleep(800);
  const lm = await page.textContent('#loginMsg');
  ok('bad_login_hebrew', /[\u0590-\u05FF]/.test(lm), lm);
  // signup validation
  await page.click('#tabSignup');
  await page.click('#signupBtn'); await sleep(100);
  ok('signup_requires_name', (await page.textContent('#signupMsg')).length > 0 && (await page.getAttribute('#signupName', 'aria-invalid')) === 'true');
  await page.fill('#signupName', 'נועה <b>QA</b>'); await page.fill('#signupEmail', email); await page.fill('#signupPhone', '050-1112233'); await page.fill('#signupPassword', 'short');
  await page.click('#signupBtn'); await sleep(100);
  ok('signup_password_len', /8/.test(await page.textContent('#signupMsg')));
  await page.fill('#signupPassword', 'goodpass123');
  await page.click('#signupBtn'); await sleep(1200);
  ok('check_email_panel', await page.isVisible('#panelCheckEmail'), await page.textContent('#authView'));
  const prof = await sql('select p.full_name, p.phone, p.role from user_profiles p join auth.users u on u.id=p.id where u.email=$1', [email]);
  ok('profile_created_with_meta', prof.length === 1 && prof[0].phone === '050-1112233' && prof[0].role === 'customer', prof);
  // login before confirming -> check panel
  await page.click('[data-back-to-login] >> nth=1').catch(() => {});
  await page.click('#tabLogin');
  await page.fill('#loginEmail', email); await page.fill('#loginPassword', 'goodpass123');
  await page.click('#loginBtn'); await sleep(900);
  ok('unconfirmed_login_check_panel', await page.isVisible('#panelCheckEmail'));
  await page.click('#resendBtn'); await sleep(900);
  ok('resend_ok', /שלחנו/.test(await page.textContent('#resendMsg')), await page.textContent('#resendMsg'));
  // pre-existing data for this email: a guest request with hostile content + a quote
  await sql(`insert into trip_requests (full_name, phone, email, destination, travel_dates, service_type, status, special_notes) values ('x','050','${email}','<img src=x onerror="window.__xss=1">יוון','מאי 2027','טיסה + מלון','quoted','הערה\nשורה שנייה')`);
  const req = (await sql('select id from trip_requests where email=$1', [email]))[0];
  await sql(`insert into quotes (request_id, customer_name, customer_email, description, items, total_amount, currency, status, valid_until, notes) values
    ($1,'x',$2,'חבילה ליוון <script>x</script>','[{"description":"טיסות","amount":2400},{"description":"מלון 5 לילות","amount":3100}]',5500,'ILS','sent', now() + interval '7 days', 'כולל **העברות**'),
    (null,'x',$2,'הצעה ישנה','[]',1000,'ILS','sent', now() - interval '1 day', ''),
    (null,'x',$2,'טיוטה','[]',1,'ILS','draft', null, '')`, [req.id, email]);
  // confirm via email link
  const confirmLink = await lastLink(email, 'signup');
  ok('confirm_mail_sent', !!confirmLink, mailsFor(email).map(m => m.subject));
  const link = confirmLink.replace(/redirect_to=[^&]*/, 'redirect_to=' + encodeURIComponent(BASE + 'dashboard.html'));
  await page.goto(link, { waitUntil: 'networkidle' }); await sleep(1500);
  ok('confirmed_lands_in_dashboard', await page.isVisible('#dashView'), page.url());
  ok('url_has_no_tokens', !/access_token/.test(page.url()), page.url());
  const greet = await page.textContent('#dashGreeting');
  ok('greeting_escaped', greet.includes('<b>QA</b>'), greet);
  // overview
  ok('overview_callout_pending_quote', /הצעת מחיר שמחכה/.test(await page.textContent('#p-overview')), await page.textContent('#p-overview'));
  ok('quotes_count_badge', (await page.textContent('[data-count="quotes"]')).trim() === '1');
  ok('xss_not_executed', await page.evaluate(() => !window.__xss));
  // requests tab
  await page.click('#t-requests'); await sleep(300);
  const reqHtml = await page.innerHTML('#p-requests');
  ok('request_escaped', reqHtml.includes('&lt;img') && !reqHtml.includes('<img'), reqHtml.slice(0, 300));
  ok('timeline_current_quoted', await page.$eval('#p-requests .timeline li[aria-current="step"]', li => li.textContent).catch(() => '') === 'נשלחה הצעת מחיר');
  ok('hash_routing', page.url().endsWith('#requests'));
  // quotes tab
  await page.click('#t-quotes'); await sleep(800);
  const qtxt = await page.textContent('#p-quotes');
  ok('quotes_render', /חבילה ליוון/.test(qtxt) && /פג תוקף/.test(qtxt) && !/טיוטה/.test(qtxt) && /5,500/.test(qtxt), qtxt.slice(0, 400));
  ok('quote_title_escaped', (await page.innerHTML('#p-quotes')).includes('&lt;script&gt;'));
  const viewed = await sql("select status, viewed_at from quotes where customer_email=$1 and description like 'חבילה%'", [email]);
  ok('mark_viewed', viewed[0].status === 'viewed' && viewed[0].viewed_at, viewed);
  await page.click('[data-action="accept-quote"]'); await sleep(300);
  await page.click('.tbp-modal .tbp-btn-primary'); await sleep(1200);
  const qs = await sql("select q.status, r.status as rstatus from quotes q join trip_requests r on r.id=q.request_id where q.customer_email=$1", [email]);
  ok('accept_quote', qs[0].status === 'accepted' && qs[0].rstatus === 'booked', qs);
  ok('accepted_notice', /אישרתם את ההצעה/.test(await page.textContent('#p-quotes')));
  // saved trip + saved destination
  const uid = (await sql('select id from auth.users where email=$1', [email]))[0].id;
  await sql(`insert into saved_trips (user_id,title,destination,days,travelers,total_estimate,plan) values ($1,'רומא באביב','רומא',5,2,8200,'[]')`, [uid]);
  const dest = (await sql("select id from destinations where slug='rome'"))[0].id;
  await sql('insert into saved_destinations (user_id, destination_id) values ($1,$2)', [uid, dest]);
  await page.reload({ waitUntil: 'networkidle' }); await sleep(900);
  ok('reload_keeps_tab', await page.isVisible('#p-quotes'));
  await page.click('#t-trips'); await sleep(300);
  ok('trip_listed', /רומא באביב/.test(await page.textContent('#p-trips')) && /8,200/.test(await page.textContent('#p-trips')));
  await page.click('[data-action="rename-trip"]'); await sleep(200);
  await page.fill('.tbp-modal input', 'רומא עם הילדים'); await page.click('.tbp-modal .tbp-btn-primary'); await sleep(800);
  ok('trip_renamed', (await sql('select title from saved_trips where user_id=$1', [uid]))[0].title === 'רומא עם הילדים');
  await page.click('#t-saved'); await sleep(300);
  ok('saved_dest_listed', /רומא/.test(await page.textContent('#p-saved')));
  await page.click('[data-action="unsave"]'); await sleep(800);
  ok('unsave', (await sql('select 1 from saved_destinations where user_id=$1', [uid])).length === 0);
  await page.click('.tbp-toast-action'); await sleep(800);
  ok('unsave_undo', (await sql('select 1 from saved_destinations where user_id=$1', [uid])).length === 1);
  await page.click('#t-trips'); await sleep(300);
  await page.click('[data-action="delete-trip"]'); await sleep(200);
  await page.click('.tbp-modal .tbp-btn-danger'); await sleep(800);
  ok('trip_deleted', (await sql('select 1 from saved_trips where user_id=$1', [uid])).length === 0);
  // profile
  await page.click('#t-profile'); await sleep(300);
  await page.fill('#pfName', 'נועה כהן'); await page.fill('#pfPhone', '052-9998877');
  await page.click('#pfSave'); await sleep(800);
  const p2 = await sql('select full_name, phone from user_profiles where id=$1', [uid]);
  ok('profile_saved', p2[0].full_name === 'נועה כהן' && p2[0].phone === '052-9998877', p2);
  ok('header_updated', (await page.textContent('#dashGreeting')).includes('נועה כהן'));
  // role tamper via API must fail
  const tamper = await page.evaluate(async () => { const { data: { user } } = await TBP.sb.auth.getUser(); const r = await TBP.sb.from('user_profiles').update({ role: 'admin' }).eq('id', user.id); return r.error && r.error.message; });
  ok('role_self_promotion_blocked', !!tamper, tamper);
  // export
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="export"]')]);
  const fs = require('fs'); const pth = await dl.path(); const exp = JSON.parse(fs.readFileSync(pth, 'utf8'));
  ok('export_json', exp.account.email === email && exp.trip_requests.length === 1 && exp.quotes.length === 2, Object.keys(exp));
  // change password
  await page.fill('#pwNew', 'newpass12345'); await page.click('#pwSave'); await sleep(900);
  ok('password_changed', /עודכנה/.test(await page.textContent('#pwMsg')));
  // logout / login with new password
  await page.click('#logoutBtn'); await sleep(800);
  ok('logout', await page.isVisible('#authView'));
  await page.click('#tabLogin');
  await page.fill('#loginEmail', email); await page.fill('#loginPassword', 'newpass12345'); await page.click('#loginBtn'); await sleep(1200);
  ok('login_new_password', await page.isVisible('#dashView'));
  // forgot password flow
  await page.click('#logoutBtn'); await sleep(800);
  await page.click('#forgotLink'); await page.fill('#forgotEmail', email); await page.click('#forgotBtn'); await sleep(1000);
  ok('forgot_msg', /שלחנו/.test(await page.textContent('#forgotMsg')));
  const rec = await lastLink(email, 'recovery');
  ok('recovery_mail', !!rec);
  await page.goto(rec.replace(/redirect_to=[^&]*/, 'redirect_to=' + encodeURIComponent(BASE + 'dashboard.html')), { waitUntil: 'networkidle' }); await sleep(1500);
  ok('reset_view_shown', await page.isVisible('#resetView'), page.url());
  await page.fill('#resetPassword', 'resetpass999'); await page.click('#resetBtn'); await sleep(1200);
  ok('reset_done_dashboard', await page.isVisible('#dashView'));
  // expired / bad link
  await page.goto(BASE + 'dashboard.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', { waitUntil: 'networkidle' }); await sleep(800);
  ok('expired_link_notice', true); // signed in -> dashboard; checked again after deletion below
  // English mode
  await page.evaluate(() => { localStorage.setItem('lang', 'en'); sessionStorage.setItem('lang', 'en'); });
  await page.goto(BASE + 'dashboard.html#overview', { waitUntil: 'networkidle' }); await page.reload({ waitUntil: 'networkidle' }); await sleep(900);
  const en = await page.evaluate(() => ({ dir: document.documentElement.dir, tabs: [...document.querySelectorAll('.dash-tab-btn')].map(b => b.textContent.trim()).join('|'), greet: document.getElementById('dashGreeting').textContent }));
  ok('english_dashboard', en.dir === 'ltr' && /Overview/.test(en.tabs) && /^Hi,/.test(en.greet), en);
  await page.evaluate(() => { localStorage.setItem('lang', 'he'); sessionStorage.setItem('lang', 'he'); });
  // mobile screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + 'dashboard.html#overview', { waitUntil: 'networkidle' }); await page.reload({ waitUntil: 'networkidle' }); await sleep(900);
  await page.screenshot({ path: 'shots/dash-mobile.png', fullPage: true });
  ok('mobile_no_hscroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await page.evaluate(() => document.documentElement.scrollWidth));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(BASE + 'dashboard.html#quotes', { waitUntil: 'networkidle' }); await sleep(900);
  await page.screenshot({ path: 'shots/dash-quotes.png', fullPage: false });
  // delete account
  await page.click('#t-profile'); await sleep(300);
  await page.click('[data-action="delete-account"]'); await sleep(200);
  ok('delete_requires_word', await page.$eval('.tbp-modal .tbp-btn-danger', b => b.disabled));
  await page.fill('.tbp-modal input', 'מחיקה'); await page.click('.tbp-modal .tbp-btn-danger');
  await page.waitForURL(/index\.html/, { timeout: 8000 }).catch(() => {}); await sleep(1200);
  ok('account_deleted', (await sql('select 1 from auth.users where email=$1', [email])).length === 0);
  ok('requests_kept_unlinked', (await sql('select user_id from trip_requests where email=$1', [email])).length === 1);
  ok('flash_toast', /החשבון נמחק/.test(await page.textContent('body')));
  await page.goto(BASE + 'dashboard.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', { waitUntil: 'networkidle' }); await sleep(800);
  ok('expired_link_notice_signed_out', /פג תוקף/.test(await page.textContent('#authNotice')), await page.textContent('#authNotice'));
  ok('no_js_errors', errs.length === 0, errs);
  console.log(JSON.stringify(out, null, 1));
  console.log(fails.length ? 'FAILURES: ' + fails.join(', ') : 'ALL PASS');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
