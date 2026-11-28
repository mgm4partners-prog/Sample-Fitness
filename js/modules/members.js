/* ==========================================================================
   GymFlow - modules/members.js
   Member directory: list/grid views, filters, bulk actions, add/edit form,
   CSV import with preview and CSV export.
   Exposes GM.members helpers that other modules (profile, check-in) reuse.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var STATUSES = ['active', 'frozen', 'expired', 'cancelled'];
  var GENDERS = [{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' },
    { value: 'non-binary', label: 'Non-binary' }, { value: 'undisclosed', label: 'Prefer not to say' }];

  var CSV_COLUMNS = [
    { key: 'firstName', label: 'First name' },
    { key: 'lastName', label: 'Last name' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Phone' },
    { key: 'dob', label: 'Date of birth' },
    { key: 'gender', label: 'Gender' },
    { key: 'address', label: 'Address' },
    { key: 'joinDate', label: 'Join date' },
    { key: 'status', label: 'Status', value: function (m) { return store.membershipState(m); } },
    { key: 'plan', label: 'Plan', value: function (m) { return store.planName(m.planId); } },
    { key: 'membershipStart', label: 'Membership start' },
    { key: 'membershipEnd', label: 'Membership end' },
    { key: 'trainer', label: 'Trainer', value: function (m) { return m.trainerId ? store.trainerName(m.trainerId) : ''; } },
    { key: 'emergencyName', label: 'Emergency contact' },
    { key: 'emergencyPhone', label: 'Emergency phone' },
    { key: 'tags', label: 'Tags' },
    { key: 'barcode', label: 'Barcode' },
    { key: 'notes', label: 'Notes' }
  ];

  /* ------------------------------------------------------------ helpers */
  function daysLeft(m) {
    if (!m.membershipEnd) return null;
    return u.diffDays(m.membershipEnd, new Date());
  }

  function isExpiring(m, days) {
    var d = daysLeft(m);
    var limit = days === undefined ? (store.getSettings().expiryReminderDays || 14) : days;
    return store.membershipState(m) === 'active' && d !== null && d >= 0 && d <= limit;
  }

  function generateBarcode() {
    var existing = u.indexBy(store.all('members'), 'barcode');
    var code;
    do {
      code = 'GF' + String(Math.floor(10000000 + Math.random() * 89999999));
    } while (existing[code]);
    return code;
  }

  function lastVisit(memberId) {
    var last = null;
    store.all('checkins').forEach(function (c) {
      if (c.memberId === memberId && (!last || c.timestamp > last)) last = c.timestamp;
    });
    return last;
  }

  function lastVisitIndex() {
    var idx = {};
    store.all('checkins').forEach(function (c) {
      if (!idx[c.memberId] || c.timestamp > idx[c.memberId]) idx[c.memberId] = c.timestamp;
    });
    return idx;
  }

  function memberBalance(memberId) {
    var due = 0;
    store.list('invoices', function (i) {
      return i.memberId === memberId && (i.status === 'sent' || i.status === 'overdue');
    }).forEach(function (inv) { due += Math.max(0, store.invoiceTotals(inv).balance); });
    return due;
  }

  function planEndDate(plan, start) {
    if (!plan) return '';
    var s = u.toDate(start || new Date());
    var days = Number(plan.durationDays) || 30;
    if (plan.billing === 'monthly' && days === 30) return u.isoDate(u.addDays(u.addMonths(s, 1), -1));
    if (plan.billing === 'quarterly' && days === 90) return u.isoDate(u.addDays(u.addMonths(s, 3), -1));
    if (plan.billing === 'annual' && days >= 365) return u.isoDate(u.addDays(u.addMonths(s, 12), -1));
    return u.isoDate(u.addDays(s, days - 1));
  }

  /* --------------------------------------------------------------- form */
  function memberFields(isNew) {
    var settings = store.getSettings();
    return [
      { type: 'section', label: 'Personal details' },
      { name: 'firstName', label: 'First name', required: true, col: 'half' },
      { name: 'lastName', label: 'Last name', required: true, col: 'half' },
      { name: 'email', label: 'Email', type: 'email', col: 'half',
        validate: function (v, vals) {
          if (!v) return null;
          var dup = store.list('members', function (m) { return m.email && m.email.toLowerCase() === v.toLowerCase() && m.id !== vals.id; });
          return dup.length ? 'Email already used by ' + u.fullName(dup[0]) : null;
        } },
      { name: 'phone', label: 'Phone', type: 'tel', col: 'half' },
      { name: 'dob', label: 'Date of birth', type: 'date', col: 'third' },
      { name: 'gender', label: 'Gender', type: 'select', options: GENDERS, col: 'third' },
      { name: 'joinDate', label: 'Join date', type: 'date', col: 'third', default: u.todayISO() },
      { name: 'address', label: 'Address', col: 'full' },
      { type: 'section', label: 'Membership' },
      { name: 'planId', label: 'Plan', type: 'select', options: ui.planOptions, col: 'half' },
      { name: 'status', label: 'Status', type: 'select', required: true, col: 'half',
        options: STATUSES.map(function (s) { return { value: s, label: u.titleCase(s) }; }), default: 'active' },
      { name: 'membershipStart', label: 'Start date', type: 'date', col: 'third', default: isNew ? u.todayISO() : '' },
      { name: 'membershipEnd', label: 'End date', type: 'date', col: 'third',
        help: isNew ? 'Leave empty to calculate from the plan' : '',
        validate: function (v, vals) {
          if (v && vals.membershipStart && u.diffDays(v, vals.membershipStart) < 0) return 'End must be after start';
          return null;
        } },
      { name: 'trainerId', label: 'Assigned trainer', type: 'select', options: ui.trainerOptions, col: 'third' },
      { name: 'barcode', label: 'Card barcode', col: 'half', help: 'Used at check-in. Leave empty to generate.' },
      { name: 'tags', label: 'Tags', type: 'tags', col: 'half', placeholder: 'e.g. student, morning, referral' },
      { type: 'section', label: 'Emergency contact' },
      { name: 'emergencyName', label: 'Contact name', col: 'half' },
      { name: 'emergencyPhone', label: 'Contact phone', type: 'tel', col: 'half' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 3, col: 'full',
        placeholder: settings.gymName + ' internal notes (injuries, goals, preferences)' },
      { name: 'id', type: 'hidden' }
    ];
  }

  function openForm(member, onSaved) {
    var isNew = !member;
    var values = member ? u.deepClone(member) : { status: 'active', joinDate: u.todayISO(), membershipStart: u.todayISO() };
    var m = ui.formModal({
      title: isNew ? 'Add member' : 'Edit ' + u.fullName(member),
      size: 'lg',
      fields: memberFields(isNew),
      values: values,
      submitLabel: isNew ? 'Create member' : 'Save changes',
      onOpen: function (dlg) {
        // When the plan changes on a new member, pre-fill the end date.
        var planSel = dlg.querySelector('[name="planId"]');
        var startIn = dlg.querySelector('[name="membershipStart"]');
        var endIn = dlg.querySelector('[name="membershipEnd"]');
        function recalc() {
          var plan = store.get('plans', planSel.value);
          if (plan && startIn.value && (isNew || !endIn.value)) endIn.value = planEndDate(plan, startIn.value);
        }
        planSel.addEventListener('change', recalc);
        startIn.addEventListener('change', recalc);
      },
      onSubmit: function (v) {
        delete v.id;
        if (!v.barcode) v.barcode = generateBarcode();
        else {
          var clash = store.list('members', function (x) { return x.barcode === v.barcode && (!member || x.id !== member.id); });
          if (clash.length) return { errors: { barcode: 'Barcode belongs to ' + u.fullName(clash[0]) } };
        }
        if (!v.membershipEnd && v.planId) v.membershipEnd = planEndDate(store.get('plans', v.planId), v.membershipStart);
        var saved;
        if (isNew) {
          saved = store.insert('members', v);
          store.notify('New member', u.fullName(saved) + ' joined.', 'success', '/members/' + saved.id);
          ui.toast(u.fullName(saved) + ' added', 'success');
        } else {
          saved = store.update('members', member.id, v);
          ui.toast('Member updated', 'success');
        }
        if (onSaved) onSaved(saved);
      }
    });
    return m;
  }

  /* -------------------------------------------------------- export/import */
  function exportCSV(members, filename) {
    if (!members.length) { ui.toast('Nothing to export', 'warning'); return; }
    var cols = CSV_COLUMNS.map(function (c) {
      return c.key === 'tags' ? { key: 'tags', label: c.label, value: function (m) { return (m.tags || []).join('; '); } } : c;
    });
    u.download(filename || 'members-' + u.todayISO() + '.csv', u.toCSV(members, cols), 'text/csv;charset=utf-8');
    ui.toast('Exported ' + u.pluralize(members.length, 'member'), 'success');
  }

  var HEADER_ALIASES = {
    firstname: 'firstName', 'first name': 'firstName', first: 'firstName', 'given name': 'firstName',
    lastname: 'lastName', 'last name': 'lastName', last: 'lastName', surname: 'lastName', 'family name': 'lastName',
    name: '_name', 'full name': '_name',
    email: 'email', 'e-mail': 'email', 'email address': 'email',
    phone: 'phone', mobile: 'phone', telephone: 'phone', 'phone number': 'phone',
    dob: 'dob', 'date of birth': 'dob', birthday: 'dob', birthdate: 'dob',
    gender: 'gender', sex: 'gender',
    address: 'address',
    joindate: 'joinDate', 'join date': 'joinDate', joined: 'joinDate',
    status: 'status',
    plan: '_plan', membership: '_plan',
    'membership start': 'membershipStart', start: 'membershipStart', membershipstart: 'membershipStart',
    'membership end': 'membershipEnd', end: 'membershipEnd', membershipend: 'membershipEnd', expires: 'membershipEnd',
    trainer: '_trainer',
    'emergency contact': 'emergencyName', emergencyname: 'emergencyName',
    'emergency phone': 'emergencyPhone', emergencyphone: 'emergencyPhone',
    tags: 'tags', barcode: 'barcode', card: 'barcode', notes: 'notes'
  };

  function normalizeDate(v) {
    if (!v) return '';
    v = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    var m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(v);
    if (m) return m[3] + '-' + u.pad(m[1]) + '-' + u.pad(m[2]);
    var d = new Date(v);
    return isNaN(d.getTime()) ? '' : u.isoDate(d);
  }

  function mapImportRow(raw, lookups) {
    var rec = {}, issues = [];
    Object.keys(raw).forEach(function (h) {
      var key = HEADER_ALIASES[h.trim().toLowerCase()];
      if (!key) return;
      var val = String(raw[h] || '').trim();
      if (key === '_name') {
        var parts = val.split(/\s+/);
        rec.firstName = rec.firstName || parts.shift() || '';
        rec.lastName = rec.lastName || parts.join(' ');
      } else if (key === '_plan') {
        var p = lookups.plans[val.toLowerCase()];
        if (p) rec.planId = p.id; else if (val) issues.push('Unknown plan "' + val + '"');
      } else if (key === '_trainer') {
        var t = lookups.trainers[val.toLowerCase()];
        if (t) rec.trainerId = t.id; else if (val) issues.push('Unknown trainer "' + val + '"');
      } else if (key === 'tags') {
        rec.tags = val.split(/[;,]/).map(function (s) { return s.trim(); }).filter(Boolean);
      } else if (key === 'dob' || key === 'joinDate' || key === 'membershipStart' || key === 'membershipEnd') {
        rec[key] = normalizeDate(val);
        if (val && !rec[key]) issues.push('Bad date in ' + h);
      } else if (key === 'status') {
        var s = val.toLowerCase();
        rec.status = STATUSES.indexOf(s) !== -1 ? s : 'active';
      } else if (key === 'gender') {
        var g = val.toLowerCase();
        rec.gender = g.charAt(0) === 'f' ? 'female' : g.charAt(0) === 'm' ? 'male' : g ? 'undisclosed' : '';
      } else rec[key] = val;
    });
    if (!rec.firstName && !rec.lastName) issues.push('Missing name');
    if (rec.email && !u.validators.email(rec.email)) issues.push('Invalid email');
    if (rec.email && lookups.emails[rec.email.toLowerCase()]) issues.push('Duplicate email (skipped)');
    rec.status = rec.status || 'active';
    rec.joinDate = rec.joinDate || u.todayISO();
    return { record: rec, issues: issues, skip: !rec.firstName && !rec.lastName || issues.some(function (i) { return /Duplicate/.test(i); }) };
  }

  function openImport(onDone) {
    var body = u.createEl('div', { class: 'import-wrap' });
    body.innerHTML =
      '<p class="muted">Upload a CSV with a header row. Recognised columns: first name, last name (or name), email, phone, date of birth, gender, address, join date, status, plan, membership start/end, trainer, emergency contact/phone, tags, barcode, notes.</p>' +
      '<label class="dropzone" tabindex="0">' + icon('upload', 28) + '<span>Choose a CSV file or drop it here</span><input type="file" accept=".csv,text/csv" hidden></label>' +
      '<div class="import-sample"><button type="button" class="btn btn-ghost btn-sm" data-act="sample">' + icon('download', 14) + '<span>Download template</span></button></div>' +
      '<div class="import-preview"></div>';
    var parsed = [];
    var m = ui.modal({
      title: 'Import members', size: 'lg', body: body,
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Import', kind: 'primary', icon: 'upload', onClick: function (close) {
          var ok = parsed.filter(function (p) { return !p.skip; });
          if (!ok.length) { ui.toast('No valid rows to import', 'warning'); return; }
          var recs = ok.map(function (p) {
            var r = p.record;
            if (!r.barcode) r.barcode = generateBarcode();
            if (!r.membershipEnd && r.planId) r.membershipEnd = planEndDate(store.get('plans', r.planId), r.membershipStart || r.joinDate);
            if (!r.membershipStart && r.planId) r.membershipStart = r.joinDate;
            r.tags = r.tags || [];
            return r;
          });
          store.insertMany('members', recs);
          store.log('imported', 'members', null, recs.length + ' members');
          store.notify('Members imported', recs.length + ' members were imported from CSV.', 'success', '/members');
          ui.toast('Imported ' + u.pluralize(recs.length, 'member'), 'success');
          close();
          if (onDone) onDone();
        } }
      ]
    });
    var input = body.querySelector('input[type=file]');
    var zone = body.querySelector('.dropzone');
    var preview = body.querySelector('.import-preview');

    function handleFile(file) {
      if (!file) return;
      u.readFileAsText(file).then(function (text) {
        var rows = u.parseCSV(text);
        var lookups = {
          plans: {}, trainers: {}, emails: {}
        };
        store.all('plans').forEach(function (p) { lookups.plans[p.name.toLowerCase()] = p; });
        store.all('trainers').forEach(function (t) { lookups.trainers[u.fullName(t).toLowerCase()] = t; });
        store.all('members').forEach(function (x) { if (x.email) lookups.emails[x.email.toLowerCase()] = x; });
        parsed = rows.map(function (r) {
          var res = mapImportRow(r, lookups);
          if (res.record.email && !res.skip) lookups.emails[res.record.email.toLowerCase()] = true;
          return res;
        });
        renderPreview(file.name);
      }).catch(function () { ui.toast('Could not read file', 'danger'); });
    }

    function renderPreview(name) {
      var valid = parsed.filter(function (p) { return !p.skip; }).length;
      preview.innerHTML = '<div class="import-summary">' + icon('file', 16) + '<b>' + u.esc(name) + '</b> — ' +
        parsed.length + ' rows, <span class="text-success">' + valid + ' ready</span>, <span class="text-danger">' + (parsed.length - valid) + ' skipped</span></div>' +
        '<div class="table-scroll import-table"><table class="data-table"><thead><tr><th>#</th><th>Name</th><th>Email</th><th>Plan</th><th>Status</th><th>Notes</th></tr></thead><tbody>' +
        parsed.slice(0, 100).map(function (p, i) {
          var r = p.record;
          return '<tr class="' + (p.skip ? 'row-skip' : '') + '"><td>' + (i + 1) + '</td><td>' + u.esc(u.fullName(r)) + '</td><td>' + u.esc(r.email || '') +
            '</td><td>' + u.esc(r.planId ? store.planName(r.planId) : '') + '</td><td>' + ui.statusBadge(r.status) + '</td><td class="import-issues">' +
            (p.issues.length ? u.esc(p.issues.join('; ')) : '<span class="text-success">OK</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        (parsed.length > 100 ? '<p class="muted">Showing the first 100 rows.</p>' : '');
    }

    input.addEventListener('change', function () { handleFile(input.files[0]); });
    zone.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragenter', 'dragover'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('dragging'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove('dragging'); });
    });
    zone.addEventListener('drop', function (e) { handleFile(e.dataTransfer.files[0]); });
    body.querySelector('[data-act="sample"]').addEventListener('click', function () {
      var sample = 'First name,Last name,Email,Phone,Date of birth,Gender,Plan,Join date,Tags\r\n' +
        'Sample,Person,sample.person@example.com,555-0100,1990-01-15,Female,' + ((store.all('plans')[0] || {}).name || '') + ',' + u.todayISO() + ',morning; student\r\n';
      u.download('members-template.csv', sample, 'text/csv;charset=utf-8');
    });
    return m;
  }

  /* -------------------------------------------------------- bulk actions */
  function bulkUpdate(ids, patch, label) {
    ids.forEach(function (id) { store.update('members', id, patch, { silent: true }); });
    store.log('bulk ' + label, 'members', null, ids.length + ' members');
    ui.toast(u.pluralize(ids.length, 'member') + ' ' + label, 'success');
  }

  /* ---------------------------------------------------------- list page */
  function renderList(ctx) {
    // Mount in a fresh child: the router reuses #page, so listeners on it would stack.
    var el = u.createEl('div', { class: 'mount' });
    ctx.el.appendChild(el);
    var q = ctx.query;
    var state = {
      status: q.status || '',
      planId: q.plan || '',
      trainerId: q.trainer || '',
      special: q.filter || '',
      view: q.view || 'list',
      selected: {}
    };

    el.innerHTML =
      ui.pageHeader({
        title: 'Members',
        subtitle: 'Manage memberships, contacts and status',
        actions:
          ui.button('Import', { icon: 'upload', action: 'import' }) +
          ui.button('Export', { icon: 'download', action: 'export' }) +
          ui.button('Add member', { icon: 'userPlus', kind: 'primary', action: 'add' })
      }) +
      '<div class="stats-grid members-stats"></div>' +
      '<div class="card members-card"><div class="members-filters"></div><div class="bulk-bar" hidden></div><div class="members-body"></div></div>';

    var statsEl = el.querySelector('.members-stats');
    var filtersEl = el.querySelector('.members-filters');
    var bulkEl = el.querySelector('.bulk-bar');
    var bodyEl = el.querySelector('.members-body');
    var tableApi = null;
    var visits = lastVisitIndex();

    function renderStats() {
      var all = store.all('members');
      var states = u.countBy(all, function (m) { return store.membershipState(m); });
      var monthStart = u.isoDate(u.startOfMonth(new Date()));
      var newThisMonth = all.filter(function (m) { return m.joinDate && m.joinDate >= monthStart; }).length;
      var prevStart = u.isoDate(u.addMonths(u.startOfMonth(new Date()), -1));
      var newPrev = all.filter(function (m) { return m.joinDate && m.joinDate >= prevStart && m.joinDate < monthStart; }).length;
      var expiring = all.filter(function (m) { return isExpiring(m); }).length;
      statsEl.innerHTML =
        ui.statCard({ label: 'Active members', value: u.fmtNumber(states.active || 0), icon: 'userCheck', color: '#059669', sub: u.fmtNumber(all.length) + ' total' }) +
        ui.statCard({ label: 'New this month', value: u.fmtNumber(newThisMonth), icon: 'userPlus', color: '#4f46e5',
          trend: newPrev ? (newThisMonth - newPrev) / newPrev * 100 : null, trendLabel: 'vs last month' }) +
        ui.statCard({ label: 'Expiring soon', value: u.fmtNumber(expiring), icon: 'clock', color: '#d97706', href: '#/members?filter=expiring' }) +
        ui.statCard({ label: 'Frozen / expired', value: (states.frozen || 0) + ' / ' + (states.expired || 0), icon: 'snowflake', color: '#0891b2' });
    }

    function renderFilters() {
      filtersEl.innerHTML =
        '<div class="filter-row">' +
        ui.filterSelect('status', 'All statuses', STATUSES.map(function (s) { return { value: s, label: u.titleCase(s) }; }), state.status) +
        ui.filterSelect('plan', 'All plans', store.all('plans').map(function (p) { return { value: p.id, label: p.name }; }), state.planId) +
        ui.filterSelect('trainer', 'Any trainer', ui.trainerOptions().concat([{ value: '__none', label: 'No trainer' }]), state.trainerId) +
        ui.filterSelect('special', 'Quick filter', [
          { value: 'expiring', label: 'Expiring soon' },
          { value: 'inactive', label: 'No visit in 30 days' },
          { value: 'new', label: 'Joined last 30 days' },
          { value: 'balance', label: 'Has unpaid balance' },
          { value: 'birthday', label: 'Birthday this month' }
        ], state.special) +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-filters">' + icon('x', 14) + '<span>Clear</span></button>' +
        '<span class="spacer"></span>' +
        ui.segmented('view', [{ value: 'list', label: 'List', icon: 'list' }, { value: 'grid', label: 'Grid', icon: 'grid' }], state.view) +
        '</div>';
      ui.bindSegmented(filtersEl, 'view', function (v) {
        state.view = v;
        GM.router.setQuery({ view: v === 'list' ? '' : v });
        renderBody();
      });
    }

    function filteredMembers() {
      var thirtyAgo = u.addDays(new Date(), -30).toISOString();
      var month = new Date().getMonth();
      var balanceIdx = null;
      if (state.special === 'balance') {
        balanceIdx = {};
        store.list('invoices', function (i) { return i.status === 'sent' || i.status === 'overdue'; }).forEach(function (i) {
          if (store.invoiceTotals(i).balance > 0.005) balanceIdx[i.memberId] = true;
        });
      }
      return store.list('members', function (m) {
        if (state.status && store.membershipState(m) !== state.status) return false;
        if (state.planId && m.planId !== state.planId) return false;
        if (state.trainerId === '__none' && m.trainerId) return false;
        if (state.trainerId && state.trainerId !== '__none' && m.trainerId !== state.trainerId) return false;
        switch (state.special) {
          case 'expiring': return isExpiring(m);
          case 'inactive': return store.membershipState(m) === 'active' && (!visits[m.id] || visits[m.id] < thirtyAgo);
          case 'new': return m.joinDate && u.diffDays(new Date(), m.joinDate) <= 30;
          case 'balance': return !!balanceIdx[m.id];
          case 'birthday': return m.dob && u.toDate(m.dob).getMonth() === month;
        }
        return true;
      });
    }

    function selectedIds() { return Object.keys(state.selected).filter(function (k) { return state.selected[k]; }); }

    function renderBulk() {
      var ids = selectedIds();
      bulkEl.hidden = !ids.length;
      if (!ids.length) return;
      bulkEl.innerHTML = '<strong>' + u.pluralize(ids.length, 'member') + ' selected</strong>' +
        ui.button('Activate', { icon: 'play', size: 'sm', action: 'bulk-activate' }) +
        ui.button('Freeze', { icon: 'snowflake', size: 'sm', action: 'bulk-freeze' }) +
        ui.button('Assign trainer', { icon: 'award', size: 'sm', action: 'bulk-trainer' }) +
        ui.button('Export', { icon: 'download', size: 'sm', action: 'bulk-export' }) +
        ui.button('Delete', { icon: 'trash', size: 'sm', kind: 'danger', action: 'bulk-delete' }) +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="bulk-clear">Clear selection</button>';
    }

    var columns = [
      { key: '_sel', label: '', sortable: false, width: '36px',
        render: function (m) { return '<input type="checkbox" class="row-check" data-id="' + m.id + '"' + (state.selected[m.id] ? ' checked' : '') + ' aria-label="Select ' + u.esc(u.fullName(m)) + '">'; } },
      { key: 'name', label: 'Member', sortValue: function (m) { return u.fullName(m).toLowerCase(); },
        render: function (m) { return ui.personCell(m, m.email || m.phone, '#/members/' + m.id); } },
      { key: 'status', label: 'Status', sortValue: function (m) { return store.membershipState(m); },
        render: function (m) { return ui.statusBadge(store.membershipState(m)); } },
      { key: 'plan', label: 'Plan', sortValue: function (m) { return store.planName(m.planId); },
        render: function (m) { return m.planId ? u.esc(store.planName(m.planId)) : '<span class="muted">No plan</span>'; } },
      { key: 'membershipEnd', label: 'Expires', sortValue: function (m) { return m.membershipEnd || ''; },
        render: function (m) {
          if (!m.membershipEnd) return '<span class="muted">—</span>';
          var d = daysLeft(m);
          var cls = d < 0 ? 'text-danger' : d <= 14 ? 'text-warning' : '';
          return '<span class="' + cls + '">' + u.fmtDate(m.membershipEnd) + '</span><div class="cell-sub">' +
            (d < 0 ? Math.abs(d) + 'd ago' : d === 0 ? 'today' : 'in ' + d + 'd') + '</div>';
        } },
      { key: 'trainer', label: 'Trainer', sortValue: function (m) { return m.trainerId ? store.trainerName(m.trainerId) : '~'; },
        render: function (m) { return m.trainerId ? u.esc(store.trainerName(m.trainerId)) : '<span class="muted">—</span>'; } },
      { key: 'lastVisit', label: 'Last visit', sortValue: function (m) { return visits[m.id] || ''; },
        render: function (m) { return visits[m.id] ? '<span title="' + u.fmtDateTime(visits[m.id]) + '">' + u.relativeTime(visits[m.id]) + '</span>' : '<span class="muted">Never</span>'; } },
      { key: 'joinDate', label: 'Joined', render: function (m) { return u.fmtDate(m.joinDate); } },
      { key: '_act', label: '', sortable: false, align: 'right',
        render: function (m) { return ui.iconButton('more', { action: 'row-menu', id: m.id, title: 'Actions' }); } }
    ];

    function renderGrid(rows) {
      var term = (bodyEl.querySelector('.grid-search input') || {}).value || '';
      var filtered = rows.filter(function (m) {
        return u.matchesSearch(m, term, ['firstName', 'lastName', 'email', 'phone', 'barcode', function (x) { return u.fullName(x); }]);
      });
      var gridEl = bodyEl.querySelector('.member-grid');
      gridEl.innerHTML = filtered.length ? u.sortBy(filtered, function (m) { return u.fullName(m).toLowerCase(); }).slice(0, 120).map(function (m) {
        var st = store.membershipState(m);
        var d = daysLeft(m);
        return '<a class="member-tile" href="#/members/' + m.id + '">' +
          '<div class="member-tile-top">' + ui.avatar(m, 52) + ui.statusBadge(st) + '</div>' +
          '<div class="member-tile-name">' + u.esc(u.fullName(m)) + '</div>' +
          '<div class="member-tile-sub">' + u.esc(m.planId ? store.planName(m.planId) : 'No plan') + '</div>' +
          '<div class="member-tile-meta">' +
          '<span>' + icon('clock', 13) + (d === null ? 'No end date' : d < 0 ? 'Expired' : d + ' days left') + '</span>' +
          '<span>' + icon('activity', 13) + (visits[m.id] ? u.relativeTime(visits[m.id]) : 'No visits') + '</span>' +
          '</div>' +
          ((m.tags || []).length ? '<div class="member-tile-tags">' + m.tags.slice(0, 3).map(function (t) { return '<span class="chip">' + u.esc(t) + '</span>'; }).join('') + '</div>' : '') +
          '</a>';
      }).join('') + (filtered.length > 120 ? '<p class="muted grid-more">Showing 120 of ' + filtered.length + '. Narrow the filters to see more.</p>' : '')
        : ui.emptyState({ icon: 'users', title: 'No members match', message: 'Try different filters.' });
    }

    function renderBody() {
      var rows = filteredMembers();
      if (!store.count('members')) {
        bodyEl.innerHTML = ui.emptyState({
          icon: 'users', title: 'No members yet', message: 'Add your first member or import a CSV file.',
          action: ui.button('Add member', { icon: 'userPlus', kind: 'primary', action: 'add' })
        });
        tableApi = null;
        return;
      }
      if (state.view === 'grid') {
        tableApi = null;
        bodyEl.innerHTML = '<div class="table-toolbar grid-search"><div class="search-box">' + icon('search', 16) +
          '<input type="search" class="input" placeholder="Search members…"></div><span class="muted">' + u.pluralize(rows.length, 'member') + '</span></div><div class="member-grid"></div>';
        bodyEl.querySelector('.grid-search input').addEventListener('input', u.debounce(function () { renderGrid(rows); }, 120));
        renderGrid(rows);
        return;
      }
      bodyEl.innerHTML = '<div class="members-table"></div>';
      tableApi = ui.table({
        el: bodyEl.querySelector('.members-table'),
        columns: columns,
        rows: rows,
        pageSize: 20,
        searchKeys: ['firstName', 'lastName', 'email', 'phone', 'barcode', function (m) { return u.fullName(m); }, function (m) { return (m.tags || []).join(' '); }],
        searchPlaceholder: 'Search name, email, phone, barcode or tag…',
        search: q.q || '',
        toolbar: '<label class="checkbox select-all"><input type="checkbox" data-action="select-all"><span>Select all</span></label>' +
          '<span class="muted">' + u.pluralize(rows.length, 'member') + '</span>',
        initialSort: { key: 'name', dir: 'asc' },
        onRowClick: function (m) { GM.router.navigate('/members/' + m.id); },
        onSearch: function (t) { GM.router.setQuery({ q: t }); },
        empty: 'No members match the current filters'
      });
    }

    function refresh() {
      visits = lastVisitIndex();
      renderStats();
      renderBody();
      renderBulk();
    }

    /* ---- events ---- */
    filtersEl.addEventListener('change', function (e) {
      var sel = e.target.closest('[data-filter]');
      if (!sel) return;
      var k = sel.getAttribute('data-filter');
      if (k === 'status') state.status = sel.value;
      if (k === 'plan') state.planId = sel.value;
      if (k === 'trainer') state.trainerId = sel.value;
      if (k === 'special') state.special = sel.value;
      GM.router.setQuery({ status: state.status, plan: state.planId, trainer: state.trainerId, filter: state.special });
      renderBody();
    });

    el.addEventListener('change', function (e) {
      if (e.target.classList.contains('row-check')) {
        state.selected[e.target.getAttribute('data-id')] = e.target.checked;
        renderBulk();
      }
      if (e.target.matches('[data-action="select-all"]')) {
        var rows = tableApi ? tableApi.getRows() : filteredMembers();
        rows.forEach(function (m) { state.selected[m.id] = e.target.checked; });
        u.$$('.row-check', el).forEach(function (c) { c.checked = e.target.checked; });
        renderBulk();
      }
    });

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      var ids = selectedIds();
      switch (a) {
        case 'add': openForm(null, function (m) { GM.router.navigate('/members/' + m.id); }); break;
        case 'import': openImport(refresh); break;
        case 'export': exportCSV(tableApi ? tableApi.getRows() : filteredMembers()); break;
        case 'clear-filters':
          state.status = state.planId = state.trainerId = state.special = '';
          GM.router.setQuery({ status: '', plan: '', trainer: '', filter: '', q: '' });
          renderFilters(); renderBody();
          break;
        case 'bulk-activate': bulkUpdate(ids, { status: 'active' }, 'activated'); state.selected = {}; refresh(); break;
        case 'bulk-freeze': bulkUpdate(ids, { status: 'frozen', frozenAt: u.todayISO() }, 'frozen'); state.selected = {}; refresh(); break;
        case 'bulk-export':
          exportCSV(ids.map(function (id) { return store.get('members', id); }).filter(Boolean), 'members-selection-' + u.todayISO() + '.csv');
          break;
        case 'bulk-trainer':
          ui.formModal({
            title: 'Assign trainer to ' + u.pluralize(ids.length, 'member'), size: 'sm',
            fields: [{ name: 'trainerId', label: 'Trainer', type: 'select', options: ui.trainerOptions }],
            onSubmit: function (v) { bulkUpdate(ids, { trainerId: v.trainerId || '' }, 'updated'); state.selected = {}; refresh(); }
          });
          break;
        case 'bulk-delete':
          ui.confirm('Delete ' + u.pluralize(ids.length, 'member') + '? Their bookings and check-ins will also be removed. This cannot be undone.',
            { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (!ok) return;
            deleteMembers(ids);
            state.selected = {};
            refresh();
          });
          break;
        case 'bulk-clear':
          state.selected = {};
          u.$$('.row-check', el).forEach(function (c) { c.checked = false; });
          var sa = el.querySelector('[data-action="select-all"]');
          if (sa) sa.checked = false;
          renderBulk();
          break;
        case 'row-menu':
          e.stopPropagation();
          rowMenu(b, store.get('members', b.getAttribute('data-id')), refresh);
          break;
      }
    });

    renderStats();
    renderFilters();
    renderBody();

    var unsub = store.subscribe(function (evt) {
      if (evt.collection === 'members' && (evt.type === 'bulk' || evt.type === 'reset')) refresh();
    });
    return unsub;
  }

  function rowMenu(anchor, m, onChange) {
    if (!m) return;
    var st = store.membershipState(m);
    ui.dropdown(anchor, [
      { label: 'Open profile', icon: 'eye', onClick: function () { GM.router.navigate('/members/' + m.id); } },
      { label: 'Edit', icon: 'edit', onClick: function () { openForm(m, onChange); } },
      { label: 'Check in now', icon: 'login', onClick: function () { checkIn(m); onChange(); } },
      st === 'frozen'
        ? { label: 'Unfreeze', icon: 'play', onClick: function () { setFrozen(m, false); onChange(); } }
        : { label: 'Freeze', icon: 'snowflake', onClick: function () { setFrozen(m, true); onChange(); } },
      { divider: true },
      { label: 'Delete', icon: 'trash', danger: true, onClick: function () {
        ui.confirm('Delete ' + u.fullName(m) + '? This cannot be undone.', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (ok) { deleteMembers([m.id]); onChange(); }
        });
      } }
    ]);
  }

  /* --------------------------------------------------- shared actions */
  function checkIn(m) {
    var open = store.list('checkins', function (c) { return c.memberId === m.id && !c.checkout && u.sameDay(c.timestamp, new Date()); });
    if (open.length) { ui.toast(u.fullName(m) + ' is already checked in', 'info'); return null; }
    var st = store.membershipState(m);
    if (st !== 'active') ui.toast('Warning: membership is ' + st, 'warning');
    var rec = store.insert('checkins', { memberId: m.id, timestamp: u.nowISO(), method: 'desk', checkout: null });
    ui.toast(u.fullName(m) + ' checked in', 'success');
    return rec;
  }

  function setFrozen(m, frozen) {
    if (frozen) {
      store.update('members', m.id, { status: 'frozen', frozenAt: u.todayISO() });
      ui.toast(u.fullName(m) + ' frozen', 'info');
    } else {
      // Extend the end date by the number of frozen days.
      var patch = { status: 'active', frozenAt: null };
      if (m.frozenAt && m.membershipEnd) {
        var days = Math.max(0, u.diffDays(new Date(), m.frozenAt));
        patch.membershipEnd = u.isoDate(u.addDays(m.membershipEnd, days));
      }
      store.update('members', m.id, patch);
      ui.toast(u.fullName(m) + ' reactivated' + (patch.membershipEnd ? '; end date extended' : ''), 'success');
    }
  }

  function deleteMembers(ids) {
    var set = {};
    ids.forEach(function (id) { set[id] = true; });
    store.removeWhere('bookings', function (b) { return set[b.memberId]; });
    store.removeWhere('checkins', function (c) { return set[c.memberId]; });
    ids.forEach(function (id) { store.remove('members', id, { silent: ids.length > 1 }); });
    if (ids.length > 1) {
      store.log('bulk deleted', 'members', null, ids.length + ' members');
      store.replaceAll('members', store.all('members'));
    }
    ui.toast(u.pluralize(ids.length, 'member') + ' deleted', 'success');
  }

  /* ------------------------------------------------------------ register */
  GM.members = {
    openForm: openForm, openImport: openImport, exportCSV: exportCSV,
    checkIn: checkIn, setFrozen: setFrozen, deleteMembers: deleteMembers,
    daysLeft: daysLeft, isExpiring: isExpiring, lastVisit: lastVisit, balance: memberBalance,
    planEndDate: planEndDate, generateBarcode: generateBarcode, STATUSES: STATUSES, GENDERS: GENDERS
  };

  GM.router.register('/members', renderList);
  GM.router.register('/members/new', function (ctx) {
    var cleanup = renderList(ctx);
    openForm(null, function (m) { GM.router.navigate('/members/' + m.id); });
    return cleanup;
  });

  GM.nav.add({
    path: '/members', label: 'Members', icon: 'users', section: 'People', order: 10,
    badge: function () { return store.count('members', function (m) { return store.membershipState(m) === 'active'; }) || ''; }
  });
})(window.GM);
