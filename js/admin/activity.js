/* =========================================================
   Admin — activity log: who changed what (written by database
   triggers, so it can't be edited or erased from the browser).
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;
    const ARROW = () => (TBP.lang() === 'en' ? ' → ' : ' ← ');
    const ENT = {
        destinations: ['יעד', 'Destination', 'destinations'],
        testimonials: ['המלצה', 'Testimonial', 'testimonials'],
        blog_posts: ['פוסט', 'Blog post', 'blog']
    };
    const reqSt = k => ADM.label(ADM.REQ_STATUS, k);
    const qSt = k => ADM.label(ADM.QUOTE_STATUS, k);
    const roleL = k => ADM.label(ADM.ROLES, k);

    // → [icon, text, link]
    function describe(a) {
        const d = a.details || {};
        const s = a.summary || '';
        const id = a.entity_id;
        const ent = ENT[a.entity] || [a.entity, a.entity, ''];
        const entL = t(ent[0], ent[1]);
        switch (a.action) {
            case 'request.status': return ['🔄', t('סטטוס הבקשה של ' + s + ': ', 'Request from ' + s + ': ') + reqSt(d.from) + ARROW() + reqSt(d.to), '#requests/' + id];
            case 'request.notes': return ['🗒️', t('עודכנו ההערות הפנימיות בבקשה של ', 'Internal notes updated on the request from ') + s, '#requests/' + id];
            case 'request.delete': return ['🗑️', t('נמחקה הבקשה של ', 'Deleted the request from ') + s, ''];
            case 'quote.create': return ['💼', t('נוצרה הצעת מחיר ל', 'Created a quote for ') + s + (d.total != null ? ' (' + ADM.money(d.total, d.currency) + ')' : ''), '#quotes/' + id];
            case 'quote.update': return ['✏️', t('עודכנה הצעת המחיר ל', 'Updated the quote for ') + s + (d.total != null ? ' (' + ADM.money(d.total, d.currency) + ')' : ''), '#quotes/' + id];
            case 'quote.delete': return ['🗑️', t('נמחקה הצעת המחיר ל', 'Deleted the quote for ') + s, ''];
            case 'quote.status':
                if (d.to === 'accepted') return ['🎉', s + t(' אישר/ה את הצעת המחיר', ' accepted the quote'), '#quotes/' + id];
                if (d.to === 'rejected') return ['🙁', s + t(' דחה/תה את הצעת המחיר', ' declined the quote'), '#quotes/' + id];
                if (d.to === 'viewed') return ['👀', s + t(' צפה/תה בהצעת המחיר', ' viewed the quote'), '#quotes/' + id];
                if (d.to === 'sent') return ['📤', t('הצעת המחיר ל', 'Quote for ') + s + t(' נשלחה', ' was sent'), '#quotes/' + id];
                return ['🔄', t('סטטוס הצעת המחיר ל', 'Quote for ') + s + ': ' + qSt(d.from) + ARROW() + qSt(d.to), '#quotes/' + id];
            case 'content.create': return ['➕', t('הוספת ' + entL + ': ', 'Added ' + entL.toLowerCase() + ': ') + s, '#' + ent[2]];
            case 'content.update': return ['✏️', t('עדכון ' + entL + ': ', 'Updated ' + entL.toLowerCase() + ': ') + s, '#' + ent[2]];
            case 'content.delete': return ['🗑️', t('מחיקת ' + entL + ': ', 'Deleted ' + entL.toLowerCase() + ': ') + s, '#' + ent[2]];
            case 'content.publish': return ['👁️', t('פרסום ' + entL + ' באתר: ', 'Published ' + entL.toLowerCase() + ': ') + s, '#' + ent[2]];
            case 'content.reorder': return ['↕️', a.entity === 'testimonials' ? t('שינוי סדר ההמלצות באתר', 'Reordered the testimonials') : t('שינוי סדר היעדים באתר', 'Reordered the destinations'), '#' + ent[2]];
            case 'content.unpublish': return ['🙈', t('הסתרת ' + entL + ' מהאתר: ', 'Hid ' + entL.toLowerCase() + ': ') + s, '#' + ent[2]];
            case 'user.role': return ['🛡️', t('ההרשאה של ', 'Role of ') + s + ': ' + roleL(d.from) + ARROW() + roleL(d.to), '#users/' + id];
            case 'user.ban': return ['⛔', s + t(' נחסם/ה', ' was blocked'), '#users/' + id];
            case 'user.unban': return ['✅', t('בוטלה החסימה של ', 'Unblocked ') + s, '#users/' + id];
            case 'user.delete': return ['🗑️', t('נמחק החשבון של ', 'Deleted the account of ') + s, ''];
            case 'user.self_delete': return ['👋', s + t(' מחק/ה את החשבון שלו/ה', ' deleted their own account'), ''];
            case 'data.purge': {
                const m = Number(d.months) || parseInt(s, 10) || 0;
                return ['🧹', t('נמחקו נתוני שימוש בני יותר מ-' + m + ' חודשים: ', 'Usage data older than ' + m + ' months deleted: ') +
                    ADM.n(d.events) + t(' אירועים, ', ' events, ') + ADM.n(d.chat) + t(' הודעות צ׳אט, ', ' chat messages, ') + ADM.n(d.clicks) + t(' קליקים', ' clicks'), ''];
            }
            default: return ['•', a.action + (s ? ': ' + s : ''), ''];
        }
    }

    const actor = a => (ADM.state.user && a.actor_id === ADM.state.user.id ? t('אני', 'me') : (a.actor_email || t('מערכת', 'system')));

    ADM.activityItemTpl = a => {
        const [icon, text, link] = describe(a);
        return html`<li><span class="fi" aria-hidden="true">${icon}</span><div class="ft">
            ${link ? html`<a href="${link}">${text}</a>` : text}
            <div class="fm"><span class="ltr">${actor(a)}</span> · <time datetime="${a.created_at}" title="${ADM.dateTime(a.created_at)}">${ADM.ago(a.created_at)}</time></div></div></li>`;
    };

    const TYPES = [['', 'הכול', 'All'], ['request', 'בקשות', 'Requests'], ['quote', 'הצעות מחיר', 'Quotes'], ['user', 'משתמשים', 'Users'], ['content', 'תוכן', 'Content'], ['data', 'מערכת', 'System']];
    const S = { type: '', q: '' };
    let root = null;
    let rows = [];

    function render() {
        const list = rows.filter(a => (!S.type || a.action.indexOf(S.type + '.') === 0) && ADM.matches(S.q, a.summary, a.actor_email, a.action));
        ADM.set(root.querySelector('[data-slot="chips"]'), html`<div class="chips" role="group" aria-label="${t('סוג פעולה', 'Action type')}">${TYPES.map(x =>
            html`<button type="button" class="chip" data-type="${x[0]}" aria-pressed="${String(S.type === x[0])}">${t(x[1], x[2])}</button>`)}</div>`);
        ADM.set(root.querySelector('[data-slot="list"]'), list.length ? html`<div class="panel"><ul class="feed">${list.map(ADM.activityItemTpl)}</ul></div>
            ${rows.length >= 500 ? html`<p class="small muted">${t('מוצגות 500 הפעולות האחרונות.', 'Showing the latest 500 actions.')}</p>` : ''}`
            : ADM.emptyTpl('🧾', t('אין פעולות להצגה', 'No actions to show'), rows.length ? t('נסו סינון אחר.', 'Try another filter.') : t('שינויים בבקשות, בהצעות, במשתמשים ובתוכן יתועדו כאן אוטומטית.', 'Changes to requests, quotes, users and content are recorded here automatically.')));
    }

    async function load() {
        const box = root.querySelector('[data-slot="list"]');
        if (!rows.length) ADM.set(box, ADM.loadingTpl(6)); else box.classList.add('is-loading');
        const r = await ADM.q(sb.from('activity_log').select('*').order('created_at', { ascending: false }).limit(500));
        box.classList.remove('is-loading');
        if (r.error) { ADM.set(box, ADM.errorTpl(r.error, 'retry')); return; }
        rows = r.data || [];
        render();
    }

    ADM.section('activity', {
        title: () => t('יומן פעילות', 'Activity log'),
        sub: () => t('מי שינה מה ומתי — לא ניתן לעריכה או למחיקה', 'Who changed what and when — cannot be edited or erased'),
        init(el) {
            root = el;
            ADM.set(el, html`<div class="toolbar"><div data-slot="chips"></div>
                <label class="search grow"><span class="visually-hidden">${t('חיפוש', 'Search')}</span><input type="search" data-slot="q" placeholder="${t('חיפוש לפי שם, אימייל או פעולה…', 'Search by name, email or action…')}"></label></div>
                <div data-slot="list"></div>`);
            ADM.onSearch(el.querySelector('[data-slot="q"]'), q => { S.q = q; render(); });
            el.addEventListener('click', e => {
                const c = e.target.closest('[data-type]');
                if (c) { S.type = c.getAttribute('data-type'); render(); return; }
                if (e.target.closest('[data-act="retry"]')) load();
            });
        },
        show() { load(); },
        refresh() { return load(); }
    });
})();
