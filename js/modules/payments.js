/* ==========================================================================
   GymFlow - modules/payments.js
   Payments ledger: filters, refunds, revenue charts, reconciliation, CSV.
   Revenue includes invoice payments plus point-of-sale sales.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var METHODS = [
    { value: 'card', label: 'Card' },
    { value: 'cash', label: 'Cash' },
    { value: 'bank', label: 'Bank transfer' },
    { value: 'online', label: 'Online' }
  ];
  var METHOD_COLORS = { card: '#4f46e5', cash: '#059669', bank: '#0891b2', online: '#d97706' };
  var STATUSES = ['paid', 'pending', 'failed', 'refunded'];
  var PRESETS = [
    { value: '7', label: '7 days' },
    { value: '30', label: '30 days' },
    { value: '90', label: '90 days' },
    { value: 'month', label: 'This month' },
    { value: 'custom', label: 'Custom' }
  ];

  GM.nav.add({ path: '/payments', label: 'Payments', icon: 'card', section: 'Billing', order: 20 });

  function methodLabel(m) {
    var f = METHODS.filter(function (x) { return x.value === m; })[0];
    return f ? f.label : u.titleCase(m || 'other');
  }

  function presetRange(preset, from, to) {
    var today = new Date();
    switch (preset) {
      case '7': return { from: u.isoDate(u.addDays(today, -6)), to: u.todayISO() };
      case '90': return { from: u.isoDate(u.addDays(today, -89)), to: u.todayISO() };
      case 'month': return { from: u.isoDate(u.startOfMonth(today)), to: u.todayISO() };
      case 'custom': return { from: from || u.isoDate(u.addDays(today, -29)), to: to || u.todayISO() };
      default: return { from: u.isoDate(u.addDays(today, -29)), to: u.todayISO() };
    }
  }

  function inRange(date, r) {
    var d = u.isoDate(date);
    return d >= r.from && d <= r.to;
  }

  /* Normalised ledger rows: payments + POS sales. */
  function ledgerRows() {
    var rows = store.all('payments').map(function (p) {
      return {
        id: p.id, kind: 'payment', date: p.date, memberId: p.memberId, invoiceId: p.invoiceId,
        amount: Number(p.amount) || 0, method: p.method, status: p.status || 'paid',
        description: p.description || '', reference: p.reference || '', refundReason: p.refundReason || ''
      };
    });
    store.all('sales').forEach(function (s) {
      rows.push({
        id: s.id, kind: 'sale', date: s.date, memberId: s.memberId, invoiceId: null,
        amount: Number(s.total) || 0, method: s.method, status: s.status || 'paid',
        description: 'POS sale · ' + u.pluralize(u.sumBy(s.items || [], 'qty'), 'item'),
        reference: s.receiptNo || '', refundReason: s.refundReason || ''
      });
    });
    return rows;
  }

  /* ---------------------------------------------------------------- page */
  function render(ctx) {
    var el = ctx.el;
    var state = {
      preset: ctx.query.range || '30',
      from: ctx.query.from || '',
      to: ctx.query.to || '',
      method: ctx.query.method || '',
      status: ctx.query.status || '',
      source: ctx.query.source || ''
    };
    var tbl = null;
    var resizers = [];

    function range() { return presetRange(state.preset, state.from, state.to); }

    function filtered() {
      var r = range();
      return ledgerRows().filter(function (row) {
        if (!inRange(row.date, r)) return false;
        if (state.method && row.method !== state.method) return false;
        if (state.status && row.status !== state.status) return false;
        if (state.source && row.kind !== state.source) return false;
        return true;
      });
    }

    function shell() {
      var r = range();
      el.innerHTML =
        ui.pageHeader({
          title: 'Payments',
          subtitle: u.fmtDate(r.from) + ' – ' + u.fmtDate(r.to),
          actions: ui.button('Reconcile', { icon: 'clipboard', action: 'reconcile' }) +
            ui.button('Export CSV', { icon: 'download', action: 'export' }) +
            ui.button('Record payment', { icon: 'plus', kind: 'primary', action: 'new' })
        }) +
        '<div class="filter-bar card">' +
        ui.segmented('preset', PRESETS, state.preset) +
        '<div class="custom-range"' + (state.preset === 'custom' ? '' : ' hidden') + '>' +
        '<input type="date" class="input input-sm" data-range="from" value="' + u.esc(r.from) + '">' +
        '<span class="muted">to</span><input type="date" class="input input-sm" data-range="to" value="' + u.esc(r.to) + '"></div>' +
        ui.filterSelect('method', 'All methods', METHODS, state.method) +
        ui.filterSelect('status', 'All statuses', STATUSES.map(function (s) { return { value: s, label: u.titleCase(s) }; }), state.status) +
        ui.filterSelect('source', 'All sources', [{ value: 'payment', label: 'Invoices & dues' }, { value: 'sale', label: 'Point of sale' }], state.source) +
        '</div>' +
        '<div class="stat-grid pay-stats"></div>' +
        '<div class="billing-grid wide-left">' +
        '<section class="card"><div class="card-header"><h3 class="card-title">Daily revenue</h3></div><div class="card-body"><div class="pay-daily"></div></div></section>' +
        '<section class="card"><div class="card-header"><h3 class="card-title">By method</h3></div><div class="card-body"><div class="pay-methods"></div></div></section>' +
        '</div>' +
        '<div class="card"><div class="card-body flush"><div class="pay-table"></div></div></div>';

      tbl = ui.table({
        el: el.querySelector('.pay-table'),
        rows: [],
        searchKeys: ['description', 'reference', function (r) { return store.memberName(r.memberId); }, function (r) {
          var inv = r.invoiceId && store.get('invoices', r.invoiceId); return inv ? inv.number : '';
        }],
        searchPlaceholder: 'Search member, invoice, reference…',
        pageSize: 20,
        initialSort: { key: 'date', dir: 'desc' },
        empty: 'No payments in this period.',
        rowClass: function (r) { return r.status === 'refunded' ? 'row-muted' : r.status === 'failed' ? 'row-danger' : ''; },
        columns: [
          { key: 'date', label: 'Date', sortValue: function (r) { return u.toDate(r.date).getTime(); }, render: function (r) {
            return u.fmtDate(r.date) + (r.kind === 'sale' ? '<div class="small muted">' + u.fmtTime(new Date(r.date)) + '</div>' : '');
          } },
          { key: 'memberId', label: 'Member', sortValue: function (r) { return r.memberId ? store.memberName(r.memberId) : ''; }, render: function (r) {
            var m = r.memberId && store.get('members', r.memberId);
            return m ? ui.personCell(m, null, '#/members/' + m.id) : '<span class="muted">Walk-in</span>';
          } },
          { key: 'description', label: 'Description', render: function (r) {
            var inv = r.invoiceId && store.get('invoices', r.invoiceId);
            return u.esc(r.description || '—') + (inv ? '<div class="small"><a href="#/invoices/' + inv.id + '">' + u.esc(inv.number) + '</a></div>' : '') +
              (r.refundReason ? '<div class="small muted">Refund: ' + u.esc(r.refundReason) + '</div>' : '');
          } },
          { key: 'kind', label: 'Source', render: function (r) { return ui.badge(r.kind === 'sale' ? 'POS' : 'Dues', r.kind === 'sale' ? 'purple' : 'info'); } },
          { key: 'method', label: 'Method', render: function (r) {
            return '<span class="method-chip"><i style="background:' + (METHOD_COLORS[r.method] || '#94a3b8') + '"></i>' + u.esc(methodLabel(r.method)) + '</span>';
          } },
          { key: 'status', label: 'Status', render: function (r) { return ui.statusBadge(r.status); } },
          { key: 'amount', label: 'Amount', align: 'right', render: function (r) {
            var cls = r.status === 'refunded' ? 'strike muted' : r.status === 'paid' ? 'strong' : '';
            return '<span class="' + cls + '">' + u.fmtMoney(r.amount) + '</span>';
          } },
          { key: '', label: '', sortable: false, align: 'right', render: function (r) {
            return ui.iconButton('more', { action: 'row', id: r.kind + ':' + r.id, title: 'Actions' });
          } }
        ]
      });
      bindFilters();
      refresh();
    }

    function refresh() {
      var rows = filtered();
      tbl.update(rows);
      renderStats(rows);
      renderCharts(rows);
    }

    function renderStats(rows) {
      var paid = rows.filter(function (r) { return r.status === 'paid'; });
      var gross = u.sumBy(paid, 'amount');
      var refunded = u.sumBy(rows.filter(function (r) { return r.status === 'refunded'; }), 'amount');
      var pending = u.sumBy(rows.filter(function (r) { return r.status === 'pending'; }), 'amount');
      var failed = rows.filter(function (r) { return r.status === 'failed'; }).length;
      // Compare with previous equivalent period.
      var r = range();
      var span = u.diffDays(r.to, r.from) + 1;
      var prev = { from: u.isoDate(u.addDays(r.from, -span)), to: u.isoDate(u.addDays(r.from, -1)) };
      var prevGross = u.sumBy(ledgerRows().filter(function (x) {
        return x.status === 'paid' && inRange(x.date, prev) && (!state.method || x.method === state.method) && (!state.source || x.kind === state.source);
      }), 'amount');
      var trend = prevGross ? (gross - prevGross) / prevGross * 100 : null;
      el.querySelector('.pay-stats').innerHTML =
        ui.statCard({ label: 'Collected', value: u.fmtMoney(gross), icon: 'dollar', color: '#059669', trend: trend, trendLabel: 'vs prev. period' }) +
        ui.statCard({ label: 'Transactions', value: u.fmtNumber(paid.length), icon: 'card', color: '#4f46e5', sub: 'Avg ' + u.fmtMoney(paid.length ? gross / paid.length : 0) }) +
        ui.statCard({ label: 'Pending', value: u.fmtMoney(pending), icon: 'clock', color: '#d97706', sub: u.pluralize(failed, 'failed payment') }) +
        ui.statCard({ label: 'Refunded', value: u.fmtMoney(refunded), icon: 'refresh', color: '#dc2626', sub: gross ? u.fmtPercent(refunded / (gross + refunded) * 100) + ' of gross' : '' });
    }

    function renderCharts(rows) {
      var r = range();
      var days = u.dateRange(r.from, r.to);
      var paid = rows.filter(function (x) { return x.status === 'paid'; });
      var byDayDues = {}, byDaySales = {};
      paid.forEach(function (p) {
        var d = u.isoDate(p.date);
        var bucket = p.kind === 'sale' ? byDaySales : byDayDues;
        bucket[d] = (bucket[d] || 0) + p.amount;
      });
      var labels, dues, sales;
      if (days.length > 45) {
        // weekly buckets for long ranges
        var weeks = {};
        var order = [];
        days.forEach(function (d) {
          var wk = u.isoDate(u.startOfWeek(d, store.getSettings().weekStartsOn));
          if (!weeks[wk]) { weeks[wk] = { d: 0, s: 0 }; order.push(wk); }
          weeks[wk].d += byDayDues[d] || 0;
          weeks[wk].s += byDaySales[d] || 0;
        });
        labels = order.map(function (w) { return u.fmtDate(w, 'short'); });
        dues = order.map(function (w) { return u.round(weeks[w].d, 2); });
        sales = order.map(function (w) { return u.round(weeks[w].s, 2); });
      } else {
        labels = days.map(function (d) { return u.fmtDate(d, 'short'); });
        dues = days.map(function (d) { return u.round(byDayDues[d] || 0, 2); });
        sales = days.map(function (d) { return u.round(byDaySales[d] || 0, 2); });
      }
      var dailyEl = el.querySelector('.pay-daily');
      var methodsEl = el.querySelector('.pay-methods');
      var drawDaily = function () {
        GM.charts.bar(dailyEl, {
          labels: labels, stacked: true, height: 240,
          series: [{ name: 'Dues & invoices', values: dues, color: '#4f46e5' }, { name: 'POS', values: sales, color: '#0891b2' }],
          format: function (v, axis) { return axis ? u.currencySymbol() + u.fmtCompact(v) : u.fmtMoney(v); }
        });
      };
      var byMethod = u.groupBy(paid, 'method');
      var drawMethods = function () {
        GM.charts.donut(methodsEl, {
          height: 200, centerLabel: 'Collected',
          format: function (v) { return u.fmtMoney(v, { decimals: 0 }); },
          items: METHODS.map(function (m) {
            return { label: m.label, value: u.round(u.sumBy(byMethod[m.value] || [], 'amount'), 2), color: METHOD_COLORS[m.value] };
          })
        });
      };
      drawDaily(); drawMethods();
      resizers.forEach(function (f) { f(); });
      resizers = [GM.charts.autoResize(dailyEl, drawDaily), GM.charts.autoResize(methodsEl, drawMethods)];
    }

    function bindFilters() {
      ui.bindSegmented(el, 'preset', function (v) {
        state.preset = v;
        el.querySelector('.custom-range').hidden = v !== 'custom';
        GM.router.setQuery({ range: v });
        updateSubtitle();
        refresh();
      });
      u.$$('[data-range]', el).forEach(function (inp) {
        inp.addEventListener('change', function () {
          state[inp.getAttribute('data-range')] = inp.value;
          if (state.from && state.to && state.from > state.to) { ui.toast('Start date is after end date', 'warning'); return; }
          GM.router.setQuery({ from: state.from, to: state.to });
          updateSubtitle();
          refresh();
        });
      });
      u.$$('[data-filter]', el).forEach(function (sel) {
        sel.addEventListener('change', function () {
          state[sel.getAttribute('data-filter')] = sel.value;
          var q = {}; q[sel.getAttribute('data-filter')] = sel.value;
          GM.router.setQuery(q);
          refresh();
        });
      });
    }

    function updateSubtitle() {
      var r = range();
      var sub = el.querySelector('.page-subtitle');
      if (sub) sub.textContent = u.fmtDate(r.from) + ' – ' + u.fmtDate(r.to);
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'export') exportCSV(tbl.getRows());
      if (a === 'new') newPayment();
      if (a === 'reconcile') reconcile(filtered(), range());
      if (a === 'row') {
        var parts = b.getAttribute('data-id').split(':');
        rowMenu(b, parts[0], parts[1]);
      }
    });

    shell();
    var unsub = store.subscribe(function (evt) {
      if (evt.collection === 'payments' || evt.collection === 'sales' || evt.type === 'reset') refresh();
    });
    return function () { unsub(); resizers.forEach(function (f) { f(); }); };
  }

  /* ------------------------------------------------------------- actions */
  function rowMenu(anchor, kind, id) {
    var col = kind === 'sale' ? 'sales' : 'payments';
    var rec = store.get(col, id);
    if (!rec) return;
    var status = rec.status || 'paid';
    var items = [];
    if (kind === 'payment' && rec.invoiceId) items.push({ label: 'Open invoice', icon: 'file', onClick: function () { GM.router.navigate('/invoices/' + rec.invoiceId); } });
    if (rec.memberId) items.push({ label: 'View member', icon: 'user', onClick: function () { GM.router.navigate('/members/' + rec.memberId); } });
    if (kind === 'sale' && GM.pos) items.push({ label: 'View receipt', icon: 'printer', onClick: function () { GM.pos.showReceipt(rec); } });
    if (kind === 'payment' && status === 'pending') {
      items.push({ label: 'Mark as paid', icon: 'check', onClick: function () { setPaymentStatus(rec, 'paid'); } });
      items.push({ label: 'Mark as failed', icon: 'x', onClick: function () { setPaymentStatus(rec, 'failed'); } });
    }
    if (kind === 'payment' && status === 'failed') items.push({ label: 'Retry (mark paid)', icon: 'refresh', onClick: function () { setPaymentStatus(rec, 'paid'); } });
    if (status === 'paid') {
      items.push({ divider: true });
      items.push({ label: 'Refund', icon: 'refresh', danger: true, onClick: function () { refund(kind, rec); } });
    }
    if (kind === 'payment' && status !== 'paid') {
      items.push({ label: 'Delete', icon: 'trash', danger: true, onClick: function () {
        ui.confirm('Delete this ' + status + ' payment record?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (!ok) return;
          store.remove('payments', rec.id);
          if (rec.invoiceId && GM.invoices) GM.invoices.syncStatus(rec.invoiceId);
          ui.toast('Payment deleted', 'success');
        });
      } });
    }
    if (!items.length) return;
    ui.dropdown(anchor, items);
  }

  function setPaymentStatus(p, status) {
    store.update('payments', p.id, { status: status });
    if (p.invoiceId && GM.invoices) GM.invoices.syncStatus(p.invoiceId);
    if (status === 'failed') store.notify('Payment failed', u.fmtMoney(p.amount) + ' from ' + store.memberName(p.memberId) + ' failed.', 'danger', '/payments?status=failed');
    ui.toast('Payment marked ' + status, 'success');
  }

  function refund(kind, rec) {
    var amount = kind === 'sale' ? rec.total : rec.amount;
    var who = rec.memberId ? store.memberName(rec.memberId) : 'walk-in customer';
    ui.formModal({
      title: 'Refund ' + u.fmtMoney(amount),
      size: 'sm',
      submitLabel: 'Refund',
      fields: [
        { name: 'reason', label: 'Reason', type: 'select', required: true, options: ['Customer request', 'Duplicate charge', 'Billing error', 'Membership cancelled', 'Product returned', 'Other'] },
        { name: 'note', label: 'Note', type: 'textarea', rows: 2 },
        kind === 'sale' ? { name: 'restock', label: 'Return items to stock', type: 'checkbox', default: true } : null
      ].filter(Boolean),
      onSubmit: function (v) {
        var reason = v.reason + (v.note ? ' — ' + v.note : '');
        if (kind === 'sale') {
          store.update('sales', rec.id, { status: 'refunded', refundReason: reason, refundedAt: u.nowISO() });
          if (v.restock) {
            (rec.items || []).forEach(function (it) {
              var p = store.get('products', it.productId);
              if (p) store.update('products', p.id, { stock: (Number(p.stock) || 0) + (Number(it.qty) || 0) }, { silent: true });
            });
          }
        } else {
          store.update('payments', rec.id, { status: 'refunded', refundReason: reason, refundedAt: u.nowISO() });
          if (rec.invoiceId && GM.invoices) GM.invoices.syncStatus(rec.invoiceId);
        }
        store.notify('Refund issued', u.fmtMoney(amount) + ' refunded to ' + who + ' (' + v.reason + ').', 'warning', '/payments?status=refunded');
        ui.toast('Refund recorded', 'success');
      }
    });
  }

  function newPayment() {
    var openInvoices = store.list('invoices', function (i) {
      var s = GM.invoices ? GM.invoices.effectiveStatus(i) : i.status;
      return (s === 'sent' || s === 'overdue') && store.invoiceTotals(i).balance > 0.005;
    });
    var invOptions = openInvoices.map(function (i) {
      return { value: i.id, label: i.number + ' — ' + store.memberName(i.memberId) + ' (' + u.fmtMoney(store.invoiceTotals(i).balance) + ' due)' };
    });
    var fields = [
      { name: 'invoiceId', label: 'Apply to invoice', type: 'select', options: invOptions, placeholder: 'No invoice (standalone payment)' },
      { name: 'memberId', label: 'Member', type: 'select', options: ui.memberOptions(), col: 'half', help: 'Required for standalone payments' },
      { name: 'amount', label: 'Amount', type: 'number', min: 0.01, step: '0.01', required: true, col: 'half' },
      { name: 'method', label: 'Method', type: 'select', options: METHODS, required: true, col: 'half' },
      { name: 'status', label: 'Status', type: 'select', options: STATUSES.slice(0, 3).map(function (s) { return { value: s, label: u.titleCase(s) }; }), required: true, col: 'half' },
      { name: 'date', label: 'Date', type: 'date', required: true, col: 'half' },
      { name: 'reference', label: 'Reference', col: 'half' },
      { name: 'description', label: 'Description', placeholder: 'e.g. Monthly dues' }
    ];
    var m = ui.formModal({
      title: 'Record payment',
      fields: fields,
      values: { method: 'card', status: 'paid', date: u.todayISO() },
      submitLabel: 'Save payment',
      onSubmit: function (v) {
        var inv = v.invoiceId ? store.get('invoices', v.invoiceId) : null;
        var errors = {};
        if (!inv && !v.memberId) errors.memberId = 'Select a member or an invoice';
        if (inv) {
          var bal = store.invoiceTotals(inv).balance;
          if (v.amount > bal + 0.005) errors.amount = 'Exceeds invoice balance (' + u.fmtMoney(bal) + ')';
        }
        if (Object.keys(errors).length) return { errors: errors };
        store.insert('payments', {
          memberId: inv ? inv.memberId : v.memberId,
          invoiceId: inv ? inv.id : null,
          amount: u.round(v.amount, 2),
          method: v.method,
          status: v.status,
          date: v.date,
          reference: v.reference,
          description: v.description || (inv ? 'Payment for ' + inv.number : 'Payment')
        });
        if (inv && GM.invoices) GM.invoices.syncStatus(inv.id);
        ui.toast('Payment recorded', 'success');
      }
    });
    var invSel = m.el.querySelector('[name="invoiceId"]');
    invSel.addEventListener('change', function () {
      var inv = store.get('invoices', invSel.value);
      if (!inv) return;
      m.el.querySelector('[name="memberId"]').value = inv.memberId;
      m.el.querySelector('[name="amount"]').value = u.round(store.invoiceTotals(inv).balance, 2);
      m.el.querySelector('[name="description"]').value = 'Payment for ' + inv.number;
    });
  }

  function reconcile(rows, r) {
    var paid = rows.filter(function (x) { return x.status === 'paid'; });
    var byMethod = u.groupBy(paid, 'method');
    var body = u.createEl('div', { class: 'reconcile' });
    body.innerHTML =
      '<p class="muted">Count the drawer and settlement reports for <b>' + u.fmtDate(r.from) + ' – ' + u.fmtDate(r.to) +
      '</b> and enter the actual amounts. Differences are highlighted.</p>' +
      '<table class="line-table recon-table"><thead><tr><th>Method</th><th class="align-right">Txns</th><th class="align-right">Expected</th>' +
      '<th class="align-right">Counted</th><th class="align-right">Difference</th></tr></thead><tbody>' +
      METHODS.map(function (m) {
        var list = byMethod[m.value] || [];
        var exp = u.round(u.sumBy(list, 'amount'), 2);
        return '<tr data-m="' + m.value + '" data-exp="' + exp + '"><td>' + u.esc(m.label) + '</td><td class="align-right">' + list.length +
          '</td><td class="align-right">' + u.fmtMoney(exp) + '</td><td class="w-price"><input class="input align-right" type="number" step="0.01" value="' + exp.toFixed(2) +
          '"></td><td class="align-right diff">' + u.fmtMoney(0) + '</td></tr>';
      }).join('') +
      '</tbody><tfoot><tr><th>Total</th><th class="align-right">' + paid.length + '</th><th class="align-right">' + u.fmtMoney(u.sumBy(paid, 'amount')) +
      '</th><th class="align-right recon-counted"></th><th class="align-right recon-diff"></th></tr></tfoot></table>' +
      '<div class="recon-breakdown"><h4>Breakdown by source</h4>' + ui.keyValue([
        ['Membership dues & invoices', u.fmtMoney(u.sumBy(paid.filter(function (x) { return x.kind === 'payment'; }), 'amount'))],
        ['Point of sale', u.fmtMoney(u.sumBy(paid.filter(function (x) { return x.kind === 'sale'; }), 'amount'))],
        ['Refunds in period', u.fmtMoney(u.sumBy(rows.filter(function (x) { return x.status === 'refunded'; }), 'amount'))],
        ['Pending (not counted)', u.fmtMoney(u.sumBy(rows.filter(function (x) { return x.status === 'pending'; }), 'amount'))]
      ]) + '</div>';

    function recompute() {
      var counted = 0, diffTotal = 0;
      u.$$('tbody tr', body).forEach(function (tr) {
        var exp = +tr.getAttribute('data-exp');
        var val = u.toNumber(tr.querySelector('input').value, 0);
        var diff = u.round(val - exp, 2);
        counted += val; diffTotal += diff;
        var cell = tr.querySelector('.diff');
        cell.textContent = (diff > 0 ? '+' : '') + u.fmtMoney(diff);
        cell.className = 'align-right diff ' + (Math.abs(diff) < 0.005 ? 'text-success' : 'text-danger');
      });
      body.querySelector('.recon-counted').textContent = u.fmtMoney(counted);
      var d = body.querySelector('.recon-diff');
      d.textContent = (diffTotal > 0 ? '+' : '') + u.fmtMoney(diffTotal);
      d.className = 'align-right recon-diff ' + (Math.abs(diffTotal) < 0.005 ? 'text-success' : 'text-danger');
      return { counted: counted, diff: diffTotal };
    }
    body.addEventListener('input', recompute);
    ui.modal({
      title: 'Reconciliation', size: 'lg', body: body,
      actions: [
        { label: 'Close', kind: 'ghost' },
        { label: 'Download report', kind: 'secondary', icon: 'download', onClick: function () {
          var lines = u.$$('tbody tr', body).map(function (tr) {
            var m = tr.getAttribute('data-m');
            var exp = +tr.getAttribute('data-exp');
            var val = u.toNumber(tr.querySelector('input').value, 0);
            return { method: methodLabel(m), expected: exp.toFixed(2), counted: val.toFixed(2), difference: (val - exp).toFixed(2) };
          });
          u.download('reconciliation-' + r.from + '-to-' + r.to + '.csv', u.toCSV(lines), 'text/csv;charset=utf-8');
        } },
        { label: 'Save', kind: 'primary', icon: 'check', onClick: function (close) {
          var res = recompute();
          store.log('reconciled', 'payments', null, r.from + ' to ' + r.to + ': diff ' + u.fmtMoney(res.diff));
          if (Math.abs(res.diff) >= 0.005) store.notify('Reconciliation difference', 'Difference of ' + u.fmtMoney(res.diff) + ' for ' + r.from + ' – ' + r.to + '.', 'warning', '/payments');
          ui.toast(Math.abs(res.diff) < 0.005 ? 'Balanced — reconciliation saved' : 'Saved with a difference of ' + u.fmtMoney(res.diff), Math.abs(res.diff) < 0.005 ? 'success' : 'warning');
          close();
        } }
      ]
    });
    recompute();
  }

  function exportCSV(rows) {
    var csv = u.toCSV(rows, [
      { key: 'date', label: 'Date', value: function (r) { return u.isoDate(r.date); } },
      { key: 'kind', label: 'Source' },
      { key: 'member', label: 'Member', value: function (r) { return r.memberId ? store.memberName(r.memberId) : 'Walk-in'; } },
      { key: 'invoice', label: 'Invoice', value: function (r) { var i = r.invoiceId && store.get('invoices', r.invoiceId); return i ? i.number : ''; } },
      { key: 'description', label: 'Description' },
      { key: 'method', label: 'Method', value: function (r) { return methodLabel(r.method); } },
      { key: 'status', label: 'Status' },
      { key: 'amount', label: 'Amount', value: function (r) { return r.amount.toFixed(2); } },
      { key: 'reference', label: 'Reference' },
      { key: 'refundReason', label: 'Refund reason' }
    ]);
    u.download('payments-' + u.todayISO() + '.csv', csv, 'text/csv;charset=utf-8');
    ui.toast('Exported ' + rows.length + ' rows', 'success');
  }

  GM.router.register('/payments', render);

  GM.payments = { ledgerRows: ledgerRows, refund: refund, methodLabel: methodLabel, METHODS: METHODS };
})(window.GM);
