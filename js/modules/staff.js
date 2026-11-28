/* ==========================================================================
   GymFlow - modules/staff.js
   Staff directory, weekly shift roster, overlap detection, labor cost and
   timesheet export.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var AREAS = ['Front Desk', 'Gym Floor', 'Studio', 'Pool', 'Kids Club', 'Cleaning', 'Office', 'Maintenance'];

  /* ------------------------------------------------------------ helpers */
  function shiftMinutes(s) {
    var a = u.timeToMinutes(s.start), b = u.timeToMinutes(s.end);
    if (b <= a) b += 1440; // overnight shift
    return b - a;
  }

  function shiftRange(s) {
    var base = u.toDate(s.date).getTime();
    var a = u.timeToMinutes(s.start), b = u.timeToMinutes(s.end);
    if (b <= a) b += 1440;
    return { from: base + a * 60000, to: base + b * 60000 };
  }

  function overlaps(a, b) {
    var ra = shiftRange(a), rb = shiftRange(b);
    return ra.from < rb.to && rb.from < ra.to;
  }

  function findConflicts(shift, ignoreId) {
    return store.list('shifts', function (s) {
      return s.id !== ignoreId && s.staffId === shift.staffId && Math.abs(u.diffDays(s.date, shift.date)) <= 1 && overlaps(s, shift);
    });
  }

  function allConflicts(shifts) {
    var ids = {};
    var byStaff = u.groupBy(shifts, 'staffId');
    Object.keys(byStaff).forEach(function (k) {
      var list = byStaff[k];
      for (var i = 0; i < list.length; i++) {
        for (var j = i + 1; j < list.length; j++) {
          if (overlaps(list[i], list[j])) { ids[list[i].id] = true; ids[list[j].id] = true; }
        }
      }
    });
    return ids;
  }

  function weekDays(weekStart) { return u.range(7).map(function (i) { return u.isoDate(u.addDays(weekStart, i)); }); }

  function hoursLabel(min) {
    var h = Math.floor(min / 60), m = Math.round(min % 60);
    return m ? h + 'h ' + u.pad(m) + 'm' : h + 'h';
  }

  function activeStaff() {
    return u.sortBy(store.list('staff', function (s) { return s.status !== 'inactive'; }), function (s) { return u.fullName(s); });
  }

  function staffFields() {
    var s = store.getSettings();
    return [
      { type: 'section', label: 'Personal' },
      { name: 'firstName', label: 'First name', required: true, col: 'half' },
      { name: 'lastName', label: 'Last name', required: true, col: 'half' },
      { name: 'email', label: 'Email', type: 'email', col: 'half' },
      { name: 'phone', label: 'Phone', type: 'tel', col: 'half' },
      { type: 'section', label: 'Employment' },
      { name: 'role', label: 'Role', type: 'select', required: true, options: s.staffRoles || ['Manager', 'Front Desk'], col: 'half' },
      { name: 'status', label: 'Status', type: 'select', required: true, options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }], col: 'half' },
      { name: 'hireDate', label: 'Hire date', type: 'date', col: 'half' },
      { name: 'hourlyWage', label: 'Hourly wage', type: 'number', min: 0, step: 0.25, col: 'half' },
      { name: 'weeklyHoursTarget', label: 'Contracted hours / week', type: 'number', min: 0, max: 80, col: 'half' },
      { name: 'color', label: 'Roster colour', type: 'color', col: 'half' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }
    ];
  }

  function editStaff(rec, onDone) {
    ui.formModal({
      title: rec ? 'Edit ' + u.fullName(rec) : 'Add staff member', size: 'lg', fields: staffFields(),
      values: rec || { status: 'active', hireDate: u.todayISO(), hourlyWage: 18, weeklyHoursTarget: 30, color: u.PALETTE[store.count('staff') % u.PALETTE.length], role: (store.getSettings().staffRoles || ['Front Desk'])[0] },
      submitLabel: rec ? 'Save changes' : 'Add staff',
      onSubmit: function (v) {
        if (v.email && store.list('staff', function (s) { return s.email && s.email.toLowerCase() === v.email.toLowerCase() && (!rec || s.id !== rec.id); }).length) {
          return { errors: { email: 'Another staff member uses this email' } };
        }
        v.hourlyWage = u.toNumber(v.hourlyWage);
        v.weeklyHoursTarget = u.toNumber(v.weeklyHoursTarget);
        if (rec) { store.update('staff', rec.id, v); ui.toast('Staff member updated.', 'success'); }
        else { store.insert('staff', v); ui.toast(u.fullName(v) + ' added.', 'success'); }
        if (onDone) onDone();
      }
    });
  }

  function editShift(shift, defaults, onDone) {
    var staffOpts = activeStaff().map(function (s) { return { value: s.id, label: u.fullName(s) + ' — ' + s.role }; });
    if (!staffOpts.length) { ui.toast('Add a staff member first.', 'warning'); return; }
    var fields = [
      { name: 'staffId', label: 'Staff member', type: 'select', required: true, options: staffOpts },
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'start', label: 'Start', type: 'time', required: true, col: 'half' },
      { name: 'end', label: 'End', type: 'time', required: true, col: 'half', help: 'An end before the start is treated as an overnight shift.' },
      { name: 'area', label: 'Area', type: 'select', options: AREAS, col: 'half' },
      { name: 'repeat', label: 'Repeat for', type: 'select', col: 'half', options: [{ value: '0', label: 'This day only' }, { value: 'weekdays', label: 'Rest of week (Mon–Fri)' }, { value: 'week', label: 'Rest of week (all days)' }] },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }
    ];
    if (shift) fields = fields.filter(function (f) { return f.name !== 'repeat'; });
    ui.formModal({
      title: shift ? 'Edit shift' : 'Add shift', fields: fields,
      values: shift || Object.assign({ start: '09:00', end: '17:00', area: 'Front Desk', repeat: '0' }, defaults),
      submitLabel: shift ? 'Save shift' : 'Add shift',
      extraActions: shift ? [{ label: 'Delete', kind: 'danger', icon: 'trash', onClick: function (close) {
        store.remove('shifts', shift.id); ui.toast('Shift deleted.', 'info'); close(); if (onDone) onDone();
      } }] : [],
      onSubmit: function (v) {
        if (v.start === v.end) return { errors: { end: 'Shift needs a duration' } };
        var dates = [v.date];
        if (!shift && v.repeat && v.repeat !== '0') {
          var d = u.toDate(v.date);
          var weekEnd = u.addDays(u.startOfWeek(d, store.getSettings().weekStartsOn), 6);
          for (var x = u.addDays(d, 1); x <= weekEnd; x = u.addDays(x, 1)) {
            if (v.repeat === 'weekdays' && (x.getDay() === 0 || x.getDay() === 6)) continue;
            dates.push(u.isoDate(x));
          }
        }
        var conflicts = [];
        dates.forEach(function (date) {
          var candidate = { staffId: v.staffId, date: date, start: v.start, end: v.end };
          conflicts = conflicts.concat(findConflicts(candidate, shift && shift.id));
        });
        function save() {
          var payload = { staffId: v.staffId, start: v.start, end: v.end, area: v.area, notes: v.notes };
          if (shift) store.update('shifts', shift.id, Object.assign(payload, { date: v.date }));
          else store.insertMany('shifts', dates.map(function (date) { return Object.assign({ date: date }, payload); }));
          ui.toast(shift ? 'Shift updated.' : u.pluralize(dates.length, 'shift') + ' added.', 'success');
          if (onDone) onDone();
        }
        if (conflicts.length) {
          ui.confirm(store.get('staff', v.staffId).firstName + ' already has ' + u.pluralize(conflicts.length, 'overlapping shift') + ' (' +
            conflicts.slice(0, 3).map(function (c) { return u.fmtDate(c.date, 'short') + ' ' + c.start + '–' + c.end; }).join(', ') + '). Save anyway?',
          { title: 'Shift overlap', okLabel: 'Save anyway', danger: true }).then(function (ok) { if (ok) save(); });
          return;
        }
        save();
      }
    });
  }

  /* --------------------------------------------------------- directory */
  function renderDirectory(panel, refresh) {
    var filters = { role: '', status: 'active' };
    panel.innerHTML = '<div id="stDirStats"></div><div id="stDirTable"></div>';

    function rows() {
      var weekStart = u.startOfWeek(new Date(), store.getSettings().weekStartsOn);
      var days = weekDays(weekStart);
      return store.list('staff', function (s) {
        return (!filters.role || s.role === filters.role) && (!filters.status || (s.status || 'active') === filters.status);
      }).map(function (s) {
        var mins = u.sumBy(store.list('shifts', function (x) { return x.staffId === s.id && days.indexOf(x.date) !== -1; }), shiftMinutes);
        return Object.assign({}, s, { name: u.fullName(s), weekMinutes: mins, weekCost: mins / 60 * (s.hourlyWage || 0) });
      });
    }

    function stats() {
      var all = store.list('staff', function (s) { return s.status !== 'inactive'; });
      var data = rows();
      var roles = u.countBy(all, 'role');
      panel.querySelector('#stDirStats').innerHTML = '<div class="stats-grid">' +
        ui.statCard({ label: 'Active staff', value: all.length, icon: 'briefcase', color: '#4f46e5' }) +
        ui.statCard({ label: 'Rostered this week', value: hoursLabel(u.sumBy(data, 'weekMinutes')), icon: 'clock', color: '#0891b2' }) +
        ui.statCard({ label: 'Labor cost this week', value: u.fmtMoney(u.sumBy(data, 'weekCost')), icon: 'dollar', color: '#059669' }) +
        ui.statCard({ label: 'Roles', value: Object.keys(roles).length, icon: 'layers', color: '#d97706', sub: Object.keys(roles).map(function (r) { return r + ' ' + roles[r]; }).join(' · ') }) +
        '</div>';
    }

    var roleOptions = store.getSettings().staffRoles || [];
    var tbl = ui.table({
      el: panel.querySelector('#stDirTable'),
      searchKeys: ['name', 'email', 'phone', 'role'],
      searchPlaceholder: 'Search staff…',
      toolbar: ui.filterSelect('role', 'All roles', roleOptions, filters.role) +
        ui.filterSelect('status', 'Any status', [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }], filters.status),
      columns: [
        { key: 'name', label: 'Name', render: function (r) { return ui.personCell(r, r.email); } },
        { key: 'role', label: 'Role', render: function (r) { return '<span class="st-role" style="--c:' + (r.color || u.colorFor(r.role)) + '">' + u.esc(r.role) + '</span>'; } },
        { key: 'phone', label: 'Phone' },
        { key: 'hireDate', label: 'Hired', render: function (r) { return r.hireDate ? u.fmtDate(r.hireDate) + ' <span class="muted small">(' + u.relativeTime(r.hireDate).replace(' ago', '') + ')</span>' : '—'; } },
        { key: 'hourlyWage', label: 'Wage', align: 'right', render: function (r) { return u.fmtMoney(r.hourlyWage || 0) + '<span class="muted small">/h</span>'; } },
        { key: 'weekMinutes', label: 'This week', align: 'right', render: function (r) {
          var target = (r.weeklyHoursTarget || 0) * 60;
          return hoursLabel(r.weekMinutes) + (target ? '<div class="st-target">' + ui.progress(r.weekMinutes, target, r.weekMinutes > target ? 'danger' : 'primary') + '</div>' : '');
        } },
        { key: 'status', label: 'Status', render: function (r) { return ui.statusBadge(r.status || 'active'); } },
        { key: 'act', label: '', sortable: false, align: 'right', render: function (r) { return ui.iconButton('more', { action: 'staff-menu', id: r.id, title: 'Actions' }); } }
      ],
      rows: rows(),
      pageSize: 12,
      empty: 'No staff match these filters.',
      onRowClick: function (r) { showStaff(r.id, refresh); }
    });

    panel.addEventListener('change', function (e) {
      var f = e.target.getAttribute('data-filter');
      if (!f) return;
      filters[f] = e.target.value;
      tbl.update(rows());
    });
    panel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action="staff-menu"]');
      if (!b) return;
      e.stopPropagation();
      var s = store.get('staff', b.getAttribute('data-id'));
      ui.dropdown(b, [
        { label: 'View', icon: 'eye', onClick: function () { showStaff(s.id, refresh); } },
        { label: 'Edit', icon: 'edit', onClick: function () { editStaff(s, refresh); } },
        { label: 'Add shift', icon: 'calendar', onClick: function () { editShift(null, { staffId: s.id, date: u.todayISO() }, refresh); } },
        { label: s.status === 'inactive' ? 'Reactivate' : 'Deactivate', icon: s.status === 'inactive' ? 'play' : 'pause', onClick: function () {
          store.update('staff', s.id, { status: s.status === 'inactive' ? 'active' : 'inactive' }); refresh();
        } },
        { divider: true },
        { label: 'Delete', icon: 'trash', danger: true, onClick: function () {
          var n = store.count('shifts', function (x) { return x.staffId === s.id; });
          ui.confirm('Delete ' + u.fullName(s) + (n ? ' and their ' + u.pluralize(n, 'shift') : '') + '? This cannot be undone.', { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (!ok) return;
            store.removeWhere('shifts', function (x) { return x.staffId === s.id; });
            store.remove('staff', s.id);
            ui.toast('Staff member deleted.', 'info');
            refresh();
          });
        } }
      ]);
    });
    stats();
  }

  function showStaff(id, refresh) {
    var s = store.get('staff', id);
    if (!s) return;
    var upcoming = u.sortBy(store.list('shifts', function (x) { return x.staffId === id && x.date >= u.todayISO(); }), function (x) { return x.date + x.start; }).slice(0, 8);
    var last30 = store.list('shifts', function (x) { return x.staffId === id && x.date < u.todayISO() && u.diffDays(new Date(), x.date) <= 30; });
    var mins30 = u.sumBy(last30, shiftMinutes);
    var areas = u.countBy(last30, 'area');
    var body = '<div class="st-profile"><div class="st-profile-head">' + ui.avatar(s, 64) +
      '<div><h3>' + u.esc(u.fullName(s)) + '</h3><div>' + ui.badge(s.role, 'primary') + ' ' + ui.statusBadge(s.status || 'active') + '</div></div></div>' +
      ui.keyValue([
        ['Email', s.email], ['Phone', s.phone], ['Hired', s.hireDate ? u.fmtDate(s.hireDate) : ''],
        ['Hourly wage', u.fmtMoney(s.hourlyWage || 0)], ['Contracted', (s.weeklyHoursTarget || 0) + ' h / week'],
        ['Last 30 days', hoursLabel(mins30) + ' · ' + u.fmtMoney(mins30 / 60 * (s.hourlyWage || 0))],
        ['Main areas', Object.keys(areas).sort(function (a, b) { return areas[b] - areas[a]; }).slice(0, 3).join(', ')],
        s.notes ? ['Notes', s.notes] : null
      ]) +
      '<h4 class="st-sub">Upcoming shifts</h4>' +
      (upcoming.length ? '<ul class="st-upcoming">' + upcoming.map(function (x) {
        return '<li><span>' + u.fmtDate(x.date, 'short') + ' · ' + u.DAY_SHORT[u.toDate(x.date).getDay()] + '</span><strong>' + u.fmtTime(x.start) + ' – ' + u.fmtTime(x.end) +
          '</strong><span class="muted">' + u.esc(x.area || '') + '</span></li>';
      }).join('') + '</ul>' : '<p class="muted">No upcoming shifts.</p>') + '</div>';
    ui.modal({
      title: 'Staff member', body: body, size: 'md',
      actions: [
        { label: 'Add shift', icon: 'calendar', onClick: function (close) { close(); editShift(null, { staffId: id, date: u.todayISO() }, refresh); } },
        { label: 'Edit', kind: 'primary', icon: 'edit', onClick: function (close) { close(); editStaff(s, refresh); } }
      ]
    });
  }

  /* ------------------------------------------------------------ roster */
  function renderRoster(panel, refresh, ctx) {
    var ws = store.getSettings().weekStartsOn;
    var weekStart = u.startOfWeek(ctx.query.week || new Date(), ws);
    var areaFilter = ctx.query.area || '';

    function draw() {
      var days = weekDays(weekStart);
      var staff = activeStaff();
      var shifts = store.list('shifts', function (s) { return days.indexOf(s.date) !== -1 && (!areaFilter || s.area === areaFilter); });
      var conflicts = allConflicts(store.list('shifts', function (s) { return days.indexOf(s.date) !== -1; }));
      var byCell = u.groupBy(shifts, function (s) { return s.staffId + '|' + s.date; });
      var today = u.todayISO();
      var totalMin = u.sumBy(shifts, shiftMinutes);
      var cost = u.sumBy(shifts, function (s) { var st = store.get('staff', s.staffId); return shiftMinutes(s) / 60 * ((st && st.hourlyWage) || 0); });
      var nConf = Object.keys(conflicts).length;

      var html = '<div class="st-roster-bar">' +
        '<div class="st-week-nav">' + ui.iconButton('chevronLeft', { action: 'week-prev', title: 'Previous week' }) +
        '<strong>' + u.fmtDate(days[0], 'short') + ' – ' + u.fmtDate(days[6]) + '</strong>' +
        ui.iconButton('chevronRight', { action: 'week-next', title: 'Next week' }) + ui.button('Today', { size: 'sm', kind: 'ghost', action: 'week-today' }) + '</div>' +
        '<div class="st-roster-tools">' + ui.filterSelect('area', 'All areas', AREAS, areaFilter) +
        ui.button('Copy previous week', { size: 'sm', icon: 'copy', action: 'copy-week' }) +
        ui.button('Clear week', { size: 'sm', kind: 'ghost', icon: 'trash', action: 'clear-week' }) +
        ui.button('Add shift', { size: 'sm', kind: 'primary', icon: 'plus', action: 'add-shift' }) + '</div></div>' +
        '<div class="st-roster-summary">' +
        '<span>' + icon('clock', 14) + ' ' + hoursLabel(totalMin) + ' rostered</span>' +
        '<span>' + icon('dollar', 14) + ' ' + u.fmtMoney(cost) + ' labor cost</span>' +
        '<span>' + icon('users', 14) + ' ' + u.uniq(shifts.map(function (s) { return s.staffId; })).length + ' of ' + staff.length + ' staff scheduled</span>' +
        (nConf ? '<span class="st-conflict-note">' + icon('alert', 14) + ' ' + u.pluralize(nConf, 'shift') + ' overlap</span>' : '') + '</div>';

      if (!staff.length) {
        html += ui.emptyState({ icon: 'briefcase', title: 'No active staff', message: 'Add staff members to start building the roster.', action: ui.button('Add staff', { kind: 'primary', icon: 'plus', action: 'add-staff' }) });
        panel.innerHTML = html;
        return;
      }

      html += '<div class="st-roster-scroll"><table class="st-roster"><thead><tr><th class="st-name-col">Staff</th>' + days.map(function (d) {
        var dt = u.toDate(d);
        var dayMin = u.sumBy(shifts.filter(function (s) { return s.date === d; }), shiftMinutes);
        return '<th class="' + (d === today ? 'is-today' : '') + '"><span>' + u.DAY_SHORT[dt.getDay()] + '</span><strong>' + dt.getDate() + '</strong><small>' + (dayMin ? hoursLabel(dayMin) : '') + '</small></th>';
      }).join('') + '<th class="st-total-col">Total</th></tr></thead><tbody>';

      staff.forEach(function (s) {
        var rowMin = 0;
        html += '<tr><th class="st-name-col">' + ui.personCell(s, s.role) + '</th>';
        days.forEach(function (d) {
          var cell = u.sortBy(byCell[s.id + '|' + d] || [], function (x) { return u.timeToMinutes(x.start); });
          html += '<td class="st-cell' + (d === today ? ' is-today' : '') + '" data-staff="' + s.id + '" data-date="' + d + '">' + cell.map(function (x) {
            rowMin += shiftMinutes(x);
            return '<button type="button" class="st-shift' + (conflicts[x.id] ? ' has-conflict' : '') + '" data-shift="' + x.id + '" style="--c:' + (s.color || u.colorFor(s.id)) + '"' +
              ' title="' + u.esc((x.area || '') + (x.notes ? ' — ' + x.notes : '') + (conflicts[x.id] ? ' (overlaps another shift)' : '')) + '">' +
              '<strong>' + x.start + '–' + x.end + '</strong><small>' + u.esc(x.area || '') + '</small></button>';
          }).join('') + '<button type="button" class="st-add" data-add="1" aria-label="Add shift">' + icon('plus', 14) + '</button></td>';
        });
        var target = (s.weeklyHoursTarget || 0) * 60;
        html += '<td class="st-total-col"><strong class="' + (target && rowMin > target ? 'text-danger' : '') + '">' + hoursLabel(rowMin) + '</strong>' +
          (target ? '<small class="muted">of ' + s.weeklyHoursTarget + 'h</small>' : '') +
          '<small class="muted">' + u.fmtMoney(rowMin / 60 * (s.hourlyWage || 0)) + '</small></td></tr>';
      });
      html += '</tbody></table></div>';

      // Coverage per area & day
      var areaRows = AREAS.filter(function (a) { return shifts.some(function (s) { return s.area === a; }); });
      if (areaRows.length) {
        html += '<div class="card st-coverage"><div class="card-header"><h3 class="card-title">Coverage by area</h3><span class="muted small">Staff hours per day</span></div><div class="card-body flush"><div class="table-scroll"><table class="data-table"><thead><tr><th>Area</th>' +
          days.map(function (d) { return '<th class="align-right">' + u.DAY_SHORT[u.toDate(d).getDay()] + '</th>'; }).join('') + '</tr></thead><tbody>' +
          areaRows.map(function (a) {
            return '<tr><td>' + u.esc(a) + '</td>' + days.map(function (d) {
              var m = u.sumBy(shifts.filter(function (s) { return s.area === a && s.date === d; }), shiftMinutes);
              return '<td class="align-right' + (m ? '' : ' muted') + '">' + (m ? hoursLabel(m) : '—') + '</td>';
            }).join('') + '</tr>';
          }).join('') + '</tbody></table></div></div></div>';
      }
      panel.innerHTML = html;
    }

    function setWeek(d) {
      weekStart = u.startOfWeek(d, ws);
      GM.router.setQuery({ week: u.isoDate(weekStart) });
      draw();
    }

    function copyPreviousWeek() {
      var days = weekDays(weekStart);
      var prevDays = weekDays(u.addDays(weekStart, -7));
      var prev = store.list('shifts', function (s) { return prevDays.indexOf(s.date) !== -1; });
      if (!prev.length) { ui.toast('The previous week has no shifts to copy.', 'info'); return; }
      var existing = store.count('shifts', function (s) { return days.indexOf(s.date) !== -1; });
      ui.confirm('Copy ' + u.pluralize(prev.length, 'shift') + ' from the previous week' + (existing ? '? This week already has ' + existing + ' shifts; they will be kept and duplicates skipped.' : '?'), { okLabel: 'Copy shifts' })
        .then(function (ok) {
          if (!ok) return;
          var current = store.list('shifts', function (s) { return days.indexOf(s.date) !== -1; });
          var toAdd = prev.map(function (s) {
            return { staffId: s.staffId, date: u.isoDate(u.addDays(s.date, 7)), start: s.start, end: s.end, area: s.area, notes: s.notes };
          }).filter(function (n) {
            var st = store.get('staff', n.staffId);
            if (!st || st.status === 'inactive') return false;
            return !current.some(function (c) { return c.staffId === n.staffId && c.date === n.date && c.start === n.start && c.end === n.end; });
          });
          if (toAdd.length) store.insertMany('shifts', toAdd);
          ui.toast(u.pluralize(toAdd.length, 'shift') + ' copied.', 'success');
          draw();
        });
    }

    function clearWeek() {
      var days = weekDays(weekStart);
      var n = store.count('shifts', function (s) { return days.indexOf(s.date) !== -1 && (!areaFilter || s.area === areaFilter); });
      if (!n) { ui.toast('Nothing to clear.', 'info'); return; }
      ui.confirm('Delete ' + u.pluralize(n, 'shift') + (areaFilter ? ' in ' + areaFilter : '') + ' for this week?', { danger: true, okLabel: 'Delete shifts' }).then(function (ok) {
        if (!ok) return;
        store.removeWhere('shifts', function (s) { return days.indexOf(s.date) !== -1 && (!areaFilter || s.area === areaFilter); });
        ui.toast('Week cleared.', 'info');
        draw();
      });
    }

    panel.addEventListener('click', function (e) {
      var shiftBtn = e.target.closest('[data-shift]');
      if (shiftBtn) { editShift(store.get('shifts', shiftBtn.getAttribute('data-shift')), null, draw); return; }
      var add = e.target.closest('[data-add]');
      if (add) {
        var td = add.closest('td');
        editShift(null, { staffId: td.getAttribute('data-staff'), date: td.getAttribute('data-date'), area: areaFilter || 'Front Desk' }, draw);
        return;
      }
      var b = e.target.closest('[data-action]');
      if (!b) return;
      switch (b.getAttribute('data-action')) {
        case 'week-prev': setWeek(u.addDays(weekStart, -7)); break;
        case 'week-next': setWeek(u.addDays(weekStart, 7)); break;
        case 'week-today': setWeek(new Date()); break;
        case 'copy-week': copyPreviousWeek(); break;
        case 'clear-week': clearWeek(); break;
        case 'add-shift': editShift(null, { date: u.todayISO() >= u.isoDate(weekStart) && u.todayISO() <= u.isoDate(u.addDays(weekStart, 6)) ? u.todayISO() : u.isoDate(weekStart) }, draw); break;
        case 'add-staff': editStaff(null, refresh); break;
      }
    });
    panel.addEventListener('change', function (e) {
      if (e.target.getAttribute('data-filter') !== 'area') return;
      areaFilter = e.target.value;
      GM.router.setQuery({ area: areaFilter });
      draw();
    });
    draw();
  }

  /* --------------------------------------------------------- timesheet */
  function renderTimesheet(panel) {
    var state = { from: u.isoDate(u.startOfMonth(new Date())), to: u.todayISO() };

    panel.innerHTML = '<div class="st-ts-bar card"><div class="card-body">' +
      '<label>From <input type="date" class="input input-sm" data-ts="from" value="' + state.from + '"></label>' +
      '<label>To <input type="date" class="input input-sm" data-ts="to" value="' + state.to + '"></label>' +
      ui.segmented('tsPreset', [{ value: 'this', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'week', label: 'This week' }], 'this') +
      '<span class="spacer"></span>' + ui.button('Summary CSV', { icon: 'download', size: 'sm', action: 'ts-summary' }) +
      ui.button('Detailed CSV', { icon: 'download', size: 'sm', action: 'ts-detail' }) + '</div></div>' +
      '<div class="grid-2"><section class="card"><div class="card-header"><h3 class="card-title">Hours by staff</h3></div><div class="card-body"><div id="tsChart"></div></div></section>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Cost by role</h3></div><div class="card-body"><div id="tsRole"></div></div></section></div>' +
      '<section class="card"><div class="card-header"><h3 class="card-title">Timesheet</h3><span class="muted small" id="tsTotals"></span></div><div class="card-body flush"><div id="tsTable"></div></div></section>';

    var tbl = null;

    function periodShifts() {
      return store.list('shifts', function (s) { return s.date >= state.from && s.date <= state.to; });
    }

    function summary() {
      var shifts = periodShifts();
      var by = u.groupBy(shifts, 'staffId');
      return Object.keys(by).map(function (id) {
        var st = store.get('staff', id);
        var mins = u.sumBy(by[id], shiftMinutes);
        var weeks = Math.max(1, (u.diffDays(state.to, state.from) + 1) / 7);
        var contracted = st && st.weeklyHoursTarget ? st.weeklyHoursTarget * 60 * weeks : 0;
        var overtime = contracted ? Math.max(0, mins - contracted) : 0;
        return {
          id: id, staff: st, name: st ? u.fullName(st) : 'Removed staff', role: st ? st.role : '—',
          shifts: by[id].length, minutes: mins, wage: st ? st.hourlyWage || 0 : 0,
          overtime: overtime, cost: mins / 60 * (st ? st.hourlyWage || 0 : 0)
        };
      });
    }

    function draw() {
      var rows = summary();
      var sorted = u.sortBy(rows, 'minutes', 'desc');
      var chartEl = panel.querySelector('#tsChart');
      GM.charts.bar(chartEl, {
        labels: sorted.slice(0, 12).map(function (r) { return r.staff ? r.staff.firstName : r.name; }),
        series: [{ name: 'Hours', values: sorted.slice(0, 12).map(function (r) { return u.round(r.minutes / 60, 1); }), color: '#4f46e5' }],
        height: 220, format: function (v, axis) { return axis ? String(Math.round(v)) : v + ' h'; }
      });
      var byRole = u.groupBy(rows, 'role');
      GM.charts.donut(panel.querySelector('#tsRole'), {
        items: Object.keys(byRole).map(function (r) { return { label: r, value: u.round(u.sumBy(byRole[r], 'cost'), 2) }; }),
        format: function (v) { return u.fmtMoney(v, { decimals: 0 }); }, centerLabel: 'labor cost', height: 200
      });
      panel.querySelector('#tsTotals').textContent = hoursLabel(u.sumBy(rows, 'minutes')) + ' · ' + u.fmtMoney(u.sumBy(rows, 'cost'));
      var columns = [
        { key: 'name', label: 'Staff', render: function (r) { return ui.personCell(r.staff || { firstName: r.name }, r.role); } },
        { key: 'shifts', label: 'Shifts', align: 'right' },
        { key: 'minutes', label: 'Hours', align: 'right', render: function (r) { return hoursLabel(r.minutes); } },
        { key: 'overtime', label: 'Over contract', align: 'right', render: function (r) { return r.overtime ? '<span class="text-danger">' + hoursLabel(r.overtime) + '</span>' : '<span class="muted">—</span>'; } },
        { key: 'wage', label: 'Rate', align: 'right', render: function (r) { return u.fmtMoney(r.wage); } },
        { key: 'cost', label: 'Gross pay', align: 'right', render: function (r) { return '<strong>' + u.fmtMoney(r.cost) + '</strong>'; } }
      ];
      if (tbl) tbl.update(rows);
      else tbl = ui.table({ el: panel.querySelector('#tsTable'), columns: columns, rows: rows, pageSize: 20, searchKeys: ['name', 'role'], initialSort: { key: 'minutes', dir: 'desc' }, empty: 'No shifts in this period.' });
    }

    function setPreset(p) {
      var now = new Date();
      if (p === 'this') { state.from = u.isoDate(u.startOfMonth(now)); state.to = u.isoDate(u.endOfMonth(now)); }
      if (p === 'last') { var lm = u.addMonths(u.startOfMonth(now), -1); state.from = u.isoDate(lm); state.to = u.isoDate(u.endOfMonth(lm)); }
      if (p === 'week') { var w = u.startOfWeek(now, store.getSettings().weekStartsOn); state.from = u.isoDate(w); state.to = u.isoDate(u.addDays(w, 6)); }
      panel.querySelector('[data-ts="from"]').value = state.from;
      panel.querySelector('[data-ts="to"]').value = state.to;
      draw();
    }

    ui.bindSegmented(panel, 'tsPreset', setPreset);
    panel.addEventListener('change', function (e) {
      var k = e.target.getAttribute('data-ts');
      if (!k) return;
      state[k] = e.target.value;
      if (state.from > state.to) { var t = state.from; state.from = state.to; state.to = t; }
      draw();
    });
    panel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'ts-summary') {
        var rows = summary();
        u.download('timesheet-summary-' + state.from + '-to-' + state.to + '.csv', u.toCSV(rows, [
          { key: 'name', label: 'Staff' }, { key: 'role', label: 'Role' }, { key: 'shifts', label: 'Shifts' },
          { key: 'hours', label: 'Hours', value: function (r) { return u.round(r.minutes / 60, 2); } },
          { key: 'ot', label: 'Over contract (h)', value: function (r) { return u.round(r.overtime / 60, 2); } },
          { key: 'wage', label: 'Hourly rate' }, { key: 'cost', label: 'Gross pay', value: function (r) { return u.round(r.cost, 2); } }
        ]), 'text/csv');
        ui.toast('Timesheet summary exported.', 'success');
      }
      if (a === 'ts-detail') {
        var shifts = u.sortBy(periodShifts(), function (s) { return s.date + s.start; });
        u.download('timesheet-detail-' + state.from + '-to-' + state.to + '.csv', u.toCSV(shifts, [
          { key: 'date', label: 'Date' },
          { key: 'staff', label: 'Staff', value: function (s) { var st = store.get('staff', s.staffId); return st ? u.fullName(st) : ''; } },
          { key: 'role', label: 'Role', value: function (s) { var st = store.get('staff', s.staffId); return st ? st.role : ''; } },
          { key: 'start', label: 'Start' }, { key: 'end', label: 'End' }, { key: 'area', label: 'Area' },
          { key: 'hours', label: 'Hours', value: function (s) { return u.round(shiftMinutes(s) / 60, 2); } },
          { key: 'pay', label: 'Pay', value: function (s) { var st = store.get('staff', s.staffId); return u.round(shiftMinutes(s) / 60 * ((st && st.hourlyWage) || 0), 2); } },
          { key: 'notes', label: 'Notes' }
        ]), 'text/csv');
        ui.toast(u.pluralize(shifts.length, 'shift') + ' exported.', 'success');
      }
    });
    setPreset('this');
  }

  /* -------------------------------------------------------------- page */
  /* Tab panels are reused by GM.ui.tabs, so each render gets a fresh root
     to avoid stacking event listeners. */
  function subRoot(panel) {
    var root = document.createElement('div');
    panel.appendChild(root);
    return root;
  }

  function render(ctx) {
    var el = document.createElement('div');
    ctx.el.appendChild(el);
    var tab = ctx.query.tab || 'directory';
    el.innerHTML = ui.pageHeader({
      title: 'Staff',
      subtitle: 'Team directory, rosters and timesheets',
      actions: ui.button('Add shift', { icon: 'calendar', action: 'page-shift' }) + ui.button('Add staff', { kind: 'primary', icon: 'userPlus', action: 'page-staff' })
    }) + '<div id="staffTabs"></div>';

    var tabsApi;
    function refresh() { tabsApi.show(tabsApi.active()); }
    tabsApi = ui.tabs(el.querySelector('#staffTabs'), [
      { id: 'directory', label: 'Directory', count: store.count('staff', function (s) { return s.status !== 'inactive'; }), render: function (p) { renderDirectory(subRoot(p), refresh); } },
      { id: 'roster', label: 'Roster', render: function (p) { renderRoster(subRoot(p), refresh, ctx); } },
      { id: 'timesheet', label: 'Timesheet', render: function (p) { renderTimesheet(subRoot(p)); } }
    ], tab, function (id) { GM.router.setQuery({ tab: id }); });

    el.querySelector('.page-header').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.getAttribute('data-action') === 'page-staff') editStaff(null, refresh);
      if (b.getAttribute('data-action') === 'page-shift') editShift(null, { date: u.todayISO() }, refresh);
    });
  }

  GM.router.register('/staff', render);
  GM.nav.add({ path: '/staff', label: 'Staff', icon: 'briefcase', section: 'Operations', order: 10 });

  GM.staff = { shiftMinutes: shiftMinutes, findConflicts: findConflicts, editShift: editShift, editStaff: editStaff };
})(window.GM);
