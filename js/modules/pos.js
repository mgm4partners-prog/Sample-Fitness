/* ==========================================================================
   GymFlow - modules/pos.js
   Point of sale: product grid, cart, discounts, tax, member attach,
   checkout (sale + stock decrement), printable receipts and held carts.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;
  var HOLD_KEY = 'gymflow.pos.held';

  var METHODS = [
    { value: 'card', label: 'Card', icon: 'card' },
    { value: 'cash', label: 'Cash', icon: 'dollar' },
    { value: 'online', label: 'Online', icon: 'zap' }
  ];

  GM.nav.add({ path: '/pos', label: 'Point of Sale', icon: 'cart', section: 'Front Desk', order: 30 });

  /* -------------------------------------------------------- cart state */
  var cart = newCart();

  function newCart() {
    return { id: u.uid('cart'), lines: [], memberId: '', discountPct: 0, method: 'card', note: '', createdAt: u.nowISO() };
  }

  function lineTotal(l) { return (Number(l.qty) || 0) * (Number(l.price) || 0); }

  function cartTotals(c) {
    var subtotal = u.sumBy(c.lines, lineTotal);
    var discount = subtotal * u.clamp(Number(c.discountPct) || 0, 0, 100) / 100;
    var taxRate = Number(store.getSettings().taxRate) || 0;
    var taxable = subtotal - discount;
    var tax = taxable * taxRate / 100;
    return {
      items: u.sumBy(c.lines, 'qty'),
      subtotal: u.round(subtotal, 2),
      discount: u.round(discount, 2),
      taxRate: taxRate,
      tax: u.round(tax, 2),
      total: u.round(taxable + tax, 2)
    };
  }

  function loadHeld() {
    try { return JSON.parse(localStorage.getItem(HOLD_KEY) || '[]') || []; } catch (e) { return []; }
  }
  function saveHeld(list) {
    try { localStorage.setItem(HOLD_KEY, JSON.stringify(list)); } catch (e) { /* storage unavailable */ }
  }

  function receiptNumber() {
    var n = store.count('sales') + 1001;
    var taken = {};
    store.all('sales').forEach(function (s) { if (s.receiptNo) taken[s.receiptNo] = 1; });
    while (taken['R-' + n]) n++;
    return 'R-' + n;
  }

  /* -------------------------------------------------------------- page */
  function render(ctx) {
    var el = ctx.el;
    el.classList.add('pos-page');
    var category = ctx.query.category || 'all';
    var search = '';

    el.innerHTML =
      ui.pageHeader({
        title: 'Point of Sale',
        subtitle: 'Sell products at the front desk',
        actions: '<span class="pos-held-btn"></span>' + ui.button('Today’s sales', { icon: 'chart', action: 'today' })
      }) +
      '<div class="pos-layout">' +
      '<section class="pos-products card">' +
      '<div class="pos-toolbar"><div class="search-box">' + icon('search', 16) +
      '<input type="search" class="input pos-search" placeholder="Search product or scan SKU… (Enter adds)"></div></div>' +
      '<div class="pos-cats"></div>' +
      '<div class="pos-grid"></div>' +
      '</section>' +
      '<aside class="pos-cart card"></aside>' +
      '</div>';

    var gridEl = el.querySelector('.pos-grid');
    var catsEl = el.querySelector('.pos-cats');
    var cartEl = el.querySelector('.pos-cart');
    var searchEl = el.querySelector('.pos-search');

    function products() {
      return u.sortBy(store.list('products', function (p) { return p.active !== false; }), 'name');
    }

    function renderCats() {
      var cats = u.uniq(products().map(function (p) { return p.category || 'Other'; })).sort();
      catsEl.innerHTML = ['all'].concat(cats).map(function (c) {
        return '<button type="button" class="chip' + (c === category ? ' active' : '') + '" data-cat="' + u.esc(c) + '">' +
          (c === 'all' ? 'All' : u.esc(c)) + '</button>';
      }).join('');
    }

    function renderGrid() {
      var list = products().filter(function (p) {
        if (category !== 'all' && (p.category || 'Other') !== category) return false;
        return u.matchesSearch(p, search, ['name', 'sku', 'category']);
      });
      if (!list.length) {
        gridEl.innerHTML = '<div class="pos-empty muted">No products found.</div>';
        return;
      }
      gridEl.innerHTML = list.map(function (p) {
        var inCart = cart.lines.filter(function (l) { return l.productId === p.id; })[0];
        var avail = (Number(p.stock) || 0) - (inCart ? inCart.qty : 0);
        var out = avail <= 0;
        var low = !out && p.stock <= p.reorderLevel;
        var color = u.colorFor(p.category);
        return '<button type="button" class="pos-tile' + (out ? ' disabled' : '') + '" data-pid="' + p.id + '"' + (out ? ' disabled' : '') + '>' +
          '<span class="pos-tile-icon" style="background:' + u.hexToRgba(color, 0.14) + ';color:' + color + '">' + u.esc(u.initials(p.name.split(' ')[0], p.name.split(' ')[1])) + '</span>' +
          '<span class="pos-tile-name">' + u.esc(p.name) + '</span>' +
          '<span class="pos-tile-price">' + u.fmtMoney(p.price) + '</span>' +
          '<span class="pos-tile-stock ' + (out ? 'text-danger' : low ? 'text-warning' : 'muted') + '">' + (out ? 'Out of stock' : avail + ' left') + '</span>' +
          (inCart ? '<span class="pos-tile-qty">' + inCart.qty + '</span>' : '') +
          '</button>';
      }).join('');
    }

    function renderCart() {
      var t = cartTotals(cart);
      var m = cart.memberId ? store.get('members', cart.memberId) : null;
      cartEl.innerHTML =
        '<div class="pos-cart-head"><h3>Current sale</h3>' +
        (cart.lines.length ? '<button class="btn btn-ghost btn-sm" data-action="clear">' + icon('trash', 14) + '<span>Clear</span></button>' : '') + '</div>' +
        '<div class="pos-member">' + (m ?
          ui.personCell(m, store.planName(m.planId)) + ui.iconButton('x', { action: 'detach', title: 'Remove member' }) :
          '<button class="btn btn-secondary btn-sm btn-block" data-action="attach">' + icon('userPlus', 14) + '<span>Attach member</span></button>') + '</div>' +
        '<div class="pos-lines">' + (cart.lines.length ? cart.lines.map(function (l, i) {
          return '<div class="pos-line" data-idx="' + i + '"><div class="pos-line-info"><b>' + u.esc(l.name) + '</b>' +
            '<small class="muted">' + u.fmtMoney(l.price) + ' each</small></div>' +
            '<div class="qty-ctl"><button class="icon-btn" data-q="-1" aria-label="Decrease">' + icon('minus', 14) + '</button>' +
            '<input class="input qty-input" type="number" min="0" value="' + l.qty + '" aria-label="Quantity">' +
            '<button class="icon-btn" data-q="1" aria-label="Increase">' + icon('plus', 14) + '</button></div>' +
            '<div class="pos-line-total">' + u.fmtMoney(lineTotal(l)) + '</div></div>';
        }).join('') : '<div class="pos-cart-empty">' + icon('cart', 28) + '<p class="muted">Tap a product to add it.</p></div>') + '</div>' +
        '<div class="pos-adjust"><label class="field-label">Discount %</label>' +
        '<div class="discount-row"><input class="input input-sm pos-discount" type="number" min="0" max="100" step="1" value="' + (cart.discountPct || 0) + '">' +
        [5, 10, 15].map(function (d) { return '<button type="button" class="chip" data-disc="' + d + '">' + d + '%</button>'; }).join('') +
        (m ? '<button type="button" class="chip" data-disc="member">Member 10%</button>' : '') + '</div></div>' +
        '<dl class="pos-totals"><dt>Subtotal (' + u.pluralize(t.items, 'item') + ')</dt><dd>' + u.fmtMoney(t.subtotal) + '</dd>' +
        (t.discount ? '<dt>Discount (' + cart.discountPct + '%)</dt><dd class="text-success">-' + u.fmtMoney(t.discount) + '</dd>' : '') +
        '<dt>Tax (' + t.taxRate + '%)</dt><dd>' + u.fmtMoney(t.tax) + '</dd>' +
        '<dt class="grand">Total</dt><dd class="grand">' + u.fmtMoney(t.total) + '</dd></dl>' +
        '<div class="pos-methods">' + METHODS.map(function (mt) {
          return '<button type="button" class="pos-method' + (cart.method === mt.value ? ' active' : '') + '" data-method="' + mt.value + '">' + icon(mt.icon, 16) + '<span>' + mt.label + '</span></button>';
        }).join('') + '</div>' +
        '<div class="pos-actions">' +
        '<button class="btn btn-secondary" data-action="hold"' + (cart.lines.length ? '' : ' disabled') + '>' + icon('pause', 16) + '<span>Hold</span></button>' +
        '<button class="btn btn-primary btn-lg" data-action="checkout"' + (cart.lines.length && t.total > 0 ? '' : ' disabled') + '>' + icon('check', 16) +
        '<span>Charge ' + u.fmtMoney(t.total) + '</span></button></div>';
    }

    function renderHeldButton() {
      var held = loadHeld();
      el.querySelector('.pos-held-btn').innerHTML = held.length ? ui.button('Held carts (' + held.length + ')', { icon: 'pause', action: 'held' }) : '';
    }

    function renderAll() { renderCats(); renderGrid(); renderCart(); renderHeldButton(); }

    function addProduct(p, qty) {
      if (!p) return;
      qty = qty || 1;
      var line = cart.lines.filter(function (l) { return l.productId === p.id; })[0];
      var current = line ? line.qty : 0;
      if (current + qty > (Number(p.stock) || 0)) { ui.toast('Only ' + (p.stock || 0) + ' of ' + p.name + ' in stock', 'warning'); return; }
      if (line) line.qty += qty;
      else cart.lines.push({ productId: p.id, name: p.name, price: Number(p.price) || 0, cost: Number(p.cost) || 0, qty: qty });
      renderGrid(); renderCart();
    }

    function setQty(idx, qty) {
      var l = cart.lines[idx];
      if (!l) return;
      var p = store.get('products', l.productId);
      qty = Math.max(0, Math.floor(qty));
      if (p && qty > p.stock) { ui.toast('Only ' + p.stock + ' in stock', 'warning'); qty = p.stock; }
      if (qty === 0) cart.lines.splice(idx, 1);
      else l.qty = qty;
      renderGrid(); renderCart();
    }

    /* ------------------------------------------------------- events */
    catsEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      category = b.getAttribute('data-cat');
      GM.router.setQuery({ category: category === 'all' ? '' : category });
      renderCats(); renderGrid();
    });
    gridEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pid]');
      if (b) addProduct(store.get('products', b.getAttribute('data-pid')));
    });
    searchEl.addEventListener('input', u.debounce(function () { search = searchEl.value.trim(); renderGrid(); }, 100));
    searchEl.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      var term = searchEl.value.trim().toLowerCase();
      if (!term) return;
      var all = products();
      var exact = all.filter(function (p) { return String(p.sku || '').toLowerCase() === term; })[0];
      var matches = exact ? [exact] : all.filter(function (p) { return u.matchesSearch(p, term, ['name', 'sku']); });
      if (matches.length === 1) {
        addProduct(matches[0]);
        searchEl.value = ''; search = ''; renderGrid();
      } else if (!matches.length) ui.toast('No product matches “' + term + '”', 'warning');
    });

    cartEl.addEventListener('click', function (e) {
      var q = e.target.closest('[data-q]');
      if (q) {
        var idx = +q.closest('.pos-line').getAttribute('data-idx');
        setQty(idx, cart.lines[idx].qty + (+q.getAttribute('data-q')));
        return;
      }
      var mt = e.target.closest('[data-method]');
      if (mt) { cart.method = mt.getAttribute('data-method'); renderCart(); return; }
      var d = e.target.closest('[data-disc]');
      if (d) {
        var v = d.getAttribute('data-disc');
        cart.discountPct = v === 'member' ? 10 : +v;
        renderCart(); return;
      }
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'clear') {
        ui.confirm('Clear all items from this sale?', { okLabel: 'Clear' }).then(function (ok) {
          if (ok) { cart = newCart(); renderGrid(); renderCart(); }
        });
      }
      if (a === 'attach') ui.memberPicker({ title: 'Attach member to sale', onPick: function (m) { cart.memberId = m.id; renderCart(); } });
      if (a === 'detach') { cart.memberId = ''; renderCart(); }
      if (a === 'hold') holdCart();
      if (a === 'checkout') checkout();
    });
    cartEl.addEventListener('change', function (e) {
      if (e.target.classList.contains('qty-input')) {
        setQty(+e.target.closest('.pos-line').getAttribute('data-idx'), u.toNumber(e.target.value, 0));
      }
      if (e.target.classList.contains('pos-discount')) {
        cart.discountPct = u.clamp(u.toNumber(e.target.value, 0), 0, 100);
        renderCart();
      }
    });

    el.addEventListener('click', function (e) {
      var b = e.target.closest('.page-header [data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'today') todaySummary();
      if (a === 'held') showHeld();
    });

    function onKey(e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (e.key === 'F2') { e.preventDefault(); searchEl.focus(); }
      if (e.key === 'F9' && cart.lines.length) { e.preventDefault(); checkout(); }
      if (e.key === 'Escape' && tag !== 'input' && !document.querySelector('.modal-backdrop')) searchEl.focus();
    }
    document.addEventListener('keydown', onKey);

    function holdCart() {
      var suggested = cart.memberId ? store.memberName(cart.memberId) : '';
      ui.prompt('Label for this held sale', suggested, { title: 'Hold sale', okLabel: 'Hold' }).then(function (label) {
        if (label === null) return;
        var held = loadHeld();
        cart.label = label || (cart.memberId ? store.memberName(cart.memberId) : 'Sale ' + (held.length + 1));
        cart.heldAt = u.nowISO();
        held.push(cart);
        saveHeld(held);
        cart = newCart();
        ui.toast('Sale held', 'success');
        renderAll();
      });
    }
    function showHeld() {
      var held = loadHeld();
      var body = u.createEl('div', { class: 'held-list' });
      function draw() {
        held = loadHeld();
        body.innerHTML = held.length ? held.map(function (h, i) {
          var t = cartTotals(h);
          return '<div class="held-item"><div><b>' + u.esc(h.label) + '</b><small class="muted">' + u.pluralize(t.items, 'item') + ' · held ' +
            u.relativeTime(h.heldAt) + '</small></div><b>' + u.fmtMoney(t.total) + '</b>' +
            '<div class="held-actions"><button class="btn btn-primary btn-sm" data-resume="' + i + '">Resume</button>' +
            ui.iconButton('trash', { action: 'drop', id: String(i), title: 'Discard', danger: true }) + '</div></div>';
        }).join('') : '<p class="muted pad">No held sales.</p>';
      }
      draw();
      var dlg = ui.modal({ title: 'Held sales', body: body, size: 'md' });
      body.addEventListener('click', function (e) {
        var r = e.target.closest('[data-resume]');
        if (r) {
          var list = loadHeld();
          var idx = +r.getAttribute('data-resume');
          var resumed = list.splice(idx, 1)[0];
          if (cart.lines.length) {
            cart.label = cart.label || 'Swapped sale';
            cart.heldAt = u.nowISO();
            list.push(cart);
          }
          saveHeld(list);
          // drop lines for products no longer available
          resumed.lines = resumed.lines.filter(function (l) { var p = store.get('products', l.productId); return p && p.active !== false; });
          cart = resumed;
          dlg.close();
          renderAll();
          return;
        }
        var d = e.target.closest('[data-action="drop"]');
        if (d) {
          var l2 = loadHeld();
          l2.splice(+d.getAttribute('data-id'), 1);
          saveHeld(l2);
          draw(); renderHeldButton();
        }
      });
    }

    function checkout() {
      var t = cartTotals(cart);
      if (!cart.lines.length || t.total <= 0) return;
      // Validate stock again (another tab may have sold items).
      var problems = cart.lines.filter(function (l) {
        var p = store.get('products', l.productId);
        return !p || l.qty > p.stock;
      });
      if (problems.length) {
        ui.toast('Not enough stock for: ' + problems.map(function (l) { return l.name; }).join(', '), 'danger');
        renderGrid();
        return;
      }
      var body = u.createEl('div', { class: 'checkout-box' });
      body.innerHTML = '<div class="checkout-total"><small class="muted">Amount due</small><strong>' + u.fmtMoney(t.total) + '</strong>' +
        '<span>' + u.esc(methodLabel(cart.method)) + (cart.memberId ? ' · ' + u.esc(store.memberName(cart.memberId)) : '') + '</span></div>' +
        (cart.method === 'cash' ? '<label class="field"><span class="field-label">Cash received</span>' +
          '<input class="input input-lg cash-in" type="number" step="0.01" min="0" value="' + t.total.toFixed(2) + '"></label>' +
          '<div class="quick-cash">' + quickCash(t.total).map(function (v) { return '<button type="button" class="chip" data-cash="' + v + '">' + u.fmtMoney(v) + '</button>'; }).join('') + '</div>' +
          '<div class="change-due">Change due: <b class="change-val">' + u.fmtMoney(0) + '</b></div>' : '');
      function changeDue() {
        var inp = body.querySelector('.cash-in');
        if (!inp) return 0;
        var c = u.toNumber(inp.value, 0) - t.total;
        body.querySelector('.change-val').textContent = u.fmtMoney(Math.max(0, c));
        body.querySelector('.change-val').className = 'change-val ' + (c < -0.005 ? 'text-danger' : '');
        return c;
      }
      body.addEventListener('input', changeDue);
      body.addEventListener('click', function (e) {
        var c = e.target.closest('[data-cash]');
        if (c) { body.querySelector('.cash-in').value = c.getAttribute('data-cash'); changeDue(); }
      });
      ui.modal({
        title: 'Complete sale', size: 'sm', body: body,
        actions: [
          { label: 'Back', kind: 'ghost' },
          { label: 'Complete', kind: 'primary', icon: 'check', onClick: function (close) {
            var tendered = null;
            if (cart.method === 'cash') {
              var ch = changeDue();
              if (ch < -0.005) { ui.toast('Cash received is less than the total', 'warning'); return; }
              tendered = u.toNumber(body.querySelector('.cash-in').value, t.total);
            }
            var sale = completeSale(cart, tendered);
            close();
            cart = newCart();
            renderAll();
            showReceipt(sale);
          } }
        ]
      });
    }

    renderAll();
    var unsub = store.subscribe(function (evt) {
      if (evt.collection === 'products' || evt.type === 'reset') { renderCats(); renderGrid(); }
      if (evt.type === 'settings') renderCart();
    });
    return function () { unsub(); document.removeEventListener('keydown', onKey); };
  }

  function quickCash(total) {
    var opts = [Math.ceil(total)];
    [5, 10, 20, 50, 100].forEach(function (n) {
      var v = Math.ceil(total / n) * n;
      if (opts.indexOf(v) === -1 && v >= total) opts.push(v);
    });
    return opts.slice(0, 4);
  }

  function methodLabel(m) {
    var f = METHODS.filter(function (x) { return x.value === m; })[0];
    return f ? f.label : u.titleCase(m);
  }

  /* --------------------------------------------------------- completion */
  function completeSale(c, tendered) {
    var t = cartTotals(c);
    var items = c.lines.map(function (l) {
      return { productId: l.productId, name: l.name, qty: l.qty, price: l.price, cost: l.cost };
    });
    var sale = store.insert('sales', {
      receiptNo: receiptNumber(),
      items: items,
      memberId: c.memberId || null,
      subtotal: t.subtotal,
      discountPct: Number(c.discountPct) || 0,
      discount: t.discount,
      taxRate: t.taxRate,
      tax: t.tax,
      total: t.total,
      method: c.method,
      tendered: tendered,
      change: tendered !== null && tendered !== undefined ? u.round(tendered - t.total, 2) : null,
      status: 'paid',
      date: u.nowISO()
    });
    var lowNow = [];
    items.forEach(function (it) {
      var p = store.get('products', it.productId);
      if (!p) return;
      var before = Number(p.stock) || 0;
      var after = Math.max(0, before - it.qty);
      store.update('products', p.id, { stock: after }, { silent: true });
      if (before > p.reorderLevel && after <= p.reorderLevel) lowNow.push(p.name);
    });
    store.replaceAll('products', store.all('products')); // emit one change event for listeners
    if (lowNow.length && store.getSettings().lowStockAlerts) {
      store.notify('Low stock', lowNow.join(', ') + (lowNow.length === 1 ? ' is' : ' are') + ' at or below the reorder level.', 'warning', '/inventory?filter=low');
    }
    ui.toast('Sale ' + sale.receiptNo + ' completed — ' + u.fmtMoney(sale.total), 'success');
    return sale;
  }

  /* ------------------------------------------------------------ receipt */
  function receiptHTML(sale) {
    var s = store.getSettings();
    var m = sale.memberId ? store.get('members', sale.memberId) : null;
    return '<div class="receipt">' +
      '<div class="receipt-head"><strong>' + u.esc(s.gymName) + '</strong><small>' + u.esc(s.tagline || '') + '</small>' +
      '<small>' + u.fmtDateTime(sale.date) + '</small><small>Receipt ' + u.esc(sale.receiptNo || sale.id) + '</small></div>' +
      (m ? '<div class="receipt-member">Member: ' + u.esc(u.fullName(m)) + '</div>' : '') +
      '<table class="receipt-items">' + (sale.items || []).map(function (it) {
        return '<tr><td>' + u.esc(it.name) + '<br><small>' + it.qty + ' × ' + u.fmtMoney(it.price) + '</small></td><td class="align-right">' + u.fmtMoney(it.qty * it.price) + '</td></tr>';
      }).join('') + '</table>' +
      '<table class="receipt-sum"><tr><td>Subtotal</td><td class="align-right">' + u.fmtMoney(sale.subtotal) + '</td></tr>' +
      (sale.discount ? '<tr><td>Discount (' + sale.discountPct + '%)</td><td class="align-right">-' + u.fmtMoney(sale.discount) + '</td></tr>' : '') +
      '<tr><td>Tax (' + (sale.taxRate || 0) + '%)</td><td class="align-right">' + u.fmtMoney(sale.tax) + '</td></tr>' +
      '<tr class="grand"><td>Total</td><td class="align-right">' + u.fmtMoney(sale.total) + '</td></tr>' +
      '<tr><td>Paid by ' + u.esc(methodLabel(sale.method)) + '</td><td class="align-right">' + u.fmtMoney(sale.tendered || sale.total) + '</td></tr>' +
      (sale.change ? '<tr><td>Change</td><td class="align-right">' + u.fmtMoney(sale.change) + '</td></tr>' : '') +
      '</table>' +
      (sale.status === 'refunded' ? '<div class="receipt-refunded">REFUNDED</div>' : '') +
      '<div class="receipt-foot">Thank you! Keep training!</div></div>';
  }

  function showReceipt(sale) {
    ui.modal({
      title: 'Receipt', size: 'sm', body: receiptHTML(sale),
      actions: [
        { label: 'Close', kind: 'ghost' },
        { label: 'Print', kind: 'primary', icon: 'printer', onClick: function () { printReceipt(sale); } }
      ]
    });
  }

  function printReceipt(sale) {
    var host = document.getElementById('printArea');
    if (!host) { host = u.createEl('div', { id: 'printArea', class: 'print-area' }); document.body.appendChild(host); }
    host.innerHTML = receiptHTML(sale);
    document.body.classList.add('printing-doc');
    var cleanup = function () {
      document.body.classList.remove('printing-doc');
      host.innerHTML = '';
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(function () { window.print(); setTimeout(cleanup, 500); }, 50);
  }

  /* ------------------------------------------------------- today summary */
  function todaySummary() {
    var today = u.todayISO();
    var sales = store.list('sales', function (s) { return u.isoDate(s.date) === today; });
    var paid = sales.filter(function (s) { return s.status !== 'refunded'; });
    var revenue = u.sumBy(paid, 'total');
    var cost = u.sumBy(paid, function (s) { return u.sumBy(s.items || [], function (i) { return (Number(i.cost) || 0) * i.qty; }); });
    var net = u.sumBy(paid, function (s) { return s.subtotal - (s.discount || 0); });
    var byProduct = {};
    paid.forEach(function (s) {
      (s.items || []).forEach(function (i) {
        byProduct[i.name] = byProduct[i.name] || { qty: 0, revenue: 0 };
        byProduct[i.name].qty += i.qty;
        byProduct[i.name].revenue += i.qty * i.price;
      });
    });
    var top = u.sortBy(Object.keys(byProduct).map(function (k) { return { name: k, qty: byProduct[k].qty, revenue: byProduct[k].revenue }; }), 'qty', 'desc').slice(0, 5);
    var byMethod = u.groupBy(paid, 'method');
    var hours = u.range(24).map(function () { return 0; });
    paid.forEach(function (s) { hours[new Date(s.date).getHours()] += s.total; });
    var firstH = 6, lastH = 22;

    var body = u.createEl('div', { class: 'pos-summary' });
    body.innerHTML =
      '<div class="stat-grid compact">' +
      ui.statCard({ label: 'Revenue', value: u.fmtMoney(revenue), icon: 'dollar', color: '#059669' }) +
      ui.statCard({ label: 'Sales', value: String(paid.length), icon: 'cart', color: '#4f46e5', sub: 'Avg ' + u.fmtMoney(paid.length ? revenue / paid.length : 0) }) +
      ui.statCard({ label: 'Gross margin', value: net ? u.fmtPercent((net - cost) / net * 100) : '—', icon: 'percent', color: '#0891b2' }) +
      '</div>' +
      '<div class="pos-sum-chart"></div>' +
      '<div class="billing-grid">' +
      '<div><h4>Top products</h4>' + (top.length ? '<table class="line-table"><tbody>' + top.map(function (p) {
        return '<tr><td>' + u.esc(p.name) + '</td><td class="align-right">×' + p.qty + '</td><td class="align-right">' + u.fmtMoney(p.revenue) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">No sales yet today.</p>') + '</div>' +
      '<div><h4>By payment method</h4>' + ui.keyValue(METHODS.map(function (mt) {
        return [mt.label, u.fmtMoney(u.sumBy(byMethod[mt.value] || [], 'total')) + ' (' + (byMethod[mt.value] || []).length + ')'];
      })) + '</div></div>' +
      '<h4>Transactions</h4>' + (sales.length ? '<div class="pos-txns">' + u.sortBy(sales, 'date', 'desc').map(function (s) {
        return '<button type="button" class="pos-txn" data-sale="' + s.id + '"><span>' + u.fmtTime(new Date(s.date)) + '</span><span>' + u.esc(s.receiptNo || '') +
          '</span><span>' + (s.memberId ? u.esc(store.memberName(s.memberId)) : '<span class="muted">Walk-in</span>') + '</span><span>' + ui.statusBadge(s.status || 'paid') +
          '</span><b>' + u.fmtMoney(s.total) + '</b></button>';
      }).join('') + '</div>' : '<p class="muted">No transactions.</p>');
    ui.modal({ title: 'Today’s sales — ' + u.fmtDate(today, 'long'), size: 'lg', body: body });
    GM.charts.bar(body.querySelector('.pos-sum-chart'), {
      height: 180,
      labels: u.range(lastH - firstH + 1, firstH).map(function (h) { return u.fmtTime(u.pad(h) + ':00').replace(':00 ', ''); }),
      series: [{ name: 'Revenue', values: hours.slice(firstH, lastH + 1).map(function (v) { return u.round(v, 2); }), color: '#4f46e5' }],
      format: function (v, axis) { return axis ? u.currencySymbol() + u.fmtCompact(v) : u.fmtMoney(v); }
    });
    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-sale]');
      if (b) showReceipt(store.get('sales', b.getAttribute('data-sale')));
    });
  }

  GM.router.register('/pos', render);

  GM.pos = { showReceipt: showReceipt, printReceipt: printReceipt, cartTotals: cartTotals, todaySummary: todaySummary };
})(window.GM);
