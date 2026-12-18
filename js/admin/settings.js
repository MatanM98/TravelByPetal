/* =========================================================
   Admin — settings: own-visit tracking, system health,
   account (password / sign out everywhere), data retention.
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;
    let root = null;

    const ok = text => html`<span class="pill ok">✓ ${text}</span>`;
    const bad = text => html`<span class="pill bad">✕ ${text}</span>`;
    const warn = text => html`<span class="pill warn">${text}</span>`;
    const wait = () => html`<span class="pill">${t('בודק…', 'Checking…')}</span>`;

    async function pingChat() {
        const url = TBP.config.CHAT_API_URL;
        if (!url) return null;
        let base;
        try { base = new URL(url).origin + '/'; } catch (e) { return null; }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 30000);
        const t0 = Date.now();
        try {
            await fetch(base, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
            return { ok: true, ms: Date.now() - t0 };
        } catch (e) {
            return { ok: false };
        } finally {
            clearTimeout(timer);
        }
    }

    async function runChecks() {
        const set = (k, v) => ADM.set(root.querySelector('[data-check="' + k + '"]'), v);
        ['db', 'upgrade', 'log', 'chat'].forEach(k => set(k, wait()));
        set('db', ok(t('מחובר', 'Connected')));
        const [ex, log] = await Promise.all([ADM.q(sb.rpc('admin_exists')), ADM.q(sb.from('activity_log').select('id', { count: 'exact', head: true }))]);
        set('upgrade', ex.error ? bad(TBP.errMsg(ex.error)) : ok(t('מותקן', 'Installed')));
        set('log', log.error ? warn(t('לא זמין — הריצו שוב את קובץ ה-SQL', 'Unavailable — re-run the SQL file')) : ok(t('פעיל', 'Active') + ' · ' + ADM.n(log.count) + t(' פעולות', ' entries')));
        const c = await pingChat();
        if (!root || !document.contains(root)) return;
        if (!c) set('chat', warn(t('לא מוגדר', 'Not configured')));
        else if (!c.ok) set('chat', bad(t('לא זמין — הצ׳אט מציג תשובות גיבוי', 'Unavailable — the chat shows fallback answers')));
        else set('chat', c.ms > 6000 ? ok(t('פעיל (התעורר משינה אחרי ' + Math.round(c.ms / 1000) + ' שנ׳)', 'Up (woke from sleep in ' + Math.round(c.ms / 1000) + 's)')) : ok(t('פעיל', 'Up')));
    }

    async function loadDataStats() {
        const box = root.querySelector('[data-slot="data-stats"]');
        if (!box) return;
        const tables = [['analytics_events', t('אירועי שימוש', 'Usage events')], ['chatbot_logs', t('הודעות צ׳אט', 'Chat messages')], ['affiliate_clicks', t('קליקים לשותפים', 'Partner clicks')]];
        const res = await Promise.all(tables.map(x => Promise.all([
            ADM.q(sb.from(x[0]).select('id', { count: 'exact', head: true })),
            ADM.q(sb.from(x[0]).select('created_at').order('created_at', { ascending: true }).limit(1))
        ])));
        ADM.set(box, html`<ul class="status-list">${tables.map((x, i) => {
            const [cnt, old] = res[i];
            const oldest = old.data && old.data[0] ? old.data[0].created_at : null;
            return html`<li><span>${x[1]}</span><span class="small muted">${cnt.error ? TBP.errMsg(cnt.error) : ADM.n(cnt.count) + (oldest ? t(' · הכי ישן: ', ' · oldest: ') + ADM.date(oldest) : '')}</span></li>`;
        })}</ul>`);
    }

    function render() {
        const u = ADM.state.user;
        const tracked = !TBP.noTrack();
        ADM.set(root, html`
            <div class="grid-2 cols">
                <div class="stack">
                <div class="panel"><div class="panel-h"><h2>${t('הסטטיסטיקה של האתר', 'Site statistics')}</h2></div>
                    <div class="set-row"><div class="st"><strong>${t('לא לספור את הביקורים שלי', 'Don\u2019t count my visits')}</strong>
                        <span>${t('כדי שהכניסות שלכם לאתר לא ינפחו את הנתונים. ההגדרה נשמרת רק בדפדפן הזה — הפעילו אותה גם בטלפון (מספיק להיכנס פעם אחת לפאנל).', 'So your own visits don\u2019t inflate the numbers. Saved in this browser only — also enable it on your phone (signing in to the panel once is enough).')}</span></div>
                        <label class="switch"><input type="checkbox" data-act="no-track"${tracked ? '' : ADM.raw(' checked')}><span class="tr" aria-hidden="true"></span><span class="visually-hidden">${t('לא לספור את הביקורים שלי', 'Don\u2019t count my visits')}</span></label></div>
                </div>
                <div class="panel"><div class="panel-h"><h2>${t('החשבון שלי', 'My account')}</h2></div>
                    <dl class="kv" style="margin-bottom:14px"><dt>${t('אימייל', 'Email')}</dt><dd class="ltr">${u.email}</dd><dt>${t('תפקיד', 'Role')}</dt><dd>${ADM.roleBadge(ADM.state.role)}</dd></dl>
                    <form id="pwForm" novalidate>
                        <div class="field-row">
                            <div class="field"><label for="pwNew">${t('סיסמה חדשה', 'New password')}</label><input id="pwNew" type="password" autocomplete="new-password" minlength="8" dir="ltr"></div>
                            <div class="field"><label for="pwNew2">${t('אימות הסיסמה', 'Confirm password')}</label><input id="pwNew2" type="password" autocomplete="new-password" minlength="8" dir="ltr"></div>
                        </div>
                        <p class="form-msg" id="pwMsg" role="alert"></p>
                        <div class="inline-actions"><button type="submit" class="btn btn-outline btn-sm">${t('עדכון סיסמה', 'Update password')}</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-act="signout-all">${t('התנתקות מכל המכשירים', 'Sign out on all devices')}</button></div>
                    </form>
                </div>
                <div class="panel"><div class="panel-h"><h2>${t('קיצורי דרך', 'Shortcuts')}</h2></div>
                <div class="inline-actions">
                    <a class="btn btn-outline btn-sm" href="${ADM.supabaseLink('')}" target="_blank" rel="noopener noreferrer">Supabase</a>
                    <a class="btn btn-outline btn-sm" href="${ADM.supabaseLink('sql/new')}" target="_blank" rel="noopener noreferrer">SQL Editor</a>
                    <a class="btn btn-outline btn-sm" href="${ADM.supabaseLink('auth/users')}" target="_blank" rel="noopener noreferrer">${t('משתמשים ב-Supabase', 'Supabase users')}</a>
                    <a class="btn btn-outline btn-sm" href="https://dashboard.render.com/" target="_blank" rel="noopener noreferrer">Render</a>
                    <a class="btn btn-ghost btn-sm" href="privacy.html" target="_blank" rel="noopener">${t('מדיניות פרטיות', 'Privacy policy')}</a>
                    <a class="btn btn-ghost btn-sm" href="accessibility.html" target="_blank" rel="noopener">${t('הצהרת נגישות', 'Accessibility statement')}</a>
                </div>
            </div>
                </div>
                <div class="stack">
                <div class="panel"><div class="panel-h"><h2>${t('מצב המערכת', 'System status')}</h2><span class="end"><button type="button" class="btn btn-ghost btn-sm" data-act="recheck">${t('בדיקה חוזרת', 'Check again')}</button></span></div>
                    <ul class="status-list">
                        <li><span>${t('מסד הנתונים (Supabase)', 'Database (Supabase)')}</span><span data-check="db"></span></li>
                        <li><span>${t('עדכון האבטחה (phase3)', 'Security upgrade (phase3)')}</span><span data-check="upgrade"></span></li>
                        <li><span>${t('יומן פעילות', 'Activity log')}</span><span data-check="log"></span></li>
                        <li><span>${t('שרת הצ׳אט (Render)', 'Chat server (Render)')}</span><span data-check="chat"></span></li>
                        <li><span>${t('כניסה עם Google', 'Google sign-in')}</span><span>${TBP.config.ENABLE_GOOGLE_LOGIN ? ok(t('פעילה', 'On')) : html`<span class="pill">${t('כבויה', 'Off')}</span>`}</span></li>
                    </ul>
                    <p class="small muted" style="margin:10px 0 0">${t('חשוב: מיילים של הרשמה ואיפוס סיסמה נשלחים מ-Supabase. שירות הדואר המובנה שלהם מוגבל לכמה הודעות בשעה — הגדירו SMTP משלכם ב-Authentication → Emails → SMTP Settings.', 'Important: sign-up and password emails are sent by Supabase. Their built-in mail service is limited to a few emails per hour — set up your own SMTP in Authentication → Emails → SMTP Settings.')}</p>
                </div>
                <div class="panel" data-admin-only${ADM.isAdmin() ? '' : ADM.raw(' hidden')}><div class="panel-h"><h2>${t('נתונים ופרטיות', 'Data & privacy')}</h2></div>
                    <p class="small muted" style="margin-top:0">${t('נתוני שימוש אנונימיים, שיחות צ׳אט וקליקים נצברים עם הזמן. מומלץ למחוק נתונים ישנים (למשל מעל שנתיים) — זה גם עיקרון של צמצום מידע לפי חוק הגנת הפרטיות. בקשות, הצעות ומשתמשים לא נמחקים.', 'Anonymous usage data, chat logs and clicks pile up over time. Deleting old data (e.g. older than two years) is good practice under privacy law. Requests, quotes and users are never deleted here.')}</p>
                    <div data-slot="data-stats"><div class="skel skel-line"></div><div class="skel skel-line"></div></div>
                    <div class="field-inline" style="margin-top:12px;flex-wrap:wrap">
                        <label class="ctl-label" for="purgeMonths">${t('מחיקת נתונים בני יותר מ-', 'Delete data older than')}</label>
                        <select id="purgeMonths" class="ctl"><option value="6">${t('6 חודשים', '6 months')}</option><option value="12">${t('12 חודשים', '12 months')}</option><option value="24" selected>${t('24 חודשים', '24 months')}</option><option value="36">${t('36 חודשים', '36 months')}</option></select>
                        <button type="button" class="btn btn-danger-outline btn-sm" data-act="purge">🧹 ${t('מחיקה', 'Delete')}</button>
                    </div>
                </div>
                </div>
            </div>`);
        runChecks();
        if (ADM.isAdmin()) loadDataStats();
    }

    async function changePassword(form) {
        const a = form.querySelector('#pwNew'), b = form.querySelector('#pwNew2'), msg = form.querySelector('#pwMsg');
        msg.className = 'form-msg error';
        if (a.value.length < 8) { msg.textContent = t('הסיסמה צריכה להכיל לפחות 8 תווים', 'The password needs at least 8 characters'); a.focus(); return; }
        if (a.value !== b.value) { msg.textContent = t('הסיסמאות לא תואמות', 'The passwords do not match'); b.focus(); return; }
        const btn = form.querySelector('[type="submit"]');
        btn.disabled = true;
        const r = await ADM.q(sb.auth.updateUser({ password: a.value }));
        btn.disabled = false;
        if (r.error) { msg.textContent = TBP.errMsg(r.error); return; }
        a.value = ''; b.value = '';
        msg.className = 'form-msg success';
        msg.textContent = t('הסיסמה עודכנה ✓', 'Password updated ✓');
    }

    async function purge() {
        const months = Number(root.querySelector('#purgeMonths').value);
        const ok2 = await TBP.confirm({
            title: t('למחוק נתונים ישנים?', 'Delete old data?'),
            message: t('יימחקו לצמיתות אירועי שימוש, הודעות צ׳אט וקליקים בני יותר מ-' + months + ' חודשים. הנתונים האלה ייעלמו גם מהגרפים.', 'Usage events, chat messages and clicks older than ' + months + ' months will be permanently deleted, including from the charts.'),
            confirmText: t('מחיקה', 'Delete'), danger: true
        });
        if (!ok2) return;
        const r = await ADM.run(sb.rpc('admin_purge_old_data', { p_months: months }));
        if (!r) return;
        const d = r.data || {};
        const cnt = (n, one, many, oneEn, manyEn) => t(n === 1 ? one : ADM.n(n) + ' ' + many, n === 1 ? oneEn : ADM.n(n) + ' ' + manyEn);
        const total = (d.events || 0) + (d.chat || 0) + (d.clicks || 0);
        TBP.toast(total ? t('נמחקו: ', 'Deleted: ') + [cnt(d.events || 0, 'אירוע אחד', 'אירועים', '1 event', 'events'), cnt(d.chat || 0, 'הודעה אחת', 'הודעות', '1 message', 'messages'), cnt(d.clicks || 0, 'קליק אחד', 'קליקים', '1 click', 'clicks')].join(', ')
            : t('לא נמצאו נתונים ישנים כל כך — לא נמחק דבר', 'No data that old — nothing was deleted'), 'success');
        ADM.data.analytics = {};
        loadDataStats();
    }

    ADM.section('settings', {
        title: () => t('הגדרות', 'Settings'),
        sub: () => t('מעקב, מצב המערכת והחשבון שלכם', 'Tracking, system status and your account'),
        init(el) {
            root = el;
            el.addEventListener('change', e => {
                if (e.target.matches('[data-act="no-track"]')) {
                    TBP.ls.set('tbp_no_track', e.target.checked ? '1' : '0');
                    TBP.toast(e.target.checked ? t('הביקורים שלכם בדפדפן הזה לא ייספרו', 'Your visits in this browser won\u2019t be counted')
                        : t('הביקורים שלכם בדפדפן הזה ייספרו בסטטיסטיקה', 'Your visits in this browser will be counted'), 'success');
                }
            });
            el.addEventListener('submit', e => {
                if (e.target.id === 'pwForm') { e.preventDefault(); changePassword(e.target); }
            });
            el.addEventListener('click', async e => {
                const b = e.target.closest('[data-act]');
                if (!b) return;
                const act = b.getAttribute('data-act');
                if (act === 'recheck') runChecks();
                else if (act === 'purge') purge();
                else if (act === 'signout-all') {
                    const yes = await TBP.confirm({ title: t('להתנתק מכל המכשירים?', 'Sign out on all devices?'), message: t('תצטרכו להתחבר מחדש בכל מכשיר, כולל זה.', 'You will need to sign in again everywhere, including here.'), confirmText: t('התנתקות', 'Sign out') });
                    if (yes) ADM.signOut('global');
                }
            });
        },
        show() { render(); },
        refresh() { render(); }
    });
})();
