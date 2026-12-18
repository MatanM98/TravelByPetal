/* =========================================================
   Admin — quotes: list, editor (line items + auto total),
   send to the customer (personal area + WhatsApp / email),
   duplicate, delete, manual status.
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;
    const PER = 25;
    const CURRENCIES = [['ILS', '₪ שקל', '₪ ILS'], ['USD', '$ דולר', '$ USD'], ['EUR', '€ אירו', '€ EUR'], ['GBP', '£ ליש״ט', '£ GBP']];

    const today = () => ADM.isoDate(new Date());
    const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return ADM.isoDate(d); };

    ADM.quoteStatus = q => ((q.status === 'sent' || q.status === 'viewed') && q.valid_until && String(q.valid_until).slice(0, 10) < today()) ? 'expired' : q.status;
    // Sent/viewed and valid for at most 3 more days (through the end of the "valid until" day)
    ADM.quoteExpiringSoon = q => ['sent', 'viewed'].indexOf(ADM.quoteStatus(q)) >= 0 && !!q.valid_until &&
        new Date(String(q.valid_until).slice(0, 10) + 'T23:59:59') - Date.now() < 3 * 86400000;

    ADM.loadQuotes = async force => {
        const d = ADM.data;
        if (!force && d.quotes && Date.now() - (d.quotesAt || 0) < 60000) return { data: d.quotes };
        const r = await ADM.q(sb.from('quotes').select('*').order('created_at', { ascending: false }).limit(2000));
        if (!r.error) { d.quotes = r.data || []; d.quotesAt = Date.now(); }
        return r;
    };
    const findQuote = id => (ADM.data.quotes || []).find(q => q.id === id);

    ADM.quoteLink = () => ADM.siteUrl('dashboard.html#quotes');
    ADM.waQuoteText = q => {
        const first = ADM.firstName(q.customer_name);
        return 'היי' + (first ? ' ' + first : '') + '! 🌸\n' +
            'הצעת המחיר לטיול שלך מוכנה: ' + (q.description || '') + '\n' +
            'סה״כ: ' + ADM.money(q.total_amount, q.currency) +
            (q.valid_until ? '\nבתוקף עד ' + ADM.day(q.valid_until) : '') +
            '\n\nלצפייה בפרטים ולאישור באזור האישי:\n' + ADM.quoteLink() +
            (q.customer_email ? '\n(התחברות או הרשמה עם האימייל ' + q.customer_email + ')' : '');
    };
    const mailQuote = q => {
        const lines = (Array.isArray(q.items) ? q.items : []).map(i => '• ' + (i.description || '') + ' — ' + ADM.money(i.amount, q.currency));
        return ADM.mailTo(q.customer_email, 'הצעת מחיר מ-Travel By Petal: ' + (q.description || ''),
            'היי ' + ADM.firstName(q.customer_name) + ',\n\nהצעת המחיר לטיול שלך מוכנה:\n' + (q.description || '') + '\n\n' +
            (lines.length ? lines.join('\n') + '\n' : '') + 'סה״כ: ' + ADM.money(q.total_amount, q.currency) + '\n' +
            (q.valid_until ? 'בתוקף עד ' + ADM.day(q.valid_until) + '\n' : '') +
            '\nלצפייה ואישור באזור האישי: ' + ADM.quoteLink() + '\n(יש להתחבר עם האימייל הזה)\n\nפטל, Travel By Petal 🌸');
    };

    /* ---------- List ---------- */
    const S = { status: '', q: '', page: 1 };
    let root = null;
    const FILTERS = [
        ['', 'הכול', 'All'], ['draft', 'טיוטות', 'Drafts'], ['sent', 'נשלחו', 'Sent'], ['viewed', 'נצפו', 'Viewed'],
        ['accepted', 'אושרו', 'Accepted'], ['rejected', 'נדחו', 'Declined'], ['expired', 'פג תוקף', 'Expired']
    ];

    const statusIs = (q, st) => (st === 'soon' ? ADM.quoteExpiringSoon(q) : ADM.quoteStatus(q) === st);

    function filtered() {
        return (ADM.data.quotes || []).filter(q => (!S.status || statusIs(q, S.status)) &&
            ADM.matches(S.q, q.customer_name, q.customer_email, q.customer_phone, q.description, q.notes));
    }

    function kpisTpl() {
        const list = ADM.data.quotes || [];
        const ils = arr => arr.filter(q => (q.currency || 'ILS') === 'ILS').reduce((a, q) => a + (Number(q.total_amount) || 0), 0);
        const open = list.filter(q => ['sent', 'viewed'].indexOf(ADM.quoteStatus(q)) >= 0);
        const since = Date.now() - 30 * 86400000;
        const acc30 = list.filter(q => q.status === 'accepted' && new Date(q.customer_response_at || q.updated_at || q.created_at) >= since);
        const decided = list.filter(q => ['accepted', 'rejected', 'expired'].indexOf(ADM.quoteStatus(q)) >= 0);
        const rate = decided.length ? Math.round((list.filter(q => q.status === 'accepted').length / decided.length) * 100) : null;
        const drafts = list.filter(q => q.status === 'draft').length;
        return html`<div class="kpis k4" style="margin-bottom:14px">
            <div class="kpi"><span class="k-label">${t('הצעות פתוחות', 'Open quotes')}</span><span class="k-value">${ADM.n(open.length)}</span><span class="k-foot">${ADM.money(ils(open))} ${t('ממתינים לתשובה', 'awaiting an answer')}</span></div>
            <div class="kpi"><span class="k-label">${t('אושרו ב-30 יום', 'Accepted, last 30 days')}</span><span class="k-value">${ADM.n(acc30.length)}</span><span class="k-foot">${ADM.money(ils(acc30))}</span></div>
            <div class="kpi"><span class="k-label">${t('שיעור אישור', 'Acceptance rate')}</span><span class="k-value">${rate == null ? '—' : rate + '%'}</span><span class="k-foot">${t('מתוך הצעות שקיבלו מענה או פג תוקפן', 'of quotes answered or expired')}</span></div>
            <div class="kpi"><span class="k-label">${t('טיוטות', 'Drafts')}</span><span class="k-value">${ADM.n(drafts)}</span><span class="k-foot">${t('עדיין לא נשלחו ללקוח', 'not sent to the customer yet')}</span></div>
        </div>`;
    }

    function rowTpl(q) {
        const st = ADM.quoteStatus(q);
        const wa = st !== 'draft' ? ADM.waTo(q.customer_phone, ADM.waQuoteText(q)) : '';
        const past = q.valid_until && String(q.valid_until).slice(0, 10) < today();
        return html`<tr data-open="${q.id}">
            <td data-label="${t('נוצרה', 'Created')}"><div class="cell-main nowrap">${ADM.date(q.created_at)}</div><div class="cell-sub">${ADM.ago(q.created_at)}</div></td>
            <td class="primary" data-label=""><div class="cell-main">${q.customer_name || '—'}</div><div class="cell-sub em" title="${q.customer_email || ''}">${q.customer_email || ''}</div></td>
            <td data-label="${t('תיאור', 'Description')}"><div class="clip">${q.description || '—'}</div></td>
            <td class="num" data-label="${t('סכום', 'Amount')}"><strong>${ADM.money(q.total_amount, q.currency)}</strong></td>
            <td data-label="${t('בתוקף עד', 'Valid until')}"><span class="${past && st !== 'accepted' ? 'delta down' : ''}">${q.valid_until ? ADM.day(q.valid_until) : '—'}</span></td>
            <td data-label="${t('סטטוס', 'Status')}">${ADM.statusBadge(ADM.QUOTE_STATUS, st)}${q.customer_response_at ? html`<div class="cell-sub">${ADM.ago(q.customer_response_at)}</div>` : ''}</td>
            <td class="act" data-label=""><span class="row-btns">
                ${wa ? html`<a class="icon-btn wa" href="${wa}" target="_blank" rel="noopener noreferrer" aria-label="${t('שליחה בוואטסאפ ל', 'Send on WhatsApp to ') + (q.customer_name || '')}" title="WhatsApp">💬</a>` : ''}
                <button type="button" class="icon-btn" data-act="open" data-id="${q.id}" aria-label="${t('פתיחת ההצעה של ', 'Open the quote for ') + (q.customer_name || '')}" title="${t('פתיחה', 'Open')}">✎</button>
            </span></td></tr>`;
    }

    function renderList() {
        if (!root || !ADM.data.quotes) return;
        const all = ADM.data.quotes;
        ADM.set(root.querySelector('[data-slot="kpis"]'), kpisTpl());
        const soonCount = all.filter(ADM.quoteExpiringSoon).length;
        const chips = FILTERS.slice();
        if (soonCount || S.status === 'soon') chips.splice(4, 0, ['soon', 'יפוג בקרוב', 'Expiring soon']);
        ADM.set(root.querySelector('[data-slot="chips"]'), html`<div class="chips" role="group" aria-label="${t('סינון לפי סטטוס', 'Filter by status')}">${chips.map(f =>
            html`<button type="button" class="chip" data-act="filter" data-val="${f[0]}" aria-pressed="${String(S.status === f[0])}">${t(f[1], f[2])} <span class="c">${ADM.n(f[0] ? all.filter(q => statusIs(q, f[0])).length : all.length)}</span></button>`)}</div>`);
        const list = filtered();
        const pages = Math.max(1, Math.ceil(list.length / PER));
        if (S.page > pages) S.page = pages;
        const body = root.querySelector('[data-slot="list"]');
        if (!all.length) {
            ADM.set(body, ADM.emptyTpl('💼', t('עדיין אין הצעות מחיר', 'No quotes yet'), t('צרו הצעה חדשה, או פתחו בקשת טיול ולחצו "יצירת הצעת מחיר".', 'Create a new quote, or open a trip request and click "Create a quote".'),
                html`<button type="button" class="btn btn-primary btn-sm" data-act="new">+ ${t('הצעה חדשה', 'New quote')}</button>`));
        } else if (!list.length) {
            ADM.set(body, ADM.emptyTpl('🔍', t('לא נמצאו הצעות', 'No matching quotes'), t('נסו סינון או חיפוש אחר.', 'Try another filter or search.')));
        } else {
            ADM.set(body, html`<div class="tbl-wrap"><table class="tbl"><caption class="visually-hidden">${t('הצעות מחיר', 'Quotes')}</caption><thead><tr>
                <th scope="col">${t('נוצרה', 'Created')}</th><th scope="col">${t('לקוח', 'Customer')}</th><th scope="col">${t('תיאור', 'Description')}</th>
                <th scope="col" class="num">${t('סכום', 'Amount')}</th><th scope="col">${t('בתוקף עד', 'Valid until')}</th><th scope="col">${t('סטטוס', 'Status')}</th>
                <th scope="col"><span class="visually-hidden">${t('פעולות', 'Actions')}</span></th></tr></thead>
                <tbody>${list.slice((S.page - 1) * PER, S.page * PER).map(rowTpl)}</tbody></table></div>${ADM.pager(list.length, S.page, PER, 'page')}`);
        }
    }

    function exportCsv() {
        const list = filtered();
        if (!list.length) { TBP.toast(t('אין הצעות לייצוא', 'Nothing to export'), 'warn'); return; }
        ADM.csv('quotes-' + today() + '.csv',
            [t('נוצרה', 'Created'), t('לקוח', 'Customer'), t('אימייל', 'Email'), t('טלפון', 'Phone'), t('תיאור', 'Description'), t('סכום', 'Amount'), t('מטבע', 'Currency'), t('בתוקף עד', 'Valid until'), t('סטטוס', 'Status'), t('תגובת הלקוח', 'Customer response')],
            list.map(q => [ADM.dateTime(q.created_at), q.customer_name, q.customer_email, q.customer_phone, q.description, q.total_amount, q.currency, q.valid_until ? String(q.valid_until).slice(0, 10) : '',
                ADM.label(ADM.QUOTE_STATUS, ADM.quoteStatus(q)), q.customer_response_at ? ADM.dateTime(q.customer_response_at) : '']));
    }

    /* ---------- Editor ---------- */
    function itemRowTpl(item, i) {
        return html`<div class="ir" data-row>
            <label class="visually-hidden" for="qiD${i}">${t('תיאור הפריט', 'Item description')}</label>
            <input id="qiD${i}" type="text" class="desc" maxlength="300" value="${item.description || ''}" placeholder="${t('למשל: טיסה הלוך-חזור', 'e.g. Return flight')}">
            <label class="visually-hidden" for="qiA${i}">${t('סכום', 'Amount')}</label>
            <input id="qiA${i}" type="number" class="amt" min="0" step="0.01" inputmode="decimal" value="${item.amount === 0 || item.amount ? item.amount : ''}" placeholder="0">
            <button type="button" class="icon-btn danger" data-act="del-item" aria-label="${t('הסרת השורה', 'Remove row')}">✕</button></div>`;
    }

    function readForm(form) {
        const v = n => (form.querySelector('[name="' + n + '"]') || {}).value || '';
        const items = Array.from(form.querySelectorAll('[data-row]')).map(row => ({
            description: row.querySelector('.desc').value.trim(),
            amount: row.querySelector('.amt').value === '' ? null : Math.round(Number(row.querySelector('.amt').value) * 100) / 100
        })).filter(i => i.description || i.amount != null);
        const total = items.reduce((a, i) => a + (Number(i.amount) || 0), 0);
        return {
            customer_name: v('customer_name').trim(),
            customer_email: v('customer_email').trim().toLowerCase(),
            customer_phone: v('customer_phone').trim(),
            request_id: v('request_id') || null,
            description: v('description').trim(),
            items: items.map(i => ({ description: i.description, amount: Number(i.amount) || 0 })),
            total_amount: Math.round(total * 100) / 100,
            currency: v('currency') || 'ILS',
            valid_until: v('valid_until') || null,
            notes: v('notes').trim(),
            status: v('status') || null
        };
    }

    function validate(form, data, sending) {
        const errs = [];
        const mark = (name, bad) => { const f = form.querySelector('[name="' + name + '"]'); if (f) f.setAttribute('aria-invalid', bad ? 'true' : 'false'); };
        mark('customer_name', !data.customer_name);
        if (!data.customer_name) errs.push([t('נא למלא שם לקוח', 'Customer name is required'), 'customer_name']);
        const badEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.customer_email);
        mark('customer_email', badEmail);
        if (badEmail) errs.push([t('נא להזין אימייל תקין — כך הלקוח יראה את ההצעה באזור האישי', 'A valid email is required — it is how the customer sees the quote in their account'), 'customer_email']);
        mark('description', !data.description);
        if (!data.description) errs.push([t('נא לכתוב תיאור קצר להצעה', 'Please add a short description'), 'description']);
        const rows = Array.from(form.querySelectorAll('[data-row]'));
        rows.forEach(row => {
            const d = row.querySelector('.desc'), a = row.querySelector('.amt');
            const has = d.value.trim() || a.value !== '';
            const badA = has && (a.value === '' || !(Number(a.value) >= 0));
            const badD = has && !d.value.trim();
            a.setAttribute('aria-invalid', badA ? 'true' : 'false');
            d.setAttribute('aria-invalid', badD ? 'true' : 'false');
            if (badA || badD) errs.push([t('בכל שורה צריך תיאור וסכום (0 ומעלה)', 'Each row needs a description and an amount (0 or more)'), null, badD ? d : a]);
        });
        if (sending && !data.items.length) errs.push([t('הוסיפו לפחות פריט אחד לפני השליחה', 'Add at least one item before sending'), null, form.querySelector('.desc')]);
        if (sending && data.total_amount <= 0) errs.push([t('הסכום הכולל חייב להיות גדול מ-0', 'The total must be greater than 0'), null, form.querySelector('.amt')]);
        if (sending && data.valid_until && data.valid_until < today()) errs.push([t('תאריך התוקף כבר עבר', 'The validity date has already passed'), 'valid_until']);
        const msg = form.querySelector('#qMsg');
        msg.textContent = errs.length ? errs[0][0] : '';
        if (errs.length) {
            const target = errs[0][2] || form.querySelector('[name="' + errs[0][1] + '"]');
            if (target) target.focus();
        }
        return !errs.length;
    }

    function requestOptions(selected) {
        const reqs = (ADM.data.requests || []).slice(0, 300);
        const has = !selected || reqs.some(r => r.id === selected);
        return html`<option value="">${t('ללא קישור לבקשה', 'Not linked to a request')}</option>
            ${!has ? html`<option value="${selected}" selected>${t('בקשה מקושרת', 'Linked request')}</option>` : ''}
            ${reqs.map(r => html`<option value="${r.id}"${r.id === selected ? ADM.raw(' selected') : ''}>${(r.full_name || '—') + (r.destination ? ' · ' + r.destination : '') + ' · ' + ADM.date(r.created_at)}</option>`)}`;
    }

    function statusInfoTpl(q) {
        if (!q || q.status === 'draft') return '';
        const st = ADM.quoteStatus(q);
        const bits = [];
        if (q.viewed_at) bits.push(t('הלקוח צפה ב-', 'Viewed ') + ADM.dateTime(q.viewed_at));
        if (q.customer_response_at) bits.push((q.status === 'accepted' ? t('אושרה ב-', 'Accepted ') : t('נדחתה ב-', 'Declined ')) + ADM.dateTime(q.customer_response_at));
        const cls = st === 'accepted' ? 'success' : st === 'rejected' || st === 'expired' ? 'warning' : '';
        return html`<div class="notice ${cls}"><strong>${ADM.label(ADM.QUOTE_STATUS, st)}</strong>${bits.length ? ' · ' + bits.join(' · ') : ''}
            ${q.status === 'accepted' ? html`<br>${t('שימו לב: הלקוח כבר אישר. שינוי כאן לא יישלח אליו אוטומטית.', 'Note: the customer already accepted. Changes here are not sent to them automatically.')}` : ''}</div>`;
    }

    ADM.openQuoteEditor = async (id, opts) => {
        opts = opts || {};
        if (!ADM.data.requests) await ADM.loadRequests();
        const q = id ? findQuote(id) : null;
        if (id && !q) {
            TBP.toast(t('ההצעה לא נמצאה (ייתכן שנמחקה)', 'Quote not found (it may have been deleted)'), 'warn');
            return;
        }
        const req = opts.request || (q && q.request_id ? ADM.findRequest(q.request_id) : null);
        const init = q ? Object.assign({}, q) : {
            customer_name: req ? req.full_name : '',
            customer_email: req ? req.email : '',
            customer_phone: req ? req.phone : '',
            request_id: req ? req.id : '',
            description: req ? (t('טיול ל', 'Trip to ') + (req.destination || '') + (req.travel_dates ? ' · ' + req.travel_dates : '')).trim() : '',
            items: [{ description: '', amount: null }],
            currency: 'ILS',
            valid_until: plusDays(7),
            notes: '',
            status: 'draft'
        };
        const items = Array.isArray(init.items) && init.items.length ? init.items : [{ description: '', amount: null }];
        const isDraft = !q || q.status === 'draft';
        const body = html`<form id="qForm" novalidate>
            ${statusInfoTpl(q)}
            <div class="form-grid">
                <div class="field"><label for="qName">${t('שם הלקוח *', 'Customer name *')}</label><input id="qName" name="customer_name" maxlength="200" value="${init.customer_name || ''}" autofocus></div>
                <div class="field"><label for="qEmail">${t('אימייל הלקוח *', 'Customer email *')}</label><input id="qEmail" name="customer_email" type="email" dir="ltr" maxlength="320" value="${init.customer_email || ''}"></div>
                <div class="field"><label for="qPhone">${t('טלפון', 'Phone')}</label><input id="qPhone" name="customer_phone" type="tel" dir="ltr" maxlength="50" value="${init.customer_phone || ''}"></div>
                <div class="field"><label for="qReq">${t('בקשת טיול מקושרת', 'Linked trip request')}</label><select id="qReq" name="request_id">${requestOptions(init.request_id || '')}</select></div>
                <div class="field full"><label for="qDesc">${t('תיאור ההצעה *', 'Quote description *')}</label><input id="qDesc" name="description" maxlength="300" value="${init.description || ''}" placeholder="${t('למשל: חופשה משפחתית בדובאי, 5 לילות', 'e.g. Family holiday in Dubai, 5 nights')}"></div>
            </div>
            <div class="field" style="margin-bottom:6px"><span class="label">${t('פריטים', 'Items')}</span></div>
            <div class="items-ed" id="qItems">
                <div class="ir head" aria-hidden="true"><span>${t('תיאור', 'Description')}</span><span>${t('סכום', 'Amount')}</span><span></span></div>
                <div data-slot="rows">${items.map(itemRowTpl)}</div>
                <div class="foot"><button type="button" class="btn btn-ghost btn-sm" data-act="add-item">+ ${t('הוספת פריט', 'Add item')}</button>
                    <span>${t('סה״כ:', 'Total:')} <span class="total" id="qTotal" aria-live="polite"></span></span></div>
            </div>
            <div class="form-grid">
                <div class="field"><label for="qCur">${t('מטבע', 'Currency')}</label><select id="qCur" name="currency">${CURRENCIES.map(c => html`<option value="${c[0]}"${c[0] === (init.currency || 'ILS') ? ADM.raw(' selected') : ''}>${t(c[1], c[2])}</option>`)}</select></div>
                <div class="field"><label for="qValid">${t('בתוקף עד', 'Valid until')}</label><input id="qValid" name="valid_until" type="date" value="${init.valid_until ? String(init.valid_until).slice(0, 10) : ''}"></div>
                ${q && !isDraft ? html`<div class="field"><label for="qStatus">${t('סטטוס', 'Status')}</label><select id="qStatus" name="status">${ADM.QUOTE_STATUS.filter(s => s[0] !== 'draft').map(s => html`<option value="${s[0]}"${s[0] === q.status ? ADM.raw(' selected') : ''}>${t(s[1], s[2])}</option>`)}</select>
                    <span class="field-hint">${t('למשל אם הלקוח אישר בטלפון', 'e.g. if the customer confirmed by phone')}</span></div>` : ''}
                <div class="field full"><label for="qNotes">${t('הערות ותנאים (מוצגים ללקוח)', 'Notes & terms (shown to the customer)')}</label><textarea id="qNotes" name="notes" maxlength="5000" rows="3">${init.notes || ''}</textarea></div>
            </div>
            <p id="qMsg" class="form-msg error" role="alert"></p>
        </form>`;
        const foot = html`${q ? html`<button type="button" class="btn btn-danger-outline btn-sm" data-act="q-delete">🗑️ ${t('מחיקה', 'Delete')}</button>
                <button type="button" class="btn btn-ghost btn-sm" data-act="q-dup">⧉ ${t('שכפול', 'Duplicate')}</button>` : ''}
            <span class="end">
                ${isDraft ? html`<button type="button" class="btn btn-outline btn-sm" data-act="q-save">${t('שמירה כטיוטה', 'Save draft')}</button>
                    <button type="button" class="btn btn-primary btn-sm" data-act="q-send">📤 ${t('שמירה ושליחה ללקוח', 'Save & send')}</button>`
                : html`${ADM.quoteStatus(q) !== 'draft' ? html`<button type="button" class="btn btn-outline btn-sm" data-act="q-share">📣 ${t('שליחה שוב ללקוח', 'Send again')}</button>` : ''}
                    <button type="button" class="btn btn-primary btn-sm" data-act="q-save">${t('שמירת שינויים', 'Save changes')}</button>`}
            </span>`;

        let snapshot = '';
        let saving = false;
        const el = ADM.drawer.open({
            key: q ? 'quotes/' + q.id : 'quotes/new',
            wide: true,
            title: q ? (q.customer_name || t('הצעת מחיר', 'Quote')) : t('הצעת מחיר חדשה', 'New quote'),
            sub: q ? t('נוצרה ', 'Created ') + ADM.dateTime(q.created_at) : (req ? t('עבור הבקשה של ', 'For the request from ') + (req.full_name || '') : ''),
            body, foot,
            isDirty: () => {
                const f = el.querySelector('#qForm');
                return !!f && !saving && JSON.stringify(readForm(f)) !== snapshot;
            }
        });
        const form = el.querySelector('#qForm');
        let rowSeq = items.length;
        const updateTotal = () => {
            const d = readForm(form);
            el.querySelector('#qTotal').textContent = ADM.money(d.total_amount, d.currency);
        };
        updateTotal();
        snapshot = JSON.stringify(readForm(form));

        form.addEventListener('input', updateTotal);
        form.addEventListener('change', e => {
            updateTotal();
            if (e.target.name === 'request_id' && e.target.value) {
                const r = ADM.findRequest(e.target.value);
                if (!r) return;
                const fill = (n, v) => { const f = form.querySelector('[name="' + n + '"]'); if (f && !f.value.trim() && v) f.value = v; };
                fill('customer_name', r.full_name);
                fill('customer_email', r.email);
                fill('customer_phone', r.phone);
                fill('description', (t('טיול ל', 'Trip to ') + (r.destination || '')).trim());
            }
        });
        form.addEventListener('submit', e => e.preventDefault());
        form.addEventListener('keydown', e => {
            if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return;
            e.preventDefault();
            if (e.target.classList.contains('amt') && e.target.closest('[data-row]') === form.querySelector('[data-row]:last-child')) addRow();
        });
        const addRow = () => {
            const wrap = form.querySelector('[data-slot="rows"]');
            wrap.insertAdjacentHTML('beforeend', String(itemRowTpl({ description: '', amount: null }, rowSeq++)));
            wrap.lastElementChild.querySelector('.desc').focus();
        };
        el.addEventListener('click', async e => {
            const b = e.target.closest('[data-act]');
            if (!b) return;
            const act = b.getAttribute('data-act');
            if (act === 'add-item') addRow();
            else if (act === 'del-item') {
                const rows = form.querySelectorAll('[data-row]');
                const row = b.closest('[data-row]');
                if (rows.length > 1) {
                    const next = row.nextElementSibling || row.previousElementSibling;
                    row.remove();
                    if (next) next.querySelector('.desc').focus();
                } else {
                    row.querySelector('.desc').value = '';
                    row.querySelector('.amt').value = '';
                    row.querySelector('.desc').focus();
                }
                updateTotal();
            } else if (act === 'q-save' || act === 'q-send') {
                const sending = act === 'q-send';
                const data = readForm(form);
                if (!validate(form, data, sending || (q && q.status !== 'draft'))) return;
                saving = true;
                b.disabled = true;
                const saved = await save(q, data, sending);
                b.disabled = false;
                saving = false;
                if (!saved) return;
                snapshot = JSON.stringify(readForm(form));
                if (sending) showShare(saved, true);
                else {
                    TBP.toast(q ? t('ההצעה עודכנה', 'Quote updated') : t('הטיוטה נשמרה', 'Draft saved'), 'success');
                    await ADM.drawer.close(true);
                }
            } else if (act === 'q-share') showShare(q, false);
            else if (act === 'q-dup') duplicate(q);
            else if (act === 'q-delete') remove(q);
        });
    };

    async function save(q, data, sending) {
        const payload = Object.assign({}, data);
        delete payload.status;
        let status = q ? q.status : 'draft';
        if (sending) status = 'sent';
        else if (q && data.status && data.status !== q.status) status = data.status;
        payload.status = status;
        if (status === 'sent' && (!q || q.status !== 'sent')) payload.viewed_at = null;
        let r;
        if (q) r = await ADM.run(sb.from('quotes').update(payload).eq('id', q.id).select().single());
        else r = await ADM.run(sb.from('quotes').insert(Object.assign(payload, { created_by: ADM.state.user.id })).select().single());
        if (!r) return null;
        const row = r.data;
        const list = ADM.data.quotes || (ADM.data.quotes = []);
        const i = list.findIndex(x => x.id === row.id);
        if (i >= 0) list[i] = row; else list.unshift(row);
        // Keep the request pipeline in sync
        if (row.request_id) {
            const req = ADM.findRequest(row.request_id);
            if (status === 'sent' && req && (req.status === 'new' || req.status === 'contacted')) await ADM.setRequestStatus(row.request_id, 'quoted', { silent: true });
            if (status === 'accepted' && req && req.status !== 'booked' && req.status !== 'closed') await ADM.setRequestStatus(row.request_id, 'booked', { silent: true });
        }
        renderList();
        return row;
    }

    async function showShare(q, justSent) {
        const el = ADM.drawer.el;
        if (!el) return;
        const wa = ADM.waTo(q.customer_phone, ADM.waQuoteText(q));
        const users = ADM.data.users || ((await ADM.loadUsers()).data) || [];
        const hasAccount = users.some(u => (u.email || '').toLowerCase() === (q.customer_email || '').toLowerCase());
        const share = html`<div class="dsec" id="qShare" tabindex="-1">
            ${justSent ? html`<div class="notice success"><strong>${t('ההצעה נשמרה וסומנה כנשלחה ✓', 'Quote saved and marked as sent ✓')}</strong></div>` : ''}
            <p>${t('ההצעה מופיעה עכשיו באזור האישי של הלקוח, כשהוא מחובר עם', 'The quote now appears in the customer\u2019s personal area when signed in with')} <strong class="ltr">${q.customer_email}</strong>.
            ${users.length ? (hasAccount ? html`<span class="pill ok">${t('יש ללקוח חשבון באתר', 'The customer has an account')}</span>` : html`<span class="pill warn">${t('ללקוח עדיין אין חשבון — הוא יצטרך להירשם עם האימייל הזה', 'No account yet — they need to sign up with this email')}</span>`) : ''}</p>
            <p class="muted small">${t('שלחו לו הודעה עם הקישור:', 'Send them a message with the link:')}</p>
            <div class="action-row">
                ${wa ? html`<a class="btn btn-whatsapp" href="${wa}" target="_blank" rel="noopener noreferrer">💬 ${t('שליחה בוואטסאפ', 'Send on WhatsApp')}</a>` : html`<span class="pill">${t('אין מספר טלפון בהצעה', 'No phone number on this quote')}</span>`}
                <a class="btn btn-outline" href="${mailQuote(q)}">✉️ ${t('שליחה באימייל', 'Send by email')}</a>
                <button type="button" class="btn btn-outline" data-act="copy-msg">📋 ${t('העתקת ההודעה', 'Copy the message')}</button>
            </div>
        </div>`;
        const bodyEl = el.querySelector('.drawer-b');
        const existing = el.querySelector('#qShare');
        if (existing) existing.remove();
        bodyEl.insertAdjacentHTML('afterbegin', String(share));
        bodyEl.scrollTop = 0;
        const shareEl = el.querySelector('#qShare');
        shareEl.querySelector('[data-act="copy-msg"]').addEventListener('click', () => ADM.copy(ADM.waQuoteText(q), t('ההודעה הועתקה', 'Message copied')));
        if (justSent) {
            // Turn the editor footer into a simple "done"
            ADM.set(el.querySelector('.drawer-f'), html`<span class="end"><button type="button" class="btn btn-primary btn-sm" data-drawer-close>${t('סיום', 'Done')}</button></span>`);
            const form = el.querySelector('#qForm');
            if (form) form.remove();
        }
        shareEl.focus();
    }

    async function duplicate(q) {
        if (!(await ADM.drawer.close())) return;
        const copy = {
            customer_name: q.customer_name, customer_email: q.customer_email, customer_phone: q.customer_phone,
            request_id: q.request_id, description: q.description, items: q.items, total_amount: q.total_amount,
            currency: q.currency, notes: q.notes, valid_until: plusDays(7), status: 'draft', created_by: ADM.state.user.id
        };
        const r = await ADM.run(sb.from('quotes').insert(copy).select().single(), t('נוצר עותק כטיוטה', 'A draft copy was created'));
        if (!r) return;
        (ADM.data.quotes || (ADM.data.quotes = [])).unshift(r.data);
        renderList();
        ADM.go('quotes', r.data.id);
    }

    async function remove(q) {
        const ok = await TBP.confirm({
            title: t('למחוק את הצעת המחיר?', 'Delete this quote?'),
            message: (q.status !== 'draft' ? t('ההצעה כבר נשלחה ללקוח והיא תיעלם גם מהאזור האישי שלו.\n', 'This quote was already sent and will also disappear from the customer\u2019s account.\n') : '') + t('אי אפשר לבטל את הפעולה.', 'This cannot be undone.'),
            confirmText: t('מחיקה', 'Delete'), danger: true
        });
        if (!ok) return;
        const r = await ADM.run(sb.from('quotes').delete().eq('id', q.id), t('ההצעה נמחקה', 'Quote deleted'));
        if (!r) return;
        ADM.data.quotes = (ADM.data.quotes || []).filter(x => x.id !== q.id);
        await ADM.drawer.close(true);
        renderList();
    }

    async function load(force) {
        const body = root.querySelector('[data-slot="list"]');
        if (!ADM.data.quotes) ADM.set(body, ADM.loadingTpl(6));
        else body.classList.add('is-loading');
        const [r] = await Promise.all([ADM.loadQuotes(force), ADM.loadRequests(force)]);
        body.classList.remove('is-loading');
        if (r.error) { ADM.set(body, ADM.errorTpl(r.error, 'retry')); return false; }
        renderList();
        return true;
    }

    ADM.section('quotes', {
        title: () => t('הצעות מחיר', 'Quotes'),
        sub: () => t('יצירה, שליחה ומעקב אחרי תשובות הלקוחות', 'Create, send and track customer responses'),
        init(el) {
            root = el;
            ADM.set(el, html`<div data-slot="kpis"></div>
                <div class="toolbar"><div data-slot="chips"></div></div>
                <div class="toolbar">
                    <label class="search grow"><span class="visually-hidden">${t('חיפוש', 'Search')}</span><input type="search" data-slot="q" placeholder="${t('חיפוש לפי לקוח, אימייל או תיאור…', 'Search by customer, email or description…')}"></label>
                    <span class="end"><button type="button" class="btn btn-outline btn-sm" data-act="csv">⬇️ ${t('ייצוא ל-CSV', 'Export CSV')}</button>
                    <button type="button" class="btn btn-primary btn-sm" data-act="new">+ ${t('הצעה חדשה', 'New quote')}</button></span>
                </div>
                <div data-slot="list"></div>`);
            ADM.onSearch(el.querySelector('[data-slot="q"]'), q => { S.q = q; S.page = 1; renderList(); });
            el.addEventListener('click', e => {
                const b = e.target.closest('[data-act]');
                if (b) {
                    const act = b.getAttribute('data-act');
                    if (act === 'filter') { S.status = b.getAttribute('data-val'); S.page = 1; renderList(); }
                    else if (act === 'page') { S.page = Number(b.getAttribute('data-page')) || 1; renderList(); }
                    else if (act === 'csv') exportCsv();
                    else if (act === 'new') ADM.openQuoteEditor(null);
                    else if (act === 'open') ADM.go('quotes', b.getAttribute('data-id'));
                    else if (act === 'retry') load(true);
                    return;
                }
                const row = e.target.closest('tr[data-open]');
                if (row && !e.target.closest('a, button, select, input')) ADM.go('quotes', row.getAttribute('data-open'));
            });
        },
        async show(param) {
            const pf = ADM.data.pendingFilter;
            if (pf && pf.section === 'quotes') {
                ADM.data.pendingFilter = null;
                S.status = pf.status || '';
                S.page = 1;
            }
            const ok = await load(false);
            if (ok && param) ADM.openQuoteEditor(param);
        },
        refresh(force) { return load(force); },
        renderList
    });
})();
