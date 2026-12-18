/* =========================================================
   Admin — site content: destinations, testimonials, blog posts.
   One declarative editor (fields + validation) shared by all three.
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const sb = TBP.sb;
    const { html, t } = ADM;

    const isHttps = v => /^https:\/\/[^\s"'<>]+$/i.test(v);
    const ctaOk = v => !v || /^#[\w-]*$/.test(v) || isHttps(v) || /^[\w-]+\.html(\?[\w=&%.-]*)?(#[\w-]*)?$/.test(v);
    const slugOk = v => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
    const slugify = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
    const stars = n => '★★★★★'.slice(0, Math.max(0, Math.min(5, n || 0))) + '☆☆☆☆☆'.slice(0, 5 - Math.max(0, Math.min(5, n || 0)));

    /* ---------- Generic field rendering / reading ---------- */
    function fieldTpl(f, row) {
        const id = 'cf_' + f.name;
        const raw = row ? row[f.name] : undefined;
        const v = raw === undefined || raw === null ? (typeof f.default === 'function' ? f.default() : f.default) : raw;
        const label = t(f.he, f.en) + (f.required ? ' *' : '');
        const cls = 'field' + (f.full ? ' full' : '');
        const hintId = id + '_h';
        const hint = f.hint ? html`<span class="field-hint" id="${hintId}">${t(f.hint[0], f.hint[1])}</span>` : '';
        const dirAttr = f.dir ? ADM.raw(' dir="' + f.dir + '"') : '';
        const desc = f.hint ? ADM.raw(' aria-describedby="' + hintId + '"') : '';
        const ph = f.placeholder ? html` placeholder="${t(f.placeholder[0], f.placeholder[1])}"` : '';
        if (f.type === 'switch') {
            return html`<div class="${cls} field-inline"><label class="switch"><input type="checkbox" name="${f.name}" id="${id}"${v ? ADM.raw(' checked') : ''}><span class="tr" aria-hidden="true"></span>${label}</label></div>`;
        }
        if (f.type === 'textarea' || f.type === 'lines') {
            const val = f.type === 'lines' ? (Array.isArray(v) ? v.join('\n') : (v || '')) : (v || '');
            return html`<div class="${cls}"><label for="${id}">${label}</label><textarea id="${id}" name="${f.name}" rows="${f.rows || 4}" maxlength="${f.max || 20000}"${dirAttr}${desc}${ph}>${val}</textarea>${hint}</div>`;
        }
        if (f.type === 'select') {
            return html`<div class="${cls}"><label for="${id}">${label}</label><select id="${id}" name="${f.name}">${f.options.map(o =>
                html`<option value="${o[0]}"${String(o[0]) === String(v) ? ADM.raw(' selected') : ''}>${t(o[1], o[2] || o[1])}</option>`)}</select>${hint}</div>`;
        }
        const val = f.type === 'tags' ? (Array.isArray(v) ? v.join(', ') : (v || '')) : (v == null ? '' : v);
        const type = f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text';
        return html`<div class="${cls}"><label for="${id}">${label}</label>
            ${f.preview ? html`<div class="img-preview" data-preview="${f.name}" style="background-image:${TBP.cssUrl(val)}" role="img" aria-label="${t('תצוגה מקדימה של התמונה', 'Image preview')}"></div>` : ''}
            <input id="${id}" name="${f.name}" type="${type}" value="${val}"${f.max ? ADM.raw(' maxlength="' + f.max + '"') : ''}${dirAttr}${desc}${ph}>${hint}
            ${f.slugFrom ? html`<button type="button" class="link-like small" data-act="slugify" data-from="${f.slugFrom}" style="align-self:flex-start">${t('יצירה אוטומטית מהכותרת באנגלית', 'Generate from the English title')}</button>` : ''}</div>`;
    }

    function readField(form, f) {
        const el = form.querySelector('[name="' + f.name + '"]');
        if (!el) return undefined;
        if (f.type === 'switch') return el.checked;
        const v = el.value;
        if (f.type === 'number') return v === '' ? 0 : Math.round(Number(v)) || 0;
        if (f.type === 'lines') return v.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 12);
        if (f.type === 'tags') return v.split(',').map(s => s.trim()).filter(Boolean).slice(0, 12);
        if (f.type === 'select') return f.numeric ? Number(v) : v;
        return v.trim();
    }

    function validateForm(form, cfg, data) {
        let first = null;
        cfg.fields.forEach(f => {
            const el = form.querySelector('[name="' + f.name + '"]');
            if (!el || f.type === 'switch') return;
            const v = data[f.name];
            let msg = '';
            if (f.required && (v === '' || v == null || (Array.isArray(v) && !v.length))) msg = t('שדה חובה: ', 'Required: ') + t(f.he, f.en);
            else if (f.validate && v !== '' && v != null) msg = f.validate(v) || '';
            el.setAttribute('aria-invalid', msg ? 'true' : 'false');
            if (msg && !first) first = { el, msg };
        });
        const box = form.querySelector('#cMsg');
        box.textContent = first ? first.msg : '';
        if (first) first.el.focus();
        return !first;
    }

    /* ---------- One content section ---------- */
    function contentSection(cfg) {
        let root = null;
        let rows = null;
        let q = '';

        const visibleKey = cfg.visible;
        const titleOf = r => cfg.titleOf(r) || t('ללא שם', 'Untitled');

        function filtered() {
            return (rows || []).filter(r => ADM.matches(q, ...cfg.searchIn.map(k => r[k])));
        }

        function listTpl() {
            if (!rows.length) {
                return ADM.emptyTpl(cfg.empty[0], t(cfg.empty[1], cfg.empty[2]), t(cfg.empty[3], cfg.empty[4]),
                    html`<button type="button" class="btn btn-primary btn-sm" data-act="new">+ ${t(cfg.newLabel[0], cfg.newLabel[1])}</button>`);
            }
            const list = filtered();
            if (!list.length) return ADM.emptyTpl('🔍', t('לא נמצאו תוצאות', 'No results'), '');
            const canMove = cfg.sortable && !q;
            return html`<div class="tbl-wrap"><table class="tbl"><caption class="visually-hidden">${t(cfg.title[0], cfg.title[1])}</caption>
                <thead><tr>${cfg.heads.map(h => html`<th scope="col" class="${h[2] || ''}">${t(h[0], h[1])}</th>`)}
                <th scope="col">${t(cfg.visibleHead[0], cfg.visibleHead[1])}</th>${canMove ? html`<th scope="col">${t('סדר', 'Order')}</th>` : ''}
                <th scope="col"><span class="visually-hidden">${t('פעולות', 'Actions')}</span></th></tr></thead>
                <tbody>${list.map((r, i) => html`<tr data-open="${r.id}">${cfg.cells(r)}
                    <td data-label="${t(cfg.visibleHead[0], cfg.visibleHead[1])}"><label class="switch"><input type="checkbox" data-act="visible" data-id="${r.id}"${r[visibleKey] ? ADM.raw(' checked') : ''}>
                        <span class="tr" aria-hidden="true"></span><span class="visually-hidden">${t(cfg.visibleHead[0], cfg.visibleHead[1]) + ': ' + titleOf(r)}</span></label></td>
                    ${canMove ? html`<td data-label="${t('סדר', 'Order')}"><span class="row-btns">
                        <button type="button" class="icon-btn" data-act="move" data-dir="-1" data-id="${r.id}" ${i === 0 ? ADM.raw('disabled') : ''} aria-label="${t('הזזה למעלה: ', 'Move up: ') + titleOf(r)}">▲</button>
                        <button type="button" class="icon-btn" data-act="move" data-dir="1" data-id="${r.id}" ${i === list.length - 1 ? ADM.raw('disabled') : ''} aria-label="${t('הזזה למטה: ', 'Move down: ') + titleOf(r)}">▼</button></span></td>` : ''}
                    <td class="act" data-label=""><span class="row-btns">
                        ${cfg.preview ? html`<a class="icon-btn" href="${cfg.preview(r)}" target="_blank" rel="noopener" aria-label="${t('צפייה באתר: ', 'View on the site: ') + titleOf(r)}" title="${t('צפייה', 'View')}">↗</a>` : ''}
                        <button type="button" class="icon-btn" data-act="edit" data-id="${r.id}" aria-label="${t('עריכה: ', 'Edit: ') + titleOf(r)}" title="${t('עריכה', 'Edit')}">✎</button>
                        <button type="button" class="icon-btn danger" data-act="delete" data-id="${r.id}" aria-label="${t('מחיקה: ', 'Delete: ') + titleOf(r)}" title="${t('מחיקה', 'Delete')}">🗑️</button>
                    </span></td></tr>`)}</tbody></table></div>
                ${cfg.sortable && q ? html`<p class="small muted">${t('כדי לשנות סדר, נקו את החיפוש.', 'Clear the search to reorder.')}</p>` : ''}`;
        }

        function render() {
            if (!root || !rows) return;
            ADM.set(root.querySelector('[data-slot="list"]'), listTpl());
        }

        async function load() {
            const box = root.querySelector('[data-slot="list"]');
            if (!rows) ADM.set(box, ADM.loadingTpl(5)); else box.classList.add('is-loading');
            const r = await ADM.q(sb.from(cfg.table).select('*').order(cfg.order[0], { ascending: cfg.order[1] }).order('created_at', { ascending: false }));
            box.classList.remove('is-loading');
            if (r.error) { ADM.set(box, ADM.errorTpl(r.error, 'retry')); return false; }
            rows = r.data || [];
            if (cfg.table === 'destinations') ADM.data.destTitles = null; // analytics re-reads titles
            render();
            return true;
        }

        function openEditor(id) {
            const row = id ? rows.find(r => r.id === id) : null;
            if (id && !row) { TBP.toast(t('הפריט לא נמצא', 'Item not found'), 'warn'); return; }
            // New items go to the end of the list.
            const base = row || (cfg.sortable ? { sort_order: Math.max(0, ...rows.map(r => r.sort_order || 0)) + 10 } : null);
            const body = html`<form id="cForm" novalidate>
                ${cfg.editorNote ? html`<div class="hint-box">${t(cfg.editorNote[0], cfg.editorNote[1])}</div>` : ''}
                <div class="form-grid">${cfg.fields.map(f => fieldTpl(f, base))}</div>
                <p id="cMsg" class="form-msg error" role="alert"></p></form>`;
            let snapshot = '';
            let saving = false;
            const el = ADM.drawer.open({
                key: cfg.name + '/' + (row ? row.id : 'new'),
                wide: true,
                title: row ? titleOf(row) : t(cfg.newLabel[0], cfg.newLabel[1]),
                sub: row && row.updated_at ? t('עודכן ', 'Updated ') + ADM.dateTime(row.updated_at) : '',
                body,
                foot: html`${row ? html`<button type="button" class="btn btn-danger-outline btn-sm" data-act="c-delete">🗑️ ${t('מחיקה', 'Delete')}</button>` : ''}
                    ${row && cfg.preview ? html`<a class="btn btn-ghost btn-sm" href="${cfg.preview(row)}" target="_blank" rel="noopener">↗ ${t('צפייה באתר', 'View on site')}</a>` : ''}
                    <span class="end"><button type="button" class="btn btn-ghost btn-sm" data-drawer-close>${t('ביטול', 'Cancel')}</button>
                    <button type="button" class="btn btn-primary btn-sm" data-act="c-save">${t('שמירה', 'Save')}</button></span>`,
                isDirty: () => !saving && JSON.stringify(read(el.querySelector('#cForm'))) !== snapshot
            });
            const form = el.querySelector('#cForm');
            const read = f => { const o = {}; cfg.fields.forEach(x => { o[x.name] = readField(f, x); }); return o; };
            snapshot = JSON.stringify(read(form));
            form.addEventListener('submit', e => e.preventDefault());
            form.addEventListener('input', e => {
                const p = form.querySelector('[data-preview="' + e.target.name + '"]');
                if (p) p.style.backgroundImage = isHttps(e.target.value.trim()) ? TBP.cssUrl(e.target.value.trim()) : 'none';
            });
            el.addEventListener('click', async e => {
                const b = e.target.closest('[data-act]');
                if (!b) return;
                const act = b.getAttribute('data-act');
                if (act === 'slugify') {
                    const src = form.querySelector('[name="' + b.getAttribute('data-from') + '"]');
                    const s = slugify(src && src.value);
                    if (!s) { TBP.toast(t('כתבו קודם כותרת באנגלית', 'Write an English title first'), 'warn'); return; }
                    form.querySelector('[name="slug"]').value = s;
                } else if (act === 'c-save') {
                    const data = read(form);
                    if (!validateForm(form, cfg, data)) return;
                    if (cfg.beforeSave) cfg.beforeSave(data, row);
                    saving = true;
                    b.disabled = true;
                    const res = await ADM.q(row ? sb.from(cfg.table).update(data).eq('id', row.id).select().single() : sb.from(cfg.table).insert(data).select().single());
                    b.disabled = false;
                    saving = false;
                    if (res.error) {
                        if (res.error.code === '23505' && form.querySelector('[name="slug"]')) {
                            const s = form.querySelector('[name="slug"]');
                            s.setAttribute('aria-invalid', 'true');
                            s.focus();
                            form.querySelector('#cMsg').textContent = t('המזהה (slug) הזה כבר בשימוש — בחרו אחר', 'This slug is already taken — choose another');
                        } else {
                            form.querySelector('#cMsg').textContent = TBP.errMsg(res.error);
                        }
                        return;
                    }
                    const i = rows.findIndex(r => r.id === res.data.id);
                    if (i >= 0) rows[i] = res.data; else rows.push(res.data);
                    rows.sort(cfg.sortable ? (a, b2) => (a.sort_order || 0) - (b2.sort_order || 0) : (a, b2) => new Date(b2.created_at) - new Date(a.created_at));
                    snapshot = JSON.stringify(read(form));
                    TBP.toast(row ? t('השינויים נשמרו', 'Changes saved') : t('נוסף בהצלחה', 'Added'), 'success');
                    await ADM.drawer.close(true);
                    render();
                } else if (act === 'c-delete') {
                    remove(row);
                }
            });
        }

        async function remove(row) {
            const ok = await TBP.confirm({
                title: t('למחוק?', 'Delete?'),
                message: '"' + titleOf(row) + '" ' + t('יימחק לצמיתות מהאתר.', 'will be permanently removed from the site.') + (cfg.deleteNote ? '\n' + t(cfg.deleteNote[0], cfg.deleteNote[1]) : ''),
                confirmText: t('מחיקה', 'Delete'), danger: true
            });
            if (!ok) return;
            const r = await ADM.run(sb.from(cfg.table).delete().eq('id', row.id), t('נמחק', 'Deleted'));
            if (!r) return;
            rows = rows.filter(x => x.id !== row.id);
            if (ADM.drawer.isOpen()) await ADM.drawer.close(true);
            render();
        }

        async function toggleVisible(input) {
            const row = rows.find(r => r.id === input.getAttribute('data-id'));
            if (!row) return;
            const on = input.checked;
            const patch = { [visibleKey]: on };
            if (cfg.beforeToggle) cfg.beforeToggle(patch, row);
            input.disabled = true;
            const r = await ADM.run(sb.from(cfg.table).update(patch).eq('id', row.id).select().single(),
                on ? t(cfg.visibleMsgs[0][0], cfg.visibleMsgs[0][1]) : t(cfg.visibleMsgs[1][0], cfg.visibleMsgs[1][1]));
            input.disabled = false;
            if (!r) { input.checked = !on; return; }
            Object.assign(row, r.data);
            render();
        }

        async function move(id, dir) {
            const list = rows.slice();
            const i = list.findIndex(r => r.id === id);
            const j = i + dir;
            if (i < 0 || j < 0 || j >= list.length) return;
            [list[i], list[j]] = [list[j], list[i]];
            const box = root.querySelector('[data-slot="list"]');
            box.classList.add('is-loading');
            // one atomic call: renumbers 10, 20, 30… and logs a single "reordered" entry
            const res = await ADM.q(sb.rpc('admin_reorder_content', { p_table: cfg.table, p_ids: list.map(r => r.id) }));
            box.classList.remove('is-loading');
            if (res.error) { TBP.toast(TBP.errMsg(res.error), 'error'); await load(); return; }
            list.forEach((r, k) => { r.sort_order = (k + 1) * 10; });
            rows = list;
            render();
            const btn = root.querySelector('[data-act="move"][data-id="' + id + '"][data-dir="' + dir + '"]') || root.querySelector('[data-act="move"][data-id="' + id + '"]:not([disabled])');
            if (btn) btn.focus();
            TBP.toast(t('הסדר עודכן', 'Order updated'), 'success', { duration: 2000 });
        }

        ADM.section(cfg.name, {
            title: () => t(cfg.title[0], cfg.title[1]),
            sub: () => t(cfg.sub[0], cfg.sub[1]),
            init(el) {
                root = el;
                ADM.set(el, html`<div class="toolbar">
                    <label class="search grow"><span class="visually-hidden">${t('חיפוש', 'Search')}</span><input type="search" data-slot="q" placeholder="${t('חיפוש…', 'Search…')}"></label>
                    <span class="end">${cfg.extraLink ? html`<a class="btn btn-ghost btn-sm" href="${cfg.extraLink[0]}" target="_blank" rel="noopener">↗ ${t(cfg.extraLink[1], cfg.extraLink[2])}</a>` : ''}
                    <button type="button" class="btn btn-primary btn-sm" data-act="new">+ ${t(cfg.newLabel[0], cfg.newLabel[1])}</button></span></div>
                    <div data-slot="list"></div>`);
                ADM.onSearch(el.querySelector('[data-slot="q"]'), v => { q = v; render(); });
                el.addEventListener('change', e => {
                    const sw = e.target.closest('[data-act="visible"]');
                    if (sw) toggleVisible(sw);
                });
                el.addEventListener('click', e => {
                    const b = e.target.closest('[data-act]');
                    if (b) {
                        const act = b.getAttribute('data-act');
                        const id = b.getAttribute('data-id');
                        if (act === 'new') openEditor(null);
                        else if (act === 'edit') ADM.go(cfg.name, id);
                        else if (act === 'delete') { const r = rows.find(x => x.id === id); if (r) remove(r); }
                        else if (act === 'move') move(id, Number(b.getAttribute('data-dir')));
                        else if (act === 'retry') load();
                        return;
                    }
                    const row = e.target.closest('tr[data-open]');
                    if (row && !e.target.closest('a, button, select, input, label')) ADM.go(cfg.name, row.getAttribute('data-open'));
                });
            },
            async show(param) {
                const ok = await load();
                if (ok && param) openEditor(param);
            },
            refresh() { return load(); }
        });
    }

    const thumbCell = (img, title, sub) => html`<td class="primary" data-label=""><div class="cell-flex"><span class="thumb" style="background-image:${TBP.cssUrl(img)}" aria-hidden="true"></span>
        <div style="min-width:0"><div class="cell-main">${title}</div>${sub ? html`<div class="cell-sub">${sub}</div>` : ''}</div></div></td>`;

    /* ---------- Destinations ---------- */
    contentSection({
        name: 'destinations', table: 'destinations', order: ['sort_order', true], sortable: true, visible: 'is_active',
        title: ['יעדים', 'Destinations'], sub: ['כרטיסי היעדים בדף הבית', 'Destination cards on the home page'],
        newLabel: ['יעד חדש', 'New destination'],
        empty: ['🌍', 'עדיין אין יעדים', 'No destinations yet', 'הוסיפו יעד והוא יופיע בדף הבית.', 'Add a destination and it will appear on the home page.'],
        visibleHead: ['מוצג באתר', 'Visible'], visibleMsgs: [['היעד מוצג עכשיו באתר', 'The destination is now visible'], ['היעד הוסתר מהאתר', 'The destination is now hidden']],
        searchIn: ['title_he', 'title_en', 'slug', 'tag_he', 'tag_en'],
        titleOf: r => t(r.title_he || r.title_en, r.title_en || r.title_he),
        preview: () => 'index.html#destinations',
        extraLink: ['index.html#destinations', 'צפייה בדף הבית', 'View on the home page'],
        heads: [['יעד', 'Destination'], ['מזהה', 'Slug'], ['תגית', 'Tag']],
        cells: r => html`${thumbCell(r.image_url, t(r.title_he, r.title_en), t(r.title_en, r.title_he))}
            <td data-label="${t('מזהה', 'Slug')}"><span class="ltr mono small">${r.slug}</span></td>
            <td data-label="${t('תגית', 'Tag')}">${t(r.tag_he, r.tag_en) || '—'}</td>`,
        fields: [
            { name: 'title_he', he: 'שם היעד (עברית)', en: 'Title (Hebrew)', required: true, max: 120 },
            { name: 'title_en', he: 'שם היעד (אנגלית)', en: 'Title (English)', required: true, max: 120, dir: 'ltr' },
            { name: 'slug', he: 'מזהה קצר (slug)', en: 'Slug', required: true, max: 60, dir: 'ltr', slugFrom: 'title_en',
                hint: ['אותיות אנגליות קטנות, ספרות ומקפים, למשל: dubai', 'Lowercase letters, digits and dashes, e.g. dubai'],
                validate: v => (slugOk(v) ? '' : t('המזהה יכול להכיל רק a-z, 0-9 ומקפים', 'Only a-z, 0-9 and dashes are allowed')) },
            { name: 'sort_order', he: 'מיקום ברשימה (מספר קטן = מוקדם)', en: 'Position (lower = earlier)', type: 'number' },
            { name: 'tag_he', he: 'תגית (עברית)', en: 'Tag (Hebrew)', max: 60, placeholder: ['למשל: חופשת יוקרה', 'e.g. Luxury getaway'] },
            { name: 'tag_en', he: 'תגית (אנגלית)', en: 'Tag (English)', max: 60, dir: 'ltr' },
            { name: 'image_url', he: 'כתובת התמונה', en: 'Image URL', type: 'url', required: true, full: true, dir: 'ltr', max: 1000, preview: true,
                hint: ['קישור https לתמונה (למשל מ-Unsplash), רצוי ברוחב 1200 פיקסלים לפחות.', 'An https link to the image (e.g. Unsplash), ideally at least 1200px wide.'],
                validate: v => (isHttps(v) ? '' : t('נדרש קישור שמתחיל ב-https://', 'The link must start with https://')) },
            { name: 'highlights_he', he: 'נקודות בולטות (עברית — שורה לכל נקודה)', en: 'Highlights (Hebrew — one per line)', type: 'lines', rows: 4 },
            { name: 'highlights_en', he: 'נקודות בולטות (אנגלית)', en: 'Highlights (English)', type: 'lines', rows: 4, dir: 'ltr' },
            { name: 'best_time_he', he: 'העונה המומלצת (עברית)', en: 'Best time (Hebrew)', max: 120 },
            { name: 'best_time_en', he: 'העונה המומלצת (אנגלית)', en: 'Best time (English)', max: 120, dir: 'ltr' },
            { name: 'cta_url', he: 'קישור הכפתור', en: 'Button link', dir: 'ltr', max: 1000, default: '#trip-form',
                hint: ['#trip-form פותח את טופס הבקשה. אפשר גם קישור https (למשל לשותף).', '#trip-form opens the request form. An https link (e.g. a partner) also works.'],
                validate: v => (ctaOk(v) ? '' : t('קישור לא תקין — השתמשו ב-#trip-form או בקישור https', 'Invalid link — use #trip-form or an https link')) },
            { name: 'cta_text_he', he: 'טקסט הכפתור (עברית)', en: 'Button text (Hebrew)', max: 60, placeholder: ['למשל: לתכנון הטיול', 'e.g. Plan this trip'] },
            { name: 'cta_text_en', he: 'טקסט הכפתור (אנגלית)', en: 'Button text (English)', max: 60, dir: 'ltr' },
            { name: 'gradient', he: 'צבע רקע לכרטיס (לא חובה)', en: 'Card background gradient (optional)', dir: 'ltr', full: true, max: 300,
                placeholder: ['linear-gradient(135deg, #4facfe33, #00f2fe33)', 'linear-gradient(135deg, #4facfe33, #00f2fe33)'],
                validate: v => (TBP.safeGradient(v) ? '' : t('פורמט לא נתמך — השאירו ריק או השתמשו ב-linear-gradient(...)', 'Unsupported — leave empty or use linear-gradient(...)')) },
            { name: 'is_active', he: 'מוצג באתר', en: 'Visible on the site', type: 'switch', default: true, full: true }
        ],
        deleteNote: ['גולשים ששמרו את היעד יאבדו אותו מהרשימה שלהם.', 'Visitors who saved this destination will lose it from their list.']
    });

    /* ---------- Testimonials ---------- */
    contentSection({
        name: 'testimonials', table: 'testimonials', order: ['sort_order', true], sortable: true, visible: 'is_active',
        title: ['המלצות', 'Testimonials'], sub: ['ביקורות הלקוחות שמוצגות באתר', 'Customer reviews shown on the site'],
        newLabel: ['המלצה חדשה', 'New testimonial'],
        empty: ['⭐', 'עדיין אין המלצות', 'No testimonials yet', 'הוסיפו ביקורות אמיתיות של לקוחות (למשל מ-Google).', 'Add real customer reviews (e.g. from Google).'],
        visibleHead: ['מוצגת באתר', 'Visible'], visibleMsgs: [['ההמלצה מוצגת עכשיו באתר', 'The testimonial is now visible'], ['ההמלצה הוסתרה מהאתר', 'The testimonial is now hidden']],
        searchIn: ['author_name', 'review_text', 'trip_label'],
        titleOf: r => r.author_name,
        preview: () => 'index.html#testimonials',
        editorNote: ['הציגו רק ביקורות אמיתיות, בהסכמת הלקוחות — לפי חוק הגנת הצרכן אסור לפרסם ביקורות מפוברקות.', 'Only publish genuine reviews, with the customer\u2019s consent — fabricated reviews are illegal under consumer-protection law.'],
        heads: [['ממליץ/ה', 'Reviewer'], ['דירוג', 'Rating'], ['ההמלצה', 'Review']],
        cells: r => html`<td class="primary" data-label=""><div class="cell-flex"><span class="av" aria-hidden="true">${r.author_initials || ADM.initials(r.author_name)}</span>
                <div style="min-width:0"><div class="cell-main">${r.author_name}</div><div class="cell-sub">${r.trip_label || ''}</div></div></div></td>
            <td data-label="${t('דירוג', 'Rating')}"><span class="stars" aria-label="${(r.stars || 0) + t(' כוכבים', ' stars')}">${stars(r.stars)}</span></td>
            <td data-label="${t('ההמלצה', 'Review')}"><div class="clip" title="${r.review_text}">${r.review_text}</div></td>`,
        fields: [
            { name: 'author_name', he: 'שם הממליץ/ה', en: 'Reviewer name', required: true, max: 100 },
            { name: 'author_initials', he: 'ראשי תיבות', en: 'Initials', max: 4, dir: 'ltr', hint: ['אם ריק — ייווצרו מהשם', 'Leave empty to derive from the name'] },
            { name: 'trip_label', he: 'תיאור הטיול', en: 'Trip label', max: 120, placeholder: ['למשל: טיול משפחתי לדובאי', 'e.g. Family trip to Dubai'] },
            { name: 'stars', he: 'דירוג', en: 'Rating', type: 'select', numeric: true, default: 5, options: [[5, '★★★★★ (5)'], [4, '★★★★☆ (4)'], [3, '★★★☆☆ (3)'], [2, '★★☆☆☆ (2)'], [1, '★☆☆☆☆ (1)']] },
            { name: 'source', he: 'מקור', en: 'Source', max: 60, default: 'Google Review', dir: 'ltr' },
            { name: 'review_text', he: 'טקסט ההמלצה', en: 'Review text', type: 'textarea', required: true, rows: 6, max: 3000, full: true },
            { name: 'sort_order', he: 'מיקום ברשימה', en: 'Position', type: 'number' },
            { name: 'is_active', he: 'מוצגת באתר', en: 'Visible on the site', type: 'switch', default: true, full: true }
        ],
        beforeSave: data => { if (!data.author_initials) data.author_initials = ADM.initials(data.author_name).slice(0, 4); }
    });

    /* ---------- Blog ---------- */
    contentSection({
        name: 'blog', table: 'blog_posts', order: ['created_at', false], sortable: false, visible: 'is_published',
        title: ['בלוג', 'Blog'], sub: ['כתבות ומדריכי טיול', 'Articles and travel guides'],
        newLabel: ['פוסט חדש', 'New post'],
        empty: ['📝', 'עדיין אין פוסטים', 'No posts yet', 'פוסט ראשון יופיע בעמוד הבלוג וקישור אליו יתווסף לתחתית האתר.', 'Your first post appears on the blog page and a link is added to the site footer.'],
        visibleHead: ['פורסם', 'Published'], visibleMsgs: [['הפוסט פורסם', 'Post published'], ['הפוסט הוסתר (טיוטה)', 'Post unpublished (draft)']],
        searchIn: ['title_he', 'title_en', 'slug', 'content_he'],
        titleOf: r => t(r.title_he || r.title_en, r.title_en || r.title_he),
        preview: r => 'blog.html?slug=' + encodeURIComponent(r.slug) + (r.is_published ? '' : '&preview=1'),
        extraLink: ['blog.html', 'עמוד הבלוג', 'Blog page'],
        editorNote: ['עיצוב בטקסט: ## כותרת, ### כותרת משנה, **מודגש**, [טקסט הקישור](https://...) ושורה שמתחילה ב- "- " לרשימה. שורה ריקה = פסקה חדשה.', 'Formatting: ## heading, ### subheading, **bold**, [link text](https://...) and lines starting with "- " for lists. An empty line starts a new paragraph.'],
        heads: [['פוסט', 'Post'], ['מזהה', 'Slug'], ['תאריך פרסום', 'Published on']],
        cells: r => html`${thumbCell(r.cover_image, t(r.title_he || r.title_en, r.title_en || r.title_he), r.is_published ? '' : t('טיוטה', 'Draft'))}
            <td data-label="${t('מזהה', 'Slug')}"><span class="ltr mono small">${r.slug}</span></td>
            <td data-label="${t('תאריך פרסום', 'Published on')}">${r.published_at && r.is_published ? ADM.date(r.published_at) : '—'}</td>`,
        fields: [
            { name: 'title_he', he: 'כותרת (עברית)', en: 'Title (Hebrew)', required: true, max: 200, full: true },
            { name: 'title_en', he: 'כותרת (אנגלית)', en: 'Title (English)', max: 200, dir: 'ltr', full: true },
            { name: 'slug', he: 'מזהה לקישור (slug)', en: 'URL slug', required: true, max: 80, dir: 'ltr', slugFrom: 'title_en',
                hint: ['יופיע בכתובת: blog.html?slug=...', 'Used in the address: blog.html?slug=...'],
                validate: v => (slugOk(v) ? '' : t('המזהה יכול להכיל רק a-z, 0-9 ומקפים', 'Only a-z, 0-9 and dashes are allowed')) },
            { name: 'author', he: 'כותב/ת', en: 'Author', max: 80, default: 'Petal' },
            { name: 'cover_image', he: 'תמונת שער', en: 'Cover image URL', type: 'url', full: true, dir: 'ltr', max: 1000, preview: true,
                validate: v => (isHttps(v) ? '' : t('נדרש קישור שמתחיל ב-https://', 'The link must start with https://')) },
            { name: 'excerpt_he', he: 'תקציר (עברית)', en: 'Excerpt (Hebrew)', type: 'textarea', rows: 2, max: 400, full: true },
            { name: 'excerpt_en', he: 'תקציר (אנגלית)', en: 'Excerpt (English)', type: 'textarea', rows: 2, max: 400, dir: 'ltr', full: true },
            { name: 'content_he', he: 'תוכן הפוסט (עברית)', en: 'Content (Hebrew)', type: 'textarea', required: true, rows: 14, max: 60000, full: true },
            { name: 'content_en', he: 'תוכן הפוסט (אנגלית)', en: 'Content (English)', type: 'textarea', rows: 8, max: 60000, dir: 'ltr', full: true },
            { name: 'tags', he: 'תגיות (מופרדות בפסיק)', en: 'Tags (comma separated)', type: 'tags', max: 300, full: true, placeholder: ['דובאי, משפחות, טיפים', 'Dubai, families, tips'] },
            { name: 'is_published', he: 'מפורסם באתר', en: 'Published on the site', type: 'switch', default: false, full: true }
        ],
        // Keep the original publish date; set it the first time a post goes live.
        beforeSave: (data, row) => { if (data.is_published && !(row && row.published_at)) data.published_at = new Date().toISOString(); },
        beforeToggle: (patch, row) => { if (patch.is_published && !row.published_at) patch.published_at = new Date().toISOString(); }
    });
})();
