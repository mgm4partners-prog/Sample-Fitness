/* ==========================================================================
   GymFlow - modules/equipment.js
   Asset register, service scheduling, maintenance log and depreciation.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var STATUSES = [
    { value: 'operational', label: 'Operational' },
    { value: 'maintenance', label: 'In maintenance' },
    { value: 'out-of-order', label: 'Out of order' },
    { value: 'retired', label: 'Retired' }
  ];
  var STATUS_COLORS = { operational: '#059669', maintenance: '#d97706', 'out-of-order': '#dc2626', retired: '#64748b' };
  var MAINT_TYPES = [
    { value: 'inspection', label: 'Inspection' },
    { value: 'service', label: 'Service' },
    { value: 'repair', label: 'Repair' },
    { value: 'replacement', label: 'Part replacement' }
  ];
  var DEPRECIATION_YEARS = 5;
  var DEFAULT_SERVICE_INTERVAL = 90;

  GM.nav.add({
    path: '/equipment', label: 'Equipment', icon: 'tool', section: 'Operations', order: 20,
    badge: function () {
      var n = store.count('equipment', function (e) { return e.status === 'out-of-order'; });
      return n || '';
    }
  });

  /* ----------------------------------------------------------- helpers */
  function settings() { return store.getSettings(); }

  function serviceState(e) {
    if (e.status === 'retired') return { key: 'retired', label: 'Retired', kind: 'neutral', days: null };
    if (!e.nextService) return { key: 'unscheduled', label: 'Not scheduled', kind: 'neutral', days: null };
    var d = u.diffDays(e.nextService, new Date());
    if (d < 0) return { key: 'overdue', label: 'Overdue ' + Math.abs(d) + 'd', kind: 'danger', days: d };
    if (d === 0) return { key: 'today', label: 'Due today', kind: 'warning', days: d };
    if (d <= 7) return { key: 'due', label: 'Due in ' + d + 'd', kind: 'warning', days: d };
    if (d <= 30) return { key: 'soon', label: 'In ' + d + ' days', kind: 'info', days: d };
    return { key: 'ok', label: u.fmtDate(e.nextService), kind: 'success', days: d };
  }

  function isDue(e) {
    var s = serviceState(e);
    return s.key === 'overdue' || s.key === 'today' || s.key === 'due';
  }

  function depreciation(e, asOf) {
    var cost = Number(e.cost) || 0;
    if (!cost || !e.purchaseDate) return { cost: cost, accumulated: 0, bookValue: cost, pct: 0, annual: cost / DEPRECIATION_YEARS };
    var years = u.diffDays(asOf || new Date(), e.purchaseDate) / 365.25;
    years = u.clamp(years, 0, DEPRECIATION_YEARS);
    var annual = cost / DEPRECIATION_YEARS;
    var accumulated = annual * years;
    if (e.status === 'retired') accumulated = cost;
    return {
      cost: cost,
      annual: annual,
      accumulated: accumulated,
      bookValue: Math.max(0, cost - accumulated),
      pct: cost ? accumulated / cost * 100 : 0,
      ageYears: years
    };
  }

  function maintenanceFor(equipmentId) {
    return u.sortBy(store.list('maintenance', function (m) { return m.equipmentId === equipmentId; }), 'date', 'desc');
  }

  function maintenanceCost(equipmentId) {
    return u.sumBy(maintenanceFor(equipmentId), 'cost');
  }

  function locations() {
    var rooms = settings().rooms || [];
    var used = store.all('equipment').map(function (e) { return e.location; }).filter(Boolean);
    return u.uniq(rooms.concat(used)).sort();
  }

  function categories() {
    var cats = settings().equipmentCategories || [];
    var used = store.all('equipment').map(function (e) { return e.category; }).filter(Boolean);
    return u.uniq(cats.concat(used));
  }

  function equipmentFields() {
    return [
      { type: 'section', label: 'Asset' },
      { name: 'name', label: 'Name', required: true, col: 'half', placeholder: 'e.g. Treadmill T-200' },
      { name: 'category', label: 'Category', type: 'select', options: categories(), required: true, col: 'half' },
      { name: 'serial', label: 'Serial number', col: 'half' },
      { name: 'location', label: 'Location', type: 'select', options: locations(), col: 'half' },
      { name: 'status', label: 'Status', type: 'select', options: STATUSES, required: true, col: 'half', default: 'operational' },
      { name: 'serviceInterval', label: 'Service interval (days)', type: 'number', min: 7, max: 730, col: 'half', default: DEFAULT_SERVICE_INTERVAL },
      { type: 'section', label: 'Purchase & service' },
      { name: 'purchaseDate', label: 'Purchase date', type: 'date', col: 'third' },
      { name: 'cost', label: 'Purchase cost', type: 'number', min: 0, step: '0.01', col: 'third' },
      { name: 'warrantyUntil', label: 'Warranty until', type: 'date', col: 'third' },
      { name: 'lastService', label: 'Last service', type: 'date', col: 'half' },
      { name: 'nextService', label: 'Next service', type: 'date', col: 'half', help: 'Leave empty to compute from last service + interval.' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 3 }
    ];
  }

  function openEquipmentForm(existing, onDone) {
    ui.formModal({
      title: existing ? 'Edit ' + existing.name : 'Add equipment',
      size: 'lg',
      fields: equipmentFields(),
      values: existing || { status: 'operational', serviceInterval: DEFAULT_SERVICE_INTERVAL, purchaseDate: u.todayISO() },
      submitLabel: existing ? 'Save changes' : 'Add equipment',
      onSubmit: function (v) {
        if (v.cost === '') v.cost = 0;
        if (v.serviceInterval === '') v.serviceInterval = DEFAULT_SERVICE_INTERVAL;
        if (!v.nextService && v.lastService) {
          v.nextService = u.isoDate(u.addDays(v.lastService, v.serviceInterval || DEFAULT_SERVICE_INTERVAL));
        }
        if (v.serial) {
          var dupe = store.list('equipment', function (e) {
            return e.serial && e.serial.toLowerCase() === v.serial.toLowerCase() && (!existing || e.id !== existing.id);
          })[0];
          if (dupe) return { errors: { serial: 'Serial already used by ' + dupe.name } };
        }
        var rec;
        if (existing) {
          rec = store.update('equipment', existing.id, v);
          ui.toast('Equipment updated', 'success');
        } else {
          rec = store.insert('equipment', v);
          ui.toast(v.name + ' added to register', 'success');
        }
        if (onDone) onDone(rec);
      }
    });
  }

  function openMaintenanceForm(equipment, existing, onDone) {
    var fields = [
      { name: 'date', label: 'Date', type: 'date', required: true, col: 'half' },
      { name: 'type', label: 'Type', type: 'select', options: MAINT_TYPES, required: true, col: 'half' },
      { name: 'technician', label: 'Technician / vendor', col: 'half', placeholder: 'e.g. In-house' },
      { name: 'cost', label: 'Cost', type: 'number', min: 0, step: '0.01', col: 'half' },
      { name: 'status', label: 'Work status', type: 'select', required: true, col: 'half', options: [
        { value: 'completed', label: 'Completed' }, { value: 'scheduled', label: 'Scheduled' }, { value: 'pending', label: 'Waiting for parts' }
      ] },
      { name: 'resultStatus', label: 'Equipment status after', type: 'select', options: STATUSES, required: true, col: 'half' },
      { name: 'notes', label: 'Work notes', type: 'textarea', rows: 3 },
      { name: 'scheduleNext', label: 'Schedule next service automatically (last + interval)', type: 'checkbox' }
    ];
    var values = existing ? Object.assign({ resultStatus: equipment.status, scheduleNext: false }, existing) : {
      date: u.todayISO(), type: 'service', status: 'completed', resultStatus: 'operational', scheduleNext: true, cost: 0
    };
    ui.formModal({
      title: (existing ? 'Edit maintenance — ' : 'Log maintenance — ') + equipment.name,
      fields: fields,
      values: values,
      submitLabel: existing ? 'Save' : 'Log work',
      onSubmit: function (v) {
        var rec = {
          equipmentId: equipment.id, date: v.date, type: v.type, technician: v.technician,
          cost: v.cost === '' ? 0 : v.cost, status: v.status, notes: v.notes
        };
        if (existing) store.update('maintenance', existing.id, rec);
        else store.insert('maintenance', rec);

        var patch = { status: v.resultStatus };
        if (v.status === 'completed') {
          var latest = maintenanceFor(equipment.id).filter(function (m) { return m.status === 'completed'; })[0];
          patch.lastService = latest ? latest.date : v.date;
          if (v.scheduleNext) {
            patch.nextService = u.isoDate(u.addDays(patch.lastService, Number(equipment.serviceInterval) || DEFAULT_SERVICE_INTERVAL));
          }
        } else if (v.status === 'scheduled') {
          patch.nextService = v.date;
        }
        store.update('equipment', equipment.id, patch);
        if (v.resultStatus === 'out-of-order' && equipment.status !== 'out-of-order') {
          store.notify('Equipment out of order', equipment.name + ' (' + (equipment.location || 'no location') + ') was marked out of order.', 'danger', '/equipment');
        }
        ui.toast('Maintenance logged', 'success');
        if (onDone) onDone();
      }
    });
  }

  /* -------------------------------------------------------- detail modal */
  function openDetail(id, onChange) {
    var e = store.get('equipment', id);
    if (!e) return;
    var body = u.createEl('div', { class: 'eq-detail' });
    var m = ui.modal({
      title: e.name, size: 'lg', body: body,
      actions: [
        { label: 'Delete', kind: 'ghost', icon: 'trash', onClick: function (close) {
          ui.confirm('Delete ' + e.name + ' and its maintenance history?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (!ok) return;
            store.removeWhere('maintenance', function (r) { return r.equipmentId === e.id; });
            store.remove('equipment', e.id);
            ui.toast('Equipment deleted', 'success');
            close();
            if (onChange) onChange();
          });
        } },
        { label: 'Edit', kind: 'secondary', icon: 'edit', onClick: function (close) {
          close();
          openEquipmentForm(e, function () { if (onChange) onChange(); openDetail(id, onChange); });
        } },
        { label: 'Log maintenance', kind: 'primary', icon: 'plus', onClick: function () {
          openMaintenanceForm(store.get('equipment', id), null, function () { render(); if (onChange) onChange(); });
        } }
      ]
    });

    function render() {
      e = store.get('equipment', id);
      if (!e) { m.close(); return; }
      var dep = depreciation(e);
      var history = maintenanceFor(e.id);
      var svc = serviceState(e);
      var warranty = e.warrantyUntil ? (u.diffDays(e.warrantyUntil, new Date()) >= 0 ? 'Until ' + u.fmtDate(e.warrantyUntil) : 'Expired ' + u.fmtDate(e.warrantyUntil)) : '';
      body.innerHTML =
        '<div class="eq-detail-head">' +
          '<div class="eq-detail-icon" style="color:' + STATUS_COLORS[e.status] + ';background:' + u.hexToRgba(STATUS_COLORS[e.status] || '#64748b', 0.12) + '">' + icon('tool', 26) + '</div>' +
          '<div><div class="eq-detail-badges">' + ui.statusBadge(e.status) + ' ' + ui.badge(svc.label, svc.kind) + '</div>' +
          '<div class="muted">' + u.esc([e.category, e.location, e.serial ? 'S/N ' + e.serial : ''].filter(Boolean).join(' · ')) + '</div></div>' +
        '</div>' +
        '<div class="eq-detail-grid">' +
          ui.card('Details', ui.keyValue([
            ['Purchased', u.fmtDate(e.purchaseDate)],
            ['Purchase cost', u.fmtMoney(e.cost)],
            ['Warranty', warranty],
            ['Service interval', (e.serviceInterval || DEFAULT_SERVICE_INTERVAL) + ' days'],
            ['Last service', u.fmtDate(e.lastService)],
            ['Next service', u.fmtDate(e.nextService)]
          ])) +
          ui.card('Value', '<div class="eq-dep">' +
            GM.charts.ring(dep.pct, { size: 76, color: dep.pct > 80 ? '#dc2626' : '#4f46e5' }) +
            '<div>' + ui.keyValue([
              ['Book value', u.fmtMoney(dep.bookValue)],
              ['Depreciated', u.fmtMoney(dep.accumulated)],
              ['Per year', u.fmtMoney(dep.annual)],
              ['Maintenance spend', u.fmtMoney(u.sumBy(history, 'cost'))]
            ]) + '</div></div>' +
            '<small class="muted">Straight-line over ' + DEPRECIATION_YEARS + ' years.</small>') +
        '</div>' +
        (e.notes ? '<div class="eq-notes">' + icon('info', 16) + '<span>' + u.esc(e.notes) + '</span></div>' : '') +
        '<h4 class="eq-section-title">Maintenance history <span class="muted">(' + history.length + ')</span></h4>' +
        (history.length ? '<div class="eq-timeline">' + history.map(function (h) {
          return '<div class="eq-tl-item" data-id="' + h.id + '">' +
            '<span class="eq-tl-dot eq-tl-' + h.type + '"></span>' +
            '<div class="eq-tl-body"><div class="eq-tl-top"><strong>' + u.esc(u.titleCase(h.type)) + '</strong>' +
            ui.statusBadge(h.status || 'completed') +
            '<span class="muted">' + u.fmtDate(h.date) + '</span>' +
            '<span class="eq-tl-cost">' + u.fmtMoney(h.cost) + '</span></div>' +
            '<div class="muted">' + u.esc(h.technician || 'Unknown technician') + '</div>' +
            (h.notes ? '<p>' + u.esc(h.notes) + '</p>' : '') + '</div>' +
            '<div class="eq-tl-actions">' + ui.iconButton('edit', { action: 'edit-maint', id: h.id, title: 'Edit' }) +
            ui.iconButton('trash', { action: 'del-maint', id: h.id, title: 'Delete', danger: true }) + '</div></div>';
        }).join('') + '</div>' : ui.emptyState({ icon: 'tool', title: 'No maintenance logged', message: 'Log inspections, services and repairs to build a history.' }));
    }

    body.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-action]');
      if (!b) return;
      var mid = b.getAttribute('data-id');
      var rec = store.get('maintenance', mid);
      if (!rec) return;
      if (b.getAttribute('data-action') === 'edit-maint') {
        openMaintenanceForm(e, rec, function () { render(); if (onChange) onChange(); });
      } else {
        ui.confirm('Delete this maintenance record?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (!ok) return;
          store.remove('maintenance', mid);
          render();
          if (onChange) onChange();
        });
      }
    });
    render();
  }

  /* --------------------------------------------------------------- page */
  GM.router.register('/equipment', function (ctx) {
    var el = ctx.el;
    var state = {
      category: ctx.query.category || '',
      status: ctx.query.status || '',
      location: ctx.query.location || '',
      due: ctx.query.filter === 'due',
      view: ctx.query.view || 'table'
    };

    el.innerHTML = ui.pageHeader({
      title: 'Equipment',
      subtitle: 'Asset register, service schedule and maintenance log',
      actions: ui.button('Export CSV', { icon: 'download', action: 'export' }) +
        ui.button('Maintenance log', { icon: 'list', action: 'log' }) +
        ui.button('Add equipment', { icon: 'plus', kind: 'primary', action: 'add' })
    }) +
      '<div class="stats-grid" id="eqStats"></div>' +
      '<div class="eq-layout">' +
        '<div class="card eq-main"><div class="card-body">' +
          '<div class="filter-bar" id="eqFilters"></div>' +
          '<div id="eqList"></div>' +
        '</div></div>' +
        '<div class="eq-side">' +
          ui.card('Status overview', '<div id="eqDonut"></div>') +
          ui.card('Service due', '<div id="eqDue"></div>', { flush: true }) +
          ui.card('Maintenance spend (6 months)', '<div id="eqSpend"></div>') +
        '</div>' +
      '</div>';

    var listEl = el.querySelector('#eqList');
    var tableApi = null;

    function filtered() {
      return store.list('equipment', function (e) {
        if (state.category && e.category !== state.category) return false;
        if (state.status && e.status !== state.status) return false;
        if (state.location && e.location !== state.location) return false;
        if (state.due && !isDue(e)) return false;
        return true;
      });
    }

    function renderStats() {
      var all = store.all('equipment');
      var active = all.filter(function (e) { return e.status !== 'retired'; });
      var operational = all.filter(function (e) { return e.status === 'operational'; }).length;
      var uptime = active.length ? operational / active.length * 100 : 0;
      var due = all.filter(isDue).length;
      var bookValue = u.sumBy(active, function (e) { return depreciation(e).bookValue; });
      var ytdStart = new Date(new Date().getFullYear(), 0, 1);
      var spendYtd = u.sumBy(store.list('maintenance', function (m) { return u.toDate(m.date) >= ytdStart; }), 'cost');
      el.querySelector('#eqStats').innerHTML =
        ui.statCard({ label: 'Total assets', value: u.fmtNumber(active.length), icon: 'tool', color: '#4f46e5', sub: (all.length - active.length) + ' retired' }) +
        ui.statCard({ label: 'Operational', value: u.fmtPercent(uptime, 0), icon: 'checkCircle', color: '#059669', sub: operational + ' of ' + active.length + ' working' }) +
        ui.statCard({ label: 'Service due (7d)', value: String(due), icon: 'alert', color: due ? '#d97706' : '#059669', href: '#/equipment?filter=due' }) +
        ui.statCard({ label: 'Book value', value: u.fmtMoney(bookValue, { decimals: 0 }), icon: 'dollar', color: '#0891b2', sub: 'Maint. YTD ' + u.fmtMoney(spendYtd, { decimals: 0 }) });
    }

    function renderFilters() {
      el.querySelector('#eqFilters').innerHTML =
        ui.filterSelect('category', 'All categories', categories(), state.category) +
        ui.filterSelect('status', 'All statuses', STATUSES, state.status) +
        ui.filterSelect('location', 'All locations', locations(), state.location) +
        '<label class="checkbox eq-due-toggle"><input type="checkbox" data-filter="due"' + (state.due ? ' checked' : '') + '><span>Service due only</span></label>' +
        '<span class="spacer"></span>' +
        ui.segmented('view', [{ value: 'table', label: 'Table', icon: 'list' }, { value: 'grid', label: 'Cards', icon: 'grid' }], state.view);
      ui.bindSegmented(el.querySelector('#eqFilters'), 'view', function (v) {
        state.view = v;
        GM.router.setQuery({ view: v });
        renderList();
      });
    }

    function nameCell(e) {
      return '<div class="eq-name"><span class="eq-dot" style="background:' + (STATUS_COLORS[e.status] || '#64748b') + '"></span>' +
        '<div><strong>' + u.esc(e.name) + '</strong><small class="muted">' + u.esc(e.serial || 'No serial') + '</small></div></div>';
    }

    function rowActions(e) {
      return '<div class="row-actions">' +
        ui.iconButton('plus', { action: 'maint', id: e.id, title: 'Log maintenance' }) +
        ui.iconButton('edit', { action: 'edit', id: e.id, title: 'Edit' }) +
        ui.iconButton('more', { action: 'more', id: e.id, title: 'More' }) + '</div>';
    }

    function renderList() {
      var rows = filtered();
      if (state.view === 'grid') {
        tableApi = null;
        listEl.classList.remove('data-table-wrap');
        if (!rows.length) {
          listEl.innerHTML = ui.emptyState({ icon: 'tool', title: 'No equipment matches', message: 'Adjust the filters or add a new asset.' });
          return;
        }
        listEl.innerHTML = '<div class="eq-grid">' + u.sortBy(rows, 'name').map(function (e) {
          var svc = serviceState(e);
          var dep = depreciation(e);
          return '<article class="eq-card" data-open="' + e.id + '">' +
            '<header><span class="eq-card-icon" style="color:' + STATUS_COLORS[e.status] + ';background:' + u.hexToRgba(STATUS_COLORS[e.status] || '#64748b', 0.12) + '">' + icon('tool', 18) + '</span>' +
            '<div><strong>' + u.esc(e.name) + '</strong><small class="muted">' + u.esc(e.category || '') + ' · ' + u.esc(e.location || '—') + '</small></div></header>' +
            '<div class="eq-card-badges">' + ui.statusBadge(e.status) + ui.badge(svc.label, svc.kind) + '</div>' +
            '<div class="eq-card-meta"><span>Book value<b>' + u.fmtMoney(dep.bookValue, { decimals: 0 }) + '</b></span>' +
            '<span>Services<b>' + maintenanceFor(e.id).length + '</b></span></div>' +
            ui.progress(dep.pct, 100, dep.pct > 80 ? 'danger' : 'primary') +
            '<footer>' + rowActions(e) + '</footer></article>';
        }).join('') + '</div>';
        return;
      }
      listEl.innerHTML = '';
      tableApi = ui.table({
        el: listEl,
        rows: rows,
        pageSize: 12,
        searchKeys: ['name', 'serial', 'location', 'category', 'notes'],
        searchPlaceholder: 'Search name, serial, location…',
        initialSort: { key: 'nextService', dir: 'asc' },
        empty: 'No equipment matches these filters.',
        onRowClick: function (r) { openDetail(r.id, refresh); },
        rowClass: function (r) { return isDue(r) ? 'row-warning' : (r.status === 'out-of-order' ? 'row-danger' : ''); },
        columns: [
          { key: 'name', label: 'Equipment', render: nameCell },
          { key: 'category', label: 'Category' },
          { key: 'location', label: 'Location' },
          { key: 'status', label: 'Status', render: function (r) { return ui.statusBadge(r.status); } },
          { key: 'nextService', label: 'Next service', render: function (r) { var s = serviceState(r); return ui.badge(s.label, s.kind); },
            sortValue: function (r) { return r.status === 'retired' ? '9999' : (r.nextService || '9998'); } },
          { key: 'bookValue', label: 'Book value', align: 'right', render: function (r) { return u.fmtMoney(depreciation(r).bookValue); },
            sortValue: function (r) { return depreciation(r).bookValue; } },
          { key: 'maintCost', label: 'Maint. cost', align: 'right', render: function (r) { return u.fmtMoney(maintenanceCost(r.id)); },
            sortValue: function (r) { return maintenanceCost(r.id); } },
          { key: '', label: '', sortable: false, align: 'right', render: rowActions }
        ]
      });
    }

    function renderSide() {
      var all = store.all('equipment');
      var counts = u.countBy(all, 'status');
      GM.charts.donut(el.querySelector('#eqDonut'), {
        height: 180,
        centerLabel: 'assets',
        items: STATUSES.map(function (s) { return { label: s.label, value: counts[s.value] || 0, color: STATUS_COLORS[s.value] }; })
      });

      var due = u.sortBy(all.filter(function (e) {
        var s = serviceState(e);
        return s.days !== null && s.days <= 30;
      }), 'nextService').slice(0, 8);
      el.querySelector('#eqDue').innerHTML = due.length ? '<ul class="eq-due-list">' + due.map(function (e) {
        var s = serviceState(e);
        return '<li><button type="button" class="eq-due-item" data-open="' + e.id + '"><span><strong>' + u.esc(e.name) + '</strong><small class="muted">' +
          u.esc(e.location || '') + '</small></span>' + ui.badge(s.label, s.kind) + '</button></li>';
      }).join('') + '</ul>' : '<p class="muted pad">Nothing due in the next 30 days.</p>';

      var months = u.lastNMonths(6);
      var byMonth = u.groupBy(store.all('maintenance'), function (m) { return u.monthKey(m.date); });
      GM.charts.bar(el.querySelector('#eqSpend'), {
        height: 180,
        labels: months.map(function (k) { return u.fmtDate(k + '-01', 'monthShort'); }),
        series: [{ name: 'Spend', values: months.map(function (k) { return u.sumBy(byMonth[k] || [], 'cost'); }), color: '#d97706' }],
        format: function (v, axis) { return axis ? u.currencySymbol() + u.fmtCompact(v) : u.fmtMoney(v); }
      });
    }

    function refresh() {
      renderStats();
      renderList();
      renderSide();
    }

    function exportCSV() {
      var rows = tableApi ? tableApi.getRows() : filtered();
      var csv = u.toCSV(rows, [
        { key: 'name', label: 'Name' }, { key: 'category', label: 'Category' }, { key: 'serial', label: 'Serial' },
        { key: 'location', label: 'Location' }, { key: 'status', label: 'Status' },
        { key: 'purchaseDate', label: 'Purchase date' }, { key: 'cost', label: 'Cost' },
        { label: 'Book value', value: function (r) { return depreciation(r).bookValue.toFixed(2); } },
        { label: 'Accumulated depreciation', value: function (r) { return depreciation(r).accumulated.toFixed(2); } },
        { key: 'lastService', label: 'Last service' }, { key: 'nextService', label: 'Next service' },
        { label: 'Maintenance cost', value: function (r) { return maintenanceCost(r.id).toFixed(2); } },
        { label: 'Service records', value: function (r) { return maintenanceFor(r.id).length; } },
        { key: 'notes', label: 'Notes' }
      ]);
      u.download('equipment-' + u.todayISO() + '.csv', csv, 'text/csv');
      ui.toast('Exported ' + rows.length + ' assets', 'success');
    }

    function openLog() {
      var records = u.sortBy(store.all('maintenance'), 'date', 'desc');
      var eqIndex = u.indexBy(store.all('equipment'));
      var body = u.createEl('div');
      var mm = ui.modal({
        title: 'Maintenance log', size: 'xl', body: body,
        actions: [{ label: 'Export CSV', icon: 'download', onClick: function () {
          u.download('maintenance-log-' + u.todayISO() + '.csv', u.toCSV(records, [
            { key: 'date', label: 'Date' },
            { label: 'Equipment', value: function (r) { return eqIndex[r.equipmentId] ? eqIndex[r.equipmentId].name : 'Deleted'; } },
            { key: 'type', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'technician', label: 'Technician' },
            { key: 'cost', label: 'Cost' }, { key: 'notes', label: 'Notes' }
          ]), 'text/csv');
        } }, { label: 'Close', kind: 'primary' }]
      });
      var summary = u.createEl('div', { class: 'eq-log-summary' });
      var byType = u.groupBy(records, 'type');
      summary.innerHTML = MAINT_TYPES.map(function (t) {
        var list = byType[t.value] || [];
        return '<div><span class="muted">' + t.label + '</span><strong>' + list.length + '</strong><small>' + u.fmtMoney(u.sumBy(list, 'cost')) + '</small></div>';
      }).join('') + '<div><span class="muted">Total</span><strong>' + records.length + '</strong><small>' + u.fmtMoney(u.sumBy(records, 'cost')) + '</small></div>';
      body.appendChild(summary);
      var tableHost = u.createEl('div');
      body.appendChild(tableHost);
      ui.table({
        el: tableHost,
        rows: records,
        pageSize: 10,
        searchKeys: ['technician', 'notes', 'type', function (r) { return eqIndex[r.equipmentId] ? eqIndex[r.equipmentId].name : ''; }],
        onRowClick: function (r) { if (eqIndex[r.equipmentId]) { mm.close(); openDetail(r.equipmentId, refresh); } },
        columns: [
          { key: 'date', label: 'Date', render: function (r) { return u.fmtDate(r.date); } },
          { key: 'equipmentId', label: 'Equipment', render: function (r) { return u.esc(eqIndex[r.equipmentId] ? eqIndex[r.equipmentId].name : 'Deleted asset'); },
            sortValue: function (r) { return eqIndex[r.equipmentId] ? eqIndex[r.equipmentId].name : ''; } },
          { key: 'type', label: 'Type', render: function (r) { return u.esc(u.titleCase(r.type)); } },
          { key: 'status', label: 'Status', render: function (r) { return ui.statusBadge(r.status || 'completed'); } },
          { key: 'technician', label: 'Technician' },
          { key: 'cost', label: 'Cost', align: 'right', render: function (r) { return u.fmtMoney(r.cost); } }
        ]
      });
    }

    function moreMenu(anchor, e) {
      var items = [
        { label: 'View details', icon: 'eye', onClick: function () { openDetail(e.id, refresh); } },
        { label: 'Log maintenance', icon: 'tool', onClick: function () { openMaintenanceForm(e, null, refresh); } },
        { label: 'Duplicate', icon: 'copy', onClick: function () {
          var copy = u.deepClone(e);
          delete copy.id; delete copy.createdAt; delete copy.updatedAt;
          copy.name = e.name + ' (copy)';
          copy.serial = '';
          store.insert('equipment', copy);
          ui.toast('Duplicated', 'success');
          refresh();
        } },
        { divider: true }
      ];
      STATUSES.forEach(function (s) {
        if (s.value !== e.status) {
          items.push({ label: 'Mark ' + s.label.toLowerCase(), icon: s.value === 'operational' ? 'check' : 'flag', onClick: function () {
            store.update('equipment', e.id, { status: s.value });
            if (s.value === 'out-of-order') store.notify('Equipment out of order', e.name + ' was marked out of order.', 'danger', '/equipment');
            ui.toast(e.name + ': ' + s.label, 'success');
            refresh();
          } });
        }
      });
      items.push({ divider: true });
      items.push({ label: 'Delete', icon: 'trash', danger: true, onClick: function () {
        ui.confirm('Delete ' + e.name + '? Maintenance history will also be removed.', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (!ok) return;
          store.removeWhere('maintenance', function (r) { return r.equipmentId === e.id; });
          store.remove('equipment', e.id);
          ui.toast('Deleted', 'success');
          refresh();
        });
      } });
      ui.dropdown(anchor, items);
    }

    el.addEventListener('change', function (ev) {
      var f = ev.target.getAttribute('data-filter');
      if (!f) return;
      if (f === 'due') state.due = ev.target.checked;
      else state[f] = ev.target.value;
      var q = {};
      q.category = state.category; q.status = state.status; q.location = state.location; q.filter = state.due ? 'due' : '';
      GM.router.setQuery(q);
      renderList();
    });

    el.addEventListener('click', function (ev) {
      var actionEl = ev.target.closest('[data-action]');
      if (actionEl) {
        var a = actionEl.getAttribute('data-action');
        var id = actionEl.getAttribute('data-id');
        var rec = id ? store.get('equipment', id) : null;
        ev.stopPropagation();
        if (a === 'add') openEquipmentForm(null, refresh);
        else if (a === 'export') exportCSV();
        else if (a === 'log') openLog();
        else if (a === 'edit' && rec) openEquipmentForm(rec, refresh);
        else if (a === 'maint' && rec) openMaintenanceForm(rec, null, refresh);
        else if (a === 'more' && rec) moreMenu(actionEl, rec);
        return;
      }
      var open = ev.target.closest('[data-open]');
      if (open) openDetail(open.getAttribute('data-open'), refresh);
    });

    renderFilters();
    refresh();
    return GM.charts.autoResize(el.querySelector('#eqSpend'), renderSide);
  });

  GM.equipment = { serviceState: serviceState, depreciation: depreciation, isDue: isDue, openDetail: openDetail };
})(window.GM);
