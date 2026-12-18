/* =========================================================
   Admin — overview: this week's numbers, what needs attention,
   latest requests, traffic trend and recent team activity.
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;
    let root = null;

    function greeting() {
        const h = new Date().getHours();
        const name = ADM.firstName(TBP.displayName(ADM.state.user, ADM.state.profile));
        const g = h < 5 ? t('לילה טוב', 'Good night') : h < 12 ? t('בוקר טוב', 'Good morning') : h < 17 ? t('צהריים טובים', 'Good afternoon') : t('ערב טוב', 'Good evening');
        return g + (name ? ', ' + name : '') + ' 👋';
    }

    // Things that need someone to act, from the requests + quotes pipeline.
    function attentionItems() {
        const reqs = ADM.data.requests || [];
        const quotes = ADM.data.quotes || [];
        const now = Date.now();
        const day = 86400000;
        const items = [];
        const newReqs = reqs.filter(r => r.status === 'new');
        if (newReqs.length) {
            const oldest = newReqs.reduce((a, r) => (new Date(r.created_at) < new Date(a.created_at) ? r : a));
            const waited = Math.floor((now - new Date(oldest.created_at)) / day);
            items.push({ hot: true, icon: '📩', title: t(newReqs.length === 1 ? 'בקשת טיול חדשה מחכה לטיפול' : newReqs.length + ' בקשות טיול חדשות מחכות לטיפול', newReqs.length === 1 ? 'A new trip request is waiting' : newReqs.length + ' new trip requests are waiting'),
                text: waited >= 1 ? t((newReqs.length === 1 ? 'מחכה ' : 'הוותיקה מחכה ') + (waited === 1 ? 'יום אחד' : waited + ' ימים'), (newReqs.length === 1 ? 'waiting ' : 'the oldest has waited ') + (waited === 1 ? '1 day' : waited + ' days'))
                    : t((newReqs.length === 1 ? 'התקבלה ' : 'הכי ותיקה: ') + ADM.ago(oldest.created_at), (newReqs.length === 1 ? 'received ' : 'oldest: ') + ADM.ago(oldest.created_at)), go: ['requests', 'new'] });
        }
        // n === 1 gets its own wording (Hebrew has no "1 quotes")
        const say = (n, he1, heN, en1, enN) => t(n === 1 ? he1 : n + ' ' + heN, n === 1 ? en1 : n + ' ' + enN);
        const recent = q => q.customer_response_at && now - new Date(q.customer_response_at) < 14 * day;
        const accepted = quotes.filter(q => q.status === 'accepted' && recent(q));
        if (accepted.length) items.push({ hot: true, icon: '🎉', title: say(accepted.length, 'לקוח/ה אישר/ה הצעת מחיר', 'לקוחות אישרו הצעת מחיר', 'A customer accepted a quote', 'customers accepted a quote'), text: t('זמן לסגור את ההזמנה', 'time to finalise the booking'), go: ['quotes', 'accepted'] });
        const rejected = quotes.filter(q => q.status === 'rejected' && recent(q));
        if (rejected.length) items.push({ icon: '🤔', title: say(rejected.length, 'הצעת מחיר נדחתה לאחרונה', 'הצעות נדחו לאחרונה', 'A quote was declined recently', 'quotes were declined recently'), text: t('כדאי לברר מה אפשר לשפר', 'worth asking what could be improved'), go: ['quotes', 'rejected'] });
        const unseen = quotes.filter(q => ADM.quoteStatus(q) === 'sent' && now - new Date(q.updated_at || q.created_at) > 3 * day);
        if (unseen.length) items.push({ icon: '👀', title: say(unseen.length, 'הצעה שנשלחה עוד לא נצפתה', 'הצעות נשלחו ועוד לא נצפו', 'A sent quote has not been viewed', 'sent quotes have not been viewed'), text: t('שווה תזכורת קצרה בוואטסאפ', 'a short WhatsApp reminder could help'), go: ['quotes', 'sent'] });
        const soon = quotes.filter(ADM.quoteExpiringSoon || (() => false));
        if (soon.length) items.push({ icon: '⏳', title: say(soon.length, 'תוקף של הצעה אחת יפוג בקרוב', 'הצעות יפוג תוקפן בקרוב', 'A quote expires soon', 'quotes expire soon'), text: t('בתוך 3 ימים — שווה לבדוק עם הלקוח', 'within 3 days — worth checking with the customer'), go: ['quotes', 'soon'] });
        const drafts = quotes.filter(q => q.status === 'draft' && now - new Date(q.updated_at || q.created_at) > 2 * day);
        if (drafts.length) items.push({ icon: '📝', title: say(drafts.length, 'טיוטה אחת לא נשלחה', 'טיוטות לא נשלחו', 'A draft was never sent', 'drafts were never sent'), text: t('נוצרו לפני יותר מיומיים', 'created more than 2 days ago'), go: ['quotes', 'draft'] });
        const stuck = reqs.filter(r => r.status === 'contacted' && now - new Date(r.updated_at || r.created_at) > 7 * day && !quotes.some(q => q.request_id === r.id));
        if (stuck.length) items.push({ icon: '🕰️', title: say(stuck.length, 'בקשה אחת ב"נוצר קשר" כבר יותר משבוע', 'בקשות ב"נוצר קשר" כבר יותר משבוע', 'A request has been "Contacted" for over a week', 'requests stuck in "Contacted" for over a week'), text: t('בלי הצעת מחיר', 'with no quote'), go: ['requests', 'contacted'] });
        return items;
    }

    function attentionTpl() {
        const items = attentionItems();
        if (!items.length) return html`<div class="empty-state" style="padding:26px 16px"><div class="empty-icon" aria-hidden="true">✅</div><h3>${t('הכול מטופל', 'All caught up')}</h3><p>${t('אין כרגע משהו שמחכה לכם.', 'Nothing is waiting for you right now.')}</p></div>`;
        return html`<ul class="attn">${items.map(i => html`<li class="${i.hot ? 'hot' : ''}"><span class="ai" aria-hidden="true">${i.icon}</span>
            <span class="at"><strong>${i.title}</strong><span>${i.text}</span></span>
            <button type="button" class="btn btn-outline btn-sm" data-act="attn" data-sec="${i.go[0]}" data-filter="${i.go[1]}" aria-label="${t('לטיפול: ', 'Open: ') + i.title}">${t('לטיפול', 'Open')}</button></li>`)}</ul>`;
    }

    function recentTpl() {
        const list = (ADM.data.requests || []).slice(0, 6);
        if (!list.length) return html`<p class="muted">${t('עדיין אין בקשות.', 'No requests yet.')}</p>`;
        return html`<ul class="mini-list">${list.map(r => html`<li><a href="#requests/${r.id}">${r.full_name || '—'}${r.destination ? ' · ' + r.destination : ''}</a>
            <span class="inline-actions"><span class="small muted nowrap">${ADM.ago(r.created_at)}</span>${ADM.statusBadge(ADM.REQ_STATUS, r.status)}</span></li>`)}</ul>`;
    }

    async function load(force) {
        const content = root.querySelector('[data-slot="content"]');
        if (!content.children.length) ADM.set(content, ADM.loadingTpl(5));
        else content.classList.add('is-loading');
        const [a, rq, qq, act] = await Promise.all([
            ADM.loadAnalytics(7, force), ADM.loadRequests(force), ADM.loadQuotes(force),
            ADM.q(sb.from('activity_log').select('*').order('created_at', { ascending: false }).limit(8))
        ]);
        content.classList.remove('is-loading');
        if (rq.error) { ADM.set(content, ADM.errorTpl(rq.error, 'retry')); return; }
        const A = a.data || null;
        const T = (A && A.totals) || {};
        const P = (A && A.previous) || {};
        const tile = (href, label, value, foot) => html`<a class="kpi" href="${href}"><span class="k-label">${label}</span><span class="k-value">${value}</span><span class="k-foot">${foot}</span></a>`;
        const series = [{ key: 'visitors', label: t('מבקרים', 'Visitors'), color: ADM.charts.C.series[0] }, { key: 'views', label: t('צפיות', 'Page views'), color: ADM.charts.C.series[1] }];
        const rows = A ? ADM.dailyRows(A.daily) : [];
        ADM.set(content, html`
            <h2 style="margin:0 0 12px;font-size:1.15rem">${greeting()}</h2>
            ${A ? html`<div class="kpis">
                ${tile('#analytics', t('מבקרים השבוע', 'Visitors this week'), ADM.n(T.visitors), ADM.deltaTpl(T.visitors, P.visitors, 7))}
                ${tile('#requests', t('בקשות טיול השבוע', 'Requests this week'), ADM.n(T.trip_requests), ADM.deltaTpl(T.trip_requests, P.trip_requests, 7))}
                ${tile('#users', t('נרשמו השבוע', 'Sign-ups this week'), ADM.n(T.signups), html`${ADM.deltaTpl(T.signups, P.signups, 7)}`)}
                ${tile('#quotes', t('הצעות שאושרו השבוע', 'Quotes accepted this week'), ADM.n(T.quotes_accepted), ADM.money(T.quotes_accepted_amount))}
                ${tile('#users', t('משתמשים רשומים', 'Registered users'), ADM.n(T.total_users), t('סה״כ חשבונות', 'accounts in total'))}
            </div>` : html`<div class="notice warning">${TBP.errMsg(a.error)}</div>`}
            <div class="grid-2" style="margin-top:16px">
                <div class="panel"><div class="panel-h"><h2>${t('דורש טיפול', 'Needs attention')}</h2></div>${attentionTpl()}</div>
                <div class="panel"><div class="panel-h"><h2>${t('בקשות אחרונות', 'Latest requests')}</h2><span class="end"><a class="btn btn-ghost btn-sm" href="#requests">${t('לכל הבקשות', 'All requests')}</a></span></div>${recentTpl()}</div>
            </div>
            <div class="grid-2" style="margin-top:16px">
                <div class="panel chart-card"><div class="panel-h"><h2>${t('תנועה ב-7 הימים האחרונים', 'Traffic, last 7 days')}</h2><span class="end"><a class="btn btn-ghost btn-sm" href="#analytics">${t('לכל הנתונים', 'Full analytics')}</a></span></div>
                    ${A ? html`${ADM.legendTpl(series, 'line')}<div class="chart" data-chart="ov-traffic"></div>${ADM.tableTpl([t('יום', 'Day'), t('מבקרים', 'Visitors'), t('צפיות', 'Page views')], rows.map(r => [r.long, ADM.n(r.visitors), ADM.n(r.views)]), [1, 2])}` : ''}</div>
                <div class="panel"><div class="panel-h"><h2>${t('פעילות אחרונה', 'Recent activity')}</h2><span class="end"><a class="btn btn-ghost btn-sm" href="#activity">${t('ליומן המלא', 'Full log')}</a></span></div>
                    ${act.error ? html`<p class="muted small">${TBP.errMsg(act.error)}</p>` : (act.data || []).length && ADM.activityItemTpl
                        ? html`<ul class="feed">${act.data.map(ADM.activityItemTpl)}</ul>` : html`<p class="muted">${t('עדיין אין פעילות מתועדת.', 'No recorded activity yet.')}</p>`}</div>
            </div>`);
        if (A) ADM.charts.line(content.querySelector('[data-chart="ov-traffic"]'), { series, rows, height: 200, ariaLabel: t('גרף מבקרים וצפיות ב-7 הימים האחרונים', 'Line chart of visitors and page views, last 7 days') });
    }

    ADM.section('overview', {
        title: () => t('סקירה כללית', 'Overview'),
        sub: () => new Date().toLocaleDateString(TBP.lang() === 'en' ? 'en-GB' : 'he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        init(el) {
            root = el;
            ADM.set(el, html`<div data-slot="content"></div>`);
            el.addEventListener('click', e => {
                const b = e.target.closest('[data-act]');
                if (!b) return;
                if (b.getAttribute('data-act') === 'attn') {
                    ADM.data.pendingFilter = { section: b.getAttribute('data-sec'), status: b.getAttribute('data-filter') };
                    ADM.go(b.getAttribute('data-sec'));
                } else if (b.getAttribute('data-act') === 'retry') load(true);
            });
        },
        show() { load(false); },
        refresh(force) { return load(force); }
    });
})();
