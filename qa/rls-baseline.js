const { newUser, client, sql, mailsFor } = require('./testlib');
(async () => {
  const anon = client();
  await anon.from('trip_requests').insert({ full_name: 'Victim Customer', phone: '050-1234567', email: 'victim@example.com', destination: 'Rome' });
  const u = await newUser('attacker');
  console.log('confirmation mails sent to attacker:', mailsFor(u.email).length);
  const r1 = await u.c.from('trip_requests').select('full_name,email,phone');
  console.log('[BUG] customer reads ALL trip requests:', r1.error ? r1.error.message : r1.data.length + ' rows, e.g. ' + JSON.stringify(r1.data[0]));
  const r2 = await u.c.from('destinations').update({ title_he: 'HACKED' }).eq('slug', 'dubai').select();
  console.log('[BUG] customer edits destinations:', r2.error ? r2.error.message : (r2.data.length ? 'UPDATED' : 'no rows'));
  const r3 = await u.c.from('user_profiles').update({ role: 'admin' }).eq('id', u.id).select();
  console.log('[BUG] customer self-promotes to admin:', r3.error ? r3.error.message : JSON.stringify(r3.data));
  const r4 = await u.c.from('chatbot_logs').select('*');
  console.log('[BUG] customer reads chat logs:', r4.error ? r4.error.message : r4.data.length + ' rows');
  await sql(`update destinations set title_he='דובאי' where slug='dubai'`);
})().catch(e => { console.error(e); process.exit(1); });
