/* =========================================================
   Travel By Petal — admin panel: charts (dependency-free SVG/HTML)
   Spec: 2px lines, ≤24px bars with a 4px rounded data end and a
   square baseline, hairline grid, legend for 2+ series, tooltip on
   hover AND keyboard focus, and a data table under every chart.
   Time always runs left → right (also in Hebrew).
   ========================================================= */
(() => {
    'use strict';
    const ADM = window.ADM;
    const TBP = window.TBP;
    const { html, t } = ADM;
    const NS = 'http://www.w3.org/2000/svg';
    const C = {
        grid: '#e7e7e7', base: '#c2c2c2', ink2: '#666666', surface: '#ffffff',
        series: ['#257de0', '#f47230', '#00b894'],
        ordinal: ['#84b9f3', '#519ced', '#2370cd', '#1757ac']
    };

    const locale = () => (TBP.lang() === 'en' ? 'en-GB' : 'he-IL');
    const fmtDay = (day, long) => {
        const d = new Date(day + 'T00:00:00');
        if (isNaN(d)) return day;
        return d.toLocaleDateString(locale(), long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'numeric' });
    };
    ADM.fmtDay = fmtDay;

    function scale(max) {
        if (!(max > 0)) max = 1;
        const raw = max / 4;
        const p = Math.pow(10, Math.floor(Math.log10(raw)));
        const m = raw / p;
        const step = Math.max(1, (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p);
        const top = Math.ceil(max / step) * step;
        const ticks = [];
        for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
        return { top, ticks };
    }
    function shortNum(v) {
        if (v >= 1e6) return (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + 'M';
        if (v >= 1e4) return Math.round(v / 1e3) + 'K';
        return ADM.n(v);
    }

    function el(name, attrs, parent) {
        const n = document.createElementNS(NS, name);
        Object.keys(attrs || {}).forEach(k => n.setAttribute(k, attrs[k]));
        if (parent) parent.appendChild(n);
        return n;
    }

    // Live region for keyboard exploration of charts
    function announce(text) {
        let live = document.getElementById('chartLive');
        if (!live) {
            live = document.createElement('div');
            live.id = 'chartLive';
            live.className = 'visually-hidden';
            live.setAttribute('aria-live', 'polite');
            document.body.appendChild(live);
        }
        live.textContent = text;
    }

    /* ---------- Shared: legend + data table ---------- */
    ADM.legendTpl = (series, kind) => series.length < 2 ? '' : html`<ul class="legend">${series.map((s, i) =>
        html`<li><span class="sw${kind === 'line' ? ' line' : ''}" style="background:${s.color || C.series[i]}"></span>${s.label}</li>`)}</ul>`;

    ADM.tableTpl = (headers, rows, numericCols) => {
        const isNum = i => (numericCols || []).indexOf(i) >= 0;
        return html`<details class="chart-table"><summary>${t('הצגת הנתונים כטבלה', 'Show data as a table')}</summary>
            <div class="tbl-scroll"><table><thead><tr>${headers.map((h, i) => html`<th scope="col" class="${isNum(i) ? 'num' : ''}">${h}</th>`)}</tr></thead>
            <tbody>${rows.length ? rows.map(r => html`<tr>${r.map((c, i) => html`<td class="${isNum(i) ? 'num' : ''}">${c}</td>`)}</tr>`)
                : html`<tr><td colspan="${headers.length}">${t('אין נתונים', 'No data')}</td></tr>`}</tbody></table></div></details>`;
    };

    /* ---------- Responsive re-render ---------- */
    const registry = new Map();
    let lastW = window.innerWidth;
    window.addEventListener('resize', TBP.debounce(() => {
        if (Math.abs(window.innerWidth - lastW) < 8) return;
        lastW = window.innerWidth;
        registry.forEach((fn, node) => { if (document.contains(node)) fn(); else registry.delete(node); });
    }, 150));

    /* ---------- Time series: line or column chart ---------- */
    // opts: { kind: 'line'|'columns', series:[{key,label,color}], rows:[{x, label, long, ...values}], height, ariaLabel, yFmt }
    function xy(container, opts) {
        const draw = () => {
            container.innerHTML = '';
            const rows = opts.rows || [];
            const series = opts.series;
            const W = Math.max(280, container.clientWidth || 600);
            const H = opts.height || 220;
            const M = { t: 12, r: 12, b: 26, l: 38 };
            const iw = W - M.l - M.r;
            const ih = H - M.t - M.b;
            const max = Math.max(0, ...rows.map(r => Math.max(...series.map(s => Number(r[s.key]) || 0))));
            const sc = scale(max);
            const y = v => M.t + ih - (v / sc.top) * ih;
            const n = rows.length;
            const band = n ? iw / n : iw;
            const cx = i => (opts.kind === 'line' ? (n <= 1 ? M.l + iw / 2 : M.l + (i * iw) / (n - 1)) : M.l + band * i + band / 2);

            const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', tabindex: '0', 'aria-label': opts.ariaLabel || '' });
            svg.style.maxWidth = '100%';
            // Grid + y labels
            const g = el('g', { class: 'axis' }, svg);
            sc.ticks.forEach(v => {
                const yy = Math.round(y(v)) + 0.5;
                el('line', { x1: M.l, x2: W - M.r, y1: yy, y2: yy, stroke: v === 0 ? C.base : C.grid, 'stroke-width': 1 }, g);
                const tx = el('text', { x: M.l - 6, y: yy + 4, 'text-anchor': 'end' }, g);
                tx.textContent = opts.yFmt ? opts.yFmt(v) : shortNum(v);
            });
            // X labels (thinned to fit)
            // opts.niceSteps: allowed label steps (e.g. hours: 1,2,3,4,6,12); opts.lastLabel:false = no forced last label
            let every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 58))));
            if (opts.niceSteps) every = opts.niceSteps.find(st => st >= every) || every;
            const forceLast = opts.lastLabel !== false;
            rows.forEach((r, i) => {
                const isLast = i === n - 1;
                if (i % every !== 0 && !(forceLast && isLast)) return;
                if (forceLast && !isLast && n - 1 - i < every && i !== 0) return;
                const tx = el('text', { x: cx(i), y: H - 8, 'text-anchor': 'middle' }, g);
                tx.textContent = r.label;
            });

            // Marks
            if (opts.kind === 'line') {
                series.forEach((s, si) => {
                    const pts = rows.map((r, i) => `${cx(i).toFixed(1)},${y(Number(r[s.key]) || 0).toFixed(1)}`);
                    if (n === 1) {
                        el('circle', { cx: cx(0), cy: y(Number(rows[0][s.key]) || 0), r: 4, fill: s.color || C.series[si], stroke: C.surface, 'stroke-width': 2 }, svg);
                    } else if (n > 1) {
                        el('polyline', { points: pts.join(' '), fill: 'none', stroke: s.color || C.series[si], 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
                    }
                    if (n > 1 && n <= 14) {
                        rows.forEach((r, i) => el('circle', { cx: cx(i), cy: y(Number(r[s.key]) || 0), r: 4, fill: s.color || C.series[si], stroke: C.surface, 'stroke-width': 2 }, svg));
                    }
                });
            } else {
                const k = series.length;
                const gap = 2;
                const bw = Math.max(2, Math.min(24, (band * 0.72 - gap * (k - 1)) / k));
                const groupW = bw * k + gap * (k - 1);
                rows.forEach((r, i) => {
                    series.forEach((s, si) => {
                        const v = Number(r[s.key]) || 0;
                        if (v <= 0) return;
                        const x0 = cx(i) - groupW / 2 + si * (bw + gap);
                        const y0 = y(v);
                        const base = y(0);
                        const rad = Math.min(4, bw / 2, base - y0);
                        const d = `M${x0},${base} V${y0 + rad} Q${x0},${y0} ${x0 + rad},${y0} H${x0 + bw - rad} Q${x0 + bw},${y0} ${x0 + bw},${y0 + rad} V${base} Z`;
                        el('path', { d, fill: s.color || C.series[si] }, svg);
                    });
                });
            }

            // Interaction: crosshair + tooltip (hover and keyboard)
            const cross = el('line', { y1: M.t, y2: M.t + ih, stroke: C.base, 'stroke-width': 1, visibility: 'hidden' }, svg);
            const dots = series.map((s, si) => el('circle', { r: 5, fill: s.color || C.series[si], stroke: C.surface, 'stroke-width': 2, visibility: 'hidden' }, svg));
            const hit = el('rect', { x: M.l, y: M.t, width: iw, height: ih, fill: 'transparent' }, svg);
            container.appendChild(svg);
            const tip = document.createElement('div');
            tip.className = 'chart-tip';
            tip.hidden = true;
            tip.setAttribute('aria-hidden', 'true');
            container.appendChild(tip);

            let cur = -1;
            const show = (i, viaKeyboard) => {
                if (!n) return;
                cur = Math.max(0, Math.min(n - 1, i));
                const r = rows[cur];
                const x = cx(cur);
                cross.setAttribute('x1', x); cross.setAttribute('x2', x);
                cross.setAttribute('visibility', 'visible');
                if (opts.kind === 'line') {
                    dots.forEach((d, si) => {
                        d.setAttribute('cx', x);
                        d.setAttribute('cy', y(Number(r[series[si].key]) || 0));
                        d.setAttribute('visibility', 'visible');
                    });
                }
                ADM.set(tip, html`<div class="tt">${r.long || r.label}</div>${series.map((s, si) =>
                    html`<div class="tr"><span><span class="sw" style="background:${s.color || C.series[si]}"></span>${s.label}</span><b>${ADM.n(r[s.key])}</b></div>`)}`);
                tip.hidden = false;
                const top = opts.kind === 'line' ? Math.min(...series.map(s => y(Number(r[s.key]) || 0))) : y(Math.max(...series.map(s => Number(r[s.key]) || 0)));
                const half = (tip.offsetWidth || 150) / 2;
                tip.style.left = Math.max(half, Math.min(W - half, x)) + 'px';
                tip.style.top = Math.max(top, 24) + 'px';
                if (viaKeyboard) announce((r.long || r.label) + ': ' + series.map(s => s.label + ' ' + ADM.n(r[s.key])).join(', '));
            };
            const hide = () => {
                cur = -1;
                tip.hidden = true;
                cross.setAttribute('visibility', 'hidden');
                dots.forEach(d => d.setAttribute('visibility', 'hidden'));
            };
            const idxAt = evt => {
                const rect = svg.getBoundingClientRect();
                const px = (evt.clientX - rect.left) * (W / rect.width);
                if (opts.kind === 'line') return n <= 1 ? 0 : Math.round(((px - M.l) / iw) * (n - 1));
                return Math.floor((px - M.l) / band);
            };
            hit.addEventListener('mousemove', e => show(idxAt(e)));
            hit.addEventListener('mouseleave', hide);
            hit.addEventListener('touchstart', e => { if (e.touches[0]) show(idxAt(e.touches[0])); }, { passive: true });
            svg.addEventListener('focus', () => show(cur >= 0 ? cur : n - 1, true));
            svg.addEventListener('blur', hide);
            svg.addEventListener('keydown', e => {
                if (!n) return;
                const map = { ArrowRight: cur + 1, ArrowLeft: cur - 1, Home: 0, End: n - 1 };
                if (e.key in map) { e.preventDefault(); show(map[e.key], true); }
                else if (e.key === 'Escape') hide();
            });
        };
        draw();
        registry.set(container, draw);
    }

    ADM.charts = {
        C,
        line: (container, opts) => xy(container, Object.assign({ kind: 'line' }, opts)),
        columns: (container, opts) => xy(container, Object.assign({ kind: 'columns' }, opts)),

        // Ranked horizontal bars (HTML, RTL-aware). items: [{label, count, title?}]
        rankTpl(items, opts) {
            opts = opts || {};
            if (!items || !items.length) return html`<div class="chart-empty">${opts.empty || t('אין עדיין נתונים לתקופה הזו', 'No data for this period yet')}</div>`;
            const max = Math.max(...items.map(i => Number(i.count) || 0), 1);
            return html`<ul class="rank" role="list">${items.map(i => {
                const w = Math.max(0.5, ((Number(i.count) || 0) / max) * 100);
                const label = opts.fmt ? opts.fmt(i.label) : i.label;
                return html`<li><span class="rl" title="${i.title || label}">${label}</span><span class="rt" aria-hidden="true"><span class="rb" style="width:${w.toFixed(1)}%;${opts.color ? 'background:' + opts.color : ''}"></span></span><span class="rv">${ADM.n(i.count)}</span></li>`;
            })}</ul>${ADM.tableTpl([opts.labelHead || t('פריט', 'Item'), opts.valueHead || t('כמות', 'Count')], items.map(i => [opts.fmt ? opts.fmt(i.label) : i.label, ADM.n(i.count)]), [1])}`;
        },

        // One tall segmented bar (≤6 parts) + legend with values. items: [{label, count}]
        segmentedTpl(items, fmt) {
            const total = items.reduce((a, i) => a + (Number(i.count) || 0), 0);
            if (!total) return html`<div class="chart-empty">${t('אין עדיין נתונים לתקופה הזו', 'No data for this period yet')}</div>`;
            const parts = items.slice(0, 6);
            const cls = i => 's' + Math.min(4, i + 1);
            return html`<div class="segbar" role="img" aria-label="${parts.map(p => (fmt ? fmt(p.label) : p.label) + ' ' + Math.round((p.count / total) * 100) + '%').join(', ')}">${parts.map((p, i) => {
                const pct = (p.count / total) * 100;
                return html`<span class="sg ${cls(i)}" style="flex:${pct.toFixed(2)} 1 0">${pct >= 12 ? Math.round(pct) + '%' : ''}</span>`;
            })}</div>
            <ul class="legend" style="margin-top:10px">${parts.map((p, i) => html`<li><span class="sw" style="background:${i < 3 ? C.series[i] : '#6b7c8c'}"></span>${fmt ? fmt(p.label) : p.label} · <b class="num">${ADM.n(p.count)}</b> (${Math.round((p.count / total) * 100)}%)</li>`)}</ul>`;
        },

        // Funnel steps with the ordinal ramp. steps: [{label, sub, value}]
        funnelTpl(steps) {
            const first = Number(steps[0] && steps[0].value) || 0;
            const ramp = steps.length <= 3 ? C.ordinal.slice(1) : C.ordinal;
            return html`<ol class="funnel">${steps.map((s, i) => {
                const v = Number(s.value) || 0;
                const w = first ? Math.max(0.6, (v / first) * 100) : 0.6;
                const pct = first ? Math.round((v / first) * 1000) / 10 : 0;
                return html`<li><div class="fl"><strong>${s.label}</strong>${s.sub ? html`<span>${s.sub}</span>` : ''}</div>
                    <div class="fb"><span class="fbar" style="width:${w.toFixed(1)}%;background:${ramp[Math.min(i, ramp.length - 1)]}"></span>
                    <span class="fv">${ADM.n(v)}${i > 0 ? html` <span class="muted small">(${pct}%)</span>` : ''}</span></div></li>`;
            })}</ol>`;
        }
    };
})();
