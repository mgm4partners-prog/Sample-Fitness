/* ==========================================================================
   GymFlow - modules/schedule.js
   Weekly timetable (days view), rooms view, day agenda and conflict review.
   Query params: view=week|rooms|agenda|conflicts, date=YYYY-MM-DD, trainer, category
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;
  var PX_PER_MIN = 1.1;

  function ops() { return GM.classOps; }

  function activeClasses(filters) {
    return store.list('classes', function (c) {
      if (c.active === false) return false;
      if (filters.trainer && c.trainerId !== filters.trainer) return false;
      if (filters.category && c.category !== filters.category) return false;
      if (filters.room && c.room !== filters.room) return false;
      return true;
    });
  }

  /* Visible hour range: settings open/close, widened to fit classes. */
  function hourRange(classes) {
    var s = store.getSettings();
    var start = u.timeToMinutes(s.openTime || '06:00');
    var end = u.timeToMinutes(s.closeTime || '22:00');
    classes.forEach(function (c) {
      var cs = u.timeToMinutes(c.startTime), ce = cs + Number(c.durationMin || 0);
      if (cs < start) start = cs;
      if (ce > end) end = ce;
    });
    start = Math.floor(start / 60) * 60;
    end = Math.ceil(end / 60) * 60;
    if (end <= start) end = start + 60;
    return { start: start, end: end };
  }

  /* Lay out overlapping blocks side by side within a column. */
  function layoutColumn(items) {
    var sorted = u.sortBy(items, function (i) { return i.start * 10000 - i.end; });
    var groups = [], current = [], groupEnd = -1;
    sorted.forEach(function (it) {
      if (it.start >= groupEnd && current.length) { groups.push(current); current = []; groupEnd = -1; }
      current.push(it);
      groupEnd = Math.max(groupEnd, it.end);
    });
    if (current.length) groups.push(current);
    groups.forEach(function (g) {
      var lanes = [];
      g.forEach(function (it) {
        var lane = 0;
        while (lanes[lane] !== undefined && lanes[lane] > it.start) lane++;
        lanes[lane] = it.end;
        it.lane = lane;
      });
      g.forEach(function (it) { it.lanes = lanes.length; });
    });
    return sorted;
  }

  function blockHTML(it, range, conflictMap, today) {
    var c = it.cls;
    var top = (it.start - range.start) * PX_PER_MIN;
    var height = Math.max(22, (it.end - it.start) * PX_PER_MIN - 2);
    var width = 100 / it.lanes;
    var n = ops().counts(c.id, it.date);
    var full = n.taken >= c.capacity;
    var past = it.date < today;
    var color = ops().classColor(c);
    return '<button type="button" class="tt-block' + (past ? ' past' : '') + (conflictMap[c.id] ? ' conflict' : '') + '" data-class="' + c.id + '" data-date="' + it.date + '" ' +
      'style="top:' + top + 'px;height:' + height + 'px;left:calc(' + (width * it.lane) + '% + 2px);width:calc(' + width + '% - 4px);' +
      'border-left-color:' + color + ';background:' + u.hexToRgba(color, 0.14) + '">' +
      '<span class="tt-title">' + u.esc(c.name) + '</span>' +
      '<span class="tt-meta">' + u.fmtTime(c.startTime) + ' · ' + u.esc(it.secondary) + '</span>' +
      (height > 50 ? '<span class="tt-count' + (full ? ' full' : '') + '">' + icon('users', 11) + ' ' + n.taken + '/' + c.capacity + (n.waitlist ? ' +' + n.waitlist : '') + '</span>' : '') +
      (conflictMap[c.id] ? '<span class="tt-warn" title="Overlaps another class">' + icon('alert', 12) + '</span>' : '') +
      '</button>';
  }

  function timeGutter(range) {
    var out = '<div class="tt-gutter" style="height:' + ((range.end - range.start) * PX_PER_MIN) + 'px">';
    for (var m = range.start; m < range.end; m += 60) {
      out += '<span style="top:' + ((m - range.start) * PX_PER_MIN) + 'px">' + u.fmtTime(u.minutesToTime(m)).replace(':00', '') + '</span>';
    }
    return out + '</div>';
  }

  function gridLines(range) {
    var out = '';
    for (var m = range.start; m < range.end; m += 30) {
      out += '<div class="tt-line' + (m % 60 ? ' half' : '') + '" style="top:' + ((m - range.start) * PX_PER_MIN) + 'px"></div>';
    }
    return out;
  }

  function nowLine(range) {
    var now = new Date();
    var m = now.getHours() * 60 + now.getMinutes();
    if (m < range.start || m > range.end) return '';
    return '<div class="tt-now" style="top:' + ((m - range.start) * PX_PER_MIN) + 'px"><span></span></div>';
  }

  /* ================================================================ page */
  function render(ctx) {
    var el = ctx.el;
    var s = store.getSettings();
    var q = ctx.query;
    var state = {
      view: q.view || 'week',
      date: q.date || u.todayISO(),
      trainer: q.trainer || '',
      category: q.category || '',
      room: q.room || ''
    };
    var timer = null;

    function sync() { GM.router.setQuery(state); }

    function draw() {
      var weekStart = u.startOfWeek(state.date, s.weekStartsOn);
      var weekEnd = u.addDays(weekStart, 6);
      var rangeLabel = state.view === 'week' ? u.fmtDate(weekStart, 'short') + ' – ' + u.fmtDate(weekEnd) : u.fmtDate(state.date, 'long');
      var conflictCount = ops().conflicts().length;

      el.innerHTML =
        ui.pageHeader({
          title: 'Schedule',
          subtitle: 'Weekly class timetable',
          actions: ui.button('Print', { icon: 'printer', action: 'print' }) +
            ui.button('New class', { icon: 'plus', kind: 'primary', action: 'newClass' })
        }) +
        '<div class="schedule-toolbar">' +
        '<div class="date-nav">' +
        '<button class="icon-btn" data-action="prev" aria-label="Previous">' + icon('chevronLeft') + '</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="today">Today</button>' +
        '<button class="icon-btn" data-action="next" aria-label="Next">' + icon('chevronRight') + '</button>' +
        '<strong class="date-label">' + u.esc(rangeLabel) + '</strong>' +
        '<input type="date" class="input input-sm" id="jumpDate" value="' + state.date + '" aria-label="Jump to date">' +
        '</div>' +
        ui.segmented('view', [
          { value: 'week', label: 'Week', icon: 'columns' },
          { value: 'rooms', label: 'Rooms', icon: 'grid' },
          { value: 'agenda', label: 'Agenda', icon: 'list' },
          { value: 'conflicts', label: 'Conflicts' + (conflictCount ? ' (' + conflictCount + ')' : ''), icon: 'alert' }
        ], state.view) +
        '</div>' +
        '<div class="filter-bar">' +
        ui.filterSelect('trainer', 'All trainers', ui.trainerOptions(), state.trainer) +
        ui.filterSelect('category', 'All categories', s.classCategories, state.category) +
        (state.view !== 'rooms' ? ui.filterSelect('room', 'All rooms', s.rooms, state.room) : '') +
        '<span class="spacer"></span><div class="cat-legend">' + legendHTML() + '</div>' +
        '</div>' +
        '<div id="scheduleBody" class="schedule-body view-' + state.view + '"></div>';

      var body = el.querySelector('#scheduleBody');
      if (state.view === 'week') drawWeek(body, weekStart);
      else if (state.view === 'rooms') drawRooms(body);
      else if (state.view === 'agenda') drawAgenda(body);
      else drawConflicts(body);

      bindToolbar();
      var scroller = body.querySelector('.tt-scroll');
      if (scroller) {
        var now = body.querySelector('.tt-now');
        if (now) scroller.scrollTop = Math.max(0, now.offsetTop - 120);
      }
    }

    function legendHTML() {
      var cats = u.uniq(activeClasses({}).map(function (c) { return c.category; })).filter(Boolean);
      return cats.slice(0, 8).map(function (cat) {
        var sample = store.list('classes', function (c) { return c.category === cat && c.active !== false; })[0];
        return '<span class="legend-item"><i style="background:' + ops().classColor(sample) + '"></i>' + u.esc(cat) + '</span>';
      }).join('');
    }

    /* ----------------------------------------------------- week view */
    function drawWeek(body, weekStart) {
      var classes = activeClasses(state);
      var range = hourRange(classes);
      var today = u.todayISO();
      var conflictMap = ops().conflictIds();
      var days = u.range(7).map(function (i) { return u.addDays(weekStart, i); });
      var height = (range.end - range.start) * PX_PER_MIN;

      var head = '<div class="tt-head"><div class="tt-corner"></div>' + days.map(function (d) {
        var iso = u.isoDate(d);
        var dayClasses = classes.filter(function (c) { return Number(c.dayOfWeek) === d.getDay(); });
        var booked = u.sumBy(dayClasses, function (c) { return ops().counts(c.id, iso).taken; });
        return '<button type="button" class="tt-day-head' + (iso === today ? ' today' : '') + '" data-day="' + iso + '">' +
          '<span>' + u.DAY_SHORT[d.getDay()] + '</span><b>' + d.getDate() + '</b>' +
          '<small>' + dayClasses.length + ' classes · ' + booked + ' booked</small></button>';
      }).join('') + '</div>';

      var cols = days.map(function (d) {
        var iso = u.isoDate(d);
        var items = classes.filter(function (c) { return Number(c.dayOfWeek) === d.getDay(); }).map(function (c) {
          var st = u.timeToMinutes(c.startTime);
          return { cls: c, date: iso, start: st, end: st + Number(c.durationMin || 0), secondary: c.room };
        });
        layoutColumn(items);
        return '<div class="tt-col' + (iso === today ? ' today' : '') + '" style="height:' + height + 'px">' + gridLines(range) +
          (iso === today ? nowLine(range) : '') +
          items.map(function (it) { return blockHTML(it, range, conflictMap, today); }).join('') + '</div>';
      }).join('');

      body.innerHTML = '<div class="timetable">' + head + '<div class="tt-scroll"><div class="tt-grid">' + timeGutter(range) + cols + '</div></div></div>' +
        (classes.length ? '' : '<p class="muted pad">No classes match the current filters.</p>');
    }

    /* ---------------------------------------------------- rooms view */
    function drawRooms(body) {
      var d = u.toDate(state.date);
      var iso = u.isoDate(d);
      var today = u.todayISO();
      var classes = activeClasses({ trainer: state.trainer, category: state.category }).filter(function (c) { return Number(c.dayOfWeek) === d.getDay(); });
      var rooms = u.uniq(s.rooms.concat(classes.map(function (c) { return c.room; }))).filter(Boolean);
      var range = hourRange(classes);
      var conflictMap = ops().conflictIds();
      var height = (range.end - range.start) * PX_PER_MIN;

      var head = '<div class="tt-head"><div class="tt-corner"></div>' + rooms.map(function (r) {
        var n = classes.filter(function (c) { return c.room === r; }).length;
        return '<div class="tt-day-head static"><span>' + u.esc(r) + '</span><small>' + n + ' classes</small></div>';
      }).join('') + '</div>';
      var cols = rooms.map(function (r) {
        var items = classes.filter(function (c) { return c.room === r; }).map(function (c) {
          var st = u.timeToMinutes(c.startTime);
          return { cls: c, date: iso, start: st, end: st + Number(c.durationMin || 0), secondary: store.trainerName(c.trainerId) };
        });
        layoutColumn(items);
        return '<div class="tt-col' + (iso === today ? ' today' : '') + '" style="height:' + height + 'px">' + gridLines(range) +
          (iso === today ? nowLine(range) : '') +
          items.map(function (it) { return blockHTML(it, range, conflictMap, today); }).join('') + '</div>';
      }).join('');
      body.innerHTML = '<div class="timetable rooms" style="--cols:' + rooms.length + '">' + head + '<div class="tt-scroll"><div class="tt-grid">' + timeGutter(range) + cols + '</div></div></div>';
    }

    /* --------------------------------------------------- agenda view */
    function drawAgenda(body) {
      var d = u.toDate(state.date);
      var iso = u.isoDate(d);
      var classes = u.sortBy(activeClasses(state).filter(function (c) { return Number(c.dayOfWeek) === d.getDay(); }), function (c) { return u.timeToMinutes(c.startTime); });
      var pts = u.sortBy(store.list('ptSessions', function (p) {
        return p.date === iso && p.status !== 'cancelled' && (!state.trainer || p.trainerId === state.trainer);
      }), 'time');
      var nowMin = new Date().getHours() * 60 + new Date().getMinutes();
      var isToday = iso === u.todayISO();

      var items = classes.map(function (c) { return { kind: 'class', time: c.startTime, cls: c }; })
        .concat(pts.map(function (p) { return { kind: 'pt', time: p.time, pt: p }; }));
      items = u.sortBy(items, function (i) { return u.timeToMinutes(i.time); });

      if (!items.length) {
        body.innerHTML = ui.emptyState({ icon: 'calendar', title: 'Nothing scheduled', message: 'No classes or PT sessions on ' + u.fmtDate(iso, 'long') + '.' });
        return;
      }
      body.innerHTML = '<ol class="agenda">' + items.map(function (it) {
        if (it.kind === 'pt') {
          var p = it.pt;
          var pend = u.timeToMinutes(p.time) + Number(p.durationMin || 0);
          return '<li class="agenda-item pt' + (isToday && pend < nowMin ? ' past' : '') + '">' +
            '<div class="agenda-time"><b>' + u.fmtTime(p.time) + '</b><small>' + p.durationMin + ' min</small></div>' +
            '<div class="agenda-card" style="border-left-color:#7c3aed"><div><strong>PT session</strong> ' + ui.statusBadge(p.status) +
            '<div class="muted small">' + u.esc(store.trainerName(p.trainerId)) + ' with ' + u.esc(store.memberName(p.memberId)) + '</div></div>' +
            '<a class="btn btn-ghost btn-sm" href="#/pt">Open</a></div></li>';
        }
        var c = it.cls;
        var n = ops().counts(c.id, iso);
        var st = u.timeToMinutes(c.startTime), en = st + Number(c.durationMin || 0);
        var live = isToday && nowMin >= st && nowMin < en;
        var past = iso < u.todayISO() || (isToday && en < nowMin);
        return '<li class="agenda-item' + (past ? ' past' : '') + (live ? ' live' : '') + '">' +
          '<div class="agenda-time"><b>' + u.fmtTime(c.startTime) + '</b><small>' + u.fmtTime(ops().endTime(c)) + '</small></div>' +
          '<div class="agenda-card" style="border-left-color:' + ops().classColor(c) + '">' +
          '<div class="agenda-info"><strong>' + u.esc(c.name) + '</strong>' + (live ? ' ' + ui.badge('In progress', 'success') : '') +
          '<div class="muted small">' + u.esc(c.room) + ' · ' + u.esc(store.trainerName(c.trainerId)) + ' · ' + u.esc(c.category) + '</div>' +
          '<div class="agenda-cap">' + ui.progress(n.taken, c.capacity) + '<span>' + n.taken + '/' + c.capacity + (n.waitlist ? ' · ' + n.waitlist + ' waitlist' : '') + '</span></div></div>' +
          '<div class="agenda-btns">' +
          (!past ? ui.button('Book', { icon: 'userPlus', size: 'sm', action: 'book', id: c.id }) : '') +
          '<a class="btn btn-ghost btn-sm" href="#/classes/' + c.id + '?date=' + iso + '">Roster</a></div></div></li>';
      }).join('') + '</ol>';
    }

    /* ------------------------------------------------ conflicts view */
    function drawConflicts(body) {
      var list = ops().conflicts();
      if (!list.length) {
        body.innerHTML = ui.emptyState({ icon: 'checkCircle', title: 'No conflicts', message: 'No active classes overlap in the same room or with the same trainer.' });
        return;
      }
      body.innerHTML = '<div class="conflict-list">' + list.map(function (c) {
        return '<div class="conflict-item">' +
          '<span class="conflict-type">' + icon(c.type === 'room' ? 'home' : 'user', 16) + (c.type === 'room' ? 'Room' : 'Trainer') + '</span>' +
          '<div class="conflict-body"><strong>' + u.esc(c.label) + '</strong> · ' + u.DAY_NAMES[c.a.dayOfWeek] +
          '<div class="conflict-pair">' + pairHTML(c.a) + '<span class="vs">overlaps</span>' + pairHTML(c.b) + '</div></div></div>';
      }).join('') + '</div>';
    }

    function pairHTML(c) {
      return '<a class="conflict-class" href="#/classes/' + c.id + '" style="border-left-color:' + ops().classColor(c) + '"><b>' + u.esc(c.name) + '</b><small>' +
        u.fmtTime(c.startTime) + '–' + u.fmtTime(ops().endTime(c)) + ' · ' + u.esc(c.room) + ' · ' + u.esc(store.trainerName(c.trainerId)) + '</small></a>';
    }

    /* ------------------------------------------------------ popover */
    function openOccurrence(classId, date) {
      var c = store.get('classes', classId);
      if (!c) return;
      var bodyEl = u.createEl('div', { class: 'occ-pop' });
      function fill() {
        var n = ops().counts(c.id, date);
        var list = ops().bookingsFor(c.id, date).filter(function (b) { return b.status !== 'cancelled'; });
        var past = date < u.todayISO();
        bodyEl.innerHTML =
          '<div class="occ-pop-head" style="border-left-color:' + ops().classColor(c) + '">' +
          '<div><b>' + u.fmtDate(date, 'long') + '</b><div class="muted small">' + u.fmtTime(c.startTime) + '–' + u.fmtTime(ops().endTime(c)) + ' · ' +
          u.esc(c.room) + ' · ' + u.esc(store.trainerName(c.trainerId)) + '</div></div>' +
          '<div class="occ-pop-cap"><b>' + n.taken + '/' + c.capacity + '</b><small>' + (n.waitlist ? n.waitlist + ' waitlist' : ops().spotsLeft(c, date) + ' left') + '</small></div></div>' +
          ui.progress(n.taken, c.capacity) +
          (list.length ? '<ul class="occ-pop-list">' + list.slice(0, 12).map(function (b) {
            var m = store.get('members', b.memberId);
            return '<li>' + ui.personCell(m) + ui.statusBadge(b.status) + '</li>';
          }).join('') + (list.length > 12 ? '<li class="muted">+' + (list.length - 12) + ' more</li>' : '') + '</ul>' : '<p class="muted">No bookings yet.</p>') +
          (past ? '<p class="muted small">This session has already taken place.</p>' : '');
      }
      fill();
      var date0 = date;
      ui.modal({
        title: c.name,
        body: bodyEl,
        size: 'sm',
        actions: [
          { label: 'Open roster', kind: 'ghost', onClick: function (close) { close(); GM.router.navigate('/classes/' + c.id, { date: date0 }); } },
          date0 >= u.todayISO() ? { label: 'Quick book', kind: 'primary', icon: 'userPlus', onClick: function () { ops().quickBook(c, date0, function () { fill(); draw(); }); } } : null
        ].filter(Boolean)
      });
    }

    /* ------------------------------------------------------- events */
    function bindToolbar() {
      ui.bindSegmented(el, 'view', function (v) { state.view = v; sync(); draw(); });
      u.$$('[data-filter]', el).forEach(function (sel) {
        sel.addEventListener('change', function () { state[sel.getAttribute('data-filter')] = sel.value; sync(); draw(); });
      });
      var jump = el.querySelector('#jumpDate');
      if (jump) jump.addEventListener('change', function () { if (jump.value) { state.date = jump.value; sync(); draw(); } });
    }

    el.addEventListener('click', function (e) {
      var blk = e.target.closest('.tt-block');
      if (blk) { openOccurrence(blk.getAttribute('data-class'), blk.getAttribute('data-date')); return; }
      var dh = e.target.closest('.tt-day-head[data-day]');
      if (dh) { state.date = dh.getAttribute('data-day'); state.view = 'agenda'; sync(); draw(); return; }
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      var step = state.view === 'week' ? 7 : 1;
      if (a === 'prev') { state.date = u.isoDate(u.addDays(state.date, -step)); sync(); draw(); }
      if (a === 'next') { state.date = u.isoDate(u.addDays(state.date, step)); sync(); draw(); }
      if (a === 'today') { state.date = u.todayISO(); sync(); draw(); }
      if (a === 'print') window.print();
      if (a === 'newClass') ops().openClassForm(null, draw);
      if (a === 'book') {
        var cls = store.get('classes', b.getAttribute('data-id'));
        if (cls) ops().quickBook(cls, u.isoDate(state.date), draw);
      }
    });

    draw();
    // Keep the "now" line moving.
    timer = setInterval(function () {
      var line = el.querySelector('.tt-now');
      if (!line) return;
      var range = { start: 0 };
      var col = line.parentNode;
      var first = col && col.parentNode ? col.parentNode.querySelector('.tt-gutter span') : null;
      if (!first) return;
      // Recompute from gutter label offset: first label sits at range.start.
      var startLabel = first.textContent;
      var m = parseLabel(startLabel);
      if (m === null) return;
      range.start = m;
      var now = new Date();
      line.style.top = ((now.getHours() * 60 + now.getMinutes() - range.start) * PX_PER_MIN) + 'px';
    }, 60000);

    return function () { clearInterval(timer); };
  }

  /* Parse labels like "6 AM" / "12 PM" back to minutes. */
  function parseLabel(label) {
    var m = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i.exec(String(label).trim());
    if (!m) return null;
    var h = +m[1] % 12;
    if (m[3].toUpperCase() === 'PM') h += 12;
    return h * 60 + (+m[2] || 0);
  }

  GM.router.register('/schedule', render);
  GM.nav.add({ path: '/schedule', label: 'Schedule', icon: 'calendar', section: 'Schedule', order: 10 });
})(window.GM);
