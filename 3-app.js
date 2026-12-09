'use strict';
const $ = (s) => document.querySelector(s);
const AR = (n) => String(n);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PROJ = {
  content: { name: 'محتوى يلا ستاد', color: '#34d399' },
  channel: { name: 'القناة والنمو', color: '#60a5fa' },
  side: { name: 'الشغل الجانبي', color: '#fbbf24' },
  system: { name: 'الفريق والأنظمة', color: '#a78bfa' }
};
const ST = {
  needs: { l: 'محتاج منك', c: '#f87171' },
  running: { l: 'شغال', c: '#34d399' },
  outside: { l: 'مستني بره', c: '#60a5fa' },
  verify: { l: 'محتاج تأكيد', c: '#fbbf24' },
  done: { l: 'خلص', c: '#8fa2b5' },
  paused: { l: 'واقف', c: '#a78bfa' }
};
const OPEN = ['needs', 'running', 'outside', 'verify'];
const HOUR = 36e5;
const state = { rows: [], stale: false, cachedAt: null, screen: 'overview', filter: 'all', q: '', project: null, checks: new Set(), now: Date.now() };

/* ---------- crypto ---------- */
function b64(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function decrypt(pw, blob) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(blob.salt), iterations: blob.iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(blob.iv), tagLength: 128 }, key, Uint8Array.from([...b64(blob.ct), ...b64(blob.tag)]));
  return JSON.parse(new TextDecoder().decode(out));
}

/* ---------- data load ---------- */
async function loadBlob() {
  const res = await fetch('./data.b64', { cache: 'no-store' });
  if (!res.ok) throw new Error('http ' + res.status);
  const blob = await res.json();
  localStorage.setItem('dash-blob', JSON.stringify(blob));
  return { blob, fromCache: false };
}
function cachedBlob() {
  const raw = localStorage.getItem('dash-blob');
  return raw ? JSON.parse(raw) : null;
}
async function unlock(pw) {
  let blob, fromCache = false;
  try { ({ blob, fromCache } = await loadBlob()); }
  catch (e) { const c = cachedBlob(); if (!c) throw new Error('مفيش نت ومفيش نسخة محفوظة على الجهاز.'); blob = c; fromCache = true; }
  const data = await decrypt(pw, blob);
  state.rows = data.rows;
  state.stale = fromCache;
  state.cachedAt = Number(localStorage.getItem('dash-cached-at') || 0) || null;
  if (!fromCache) { localStorage.setItem('dash-cached-at', String(Date.now())); state.cachedAt = Date.now(); }
  sessionStorage.setItem('dash-open', '1');
  try { localStorage.setItem('dash-checks', localStorage.getItem('dash-checks') || '[]'); } catch (e) {}
  try { state.checks = new Set(JSON.parse(localStorage.getItem('dash-checks') || '[]')); } catch (e) { state.checks = new Set(); }
}

/* ---------- computed numbers (no hand-written figures) ---------- */
function calc() {
  const rows = state.rows, now = state.now;
  const by = {}; OPEN.concat(['done', 'paused']).forEach((k) => (by[k] = 0));
  rows.forEach((r) => { by[r.status] = (by[r.status] || 0) + 1; });
  const open = OPEN.reduce((a, k) => a + by[k], 0);
  const projects = Object.keys(PROJ).map((k) => {
    const rs = rows.filter((r) => r.project === k);
    return {
      key: k, ...PROJ[k], total: rs.length,
      open: rs.filter((r) => OPEN.includes(r.status)).length,
      done: rs.filter((r) => r.status === 'done').length,
      paused: rs.filter((r) => r.status === 'paused').length,
      last: rs.reduce((m, r) => (r.iso && (!m || r.iso > m) ? r.iso : m), null),
      rows: rs
    };
  });
  const iso = (r) => (r.iso ? Date.parse(r.iso) : null);
  const stale = rows.filter((r) => OPEN.includes(r.status) && (!iso(r) || now - iso(r) > 48 * HOUR));
  const nodate = rows.filter((r) => !r.iso);
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const end = now - i * 24 * HOUR, start = end - 24 * HOUR;
    days.push({ end, n: rows.filter((r) => { const t = iso(r); return t && t > start && t <= end; }).length });
  }
  const week = rows.filter((r) => { const t = iso(r); return t && now - t <= 7 * 24 * HOUR; });
  const closedWeek = week.filter((r) => r.status === 'done');
  const perProj = projects.map((p) => ({ key: p.key, name: p.name, n: week.filter((r) => r.project === p.key).length }));
  perProj.sort((a, b) => b.n - a.n);
  const last24 = rows.filter((r) => { const t = iso(r); return t && now - t <= 24 * HOUR; });
  return { by, open, projects, stale, nodate, days, week, closedWeek, top: perProj[0], perProj, last24, total: rows.length };
}
const fmt = (isoStr) => (isoStr ? new Date(isoStr).toLocaleString('ar-EG', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : 'مش مسجّل');

/* ---------- render ---------- */
function rowHTML(r) {
  const s = ST[r.status] || ST.running;
  const checked = state.checks.has(r.n);
  return `<div class="row" data-n="${r.n}">
    <span class="dot" style="background:${s.c}"></span>
    <div class="rt">
      <p class="rname">${esc(r.name)}${checked ? ' <span style="color:#34d399">✓</span>' : ''}</p>
      <p class="rstate">${esc(r.state)}</p>
      <p class="rtime">${esc(r.owner)} · ${esc(r.updated)}</p>
    </div></div>`;
}
function listHTML(rows, empty) {
  if (!rows.length) return `<p class="empty">${esc(empty || 'مفيش حاجة هنا.')}</p>`;
  return rows.map(rowHTML).join('');
}
function screenOverview(c) {
  const needs = state.rows.filter((r) => r.status === 'needs');
  const tiles = [
    { n: c.open, l: 'شغال ومفتوح', c: 'var(--txt)' },
    { n: c.by.needs || 0, l: 'محتاج منك', c: 'var(--red)' },
    { n: c.stale.length, l: 'معدّي ٤٨ ساعة', c: 'var(--amber)' },
    { n: c.by.done || 0, l: 'خلص', c: 'var(--green)' }
  ];
  return `<div class="grid g2">${tiles.map((t) => `<div class="stat"><b style="color:${t.c}">${AR(t.n)}</b><span>${t.l}</span></div>`).join('')}</div>
  <p class="note">كل الأرقام محسوبة من ${AR(c.total)} صف في الداشبورد دلوقتي. «مفتوح» شامل شغل قديم مافيهاش حركة من فترة.</p>
  <h2 class="sec">محتاج منك (${AR(needs.length)})</h2>
  ${listHTML(needs, 'مفيش حاجة مستنياك.')}
  <h2 class="sec">المشاريع</h2>
  <div class="grid">${c.projects.map((p) => `
    <div class="card pcard" data-project="${p.key}">
      <h3 style="color:${p.color}">${esc(p.name)}</h3>
      <p class="pmeta">${AR(p.total)} مهمة · مفتوح ${AR(p.open)} · خلص ${AR(p.done)}${p.paused ? ' · واقف ' + AR(p.paused) : ''}</p>
      <div class="bar"><i style="width:${p.total ? (p.done / p.total) * 100 : 0}%;background:${p.color}"></i></div>
      <p class="pmeta" style="margin-top:8px">آخر حركة: ${esc(fmt(p.last))}</p>
    </div>`).join('')}</div>`;
}
function screenTasks(c) {
  const filters = [['all', 'الكل'], ...Object.keys(ST).map((k) => [k, ST[k].l])];
  let rows = state.rows.slice().sort((a, b) => (b.iso || '').localeCompare(a.iso || ''));
  if (state.filter !== 'all') rows = rows.filter((r) => r.status === state.filter);
  if (state.q) { const q = state.q.trim(); rows = rows.filter((r) => (r.name + ' ' + r.state + ' ' + r.detail).includes(q)); }
  return `<input class="search" id="q" placeholder="دوّر في المهام" value="${esc(state.q)}">
  <div class="chips">${filters.map(([k, l]) => `<button class="chip ${state.filter === k ? 'on' : ''}" data-filter="${k}">${l} ${k === 'all' ? AR(c.total) : AR(c.by[k] || 0)}</button>`).join('')}</div>
  ${listHTML(rows, 'مفيش نتايج.')}`;
}
function screenProjects(c) {
  if (state.project) {
    const p = c.projects.find((x) => x.key === state.project);
    const cols = ['needs', 'running', 'outside', 'verify', 'done'].map((k) => ({ k, rows: p.rows.filter((r) => r.status === k) }));
    return `<button class="chip" id="back-projects">→ كل المشاريع</button>
      <h2 class="sec" style="color:${p.color}">${esc(p.name)} · ${AR(p.total)}</h2>
      <div class="kb">${cols.map((col) => `<div class="kbcol"><h4><span style="color:${ST[col.k].c}">${ST[col.k].l}</span><span>${AR(col.rows.length)}</span></h4>
        ${col.rows.length ? col.rows.map((r) => `<div class="kbcard" data-n="${r.n}"><b>${esc(r.name)}</b><em>${esc(r.state)}</em></div>`).join('') : '<p class="empty">فاضي</p>'}
      </div>`).join('')}</div>`;
  }
  return `<div class="grid">${c.projects.map((p) => `
    <div class="card pcard" data-project="${p.key}">
      <h3 style="color:${p.color}">${esc(p.name)}</h3>
      <p class="pmeta">مفتوح ${AR(p.open)} من ${AR(p.total)}</p>
      <div class="bar">
        <i style="width:${(p.open / p.total) * 100}%;background:${p.color}"></i>
        <i style="width:${(p.done / p.total) * 100}%;background:#2b3b4a"></i>
      </div>
      <p class="pmeta" style="margin-top:8px">دوس تشوف الكانبان</p>
    </div>`).join('')}</div>
  <div class="legend">${Object.keys(ST).map((k) => `<span><i style="background:${ST[k].c}"></i>${ST[k].l}</span>`).join('')}</div>`;
}
function screenForget(c) {
  const verify = state.rows.filter((r) => r.status === 'verify');
  const stale = c.stale.filter((r) => r.status !== 'verify');
  return `<h2 class="sec">محتاج تأكيد (${AR(verify.length)})</h2>
    <p class="note">الحالة مش مقفولة، ومش مخمّنة.</p>
    ${listHTML(verify, 'مفيش.')}
    <h2 class="sec">معدّي ٤٨ ساعة من غير حركة (${AR(stale.length)})</h2>
    <p class="note">مش معناها متأخرة — معناها مفيش حركة مسجّلة.</p>
    ${listHTML(stale.slice(0, 40), 'مفيش.')}
    <h2 class="sec">آخر حركة مش مسجّلة (${AR(c.nodate.length)})</h2>
    ${listHTML(c.nodate, 'مفيش.')}`;
}
function screenWeek(c) {
  const max = Math.max(1, ...c.days.map((d) => d.n));
  const bars = c.days.map((d) => `<div><i style="height:${(d.n / max) * 100}%"></i><em>${AR(d.n)}</em></div>`).join('');
  return `<div class="grid g2">
      <div class="stat"><b>${AR(c.week.length)}</b><span>اتحرك في ٧ أيام</span></div>
      <div class="stat"><b style="color:var(--green)">${AR(c.closedWeek.length)}</b><span>اتقفل في ٧ أيام</span></div>
      <div class="stat"><b>${AR(c.last24.length)}</b><span>اتحرك في ٢٤ ساعة</span></div>
      <div class="stat"><b>${AR(c.open)}</b><span>مفتوح دلوقتي (شامل شغل قديم)</span></div>
    </div>
    <h2 class="sec">آخر ٧ أيام — حركة يوم بيوم</h2>
    <div class="chart">${bars}</div>
    <h2 class="sec">أكتر مشروع اتحرك</h2>
    <div class="card"><h3 style="margin:0 0 4px">${esc(c.top ? c.top.name : '—')}</h3>
      <p class="pmeta">${AR(c.top ? c.top.n : 0)} حركة في ٧ أيام من إجمالي ${AR(c.week.length)}</p>
      <div class="bar">${c.perProj.map((p) => `<i style="width:${c.week.length ? (p.n / c.week.length) * 100 : 0}%;background:${PROJ[p.key].color}"></i>`).join('')}</div>
      <div class="legend">${c.perProj.map((p) => `<span><i style="background:${PROJ[p.key].color}"></i>${esc(p.name)} ${AR(p.n)}</span>`).join('')}</div>
    </div>
    <button class="btn primary" id="mkcard">اعمل كارت الأسبوع ١٠٨٠×١٣٥٠</button>
    <div id="cardwrap"></div>
    <p class="note">الكارت بيتولد من نفس البيانات اللي فوق. كل رقم تحته اسمه، وأي رقم مفتوح مكتوب جنبه إنه شامل شغل قديم.</p>
    <p class="note">تنبيه على الأرقام: التاريخ اللي بنحسب بيه هو تاريخ آخر حركة مسجّلة على الصف، مش تاريخ إنشاء المهمة. فـ«اتحرك في ٧ أيام» بيقيس سجل الحركة، مش نمو الشغل.</p>`;
}
function screenMore(kind, c) {
  if (kind === 'outside') return `<h2 class="sec">المتابعات (${AR(c.by.outside || 0)})</h2>${listHTML(state.rows.filter((r) => r.status === 'outside'), 'مفيش.')}`;
  if (kind === 'ideas') {
    const ideas = state.rows.filter((r) => r.status === 'paused');
    return `<h2 class="sec">أفكار ومتوقف (${AR(ideas.length)})</h2><p class="note">حاجات واقفة بقرار أو مستنية حاجة.</p>${listHTML(ideas, 'مفيش.')}`;
  }
  const rows = state.rows.slice().sort((a, b) => (b.iso || '').localeCompare(a.iso || ''));
  return `<h2 class="sec">السجل — الأحدث الأول (${AR(rows.length)})</h2>${listHTML(rows.slice(0, 60), 'مفيش.')}
    <p class="note">التاريخ ده تاريخ آخر حركة مسجّلة على الصف، مش تاريخ إنشاء المهمة.</p>`;
}

/* ---------- paint ---------- */
const TITLES = { overview: 'نظرة عامة', tasks: 'المهام', projects: 'المشاريع', forget: 'حاجات ممكن أنساها', week: 'الأسبوع', outside: 'المتابعات', ideas: 'الأفكار', log: 'سجل النشاط' };
function paint() {
  const c = calc();
  $('#screen-title').textContent = TITLES[state.screen] || 'نظرة عامة';
  $('#topbar-sub').textContent = `${AR(c.total)} صف · مفتوح ${AR(c.open)} · محتاج تأكيد ${AR(c.by.verify || 0)}`;
  let html = '';
  if (state.screen === 'overview') html = screenOverview(c);
  else if (state.screen === 'tasks') html = screenTasks(c);
  else if (state.screen === 'projects') html = screenProjects(c);
  else if (state.screen === 'forget') html = screenForget(c);
  else if (state.screen === 'week') html = screenWeek(c);
  else html = screenMore(state.screen, c);
  $('#screen').innerHTML = html;
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('on', b.dataset.screen === state.screen));
  const st = $('#stale');
  if (state.stale) { st.hidden = false; st.textContent = `بيانات قديمة — دي آخر نسخة محفوظة على الجهاز${state.cachedAt ? ' بتاريخ ' + fmt(new Date(state.cachedAt).toISOString()) : ''}. النت مش واصل.`; }
  else st.hidden = true;
}

/* ---------- events ---------- */
document.addEventListener('click', (e) => {
  const nav = e.target.closest('.nav-item');
  if (nav) { state.screen = nav.dataset.screen; state.project = null; paint(); $('#screen').focus(); return; }
  const proj = e.target.closest('[data-project]');
  if (proj) { state.screen = 'projects'; state.project = proj.dataset.project; paint(); return; }
  if (e.target.id === 'back-projects') { state.project = null; paint(); return; }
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
  const s = ST[r.status] || ST.running;
  const link = `https://wa.me/16508702892?text=${encodeURIComponent('رجّعني لمهمة: ' + r.name)}`;
  $('#sheet-body').innerHTML = `<h3>${esc(r.name)}</h3>
    <p>${esc(r.detail)}</p>
    <div class="kv">
      <span class="chip">شايلها: ${esc(r.owner)}</span>
      <span class="chip" style="color:${s.c}">الحالة: ${esc(s.l)}</span>
      <span class="chip">${esc(r.state)}</span>
      <span class="chip">آخر تحديث: ${esc(r.updated)}</span>
      <span class="chip">${esc(PROJ[r.project].name)}</span>
    </div>
    <a class="btn primary" href="${link}" target="_blank" rel="noopener">افتح في المحادثة</a>
    <button class="btn ghost" id="mark-done" data-n="${r.n}">${state.checks.has(r.n) ? 'شيل العلامة' : 'علّمت عليها (على جهازك)'}</button>
    <button class="btn" id="close-sheet">اقفل</button>
    <p class="note">الصف رقم ${AR(r.n)}. الحالة الحقيقية بتتحدّث من الداشبورد، والعلامة دي على جهازك بس.</p>`;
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
  const items = [['outside', 'المتابعات'], ['ideas', 'الأفكار'], ['log', 'سجل النشاط']];
  $('#sheet-body').innerHTML = `<h3>المزيد</h3>${items.map(([k, l]) => `<button class="btn" data-more="${k}">${l}</button>`).join('')}
    <button class="btn ghost" id="close-sheet">اقفل</button>`;
  $('#sheet').hidden = false;
  $('#sheet-body').querySelectorAll('[data-more]').forEach((b) => b.addEventListener('click', () => {
    state.screen = b.dataset.more; state.project = null; $('#sheet').hidden = true; paint();
  }));
}

/* ---------- weekly card ---------- */
function makeCard() {
  const c = calc();
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const F = (s, w) => `${w || 700} ${s}px system-ui, "Segoe UI", Tahoma, sans-serif`;
  x.fillStyle = '#0a0e13'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#121a23'; x.beginPath(); x.roundRect ? x.roundRect(60, 60, W - 120, H - 120, 44) : x.rect(60, 60, W - 120, H - 120); x.fill();
  x.fillStyle = '#34d399'; x.beginPath(); x.roundRect(60, 60, W - 120, 12, 6); x.fill();
  x.textAlign = 'right'; x.direction = 'rtl';
  x.fillStyle = '#e9eff6'; x.font = F(64, 800); x.fillText('حصيلة الأسبوع', W - 110, 190);
  const to = new Date(); const from = new Date(Date.now() - 6 * 864e5);
  const df = (d) => d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
  x.fillStyle = '#8fa2b5'; x.font = F(34, 500); x.fillText(`${df(from)} — ${df(to)}`, W - 110, 250);
  const blocks = [
    ['اتحرك في ٧ أيام', AR(c.week.length), '#60a5fa'],
    ['اتقفل في ٧ أيام', AR(c.closedWeek.length), '#34d399'],
    ['مفتوح دلوقتي', AR(c.open) + ' (شامل شغل قديم)', '#fbbf24'],
    ['محتاج تأكيد', AR(c.by.verify || 0), '#f87171']
  ];
  let y = 350;
  blocks.forEach(([label, val, col]) => {
    x.fillStyle = '#17212c'; x.beginPath(); x.roundRect ? x.roundRect(100, y, W - 200, 132, 26) : x.rect(100, y, W - 200, 132); x.fill();
    x.fillStyle = col; x.font = F(54, 800); x.fillText(val, W - 140, y + 66);
    x.fillStyle = '#8fa2b5'; x.font = F(30, 500); x.fillText(label, W - 140, y + 108);
    y += 156;
  });
  x.fillStyle = '#e9eff6'; x.font = F(36, 700); x.fillText('أكتر مشروع اتحرك', W - 110, y + 20);
  x.fillStyle = '#8fa2b5'; x.font = F(34, 500); x.fillText(`${c.top ? c.top.name : '—'} · ${AR(c.top ? c.top.n : 0)} حركة`, W - 110, y + 70);
  const big = c.projects.slice().sort((a, b) => b.total - a.total).slice(0, 2).map((p) => `${p.name} ${AR(p.total)}`).join(' · ');
  x.fillStyle = '#e9eff6'; x.font = F(32, 700); x.fillText('أكبر مشروعين', W - 110, y + 130);
  x.fillStyle = '#8fa2b5'; x.font = F(30, 500); x.fillText(big, W - 110, y + 174);
  x.fillStyle = '#5f7286'; x.font = F(26, 400);
  x.fillText('كل رقم محسوب من بيانات الداشبورد — مفيش أرقام مكتوبة بالإيد.', W - 110, H - 130);
  x.fillText('داشبورد أحمد', W - 110, H - 92);
  const url = cv.toDataURL('image/png');
  $('#cardwrap').innerHTML = `<img class="wcard" src="${url}" alt="كارت الأسبوع"><a class="btn primary" href="${url}" download="week-card.png">نزّل الكارت</a>`;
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
  $('#lockerr').textContent = 'بفتح…';
  try {
    await unlock(pw);
    sessionStorage.setItem('dash-pw', pw);
    $('#lockerr').textContent = '';
    show();
  } catch (err) {
    $('#lockerr').textContent = 'كلمة السر غلط، أو الملف مش متاح.';
    $('#lock').classList.add('shake');
    setTimeout(() => $('#lock').classList.remove('shake'), 400);
  }
});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
tryAutoOpen();
