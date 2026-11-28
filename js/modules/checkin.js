/* ==========================================================================
   GymFlow - modules/checkin.js
   Front desk check-in: member lookup, access rules, live occupancy,
   today's classes and a fullscreen kiosk mode with numeric keypad.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  /* ------------------------------------------------------------ helpers */
  function outstandingBalance(memberId) {
    return u.sumBy(store.list('invoices', function (i) {
      return i.memberId === memberId && i.status !== 'void' && i.status !== 'draft' && i.status !== 'paid';
    }), function (inv) { return Math.max(0, store.invoiceTotals(inv).balance); });
  }

  function todaysCheckins() {
    var today = u.todayISO();
    return store.list('checkins', function (c) { return c.timestamp && u.isoDate(c.timestamp) === today; });
  }

  function openVisit(memberId) {
    var today = u.todayISO();
    return store.list('checkins', function (c) {
      return c.memberId === memberId && !c.checkout && c.timestamp && u.isoDate(c.timestamp) === today;
    })[0] || null;
  }

  function inGym() {
    return u.sortBy(todaysCheckins().filter(function (c) { return !c.checkout; }), 'timestamp', 'desc');
  }

  function duration(fromISO, toISO) {
    var ms = (toISO ? new Date(toISO) : new Date()) - new Date(fromISO);
    var mins = Math.max(0, Math.floor(ms / 60000));
    var h = Math.floor(mins / 60), m = mins % 60;
    return h ? h + 'h ' + u.pad(m) + 'm' : m + 'm';
  }

  function daysLeft(m) {
    if (!m.membershipEnd) return null;
    return u.diffDays(m.membershipEnd, new Date());
  }

  /* Evaluate access rules. Returns {allowed, issues:[{level, text}]}. */
  function evaluateAccess(m) {
    var issues = [];
    var state = store.membershipState(m);
    if (state === 'expired') issues.push({ level: 'block', text: 'Membership expired on ' + u.fmtDate(m.membershipEnd) + '.' });
    if (state === 'frozen') issues.push({ level: 'block', text: 'Membership is frozen.' });
    if (state === 'cancelled') issues.push({ level: 'block', text: 'Membership has been cancelled.' });
    if (!m.planId) issues.push({ level: 'warn', text: 'No membership plan assigned.' });
    var bal = outstandingBalance(m.id);
    var overdue = store.count('invoices', function (i) { return i.memberId === m.id && i.status === 'overdue'; });
    if (overdue) issues.push({ level: 'block', text: overdue + ' overdue invoice' + (overdue > 1 ? 's' : '') + ' (' + u.fmtMoney(bal) + ' outstanding).' });
    else if (bal > 0) issues.push({ level: 'warn', text: 'Outstanding balance of ' + u.fmtMoney(bal) + '.' });
    var dl = daysLeft(m);
    var s = store.getSettings();
    if (state === 'active' && dl !== null && dl >= 0 && dl <= (s.expiryReminderDays || 14)) {
      issues.push({ level: 'warn', text: 'Membership expires in ' + u.pluralize(dl, 'day') + '.' });
    }
    if (m.dob) {
      var d = u.toDate(m.dob), n = new Date();
      if (d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) issues.push({ level: 'info', text: 'It’s their birthday today! 🎂' });
    }
    if (openVisit(m.id)) issues.push({ level: 'info', text: 'Already checked in at ' + u.fmtTime(new Date(openVisit(m.id).timestamp)) + '.' });
    return { allowed: !issues.some(function (i) { return i.level === 'block'; }), issues: issues };
  }

  function doCheckin(m, method, override) {
    if (openVisit(m.id)) { ui.toast(u.fullName(m) + ' is already checked in.', 'warning'); return null; }
    var rec = store.insert('checkins', { memberId: m.id, timestamp: u.nowISO(), method: method || 'desk', checkout: null, override: !!override });
    if (override) store.log('override', 'checkins', rec.id, 'Access override for ' + u.fullName(m));
    ui.toast('Welcome, ' + m.firstName + '! Checked in.', 'success');
    return rec;
  }

  function doCheckout(visit) {
    store.update('checkins', visit.id, { checkout: u.nowISO() });
    ui.toast(store.memberName(visit.memberId) + ' checked out after ' + duration(visit.timestamp) + '.', 'info');
  }

  function searchMembers(term) {
    term = (term || '').trim();
    if (!term) return [];
    var exact = store.list('members', function (m) { return m.barcode && String(m.barcode) === term; });
    if (exact.length) return exact;
    var digits = term.replace(/\D/g, '');
    return store.list('members', function (m) {
      if (u.matchesSearch(m, term, ['firstName', 'lastName', 'email', 'barcode', function (x) { return u.fullName(x); }])) return true;
      return digits.length >= 4 && m.phone && m.phone.replace(/\D/g, '').indexOf(digits) !== -1;
    }).slice(0, 8);
  }

  function todaysClasses() {
    var dow = new Date().getDay();
    return u.sortBy(store.list('classes', function (c) { return c.active !== false && +c.dayOfWeek === dow; }), function (c) { return u.timeToMinutes(c.startTime); });
  }

  function classBookings(classId, date) {
    return store.list('bookings', function (b) { return b.classId === classId && b.date === date && b.status !== 'cancelled'; });
  }

  /* ---------------------------------------------------------- main page */
  function freshRoot(container, cls) {
    var root = document.createElement('div');
    if (cls) root.className = cls;
    container.appendChild(root);
    return root;
  }

  function renderPage(ctx) {
    var el = freshRoot(ctx.el);
    var selectedId = ctx.query.member || null;
    var timer = null;

    el.innerHTML = ui.pageHeader({
      title: 'Front desk check-in',
      subtitle: u.fmtDate(new Date(), 'long'),
      actions: ui.button('Kiosk mode', { icon: 'grid', action: 'kiosk' }) + ui.button('Walk-in guest', { icon: 'userPlus', action: 'guest' }) +
        ui.button('Attendance', { icon: 'clock', action: 'attendance' })
    }) +
      '<div class="ci-stats" id="ciStats"></div>' +
      '<div class="ci-layout">' +
      '<div class="ci-main">' +
      '<div class="card ci-search-card"><div class="ci-search">' + icon('search', 22) +
      '<input id="ciSearch" class="input ci-input" type="search" autocomplete="off" placeholder="Scan barcode or type name / phone…" autofocus>' +
      '<kbd>Enter</kbd></div><div id="ciResults" class="ci-results"></div></div>' +
      '<div id="ciMember"></div>' +
      '<div class="card"><div class="card-header"><h3 class="card-title">Recent activity</h3><span class="muted small">Last 15 events today</span></div><div class="card-body flush" id="ciFeed"></div></div>' +
      '</div>' +
      '<aside class="ci-side">' +
      '<div class="card"><div class="card-header"><h3 class="card-title">In the gym now</h3><span class="badge badge-success" id="ciNowCount">0</span></div><div class="card-body flush" id="ciNow"></div></div>' +
      '<div class="card"><div class="card-header"><h3 class="card-title">Today’s classes</h3></div><div class="card-body flush" id="ciClasses"></div></div>' +
      '<div class="card ci-help"><div class="card-body"><strong>Shortcuts</strong><ul>' +
      '<li><kbd>/</kbd> or <kbd>F2</kbd> focus search</li><li><kbd>Enter</kbd> check in selected</li>' +
      '<li><kbd>Esc</kbd> clear</li><li><kbd>F4</kbd> check out selected</li></ul></div></div>' +
      '</aside></div>';

    var input = el.querySelector('#ciSearch');
    var resultsEl = el.querySelector('#ciResults');
    var memberEl = el.querySelector('#ciMember');
    var currentResults = [];

    function renderStats() {
      var tc = todaysCheckins();
      var now = inGym().length;
      var uniq = u.uniq(tc.map(function (c) { return c.memberId; })).length;
      var done = tc.filter(function (c) { return c.checkout; });
      var avg = done.length ? u.avgBy(done, function (c) { return (new Date(c.checkout) - new Date(c.timestamp)) / 60000; }) : 0;
      var yesterday = u.isoDate(u.addDays(new Date(), -1));
      var yCount = store.count('checkins', function (c) {
        if (!c.timestamp || u.isoDate(c.timestamp) !== yesterday) return false;
        var t = new Date(c.timestamp), n = new Date();
        return t.getHours() * 60 + t.getMinutes() <= n.getHours() * 60 + n.getMinutes();
      });
      var trend = yCount ? (tc.length - yCount) / yCount * 100 : null;
      el.querySelector('#ciStats').innerHTML = '<div class="stats-grid">' +
        ui.statCard({ label: 'Check-ins today', value: u.fmtNumber(tc.length), icon: 'login', color: '#4f46e5', trend: trend, trendLabel: 'vs. same time yesterday' }) +
        ui.statCard({ label: 'In gym now', value: u.fmtNumber(now), icon: 'users', color: '#059669' }) +
        ui.statCard({ label: 'Unique members', value: u.fmtNumber(uniq), icon: 'userCheck', color: '#0891b2' }) +
        ui.statCard({ label: 'Avg. visit', value: avg ? Math.round(avg) + ' min' : '—', icon: 'clock', color: '#d97706' }) + '</div>';
      el.querySelector('#ciNowCount').textContent = now;
    }

    function renderNow() {
      var list = inGym();
      var box = el.querySelector('#ciNow');
      if (!list.length) { box.innerHTML = '<p class="muted pad">Nobody is checked in right now.</p>'; return; }
      box.innerHTML = '<ul class="ci-now-list">' + list.map(function (c) {
        var m = store.get('members', c.memberId);
        return '<li data-member="' + c.memberId + '">' + ui.personCell(m, 'In since ' + u.fmtTime(new Date(c.timestamp))) +
          '<span class="ci-timer" data-since="' + u.esc(c.timestamp) + '">' + duration(c.timestamp) + '</span>' +
          ui.iconButton('logout', { action: 'checkout', id: c.id, title: 'Check out' }) + '</li>';
      }).join('') + '</ul>' +
        (list.length > 1 ? '<div class="pad-sm"><button class="btn btn-ghost btn-sm btn-block" data-action="checkout-all">' + icon('logout', 14) + '<span>Check out everyone</span></button></div>' : '');
    }

    function tickTimers() {
      u.$$('.ci-timer', el).forEach(function (t) { t.textContent = duration(t.getAttribute('data-since')); });
    }

    function renderFeed() {
      var events = [];
      todaysCheckins().forEach(function (c) {
        events.push({ t: c.timestamp, type: 'in', c: c });
        if (c.checkout) events.push({ t: c.checkout, type: 'out', c: c });
      });
      events = u.sortBy(events, 't', 'desc').slice(0, 15);
      var box = el.querySelector('#ciFeed');
      if (!events.length) { box.innerHTML = '<p class="muted pad">No check-ins yet today.</p>'; return; }
      box.innerHTML = '<ul class="ci-feed">' + events.map(function (e) {
        var m = store.get('members', e.c.memberId);
        return '<li class="ci-feed-' + e.type + '"><span class="ci-feed-icon">' + icon(e.type === 'in' ? 'login' : 'logout', 14) + '</span>' +
          '<a href="#/members/' + e.c.memberId + '">' + u.esc(u.fullName(m)) + '</a> ' +
          '<span class="muted">' + (e.type === 'in' ? 'checked in' : 'checked out') + (e.type === 'in' && e.c.method ? ' via ' + u.esc(e.c.method) : '') +
          (e.c.override && e.type === 'in' ? ' ' + ui.badge('override', 'warning') : '') + '</span>' +
          '<time>' + u.fmtTime(new Date(e.t)) + '</time></li>';
      }).join('') + '</ul>';
    }

    function renderClasses() {
      var today = u.todayISO();
      var nowMin = new Date().getHours() * 60 + new Date().getMinutes();
      var list = todaysClasses();
      var box = el.querySelector('#ciClasses');
      if (!list.length) { box.innerHTML = '<p class="muted pad">No classes scheduled today.</p>'; return; }
      box.innerHTML = '<ul class="ci-class-list">' + list.map(function (c) {
        var start = u.timeToMinutes(c.startTime), end = start + (+c.durationMin || 60);
        var booked = classBookings(c.id, today).filter(function (b) { return b.status !== 'waitlist'; }).length;
        var state = nowMin >= end ? 'done' : nowMin >= start ? 'live' : 'upcoming';
        return '<li class="ci-class ci-class-' + state + '" style="--cls:' + (c.color || u.colorFor(c.category)) + '">' +
          '<div class="ci-class-time">' + u.fmtTime(c.startTime) + '</div>' +
          '<div class="ci-class-info"><strong>' + u.esc(c.name) + '</strong><small>' + u.esc(c.room || '') + ' · ' + u.esc(store.trainerName(c.trainerId)) + '</small>' +
          ui.progress(booked, c.capacity || 1) + '<small>' + booked + ' / ' + (c.capacity || 0) + ' booked' + (state === 'live' ? ' · <b class="text-success">in progress</b>' : '') + '</small></div>' +
          (state !== 'done' ? ui.iconButton('userPlus', { action: 'book', id: c.id, title: 'Book member' }) : '') + '</li>';
      }).join('') + '</ul>';
    }

    function renderResults(list) {
      currentResults = list;
      if (!input.value.trim()) { resultsEl.innerHTML = ''; return; }
      if (!list.length) { resultsEl.innerHTML = '<p class="muted pad-sm">No member matches “' + u.esc(input.value) + '”.</p>'; return; }
      if (list.length === 1 && list[0].id === selectedId) { resultsEl.innerHTML = ''; return; }
      resultsEl.innerHTML = list.map(function (m, i) {
        return '<button type="button" class="ci-result' + (i === 0 ? ' active' : '') + '" data-id="' + m.id + '">' +
          ui.personCell(m, m.phone || m.email) + ui.statusBadge(store.membershipState(m)) + '</button>';
      }).join('');
    }

    function selectMember(id) {
      selectedId = id;
      GM.router.setQuery({ member: id || '' });
      renderMember();
      resultsEl.innerHTML = '';
    }

    function renderMember() {
      if (!selectedId) {
        memberEl.innerHTML = '<div class="card ci-placeholder">' + ui.emptyState({ icon: 'barcode', title: 'Ready for the next member', message: 'Scan a membership card or search by name or phone number.' }) + '</div>';
        return;
      }
      var m = store.get('members', selectedId);
      if (!m) { selectedId = null; renderMember(); return; }
      var access = evaluateAccess(m);
      var visit = openVisit(m.id);
      var plan = store.get('plans', m.planId);
      var dl = daysLeft(m);
      var visits30 = store.count('checkins', function (c) { return c.memberId === m.id && u.diffDays(new Date(), c.timestamp) <= 30; });
      var last = u.sortBy(store.list('checkins', function (c) { return c.memberId === m.id && (!visit || c.id !== visit.id); }), 'timestamp', 'desc')[0];
      var bookingsToday = store.list('bookings', function (b) { return b.memberId === m.id && b.date === u.todayISO() && b.status !== 'cancelled'; });
      var stateClass = visit ? 'is-in' : access.allowed ? 'is-ok' : 'is-blocked';
      var dlPct = plan && plan.durationDays && dl !== null ? u.clamp(dl / plan.durationDays * 100, 0, 100) : 0;

      memberEl.innerHTML = '<div class="card ci-member ' + stateClass + '">' +
        '<div class="ci-member-head">' + ui.avatar(m, 72) +
        '<div class="ci-member-id"><h2>' + u.esc(u.fullName(m)) + '</h2>' +
        '<div class="ci-member-meta">' + ui.statusBadge(store.membershipState(m)) + ' <span>' + u.esc(plan ? plan.name : 'No plan') + '</span>' +
        (m.barcode ? ' <span class="muted">#' + u.esc(m.barcode) + '</span>' : '') + '</div>' +
        '<div class="ci-member-contact muted">' + u.esc(m.phone || '') + (m.email ? ' · ' + u.esc(m.email) : '') + '</div></div>' +
        '<div class="ci-member-ring">' + (dl !== null ? GM.charts.ring(dlPct, { size: 72, color: dl < 0 ? '#dc2626' : dl <= 14 ? '#d97706' : '#059669' }) +
          '<small>' + (dl < 0 ? 'Expired ' + Math.abs(dl) + 'd ago' : dl + ' days left') + '</small>' : '') + '</div></div>' +
        (access.issues.length ? '<ul class="ci-alerts">' + access.issues.map(function (i) {
          return '<li class="ci-alert ci-alert-' + i.level + '">' + icon(i.level === 'info' ? 'info' : 'alert', 16) + '<span>' + u.esc(i.text) + '</span></li>';
        }).join('') + '</ul>' : '<div class="ci-alerts"><div class="ci-alert ci-alert-ok">' + icon('checkCircle', 16) + '<span>All clear — access granted.</span></div></div>') +
        '<div class="ci-member-facts">' +
        '<div><small>Visits (30d)</small><strong>' + visits30 + '</strong></div>' +
        '<div><small>Last visit</small><strong>' + (last ? u.relativeTime(last.timestamp) : 'Never') + '</strong></div>' +
        '<div><small>Member since</small><strong>' + u.fmtDate(m.joinDate, 'monthShort') + '</strong></div>' +
        '<div><small>Balance</small><strong class="' + (outstandingBalance(m.id) > 0 ? 'text-danger' : '') + '">' + u.fmtMoney(outstandingBalance(m.id)) + '</strong></div>' +
        '</div>' +
        (bookingsToday.length ? '<div class="ci-today-bookings"><small>Booked today:</small> ' + bookingsToday.map(function (b) {
          var c = store.get('classes', b.classId);
          return '<span class="chip">' + u.esc(c ? c.name + ' ' + u.fmtTime(c.startTime) : 'Class') + '</span>';
        }).join(' ') + '</div>' : '') +
        (m.notes ? '<div class="ci-notes">' + icon('clipboard', 14) + ' ' + u.esc(u.truncate(m.notes, 180)) + '</div>' : '') +
        '<div class="ci-member-actions">' +
        (visit
          ? ui.button('Check out', { kind: 'secondary', icon: 'logout', action: 'checkout-selected', size: 'lg' })
          : access.allowed
            ? ui.button('Check in', { kind: 'primary', icon: 'login', action: 'checkin', size: 'lg' })
            : ui.button('Override & check in', { kind: 'danger', icon: 'key', action: 'override', size: 'lg' })) +
        ui.button('Profile', { icon: 'user', action: 'profile' }) +
        (store.membershipState(m) === 'expired' ? ui.button('Renew', { icon: 'refresh', action: 'renew' }) : '') +
        (outstandingBalance(m.id) > 0 ? ui.button('Take payment', { icon: 'card', action: 'pay' }) : '') +
        ui.button('Clear', { kind: 'ghost', icon: 'x', action: 'clear' }) +
        '</div></div>';
    }

    function refreshAll() {
      renderStats(); renderNow(); renderFeed(); renderClasses(); renderMember();
    }

    /* ------------------------------------------------------ actions */
    function checkinSelected(override) {
      var m = store.get('members', selectedId);
      if (!m) return;
      var acc = evaluateAccess(m);
      if (!acc.allowed && !override) { ui.toast('Access blocked. Use override if authorised.', 'danger'); return; }
      if (override) {
        ui.prompt('Reason for override (required for audit log)', '', { title: 'Access override', okLabel: 'Check in' }).then(function (reason) {
          if (!reason) return;
          var rec = doCheckin(m, 'desk', true);
          if (rec) { store.update('checkins', rec.id, { overrideReason: reason }, { silent: true }); afterCheckin(); }
        });
        return;
      }
      if (doCheckin(m, 'desk', false)) afterCheckin();
    }

    function afterCheckin() {
      refreshAll();
      input.value = '';
      input.focus();
    }

    function payBalance(m) {
      var open = store.list('invoices', function (i) { return i.memberId === m.id && ['sent', 'overdue'].indexOf(i.status) !== -1; });
      if (!open.length) { ui.toast('No open invoices.', 'info'); return; }
      var fields = [
        { name: 'invoiceId', label: 'Invoice', type: 'select', required: true, options: open.map(function (i) { return { value: i.id, label: i.number + ' — ' + u.fmtMoney(store.invoiceTotals(i).balance) }; }) },
        { name: 'method', label: 'Method', type: 'select', required: true, options: ['card', 'cash', 'bank', 'online'], default: 'card' }
      ];
      ui.formModal({
        title: 'Take payment — ' + u.fullName(m), fields: fields, values: { invoiceId: open[0].id }, submitLabel: 'Record payment',
        onSubmit: function (v) {
          var inv = store.get('invoices', v.invoiceId);
          var bal = store.invoiceTotals(inv).balance;
          store.insert('payments', { memberId: m.id, invoiceId: inv.id, amount: u.round(bal, 2), method: v.method, date: u.todayISO(), status: 'paid', description: 'Front desk payment ' + inv.number });
          store.update('invoices', inv.id, { status: 'paid' });
          ui.toast('Payment of ' + u.fmtMoney(bal) + ' recorded.', 'success');
          refreshAll();
        }
      });
    }

    function renew(m) {
      var plans = store.list('plans', function (p) { return p.active !== false; });
      if (!plans.length) { ui.toast('Create a membership plan first.', 'warning'); return; }
      ui.formModal({
        title: 'Renew membership', submitLabel: 'Renew & invoice',
        fields: [
          { name: 'planId', label: 'Plan', type: 'select', required: true, options: ui.planOptions() },
          { name: 'start', label: 'Start date', type: 'date', required: true },
          { name: 'paid', label: 'Paid now', type: 'checkbox', default: true },
          { name: 'method', label: 'Payment method', type: 'select', options: ['card', 'cash', 'bank', 'online'], default: 'card' }
        ],
        values: { planId: m.planId || plans[0].id, start: u.todayISO(), paid: true },
        onSubmit: function (v) {
          var p = store.get('plans', v.planId);
          var end = u.isoDate(u.addDays(v.start, (+p.durationDays || 30) - 1));
          store.update('members', m.id, { planId: p.id, status: 'active', membershipStart: v.start, membershipEnd: end });
          var s = store.getSettings();
          var inv = store.insert('invoices', {
            number: store.nextInvoiceNumber(), memberId: m.id, items: [{ description: p.name + ' membership (' + u.fmtDate(v.start) + ' – ' + u.fmtDate(end) + ')', qty: 1, unitPrice: p.price }],
            issueDate: u.todayISO(), dueDate: u.isoDate(u.addDays(new Date(), 7)), status: v.paid ? 'paid' : 'sent', taxRate: s.taxRate || 0, notes: 'Renewed at front desk'
          });
          if (v.paid) {
            store.insert('payments', { memberId: m.id, invoiceId: inv.id, amount: u.round(store.invoiceTotals(inv).total, 2), method: v.method, date: u.todayISO(), status: 'paid', description: 'Renewal ' + inv.number });
          }
          ui.toast('Membership renewed until ' + u.fmtDate(end) + '.', 'success');
          refreshAll();
        }
      });
    }

    function quickBook(classId) {
      var c = store.get('classes', classId);
      if (!c) return;
      var today = u.todayISO();
      var preset = selectedId ? store.get('members', selectedId) : null;
      function book(m) {
        if (classBookings(c.id, today).some(function (b) { return b.memberId === m.id; })) { ui.toast(u.fullName(m) + ' is already booked.', 'warning'); return; }
        var booked = classBookings(c.id, today).filter(function (b) { return b.status !== 'waitlist'; }).length;
        var full = booked >= (+c.capacity || 0);
        store.insert('bookings', { classId: c.id, memberId: m.id, date: today, status: full ? 'waitlist' : 'booked' });
        ui.toast(full ? 'Class full — added to waitlist.' : u.fullName(m) + ' booked into ' + c.name + '.', full ? 'warning' : 'success');
        refreshAll();
      }
      if (preset) {
        ui.confirm('Book ' + u.fullName(preset) + ' into ' + c.name + ' at ' + u.fmtTime(c.startTime) + '?', { okLabel: 'Book' }).then(function (ok) {
          if (ok) book(preset);
        });
      } else {
        ui.memberPicker({ title: 'Book into ' + c.name, filter: function (m) { return store.membershipState(m) === 'active'; }, onPick: book });
      }
    }

    function walkInGuest() {
      ui.formModal({
        title: 'Walk-in guest', submitLabel: 'Create lead & day pass',
        fields: [
          { name: 'firstName', label: 'First name', required: true, col: 'half' },
          { name: 'lastName', label: 'Last name', required: true, col: 'half' },
          { name: 'phone', label: 'Phone', type: 'tel', col: 'half' },
          { name: 'email', label: 'Email', type: 'email', col: 'half' },
          { name: 'interest', label: 'Interested in', type: 'select', options: store.getSettings().classCategories.concat(['General gym']) },
          { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }
        ],
        onSubmit: function (v) {
          store.insert('leads', {
            firstName: v.firstName, lastName: v.lastName, phone: v.phone, email: v.email, source: 'Walk-in', status: 'trial',
            interest: v.interest, followUp: u.isoDate(u.addDays(new Date(), 2)), notes: v.notes || 'Day pass at front desk', value: 0
          });
          ui.toast('Guest registered as a trial lead.', 'success');
        }
      });
    }

    /* ------------------------------------------------------- events */
    input.addEventListener('input', u.debounce(function () { renderResults(searchMembers(input.value)); }, 80));
    input.addEventListener('keydown', function (e) {
      var items = u.$$('.ci-result', resultsEl);
      var idx = items.findIndex ? items.findIndex(function (x) { return x.classList.contains('active'); }) : -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!items.length) return;
        idx = (idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach(function (it, i) { it.classList.toggle('active', i === idx); });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var list = searchMembers(input.value);
        if (items.length && idx >= 0) { selectMember(items[idx].getAttribute('data-id')); return; }
        if (list.length === 1) {
          var wasSelected = selectedId === list[0].id;
          selectMember(list[0].id);
          var m = list[0];
          // Barcode scans check in immediately when access is clean.
          if (m.barcode && String(m.barcode) === input.value.trim() && evaluateAccess(m).allowed && !openVisit(m.id)) checkinSelected(false);
          else if (wasSelected && !openVisit(m.id)) checkinSelected(false);
        } else if (!input.value.trim() && selectedId && !openVisit(selectedId)) {
          checkinSelected(false);
        }
      } else if (e.key === 'Escape') {
        input.value = ''; renderResults([]); selectMember(null);
      }
    });
    resultsEl.addEventListener('click', function (e) {
      var b = e.target.closest('.ci-result');
      if (b) { selectMember(b.getAttribute('data-id')); input.value = ''; input.focus(); }
    });

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      var m = selectedId ? store.get('members', selectedId) : null;
      switch (a) {
        case 'kiosk': GM.router.navigate('/checkin/kiosk'); break;
        case 'attendance': GM.router.navigate('/attendance'); break;
        case 'guest': walkInGuest(); break;
        case 'checkin': checkinSelected(false); break;
        case 'override': checkinSelected(true); break;
        case 'checkout-selected': if (m && openVisit(m.id)) { doCheckout(openVisit(m.id)); refreshAll(); } break;
        case 'checkout': var v = store.get('checkins', b.getAttribute('data-id')); if (v) { doCheckout(v); refreshAll(); } break;
        case 'checkout-all':
          ui.confirm('Check out all ' + inGym().length + ' members currently in the gym?', { okLabel: 'Check out all' }).then(function (ok) {
            if (!ok) return;
            inGym().forEach(function (c) { store.update('checkins', c.id, { checkout: u.nowISO() }, { silent: true }); });
            ui.toast('Everyone checked out.', 'info');
            refreshAll();
          });
          break;
        case 'profile': if (m) GM.router.navigate('/members/' + m.id); break;
        case 'renew': if (m) renew(m); break;
        case 'pay': if (m) payBalance(m); break;
        case 'clear': selectMember(null); input.focus(); break;
        case 'book': quickBook(b.getAttribute('data-id')); break;
      }
    });
    el.querySelector('#ciNow').addEventListener('click', function (e) {
      if (e.target.closest('[data-action]')) return;
      var li = e.target.closest('li[data-member]');
      if (li) selectMember(li.getAttribute('data-member'));
    });

    function onKey(e) {
      if (e.key === 'F2') { e.preventDefault(); input.focus(); input.select(); }
      if (e.key === 'F4' && selectedId) {
        e.preventDefault();
        var v = openVisit(selectedId);
        if (v) { doCheckout(v); refreshAll(); }
      }
    }
    document.addEventListener('keydown', onKey);

    var unsub = store.subscribe(function (evt) {
      if (evt.collection === 'checkins' || evt.collection === 'bookings' || evt.type === 'reset') {
        renderStats(); renderNow(); renderFeed(); renderClasses();
      }
    });

    refreshAll();
    timer = setInterval(function () { tickTimers(); }, 30000);
    var minuteTimer = setInterval(function () { renderClasses(); renderStats(); }, 60000);

    return function cleanup() {
      clearInterval(timer);
      clearInterval(minuteTimer);
      document.removeEventListener('keydown', onKey);
      unsub();
    };
  }

  /* ------------------------------------------------------- kiosk mode */
  function renderKiosk(ctx) {
    var el = freshRoot(ctx.el);
    var s = store.getSettings();
    var code = '';
    var resetTimer = null;
    document.body.classList.add('kiosk-mode');

    el.innerHTML = '<div class="kiosk">' +
      '<div class="kiosk-head"><div class="brand-mark">' + icon('dumbbell', 28) + '</div><div><h1>' + u.esc(s.gymName) + '</h1><p>' + u.esc(s.tagline || '') + '</p></div>' +
      '<div class="kiosk-clock" id="kClock"></div></div>' +
      '<div class="kiosk-body">' +
      '<div class="kiosk-panel" id="kPanel"></div>' +
      '<div class="kiosk-pad">' +
      '<div class="kiosk-display" id="kDisplay" aria-live="polite"></div>' +
      '<div class="kiosk-keys">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'].map(function (k) {
        var label = k === 'clear' ? 'C' : k === 'back' ? '⌫' : k;
        return '<button type="button" class="kiosk-key' + (k.length > 1 ? ' kiosk-key-fn' : '') + '" data-key="' + k + '">' + label + '</button>';
      }).join('') + '</div>' +
      '<button type="button" class="btn btn-primary btn-lg btn-block kiosk-go" data-key="go">' + icon('login', 20) + '<span>Check in</span></button>' +
      '</div></div>' +
      '<div class="kiosk-foot"><span>Enter your member number or scan your card</span>' +
      '<button class="btn btn-ghost btn-sm" data-action="exit">' + icon('x', 14) + '<span>Exit kiosk</span></button></div></div>';

    var display = el.querySelector('#kDisplay');
    var panel = el.querySelector('#kPanel');

    function idle() {
      panel.className = 'kiosk-panel';
      panel.innerHTML = '<div class="kiosk-idle">' + icon('barcode', 64) + '<h2>Welcome!</h2><p>Scan your membership card or type your member number.</p>' +
        '<p class="muted">' + u.pluralize(inGym().length, 'member') + ' training right now</p></div>';
    }

    function updateDisplay() {
      display.textContent = code || '• • • •';
      display.classList.toggle('empty', !code);
    }

    function show(kind, title, msg, m) {
      panel.className = 'kiosk-panel kiosk-' + kind;
      panel.innerHTML = '<div class="kiosk-result">' + (m ? ui.avatar(m, 96) : icon(kind === 'ok' ? 'checkCircle' : 'alert', 64)) +
        '<h2>' + u.esc(title) + '</h2><p>' + u.esc(msg) + '</p></div>';
      clearTimeout(resetTimer);
      resetTimer = setTimeout(idle, 5000);
    }

    function submit() {
      var value = code.trim();
      code = ''; updateDisplay();
      if (!value) return;
      var m = store.list('members', function (x) { return String(x.barcode) === value; })[0];
      if (!m) { show('error', 'Not recognised', 'We could not find member number ' + value + '. Please see the front desk.'); return; }
      var visit = openVisit(m.id);
      if (visit) {
        store.update('checkins', visit.id, { checkout: u.nowISO() });
        show('info', 'See you soon, ' + m.firstName + '!', 'Checked out after ' + duration(visit.timestamp) + '.', m);
        return;
      }
      var acc = evaluateAccess(m);
      if (!acc.allowed) {
        var block = acc.issues.filter(function (i) { return i.level === 'block'; })[0];
        show('error', 'Please visit the front desk', block ? block.text : 'Access not permitted.', m);
        store.notify('Kiosk access denied', u.fullName(m) + ': ' + (block ? block.text : 'blocked'), 'warning', '/members/' + m.id);
        return;
      }
      store.insert('checkins', { memberId: m.id, timestamp: u.nowISO(), method: 'kiosk', checkout: null });
      var dl = daysLeft(m);
      var warn = acc.issues.filter(function (i) { return i.level === 'warn'; })[0];
      show('ok', 'Welcome, ' + m.firstName + '!', warn ? warn.text : (dl !== null ? dl + ' days left on your membership. Have a great workout!' : 'Have a great workout!'), m);
    }

    function press(k) {
      if (k === 'go') return submit();
      if (k === 'clear') code = '';
      else if (k === 'back') code = code.slice(0, -1);
      else if (code.length < 16) code += k;
      updateDisplay();
    }

    el.addEventListener('click', function (e) {
      var k = e.target.closest('[data-key]');
      if (k) { press(k.getAttribute('data-key')); return; }
      if (e.target.closest('[data-action="exit"]')) GM.router.navigate('/checkin');
    });

    function onKey(e) {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') { e.preventDefault(); press('back'); }
      else if (e.key === 'Enter') { e.preventDefault(); press('go'); }
      else if (e.key === 'Escape') press('clear');
    }
    document.addEventListener('keydown', onKey);

    function tick() {
      var n = new Date();
      el.querySelector('#kClock').innerHTML = '<strong>' + u.fmtTime(n) + '</strong><small>' + u.fmtDate(n, 'long') + '</small>';
    }
    tick();
    var clock = setInterval(tick, 15000);
    idle();
    updateDisplay();

    return function () {
      clearInterval(clock);
      clearTimeout(resetTimer);
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('kiosk-mode');
    };
  }

  GM.router.register('/checkin', renderPage);
  GM.router.register('/checkin/kiosk', renderKiosk);
  GM.nav.add({ path: '/checkin', label: 'Check-in', icon: 'login', section: 'Front Desk', order: 10, badge: function () { var n = inGym().length; return n || ''; } });

  GM.checkin = { evaluateAccess: evaluateAccess, outstandingBalance: outstandingBalance, openVisit: openVisit, inGym: inGym, checkIn: doCheckin, checkOut: doCheckout };
})(window.GM);
