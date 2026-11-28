/* ==========================================================================
   GymFlow - modules/inventory.js
   Products & stock: CRUD, receive / shrink adjustments with reasons,
   low-stock filter, stock valuation, margins, best sellers, reorder list.
   Stock movements are kept on each product as `movements` (latest 50).
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var REASONS_IN = ['Supplier delivery', 'Customer return', 'Stock count correction', 'Transfer in'];
  var REASONS_OUT = ['Damaged', 'Expired', 'Theft / loss', 'Staff use', 'Stock count correction', 'Transfer out'];

  GM.nav.add({
    path: '/inventory', label: 'Inventory', icon: 'box', section: 'Operations', order: 30,
    badge: function () {
      var n = store.count('products', function (p) { return p.active !== false && p.stock <= p.reorderLevel; });
      return n || '';
    }
  });

  /* ------------------------------------------------------------ helpers */
  function stockState(p) {
    if (p.active === false) return 'inactive';
    var s = Number(p.stock) || 0;
    if (s <= 0) return 'out-of-stock';
    if (s <= (Number(p.reorderLevel) || 0)) return 'low-stock';
    return 'in-stock';
  }

  function margin(p) {
    var price = Number(p.price) || 0, cost = Number(p.cost) || 0;
    return price ? (price - cost) / price * 100 : 0;
  }

  function salesStats(days) {
    var since = days ? u.addDays(new Date(), -days) : null;
    var stats = {};
    store.all('sales').forEach(function (s) {
      if (s.status === 'refunded') return;
      if (since && u.toDate(s.date) < since) return;
      (s.items || []).forEach(function (it) {
        var k = it.productId;
        stats[k] = stats[k] || { qty: 0, revenue: 0, profit: 0 };
        stats[k].qty += Number(it.qty) || 0;
        stats[k].revenue += (Number(it.qty) || 0) * (Number(it.price) || 0);
        stats[k].profit += (Number(it.qty) || 0) * ((Number(it.price) || 0) - (Number(it.cost) || 0));
      });
    });
    return stats;
  }

  /* Suggested reorder quantity: cover ~30 days of sales velocity plus reorder level. */
  function suggestedOrder(p, velocity) {
    var perDay = (velocity && velocity.qty ? velocity.qty / 30 : 0);
    var target = Math.ceil(perDay * 30 + (Number(p.reorderLevel) || 0) * 2);
    return Math.max(0, target - (Number(p.stock) || 0));
  }

  function daysOfCover(p, velocity) {
    var perDay = velocity && velocity.qty ? velocity.qty / 30 : 0;
    if (!perDay) return null;
    return Math.floor((Number(p.stock) || 0) / perDay);
  }

  function addMovement(p, delta, reason, note) {
    var movements = (p.movements || []).slice();
    movements.unshift({ at: u.nowISO(), delta: delta, reason: reason, note: note || '', after: (Number(p.stock) || 0) + delta });
    return movements.slice(0, 50);
  }

  /* --------------------------------------------------------------- page */
  function render(ctx) {
    var el = ctx.el;
    var filter = ctx.query.filter || '';
    var category = ctx.query.category || '';
    var stats30 = salesStats(30);
    var tbl;

    function summary() {
      var all = store.list('products', function (p) { return p.active !== false; });
      return {
        count: all.length,
        units: u.sumBy(all, 'stock'),
        costValue: u.sumBy(all, function (p) { return (Number(p.stock) || 0) * (Number(p.cost) || 0); }),
        retailValue: u.sumBy(all, function (p) { return (Number(p.stock) || 0) * (Number(p.price) || 0); }),
        low: all.filter(function (p) { return stockState(p) === 'low-stock'; }).length,
        out: all.filter(function (p) { return stockState(p) === 'out-of-stock'; }).length,
        avgMargin: u.avgBy(all, margin)
      };
    }

    function draw() {
      var s = summary();
      var cats = u.uniq(store.all('products').map(function (p) { return p.category || 'Other'; })).sort();
      el.innerHTML =
        ui.pageHeader({
          title: 'Inventory',
          subtitle: u.pluralize(s.count, 'active product') + ' · ' + u.fmtNumber(s.units) + ' units on hand',
          actions: ui.button('Reorder list', { icon: 'clipboard', action: 'reorder' }) +
            ui.button('Export CSV', { icon: 'download', action: 'export' }) +
            ui.button('Add product', { icon: 'plus', kind: 'primary', action: 'new' })
        }) +
        '<div class="stat-grid">' +
        ui.statCard({ label: 'Stock value (cost)', value: u.fmtMoney(s.costValue, { decimals: 0 }), icon: 'database', color: '#4f46e5', sub: 'Retail ' + u.fmtMoney(s.retailValue, { decimals: 0 }) }) +
        ui.statCard({ label: 'Potential profit', value: u.fmtMoney(s.retailValue - s.costValue, { decimals: 0 }), icon: 'trending', color: '#059669', sub: 'Avg margin ' + u.fmtPercent(s.avgMargin) }) +
        ui.statCard({ label: 'Low stock', value: String(s.low), icon: 'alert', color: '#d97706', sub: 'At or below reorder level', href: '#/inventory?filter=low' }) +
        ui.statCard({ label: 'Out of stock', value: String(s.out), icon: 'x', color: '#dc2626', sub: 'Unavailable at POS', href: '#/inventory?filter=out' }) +
        '</div>' +
        '<div class="billing-grid wide-left">' +
        '<section class="card"><div class="card-header"><h3 class="card-title">Best sellers · last 30 days</h3></div><div class="card-body"><div class="inv-best"></div></div></section>' +
        '<section class="card"><div class="card-header"><h3 class="card-title">Stock value by category</h3></div><div class="card-body"><div class="inv-cat"></div></div></section>' +
        '</div>' +
        '<div class="card"><div class="card-body flush"><div class="inv-products"></div></div></div>';

      drawCharts();

      var toolbar = ui.segmented('filter', [
        { value: '', label: 'All' },
        { value: 'low', label: 'Low' },
        { value: 'out', label: 'Out' },
        { value: 'inactive', label: 'Archived' }
      ], filter) + ui.filterSelect('category', 'All categories', cats, category);

      tbl = ui.table({
        el: el.querySelector('.inv-products'),
        rows: filtered(),
        searchKeys: ['name', 'sku', 'category'],
        searchPlaceholder: 'Search name, SKU, category…',
        toolbar: toolbar,
        pageSize: 20,
        initialSort: { key: 'name', dir: 'asc' },
        empty: 'No products match.',
        onRowClick: function (p) { openDetail(p); },
        rowClass: function (p) { var st = stockState(p); return st === 'out-of-stock' ? 'row-danger' : st === 'low-stock' ? 'row-warning' : st === 'inactive' ? 'row-muted' : ''; },
        columns: [
          { key: 'name', label: 'Product', render: function (p) {
            var c = u.colorFor(p.category);
            return '<div class="prod-cell"><span class="prod-swatch" style="background:' + u.hexToRgba(c, 0.15) + ';color:' + c + '">' + icon('box', 14) + '</span>' +
              '<div><b>' + u.esc(p.name) + '</b><div class="small muted">' + u.esc(p.sku || '') + '</div></div></div>';
          } },
          { key: 'category', label: 'Category' },
          { key: 'price', label: 'Price', align: 'right', render: function (p) { return u.fmtMoney(p.price); } },
          { key: 'cost', label: 'Cost', align: 'right', render: function (p) { return u.fmtMoney(p.cost); } },
          { key: 'margin', label: 'Margin', align: 'right', sortValue: margin, render: function (p) {
            var mg = margin(p);
            return '<span class="' + (mg < 20 ? 'text-danger' : mg < 40 ? 'text-warning' : 'text-success') + '">' + u.fmtPercent(mg, 0) + '</span>';
          } },
          { key: 'stock', label: 'Stock', align: 'right', render: function (p) {
            return '<div class="stock-cell"><b>' + u.fmtNumber(p.stock) + '</b>' + ui.progress(Number(p.stock) || 0, Math.max(1, (Number(p.reorderLevel) || 1) * 4),
              stockState(p) === 'in-stock' ? 'success' : stockState(p) === 'low-stock' ? 'warning' : 'danger') + '</div>';
          } },
          { key: 'sold30', label: 'Sold 30d', align: 'right', sortValue: function (p) { return (stats30[p.id] || {}).qty || 0; },
            render: function (p) { return u.fmtNumber((stats30[p.id] || {}).qty || 0); } },
          { key: 'state', label: 'Status', sortValue: stockState, render: function (p) { return ui.statusBadge(stockState(p)); } },
          { key: '', label: '', sortable: false, align: 'right', render: function (p) {
            return ui.iconButton('plus', { action: 'receive', id: p.id, title: 'Receive stock' }) +
              ui.iconButton('more', { action: 'menu', id: p.id, title: 'More' });
          } }
        ]
      });

      ui.bindSegmented(el, 'filter', function (v) { filter = v; GM.router.setQuery({ filter: v }); tbl.update(filtered()); });
      var catSel = el.querySelector('[data-filter="category"]');
      if (catSel) catSel.addEventListener('change', function () { category = catSel.value; GM.router.setQuery({ category: category }); tbl.update(filtered()); });
    }

    function filtered() {
      return store.list('products', function (p) {
        var st = stockState(p);
        if (filter === 'inactive') { if (st !== 'inactive') return false; }
        else if (st === 'inactive') return false;
        if (filter === 'low' && st !== 'low-stock' && st !== 'out-of-stock') return false;
        if (filter === 'out' && st !== 'out-of-stock') return false;
        if (category && (p.category || 'Other') !== category) return false;
        return true;
      });
    }

    function drawCharts() {
      var best = u.sortBy(Object.keys(stats30).map(function (id) {
        var p = store.get('products', id);
        return { id: id, name: p ? p.name : 'Removed product', qty: stats30[id].qty, revenue: stats30[id].revenue };
      }), 'qty', 'desc').slice(0, 8);
      var bestEl = el.querySelector('.inv-best');
      if (!best.length) bestEl.innerHTML = '<div class="chart-empty">No sales in the last 30 days</div>';
      else {
        var maxQ = best[0].qty || 1;
        bestEl.innerHTML = '<div class="best-list">' + best.map(function (b, i) {
          return '<div class="best-row"><span class="best-rank">' + (i + 1) + '</span><span class="best-name">' + u.esc(b.name) + '</span>' +
            '<div class="best-bar"><i style="width:' + (b.qty / maxQ * 100).toFixed(1) + '%"></i></div>' +
            '<span class="best-qty">' + b.qty + '</span><span class="best-rev muted">' + u.fmtMoney(b.revenue, { decimals: 0 }) + '</span></div>';
        }).join('') + '</div>';
      }
      var byCat = u.groupBy(store.list('products', function (p) { return p.active !== false; }), function (p) { return p.category || 'Other'; });
      GM.charts.donut(el.querySelector('.inv-cat'), {
        height: 190, centerLabel: 'At cost',
        format: function (v) { return u.fmtMoney(v, { decimals: 0 }); },
        items: Object.keys(byCat).sort().map(function (c) {
          return { label: c, value: u.round(u.sumBy(byCat[c], function (p) { return (Number(p.stock) || 0) * (Number(p.cost) || 0); }), 2), color: u.colorFor(c) };
        })
      });
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      var p = b.getAttribute('data-id') ? store.get('products', b.getAttribute('data-id')) : null;
      if (a === 'new') openEditor(null);
      if (a === 'export') exportCSV(tbl.getRows());
      if (a === 'reorder') reorderList();
      if (a === 'receive' && p) adjustStock(p, 'in');
      if (a === 'menu' && p) productMenu(b, p);
    });

    draw();
    var refresh = u.debounce(function () { stats30 = salesStats(30); draw(); }, 50);
    return store.subscribe(function (evt) {
      if (evt.collection === 'products' || evt.collection === 'sales' || evt.type === 'reset' || evt.type === 'settings') refresh();
    });
  }

  function productMenu(anchor, p) {
    var items = [
      { label: 'Details', icon: 'eye', onClick: function () { openDetail(p); } },
      { label: 'Edit', icon: 'edit', onClick: function () { openEditor(p); } },
      { label: 'Receive stock', icon: 'plus', onClick: function () { adjustStock(p, 'in'); } },
      { label: 'Remove stock', icon: 'minus', onClick: function () { adjustStock(p, 'out'); } },
      { label: 'Set stock count', icon: 'clipboard', onClick: function () { adjustStock(p, 'count'); } },
      { label: 'Duplicate', icon: 'copy', onClick: function () { duplicate(p); } },
      { divider: true }
    ];
    if (p.active === false) items.push({ label: 'Restore', icon: 'refresh', onClick: function () { store.update('products', p.id, { active: true }); ui.toast('Product restored', 'success'); } });
    else items.push({ label: 'Archive', icon: 'inbox', onClick: function () { store.update('products', p.id, { active: false }); ui.toast('Product archived', 'success'); } });
    items.push({ label: 'Delete', icon: 'trash', danger: true, onClick: function () { removeProduct(p); } });
    ui.dropdown(anchor, items);
  }

  /* ----------------------------------------------------------- editor */
  function productFields(existing) {
    var s = store.getSettings();
    return [
      { name: 'name', label: 'Product name', required: true },
      { name: 'sku', label: 'SKU', col: 'half', required: true, help: 'Scan or type at POS',
        validate: function (v) {
          var dup = store.list('products', function (p) { return String(p.sku).toLowerCase() === String(v).toLowerCase() && (!existing || p.id !== existing.id); });
          return dup.length ? 'SKU already used by ' + dup[0].name : null;
        } },
      { name: 'category', label: 'Category', type: 'select', options: s.productCategories || [], required: true, col: 'half' },
      { name: 'price', label: 'Sell price', type: 'number', min: 0, step: '0.01', required: true, col: 'third' },
      { name: 'cost', label: 'Unit cost', type: 'number', min: 0, step: '0.01', required: true, col: 'third' },
      { name: 'reorderLevel', label: 'Reorder level', type: 'number', min: 0, step: 1, required: true, col: 'third' },
      existing ? null : { name: 'stock', label: 'Opening stock', type: 'number', min: 0, step: 1, col: 'half' },
      { name: 'supplier', label: 'Supplier', col: existing ? 'full' : 'half', placeholder: 'e.g. Northside Wholesale' },
      { name: 'description', label: 'Description', type: 'textarea', rows: 2 },
      { name: 'active', label: 'Available for sale', type: 'checkbox' }
    ].filter(Boolean);
  }

  function nextSku(category) {
    var prefix = String(category || 'GEN').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'GEN';
    var n = 1;
    var taken = {};
    store.all('products').forEach(function (p) { taken[p.sku] = 1; });
    while (taken[prefix + '-' + u.pad(n, 3)]) n++;
    return prefix + '-' + u.pad(n, 3);
  }

  function openEditor(p) {
    var s = store.getSettings();
    var fields = productFields(p);
    var cat = p ? p.category : (s.productCategories || ['Other'])[0];
    var values = p ? u.deepClone(p) : { category: cat, sku: nextSku(cat), price: '', cost: '', reorderLevel: 5, stock: 0, active: true };
    var m = ui.formModal({
      title: p ? 'Edit ' + p.name : 'Add product',
      fields: fields,
      values: values,
      submitLabel: p ? 'Save' : 'Add product',
      extraHTML: '<div class="margin-preview muted small"></div>',
      onSubmit: function (v) {
        if (v.cost > v.price && v.price > 0) {
          // allowed, but warn
          ui.toast('Heads up: cost is higher than price', 'warning');
        }
        if (p) {
          store.update('products', p.id, v);
          ui.toast('Product saved', 'success');
        } else {
          var stock = Number(v.stock) || 0;
          v.stock = stock;
          v.movements = stock ? [{ at: u.nowISO(), delta: stock, reason: 'Opening stock', note: '', after: stock }] : [];
          store.insert('products', v);
          ui.toast('Product added', 'success');
        }
      }
    });
    var form = m.el.querySelector('form');
    var preview = m.el.querySelector('.margin-preview');
    function upd() {
      var price = u.toNumber(form.querySelector('[name="price"]').value, 0);
      var cost = u.toNumber(form.querySelector('[name="cost"]').value, 0);
      preview.innerHTML = price ? 'Margin: <b>' + u.fmtPercent((price - cost) / price * 100) + '</b> · profit per unit <b>' + u.fmtMoney(price - cost) + '</b>' : '';
    }
    form.addEventListener('input', upd);
    if (!p) {
      form.querySelector('[name="category"]').addEventListener('change', function (e) {
        var skuInput = form.querySelector('[name="sku"]');
        if (/^[A-Z]{1,3}-\d{3}$/.test(skuInput.value)) skuInput.value = nextSku(e.target.value);
      });
    }
    upd();
  }

  function duplicate(p) {
    var copy = u.deepClone(p);
    delete copy.id; delete copy.createdAt; delete copy.updatedAt;
    copy.name = p.name + ' (copy)';
    copy.sku = nextSku(p.category);
    copy.stock = 0;
    copy.movements = [];
    var rec = store.insert('products', copy);
    ui.toast('Duplicated as ' + rec.sku, 'success');
    openEditor(rec);
  }

  function removeProduct(p) {
    var sold = store.count('sales', function (s) { return (s.items || []).some(function (i) { return i.productId === p.id; }); });
    var msg = sold ? p.name + ' appears in ' + u.pluralize(sold, 'sale') + '. Archiving keeps history intact. Delete anyway?' : 'Delete ' + p.name + '?';
    ui.confirm(msg, { title: 'Delete product', okLabel: 'Delete', danger: true }).then(function (ok) {
      if (!ok) return;
      store.remove('products', p.id);
      ui.toast('Product deleted', 'success');
    });
  }

  /* ------------------------------------------------------------ stock */
  function adjustStock(p, mode) {
    var titles = { 'in': 'Receive stock', out: 'Remove stock', count: 'Stock count' };
    var fields;
    if (mode === 'count') {
      fields = [
        { name: 'qty', label: 'Counted quantity', type: 'number', min: 0, step: 1, required: true, help: 'System shows ' + p.stock + ' on hand' },
        { name: 'note', label: 'Note', type: 'text' }
      ];
    } else {
      fields = [
        { name: 'qty', label: 'Quantity', type: 'number', min: 1, step: 1, required: true, col: 'half',
          validate: function (v) { return mode === 'out' && v > p.stock ? 'Only ' + p.stock + ' on hand' : null; } },
        { name: 'reason', label: 'Reason', type: 'select', options: mode === 'in' ? REASONS_IN : REASONS_OUT, required: true, col: 'half' },
        mode === 'in' ? { name: 'unitCost', label: 'Unit cost (optional)', type: 'number', min: 0, step: '0.01', col: 'half', help: 'Updates the product cost' } : null,
        { name: 'note', label: 'Note', type: 'text', col: mode === 'in' ? 'half' : 'full', placeholder: mode === 'in' ? 'PO or delivery #' : '' }
      ].filter(Boolean);
    }
    ui.formModal({
      title: titles[mode] + ' — ' + p.name,
      size: 'sm',
      fields: fields,
      values: mode === 'count' ? { qty: p.stock } : { qty: mode === 'in' ? Math.max(1, (Number(p.reorderLevel) || 1) * 2) : 1, reason: mode === 'in' ? REASONS_IN[0] : REASONS_OUT[0] },
      submitLabel: titles[mode],
      onSubmit: function (v) {
        var fresh = store.get('products', p.id);
        var before = Number(fresh.stock) || 0;
        var delta = mode === 'count' ? v.qty - before : mode === 'in' ? v.qty : -v.qty;
        if (mode === 'count' && delta === 0) { ui.toast('Count matches — no change', 'info'); return; }
        var patch = {
          stock: before + delta,
          movements: addMovement(fresh, delta, mode === 'count' ? 'Stock count' : v.reason, v.note)
        };
        if (mode === 'in' && v.unitCost !== '' && v.unitCost !== undefined) {
          // weighted average cost
          var oldCost = Number(fresh.cost) || 0;
          patch.cost = u.round(before + v.qty ? (before * oldCost + v.qty * v.unitCost) / (before + v.qty) : v.unitCost, 2);
        }
        store.update('products', p.id, patch);
        ui.toast((delta > 0 ? '+' : '') + delta + ' ' + fresh.name + ' → ' + patch.stock + ' on hand', 'success');
      }
    });
  }

  /* ----------------------------------------------------------- detail */
  function openDetail(p) {
    var stats = salesStats(30)[p.id] || { qty: 0, revenue: 0, profit: 0 };
    var all = salesStats(0)[p.id] || { qty: 0, revenue: 0, profit: 0 };
    var cover = daysOfCover(p, stats);
    // Weekly units sold for the last 12 weeks.
    var weeks = u.range(12).map(function (i) { return u.isoDate(u.startOfWeek(u.addDays(new Date(), -7 * (11 - i)))); });
    var weekly = weeks.map(function () { return 0; });
    store.all('sales').forEach(function (s) {
      if (s.status === 'refunded') return;
      var wk = u.isoDate(u.startOfWeek(s.date));
      var idx = weeks.indexOf(wk);
      if (idx === -1) return;
      (s.items || []).forEach(function (it) { if (it.productId === p.id) weekly[idx] += it.qty; });
    });

    var body = u.createEl('div', { class: 'prod-detail' });
    body.innerHTML =
      '<div class="prod-detail-head">' + ui.statusBadge(stockState(p)) + ' <span class="muted">' + u.esc(p.sku) + ' · ' + u.esc(p.category) + '</span></div>' +
      '<div class="stat-grid compact">' +
      ui.statCard({ label: 'On hand', value: u.fmtNumber(p.stock), icon: 'box', color: '#4f46e5', sub: 'Reorder at ' + p.reorderLevel }) +
      ui.statCard({ label: 'Sold (30d)', value: u.fmtNumber(stats.qty), icon: 'cart', color: '#059669', sub: u.fmtMoney(stats.revenue) }) +
      ui.statCard({ label: 'Days of cover', value: cover === null ? '—' : String(cover), icon: 'clock', color: cover !== null && cover < 7 ? '#dc2626' : '#0891b2', sub: 'At 30-day pace' }) +
      '</div>' +
      '<div class="prod-chart"></div>' +
      ui.keyValue([
        ['Price', u.fmtMoney(p.price)],
        ['Cost', u.fmtMoney(p.cost)],
        ['Margin', u.fmtPercent(margin(p))],
        ['Lifetime units sold', u.fmtNumber(all.qty)],
        ['Lifetime profit', u.fmtMoney(all.profit)],
        ['Supplier', p.supplier || ''],
        ['Suggested order', u.fmtNumber(suggestedOrder(p, stats)) + ' units']
      ]) +
      '<h4>Stock movements</h4>' +
      ((p.movements || []).length ? '<table class="line-table"><thead><tr><th>When</th><th>Reason</th><th class="align-right">Change</th><th class="align-right">After</th></tr></thead><tbody>' +
        p.movements.slice(0, 15).map(function (mv) {
          return '<tr><td>' + u.fmtDateTime(mv.at) + '</td><td>' + u.esc(mv.reason) + (mv.note ? '<div class="small muted">' + u.esc(mv.note) + '</div>' : '') +
            '</td><td class="align-right ' + (mv.delta > 0 ? 'text-success' : 'text-danger') + '">' + (mv.delta > 0 ? '+' : '') + mv.delta +
            '</td><td class="align-right">' + mv.after + '</td></tr>';
        }).join('') + '</tbody></table>' : '<p class="muted">No manual adjustments recorded. POS sales reduce stock automatically.</p>');

    ui.modal({
      title: p.name, size: 'lg', body: body,
      actions: [
        { label: 'Remove stock', kind: 'ghost', icon: 'minus', onClick: function (close) { close(); adjustStock(p, 'out'); } },
        { label: 'Edit', kind: 'secondary', icon: 'edit', onClick: function (close) { close(); openEditor(p); } },
        { label: 'Receive stock', kind: 'primary', icon: 'plus', onClick: function (close) { close(); adjustStock(p, 'in'); } }
      ]
    });
    GM.charts.bar(body.querySelector('.prod-chart'), {
      height: 170,
      labels: weeks.map(function (w) { return u.fmtDate(w, 'short'); }),
      series: [{ name: 'Units sold', values: weekly, color: u.colorFor(p.category) }]
    });
  }

  /* ---------------------------------------------------------- reorder */
  function reorderList() {
    var stats = salesStats(30);
    var rows = store.list('products', function (p) { return p.active !== false && p.stock <= p.reorderLevel; })
      .map(function (p) {
        var qty = suggestedOrder(p, stats[p.id]);
        return { id: p.id, product: p, qty: Math.max(qty, 1) };
      });
    rows = u.sortBy(rows, function (r) { return r.product.stock - r.product.reorderLevel; });
    var body = u.createEl('div', { class: 'reorder' });
    if (!rows.length) {
      body.innerHTML = ui.emptyState({ icon: 'checkCircle', title: 'Nothing to reorder', message: 'All products are above their reorder level.' });
      ui.modal({ title: 'Reorder list', body: body, size: 'md' });
      return;
    }
    function draw() {
      var total = u.sumBy(rows, function (r) { return r.qty * (Number(r.product.cost) || 0); });
      body.innerHTML = '<p class="muted">Suggested quantities cover 30 days of sales plus a safety buffer. Adjust as needed.</p>' +
        '<table class="line-table"><thead><tr><th>Product</th><th>Supplier</th><th class="align-right">On hand</th><th class="align-right">Reorder at</th>' +
        '<th class="align-right">Order qty</th><th class="align-right">Est. cost</th></tr></thead><tbody>' +
        rows.map(function (r, i) {
          return '<tr data-i="' + i + '"><td><b>' + u.esc(r.product.name) + '</b><div class="small muted">' + u.esc(r.product.sku) + '</div></td>' +
            '<td>' + u.esc(r.product.supplier || '—') + '</td>' +
            '<td class="align-right">' + r.product.stock + '</td><td class="align-right">' + r.product.reorderLevel + '</td>' +
            '<td class="w-qty"><input class="input align-right" type="number" min="0" step="1" value="' + r.qty + '"></td>' +
            '<td class="align-right">' + u.fmtMoney(r.qty * (Number(r.product.cost) || 0)) + '</td></tr>';
        }).join('') +
        '</tbody><tfoot><tr><th colspan="5">Estimated order total</th><th class="align-right">' + u.fmtMoney(total) + '</th></tr></tfoot></table>';
    }
    body.addEventListener('change', function (e) {
      var tr = e.target.closest('tr[data-i]');
      if (!tr) return;
      rows[+tr.getAttribute('data-i')].qty = Math.max(0, Math.floor(u.toNumber(e.target.value, 0)));
      draw();
    });
    draw();
    ui.modal({
      title: 'Reorder list (' + rows.length + ')', size: 'lg', body: body,
      actions: [
        { label: 'Close', kind: 'ghost' },
        { label: 'Export CSV', kind: 'secondary', icon: 'download', onClick: function () {
          var csv = u.toCSV(rows.filter(function (r) { return r.qty > 0; }), [
            { key: 'sku', label: 'SKU', value: function (r) { return r.product.sku; } },
            { key: 'name', label: 'Product', value: function (r) { return r.product.name; } },
            { key: 'supplier', label: 'Supplier', value: function (r) { return r.product.supplier || ''; } },
            { key: 'stock', label: 'On hand', value: function (r) { return r.product.stock; } },
            { key: 'qty', label: 'Order qty' },
            { key: 'cost', label: 'Unit cost', value: function (r) { return (Number(r.product.cost) || 0).toFixed(2); } },
            { key: 'total', label: 'Line total', value: function (r) { return (r.qty * (Number(r.product.cost) || 0)).toFixed(2); } }
          ]);
          u.download('reorder-' + u.todayISO() + '.csv', csv, 'text/csv;charset=utf-8');
        } },
        { label: 'Mark all received', kind: 'primary', icon: 'check', onClick: function (close) {
          ui.confirm('Add the order quantities to stock now?', { okLabel: 'Receive all' }).then(function (ok) {
            if (!ok) return;
            var n = 0;
            rows.forEach(function (r) {
              if (!r.qty) return;
              var p = store.get('products', r.id);
              if (!p) return;
              store.update('products', p.id, { stock: (Number(p.stock) || 0) + r.qty, movements: addMovement(p, r.qty, 'Supplier delivery', 'Reorder list') }, { silent: true });
              n++;
            });
            store.replaceAll('products', store.all('products'));
            ui.toast('Received stock for ' + u.pluralize(n, 'product'), 'success');
            close();
          });
        } }
      ]
    });
  }

  function exportCSV(rows) {
    var stats = salesStats(30);
    var csv = u.toCSV(rows, [
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Name' },
      { key: 'category', label: 'Category' },
      { key: 'price', label: 'Price', value: function (p) { return (Number(p.price) || 0).toFixed(2); } },
      { key: 'cost', label: 'Cost', value: function (p) { return (Number(p.cost) || 0).toFixed(2); } },
      { key: 'margin', label: 'Margin %', value: function (p) { return margin(p).toFixed(1); } },
      { key: 'stock', label: 'Stock' },
      { key: 'reorderLevel', label: 'Reorder level' },
      { key: 'value', label: 'Stock value (cost)', value: function (p) { return ((Number(p.stock) || 0) * (Number(p.cost) || 0)).toFixed(2); } },
      { key: 'sold30', label: 'Sold 30d', value: function (p) { return (stats[p.id] || {}).qty || 0; } },
      { key: 'status', label: 'Status', value: stockState },
      { key: 'supplier', label: 'Supplier' }
    ]);
    u.download('inventory-' + u.todayISO() + '.csv', csv, 'text/csv;charset=utf-8');
    ui.toast('Exported ' + rows.length + ' products', 'success');
  }

  GM.router.register('/inventory', render);

  GM.inventory = { stockState: stockState, margin: margin, salesStats: salesStats, adjustStock: adjustStock };
})(window.GM);
