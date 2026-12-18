/* ============================================
   Travel By Petal — personal area (dashboard.html)
   Sign in / sign up / password reset, then:
   overview · requests · quotes · itineraries · saved destinations · profile
   Every value from the database is escaped before it reaches the page.
   ============================================ */
(function () {
    'use strict';
    var TBP = window.TBP;
    if (!TBP) return;
    var sb = TBP.sb, t = TBP.t, esc = TBP.esc, $ = TBP.$, $$ = TBP.$$;
    var CFG = TBP.config || {};
    var REDIRECT = window.__tbpAuthRedirect || {};
    var DASH_URL = location.origin + location.pathname;
    var TABS = ['overview', 'requests', 'quotes', 'trips', 'saved', 'profile'];

    var S = {
        user: null, profile: null,
        requests: null, quotes: null, trips: null, saved: null,
        errors: {}, tab: 'overview',
        recovery: REDIRECT.type === 'recovery' && !REDIRECT.error,
        pendingEmail: '', viewedQuotes: {}
    };

    /* ---------------- small helpers ---------------- */
    function el(id) { return document.getElementById(id); }
    function showView(id) {
        ['loadingView', 'authView', 'resetView', 'dashView'].forEach(function (v) {
            var n = el(v); if (n) n.hidden = v !== id;
        });
    }
    function setMsg(id, text, kind) {
        var n = el(id); if (!n) return;
        n.textContent = text || '';
        n.className = 'form-msg' + (kind ? ' ' + kind : '');
    }
    function busy(btn, on, label) {
        if (!btn) return;
        if (on) {
            if (!btn.dataset.label) btn.dataset.label = btn.innerHTML;
            btn.disabled = true;
            btn.setAttribute('aria-busy', 'true');
            btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> ' + esc(label || t('רגע…', 'One moment…'));
        } else {
            btn.disabled = false;
            btn.removeAttribute('aria-busy');
            if (btn.dataset.label) { btn.innerHTML = btn.dataset.label; delete btn.dataset.label; }
        }
    }
    function fieldError(input, msgId, text) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', msgId);
        setMsg(msgId, text, 'error');
        input.focus();
        return false;
    }
    function clearErrors(form) {
        $$('[aria-invalid]', form).forEach(function (i) { i.removeAttribute('aria-invalid'); });
    }
    function pick(row, field) {
        if (!row) return '';
        var l = TBP.lang(), a = row[field + '_' + l], b = row[field + '_' + (l === 'he' ? 'en' : 'he')];
        return (a && String(a).trim()) ? a : (b || '');
    }
    function cleanUrl(hash) {
        try { history.replaceState(null, '', location.pathname + (hash ? '#' + hash : '')); } catch (e) { /* ignore */ }
    }
    function safeNext(v) {
        // only same-site pages such as "index.html#destinations"
        return /^[a-z0-9_\-]+\.html(?:[?#][^\s"'<>]*)?$/i.test(v || '') ? v : '';
    }
    function skeleton(n) {
        var s = '';
        for (var i = 0; i < (n || 2); i++) s += '<div class="skeleton" aria-hidden="true"></div>';
        return '<div aria-busy="true"><span class="visually-hidden">' + esc(t('טוען…', 'Loading…')) + '</span>' + s + '</div>';
    }
    function emptyState(icon, title, text, actionHtml) {
        return '<div class="empty-state"><div class="empty-icon" aria-hidden="true">' + icon + '</div>' +
            '<h3>' + esc(title) + '</h3>' + (text ? '<p>' + esc(text) + '</p>' : '') + (actionHtml || '') + '</div>';
    }
    function errorBox(whatHe, whatEn, key) {
        return '<div class="notice error" role="alert">' + esc(t('לא הצלחנו לטעון את ' + whatHe + '.', 'We could not load ' + whatEn + '.')) +
            ' <button type="button" class="link-btn" data-action="retry" data-key="' + esc(key) + '">' + esc(t('נסו שוב', 'Try again')) + '</button></div>';
    }

    /* ---------------- status vocabularies ---------------- */
    var REQ_STEPS = ['new', 'contacted', 'quoted', 'booked'];
    function reqLabel(s) {
        return ({
            new: t('התקבלה', 'Received'), contacted: t('בטיפול', 'In progress'),
            quoted: t('נשלחה הצעת מחיר', 'Quote sent'), booked: t('הוזמן 🎉', 'Booked 🎉'), closed: t('נסגרה', 'Closed')
        })[s] || s || '';
    }
    function quoteLabel(s) {
        return ({
            sent: t('ממתינה לתשובה', 'Awaiting your reply'), viewed: t('ממתינה לתשובה', 'Awaiting your reply'),
            accepted: t('אושרה', 'Accepted'), rejected: t('נדחתה', 'Declined'), expired: t('פג תוקף', 'Expired')
        })[s] || s || '';
    }
    function isPendingQuote(q) { return q && (q.status === 'sent' || q.status === 'viewed'); }

    /* =========================================================
       AUTH
       ========================================================= */
    function authPanel(name, focus) {
        var map = { login: 'panelLogin', signup: 'panelSignup', forgot: 'panelForgot', check: 'panelCheckEmail' };
        Object.keys(map).forEach(function (k) { el(map[k]).hidden = k !== name; });
        var tabbed = name === 'login' || name === 'signup';
        $('.auth-tabs').hidden = !tabbed;
        [['login', 'tabLogin'], ['signup', 'tabSignup']].forEach(function (p) {
            var b = el(p[1]), on = p[0] === name;
            b.setAttribute('aria-selected', on ? 'true' : 'false');
            b.tabIndex = on || (!tabbed && p[0] === 'login') ? 0 : -1;
        });
        el('googleBlock').hidden = !(tabbed && CFG.ENABLE_GOOGLE_LOGIN);
        if (focus) {
            var first = $('#' + map[name] + ' input, #' + map[name] + ' button');
            if (first) setTimeout(function () { first.focus(); }, 30);
        }
    }

    function showAuth() {
        S.user = null;
        showView('authView');
        var params = new URLSearchParams(location.search);
        var prefill = TBP.ss.get('tbp_prefill_email');
        if (prefill && !el('signupEmail').value) el('signupEmail').value = prefill;
        if (prefill && !el('loginEmail').value) el('loginEmail').value = prefill;
        authPanel(params.get('mode') === 'signup' || prefill ? 'signup' : 'login', false);
        var notice = el('authNotice');
        if (REDIRECT.error) {
            var expired = /expired|invalid/i.test(REDIRECT.error) || /otp_expired/.test(REDIRECT.errorCode || '');
            notice.className = 'notice error';
            notice.textContent = expired
                ? t('הקישור פג תוקף או כבר נוצל. אפשר להתחבר, או לבקש קישור חדש דרך "שכחתי סיסמה".', 'This link has expired or was already used. Sign in, or request a new link via "Forgot password".')
                : t('ההתחברות דרך הקישור נכשלה: ', 'Signing in with the link failed: ') + REDIRECT.error;
            notice.hidden = false;
            REDIRECT.error = '';
            cleanUrl();
        } else if (TBP.ss.get('tbp_after_login')) {
            notice.className = 'notice';
            notice.textContent = t('התחברו או הירשמו כדי להמשיך.', 'Sign in or sign up to continue.');
            notice.hidden = false;
        }
    }

    function onLogin(e) {
        e.preventDefault();
        var form = el('loginForm'), email = el('loginEmail'), pw = el('loginPassword');
        clearErrors(form); setMsg('loginMsg', '');
        var mail = email.value.trim();
        if (!mail || !email.checkValidity()) return fieldError(email, 'loginMsg', t('הזינו כתובת אימייל תקינה.', 'Enter a valid email address.'));
        if (!pw.value) return fieldError(pw, 'loginMsg', t('הזינו סיסמה.', 'Enter your password.'));
        var btn = el('loginBtn');
        busy(btn, true, t('מתחברים…', 'Signing in…'));
        sb.auth.signInWithPassword({ email: mail, password: pw.value }).then(function (res) {
            busy(btn, false);
            if (res.error) {
                if (/not confirmed/i.test(res.error.message || '')) {
                    S.pendingEmail = mail;
                    el('checkEmailAddr').textContent = mail;
                    authPanel('check', true);
                    setMsg('resendMsg', TBP.errMsg(res.error), 'info');
                    return;
                }
                setMsg('loginMsg', TBP.errMsg(res.error), 'error');
                return;
            }
            pw.value = '';
            TBP.track('login', { method: 'password' });
            enter(res.data.user);
        }, function (err) { busy(btn, false); setMsg('loginMsg', TBP.errMsg(err), 'error'); });
    }

    function onSignup(e) {
        e.preventDefault();
        var form = el('signupForm');
        var name = el('signupName'), email = el('signupEmail'), phone = el('signupPhone'), pw = el('signupPassword');
        clearErrors(form); setMsg('signupMsg', '');
        if (!name.value.trim()) return fieldError(name, 'signupMsg', t('הזינו שם מלא.', 'Enter your full name.'));
        if (!email.value.trim() || !email.checkValidity()) return fieldError(email, 'signupMsg', t('הזינו כתובת אימייל תקינה.', 'Enter a valid email address.'));
        if (phone.value.trim() && !phone.checkValidity()) return fieldError(phone, 'signupMsg', t('מספר הטלפון לא תקין (למשל 050-1234567).', 'The phone number is not valid (e.g. +972 50-123-4567).'));
        if (pw.value.length < 8) return fieldError(pw, 'signupMsg', t('הסיסמה צריכה להכיל לפחות 8 תווים.', 'The password must be at least 8 characters.'));
        var mail = email.value.trim();
        var btn = el('signupBtn');
        busy(btn, true, t('יוצרים חשבון…', 'Creating account…'));
        sb.auth.signUp({
            email: mail,
            password: pw.value,
            options: {
                emailRedirectTo: DASH_URL,
                data: { full_name: name.value.trim().slice(0, 120), phone: phone.value.trim().slice(0, 25) }
            }
        }).then(function (res) {
            busy(btn, false);
            if (res.error) { setMsg('signupMsg', TBP.errMsg(res.error), 'error'); return; }
            var d = res.data || {};
            if (d.user && Array.isArray(d.user.identities) && d.user.identities.length === 0) {
                // Supabase answers like this when the address is already registered.
                setMsg('signupMsg', t('האימייל הזה כבר רשום. נסו להתחבר, או לאפס סיסמה.', 'This email is already registered. Try signing in or resetting your password.'), 'error');
                el('loginEmail').value = mail;
                return;
            }
            TBP.ss.remove('tbp_prefill_email');
            pw.value = '';
            TBP.track('sign_up', { confirm: !d.session });
            if (d.session) { enter(d.user); return; }
            S.pendingEmail = mail;
            el('checkEmailAddr').textContent = mail;
            setMsg('resendMsg', '');
            authPanel('check', true);
        }, function (err) { busy(btn, false); setMsg('signupMsg', TBP.errMsg(err), 'error'); });
    }

    function onResend() {
        if (!S.pendingEmail) { authPanel('login', true); return; }
        var btn = el('resendBtn');
        busy(btn, true, t('שולחים…', 'Sending…'));
        sb.auth.resend({ type: 'signup', email: S.pendingEmail, options: { emailRedirectTo: DASH_URL } }).then(function (res) {
            busy(btn, false);
            if (res.error) { setMsg('resendMsg', TBP.errMsg(res.error), 'error'); return; }
            setMsg('resendMsg', t('שלחנו שוב. אפשר לבקש שוב בעוד דקה.', 'Sent again. You can ask again in a minute.'), 'success');
            btn.disabled = true;
            setTimeout(function () { btn.disabled = false; }, 60000);
        }, function (err) { busy(btn, false); setMsg('resendMsg', TBP.errMsg(err), 'error'); });
    }

    function onForgot(e) {
        e.preventDefault();
        var email = el('forgotEmail');
        clearErrors(el('forgotForm')); setMsg('forgotMsg', '');
        if (!email.value.trim() || !email.checkValidity()) return fieldError(email, 'forgotMsg', t('הזינו כתובת אימייל תקינה.', 'Enter a valid email address.'));
        var btn = el('forgotBtn');
        busy(btn, true, t('שולחים…', 'Sending…'));
        sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: DASH_URL }).then(function (res) {
            busy(btn, false);
            if (res.error && !/not found|no user/i.test(res.error.message || '')) { setMsg('forgotMsg', TBP.errMsg(res.error), 'error'); return; }
            // Same answer whether or not the address exists (no account probing).
            setMsg('forgotMsg', t('אם האימייל רשום אצלנו, שלחנו אליו קישור לאיפוס. הקישור בתוקף לזמן מוגבל.', 'If this email is registered, we sent it a reset link. The link is valid for a limited time.'), 'success');
        }, function (err) { busy(btn, false); setMsg('forgotMsg', TBP.errMsg(err), 'error'); });
    }

    function onReset(e) {
        e.preventDefault();
        var pw = el('resetPassword');
        clearErrors(el('resetForm')); setMsg('resetMsg', '');
        if (pw.value.length < 8) return fieldError(pw, 'resetMsg', t('הסיסמה צריכה להכיל לפחות 8 תווים.', 'The password must be at least 8 characters.'));
        var btn = el('resetBtn');
        busy(btn, true, t('שומרים…', 'Saving…'));
        sb.auth.updateUser({ password: pw.value }).then(function (res) {
            busy(btn, false);
            if (res.error) { setMsg('resetMsg', TBP.errMsg(res.error), 'error'); return; }
            pw.value = '';
            S.recovery = false;
            cleanUrl();
            TBP.toast(t('הסיסמה עודכנה. ברוכים השבים!', 'Password updated. Welcome back!'), 'success');
            enter(res.data.user);
        }, function (err) { busy(btn, false); setMsg('resetMsg', TBP.errMsg(err), 'error'); });
    }

    function onGoogle() {
        sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: DASH_URL } }).then(function (res) {
            if (res.error) setMsg(el('panelSignup').hidden ? 'loginMsg' : 'signupMsg', TBP.errMsg(res.error), 'error');
        });
    }

    function handleAuthEvent(event, session) {
        if (event === 'PASSWORD_RECOVERY') { S.recovery = true; }
        if (S.recovery && session) {
            showView('resetView');
            setTimeout(function () { el('resetPassword').focus(); }, 50);
            return;
        }
        if (session && session.user) {
            if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED') enter(session.user);
            return;
        }
        if (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') showAuth();
    }

    /* =========================================================
       SIGNED IN
       ========================================================= */
    function enter(user) {
        if (!user) return;
        var same = S.user && S.user.id === user.id;
        S.user = user;
        if (same) { renderHeader(); return; }

        var next = safeNext(TBP.ss.get('tbp_after_login'));
        TBP.ss.remove('tbp_after_login');
        if (next) { location.href = next; return; }

        if (REDIRECT.type === 'signup' || REDIRECT.type === 'invite' || REDIRECT.type === 'magiclink') {
            TBP.toast(t('האימייל אומת — ברוכים הבאים!', 'Email confirmed — welcome!'), 'success');
        } else if (REDIRECT.type === 'email_change') {
            TBP.toast(t('כתובת האימייל עודכנה.', 'Your email address was updated.'), 'success');
        }
        REDIRECT.type = '';
        if (/access_token|refresh_token/.test(location.hash)) cleanUrl();

        S.profile = S.requests = S.quotes = S.trips = S.saved = null;
        S.errors = {};
        S.viewedQuotes = {};
        showView('dashView');
        renderHeader();
        route(initialTab(), false);
        loadAll();
    }

    function displayName() {
        return TBP.displayName(S.user, S.profile) || t('מטיילים', 'traveller');
    }

    function renderHeader() {
        if (!S.user) return;
        var name = displayName();
        el('dashGreeting').textContent = t('שלום, ', 'Hi, ') + name + ' 👋';
        el('dashEmail').textContent = S.user.email || '';
        el('dashAvatar').textContent = (String(name).trim().charAt(0) || '?').toUpperCase();
    }

    /* ---------------- data ---------------- */
    function loadProfile() {
        return sb.from('user_profiles').select('full_name, phone, preferred_lang, role, created_at')
            .eq('id', S.user.id).maybeSingle().then(function (res) {
                S.profile = res.data || {};
                S.errors.profile = res.error || null;
            }, function (err) { S.profile = {}; S.errors.profile = err; });
    }

    var REQ_COLS = 'id,created_at,updated_at,status,destination,travel_dates,date_flexibility,service_type,budget,ages,support_level,special_notes';
    function loadRequests() {
        return sb.rpc('get_my_requests').then(function (res) {
            if (res.error && TBP.isMissingFeature(res.error)) {
                // Database not upgraded yet: fall back to a direct query for this email.
                return sb.from('trip_requests').select(REQ_COLS).eq('email', S.user.email).order('created_at', { ascending: false });
            }
            return res;
        }).then(function (res) {
            S.requests = res.error ? [] : (res.data || []);
            S.errors.requests = res.error && !TBP.isMissingFeature(res.error) ? res.error : null;
        }, function (err) { S.requests = []; S.errors.requests = err; });
    }

    function loadQuotes() {
        return sb.rpc('get_my_quotes').then(function (res) {
            S.quotes = res.error ? [] : (res.data || []);
            S.errors.quotes = res.error && !TBP.isMissingFeature(res.error) ? res.error : null;
        }, function (err) { S.quotes = []; S.errors.quotes = err; });
    }

    function loadTrips() {
        return sb.from('saved_trips').select('id,title,destination,start_date,days,travelers,total_estimate,created_at,updated_at')
            .eq('user_id', S.user.id).order('updated_at', { ascending: false }).then(function (res) {
                S.trips = res.error ? [] : (res.data || []);
                S.errors.trips = res.error && !TBP.isMissingFeature(res.error) ? res.error : null;
            }, function (err) { S.trips = []; S.errors.trips = err; });
    }

    function loadSaved() {
        return sb.from('saved_destinations')
            .select('id, created_at, destination_id, destinations(slug,title_he,title_en,tag_he,tag_en,image_url,best_time_he,best_time_en)')
            .eq('user_id', S.user.id).order('created_at', { ascending: false }).then(function (res) {
                S.saved = res.error ? [] : (res.data || []).filter(function (r) { return r.destinations; });
                S.errors.saved = res.error && !TBP.isMissingFeature(res.error) ? res.error : null;
            }, function (err) { S.saved = []; S.errors.saved = err; });
    }

    var LOADERS = { profile: loadProfile, requests: loadRequests, quotes: loadQuotes, trips: loadTrips, saved: loadSaved };
    function reload(key) {
        var uid = S.user && S.user.id;
        return LOADERS[key]().then(function () {
            if (!S.user || S.user.id !== uid) return;
            if (key === 'profile') renderHeader();
            renderCounts();
            renderTab(S.tab);
        });
    }
    function loadAll() {
        Object.keys(LOADERS).forEach(reload);
    }

    /* ---------------- tabs ---------------- */
    function initialTab() {
        var h = (location.hash || '').replace('#', '');
        return TABS.indexOf(h) >= 0 ? h : 'overview';
    }
    function route(tab, focusPanel) {
        if (TABS.indexOf(tab) < 0) tab = 'overview';
        S.tab = tab;
        TABS.forEach(function (name) {
            var btn = el('t-' + name), panel = el('p-' + name), on = name === tab;
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
            btn.tabIndex = on ? 0 : -1;
            panel.hidden = !on;
        });
        if ((location.hash || '').replace('#', '') !== tab) cleanUrl(tab);
        renderTab(tab);
        if (focusPanel) {
            el('p-' + tab).focus({ preventScroll: true });
            el('dashTabs').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }

    function renderCounts() {
        var counts = {
            requests: S.requests ? S.requests.length : 0,
            quotes: S.quotes ? S.quotes.filter(isPendingQuote).length : 0,
            trips: S.trips ? S.trips.length : 0,
            saved: S.saved ? S.saved.length : 0
        };
        $$('[data-count]').forEach(function (c) {
            var k = c.getAttribute('data-count'), n = counts[k] || 0;
            c.hidden = !n;
            c.textContent = n;
            c.classList.toggle('alert', k === 'quotes' && n > 0);
            if (k === 'quotes' && n) c.setAttribute('aria-label', t(n + ' ממתינות לתשובה', n + ' awaiting reply'));
        });
    }

    function renderTab(tab) {
        var panel = el('p-' + tab);
        if (!panel || !S.user) return;
        var fn = { overview: renderOverview, requests: renderRequests, quotes: renderQuotes, trips: renderTrips, saved: renderSaved, profile: renderProfile }[tab];
        var html = fn();
        if (html !== null) panel.innerHTML = html;
        if (tab === 'quotes') markQuotesViewed();
    }

    /* ---------------- overview ---------------- */
    function renderOverview() {
        var loaded = S.requests && S.quotes && S.trips && S.saved;
        if (!loaded) return skeleton(3);
        var pending = S.quotes.filter(isPendingQuote);
        var active = S.requests.filter(function (r) { return ['new', 'contacted', 'quoted'].indexOf(r.status) >= 0; });
        var booked = S.requests.filter(function (r) { return r.status === 'booked'; });
        var h = '';
        if (pending.length) {
            h += '<div class="callout"><p>💼 ' + esc(pending.length === 1
                ? t('יש לכם הצעת מחיר שמחכה לתשובה.', 'You have a quote waiting for your reply.')
                : t('יש לכם ' + pending.length + ' הצעות מחיר שמחכות לתשובה.', 'You have ' + pending.length + ' quotes waiting for your reply.')) +
                '</p><a class="btn btn-primary btn-sm" href="#quotes" data-goto="quotes">' + esc(t('לצפייה בהצעות', 'View quotes')) + '</a></div>';
        }
        if (S.profile && !S.profile.phone) {
            h += '<div class="callout info"><p>📱 ' + esc(t('הוסיפו מספר טלפון כדי שפטל תוכל לחזור אליכם מהר יותר.', 'Add a phone number so Petal can get back to you faster.')) +
                '</p><a class="btn btn-outline btn-sm" href="#profile" data-goto="profile">' + esc(t('להשלמת הפרטים', 'Complete profile')) + '</a></div>';
        }
        h += '<div class="stat-grid">' +
            statTile('requests', active.length, t('בקשות פעילות', 'Active requests')) +
            statTile('quotes', pending.length, t('הצעות ממתינות', 'Pending quotes')) +
            statTile('requests', booked.length, t('טיולים שהוזמנו', 'Booked trips')) +
            statTile('trips', S.trips.length, t('מסלולים שמורים', 'Saved itineraries')) +
            statTile('saved', S.saved.length, t('יעדים שמורים', 'Saved destinations')) +
            '</div>';
        if (S.requests.length) {
            h += '<h2 class="section-label">' + esc(t('הבקשה האחרונה', 'Latest request')) + '</h2>' +
                '<div class="item-list">' + requestCard(S.requests[0], true) + '</div>';
        } else {
            h += emptyState('🧳', t('עוד לא שלחתם בקשת טיול', 'No trip requests yet'),
                t('ספרו לפטל לאן בא לכם לטוס, והיא תבנה לכם הצעה אישית.', 'Tell Petal where you want to go and she will build you a personal quote.'),
                '<a class="btn btn-primary" href="index.html#trip-form">' + esc(t('שליחת בקשת טיול', 'Send a trip request')) + '</a>');
        }
        h += '<h2 class="section-label">' + esc(t('קיצורי דרך', 'Shortcuts')) + '</h2><div class="quick-actions">' +
            quick('index.html#trip-form', '✈️', t('בקשת טיול חדשה', 'New trip request')) +
            quick('trip-builder.html', '🗺️', t('בניית מסלול', 'Build an itinerary')) +
            quick('index.html#quiz', '🧭', t('לאן לטוס? שאלון קצר', 'Where to? Take the quiz')) +
            '<a class="quick-action" href="' + esc(TBP.waLink(t('היי פטל! אני מהאזור האישי באתר ואשמח לעזרה 😊', 'Hi Petal! I\'m writing from my account on the site and would love some help 😊'))) +
            '" target="_blank" rel="noopener" data-wa-source="dashboard"><span class="ico" aria-hidden="true">💬</span>' + esc(t('וואטסאפ לפטל', 'WhatsApp Petal')) + '</a>' +
            '</div>';
        return h;
    }
    function statTile(tab, value, label) {
        return '<button type="button" class="stat-tile" data-goto="' + tab + '"><span class="stat-value">' + esc(value) +
            '</span><span class="stat-label">' + esc(label) + '</span></button>';
    }
    function quick(href, icon, label) {
        return '<a class="quick-action" href="' + esc(href) + '"><span class="ico" aria-hidden="true">' + icon + '</span>' + esc(label) + '</a>';
    }

    /* ---------------- requests ---------------- */
    function renderRequests() {
        if (!S.requests) return skeleton(2);
        var head = '<div class="panel-head"><h2>' + esc(t('הבקשות שלי', 'My requests')) + '</h2>' +
            '<a class="btn btn-primary btn-sm" href="index.html#trip-form">' + esc(t('בקשה חדשה', 'New request')) + '</a></div>';
        if (S.errors.requests) return head + errorBox('הבקשות', 'your requests', 'requests');
        if (!S.requests.length) {
            return head + emptyState('📋', t('אין עדיין בקשות', 'No requests yet'),
                t('בקשות שתשלחו בטופס באתר עם האימייל ' + (S.user.email || '') + ' יופיעו כאן.', 'Requests you send through the site form with ' + (S.user.email || '') + ' will appear here.'),
                '<a class="btn btn-primary" href="index.html#trip-form">' + esc(t('שליחת בקשת טיול', 'Send a trip request')) + '</a>');
        }
        return head + '<div class="item-list">' + S.requests.map(function (r) { return requestCard(r, false); }).join('') + '</div>';
    }

    function requestCard(r, compact) {
        var title = r.destination || t('בקשת טיול', 'Trip request');
        var meta = [t('נשלחה ', 'Sent ') + TBP.fmtDate(r.created_at)];
        if (r.travel_dates) meta.push(r.travel_dates);
        if (r.service_type) meta.push(r.service_type);
        var steps = '';
        if (r.status === 'closed') {
            steps = '<p class="req-meta" style="margin-top:12px">' + esc(t('הבקשה נסגרה. רוצים לחזור אליה? כתבו לנו.', 'This request was closed. Want to pick it up again? Message us.')) + '</p>';
        } else {
            var idx = REQ_STEPS.indexOf(r.status);
            steps = '<ol class="timeline" aria-label="' + esc(t('שלבי הטיפול', 'Progress')) + '">' + REQ_STEPS.map(function (s, i) {
                var cls = i < idx || (s === 'booked' && idx === 3) ? 'done' : (i === idx ? 'current' : '');
                return '<li class="' + cls + '"' + (i === idx ? ' aria-current="step"' : '') + '>' + esc(reqLabel(s).replace(' 🎉', '')) + '</li>';
            }).join('') + '</ol>';
        }
        var details = '';
        if (!compact) {
            var rows = [
                [t('תאריכים', 'Dates'), r.travel_dates], [t('גמישות', 'Flexibility'), r.date_flexibility],
                [t('שירות', 'Service'), r.service_type], [t('תקציב', 'Budget'), r.budget],
                [t('גילאי הנוסעים', 'Travellers\' ages'), r.ages], [t('רמת ליווי', 'Support level'), r.support_level],
                [t('הערות', 'Notes'), r.special_notes]
            ].filter(function (x) { return x[1] && String(x[1]).trim(); });
            if (rows.length) {
                details = '<details><summary>' + esc(t('פרטי הבקשה', 'Request details')) + '</summary><dl class="kv">' +
                    rows.map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') + '</dl></details>';
            }
        }
        var quote = S.quotes && S.quotes.filter(function (q) { return q.request_id === r.id; })[0];
        var wa = TBP.waLink(t('היי פטל! לגבי הבקשה שלי ל' + title + ' מ-' + TBP.fmtDate(r.created_at) + ': ', 'Hi Petal! About my request for ' + title + ' from ' + TBP.fmtDate(r.created_at) + ': '));
        return '<article class="req-card">' +
            '<div class="req-head"><div><h3>' + esc(title) + '</h3><div class="req-meta">' + esc(meta.join(' · ')) + '</div></div>' +
            '<span class="badge badge-' + esc(r.status) + '">' + esc(reqLabel(r.status)) + '</span></div>' +
            steps + details +
            '<div class="req-actions">' +
            (quote ? '<a class="btn btn-primary btn-sm" href="#quotes" data-goto="quotes">' + esc(isPendingQuote(quote) ? t('להצעת המחיר', 'View the quote') : t('הצעת המחיר', 'Quote')) + '</a>' : '') +
            '<a class="btn btn-outline btn-sm" href="' + esc(wa) + '" target="_blank" rel="noopener" data-wa-source="dashboard_request">' + esc(t('שאלה על הבקשה', 'Ask about it')) + '</a>' +
            (compact ? '<a class="btn btn-ghost btn-sm" href="#requests" data-goto="requests">' + esc(t('כל הבקשות', 'All requests')) + '</a>' : '') +
            '</div></article>';
    }

    /* ---------------- quotes ---------------- */
    function renderQuotes() {
        if (!S.quotes) return skeleton(2);
        var head = '<div class="panel-head"><h2>' + esc(t('הצעות מחיר', 'Quotes')) + '</h2></div>';
        if (S.errors.quotes) return head + errorBox('הצעות המחיר', 'your quotes', 'quotes');
        if (!S.quotes.length) {
            return head + emptyState('💼', t('אין עדיין הצעות מחיר', 'No quotes yet'),
                t('כשפטל תכין לכם הצעה, היא תופיע כאן ותוכלו לאשר אותה בלחיצה.', 'When Petal prepares a quote for you, it will appear here and you can approve it in one click.'));
        }
        return head + '<div class="item-list">' + S.quotes.map(quoteCard).join('') + '</div>';
    }

    function quoteCard(q) {
        var pending = isPendingQuote(q);
        var cur = q.currency || 'ILS';
        var items = Array.isArray(q.items) ? q.items : [];
        var rows = items.map(function (i) {
            var label = (i && (i.description || i.name || i.title)) || '';
            var amount = i && (i.amount != null ? i.amount : i.price);
            return '<tr><td>' + esc(label) + '</td><td class="num">' + (amount != null && amount !== '' ? esc(TBP.money(amount, cur)) : '') + '</td></tr>';
        }).join('');
        var table = '<table class="quote-items"><thead><tr><th scope="col">' + esc(t('פריט', 'Item')) + '</th><th scope="col" class="num">' + esc(t('מחיר', 'Price')) + '</th></tr></thead>' +
            '<tbody>' + rows + '</tbody><tfoot><tr><th scope="row">' + esc(t('סה״כ', 'Total')) + '</th><td class="num">' + esc(TBP.money(q.total_amount, cur)) + '</td></tr></tfoot></table>';
        var meta = [t('נשלחה ', 'Sent ') + TBP.fmtDate(q.created_at)];
        if (q.valid_until) meta.push(t('בתוקף עד ', 'Valid until ') + TBP.fmtDate(String(q.valid_until).slice(0, 10)));
        var related = S.requests && q.request_id ? S.requests.filter(function (r) { return r.id === q.request_id; })[0] : null;
        if (related && related.destination) meta.push(related.destination);
        var title = q.description || t('הצעת מחיר', 'Quote');
        var wa = TBP.waLink(t('היי פטל! לגבי הצעת המחיר "' + title + '": ', 'Hi Petal! About the quote "' + title + '": '));
        var footer = '';
        if (pending) {
            footer = '<div class="quote-actions">' +
                '<button type="button" class="btn btn-success" data-action="accept-quote" data-id="' + esc(q.id) + '">✓ ' + esc(t('אישור ההצעה', 'Accept quote')) + '</button>' +
                '<a class="btn btn-outline" href="' + esc(wa) + '" target="_blank" rel="noopener" data-wa-source="dashboard_quote">' + esc(t('שאלה / בקשת שינוי', 'Question / change')) + '</a>' +
                '<button type="button" class="btn btn-ghost" data-action="reject-quote" data-id="' + esc(q.id) + '">' + esc(t('לא מתאים לי', 'Decline')) + '</button></div>';
        } else if (q.status === 'accepted') {
            footer = '<div class="notice success" style="margin:14px 0 0">' + esc(t('אישרתם את ההצעה' + (q.customer_response_at ? ' ב-' + TBP.fmtDate(q.customer_response_at) : '') + '. פטל תיצור קשר להשלמת ההזמנה.', 'You accepted this quote' + (q.customer_response_at ? ' on ' + TBP.fmtDate(q.customer_response_at) : '') + '. Petal will contact you to complete the booking.')) + '</div>';
        } else if (q.status === 'rejected') {
            footer = '<div class="notice" style="margin:14px 0 0">' + esc(t('דחיתם את ההצעה. רוצים הצעה אחרת? ', 'You declined this quote. Want a different one? ')) +
                '<a href="' + esc(wa) + '" target="_blank" rel="noopener" data-wa-source="dashboard_quote">' + esc(t('כתבו לפטל', 'Message Petal')) + '</a></div>';
        } else if (q.status === 'expired') {
            footer = '<div class="notice warning" style="margin:14px 0 0">' + esc(t('תוקף ההצעה פג. מחירים משתנים — אפשר לבקש הצעה מעודכנת. ', 'This quote has expired. Prices change — ask for an updated quote. ')) +
                '<a href="' + esc(wa) + '" target="_blank" rel="noopener" data-wa-source="dashboard_quote">' + esc(t('בקשת הצעה מעודכנת', 'Ask for an update')) + '</a></div>';
        }
        return '<article class="quote-card' + (pending ? ' is-pending' : '') + '">' +
            '<div class="quote-head"><div><h3>' + esc(title) + '</h3><div class="quote-meta">' + esc(meta.join(' · ')) + '</div></div>' +
            '<span class="badge badge-' + esc(pending ? 'sent' : q.status) + '">' + esc(quoteLabel(q.status)) + '</span></div>' +
            table +
            (q.notes ? '<div class="quote-notes">' + TBP.richText(q.notes) + '</div>' : '') +
            footer + '</article>';
    }

    function markQuotesViewed() {
        if (!S.quotes || S.tab !== 'quotes') return;
        S.quotes.forEach(function (q) {
            if (q.status !== 'sent' || S.viewedQuotes[q.id]) return;
            S.viewedQuotes[q.id] = true;
            sb.rpc('mark_quote_viewed', { p_quote_id: q.id }).then(function () { }, function () { });
        });
    }

    function respondToQuote(id, response) {
        var q = (S.quotes || []).filter(function (x) { return x.id === id; })[0];
        if (!q) return;
        var amount = TBP.money(q.total_amount, q.currency || 'ILS');
        var ask = response === 'accepted'
            ? TBP.confirm({
                title: t('אישור הצעת המחיר', 'Accept this quote'),
                message: t('לאשר את ההצעה "' + (q.description || '') + '" בסך ' + amount + '? פטל תיצור קשר להשלמת ההזמנה והתשלום.', 'Accept "' + (q.description || '') + '" for ' + amount + '? Petal will contact you to complete the booking and payment.'),
                confirmText: t('כן, מאשרים', 'Yes, accept')
            })
            : TBP.confirm({
                title: t('לדחות את ההצעה?', 'Decline this quote?'),
                message: t('אפשר גם לבקש שינויים בוואטסאפ במקום לדחות.', 'You can also ask for changes on WhatsApp instead.'),
                confirmText: t('דחיית ההצעה', 'Decline'), danger: true
            });
        ask.then(function (yes) {
            if (!yes) return;
            var btn = $('[data-action="' + (response === 'accepted' ? 'accept' : 'reject') + '-quote"][data-id="' + id + '"]');
            busy(btn, true, t('שולחים…', 'Sending…'));
            sb.rpc('respond_to_quote', { p_quote_id: id, p_response: response }).then(function (res) {
                busy(btn, false);
                if (res.error) { TBP.toast(TBP.errMsg(res.error), 'error'); reload('quotes'); return; }
                TBP.track('quote_response', { response: response });
                TBP.toast(response === 'accepted'
                    ? t('מעולה! ההצעה אושרה ופטל תיצור קשר בקרוב 🎉', 'Great! The quote is accepted and Petal will be in touch soon 🎉')
                    : t('ההצעה נדחתה. תודה על העדכון.', 'Quote declined. Thanks for letting us know.'), 'success');
                reload('quotes'); reload('requests');
            }, function (err) { busy(btn, false); TBP.toast(TBP.errMsg(err), 'error'); });
        });
    }

    /* ---------------- itineraries (Trip Builder) ---------------- */
    function renderTrips() {
        if (!S.trips) return skeleton(2);
        var head = '<div class="panel-head"><h2>' + esc(t('המסלולים שלי', 'My itineraries')) + '</h2>' +
            '<a class="btn btn-primary btn-sm" href="trip-builder.html?new=1">' + esc(t('מסלול חדש', 'New itinerary')) + '</a></div>';
        if (S.errors.trips) return head + errorBox('המסלולים', 'your itineraries', 'trips');
        if (!S.trips.length) {
            return head + emptyState('🗺️', t('עוד לא שמרתם מסלולים', 'No saved itineraries yet'),
                t('בנו מסלול יום אחרי יום בבונה הטיולים ושמרו אותו כאן.', 'Build a day-by-day plan in the Trip Builder and save it here.'),
                '<a class="btn btn-primary" href="trip-builder.html?new=1">' + esc(t('לבונה הטיולים', 'Open the Trip Builder')) + '</a>');
        }
        return head + '<div class="item-list">' + S.trips.map(function (tr) {
            var title = tr.title || tr.destination || t('מסלול', 'Itinerary');
            var meta = [];
            if (tr.destination && tr.destination !== title) meta.push(tr.destination);
            meta.push(t(tr.days + ' ימים', tr.days + ' days'));
            meta.push(t(tr.travelers + ' נוסעים', tr.travelers + ' travellers'));
            meta.push(tr.start_date ? t('יציאה ', 'Departs ') + TBP.fmtDate(tr.start_date) : t('ללא תאריך', 'No date yet'));
            return '<article class="trip-card"><div class="req-head"><div><h3>' + esc(title) + '</h3><div class="trip-meta">' + esc(meta.join(' · ')) + '</div></div>' +
                (Number(tr.total_estimate) > 0 ? '<span class="badge">' + esc(t('הערכה: ', 'Est. ') + TBP.money(tr.total_estimate, 'ILS')) + '</span>' : '') + '</div>' +
                '<div class="trip-meta">' + esc(t('עודכן ', 'Updated ') + TBP.timeAgo(tr.updated_at || tr.created_at)) + '</div>' +
                '<div class="trip-actions">' +
                '<a class="btn btn-primary btn-sm" href="trip-builder.html?trip=' + encodeURIComponent(tr.id) + '">' + esc(t('פתיחה ועריכה', 'Open & edit')) + '</a>' +
                '<a class="btn btn-outline btn-sm" href="index.html?dest=' + encodeURIComponent(tr.destination || title) + '#trip-form">' + esc(t('בקשת הצעת מחיר', 'Get a quote')) + '</a>' +
                '<button type="button" class="btn btn-ghost btn-sm" data-action="rename-trip" data-id="' + esc(tr.id) + '">' + esc(t('שינוי שם', 'Rename')) + '</button>' +
                '<button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-trip" data-id="' + esc(tr.id) + '">' + esc(t('מחיקה', 'Delete')) + '</button>' +
                '</div></article>';
        }).join('') + '</div>';
    }

    function renameTrip(id) {
        var tr = (S.trips || []).filter(function (x) { return x.id === id; })[0];
        if (!tr) return;
        TBP.confirm({
            title: t('שינוי שם המסלול', 'Rename itinerary'),
            input: { label: t('שם המסלול', 'Itinerary name'), value: tr.title || tr.destination || '', required: true, maxLength: 120 },
            confirmText: t('שמירה', 'Save')
        }).then(function (name) {
            if (!name) return;
            sb.from('saved_trips').update({ title: name.slice(0, 120) }).eq('id', id).eq('user_id', S.user.id).then(function (res) {
                if (res.error) { TBP.toast(TBP.errMsg(res.error), 'error'); return; }
                TBP.toast(t('השם עודכן', 'Name updated'), 'success');
                reload('trips');
            });
        });
    }

    function deleteTrip(id) {
        var tr = (S.trips || []).filter(function (x) { return x.id === id; })[0];
        if (!tr) return;
        TBP.confirm({
            title: t('למחוק את המסלול?', 'Delete this itinerary?'),
            message: '"' + (tr.title || tr.destination || '') + '" ' + t('יימחק לצמיתות.', 'will be deleted permanently.'),
            confirmText: t('מחיקה', 'Delete'), danger: true
        }).then(function (yes) {
            if (!yes) return;
            sb.from('saved_trips').delete().eq('id', id).eq('user_id', S.user.id).then(function (res) {
                if (res.error) { TBP.toast(TBP.errMsg(res.error), 'error'); return; }
                TBP.toast(t('המסלול נמחק', 'Itinerary deleted'), 'success');
                reload('trips');
            });
        });
    }

    /* ---------------- saved destinations ---------------- */
    function renderSaved() {
        if (!S.saved) return skeleton(2);
        var head = '<div class="panel-head"><h2>' + esc(t('יעדים שמורים', 'Saved destinations')) + '</h2>' +
            '<a class="btn btn-outline btn-sm" href="index.html#destinations">' + esc(t('לכל היעדים', 'All destinations')) + '</a></div>';
        if (S.errors.saved) return head + errorBox('היעדים השמורים', 'your saved destinations', 'saved');
        if (!S.saved.length) {
            return head + emptyState('❤️', t('אין עדיין יעדים שמורים', 'No saved destinations yet'),
                t('לחצו על הלב בכרטיס יעד בדף הבית כדי לשמור אותו כאן.', 'Tap the heart on a destination card on the home page to save it here.'),
                '<a class="btn btn-primary" href="index.html#destinations">' + esc(t('לגלות יעדים', 'Explore destinations')) + '</a>');
        }
        return head + '<div class="saved-grid">' + S.saved.map(function (s) {
            var d = s.destinations || {};
            var title = pick(d, 'title'), tag = pick(d, 'tag'), best = pick(d, 'best_time');
            var img = TBP.safeUrl(d.image_url, '');
            var style = img && TBP.isExternal(img) ? ' style="background-image:' + esc(TBP.cssUrl(img)) + '"' : '';
            return '<article class="saved-card"><div class="saved-img"' + style + ' role="img" aria-label="' + esc(title) + '"></div>' +
                '<div class="saved-body"><h3>' + esc(title) + '</h3>' +
                (tag ? '<span class="muted">' + esc(tag) + '</span>' : '') +
                (best ? '<span class="muted">' + esc(t('העונה המומלצת: ', 'Best time: ') + best) + '</span>' : '') +
                '<div class="trip-actions">' +
                '<a class="btn btn-primary btn-sm" href="index.html?dest=' + encodeURIComponent(title) + '#trip-form">' + esc(t('לתכנן טיול לכאן', 'Plan a trip here')) + '</a>' +
                '<button type="button" class="btn btn-ghost btn-sm" data-action="unsave" data-id="' + esc(s.id) + '" aria-label="' + esc(t('הסרת ' + title + ' מהשמורים', 'Remove ' + title + ' from saved')) + '">' + esc(t('הסרה', 'Remove')) + '</button>' +
                '</div></div></article>';
        }).join('') + '</div>';
    }

    function unsave(id) {
        var row = (S.saved || []).filter(function (x) { return x.id === id; })[0];
        sb.from('saved_destinations').delete().eq('id', id).eq('user_id', S.user.id).then(function (res) {
            if (res.error) { TBP.toast(TBP.errMsg(res.error), 'error'); return; }
            S.saved = (S.saved || []).filter(function (x) { return x.id !== id; });
            renderCounts(); renderTab(S.tab);
            TBP.toast(t('היעד הוסר מהשמורים', 'Removed from saved'), 'info', row ? {
                action: {
                    label: t('ביטול', 'Undo'), onClick: function () {
                        sb.from('saved_destinations').insert({ user_id: S.user.id, destination_id: row.destination_id })
                            .then(function () { reload('saved'); }, function () { });
                    }
                }
            } : {});
        });
    }

    /* ---------------- profile ---------------- */
    function renderProfile() {
        var panel = el('p-profile');
        if (!S.profile) return skeleton(2);
        // Don't wipe what the user is typing when data refreshes in the background.
        if (panel.querySelector('#profileForm') && panel.contains(document.activeElement)) return null;
        var p = S.profile, l = TBP.lang();
        var provider = (S.user.app_metadata && S.user.app_metadata.provider) || 'email';
        return '<div class="profile-grid">' +
            '<section class="card" aria-labelledby="pfTitle"><h2 class="card-title" id="pfTitle">' + esc(t('פרטים אישיים', 'Personal details')) + '</h2>' +
            '<p class="card-sub">' + esc(t('הפרטים ימולאו אוטומטית בטופס בקשת הטיול.', 'These details pre-fill the trip request form.')) + '</p>' +
            '<form id="profileForm" novalidate>' +
            '<div class="field"><label for="pfName">' + esc(t('שם מלא', 'Full name')) + '</label><input id="pfName" autocomplete="name" maxlength="120" value="' + esc(p.full_name || '') + '"></div>' +
            '<div class="field"><label for="pfPhone">' + esc(t('טלפון', 'Phone')) + '</label><input id="pfPhone" type="tel" autocomplete="tel" dir="ltr" maxlength="25" inputmode="tel" pattern="\\+?[0-9][0-9 \\(\\)\\-]{7,20}" value="' + esc(p.phone || '') + '"></div>' +
            '<div class="field"><span class="label">' + esc(t('אימייל', 'Email')) + '</span><div class="readonly-value" dir="ltr">' + esc(S.user.email || '') + '</div>' +
            '<span class="field-hint">' + esc(provider === 'google' ? t('מחובר דרך Google.', 'Signed in with Google.') : t('לשינוי האימייל כתבו לנו בוואטסאפ.', 'To change your email, message us on WhatsApp.')) + '</span></div>' +
            '<div class="field"><label for="pfLang">' + esc(t('שפת האתר', 'Site language')) + '</label><select id="pfLang">' +
            '<option value="he"' + (l === 'he' ? ' selected' : '') + '>עברית</option><option value="en"' + (l === 'en' ? ' selected' : '') + '>English</option></select></div>' +
            '<p class="form-msg" id="pfMsg" role="status"></p>' +
            '<button type="submit" class="btn btn-primary" id="pfSave">' + esc(t('שמירת הפרטים', 'Save details')) + '</button></form></section>' +

            '<div>' +
            '<section class="card" aria-labelledby="pwTitle"><h2 class="card-title" id="pwTitle">' + esc(t('שינוי סיסמה', 'Change password')) + '</h2>' +
            '<form id="passwordForm" novalidate><div class="field"><label for="pwNew">' + esc(t('סיסמה חדשה (8 תווים לפחות)', 'New password (at least 8 characters)')) + '</label>' +
            '<div class="password-wrap"><input id="pwNew" type="password" autocomplete="new-password" minlength="8" maxlength="72" dir="ltr">' +
            '<button type="button" class="pw-toggle" data-pw-toggle="pwNew" aria-pressed="false">' + esc(t('הצגה', 'Show')) + '</button></div></div>' +
            '<p class="form-msg" id="pwMsg" role="status"></p>' +
            '<button type="submit" class="btn btn-outline" id="pwSave">' + esc(t('עדכון סיסמה', 'Update password')) + '</button></form></section>' +

            '<section class="card" aria-labelledby="dataTitle"><h2 class="card-title" id="dataTitle">' + esc(t('המידע שלי', 'My data')) + '</h2>' +
            '<p class="card-sub">' + esc(t('הורדה של כל המידע שלכם באזור האישי, בקובץ אחד.', 'Download everything in your personal area as one file.')) + '</p>' +
            '<button type="button" class="btn btn-outline btn-sm" data-action="export">' + esc(t('הורדת המידע שלי', 'Download my data')) + '</button> ' +
            '<a class="btn btn-ghost btn-sm" href="privacy.html">' + esc(t('מדיניות פרטיות', 'Privacy policy')) + '</a></section>' +

            '<section class="card danger-zone" aria-labelledby="delTitle"><h2 class="card-title" id="delTitle">' + esc(t('מחיקת החשבון', 'Delete account')) + '</h2>' +
            '<p class="card-sub">' + esc(t('מוחק לצמיתות את החשבון, המסלולים והיעדים השמורים. בקשות שכבר נשלחו נשמרות אצל פטל לצורך הטיפול בהן.', 'Permanently deletes your account, itineraries and saved destinations. Requests already sent stay with Petal so they can be handled.')) + '</p>' +
            '<button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-account">' + esc(t('מחיקת החשבון', 'Delete my account')) + '</button></section>' +
            '</div></div>';
    }

    function saveProfile(e) {
        e.preventDefault();
        var name = el('pfName'), phone = el('pfPhone'), langSel = el('pfLang');
        clearErrors(el('profileForm')); setMsg('pfMsg', '');
        if (phone.value.trim() && !phone.checkValidity()) return fieldError(phone, 'pfMsg', t('מספר הטלפון לא תקין (למשל 050-1234567).', 'The phone number is not valid.'));
        var row = { full_name: name.value.trim().slice(0, 120), phone: phone.value.trim().slice(0, 25), preferred_lang: langSel.value };
        var btn = el('pfSave');
        busy(btn, true, t('שומרים…', 'Saving…'));
        sb.from('user_profiles').update(row).eq('id', S.user.id).select('id').then(function (res) {
            if (!res.error && res.data && res.data.length === 0) {
                // No profile row yet (very old account) — create it.
                return sb.from('user_profiles').insert(Object.assign({ id: S.user.id }, row)).select('id');
            }
            return res;
        }).then(function (res) {
            busy(btn, false);
            if (res.error) { setMsg('pfMsg', TBP.errMsg(res.error), 'error'); return; }
            Object.assign(S.profile, row);
            renderHeader();
            setMsg('pfMsg', t('הפרטים נשמרו ✓', 'Saved ✓'), 'success');
            if (row.preferred_lang !== TBP.lang()) {
                TBP.setLang(row.preferred_lang);
                setTimeout(function () { location.reload(); }, 600);
            }
        }, function (err) { busy(btn, false); setMsg('pfMsg', TBP.errMsg(err), 'error'); });
    }

    function changePassword(e) {
        e.preventDefault();
        var pw = el('pwNew');
        clearErrors(el('passwordForm')); setMsg('pwMsg', '');
        if (pw.value.length < 8) return fieldError(pw, 'pwMsg', t('הסיסמה צריכה להכיל לפחות 8 תווים.', 'The password must be at least 8 characters.'));
        var btn = el('pwSave');
        busy(btn, true, t('מעדכנים…', 'Updating…'));
        sb.auth.updateUser({ password: pw.value }).then(function (res) {
            busy(btn, false);
            if (res.error) { setMsg('pwMsg', TBP.errMsg(res.error), 'error'); return; }
            pw.value = '';
            setMsg('pwMsg', t('הסיסמה עודכנה ✓', 'Password updated ✓'), 'success');
        }, function (err) { busy(btn, false); setMsg('pwMsg', TBP.errMsg(err), 'error'); });
    }

    function exportData() {
        var data = {
            exported_at: new Date().toISOString(),
            account: { id: S.user.id, email: S.user.email, created_at: S.user.created_at },
            profile: S.profile, trip_requests: S.requests || [], quotes: S.quotes || [],
            saved_destinations: (S.saved || []).map(function (s) { return { saved_at: s.created_at, destination: s.destinations && (s.destinations.title_he || s.destinations.title_en) }; }),
            itineraries: S.trips || []
        };
        sb.from('saved_trips').select('*').eq('user_id', S.user.id).then(function (res) {
            if (!res.error && res.data) data.itineraries = res.data;
            var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'travel-by-petal-my-data.json';
            document.body.appendChild(a);
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        });
    }

    function deleteAccount() {
        var word = t('מחיקה', 'DELETE');
        TBP.confirm({
            title: t('מחיקת החשבון לצמיתות', 'Delete your account permanently'),
            message: t('החשבון, המסלולים והיעדים השמורים יימחקו ואי אפשר יהיה לשחזר אותם.', 'Your account, itineraries and saved destinations will be deleted and cannot be restored.'),
            requireText: word, danger: true, confirmText: t('מחיקת החשבון', 'Delete account')
        }).then(function (yes) {
            if (!yes) return;
            sb.rpc('delete_my_account').then(function (res) {
                if (res.error) {
                    TBP.toast(TBP.isMissingFeature(res.error)
                        ? t('המחיקה עדיין לא זמינה באתר. כתבו לנו בוואטסאפ ונמחק את החשבון עבורכם.', 'Self-service deletion is not available yet. Message us on WhatsApp and we will delete it for you.')
                        : TBP.errMsg(res.error), 'error');
                    return;
                }
                TBP.track('account_deleted', {});
                forgetSavedTripDraft();
                sb.auth.signOut().then(function () { }, function () { }).then(function () {
                    TBP.ss.set('tbp_flash', t('החשבון נמחק. נשמח לראות אתכם שוב!', 'Your account was deleted. Hope to see you again!'));
                    location.href = 'index.html';
                });
            });
        });
    }

    // The Trip Builder keeps its working copy in this browser. A copy of a saved
    // itinerary belongs to the account, so it goes when the account signs out.
    function forgetSavedTripDraft() {
        try {
            var d = JSON.parse(TBP.ls.get('tbp_trip_draft') || 'null');
            if (d && d.tripId) TBP.ls.remove('tbp_trip_draft');
        } catch (e) { TBP.ls.remove('tbp_trip_draft'); }
    }

    function logout() {
        var btn = el('logoutBtn');
        busy(btn, true, t('יוצאים…', 'Signing out…'));
        forgetSavedTripDraft();
        sb.auth.signOut().then(function () {
            busy(btn, false);
            cleanUrl();
            showAuth();
            TBP.toast(t('יצאתם מהחשבון', 'You are signed out'), 'info');
        }, function () { busy(btn, false); showAuth(); });
    }

    /* =========================================================
       WIRING
       ========================================================= */
    function wire() {
        el('loginForm').addEventListener('submit', onLogin);
        el('signupForm').addEventListener('submit', onSignup);
        el('forgotForm').addEventListener('submit', onForgot);
        el('resetForm').addEventListener('submit', onReset);
        el('resendBtn').addEventListener('click', onResend);
        el('googleBtn').addEventListener('click', onGoogle);
        el('logoutBtn').addEventListener('click', logout);
        el('forgotLink').addEventListener('click', function () {
            el('forgotEmail').value = el('loginEmail').value.trim();
            setMsg('forgotMsg', '');
            authPanel('forgot', true);
        });
        $$('[data-back-to-login]').forEach(function (b) { b.addEventListener('click', function () { authPanel('login', true); }); });

        // auth tabs (with arrow keys)
        var authTabs = [el('tabLogin'), el('tabSignup')];
        authTabs.forEach(function (b, i) {
            b.addEventListener('click', function () { authPanel(i === 0 ? 'login' : 'signup', true); });
            b.addEventListener('keydown', function (e) {
                if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) < 0) return;
                e.preventDefault();
                var other = authTabs[1 - i];
                authPanel(other === authTabs[0] ? 'login' : 'signup', false);
                other.focus();
            });
        });

        // dashboard tabs (with arrow keys; RTL aware)
        var tabBtns = TABS.map(function (n) { return el('t-' + n); });
        tabBtns.forEach(function (b, i) {
            b.addEventListener('click', function () { route(TABS[i], false); });
            b.addEventListener('keydown', function (e) {
                var rtl = document.documentElement.dir === 'rtl';
                var next = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
                var j = null;
                if (next) j = (i + next + TABS.length) % TABS.length;
                else if (e.key === 'Home') j = 0;
                else if (e.key === 'End') j = TABS.length - 1;
                if (j === null) return;
                e.preventDefault();
                route(TABS[j], false);
                tabBtns[j].focus();
            });
        });
        window.addEventListener('hashchange', function () {
            var h = (location.hash || '').replace('#', '');
            if (S.user && TABS.indexOf(h) >= 0 && h !== S.tab) route(h, true);
        });

        // password show/hide (also for fields rendered later)
        document.addEventListener('click', function (e) {
            var tog = e.target.closest('[data-pw-toggle]');
            if (!tog) return;
            var input = el(tog.getAttribute('data-pw-toggle'));
            if (!input) return;
            var show = input.type === 'password';
            input.type = show ? 'text' : 'password';
            tog.setAttribute('aria-pressed', show ? 'true' : 'false');
            tog.textContent = show ? t('הסתרה', 'Hide') : t('הצגה', 'Show');
        });

        // delegated actions inside the dashboard
        el('dashView').addEventListener('click', function (e) {
            var go = e.target.closest('[data-goto]');
            if (go) { e.preventDefault(); route(go.getAttribute('data-goto'), true); return; }
            var a = e.target.closest('[data-action]');
            if (!a) return;
            var id = a.getAttribute('data-id');
            switch (a.getAttribute('data-action')) {
                case 'retry': reload(a.getAttribute('data-key')); break;
                case 'accept-quote': respondToQuote(id, 'accepted'); break;
                case 'reject-quote': respondToQuote(id, 'rejected'); break;
                case 'rename-trip': renameTrip(id); break;
                case 'delete-trip': deleteTrip(id); break;
                case 'unsave': unsave(id); break;
                case 'export': exportData(); break;
                case 'delete-account': deleteAccount(); break;
            }
        });
        el('dashView').addEventListener('submit', function (e) {
            if (e.target.id === 'profileForm') saveProfile(e);
            else if (e.target.id === 'passwordForm') changePassword(e);
        });
    }

    TBP.onReady(function () {
        if (!el('dashView')) return;
        if (!sb) {
            showView('authView');
            authPanel('login', false);
            setMsg('loginMsg', t('אין חיבור לשרת. בדקו את החיבור לאינטרנט ורעננו את העמוד.', 'Could not reach the server. Check your connection and reload the page.'), 'error');
            el('loginBtn').disabled = true;
            el('signupBtn').disabled = true;
            return;
        }
        wire();
        if (REDIRECT.error) S.recovery = false;
        sb.auth.onAuthStateChange(function (event, session) {
            // Supabase calls must not be awaited inside this callback (auth lock) — defer.
            setTimeout(function () { handleAuthEvent(event, session); }, 0);
        });
    });
})();
