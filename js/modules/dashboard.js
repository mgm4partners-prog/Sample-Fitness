/* ==========================================================================
   GymFlow - modules/dashboard.js
   Home dashboard: KPIs, revenue trend, today's activity, alerts and feed.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, charts = GM.charts, icon = GM.icons.get;

  GM.nav.add({ path: '/dashboard', label: 'Dashboard', icon: 'dashboard', section: 'Overview', order: 10 });

  /* ------------------------------------------------------------ metrics */
  function paidPayments(from, to) {
    return store.list('payments', function (p) {
      return p.status === 'paid' && p.date && u.isBetween(p.date, from, to);
    });
  }

  function salesBetween(from, to) {
    return store.list('sales', function (s) { return s.date && u.isBetween(s.date, from, to); });
  }

  function revenueBetween(from, to) {
    return u.sumBy(paidPayments(from, to), 'amount') + u.sumBy(salesBetween(from, to), 'total');
  }

  function pctChange(cur, prev) {
    if (!prev) return cur ? 100 : 0;
    return (cur - prev) / Math.abs(prev) * 100;
  }

  function activeMembersAt(date) {
    var iso = u.isoDate(date);
    return store.count('members', function (m) {
      if (m.status === 'cancelled') return false;
      var start = m.membershipStart || m.joinDate;
      if (start && start > iso) return false;
      if (m.membershipEnd && m.membershipEnd < iso) return false;
      return true;
    });
  }

  function checkinsOn(date) {
    var iso = u.isoDate(date);
    return store.list('checkins', function (c) { return c.timestamp && u.isoDate(new Date(c.timestamp)) === iso; });
  }

  function newMembersBetween(from, to) {
    return store.count('members', function (m) { return m.joinDate && u.isBetween(m.joinDate, from, to); });
  }

  /* Retention: share of members active at start of the 30-day window who are still active now. */
  function retentionRate(endDate) {
    var end = u.endOfDay(endDate);
    var start = u.addDays(end, -30);
    var startIso = u.isoDate(start), endIso = u.isoDate(end);
    var base = store.list('members', function (m) {
      var s = m.membershipStart || m.joinDate;
      return s && s <= startIso && (!m.membershipEnd || m.membershipEnd >= startIso);
    });
    if (!base.length) return 0;
    var kept = base.filter(function (m) {
      return m.status !== 'cancelled' && (!m.membershipEnd || m.membershipEnd >= endIso);
    });
    return kept.length / base.length * 100;
  }

  function computeKpis() {
    var now = new Date();
    var monthStart = u.startOfMonth(now);
    var dayOfMonth = now.getDate();
    var prevMonthStart = u.addMonths(monthStart, -1);
    var prevSameDay = u.endOfDay(u.addDays(prevMonthStart, dayOfMonth - 1));
    var revMtd = revenueBetween(monthStart, u.endOfDay(now));
    var revPrev = revenueBetween(prevMonthStart, prevSameDay);

    var active = activeMembersAt(now);
    var activePrev = activeMembersAt(u.addDays(now, -30));

    var todayCount = checkinsOn(now).length;
    var lastWeekCount = checkinsOn(u.addDays(now, -7)).length;

    var newCur = newMembersBetween(u.addDays(now, -29), u.endOfDay(now));
    var newPrev = newMembersBetween(u.addDays(now, -59), u.endOfDay(u.addDays(now, -30)));

    var ret = retentionRate(now);
    var retPrev = retentionRate(u.addDays(now, -30));

    return [
      { label: 'Active members', value: u.fmtNumber(active), icon: 'users', color: '#4f46e5', trend: pctChange(active, activePrev), trendLabel: 'vs 30d ago', href: '#/members' },
      { label: 'Check-ins today', value: u.fmtNumber(todayCount), icon: 'login', color: '#0891b2', trend: pctChange(todayCount, lastWeekCount), trendLabel: 'vs last week', href: '#/attendance' },
      { label: 'Revenue MTD', value: u.fmtMoney(revMtd, { decimals: 0 }), icon: 'dollar', color: '#059669', trend: pctChange(revMtd, revPrev), trendLabel: 'vs last month', href: '#/payments' },
      { label: 'New members (30d)', value: u.fmtNumber(newCur), icon: 'userPlus', color: '#d97706', trend: pctChange(newCur, newPrev), trendLabel: 'vs prior 30d', href: '#/members' },
      { label: 'Retention (30d)', value: u.fmtPercent(ret, 1), icon: 'heart', color: '#db2777', trend: ret - retPrev, trendLabel: 'pts change', href: '#/reports?r=membership' }
    ];
  }

  /* ------------------------------------------------------------ series */
  function revenueByMonth(n) {
    var months = u.lastNMonths(n);
    var memb = {}, retail = {};
    months.forEach(function (k) { memb[k] = 0; retail[k] = 0; });
    store.all('payments').forEach(function (p) {
      if (p.status !== 'paid' || !p.date) return;
      var k = u.monthKey(p.date);
      if (k in memb) memb[k] += Number(p.amount) || 0;
    });
    store.all('sales').forEach(function (s) {
      if (!s.date) return;
      var k = u.monthKey(s.date);
      if (k in retail) retail[k] += Number(s.total) || 0;
    });
    return {
      labels: months.map(function (k) { var p = k.split('-'); return u.MONTH_SHORT[+p[1] - 1]; }),
      series: [
        { name: 'Memberships & services', values: months.map(function (k) { return u.round(memb[k], 2); }), color: '#4f46e5' },
        { name: 'Retail', values: months.map(function (k) { return u.round(retail[k], 2); }), color: '#059669' }
      ]
    };
  }

  function checkinsByHour() {
    var s = store.getSettings();
    var open = Math.floor(u.timeToMinutes(s.openTime || '05:00') / 60);
    var close = Math.ceil(u.timeToMinutes(s.closeTime || '23:00') / 60);
    if (close <= open) close = 24;
    var hours = u.range(close - open, open);
    var today = checkinsOn(new Date());
    var lastWeek = checkinsOn(u.addDays(new Date(), -7));
    function bucket(list) {
      var counts = hours.map(function () { return 0; });
      list.forEach(function (c) {
        var h = new Date(c.timestamp).getHours();
        var idx = h - open;
        if (idx >= 0 && idx < counts.length) counts[idx]++;
      });
      return counts;
    }
    return {
      labels: hours.map(function (h) { return (h % 12 || 12) + (h < 12 ? 'a' : 'p'); }),
      series: [
        { name: 'Today', values: bucket(today), color: '#0891b2' },
        { name: 'Same day last week', values: bucket(lastWeek), color: '#cbd5e1' }
      ]
    };
  }

  function statusBreakdown() {
    var counts = { active: 0, frozen: 0, expired: 0, cancelled: 0 };
    store.all('members').forEach(function (m) {
      var st = store.membershipState(m);
      counts[st] = (counts[st] || 0) + 1;
    });
    var colors = { active: '#059669', frozen: '#0891b2', expired: '#dc2626', cancelled: '#94a3b8' };
    return Object.keys(counts).map(function (k) { return { label: u.titleCase(k), value: counts[k], color: colors[k] || '#7c3aed' }; });
  }

  function todaysClasses() {
    var today = new Date();
    var iso = u.todayISO();
    var dow = today.getDay();
    var nowMin = today.getHours() * 60 + today.getMinutes();
    return u.sortBy(store.list('classes', function (c) { return c.active !== false && +c.dayOfWeek === dow; }), function (c) { return u.timeToMinutes(c.startTime); })
      .map(function (c) {
        var booked = store.count('bookings', function (b) {
          return b.classId === c.id && b.date === iso && (b.status === 'booked' || b.status === 'attended');
        });
        var start = u.timeToMinutes(c.startTime);
        var end = start + (Number(c.durationMin) || 60);
        var state = nowMin >= end ? 'done' : nowMin >= start ? 'live' : 'upcoming';
        return { cls: c, booked: booked, state: state };
      });
  }

  function expiringMembers(days) {
    var today = u.todayISO();
    return u.sortBy(store.list('members', function (m) {
      if (m.status !== 'active' || !m.membershipEnd) return false;
      var d = u.diffDays(m.membershipEnd, today);
      return d >= 0 && d <= days;
    }), 'membershipEnd');
  }

  function overdueInvoices() {
    var today = u.todayISO();
    return u.sortBy(store.list('invoices', function (i) {
      return i.status === 'overdue' || (i.status === 'sent' && i.dueDate && i.dueDate < today);
    }), 'dueDate');
  }

  /* ----------------------------------------------------------- render */
  function greeting() {
    var h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }

  var ACTIVITY_ICONS = {
    members: 'user', plans: 'layers', trainers: 'award', classes: 'activity', bookings: 'calendar', checkins: 'login',
    invoices: 'file', payments: 'card', products: 'box', sales: 'cart', equipment: 'tool', maintenance: 'tool',
    staff: 'briefcase', shifts: 'clock', leads: 'target', ptSessions: 'target', tasks: 'clipboard'
  };

  function activityTitle(a) {
    var name = '';
    var rec = a.entityId && store.COLLECTIONS.indexOf(a.entity) !== -1 ? store.get(a.entity, a.entityId) : null;
    if (rec) {
      if (a.entity === 'members' || a.entity === 'trainers' || a.entity === 'staff' || a.entity === 'leads') name = u.fullName(rec);
      else if (a.entity === 'checkins' || a.entity === 'bookings' || a.entity === 'payments' || a.entity === 'ptSessions') name = store.memberName(rec.memberId);
      else if (a.entity === 'invoices') name = rec.number;
      else if (rec.name) name = rec.name;
      else if (rec.title) name = rec.title;
    }
    return u.capitalize(a.action) + ' ' + (a.label || a.entity) + (name ? ' · ' + name : '');
  }

  function renderActivity() {
    var items = u.sortBy(store.all('activity'), 'createdAt', 'desc').slice(0, 12);
    if (!items.length) return '<p class="muted pad">No recent activity.</p>';
    return '<ul class="feed">' + items.map(function (a) {
      return '<li class="feed-item"><span class="feed-icon feed-' + u.esc(a.action) + '">' + icon(ACTIVITY_ICONS[a.entity] || 'circle', 14) + '</span>' +
        '<span class="feed-text">' + u.esc(activityTitle(a)) + '</span><time class="feed-time">' + u.relativeTime(a.createdAt) + '</time></li>';
    }).join('') + '</ul>';
  }

  function renderClasses() {
    var list = todaysClasses();
    if (!list.length) return '<p class="muted pad">No classes scheduled today.</p>';
    return '<ul class="class-list">' + list.map(function (x) {
      var c = x.cls;
      var cap = Number(c.capacity) || 0;
      return '<li class="class-row state-' + x.state + '"><a href="#/classes/' + c.id + '">' +
        '<span class="class-time">' + u.fmtTime(c.startTime) + '</span>' +
        '<span class="class-swatch" style="background:' + u.esc(c.color || u.colorFor(c.category)) + '"></span>' +
        '<span class="class-info"><b>' + u.esc(c.name) + '</b><small>' + u.esc(store.trainerName(c.trainerId)) + ' · ' + u.esc(c.room || '') + '</small></span>' +
        '<span class="class-fill">' + ui.progress(x.booked, cap) + '<small>' + x.booked + '/' + cap + '</small></span>' +
        (x.state === 'live' ? ui.badge('Live', 'success') : x.state === 'done' ? ui.badge('Done', 'neutral') : '') +
        '</a></li>';
    }).join('') + '</ul>';
  }

  function renderExpiring() {
    var list = expiringMembers(store.getSettings().expiryReminderDays || 14).slice(0, 8);
    if (!list.length) return '<p class="muted pad">No memberships expiring soon.</p>';
    var today = u.todayISO();
    return '<ul class="mini-list">' + list.map(function (m) {
      var d = u.diffDays(m.membershipEnd, today);
      return '<li>' + ui.personCell(m, store.planName(m.planId), '#/members/' + m.id) +
        '<span class="mini-meta ' + (d <= 3 ? 'text-danger' : 'text-warning') + '">' + (d === 0 ? 'Today' : 'in ' + u.pluralize(d, 'day')) + '</span></li>';
    }).join('') + '</ul>';
  }

  function renderOverdue() {
    var list = overdueInvoices().slice(0, 8);
    if (!list.length) return '<p class="muted pad">No overdue invoices. Nice!</p>';
    var today = u.todayISO();
    return '<ul class="mini-list">' + list.map(function (inv) {
      var t = store.invoiceTotals(inv);
      var late = u.diffDays(today, inv.dueDate);
      return '<li><a class="mini-link" href="#/invoices/' + inv.id + '"><b>' + u.esc(inv.number) + '</b><small>' +
        u.esc(store.memberName(inv.memberId)) + ' · ' + u.pluralize(late, 'day') + ' late</small></a>' +
        '<span class="mini-meta text-danger">' + u.fmtMoney(t.balance) + '</span></li>';
    }).join('') + '</ul>';
  }

  function renderTasks() {
    var today = u.todayISO();
    var list = u.sortBy(store.list('tasks', function (t) { return !t.done; }), function (t) { return t.dueDate || '9999'; }).slice(0, 6);
    if (!list.length) return '<p class="muted pad">No open tasks.</p>';
    return '<ul class="task-mini">' + list.map(function (t) {
      var overdue = t.dueDate && t.dueDate < today;
      return '<li><label class="checkbox"><input type="checkbox" data-task="' + t.id + '"><span>' + u.esc(t.title) + '</span></label>' +
        '<span class="mini-meta' + (overdue ? ' text-danger' : '') + '">' + (t.dueDate ? u.fmtDate(t.dueDate, 'short') : '') + '</span></li>';
    }).join('') + '</ul>';
  }

  var QUICK_ACTIONS = [
    { label: 'Check in member', icon: 'login', href: '#/checkin' },
    { label: 'Add member', icon: 'userPlus', href: '#/members/new' },
    { label: 'New sale', icon: 'cart', href: '#/pos' },
    { label: 'Create invoice', icon: 'file', href: '#/invoices?new=1' },
    { label: 'Book PT session', icon: 'target', href: '#/pt' },
    { label: 'View schedule', icon: 'calendar', href: '#/schedule' }
  ];

  function render(ctx) {
    var el = ctx.el;
    var s = store.getSettings();
    el.classList.add('dashboard');
    el.innerHTML =
      ui.pageHeader({
        title: greeting() + ' 👋',
        subtitle: u.fmtDate(new Date(), 'long') + ' · ' + s.gymName,
        actions: ui.button('Refresh', { icon: 'refresh', action: 'refresh', kind: 'ghost' }) +
          '<a class="btn btn-primary" href="#/checkin">' + icon('login', 16) + '<span>Front desk</span></a>'
      }) +
      '<div class="kpi-grid" data-slot="kpis"></div>' +
      '<div class="quick-actions">' + QUICK_ACTIONS.map(function (q) {
        return '<a class="quick-action" href="' + q.href + '">' + icon(q.icon, 18) + '<span>' + u.esc(q.label) + '</span></a>';
      }).join('') + '</div>' +
      '<div class="dash-grid">' +
      '<section class="card span-2"><div class="card-header"><h3 class="card-title">Revenue — last 12 months</h3>' +
      '<div class="card-actions"><span class="muted" data-slot="rev-total"></span></div></div><div class="card-body"><div data-chart="revenue"></div></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Membership status</h3></div><div class="card-body"><div data-chart="status"></div></div></section>' +
      '<section class="card span-2"><div class="card-header"><h3 class="card-title">Check-ins by hour</h3><div class="card-actions"><a class="btn btn-ghost btn-sm" href="#/attendance">Details</a></div></div><div class="card-body"><div data-chart="hours"></div></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Today’s classes</h3><div class="card-actions"><a class="btn btn-ghost btn-sm" href="#/schedule">Schedule</a></div></div><div class="card-body flush" data-slot="classes"></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Expiring soon</h3><div class="card-actions"><a class="btn btn-ghost btn-sm" href="#/members?filter=expiring">All</a></div></div><div class="card-body flush" data-slot="expiring"></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Overdue invoices</h3><div class="card-actions"><a class="btn btn-ghost btn-sm" href="#/invoices?status=overdue">All</a></div></div><div class="card-body flush" data-slot="overdue"></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Open tasks</h3><div class="card-actions"><button class="btn btn-ghost btn-sm" data-action="add-task">' + icon('plus', 14) + 'Add</button></div></div><div class="card-body flush" data-slot="tasks"></div></section>' +
      '<section class="card span-2"><div class="card-header"><h3 class="card-title">Recent activity</h3></div><div class="card-body flush" data-slot="activity"></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">In the gym now</h3></div><div class="card-body" data-slot="occupancy"></div></section>' +
      '</div>';

    function slot(name) { return el.querySelector('[data-slot="' + name + '"]'); }
    function chartEl(name) { return el.querySelector('[data-chart="' + name + '"]'); }

    function renderOccupancy() {
      var inside = store.list('checkins', function (c) {
        return !c.checkout && c.timestamp && u.sameDay(c.timestamp, new Date()) && (Date.now() - new Date(c.timestamp).getTime()) < 4 * 3600 * 1000;
      });
      var peak = Math.max(1, u.sumBy(store.list('equipment', function (e) { return e.status === 'operational'; }), function () { return 1; }) * 2);
      var pct = Math.min(100, inside.length / peak * 100);
      slot('occupancy').innerHTML = '<div class="occupancy">' + charts.ring(pct, { size: 96, stroke: 9, color: pct > 80 ? '#dc2626' : pct > 55 ? '#d97706' : '#059669' }) +
        '<div><div class="occ-count">' + inside.length + '</div><div class="muted">members checked in<br>(est. capacity ' + peak + ')</div></div></div>' +
        (inside.length ? '<div class="occ-avatars">' + inside.slice(0, 12).map(function (c) { return ui.avatar(store.get('members', c.memberId), 28); }).join('') +
          (inside.length > 12 ? '<span class="more-count">+' + (inside.length - 12) + '</span>' : '') + '</div>' : '');
    }

    function drawCharts() {
      var rev = revenueByMonth(12);
      var total = u.sumBy(rev.series[0].values, function (v) { return v; }) + u.sumBy(rev.series[1].values, function (v) { return v; });
      slot('rev-total').textContent = u.fmtMoney(total, { decimals: 0 }) + ' total';
      charts.line(chartEl('revenue'), { labels: rev.labels, series: rev.series, area: true, height: 260, format: function (v, axis) { return axis ? u.currencySymbol() + u.fmtCompact(v) : u.fmtMoney(v); } });
      var hrs = checkinsByHour();
      charts.bar(chartEl('hours'), { labels: hrs.labels, series: hrs.series, height: 220 });
      charts.donut(chartEl('status'), { items: statusBreakdown(), height: 200, centerLabel: 'Members' });
    }

    function renderAll() {
      slot('kpis').innerHTML = computeKpis().map(ui.statCard).join('');
      slot('classes').innerHTML = renderClasses();
      slot('expiring').innerHTML = renderExpiring();
      slot('overdue').innerHTML = renderOverdue();
      slot('tasks').innerHTML = renderTasks();
      slot('activity').innerHTML = renderActivity();
      renderOccupancy();
      drawCharts();
    }

    renderAll();

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'refresh') { renderAll(); ui.toast('Dashboard refreshed', 'success'); }
      if (a === 'add-task') {
        ui.formModal({
          title: 'New task',
          fields: [
            { name: 'title', label: 'Title', required: true },
            { name: 'dueDate', label: 'Due date', type: 'date', col: 'half', default: u.todayISO() },
            { name: 'priority', label: 'Priority', type: 'select', col: 'half', options: ['low', 'normal', 'high'], default: 'normal', required: true },
            { name: 'assignedTo', label: 'Assign to', type: 'select', options: ui.staffOptions() }
          ],
          onSubmit: function (v) {
            store.insert('tasks', Object.assign({ done: false }, v));
            ui.toast('Task added', 'success');
          }
        });
      }
    });
    el.addEventListener('change', function (e) {
      var cb = e.target.closest('[data-task]');
      if (!cb) return;
      store.update('tasks', cb.getAttribute('data-task'), { done: cb.checked });
      ui.toast('Task completed', 'success');
    });

    var pending = false;
    var unsub = store.subscribe(function (evt) {
      if (evt.collection === 'activity' || evt.collection === 'notifications') return;
      if (pending) return;
      pending = true;
      setTimeout(function () { pending = false; if (document.body.contains(el)) renderAll(); }, 120);
    });
    var stopResize = charts.autoResize(chartEl('revenue'), drawCharts);
    var timer = setInterval(renderOccupancy, 60000);

    return function () { unsub(); stopResize(); clearInterval(timer); };
  }

  GM.router.register('/dashboard', render);
  GM.router.register('/', function () { GM.router.navigate('/dashboard'); });

  GM.dashboard = { computeKpis: computeKpis, revenueByMonth: revenueByMonth, revenueBetween: revenueBetween };
})(window.GM);
