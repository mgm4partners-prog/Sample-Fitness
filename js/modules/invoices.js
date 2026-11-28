/* ==========================================================================
   GymFlow - modules/invoices.js
   Invoices: list, filters, aging, create/edit with line items, detail view,
   printing, payments against invoices, send / void / duplicate, CSV export.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var STATUSES = ['draft', 'sent', 'paid', 'overdue', 'void'];
  var METHODS = [
    { value: 'card', label: 'Card' },
    { value: 'cash', label: 'Cash' },
    { value: 'bank', label: 'Bank transfer' },
    { value: 'online', label: 'Online' }
  ];

  GM.nav.add({
    path: '/invoices', label: 'Invoices', icon: 'file', section: 'Billing', order: 10,
    badge: function () {
      var n = store.count('invoices', function (i) { return i.status === 'overdue'; });
      return n || '';
    }
  });

  /* ------------------------------------------------------------ helpers */
  function totals(inv) { return store.invoiceTotals(inv); }

  function effectiveStatus(inv) {
    if (inv.status === 'sent' && inv.dueDate && u.diffDays(inv.dueDate, new Date()) < 0) return 'overdue';
    return inv.status || 'draft';
  }

  function daysOverdue(inv) {
    if (!inv.dueDate) return 0;
    return Math.max(0, u.diffDays(new Date(), inv.dueDate));
  }

  function isOpen(inv) {
    var s = effectiveStatus(inv);
    return s === 'sent' || s === 'overdue';
  }

  function agingBucket(inv) {
    var d = daysOverdue(inv);
    if (d <= 30) return '0-30';
    if (d <= 60) return '31-60';
    if (d <= 90) return '61-90';
    return '90+';
  }

  function computeAging(invoices) {
    var buckets = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    var counts = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    invoices.forEach(function (inv) {
      if (!isOpen(inv)) return;
      var bal = totals(inv).balance;
      if (bal <= 0.005) return;
      var b = agingBucket(inv);
      buckets[b] += bal;
      counts[b] += 1;
    });
    return { amounts: buckets, counts: counts };
  }

  /* Re-evaluate invoice status after a payment change. */
  function syncInvoiceStatus(invId) {
    var inv = store.get('invoices', invId);
    if (!inv || inv.status === 'void' || inv.status === 'draft') return inv;
    var t = totals(inv);
    var next;
    if (t.balance <= 0.005 && t.total > 0) next = 'paid';
    else if (inv.dueDate && u.diffDays(inv.dueDate, new Date()) < 0) next = 'overdue';
    else next = 'sent';
    if (next !== inv.status) inv = store.update('invoices', invId, { status: next });
    return inv;
  }

  function blankItem() { return { description: '', qty: 1, unitPrice: 0 }; }

  function defaultInvoice() {
    var s = store.getSettings();
    return {
      memberId: '',
      items: [blankItem()],
      issueDate: u.todayISO(),
      dueDate: u.isoDate(u.addDays(new Date(), 14)),
      status: 'draft',
      taxRate: Number(s.taxRate) || 0,
      notes: ''
    };
  }

  /* ------------------------------------------------------------- list */
  function renderList(ctx) {
    var el = ctx.el;
    var statusFilter = ctx.query.status || '';
    var memberFilter = ctx.query.member || '';
    var range = ctx.query.range || 'all';

    var invoices = store.all('invoices');
    var monthStart = u.startOfMonth(new Date());
    var outstanding = 0, overdue = 0, overdueCount = 0, paidMonth = 0, draftCount = 0;
    invoices.forEach(function (inv) {
      var st = effectiveStatus(inv);
      var t = totals(inv);
      if (st === 'sent' || st === 'overdue') outstanding += Math.max(0, t.balance);
      if (st === 'overdue') { overdue += Math.max(0, t.balance); overdueCount++; }
      if (st === 'draft') draftCount++;
    });
    store.list('payments', function (p) {
      return p.invoiceId && p.status === 'paid' && u.toDate(p.date) >= monthStart;
    }).forEach(function (p) { paidMonth += Number(p.amount) || 0; });

    var aging = computeAging(invoices);

    el.innerHTML =
      ui.pageHeader({
        title: 'Invoices',
        subtitle: invoices.length + ' invoices · ' + u.fmtMoney(outstanding) + ' outstanding',
        actions: ui.button('Export CSV', { icon: 'download', action: 'export' }) +
          ui.button('New invoice', { icon: 'plus', kind: 'primary', action: 'new' })
      }) +
      '<div class="stat-grid">' +
      ui.statCard({ label: 'Outstanding', value: u.fmtMoney(outstanding), icon: 'file', color: '#2563eb', sub: 'Sent & overdue balance' }) +
      ui.statCard({ label: 'Overdue', value: u.fmtMoney(overdue), icon: 'alert', color: '#dc2626', sub: u.pluralize(overdueCount, 'invoice') }) +
      ui.statCard({ label: 'Collected this month', value: u.fmtMoney(paidMonth), icon: 'checkCircle', color: '#059669', sub: u.fmtDate(monthStart, 'month') }) +
      ui.statCard({ label: 'Drafts', value: String(draftCount), icon: 'edit', color: '#d97706', sub: 'Not yet sent' }) +
      '</div>' +
      '<div class="billing-grid">' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Accounts receivable aging</h3></div>' +
      '<div class="card-body">' + agingHTML(aging) + '</div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Invoice status</h3></div>' +
      '<div class="card-body"><div class="inv-status-chart"></div></div></section>' +
      '</div>' +
      '<div class="card"><div class="card-body flush"><div class="inv-table"></div></div></div>';

    var counts = u.countBy(invoices, effectiveStatus);
    GM.charts.donut(el.querySelector('.inv-status-chart'), {
      height: 180,
      centerLabel: 'Invoices',
      items: STATUSES.map(function (s) {
        return { label: u.titleCase(s), value: counts[s] || 0, color: statusColor(s) };
      })
    });

    var toolbar =
      ui.filterSelect('status', 'All statuses', STATUSES.map(function (s) { return { value: s, label: u.titleCase(s) }; }), statusFilter) +
      ui.filterSelect('member', 'All members', ui.memberOptions(), memberFilter) +
      ui.segmented('range', [
        { value: 'all', label: 'All' },
        { value: '30', label: '30d' },
        { value: '90', label: '90d' },
        { value: 'year', label: 'This year' }
      ], range);

    var tbl = ui.table({
      el: el.querySelector('.inv-table'),
      rows: filtered(),
      searchKeys: ['number', function (r) { return store.memberName(r.memberId); }, 'notes'],
      searchPlaceholder: 'Search invoice # or member…',
      toolbar: toolbar,
      pageSize: 15,
      initialSort: { key: 'issueDate', dir: 'desc' },
      empty: 'No invoices match these filters.',
      onRowClick: function (r) { GM.router.navigate('/invoices/' + r.id); },
      rowClass: function (r) { return effectiveStatus(r) === 'overdue' ? 'row-danger' : ''; },
      columns: [
        { key: 'number', label: 'Invoice', render: function (r) { return '<a href="#/invoices/' + r.id + '" class="strong">' + u.esc(r.number) + '</a>'; } },
        { key: 'memberId', label: 'Member', sortValue: function (r) { return store.memberName(r.memberId); },
          render: function (r) { var m = store.get('members', r.memberId); return m ? ui.personCell(m, m.email, '#/members/' + m.id) : '<span class="muted">Walk-in</span>'; } },
        { key: 'issueDate', label: 'Issued', render: function (r) { return u.fmtDate(r.issueDate); } },
        { key: 'dueDate', label: 'Due', render: function (r) {
          var st = effectiveStatus(r);
          var extra = st === 'overdue' ? '<div class="small text-danger">' + daysOverdue(r) + ' days late</div>' : '';
          return u.fmtDate(r.dueDate) + extra;
        } },
        { key: 'total', label: 'Total', align: 'right', sortValue: function (r) { return totals(r).total; },
          render: function (r) { return u.fmtMoney(totals(r).total); } },
        { key: 'balance', label: 'Balance', align: 'right', sortValue: function (r) { return totals(r).balance; },
          render: function (r) {
            var b = totals(r).balance;
            if (effectiveStatus(r) === 'void') return '<span class="muted">—</span>';
            return b > 0.005 ? '<b>' + u.fmtMoney(b) + '</b>' : '<span class="text-success">' + u.fmtMoney(0) + '</span>';
          } },
        { key: 'status', label: 'Status', sortValue: effectiveStatus, render: function (r) { return ui.statusBadge(effectiveStatus(r)); } },
        { key: '', label: '', sortable: false, align: 'right', render: function (r) {
          return ui.iconButton('more', { action: 'row-menu', id: r.id, title: 'Actions' });
        } }
      ]
    });

    function filtered() {
      var now = new Date();
      return store.list('invoices', function (inv) {
        if (statusFilter && effectiveStatus(inv) !== statusFilter) return false;
        if (memberFilter && inv.memberId !== memberFilter) return false;
        if (range === '30' && u.diffDays(now, inv.issueDate) > 30) return false;
        if (range === '90' && u.diffDays(now, inv.issueDate) > 90) return false;
        if (range === 'year' && u.toDate(inv.issueDate).getFullYear() !== now.getFullYear()) return false;
        return true;
      });
    }

    function refresh() { tbl.update(filtered()); }

    u.$$('[data-filter]', el).forEach(function (sel) {
      sel.addEventListener('change', function () {
        var k = sel.getAttribute('data-filter');
        if (k === 'status') statusFilter = sel.value;
        if (k === 'member') memberFilter = sel.value;
        var q = {}; q[k] = sel.value;
        GM.router.setQuery(q);
        refresh();
      });
    });
    ui.bindSegmented(el, 'range', function (v) { range = v; GM.router.setQuery({ range: v === 'all' ? '' : v }); refresh(); });

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'new') openEditor(null, { memberId: memberFilter });
      if (a === 'export') exportCSV(tbl.getRows());
      if (a === 'row-menu') rowMenu(b, store.get('invoices', b.getAttribute('data-id')));
      if (a === 'aging') {
        statusFilter = 'overdue';
        GM.router.setQuery({ status: 'overdue' }, true);
      }
    });

    var unsub = store.subscribe(function (evt) {
      if (evt.collection === 'invoices' || evt.collection === 'payments') refresh();
    });
    return unsub;
  }

  function statusColor(s) {
    return { draft: '#94a3b8', sent: '#2563eb', paid: '#059669', overdue: '#dc2626', void: '#64748b' }[s] || '#4f46e5';
  }

  function agingHTML(aging) {
    var keys = ['0-30', '31-60', '61-90', '90+'];
    var max = Math.max.apply(null, keys.map(function (k) { return aging.amounts[k]; }).concat([1]));
    var total = u.sumBy(keys, function (k) { return aging.amounts[k]; });
    var colors = { '0-30': '#059669', '31-60': '#d97706', '61-90': '#ea580c', '90+': '#dc2626' };
    return '<div class="aging">' + keys.map(function (k) {
      var pct = aging.amounts[k] / max * 100;
      return '<div class="aging-row"><span class="aging-label">' + k + ' days</span>' +
        '<div class="aging-bar"><i style="width:' + pct.toFixed(1) + '%;background:' + colors[k] + '"></i></div>' +
        '<span class="aging-amt">' + u.fmtMoney(aging.amounts[k]) + '</span>' +
        '<span class="aging-count muted">' + aging.counts[k] + '</span></div>';
    }).join('') +
      '<div class="aging-total"><span>Total open balance</span><b>' + u.fmtMoney(total) + '</b>' +
      '<button class="btn btn-ghost btn-sm" data-action="aging">View overdue</button></div></div>';
  }

  function rowMenu(anchor, inv) {
    if (!inv) return;
    var st = effectiveStatus(inv);
    var items = [
      { label: 'Open', icon: 'eye', onClick: function () { GM.router.navigate('/invoices/' + inv.id); } }
    ];
    if (st !== 'void' && st !== 'paid') items.push({ label: 'Edit', icon: 'edit', onClick: function () { openEditor(inv); } });
    if (st === 'draft') items.push({ label: 'Mark as sent', icon: 'send', onClick: function () { sendInvoice(inv); } });
    if (st === 'sent' || st === 'overdue') items.push({ label: 'Record payment', icon: 'dollar', onClick: function () { recordPayment(inv); } });
    items.push({ label: 'Print', icon: 'printer', onClick: function () { printInvoice(inv); } });
    items.push({ label: 'Duplicate', icon: 'copy', onClick: function () { duplicateInvoice(inv); } });
    if (st !== 'void' && st !== 'paid') {
      items.push({ divider: true });
      items.push({ label: 'Void', icon: 'x', danger: true, onClick: function () { voidInvoice(inv); } });
    }
    if (st === 'draft' || st === 'void') {
      items.push({ label: 'Delete', icon: 'trash', danger: true, onClick: function () { deleteInvoice(inv); } });
    }
    ui.dropdown(anchor, items);
  }

  /* ----------------------------------------------------------- actions */
  function sendInvoice(inv) {
    var t = totals(inv);
    if (!inv.memberId) { ui.toast('Choose a member before sending.', 'warning'); return; }
    if (t.total <= 0) { ui.toast('Invoice total must be greater than zero.', 'warning'); return; }
    store.update('invoices', inv.id, { status: 'sent', sentAt: u.nowISO() });
    syncInvoiceStatus(inv.id);
    var m = store.get('members', inv.memberId);
    ui.toast('Invoice ' + inv.number + ' marked as sent' + (m && m.email ? ' to ' + m.email : ''), 'success');
  }

  function voidInvoice(inv) {
    var paid = totals(inv).paid;
    var msg = 'Void invoice ' + inv.number + '? This cannot be undone.' +
      (paid > 0 ? ' Payments of ' + u.fmtMoney(paid) + ' remain recorded and may need refunding.' : '');
    ui.confirm(msg, { title: 'Void invoice', okLabel: 'Void', danger: true }).then(function (ok) {
      if (!ok) return;
      store.update('invoices', inv.id, { status: 'void', voidedAt: u.nowISO() });
      ui.toast('Invoice voided', 'success');
    });
  }

  function deleteInvoice(inv, after) {
    ui.confirm('Delete invoice ' + inv.number + ' permanently?', { title: 'Delete invoice', okLabel: 'Delete', danger: true }).then(function (ok) {
      if (!ok) return;
      store.remove('invoices', inv.id);
      ui.toast('Invoice deleted', 'success');
      if (after) after();
    });
  }

  function duplicateInvoice(inv) {
    var copy = defaultInvoice();
    copy.memberId = inv.memberId;
    copy.items = u.deepClone(inv.items || []);
    copy.taxRate = inv.taxRate;
    copy.notes = inv.notes || '';
    copy.number = store.nextInvoiceNumber();
    var rec = store.insert('invoices', copy);
    ui.toast('Created draft ' + rec.number, 'success');
    GM.router.navigate('/invoices/' + rec.id);
  }

  function recordPayment(inv, onDone) {
    var t = totals(inv);
    if (t.balance <= 0.005) { ui.toast('This invoice is already fully paid.', 'info'); return; }
    var fields = [
      { name: 'amount', label: 'Amount', type: 'number', min: 0.01, step: '0.01', required: true, col: 'half',
        help: 'Balance due: ' + u.fmtMoney(t.balance),
        validate: function (v) { return v > t.balance + 0.005 ? 'Exceeds balance of ' + u.fmtMoney(t.balance) : null; } },
      { name: 'method', label: 'Method', type: 'select', options: METHODS, required: true, col: 'half' },
      { name: 'date', label: 'Date', type: 'date', required: true, col: 'half' },
      { name: 'reference', label: 'Reference', type: 'text', col: 'half', placeholder: 'Receipt or transaction #' },
      { name: 'description', label: 'Note', type: 'text' }
    ];
    ui.formModal({
      title: 'Record payment — ' + inv.number,
      fields: fields,
      values: { amount: u.round(t.balance, 2), method: 'card', date: u.todayISO(), description: 'Payment for ' + inv.number },
      submitLabel: 'Record payment',
      onSubmit: function (v) {
        store.insert('payments', {
          memberId: inv.memberId,
          invoiceId: inv.id,
          amount: u.round(v.amount, 2),
          method: v.method,
          date: v.date,
          status: 'paid',
          reference: v.reference,
          description: v.description || ('Payment for ' + inv.number)
        });
        if (inv.status === 'draft') store.update('invoices', inv.id, { status: 'sent' });
        var updated = syncInvoiceStatus(inv.id);
        if (updated && updated.status === 'paid') {
          store.notify('Invoice paid', inv.number + ' has been paid in full.', 'success', '/invoices/' + inv.id);
          ui.toast('Invoice paid in full', 'success');
        } else {
          ui.toast('Partial payment of ' + u.fmtMoney(v.amount) + ' recorded', 'success');
        }
        if (onDone) onDone();
      }
    });
  }

  function exportCSV(rows) {
    var csv = u.toCSV(rows, [
      { key: 'number', label: 'Invoice' },
      { key: 'member', label: 'Member', value: function (r) { return store.memberName(r.memberId); } },
      { key: 'issueDate', label: 'Issued' },
      { key: 'dueDate', label: 'Due' },
      { key: 'status', label: 'Status', value: effectiveStatus },
      { key: 'subtotal', label: 'Subtotal', value: function (r) { return totals(r).subtotal.toFixed(2); } },
      { key: 'tax', label: 'Tax', value: function (r) { return totals(r).tax.toFixed(2); } },
      { key: 'total', label: 'Total', value: function (r) { return totals(r).total.toFixed(2); } },
      { key: 'paid', label: 'Paid', value: function (r) { return totals(r).paid.toFixed(2); } },
      { key: 'balance', label: 'Balance', value: function (r) { return totals(r).balance.toFixed(2); } },
      { key: 'notes', label: 'Notes' }
    ]);
    u.download('invoices-' + u.todayISO() + '.csv', csv, 'text/csv;charset=utf-8');
    ui.toast('Exported ' + rows.length + ' invoices', 'success');
  }

  /* ------------------------------------------------------------ editor */
  function openEditor(inv, preset) {
    var isNew = !inv;
    var data = isNew ? Object.assign(defaultInvoice(), preset || {}) : u.deepClone(inv);
    if (!data.items || !data.items.length) data.items = [blankItem()];

    var form = u.createEl('form', { class: 'form inv-editor', novalidate: true });
    var headerFields = [
      { name: 'memberId', label: 'Member', type: 'select', options: ui.memberOptions(), required: true, col: 'half', placeholder: 'Select member…' },
      { name: 'taxRate', label: 'Tax rate (%)', type: 'number', min: 0, max: 100, step: '0.01', col: 'half' },
      { name: 'issueDate', label: 'Issue date', type: 'date', required: true, col: 'half' },
      { name: 'dueDate', label: 'Due date', type: 'date', required: true, col: 'half',
        validate: function (v, all) { return all.issueDate && v && u.diffDays(v, all.issueDate) < 0 ? 'Due date is before issue date' : null; } }
    ];
    var notesField = [{ name: 'notes', label: 'Notes', type: 'textarea', rows: 2, placeholder: 'Shown on the invoice' }];

    form.innerHTML =
      ui.formFields(headerFields, data) +
      '<div class="quick-items"><span class="muted small">Quick add:</span>' + quickAddButtons() + '</div>' +
      '<div class="line-items"><table class="line-table"><thead><tr><th>Description</th><th class="align-right">Qty</th>' +
      '<th class="align-right">Unit price</th><th class="align-right">Amount</th><th></th></tr></thead><tbody></tbody></table>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-li="add">' + icon('plus', 14) + '<span>Add line</span></button></div>' +
      '<div class="inv-totals-box"></div>' +
      ui.formFields(notesField, data);

    var tbody = form.querySelector('tbody');
    var totalsBox = form.querySelector('.inv-totals-box');

    function lineRow(it, idx) {
      return '<tr data-idx="' + idx + '">' +
        '<td><input class="input" data-k="description" value="' + u.esc(it.description) + '" placeholder="Item description"></td>' +
        '<td class="w-qty"><input class="input align-right" type="number" min="0" step="1" data-k="qty" value="' + u.esc(it.qty) + '"></td>' +
        '<td class="w-price"><input class="input align-right" type="number" min="0" step="0.01" data-k="unitPrice" value="' + u.esc(it.unitPrice) + '"></td>' +
        '<td class="align-right line-amt">' + u.fmtMoney((Number(it.qty) || 0) * (Number(it.unitPrice) || 0)) + '</td>' +
        '<td class="w-act">' + ui.iconButton('trash', { action: 'remove-line', title: 'Remove line', danger: true }) + '</td></tr>';
    }

    function renderLines() {
      tbody.innerHTML = data.items.map(lineRow).join('');
      renderTotals();
    }

    function renderTotals() {
      var rate = u.toNumber(form.querySelector('[name="taxRate"]').value, 0);
      var subtotal = u.sumBy(data.items, function (i) { return (Number(i.qty) || 0) * (Number(i.unitPrice) || 0); });
      var tax = subtotal * rate / 100;
      var paid = inv ? totals(inv).paid : 0;
      totalsBox.innerHTML =
        '<div><span>Subtotal</span><b>' + u.fmtMoney(subtotal) + '</b></div>' +
        '<div><span>Tax (' + rate + '%)</span><b>' + u.fmtMoney(tax) + '</b></div>' +
        '<div class="grand"><span>Total</span><b>' + u.fmtMoney(subtotal + tax) + '</b></div>' +
        (paid ? '<div><span>Paid</span><b>-' + u.fmtMoney(paid) + '</b></div><div class="grand"><span>Balance</span><b>' + u.fmtMoney(subtotal + tax - paid) + '</b></div>' : '');
    }

    tbody.addEventListener('input', function (e) {
      var inp = e.target.closest('[data-k]');
      if (!inp) return;
      var tr = inp.closest('tr');
      var idx = +tr.getAttribute('data-idx');
      var k = inp.getAttribute('data-k');
      data.items[idx][k] = k === 'description' ? inp.value : u.toNumber(inp.value, 0);
      var it = data.items[idx];
      tr.querySelector('.line-amt').textContent = u.fmtMoney((Number(it.qty) || 0) * (Number(it.unitPrice) || 0));
      renderTotals();
    });
    form.addEventListener('click', function (e) {
      var b = e.target.closest('[data-li], [data-action="remove-line"], [data-quick]');
      if (!b) return;
      if (b.getAttribute('data-li') === 'add') {
        data.items.push(blankItem());
        renderLines();
        var inputs = tbody.querySelectorAll('[data-k="description"]');
        if (inputs.length) inputs[inputs.length - 1].focus();
      } else if (b.getAttribute('data-action') === 'remove-line') {
        var idx = +b.closest('tr').getAttribute('data-idx');
        data.items.splice(idx, 1);
        if (!data.items.length) data.items.push(blankItem());
        renderLines();
      } else if (b.hasAttribute('data-quick')) {
        var q = quickItem(b.getAttribute('data-quick'));
        if (!q) return;
        if (data.items.length === 1 && !data.items[0].description && !data.items[0].unitPrice) data.items = [];
        data.items.push(q);
        renderLines();
      }
    });
    form.querySelector('[name="taxRate"]').addEventListener('input', renderTotals);

    var allFields = headerFields.concat(notesField);

    function save(close, andSend) {
      var r = ui.readForm(form, allFields);
      var items = data.items.filter(function (i) { return String(i.description || '').trim() || Number(i.unitPrice); })
        .map(function (i) {
          return { description: String(i.description || '').trim() || 'Item', qty: Number(i.qty) || 0, unitPrice: u.round(Number(i.unitPrice) || 0, 2) };
        });
      if (!items.length) r.errors._items = 'Add at least one line item';
      if (Object.keys(r.errors).length) {
        ui.showErrors(form, r.errors);
        if (r.errors._items) ui.toast(r.errors._items, 'warning');
        return;
      }
      var rec = {
        memberId: r.values.memberId,
        taxRate: u.toNumber(r.values.taxRate, 0),
        issueDate: r.values.issueDate,
        dueDate: r.values.dueDate,
        notes: r.values.notes,
        items: items
      };
      var saved;
      if (isNew) {
        rec.number = store.nextInvoiceNumber();
        rec.status = andSend ? 'sent' : 'draft';
        saved = store.insert('invoices', rec);
      } else {
        saved = store.update('invoices', inv.id, rec);
        if (andSend && saved.status === 'draft') saved = store.update('invoices', inv.id, { status: 'sent', sentAt: u.nowISO() });
      }
      syncInvoiceStatus(saved.id);
      ui.toast((isNew ? 'Created ' : 'Saved ') + saved.number + (andSend ? ' and marked as sent' : ''), 'success');
      close();
      if (isNew) GM.router.navigate('/invoices/' + saved.id);
    }

    var m = ui.modal({
      title: isNew ? 'New invoice' : 'Edit ' + inv.number,
      size: 'lg',
      body: form,
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save & send', kind: 'secondary', icon: 'send', onClick: function (close) { save(close, true); } },
        { label: isNew ? 'Save draft' : 'Save', kind: 'primary', onClick: function (close) { save(close, false); } }
      ]
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); save(m.close, false); });
    renderLines();
    return m;
  }

  function quickAddButtons() {
    var plans = store.list('plans', function (p) { return p.active !== false; }).slice(0, 4);
    var btns = plans.map(function (p) {
      return '<button type="button" class="chip" data-quick="plan:' + p.id + '">' + u.esc(p.name) + '</button>';
    });
    btns.push('<button type="button" class="chip" data-quick="pt">PT session</button>');
    btns.push('<button type="button" class="chip" data-quick="fee">Late fee</button>');
    return btns.join('');
  }

  function quickItem(key) {
    if (key.indexOf('plan:') === 0) {
      var p = store.get('plans', key.slice(5));
      if (!p) return null;
      return { description: p.name + ' membership (' + (p.billing || 'monthly') + ')', qty: 1, unitPrice: Number(p.price) || 0 };
    }
    if (key === 'pt') return { description: 'Personal training session (60 min)', qty: 1, unitPrice: 65 };
    if (key === 'fee') return { description: 'Late payment fee', qty: 1, unitPrice: 15 };
    return null;
  }

  /* ------------------------------------------------------------ detail */
  function invoiceDocHTML(inv) {
    var s = store.getSettings();
    var m = store.get('members', inv.memberId);
    var t = totals(inv);
    var st = effectiveStatus(inv);
    var payments = u.sortBy(store.list('payments', function (p) { return p.invoiceId === inv.id; }), 'date');
    return '<article class="invoice-doc' + (st === 'void' ? ' is-void' : '') + (st === 'paid' ? ' is-paid' : '') + '">' +
      (st === 'void' || st === 'paid' ? '<div class="inv-stamp">' + st.toUpperCase() + '</div>' : '') +
      '<header class="inv-head"><div class="inv-brand"><div class="brand-mark">' + icon('dumbbell', 22) + '</div><div>' +
      '<h2>' + u.esc(s.gymName) + '</h2><p class="muted">' + u.esc(s.tagline || '') + '</p></div></div>' +
      '<div class="inv-meta"><h3>INVOICE</h3><div class="inv-number">' + u.esc(inv.number) + '</div>' +
      '<dl><dt>Issued</dt><dd>' + u.fmtDate(inv.issueDate) + '</dd><dt>Due</dt><dd>' + u.fmtDate(inv.dueDate) + '</dd>' +
      '<dt>Status</dt><dd>' + ui.statusBadge(st) + '</dd></dl></div></header>' +
      '<section class="inv-parties"><div><h4>Bill to</h4>' +
      (m ? '<p><b>' + u.esc(u.fullName(m)) + '</b><br>' + u.esc(m.email || '') + '<br>' + u.esc(m.phone || '') +
        (m.address ? '<br>' + u.esc(m.address) : '') + '</p>' : '<p class="muted">Walk-in customer</p>') +
      '</div><div><h4>Membership</h4><p>' + (m ? u.esc(store.planName(m.planId)) + '<br><span class="muted">Member #' + u.esc(m.barcode || m.id.slice(-6)) + '</span>' : '—') + '</p></div></section>' +
      '<table class="inv-items"><thead><tr><th>#</th><th>Description</th><th class="align-right">Qty</th><th class="align-right">Unit price</th><th class="align-right">Amount</th></tr></thead><tbody>' +
      (inv.items || []).map(function (it, i) {
        return '<tr><td>' + (i + 1) + '</td><td>' + u.esc(it.description) + '</td><td class="align-right">' + u.esc(it.qty) +
          '</td><td class="align-right">' + u.fmtMoney(it.unitPrice) + '</td><td class="align-right">' + u.fmtMoney((Number(it.qty) || 0) * (Number(it.unitPrice) || 0)) + '</td></tr>';
      }).join('') +
      '</tbody></table>' +
      '<div class="inv-summary"><div class="inv-notes">' + (inv.notes ? '<h4>Notes</h4><p>' + u.esc(inv.notes) + '</p>' : '') +
      '<h4>Payment terms</h4><p class="muted">Payable within ' + Math.max(0, u.diffDays(inv.dueDate, inv.issueDate)) + ' days of issue. Thank you for training with us!</p></div>' +
      '<dl class="inv-sum"><dt>Subtotal</dt><dd>' + u.fmtMoney(t.subtotal) + '</dd>' +
      '<dt>Tax (' + (Number(inv.taxRate) || 0) + '%)</dt><dd>' + u.fmtMoney(t.tax) + '</dd>' +
      '<dt class="grand">Total</dt><dd class="grand">' + u.fmtMoney(t.total) + '</dd>' +
      '<dt>Paid</dt><dd>' + u.fmtMoney(t.paid) + '</dd>' +
      '<dt class="grand">Balance due</dt><dd class="grand">' + u.fmtMoney(Math.max(0, t.balance)) + '</dd></dl></div>' +
      (payments.length ? '<section class="inv-payments"><h4>Payments</h4><table class="inv-items small"><tbody>' + payments.map(function (p) {
        return '<tr><td>' + u.fmtDate(p.date) + '</td><td>' + u.esc(u.titleCase(p.method)) + '</td><td>' + ui.statusBadge(p.status) +
          '</td><td class="align-right">' + u.fmtMoney(p.amount) + '</td></tr>';
      }).join('') + '</tbody></table></section>' : '') +
      '<footer class="inv-foot muted">' + u.esc(s.gymName) + ' · Generated ' + u.fmtDate(new Date()) + '</footer></article>';
  }

  function printInvoice(inv) {
    var host = document.getElementById('printArea');
    if (!host) {
      host = u.createEl('div', { id: 'printArea', class: 'print-area' });
      document.body.appendChild(host);
    }
    host.innerHTML = invoiceDocHTML(inv);
    document.body.classList.add('printing-doc');
    var cleanup = function () {
      document.body.classList.remove('printing-doc');
      host.innerHTML = '';
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(function () { window.print(); setTimeout(cleanup, 500); }, 50);
  }

  function renderDetail(ctx) {
    var el = ctx.el;
    var id = ctx.params.id;

    function draw() {
      var inv = store.get('invoices', id);
      if (!inv) {
        el.innerHTML = ui.emptyState({ icon: 'file', title: 'Invoice not found', message: 'It may have been deleted.',
          action: '<a class="btn btn-primary" href="#/invoices">Back to invoices</a>' });
        return;
      }
      var st = effectiveStatus(inv);
      var t = totals(inv);
      var m = store.get('members', inv.memberId);
      var actions = '';
      if (st === 'draft') actions += ui.button('Mark sent', { icon: 'send', action: 'send' });
      if (st === 'sent' || st === 'overdue') actions += ui.button('Record payment', { icon: 'dollar', kind: 'primary', action: 'pay' });
      if (st !== 'void' && st !== 'paid') actions += ui.button('Edit', { icon: 'edit', action: 'edit' });
      actions += ui.button('Print', { icon: 'printer', action: 'print' });
      actions += ui.iconButton('more', { action: 'more', title: 'More actions' });

      var otherOpen = m ? store.list('invoices', function (i) { return i.memberId === m.id && i.id !== inv.id && isOpen(i); }) : [];
      var timeline = buildTimeline(inv);

      el.innerHTML =
        ui.pageHeader({
          title: inv.number,
          back: '/invoices',
          subtitle: (m ? u.fullName(m) + ' · ' : '') + 'Issued ' + u.fmtDate(inv.issueDate) + ' · ' + u.fmtMoney(t.total),
          actions: actions
        }) +
        '<div class="inv-detail">' +
        '<div class="inv-detail-main">' + invoiceDocHTML(inv) + '</div>' +
        '<aside class="inv-detail-side">' +
        ui.card('Summary', ui.keyValue([
          ['Status', ui.statusBadge(st), true],
          ['Total', u.fmtMoney(t.total)],
          ['Paid', u.fmtMoney(t.paid)],
          ['Balance', '<b class="' + (t.balance > 0.005 ? 'text-danger' : 'text-success') + '">' + u.fmtMoney(Math.max(0, t.balance)) + '</b>', true],
          st === 'overdue' ? ['Days overdue', String(daysOverdue(inv))] : null,
          ['Due', u.fmtDate(inv.dueDate) + (st === 'sent' ? ' (' + u.relativeTime(u.endOfDay(inv.dueDate)) + ')' : '')]
        ]) + (t.total > 0 ? '<div class="pay-progress">' + ui.progress(t.paid, t.total, 'success') +
          '<small class="muted">' + Math.round(Math.min(100, t.paid / t.total * 100)) + '% paid</small></div>' : '')) +
        (m ? ui.card('Member', ui.personCell(m, m.email, '#/members/' + m.id) +
          '<div class="mt-sm">' + ui.statusBadge(store.membershipState(m)) + ' <span class="muted small">' + u.esc(store.planName(m.planId)) + '</span></div>' +
          (otherOpen.length ? '<p class="small mt-sm text-warning">' + icon('alert', 14) + ' ' + u.pluralize(otherOpen.length, 'other open invoice') + ' (' +
            u.fmtMoney(u.sumBy(otherOpen, function (i) { return totals(i).balance; })) + ')</p>' : '')) : '') +
        ui.card('History', '<ul class="timeline">' + timeline.map(function (ev) {
          return '<li><span class="tl-dot tl-' + ev.kind + '"></span><div><b>' + u.esc(ev.label) + '</b><small class="muted">' + u.fmtDateTime(ev.at) + '</small></div></li>';
        }).join('') + '</ul>') +
        '</aside></div>';
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var inv = store.get('invoices', id);
      if (!inv) return;
      var a = b.getAttribute('data-action');
      if (a === 'send') sendInvoice(inv);
      if (a === 'pay') recordPayment(inv);
      if (a === 'edit') openEditor(inv);
      if (a === 'print') printInvoice(inv);
      if (a === 'more') {
        var st = effectiveStatus(inv);
        var items = [
          { label: 'Duplicate', icon: 'copy', onClick: function () { duplicateInvoice(inv); } },
          { label: 'Download CSV', icon: 'download', onClick: function () { exportCSV([inv]); } }
        ];
        if (inv.memberId) items.push({ label: 'View member', icon: 'user', onClick: function () { GM.router.navigate('/members/' + inv.memberId); } });
        if (st !== 'void' && st !== 'paid') { items.push({ divider: true }); items.push({ label: 'Void invoice', icon: 'x', danger: true, onClick: function () { voidInvoice(inv); } }); }
        if (st === 'draft' || st === 'void') items.push({ label: 'Delete', icon: 'trash', danger: true, onClick: function () { deleteInvoice(inv, function () { GM.router.navigate('/invoices'); }); } });
        ui.dropdown(b, items);
      }
    });

    draw();
    return store.subscribe(function (evt) {
      if (evt.collection === 'invoices' || evt.collection === 'payments' || evt.type === 'reset') draw();
    });
  }

  function buildTimeline(inv) {
    var ev = [{ label: 'Invoice created', at: inv.createdAt || inv.issueDate, kind: 'info' }];
    if (inv.sentAt) ev.push({ label: 'Marked as sent', at: inv.sentAt, kind: 'info' });
    store.list('payments', function (p) { return p.invoiceId === inv.id; }).forEach(function (p) {
      ev.push({
        label: (p.status === 'refunded' ? 'Refunded ' : 'Payment ') + u.fmtMoney(p.amount) + ' (' + u.titleCase(p.method) + ')',
        at: p.createdAt || p.date, kind: p.status === 'refunded' ? 'warning' : 'success'
      });
    });
    if (inv.voidedAt) ev.push({ label: 'Voided', at: inv.voidedAt, kind: 'danger' });
    return u.sortBy(ev, function (e) { return u.toDate(e.at).getTime(); }, 'desc');
  }

  /* ------------------------------------------------------------ routes */
  GM.router.register('/invoices', renderList);
  GM.router.register('/invoices/new', function (ctx) {
    var cleanup = renderList(ctx);
    openEditor(null, { memberId: ctx.query.member || '' });
    return cleanup;
  });
  GM.router.register('/invoices/:id', renderDetail);

  GM.invoices = {
    openEditor: openEditor,
    recordPayment: recordPayment,
    printInvoice: printInvoice,
    syncStatus: syncInvoiceStatus,
    effectiveStatus: effectiveStatus,
    computeAging: computeAging
  };
})(window.GM);
