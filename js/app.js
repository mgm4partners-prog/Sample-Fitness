/* ==========================================================================
   GymFlow - app.js
   Application shell: sidebar, top bar, global search, notifications, theme.
   Loaded last, after every module has registered its routes and nav items.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  /* ------------------------------------------------------------ theme */
  function applyTheme() {
    var s = store.getSettings();
    var theme = s.theme || 'system';
    var root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    root.setAttribute('data-density', s.density || 'comfortable');
  }

  function currentThemeIsDark() {
    var t = store.getSettings().theme;
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function toggleTheme() {
    store.setSettings({ theme: currentThemeIsDark() ? 'light' : 'dark' });
    applyTheme();
    renderTopbar();
  }

  /* ---------------------------------------------------------- sidebar */
  function renderSidebar() {
    var s = store.getSettings();
    var sidebar = document.getElementById('sidebar');
    var items = GM.nav.items();
    var bySection = u.groupBy(items, 'section');
    var current = GM.router.current().path;
    var html = '<div class="brand"><div class="brand-mark">' + icon('dumbbell', 22) + '</div>' +
      '<div class="brand-text"><strong>' + u.esc(s.gymName) + '</strong><small>' + u.esc(s.tagline || 'Gym management') + '</small></div></div>' +
      '<nav class="nav" aria-label="Main">';
    GM.nav.sections().concat(Object.keys(bySection).filter(function (k) { return GM.nav.sections().indexOf(k) === -1; }))
      .forEach(function (sec) {
        if (!bySection[sec]) return;
        html += '<div class="nav-section"><div class="nav-section-title">' + u.esc(sec) + '</div>';
        bySection[sec].forEach(function (it) {
          var active = current === it.path || current.indexOf(it.path + '/') === 0;
          var badge = typeof it.badge === 'function' ? it.badge() : it.badge;
          html += '<a class="nav-link' + (active ? ' active' : '') + '" href="#' + it.path + '" title="' + u.esc(it.label) + '">' +
            icon(it.icon, 18) + '<span class="nav-label">' + u.esc(it.label) + '</span>' +
            (badge ? '<span class="nav-badge">' + u.esc(badge) + '</span>' : '') + '</a>';
        });
        html += '</div>';
      });
    html += '</nav><div class="sidebar-footer"><button class="nav-link collapse-btn" data-action="collapse">' +
      icon(s.sidebarCollapsed ? 'chevronRight' : 'chevronLeft', 18) + '<span class="nav-label">Collapse</span></button></div>';
    sidebar.innerHTML = html;
    document.body.classList.toggle('sidebar-collapsed', !!s.sidebarCollapsed);
  }

  /* ----------------------------------------------------------- topbar */
  function unreadCount() { return store.count('notifications', function (n) { return !n.read; }); }

  function renderTopbar() {
    var bar = document.getElementById('topbar');
    var unread = unreadCount();
    bar.innerHTML =
      '<button class="icon-btn mobile-menu" data-action="menu" aria-label="Open menu">' + icon('menu') + '</button>' +
      '<div class="global-search">' + icon('search', 16) +
      '<input id="globalSearch" type="search" class="input" placeholder="Search members, classes, invoices…  ( / )" autocomplete="off">' +
      '<div class="search-results" id="searchResults" hidden></div></div>' +
      '<div class="topbar-actions">' +
      '<a class="btn btn-primary btn-sm hide-sm" href="#/checkin">' + icon('login', 16) + '<span>Check-in</span></a>' +
      '<button class="icon-btn" data-action="theme" title="Toggle theme" aria-label="Toggle theme">' + icon(currentThemeIsDark() ? 'sun' : 'moon') + '</button>' +
      '<button class="icon-btn notif-btn" data-action="notifications" title="Notifications" aria-label="Notifications">' + icon('bell') +
      (unread ? '<span class="dot-badge">' + (unread > 9 ? '9+' : unread) + '</span>' : '') + '</button>' +
      '<div class="topbar-user"><span class="avatar avatar-me">AD</span><div class="hide-sm"><strong>Admin</strong><small>Front office</small></div></div>' +
      '</div>';
    bindSearch();
  }

  /* ------------------------------------------------------- global search */
  var SEARCH_SOURCES = [
    { col: 'members', label: 'Members', icon: 'user', keys: ['firstName', 'lastName', 'email', 'phone', 'barcode'], title: function (r) { return u.fullName(r); }, sub: function (r) { return r.email; }, href: function (r) { return '#/members/' + r.id; } },
    { col: 'trainers', label: 'Trainers', icon: 'award', keys: ['firstName', 'lastName', 'email'], title: function (r) { return u.fullName(r); }, sub: function (r) { return (r.specialties || []).join(', '); }, href: function (r) { return '#/trainers/' + r.id; } },
    { col: 'classes', label: 'Classes', icon: 'calendar', keys: ['name', 'category', 'room'], title: function (r) { return r.name; }, sub: function (r) { return u.DAY_NAMES[r.dayOfWeek] + ' ' + u.fmtTime(r.startTime); }, href: function (r) { return '#/classes/' + r.id; } },
    { col: 'invoices', label: 'Invoices', icon: 'file', keys: ['number'], title: function (r) { return r.number; }, sub: function (r) { return store.memberName(r.memberId); }, href: function (r) { return '#/invoices/' + r.id; } },
    { col: 'leads', label: 'Leads', icon: 'target', keys: ['firstName', 'lastName', 'email', 'phone'], title: function (r) { return u.fullName(r); }, sub: function (r) { return r.status; }, href: function () { return '#/leads'; } },
    { col: 'equipment', label: 'Equipment', icon: 'tool', keys: ['name', 'serial', 'location'], title: function (r) { return r.name; }, sub: function (r) { return r.location; }, href: function () { return '#/equipment'; } },
    { col: 'products', label: 'Products', icon: 'box', keys: ['name', 'sku'], title: function (r) { return r.name; }, sub: function (r) { return r.sku; }, href: function () { return '#/inventory'; } }
  ];

  function bindSearch() {
    var input = document.getElementById('globalSearch');
    var results = document.getElementById('searchResults');
    var activeIdx = -1;
    function run() {
      var term = input.value.trim();
      if (term.length < 2) { results.hidden = true; return; }
      var html = '', total = 0;
      SEARCH_SOURCES.forEach(function (src) {
        var hits = store.list(src.col, function (r) { return u.matchesSearch(r, term, src.keys.concat([src.title])); }).slice(0, 5);
        if (!hits.length) return;
        total += hits.length;
        html += '<div class="sr-group"><div class="sr-title">' + src.label + '</div>' + hits.map(function (h) {
          return '<a class="sr-item" href="' + src.href(h) + '">' + icon(src.icon, 16) + '<span><b>' + u.esc(src.title(h)) + '</b><small>' + u.esc(src.sub(h) || '') + '</small></span></a>';
        }).join('') + '</div>';
      });
      results.innerHTML = total ? html : '<div class="sr-empty">No matches for “' + u.esc(term) + '”</div>';
      results.hidden = false;
      activeIdx = -1;
    }
    input.addEventListener('input', u.debounce(run, 120));
    input.addEventListener('focus', run);
    input.addEventListener('keydown', function (e) {
      var items = u.$$('.sr-item', results);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!items.length) return;
        activeIdx = (activeIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach(function (it, i) { it.classList.toggle('active', i === activeIdx); });
      } else if (e.key === 'Enter' && items.length) {
        e.preventDefault();
        location.hash = (items[activeIdx < 0 ? 0 : activeIdx]).getAttribute('href');
        closeSearch();
      } else if (e.key === 'Escape') closeSearch();
    });
    results.addEventListener('click', function (e) { if (e.target.closest('.sr-item')) closeSearch(); });
    function closeSearch() { results.hidden = true; input.value = ''; input.blur(); }
  }

  document.addEventListener('click', function (e) {
    var r = document.getElementById('searchResults');
    if (r && !e.target.closest('.global-search')) r.hidden = true;
  });

  /* ----------------------------------------------------- notifications */
  function openNotifications(anchor) {
    var panel = document.getElementById('notifPanel');
    if (panel) { panel.remove(); return; }
    var list = u.sortBy(store.all('notifications'), 'createdAt', 'desc').slice(0, 20);
    panel = u.createEl('div', { id: 'notifPanel', class: 'notif-panel' });
    panel.innerHTML = '<div class="notif-head"><strong>Notifications</strong><div>' +
      '<button class="btn btn-ghost btn-sm" data-n="read">Mark all read</button>' +
      '<a class="btn btn-ghost btn-sm" href="#/notifications">View all</a></div></div>' +
      '<div class="notif-list">' + (list.length ? list.map(function (n) {
        return '<a class="notif-item' + (n.read ? '' : ' unread') + '" href="' + (n.link ? '#' + n.link : '#/notifications') + '" data-id="' + n.id + '">' +
          '<span class="notif-dot notif-' + n.type + '"></span><span><b>' + u.esc(n.title) + '</b><small>' + u.esc(n.message) + '</small>' +
          '<em>' + u.relativeTime(n.createdAt) + '</em></span></a>';
      }).join('') : '<p class="muted pad">You are all caught up.</p>') + '</div>';
    document.body.appendChild(panel);
    var r = anchor.getBoundingClientRect();
    panel.style.top = (r.bottom + 8) + 'px';
    panel.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
    panel.addEventListener('click', function (e) {
      if (e.target.closest('[data-n="read"]')) {
        store.all('notifications').forEach(function (n) { if (!n.read) store.update('notifications', n.id, { read: true }, { silent: true }); });
        panel.remove(); renderTopbar(); return;
      }
      var item = e.target.closest('.notif-item');
      if (item) { store.update('notifications', item.getAttribute('data-id'), { read: true }, { silent: true }); panel.remove(); renderTopbar(); }
      if (e.target.closest('a[href="#/notifications"]')) panel.remove();
    });
    setTimeout(function () {
      document.addEventListener('click', function close(e) {
        if (!panel.contains(e.target) && !e.target.closest('.notif-btn')) { panel.remove(); document.removeEventListener('click', close); }
      });
    }, 0);
  }

  /* ----------------------------------------------- automatic alerts */
  function runAutomations() {
    var s = store.getSettings();
    var today = u.todayISO();
    var lastRun = sessionStorageGet('gymflow.automations');
    if (lastRun === today) return;
    sessionStorageSet('gymflow.automations', today);

    // Expire memberships past their end date.
    store.all('members').forEach(function (m) {
      if (m.status === 'active' && m.membershipEnd && u.diffDays(m.membershipEnd, today) < 0) {
        store.update('members', m.id, { status: 'expired' }, { silent: true });
      }
    });
    // Mark overdue invoices.
    store.all('invoices').forEach(function (inv) {
      if (inv.status === 'sent' && inv.dueDate && u.diffDays(inv.dueDate, today) < 0) {
        store.update('invoices', inv.id, { status: 'overdue' }, { silent: true });
      }
    });
    var existing = store.all('notifications').filter(function (n) { return n.createdAt && n.createdAt.slice(0, 10) === today; })
      .map(function (n) { return n.title; });
    function once(title, msg, type, link) { if (existing.indexOf(title) === -1) store.notify(title, msg, type, link); }

    var expiring = store.list('members', function (m) {
      if (m.status !== 'active' || !m.membershipEnd) return false;
      var d = u.diffDays(m.membershipEnd, today);
      return d >= 0 && d <= (s.expiryReminderDays || 14);
    });
    if (expiring.length) once('Memberships expiring soon', expiring.length + ' memberships expire in the next ' + s.expiryReminderDays + ' days.', 'warning', '/members?filter=expiring');

    if (s.lowStockAlerts) {
      var low = store.list('products', function (p) { return p.active !== false && p.stock <= p.reorderLevel; });
      if (low.length) once('Low stock', low.length + ' products are at or below their reorder level.', 'warning', '/inventory?filter=low');
    }
    var due = store.list('equipment', function (e) { return e.status !== 'retired' && e.nextService && u.diffDays(e.nextService, today) <= 7; });
    if (due.length) once('Equipment service due', due.length + ' machines need service within 7 days.', 'info', '/equipment?filter=due');

    var overdue = store.list('invoices', function (i) { return i.status === 'overdue'; });
    if (overdue.length) once('Overdue invoices', overdue.length + ' invoices are overdue.', 'danger', '/invoices?status=overdue');
  }

  function sessionStorageGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sessionStorageSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  /* ------------------------------------------------------------- boot */
  function bindShell() {
    document.getElementById('sidebar').addEventListener('click', function (e) {
      if (e.target.closest('[data-action="collapse"]')) {
        store.setSettings({ sidebarCollapsed: !store.getSettings().sidebarCollapsed });
        renderSidebar();
      }
      if (e.target.closest('.nav-link[href]')) document.body.classList.remove('sidebar-open');
    });
    document.getElementById('topbar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'theme') toggleTheme();
      if (a === 'menu') document.body.classList.toggle('sidebar-open');
      if (a === 'notifications') openNotifications(b);
    });
    document.getElementById('scrim').addEventListener('click', function () { document.body.classList.remove('sidebar-open'); });

    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
      if (e.key === '/' && !typing) { e.preventDefault(); var g = document.getElementById('globalSearch'); if (g) g.focus(); }
      if (!typing && e.altKey) {
        var map = { d: '/dashboard', m: '/members', c: '/checkin', s: '/schedule', i: '/invoices', p: '/pos', r: '/reports' };
        if (map[e.key]) { e.preventDefault(); GM.router.navigate(map[e.key]); }
      }
    });

    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var onChange = function () { if (store.getSettings().theme === 'system') renderTopbar(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    }

    store.subscribe(function (evt) {
      if (evt.collection === 'notifications' || evt.type === 'reset') renderTopbar();
      if (evt.type === 'settings' || evt.type === 'reset') { applyTheme(); renderSidebar(); }
    });

    GM.router.afterEach(function (cur) {
      renderSidebar();
      var item = GM.nav.items().filter(function (it) { return cur.path === it.path || cur.path.indexOf(it.path + '/') === 0; })[0];
      document.title = (item ? item.label + ' · ' : '') + store.getSettings().gymName;
    });
  }

  function boot() {
    applyTheme();
    if (GM.seed && !store.isSeeded()) {
      try { GM.seed.run(); } catch (e) { console.error('Seeding failed', e); }
    }
    runAutomations();
    renderSidebar();
    renderTopbar();
    bindShell();
    GM.router.start();
  }

  GM.app = { boot: boot, renderSidebar: renderSidebar, renderTopbar: renderTopbar, applyTheme: applyTheme };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.GM);
