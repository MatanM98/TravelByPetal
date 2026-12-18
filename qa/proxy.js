// Kong-like gateway: /rest/v1 -> PostgREST :3000, /auth/v1 -> GoTrue :9999, CORS everywhere
const http = require('http');
const routes = [['/rest/v1', 3000], ['/auth/v1', 9999]];
http.createServer((req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': req.headers.origin || '*',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*',
    'Access-Control-Expose-Headers': 'Content-Range, X-Total-Count, x-supabase-api-version',
  };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const r = routes.find(([p]) => req.url.startsWith(p + '/') || req.url === p || req.url.startsWith(p + '?'));
  if (!r) { res.writeHead(404, cors); return res.end('no route'); }
  const path = req.url.slice(r[0].length) || '/';
  const headers = { ...req.headers, host: '127.0.0.1:' + r[1] };
  const up = http.request({ host: '127.0.0.1', port: r[1], method: req.method, path, headers }, (ur) => {
    const h = { ...ur.headers };
    for (const k of Object.keys(h)) if (k.toLowerCase().startsWith('access-control-')) delete h[k];
    res.writeHead(ur.statusCode, { ...h, ...cors });
    ur.pipe(res);
  });
  up.on('error', (e) => { res.writeHead(502, cors); res.end(String(e)); });
  req.pipe(up);
}).listen(54321, '127.0.0.1', () => console.log('gateway on 54321'));
