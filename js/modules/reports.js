/* ==========================================================================
   GymFlow - modules/reports.js
   Analytical reports. Each report builds KPIs, charts and a table from the
   store for a chosen date range; tables export to CSV, pages print cleanly.

   URL: #/reports?r=<reportId>&range=<preset>&from=YYYY-MM-DD&to=YYYY-MM-DD
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, charts = GM.charts, icon = GM.icons.get;

  GM.nav.add({ path: '/reports', label: 'Reports', icon: 'chart', section: 'Overview', order: 20 });

  /* ------------------------------------------------------- date ranges */
  var PRESETS = [
    { value: '7d', label: 'Last 7 days' },
    { value: '30d', label: 'Last 30 days' },
    { value: '90d', label: 'Last 90 days' },
    { value: 'mtd', label: 'Month to date' },
    { value: 'lm', label: 'Last month' },
    { value: 'qtd', label: 'Quarter to date' },
    { value: 'ytd', label: 'Year to date' },
    { value: '12m', label: 'Last 12 months' },
    { value: 'custom', label: 'Custom range' }
  ];

  function resolveRange(preset, from, to) {
    var now = new Date();
    var end = u.endOfDay(now), start;
    switch (preset) {
      case '7d': start = u.startOfDay(u.addDays(now, -6)); break;
      case '30d': start = u.startOfDay(u.addDays(now, -29)); break;
      case '90d': start = u.startOfDay(u.addDays(now, -89)); break;
      case 'mtd': start = u.startOfMonth(now); break;
      case 'lm':
        start = u.startOfMonth(u.addMonths(now, -1));
        end = u.endOfMonth(start);
        break;
      case 'qtd':
        start = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
        break;
      case 'ytd': start = new Date(now.getFullYear(), 0, 1); break;
      case 'custom':
        start = u.startOfDay(from || u.addDays(now, -29));
        end = u.endOfDay(to || now);
        if (start > end) { var t = start; start = u.startOfDay(end); end = u.endOfDay(t); }
        break;
      default: // 12m
        start = u.startOfMonth(u.addMonths(now, -11));
    }
    var days = u.diffDays(end, start) + 1;
    var prevEnd = u.endOfDay(u.addDays(start, -1));
    var prevStart = u.startOfDay(u.addDays(start, -days));
    return { start: start, end: end, days: days, prevStart: prevStart, prevEnd: prevEnd,
      fromISO: u.isoDate(start), toISO: u.isoDate(end) };
  }

  /* Choose day/week/month buckets depending on range length. */
  function buckets(range) {
    var out = [];
    if (range.days <= 31) {
      u.dateRange(range.start, range.end).forEach(function (d) {
        out.push({ key: d, label: u.fmtDate(d, 'short'), from: u.startOfDay(d), to: u.endOfDay(d) });
      });
    } else if (range.days <= 120) {
      var w = u.startOfWeek(range.start, store.getSettings().weekStartsOn);
      while (w <= range.end) {
        var we = u.endOfDay(u.addDays(w, 6));
        out.push({ key: u.isoDate(w), label: u.fmtDate(w, 'short'), from: w, to: we });
        w = u.addDays(w, 7);
      }
    } else {
      var m = u.startOfMonth(range.start);
      while (m <= range.end) {
        out.push({ key: u.monthKey(m), label: u.fmtDate(m, 'monthShort'), from: m, to: u.endOfMonth(m) });
        m = u.addMonths(m, 1);
      }
    }
    return out;
  }

  function bucketIndex(bks, date) {
    var t = u.toDate(date).getTime();
    for (var i = 0; i < bks.length; i++) {
      if (t >= bks[i].from.getTime() && t <= bks[i].to.getTime()) return i;
    }
    return -1;
  }

  function inRange(date, from, to) { return date && u.isBetween(date, from, to); }

  function pct(cur, prev) {
    if (!prev) return cur ? 100 : 0;
    return (cur - prev) / Math.abs(prev) * 100;
  }

  var money = function (v, axis) { return axis ? u.currencySymbol() + u.fmtCompact(v) : u.fmtMoney(v); };
  var percentFmt = function (v) { return u.fmtPercent(v, 0); };

  /* ------------------------------------------------------- helpers */
  function paidPayments(from, to) {
    return store.list('payments', function (p) { return p.status === 'paid' && inRange(p.date, from, to); });
  }
  function refundedPayments(from, to) {
    return store.list('payments', function (p) { return p.status === 'refunded' && inRange(p.date, from, to); });
  }
  function sales(from, to) { return store.list('sales', function (s) { return inRange(s.date, from, to); }); }

  /* Expand class templates into dated occurrences inside a range. */
  function classOccurrences(from, to) {
    var out = [];
    var classes = store.list('classes', function (c) { return c.active !== false; });
    u.dateRange(from, to).forEach(function (d) {
      var dow = u.toDate(d).getDay();
      classes.forEach(function (c) { if (+c.dayOfWeek === dow) out.push({ cls: c, date: d }); });
    });
    return out;
  }

  function paymentSource(p) {
    var d = (p.description || '').toLowerCase();
    if (p.invoiceId) {
      var inv = store.get('invoices', p.invoiceId);
      if (inv && inv.items && inv.items.length) d += ' ' + inv.items.map(function (i) { return i.description; }).join(' ').toLowerCase();
    }
    if (/personal|pt session|pt /.test(d)) return 'Personal training';
    if (/sign.?up|joining|enrol/.test(d)) return 'Sign-up fees';
    if (/class|drop.?in|pass/.test(d)) return 'Class passes';
    if (/membership|renewal|plan/.test(d)) return 'Memberships';
    return 'Other services';
  }

  /* ------------------------------------------------------- reports */
  var REPORTS = [];

  function def(r) { REPORTS.push(r); }

  /* --- Revenue --------------------------------------------------- */
  def({
    id: 'revenue', label: 'Revenue', icon: 'dollar',
    description: 'Collected revenue by period, source, plan and payment method.',
    build: function (range) {
      var bks = buckets(range);
      var pays = paidPayments(range.start, range.end);
      var sls = sales(range.start, range.end);
      var refunds = refundedPayments(range.start, range.end);
      var prevPays = paidPayments(range.prevStart, range.prevEnd);
      var prevSales = sales(range.prevStart, range.prevEnd);

      var serviceSeries = bks.map(function () { return 0; });
      var retailSeries = bks.map(function () { return 0; });
      pays.forEach(function (p) { var i = bucketIndex(bks, p.date); if (i !== -1) serviceSeries[i] += +p.amount || 0; });
      sls.forEach(function (s) { var i = bucketIndex(bks, s.date); if (i !== -1) retailSeries[i] += +s.total || 0; });

      var bySource = {};
      pays.forEach(function (p) { var k = paymentSource(p); bySource[k] = (bySource[k] || 0) + (+p.amount || 0); });
      var retailTotal = u.sumBy(sls, 'total');
      if (retailTotal) bySource['Retail (POS)'] = retailTotal;

      var byPlan = {};
      pays.forEach(function (p) {
        var m = store.get('members', p.memberId);
        var k = m && m.planId ? store.planName(m.planId) : 'No plan / walk-in';
        byPlan[k] = (byPlan[k] || 0) + (+p.amount || 0);
      });

      var byMethod = {};
      pays.forEach(function (p) { var k = u.titleCase(p.method || 'other'); byMethod[k] = (byMethod[k] || 0) + (+p.amount || 0); });
      sls.forEach(function (s) { var k = u.titleCase(s.method || 'other'); byMethod[k] = (byMethod[k] || 0) + (+s.total || 0); });

      var total = u.sumBy(pays, 'amount') + retailTotal;
      var prevTotal = u.sumBy(prevPays, 'amount') + u.sumBy(prevSales, 'total');
      var refundTotal = u.sumBy(refunds, 'amount');
      var payingMembers = u.uniq(pays.map(function (p) { return p.memberId; }).filter(Boolean)).length;

      var rows = bks.map(function (b, i) {
        return { id: b.key, period: b.label, services: serviceSeries[i], retail: retailSeries[i], total: serviceSeries[i] + retailSeries[i] };
      });

      return {
        kpis: [
          { label: 'Total revenue', value: u.fmtMoney(total, { decimals: 0 }), icon: 'dollar', color: '#059669', trend: pct(total, prevTotal), trendLabel: 'vs prior period' },
          { label: 'Services & memberships', value: u.fmtMoney(u.sumBy(pays, 'amount'), { decimals: 0 }), icon: 'card', color: '#4f46e5' },
          { label: 'Retail', value: u.fmtMoney(retailTotal, { decimals: 0 }), icon: 'cart', color: '#0891b2' },
          { label: 'Avg per paying member', value: u.fmtMoney(payingMembers ? u.sumBy(pays, 'amount') / payingMembers : 0), icon: 'user', color: '#d97706', sub: payingMembers + ' paying' },
          { label: 'Refunds', value: u.fmtMoney(refundTotal), icon: 'refresh', color: '#dc2626', sub: refunds.length + ' transactions' }
        ],
        charts: [
          { title: 'Revenue over time', span: 2, type: 'bar', opts: { labels: bks.map(function (b) { return b.label; }), stacked: true, height: 260, format: money,
            series: [{ name: 'Services', values: serviceSeries, color: '#4f46e5' }, { name: 'Retail', values: retailSeries, color: '#059669' }] } },
          { title: 'By source', type: 'donut', opts: { items: objItems(bySource), format: money, centerLabel: 'Revenue', centerValue: u.currencySymbol() + u.fmtCompact(total) } },
          { title: 'By plan', type: 'donut', opts: { items: objItems(byPlan), format: money, centerLabel: 'Members', centerValue: u.currencySymbol() + u.fmtCompact(u.sumBy(pays, 'amount')) } },
          { title: 'By payment method', type: 'donut', opts: { items: objItems(byMethod), format: money, centerLabel: 'Methods', centerValue: Object.keys(byMethod).length } }
        ],
        table: {
          title: 'Revenue by period', csv: 'revenue',
          columns: [
            { key: 'period', label: 'Period', sortValue: function (r) { return r.id; } },
            { key: 'services', label: 'Services', align: 'right', render: function (r) { return u.fmtMoney(r.services); } },
            { key: 'retail', label: 'Retail', align: 'right', render: function (r) { return u.fmtMoney(r.retail); } },
            { key: 'total', label: 'Total', align: 'right', render: function (r) { return '<b>' + u.fmtMoney(r.total) + '</b>'; } }
          ],
          rows: rows,
          footer: { period: 'Total', services: u.sumBy(rows, 'services'), retail: u.sumBy(rows, 'retail'), total: u.sumBy(rows, 'total') }
        }
      };
    }
  });

  /* --- Membership ------------------------------------------------ */
  def({
    id: 'membership', label: 'Membership', icon: 'users',
    description: 'Growth, churn and retention cohorts by join month.',
    build: function (range) {
      var bks = buckets(range);
      var members = store.all('members');
      var joined = bks.map(function () { return 0; });
      var churned = bks.map(function () { return 0; });
      members.forEach(function (m) {
        var i = bucketIndex(bks, m.joinDate);
        if (i !== -1 && m.joinDate && inRange(m.joinDate, range.start, range.end)) joined[i]++;
        var endDate = churnDate(m);
        if (endDate && inRange(endDate, range.start, range.end)) {
          var j = bucketIndex(bks, endDate);
          if (j !== -1) churned[j]++;
        }
      });
      var activeSeries = bks.map(function (b) { return activeAt(members, b.to); });

      var newCount = u.sumBy(joined, function (v) { return v; });
      var churnCount = u.sumBy(churned, function (v) { return v; });
      var startActive = activeAt(members, range.start);
      var endActive = activeAt(members, range.end);
      var churnRate = startActive ? churnCount / startActive * 100 : 0;
      var prevNew = members.filter(function (m) { return inRange(m.joinDate, range.prevStart, range.prevEnd); }).length;

      var byPlan = {};
      members.forEach(function (m) {
        if (store.membershipState(m) !== 'active') return;
        var k = store.planName(m.planId);
        byPlan[k] = (byPlan[k] || 0) + 1;
      });

      var cohort = cohortTable(members, 6);

      return {
        kpis: [
          { label: 'Active at end', value: u.fmtNumber(endActive), icon: 'users', color: '#4f46e5', trend: pct(endActive, startActive), trendLabel: 'vs start' },
          { label: 'New members', value: u.fmtNumber(newCount), icon: 'userPlus', color: '#059669', trend: pct(newCount, prevNew), trendLabel: 'vs prior period' },
          { label: 'Churned', value: u.fmtNumber(churnCount), icon: 'logout', color: '#dc2626', invertTrend: true },
          { label: 'Churn rate', value: u.fmtPercent(churnRate), icon: 'trendingDown', color: '#d97706' },
          { label: 'Net growth', value: (newCount - churnCount >= 0 ? '+' : '') + (newCount - churnCount), icon: 'trending', color: '#0891b2' }
        ],
        charts: [
          { title: 'Joins vs churn', span: 2, type: 'bar', opts: { labels: bks.map(function (b) { return b.label; }), height: 240,
            series: [{ name: 'Joined', values: joined, color: '#059669' }, { name: 'Churned', values: churned, color: '#dc2626' }] } },
          { title: 'Active members by plan', type: 'donut', opts: { items: objItems(byPlan), centerLabel: 'Active' } },
          { title: 'Active members over time', span: 3, type: 'line', opts: { labels: bks.map(function (b) { return b.label; }), area: true, height: 220,
            series: [{ name: 'Active', values: activeSeries, color: '#4f46e5' }] } }
        ],
        extraHTML: cohort.html,
        table: {
          title: 'Members joined in range', csv: 'new-members',
          columns: [
            { key: 'name', label: 'Member', render: function (r) { return ui.personCell(r.m, r.m.email, '#/members/' + r.id); }, sortValue: function (r) { return r.name; } },
            { key: 'joinDate', label: 'Joined', render: function (r) { return u.fmtDate(r.joinDate); } },
            { key: 'plan', label: 'Plan' },
            { key: 'status', label: 'Status', render: function (r) { return ui.statusBadge(r.status); } },
            { key: 'visits', label: 'Visits', align: 'right' }
          ],
          rows: u.sortBy(members.filter(function (m) { return inRange(m.joinDate, range.start, range.end); }), 'joinDate', 'desc').map(function (m) {
            return { id: m.id, m: m, name: u.fullName(m), joinDate: m.joinDate, plan: store.planName(m.planId), status: store.membershipState(m),
              visits: store.count('checkins', function (c) { return c.memberId === m.id; }) };
          }),
          csvColumns: [
            { key: 'name', label: 'Member' }, { key: 'joinDate', label: 'Joined' }, { key: 'plan', label: 'Plan' },
            { key: 'status', label: 'Status' }, { key: 'visits', label: 'Visits' }
          ]
        }
      };
    }
  });

  function churnDate(m) {
    if (m.status === 'cancelled') return (m.updatedAt || '').slice(0, 10) || m.membershipEnd;
    if (m.membershipEnd && m.membershipEnd < u.todayISO()) return m.membershipEnd;
    return null;
  }

  function activeAt(members, date) {
    var iso = u.isoDate(date);
    return members.filter(function (m) {
      var start = m.membershipStart || m.joinDate;
      if (!start || start > iso) return false;
      var end = churnDate(m) || m.membershipEnd;
      return !end || end >= iso;
    }).length;
  }

  /* Retention cohort: share of each join-month cohort still active N months later. */
  function cohortTable(members, nMonths) {
    var months = u.lastNMonths(nMonths);
    var nowKey = u.monthKey(new Date());
    var rowsHtml = months.map(function (mk) {
      var cohort = members.filter(function (m) { return m.joinDate && u.monthKey(m.joinDate) === mk; });
      var cells = '';
      for (var k = 0; k < nMonths; k++) {
        var target = u.addMonths(u.toDate(mk + '-01'), k);
        if (u.monthKey(target) > nowKey) { cells += '<td class="cohort-na"></td>'; continue; }
        var checkDate = u.monthKey(target) === nowKey ? new Date() : u.endOfMonth(target);
        var iso = u.isoDate(checkDate);
        var alive = cohort.filter(function (m) {
          var end = churnDate(m) || m.membershipEnd;
          return !end || end >= iso;
        }).length;
        var p = cohort.length ? alive / cohort.length * 100 : 0;
        cells += '<td class="cohort-cell" style="background:' + u.hexToRgba('#4f46e5', cohort.length ? 0.08 + p / 100 * 0.6 : 0.03) + '">' +
          (cohort.length ? Math.round(p) + '%' : '—') + '</td>';
      }
      return '<tr><th>' + u.esc(u.fmtDate(mk + '-01', 'monthShort')) + '</th><td class="align-right">' + cohort.length + '</td>' + cells + '</tr>';
    }).join('');
    var head = '<tr><th>Cohort</th><th class="align-right">Size</th>' + u.range(nMonths).map(function (k) { return '<th>M' + k + '</th>'; }).join('') + '</tr>';
    return {
      html: ui.card('Retention cohorts (by join month)', '<div class="table-scroll"><table class="data-table cohort-table"><thead>' + head + '</thead><tbody>' + rowsHtml + '</tbody></table></div>' +
        '<p class="muted small pad-x">Percentage of each cohort still holding an active membership N months after joining.</p>', { flush: true })
    };
  }

  /* --- Attendance ------------------------------------------------ */
  def({
    id: 'attendance', label: 'Attendance', icon: 'clock',
    description: 'Visit frequency distribution, busiest days and hours.',
    build: function (range) {
      var bks = buckets(range);
      var list = store.list('checkins', function (c) { return inRange(c.timestamp, range.start, range.end); });
      var prev = store.count('checkins', function (c) { return inRange(c.timestamp, range.prevStart, range.prevEnd); });
      var series = bks.map(function () { return 0; });
      var dow = [0, 0, 0, 0, 0, 0, 0];
      var hours = u.range(24).map(function () { return 0; });
      var durations = [];
      list.forEach(function (c) {
        var i = bucketIndex(bks, c.timestamp); if (i !== -1) series[i]++;
        var d = new Date(c.timestamp);
        dow[d.getDay()]++;
        hours[d.getHours()]++;
        if (c.checkout) {
          var mins = (new Date(c.checkout) - d) / 60000;
          if (mins > 0 && mins < 600) durations.push(mins);
        }
      });
      var perMember = u.countBy(list, 'memberId');
      var visitCounts = Object.keys(perMember).map(function (k) { return perMember[k]; });
      var dist = [
        { label: '1', min: 1, max: 1 }, { label: '2–3', min: 2, max: 3 }, { label: '4–6', min: 4, max: 6 },
        { label: '7–10', min: 7, max: 10 }, { label: '11–20', min: 11, max: 20 }, { label: '21+', min: 21, max: Infinity }
      ].map(function (b) {
        return { label: b.label, value: visitCounts.filter(function (v) { return v >= b.min && v <= b.max; }).length };
      });
      var activeMembers = store.count('members', function (m) { return store.membershipState(m) === 'active'; });
      var engaged = visitCounts.length;
      var order = store.getSettings().weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
      var busiestDay = order.reduce(function (best, d) { return dow[d] > dow[best] ? d : best; }, order[0]);
      var busiestHour = hours.reduce(function (best, v, h) { return v > hours[best] ? h : best; }, 0);
      var weeks = Math.max(1, range.days / 7);

      // Heatmap day x hour within opening hours
      var s = store.getSettings();
      var open = Math.floor(u.timeToMinutes(s.openTime) / 60), close = Math.ceil(u.timeToMinutes(s.closeTime) / 60);
      if (close <= open) close = 24;
      var hrs = u.range(close - open, open);
      var matrix = order.map(function () { return hrs.map(function () { return 0; }); });
      list.forEach(function (c) {
        var d = new Date(c.timestamp);
        var r = order.indexOf(d.getDay()), col = d.getHours() - open;
        if (r !== -1 && col >= 0 && col < hrs.length) matrix[r][col]++;
      });

      var topRows = u.sortBy(Object.keys(perMember).map(function (id) {
        var m = store.get('members', id);
        return { id: id, m: m, name: m ? u.fullName(m) : 'Removed member', visits: perMember[id],
          perWeek: perMember[id] / weeks, last: lastVisit(list, id) };
      }), 'visits', 'desc');

      return {
        kpis: [
          { label: 'Total visits', value: u.fmtNumber(list.length), icon: 'login', color: '#0891b2', trend: pct(list.length, prev), trendLabel: 'vs prior period' },
          { label: 'Avg visits / day', value: u.fmtNumber(list.length / range.days, 1), icon: 'activity', color: '#4f46e5' },
          { label: 'Engaged members', value: engaged + ' / ' + activeMembers, icon: 'users', color: '#059669', sub: u.fmtPercent(activeMembers ? engaged / activeMembers * 100 : 0, 0) + ' of active' },
          { label: 'Avg visit length', value: durations.length ? Math.round(u.avgBy(durations, function (x) { return x; })) + ' min' : '—', icon: 'clock', color: '#d97706' },
          { label: 'Peak', value: u.DAY_SHORT[busiestDay] + ' ' + u.fmtTime(u.pad(busiestHour) + ':00'), icon: 'zap', color: '#db2777' }
        ],
        charts: [
          { title: 'Visits over time', span: 2, type: 'line', opts: { labels: bks.map(function (b) { return b.label; }), area: true, height: 240, series: [{ name: 'Visits', values: series, color: '#0891b2' }] } },
          { title: 'Visits per member', type: 'bar', opts: { labels: dist.map(function (d) { return d.label; }), height: 240, series: [{ name: 'Members', values: dist.map(function (d) { return d.value; }), color: '#7c3aed' }] } },
          { title: 'Busiest days', type: 'bar', opts: { labels: order.map(function (d) { return u.DAY_SHORT[d]; }), height: 220, series: [{ name: 'Visits', values: order.map(function (d) { return dow[d]; }), color: '#4f46e5' }] } },
          { title: 'Day × hour heatmap', span: 2, type: 'heatmap', opts: { rows: order.map(function (d) { return u.DAY_SHORT[d]; }), cols: hrs.map(function (h) { return String(h % 12 || 12) + (h < 12 ? 'a' : 'p'); }), values: matrix, color: '#0891b2' } }
        ],
        table: {
          title: 'Visits by member', csv: 'attendance-by-member',
          columns: [
            { key: 'name', label: 'Member', render: function (r) { return r.m ? ui.personCell(r.m, store.planName(r.m.planId), '#/members/' + r.id) : u.esc(r.name); } },
            { key: 'visits', label: 'Visits', align: 'right' },
            { key: 'perWeek', label: 'Per week', align: 'right', render: function (r) { return r.perWeek.toFixed(1); } },
            { key: 'last', label: 'Last visit', render: function (r) { return u.fmtDateTime(r.last); } }
          ],
          rows: topRows,
          csvColumns: [{ key: 'name', label: 'Member' }, { key: 'visits', label: 'Visits' }, { key: 'perWeek', label: 'Per week', value: function (r) { return r.perWeek.toFixed(2); } }, { key: 'last', label: 'Last visit' }]
        }
      };
    }
  });

  function lastVisit(list, memberId) {
    var last = null;
    list.forEach(function (c) { if (c.memberId === memberId && (!last || c.timestamp > last)) last = c.timestamp; });
    return last;
  }

  /* --- Classes --------------------------------------------------- */
  def({
    id: 'classes', label: 'Classes', icon: 'activity',
    description: 'Fill rate by class, trainer and category; no-show rate.',
    build: function (range) {
      var occ = classOccurrences(range.start, range.end);
      var bookings = store.list('bookings', function (b) { return b.date && b.date >= range.fromISO && b.date <= range.toISO; });
      var byOcc = u.groupBy(bookings, function (b) { return b.classId + '|' + b.date; });
      var stats = {};
      function bump(map, key, cap, booked, attended, noShow) {
        var s = map[key] || (map[key] = { sessions: 0, capacity: 0, booked: 0, attended: 0, noShow: 0 });
        s.sessions++; s.capacity += cap; s.booked += booked; s.attended += attended; s.noShow += noShow;
      }
      var byTrainer = {}, byCategory = {};
      occ.forEach(function (o) {
        var list = byOcc[o.cls.id + '|' + o.date] || [];
        var booked = list.filter(function (b) { return b.status === 'booked' || b.status === 'attended' || b.status === 'no-show'; }).length;
        var attended = list.filter(function (b) { return b.status === 'attended'; }).length;
        var noShow = list.filter(function (b) { return b.status === 'no-show'; }).length;
        var cap = Number(o.cls.capacity) || 0;
        bump(stats, o.cls.id, cap, booked, attended, noShow);
        bump(byTrainer, store.trainerName(o.cls.trainerId), cap, booked, attended, noShow);
        bump(byCategory, o.cls.category || 'Other', cap, booked, attended, noShow);
      });
      function fill(s) { return s.capacity ? s.booked / s.capacity * 100 : 0; }
      var rows = Object.keys(stats).map(function (id) {
        var c = store.get('classes', id), s = stats[id];
        return { id: id, name: c ? c.name : 'Removed', category: c ? c.category : '', trainer: c ? store.trainerName(c.trainerId) : '',
          sessions: s.sessions, booked: s.booked, attended: s.attended, fill: fill(s),
          noShowRate: s.booked ? s.noShow / s.booked * 100 : 0, avg: s.sessions ? s.attended / s.sessions : 0 };
      });
      var totals = { capacity: 0, booked: 0, attended: 0, noShow: 0, sessions: occ.length };
      Object.keys(stats).forEach(function (k) {
        totals.capacity += stats[k].capacity; totals.booked += stats[k].booked; totals.attended += stats[k].attended; totals.noShow += stats[k].noShow;
      });
      var trainerKeys = u.sortBy(Object.keys(byTrainer), function (k) { return fill(byTrainer[k]); }, 'desc');
      var catKeys = u.sortBy(Object.keys(byCategory), function (k) { return fill(byCategory[k]); }, 'desc');
      var top = u.sortBy(rows, 'fill', 'desc').slice(0, 10);

      return {
        kpis: [
          { label: 'Sessions held', value: u.fmtNumber(totals.sessions), icon: 'calendar', color: '#4f46e5' },
          { label: 'Bookings', value: u.fmtNumber(totals.booked), icon: 'clipboard', color: '#0891b2' },
          { label: 'Avg fill rate', value: u.fmtPercent(totals.capacity ? totals.booked / totals.capacity * 100 : 0, 0), icon: 'pie', color: '#059669' },
          { label: 'Attendance', value: u.fmtNumber(totals.attended), icon: 'checkCircle', color: '#d97706', sub: u.fmtNumber(totals.sessions ? totals.attended / totals.sessions : 0, 1) + ' / session' },
          { label: 'No-show rate', value: u.fmtPercent(totals.booked ? totals.noShow / totals.booked * 100 : 0), icon: 'alert', color: '#dc2626' }
        ],
        charts: [
          { title: 'Top classes by fill rate', span: 2, type: 'bar', opts: { labels: top.map(function (r) { return u.truncate(r.name, 14); }), height: 240, format: percentFmt,
            series: [{ name: 'Fill rate', values: top.map(function (r) { return u.round(r.fill, 1); }), color: '#059669' }] } },
          { title: 'Fill rate by category', type: 'bar', opts: { labels: catKeys, height: 240, format: percentFmt,
            series: [{ name: 'Fill', values: catKeys.map(function (k) { return u.round(fill(byCategory[k]), 1); }), color: '#7c3aed' }] } },
          { title: 'Fill rate by trainer', span: 3, type: 'bar', opts: { labels: trainerKeys, height: 220, format: percentFmt,
            series: [{ name: 'Fill', values: trainerKeys.map(function (k) { return u.round(fill(byTrainer[k]), 1); }), color: '#0891b2' }] } }
        ],
        table: {
          title: 'Class performance', csv: 'class-performance',
          columns: [
            { key: 'name', label: 'Class', render: function (r) { return '<a href="#/classes/' + r.id + '">' + u.esc(r.name) + '</a>'; } },
            { key: 'category', label: 'Category' },
            { key: 'trainer', label: 'Trainer' },
            { key: 'sessions', label: 'Sessions', align: 'right' },
            { key: 'booked', label: 'Booked', align: 'right' },
            { key: 'avg', label: 'Avg att.', align: 'right', render: function (r) { return r.avg.toFixed(1); } },
            { key: 'fill', label: 'Fill', align: 'right', render: function (r) { return '<div class="fill-cell">' + ui.progress(r.fill, 100, r.fill >= 85 ? 'success' : r.fill >= 50 ? 'primary' : 'warning') + '<span>' + Math.round(r.fill) + '%</span></div>'; } },
            { key: 'noShowRate', label: 'No-show', align: 'right', render: function (r) { return u.fmtPercent(r.noShowRate, 0); } }
          ],
          rows: rows,
          initialSort: { key: 'fill', dir: 'desc' },
          csvColumns: [{ key: 'name', label: 'Class' }, { key: 'category', label: 'Category' }, { key: 'trainer', label: 'Trainer' },
            { key: 'sessions', label: 'Sessions' }, { key: 'booked', label: 'Booked' }, { key: 'attended', label: 'Attended' },
            { key: 'fill', label: 'Fill %', value: function (r) { return r.fill.toFixed(1); } },
            { key: 'noShowRate', label: 'No-show %', value: function (r) { return r.noShowRate.toFixed(1); } }]
        }
      };
    }
  });

  /* --- Sales ----------------------------------------------------- */
  def({
    id: 'sales', label: 'Retail sales', icon: 'cart',
    description: 'Product sales, units, gross margin and categories.',
    build: function (range) {
      var bks = buckets(range);
      var list = sales(range.start, range.end);
      var prevTotal = u.sumBy(sales(range.prevStart, range.prevEnd), 'total');
      var perProduct = {};
      var byCat = {};
      var series = bks.map(function () { return 0; });
      var profitSeries = bks.map(function () { return 0; });
      list.forEach(function (s) {
        var bi = bucketIndex(bks, s.date);
        (s.items || []).forEach(function (it) {
          var p = store.get('products', it.productId);
          var key = it.productId || it.name;
          var row = perProduct[key] || (perProduct[key] = { id: key, name: (p && p.name) || it.name || 'Item', category: (p && p.category) || 'Other', units: 0, revenue: 0, cost: 0 });
          var qty = Number(it.qty) || 0;
          var rev = qty * (Number(it.price) || 0);
          var cost = qty * (p ? Number(p.cost) || 0 : 0);
          row.units += qty; row.revenue += rev; row.cost += cost;
          byCat[row.category] = (byCat[row.category] || 0) + rev;
          if (bi !== -1) { series[bi] += rev; profitSeries[bi] += rev - cost; }
        });
      });
      var rows = Object.keys(perProduct).map(function (k) {
        var r = perProduct[k];
        r.profit = r.revenue - r.cost;
        r.margin = r.revenue ? r.profit / r.revenue * 100 : 0;
        return r;
      });
      var revenue = u.sumBy(rows, 'revenue'), profit = u.sumBy(rows, 'profit');
      var total = u.sumBy(list, 'total');
      var top = u.sortBy(rows, 'revenue', 'desc').slice(0, 8);
      return {
        kpis: [
          { label: 'Sales total', value: u.fmtMoney(total), icon: 'cart', color: '#059669', trend: pct(total, prevTotal), trendLabel: 'vs prior period' },
          { label: 'Transactions', value: u.fmtNumber(list.length), icon: 'clipboard', color: '#4f46e5', sub: 'avg ' + u.fmtMoney(list.length ? total / list.length : 0) },
          { label: 'Units sold', value: u.fmtNumber(u.sumBy(rows, 'units')), icon: 'box', color: '#0891b2' },
          { label: 'Gross profit', value: u.fmtMoney(profit), icon: 'trending', color: '#d97706' },
          { label: 'Gross margin', value: u.fmtPercent(revenue ? profit / revenue * 100 : 0), icon: 'percent', color: '#7c3aed' }
        ],
        charts: [
          { title: 'Sales & profit over time', span: 2, type: 'line', opts: { labels: bks.map(function (b) { return b.label; }), height: 240, format: money,
            series: [{ name: 'Revenue', values: series, color: '#059669' }, { name: 'Profit', values: profitSeries, color: '#d97706' }] } },
          { title: 'By category', type: 'donut', opts: { items: objItems(byCat), format: money, centerLabel: 'Revenue', centerValue: u.currencySymbol() + u.fmtCompact(revenue) } },
          { title: 'Top products', span: 3, type: 'bar', opts: { labels: top.map(function (r) { return u.truncate(r.name, 14); }), height: 220, format: money,
            series: [{ name: 'Revenue', values: top.map(function (r) { return u.round(r.revenue, 2); }), color: '#4f46e5' }, { name: 'Profit', values: top.map(function (r) { return u.round(r.profit, 2); }), color: '#059669' }] } }
        ],
        table: {
          title: 'Product sales', csv: 'product-sales',
          columns: [
            { key: 'name', label: 'Product' },
            { key: 'category', label: 'Category' },
            { key: 'units', label: 'Units', align: 'right' },
            { key: 'revenue', label: 'Revenue', align: 'right', render: function (r) { return u.fmtMoney(r.revenue); } },
            { key: 'cost', label: 'Cost', align: 'right', render: function (r) { return u.fmtMoney(r.cost); } },
            { key: 'profit', label: 'Profit', align: 'right', render: function (r) { return u.fmtMoney(r.profit); } },
            { key: 'margin', label: 'Margin', align: 'right', render: function (r) { return '<span class="' + (r.margin < 20 ? 'text-danger' : r.margin < 40 ? 'text-warning' : 'text-success') + '">' + u.fmtPercent(r.margin, 0) + '</span>'; } }
          ],
          rows: rows,
          initialSort: { key: 'revenue', dir: 'desc' },
          footer: { name: 'Total', category: '', units: u.sumBy(rows, 'units'), revenue: revenue, cost: u.sumBy(rows, 'cost'), profit: profit, margin: revenue ? profit / revenue * 100 : 0 }
        }
      };
    }
  });

  /* --- Trainers -------------------------------------------------- */
  def({
    id: 'trainers', label: 'Trainer performance', icon: 'award',
    description: 'Classes taught, PT sessions, attendance and revenue per trainer.',
    build: function (range) {
      var trainers = store.all('trainers');
      var occ = classOccurrences(range.start, range.end);
      var bookings = store.list('bookings', function (b) { return b.date && b.date >= range.fromISO && b.date <= range.toISO && b.status === 'attended'; });
      var attendedByClass = u.countBy(bookings, 'classId');
      var pts = store.list('ptSessions', function (p) { return p.date && p.date >= range.fromISO && p.date <= range.toISO; });
      var rows = trainers.map(function (t) {
        var myOcc = occ.filter(function (o) { return o.cls.trainerId === t.id; });
        var classHours = u.sumBy(myOcc, function (o) { return (Number(o.cls.durationMin) || 60) / 60; });
        var classIds = u.uniq(myOcc.map(function (o) { return o.cls.id; }));
        var attendees = u.sumBy(classIds, function (id) { return attendedByClass[id] || 0; });
        var myPt = pts.filter(function (p) { return p.trainerId === t.id; });
        var done = myPt.filter(function (p) { return p.status === 'completed'; });
        var ptHours = u.sumBy(done, function (p) { return (Number(p.durationMin) || 60) / 60; });
        var ptRevenue = u.sumBy(done, 'price');
        var cancelled = myPt.filter(function (p) { return p.status === 'cancelled' || p.status === 'no-show'; }).length;
        var clients = u.uniq(done.map(function (p) { return p.memberId; })).length;
        var assigned = store.count('members', function (m) { return m.trainerId === t.id && store.membershipState(m) === 'active'; });
        var hours = classHours + ptHours;
        return {
          id: t.id, t: t, name: u.fullName(t), active: t.active !== false,
          classes: myOcc.length, attendees: attendees, avgClass: myOcc.length ? attendees / myOcc.length : 0,
          pt: done.length, ptRevenue: ptRevenue, clients: clients, assigned: assigned,
          cancelRate: myPt.length ? cancelled / myPt.length * 100 : 0,
          hours: hours, cost: hours * (Number(t.hourlyRate) || 0)
        };
      });
      var active = rows.filter(function (r) { return r.active; });
      var sortedRev = u.sortBy(active, 'ptRevenue', 'desc');
      var sortedHours = u.sortBy(active, 'hours', 'desc');
      return {
        kpis: [
          { label: 'Active trainers', value: active.length, icon: 'award', color: '#4f46e5' },
          { label: 'Classes taught', value: u.fmtNumber(u.sumBy(rows, 'classes')), icon: 'activity', color: '#0891b2' },
          { label: 'PT sessions done', value: u.fmtNumber(u.sumBy(rows, 'pt')), icon: 'target', color: '#059669' },
          { label: 'PT revenue', value: u.fmtMoney(u.sumBy(rows, 'ptRevenue'), { decimals: 0 }), icon: 'dollar', color: '#d97706' },
          { label: 'Est. trainer cost', value: u.fmtMoney(u.sumBy(rows, 'cost'), { decimals: 0 }), icon: 'briefcase', color: '#dc2626' }
        ],
        charts: [
          { title: 'Hours worked', span: 2, type: 'bar', opts: { labels: sortedHours.map(function (r) { return r.t.firstName; }), stacked: true, height: 240,
            series: [{ name: 'Class hours', values: sortedHours.map(function (r) { return u.round(r.hours - u.sumBy(store.list('ptSessions', function (p) { return p.trainerId === r.id && p.status === 'completed' && p.date >= range.fromISO && p.date <= range.toISO; }), function (p) { return (Number(p.durationMin) || 60) / 60; }), 1); }), color: '#4f46e5' },
              { name: 'PT hours', values: sortedHours.map(function (r) { return u.round(u.sumBy(store.list('ptSessions', function (p) { return p.trainerId === r.id && p.status === 'completed' && p.date >= range.fromISO && p.date <= range.toISO; }), function (p) { return (Number(p.durationMin) || 60) / 60; }), 1); }), color: '#059669' }] } },
          { title: 'PT revenue share', type: 'donut', opts: { items: sortedRev.filter(function (r) { return r.ptRevenue > 0; }).map(function (r) { return { label: r.name, value: r.ptRevenue, color: r.t.color }; }), format: money, centerLabel: 'PT revenue' } }
        ],
        table: {
          title: 'Trainer scorecard', csv: 'trainer-performance',
          columns: [
            { key: 'name', label: 'Trainer', render: function (r) { return ui.personCell(r.t, (r.t.specialties || []).slice(0, 2).join(', '), '#/trainers/' + r.id); } },
            { key: 'classes', label: 'Classes', align: 'right' },
            { key: 'avgClass', label: 'Avg att.', align: 'right', render: function (r) { return r.avgClass.toFixed(1); } },
            { key: 'pt', label: 'PT done', align: 'right' },
            { key: 'clients', label: 'PT clients', align: 'right' },
            { key: 'assigned', label: 'Assigned', align: 'right' },
            { key: 'cancelRate', label: 'PT cancel', align: 'right', render: function (r) { return u.fmtPercent(r.cancelRate, 0); } },
            { key: 'hours', label: 'Hours', align: 'right', render: function (r) { return r.hours.toFixed(1); } },
            { key: 'ptRevenue', label: 'PT revenue', align: 'right', render: function (r) { return u.fmtMoney(r.ptRevenue); } }
          ],
          rows: rows,
          initialSort: { key: 'ptRevenue', dir: 'desc' },
          csvColumns: [{ key: 'name', label: 'Trainer' }, { key: 'classes', label: 'Classes' }, { key: 'attendees', label: 'Class attendees' },
            { key: 'pt', label: 'PT sessions' }, { key: 'clients', label: 'PT clients' }, { key: 'assigned', label: 'Assigned members' },
            { key: 'hours', label: 'Hours', value: function (r) { return r.hours.toFixed(1); } }, { key: 'ptRevenue', label: 'PT revenue' }, { key: 'cost', label: 'Est. cost', value: function (r) { return r.cost.toFixed(2); } }]
        }
      };
    }
  });

  function objItems(obj) {
    return u.sortBy(Object.keys(obj).map(function (k) { return { label: k, value: u.round(obj[k], 2) }; }), 'value', 'desc');
  }

  /* ------------------------------------------------------- renderer */
  function render(ctx) {
    var el = ctx.el;
    var q = ctx.query;
    var reportId = q.r && REPORTS.some(function (r) { return r.id === q.r; }) ? q.r : 'revenue';
    var preset = q.range || '30d';
    var report = REPORTS.filter(function (r) { return r.id === reportId; })[0];
    var range = resolveRange(preset, q.from, q.to);
    var cleanups = [];

    el.classList.add('reports-page');
    el.innerHTML =
      ui.pageHeader({
        title: 'Reports',
        subtitle: report.description,
        actions: ui.button('Export CSV', { icon: 'download', action: 'csv' }) + ui.button('Print', { icon: 'printer', action: 'print' })
      }) +
      '<div class="report-layout">' +
      '<nav class="report-nav" aria-label="Reports">' + REPORTS.map(function (r) {
        return '<a class="report-link' + (r.id === reportId ? ' active' : '') + '" href="#/reports' + GM.router.buildQuery({ r: r.id, range: preset, from: q.from, to: q.to }) + '">' +
          icon(r.icon, 16) + '<span>' + u.esc(r.label) + '</span></a>';
      }).join('') + '</nav>' +
      '<div class="report-main">' +
      '<div class="report-toolbar">' +
      '<h2 class="report-title">' + icon(report.icon, 20) + u.esc(report.label) + '</h2>' +
      '<div class="range-picker">' +
      '<select class="input input-sm" data-range>' + ui.optionsHTML(PRESETS, preset) + '</select>' +
      '<span class="custom-range"' + (preset === 'custom' ? '' : ' hidden') + '>' +
      '<input type="date" class="input input-sm" data-from value="' + range.fromISO + '"> – ' +
      '<input type="date" class="input input-sm" data-to value="' + range.toISO + '">' +
      '<button class="btn btn-sm btn-secondary" data-action="apply">Apply</button></span>' +
      '<span class="muted small range-label">' + u.fmtDate(range.start) + ' – ' + u.fmtDate(range.end) + ' (' + u.pluralize(range.days, 'day') + ')</span>' +
      '</div></div>' +
      '<div class="print-only print-head"><h1>' + u.esc(store.getSettings().gymName) + ' — ' + u.esc(report.label) + ' report</h1><p>' +
      u.fmtDate(range.start) + ' – ' + u.fmtDate(range.end) + ' · generated ' + u.fmtDateTime(new Date()) + '</p></div>' +
      '<div class="kpi-grid" data-slot="kpis"></div>' +
      '<div class="report-charts" data-slot="charts"></div>' +
      '<div data-slot="extra"></div>' +
      '<section class="card"><div class="card-header"><h3 class="card-title" data-slot="table-title"></h3></div><div class="card-body flush"><div data-slot="table"></div><div data-slot="table-footer"></div></div></section>' +
      '</div></div>';

    var data;
    try { data = report.build(range); }
    catch (err) {
      console.error(err);
      el.querySelector('.report-main').innerHTML = ui.emptyState({ icon: 'alert', title: 'Could not build report', message: err.message });
      return;
    }

    el.querySelector('[data-slot="kpis"]').innerHTML = data.kpis.map(ui.statCard).join('');
    var chartsWrap = el.querySelector('[data-slot="charts"]');
    chartsWrap.innerHTML = data.charts.map(function (c, i) {
      return '<section class="card' + (c.span ? ' span-' + c.span : '') + '"><div class="card-header"><h3 class="card-title">' + u.esc(c.title) + '</h3></div>' +
        '<div class="card-body"><div data-rc="' + i + '"></div></div></section>';
    }).join('');
    function drawCharts() {
      data.charts.forEach(function (c, i) {
        var target = chartsWrap.querySelector('[data-rc="' + i + '"]');
        if (target) charts[c.type](target, c.opts);
      });
    }
    drawCharts();
    if (chartsWrap.firstChild) cleanups.push(charts.autoResize(chartsWrap, drawCharts));

    el.querySelector('[data-slot="extra"]').innerHTML = data.extraHTML || '';
    el.querySelector('[data-slot="table-title"]').textContent = data.table.title + ' (' + data.table.rows.length + ')';
    var tbl = ui.table({
      el: el.querySelector('[data-slot="table"]'),
      columns: data.table.columns,
      rows: data.table.rows,
      pageSize: 20,
      searchKeys: ['name', 'period', 'category', 'trainer', 'plan'],
      initialSort: data.table.initialSort,
      empty: 'No data in this range.'
    });
    if (data.table.footer) {
      var f = data.table.footer;
      el.querySelector('[data-slot="table-footer"]').innerHTML = '<div class="table-total">' + data.table.columns.map(function (c) {
        var v = f[c.key];
        if (v === undefined || v === '') return '';
        var txt = typeof v === 'number' ? (c.key === 'margin' ? u.fmtPercent(v, 0) : (c.key === 'units' ? u.fmtNumber(v) : u.fmtMoney(v))) : u.esc(v);
        return '<span><small>' + u.esc(c.label) + '</small><b>' + txt + '</b></span>';
      }).join('') + '</div>';
    }

    function go(params) {
      GM.router.navigate('/reports', Object.assign({ r: reportId, range: preset }, params));
    }

    el.addEventListener('change', function (e) {
      if (e.target.matches('[data-range]')) {
        var v = e.target.value;
        if (v === 'custom') { el.querySelector('.custom-range').hidden = false; return; }
        go({ range: v, from: '', to: '' });
      }
    });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'apply') {
        go({ range: 'custom', from: el.querySelector('[data-from]').value, to: el.querySelector('[data-to]').value });
      } else if (a === 'print') {
        window.print();
      } else if (a === 'csv') {
        var cols = data.table.csvColumns || data.table.columns.map(function (c) { return { key: c.key, label: c.label }; });
        var rows = tbl.getRows();
        u.download('gymflow-' + data.table.csv + '-' + range.fromISO + '-to-' + range.toISO + '.csv', u.toCSV(rows, cols), 'text/csv;charset=utf-8');
        ui.toast('Exported ' + rows.length + ' rows', 'success');
      }
    });

    return function () { cleanups.forEach(function (fn) { fn(); }); };
  }

  GM.router.register('/reports', render);

  GM.reports = { list: function () { return REPORTS.slice(); }, resolveRange: resolveRange, classOccurrences: classOccurrences };
})(window.GM);
