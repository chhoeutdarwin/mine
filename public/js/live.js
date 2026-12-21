// Phase 1: ភ្ជាប់ design ទៅ database (public/js/live.js)
"use strict";
(() => {
  const RAW = new Map();
  const TYPES = ['Full-time','Part-time','Contract','Intern'];
  const SCHED = ['08:00-17:00','09:00-18:00','Shift'];
  const REL = ['Parent','Spouse','Sibling','Other'];
  const STATE = { Present:'ok', Late:'late', 'On Leave':'leave', Absent:'absent', Pending:'pending', Off:'off' };
  T.en.st_off = 'Day off'; T.km.st_off = 'ថ្ងៃឈប់សម្រាក';
  T.en.st_pending = 'Not checked in'; T.km.st_pending = 'មិនទាន់ចុះវត្តមាន';
  document.head.appendChild(document.createElement('style')).textContent = '.chip.off,.chip.pending{background:var(--soft);color:var(--muted)}';
  const TEXT = ['f-kh','f-en','f-phone','f-pos','f-mail','f-addr','f-nid','f-ec','f-ep','f-dob','f-join'];
  const safe = s => String(s ?? '').replace(/[<>"]/g, '');
  let editId = null, last = '', pending = 0;
  T.en['d-1'] = T.km['d-1'] = '—';
  T.en.last7 = 'This week (Mon–Sat)'; T.km.last7 = 'សប្តាហ៍នេះ (ច័ន្ទ–សៅរ៍)';
  { const h = $('[data-i18n="last7"]'); if (h) h.textContent = t('last7'); }
  T.en.delTxt = '{n} will be removed from the list and their login deleted. Their attendance and leave history is kept.';
  T.km.delTxt = '{n} នឹងត្រូវដកចេញពីបញ្ជី ហើយគណនីចូលប្រើត្រូវលុប។ ប្រវត្តិវត្តមាន និងច្បាប់នៅតែរក្សាទុក។';

  async function api(url, method = 'GET', body) {
    const r = await fetch(url, { method, headers: body && { 'Content-Type':'application/json' }, body: body && JSON.stringify(body) });
    if (r.status === 401) { location.replace('/login.html'); throw new Error('login'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Error ' + r.status);
    return data;
  }
  const fail = e => e.message !== 'login' && toast('', e.message);

  function badges() {
    $('#nav .count').textContent = pending;
    $('#v-dashboard .card-h .chip.late').textContent = pending;
  }

  async function load(force) {
    const [dash, list, lv, us, of, pics, mine, hist, hol] = await Promise.all(['/api/dashboard', '/api/v2/employees', '/api/leaves', '/api/v2/users', '/api/office', '/api/v2/photos', '/api/v2/me/summary', '/api/dashboard/week', '/api/holidays'].map(u => api(u)));
    const json = JSON.stringify([dash.rows, list, lv, us, of, pics, mine, hist, hol]);
    if (!force && (json === last || location.hash === '#add' || document.activeElement?.matches('input, select, textarea'))) return;
    const full = String(dash.lateAfter), hm = full.slice(0, 5); // ម៉ោង "យឺត" តាម .env (LATE_AFTER)
    T.en.sLateU = 'after ' + hm; T.km.sLateU = 'ក្រោយម៉ោង ' + hm;
    T.en.schedHelp = `On time up to ${full}. One second later counts as late.`;
    T.km.schedHelp = `ទាន់ពេលដល់ម៉ោង ${full}។ យឺតមួយវិនាទីក៏ត្រូវកត់ថាយឺតដែរ។`;
    // អត្ថបទក្រោមកាត Dashboard: ប្រើតួលេខពិត ជំនួសអត្ថបទគំរូ
    const pct = n => dash.total ? Math.round(n / dash.total * 100) : 0;
    T.en.sPresentF = `${pct(dash.counts.Present)}% of the team checked in on time`;
    T.km.sPresentF = `${pct(dash.counts.Present)}% នៃបុគ្គលិកបានមកទាន់ពេល`;
    T.en.sLateF = `${pct(dash.counts.Late)}% of the team checked in late`;
    T.km.sLateF = `${pct(dash.counts.Late)}% នៃបុគ្គលិកបានមកយឺត`;
    T.en.sLeaveF = `${dash.pendingLeaves} request(s) waiting for approval`;
    T.km.sLeaveF = `មានសំណើរង់ចាំអនុម័ត ${dash.pendingLeaves}`;
    T.en.sAbsentF = 'Have not checked in yet today';
    T.km.sAbsentF = 'មិនទាន់ចុះវត្តមានថ្ងៃនេះ';
    ['sLateU', 'schedHelp', 'sPresentF', 'sLateF', 'sLeaveF', 'sAbsentF'].forEach(k => { const n = $(`[data-i18n="${k}"]`); if (n) n.textContent = t(k); });
    last = json; pending = dash.pendingLeaves; history = hist; dayOff = dash.dayOff; total = dash.total;
    holidays.clear(); hol.forEach(h => holidays.set(h.event_date, h));
    leaves = lv; users = us; office = of; summary = mine; photoCss(pics);
    const today = new Map(dash.rows.map(r => [r.id, r]));
    RAW.clear();
    E.splice(0, E.length, ...list.map(x => {
      const t0 = today.get(x.id) || {}, id = 'ST-' + String(x.id).padStart(4, '0');
      RAW.set(id, x);
      return { id, kh: safe(x.name_kh || x.name), en: safe(x.name), pos: [safe(x.position), safe(x.position)],
        d: x.department_id ? x.department_id - 1 : -1, ph: safe(x.phone) || '—', j: x.join_date || '—',
        s: STATE[t0.state] || 'absent', i: t0.check_in ? t0.check_in.slice(0, 5) : '—',
        o: t0.check_out ? t0.check_out.slice(0, 5) : '—', c: 'c' + (1 + x.id % 6) + (photos.has(x.id) ? ' ph-' + x.id : '') };
    }));
    ACC.length = 0;
    fillProfile(); renderAll(); badges();
    [$('#profAv'), $('.me .av')].forEach(n => show(n, me.employeeId));
  }

  function resetForm(x) {
    const v = x || {};
    const vals = [v.name_kh, v.name, v.phone, v.position, v.email, v.address, v.national_id,
      v.emergency_name, v.emergency_phone, v.dob, v.join_date || new Date().toLocaleDateString('en-CA')];
    TEXT.forEach((id, i) => { $('#' + id).value = vals[i] || ''; });
    $('#f-dept').value = v.department_id ? String(v.department_id - 1) : '';
    $$('input[name=g]')[v.gender === 'F' ? 1 : 0].checked = true;
    $('#f-type').selectedIndex = Math.max(0, TYPES.indexOf(v.employment_type));
    $$('input[name=s]')[Math.max(0, SCHED.indexOf(v.work_schedule))].checked = true;
    $('#f-er').selectedIndex = Math.max(0, REL.indexOf(v.emergency_relation));
    $('#f-id').value = $('#pvId').textContent = x ? 'ST-' + String(x.id).padStart(4, '0') : '—';
    formPhoto = null;
    [$('#addAv'), $('#pvAv')].forEach(n => { n.innerHTML = ''; show(n, x ? x.id : 0); });
    renderAdd();
  }

  $('#saveEmp').onclick = async () => {
    const miss = REQ.find(([id]) => !$('#' + id).value.trim());
    if (miss) { toast('missing'); $('#' + miss[0]).focus(); return; }
    const val = id => $('#' + id).value;
    const body = { name: val('f-en'), name_kh: val('f-kh'), phone: val('f-phone'), position: val('f-pos'),
      email: val('f-mail'), address: val('f-addr'), national_id: val('f-nid'), dob: val('f-dob'),
      join_date: val('f-join'), department_id: Number(val('f-dept')) + 1,
      gender: $$('input[name=g]')[1].checked ? 'F' : 'M',
      employment_type: TYPES[$('#f-type').selectedIndex],
      work_schedule: SCHED[$$('input[name=s]').findIndex(r => r.checked)],
      emergency_name: val('f-ec'), emergency_phone: val('f-ep'), emergency_relation: REL[$('#f-er').selectedIndex] };
    $('#saveEmp').disabled = true;
    try {
      const saved = await api('/api/v2/employees' + (editId ? '/' + editId : ''), editId ? 'PUT' : 'POST', body);
      const empId = editId || saved.id;
      if (formPhoto !== null && (formPhoto || editId)) await sendPhoto(empId, formPhoto).catch(fail);
      editId = null; resetForm(); go('team'); await load(true); toast('', 'Saved');
    } catch (e) { fail(e); }
    $('#saveEmp').disabled = false;
  };

  $('#delOk').onclick = async () => {
    const x = RAW.get($('#delOk').dataset.id);
    closeM();
    if (!x) return;
    try { await api('/api/employees/' + x.id, 'DELETE'); await load(true); toast('', L('Removed from the list. Attendance history is kept.', 'បានដកចេញពីបញ្ជី។ ប្រវត្តិវត្តមានត្រូវបានរក្សាទុក។')); }
    catch (e) { fail(e); }
  };

  // ប៊ូតុង Add និង Edit
  document.addEventListener('click', ev => {
    if (ev.target.closest('[data-go="add"]')) { editId = null; resetForm(); }
    const b = ev.target.closest('#empRows [data-view]');
    if (b && b.previousElementSibling) { // ប៊ូតុងទី២ = Edit
      ev.stopPropagation();
      const x = RAW.get(b.parentElement.querySelector('[data-del]').dataset.del);
      editId = x.id; resetForm(x); go('add');
    }
  }, true);

  let leaves = [], users = [], office = {}, me = {}, summary = null, history = null, dayOff = null, total = 0;
  const holidays = new Map(); // 'YYYY-MM-DD' -> วันឈប់សម្រាកពី database
  const code = id => 'ST-' + String(id).padStart(4, '0');
  const emp = id => E.find(e => e.id === code(id));
  const L = (en, km) => lang === 'km' ? km : en;
  const b = (act, id, text, ghost) => `<button class="btn sm ${ghost ? 'ghost' : ''}" data-x="${act}" data-id="${id}">${text}</button>`;
  const card = html => `<div class="card card-b" style="overflow-x:auto">${html}</div>`;
  const run = async (fn) => { try { await fn(); await load(true); toast('', L('Done', 'រួចរាល់')); } catch (e) { fail(e); } };

  function drawLeave() {
    const row = l => `<tr><td>${safe(l.name)}</td><td>${safe(l.leave_type)}</td><td>${l.start_date} → ${l.end_date}</td><td>${safe(l.reason)}</td><td>${l.status}</td>
      <td>${l.status === 'Pending' ? b('approve', l.id, t('approve')) + ' ' + b('reject', l.id, t('reject'), 1) : ''}</td></tr>`;
    $('#v-leave').innerHTML = card(`<div style="display:flex;gap:8px;flex-wrap:wrap">
      <select class="sel" id="lv-e">${E.map(e => `<option value="${Number(e.id.slice(3))}">${e.en}</option>`).join('')}</select>
      <select class="sel" id="lv-t">${['Annual','Sick','Unpaid','Other'].map(x => `<option>${x}</option>`).join('')}</select>
      <input class="inp" style="width:160px" type="date" id="lv-a"><input class="inp" style="width:160px" type="date" id="lv-b">
      <input class="inp" style="width:220px" id="lv-r" placeholder="${L('Reason', 'មូលហេតុ')}">${b('leave', 0, L('Request leave', 'ស្នើសុំច្បាប់'))}</div>`)
      + card(`<table><tbody>${leaves.map(row).join('') || '<tr><td>—</td></tr>'}</tbody></table>`);
    $('#leaveList').innerHTML = leaves.filter(l => l.status === 'Pending').map(l =>
      `<div class="it"><b>${safe(l.name)}</b><span>${l.start_date}</span><span class="t">${b('approve', l.id, t('approve'))} ${b('reject', l.id, t('reject'), 1)}</span></div>`).join('');
  }

  function drawQR() {
    $('#v-qr').innerHTML = card(`<div style="max-width:260px;background:#fff">${office.svg || ''}</div><p>${safe(office.warn)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${['lat','lng','radius'].map(k =>
        `<input class="inp" style="width:150px" id="of-${k}" placeholder="${k}" value="${office[k] ?? ''}">`).join('')}
      ${b('here', 0, L('Use my location', 'ប្រើទីតាំងខ្ញុំ'), 1)}${b('office', 0, L('Save', 'រក្សាទុក'))}${b('newqr', 0, L('New QR code', 'QR ថ្មី'), 1)}</div>`);
  }

  renderAcc = () => {
    const q = accQ.toLowerCase();
    $('#accRows').innerHTML = users.filter(u => (accF === 'all' || u.role === accF) && u.username.toLowerCase().includes(q)).map(u => {
      const e = emp(u.employee_id);
      return `<tr><td><b>${safe(u.username)}</b></td><td>${u.role}</td><td>${e ? e.en : '—'}</td><td>${u.last_login_at || '—'}</td><td>${u.status}</td>
        <td class="r">${u.status === 'locked' ? b('unlock', u.id, t('unlock')) : ''} ${b('reset', u.id, t('reset'), 1)} ${u.id === me.id ? '' : b('deluser', u.id, t('delOk'), 1)}</td></tr>`;
    }).join('');
    $('#accCount').textContent = users.length;
    $('#a-emp').innerHTML = E.map(e => [Number(e.id.slice(3)), e]).filter(([id]) => !users.some(u => u.employee_id === id))
      .map(([id, e]) => `<option value="${id}">${e.en}</option>`).join('');
    const nums = [users.length, users.filter(u => u.role === 'admin').length, users.filter(u => u.last_login_at).length, users.filter(u => u.status === 'locked').length];
    $$('#v-accounts .mini-stats .num b').forEach((n, i) => { n.textContent = nums[i]; });
  };

  // ----- រូបថត -----
  let photos = new Map(), formPhoto = null;
  const css = document.head.appendChild(document.createElement('style'));
  const photoCss = list => {
    photos = new Map(list.map(p => [p.id, p.photo_path]));
    css.textContent = list.map(p => `.av.ph-${p.id}{background:url("/api/v2/employees/${p.id}/photo?v=${encodeURIComponent(p.photo_path)}") center/cover !important;color:transparent !important}`).join('');
  };
  const show = (node, id) => { node.className = node.className.replace(/ ph-\d+/g, '') + (photos.has(id) ? ' ph-' + id : ''); if (photos.has(id)) node.innerHTML = ''; };
  async function sendPhoto(id, data) { // data: '' = លុប, data URL = ថ្មី
    const url = `/api/v2/employees/${id}/photo`;
    if (data === '') return api(url, 'DELETE');
    const blob = await (await fetch(data)).blob();
    const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Upload failed');
  }
  $('#savePhoto').addEventListener('click', () => {
    if (pendingPhoto === null) return;
    const data = pendingPhoto;
    if (photoTarget === 'add') {
      formPhoto = data;
      [$('#addAv'), $('#pvAv')].forEach(n => show(n, 0));
    } else run(async () => {
      if (!me.employeeId) me = await ensureProfile(); // admin ដែលមិនទាន់មានកំណត់ត្រាបុគ្គលិក
      await sendPhoto(me.employeeId, data);
      [$('#profAv'), $('.me .av')].forEach(n => { n.innerHTML = 'A'; });
    });
  });

  // បង្កើត + ភ្ជាប់កំណត់ត្រាបុគ្គលិកឲ្យ account នេះ (បើមិនទាន់មាន) ហើយទាញ /api/me ថ្មី
  const ensureProfile = async () => { await api('/api/v2/me/profile', 'POST', {}); return api('/api/me'); };

  // ----- Profile: ព័ត៌មានពិតរបស់ខ្លួន -----
  function drawProfile() {
    const x = summary && summary.employee;
    if (!x) return;
    const name = lang === 'km' ? (x.name_kh || x.name) : x.name;
    T.en.meName = x.name; T.km.meName = x.name_kh || x.name;
    $('.me b').textContent = name;
    $('#profName').textContent = name;
    $('#profSub').textContent = [x.position, code(x.id)].filter(Boolean).join(' · ');
    $('#v-profile .chip.plain').style.display = 'none';
    const dd = $$('#p-work dd');
    [code(x.id), x.position, lang === 'km' ? x.dept_kh : x.dept_en, '—', x.employment_type, x.join_date, x.work_schedule, '—']
      .forEach((v, i) => { if (dd[i]) dd[i].textContent = v || '—'; });

    const today = new Date(), y = today.getFullYear(), m = today.getMonth();
    const ymd = d => d.toLocaleDateString('en-CA');
    const seen = new Map(summary.days.map(d => [d.date, d.late]));
    const off = new Set();
    const hol = new Set(summary.holidays || []);
    summary.leave.forEach(l => {
      for (let d = new Date(l.start_date + 'T00:00'); d <= new Date(l.end_date + 'T00:00'); d.setDate(d.getDate() + 1)) off.add(ymd(d));
    });
    let working = 0, ok = 0, late = 0;
    const cells = Array((new Date(y, m, 1).getDay() + 6) % 7).fill('n');
    for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
      const dt = new Date(y, m, d), key = ymd(dt);
      let c = '';
      if (seen.has(key)) { c = seen.get(key) ? 'l' : 'ok'; if (seen.get(key)) late++; else ok++; }
      else if (off.has(key)) c = 'v';
      if (dt.getDay() % 6 !== 0 && dt <= today && !off.has(key) && !hol.has(key)) working++;
      cells.push(c);
    }
    const rate = working ? Math.min(100, Math.round((ok + late) / working * 100)) : 0;
    const unit = `<span style="font-weight:400;color:var(--muted)">${t('days')}</span>`;
    const rows = $$('#v-profile .lv')[0].querySelectorAll('.row');
    rows[0].querySelector('b').textContent = rate + '%';
    rows[0].querySelector('.meter i').style.width = rate + '%';
    rows[1].querySelector('b').innerHTML = `${ok} ${unit}`;
    rows[2].querySelector('b').innerHTML = `${late} ${unit}`;
    const wk = lang === 'km' ? T.km.dow : T.en.dow;
    $('#miniCal').innerHTML = wk.map(d => `<span class="help" style="text-align:center;font-size:11px">${d}</span>`).join('')
      + cells.map(c => `<i class="${c}"></i>`).join('');

    const used = { Annual: 0, Sick: 0, Other: 0 };
    summary.leave.forEach(l => {
      const n = Math.round((new Date(l.end_date) - new Date(l.start_date)) / 864e5) + 1;
      used[l.leave_type === 'Annual' || l.leave_type === 'Sick' ? l.leave_type : 'Other'] += n;
    });
    const box = $$('#v-profile .lv')[1].querySelectorAll('.row');
    [[t('annual'), used.Annual], [t('sick'), used.Sick], [L('Other leave', 'ច្បាប់ផ្សេងៗ'), used.Other]].forEach(([label, n], i) => {
      box[i].querySelector('span').textContent = label;
      box[i].querySelector('b').textContent = `${n} ${L('days used', 'ថ្ងៃបានប្រើ')}`;
      box[i].querySelector('.meter').style.display = 'none';
    });
  }

  const base = renderAll;
  renderAll = () => { base(); drawLeave(); drawQR(); renderAcc(); drawProfile(); };

  const actions = {
    in: id => run(() => api(`/api/attendance/${Number(id.slice(3))}/check-in`, 'POST')),
    out: id => run(() => api(`/api/attendance/${Number(id.slice(3))}/check-out`, 'POST')),
    approve: id => run(() => api(`/api/leaves/${id}/approve`, 'POST')),
    reject: id => run(() => api(`/api/leaves/${id}/reject`, 'POST')),
    leave: () => run(() => api('/api/leaves', 'POST', { employee_id: $('#lv-e').value, leave_type: $('#lv-t').value,
      start_date: $('#lv-a').value, end_date: $('#lv-b').value, reason: $('#lv-r').value })),
    unlock: id => run(() => api(`/api/v2/users/${id}/unlock`, 'POST')),
    reset: id => { const password = prompt(L('New password (8+ characters)', 'ពាក្យសម្ងាត់ថ្មី (៨ តួឡើងទៅ)'));
      if (password) run(() => api(`/api/users/${id}/reset-password`, 'POST', { password })); },
    deluser: id => confirm(L('Delete this account?', 'លុបគណនីនេះ?')) && run(() => api('/api/users/' + id, 'DELETE')),
    office: () => run(() => api('/api/office', 'PUT', { lat: $('#of-lat').value, lng: $('#of-lng').value, radius: $('#of-radius').value })),
    here: () => navigator.geolocation.getCurrentPosition(p => { $('#of-lat').value = p.coords.latitude; $('#of-lng').value = p.coords.longitude; }, e => toast('', e.message)),
    newqr: () => confirm(L('Old QR codes will stop working. Continue?', 'QR ចាស់នឹងលែងដំណើរការ។ បន្ត?')) && run(() => api('/api/office/qr/regenerate', 'POST')),
  };

  window.addEventListener('click', ev => {
    const hit = ev.target.closest('[data-x], [data-act]:not([data-act="csv"]), #accOk, #pwSave, #editSave, .bell');
    if (!hit) return;
    ev.stopPropagation(); ev.preventDefault();
    const act = hit.dataset.x || hit.dataset.act;
    if (act) return actions[act]?.(hit.dataset.id);
    if (hit.id === 'accOk') run(async () => { await api('/api/users', 'POST', { username: $('#a-user').value.trim(),
      password: $('#a-pw').value, role: $('#a-role').selectedIndex ? 'admin' : 'employee', employee_id: $('#a-emp').value }); closeM(); });
    else if (hit.id === 'pwSave') {
      if ($('#s-new').value !== $('#s-con').value) return toast('pwMis');
      run(() => api('/api/me/password', 'POST', { current: $('#s-cur').value, password: $('#s-new').value }));
    } else if (hit.id === 'editSave') {
      if (!$('#p-en').value.trim()) { toast('', L('Name in Latin is required', 'សូមបំពេញឈ្មោះជាអក្សរឡាតាំង')); return; }
      run(async () => {
        await api('/api/v2/me/profile', 'POST', { name: $('#p-en').value, name_kh: $('#p-kh').value,
          email: $('#p-mail').value, phone: $('#p-phone').value, dob: $('#p-dob').value, address: $('#p-addr').value,
          national_id: $('#p-nid').value });
        me = await api('/api/me'); // employeeId ថ្មី (បើទើបភ្ជាប់)
        setEdit(false);
      });
    } else if (hit.classList.contains('bell')) toast('', L(`${pending} pending leave request(s)`, `សំណើច្បាប់រង់ចាំ ${pending}`));
    else toast('', L('Not available yet', 'មិនទាន់មាន'));
  }, true);


  // ================= ផ្នែកថ្មី: ក្រាហ្វ ៧ ថ្ងៃពិត, ថ្ងៃឈប់សម្រាក, Report CSV =================
  const ymdOf = d => d.toLocaleDateString('en-CA');
  const khKey = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  // ក្រាហ្វ "7 ថ្ងៃធ្វើការចុងក្រោយ" ពីទិន្នន័យពិត
  document.head.appendChild(Object.assign(document.createElement('style'), { textContent:
    '.bar.dim{opacity:.35}.bar .bv{font-size:11px;font-weight:600;color:var(--muted);text-align:center;line-height:16px;min-height:16px}.bar-x span.dim{opacity:.45}' }));
  function drawBars() { // ច័ន្ទ → សៅរ៍ នៃសប្តាហ៍នេះ
    if (!history) return;
    const n = Math.max(1, total || history.employees || 1), dow = lang === 'km' ? T.km.dow : T.en.dow;
    const nameOf2 = d => dow[(new Date(d.date + 'T00:00').getDay() + 6) % 7];
    $('#bars').innerHTML = history.days.map(d => {
      const isToday = d.date === history.today, future = d.date > history.today, came = d.ontime + d.late;
      return `<div class="bar${isToday ? ' today' : ''}${future || d.off ? ' dim' : ''}" title="${nameOf2(d)} ${d.date}${d.off ? ' · ' + L('Day off', 'ថ្ងៃឈប់សម្រាក') : ''} — ${L('On time', 'ទាន់ពេល')}: ${d.ontime} / ${L('Late', 'យឺត')}: ${d.late}">` +
        `<span class="bv">${(future || (d.off && !came)) ? '' : came}</span>` +
        `<i class="b" style="height:${d.late / n * 100}%"></i><i class="a has-b" style="height:${d.ontime / n * 100}%"></i></div>`;
    }).join('');
    $('#barx').innerHTML = history.days.map(d => `<span class="${d.date === history.today ? 'today' : (d.date > history.today || d.off) ? 'dim' : ''}">${nameOf2(d)}</span>`).join('');
  }

  // ពាក្យ​ប្រាប់ថា ថ្ងៃនេះជាថ្ងៃឈប់សម្រាក
  function drawDayOff() {
    if (!dayOff) return;
    const line = $('#todayLine');
    if (!dayOff.off) return;
    const name = dayOff.holiday ? (lang === 'km' ? dayOff.holiday.title_kh : dayOff.holiday.title_en) : L('Weekend', 'ចុងសប្តាហ៍');
    line.textContent += ' · ' + L('Day off', 'ថ្ងៃឈប់សម្រាក') + ' (' + safe(name) + ')';
  }

  // ប្រតិទិន: ថ្ងៃឈប់សម្រាកមកពី database (admin អាចបន្ថែម/លុបបាន)
  eventsFor = (y, m, d) => {
    const h = holidays.get(khKey(y, m, d));
    return h ? [{ t: 'h', title: lang === 'km' ? h.title_kh : h.title_en, time: '' }] : [];
  };
  const calBase = renderCal;
  renderCal = () => {
    calBase();
    const key = khKey(sel.getFullYear(), sel.getMonth(), sel.getDate()), h = holidays.get(key);
    const box = $('#agenda');
    box.insertAdjacentHTML('beforeend', h
      ? `<div style="padding-top:10px">${b('delhol', h.id, L('Remove this day off', 'លុបថ្ងៃឈប់សម្រាកនេះ'), 1)}</div>`
      : `<div style="padding-top:10px">${b('addhol', key, L('Mark as a day off', 'កំណត់ជាថ្ងៃឈប់សម្រាក'), 1)}</div>`);
  };

  // Report: ទាញយកជា CSV តាមចន្លោះថ្ងៃ (មួយជួរ = បុគ្គលិកម្នាក់ក្នុងមួយថ្ងៃធ្វើការ)
  const REPORT_WARN_DAYS = 92; // ចន្លោះថ្ងៃវែងជាង ៣ ខែ => ព្រមាន
  const reportBox = () => {
    const today = ymdOf(new Date()), first = ymdOf(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    return `<span style="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap">
      <label class="help">${L('From', 'ពី')} <input class="inp" type="date" id="rp-a" style="width:150px" max="${today}" value="${first}"></label>
      <label class="help">${L('To', 'ដល់')} <input class="inp" type="date" id="rp-b" style="width:150px" max="${today}" value="${today}"></label>
      ${b('report', 0, L('Download Excel', 'ទាញយក Excel'))}${b('reportcsv', 0, 'CSV', 1)}</span>
      <div id="rp-note" class="help" style="flex-basis:100%;min-height:18px"></div>`;
  };
  // ព្រមានភ្លាមៗពេលជ្រើសថ្ងៃ: ខុសលំដាប់ (ហាមទាញ) / ថ្ងៃអនាគត (រំលង) / វែងពេក (ព្រមាន)
  const checkReport = () => {
    const a = $('#rp-a')?.value, z = $('#rp-b')?.value, note = $('#rp-note');
    if (!note) return true;
    const today = ymdOf(new Date());
    let msg = '', bad = false, warn = false;
    if (!a || !z) { msg = L('Choose both dates.', 'សូមជ្រើសរើសកាលបរិច្ឆេទទាំងពីរ។'); bad = true; }
    else if (z < a) { msg = L('The end date is before the start date.', 'ថ្ងៃបញ្ចប់នៅមុនថ្ងៃចាប់ផ្តើម។'); bad = true; }
    else {
      const n = Math.round((new Date(z) - new Date(a)) / 864e5) + 1;
      if (n > 366) { msg = L('Choose at most one year.', 'សូមជ្រើសរើសមិនលើសពី ១ ឆ្នាំ។'); bad = true; }
      else if (z > today) { msg = L('The end date is in the future. Days after today have no data, so the report stops at today.', 'ថ្ងៃបញ្ចប់ជាថ្ងៃអនាគត។ ថ្ងៃក្រោយថ្ងៃនេះមិនទាន់មានទិន្នន័យ ដូច្នេះ report នឹងឈប់ត្រឹមថ្ងៃនេះ។'); warn = true; }
      else if (n > REPORT_WARN_DAYS) { msg = L(`${n} days selected. This is a large report and may take a moment.`, `បានជ្រើស ${n} ថ្ងៃ។ Report នេះធំ ហើយអាចចំណាយពេលបន្តិច។`); warn = true; }
      else msg = `${n} ${L('days selected', 'ថ្ងៃបានជ្រើស')}`;
    }
    note.style.color = bad ? 'var(--danger-ink)' : warn ? 'var(--warn-ink)' : '';
    note.textContent = (bad ? '⛔ ' : warn ? '⚠ ' : '') + msg;
    $$('[data-x="report"],[data-x="reportcsv"]').forEach(x => { x.disabled = bad; });
    return !bad;
  };
  document.addEventListener('input', ev => { if (ev.target.closest?.('#rp-a, #rp-b')) checkReport(); });
  const downloadReport = async format => {
    if (!checkReport()) return;
    const a = $('#rp-a').value, today = ymdOf(new Date());
    let z = $('#rp-b').value;
    if (z > today) { z = today; $('#rp-b').value = z; checkReport(); toast('', L('End date moved back to today.', 'ថ្ងៃបញ្ចប់ត្រូវបានប្តូរមកថ្ងៃនេះ។')); }
    try {
      const r = await fetch(`/api/reports/attendance?from=${a}&to=${z}&format=${format}`);
      if (r.status === 401) { location.replace('/login.html'); return; }
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Error ' + r.status);
      const url = URL.createObjectURL(await r.blob()), link = document.createElement('a');
      link.href = url; link.download = `attendance_${a}_to_${z}.${format}`; link.click(); URL.revokeObjectURL(url);
    } catch (e) { fail(e); }
  };
  // ប៊ូតុង "Export CSV" ចាស់ (ដែលបញ្ចេញតែទិន្នន័យថ្ងៃនេះក្នុង browser) => ទៅ Report ពិត
  window.addEventListener('click', ev => {
    if (!ev.target.closest('[data-act="csv"], [data-toast="tExport"]')) return;
    ev.stopPropagation(); ev.preventDefault();
    if (location.hash !== '#attendance') go('attendance');
    setTimeout(() => $('#rp-a')?.scrollIntoView({ block: 'center' }), 50);
  }, true);

  Object.assign(actions, {
    report: () => downloadReport('xlsx'), reportcsv: () => downloadReport('csv'),
    addhol: key => {
      const title = prompt(L('Name of this day off (e.g. Company anniversary)', 'ឈ្មោះថ្ងៃឈប់សម្រាក (ឧ. ខួបក្រុមហ៊ុន)'));
      if (title === null) return;
      run(() => api('/api/holidays', 'POST', { date: key, title_en: title, title_kh: title }));
    },
    delhol: id => confirm(L('Remove this day off?', 'លុបថ្ងៃឈប់សម្រាកនេះ?')) && run(() => api('/api/holidays/' + id, 'DELETE')),
  });

  const base2 = renderAll;
  renderAll = () => {
    base2();
    drawBars(); drawDayOff();
    const act = $('#v-attendance .page-head .actions'); // ដាក់ប្រអប់ជ្រើសថ្ងៃក្បែរប៊ូតុង
    if (act) { // ទុកថ្ងៃដែលអ្នកបានជ្រើស កុំឱ្យ reset ពេលទិន្នន័យ refresh
      const keep = [$('#rp-a')?.value, $('#rp-b')?.value];
      act.innerHTML = reportBox();
      if (keep[0]) $('#rp-a').value = keep[0];
      if (keep[1]) $('#rp-b').value = keep[1];
      checkReport();
    }
  };

  function fillProfile() {
    if (!$('#editBar').hidden) return;
    const x = RAW.get(code(me.employeeId)) || {}; // admin ដែលមិនទាន់មានកំណត់ត្រា => ប្រអប់ទទេ
    [['kh', x.name_kh], ['en', x.name], ['mail', x.email], ['phone', x.phone], ['dob', x.dob], ['addr', x.address], ['nid', x.national_id]]
      .forEach(([k, v]) => { $('#p-' + k).value = v || ''; });
  }

  $('#p-nid').classList.add('pf'); // ឲ្យវាលលេខអត្តសញ្ញាណប័ណ្ណកែបានពេល Edit profile
  // ចុចលើប្រអប់ណាមួយ (ពេលកំពុងតែ "មើល") => ចូលរបៀបកែភ្លាម ដើម្បីវាយបាន
  $('#p-info .fields').addEventListener('mousedown', ev => {
    const f = ev.target.closest('.pf');
    if (f && f.readOnly) { setEdit(true); f.focus(); ev.preventDefault(); }
  });
  $('#editCancel').addEventListener('click', fillProfile); // Cancel => ដាក់តម្លៃដើមពី database វិញ
  const out = $('.me .out'), btn = out.cloneNode(true);
  btn.onclick = () => api('/api/logout', 'POST').then(() => location.replace('/login.html')).catch(fail);
  out.replaceWith(btn);

  // មិនទាន់គាំទ្រ៖ រូបថត, manager, account ក្នុងទម្រង់បន្ថែម
  ['#f-mgr', '#mkAcc'].forEach(s => {
    const box = $(s).closest(s === '#f-mgr' ? '.fld' : '.card'); if (box) box.style.display = 'none';
  });

  ['st-data-v1', 'st-data-v2'].forEach(k => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } });
  api('/api/me').then(user => {
    me = user;
    $('.me b').textContent = me.username;
    if (me.role !== 'admin') return location.replace('/me.html');
    const tick = () => document.hidden || load().catch(fail);
    load(true).catch(fail);
    setInterval(tick, 10000); // real-time: ពិនិត្យរៀងរាល់ ១០ វិនាទី
  }).catch(fail);
})();