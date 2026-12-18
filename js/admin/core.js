/* =========================================================
   Travel By Petal — admin panel: core
   Gate (sign-in / permissions), router, shared UI helpers.
   Every section lives in its own file and registers itself with
   ADM.section(name, {...}). Requires config.js, supabase-js,
   common.js and site-shell.js (all loaded before this file).
   ========================================================= */
(() => {
    'use strict';
    const TBP = window.TBP;
    const sb = TBP && TBP.sb;
    const t = (he, en) => TBP.t(he, en);
    const ADM = window.ADM = {
        sections: {},
        order: [],
        state: { user: null, role: null, profile: null, current: null, param: '' },
        data: {}
    };
    ADM.t = t;

    /* ---------- Safe HTML templating (every ${value} is escaped) ---------- */
    class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
    function render(v) {
        if (v == null || v === false || v === true) return '';
        if (v instanceof Html) return v.s;
        if (Array.isArray(v)) return v.map(render).join('');
        return TBP.esc(v);
    }
    ADM.html = (strings, ...vals) => {
        let out = strings[0];
        for (let i = 0; i < vals.length; i++) out += render(vals[i]) + strings[i + 1];
        return new Html(out);
    };
    ADM.raw = s => new Html(String(s == null ? '' : s));
    ADM.set = (el, tpl) => { if (el) el.innerHTML = render(tpl); return el; };
    const html = ADM.html;

    /* ---------- Formatting ---------- */
    const locale = () => (TBP.lang() === 'en' ? 'en-US' : 'he-IL');
    ADM.n = v => new Intl.NumberFormat(locale()).format(Number(v) || 0);
    ADM.money = (amount, currency) => TBP.money(amount, currency || 'ILS');
    ADM.date = v => TBP.fmtDate(v);
    ADM.dateTime = v => TBP.fmtDate(v, true);
    // A calendar day stored as a timestamp (quotes.valid_until): format its date part only.
    ADM.day = v => (v ? TBP.fmtDate(String(v).slice(0, 10)) : '');
    ADM.ago = v => TBP.timeAgo(v);
    // First letters of the first and last word; symbols/markup are ignored ("<b>QA</b> Noa" → "QN").
    ADM.initials = name => {
        const parts = String(name || '').replace(/<[^>]*>/g, ' ').split(/\s+/)
            .map(w => (w.match(/[\p{L}\p{N}]/u) || [''])[0]).filter(Boolean);
        if (!parts.length) return '?';
        return (parts[0] + (parts.length > 1 ? parts[parts.length - 1] : '')).toUpperCase();
    };
    ADM.dayKey = d => {
        const x = new Date(d);
        return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    };
    ADM.isoDate = d => ADM.dayKey(d);
    ADM.daysBetween = (a, b) => Math.floor((new Date(b) - new Date(a)) / 86400000);

    /* ---------- Domain dictionaries ---------- */
    ADM.REQ_STATUS = [
        ['new', 'חדשה', 'New'],
        ['contacted', 'נוצר קשר', 'Contacted'],
        ['quoted', 'נשלחה הצעה', 'Quoted'],
        ['booked', 'הוזמן', 'Booked'],
        ['closed', 'סגורה', 'Closed']
    ];
    ADM.QUOTE_STATUS = [
        ['draft', 'טיוטה', 'Draft'],
        ['sent', 'נשלחה', 'Sent'],
        ['viewed', 'נצפתה', 'Viewed'],
        ['accepted', 'אושרה', 'Accepted'],
        ['rejected', 'נדחתה', 'Declined'],
        ['expired', 'פג תוקף', 'Expired']
    ];
    ADM.ROLES = [
        ['admin', 'מנהל/ת', 'Admin'],
        ['agent', 'נציג/ה', 'Agent'],
        ['customer', 'לקוח/ה', 'Customer']
    ];
    ADM.REQ_FIELDS = [
        ['full_name', 'שם מלא', 'Full name'],
        ['phone', 'טלפון', 'Phone'],
        ['email', 'אימייל', 'Email'],
        ['ages', 'גילאי הנוסעים', 'Travellers\u2019 ages'],
        ['passport_valid', 'דרכון בתוקף', 'Valid passport'],
        ['destination', 'יעד', 'Destination'],
        ['travel_dates', 'תאריכים', 'Dates'],
        ['date_flexibility', 'גמישות בתאריכים', 'Date flexibility'],
        ['service_type', 'סוג שירות', 'Service'],
        ['budget', 'תקציב', 'Budget'],
        ['support_level', 'רמת ליווי', 'Support level'],
        ['flight_pref', 'העדפת טיסה', 'Flight preference'],
        ['airline_pref', 'חברת תעופה', 'Airline'],
        ['luggage_type', 'מטען', 'Luggage'],
        ['cancel_policy', 'ביטול טיסה', 'Flight cancellation'],
        ['hotel_level', 'רמת מלון', 'Hotel level'],
        ['bed_type', 'סוג מיטות', 'Beds'],
        ['meals', 'ארוחות', 'Meals'],
        ['hotel_cancel', 'ביטול מלון', 'Hotel cancellation'],
        ['shabbat_kosher', 'כשרות / שבת', 'Kosher / Shabbat'],
        ['special_notes', 'הערות הלקוח', 'Customer notes']
    ];
    ADM.label = (list, key) => {
        const row = list.find(r => r[0] === key);
        return row ? t(row[1], row[2]) : (key || '');
    };
    ADM.statusBadge = (list, key) => html`<span class="badge st-${key}">${ADM.label(list, key)}</span>`;
    ADM.statusSelect = (list, value, attrs) => html`<select class="status-select st-${value}" ${ADM.raw(attrs || '')} aria-label="${t('סטטוס', 'Status')}">${
        list.map(r => html`<option value="${r[0]}"${r[0] === value ? ADM.raw(' selected') : ''}>${t(r[1], r[2])}</option>`)
    }</select>`;
    ADM.roleBadge = role => html`<span class="role role-${role || 'customer'}">${ADM.label(ADM.ROLES, role || 'customer')}</span>`;

    /* ---------- Permissions ---------- */
    ADM.isAdmin = () => ADM.state.role === 'admin';
    ADM.isStaff = () => ADM.state.role === 'admin' || ADM.state.role === 'agent';

    /* ---------- Supabase helpers ---------- */
    // Runs a query builder / rpc; resolves {data, error, count} and never throws.
    ADM.q = async builder => {
        try {
            const r = await builder;
            return r || { data: null, error: { message: 'No response' } };
        } catch (e) {
            return { data: null, error: e };
        }
    };
    // Same, but shows a toast on error and returns null.
    ADM.run = async (builder, okMsg) => {
        const r = await ADM.q(builder);
        if (r.error) {
            TBP.toast(TBP.errMsg(r.error), 'error');
            return null;
        }
        if (okMsg) TBP.toast(okMsg, 'success');
        return r;
    };

    /* ---------- Small UI helpers ---------- */
    ADM.loadingTpl = (rows = 4) => html`<div class="panel" aria-busy="true" aria-label="${t('טוען…', 'Loading…')}">${
        Array.from({ length: rows }, (_, i) => html`<div class="skel skel-line" style="width:${90 - i * 12}%"></div>`)
    }</div>`;
    ADM.errorTpl = (error, retryAct) => html`<div class="err-box" role="alert"><strong>${t('לא הצלחנו לטעון את הנתונים.', 'Could not load the data.')}</strong>
        <div class="small">${TBP.errMsg(error)}</div>
        ${retryAct ? html`<button type="button" class="btn btn-outline btn-sm" style="margin-top:10px" data-act="${retryAct}">${t('נסו שוב', 'Try again')}</button>` : ''}</div>`;
    ADM.emptyTpl = (icon, title, text, action) => html`<div class="empty-state"><div class="empty-icon" aria-hidden="true">${icon}</div><h3>${title}</h3>${text ? html`<p>${text}</p>` : ''}${action || ''}</div>`;

    ADM.copy = async (text, msg) => {
        let ok = false;
        try {
            await navigator.clipboard.writeText(text);
            ok = true;
        } catch (e) {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
            document.body.appendChild(ta);
            ta.select();
            try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
            ta.remove();
        }
        TBP.toast(ok ? (msg || t('הועתק', 'Copied')) : t('ההעתקה נכשלה — סמנו והעתיקו ידנית', 'Copy failed — please copy manually'), ok ? 'success' : 'error');
        return ok;
    };

    // CSV with BOM (Excel opens Hebrew correctly) and formula-injection guard.
    ADM.csv = (filename, headers, rows) => {
        const cell = v => {
            let s = v == null ? '' : String(v);
            if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
            return '"' + s.replace(/"/g, '""') + '"';
        };
        const lines = [headers.map(cell).join(',')].concat(rows.map(r => r.map(cell).join(',')));
        const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        TBP.toast(t('הקובץ ירד למחשב', 'File downloaded'), 'success');
    };

    ADM.pager = (total, page, per, act) => {
        if (total <= per) return total ? html`<div class="pager"><span>${t('סה״כ', 'Total')} ${ADM.n(total)}</span></div>` : '';
        const pages = Math.ceil(total / per);
        const from = (page - 1) * per + 1;
        const to = Math.min(total, page * per);
        return html`<nav class="pager" aria-label="${t('דפדוף', 'Pagination')}">
            <span>${t('מציג', 'Showing')} ${ADM.n(from)}–${ADM.n(to)} ${t('מתוך', 'of')} ${ADM.n(total)}</span>
            <span class="pg-btns">
                <button type="button" class="btn btn-outline btn-sm" data-act="${act}" data-page="${page - 1}" ${page <= 1 ? ADM.raw('disabled') : ''}>${t('→ הקודם', '← Previous')}</button>
                <button type="button" class="btn btn-outline btn-sm" data-act="${act}" data-page="${page + 1}" ${page >= pages ? ADM.raw('disabled') : ''}>${t('הבא ←', 'Next →')}</button>
            </span></nav>`;
    };

    // WhatsApp link to a customer (any Israeli/international format).
    ADM.waTo = (phone, text) => {
        const d = TBP.waPhone(phone);
        return d ? 'https://wa.me/' + d + (text ? '?text=' + encodeURIComponent(text) : '') : '';
    };
    ADM.mailTo = (email, subject, body) => {
        if (!email) return '';
        const q = [];
        if (subject) q.push('subject=' + encodeURIComponent(subject));
        if (body) q.push('body=' + encodeURIComponent(body));
        return 'mailto:' + encodeURIComponent(email).replace(/%40/g, '@') + (q.length ? '?' + q.join('&') : '');
    };
    ADM.siteUrl = path => {
        const base = (TBP.config.SITE_URL || (location.origin + location.pathname.replace(/[^/]*$/, ''))).replace(/\/?$/, '/');
        return base + (path || '');
    };
    ADM.localUrl = path => new URL(path, location.href).href;

    ADM.firstName = full => String(full || '').trim().split(/\s+/)[0] || '';

    // Debounced search input → callback
    ADM.onSearch = (input, fn) => input.addEventListener('input', TBP.debounce(() => fn(input.value.trim().toLowerCase()), 200));
    ADM.matches = (q, ...fields) => !q || fields.some(f => String(f == null ? '' : f).toLowerCase().includes(q));

    /* ---------- Drawer (side panel for details / editors) ---------- */
    let drawerState = null;
    ADM.drawer = {
        open(opts) {
            ADM.drawer.close(true);
            const prevFocus = document.activeElement;
            const scrim = document.createElement('div');
            scrim.className = 'drawer-scrim';
            const el = document.createElement('aside');
            el.className = 'drawer' + (opts.wide ? ' wide' : '');
            el.setAttribute('role', 'dialog');
            el.setAttribute('aria-modal', 'true');
            el.setAttribute('aria-labelledby', 'drawerTitle');
            el.dir = document.documentElement.dir;
            ADM.set(el, html`<div class="drawer-h"><div style="min-width:0"><h2 id="drawerTitle" tabindex="-1">${opts.title}</h2>${opts.sub ? html`<div class="sub">${opts.sub}</div>` : ''}</div>
                <button type="button" class="icon-btn" data-drawer-close aria-label="${t('סגירה', 'Close')}">✕</button></div>
                <div class="drawer-b">${opts.body || ''}</div>${opts.foot ? html`<div class="drawer-f">${opts.foot}</div>` : ''}`);
            document.body.appendChild(scrim);
            document.body.appendChild(el);
            document.body.style.overflow = 'hidden';
            const onKey = e => {
                if (e.key === 'Escape') {
                    if (document.querySelector('.tbp-modal-overlay')) return;
                    e.preventDefault();
                    ADM.drawer.close();
                } else if (e.key === 'Tab') {
                    const f = Array.from(el.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
                        .filter(x => x.offsetParent !== null);
                    if (!f.length) return;
                    const first = f[0], last = f[f.length - 1];
                    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
                }
            };
            document.addEventListener('keydown', onKey, true);
            scrim.addEventListener('click', () => ADM.drawer.close());
            el.addEventListener('click', e => { if (e.target.closest('[data-drawer-close]')) ADM.drawer.close(); });
            drawerState = { el, scrim, onKey, prevFocus, opts };
            setTimeout(() => {
                const auto = el.querySelector('[autofocus]');
                (auto || el.querySelector('#drawerTitle')).focus();
            }, 30);
            if (opts.onOpen) opts.onOpen(el);
            return el;
        },
        async close(force) {
            if (!drawerState) return true;
            const st = drawerState;
            if (!force && st.opts.isDirty && st.opts.isDirty()) {
                const ok = await TBP.confirm({
                    title: t('לסגור בלי לשמור?', 'Close without saving?'),
                    message: t('השינויים שלא נשמרו יאבדו.', 'Unsaved changes will be lost.'),
                    confirmText: t('סגירה', 'Close'), cancelText: t('המשך עריכה', 'Keep editing'), danger: true
                });
                if (!ok) return false;
            }
            if (drawerState !== st) return true;
            document.removeEventListener('keydown', st.onKey, true);
            st.el.remove();
            st.scrim.remove();
            document.body.style.overflow = '';
            drawerState = null;
            // A drawer opened from a deep link (#requests/<id>) goes back to the list URL.
            if (st.opts.key && location.hash === '#' + st.opts.key) history.replaceState(null, '', '#' + st.opts.key.split('/')[0]);
            if (st.opts.onClose) st.opts.onClose();
            if (!force && st.prevFocus && document.contains(st.prevFocus)) { try { st.prevFocus.focus(); } catch (e) { /* ignore */ } }
            return true;
        },
        get el() { return drawerState ? drawerState.el : null; },
        get key() { return drawerState ? (drawerState.opts.key || '') : ''; },
        isOpen(key) { return !!drawerState && (!key || drawerState.opts.key === key); }
    };

    /* ---------- Sections + router ---------- */
    ADM.section = (name, def) => {
        def.name = name;
        ADM.sections[name] = def;
        if (ADM.order.indexOf(name) < 0) ADM.order.push(name);
    };
    ADM.go = (name, param) => {
        const h = '#' + name + (param ? '/' + param : '');
        if (location.hash === h) route(); else location.hash = h;
    };
    // Rewrites the hash without navigating (e.g. after closing a drawer)
    ADM.setHashQuiet = (name, param) => {
        const h = '#' + name + (param ? '/' + param : '');
        if (location.hash !== h) history.replaceState(null, '', h);
    };

    function parseHash() {
        const m = (location.hash || '').replace(/^#/, '').split('/');
        const name = ADM.sections[m[0]] ? m[0] : 'overview';
        return { name, param: ADM.sections[m[0]] ? decodeURIComponent(m.slice(1).join('/')) : '' };
    }

    let userNavigated = false;
    async function route() {
        if (!ADM.state.ready) return;
        const { name, param } = parseHash();
        const sec = ADM.sections[name];
        const changed = ADM.state.current !== name;
        if (ADM.drawer.isOpen()) {
            const k = ADM.drawer.key;
            if (changed || (k.indexOf(name + '/') === 0 && k !== name + '/' + param)) {
                // Navigating away (back button, link inside the drawer): ask first if there are unsaved changes.
                const closed = await ADM.drawer.close();
                if (!closed) { history.replaceState(null, '', ADM.state.lastHash || '#' + (ADM.state.current || 'overview')); return; }
            } else if (k === name + '/' + param) {
                return; // that drawer is already open
            }
        }
        ADM.state.lastHash = location.hash;
        ADM.state.current = name;
        ADM.state.param = param;
        TBP.$$('.adm-section').forEach(s => { s.hidden = s.getAttribute('data-section') !== name; });
        TBP.$$('[data-nav]').forEach(a => {
            if (a.getAttribute('data-nav') === name) a.setAttribute('aria-current', 'page');
            else a.removeAttribute('aria-current');
        });
        const root = document.querySelector('.adm-section[data-section="' + name + '"]');
        if (!sec._inited) {
            sec._inited = true;
            try { sec.init(root); } catch (e) { console.error(e); ADM.set(root, ADM.errorTpl(e)); }
        }
        updateTitle();
        TBP.$('#pageSub').textContent = sec.sub ? sec.sub() : '';
        try { sec.show(param, changed); } catch (e) { console.error(e); }
        closeNav();
        if (changed && userNavigated) {
            window.scrollTo(0, 0);
            TBP.$('#pageTitle').focus({ preventScroll: true });
        }
        userNavigated = true;
    }
    function updateTitle() {
        const sec = ADM.sections[ADM.state.current];
        if (!sec) return;
        const title = sec.title();
        TBP.$('#pageTitle').textContent = title;
        const n = ADM.state.newCount || 0;
        document.title = (n ? '(' + n + ') ' : '') + title + ' · ' + t('ניהול', 'Admin') + ' | Travel By Petal';
    }
    ADM.updateTitle = updateTitle;

    // Badge on a nav item (e.g. new requests)
    ADM.setNavCount = (name, n) => {
        const el = document.querySelector('[data-nav="' + name + '"] .adm-count');
        if (!el) return;
        el.hidden = !n;
        el.textContent = n > 99 ? '99+' : String(n || '');
        el.setAttribute('aria-label', n + ' ' + t('חדשות', 'new'));
    };

    /* ---------- Mobile navigation ---------- */
    function openNav() {
        TBP.$('#app').classList.add('nav-open');
        TBP.$('#menuBtn').setAttribute('aria-expanded', 'true');
        const cur = TBP.$('.adm-nav a[aria-current="page"]') || TBP.$('.adm-nav a');
        if (cur) cur.focus();
    }
    function closeNav() {
        const app = TBP.$('#app');
        if (!app || !app.classList.contains('nav-open')) return;
        app.classList.remove('nav-open');
        TBP.$('#menuBtn').setAttribute('aria-expanded', 'false');
    }

    /* ---------- New-request polling ---------- */
    let pollTimer = null;
    ADM.pollNew = async () => {
        if (!ADM.state.ready) return;
        const r = await ADM.q(sb.from('trip_requests').select('id', { count: 'exact', head: true }).eq('status', 'new'));
        if (r.error || typeof r.count !== 'number') return;
        const prev = ADM.state.newCount;
        ADM.state.newCount = r.count;
        ADM.setNavCount('requests', r.count);
        updateTitle();
        if (typeof prev === 'number' && r.count > prev) {
            const diff = r.count - prev;
            TBP.toast(diff === 1 ? t('התקבלה בקשת טיול חדשה ✈️', 'A new trip request arrived ✈️')
                : t('התקבלו ' + diff + ' בקשות טיול חדשות ✈️', diff + ' new trip requests arrived ✈️'), 'success', {
                action: { label: t('לצפייה', 'View'), onClick: () => { ADM.data.requestsStale = true; ADM.go('requests'); } },
                duration: 9000
            });
            ADM.data.requestsStale = true;
            if (ADM.state.current === 'requests' && ADM.sections.requests.refresh) ADM.sections.requests.refresh(true);
        }
    };
    function startPolling() {
        clearInterval(pollTimer);
        ADM.pollNew();
        pollTimer = setInterval(ADM.pollNew, 60000);
    }
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && ADM.state.ready) ADM.pollNew();
    });

    /* ---------- Gate screens ---------- */
    const LOGO = '<svg viewBox="0 0 200 55" aria-hidden="true"><g transform="translate(155,8) rotate(-30)"><path d="M0,8 L20,0 L18,6 L26,4 L18,8 L18,12 L26,10 L18,14 L20,20 L0,12 L4,10 L0,8Z" fill="#c9a84c"/></g><path d="M25,48 Q60,32 100,40 Q140,48 165,20" fill="none" stroke="#c9a84c" stroke-width="2" stroke-dasharray="3,4" stroke-linecap="round"/><text x="10" y="36" font-family="\'Dancing Script\', cursive" font-size="28" font-weight="700" fill="#5ba4c9">Travel</text><text x="85" y="36" font-family="\'Dancing Script\', cursive" font-size="20" fill="#5ba4c9">by</text><text x="110" y="36" font-family="\'Dancing Script\', cursive" font-size="30" font-weight="700" fill="#5ba4c9">Petal</text></svg>';
    ADM.LOGO = LOGO;

    function gate(tpl, wide) {
        TBP.$('#app').hidden = true;
        const g = TBP.$('#gate');
        g.hidden = false;
        const card = TBP.$('#gateCard');
        card.className = 'adm-gate' + (wide ? ' wide' : '');
        ADM.set(card, html`<div class="adm-gate-logo">${ADM.raw(LOGO)}</div>${tpl}`);
        const h = card.querySelector('h1');
        if (h) {
            h.setAttribute('tabindex', '-1');
            setTimeout(() => { if (!card.contains(document.activeElement)) h.focus(); }, 60);
        }
        return card;
    }

    function projectRef() {
        const m = String(TBP.config.SUPABASE_URL || '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co/i);
        return m ? m[1] : '';
    }
    ADM.supabaseLink = path => {
        const ref = projectRef();
        return ref ? 'https://supabase.com/dashboard/project/' + ref + '/' + (path || '') : 'https://supabase.com/dashboard';
    };

    function showLoading(msg) {
        gate(html`<div class="loading-block" role="status"><span class="spinner" aria-hidden="true"></span><span>${msg || t('טוען את פאנל הניהול…', 'Loading the admin panel…')}</span></div>`);
    }

    function showFatal(msg) {
        gate(html`<div class="big-ico" aria-hidden="true">⚠️</div><h1>${t('לא ניתן לטעון את פאנל הניהול', 'The admin panel cannot load')}</h1>
            <p class="lead">${msg}</p><div class="gate-actions"><button type="button" class="btn btn-primary" data-gate="reload">${t('טעינה מחדש', 'Reload')}</button></div>`);
    }

    function showLogin(notice, noticeType) {
        const card = gate(html`<h1>${t('פאנל ניהול', 'Admin panel')}</h1>
            <p class="lead">${t('כניסה לצוות Travel By Petal', 'Sign in for the Travel By Petal team')}</p>
            <div id="gateNotice" class="notice ${noticeType || ''}" role="alert" ${notice ? '' : ADM.raw('hidden')}>${notice || ''}</div>
            <form id="loginForm" novalidate>
                <div class="field"><label for="lgEmail">${t('אימייל', 'Email')}</label>
                    <input id="lgEmail" type="email" autocomplete="username" dir="ltr" required></div>
                <div class="field"><label for="lgPass">${t('סיסמה', 'Password')}</label>
                    <div class="password-wrap"><input id="lgPass" type="password" autocomplete="current-password" dir="ltr" required>
                    <button type="button" class="pw-toggle" data-gate="pw" aria-label="${t('הצגת הסיסמה', 'Show password')}">${t('הצג', 'Show')}</button></div></div>
                <p id="loginMsg" class="form-msg error" role="alert"></p>
                <button type="submit" class="btn btn-primary btn-block" id="loginBtn">${t('כניסה', 'Sign in')}</button>
            </form>
            <div class="gate-foot"><button type="button" class="link-btn" data-gate="forgot">${t('שכחתי סיסמה', 'Forgot password?')}</button>
            · <a href="index.html">${t('חזרה לאתר', 'Back to the site')}</a></div>`);
        const form = card.querySelector('#loginForm');
        form.addEventListener('submit', async e => {
            e.preventDefault();
            const email = card.querySelector('#lgEmail').value.trim();
            const pass = card.querySelector('#lgPass').value;
            const msg = card.querySelector('#loginMsg');
            msg.textContent = '';
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = t('נא להזין אימייל תקין', 'Please enter a valid email'); card.querySelector('#lgEmail').focus(); return; }
            if (!pass) { msg.textContent = t('נא להזין סיסמה', 'Please enter your password'); card.querySelector('#lgPass').focus(); return; }
            const btn = card.querySelector('#loginBtn');
            btn.disabled = true;
            btn.textContent = t('מתחבר…', 'Signing in…');
            const r = await ADM.q(sb.auth.signInWithPassword({ email, password: pass }));
            if (r.error) {
                btn.disabled = false;
                btn.textContent = t('כניסה', 'Sign in');
                msg.textContent = TBP.errMsg(r.error);
                return;
            }
            enter(r.data.user);
        });
        setTimeout(() => card.querySelector('#lgEmail').focus(), 30);
    }

    function showForgot() {
        const card = gate(html`<h1>${t('איפוס סיסמה', 'Reset password')}</h1>
            <p class="lead">${t('נשלח לכם קישור לבחירת סיסמה חדשה.', 'We will email you a link to choose a new password.')}</p>
            <form id="forgotForm" novalidate>
                <div class="field"><label for="fgEmail">${t('אימייל', 'Email')}</label><input id="fgEmail" type="email" dir="ltr" autocomplete="username" required></div>
                <p id="fgMsg" class="form-msg" role="alert"></p>
                <button type="submit" class="btn btn-primary btn-block" id="fgBtn">${t('שליחת קישור', 'Send link')}</button>
            </form>
            <div class="gate-foot"><button type="button" class="link-btn" data-gate="login">${t('חזרה לכניסה', 'Back to sign in')}</button></div>`);
        card.querySelector('#forgotForm').addEventListener('submit', async e => {
            e.preventDefault();
            const email = card.querySelector('#fgEmail').value.trim();
            const msg = card.querySelector('#fgMsg');
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.className = 'form-msg error'; msg.textContent = t('נא להזין אימייל תקין', 'Please enter a valid email'); return; }
            const btn = card.querySelector('#fgBtn');
            btn.disabled = true;
            const r = await ADM.q(sb.auth.resetPasswordForEmail(email, { redirectTo: ADM.localUrl('dashboard.html') }));
            btn.disabled = false;
            if (r.error) { msg.className = 'form-msg error'; msg.textContent = TBP.errMsg(r.error); return; }
            msg.className = 'form-msg success';
            msg.textContent = t('אם קיים חשבון עם האימייל הזה, נשלח אליו קישור. בדקו גם בספאם.', 'If an account exists for this email, a link is on its way. Check spam too.');
        });
        setTimeout(() => card.querySelector('#fgEmail').focus(), 30);
    }

    async function showNoAccess(user) {
        const ex = await ADM.q(sb.rpc('admin_exists'));
        const noAdminYet = !ex.error && ex.data === false;
        const sqlCmd = "UPDATE public.user_profiles SET role = 'admin'\n WHERE id = (SELECT id FROM auth.users WHERE lower(email) = lower('" +
            String(user.email || '').replace(/'/g, "''") + "'));";
        const card = gate(html`<div class="big-ico" aria-hidden="true">🔒</div>
            <h1>${t('אין הרשאת גישה', 'No access')}</h1>
            <p class="lead">${t('החשבון', 'The account')} <strong class="ltr">${user.email}</strong> ${t('אינו מוגדר כחלק מהצוות.', 'is not part of the team.')}</p>
            ${noAdminYet ? html`<div class="notice warning"><strong>${t('עדיין לא הוגדר מנהל לאתר.', 'No administrator has been set up yet.')}</strong><br>
                ${t('כדי להפוך את החשבון הזה למנהל, פתחו את ה-SQL Editor ב-Supabase, הדביקו את הפקודה והריצו (Run):', 'To make this account the administrator, open the Supabase SQL Editor, paste this command and click Run:')}</div>
                <div class="code-box"><pre id="bootstrapSql">${sqlCmd}</pre><button type="button" class="copy-btn" data-gate="copy-sql">${t('העתקה', 'Copy')}</button></div>
                <p class="small muted">${t('אחרי ההרצה לחצו "בדיקה חוזרת".', 'After running it, click "Check again".')}</p>`
                : html`<p class="muted" style="text-align:center">${t('אם אתם חלק מהצוות, בקשו ממנהל האתר להגדיר לכם הרשאה בעמוד "משתמשים".', 'If you are on the team, ask the site administrator to grant you access on the Users page.')}</p>`}
            <div class="gate-actions">
                ${noAdminYet ? html`<a class="btn btn-outline" href="${ADM.supabaseLink('sql/new')}" target="_blank" rel="noopener noreferrer">${t('פתיחת SQL Editor', 'Open SQL Editor')}</a>
                    <button type="button" class="btn btn-primary" data-gate="recheck">${t('בדיקה חוזרת', 'Check again')}</button>` : html`<button type="button" class="btn btn-outline" data-gate="recheck">${t('קיבלתי הרשאה — בדיקה חוזרת', 'I was given access — check again')}</button>
                    <a class="btn btn-ghost" href="dashboard.html">${t('לאזור האישי', 'My account')}</a>`}
                <button type="button" class="btn btn-ghost" data-gate="logout">${t('התנתקות', 'Sign out')}</button>
            </div>`, noAdminYet);
        card.dataset.sql = sqlCmd;
    }

    function showSetup(user) {
        const sqlLink = ADM.supabaseLink('sql/new');
        gate(html`<div class="big-ico" aria-hidden="true">🛠️</div>
            <h1>${t('נדרש עדכון למסד הנתונים', 'Database update required')}</h1>
            <p class="lead">${t('פאנל הניהול החדש צריך את עדכון האבטחה (phase3). זה חד-פעמי ולוקח דקה:', 'The new admin panel needs the security update (phase3). It is a one-time, one-minute step:')}</p>
            <ol class="adm-steps">
                <li>${t('פתחו את Supabase ← SQL Editor ← New query.', 'Open Supabase → SQL Editor → New query.')}</li>
                <li>${t('העתיקו את כל התוכן של הקובץ', 'Copy the whole content of')} <code>supabase/phase3_security_upgrade.sql</code> ${t('מהמאגר והדביקו.', 'from the repository and paste it.')}</li>
                <li>${t('לחצו Run, ואחר כך "בדיקה חוזרת" כאן.', 'Click Run, then "Check again" here.')}</li>
            </ol>
            <p class="small muted">${t('מחוברים בתור', 'Signed in as')} <span class="ltr">${user.email}</span></p>
            <div class="gate-actions">
                <a class="btn btn-outline" href="${sqlLink}" target="_blank" rel="noopener noreferrer">${t('פתיחת SQL Editor', 'Open SQL Editor')}</a>
                <button type="button" class="btn btn-primary" data-gate="recheck">${t('בדיקה חוזרת', 'Check again')}</button>
                <button type="button" class="btn btn-ghost" data-gate="logout">${t('התנתקות', 'Sign out')}</button>
            </div>`, true);
    }

    /* ---------- Enter the app ---------- */
    let entering = false;
    async function enter(user) {
        if (entering) return;
        entering = true;
        try {
            showLoading(t('בודק הרשאות…', 'Checking permissions…'));
            const r = await ADM.q(sb.rpc('get_my_role'));
            if (r.error) {
                if (TBP.isMissingFeature(r.error)) return showSetup(user);
                if (/jwt|token|session/i.test(r.error.message || '')) {
                    await ADM.q(sb.auth.signOut());
                    return showLogin(t('פג תוקף ההתחברות — היכנסו שוב.', 'Your session expired — please sign in again.'), 'warning');
                }
                return showFatal(TBP.errMsg(r.error));
            }
            const role = r.data;
            if (role !== 'admin' && role !== 'agent') return showNoAccess(user);
            ADM.state.user = user;
            ADM.state.role = role;
            const p = await ADM.q(sb.from('user_profiles').select('full_name, phone').eq('id', user.id).maybeSingle());
            ADM.state.profile = (p && p.data) || {};
            // Staff visits are not counted in the statistics (unless explicitly enabled in Settings).
            if (TBP.ls.get('tbp_no_track') == null) TBP.ls.set('tbp_no_track', '1');
            startApp();
        } finally {
            entering = false;
        }
    }

    function startApp() {
        const u = ADM.state.user;
        const name = TBP.displayName(u, ADM.state.profile);
        TBP.$('#meName').textContent = name;
        TBP.$('#meAv').textContent = ADM.initials(name);
        ADM.set(TBP.$('#meRole'), ADM.roleBadge(ADM.state.role));
        TBP.$('#meChip').title = u.email || '';
        TBP.$('#gate').hidden = true;
        TBP.$('#app').hidden = false;
        // Agents don't see admin-only parts.
        TBP.$$('[data-admin-only]').forEach(el => { el.hidden = !ADM.isAdmin(); });
        ADM.state.ready = true;
        userNavigated = false;
        route();
        startPolling();
    }

    ADM.signOut = async scope => {
        if (!(await ADM.drawer.close())) return;
        ADM.state.ready = false;
        clearInterval(pollTimer);
        await ADM.q(sb.auth.signOut(scope === 'global' ? { scope: 'global' } : undefined));
        Object.keys(ADM.sections).forEach(k => { ADM.sections[k]._inited = false; });
        TBP.$$('.adm-section').forEach(s => { s.innerHTML = ''; });
        ADM.data = {};
        ADM.state.current = null;
        showLogin(t('התנתקתם בהצלחה.', 'You have signed out.'), 'success');
    };

    ADM.refreshCurrent = () => {
        const sec = ADM.sections[ADM.state.current];
        if (sec && sec.refresh) sec.refresh(true);
        ADM.pollNew();
    };

    /* ---------- Boot ---------- */
    function bindStatic() {
        document.addEventListener('click', async e => {
            const g = e.target.closest('[data-gate]');
            if (!g) return;
            const act = g.getAttribute('data-gate');
            if (act === 'reload') location.reload();
            else if (act === 'forgot') showForgot();
            else if (act === 'login') showLogin();
            else if (act === 'logout') { await ADM.q(sb.auth.signOut()); showLogin(); }
            else if (act === 'recheck') { const u = await TBP.getUser(); if (u) enter(u); else showLogin(); }
            else if (act === 'copy-sql') ADM.copy(TBP.$('#gateCard').dataset.sql || '', t('הפקודה הועתקה', 'Command copied'));
            else if (act === 'pw') {
                const inp = TBP.$('#lgPass');
                const show = inp.type === 'password';
                inp.type = show ? 'text' : 'password';
                g.textContent = show ? t('הסתר', 'Hide') : t('הצג', 'Show');
                g.setAttribute('aria-label', show ? t('הסתרת הסיסמה', 'Hide password') : t('הצגת הסיסמה', 'Show password'));
            }
        });
        TBP.$('#menuBtn').addEventListener('click', () => {
            if (TBP.$('#app').classList.contains('nav-open')) closeNav(); else openNav();
        });
        TBP.$('#scrim').addEventListener('click', closeNav);
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && TBP.$('#app').classList.contains('nav-open')) { closeNav(); TBP.$('#menuBtn').focus(); }
        });
        TBP.$('#refreshBtn').addEventListener('click', () => {
            const b = TBP.$('#refreshBtn');
            b.classList.add('spin');
            setTimeout(() => b.classList.remove('spin'), 700);
            ADM.refreshCurrent();
        });
        TBP.$('#logoutBtn').addEventListener('click', () => ADM.signOut());
        window.addEventListener('hashchange', route);
        // Ask before leaving with an unsaved editor open
        window.addEventListener('beforeunload', e => {
            const st = drawerState;
            if (st && st.opts.isDirty && st.opts.isDirty()) { e.preventDefault(); e.returnValue = ''; }
        });
    }

    async function boot() {
        if (!sb) {
            showFatal(t('החיבור למסד הנתונים לא נטען. בדקו את החיבור לאינטרנט, או שחוסם פרסומות חוסם את cdn.jsdelivr.net.', 'The database library did not load. Check your connection, or whether an ad blocker blocks cdn.jsdelivr.net.'));
            return;
        }
        bindStatic();
        sb.auth.onAuthStateChange((event, session) => {
            // Never await Supabase inside this callback (auth lock) — defer.
            setTimeout(() => {
                if (event === 'SIGNED_OUT' && ADM.state.ready) {
                    ADM.state.ready = false;
                    clearInterval(pollTimer);
                    ADM.drawer.close(true);
                    showLogin(t('ההתחברות הסתיימה — היכנסו שוב.', 'You were signed out — please sign in again.'), 'warning');
                } else if (event === 'TOKEN_REFRESHED' && session) {
                    ADM.state.user = session.user;
                }
            }, 0);
        });
        const u = await TBP.getUser();
        if (u) enter(u); else showLogin();
    }

    if (document.readyState === 'complete') setTimeout(boot, 0);
    else document.addEventListener('DOMContentLoaded', boot);
})();
