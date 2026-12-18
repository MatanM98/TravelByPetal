/* =========================================================
   Admin — site usage analytics (aggregated by admin_analytics()).
   7 / 30 / 90 days, comparison with the previous period,
   daily trends, funnel, sources, pages, devices, hours, events.
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;
    const C = () => ADM.charts.C;

    /* ---------- Labels ---------- */
    const EVENTS = {
        page_view: ['צפייה בעמוד', 'Page view'],
        form_start: ['התחלת מילוי טופס', 'Form started'],
        form_complete: ['שליחת טופס בקשה', 'Request form sent'],
        quiz_complete: ['סיום שאלון "טיול החלומות"', 'Dream-trip quiz completed'],
        trip_builder_generate: ['מסלול בבונה הטיולים', 'Trip Builder plan'],
        trip_builder_save: ['שמירת מסלול', 'Trip saved'],
        trip_builder_quote: ['בקשת הצעת מחיר מבונה הטיולים', 'Quote request from the Trip Builder'],
        whatsapp_click: ['קליק לוואטסאפ', 'WhatsApp click'],
        chat_open: ['פתיחת הצ׳אט', 'Chat opened'],
        dest_click: ['קליק על יעד', 'Destination click'],
        dest_save: ['שמירת יעד', 'Destination saved'],
        affiliate_click: ['קליק לשותף', 'Partner click'],
        blog_view: ['קריאת פוסט', 'Blog post read'],
        login: ['התחברות', 'Sign-in'],
        sign_up: ['הרשמה', 'Sign-up'],
        exit_popup_shown: ['הצגת חלון יציאה', 'Exit pop-up shown'],
        quote_response: ['תגובה להצעת מחיר', 'Quote response'],
        account_deleted: ['מחיקת חשבון', 'Account deleted']
    };
    ADM.eventLabel = k => (EVENTS[k] ? t(EVENTS[k][0], EVENTS[k][1]) : k);
    const DEVICES = { mobile: ['נייד', 'Mobile'], desktop: ['מחשב', 'Desktop'], tablet: ['טאבלט', 'Tablet'], unknown: ['לא ידוע', 'Unknown'] };
    const LANGS = { he: ['עברית', 'Hebrew'], en: ['אנגלית', 'English'] };
    const PAGES = {
        '': ['דף הבית', 'Home'], 'index.html': ['דף הבית', 'Home'], 'trip-builder.html': ['בונה הטיולים', 'Trip Builder'],
        'dashboard.html': ['האזור האישי', 'Personal area'], 'blog.html': ['בלוג', 'Blog'], 'privacy.html': ['מדיניות פרטיות', 'Privacy policy'],
        'accessibility.html': ['הצהרת נגישות', 'Accessibility statement']
    };
    const AFFILIATES = { dubai_attractions: ['אטרקציות בדובאי', 'Dubai attractions'], getyourguide: ['GetYourGuide', 'GetYourGuide'], zenhotels: ['ZenHotels', 'ZenHotels'] };
    ADM.pageLabel = p => {
        const last = String(p || '').split('?')[0].split('/').pop();
        return PAGES[last] ? t(PAGES[last][0], PAGES[last][1]) : (p || '/');
    };
    const pick = (map, k) => (map[k] ? t(map[k][0], map[k][1]) : k);
    // Several raw keys can share a label ("/" and "/index.html" are both the home page): sum them.
    const merged = (items, fmt) => {
        const by = new Map();
        (items || []).forEach(i => {
            const label = fmt(i.label);
            by.set(label, (by.get(label) || 0) + (Number(i.count) || 0));
        });
        return Array.from(by, ([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
    };
    // Destination slugs (dubai) → their titles from the destinations table
    let destMap = {};
    async function loadDestMap() {
        const c = ADM.data.destTitles;
        if (c && Date.now() - c.at < 300000) { destMap = c.map; return; }
        const r = await ADM.q(sb.from('destinations').select('slug,title_he,title_en'));
        if (r.error || !r.data) return;
        destMap = {};
        r.data.forEach(d => { if (d.slug) destMap[d.slug] = d; });
        ADM.data.destTitles = { map: destMap, at: Date.now() };
    }
    const destLabel = slug => {
        const d = destMap[slug];
        return d ? (t(d.title_he, d.title_en) || d.title_he || slug) : slug;
    };
    const refLabel = r => (r === 'direct' ? t('כניסה ישירה / לא ידוע', 'Direct / unknown') : r);
    const affLabel = a => (AFFILIATES[a] ? t(AFFILIATES[a][0], AFFILIATES[a][1]) : /^dest_/.test(a) ? t('יעד: ', 'Destination: ') + destLabel(a.slice(5)) : a);

    /* ---------- Data ---------- */
    ADM.loadAnalytics = async (days, force) => {
        const cache = ADM.data.analytics || (ADM.data.analytics = {});
        const hit = cache[days];
        if (!force && hit && Date.now() - hit.at < 120000) return { data: hit.data };
        const r = await ADM.q(sb.rpc('admin_analytics', { p_days: days }));
        if (!r.error && r.data) cache[days] = { data: r.data, at: Date.now() };
        return r;
    };

    ADM.deltaTpl = (cur, prev, days) => {
        if (prev == null) return '';
        const vs = html` <span>${t('לעומת ' + days + ' הימים הקודמים', 'vs previous ' + days + ' days')}</span>`;
        if (!prev && !cur) return html`<span class="delta flat">—</span>${vs}`;
        if (!prev) return html`<span class="delta up">▲ ${t('חדש', 'new')}</span>${vs}`;
        const p = Math.round(((cur - prev) / prev) * 100);
        if (p === 0) return html`<span class="delta flat">= 0%</span>${vs}`;
        return html`<span class="delta ${p > 0 ? 'up' : 'down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>${vs}`;
    };
    const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

    ADM.dailyRows = daily => (daily || []).map(d => ({
        label: ADM.fmtDay(d.day), long: ADM.fmtDay(d.day, true),
        views: d.views, visitors: d.visitors, requests: d.requests, signups: d.signups
    }));

    /* ---------- Section ---------- */
    let root = null;
    let days = 30;

    function kpisTpl(a) {
        const T = a.totals || {};
        const P = a.previous || {};
        const conv = rate(T.trip_requests, T.visitors);
        const convPrev = P.visitors ? rate(P.trip_requests, P.visitors) : null;
        const kpi = (label, value, foot) => html`<div class="kpi"><span class="k-label">${label}</span><span class="k-value">${value}</span><span class="k-foot">${foot}</span></div>`;
        return html`<div class="kpis k4">
            ${kpi(t('מבקרים ייחודיים', 'Unique visitors'), ADM.n(T.visitors), ADM.deltaTpl(T.visitors, P.visitors, a.days))}
            ${kpi(t('צפיות בעמודים', 'Page views'), ADM.n(T.page_views), ADM.deltaTpl(T.page_views, P.page_views, a.days))}
            ${kpi(t('בקשות טיול', 'Trip requests'), ADM.n(T.trip_requests), ADM.deltaTpl(T.trip_requests, P.trip_requests, a.days))}
            ${kpi(t('שיעור המרה', 'Conversion rate'), conv + '%', convPrev == null ? t('בקשות מתוך מבקרים', 'requests per visitor') : html`${t('קודם', 'previous')}: ${convPrev}% · ${t('בקשות מתוך מבקרים', 'requests per visitor')}`)}
            ${kpi(t('הרשמות לאתר', 'Sign-ups'), ADM.n(T.signups), ADM.deltaTpl(T.signups, P.signups, a.days))}
            ${kpi(t('קליקים לוואטסאפ', 'WhatsApp clicks'), ADM.n(T.whatsapp_clicks), t('מכל הכפתורים באתר', 'from every button on the site'))}
            ${kpi(t('הודעות בצ׳אט', 'Chat messages'), ADM.n(T.chat_messages), T.chat_messages ? t(rate(T.chat_ai_messages, T.chat_messages) + '% נענו ע״י AI', rate(T.chat_ai_messages, T.chat_messages) + '% answered by AI') : t('אין הודעות', 'no messages'))}
            ${kpi(t('הצעות שאושרו', 'Quotes accepted'), ADM.n(T.quotes_accepted), html`${ADM.money(T.quotes_accepted_amount)} · ${t('מתוך ' + ADM.n(T.quotes_sent) + ' שנשלחו', 'of ' + ADM.n(T.quotes_sent) + ' sent')}`)}
        </div>`;
    }

    function panel(title, sub, body, extra) {
        return html`<div class="panel chart-card"${extra ? ADM.raw(' ' + extra) : ''}><div class="panel-h"><h2>${title}</h2>${sub ? html`<span class="sub">${sub}</span>` : ''}</div>${body}</div>`;
    }

    function render(a) {
        const T = a.totals || {};
        const rows = ADM.dailyRows(a.daily);
        const series1 = [{ key: 'visitors', label: t('מבקרים', 'Visitors'), color: C().series[0] }, { key: 'views', label: t('צפיות', 'Page views'), color: C().series[1] }];
        const series2 = [{ key: 'requests', label: t('בקשות טיול', 'Trip requests'), color: C().series[0] }, { key: 'signups', label: t('הרשמות', 'Sign-ups'), color: C().series[2] }];
        const hours = (a.hours || []).map(h => ({ label: String(h.hour).padStart(2, '0'), long: String(h.hour).padStart(2, '0') + ':00–' + String(h.hour).padStart(2, '0') + ':59', count: h.count }));
        const content = root.querySelector('[data-slot="content"]');
        ADM.set(content, html`
            ${kpisTpl(a)}
            ${panel(t('מבקרים וצפיות לפי יום', 'Visitors and page views per day'), '', html`${ADM.legendTpl(series1, 'line')}<div class="chart" data-chart="traffic"></div>
                ${ADM.tableTpl([t('יום', 'Day'), t('מבקרים', 'Visitors'), t('צפיות', 'Page views')], rows.map(r => [r.long, ADM.n(r.visitors), ADM.n(r.views)]), [1, 2])}`, 'style="margin-top:16px"')}
            <div class="grid-2" style="margin-top:16px">
                ${panel(t('בקשות טיול והרשמות לפי יום', 'Trip requests and sign-ups per day'), '', html`${ADM.legendTpl(series2)}<div class="chart" data-chart="leads"></div>
                    ${ADM.tableTpl([t('יום', 'Day'), t('בקשות', 'Requests'), t('הרשמות', 'Sign-ups')], rows.map(r => [r.long, ADM.n(r.requests), ADM.n(r.signups)]), [1, 2])}`)}
                ${panel(t('המשפך: ממבקר לבקשה', 'Funnel: from visitor to request'), t('אחוזים מתוך המבקרים', '% of visitors'), html`${ADM.charts.funnelTpl([
                    { label: t('מבקרים', 'Visitors'), sub: t('נכנסו לאתר', 'visited the site'), value: T.visitors },
                    { label: t('התחילו טופס', 'Started the form'), sub: t('מילאו שדה ראשון', 'filled a first field'), value: T.form_starts },
                    { label: t('שלחו בקשה', 'Sent a request'), sub: t('השלימו את הטופס', 'completed the form'), value: T.form_completes }
                ])}
                <ul class="legend" style="margin-top:14px"><li>${t('בונה הטיולים', 'Trip Builder')}: <b class="num">${ADM.n(T.builder_generations)}</b> ${t('מסלולים', 'plans')}</li>
                    <li>${t('שאלון', 'Quiz')}: <b class="num">${ADM.n(T.quiz_completes)}</b></li><li>${t('פתיחות צ׳אט', 'Chat opens')}: <b class="num">${ADM.n(T.chat_opens)}</b></li>
                    <li>${t('מסלולים שנשמרו', 'Trips saved')}: <b class="num">${ADM.n(T.saved_trips)}</b></li></ul>`)}
            </div>
            <div class="grid-2" style="margin-top:16px">
                ${panel(t('עמודים נצפים', 'Most viewed pages'), '', ADM.charts.rankTpl(merged(a.top_pages, ADM.pageLabel), { labelHead: t('עמוד', 'Page'), valueHead: t('צפיות', 'Views') }))}
                ${panel(t('מאיפה הגיעו', 'Where visitors came from'), t('לפי צפיות', 'by page views'), ADM.charts.rankTpl(merged(a.referrers, refLabel), { labelHead: t('מקור', 'Source'), valueHead: t('צפיות', 'Views') }))}
            </div>
            <div class="grid-2" style="margin-top:16px">
                ${panel(t('יעדים שמעניינים גולשים', 'Destinations people explore'), t('קליקים, שמירות ומסלולים', 'clicks, saves and plans'), ADM.charts.rankTpl(merged(a.top_destinations, destLabel), { labelHead: t('יעד', 'Destination'), valueHead: t('פעולות', 'Actions') }))}
                ${panel(t('יעדים שהתבקשו בטופס', 'Destinations requested in the form'), '', ADM.charts.rankTpl(a.requested_destinations, { labelHead: t('יעד', 'Destination'), valueHead: t('בקשות', 'Requests') }))}
            </div>
            <div class="grid-2" style="margin-top:16px">
                ${panel(t('מכשירים', 'Devices'), t('לפי מבקרים', 'by visitors'), html`${ADM.charts.segmentedTpl(a.devices || [], k => pick(DEVICES, k))}
                    <h3 class="small muted" style="margin:16px 0 8px">${t('שפת התצוגה', 'Display language')}</h3>${ADM.charts.segmentedTpl(a.languages || [], k => pick(LANGS, k))}`)}
                ${panel(t('שעות פעילות', 'Busiest hours'), t('צפיות לפי שעה (שעון ישראל)', 'page views by hour (Israel time)'), html`<div class="chart" data-chart="hours"></div>
                    ${ADM.tableTpl([t('שעה', 'Hour'), t('צפיות', 'Views')], hours.map(h => [h.long, ADM.n(h.count)]), [1])}`)}
            </div>
            <div class="grid-2" style="margin-top:16px">
                ${panel(t('קמפיינים (UTM)', 'Campaigns (UTM)'), t('קישורים עם utm_source', 'links with utm_source'), ADM.charts.rankTpl(a.utm_sources, { labelHead: 'utm_source', valueHead: t('צפיות', 'Views'), empty: t('עדיין אין כניסות מקישורים עם utm_source. טיפ: הוסיפו ?utm_source=instagram לקישור בביו.', 'No visits from utm_source links yet. Tip: add ?utm_source=instagram to your bio link.') }))}
                ${panel(t('קליקים לשותפים', 'Partner (affiliate) clicks'), '', ADM.charts.rankTpl(merged(a.affiliates, affLabel), { labelHead: t('שותף', 'Partner'), valueHead: t('קליקים', 'Clicks') }))}
            </div>
            ${panel(t('כל האירועים באתר', 'All tracked events'), t('כמה פעמים קרה כל דבר בתקופה', 'how often each thing happened in the period'),
                ADM.charts.rankTpl(a.events, { fmt: ADM.eventLabel, labelHead: t('אירוע', 'Event'), valueHead: t('פעמים', 'Times') }), 'style="margin-top:16px"')}
            <p class="small muted" style="margin-top:14px">${t('הנתונים אנונימיים ונספרים באתר עצמו (בלי Google Analytics). ביקורי הצוות לא נספרים כשההגדרה פעילה, ומבקרים שביקשו לא להיספר בעמוד הפרטיות — לא נספרים.', 'Data is anonymous and collected by the site itself (no Google Analytics). Staff visits are not counted while the setting is on, and visitors who opted out on the privacy page are not counted.')}</p>`);
        ADM.charts.line(content.querySelector('[data-chart="traffic"]'), { series: series1, rows, height: 240, ariaLabel: t('גרף מבקרים וצפיות לפי יום', 'Line chart of visitors and page views per day') });
        ADM.charts.columns(content.querySelector('[data-chart="leads"]'), { series: series2, rows, height: 210, ariaLabel: t('גרף עמודות של בקשות והרשמות לפי יום', 'Column chart of requests and sign-ups per day') });
        ADM.charts.columns(content.querySelector('[data-chart="hours"]'), { series: [{ key: 'count', label: t('צפיות', 'Views'), color: C().series[0] }], rows: hours, height: 190, niceSteps: [1, 2, 3, 4, 6, 12], lastLabel: false, ariaLabel: t('גרף עמודות של צפיות לפי שעה', 'Column chart of page views by hour') });
        const upd = root.querySelector('[data-slot="updated"]');
        if (upd) upd.textContent = t('עודכן ', 'Updated ') + new Date().toLocaleTimeString(TBP.lang() === 'en' ? 'en-GB' : 'he-IL', { hour: '2-digit', minute: '2-digit' });
    }

    async function load(force) {
        const content = root.querySelector('[data-slot="content"]');
        if (!content.children.length) ADM.set(content, html`<div class="kpis k4">${Array.from({ length: 8 }, () => html`<div class="kpi"><div class="skel skel-line"></div><div class="skel skel-line" style="height:28px;width:60%"></div></div>`)}</div><div class="panel" style="margin-top:16px"><div class="skel skel-block"></div></div>`);
        else content.classList.add('is-loading');
        content.setAttribute('aria-busy', 'true');
        const [r] = await Promise.all([ADM.loadAnalytics(days, force), loadDestMap()]);
        content.classList.remove('is-loading');
        content.removeAttribute('aria-busy');
        if (r.error) { ADM.set(content, ADM.errorTpl(r.error, 'retry')); return; }
        render(r.data);
    }

    ADM.section('analytics', {
        title: () => t('שימוש באתר', 'Site analytics'),
        sub: () => t('מבקרים, מקורות, המרות ופעולות באתר', 'Visitors, sources, conversions and actions'),
        init(el) {
            root = el;
            ADM.set(el, html`<div class="toolbar">
                <div class="seg" role="group" aria-label="${t('תקופה', 'Period')}">${[7, 30, 90].map(d => html`<button type="button" data-days="${d}" aria-pressed="${String(d === days)}">${t(d + ' ימים', d + ' days')}</button>`)}</div>
                <span class="small muted" data-slot="updated" aria-live="polite"></span>
            </div><div data-slot="content"></div>`);
            el.addEventListener('click', e => {
                const b = e.target.closest('[data-days]');
                if (b) {
                    days = Number(b.getAttribute('data-days'));
                    el.querySelectorAll('[data-days]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
                    load(false);
                    return;
                }
                if (e.target.closest('[data-act="retry"]')) load(true);
            });
        },
        show() { load(false); },
        refresh(force) { return load(force); }
    });
})();
