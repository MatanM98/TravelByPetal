/* =========================================================
   Travel By Petal — Trip Builder (trip-builder.html)
   Suggests a day-by-day plan with a cost estimate; everything can be
   changed. The working copy lives in localStorage, a signed-in user
   can save it to the personal area (saved_trips), and the plan can be
   sent on WhatsApp, to the quote form, copied or printed.
   URL: ?dest=<slug|name>  ?trip=<saved id>  ?new=1  ?save=1 (after sign-in)
   Requires config.js, common.js, site-shell.js and trip-data.js.
   ========================================================= */
(function () {
    'use strict';
    var TBP = window.TBP;
    var DATA = window.TBP_TRIP_DATA;
    if (!TBP || !DATA) return;

    var t = TBP.t, esc = TBP.esc;
    var EN = TBP.lang() === 'en';
    var DRAFT_KEY = 'tbp_trip_draft';
    var MAX_DAYS = 30, MAX_TRAVELERS = 20, MAX_ITEMS_PER_DAY = 40;
    var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    var CATS = {
        act: { list: 'activities', add: ['אטרקציה', 'Activity'], title: ['הוספת אטרקציה ליום ', 'Add an activity to day '], sum: ['אטרקציות', 'Activities'] },
        food: { list: 'food', add: ['מסעדה', 'Restaurant'], title: ['הוספת מסעדה ליום ', 'Add a restaurant to day '], sum: ['מסעדות', 'Restaurants'] },
        trans: { list: 'transport', add: ['תחבורה', 'Transport'], title: ['הוספת תחבורה ליום ', 'Add transport to day '], sum: ['תחבורה', 'Transport'] }
    };
    var CAT_ORDER = ['act', 'food', 'trans'];
    var UNITS = {
        pp: ['לאדם', 'per person'], veh: ['לרכב', 'per vehicle'], grp: ['לכל הקבוצה', 'for the group'],
        free: ['חינם', 'Free'], room: ['ללילה לחדר', 'per room / night']
    };

    var S = {
        dest: DATA.order[0], start: '', days: 5, travelers: 2, rooms: 1, roomsAuto: true,
        hotel: null, plan: [], tripId: null, title: '', dirty: false, saving: false,
        base: ''   // updated_at of the saved copy this plan is based on
    };
    var undoInfo = null;      // last removed item (toast → "Undo")
    var justAdded = '';       // "day:index" of an item to highlight once
    var pendingSave = false;  // ?save=1 → save once the plan is loaded
    var EMPTY_HTML = '';

    /* ---------------- small helpers ---------------- */
    function $(id) { return document.getElementById(id); }
    function L(pair) { return EN ? pair[1] : pair[0]; }
    function clamp(n, lo, hi) {
        n = Math.round(Number(n));
        if (!isFinite(n)) n = lo;
        return Math.min(hi, Math.max(lo, n));
    }
    function str(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max); }
    function money(n) { return TBP.money(Math.round(Number(n) || 0), 'ILS'); }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function reducedMotion() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    function announce(msg) {
        var el = $('tbLive');
        if (!el) return;
        el.textContent = '';
        setTimeout(function () { el.textContent = msg; }, 40);
    }

    function destOf(slug) { return Object.prototype.hasOwnProperty.call(DATA.destinations, slug) ? DATA.destinations[slug] : null; }
    function destName(slug) { var d = destOf(slug || S.dest); return d ? (EN ? d.en : d.he) : ''; }
    function matchDest(v) {
        v = String(v || '').trim().toLowerCase();
        if (!v) return '';
        if (destOf(v)) return v;
        for (var i = 0; i < DATA.order.length; i++) {
            var d = DATA.destinations[DATA.order[i]];
            if (v === d.en.toLowerCase() || v === d.he || v.indexOf(d.en.toLowerCase()) === 0 || v.indexOf(d.he) === 0) return DATA.order[i];
        }
        return '';
    }
    function itemName(it) { return (EN ? it.en || it.he : it.he || it.en) || ''; }
    function itemDesc(it) { return (EN ? it.den || it.dhe : it.dhe || it.den) || ''; }

    /* ---------------- wording (singular / plural) ---------------- */
    function daysText(n) {
        n = n == null ? S.days : n;
        return n === 1 ? t('יום אחד', '1 day') : n === 2 ? t('יומיים', '2 days') : t(n + ' ימים', n + ' days');
    }
    function nights() { return Math.max(0, S.days - 1); }
    function nightsText() {
        var n = nights();
        return n === 0 ? t('ללא לינה', 'No overnight stay') : n === 1 ? t('לילה אחד', '1 night') : t(n + ' לילות', n + ' nights');
    }
    function travelersText() { return S.travelers === 1 ? t('נוסע אחד', '1 traveller') : t(S.travelers + ' נוסעים', S.travelers + ' travellers'); }
    function roomsText() { return S.rooms === 1 ? t('חדר אחד', '1 room') : t(S.rooms + ' חדרים', S.rooms + ' rooms'); }
    function countText(n) { return n === 0 ? t('אין', 'None') : n === 1 ? t('פריט אחד', '1 item') : t(n + ' פריטים', n + ' items'); }
    function defaultTitle() { return t('מסלול ל' + destName() + ' · ' + daysText(), destName() + ' · ' + daysText()); }
    function planTitle() { return S.title || t('המסלול ל' + destName(), 'Your ' + destName() + ' plan'); }

    /* ---------------- dates (calendar days, local time) ---------------- */
    function parseDay(s) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
        if (!m) return null;
        var d = new Date(+m[1], +m[2] - 1, +m[3]);
        return d.getMonth() === +m[2] - 1 ? d : null;
    }
    function isoDay(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function todayIso() { return isoDay(new Date()); }
    function dayDate(i) {
        var d = parseDay(S.start);
        if (!d) return null;
        d.setDate(d.getDate() + i);
        return d;
    }
    function fmt(d, opts) {
        try { return d.toLocaleDateString(EN ? 'en-GB' : 'he-IL', opts); } catch (e) { return isoDay(d); }
    }
    function dayLabel(i) { var d = dayDate(i); return d ? fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }) : ''; }
    function rangeLabel() {
        var a = dayDate(0);
        if (!a) return '';
        var o = { day: 'numeric', month: 'long', year: 'numeric' };
        return S.days > 1 ? fmt(a, o) + ' – ' + fmt(dayDate(S.days - 1), o) : fmt(a, o);
    }

    /* ---------------- items ---------------- */
    function cleanItem(x, cat) {
        if (!x || typeof x !== 'object') return null;
        var c = cat || x.cat;
        var it = {
            id: str(x.id, 40),
            cat: CATS[c] ? c : 'act',
            icon: str(x.icon, 8) || '📌',
            he: str(x.he, 120), en: str(x.en, 120),
            dhe: str(x.dhe, 200), den: str(x.den, 200),
            price: clamp(x.price, 0, 1000000),
            per: (x.per === 'pp' || x.per === 'veh' || x.per === 'grp' || x.per === 'free') ? x.per : 'pp'
        };
        if (!it.he && !it.en) return null;
        if (it.per === 'free') it.price = 0;
        if (x.role === 'in' || x.role === 'out') it.role = x.role;
        if (x.custom) it.custom = true;
        return it;
    }
    function cleanHotel(x) {
        var h = cleanItem(x, 'act');
        if (!h) return null;
        delete h.cat; delete h.role; delete h.custom;
        h.per = 'room';
        h.icon = '🏨';
        return h;
    }
    function vehicles() { return Math.max(1, Math.ceil(S.travelers / 4)); }
    function autoRooms() { return clamp(Math.ceil(S.travelers / 2), 1, S.travelers); }
    function lineTotal(it) {
        var p = Math.max(0, Number(it.price) || 0);
        if (it.per === 'pp') return p * S.travelers;
        if (it.per === 'veh') return p * vehicles();
        if (it.per === 'grp') return p;
        return 0;
    }
    function unitText(it) {
        if (it.per === 'free') return t('חינם', 'Free');
        if (it.per === 'grp') return L(UNITS.grp);
        if (it.per === 'veh') return money(it.price) + ' ' + L(UNITS.veh) + (vehicles() > 1 ? ' × ' + vehicles() : '');
        return money(it.price) + ' ' + L(UNITS.pp) + (S.travelers > 1 ? ' × ' + S.travelers : '');
    }
    function hotelCost() { return S.hotel ? (Number(S.hotel.price) || 0) * S.rooms * nights() : 0; }
    function dayTotal(day) { return day.items.reduce(function (a, it) { return a + lineTotal(it); }, 0); }
    function totals() {
        var r = { stay: hotelCost(), act: 0, food: 0, trans: 0, counts: { act: 0, food: 0, trans: 0 } };
        S.plan.forEach(function (day) {
            day.items.forEach(function (it) { r[it.cat] += lineTotal(it); r.counts[it.cat]++; });
        });
        r.total = r.stay + r.act + r.food + r.trans;
        r.perPerson = r.total / Math.max(1, S.travelers);
        return r;
    }
    // New items go before the departure transfer, which stays last in its day.
    function insertItem(day, it) {
        var items = S.plan[day].items;
        var at = items.length;
        if (it.role !== 'out') {
            for (var i = 0; i < items.length; i++) if (items[i].role === 'out') { at = i; break; }
        }
        items.splice(at, 0, it);
        return at;
    }

    /* ---------------- suggested plan ---------------- */
    function suggest(slug, days) {
        var D = destOf(slug);
        var plan = [];
        for (var i = 0; i < days; i++) plan.push({ items: [] });
        if (!D) return plan;
        var acts = D.activities, foods = D.food.filter(function (f) { return !f.fine; });
        var transfer = D.transport.filter(function (x) { return x.id === 'transfer'; })[0] || D.transport[0];
        var ai = 0, fi = 0;
        function act(d) { if (ai < acts.length) plan[d].items.push(cleanItem(acts[ai++], 'act')); }
        function food(d) { if (fi < foods.length) plan[d].items.push(cleanItem(foods[fi++], 'food')); }
        function tr(d, role) {
            if (!transfer) return;
            var x = cleanItem(transfer, 'trans');
            x.role = role;
            plan[d].items.push(x);
        }
        tr(0, 'in');
        if (days === 1) { act(0); tr(0, 'out'); return plan; }
        if (days === 2) { act(0); food(0); act(1); tr(1, 'out'); return plan; }
        food(0); // arrival evening: a relaxed dinner
        for (var d = 1; d < days - 1; d++) {
            act(d);
            if (d % 2 === 1) food(d);
        }
        tr(days - 1, 'out');
        return plan;
    }

    function generate() {
        var D = destOf(S.dest);
        if (!D) return;
        S.plan = suggest(S.dest, S.days);
        S.hotel = cleanHotel(D.hotels[Math.min(1, D.hotels.length - 1)]);
        S.roomsAuto = true;
        S.rooms = autoRooms();
        S.tripId = null;
        S.title = '';
        S.base = '';
        S.dirty = false;
        setUrl('');
        clearNotice();
        TBP.track('trip_builder_generate', { destination: S.dest, days: S.days, travelers: S.travelers });
        persistNow();
        renderAll();
        var top = $('tbPlan');
        if (top && top.scrollIntoView) top.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
        var h = $('tbPlanTitle');
        if (h) h.focus({ preventScroll: true });
        announce(t('המסלול מוכן: ', 'Your plan is ready: ') + destName() + ', ' + daysText() + '. ' + t('הערכת עלות: ', 'Estimated cost: ') + money(totals().total));
    }

    /* ---------------- local draft ---------------- */
    function snapshot() {
        return {
            v: 1, ts: Date.now(), dest: S.dest, start: S.start, days: S.days, travelers: S.travelers,
            rooms: S.rooms, roomsAuto: S.roomsAuto, hotel: S.hotel, plan: S.plan,
            tripId: S.tripId, title: S.title, dirty: S.dirty, base: S.base
        };
    }
    function persistNow() { TBP.ls.set(DRAFT_KEY, JSON.stringify(snapshot())); }
    var persist = TBP.debounce(persistNow, 250);
    function readDraft() {
        try {
            var d = JSON.parse(TBP.ls.get(DRAFT_KEY) || 'null');
            return d && d.v === 1 && destOf(d.dest) ? d : null;
        } catch (e) { return null; }
    }
    function draftHasPlan(d) { return !!(d && Array.isArray(d.plan) && d.plan.length); }

    // Fill the state from a draft or a saved row (anything may be malformed).
    function hydrate(src) {
        if (!src || !destOf(src.dest)) return false;
        S.dest = src.dest;
        S.days = clamp(src.days, 1, MAX_DAYS);
        S.travelers = clamp(src.travelers, 1, MAX_TRAVELERS);
        S.start = parseDay(src.start) ? src.start : '';
        var plan = Array.isArray(src.plan) ? src.plan : [];
        S.plan = [];
        if (plan.length) {
            for (var i = 0; i < S.days; i++) {
                var d = plan[i];
                var items = d && Array.isArray(d.items) ? d.items.map(function (x) { return cleanItem(x); }).filter(Boolean).slice(0, MAX_ITEMS_PER_DAY) : [];
                S.plan.push({ items: items });
            }
        }
        S.hotel = src.hotel ? cleanHotel(src.hotel) : null;
        S.roomsAuto = src.roomsAuto !== false;
        S.rooms = S.roomsAuto ? autoRooms() : clamp(src.rooms, 1, S.travelers);
        S.tripId = UUID_RE.test(src.tripId || '') ? src.tripId : null;
        S.title = str(src.title, 120);
        S.dirty = !!src.dirty;
        S.base = typeof src.base === 'string' ? src.base.slice(0, 64) : '';
        return true;
    }
    function fromRow(row) {
        var p = row.plan && typeof row.plan === 'object' && !Array.isArray(row.plan) ? row.plan : {};
        return {
            dest: p.dest || matchDest(row.destination), start: row.start_date || '', days: row.days, travelers: row.travelers,
            plan: Array.isArray(p.days) ? p.days : [], hotel: p.hotel || null, rooms: p.rooms, roomsAuto: p.roomsAuto,
            tripId: row.id, title: row.title, dirty: false, base: row.updated_at || ''
        };
    }
    function planJson() { return { v: 1, dest: S.dest, hotel: S.hotel, rooms: S.rooms, roomsAuto: S.roomsAuto, days: S.plan }; }

    function setUrl(tripId) {
        try { history.replaceState(null, '', 'trip-builder.html' + (tripId ? '?trip=' + encodeURIComponent(tripId) : '')); } catch (e) { /* ignore */ }
    }
    function markDirty() { S.dirty = true; persist(); }

    /* ---------------- notices ---------------- */
    function showNotice(kind, text, actions) {
        var box = $('tbNotice');
        if (!box) return;
        box.innerHTML = '<div class="notice ' + kind + ' tb-notice" role="alert"><span>' + esc(text) + '</span>' +
            (actions && actions.length ? ' <span class="tb-notice-actions">' + actions.map(function (a, i) {
                return a.href ? '<a class="btn btn-sm btn-outline" href="' + esc(a.href) + '">' + esc(a.label) + '</a>'
                    : '<button type="button" class="btn btn-sm btn-outline" data-notice="' + i + '">' + esc(a.label) + '</button>';
            }).join(' ') + '</span>' : '') + '</div>';
        TBP.$$('[data-notice]', box).forEach(function (b) {
            b.addEventListener('click', function () { var a = actions[+b.getAttribute('data-notice')]; if (a && a.onClick) a.onClick(); });
        });
    }
    function clearNotice() { var box = $('tbNotice'); if (box) box.innerHTML = ''; }

    /* ---------------- rendering ---------------- */
    function renderAll() { renderSetup(); renderPlan(); renderSummary(); }

    function renderSetup() {
        var has = S.plan.length > 0;
        $('tbDest').value = S.dest;
        $('tbDays').value = String(S.days);
        $('tbTravelers').value = String(S.travelers);
        if ($('tbStart').value !== S.start) $('tbStart').value = S.start;
        TBP.$$('[data-step]').forEach(function (b) {
            var key = b.getAttribute('data-step'), dir = +b.getAttribute('data-dir');
            var v = key === 'days' ? S.days : S.travelers, max = key === 'days' ? MAX_DAYS : MAX_TRAVELERS;
            b.disabled = dir < 0 ? v <= 1 : v >= max;
        });
        $('tbNights').textContent = nightsText();
        var past = S.start && S.start < todayIso();
        var hint = $('tbStartHint');
        hint.textContent = past ? t('התאריך הזה כבר עבר', 'This date has already passed') : t('מוסיף תאריכים לכל יום', 'Adds dates to each day');
        hint.classList.toggle('tb-warn', !!past);
        $('tbGenerate').hidden = has;
        $('tbRestart').hidden = !has;
        $('tbSetupNote').hidden = !has;
    }

    function renderPlan() {
        var box = $('tbPlan');
        if (!S.plan.length) {
            $('tbLayout').classList.add('is-empty');
            $('tbSide').hidden = true;
            if (box.getAttribute('data-state') !== 'empty') { box.innerHTML = EMPTY_HTML; box.setAttribute('data-state', 'empty'); }
            return;
        }
        $('tbLayout').classList.remove('is-empty');
        $('tbSide').hidden = false;
        box.setAttribute('data-state', 'plan');
        box.innerHTML = overviewHtml() + '<div class="tb-days">' + S.plan.map(dayHtml).join('') + '</div>';
        justAdded = '';
    }
    function renderLoading() {
        var box = $('tbPlan');
        box.setAttribute('data-state', 'loading');
        box.innerHTML = '<div class="loading-block" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(t('טוען את המסלול…', 'Loading your itinerary…')) + '</span></div>';
    }

    function overviewHtml() {
        var D = destOf(S.dest);
        var chips = [daysText(), nightsText(), travelersText()];
        var range = rangeLabel();
        if (range) chips.push(range);
        var status = '';
        if (S.tripId) {
            status = S.dirty ? '<li class="tb-chip unsaved">' + esc(t('יש שינויים שלא נשמרו', 'Unsaved changes')) + '</li>'
                : '<li class="tb-chip saved">✓ ' + esc(t('נשמר באזור האישי', 'Saved to your account')) + '</li>';
        }
        return '<section class="card tb-overview" aria-labelledby="tbPlanTitle">' +
            '<div class="tb-overview-head"><h2 id="tbPlanTitle" tabindex="-1"><span aria-hidden="true">' + esc(D.emoji) + '</span> ' + esc(planTitle()) + '</h2>' +
            (S.tripId ? '<button type="button" class="btn btn-ghost btn-sm no-print" data-act="rename" data-fk="rename">' + esc(t('שינוי שם', 'Rename')) + '</button>' : '') + '</div>' +
            '<ul class="tb-chips">' + chips.map(function (c) { return '<li class="tb-chip">' + esc(c) + '</li>'; }).join('') + status + '</ul>' +
            (D.tip ? '<p class="tb-tip"><span class="ico" aria-hidden="true">💡</span><span>' + esc(L(D.tip)) + '</span></p>' : '') +
            stayHtml() +
            '</section>';
    }

    function stayHtml() {
        var n = nights();
        if (n === 0) {
            return '<div class="tb-stay is-none"><span class="tb-ico stay" aria-hidden="true">🏨</span><div class="tb-stay-info">' +
                '<div class="tb-item-name">' + esc(t('ללא לינה', 'No overnight stay')) + '</div>' +
                '<div class="tb-item-desc">' + esc(t('טיול של יום אחד — הוסיפו ימים כדי לבחור מלון.', 'A one-day trip — add days to choose a hotel.')) + '</div></div></div>';
        }
        if (!S.hotel) {
            return '<div class="tb-stay is-none"><span class="tb-ico stay" aria-hidden="true">🛏️</span><div class="tb-stay-info">' +
                '<div class="tb-stay-label">' + esc(t('לינה', 'Accommodation')) + '</div>' +
                '<div class="tb-item-name">' + esc(t('בלי מלון', 'No hotel')) + '</div>' +
                '<div class="tb-item-desc">' + esc(t('הלינה לא נכללת בהערכה.', 'Accommodation is not included in the estimate.')) + '</div></div>' +
                '<div class="tb-stay-cost"><strong>₪0</strong></div>' +
                '<div class="tb-stay-controls"><button type="button" class="btn btn-outline btn-sm" data-act="hotel" data-fk="hotel">' + esc(t('בחירת מלון', 'Choose a hotel')) + '</button></div></div>';
        }
        var minus = S.rooms <= 1, plus = S.rooms >= S.travelers;
        return '<div class="tb-stay">' +
            '<span class="tb-ico stay" aria-hidden="true">🏨</span>' +
            '<div class="tb-stay-info"><div class="tb-stay-label">' + esc(t('לינה לכל הטיול', 'Accommodation for the whole trip')) + '</div>' +
            '<div class="tb-item-name">' + esc(itemName(S.hotel)) + '</div>' +
            (itemDesc(S.hotel) ? '<div class="tb-item-desc">' + esc(itemDesc(S.hotel)) + '</div>' : '') + '</div>' +
            '<div class="tb-stay-cost"><strong>' + money(hotelCost()) + '</strong><span>' +
            esc(money(S.hotel.price) + ' ' + L(UNITS.room) + ' × ' + nightsText() + ' × ' + roomsText()) + '</span></div>' +
            '<div class="tb-stay-controls">' +
            '<button type="button" class="btn btn-outline btn-sm" data-act="hotel" data-fk="hotel">' + esc(t('החלפת מלון', 'Change hotel')) + '</button>' +
            '<span class="tb-rooms"><span id="tbRoomsLbl">' + esc(t('חדרים', 'Rooms')) + '</span>' +
            '<span class="tb-stepper sm">' +
            '<button type="button" data-act="rooms" data-dir="-1" data-fk="rooms-" aria-label="' + esc(t('פחות חדרים', 'Fewer rooms')) + '"' + (minus ? ' disabled' : '') + '>−</button>' +
            '<output aria-labelledby="tbRoomsLbl" aria-live="polite">' + S.rooms + '</output>' +
            '<button type="button" data-act="rooms" data-dir="1" data-fk="rooms+" aria-label="' + esc(t('יותר חדרים', 'More rooms')) + '"' + (plus ? ' disabled' : '') + '>+</button>' +
            '</span></span></div></div>';
    }

    function dayHtml(day, i) {
        var n = i + 1, date = dayLabel(i), cost = dayTotal(day);
        var list = day.items.length
            ? '<ul class="tb-items">' + day.items.map(function (it, j) { return itemHtml(it, i, j); }).join('') + '</ul>'
            : '<div class="tb-items"><p class="tb-free-day">' + esc(t('יום חופשי — הוסיפו פעילות, או השאירו זמן פנוי לעצמכם.', 'A free day — add something, or keep it open.')) + '</p></div>';
        return '<section class="tb-day" aria-labelledby="tbDayH' + n + '">' +
            '<div class="tb-day-head"><span class="tb-day-num" aria-hidden="true">' + n + '</span>' +
            '<div class="tb-day-title"><h3 id="tbDayH' + n + '">' + esc(t('יום ' + n, 'Day ' + n)) + '</h3>' +
            (date ? '<span class="tb-day-date">' + esc(date) + '</span>' : '') + '</div>' +
            (cost > 0 ? '<span class="tb-day-cost"><span class="visually-hidden">' + esc(t('עלות היום: ', 'Cost of the day: ')) + '</span>' + money(cost) + '</span>' : '') +
            '</div>' + list +
            '<div class="tb-add no-print">' + CAT_ORDER.map(function (c) {
                return '<button type="button" class="tb-add-btn" data-act="add" data-cat="' + c + '" data-day="' + i + '" data-fk="add-' + c + '-' + i + '" aria-label="' +
                    esc(t('הוספת ' + CATS[c].add[0] + ' ליום ' + n, 'Add ' + CATS[c].add[1].toLowerCase() + ' to day ' + n)) + '">+ ' + esc(L(CATS[c].add)) + '</button>';
            }).join('') + '</div>' +
            '</section>';
    }

    function itemHtml(it, d, j) {
        var name = itemName(it), desc = itemDesc(it);
        var role = it.role === 'in' ? t('הגעה', 'Arrival') : it.role === 'out' ? t('עזיבה', 'Departure') : it.custom ? t('פריט שלכם', 'Your item') : '';
        var price = it.per === 'free'
            ? '<strong class="free">' + esc(t('חינם', 'Free')) + '</strong>'
            : '<strong>' + money(lineTotal(it)) + '</strong><span>' + esc(unitText(it)) + '</span>';
        return '<li class="tb-item' + (justAdded === d + ':' + j ? ' is-new' : '') + '">' +
            '<span class="tb-ico ' + it.cat + '" aria-hidden="true">' + esc(it.icon) + '</span>' +
            '<div class="tb-item-main"><div class="tb-item-name">' + esc(name) + (role ? '<span class="tb-role">' + esc(role) + '</span>' : '') + '</div>' +
            (desc ? '<div class="tb-item-desc">' + esc(desc) + '</div>' : '') + '</div>' +
            '<div class="tb-price">' + price + '</div>' +
            '<div class="tb-item-actions no-print">' +
            (S.days > 1 ? '<button type="button" class="tb-icon-btn" data-act="move" data-day="' + d + '" data-idx="' + j + '" data-fk="mv-' + d + '-' + j + '" aria-label="' +
                esc(t('העברת ״' + name + '״ ליום אחר', 'Move “' + name + '” to another day')) + '" title="' + esc(t('העברה ליום אחר', 'Move to another day')) + '">⇅</button>' : '') +
            '<button type="button" class="tb-icon-btn danger" data-act="remove" data-day="' + d + '" data-idx="' + j + '" data-fk="rm-' + d + '-' + j + '" aria-label="' +
            esc(t('הסרת ״' + name + '״ מיום ' + (d + 1), 'Remove “' + name + '” from day ' + (d + 1))) + '" title="' + esc(t('הסרה', 'Remove')) + '">✕</button>' +
            '</div></li>';
    }

    function renderSummary() {
        var bar = $('tbMobileBar');
        if (!S.plan.length) {
            bar.hidden = true;
            document.body.classList.remove('tb-has-bar');
            return;
        }
        var r = totals();
        $('tbSumSub').textContent = destName() + ' · ' + daysText() + ' · ' + travelersText();
        var stayNote = nights() === 0 ? t('ללא לינה', 'No overnight stay') : S.hotel ? nightsText() + ' · ' + roomsText() : t('לא נבחר מלון', 'No hotel selected');
        var rows = [row(t('לינה', 'Accommodation'), stayNote, r.stay)];
        CAT_ORDER.forEach(function (c) { rows.push(row(L(CATS[c].sum), countText(r.counts[c]), r[c])); });
        $('tbSumRows').innerHTML = rows.join('');
        $('tbTotal').textContent = money(r.total);
        $('tbPerPerson').textContent = S.travelers > 1 ? t('כ-' + money(r.perPerson) + ' לאדם', 'About ' + money(r.perPerson) + ' per person') : '';
        $('tbMbTotal').textContent = money(r.total);
        bar.hidden = false;
        document.body.classList.add('tb-has-bar');

        var range = rangeLabel();
        $('tbQuote').href = 'index.html?dest=' + encodeURIComponent(destName()) + (range ? '&dates=' + encodeURIComponent(range) : '') + '#trip-form';
        $('tbWhatsApp').href = TBP.waLink(waText());
        renderSaveState();
    }
    function row(label, sub, amount) {
        return '<div class="tb-sum-row"><dt>' + esc(label) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</dt><dd>' + money(amount) + '</dd></div>';
    }

    function renderSaveState() {
        var btn = $('tbSave'), lbl = $('tbSaveLabel'), st = $('tbSaveStatus');
        if (!btn) return;
        btn.disabled = S.saving;
        btn.setAttribute('aria-busy', S.saving ? 'true' : 'false');
        lbl.textContent = S.saving ? t('שומרים…', 'Saving…') : S.tripId && S.dirty ? t('שמירת השינויים', 'Save changes') : S.tripId ? t('שמירה באזור האישי', 'Save to my account') : t('שמירה באזור האישי', 'Save to my account');
        st.className = 'tb-save-status';
        if (S.tripId && !S.dirty) {
            st.classList.add('ok');
            st.innerHTML = '✓ ' + esc(t('נשמר באזור האישי', 'Saved to your account')) + ' · <a href="dashboard.html#trips">' + esc(t('למסלולים שלי', 'My itineraries')) + '</a>';
        } else if (S.tripId) {
            st.classList.add('warn');
            st.textContent = t('יש שינויים שעוד לא נשמרו', 'You have unsaved changes');
        } else {
            st.textContent = t('בינתיים המסלול שמור רק בדפדפן הזה', 'For now the plan is kept in this browser only');
        }
    }

    // Re-render the plan + summary and put the focus back where it was
    // (or on `key`, then on the fallbacks), since the buttons are new elements.
    function rerender(key, fallbacks, allowScroll) {
        var active = document.activeElement;
        var k = key || (active && active.getAttribute ? active.getAttribute('data-fk') : '');
        renderSetup();
        renderPlan();
        renderSummary();
        var keys = [k].concat(fallbacks || []);
        for (var i = 0; i < keys.length; i++) {
            if (!keys[i]) continue;
            var el = document.querySelector('[data-fk="' + keys[i] + '"]');
            if (el && !el.disabled) { el.focus({ preventScroll: !(allowScroll || i > 0) }); return; }
        }
    }

    /* ---------------- text exports (copy / WhatsApp / quote form) ---------------- */
    function planText(withPrices) {
        var r = totals(), lines = [];
        lines.push(planTitle());
        lines.push([destName(), daysText(), travelersText(), rangeLabel()].filter(Boolean).join(' · '));
        if (S.hotel && nights() > 0) {
            lines.push('');
            lines.push('🏨 ' + t('לינה: ', 'Stay: ') + itemName(S.hotel) + (itemDesc(S.hotel) ? ' (' + itemDesc(S.hotel) + ')' : '') +
                ' — ' + nightsText() + ', ' + roomsText() + (withPrices ? ' — ' + money(r.stay) : ''));
        }
        S.plan.forEach(function (day, i) {
            lines.push('');
            lines.push('📅 ' + t('יום ' + (i + 1), 'Day ' + (i + 1)) + (dayLabel(i) ? ' · ' + dayLabel(i) : ''));
            if (!day.items.length) lines.push('   ' + t('יום חופשי', 'Free day'));
            day.items.forEach(function (it) {
                var role = it.role === 'in' ? t(' (הגעה)', ' (arrival)') : it.role === 'out' ? t(' (עזיבה)', ' (departure)') : '';
                lines.push('   • ' + itemName(it) + role + (withPrices ? ' — ' + (it.per === 'free' ? t('חינם', 'free') : money(lineTotal(it))) : ''));
            });
        });
        lines.push('');
        lines.push('💰 ' + t('הערכת עלות: ', 'Estimated cost: ') + money(r.total) +
            (S.travelers > 1 ? t(' (כ-' + money(r.perPerson) + ' לאדם)', ' (about ' + money(r.perPerson) + ' per person)') : ''));
        lines.push(t('הערכה בלבד, לא כולל טיסות.', 'An estimate only, flights not included.'));
        return lines.join('\n');
    }
    function clip(text, max) { return text.length > max ? text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : text; }
    function waText() {
        return clip(t('היי! בניתי מסלול באתר ואשמח להצעת מחיר רשמית:', 'Hi! I built an itinerary on your site and would love an official quote:') + '\n\n' + planText(false), 1800);
    }
    function quoteNotes() {
        return clip(t('מסלול מבונה הטיולים:', 'Plan from the Trip Builder:') + '\n' + planText(false), 3000);
    }

    function copyPlan() {
        var text = planText(true) + '\n\nTravel By Petal · ' + (TBP.config.SITE_URL || '') + 'trip-builder.html';
        writeClipboard(text).then(function (ok) {
            TBP.toast(ok ? t('המסלול הועתק — אפשר להדביק אותו בכל מקום.', 'Plan copied — you can paste it anywhere.')
                : t('לא הצלחנו להעתיק. נסו שוב, או השתמשו בהדפסה.', 'Could not copy. Please try again, or use Print.'), ok ? 'success' : 'error');
        });
    }
    function writeClipboard(text) {
        if (navigator.clipboard && window.isSecureContext) {
            return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
        }
        return Promise.resolve(legacyCopy(text));
    }
    function legacyCopy(text) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        ta.remove();
        return ok;
    }

    /* ---------------- dialog (add / move / hotel) ---------------- */
    var dlg = { open: false, trigger: null };
    var BACKGROUND = ['.site-header', '#main', '.site-footer', '#tbMobileBar', '.skip-link'];
    function openDialog(title, html, bind) {
        dlg.trigger = document.activeElement;
        $('tbDlgTitle').textContent = title;
        var body = $('tbDlgBody');
        body.innerHTML = html;
        body.scrollTop = 0;
        $('tbOverlay').hidden = false;
        dlg.open = true;
        document.body.style.overflow = 'hidden';
        BACKGROUND.forEach(function (s) { var el = document.querySelector(s); if (el) el.setAttribute('inert', ''); });
        if (bind) bind(body);
        var first = body.querySelector('.tb-opt:not(:disabled)') || $('tbDlgClose');
        setTimeout(function () { if (dlg.open) first.focus(); }, 30);
    }
    function closeDialog(restoreFocus) {
        if (!dlg.open) return;
        dlg.open = false;
        $('tbOverlay').hidden = true;
        $('tbDlgBody').innerHTML = '';
        document.body.style.overflow = '';
        BACKGROUND.forEach(function (s) { var el = document.querySelector(s); if (el) el.removeAttribute('inert'); });
        if (restoreFocus !== false && dlg.trigger && document.contains(dlg.trigger)) dlg.trigger.focus();
    }
    // What Tab can actually reach inside the dialog. The fields of a collapsed
    // <details> still report layout boxes in some engines, so check them explicitly.
    function dialogFocusables() {
        return TBP.$$('button, [href], input, select, textarea, summary, [tabindex]', $('tbDialog')).filter(function (el) {
            if (el.disabled || el.tabIndex < 0 || !el.getClientRects().length) return false;
            if (el.checkVisibility && !el.checkVisibility({ checkVisibilityCSS: true })) return false;
            for (var d = el.parentElement && el.parentElement.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) {
                if (d.open) continue;
                var s = d.querySelector(':scope > summary');
                if (!s || (s !== el && !s.contains(el))) return false;
            }
            return true;
        });
    }
    function onDialogKey(e) {
        if (!dlg.open) return;
        if (e.key === 'Escape') { e.preventDefault(); closeDialog(); return; }
        if (e.key !== 'Tab') return;
        var f = dialogFocusables(), a = document.activeElement;
        if (!f.length) { e.preventDefault(); $('tbDlgClose').focus(); return; }
        var first = f[0], last = f[f.length - 1];
        if (!$('tbDialog').contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    }

    function optionHtml(it, cat, attrs, state, current, priceHtml) {
        var price = priceHtml || (it.per === 'free' ? '<strong class="free">' + esc(t('חינם', 'Free')) + '</strong>'
            : '<strong>' + money(it.price) + '</strong><span>' + esc(L(UNITS[it.per] || UNITS.pp)) + '</span>');
        return '<li><button type="button" class="tb-opt' + (current ? ' is-current' : '') + '" ' + attrs + '>' +
            '<span class="tb-ico ' + cat + '" aria-hidden="true">' + esc(it.icon) + '</span>' +
            '<span class="tb-opt-text"><span class="tb-item-name">' + esc(itemName(it)) + '</span>' +
            (itemDesc(it) ? '<span class="tb-item-desc">' + esc(itemDesc(it)) + '</span>' : '') +
            (state ? '<span class="tb-opt-state">' + esc(state) + '</span>' : '') + '</span>' +
            '<span class="tb-price">' + price + '</span></button></li>';
    }

    function openAdd(cat, day) {
        var D = destOf(S.dest), list = D[CATS[cat].list] || [];
        var here = S.plan[day].items.map(function (x) { return x.id; });
        var html = '<p class="tb-dlg-intro">' + esc(t('מחירים משוערים. בתוכנית הם מחושבים ל' + (S.travelers === 1 ? 'נוסע אחד' : '-' + S.travelers + ' נוסעים') + '.',
            'Estimated prices. Your plan calculates them for ' + travelersText() + '.')) + '</p>' +
            '<ul class="tb-opts">' + list.map(function (it, k) {
                var has = here.indexOf(it.id) >= 0;
                return optionHtml(it, cat, 'data-pick="' + k + '"' + (has ? ' disabled' : ''), has ? '✓ ' + t('כבר ביום הזה', 'Already on this day') : '', has);
            }).join('') + '</ul>' +
            '<details class="tb-custom"><summary>' + esc(t('לא מצאתם? הוסיפו פריט משלכם', 'Not listed? Add your own')) + '</summary>' +
            '<form class="tb-custom-form" novalidate>' +
            '<div class="field"><label for="tbCName">' + esc(t('שם', 'Name')) + '</label>' +
            '<input id="tbCName" type="text" maxlength="80" required autocomplete="off" placeholder="' + esc(t('למשל: יום קניות', 'e.g. Shopping day')) + '"></div>' +
            '<div class="tb-custom-grid">' +
            '<div class="field"><label for="tbCPrice">' + esc(t('מחיר משוער (₪)', 'Estimated price (₪)')) + '</label>' +
            '<input id="tbCPrice" type="number" min="0" max="100000" step="1" inputmode="numeric" value="0" dir="ltr"></div>' +
            '<div class="field"><label for="tbCPer">' + esc(t('המחיר הוא', 'The price is')) + '</label>' +
            '<select id="tbCPer"><option value="pp">' + esc(t('לאדם', 'Per person')) + '</option><option value="grp">' + esc(t('לכל הקבוצה', 'For the whole group')) + '</option></select></div>' +
            '</div><p class="form-msg error" id="tbCMsg" role="alert"></p>' +
            '<button type="submit" class="btn btn-primary btn-sm">' + esc(t('הוספה ליום ' + (day + 1), 'Add to day ' + (day + 1))) + '</button>' +
            '</form></details>';
        openDialog(L(CATS[cat].title) + (day + 1), html, function (body) {
            TBP.$$('[data-pick]', body).forEach(function (b) {
                b.addEventListener('click', function () { addItem(cat, day, list[+b.getAttribute('data-pick')]); });
            });
            body.querySelector('.tb-custom-form').addEventListener('submit', function (e) {
                e.preventDefault();
                var name = str($('tbCName').value, 80);
                var priceRaw = String($('tbCPrice').value).trim();
                var price = priceRaw === '' ? 0 : Number(priceRaw);
                var msg = $('tbCMsg');
                $('tbCName').removeAttribute('aria-invalid');
                $('tbCPrice').removeAttribute('aria-invalid');
                if (!name) {
                    msg.textContent = t('כתבו שם לפריט.', 'Please enter a name.');
                    $('tbCName').setAttribute('aria-invalid', 'true');
                    $('tbCName').focus();
                    return;
                }
                if (!isFinite(price) || price < 0 || price > 100000) {
                    msg.textContent = t('המחיר צריך להיות בין 0 ל-100,000 ₪.', 'The price must be between ₪0 and ₪100,000.');
                    $('tbCPrice').setAttribute('aria-invalid', 'true');
                    $('tbCPrice').focus();
                    return;
                }
                var per = $('tbCPer').value === 'grp' ? 'grp' : 'pp';
                addItem(cat, day, {
                    id: 'custom-' + Date.now().toString(36), icon: cat === 'food' ? '🍴' : cat === 'trans' ? '🚏' : '⭐',
                    he: name, en: name, price: Math.round(price), per: price > 0 ? per : 'free', custom: true
                });
            });
        });
    }

    function addItem(cat, day, src) {
        if (!S.plan[day]) return;
        if (S.plan[day].items.length >= MAX_ITEMS_PER_DAY) {
            TBP.toast(t('אפשר עד ' + MAX_ITEMS_PER_DAY + ' פריטים ביום.', 'Up to ' + MAX_ITEMS_PER_DAY + ' items per day.'), 'error');
            return;
        }
        var it = cleanItem(src, cat);
        if (!it) return;
        var at = insertItem(day, it);
        justAdded = day + ':' + at;
        markDirty();
        closeDialog(false);
        rerender('add-' + cat + '-' + day);
        announce(t('נוסף ליום ' + (day + 1) + ': ', 'Added to day ' + (day + 1) + ': ') + itemName(it) + '. ' + t('סה״כ משוער: ', 'Estimated total: ') + money(totals().total));
    }

    function removeItem(day, idx) {
        var items = S.plan[day] && S.plan[day].items;
        if (!items || !items[idx]) return;
        var it = items.splice(idx, 1)[0];
        undoInfo = { day: day, idx: idx, item: it };
        markDirty();
        var fall = items[idx] ? 'rm-' + day + '-' + idx : idx > 0 ? 'rm-' + day + '-' + (idx - 1) : 'add-' + it.cat + '-' + day;
        rerender(fall);
        TBP.toast(t('הוסר: ', 'Removed: ') + itemName(it), 'info', { action: { label: t('ביטול', 'Undo'), onClick: undoRemove } });
    }
    function undoRemove() {
        var u = undoInfo;
        undoInfo = null;
        if (!u || !S.plan[u.day]) return;
        var items = S.plan[u.day].items;
        var at = Math.min(u.idx, items.length);
        items.splice(at, 0, u.item);
        justAdded = u.day + ':' + at;
        markDirty();
        rerender('rm-' + u.day + '-' + at);
        announce(t('הפריט הוחזר', 'Item restored'));
    }

    function openMove(day, idx) {
        var it = S.plan[day].items[idx];
        if (!it) return;
        var html = '<p class="tb-dlg-intro">' + esc(itemName(it)) + '</p><ul class="tb-opts">' + S.plan.map(function (d, i) {
            var cur = i === day;
            return '<li><button type="button" class="tb-opt' + (cur ? ' is-current' : '') + '" data-to="' + i + '"' + (cur ? ' disabled' : '') + '>' +
                '<span class="tb-day-num" aria-hidden="true">' + (i + 1) + '</span>' +
                '<span class="tb-opt-text"><span class="tb-item-name">' + esc(t('יום ' + (i + 1), 'Day ' + (i + 1))) + '</span>' +
                '<span class="tb-item-desc">' + esc([dayLabel(i), countText(d.items.length)].filter(Boolean).join(' · ')) + '</span>' +
                (cur ? '<span class="tb-opt-state">' + esc(t('היום הנוכחי', 'Current day')) + '</span>' : '') + '</span><span></span></button></li>';
        }).join('') + '</ul>';
        openDialog(t('העברה ליום אחר', 'Move to another day'), html, function (body) {
            TBP.$$('[data-to]', body).forEach(function (b) {
                b.addEventListener('click', function () { moveItem(day, idx, +b.getAttribute('data-to')); });
            });
        });
    }
    function moveItem(day, idx, to) {
        if (!S.plan[day] || !S.plan[to] || day === to) return;
        var it = S.plan[day].items.splice(idx, 1)[0];
        if (!it) return;
        delete it.role; // a moved transfer is no longer "the" arrival / departure
        var at = insertItem(to, it);
        justAdded = to + ':' + at;
        markDirty();
        closeDialog(false);
        rerender('mv-' + to + '-' + at, ['rm-' + to + '-' + at], true);
        announce(t('״' + itemName(it) + '״ הועבר ליום ' + (to + 1), '“' + itemName(it) + '” moved to day ' + (to + 1)));
    }

    function openHotel() {
        var D = destOf(S.dest);
        var html = '<p class="tb-dlg-intro">' + esc(t('מחיר משוער ללילה לחדר זוגי. לכל הטיול: ', 'Estimated price per double room per night. For the whole trip: ') + nightsText() + ', ' + roomsText() + '.') + '</p>' +
            '<ul class="tb-opts">' + D.hotels.map(function (h, k) {
                var cur = !!(S.hotel && S.hotel.id === h.id);
                return optionHtml(h, 'stay', 'data-hotel="' + k + '"' + (cur ? ' aria-current="true"' : ''), cur ? '✓ ' + t('נבחר', 'Selected') : '', cur);
            }).join('') +
            optionHtml({ icon: '🛏️', he: 'בלי מלון', en: 'No hotel', dhe: 'יש לכם איפה לישון, או שתזמינו לינה בעצמכם', den: 'You have somewhere to stay, or will book it yourselves', price: 0, per: 'free' },
                'stay', 'data-hotel="none"' + (!S.hotel ? ' aria-current="true"' : ''), !S.hotel ? '✓ ' + t('נבחר', 'Selected') : '', !S.hotel, '<strong>₪0</strong>') +
            '</ul>';
        openDialog(t('בחירת מלון', 'Choose a hotel'), html, function (body) {
            TBP.$$('[data-hotel]', body).forEach(function (b) {
                b.addEventListener('click', function () {
                    var v = b.getAttribute('data-hotel');
                    var next = v === 'none' ? null : cleanHotel(D.hotels[+v]);
                    var same = (next && S.hotel && next.id === S.hotel.id) || (!next && !S.hotel);
                    closeDialog(false);
                    if (!same) {
                        S.hotel = next;
                        markDirty();
                        announce(next ? t('נבחר: ', 'Selected: ') + itemName(next) : t('הלינה הוסרה מההערכה', 'Accommodation removed from the estimate'));
                    }
                    rerender('hotel');
                });
            });
        });
    }

    /* ---------------- setup changes ---------------- */
    function setDays(n) {
        n = clamp(n, 1, MAX_DAYS);
        if (n === S.days) { renderSetup(); return; }
        if (!S.plan.length) { S.days = n; persist(); renderSetup(); return; }
        var lost = 0;
        for (var i = n; i < S.plan.length; i++) S.plan[i].items.forEach(function (it) { if (it.role !== 'out') lost++; });
        var go = lost ? TBP.confirm({
            title: t('לקצר את הטיול ל' + daysText(n) + '?', 'Shorten the trip to ' + daysText(n) + '?'),
            message: t('בימים שיוסרו יש ' + (lost === 1 ? 'פריט אחד שיימחק' : lost + ' פריטים שיימחקו') + ' מהמסלול.',
                'The days you remove contain ' + (lost === 1 ? '1 item' : lost + ' items') + ', which will be removed from the plan.'),
            confirmText: t('קיצור המסלול', 'Shorten the plan'), cancelText: t('ביטול', 'Cancel'), danger: true
        }) : Promise.resolve(true);
        go.then(function (ok) {
            if (!ok) { renderSetup(); return; }
            var out = null;
            S.plan.forEach(function (d) {
                for (var k = d.items.length - 1; k >= 0; k--) if (d.items[k].role === 'out') { out = d.items.splice(k, 1)[0]; break; }
            });
            while (S.plan.length < n) S.plan.push({ items: [] });
            S.plan.length = n;
            if (out) S.plan[n - 1].items.push(out);
            S.days = n;
            markDirty();
            rerender();
            announce(t('המסלול עודכן ל' + daysText() + '. סה״כ משוער: ', 'The plan now has ' + daysText() + '. Estimated total: ') + money(totals().total));
        });
    }
    function setTravelers(n) {
        n = clamp(n, 1, MAX_TRAVELERS);
        if (n === S.travelers) { renderSetup(); return; }
        S.travelers = n;
        S.rooms = S.roomsAuto ? autoRooms() : clamp(S.rooms, 1, n);
        if (!S.plan.length) { persist(); renderSetup(); return; }
        markDirty();
        rerender();
        announceTotal();
    }
    var announceTotal = TBP.debounce(function () {
        announce(travelersText() + '. ' + t('סה״כ משוער: ', 'Estimated total: ') + money(totals().total));
    }, 700);
    function setStart(v) {
        v = parseDay(v) ? v : '';
        if (v === S.start) return;
        S.start = v;
        if (S.plan.length) { markDirty(); rerender(); } else { persist(); renderSetup(); }
    }
    function setRooms(n) {
        n = clamp(n, 1, S.travelers);
        if (n === S.rooms) return;
        S.rooms = n;
        S.roomsAuto = false;
        markDirty();
        rerender(null, ['rooms+', 'rooms-']);
    }

    function confirmReplace(newDest) {
        if (!S.plan.length || (!S.dirty && !S.tripId)) return Promise.resolve(true);
        var from = destName(), to = destName(newDest || S.dest);
        return TBP.confirm({
            title: newDest && newDest !== S.dest ? t('לבנות מסלול חדש ל' + to + '?', 'Build a new plan for ' + to + '?') : t('להתחיל מחדש?', 'Start over?'),
            message: S.tripId
                ? t('המסלול השמור ל' + from + ' יישאר באזור האישי, וכאן ייבנה מסלול חדש.', 'Your saved ' + from + ' plan stays in your account; a new plan is built here.')
                : t('השינויים שעשיתם במסלול ל' + from + ' יימחקו.', 'The changes you made to the ' + from + ' plan will be lost.'),
            confirmText: t('מסלול חדש', 'New plan'),
            cancelText: t('המשך עריכה', 'Keep editing')
        });
    }
    function changeDest(slug) {
        if (!destOf(slug)) return;
        if (slug === S.dest && S.plan.length) { renderSetup(); return; }
        if (!S.plan.length) { S.dest = slug; persist(); renderSetup(); return; }
        confirmReplace(slug).then(function (ok) {
            if (!ok) { renderSetup(); return; }
            S.dest = slug;
            generate();
        });
    }
    function restart() {
        confirmReplace(null).then(function (ok) { if (ok) generate(); });
    }

    /* ---------------- save / rename / load ---------------- */
    function saveErr(err) {
        var m = (err && (err.message || err.details)) || '';
        if (/itineraries limit/i.test(m)) {
            return t('אפשר לשמור עד 100 מסלולים. מחקו מסלול ישן באזור האישי ונסו שוב.', 'You can keep up to 100 itineraries. Delete an old one in your account and try again.');
        }
        return TBP.errMsg(err);
    }
    function askSignIn() {
        persistNow();
        return TBP.confirm({
            title: t('שמירה באזור האישי', 'Save to your account'),
            message: t('כדי לשמור את המסלול צריך להתחבר או להירשם — זה בחינם. בינתיים המסלול שמור בדפדפן הזה ויחכה לכם כאן.',
                'Sign in or create a free account to save this itinerary. Meanwhile it is kept in this browser and will be waiting for you here.'),
            confirmText: t('כניסה / הרשמה', 'Sign in / Sign up'),
            cancelText: t('לא עכשיו', 'Not now')
        }).then(function (ok) {
            if (!ok) return;
            TBP.ss.set('tbp_after_login', 'trip-builder.html?save=1');
            location.href = 'dashboard.html';
        });
    }
    function save() {
        if (S.saving || !S.plan.length) return;
        if (!TBP.sb) {
            TBP.toast(t('השמירה לא זמינה כרגע — נסו שוב מאוחר יותר.', 'Saving is not available right now — please try again later.'), 'error');
            return;
        }
        persistNow();
        TBP.getUser().then(function (user) {
            if (!user) return askSignIn();
            var name = S.tripId ? Promise.resolve(S.title || defaultTitle()) : TBP.confirm({
                title: t('שם למסלול', 'Name your itinerary'),
                message: t('כך הוא יופיע באזור האישי.', 'This is how it will appear in your account.'),
                input: { label: t('שם המסלול', 'Itinerary name'), value: S.title || defaultTitle(), maxLength: 120, required: true },
                confirmText: t('שמירה', 'Save')
            });
            return name.then(function (title) {
                if (title == null || title === false) return;
                return doSave(user, str(title, 120) || defaultTitle());
            });
        });
    }
    function doSave(user, title) {
        S.saving = true;
        renderSaveState();
        var row = {
            title: title, destination: destName(), start_date: S.start || null, days: S.days, travelers: S.travelers,
            plan: planJson(), total_estimate: Math.round(totals().total)
        };
        var isNew = !S.tripId;
        var first = S.tripId
            ? TBP.sb.from('saved_trips').update(row).eq('id', S.tripId).select('id, updated_at')
            : Promise.resolve(null);
        return Promise.resolve(first).then(function (res) {
            if (res && res.error) throw res.error;
            if (res && res.data && res.data.length) return res.data[0];
            isNew = true; // new, or the saved copy is gone / belongs to someone else → save a new one
            return Promise.resolve(TBP.sb.from('saved_trips').insert(Object.assign({ user_id: user.id }, row)).select('id, updated_at').single())
                .then(function (r2) { if (r2.error) throw r2.error; return r2.data; });
        }).then(function (saved) {
            S.saving = false;
            S.tripId = saved.id;
            S.title = title;
            S.dirty = false;
            S.base = saved.updated_at || '';
            setUrl(saved.id);
            persistNow();
            rerender();
            if (isNew) TBP.track('trip_builder_save', { destination: S.dest, days: S.days, travelers: S.travelers });
            TBP.toast(isNew ? t('המסלול נשמר באזור האישי.', 'Your itinerary was saved to your account.') : t('השינויים נשמרו.', 'Your changes were saved.'), 'success',
                { action: { label: t('למסלולים שלי', 'My itineraries'), href: 'dashboard.html#trips' } });
        }).catch(function (err) {
            S.saving = false;
            renderSaveState();
            TBP.toast(saveErr(err), 'error');
        });
    }
    function rename() {
        TBP.confirm({
            title: t('שינוי שם', 'Rename'),
            input: { label: t('שם המסלול', 'Itinerary name'), value: S.title || defaultTitle(), maxLength: 120, required: true },
            confirmText: t('שמירה', 'Save')
        }).then(function (v) {
            v = str(v, 120);
            if (!v || v === S.title) return;
            if (!S.tripId || !TBP.sb) { S.title = v; persist(); rerender('rename'); return; }
            Promise.resolve(TBP.sb.from('saved_trips').update({ title: v }).eq('id', S.tripId).select('id')).then(function (res) {
                if (res.error) throw res.error;
                if (!res.data || !res.data.length) throw new Error(t('המסלול לא נמצא', 'Itinerary not found'));
                S.title = v;
                persistNow();
                rerender('rename');
                TBP.toast(t('השם עודכן.', 'Name updated.'), 'success');
            }).catch(function (err) { TBP.toast(saveErr(err), 'error'); });
        });
    }

    function loadTrip(id, draft) {
        if (!UUID_RE.test(id || '')) {
            setUrl('');
            showNotice('warning', t('הקישור למסלול לא תקין.', 'This itinerary link is not valid.'), [{ label: t('למסלולים שלי', 'My itineraries'), href: 'dashboard.html#trips' }]);
            return;
        }
        if (!TBP.sb) {
            showNotice('error', t('אי אפשר לפתוח מסלולים שמורים כרגע. נסו שוב מאוחר יותר.', 'Saved itineraries cannot be opened right now. Please try again later.'));
            return;
        }
        renderLoading();
        TBP.getUser().then(function (user) {
            if (!user) {
                TBP.ss.set('tbp_after_login', 'trip-builder.html?trip=' + id);
                S.plan = [];
                renderAll();
                showNotice('info', t('כדי לפתוח מסלול שמור צריך להתחבר לאזור האישי.', 'Sign in to open a saved itinerary.'),
                    [{ label: t('כניסה', 'Sign in'), href: 'dashboard.html' }]);
                return;
            }
            return Promise.resolve(TBP.sb.from('saved_trips').select('id, title, destination, start_date, days, travelers, plan, updated_at').eq('id', id).maybeSingle())
                .then(function (res) {
                    if (res.error) throw res.error;
                    var row = res.data;
                    if (!row) {
                        // Not in this account (deleted, or signed in as someone else): keep the local copy as a new plan.
                        if (draft && draft.tripId === id && draftHasPlan(draft) && hydrate(draft)) {
                            S.tripId = null;
                            S.dirty = true;
                            setUrl('');
                            persistNow();
                            renderAll();
                            showNotice('warning', t('המסלול השמור לא נמצא בחשבון הזה. המשכנו עם העותק שבדפדפן — שמרו אותו כמסלול חדש.',
                                'The saved itinerary was not found in this account. We kept the copy from this browser — save it as a new itinerary.'));
                        } else {
                            setUrl('');
                            S.plan = [];
                            renderAll();
                            showNotice('warning', t('המסלול לא נמצא — ייתכן שנמחק.', 'This itinerary was not found — it may have been deleted.'),
                                [{ label: t('למסלולים שלי', 'My itineraries'), href: 'dashboard.html#trips' }]);
                        }
                        return;
                    }
                    // Unsaved edits made in this browser are kept when they were made on top of
                    // the version that is still saved; if the trip was saved again since
                    // (e.g. on another device) the saved version wins, with a way back.
                    var local = !!(draft && draft.tripId === row.id && draft.dirty && draftHasPlan(draft));
                    var useDraft = local && draft.base === row.updated_at;
                    if (!(useDraft ? hydrate(draft) : hydrate(fromRow(row)))) {
                        S.plan = [];
                        renderAll();
                        showNotice('error', t('לא הצלחנו לפתוח את המסלול הזה.', 'We could not open this itinerary.'));
                        return;
                    }
                    if (!S.plan.length) S.plan = suggest(S.dest, S.days); // an empty plan would hide the editor
                    S.base = row.updated_at || '';
                    setUrl(row.id);
                    persistNow();
                    renderAll();
                    if (useDraft) {
                        TBP.toast(t('שחזרנו שינויים שעוד לא נשמרו.', 'We restored changes you had not saved yet.'), 'info', {
                            duration: 9000,
                            action: { label: t('ביטול השינויים', 'Discard them'), onClick: function () { hydrate(fromRow(row)); S.dirty = false; persistNow(); renderAll(); } }
                        });
                    } else if (local) {
                        TBP.toast(t('המסלול נשמר מאז במקום אחר, אז פתחנו את הגרסה השמורה.', 'This itinerary was saved again elsewhere, so we opened the saved version.'), 'info', {
                            duration: 9000,
                            action: { label: t('שחזור השינויים שלי', 'Restore my changes'), onClick: function () { hydrate(draft); S.base = row.updated_at || ''; S.dirty = true; persistNow(); renderAll(); } }
                        });
                    }
                    if (pendingSave) { pendingSave = false; save(); }
                });
        }).catch(function (err) {
            S.plan = [];
            renderAll();
            showNotice('error', TBP.errMsg(err), [{ label: t('נסו שוב', 'Try again'), onClick: function () { clearNotice(); loadTrip(id, draft); } }]);
        });
    }

    /* ---------------- events ---------------- */
    function bind() {
        var form = $('tbSetup');
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            if (S.plan.length) { setDays($('tbDays').value); setTravelers($('tbTravelers').value); return; }
            S.dest = destOf($('tbDest').value) ? $('tbDest').value : S.dest;
            S.days = clamp($('tbDays').value, 1, MAX_DAYS);
            S.travelers = clamp($('tbTravelers').value, 1, MAX_TRAVELERS);
            S.start = parseDay($('tbStart').value) ? $('tbStart').value : '';
            generate();
        });
        $('tbDest').addEventListener('change', function () { changeDest(this.value); });
        $('tbDays').addEventListener('change', function () { setDays(this.value); });
        $('tbTravelers').addEventListener('change', function () { setTravelers(this.value); });
        $('tbStart').addEventListener('change', function () { setStart(this.value); });
        TBP.$$('[data-step]').forEach(function (b) {
            b.addEventListener('click', function () {
                var dir = +b.getAttribute('data-dir');
                if (b.getAttribute('data-step') === 'days') setDays(S.days + dir); else setTravelers(S.travelers + dir);
            });
        });
        $('tbRestart').addEventListener('click', restart);

        $('tbPlan').addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-act]') : null;
            if (!b || b.disabled) return;
            var act = b.getAttribute('data-act'), day = +b.getAttribute('data-day'), idx = +b.getAttribute('data-idx');
            if (act === 'add') openAdd(b.getAttribute('data-cat'), day);
            else if (act === 'remove') removeItem(day, idx);
            else if (act === 'move') openMove(day, idx);
            else if (act === 'hotel') openHotel();
            else if (act === 'rooms') setRooms(S.rooms + (+b.getAttribute('data-dir')));
            else if (act === 'rename') rename();
        });

        $('tbSave').addEventListener('click', save);
        $('tbCopy').addEventListener('click', copyPlan);
        $('tbPrint').addEventListener('click', function () { window.print(); });
        var markQuote = function () {
            TBP.ss.set('tbp_quote_notes', quoteNotes());
            TBP.track('trip_builder_quote', { destination: S.dest, days: S.days, travelers: S.travelers });
        };
        $('tbQuote').addEventListener('click', markQuote);
        $('tbQuote').addEventListener('auxclick', function (e) { if (e.button === 1) markQuote(); });
        $('tbMbSummary').addEventListener('click', function () {
            var side = $('tbSide');
            side.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
            $('tbSumTitle').focus({ preventScroll: true });
        });

        $('tbDlgClose').addEventListener('click', function () { closeDialog(); });
        $('tbOverlay').addEventListener('mousedown', function (e) { if (e.target === this) closeDialog(); });
        document.addEventListener('keydown', onDialogKey);

        // A nicer file name when saving the print as PDF.
        var docTitle = document.title;
        window.addEventListener('beforeprint', function () { if (S.plan.length) document.title = planTitle() + ' — Travel By Petal'; });
        window.addEventListener('afterprint', function () { document.title = docTitle; });

        // Hide the bottom bar while the summary itself is on screen.
        if ('IntersectionObserver' in window) {
            new IntersectionObserver(function (entries) {
                $('tbMobileBar').classList.toggle('is-away', entries[0].isIntersecting);
            }, { threshold: 0.15 }).observe($('tbSide'));
        }
        // Another tab saved / changed the draft: keep this one in step if it has nothing of its own.
        window.addEventListener('storage', function (e) {
            if (e.key !== DRAFT_KEY || dlg.open || S.saving) return;
            var d = readDraft();
            if (d && draftHasPlan(d) && (!S.dirty || d.tripId === S.tripId) && d.ts > Date.now() - 60000 && hydrate(d)) renderAll();
        });
    }

    /* ---------------- start ---------------- */
    function startFromDraft(draft, opts) {
        opts = opts || {};
        if (draft && draft.tripId && draftHasPlan(draft)) { loadTrip(draft.tripId, draft); return; }
        if (draft && hydrate(draft)) {
            renderAll();
            if (S.plan.length && !opts.quiet) {
                TBP.toast(t('המשכנו מאיפה שעצרתם.', 'Picking up where you left off.'), 'info', {
                    duration: 7000,
                    action: { label: t('מסלול חדש', 'New plan'), onClick: startNew }
                });
            }
            if (pendingSave && S.plan.length) { pendingSave = false; save(); }
            return;
        }
        renderAll();
    }
    function startNew() {
        confirmReplace(null).then(function (ok) {
            if (!ok) return;
            var keep = { dest: S.dest, days: S.days, travelers: S.travelers, start: S.start };
            S.plan = []; S.hotel = null; S.tripId = null; S.title = ''; S.dirty = false;
            Object.assign(S, keep);
            S.rooms = autoRooms(); S.roomsAuto = true;
            setUrl('');
            clearNotice();
            persistNow();
            renderAll();
            var sel = $('tbDest');
            if (sel) sel.focus();
        });
    }

    function init() {
        var plan = $('tbPlan');
        if (!plan) return;
        EMPTY_HTML = plan.innerHTML;
        plan.setAttribute('data-state', 'empty');
        $('tbDest').innerHTML = DATA.order.map(function (slug) {
            var d = DATA.destinations[slug];
            return '<option value="' + esc(slug) + '">' + esc(d.emoji + ' ' + (EN ? d.en : d.he)) + '</option>';
        }).join('');
        $('tbStart').min = todayIso();
        bind();

        var p;
        try { p = new URLSearchParams(location.search); } catch (e) { p = { get: function () { return null; } }; }
        var trip = p.get('trip'), destParam = matchDest(p.get('dest')), isNew = p.get('new') === '1';
        pendingSave = p.get('save') === '1';
        var draft = readDraft();

        if (trip) { loadTrip(trip, draft); return; }
        if (pendingSave || isNew) setUrl('');

        if (isNew) {
            if (draftHasPlan(draft) && draft.dirty) {
                // Don't silently throw away unsaved work.
                hydrate(draft);
                renderAll();
                confirmReplace(null).then(function (ok) {
                    if (!ok) return;
                    var keep = destParam || S.dest;
                    S.plan = []; S.hotel = null; S.tripId = null; S.title = ''; S.dirty = false; S.dest = keep;
                    persistNow();
                    renderAll();
                });
                return;
            }
            if (draft) { draft.plan = []; draft.tripId = null; draft.title = ''; draft.dirty = false; hydrate(draft); }
            if (destParam) S.dest = destParam;
            persistNow();
            renderAll();
            return;
        }
        if (destParam) {
            if (draftHasPlan(draft) && (draft.dest === destParam || draft.dirty)) {
                startFromDraft(draft, { quiet: draft.dest !== destParam });
                if (draft.dest !== destParam) {
                    TBP.toast(t('יש לכם מסלול ל' + destName(draft.dest) + ' שעוד לא נשמר.', 'You have an unsaved ' + destName(draft.dest) + ' plan.'), 'info', {
                        duration: 9000,
                        action: { label: t('מסלול ל' + destName(destParam), destName(destParam) + ' plan'), onClick: function () { changeDest(destParam); } }
                    });
                }
                return;
            }
            if (draft) hydrate(draft);
            S.dest = destParam;
            S.plan = [];
            generate();
            return;
        }
        startFromDraft(draft);
    }

    TBP.onReady(init);
})();
