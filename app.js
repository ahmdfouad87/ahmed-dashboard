'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ARD = (n) => String(n);

const PROJ = { content: '#34d399', channel: '#60a5fa', side: '#fbbf24', system: '#a78bfa', idea: '#f472b6' };
const ST = {
  needs: '#f87171', running: '#34d399', outside: '#60a5fa', verify: '#fbbf24', done: '#8fa2b5', paused: '#a78bfa'
};
const OPEN = ['needs', 'running', 'outside', 'verify'];
const HOUR = 36e5;

const state = {
  rows: [], loops: null, numbers: null, trend: null, net: null, team: null, dist: null, stale: false, cachedAt: null, dataGen: null, screen: 'overview', filter: 'all', view: 'all', netSel: null, q: '',
  project: null, checks: new Set(), now: Date.now(),
  lang: (localStorage.getItem('dash-lang') === 'en' ? 'en' : 'ar')
};

const t = (k, vars) => {
  let s = (window.I18N[state.lang] && window.I18N[state.lang][k]) || window.I18N.ar[k] || k;
  if (vars) Object.keys(vars).forEach((v) => { s = s.replace(new RegExp('\\{' + v + '\\}', 'g'), ARD(vars[v])); });
  return s;
};
const projName = (k) => t('p_' + k);
const ownerLabel = (r) => (r.owner === 'أحمد' ? t('ownAhmed') : r.owner === 'الفريق' ? t('ownTeam') : r.owner === 'مستني حد بره' ? t('ownOutside') : r.owner);
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const toAr = (v) => String(v).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
function parseIso(isoStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(isoStr || '');
  return m ? { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: m[5] } : null;
}
function stampFromIso(isoStr) {
  const p = parseIso(isoStr);
  if (!p) return null;
  if (state.lang === 'ar') {
    const h12 = p.h % 12 || 12;
    return p.d + ' ' + AR_MONTHS[p.mo - 1] + '، ' + h12 + ':' + p.mi + ' ' + (p.h < 12 ? 'ص' : 'م');
  }
  return p.d + ' ' + EN_MONTHS[p.mo - 1] + ' at ' + String(p.h).padStart(2, '0') + ':' + p.mi;
}
const stampFor = (r) => (r.iso ? stampFromIso(r.iso) || r.updated || t('noDate') : r.updated || t('noDate'));
function stampFromMs(ms) {
  const d = new Date(ms);
  if (!d || isNaN(d.getTime())) return '';
  const h = d.getHours(), h12 = h % 12 || 12, mi = String(d.getMinutes()).padStart(2, '0');
  if (state.lang === 'ar') return d.getDate() + ' ' + AR_MONTHS[d.getMonth()] + '، ' + h12 + ':' + mi + ' ' + (h < 12 ? 'ص' : 'م');
  return d.getDate() + ' ' + EN_MONTHS[d.getMonth()] + ' at ' + String(h).padStart(2, '0') + ':' + mi;
}
const isStale = () => !navigator.onLine || state.stale;
const timeLabel = (r) => stampFor(r);
const stName = (k) => t('st_' + k);
const fmt = (isoStr) => (isoStr ? new Date(isoStr).toLocaleString(state.lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : t('noDate'));

/* ---------- crypto ---------- */
function b64(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function decrypt(pw, blob) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(blob.salt), iterations: blob.iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const all = new Uint8Array(b64(blob.ct).length + b64(blob.tag).length);
  all.set(b64(blob.ct)); all.set(b64(blob.tag), b64(blob.ct).length);
  const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(blob.iv), tagLength: 128 }, key, all);
  return JSON.parse(new TextDecoder().decode(out));
}
async function loadBlob() {
  const res = await fetch('./data.b64', { cache: 'no-store' });
  if (!res.ok) throw new Error('http ' + res.status);
  const blob = await res.json();
  localStorage.setItem('dash-blob', JSON.stringify(blob));
  return { blob, fromCache: false };
}
const cachedBlob = () => { const raw = localStorage.getItem('dash-blob'); return raw ? JSON.parse(raw) : null; };
async function unlock(pw) {
  let blob, fromCache = false;
  try { ({ blob, fromCache } = await loadBlob()); }
  catch (e) { const c = cachedBlob(); if (!c) throw new Error(t('errNoNet')); blob = c; fromCache = true; }
  const data = await decrypt(pw, blob);
  state.rows = data.rows;
  state.loops = data.loops || null;
  state.numbers = data.numbers || null;
  state.trend = data.trend || null;
  state.net = data.net || null;
  state.team = data.team || null;
  state.dist = data.dist || null;
  state.stale = fromCache;
  state.dataGen = data.gen || Number(localStorage.getItem('dash-gen') || 0) || null;
  if (data.gen) localStorage.setItem('dash-gen', String(data.gen));
  state.cachedAt = state.dataGen;
  if (!fromCache) localStorage.setItem('dash-cached-at', String(Date.now()));
  try { state.checks = new Set(JSON.parse(localStorage.getItem('dash-checks') || '[]')); } catch (e) { state.checks = new Set(); }
}

/* ---------- computed ---------- */
function calc() {
  const rows = state.rows.filter((r) => r.project !== 'idea'), now = state.now;
  const by = {}; OPEN.concat(['done', 'paused']).forEach((k) => (by[k] = 0));
  rows.forEach((r) => { by[r.status] = (by[r.status] || 0) + 1; });
  const open = OPEN.reduce((a, k) => a + by[k], 0);
  const iso = (r) => (r.iso ? Date.parse(r.iso) : null);
  const projects = Object.keys(PROJ).map((k) => {
    const rs = rows.filter((r) => r.project === k);
    return {
      key: k, color: PROJ[k], name: projName(k), total: rs.length,
      open: rs.filter((r) => OPEN.includes(r.status)).length,
      done: rs.filter((r) => r.status === 'done').length,
      paused: rs.filter((r) => r.status === 'paused').length,
      last: rs.reduce((m, r) => (r.iso && (!m || r.iso > m) ? r.iso : m), null),
      lastRow: rs.reduce((m, r) => (r.iso && (!m || r.iso > m.iso) ? r : m), null),
      rows: rs
    };
  });
  const stale = rows.filter((r) => OPEN.includes(r.status) && (!iso(r) || now - iso(r) > 48 * HOUR));
  const nodate = rows.filter((r) => !r.iso);
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const end = now - i * 24 * HOUR, start = end - 24 * HOUR;
    days.push({ end, n: rows.filter((r) => { const x = iso(r); return x && x > start && x <= end; }).length });
  }
  const week = rows.filter((r) => { const x = iso(r); return x && now - x <= 7 * 24 * HOUR; });
  const perProj = projects.map((p) => ({ key: p.key, name: p.name, n: week.filter((r) => r.project === p.key).length })).sort((a, b) => b.n - a.n);
  return {
    by, open, projects, stale, nodate, days, week,
    closedWeek: week.filter((r) => r.status === 'done'),
    top: perProj[0], perProj,
    last24: rows.filter((r) => { const x = iso(r); return x && now - x <= 24 * HOUR; }),
    total: rows.length
  };
}

/* ---------- render ---------- */
const WA = '16508702892';
const chatUrl = (r) => 'https://wa.me/' + WA + '?text=' + encodeURIComponent('رجّعني لمهمة: ' + (r.name || ''));
const evTag = (r) => (r.ev ? `<span class="ev">· ${esc(r.ev)}</span>` : '');
const DOT_FOR = { needs: 1, verify: 1, paused: 1, outside: 1 };
function rowHTML(r) {
  const checked = state.checks.has(r.n);
  const dot = DOT_FOR[r.status] ? `<span class="dot" style="background:${ST[r.status] || ST.running}"></span>` : '';
  return `<div class="row" data-n="${r.n}">
    ${dot}
    <div class="rt">
      <p class="rname">${esc(r.name)}${checked ? ' <span style="color:#34d399">✓</span>' : ''}</p>
      <p class="rstate">${esc(r.state)}</p>
      <p class="rtime">${esc(ownerLabel(r))} · ${esc(timeLabel(r))} ${evTag(r)}</p>
    </div></div>`;
}


const agoLabel = (iso) => {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (!isFinite(ms) || ms < 0) return '';
  const m = Math.round(ms / 60000);
  if (m < 60) return 'آخر بوست من ' + ARD(m) + ' دقيقة';
  const h = Math.round(m / 60);
  if (h < 24) return 'آخر بوست من ' + ARD(h) + ' ساعة';
  const d = Math.round(h / 24);
  return 'آخر بوست من ' + ARD(d) + ' يوم';
};
const NET_COL = { green: '#34d399', amber: '#fbbf24', grey: '#8b949e', missing: '#3a4450' };
function netHTML() {
  const N = state.net;
  if (!N || !N.nodes || !N.nodes.length) return '';
  const W = 340, H = 300, cx = W / 2, cy = H / 2 + 6, R = 104;
  const pos = {};
  const all = N.nodes.slice();
  if (N.ghost) all.push({ id: N.ghost.id, name: N.ghost.label, val: '', status: 'missing', missing: true });
  all.forEach((n, i) => {
    const ang = (-Math.PI / 2) + (i * 2 * Math.PI) / all.length;
    pos[n.id] = [cx + Math.cos(ang) * R, cy + Math.sin(ang) * R];
  });
  let edges = '', parts = '';
  (N.edges || []).forEach(([a1, b1], i) => {
    if (!pos[a1] || !pos[b1]) return;
    const [x1, y1] = pos[a1], [x2, y2] = pos[b1];
    edges += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(52,211,153,.22)" stroke-width="1.2"/>`;
    edges += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(52,211,153,.35)" stroke-width="1"><animate attributeName="opacity" values=".12;.55;.12" dur="${(3 + (i % 4)).toFixed(1)}s" repeatCount="indefinite"/></line>`;
    for (let k = 0; k < 3; k++) {
      parts += `<circle r="${k === 0 ? 2.3 : 1.5}" fill="#34d399" opacity=".85"><animateMotion dur="${(3.2 + (i % 3) + k * 0.7).toFixed(1)}s" begin="${(k * 0.9).toFixed(1)}s" repeatCount="indefinite" path="M${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)}"/></circle>`;
    }
  });
  let nodes = '';
  all.forEach((n) => {
    const [x, y] = pos[n.id];
    const c = NET_COL[n.status] || NET_COL.grey;
    const dash = n.missing ? 'stroke-dasharray="3 3"' : '';
    const lbl = n.missing ? `<text x="${x}" y="${y + 24}" text-anchor="middle" font-size="8" fill="#8b949e">${esc(n.name)}</text>` : `<text x="${x}" y="${y + 22}" text-anchor="middle" font-size="8.5" fill="#c9d1d9">${esc(n.name)}</text>
      <text x="${x}" y="${y + 32}" text-anchor="middle" font-size="8" fill="#8b949e">${esc(n.val)}${n.unit ? ' ' + esc(n.unit) : ''}</text>`;
    nodes += `<g data-net="${n.id}" style="cursor:pointer"><circle cx="${x}" cy="${y}" r="13" fill="rgba(10,14,19,.9)" stroke="${c}" stroke-width="${n.missing ? 1 : 1.8}" ${dash}/>
      ${n.status === 'green' ? `<circle cx="${x}" cy="${y}" r="13" fill="none" stroke="#34d399" stroke-width="1.4" opacity=".8"><animate attributeName="r" values="13;22" dur="2.2s" repeatCount="indefinite"/><animate attributeName="opacity" values=".65;0" dur="2.2s" repeatCount="indefinite"/></circle>` : ''}
      <circle cx="${x}" cy="${y}" r="${n.missing ? 3 : 4.5}" fill="${c}" opacity="${n.missing ? .5 : .95}">
        ${n.status === 'green' ? `<animate attributeName="opacity" values=".35;1;.35" dur="2.6s" repeatCount="indefinite"/>` : ''}
      </circle>${lbl}</g>`;
  });
  const kpis = (N.kpis || []).map((k) => {
    const dv = (k.v === null || k.v === undefined) ? '—' : ARD(k.v);
    const delta = (k.d === null || k.d === undefined) ? '' : `<em style="color:${k.d >= 0 ? '#34d399' : '#f87171'}">${k.d >= 0 ? '▲' : '▼'} ${ARD(Math.abs(k.d))}</em>`;
    return `<div class="kpi"><b>${dv}</b>${delta}<span>${esc(k.label)}</span><i>${esc(k.unit || '')} · ${esc(k.read || '')}</i></div>`;
  }).join('');
  const sel = N.nodes.filter((n) => n.id === state.netSel)[0];
  const bits = sel ? [esc(sel.name), esc(sel.handle), (esc(sel.val) + (sel.unit ? ' ' + esc(sel.unit) : '')), (sel.posts ? esc(sel.posts) : ''), agoLabel(sel.lastISO), (sel.lastLabel ? esc(sel.lastLabel) : ''), ('قراءة ' + esc(sel.read || ''))].filter(Boolean) : [];
  const selLine = sel ? `<p class="net-sel"><b>${bits[0]}</b> · ${bits.slice(1).join(' · ')}</p>` : `<p class="net-sel">${esc(t('netTap'))}</p>`;
  return `<div class="kpis">${kpis}</div>
  <div class="net">
    <svg class="net-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${edges}${parts}${nodes}</svg>
    ${selLine}
    <p class="net-note">${esc(N.note || '')}</p>
  </div>`;
}

function trendHTML() {
  const T = state.trend;
  if (!T || !T.subs || !T.subs.length) return '';
  const dayMs = 86400000;
  const from = new Date(T.from + 'T00:00:00Z').getTime();
  const to = new Date(T.to + 'T00:00:00Z').getTime();
  const span = Math.max(1, Math.round((to - from) / dayMs));
  const W = 320, H = 128, px = 10, py = 26;
  const sx = (d) => px + (Math.round((new Date(d + 'T00:00:00Z').getTime() - from) / dayMs) / span) * (W - px * 2);
  const mk = (arr) => {
    const vs = arr.map((p) => p.v);
    const lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    const pad = Math.max(1, (hi - lo) * 0.18);
    return (v) => py + (1 - (v - (lo - pad)) / ((hi + pad) - (lo - pad))) * (H - py * 2);
  };
  const sy = mk(T.subs);
  const vy = T.views && T.views.length ? mk(T.views) : null;
  const path = (arr, f) => arr.map((p, i) => (i ? 'L' : 'M') + sx(p.d).toFixed(1) + ',' + f(p.v).toFixed(1)).join(' ');
  let viewsLine = '';
  if (vy) viewsLine = `<path d="${path(T.views, vy)}" fill="none" stroke="rgba(147,197,253,.45)" stroke-width="1.1" stroke-linejoin="round"/>`;
  const subPath = path(T.subs, sy);
  let dots = '';
  T.subs.forEach((p) => { dots += `<circle cx="${sx(p.d).toFixed(1)}" cy="${sy(p.v).toFixed(1)}" r="2.4" fill="#34d399"/>`; });
  const last = T.subs[T.subs.length - 1];
  const prev = T.subs.length > 1 ? T.subs[T.subs.length - 2] : null;
  const delta = prev ? last.v - prev.v : 0;
  const up = delta >= 0;
  const col = up ? '#34d399' : '#f87171';
  const lx = sx(last.d), ly = sy(last.v);
  return `<div class="trend">
    <p class="trend-h">${esc(T.title || '')}</p>
    <div class="trend-big"><b style="color:${col}">${ARD(last.v)}</b><span>${esc(t('trendSubs'))}</span>
      <em style="color:${col}">${up ? '▲' : '▼'} ${ARD(Math.abs(delta))} ${esc(t('trendVs'))}</em></div>
    <svg class="trend-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      ${viewsLine}
      <path class="drawline" d="${subPath}" fill="none" stroke="#34d399" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}
      <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="3.6" fill="${col}"/>
      <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="3.6" fill="none" stroke="${col}" stroke-width="1.2" opacity=".8"><animate attributeName="r" values="3.6;9" dur="2.2s" repeatCount="indefinite"/><animate attributeName="opacity" values=".7;0" dur="2.2s" repeatCount="indefinite"/></circle>
      <text x="${Math.min(lx, W - 26).toFixed(1)}" y="${Math.max(ly - 9, 11).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="${col}">${ARD(last.v)}</text>
    </svg>
    <p class="trend-legend"><i class="lg-sub"></i>${esc(t('trendSubs'))} <i class="lg-view"></i>${esc(t('trendViews'))}</p>
    <p class="trend-note">${esc(T.note || '')} · ${esc(t('trendRead'))} ${esc(T.updated || '')}</p>
  </div>`;
}

function numbersHTML() {
  const N = state.numbers;
  if (!N || !N.url) return '';
  return `<div class="numbers">
    <p class="numbers-h">${esc(N.title || '')}</p>
    ${(N.lines || []).map((l) => `<p class="numbers-l">${esc(l)}</p>`).join('')}
    <a class="numbers-a" href="${esc(N.url)}" target="_blank" rel="noopener">${esc(N.cta || N.url)}</a>
  </div>`;
}
function loopsHTML() {
  const L = state.loops;
  if (!L || !L.rows || !L.rows.length) return '';
  const head = state.lang === 'en' ? 'The six loops' : 'الحلقات الست';
  const cols = state.lang === 'en' ? ['Loop', 'Mechanism', 'Binding decision'] : ['الحلقة', 'الميكانيزم', 'القرار الملزم'];
  return `<div class="loops">
    <p class="loops-h">${esc(head)}</p>
    ${L.caption ? `<p class="loops-cap">${esc(L.caption)}</p>` : ''}
    <table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>
    ${L.rows.map((r) => `<tr><td class="ln">${esc(r.name)}</td><td>${esc(r.mech)}</td><td class="ld">${esc(r.dec)}</td></tr>`).join('')}
    </tbody></table></div>`;
}
const listHTML = (rows, empty) => (rows.length ? rows.map(rowHTML).join('') : `<p class="empty">${esc(empty || t('emptyDefault'))}</p>`);

const bucketRows = (b) => state.rows.filter((r) => r.bucket === b).sort((x, y) => (y.iso || '').localeCompare(x.iso || ''));
function miniRow(r) {
  return `<div class="row mini" data-n="${r.n}"><div class="rt">
    <p class="rname">${esc(r.name)}</p>
    <p class="rstate">${esc(r.state)}</p>
    <p class="rtime">${esc(ownerLabel(r))} · ${esc(timeLabel(r))} ${evTag(r)}</p></div></div>`;
}
function block(title, rows, empty) {
  return `<h2 class="sec">${esc(title)} <span class="cnt">${ARD(rows.length)}</span></h2>${rows.length ? rows.map(miniRow).join('') : `<p class="empty">${esc(empty)}</p>`}`;
}
function screenOverview(c) {
  return netHTML() + trendHTML() + block(t('bToday'), bucketRows('today'), t('bNone'))
    + block(t('bBlocked'), bucketRows('blocked'), t('bNone'))
    + block(t('bProd'), bucketRows('production'), t('bNone'))
    + block(t('bNums'), bucketRows('numbers'), t('bNone'));
}
function screenTasks(c) {
  const filters = [['all', t('filterAll')]].concat(Object.keys(ST).map((k) => [k, stName(k)]));
  const views = [['all', t('vAll')], ['stopped', t('vStopped')], ['idea', t('vIdeas')]];
  const viewBar = `<div class="views">${views.map(([k, l]) => `<button class="vbtn ${state.view === k ? 'on' : ''}" data-view="${k}">${l}</button>`).join('')}</div>`;
  let rows = state.rows.slice().sort((a, b) => (b.iso || '').localeCompare(a.iso || ''));
  if (state.view === 'stopped') rows = rows.filter((r) => r.bucket === 'stopped');
  else if (state.view === 'idea') rows = rows.filter((r) => r.bucket === 'idea');
  else rows = rows.filter((r) => r.bucket !== 'idea');
  if (state.filter !== 'all') rows = rows.filter((r) => r.status === state.filter);
  if (state.q) { const q = state.q.trim(); rows = rows.filter((r) => (r.name + ' ' + r.state + ' ' + r.detail).includes(q)); }
  const showLoops = state.filter === 'all' && !state.q && state.view === 'all';
  return `${viewBar}<input class="search" id="q" placeholder="${esc(t('searchPh'))}" value="${esc(state.q)}">
  <div class="chips">${filters.map(([k, l]) => `<button class="chip ${state.filter === k ? 'on' : ''}" data-filter="${k}">${l} ${k === 'all' ? ARD(c.total) : ARD(c.by[k] || 0)}</button>`).join('')}</div>
  <p class="legend">${t('legend')}</p>
  ${showLoops ? loopsHTML() + numbersHTML() : ''}
  ${listHTML(rows, t('emptyDefault'))}`;
}
function screenProjects(c) {
  if (state.project) {
    const p = c.projects.find((x) => x.key === state.project);
    const cols = ['needs', 'running', 'outside', 'verify', 'done'].map((k) => ({ k, rows: p.rows.filter((r) => r.status === k) }));
    return `<button class="chip" id="back-projects">${esc(t('backProjects'))}</button>
      <h2 class="sec" style="color:${p.color}">${esc(p.name)} · ${ARD(p.total)}</h2>
      <div class="kb">${cols.map((col) => `<div class="kbcol"><h4><span style="color:${ST[col.k]}">${stName(col.k)}</span><span>${ARD(col.rows.length)}</span></h4>
        ${col.rows.length ? col.rows.map((r) => `<div class="kbcard" data-n="${r.n}"><b>${esc(r.name)}</b><em>${esc(r.state)}</em></div>`).join('') : `<p class="empty">${t('emptyCol')}</p>`}
      </div>`).join('')}</div>`;
  }
  return `<div class="grid">${c.projects.map((p) => `
    <div class="card pcard" data-project="${p.key}">
      <h3 style="color:${p.color}">${esc(p.name)}</h3>
      <p class="pmeta">${ARD(p.open)} / ${ARD(p.total)} ${esc(t('statOpen'))}</p>
      <div class="bar"><i style="width:${(p.open / p.total) * 100}%;background:${p.color}"></i><i style="width:${(p.done / p.total) * 100}%;background:#2b3b4a"></i></div>
      <p class="pmeta" style="margin-top:8px">${esc(t('kanbanHint'))}</p>
    </div>`).join('')}</div>
  <div class="legend">${Object.keys(ST).map((k) => `<span><i style="background:${ST[k]}"></i>${stName(k)}</span>`).join('')}</div>`;
}
function screenForget(c) {
  const verify = state.rows.filter((r) => r.status === 'verify');
  const stale = c.stale.filter((r) => r.status !== 'verify');
  return `<h2 class="sec">${t('secNeeds', { n: verify.length }).replace(/\{n\}/, verify.length)}</h2>
    <p class="note">${esc(t('forgetVerifyNote'))}</p>
    ${listHTML(verify, t('emptyDefault'))}
    <h2 class="sec">${t('secStale', { n: stale.length })}</h2>
    <p class="note">${esc(t('staleNote'))}</p>
    ${listHTML(stale.slice(0, 40), t('emptyDefault'))}
    <h2 class="sec">${t('secNoDate', { n: c.nodate.length })}</h2>
    ${listHTML(c.nodate, t('emptyDefault'))}`;
}
function screenWeek(c) {
  const max = Math.max(1, ...c.days.map((d) => d.n));
  const bars = c.days.map((d) => `<div><i style="height:${(d.n / max) * 100}%"></i><em>${ARD(d.n)}</em></div>`).join('');
  return `<div class="grid g2">
      <div class="stat"><b>${ARD(c.week.length)}</b><span>${esc(t('weekMoved7'))}</span></div>
      <div class="stat"><b style="color:var(--green)">${ARD(c.closedWeek.length)}</b><span>${esc(t('weekClosed7'))}</span></div>
      <div class="stat"><b>${ARD(c.last24.length)}</b><span>${esc(t('weekMoved24'))}</span></div>
      <div class="stat"><b>${ARD(c.open)}</b><span>${esc(t('weekOpenNow'))}</span></div>
    </div>
    <h2 class="sec">${esc(t('secWeekChart'))}</h2>
    <div class="chart">${bars}</div>
    <h2 class="sec">${esc(t('secTopProject'))}</h2>
    <div class="card"><h3 style="margin:0 0 4px">${esc(c.top ? c.top.name : '—')}</h3>
      <p class="pmeta">${t('topMeta', { n: c.top ? c.top.n : 0, total: c.week.length })}</p>
      <div class="bar">${c.perProj.map((p) => `<i style="width:${c.week.length ? (p.n / c.week.length) * 100 : 0}%;background:${PROJ[p.key]}"></i>`).join('')}</div>
      <div class="legend">${c.perProj.map((p) => `<span><i style="background:${PROJ[p.key]}"></i>${esc(p.name)} ${ARD(p.n)}</span>`).join('')}</div>
    </div>
    <button class="btn primary" id="mkcard">${esc(t('makeCard'))}</button>
    <div id="cardwrap"></div>
    <p class="note">${esc(t('cardNote'))}</p>
    <p class="note">${esc(t('weekNumbersNote'))}</p>`;
}
const distLabels = () => { const d = state.dist; if (!d || !d.labels) return null; return d.labels[state.lang] || d.labels.ar; };
function screenDist() {
  const d = state.dist, L = distLabels();
  if (!d || !L || !d.shorts || !d.shorts.length) return `<p class="empty">${esc(t('emptyDefault'))}</p>`;
  const cell = (k, c) => {
    const name = esc(L[k]);
    if (!c || c.s === 'missing') return `<p class="pmeta"><b style="color:#f87171">${name}: ${esc(L.missing)}</b></p>`;
    if (c.s === 'unknown') return `<p class="pmeta"><b style="color:#fbbf24">${name}: ${esc(L.unknown)}</b></p>`;
    const bits = [];
    const vlab = (k === 'yt' && L.viewsYt) ? L.viewsYt : L.views;
    if (c.v) bits.push(`${c.v} ${esc(vlab)}`);
    if (c.t) bits.push(esc(c.t));
    if (!c.v) bits.push(state.lang === 'en' ? 'views not recorded' : 'المشاهدات مش مسجّلة');
    return `<p class="pmeta"><b style="color:#34d399">${name}: ✓</b> ${bits.join(' · ')}</p>`;
  };
  return `<h2 class="sec">${esc(L.title)} · ${ARD(d.shorts.length)}</h2>
    <p class="note">${esc(L.note)}</p>
    ${d.shorts.map((x) => `<div class="card pcard">
      <h3>${esc(state.lang === 'en' ? x.en : x.ar)}</h3>
      ${cell('yt', x.yt)}${cell('tt', x.tt)}${cell('ig', x.ig)}
      <p class="pmeta" style="opacity:.6">${esc(x.id)}</p>
    </div>`).join('')}
    <p class="note">${esc(L.src)}</p>`;
}
const teamLabels = () => { const tm = state.team; if (!tm || !tm.labels) return null; return tm.labels[state.lang] || tm.labels.ar; };
function screenTeam() {
  const tm = state.team, L = teamLabels();
  if (!tm || !L || !tm.roles || !tm.roles.length) return `<p class="empty">${esc(t('emptyDefault'))}</p>`;
  const role = (r) => `<div class="card pcard">
    <h3>${esc(state.lang === 'en' ? r.en : r.ar)}</h3>
    <p class="pmeta">${esc(L.output)}: ${esc(state.lang === 'en' ? r.out_en : r.out_ar)}</p>
    <p class="pmeta">${esc(L.standard)}: ${esc(state.lang === 'en' ? r.std_en : r.std_ar)}</p>
    <p class="pmeta">${esc(L.signoff)}: ${esc(state.lang === 'en' ? r.sign_en : r.sign_ar)}</p>
    ${r.self ? `<p class="pmeta" style="color:#fbbf24">⚠ ${esc(L.self)}</p>` : ''}
    <p class="pmeta">${esc(L.week)} — ${esc(L.done)}: ${esc(L.nr)} · ${esc(L.rejected)}: ${esc(L.nr)} · ${esc(L.reason)}: ${esc(L.nr)}</p>
  </div>`;
  return `<h2 class="sec">${esc(L.title)} · ${ARD(tm.roles.length)}</h2>
    <p class="note">${esc(L.note)}</p>
    <div class="grid">${tm.roles.map(role).join('')}</div>
    <p class="note">${esc(L.gate)}</p>
    <p class="note">${esc(L.nrWhy)}</p>`;
}
function screenMore(kind, c) {
  if (kind === 'outside') return `<h2 class="sec">${t('titleOutside')} (${ARD(c.by.outside || 0)})</h2>${listHTML(state.rows.filter((r) => r.status === 'outside'), t('emptyOutside'))}`;
  if (kind === 'ideas') {
    const ideas = state.rows.filter((r) => r.project === 'idea');
    return `<h2 class="sec">${t('titleIdeas')} (${ARD(ideas.length)})</h2><p class="note">${esc(t('ideasNote'))}</p>${listHTML(ideas, t('emptyDefault'))}`;
  }
  const rows = state.rows.slice().sort((a, b) => (b.iso || '').localeCompare(a.iso || ''));
  return `<h2 class="sec">${t('secLog', { n: rows.length })}</h2>${listHTML(rows.slice(0, 60), t('emptyDefault'))}
    <p class="note">${esc(t('logNote'))}</p>`;
}

/* ---------- paint ---------- */
const TITLES = { overview: 'titleOverview', tasks: 'titleTasks', projects: 'titleProjects', forget: 'titleForget', week: 'titleWeek', outside: 'titleOutside', ideas: 'titleIdeas', log: 'titleLog', team: 'titleTeam', dist: 'titleDist' };
function applyLang() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('#lang-btn, #lang-btn-top').forEach((b) => { b.textContent = t('langBtn'); b.setAttribute('aria-label', t('langAria')); });
  const h = $('#app-name'); if (h) h.textContent = t('appName');
  document.title = t('appName');
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
}
function paint() {
  const c = calc();
  const tl = teamLabels();
  const dl = distLabels();
  $('#screen-title').textContent = (state.screen === 'team' && tl) ? tl.title : (state.screen === 'dist' && dl) ? dl.title : t(TITLES[state.screen] || 'titleOverview');
  if (state.screen === 'overview') {
    const home = state.rows.filter((r) => ['today', 'blocked', 'production', 'numbers'].indexOf(r.bucket) >= 0).length;
    $('#topbar-sub').textContent = t('subHome', { n: home, total: c.total });
  } else {
    $('#topbar-sub').textContent = t('sub', { rows: c.total, open: c.open, verify: c.by.verify || 0, done: c.by.done || 0 });
  }
  let html = '';
  if (state.screen === 'overview') html = screenOverview(c);
  else if (state.screen === 'tasks') html = screenTasks(c);
  else if (state.screen === 'projects') html = screenProjects(c);
  else if (state.screen === 'forget') html = screenForget(c);
  else if (state.screen === 'week') html = screenWeek(c);
  else if (state.screen === 'team') html = screenTeam();
  else if (state.screen === 'dist') html = screenDist();
  else html = screenMore(state.screen, c);
  $('#screen').innerHTML = html;
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.classList.toggle('on', b.dataset.screen === state.screen);
    const em = b.querySelector('em'); if (em) em.textContent = t('nav' + b.dataset.screen.charAt(0).toUpperCase() + b.dataset.screen.slice(1));
  });
  const st = $('#stale');
  if (isStale()) {
    const when = state.cachedAt ? stampFromMs(state.cachedAt) : '';
    st.hidden = false;
    st.textContent = t('staleBanner', { when: when ? t('staleWhen', { d: when }) : '' });
  } else st.hidden = true;
}

/* ---------- events ---------- */
document.addEventListener('click', (e) => {
  if (e.target.closest('#lang-btn, #lang-btn-top')) { state.lang = state.lang === 'ar' ? 'en' : 'ar'; localStorage.setItem('dash-lang', state.lang); applyLang(); paint(); return; }
  const nav = e.target.closest('.nav-item');
  if (nav) { state.screen = nav.dataset.screen; state.project = null; paint(); $('#screen').focus({ preventScroll: true }); window.scrollTo(0, 0); return; }
  const proj = e.target.closest('[data-project]');
  if (proj) { state.screen = 'projects'; state.project = proj.dataset.project; paint(); return; }
  if (e.target.id === 'back-projects') { state.project = null; paint(); return; }
  const nsel = e.target.closest('[data-net]');
  if (nsel) { state.netSel = nsel.getAttribute('data-net'); paint(); return; }
  const v = e.target.closest('[data-view]');
  if (v) { state.view = v.dataset.view; paint(); return; }
  const f = e.target.closest('[data-filter]');
  if (f) { state.filter = f.dataset.filter; paint(); return; }
  const row = e.target.closest('[data-n]');
  if (row) { openSheet(Number(row.dataset.n)); return; }
  if (e.target.id === 'more-btn') { openMore(); return; }
  if (e.target.id === 'mkcard') { makeCard(); return; }
  if (e.target.id === 'close-sheet') { $('#sheet').hidden = true; return; }
  if (e.target.id === 'mark-done') { markDone(Number(e.target.dataset.n)); return; }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { state.q = e.target.value; const pos = e.target.selectionStart; paint(); const q = $('#q'); if (q) { q.focus(); q.setSelectionRange(pos, pos); } }
});
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') $('#sheet').hidden = true; });

function openSheet(n) {
  const r = state.rows.find((x) => x.n === n);
  if (!r) return;
  const link = `https://wa.me/16508702892?text=${encodeURIComponent('رجّعني لمهمة: ' + r.name)}`;
  $('#sheet-body').innerHTML = `<h3>${esc(r.name)}</h3>
    <p>${esc(r.detail)}</p>
    <div class="kv">
      <span class="chip">${esc(t('owner'))}: ${esc(ownerLabel(r))}</span>
      <span class="chip" style="color:${ST[r.status] || ST.running}">${esc(t('status'))}: ${esc(stName(r.status))}</span>
      <span class="chip">${esc(r.state)}</span>
      <span class="chip">${esc(t('updated'))}: ${esc(timeLabel(r))}</span>
      <span class="chip">${esc(projName(r.project))}</span>
    </div>
    <a class="btn primary" href="${link}" target="_blank" rel="noopener">${esc(t('sheetChat'))}</a>
    <button class="btn ghost" id="mark-done" data-n="${r.n}">${esc(state.checks.has(r.n) ? t('sheetUnmark') : t('sheetMark'))}</button>
    <button class="btn" id="close-sheet">${esc(t('close'))}</button>
    <p class="note">${t('sheetNote', { n: r.n })}</p>`;
  $('#sheet').hidden = false;
}
function markDone(n) {
  if (state.checks.has(n)) state.checks.delete(n); else { state.checks.add(n); celebrate(); }
  localStorage.setItem('dash-checks', JSON.stringify([...state.checks]));
  $('#sheet').hidden = true;
  paint();
}
function celebrate() {
  const d = document.createElement('div');
  d.className = 'ring';
  d.innerHTML = `<svg width="120" height="120" viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="none" stroke="#34d399" stroke-width="3"/><path d="M14 25 l7 7 14-15" fill="none" stroke="#34d399" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 900);
}
function openMore() {
  const items = [['outside', t('titleOutside')], ['ideas', t('titleIdeas')], ['log', t('titleLog')]];
  const tl2 = teamLabels(); if (tl2) items.unshift(['team', tl2.menu]);
  const dl2 = distLabels(); if (dl2) items.unshift(['dist', dl2.menu]);
  $('#sheet-body').innerHTML = `<h3>${esc(t('moreTitle'))}</h3>${items.map(([k, l]) => `<button class="btn" data-more="${k}">${esc(l)}</button>`).join('')}
    <button class="btn ghost" id="close-sheet">${esc(t('close'))}</button>`;
  $('#sheet').hidden = false;
  $('#sheet-body').querySelectorAll('[data-more]').forEach((b) => b.addEventListener('click', () => {
    state.screen = b.dataset.more; state.project = null; $('#sheet').hidden = true; paint(); window.scrollTo(0, 0);
  }));
}

/* ---------- weekly card ---------- */
function makeCard() {
  const c = calc();
  const W = 1080, H = 1350, rtl = state.lang === 'ar';
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const F = (s, w) => `${w || 700} ${s}px system-ui, "Segoe UI", Tahoma, sans-serif`;
  const X = rtl ? W - 110 : 110;
  x.direction = rtl ? 'rtl' : 'ltr';
  x.textAlign = rtl ? 'right' : 'left';
  x.fillStyle = '#0a0e13'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#121a23'; x.beginPath();
  if (x.roundRect) x.roundRect(60, 60, W - 120, H - 120, 44); else x.rect(60, 60, W - 120, H - 120);
  x.fill();
  x.fillStyle = '#34d399'; x.beginPath();
  if (x.roundRect) x.roundRect(60, 60, W - 120, 12, 6); else x.rect(60, 60, W - 120, 12);
  x.fill();
  x.fillStyle = '#e9eff6'; x.font = F(64, 800); x.fillText(t('cardTitle'), X, 190);
  const to = new Date(), from = new Date(Date.now() - 6 * 864e5);
  const df = (d) => d.toLocaleDateString(rtl ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long' });
  x.fillStyle = '#8fa2b5'; x.font = F(34, 500); x.fillText(`${df(from)} — ${df(to)}`, X, 250);
  const blocks = [
    [t('cardMoved7'), ARD(c.week.length), '#60a5fa'],
    [t('cardClosed7'), ARD(c.closedWeek.length), '#34d399'],
    [t('cardOpenNowLabel'), ARD(c.open), '#fbbf24'],
    [t('cardVerify'), ARD(c.by.verify || 0), '#f87171']
  ];
  let y = 330;
  blocks.forEach(([label, val, col]) => {
    x.fillStyle = '#17212c'; x.beginPath();
    if (x.roundRect) x.roundRect(100, y, W - 200, 126, 26); else x.rect(100, y, W - 200, 126);
    x.fill();
    x.fillStyle = col; x.font = F(54, 800); x.fillText(val, X, y + 56);
    x.fillStyle = '#8fa2b5'; x.font = F(30, 500); x.fillText(label, X, y + 100);
    y += 150;
  });
  x.fillStyle = '#e9eff6'; x.font = F(36, 700); x.fillText(t('cardTop'), X, 966);
  x.fillStyle = '#8fa2b5'; x.font = F(34, 500);
  x.fillText(`${c.top ? c.top.name : '—'} · ${ARD(c.top ? c.top.n : 0)} ${t('move')}`, X, 1016);
  const big = c.projects.slice().sort((a, b) => b.total - a.total).slice(0, 2).map((p) => `${p.name} ${ARD(p.total)}`).join(' · ');
  x.fillStyle = '#e9eff6'; x.font = F(32, 700); x.fillText(t('cardBiggest'), X, 1082);
  x.fillStyle = '#8fa2b5'; x.font = F(30, 500); x.fillText(big, X, 1132);
  x.fillStyle = '#5f7286'; x.font = F(26, 400);
  x.fillText(t('cardFootShort'), X, 1206);
  x.fillText(t('appName'), X, 1250);
  const url = cv.toDataURL('image/png');
  $('#cardwrap').innerHTML = `<img class="wcard" src="${url}" alt="${esc(t('cardTitle'))}"><a class="btn primary" href="${url}" download="week-card.png">${esc(t('download'))}</a>`;
}

/* ---------- boot ---------- */
async function tryAutoOpen() {
  if (sessionStorage.getItem('dash-open') !== '1') return;
  const pw = sessionStorage.getItem('dash-pw');
  if (!pw) { sessionStorage.removeItem('dash-open'); return; }
  try { await unlock(pw); show(); } catch (e) { sessionStorage.removeItem('dash-open'); }
}
function show() {
  $('#lock').hidden = true; $('#shell').hidden = false;
  state.now = Date.now(); paint();
}
$('#lockform').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('#pw').value;
  if (!pw) return;
  $('#lockerr').textContent = t('opening');
  try {
    await unlock(pw);
    sessionStorage.setItem('dash-open', '1');
    sessionStorage.setItem('dash-pw', pw);
    $('#lockerr').textContent = '';
    show();
  } catch (err) {
    $('#lockerr').textContent = t('lockErr');
    $('#lock').classList.add('shake');
    setTimeout(() => $('#lock').classList.remove('shake'), 400);
  }
});
window.addEventListener('online', () => { if (state.rows.length) paint(); });
window.addEventListener('offline', () => { if (state.rows.length) paint(); });
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
applyLang();
tryAutoOpen();
