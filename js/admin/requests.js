/* =========================================================
   Admin — trip requests (CRM): filters, inline status, details
   drawer, internal notes, WhatsApp / email, CSV export.
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;
    const PER = 25;
    const LIMIT = 2000;

    ADM.loadRequests = async force => {
        const d = ADM.data;
        if (!force && d.requests && !d.requestsStale && Date.now() - (d.requestsAt || 0) < 60000) return { data: d.requests };
        const r = await ADM.q(sb.from('trip_requests').select('*').order('created_at', { ascending: false }).limit(LIMIT));
        if (!r.error) {
            d.requests = r.data || [];
            d.requestsAt = Date.now();
            d.requestsStale = false;
            ADM.state.newCount = d.requests.filter(x => x.status === 'new').length;
            ADM.setNavCount('requests', ADM.state.newCount);
            ADM.updateTitle();
        }
        return r;
    };
    ADM.findRequest = id => (ADM.data.requests || []).find(r => r.id === id);

    ADM.waRequestText = r => {
        const first = ADM.firstName(r.full_name);
        return 'היי' + (first ? ' ' + first : '') + ', כאן פטל מ-Travel By Petal 🌸\n' +
            (r.destination ? 'קיבלתי את הבקשה שלך לטיול ל' + r.destination + '. ' : 'קיבלתי את הבקשה שלך לטיול. ') +
            'אשמח לתאם שיחה קצרה כדי לבנות לך הצעה מדויקת. מתי נוח לך?';
    };

    // Shared by the drawer, the table and other sections (quotes / overview).
    ADM.setRequestStatus = async (id, status, opts) => {
        opts = opts || {};
        const req = ADM.findRequest(id);
        const prev = req ? req.status : null;
        if (prev === status) return true;
        const r = await ADM.run(sb.from('trip_requests').update({ status }).eq('id', id).select().maybeSingle());
        if (!r) return false;
        if (req) Object.assign(req, r.data || { status });
        ADM.state.newCount = (ADM.data.requests || []).filter(x => x.status === 'new').length;
        ADM.setNavCount('requests', ADM.state.newCount);
        ADM.updateTitle();
        if (!opts.silent) {
            TBP.toast(t('הסטטוס עודכן ל"', 'Status changed to "') + ADM.label(ADM.REQ_STATUS, status) + '"', 'success', prev && !opts.noUndo ? {
                action: { label: t('ביטול', 'Undo'), onClick: () => ADM.setRequestStatus(id, prev, { noUndo: true }) }
            } : undefined);
        }
        const sec = ADM.sections.requests;
        if (sec._inited) sec.renderList();
        if (ADM.drawer.isOpen('requests/' + id)) sec.syncDrawerStatus(id);
        return true;
    };

    const S = { status: '', q: '', from: '', to: '', sort: 'new', page: 1 };
    let root = null;

    function filtered() {
        const list = ADM.data.requests || [];
        const from = S.from ? new Date(S.from + 'T00:00:00') : null;
        const to = S.to ? new Date(S.to + 'T23:59:59') : null;
        const out = list.filter(r => {
            if (S.status && r.status !== S.status) return false;
            const c = new Date(r.created_at);
            if (from && c < from) return false;
            if (to && c > to) return false;
            return ADM.matches(S.q, r.full_name, r.phone, r.email, r.destination, r.travel_dates, r.special_notes, r.admin_notes);
        });
        if (S.sort === 'old') out.reverse();
        return out;
    }

    function chipsTpl() {
        const list = ADM.data.requests || [];
        const count = s => list.filter(r => r.status === s).length;
        const chip = (val, label, n) => html`<button type="button" class="chip" data-act="status-filter" data-val="${val}" aria-pressed="${String(S.status === val)}">${label} <span class="c">${ADM.n(n)}</span></button>`;
        return html`<div class="chips" role="group" aria-label="${t('סינון לפי סטטוס', 'Filter by status')}">${chip('', t('הכול', 'All'), list.length)}${ADM.REQ_STATUS.map(s => chip(s[0], t(s[1], s[2]), count(s[0])))}</div>`;
    }

    const contactLine = r => [r.phone, r.email].filter(Boolean).join(' · ');

    function rowTpl(r) {
        const wa = ADM.waTo(r.phone, ADM.waRequestText(r));
        return html`<tr data-open="${r.id}" class="${r.status === 'new' ? 'is-new' : ''}">
            <td data-label="${t('התקבלה', 'Received')}"><div class="cell-main nowrap">${ADM.date(r.created_at)}</div><div class="cell-sub">${ADM.ago(r.created_at)}</div></td>
            <td class="primary" data-label=""><div class="cell-main">${r.full_name || '—'}</div>${contactLine(r) ? html`<div class="cell-sub em" title="${contactLine(r)}">${contactLine(r)}</div>` : ''}</td>
            <td data-label="${t('יעד', 'Destination')}"><div class="cell-main clip">${r.destination || '—'}</div><div class="cell-sub clip">${r.travel_dates || ''}</div></td>
            <td data-label="${t('שירות', 'Service')}"><div class="clip">${r.service_type || '—'}</div><div class="cell-sub clip">${r.budget || ''}</div></td>
            <td data-label="${t('סטטוס', 'Status')}">${ADM.statusSelect(ADM.REQ_STATUS, r.status, html`data-act="row-status" data-id="${r.id}"`)}</td>
            <td class="act" data-label=""><span class="row-btns">
                ${wa ? html`<a class="icon-btn wa" href="${wa}" target="_blank" rel="noopener noreferrer" data-act="wa" data-id="${r.id}" aria-label="${t('וואטסאפ ל', 'WhatsApp ') + (r.full_name || '')}" title="WhatsApp">💬</a>` : ''}
                <button type="button" class="icon-btn" data-act="open" data-id="${r.id}" aria-label="${t('פרטי הבקשה של ', 'Request details: ') + (r.full_name || '')}" title="${t('פרטים', 'Details')}">⋯</button>
            </span></td></tr>`;
    }

    function renderList() {
        if (!root || !ADM.data.requests) return;
        const list = filtered();
        const pages = Math.max(1, Math.ceil(list.length / PER));
        if (S.page > pages) S.page = pages;
        const slice = list.slice((S.page - 1) * PER, S.page * PER);
        ADM.set(root.querySelector('[data-slot="chips"]'), chipsTpl());
        const body = root.querySelector('[data-slot="list"]');
        if (!ADM.data.requests.length) {
            ADM.set(body, ADM.emptyTpl('📭', t('עדיין אין בקשות טיול', 'No trip requests yet'),
                t('בקשות שיישלחו מהטופס באתר יופיעו כאן מיד.', 'Requests sent from the website form will appear here right away.')));
        } else if (!list.length) {
            ADM.set(body, ADM.emptyTpl('🔍', t('לא נמצאו בקשות', 'No matching requests'), t('נסו לשנות את הסינון או את החיפוש.', 'Try a different filter or search.'),
                html`<button type="button" class="btn btn-outline btn-sm" data-act="clear-filters">${t('ניקוי הסינון', 'Clear filters')}</button>`));
        } else {
            ADM.set(body, html`<div class="tbl-wrap"><table class="tbl"><caption class="visually-hidden">${t('בקשות טיול', 'Trip requests')}</caption><thead><tr>
                <th scope="col">${t('התקבלה', 'Received')}</th><th scope="col">${t('לקוח', 'Customer')}</th><th scope="col">${t('יעד ותאריכים', 'Destination & dates')}</th>
                <th scope="col">${t('שירות ותקציב', 'Service & budget')}</th><th scope="col">${t('סטטוס', 'Status')}</th><th scope="col"><span class="visually-hidden">${t('פעולות', 'Actions')}</span></th>
                </tr></thead><tbody>${slice.map(rowTpl)}</tbody></table></div>
                ${ADM.pager(list.length, S.page, PER, 'page')}
                ${ADM.data.requests.length >= LIMIT ? html`<p class="small muted">${t('מוצגות ' + LIMIT + ' הבקשות האחרונות.', 'Showing the latest ' + LIMIT + ' requests.')}</p>` : ''}`);
        }
    }

    function exportCsv() {
        const list = filtered();
        if (!list.length) { TBP.toast(t('אין בקשות לייצוא', 'Nothing to export'), 'warn'); return; }
        const headers = [t('תאריך', 'Date'), t('סטטוס', 'Status')].concat(ADM.REQ_FIELDS.map(f => t(f[1], f[2])), [t('הערות פנימיות', 'Internal notes')]);
        const rows = list.map(r => [ADM.dateTime(r.created_at), ADM.label(ADM.REQ_STATUS, r.status)].concat(ADM.REQ_FIELDS.map(f => r[f[0]] || ''), [r.admin_notes || '']));
        ADM.csv('trip-requests-' + ADM.isoDate(new Date()) + '.csv', headers, rows);
    }

    /* ---------- Details drawer ---------- */
    const GROUPS = [
        [t('פרטי הטיול', 'Trip'), ['destination', 'travel_dates', 'date_flexibility', 'ages', 'passport_valid', 'service_type', 'budget', 'support_level']],
        [t('טיסות', 'Flights'), ['flight_pref', 'airline_pref', 'luggage_type', 'cancel_policy']],
        [t('מלון', 'Hotel'), ['hotel_level', 'bed_type', 'meals', 'hotel_cancel']],
        [t('העדפות נוספות', 'Other preferences'), ['shabbat_kosher', 'special_notes']]
    ];
    const fieldLabel = k => ADM.label(ADM.REQ_FIELDS, k);

    function drawerBody(r) {
        const wa = ADM.waTo(r.phone, ADM.waRequestText(r));
        const mail = ADM.mailTo(r.email, 'Travel By Petal — ' + (r.destination ? 'הטיול ל' + r.destination : 'בקשת הטיול שלך'), 'היי ' + ADM.firstName(r.full_name) + ',\n\n');
        const tel = r.phone ? 'tel:' + String(r.phone).replace(/[^\d+]/g, '') : '';
        const quotes = (ADM.data.quotes || []).filter(q => q.request_id === r.id);
        return html`
            <div class="action-row">
                ${wa ? html`<a class="btn btn-whatsapp btn-sm" href="${wa}" target="_blank" rel="noopener noreferrer" data-act="wa" data-id="${r.id}">💬 ${t('וואטסאפ', 'WhatsApp')}</a>` : ''}
                ${tel ? html`<a class="btn btn-outline btn-sm" href="${tel}">📞 ${t('חיוג', 'Call')}</a>` : ''}
                ${mail ? html`<a class="btn btn-outline btn-sm" href="${mail}">✉️ ${t('אימייל', 'Email')}</a>` : ''}
                <button type="button" class="btn btn-primary btn-sm" data-act="make-quote" data-id="${r.id}">💼 ${t('יצירת הצעת מחיר', 'Create a quote')}</button>
            </div>
            <div class="field" style="max-width:260px"><label for="drStatus">${t('סטטוס הבקשה', 'Request status')}</label>
                <select id="drStatus" class="ctl status-select st-${r.status}" data-act="drawer-status" data-id="${r.id}">${ADM.REQ_STATUS.map(s => html`<option value="${s[0]}"${s[0] === r.status ? ADM.raw(' selected') : ''}>${t(s[1], s[2])}</option>`)}</select></div>
            <div class="dsec"><h3>${t('פרטי קשר', 'Contact')}</h3><dl class="kv">
                <dt>${fieldLabel('full_name')}</dt><dd>${r.full_name || '—'}</dd>
                <dt>${fieldLabel('phone')}</dt><dd class="ltr">${r.phone || '—'}</dd>
                <dt>${fieldLabel('email')}</dt><dd class="ltr">${r.email || '—'}</dd>
                ${r.user_id ? html`<dt>${t('חשבון באתר', 'Site account')}</dt><dd><a href="#users/${r.user_id}">${t('לפרופיל המשתמש', 'Open user profile')}</a></dd>` : ''}
            </dl></div>
            ${GROUPS.map(g => {
                const items = g[1].filter(k => String(r[k] || '').trim());
                if (!items.length) return '';
                return html`<div class="dsec"><h3>${g[0]}</h3><dl class="kv">${items.map(k => html`<dt>${fieldLabel(k)}</dt><dd>${r[k]}</dd>`)}</dl></div>`;
            })}
            <div class="dsec"><h3>${t('הצעות מחיר לבקשה', 'Quotes for this request')}</h3>
                ${quotes.length ? html`<ul class="mini-list">${quotes.map(q => html`<li><a href="#quotes/${q.id}">${q.description || t('הצעת מחיר', 'Quote')}</a>
                    <span class="inline-actions"><span class="num">${ADM.money(q.total_amount, q.currency)}</span>${ADM.statusBadge(ADM.QUOTE_STATUS, ADM.quoteStatus ? ADM.quoteStatus(q) : q.status)}</span></li>`)}</ul>`
                    : html`<p class="muted small" style="margin:0">${t('עדיין לא נוצרה הצעת מחיר.', 'No quote yet.')}</p>`}
            </div>
            <div class="dsec"><h3><label for="drNotes">${t('הערות פנימיות (רק הצוות רואה)', 'Internal notes (staff only)')}</label></h3>
                <textarea id="drNotes" class="notes-area" maxlength="20000" placeholder="${t('למשל: דיברנו בטלפון, מחכים לתאריכים מדויקים…', 'e.g. talked on the phone, waiting for exact dates…')}">${r.admin_notes || ''}</textarea>
                <div class="inline-actions" style="margin-top:8px;align-items:center">
                    <button type="button" class="btn btn-outline btn-sm" data-act="save-notes" data-id="${r.id}">${t('שמירת ההערות', 'Save notes')}</button>
                    <span class="save-state" id="drNotesState" aria-live="polite"></span>
                </div>
            </div>
            <p class="small muted">${t('עודכנה לאחרונה', 'Last updated')}: ${ADM.dateTime(r.updated_at || r.created_at)}</p>`;
    }

    function openDrawer(id) {
        const r = ADM.findRequest(id);
        if (!r) {
            TBP.toast(t('הבקשה לא נמצאה (ייתכן שנמחקה)', 'Request not found (it may have been deleted)'), 'warn');
            ADM.setHashQuiet('requests');
            return;
        }
        let savedNotes = r.admin_notes || '';
        ADM.drawer.open({
            key: 'requests/' + id,
            title: r.full_name || t('בקשת טיול', 'Trip request'),
            sub: t('התקבלה ', 'Received ') + ADM.dateTime(r.created_at) + ' · ' + ADM.ago(r.created_at),
            body: drawerBody(r),
            foot: html`<button type="button" class="btn btn-danger-outline btn-sm" data-act="delete" data-id="${r.id}">🗑️ ${t('מחיקה', 'Delete')}</button>
                <span class="end"><button type="button" class="btn btn-ghost btn-sm" data-drawer-close>${t('סגירה', 'Close')}</button></span>`,
            isDirty: () => {
                const ta = document.getElementById('drNotes');
                return !!ta && ta.value !== savedNotes;
            },
            onOpen: el => {
                el.addEventListener('click', onDrawerClick);
                el.addEventListener('change', onDrawerChange);
                el.addEventListener('keydown', e => {
                    if (e.target.id === 'drNotes' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNotes(id); }
                });
            }
        });
        ADM.sections.requests._markSaved = v => { savedNotes = v; };
    }

    async function saveNotes(id) {
        const ta = document.getElementById('drNotes');
        const st = document.getElementById('drNotesState');
        if (!ta) return;
        const val = ta.value;
        st.textContent = t('שומר…', 'Saving…');
        const r = await ADM.run(sb.from('trip_requests').update({ admin_notes: val }).eq('id', id).select().maybeSingle());
        if (!r) { st.textContent = ''; return; }
        const req = ADM.findRequest(id);
        if (req) Object.assign(req, r.data || { admin_notes: val });
        if (ADM.sections.requests._markSaved) ADM.sections.requests._markSaved(val);
        st.textContent = t('נשמר ✓ ', 'Saved ✓ ') + new Date().toLocaleTimeString(TBP.lang() === 'en' ? 'en-GB' : 'he-IL', { hour: '2-digit', minute: '2-digit' });
    }

    async function deleteRequest(id) {
        const r = ADM.findRequest(id);
        const ok = await TBP.confirm({
            title: t('למחוק את הבקשה?', 'Delete this request?'),
            message: t('הבקשה של ', 'The request from ') + (r ? r.full_name : '') + t(' תימחק לצמיתות. הצעות מחיר קשורות יישמרו.', ' will be permanently deleted. Related quotes are kept.'),
            confirmText: t('מחיקה', 'Delete'), danger: true
        });
        if (!ok) return;
        const res = await ADM.run(sb.from('trip_requests').delete().eq('id', id), t('הבקשה נמחקה', 'Request deleted'));
        if (!res) return;
        ADM.data.requests = (ADM.data.requests || []).filter(x => x.id !== id);
        (ADM.data.quotes || []).forEach(q => { if (q.request_id === id) q.request_id = null; });
        ADM.state.newCount = ADM.data.requests.filter(x => x.status === 'new').length;
        ADM.setNavCount('requests', ADM.state.newCount);
        ADM.updateTitle();
        await ADM.drawer.close(true);
        renderList();
    }

    function afterWhatsApp(id) {
        const r = ADM.findRequest(id);
        if (!r || r.status !== 'new') return;
        setTimeout(() => TBP.toast(t('לסמן את הבקשה כ"נוצר קשר"?', 'Mark this request as "Contacted"?'), 'info', {
            action: { label: t('סימון', 'Mark'), onClick: () => ADM.setRequestStatus(id, 'contacted') }, duration: 10000
        }), 400);
    }

    function onDrawerClick(e) {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const id = b.getAttribute('data-id');
        const act = b.getAttribute('data-act');
        if (act === 'save-notes') saveNotes(id);
        else if (act === 'delete') deleteRequest(id);
        else if (act === 'wa') afterWhatsApp(id);
        else if (act === 'make-quote') {
            const r = ADM.findRequest(id);
            ADM.drawer.close().then(closed => { if (closed && ADM.openQuoteEditor) ADM.openQuoteEditor(null, { request: r }); });
        }
    }
    function onDrawerChange(e) {
        const s = e.target.closest('[data-act="drawer-status"]');
        if (s) {
            s.className = 'ctl status-select st-' + s.value;
            ADM.setRequestStatus(s.getAttribute('data-id'), s.value);
        }
    }

    async function load(force) {
        const body = root.querySelector('[data-slot="list"]');
        if (!ADM.data.requests) ADM.set(body, ADM.loadingTpl(6));
        else body.classList.add('is-loading');
        const r = await ADM.loadRequests(force);
        body.classList.remove('is-loading');
        if (r.error) { ADM.set(body, ADM.errorTpl(r.error, 'retry')); return false; }
        if (!ADM.data.quotes && ADM.loadQuotes) ADM.loadQuotes();
        renderList();
        return true;
    }

    ADM.section('requests', {
        title: () => t('בקשות טיול', 'Trip requests'),
        sub: () => t('כל הבקשות שהגיעו מהטופס באתר', 'Every request sent from the website form'),
        init(el) {
            root = el;
            ADM.set(el, html`
                <div class="toolbar"><div data-slot="chips"></div></div>
                <div class="toolbar">
                    <label class="search grow"><span class="visually-hidden">${t('חיפוש', 'Search')}</span><input type="search" data-slot="q" placeholder="${t('חיפוש לפי שם, טלפון, אימייל, יעד או הערה…', 'Search by name, phone, email, destination or note…')}"></label>
                    <label class="ctl-label">${t('מתאריך', 'From')} <input type="date" class="ctl" data-slot="from"></label>
                    <label class="ctl-label">${t('עד', 'To')} <input type="date" class="ctl" data-slot="to"></label>
                    <label class="ctl-label"><span class="visually-hidden">${t('מיון', 'Sort')}</span><select class="ctl" data-slot="sort">
                        <option value="new">${t('החדשות קודם', 'Newest first')}</option><option value="old">${t('הישנות קודם', 'Oldest first')}</option></select></label>
                    <span class="end"><button type="button" class="btn btn-outline btn-sm" data-act="csv">⬇️ ${t('ייצוא ל-CSV', 'Export CSV')}</button></span>
                </div>
                <div data-slot="list"></div>`);
            ADM.onSearch(el.querySelector('[data-slot="q"]'), q => { S.q = q; S.page = 1; renderList(); });
            el.addEventListener('change', e => {
                const slot = e.target.getAttribute('data-slot');
                if (slot === 'from' || slot === 'to' || slot === 'sort') { S[slot] = e.target.value; S.page = 1; renderList(); return; }
                const sel = e.target.closest('[data-act="row-status"]');
                if (sel) {
                    sel.className = 'status-select st-' + sel.value;
                    ADM.setRequestStatus(sel.getAttribute('data-id'), sel.value);
                }
            });
            el.addEventListener('click', e => {
                const b = e.target.closest('[data-act]');
                if (b) {
                    const act = b.getAttribute('data-act');
                    if (act === 'status-filter') { S.status = b.getAttribute('data-val'); S.page = 1; renderList(); }
                    else if (act === 'page') { S.page = Number(b.getAttribute('data-page')) || 1; renderList(); root.querySelector('[data-slot="list"]').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
                    else if (act === 'csv') exportCsv();
                    else if (act === 'open') ADM.go('requests', b.getAttribute('data-id'));
                    else if (act === 'wa') afterWhatsApp(b.getAttribute('data-id'));
                    else if (act === 'retry') load(true);
                    else if (act === 'clear-filters') {
                        Object.assign(S, { status: '', q: '', from: '', to: '', page: 1 });
                        ['q', 'from', 'to'].forEach(k => { root.querySelector('[data-slot="' + k + '"]').value = ''; });
                        renderList();
                    }
                    return;
                }
                const row = e.target.closest('tr[data-open]');
                if (row && !e.target.closest('a, button, select, input')) ADM.go('requests', row.getAttribute('data-open'));
            });
        },
        async show(param) {
            const pf = ADM.data.pendingFilter;
            if (pf && pf.section === 'requests') {
                ADM.data.pendingFilter = null;
                S.status = pf.status || '';
                S.page = 1;
            }
            const ok = await load(false);
            if (ok && param) openDrawer(param);
        },
        refresh(force) { return load(force); },
        renderList,
        syncDrawerStatus(id) {
            const r = ADM.findRequest(id);
            const s = document.getElementById('drStatus');
            if (r && s) { s.value = r.status; s.className = 'ctl status-select st-' + r.status; }
        }
    });
})();
