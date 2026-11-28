/* ==========================================================================
   GymFlow - modules/guests.js
   Guest passes: issue, waiver, check-in, history, conversion to leads.
   Collection: guestPasses
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, charts = GM.charts, icon = GM.icons.get;

  var TYPES = [
    { value: 'day-pass', label: 'Day pass', fee: 15 },
    { value: 'trial', label: 'Free trial', fee: 0 },
    { value: 'buddy', label: 'Buddy pass', fee: 5 }
  ];
  var TYPE_LABEL = { 'day-pass': 'Day pass', trial: 'Free trial', buddy: 'Buddy pass' };
  var TYPE_KIND = { 'day-pass': 'primary', trial: 'purple', buddy: 'info' };

  var FIRST = ['Ari', 'Bo', 'Cleo', 'Dev', 'Eden', 'Fern', 'Gale', 'Hollis', 'Iris', 'Jude', 'Kit', 'Lou', 'Mika', 'Nico', 'Ollie', 'Pip'];
  var LAST = ['Archer', 'Baker', 'Carver', 'Draper', 'Fisher', 'Gardner', 'Hunter', 'Mason', 'Porter', 'Sawyer', 'Tanner', 'Weaver'];

  function seedIfNeeded() {
    var s = store.getSettings();
    if (s.seededGuests) return;
    if (!store.count('guestPasses')) {
      var rng = u.createRng(77031);
      var members = store.list('members', function (m) { return m.status === 'active'; });
      var today = u.startOfDay(new Date());
      var rows = [];
      for (var d = 70; d >= 0; d--) {
        var n = rng.int(0, d === 0 ? 3 : 4);
        for (var i = 0; i < n; i++) {
          var type = rng.pick(['day-pass', 'day-pass', 'trial', 'buddy']);
          var t = TYPES.filter(function (x) { return x.value === type; })[0];
          var checked = d > 0 ? rng.chance(0.9) : rng.chance(0.5);
          rows.push({
            guestFirstName: rng.pick(FIRST), guestLastName: rng.pick(LAST),
            guestEmail: '', guestPhone: '',
            hostMemberId: type === 'buddy' || rng.chance(0.3) ? (members.length ? rng.pick(members).id : '') : '',
            date: u.isoDate(u.addDays(today, -d)), type: type, fee: t.fee,
            waiverSigned: checked || rng.chance(0.5), checkedIn: checked, checkedInAt: '',
            leadId: '', notes: ''
          });
        }
      }
      rows.forEach(function (r, idx) {
        r.guestEmail = (r.guestFirstName + '.' + r.guestLastName + idx).toLowerCase() + '@example.com';
        r.guestPhone = '(555) 02' + u.pad(idx % 100) + '-' + u.pad((idx * 37) % 10000, 4);
      });
      store.insertMany('guestPasses', rows);
    }
    store.setSettings({ seededGuests: true });
  }

  function guestName(g) { return ((g.guestFirstName || '') + ' ' + (g.guestLastName || '')).trim() || 'Guest'; }

  function isConverted(g) {
    if (g.leadId) return true;
    if (!g.guestEmail) return false;
    var email = g.guestEmail.toLowerCase();
    return store.list('members', function (m) { return (m.email || '').toLowerCase() === email; }).length > 0;
  }

  function guestState(g) {
    if (g.checkedIn) return 'checked-in';
    if (u.diffDays(g.date, u.todayISO()) < 0) return 'no-show';
    if (!g.waiverSigned) return 'waiver-needed';
    return 'ready';
  }

  var STATE_LABEL = { 'checked-in': 'Checked in', 'no-show': 'Did not visit', 'waiver-needed': 'Waiver needed', ready: 'Ready' };
  var STATE_KIND = { 'checked-in': 'success', 'no-show': 'neutral', 'waiver-needed': 'warning', ready: 'info' };

  /* ------------------------------------------------------------ actions */
  function checkIn(g) {
    if (!g.waiverSigned) { ui.toast('A signed waiver is required before check-in', 'warning'); return false; }
    store.update('guestPasses', g.id, { checkedIn: true, checkedInAt: u.nowISO() });
    ui.toast(guestName(g) + ' checked in', 'success');
    return true;
  }

  function convertToLead(g) {
    if (g.leadId && store.get('leads', g.leadId)) { ui.toast('Already converted to a lead', 'info'); return null; }
    var lead = store.insert('leads', {
      firstName: g.guestFirstName, lastName: g.guestLastName, email: g.guestEmail || '', phone: g.guestPhone || '',
      source: g.hostMemberId ? 'Referral' : 'Walk-in', status: g.type === 'trial' ? 'trial' : 'contacted',
      interest: 'General fitness', followUp: u.isoDate(u.addDays(new Date(), 2)),
      notes: 'Visited on a ' + TYPE_LABEL[g.type].toLowerCase() + ' on ' + u.fmtDate(g.date) +
        (g.hostMemberId ? ', guest of ' + store.memberName(g.hostMemberId) : '') + '.',
      assignedTo: '', value: 0
    });
    store.update('guestPasses', g.id, { leadId: lead.id });
    ui.toast(guestName(g) + ' added to leads', 'success');
    return lead;
  }

  /* ============================================================ page */
  function render(ctx) {
    seedIfNeeded();
    var el = ctx.el;
    var filters = { type: '', range: ctx.query.range || '30', state: '' };
    var cleanups = [];

    el.innerHTML = ui.pageHeader({
      title: 'Guest Passes',
      subtitle: 'Day passes, trials and buddy visits',
      actions: ui.button('Export CSV', { kind: 'ghost', icon: 'download', action: 'export' }) +
        ui.button('Issue guest pass', { kind: 'primary', icon: 'userPlus', action: 'new' })
    }) +
      '<div class="guest-stats"></div>' +
      '<div class="grid-2 mt-3">' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Today’s guests</h3><div class="card-actions today-count muted small"></div></div><div class="card-body flush guest-today"></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Guests per week</h3></div><div class="card-body"><div class="guest-chart"></div></div></section>' +
      '</div>' +
      '<section class="card mt-3"><div class="card-header"><h3 class="card-title">History</h3></div><div class="card-body flush guest-history"></div></section>';

    var statsEl = el.querySelector('.guest-stats');
    var todayEl = el.querySelector('.guest-today');
    var chartEl = el.querySelector('.guest-chart');
    var historyEl = el.querySelector('.guest-history');
    var table;

    function renderStats() {
      var all = store.all('guestPasses');
      var today = u.todayISO();
      var last30 = all.filter(function (g) { var d = u.diffDays(today, g.date); return d >= 0 && d < 30; });
      var prev30 = all.filter(function (g) { var d = u.diffDays(today, g.date); return d >= 30 && d < 60; });
      var visited = all.filter(function (g) { return g.checkedIn; });
      var converted = visited.filter(isConverted);
      var conv = visited.length ? converted.length / visited.length * 100 : 0;
      var trend = prev30.length ? (last30.length - prev30.length) / prev30.length * 100 : null;
      var revenue = u.sumBy(last30.filter(function (g) { return g.checkedIn; }), 'fee');
      statsEl.innerHTML = '<div class="grid-4">' +
        ui.statCard({ label: 'Guests (30 days)', value: last30.length, icon: 'userPlus', color: '#4f46e5', trend: trend, trendLabel: 'vs prior 30d' }) +
        ui.statCard({ label: 'Today', value: all.filter(function (g) { return g.date === today; }).length, icon: 'calendar', color: '#0891b2' }) +
        ui.statCard({ label: 'Conversion rate', value: u.fmtPercent(conv, 1), icon: 'target', color: '#059669', sub: converted.length + ' of ' + visited.length + ' visitors' }) +
        ui.statCard({ label: 'Guest revenue (30d)', value: u.fmtMoney(revenue), icon: 'dollar', color: '#d97706' }) +
        '</div>';
    }

    function renderToday() {
      var today = u.todayISO();
      var list = u.sortBy(store.list('guestPasses', function (g) { return g.date === today; }), function (g) { return g.checkedIn ? 1 : 0; });
      el.querySelector('.today-count').textContent = list.filter(function (g) { return g.checkedIn; }).length + ' / ' + list.length + ' checked in';
      if (!list.length) {
        todayEl.innerHTML = ui.emptyState({ icon: 'userPlus', title: 'No guests today', message: 'Issue a pass when someone arrives.' });
        return;
      }
      todayEl.innerHTML = '<div class="list">' + list.map(function (g) {
        var st = guestState(g);
        var host = g.hostMemberId ? store.get('members', g.hostMemberId) : null;
        return '<div class="list-row guest-row" data-id="' + g.id + '">' +
          ui.avatar({ id: g.id, firstName: g.guestFirstName, lastName: g.guestLastName }, 34) +
          '<div class="flex-1"><b>' + u.esc(guestName(g)) + '</b> ' + ui.badge(TYPE_LABEL[g.type], TYPE_KIND[g.type]) +
          '<div class="small muted">' + (host ? 'Guest of ' + u.esc(u.fullName(host)) + ' · ' : '') + (g.fee ? u.fmtMoney(g.fee) : 'Free') +
          (g.checkedInAt ? ' · in at ' + u.fmtTime(new Date(g.checkedInAt)) : '') + '</div></div>' +
          '<div class="row gap-1">' +
          (st === 'waiver-needed' ? '<button class="btn btn-secondary btn-sm" data-action="waiver">' + icon('file', 14) + 'Sign waiver</button>' : '') +
          (st === 'ready' ? '<button class="btn btn-primary btn-sm" data-action="checkin">' + icon('login', 14) + 'Check in</button>' : '') +
          (st === 'checked-in' ? ui.badge('Checked in', 'success') : '') +
          ui.iconButton('more', { action: 'more', title: 'More' }) + '</div></div>';
      }).join('') + '</div>';
    }

    function weeklySeries() {
      var weeks = 10;
      var start = u.startOfWeek(u.addDays(new Date(), -7 * (weeks - 1)), 1);
      var labels = [], visits = [], trials = [];
      for (var i = 0; i < weeks; i++) {
        var ws = u.addDays(start, i * 7), we = u.addDays(ws, 6);
        labels.push(u.fmtDate(ws, 'short'));
        var inWeek = store.list('guestPasses', function (g) { return g.checkedIn && u.isBetween(g.date, ws, u.endOfDay(we)); });
        trials.push(inWeek.filter(function (g) { return g.type === 'trial'; }).length);
        visits.push(inWeek.filter(function (g) { return g.type !== 'trial'; }).length);
      }
      return { labels: labels, series: [{ name: 'Day & buddy passes', values: visits, color: '#4f46e5' }, { name: 'Trials', values: trials, color: '#7c3aed' }] };
    }

    function renderChart() {
      var s = weeklySeries();
      charts.bar(chartEl, { labels: s.labels, series: s.series, stacked: true, height: 220 });
    }

    function historyRows() {
      var today = u.todayISO();
      return store.list('guestPasses', function (g) {
        if (filters.type && g.type !== filters.type) return false;
        if (filters.state && guestState(g) !== filters.state) return false;
        if (filters.range !== 'all' && u.diffDays(today, g.date) >= Number(filters.range)) return false;
        return true;
      });
    }

    function renderHistory() {
      table = ui.table({
        el: historyEl,
        rows: historyRows(),
        searchKeys: ['guestFirstName', 'guestLastName', 'guestEmail', function (g) { return g.hostMemberId ? store.memberName(g.hostMemberId) : ''; }],
        searchPlaceholder: 'Search guest or host…',
        initialSort: { key: 'date', dir: 'desc' },
        toolbar: ui.filterSelect('type', 'All types', TYPES.map(function (t) { return { value: t.value, label: t.label }; }), filters.type) +
          ui.filterSelect('state', 'Any status', Object.keys(STATE_LABEL).map(function (k) { return { value: k, label: STATE_LABEL[k] }; }), filters.state) +
          ui.filterSelect('range', 'Date range', [{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }, { value: 'all', label: 'All time' }], filters.range),
        columns: [
          { key: 'date', label: 'Date', render: function (g) { return u.fmtDate(g.date); } },
          { key: 'guestLastName', label: 'Guest', sortValue: guestName, render: function (g) {
            return '<b>' + u.esc(guestName(g)) + '</b><div class="small muted">' + u.esc(g.guestEmail || '') + '</div>';
          } },
          { key: 'type', label: 'Type', render: function (g) { return ui.badge(TYPE_LABEL[g.type], TYPE_KIND[g.type]); } },
          { key: 'hostMemberId', label: 'Host', sortValue: function (g) { return g.hostMemberId ? store.memberName(g.hostMemberId) : ''; }, render: function (g) {
            return g.hostMemberId ? '<a href="#/members/' + g.hostMemberId + '">' + u.esc(store.memberName(g.hostMemberId)) + '</a>' : '<span class="muted">—</span>';
          } },
          { key: 'fee', label: 'Fee', align: 'right', render: function (g) { return g.fee ? u.fmtMoney(g.fee) : 'Free'; } },
          { key: 'waiverSigned', label: 'Waiver', render: function (g) { return g.waiverSigned ? icon('check', 16) : '<span class="text-warning">' + icon('alert', 16) + '</span>'; } },
          { key: 'state', label: 'Status', sortValue: guestState, render: function (g) { var s = guestState(g); return ui.badge(STATE_LABEL[s], STATE_KIND[s]); } },
          { key: 'lead', label: 'Lead', sortValue: function (g) { return isConverted(g) ? 1 : 0; }, render: function (g) {
            if (g.leadId && store.get('leads', g.leadId)) return '<a href="#/leads">' + ui.badge(u.titleCase(store.get('leads', g.leadId).status), 'primary') + '</a>';
            if (isConverted(g)) return ui.badge('Member', 'success');
            return g.checkedIn ? '<button class="btn btn-ghost btn-sm" data-action="convert" data-id="' + g.id + '">Convert</button>' : '';
          } }
        ],
        onRowClick: function (g) { passForm(g, refresh); },
        empty: 'No guest passes in this range.'
      });
      u.$$('[data-filter]', historyEl).forEach(function (sel) {
        sel.addEventListener('change', function () {
          filters[sel.getAttribute('data-filter')] = sel.value || (sel.getAttribute('data-filter') === 'range' ? 'all' : '');
          table.update(historyRows());
        });
      });
    }

    function refresh() {
      renderStats();
      renderToday();
      renderChart();
      if (table) table.update(historyRows());
    }

    todayEl.addEventListener('click', function (e) {
      var row = e.target.closest('.guest-row');
      if (!row) return;
      var g = store.get('guestPasses', row.getAttribute('data-id'));
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'checkin') { if (checkIn(g)) refresh(); }
      if (a === 'waiver') waiverModal(g, refresh);
      if (a === 'more') {
        ui.dropdown(b, [
          { label: 'Edit pass', icon: 'edit', onClick: function () { passForm(g, refresh); } },
          { label: 'Convert to lead', icon: 'target', onClick: function () { if (convertToLead(g)) refresh(); } },
          g.checkedIn ? { label: 'Undo check-in', icon: 'refresh', onClick: function () { store.update('guestPasses', g.id, { checkedIn: false, checkedInAt: '' }); refresh(); } } : null,
          { divider: true },
          { label: 'Delete', icon: 'trash', danger: true, onClick: function () {
            ui.confirm('Delete the guest pass for ' + guestName(g) + '?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
              if (ok) { store.remove('guestPasses', g.id); refresh(); }
            });
          } }
        ].filter(Boolean));
      }
    });

    historyEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action="convert"]');
      if (!b) return;
      if (convertToLead(store.get('guestPasses', b.getAttribute('data-id')))) refresh();
    });

    el.querySelector('.page-actions').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.getAttribute('data-action') === 'new') passForm(null, refresh);
      if (b.getAttribute('data-action') === 'export') exportCSV(table ? table.getRows() : historyRows());
    });

    renderStats();
    renderToday();
    renderChart();
    renderHistory();
    cleanups.push(charts.autoResize(chartEl, renderChart));
    return function () { cleanups.forEach(function (fn) { fn(); }); };
  }

  /* ========================================================= dialogs */
  function passForm(g, done) {
    var isNew = !g;
    var fields = [
      { name: 'guestFirstName', label: 'First name', required: true, col: 'half' },
      { name: 'guestLastName', label: 'Last name', required: true, col: 'half' },
      { name: 'guestEmail', label: 'Email', type: 'email', col: 'half' },
      { name: 'guestPhone', label: 'Phone', type: 'tel', col: 'half' },
      { name: 'type', label: 'Pass type', type: 'select', required: true, col: 'half', options: TYPES.map(function (t) { return { value: t.value, label: t.label + (t.fee ? ' (' + u.fmtMoney(t.fee) + ')' : '') }; }) },
      { name: 'date', label: 'Visit date', type: 'date', required: true, col: 'half' },
      { name: 'hostMemberId', label: 'Host member', type: 'select', col: 'half', options: function () { return ui.memberOptions(function (m) { return m.status === 'active'; }); },
        validate: function (v, all) { return all.type === 'buddy' && !v ? 'Buddy passes need a host member' : null; } },
      { name: 'fee', label: 'Fee', type: 'number', min: 0, step: '0.01', col: 'half' },
      { name: 'waiverSigned', label: 'Liability waiver signed', type: 'checkbox', col: 'half', help: 'Required before check-in.' },
      { name: 'checkInNow', label: 'Check in now', type: 'checkbox', col: 'half' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }
    ];
    if (!isNew) fields = fields.filter(function (f) { return f.name !== 'checkInNow'; });
    var values = g ? u.deepClone(g) : { type: 'day-pass', date: u.todayISO(), fee: 15, waiverSigned: false, checkInNow: true };
    ui.formModal({
      title: isNew ? 'Issue guest pass' : 'Edit guest pass',
      fields: fields,
      values: values,
      size: 'lg',
      submitLabel: isNew ? 'Issue pass' : 'Save',
      onOpen: function (dlg) {
        var typeSel = dlg.querySelector('[name="type"]');
        var feeInput = dlg.querySelector('[name="fee"]');
        typeSel.addEventListener('change', function () {
          var t = TYPES.filter(function (x) { return x.value === typeSel.value; })[0];
          if (t) feeInput.value = t.fee;
        });
      },
      onSubmit: function (v) {
        var checkInNow = v.checkInNow;
        delete v.checkInNow;
        if (checkInNow && !v.waiverSigned) return { errors: { waiverSigned: 'Waiver must be signed to check in' } };
        v.fee = Number(v.fee) || 0;
        var rec;
        if (isNew) {
          v.checkedIn = false; v.checkedInAt = ''; v.leadId = '';
          rec = store.insert('guestPasses', v);
          if (v.fee > 0) {
            store.insert('payments', {
              memberId: v.hostMemberId || '', invoiceId: '', amount: v.fee, method: 'card', date: v.date,
              status: 'paid', description: TYPE_LABEL[v.type] + ' – ' + v.guestFirstName + ' ' + v.guestLastName
            });
          }
          if (checkInNow) checkIn(rec);
          else ui.toast('Guest pass issued', 'success');
        } else {
          store.update('guestPasses', g.id, v);
          ui.toast('Guest pass updated', 'success');
        }
        if (done) done();
      }
    });
  }

  function waiverModal(g, done) {
    var s = store.getSettings();
    var body = '<div class="waiver-text"><p>I, <b>' + u.esc(guestName(g)) + '</b>, voluntarily choose to use the facilities of ' + u.esc(s.gymName) +
      '. I understand that physical exercise carries an inherent risk of injury. I confirm I am in good health, will follow staff instructions and posted rules, ' +
      'and accept responsibility for my own safety and belongings while on the premises.</p></div>' +
      '<label class="checkbox mt-3"><input type="checkbox" name="agree"><span>The guest has read and agreed to the waiver</span></label>' +
      '<div class="field mt-2"><label class="field-label">Typed signature</label><input class="input" name="sig" placeholder="' + u.esc(guestName(g)) + '"></div>';
    ui.modal({
      title: 'Liability waiver', size: 'md', body: body,
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Sign & check in', kind: 'primary', icon: 'check', onClick: function (close, dlg) {
          var agree = dlg.querySelector('[name="agree"]').checked;
          var sig = dlg.querySelector('[name="sig"]').value.trim();
          if (!agree || !sig) { ui.toast('Tick the agreement and type a signature', 'warning'); return; }
          var updated = store.update('guestPasses', g.id, { waiverSigned: true, notes: ((g.notes || '') + ' Waiver signed by "' + sig + '" on ' + u.fmtDateTime(new Date()) + '.').trim() });
          checkIn(updated);
          close();
          if (done) done();
        } }
      ]
    });
  }

  function exportCSV(rows) {
    var csv = u.toCSV(rows, [
      { key: 'date', label: 'Date' },
      { key: 'guestFirstName', label: 'First name' }, { key: 'guestLastName', label: 'Last name' },
      { key: 'guestEmail', label: 'Email' }, { key: 'guestPhone', label: 'Phone' },
      { key: 'type', label: 'Type', value: function (g) { return TYPE_LABEL[g.type]; } },
      { key: 'host', label: 'Host', value: function (g) { return g.hostMemberId ? store.memberName(g.hostMemberId) : ''; } },
      { key: 'fee', label: 'Fee' },
      { key: 'waiverSigned', label: 'Waiver', value: function (g) { return g.waiverSigned ? 'yes' : 'no'; } },
      { key: 'status', label: 'Status', value: function (g) { return STATE_LABEL[guestState(g)]; } },
      { key: 'converted', label: 'Converted', value: function (g) { return isConverted(g) ? 'yes' : 'no'; } }
    ]);
    u.download('guest-passes-' + u.todayISO() + '.csv', csv, 'text/csv');
  }

  GM.router.register('/guests', render);
  GM.nav.add({ path: '/guests', label: 'Guest Passes', icon: 'userPlus', section: 'Front Desk', order: 40 });

  GM.guests = { checkIn: checkIn, convertToLead: convertToLead, guestState: guestState, issue: passForm };
})(window.GM);
