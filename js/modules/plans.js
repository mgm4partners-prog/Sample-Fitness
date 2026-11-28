/* ==========================================================================
   GymFlow - modules/plans.js
   Membership plans: pricing cards, MRR per plan, add/edit/archive/duplicate,
   feature list editor, side-by-side comparison and revenue breakdown.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, charts = GM.charts, icon = GM.icons.get;

  var BILLING = [
    { value: 'monthly', label: 'Monthly', days: 30, perMonth: 1 },
    { value: 'quarterly', label: 'Quarterly', days: 90, perMonth: 1 / 3 },
    { value: 'annual', label: 'Annual', days: 365, perMonth: 1 / 12 },
    { value: 'one-time', label: 'One-time / pass', days: 30, perMonth: 0 }
  ];
  var BILLING_IDX = u.indexBy(BILLING, 'value');
  var PLAN_COLORS = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#2563eb'];

  /* ------------------------------------------------------------ metrics */
  function monthlyValue(plan) {
    if (!plan) return 0;
    var b = BILLING_IDX[plan.billing];
    if (!b) return 0;
    if (plan.billing === 'one-time') return 0;
    return (Number(plan.price) || 0) * b.perMonth;
  }

  function planStats() {
    var members = store.all('members');
    var stats = {};
    store.all('plans').forEach(function (p) {
      stats[p.id] = { active: 0, frozen: 0, total: 0, mrr: 0, revenue12: 0, churned90: 0 };
    });
    members.forEach(function (m) {
      var s = stats[m.planId];
      if (!s) return;
      var st = store.membershipState(m);
      s.total++;
      if (st === 'active') { s.active++; s.mrr += monthlyValue(store.get('plans', m.planId)); }
      if (st === 'frozen') s.frozen++;
      if ((st === 'cancelled' || st === 'expired') && m.membershipEnd && u.diffDays(new Date(), m.membershipEnd) <= 90) s.churned90++;
    });
    // Revenue in last 12 months: paid payments whose member is on the plan at payment time is unknowable,
    // so attribute payments on invoices whose description mentions the plan name, falling back to member's plan.
    var since = u.isoDate(u.addMonths(new Date(), -12));
    var plansByName = {};
    store.all('plans').forEach(function (p) { plansByName[p.name.toLowerCase()] = p; });
    store.list('payments', function (p) { return p.status === 'paid' && p.date >= since; }).forEach(function (pay) {
      var target = null;
      var desc = (pay.description || '').toLowerCase();
      Object.keys(plansByName).forEach(function (n) { if (!target && desc.indexOf(n) !== -1) target = plansByName[n]; });
      if (!target) {
        var mem = store.get('members', pay.memberId);
        if (mem && /member|renew|plan/i.test(pay.description || '')) target = store.get('plans', mem.planId);
      }
      if (target && stats[target.id]) stats[target.id].revenue12 += Number(pay.amount) || 0;
    });
    return stats;
  }

  /* --------------------------------------------------------------- form */
  function featureEditorHTML(features) {
    return '<div class="field field-full"><label class="field-label">Features</label>' +
      '<ul class="feature-editor">' + (features || []).map(featureRow).join('') + '</ul>' +
      '<div class="feature-add"><input class="input input-sm" placeholder="Add a feature (e.g. Unlimited classes)" maxlength="60">' +
      '<button type="button" class="btn btn-sm btn-secondary" data-fe="add">' + icon('plus', 14) + '<span>Add</span></button></div></div>';
  }

  function featureRow(f) {
    return '<li class="feature-row" draggable="true">' +
      '<span class="drag-handle" title="Drag to reorder">⋮⋮</span>' +
      '<input class="input input-sm" value="' + u.esc(f) + '" maxlength="60">' +
      '<button type="button" class="icon-btn" data-fe="up" title="Move up" aria-label="Move up">' + icon('chevronUp', 14) + '</button>' +
      '<button type="button" class="icon-btn" data-fe="down" title="Move down" aria-label="Move down">' + icon('chevronDown', 14) + '</button>' +
      '<button type="button" class="icon-btn danger" data-fe="remove" title="Remove" aria-label="Remove">' + icon('x', 14) + '</button></li>';
  }

  function bindFeatureEditor(root) {
    var list = root.querySelector('.feature-editor');
    var addInput = root.querySelector('.feature-add input');
    function add() {
      var v = addInput.value.trim();
      if (!v) return;
      list.insertAdjacentHTML('beforeend', featureRow(v));
      addInput.value = '';
      addInput.focus();
    }
    root.querySelector('[data-fe="add"]').addEventListener('click', add);
    addInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    list.addEventListener('click', function (e) {
      var b = e.target.closest('[data-fe]');
      if (!b) return;
      var li = b.closest('li');
      var act = b.getAttribute('data-fe');
      if (act === 'remove') li.remove();
      if (act === 'up' && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
      if (act === 'down' && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
    });
    var dragging = null;
    list.addEventListener('dragstart', function (e) {
      dragging = e.target.closest('li');
      if (dragging) { dragging.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; }
    });
    list.addEventListener('dragend', function () { if (dragging) dragging.classList.remove('dragging'); dragging = null; });
    list.addEventListener('dragover', function (e) {
      e.preventDefault();
      var over = e.target.closest('li');
      if (!dragging || !over || over === dragging) return;
      var r = over.getBoundingClientRect();
      list.insertBefore(dragging, e.clientY > r.top + r.height / 2 ? over.nextElementSibling : over);
    });
  }

  function readFeatures(root) {
    return u.$$('.feature-editor input', root).map(function (i) { return i.value.trim(); }).filter(Boolean);
  }

  function planFields() {
    return [
      { name: 'name', label: 'Plan name', required: true, col: 'half',
        validate: function (v, vals) {
          var dup = store.list('plans', function (p) { return p.name.toLowerCase() === String(v).toLowerCase() && p.id !== vals.id; });
          return dup.length ? 'A plan with this name exists' : null;
        } },
      { name: 'billing', label: 'Billing cycle', type: 'select', required: true, col: 'half',
        options: BILLING.map(function (b) { return { value: b.value, label: b.label }; }) },
      { name: 'price', label: 'Price', type: 'number', min: 0, step: 0.01, required: true, col: 'third' },
      { name: 'signupFee', label: 'Signup fee', type: 'number', min: 0, step: 0.01, col: 'third' },
      { name: 'durationDays', label: 'Duration (days)', type: 'number', min: 1, max: 3650, step: 1, required: true, col: 'third' },
      { name: 'classCredits', label: 'Class credits / period', type: 'number', min: 0, step: 1, col: 'half', help: '0 = unlimited' },
      { name: 'color', label: 'Accent colour', type: 'color', col: 'half' },
      { name: 'description', label: 'Short description', type: 'textarea', rows: 2, col: 'full' },
      { name: 'active', label: 'Available for new sign-ups', type: 'checkbox', col: 'full' },
      { name: 'id', type: 'hidden' }
    ];
  }

  function openPlanForm(plan, onSaved) {
    var isNew = !plan;
    var values = plan ? u.deepClone(plan) : {
      billing: 'monthly', durationDays: 30, price: 49, signupFee: 0, classCredits: 0, active: true,
      color: PLAN_COLORS[store.count('plans') % PLAN_COLORS.length], features: []
    };
    ui.formModal({
      title: isNew ? 'New plan' : 'Edit ' + plan.name,
      size: 'lg',
      fields: planFields(),
      values: values,
      extraHTML: featureEditorHTML(values.features),
      submitLabel: isNew ? 'Create plan' : 'Save plan',
      onOpen: function (dlg) {
        bindFeatureEditor(dlg);
        var billSel = dlg.querySelector('[name=billing]');
        var dur = dlg.querySelector('[name=durationDays]');
        billSel.addEventListener('change', function () {
          var b = BILLING_IDX[billSel.value];
          if (b && billSel.value !== 'one-time') dur.value = b.days;
        });
      },
      onSubmit: function (v, close, form) {
        delete v.id;
        v.features = readFeatures(form.closest('.modal'));
        v.price = u.toNumber(v.price);
        v.signupFee = u.toNumber(v.signupFee);
        v.classCredits = u.toNumber(v.classCredits);
        v.durationDays = u.toNumber(v.durationDays, 30);
        var saved;
        if (isNew) {
          saved = store.insert('plans', v);
          ui.toast('Plan created', 'success');
        } else {
          var priceChanged = Number(plan.price) !== v.price;
          saved = store.update('plans', plan.id, v);
          ui.toast('Plan saved' + (priceChanged ? ' — new price applies at next renewal' : ''), 'success');
        }
        if (onSaved) onSaved(saved);
      }
    });
  }

  function duplicatePlan(p) {
    var name = p.name + ' (copy)', n = 2;
    while (store.list('plans', function (x) { return x.name === name; }).length) name = p.name + ' (copy ' + n++ + ')';
    var copy = u.deepClone(p);
    delete copy.id; delete copy.createdAt; delete copy.updatedAt;
    copy.name = name;
    copy.active = false;
    var rec = store.insert('plans', copy);
    ui.toast('Duplicated as “' + name + '” (archived until you publish it)', 'success');
    return rec;
  }

  function deletePlan(p, onDone) {
    var users = store.count('members', function (m) { return m.planId === p.id; });
    if (users) {
      ui.modal({
        title: 'Cannot delete plan', size: 'sm',
        body: '<p>' + u.esc(p.name) + ' is assigned to ' + u.pluralize(users, 'member') + '. Move them to another plan first, or archive this plan instead.</p>',
        actions: [
          { label: 'Close', kind: 'ghost' },
          { label: 'Move members…', kind: 'primary', onClick: function (close) { close(); openMoveMembers(p, onDone); } }
        ]
      });
      return;
    }
    ui.confirm('Delete plan “' + p.name + '” permanently?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
      if (!ok) return;
      store.remove('plans', p.id);
      ui.toast('Plan deleted', 'success');
      onDone();
    });
  }

  function openMoveMembers(p, onDone) {
    var members = store.list('members', function (m) { return m.planId === p.id; });
    ui.formModal({
      title: 'Move ' + u.pluralize(members.length, 'member') + ' from ' + p.name,
      size: 'sm',
      fields: [
        { name: 'target', label: 'New plan', type: 'select', required: true,
          options: store.list('plans', function (x) { return x.id !== p.id; }).map(function (x) { return { value: x.id, label: x.name }; }) },
        { name: 'keepDates', label: 'Keep current start/end dates', type: 'checkbox', default: true }
      ],
      submitLabel: 'Move members',
      onSubmit: function (v) {
        var target = store.get('plans', v.target);
        members.forEach(function (m) {
          var patch = { planId: target.id };
          if (!v.keepDates) {
            patch.membershipStart = u.todayISO();
            patch.membershipEnd = GM.members ? GM.members.planEndDate(target, u.todayISO()) : u.isoDate(u.addDays(new Date(), target.durationDays || 30));
          }
          store.update('members', m.id, patch, { silent: true });
        });
        store.log('moved members', 'plans', p.id, members.length + ' to ' + target.name);
        ui.toast(u.pluralize(members.length, 'member') + ' moved to ' + target.name, 'success');
        onDone();
      }
    });
  }

  /* -------------------------------------------------------------- views */
  function planCard(p, s) {
    var b = BILLING_IDX[p.billing] || BILLING[0];
    var color = p.color || u.colorFor(p.id);
    var suffix = p.billing === 'one-time' ? '' : '/' + (p.billing === 'annual' ? 'yr' : p.billing === 'quarterly' ? 'qtr' : 'mo');
    return '<article class="plan-card' + (p.active === false ? ' archived' : '') + '" style="--plan-color:' + color + '">' +
      '<div class="plan-card-head">' +
      '<div><h3>' + u.esc(p.name) + '</h3><span class="muted">' + u.esc(b.label) + (p.durationDays && p.billing === 'one-time' ? ' · ' + p.durationDays + ' days' : '') + '</span></div>' +
      (p.active === false ? ui.badge('Archived', 'neutral') : '') +
      ui.iconButton('more', { action: 'plan-menu', id: p.id, title: 'Plan actions' }) + '</div>' +
      '<div class="plan-price"><span class="amount">' + u.fmtMoney(p.price, { decimals: p.price % 1 ? 2 : 0 }) + '</span><span class="per">' + suffix + '</span></div>' +
      (p.signupFee ? '<div class="plan-fee">+ ' + u.fmtMoney(p.signupFee) + ' signup fee</div>' : '<div class="plan-fee">No signup fee</div>') +
      (p.description ? '<p class="plan-desc">' + u.esc(p.description) + '</p>' : '') +
      '<ul class="plan-features">' +
      '<li>' + icon('check', 14) + (p.classCredits ? p.classCredits + ' class credits' : 'Unlimited classes') + '</li>' +
      (p.features || []).map(function (f) { return '<li>' + icon('check', 14) + u.esc(f) + '</li>'; }).join('') + '</ul>' +
      '<div class="plan-metrics">' +
      '<div><b>' + s.active + '</b><small>active</small></div>' +
      '<div><b>' + u.fmtMoney(s.mrr, { decimals: 0 }) + '</b><small>MRR</small></div>' +
      '<div><b>' + s.churned90 + '</b><small>churned 90d</small></div></div>' +
      '<div class="plan-actions">' +
      '<a class="btn btn-sm btn-ghost" href="#/members?plan=' + p.id + '">' + icon('users', 14) + '<span>Members</span></a>' +
      ui.button('Edit', { size: 'sm', icon: 'edit', action: 'plan-edit', id: p.id }) + '</div></article>';
  }

  function compareTable(plans) {
    if (plans.length < 2) return '<p class="muted pad">Add at least two plans to compare.</p>';
    var allFeatures = u.uniq([].concat.apply([], plans.map(function (p) { return p.features || []; })));
    var rows = [
      ['Price', function (p) { return u.fmtMoney(p.price); }],
      ['Billing', function (p) { return (BILLING_IDX[p.billing] || {}).label || p.billing; }],
      ['Effective monthly', function (p) { return p.billing === 'one-time' ? '—' : u.fmtMoney(monthlyValue(p)); }],
      ['Cost per day', function (p) { return u.fmtMoney((Number(p.price) || 0) / (Number(p.durationDays) || 30)); }],
      ['Signup fee', function (p) { return p.signupFee ? u.fmtMoney(p.signupFee) : 'None'; }],
      ['Duration', function (p) { return p.durationDays + ' days'; }],
      ['Class credits', function (p) { return p.classCredits ? String(p.classCredits) : 'Unlimited'; }]
    ];
    return '<div class="table-scroll"><table class="data-table compare-table"><thead><tr><th></th>' +
      plans.map(function (p) { return '<th style="border-top:3px solid ' + (p.color || '#4f46e5') + '">' + u.esc(p.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><th scope="row">' + r[0] + '</th>' + plans.map(function (p) { return '<td>' + u.esc(r[1](p)) + '</td>'; }).join('') + '</tr>';
      }).join('') +
      allFeatures.map(function (f) {
        return '<tr><th scope="row">' + u.esc(f) + '</th>' + plans.map(function (p) {
          return '<td class="align-center">' + ((p.features || []).indexOf(f) !== -1 ? '<span class="text-success">' + icon('check', 16) + '</span>' : '<span class="muted">—</span>') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function renderPlans(ctx) {
    var el = u.createEl('div', { class: 'mount' });
    ctx.el.appendChild(el);
    var showArchived = ctx.query.archived === '1';
    var cleanups = [];

    function render() {
      cleanups.forEach(function (fn) { fn(); });
      cleanups = [];
      var plans = u.sortBy(store.all('plans'), function (p) { return Number(p.price) || 0; });
      var visible = plans.filter(function (p) { return showArchived || p.active !== false; });
      var archivedCount = plans.filter(function (p) { return p.active === false; }).length;
      var stats = planStats();
      var totalMRR = u.sumBy(plans, function (p) { return stats[p.id].mrr; });
      var activeMembers = u.sumBy(plans, function (p) { return stats[p.id].active; });
      var noPlan = store.count('members', function (m) { return !m.planId && store.membershipState(m) === 'active'; });
      var arpm = activeMembers ? totalMRR / activeMembers : 0;
      var top = plans.slice().sort(function (a, b) { return stats[b.id].active - stats[a.id].active; })[0];

      el.innerHTML =
        ui.pageHeader({
          title: 'Membership plans',
          subtitle: 'Pricing, packages and recurring revenue',
          actions: (archivedCount ? '<label class="checkbox"><input type="checkbox" data-action="toggle-archived"' + (showArchived ? ' checked' : '') + '><span>Show archived (' + archivedCount + ')</span></label>' : '') +
            ui.button('New plan', { icon: 'plus', kind: 'primary', action: 'plan-new' })
        }) +
        '<div class="stats-grid">' +
        ui.statCard({ label: 'Monthly recurring revenue', value: u.fmtMoney(totalMRR, { decimals: 0 }), icon: 'dollar', color: '#059669', sub: u.fmtMoney(totalMRR * 12, { decimals: 0 }) + ' / year' }) +
        ui.statCard({ label: 'Avg. revenue per member', value: u.fmtMoney(arpm), icon: 'user', color: '#4f46e5', sub: 'per month' }) +
        ui.statCard({ label: 'Most popular', value: top ? top.name : '—', icon: 'star', color: '#d97706', sub: top ? stats[top.id].active + ' active members' : '' }) +
        ui.statCard({ label: 'Active without plan', value: noPlan, icon: 'alert', color: noPlan ? '#dc2626' : '#64748b', href: noPlan ? '#/members?status=active' : undefined }) +
        '</div>' +
        (visible.length
          ? '<div class="plan-grid">' + visible.map(function (p) { return planCard(p, stats[p.id]); }).join('') + '</div>'
          : ui.emptyState({ icon: 'layers', title: 'No plans yet', message: 'Create membership plans to start selling memberships.', action: ui.button('New plan', { icon: 'plus', kind: 'primary', action: 'plan-new' }) })) +
        '<div class="plans-lower">' +
        ui.card('MRR by plan', '<div class="plan-donut"></div>') +
        ui.card('Members by plan', '<div class="plan-bars"></div>') +
        '</div>' +
        ui.card('Compare plans', compareTable(plans.filter(function (p) { return p.active !== false; })), { flush: true, class: 'compare-card' }) +
        ui.card('Revenue (last 12 months)', '<div class="plan-rev-table"></div>', { flush: true });

      var withData = plans.filter(function (p) { return stats[p.id].total > 0; });
      charts.donut(el.querySelector('.plan-donut'), {
        items: withData.map(function (p) { return { label: p.name, value: u.round(stats[p.id].mrr, 2), color: p.color }; }),
        format: function (v) { return u.fmtMoney(v, { decimals: 0 }); },
        centerLabel: 'MRR', height: 220
      });
      var barsEl = el.querySelector('.plan-bars');
      var drawBars = function () {
        charts.bar(barsEl, {
          labels: withData.map(function (p) { return p.name; }),
          series: [
            { name: 'Active', values: withData.map(function (p) { return stats[p.id].active; }), color: '#059669' },
            { name: 'Frozen', values: withData.map(function (p) { return stats[p.id].frozen; }), color: '#0891b2' },
            { name: 'Other', values: withData.map(function (p) { var s = stats[p.id]; return s.total - s.active - s.frozen; }), color: '#94a3b8' }
          ],
          stacked: true, height: 220
        });
      };
      drawBars();
      cleanups.push(charts.autoResize(barsEl, drawBars));

      ui.table({
        el: el.querySelector('.plan-rev-table'),
        rows: plans.map(function (p) { return Object.assign({ _s: stats[p.id] }, p); }),
        pageSize: 20,
        columns: [
          { key: 'name', label: 'Plan', render: function (p) { return '<span class="plan-dot" style="background:' + (p.color || '#4f46e5') + '"></span>' + u.esc(p.name) + (p.active === false ? ' ' + ui.badge('Archived') : ''); } },
          { key: 'price', label: 'Price', align: 'right', render: function (p) { return u.fmtMoney(p.price); } },
          { key: 'active', label: 'Active', align: 'right', sortValue: function (p) { return p._s.active; }, render: function (p) { return String(p._s.active); } },
          { key: 'total', label: 'All members', align: 'right', sortValue: function (p) { return p._s.total; }, render: function (p) { return String(p._s.total); } },
          { key: 'mrr', label: 'MRR', align: 'right', sortValue: function (p) { return p._s.mrr; }, render: function (p) { return u.fmtMoney(p._s.mrr); } },
          { key: 'rev', label: 'Collected (12m)', align: 'right', sortValue: function (p) { return p._s.revenue12; }, render: function (p) { return u.fmtMoney(p._s.revenue12); } },
          { key: 'share', label: 'Share of MRR', sortValue: function (p) { return p._s.mrr; },
            render: function (p) { var pct = totalMRR ? p._s.mrr / totalMRR * 100 : 0; return '<div class="share-cell">' + ui.progress(pct, 100, 'primary') + '<span>' + u.fmtPercent(pct, 0) + '</span></div>'; } }
        ],
        initialSort: { key: 'mrr', dir: 'desc' }
      });
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      var p = store.get('plans', b.getAttribute('data-id'));
      if (a === 'plan-new') openPlanForm(null, render);
      if (a === 'plan-edit' && p) openPlanForm(p, render);
      if (a === 'plan-menu' && p) {
        e.stopPropagation();
        ui.dropdown(b, [
          { label: 'Edit', icon: 'edit', onClick: function () { openPlanForm(p, render); } },
          { label: 'Duplicate', icon: 'copy', onClick: function () { duplicatePlan(p); showArchived = true; render(); } },
          p.active === false
            ? { label: 'Publish', icon: 'play', onClick: function () { store.update('plans', p.id, { active: true }); ui.toast('Plan published', 'success'); render(); } }
            : { label: 'Archive', icon: 'pause', onClick: function () { store.update('plans', p.id, { active: false }); ui.toast('Plan archived — existing members keep it', 'info'); render(); } },
          { label: 'Move members…', icon: 'users', onClick: function () { openMoveMembers(p, render); } },
          { divider: true },
          { label: 'Delete', icon: 'trash', danger: true, onClick: function () { deletePlan(p, render); } }
        ]);
      }
    });
    el.addEventListener('change', function (e) {
      if (e.target.matches('[data-action="toggle-archived"]')) {
        showArchived = e.target.checked;
        GM.router.setQuery({ archived: showArchived ? '1' : '' });
        render();
      }
    });

    render();
    return function () { cleanups.forEach(function (fn) { fn(); }); };
  }

  GM.plans = { monthlyValue: monthlyValue, openForm: openPlanForm, BILLING: BILLING };
  GM.router.register('/plans', renderPlans);
  GM.nav.add({ path: '/plans', label: 'Plans', icon: 'layers', section: 'Billing', order: 30 });
})(window.GM);
