/* ============================================
   Travel By Petal — shared helpers (every page)
   Exposes ONE global object: window.TBP
   Requires js/config.js (and supabase-js, when available).
   ============================================ */
(function () {
    'use strict';

    var CFG = window.TBP_CONFIG || {};
    var TBP = window.TBP = window.TBP || {};
    var noop = function () {};
    TBP.config = CFG;

    /* ---------- Storage that never throws (private mode, blocked cookies) ---------- */
    function makeStore(name) {
        var s = null;
        try {
            s = window[name];
            s.setItem('__tbp', '1');
            s.removeItem('__tbp');
        } catch (e) { s = null; }
        return {
            get: function (k) { try { return s ? s.getItem(k) : null; } catch (e) { return null; } },
            set: function (k, v) { try { if (s) s.setItem(k, String(v)); } catch (e) { /* quota */ } },
            remove: function (k) { try { if (s) s.removeItem(k); } catch (e) { /* ignore */ } }
        };
    }
    TBP.ls = makeStore('localStorage');
    TBP.ss = makeStore('sessionStorage');

    /* ---------- Language ---------- */
    TBP.lang = function () {
        var v = TBP.ss.get('lang') || TBP.ls.get('lang');
        return v === 'en' ? 'en' : 'he';
    };
    TBP.setLang = function (lang) {
        var v = lang === 'en' ? 'en' : 'he';
        TBP.ss.set('lang', v);
        TBP.ls.set('lang', v);
    };
    TBP.t = function (he, en) { return TBP.lang() === 'en' ? en : he; };

    /* ---------- Escaping / safe URLs ---------- */
    var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
    TBP.esc = function (v) {
        return v == null ? '' : String(v).replace(/[&<>"'`]/g, function (c) { return ESC[c]; });
    };

    // Allows http(s), mailto:, tel: and relative links. Blocks javascript:, data:, vbscript: …
    TBP.safeUrl = function (url, fallback) {
        var fb = fallback == null ? '#' : fallback;
        var u = String(url == null ? '' : url).trim();
        if (!u) return fb;
        var probe = u.replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
        if (/^(https?:)?\/\//i.test(probe) || /^(mailto|tel):/i.test(probe)) return u;
        if (/^[a-z][a-z0-9+.\-]*:/i.test(probe)) return fb;
        return u;
    };
    TBP.isExternal = function (url) { return /^(https?:)?\/\//i.test(String(url || '')); };

    // Value for a CSS background-image (quotes / parens can't break out).
    TBP.cssUrl = function (url) {
        var u = TBP.safeUrl(url, '');
        if (!u || /^(mailto|tel):/i.test(u)) return 'none';
        return 'url("' + u.replace(/["'()\\\s]/g, function (c) {
            return '%' + ('0' + c.charCodeAt(0).toString(16)).slice(-2);
        }) + '")';
    };
    // Admin-entered gradient, accepted only if it looks like a plain CSS gradient.
    TBP.safeGradient = function (g) {
        var s = String(g || '').trim();
        return /^(linear|radial)-gradient\([#\w\s,.%()\-]*\)$/i.test(s) && s.length < 300 ? s : '';
    };

    /* ---------- Formatting ---------- */
    TBP.fmtDate = function (value, withTime) {
        if (!value) return '';
        // "YYYY-MM-DD" is a calendar day, not a UTC instant: build it in local time so it never shifts by a day
        var day = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
        var d = day ? new Date(+day[1], +day[2] - 1, +day[3]) : new Date(value);
        if (isNaN(d)) return String(value);
        var opts = { day: 'numeric', month: 'short', year: 'numeric' };
        if (withTime) { opts.hour = '2-digit'; opts.minute = '2-digit'; }
        try { return d.toLocaleString(TBP.lang() === 'en' ? 'en-GB' : 'he-IL', opts); } catch (e) { return d.toISOString().slice(0, 10); }
    };
    TBP.timeAgo = function (value) {
        var d = new Date(value);
        if (!value || isNaN(d)) return '';
        var sec = Math.round((Date.now() - d.getTime()) / 1000);
        var he = TBP.lang() !== 'en';
        if (sec < 60) return he ? 'הרגע' : 'just now';
        var min = Math.round(sec / 60);
        if (min < 60) return he ? 'לפני ' + min + ' דק׳' : min + ' min ago';
        var hr = Math.round(min / 60);
        if (hr < 24) return he ? 'לפני ' + hr + ' שע׳' : hr + ' h ago';
        var day = Math.round(hr / 24);
        if (day < 30) return he ? 'לפני ' + day + ' ימים' : day + ' days ago';
        return TBP.fmtDate(value);
    };
    var CUR = { ILS: '₪', USD: '$', EUR: '€', GBP: '£' };
    TBP.money = function (amount, currency) {
        var n = Number(amount) || 0;
        var sym = CUR[currency || 'ILS'] || (currency ? currency + ' ' : '');
        var cents = Math.round(Math.abs(n) * 100) % 100 !== 0; // 7500.5 → "7,500.50", 7500 → "7,500"
        return sym + n.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 });
    };

    /* ---------- WhatsApp ---------- */
    TBP.waNumber = CFG.WHATSAPP_NUMBER || '972545581269';
    TBP.waLink = function (text) {
        return 'https://wa.me/' + TBP.waNumber + (text ? '?text=' + encodeURIComponent(text) : '');
    };
    // Any Israeli / international phone → digits for wa.me (05x-xxx → 9725x…)
    TBP.waPhone = function (phone) {
        var d = String(phone || '').replace(/\D/g, '');
        if (!d) return '';
        if (d.indexOf('00') === 0) d = d.slice(2);
        if (d.charAt(0) === '0') d = '972' + d.slice(1);
        else if (d.length === 9 && d.charAt(0) === '5') d = '972' + d;
        return d;
    };

    /* ---------- Supabase client (one per page) ---------- */
    TBP.sb = null;
    try {
        if (window.supabase && window.supabase.createClient && CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY) {
            TBP.sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
        }
    } catch (e) {
        console.warn('[TBP] Supabase unavailable:', e);
    }

    // True when the database migration (phase3) hasn't been run yet.
    TBP.isMissingFeature = function (error) {
        if (!error) return false;
        var c = error.code || '';
        var m = error.message || '';
        return c === 'PGRST202' || c === 'PGRST205' || c === '42P01' || c === '42883' ||
            /could not find the (function|table)|does not exist|schema cache/i.test(m);
    };

    // Friendly, translated error text for Supabase / network errors.
    TBP.errMsg = function (error) {
        var m = (error && (error.message || error.error_description || error.msg)) || String(error || '');
        var c = (error && error.code) || '';
        var he = TBP.lang() !== 'en';
        var table = [
            [/invalid login credentials/i, 'אימייל או סיסמה שגויים', 'Wrong email or password'],
            [/email not confirmed/i, 'צריך לאשר את כתובת האימייל — בדקו את תיבת הדואר (וגם בספאם)', 'Please confirm your email first — check your inbox (and spam)'],
            [/already registered|already been registered|user already exists/i, 'כבר קיים חשבון עם האימייל הזה — התחברו או אפסו סיסמה', 'An account with this email already exists — sign in or reset your password'],
            [/password should be at least|password.*(short|length)/i, 'הסיסמה חייבת להכיל לפחות 6 תווים', 'Password must be at least 6 characters'],
            [/same.*password|different from the old/i, 'הסיסמה החדשה חייבת להיות שונה מהקודמת', 'The new password must be different from the old one'],
            [/banned/i, 'החשבון חסום. לבירור פנו אלינו בוואטסאפ', 'This account is blocked. Please contact us on WhatsApp'],
            [/itineraries limit/i, 'אפשר לשמור עד 100 מסלולים — מחקו מסלול ישן ונסו שוב', 'You can keep up to 100 itineraries — delete an old one and try again'],
            [/rate limit|too many|security purposes/i, 'יותר מדי ניסיונות — נסו שוב בעוד כמה דקות', 'Too many attempts — please try again in a few minutes'],
            [/failed to fetch|networkerror|load failed|network request failed/i, 'בעיית תקשורת — בדקו את החיבור לאינטרנט ונסו שוב', 'Network problem — check your connection and try again'],
            [/provider is not enabled|unsupported provider/i, 'ההתחברות עם Google עדיין לא הופעלה', 'Google sign-in is not enabled yet'],
            [/expired|invalid.*(token|link|otp)/i, 'הקישור פג תוקף — בקשו קישור חדש', 'The link has expired — please request a new one'],
            [/only administrator|last admin/i, 'אי אפשר להסיר את המנהל האחרון — מנו מנהל נוסף קודם', 'You cannot remove the last administrator — appoint another admin first'],
            [/forbidden|permission denied|not allowed|row-level security/i, 'אין לכם הרשאה לבצע פעולה זו', 'You do not have permission to do this']
        ];
        if (c === '42501') return he ? table[table.length - 1][1] : table[table.length - 1][2];
        if (TBP.isMissingFeature(error)) {
            return he ? 'התכונה עדיין לא הופעלה במסד הנתונים (יש להריץ את קובץ phase3_security_upgrade.sql)'
                : 'This feature is not enabled in the database yet (run phase3_security_upgrade.sql)';
        }
        for (var i = 0; i < table.length; i++) {
            if (table[i][0].test(m)) return he ? table[i][1] : table[i][2];
        }
        return m || (he ? 'אירעה שגיאה, נסו שוב' : 'Something went wrong, please try again');
    };

    /* ---------- Visitor / session ids (first-party analytics only) ---------- */
    function rid(prefix) {
        return prefix + '_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    }
    TBP.sessionId = TBP.ss.get('tbp_sid') || (function () { var v = rid('s'); TBP.ss.set('tbp_sid', v); return v; })();
    TBP.visitorId = TBP.ls.get('tbp_vid') || (function () { var v = rid('v'); TBP.ls.set('tbp_vid', v); return v; })();

    TBP.device = function () {
        var w = window.innerWidth || 1024;
        var touch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
        if (w <= 767) return 'mobile';
        if (touch && w <= 1180) return 'tablet';
        return 'desktop';
    };

    // Staff can exclude their own visits from the statistics (admin panel toggle).
    TBP.noTrack = function () { return TBP.ls.get('tbp_no_track') === '1'; };

    TBP.pagePath = function () {
        return (location.pathname || '/').replace(/index\.html$/, '').slice(0, 500);
    };

    TBP.track = function (type, data) {
        if (!TBP.sb || !type || TBP.noTrack()) return;
        var evData = Object.assign({ lang: TBP.lang(), device: TBP.device() }, data || {});
        var row = {
            event_type: String(type).slice(0, 64),
            event_data: evData,
            page: TBP.pagePath(),
            session_id: TBP.sessionId
        };
        if (!TBP._noVisitorCol) row.visitor_id = TBP.visitorId;
        try {
            TBP.sb.from('analytics_events').insert(row).then(function (res) {
                if (res && res.error && row.visitor_id && /visitor_id/i.test(res.error.message || '')) {
                    // Database not upgraded yet — keep tracking without the new column.
                    TBP._noVisitorCol = true;
                    delete row.visitor_id;
                    row.event_data.visitor_id = TBP.visitorId;
                    TBP.sb.from('analytics_events').insert(row).then(noop, noop);
                }
            }, noop);
        } catch (e) { /* never break the page for analytics */ }
    };

    TBP.trackPageView = function (extra) {
        var d = { title: String(document.title || '').slice(0, 120) };
        try {
            if (document.referrer) {
                var r = new URL(document.referrer);
                if (r.host && r.host !== location.host) d.referrer_host = r.host.replace(/^www\./, '').slice(0, 100);
            }
        } catch (e) { /* ignore */ }
        try {
            var p = new URLSearchParams(location.search);
            ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
                var v = p.get(k);
                if (v) d[k] = v.slice(0, 100);
            });
        } catch (e) { /* ignore */ }
        TBP.track('page_view', Object.assign(d, extra || {}));
    };

    // Every WhatsApp link on every page is counted (no per-link code needed).
    document.addEventListener('click', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a[href*="wa.me/"]') : null;
        if (!a) return;
        var section = a.closest('section, footer, nav, header, .chatbot, .exit-popup, .whatsapp-float, [data-wa-source]');
        var source = a.getAttribute('data-wa-source') ||
            (section ? (section.getAttribute('data-wa-source') || section.id || section.className.split(' ')[0]) : '') || 'page';
        TBP.track('whatsapp_click', { source: String(source).slice(0, 60) });
    }, true);

    /* ---------- Auth helpers ---------- */
    TBP.getUser = function () {
        if (!TBP.sb) return Promise.resolve(null);
        return TBP.sb.auth.getSession().then(function (r) {
            return r && r.data && r.data.session ? r.data.session.user : null;
        }, function () { return null; });
    };

    // 'admin' | 'agent' | 'customer' | null (signed out)
    TBP.getRole = function () {
        return TBP.getUser().then(function (user) {
            if (!user) return null;
            return TBP.sb.rpc('get_my_role').then(function (r) {
                if (!r.error && r.data) return r.data;
                // Before the phase3 upgrade: read the own profile row.
                return TBP.sb.from('user_profiles').select('role').eq('id', user.id).maybeSingle()
                    .then(function (p) { return (p.data && p.data.role) || 'customer'; }, function () { return 'customer'; });
            }, function () { return 'customer'; });
        });
    };

    TBP.displayName = function (user, profile) {
        var n = (profile && profile.full_name) || (user && user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || '';
        if (!n && user && user.email) n = user.email.split('@')[0];
        return String(n).trim();
    };

    /* ---------- UI: styles for toasts + dialogs (injected once) ---------- */
    function injectStyles() {
        if (document.getElementById('tbp-ui-styles')) return;
        var css = '' +
            '.tbp-toasts{position:fixed;z-index:100000;bottom:24px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:10px;align-items:center;width:min(92vw,440px);pointer-events:none}' +
            '.tbp-toast{pointer-events:auto;display:flex;align-items:center;gap:12px;width:100%;background:#1f2d3a;color:#fff;padding:13px 16px;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.25);font:500 .95rem/1.45 Heebo,Inter,system-ui,sans-serif;animation:tbpToastIn .25s ease-out}' +
            '.tbp-toast.success{background:#1c7c54}.tbp-toast.error{background:#b3261e}.tbp-toast.warn{background:#8a5a00}' +
            '.tbp-toast-msg{flex:1}.tbp-toast a,.tbp-toast button.tbp-toast-action{color:#fff;font-weight:700;text-decoration:underline;background:none;border:0;cursor:pointer;font:inherit;padding:0;white-space:nowrap}' +
            '.tbp-toast-x{background:none;border:0;color:#fff;opacity:.75;font-size:1.2rem;cursor:pointer;line-height:1;padding:2px 4px}.tbp-toast-x:hover{opacity:1}' +
            '@keyframes tbpToastIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}' +
            '.tbp-modal-overlay{position:fixed;inset:0;z-index:100001;background:rgba(10,25,40,.55);display:flex;align-items:center;justify-content:center;padding:16px;animation:tbpFade .15s ease-out}' +
            '.tbp-modal{background:#fff;color:#1f2d3a;border-radius:18px;max-width:440px;width:100%;padding:24px;box-shadow:0 24px 64px rgba(0,0,0,.3);font-family:Heebo,Inter,system-ui,sans-serif}' +
            '.tbp-modal h3{margin:0 0 8px;font-size:1.2rem}.tbp-modal p{margin:0 0 16px;color:#4a5a68;line-height:1.55;white-space:pre-line}' +
            '.tbp-modal label{display:block;font-weight:600;margin-bottom:6px;font-size:.92rem}' +
            '.tbp-modal input,.tbp-modal textarea{width:100%;box-sizing:border-box;padding:11px 12px;border:1.5px solid #d5dde5;border-radius:10px;font:inherit;margin-bottom:16px}' +
            '.tbp-modal input:focus,.tbp-modal textarea:focus{outline:none;border-color:#2d8bb8;box-shadow:0 0 0 3px rgba(45,139,184,.15)}' +
            '.tbp-modal-actions{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}' +
            '.tbp-btn{border:0;border-radius:999px;padding:10px 20px;font:600 .95rem Heebo,Inter,system-ui,sans-serif;cursor:pointer}' +
            '.tbp-btn-primary{background:#2d8bb8;color:#fff}.tbp-btn-primary:hover{background:#1d6a93}' +
            '.tbp-btn-danger{background:#b3261e;color:#fff}.tbp-btn-danger:hover{background:#8f1e18}' +
            '.tbp-btn-ghost{background:#eef3f7;color:#1f2d3a}.tbp-btn-ghost:hover{background:#e1e9f0}' +
            '.tbp-btn[disabled]{opacity:.5;cursor:not-allowed}' +
            '@keyframes tbpFade{from{opacity:0}to{opacity:1}}' +
            'body.dark-mode .tbp-modal{background:#1e2a36;color:#e8eef3}body.dark-mode .tbp-modal p{color:#b8c4ce}' +
            '@media (prefers-reduced-motion:reduce){.tbp-toast,.tbp-modal-overlay{animation:none}}';
        var st = document.createElement('style');
        st.id = 'tbp-ui-styles';
        st.textContent = css;
        (document.head || document.documentElement).appendChild(st);
    }

    /* ---------- UI: toast notifications ---------- */
    TBP.toast = function (message, type, opts) {
        opts = opts || {};
        injectStyles();
        var box = document.getElementById('tbpToasts');
        if (!box) {
            box = document.createElement('div');
            box.id = 'tbpToasts';
            box.className = 'tbp-toasts';
            box.setAttribute('role', 'status');
            box.setAttribute('aria-live', 'polite');
            document.body.appendChild(box);
        }
        var el = document.createElement('div');
        el.className = 'tbp-toast ' + (type || 'info');
        el.dir = document.documentElement.dir || 'rtl';
        var msg = document.createElement('span');
        msg.className = 'tbp-toast-msg';
        msg.textContent = message;
        el.appendChild(msg);
        if (opts.action) {
            var act;
            if (opts.action.href) {
                act = document.createElement('a');
                act.href = TBP.safeUrl(opts.action.href);
            } else {
                act = document.createElement('button');
                act.type = 'button';
                act.className = 'tbp-toast-action';
                act.addEventListener('click', function () { close(); if (opts.action.onClick) opts.action.onClick(); });
            }
            act.textContent = opts.action.label;
            el.appendChild(act);
        }
        var x = document.createElement('button');
        x.type = 'button';
        x.className = 'tbp-toast-x';
        x.setAttribute('aria-label', TBP.t('סגירה', 'Close'));
        x.textContent = '×';
        x.addEventListener('click', close);
        el.appendChild(x);
        box.appendChild(el);
        while (box.children.length > 3) box.removeChild(box.firstChild);
        var ms = opts.duration || (type === 'error' ? 7000 : 4500);
        var timer = setTimeout(close, ms);
        function close() { clearTimeout(timer); if (el.parentNode) el.parentNode.removeChild(el); }
        return close;
    };

    /* ---------- UI: confirm / prompt dialog (Promise based) ---------- */
    // TBP.confirm({title, message, confirmText, cancelText, danger, input:{label,placeholder,value,type,required}, requireText})
    // → resolves true/false, or the input's value / null when `input` is given.
    TBP.confirm = function (opts) {
        opts = opts || {};
        injectStyles();
        return new Promise(function (resolve) {
            var prevFocus = document.activeElement;
            var overlay = document.createElement('div');
            overlay.className = 'tbp-modal-overlay';
            var box = document.createElement('div');
            box.className = 'tbp-modal';
            box.setAttribute('role', 'dialog');
            box.setAttribute('aria-modal', 'true');
            box.dir = document.documentElement.dir || 'rtl';
            var titleId = 'tbpModalTitle' + Date.now();
            box.setAttribute('aria-labelledby', titleId);

            var h = document.createElement('h3');
            h.id = titleId;
            h.textContent = opts.title || TBP.t('אישור', 'Please confirm');
            box.appendChild(h);
            if (opts.message) {
                var p = document.createElement('p');
                p.textContent = opts.message;
                box.appendChild(p);
            }
            var input = null;
            if (opts.input || opts.requireText) {
                var cfg = opts.input || { label: TBP.t('כדי לאשר הקלידו: ', 'To confirm, type: ') + opts.requireText };
                var lab = document.createElement('label');
                lab.textContent = cfg.label || '';
                input = document.createElement(cfg.multiline ? 'textarea' : 'input');
                if (!cfg.multiline) input.type = cfg.type || 'text';
                input.placeholder = cfg.placeholder || '';
                input.value = cfg.value || '';
                if (cfg.maxLength) input.maxLength = cfg.maxLength;
                input.id = titleId + 'In';
                lab.htmlFor = input.id;
                box.appendChild(lab);
                box.appendChild(input);
            }
            var actions = document.createElement('div');
            actions.className = 'tbp-modal-actions';
            var cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'tbp-btn tbp-btn-ghost';
            cancel.textContent = opts.cancelText || TBP.t('ביטול', 'Cancel');
            var ok = document.createElement('button');
            ok.type = 'button';
            ok.className = 'tbp-btn ' + (opts.danger ? 'tbp-btn-danger' : 'tbp-btn-primary');
            ok.textContent = opts.confirmText || TBP.t('אישור', 'OK');
            actions.appendChild(cancel);
            actions.appendChild(ok);
            box.appendChild(actions);
            overlay.appendChild(box);
            document.body.appendChild(overlay);

            function valid() {
                if (opts.requireText) return input && input.value.trim() === opts.requireText;
                if (opts.input && opts.input.required) return input && input.value.trim() !== '';
                return true;
            }
            function refresh() { ok.disabled = !valid(); }
            if (input) { input.addEventListener('input', refresh); refresh(); }

            function done(result) {
                document.removeEventListener('keydown', onKey, true);
                if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
                if (prevFocus && prevFocus.focus) { try { prevFocus.focus(); } catch (e) { /* ignore */ } }
                resolve(result);
            }
            function onKey(e) {
                if (e.key === 'Escape') { e.preventDefault(); done(opts.input ? null : false); }
                else if (e.key === 'Enter' && (!input || input.tagName !== 'TEXTAREA') && valid()) {
                    e.preventDefault();
                    done(opts.input ? input.value.trim() : true);
                } else if (e.key === 'Tab') {
                    var f = box.querySelectorAll('button:not([disabled]), input, textarea');
                    if (!f.length) return;
                    var first = f[0], last = f[f.length - 1];
                    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
                }
            }
            document.addEventListener('keydown', onKey, true);
            cancel.addEventListener('click', function () { done(opts.input ? null : false); });
            ok.addEventListener('click', function () { if (valid()) done(opts.input ? input.value.trim() : true); });
            overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) done(opts.input ? null : false); });
            setTimeout(function () { (input || ok).focus(); }, 30);
        });
    };

    /* ---------- Rich text (AI replies, blog): escape first, then format ---------- */
    // Supports **bold**, [label](https://url), bare links, Israeli phones → WhatsApp,
    // "- " bullets and line breaks. Never renders raw HTML.
    TBP.richText = function (raw) {
        var text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').replace(/^[ \t]*[-*•][ \t]+/gm, '• ');
        var re = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]{1,300})\*\*|(https?:\/\/[^\s<>"'\])]+)|((?:\+972[\s-]?|0)5\d(?:[\s-]?\d){7})(?!\d)/g;
        var out = '', last = 0, m;
        function link(url, label, cls) {
            return '<a href="' + TBP.esc(url) + '" target="_blank" rel="noopener noreferrer"' + (cls ? ' class="' + cls + '"' : '') + '>' + TBP.esc(label) + '</a>';
        }
        while ((m = re.exec(text))) {
            out += TBP.esc(text.slice(last, m.index));
            if (m[1]) out += link(m[2], m[1]);
            else if (m[3]) out += '<strong>' + TBP.esc(m[3]) + '</strong>';
            else if (m[4]) {
                var url = m[4].replace(/[.,!?;:]+$/, '');
                out += link(url, url) + TBP.esc(m[4].slice(url.length));
            } else if (m[5]) out += link('https://wa.me/' + TBP.waPhone(m[5]), m[5], 'wa-link');
            last = re.lastIndex;
        }
        out += TBP.esc(text.slice(last));
        return out;
    };

    /* ---------- Small DOM helpers ---------- */
    TBP.$ = function (sel, root) { return (root || document).querySelector(sel); };
    TBP.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
    TBP.onReady = function (fn) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
        else fn();
    };
    TBP.debounce = function (fn, ms) {
        var t;
        return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms); };
    };

    // One-time message carried across a redirect (e.g. "your account was deleted").
    TBP.onReady(function () {
        var flash = TBP.ss.get('tbp_flash');
        if (!flash) return;
        TBP.ss.remove('tbp_flash');
        setTimeout(function () { TBP.toast(String(flash).slice(0, 300), 'success'); }, 300);
    });
})();
