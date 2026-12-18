/* ============================================
   Travel By Petal — blog (list + single post via ?slug=)
   Content is plain text with light formatting (TBP.richText):
   blank line = new paragraph, "## " = heading, "- " = bullet,
   **bold**, [label](https://link). Raw HTML is never rendered.
   ============================================ */
(function () {
    'use strict';
    var TBP = window.TBP;
    var root = document.getElementById('blogRoot');
    if (!TBP || !root) return;

    var lang = TBP.lang();
    var pick = function (post, field) {
        var a = post[field + '_' + lang], b = post[field + '_' + (lang === 'he' ? 'en' : 'he')];
        return (a && String(a).trim()) ? a : (b || '');
    };
    var slug = '';
    try { slug = (new URLSearchParams(location.search).get('slug') || '').trim().slice(0, 120); } catch (e) { /* ignore */ }

    function setMeta(title, description) {
        document.title = title + ' | Travel By Petal';
        var m = document.querySelector('meta[name="description"]');
        if (m && description) m.setAttribute('content', String(description).slice(0, 160));
    }

    function readingMinutes(text) {
        var words = String(text || '').split(/\s+/).filter(Boolean).length;
        return Math.max(1, Math.round(words / 200));
    }

    function coverStyle(url) {
        var safe = TBP.safeUrl(url, '');
        return safe && TBP.isExternal(safe) ? ' style="background-image:' + TBP.esc(TBP.cssUrl(safe)) + '"' : '';
    }

    // Headings may sit directly above their text (no blank line in between).
    function renderBody(text) {
        var html = '';
        String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).forEach(function (block) {
            var para = [];
            var flush = function () {
                var p = para.join('\n').trim();
                if (p) html += '<p>' + TBP.richText(p) + '</p>';
                para = [];
            };
            block.split('\n').forEach(function (line) {
                var h = /^\s*(#{2,3})\s+(.+)$/.exec(line);
                if (h) {
                    flush();
                    var tag = h[1].length === 2 ? 'h2' : 'h3';
                    html += '<' + tag + '>' + TBP.esc(h[2].trim()) + '</' + tag + '>';
                } else {
                    para.push(line);
                }
            });
            flush();
        });
        return html;
    }

    function errorState(retry) {
        root.innerHTML =
            '<div class="empty-state" role="alert">' +
            '<div class="empty-icon" aria-hidden="true">⚠️</div>' +
            '<h3>' + TBP.esc(TBP.t('לא הצלחנו לטעון את הבלוג', 'We could not load the blog')) + '</h3>' +
            '<p>' + TBP.esc(TBP.t('בדקו את החיבור לאינטרנט ונסו שוב.', 'Check your connection and try again.')) + '</p>' +
            '<button type="button" class="btn btn-primary" id="blogRetry">' + TBP.esc(TBP.t('נסו שוב', 'Try again')) + '</button></div>';
        document.getElementById('blogRetry').addEventListener('click', retry);
    }

    function listView() {
        if (!TBP.sb) { errorState(listView); return; }
        TBP.sb.from('blog_posts')
            .select('slug,title_he,title_en,excerpt_he,excerpt_en,cover_image,author,tags,published_at,created_at')
            .eq('is_published', true)
            .order('published_at', { ascending: false, nullsFirst: false })
            .limit(60)
            .then(function (res) {
                if (res.error) { errorState(listView); return; }
                var posts = res.data || [];
                var hero =
                    '<div class="page-hero"><h1 class="page-title">' + TBP.esc(TBP.t('הבלוג', 'The Blog')) + '</h1>' +
                    '<p class="page-sub">' + TBP.esc(TBP.t('טיפים, מדריכי יעדים והשראה לטיול הבא', 'Tips, destination guides and inspiration for your next trip')) + '</p></div>';
                if (!posts.length) {
                    root.innerHTML = hero +
                        '<div class="empty-state"><div class="empty-icon" aria-hidden="true">✍️</div>' +
                        '<h3>' + TBP.esc(TBP.t('הכתבות הראשונות בדרך', 'The first articles are on their way')) + '</h3>' +
                        '<p>' + TBP.esc(TBP.t('בינתיים, אפשר לבנות מסלול או לבקש הצעת מחיר אישית.', 'Meanwhile, build an itinerary or ask for a personal quote.')) + '</p>' +
                        '<a class="btn btn-primary" href="index.html#trip-form">' + TBP.esc(TBP.t('בקשת הצעת מחיר', 'Get a quote')) + '</a></div>';
                    return;
                }
                root.innerHTML = hero + '<div class="post-grid">' + posts.map(function (p) {
                    var title = pick(p, 'title'), excerpt = pick(p, 'excerpt');
                    var date = TBP.fmtDate(p.published_at || p.created_at);
                    var tags = (p.tags || []).slice(0, 4).map(function (t) { return '<span class="tag">' + TBP.esc(t) + '</span>'; }).join('');
                    return '<a class="post-card" href="blog.html?slug=' + encodeURIComponent(p.slug) + '">' +
                        '<div class="post-cover"' + coverStyle(p.cover_image) + ' role="presentation"></div>' +
                        '<div class="post-card-body">' +
                        '<div class="post-meta"><time datetime="' + TBP.esc(p.published_at || '') + '">' + TBP.esc(date) + '</time></div>' +
                        '<h2>' + TBP.esc(title) + '</h2>' +
                        (excerpt ? '<p>' + TBP.esc(excerpt) + '</p>' : '') +
                        (tags ? '<div class="post-tags">' + tags + '</div>' : '') +
                        '</div></a>';
                }).join('') + '</div>';
            }, function () { errorState(listView); });
    }

    function postView() {
        if (!TBP.sb) { errorState(postView); return; }
        // ?preview=1 (from the admin panel) also loads drafts — the database only
        // returns unpublished posts to staff, so visitors still get "not found".
        var preview = /[?&]preview=1(&|$)/.test(location.search);
        var q = TBP.sb.from('blog_posts').select('*').eq('slug', slug);
        if (!preview) q = q.eq('is_published', true);
        q.maybeSingle()
            .then(function (res) {
                if (res.error) { errorState(postView); return; }
                var p = res.data;
                var back = '<nav class="breadcrumb" aria-label="' + TBP.esc(TBP.t('מיקום', 'Breadcrumb')) + '"><a href="blog.html">' +
                    TBP.esc(TBP.t('→ כל הכתבות', '← All articles')) + '</a></nav>';
                if (!p) {
                    setMeta(TBP.t('הכתבה לא נמצאה', 'Article not found'));
                    root.innerHTML = back + '<div class="empty-state"><div class="empty-icon" aria-hidden="true">🧭</div>' +
                        '<h1 class="card-title">' + TBP.esc(TBP.t('הכתבה לא נמצאה', 'Article not found')) + '</h1>' +
                        '<p>' + TBP.esc(TBP.t('ייתכן שהקישור שגוי או שהכתבה הוסרה.', 'The link may be wrong or the article was removed.')) + '</p>' +
                        '<a class="btn btn-primary" href="blog.html">' + TBP.esc(TBP.t('לכל הכתבות', 'All articles')) + '</a></div>';
                    return;
                }
                var title = pick(p, 'title'), content = pick(p, 'content'), excerpt = pick(p, 'excerpt');
                setMeta(title, excerpt || content);
                var cover = TBP.safeUrl(p.cover_image, '');
                var tags = (p.tags || []).map(function (t) { return '<span class="tag">' + TBP.esc(t) + '</span>'; }).join('');
                var meta = [
                    '<time datetime="' + TBP.esc(p.published_at || '') + '">' + TBP.esc(TBP.fmtDate(p.published_at || p.created_at)) + '</time>',
                    p.author ? '<span>' + TBP.esc(p.author) + '</span>' : '',
                    '<span>' + TBP.esc(TBP.t(readingMinutes(content) + ' דק׳ קריאה', readingMinutes(content) + ' min read')) + '</span>'
                ].filter(Boolean).join('<span aria-hidden="true">·</span>');
                var wa = TBP.waLink(TBP.t('היי פטל! קראתי את הכתבה "' + title + '" ואשמח לעזרה בתכנון טיול', 'Hi Petal! I read "' + title + '" and would love help planning a trip'));
                root.innerHTML = back +
                    (!p.is_published ? '<div class="notice warning" role="status">' + TBP.esc(TBP.t('תצוגה מקדימה: הפוסט עדיין לא פורסם ורק הצוות רואה אותו.', 'Preview: this post is not published yet and only the team can see it.')) + '</div>' : '') +
                    '<article class="prose-card prose post-article page-narrow" style="margin:0 auto">' +
                    '<h1 class="page-title">' + TBP.esc(title) + '</h1>' +
                    '<div class="post-meta">' + meta + '</div>' +
                    (cover && TBP.isExternal(cover) ? '<img class="post-hero-img" src="' + TBP.esc(cover) + '" alt="" loading="lazy">' : '') +
                    '<div class="post-body">' + renderBody(content) + '</div>' +
                    (tags ? '<div class="post-tags">' + tags + '</div>' : '') +
                    '<div class="post-cta"><p>' + TBP.esc(TBP.t('רוצים טיול כזה? פטל תתכנן לכם הכול.', 'Want a trip like this? Petal will plan it all.')) + '</p>' +
                    '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
                    '<a class="btn btn-primary" href="index.html#trip-form">' + TBP.esc(TBP.t('בקשת הצעת מחיר', 'Get a quote')) + '</a>' +
                    '<a class="btn btn-whatsapp" href="' + TBP.esc(wa) + '" target="_blank" rel="noopener" data-wa-source="blog">' + TBP.esc(TBP.t('וואטסאפ', 'WhatsApp')) + '</a>' +
                    '</div></div></article>';
                var h1 = root.querySelector('h1');
                if (h1) { h1.setAttribute('tabindex', '-1'); }
                if (p.is_published) TBP.track('blog_view', { slug: String(p.slug).slice(0, 120) });
            }, function () { errorState(postView); });
    }

    TBP.onReady(function () { if (slug) postView(); else listView(); });
})();
