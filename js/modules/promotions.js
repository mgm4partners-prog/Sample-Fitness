/* ==========================================================================
   GymFlow - modules/promotions.js
   Promo codes and gift cards.
   Collections: promoCodes, giftCards
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function randomCode(len, prefix) {
    var s = prefix || '';
    for (var i = 0; i < (len || 8); i++) s += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    return s;
  }

  function giftCode() {
    return randomCode(4) + '-' + randomCode(4) + '-' + randomCode(4);
  }

  /* ------------------------------------------------------------ seeding */
  function seedIfNeeded() {
    var s = store.getSettings();
    if (s.seededPromotions) return;
    var today = u.startOfDay(new Date());
    var iso = u.isoDate;
    var plans = store.all('plans');
    if (!store.count('promoCodes')) {
      store.insertMany('promoCodes', [
        { code: 'WELCOME20', description: '20% off the first month for new members', type: 'percent', value: 20, appliesTo: 'plans', planIds: plans.slice(0, 2).map(function (p) { return p.id; }), validFrom: iso(u.addDays(today, -30)), validTo: iso(u.addDays(today, 60)), maxUses: 100, uses: 37, active: true },
        { code: 'SUMMERFIT', description: '$15 off any plan during the summer push', type: 'fixed', value: 15, appliesTo: 'plans', planIds: [], validFrom: iso(u.addDays(today, 20)), validTo: iso(u.addDays(today, 110)), maxUses: 200, uses: 0, active: true },
        { code: 'SHOP10', description: '10% off shop products', type: 'percent', value: 10, appliesTo: 'products', planIds: [], validFrom: iso(u.addDays(today, -90)), validTo: iso(u.addDays(today, 90)), maxUses: 0, uses: 212, active: true },
        { code: 'NEWYEAR25', description: 'New year campaign', type: 'percent', value: 25, appliesTo: 'all', planIds: [], validFrom: iso(u.addDays(today, -330)), validTo: iso(u.addDays(today, -300)), maxUses: 150, uses: 150, active: false },
        { code: 'FRIEND5', description: 'Referral reward', type: 'fixed', value: 5, appliesTo: 'all', planIds: [], validFrom: iso(u.addDays(today, -200)), validTo: '', maxUses: 0, uses: 64, active: true }
      ]);
    }
    if (!store.count('giftCards')) {
      store.insertMany('giftCards', [
        { code: giftCode(), initialValue: 100, balance: 100, purchaserName: 'Jordan Brooks', recipientName: 'Casey Brooks', issuedDate: iso(u.addDays(today, -12)), expiryDate: iso(u.addDays(today, 353)), status: 'active', transactions: [{ date: iso(u.addDays(today, -12)), amount: 100, note: 'Issued' }] },
        { code: giftCode(), initialValue: 50, balance: 12.5, purchaserName: 'Riley Hayes', recipientName: 'Quinn Foster', issuedDate: iso(u.addDays(today, -80)), expiryDate: iso(u.addDays(today, 285)), status: 'active', transactions: [{ date: iso(u.addDays(today, -80)), amount: 50, note: 'Issued' }, { date: iso(u.addDays(today, -40)), amount: -37.5, note: 'Shop purchase' }] },
        { code: giftCode(), initialValue: 75, balance: 0, purchaserName: 'Morgan Dalton', recipientName: 'Avery Dalton', issuedDate: iso(u.addDays(today, -150)), expiryDate: iso(u.addDays(today, 215)), status: 'redeemed', transactions: [{ date: iso(u.addDays(today, -150)), amount: 75, note: 'Issued' }, { date: iso(u.addDays(today, -110)), amount: -75, note: 'Membership renewal' }] },
        { code: giftCode(), initialValue: 25, balance: 25, purchaserName: 'Front desk promo', recipientName: 'Event winner', issuedDate: iso(u.addDays(today, -400)), expiryDate: iso(u.addDays(today, -35)), status: 'active', transactions: [{ date: iso(u.addDays(today, -400)), amount: 25, note: 'Issued' }] }
      ]);
    }
    store.setSettings({ seededPromotions: true });
  }

  /* ---------------------------------------------------------- promo logic */
  function promoState(p, onDate) {
    var d = onDate || u.todayISO();
    if (!p.active) return 'inactive';
    if (p.maxUses && p.uses >= p.maxUses) return 'exhausted';
    if (p.validFrom && u.diffDays(d, p.validFrom) < 0) return 'scheduled';
    if (p.validTo && u.diffDays(d, p.validTo) > 0) return 'expired';
    return 'active';
  }

  var PROMO_BADGE = { active: 'success', scheduled: 'info', expired: 'danger', exhausted: 'warning', inactive: 'neutral' };

  function findPromo(code) {
    var c = String(code || '').trim().toUpperCase();
    return store.list('promoCodes', function (p) { return p.code.toUpperCase() === c; })[0] || null;
  }

  /* Validate a code for a context: {amount, target:'plan'|'product', planId}.
     Returns {ok, message, discount, total, promo}. */
  function evaluatePromo(code, ctx) {
    ctx = ctx || {};
    var amount = Number(ctx.amount) || 0;
    var promo = findPromo(code);
    if (!promo) return { ok: false, message: 'Code not found.' };
    var st = promoState(promo);
    if (st !== 'active') return { ok: false, promo: promo, message: 'Code is ' + st + '.' };
    if (promo.appliesTo === 'plans' && ctx.target === 'product') return { ok: false, promo: promo, message: 'Code only applies to membership plans.' };
    if (promo.appliesTo === 'products' && ctx.target === 'plan') return { ok: false, promo: promo, message: 'Code only applies to shop products.' };
    if (promo.appliesTo === 'plans' && ctx.target === 'plan' && promo.planIds && promo.planIds.length && ctx.planId && promo.planIds.indexOf(ctx.planId) === -1) {
      return { ok: false, promo: promo, message: 'Code is not valid for the selected plan.' };
    }
    var discount = promo.type === 'percent' ? amount * promo.value / 100 : Math.min(amount, promo.value);
    discount = u.round(discount, 2);
    return { ok: true, promo: promo, discount: discount, total: u.round(amount - discount, 2), message: 'Code applied: ' + describeValue(promo) + ' off.' };
  }

  function redeemPromo(code) {
    var p = findPromo(code);
    if (!p) return null;
    return store.update('promoCodes', p.id, { uses: (p.uses || 0) + 1 });
  }

  function describeValue(p) {
    return p.type === 'percent' ? p.value + '%' : u.fmtMoney(p.value);
  }

  function appliesLabel(p) {
    if (p.appliesTo === 'products') return 'Shop products';
    if (p.appliesTo === 'plans') {
      if (!p.planIds || !p.planIds.length) return 'All plans';
      return p.planIds.map(function (id) { return store.planName(id); }).join(', ');
    }
    return 'Everything';
  }

  /* ----------------------------------------------------------- gift logic */
  function giftState(g) {
    if (g.status === 'void') return 'void';
    if (g.balance <= 0) return 'redeemed';
    if (g.expiryDate && u.diffDays(u.todayISO(), g.expiryDate) > 0) return 'expired';
    return 'active';
  }

  var GIFT_BADGE = { active: 'success', redeemed: 'neutral', expired: 'danger', void: 'neutral' };

  function findGift(code) {
    var c = String(code || '').trim().toUpperCase().replace(/\s+/g, '');
    return store.list('giftCards', function (g) { return g.code.replace(/\s+/g, '') === c; })[0] || null;
  }

  function addTransaction(g, amount, note, patch) {
    var tx = (g.transactions || []).slice();
    tx.push({ date: u.todayISO(), amount: u.round(amount, 2), note: note || '' });
    var balance = u.round((Number(g.balance) || 0) + amount, 2);
    var p = Object.assign({ transactions: tx, balance: balance }, patch || {});
    if (!p.status) p.status = balance <= 0 ? 'redeemed' : 'active';
    return store.update('giftCards', g.id, p);
  }

  /* ============================================================ page */
  function render(ctx) {
    seedIfNeeded();
    var el = ctx.el;
    var tab = ctx.query.tab === 'gift' ? 'gift' : 'promo';
    el.innerHTML = ui.pageHeader({
      title: 'Promotions',
      subtitle: 'Discount codes and gift cards',
      actions: ui.button('New promo code', { kind: 'secondary', icon: 'percent', action: 'new-promo' }) +
        ui.button('Issue gift card', { kind: 'primary', icon: 'tag', action: 'new-gift' })
    }) + '<div class="promo-stats"></div><div class="promo-tabs"></div>';

    var statsEl = el.querySelector('.promo-stats');
    var tabsEl = el.querySelector('.promo-tabs');

    function renderStats() {
      var promos = store.all('promoCodes');
      var gifts = store.all('giftCards');
      var activePromos = promos.filter(function (p) { return promoState(p) === 'active'; }).length;
      var totalUses = u.sumBy(promos, 'uses');
      var outstanding = u.sumBy(gifts.filter(function (g) { return giftState(g) === 'active'; }), 'balance');
      var sold = u.sumBy(gifts.filter(function (g) { return g.status !== 'void'; }), 'initialValue');
      statsEl.innerHTML = '<div class="grid-4">' +
        ui.statCard({ label: 'Active codes', value: activePromos, icon: 'percent', color: '#4f46e5', sub: promos.length + ' total' }) +
        ui.statCard({ label: 'Code redemptions', value: u.fmtNumber(totalUses), icon: 'checkCircle', color: '#059669' }) +
        ui.statCard({ label: 'Gift cards sold', value: u.fmtMoney(sold, { decimals: 0 }), icon: 'tag', color: '#d97706', sub: gifts.length + ' cards' }) +
        ui.statCard({ label: 'Outstanding balance', value: u.fmtMoney(outstanding), icon: 'card', color: '#db2777', sub: 'Liability on active cards' }) +
        '</div>';
    }

    var tabsApi;
    function renderTabs(active) {
      tabsApi = ui.tabs(tabsEl, [
        { id: 'promo', label: 'Promo codes', count: store.count('promoCodes'), render: renderPromoTab },
        { id: 'gift', label: 'Gift cards', count: store.count('giftCards'), render: renderGiftTab }
      ], active, function (id) { GM.router.setQuery({ tab: id }); });
    }

    function refresh() {
      renderStats();
      renderTabs(tabsApi ? tabsApi.active() : tab);
    }

    /* ---------------------------------------------------- promo tab */
    function renderPromoTab(panel) {
      var filter = 'all';
      panel.innerHTML =
        '<div class="grid-3-1">' +
        '<div class="promo-table"></div>' +
        '<aside class="card promo-tester"><div class="card-header"><h3 class="card-title">Code tester</h3></div><div class="card-body">' +
        '<div class="form-grid">' +
        ui.fieldHTML({ name: 'tcode', label: 'Promo code', placeholder: 'e.g. WELCOME20' }) +
        ui.fieldHTML({ name: 'tamount', label: 'Amount', type: 'number', min: 0, step: '0.01', default: 69 }) +
        ui.fieldHTML({ name: 'ttarget', label: 'Applied to', type: 'select', options: [{ value: 'plan', label: 'Membership plan' }, { value: 'product', label: 'Shop product' }], required: true }) +
        ui.fieldHTML({ name: 'tplan', label: 'Plan', type: 'select', options: ui.planOptions() }) +
        '</div><button class="btn btn-primary btn-block mt-3" data-action="test">' + icon('check', 16) + '<span>Check code</span></button>' +
        '<div class="tester-result"></div></div></aside></div>';

      var tableEl = panel.querySelector('.promo-table');
      function rows() {
        var list = store.all('promoCodes');
        if (filter !== 'all') list = list.filter(function (p) { return promoState(p) === filter; });
        return list;
      }
      var t = ui.table({
        el: tableEl,
        rows: rows(),
        searchKeys: ['code', 'description'],
        searchPlaceholder: 'Search codes…',
        initialSort: { key: 'code', dir: 'asc' },
        toolbar: ui.segmented('pstate', [
          { value: 'all', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'scheduled', label: 'Scheduled' },
          { value: 'expired', label: 'Expired' }, { value: 'exhausted', label: 'Used up' }
        ], filter),
        columns: [
          { key: 'code', label: 'Code', render: function (p) { return '<code class="promo-code">' + u.esc(p.code) + '</code><div class="muted small">' + u.esc(u.truncate(p.description, 48)) + '</div>'; } },
          { key: 'value', label: 'Discount', sortValue: function (p) { return p.value; }, render: function (p) { return '<b>' + describeValue(p) + '</b>'; } },
          { key: 'appliesTo', label: 'Applies to', render: function (p) { return u.esc(appliesLabel(p)); } },
          { key: 'validTo', label: 'Valid', sortValue: function (p) { return p.validTo || '9999'; }, render: function (p) {
            return '<span class="small">' + (p.validFrom ? u.fmtDate(p.validFrom, 'short') : 'Any time') + ' → ' + (p.validTo ? u.fmtDate(p.validTo) : 'No end') + '</span>';
          } },
          { key: 'uses', label: 'Usage', width: '150px', render: function (p) {
            if (!p.maxUses) return '<span class="small">' + u.fmtNumber(p.uses) + ' uses · unlimited</span>';
            return '<div class="small">' + p.uses + ' / ' + p.maxUses + '</div>' + ui.progress(p.uses, p.maxUses);
          } },
          { key: 'state', label: 'Status', sortValue: promoState, render: function (p) { var s = promoState(p); return ui.badge(u.titleCase(s), PROMO_BADGE[s]); } },
          { key: '', label: '', sortable: false, align: 'right', render: function (p) {
            return '<div class="row-actions">' + ui.iconButton('copy', { action: 'copy-promo', id: p.id, title: 'Copy code' }) +
              ui.iconButton('edit', { action: 'edit-promo', id: p.id, title: 'Edit' }) +
              ui.iconButton('more', { action: 'more-promo', id: p.id, title: 'More' }) + '</div>';
          } }
        ],
        empty: 'No promo codes yet.'
      });

      ui.bindSegmented(tableEl, 'pstate', function (v) { filter = v; t.update(rows()); });

      tableEl.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action]');
        if (!b) return;
        var p = store.get('promoCodes', b.getAttribute('data-id'));
        if (!p) return;
        var a = b.getAttribute('data-action');
        if (a === 'edit-promo') promoForm(p, refresh);
        if (a === 'copy-promo') copyText(p.code);
        if (a === 'more-promo') {
          ui.dropdown(b, [
            { label: p.active ? 'Deactivate' : 'Activate', icon: p.active ? 'pause' : 'play', onClick: function () {
              store.update('promoCodes', p.id, { active: !p.active }); refresh();
            } },
            { label: 'Duplicate', icon: 'copy', onClick: function () {
              var copy = u.deepClone(p); delete copy.id; delete copy.createdAt;
              copy.code = randomCode(6, p.code.replace(/[^A-Z]/g, '').slice(0, 4)); copy.uses = 0;
              store.insert('promoCodes', copy); ui.toast('Duplicated as ' + copy.code, 'success'); refresh();
            } },
            { label: 'Reset usage', icon: 'refresh', onClick: function () { store.update('promoCodes', p.id, { uses: 0 }); refresh(); } },
            { divider: true },
            { label: 'Delete', icon: 'trash', danger: true, onClick: function () {
              ui.confirm('Delete promo code ' + p.code + '?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
                if (ok) { store.remove('promoCodes', p.id); ui.toast('Promo code deleted', 'success'); refresh(); }
              });
            } }
          ]);
        }
      });

      var tester = panel.querySelector('.promo-tester');
      var planField = tester.querySelector('[name="tplan"]').closest('.field');
      var targetSel = tester.querySelector('[name="ttarget"]');
      targetSel.addEventListener('change', function () { planField.style.display = targetSel.value === 'plan' ? '' : 'none'; });
      tester.querySelector('[name="tcode"]').addEventListener('keydown', function (e) { if (e.key === 'Enter') runTest(); });
      tester.querySelector('[data-action="test"]').addEventListener('click', runTest);
      function runTest() {
        var res = evaluatePromo(tester.querySelector('[name="tcode"]').value, {
          amount: tester.querySelector('[name="tamount"]').value,
          target: targetSel.value,
          planId: tester.querySelector('[name="tplan"]').value
        });
        var out = tester.querySelector('.tester-result');
        if (!res.ok) {
          out.innerHTML = '<div class="tester-box bad">' + icon('alert', 16) + '<span>' + u.esc(res.message) + '</span></div>';
          return;
        }
        out.innerHTML = '<div class="tester-box good">' + icon('checkCircle', 16) + '<span>' + u.esc(res.message) + '</span></div>' +
          ui.keyValue([
            ['Original', u.fmtMoney(Number(tester.querySelector('[name="tamount"]').value) || 0)],
            ['Discount', '-' + u.fmtMoney(res.discount)],
            ['New total', '<b>' + u.fmtMoney(res.total) + '</b>', true]
          ]) +
          '<button class="btn btn-secondary btn-sm mt-2" data-action="redeem">Record a redemption</button>';
        out.querySelector('[data-action="redeem"]').addEventListener('click', function () {
          redeemPromo(res.promo.code);
          ui.toast('Redemption recorded for ' + res.promo.code, 'success');
          refresh();
        });
      }
    }

    /* ----------------------------------------------------- gift tab */
    function renderGiftTab(panel) {
      var filter = 'all';
      panel.innerHTML = '<div class="gift-lookup card"><div class="card-body row gap-2">' +
        '<div class="search-box flex-1">' + icon('search', 16) + '<input class="input" type="search" placeholder="Look up a gift card by code (XXXX-XXXX-XXXX)"></div>' +
        ui.button('Look up', { kind: 'secondary', action: 'lookup' }) + '</div></div><div class="gift-table mt-3"></div>';

      var lookup = panel.querySelector('.gift-lookup input');
      function doLookup() {
        var g = findGift(lookup.value);
        if (!g) { ui.toast('No gift card with that code', 'warning'); return; }
        giftDetail(g, refresh);
      }
      lookup.addEventListener('keydown', function (e) { if (e.key === 'Enter') doLookup(); });
      panel.querySelector('[data-action="lookup"]').addEventListener('click', doLookup);

      var tableEl = panel.querySelector('.gift-table');
      function rows() {
        var list = store.all('giftCards');
        if (filter !== 'all') list = list.filter(function (g) { return giftState(g) === filter; });
        return list;
      }
      var t = ui.table({
        el: tableEl,
        rows: rows(),
        searchKeys: ['code', 'purchaserName', 'recipientName'],
        initialSort: { key: 'issuedDate', dir: 'desc' },
        toolbar: ui.segmented('gstate', [
          { value: 'all', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'redeemed', label: 'Redeemed' },
          { value: 'expired', label: 'Expired' }, { value: 'void', label: 'Void' }
        ], filter),
        onRowClick: function (g) { giftDetail(g, refresh); },
        columns: [
          { key: 'code', label: 'Code', render: function (g) { return '<code class="promo-code">' + u.esc(g.code) + '</code>'; } },
          { key: 'recipientName', label: 'Recipient', render: function (g) { return u.esc(g.recipientName || '—') + '<div class="muted small">from ' + u.esc(g.purchaserName || '—') + '</div>'; } },
          { key: 'issuedDate', label: 'Issued', render: function (g) { return u.fmtDate(g.issuedDate); } },
          { key: 'expiryDate', label: 'Expires', render: function (g) { return g.expiryDate ? u.fmtDate(g.expiryDate) : 'Never'; } },
          { key: 'balance', label: 'Balance', align: 'right', render: function (g) {
            return '<b>' + u.fmtMoney(g.balance) + '</b><div class="muted small">of ' + u.fmtMoney(g.initialValue) + '</div>';
          } },
          { key: 'status', label: 'Status', sortValue: giftState, render: function (g) { var s = giftState(g); return ui.badge(u.titleCase(s), GIFT_BADGE[s]); } },
          { key: '', label: '', sortable: false, align: 'right', render: function (g) {
            var st = giftState(g);
            return '<div class="row-actions">' +
              (st === 'active' ? ui.iconButton('minus', { action: 'redeem', id: g.id, title: 'Redeem' }) : '') +
              (g.status !== 'void' ? ui.iconButton('plus', { action: 'topup', id: g.id, title: 'Top up' }) : '') +
              ui.iconButton('printer', { action: 'print', id: g.id, title: 'Print card' }) + '</div>';
          } }
        ],
        empty: 'No gift cards issued yet.'
      });
      ui.bindSegmented(tableEl, 'gstate', function (v) { filter = v; t.update(rows()); });
      tableEl.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action]');
        if (!b || !b.getAttribute('data-id')) return;
        var g = store.get('giftCards', b.getAttribute('data-id'));
        var a = b.getAttribute('data-action');
        if (a === 'redeem') redeemForm(g, refresh);
        if (a === 'topup') topUpForm(g, refresh);
        if (a === 'print') printGift(g);
      });
    }

    el.querySelector('.page-actions').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.getAttribute('data-action') === 'new-promo') promoForm(null, function () { refresh(); if (tabsApi) tabsApi.show('promo'); });
      if (b.getAttribute('data-action') === 'new-gift') issueGiftForm(function () { refresh(); if (tabsApi) tabsApi.show('gift'); });
    });

    renderStats();
    renderTabs(tab);
  }

  /* ========================================================= forms */
  function promoForm(p, done) {
    var isNew = !p;
    var plans = store.list('plans', function (x) { return x.active !== false; });
    var fields = [
      { name: 'code', label: 'Code', required: true, col: 'half', placeholder: 'SPRING25', validate: function (v) {
        if (!/^[A-Za-z0-9_-]{3,20}$/.test(v)) return '3–20 letters, numbers, - or _';
        var dupe = findPromo(v);
        if (dupe && (!p || dupe.id !== p.id)) return 'Code already exists';
        return null;
      } },
      { name: 'active', label: 'Active', type: 'checkbox', col: 'half', default: true },
      { name: 'description', label: 'Description', col: 'full' },
      { name: 'type', label: 'Discount type', type: 'select', required: true, col: 'half', options: [{ value: 'percent', label: 'Percentage' }, { value: 'fixed', label: 'Fixed amount' }] },
      { name: 'value', label: 'Value', type: 'number', min: 0, step: '0.01', required: true, col: 'half', validate: function (v, all) {
        if (all.type === 'percent' && v > 100) return 'Max 100%';
        if (!(v > 0)) return 'Must be greater than 0';
        return null;
      } },
      { name: 'appliesTo', label: 'Applies to', type: 'select', required: true, col: 'half', options: [{ value: 'all', label: 'Everything' }, { value: 'plans', label: 'Membership plans' }, { value: 'products', label: 'Shop products' }] },
      { name: 'maxUses', label: 'Max uses (0 = unlimited)', type: 'number', min: 0, step: 1, col: 'half', default: 0 },
      { name: 'planIds', label: 'Limit to plans (none = all plans)', type: 'checkboxes', col: 'full', options: plans.map(function (x) { return { value: x.id, label: x.name }; }) },
      { name: 'validFrom', label: 'Valid from', type: 'date', col: 'half' },
      { name: 'validTo', label: 'Valid until', type: 'date', col: 'half', validate: function (v, all) {
        if (v && all.validFrom && u.diffDays(v, all.validFrom) < 0) return 'Must be after start date';
        return null;
      } }
    ];
    var values = p ? u.deepClone(p) : { code: randomCode(8), type: 'percent', value: 10, appliesTo: 'all', active: true, maxUses: 0, validFrom: u.todayISO() };
    ui.formModal({
      title: isNew ? 'New promo code' : 'Edit ' + p.code,
      fields: fields,
      values: values,
      size: 'lg',
      extraActions: [{ label: 'Generate code', kind: 'ghost', icon: 'refresh', onClick: function (close, dlg) {
        dlg.querySelector('[name="code"]').value = randomCode(8);
      } }],
      onOpen: function (dlg) {
        var sel = dlg.querySelector('[name="appliesTo"]');
        var planBox = dlg.querySelector('[name="planIds"]');
        var planField = planBox ? planBox.closest('.field') : null;
        function sync() { if (planField) planField.style.display = sel.value === 'plans' ? '' : 'none'; }
        sel.addEventListener('change', sync); sync();
      },
      onSubmit: function (v) {
        v.code = v.code.toUpperCase();
        v.maxUses = Number(v.maxUses) || 0;
        if (v.appliesTo !== 'plans') v.planIds = [];
        if (isNew) { v.uses = 0; store.insert('promoCodes', v); ui.toast('Promo code ' + v.code + ' created', 'success'); }
        else { store.update('promoCodes', p.id, v); ui.toast('Promo code updated', 'success'); }
        if (done) done();
      }
    });
  }

  function issueGiftForm(done) {
    var defaultExpiry = u.isoDate(u.addMonths(new Date(), 12));
    ui.formModal({
      title: 'Issue gift card',
      fields: [
        { name: 'code', label: 'Card code', required: true, col: 'half', validate: function (v) { return findGift(v) ? 'Code already exists' : null; } },
        { name: 'initialValue', label: 'Value', type: 'number', min: 1, step: '0.01', required: true, col: 'half' },
        { name: 'purchaserName', label: 'Purchased by', required: true, col: 'half' },
        { name: 'recipientName', label: 'Recipient', col: 'half' },
        { name: 'issuedDate', label: 'Issue date', type: 'date', required: true, col: 'half' },
        { name: 'expiryDate', label: 'Expiry date', type: 'date', col: 'half' },
        { name: 'method', label: 'Paid with', type: 'select', col: 'half', options: ['card', 'cash', 'online'], required: true },
        { name: 'recordPayment', label: 'Record this sale as a payment', type: 'checkbox', col: 'half', default: true }
      ],
      values: { code: giftCode(), initialValue: 50, issuedDate: u.todayISO(), expiryDate: defaultExpiry, method: 'card' },
      onSubmit: function (v) {
        var amount = u.round(v.initialValue, 2);
        var g = store.insert('giftCards', {
          code: v.code.toUpperCase(), initialValue: amount, balance: amount, purchaserName: v.purchaserName,
          recipientName: v.recipientName, issuedDate: v.issuedDate, expiryDate: v.expiryDate, status: 'active',
          transactions: [{ date: v.issuedDate, amount: amount, note: 'Issued' }]
        });
        if (v.recordPayment) {
          store.insert('payments', {
            memberId: '', invoiceId: '', amount: amount, method: v.method, date: v.issuedDate,
            status: 'paid', description: 'Gift card sale ' + g.code
          });
        }
        ui.toast('Gift card ' + g.code + ' issued', 'success');
        if (done) done();
        setTimeout(function () { printGift(g); }, 250);
      }
    });
  }

  function redeemForm(g, done) {
    if (giftState(g) !== 'active') { ui.toast('This card cannot be redeemed (' + giftState(g) + ')', 'warning'); return; }
    ui.formModal({
      title: 'Redeem ' + g.code,
      fields: [
        { name: 'amount', label: 'Amount (balance ' + u.fmtMoney(g.balance) + ')', type: 'number', min: 0.01, step: '0.01', required: true, validate: function (v) {
          return v > g.balance ? 'Exceeds the card balance' : null;
        } },
        { name: 'note', label: 'What was it used for?', placeholder: 'e.g. Shop purchase' }
      ],
      values: { amount: g.balance },
      submitLabel: 'Redeem',
      onSubmit: function (v) {
        var updated = addTransaction(g, -v.amount, v.note || 'Redeemed');
        ui.toast('Redeemed ' + u.fmtMoney(v.amount) + '. Remaining ' + u.fmtMoney(updated.balance), 'success');
        if (done) done();
      }
    });
  }

  function topUpForm(g, done) {
    ui.formModal({
      title: 'Top up ' + g.code,
      fields: [
        { name: 'amount', label: 'Top-up amount', type: 'number', min: 1, step: '0.01', required: true },
        { name: 'extendExpiry', label: 'Extend expiry by 12 months', type: 'checkbox', default: true }
      ],
      values: { amount: 25 },
      submitLabel: 'Top up',
      onSubmit: function (v) {
        var patch = { status: 'active' };
        if (v.extendExpiry) patch.expiryDate = u.isoDate(u.addMonths(new Date(), 12));
        addTransaction(g, v.amount, 'Top-up', patch);
        ui.toast('Added ' + u.fmtMoney(v.amount) + ' to ' + g.code, 'success');
        if (done) done();
      }
    });
  }

  function giftDetail(g, done) {
    var st = giftState(g);
    var tx = (g.transactions || []).slice().reverse();
    var body = '<div class="gift-detail">' + giftCardHTML(g) +
      ui.keyValue([
        ['Status', ui.badge(u.titleCase(st), GIFT_BADGE[st]), true],
        ['Purchased by', g.purchaserName], ['Recipient', g.recipientName],
        ['Issued', u.fmtDate(g.issuedDate)], ['Expires', g.expiryDate ? u.fmtDate(g.expiryDate) : 'Never'],
        ['Used', u.fmtMoney(g.initialValue - g.balance + u.sumBy((g.transactions || []).filter(function (t) { return t.note === 'Top-up'; }), 'amount'))]
      ]) +
      '<h4 class="mt-3">Transactions</h4><table class="data-table compact"><thead><tr><th>Date</th><th>Note</th><th class="align-right">Amount</th></tr></thead><tbody>' +
      tx.map(function (t) {
        return '<tr><td>' + u.fmtDate(t.date) + '</td><td>' + u.esc(t.note) + '</td><td class="align-right ' + (t.amount < 0 ? 'text-danger' : 'text-success') + '">' +
          (t.amount > 0 ? '+' : '') + u.fmtMoney(t.amount) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var actions = [];
    if (g.status !== 'void') {
      actions.push({ label: 'Void', kind: 'ghost', icon: 'x', onClick: function (close) {
        ui.confirm('Void gift card ' + g.code + '? The remaining balance of ' + u.fmtMoney(g.balance) + ' will be cancelled.', { danger: true, okLabel: 'Void card' }).then(function (ok) {
          if (!ok) return;
          addTransaction(g, -g.balance, 'Voided', { status: 'void' });
          close(); ui.toast('Gift card voided', 'success'); if (done) done();
        });
      } });
      actions.push({ label: 'Top up', kind: 'secondary', icon: 'plus', onClick: function (close) { close(); topUpForm(store.get('giftCards', g.id), done); } });
    }
    actions.push({ label: 'Print', kind: 'secondary', icon: 'printer', onClick: function () { printGift(g); } });
    if (st === 'active') actions.push({ label: 'Redeem', kind: 'primary', icon: 'minus', onClick: function (close) { close(); redeemForm(store.get('giftCards', g.id), done); } });
    ui.modal({ title: 'Gift card', size: 'md', body: body, actions: actions });
  }

  function giftCardHTML(g) {
    var s = store.getSettings();
    return '<div class="gift-card-visual">' +
      '<div class="gc-top"><span class="gc-brand">' + icon('dumbbell', 20) + u.esc(s.gymName) + '</span><span class="gc-label">GIFT CARD</span></div>' +
      '<div class="gc-amount">' + u.fmtMoney(g.balance) + '</div>' +
      '<div class="gc-to">' + (g.recipientName ? 'For ' + u.esc(g.recipientName) : '') + (g.purchaserName ? ' · from ' + u.esc(g.purchaserName) : '') + '</div>' +
      '<div class="gc-bottom"><code>' + u.esc(g.code) + '</code><span>' + (g.expiryDate ? 'Valid until ' + u.fmtDate(g.expiryDate) : 'No expiry') + '</span></div></div>';
  }

  function printGift(g) {
    var m = ui.modal({
      title: 'Print gift card', size: 'md',
      body: '<div class="gift-print">' + giftCardHTML(g) +
        '<p class="gc-terms">Redeemable at the front desk for memberships, classes, personal training and shop items. Not exchangeable for cash. Present this code at checkout.</p></div>',
      actions: [{ label: 'Close', kind: 'ghost' }, { label: 'Print', kind: 'primary', icon: 'printer', onClick: function () { window.print(); } }]
    });
    return m;
  }

  function copyText(text) {
    var done = function () { ui.toast('Copied ' + text, 'success'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = u.createEl('textarea', { style: 'position:fixed;opacity:0' });
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { ui.toast('Copy failed', 'danger'); }
      ta.remove();
    }
  }

  GM.router.register('/promotions', render);
  GM.nav.add({ path: '/promotions', label: 'Promotions', icon: 'percent', section: 'Growth', order: 20 });

  GM.promotions = {
    evaluate: evaluatePromo, redeem: redeemPromo, findPromo: findPromo, promoState: promoState,
    findGift: findGift, giftState: giftState, addGiftTransaction: addTransaction, issueGiftForm: issueGiftForm
  };
})(window.GM);
