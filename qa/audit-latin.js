const { chromium } = require('playwright');
const { install } = require('./harness');
const url = process.argv[2] || 'http://127.0.0.1:8080/index.html';
const lang = process.argv[3] || 'he';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await install(ctx, {});
  const page = await ctx.newPage();
  if (lang === 'en') await page.addInitScript(() => localStorage.setItem('lang', 'en'));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const res = await page.evaluate((lang) => {
    const allow = /^(Travel By Petal|Travel by Petal|WhatsApp|Instagram|Linktree|English|TBP|Google|Gemini|Booking\.com|Airbnb|Skyscanner|Ra'anana|@Travel\.by\.petal|Instagram: @Travel\.by\.petal|ExchangeRate-API|Open-Meteo|[A-Z]{3}|USD|EUR|GBP|PDF|CSV|A\+|A-|A|AI|OK|km|kg|°C|%)$/;
    const out = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.textContent.replace(/\s+/g, ' ').trim();
      if (!t) continue;
      const el = n.parentElement;
      if (!el || el.closest('script,style,noscript,[hidden],[aria-hidden="true"]')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      // visible anywhere up the tree?
      let p = el, hidden = false; while (p) { const c = getComputedStyle(p); if (c.display === 'none') { hidden = true; break; } p = p.parentElement; }
      if (hidden) continue;
      if (lang === 'he') { if (/[A-Za-z]{3,}/.test(t) && !allow.test(t)) out.add(t.slice(0, 90)); }
      else { if (/[\u0590-\u05FF]/.test(t)) out.add(t.slice(0, 90)); }
    }
    // attributes
    const attrs = [];
    document.querySelectorAll('[placeholder],[aria-label],[title]').forEach(e => {
      for (const a of ['placeholder', 'aria-label', 'title']) { const v = e.getAttribute(a); if (!v) continue; if (lang === 'he' ? (/[A-Za-z]{4,}/.test(v) && !/[\u0590-\u05FF]/.test(v) && !allow.test(v)) : /[\u0590-\u05FF]/.test(v)) attrs.push(a + '=' + v.slice(0, 60)); }
    });
    return { text: [...out], attrs: [...new Set(attrs)] };
  }, lang);
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})();
