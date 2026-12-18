/* =========================================================
   Admin — users: search / filters, roles, block, password reset,
   delete, full profile (requests, quotes, saved trips & places).
   Role / block / delete are admin-only (enforced in the database too).
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;
    const PER = 25;

    ADM.loadUsers = async force => {
        const d = ADM.data;
        if (!force && d.users && Date.now() - (d.usersAt || 0) < 60000) return { data: d.users };
        const r = await ADM.q(sb.rpc('admin_list_users'));
        if (!r.error) { d.users = r.data || []; d.usersAt = Date.now(); }
        return r;
    };
    const findUser = id => (ADM.data.users || []).find(u => u.id === id);
    const userStatus = u => (u.is_banned ? 'blocked' : !u.email_confirmed ? 'unconfirmed' : 'active');
    const STATUS = { active: ['פעיל', 'Active', 'ok'], blocked: ['חסום', 'Blocked', 'bad'], unconfirmed: ['לא אימת אימייל', 'Email not confirmed', 'warn'] };
    const statusPill = u => { const s = STATUS[userStatus(u)]; return html`<span class="pill ${s[2]}">${t(s[0], s[1])}</span>`; };
    const nameOf = u => (u.full_name || '').trim() || String(u.email || '').split('@')[0];
    const isMe = u => ADM.state.user && u.id === ADM.state.user.id;

    const S = { q: '', role: '', status: '', sort: 'new', page: 1 };
    let root = null;

    function filtered() {
        const out = (ADM.data.users || []).filter(u => {
            if (S.role === 'staff' ? (u.role !== 'admin' && u.role !== 'agent') : (S.role && u.role !== S.role)) return false;
            if (S.status && userStatus(u) !== S.status) return false;
            return ADM.matches(S.q, u.full_name, u.email, u.phone);
        });
        const time = v => (v ? new Date(v).getTime() : 0);
        if (S.sort === 'login') out.sort((a, b) => time(b.last_sign_in_at) - time(a.last_sign_in_at));
        else if (S.sort === 'requests') out.sort((a, b) => (Number(b.requests_count) - Number(a.requests_count)) || time(b.created_at) - time(a.created_at));
        else if (S.sort === 'name') out.sort((a, b) => nameOf(a).localeCompare(nameOf(b), TBP.lang() === 'en' ? 'en' : 'he'));
        return out;
    }

    function kpisTpl() {
        const list = ADM.data.users || [];
        const week = Date.now() - 7 * 86400000;
        const month = Date.now() - 30 * 86400000;
        const kpi = (label, value, foot, filter) => html`<button type="button" class="kpi" data-act="kpi" data-filter="${filter || ''}"><span class="k-label">${label}</span><span class="k-value">${ADM.n(value)}</span><span class="k-foot">${foot}</span></button>`;
        return html`<div class="kpis k6" style="margin-bottom:14px">
            ${kpi(t('משתמשים רשומים', 'Registered users'), list.length, t('סה״כ חשבונות באתר', 'accounts in total'), 'all')}
            ${kpi(t('הצטרפו השבוע', 'Joined this week'), list.filter(u => new Date(u.created_at) >= week).length, t('ב-7 הימים האחרונים', 'in the last 7 days'), 'new')}
            ${kpi(t('פעילים החודש', 'Active this month'), list.filter(u => u.last_sign_in_at && new Date(u.last_sign_in_at) >= month).length, t('התחברו ב-30 יום', 'signed in within 30 days'), 'login')}
            ${kpi(t('צוות', 'Team'), list.filter(u => u.role === 'admin' || u.role === 'agent').length, t('מנהלים ונציגים', 'admins and agents'), 'staff')}
            ${kpi(t('לא אימתו אימייל', 'Unconfirmed'), list.filter(u => !u.email_confirmed).length, t('לא יוכלו להתחבר עד האימות', 'cannot sign in until confirmed'), 'unconfirmed')}
            ${kpi(t('חסומים', 'Blocked'), list.filter(u => u.is_banned).length, t('לא יכולים להתחבר', 'cannot sign in'), 'blocked')}
        </div>`;
    }

    function rowTpl(u) {
        return html`<tr data-open="${u.id}">
            <td class="primary" data-label=""><div class="cell-flex"><span class="av" aria-hidden="true">${ADM.initials(nameOf(u))}</span>
                <div style="min-width:0"><div class="cell-main">${nameOf(u)}${isMe(u) ? html` <span class="pill info">${t('אני', 'Me')}</span>` : ''}</div><div class="cell-sub em" title="${u.email || ''}">${u.email || ''}</div></div></div></td>
            <td data-label="${t('תפקיד', 'Role')}">${ADM.roleBadge(u.role)}</td>
            <td data-label="${t('הצטרפות', 'Joined')}"><span class="nowrap">${ADM.date(u.created_at)}</span></td>
            <td data-label="${t('כניסה אחרונה', 'Last sign-in')}"><span class="nowrap">${u.last_sign_in_at ? ADM.ago(u.last_sign_in_at) : t('עוד לא התחבר/ה', 'Never')}</span></td>
            <td class="num" data-label="${t('בקשות', 'Requests')}">${ADM.n(u.requests_count)}</td>
            <td class="num" data-label="${t('מסלולים / יעדים', 'Trips / places')}">${ADM.n(u.trips_count)} / ${ADM.n(u.saved_count)}</td>
            <td data-label="${t('סטטוס', 'Status')}">${statusPill(u)}</td>
            <td class="act" data-label=""><button type="button" class="icon-btn" data-act="open" data-id="${u.id}" aria-label="${t('פרופיל של ', 'Profile of ') + nameOf(u)}" title="${t('פרופיל', 'Profile')}">⋯</button></td>
        </tr>`;
    }

    function renderList() {
        if (!root || !ADM.data.users) return;
        ADM.set(root.querySelector('[data-slot="kpis"]'), kpisTpl());
        const list = filtered();
        const pages = Math.max(1, Math.ceil(list.length / PER));
        if (S.page > pages) S.page = pages;
        const body = root.querySelector('[data-slot="list"]');
        if (!list.length) {
            ADM.set(body, ADM.emptyTpl('🔍', t('לא נמצאו משתמשים', 'No matching users'), t('נסו חיפוש או סינון אחר.', 'Try another search or filter.')));
            return;
        }
        ADM.set(body, html`<div class="tbl-wrap"><table class="tbl"><caption class="visually-hidden">${t('משתמשים', 'Users')}</caption><thead><tr>
            <th scope="col">${t('משתמש', 'User')}</th><th scope="col">${t('תפקיד', 'Role')}</th><th scope="col">${t('הצטרפות', 'Joined')}</th><th scope="col">${t('כניסה אחרונה', 'Last sign-in')}</th>
            <th scope="col" class="num">${t('בקשות', 'Requests')}</th><th scope="col" class="num">${t('מסלולים / יעדים', 'Trips / places')}</th><th scope="col">${t('סטטוס', 'Status')}</th>
            <th scope="col"><span class="visually-hidden">${t('פעולות', 'Actions')}</span></th></tr></thead>
            <tbody>${list.slice((S.page - 1) * PER, S.page * PER).map(rowTpl)}</tbody></table></div>${ADM.pager(list.length, S.page, PER, 'page')}`);
    }

    function exportCsv() {
        const list = filtered();
        if (!list.length) { TBP.toast(t('אין משתמשים לייצוא', 'Nothing to export'), 'warn'); return; }
        ADM.csv('users-' + ADM.isoDate(new Date()) + '.csv',
            [t('שם', 'Name'), t('אימייל', 'Email'), t('טלפון', 'Phone'), t('תפקיד', 'Role'), t('הצטרפות', 'Joined'), t('כניסה אחרונה', 'Last sign-in'), t('סטטוס', 'Status'), t('שיטת כניסה', 'Sign-in method'), t('בקשות', 'Requests'), t('מסלולים', 'Trips'), t('יעדים שמורים', 'Saved places')],
            list.map(u => [u.full_name, u.email, u.phone, ADM.label(ADM.ROLES, u.role), ADM.dateTime(u.created_at), u.last_sign_in_at ? ADM.dateTime(u.last_sign_in_at) : '',
                t(STATUS[userStatus(u)][0], STATUS[userStatus(u)][1]), u.provider, u.requests_count, u.trips_count, u.saved_count]));
    }

    /* ---------- Profile drawer ---------- */
    function drawerTpl(u) {
        const admin = ADM.isAdmin();
        const me = isMe(u);
        const wa = ADM.waTo(u.phone, 'היי ' + ADM.firstName(u.full_name) + ', כאן פטל מ-Travel By Petal 🌸');
        const mail = ADM.mailTo(u.email, 'Travel By Petal', 'היי ' + ADM.firstName(u.full_name) + ',\n\n');
        return html`
            <div class="user-head dsec"><span class="av lg" aria-hidden="true">${ADM.initials(nameOf(u))}</span>
                <div style="min-width:0"><div class="inline-actions">${ADM.roleBadge(u.role)} ${statusPill(u)}</div>
                <div class="small muted" style="margin-top:4px">${t('הצטרף/ה ', 'Joined ')}${ADM.date(u.created_at)} · ${u.last_sign_in_at ? t('כניסה אחרונה ', 'last sign-in ') + ADM.ago(u.last_sign_in_at) : t('עוד לא התחבר/ה', 'never signed in')}</div></div></div>
            <div class="action-row">
                ${wa ? html`<a class="btn btn-whatsapp btn-sm" href="${wa}" target="_blank" rel="noopener noreferrer">💬 ${t('וואטסאפ', 'WhatsApp')}</a>` : ''}
                ${mail ? html`<a class="btn btn-outline btn-sm" href="${mail}">✉️ ${t('אימייל', 'Email')}</a>` : ''}
                ${!u.email_confirmed ? html`<button type="button" class="btn btn-outline btn-sm" data-act="u-resend" data-id="${u.id}">📨 ${t('שליחה חוזרת של מייל האימות', 'Resend confirmation email')}</button>` : ''}
                <button type="button" class="btn btn-outline btn-sm" data-act="u-reset" data-id="${u.id}">🔑 ${t('שליחת מייל לאיפוס סיסמה', 'Send password reset email')}</button>
            </div>
            <div class="dsec"><h3>${t('פרטים', 'Details')}</h3><dl class="kv">
                <dt>${t('אימייל', 'Email')}</dt><dd class="ltr">${u.email || '—'}</dd>
                <dt>${t('טלפון', 'Phone')}</dt><dd class="ltr">${u.phone || '—'}</dd>
                <dt>${t('שיטת כניסה', 'Sign-in method')}</dt><dd>${u.provider === 'google' ? 'Google' : t('אימייל וסיסמה', 'Email & password')}</dd>
                <dt>${t('אימות אימייל', 'Email confirmed')}</dt><dd>${u.email_confirmed ? t('כן', 'Yes') : t('לא', 'No')}</dd>
                <dt>${t('מזהה', 'ID')}</dt><dd class="ltr small muted">${u.id}</dd>
            </dl></div>
            <div class="dsec"><h3>${t('הרשאות וחשבון', 'Access & account')}</h3>
                ${admin ? html`
                    <div class="field-inline" style="flex-wrap:wrap">
                        <label for="uRole" class="ctl-label">${t('תפקיד', 'Role')}</label>
                        <select id="uRole" class="ctl">${ADM.ROLES.map(r => html`<option value="${r[0]}"${r[0] === u.role ? ADM.raw(' selected') : ''}>${t(r[1], r[2])}</option>`)}</select>
                        <button type="button" class="btn btn-outline btn-sm" data-act="u-role" data-id="${u.id}">${t('עדכון תפקיד', 'Update role')}</button>
                    </div>
                    <p class="small muted" style="margin-top:-4px">${t('מנהל: גישה מלאה. נציג: בקשות, הצעות, תוכן ונתונים — בלי ניהול משתמשים. לקוח: רק האזור האישי.', 'Admin: full access. Agent: requests, quotes, content and data — no user management. Customer: personal area only.')}</p>
                    ${me ? html`<p class="notice warning small">${t('זה החשבון שלכם. חסימה ומחיקה אינן זמינות עבור החשבון שלכם.', 'This is your own account. Blocking and deleting are not available for it.')}</p>` : html`
                    <div class="inline-actions">
                        <button type="button" class="btn ${u.is_banned ? 'btn-success' : 'btn-danger-outline'} btn-sm" data-act="u-ban" data-id="${u.id}">${u.is_banned ? t('ביטול החסימה', 'Unblock') : '⛔ ' + t('חסימת המשתמש', 'Block user')}</button>
                        <button type="button" class="btn btn-danger btn-sm" data-act="u-delete" data-id="${u.id}">🗑️ ${t('מחיקת המשתמש', 'Delete user')}</button>
                    </div>`}`
                : html`<p class="notice small">${t('רק מנהל/ת יכול/ה לשנות הרשאות, לחסום או למחוק משתמשים.', 'Only an administrator can change roles, block or delete users.')}</p>`}
            </div>
            <div class="dsec"><h3>${t('בקשות טיול', 'Trip requests')} (${ADM.n(u.requests_count)})</h3><div data-slot="u-req"><div class="skel skel-line"></div></div></div>
            <div class="dsec"><h3>${t('הצעות מחיר', 'Quotes')}</h3><div data-slot="u-quotes"><div class="skel skel-line"></div></div></div>
            <div class="dsec"><h3>${t('מסלולים שמורים', 'Saved trips')} (${ADM.n(u.trips_count)})</h3><div data-slot="u-trips"><div class="skel skel-line"></div></div></div>
            <div class="dsec"><h3>${t('יעדים שמורים', 'Saved places')} (${ADM.n(u.saved_count)})</h3><div data-slot="u-saved"><div class="skel skel-line"></div></div></div>`;
    }

    async function fillRelated(u, el) {
        const none = text => html`<p class="muted small" style="margin:0">${text}</p>`;
        const email = String(u.email || '').toLowerCase();
        const [rq, qq, tr, sd] = await Promise.all([
            ADM.loadRequests(), ADM.loadQuotes(),
            ADM.q(sb.from('saved_trips').select('id,title,destination,days,travelers,total_estimate,created_at').eq('user_id', u.id).order('created_at', { ascending: false })),
            ADM.q(sb.from('saved_destinations').select('created_at, destinations(slug,title_he,title_en)').eq('user_id', u.id).order('created_at', { ascending: false }))
        ]);
        if (!document.contains(el)) return;
        const slot = n => el.querySelector('[data-slot="' + n + '"]');
        const reqs = (rq.data || []).filter(r => r.user_id === u.id || String(r.email || '').toLowerCase() === email);
        ADM.set(slot('u-req'), reqs.length ? html`<ul class="mini-list">${reqs.map(r => html`<li><a href="#requests/${r.id}">${r.destination || t('בקשת טיול', 'Trip request')}</a>
            <span class="inline-actions"><span class="small muted">${ADM.date(r.created_at)}</span>${ADM.statusBadge(ADM.REQ_STATUS, r.status)}</span></li>`)}</ul>` : none(t('אין בקשות.', 'No requests.')));
        const quotes = (qq.data || []).filter(q => String(q.customer_email || '').toLowerCase() === email);
        ADM.set(slot('u-quotes'), quotes.length ? html`<ul class="mini-list">${quotes.map(q => html`<li><a href="#quotes/${q.id}">${q.description || t('הצעת מחיר', 'Quote')}</a>
            <span class="inline-actions"><span class="num small">${ADM.money(q.total_amount, q.currency)}</span>${ADM.statusBadge(ADM.QUOTE_STATUS, ADM.quoteStatus(q))}</span></li>`)}</ul>` : none(t('אין הצעות מחיר.', 'No quotes.')));
        ADM.set(slot('u-trips'), tr.error ? none(TBP.errMsg(tr.error)) : (tr.data || []).length ? html`<ul class="mini-list">${tr.data.map(x => html`<li><span><strong>${x.title || x.destination || t('מסלול', 'Trip')}</strong>
            <span class="small muted"> · ${x.destination || ''} · ${ADM.n(x.days)} ${t('ימים', 'days')} · ${ADM.n(x.travelers)} ${t('נוסעים', 'travellers')}</span></span><span class="small muted">${ADM.date(x.created_at)}</span></li>`)}</ul>` : none(t('אין מסלולים שמורים.', 'No saved trips.')));
        ADM.set(slot('u-saved'), sd.error ? none(TBP.errMsg(sd.error)) : (sd.data || []).length ? html`<ul class="mini-list">${sd.data.map(x => {
            const d = x.destinations || {};
            return html`<li><span>${t(d.title_he || d.title_en || d.slug || '—', d.title_en || d.title_he || d.slug || '—')}</span><span class="small muted">${ADM.date(x.created_at)}</span></li>`;
        })}</ul>` : none(t('אין יעדים שמורים.', 'No saved places.')));
    }

    function openDrawer(id) {
        const u = findUser(id);
        if (!u) {
            TBP.toast(t('המשתמש לא נמצא (ייתכן שנמחק)', 'User not found (they may have been deleted)'), 'warn');
            ADM.setHashQuiet('users');
            return;
        }
        const el = ADM.drawer.open({
            key: 'users/' + id,
            title: nameOf(u),
            sub: html`<span class="ltr">${u.email || ''}</span>`,
            body: drawerTpl(u),
            foot: html`<span class="end"><button type="button" class="btn btn-ghost btn-sm" data-drawer-close>${t('סגירה', 'Close')}</button></span>`
        });
        el.addEventListener('click', onDrawerClick);
        fillRelated(u, el);
    }

    function rerender(u) {
        renderList();
        if (ADM.drawer.isOpen('users/' + u.id)) {
            const el = ADM.drawer.el;
            ADM.set(el.querySelector('.drawer-b'), drawerTpl(u));
            fillRelated(u, el);
        }
    }

    async function onDrawerClick(e) {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const u = findUser(b.getAttribute('data-id'));
        if (!u) return;
        const act = b.getAttribute('data-act');
        const name = nameOf(u);
        if (act === 'u-role') {
            const role = document.getElementById('uRole').value;
            if (role === u.role) { TBP.toast(t('זה כבר התפקיד הנוכחי', 'That is already the current role'), 'info'); return; }
            const me = isMe(u);
            const roleName = ADM.label(ADM.ROLES, role);
            const explain = role === 'admin' ? t('למנהל יש גישה מלאה, כולל ניהול משתמשים ומחיקה.', 'Admins have full access, including user management and deletion.')
                : role === 'agent' ? t('נציג יכול לנהל בקשות, הצעות ותוכן — בלי ניהול משתמשים.', 'Agents manage requests, quotes and content — not users.')
                    : t('הגישה לפאנל הניהול תוסר.', 'Access to the admin panel will be removed.');
            const ok = await TBP.confirm({
                title: t('לשנות תפקיד?', 'Change role?'),
                message: (me ? t('זה החשבון שלכם! ', 'This is your own account! ') : '') + name + ' → ' + roleName + '.\n' + explain,
                confirmText: t('עדכון', 'Update'), danger: me || role === 'admin'
            });
            if (!ok) { document.getElementById('uRole').value = u.role; return; }
            const r = await ADM.run(sb.rpc('admin_set_user_role', { p_user_id: u.id, p_role: role }), t('התפקיד עודכן', 'Role updated'));
            if (!r) { document.getElementById('uRole').value = u.role; return; }
            u.role = role;
            if (me) { setTimeout(() => location.reload(), 800); return; }
            rerender(u);
        } else if (act === 'u-ban') {
            const ban = !u.is_banned;
            const ok = await TBP.confirm({
                title: ban ? t('לחסום את המשתמש?', 'Block this user?') : t('לבטל את החסימה?', 'Unblock this user?'),
                message: ban ? name + t(' ינותק מכל המכשירים ולא יוכל להתחבר עד שתבטלו את החסימה. הנתונים שלו נשמרים.', ' will be signed out everywhere and cannot sign in until unblocked. Their data is kept.')
                    : name + t(' יוכל להתחבר שוב.', ' will be able to sign in again.'),
                confirmText: ban ? t('חסימה', 'Block') : t('ביטול החסימה', 'Unblock'), danger: ban
            });
            if (!ok) return;
            const r = await ADM.run(sb.rpc('admin_set_user_banned', { p_user_id: u.id, p_banned: ban }), ban ? t('המשתמש נחסם', 'User blocked') : t('החסימה בוטלה', 'User unblocked'));
            if (!r) return;
            u.is_banned = ban;
            rerender(u);
        } else if (act === 'u-delete') {
            const word = t('מחיקה', 'DELETE');
            const ok = await TBP.confirm({
                title: t('למחוק את המשתמש לצמיתות?', 'Permanently delete this user?'),
                message: t('החשבון של ', 'The account of ') + name + t(' יימחק יחד עם המסלולים והיעדים השמורים שלו. בקשות טיול והצעות מחיר יישמרו בלי קישור לחשבון. אי אפשר לבטל.', ' will be deleted along with their saved trips and places. Trip requests and quotes are kept without the link. This cannot be undone.'),
                confirmText: t('מחיקה לצמיתות', 'Delete permanently'), danger: true, requireText: word
            });
            if (!ok) return;
            const r = await ADM.run(sb.rpc('admin_delete_user', { p_user_id: u.id }), t('המשתמש נמחק', 'User deleted'));
            if (!r) return;
            ADM.data.users = (ADM.data.users || []).filter(x => x.id !== u.id);
            (ADM.data.requests || []).forEach(x => { if (x.user_id === u.id) x.user_id = null; });
            await ADM.drawer.close(true);
            renderList();
        } else if (act === 'u-reset') {
            const ok = await TBP.confirm({
                title: t('לשלוח מייל לאיפוס סיסמה?', 'Send a password reset email?'),
                message: t('נשלח קישור לבחירת סיסמה חדשה אל ', 'A link to choose a new password will be sent to ') + u.email,
                confirmText: t('שליחה', 'Send')
            });
            if (!ok) return;
            await ADM.run(sb.auth.resetPasswordForEmail(u.email, { redirectTo: ADM.siteUrl('dashboard.html') }), t('המייל נשלח', 'Email sent'));
        } else if (act === 'u-resend') {
            await ADM.run(sb.auth.resend({ type: 'signup', email: u.email, options: { emailRedirectTo: ADM.siteUrl('dashboard.html') } }), t('מייל האימות נשלח שוב', 'Confirmation email sent again'));
        }
    }

    async function load(force) {
        const body = root.querySelector('[data-slot="list"]');
        if (!ADM.data.users) ADM.set(body, ADM.loadingTpl(6));
        else body.classList.add('is-loading');
        const r = await ADM.loadUsers(force);
        body.classList.remove('is-loading');
        if (r.error) { ADM.set(body, ADM.errorTpl(r.error, 'retry')); return false; }
        renderList();
        return true;
    }

    ADM.section('users', {
        title: () => t('משתמשים', 'Users'),
        sub: () => t('החשבונות שנפתחו באתר, הרשאות וצוות', 'Site accounts, permissions and team'),
        init(el) {
            root = el;
            ADM.set(el, html`<div data-slot="kpis"></div>
                <div class="toolbar">
                    <label class="search grow"><span class="visually-hidden">${t('חיפוש', 'Search')}</span><input type="search" data-slot="q" placeholder="${t('חיפוש לפי שם, אימייל או טלפון…', 'Search by name, email or phone…')}"></label>
                    <label class="ctl-label"><span class="visually-hidden">${t('תפקיד', 'Role')}</span><select class="ctl" data-slot="role">
                        <option value="">${t('כל התפקידים', 'All roles')}</option><option value="staff">${t('צוות (מנהלים + נציגים)', 'Team (admins + agents)')}</option>
                        ${ADM.ROLES.map(r => html`<option value="${r[0]}">${t(r[1], r[2])}</option>`)}</select></label>
                    <label class="ctl-label"><span class="visually-hidden">${t('סטטוס', 'Status')}</span><select class="ctl" data-slot="status">
                        <option value="">${t('כל הסטטוסים', 'All statuses')}</option>${Object.keys(STATUS).map(k => html`<option value="${k}">${t(STATUS[k][0], STATUS[k][1])}</option>`)}</select></label>
                    <label class="ctl-label"><span class="visually-hidden">${t('מיון', 'Sort')}</span><select class="ctl" data-slot="sort">
                        <option value="new">${t('הצטרפו לאחרונה', 'Newest')}</option><option value="login">${t('כניסה אחרונה', 'Last sign-in')}</option>
                        <option value="requests">${t('הכי הרבה בקשות', 'Most requests')}</option><option value="name">${t('לפי שם', 'By name')}</option></select></label>
                    <span class="end"><button type="button" class="btn btn-outline btn-sm" data-act="csv">⬇️ ${t('ייצוא ל-CSV', 'Export CSV')}</button></span>
                </div>
                <div data-slot="list"></div>`);
            ADM.onSearch(el.querySelector('[data-slot="q"]'), q => { S.q = q; S.page = 1; renderList(); });
            el.addEventListener('change', e => {
                const slot = e.target.getAttribute('data-slot');
                if (slot === 'role' || slot === 'status' || slot === 'sort') { S[slot] = e.target.value; S.page = 1; renderList(); }
            });
            el.addEventListener('click', e => {
                const b = e.target.closest('[data-act]');
                if (b) {
                    const act = b.getAttribute('data-act');
                    if (act === 'page') { S.page = Number(b.getAttribute('data-page')) || 1; renderList(); }
                    else if (act === 'csv') exportCsv();
                    else if (act === 'open') ADM.go('users', b.getAttribute('data-id'));
                    else if (act === 'retry') load(true);
                    else if (act === 'kpi') {
                        const f = b.getAttribute('data-filter');
                        Object.assign(S, { role: '', status: '', sort: 'new', page: 1 });
                        if (f === 'staff') S.role = 'staff';
                        else if (f === 'blocked' || f === 'unconfirmed') S.status = f;
                        else if (f === 'login') S.sort = 'login';
                        root.querySelector('[data-slot="role"]').value = S.role;
                        root.querySelector('[data-slot="status"]').value = S.status;
                        root.querySelector('[data-slot="sort"]').value = S.sort;
                        renderList();
                    }
                    return;
                }
                const row = e.target.closest('tr[data-open]');
                if (row && !e.target.closest('a, button, select, input')) ADM.go('users', row.getAttribute('data-open'));
            });
        },
        async show(param) {
            const ok = await load(false);
            if (ok && param) openDrawer(param);
        },
        refresh(force) { return load(force); },
        renderList
    });
})();
