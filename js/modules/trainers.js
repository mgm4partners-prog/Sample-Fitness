/* ==========================================================================
   GymFlow - modules/trainers.js
   Trainer directory, profiles, utilization and earnings estimates.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var SPECIALTY_SUGGESTIONS = ['Strength', 'HIIT', 'Yoga', 'Pilates', 'Cycling', 'Boxing', 'Mobility', 'Nutrition',
    'Rehab', 'Weight loss', 'Powerlifting', 'Aquatics', 'Dance', 'Seniors', 'Prenatal'];

  /* ------------------------------------------------------------ metrics */

  /* Scheduled weekly class minutes for a trainer (active templates only). */
  function weeklyClassMinutes(trainerId) {
    return u.sumBy(store.list('classes', function (c) { return c.trainerId === trainerId && c.active !== false; }), 'durationMin');
  }

  function ptInRange(trainerId, from, to, statuses) {
    var f = u.isoDate(from), t = u.isoDate(to);
    return store.list('ptSessions', function (p) {
      return p.trainerId === trainerId && p.date >= f && p.date <= t && (!statuses || statuses.indexOf(p.status) !== -1);
    });
  }

  /* Count of class occurrences in a date range for a trainer. */
  function classOccurrencesInRange(trainerId, from, to) {
    var out = [];
    store.list('classes', function (c) { return c.trainerId === trainerId && c.active !== false; }).forEach(function (c) {
      GM.classOps.occurrences(c, from, to).forEach(function (d) { out.push({ cls: c, date: d }); });
    });
    return out;
  }

  /* Hours and earnings estimate for a calendar month (classes + completed/scheduled PT). */
  function monthStats(trainer, refDate) {
    var from = u.startOfMonth(refDate || new Date());
    var to = u.endOfMonth(from);
    var occ = classOccurrencesInRange(trainer.id, from, to);
    var classHours = u.sumBy(occ, function (o) { return o.cls.durationMin; }) / 60;
    var pt = ptInRange(trainer.id, from, to, ['completed', 'scheduled']);
    var ptHours = u.sumBy(pt, 'durationMin') / 60;
    var ptRevenue = u.sumBy(pt.filter(function (p) { return p.status === 'completed'; }), 'price');
    var rate = Number(trainer.hourlyRate) || 0;
    return {
      classCount: occ.length, classHours: classHours, ptCount: pt.length, ptHours: ptHours,
      hours: classHours + ptHours, earnings: (classHours + ptHours) * rate, ptRevenue: ptRevenue
    };
  }

  /* Utilization: booked spots vs capacity across classes over the last 4 weeks. */
  function utilization(trainerId) {
    var to = u.addDays(new Date(), -1), from = u.addDays(to, -27);
    var occ = classOccurrencesInRange(trainerId, from, to);
    var cap = u.sumBy(occ, function (o) { return o.cls.capacity; });
    if (!cap) return 0;
    var taken = u.sumBy(occ, function (o) { return GM.classOps.counts(o.cls.id, o.date).taken; });
    return Math.min(100, taken / cap * 100);
  }

  function assignedMembers(trainerId) {
    return store.list('members', function (m) { return m.trainerId === trainerId; });
  }

  /* ---------------------------------------------------------------- form */
  function fields() {
    return [
      { name: 'firstName', label: 'First name', required: true, col: 'half' },
      { name: 'lastName', label: 'Last name', required: true, col: 'half' },
      { name: 'email', label: 'Email', type: 'email', col: 'half' },
      { name: 'phone', label: 'Phone', type: 'tel', col: 'half' },
      { name: 'hourlyRate', label: 'Hourly rate', type: 'number', min: 0, step: 0.5, required: true, col: 'third' },
      { name: 'hireDate', label: 'Hire date', type: 'date', col: 'third' },
      { name: 'color', label: 'Calendar color', type: 'color', col: 'third' },
      { name: 'specialties', label: 'Specialties', type: 'tags', help: 'Comma separated, e.g. ' + SPECIALTY_SUGGESTIONS.slice(0, 4).join(', ') },
      { name: 'bio', label: 'Bio', type: 'textarea', rows: 4 },
      { name: 'active', label: 'Active trainer', type: 'checkbox' }
    ];
  }

  function openForm(trainer, onSaved) {
    var isNew = !trainer;
    ui.formModal({
      title: isNew ? 'Add trainer' : 'Edit trainer',
      fields: fields(),
      size: 'lg',
      values: Object.assign({ active: true, hourlyRate: 35, hireDate: u.todayISO(), color: u.PALETTE[store.count('trainers') % u.PALETTE.length] }, trainer || {}),
      submitLabel: isNew ? 'Add trainer' : 'Save',
      onSubmit: function (v) {
        if (v.email) {
          var dup = store.list('trainers', function (t) { return t.email && t.email.toLowerCase() === v.email.toLowerCase() && (!trainer || t.id !== trainer.id); });
          if (dup.length) return { errors: { email: 'Another trainer uses this email' } };
        }
        v.hourlyRate = Number(v.hourlyRate) || 0;
        var rec = isNew ? store.insert('trainers', v) : store.update('trainers', trainer.id, v);
        ui.toast(isNew ? 'Trainer added' : 'Trainer updated', 'success');
        if (onSaved) onSaved(rec);
      }
    });
  }

  function toggleActive(t, after) {
    if (t.active !== false) {
      var classes = store.count('classes', function (c) { return c.trainerId === t.id && c.active !== false; });
      var upcoming = store.count('ptSessions', function (p) { return p.trainerId === t.id && p.status === 'scheduled' && p.date >= u.todayISO(); });
      var msg = 'Deactivate ' + u.fullName(t) + '?';
      if (classes || upcoming) msg += ' They still have ' + classes + ' active class(es) and ' + upcoming + ' upcoming PT session(s); those will show as needing reassignment.';
      ui.confirm(msg, { okLabel: 'Deactivate', danger: true }).then(function (ok) {
        if (!ok) return;
        store.update('trainers', t.id, { active: false });
        ui.toast('Trainer deactivated', 'success');
        if (after) after();
      });
    } else {
      store.update('trainers', t.id, { active: true });
      ui.toast('Trainer reactivated', 'success');
      if (after) after();
    }
  }

  function reassignClasses(t, after) {
    var list = store.list('classes', function (c) { return c.trainerId === t.id && c.active !== false; });
    if (!list.length) { ui.toast('No active classes to reassign', 'info'); return; }
    var opts = ui.trainerOptions().filter(function (o) { return o.value !== t.id; });
    ui.formModal({
      title: 'Reassign ' + list.length + ' class(es)',
      fields: [{ name: 'to', label: 'New trainer', type: 'select', options: opts, required: true }],
      submitLabel: 'Reassign',
      onSubmit: function (v) {
        list.forEach(function (c) { store.update('classes', c.id, { trainerId: v.to }); });
        ui.toast('Classes reassigned to ' + store.trainerName(v.to), 'success');
        if (after) after();
      }
    });
  }

  /* ========================================================== list page */
  function renderList(ctx) {
    var el = ctx.el;
    var view = ctx.query.view || 'grid';
    var show = ctx.query.show || 'active';
    var term = '';

    function data() {
      return store.list('trainers', function (t) {
        if (show === 'active' && t.active === false) return false;
        if (show === 'inactive' && t.active !== false) return false;
        return u.matchesSearch(t, term, ['firstName', 'lastName', 'email', function (x) { return (x.specialties || []).join(' '); }]);
      });
    }

    var all = store.all('trainers');
    var activeList = all.filter(function (t) { return t.active !== false; });
    var monthTotals = activeList.map(function (t) { return monthStats(t); });
    var payroll = u.sumBy(monthTotals, 'earnings');
    var hours = u.sumBy(monthTotals, 'hours');
    var avgUtil = activeList.length ? u.avgBy(activeList, function (t) { return utilization(t.id); }) : 0;

    el.innerHTML =
      ui.pageHeader({
        title: 'Trainers',
        subtitle: activeList.length + ' active of ' + all.length + ' total',
        actions: ui.button('Export CSV', { icon: 'download', action: 'export' }) + ui.button('Add trainer', { icon: 'plus', kind: 'primary', action: 'new' })
      }) +
      '<div class="stat-grid">' +
      ui.statCard({ label: 'Active trainers', value: activeList.length, icon: 'award', color: '#4f46e5' }) +
      ui.statCard({ label: 'Scheduled hours (month)', value: u.fmtNumber(hours, 1), icon: 'clock', color: '#0891b2' }) +
      ui.statCard({ label: 'Est. payroll (month)', value: u.fmtMoney(payroll, { decimals: 0 }), icon: 'dollar', color: '#d97706' }) +
      ui.statCard({ label: 'Avg class utilization', value: u.fmtPercent(avgUtil, 0), icon: 'pie', color: '#059669' }) +
      '</div>' +
      '<div class="filter-bar">' +
      '<div class="search-box">' + icon('search', 16) + '<input type="search" class="input" id="trainerSearch" placeholder="Search name or specialty…"></div>' +
      ui.segmented('show', [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All' }], show) +
      '<span class="spacer"></span>' +
      ui.segmented('view', [{ value: 'grid', label: 'Cards', icon: 'grid' }, { value: 'table', label: 'Table', icon: 'list' }], view) +
      '</div><div id="trainerBody"></div>';

    var body = el.querySelector('#trainerBody');
    var tbl = null;

    function renderBody() {
      var rows = u.sortBy(data(), function (t) { return u.fullName(t); });
      if (view === 'grid') {
        tbl = null;
        body.innerHTML = rows.length ? '<div class="trainer-grid">' + rows.map(cardHTML).join('') + '</div>' :
          ui.emptyState({ icon: 'award', title: 'No trainers found', action: ui.button('Add trainer', { icon: 'plus', kind: 'primary', action: 'new' }) });
      } else {
        if (!tbl) {
          body.innerHTML = '';
          var holder = u.createEl('div');
          body.appendChild(holder);
          tbl = ui.table({
            el: holder, rows: rows, pageSize: 20,
            onRowClick: function (r) { GM.router.navigate('/trainers/' + r.id); },
            initialSort: { key: 'name', dir: 'asc' },
            columns: [
              { key: 'name', label: 'Trainer', sortValue: function (t) { return u.fullName(t); }, render: function (t) { return ui.personCell(t, t.email); } },
              { key: 'specialties', label: 'Specialties', sortable: false, render: function (t) { return specialtyChips(t, 3); } },
              { key: 'classes', label: 'Classes/wk', align: 'right', sortValue: function (t) { return store.count('classes', function (c) { return c.trainerId === t.id && c.active !== false; }); },
                render: function (t) { return String(store.count('classes', function (c) { return c.trainerId === t.id && c.active !== false; })); } },
              { key: 'members', label: 'Clients', align: 'right', sortValue: function (t) { return assignedMembers(t.id).length; }, render: function (t) { return String(assignedMembers(t.id).length); } },
              { key: 'util', label: 'Utilization', sortValue: function (t) { return utilization(t.id); }, render: function (t) {
                var v = utilization(t.id); return '<div class="fill-cell">' + ui.progress(v, 100, 'primary') + '<span>' + Math.round(v) + '%</span></div>';
              } },
              { key: 'hourlyRate', label: 'Rate', align: 'right', render: function (t) { return u.fmtMoney(t.hourlyRate) + '/h'; } },
              { key: 'active', label: 'Status', render: function (t) { return ui.statusBadge(t.active === false ? 'inactive' : 'active'); } }
            ]
          });
        } else tbl.update(rows);
      }
    }

    function cardHTML(t) {
      var ms = monthStats(t);
      var util = utilization(t.id);
      var classes = store.count('classes', function (c) { return c.trainerId === t.id && c.active !== false; });
      return '<a class="trainer-card' + (t.active === false ? ' inactive' : '') + '" href="#/trainers/' + t.id + '" style="--accent:' + (t.color || u.colorFor(t.id)) + '">' +
        '<div class="trainer-card-top">' + ui.avatar(t, 56) +
        '<div><h3>' + u.esc(u.fullName(t)) + '</h3><p class="muted small">' + u.esc(t.email || 'No email') + '</p>' +
        (t.active === false ? ui.badge('Inactive', 'neutral') : '') + '</div></div>' +
        '<div class="chips">' + specialtyChips(t, 4) + '</div>' +
        '<div class="trainer-card-stats">' +
        '<div><b>' + classes + '</b><small>classes/wk</small></div>' +
        '<div><b>' + assignedMembers(t.id).length + '</b><small>clients</small></div>' +
        '<div><b>' + u.fmtNumber(ms.hours, 0) + 'h</b><small>this month</small></div>' +
        '<div>' + GM.charts.ring(util, { size: 44, stroke: 5, color: t.color || '#4f46e5' }) + '<small>util.</small></div>' +
        '</div></a>';
    }

    el.querySelector('#trainerSearch').addEventListener('input', u.debounce(function (e) { term = e.target.value.trim(); renderBody(); }, 150));
    ui.bindSegmented(el, 'show', function (v) { show = v; GM.router.setQuery({ show: v }); renderBody(); });
    ui.bindSegmented(el, 'view', function (v) { view = v; tbl = null; GM.router.setQuery({ view: v }); renderBody(); });

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'new') openForm(null, function (rec) { GM.router.navigate('/trainers/' + rec.id); });
      if (a === 'export') {
        u.download('trainers-' + u.todayISO() + '.csv', u.toCSV(data(), [
          { key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' },
          { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' },
          { key: 'specialties', label: 'Specialties' }, { key: 'hourlyRate', label: 'Hourly rate' },
          { key: 'hireDate', label: 'Hire date' },
          { key: 'hours', label: 'Hours this month', value: function (t) { return u.round(monthStats(t).hours, 1); } },
          { key: 'earn', label: 'Est. earnings this month', value: function (t) { return u.round(monthStats(t).earnings, 2); } },
          { key: 'active', label: 'Active', value: function (t) { return t.active === false ? 'no' : 'yes'; } }
        ]), 'text/csv');
      }
    });

    renderBody();
  }

  function specialtyChips(t, max) {
    var list = t.specialties || [];
    if (!list.length) return '<span class="muted small">No specialties</span>';
    var shown = list.slice(0, max || list.length);
    return shown.map(function (s) { return '<span class="chip">' + u.esc(s) + '</span>'; }).join('') +
      (list.length > shown.length ? '<span class="chip chip-more">+' + (list.length - shown.length) + '</span>' : '');
  }

  /* ======================================================= profile page */
  function renderProfile(ctx) {
    var el = ctx.el;
    var t = store.get('trainers', ctx.params.id);
    if (!t) {
      el.innerHTML = ui.emptyState({ icon: 'award', title: 'Trainer not found', action: '<a class="btn btn-primary" href="#/trainers">Back to trainers</a>' });
      return;
    }
    var monthRef = u.startOfMonth(new Date());
    var activeTab = ctx.query.tab || 'overview';
    var cleanups = [];

    function render() {
      t = store.get('trainers', t.id);
      var ms = monthStats(t, monthRef);
      var util = utilization(t.id);
      var classes = store.list('classes', function (c) { return c.trainerId === t.id; });
      var members = assignedMembers(t.id);
      var upcomingPt = store.list('ptSessions', function (p) { return p.trainerId === t.id && p.status === 'scheduled' && p.date >= u.todayISO(); });

      el.innerHTML =
        ui.pageHeader({
          title: u.fullName(t), back: '/trainers',
          subtitle: (t.specialties || []).join(' · ') || 'Trainer',
          actions: ui.button('Book PT', { icon: 'target', action: 'pt' }) +
            ui.button('Reassign classes', { icon: 'refresh', action: 'reassign' }) +
            ui.button(t.active === false ? 'Reactivate' : 'Deactivate', { icon: t.active === false ? 'play' : 'pause', action: 'toggle' }) +
            ui.button('Edit', { icon: 'edit', kind: 'primary', action: 'edit' })
        }) +
        '<div class="profile-hero" style="--accent:' + (t.color || u.colorFor(t.id)) + '">' + ui.avatar(t, 72) +
        '<div class="profile-hero-text"><h2>' + u.esc(u.fullName(t)) + ' ' + ui.statusBadge(t.active === false ? 'inactive' : 'active') + '</h2>' +
        '<div class="profile-contact">' +
        (t.email ? '<span>' + icon('mail', 14) + u.esc(t.email) + '</span>' : '') +
        (t.phone ? '<span>' + icon('phone', 14) + u.esc(t.phone) + '</span>' : '') +
        (t.hireDate ? '<span>' + icon('calendar', 14) + 'Since ' + u.fmtDate(t.hireDate) + '</span>' : '') +
        '<span>' + icon('dollar', 14) + u.fmtMoney(t.hourlyRate) + '/hour</span></div>' +
        '<div class="chips">' + specialtyChips(t) + '</div></div>' +
        '<div class="profile-hero-ring">' + GM.charts.ring(util, { size: 84, stroke: 8, color: t.color || '#4f46e5' }) + '<small>Class utilization (4 wks)</small></div></div>' +
        '<div class="month-switch">' +
        '<button class="icon-btn" data-action="prevMonth" aria-label="Previous month">' + icon('chevronLeft', 16) + '</button>' +
        '<strong>' + u.fmtDate(monthRef, 'month') + '</strong>' +
        '<button class="icon-btn" data-action="nextMonth" aria-label="Next month">' + icon('chevronRight', 16) + '</button></div>' +
        '<div class="stat-grid">' +
        ui.statCard({ label: 'Classes this month', value: ms.classCount, sub: u.fmtNumber(ms.classHours, 1) + ' h', icon: 'activity', color: '#4f46e5' }) +
        ui.statCard({ label: 'PT sessions', value: ms.ptCount, sub: u.fmtNumber(ms.ptHours, 1) + ' h', icon: 'target', color: '#7c3aed' }) +
        ui.statCard({ label: 'Est. earnings', value: u.fmtMoney(ms.earnings, { decimals: 0 }), sub: u.fmtNumber(ms.hours, 1) + ' h × ' + u.fmtMoney(t.hourlyRate), icon: 'dollar', color: '#d97706' }) +
        ui.statCard({ label: 'PT revenue', value: u.fmtMoney(ms.ptRevenue, { decimals: 0 }), icon: 'trending', color: '#059669' }) +
        '</div><div id="trainerTabs"></div>';

      var tabsEl = el.querySelector('#trainerTabs');
      ui.tabs(tabsEl, [
        { id: 'overview', label: 'Overview', render: renderOverview },
        { id: 'classes', label: 'Classes', count: classes.length, render: function (p) { renderClassesTab(p, classes); } },
        { id: 'pt', label: 'PT sessions', count: upcomingPt.length, render: renderPtTab },
        { id: 'clients', label: 'Clients', count: members.length, render: function (p) { renderClientsTab(p, members); } },
        { id: 'availability', label: 'Weekly availability', render: renderAvailability }
      ], activeTab, function (id) { activeTab = id; GM.router.setQuery({ tab: id }); });
    }

    function renderOverview(panel) {
      var months = u.lastNMonths(6, monthRef);
      var hoursSeries = months.map(function (mk) {
        var p = mk.split('-');
        return u.round(monthStats(t, new Date(+p[0], +p[1] - 1, 1)).hours, 1);
      });
      var earnSeries = hoursSeries.map(function (h) { return u.round(h * (Number(t.hourlyRate) || 0), 0); });
      panel.innerHTML = '<div class="detail-grid"><div class="detail-main">' +
        ui.card('Hours & earnings (6 months)', '<div id="trainerChart" class="chart-box"></div>') +
        ui.card('Bio', t.bio ? '<p class="bio">' + u.esc(t.bio).replace(/\n/g, '<br>') + '</p>' : '<p class="muted">No bio yet.</p>') +
        '</div><div class="detail-side">' +
        ui.card('Next up', nextUpHTML(), { flush: true }) +
        '</div></div>';
      var box = panel.querySelector('#trainerChart');
      var labels = months.map(function (mk) { var p = mk.split('-'); return u.MONTH_SHORT[+p[1] - 1]; });
      var draw = function () {
        GM.charts.bar(box, {
          labels: labels, height: 220, legend: true,
          series: [{ name: 'Hours', values: hoursSeries, color: t.color || '#4f46e5' }, { name: 'Earnings', values: earnSeries, color: '#d97706' }]
        });
      };
      draw();
      cleanups.push(GM.charts.autoResize(box, draw));
    }

    function nextUpHTML() {
      var from = new Date(), to = u.addDays(from, 6);
      var items = classOccurrencesInRange(t.id, from, to).map(function (o) {
        return { date: o.date, time: o.cls.startTime, title: o.cls.name, sub: o.cls.room, href: '#/classes/' + o.cls.id + '?date=' + o.date, kind: 'class', color: GM.classOps.classColor(o.cls) };
      }).concat(ptInRange(t.id, from, to, ['scheduled']).map(function (p) {
        return { date: p.date, time: p.time, title: 'PT · ' + store.memberName(p.memberId), sub: p.durationMin + ' min', href: '#/pt', kind: 'pt', color: '#7c3aed' };
      }));
      var now = u.todayISO() + ' ' + u.minutesToTime(new Date().getHours() * 60 + new Date().getMinutes());
      items = u.sortBy(items.filter(function (i) { return i.date + ' ' + i.time >= now; }), function (i) { return i.date + ' ' + i.time; }).slice(0, 8);
      if (!items.length) return '<p class="muted pad">Nothing scheduled in the next 7 days.</p>';
      return '<ul class="agenda-mini">' + items.map(function (i) {
        return '<li><a href="' + i.href + '"><span class="agenda-bar" style="background:' + i.color + '"></span>' +
          '<span class="agenda-when"><b>' + u.fmtDate(i.date, 'short') + '</b><small>' + u.fmtTime(i.time) + '</small></span>' +
          '<span class="agenda-what"><b>' + u.esc(i.title) + '</b><small>' + u.esc(i.sub) + '</small></span></a></li>';
      }).join('') + '</ul>';
    }

    function renderClassesTab(panel, classes) {
      if (!classes.length) {
        panel.innerHTML = ui.emptyState({ icon: 'activity', title: 'No classes assigned', action: '<a class="btn btn-primary" href="#/classes">Go to classes</a>' });
        return;
      }
      var holder = u.createEl('div');
      panel.appendChild(holder);
      ui.table({
        el: holder, rows: classes, pageSize: 20,
        initialSort: { key: 'dayOfWeek', dir: 'asc' },
        onRowClick: function (r) { GM.router.navigate('/classes/' + r.id); },
        columns: [
          { key: 'name', label: 'Class', render: function (c) { return '<span class="class-swatch" style="background:' + GM.classOps.classColor(c) + '"></span> <strong>' + u.esc(c.name) + '</strong>'; } },
          { key: 'dayOfWeek', label: 'When', sortValue: function (c) { return ((Number(c.dayOfWeek) + 6) % 7) * 1440 + u.timeToMinutes(c.startTime); },
            render: function (c) { return u.DAY_SHORT[c.dayOfWeek] + ' ' + u.fmtTime(c.startTime); } },
          { key: 'room', label: 'Room' },
          { key: 'capacity', label: 'Capacity', align: 'right' },
          { key: 'fill', label: 'Fill (4 wk)', sortValue: function (c) { return GM.classOps.fillRate(c, 4); },
            render: function (c) { return Math.round(GM.classOps.fillRate(c, 4)) + '%'; } },
          { key: 'active', label: 'Status', render: function (c) { return ui.statusBadge(c.active === false ? 'inactive' : 'active'); } }
        ]
      });
    }

    function renderPtTab(panel) {
      var list = u.sortBy(store.list('ptSessions', function (p) { return p.trainerId === t.id; }), function (p) { return p.date + p.time; }, 'desc');
      panel.innerHTML = '<div class="tab-actions">' + ui.button('Book PT session', { icon: 'plus', kind: 'primary', size: 'sm', action: 'pt' }) + '</div><div id="ptHolder"></div>';
      ui.table({
        el: panel.querySelector('#ptHolder'), rows: list, pageSize: 15,
        empty: 'No PT sessions yet',
        columns: [
          { key: 'date', label: 'Date', sortValue: function (p) { return p.date + p.time; }, render: function (p) { return u.fmtDate(p.date) + '<div class="muted small">' + u.fmtTime(p.time) + '</div>'; } },
          { key: 'memberId', label: 'Client', sortValue: function (p) { return store.memberName(p.memberId); },
            render: function (p) { var m = store.get('members', p.memberId); return ui.personCell(m, null, m ? '#/members/' + m.id : null); } },
          { key: 'durationMin', label: 'Length', render: function (p) { return p.durationMin + ' min'; } },
          { key: 'price', label: 'Price', align: 'right', render: function (p) { return u.fmtMoney(p.price); } },
          { key: 'status', label: 'Status', render: function (p) { return ui.statusBadge(p.status); } }
        ]
      });
    }

    function renderClientsTab(panel, members) {
      if (!members.length) { panel.innerHTML = ui.emptyState({ icon: 'users', title: 'No assigned clients', message: 'Assign this trainer on a member profile.' }); return; }
      var holder = u.createEl('div');
      panel.appendChild(holder);
      ui.table({
        el: holder, rows: members, pageSize: 15,
        searchKeys: ['firstName', 'lastName', 'email'],
        onRowClick: function (r) { GM.router.navigate('/members/' + r.id); },
        columns: [
          { key: 'name', label: 'Member', sortValue: function (m) { return u.fullName(m); }, render: function (m) { return ui.personCell(m, m.email); } },
          { key: 'planId', label: 'Plan', sortValue: function (m) { return store.planName(m.planId); }, render: function (m) { return u.esc(store.planName(m.planId)); } },
          { key: 'last', label: 'Last visit', sortValue: function (m) { return lastVisit(m.id) || ''; }, render: function (m) { var lv = lastVisit(m.id); return lv ? u.relativeTime(lv) : '<span class="muted">Never</span>'; } },
          { key: 'pt', label: 'PT sessions', align: 'right', sortValue: function (m) { return ptCount(m.id); }, render: function (m) { return String(ptCount(m.id)); } },
          { key: 'status', label: 'Status', render: function (m) { return ui.statusBadge(store.membershipState(m)); } }
        ]
      });
      function ptCount(mid) { return store.count('ptSessions', function (p) { return p.trainerId === t.id && p.memberId === mid && p.status === 'completed'; }); }
    }

    function lastVisit(memberId) {
      var last = null;
      store.all('checkins').forEach(function (c) { if (c.memberId === memberId && (!last || c.timestamp > last)) last = c.timestamp; });
      return last;
    }

    /* Weekly availability: show busy blocks per weekday from classes + recurring PT this week. */
    function renderAvailability(panel) {
      var s = store.getSettings();
      var open = u.timeToMinutes(s.openTime || '05:00'), close = u.timeToMinutes(s.closeTime || '23:00');
      var weekStart = u.startOfWeek(new Date(), s.weekStartsOn);
      var days = u.range(7).map(function (i) { return u.addDays(weekStart, i); });
      var span = Math.max(60, close - open);
      var hourMarks = [];
      for (var m = Math.ceil(open / 60) * 60; m <= close; m += 120) hourMarks.push(m);

      var html = '<p class="muted">Busy time this week (' + u.fmtDate(days[0], 'short') + ' – ' + u.fmtDate(days[6], 'short') + '). Gaps between ' +
        u.fmtTime(s.openTime) + ' and ' + u.fmtTime(s.closeTime) + ' are open for PT.</p>' +
        '<div class="avail"><div class="avail-scale">' + hourMarks.map(function (hm) {
          return '<span style="left:' + ((hm - open) / span * 100) + '%">' + u.fmtTime(u.minutesToTime(hm)).replace(':00', '') + '</span>';
        }).join('') + '</div>';
      var totalFree = 0;
      days.forEach(function (d) {
        var iso = u.isoDate(d);
        var blocks = store.list('classes', function (c) { return c.trainerId === t.id && c.active !== false && Number(c.dayOfWeek) === d.getDay(); })
          .map(function (c) { return { start: u.timeToMinutes(c.startTime), end: u.timeToMinutes(c.startTime) + Number(c.durationMin), label: c.name, color: GM.classOps.classColor(c) }; })
          .concat(store.list('ptSessions', function (p) { return p.trainerId === t.id && p.date === iso && p.status !== 'cancelled'; })
            .map(function (p) { return { start: u.timeToMinutes(p.time), end: u.timeToMinutes(p.time) + Number(p.durationMin), label: 'PT ' + store.memberName(p.memberId), color: '#7c3aed' }; }));
        var busy = mergeIntervals(blocks.map(function (b) { return [Math.max(open, b.start), Math.min(close, b.end)]; }).filter(function (x) { return x[1] > x[0]; }));
        var busyMin = u.sumBy(busy, function (x) { return x[1] - x[0]; });
        totalFree += span - busyMin;
        html += '<div class="avail-row' + (u.sameDay(d, new Date()) ? ' today' : '') + '"><span class="avail-day">' + u.DAY_SHORT[d.getDay()] + ' <small>' + d.getDate() + '</small></span>' +
          '<div class="avail-track">' + blocks.map(function (b) {
            var l = (Math.max(open, b.start) - open) / span * 100;
            var w = (Math.min(close, b.end) - Math.max(open, b.start)) / span * 100;
            if (w <= 0) return '';
            return '<span class="avail-block" style="left:' + l + '%;width:' + w + '%;background:' + b.color + '" title="' + u.esc(b.label + ' ' + u.fmtTime(u.minutesToTime(b.start)) + '–' + u.fmtTime(u.minutesToTime(b.end))) + '"></span>';
          }).join('') + '</div><span class="avail-free">' + u.fmtNumber((span - busyMin) / 60, 1) + 'h free</span></div>';
      });
      html += '</div><p class="muted small">Total open time this week: ' + u.fmtNumber(totalFree / 60, 1) + ' hours.</p>';
      panel.innerHTML = html;
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      switch (b.getAttribute('data-action')) {
        case 'edit': openForm(t, render); break;
        case 'toggle': toggleActive(t, render); break;
        case 'reassign': reassignClasses(t, render); break;
        case 'pt':
          if (GM.pt && GM.pt.openBookingForm) GM.pt.openBookingForm({ trainerId: t.id }, render);
          else GM.router.navigate('/pt');
          break;
        case 'prevMonth': monthRef = u.addMonths(monthRef, -1); render(); break;
        case 'nextMonth': monthRef = u.addMonths(monthRef, 1); render(); break;
      }
    });

    render();
    return function () { cleanups.forEach(function (fn) { if (fn) fn(); }); };
  }

  function mergeIntervals(list) {
    var sorted = list.slice().sort(function (a, b) { return a[0] - b[0]; });
    var out = [];
    sorted.forEach(function (iv) {
      var last = out[out.length - 1];
      if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
      else out.push([iv[0], iv[1]]);
    });
    return out;
  }

  GM.trainers = { monthStats: monthStats, utilization: utilization, openForm: openForm };

  GM.router.register('/trainers', renderList);
  GM.router.register('/trainers/:id', renderProfile);
  GM.nav.add({ path: '/trainers', label: 'Trainers', icon: 'award', section: 'People', order: 20 });
})(window.GM);
