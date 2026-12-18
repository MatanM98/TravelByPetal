const { sql, newUser, client } = require('./testlib.js');
(async () => {
  const admin = await newUser('auditadm', { name: 'Audit Admin' });
  await sql(`update public.user_profiles set role='admin' where id=$1`, [admin.id]);
  const cust = await newUser('auditcust', { name: 'Cust' });
  const { c } = admin;
  // request create by anon, then status change by admin
  const anon = client();
  const ins = await anon.from('trip_requests').insert({ full_name: 'Audit Guy', phone: '0501234567', email: cust.email, destination: 'Rome' });
  if (ins.error) throw ins.error;
  const req = (await sql(`select id from trip_requests where full_name='Audit Guy' order by created_at desc limit 1`))[0];
  let r = await c.from('trip_requests').update({ status: 'contacted', admin_notes: 'called' }).eq('id', req.id); if (r.error) throw r.error;
  r = await c.from('quotes').insert({ request_id: req.id, customer_name: 'Audit Guy', customer_email: cust.email, description: 'Rome trip', items: [{description:'Flight', amount: 1000}], total_amount: 1000, currency: 'ILS', status: 'draft' }).select().single(); if (r.error) throw r.error;
  const q = r.data;
  r = await c.from('quotes').update({ status: 'sent' }).eq('id', q.id); if (r.error) throw r.error;
  r = await c.from('quotes').update({ total_amount: 1200, items: [{description:'Flight', amount: 1200}] }).eq('id', q.id); if (r.error) throw r.error;
  r = await cust.c.rpc('respond_to_quote', { p_quote_id: q.id, p_response: 'accepted' }); console.log('respond', r.error && r.error.message, r.data);
  r = await c.rpc('admin_set_user_role', { p_user_id: cust.id, p_role: 'agent' }); if (r.error) throw r.error;
  r = await c.rpc('admin_set_user_banned', { p_user_id: cust.id, p_banned: true }); if (r.error) throw r.error;
  r = await c.rpc('admin_set_user_banned', { p_user_id: cust.id, p_banned: false }); if (r.error) throw r.error;
  r = await c.from('testimonials').insert({ author_name: 'T', author_initials: 'T', review_text: 'x', stars: 5, is_active: false }).select().single(); if (r.error) throw r.error;
  r = await c.from('testimonials').update({ is_active: true }).eq('id', r.data.id); if (r.error) throw r.error;
  r = await c.rpc('admin_purge_old_data', { p_months: 24 }); console.log('purge', r.error && r.error.message, JSON.stringify(r.data));
  r = await c.rpc('admin_purge_old_data', { p_months: 1 }); console.log('purge 1 month (expect error):', r.error && r.error.message);
  r = await cust.c.rpc('admin_purge_old_data', { p_months: 24 }); console.log('purge by non-admin (expect forbidden):', r.error && r.error.message);
  // customer (now agent) — demote back, check log read
  r = await c.rpc('admin_set_user_role', { p_user_id: cust.id, p_role: 'customer' }); if (r.error) throw r.error;
  r = await cust.c.from('activity_log').select('*'); console.log('customer reads log rows:', r.data && r.data.length, r.error && r.error.message);
  r = await cust.c.from('activity_log').insert({ action: 'x' }); console.log('customer insert log (expect denied):', r.error && r.error.message);
  r = await c.from('activity_log').delete().neq('id', 0); console.log('admin delete log (expect denied/0):', r.error && r.error.message, r.count);
  r = await c.rpc('admin_delete_user', { p_user_id: cust.id }); if (r.error) throw r.error;
  r = await c.from('activity_log').select('created_at,actor_email,action,entity,summary,details').order('id', { ascending: true });
  console.log(r.error || r.data.filter(x => x.actor_email === admin.email || x.summary === 'Audit Guy' || x.summary === cust.email).map(x => `${x.action} | ${x.entity} | ${x.summary} | ${JSON.stringify(x.details)} | by ${x.actor_email.split('@')[0]}`).join('\n'));
  await sql(`delete from trip_requests where full_name='Audit Guy'`);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
