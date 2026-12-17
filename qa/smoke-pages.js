const { chromium } = require('playwright');
const { install, watch } = require('./harness');
const { sql } = require('./testlib');
const BASE = 'http://127.0.0.1:8080/';
const out = {}; const fails = [];
const ok = (name, cond, info) => { out[name] = cond ? 'PASS' : ('FAIL ' + (info !== undefined ? JSON.stringify(info) : '')); if (!cond) fails.push(name); };
(async () => {
  await sql("delete from blog_posts where slug like 'qa-%'");
  const browser = await chromium.launch();
  for (const lang of ['he', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await install(ctx, {});
    const page = await ctx.newPage(); const errs = watch(page);
    if (lang === 'en') await page.addInitScript(() => { localStorage.setItem('lang', 'en'); });
    for (const p of ['privacy.html', 'accessibility.html']) {
      await page.goto(BASE + p, { waitUntil: 'networkidle' });
      const r = await page.evaluate(() => ({ dir: document.documentElement.dir, title: document.title, h1: [...document.querySelectorAll('h1')].filter(h => h.offsetParent).map(h => h.textContent), acct: document.getElementById('hdrAccountLabel').textContent, lt: document.querySelector('[data-lang-toggle]').textContent }));
      ok(`${p}_${lang}`, r.h1.length === 1 && (lang === 'he' ? r.dir === 'rtl' && /[\u0590-\u05FF]/.test(r.h1[0]) && r.lt === 'English' : r.dir === 'ltr' && !/[\u0590-\u05FF]/.test(r.h1[0]) && r.lt === 'עברית'), r);
    }
    // opt-out toggle
    await page.goto(BASE + 'privacy.html', { waitUntil: 'networkidle' });
    const btn = page.locator('[data-optout-btn]:visible');
    await btn.click();
    ok(`optout_on_${lang}`, await page.evaluate(() => localStorage.getItem('tbp_no_track') === '1'));
    await btn.click();
    ok(`optout_off_${lang}`, await page.evaluate(() => localStorage.getItem('tbp_no_track') === null));
    // blog empty state
    await page.goto(BASE + 'blog.html', { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
    ok(`blog_empty_${lang}`, await page.isVisible('.empty-state'), await page.textContent('#blogRoot'));
    ok(`no_errors_${lang}`, errs.length === 0, errs);
    await ctx.close();
  }
  // publish posts (one with hostile content)
  await sql(`insert into blog_posts (slug,title_he,title_en,content_he,content_en,excerpt_he,excerpt_en,cover_image,author,tags,is_published,published_at) values
   ('qa-rome','10 דברים לעשות ברומא','10 things to do in Rome', E'## שכונות\\nטרסטבר היא **חובה**.\\n\\n- פיאצה נבונה\\n- הקולוסיאום\\n\\nלהזמנה: [טופס](https://matanm98.github.io/TravelByPetal/#trip-form) או 050-1234567\\n\\n<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>', 'English body', 'טיפים לרומא', 'Rome tips', 'javascript:alert(1)', 'פטל', ARRAY['איטליה','עיר'], true, now()),
   ('qa-draft','טיוטה','Draft','x','x','','', '', '', ARRAY[]::text[], false, null)`);
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await install(ctx, {});
    const page = await ctx.newPage(); const errs = watch(page);
    await page.goto(BASE + 'blog.html', { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
    const cards = await page.$$eval('.post-card', a => a.map(x => ({ href: x.getAttribute('href'), t: x.querySelector('h2').textContent, style: x.querySelector('.post-cover').getAttribute('style') })));
    ok('blog_list_only_published', cards.length === 1 && cards[0].href === 'blog.html?slug=qa-rome' && !cards[0].style, cards);
    await page.click('.post-card');
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
    const art = await page.evaluate(() => ({ title: document.title, h2: document.querySelector('.post-body h2') && document.querySelector('.post-body h2').textContent, strong: !!document.querySelector('.post-body strong'), links: [...document.querySelectorAll('.post-body a')].map(a => a.getAttribute('href')), img: document.querySelectorAll('.post-body img, .post-article img').length, scripts: document.querySelectorAll('.post-body script').length, xss: window.__xss || 0 }));
    ok('blog_article_render', art.title.startsWith('10 דברים') && art.h2 === 'שכונות' && art.strong && art.links.length === 2 && art.img === 0 && art.scripts === 0 && art.xss === 0, art);
    const ev = await sql("select event_data from analytics_events where event_type='blog_view' order by created_at desc limit 1");
    ok('blog_view_tracked', ev.length && ev[0].event_data.slug === 'qa-rome', ev);
    await page.goto(BASE + 'blog.html?slug=qa-draft', { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
    ok('draft_not_visible', /לא נמצאה/.test(await page.textContent('#blogRoot')));
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    ok('footer_blog_revealed', await page.isVisible('#footerBlogItem'));
    ok('blog_no_errors', errs.length === 0, errs);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE + 'blog.html?slug=qa-rome', { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/blog-post-mobile.png', fullPage: false });
    ok('mobile_no_hscroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(BASE + 'privacy.html', { waitUntil: 'networkidle' });
    await page.screenshot({ path: 'shots/privacy-desktop.png' });
    await ctx.close();
  }
  await sql("delete from blog_posts where slug like 'qa-%'");
  console.log(JSON.stringify(out, null, 1));
  console.log(fails.length ? 'FAILURES: ' + fails.join(', ') : 'ALL PASS');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
