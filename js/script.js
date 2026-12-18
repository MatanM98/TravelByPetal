/* ============================================
   Travel By Petal - Main Script (index.html)
   Depends on: js/config.js, supabase-js, js/common.js, js/i18n.js
   ============================================ */

const sb = (window.TBP && TBP.sb) || null;
const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isHe = () => TBP.lang() !== 'en';

// Kept as a global: used by inline handlers / older markup.
function trackEvent(eventType, eventData) {
    TBP.track(eventType, eventData || {});
}

/* ============================================
   DYNAMIC CONTENT (destinations + reviews from Supabase)
   ============================================ */
const destIdBySlug = {};
const destTitleBySlug = {};

async function loadDynamicContent() {
    if (!sb) return;
    const lang = TBP.lang();
    try {
        const { data: dests, error } = await sb.from('destinations')
            .select('*').eq('is_active', true).order('sort_order');
        if (!error && dests && dests.length > 0) {
            dests.forEach(d => {
                destIdBySlug[d.slug] = d.id;
                destTitleBySlug[d.slug] = lang === 'he' ? d.title_he : d.title_en;
            });
            const grid = document.getElementById('destinationsGrid');
            if (grid) {
                grid.innerHTML = dests.map(d => buildDestCard(d, lang)).join('');
                initDestCardEffects();
                addBuilderLinks();
            }
        }
    } catch (e) {
        console.warn('Failed to load destinations:', e);
    }
    DestSaver.render();

    try {
        const { data: tests, error } = await sb.from('testimonials')
            .select('*').eq('is_active', true).order('sort_order');
        if (!error && tests && tests.length > 0) {
            const track = document.getElementById('testimonialTrack');
            if (track) {
                track.innerHTML = tests.map(buildTestimonialCard).join('');
                Slider.reset();
            }
        }
    } catch (e) {
        console.warn('Failed to load testimonials:', e);
    }

    // Footer "Blog" link appears only once something is published
    try {
        const { data: posts, error } = await sb.from('blog_posts')
            .select('id').eq('is_published', true).limit(1);
        const item = document.getElementById('footerBlogItem');
        if (item && !error && posts && posts.length) item.hidden = false;
    } catch (e) { /* blog is optional */ }
}

function buildDestCard(d, lang) {
    const he = lang === 'he';
    const title = (he ? d.title_he : d.title_en) || d.title_en || d.title_he || '';
    const tag = he ? d.tag_he : d.tag_en;
    const highlights = (he ? d.highlights_he : d.highlights_en) || [];
    const bestTime = he ? d.best_time_he : d.best_time_en;
    const ctaText = (he ? d.cta_text_he : d.cta_text_en) || (he ? 'תכננו את הטיול שלי' : 'Plan My Trip');
    const bestTimeLabel = he ? 'הזמן הטוב ביותר:' : 'Best time:';
    const href = TBP.safeUrl(d.cta_url || '#trip-form', '#trip-form');
    const external = TBP.isExternal(href);
    const gradient = TBP.safeGradient(d.gradient);
    const bg = (gradient ? gradient + ', ' : '') + TBP.cssUrl(d.image_url);
    const ctaAttrs = external
        ? `target="_blank" rel="noopener" data-affiliate="${TBP.esc(d.slug)}"`
        : `data-dest="${TBP.esc(title)}"`;

    return `
    <div class="dest-card" role="group" tabindex="0" data-slug="${TBP.esc(d.slug)}" aria-label="${TBP.esc(title)}">
        <div class="dest-card-inner">
            <div class="dest-card-front" style="background: ${TBP.esc(bg)} center/cover">
                <div class="dest-info">
                    ${tag ? `<span class="dest-tag">${TBP.esc(tag)}</span>` : ''}
                    <h3>${TBP.esc(title)}</h3>
                </div>
            </div>
            <div class="dest-card-back">
                <h3>${TBP.esc(title)}</h3>
                <ul>${highlights.map(h => `<li>${TBP.esc(h)}</li>`).join('')}</ul>
                ${bestTime ? `<p class="dest-weather">${bestTimeLabel} ${TBP.esc(bestTime)}</p>` : ''}
                <a href="${TBP.esc(href)}" class="btn btn-small" ${ctaAttrs}>${TBP.esc(ctaText)}</a>
            </div>
        </div>
    </div>`;
}

function buildTestimonialCard(t) {
    const stars = Math.max(1, Math.min(5, parseInt(t.stars, 10) || 5));
    const initials = t.author_initials || String(t.author_name || '?').split(/\s+/).map(w => w.charAt(0)).join('').slice(0, 2).toUpperCase();
    return `
    <div class="testimonial-card" style="direction:rtl; text-align:right">
        <div class="testimonial-stars" role="img" aria-label="${stars} ${isHe() ? 'מתוך 5 כוכבים' : 'out of 5 stars'}">${'★'.repeat(stars)}</div>
        <p>"${TBP.esc(t.review_text)}"</p>
        <div class="testimonial-author" style="flex-direction:row-reverse">
            <div class="author-avatar">${TBP.esc(initials)}</div>
            <div style="text-align:right">
                <strong>${TBP.esc(t.author_name)}</strong>
                <span>${TBP.esc(t.trip_label || t.source || '')}</span>
            </div>
        </div>
    </div>`;
}

function initDestCardEffects() {
    if (REDUCED_MOTION || window.innerWidth <= 768) return;
    document.querySelectorAll('.dest-card-front').forEach(card => {
        if (card.dataset.tilt) return;
        card.dataset.tilt = '1';
        card.addEventListener('mousemove', (e) => {
            const rect = card.getBoundingClientRect();
            const x = (e.clientX - rect.left) / rect.width - 0.5;
            const y = (e.clientY - rect.top) / rect.height - 0.5;
            card.style.transform = `perspective(600px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg)`;
        });
        card.addEventListener('mouseleave', () => { card.style.transform = ''; });
    });
}

// Flip cards (click / Enter / Space) + destination CTAs, via delegation so
// it also works for cards rendered from the database.
function initDestinationGrid() {
    const grid = document.getElementById('destinationsGrid');
    if (!grid) return;
    addBuilderLinks();
    // A keyboard user tabbing onto a link on the back of a card must be able to see it.
    grid.addEventListener('focusin', (e) => {
        const back = e.target.closest && e.target.closest('.dest-card-back');
        const card = back && back.closest('.dest-card');
        if (card && !card.classList.contains('flipped')) flipCard(card, true);
    });
    grid.addEventListener('click', (e) => {
        if (e.target.closest('.dest-save')) return;
        const cta = e.target.closest('a');
        const card = e.target.closest('.dest-card');
        if (cta) {
            if (cta.dataset.dest) prefillDestination(cta.dataset.dest);
            if (cta.dataset.affiliate) trackAffiliate('dest_' + cta.dataset.affiliate, cta.href);
            return;
        }
        if (card) flipCard(card);
    });
    grid.addEventListener('keydown', (e) => {
        const card = e.target.classList && e.target.classList.contains('dest-card') ? e.target : null;
        if (card && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            flipCard(card);
        }
    });
}

// Purely visual: both faces stay in the accessibility tree, so screen readers
// get the whole card without flipping (and role="group" takes no pressed state).
function flipCard(card, viaFocus) {
    const flipped = card.classList.toggle('flipped');
    if (flipped && !viaFocus) trackEvent('dest_click', { destination: card.dataset.slug || '' });
}

// Destinations the Trip Builder has a ready catalogue for (same slugs as js/trip-data.js).
const BUILDER_DESTS = {
    dubai: ['דובאי', 'Dubai'], india: ['הודו', 'India'], athens: ['אתונה', 'Athens'], rome: ['רומא', 'Rome'],
    barcelona: ['ברצלונה', 'Barcelona'], london: ['לונדון', 'London'], vietnam: ['וייטנאם', 'Vietnam']
};
function addBuilderLinks() {
    document.querySelectorAll('.dest-card[data-slug]').forEach(card => {
        const names = Object.prototype.hasOwnProperty.call(BUILDER_DESTS, card.dataset.slug) ? BUILDER_DESTS[card.dataset.slug] : null;
        const back = card.querySelector('.dest-card-back');
        if (!names || !back || back.querySelector('.dest-builder')) return;
        const a = document.createElement('a');
        a.className = 'dest-builder';
        a.href = 'trip-builder.html?dest=' + encodeURIComponent(card.dataset.slug);
        a.innerHTML = '<span aria-hidden="true">🗺️</span><span class="dest-builder-text">' +
            TBP.esc(TBP.t('בנו מסלול יומי ל' + names[0], 'Plan ' + names[1] + ' day by day')) + '</span>';
        back.appendChild(a);
    });
}

/* ============================================
   SAVE DESTINATIONS (♥) → personal area
   ============================================ */
const DestSaver = {
    user: null,
    saved: new Set(),
    busy: new Set(),

    async init() {
        this.user = await TBP.getUser();
        if (this.user) await this.loadSaved();
        this.render();
        if (sb) {
            // Deferred with setTimeout: awaiting Supabase calls inside the auth
            // callback itself can dead-lock supabase-js.
            sb.auth.onAuthStateChange((_event, session) => setTimeout(async () => {
                const uid = session && session.user ? session.user.id : null;
                if (uid === (this.user && this.user.id)) return;
                this.user = session ? session.user : null;
                this.saved.clear();
                if (this.user) await this.loadSaved();
                this.render();
            }, 0));
        }
    },

    async ensureIds() {
        if (Object.keys(destIdBySlug).length || !sb) return;
        const { data } = await sb.from('destinations').select('id, slug');
        (data || []).forEach(d => { destIdBySlug[d.slug] = d.id; });
    },

    async loadSaved() {
        if (!sb || !this.user) return;
        const { data, error } = await sb.from('saved_destinations').select('destination_id').eq('user_id', this.user.id);
        if (!error && data) data.forEach(r => this.saved.add(r.destination_id));
    },

    render() {
        document.querySelectorAll('.dest-card[data-slug]').forEach(card => {
            let btn = card.querySelector('.dest-save');
            if (!btn) {
                btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'dest-save';
                btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 21s-7.5-4.6-10-9.2C.6 9 1.6 5.4 4.8 4.4c2.1-.7 4.3.1 5.6 1.9L12 8l1.6-1.7c1.3-1.8 3.5-2.6 5.6-1.9 3.2 1 4.2 4.6 2.8 7.4C19.5 16.4 12 21 12 21z"/></svg>';
                btn.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(card.dataset.slug, btn); });
                btn.addEventListener('keydown', (e) => e.stopPropagation());
                card.appendChild(btn);
            }
            const id = destIdBySlug[card.dataset.slug];
            const on = !!(id && this.saved.has(id));
            btn.classList.toggle('saved', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            const name = card.querySelector('.dest-card-front h3');
            const label = name ? name.textContent.trim() : card.dataset.slug;
            btn.setAttribute('aria-label', on
                ? TBP.t('הסרה מהיעדים השמורים: ', 'Remove from saved: ') + label
                : TBP.t('שמירה ביעדים שלי: ', 'Save to my destinations: ') + label);
            btn.title = on ? TBP.t('נשמר באזור האישי', 'Saved to your account') : TBP.t('שמירה לאזור האישי', 'Save to your account');
        });
    },

    async toggle(slug, btn) {
        if (!sb) { TBP.toast(TBP.t('השמירה אינה זמינה כרגע', 'Saving is not available right now'), 'error'); return; }
        if (!this.user) {
            TBP.ss.set('tbp_after_login', 'index.html#destinations');
            TBP.toast(TBP.t('התחברו כדי לשמור יעדים באזור האישי', 'Sign in to save destinations to your account'), 'info', {
                action: { label: TBP.t('כניסה / הרשמה', 'Sign in'), href: 'dashboard.html' }
            });
            return;
        }
        if (this.busy.has(slug)) return;
        this.busy.add(slug);
        try {
            await this.ensureIds();
            const id = destIdBySlug[slug];
            if (!id) throw new Error(TBP.t('היעד לא נמצא במערכת', 'Destination not found'));
            const wasSaved = this.saved.has(id);
            if (wasSaved) {
                this.saved.delete(id);
                this.render();
                const { error } = await sb.from('saved_destinations').delete().eq('user_id', this.user.id).eq('destination_id', id);
                if (error) { this.saved.add(id); throw error; }
                TBP.toast(TBP.t('הוסר מהיעדים השמורים', 'Removed from your saved destinations'));
            } else {
                this.saved.add(id);
                this.render();
                const { error } = await sb.from('saved_destinations').insert({ user_id: this.user.id, destination_id: id });
                if (error && error.code !== '23505') { this.saved.delete(id); throw error; }
                trackEvent('dest_save', { destination: slug });
                TBP.toast(TBP.t('נשמר! אפשר לראות אותו באזור האישי', 'Saved! You can find it in your account'), 'success', {
                    action: { label: TBP.t('לאזור האישי', 'My account'), href: 'dashboard.html#saved' }
                });
            }
        } catch (e) {
            TBP.toast(TBP.errMsg(e), 'error');
        } finally {
            this.busy.delete(slug);
            this.render();
        }
    }
};

/* ============================================
   ACCOUNT LINK IN THE NAVBAR
   ============================================ */
async function initAccountNav() {
    const label = document.getElementById('navAccountLabel');
    if (!label) return;
    let shownFor; // user id the nav currently reflects (undefined = not rendered yet)
    const update = async (user) => {
        const uid = user ? user.id : null;
        if (uid === shownFor) return;
        shownFor = uid;
        label.textContent = user ? TBP.t('החשבון שלי', 'My Account') : TBP.t('כניסה / הרשמה', 'Sign in');
        const old = document.getElementById('navAdminItem');
        if (old) old.remove();
        if (!user) return;
        const role = await TBP.getRole();
        if (shownFor !== uid) return;
        if (role === 'admin' || role === 'agent') {
            const li = document.createElement('li');
            li.id = 'navAdminItem';
            li.innerHTML = '<a href="admin.html" class="nav-admin">' + TBP.esc(TBP.t('ניהול', 'Admin')) + '</a>';
            const accountLi = label.closest('li');
            accountLi.parentNode.insertBefore(li, accountLi.nextSibling);
        }
    };
    update(await TBP.getUser());
    if (sb) sb.auth.onAuthStateChange((_e, session) => setTimeout(() => update(session ? session.user : null), 0));
}

/* ============================================
   PAGE INIT
   ============================================ */
document.addEventListener('DOMContentLoaded', () => {
    chatLang = TBP.lang();
    initPetals();
    initNavbar();
    initStatCounter();
    initChatbot();
    calculateBudget();
    initScrollAnimations();
    initDestinationGrid();
    Slider.init();
    initA11y();
    initExitPopup();
    initTripForm();
    initClimateWidget();
    convertCurrency();
    TBP.trackPageView();
    loadDynamicContent();
    DestSaver.init();
    initAccountNav();
    // Plain anchors that should prefill the trip form (e.g. quiz result)
    document.addEventListener('click', (e) => {
        const a = e.target.closest && e.target.closest('a[data-dest]');
        if (a && !a.closest('#destinationsGrid')) prefillDestination(a.dataset.dest);
    });
});

/* --- Scroll Reveal Animations --- */
function initScrollAnimations() {
    const add = (sel, cls, stagger) => document.querySelectorAll(sel).forEach((el, i) => {
        el.classList.add(cls);
        if (stagger) el.style.transitionDelay = (i * stagger) + 's';
    });
    add('.section-title', 'reveal');
    add('.section-subtitle', 'reveal');
    add('.service-card', 'reveal', 0.15);
    add('.dest-card', 'reveal-scale', 0.1);
    add('.affiliate-card', 'reveal', 0.12);
    add('.quiz-container', 'reveal-scale');
    add('.calc-inputs', 'reveal-left');
    add('.calc-result', 'reveal-right');
    add('.testimonial-slider', 'reveal');
    add('.about-content', 'reveal-left');
    add('.about-image', 'reveal-right');
    add('.contact-info', 'reveal-left');
    add('.contact-cta', 'reveal-right');
    add('.form-wrapper', 'reveal');
    add('.footer-grid > div', 'reveal', 0.1);
    [['.hero-title', 0.2], ['.hero-text', 0.4], ['.hero-buttons', 0.6], ['.hero-stats', 0.8]].forEach(([sel, delay]) => {
        const el = document.querySelector(sel);
        if (el) { el.classList.add('reveal'); el.style.transitionDelay = delay + 's'; }
    });

    const revealEls = document.querySelectorAll('.reveal, .reveal-left, .reveal-right, .reveal-scale');
    if (REDUCED_MOTION) {
        revealEls.forEach(el => el.classList.add('visible'));
    }

    function checkReveal() {
        const windowHeight = window.innerHeight;
        revealEls.forEach(el => {
            if (el.classList.contains('visible')) return;
            if (el.getBoundingClientRect().top < windowHeight - 50) el.classList.add('visible');
        });
    }

    let scrollTicking = false;
    const heroContent = document.querySelector('.hero-content');
    const heroSection = document.querySelector('.hero');
    const navbar = document.getElementById('navbar');

    window.addEventListener('scroll', () => {
        if (scrollTicking) return;
        scrollTicking = true;
        requestAnimationFrame(() => {
            const scrollY = window.pageYOffset;
            checkReveal();
            if (!REDUCED_MOTION && heroContent && heroSection) {
                const heroBottom = heroSection.offsetHeight;
                if (scrollY < heroBottom) {
                    heroContent.style.transform = `translateY(${scrollY * 0.3}px)`;
                    heroContent.style.opacity = 1 - (scrollY / heroBottom) * 0.6;
                }
            }
            if (navbar) navbar.style.boxShadow = scrollY > 100 ? '0 4px 30px rgba(0,0,0,0.1)' : '';
            scrollTicking = false;
        });
    }, { passive: true });

    setTimeout(checkReveal, 150);
    // Safety net: anything still hidden after 4s (e.g. printed / odd viewport) becomes visible.
    setTimeout(() => revealEls.forEach(el => {
        if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add('visible');
    }), 4000);

    if (REDUCED_MOTION || window.innerWidth <= 768) return;

    const cursorGlow = document.getElementById('cursorGlow');
    if (cursorGlow) {
        document.addEventListener('mousemove', (e) => {
            cursorGlow.style.left = e.clientX + 'px';
            cursorGlow.style.top = e.clientY + 'px';
        }, { passive: true });
    }

    document.querySelectorAll('.btn-primary, .btn-whatsapp-large').forEach(btn => {
        btn.addEventListener('mousemove', (e) => {
            const rect = btn.getBoundingClientRect();
            const x = e.clientX - rect.left - rect.width / 2;
            const y = e.clientY - rect.top - rect.height / 2;
            btn.style.transform = `translate(${x * 0.15}px, ${y * 0.15}px) scale(1.03)`;
        });
        btn.addEventListener('mouseleave', () => { btn.style.transform = ''; });
    });

    initDestCardEffects();
}

/* --- Floating Petals --- */
function initPetals() {
    const container = document.getElementById('petalsContainer');
    if (!container || REDUCED_MOTION) return;
    const colors = ['#5ba4c9', '#89c4e1', '#c9a84c', '#3d8ab3', '#e8d590', '#4a93b8', '#d4b44a'];

    function createPetal() {
        if (document.hidden || container.childElementCount > 14) return;
        const petal = document.createElement('div');
        petal.classList.add('petal');
        petal.style.left = Math.random() * 100 + '%';
        petal.style.background = colors[Math.floor(Math.random() * colors.length)];
        petal.style.animationDuration = (8 + Math.random() * 12) + 's';
        petal.style.animationDelay = Math.random() * 4 + 's';
        petal.style.width = (8 + Math.random() * 10) + 'px';
        petal.style.height = (10 + Math.random() * 12) + 'px';
        container.appendChild(petal);
        setTimeout(() => petal.remove(), 22000);
    }

    setInterval(createPetal, 2000);
    for (let i = 0; i < 8; i++) setTimeout(createPetal, i * 500);
}

/* --- Navbar (incl. accessible mobile menu) --- */
function initNavbar() {
    const navbar = document.getElementById('navbar');
    const toggle = document.getElementById('navToggle');
    const links = document.getElementById('navLinks');
    if (!navbar || !toggle || !links) return;

    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'navLinks');

    window.addEventListener('scroll', () => {
        navbar.classList.toggle('scrolled', window.scrollY > 50);
    }, { passive: true });

    const setOpen = (open) => {
        toggle.classList.toggle('active', open);
        links.classList.toggle('open', open);
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        document.body.classList.toggle('nav-open', open);
    };

    toggle.addEventListener('click', () => setOpen(!links.classList.contains('open')));
    links.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && links.classList.contains('open')) { setOpen(false); toggle.focus(); }
    });
    document.addEventListener('click', (e) => {
        if (links.classList.contains('open') && !navbar.contains(e.target)) setOpen(false);
    });
    window.addEventListener('resize', TBP.debounce(() => { if (window.innerWidth > 1240) setOpen(false); }, 150));
}

/* --- Stat Counter Animation --- */
function initStatCounter() {
    const stats = document.querySelectorAll('.stat-number');
    if (!stats.length) return;
    const finish = () => stats.forEach(s => { s.textContent = s.dataset.target; });
    if (REDUCED_MOTION || !('IntersectionObserver' in window)) { finish(); return; }
    let animated = false;
    const observer = new IntersectionObserver((entries) => {
        if (!entries[0].isIntersecting || animated) return;
        animated = true;
        observer.disconnect();
        stats.forEach(stat => {
            const target = parseInt(stat.dataset.target, 10);
            let current = 0;
            const increment = target / 60;
            const timer = setInterval(() => {
                current += increment;
                if (current >= target) { stat.textContent = target; clearInterval(timer); }
                else stat.textContent = Math.floor(current);
            }, 30);
        });
    }, { threshold: 0.5 });
    observer.observe(stats[0].closest('.hero-stats') || stats[0]);
}

/* ============================================
   DREAM TRIP QUIZ (bilingual results)
   ============================================ */
let quizAnswers = {};
let currentStep = 1;
let quizBusy = false;

function selectQuizOption(btn) {
    if (quizBusy) return;
    const step = btn.closest('.quiz-step');
    const stepNum = parseInt(step.dataset.step, 10);
    step.querySelectorAll('.quiz-option').forEach(o => { o.classList.remove('selected'); o.setAttribute('aria-pressed', 'false'); });
    btn.classList.add('selected');
    btn.setAttribute('aria-pressed', 'true');
    quizAnswers[stepNum] = btn.dataset.value;
    quizBusy = true;

    setTimeout(() => {
        quizBusy = false;
        if (stepNum < 4) {
            step.classList.remove('active');
            currentStep = stepNum + 1;
            const next = document.querySelector(`.quiz-step[data-step="${currentStep}"]`);
            next.classList.add('active');
            const firstOpt = next.querySelector('.quiz-option');
            if (firstOpt) firstOpt.focus({ preventScroll: true });
            document.getElementById('quizProgress').style.width = ((currentStep - 1) / 4 * 100) + '%';
        } else {
            document.getElementById('quizProgress').style.width = '100%';
            step.classList.remove('active');
            showQuizResult();
        }
    }, 400);
}

function showQuizResult() {
    const result = getRecommendation(quizAnswers);
    const he = isHe();
    const name = he ? result.he.name : result.name;
    const desc = he ? result.he.description : result.description;
    document.getElementById('resultContent').innerHTML = `
        <div class="result-destination" aria-hidden="true">${result.emoji}</div>
        <div class="result-name">${TBP.esc(name)}</div>
        <p class="result-desc">${TBP.esc(desc)}</p>`;

    const waText = he
        ? `היי פטל! השאלון באתר המליץ לי על ${name} — אשמח לשמוע עוד ולקבל הצעה 😊`
        : `Hi! The quiz recommended ${name} for me. I'd love to learn more!`;
    document.getElementById('resultWhatsApp').href = TBP.waLink(waText);
    const quoteBtn = document.getElementById('resultQuote');
    if (quoteBtn) quoteBtn.dataset.dest = name;

    const resultDiv = document.getElementById('quizResult');
    resultDiv.style.display = 'block';
    const heading = resultDiv.querySelector('h3');
    if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
    trackEvent('quiz_complete', { destination: result.key, vibe: quizAnswers[1], climate: quizAnswers[2], companions: quizAnswers[3], budget: quizAnswers[4] });
}

function resetQuiz() {
    quizAnswers = {};
    currentStep = 1;
    document.getElementById('quizResult').style.display = 'none';
    document.querySelectorAll('.quiz-step').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.quiz-option').forEach(o => { o.classList.remove('selected'); o.setAttribute('aria-pressed', 'false'); });
    const first = document.querySelector('.quiz-step[data-step="1"]');
    first.classList.add('active');
    document.getElementById('quizProgress').style.width = '0%';
    const opt = first.querySelector('.quiz-option');
    if (opt) opt.focus({ preventScroll: true });
}

function getRecommendation(answers) {
    const destinations = [
        { key: 'maldives', name: 'Maldives', emoji: '🏝️', vibes: ['relax', 'romance'], climates: ['tropical'], companions: ['couple'], budgets: ['premium', 'luxury'], description: 'Crystal-clear waters, overwater villas, and endless romance. The Maldives is your ultimate paradise for relaxation and luxury.',
            he: { name: 'האיים המלדיביים', description: 'מים צלולים, וילות מעל המים ורומנטיקה בלי סוף. המלדיביים הם גן עדן של מנוחה ויוקרה.' } },
        { key: 'bali', name: 'Bali, Indonesia', emoji: '🌴', vibes: ['relax', 'adventure', 'culture'], climates: ['tropical'], companions: ['couple', 'solo', 'friends'], budgets: ['budget', 'mid'], description: 'Lush temples, stunning rice terraces, world-class surfing, and vibrant nightlife. Bali offers the perfect mix of adventure and serenity.',
            he: { name: 'באלי, אינדונזיה', description: 'מקדשים ירוקים, טרסות אורז מרהיבות, גלישה ברמה עולמית וחיי לילה תוססים — השילוב המושלם של הרפתקה ושלווה.' } },
        { key: 'paris', name: 'Paris, France', emoji: '🗼', vibes: ['romance', 'culture'], climates: ['mild', 'cool'], companions: ['couple', 'solo'], budgets: ['mid', 'premium'], description: 'The city of love, art, and incredible cuisine. Paris enchants with its timeless beauty, world-class museums, and romantic ambiance.',
            he: { name: 'פריז, צרפת', description: 'עיר האהבה, האמנות והקולינריה. פריז מקסימה ביופיה הנצחי, במוזיאונים המופלאים ובאווירה הרומנטית.' } },
        { key: 'santorini', name: 'Santorini, Greece', emoji: '🏛️', vibes: ['romance', 'relax'], climates: ['mild', 'tropical'], companions: ['couple'], budgets: ['mid', 'premium'], description: 'Blue-domed churches, breathtaking caldera views, and legendary sunsets. Santorini is pure Mediterranean magic.',
            he: { name: 'סנטוריני, יוון', description: 'כנסיות עם כיפות כחולות, נופי קלדרה עוצרי נשימה ושקיעות אגדיות — קסם ים-תיכוני טהור.' } },
        { key: 'dubai', name: 'Dubai, UAE', emoji: '🌆', vibes: ['adventure', 'romance'], climates: ['tropical'], companions: ['couple', 'friends', 'family'], budgets: ['premium', 'luxury'], description: 'Futuristic skylines, luxury shopping, desert safaris, and incredible dining. Dubai is where modern extravagance meets Arabian heritage.',
            he: { name: 'דובאי', description: 'קו רקיע עתידני, קניות יוקרה, ספארי במדבר ואוכל מעולה — המקום שבו הפאר המודרני פוגש את המורשת הערבית.' } },
        { key: 'rome', name: 'Rome, Italy', emoji: '🏟️', vibes: ['culture'], climates: ['mild'], companions: ['couple', 'solo', 'friends'], budgets: ['budget', 'mid'], description: 'Ancient ruins, Renaissance art, and the best pasta you\'ll ever taste. Rome is a living museum of Western civilization.',
            he: { name: 'רומא, איטליה', description: 'חורבות עתיקות, אמנות הרנסנס והפסטה הכי טובה שתטעמו. רומא היא מוזיאון חי.' } },
        { key: 'swiss_alps', name: 'Swiss Alps', emoji: '🏔️', vibes: ['adventure'], climates: ['cold', 'cool'], companions: ['couple', 'friends', 'family'], budgets: ['premium', 'luxury'], description: 'Majestic mountain peaks, charming villages, and world-class skiing. The Swiss Alps are the ultimate winter wonderland.',
            he: { name: 'האלפים השווייצריים', description: 'פסגות מלכותיות, כפרים ציוריים וסקי ברמה עולמית — ארץ הפלאות של החורף.' } },
        { key: 'tokyo', name: 'Tokyo, Japan', emoji: '🗾', vibes: ['culture', 'adventure'], climates: ['mild', 'cool'], companions: ['solo', 'friends'], budgets: ['mid', 'premium'], description: 'Where ancient tradition meets cutting-edge technology. Tokyo dazzles with its temples, incredible food, and endless energy.',
            he: { name: 'טוקיו, יפן', description: 'מסורת עתיקה פוגשת טכנולוגיה חדשנית — מקדשים, אוכל מדהים ואנרגיה שלא נגמרת.' } },
        { key: 'iceland', name: 'Iceland', emoji: '🌋', vibes: ['adventure'], climates: ['cold'], companions: ['solo', 'couple', 'friends'], budgets: ['mid', 'premium'], description: 'Northern lights, volcanic landscapes, geothermal hot springs, and waterfalls. Iceland is nature\'s most dramatic masterpiece.',
            he: { name: 'איסלנד', description: 'זוהר צפוני, נופים געשיים, מעיינות חמים ומפלים — יצירת המופת הדרמטית של הטבע.' } },
        { key: 'thailand', name: 'Thailand', emoji: '🐘', vibes: ['relax', 'adventure', 'culture'], climates: ['tropical'], companions: ['solo', 'friends', 'family'], budgets: ['budget'], description: 'Golden temples, tropical islands, street food paradise, and warm hospitality. Thailand offers incredible value and unforgettable experiences.',
            he: { name: 'תאילנד', description: 'מקדשים מוזהבים, איים טרופיים, גן עדן של אוכל רחוב ואירוח חם — חוויות בלתי נשכחות בתמורה מצוינת.' } },
        { key: 'barcelona', name: 'Barcelona, Spain', emoji: '🎭', vibes: ['culture', 'relax'], climates: ['mild'], companions: ['friends', 'solo', 'couple'], budgets: ['budget', 'mid'], description: 'Gaudi\'s architecture, Mediterranean beaches, tapas bars, and vibrant nightlife. Barcelona is a feast for all senses.',
            he: { name: 'ברצלונה, ספרד', description: 'האדריכלות של גאודי, חופי הים התיכון, ברים של טאפאס וחיי לילה תוססים — חגיגה לכל החושים.' } },
        { key: 'new_zealand', name: 'New Zealand', emoji: '🌿', vibes: ['adventure'], climates: ['cool', 'mild'], companions: ['couple', 'friends', 'solo'], budgets: ['premium', 'luxury'], description: 'Dramatic fjords, lush forests, and adrenaline-pumping activities. New Zealand is the adventure capital of the world.',
            he: { name: 'ניו זילנד', description: 'פיורדים דרמטיים, יערות עבותים ופעילויות אדרנלין — בירת ההרפתקאות של העולם.' } },
        { key: 'cancun', name: 'Cancun, Mexico', emoji: '🏖️', vibes: ['relax'], climates: ['tropical'], companions: ['friends', 'family', 'couple'], budgets: ['budget', 'mid'], description: 'White sand beaches, all-inclusive resorts, Mayan ruins, and crystal-clear cenotes. Cancun is the perfect beach getaway.',
            he: { name: 'קנקון, מקסיקו', description: 'חופים לבנים, אתרי נופש הכול כלול, חורבות מאיה וסנוטים צלולים — חופשת החוף המושלמת.' } },
        { key: 'kenya', name: 'Kenya Safari', emoji: '🦁', vibes: ['adventure'], climates: ['tropical', 'mild'], companions: ['couple', 'family'], budgets: ['premium', 'luxury'], description: 'Witness the Great Migration, spot the Big Five, and experience the raw beauty of the African savanna.',
            he: { name: 'ספארי בקניה', description: 'הנדידה הגדולה, "החמישייה הגדולה" והיופי הפראי של הסוואנה האפריקאית.' } },
        { key: 'lapland', name: 'Lapland, Finland', emoji: '🎅', vibes: ['adventure', 'romance'], climates: ['cold'], companions: ['family', 'couple'], budgets: ['premium'], description: 'Northern lights, husky safaris, glass igloos, and Santa\'s village. Lapland is a magical winter fairy tale come true.',
            he: { name: 'לפלנד, פינלנד', description: 'זוהר צפוני, מזחלות האסקי, איגלו זכוכית והכפר של סנטה — אגדת חורף קסומה.' } },
    ];

    const scored = destinations.map(dest => {
        let score = 0;
        if (dest.vibes.includes(answers[1])) score += 3;
        if (dest.climates.includes(answers[2])) score += 3;
        if (dest.companions.includes(answers[3])) score += 2;
        if (dest.budgets.includes(answers[4])) score += 2;
        score += Math.random() * 0.5; // tie-breaker so equal matches vary
        return { ...dest, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0];
}

/* ============================================
   BUDGET CALCULATOR
   ============================================ */
function calculateBudget() {
    const region = document.getElementById('calcRegion').value;
    const travelers = parseInt(document.getElementById('calcTravelers').value, 10);
    const days = parseInt(document.getElementById('calcDays').value, 10);
    const hotel = document.getElementById('calcHotel').value;
    const activities = document.getElementById('calcActivities').value;

    document.getElementById('travelersValue').textContent = travelers;
    document.getElementById('daysValue').textContent = days;

    const flightPrices = { europe: 450, asia: 650, americas: 700, africa: 600, oceania: 900, middleeast: 350 };
    const hotelPrices = {
        budget: { europe: 60, asia: 30, americas: 50, africa: 40, oceania: 70, middleeast: 50 },
        mid: { europe: 120, asia: 70, americas: 100, africa: 80, oceania: 140, middleeast: 100 },
        premium: { europe: 220, asia: 140, americas: 200, africa: 160, oceania: 260, middleeast: 180 },
        luxury: { europe: 400, asia: 250, americas: 350, africa: 300, oceania: 450, middleeast: 350 }
    };
    const activityPrices = {
        light: { europe: 20, asia: 10, americas: 15, africa: 20, oceania: 25, middleeast: 15 },
        moderate: { europe: 50, asia: 25, americas: 40, africa: 45, oceania: 55, middleeast: 35 },
        full: { europe: 90, asia: 50, americas: 70, africa: 80, oceania: 100, middleeast: 60 }
    };
    const foodPrices = { europe: 45, asia: 20, americas: 35, africa: 25, oceania: 50, middleeast: 30 };

    // One room per 2 travelers (the old formula priced a single room for any group size).
    const rooms = Math.ceil(travelers / 2);
    const flights = flightPrices[region] * travelers;
    const hotels = hotelPrices[hotel][region] * days * rooms;
    const actCost = activityPrices[activities][region] * days * travelers;
    const food = foodPrices[region] * days * travelers;
    const total = flights + hotels + actCost + food;
    const perPerson = Math.round(total / travelers);
    const fmt = n => '$' + n.toLocaleString('en-US');

    document.getElementById('calcTotal').textContent = fmt(total);
    document.getElementById('calcPerPerson').textContent = fmt(perPerson);
    document.getElementById('breakFlights').textContent = fmt(flights);
    document.getElementById('breakHotels').textContent = fmt(hotels);
    document.getElementById('breakActivities').textContent = fmt(actCost);
    document.getElementById('breakFood').textContent = fmt(food);

    const cta = document.querySelector('.calc-cta');
    if (cta) {
        const regionSel = document.getElementById('calcRegion');
        const regionName = regionSel.options[regionSel.selectedIndex].textContent.trim();
        cta.href = TBP.waLink(isHe()
            ? `היי פטל! השתמשתי במחשבון התקציב: ${regionName}, ${travelers} מטיילים, ${days} ימים — הערכה של ${fmt(total)}. אשמח להצעת מחיר מדויקת 🙏`
            : `Hi! I used the budget planner: ${regionName}, ${travelers} travelers, ${days} days — estimate ${fmt(total)}. Could you send me an exact quote?`);
    }
}

/* ============================================
   TESTIMONIAL SLIDER (pause on hover/focus, swipe, dots)
   ============================================ */
let testimonialIndex = 0;
const Slider = {
    timer: null,
    paused: false,

    track() { return document.getElementById('testimonialTrack'); },
    count() { const t = this.track(); return t ? t.children.length : 0; },

    init() {
        const slider = document.getElementById('testimonialSlider');
        if (!slider) return;
        slider.setAttribute('aria-roledescription', 'carousel');
        slider.addEventListener('mouseenter', () => { this.paused = true; });
        slider.addEventListener('mouseleave', () => { this.paused = false; });
        slider.addEventListener('focusin', () => { this.paused = true; });
        slider.addEventListener('focusout', () => { this.paused = false; });
        slider.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); slideTestimonial(1); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); slideTestimonial(-1); }
        });
        let startX = null;
        slider.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; this.paused = true; }, { passive: true });
        slider.addEventListener('touchend', (e) => {
            if (startX === null) return;
            const dx = e.changedTouches[0].clientX - startX;
            startX = null;
            this.paused = false;
            if (Math.abs(dx) > 45) slideTestimonial(dx < 0 ? 1 : -1);
        });
        this.reset();
        this.start();
    },

    reset() {
        testimonialIndex = 0;
        this.renderDots();
        this.go(0);
    },

    renderDots() {
        const slider = document.getElementById('testimonialSlider');
        if (!slider) return;
        let dots = slider.querySelector('.testimonial-dots');
        if (!dots) {
            dots = document.createElement('div');
            dots.className = 'testimonial-dots';
            slider.appendChild(dots);
        }
        const n = this.count();
        dots.innerHTML = '';
        for (let i = 0; i < n; i++) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'testimonial-dot';
            b.setAttribute('aria-label', TBP.t(`ביקורת ${i + 1} מתוך ${n}`, `Review ${i + 1} of ${n}`));
            b.addEventListener('click', () => { this.go(i); this.start(); });
            dots.appendChild(b);
        }
    },

    go(i) {
        const track = this.track();
        const n = this.count();
        if (!track || !n) return;
        testimonialIndex = ((i % n) + n) % n;
        track.style.transform = `translateX(-${testimonialIndex * 100}%)`;
        Array.prototype.forEach.call(track.children, (card, k) => {
            card.setAttribute('aria-hidden', k === testimonialIndex ? 'false' : 'true');
        });
        document.querySelectorAll('.testimonial-dot').forEach((d, k) => {
            d.classList.toggle('active', k === testimonialIndex);
            d.setAttribute('aria-current', k === testimonialIndex ? 'true' : 'false');
        });
    },

    start() {
        clearInterval(this.timer);
        if (REDUCED_MOTION) return;
        this.timer = setInterval(() => {
            if (!this.paused && !document.hidden) this.go(testimonialIndex + 1);
        }, 7000);
    }
};

function slideTestimonial(dir) {
    Slider.go(testimonialIndex + dir);
    Slider.start(); // restart the auto-advance after a manual move
}

/* ============================================
   SMART CHATBOT (AI with rule-based fallback)
   ============================================ */

const WHATSAPP_LINK = 'https://wa.me/' + TBP.waNumber;
const BOOKING_FORM = '#trip-form';

const chatbotKnowledge = {
    greetings: [
        "Hello! Welcome to Travel By Petal! I'm Petal, your travel assistant. How can I help you plan your next trip?",
        "Hi there! Anyone can book online, but when you want a real professional handling your trip — that's where I come in. How can I help?",
        "Welcome! I'm Petal, your personal travel guide. Whether you need just flights or a full day-by-day itinerary, I'm here to help!"
    ],
    destinations: {
        dubai: "Dubai is incredible! Desert safaris, luxury shopping, Burj Khalifa, and amazing dining. Best Nov-Mar. I can book flights, hotels, transfers, and attractions. You can also <a href='https://tic.dubai.co.il/?sld=625' target='_blank' rel='noopener' style='color:var(--primary);font-weight:600'>browse Dubai attractions here</a> (Hebrew, Shekels, Tashlumim!).",
        india: "India is a life-changing experience! Taj Mahal, Kerala backwaters, Rajasthan palaces, and incredible food. Best Oct-Mar. I can plan your full itinerary day by day. Want me to help?",
        athens: "Athens is where history comes alive! Acropolis, Parthenon, Greek islands, and amazing tavernas. Best Apr-Jun or Sep-Oct. I can handle flights, hotels, tours — everything!",
        rome: "Rome is a living museum! Colosseum, Vatican, Trastevere food walks, and the Amalfi Coast nearby. Best Apr-Jun or Sep-Oct. Want me to plan your trip?",
        barcelona: "Barcelona is vibrant! Gaudi's architecture, beaches, tapas, and nightlife. Best May-Jun or Sep-Oct. I can book everything from flights to guided tours!",
        london: "London is a classic! Big Ben, Tower of London, West End shows, and incredible food markets. Best May-Sep. Let me plan your perfect London trip!",
        vietnam: "Vietnam is exotic and amazing! Ha Long Bay, Hanoi, Ho Chi Minh City, and Mekong Delta. Best Feb-Apr or Oct-Dec. I can create a full itinerary for you!",
        greece: "Greece is stunning! Athens, Santorini, Mykonos, and Crete. I can arrange island-hopping, flights, ferries, and hotels. Where in Greece interests you?",
        italy: "Italy is perfect! Rome, Venice, Amalfi Coast, and Tuscany. I can plan a full itinerary with trains, restaurants, and tours. Where would you like to go?",
    },
    topics: {
        service: "I offer two main services: <br><br><strong>1. A La Carte Booking</strong> — I book exactly what you need: flights, hotels, airport transfers, trains, cruises, restaurants, guided tours, excursions, or car rental.<br><br><strong>2. Full Itinerary Planning</strong> — Your entire trip planned day by day, every detail organized so you just enjoy!<br><br>Which sounds right for you?",
        book: "I can book: flights, hotels, airport transfers, trains, cruises, restaurants, guided day tours, excursions, and car rental. Tell me what you need or <a href='" + BOOKING_FORM + "' class='chat-form-link' style='color:var(--primary);font-weight:600'>fill out our trip form</a>!",
        itinerary: "I create full day-by-day itineraries! Every morning, afternoon, and evening planned out. All bookings, logistics, and timing handled. You just show up and enjoy. Want to get started?",
        honeymoon: "Congratulations! I specialize in romantic honeymoon trips! I'll plan every detail — surprise dinners, spa packages, room upgrades. What's your dream destination?",
        family: "Family trips are my specialty! I recommend Dubai, Barcelona, London, and Rome for families. I handle kid-friendly activities, family rooms, and smooth logistics. How many are traveling?",
        adventure: "For adventure seekers, I recommend Vietnam, India, and Dubai! From Ha Long Bay cruises to desert safaris — I'll plan every exciting day. What kind of adventure excites you?",
        budget: "I find the best value for every budget! Tell me your destination and budget range, and I'll put together a package that works. Or use our <a href='#calculator' style='color:var(--primary);font-weight:600'>Budget Planner</a>!",
        flights: "I search across all airlines to find the best flights for you. Business class upgrades available too! Where are you flying?",
        hotels: "I can find and book the perfect hotel for you! Or if you prefer to browse yourself, try our <a href='https://www.zenhotels.com/?cur=ILS&lang=he&partner_extra=Website&partner_slug=108573.affiliate.3022' target='_blank' rel='noopener' style='color:var(--primary);font-weight:600'>hotel search tool</a> (Hebrew, Shekels).",
        transfer: "I book airport transfers, trains, and car rentals worldwide. Door-to-door logistics so you never have to worry. What's your destination?",
        cruise: "I can book cruises of all kinds — Mediterranean, Caribbean, river cruises, and more! What region interests you?",
        restaurant: "I book restaurants at your destination — from local gems to Michelin-starred dining. Just tell me your destination and preferences!",
        tour: "I arrange guided day tours and excursions worldwide! Or you can browse tours yourself on <a href='https://www.getyourguide.com/?partner_id=BGGPE3N&utm_medium=online_publisher' target='_blank' rel='noopener' style='color:var(--primary);font-weight:600'>GetYourGuide</a>.",
        car: "I book car rentals at competitive rates worldwide. Manual or automatic, pick up at the airport or hotel. Where do you need a car?",
        train: "I book train tickets across Europe and Asia — including high-speed trains! Planning a rail trip?",
        visa: "Visa requirements depend on your passport and destination. As Israeli passport holders, many countries offer visa-free entry. Tell me your destination and I'll check for you!",
        insurance: "I always recommend travel insurance! I can help you find affordable plans that cover cancellation, medical emergencies, and lost luggage.",
        price: "Prices vary based on destination, dates, and preferences. Fill out our <a href='" + BOOKING_FORM + "' class='chat-form-link' style='color:var(--primary);font-weight:600'>trip request form</a> and I'll send you a personalized quote!",
        why: "Anyone can book online — but when something goes wrong, that's when you really need a travel agent. Someone who knows all the laws and regulations. Think of it like eating at a restaurant — you can cook at home, but sometimes you want a professional to handle it. I'm with you every step of the way!",
    },
    fallback: [
        "Great question! I'd love to help you personally. Chat with me on WhatsApp or <a href='" + BOOKING_FORM + "' class='chat-form-link' style='color:var(--primary);font-weight:600'>fill out our trip form</a>!",
        "I want to give you the perfect answer! Let's continue on WhatsApp or you can <a href='" + BOOKING_FORM + "' class='chat-form-link' style='color:var(--primary);font-weight:600'>submit a trip request</a>.",
        "Interesting! Let me help you with that. Would you like to chat on WhatsApp or <a href='" + BOOKING_FORM + "' class='chat-form-link' style='color:var(--primary);font-weight:600'>fill out our form</a>?"
    ]
};

let __chatbotIsOpen = false;
let __chatbotInited = false;
let __chatOpenTracked = false;
let __chatWarmed = false;
let chatBusy = false;
let chatLang = 'he';
let chatHistory = []; // AI conversation history

function chatGreeting() {
    if (chatLang === 'he' && typeof hebrewChatbot !== 'undefined') {
        addBotMessage(hebrewChatbot.greetings[Math.floor(Math.random() * hebrewChatbot.greetings.length)]);
        showQuickReplies(hebrewChatbot.quickReplies);
    } else {
        addBotMessage(chatbotKnowledge.greetings[Math.floor(Math.random() * chatbotKnowledge.greetings.length)]);
        showQuickReplies(['Popular destinations', 'What services?', 'Full itinerary', 'Get a quote']);
    }
}

// Wake the AI server early (free hosting sleeps when idle) so the first answer is fast.
function warmUpChatServer() {
    if (__chatWarmed || !TBP.config.CHAT_API_URL) return;
    __chatWarmed = true;
    try {
        const base = TBP.config.CHAT_API_URL.replace(/\/api\/chat\/?$/, '/');
        fetch(base, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});
    } catch (e) { /* ignore */ }
}

function __chatbotOpen() {
    const win = document.getElementById('chatbotWindow');
    const toggle = document.getElementById('chatbotToggle');
    if (!win || !toggle) return;
    __chatbotIsOpen = true;
    win.classList.add('open');
    win.setAttribute('aria-hidden', 'false');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', TBP.t('סגירת הצ׳אט', 'Close chat'));
    const iconOpen = toggle.querySelector('.chatbot-icon-open');
    const iconClose = toggle.querySelector('.chatbot-icon-close');
    if (iconOpen) iconOpen.style.display = 'none';
    if (iconClose) iconClose.style.display = 'block';
    const badge = document.getElementById('chatbotBadge');
    if (badge) badge.style.display = 'none';
    const messages = document.getElementById('chatbotMessages');
    if (messages && messages.children.length === 0) setTimeout(chatGreeting, 200);
    const input = document.getElementById('chatbotInput');
    if (input && window.innerWidth > 768) setTimeout(() => input.focus(), 350);
    warmUpChatServer();
    if (!__chatOpenTracked) { __chatOpenTracked = true; trackEvent('chat_open'); }
}

function __chatbotClose() {
    const win = document.getElementById('chatbotWindow');
    const toggle = document.getElementById('chatbotToggle');
    if (!win || !toggle) return;
    __chatbotIsOpen = false;
    win.classList.remove('open');
    win.setAttribute('aria-hidden', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', TBP.t('פתיחת צ׳אט עם העוזרת', 'Open chat assistant'));
    const iconOpen = toggle.querySelector('.chatbot-icon-open');
    const iconClose = toggle.querySelector('.chatbot-icon-close');
    if (iconOpen) iconOpen.style.display = 'block';
    if (iconClose) iconClose.style.display = 'none';
}

window.toggleChatbot = function () {
    if (__chatbotIsOpen) __chatbotClose(); else __chatbotOpen();
};

function initChatbot() {
    if (__chatbotInited) return;
    __chatbotInited = true;
    const toggle = document.getElementById('chatbotToggle');
    const win = document.getElementById('chatbotWindow');
    const input = document.getElementById('chatbotInput');
    const sendBtn = document.getElementById('chatbotSend');
    if (!toggle || !win) return;
    win.setAttribute('aria-hidden', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'chatbotWindow');
    if (sendBtn) sendBtn.addEventListener('click', handleUserMessage);
    if (input) {
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); handleUserMessage(); }
        });
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && __chatbotIsOpen) { __chatbotClose(); toggle.focus(); }
    });
    // Links inside chat answers that point at the form: close the chat on mobile and scroll.
    document.getElementById('chatbotMessages').addEventListener('click', (e) => {
        const a = e.target.closest('a[href^="#"]');
        if (!a) return;
        const target = document.querySelector(a.getAttribute('href'));
        if (target) {
            e.preventDefault();
            if (window.innerWidth <= 768) __chatbotClose();
            target.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
        }
    });
}

function switchChatbotLanguage(lang) {
    chatLang = lang === 'en' ? 'en' : 'he';
    const messages = document.getElementById('chatbotMessages');
    if (messages) messages.innerHTML = '';
    clearQuickReplies();
    chatHistory = [];
    setTimeout(chatGreeting, 300);
}

function setChatBusy(busy) {
    chatBusy = busy;
    const input = document.getElementById('chatbotInput');
    const send = document.getElementById('chatbotSend');
    if (send) send.disabled = busy;
    if (input) input.setAttribute('aria-busy', busy ? 'true' : 'false');
}

function logChat(userMessage, botResponse, wasAi) {
    if (!sb) return;
    sb.from('chatbot_logs').insert({
        session_id: TBP.sessionId,
        user_message: String(userMessage).slice(0, 2000),
        bot_response: String(botResponse).replace(/<[^>]+>/g, '').slice(0, 1500),
        was_ai: !!wasAi,
        lang: chatLang,
    }).then(() => {}, () => {});
}

async function askAI(text) {
    const url = TBP.config.CHAT_API_URL;
    if (!url || !window.fetch) return null;
    const controller = window.AbortController ? new AbortController() : null;
    const timeout = setTimeout(() => controller && controller.abort(), 30000);
    const slowNote = setTimeout(() => {
        const t = document.getElementById('typingIndicator');
        if (t && !t.querySelector('.chat-typing-note')) {
            const note = document.createElement('small');
            note.className = 'chat-typing-note';
            note.textContent = TBP.t('רגע, העוזרת מתעוררת…', 'One moment, waking up…');
            t.appendChild(note);
        }
    }, 7000);
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: text,
                history: chatHistory.slice(-8).map(m => ({ role: m.role, content: String(m.content).slice(0, 1000) })),
                lang: chatLang,
            }),
            signal: controller ? controller.signal : undefined,
        });
        if (!res.ok) return null;
        const data = await res.json();
        return data && typeof data.reply === 'string' && data.reply.trim() && !data.fallback ? data.reply.trim() : null;
    } catch (e) {
        return null;
    } finally {
        clearTimeout(timeout);
        clearTimeout(slowNote);
    }
}

async function handleUserMessage() {
    if (chatBusy) return;
    const input = document.getElementById('chatbotInput');
    const text = input.value.trim().slice(0, 500);
    if (!text) return;

    addUserMessage(text);
    input.value = '';
    clearQuickReplies();
    showTyping();
    setChatBusy(true);

    const aiResponse = await askAI(text);
    removeTyping();

    if (aiResponse) {
        // Only complete user/assistant pairs go into the AI history.
        chatHistory.push({ role: 'user', content: text });
        chatHistory.push({ role: 'assistant', content: aiResponse });
        addBotText(aiResponse);
        showQuickReplies(chatLang === 'he'
            ? ['יעדים פופולריים', 'הצעת מחיר', 'וואטסאפ']
            : ['Popular destinations', 'Get a quote', 'Chat on WhatsApp']);
        logChat(text, aiResponse, true);
    } else {
        const response = chatLang === 'he' ? generateHebrewResponse(text) : generateResponse(text);
        addBotMessage(response.message);
        if (response.quickReplies) showQuickReplies(response.quickReplies);
        logChat(text, response.message, false);
    }
    setChatBusy(false);
    if (window.innerWidth > 768) input.focus();
}

function generateResponse(input) {
    const text = input.toLowerCase().trim();

    if (/^(hi|hello|hey|shalom|good (morning|afternoon|evening)|howdy|what'?s up)/i.test(text)) {
        return {
            message: chatbotKnowledge.greetings[Math.floor(Math.random() * chatbotKnowledge.greetings.length)],
            quickReplies: ['Popular destinations', 'Honeymoon packages', 'Family trips', 'Budget travel']
        };
    }
    if (/thank|thanks|toda/i.test(text)) {
        return {
            message: "You're welcome! If you need anything else, I'm here. You can also reach our team directly on WhatsApp for a personalized quote!",
            quickReplies: ['Chat on WhatsApp', 'More destinations', 'Budget planner']
        };
    }
    if (/whatsapp|contact|human|agent|real person|speak|call|phone|talk to/i.test(text)) {
        return {
            message: `Of course! You can reach our travel expert directly on WhatsApp: <a href="${WHATSAPP_LINK}?text=Hi!%20I'd%20like%20to%20plan%20a%20trip!" target="_blank" rel="noopener" style="color:#25D366;font-weight:600">Click here to chat on WhatsApp</a>. We typically respond within 15 minutes!`,
            quickReplies: ['Back to destinations', 'Tell me about prices']
        };
    }
    for (const [key, response] of Object.entries(chatbotKnowledge.destinations)) {
        if (text.includes(key)) {
            return { message: response, quickReplies: ['Chat on WhatsApp', 'Other destinations', 'Budget planner', 'Tell me more'] };
        }
    }
    const aliases = {
        greek: 'greece', mykonos: 'greece', santorini: 'greece', crete: 'greece',
        uae: 'dubai', emirates: 'dubai',
        italian: 'italy', venice: 'italy', amalfi: 'italy', tuscany: 'italy', florence: 'italy',
        spanish: 'barcelona', spain: 'barcelona', gaudi: 'barcelona',
        british: 'london', england: 'london', uk: 'london',
        vietnamese: 'vietnam', hanoi: 'vietnam', saigon: 'vietnam',
        indian: 'india', delhi: 'india', mumbai: 'india', goa: 'india', rajasthan: 'india', taj: 'india', kerala: 'india',
        acropolis: 'athens', parthenon: 'athens',
        colosseum: 'rome', vatican: 'rome',
    };
    for (const [alias, dest] of Object.entries(aliases)) {
        if (new RegExp('\\b' + alias + '\\b').test(text)) {
            return { message: chatbotKnowledge.destinations[dest], quickReplies: ['Chat on WhatsApp', 'Other destinations', 'Budget planner'] };
        }
    }
    for (const [key, response] of Object.entries(chatbotKnowledge.topics)) {
        if (text.includes(key)) {
            return { message: response, quickReplies: ['Chat on WhatsApp', 'Popular destinations', 'Budget planner'] };
        }
    }
    if (/beach|sea|ocean|swim|sun|tan/i.test(text)) {
        return {
            message: "Love the beach vibes! Our top beach destinations: Maldives (luxury paradise), Bali (tropical adventure), Santorini (romantic sunsets), and Cancun (fun & affordable). Which sounds like your style?",
            quickReplies: ['Maldives', 'Bali', 'Santorini', 'Chat on WhatsApp']
        };
    }
    if (/ski|snow|winter|cold|mountain/i.test(text)) {
        return {
            message: "Winter wonderland lover! We recommend: Swiss Alps (world-class skiing), Lapland Finland (Northern Lights & Santa's village), Iceland (dramatic landscapes), and Austrian Alps. Shall I get you a quote?",
            quickReplies: ['Swiss Alps', 'Iceland', 'Chat on WhatsApp']
        };
    }
    if (/food|culinar|eat|restaurant|cuisine/i.test(text)) {
        return {
            message: "A foodie trip — excellent choice! Top destinations for food lovers: Italy (pasta & pizza perfection), Japan (sushi & ramen heaven), Thailand (street food paradise), and Spain (tapas galore). Which cuisine excites you most?",
            quickReplies: ['Italy', 'Japan', 'Thailand', 'Chat on WhatsApp']
        };
    }
    if (/cheap|affordable|deal|discount|save|special|offer/i.test(text)) {
        return {
            message: "I love finding great value! Prices depend on dates, season and availability, so the best way is a personal quote — tell me your destination, dates and budget and I'll find the best options for you. Tip: booking 2-3 months ahead usually gets better prices.",
            quickReplies: ['Get a quote', 'Budget planner', 'Chat on WhatsApp']
        };
    }
    if (/popular|recommend|suggest|best|top|where should/i.test(text)) {
        return {
            message: "Our most popular destinations right now: 1) Dubai for luxury, 2) India for adventure, 3) Athens & Rome for culture, 4) Barcelona for vibes, 5) London for classics, 6) Vietnam for exotic experiences. Which catches your eye?",
            quickReplies: ['Dubai', 'India', 'Rome', 'Barcelona', 'Vietnam']
        };
    }
    if (/what service|what do you|what can you|how do you|help me/i.test(text)) {
        return { message: chatbotKnowledge.topics.service, quickReplies: ['A la carte booking', 'Full itinerary', 'Get a quote', 'Chat on WhatsApp'] };
    }
    if (/how|what|tell me about|info|about|who/i.test(text) && /petal|you|company|agency/i.test(text)) {
        return {
            message: "Travel By Petal is based in Ra'anana, Israel. Anyone can book online, but when something goes wrong — that's when you need a real travel agent. I know all the laws and regulations, and I'm with you every step of the way. I can book flights, hotels, transfers, trains, cruises, restaurants, tours, excursions, and car rentals — or plan your full itinerary day by day!",
            quickReplies: ['What services?', 'Popular destinations', 'Chat on WhatsApp']
        };
    }
    if (/why.*agent|why.*you|why not.*myself|book.*myself|do it.*myself/i.test(text)) {
        return { message: chatbotKnowledge.topics.why, quickReplies: ['What services?', 'Popular destinations', 'Get a quote'] };
    }
    if (/location|where are you|address|ra'?anana|office/i.test(text)) {
        return {
            message: "We're based in Ra'anana, Israel! We work primarily through WhatsApp for your convenience — no need to visit an office. Reach us anytime at 054-558-1269. We serve clients worldwide!",
            quickReplies: ['Chat on WhatsApp', 'Popular destinations']
        };
    }
    if (/cancel|refund|policy/i.test(text)) {
        return {
            message: "We understand plans can change! Our cancellation policies vary by package and booking. For specific details about your booking, please reach out to our team on WhatsApp and we'll help you right away.",
            quickReplies: ['Chat on WhatsApp', 'Travel insurance']
        };
    }
    if (/book|reserve|plan|trip|vacation|holiday/i.test(text)) {
        return {
            message: "Exciting! Let's plan your perfect trip! You can either: 1) Take our Dream Trip Quiz to find your ideal destination, 2) Browse our popular destinations, or 3) Chat directly with our team on WhatsApp for a custom itinerary. What would you prefer?",
            quickReplies: ['Take the quiz', 'Popular destinations', 'Chat on WhatsApp']
        };
    }
    if (/popular destination|other destination|more destination|back to destination/i.test(text)) {
        return {
            message: "Our most popular destinations: Dubai, India, Athens, Rome, Barcelona, London, and Vietnam. I can book flights, hotels, transfers, tours — or plan your full itinerary. Which destination interests you?",
            quickReplies: ['Dubai', 'India', 'Athens', 'Rome', 'Barcelona', 'London', 'Vietnam']
        };
    }
    if (/a la carte|booking|just.*flight|just.*hotel|individual/i.test(text)) {
        return { message: chatbotKnowledge.topics.book, quickReplies: ['Full itinerary', 'Get a quote', 'Chat on WhatsApp'] };
    }
    if (/full itinerary|day by day|plan.*whole|plan.*entire|complete.*plan/i.test(text)) {
        return { message: chatbotKnowledge.topics.itinerary, quickReplies: ['Get a quote', 'Popular destinations', 'Chat on WhatsApp'] };
    }
    if (/quote|form|request|get started|start/i.test(text)) {
        return {
            message: "Fill out our quick trip request form and I'll get back to you with a personalized quote! <a href='" + BOOKING_FORM + "' class='chat-form-link' style='color:var(--primary);font-weight:600'>Click here to fill out the form</a>",
            quickReplies: ['Popular destinations', 'Chat on WhatsApp']
        };
    }
    if (/take.*quiz|quiz|find.*trip|dream trip/i.test(text)) {
        return {
            message: "Great idea! <a href='#quiz' style='color:var(--primary);font-weight:600'>Click here</a> to take the quiz. It's just 4 quick questions and I'll match you with your perfect destination!",
            quickReplies: ['Popular destinations', 'Chat on WhatsApp']
        };
    }
    if (/budget.*plan|planner|calculator|cost|estimate/i.test(text)) {
        return {
            message: "Smart thinking! Check out our Budget Planner — <a href='#calculator' style='color:var(--primary);font-weight:600'>click here</a> to estimate your trip cost with our interactive calculator.",
            quickReplies: ['Popular destinations', 'Chat on WhatsApp']
        };
    }
    if (/tell me more|more info|details/i.test(text)) {
        return {
            message: "I'd love to help with more details! What specifically are you interested in? A particular destination, type of trip, or pricing info? Or I can connect you directly with our travel expert on WhatsApp for a personalized consultation!",
            quickReplies: ['Popular destinations', 'Honeymoon packages', 'Budget travel', 'Chat on WhatsApp']
        };
    }
    if (/price|cost|how much|rate/i.test(text)) {
        return { message: chatbotKnowledge.topics.price, quickReplies: ['Budget planner', 'Chat on WhatsApp', 'Popular destinations'] };
    }
    return {
        message: chatbotKnowledge.fallback[Math.floor(Math.random() * chatbotKnowledge.fallback.length)],
        quickReplies: ['Popular destinations', 'Chat on WhatsApp', 'Take the quiz', 'Budget planner']
    };
}

// Linkify phone numbers / URLs inside TRUSTED, developer-written chat HTML only.
function linkifyChatHtml(html) {
    if (!html) return html;
    const parts = html.split(/(<a\b[^>]*>[\s\S]*?<\/a>)/gi);
    const linkifyTextSegment = (seg) => {
        seg = seg.replace(/(https?:\/\/[^\s<>")]+)/g, (url) => {
            const cleaned = url.replace(/[.,!?;:)]+$/, '');
            const trailing = url.slice(cleaned.length);
            return '<a href="' + cleaned + '" target="_blank" rel="noopener" style="color:var(--primary);font-weight:600;text-decoration:underline">' + cleaned + '</a>' + trailing;
        });
        seg = seg.replace(/(?<!\w)(\+?972[\s-]?\d[\d\s-]{6,12}\d|0\d[\s-]?\d{3}[\s-]?\d{4})(?!\w)/g, (m) => {
            return '<a href="https://wa.me/' + TBP.waPhone(m) + '" target="_blank" rel="noopener" style="color:#25D366;font-weight:600;text-decoration:underline">' + m + '</a>';
        });
        return seg;
    };
    for (let i = 0; i < parts.length; i += 2) parts[i] = linkifyTextSegment(parts[i]);
    return parts.join('');
}

function appendChatBubble(cls, html, isText) {
    const container = document.getElementById('chatbotMessages');
    const msg = document.createElement('div');
    msg.className = 'chat-message ' + cls;
    if (isText) msg.textContent = html; else msg.innerHTML = html;
    container.appendChild(msg);
    container.scrollTop = container.scrollHeight;
    return msg;
}

// Static, developer-written answers (may contain links / formatting).
function addBotMessage(html) {
    appendChatBubble('bot', linkifyChatHtml(html));
}

// Text from the AI service: ALWAYS escaped, then lightly formatted.
function addBotText(text) {
    appendChatBubble('bot', TBP.richText(text));
}

function addUserMessage(text) {
    appendChatBubble('user', text, true);
}

function showTyping() {
    const container = document.getElementById('chatbotMessages');
    const typing = document.createElement('div');
    typing.className = 'chat-typing';
    typing.id = 'typingIndicator';
    typing.setAttribute('aria-label', TBP.t('העוזרת מקלידה', 'Assistant is typing'));
    typing.innerHTML = '<span></span><span></span><span></span>';
    container.appendChild(typing);
    container.scrollTop = container.scrollHeight;
}

function removeTyping() {
    const el = document.getElementById('typingIndicator');
    if (el) el.remove();
}

function showQuickReplies(replies) {
    const container = document.getElementById('quickReplies');
    container.innerHTML = '';
    replies.forEach(text => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'quick-reply';
        btn.textContent = text;
        btn.onclick = () => {
            if (text === 'Chat on WhatsApp') {
                trackEvent('whatsapp_click', { source: 'chatbot' });
                window.open(WHATSAPP_LINK + '?text=Hi!%20I%27d%20like%20to%20plan%20a%20trip!', '_blank', 'noopener');
            } else {
                document.getElementById('chatbotInput').value = text;
                handleUserMessage();
            }
        };
        container.appendChild(btn);
    });
}

function clearQuickReplies() {
    document.getElementById('quickReplies').innerHTML = '';
}

/* --- Hebrew Chatbot Responses (rule-based fallback) --- */
function generateHebrewResponse(input) {
    const text = input.trim();
    const hc = typeof hebrewChatbot !== 'undefined' ? hebrewChatbot : null;
    if (!hc) return { message: 'שגיאה', quickReplies: [] };

    const r = hc.responses;
    const qr = hc.quickReplies;

    for (const [label, key] of Object.entries(hc.quickReplyMap)) {
        if (text === label) {
            const replies = key === 'destinations'
                ? ['דובאי', 'הודו', 'אתונה', 'רומא', 'ברצלונה', 'לונדון', 'וייטנאם']
                : key === 'services' ? ['מסלול מלא', 'הצעת מחיר', 'וואטסאפ']
                    : qr;
            return { message: r[key], quickReplies: replies };
        }
    }
    if (/^(שלום|היי|הי|בוקר טוב|ערב טוב|אהלן)/i.test(text)) {
        return { message: hc.greetings[Math.floor(Math.random() * hc.greetings.length)], quickReplies: qr };
    }
    if (/תודה|תנקיו|thanks/i.test(text)) {
        return { message: r.thanks, quickReplies: ['וואטסאפ', 'יעדים פופולריים'] };
    }
    if (/וואטסאפ|whatsapp|טלפון|צור קשר|אדם אמיתי/i.test(text)) {
        return { message: r.whatsapp, quickReplies: ['יעדים פופולריים', 'הצעת מחיר'] };
    }
    const destMap = {
        'דובאי': 'dubai', 'dubai': 'dubai',
        'הודו': 'india', 'india': 'india', 'טאג': 'india',
        'רומא': 'rome', 'rome': 'rome', 'איטליה': 'rome', 'קולוסיאום': 'rome',
        'אתונה': 'athens', 'athens': 'athens', 'יוון': 'athens', 'אקרופוליס': 'athens',
        'ברצלונה': 'barcelona', 'barcelona': 'barcelona', 'ספרד': 'barcelona',
        'לונדון': 'london', 'london': 'london', 'אנגליה': 'london',
        'וייטנאם': 'vietnam', 'vietnam': 'vietnam', 'האנוי': 'vietnam',
    };
    for (const [keyword, dest] of Object.entries(destMap)) {
        if (text.toLowerCase().includes(keyword)) {
            return { message: r[dest], quickReplies: ['וואטסאפ', 'יעדים פופולריים', 'הצעת מחיר'] };
        }
    }
    if (/AI|בוט|רובוט|אוטומט|מלאכותי|תוכנה|מחשב|אמיתי/i.test(text)) {
        return { message: 'אני העוזרת החכמה של Travel By Petal! 🌸 אני יכולה לענות על שאלות, להמליץ על יעדים, ולעזור לתכנן את הטיול שלכם. לשירות אישי ומלא, פטל עצמה זמינה בוואטסאפ! 📱', quickReplies: ['יעדים פופולריים', 'אילו שירותים?', 'וואטסאפ'] };
    }
    if (/שירות|מה את עושה|מה את מציע|עוזר|מה אפשר|עוזרת|יכולה/i.test(text)) {
        return { message: r.services, quickReplies: ['מסלול מלא', 'הצעת מחיר', 'וואטסאפ'] };
    }
    if (/מסלול|יום אחרי יום|תכנון מלא|תכנני|תכנן/i.test(text)) {
        return { message: r.itinerary, quickReplies: ['הצעת מחיר', 'יעדים פופולריים', 'וואטסאפ'] };
    }
    if (/הצעת מחיר|מחיר|כמה עולה|טופס|התחל|עלות|תקציב|זול|יקר/i.test(text)) {
        return { message: r.quote, quickReplies: ['יעדים פופולריים', 'וואטסאפ'] };
    }
    if (/יעד|לאן|פופולר|מומלץ|להמליץ|איפה|לנסוע|טיול/i.test(text)) {
        return { message: r.destinations, quickReplies: ['דובאי', 'הודו', 'רומא', 'ברצלונה', 'וייטנאם'] };
    }
    if (/מי את|על פטל|על החברה|אודות|מה זה/i.test(text)) {
        return { message: r.about, quickReplies: ['אילו שירותים?', 'יעדים פופולריים', 'וואטסאפ'] };
    }
    if (/טיסה|טיסות|לטוס|כרטיס טיסה|כרטיסי/i.test(text)) {
        return { message: 'אני מחפשת את הטיסות הכי טובות בכל חברות התעופה! ✈️ גם שדרוגים לביזנס. לאן אתם טסים?', quickReplies: ['יעדים פופולריים', 'הצעת מחיר'] };
    }
    if (/מלון|מלונות|לינה|איפה לישון|לילה|לילות|אירוח/i.test(text)) {
        return { message: 'אני מוצאת ומזמינה את המלון המושלם! 🏨 מבוטיק ועד 5 כוכבים. מה היעד שלכם?', quickReplies: ['הצעת מחיר', 'וואטסאפ'] };
    }
    if (/סיור|אטרקצי|פעילות|מה לעשות|דברים לעשות|לראות|לבקר/i.test(text)) {
        return { message: 'אני מארגנת סיורים מודרכים ואטרקציות בכל העולם! 🎫 ספרו לי מה היעד ואמליץ על חוויות מדהימות.', quickReplies: ['דובאי', 'רומא', 'ברצלונה', 'הצעת מחיר'] };
    }
    if (/ירח דבש|חתונה|רומנטי|זוג|חגיגה/i.test(text)) {
        return { message: 'מזל טוב! 💕 אני מתמחה בטיולי ירח דבש רומנטיים! אתכנן כל פרט — ארוחות ערב הפתעה, חבילות ספא, שדרוגי חדר. מה יעד החלומות שלכם?', quickReplies: ['דובאי', 'רומא', 'ברצלונה', 'הצעת מחיר'] };
    }
    if (/משפחה|ילדים|משפחתי|עם הילדים/i.test(text)) {
        return { message: 'טיולי משפחה הם ההתמחות שלי! 👨‍👩‍👧‍👦 אני ממליצה על דובאי, ברצלונה, לונדון ורומא למשפחות. כמה אתם?', quickReplies: ['דובאי', 'לונדון', 'הצעת מחיר'] };
    }
    if (/חברים|חבר|חברה|קבוצה|גדולה/i.test(text)) {
        return { message: 'טיולים עם חברים זה הכי כיף! 🎉 אני מתכננת גם לקבוצות גדולות — מסלולים מותאמים לכל החבורה. כמה אתם ולאיזה יעד?', quickReplies: ['יעדים פופולריים', 'הצעת מחיר'] };
    }
    if (/ויזה|ויזא|דרכון|אשרה|כניסה/i.test(text)) {
        return { message: 'דרישות ויזה תלויות ביעד ובדרכון שלכם. 📋 עם דרכון ישראלי, הרבה מדינות מאפשרות כניסה ללא ויזה. ספרו לי את היעד ואבדוק!', quickReplies: ['יעדים פופולריים', 'וואטסאפ'] };
    }
    if (/ביטוח|ביטוח נסיעות|כיסוי/i.test(text)) {
        return { message: 'תמיד ממליצה על ביטוח נסיעות! 🛡️ אני יכולה לעזור למצוא ביטוח במחיר טוב שמכסה ביטול, מצבים רפואיים ומזוודות אבודות.', quickReplies: ['הצעת מחיר', 'וואטסאפ'] };
    }
    if (/מזג אוויר|מזג האוויר|חם|קר|גשם|שלג|קיץ|חורף/i.test(text)) {
        return { message: 'מזג האוויר חשוב לתכנון! ☀️\n\n🏙️ דובאי: חם (נוב-מרץ הכי נעים)\n🏛️ אתונה: חם (אפר-יוני, ספט-אוק)\n🏟️ רומא: נעים (אפר-יוני, ספט-אוק)\n🎭 ברצלונה: חמים (מאי-אוק)\n🇬🇧 לונדון: מתון (מאי-ספט)\n🌴 וייטנאם: טרופי (פבר-אפר)\n\nלאן חושבים?', quickReplies: ['דובאי', 'רומא', 'ברצלונה', 'וייטנאם'] };
    }
    if (/אוכל|מסעדה|מסעדות|אוכל מקומי|טעים|בישול/i.test(text)) {
        return { message: 'אוכל זה חלק מהטיול! 🍽️ אני מזמינה מסעדות מקומיות, סיורי אוכל, וסדנאות בישול. היעדים הכי טעימים: איטליה (פסטה!), וייטנאם (פו!), הודו (קארי!), וספרד (טאפאס!). מה מעניין?', quickReplies: ['רומא', 'וייטנאם', 'ברצלונה', 'הצעת מחיר'] };
    }
    if (/חוף|ים|שחייה|בריכה|שיזוף|חופש/i.test(text)) {
        return { message: 'רוצים חוף? 🏖️ דובאי — חופים מהממים + מלונות יוקרה. ברצלונה — חוף עירוני + תרבות. וייטנאם — חופים טרופיים פרטיים. מה הסגנון שלכם?', quickReplies: ['דובאי', 'ברצלונה', 'וייטנאם'] };
    }
    if (/הרפתקה|אדרנלין|טרקים|טרק|צלילה|ספורט|אתגר/i.test(text)) {
        return { message: 'מחפשים אדרנלין? 🏔️ הודו — טרקים בהימלאיה, וייטנאם — מוטורבייקים, דובאי — סקיידייב ומדבר! אני אתכנן הרפתקה שלא תשכחו.', quickReplies: ['הודו', 'וייטנאם', 'דובאי', 'הצעת מחיר'] };
    }
    if (/תרבות|היסטוריה|מוזיאון|ארכיאולוגי|עתיק/i.test(text)) {
        return { message: 'אוהבים תרבות והיסטוריה? 🏛️ אתונה — אקרופוליס ויוון העתיקה. רומא — קולוסיאום והוותיקן. הודו — טאג\' מאהל. לונדון — מוזיאונים חינם! לאן נוסעים?', quickReplies: ['אתונה', 'רומא', 'הודו', 'לונדון'] };
    }
    if (/קניות|שופינג|לקנות|שוק|שווקים/i.test(text)) {
        return { message: 'קניות? 🛍️ דובאי — דובאי מול והשוקים. לונדון — הארודס וקמדן. ברצלונה — לה בוקריה ופסאז׳ דה גרסיה. איפה תרצו לעשות קניות?', quickReplies: ['דובאי', 'לונדון', 'ברצלונה'] };
    }
    if (/שייט|קרוז|ספינה/i.test(text)) {
        return { message: 'אני מזמינה שייטים בכל העולם! 🚢 ים תיכון, קריביים, נהרות באירופה ועוד. ספרו לי מה מעניין ואבנה לכם חבילה!', quickReplies: ['הצעת מחיר', 'וואטסאפ'] };
    }
    if (/רכב|השכרת רכב|נהיגה|לנהוג/i.test(text)) {
        return { message: 'אני מזמינה השכרת רכב בתעריפים מצוינים! 🚗 אוטומטי או ידני, איסוף משדה התעופה או מהמלון. באיזה יעד צריכים רכב?', quickReplies: ['יעדים פופולריים', 'הצעת מחיר'] };
    }
    if (/רכבת|רכבות|יורייל|קטע|תחבורה/i.test(text)) {
        return { message: 'אני מזמינה כרטיסי רכבת ברחבי אירופה ואסיה! 🚂 כולל רכבות מהירות. לאן נוסעים?', quickReplies: ['רומא', 'ברצלונה', 'לונדון', 'הצעת מחיר'] };
    }
    if (/העברה|טרנספר|משדה|לשדה|נמל תעופה/i.test(text)) {
        return { message: 'אני מזמינה העברות משדה תעופה לכל יעד! 🚐 פרטי או משותף, דלת לדלת. ספרו לי את היעד!', quickReplies: ['יעדים פופולריים', 'הצעת מחיר'] };
    }
    if (/למה|מה היתרון|למה דרך|בעצמי|לבד/i.test(text)) {
        return { message: r.about, quickReplies: ['אילו שירותים?', 'יעדים פופולריים', 'וואטסאפ'] };
    }
    if (/כשר|שבת|דתי|כשרות/i.test(text)) {
        return { message: 'אני מטפלת בכל הנושא! 🕊️ טיסות שלא בשבת, מלונות עם אוכל כשר, ומסלולים מותאמים. ספרו לי את היעד ואתאים הכול!', quickReplies: ['יעדים פופולריים', 'הצעת מחיר'] };
    }
    if (/ביטול|לבטל|החזר|שינוי|לשנות/i.test(text)) {
        return { message: 'אני מבינה שתוכניות משתנות! 📋 מדיניות הביטול תלויה בהזמנה. דברו איתי בוואטסאפ ואטפל בזה!', quickReplies: ['וואטסאפ'] };
    }
    if (/שעות|פתוח|זמינ|מתי|פועל/i.test(text)) {
        return { message: 'אני זמינה! ⏰\nא-ה: 9:00 - 18:00\nו: 9:00 - 13:00\nוואטסאפ: 054-558-1269\n\nאפשר גם להשאיר הודעה ואחזור אליכם! 😊', quickReplies: ['וואטסאפ', 'הצעת מחיר'] };
    }
    if (/סולו|לבד|יחיד|עצמי/i.test(text)) {
        return { message: 'טיול סולו זה חוויה מדהימה! 🧳 אני ממליצה על וייטנאם, הודו, וברצלונה לטיולים עצמאיים. אני אדאג שהכול יהיה מאורגן ובטוח!', quickReplies: ['וייטנאם', 'הודו', 'ברצלונה', 'הצעת מחיר'] };
    }
    if (/בטיחות|בטוח|מסוכן|סכנה/i.test(text)) {
        return { message: 'הבטיחות שלכם חשובה לי! 🛡️ אני ממליצה לבדוק את המלצות המטה לביטחון לאומי לפני כל נסיעה, ואני תמיד מעדכנת לגבי דרישות כניסה. לאיזה יעד חושבים?', quickReplies: ['יעדים פופולריים', 'וואטסאפ'] };
    }
    if (text.length > 30) {
        return { message: 'קיבלתי! 📝 זו שאלה מעולה שמצריכה תשובה מפורטת. אני רוצה לתת לכם את התשובה הכי טובה — בואו נדבר בוואטסאפ כדי שאוכל להבין בדיוק מה אתם צריכים! 💬', quickReplies: ['וואטסאפ', 'הצעת מחיר', 'יעדים פופולריים'] };
    }
    return { message: 'לא בטוחה שהבנתי 😊 אני יכולה לעזור עם:\n\n🌍 המלצות יעדים\n✈️ הזמנת טיסות ומלונות\n🗺️ תכנון מסלול מלא\n💰 הצעות מחיר\n\nמה מעניין אתכם?', quickReplies: ['יעדים פופולריים', 'אילו שירותים?', 'מסלול מלא', 'הצעת מחיר'] };
}

/* --- Travel Quotes Rotator --- */
const travelQuotes = [
    { en: '"The world is a book, and those who do not travel read only one page."', he: '"העולם הוא ספר, ומי שלא נוסע קורא רק עמוד אחד."' },
    { en: '"Travel is the only thing you buy that makes you richer."', he: '"טיול הוא הדבר היחיד שקונים ושהופך אותך לעשיר יותר."' },
    { en: '"Life is short and the world is wide."', he: '"החיים קצרים והעולם רחב."' },
    { en: '"Adventure is worthwhile in itself."', he: '"הרפתקה שווה כשלעצמה."' },
    { en: '"Not all who wander are lost."', he: '"לא כל מי שמשוטט הלך לאיבוד."' },
    { en: '"Travel far enough, you meet yourself."', he: '"סעו מספיק רחוק, ותפגשו את עצמכם."' },
    { en: '"To travel is to live."', he: '"לנסוע זה לחיות."' },
    { en: '"Collect moments, not things."', he: '"אספו רגעים, לא דברים."' },
];

let quoteIndex = 0;
function rotateQuote() {
    const el = document.getElementById('heroQuote');
    if (!el || document.hidden) return;
    el.style.opacity = '0';
    setTimeout(() => {
        quoteIndex = (quoteIndex + 1) % travelQuotes.length;
        el.textContent = isHe() ? travelQuotes[quoteIndex].he : travelQuotes[quoteIndex].en;
        el.style.opacity = '0.75';
    }, 500);
}
if (!REDUCED_MOTION) setInterval(rotateQuote, 6000);

/* ============================================
   CLIMATE BY MONTH (replaces the fake "live" weather)
   Long-term monthly averages, °C (approximate).
   ============================================ */
const CLIMATE = {
    Dubai: { he: 'דובאי', en: 'Dubai', hi: [24, 25, 29, 33, 38, 40, 41, 41, 38, 35, 30, 26], lo: [14, 15, 18, 21, 25, 28, 30, 30, 27, 23, 19, 16], wet: [] },
    Delhi: { he: 'דלהי, הודו', en: 'Delhi, India', hi: [21, 24, 30, 36, 40, 39, 35, 34, 34, 33, 28, 23], lo: [7, 10, 15, 21, 26, 28, 27, 27, 25, 19, 13, 8], wet: [7, 8, 9] },
    Athens: { he: 'אתונה', en: 'Athens', hi: [13, 14, 17, 20, 26, 31, 34, 33, 29, 24, 19, 15], lo: [7, 7, 9, 12, 16, 21, 23, 23, 20, 16, 12, 9], wet: [1, 2, 11, 12] },
    Rome: { he: 'רומא', en: 'Rome', hi: [12, 13, 16, 19, 23, 28, 31, 31, 27, 22, 16, 13], lo: [3, 4, 6, 8, 12, 16, 18, 18, 15, 11, 7, 4], wet: [10, 11, 12] },
    Barcelona: { he: 'ברצלונה', en: 'Barcelona', hi: [14, 15, 17, 19, 22, 26, 29, 29, 26, 22, 17, 15], lo: [5, 6, 8, 10, 14, 18, 21, 21, 18, 14, 9, 6], wet: [9, 10, 11] },
    London: { he: 'לונדון', en: 'London', hi: [8, 9, 12, 15, 18, 21, 24, 23, 20, 16, 11, 8], lo: [3, 3, 4, 6, 9, 12, 14, 14, 12, 9, 5, 3], wet: [10, 11, 12, 1] },
    Hanoi: { he: 'האנוי, וייטנאם', en: 'Hanoi, Vietnam', hi: [19, 20, 23, 28, 32, 33, 33, 32, 31, 29, 26, 22], lo: [14, 16, 18, 22, 25, 26, 26, 26, 25, 22, 19, 15], wet: [5, 6, 7, 8, 9] },
    Paris: { he: 'פריז', en: 'Paris', hi: [7, 9, 13, 16, 20, 23, 26, 25, 21, 16, 11, 8], lo: [3, 3, 5, 7, 11, 14, 16, 16, 13, 10, 6, 4], wet: [] },
    Bangkok: { he: 'בנגקוק', en: 'Bangkok', hi: [32, 33, 34, 35, 34, 33, 33, 32, 32, 32, 32, 31], lo: [22, 24, 26, 27, 27, 26, 26, 26, 25, 25, 24, 22], wet: [5, 6, 7, 8, 9, 10] },
    'New York': { he: 'ניו יורק', en: 'New York', hi: [4, 6, 10, 17, 22, 27, 29, 29, 25, 18, 12, 6], lo: [-3, -2, 2, 7, 12, 18, 21, 21, 17, 11, 5, 0], wet: [] },
};
const MONTHS_HE = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function initClimateWidget() {
    const monthSel = document.getElementById('weatherMonth');
    if (!monthSel) return;
    const names = isHe() ? MONTHS_HE : MONTHS_EN;
    monthSel.innerHTML = names.map((m, i) => `<option value="${i}">${m}</option>`).join('');
    monthSel.value = String(new Date().getMonth());
}

function getWeather() {
    const city = document.getElementById('weatherCity').value;
    const monthSel = document.getElementById('weatherMonth');
    const month = monthSel ? parseInt(monthSel.value, 10) : new Date().getMonth();
    const result = document.getElementById('weatherResult');
    if (!city || !CLIMATE[city]) { result.innerHTML = ''; return; }

    const c = CLIMATE[city];
    const he = isHe();
    const hi = c.hi[month], lo = c.lo[month];
    const rainy = c.wet.includes(month + 1);
    let icon, feel;
    if (rainy && hi >= 25) { icon = '🌦️'; feel = he ? 'חם ולח, עונת גשמים' : 'Hot & humid, rainy season'; }
    else if (rainy) { icon = '🌧️'; feel = he ? 'עונה גשומה יחסית' : 'Fairly rainy season'; }
    else if (hi >= 35) { icon = '🔥'; feel = he ? 'חם מאוד' : 'Very hot'; }
    else if (hi >= 27) { icon = '☀️'; feel = he ? 'חם ושמשי' : 'Hot & sunny'; }
    else if (hi >= 19) { icon = '🌤️'; feel = he ? 'נעים' : 'Pleasant'; }
    else if (hi >= 10) { icon = '⛅'; feel = he ? 'קריר' : 'Cool'; }
    else { icon = '❄️'; feel = he ? 'קר' : 'Cold'; }

    const monthName = (he ? MONTHS_HE : MONTHS_EN)[month];
    result.innerHTML = `
        <div class="weather-data">
            <div style="font-size:2.5rem" aria-hidden="true">${icon}</div>
            <div class="weather-temp">${hi}° / ${lo}°</div>
            <div class="weather-desc">${TBP.esc(feel)}</div>
            <div class="weather-details">
                <span>${he ? 'ממוצע ביום / בלילה' : 'Avg day / night'} · ${TBP.esc(he ? c.he : c.en)}, ${TBP.esc(monthName)}</span>
            </div>
        </div>`;
}

/* ============================================
   CURRENCY CONVERTER (live rates, cached, with fallback)
   ============================================ */
const FX_FALLBACK = { USD: 0.275, EUR: 0.252, GBP: 0.217, THB: 9.45, AED: 1.01, INR: 22.9, JPY: 40.5, VND: 6850 };
const FX_SYMBOLS = { USD: '$', EUR: '€', GBP: '£', THB: '฿', AED: 'د.إ', INR: '₹', JPY: '¥', VND: '₫' };
let fxRates = null;
let fxUpdated = null;
let fxLoading = null;

function loadFxRates() {
    if (fxRates) return Promise.resolve();
    if (fxLoading) return fxLoading;
    const cached = TBP.ls.get('tbp_fx');
    if (cached) {
        try {
            const c = JSON.parse(cached);
            if (c && c.rates && Date.now() - c.at < 12 * 3600 * 1000) {
                fxRates = c.rates; fxUpdated = c.updated;
                return Promise.resolve();
            }
        } catch (e) { /* ignore */ }
    }
    fxLoading = fetch('https://open.er-api.com/v6/latest/ILS')
        .then(r => r.ok ? r.json() : null)
        .then(d => {
            if (d && d.result === 'success' && d.rates) {
                fxRates = {};
                Object.keys(FX_FALLBACK).forEach(k => { if (d.rates[k]) fxRates[k] = d.rates[k]; });
                fxUpdated = d.time_last_update_unix ? d.time_last_update_unix * 1000 : Date.now();
                TBP.ls.set('tbp_fx', JSON.stringify({ rates: fxRates, updated: fxUpdated, at: Date.now() }));
            }
        })
        .catch(() => {})
        .finally(() => { fxLoading = null; });
    return fxLoading;
}

function convertCurrency() {
    const amountEl = document.getElementById('currencyAmount');
    const to = document.getElementById('currencyTo').value;
    const result = document.getElementById('currencyResult');
    const note = document.querySelector('.currency-note');
    let amount = parseFloat(amountEl.value);
    if (!isFinite(amount) || amount < 0) amount = 0;
    const rate = (fxRates && fxRates[to]) || FX_FALLBACK[to];
    const digits = (to === 'VND' || to === 'JPY') ? 0 : 2;
    const converted = amount * rate;
    result.textContent = `≈ ${converted.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits })} ${FX_SYMBOLS[to]}`;
    if (note) {
        note.textContent = fxRates
            ? TBP.t('שער עדכני ל-', 'Rate as of ') + TBP.fmtDate(fxUpdated)
            : TBP.t('שערים משוערים', 'Approximate rates');
    }
    if (!fxRates && !fxLoading) loadFxRates().then(() => { if (fxRates) convertCurrency(); });
}

/* ============================================
   PACKING CHECKLIST (bilingual, tickable)
   ============================================ */
function generatePackingList() {
    const dest = document.getElementById('packDest').value;
    const duration = document.getElementById('packDuration').value;
    const result = document.getElementById('packingResult');
    const he = isHe();

    const data = {
        he: {
            essentials: ['דרכון + צילום', 'ביטוח נסיעות', 'כרטיסי אשראי', 'מטען + כבל', 'אוזניות', 'תרופות אישיות', 'משקפי שמש'],
            mustTitle: 'חובה',
            durations: { short: '(3-5 ימים)', week: '(6-10 ימים)', long: '(11+ ימים)' },
            lists: {
                beach: { title: 'חוף / טרופי', items: ['בגד ים', 'קרם הגנה SPF50', 'כפכפים', 'מגבת חוף', 'כובע', 'שמלת קיץ / מכנסיים קצרים', 'חולצות קלות', 'סנדלים'] },
                city: { title: 'סיטי ברייק', items: ['נעלי הליכה נוחות', 'מעיל קל', 'תיק גב יומי', 'מטרייה מתקפלת', 'ג\'ינס', 'חולצות יפות', 'שמלה/חולצה לערב'] },
                cold: { title: 'חורף / קור', items: ['מעיל חורף', 'צעיף + כפפות + כובע', 'שכבת בסיס תרמית', 'מגפיים חמים', 'סוודרים', 'גרביים עבים', 'קרם לחות'] },
                adventure: { title: 'הרפתקה / טרקים', items: ['נעלי טרקים', 'תיק גב 30L+', 'בקבוק מים', 'פנס ראש', 'מכנסי דריי-פיט', 'חולצות מנדפות', 'מעיל רוח', 'ערכת עזרה ראשונה'] },
            },
            longNote: 'בטיול ארוך — תכננו כביסה באמצע כדי לארוז פחות 🧺',
        },
        en: {
            essentials: ['Passport + copy', 'Travel insurance', 'Credit cards', 'Charger + cable', 'Headphones', 'Personal medication', 'Sunglasses'],
            mustTitle: 'Essentials',
            durations: { short: '(3-5 days)', week: '(6-10 days)', long: '(11+ days)' },
            lists: {
                beach: { title: 'Beach / Tropical', items: ['Swimsuit', 'Sunscreen SPF50', 'Flip-flops', 'Beach towel', 'Hat', 'Summer dress / shorts', 'Light shirts', 'Sandals'] },
                city: { title: 'City Break', items: ['Comfortable walking shoes', 'Light jacket', 'Day backpack', 'Folding umbrella', 'Jeans', 'Nice shirts', 'Evening outfit'] },
                cold: { title: 'Cold / Winter', items: ['Winter coat', 'Scarf + gloves + hat', 'Thermal base layer', 'Warm boots', 'Sweaters', 'Thick socks', 'Moisturizer'] },
                adventure: { title: 'Adventure / Hiking', items: ['Hiking shoes', '30L+ backpack', 'Water bottle', 'Headlamp', 'Quick-dry pants', 'Moisture-wicking shirts', 'Windbreaker', 'First aid kit'] },
            },
            longNote: 'Long trip? Plan a laundry stop so you can pack less 🧺',
        }
    }[he ? 'he' : 'en'];

    const list = data.lists[dest];
    let uid = 0;
    const items = arr => '<ul class="packing-checklist">' + arr.map(i => {
        uid += 1;
        return `<li><label><input type="checkbox" id="pack${uid}"> <span>${TBP.esc(i)}</span></label></li>`;
    }).join('') + '</ul>';
    let html = `<h4>${data.mustTitle} ${data.durations[duration]}</h4>${items(data.essentials)}`;
    html += `<h4>${TBP.esc(list.title)}</h4>${items(list.items)}`;
    if (duration === 'long') html += `<p class="packing-note">${data.longNote}</p>`;
    result.innerHTML = html;
}

/* ============================================
   EXIT-INTENT POPUP (desktop only, once, accessible)
   ============================================ */
let exitPopupShown = false;
let exitPopupPrevFocus = null;

function initExitPopup() {
    const popup = document.getElementById('exitPopup');
    if (!popup) return;
    const finePointer = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
    if (!finePointer) return;
    const armedAt = Date.now();
    document.documentElement.addEventListener('mouseleave', (e) => {
        if (exitPopupShown || e.clientY > 0 || Date.now() - armedAt < 8000) return;
        if (TBP.ss.get('exitPopupClosed') || TBP.ss.get('tbp_form_sent')) return;
        if (document.querySelector('.chatbot-window.open') || document.querySelector('.tbp-modal-overlay')) return;
        openExitPopup();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && popup.style.display === 'block') closeExitPopup();
    });
}

function openExitPopup() {
    const popup = document.getElementById('exitPopup');
    exitPopupShown = true;
    exitPopupPrevFocus = document.activeElement;
    popup.style.display = 'block';
    popup.setAttribute('aria-modal', 'true');
    const closeBtn = popup.querySelector('.exit-popup-close');
    if (closeBtn) closeBtn.focus();
    trackEvent('exit_popup_shown');
}

function closeExitPopup() {
    const popup = document.getElementById('exitPopup');
    popup.style.display = 'none';
    TBP.ss.set('exitPopupClosed', 'true');
    if (exitPopupPrevFocus && exitPopupPrevFocus.focus) {
        try { exitPopupPrevFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
}

/* --- Sticky Quote Bar (only if the markup exists) --- */
(function initStickyBar() {
    const bar = document.getElementById('stickyBar');
    if (!bar) return;
    window.addEventListener('scroll', () => bar.classList.toggle('visible', window.scrollY > 600), { passive: true });
})();

/* --- Affiliate Click Tracking (fixed: query builders have no .catch) --- */
function trackAffiliate(linkName, linkUrl) {
    if (sb) {
        sb.from('affiliate_clicks').insert({
            link_name: String(linkName).slice(0, 100),
            link_url: String(linkUrl).slice(0, 1000),
            session_id: TBP.sessionId,
            referrer: (document.referrer || '').slice(0, 1000),
        }).then(() => {}, () => {});
    }
    trackEvent('affiliate_click', { link: String(linkName).slice(0, 100) });
}

/* ============================================
   ACCESSIBILITY TOOLBAR (settings are remembered)
   ============================================ */
let fontSizeLevel = 0;

function saveA11y() {
    TBP.ls.set('tbp_a11y', JSON.stringify({
        font: fontSizeLevel,
        contrast: document.body.classList.contains('high-contrast'),
        links: document.body.classList.contains('highlight-links'),
        dark: document.body.classList.contains('dark-mode'),
    }));
}

function initA11y() {
    try {
        const s = JSON.parse(TBP.ls.get('tbp_a11y') || 'null');
        if (s) {
            if (s.font) { fontSizeLevel = s.font; document.documentElement.style.fontSize = (100 + fontSizeLevel * 10) + '%'; }
            document.body.classList.toggle('high-contrast', !!s.contrast);
            document.body.classList.toggle('highlight-links', !!s.links);
            document.body.classList.toggle('dark-mode', !!s.dark);
        }
    } catch (e) { /* ignore */ }

    const toggle = document.getElementById('a11yToggle');
    const panel = document.getElementById('a11yPanel');
    if (!toggle || !panel) return;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'a11yPanel');
    toggle.removeAttribute('onclick');
    toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = panel.classList.toggle('open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) { const b = panel.querySelector('button'); if (b) b.focus(); }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && panel.classList.contains('open')) {
            panel.classList.remove('open');
            toggle.setAttribute('aria-expanded', 'false');
            toggle.focus();
        }
    });
    updateA11yPressed();
}

function updateA11yPressed() {
    const map = { toggleHighContrast: 'high-contrast', toggleHighlightLinks: 'highlight-links', toggleDarkMode: 'dark-mode' };
    document.querySelectorAll('#a11yPanel button[onclick]').forEach(b => {
        const fn = (b.getAttribute('onclick') || '').replace(/\(.*$/, '');
        if (map[fn]) b.setAttribute('aria-pressed', document.body.classList.contains(map[fn]) ? 'true' : 'false');
    });
}

function changeFontSize(dir) {
    if (dir === 0) {
        fontSizeLevel = 0;
        document.documentElement.style.fontSize = '';
    } else {
        fontSizeLevel = Math.max(-3, Math.min(5, fontSizeLevel + dir));
        document.documentElement.style.fontSize = (100 + fontSizeLevel * 10) + '%';
    }
    saveA11y();
}

function toggleHighContrast() {
    document.body.classList.toggle('high-contrast');
    if (document.body.classList.contains('high-contrast')) document.body.classList.remove('dark-mode');
    saveA11y(); updateA11yPressed();
}

function toggleHighlightLinks() {
    document.body.classList.toggle('highlight-links');
    saveA11y(); updateA11yPressed();
}

function toggleDarkMode() {
    document.body.classList.toggle('dark-mode');
    if (document.body.classList.contains('dark-mode')) document.body.classList.remove('high-contrast');
    saveA11y(); updateA11yPressed();
}

document.addEventListener('click', (e) => {
    const toolbar = document.getElementById('a11yToolbar');
    if (toolbar && !toolbar.contains(e.target)) {
        const panel = document.getElementById('a11yPanel');
        if (panel && panel.classList.contains('open')) {
            panel.classList.remove('open');
            const t = document.getElementById('a11yToggle');
            if (t) t.setAttribute('aria-expanded', 'false');
        }
    }
});

/* ============================================
   TRIP REQUEST FORM (multi-step, validated)
   ============================================ */
const FIELD_DEST = 'entry.1749388622';
let formSubmitting = false;
let formStarted = false;

function prefillDestination(name) {
    const input = document.querySelector(`#tripForm [name="${FIELD_DEST}"]`);
    if (input && name) input.value = name;
}

function currentFormStep() {
    const active = document.querySelector('.form-step.active');
    return active ? parseInt(active.dataset.formStep, 10) : 1;
}

// Returns the first invalid field of a step (or null). Hidden steps are checked too.
function firstInvalidField(step) {
    const el = document.querySelector(`.form-step[data-form-step="${step}"]`);
    if (!el) return null;
    const fields = el.querySelectorAll('input, select, textarea');
    for (const f of fields) {
        if (f.type !== 'radio' && typeof f.value === 'string' && f.value !== f.value.trim()) f.value = f.value.trim();
        if (!f.checkValidity()) return f;
    }
    return null;
}

function showFormStep(step) {
    document.querySelectorAll('.form-step').forEach(s => s.classList.remove('active'));
    const target = document.querySelector(`.form-step[data-form-step="${step}"]`);
    target.classList.add('active');
    document.querySelectorAll('.step-dot').forEach(dot => {
        const dotStep = parseInt(dot.dataset.step, 10);
        dot.classList.remove('active', 'completed');
        if (dotStep === step) { dot.classList.add('active'); dot.setAttribute('aria-current', 'step'); }
        else { dot.removeAttribute('aria-current'); if (dotStep < step) dot.classList.add('completed'); }
    });
    const formTop = document.getElementById('trip-form');
    if (formTop && formTop.getBoundingClientRect().top < 0) {
        formTop.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth', block: 'start' });
    }
    const title = target.querySelector('.form-step-title');
    if (title) { title.setAttribute('tabindex', '-1'); title.focus({ preventScroll: true }); }
}

function nextFormStep(step) {
    const cur = currentFormStep();
    if (step > cur) {
        for (let s = cur; s < step; s++) {
            const bad = firstInvalidField(s);
            if (bad) {
                if (s !== cur) showFormStep(s);
                bad.reportValidity();
                bad.focus();
                return;
            }
        }
    }
    if (step === 2 && !formStarted) {
        formStarted = true;
        trackEvent('form_start');
    }
    showFormStep(step);
}

async function initTripForm() {
    const form = document.getElementById('tripForm');
    if (!form) return;
    const setIfEmpty = (name, v) => {
        const el = form.querySelector(`[name="${name}"]`);
        if (el && !el.value && v) el.value = v;
    };
    // Links from the personal area / trip builder: index.html?dest=Rome&dates=…#trip-form
    // (the trip builder hands over its plan summary for the notes field in sessionStorage).
    try {
        const params = new URLSearchParams(location.search);
        const dest = params.get('dest');
        if (dest) prefillDestination(dest.slice(0, 120));
        const dates = params.get('dates');
        if (dates) setIfEmpty('entry.1056874049', dates.slice(0, 120));
        const notes = TBP.ss.get('tbp_quote_notes');
        if (notes) {
            TBP.ss.remove('tbp_quote_notes');
            setIfEmpty('entry.180413487', notes.slice(0, 4000));
        }
    } catch (e) { /* ignore */ }
    // Pre-fill contact details for signed-in users.
    const user = await TBP.getUser();
    if (!user) return;
    setIfEmpty('emailAddress', user.email);
    let profile = null;
    try {
        const { data } = await sb.from('user_profiles').select('full_name, phone').eq('id', user.id).maybeSingle();
        profile = data;
    } catch (e) { /* ignore */ }
    setIfEmpty('entry.1883151446', TBP.displayName(user, profile));
    setIfEmpty('entry.195224141', (profile && profile.phone) || (user.user_metadata && user.user_metadata.phone));
}

async function submitTripForm(e) {
    e.preventDefault();
    if (formSubmitting) return;
    const form = document.getElementById('tripForm');

    for (let s = 1; s <= 4; s++) {
        const bad = firstInvalidField(s);
        if (bad) {
            showFormStep(s);
            setTimeout(() => { bad.reportValidity(); bad.focus(); }, 50);
            return;
        }
    }

    const submitBtn = form.querySelector('.form-submit');
    const submitLabel = submitBtn ? submitBtn.textContent : '';
    formSubmitting = true;
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = TBP.t('שולח…', 'Sending…'); }

    const formData = new FormData(form);
    const get = (k, max) => String(formData.get(k) || '').trim().slice(0, max || 300);
    const tripData = {
        full_name: get('entry.1883151446', 200),
        phone: get('entry.195224141', 50),
        email: get('emailAddress', 320),
        ages: get('entry.1984006419'),
        passport_valid: get('entry.1643179041'),
        destination: get(FIELD_DEST),
        travel_dates: get('entry.1056874049'),
        date_flexibility: get('entry.1499261677'),
        service_type: get('entry.1169236923'),
        budget: get('entry.617714780'),
        support_level: get('entry.953177635'),
        flight_pref: get('entry.1864061787'),
        airline_pref: get('entry.741895817'),
        luggage_type: get('entry.1085495667'),
        cancel_policy: get('entry.776037380'),
        hotel_level: get('entry.11084784'),
        bed_type: get('entry.935151483'),
        meals: get('entry.611868580'),
        hotel_cancel: get('entry.1421429188'),
        shabbat_kosher: get('entry.1036689062'),
        special_notes: get('entry.180413487', 5000),
    };

    // Human-readable WhatsApp message, so Petal always gets the request
    // even if Google Forms / the database are unavailable.
    const lines = [
        'בקשת טיול חדשה מהאתר', '',
        'שם: ' + tripData.full_name,
        'טלפון: ' + tripData.phone,
        'אימייל: ' + tripData.email,
        'גילאים: ' + tripData.ages,
        'דרכון בתוקף: ' + tripData.passport_valid, '',
        'יעד: ' + tripData.destination,
        'תאריכים: ' + tripData.travel_dates,
        'גמישות: ' + tripData.date_flexibility,
        'שירות: ' + tripData.service_type,
        'תקציב: ' + tripData.budget,
        'רמת ליווי: ' + tripData.support_level, '',
        'העדפת טיסה: ' + tripData.flight_pref,
        'חברת תעופה: ' + tripData.airline_pref,
        'מטען: ' + tripData.luggage_type,
        'ביטול טיסה: ' + tripData.cancel_policy, '',
        'רמת מלון: ' + tripData.hotel_level,
        'סוג מיטות: ' + tripData.bed_type,
        'ארוחות: ' + tripData.meals,
        'ביטול מלון: ' + tripData.hotel_cancel, '',
        'כשרות/שבת: ' + tripData.shabbat_kosher,
        'הערות: ' + tripData.special_notes,
    ];
    const whatsappUrl = TBP.waLink(lines.join('\n').slice(0, 3500));

    // 1) Google Forms via hidden iframe.
    try {
        let iframe = document.getElementById('hiddenGformFrame');
        if (!iframe) {
            iframe = document.createElement('iframe');
            iframe.id = 'hiddenGformFrame';
            iframe.name = 'hiddenGformFrame';
            iframe.title = 'Google Forms';
            iframe.style.display = 'none';
            iframe.setAttribute('aria-hidden', 'true');
            document.body.appendChild(iframe);
        }
        const original = { action: form.getAttribute('action'), target: form.target, method: form.method };
        form.action = 'https://docs.google.com/forms/d/e/1FAIpQLSd2-mPm93x14l9DAf0bqfRqyFtY-xLTmWPs5NIvfJGON-kl5Q/formResponse';
        form.method = 'POST';
        form.target = 'hiddenGformFrame';
        form.submit();
        if (original.action === null) form.removeAttribute('action'); else form.action = original.action;
        form.target = original.target;
        form.method = original.method;
    } catch (err) { /* the database + WhatsApp still have it */ }

    // 2) Database (feeds the admin panel + the customer's personal area).
    let saved = false;
    if (sb) {
        try {
            const { error } = await sb.from('trip_requests').insert(tripData);
            saved = !error;
            if (error) console.warn('trip_requests insert failed:', error.message);
        } catch (err) { /* ignore */ }
    }

    trackEvent('form_complete', { destination: tripData.destination.slice(0, 100), saved });
    TBP.ss.set('tbp_form_sent', '1');
    formSubmitting = false;
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = submitLabel; }
    showFormSuccess(whatsappUrl, tripData.email);
}

async function showFormSuccess(whatsappUrl, email) {
    document.querySelectorAll('.form-step').forEach(s => s.classList.remove('active'));
    const indicator = document.querySelector('.form-steps-indicator');
    if (indicator) indicator.style.display = 'none';
    const success = document.getElementById('formSuccess');
    if (!success) return;
    success.style.display = 'block';
    const waBtn = success.querySelector('a.btn-primary');
    if (waBtn && whatsappUrl) waBtn.href = whatsappUrl;

    const acc = document.getElementById('formSuccessAccount');
    if (acc) {
        const user = await TBP.getUser();
        if (user) {
            acc.innerHTML = TBP.esc(TBP.t('אפשר לעקוב אחרי סטטוס הבקשה ', 'You can follow the request status ')) +
                '<a href="dashboard.html#requests">' + TBP.esc(TBP.t('באזור האישי', 'in your account')) + '</a>';
        } else {
            if (email) TBP.ss.set('tbp_prefill_email', email);
            acc.innerHTML = TBP.esc(TBP.t('רוצים לעקוב אחרי הבקשה ולקבל את הצעת המחיר באתר? ', 'Want to track your request and get the quote online? ')) +
                '<a href="dashboard.html?mode=signup">' + TBP.esc(TBP.t('צרו חשבון עם אותו אימייל', 'Create an account with the same email')) + '</a>';
        }
    }
    const heading = success.querySelector('h3');
    if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: false }); }
}

function resetTripForm() {
    const form = document.getElementById('tripForm');
    form.reset();
    formStarted = false;
    document.getElementById('formSuccess').style.display = 'none';
    const indicator = document.querySelector('.form-steps-indicator');
    if (indicator) indicator.style.display = '';
    showFormStep(1);
    initTripForm();
}
