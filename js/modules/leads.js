/* ==========================================================================
   GymFlow - modules/leads.js
   Sales pipeline: kanban with drag & drop, list view, follow-ups,
   conversion to members, funnel and source analytics.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var STAGES = [
    { value: 'new', label: 'New', color: '#4f46e5', icon: 'inbox' },
    { value: 'contacted', label: 'Contacted', color: '#0891b2', icon: 'phone' },
    { value: 'trial', label: 'Trial', color: '#7c3aed', icon: 'zap' },
    { value: 'won', label: 'Won', color: '#059669', icon: 'award' },
    { value: 'lost', label: 'Lost', color: '#64748b', icon: 'x' }
  ];
  var STAGE_INDEX = {};
  STAGES.forEach(function (s, i) { STAGE_INDEX[s.value] = i; });
  var LOST_REASONS = ['Price', 'Location', 'Chose competitor', 'No response', 'Not ready', 'Other'];
  var INTERESTS = ['General membership', 'Personal training', 'Group classes', 'Swimming', 'Weight loss', 'Strength', 'Corporate'];

  GM.nav.add({
    path: '/leads', label: 'Leads', icon: 'target', section: 'Growth', order: 10,
    badge: function () {
      var n = store.count('leads', function (l) { return followUpState(l).key === 'overdue' || followUpState(l).key === 'today'; });
      return n || '';
    }
  });

  /* ----------------------------------------------------------- helpers */
  function stage(v) { return STAGES[STAGE_INDEX[v]] || STAGES[0]; }

  function isOpen(l) { return l.status !== 'won' && l.status !== 'lost'; }

  function followUpState(l) {
    if (!isOpen(l) || !l.followUp) return { key: 'none', label: '', kind: 'neutral' };
    var d = u.diffDays(l.followUp, new Date());
    if (d < 0) return { key: 'overdue', label: 'Overdue ' + Math.abs(d) + 'd', kind: 'danger' };
    if (d === 0) return { key: 'today', label: 'Today', kind: 'warning' };
    if (d === 1) return { key: 'soon', label: 'Tomorrow', kind: 'info' };
    return { key: 'later', label: u.fmtDate(l.followUp, 'short'), kind: 'neutral' };
  }

  function sources() {
    var s = store.getSettings().leadSources || [];
    return u.uniq(s.concat(store.all('leads').map(function (l) { return l.source; }).filter(Boolean)));
  }

  function staffName(id) {
    var s = store.get('staff', id);
    return s ? u.fullName(s) : '';
  }

  function leadFields() {
    return [
      { type: 'section', label: 'Contact' },
      { name: 'firstName', label: 'First name', required: true, col: 'half' },
      { name: 'lastName', label: 'Last name', col: 'half' },
      { name: 'email', label: 'Email', type: 'email', col: 'half' },
      { name: 'phone', label: 'Phone', type: 'tel', col: 'half' },
      { type: 'section', label: 'Opportunity' },
      { name: 'status', label: 'Stage', type: 'select', options: STAGES, required: true, col: 'third' },
      { name: 'source', label: 'Source', type: 'select', options: sources(), col: 'third' },
      { name: 'interest', label: 'Interest', type: 'select', options: INTERESTS, col: 'third' },
      { name: 'value', label: 'Est. annual value', type: 'number', min: 0, step: '1', col: 'third' },
      { name: 'followUp', label: 'Follow-up date', type: 'date', col: 'third' },
      { name: 'assignedTo', label: 'Assigned to', type: 'select', options: ui.staffOptions(), col: 'third' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 3 }
    ];
  }

  function openLeadForm(existing, onDone, defaults) {
    ui.formModal({
      title: existing ? 'Edit lead' : 'New lead',
      size: 'lg',
      fields: leadFields(),
      values: existing || Object.assign({ status: 'new', followUp: u.isoDate(u.addDays(new Date(), 1)), value: 600 }, defaults || {}),
      submitLabel: existing ? 'Save' : 'Create lead',
      onSubmit: function (v) {
        if (!v.email && !v.phone) return { errors: { email: 'Provide an email or phone', phone: 'Provide an email or phone' } };
        if (v.value === '') v.value = 0;
        var dupe = store.list('leads', function (l) {
          return (!existing || l.id !== existing.id) && v.email && l.email && l.email.toLowerCase() === v.email.toLowerCase();
        })[0];
        if (dupe && !existing) ui.toast('Note: another lead already uses this email', 'warning');
        if (existing) {
          if (existing.status !== v.status) v.stageChangedAt = u.nowISO();
          store.update('leads', existing.id, v);
          ui.toast('Lead updated', 'success');
        } else {
          v.stageChangedAt = u.nowISO();
          v.history = [{ at: u.nowISO(), status: v.status, note: 'Lead created' }];
          store.insert('leads', v);
          ui.toast('Lead created', 'success');
        }
        if (onDone) onDone();
      }
    });
  }

  function moveLead(lead, newStatus, note) {
    if (!lead || lead.status === newStatus) return;
    var history = (lead.history || []).concat([{ at: u.nowISO(), status: newStatus, from: lead.status, note: note || '' }]);
    var patch = { status: newStatus, stageChangedAt: u.nowISO(), history: history };
    if (newStatus === 'contacted' && !lead.followUp) patch.followUp = u.isoDate(u.addDays(new Date(), 3));
    if (newStatus === 'trial') patch.trialStart = patch.trialStart || u.todayISO();
    store.update('leads', lead.id, patch);
  }

  function askLostReason(lead, onDone) {
    ui.formModal({
      title: 'Mark ' + u.fullName(lead) + ' as lost',
      size: 'sm',
      fields: [
        { name: 'lostReason', label: 'Reason', type: 'select', options: LOST_REASONS, required: true },
        { name: 'note', label: 'Note', type: 'textarea', rows: 2 }
      ],
      submitLabel: 'Mark lost',
      onSubmit: function (v) {
        moveLead(lead, 'lost', v.lostReason + (v.note ? ': ' + v.note : ''));
        store.update('leads', lead.id, { lostReason: v.lostReason }, { silent: true });
        if (onDone) onDone();
      }
    });
  }

  function convertLead(lead, onDone) {
    var plans = store.list('plans', function (p) { return p.active !== false; });
    if (!plans.length) { ui.toast('Create a membership plan first', 'warning'); return; }
    ui.formModal({
      title: 'Convert ' + u.fullName(lead) + ' to member',
      fields: [
        { name: 'planId', label: 'Membership plan', type: 'select', options: ui.planOptions(), required: true },
        { name: 'startDate', label: 'Start date', type: 'date', required: true, col: 'half' },
        { name: 'trainerId', label: 'Trainer (optional)', type: 'select', options: ui.trainerOptions(), col: 'half' },
        { name: 'createInvoice', label: 'Create first invoice (plan price + signup fee)', type: 'checkbox' }
      ],
      values: { planId: plans[0].id, startDate: u.todayISO(), createInvoice: true },
      submitLabel: 'Convert',
      onSubmit: function (v) {
        var plan = store.get('plans', v.planId);
        var duration = (plan && plan.durationDays) || 30;
        var member = store.insert('members', {
          firstName: lead.firstName, lastName: lead.lastName || '', email: lead.email || '', phone: lead.phone || '',
          joinDate: v.startDate, status: 'active', planId: v.planId,
          membershipStart: v.startDate, membershipEnd: u.isoDate(u.addDays(v.startDate, duration)),
          trainerId: v.trainerId || '', notes: lead.notes ? 'From lead: ' + lead.notes : '',
          tags: ['converted-lead'].concat(lead.source ? [u.slugify(lead.source)] : []),
          barcode: String(100000 + Math.floor(Math.random() * 900000))
        });
        if (v.createInvoice && plan) {
          var items = [{ description: plan.name + ' membership', qty: 1, unitPrice: Number(plan.price) || 0 }];
          if (Number(plan.signupFee)) items.push({ description: 'Signup fee', qty: 1, unitPrice: Number(plan.signupFee) });
          store.insert('invoices', {
            number: store.nextInvoiceNumber(), memberId: member.id, items: items,
            issueDate: u.todayISO(), dueDate: u.isoDate(u.addDays(new Date(), 7)),
            status: 'sent', taxRate: store.getSettings().taxRate || 0, notes: 'Welcome to ' + store.getSettings().gymName + '!'
          });
        }
        moveLead(lead, 'won', 'Converted to member');
        store.update('leads', lead.id, { memberId: member.id, convertedAt: u.nowISO() }, { silent: true });
        store.notify('New member', u.fullName(member) + ' joined from the sales pipeline.', 'success', '/members/' + member.id);
        ui.toast(u.fullName(member) + ' is now a member', 'success');
        if (onDone) onDone(member);
      }
    });
  }

  function openLeadDetail(id, onChange) {
    var lead = store.get('leads', id);
    if (!lead) return;
    var body = u.createEl('div', { class: 'lead-detail' });
    var actions = [
      { label: 'Delete', kind: 'ghost', icon: 'trash', onClick: function (close) {
        ui.confirm('Delete lead ' + u.fullName(lead) + '?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (!ok) return;
          store.remove('leads', lead.id);
          close();
          if (onChange) onChange();
        });
      } },
      { label: 'Edit', icon: 'edit', onClick: function (close) { close(); openLeadForm(store.get('leads', id), onChange); } }
    ];
    if (isOpen(lead)) {
      actions.push({ label: 'Convert to member', kind: 'primary', icon: 'userPlus', onClick: function (close) { close(); convertLead(lead, onChange); } });
    } else if (lead.memberId && store.get('members', lead.memberId)) {
      actions.push({ label: 'Open member', kind: 'primary', icon: 'user', onClick: function (close) { close(); GM.router.navigate('/members/' + lead.memberId); } });
    }
    var m = ui.modal({ title: u.fullName(lead), size: 'lg', body: body, actions: actions });

    function render() {
      lead = store.get('leads', id);
      if (!lead) { m.close(); return; }
      var st = stage(lead.status);
      var fu = followUpState(lead);
      var history = (lead.history || []).slice().reverse();
      body.innerHTML =
        '<div class="lead-stepper">' + STAGES.filter(function (s) { return s.value !== 'lost'; }).map(function (s) {
          var idx = STAGE_INDEX[s.value], cur = STAGE_INDEX[lead.status];
          var cls = lead.status === 'lost' ? '' : (idx < cur ? 'done' : idx === cur ? 'current' : '');
          return '<button type="button" class="lead-step ' + cls + '" data-move="' + s.value + '" style="--stage:' + s.color + '">' + icon(s.icon, 14) + u.esc(s.label) + '</button>';
        }).join('') +
        '<button type="button" class="lead-step lost' + (lead.status === 'lost' ? ' current' : '') + '" data-move="lost">' + icon('x', 14) + 'Lost</button></div>' +
        '<div class="lead-detail-grid">' +
          ui.card('Contact', ui.keyValue([
            ['Email', lead.email ? '<a href="mailto:' + u.esc(lead.email) + '">' + u.esc(lead.email) + '</a>' : '—', true],
            ['Phone', lead.phone ? '<a href="tel:' + u.esc(lead.phone) + '">' + u.esc(lead.phone) + '</a>' : '—', true],
            ['Source', lead.source],
            ['Interest', lead.interest],
            ['Assigned to', staffName(lead.assignedTo)]
          ])) +
          ui.card('Opportunity', ui.keyValue([
            ['Stage', ui.badge(st.label, lead.status === 'won' ? 'success' : lead.status === 'lost' ? 'neutral' : 'primary'), true],
            ['Est. value', u.fmtMoney(lead.value)],
            ['Follow-up', fu.label ? ui.badge(fu.label, fu.kind) : u.fmtDate(lead.followUp), true],
            ['Created', u.fmtDate(lead.createdAt)],
            ['In stage for', lead.stageChangedAt ? u.pluralize(Math.max(0, u.diffDays(new Date(), lead.stageChangedAt)), 'day') : '—'],
            lead.lostReason ? ['Lost reason', lead.lostReason] : null
          ])) +
        '</div>' +
        (lead.notes ? '<div class="lead-notes">' + u.esc(lead.notes) + '</div>' : '') +
        '<div class="lead-log-add"><input class="input" type="text" placeholder="Log a call, email or note…" id="leadNote">' +
        ui.button('Add note', { action: 'note', icon: 'send' }) +
        '<input class="input lead-followup-input" type="date" id="leadFollow" value="' + u.esc(lead.followUp || '') + '" title="Next follow-up"></div>' +
        '<h4 class="eq-section-title">History</h4>' +
        (history.length ? '<ul class="lead-history">' + history.map(function (h) {
          return '<li><span class="lead-hist-dot" style="background:' + stage(h.status || lead.status).color + '"></span><div>' +
            '<strong>' + (h.from ? u.esc(stage(h.from).label) + ' → ' + u.esc(stage(h.status).label) : (h.type === 'note' ? 'Note' : u.esc(stage(h.status).label))) + '</strong>' +
            (h.note ? '<p>' + u.esc(h.note) + '</p>' : '') + '<small class="muted">' + u.fmtDateTime(h.at) + '</small></div></li>';
        }).join('') + '</ul>' : '<p class="muted">No history yet.</p>');
    }

    body.addEventListener('click', function (ev) {
      var mv = ev.target.closest('[data-move]');
      if (mv) {
        var to = mv.getAttribute('data-move');
        if (to === lead.status) return;
        if (to === 'lost') { askLostReason(lead, function () { render(); if (onChange) onChange(); }); return; }
        if (to === 'won') { m.close(); convertLead(lead, onChange); return; }
        moveLead(lead, to);
        render();
        if (onChange) onChange();
        return;
      }
      if (ev.target.closest('[data-action="note"]')) {
        var input = body.querySelector('#leadNote');
        var txt = input.value.trim();
        if (!txt) { input.focus(); return; }
        var hist = (lead.history || []).concat([{ at: u.nowISO(), status: lead.status, type: 'note', note: txt }]);
        var patch = { history: hist, lastContact: u.nowISO() };
        if (lead.status === 'new') {
          patch.status = 'contacted';
          patch.stageChangedAt = u.nowISO();
          hist.push({ at: u.nowISO(), from: 'new', status: 'contacted', note: 'Auto-advanced after first contact' });
        }
        store.update('leads', lead.id, patch);
        render();
        if (onChange) onChange();
      }
    });
    body.addEventListener('change', function (ev) {
      if (ev.target.id === 'leadFollow') {
        store.update('leads', lead.id, { followUp: ev.target.value });
        render();
        if (onChange) onChange();
      }
    });
    body.addEventListener('keydown', function (ev) {
      if (ev.target.id === 'leadNote' && ev.key === 'Enter') {
        ev.preventDefault();
        body.querySelector('[data-action="note"]').click();
      }
    });
    render();
  }

  /* -------------------------------------------------------------- page */
  GM.router.register('/leads', function (ctx) {
    var el = ctx.el;
    var state = {
      view: ctx.query.view || 'board',
      source: ctx.query.source || '',
      assigned: ctx.query.assigned || '',
      search: ctx.query.q || '',
      showClosed: ctx.query.closed !== '0'
    };

    el.innerHTML = ui.pageHeader({
      title: 'Leads',
      subtitle: 'Track prospects from first contact to membership',
      actions: ui.button('Export CSV', { icon: 'download', action: 'export' }) +
        ui.button('Import CSV', { icon: 'upload', action: 'import' }) +
        ui.button('New lead', { icon: 'plus', kind: 'primary', action: 'add' })
    }) +
      '<div class="stats-grid" id="leadStats"></div>' +
      '<div class="filter-bar lead-filters" id="leadFilters"></div>' +
      '<div id="leadView"></div>' +
      '<div class="grid-2 lead-charts">' +
        ui.card('Conversion funnel', '<div id="leadFunnel"></div>') +
        ui.card('Leads by source', '<div id="leadSources"></div>') +
      '</div>';

    var view = el.querySelector('#leadView');
    var dragId = null;

    function filtered() {
      return store.list('leads', function (l) {
        if (state.source && l.source !== state.source) return false;
        if (state.assigned && l.assignedTo !== state.assigned) return false;
        if (!state.showClosed && !isOpen(l)) return false;
        if (state.search && !u.matchesSearch(l, state.search, ['firstName', 'lastName', 'email', 'phone', 'notes', 'interest', function (x) { return u.fullName(x); }])) return false;
        return true;
      });
    }

    function renderStats() {
      var all = store.all('leads');
      var open = all.filter(isOpen);
      var won = all.filter(function (l) { return l.status === 'won'; });
      var closed = all.filter(function (l) { return !isOpen(l); });
      var rate = closed.length ? won.length / closed.length * 100 : 0;
      var due = open.filter(function (l) { var k = followUpState(l).key; return k === 'overdue' || k === 'today'; });
      var monthStart = u.startOfMonth(new Date());
      var wonThisMonth = won.filter(function (l) { return l.convertedAt ? u.toDate(l.convertedAt) >= monthStart : (l.stageChangedAt && u.toDate(l.stageChangedAt) >= monthStart); });
      el.querySelector('#leadStats').innerHTML =
        ui.statCard({ label: 'Open leads', value: String(open.length), icon: 'target', color: '#4f46e5', sub: u.fmtMoney(u.sumBy(open, 'value'), { decimals: 0 }) + ' pipeline' }) +
        ui.statCard({ label: 'Follow-ups due', value: String(due.length), icon: 'phone', color: due.length ? '#dc2626' : '#059669', sub: 'today or overdue' }) +
        ui.statCard({ label: 'Win rate', value: u.fmtPercent(rate, 0), icon: 'award', color: '#059669', sub: won.length + ' won / ' + closed.length + ' closed' }) +
        ui.statCard({ label: 'Won this month', value: String(wonThisMonth.length), icon: 'userPlus', color: '#7c3aed', sub: u.fmtMoney(u.sumBy(wonThisMonth, 'value'), { decimals: 0 }) });
    }

    function renderFilters() {
      el.querySelector('#leadFilters').innerHTML =
        '<div class="search-box">' + icon('search', 16) + '<input type="search" class="input" data-filter="search" placeholder="Search leads…" value="' + u.esc(state.search) + '"></div>' +
        ui.filterSelect('source', 'All sources', sources(), state.source) +
        ui.filterSelect('assigned', 'Anyone', ui.staffOptions(), state.assigned) +
        '<label class="checkbox"><input type="checkbox" data-filter="closed"' + (state.showClosed ? ' checked' : '') + '><span>Show won/lost</span></label>' +
        '<span class="spacer"></span>' +
        ui.segmented('view', [{ value: 'board', label: 'Board', icon: 'columns' }, { value: 'list', label: 'List', icon: 'list' }], state.view);
      ui.bindSegmented(el.querySelector('#leadFilters'), 'view', function (v) {
        state.view = v;
        GM.router.setQuery({ view: v });
        renderView();
      });
    }

    function leadCard(l) {
      var fu = followUpState(l);
      return '<article class="lead-card' + (fu.key === 'overdue' ? ' is-overdue' : fu.key === 'today' ? ' is-today' : '') + '" draggable="true" data-lead="' + l.id + '">' +
        '<div class="lead-card-top">' + ui.avatar(l, 28) + '<div class="lead-card-name"><strong>' + u.esc(u.fullName(l)) + '</strong>' +
        '<small class="muted">' + u.esc(l.interest || l.source || '') + '</small></div>' +
        ui.iconButton('more', { action: 'lead-more', id: l.id, title: 'Actions' }) + '</div>' +
        '<div class="lead-card-meta">' +
          (l.value ? '<span class="lead-value">' + u.fmtMoney(l.value, { decimals: 0 }) + '</span>' : '') +
          (l.source ? '<span class="lead-source">' + icon('tag', 12) + u.esc(l.source) + '</span>' : '') +
          (fu.label ? ui.badge(fu.label, fu.kind) : '') +
        '</div>' +
        (l.assignedTo ? '<div class="lead-card-owner muted">' + icon('user', 12) + u.esc(staffName(l.assignedTo)) + '</div>' : '') +
        '</article>';
    }

    function renderBoard(rows) {
      var byStage = u.groupBy(rows, 'status');
      var stages = state.showClosed ? STAGES : STAGES.filter(function (s) { return s.value !== 'won' && s.value !== 'lost'; });
      view.className = '';
      view.innerHTML = '<div class="kanban" style="--cols:' + stages.length + '">' + stages.map(function (s) {
        var items = u.sortBy(byStage[s.value] || [], function (l) {
          var fu = followUpState(l);
          return (fu.key === 'overdue' ? '0' : fu.key === 'today' ? '1' : '2') + (l.followUp || '9999');
        });
        return '<section class="kanban-col" data-stage="' + s.value + '" style="--stage:' + s.color + '">' +
          '<header class="kanban-head"><span class="kanban-dot"></span><strong>' + s.label + '</strong>' +
          '<span class="kanban-count">' + items.length + '</span>' +
          '<span class="kanban-sum">' + u.fmtMoney(u.sumBy(items, 'value'), { decimals: 0 }) + '</span>' +
          (s.value === 'new' ? ui.iconButton('plus', { action: 'add-in', id: s.value, title: 'Add lead' }) : '') + '</header>' +
          '<div class="kanban-body">' + (items.length ? items.map(leadCard).join('') : '<div class="kanban-empty">Drop leads here</div>') + '</div></section>';
      }).join('') + '</div>';
    }

    var listTable = null;
    function renderList(rows) {
      view.innerHTML = '';
      view.className = 'card';
      var host = u.createEl('div', { class: 'card-body' });
      view.appendChild(host);
      listTable = ui.table({
        el: host,
        rows: rows,
        pageSize: 15,
        initialSort: { key: 'followUp', dir: 'asc' },
        onRowClick: function (r) { openLeadDetail(r.id, refresh); },
        rowClass: function (r) { var k = followUpState(r).key; return k === 'overdue' ? 'row-danger' : k === 'today' ? 'row-warning' : ''; },
        columns: [
          { key: 'name', label: 'Lead', render: function (r) { return ui.personCell(r, r.email || r.phone); }, sortValue: function (r) { return u.fullName(r); } },
          { key: 'status', label: 'Stage', render: function (r) { return ui.statusBadge(r.status); }, sortValue: function (r) { return STAGE_INDEX[r.status]; } },
          { key: 'source', label: 'Source' },
          { key: 'interest', label: 'Interest' },
          { key: 'value', label: 'Value', align: 'right', render: function (r) { return u.fmtMoney(r.value, { decimals: 0 }); } },
          { key: 'followUp', label: 'Follow-up', render: function (r) { var f = followUpState(r); return f.label ? ui.badge(f.label, f.kind) : '<span class="muted">—</span>'; },
            sortValue: function (r) { return isOpen(r) ? (r.followUp || '9998') : '9999'; } },
          { key: 'assignedTo', label: 'Owner', render: function (r) { return u.esc(staffName(r.assignedTo) || '—'); } },
          { key: 'createdAt', label: 'Created', render: function (r) { return u.fmtDate(r.createdAt, 'short'); } },
          { key: '', label: '', sortable: false, align: 'right', render: function (r) { return ui.iconButton('more', { action: 'lead-more', id: r.id, title: 'Actions' }); } }
        ]
      });
    }

    function renderView() {
      var rows = filtered();
      if (state.view === 'list') renderList(rows);
      else renderBoard(rows);
    }

    function renderCharts() {
      var all = store.all('leads');
      // Funnel: how many leads reached at least each stage (lost leads count up to their furthest stage via history).
      var reached = { new: 0, contacted: 0, trial: 0, won: 0 };
      all.forEach(function (l) {
        var furthest = STAGE_INDEX[l.status];
        if (l.status === 'lost') {
          furthest = 0;
          (l.history || []).forEach(function (h) {
            var i = STAGE_INDEX[h.from];
            if (h.from && h.from !== 'lost' && i > furthest) furthest = i;
            var j = STAGE_INDEX[h.status];
            if (h.status && h.status !== 'lost' && j > furthest) furthest = j;
          });
        }
        ['new', 'contacted', 'trial', 'won'].forEach(function (k) { if (furthest >= STAGE_INDEX[k]) reached[k]++; });
      });
      var top = reached.new || 1;
      el.querySelector('#leadFunnel').innerHTML = '<div class="funnel">' + ['new', 'contacted', 'trial', 'won'].map(function (k, i, arr) {
        var s = stage(k);
        var pct = reached[k] / top * 100;
        var step = i ? (reached[arr[i - 1]] ? reached[k] / reached[arr[i - 1]] * 100 : 0) : 100;
        return '<div class="funnel-row"><span class="funnel-label">' + s.label + '</span>' +
          '<div class="funnel-track"><div class="funnel-bar" style="width:' + Math.max(2, pct) + '%;background:' + s.color + '">' + reached[k] + '</div></div>' +
          '<span class="funnel-pct">' + (i ? u.fmtPercent(step, 0) : '') + '</span></div>';
      }).join('') + '<p class="muted funnel-note">Percentages show conversion from the previous stage.</p></div>';

      var bySource = u.groupBy(all, function (l) { return l.source || 'Unknown'; });
      var srcNames = Object.keys(bySource).sort(function (a, b) { return bySource[b].length - bySource[a].length; });
      GM.charts.bar(el.querySelector('#leadSources'), {
        height: 220,
        labels: srcNames,
        stacked: true,
        legend: true,
        series: [
          { name: 'Won', color: '#059669', values: srcNames.map(function (s) { return bySource[s].filter(function (l) { return l.status === 'won'; }).length; }) },
          { name: 'Open', color: '#4f46e5', values: srcNames.map(function (s) { return bySource[s].filter(isOpen).length; }) },
          { name: 'Lost', color: '#94a3b8', values: srcNames.map(function (s) { return bySource[s].filter(function (l) { return l.status === 'lost'; }).length; }) }
        ]
      });
    }

    function refresh() {
      renderStats();
      renderView();
      renderCharts();
    }

    function leadMenu(anchor, lead) {
      var items = [
        { label: 'Open', icon: 'eye', onClick: function () { openLeadDetail(lead.id, refresh); } },
        { label: 'Edit', icon: 'edit', onClick: function () { openLeadForm(lead, refresh); } }
      ];
      if (isOpen(lead)) {
        items.push({ label: 'Convert to member', icon: 'userPlus', onClick: function () { convertLead(lead, refresh); } });
        items.push({ label: 'Follow up tomorrow', icon: 'calendar', onClick: function () {
          store.update('leads', lead.id, { followUp: u.isoDate(u.addDays(new Date(), 1)) });
          refresh();
        } });
        items.push({ label: 'Create follow-up task', icon: 'clipboard', onClick: function () {
          store.insert('tasks', {
            title: 'Follow up with ' + u.fullName(lead) + (lead.phone ? ' (' + lead.phone + ')' : ''),
            dueDate: lead.followUp || u.todayISO(), done: false, priority: 'medium', assignedTo: lead.assignedTo || '',
            link: '/leads'
          });
          ui.toast('Task created', 'success');
        } });
      }
      items.push({ divider: true });
      STAGES.forEach(function (s) {
        if (s.value === lead.status || s.value === 'won') return;
        items.push({ label: 'Move to ' + s.label, icon: s.icon, onClick: function () {
          if (s.value === 'lost') askLostReason(lead, refresh);
          else { moveLead(lead, s.value); refresh(); }
        } });
      });
      items.push({ divider: true });
      items.push({ label: 'Delete', icon: 'trash', danger: true, onClick: function () {
        ui.confirm('Delete lead ' + u.fullName(lead) + '?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
          if (ok) { store.remove('leads', lead.id); refresh(); }
        });
      } });
      ui.dropdown(anchor, items);
    }

    function exportCSV() {
      var rows = filtered();
      u.download('leads-' + u.todayISO() + '.csv', u.toCSV(rows, [
        { key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' },
        { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'status', label: 'Stage' },
        { key: 'source', label: 'Source' }, { key: 'interest', label: 'Interest' }, { key: 'value', label: 'Value' },
        { key: 'followUp', label: 'Follow-up' }, { label: 'Owner', value: function (r) { return staffName(r.assignedTo); } },
        { key: 'notes', label: 'Notes' }, { label: 'Created', value: function (r) { return (r.createdAt || '').slice(0, 10); } }
      ]), 'text/csv');
      ui.toast('Exported ' + rows.length + ' leads', 'success');
    }

    function importCSV() {
      var input = u.createEl('input', { type: 'file', accept: '.csv,text/csv' });
      input.addEventListener('change', function () {
        var file = input.files[0];
        if (!file) return;
        u.readFileAsText(file).then(function (text) {
          var rows = u.parseCSV(text);
          var pick = function (r, names) {
            for (var i = 0; i < names.length; i++) {
              var keys = Object.keys(r);
              for (var j = 0; j < keys.length; j++) if (keys[j].toLowerCase().replace(/[^a-z]/g, '') === names[i]) return r[keys[j]];
            }
            return '';
          };
          var leads = rows.map(function (r) {
            var status = (pick(r, ['stage', 'status']) || 'new').toLowerCase();
            return {
              firstName: pick(r, ['firstname', 'first', 'name']), lastName: pick(r, ['lastname', 'last', 'surname']),
              email: pick(r, ['email']), phone: pick(r, ['phone', 'mobile']),
              status: STAGE_INDEX[status] !== undefined ? status : 'new',
              source: pick(r, ['source']) || 'Import', interest: pick(r, ['interest']),
              value: u.toNumber(pick(r, ['value']), 0), followUp: pick(r, ['followup', 'followupdate']),
              notes: pick(r, ['notes']), stageChangedAt: u.nowISO(),
              history: [{ at: u.nowISO(), status: 'new', note: 'Imported from CSV' }]
            };
          }).filter(function (l) { return l.firstName && (l.email || l.phone); });
          if (!leads.length) { ui.toast('No valid rows found (need first name and email or phone)', 'warning'); return; }
          ui.confirm('Import ' + leads.length + ' leads from ' + file.name + '?', { okLabel: 'Import' }).then(function (ok) {
            if (!ok) return;
            store.insertMany('leads', leads);
            ui.toast('Imported ' + leads.length + ' leads', 'success');
            refresh();
          });
        });
      });
      input.click();
    }

    /* ---- drag & drop ---- */
    view.addEventListener('dragstart', function (ev) {
      var card = ev.target.closest('.lead-card');
      if (!card) return;
      dragId = card.getAttribute('data-lead');
      card.classList.add('dragging');
      try { ev.dataTransfer.setData('text/plain', dragId); ev.dataTransfer.effectAllowed = 'move'; } catch (e) { /* ignore */ }
    });
    view.addEventListener('dragend', function (ev) {
      var card = ev.target.closest('.lead-card');
      if (card) card.classList.remove('dragging');
      u.$$('.kanban-col.drop-target', view).forEach(function (c) { c.classList.remove('drop-target'); });
      dragId = null;
    });
    view.addEventListener('dragover', function (ev) {
      var col = ev.target.closest('.kanban-col');
      if (!col || !dragId) return;
      ev.preventDefault();
      u.$$('.kanban-col.drop-target', view).forEach(function (c) { if (c !== col) c.classList.remove('drop-target'); });
      col.classList.add('drop-target');
    });
    view.addEventListener('dragleave', function (ev) {
      var col = ev.target.closest('.kanban-col');
      if (col && !col.contains(ev.relatedTarget)) col.classList.remove('drop-target');
    });
    view.addEventListener('drop', function (ev) {
      var col = ev.target.closest('.kanban-col');
      if (!col) return;
      ev.preventDefault();
      col.classList.remove('drop-target');
      var id = dragId;
      try { id = ev.dataTransfer.getData('text/plain') || id; } catch (e) { /* ignore */ }
      var lead = store.get('leads', id);
      var to = col.getAttribute('data-stage');
      if (!lead || lead.status === to) return;
      if (to === 'won') convertLead(lead, refresh);
      else if (to === 'lost') askLostReason(lead, refresh);
      else { moveLead(lead, to); ui.toast(u.fullName(lead) + ' → ' + stage(to).label, 'success'); refresh(); }
    });

    /* ---- clicks & filters ---- */
    el.addEventListener('click', function (ev) {
      var a = ev.target.closest('[data-action]');
      if (a) {
        var act = a.getAttribute('data-action');
        var id = a.getAttribute('data-id');
        ev.stopPropagation();
        if (act === 'add') openLeadForm(null, refresh);
        else if (act === 'add-in') openLeadForm(null, refresh, { status: id });
        else if (act === 'export') exportCSV();
        else if (act === 'import') importCSV();
        else if (act === 'lead-more') { var l = store.get('leads', id); if (l) leadMenu(a, l); }
        return;
      }
      var card = ev.target.closest('.lead-card');
      if (card) openLeadDetail(card.getAttribute('data-lead'), refresh);
    });

    el.addEventListener('change', function (ev) {
      var f = ev.target.getAttribute('data-filter');
      if (!f || f === 'search') return;
      if (f === 'closed') state.showClosed = ev.target.checked;
      else state[f] = ev.target.value;
      GM.router.setQuery({ source: state.source, assigned: state.assigned, closed: state.showClosed ? '' : '0' });
      renderView();
    });
    el.addEventListener('input', u.debounce(function (ev) {
      if (ev.target.getAttribute('data-filter') !== 'search') return;
      state.search = ev.target.value.trim();
      GM.router.setQuery({ q: state.search });
      renderView();
    }, 150));

    renderFilters();
    refresh();
    return GM.charts.autoResize(el.querySelector('#leadSources'), renderCharts);
  });

  GM.leads = { STAGES: STAGES, openLeadForm: openLeadForm, convertLead: convertLead, followUpState: followUpState };
})(window.GM);
