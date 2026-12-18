const { chromium, devices } = require('playwright');
const { install, watch, SITE } = require('./harness');
const { sql } = require('./testlib');
(async () => {
  const browser = await chromium.launch();
  const out = {};
  // ---------- Desktop ----------
  let ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL' });
  let log = await install(ctx, { chatMode: 'ai' });
  let page = await ctx.newPage(); let errors = watch(page);
  await page.goto(SITE + '/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  out.title = await page.title();
  out.dir = await page.evaluate(() => document.documentElement.dir);
  out.heroQuote = await page.textContent('#heroQuote');
  out.firstReview = (await page.textContent('.testimonial-card strong')).trim();
  out.destCards = await page.$$eval('.dest-card', els => els.map(e => e.dataset.slug + ':' + e.querySelector('.dest-card-front h3').textContent.trim()));
  out.hearts = await page.$$eval('.dest-save', els => els.length);
  out.navAccount = await page.textContent('#navAccountLabel');
  out.navOverflow = await page.evaluate(() => { const n = document.getElementById('navLinks'); return n.scrollWidth > n.clientWidth + 2 || n.getBoundingClientRect().height > 60; });
  await page.screenshot({ path: 'shots/after-desktop-top.png' });
  // chat XSS
  await page.click('#chatbotToggle'); await page.waitForTimeout(400);
  await page.fill('#chatbotInput', 'רומא'); await page.press('#chatbotInput', 'Enter');
  await page.waitForTimeout(1200);
  out.xss = await page.evaluate(() => window.__xss === 1);
  out.chatBot = await page.$$eval('.chat-message.bot', els => els.map(e => e.innerHTML).slice(-1)[0]);
  out.chatPayload = log.chat[0];
  await page.screenshot({ path: 'shots/after-chat.png' });
  // quiz
  await page.click('#chatbotToggle');
  await page.click('.quiz-step[data-step="1"] .quiz-option[data-value="relax"]'); await page.waitForTimeout(500);
  await page.click('.quiz-step[data-step="2"] .quiz-option[data-value="tropical"]'); await page.waitForTimeout(500);
  await page.click('.quiz-step[data-step="3"] .quiz-option[data-value="family"]'); await page.waitForTimeout(500);
  await page.click('.quiz-step[data-step="4"] .quiz-option[data-value="budget"]'); await page.waitForTimeout(600);
  out.quiz = (await page.textContent('.result-name')).trim();
  out.quizWa = decodeURIComponent((await page.getAttribute('#resultWhatsApp', 'href')).split('text=')[1] || '');
  // climate + currency
  await page.selectOption('#weatherCity', 'Rome'); await page.selectOption('#weatherMonth', '3');
  out.climate = (await page.textContent('#weatherResult')).replace(/\s+/g, ' ').trim();
  await page.waitForTimeout(300);
  out.fx = await page.textContent('#currencyResult'); out.fxNote = await page.textContent('.currency-note');
  // save heart while logged out
  await page.click('.dest-card[data-slug="rome"] .dest-save');
  await page.waitForTimeout(300);
  out.heartToast = await page.textContent('.tbp-toast-msg').catch(() => null);
  // form validation: try to go next with empty fields
  await page.click('.form-step[data-form-step="1"] .form-next');
  out.stepAfterEmptyNext = await page.$eval('.form-step.active', e => e.dataset.formStep);
  // affiliate click
  const before = (await sql("select count(*)::int c from affiliate_clicks"))[0].c;
  await page.evaluate(() => trackAffiliate('test_link', 'https://example.com'));
  await page.waitForTimeout(800);
  out.affiliateInserted = (await sql("select count(*)::int c from affiliate_clicks"))[0].c - before;
  out.chatLogs = (await sql("select count(*)::int c from chatbot_logs where created_at > now() - interval '1 minute'"))[0].c;
  out.events = (await sql("select event_type, count(*)::int c from analytics_events where created_at > now() - interval '1 minute' group by 1 order by 1")).map(r => r.event_type + ':' + r.c).join(', ');
  out.visitorCol = (await sql("select count(*)::int c from analytics_events where created_at > now() - interval '1 minute' and visitor_id <> ''"))[0].c;
  out.errors = errors.slice();
  await ctx.close();

  // ---------- Mobile ----------
  ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  await install(ctx, {});
  page = await ctx.newPage(); errors = watch(page);
  await page.goto(SITE + '/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.click('#navToggle'); await page.waitForTimeout(400);
  out.mobileMenu = await page.$eval('#navLinks', e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { dir: cs.flexDirection, w: Math.round(r.width), h: Math.round(r.height), bg: cs.backgroundColor, items: e.children.length }; });
  out.mobileExpanded = await page.getAttribute('#navToggle', 'aria-expanded');
  await page.screenshot({ path: 'shots/after-mobile-menu.png' });
  await page.keyboard.press('Escape');
  out.mobileOverflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  out.mobileErrors = errors.slice();
  await ctx.close();
  await browser.close();
  console.log(JSON.stringify(out, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
