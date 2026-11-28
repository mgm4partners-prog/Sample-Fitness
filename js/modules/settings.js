/* ==========================================================================
   GymFlow - modules/settings.js
   Settings: general info, editable lists, appearance, notification rules,
   data backup/restore/reset, keyboard shortcuts and about.

   URL: #/settings?tab=<general|lists|appearance|notifications|data|shortcuts|about>
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  GM.nav.add({ path: '/settings', label: 'Settings', icon: 'settings', section: 'System', order: 20 });

  var VERSION = '1.0.0';

  var CURRENCIES = [
    { value: '$', label: '$ — Dollar' }, { value: '€', label: '€ — Euro' }, { value: '£', label: '£ — Pound' },
    { value: '¥', label: '¥ — Yen / Yuan' }, { value: '₹', label: '₹ — Rupee' }, { value: '₩', label: '₩ — Won' },
    { value: 'R$', label: 'R$ — Real' }, { value: 'CHF ', label: 'CHF — Franc' }, { value: 'kr ', label: 'kr — Krona' }
  ];

  var LISTS = [
    { key: 'rooms', label: 'Rooms', help: 'Studios and spaces used when scheduling classes.', usage: function (v) { return store.count('classes', function (c) { return c.room === v; }); }, usageLabel: 'classes' },
    { key: 'classCategories', label: 'Class categories', help: 'Used to group and filter classes and reports.', usage: function (v) { return store.count('classes', function (c) { return c.category === v; }); }, usageLabel: 'classes' },
    { key: 'productCategories', label: 'Product categories', help: 'Point of sale tabs and inventory grouping.', usage: function (v) { return store.count('products', function (p) { return p.category === v; }); }, usageLabel: 'products' },
    { key: 'equipmentCategories', label: 'Equipment categories', help: 'Grouping for equipment and maintenance.', usage: function (v) { return store.count('equipment', function (e) { return e.category === v; }); }, usageLabel: 'items' },
    { key: 'leadSources', label: 'Lead sources', help: 'Where prospective members heard about you.', usage: function (v) { return store.count('leads', function (l) { return l.source === v; }); }, usageLabel: 'leads' },
    { key: 'staffRoles', label: 'Staff roles', help: 'Job roles available in the staff directory.', usage: function (v) { return store.count('staff', function (s) { return s.role === v; }); }, usageLabel: 'staff' }
  ];

  /* Rename a list value everywhere it is referenced. */
  var LIST_REFS = {
    rooms: [['classes', 'room']],
    classCategories: [['classes', 'category']],
    productCategories: [['products', 'category']],
    equipmentCategories: [['equipment', 'category']],
    leadSources: [['leads', 'source']],
    staffRoles: [['staff', 'role']]
  };

  var SHORTCUTS = [
    { keys: ['/'], desc: 'Focus global search' },
    { keys: ['↑', '↓', 'Enter'], desc: 'Navigate and open search results' },
    { keys: ['Esc'], desc: 'Close dialogs, menus and search' },
    { keys: ['Alt', 'D'], desc: 'Go to dashboard' },
    { keys: ['Alt', 'M'], desc: 'Go to members' },
    { keys: ['Alt', 'C'], desc: 'Go to check-in desk' },
    { keys: ['Alt', 'S'], desc: 'Go to schedule' },
    { keys: ['Alt', 'I'], desc: 'Go to invoices' },
    { keys: ['Alt', 'P'], desc: 'Go to point of sale' },
    { keys: ['Alt', 'R'], desc: 'Go to reports' },
    { keys: ['[', ']'], desc: 'Previous / next month (calendar)' },
    { keys: ['T'], desc: 'Jump to today (calendar)' },
    { keys: ['←', '→', '↑', '↓'], desc: 'Move between days (calendar grid)' }
  ];

  function kbd(keys) {
    return keys.map(function (k) { return '<kbd>' + u.esc(k) + '</kbd>'; }).join('<span class="kbd-plus">+</span>');
  }

  function saved(msg) { ui.toast(msg || 'Settings saved', 'success'); }

  /* ---------------------------------------------------------- general */
  var GENERAL_FIELDS = [
    { type: 'section', label: 'Business' },
    { name: 'gymName', label: 'Gym name', required: true, col: 'half' },
    { name: 'tagline', label: 'Tagline', col: 'half' },
    { type: 'section', label: 'Money' },
    { name: 'currencySymbol', label: 'Currency', type: 'select', options: CURRENCIES, required: true, col: 'third' },
    { name: 'taxRate', label: 'Default tax rate (%)', type: 'number', min: 0, max: 100, step: 0.01, required: true, col: 'third' },
    { name: 'invoicePrefix', label: 'Invoice prefix', required: true, col: 'third', help: 'e.g. INV- produces INV-1001' },
    { name: 'nextInvoiceNumber', label: 'Next invoice number', type: 'number', min: 1, step: 1, required: true, col: 'third' },
    { type: 'section', label: 'Opening hours & calendar' },
    { name: 'openTime', label: 'Opens', type: 'time', required: true, col: 'third' },
    { name: 'closeTime', label: 'Closes', type: 'time', required: true, col: 'third' },
    { name: 'weekStartsOn', label: 'Week starts on', type: 'select', required: true, col: 'third', options: [{ value: '1', label: 'Monday' }, { value: '0', label: 'Sunday' }] },
    { type: 'section', label: 'Booking rules' },
    { name: 'maxBookingsPerDay', label: 'Max class bookings per member per day', type: 'number', min: 1, max: 20, required: true, col: 'half' },
    { name: 'cancellationHours', label: 'Late-cancel window (hours)', type: 'number', min: 0, max: 72, required: true, col: 'half' }
  ];

  function renderGeneral(panel) {
    var s = store.getSettings();
    var values = Object.assign({}, s, { weekStartsOn: String(s.weekStartsOn) });
    panel.innerHTML = '<form class="form settings-form" novalidate>' + ui.formFields(GENERAL_FIELDS, values) +
      '<div class="form-actions"><button type="button" class="btn btn-ghost" data-action="reset-general">Restore defaults</button>' +
      '<button type="submit" class="btn btn-primary">' + icon('check', 16) + '<span>Save changes</span></button></div></form>';
    var form = panel.querySelector('form');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var r = ui.readForm(form, GENERAL_FIELDS);
      if (u.timeToMinutes(r.values.closeTime) <= u.timeToMinutes(r.values.openTime) && r.values.closeTime !== '00:00') {
        r.errors.closeTime = 'Closing time must be after opening time';
      }
      if (Object.keys(r.errors).length) { ui.showErrors(form, r.errors); return; }
      r.values.weekStartsOn = +r.values.weekStartsOn;
      store.setSettings(r.values);
      saved();
    });
    panel.querySelector('[data-action="reset-general"]').addEventListener('click', function () {
      ui.confirm('Restore general settings to their defaults? Lists, appearance and data are not affected.').then(function (ok) {
        if (!ok) return;
        var d = store.DEFAULT_SETTINGS, patch = {};
        GENERAL_FIELDS.forEach(function (f) { if (f.name && f.name !== 'nextInvoiceNumber') patch[f.name] = d[f.name]; });
        store.setSettings(patch);
        renderGeneral(panel);
        saved('Defaults restored');
      });
    });
  }

  /* ------------------------------------------------------------ lists */
  function renderLists(panel) {
    drawLists(panel);
    bindLists(panel);
  }

  function drawLists(panel) {
    var s = store.getSettings();
    panel.innerHTML = '<div class="lists-grid">' + LISTS.map(function (l) {
      var items = s[l.key] || [];
      return '<section class="card list-editor" data-list="' + l.key + '">' +
        '<div class="card-header"><div><h3 class="card-title">' + u.esc(l.label) + '</h3><small class="muted">' + u.esc(l.help) + '</small></div></div>' +
        '<div class="card-body"><ul class="chip-list">' + items.map(function (v, i) {
          var n = l.usage(v);
          return '<li class="chip-row" data-index="' + i + '"><span class="chip-text">' + u.esc(v) + '</span>' +
            '<span class="chip-usage" title="' + n + ' ' + l.usageLabel + '">' + n + '</span>' +
            '<span class="chip-actions">' +
            '<button type="button" class="icon-btn" data-op="up" title="Move up"' + (i === 0 ? ' disabled' : '') + '>' + icon('chevronUp', 14) + '</button>' +
            '<button type="button" class="icon-btn" data-op="down" title="Move down"' + (i === items.length - 1 ? ' disabled' : '') + '>' + icon('chevronDown', 14) + '</button>' +
            '<button type="button" class="icon-btn" data-op="rename" title="Rename">' + icon('edit', 14) + '</button>' +
            '<button type="button" class="icon-btn danger" data-op="remove" title="Remove">' + icon('trash', 14) + '</button></span></li>';
        }).join('') + '</ul>' +
        '<form class="chip-add"><input class="input input-sm" placeholder="Add ' + u.esc(l.label.toLowerCase().replace(/s$/, '')) + '…" maxlength="40">' +
        '<button class="btn btn-sm btn-secondary" type="submit">' + icon('plus', 14) + '<span>Add</span></button></form>' +
        '</div></section>';
    }).join('') + '</div>';
  }

  function bindLists(panel) {
    panel.addEventListener('submit', function (e) {
      var form = e.target.closest('.chip-add');
      if (!form) return;
      e.preventDefault();
      var key = form.closest('[data-list]').getAttribute('data-list');
      var input = form.querySelector('input');
      var v = input.value.trim();
      if (!v) return;
      var items = (store.getSettings()[key] || []).slice();
      if (items.some(function (x) { return x.toLowerCase() === v.toLowerCase(); })) { ui.toast('“' + v + '” already exists', 'warning'); return; }
      items.push(v);
      store.setSettings(obj(key, items));
      drawLists(panel);
      var again = panel.querySelector('[data-list="' + key + '"] .chip-add input');
      if (again) again.focus();
    });

    panel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-op]');
      if (!b) return;
      var key = b.closest('[data-list]').getAttribute('data-list');
      var idx = +b.closest('[data-index]').getAttribute('data-index');
      var items = (store.getSettings()[key] || []).slice();
      var list = LISTS.filter(function (l) { return l.key === key; })[0];
      var op = b.getAttribute('data-op');
      if (op === 'up' || op === 'down') {
        var j = op === 'up' ? idx - 1 : idx + 1;
        if (j < 0 || j >= items.length) return;
        var t = items[idx]; items[idx] = items[j]; items[j] = t;
        store.setSettings(obj(key, items));
        drawLists(panel);
      } else if (op === 'rename') {
        var old = items[idx];
        ui.prompt('New name for “' + old + '”', old, { title: 'Rename', okLabel: 'Rename' }).then(function (nv) {
          if (nv === null) return;
          nv = nv.trim();
          if (!nv || nv === old) return;
          if (items.some(function (x, i) { return i !== idx && x.toLowerCase() === nv.toLowerCase(); })) { ui.toast('That name already exists', 'warning'); return; }
          items[idx] = nv;
          store.setSettings(obj(key, items));
          var changed = 0;
          (LIST_REFS[key] || []).forEach(function (ref) {
            store.list(ref[0], function (r) { return r[ref[1]] === old; }).forEach(function (r) {
              store.update(ref[0], r.id, obj(ref[1], nv), { silent: true });
              changed++;
            });
          });
          drawLists(panel);
          ui.toast('Renamed' + (changed ? ' and updated ' + changed + ' ' + list.usageLabel : ''), 'success');
        });
      } else if (op === 'remove') {
        var used = list.usage(items[idx]);
        var msg = used
          ? '“' + items[idx] + '” is used by ' + used + ' ' + list.usageLabel + '. They keep their current value, but it will no longer be offered as an option. Remove it?'
          : 'Remove “' + items[idx] + '”?';
        ui.confirm(msg, { danger: true, okLabel: 'Remove' }).then(function (ok) {
          if (!ok) return;
          items.splice(idx, 1);
          store.setSettings(obj(key, items));
          drawLists(panel);
        });
      }
    });
  }

  function obj(k, v) { var o = {}; o[k] = v; return o; }

  /* ------------------------------------------------------- appearance */
  function renderAppearance(panel) {
    var s = store.getSettings();
    var themes = [
      { value: 'light', label: 'Light', icon: 'sun' },
      { value: 'dark', label: 'Dark', icon: 'moon' },
      { value: 'system', label: 'System', icon: 'settings' }
    ];
    panel.innerHTML =
      ui.card('Theme', '<div class="theme-options">' + themes.map(function (t) {
        return '<label class="theme-option' + (s.theme === t.value ? ' active' : '') + '">' +
          '<input type="radio" name="theme" value="' + t.value + '"' + (s.theme === t.value ? ' checked' : '') + '>' +
          '<span class="theme-preview theme-' + t.value + '"><i></i><i></i><i></i></span>' +
          '<span class="theme-label">' + icon(t.icon, 16) + u.esc(t.label) + '</span></label>';
      }).join('') + '</div>') +
      ui.card('Layout', '<div class="setting-row"><div><b>Density</b><small>Compact shows more rows on screen.</small></div>' +
        ui.segmented('density', [{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }], s.density || 'comfortable') + '</div>' +
        '<div class="setting-row"><div><b>Collapsed sidebar</b><small>Show icons only in the navigation.</small></div>' +
        '<label class="switch"><input type="checkbox" data-setting="sidebarCollapsed"' + (s.sidebarCollapsed ? ' checked' : '') + '><span></span></label></div>');

    panel.addEventListener('change', function (e) {
      if (e.target.name === 'theme') {
        store.setSettings({ theme: e.target.value });
        GM.app.applyTheme();
        if (GM.app.renderTopbar) GM.app.renderTopbar();
        u.$$('.theme-option', panel).forEach(function (o) { o.classList.toggle('active', o.querySelector('input').checked); });
      }
      if (e.target.matches('[data-setting="sidebarCollapsed"]')) {
        store.setSettings({ sidebarCollapsed: e.target.checked });
        GM.app.renderSidebar();
      }
    });
    ui.bindSegmented(panel, 'density', function (v) {
      store.setSettings({ density: v });
      GM.app.applyTheme();
    });
  }

  /* ---------------------------------------------------- notifications */
  function renderNotifications(panel) {
    var s = store.getSettings();
    var rules = [
      { key: 'lowStockAlerts', label: 'Low stock alerts', desc: 'Notify when a product falls to or below its reorder level.' },
      { key: 'notifyOverdue', label: 'Overdue invoice alerts', desc: 'Daily reminder of overdue invoices.', def: true },
      { key: 'notifyEquipment', label: 'Equipment service reminders', desc: 'Remind 7 days before scheduled service.', def: true },
      { key: 'notifyNewLead', label: 'New lead alerts', desc: 'Notify when a new lead is added.', def: true },
      { key: 'notifyBirthdays', label: 'Member birthdays', desc: 'Show a daily note for members with birthdays.', def: false }
    ];
    var birthdays = birthdaysToday();
    panel.innerHTML = ui.card('Alert rules', rules.map(function (r) {
      var on = s[r.key] === undefined ? r.def !== false : !!s[r.key];
      return '<div class="setting-row"><div><b>' + u.esc(r.label) + '</b><small>' + u.esc(r.desc) + '</small></div>' +
        '<label class="switch"><input type="checkbox" data-rule="' + r.key + '"' + (on ? ' checked' : '') + '><span></span></label></div>';
    }).join('') +
      '<div class="setting-row"><div><b>Membership expiry reminder</b><small>Days before expiry to start warning.</small></div>' +
      '<div class="inline-input"><input type="number" class="input input-sm" min="1" max="90" value="' + (s.expiryReminderDays || 14) + '" data-num="expiryReminderDays"><span class="muted">days</span></div></div>') +
      ui.card('Test & maintenance',
        '<div class="setting-row"><div><b>Send test notification</b><small>Check that alerts appear in the bell menu.</small></div>' + ui.button('Send test', { icon: 'bell', action: 'test' }) + '</div>' +
        '<div class="setting-row"><div><b>Birthdays today</b><small>' + (birthdays.length ? u.esc(birthdays.map(u.fullName).join(', ')) : 'No member birthdays today.') + '</small></div>' +
        ui.button('Notify', { icon: 'heart', action: 'birthdays', disabled: !birthdays.length }) + '</div>' +
        '<div class="setting-row"><div><b>Clear read notifications</b><small>' + store.count('notifications', function (n) { return n.read; }) + ' read notifications stored.</small></div>' +
        ui.button('Clear', { icon: 'trash', action: 'clear-read' }) + '</div>');

    panel.addEventListener('change', function (e) {
      var t = e.target;
      if (t.matches('[data-rule]')) { store.setSettings(obj(t.getAttribute('data-rule'), t.checked)); saved(); }
      if (t.matches('[data-num]')) {
        var v = u.clamp(parseInt(t.value, 10) || 14, 1, 90);
        t.value = v;
        store.setSettings(obj(t.getAttribute('data-num'), v));
        saved();
      }
    });
    panel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'test') { store.notify('Test notification', 'Notifications are working.', 'success', '/settings?tab=notifications'); ui.toast('Test notification sent', 'success'); }
      if (a === 'birthdays') {
        birthdays.forEach(function (m) { store.notify('Birthday: ' + u.fullName(m), 'Wish them a happy birthday!', 'info', '/members/' + m.id); });
        ui.toast(u.pluralize(birthdays.length, 'notification') + ' created', 'success');
      }
      if (a === 'clear-read') {
        var n = store.removeWhere('notifications', function (x) { return x.read; });
        ui.toast('Removed ' + u.pluralize(n, 'notification'), 'success');
        var fresh = panel.cloneNode(false);
        panel.parentNode.replaceChild(fresh, panel);
        renderNotifications(fresh);
      }
    });
  }

  function birthdaysToday() {
    var md = u.todayISO().slice(5);
    return store.list('members', function (m) { return m.dob && m.dob.slice(5) === md && store.membershipState(m) !== 'cancelled'; });
  }

  /* -------------------------------------------------------------- data */
  function fmtBytes(b) {
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1024 / 1024).toFixed(2) + ' MB';
  }

  function renderData(panel) {
    var used = store.storageUsage();
    var quota = 5 * 1024 * 1024;
    var counts = store.COLLECTIONS.map(function (c) { return { name: c, n: store.count(c) }; });
    panel.innerHTML =
      ui.card('Storage', '<div class="storage-meter"><div class="storage-head"><b>' + fmtBytes(used) + '</b><span class="muted">of ~' + fmtBytes(quota) + ' browser storage</span></div>' +
        ui.progress(used, quota) + '</div>' +
        '<div class="collection-counts">' + counts.map(function (c) {
          return '<div class="cc"><span>' + u.esc(u.titleCase(c.name.replace(/([A-Z])/g, ' $1'))) + '</span><b>' + u.fmtNumber(c.n) + '</b></div>';
        }).join('') + '</div>' +
        '<p class="muted small">All data lives only in this browser (localStorage). Export a backup regularly, and before clearing browser data.</p>') +
      ui.card('Backup & restore',
        '<div class="setting-row"><div><b>Export backup</b><small>Download every record and setting as a JSON file.</small></div>' + ui.button('Export JSON', { icon: 'download', action: 'export', kind: 'primary' }) + '</div>' +
        '<div class="setting-row"><div><b>Import backup</b><small>Replace all current data with a GymFlow JSON backup.</small></div>' +
        '<label class="btn btn-secondary file-btn">' + icon('upload', 16) + '<span>Import JSON</span><input type="file" accept=".json,application/json" data-import hidden></label></div>' +
        '<div class="setting-row"><div><b>Export a collection as CSV</b><small>Spreadsheet-friendly export of one data set.</small></div>' +
        '<div class="inline-input"><select class="input input-sm" data-csv-col>' + ui.optionsHTML(store.COLLECTIONS.map(function (c) { return { value: c, label: u.titleCase(c.replace(/([A-Z])/g, ' $1')) }; }), 'members') + '</select>' +
        ui.button('CSV', { icon: 'download', action: 'csv' }) + '</div></div>') +
      ui.card('Danger zone',
        '<div class="setting-row"><div><b>Reset demo data</b><small>Clear everything and regenerate fictional sample data.</small></div>' + ui.button('Reset demo data', { icon: 'refresh', action: 'reseed', kind: 'secondary' }) + '</div>' +
        '<div class="setting-row"><div><b>Clear all data</b><small>Delete every record and setting. Start with an empty gym.</small></div>' + ui.button('Clear everything', { icon: 'trash', action: 'clear', kind: 'danger' }) + '</div>',
        { class: 'danger-zone' });

    panel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'export') {
        var data = store.exportAll();
        u.download('gymflow-backup-' + u.todayISO() + '.json', JSON.stringify(data, null, 2), 'application/json');
        store.setSettings({ lastBackupAt: u.nowISO() });
        ui.toast('Backup downloaded', 'success');
      } else if (a === 'csv') {
        var col = panel.querySelector('[data-csv-col]').value;
        var rows = store.all(col);
        if (!rows.length) { ui.toast('Nothing to export in ' + col, 'warning'); return; }
        var keys = u.uniq([].concat.apply([], rows.map(function (r) { return Object.keys(r); })));
        u.download('gymflow-' + col + '-' + u.todayISO() + '.csv', u.toCSV(rows, keys.map(function (k) { return { key: k, label: k }; })), 'text/csv;charset=utf-8');
        ui.toast('Exported ' + rows.length + ' ' + col, 'success');
      } else if (a === 'reseed') {
        ui.confirm('This deletes ALL current data and replaces it with fresh demo data. Continue?', { danger: true, okLabel: 'Reset' }).then(function (ok) {
          if (!ok) return;
          if (GM.seed && GM.seed.reset) GM.seed.reset();
          else { store.clearAll(); if (GM.seed) { GM.seed.run(); } }
          ui.toast('Demo data regenerated', 'success');
          GM.router.navigate('/dashboard');
        });
      } else if (a === 'clear') {
        ui.prompt('Type DELETE to permanently remove all data.', '', { title: 'Clear all data', okLabel: 'Delete everything' }).then(function (v) {
          if (v === null) return;
          if (v.trim() !== 'DELETE') { ui.toast('Confirmation text did not match — nothing deleted', 'warning'); return; }
          store.clearAll();
          store.markSeeded();
          ui.toast('All data cleared', 'success');
          GM.router.navigate('/dashboard');
        });
      }
    });

    panel.addEventListener('change', function (e) {
      if (!e.target.matches('[data-import]')) return;
      var file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      u.readFileAsText(file).then(function (text) {
        var payload;
        try { payload = JSON.parse(text); } catch (err) { throw new Error('File is not valid JSON'); }
        if (!payload || payload.app !== 'GymFlow' || !payload.data) throw new Error('This is not a GymFlow backup file');
        var total = 0;
        Object.keys(payload.data).forEach(function (k) { if (Array.isArray(payload.data[k])) total += payload.data[k].length; });
        return ui.confirm('Import ' + u.fmtNumber(total) + ' records exported ' + u.fmtDateTime(payload.exportedAt) + '? This replaces ALL current data.',
          { danger: true, okLabel: 'Import' }).then(function (ok) {
          if (!ok) return;
          store.importAll(payload);
          store.markSeeded();
          ui.toast('Backup restored', 'success');
          GM.router.navigate('/dashboard');
        });
      }).catch(function (err) { ui.toast(err.message || 'Import failed', 'danger'); });
    });
  }

  /* -------------------------------------------------------- shortcuts */
  function renderShortcuts(panel) {
    panel.innerHTML = ui.card('Keyboard shortcuts', '<table class="data-table shortcuts-table"><tbody>' + SHORTCUTS.map(function (s) {
      return '<tr><td class="kbd-cell">' + kbd(s.keys) + '</td><td>' + u.esc(s.desc) + '</td></tr>';
    }).join('') + '</tbody></table>', { flush: true });
  }

  /* ------------------------------------------------------------ about */
  function renderAbout(panel) {
    var s = store.getSettings();
    var modules = GM.nav.items();
    panel.innerHTML = ui.card('About GymFlow',
      '<div class="about"><div class="about-mark">' + icon('dumbbell', 36) + '</div><div>' +
      '<h2>GymFlow <small class="muted">v' + VERSION + '</small></h2>' +
      '<p>A self-contained gym management app: members, plans, classes, check-ins, billing, retail, staff, equipment, leads and reports. ' +
      'Runs entirely in the browser with plain HTML, CSS and JavaScript — no build step and no server.</p>' +
      ui.keyValue([
        ['Gym', s.gymName],
        ['Modules', modules.length],
        ['Records', u.fmtNumber(u.sumBy(store.COLLECTIONS, function (c) { return store.count(c); }))],
        ['Last backup', s.lastBackupAt ? u.fmtDateTime(s.lastBackupAt) + ' (' + u.relativeTime(s.lastBackupAt) + ')' : 'Never'],
        ['Storage', 'Browser localStorage']
      ]) + '</div></div>') +
      ui.card('Modules', '<div class="module-list">' + modules.map(function (m) {
        return '<a class="module-item" href="#' + m.path + '">' + icon(m.icon, 16) + '<span>' + u.esc(m.label) + '</span><small>' + u.esc(m.section) + '</small></a>';
      }).join('') + '</div>');
  }

  /* ----------------------------------------------------------- render */
  var TABS = [
    { id: 'general', label: 'General', render: renderGeneral },
    { id: 'lists', label: 'Lists', render: renderLists },
    { id: 'appearance', label: 'Appearance', render: renderAppearance },
    { id: 'notifications', label: 'Notifications', render: renderNotifications },
    { id: 'data', label: 'Data', render: renderData },
    { id: 'shortcuts', label: 'Shortcuts', render: renderShortcuts },
    { id: 'about', label: 'About', render: renderAbout }
  ];

  function render(ctx) {
    var el = ctx.el;
    var active = TABS.some(function (t) { return t.id === ctx.query.tab; }) ? ctx.query.tab : 'general';
    el.classList.add('settings-page');
    var s = store.getSettings();
    var backupWarn = !s.lastBackupAt || u.diffDays(new Date(), s.lastBackupAt) > 14;
    el.innerHTML = ui.pageHeader({ title: 'Settings', subtitle: 'Configure ' + s.gymName }) +
      (backupWarn ? '<div class="banner banner-warning">' + icon('alert', 16) + '<span>' +
        (s.lastBackupAt ? 'Your last backup was ' + u.relativeTime(s.lastBackupAt) + '.' : 'You have never exported a backup.') +
        ' Data is stored only in this browser.</span><a class="btn btn-sm btn-secondary" href="#/settings?tab=data">Back up now</a></div>' : '') +
      '<div data-slot="tabs"></div>';

    // Each tab render attaches listeners to its panel; give each render a fresh panel node.
    var tabItems = TABS.map(function (t) {
      return { id: t.id, label: t.label, render: function (panel) {
        var fresh = document.createElement('div');
        fresh.className = 'settings-panel settings-' + t.id;
        panel.appendChild(fresh);
        t.render(fresh);
      } };
    });
    ui.tabs(el.querySelector('[data-slot="tabs"]'), tabItems, active, function (id) {
      GM.router.setQuery({ tab: id });
    });
  }

  GM.router.register('/settings', render);
  GM.settingsPage = { VERSION: VERSION, SHORTCUTS: SHORTCUTS };
})(window.GM);
