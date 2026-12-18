const http = require('http'); const { spawn } = require('child_process'); const { chromium } = require('playwright'); const { install } = require('./harness');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const mock = http.createServer((q, s) => { let b=''; q.on('data', c => b += c); q.on('end', () => { s.writeHead(200, {'content-type':'application/json'}); s.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'AI-REPLY: מלאו את טופס בקשת הטיול' }] } }] })); }); }).listen(4821);
  const bot = spawn(process.execPath, [require('path').join(__dirname, '..', 'whatsapp-bot', 'server.js')], { env: { PATH: process.env.PATH, NODE_PATH: process.env.NODE_PATH, PORT: '4822', GEMINI_API_KEY: 'k', GEMINI_API_BASE: 'http://127.0.0.1:4821' }, stdio: 'ignore' });
  await sleep(800);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await install(ctx, {});
  await ctx.unroute('**/api/chat**').catch(() => {});
  const p = await ctx.newPage();
  await p.goto('http://localhost:8080/index.html', { waitUntil: 'networkidle' });
  await p.evaluate(() => { TBP.config.CHAT_API_URL = 'http://127.0.0.1:4822/api/chat'; });
  await p.click('#chatbotToggle'); await sleep(500);
  await p.fill('#chatbotInput', 'אני רוצה טיול לרומא'); await p.press('#chatbotInput', 'Enter');
  await p.waitForFunction(() => /AI-REPLY|טופס/.test(document.getElementById('chatbotMessages').textContent), null, { timeout: 15000 }).catch(() => {});
  const txt = await p.textContent('#chatbotMessages');
  console.log(/AI-REPLY/.test(txt) ? 'BROWSER_CHAT PASS' : 'BROWSER_CHAT FAIL: ' + txt.slice(-200));
  await b.close(); bot.kill(); mock.close();
})();
