/* ==========================================================================
   GymFlow - modules/lockers.js
   Locker rentals: visual grid, assignments, releases, maintenance, revenue.
   Collection: lockers
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;
  var AREAS = ['Men', 'Women', 'Unisex'];
  var SIZES = ['small', 'large'];

  function seedIfNeeded() {
    var s = store.getSettings();
    if (s.seededLockers) return;
    if (!store.count('lockers')) {
      var rng = u.createRng(424242);
      var members = store.list('members', function (m) { return m.status === 'active'; });
      var today = u.startOfDay(new Date());
      var rows = [];
      var n = 1;
      AREAS.forEach(function (area) {
        var count = area === 'Unisex' ? 16 : 24;
        for (var i = 0; i < count; i++) {
          var size = i % 4 === 3 ? 'large' : 'small';
          var rec = {
            number: (area.charAt(0)) + u.pad(n++, 3), area: area, size: size,
            status: 'available', memberId: '', rentedFrom: '', rentedTo: '',
            monthlyFee: size === 'large' ? 20 : 12
          };
          var r = rng.next();
          if (r < 0.05) rec.status = 'maintenance';
          else if (r < 0.62 && members.length) {
            var from = u.addDays(today, -rng.int(5, 200));
            rec.status = 'rented';
            rec.memberId = rng.pick(members).id;
            rec.rentedFrom = u.isoDate(from);
            rec.rentedTo = u.isoDate(u.addDays(today, rng.int(-4, 120)));
          }
          rows.push(rec);
        }
        n = 1;
      });
      store.insertMany('lockers', rows);
    }
    store.setSettings({ seededLockers: true });
  }

  /* ------------------------------------------------------------- logic */
  function rentalState(l) {
    if (l.status !== 'rented') return l.status;
    if (l.rentedTo && u.diffDays(l.rentedTo, u.todayISO()) < 0) return 'overdue';
    if (l.rentedTo && u.diffDays(l.rentedTo, u.todayISO()) <= 7) return 'expiring';
    return 'rented';
  }

  var STATE_LABEL = { available: 'Available', rented: 'Rented', expiring: 'Expiring', overdue: 'Overdue', maintenance: 'Maintenance' };
  var STATE_KIND = { available: 'success', rented: 'info', expiring: 'warning', overdue: 'danger', maintenance: 'neutral' };

  function monthsBetween(from, to) {
    var days = Math.max(1, u.diffDays(to, from));
    return Math.max(1, Math.round(days / 30));
  }

  function stats() {
    var all = store.all('lockers');
    var rented = all.filter(function (l) { return l.status === 'rented'; });
    var usable = all.filter(function (l) { return l.status !== 'maintenance'; });
    return {
      total: all.length,
      rented: rented.length,
      available: all.filter(function (l) { return l.status === 'available'; }).length,
      maintenance: all.length - usable.length,
      occupancy: usable.length ? rented.length / usable.length * 100 : 0,
      mrr: u.sumBy(rented, 'monthlyFee'),
      expiring: rented.filter(function (l) { var s = rentalState(l); return s === 'expiring' || s === 'overdue'; })
    };
  }

  function assign(locker, values) {
    var patch = {
      status: 'rented', memberId: values.memberId, rentedFrom: values.rentedFrom,
      rentedTo: values.rentedTo, monthlyFee: Number(values.monthlyFee) || locker.monthlyFee
    };
    store.update('lockers', locker.id, patch);
    if (values.createInvoice) {
      var months = monthsBetween(values.rentedFrom, values.rentedTo);
      var s = store.getSettings();
      var inv = store.insert('invoices', {
        number: store.nextInvoiceNumber(), memberId: values.memberId,
        items: [{ description: 'Locker ' + locker.number + ' rental (' + u.pluralize(months, 'month') + ')', qty: months, unitPrice: patch.monthlyFee }],
        issueDate: u.todayISO(), dueDate: u.isoDate(u.addDays(new Date(), 14)), status: 'sent',
        taxRate: s.taxRate, notes: 'Rental period ' + u.fmtDate(values.rentedFrom) + ' – ' + u.fmtDate(values.rentedTo)
      });
      return inv;
    }
    return null;
  }

  function release(locker) {
    store.update('lockers', locker.id, { status: 'available', memberId: '', rentedFrom: '', rentedTo: '' });
  }

  /* ============================================================ page */
  function render(ctx) {
    seedIfNeeded();
    var el = ctx.el;
    var state = {
      area: ctx.query.area || 'all',
      status: ctx.query.status || 'all',
      size: 'all',
      search: ''
    };

    el.innerHTML = ui.pageHeader({
      title: 'Lockers',
      subtitle: 'Rentals, availability and maintenance',
      actions: ui.button('Export CSV', { kind: 'ghost', icon: 'download', action: 'export' }) +
        ui.button('Add lockers', { kind: 'primary', icon: 'plus', action: 'bulk-add' })
    }) +
      '<div class="locker-stats"></div>' +
      '<div class="grid-3-1 mt-3"><div class="card"><div class="card-header locker-filters"></div><div class="card-body locker-board"></div></div>' +
      '<aside class="stack"><div class="card"><div class="card-header"><h3 class="card-title">Expiring &amp; overdue</h3></div><div class="card-body flush locker-expiring"></div></div>' +
      '<div class="card"><div class="card-header"><h3 class="card-title">Occupancy by area</h3></div><div class="card-body locker-areas"></div></div></aside></div>';

    var statsEl = el.querySelector('.locker-stats');
    var filtersEl = el.querySelector('.locker-filters');
    var board = el.querySelector('.locker-board');
    var expEl = el.querySelector('.locker-expiring');
    var areasEl = el.querySelector('.locker-areas');

    function renderStats() {
      var s = stats();
      statsEl.innerHTML = '<div class="grid-4">' +
        ui.statCard({ label: 'Occupancy', value: u.fmtPercent(s.occupancy, 0), icon: 'key', color: '#4f46e5', sub: s.rented + ' of ' + (s.total - s.maintenance) + ' usable' }) +
        ui.statCard({ label: 'Available', value: s.available, icon: 'checkCircle', color: '#059669' }) +
        ui.statCard({ label: 'Monthly revenue', value: u.fmtMoney(s.mrr, { decimals: 0 }), icon: 'dollar', color: '#d97706', sub: u.fmtMoney(s.mrr * 12, { decimals: 0 }) + ' / year' }) +
        ui.statCard({ label: 'Needs attention', value: s.expiring.length + s.maintenance, icon: 'alert', color: '#dc2626', sub: s.expiring.length + ' expiring · ' + s.maintenance + ' in maintenance' }) +
        '</div>';
    }

    function renderFilters() {
      filtersEl.innerHTML = '<div class="row row-wrap gap-2">' +
        ui.segmented('area', [{ value: 'all', label: 'All areas' }].concat(AREAS.map(function (a) { return { value: a, label: a }; })), state.area) +
        ui.filterSelect('status', 'Any status', [
          { value: 'available', label: 'Available' }, { value: 'rented', label: 'Rented' }, { value: 'expiring', label: 'Expiring' },
          { value: 'overdue', label: 'Overdue' }, { value: 'maintenance', label: 'Maintenance' }
        ], state.status === 'all' ? '' : state.status) +
        ui.filterSelect('size', 'Any size', [{ value: 'small', label: 'Small' }, { value: 'large', label: 'Large' }], state.size === 'all' ? '' : state.size) +
        '<div class="search-box">' + icon('search', 16) + '<input class="input input-sm" type="search" placeholder="Locker # or member" value="' + u.esc(state.search) + '"></div>' +
        '</div><div class="locker-legend">' + Object.keys(STATE_LABEL).map(function (k) {
          return '<span><i class="lk-dot lk-' + k + '"></i>' + STATE_LABEL[k] + '</span>';
        }).join('') + '</div>';

      ui.bindSegmented(filtersEl, 'area', function (v) { state.area = v; GM.router.setQuery({ area: v === 'all' ? '' : v }); renderBoard(); });
      filtersEl.querySelector('[data-filter="status"]').addEventListener('change', function (e) {
        state.status = e.target.value || 'all'; GM.router.setQuery({ status: e.target.value }); renderBoard();
      });
      filtersEl.querySelector('[data-filter="size"]').addEventListener('change', function (e) { state.size = e.target.value || 'all'; renderBoard(); });
      filtersEl.querySelector('input[type=search]').addEventListener('input', u.debounce(function (e) { state.search = e.target.value.trim(); renderBoard(); }, 120));
    }

    function filtered() {
      return store.list('lockers', function (l) {
        if (state.area !== 'all' && l.area !== state.area) return false;
        if (state.size !== 'all' && l.size !== state.size) return false;
        if (state.status !== 'all') {
          var rs = rentalState(l);
          if (state.status === 'rented' ? l.status !== 'rented' : rs !== state.status) return false;
        }
        if (state.search) {
          var t = state.search.toLowerCase();
          var name = l.memberId ? store.memberName(l.memberId).toLowerCase() : '';
          if (l.number.toLowerCase().indexOf(t) === -1 && name.indexOf(t) === -1) return false;
        }
        return true;
      });
    }

    function renderBoard() {
      var list = filtered();
      if (!list.length) {
        board.innerHTML = ui.emptyState({ icon: 'key', title: 'No lockers match', message: 'Try a different filter, or add lockers.' });
        return;
      }
      var byArea = u.groupBy(list, 'area');
      board.innerHTML = AREAS.filter(function (a) { return byArea[a]; }).map(function (area) {
        var items = u.sortBy(byArea[area], 'number');
        return '<div class="locker-area"><h4>' + u.esc(area) + ' <span class="muted small">' + items.length + ' lockers</span></h4><div class="locker-grid">' +
          items.map(function (l) {
            var rs = rentalState(l);
            var m = l.memberId ? store.get('members', l.memberId) : null;
            var title = l.number + ' · ' + STATE_LABEL[rs] + (m ? ' · ' + u.fullName(m) : '') + (l.rentedTo ? ' · until ' + u.fmtDate(l.rentedTo) : '');
            return '<button type="button" class="locker lk-' + rs + (l.size === 'large' ? ' lk-large' : '') + '" data-id="' + l.id + '" title="' + u.esc(title) + '">' +
              '<span class="lk-num">' + u.esc(l.number) + '</span>' +
              '<span class="lk-sub">' + (m ? u.esc(u.initials(m.firstName, m.lastName)) : l.status === 'maintenance' ? icon('tool', 12) : u.esc(l.size.charAt(0).toUpperCase())) + '</span></button>';
          }).join('') + '</div></div>';
      }).join('');
    }

    function renderSide() {
      var s = stats();
      var exp = u.sortBy(s.expiring, 'rentedTo');
      expEl.innerHTML = exp.length ? '<div class="list">' + exp.slice(0, 12).map(function (l) {
        var m = store.get('members', l.memberId);
        var d = u.diffDays(l.rentedTo, u.todayISO());
        return '<div class="list-row"><div class="flex-1">' + ui.personCell(m, 'Locker ' + l.number, m ? '#/members/' + m.id : null) + '</div>' +
          '<div class="text-right"><div class="small ' + (d < 0 ? 'text-danger' : 'text-warning') + '">' + (d < 0 ? Math.abs(d) + 'd overdue' : d === 0 ? 'Today' : 'in ' + d + 'd') + '</div>' +
          '<button class="btn btn-ghost btn-sm" data-action="extend" data-id="' + l.id + '">Extend</button></div></div>';
      }).join('') + '</div>' : '<p class="muted pad">No rentals expiring in the next 7 days.</p>';

      var all = store.all('lockers');
      areasEl.innerHTML = AREAS.map(function (a) {
        var inArea = all.filter(function (l) { return l.area === a; });
        var usable = inArea.filter(function (l) { return l.status !== 'maintenance'; }).length;
        var rented = inArea.filter(function (l) { return l.status === 'rented'; }).length;
        return '<div class="area-row"><div class="row row-between"><b>' + a + '</b><span class="small muted">' + rented + ' / ' + usable + '</span></div>' + ui.progress(rented, usable || 1) + '</div>';
      }).join('');
    }

    function refresh() { renderStats(); renderBoard(); renderSide(); }

    board.addEventListener('click', function (e) {
      var b = e.target.closest('.locker');
      if (!b) return;
      openLocker(store.get('lockers', b.getAttribute('data-id')), refresh);
    });
    expEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action="extend"]');
      if (b) extendForm(store.get('lockers', b.getAttribute('data-id')), refresh);
    });
    el.querySelector('.page-actions').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'bulk-add') bulkAddForm(refresh);
      if (a === 'export') exportCSV();
    });

    renderFilters();
    refresh();
  }

  /* ========================================================= dialogs */
  function openLocker(l, done) {
    var rs = rentalState(l);
    var m = l.memberId ? store.get('members', l.memberId) : null;
    var body = '<div class="locker-detail"><div class="locker big lk-' + rs + '"><span class="lk-num">' + u.esc(l.number) + '</span></div>' +
      ui.keyValue([
        ['Status', ui.badge(STATE_LABEL[rs], STATE_KIND[rs]), true],
        ['Area', l.area], ['Size', u.capitalize(l.size)], ['Monthly fee', u.fmtMoney(l.monthlyFee)],
        m ? ['Rented by', '<a href="#/members/' + m.id + '">' + u.esc(u.fullName(m)) + '</a>', true] : null,
        l.rentedFrom ? ['Period', u.fmtDate(l.rentedFrom) + ' – ' + u.fmtDate(l.rentedTo)] : null
      ]) + '</div>';
    var actions = [];
    if (l.status === 'available') {
      actions.push({ label: 'Mark maintenance', kind: 'ghost', icon: 'tool', onClick: function (close) {
        store.update('lockers', l.id, { status: 'maintenance' }); close(); ui.toast('Locker ' + l.number + ' set to maintenance', 'info'); done();
      } });
      actions.push({ label: 'Edit', kind: 'secondary', icon: 'edit', onClick: function (close) { close(); editForm(l, done); } });
      actions.push({ label: 'Assign member', kind: 'primary', icon: 'userPlus', onClick: function (close) { close(); startAssign(l, done); } });
    } else if (l.status === 'maintenance') {
      actions.push({ label: 'Delete locker', kind: 'ghost', icon: 'trash', onClick: function (close) {
        ui.confirm('Delete locker ' + l.number + '?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (ok) { store.remove('lockers', l.id); close(); done(); }
        });
      } });
      actions.push({ label: 'Back in service', kind: 'primary', icon: 'check', onClick: function (close) {
        store.update('lockers', l.id, { status: 'available' }); close(); ui.toast('Locker ' + l.number + ' is available', 'success'); done();
      } });
    } else {
      actions.push({ label: 'Release', kind: 'danger', icon: 'logout', onClick: function (close) {
        ui.confirm('Release locker ' + l.number + ' from ' + store.memberName(l.memberId) + '?', { okLabel: 'Release' }).then(function (ok) {
          if (ok) { release(l); close(); ui.toast('Locker ' + l.number + ' released', 'success'); done(); }
        });
      } });
      actions.push({ label: 'Extend', kind: 'primary', icon: 'calendar', onClick: function (close) { close(); extendForm(l, done); } });
    }
    ui.modal({ title: 'Locker ' + l.number, size: 'sm', body: body, actions: actions });
  }

  function startAssign(l, done) {
    ui.memberPicker({
      title: 'Assign locker ' + l.number,
      filter: function (m) { return m.status === 'active' || m.status === 'frozen'; },
      onPick: function (m) {
        var existing = store.list('lockers', function (x) { return x.memberId === m.id && x.status === 'rented'; });
        var warn = existing.length ? '<p class="alert alert-warning">' + u.esc(u.fullName(m)) + ' already rents locker ' + existing.map(function (x) { return x.number; }).join(', ') + '.</p>' : '';
        var memberEnd = m.membershipEnd && u.diffDays(m.membershipEnd, u.todayISO()) > 0 ? m.membershipEnd : u.isoDate(u.addMonths(new Date(), 1));
        ui.formModal({
          title: 'Assign ' + l.number + ' to ' + u.fullName(m),
          extraHTML: warn,
          fields: [
            { name: 'rentedFrom', label: 'From', type: 'date', required: true, col: 'half' },
            { name: 'rentedTo', label: 'Until', type: 'date', required: true, col: 'half', validate: function (v, all) {
              return u.diffDays(v, all.rentedFrom) <= 0 ? 'Must be after start date' : null;
            } },
            { name: 'monthlyFee', label: 'Monthly fee', type: 'number', min: 0, step: '0.01', required: true, col: 'half' },
            { name: 'createInvoice', label: 'Create invoice for the rental', type: 'checkbox', col: 'half', default: true }
          ],
          values: { rentedFrom: u.todayISO(), rentedTo: memberEnd, monthlyFee: l.monthlyFee },
          submitLabel: 'Assign',
          onSubmit: function (v) {
            v.memberId = m.id;
            var inv = assign(l, v);
            ui.toast('Locker ' + l.number + ' assigned to ' + u.fullName(m) + (inv ? ' · invoice ' + inv.number : ''), 'success');
            done();
          }
        });
      }
    });
  }

  function extendForm(l, done) {
    var base = l.rentedTo && u.diffDays(l.rentedTo, u.todayISO()) > 0 ? l.rentedTo : u.todayISO();
    ui.formModal({
      title: 'Extend locker ' + l.number,
      fields: [
        { name: 'months', label: 'Extend by (months)', type: 'select', required: true, options: [1, 2, 3, 6, 12].map(function (n) { return { value: n, label: u.pluralize(n, 'month') }; }) },
        { name: 'createInvoice', label: 'Create invoice', type: 'checkbox', default: true }
      ],
      values: { months: 1 },
      submitLabel: 'Extend',
      onSubmit: function (v) {
        var months = Number(v.months) || 1;
        var newEnd = u.isoDate(u.addMonths(base, months));
        store.update('lockers', l.id, { rentedTo: newEnd });
        if (v.createInvoice && l.memberId) {
          store.insert('invoices', {
            number: store.nextInvoiceNumber(), memberId: l.memberId,
            items: [{ description: 'Locker ' + l.number + ' extension', qty: months, unitPrice: l.monthlyFee }],
            issueDate: u.todayISO(), dueDate: u.isoDate(u.addDays(new Date(), 14)), status: 'sent',
            taxRate: store.getSettings().taxRate, notes: 'Extended to ' + u.fmtDate(newEnd)
          });
        }
        ui.toast('Locker ' + l.number + ' extended to ' + u.fmtDate(newEnd), 'success');
        done();
      }
    });
  }

  function editForm(l, done) {
    ui.formModal({
      title: 'Edit locker ' + l.number,
      fields: [
        { name: 'number', label: 'Number', required: true, col: 'half', validate: function (v) {
          var dupe = store.list('lockers', function (x) { return x.number.toLowerCase() === v.toLowerCase() && x.id !== l.id; });
          return dupe.length ? 'Number already used' : null;
        } },
        { name: 'area', label: 'Area', type: 'select', options: AREAS, required: true, col: 'half' },
        { name: 'size', label: 'Size', type: 'select', options: SIZES, required: true, col: 'half' },
        { name: 'monthlyFee', label: 'Monthly fee', type: 'number', min: 0, step: '0.01', required: true, col: 'half' }
      ],
      values: l,
      onSubmit: function (v) { store.update('lockers', l.id, v); ui.toast('Locker updated', 'success'); done(); }
    });
  }

  function bulkAddForm(done) {
    ui.formModal({
      title: 'Add lockers',
      fields: [
        { name: 'area', label: 'Area', type: 'select', options: AREAS, required: true, col: 'half' },
        { name: 'size', label: 'Size', type: 'select', options: SIZES, required: true, col: 'half' },
        { name: 'prefix', label: 'Number prefix', col: 'third', help: 'e.g. M, W, U' },
        { name: 'from', label: 'From #', type: 'number', min: 1, step: 1, required: true, col: 'third' },
        { name: 'to', label: 'To #', type: 'number', min: 1, step: 1, required: true, col: 'third', validate: function (v, all) {
          if (v < all.from) return 'Must be ≥ From';
          if (v - all.from > 199) return 'Max 200 at a time';
          return null;
        } },
        { name: 'monthlyFee', label: 'Monthly fee', type: 'number', min: 0, step: '0.01', required: true, col: 'half' }
      ],
      values: { area: 'Unisex', size: 'small', prefix: 'U', from: 101, to: 110, monthlyFee: 12 },
      submitLabel: 'Add lockers',
      onSubmit: function (v) {
        var existing = {};
        store.all('lockers').forEach(function (l) { existing[l.number.toLowerCase()] = true; });
        var rows = [], skipped = 0;
        for (var n = v.from; n <= v.to; n++) {
          var num = (v.prefix || '') + u.pad(n, 3);
          if (existing[num.toLowerCase()]) { skipped++; continue; }
          rows.push({ number: num, area: v.area, size: v.size, status: 'available', memberId: '', rentedFrom: '', rentedTo: '', monthlyFee: v.monthlyFee });
        }
        if (rows.length) store.insertMany('lockers', rows);
        ui.toast('Added ' + rows.length + ' lockers' + (skipped ? ' (' + skipped + ' numbers already existed)' : ''), rows.length ? 'success' : 'warning');
        done();
      }
    });
  }

  function exportCSV() {
    var rows = u.sortBy(store.all('lockers'), 'number');
    var csv = u.toCSV(rows, [
      { key: 'number', label: 'Locker' }, { key: 'area', label: 'Area' }, { key: 'size', label: 'Size' },
      { key: 'status', label: 'Status', value: function (l) { return STATE_LABEL[rentalState(l)]; } },
      { key: 'member', label: 'Member', value: function (l) { return l.memberId ? store.memberName(l.memberId) : ''; } },
      { key: 'rentedFrom', label: 'From' }, { key: 'rentedTo', label: 'Until' }, { key: 'monthlyFee', label: 'Monthly fee' }
    ]);
    u.download('lockers-' + u.todayISO() + '.csv', csv, 'text/csv');
  }

  GM.router.register('/lockers', render);
  GM.nav.add({ path: '/lockers', label: 'Lockers', icon: 'key', section: 'Operations', order: 50 });

  GM.lockers = { rentalState: rentalState, stats: stats, assign: assign, release: release };
})(window.GM);
