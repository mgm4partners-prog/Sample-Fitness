/* ==========================================================================
   GymFlow - modules/calendar.js
   Month calendar aggregating classes, PT sessions, staff shifts, tasks,
   equipment service dates and invoice due dates, with toggleable layers
   and a day agenda side panel.

   URL: #/calendar?month=YYYY-MM&day=YYYY-MM-DD
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  GM.nav.add({ path: '/calendar', label: 'Calendar', icon: 'calendar', section: 'Schedule', order: 40 });

  var LAYERS = [
    { id: 'classes', label: 'Classes', color: '#4f46e5', icon: 'activity' },
    { id: 'pt', label: 'PT sessions', color: '#059669', icon: 'target' },
    { id: 'shifts', label: 'Staff shifts', color: '#0891b2', icon: 'briefcase' },
    { id: 'tasks', label: 'Tasks', color: '#d97706', icon: 'clipboard' },
    { id: 'equipment', label: 'Equipment service', color: '#7c3aed', icon: 'tool' },
    { id: 'invoices', label: 'Invoices due', color: '#dc2626', icon: 'file' }
  ];
  var LAYER_KEY = 'gymflow.calendar.layers';

  function loadLayers() {
    var on = {};
    LAYERS.forEach(function (l) { on[l.id] = l.id !== 'shifts'; });
    try {
      var saved = JSON.parse(localStorage.getItem(LAYER_KEY) || 'null');
      if (saved && typeof saved === 'object') Object.keys(saved).forEach(function (k) { if (k in on) on[k] = !!saved[k]; });
    } catch (e) { /* ignore */ }
    return on;
  }

  function saveLayers(on) {
    try { localStorage.setItem(LAYER_KEY, JSON.stringify(on)); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------ events */
  /* Collect events between two ISO dates keyed by ISO date. */
  function collectEvents(fromISO, toISO, layers) {
    var map = {};
    function add(date, ev) {
      if (!date || date < fromISO || date > toISO) return;
      (map[date] = map[date] || []).push(ev);
    }

    if (layers.classes) {
      var classes = store.list('classes', function (c) { return c.active !== false; });
      var bookingCounts = u.countBy(store.list('bookings', function (b) {
        return b.date >= fromISO && b.date <= toISO && (b.status === 'booked' || b.status === 'attended');
      }), function (b) { return b.classId + '|' + b.date; });
      u.dateRange(fromISO, toISO).forEach(function (d) {
        var dow = u.toDate(d).getDay();
        classes.forEach(function (c) {
          if (+c.dayOfWeek !== dow) return;
          add(d, {
            layer: 'classes', time: c.startTime, end: u.minutesToTime(u.timeToMinutes(c.startTime) + (Number(c.durationMin) || 60)),
            title: c.name, sub: store.trainerName(c.trainerId) + ' · ' + (c.room || ''),
            color: c.color || '#4f46e5', href: '#/classes/' + c.id + '?date=' + d,
            meta: (bookingCounts[c.id + '|' + d] || 0) + '/' + (c.capacity || 0) + ' booked'
          });
        });
      });
    }

    if (layers.pt) {
      store.all('ptSessions').forEach(function (p) {
        if (p.status === 'cancelled') return;
        add(p.date, {
          layer: 'pt', time: p.time, end: p.time ? u.minutesToTime(u.timeToMinutes(p.time) + (Number(p.durationMin) || 60)) : '',
          title: 'PT: ' + store.memberName(p.memberId), sub: 'with ' + store.trainerName(p.trainerId),
          href: '#/pt', meta: u.titleCase(p.status), status: p.status
        });
      });
    }

    if (layers.shifts) {
      store.all('shifts').forEach(function (s) {
        var staff = store.get('staff', s.staffId);
        add(s.date, {
          layer: 'shifts', time: s.start, end: s.end,
          title: (staff ? u.fullName(staff) : 'Staff') + (s.area ? ' · ' + s.area : ''),
          sub: staff ? staff.role : '', href: '#/staff', color: staff && staff.color
        });
      });
    }

    if (layers.tasks) {
      store.all('tasks').forEach(function (t) {
        if (!t.dueDate) return;
        add(t.dueDate, {
          layer: 'tasks', title: t.title, sub: t.priority ? u.titleCase(t.priority) + ' priority' : '',
          done: !!t.done, taskId: t.id, href: '#/tasks'
        });
      });
    }

    if (layers.equipment) {
      store.all('equipment').forEach(function (e) {
        if (e.status === 'retired' || !e.nextService) return;
        add(e.nextService, {
          layer: 'equipment', title: 'Service: ' + e.name, sub: e.location || '', href: '#/equipment',
          meta: u.titleCase(e.status)
        });
      });
    }

    if (layers.invoices) {
      store.all('invoices').forEach(function (inv) {
        if (inv.status === 'paid' || inv.status === 'void' || !inv.dueDate) return;
        var t = store.invoiceTotals(inv);
        add(inv.dueDate, {
          layer: 'invoices', title: inv.number + ' due', sub: store.memberName(inv.memberId),
          href: '#/invoices/' + inv.id, meta: u.fmtMoney(t.balance), status: inv.status
        });
      });
    }

    Object.keys(map).forEach(function (k) {
      map[k] = u.sortBy(map[k], function (e) { return (e.time || '00:00') + LAYERS.map(function (l) { return l.id; }).indexOf(e.layer); });
    });
    return map;
  }

  function layerOf(id) { return LAYERS.filter(function (l) { return l.id === id; })[0] || LAYERS[0]; }

  /* ------------------------------------------------------------ render */
  function render(ctx) {
    var el = ctx.el;
    var today = u.todayISO();
    var month = /^\d{4}-\d{2}$/.test(ctx.query.month || '') ? ctx.query.month : today.slice(0, 7);
    var selected = /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.day || '') ? ctx.query.day : (month === today.slice(0, 7) ? today : month + '-01');
    var layers = loadLayers();
    var weekStart = store.getSettings().weekStartsOn === 0 ? 0 : 1;

    el.classList.add('calendar-page');
    el.innerHTML =
      ui.pageHeader({
        title: 'Calendar',
        subtitle: 'Everything happening at the gym, in one place',
        actions: ui.button('Add task', { icon: 'plus', action: 'add-task', kind: 'primary' })
      }) +
      '<div class="cal-toolbar">' +
      '<div class="cal-nav">' +
      '<button class="icon-btn" data-action="prev" aria-label="Previous month">' + icon('chevronLeft') + '</button>' +
      '<h2 class="cal-month" data-slot="title"></h2>' +
      '<button class="icon-btn" data-action="next" aria-label="Next month">' + icon('chevronRight') + '</button>' +
      '<button class="btn btn-sm btn-secondary" data-action="today">Today</button>' +
      '<input type="month" class="input input-sm" data-month aria-label="Jump to month">' +
      '</div>' +
      '<div class="cal-layers" data-slot="layers"></div>' +
      '</div>' +
      '<div class="cal-layout">' +
      '<div class="cal-grid-wrap"><div class="cal-grid" data-slot="grid" role="grid"></div></div>' +
      '<aside class="cal-agenda card" data-slot="agenda" aria-live="polite"></aside>' +
      '</div>';

    var gridEl = el.querySelector('[data-slot="grid"]');
    var agendaEl = el.querySelector('[data-slot="agenda"]');
    var events = {};

    function monthStart() { return u.toDate(month + '-01'); }

    function renderLayers() {
      el.querySelector('[data-slot="layers"]').innerHTML = LAYERS.map(function (l) {
        return '<label class="layer-chip' + (layers[l.id] ? ' on' : '') + '" style="--chip:' + l.color + '">' +
          '<input type="checkbox" data-layer="' + l.id + '"' + (layers[l.id] ? ' checked' : '') + '>' +
          '<i></i>' + u.esc(l.label) + '</label>';
      }).join('');
    }

    function renderGrid() {
      var ms = monthStart();
      var gridStart = u.startOfWeek(ms, weekStart);
      var me = u.endOfMonth(ms);
      var gridEnd = u.addDays(u.startOfWeek(me, weekStart), 6);
      var fromISO = u.isoDate(gridStart), toISO = u.isoDate(gridEnd);
      events = collectEvents(fromISO, toISO, layers);
      el.querySelector('[data-slot="title"]').textContent = u.fmtDate(ms, 'month');
      el.querySelector('[data-month]').value = month;

      var dayNames = u.range(7).map(function (i) { return u.DAY_SHORT[(i + weekStart) % 7]; });
      var html = '<div class="cal-head">' + dayNames.map(function (d) { return '<div class="cal-dow">' + d + '</div>'; }).join('') + '</div><div class="cal-body">';
      u.dateRange(gridStart, gridEnd).forEach(function (d) {
        var list = events[d] || [];
        var inMonth = d.slice(0, 7) === month;
        var cls = 'cal-day' + (inMonth ? '' : ' other-month') + (d === today ? ' today' : '') + (d === selected ? ' selected' : '') +
          (u.toDate(d).getDay() === 0 || u.toDate(d).getDay() === 6 ? ' weekend' : '');
        var counts = u.countBy(list, 'layer');
        var visible = list.slice(0, 3);
        html += '<div class="' + cls + '" role="gridcell" tabindex="0" data-day="' + d + '" aria-label="' + u.esc(u.fmtDate(d, 'long') + ', ' + list.length + ' events') + '">' +
          '<div class="cal-date"><span>' + u.toDate(d).getDate() + '</span>' +
          (list.length ? '<span class="cal-dots">' + Object.keys(counts).map(function (k) {
            return '<i style="background:' + layerOf(k).color + '" title="' + u.esc(layerOf(k).label + ': ' + counts[k]) + '"></i>';
          }).join('') + '</span>' : '') + '</div>' +
          '<div class="cal-events">' + visible.map(function (ev) {
            return '<div class="cal-ev' + (ev.done ? ' done' : '') + '" style="--ev:' + (ev.color || layerOf(ev.layer).color) + '">' +
              (ev.time ? '<time>' + u.esc(compactTime(ev.time)) + '</time>' : '') + '<span>' + u.esc(ev.title) + '</span></div>';
          }).join('') +
          (list.length > 3 ? '<div class="cal-more">+' + (list.length - 3) + ' more</div>' : '') + '</div></div>';
      });
      html += '</div>';
      gridEl.innerHTML = html;
    }

    function compactTime(t) {
      var m = u.timeToMinutes(t), h = Math.floor(m / 60), mm = m % 60;
      return (h % 12 || 12) + (mm ? ':' + u.pad(mm) : '') + (h < 12 ? 'a' : 'p');
    }

    function renderAgenda() {
      var list = events[selected] || collectEvents(selected, selected, layers)[selected] || [];
      var grouped = u.groupBy(list, 'layer');
      var summary = LAYERS.filter(function (l) { return grouped[l.id]; }).map(function (l) {
        return '<span class="agenda-pill" style="--chip:' + l.color + '">' + grouped[l.id].length + ' ' + u.esc(l.label.toLowerCase()) + '</span>';
      }).join('');
      var diff = u.diffDays(selected, today);
      var rel = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : (diff > 0 ? 'In ' + diff + ' days' : Math.abs(diff) + ' days ago');
      agendaEl.innerHTML =
        '<div class="card-header"><div><h3 class="card-title">' + u.esc(u.fmtDate(selected, 'long')) + '</h3><small class="muted">' + rel + '</small></div>' +
        '<div class="card-actions">' + ui.iconButton('plus', { action: 'add-task-day', title: 'Add task on this day' }) +
        '<span class="agenda-close">' + ui.iconButton('x', { action: 'close-agenda', title: 'Close agenda' }) + '</span></div></div>' +
        '<div class="card-body">' +
        (summary ? '<div class="agenda-summary">' + summary + '</div>' : '') +
        (list.length ? '<ul class="agenda-list">' + list.map(function (ev) {
          var layer = layerOf(ev.layer);
          return '<li class="agenda-item' + (ev.done ? ' done' : '') + '" style="--ev:' + (ev.color || layer.color) + '">' +
            '<div class="agenda-time">' + (ev.time ? u.esc(u.fmtTime(ev.time)) + (ev.end ? '<small>' + u.esc(u.fmtTime(ev.end)) + '</small>' : '') : '<small>All day</small>') + '</div>' +
            '<div class="agenda-body">' +
            (ev.layer === 'tasks'
              ? '<label class="checkbox"><input type="checkbox" data-task="' + ev.taskId + '"' + (ev.done ? ' checked' : '') + '><span><b>' + u.esc(ev.title) + '</b></span></label>'
              : '<a href="' + ev.href + '"><b>' + u.esc(ev.title) + '</b></a>') +
            (ev.sub ? '<small>' + u.esc(ev.sub) + '</small>' : '') +
            '<div class="agenda-meta">' + icon(layer.icon, 12) + '<span>' + u.esc(layer.label) + '</span>' + (ev.meta ? '<span>· ' + u.esc(ev.meta) + '</span>' : '') + '</div>' +
            '</div></li>';
        }).join('') + '</ul>' : ui.emptyState({ icon: 'calendar', title: 'Nothing scheduled', message: 'No events on this day for the selected layers.' })) +
        '</div>';
    }

    function setSelected(d) {
      selected = d;
      u.$$('.cal-day', gridEl).forEach(function (c) { c.classList.toggle('selected', c.getAttribute('data-day') === d); });
      renderAgenda();
      GM.router.setQuery({ month: month, day: d });
      document.body.classList.add('cal-agenda-open');
    }

    function setMonth(m, day) {
      month = m;
      selected = day || (m === today.slice(0, 7) ? today : m + '-01');
      GM.router.setQuery({ month: month, day: selected });
      renderGrid();
      renderAgenda();
    }

    function shiftMonth(n) {
      var d = u.addMonths(monthStart(), n);
      setMonth(u.monthKey(d));
    }

    function addTask(date) {
      ui.formModal({
        title: 'New task',
        fields: [
          { name: 'title', label: 'Title', required: true },
          { name: 'dueDate', label: 'Due date', type: 'date', col: 'half', required: true },
          { name: 'priority', label: 'Priority', type: 'select', col: 'half', options: ['low', 'normal', 'high'], required: true },
          { name: 'assignedTo', label: 'Assign to', type: 'select', options: ui.staffOptions() }
        ],
        values: { dueDate: date || selected, priority: 'normal' },
        onSubmit: function (v) {
          store.insert('tasks', Object.assign({ done: false }, v));
          ui.toast('Task added', 'success');
          if (!layers.tasks) { layers.tasks = true; saveLayers(layers); renderLayers(); }
          renderGrid(); renderAgenda();
        }
      });
    }

    renderLayers();
    renderGrid();
    renderAgenda();

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (b) {
        var a = b.getAttribute('data-action');
        if (a === 'prev') shiftMonth(-1);
        else if (a === 'next') shiftMonth(1);
        else if (a === 'today') setMonth(today.slice(0, 7), today);
        else if (a === 'add-task') addTask(selected);
        else if (a === 'add-task-day') addTask(selected);
        else if (a === 'close-agenda') document.body.classList.remove('cal-agenda-open');
        return;
      }
      var day = e.target.closest('.cal-day');
      if (day) {
        var d = day.getAttribute('data-day');
        if (d.slice(0, 7) !== month) setMonth(d.slice(0, 7), d);
        else setSelected(d);
      }
    });

    el.addEventListener('dblclick', function (e) {
      var day = e.target.closest('.cal-day');
      if (day) addTask(day.getAttribute('data-day'));
    });

    el.addEventListener('change', function (e) {
      var t = e.target;
      if (t.matches('[data-layer]')) {
        layers[t.getAttribute('data-layer')] = t.checked;
        saveLayers(layers);
        renderLayers(); renderGrid(); renderAgenda();
      } else if (t.matches('[data-month]') && t.value) {
        setMonth(t.value);
      } else if (t.matches('[data-task]')) {
        store.update('tasks', t.getAttribute('data-task'), { done: t.checked });
        renderGrid(); renderAgenda();
      }
    });

    gridEl.addEventListener('keydown', function (e) {
      var cell = e.target.closest('.cal-day');
      if (!cell) return;
      var d = cell.getAttribute('data-day');
      var delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(d); return; }
      if (!delta) return;
      e.preventDefault();
      var next = u.isoDate(u.addDays(d, delta));
      if (next.slice(0, 7) !== month) setMonth(next.slice(0, 7), next);
      else setSelected(next);
      var target = gridEl.querySelector('[data-day="' + next + '"]');
      if (target) target.focus();
    });

    function onKey(e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.querySelector('.modal-backdrop')) return;
      if (e.key === 'PageUp' || (e.key === '[')) { e.preventDefault(); shiftMonth(-1); }
      if (e.key === 'PageDown' || (e.key === ']')) { e.preventDefault(); shiftMonth(1); }
      if (e.key === 't') setMonth(today.slice(0, 7), today);
    }
    document.addEventListener('keydown', onKey);

    var pending = false;
    var unsub = store.subscribe(function (evt) {
      if (evt.collection === 'activity' || evt.collection === 'notifications' || pending) return;
      pending = true;
      setTimeout(function () { pending = false; if (document.body.contains(gridEl)) { renderGrid(); renderAgenda(); } }, 100);
    });

    return function () {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('cal-agenda-open');
      unsub();
    };
  }

  GM.router.register('/calendar', render);
  GM.calendar = { collectEvents: collectEvents, LAYERS: LAYERS };
})(window.GM);
