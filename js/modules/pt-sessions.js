/* ==========================================================================
   GymFlow - modules/pt-sessions.js
   Personal training sessions: booking with clash checks, status workflow,
   invoicing on completion, per-trainer statistics.
   Exposes GM.pt.openBookingForm(defaults, onSaved).
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var DURATIONS = [{ value: '30', label: '30 min' }, { value: '45', label: '45 min' }, { value: '60', label: '60 min' }, { value: '90', label: '90 min' }];
  var STATUSES = ['scheduled', 'completed', 'cancelled', 'no-show'];

  /* ------------------------------------------------------------ clashes */
  function overlaps(aStart, aDur, bStart, bDur) {
    var as = u.timeToMinutes(aStart), ae = as + Number(aDur || 0);
    var bs = u.timeToMinutes(bStart), be = bs + Number(bDur || 0);
    return as < be && bs < ae;
  }

  /* Returns a list of human readable clashes for a proposed session. */
  function findClashes(session, ignoreId) {
    var out = [];
    var day = u.toDate(session.date).getDay();
    store.list('ptSessions', function (p) {
      return p.id !== ignoreId && p.date === session.date && p.status === 'scheduled';
    }).forEach(function (p) {
      if (!overlaps(session.time, session.durationMin, p.time, p.durationMin)) return;
      if (p.trainerId === session.trainerId) out.push('Trainer already has PT with ' + store.memberName(p.memberId) + ' at ' + u.fmtTime(p.time));
      if (p.memberId === session.memberId) out.push('Member already has PT with ' + store.trainerName(p.trainerId) + ' at ' + u.fmtTime(p.time));
    });
    store.list('classes', function (c) {
      return c.active !== false && c.trainerId === session.trainerId && Number(c.dayOfWeek) === day;
    }).forEach(function (c) {
      if (overlaps(session.time, session.durationMin, c.startTime, c.durationMin)) out.push('Trainer teaches ' + c.name + ' at ' + u.fmtTime(c.startTime));
    });
    var s = store.getSettings();
    var st = u.timeToMinutes(session.time), en = st + Number(session.durationMin || 0);
    if (st < u.timeToMinutes(s.openTime) || en > u.timeToMinutes(s.closeTime)) out.push('Outside opening hours (' + u.fmtTime(s.openTime) + '–' + u.fmtTime(s.closeTime) + ')');
    return out;
  }

  /* Suggest the next free slots for a trainer on a date. */
  function freeSlots(trainerId, date, duration, limit) {
    var s = store.getSettings();
    var open = u.timeToMinutes(s.openTime), close = u.timeToMinutes(s.closeTime);
    var nowMin = date === u.todayISO() ? new Date().getHours() * 60 + new Date().getMinutes() : -1;
    var out = [];
    for (var m = Math.ceil(Math.max(open, nowMin + 1) / 30) * 30; m + duration <= close && out.length < (limit || 6); m += 30) {
      var t = u.minutesToTime(m);
      if (!findClashes({ trainerId: trainerId, memberId: '__none__', date: date, time: t, durationMin: duration }).length) out.push(t);
    }
    return out;
  }

  /* --------------------------------------------------------------- form */
  function openBookingForm(defaults, onSaved) {
    var existing = defaults && defaults.id ? store.get('ptSessions', defaults.id) : null;
    var values = Object.assign({
      date: u.isoDate(u.addDays(new Date(), 1)), time: '10:00', durationMin: '60', price: 60, status: 'scheduled'
    }, existing || defaults || {});
    values.durationMin = String(values.durationMin);
    if (!existing && values.trainerId && !defaults.price) {
      var tr = store.get('trainers', values.trainerId);
      if (tr && tr.hourlyRate) values.price = u.round(tr.hourlyRate * 1.6 * Number(values.durationMin) / 60, 0);
    }

    var fields = [
      { name: 'trainerId', label: 'Trainer', type: 'select', options: ui.trainerOptions(), required: true, col: 'half' },
      { name: 'memberId', label: 'Member', type: 'select', options: ui.memberOptions(function (m) { return m.status !== 'cancelled'; }), required: true, col: 'half' },
      { name: 'date', label: 'Date', type: 'date', required: true, col: 'third' },
      { name: 'time', label: 'Start time', type: 'time', required: true, col: 'third' },
      { name: 'durationMin', label: 'Duration', type: 'select', options: DURATIONS, required: true, col: 'third' },
      { name: 'price', label: 'Price', type: 'number', min: 0, step: 1, required: true, col: 'half' },
      { name: 'status', label: 'Status', type: 'select', options: STATUSES.map(function (x) { return { value: x, label: u.titleCase(x) }; }), required: true, col: 'half' },
      { name: 'notes', label: 'Session notes / focus', type: 'textarea', rows: 3 }
    ];

    var m = ui.formModal({
      title: existing ? 'Edit PT session' : 'Book PT session',
      fields: fields,
      values: values,
      size: 'lg',
      submitLabel: existing ? 'Save' : 'Book session',
      extraHTML: '<div class="pt-helper"><div class="pt-clash" id="ptClash"></div><div class="pt-slots" id="ptSlots"></div></div>',
      onSubmit: function (v, close) {
        v.durationMin = Number(v.durationMin);
        v.price = Number(v.price) || 0;
        var clashes = v.status === 'scheduled' ? findClashes(v, existing && existing.id) : [];
        var save = function () {
          var rec = existing ? store.update('ptSessions', existing.id, v) : store.insert('ptSessions', v);
          ui.toast(existing ? 'Session updated' : 'PT session booked for ' + u.fmtDate(v.date, 'short') + ' at ' + u.fmtTime(v.time), 'success');
          close();
          if (onSaved) onSaved(rec);
        };
        if (clashes.length) {
          ui.confirm(clashes.join('. ') + '. Save anyway?', { title: 'Scheduling conflict', okLabel: 'Save anyway', danger: true }).then(function (ok) { if (ok) save(); });
          return false;
        }
        save();
        return false;
      }
    });

    var form = m.el.querySelector('form');
    function current() {
      var r = ui.readForm(form, fields).values;
      r.durationMin = Number(r.durationMin);
      return r;
    }
    function refreshHelper() {
      var v = current();
      var clashEl = m.el.querySelector('#ptClash');
      var slotsEl = m.el.querySelector('#ptSlots');
      if (!v.trainerId || !v.date) { clashEl.innerHTML = ''; slotsEl.innerHTML = ''; return; }
      var clashes = v.time && v.memberId ? findClashes(v, existing && existing.id) : [];
      clashEl.innerHTML = clashes.length ? '<div class="alert alert-warning">' + icon('alert', 16) + '<span>' + clashes.map(u.esc).join('<br>') + '</span></div>' :
        (v.time ? '<div class="alert alert-success">' + icon('checkCircle', 16) + '<span>Slot is free.</span></div>' : '');
      var slots = freeSlots(v.trainerId, v.date, v.durationMin || 60, 8);
      slotsEl.innerHTML = '<span class="muted small">Free slots for ' + u.esc(store.trainerName(v.trainerId)) + ':</span> ' +
        (slots.length ? slots.map(function (t) { return '<button type="button" class="chip chip-btn" data-slot="' + t + '">' + u.fmtTime(t) + '</button>'; }).join('') : '<span class="muted small">none this day</span>');
    }
    form.addEventListener('change', function (e) {
      if (e.target.name === 'trainerId' || e.target.name === 'durationMin') {
        var tr = store.get('trainers', form.querySelector('[name=trainerId]').value);
        var priceEl = form.querySelector('[name=price]');
        if (tr && tr.hourlyRate && !existing) priceEl.value = u.round(tr.hourlyRate * 1.6 * Number(form.querySelector('[name=durationMin]').value) / 60, 0);
      }
      refreshHelper();
    });
    m.el.addEventListener('click', function (e) {
      var s = e.target.closest('[data-slot]');
      if (!s) return;
      form.querySelector('[name=time]').value = s.getAttribute('data-slot');
      refreshHelper();
    });
    refreshHelper();
    return m;
  }

  /* ------------------------------------------------------ status changes */
  function complete(session, after) {
    var hasInvoice = session.invoiceId && store.get('invoices', session.invoiceId);
    var body = '<p>Mark this session as completed?</p>' +
      (hasInvoice ? '<p class="muted small">Already invoiced (' + u.esc(store.get('invoices', session.invoiceId).number) + ').</p>' :
        '<label class="checkbox"><input type="checkbox" id="ptInvoice" checked><span>Create invoice for ' + u.fmtMoney(session.price) + '</span></label>' +
        '<label class="checkbox"><input type="checkbox" id="ptPaid"><span>Payment received now (card)</span></label>');
    ui.modal({
      title: 'Complete session', size: 'sm', body: body,
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Complete', kind: 'primary', icon: 'check', onClick: function (close, dlg) {
          var patch = { status: 'completed' };
          var mkInv = dlg.querySelector('#ptInvoice') && dlg.querySelector('#ptInvoice').checked;
          var paid = dlg.querySelector('#ptPaid') && dlg.querySelector('#ptPaid').checked;
          if (mkInv && session.price > 0) {
            var inv = createInvoice(session, paid);
            patch.invoiceId = inv.id;
          }
          store.update('ptSessions', session.id, patch);
          ui.toast('Session completed' + (patch.invoiceId ? ' and invoiced' : ''), 'success');
          close();
          if (after) after();
        } }
      ]
    });
  }

  function createInvoice(session, paid) {
    var s = store.getSettings();
    var today = u.todayISO();
    var inv = store.insert('invoices', {
      number: store.nextInvoiceNumber(),
      memberId: session.memberId,
      items: [{ description: 'Personal training — ' + store.trainerName(session.trainerId) + ' (' + session.durationMin + ' min, ' + u.fmtDate(session.date, 'short') + ')', qty: 1, unitPrice: Number(session.price) || 0 }],
      issueDate: today,
      dueDate: u.isoDate(u.addDays(today, 14)),
      status: paid ? 'paid' : 'sent',
      taxRate: Number(s.taxRate) || 0,
      notes: session.notes || ''
    });
    if (paid) {
      var total = store.invoiceTotals(inv).total;
      store.insert('payments', {
        memberId: session.memberId, invoiceId: inv.id, amount: u.round(total, 2), method: 'card',
        date: today, status: 'paid', description: 'PT session ' + inv.number
      });
    }
    return inv;
  }

  function setStatus(session, status, after) {
    var label = { cancelled: 'Cancel this session?', 'no-show': 'Mark as no-show?', scheduled: 'Reopen this session?' }[status];
    ui.confirm(label, { okLabel: u.titleCase(status === 'scheduled' ? 'reopen' : status), danger: status !== 'scheduled' }).then(function (ok) {
      if (!ok) return;
      store.update('ptSessions', session.id, { status: status });
      ui.toast('Session ' + (status === 'scheduled' ? 'reopened' : status), 'success');
      if (after) after();
    });
  }

  /* ============================================================== page */
  function render(ctx) {
    var el = ctx.el;
    var state = {
      view: ctx.query.view || 'upcoming',
      trainer: ctx.query.trainer || '',
      status: ctx.query.status || '',
      range: ctx.query.range || '30'
    };
    var cleanups = [];

    function sessions() {
      return store.list('ptSessions', function (p) {
        if (state.trainer && p.trainerId !== state.trainer) return false;
        if (state.status && p.status !== state.status) return false;
        return true;
      });
    }

    function draw() {
      cleanups.forEach(function (fn) { if (fn) fn(); });
      cleanups = [];
      var today = u.todayISO();
      var monthStart = u.isoDate(u.startOfMonth(new Date()));
      var all = store.all('ptSessions');
      var upcoming = all.filter(function (p) { return p.status === 'scheduled' && p.date >= today; });
      var thisMonth = all.filter(function (p) { return p.date >= monthStart && p.date <= today; });
      var completedMonth = thisMonth.filter(function (p) { return p.status === 'completed'; });
      var noShows = thisMonth.filter(function (p) { return p.status === 'no-show'; });
      var resolved = thisMonth.filter(function (p) { return p.status !== 'scheduled'; });
      var overdue = all.filter(function (p) { return p.status === 'scheduled' && p.date < today; });

      el.innerHTML =
        ui.pageHeader({
          title: 'PT Sessions',
          subtitle: 'Personal training bookings and trainer performance',
          actions: ui.button('Export CSV', { icon: 'download', action: 'export' }) + ui.button('Book session', { icon: 'plus', kind: 'primary', action: 'new' })
        }) +
        '<div class="stat-grid">' +
        ui.statCard({ label: 'Upcoming sessions', value: upcoming.length, icon: 'calendar', color: '#4f46e5' }) +
        ui.statCard({ label: 'Completed this month', value: completedMonth.length, icon: 'checkCircle', color: '#059669' }) +
        ui.statCard({ label: 'PT revenue (month)', value: u.fmtMoney(u.sumBy(completedMonth, 'price'), { decimals: 0 }), icon: 'dollar', color: '#d97706' }) +
        ui.statCard({ label: 'No-show rate (month)', value: resolved.length ? u.fmtPercent(noShows.length / resolved.length * 100, 0) : '—', icon: 'alert', color: '#dc2626' }) +
        '</div>' +
        (overdue.length ? '<div class="alert alert-warning">' + icon('alert', 16) + '<span>' + overdue.length + ' past session(s) still marked as scheduled. ' +
          '<button class="link-btn" data-action="showOverdue">Review them</button></span></div>' : '') +
        '<div class="filter-bar">' +
        ui.segmented('view', [
          { value: 'upcoming', label: 'Upcoming', icon: 'calendar' },
          { value: 'list', label: 'All sessions', icon: 'list' },
          { value: 'stats', label: 'Trainer stats', icon: 'chart' }
        ], state.view) +
        ui.filterSelect('trainer', 'All trainers', ui.trainerOptions(), state.trainer) +
        (state.view === 'list' ? ui.filterSelect('status', 'Any status', STATUSES.map(function (s) { return { value: s, label: u.titleCase(s) }; }), state.status) : '') +
        (state.view === 'stats' ? ui.filterSelect('range', 'Period', [{ value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }, { value: '365', label: 'Last 12 months' }], state.range) : '') +
        '</div><div id="ptBody"></div>';

      var body = el.querySelector('#ptBody');
      if (state.view === 'upcoming') drawUpcoming(body);
      else if (state.view === 'list') drawList(body);
      else drawStats(body);

      ui.bindSegmented(el, 'view', function (v) { state.view = v; GM.router.setQuery(state); draw(); });
      u.$$('[data-filter]', el).forEach(function (sel) {
        sel.addEventListener('change', function () { state[sel.getAttribute('data-filter')] = sel.value; GM.router.setQuery(state); draw(); });
      });
    }

    /* ---------------------------------------- upcoming (14-day board) */
    function drawUpcoming(body) {
      var today = u.startOfDay(new Date());
      var days = u.range(14).map(function (i) { return u.addDays(today, i); });
      var list = sessions().filter(function (p) { return p.status === 'scheduled' || p.status === 'completed'; });
      var byDate = u.groupBy(list, 'date');
      var html = '<div class="pt-board">';
      days.forEach(function (d) {
        var iso = u.isoDate(d);
        var items = u.sortBy(byDate[iso] || [], 'time');
        html += '<div class="pt-day' + (u.sameDay(d, today) ? ' today' : '') + (d.getDay() === 0 || d.getDay() === 6 ? ' weekend' : '') + '">' +
          '<div class="pt-day-head"><span>' + u.DAY_SHORT[d.getDay()] + '</span><b>' + d.getDate() + '</b><small>' + u.MONTH_SHORT[d.getMonth()] + '</small>' +
          '<button class="icon-btn" data-action="newOn" data-id="' + iso + '" title="Book on this day" aria-label="Book on this day">' + icon('plus', 14) + '</button></div>' +
          '<div class="pt-day-body">' + (items.length ? items.map(sessionChip).join('') : '<span class="pt-empty">Free</span>') + '</div></div>';
      });
      body.innerHTML = html + '</div>';
    }

    function sessionChip(p) {
      var t = store.get('trainers', p.trainerId);
      var color = (t && t.color) || u.colorFor(p.trainerId);
      return '<button type="button" class="pt-chip status-' + p.status + '" data-session="' + p.id + '" style="border-left-color:' + color + ';background:' + u.hexToRgba(color, 0.1) + '">' +
        '<b>' + u.fmtTime(p.time) + '</b><span>' + u.esc(store.memberName(p.memberId)) + '</span><small>' + u.esc(t ? t.firstName : 'Unassigned') + ' · ' + p.durationMin + 'm</small>' +
        (p.status === 'completed' ? '<i class="pt-done">' + icon('check', 12) + '</i>' : '') + '</button>';
    }

    /* ---------------------------------------------------- full list */
    function drawList(body) {
      var holder = u.createEl('div');
      body.appendChild(holder);
      ui.table({
        el: holder,
        rows: sessions(),
        pageSize: 20,
        searchKeys: [function (p) { return store.memberName(p.memberId); }, function (p) { return store.trainerName(p.trainerId); }, 'notes'],
        searchPlaceholder: 'Search member, trainer or notes…',
        initialSort: { key: 'date', dir: 'desc' },
        rowClass: function (p) { return p.status === 'scheduled' && p.date < u.todayISO() ? 'row-warn' : ''; },
        onRowClick: function (p) { openDetail(p.id); },
        columns: [
          { key: 'date', label: 'When', sortValue: function (p) { return p.date + ' ' + p.time; }, render: function (p) { return '<b>' + u.fmtDate(p.date) + '</b><div class="muted small">' + u.fmtTime(p.time) + ' · ' + p.durationMin + ' min</div>'; } },
          { key: 'memberId', label: 'Member', sortValue: function (p) { return store.memberName(p.memberId); }, render: function (p) { var m = store.get('members', p.memberId); return ui.personCell(m, null, m ? '#/members/' + m.id : null); } },
          { key: 'trainerId', label: 'Trainer', sortValue: function (p) { return store.trainerName(p.trainerId); }, render: function (p) { var t = store.get('trainers', p.trainerId); return ui.personCell(t, null, t ? '#/trainers/' + t.id : null); } },
          { key: 'price', label: 'Price', align: 'right', render: function (p) { return u.fmtMoney(p.price); } },
          { key: 'invoice', label: 'Invoice', sortable: false, render: function (p) { var inv = p.invoiceId && store.get('invoices', p.invoiceId); return inv ? '<a href="#/invoices/' + inv.id + '">' + u.esc(inv.number) + '</a>' : '<span class="muted">—</span>'; } },
          { key: 'status', label: 'Status', render: function (p) { return ui.statusBadge(p.status); } },
          { key: '_a', label: '', sortable: false, align: 'right', render: function (p) { return ui.iconButton('more', { action: 'menu', id: p.id, title: 'Actions' }); } }
        ]
      });
    }

    /* ------------------------------------------------------- stats */
    function drawStats(body) {
      var days = Number(state.range) || 30;
      var from = u.isoDate(u.addDays(new Date(), -days + 1)), to = u.todayISO();
      var trainers = store.list('trainers', function (t) { return t.active !== false && (!state.trainer || t.id === state.trainer); });
      var rows = trainers.map(function (t) {
        var list = store.list('ptSessions', function (p) { return p.trainerId === t.id && p.date >= from && p.date <= to; });
        var done = list.filter(function (p) { return p.status === 'completed'; });
        var ns = list.filter(function (p) { return p.status === 'no-show'; });
        var canc = list.filter(function (p) { return p.status === 'cancelled'; });
        var clients = u.uniq(done.map(function (p) { return p.memberId; }));
        return {
          id: t.id, trainer: t, total: list.length, completed: done.length, noShow: ns.length, cancelled: canc.length,
          hours: u.sumBy(done, 'durationMin') / 60, revenue: u.sumBy(done, 'price'), clients: clients.length,
          avgPrice: done.length ? u.sumBy(done, 'price') / done.length : 0,
          showRate: done.length + ns.length ? done.length / (done.length + ns.length) * 100 : 0
        };
      });
      body.innerHTML = '<div class="detail-grid"><div class="detail-main">' +
        ui.card('Revenue by trainer', '<div id="ptRevChart" class="chart-box"></div>') +
        '</div><div class="detail-side">' +
        ui.card('Session outcomes', '<div id="ptOutcome" class="chart-box"></div>') +
        '</div></div><div id="ptStatsTable"></div>';

      ui.table({
        el: body.querySelector('#ptStatsTable'), rows: rows, pageSize: 20,
        initialSort: { key: 'revenue', dir: 'desc' },
        onRowClick: function (r) { GM.router.navigate('/trainers/' + r.id, { tab: 'pt' }); },
        columns: [
          { key: 'trainer', label: 'Trainer', sortValue: function (r) { return u.fullName(r.trainer); }, render: function (r) { return ui.personCell(r.trainer); } },
          { key: 'completed', label: 'Completed', align: 'right' },
          { key: 'hours', label: 'Hours', align: 'right', render: function (r) { return u.fmtNumber(r.hours, 1); } },
          { key: 'clients', label: 'Clients', align: 'right' },
          { key: 'avgPrice', label: 'Avg price', align: 'right', render: function (r) { return u.fmtMoney(r.avgPrice); } },
          { key: 'revenue', label: 'Revenue', align: 'right', render: function (r) { return '<b>' + u.fmtMoney(r.revenue) + '</b>'; } },
          { key: 'showRate', label: 'Show-up', align: 'right', render: function (r) { return r.completed + r.noShow ? u.fmtPercent(r.showRate, 0) : '—'; } },
          { key: 'cancelled', label: 'Cancelled', align: 'right' }
        ]
      });

      var revBox = body.querySelector('#ptRevChart');
      var sorted = u.sortBy(rows, 'revenue', 'desc').slice(0, 10);
      var drawRev = function () {
        GM.charts.bar(revBox, {
          labels: sorted.map(function (r) { return r.trainer.firstName; }), height: 240,
          series: [{ name: 'Revenue', values: sorted.map(function (r) { return u.round(r.revenue, 0); }), color: '#4f46e5' }],
          format: function (v, axis) { return axis ? u.currencySymbol() + u.fmtCompact(v) : u.fmtMoney(v, { decimals: 0 }); }
        });
      };
      drawRev();
      cleanups.push(GM.charts.autoResize(revBox, drawRev));

      GM.charts.donut(body.querySelector('#ptOutcome'), {
        height: 200, centerLabel: 'sessions',
        items: [
          { label: 'Completed', value: u.sumBy(rows, 'completed'), color: '#059669' },
          { label: 'No-show', value: u.sumBy(rows, 'noShow'), color: '#dc2626' },
          { label: 'Cancelled', value: u.sumBy(rows, 'cancelled'), color: '#94a3b8' },
          { label: 'Scheduled', value: u.sumBy(rows, 'total') - u.sumBy(rows, 'completed') - u.sumBy(rows, 'noShow') - u.sumBy(rows, 'cancelled'), color: '#4f46e5' }
        ]
      });
    }

    /* ------------------------------------------------------- detail */
    function openDetail(id) {
      var p = store.get('ptSessions', id);
      if (!p) return;
      var m = store.get('members', p.memberId), t = store.get('trainers', p.trainerId);
      var inv = p.invoiceId && store.get('invoices', p.invoiceId);
      var actions = [{ label: 'Edit', kind: 'ghost', icon: 'edit', onClick: function (close) { close(); openBookingForm({ id: p.id }, draw); } }];
      if (p.status === 'scheduled') {
        actions.push({ label: 'No-show', kind: 'ghost', onClick: function (close) { close(); setStatus(p, 'no-show', draw); } });
        actions.push({ label: 'Cancel session', kind: 'ghost', onClick: function (close) { close(); setStatus(p, 'cancelled', draw); } });
        actions.push({ label: 'Complete', kind: 'primary', icon: 'check', onClick: function (close) { close(); complete(p, draw); } });
      } else {
        actions.push({ label: 'Reopen', kind: 'secondary', onClick: function (close) { close(); setStatus(p, 'scheduled', draw); } });
      }
      ui.modal({
        title: 'PT session', size: 'md',
        body: '<div class="pt-detail">' +
          '<div class="pt-detail-people">' + ui.personCell(m, m ? m.phone : '', m ? '#/members/' + m.id : null) +
          '<span class="muted">with</span>' + ui.personCell(t, t ? (t.specialties || []).slice(0, 2).join(', ') : '', t ? '#/trainers/' + t.id : null) + '</div>' +
          ui.keyValue([
            ['Date', u.fmtDate(p.date, 'long')],
            ['Time', u.fmtTime(p.time) + ' – ' + u.fmtTime(u.minutesToTime(u.timeToMinutes(p.time) + Number(p.durationMin)))],
            ['Price', u.fmtMoney(p.price)],
            ['Status', ui.statusBadge(p.status), true],
            ['Invoice', inv ? '<a href="#/invoices/' + inv.id + '">' + u.esc(inv.number) + '</a> ' + ui.statusBadge(inv.status) : '—', true],
            ['Notes', p.notes || '—']
          ]) + '</div>',
        actions: actions
      });
    }

    /* ------------------------------------------------------- events */
    el.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-session]');
      if (chip) { openDetail(chip.getAttribute('data-session')); return; }
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action'), id = b.getAttribute('data-id');
      if (a === 'new') openBookingForm({ trainerId: state.trainer || undefined }, draw);
      if (a === 'newOn') openBookingForm({ date: id, trainerId: state.trainer || undefined }, draw);
      if (a === 'showOverdue') { state.view = 'list'; state.status = 'scheduled'; GM.router.setQuery(state); draw(); }
      if (a === 'export') {
        u.download('pt-sessions-' + u.todayISO() + '.csv', u.toCSV(sessions(), [
          { key: 'date', label: 'Date' }, { key: 'time', label: 'Time' }, { key: 'durationMin', label: 'Minutes' },
          { key: 'trainer', label: 'Trainer', value: function (p) { return store.trainerName(p.trainerId); } },
          { key: 'member', label: 'Member', value: function (p) { return store.memberName(p.memberId); } },
          { key: 'price', label: 'Price' }, { key: 'status', label: 'Status' }, { key: 'notes', label: 'Notes' }
        ]), 'text/csv');
      }
      if (a === 'menu') {
        var p = store.get('ptSessions', id);
        if (!p) return;
        var items = [{ label: 'View', icon: 'eye', onClick: function () { openDetail(p.id); } },
          { label: 'Edit', icon: 'edit', onClick: function () { openBookingForm({ id: p.id }, draw); } }];
        if (p.status === 'scheduled') {
          items.push({ label: 'Complete', icon: 'check', onClick: function () { complete(p, draw); } });
          items.push({ label: 'No-show', icon: 'x', onClick: function () { setStatus(p, 'no-show', draw); } });
          items.push({ divider: true });
          items.push({ label: 'Cancel', icon: 'trash', danger: true, onClick: function () { setStatus(p, 'cancelled', draw); } });
        } else items.push({ label: 'Reopen', icon: 'refresh', onClick: function () { setStatus(p, 'scheduled', draw); } });
        ui.dropdown(b, items);
      }
    });

    draw();
    return function () { cleanups.forEach(function (fn) { if (fn) fn(); }); };
  }

  GM.pt = { openBookingForm: openBookingForm, findClashes: findClashes, freeSlots: freeSlots, complete: complete };

  GM.router.register('/pt', render);
  GM.nav.add({ path: '/pt', label: 'PT Sessions', icon: 'target', section: 'Schedule', order: 30 });
})(window.GM);
