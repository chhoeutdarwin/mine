// Tab Employees និង Teams ដាច់ពីគ្នា (public/js/teams.js, load ក្រោយ live.js)
"use strict";
(() => {
  const L = (en, km) => lang === 'km' ? km : en;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const num = e => Number(e.id.slice(3));

  // ----- tab ថ្មី -----
  const section = el('section', 'view');
  section.id = 'v-teams';
  $('.content').appendChild(section);
  VIEWS.push('teams');
  NAVMAP.teams = 'teams';

  const link = el('a', '', '<svg class="ico"><use href="#i-brief"/></svg><span></span>');
  link.href = '#teams';
  link.dataset.go = 'teams';
  link.onclick = ev => { ev.preventDefault(); go('teams'); };
  $('#nav a[href="#team"]').after(link);

  const mobile = el('button', '', '<svg class="ico"><use href="#i-brief"/></svg><span></span>');
  mobile.dataset.go = 'teams';
  mobile.onclick = () => go('teams');
  $('#bnav [data-go="team"]').after(mobile);
  $('#bnav').style.gridTemplateColumns = 'repeat(5,1fr)';

  // ----- ផ្ទាំងព័ត៌មានលម្អិត -----
  const modal = el('div', 'scrim', '<div class="modal wide"></div>');
  modal.id = 'm-emp';
  document.body.appendChild(modal);
  modal.onclick = ev => { if (ev.target === modal || ev.target.closest('[data-shut]')) closeM(); };

  async function detail(id) {
    const res = await fetch('/api/v2/employees');
    if (!res.ok) return toast('', L('Cannot load', 'មិនអាចទាញទិន្នន័យ'));
    const x = (await res.json()).find(r => r.id === id);
    const e = E.find(v => num(v) === id);
    if (!x || !e) return;
    const rows = [['ID', e.id], [t('lKh'), x.name_kh], [t('lPos'), x.position], [t('lDept'), t('d' + e.d)],
      [t('lPhone'), x.phone], [t('lMail'), x.email], [t('lGender'), x.gender && t(x.gender === 'F' ? 'gF' : 'gM')],
      [t('lDob'), x.dob], [t('lJoin'), x.join_date], [t('lType'), x.employment_type], [t('lSched'), x.work_schedule],
      [t('lNid'), x.national_id], [t('lAddr'), x.address],
      [t('secEmer'), [x.emergency_name, x.emergency_relation, x.emergency_phone].filter(Boolean).join(' · ')]];
    modal.firstChild.innerHTML = `<div class="modal-h">${av(e, true)}<div><h3>${esc(x.name)}</h3><p>${chip(e.s)}</p></div></div>
      <dl class="kv">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v || '—')}</dd></div>`).join('')}</dl>
      <div class="modal-f"><button class="btn ghost" data-shut>${L('Close', 'បិទ')}</button></div>`;
    openM('m-emp');
  }

  // ----- ក្រុមតាមនាយកដ្ឋាន -----
  function draw() {
    Object.assign(T.en, { nTeam: 'Employees', nTeams: 'Teams', t_teams: 'Teams', s_teams: 'Grouped by department' });
    Object.assign(T.km, { nTeam: 'បុគ្គលិក', nTeams: 'ក្រុម', t_teams: 'ក្រុម', s_teams: 'បែងចែកតាមនាយកដ្ឋាន' });
    $$('[data-go="team"] [data-i18n="nTeam"]').forEach(n => { n.textContent = t('nTeam'); });
    link.lastChild.textContent = mobile.lastChild.textContent = t('nTeams');

    const cards = [0, 1, 2, 3, 4, 5, -1].map(d => {
      const list = E.filter(e => e.d === d);
      if (d === -1 && !list.length) return '';
      const here = list.filter(e => e.s === 'ok' || e.s === 'late').length;
      const title = d === -1 ? L('No department', 'គ្មាននាយកដ្ឋាន') : t('d' + d);
      return `<div class="card"><div class="card-h"><h2>${title}</h2>
        <span class="hint grow">${list.length} ${L('people', 'នាក់')} · ${L('present', 'មកធ្វើការ')} ${here}</span></div>
        <div class="list" style="margin-top:12px">${list.map(e =>
          `<div class="it" data-emp="${num(e)}" style="cursor:pointer">${person(e)}<span class="t"><b>${e.pos[0] || '—'}</b>${chip(e.s)}</span></div>`
        ).join('') || `<div class="it empty">${L('No members yet', 'មិនទាន់មានសមាជិក')}</div>`}</div></div>`;
    }).join('');
    section.innerHTML = `<div style="display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));align-items:start">${cards}</div>`;
  }

  window.addEventListener('click', ev => {
    const member = ev.target.closest('#v-teams [data-emp]');
    const eye = ev.target.closest('#empRows [data-view]');
    if (member) return detail(Number(member.dataset.emp));
    if (eye && !eye.previousElementSibling) {
      ev.stopPropagation();
      detail(Number(eye.parentElement.querySelector('[data-del]').dataset.del.slice(3)));
    }
  }, true);

  const base = renderAll;
  renderAll = () => { draw(); base(); };
  renderAll();
})();
