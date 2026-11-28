/* ==========================================================================
   GymFlow - modules/notifications.js
   Notification center and activity log.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var TYPES = [
    { value: 'info', label: 'Info', icon: 'info', color: '#2563eb' },
    { value: 'success', label: 'Success', icon: 'checkCircle', color: '#059669' },
    { value: 'warning', label: 'Warning', icon: 'alert', color: '#d97706' },
    { value: 'danger', label: 'Critical', icon: 'alert', color: '#dc2626' }
  ];
  var TYPE = u.indexBy(TYPES, 'value');

  var ENTITY_ROUTES = {
    members: function (id) { return store.get('members', id) ? '/members/' + id : null; },
    trainers: function (id) { return store.get('trainers', id) ? '/trainers/' + id : null; },
    classes: function (id) { return store.get('classes', id) ? '/classes/' + id : null; },
    invoices: function (id) { return store.get('invoices', id) ? '/invoices/' + id : null; },
    plans: function () { return '/plans'; },
    bookings: function () { return '/schedule'; },
    checkins: function () { return '/attendance'; },
    payments: function () { return '/payments'; },
    products: function () { return '/inventory'; },
    sales: function () { return '/pos'; },
    equipment: function () { return '/equipment'; },
    maintenance: function () { return '/equipment'; },
    staff: function () { return '/staff'; },
    shifts: function () { return '/staff'; },
    leads: function () { return '/leads'; },
    ptSessions: function () { return '/pt'; },
    tasks: function () { return '/tasks'; }
  };
  var ENTITY_ICONS = {
    members: 'user', trainers: 'award', classes: 'activity', bookings: 'calendar', checkins: 'login', invoices: 'file',
    payments: 'card', products: 'box', sales: 'cart', equipment: 'tool', maintenance: 'tool', staff: 'briefcase',
    shifts: 'clock', leads: 'target', ptSessions: 'target', tasks: 'clipboard', plans: 'layers'
  };
  var ACTION_KIND = { created: 'success', updated: 'info', deleted: 'danger' };

  GM.nav.add({
    path: '/notifications', label: 'Notifications', icon: 'bell', section: 'System', order: 10,
    badge: function () { var n = store.count('notifications', function (x) { return !x.read; }); return n || ''; }
  });

  /* ----------------------------------------------------------- helpers */
  function dayLabel(iso) {
    var d = u.diffDays(new Date(), iso);
    if (d === 0) return 'Today';
    if (d === 1) return 'Yesterday';
    if (d < 7) return u.DAY_NAMES[u.toDate(iso).getDay()];
    return u.fmtDate(iso, 'long');
  }

  function groupByDay(rows) {
    var groups = [], cur = null;
    rows.forEach(function (r) {
      var key = u.isoDate(r.createdAt);
      if (!cur || cur.key !== key) { cur = { key: key, label: dayLabel(r.createdAt), items: [] }; groups.push(cur); }
      cur.items.push(r);
    });
    return groups;
  }

  function entityTitle(entity, id) {
    var rec = id ? store.get(entity, id) : null;
    if (!rec) return '';
    if (entity === 'members' || entity === 'trainers' || entity === 'staff' || entity === 'leads') return u.fullName(rec);
    if (entity === 'invoices') return rec.number;
    if (entity === 'bookings') {
      var c = store.get('classes', rec.classId);
      return (c ? c.name : 'Class') + ' · ' + store.memberName(rec.memberId);
    }
    if (entity === 'checkins' || entity === 'payments') return store.memberName(rec.memberId);
    if (entity === 'ptSessions') return store.trainerName(rec.trainerId) + ' · ' + store.memberName(rec.memberId);
    if (entity === 'shifts') { var s = store.get('staff', rec.staffId); return (s ? u.fullName(s) : 'Shift') + ' ' + u.fmtDate(rec.date, 'short'); }
    if (entity === 'maintenance') { var e = store.get('equipment', rec.equipmentId); return e ? e.name : 'Maintenance'; }
    if (entity === 'sales') return u.fmtMoney(rec.total);
    return rec.name || rec.title || rec.number || '';
  }

  /* -------------------------------------------------------------- page */
  GM.router.register('/notifications', function (ctx) {
    var el = ctx.el;
    var tab = ctx.query.tab === 'activity' ? 'activity' : 'inbox';
    var nState = { type: ctx.query.type || '', read: ctx.query.read || '', search: '' };
    var aState = { entity: '', action: '', range: '30', search: '', limit: 100 };

    el.innerHTML = ui.pageHeader({
      title: 'Notifications',
      subtitle: 'Alerts from automations and a log of every change in the system'
    }) + '<div id="notifTabs"></div>';

    /* ---------- inbox ---------- */
    function renderInbox(panel) {
      panel.innerHTML =
        '<div class="filter-bar">' +
          ui.segmented('read', [{ value: '', label: 'All' }, { value: 'unread', label: 'Unread' }, { value: 'read', label: 'Read' }], nState.read) +
          ui.filterSelect('type', 'All types', TYPES, nState.type) +
          '<div class="search-box">' + icon('search', 16) + '<input type="search" class="input input-sm" data-nsearch placeholder="Search notifications…" value="' + u.esc(nState.search) + '"></div>' +
          '<span class="spacer"></span>' +
          ui.button('Mark all read', { icon: 'check', action: 'n-readall', size: 'sm' }) +
          ui.button('Test alert', { icon: 'bell', action: 'n-test', size: 'sm', kind: 'ghost' }) +
          ui.button('Clear all', { icon: 'trash', action: 'n-clear', size: 'sm', kind: 'ghost' }) +
        '</div>' +
        '<div class="notif-summary" id="nSummary"></div>' +
        '<div id="nList"></div>';

      ui.bindSegmented(panel, 'read', function (v) { nState.read = v; renderNotifList(panel); });
      panel.querySelector('[data-filter="type"]').addEventListener('change', function (ev) { nState.type = ev.target.value; renderNotifList(panel); });
      panel.querySelector('[data-nsearch]').addEventListener('input', u.debounce(function (ev) { nState.search = ev.target.value.trim(); renderNotifList(panel); }, 150));
      panel.addEventListener('click', function (ev) { onInboxClick(ev, panel); });
      renderNotifList(panel);
    }

    function filteredNotifs() {
      return u.sortBy(store.list('notifications', function (n) {
        if (nState.type && n.type !== nState.type) return false;
        if (nState.read === 'unread' && n.read) return false;
        if (nState.read === 'read' && !n.read) return false;
        if (nState.search && !u.matchesSearch(n, nState.search, ['title', 'message'])) return false;
        return true;
      }), 'createdAt', 'desc');
    }

    function renderNotifList(panel) {
      var all = store.all('notifications');
      var counts = u.countBy(all, 'type');
      var unread = all.filter(function (n) { return !n.read; }).length;
      panel.querySelector('#nSummary').innerHTML =
        '<span class="notif-chip">' + icon('inbox', 14) + all.length + ' total</span>' +
        '<span class="notif-chip">' + icon('bell', 14) + unread + ' unread</span>' +
        TYPES.map(function (t) {
          return counts[t.value] ? '<button type="button" class="notif-chip" data-ntype="' + t.value + '" style="color:' + t.color + '">' + icon(t.icon, 14) + counts[t.value] + ' ' + t.label.toLowerCase() + '</button>' : '';
        }).join('');

      var rows = filteredNotifs();
      var host = panel.querySelector('#nList');
      if (!rows.length) {
        host.innerHTML = ui.emptyState({ icon: 'bell', title: 'No notifications', message: 'Alerts about expiring memberships, low stock, overdue invoices and equipment service appear here.' });
        return;
      }
      host.innerHTML = groupByDay(rows).map(function (g) {
        return '<section class="day-group"><h4 class="day-label">' + u.esc(g.label) + '<span class="muted">' + g.items.length + '</span></h4>' +
          '<ul class="notif-center-list">' + g.items.map(function (n) {
            var t = TYPE[n.type] || TYPE.info;
            return '<li class="notif-row' + (n.read ? '' : ' unread') + '" data-nid="' + n.id + '">' +
              '<span class="notif-row-icon" style="color:' + t.color + ';background:' + u.hexToRgba(t.color, 0.12) + '">' + icon(t.icon, 16) + '</span>' +
              '<div class="notif-row-body"><div class="notif-row-title">' + u.esc(n.title) + (n.read ? '' : '<span class="unread-dot" aria-label="unread"></span>') + '</div>' +
              (n.message ? '<p>' + u.esc(n.message) + '</p>' : '') +
              '<small class="muted" title="' + u.esc(u.fmtDateTime(n.createdAt)) + '">' + u.relativeTime(n.createdAt) + '</small></div>' +
              '<div class="row-actions">' +
                (n.link ? '<a class="btn btn-ghost btn-sm" href="#' + u.esc(n.link) + '" data-open="' + n.id + '">Open ' + icon('arrowRight', 14) + '</a>' : '') +
                ui.iconButton(n.read ? 'mail' : 'check', { action: 'n-toggle', id: n.id, title: n.read ? 'Mark unread' : 'Mark read' }) +
                ui.iconButton('trash', { action: 'n-del', id: n.id, title: 'Delete', danger: true }) +
              '</div></li>';
          }).join('') + '</ul></section>';
      }).join('');
    }

    function onInboxClick(ev, panel) {
      var chip = ev.target.closest('[data-ntype]');
      if (chip) {
        nState.type = chip.getAttribute('data-ntype');
        panel.querySelector('[data-filter="type"]').value = nState.type;
        renderNotifList(panel);
        return;
      }
      var open = ev.target.closest('[data-open]');
      if (open) { store.update('notifications', open.getAttribute('data-open'), { read: true }); return; }
      var a = ev.target.closest('[data-action]');
      if (!a) return;
      var act = a.getAttribute('data-action');
      var id = a.getAttribute('data-id');
      if (act === 'n-toggle') {
        var n = store.get('notifications', id);
        if (n) store.update('notifications', id, { read: !n.read });
        renderNotifList(panel);
      } else if (act === 'n-del') {
        store.remove('notifications', id);
        renderNotifList(panel);
      } else if (act === 'n-readall') {
        var changed = 0;
        store.all('notifications').forEach(function (x) { if (!x.read) { store.update('notifications', x.id, { read: true }, { silent: true }); changed++; } });
        if (GM.app && GM.app.renderTopbar) GM.app.renderTopbar();
        ui.toast(changed ? u.pluralize(changed, 'notification') + ' marked read' : 'Already up to date', 'success');
        renderNotifList(panel);
      } else if (act === 'n-clear') {
        var total = store.count('notifications');
        if (!total) return;
        ui.confirm('Delete all ' + total + ' notifications? This cannot be undone.', { danger: true, okLabel: 'Clear all' }).then(function (ok) {
          if (!ok) return;
          store.removeWhere('notifications', function () { return true; });
          renderNotifList(panel);
        });
      } else if (act === 'n-test') {
        store.notify('Test notification', 'This is how alerts look. Generated ' + u.fmtTime(new Date()) + '.', 'info', '/notifications');
        renderNotifList(panel);
      }
    }

    /* ---------- activity ---------- */
    function renderActivity(panel) {
      var entities = u.uniq(store.all('activity').map(function (a) { return a.entity; })).sort();
      panel.innerHTML =
        '<div class="filter-bar">' +
          ui.filterSelect('entity', 'All records', entities.map(function (e) { return { value: e, label: u.titleCase(e.replace(/([A-Z])/g, ' $1')) }; }), aState.entity) +
          ui.filterSelect('action', 'All actions', [{ value: 'created', label: 'Created' }, { value: 'updated', label: 'Updated' }, { value: 'deleted', label: 'Deleted' }], aState.action) +
          ui.segmented('range', [{ value: '1', label: '24h' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: 'all', label: 'All' }], aState.range) +
          '<div class="search-box">' + icon('search', 16) + '<input type="search" class="input input-sm" data-asearch placeholder="Search activity…"></div>' +
          '<span class="spacer"></span>' +
          ui.button('Export CSV', { icon: 'download', action: 'a-export', size: 'sm' }) +
        '</div>' +
        '<div class="grid-2 activity-top">' +
          ui.card('Changes per day', '<div id="aChart"></div>') +
          ui.card('By record type', '<div id="aDonut"></div>') +
        '</div>' +
        '<div id="aList"></div>';

      panel.querySelector('[data-filter="entity"]').addEventListener('change', function (ev) { aState.entity = ev.target.value; aState.limit = 100; renderActivityBody(panel); });
      panel.querySelector('[data-filter="action"]').addEventListener('change', function (ev) { aState.action = ev.target.value; aState.limit = 100; renderActivityBody(panel); });
      ui.bindSegmented(panel, 'range', function (v) { aState.range = v; aState.limit = 100; renderActivityBody(panel); });
      panel.querySelector('[data-asearch]').addEventListener('input', u.debounce(function (ev) { aState.search = ev.target.value.trim(); renderActivityBody(panel); }, 150));
      panel.addEventListener('click', function (ev) {
        var a = ev.target.closest('[data-action]');
        if (!a) return;
        if (a.getAttribute('data-action') === 'a-export') exportActivity();
        if (a.getAttribute('data-action') === 'a-more') { aState.limit += 100; renderActivityBody(panel); }
      });
      renderActivityBody(panel);
    }

    function filteredActivity() {
      var since = aState.range === 'all' ? null : u.addDays(new Date(), -Number(aState.range));
      return u.sortBy(store.list('activity', function (a) {
        if (aState.entity && a.entity !== aState.entity) return false;
        if (aState.action && a.action !== aState.action) return false;
        if (since && u.toDate(a.createdAt) < since) return false;
        if (aState.search && !u.matchesSearch(a, aState.search, ['label', 'action', 'details', function (x) { return entityTitle(x.entity, x.entityId); }])) return false;
        return true;
      }), 'createdAt', 'desc');
    }

    function renderActivityBody(panel) {
      var rows = filteredActivity();
      var days = aState.range === 'all' ? 30 : Math.max(1, Math.min(30, Number(aState.range)));
      if (days === 1) days = 7;
      var labels = [], created = [], updated = [], deleted = [];
      var byDay = u.groupBy(rows, function (r) { return u.isoDate(r.createdAt); });
      for (var i = days - 1; i >= 0; i--) {
        var d = u.isoDate(u.addDays(new Date(), -i));
        var list = byDay[d] || [];
        labels.push(u.fmtDate(d, 'short'));
        created.push(list.filter(function (x) { return x.action === 'created'; }).length);
        updated.push(list.filter(function (x) { return x.action === 'updated'; }).length);
        deleted.push(list.filter(function (x) { return x.action === 'deleted'; }).length);
      }
      GM.charts.bar(panel.querySelector('#aChart'), {
        labels: labels, height: 200, stacked: true, legend: true,
        series: [
          { name: 'Created', values: created, color: '#059669' },
          { name: 'Updated', values: updated, color: '#4f46e5' },
          { name: 'Deleted', values: deleted, color: '#dc2626' }
        ]
      });
      var byEntity = u.countBy(rows, 'entity');
      GM.charts.donut(panel.querySelector('#aDonut'), {
        height: 200, centerLabel: 'changes',
        items: Object.keys(byEntity).sort(function (a, b) { return byEntity[b] - byEntity[a]; }).slice(0, 8).map(function (k) {
          return { label: u.titleCase(k.replace(/([A-Z])/g, ' $1')), value: byEntity[k] };
        })
      });

      var host = panel.querySelector('#aList');
      if (!rows.length) {
        host.innerHTML = ui.emptyState({ icon: 'activity', title: 'No activity', message: 'Changes to members, invoices, classes and more are recorded here automatically.' });
        return;
      }
      var shown = rows.slice(0, aState.limit);
      host.innerHTML = groupByDay(shown).map(function (g) {
        return '<section class="day-group"><h4 class="day-label">' + u.esc(g.label) + '<span class="muted">' + g.items.length + '</span></h4>' +
          '<ul class="activity-list">' + g.items.map(function (a) {
            var routeFn = ENTITY_ROUTES[a.entity];
            var href = routeFn && a.action !== 'deleted' ? routeFn(a.entityId) : null;
            var title = a.action !== 'deleted' ? entityTitle(a.entity, a.entityId) : '';
            var kind = ACTION_KIND[a.action] || 'neutral';
            return '<li class="activity-row"><span class="activity-icon">' + icon(ENTITY_ICONS[a.entity] || 'activity', 15) + '</span>' +
              '<div class="activity-text">' + ui.badge(u.capitalize(a.action), kind) + ' <span>' + u.esc(a.label || a.entity) + '</span> ' +
              (title ? (href ? '<a href="#' + href + '">' + u.esc(title) + '</a>' : '<strong>' + u.esc(title) + '</strong>') : '') +
              (a.details ? '<span class="muted"> — ' + u.esc(a.details) + '</span>' : '') + '</div>' +
              '<time class="muted" title="' + u.esc(u.fmtDateTime(a.createdAt)) + '">' + u.fmtTime(new Date(a.createdAt)) + '</time></li>';
          }).join('') + '</ul></section>';
      }).join('') +
        (rows.length > shown.length ? '<div class="load-more">' + ui.button('Show more (' + (rows.length - shown.length) + ' remaining)', { action: 'a-more' }) + '</div>' : '');
    }

    function exportActivity() {
      var rows = filteredActivity();
      u.download('activity-' + u.todayISO() + '.csv', u.toCSV(rows, [
        { key: 'createdAt', label: 'Timestamp' }, { key: 'action', label: 'Action' }, { key: 'entity', label: 'Collection' },
        { key: 'entityId', label: 'Record ID' }, { label: 'Record', value: function (r) { return entityTitle(r.entity, r.entityId); } },
        { key: 'details', label: 'Details' }
      ]), 'text/csv');
      ui.toast('Exported ' + rows.length + ' entries', 'success');
    }

    /* ---------- tabs ---------- */
    var unread = store.count('notifications', function (n) { return !n.read; });
    ui.tabs(el.querySelector('#notifTabs'), [
      { id: 'inbox', label: 'Inbox', count: unread, render: renderInbox },
      { id: 'activity', label: 'Activity log', count: store.count('activity'), render: renderActivity }
    ], tab, function (id) { GM.router.setQuery({ tab: id === 'activity' ? 'activity' : '' }); });
  });
})(window.GM);
