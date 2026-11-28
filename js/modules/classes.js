/* ==========================================================================
   GymFlow - modules/classes.js
   Class templates, occurrences, rosters and bookings.
   Exposes GM.classOps (shared booking logic used by schedule.js and others).
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var LEVELS = [
    { value: 'all', label: 'All levels' },
    { value: 'beginner', label: 'Beginner' },
    { value: 'intermediate', label: 'Intermediate' },
    { value: 'advanced', label: 'Advanced' }
  ];

  /* ================================================================ ops */

  function classColor(cls) {
    return (cls && cls.color) || u.colorFor(cls ? cls.category || cls.name : '');
  }

  function endTime(cls) {
    return u.minutesToTime(u.timeToMinutes(cls.startTime) + (Number(cls.durationMin) || 0));
  }

  /* All ISO dates between from and to (inclusive) on which the class runs. */
  function occurrences(cls, from, to) {
    var out = [];
    if (!cls || cls.active === false) return out;
    var d = u.startOfDay(from), end = u.startOfDay(to);
    while (d <= end) {
      if (d.getDay() === Number(cls.dayOfWeek)) out.push(u.isoDate(d));
      d = u.addDays(d, 1);
    }
    return out;
  }

  function nextOccurrence(cls, fromDate) {
    var list = occurrences(cls, fromDate || new Date(), u.addDays(fromDate || new Date(), 7));
    return list[0] || null;
  }

  function bookingsFor(classId, date) {
    return store.list('bookings', function (b) { return b.classId === classId && b.date === date; });
  }

  function counts(classId, date) {
    var list = bookingsFor(classId, date);
    var c = { booked: 0, attended: 0, waitlist: 0, cancelled: 0, noShow: 0, total: list.length };
    list.forEach(function (b) {
      if (b.status === 'booked') c.booked++;
      else if (b.status === 'attended') c.attended++;
      else if (b.status === 'waitlist') c.waitlist++;
      else if (b.status === 'cancelled') c.cancelled++;
      else if (b.status === 'no-show') c.noShow++;
    });
    c.taken = c.booked + c.attended + c.noShow;
    return c;
  }

  function spotsLeft(cls, date) {
    return Math.max(0, (Number(cls.capacity) || 0) - counts(cls.id, date).taken);
  }

  /* Book a member into a class occurrence. Returns {ok, booking, waitlisted, error}. */
  function book(classId, memberId, date, opts) {
    opts = opts || {};
    var cls = store.get('classes', classId);
    var member = store.get('members', memberId);
    if (!cls) return { ok: false, error: 'Class not found' };
    if (!member) return { ok: false, error: 'Member not found' };
    var state = store.membershipState(member);
    if (!opts.override && (state === 'expired' || state === 'cancelled' || state === 'frozen')) {
      return { ok: false, error: u.fullName(member) + "'s membership is " + state + '.' };
    }
    var existing = bookingsFor(classId, date).filter(function (b) { return b.memberId === memberId && b.status !== 'cancelled'; })[0];
    if (existing) return { ok: false, error: u.fullName(member) + ' is already ' + (existing.status === 'waitlist' ? 'on the waitlist' : 'booked') + '.' };

    var s = store.getSettings();
    var sameDay = store.count('bookings', function (b) {
      return b.memberId === memberId && b.date === date && (b.status === 'booked' || b.status === 'waitlist');
    });
    if (!opts.override && s.maxBookingsPerDay && sameDay >= s.maxBookingsPerDay) {
      return { ok: false, error: 'Daily booking limit (' + s.maxBookingsPerDay + ') reached for this member.' };
    }
    var full = spotsLeft(cls, date) <= 0;
    var rec = store.insert('bookings', {
      classId: classId, memberId: memberId, date: date,
      status: full ? 'waitlist' : 'booked'
    });
    return { ok: true, booking: rec, waitlisted: full };
  }

  /* Promote the oldest waitlisted booking if a spot is free. */
  function promoteWaitlist(classId, date) {
    var cls = store.get('classes', classId);
    if (!cls) return null;
    if (spotsLeft(cls, date) <= 0) return null;
    var wl = u.sortBy(bookingsFor(classId, date).filter(function (b) { return b.status === 'waitlist'; }), 'createdAt')[0];
    if (!wl) return null;
    store.update('bookings', wl.id, { status: 'booked' });
    store.notify('Waitlist promoted', store.memberName(wl.memberId) + ' got a spot in ' + cls.name + ' on ' + u.fmtDate(date, 'short') + '.', 'success', '/classes/' + cls.id + '?date=' + date);
    return wl;
  }

  function setStatus(bookingId, status) {
    var b = store.get('bookings', bookingId);
    if (!b) return null;
    var freed = (b.status === 'booked' || b.status === 'attended' || b.status === 'no-show') && status === 'cancelled';
    store.update('bookings', bookingId, { status: status });
    if (status === 'attended') {
      var already = store.list('checkins', function (c) { return c.memberId === b.memberId && c.timestamp && c.timestamp.slice(0, 10) === b.date; }).length;
      if (!already && b.date === u.todayISO()) {
        store.insert('checkins', { memberId: b.memberId, timestamp: u.nowISO(), method: 'desk', checkout: null });
      }
    }
    if (freed) promoteWaitlist(b.classId, b.date);
    return b;
  }

  /* Find classes that overlap in the same room or with the same trainer on the same weekday. */
  function conflicts(classList) {
    var list = (classList || store.list('classes', function (c) { return c.active !== false; }));
    var out = [];
    for (var i = 0; i < list.length; i++) {
      for (var j = i + 1; j < list.length; j++) {
        var a = list[i], b = list[j];
        if (Number(a.dayOfWeek) !== Number(b.dayOfWeek)) continue;
        var as = u.timeToMinutes(a.startTime), ae = as + (Number(a.durationMin) || 0);
        var bs = u.timeToMinutes(b.startTime), be = bs + (Number(b.durationMin) || 0);
        if (as >= be || bs >= ae) continue;
        if (a.room && a.room === b.room) out.push({ type: 'room', a: a, b: b, label: a.room });
        if (a.trainerId && a.trainerId === b.trainerId) out.push({ type: 'trainer', a: a, b: b, label: store.trainerName(a.trainerId) });
      }
    }
    return out;
  }

  function conflictIds() {
    var ids = {};
    conflicts().forEach(function (c) { ids[c.a.id] = true; ids[c.b.id] = true; });
    return ids;
  }

  /* Fill rate (%) for a class over past N weeks of occurrences. */
  function fillRate(cls, weeks) {
    var to = u.addDays(new Date(), -1);
    var from = u.addDays(to, -7 * (weeks || 4));
    var occ = occurrences(cls, from, to);
    if (!occ.length || !cls.capacity) return 0;
    var taken = u.sumBy(occ, function (d) { return counts(cls.id, d).taken; });
    return Math.min(100, taken / (occ.length * cls.capacity) * 100);
  }

  /* ------------------------------------------------------------- form */
  function classFields() {
    var s = store.getSettings();
    return [
      { name: 'name', label: 'Class name', required: true, col: 'half', placeholder: 'e.g. Morning Flow' },
      { name: 'category', label: 'Category', type: 'select', options: s.classCategories, required: true, col: 'half' },
      { name: 'trainerId', label: 'Trainer', type: 'select', options: ui.trainerOptions(), col: 'half' },
      { name: 'room', label: 'Room', type: 'select', options: s.rooms, required: true, col: 'half' },
      { name: 'dayOfWeek', label: 'Day', type: 'select', required: true, col: 'third',
        options: u.DAY_NAMES.map(function (d, i) { return { value: String(i), label: d }; }) },
      { name: 'startTime', label: 'Start time', type: 'time', required: true, col: 'third' },
      { name: 'durationMin', label: 'Duration (min)', type: 'number', min: 10, max: 240, step: 5, required: true, col: 'third' },
      { name: 'capacity', label: 'Capacity', type: 'number', min: 1, max: 500, required: true, col: 'third' },
      { name: 'level', label: 'Level', type: 'select', options: LEVELS, required: true, col: 'third' },
      { name: 'color', label: 'Color', type: 'color', col: 'third' },
      { name: 'description', label: 'Description', type: 'textarea', rows: 3 },
      { name: 'active', label: 'Active (shows on the schedule)', type: 'checkbox' }
    ];
  }

  function openClassForm(cls, onSaved) {
    var isNew = !cls || !cls.id;
    var values = Object.assign({
      durationMin: 45, capacity: 20, level: 'all', active: true, startTime: '18:00',
      dayOfWeek: String(new Date().getDay()), color: u.PALETTE[store.count('classes') % u.PALETTE.length]
    }, cls || {});
    values.dayOfWeek = String(values.dayOfWeek);
    ui.formModal({
      title: isNew ? 'New class' : 'Edit class',
      fields: classFields(),
      values: values,
      size: 'lg',
      submitLabel: isNew ? 'Create class' : 'Save changes',
      onSubmit: function (v) {
        v.dayOfWeek = Number(v.dayOfWeek);
        v.durationMin = Number(v.durationMin);
        v.capacity = Number(v.capacity);
        var probe = Object.assign({}, cls || {}, v, { id: (cls && cls.id) || '__new__' });
        var others = store.list('classes', function (c) { return c.active !== false && c.id !== probe.id; });
        var clash = probe.active !== false ? conflicts(others.concat([probe])).filter(function (c) {
          return c.a.id === probe.id || c.b.id === probe.id;
        }) : [];
        var rec = isNew ? store.insert('classes', v) : store.update('classes', cls.id, v);
        if (clash.length) {
          var other = clash[0].a.id === probe.id ? clash[0].b : clash[0].a;
          ui.toast('Saved, but it overlaps ' + other.name + ' (' + clash[0].type + ': ' + clash[0].label + ').', 'warning', 5000);
        } else ui.toast(isNew ? 'Class created' : 'Class updated', 'success');
        if (onSaved) onSaved(rec);
      }
    });
  }

  function duplicateClass(cls) {
    var copy = u.deepClone(cls);
    delete copy.id; delete copy.createdAt; delete copy.updatedAt;
    copy.name = cls.name + ' (copy)';
    copy.active = false;
    var rec = store.insert('classes', copy);
    ui.toast('Duplicated as inactive draft', 'success');
    return rec;
  }

  /* Booking flow shared with schedule: pick member then book. */
  function quickBook(cls, date, onDone) {
    ui.memberPicker({
      title: 'Book ' + cls.name + ' · ' + u.fmtDate(date, 'short'),
      filter: function (m) { return m.status !== 'cancelled'; },
      onPick: function (m) {
        var r = book(cls.id, m.id, date);
        if (!r.ok) {
          ui.confirm(r.error + ' Book anyway?', { title: 'Booking blocked', okLabel: 'Override' }).then(function (yes) {
            if (!yes) return;
            var r2 = book(cls.id, m.id, date, { override: true });
            if (r2.ok) ui.toast(r2.waitlisted ? 'Added to waitlist' : 'Booked ' + u.fullName(m), r2.waitlisted ? 'warning' : 'success');
            else ui.toast(r2.error, 'danger');
            if (onDone) onDone();
          });
          return;
        }
        ui.toast(r.waitlisted ? 'Class full — ' + u.fullName(m) + ' added to waitlist' : 'Booked ' + u.fullName(m), r.waitlisted ? 'warning' : 'success');
        if (onDone) onDone();
      }
    });
  }

  GM.classOps = {
    LEVELS: LEVELS, classColor: classColor, endTime: endTime, occurrences: occurrences, nextOccurrence: nextOccurrence,
    bookingsFor: bookingsFor, counts: counts, spotsLeft: spotsLeft, book: book, setStatus: setStatus,
    promoteWaitlist: promoteWaitlist, conflicts: conflicts, conflictIds: conflictIds, fillRate: fillRate,
    openClassForm: openClassForm, duplicateClass: duplicateClass, quickBook: quickBook
  };

  /* ========================================================= list page */

  function levelLabel(l) {
    var m = LEVELS.filter(function (x) { return x.value === l; })[0];
    return m ? m.label : u.titleCase(l || 'all');
  }

  function renderList(ctx) {
    var el = ctx.el;
    var s = store.getSettings();
    var q = ctx.query;
    var filters = {
      category: q.category || '', trainer: q.trainer || '', room: q.room || '', level: q.level || '',
      show: q.show || 'active'
    };

    var allClasses = store.all('classes');
    var active = allClasses.filter(function (c) { return c.active !== false; });
    var weekly = active.length;
    var weeklySpots = u.sumBy(active, 'capacity');
    var avgFill = active.length ? u.avgBy(active, function (c) { return fillRate(c, 4); }) : 0;
    var clashes = conflicts();

    el.innerHTML =
      ui.pageHeader({
        title: 'Classes',
        subtitle: 'Recurring class templates that make up the weekly schedule.',
        actions: '<a class="btn btn-ghost" href="#/schedule">' + icon('calendar', 16) + '<span>Timetable</span></a>' +
          ui.button('Export CSV', { icon: 'download', action: 'export' }) +
          ui.button('New class', { icon: 'plus', kind: 'primary', action: 'new' })
      }) +
      '<div class="stat-grid">' +
      ui.statCard({ label: 'Active classes / week', value: weekly, icon: 'activity', color: '#4f46e5' }) +
      ui.statCard({ label: 'Weekly spots', value: u.fmtNumber(weeklySpots), icon: 'users', color: '#0891b2' }) +
      ui.statCard({ label: 'Avg fill rate (4 wks)', value: u.fmtPercent(avgFill, 0), icon: 'pie', color: '#059669' }) +
      ui.statCard({ label: 'Schedule conflicts', value: clashes.length, icon: 'alert', color: clashes.length ? '#dc2626' : '#65a30d', href: '#/schedule' }) +
      '</div>' +
      (clashes.length ? '<div class="alert alert-warning">' + icon('alert', 16) + '<span>' + clashes.length +
        ' overlapping class pair(s) share a room or trainer. <a href="#/schedule?view=conflicts">Review conflicts</a></span></div>' : '') +
      '<div class="filter-bar">' +
      ui.filterSelect('category', 'All categories', s.classCategories, filters.category) +
      ui.filterSelect('trainer', 'All trainers', ui.trainerOptions(), filters.trainer) +
      ui.filterSelect('room', 'All rooms', s.rooms, filters.room) +
      ui.filterSelect('level', 'All levels', LEVELS.slice(1), filters.level) +
      ui.segmented('show', [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All' }], filters.show) +
      '</div><div id="classTable"></div>';

    function rows() {
      return store.list('classes', function (c) {
        if (filters.show === 'active' && c.active === false) return false;
        if (filters.show === 'inactive' && c.active !== false) return false;
        if (filters.category && c.category !== filters.category) return false;
        if (filters.trainer && c.trainerId !== filters.trainer) return false;
        if (filters.room && c.room !== filters.room) return false;
        if (filters.level && c.level !== filters.level) return false;
        return true;
      });
    }

    var conflictMap = conflictIds();
    var tbl = ui.table({
      el: el.querySelector('#classTable'),
      rows: rows(),
      searchKeys: ['name', 'category', 'room', function (c) { return store.trainerName(c.trainerId); }],
      searchPlaceholder: 'Search classes…',
      initialSort: { key: 'dayOfWeek', dir: 'asc' },
      pageSize: 20,
      onRowClick: function (r) { GM.router.navigate('/classes/' + r.id); },
      columns: [
        { key: 'name', label: 'Class', render: function (c) {
          return '<div class="class-cell"><span class="class-swatch" style="background:' + classColor(c) + '"></span><div><strong>' + u.esc(c.name) +
            '</strong>' + (conflictMap[c.id] ? ' <span class="conflict-flag" title="Overlaps another class">' + icon('alert', 12) + '</span>' : '') +
            '<div class="muted small">' + u.esc(c.category) + ' · ' + u.esc(levelLabel(c.level)) + '</div></div></div>';
        } },
        { key: 'dayOfWeek', label: 'When', sortValue: function (c) { return ((Number(c.dayOfWeek) + 6) % 7) * 1440 + u.timeToMinutes(c.startTime); },
          render: function (c) { return u.DAY_SHORT[c.dayOfWeek] + ' ' + u.fmtTime(c.startTime) + '<div class="muted small">' + c.durationMin + ' min</div>'; } },
        { key: 'trainerId', label: 'Trainer', sortValue: function (c) { return store.trainerName(c.trainerId); },
          render: function (c) { var t = store.get('trainers', c.trainerId); return t ? ui.personCell(t, null, '#/trainers/' + t.id) : '<span class="muted">Unassigned</span>'; } },
        { key: 'room', label: 'Room' },
        { key: 'capacity', label: 'Capacity', align: 'right' },
        { key: 'fill', label: 'Fill (4 wk)', sortValue: function (c) { return fillRate(c, 4); }, render: function (c) {
          var f = fillRate(c, 4);
          return '<div class="fill-cell">' + ui.progress(f, 100, f >= 90 ? 'success' : f >= 50 ? 'primary' : 'warning') + '<span>' + Math.round(f) + '%</span></div>';
        } },
        { key: 'active', label: 'Status', render: function (c) { return ui.statusBadge(c.active === false ? 'inactive' : 'active'); } },
        { key: '_a', label: '', sortable: false, align: 'right', render: function (c) {
          return ui.iconButton('more', { action: 'menu', id: c.id, title: 'Actions' });
        } }
      ]
    });

    function refresh() { conflictMap = conflictIds(); tbl.update(rows()); }

    u.$$('[data-filter]', el).forEach(function (sel) {
      sel.addEventListener('change', function () {
        filters[sel.getAttribute('data-filter')] = sel.value;
        GM.router.setQuery(filters);
        refresh();
      });
    });
    ui.bindSegmented(el, 'show', function (v) { filters.show = v; GM.router.setQuery(filters); refresh(); });

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'new') openClassForm(null, function (rec) { GM.router.navigate('/classes/' + rec.id); });
      if (a === 'export') {
        var cols = [
          { key: 'name', label: 'Name' }, { key: 'category', label: 'Category' },
          { key: 'day', label: 'Day', value: function (c) { return u.DAY_NAMES[c.dayOfWeek]; } },
          { key: 'startTime', label: 'Start' }, { key: 'durationMin', label: 'Minutes' },
          { key: 'trainer', label: 'Trainer', value: function (c) { return store.trainerName(c.trainerId); } },
          { key: 'room', label: 'Room' }, { key: 'capacity', label: 'Capacity' }, { key: 'level', label: 'Level' },
          { key: 'fill', label: 'Fill % (4 wk)', value: function (c) { return Math.round(fillRate(c, 4)); } },
          { key: 'active', label: 'Active', value: function (c) { return c.active === false ? 'no' : 'yes'; } }
        ];
        u.download('classes-' + u.todayISO() + '.csv', u.toCSV(tbl.getRows(), cols), 'text/csv');
      }
      if (a === 'menu') {
        var cls = store.get('classes', b.getAttribute('data-id'));
        if (!cls) return;
        ui.dropdown(b, [
          { label: 'Open', icon: 'eye', onClick: function () { GM.router.navigate('/classes/' + cls.id); } },
          { label: 'Edit', icon: 'edit', onClick: function () { openClassForm(cls, refresh); } },
          { label: 'Duplicate', icon: 'copy', onClick: function () { duplicateClass(cls); refresh(); } },
          { label: cls.active === false ? 'Activate' : 'Deactivate', icon: cls.active === false ? 'play' : 'pause', onClick: function () {
            store.update('classes', cls.id, { active: cls.active === false });
            ui.toast(cls.active === false ? 'Class deactivated' : 'Class activated', 'success');
            refresh();
          } },
          { divider: true },
          { label: 'Delete', icon: 'trash', danger: true, onClick: function () { deleteClass(cls, refresh); } }
        ]);
      }
    });
  }

  function deleteClass(cls, after) {
    var future = store.count('bookings', function (b) { return b.classId === cls.id && b.date >= u.todayISO() && b.status !== 'cancelled'; });
    var msg = 'Delete "' + cls.name + '"?' + (future ? ' ' + future + ' upcoming booking(s) will be cancelled.' : '') + ' Past attendance history is kept.';
    ui.confirm(msg, { title: 'Delete class', okLabel: 'Delete', danger: true }).then(function (ok) {
      if (!ok) return;
      store.all('bookings').forEach(function (b) {
        if (b.classId === cls.id && b.date >= u.todayISO() && b.status !== 'cancelled') store.update('bookings', b.id, { status: 'cancelled' }, { silent: true });
      });
      store.remove('classes', cls.id);
      ui.toast('Class deleted', 'success');
      if (after) after();
    });
  }

  /* ======================================================= detail page */

  function renderDetail(ctx) {
    var el = ctx.el;
    var cls = store.get('classes', ctx.params.id);
    if (!cls) {
      el.innerHTML = ui.emptyState({ icon: 'calendar', title: 'Class not found', message: 'It may have been deleted.',
        action: '<a class="btn btn-primary" href="#/classes">Back to classes</a>' });
      return;
    }
    var today = u.todayISO();
    var upcoming = occurrences(cls, today, u.addDays(today, 27));
    var selected = ctx.query.date || upcoming[0] || nextOccurrence(cls) || today;

    function render() {
      cls = store.get('classes', cls.id);
      var trainer = store.get('trainers', cls.trainerId);
      var fr = fillRate(cls, 8);
      var past = occurrences(cls, u.addDays(today, -56), u.addDays(today, -1));
      var attendedTotal = u.sumBy(past, function (d) { return counts(cls.id, d).attended; });
      var noShowTotal = u.sumBy(past, function (d) { return counts(cls.id, d).noShow; });
      var showRate = attendedTotal + noShowTotal ? attendedTotal / (attendedTotal + noShowTotal) * 100 : 0;

      el.innerHTML =
        ui.pageHeader({
          title: cls.name,
          back: '/classes',
          subtitle: u.DAY_NAMES[cls.dayOfWeek] + 's · ' + u.fmtTime(cls.startTime) + '–' + u.fmtTime(endTime(cls)) + ' · ' + cls.room,
          actions: (cls.active === false ? ui.badge('Inactive', 'neutral') : '') +
            ui.button('Duplicate', { icon: 'copy', action: 'dup' }) +
            ui.button(cls.active === false ? 'Activate' : 'Deactivate', { icon: cls.active === false ? 'play' : 'pause', action: 'toggle' }) +
            ui.button('Edit', { icon: 'edit', action: 'edit' }) +
            ui.iconButton('trash', { action: 'delete', title: 'Delete class', danger: true })
        }) +
        '<div class="stat-grid">' +
        ui.statCard({ label: 'Capacity', value: cls.capacity, icon: 'users', color: classColor(cls), sub: levelLabel(cls.level) }) +
        ui.statCard({ label: 'Fill rate (8 wks)', value: u.fmtPercent(fr, 0), icon: 'pie', color: '#059669' }) +
        ui.statCard({ label: 'Show-up rate', value: attendedTotal + noShowTotal ? u.fmtPercent(showRate, 0) : '—', icon: 'checkCircle', color: '#0891b2' }) +
        ui.statCard({ label: 'Attendances (8 wks)', value: attendedTotal, icon: 'activity', color: '#7c3aed' }) +
        '</div>' +
        '<div class="detail-grid">' +
        '<div class="detail-main">' +
        ui.card('Roster', '<div id="rosterArea"></div>', {
          actions: '<select class="input input-sm" id="occSelect">' + rosterDateOptions(cls, selected) + '</select>'
        }) +
        ui.card('Attendance history', '<div id="fillChart" class="chart-box"></div>') +
        '</div>' +
        '<div class="detail-side">' +
        ui.card('Details', ui.keyValue([
          ['Category', cls.category],
          ['Trainer', trainer ? '<a href="#/trainers/' + trainer.id + '">' + u.esc(u.fullName(trainer)) + '</a>' : '<span class="muted">Unassigned</span>', true],
          ['Room', cls.room],
          ['Duration', cls.durationMin + ' minutes'],
          ['Level', levelLabel(cls.level)],
          ['Color', '<span class="class-swatch" style="background:' + classColor(cls) + '"></span>', true]
        ]) + (cls.description ? '<p class="class-desc">' + u.esc(cls.description) + '</p>' : '')) +
        ui.card('Next 4 weeks', upcomingList(cls, upcoming, selected), { flush: true }) +
        '</div></div>';

      renderRoster();
      renderChart(past);
    }

    function rosterDateOptions(c, sel) {
      var dates = u.uniq(occurrences(c, u.addDays(today, -28), u.addDays(today, 27)).concat([sel])).sort();
      return dates.map(function (d) {
        return '<option value="' + d + '"' + (d === sel ? ' selected' : '') + '>' + u.fmtDate(d, 'short') + (d === today ? ' (today)' : d < today ? ' (past)' : '') + '</option>';
      }).join('');
    }

    function upcomingList(c, dates, sel) {
      if (!dates.length) return '<p class="muted pad">' + (c.active === false ? 'Class is inactive.' : 'No upcoming sessions.') + '</p>';
      return '<div class="occ-list">' + dates.map(function (d) {
        var n = counts(c.id, d);
        return '<button type="button" class="occ-item' + (d === sel ? ' active' : '') + '" data-date="' + d + '">' +
          '<span class="occ-date"><b>' + u.fmtDate(d, 'short') + '</b><small>' + u.DAY_SHORT[u.toDate(d).getDay()] + '</small></span>' +
          '<span class="occ-bar">' + ui.progress(n.taken, c.capacity) + '</span>' +
          '<span class="occ-count">' + n.taken + '/' + c.capacity + (n.waitlist ? ' <em>+' + n.waitlist + ' wl</em>' : '') + '</span></button>';
      }).join('') + '</div>';
    }

    function renderRoster() {
      var area = el.querySelector('#rosterArea');
      var list = bookingsFor(cls.id, selected);
      var n = counts(cls.id, selected);
      var isPast = selected < today;
      var order = { attended: 0, booked: 1, 'no-show': 2, waitlist: 3, cancelled: 4 };
      list = list.slice().sort(function (a, b) {
        return (order[a.status] - order[b.status]) || String(a.createdAt).localeCompare(String(b.createdAt));
      });
      area.innerHTML =
        '<div class="roster-head">' +
        '<div class="roster-summary"><strong>' + u.fmtDate(selected, 'long') + '</strong>' +
        '<span>' + n.taken + ' of ' + cls.capacity + ' spots taken' + (n.waitlist ? ' · ' + n.waitlist + ' on waitlist' : '') + '</span>' +
        ui.progress(n.taken, cls.capacity) + '</div>' +
        '<div class="roster-actions">' +
        (!isPast ? ui.button('Book member', { icon: 'userPlus', kind: 'primary', size: 'sm', action: 'book' }) : '') +
        (list.some(function (b) { return b.status === 'booked'; }) ? ui.button('Mark all attended', { icon: 'check', size: 'sm', action: 'allAttended' }) : '') +
        '</div></div>' +
        (list.length ? '<ul class="roster">' + list.map(function (b) {
          var m = store.get('members', b.memberId);
          return '<li class="roster-row status-' + b.status + '">' +
            ui.personCell(m, m ? m.phone : '', m ? '#/members/' + m.id : null) +
            ui.statusBadge(b.status) +
            '<div class="roster-btns">' +
            (b.status === 'booked' || b.status === 'no-show' ? ui.iconButton('check', { action: 'attended', id: b.id, title: 'Mark attended' }) : '') +
            (b.status === 'booked' || b.status === 'attended' ? ui.iconButton('x', { action: 'noshow', id: b.id, title: 'Mark no-show' }) : '') +
            (b.status === 'waitlist' && spotsLeft(cls, selected) > 0 ? ui.iconButton('arrowRight', { action: 'promote', id: b.id, title: 'Move into class' }) : '') +
            (b.status !== 'cancelled' ? ui.iconButton('trash', { action: 'cancel', id: b.id, title: 'Cancel booking', danger: true }) : '') +
            '</div></li>';
        }).join('') + '</ul>' : ui.emptyState({ icon: 'users', title: 'No bookings', message: isPast ? 'Nobody booked this session.' : 'Book members into this session.' }));
    }

    function renderChart(past) {
      var box = el.querySelector('#fillChart');
      if (!box) return;
      var labels = past.map(function (d) { return u.fmtDate(d, 'short'); });
      var attended = past.map(function (d) { return counts(cls.id, d).attended; });
      var noShows = past.map(function (d) { return counts(cls.id, d).noShow; });
      var draw = function () {
        GM.charts.bar(box, {
          labels: labels, stacked: true, height: 220, legend: true,
          series: [{ name: 'Attended', values: attended, color: classColor(cls) }, { name: 'No-show', values: noShows, color: '#dc2626' }]
        });
      };
      if (!past.length) { box.innerHTML = '<div class="chart-empty">No past sessions yet</div>'; return; }
      draw();
      cleanupResize = GM.charts.autoResize(box, draw);
    }

    var cleanupResize = null;

    el.addEventListener('change', function (e) {
      if (e.target.id === 'occSelect') {
        selected = e.target.value;
        GM.router.setQuery({ date: selected });
        render();
      }
    });

    el.addEventListener('click', function (e) {
      var occ = e.target.closest('.occ-item');
      if (occ) { selected = occ.getAttribute('data-date'); GM.router.setQuery({ date: selected }); render(); return; }
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action'), id = b.getAttribute('data-id');
      switch (a) {
        case 'edit': openClassForm(cls, render); break;
        case 'dup': var copy = duplicateClass(cls); GM.router.navigate('/classes/' + copy.id); break;
        case 'toggle':
          store.update('classes', cls.id, { active: cls.active === false });
          ui.toast(cls.active === false ? 'Class activated' : 'Class deactivated', 'success');
          render(); break;
        case 'delete': deleteClass(cls, function () { GM.router.navigate('/classes'); }); break;
        case 'book': quickBook(cls, selected, render); break;
        case 'attended': setStatus(id, 'attended'); render(); break;
        case 'noshow': setStatus(id, 'no-show'); render(); break;
        case 'promote': store.update('bookings', id, { status: 'booked' }); ui.toast('Moved into class', 'success'); render(); break;
        case 'cancel':
          ui.confirm('Cancel this booking?', { okLabel: 'Cancel booking', danger: true }).then(function (ok) {
            if (!ok) return;
            var promoted = (function () { setStatus(id, 'cancelled'); return true; })();
            if (promoted) ui.toast('Booking cancelled', 'success');
            render();
          });
          break;
        case 'allAttended':
          bookingsFor(cls.id, selected).forEach(function (bk) { if (bk.status === 'booked') setStatus(bk.id, 'attended'); });
          ui.toast('All booked members marked attended', 'success');
          render(); break;
      }
    });

    render();
    return function () { if (cleanupResize) cleanupResize(); };
  }

  GM.router.register('/classes', renderList);
  GM.router.register('/classes/:id', renderDetail);
  GM.nav.add({ path: '/classes', label: 'Classes', icon: 'activity', section: 'Schedule', order: 20 });
})(window.GM);
