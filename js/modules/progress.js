/* ==========================================================================
   GymFlow - modules/progress.js
   Member progress: body measurements over time, trend charts, goal tracking,
   first-vs-latest comparison and a gym-wide leaderboard.
   Route: /progress            -> overview + leaderboard
          /progress?member=ID  -> a single member's progress
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var METRICS = [
    { key: 'weight', label: 'Weight', unit: 'kg', lowerIsBetter: true, step: 0.1 },
    { key: 'bodyFat', label: 'Body fat', unit: '%', lowerIsBetter: true, step: 0.1 },
    { key: 'chest', label: 'Chest', unit: 'cm', lowerIsBetter: false, step: 0.5 },
    { key: 'waist', label: 'Waist', unit: 'cm', lowerIsBetter: true, step: 0.5 },
    { key: 'hips', label: 'Hips', unit: 'cm', lowerIsBetter: true, step: 0.5 },
    { key: 'arms', label: 'Arms', unit: 'cm', lowerIsBetter: false, step: 0.5 },
    { key: 'thighs', label: 'Thighs', unit: 'cm', lowerIsBetter: false, step: 0.5 },
    { key: 'restingHR', label: 'Resting HR', unit: 'bpm', lowerIsBetter: true, step: 1 }
  ];
  var METRIC = u.indexBy(METRICS, 'key');
  var GOAL_KIND = { active: 'info', achieved: 'success', missed: 'danger', overdue: 'warning' };

  /* --------------------------------------------------------- helpers */
  function measurementsFor(memberId) {
    return u.sortBy(store.list('measurements', function (m) { return m.memberId === memberId; }), 'date');
  }

  function latestValue(rows, key) {
    for (var i = rows.length - 1; i >= 0; i--) {
      var v = rows[i][key];
      if (v !== '' && v !== null && v !== undefined && !isNaN(v)) return Number(v);
    }
    return null;
  }

  function firstValue(rows, key) {
    for (var i = 0; i < rows.length; i++) {
      var v = rows[i][key];
      if (v !== '' && v !== null && v !== undefined && !isNaN(v)) return Number(v);
    }
    return null;
  }

  function fmtMetric(v, key) {
    if (v === null || v === undefined || v === '' || isNaN(v)) return '—';
    var m = METRIC[key];
    return u.fmtNumber(v, m && m.step < 1 ? 1 : 0) + (m ? (m.unit === '%' ? '%' : ' ' + m.unit) : '');
  }

  function goalProgress(g, rows) {
    var current = latestValue(rows || measurementsFor(g.memberId), g.metric);
    var start = Number(g.startValue), target = Number(g.target);
    if (current === null || start === target) return { current: current, pct: current === target ? 100 : 0 };
    var pct = (start - current) / (start - target) * 100;
    return { current: current, pct: u.clamp(Math.round(pct), 0, 100) };
  }

  function goalStatus(g, prog) {
    if (g.status === 'achieved' || g.status === 'missed') return g.status;
    if (prog && prog.pct >= 100) return 'achieved';
    if (g.deadline && u.diffDays(g.deadline, new Date()) < 0) return 'overdue';
    return 'active';
  }

  function changeHTML(first, last, key) {
    if (first === null || last === null) return '<span class="muted">—</span>';
    var diff = u.round(last - first, 1);
    if (!diff) return '<span class="pr-change neutral">No change</span>';
    var good = METRIC[key].lowerIsBetter ? diff < 0 : diff > 0;
    return '<span class="pr-change ' + (good ? 'good' : 'bad') + '">' + icon(diff < 0 ? 'trendingDown' : 'trending', 13) +
      (diff > 0 ? '+' : '') + fmtMetric(diff, key) + '</span>';
  }

  function measurementFields() {
    return [{ name: 'date', label: 'Date', type: 'date', required: true, col: 'half' }]
      .concat(METRICS.map(function (m) {
        return { name: m.key, label: m.label + ' (' + m.unit + ')', type: 'number', min: 0, step: m.step, col: m.key === 'restingHR' ? 'half' : 'third' };
      }))
      .concat([{ name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }]);
  }

  function openMeasurementForm(memberId, rec, onSaved) {
    var prev = measurementsFor(memberId);
    var defaults = { date: u.todayISO() };
    if (!rec && prev.length) {
      // Pre-fill with the latest values so staff only change what moved.
      METRICS.forEach(function (m) { defaults[m.key] = latestValue(prev, m.key); });
    }
    ui.formModal({
      title: (rec ? 'Edit' : 'New') + ' measurement — ' + store.memberName(memberId), size: 'lg',
      fields: measurementFields(),
      values: rec || defaults,
      onSubmit: function (v) {
        var filled = METRICS.filter(function (m) { return v[m.key] !== ''; });
        if (!filled.length) return { errors: { weight: 'Enter at least one measurement' } };
        if (u.diffDays(v.date, new Date()) > 0) return { errors: { date: 'Date cannot be in the future' } };
        v.memberId = memberId;
        if (rec) store.update('measurements', rec.id, v);
        else store.insert('measurements', v);
        ui.toast('Measurement saved', 'success');
        // Auto-mark goals achieved when a new reading crosses the target.
        store.list('goals', function (g) { return g.memberId === memberId && g.status === 'active'; }).forEach(function (g) {
          if (goalProgress(g).pct >= 100) {
            store.update('goals', g.id, { status: 'achieved' });
            store.notify('Goal achieved', store.memberName(memberId) + ' reached “' + g.title + '”.', 'success', '/progress?member=' + memberId);
          }
        });
        if (onSaved) onSaved();
      }
    });
  }

  function openGoalForm(memberId, goal, onSaved) {
    var rows = measurementsFor(memberId);
    ui.formModal({
      title: goal ? 'Edit goal' : 'New goal', size: 'md',
      fields: [
        { name: 'title', label: 'Goal', required: true, placeholder: 'e.g. Lose 5 kg before summer' },
        { name: 'metric', label: 'Measured by', type: 'select', required: true, col: 'half',
          options: METRICS.map(function (m) { return { value: m.key, label: m.label + ' (' + m.unit + ')' }; }) },
        { name: 'deadline', label: 'Deadline', type: 'date', required: true, col: 'half' },
        { name: 'startValue', label: 'Starting value', type: 'number', step: 0.1, required: true, col: 'half', help: 'Defaults to the latest measurement' },
        { name: 'target', label: 'Target value', type: 'number', step: 0.1, required: true, col: 'half' },
        { name: 'status', label: 'Status', type: 'select', required: true, col: 'half',
          options: [{ value: 'active', label: 'Active' }, { value: 'achieved', label: 'Achieved' }, { value: 'missed', label: 'Missed' }] }
      ],
      values: goal || { metric: 'weight', status: 'active', startValue: latestValue(rows, 'weight'), deadline: u.isoDate(u.addDays(new Date(), 90)) },
      onOpen: function (dlg) {
        if (goal) return;
        var metricSel = dlg.querySelector('[name="metric"]');
        var startIn = dlg.querySelector('[name="startValue"]');
        metricSel.addEventListener('change', function () {
          var v = latestValue(rows, metricSel.value);
          startIn.value = v === null ? '' : v;
        });
      },
      onSubmit: function (v) {
        if (v.startValue === v.target) return { errors: { target: 'Target must differ from the starting value' } };
        v.memberId = memberId;
        if (goal) store.update('goals', goal.id, v);
        else store.insert('goals', v);
        ui.toast('Goal saved', 'success');
        if (onSaved) onSaved();
      }
    });
  }

  /* ------------------------------------------------- leaderboard data */
  function leaderboard() {
    var byMember = u.groupBy(store.all('measurements'), 'memberId');
    var since = u.addDays(new Date(), -30).toISOString();
    var visits = u.countBy(store.list('checkins', function (c) { return c.timestamp >= since; }), 'memberId');
    var rows = Object.keys(byMember).map(function (id) {
      var rs = u.sortBy(byMember[id], 'date');
      var w0 = firstValue(rs, 'weight'), w1 = latestValue(rs, 'weight');
      var b0 = firstValue(rs, 'bodyFat'), b1 = latestValue(rs, 'bodyFat');
      var wa0 = firstValue(rs, 'waist'), wa1 = latestValue(rs, 'waist');
      return {
        id: id, member: store.get('members', id), count: rs.length,
        firstDate: rs[0].date, lastDate: rs[rs.length - 1].date,
        weightLossPct: w0 && w1 !== null ? u.round((w0 - w1) / w0 * 100, 1) : null,
        bodyFatDrop: b0 !== null && b1 !== null ? u.round(b0 - b1, 1) : null,
        waistDrop: wa0 !== null && wa1 !== null ? u.round(wa0 - wa1, 1) : null,
        visits30: visits[id] || 0
      };
    }).filter(function (r) { return r.member; });
    var goals = store.all('goals');
    var achieved = u.countBy(goals.filter(function (g) { return goalStatus(g, goalProgress(g)) === 'achieved'; }), 'memberId');
    rows.forEach(function (r) { r.goalsAchieved = achieved[r.id] || 0; });
    return rows;
  }

  /* --------------------------------------------------- overview page */
  function renderOverview(el) {
    var rows = leaderboard();
    var tracked = rows.length;
    var withLoss = rows.filter(function (r) { return r.weightLossPct !== null; });
    var avgLoss = withLoss.length ? u.avgBy(withLoss, 'weightLossPct') : 0;
    var goals = store.all('goals');
    var goalStates = goals.map(function (g) { return goalStatus(g, goalProgress(g)); });
    var achieved = goalStates.filter(function (s) { return s === 'achieved'; }).length;
    var activeGoals = goalStates.filter(function (s) { return s === 'active' || s === 'overdue'; }).length;
    var monthAgo = u.isoDate(u.addDays(new Date(), -30));
    var recent = store.count('measurements', function (m) { return m.date >= monthAgo; });

    el.innerHTML =
      ui.pageHeader({
        title: 'Member Progress', subtitle: 'Body composition, goals and results across the gym',
        actions: ui.button('Export CSV', { icon: 'download', action: 'export' }) + ui.button('Select member', { icon: 'search', kind: 'primary', action: 'pick' })
      }) +
      '<div class="grid-4 stat-strip">' +
      ui.statCard({ label: 'Members tracked', value: tracked, icon: 'users', color: '#4f46e5' }) +
      ui.statCard({ label: 'Avg. weight change', value: (avgLoss > 0 ? '-' : '+') + Math.abs(avgLoss).toFixed(1) + '%', icon: 'trendingDown', color: '#059669' }) +
      ui.statCard({ label: 'Goals achieved', value: achieved + ' / ' + goals.length, sub: activeGoals + ' in progress', icon: 'award', color: '#d97706' }) +
      ui.statCard({ label: 'Check-ups (30 days)', value: recent, icon: 'clipboard', color: '#0891b2' }) +
      '</div>' +
      '<div class="pr-boards grid-3">' +
      board('Most weight lost', 'weightLossPct', function (r) { return r.weightLossPct.toFixed(1) + '%'; }) +
      board('Most body fat dropped', 'bodyFatDrop', function (r) { return r.bodyFatDrop.toFixed(1) + ' pts'; }) +
      board('Most consistent (30 days)', 'visits30', function (r) { return r.visits30 + ' visits'; }) +
      '</div>' +
      '<div class="card"><div class="card-header"><h3 class="card-title">All tracked members</h3></div><div class="pr-all"></div></div>';

    function board(title, key, fmt) {
      var top = u.sortBy(rows.filter(function (r) { return r[key] !== null && r[key] > 0; }), key, 'desc').slice(0, 5);
      return ui.card(title, top.length ? '<ol class="pr-board">' + top.map(function (r, i) {
        return '<li><span class="pr-rank rank-' + (i + 1) + '">' + (i + 1) + '</span>' +
          '<a href="#/progress?member=' + r.id + '" class="pr-board-name">' + ui.avatar(r.member, 28) + '<span>' + u.esc(u.fullName(r.member)) + '</span></a>' +
          '<strong>' + u.esc(fmt(r)) + '</strong></li>';
      }).join('') + '</ol>' : '<p class="muted">Not enough data yet.</p>');
    }

    ui.table({
      el: el.querySelector('.pr-all'), rows: rows, pageSize: 12,
      searchKeys: [function (r) { return u.fullName(r.member); }],
      initialSort: { key: 'lastDate', dir: 'desc' },
      onRowClick: function (r) { GM.router.navigate('/progress', { member: r.id }); },
      columns: [
        { key: 'member', label: 'Member', sortValue: function (r) { return u.fullName(r.member); }, render: function (r) { return ui.personCell(r.member, store.planName(r.member.planId)); } },
        { key: 'count', label: 'Check-ups', align: 'right' },
        { key: 'lastDate', label: 'Last measured', render: function (r) { return u.fmtDate(r.lastDate); } },
        { key: 'weightLossPct', label: 'Weight', align: 'right', render: function (r) { return pctCell(-(r.weightLossPct || 0), true, '%'); } },
        { key: 'bodyFatDrop', label: 'Body fat', align: 'right', render: function (r) { return pctCell(-(r.bodyFatDrop || 0), true, ' pts'); } },
        { key: 'waistDrop', label: 'Waist', align: 'right', render: function (r) { return pctCell(-(r.waistDrop || 0), true, ' cm'); } },
        { key: 'visits30', label: 'Visits (30d)', align: 'right' }
      ]
    });

    el.querySelector('.page-actions').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.getAttribute('data-action') === 'pick') pickMember();
      if (b.getAttribute('data-action') === 'export') exportCSV(store.all('measurements'), 'measurements-all');
    });
  }

  function pctCell(v, lowerIsBetter, suffix) {
    if (!v) return '<span class="muted">—</span>';
    var good = lowerIsBetter ? v < 0 : v > 0;
    return '<span class="pr-change ' + (good ? 'good' : 'bad') + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + suffix + '</span>';
  }

  function pickMember() {
    ui.memberPicker({
      title: 'View progress for…',
      onPick: function (m) { GM.router.navigate('/progress', { member: m.id }); }
    });
  }

  function exportCSV(rows, name) {
    var cols = [
      { key: 'member', label: 'Member', value: function (r) { return store.memberName(r.memberId); } },
      { key: 'date', label: 'Date' }
    ].concat(METRICS.map(function (m) { return { key: m.key, label: m.label + ' (' + m.unit + ')' }; }))
      .concat([{ key: 'notes', label: 'Notes' }]);
    u.download(name + '-' + u.todayISO() + '.csv', u.toCSV(u.sortBy(rows, 'date'), cols), 'text/csv;charset=utf-8');
    ui.toast('Exported ' + rows.length + ' measurements', 'success');
  }

  /* ------------------------------------------------------ member view */
  function renderMember(el, memberId) {
    var member = store.get('members', memberId);
    if (!member) {
      el.innerHTML = ui.emptyState({ icon: 'alert', title: 'Member not found', action: '<a class="btn btn-primary" href="#/progress">Back to progress</a>' });
      return null;
    }
    var chartMetric = 'weight';
    var cleanups = [];

    el.innerHTML =
      ui.pageHeader({
        title: u.fullName(member), back: '/progress',
        subtitle: 'Progress tracking · <a href="#/members/' + member.id + '">View profile</a>', subtitleHTML: true,
        actions: ui.button('Switch member', { icon: 'users', action: 'pick' }) + ui.button('Export', { icon: 'download', action: 'export' }) +
          ui.button('Add goal', { icon: 'flag', action: 'goal' }) + ui.button('New measurement', { icon: 'plus', kind: 'primary', action: 'measure' })
      }) +
      '<div class="pr-compare"></div>' +
      '<div class="pr-main grid-2">' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Trend</h3><div class="card-actions">' +
      ui.segmented('metric', [{ value: 'weight', label: 'Weight' }, { value: 'bodyFat', label: 'Body fat' }, { value: 'waist', label: 'Waist' }, { value: 'restingHR', label: 'HR' }], chartMetric) +
      '</div></div><div class="card-body"><div class="pr-chart"></div></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Goals</h3></div><div class="card-body pr-goals"></div></section>' +
      '</div>' +
      '<div class="card"><div class="card-header"><h3 class="card-title">Measurement history</h3></div><div class="pr-history"></div></div>' +
      '<div class="pr-programs"></div>';

    function render() {
      var rows = measurementsFor(memberId);
      renderCompare(rows);
      renderChart(rows);
      renderGoals(rows);
      renderHistory(rows);
      renderPrograms();
    }

    function renderCompare(rows) {
      var box = el.querySelector('.pr-compare');
      if (!rows.length) {
        box.innerHTML = ui.emptyState({ icon: 'clipboard', title: 'No measurements yet', message: 'Record a baseline assessment to start tracking progress.',
          action: ui.button('Record baseline', { icon: 'plus', kind: 'primary', action: 'measure' }) });
        return;
      }
      var first = rows[0], last = rows[rows.length - 1];
      var span = u.diffDays(last.date, first.date);
      box.innerHTML = '<div class="pr-compare-head"><span>' + icon('calendar', 14) + ' Baseline ' + u.fmtDate(first.date) + '</span>' +
        icon('arrowRight', 14) + '<span>Latest ' + u.fmtDate(last.date) + '</span><span class="muted">(' + rows.length + ' check-ups over ' +
        (span >= 60 ? Math.round(span / 30) + ' months' : span + ' days') + ')</span></div>' +
        '<div class="pr-compare-grid">' + METRICS.map(function (m) {
          var a = firstValue(rows, m.key), b = latestValue(rows, m.key);
          if (a === null && b === null) return '';
          var series = rows.map(function (r) { return Number(r[m.key]); }).filter(function (v) { return !isNaN(v) && v; });
          return '<div class="pr-metric"><div class="pr-metric-label">' + u.esc(m.label) + '</div>' +
            '<div class="pr-metric-value">' + fmtMetric(b, m.key) + '</div>' +
            '<div class="pr-metric-foot">' + changeHTML(a, b, m.key) +
            GM.charts.sparkline(series, { width: 70, height: 22, color: '#4f46e5' }) + '</div></div>';
        }).join('') + '</div>';
    }

    function renderChart(rows) {
      var chartEl = el.querySelector('.pr-chart');
      var pts = rows.filter(function (r) { return r[chartMetric] !== '' && r[chartMetric] !== null && r[chartMetric] !== undefined; });
      if (pts.length < 2) { chartEl.innerHTML = '<div class="chart-empty">Need at least two readings to draw a trend.</div>'; return; }
      var m = METRIC[chartMetric];
      var values = pts.map(function (r) { return Number(r[chartMetric]); });
      var series = [{ name: m.label, values: values, color: '#4f46e5' }];
      var goal = store.list('goals', function (g) { return g.memberId === memberId && g.metric === chartMetric && g.status === 'active'; })[0];
      if (goal) series.push({ name: 'Target', values: values.map(function () { return Number(goal.target); }), color: '#059669' });
      GM.charts.line(el.querySelector('.pr-chart'), {
        labels: pts.map(function (r) { return u.fmtDate(r.date, 'short'); }), series: series, height: 240, area: !goal,
        format: function (v, axis) { return axis ? u.fmtNumber(v, 0) : fmtMetric(v, chartMetric); }
      });
    }

    function renderGoals(rows) {
      var box = el.querySelector('.pr-goals');
      var goals = u.sortBy(store.list('goals', function (g) { return g.memberId === memberId; }), 'deadline');
      box.innerHTML = goals.length ? goals.map(function (g) {
        var prog = goalProgress(g, rows);
        var st = goalStatus(g, prog);
        var daysLeft = u.diffDays(g.deadline, new Date());
        return '<div class="pr-goal" data-id="' + g.id + '"><div class="pr-goal-head"><strong>' + u.esc(g.title) + '</strong>' +
          ui.badge(u.titleCase(st), GOAL_KIND[st]) + '</div>' +
          '<div class="pr-goal-bar">' + ui.progress(prog.pct, 100, st === 'achieved' ? 'success' : st === 'overdue' ? 'warning' : 'primary') + '<span>' + prog.pct + '%</span></div>' +
          '<div class="pr-goal-meta muted">' + u.esc(METRIC[g.metric] ? METRIC[g.metric].label : g.metric) + ': ' + fmtMetric(g.startValue, g.metric) +
          ' → <strong>' + fmtMetric(prog.current, g.metric) + '</strong> → ' + fmtMetric(g.target, g.metric) +
          ' · ' + (st === 'achieved' || st === 'missed' ? 'due ' + u.fmtDate(g.deadline) : daysLeft >= 0 ? daysLeft + ' days left' : Math.abs(daysLeft) + ' days past deadline') + '</div>' +
          '<div class="pr-goal-actions">' +
          (st !== 'achieved' && g.status !== 'achieved' ? ui.button('Mark achieved', { size: 'sm', kind: 'ghost', icon: 'check', action: 'g-achieve', id: g.id }) : '') +
          ui.iconButton('edit', { action: 'g-edit', id: g.id, title: 'Edit goal' }) +
          ui.iconButton('trash', { action: 'g-del', id: g.id, title: 'Delete goal', danger: true }) + '</div></div>';
      }).join('') : '<p class="muted">No goals set. Goals turn measurements into motivation.</p>' +
        ui.button('Add a goal', { icon: 'flag', size: 'sm', action: 'goal' });
    }

    function renderHistory(rows) {
      ui.table({
        el: el.querySelector('.pr-history'), rows: rows.slice().reverse(), pageSize: 10,
        initialSort: { key: 'date', dir: 'desc' },
        empty: 'No measurements recorded',
        columns: [{ key: 'date', label: 'Date', render: function (r) { return u.fmtDate(r.date); } }]
          .concat(['weight', 'bodyFat', 'waist', 'chest', 'hips', 'arms', 'restingHR'].map(function (k) {
            return { key: k, label: METRIC[k].label, align: 'right', render: function (r) { return fmtMetric(r[k], k); } };
          }))
          .concat([
            { key: 'notes', label: 'Notes', sortable: false, render: function (r) { return r.notes ? '<span title="' + u.esc(r.notes) + '">' + u.esc(u.truncate(r.notes, 24)) + '</span>' : ''; } },
            { key: 'actions', label: '', sortable: false, align: 'right', render: function (r) {
              return ui.iconButton('edit', { action: 'm-edit', id: r.id, title: 'Edit' }) + ui.iconButton('trash', { action: 'm-del', id: r.id, title: 'Delete', danger: true });
            } }
          ])
      });
    }

    function renderPrograms() {
      var box = el.querySelector('.pr-programs');
      if (!GM.programs) { box.innerHTML = ''; return; }
      var active = GM.programs.activeFor(memberId);
      box.innerHTML = active.length ? ui.card('Active training programs', active.map(function (a) {
        var p = store.get('programs', a.programId);
        if (!p) return '';
        var pct = GM.programs.completion(a, p);
        return '<a class="pr-program" href="#/programs/' + p.id + '?tab=assignments"><span><strong>' + u.esc(p.name) + '</strong><small class="muted">Started ' +
          u.fmtDate(a.startDate) + '</small></span>' + ui.progress(pct, 100, 'primary') + '<b>' + pct + '%</b></a>';
      }).join('')) : '';
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b || b.closest('.data-table thead')) return;
      var a = b.getAttribute('data-action');
      var bid = b.getAttribute('data-id');
      if (a === 'pick') pickMember();
      else if (a === 'export') exportCSV(measurementsFor(memberId), 'measurements-' + u.slugify(u.fullName(member)));
      else if (a === 'measure') openMeasurementForm(memberId, null, render);
      else if (a === 'goal') openGoalForm(memberId, null, render);
      else if (a === 'm-edit') openMeasurementForm(memberId, store.get('measurements', bid), render);
      else if (a === 'm-del') {
        ui.confirm('Delete this measurement?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (ok) { store.remove('measurements', bid); ui.toast('Measurement deleted', 'success'); render(); }
        });
      }
      else if (a === 'g-edit') openGoalForm(memberId, store.get('goals', bid), render);
      else if (a === 'g-achieve') { store.update('goals', bid, { status: 'achieved' }); ui.toast('Goal marked achieved — nice work!', 'success'); render(); }
      else if (a === 'g-del') {
        ui.confirm('Delete this goal?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (ok) { store.remove('goals', bid); render(); }
        });
      }
    });

    ui.bindSegmented(el, 'metric', function (v) { chartMetric = v; renderChart(measurementsFor(memberId)); });
    render();
    cleanups.push(GM.charts.autoResize(el.querySelector('.pr-chart'), function () { renderChart(measurementsFor(memberId)); }));
    return function () { cleanups.forEach(function (fn) { fn(); }); };
  }

  function route(ctx) {
    if (!GM.training || !GM.training.guard(ctx.el)) return;
    if (ctx.query.member) return renderMember(ctx.el, ctx.query.member);
    renderOverview(ctx.el);
  }

  GM.progress = {
    METRICS: METRICS, measurementsFor: measurementsFor, goalProgress: goalProgress, goalStatus: goalStatus,
    addMeasurement: openMeasurementForm, addGoal: openGoalForm
  };

  GM.router.register('/progress', route);
  GM.nav.add({ path: '/progress', label: 'Member Progress', icon: 'trending', section: 'Growth', order: 50 });
})(window.GM);
