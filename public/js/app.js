"use strict";
/* =====================================================================
   Staff Tracker — public/js/app.js  (admin screen, index.html)
   ឯកសារតែមួយ ជំនួស live.js + teams.js + script ក្នុង index.html ពីមុន។ អត្ថបទ/ភាសា: public/js/i18n.js
   ផ្នែក: 1 ឧបករណ៍ · 2 ទិន្នន័យ · 3 ភាសា/ស្បែក · 4 route · 5 modal · 6 dashboard · 7 ប្រតិទិន
          8 បុគ្គលិក · 9 បន្ថែម/កែបុគ្គលិក · 10 ក្រុម · 11 វត្តមាន · 12 ច្បាប់ · 13 គណនី
          14 QR ការិយាល័យ · 15 Profile/រូបថត · 16 ការភ្ជាប់ប៊ូតុង · 17 ទាញទិន្នន័យ/ចាប់ផ្តើម
   ===================================================================== */

/* ---------- 1. ឧបករណ៍ ---------- */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
};
// st_lang/st_theme ប្រើរួមគ្នាគ្រប់ទំព័រ (login, checkin, me, index); ទទួលសោចាស់ st-lang ដែរ
let lang = (store.get('st_lang') || store.get('st-lang')) === 'km' ? 'km' : 'en';
const t = (k, v) => { let s = (T[lang][k] ?? T.en[k] ?? k); if (v) for (const x in v) s = s.replace('{' + x + '}', v[x]); return s; };
const L = (en, km) => (lang === 'km' ? km : en);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const ico = (id, c = 'ico sm') => `<svg class="${c}"><use href="#i-${id}"/></svg>`;
const pad = n => String(n).padStart(2, '0');
const code = id => 'ST-' + String(id).padStart(4, '0');
const hm5 = s => (s ? String(s).slice(0, 5) : '—');
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function toast(key, raw, bad) {
  const w = $('#toasts'), n = el('div', 'toast' + (bad ? ' err' : ''), ico(bad ? 'alert' : 'check', 'ico') + '<span></span>');
  $('span', n).textContent = raw || t(key);
  w.appendChild(n);
  setTimeout(() => n.remove(), bad ? 5000 : 3200);
}

async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { location.replace('/login.html'); throw new Error('login'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || 'Error ' + r.status); e.code = data.code; e.status = r.status; throw e; }
  return data;
}
const fail = e => {
  if (e.message === 'login') return;
  if (e.code === 'MUST_CHANGE_PASSWORD') return needPassword();
  toast('', e.message, true);
};
const randomPw = () => { const c = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', a = new Uint32Array(12); crypto.getRandomValues(a); return Array.from(a, n => c[n % c.length]).join(''); };

// កាត់ CSV: ដាក់ ' ពីមុខតម្លៃដែលចាប់ផ្តើមដោយ = + - @ ការពារ formula injection ក្នុង Excel
const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
function saveCsv(name, head, rows) {
  const u = URL.createObjectURL(new Blob(['\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  const a = el('a'); a.href = u; a.download = name; a.click(); URL.revokeObjectURL(u);
}
// កំណត់អត្ថបទដែលផ្លាស់ប្តូរតាមទិន្នន័យ (ទាំងពីរភាសា) ហើយធ្វើបច្ចុប្បន្នភាព node ភ្លាម
function setDyn(key, en, km) {
  T.en[key] = en; T.km[key] = km;
  $$(`[data-i18n="${key}"]`).forEach(n => { n.textContent = t(key); });
}

/* ---------- 2. ទិន្នន័យ ---------- */
const E = [];            // បុគ្គលិកសម្រាប់បង្ហាញ (view-model)
const RAW = new Map();   // 'ST-0001' => ជួរពេញពី server
let me = {}, dash = null, leaves = [], users = [], office = {}, scanLogs = [], reviewRows = [], summary = null, cal = [], activity = [], former = [];
let photos = new Map(), formPhoto = null, pendingPhoto = null, photoTarget = 'profile';
let attDate = '', dayData = null, report = null, reportMonth = '';
let empView = 'cards', empSort = 'name';
try { empView = localStorage.getItem('empView') === 'table' ? 'table' : 'cards'; } catch (_) {}
let leaveTypeF = 'all', leaveFilter = 'all', empF = 'all', empQ = '', deptF = '', accF = 'all', accQ = '';
let editId = null, resetId = null, stopped = false;
const STATE = { Present: 'ok', Late: 'late', 'On Leave': 'leave', Absent: 'absent', Pending: 'pending', 'Day Off': 'off' };
const TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern'], SCHED = ['08:00-17:00', '09:00-18:00', 'Shift'], REL = ['Parent', 'Spouse', 'Sibling', 'Other'];
const nameOf = e => (lang === 'km' ? e.kh : e.en), subOf = e => (lang === 'km' ? e.en : e.kh);
const av = (e, big) => `<span class="av ${big ? 'lg ' : ''}${e.c}">${esc((nameOf(e) || '?').trim().charAt(0))}</span>`;
const person = e => `<div class="person">${av(e)}<div style="min-width:0"><b>${esc(nameOf(e))}</b><small>${esc(subOf(e))}</small></div></div>`;
const chip = s => `<span class="chip ${s}">${t('st_' + s)}</span>`;
const leaveName = x => t('lv' + x);

function vmFromRow(r) { // បុគ្គលិកក្នុង E ឬបង្កើតថ្មីពីជួរវត្តមាន (អតីតបុគ្គលិកក្នុងប្រវត្តិ)
  return E.find(e => e.num === r.id) || { id: code(r.id), num: r.id, kh: r.name_kh || r.name, en: r.name, c: 'c' + (1 + r.id % 6) };
}

/* ---------- 3. ភាសា និងស្បែក ---------- */
function applyLang() {
  document.documentElement.lang = lang === 'km' ? 'km' : 'en';
  $$('[data-i18n]').forEach(n => { n.textContent = t(n.dataset.i18n); });
  $$('[data-ph]').forEach(n => { n.placeholder = t(n.dataset.ph); });
  $$('[data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
  renderAll();
}
function setTheme(th) {
  if (th) document.documentElement.setAttribute('data-theme', th);
  const dark = document.documentElement.getAttribute('data-theme') === 'dark' ||
    (!document.documentElement.hasAttribute('data-theme') && matchMedia('(prefers-color-scheme:dark)').matches);
  $('#themeBtn use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
  return dark;
}

/* ---------- 4. route ---------- */
const VIEWS = ['dashboard', 'attendance', 'leave', 'overtime', 'payroll', 'team', 'teams', 'add', 'accounts', 'qr', 'profile'];
const NAVMAP = { add: 'team' };
function showView(v, keep) {
  if (v === 'activity') { accTab = 'login'; actTab = 'login'; v = 'accounts'; } // តំណចាស់ #activity → Accounts
  if (!VIEWS.includes(v)) v = 'dashboard';
  if (stopped) v = 'profile';
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  const nav = NAVMAP[v] || v;
  $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.go === nav));
  $$('#bnav button').forEach(b => b.classList.toggle('on', b.dataset.go === nav));
  $('#pageTitle').textContent = t('t_' + v); $('#pageSub').textContent = t('s_' + v);
  document.body.classList.remove('nav-open');
  if (v === 'payroll') loadPayroll(payMonth);
  if (v === 'accounts') applyAccTab();
  if (v === 'add' && !editId && !$('#f-pw').value) resetForm(); // បើកតាម URL/ប៊ូតុងផ្សេង => ត្រូវមានពាក្យសម្ងាត់បណ្តោះអាសន្ន
  if (!keep) window.scrollTo(0, 0);
}
function go(v) { if (location.hash !== '#' + v) location.hash = v; else showView(v); }
function route() { showView((location.hash || '#dashboard').slice(1)); }

/* ---------- 5. modal ---------- */
let lastFocus = null, askDone = null;
function openM(id) { lastFocus = document.activeElement; const m = $('#' + id); m.classList.add('on'); (m.querySelector('input:not([hidden]),select,button.btn'))?.focus(); }
function closeM() {
  $$('.scrim.on').forEach(m => m.classList.remove('on'));
  lastFocus?.focus?.();
  if (askDone) { const r = askDone; askDone = null; r(false); }
}
// សួរបញ្ជាក់ក្នុង modal ស្អាត (ជំនួស confirm() ធម្មតា) => Promise<boolean>
function ask(title, text, okLabel) {
  return new Promise(res => {
    $('#md-t').textContent = title; $('#delTxt').textContent = text; $('#delOk').textContent = okLabel;
    askDone = res; openM('m-del');
  });
}
function showCred(user, pw) {
  $('#credBox').textContent = `${L('Username', 'ឈ្មោះអ្នកប្រើ')}: ${user}\n${L('Password', 'ពាក្យសម្ងាត់')}: ${pw}\n${L('Link', 'តំណ')}: ${location.origin}`;
  $('#credBox').style.whiteSpace = 'pre-wrap';
  openM('m-cred');
}

/* ---------- 6. Dashboard ---------- */
function renderDash() {
  const now = new Date(), h = now.getHours(), g = h < 12 ? 'greetM' : h < 18 ? 'greetA' : 'greetE';
  const who = me.name || me.username || '';
  $('#greet').textContent = t(g) + (who ? ', ' + (lang === 'km' ? me.nameKh || who : who) : '');
  let line = fmtDate(now);
  if (dash && dash.dayOff) line += ' · ' + (dash.dayOff.name ? (lang === 'km' ? dash.dayOff.name.kh : dash.dayOff.name.en) : t(dash.dayOff.reason === 'holiday' ? 'dayHoliday' : 'dayWeekend'));
  $('#todayLine').textContent = line;
  if (!dash) return;

  // ស្ថិតិ
  const c = dash.counts, total = dash.total, pct = n => (total ? Math.round(n / total * 100) : 0);
  const vals = [c.Present, c.Late, c['On Leave'], c.Pending + c.Absent];
  $$('#v-dashboard .stats .stat').forEach((card, i) => {
    $('.num b', card).textContent = vals[i];
    const m = $('.meter i', card); if (m) m.style.width = pct(vals[i]) + '%';
  });
  $('#v-dashboard .stats .stat .num span.tnum').textContent = '/ ' + total;
  const hmm = String(dash.lateAfter).slice(0, 5);
  setDyn('sLateU', 'after ' + hmm, 'ក្រោយម៉ោង ' + hmm);
  setDyn('schedHelp', `On time up to ${dash.lateAfter} (08:00 shift; other schedules keep the same grace). One second later counts as late.`,
    `ទាន់ពេលដល់ម៉ោង ${dash.lateAfter} (វេន 08:00; កាលវិភាគផ្សេងមានពេលអនុគ្រោះដូចគ្នា)។ យឺតមួយវិនាទីក៏ត្រូវកត់ថាយឺត។`);
  setDyn('sPresentF', `${pct(c.Present)}% of the team checked in on time`, `${pct(c.Present)}% នៃបុគ្គលិកបានមកទាន់ពេល`);
  setDyn('sLateF', `${pct(c.Late)}% of the team checked in late`, `${pct(c.Late)}% នៃបុគ្គលិកបានមកយឺត`);
  setDyn('sLeaveF', `${dash.pendingLeaves} request(s) waiting for approval`, `មានសំណើរង់ចាំអនុម័ត ${dash.pendingLeaves}`);
  setDyn('sAbsentF', dash.dayOff ? 'Today is a day off' : 'Have not checked in yet today', dash.dayOff ? 'ថ្ងៃនេះជាថ្ងៃឈប់' : 'មិនទាន់ចុះវត្តមានថ្ងៃនេះ');

  drawBars();
  // ថ្ងៃនេះ: បង្ហាញតែអ្នកដែលបានចុះវត្តមាន អ្នកចុះចុងក្រោយនៅលើគេ
  const rows = E.filter(e => e.i !== '—').sort((a, b) => b.i.localeCompare(a.i)).slice(0, 8);
  $('#todayRows').innerHTML = rows.map((e, i) => `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td>${person(e)}</td><td>${t('d' + e.d)}</td><td class="tnum">${e.i}</td><td class="tnum">${e.o}</td><td>${chip(e.s)}</td></tr>`).join('')
    || `<tr><td colspan="6" class="hint" style="text-align:center;padding:22px 12px">${t('noCheckin')}</td></tr>`;
  $('#liveCount').textContent = t('live', { n: E.filter(e => e.i !== '—').length });
  renderLeaveList();
}
function drawBars() {
  const wk = dash.week || [], tot = Math.max(1, dash.total);
  $('#bars').innerHTML = wk.map(d => `<div class="bar${d.date === dash.today ? ' today' : ''}" title="${d.date}: ${d.onTime} / ${d.late}"><i class="b" style="height:${d.late / tot * 100}%"></i><i class="a has-b" style="height:${d.onTime / tot * 100}%"></i></div>`).join('');
  $('#barx').innerHTML = wk.map(d => `<span class="${d.date === dash.today ? 'today' : ''}">${t('dow')[(new Date(d.date + 'T00:00:00').getDay() + 6) % 7]}</span>`).join('');
}
function renderLeaveList() {
  const p = leaves.filter(l => l.status === 'Pending');
  $('#leaveList').innerHTML = p.map(l => {
    const e = E.find(x => x.num === l.employee_id) || { kh: l.name, en: l.name, c: 'c1', id: '' };
    return `<div class="it">${av(e)}<div class="person" style="display:block;min-width:0"><b style="display:block">${esc(nameOf(e))}</b><small style="color:var(--muted);font-size:12.5px">${leaveName(l.leave_type)} · ${l.start_date} → ${l.end_date}</small></div>
      <div class="row-act" style="margin-left:auto"><button class="mini del" data-x="reject" data-id="${l.id}" aria-label="${t('reject')}" title="${t('reject')}">${ico('x')}</button><button class="mini" data-x="approve" data-id="${l.id}" aria-label="${t('approve')}" title="${t('approve')}" style="color:var(--accent-ink)">${ico('check')}</button></div></div>`;
  }).join('') || '<div class="it empty">—</div>';
  const n = p.length;
  $('#pendChip').textContent = n;
  const c = $('#nav .count'); c.textContent = n; c.hidden = !n;
}
function fmtDate(d) {
  const di = (d.getDay() + 6) % 7;
  return lang === 'km' ? `${T.km.dowFull[di]} ទី${d.getDate()} ខែ${T.km.months[d.getMonth()]} ឆ្នាំ${d.getFullYear()}`
    : `${T.en.dowFull[di]}, ${d.getDate()} ${T.en.months[d.getMonth()]} ${d.getFullYear()}`;
}

/* ---------- 7. ប្រតិទិន (ថ្ងៃបុណ្យ/ព្រឹត្តិការណ៍ មកពី database) ---------- */
let cy = new Date().getFullYear(), cm = new Date().getMonth(), sel = new Date();
function eventsFor(y, m, d) {
  const k = `${y}-${pad(m + 1)}-${pad(d)}`, out = [];
  cal.filter(e => e.date === k).forEach(e => out.push({
    t: e.type === 'holiday' ? 'h' : 'e', title: lang === 'km' ? (e.title_kh || e.title_en) : e.title_en,
    time: e.time ? hm5(e.time) : '', id: e.id,
  }));
  const n = leaves.filter(l => l.status === 'Approved' && l.start_date <= k && k <= l.end_date).length;
  if (n) out.push({ t: 'l', title: t('lvOn', { n }), time: '' });
  return out;
}
function renderCal() {
  const NOW = new Date();
  $('#calTitle').textContent = `${lang === 'km' ? T.km.months[cm] : T.en.months[cm]} ${cy}`;
  const g = $('#calGrid'); g.innerHTML = '';
  t('dow').forEach((d, i) => g.appendChild(el('div', 'dow' + (i > 4 ? ' we' : ''), d)));
  const first = new Date(cy, cm, 1), lead = (first.getDay() + 6) % 7, dim = new Date(cy, cm + 1, 0).getDate(), prevDim = new Date(cy, cm, 0).getDate();
  for (let i = 0; i < 42; i++) {
    let day, mm = cm, yy = cy, out = false;
    if (i < lead) { day = prevDim - lead + i + 1; mm = cm - 1; out = true; } else if (i >= lead + dim) { day = i - lead - dim + 1; mm = cm + 1; out = true; } else day = i - lead + 1;
    const dt = new Date(yy, mm, day), ev = eventsFor(dt.getFullYear(), dt.getMonth(), dt.getDate());
    const b = el('button', 'day' + (out ? ' out' : '') + ((i % 7) > 4 ? ' we' : '') + (sameDay(dt, NOW) ? ' today' : '') + (sameDay(dt, sel) ? ' sel' : ''));
    b.type = 'button'; b.setAttribute('aria-label', fmtDate(dt));
    b.innerHTML = `${day}` + (ev.length && !out ? `<span class="dots">${ev.slice(0, 3).map(x => `<i class="${x.t === 'h' ? 'h' : x.t === 'l' ? 'l' : ''}"></i>`).join('')}</span>` : '');
    b.onclick = () => { sel = dt; if (out) { cy = dt.getFullYear(); cm = dt.getMonth(); } renderCal(); };
    g.appendChild(b);
  }
  const ev = eventsFor(sel.getFullYear(), sel.getMonth(), sel.getDate());
  $('#agenda').innerHTML = `<h3>${fmtDate(sel)}</h3>` + (ev.length
    ? ev.map(x => `<div class="ev ${x.t}"><span class="bar-c"></span><div><b>${esc(x.title)}</b>${x.time ? `<small class="tnum">${x.time}</small>` : ''}</div>${x.id ? `<button class="mini del" data-x="delev" data-id="${x.id}" aria-label="${t('delOk')}">${ico('trash')}</button>` : ''}</div>`).join('')
    : `<div class="empty">${t('noEv')}</div>`)
    + `<div class="cal-add"><select class="sel" id="ce-type"><option value="event">${t('evEvent')}</option><option value="holiday">${t('evHoliday')}</option></select><input class="inp" id="ce-title" maxlength="150" placeholder="${t('phTitle')}"><input class="inp" id="ce-time" type="time" style="max-width:110px"><button class="btn sm" data-x="addev">${t('addEv')}</button></div><span class="help">${t('evHolNote')}</span>`;
}
$('#calPrev').onclick = () => { cm--; if (cm < 0) { cm = 11; cy--; } renderCal(); };
$('#calNext').onclick = () => { cm++; if (cm > 11) { cm = 0; cy++; } renderCal(); };
$('#calToday').onclick = () => { const n = new Date(); cy = n.getFullYear(); cm = n.getMonth(); sel = n; renderCal(); };

/* ---------- 8. បុគ្គលិក (តារាង + អតីតបុគ្គលិក) ---------- */
function fillDepts() {
  const s = $('#deptSel'), v = s.value;
  s.innerHTML = `<option value="">${t('allDepts')}</option>` + [0, 1, 2, 3, 4, 5].map(i => `<option value="${i}">${t('d' + i)}</option>`).join(''); s.value = v;
  const f = $('#f-dept'), fv = f.value;
  f.innerHTML = '<option value="" disabled selected hidden>—</option>' + [0, 1, 2, 3, 4, 5].map(i => `<option value="${i}">${t('d' + i)}</option>`).join(''); f.value = fv;
}
function renderTeam() {
  const q = empQ.toLowerCase();
  const rows = E.filter(e => (!q || (e.kh + e.en + e.id + e.pos[0] + e.ph).toLowerCase().includes(q)) && (deptF === '' || String(e.d) === deptF)
    && (empF === 'all' || (empF === 'leave' ? e.s === 'leave' : e.s !== 'leave')));
  const cmp = { name: (x, y) => nameOf(x).localeCompare(nameOf(y), lang === 'km' ? 'km' : 'en'), id: (x, y) => x.num - y.num,
    new: (x, y) => String(y.j).localeCompare(String(x.j)), old: (x, y) => String(x.j).localeCompare(String(y.j)) }[empSort] || (() => 0);
  rows.sort(cmp);
  $('#empCards').hidden = empView !== 'cards'; $('#empTbl').hidden = empView !== 'table';
  $$('#empView button').forEach(b => b.classList.toggle('on', b.dataset.v === empView));
  $('#empCards').innerHTML = rows.map(e => { const x = RAW.get(e.id) || {};
    return `<article class="emp-card" data-x="view" data-id="${e.num}">
      <span class="st">${e.s === 'leave' ? chip('leave') : chip(e.s)}</span>
      <div class="top"><span class="av xl ${e.c}">${esc((nameOf(e) || '?').trim().charAt(0))}</span><div><h3>${esc(nameOf(e))}</h3><div class="sub">${esc(subOf(e))}</div></div></div>
      <div class="tags"><span class="chip plain">${esc(e.id)}</span><span class="chip role">${t('d' + e.d)}</span>${x.employment_type ? `<span class="chip plain">${esc(x.employment_type)}</span>` : ''}</div>
      <div class="info">
        <div>${ico('brief')}<span>${esc(e.pos[0] || '—')}</span></div>
        <div>${ico('phone')}${e.ph !== '—' ? `<a href="tel:${esc(e.ph.replace(/[^0-9+]/g, ''))}" data-stop><span>${esc(e.ph)}</span></a>` : '<span>—</span>'}</div>
        ${x.email ? `<div>${ico('mail')}<a href="mailto:${esc(x.email)}" data-stop><span>${esc(x.email)}</span></a></div>` : ''}
        <div>${ico('cal')}<span>${L('Joined', 'ចូលធ្វើការ')} ${esc(e.j)}</span></div>
      </div>
      <div class="foot"><small>${e.i && e.i !== '—' ? L('In ', 'ចូល ') + esc(e.i) : ''}</small><span class="row-act"><button class="mini" data-x="edit" data-id="${e.num}" aria-label="${t('editProf')}" title="${t('editProf')}">${ico('edit')}</button><button class="mini del" data-x="del" data-id="${e.num}" aria-label="${t('delOk2')}" title="${t('delOk2')}">${ico('trash')}</button></span></div>
    </article>`; }).join('') || `<p class="empty" style="grid-column:1/-1;text-align:center;padding:28px">—</p>`;
  $('#empRows').innerHTML = rows.map((e, i) => `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td>${person(e)}</td><td class="tnum" style="color:var(--muted)">${e.id}</td><td>${esc(e.pos[0])}</td><td>${t('d' + e.d)}</td><td class="tnum">${esc(e.ph)}</td><td class="tnum">${esc(e.j)}</td>
    <td>${e.s === 'leave' ? chip('leave') : `<span class="chip ok">${t('st_active')}</span>`}</td>
    <td class="r"><span class="row-act"><button class="mini" data-x="view" data-id="${e.num}" aria-label="${t('nProf')}" title="${t('nProf')}">${ico('eye')}</button><button class="mini" data-x="edit" data-id="${e.num}" aria-label="${t('editProf')}" title="${t('editProf')}">${ico('edit')}</button><button class="mini del" data-x="del" data-id="${e.num}" aria-label="${t('delOk2')}" title="${t('delOk2')}">${ico('trash')}</button></span></td></tr>`).join('')
    || '<tr><td colspan="9" class="empty" style="text-align:center;padding:28px">—</td></tr>';
  $('#empCount').textContent = t('nm', { n: rows.length });
  $('#teamSub').textContent = `${E.length} ${L('employees', 'នាក់')}`;
  // អតីតបុគ្គលិក (ស្តារវិញ ឬលុបជាអចិន្ត្រៃយ៍)
  $('#formerBox').innerHTML = former.length ? `<div class="card" style="margin-top:20px"><div class="card-h"><h2>${t('formerH')}</h2><span class="hint grow">${former.length}</span></div>
    <div class="list" style="margin-top:12px">${former.map(x => `<div class="it"><div class="person"><span class="av c${1 + x.id % 6}">${esc((x.name_kh || x.name).charAt(0))}</span><div style="min-width:0"><b>${esc(lang === 'km' ? x.name_kh || x.name : x.name)}</b><small>${code(x.id)} · ${esc(x.position || '')} ${x.left_date ? '· ' + x.left_date : ''}</small></div></div>
      <span class="t"><button class="btn ghost sm" data-x="restore" data-id="${x.id}">${t('restore')}</button> <button class="btn ghost sm" data-x="purge" data-id="${x.id}" style="color:var(--danger-ink)">${t('delForever')}</button></span></div>`).join('')}</div></div>` : '';
}

/* ---------- 9. បន្ថែម / កែបុគ្គលិក ---------- */
const REQ = [['f-kh', 'ck_kh'], ['f-en', 'ck_en'], ['f-phone', 'ck_phone'], ['f-pos', 'ck_pos'], ['f-dept', 'ck_dept']];
const TEXT = ['f-kh', 'f-en', 'f-phone', 'f-pos', 'f-mail', 'f-addr', 'f-nid', 'f-ec', 'f-ep', 'f-dob', 'f-join'];
let userTouched = false;
function renderAdd() {
  const kh = $('#f-kh').value.trim(), en = $('#f-en').value.trim(), pos = $('#f-pos').value.trim(), dept = $('#f-dept').value;
  const first = (en || kh || '?').charAt(0).toUpperCase();
  [$('#pvAv'), $('#addAv')].forEach(a => { if (!a.style.backgroundImage && !a.className.includes('ph-')) a.textContent = first; });
  $('#pvEn').textContent = en || t('newEmp'); $('#pvKh').textContent = kh || '';
  $('#pvPos').textContent = pos || '—'; $('#pvDept').textContent = dept === '' ? '—' : t('d' + dept);
  const jd = $('#f-join').value ? new Date($('#f-join').value + 'T00:00:00') : null;
  $('#pvJoin').textContent = jd ? `${jd.getDate()} ${T.en.months[jd.getMonth()].slice(0, 3)} ${jd.getFullYear()}` : '—';
  let done = 0;
  $('#checklist').innerHTML = REQ.map(([id, k]) => { const ok = $('#' + id).value.trim() !== ''; if (ok) done++; return `<div class="${ok ? 'done' : ''}"><span class="ck">${ico('check', 'ico sm')}</span>${t(k)}</div>`; }).join('');
  $('#readyCt').textContent = `${done} / ${REQ.length}`;
  $('#accFields').style.display = $('#mkAcc').checked ? '' : 'none';
  $('#addTitle').textContent = t(editId ? 'editH' : 'addH'); $('#addSub').textContent = t(editId ? 'editP' : 'addP');
}
function setPreview(node, data) { // បង្ហាញរូបដែលទើបជ្រើស (មិនទាន់រក្សាទុក)
  node.innerHTML = ''; node.style.background = data ? `url("${data}") center/cover` : '';
  node.style.color = data ? 'transparent' : '';
}
function resetForm(x) {
  const v = x || {};
  const vals = [v.name_kh, v.name, v.phone, v.position, v.email, v.address, v.national_id, v.emergency_name, v.emergency_phone, v.dob, v.join_date || new Date().toLocaleDateString('en-CA')];
  TEXT.forEach((id, i) => { $('#' + id).value = vals[i] || ''; });
  $('#f-dept').value = v.department_id ? String(v.department_id - 1) : '';
  $$('input[name=g]')[v.gender === 'F' ? 1 : 0].checked = true;
  $('#f-type').selectedIndex = Math.max(0, TYPES.indexOf(v.employment_type));
  $$('input[name=s]')[Math.max(0, SCHED.indexOf(v.work_schedule))].checked = true;
  $('#f-er').selectedIndex = Math.max(0, REL.indexOf(v.emergency_relation));
  $('#f-id').value = $('#pvId').textContent = x ? code(x.id) : '—';
  $('#f-salary').value = v.base_salary ?? '';
  formPhoto = null; userTouched = false;
  [$('#addAv'), $('#pvAv')].forEach(n => { setPreview(n, ''); n.className = n.className.replace(/ ph-\d+/g, ''); if (x && photos.has(x.id)) { n.className += ' ph-' + x.id; n.textContent = ''; } });
  // គណនី login: ពេលបន្ថែមថ្មីប៉ុណ្ណោះ
  $('#accCard').hidden = !!x; $('#mkAcc').checked = !x;
  $('#f-user').value = ''; $('#f-pw').value = randomPw(); $('#f-role').selectedIndex = 0;
  renderAdd();
}
function startAdd() { editId = null; resetForm(); }
function startEdit(x) { editId = x.id; resetForm(x); go('add'); }
$('#f-en').addEventListener('input', e => { // ស្នើឈ្មោះអ្នកប្រើពីឈ្មោះឡាតាំង ("Chan Sokha" => sokha.chan)
  if (userTouched || editId) return;
  $('#f-user').value = e.target.value.trim().toLowerCase().split(/\s+/).reverse().join('.').replace(/[^a-z0-9._-]/g, '');
});
$('#f-user').addEventListener('input', () => { userTouched = true; });
$$('#v-add input,#v-add select,#v-add textarea').forEach(i => i.addEventListener('input', renderAdd));

async function saveEmployee() {
  const miss = REQ.find(([id]) => !$('#' + id).value.trim());
  if (miss) { toast('missing', null, true); $('#' + miss[0]).focus(); return; }
  const val = id => $('#' + id).value;
  const body = {
    name: val('f-en'), name_kh: val('f-kh'), phone: val('f-phone'), position: val('f-pos'), email: val('f-mail'), address: val('f-addr'),
    national_id: val('f-nid'), base_salary: val('f-salary'), dob: val('f-dob'), join_date: val('f-join'), department_id: Number(val('f-dept')) + 1,
    gender: $$('input[name=g]')[1].checked ? 'F' : 'M', employment_type: TYPES[$('#f-type').selectedIndex],
    work_schedule: SCHED[$$('input[name=s]').findIndex(r => r.checked)],
    emergency_name: val('f-ec'), emergency_phone: val('f-ep'), emergency_relation: REL[$('#f-er').selectedIndex],
  };
  let cred = null;
  if (!editId && $('#mkAcc').checked) {
    const u = val('f-user').trim();
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(u)) { toast('', L('Username: 3-30 characters (letters, numbers, . _ -)', 'ឈ្មោះអ្នកប្រើ ៣-៣០ តួ (អក្សរឡាតាំង លេខ . _ -)'), true); $('#f-user').focus(); return; }
    cred = { username: u, password: val('f-pw'), role: $('#f-role').selectedIndex ? 'admin' : 'employee' };
    body.account = cred;
  }
  $('#saveEmp').disabled = true;
  try {
    const saved = await api('/api/v2/employees' + (editId ? '/' + editId : ''), editId ? 'PUT' : 'POST', body);
    const empId = editId || saved.id;
    if (formPhoto !== null && (formPhoto || editId)) await sendPhoto(empId, formPhoto).catch(fail);
    editId = null; resetForm(); go('team'); await load(true); toast('saved');
    if (cred) showCred(cred.username, cred.password);
  } catch (e) { fail(e); }
  $('#saveEmp').disabled = false;
}

/* ---------- 10. ក្រុមតាមនាយកដ្ឋាន + ព័ត៌មានលម្អិត ---------- */
function renderTeams() {
  const cards = [0, 1, 2, 3, 4, 5, -1].map(d => {
    const list = E.filter(e => e.d === d);
    if (d === -1 && !list.length) return '';
    const here = list.filter(e => e.s === 'ok' || e.s === 'late').length;
    const title = d === -1 ? L('No department', 'គ្មាននាយកដ្ឋាន') : t('d' + d);
    return `<div class="card"><div class="card-h"><h2>${title}</h2><span class="hint grow">${list.length} ${L('people', 'នាក់')} · ${L('present', 'មកធ្វើការ')} ${here}</span></div>
      <div class="list" style="margin-top:12px">${list.map(e => `<div class="it" data-x="view" data-id="${e.num}" style="cursor:pointer">${person(e)}<span class="t"><b>${esc(e.pos[0]) || '—'}</b>${chip(e.s)}</span></div>`).join('')
        || `<div class="it empty">${L('No members yet', 'មិនទាន់មានសមាជិក')}</div>`}</div></div>`;
  }).join('');
  $('#v-teams').innerHTML = `<div style="display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));align-items:start">${cards}</div>`;
}
function showDetail(num) {
  const x = RAW.get(code(num)), e = E.find(v => v.num === num);
  if (!x || !e) return;
  const rows = [['ID', e.id], [t('lKh'), x.name_kh], [t('lPos'), x.position], [t('lDept'), t('d' + e.d)], [t('lPhone'), x.phone], [t('lMail'), x.email],
    [t('lGender'), x.gender && t(x.gender === 'F' ? 'gF' : 'gM')], [t('lDob'), x.dob], [t('lJoin'), x.join_date], [t('lType'), x.employment_type],
    [t('lSched'), x.work_schedule], [t('lNid'), x.national_id], [t('lAddr'), x.address],
    [t('secEmer'), [x.emergency_name, x.emergency_relation, x.emergency_phone].filter(Boolean).join(' · ')]];
  $('#m-emp .modal').innerHTML = `<div class="modal-h">${av(e, true)}<div><h3>${esc(x.name)}</h3><p>${chip(e.s)}</p></div></div>
    <dl class="kv">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v || '—')}</dd></div>`).join('')}</dl>
    <div class="modal-f"><button class="btn ghost" data-close>${L('Close', 'បិទ')}</button><button class="btn" data-x="edit" data-id="${num}">${t('editProf')}</button></div>`;
  openM('m-emp');
}

/* ---------- 11. វត្តមាន (តាមថ្ងៃ + របាយការណ៍ប្រចាំខែ) ---------- */
function drawAttendance() {
  if (!dash) return;
  const d = dayData || { date: dash.today, rows: dash.rows, dayOff: dash.dayOff };
  const isToday = d.date === dash.today;
  const month = reportMonth || dash.today.slice(0, 7);
  const rows = d.rows.map((r, i) => {
    const e = vmFromRow(r), s = STATE[r.state] || 'pending';
    let act = '';
    if (isToday) {
      if (!r.check_in && s !== 'leave') act += `<button class="btn sm" data-x="in" data-id="${r.id}">${t('bIn')}</button> `;
      if (r.check_in && !r.check_out) act += `<button class="btn ghost sm" data-x="out" data-id="${r.id}">${t('bOut')}</button> `;
      if (s === 'pending') act += `<button class="btn ghost sm" data-x="absent" data-id="${r.id}">${t('bAbsent')}</button> `;
      if (r.check_in || s === 'absent') act += `<button class="btn ghost sm" data-x="clear" data-id="${r.id}" title="${L('Remove today’s record', 'សម្អាតកំណត់ត្រាថ្ងៃនេះ')}">${t('bUndo')}</button>`;
    }
    const method = r.check_in_method === 'qr' ? t('mQr') : r.check_in_method === 'manual' ? t('mManual') : '—';
    return `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td>${person(e)}</td><td class="tnum">${hm5(r.check_in)}</td><td class="tnum">${hm5(r.check_out)} ${r.early ? `<span class="chip late" style="height:20px;font-size:11px">${L('Left early', 'ចេញមុន')}</span>` : ''}</td><td class="tnum">${r.hours ? r.hours + L(' h', ' ម៉ោង') : '—'}</td><td>${method}</td><td class="tnum">${r.check_in_dist != null ? r.check_in_dist + ' m' : '—'}</td><td>${chip(s)}</td><td class="r">${act}</td></tr>`;
  }).join('') || `<tr><td colspan="9" class="empty" style="text-align:center;padding:24px">${t('noRows')}</td></tr>`;
  const note = d.dayOff ? `<div class="banner info">${ico('cal')}${d.dayOff.name ? esc(lang === 'km' ? d.dayOff.name.kh : d.dayOff.name.en) : t(d.dayOff.reason === 'holiday' ? 'dayHoliday' : 'dayWeekend')}</div>` : '';
  const rp = report ? report.rows.map((r, i) => {
    const e = vmFromRow(r);
    return `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td>${person(e)}</td><td class="tnum">${r.workingDays}</td><td class="tnum">${r.present}</td><td class="tnum">${r.late}</td><td class="tnum">${r.onLeave}</td><td class="tnum">${r.absent}</td><td class="tnum">${r.hours}</td><td class="tnum">${r.early || 0}</td><td class="tnum">${r.missedOut || 0}</td><td class="tnum">${r.rate === null ? '—' : r.rate + '%'}</td></tr>`;
  }).join('') || `<tr><td colspan="11" class="empty" style="text-align:center;padding:24px">${t('noRows')}</td></tr>` : '<tr><td colspan="11" class="empty" style="text-align:center;padding:24px">…</td></tr>';
  $('#v-attendance').innerHTML = `<div class="page-head"><div><h2>${t('t_attendance')}</h2><p>${isToday ? '' : t('histNote')}</p></div>
      <div class="actions"><label class="row-flex"><span class="help">${t('dateLbl')}</span><input class="inp" type="date" id="attDate" value="${d.date}" max="${dash.today}" style="width:160px"></label>
      <button class="btn ghost" data-x="today">${t('today')}</button><button class="btn ghost" data-x="exportday">${ico('dl')}<span>${t('exportDay')}</span></button></div></div>
    ${note}
    <div class="card"><div class="tbl-wrap"><table><thead><tr><th>${t('thNo')}</th><th>${t('thEmp')}</th><th>${t('thIn')}</th><th>${t('thOut')}</th><th>${L('Hours', 'ម៉ោងធ្វើការ')}</th><th>${t('thMethod')}</th><th>${t('thDist')}</th><th>${t('thStatus')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>
    <div class="page-head" style="margin-top:8px"><div><h2 style="font-size:18px">${t('rpH')}</h2></div>
      <div class="actions"><input class="inp" type="month" id="rpMonth" value="${month}" max="${dash.today.slice(0, 7)}" style="width:170px"><a class="btn ghost" href="/api/reports/monthly?month=${month}&format=csv">${ico('dl')}<span>${t('rpDl')}</span></a></div></div>
    <div class="card"><div class="tbl-wrap"><table><thead><tr><th>${t('thNo')}</th><th>${t('thEmp')}</th><th>${t('thWork')}</th><th>${t('thOnTime')}</th><th>${t('thLateC')}</th><th>${t('thLeaveC')}</th><th>${t('thAbs')}</th><th>${L('Hours', 'ម៉ោង')}</th><th>${L('Left early', 'ចេញមុន')}</th><th>${L('No out', 'គ្មានចេញ')}</th><th>${t('thRate')}</th></tr></thead><tbody>${rp}</tbody></table></div></div>`;
}
async function loadDay(date) { attDate = date === dash.today ? '' : date; await load(true); }
async function loadReport(month) {
  reportMonth = month;
  try { report = await api('/api/reports/monthly?month=' + month); } catch (e) { fail(e); }
  withForms(drawAttendance);
}
function exportDay() {
  const d = dayData || { date: dash.today, rows: dash.rows };
  saveCsv(`attendance-${d.date}.csv`, ['ID', 'Name', 'Name (Khmer)', 'Check-in', 'Check-out', 'Method', 'Distance (m)', 'Status'],
    d.rows.map(r => [code(r.id), r.name, r.name_kh, hm5(r.check_in), hm5(r.check_out), r.check_in_method || '', r.check_in_dist ?? '', r.state]));
}
function exportEmployees() {
  saveCsv(`employees-${dash ? dash.today : ymd(new Date())}.csv`, ['ID', 'Name', 'Name (Khmer)', 'Position', 'Department', 'Phone', 'Joined', 'Schedule'],
    E.map(e => [e.id, e.en, e.kh, e.pos[0], e.d >= 0 ? T.en['d' + e.d] : '', e.ph === '—' ? '' : e.ph, e.j === '—' ? '' : e.j, (RAW.get(e.id) || {}).work_schedule || '']));
}

/* ---------- 12. ច្បាប់ ---------- */
function drawLeave() {
  const list = leaves.filter(l => (leaveFilter === 'all' || l.status === leaveFilter) && (leaveTypeF === 'all' || l.leave_type === leaveTypeF));
  const stName = { Pending: t('lvPending'), Approved: t('lvApproved'), Rejected: t('lvRejected') };
  const stCls = { Pending: 'late', Approved: 'ok', Rejected: 'absent' };
  const today = dash ? dash.today : ymd(new Date());
  const row = (l, i) => `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td>${esc(l.name)}</td><td>${leaveName(l.leave_type)}</td><td class="tnum">${l.start_date} → ${l.end_date}</td><td class="tnum">${l.days ?? '—'}${l.half_day ? ' ' + l.half_day : ''}${l.doc ? ` <a target="_blank" rel="noopener" href="/api/leave-docs/${encodeURIComponent(l.doc)}" title="${L('Medical certificate', 'លិខិតពេទ្យ')}">${ico('eye')}</a>` : ''}</td><td>${esc(l.reason || '')}${l.guarantor_name ? `<br><small style="color:var(--muted)">🤝 ${esc(l.guarantor_name)}${l.guarantor_phone ? ' · ' + esc(l.guarantor_phone) : ''}${l.handover_to ? ' · ' + esc(l.handover_to) : ''}</small>` : ''}</td>
    <td><span class="chip ${stCls[l.status]}">${stName[l.status]}</span></td>
    <td class="r"><span class="row-act">${l.status === 'Pending' ? `<button class="btn sm" data-x="approve" data-id="${l.id}">${t('approve')}</button> <button class="btn ghost sm" data-x="reject" data-id="${l.id}">${t('reject')}</button>` : ''}
      <button class="mini del" data-x="lvdel" data-id="${l.id}" aria-label="${t('delOk')}" title="${t('delOk')}">${ico('trash')}</button></span></td></tr>`;
  $('#v-leave').innerHTML = `<div class="page-head"><div><h2>${t('t_leave')}</h2><p>${t('s_leave')}</p></div></div>
    <div class="card"><div class="toolbar">
      <select class="sel" id="lv-e">${E.map(e => `<option value="${e.num}">${esc(nameOf(e))}</option>`).join('')}</select>
      <select class="sel" id="lv-t">${['Annual', 'Sick', 'Special', 'Unpaid', 'Wedding', 'Maternity', 'Bereavement', 'Other'].map(x => `<option value="${x}">${leaveName(x)}</option>`).join('')}</select>
      <input class="inp" style="width:160px" type="date" id="lv-a" value="${today}"><input class="inp" style="width:160px" type="date" id="lv-b" value="${today}">
      <select class="sel" id="lv-h" title="${L('Half day (single date only)', 'កន្លះថ្ងៃ (តែមួយថ្ងៃ)')}"><option value="">${L('Full day', 'ពេញថ្ងៃ')}</option><option value="AM">${L('Morning', 'ព្រឹក')}</option><option value="PM">${L('Afternoon', 'រសៀល')}</option></select>
      <input class="inp" style="width:220px;flex:1" id="lv-r" maxlength="200" placeholder="${t('phReason')}"><button class="btn" data-x="leave">${t('lvReq')}</button></div></div>
    <div class="card"><div class="toolbar"><div class="seg">${['all', 'Pending', 'Approved', 'Rejected'].map(f => `<button class="${leaveFilter === f ? 'on' : ''}" data-x="lvfilter" data-id="${f}">${f === 'all' ? t('lvAll') : stName[f]}</button>`).join('')}</div>
      <div class="seg" title="${L('Leave type', 'ប្រភេទច្បាប់')}">${['all', 'Annual', 'Sick', 'Special', 'Maternity', 'Unpaid', 'Other'].map(f => `<button class="${leaveTypeF === f ? 'on' : ''}" data-x="lvtype" data-id="${f}">${f === 'all' ? L('All types', 'គ្រប់ប្រភេទ') : leaveName(f)}</button>`).join('')}</div></div>
      <div class="tbl-wrap"><table><thead><tr><th>${t('thNo')}</th><th>${t('thEmp')}</th><th>${t('thType')}</th><th>${t('thDates')}</th><th>${L('Days', 'ថ្ងៃ')}</th><th>${t('thReason')}</th><th>${t('thStatus')}</th><th></th></tr></thead>
      <tbody>${list.map(row).join('') || `<tr><td colspan="8" class="empty" style="text-align:center;padding:24px">${t('noRows')}</td></tr>`}</tbody></table></div></div>
    <div class="card" style="margin-top:16px"><div class="card-h" style="padding-bottom:14px"><h2>${L('Annual leave balances', 'សមតុល្យច្បាប់ប្រចាំឆ្នាំ')} ${leaveBal ? leaveBal.year : ''}</h2><span class="hint grow">${L('Default', 'លំនាំដើម')} ${leaveBal ? leaveBal.defaultDays : 18} ${L('days (+1 per 3 years of service) · special 7 days · maternity 90 days', 'ថ្ងៃ (+១ ថ្ងៃរៀងរាល់ ៣ ឆ្នាំ) · ពិសេស ៧ ថ្ងៃ · លំហែមាតុភាព ៩០ ថ្ងៃ')} · ${L('edit a number and press Save', 'កែលេខ រួចចុចរក្សាទុក')}</span></div>
      <div class="tbl-wrap"><table style="min-width:700px"><thead><tr><th>#</th><th>${t('thEmp')}</th><th>${L('Allowance', 'ថ្ងៃអនុញ្ញាត')}</th><th>${L('Used', 'បានប្រើ')}</th><th>${L('Pending', 'រង់ចាំ')}</th><th>${L('Remaining', 'នៅសល់')}</th><th>${L('Special left', 'ពិសេសនៅសល់')}</th><th>${L('Sick used', 'ឈឺបានប្រើ')}</th><th></th></tr></thead>
      <tbody>${(leaveBal ? leaveBal.rows : []).map((r, i) => `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td><b>${esc(lang === 'km' ? r.name_kh || r.name : r.name)}</b></td>
        <td><input class="inp" type="number" min="0" max="120" step="0.5" id="bal-${r.employee_id}" value="${r.total}" style="width:90px"></td>
        <td class="tnum">${r.approved}</td><td class="tnum">${r.pending}</td><td class="tnum"><b>${r.remaining}</b>${r.bonus ? ` <small style="color:var(--muted)">(+${r.bonus} ${L('seniority', 'អតីតភាព')})</small>` : ''}</td><td class="tnum">${r.special ? r.special.remaining + ' / ' + r.special.total : '—'}</td><td class="tnum">${r.sickUsed}</td>
        <td class="r"><button class="btn ghost sm" data-x="balsave" data-id="${r.employee_id}">${L('Save', 'រក្សាទុក')}</button></td></tr>`).join('') || `<tr><td colspan="9" class="empty" style="text-align:center;padding:24px">—</td></tr>`}</tbody></table></div></div>`;
}

/* ---------- 13. គណនី ---------- */
function renderAcc() {
  const q = accQ.toLowerCase();
  const emp = id => E.find(e => e.num === id);
  $('#accRows').innerHTML = users.filter(u => (accF === 'all' || u.role === accF) && u.username.toLowerCase().includes(q)).map((u, i) => {
    const e = emp(u.employee_id);
    return `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td><b>${esc(u.username)}</b>${u.id === me.id ? ` <span class="chip plain" style="height:20px;font-size:11px;margin-left:4px">${t('you')}</span>` : ''}</td>
      <td>${u.role === 'admin' ? `<span class="chip role">${t('roleAdm')}</span>` : `<span class="chip plain">${t('roleEmp')}</span>`}</td>
      <td>${e ? esc(nameOf(e)) : '—'}</td><td class="tnum">${u.last_login_at || '—'}</td>
      <td>${u.status === 'locked' ? `<span class="chip absent">${t('locked')}</span>` : u.must_change_password ? `<span class="chip late">${t('mustCh')}</span>` : `<span class="chip ok">${t('st_active')}</span>`}</td>
      <td class="r"><span class="row-act">${u.status === 'locked' ? `<button class="mini" data-x="unlock" data-id="${u.id}" aria-label="${t('unlock')}" title="${t('unlock')}" style="color:var(--accent-ink)">${ico('unlock')}</button>` : ''}
        <button class="mini" data-x="reset" data-id="${u.id}" aria-label="${t('reset')}" title="${t('reset')}">${ico('key')}</button>
        ${u.id === me.id ? '' : `<button class="mini del" data-x="deluser" data-id="${u.id}" aria-label="${t('delOk')}" title="${t('delOk')}">${ico('trash')}</button>`}</span></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="empty" style="text-align:center;padding:24px">—</td></tr>';
  $('#accCount').textContent = users.length;
  const week = users.filter(u => u.last_login_at && Date.now() - new Date(u.last_login_at.replace(' ', 'T')) < 7 * 864e5).length;
  const nums = [users.length, users.filter(u => u.role === 'admin').length, week, users.filter(u => u.status === 'locked').length];
  $$('#v-accounts .mini-stats .stat').forEach((c, i) => {
    $('.num b', c).textContent = nums[i];
    const sp = $('.num span.tnum', c); if (sp) sp.textContent = '/ ' + users.length;
  });
  const noLogin = E.filter(e => !users.some(u => u.employee_id === e.num)).length;
  setDyn('aTotalF', `${noLogin} employee(s) have no login yet`, `${noLogin} នាក់មិនទាន់មានគណនី`);
  setDyn('aAdmF', '', ''); setDyn('aActiveF', 'Signed in at least once in 7 days', 'បានចូលយ៉ាងតិចម្តងក្នុង ៧ ថ្ងៃ');
  setDyn('aLockedF', 'Too many failed attempts', 'ព្យាយាមខុសច្រើនដង');
}
function prepAccountModal() {
  const free = E.filter(e => !users.some(u => u.employee_id === e.num));
  $('#a-emp').innerHTML = '<option value="">—</option>' + free.map(e => `<option value="${e.num}">${esc(nameOf(e))} · ${esc(e.pos[0])}</option>`).join('');
  $('#a-user').value = ''; $('#a-pw').value = randomPw(); $('#a-role').selectedIndex = 0;
}


/* ---------- 15. សកម្មភាព (Activity log) ---------- */
let ot = [], otF = 'all', otQ = '', leaveBal = null, audit = [], actTab = 'login', pay = null, payMonth = '', payHide = false;
let accTab = 'users';
let actF = 'all', actQ = '', actR = 'all', actN = 25;
const devOf = ua => { ua = ua || ''; if (!ua) return '—';
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : L('Browser', 'កម្មវិធីរុករក');
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return o ? `${b} · ${o}` : b; };
const actDay = a => String(a.created_at).replace('T', ' ').slice(0, 10);
const actWhen = a => String(a.created_at).replace('T', ' ').slice(0, 19);
const EV = { login: ['check', 'ok', () => L('Signed in', 'ចូលប្រើ')], failed: ['alert', 'absent', () => L('Failed sign-in', 'ចូលខុស')],
  password_change: ['lock', 'late', () => L('Password changed', 'ប្តូរពាក្យសម្ងាត់')], created: ['plus', 'plain', () => L('Account created', 'បង្កើតគណនី')] };
function actRows() {
  const day = dash ? dash.today : ymd(new Date()), q = actQ.toLowerCase();
  const from = actR === 'today' ? day : actR === '7d' ? ymd(new Date(Date.now() - 6 * 864e5)) : '';
  return (activity || []).filter(a => (actF === 'all' || a.action === actF) && (!from || actDay(a) >= from)
    && (!q || (a.username + ' ' + (a.ip || '')).toLowerCase().includes(q)));
}
function fillAct() {
  if (!$('#actRows')) return;
  if (actTab === 'audit') return renderAudit();
  const all = actRows(), rows = all.slice(0, actN);
  const failCount = {}; (activity || []).forEach(a => { if (a.action === 'failed') failCount[a.username] = (failCount[a.username] || 0) + 1; });
  $('#actRows').innerHTML = rows.map((a, i) => { const [ic, c, lb] = EV[a.action] || EV.login;
    const sus = a.action === 'failed' && failCount[a.username] >= 3 ? ` <span class="chip absent" style="height:20px;font-size:11px">${L('Repeated', 'ច្រើនដង')}</span>` : '';
    return `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td class="tnum">${esc(actWhen(a))}</td><td><b>${esc(a.username)}</b></td>
      <td>${a.role === 'admin' ? `<span class="chip role">${t('roleAdm')}</span>` : `<span class="chip plain">${t('roleEmp')}</span>`}</td>
      <td><span class="chip ${c}">${lb()}</span>${sus}</td><td class="tnum">${esc(a.ip || '—')}</td><td>${esc(devOf(a.ua))}</td></tr>`; }).join('')
    || `<tr><td colspan="7" class="empty" style="text-align:center;padding:28px">${L('No activity found', 'រកមិនឃើញសកម្មភាព')}</td></tr>`;
  $('#actCount').textContent = L(`Showing ${rows.length} of ${all.length}`, `បង្ហាញ ${rows.length} ក្នុងចំណោម ${all.length}`);
  $('#actMore').style.display = all.length > rows.length ? '' : 'none';
}
const AUD = {
  'leave.approve': ['Approved leave', 'អនុម័តច្បាប់'], 'leave.reject': ['Rejected leave', 'បដិសេធច្បាប់'], 'leave.delete': ['Deleted leave', 'លុបច្បាប់'], 'leave.add': ['Added leave', 'បន្ថែមច្បាប់'], 'leave.balance': ['Changed leave balance', 'ប្តូរសមតុល្យច្បាប់'],
  'overtime.approve': ['Approved overtime', 'អនុម័តថែមម៉ោង'], 'overtime.reject': ['Rejected overtime', 'បដិសេធថែមម៉ោង'], 'overtime.delete': ['Deleted overtime', 'លុបថែមម៉ោង'], 'overtime.add': ['Added overtime', 'បន្ថែមថែមម៉ោង'],
  'attendance.check-in': ['Manual check-in', 'ចុះចូលដោយដៃ'], 'attendance.check-out': ['Manual check-out', 'ចុះចេញដោយដៃ'], 'attendance.absent': ['Marked absent', 'កត់អវត្តមាន'], 'attendance.clear': ['Cleared attendance', 'សម្អាតវត្តមាន'], 'attendance.review': ['Reviewed check-in', 'ពិនិត្យវត្តមាន'], 'attendance.delete': ['Deleted attendance record', 'លុបកំណត់ត្រាវត្តមាន'],
  'scanlog.delete': ['Deleted scan log', 'លុបកំណត់ត្រាស្កេន'], 'office.update': ['Changed office settings', 'ប្តូរការកំណត់ការិយាល័យ'], 'office.qr': ['Regenerated QR', 'បង្កើត QR ថ្មី'],
  'account.create': ['Created account', 'បង្កើតគណនី'], 'account.reset': ['Reset password', 'កំណត់ពាក្យសម្ងាត់ឡើងវិញ'], 'account.delete': ['Deleted account', 'លុបគណនី'], 'account.unlock': ['Unlocked account', 'ដោះសោគណនី'],
  'employee.create': ['Added employee', 'បន្ថែមបុគ្គលិក'], 'employee.update': ['Edited employee', 'កែបុគ្គលិក'], 'employee.remove': ['Removed employee', 'ដកបុគ្គលិក'], 'employee.restore': ['Restored employee', 'ស្តារបុគ្គលិក'], 'employee.photo': ['Changed photo', 'ប្តូររូបថត'],
  'calendar.add': ['Added calendar item', 'បន្ថែមប្រតិទិន'], 'calendar.delete': ['Deleted calendar item', 'លុបប្រតិទិន'], 'payroll.view': ['Viewed payroll', 'មើលប្រាក់ខែ'], 'payroll.export': ['Exported payroll', 'ទាញយកប្រាក់ខែ'], other: ['Other change', 'ការកែផ្សេង'] };
function renderAudit() {
  const q = actQ.toLowerCase(), rows = (audit || []).filter(a => !q || (a.username + ' ' + a.action + ' ' + (a.target || '') + ' ' + (AUD[a.action] || [''])[0]).toLowerCase().includes(q)).slice(0, actN);
  $('#actRows').innerHTML = rows.map((a, i) => { const lb = AUD[a.action] || [a.action, a.action];
    return `<tr><td class="tnum" style="color:var(--muted);width:44px">${i + 1}</td><td class="tnum">${esc(actWhen(a))}</td><td><b>${esc(a.username)}</b></td><td><span class="chip ${/delete|remove|reject|reset/.test(a.action) ? 'late' : /payroll/.test(a.action) ? 'role' : 'plain'}">${esc(L(lb[0], lb[1]))}</span></td><td>${esc(a.target || '—')}</td><td>${esc(a.detail || '')}</td><td class="tnum">${esc(a.ip || '—')}</td></tr>`; }).join('')
    || `<tr><td colspan="7" class="empty" style="text-align:center;padding:28px">${L('No activity found', 'រកមិនឃើញសកម្មភាព')}</td></tr>`;
  $('#actCount').textContent = L(`Showing ${rows.length} of ${(audit || []).length}`, `បង្ហាញ ${rows.length} ក្នុងចំណោម ${(audit || []).length}`);
  $('#actMore').style.display = (audit || []).length > rows.length ? '' : 'none';
}
function applyAccTab() {
  const tabs = [['users', L('Accounts', 'គណនី')], ['login', L('Sign-ins', 'ការចូលប្រើ')], ['audit', L('Admin actions', 'សកម្មភាព Admin')]];
  const bar = $('#accTabs'); if (!bar) return;
  bar.innerHTML = tabs.map(([k, n]) => `<button class="${accTab === k ? 'on' : ''}" data-x="acctab" data-id="${k}">${n}</button>`).join('');
  $('#accUsers').style.display = accTab === 'users' ? '' : 'none';
  $('#accAct').style.display = accTab === 'users' ? '' : 'none';
  $('#v-activity').style.display = accTab === 'users' ? 'none' : '';
  if (accTab !== 'users') { actTab = accTab; renderActivity(); }
}
function renderActivity() {
  const v = $('#v-activity'); if (!v) return;
  const day = dash ? dash.today : ymd(new Date()), list = activity || [];
  const today = list.filter(a => actDay(a) === day);
  const stat = (ic, cls, lb, n, ft) => `<div class="card stat"><div class="top"><span class="ic ${cls}">${ico(ic, 'ico')}</span><span>${lb}</span></div><div class="num"><b class="tnum">${n}</b></div><div class="foot">${ft}</div></div>`;
  const users24 = new Set(list.filter(a => a.action === 'login' && Date.now() - new Date(String(a.created_at).replace(' ', 'T')) < 864e5).map(a => a.username)).size;
  v.innerHTML = `<div style="display:flex;justify-content:flex-end"><button class="btn ghost" data-x="actcsv">${ico('dl')}<span>${L('Export CSV', 'ទាញយក CSV')}</span></button></div>
    ${actTab === 'audit' ? '' : `<div class="act-stats">
      ${stat('check', '', L('Sign-ins today', 'ចូលប្រើថ្ងៃនេះ'), today.filter(a => a.action === 'login').length, L('Successful', 'ជោគជ័យ'))}
      ${stat('alert', 'd', L('Failed today', 'ចូលខុសថ្ងៃនេះ'), today.filter(a => a.action === 'failed').length, L('Wrong password attempts', 'ព្យាយាមខុសពាក្យសម្ងាត់'))}
      ${stat('users', '', L('Active users (24h)', 'អ្នកប្រើសកម្ម (២៤ម៉ោង)'), users24, L('Signed in at least once', 'បានចូលយ៉ាងតិចម្តង'))}
      ${stat('lock', 'd', L('Locked accounts', 'គណនីជាប់សោ'), users.filter(u => u.status === 'locked').length, L('Need an admin to unlock', 'ត្រូវការ admin ដោះសោ'))}
    </div>`}
    <div class="card"><div class="toolbar">
      <label class="search">${ico('search')}<input id="actSearch" placeholder="${L('Search username or IP', 'ស្វែងរកឈ្មោះគណនី ឬ IP')}" value="${esc(actQ)}"></label>
      ${actTab === 'audit' ? '' : `<div class="seg">${[['all', L('All', 'ទាំងអស់')], ['login', L('Sign-ins', 'ចូលប្រើ')], ['failed', L('Failed', 'ចូលខុស')], ['password_change', L('Password', 'ពាក្យសម្ងាត់')], ['created', L('New', 'ថ្មី')]].map(([k, n]) => `<button class="${actF === k ? 'on' : ''}" data-x="actf" data-id="${k}">${n}</button>`).join('')}</div>
      <div class="seg">${[['today', L('Today', 'ថ្ងៃនេះ')], ['7d', L('7 days', '៧ថ្ងៃ')], ['all', L('All time', 'ទាំងអស់')]].map(([k, n]) => `<button class="${actR === k ? 'on' : ''}" data-x="actr" data-id="${k}">${n}</button>`).join('')}</div>`}
    </div>
    <div class="tbl-wrap"><table style="min-width:720px"><thead><tr><th>#</th><th>${L('Time', 'ពេលវេលា')}</th><th>${L('User', 'គណនី')}</th>${actTab === 'audit' ? `<th>${L('Action', 'សកម្មភាព')}</th><th>${L('Target', 'គោលដៅ')}</th><th>${L('Detail', 'ព័ត៌មាន')}</th><th>IP</th>` : `<th>${t('lRole')}</th><th>${L('Event', 'ព្រឹត្តិការណ៍')}</th><th>IP</th><th>${L('Device', 'ឧបករណ៍')}</th>`}</tr></thead><tbody id="actRows"></tbody></table></div>
    <div class="tbl-foot"><span id="actCount"></span><button class="btn ghost sm" id="actMore" data-x="actmore" style="margin-left:auto">${L('Show more', 'បង្ហាញបន្ថែម')}</button></div></div>`;
  $('#actSearch').oninput = e => { actQ = e.target.value; actN = 25; fillAct(); };
  fillAct();
}
function exportActivity() {
  if (actTab === 'audit') return saveCsv(`audit-${dash ? dash.today : ymd(new Date())}.csv`, ['Time', 'Admin', 'Action', 'Target', 'Detail', 'IP'], (audit || []).map(a => [actWhen(a), a.username, a.action, a.target || '', a.detail || '', a.ip || '']));
  saveCsv(`activity-${dash ? dash.today : ymd(new Date())}.csv`, ['Time', 'User', 'Role', 'Event', 'IP', 'Device'],
    actRows().map(a => [actWhen(a), a.username, a.role || '', (EV[a.action] || EV.login)[2](), a.ip || '', devOf(a.ua)]));
}

/* ---------- 17. ថែមម៉ោង (Overtime) ---------- */
const otEnd = s => { const m = /-(\d\d:\d\d)$/.exec(s || ''); return m ? m[1] : null; };
const otOk = r => { // បានចេញពិតប្រាកដយឺតគ្រប់ម៉ោងដែលស្នើ (អត់ធ្មត់ ១៥ នាទី)?
  const end = otEnd(r.work_schedule); if (!end || !r.check_out) return null;
  const min = x => { const [h, m] = String(x).split(':'); return h * 60 + +m; };
  return min(r.check_out) + 15 >= min(end) + r.hours * 60; };
const otStName = { Pending: () => t('lvPending'), Approved: () => t('lvApproved'), Rejected: () => t('lvRejected') };
const otStCls = { Pending: 'late', Approved: 'ok', Rejected: 'absent' };
function drawOvertime() {
  const v = $('#v-overtime'); if (!v) return;
  const month = (dash ? dash.today : ymd(new Date())).slice(0, 7), q = otQ.toLowerCase();
  const mine = ot.filter(r => String(r.work_date).slice(0, 7) === month);
  const appr = mine.filter(r => r.status === 'Approved');
  const hrs = appr.reduce((s, r) => s + Number(r.hours), 0), wt = appr.reduce((s, r) => s + Number(r.hours) * r.rate, 0);
  const pend = ot.filter(r => r.status === 'Pending').length;
  const list = ot.filter(r => (otF === 'all' || r.status === otF) && (!q || r.name.toLowerCase().includes(q)));
  const stat = (ic, cls, lb, n, ft) => `<div class="card stat"><div class="top"><span class="ic ${cls}">${ico(ic, 'ico')}</span><span>${lb}</span></div><div class="num"><b class="tnum">${n}</b></div><div class="foot">${ft}</div></div>`;
  const today = dash ? dash.today : ymd(new Date());
  v.innerHTML = `<div class="page-head"><div><h2>${t('t_overtime')}</h2><p>${t('s_overtime')}</p></div>
      <div class="actions"><button class="btn ghost" data-x="otcsv">${ico('dl')}<span>${L('Export this month', 'ទាញយកខែនេះ')}</span></button></div></div>
    <div class="act-stats">
      ${stat('clock', 'w', L('Waiting approval', 'រង់ចាំអនុម័ត'), pend, L('Requests to review', 'សំណើត្រូវពិនិត្យ'))}
      ${stat('check', '', L('Approved hours (month)', 'ម៉ោងអនុម័ត (ខែនេះ)'), hrs, L('Real hours', 'ម៉ោងពិត'))}
      ${stat('users', '', L('Staff with overtime', 'បុគ្គលិកថែមម៉ោង'), new Set(appr.map(r => r.employee_id)).size, L('This month', 'ខែនេះ'))}
      ${stat('dl', '', L('Pay-weighted hours', 'ម៉ោងគណនាប្រាក់'), wt, L('Weekday ×1.5 · day off/holiday ×2', 'ថ្ងៃធម្មតា ×1.5 · ថ្ងៃឈប់/បុណ្យ ×2'))}
    </div>
    <div class="card"><div class="toolbar">
      <select class="sel" id="ot-e">${E.map(e => `<option value="${e.num}">${esc(nameOf(e))}</option>`).join('')}</select>
      <input class="inp" style="width:160px" type="date" id="ot-d" value="${today}">
      <select class="sel" id="ot-h">${[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map(x => `<option value="${x}"${x === 2 ? ' selected' : ''}>${x} ${L('h', 'ម៉ោង')}</option>`).join('')}</select>
      <input class="inp" style="width:220px;flex:1" id="ot-r" maxlength="200" placeholder="${L('Reason / task', 'មូលហេតុ / កិច្ចការ')}"><button class="btn" data-x="otadd">${L('Add overtime', 'បន្ថែមថែមម៉ោង')}</button></div></div>
    <div class="card"><div class="toolbar">
      <label class="search">${ico('search')}<input id="otSearch" placeholder="${L('Search employee', 'ស្វែងរកបុគ្គលិក')}" value="${esc(otQ)}"></label>
      <div class="seg">${['all', 'Pending', 'Approved', 'Rejected'].map(f => `<button class="${otF === f ? 'on' : ''}" data-x="otf" data-id="${f}">${f === 'all' ? t('fAll') : otStName[f]()}</button>`).join('')}</div></div>
      <div class="tbl-wrap"><table style="min-width:860px"><thead><tr><th>#</th><th>${t('thEmp')}</th><th>${L('Date', 'ថ្ងៃ')}</th><th>${L('Shift end → Out', 'ចេញវេន → ចេញពិត')}</th><th>${L('Hours', 'ម៉ោង')}</th><th>${L('Rate', 'អត្រា')}</th><th>${t('thReason')}</th><th>${t('thStatus')}</th><th></th></tr></thead><tbody id="otRows">
      ${list.map((r, n) => { const ok = otOk(r);
        return `<tr><td class="tnum" style="color:var(--muted);width:44px">${n + 1}</td><td><b>${esc(r.name)}</b></td><td class="tnum">${esc(String(r.work_date).slice(0, 10))}</td>
        <td class="tnum">${esc(otEnd(r.work_schedule) || '—')} → ${esc(hm5(r.check_out))} ${ok === null ? '' : ok ? `<span class="chip ok" style="height:20px;font-size:11px">${L('Verified', 'ត្រូវគ្នា')}</span>` : `<span class="chip late" style="height:20px;font-size:11px">${L('Left earlier', 'ចេញមុន')}</span>`}</td>
        <td class="tnum">${r.hours}</td><td class="tnum">×${r.rate}</td><td>${esc(r.reason || '')}</td>
        <td><span class="chip ${otStCls[r.status]}">${otStName[r.status]()}</span></td>
        <td class="r"><span class="row-act">${r.status === 'Pending' ? `<button class="btn sm" data-x="otok" data-id="${r.id}">${t('approve')}</button> <button class="btn ghost sm" data-x="otno" data-id="${r.id}">${t('reject')}</button>` : ''}<button class="mini del" data-x="otdel" data-id="${r.id}" aria-label="${t('delOk')}" title="${t('delOk')}">${ico('trash')}</button></span></td></tr>`; }).join('')
        || `<tr><td colspan="9" class="empty" style="text-align:center;padding:28px">${t('noRows')}</td></tr>`}
      </tbody></table></div></div>`;
  $('#otSearch').oninput = e => { otQ = e.target.value; drawOvertime(); const i2 = $('#otSearch'); i2.focus(); i2.setSelectionRange(otQ.length, otQ.length); };
  const c = $('#otCount'); if (c) { c.textContent = pend; c.hidden = !pend; }
}
function exportOvertime() {
  const month = (dash ? dash.today : ymd(new Date())).slice(0, 7), by = new Map();
  ot.filter(r => r.status === 'Approved' && String(r.work_date).slice(0, 7) === month).forEach(r => {
    const x = by.get(r.employee_id) || { name: r.name, h: 0, w: 0, d: 0 }; x.h += Number(r.hours); x.w += Number(r.hours) * r.rate; x.d++; by.set(r.employee_id, x); });
  saveCsv(`overtime-${month}.csv`, ['Name', 'Days', 'Approved hours', 'Pay-weighted hours'], [...by.values()].map(x => [x.name, x.d, x.h, x.w]));
}

/* ---------- 18. ប្រាក់ខែ (Payroll) ---------- */
const usd = n => n == null ? '—' : (payHide ? '••••' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
async function loadPayroll(month) {
  payMonth = month || (dash ? dash.today : ymd(new Date())).slice(0, 7);
  try { pay = await api('/api/payroll?month=' + payMonth); } catch (e) { fail(e); return; }
  drawPayroll();
}
function drawPayroll() {
  const v = $('#v-payroll'); if (!v) return;
  const p = pay, max = (dash ? dash.today : ymd(new Date())).slice(0, 7);
  const stat = (ic, cls, lb, n, ft) => `<div class="card stat"><div class="top"><span class="ic ${cls}">${ico(ic, 'ico')}</span><span>${lb}</span></div><div class="num"><b class="tnum">${n}</b></div><div class="foot">${ft}</div></div>`;
  v.innerHTML = `<div class="page-head"><div><h2>${t('t_payroll')}</h2><p>${t('s_payroll')}</p></div>
      <div class="actions"><input class="inp" type="month" id="payMonth" value="${payMonth}" max="${max}" style="width:170px">
      <button class="btn ghost" data-x="payhide">${ico(payHide ? 'eye' : 'lock')}<span>${payHide ? L('Show amounts', 'បង្ហាញចំនួនទឹកប្រាក់') : L('Hide amounts', 'លាក់ចំនួនទឹកប្រាក់')}</span></button>
      <a class="btn ghost" href="/api/payroll?month=${payMonth}&format=csv">${ico('dl')}<span>${L('Export CSV', 'ទាញយក CSV')}</span></a></div></div>
    ${p && p.partial ? `<div class="banner info">${ico('clock')}${L(`Month in progress: absences counted up to ${p.upTo}. Final figures after month end.`, `ខែកំពុងដំណើរការ៖ អវត្តមានរាប់ដល់ ${p.upTo}។ លេខចុងក្រោយបន្ទាប់ពីចប់ខែ។`)}</div>` : ''}
    ${p && p.totals.missingSalary ? `<div class="banner warn">${ico('alert')}${L(`${p.totals.missingSalary} employee(s) have no base salary. Set it in Employees > Edit.`, `បុគ្គលិក ${p.totals.missingSalary} នាក់មិនទាន់មានប្រាក់ខែគោល។ កំណត់ក្នុង បុគ្គលិក > កែ។`)}</div>` : ''}
    <div class="act-stats">
      ${stat('users', '', L('Base salaries', 'ប្រាក់ខែគោលសរុប'), p ? usd(p.totals.salary) : '…', `${p ? p.rows.length : 0} ${L('employees', 'នាក់')}`)}
      ${stat('alert', 'd', L('Deductions', 'ការកាត់សរុប'), p ? usd(p.totals.deduction) : '…', L('Absent + unpaid leave', 'អវត្តមាន + ច្បាប់គ្មានប្រាក់'))}
      ${stat('clock', 'w', L('Overtime pay', 'ប្រាក់ថែមម៉ោង'), p ? usd(p.totals.otPay) : '…', L('×1.5 weekday · ×2 day off', '×1.5 ថ្ងៃធម្មតា · ×2 ថ្ងៃឈប់'))}
      ${stat('check', '', L('Net to pay', 'សរុបត្រូវបើក'), p ? usd(p.totals.net) : '…', L('Before tax / NSSF', 'មុនពន្ធ / NSSF'))}
    </div>
    <div class="card"><div class="tbl-wrap"><table style="min-width:900px"><thead><tr><th>#</th><th>${t('thEmp')}</th><th>${L('Base salary', 'ប្រាក់ខែគោល')}</th><th>${L('Absent', 'អវត្តមាន')}</th><th>${L('Unpaid leave', 'ច្បាប់គ្មានប្រាក់')}</th><th>${L('Deduction', 'កាត់')}</th><th>${L('OT hours', 'ម៉ោងថែម')}</th><th>${L('OT pay', 'ប្រាក់ថែម')}</th><th>${L('Net pay', 'សរុបទទួល')}</th></tr></thead><tbody>
      ${p ? p.rows.map((r, n) => `<tr><td class="tnum" style="color:var(--muted);width:44px">${n + 1}</td><td><b>${esc(lang === 'km' ? r.name_kh || r.name : r.name)}</b><br><small style="color:var(--muted)">${esc(r.position || '')}</small></td>
        <td class="tnum">${usd(r.salary)}</td><td class="tnum">${r.absent}${r.notEmployed ? ` <small style="color:var(--muted)">(+${r.notEmployed} ${L('before joining', 'មុនចូល')})</small>` : ''}</td><td class="tnum">${r.unpaid}${r.maternity ? ` <small style="color:var(--muted)">(+${r.maternity} ${L('maternity, 50%', 'មាតុភាព ៥០%')})</small>` : ''}</td>
        <td class="tnum" style="color:var(--danger-ink)">${r.deduction ? '−' + usd(r.deduction) : usd(r.deduction)}</td><td class="tnum">${r.otHours}${r.otHours ? ` <small style="color:var(--muted)">(${r.otWeighted})</small>` : ''}</td><td class="tnum">${usd(r.otPay)}</td><td class="tnum"><b>${usd(r.net)}</b></td></tr>`).join('') || `<tr><td colspan="9" class="empty" style="text-align:center;padding:28px">${t('noRows')}</td></tr>` : `<tr><td colspan="9" class="empty" style="text-align:center;padding:28px">…</td></tr>`}
      </tbody></table></div></div>
    <p class="hint" style="margin:12px 4px">${L(`Daily pay = base salary ÷ ${p ? p.fullDays : '—'} working days this month · hourly = daily ÷ ${p ? p.hoursPerDay : 8} h. Tax and NSSF are not included.`, `ប្រាក់ក្នុងមួយថ្ងៃ = ប្រាក់ខែគោល ÷ ${p ? p.fullDays : '—'} ថ្ងៃធ្វើការក្នុងខែ · ម៉ោង = ថ្ងៃ ÷ ${p ? p.hoursPerDay : 8} ម៉ោង។ មិនរួមបញ្ចូលពន្ធ និង NSSF។`)}</p>`;
}

/* ---------- 16. ការជូនដំណឹង (Bell) ---------- */
const notifSeen = new Set(); let notifInit = false;
function notifItems() {
  const it = [];
  const rv = (reviewRows || []).filter(r => r.approval_status === 'pending');
  rv.forEach(r => it.push({ id: 'rv' + r.id, ic: 'cam', c: 'w', go: 'qr',
    t: r.flagged_no_qr ? L(`${r.name} checked in with a selfie (QR not working)`, `${r.name} ចុះវត្តមានដោយ selfie (QR មិនដើរ)`) : L(`${r.name} needs attendance review`, `${r.name} ត្រូវការពិនិត្យវត្តមាន`),
    s: `${String(r.work_date).slice(0, 10)} ${String(r.check_in || '').slice(0, 5)} · ${L('Tap to review', 'ចុចដើម្បីពិនិត្យ')}` }));
  const pl = leaves.filter(l => l.status === 'Pending').length;
  if (pl) it.push({ id: 'lv', ic: 'cal', c: '', go: 'leave', t: L(`${pl} leave request(s) waiting`, `មានសំណើច្បាប់ ${pl} រង់ចាំ`), s: L('Tap to review', 'ចុចដើម្បីពិនិត្យ') });
  const po = ot.filter(r => r.status === 'Pending').length;
  if (po) it.push({ id: 'ot', ic: 'clock', c: 'w', go: 'overtime', t: L(`${po} overtime request(s) waiting`, `មានសំណើថែមម៉ោង ${po} រង់ចាំ`), s: L('Tap to review', 'ចុចដើម្បីពិនិត្យ') });
  const lk = users.filter(u => u.status === 'locked').length;
  if (lk) it.push({ id: 'lk', ic: 'lock', c: 'd', go: 'accounts', t: L(`${lk} account(s) locked`, `គណនី ${lk} ជាប់សោ`), s: L('Too many failed attempts', 'ព្យាយាមខុសច្រើនដង') });
  const day = dash ? dash.today : ymd(new Date());
  const fl = (activity || []).filter(a => a.action === 'failed' && actDay(a) === day).length;
  if (fl >= 3) it.push({ id: 'fl' + fl, ic: 'alert', c: 'd', go: 'activity', t: L(`${fl} failed sign-ins today`, `ចូលខុស ${fl} ដងថ្ងៃនេះ`), s: L('Open activity log', 'បើកកំណត់ត្រាសកម្មភាព') });
  return it;
}
function renderNotif() {
  const items = notifItems();
  $('#bellBtn .dot').hidden = !items.length;
  const fresh = items.filter(x => !notifSeen.has(x.id)); items.forEach(x => notifSeen.add(x.id));
  if (notifInit) fresh.filter(x => x.id.startsWith('rv')).forEach(x => toast('', x.t));
  notifInit = true;
  const p = $('#notifPanel');
  p.innerHTML = `<h4><span>${L('Notifications', 'ការជូនដំណឹង')}</span><span style="color:var(--muted);font-weight:500">${items.length}</span></h4>`
    + (items.map(x => `<button class="ni" data-ng="${x.go}"><span class="pin ${x.c}">${ico(x.ic)}</span><span><b>${esc(x.t)}</b><small>${esc(x.s)}</small></span></button>`).join('')
      || `<div class="none">${L('You are all caught up', 'គ្មានការជូនដំណឹងថ្មី')}</div>`);
}

/* ---------- 14. QR ការិយាល័យ ---------- */
const warnText = w => (/localhost|computer/.test(w) ? L(w, 'តំណនេះដំណើរការតែលើកុំព្យូទ័រនេះ។ ដាក់ PUBLIC_URL ក្នុង .env ជាអាសយដ្ឋានដែលបុគ្គលិកបើកលើទូរស័ព្ទ។')
  : /HTTPS/.test(w) ? L(w, 'ទូរស័ព្ទចែករំលែកទីតាំងបានតែលើទំព័រ HTTPS។ សូមប្រើ https:// បើមិនដូច្នេះទេ ការចុះវត្តមាននឹងបរាជ័យ។') : w);
function drawQR() {
  const o = office || {};
  if (!o.url) { $('#v-qr').innerHTML = ''; return; }
  $('#v-qr').innerHTML = `<div class="page-head"><div><h2>${t('t_qr')}</h2><p>${t('s_qr')}</p></div></div>
    <div class="grid2">
      <div class="card card-b stack"><div class="qr-box">${o.svg || ''}</div>
        <div class="fld"><label for="of-url">${t('qrLink')}</label><input class="inp" id="of-url" readonly value="${esc(o.url)}"></div>
        ${o.warn ? `<div class="banner">${ico('alert')}<span>${esc(warnText(o.warn))}</span></div>` : ''}
        <div class="row-flex"><button class="btn" data-x="printqr">${t('qrPrint')}</button><button class="btn ghost" data-x="copylink">${t('qrCopy')}</button><button class="btn ghost" data-x="newqr">${t('qrNew')}</button></div></div>
      <div class="card card-b stack">
        ${o.configured ? `<span class="chip ok" style="align-self:flex-start">${t('qrSet')}</span>` : `<div class="banner">${ico('alert')}<span>${t('qrUnset')}</span></div>`}
        <p class="help">${t('qrHelp')}</p>
        <div class="fld"><label for="of-lat">${t('qrLat')}</label><input class="inp" id="of-lat" inputmode="decimal" value="${o.lat ?? ''}"></div>
        <div class="fld"><label for="of-lng">${t('qrLng')}</label><input class="inp" id="of-lng" inputmode="decimal" value="${o.lng ?? ''}"></div>
        <div class="fld"><label for="of-radius">${t('qrRad')}</label><input class="inp" id="of-radius" inputmode="numeric" value="${o.radius ?? 30}"></div>
        <label class="row-flex" style="gap:8px;align-items:center"><input type="checkbox" id="of-selfie" ${o.selfie ? 'checked' : ''}><span>${L('Require a selfie when checking in/out', 'តម្រូវឲ្យថតរូប selfie ពេលចុះវត្តមាន')}</span></label>
        <p class="help">${o.ipCheck ? L('Office Wi-Fi check is ON (OFFICE_IPS). Your current IP: ', 'ការឆែក Wi-Fi ការិយាល័យ បើក (OFFICE_IPS)។ IP បច្ចុប្បន្នរបស់អ្នក៖ ') : L('Office Wi-Fi check is OFF. Set OFFICE_IPS in .env to turn it on. Your current IP: ', 'ការឆែក Wi-Fi ការិយាល័យ បិទ។ ដាក់ OFFICE_IPS ក្នុង .env ដើម្បីបើក។ IP បច្ចុប្បន្នរបស់អ្នក៖ ')}<b>${esc(o.yourIp)}</b></p>
        <div class="row-flex"><button class="btn ghost" data-x="here">${ico('pin')}<span>${t('qrHere')}</span></button><button class="btn" data-x="saveoffice">${t('qrSave')}</button>
          ${o.configured ? `<a class="btn text" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${o.lat},${o.lng}">${t('qrMap')}</a>` : ''}</div></div>
    </div>
    <div class="card card-b" style="margin-top:16px"><h3 style="margin:0 0 4px">${L('Needs review', 'ត្រូវពិនិត្យ')}</h3>
      <p class="help" style="margin:0 0 10px">${L('Pending = not on office Wi-Fi. "No QR" = checked in with a selfie. Last 30 days.', 'Pending = មិនបានភ្ជាប់ Wi-Fi ការិយាល័យ។ "គ្មាន QR" = ចុះវត្តមានដោយ selfie។ ៣០ ថ្ងៃចុងក្រោយ។')}</p>
      <div class="tbl-wrap"><table style="min-width:700px"><thead><tr><th>#</th><th>${L('Date', 'ថ្ងៃ')}</th><th>${L('Employee', 'បុគ្គលិក')}</th><th>${L('Method', 'វិធី')}</th><th>${L('Status', 'ស្ថានភាព')}</th><th>IP</th><th>Selfie</th><th></th></tr></thead><tbody>
      ${(reviewRows || []).map((r, i) => `<tr><td class="tnum" style="color:var(--muted)">${i + 1}</td><td>${esc(String(r.work_date).slice(0, 10))}<br><small>${esc(String(r.check_in || '').slice(0, 5))}${r.check_out ? ' – ' + esc(String(r.check_out).slice(0, 5)) : ''}</small></td><td>${esc(r.name)}</td>
        <td>${r.flagged_no_qr ? `<span class="chip">${L('No QR', 'គ្មាន QR')}</span>` : 'QR'}</td>
        <td><span class="chip ${r.approval_status === 'approved' ? 'ok' : ''}">${esc(({ approved: L('Approved', 'បានយល់ព្រម'), pending: 'Pending', rejected: L('Rejected', 'បដិសេធ') })[r.approval_status] || r.approval_status)}</span></td>
        <td>${esc(r.ip || '—')}</td>
        <td>${r.selfie ? `<a target="_blank" rel="noopener" href="/api/selfies/${encodeURIComponent(r.selfie)}">${L('View', 'មើល')}</a>` : '—'}</td>
        <td><span class="row-act">${r.approval_status === 'rejected' ? '' : `${r.approval_status !== 'approved' ? `<button class="btn ghost sm" data-x="reviewok" data-id="${r.id}">${L('Approve', 'យល់ព្រម')}</button>` : ''}<button class="btn ghost sm" data-x="reviewno" data-id="${r.id}">${L('Reject', 'បដិសេធ')}</button>`}<button class="mini del" data-x="reviewdel" data-id="${r.id}" aria-label="${L('Delete', 'លុប')}" title="${L('Delete', 'លុប')}">${ico('trash')}</button></span></td></tr>`).join('') || `<tr><td colspan="7" style="color:var(--muted)">${L('Nothing to review', 'គ្មានអ្វីត្រូវពិនិត្យ')}</td></tr>`}
      </tbody></table></div></div>
    <div class="card card-b" style="margin-top:16px"><div style="display:flex;align-items:center;gap:10px;margin:0 0 10px"><h3 style="margin:0">${L('Recent scans', 'ការស្កេនថ្មីៗ')}</h3>${(scanLogs || []).length ? `<button class="btn ghost sm" data-x="scanclear" style="margin-left:auto">${L('Clear all', 'លុបទាំងអស់')}</button>` : ''}</div>
      <div class="tbl-wrap"><table style="min-width:640px"><thead><tr><th>#</th><th>${L('Time', 'ពេល')}</th><th>${L('Employee', 'បុគ្គលិក')}</th><th>${L('Result', 'លទ្ធផល')}</th><th>${L('Distance', 'ចម្ងាយ')}</th><th>IP</th><th>Selfie</th><th></th></tr></thead><tbody>
      ${(scanLogs || []).map((r, i) => `<tr><td class="tnum" style="color:var(--muted)">${i + 1}</td><td>${esc(String(r.created_at).replace('T', ' ').slice(0, 16))}</td><td>${esc(r.name || '—')} · ${r.action === 'out' ? L('out', 'ចេញ') : L('in', 'ចូល')}</td>
        <td>${r.result === 'ok' ? `<span class="chip ok">OK</span>` : `<span class="chip">${esc(({ too_far: L('Too far', 'ឆ្ងាយពេក'), pending: 'Pending', fallback_limit: L('Limit reached', 'លើសកំណត់'), weak_gps: L('Weak GPS', 'GPS ខ្សោយ') })[r.result] || r.result)}</span>`}</td>
        <td>${r.distance == null ? '—' : r.distance + ' m'}</td><td>${esc(r.ip || '—')}</td>
        <td>${r.selfie ? `<a target="_blank" rel="noopener" href="/api/selfies/${encodeURIComponent(r.selfie)}">${L('View', 'មើល')}</a>` : '—'}</td><td class="r"><span class="row-act"><button class="mini del" data-x="scandel" data-id="${r.id}" aria-label="${L('Delete', 'លុប')}" title="${L('Delete', 'លុប')}">${ico('trash')}</button></span></td></tr>`).join('') || `<tr><td colspan="8" style="color:var(--muted)">${L('No scans yet', 'មិនទាន់មានការស្កេន')}</td></tr>`}
      </tbody></table></div></div>`;
}
function printQR() {
  const w = window.open('', '_blank');
  if (!w) return toast('', L('Allow pop-ups to print', 'សូមអនុញ្ញាត pop-up ដើម្បីបោះពុម្ព'), true);
  w.document.write(`<!doctype html><meta charset="utf-8"><title>Office QR</title><body style="font-family:system-ui,'Noto Sans Khmer',sans-serif;text-align:center;padding:40px">
    <h1 style="margin:0 0 4px">Staff Tracker</h1><p style="margin:0;color:#555">${L('Scan to check in / out', 'ស្កេនដើម្បីចុះវត្តមាន ចូល / ចេញ')}</p>
    <div style="width:420px;max-width:90vw;margin:28px auto">${office.svg}</div><p style="font-size:18px">${L('Open the phone camera and scan this code', 'បើកកាមេរ៉ាទូរស័ព្ទ ហើយស្កេនកូដនេះ')}</p></body>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('copied'); }
  catch (e) { const a = el('textarea'); a.value = text; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); toast('copied'); } catch (e2) { toast('', text, true); } a.remove(); }
}

/* ---------- 15. Profile + រូបថត ---------- */
function paintAvatar(n, id, initial) {
  n.className = n.className.replace(/ ph-\d+/g, '');
  if (id && photos.has(id)) { n.className += ' ph-' + id; n.textContent = ''; } else n.textContent = initial;
}
const photoCss = list => {
  photos = new Map(list.map(p => [p.id, p.photo_path]));
  $('#photoCss').textContent = list.map(p => `.av.ph-${p.id}{background:url("/api/v2/employees/${p.id}/photo?v=${encodeURIComponent(p.photo_path)}") center/cover !important;color:transparent !important}`).join('');
};
async function sendPhoto(id, data) { // data: '' = លុប, data URL = ថ្មី
  const url = `/api/v2/employees/${id}/photo`;
  if (data === '') return api(url, 'DELETE');
  // data URL => Blob ដោយមិនប្រើ fetch(data:) (CSP connect-src ហាម)
  const m = /^data:([^;,]+);base64,(.*)$/.exec(data);
  if (!m) throw new Error('Bad image');
  const bin = atob(m[2]), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: m[1] });
  const r = await fetch(url, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': blob.type }, body: blob });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Upload failed');
}
const ensureProfile = async () => { await api('/api/v2/me/profile', 'POST', {}); return api('/api/me'); };

function fillProfile() {
  if (!$('#editBar').hidden) return;
  const x = (me.employeeId && RAW.get(code(me.employeeId))) || {};
  [['kh', x.name_kh], ['en', x.name], ['mail', x.email], ['phone', x.phone], ['dob', x.dob], ['addr', x.address], ['nid', x.national_id]]
    .forEach(([k, v]) => { $('#p-' + k).value = v || ''; });
}
function drawProfile() {
  const x = summary && summary.employee;
  const name = x ? (lang === 'km' ? (x.name_kh || x.name) : x.name) : (me.name || me.username || '');
  $('#profName').textContent = name || '—'; $('#meName').textContent = name || '—';
  $('#profSub').textContent = x ? [x.position, code(x.id)].filter(Boolean).join(' · ') : '';
  const init = (name || 'A').trim().charAt(0).toUpperCase();
  [$('#profAv'), $('.me .av')].forEach(n => paintAvatar(n, me.employeeId, init));
  if (!x) return;
  const dd = $$('#p-work dd');
  [code(x.id), x.position, lang === 'km' ? x.dept_kh : x.dept_en, '—', x.employment_type, x.join_date, x.work_schedule, '—']
    .forEach((v, i) => { if (dd[i]) dd[i].textContent = v || '—'; });

  const m = summary.month || {}, unit = `<span style="font-weight:400;color:var(--muted)">${t('days')}</span>`;
  const rows = $$('#v-profile .lv')[0].querySelectorAll('.row');
  rows[0].querySelector('b').textContent = (m.rate ?? 0) + '%';
  rows[0].querySelector('.meter i').style.width = (m.rate ?? 0) + '%';
  rows[1].querySelector('b').innerHTML = `${m.present || 0} ${unit}`;
  rows[2].querySelector('b').innerHTML = `${m.late || 0} ${unit}`;
  const [yy, mo] = (m.month || ymd(new Date()).slice(0, 7)).split('-').map(Number);
  const byDay = new Map((m.days || []).map(d => [d.date, d.state]));
  const cls = { Present: 'ok', Late: 'l', 'On Leave': 'v', Absent: 'x' };
  const cells = Array((new Date(yy, mo - 1, 1).getDay() + 6) % 7).fill('n');
  for (let d = 1; d <= new Date(yy, mo, 0).getDate(); d++) cells.push(cls[byDay.get(`${yy}-${pad(mo)}-${pad(d)}`)] || '');
  const wk = lang === 'km' ? T.km.dow : T.en.dow;
  $('#miniCal').innerHTML = wk.map(d => `<span class="help" style="text-align:center;font-size:11px">${d}</span>`).join('') + cells.map(c => `<i class="${c}"></i>`).join('');
  // ថ្ងៃច្បាប់ដែលបានប្រើ
  const used = { Annual: 0, Sick: 0, Other: 0 };
  summary.leave.forEach(l => { used[l.leave_type === 'Annual' || l.leave_type === 'Sick' ? l.leave_type : 'Other'] += Math.round((new Date(l.end_date) - new Date(l.start_date)) / 864e5) + 1; });
  const box = $$('#v-profile .lv')[1].querySelectorAll('.row');
  [[t('annual'), used.Annual], [t('sick'), used.Sick], [L('Other leave', 'ច្បាប់ផ្សេងៗ'), used.Other]].forEach(([label, n], i) => {
    box[i].querySelector('span').textContent = label;
    box[i].querySelector('b').textContent = `${n} ${L('days used', 'ថ្ងៃបានប្រើ')}`;
    box[i].querySelector('.meter').style.display = 'none';
  });
}
function renderProfile() { fillProfile(); drawProfile(); }
function setEdit(on) {
  $$('.pf').forEach(i => { i.readOnly = !on; });
  $('#editBar').hidden = !on; $('#editBtn').hidden = on;
  $('#editHint').textContent = t(on ? 'editing' : 'viewing');
  if (on) $('#p-kh').focus();
}
function resetCrop() {
  const c = $('#cropAv'); c.innerHTML = ''; c.style.background = ''; c.style.color = ''; c.className = 'av c1 sq';
  if (photoTarget === 'add') { if (formPhoto) setPreview(c, formPhoto); else c.textContent = $('#addAv').textContent || '?'; return; }
  if (me.employeeId && photos.has(me.employeeId)) c.className += ' ph-' + me.employeeId; else c.textContent = ($('#profAv').textContent || 'A');
}
function loadFile(f) {
  if (!f || !/^image\/(png|jpeg)$/.test(f.type) || f.size > 2 * 1024 * 1024) { toast('photoBad', null, true); return; }
  const r = new FileReader();
  r.onload = () => { pendingPhoto = r.result; const c = $('#cropAv'); c.className = 'av c1 sq'; setPreview(c, r.result); };
  r.readAsDataURL(f);
}

/* ---------- 16. ការភ្ជាប់ប៊ូតុង ---------- */
const run = async fn => { try { await fn(); await load(true); toast('done'); } catch (e) { fail(e); } };
const actions = {
  in: id => run(() => api(`/api/attendance/${id}/check-in`, 'POST')),
  out: id => run(() => api(`/api/attendance/${id}/check-out`, 'POST')),
  absent: id => run(() => api(`/api/attendance/${id}/absent`, 'POST')),
  clear: id => run(() => api(`/api/attendance/${id}/clear`, 'POST')),
  today: () => loadDay(dash.today),
  exportday: () => exportDay(),
  approve: id => run(() => api(`/api/leaves/${id}/approve`, 'POST')),
  reject: id => run(() => api(`/api/leaves/${id}/reject`, 'POST')),
  lvdel: async id => { if (await ask(t('lvDelT'), t('lvDelTxt'), t('delOk'))) run(() => api('/api/leaves/' + id, 'DELETE')); },
  acctab: k => { accTab = k; if (k !== 'users') actTab = k; actN = 25; applyAccTab(); },
  actf: f => { actF = f; actN = 25; renderActivity(); },
  actr: f => { actR = f; actN = 25; renderActivity(); },
  actmore: () => { actN += 25; fillAct(); },
  actcsv: () => exportActivity(),
  otf: f => { otF = f; drawOvertime(); },
  otok: id => run(() => api(`/api/overtime/${id}/approve`, 'POST')),
  otno: id => run(() => api(`/api/overtime/${id}/reject`, 'POST')),
  otdel: async id => { if (await ask(t('lvDelT'), t('lvDelTxt'), t('delOk'))) run(() => api('/api/overtime/' + id, 'DELETE')); },
  otcsv: () => exportOvertime(),
  otadd: () => {
    const d = $('#ot-d').value, r = $('#ot-r').value.trim();
    if (!$('#ot-e').value || !d || !r) return toast('', L('Fill employee, date and reason', 'សូមបំពេញបុគ្គលិក ថ្ងៃ និងមូលហេតុ'), true);
    run(() => api('/api/overtime', 'POST', { employee_id: $('#ot-e').value, work_date: d, hours: $('#ot-h').value, reason: r }));
  },
  balsave: id => { const el = $('#bal-' + id); run(() => api('/api/leave-balances', 'PUT', { employee_id: Number(id), year: leaveBal.year, total_days: Number(el.value) }).then(async r => { leaveBal = await api('/api/leave-balances'); return r; })); },
  payhide: () => { payHide = !payHide; drawPayroll(); },
  lvtype: f => { leaveTypeF = f; withForms(drawLeave); },
  lvfilter: f => { leaveFilter = f; withForms(drawLeave); },
  leave: () => {
    const a = $('#lv-a').value, b = $('#lv-b').value;
    if (!$('#lv-e').value || !a || !b || b < a) return toast('', L('Check the dates', 'សូមពិនិត្យកាលបរិច្ឆេទ'), true);
    run(async () => { await api('/api/leaves', 'POST', { employee_id: $('#lv-e').value, leave_type: $('#lv-t').value, start_date: a, end_date: b, reason: $('#lv-r').value, half_day: $('#lv-h') ? $('#lv-h').value : '' }); $('#lv-r').value = ''; });
  },
  view: id => showDetail(Number(id)),
  edit: id => { const x = RAW.get(code(id)); if (x) { closeM(); startEdit(x); } },
  del: async id => {
    const x = RAW.get(code(id)); if (!x) return;
    if (await ask(t('delT2'), t('delTxt2', { n: x.name }), t('delOk2'))) run(() => api('/api/employees/' + id, 'DELETE'));
  },
  restore: id => run(() => api(`/api/employees/${id}/restore`, 'POST')),
  purge: async id => {
    const x = former.find(f => f.id === Number(id)); if (!x) return;
    if (await ask(t('delForeverT'), t('delForeverTxt', { n: x.name }), t('delForever'))) run(() => api(`/api/employees/${id}?permanent=1`, 'DELETE'));
  },
  unlock: id => run(() => api(`/api/v2/users/${id}/unlock`, 'POST')),
  reset: id => { const u = users.find(x => x.id === Number(id)); if (!u) return; resetId = u.id; $('#mr-who').textContent = u.username; $('#r-pw').value = randomPw(); openM('m-reset'); },
  deluser: async id => {
    const u = users.find(x => x.id === Number(id)); if (!u) return;
    if (await ask(t('delAccT'), t('delAccTxt', { n: u.username }), t('delOk'))) run(() => api('/api/users/' + id, 'DELETE'));
  },
  here: () => {
    if (!navigator.geolocation || !window.isSecureContext) return toast('qrNoGeo', null, true);
    navigator.geolocation.getCurrentPosition(p => { $('#of-lat').value = p.coords.latitude; $('#of-lng').value = p.coords.longitude; }, e => toast('', e.message, true), { enableHighAccuracy: true, timeout: 15000 });
  },
  saveoffice: () => run(() => api('/api/office', 'PUT', { lat: $('#of-lat').value, lng: $('#of-lng').value, radius: $('#of-radius').value, selfie: $('#of-selfie').checked })),
  newqr: async () => { if (await ask(t('qrNewT'), t('qrNewTxt'), t('qrNewOk'))) run(() => api('/api/office/qr/regenerate', 'POST')); },
  printqr: () => printQR(),
  copylink: () => copyText(office.url),
  addev: () => {
    const title = $('#ce-title').value.trim();
    if (!title) { $('#ce-title').focus(); toast('', L('Please enter a title.', 'សូមបញ្ចូលចំណងជើង។'), true); return; }
    run(async () => { await api('/api/calendar', 'POST', { date: ymd(sel), type: $('#ce-type').value, title, time: $('#ce-time').value }); $('#ce-title').value = ''; $('#ce-time').value = ''; });
  },
  reviewdel: async id => { if (await ask(L('Delete this record?', 'លុបកំណត់ត្រានេះ?'), L('The attendance record for that day is removed permanently.', 'កំណត់ត្រាវត្តមានថ្ងៃនោះនឹងត្រូវលុបជាអចិន្ត្រៃយ៍។'), L('Delete', 'លុប'))) run(() => api('/api/attendance/' + id + '/review', 'DELETE')); },
  scandel: async id => { if (await ask(L('Delete this scan?', 'លុបការស្កេននេះ?'), L('The scan record and its selfie photo are removed.', 'កំណត់ត្រាស្កេន និងរូប selfie នឹងត្រូវលុប។'), L('Delete', 'លុប'))) run(() => api('/api/scan-logs/' + id, 'DELETE')); },
  scanclear: async () => { if (await ask(L('Clear all scans?', 'លុបការស្កេនទាំងអស់?'), L('All scan records and selfie photos are removed. Attendance is not affected.', 'កំណត់ត្រាស្កេន និងរូប selfie ទាំងអស់នឹងត្រូវលុប។ វត្តមានមិនប៉ះពាល់ទេ។'), L('Clear all', 'លុបទាំងអស់'))) run(() => api('/api/scan-logs', 'DELETE')); },
  reviewok: id => run(() => api('/api/attendance/' + id + '/review', 'POST', { decision: 'approved' })),
  reviewno: async id => { if (await ask(L('Reject check-in', 'បដិសេធការចុះវត្តមាន'), L('It will be treated as absent.', 'វានឹងត្រូវចាត់ទុកជាអវត្តមាន។'), L('Reject', 'បដិសេធ'))) run(() => api('/api/attendance/' + id + '/review', 'POST', { decision: 'rejected' })); },
  delev: id => run(() => api('/api/calendar/' + id, 'DELETE')),
};
document.addEventListener('click', ev => {
  const g = ev.target.closest('[data-go]');
  if (g) { ev.preventDefault(); if (g.dataset.go === 'add') startAdd(); go(g.dataset.go); return; }
  const o = ev.target.closest('[data-open]');
  if (o) {
    if (o.dataset.open === 'm-photo') { photoTarget = o.dataset.target; pendingPhoto = null; resetCrop(); }
    if (o.dataset.open === 'm-account') prepAccountModal();
    openM(o.dataset.open); return;
  }
  if (ev.target.closest('[data-close]')) { closeM(); return; }
  const b = ev.target.closest('[data-x]');
  if (b && actions[b.dataset.x]) { ev.preventDefault(); actions[b.dataset.x](b.dataset.id, b); }
});
document.addEventListener('change', ev => {
  if (ev.target.id === 'attDate' && ev.target.value) loadDay(ev.target.value).catch(fail);
  if (ev.target.id === 'rpMonth' && ev.target.value) loadReport(ev.target.value);
  if (ev.target.id === 'payMonth' && ev.target.value) loadPayroll(ev.target.value);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeM(); document.body.classList.remove('nav-open'); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#gSearch').focus(); } });
$$('.scrim').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m) closeM(); }));
$('#delOk').onclick = () => { const r = askDone; askDone = null; closeM(); if (r) r(true); };
$('#saveEmp').onclick = saveEmployee;
$('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
$('#navScrim').onclick = () => document.body.classList.remove('nav-open');
$$('[data-lang]').forEach(b => { b.onclick = () => { lang = b.dataset.lang; store.set('st_lang', lang); applyLang(); }; });
$('#themeBtn').onclick = () => { const n = setTheme() ? 'light' : 'dark'; setTheme(n); store.set('st_theme', n); };
$('#bellBtn').onclick = e => { e.stopPropagation(); const p = $('#notifPanel'); p.hidden = !p.hidden; };
$('#notifPanel').onclick = e => { const b = e.target.closest('[data-ng]'); if (!b) return; $('#notifPanel').hidden = true; if (b.dataset.ng === 'leave') leaveFilter = 'Pending'; if (b.dataset.ng === 'leave') withForms(drawLeave); go(b.dataset.ng); };
document.addEventListener('click', e => { if (!e.target.closest('#notifPanel, #bellBtn')) $('#notifPanel').hidden = true; });
$('#logoutBtn').onclick = () => api('/api/logout', 'POST').then(() => location.replace('/login.html')).catch(fail);
$('#btnExportDay').onclick = exportDay;
$('#btnManual').onclick = () => go('attendance');
$('#btnExportEmp').onclick = exportEmployees;
$('#gSearch').addEventListener('keydown', e => { if (e.key === 'Enter') { empQ = $('#empSearch').value = e.target.value; renderTeam(); go('team'); } });
$('#empSearch').oninput = e => { empQ = e.target.value; renderTeam(); };
$('#deptSel').onchange = e => { deptF = e.target.value; renderTeam(); };
$('#empSort').onchange = e => { empSort = e.target.value; renderTeam(); };
$('#empView').onclick = e => { const b = e.target.closest('button'); if (!b) return; empView = b.dataset.v; try { localStorage.setItem('empView', empView); } catch (_) {} renderTeam(); };
$('#empCards').addEventListener('click', e => { if (e.target.closest('[data-stop]')) e.stopPropagation(); }, true);
$('#empSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; empF = b.dataset.f; $$('#empSeg button').forEach(x => x.classList.toggle('on', x === b)); renderTeam(); };
$('#accSearch').oninput = e => { accQ = e.target.value; renderAcc(); };
$('#accSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; accF = b.dataset.f; $$('#accSeg button').forEach(x => x.classList.toggle('on', x === b)); renderAcc(); };
window.addEventListener('hashchange', () => { route(); if ((location.hash || '').slice(1) === 'attendance' && !report && dash) loadReport(reportMonth || dash.today.slice(0, 7)); });

// Profile
$('#editBtn').onclick = () => { $('#profTabs button').click(); setEdit(true); };
$('#editCancel').onclick = () => { setEdit(false); fillProfile(); };
$('#editSave').onclick = async () => {
  if (!$('#p-en').value.trim()) return toast('', L('Name in Latin is required', 'សូមបំពេញឈ្មោះជាអក្សរឡាតាំង'), true);
  await run(async () => {
    await api('/api/v2/me/profile', 'POST', { name: $('#p-en').value, name_kh: $('#p-kh').value, email: $('#p-mail').value, phone: $('#p-phone').value,
      dob: $('#p-dob').value, address: $('#p-addr').value, national_id: $('#p-nid').value });
    me = await api('/api/me'); setEdit(false);
  });
};
$('#p-info .fields').addEventListener('mousedown', ev => { // ចុចលើប្រអប់ => ចូលរបៀបកែភ្លាម
  const f = ev.target.closest('.pf');
  if (f && f.readOnly) { setEdit(true); f.focus(); ev.preventDefault(); }
});
$('#profTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; $$('#profTabs button').forEach(x => x.classList.toggle('on', x === b)); $$('.pane').forEach(p => p.classList.toggle('on', p.id === b.dataset.pane)); };
$('#s-new').oninput = () => {
  const v = $('#s-new').value; let s = 0;
  if (v.length >= 8) s++; if (/[a-z]/i.test(v) && /\d/.test(v) && v.length >= 8) s++; if (/[^a-z0-9]/i.test(v) && v.length >= 10) s++;
  const bar = $('#pwBar'); bar.style.width = v ? (s === 0 ? 18 : s === 1 ? 45 : s === 2 ? 72 : 100) + '%' : '0'; bar.parentElement.className = 'meter' + (s < 2 ? ' d' : s === 2 ? ' w' : '');
  $('#pwHelp').textContent = v ? t(s < 2 ? 'pwWeak' : s === 2 ? 'pwFair' : 'pwStrong') : t('pwHint');
};
$('#pwSave').onclick = async () => {
  const nw = $('#s-new').value;
  if (nw !== $('#s-con').value) return toast('pwMis', null, true);
  if (nw.length < 10) return toast('', L('New password must be at least 10 characters', 'ពាក្យសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ១០ តួ'), true);
  try {
    await api('/api/me/password', 'POST', { current: $('#s-cur').value, password: nw });
    ['#s-cur', '#s-new', '#s-con'].forEach(s => { $(s).value = ''; }); $('#s-new').oninput(); toast('pwOk');
    if (stopped) location.reload();
  } catch (e) { fail(e); }
};
// គណនី
$('#accOk').onclick = async () => {
  const user = $('#a-user').value.trim(), pw = $('#a-pw').value;
  try {
    await api('/api/users', 'POST', { username: user, password: pw, role: $('#a-role').selectedIndex ? 'admin' : 'employee', employee_id: $('#a-emp').value });
    closeM(); await load(true); showCred(user, pw);
  } catch (e) { fail(e); }
};
$('#resetOk').onclick = async () => {
  const pw = $('#r-pw').value, u = users.find(x => x.id === resetId);
  try { await api(`/api/users/${resetId}/reset-password`, 'POST', { password: pw }); closeM(); await load(true); if (u) showCred(u.username, pw); } catch (e) { fail(e); }
};
$('#credCopy').onclick = () => copyText($('#credBox').textContent);
// រូបថត
$('#file').onchange = e => loadFile(e.target.files[0]);
const drop = $('#drop');
['dragenter', 'dragover'].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => loadFile(e.dataTransfer.files[0]));
$('#rmPhoto').onclick = () => { pendingPhoto = ''; const c = $('#cropAv'); setPreview(c, ''); c.className = 'av c1 sq'; c.textContent = photoTarget === 'add' ? ($('#addAv').textContent || '?') : ($('#profAv').textContent || 'A'); };
$('#savePhoto').onclick = async () => {
  if (pendingPhoto === null) return closeM();
  const data = pendingPhoto;
  closeM();
  if (photoTarget === 'add') { formPhoto = data; [$('#addAv'), $('#pvAv')].forEach(n => { n.className = n.className.replace(/ ph-\d+/g, ''); setPreview(n, data); if (!data) n.textContent = '?'; }); return; }
  await run(async () => { if (!me.employeeId) me = await ensureProfile(); await sendPhoto(me.employeeId, data); });
};

/* ---------- 17. បង្ហាញ + ទាញទិន្នន័យ + ចាប់ផ្តើម ---------- */
// ការ refresh ស្វ័យប្រវត្តិ មិនត្រូវលុបអ្វីដែល admin កំពុងវាយ (ទម្រង់ច្បាប់/QR/ប្រតិទិន) ទោះបាត់ focus
const KEEP = '#v-leave [id], #v-qr [id], #agenda [id]';
function withForms(fn) {
  const saved = new Map();
  $$(KEEP).forEach(n => { if (/^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName)) saved.set(n.id, n.value); });
  fn();
  saved.forEach((v, id) => { const n = document.getElementById(id); if (n && v !== '' && n.value !== v) { try { n.value = v; } catch (e) { /* ignore */ } } });
}
function renderAll() {
  withForms(() => {
    fillDepts(); renderDash(); renderCal(); renderTeam(); renderTeams(); renderAdd(); renderAcc(); renderProfile(); applyAccTab();
    drawAttendance(); drawLeave(); drawQR(); renderActivity(); drawOvertime(); renderNotif();
  });
  showView((location.hash || '#dashboard').slice(1), true);
}
function needPassword() {
  stopped = true;
  $('#pwBanner').textContent = t('mustPw');
  showView('profile');
  $$('#profTabs button').find(b => b.dataset.pane === 'p-sec').click();
  toast('mustPw', null, true);
}

let empList = [], heavyAt = 0, lastLight = '', lastHeavy = '';
async function load(force) {
  if (stopped) return;
  if (!force && document.activeElement?.matches?.('input, select, textarea')) return; // កុំរំខានពេលកំពុងវាយ
  const heavy = force || !summary || Date.now() - heavyAt > 60000; // ទិន្នន័យធ្ងន់ (QR, រូបថត...) ទាញរៀងរាល់ ១ នាទី ឬពេលមានសកម្មភាព
  const [d, lv, rv, otl] = await Promise.all([api('/api/dashboard'), api('/api/leaves'), api('/api/attendance/review'), api('/api/overtime')]);
  let h = null;
  if (heavy) h = await Promise.all(['/api/v2/employees', '/api/v2/employees?former=1', '/api/v2/users', '/api/office', '/api/v2/photos', '/api/v2/me/summary', '/api/calendar', '/api/v2/activity', '/api/scan-logs', '/api/leave-balances', '/api/v2/audit'].map(u => api(u)));
  const dd = attDate && attDate !== d.today ? await api('/api/attendance/day?date=' + attDate) : null;
  const light = JSON.stringify([d, lv, dd, rv, otl]), hv = h ? JSON.stringify(h) : '';
  if (!force && light === lastLight && (!h || hv === lastHeavy)) return;
  lastLight = light; if (h) { lastHeavy = hv; heavyAt = Date.now(); }
  dash = d; leaves = lv; reviewRows = rv; ot = otl; dayData = dd || { date: d.today, rows: d.rows, dayOff: d.dayOff };
  if (h) { [empList, former, users, office, , summary, cal, activity, scanLogs, leaveBal, audit] = h; photoCss(h[4]); }
  const today = new Map(dash.rows.map(r => [r.id, r]));
  RAW.clear();
  E.splice(0, E.length, ...empList.map(x => {
    const r = today.get(x.id) || {}, id = code(x.id);
    RAW.set(id, x);
    return { id, num: x.id, kh: x.name_kh || x.name, en: x.name, pos: [x.position || '', x.position || ''], d: x.department_id ? x.department_id - 1 : -1,
      ph: x.phone || '—', j: x.join_date || '—', s: STATE[r.state] || 'pending', i: hm5(r.check_in), o: hm5(r.check_out),
      c: 'c' + (1 + x.id % 6) + (photos.has(x.id) ? ' ph-' + x.id : '') };
  }));
  renderAll();
  if ((location.hash || '').slice(1) === 'attendance') loadReport(reportMonth || dash.today.slice(0, 7));
}

(async function start() {
  const th = store.get('st_theme') || store.get('st-theme');
  if (th === 'dark' || th === 'light') document.documentElement.setAttribute('data-theme', th);
  setTheme();
  try {
    me = await api('/api/me');
    if (me.role !== 'admin') return location.replace('/employee');
    $('#meName').textContent = me.name || me.username;
    applyLang(); route();
    if (me.mustChangePassword) return needPassword();
    await load(true);
    setInterval(() => { if (!document.hidden) load().catch(fail); }, 10000); // ធ្វើបច្ចុប្បន្នភាពរៀងរាល់ ១០ វិនាទី
  } catch (e) { fail(e); }
})();