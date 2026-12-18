const { createClient } = require('@supabase/supabase-js');
const { Client } = require('pg');
const fs = require('fs'); const path = require('path');
const keys = require('./keys.json');
const URL = 'http://127.0.0.1:54321';
async function sql(q, params) {
  const c = new Client({ host: '127.0.0.1', port: 54322, user: 'postgres', database: 'postgres' });
  await c.connect(); try { return (await c.query(q, params)).rows; } finally { await c.end(); }
}
function client() { return createClient(URL, keys.anon, { auth: { persistSession: false, autoRefreshToken: false } }); }
async function newUser(prefix = 'user', { confirm = true, password = 'secret123', name = '' } = {}) {
  const email = `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;
  const c = client();
  const su = await c.auth.signUp({ email, password, options: { data: { full_name: name || prefix } } });
  if (su.error) throw su.error;
  if (confirm) await sql(`update auth.users set email_confirmed_at = now() where email = $1`, [email]);
  const si = await c.auth.signInWithPassword({ email, password });
  if (si.error && confirm) throw si.error;
  return { c, email, id: su.data.user.id, password };
}
function mailsFor(email) {
  const dir = path.join(__dirname, 'mail');
  return fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f)))).filter(m => (m.to || '').includes(email));
}
module.exports = { sql, client, newUser, mailsFor, keys, URL };
