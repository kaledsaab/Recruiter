/* Recruitment Portal — single page front-end (vanilla JS, hash routing) */
const state = { token: localStorage.getItem('token'), user: JSON.parse(localStorage.getItem('user') || 'null'), stream: null };
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (s) => (s ? new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`).toLocaleString() : '-');
const ROLE_LABEL = { admin: 'Administrator', recruiter: 'Recruiting company', client: 'Client', candidate: 'Employee / Candidate' };
const DOC_TYPES = ['passport', 'photo', 'visa', 'contract', 'medical', 'police_clearance', 'ticket', 'other'];

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  let body = opts.body;
  if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  const res = await fetch(`/api${path}`, { ...opts, headers, body });
  if (res.status === 401 && state.token) { logout(); throw new Error('Session expired'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500);
}

function formData(form) { return Object.fromEntries(new FormData(form).entries()); }

function logout() {
  localStorage.clear(); state.token = null; state.user = null;
  state.stream?.close(); state.stream = null;
  location.hash = '#/login'; render();
}

/* ---------------- Layout ---------------- */
function navLinks() {
  const r = state.user.role;
  const links = [['#/', 'Applications']];
  if (r === 'admin' || r === 'recruiter') links.push(['#/new', 'New application'], ['#/users', r === 'admin' ? 'Users' : 'Clients & candidates'], ['#/company-docs', 'Company documents']);
  if (r === 'admin') links.push(['#/stages', 'Steps'], ['#/deliveries', 'Notification log']);
  return links.map(([h, t]) => `<a href="${h}" class="${location.hash === h || (h === '#/' && (location.hash === '' || location.hash === '#/')) ? 'active' : ''}">${t}</a>`).join('');
}

/* Phone navigation: bottom tab bar + "More" sheet */
const ICONS = {
  home: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><path d="M16 4.5a3 3 0 0 1 0 6M17.5 14c1.9.6 3.1 2.3 3.5 5"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c1-3.8 4-5.8 7.5-5.8s6.5 2 7.5 5.8"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  steps: '<circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><path d="M6 8v8M11 6h9M11 18h9M11 12h9"/>',
  log: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
  out: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
};
const icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

function isActive(h) {
  const cur = (location.hash || '#/').split('?')[0];
  if (h === '#/') return cur === '#/' || cur === '#' || cur.startsWith('#/applications/');
  return cur === h;
}

function tabbarHtml() {
  const r = state.user.role;
  const staff = r === 'admin' || r === 'recruiter';
  const tab = (h, ic, label, extra = '') => `<a href="${h}" class="tab ${isActive(h) ? 'active' : ''}" ${extra}>${icon(ic)}<span>${label}</span></a>`;
  return [
    tab('#/', 'home', 'Applications'),
    staff ? tab('#/users', 'users', r === 'admin' ? 'Users' : 'People') : tab('#/profile', 'user', 'Profile'),
    staff ? `<a href="#/new" class="tab tab-new ${isActive('#/new') ? 'active' : ''}" aria-label="New application"><span class="fab">${icon('plus')}</span><span>New</span></a>` : '',
    `<button type="button" class="tab" id="tab-bell">${icon('bell')}<span>Alerts</span><i id="tab-badge" class="tab-badge" hidden></i></button>`,
    `<button type="button" class="tab ${['#/company-docs', '#/stages', '#/deliveries', '#/profile'].some(isActive) && staff ? 'active' : ''}" id="tab-more">${icon('more')}<span>More</span></button>`,
  ].join('');
}

function openSheet(html) {
  $('#sheet').innerHTML = `<div class="sheet-handle"></div>${html}`;
  $('#sheet').hidden = false; $('#sheet-backdrop').hidden = false;
  document.body.classList.add('sheet-open');
}
function closeSheet() {
  $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true;
  document.body.classList.remove('sheet-open');
}

function openMore() {
  const r = state.user.role;
  const items = [['#/profile', 'user', 'My profile']];
  if (r === 'admin' || r === 'recruiter') items.push(['#/company-docs', 'doc', 'Company documents']);
  if (r === 'admin') items.push(['#/stages', 'steps', 'Tracking steps'], ['#/deliveries', 'log', 'Notification log']);
  openSheet(`
    <div class="sheet-user">${icon('user')}<div><b>${esc(state.user.name)}</b><small>${esc(state.user.email || '')} · ${ROLE_LABEL[state.user.role]}</small></div></div>
    <div class="sheet-list">
      ${items.map(([h, ic, t]) => `<a href="${h}" class="sheet-item">${icon(ic)}<span>${t}</span>${icon('chevron', 'chev')}</a>`).join('')}
      <button type="button" class="sheet-item danger" id="sheet-logout">${icon('out')}<span>Log out</span></button>
    </div>`);
  $('#sheet-logout').onclick = () => { closeSheet(); logout(); };
  document.querySelectorAll('#sheet a').forEach((a) => a.addEventListener('click', closeSheet));
}

async function refreshBadge() {
  if (!state.token) return;
  const { unread } = await api('/notifications?unread=1');
  for (const b of [$('#badge'), $('#tab-badge')]) { if (b) { b.hidden = !unread; b.textContent = unread > 99 ? '99+' : unread; } }
}

function startStream() {
  if (state.stream || !state.token) return;
  state.stream = new EventSource(`/api/notifications/stream?token=${encodeURIComponent(state.token)}`);
  state.stream.addEventListener('notification', (e) => {
    const n = JSON.parse(e.data);
    toast(`🔔 ${n.title}`);
    refreshBadge();
    if ('Notification' in window && Notification.permission === 'granted') new Notification(n.title, { body: n.body });
  });
}

const isPhone = () => window.matchMedia('(max-width: 720px)').matches;

async function openNotifications() {
  const phone = isPhone();
  const panel = $('#notif-panel');
  if (!phone && !panel.hidden) { panel.hidden = true; return; }
  const { items } = await api('/notifications');
  const html = `<div class="row" style="padding:10px 14px;justify-content:space-between;align-items:center"><b>Notifications</b><button class="link" id="markall">Mark all read</button></div>` +
    (items.map((n) => `<div class="n ${n.read_at ? '' : 'unread'}" data-app="${n.application_id || ''}"><b>${esc(n.title)}</b><div>${esc(n.body)}</div><small>${fmtDate(n.created_at)}</small></div>`).join('') || '<div class="n muted">No notifications yet</div>');
  const box = phone ? (openSheet(`<div class="sheet-notifs">${html}</div>`), $('#sheet')) : ((panel.innerHTML = html), (panel.hidden = false), panel);
  const close = () => (phone ? closeSheet() : (panel.hidden = true));
  $('#markall', box).onclick = async () => { await api('/notifications/read', { method: 'POST', body: {} }); close(); refreshBadge(); };
  box.querySelectorAll('.n[data-app]').forEach((el) => el.addEventListener('click', () => {
    if (el.dataset.app) { location.hash = `#/applications/${el.dataset.app}`; close(); }
  }));
  await api('/notifications/read', { method: 'POST', body: {} }); refreshBadge();
}

/* ---------------- Views ---------------- */
function stepsHtml(progress) {
  return `<div class="steps">${progress.steps.map((s, i) => `<div class="step ${s.state}"><div class="dot">${s.state === 'done' ? '✓' : i + 1}</div>${esc(s.name)}</div>`).join('')}</div>`;
}

function authShell(inner) {
  return `
  <div class="auth">
    <aside class="auth-brand">
      <img src="logo-light.png" alt="PRIME">
      <div class="accent"></div>
      <h2>Recruitment Portal</h2>
      <p>Clients, employees and recruiting companies follow every application step by step, from the first step to arrival.</p>
    </aside>
    <section class="auth-main">${inner}</section>
  </div>`;
}

function viewLogin() {
  $('#view').innerHTML = authShell(`
    <div class="card"><h1>Sign in</h1>
      <form id="login"><label>Email</label><input name="email" type="email" required autocomplete="username">
      <label style="margin-top:12px">Password</label><input name="password" type="password" required autocomplete="current-password">
      <button style="margin-top:16px;width:100%">Sign in</button></form>
      <div class="auth-links"><a href="#/forgot">Forgot password?</a></div>
    </div>
    <div class="card"><h2>Track an application</h2>
      <form id="track" class="grid"><div><label>Reference</label><input name="reference" placeholder="APP-2026-XXXXXX" required></div>
      <div><label>Passport number</label><input name="passport" required></div><button class="gold">Check status</button></form>
      <div id="track-result"></div>
    </div>`);
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/auth/login', { method: 'POST', body: formData(e.target) });
      state.token = r.token; state.user = r.user;
      localStorage.setItem('token', r.token); localStorage.setItem('user', JSON.stringify(r.user));
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      location.hash = '#/'; render();
    } catch (err) { toast(err.message); }
  };
  $('#track').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const a = await api(`/track?${new URLSearchParams(formData(e.target))}`);
      $('#track-result').innerHTML = `<p style="margin-top:14px"><b>${esc(a.candidate_name)}</b> — ${esc(a.profession)}, ${esc(a.nationality)}<br>Current step: <span class="pill">${esc(a.current_stage_name)}</span></p>${stepsHtml(a.progress)}`;
    } catch (err) { $('#track-result').innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  };
}

function viewForgot(params) {
  const email = params.get('email') || '';
  const codeStep = params.get('step') === 'code';
  $('#view').innerHTML = authShell(codeStep ? `
    <div class="card"><h1>Set a new password</h1>
      <p class="muted">Enter the 6-digit code we sent to the WhatsApp number on your account. The code is valid for 15 minutes.</p>
      <form id="reset">
        <label>Email</label><input name="email" type="email" required value="${esc(email)}" autocomplete="username">
        <label style="margin-top:12px">Code</label><input name="code" required inputmode="numeric" pattern="[0-9 ]{6,7}" maxlength="7" autocomplete="one-time-code" placeholder="123456">
        <label style="margin-top:12px">New password</label><input name="password" type="password" required minlength="6" autocomplete="new-password">
        <label style="margin-top:12px">Confirm new password</label><input name="confirm" type="password" required minlength="6" autocomplete="new-password">
        <button style="margin-top:16px;width:100%">Save new password</button>
      </form>
      <div class="auth-links"><a href="#/forgot?email=${encodeURIComponent(email)}">Send a new code</a><a href="#/login">Back to sign in</a></div>
    </div>` : `
    <div class="card"><h1>Forgot password</h1>
      <p class="muted">Enter the email you sign in with. We will send a reset code to the WhatsApp number on that account.</p>
      <form id="forgot"><label>Email</label><input name="email" type="email" required value="${esc(email)}" autocomplete="username">
        <button style="margin-top:16px;width:100%">Send reset code</button></form>
      <div class="auth-links"><a href="#/forgot?step=code&email=${encodeURIComponent(email)}">I already have a code</a><a href="#/login">Back to sign in</a></div>
      <p class="hint" style="margin-top:14px">No WhatsApp number on your account? Ask your administrator to set a new password for you.</p>
    </div>`);
  if (codeStep) {
    $('#reset').onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      if (d.password !== d.confirm) return toast('The two passwords do not match');
      try {
        await api('/auth/reset', { method: 'POST', body: { email: d.email, code: d.code, password: d.password } });
        toast('Password changed. You can sign in now.');
        location.hash = '#/login';
      } catch (err) { toast(err.message); }
    };
  } else {
    $('#forgot').onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      try {
        const r = await api('/auth/forgot', { method: 'POST', body: { email: d.email } });
        toast(r.message);
        location.hash = `#/forgot?step=code&email=${encodeURIComponent(d.email)}`;
      } catch (err) { toast(err.message); }
    };
  }
}

async function viewApplications(params) {
  const q = params.get('q') || '';
  const stageId = params.get('stage') || '';
  const [summary, apps] = await Promise.all([
    api('/applications/summary'),
    api(`/applications?${new URLSearchParams({ ...(q && { q }), ...(stageId && { stage_id: stageId }) })}`),
  ]);
  const pct = (a) => (a.step_count ? Math.round(((a.current_stage_final ? a.step_index : a.step_index - 1) / a.step_count) * 100) : 0);
  const total = summary.reduce((n, s) => n + s.count, 0);
  const staff = ['admin', 'recruiter'].includes(state.user.role);
  $('#view').innerHTML = `
    <div class="page-head"><h1>Applications</h1>${staff ? '<a class="btn desktop-only" href="#/new">+ New application</a>' : ''}</div>
    <div class="stats" style="margin-bottom:18px">
      <div class="stat stat-all ${!stageId ? 'sel' : ''}" data-stage=""><b>${total}</b><span>All</span></div>
      ${summary.map((s) => `<div class="stat ${String(s.id) === stageId ? 'sel' : ''}" data-stage="${s.id}"><b>${s.count}</b><span>${esc(s.name)}</span></div>`).join('')}</div>
    <div class="card list-card">
      <form id="search" class="search-row"><input name="q" type="search" value="${esc(q)}" placeholder="Search name, reference, passport…" aria-label="Search applications"><button aria-label="Search">Search</button>${q || stageId ? '<a class="btn secondary" href="#/">Clear</a>' : ''}</form>
      <p class="list-count muted">${apps.length} application${apps.length === 1 ? '' : 's'}${stageId ? ` in <b>${esc(summary.find((s) => String(s.id) === stageId)?.name || '')}</b>` : ''}${q ? ` matching “${esc(q)}”` : ''}</p>
      <div class="desktop-only table-wrap"><table><thead><tr><th>Reference</th><th>Name</th><th>Profession</th><th>Nationality</th><th>Client</th><th>Current step</th><th>Progress</th></tr></thead>
      <tbody>${apps.map((a) => `<tr class="click" data-id="${a.id}"><td>${esc(a.reference)}</td><td>${esc(a.candidate_name)}</td><td>${esc(a.profession)}</td><td>${esc(a.nationality)}</td><td>${esc(a.client_company || a.client_name || '-')}</td>
        <td><span class="pill ${a.current_stage_final ? 'ok' : ''}">${esc(a.current_stage_name || '-')}</span></td>
        <td><div class="bar"><i style="width:${pct(a)}%"></i></div><small class="muted">${a.step_index}/${a.step_count}</small></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No applications found</td></tr>'}</tbody></table></div>
      <div class="app-cards phone-only">${apps.map((a) => `
        <a class="app-card" href="#/applications/${a.id}">
          <div class="app-card-top"><div class="avatar">${esc(initials(a.candidate_name))}</div>
            <div class="app-card-main"><b>${esc(a.candidate_name)}</b><small>${esc(a.profession)} · ${esc(a.nationality)}</small></div>
            ${icon('chevron', 'chev')}</div>
          <div class="app-card-meta"><span class="pill ${a.current_stage_final ? 'ok' : ''}">${esc(a.current_stage_name || '-')}</span><small class="muted">${esc(a.client_company || a.client_name || '')}</small></div>
          <div class="app-card-progress"><div class="bar"><i style="width:${pct(a)}%"></i></div><small>${a.step_index}/${a.step_count}</small></div>
          <small class="ref">${esc(a.reference)}</small>
        </a>`).join('') || '<div class="empty">No applications found</div>'}</div>
    </div>`;
  $('#search').onsubmit = (e) => { e.preventDefault(); const v = formData(e.target).q; location.hash = `#/?${new URLSearchParams({ ...(v && { q: v }), ...(stageId && { stage: stageId }) })}`; };
  document.querySelectorAll('.stat').forEach((el) => (el.onclick = () => {
    const s = el.dataset.stage;
    location.hash = !s || s === stageId ? `#/${q ? `?q=${encodeURIComponent(q)}` : ''}` : `#/?${new URLSearchParams({ stage: s, ...(q && { q }) })}`;
  }));
  if (isPhone()) { const sel = $('.stat.sel'); if (sel) sel.parentElement.scrollLeft = sel.offsetLeft - sel.parentElement.offsetLeft - 14; }
  document.querySelectorAll('tr.click').forEach((el) => (el.onclick = () => (location.hash = `#/applications/${el.dataset.id}`)));
}

function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

async function download(docId, name) {
  const res = await fetch(`/api/documents/${docId}/download`, { headers: { Authorization: `Bearer ${state.token}` } });
  if (!res.ok) return toast('Download failed');
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function viewApplication(id) {
  const a = await api(`/applications/${id}`);
  const canEdit = ['admin', 'recruiter'].includes(state.user.role);
  const stageOptions = a.progress.steps.map((s) => `<option value="${s.id}" ${s.id === a.current_stage_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  $('#view').innerHTML = `
    <a class="back" href="#/">← Applications</a>
    <div class="detail-head">
      <div class="avatar lg">${esc(initials(a.candidate_name))}</div>
      <div><h1>${esc(a.candidate_name)}</h1><p class="muted">${esc(a.profession)} · ${esc(a.nationality)} · <span class="ref">${esc(a.reference)}</span></p></div>
    </div>
    <div class="card"><div class="progress-head"><h2>Progress</h2><span class="pill ${a.progress.percent === 100 ? 'ok' : 'gold'}">${a.progress.percent}%</span></div>
      <div class="bar big"><i style="width:${a.progress.percent}%"></i></div>
      ${stepsHtml(a.progress)}
      ${canEdit ? `<form id="stage" class="stage-form">
        <div class="stage-quick"><button type="button" class="secondary" id="prev">← Previous</button><button type="button" class="gold" id="next">Next step →</button></div>
        <div class="stage-fields">
          <div><label>Move to step</label><select name="stage_id">${stageOptions}</select></div>
          <div class="grow"><label>Comment (sent to concerned parties)</label><input name="comment" placeholder="Optional"></div>
          <button>Update status</button>
        </div></form>` : ''}
    </div>
    <div class="grid">
      <div class="card"><h2>Details</h2>
        <table>
          <tr><th>Name</th><td>${esc(a.candidate_name)}</td></tr>
          <tr><th>Profession</th><td>${esc(a.profession)}</td></tr>
          <tr><th>Nationality</th><td>${esc(a.nationality)}</td></tr>
          <tr><th>Passport no.</th><td>${esc(a.passport_number || '-')}</td></tr>
          <tr><th>Passport copy</th><td>${a.passport_file_id ? `<button class="link" data-dl="${a.passport_file_id}" data-name="passport">Download</button>` : '<span class="muted">Not uploaded</span>'}</td></tr>
          <tr><th>Client</th><td>${esc(a.client_company || a.client_name || '-')}</td></tr>
          <tr><th>Recruiter</th><td>${esc(a.recruiter_company || a.recruiter_name || '-')}</td></tr>
          <tr><th>Employee account</th><td>${esc(a.candidate_user_name || '-')}</td></tr>
          <tr><th>Arrival date</th><td>${esc(a.arrival_date || '-')}</td></tr>
          <tr><th>In current step since</th><td>${fmtDate(a.stage_entered_at)}</td></tr>
          ${a.notes ? `<tr><th>Notes</th><td>${esc(a.notes)}</td></tr>` : ''}
        </table>
      </div>
      <div class="card"><h2>History</h2><ul class="timeline">${a.history.map((h) => `<li><b>${esc(h.to_stage || '-')}</b>${h.from_stage ? ` <span class="muted">from ${esc(h.from_stage)}</span>` : ''}<br><small class="muted">${fmtDate(h.changed_at)} · ${esc(h.changed_by_name || '')}</small>${h.comment ? `<br>${esc(h.comment)}` : ''}</li>`).join('')}</ul></div>
    </div>
    <div class="card"><h2>Documents</h2>
      ${canEdit ? `<form id="upload" class="row upload-form" style="margin-bottom:14px">
        <div><label>Type</label><select name="doc_type">${DOC_TYPES.map((t) => `<option>${t}</option>`).join('')}</select></div>
        <div><label>Step</label><select name="stage_id">${stageOptions}</select></div>
        <div class="grow"><label>File (PDF, image, Word — max 15 MB)</label><input type="file" name="file" required></div><button>Upload</button></form>` : ''}
      <table class="rtable"><thead><tr><th>Type</th><th>File</th><th>Step</th><th>Uploaded</th><th></th></tr></thead><tbody>
      ${a.documents.map((d) => `<tr><td data-label="Type"><span class="pill">${esc(d.doc_type)}</span></td><td data-label="File" class="file">${esc(d.original_name)}</td><td data-label="Step">${esc(d.stage_name || '-')}</td><td data-label="Uploaded">${fmtDate(d.uploaded_at)}<br><small class="muted">${esc(d.uploaded_by_name || '')}</small></td>
        <td class="actions"><button class="link" data-dl="${d.id}" data-name="${esc(d.original_name)}">Download</button>${canEdit ? ` · <button class="link" data-del="${d.id}">Delete</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No documents yet</td></tr>'}
      </tbody></table></div>
    ${canEdit ? `<div class="card"><h2>Edit details</h2><form id="edit" class="grid">
      ${['candidate_name', 'profession', 'nationality', 'passport_number', 'arrival_date'].map((f) => `<div><label>${f.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())}</label><input name="${f}" ${f === 'arrival_date' ? 'type="date"' : ''} value="${esc(a[f] || '')}"></div>`).join('')}
      <div style="grid-column:1/-1"><label>Notes</label><textarea name="notes">${esc(a.notes || '')}</textarea></div><div><button>Save</button></div></form></div>` : ''}`;

  document.querySelectorAll('[data-dl]').forEach((b) => (b.onclick = () => download(b.dataset.dl, b.dataset.name)));
  if (!canEdit) return;
  const move = async (body) => { try { await api(`/applications/${id}/stage`, { method: 'POST', body }); toast('Status updated — parties notified'); viewApplication(id); } catch (e) { toast(e.message); } };
  $('#stage').onsubmit = (e) => { e.preventDefault(); move(formData(e.target)); };
  $('#next').onclick = () => move({ direction: 'next', comment: $('#stage [name=comment]').value });
  $('#prev').onclick = () => move({ direction: 'previous', comment: $('#stage [name=comment]').value });
  $('#upload').onsubmit = async (e) => {
    e.preventDefault();
    try { await api(`/applications/${id}/documents`, { method: 'POST', body: new FormData(e.target) }); toast('Document uploaded'); viewApplication(id); } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Delete this document?')) return;
    try { await api(`/documents/${b.dataset.del}`, { method: 'DELETE' }); viewApplication(id); } catch (err) { toast(err.message); }
  }));
  $('#edit').onsubmit = async (e) => {
    e.preventDefault();
    try { await api(`/applications/${id}`, { method: 'PUT', body: formData(e.target) }); toast('Saved'); viewApplication(id); } catch (err) { toast(err.message); }
  };
}

async function viewNew() {
  const [clients, candidates, recruiters] = await Promise.all([
    api('/users?role=client'), api('/users?role=candidate'), state.user.role === 'admin' ? api('/users?role=recruiter') : Promise.resolve([]),
  ]);
  const opts = (list) => `<option value="">— none —</option>${list.map((u) => `<option value="${u.id}">${esc(u.company ? `${u.company} (${u.name})` : u.name)}</option>`).join('')}`;
  $('#view').innerHTML = `<h1>New application</h1>
    <form id="new" class="card">
      <div class="grid">
        <div><label>Name *</label><input name="candidate_name" required></div>
        <div><label>Profession *</label><input name="profession" required></div>
        <div><label>Nationality *</label><input name="nationality" required></div>
        <div><label>Passport number</label><input name="passport_number"></div>
        <div><label>Passport copy</label><input type="file" name="passport_file" accept="application/pdf,image/*"></div>
        <div><label>Client</label><select name="client_id">${opts(clients)}</select></div>
        <div><label>Employee / candidate login</label><select name="candidate_user_id">${opts(candidates)}</select></div>
        ${state.user.role === 'admin' ? `<div><label>Recruiting company</label><select name="recruiter_id">${opts(recruiters)}</select></div>` : ''}
        <div style="grid-column:1/-1"><label>Notes</label><textarea name="notes"></textarea></div>
      </div>
      <p class="muted">Need a new client or employee login? Create it under <a href="#/users">${state.user.role === 'admin' ? 'Users' : 'Clients & candidates'}</a>.</p>
      <button>Create application</button>
    </form>`;
  $('#new').onsubmit = async (e) => {
    e.preventDefault();
    const data = formData(e.target);
    const file = data.passport_file; delete data.passport_file;
    for (const k of ['client_id', 'candidate_user_id', 'recruiter_id']) data[k] = data[k] ? Number(data[k]) : null;
    try {
      const app = await api('/applications', { method: 'POST', body: data });
      if (file && file.size) {
        const fd = new FormData(); fd.append('file', file); fd.append('doc_type', 'passport');
        await api(`/applications/${app.id}/documents`, { method: 'POST', body: fd });
      }
      toast(`Application ${app.reference} created`);
      location.hash = `#/applications/${app.id}`;
    } catch (err) { toast(err.message); }
  };
}

async function viewUsers() {
  const users = await api('/users');
  const isAdmin = state.user.role === 'admin';
  const roles = isAdmin ? ['client', 'candidate', 'recruiter', 'admin'] : ['client', 'candidate'];
  $('#view').innerHTML = `<h1>${state.user.role === 'admin' ? 'Users' : 'Clients & candidates'}</h1>
    <form id="newuser" class="card"><h2>Create account</h2><div class="grid">
      <div><label>Role</label><select name="role">${roles.map((r) => `<option value="${r}">${ROLE_LABEL[r]}</option>`).join('')}</select></div>
      <div><label>Full name *</label><input name="name" required></div>
      <div><label>Email *</label><input name="email" type="email" required></div>
      <div><label>WhatsApp number</label><input name="phone" placeholder="e.g. 971501234567"></div>
      <div><label>Company</label><input name="company"></div>
      <div><label>Initial password * (min. 6 characters)</label><input name="password" required minlength="6"></div>
    </div><button style="margin-top:12px">Create</button></form>
    <div class="card table-wrap"><table class="rtable"><thead><tr><th>Name</th><th>Email</th><th>WhatsApp</th><th>Role</th><th>Company</th>${isAdmin ? '<th>Status</th><th></th>' : ''}</tr></thead><tbody>
    ${users.map((u) => `<tr><td data-label="Name" class="title">${esc(u.name)}</td><td data-label="Email">${esc(u.email)}</td><td data-label="WhatsApp">${esc(u.phone || '-')}</td><td data-label="Role">${ROLE_LABEL[u.role]}</td><td data-label="Company">${esc(u.company || '-')}</td>
      ${isAdmin ? `<td data-label="Status">${u.id === state.user.id ? '<span class="pill ok">active</span>' : `<span class="pill ${u.active ? 'ok' : ''}">${u.active ? 'active' : 'inactive'}</span> <button class="link" data-toggle="${u.id}" data-active="${u.active}">${u.active ? 'Deactivate' : 'Activate'}</button>`}</td>
      <td class="actions"><button class="secondary" data-edit="${u.id}">Edit</button></td>` : ''}</tr>
      ${isAdmin ? `<tr class="edit-row" data-editrow="${u.id}" hidden><td colspan="7"><form class="grid" data-editform="${u.id}">
        <div><label>Full name</label><input name="name" required value="${esc(u.name)}"></div>
        <div><label>Email (used to sign in)</label><input name="email" type="email" required value="${esc(u.email)}"></div>
        <div><label>WhatsApp number</label><input name="phone" value="${esc(u.phone || '')}" placeholder="971501234567"></div>
        <div><label>Company</label><input name="company" value="${esc(u.company || '')}"></div>
        <div><label>New password</label><input name="password" type="text" minlength="6" placeholder="Leave empty to keep" autocomplete="off"><div class="hint">Set a new password if the user forgot theirs.</div></div>
        <div class="row" style="align-items:center"><button>Save changes</button><button type="button" class="secondary" data-cancel="${u.id}">Cancel</button></div>
      </form></td></tr>` : ''}`).join('')}
    </tbody></table></div>`;
  $('#newuser').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/users', { method: 'POST', body: formData(e.target) }); toast('Account created'); viewUsers(); } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = async () => {
    try { await api(`/users/${b.dataset.toggle}`, { method: 'PUT', body: { active: b.dataset.active !== '1' } }); viewUsers(); } catch (err) { toast(err.message); }
  }));
  const editRow = (id) => $(`[data-editrow="${id}"]`);
  document.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => { const r = editRow(b.dataset.edit); r.hidden = !r.hidden; }));
  document.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = () => { editRow(b.dataset.cancel).hidden = true; }));
  document.querySelectorAll('[data-editform]').forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(f);
    if (!d.password) delete d.password;
    try {
      const u = await api(`/users/${f.dataset.editform}`, { method: 'PUT', body: d });
      if (u.id === state.user.id) { state.user = { ...state.user, ...u }; localStorage.setItem('user', JSON.stringify(state.user)); }
      toast(d.password ? 'Saved — new password set' : 'Saved');
      viewUsers();
    } catch (err) { toast(err.message); }
  }));
}

async function viewStages() {
  const stages = await api('/stages?all=1');
  const active = stages.filter((s) => s.active);
  $('#view').innerHTML = `<h1>Tracking steps</h1>
    <p class="muted">Rename, add, remove or reorder steps. "Follow-up days" controls when automatic reminders are sent if an application stays in a step too long (empty = default).</p>
    <div class="card"><table><thead><tr><th>#</th><th>Name</th><th>Description</th><th>Follow-up days</th><th>Final (arrival)</th><th>Order</th><th></th></tr></thead><tbody>
    ${active.map((s, i) => `<tr data-id="${s.id}"><td>${i + 1}</td><td><input name="name" value="${esc(s.name)}"></td><td><input name="description" value="${esc(s.description || '')}"></td>
      <td><input name="sla_days" type="number" min="0" style="width:90px" value="${s.sla_days ?? ''}"></td><td><input name="is_final" type="checkbox" style="width:auto" ${s.is_final ? 'checked' : ''}></td>
      <td><button class="secondary" data-up ${i === 0 ? 'disabled' : ''}>↑</button> <button class="secondary" data-down ${i === active.length - 1 ? 'disabled' : ''}>↓</button></td>
      <td><button data-save>Save</button> <button class="danger" data-del>Remove</button></td></tr>`).join('')}
    </tbody></table></div>
    <form id="addstage" class="card row"><div style="flex:1"><label>New step name</label><input name="name" required></div>
      <div><label>Insert at position</label><input name="position" type="number" min="1" value="${active.length + 1}" style="width:110px"></div>
      <div><label>Follow-up days</label><input name="sla_days" type="number" min="0" style="width:110px"></div><button>Add step</button></form>
    ${stages.some((s) => !s.active) ? `<div class="card"><h2>Removed steps</h2>${stages.filter((s) => !s.active).map((s) => `<span class="pill">${esc(s.name)}</span> <button class="link" data-restore="${s.id}">restore</button> `).join(' ')}</div>` : ''}`;

  const ids = active.map((s) => s.id);
  const reorder = async (i, j) => { [ids[i], ids[j]] = [ids[j], ids[i]]; await api('/stages/reorder', { method: 'PUT', body: { ids } }); viewStages(); };
  document.querySelectorAll('tr[data-id]').forEach((tr, i) => {
    const id = tr.dataset.id;
    $('[data-up]', tr).onclick = () => reorder(i, i - 1);
    $('[data-down]', tr).onclick = () => reorder(i, i + 1);
    $('[data-save]', tr).onclick = async () => {
      const sla = $('[name=sla_days]', tr).value;
      try {
        await api(`/stages/${id}`, { method: 'PUT', body: { name: $('[name=name]', tr).value, description: $('[name=description]', tr).value, sla_days: sla === '' ? null : Number(sla), is_final: $('[name=is_final]', tr).checked } });
        toast('Step saved');
      } catch (e) { toast(e.message); }
    };
    $('[data-del]', tr).onclick = async () => {
      if (!confirm('Remove this step?')) return;
      try { await api(`/stages/${id}`, { method: 'DELETE' }); viewStages(); } catch (e) { toast(e.message); }
    };
  });
  document.querySelectorAll('[data-restore]').forEach((b) => (b.onclick = async () => { await api(`/stages/${b.dataset.restore}`, { method: 'PUT', body: { active: true } }); viewStages(); }));
  $('#addstage').onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    try { await api('/stages', { method: 'POST', body: { name: d.name, position: Number(d.position) || undefined, sla_days: d.sla_days ? Number(d.sla_days) : null } }); viewStages(); } catch (err) { toast(err.message); }
  };
}

async function viewCompanyDocs() {
  const docs = await api('/company-documents');
  $('#view').innerHTML = `<h1>Company documents</h1>
    <form id="cdoc" class="card row"><div><label>Type</label><select name="doc_type"><option>trade_license</option><option>registration</option><option>agreement</option><option>other</option></select></div>
      <div style="flex:1"><label>File</label><input type="file" name="file" required></div><button>Upload</button></form>
    <div class="card"><table><thead><tr><th>Type</th><th>File</th><th>Company</th><th>Uploaded</th><th></th></tr></thead><tbody>
    ${docs.map((d) => `<tr><td><span class="pill">${esc(d.doc_type)}</span></td><td>${esc(d.original_name)}</td><td>${esc(d.company || d.uploaded_by_name)}</td><td>${fmtDate(d.uploaded_at)}</td>
      <td><button class="link" data-dl="${d.id}" data-name="${esc(d.original_name)}">Download</button> · <button class="link" data-del="${d.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No documents yet</td></tr>'}
    </tbody></table></div>`;
  $('#cdoc').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/company-documents', { method: 'POST', body: new FormData(e.target) }); toast('Uploaded'); viewCompanyDocs(); } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-dl]').forEach((b) => (b.onclick = () => download(b.dataset.dl, b.dataset.name)));
  document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { if (confirm('Delete?')) { await api(`/documents/${b.dataset.del}`, { method: 'DELETE' }); viewCompanyDocs(); } }));
}

async function viewDeliveries() {
  const [rows, health] = await Promise.all([api('/notifications/deliveries'), api('/health')]);
  $('#view').innerHTML = `<h1>Notification log</h1>
    <div class="card row" style="justify-content:space-between"><div>WhatsApp: <span class="pill">${health.whatsapp}</span> &nbsp; Push: <span class="pill">${health.push}</span>
      <div class="muted" style="font-size:13px">"console" means the channel is not configured yet and messages are written to the server log.</div></div>
      <button id="runfu">Run follow-ups now</button></div>
    <div class="card"><table><thead><tr><th>Time</th><th>User</th><th>Notification</th><th>Channel</th><th>Status</th><th>Detail</th></tr></thead><tbody>
    ${rows.map((d) => `<tr><td>${fmtDate(d.created_at)}</td><td>${esc(d.user_name)}</td><td>${esc(d.title)}</td><td>${esc(d.channel)}</td><td><span class="pill ${d.status === 'sent' ? 'ok' : ''}">${esc(d.status)}</span></td><td class="muted">${esc(d.detail || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nothing sent yet</td></tr>'}
    </tbody></table></div>`;
  $('#runfu').onclick = async () => { const r = await api('/notifications/followups/run', { method: 'POST' }); toast(`Follow-up reminders sent for ${r.reminded} application(s)`); viewDeliveries(); };
}

async function viewProfile() {
  const me = await api('/auth/me');
  $('#view').innerHTML = `<h1>My profile</h1>
    <form id="profile" class="card">
      <h2>Account</h2>
      <div class="grid">
        <div><label>Name</label><input name="name" required value="${esc(me.name)}"></div>
        <div><label>Email (used to sign in)</label><input name="email" type="email" required value="${esc(me.email)}" autocomplete="username"></div>
        <div><label>WhatsApp number (international, digits only)</label><input name="phone" value="${esc(me.phone || '')}" placeholder="971501234567"><div class="hint">Also used to send you a code if you forget your password.</div></div>
      </div>
      <h2 style="margin-top:22px">Change password</h2>
      <div class="grid">
        <div><label>New password</label><input name="password" type="password" minlength="6" placeholder="Leave empty to keep" autocomplete="new-password"></div>
        <div><label>Confirm new password</label><input name="confirm" type="password" minlength="6" autocomplete="new-password"></div>
      </div>
      <div class="grid" style="margin-top:14px">
        <div><label>Current password</label><input name="current_password" type="password" autocomplete="current-password"><div class="hint">Required to change your email or password.</div></div>
      </div>
      <h2 style="margin-top:22px">Notifications</h2>
      <p><label style="display:inline"><input type="checkbox" name="notify_whatsapp" style="width:auto" ${me.notify_whatsapp ? 'checked' : ''}> WhatsApp notifications</label>
      &nbsp; <label style="display:inline"><input type="checkbox" name="notify_push" style="width:auto" ${me.notify_push ? 'checked' : ''}> Mobile app notifications</label></p>
      <p class="muted">Role: ${ROLE_LABEL[me.role]}${me.company ? ` · ${esc(me.company)}` : ''}</p>
      <button>Save</button></form>`;
  $('#profile').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = { name: f.name.value, email: f.email.value, phone: f.phone.value, notify_whatsapp: f.notify_whatsapp.checked, notify_push: f.notify_push.checked };
    if (f.password.value) {
      if (f.password.value !== f.confirm.value) return toast('The two new passwords do not match');
      body.password = f.password.value;
    }
    const emailChanged = f.email.value.trim().toLowerCase() !== me.email;
    if ((emailChanged || body.password) && !f.current_password.value) return toast('Enter your current password to change your email or password');
    if (f.current_password.value) body.current_password = f.current_password.value;
    try {
      const u = await api('/auth/me', { method: 'PUT', body });
      state.user = { ...state.user, ...u };
      localStorage.setItem('user', JSON.stringify(state.user));
      $('#who').textContent = `👤 ${state.user.name}`;
      toast('Profile saved');
      viewProfile();
    } catch (err) { toast(err.message); }
  };
}

/* ---------------- Router ---------------- */
async function render() {
  const hash = location.hash || '#/';
  document.body.classList.toggle('signed-out', !state.token);
  if (!state.token) {
    $('#topbar').hidden = true; $('#tabbar').hidden = true; closeSheet();
    const [p, q] = hash.slice(1).split('?');
    return p === '/forgot' ? viewForgot(new URLSearchParams(q || '')) : viewLogin();
  }
  $('#topbar').hidden = false;
  closeSheet();
  $('#nav').innerHTML = navLinks();
  $('#tabbar').innerHTML = tabbarHtml(); $('#tabbar').hidden = false;
  $('#tab-bell').onclick = openNotifications;
  $('#tab-more').onclick = openMore;
  $('#who').textContent = `👤 ${state.user.name}`;
  $('#who').classList.toggle('active', hash === '#/profile');
  startStream(); refreshBadge().catch(() => {});
  const [path, query] = hash.slice(1).split('?');
  const params = new URLSearchParams(query || '');
  try {
    let m;
    if ((m = path.match(/^\/applications\/(\d+)$/))) return await viewApplication(m[1]);
    switch (path) {
      case '/new': return await viewNew();
      case '/users': return await viewUsers();
      case '/stages': return await viewStages();
      case '/company-docs': return await viewCompanyDocs();
      case '/deliveries': return await viewDeliveries();
      case '/profile': return await viewProfile();
      default: return await viewApplications(params);
    }
  } catch (e) {
    $('#view').innerHTML = `<div class="card">${esc(e.message)}</div>`;
  }
}

$('#logout').onclick = logout;
$('#bell').onclick = openNotifications;
$('#sheet-backdrop').onclick = closeSheet;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
render();
