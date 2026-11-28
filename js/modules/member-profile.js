/* ==========================================================================
   GymFlow - modules/member-profile.js
   Route /members/:id - full member profile with tabs for overview,
   attendance, bookings, billing, PT sessions and activity.
   Depends on GM.members (members.js) for shared actions.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, charts = GM.charts, icon = GM.icons.get;

  /* ------------------------------------------------------------ barcode */
  // Deterministic Code-39-like bar pattern built from the barcode characters.
  var BAR_PATTERNS = {};
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(function (ch, i) {
    var bits = '';
    var n = (i * 7919 + 104729) % 512;
    for (var b = 0; b < 9; b++) bits += (n >> b) & 1 ? 'W' : 'n';
    BAR_PATTERNS[ch] = bits;
  });

  function barcodeSVG(code, opts) {
    opts = opts || {};
    var h = opts.height || 56;
    var narrow = 2, wide = 5, gap = 2;
    var x = 10;
    var rects = '';
    var chars = ('*' + String(code || '').toUpperCase() + '*').split('');
    chars.forEach(function (ch) {
      var pattern = ch === '*' ? 'nWnnWnWnn' : (BAR_PATTERNS[ch] || 'nnnnnnnnn');
      pattern.split('').forEach(function (p, i) {
        var w = p === 'W' ? wide : narrow;
        if (i % 2 === 0) rects += '<rect x="' + x + '" y="0" width="' + w + '" height="' + h + '"/>';
        x += w;
      });
      x += gap;
    });
    x += 10;
    return '<svg class="barcode" viewBox="0 0 ' + x + ' ' + (h + 18) + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Barcode ' + u.esc(code) + '">' +
      '<rect width="' + x + '" height="' + (h + 18) + '" fill="#fff"/><g fill="#111">' + rects + '</g>' +
      '<text x="' + x / 2 + '" y="' + (h + 14) + '" text-anchor="middle" font-family="monospace" font-size="12" fill="#111">' + u.esc(code) + '</text></svg>';
  }

  function openMembershipCard(m) {
    var s = store.getSettings();
    var plan = store.get('plans', m.planId);
    var color = (plan && plan.color) || '#4f46e5';
    if (!m.barcode) m = store.update('members', m.id, { barcode: GM.members.generateBarcode() });
    var body = '<div class="member-card-wrap">' +
      '<div class="member-card" style="--card-color:' + color + '">' +
      '<div class="mc-top"><div class="mc-brand">' + icon('dumbbell', 20) + '<span>' + u.esc(s.gymName) + '</span></div>' +
      '<span class="mc-plan">' + u.esc(plan ? plan.name : 'Member') + '</span></div>' +
      '<div class="mc-name">' + u.esc(u.fullName(m)) + '</div>' +
      '<div class="mc-meta"><div><small>Member since</small><b>' + u.fmtDate(m.joinDate) + '</b></div>' +
      '<div><small>Valid until</small><b>' + (m.membershipEnd ? u.fmtDate(m.membershipEnd) : '—') + '</b></div></div>' +
      '<div class="mc-barcode">' + barcodeSVG(m.barcode) + '</div></div></div>';
    ui.modal({
      title: 'Membership card', size: 'md', body: body,
      actions: [
        { label: 'Close', kind: 'ghost' },
        { label: 'Print card', kind: 'primary', icon: 'printer', onClick: function () { printCard(body); } }
      ]
    });
  }

  function printCard(html) {
    var w = window.open('', '_blank', 'width=520,height=420');
    if (!w) { ui.toast('Allow pop-ups to print the card', 'warning'); return; }
    var css = Array.prototype.map.call(document.querySelectorAll('link[rel=stylesheet]'), function (l) {
      return '<link rel="stylesheet" href="' + l.href + '">';
    }).join('');
    w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Membership card</title>' + css +
      '</head><body class="print-card">' + html + '</body></html>');
    w.document.close();
    setTimeout(function () { w.focus(); w.print(); }, 400);
  }

  /* ------------------------------------------------------- renew flow */
  function openRenew(m, onDone) {
    var plans = store.list('plans', function (p) { return p.active !== false; });
    if (!plans.length) { ui.toast('Create a plan first', 'warning'); GM.router.navigate('/plans'); return; }
    var settings = store.getSettings();
    var current = store.get('plans', m.planId);
    var startDefault = m.membershipEnd && u.diffDays(m.membershipEnd, new Date()) >= 0
      ? u.isoDate(u.addDays(m.membershipEnd, 1)) : u.todayISO();
    var fields = [
      { name: 'planId', label: 'Plan', type: 'select', required: true, options: ui.planOptions, col: 'full' },
      { name: 'start', label: 'Start date', type: 'date', required: true, col: 'half' },
      { name: 'end', label: 'End date', type: 'date', required: true, col: 'half' },
      { name: 'includeSignup', label: 'Charge signup fee', type: 'checkbox', col: 'half' },
      { name: 'discount', label: 'Discount %', type: 'number', min: 0, max: 100, step: 1, col: 'half' },
      { name: 'markPaid', label: 'Payment received now', type: 'checkbox', col: 'half' },
      { name: 'method', label: 'Payment method', type: 'select', col: 'half',
        options: [{ value: 'card', label: 'Card' }, { value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank transfer' }, { value: 'online', label: 'Online' }] }
    ];
    var values = {
      planId: (current && current.active !== false ? current.id : plans[0].id),
      start: startDefault, includeSignup: !m.planId, discount: 0, markPaid: true, method: 'card'
    };
    values.end = GM.members.planEndDate(store.get('plans', values.planId), values.start);

    var summaryHTML = '<div class="renew-summary"></div>';
    ui.formModal({
      title: 'Renew membership — ' + u.fullName(m),
      size: 'md',
      fields: fields,
      values: values,
      extraHTML: summaryHTML,
      submitLabel: 'Renew',
      onOpen: function (dlg) {
        var planSel = dlg.querySelector('[name=planId]');
        var startIn = dlg.querySelector('[name=start]');
        var endIn = dlg.querySelector('[name=end]');
        var summary = dlg.querySelector('.renew-summary');
        function update(recalcEnd) {
          var p = store.get('plans', planSel.value);
          if (recalcEnd && p && startIn.value) endIn.value = GM.members.planEndDate(p, startIn.value);
          var signup = dlg.querySelector('[name=includeSignup]').checked && p ? Number(p.signupFee) || 0 : 0;
          var disc = u.clamp(u.toNumber(dlg.querySelector('[name=discount]').value), 0, 100);
          var base = p ? Number(p.price) || 0 : 0;
          var sub = base * (1 - disc / 100) + signup;
          var tax = sub * (settings.taxRate || 0) / 100;
          summary.innerHTML = '<dl class="kv kv-tight">' +
            '<dt>Plan price</dt><dd>' + u.fmtMoney(base) + '</dd>' +
            (disc ? '<dt>Discount</dt><dd>-' + u.fmtMoney(base * disc / 100) + '</dd>' : '') +
            (signup ? '<dt>Signup fee</dt><dd>' + u.fmtMoney(signup) + '</dd>' : '') +
            '<dt>Tax (' + settings.taxRate + '%)</dt><dd>' + u.fmtMoney(tax) + '</dd>' +
            '<dt><b>Total</b></dt><dd><b>' + u.fmtMoney(sub + tax) + '</b></dd>' +
            '<dt>Duration</dt><dd>' + (startIn.value && endIn.value ? (u.diffDays(endIn.value, startIn.value) + 1) + ' days' : '—') + '</dd></dl>';
        }
        planSel.addEventListener('change', function () { update(true); });
        startIn.addEventListener('change', function () { update(true); });
        endIn.addEventListener('change', function () { update(false); });
        u.$$('[name=includeSignup],[name=discount]', dlg).forEach(function (x) { x.addEventListener('input', function () { update(false); }); x.addEventListener('change', function () { update(false); }); });
        update(false);
      },
      onSubmit: function (v) {
        var p = store.get('plans', v.planId);
        if (u.diffDays(v.end, v.start) < 0) return { errors: { end: 'End must be after start' } };
        var disc = u.clamp(u.toNumber(v.discount), 0, 100);
        var items = [{ description: p.name + ' membership (' + u.fmtDate(v.start) + ' – ' + u.fmtDate(v.end) + ')', qty: 1, unitPrice: u.round(p.price * (1 - disc / 100), 2) }];
        if (v.includeSignup && Number(p.signupFee)) items.push({ description: 'Signup fee', qty: 1, unitPrice: Number(p.signupFee) });
        var inv = store.insert('invoices', {
          number: store.nextInvoiceNumber(), memberId: m.id, items: items,
          issueDate: u.todayISO(), dueDate: u.isoDate(u.addDays(new Date(), 7)),
          status: v.markPaid ? 'paid' : 'sent', taxRate: settings.taxRate || 0,
          notes: disc ? 'Includes ' + disc + '% discount' : ''
        });
        if (v.markPaid) {
          store.insert('payments', {
            memberId: m.id, invoiceId: inv.id, amount: u.round(store.invoiceTotals(inv).total, 2),
            method: v.method || 'card', date: u.todayISO(), status: 'paid', description: 'Membership renewal — ' + p.name
          });
        }
        store.update('members', m.id, {
          planId: p.id, membershipStart: v.start, membershipEnd: v.end, status: 'active', frozenAt: null
        });
        store.notify('Membership renewed', u.fullName(m) + ' renewed ' + p.name + ' until ' + u.fmtDate(v.end) + '.', 'success', '/members/' + m.id);
        ui.toast('Membership renewed — invoice ' + inv.number, 'success');
        if (onDone) onDone();
      }
    });
  }

  function openCancel(m, onDone) {
    ui.formModal({
      title: 'Cancel membership', size: 'sm',
      fields: [
        { name: 'reason', label: 'Reason', type: 'select', required: true,
          options: ['Moving away', 'Too expensive', 'Not using it', 'Health reasons', 'Switched gym', 'Other'] },
        { name: 'effective', label: 'Effective date', type: 'date', required: true },
        { name: 'comment', label: 'Comment', type: 'textarea', rows: 2 }
      ],
      values: { effective: u.todayISO() },
      submitLabel: 'Cancel membership',
      onSubmit: function (v) {
        var note = '[' + u.todayISO() + '] Cancelled: ' + v.reason + (v.comment ? ' — ' + v.comment : '');
        store.update('members', m.id, {
          status: 'cancelled', cancelReason: v.reason, membershipEnd: v.effective,
          notes: (m.notes ? m.notes + '\n' : '') + note
        });
        store.removeWhere('bookings', function (b) { return b.memberId === m.id && b.status === 'booked' && b.date > v.effective; });
        ui.toast('Membership cancelled', 'info');
        if (onDone) onDone();
      }
    });
  }

  /* ------------------------------------------------------------- header */
  function headerHTML(m) {
    var st = store.membershipState(m);
    var plan = store.get('plans', m.planId);
    return '<header class="profile-header">' +
      '<a class="icon-btn back-btn" href="#/members" aria-label="Back to members">' + icon('arrowLeft') + '</a>' +
      ui.avatar(m, 72) +
      '<div class="profile-id"><h1 class="page-title">' + u.esc(u.fullName(m)) + '</h1>' +
      '<div class="profile-sub">' + ui.statusBadge(st) +
      '<span>' + icon('layers', 14) + u.esc(plan ? plan.name : 'No plan') + '</span>' +
      '<span>' + icon('barcode', 14) + u.esc(m.barcode || 'No card') + '</span>' +
      '<span>' + icon('calendar', 14) + 'Joined ' + u.fmtDate(m.joinDate) + '</span></div>' +
      ((m.tags || []).length ? '<div class="profile-tags">' + m.tags.map(function (t) { return '<span class="chip">' + u.esc(t) + '</span>'; }).join('') + '</div>' : '') +
      '</div>' +
      '<div class="page-actions">' +
      ui.button('Check in', { icon: 'login', kind: 'primary', action: 'checkin' }) +
      ui.button('Renew', { icon: 'refresh', action: 'renew' }) +
      ui.button('Edit', { icon: 'edit', action: 'edit' }) +
      ui.iconButton('more', { action: 'more', title: 'More actions' }) +
      '</div></header>';
  }

  /* ----------------------------------------------------------- overview */
  function renderOverview(panel, m, refresh) {
    var st = store.membershipState(m);
    var plan = store.get('plans', m.planId);
    var totalDays = m.membershipStart && m.membershipEnd ? Math.max(1, u.diffDays(m.membershipEnd, m.membershipStart) + 1) : 0;
    var left = GM.members.daysLeft(m);
    var pctLeft = totalDays && left !== null ? u.clamp(left / totalDays * 100, 0, 100) : 0;
    var ringColor = left === null ? '#94a3b8' : left < 0 ? '#dc2626' : left <= 14 ? '#d97706' : '#059669';
    var visits30 = store.count('checkins', function (c) { return c.memberId === m.id && u.diffDays(new Date(), c.timestamp) <= 30; });
    var visitsAll = store.count('checkins', function (c) { return c.memberId === m.id; });
    var balance = GM.members.balance(m.id);
    var spent = u.sumBy(store.list('payments', function (p) { return p.memberId === m.id && p.status === 'paid'; }), 'amount');
    var lastV = GM.members.lastVisit(m.id);
    var nextBooking = u.sortBy(store.list('bookings', function (b) { return b.memberId === m.id && b.status === 'booked' && b.date >= u.todayISO(); }), 'date')[0];
    var nextClass = nextBooking ? store.get('classes', nextBooking.classId) : null;

    panel.innerHTML =
      '<div class="stats-grid">' +
      ui.statCard({ label: 'Visits (30 days)', value: visits30, icon: 'activity', color: '#4f46e5', sub: visitsAll + ' all time' }) +
      ui.statCard({ label: 'Last visit', value: lastV ? u.relativeTime(lastV) : 'Never', icon: 'clock', color: '#0891b2' }) +
      ui.statCard({ label: 'Outstanding', value: u.fmtMoney(balance), icon: 'alert', color: balance > 0 ? '#dc2626' : '#059669' }) +
      ui.statCard({ label: 'Lifetime value', value: u.fmtMoney(spent), icon: 'dollar', color: '#059669' }) +
      '</div>' +
      '<div class="profile-grid">' +
      '<div class="profile-col">' +
      ui.card('Membership',
        '<div class="membership-box">' +
        '<div class="ring-wrap">' + charts.ring(pctLeft, { size: 96, stroke: 9, color: ringColor }) +
        '<div class="ring-caption">' + (left === null ? 'No end date' : left < 0 ? 'Expired ' + Math.abs(left) + 'd ago' : left + ' days left') + '</div></div>' +
        ui.keyValue([
          ['Status', ui.statusBadge(st), true],
          ['Plan', plan ? plan.name + ' (' + u.fmtMoney(plan.price) + ' / ' + plan.billing + ')' : 'No plan'],
          ['Start', u.fmtDate(m.membershipStart)],
          ['End', u.fmtDate(m.membershipEnd)],
          ['Trainer', m.trainerId ? '<a href="#/trainers/' + m.trainerId + '">' + u.esc(store.trainerName(m.trainerId)) + '</a>' : '—', true],
          plan && plan.classCredits ? ['Class credits', plan.classCredits + ' / period'] : null,
          m.status === 'frozen' && m.frozenAt ? ['Frozen since', u.fmtDate(m.frozenAt)] : null,
          m.cancelReason ? ['Cancel reason', m.cancelReason] : null
        ]) + '</div>',
        { actions: ui.button('Card', { icon: 'card', size: 'sm', kind: 'ghost', action: 'card' }) }) +
      ui.card('Contact', ui.keyValue([
        ['Email', m.email ? '<a href="mailto:' + u.esc(m.email) + '">' + u.esc(m.email) + '</a>' : '—', true],
        ['Phone', m.phone ? '<a href="tel:' + u.esc(m.phone) + '">' + u.esc(m.phone) + '</a>' : '—', true],
        ['Address', m.address],
        ['Date of birth', m.dob ? u.fmtDate(m.dob) + ' (' + u.age(m.dob) + ' yrs)' : ''],
        ['Gender', m.gender ? u.titleCase(m.gender) : '']
      ])) +
      ui.card('Emergency contact', ui.keyValue([['Name', m.emergencyName], ['Phone', m.emergencyPhone]])) +
      '</div>' +
      '<div class="profile-col">' +
      (nextClass ? ui.card('Next booking', '<div class="next-booking">' + icon('calendar', 20) + '<div><b>' + u.esc(nextClass.name) + '</b><div class="muted">' +
        u.fmtDate(nextBooking.date, 'long') + ' · ' + u.fmtTime(nextClass.startTime) + ' · ' + u.esc(nextClass.room || '') + '</div></div></div>') : '') +
      ui.card('Notes', '<textarea class="input notes-editor" rows="7" placeholder="Add notes about goals, injuries or preferences…">' + u.esc(m.notes || '') + '</textarea>' +
        '<div class="notes-actions"><span class="muted notes-status"></span>' + ui.button('Save notes', { size: 'sm', kind: 'primary', action: 'save-notes' }) + '</div>') +
      ui.card('Tags', '<div class="tag-editor"><div class="tag-list">' + (m.tags || []).map(function (t) {
        return '<span class="chip chip-removable">' + u.esc(t) + '<button type="button" data-tag="' + u.esc(t) + '" aria-label="Remove tag ' + u.esc(t) + '">' + icon('x', 12) + '</button></span>';
      }).join('') + '</div><form class="tag-form"><input class="input input-sm" name="tag" placeholder="Add tag and press Enter" maxlength="24"></form></div>') +
      '</div></div>';

    var notes = panel.querySelector('.notes-editor');
    var status = panel.querySelector('.notes-status');
    notes.addEventListener('input', function () { status.textContent = 'Unsaved changes'; });
    panel.querySelector('[data-action="save-notes"]').addEventListener('click', function () {
      store.update('members', m.id, { notes: notes.value });
      m.notes = notes.value;
      status.textContent = 'Saved ' + u.fmtTime(new Date());
    });
    panel.querySelector('.tag-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = e.target.tag.value.trim();
      if (!v) return;
      var tags = (m.tags || []).slice();
      if (tags.indexOf(v) === -1) tags.push(v);
      store.update('members', m.id, { tags: tags });
      refresh();
    });
    panel.querySelector('.tag-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tag]');
      if (!b) return;
      store.update('members', m.id, { tags: (m.tags || []).filter(function (t) { return t !== b.getAttribute('data-tag'); }) });
      refresh();
    });
    panel.querySelector('[data-action="card"]').addEventListener('click', function () { openMembershipCard(m); });
  }

  /* ---------------------------------------------------------- attendance */
  function renderAttendance(panel, m) {
    var list = u.sortBy(store.list('checkins', function (c) { return c.memberId === m.id; }), 'timestamp', 'desc');
    if (!list.length) {
      panel.innerHTML = ui.emptyState({ icon: 'activity', title: 'No visits yet', message: 'Check-ins for this member will appear here.' });
      return;
    }
    var durations = list.filter(function (c) { return c.checkout; }).map(function (c) {
      return (new Date(c.checkout) - new Date(c.timestamp)) / 60000;
    });
    var avgMin = durations.length ? u.avgBy(durations, function (x) { return x; }) : 0;
    var byDow = u.countBy(list, function (c) { return new Date(c.timestamp).getDay(); });
    var favDay = Object.keys(byDow).sort(function (a, b) { return byDow[b] - byDow[a]; })[0];
    var byHour = u.countBy(list, function (c) { return new Date(c.timestamp).getHours(); });
    var favHour = Object.keys(byHour).sort(function (a, b) { return byHour[b] - byHour[a]; })[0];
    var streak = weekStreak(list);

    panel.innerHTML =
      '<div class="stats-grid">' +
      ui.statCard({ label: 'Total visits', value: list.length, icon: 'activity', color: '#4f46e5' }) +
      ui.statCard({ label: 'Avg. visit length', value: avgMin ? Math.round(avgMin) + ' min' : '—', icon: 'clock', color: '#0891b2' }) +
      ui.statCard({ label: 'Favourite time', value: favDay !== undefined ? u.DAY_SHORT[favDay] + ' ' + u.fmtTime(u.pad(favHour) + ':00') : '—', icon: 'star', color: '#d97706' }) +
      ui.statCard({ label: 'Weekly streak', value: u.pluralize(streak, 'week'), icon: 'zap', color: '#059669' }) +
      '</div>' +
      '<div class="profile-grid">' +
      ui.card('Last 12 weeks', '<div class="att-heatmap"></div>') +
      ui.card('Visits per month', '<div class="att-monthly"></div>') +
      '</div>' +
      ui.card('Visit history', '<div class="att-table"></div>', { flush: true });

    // Heatmap: rows = weekdays, cols = weeks (oldest -> newest)
    var weeks = 12;
    var start = u.startOfWeek(u.addDays(new Date(), -7 * (weeks - 1)), 1);
    var values = u.range(7).map(function () { return u.range(weeks).map(function () { return 0; }); });
    list.forEach(function (c) {
      var d = u.toDate(c.timestamp);
      var w = Math.floor(u.diffDays(d, start) / 7);
      if (w < 0 || w >= weeks) return;
      values[(d.getDay() + 6) % 7][w]++;
    });
    charts.heatmap(panel.querySelector('.att-heatmap'), {
      rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      cols: u.range(weeks).map(function (i) { return i % 2 === 0 ? u.fmtDate(u.addDays(start, i * 7), 'short') : ''; }),
      values: values,
      color: '#059669'
    });

    var months = u.lastNMonths(12);
    var perMonth = u.countBy(list, function (c) { return u.monthKey(c.timestamp); });
    var monthlyEl = panel.querySelector('.att-monthly');
    var drawMonthly = function () {
      charts.bar(monthlyEl, {
        labels: months.map(function (k) { return u.fmtDate(k + '-01', 'monthShort'); }),
        series: [{ name: 'Visits', values: months.map(function (k) { return perMonth[k] || 0; }), color: '#4f46e5' }],
        height: 200
      });
    };
    drawMonthly();
    var stopResize = charts.autoResize(monthlyEl, drawMonthly);

    ui.table({
      el: panel.querySelector('.att-table'),
      rows: list,
      pageSize: 10,
      columns: [
        { key: 'timestamp', label: 'Date', render: function (c) { return u.fmtDate(c.timestamp, 'long'); } },
        { key: 'in', label: 'In', sortable: false, render: function (c) { return u.fmtTime(new Date(c.timestamp)); } },
        { key: 'checkout', label: 'Out', render: function (c) { return c.checkout ? u.fmtTime(new Date(c.checkout)) : '<span class="badge badge-success">In gym</span>'; } },
        { key: 'dur', label: 'Duration', sortValue: function (c) { return c.checkout ? new Date(c.checkout) - new Date(c.timestamp) : 0; },
          render: function (c) { return c.checkout ? Math.round((new Date(c.checkout) - new Date(c.timestamp)) / 60000) + ' min' : '—'; } },
        { key: 'method', label: 'Method', render: function (c) { return u.esc(u.titleCase(c.method || 'desk')); } }
      ]
    });
    return stopResize;
  }

  function weekStreak(list) {
    var weeks = {};
    list.forEach(function (c) { weeks[u.isoDate(u.startOfWeek(c.timestamp, 1))] = true; });
    var streak = 0;
    var w = u.startOfWeek(new Date(), 1);
    if (!weeks[u.isoDate(w)]) w = u.addDays(w, -7); // current week may not have a visit yet
    while (weeks[u.isoDate(w)]) { streak++; w = u.addDays(w, -7); }
    return streak;
  }

  /* ----------------------------------------------------------- bookings */
  function renderBookings(panel, m, refresh) {
    var list = u.sortBy(store.list('bookings', function (b) { return b.memberId === m.id; }), 'date', 'desc');
    var counts = u.countBy(list, 'status');
    var past = list.filter(function (b) { return b.date < u.todayISO() && b.status !== 'cancelled'; });
    var attendRate = past.length ? (counts.attended || 0) / past.length * 100 : 0;
    var byCat = u.countBy(list.filter(function (b) { return b.status === 'attended'; }), function (b) {
      var c = store.get('classes', b.classId); return c ? c.category : 'Other';
    });

    panel.innerHTML =
      '<div class="stats-grid">' +
      ui.statCard({ label: 'Upcoming', value: list.filter(function (b) { return b.status === 'booked' && b.date >= u.todayISO(); }).length, icon: 'calendar', color: '#4f46e5' }) +
      ui.statCard({ label: 'Attended', value: counts.attended || 0, icon: 'checkCircle', color: '#059669' }) +
      ui.statCard({ label: 'No-shows', value: counts['no-show'] || 0, icon: 'x', color: '#dc2626' }) +
      ui.statCard({ label: 'Attendance rate', value: u.fmtPercent(attendRate, 0), icon: 'target', color: '#d97706' }) +
      '</div>' +
      '<div class="profile-grid">' +
      ui.card('Bookings', '<div class="bk-table"></div>', { flush: true, actions: ui.button('Book class', { icon: 'plus', size: 'sm', kind: 'primary', action: 'book' }) }) +
      ui.card('Favourite categories', '<div class="bk-donut"></div>') +
      '</div>';

    charts.donut(panel.querySelector('.bk-donut'), {
      items: Object.keys(byCat).map(function (k) { return { label: k, value: byCat[k] }; }),
      centerLabel: 'attended', height: 200
    });

    ui.table({
      el: panel.querySelector('.bk-table'),
      rows: list,
      pageSize: 10,
      empty: 'No class bookings yet',
      columns: [
        { key: 'date', label: 'Date', render: function (b) { return u.fmtDate(b.date); } },
        { key: 'class', label: 'Class', sortValue: function (b) { var c = store.get('classes', b.classId); return c ? c.name : ''; },
          render: function (b) {
            var c = store.get('classes', b.classId);
            return c ? '<a href="#/classes/' + c.id + '">' + u.esc(c.name) + '</a><div class="cell-sub">' + u.fmtTime(c.startTime) + ' · ' + u.esc(c.room || '') + '</div>' : '<span class="muted">Deleted class</span>';
          } },
        { key: 'status', label: 'Status', render: function (b) { return ui.statusBadge(b.status); } },
        { key: '_a', label: '', sortable: false, align: 'right', render: function (b) {
          return b.status === 'booked' && b.date >= u.todayISO() ? ui.button('Cancel', { size: 'sm', kind: 'ghost', action: 'cancel-booking', id: b.id }) : '';
        } }
      ]
    });

    panel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.getAttribute('data-action') === 'cancel-booking') {
        store.update('bookings', b.getAttribute('data-id'), { status: 'cancelled' });
        ui.toast('Booking cancelled', 'info');
        refresh();
      }
      if (b.getAttribute('data-action') === 'book') openBookClass(m, refresh);
    });
  }

  function upcomingOccurrences(days) {
    var out = [];
    var classes = store.list('classes', function (c) { return c.active !== false; });
    u.range(days).forEach(function (i) {
      var d = u.addDays(new Date(), i);
      var iso = u.isoDate(d);
      classes.forEach(function (c) {
        if (Number(c.dayOfWeek) !== d.getDay()) return;
        if (i === 0 && u.timeToMinutes(c.startTime) < new Date().getHours() * 60 + new Date().getMinutes()) return;
        out.push({ cls: c, date: iso });
      });
    });
    return u.sortBy(out, function (o) { return o.date + ' ' + o.cls.startTime; });
  }

  function openBookClass(m, onDone) {
    var occ = upcomingOccurrences(14);
    var booked = {};
    store.list('bookings', function (b) { return b.status !== 'cancelled'; }).forEach(function (b) {
      var k = b.classId + '|' + b.date;
      booked[k] = (booked[k] || 0) + (b.status === 'waitlist' ? 0 : 1);
      if (b.memberId === m.id) booked['me|' + k] = true;
    });
    var body = u.createEl('div', { class: 'book-list' });
    body.innerHTML = occ.length ? occ.map(function (o) {
      var k = o.cls.id + '|' + o.date;
      var taken = booked[k] || 0;
      var full = taken >= (o.cls.capacity || 0);
      var mine = booked['me|' + k];
      return '<div class="book-row"><span class="book-color" style="background:' + (o.cls.color || u.colorFor(o.cls.category)) + '"></span>' +
        '<div class="book-info"><b>' + u.esc(o.cls.name) + '</b><div class="muted">' + u.fmtDate(o.date, 'short') + ' ' + u.DAY_SHORT[u.toDate(o.date).getDay()] +
        ' · ' + u.fmtTime(o.cls.startTime) + ' · ' + u.esc(store.trainerName(o.cls.trainerId)) + '</div></div>' +
        '<div class="book-cap">' + taken + '/' + (o.cls.capacity || 0) + ui.progress(taken, o.cls.capacity || 1) + '</div>' +
        (mine ? '<span class="badge badge-success">Booked</span>'
          : '<button type="button" class="btn btn-sm ' + (full ? 'btn-secondary' : 'btn-primary') + '" data-class="' + o.cls.id + '" data-date="' + o.date + '" data-full="' + (full ? 1 : 0) + '">' + (full ? 'Waitlist' : 'Book') + '</button>') +
        '</div>';
    }).join('') : ui.emptyState({ icon: 'calendar', title: 'No upcoming classes', message: 'Add classes to the schedule first.' });

    var dlg = ui.modal({ title: 'Book a class for ' + u.fullName(m), size: 'lg', body: body });
    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-class]');
      if (!b) return;
      var max = store.getSettings().maxBookingsPerDay || 3;
      var sameDay = store.count('bookings', function (x) { return x.memberId === m.id && x.date === b.getAttribute('data-date') && x.status === 'booked'; });
      if (sameDay >= max) { ui.toast('Limit of ' + max + ' bookings per day reached', 'warning'); return; }
      var full = b.getAttribute('data-full') === '1';
      store.insert('bookings', { classId: b.getAttribute('data-class'), memberId: m.id, date: b.getAttribute('data-date'), status: full ? 'waitlist' : 'booked' });
      ui.toast(full ? 'Added to waitlist' : 'Class booked', 'success');
      dlg.close();
      if (onDone) onDone();
    });
  }

  /* ------------------------------------------------------------ billing */
  function renderBilling(panel, m) {
    var invoices = u.sortBy(store.list('invoices', function (i) { return i.memberId === m.id; }), 'issueDate', 'desc');
    var payments = u.sortBy(store.list('payments', function (p) { return p.memberId === m.id; }), 'date', 'desc');
    var paid = u.sumBy(payments.filter(function (p) { return p.status === 'paid'; }), 'amount');
    var refunded = u.sumBy(payments.filter(function (p) { return p.status === 'refunded'; }), 'amount');
    var balance = GM.members.balance(m.id);
    var invoiced = u.sumBy(invoices.filter(function (i) { return i.status !== 'void' && i.status !== 'draft'; }), function (i) { return store.invoiceTotals(i).total; });

    panel.innerHTML =
      '<div class="stats-grid">' +
      ui.statCard({ label: 'Invoiced', value: u.fmtMoney(invoiced), icon: 'file', color: '#4f46e5' }) +
      ui.statCard({ label: 'Paid', value: u.fmtMoney(paid), icon: 'checkCircle', color: '#059669' }) +
      ui.statCard({ label: 'Refunded', value: u.fmtMoney(refunded), icon: 'refresh', color: '#64748b' }) +
      ui.statCard({ label: 'Balance due', value: u.fmtMoney(balance), icon: 'alert', color: balance > 0 ? '#dc2626' : '#059669' }) +
      '</div>' +
      ui.card('Invoices', '<div class="inv-table"></div>', { flush: true, actions: '<a class="btn btn-sm btn-primary" href="#/invoices?member=' + m.id + '">' + icon('plus', 14) + '<span>New invoice</span></a>' }) +
      ui.card('Payments', '<div class="pay-table"></div>', { flush: true });

    ui.table({
      el: panel.querySelector('.inv-table'),
      rows: invoices, pageSize: 8, empty: 'No invoices',
      onRowClick: function (i) { GM.router.navigate('/invoices/' + i.id); },
      columns: [
        { key: 'number', label: 'Number', render: function (i) { return '<b>' + u.esc(i.number) + '</b>'; } },
        { key: 'issueDate', label: 'Issued', render: function (i) { return u.fmtDate(i.issueDate); } },
        { key: 'dueDate', label: 'Due', render: function (i) { return u.fmtDate(i.dueDate); } },
        { key: 'total', label: 'Total', align: 'right', sortValue: function (i) { return store.invoiceTotals(i).total; }, render: function (i) { return u.fmtMoney(store.invoiceTotals(i).total); } },
        { key: 'balance', label: 'Balance', align: 'right', sortValue: function (i) { return store.invoiceTotals(i).balance; },
          render: function (i) { var b = store.invoiceTotals(i).balance; return i.status === 'void' ? '—' : '<span class="' + (b > 0.005 ? 'text-danger' : '') + '">' + u.fmtMoney(Math.max(0, b)) + '</span>'; } },
        { key: 'status', label: 'Status', render: function (i) { return ui.statusBadge(i.status); } }
      ]
    });
    ui.table({
      el: panel.querySelector('.pay-table'),
      rows: payments, pageSize: 8, empty: 'No payments',
      columns: [
        { key: 'date', label: 'Date', render: function (p) { return u.fmtDate(p.date); } },
        { key: 'description', label: 'Description' },
        { key: 'method', label: 'Method', render: function (p) { return u.esc(u.titleCase(p.method)); } },
        { key: 'amount', label: 'Amount', align: 'right', render: function (p) { return u.fmtMoney(p.amount); } },
        { key: 'status', label: 'Status', render: function (p) { return ui.statusBadge(p.status); } }
      ]
    });
  }

  /* -------------------------------------------------------- PT sessions */
  function renderPT(panel, m, refresh) {
    var list = u.sortBy(store.list('ptSessions', function (s) { return s.memberId === m.id; }), function (s) { return s.date + ' ' + s.time; }, 'desc');
    var done = list.filter(function (s) { return s.status === 'completed'; });
    var upcoming = list.filter(function (s) { return s.status === 'scheduled' && s.date >= u.todayISO(); });
    panel.innerHTML =
      '<div class="stats-grid">' +
      ui.statCard({ label: 'Completed sessions', value: done.length, icon: 'checkCircle', color: '#059669' }) +
      ui.statCard({ label: 'Upcoming', value: upcoming.length, icon: 'calendar', color: '#4f46e5' }) +
      ui.statCard({ label: 'Hours trained', value: u.round(u.sumBy(done, 'durationMin') / 60, 1), icon: 'clock', color: '#0891b2' }) +
      ui.statCard({ label: 'PT spend', value: u.fmtMoney(u.sumBy(done, 'price')), icon: 'dollar', color: '#d97706' }) +
      '</div>' +
      ui.card('Personal training', '<div class="pt-table"></div>', { flush: true, actions: ui.button('Schedule session', { icon: 'plus', size: 'sm', kind: 'primary', action: 'add-pt' }) });

    ui.table({
      el: panel.querySelector('.pt-table'),
      rows: list, pageSize: 10, empty: 'No personal training sessions',
      columns: [
        { key: 'date', label: 'Date', sortValue: function (s) { return s.date + s.time; }, render: function (s) { return u.fmtDate(s.date) + '<div class="cell-sub">' + u.fmtTime(s.time) + ' · ' + s.durationMin + ' min</div>'; } },
        { key: 'trainer', label: 'Trainer', sortValue: function (s) { return store.trainerName(s.trainerId); }, render: function (s) { return u.esc(store.trainerName(s.trainerId)); } },
        { key: 'price', label: 'Price', align: 'right', render: function (s) { return u.fmtMoney(s.price); } },
        { key: 'status', label: 'Status', render: function (s) { return ui.statusBadge(s.status); } },
        { key: 'notes', label: 'Notes', render: function (s) { return '<span class="muted">' + u.esc(u.truncate(s.notes || '', 50)) + '</span>'; } }
      ]
    });

    panel.querySelector('[data-action="add-pt"]').addEventListener('click', function () {
      ui.formModal({
        title: 'Schedule PT session', size: 'md',
        fields: [
          { name: 'trainerId', label: 'Trainer', type: 'select', required: true, options: ui.trainerOptions, col: 'full' },
          { name: 'date', label: 'Date', type: 'date', required: true, col: 'third' },
          { name: 'time', label: 'Time', type: 'time', required: true, col: 'third' },
          { name: 'durationMin', label: 'Minutes', type: 'number', min: 15, max: 180, step: 15, required: true, col: 'third' },
          { name: 'price', label: 'Price', type: 'number', min: 0, step: 0.01, col: 'half' },
          { name: 'notes', label: 'Focus / notes', type: 'textarea', rows: 2, col: 'full' }
        ],
        values: { trainerId: m.trainerId || '', date: u.isoDate(u.addDays(new Date(), 1)), time: '09:00', durationMin: 60 },
        onOpen: function (dlg) {
          var tSel = dlg.querySelector('[name=trainerId]');
          var price = dlg.querySelector('[name=price]');
          function fill() { var t = store.get('trainers', tSel.value); if (t && !price.value) price.value = t.hourlyRate || ''; }
          tSel.addEventListener('change', function () { price.value = ''; fill(); });
          fill();
        },
        onSubmit: function (v) {
          var start = u.timeToMinutes(v.time), end = start + Number(v.durationMin);
          var clash = store.list('ptSessions', function (s) {
            if (s.trainerId !== v.trainerId || s.date !== v.date || s.status === 'cancelled') return false;
            var s0 = u.timeToMinutes(s.time), s1 = s0 + Number(s.durationMin || 60);
            return start < s1 && end > s0;
          });
          if (clash.length) return { errors: { time: 'Trainer already booked at ' + u.fmtTime(clash[0].time) } };
          store.insert('ptSessions', Object.assign({ memberId: m.id, status: 'scheduled' }, v, { price: u.toNumber(v.price) }));
          ui.toast('PT session scheduled', 'success');
          refresh();
        }
      });
    });
  }

  /* ----------------------------------------------------------- activity */
  function renderActivity(panel, m) {
    // Build a timeline from activity log + related records for richer history.
    var events = [];
    store.list('activity', function (a) { return a.entity === 'members' && a.entityId === m.id; }).forEach(function (a) {
      events.push({ ts: a.createdAt, icon: 'user', text: 'Profile ' + a.action + (a.details ? ' — ' + a.details : '') });
    });
    store.list('checkins', function (c) { return c.memberId === m.id; }).forEach(function (c) {
      events.push({ ts: c.timestamp, icon: 'login', text: 'Checked in via ' + (c.method || 'desk') });
    });
    store.list('payments', function (p) { return p.memberId === m.id; }).forEach(function (p) {
      events.push({ ts: p.createdAt || p.date, icon: 'card', text: 'Payment ' + u.fmtMoney(p.amount) + ' (' + p.status + ') — ' + (p.description || '') });
    });
    store.list('invoices', function (i) { return i.memberId === m.id; }).forEach(function (i) {
      events.push({ ts: i.createdAt || i.issueDate, icon: 'file', text: 'Invoice ' + i.number + ' issued (' + i.status + ')' });
    });
    store.list('bookings', function (b) { return b.memberId === m.id; }).forEach(function (b) {
      var c = store.get('classes', b.classId);
      events.push({ ts: b.createdAt || b.date, icon: 'calendar', text: 'Booked ' + (c ? c.name : 'class') + ' for ' + u.fmtDate(b.date) + ' (' + b.status + ')' });
    });
    events.push({ ts: m.createdAt || m.joinDate, icon: 'userPlus', text: 'Joined the gym' });
    events = u.sortBy(events, 'ts', 'desc');

    var filters = '<div class="filter-row">' + ui.segmented('act', [
      { value: 'all', label: 'All' }, { value: 'login', label: 'Visits' }, { value: 'card', label: 'Payments' },
      { value: 'calendar', label: 'Bookings' }, { value: 'user', label: 'Profile' }], 'all') + '</div>';
    panel.innerHTML = ui.card('Timeline', filters + '<ol class="timeline"></ol><div class="timeline-more"></div>');
    var listEl = panel.querySelector('.timeline');
    var moreEl = panel.querySelector('.timeline-more');
    var filter = 'all', shown = 40;
    function draw() {
      var rows = events.filter(function (e) { return filter === 'all' || e.icon === filter || (filter === 'card' && e.icon === 'file') || (filter === 'user' && e.icon === 'userPlus'); });
      listEl.innerHTML = rows.slice(0, shown).map(function (e) {
        return '<li><span class="tl-icon">' + icon(e.icon, 14) + '</span><div><div>' + u.esc(e.text) + '</div><small class="muted" title="' + u.esc(u.fmtDateTime(e.ts)) + '">' + u.relativeTime(e.ts) + '</small></div></li>';
      }).join('') || '<li class="muted">No events.</li>';
      moreEl.innerHTML = rows.length > shown ? ui.button('Show more (' + (rows.length - shown) + ')', { size: 'sm', kind: 'ghost', action: 'more' }) : '';
    }
    ui.bindSegmented(panel, 'act', function (v) { filter = v; shown = 40; draw(); });
    moreEl.addEventListener('click', function () { shown += 40; draw(); });
    draw();
  }

  /* --------------------------------------------------------------- page */
  // The router reuses #page and ui.tabs reuses its panel, so mount into a fresh
  // child each time to avoid stacking event listeners across renders.
  function fresh(parent) {
    var d = u.createEl('div', { class: 'mount' });
    parent.appendChild(d);
    return d;
  }

  function renderProfile(ctx) {
    var el = fresh(ctx.el);
    var id = ctx.params.id;
    var activeTab = ctx.query.tab || 'overview';
    var tabCleanup = null;

    function swapTab(cleanup) {
      if (typeof tabCleanup === 'function') tabCleanup();
      tabCleanup = cleanup;
    }

    function render() {
      if (typeof tabCleanup === 'function') { tabCleanup(); tabCleanup = null; }
      var m = store.get('members', id);
      if (!m) {
        el.innerHTML = ui.emptyState({ icon: 'user', title: 'Member not found', message: 'This member may have been deleted.',
          action: '<a class="btn btn-primary" href="#/members">Back to members</a>' });
        return;
      }
      el.innerHTML = headerHTML(m) + renderAlerts(m) + '<div class="profile-tabs"></div>';
      var counts = {
        attendance: store.count('checkins', function (c) { return c.memberId === m.id; }),
        bookings: store.count('bookings', function (b) { return b.memberId === m.id; }),
        billing: store.count('invoices', function (i) { return i.memberId === m.id; }),
        pt: store.count('ptSessions', function (s) { return s.memberId === m.id; })
      };
      ui.tabs(el.querySelector('.profile-tabs'), [
        { id: 'overview', label: 'Overview', render: function (p) { swapTab(renderOverview(fresh(p), m, render)); } },
        { id: 'attendance', label: 'Attendance', count: counts.attendance, render: function (p) { swapTab(renderAttendance(fresh(p), m)); } },
        { id: 'bookings', label: 'Bookings', count: counts.bookings, render: function (p) { swapTab(renderBookings(fresh(p), m, render)); } },
        { id: 'billing', label: 'Billing', count: counts.billing, render: function (p) { swapTab(renderBilling(fresh(p), m)); } },
        { id: 'pt', label: 'PT sessions', count: counts.pt, render: function (p) { swapTab(renderPT(fresh(p), m, render)); } },
        { id: 'activity', label: 'Activity', render: function (p) { swapTab(renderActivity(fresh(p), m)); } }
      ], activeTab, function (tid) {
        activeTab = tid;
        GM.router.setQuery({ tab: tid === 'overview' ? '' : tid });
      });
    }

    function renderAlerts(m) {
      var out = [];
      var st = store.membershipState(m);
      var left = GM.members.daysLeft(m);
      if (st === 'expired') out.push(['danger', 'Membership expired on ' + u.fmtDate(m.membershipEnd) + '.', 'renew', 'Renew now']);
      else if (st === 'frozen') out.push(['info', 'Membership frozen' + (m.frozenAt ? ' since ' + u.fmtDate(m.frozenAt) : '') + '. Unfreezing extends the end date.', 'unfreeze', 'Unfreeze']);
      else if (st === 'cancelled') out.push(['neutral', 'Membership cancelled' + (m.cancelReason ? ' (' + m.cancelReason + ')' : '') + '.', 'renew', 'Reactivate']);
      else if (left !== null && left <= (store.getSettings().expiryReminderDays || 14)) out.push(['warning', 'Membership expires in ' + u.pluralize(left, 'day') + '.', 'renew', 'Renew']);
      var bal = GM.members.balance(m.id);
      if (bal > 0.005) out.push(['danger', 'Outstanding balance of ' + u.fmtMoney(bal) + '.', 'billing', 'View billing']);
      if (m.dob) {
        var b = u.toDate(m.dob), n = new Date();
        if (b.getMonth() === n.getMonth() && b.getDate() === n.getDate()) out.push(['success', 'Today is ' + m.firstName + '’s birthday!', '', '']);
      }
      return out.map(function (a) {
        return '<div class="alert alert-' + a[0] + '">' + icon(a[0] === 'success' ? 'heart' : 'alert', 16) + '<span>' + u.esc(a[1]) + '</span>' +
          (a[2] ? '<button type="button" class="btn btn-sm btn-ghost" data-action="' + a[2] + '">' + u.esc(a[3]) + '</button>' : '') + '</div>';
      }).join('');
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b || !el.contains(b)) return;
      var m = store.get('members', id);
      if (!m) return;
      switch (b.getAttribute('data-action')) {
        case 'checkin': if (GM.members.checkIn(m)) render(); break;
        case 'renew': openRenew(m, render); break;
        case 'edit': GM.members.openForm(m, render); break;
        case 'unfreeze': GM.members.setFrozen(m, false); render(); break;
        case 'billing': activeTab = 'billing'; render(); break;
        case 'more':
          e.stopPropagation();
          var st = store.membershipState(m);
          ui.dropdown(b, [
            { label: 'Membership card', icon: 'card', onClick: function () { openMembershipCard(m); } },
            { label: 'Book a class', icon: 'calendar', onClick: function () { openBookClass(m, render); } },
            st === 'frozen'
              ? { label: 'Unfreeze', icon: 'play', onClick: function () { GM.members.setFrozen(m, false); render(); } }
              : { label: 'Freeze', icon: 'snowflake', onClick: function () { GM.members.setFrozen(m, true); render(); } },
            { label: 'Export data (CSV)', icon: 'download', onClick: function () { GM.members.exportCSV([m], u.slugify(u.fullName(m)) + '.csv'); } },
            { label: 'Cancel membership', icon: 'x', onClick: function () { openCancel(m, render); } },
            { divider: true },
            { label: 'Delete member', icon: 'trash', danger: true, onClick: function () {
              ui.confirm('Delete ' + u.fullName(m) + ' and their bookings and check-ins? This cannot be undone.', { danger: true, okLabel: 'Delete' })
                .then(function (ok) { if (ok) { GM.members.deleteMembers([m.id]); GM.router.navigate('/members'); } });
            } }
          ]);
          break;
      }
    });

    render();
    return function () { if (typeof tabCleanup === 'function') tabCleanup(); };
  }

  GM.memberProfile = { openRenew: openRenew, openMembershipCard: openMembershipCard, openBookClass: openBookClass, barcodeSVG: barcodeSVG };
  GM.router.register('/members/:id', renderProfile);
})(window.GM);
