/* ==========================================================================
   GymFlow - modules/attendance.js
   Attendance analytics: check-in log, heatmap, daily trend, peak hours,
   visit length, top visitors and at-risk members with follow-up tasks.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var PRESETS = [
    { value: '7', label: '7 days' },
    { value: '30', label: '30 days' },
    { value: '90', label: '90 days' },
    { value: 'month', label: 'This month' },
    { value: 'custom', label: 'Custom' }
  ];

  function rangeFor(preset, from, to) {
    var today = u.startOfDay(new Date());
    if (preset === 'custom' && from && to) return { from: u.startOfDay(from), to: u.endOfDay(to) };
    if (preset === 'month') return { from: u.startOfMonth(today), to: u.endOfDay(today) };
    var n = parseInt(preset, 10) || 30;
    return { from: u.addDays(today, -(n - 1)), to: u.endOfDay(today) };
  }

  function visitMinutes(c) {
    if (!c.checkout) return null;
    var m = (new Date(c.checkout) - new Date(c.timestamp)) / 60000;
    return m > 0 && m < 16 * 60 ? m : null;
  }

  function fmtMinutes(m) {
    if (m === null || m === undefined || isNaN(m)) return '—';
    m = Math.round(m);
    var h = Math.floor(m / 60);
    return h ? h + 'h ' + u.pad(m % 60) + 'm' : m + 'm';
  }

  function hourLabel(h) { return (h % 12 || 12) + (h < 12 ? 'a' : 'p'); }

  function lastVisitMap() {
    var map = {};
    store.all('checkins').forEach(function (c) {
      if (!map[c.memberId] || c.timestamp > map[c.memberId]) map[c.memberId] = c.timestamp;
    });
    return map;
  }

  function atRiskMembers(days) {
    var last = lastVisitMap();
    var now = new Date();
    return store.list('members', function (m) { return store.membershipState(m) === 'active'; })
      .map(function (m) {
        var lv = last[m.id] || null;
        var since = lv ? u.diffDays(now, lv) : (m.joinDate ? u.diffDays(now, m.joinDate) : 999);
        return { member: m, lastVisit: lv, daysSince: since };
      })
      .filter(function (r) { return r.daysSince >= days; })
      .sort(function (a, b) { return b.daysSince - a.daysSince; });
  }

  function render(ctx) {
    var el = document.createElement('div');
    ctx.el.appendChild(el);
    var q = ctx.query;
    var state = {
      preset: q.range || '30',
      from: q.from || u.isoDate(u.addDays(new Date(), -29)),
      to: q.to || u.todayISO(),
      method: q.method || '',
      riskDays: parseInt(q.risk, 10) || 14
    };
    var cleanups = [];

    el.innerHTML = ui.pageHeader({
      title: 'Attendance',
      subtitle: 'Visits, peak times and engagement',
      actions: ui.button('Export CSV', { icon: 'download', action: 'export' }) + ui.button('Check-in desk', { icon: 'login', kind: 'primary', action: 'desk' })
    }) +
      '<div class="att-filters card"><div class="card-body">' +
      ui.segmented('range', PRESETS, state.preset) +
      '<div class="att-custom"' + (state.preset === 'custom' ? '' : ' hidden') + '>' +
      '<input type="date" class="input input-sm" data-f="from" value="' + state.from + '"><span>to</span>' +
      '<input type="date" class="input input-sm" data-f="to" value="' + state.to + '"></div>' +
      ui.filterSelect('method', 'All methods', ['desk', 'card', 'app', 'kiosk'], state.method) +
      '</div></div>' +
      '<div id="attStats"></div>' +
      '<div class="grid-2">' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Daily visits</h3><span class="muted small" id="attTrendNote"></span></div><div class="card-body"><div id="attTrend"></div></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Busiest times</h3><span class="muted small">Day of week × hour</span></div><div class="card-body"><div id="attHeat"></div></div></section>' +
      '</div>' +
      '<div class="grid-3">' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Peak hours</h3></div><div class="card-body"><div id="attHours"></div></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Visit length</h3></div><div class="card-body"><div id="attLength"></div></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Top visitors</h3></div><div class="card-body flush" id="attTop"></div></section>' +
      '</div>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Members at risk</h3><div class="card-actions">' +
      '<label class="att-risk-label">No visit in <select class="input input-sm" data-f="risk">' +
      ui.optionsHTML([{ value: 7, label: '7+ days' }, { value: 14, label: '14+ days' }, { value: 21, label: '21+ days' }, { value: 30, label: '30+ days' }], state.riskDays) +
      '</select></label>' + ui.button('Create tasks for all', { size: 'sm', icon: 'clipboard', action: 'risk-all' }) + '</div></div>' +
      '<div class="card-body flush"><div id="attRisk"></div></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Check-in log</h3></div><div class="card-body flush"><div id="attLog"></div></div></section>';

    var range, rows;

    function compute() {
      range = rangeFor(state.preset, state.from, state.to);
      rows = store.list('checkins', function (c) {
        if (!c.timestamp) return false;
        var t = new Date(c.timestamp);
        if (t < range.from || t > range.to) return false;
        return !state.method || c.method === state.method;
      });
    }

    function previousPeriodCount() {
      var span = range.to - range.from;
      var pFrom = new Date(range.from.getTime() - span - 1), pTo = new Date(range.from.getTime() - 1);
      return store.count('checkins', function (c) {
        var t = new Date(c.timestamp);
        return t >= pFrom && t <= pTo && (!state.method || c.method === state.method);
      });
    }

    function renderStats() {
      var days = Math.max(1, u.diffDays(range.to, range.from) + 1);
      var uniq = u.uniq(rows.map(function (r) { return r.memberId; })).length;
      var lens = rows.map(visitMinutes).filter(function (x) { return x !== null; });
      var avgLen = lens.length ? u.sumBy(lens, function (x) { return x; }) / lens.length : null;
      var prev = previousPeriodCount();
      var trend = prev ? (rows.length - prev) / prev * 100 : null;
      var active = store.count('members', function (m) { return store.membershipState(m) === 'active'; });
      var engagement = active ? uniq / active * 100 : 0;
      el.querySelector('#attStats').innerHTML = '<div class="stats-grid">' +
        ui.statCard({ label: 'Total visits', value: u.fmtNumber(rows.length), icon: 'login', color: '#4f46e5', trend: trend, trendLabel: 'vs. previous period' }) +
        ui.statCard({ label: 'Avg. per day', value: u.fmtNumber(rows.length / days, 1), icon: 'activity', color: '#0891b2' }) +
        ui.statCard({ label: 'Unique members', value: u.fmtNumber(uniq), icon: 'users', color: '#059669', sub: u.fmtPercent(engagement, 0) + ' of active members' }) +
        ui.statCard({ label: 'Avg. visit length', value: fmtMinutes(avgLen), icon: 'clock', color: '#d97706' }) + '</div>';
    }

    function renderTrend() {
      var days = u.dateRange(range.from, range.to);
      var counts = u.countBy(rows, function (r) { return u.isoDate(r.timestamp); });
      var values = days.map(function (d) { return counts[d] || 0; });
      var draw = function () {
        GM.charts.line(el.querySelector('#attTrend'), {
          labels: days.map(function (d) { return u.fmtDate(d, 'short'); }),
          series: [{ name: 'Visits', values: values, color: '#4f46e5' }],
          area: true, height: 220
        });
      };
      draw();
      cleanups.push(GM.charts.autoResize(el.querySelector('#attTrend'), draw));
      var maxIdx = values.indexOf(Math.max.apply(null, values.concat([0])));
      el.querySelector('#attTrendNote').textContent = values.length && values[maxIdx] ? 'Busiest: ' + u.fmtDate(days[maxIdx], 'short') + ' (' + values[maxIdx] + ')' : '';
    }

    function renderHeat() {
      var s = store.getSettings();
      var open = Math.floor(u.timeToMinutes(s.openTime || '05:00') / 60);
      var close = Math.ceil(u.timeToMinutes(s.closeTime || '23:00') / 60);
      var hours = u.range(Math.max(1, close - open), open);
      var order = s.weekStartsOn === 0 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0];
      var matrix = order.map(function () { return hours.map(function () { return 0; }); });
      rows.forEach(function (r) {
        var t = new Date(r.timestamp);
        var ri = order.indexOf(t.getDay()), ci = hours.indexOf(t.getHours());
        if (ri !== -1 && ci !== -1) matrix[ri][ci]++;
      });
      GM.charts.heatmap(el.querySelector('#attHeat'), {
        rows: order.map(function (d) { return u.DAY_SHORT[d]; }),
        cols: hours.map(function (h) { return h % 3 === 0 ? hourLabel(h) : ''; }),
        values: matrix,
        format: function (v) { return v + ' visits'; }
      });
    }

    function renderHours() {
      var byHour = u.range(24).map(function () { return 0; });
      rows.forEach(function (r) { byHour[new Date(r.timestamp).getHours()]++; });
      var active = u.range(24).filter(function (h) { return byHour[h] > 0; });
      var from = active.length ? active[0] : 6, to = active.length ? active[active.length - 1] : 22;
      var hrs = u.range(to - from + 1, from);
      var draw = function () {
        GM.charts.bar(el.querySelector('#attHours'), {
          labels: hrs.map(hourLabel),
          series: [{ name: 'Visits', values: hrs.map(function (h) { return byHour[h]; }), color: '#0891b2' }],
          height: 200
        });
      };
      draw();
      cleanups.push(GM.charts.autoResize(el.querySelector('#attHours'), draw));
      var top3 = u.sortBy(u.range(24), function (h) { return byHour[h]; }, 'desc').slice(0, 3).filter(function (h) { return byHour[h]; });
      if (top3.length) {
        el.querySelector('#attHours').insertAdjacentHTML('beforeend', '<div class="att-peaks">' + top3.map(function (h, i) {
          return '<span class="chip">#' + (i + 1) + ' ' + u.fmtTime(u.pad(h) + ':00') + ' – ' + u.fmtTime(u.pad((h + 1) % 24) + ':00') + '</span>';
        }).join('') + '</div>');
      }
    }

    function renderLength() {
      var lens = rows.map(visitMinutes).filter(function (x) { return x !== null; });
      var buckets = [
        { label: '< 30 min', test: function (m) { return m < 30; } },
        { label: '30–60 min', test: function (m) { return m >= 30 && m < 60; } },
        { label: '60–90 min', test: function (m) { return m >= 60 && m < 90; } },
        { label: '90+ min', test: function (m) { return m >= 90; } }
      ];
      var colors = ['#94a3b8', '#0891b2', '#4f46e5', '#7c3aed'];
      GM.charts.donut(el.querySelector('#attLength'), {
        items: buckets.map(function (b, i) { return { label: b.label, value: lens.filter(b.test).length, color: colors[i] }; }),
        centerValue: lens.length ? fmtMinutes(u.sumBy(lens, function (x) { return x; }) / lens.length) : '—',
        centerLabel: 'average',
        height: 180
      });
    }

    function renderTop() {
      var counts = u.countBy(rows, 'memberId');
      var top = u.sortBy(Object.keys(counts), function (k) { return counts[k]; }, 'desc').slice(0, 8);
      var box = el.querySelector('#attTop');
      if (!top.length) { box.innerHTML = '<p class="muted pad">No visits in this period.</p>'; return; }
      var max = counts[top[0]];
      box.innerHTML = '<ol class="att-top">' + top.map(function (id) {
        var m = store.get('members', id);
        return '<li>' + ui.personCell(m, null, m ? '#/members/' + id : null) + '<div class="att-top-bar">' + ui.progress(counts[id], max, 'primary') +
          '</div><strong>' + counts[id] + '</strong></li>';
      }).join('') + '</ol>';
    }

    var riskTable = null;
    function renderRisk() {
      var data = atRiskMembers(state.riskDays).map(function (r) {
        return { id: r.member.id, member: r.member, lastVisit: r.lastVisit, daysSince: r.daysSince, name: u.fullName(r.member), phone: r.member.phone, plan: store.planName(r.member.planId) };
      });
      var openTasks = store.list('tasks', function (t) { return !t.done && t.memberId; }).map(function (t) { return t.memberId; });
      var columns = [
        { key: 'name', label: 'Member', render: function (r) { return ui.personCell(r.member, r.plan, '#/members/' + r.id); } },
        { key: 'phone', label: 'Phone' },
        { key: 'lastVisit', label: 'Last visit', render: function (r) { return r.lastVisit ? u.fmtDate(r.lastVisit) + ' <span class="muted">(' + u.relativeTime(r.lastVisit) + ')</span>' : '<span class="muted">Never visited</span>'; } },
        { key: 'daysSince', label: 'Days absent', align: 'right', render: function (r) { return ui.badge(r.daysSince >= 999 ? '—' : r.daysSince + 'd', r.daysSince >= 30 ? 'danger' : r.daysSince >= 21 ? 'warning' : 'neutral'); } },
        { key: 'task', label: '', sortable: false, align: 'right', render: function (r) {
          return openTasks.indexOf(r.id) !== -1 ? ui.badge('Task open', 'info') : ui.button('Follow up', { size: 'sm', icon: 'plus', action: 'risk-task', id: r.id });
        } }
      ];
      if (riskTable) riskTable.update(data);
      else riskTable = ui.table({ el: el.querySelector('#attRisk'), columns: columns, rows: data, pageSize: 8, searchKeys: ['name', 'phone'], empty: 'Great — every active member visited recently.', initialSort: { key: 'daysSince', dir: 'desc' } });
    }

    var logTable = null;
    function renderLog() {
      var data = u.sortBy(rows, 'timestamp', 'desc').map(function (c) {
        var m = store.get('members', c.memberId);
        return { id: c.id, member: m, name: u.fullName(m), timestamp: c.timestamp, checkout: c.checkout, method: c.method, minutes: visitMinutes(c), override: c.override };
      });
      var columns = [
        { key: 'name', label: 'Member', render: function (r) { return ui.personCell(r.member, null, r.member ? '#/members/' + r.member.id : null); } },
        { key: 'timestamp', label: 'Checked in', render: function (r) { return u.fmtDateTime(r.timestamp); } },
        { key: 'checkout', label: 'Checked out', render: function (r) { return r.checkout ? u.fmtTime(new Date(r.checkout)) : ui.badge('In gym', 'success'); } },
        { key: 'minutes', label: 'Duration', align: 'right', render: function (r) { return fmtMinutes(r.minutes); } },
        { key: 'method', label: 'Method', render: function (r) { return u.esc(u.titleCase(r.method || 'desk')) + (r.override ? ' ' + ui.badge('override', 'warning') : ''); } },
        { key: 'actions', label: '', sortable: false, align: 'right', render: function (r) {
          return (r.checkout ? '' : ui.iconButton('logout', { action: 'log-checkout', id: r.id, title: 'Check out' })) +
            ui.iconButton('edit', { action: 'log-edit', id: r.id, title: 'Edit times' }) + ui.iconButton('trash', { action: 'log-delete', id: r.id, title: 'Delete', danger: true });
        } }
      ];
      if (logTable) logTable.update(data);
      else logTable = ui.table({ el: el.querySelector('#attLog'), columns: columns, rows: data, pageSize: 15, searchKeys: ['name', 'method'], empty: 'No check-ins in this period.' });
    }

    function renderAll() {
      cleanups.forEach(function (fn) { fn(); });
      cleanups = [];
      compute();
      renderStats(); renderTrend(); renderHeat(); renderHours(); renderLength(); renderTop(); renderRisk(); renderLog();
    }

    function syncQuery() {
      GM.router.setQuery({ range: state.preset, from: state.preset === 'custom' ? state.from : '', to: state.preset === 'custom' ? state.to : '', method: state.method, risk: state.riskDays !== 14 ? state.riskDays : '' });
    }

    function createTask(memberId, silent) {
      var m = store.get('members', memberId);
      if (!m) return;
      store.insert('tasks', {
        title: 'Re-engage ' + u.fullName(m) + ' (no visit in ' + state.riskDays + '+ days)', dueDate: u.isoDate(u.addDays(new Date(), 2)),
        done: false, priority: 'medium', assignedTo: '', memberId: m.id
      });
      if (!silent) ui.toast('Follow-up task created for ' + u.fullName(m) + '.', 'success');
    }

    function editVisit(id) {
      var c = store.get('checkins', id);
      if (!c) return;
      var t = new Date(c.timestamp);
      var o = c.checkout ? new Date(c.checkout) : null;
      ui.formModal({
        title: 'Edit visit — ' + store.memberName(c.memberId), size: 'sm',
        fields: [
          { name: 'date', label: 'Date', type: 'date', required: true },
          { name: 'in', label: 'Check-in time', type: 'time', required: true, col: 'half' },
          { name: 'out', label: 'Check-out time', type: 'time', col: 'half' },
          { name: 'method', label: 'Method', type: 'select', options: ['desk', 'card', 'app', 'kiosk'], required: true }
        ],
        values: { date: u.isoDate(t), in: u.pad(t.getHours()) + ':' + u.pad(t.getMinutes()), out: o ? u.pad(o.getHours()) + ':' + u.pad(o.getMinutes()) : '', method: c.method || 'desk' },
        onSubmit: function (v) {
          var inD = u.toDate(v.date); inD.setHours(+v.in.split(':')[0], +v.in.split(':')[1], 0, 0);
          var outD = null;
          if (v.out) {
            outD = u.toDate(v.date); outD.setHours(+v.out.split(':')[0], +v.out.split(':')[1], 0, 0);
            if (outD <= inD) return { errors: { out: 'Must be after check-in' } };
          }
          store.update('checkins', c.id, { timestamp: inD.toISOString(), checkout: outD ? outD.toISOString() : null, method: v.method });
          ui.toast('Visit updated.', 'success');
          renderAll();
        }
      });
    }

    function exportCSV() {
      var data = u.sortBy(rows, 'timestamp', 'desc');
      var csv = u.toCSV(data, [
        { key: 'member', label: 'Member', value: function (r) { return store.memberName(r.memberId); } },
        { key: 'memberId', label: 'Member ID' },
        { key: 'date', label: 'Date', value: function (r) { return u.isoDate(r.timestamp); } },
        { key: 'in', label: 'Check-in', value: function (r) { return u.fmtTime(new Date(r.timestamp)); } },
        { key: 'out', label: 'Check-out', value: function (r) { return r.checkout ? u.fmtTime(new Date(r.checkout)) : ''; } },
        { key: 'minutes', label: 'Minutes', value: function (r) { var m = visitMinutes(r); return m === null ? '' : Math.round(m); } },
        { key: 'method', label: 'Method' }
      ]);
      u.download('attendance-' + u.isoDate(range.from) + '-to-' + u.isoDate(range.to) + '.csv', csv, 'text/csv');
      ui.toast('Exported ' + data.length + ' visits.', 'success');
    }

    /* ------------------------------------------------------------ events */
    ui.bindSegmented(el, 'range', function (v) {
      state.preset = v;
      el.querySelector('.att-custom').hidden = v !== 'custom';
      syncQuery(); renderAll();
    });
    el.addEventListener('change', function (e) {
      var f = e.target.getAttribute('data-f');
      var flt = e.target.getAttribute('data-filter');
      if (f === 'from' || f === 'to') { state[f] = e.target.value; if (state.from > state.to) { var t = state.from; state.from = state.to; state.to = t; } }
      else if (f === 'risk') { state.riskDays = parseInt(e.target.value, 10); syncQuery(); renderRisk(); return; }
      else if (flt === 'method') state.method = e.target.value;
      else return;
      syncQuery(); renderAll();
    });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var id = b.getAttribute('data-id');
      switch (b.getAttribute('data-action')) {
        case 'export': exportCSV(); break;
        case 'desk': GM.router.navigate('/checkin'); break;
        case 'risk-task': createTask(id); renderRisk(); break;
        case 'risk-all':
          var openIds = store.list('tasks', function (t) { return !t.done && t.memberId; }).map(function (t) { return t.memberId; });
          var targets = atRiskMembers(state.riskDays).filter(function (r) { return openIds.indexOf(r.member.id) === -1; });
          if (!targets.length) { ui.toast('Every at-risk member already has an open task.', 'info'); return; }
          ui.confirm('Create follow-up tasks for ' + u.pluralize(targets.length, 'member') + '?', { okLabel: 'Create tasks' }).then(function (ok) {
            if (!ok) return;
            targets.forEach(function (r) { createTask(r.member.id, true); });
            ui.toast(targets.length + ' tasks created.', 'success');
            renderRisk();
          });
          break;
        case 'log-checkout': store.update('checkins', id, { checkout: u.nowISO() }); renderAll(); break;
        case 'log-edit': editVisit(id); break;
        case 'log-delete':
          ui.confirm('Delete this visit record?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (ok) { store.remove('checkins', id); ui.toast('Visit deleted.', 'info'); renderAll(); }
          });
          break;
      }
    });

    renderAll();
    return function () { cleanups.forEach(function (fn) { fn(); }); };
  }

  GM.router.register('/attendance', render);
  GM.nav.add({ path: '/attendance', label: 'Attendance', icon: 'clock', section: 'Front Desk', order: 20 });

  GM.attendance = { atRiskMembers: atRiskMembers, visitMinutes: visitMinutes, lastVisitMap: lastVisitMap };
})(window.GM);
