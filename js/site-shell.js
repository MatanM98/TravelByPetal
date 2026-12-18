/* ============================================
   Travel By Petal — shell for secondary pages
   (header, language, accessibility prefs, page-view tracking)
   Requires js/config.js and js/common.js.
   Markup convention: Hebrew is the default text; English lives in
   data-en / data-en-placeholder / data-en-aria / data-en-title.
   Blocks with data-lang-only="he|en" are shown only in that language.
   ============================================ */
(function () {
    'use strict';
    var TBP = window.TBP;
    if (!TBP) return;

    var lang = TBP.lang();
    var EN_KEYS = ['placeholder', 'aria', 'title'];

    function applyTranslations(root) {
        root = root || document;
        if (lang === 'en') {
            TBP.$$('[data-en]', root).forEach(function (el) { el.textContent = el.getAttribute('data-en'); });
            EN_KEYS.forEach(function (k) {
                TBP.$$('[data-en-' + k + ']', root).forEach(function (el) {
                    var v = el.getAttribute('data-en-' + k);
                    if (k === 'placeholder') el.placeholder = v;
                    else el.setAttribute(k === 'aria' ? 'aria-label' : 'title', v);
                });
            });
        }
        TBP.$$('[data-lang-only]', root).forEach(function (el) {
            el.hidden = el.getAttribute('data-lang-only') !== lang;
        });
    }

    function applyA11yPrefs() {
        try {
            var s = JSON.parse(TBP.ls.get('tbp_a11y') || 'null');
            if (!s) return;
            if (s.font) document.documentElement.style.fontSize = (100 + s.font * 10) + '%';
            document.body.classList.toggle('high-contrast', !!s.contrast);
            document.body.classList.toggle('highlight-links', !!s.links);
            // Pages with charts validated for light backgrounds opt out of dark mode.
            document.body.classList.toggle('dark-mode', !!s.dark && !document.body.hasAttribute('data-light-only'));
        } catch (e) { /* ignore */ }
    }

    var lastUserId = '__none__';
    function updateAccountLink(user) {
        var uid = user ? user.id : '';
        if (uid === lastUserId) return;
        lastUserId = uid;
        var label = document.getElementById('hdrAccountLabel');
        if (label) label.textContent = user ? TBP.t('החשבון שלי', 'My account') : TBP.t('כניסה / הרשמה', 'Sign in');
        var old = document.getElementById('hdrAdminItem');
        if (old) old.remove();
        if (!user || !document.getElementById('hdrAccount')) return;
        TBP.getRole().then(function (role) {
            if ((role !== 'admin' && role !== 'agent') || document.getElementById('hdrAdminItem')) return;
            var acct = document.getElementById('hdrAccount');
            if (!acct || !acct.parentElement) return;
            var li = document.createElement('li');
            li.id = 'hdrAdminItem';
            li.innerHTML = '<a href="admin.html" class="hdr-admin">⚙️ ' + TBP.esc(TBP.t('ניהול', 'Admin')) + '</a>';
            acct.parentElement.parentElement.insertBefore(li, acct.parentElement);
        });
    }

    function init() {
        var html = document.documentElement;
        html.setAttribute('lang', lang);
        html.setAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
        if (lang === 'en' && html.dataset.titleEn) document.title = html.dataset.titleEn;

        applyA11yPrefs();
        applyTranslations(document);

        TBP.$$('[data-lang-toggle]').forEach(function (btn) {
            btn.textContent = lang === 'en' ? 'עברית' : 'English';
            btn.setAttribute('aria-label', lang === 'en' ? 'מעבר לעברית' : 'Switch to English');
            btn.setAttribute('lang', lang === 'en' ? 'he' : 'en');
            btn.addEventListener('click', function () {
                TBP.setLang(lang === 'en' ? 'he' : 'en');
                location.reload();
            });
        });

        TBP.$$('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });

        if (TBP.sb) {
            TBP.getUser().then(updateAccountLink);
            TBP.sb.auth.onAuthStateChange(function (_event, session) {
                // never await Supabase inside this callback (auth lock)
                setTimeout(function () { updateAccountLink(session ? session.user : null); }, 0);
            });
        } else {
            updateAccountLink(null);
        }

        if (!document.body.hasAttribute('data-no-pageview')) TBP.trackPageView();
    }

    TBP.shell = { applyTranslations: applyTranslations, lang: lang };
    TBP.onReady(init);
})();
