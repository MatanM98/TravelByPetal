/* =========================================================
   Admin — chat logs: what visitors ask the website chat,
   grouped into conversations, with AI / fallback filters.
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;
    const LIMIT = 2000;

    const S = { q: '', kind: '', lang: '', days: 30, current: '' };
    let root = null;
    let convos = [];

    function group(rows) {
        const map = new Map();
        rows.forEach(r => {
            const key = r.session_id || 'row-' + r.id;
            if (!map.has(key)) map.set(key, { id: key, msgs: [] });
            map.get(key).msgs.push(r);
        });
        return Array.from(map.values()).map(c => {
            c.msgs.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
            c.first = c.msgs[0];
            c.last = c.msgs[c.msgs.length - 1];
            c.ai = c.msgs.filter(m => m.was_ai).length;
            c.lang = c.first.lang || 'he';
            return c;
        }).sort((a, b) => new Date(b.last.created_at) - new Date(a.last.created_at));
    }

    function filtered() {
        return convos.filter(c => {
            if (S.lang && c.lang !== S.lang) return false;
            if (S.kind === 'ai' && !c.ai) return false;
            if (S.kind === 'fallback' && c.ai === c.msgs.length) return false;
            return !S.q || c.msgs.some(m => ADM.matches(S.q, m.user_message, m.bot_response));
        });
    }

    function kpisTpl(list) {
        const msgs = list.reduce((a, c) => a + c.msgs.length, 0);
        const ai = list.reduce((a, c) => a + c.ai, 0);
        const kpi = (label, value, foot) => html`<div class="kpi"><span class="k-label">${label}</span><span class="k-value">${value}</span><span class="k-foot">${foot}</span></div>`;
        return html`<div class="kpis k3" style="margin-bottom:14px">
            ${kpi(t('שיחות', 'Conversations'), ADM.n(list.length), t('בתקופה ובסינון הנוכחיים', 'in the current period and filter'))}
            ${kpi(t('הודעות', 'Messages'), ADM.n(msgs), list.length ? t('ממוצע ' + (Math.round((msgs / list.length) * 10) / 10) + ' לשיחה', 'avg ' + (Math.round((msgs / list.length) * 10) / 10) + ' per conversation') : '')}
            ${kpi(t('נענו ע״י AI', 'Answered by AI'), msgs ? Math.round((ai / msgs) * 100) + '%' : '—', t('השאר: תשובות גיבוי קבועות', 'the rest: fixed fallback answers'))}
        </div>`;
    }

    function listTpl(list) {
        if (!list.length) return ADM.emptyTpl('💬', convos.length ? t('לא נמצאו שיחות', 'No matching conversations') : t('עדיין אין שיחות בתקופה הזו', 'No conversations in this period yet'),
            convos.length ? t('נסו חיפוש או סינון אחר.', 'Try another search or filter.') : t('שיחות עם הצ׳אט באתר יופיעו כאן.', 'Conversations with the website chat will appear here.'));
        return html`<ul class="convo-list" aria-label="${t('רשימת שיחות', 'Conversations')}">${list.slice(0, 300).map(c => html`<li><button type="button" data-convo="${c.id}" aria-current="${String(c.id === S.current)}">
            <span class="cv-top"><span>${ADM.dateTime(c.last.created_at)}</span><span>${c.msgs.length === 1 ? t('הודעה אחת', '1 message') : c.msgs.length + ' ' + t('הודעות', 'messages')} · ${c.lang === 'en' ? 'EN' : 'HE'}${c.ai < c.msgs.length ? ' · ' + t('גיבוי', 'fallback') : ''}</span></span>
            <span class="cv-msg">${c.first.user_message || '—'}</span></button></li>`)}</ul>
            ${list.length > 300 ? html`<p class="small muted">${t('מוצגות 300 השיחות האחרונות — צמצמו בחיפוש.', 'Showing the latest 300 conversations — narrow it down with search.')}</p>` : ''}`;
    }

    function convoTpl(c) {
        if (!c) return html`<div class="empty-state" style="padding:30px 16px"><div class="empty-icon" aria-hidden="true">👈</div><p>${t('בחרו שיחה מהרשימה כדי לקרוא אותה.', 'Pick a conversation to read it.')}</p></div>`;
        return html`<div class="panel-h"><h2>${t('שיחה מ-', 'Conversation from ')}${ADM.dateTime(c.first.created_at)}</h2>
            ${ADM.isAdmin() && c.first.session_id ? html`<span class="end"><button type="button" class="btn btn-danger-outline btn-sm" data-act="del-convo" data-id="${c.id}">🗑️ ${t('מחיקת השיחה', 'Delete conversation')}</button></span>` : ''}</div>
            <div class="bubbles">${c.msgs.map(m => html`
                <div class="bubble user"><bdi>${m.user_message || ''}</bdi><span class="meta">${ADM.dateTime(m.created_at)}</span></div>
                <div class="bubble bot">${ADM.raw(TBP.richText(m.bot_response || ''))}<span class="meta">${m.was_ai ? t('תשובת AI', 'AI answer') : t('תשובת גיבוי', 'Fallback answer')}</span></div>`)}</div>`;
    }

    function render() {
        const list = filtered();
        if (S.current && !list.some(c => c.id === S.current)) S.current = '';
        ADM.set(root.querySelector('[data-slot="kpis"]'), kpisTpl(list));
        ADM.set(root.querySelector('[data-slot="list"]'), listTpl(list));
        ADM.set(root.querySelector('[data-slot="convo"]'), convoTpl(list.find(c => c.id === S.current)));
    }

    async function load() {
        const box = root.querySelector('[data-slot="layout"]');
        box.classList.add('is-loading');
        let q = sb.from('chatbot_logs').select('*').order('created_at', { ascending: false }).limit(LIMIT);
        if (S.days) q = q.gte('created_at', new Date(Date.now() - S.days * 86400000).toISOString());
        const r = await ADM.q(q);
        box.classList.remove('is-loading');
        if (r.error) { ADM.set(root.querySelector('[data-slot="list"]'), ADM.errorTpl(r.error, 'retry')); return; }
        convos = group(r.data || []);
        render();
    }

    async function deleteConvo(id) {
        const c = convos.find(x => x.id === id);
        if (!c) return;
        const ok = await TBP.confirm({
            title: t('למחוק את השיחה?', 'Delete this conversation?'),
            message: t('כל ההודעות בשיחה יימחקו לצמיתות.', 'All messages in this conversation will be permanently deleted.'),
            confirmText: t('מחיקה', 'Delete'), danger: true
        });
        if (!ok) return;
        const r = await ADM.run(sb.from('chatbot_logs').delete().eq('session_id', c.first.session_id), t('השיחה נמחקה', 'Conversation deleted'));
        if (!r) return;
        convos = convos.filter(x => x.id !== id);
        S.current = '';
        render();
    }

    ADM.section('chat', {
        title: () => t('שיחות צ׳אט', 'Chat logs'),
        sub: () => t('מה גולשים שואלים את הצ׳אט באתר', 'What visitors ask the website chat'),
        init(el) {
            root = el;
            ADM.set(el, html`<div class="toolbar">
                    <label class="search grow"><span class="visually-hidden">${t('חיפוש', 'Search')}</span><input type="search" data-slot="q" placeholder="${t('חיפוש בהודעות…', 'Search messages…')}"></label>
                    <label class="ctl-label"><span class="visually-hidden">${t('תקופה', 'Period')}</span><select class="ctl" data-slot="days">
                        <option value="7">${t('7 ימים', '7 days')}</option><option value="30" selected>${t('30 ימים', '30 days')}</option><option value="90">${t('90 ימים', '90 days')}</option><option value="0">${t('הכול', 'All time')}</option></select></label>
                    <label class="ctl-label"><span class="visually-hidden">${t('סוג תשובה', 'Answer type')}</span><select class="ctl" data-slot="kind">
                        <option value="">${t('כל השיחות', 'All conversations')}</option><option value="ai">${t('עם תשובות AI', 'With AI answers')}</option><option value="fallback">${t('עם תשובות גיבוי', 'With fallback answers')}</option></select></label>
                    <label class="ctl-label"><span class="visually-hidden">${t('שפה', 'Language')}</span><select class="ctl" data-slot="lang">
                        <option value="">${t('כל השפות', 'All languages')}</option><option value="he">${t('עברית', 'Hebrew')}</option><option value="en">${t('אנגלית', 'English')}</option></select></label>
                </div>
                <div data-slot="kpis"></div>
                <div class="chat-layout" data-slot="layout">
                    <div data-slot="list"></div>
                    <div class="panel" data-slot="convo" tabindex="-1" aria-live="polite"></div>
                </div>`);
            ADM.onSearch(el.querySelector('[data-slot="q"]'), q => { S.q = q; render(); });
            el.addEventListener('change', e => {
                const slot = e.target.getAttribute('data-slot');
                if (slot === 'days') { S.days = Number(e.target.value); load(); }
                else if (slot === 'kind' || slot === 'lang') { S[slot] = e.target.value; render(); }
            });
            el.addEventListener('click', e => {
                const c = e.target.closest('[data-convo]');
                if (c) {
                    S.current = c.getAttribute('data-convo');
                    render();
                    const pane = root.querySelector('[data-slot="convo"]');
                    if (window.innerWidth <= 960) pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    return;
                }
                const b = e.target.closest('[data-act]');
                if (!b) return;
                if (b.getAttribute('data-act') === 'del-convo') deleteConvo(b.getAttribute('data-id'));
                else if (b.getAttribute('data-act') === 'retry') load();
            });
        },
        show() { load(); },
        refresh() { return load(); }
    });
})();
