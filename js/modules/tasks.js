/* ==========================================================================
   GymFlow - modules/tasks.js
   Team to-do list: priorities, due dates, assignees, quick add,
   due-bucket grouping and filters.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var PRIORITIES = [
    { value: 'high', label: 'High', color: '#dc2626', weight: 0 },
    { value: 'medium', label: 'Medium', color: '#d97706', weight: 1 },
    { value: 'low', label: 'Low', color: '#059669', weight: 2 }
  ];
  var PRIORITY = u.indexBy(PRIORITIES, 'value');
  var BUCKETS = [
    { key: 'overdue', label: 'Overdue', icon: 'alert' },
    { key: 'today', label: 'Today', icon: 'clock' },
    { key: 'tomorrow', label: 'Tomorrow', icon: 'calendar' },
    { key: 'week', label: 'This week', icon: 'calendar' },
    { key: 'later', label: 'Later', icon: 'calendar' },
    { key: 'nodate', label: 'No due date', icon: 'inbox' },
    { key: 'done', label: 'Completed', icon: 'checkCircle' }
  ];
  var FILTERS = [
    { value: 'open', label: 'Open' },
    { value: 'today', label: 'Due today' },
    { value: 'overdue', label: 'Overdue' },
    { value: 'done', label: 'Done' },
    { value: 'all', label: 'All' }
  ];
  var ME_KEY = 'gymflow.tasks.me';

  GM.nav.add({
    path: '/tasks', label: 'Tasks', icon: 'clipboard', section: 'Operations', order: 40,
    badge: function () { var n = store.count('tasks', function (t) { return !t.done; }); return n || ''; }
  });

  /* ----------------------------------------------------------- helpers */
  function getMe() { try { return localStorage.getItem(ME_KEY) || ''; } catch (e) { return ''; } }
  function setMe(id) { try { localStorage.setItem(ME_KEY, id || ''); } catch (e) { /* ignore */ } }

  function bucketOf(t) {
    if (t.done) return 'done';
    if (!t.dueDate) return 'nodate';
    var d = u.diffDays(t.dueDate, new Date());
    if (d < 0) return 'overdue';
    if (d === 0) return 'today';
    if (d === 1) return 'tomorrow';
    if (d <= 7) return 'week';
    return 'later';
  }

  function staffName(id) { var s = store.get('staff', id); return s ? u.fullName(s) : ''; }

  /* Parses quick-add syntax: "Clean sauna !high @tomorrow #Alex" */
  function parseQuick(text) {
    var out = { title: text, priority: 'medium', dueDate: '', assignedTo: '' };
    var t = ' ' + text + ' ';
    var pm = t.match(/\s!(high|medium|med|low|h|m|l)\b/i);
    if (pm) {
      var p = pm[1].toLowerCase();
      out.priority = p.charAt(0) === 'h' ? 'high' : p.charAt(0) === 'l' ? 'low' : 'medium';
      t = t.replace(pm[0], ' ');
    }
    var dm = t.match(/\s@(today|tomorrow|tmr|mon|tue|wed|thu|fri|sat|sun|\d{4}-\d{2}-\d{2}|\+\d+d?)\b/i);
    if (dm) {
      var dv = dm[1].toLowerCase();
      var date = null;
      if (dv === 'today') date = new Date();
      else if (dv === 'tomorrow' || dv === 'tmr') date = u.addDays(new Date(), 1);
      else if (/^\d{4}-\d{2}-\d{2}$/.test(dv)) date = u.toDate(dv);
      else if (dv.charAt(0) === '+') date = u.addDays(new Date(), parseInt(dv.slice(1), 10) || 0);
      else {
        var idx = u.DAY_SHORT.map(function (x) { return x.toLowerCase(); }).indexOf(dv);
        if (idx !== -1) {
          var diff = (idx - new Date().getDay() + 7) % 7 || 7;
          date = u.addDays(new Date(), diff);
        }
      }
      if (date) out.dueDate = u.isoDate(date);
      t = t.replace(dm[0], ' ');
    }
    var am = t.match(/\s#(\w+)/);
    if (am) {
      var name = am[1].toLowerCase();
      var match = store.list('staff', function (s) {
        return s.status !== 'inactive' && ((s.firstName || '').toLowerCase().indexOf(name) === 0 || (s.lastName || '').toLowerCase().indexOf(name) === 0);
      })[0];
      if (match) { out.assignedTo = match.id; t = t.replace(am[0], ' '); }
    }
    out.title = t.replace(/\s+/g, ' ').trim();
    return out;
  }

  function taskFields() {
    return [
      { name: 'title', label: 'Task', required: true, placeholder: 'What needs to be done?' },
      { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, required: true, col: 'third' },
      { name: 'dueDate', label: 'Due date', type: 'date', col: 'third' },
      { name: 'assignedTo', label: 'Assignee', type: 'select', options: ui.staffOptions(), col: 'third' },
      { name: 'memberId', label: 'Related member', type: 'select', options: ui.memberOptions(), col: 'half' },
      { name: 'repeat', label: 'Repeat', type: 'select', col: 'half', placeholder: 'Does not repeat', options: [
        { value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }
      ] },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 3 }
    ];
  }

  function openTaskForm(existing, onDone, defaults) {
    ui.formModal({
      title: existing ? 'Edit task' : 'New task',
      fields: taskFields(),
      values: existing || Object.assign({ priority: 'medium', dueDate: u.todayISO(), assignedTo: getMe() }, defaults || {}),
      submitLabel: existing ? 'Save' : 'Add task',
      onSubmit: function (v) {
        if (existing) store.update('tasks', existing.id, v);
        else store.insert('tasks', Object.assign({ done: false }, v));
        ui.toast(existing ? 'Task updated' : 'Task added', 'success');
        if (onDone) onDone();
      }
    });
  }

  function nextOccurrence(t) {
    if (!t.repeat || !t.dueDate) return null;
    var base = u.toDate(t.dueDate);
    var next = t.repeat === 'daily' ? u.addDays(base, 1) : t.repeat === 'weekly' ? u.addDays(base, 7) : u.addMonths(base, 1);
    // never schedule a repeat in the past
    while (u.diffDays(next, new Date()) < 0) {
      next = t.repeat === 'daily' ? u.addDays(next, 1) : t.repeat === 'weekly' ? u.addDays(next, 7) : u.addMonths(next, 1);
    }
    return u.isoDate(next);
  }

  function toggleDone(task) {
    var done = !task.done;
    store.update('tasks', task.id, { done: done, completedAt: done ? u.nowISO() : null });
    if (done && task.repeat && !task.spawnedNext) {
      var due = nextOccurrence(task);
      if (due) {
        store.insert('tasks', {
          title: task.title, priority: task.priority, assignedTo: task.assignedTo, memberId: task.memberId,
          notes: task.notes, repeat: task.repeat, dueDate: due, done: false, link: task.link
        });
        store.update('tasks', task.id, { spawnedNext: true }, { silent: true });
        ui.toast('Next occurrence scheduled for ' + u.fmtDate(due, 'short'), 'info');
      }
    }
    return done;
  }

  /* -------------------------------------------------------------- page */
  GM.router.register('/tasks', function (ctx) {
    var el = ctx.el;
    var state = {
      filter: ctx.query.filter || 'open',
      assignee: ctx.query.assignee || '',
      priority: ctx.query.priority || '',
      search: '',
      me: getMe()
    };

    el.innerHTML = ui.pageHeader({
      title: 'Tasks',
      subtitle: 'Follow-ups, cleaning rounds and everything else the team needs to do',
      actions: ui.button('Clear completed', { icon: 'trash', action: 'clear-done' }) +
        ui.button('New task', { icon: 'plus', kind: 'primary', action: 'add' })
    }) +
      '<div class="stats-grid" id="taskStats"></div>' +
      '<div class="task-layout">' +
        '<div class="task-main">' +
          '<form class="quick-add card" id="quickAdd" autocomplete="off">' + icon('plus', 18) +
            '<input class="input" name="quick" placeholder="Quick add: “Restock towels !high @tomorrow #Name” — press Enter">' +
            '<button class="btn btn-primary btn-sm" type="submit">Add</button>' +
          '</form>' +
          '<div class="filter-bar" id="taskFilters"></div>' +
          '<div id="taskGroups"></div>' +
        '</div>' +
        '<aside class="task-side">' +
          ui.card('Workload', '<div id="taskLoad"></div>') +
          ui.card('Quick add tips', '<ul class="task-tips">' +
            '<li><code>!high</code> <code>!low</code> sets priority</li>' +
            '<li><code>@today</code> <code>@tomorrow</code> <code>@fri</code> <code>@+3</code> <code>@2026-12-01</code> sets due date</li>' +
            '<li><code>#name</code> assigns a staff member</li></ul>') +
        '</aside>' +
      '</div>';

    var groupsEl = el.querySelector('#taskGroups');

    function filtered() {
      return store.list('tasks', function (t) {
        var b = bucketOf(t);
        if (state.filter === 'open' && t.done) return false;
        if (state.filter === 'done' && !t.done) return false;
        if (state.filter === 'overdue' && b !== 'overdue') return false;
        if (state.filter === 'today' && b !== 'today' && b !== 'overdue') return false;
        if (state.filter === 'mine' && (t.done || t.assignedTo !== state.me || (b !== 'today' && b !== 'overdue'))) return false;
        if (state.assignee === '__none' && t.assignedTo) return false;
        if (state.assignee && state.assignee !== '__none' && t.assignedTo !== state.assignee) return false;
        if (state.priority && t.priority !== state.priority) return false;
        if (state.search && !u.matchesSearch(t, state.search, ['title', 'notes', function (x) { return staffName(x.assignedTo); }])) return false;
        return true;
      });
    }

    function renderStats() {
      var all = store.all('tasks');
      var open = all.filter(function (t) { return !t.done; });
      var overdue = open.filter(function (t) { return bucketOf(t) === 'overdue'; });
      var today = open.filter(function (t) { return bucketOf(t) === 'today'; });
      var weekAgo = u.addDays(new Date(), -7);
      var doneWeek = all.filter(function (t) { return t.done && t.completedAt && u.toDate(t.completedAt) >= weekAgo; });
      el.querySelector('#taskStats').innerHTML =
        ui.statCard({ label: 'Open tasks', value: String(open.length), icon: 'clipboard', color: '#4f46e5', sub: open.filter(function (t) { return t.priority === 'high'; }).length + ' high priority' }) +
        ui.statCard({ label: 'Due today', value: String(today.length), icon: 'clock', color: '#d97706' }) +
        ui.statCard({ label: 'Overdue', value: String(overdue.length), icon: 'alert', color: overdue.length ? '#dc2626' : '#059669' }) +
        ui.statCard({ label: 'Done (7 days)', value: String(doneWeek.length), icon: 'checkCircle', color: '#059669' });
    }

    function renderFilters() {
      var filterOpts = FILTERS.slice();
      filterOpts.splice(3, 0, { value: 'mine', label: 'Mine today' });
      var assigneeOpts = [{ value: '__none', label: 'Unassigned' }].concat(ui.staffOptions());
      el.querySelector('#taskFilters').innerHTML =
        ui.segmented('filter', filterOpts, state.filter) +
        '<div class="search-box">' + icon('search', 16) + '<input type="search" class="input input-sm" data-f="search" placeholder="Search tasks…"></div>' +
        ui.filterSelect('assignee', 'Everyone', assigneeOpts, state.assignee) +
        ui.filterSelect('priority', 'Any priority', PRIORITIES, state.priority) +
        '<label class="filter-select task-me" title="Used by the “Mine today” filter"><span class="muted">I am</span><select class="input input-sm" data-filter="me">' +
          ui.optionsHTML(ui.staffOptions(), state.me, '— choose —') + '</select></label>';
      ui.bindSegmented(el.querySelector('#taskFilters'), 'filter', function (v) {
        if (v === 'mine' && !state.me) ui.toast('Choose who you are in the “I am” menu', 'info');
        state.filter = v;
        GM.router.setQuery({ filter: v });
        renderGroups();
      });
    }

    function taskRow(t) {
      var p = PRIORITY[t.priority] || PRIORITY.medium;
      var b = bucketOf(t);
      var member = t.memberId ? store.get('members', t.memberId) : null;
      var due = t.dueDate ? '<span class="task-due task-due-' + b + '">' + icon('calendar', 12) +
        (b === 'today' ? 'Today' : b === 'tomorrow' ? 'Tomorrow' : u.fmtDate(t.dueDate, 'short')) + '</span>' : '';
      return '<li class="task-item' + (t.done ? ' done' : '') + '" data-task="' + t.id + '">' +
        '<button type="button" class="task-check" data-action="toggle" data-id="' + t.id + '" aria-label="' + (t.done ? 'Mark as open' : 'Mark as done') + '">' +
          (t.done ? icon('check', 14) : '') + '</button>' +
        '<span class="task-prio" style="background:' + p.color + '" title="' + p.label + ' priority"></span>' +
        '<div class="task-body"><div class="task-title">' + u.esc(t.title) + '</div>' +
        '<div class="task-meta">' + due +
          (t.repeat ? '<span>' + icon('refresh', 12) + u.esc(u.capitalize(t.repeat)) + '</span>' : '') +
          (t.assignedTo ? '<span>' + icon('user', 12) + u.esc(staffName(t.assignedTo)) + '</span>' : '') +
          (member ? '<a href="#/members/' + member.id + '">' + icon('users', 12) + u.esc(u.fullName(member)) + '</a>' : '') +
          (t.link ? '<a href="#' + u.esc(t.link) + '">' + icon('arrowRight', 12) + 'Open</a>' : '') +
          (t.notes ? '<span class="task-note" title="' + u.esc(t.notes) + '">' + icon('file', 12) + u.esc(u.truncate(t.notes, 48)) + '</span>' : '') +
        '</div></div>' +
        '<div class="row-actions">' +
          ui.iconButton('edit', { action: 'edit', id: t.id, title: 'Edit' }) +
          ui.iconButton('more', { action: 'more', id: t.id, title: 'More' }) +
        '</div></li>';
    }

    function renderGroups() {
      var rows = filtered();
      if (!rows.length) {
        groupsEl.innerHTML = ui.emptyState({
          icon: 'checkCircle',
          title: state.filter === 'done' ? 'No completed tasks' : 'Nothing to do',
          message: state.filter === 'done' ? 'Completed tasks will show up here.' : 'Enjoy the calm, or add a task above.'
        });
        return;
      }
      var groups = u.groupBy(rows, bucketOf);
      groupsEl.innerHTML = BUCKETS.filter(function (b) { return groups[b.key]; }).map(function (b) {
        var items = u.sortBy(groups[b.key], function (t) {
          return (b.key === 'done' ? (9e15 - u.toDate(t.completedAt || t.updatedAt).getTime()) : (PRIORITY[t.priority] || PRIORITY.medium).weight + (t.dueDate || '9999'));
        });
        if (b.key === 'done') items = items.slice(0, 50);
        return '<section class="task-group task-group-' + b.key + '"><header>' + icon(b.icon, 16) + '<h3>' + b.label + '</h3><span class="kanban-count">' + groups[b.key].length + '</span></header>' +
          '<ul class="task-list">' + items.map(taskRow).join('') + '</ul></section>';
      }).join('');
    }

    function renderLoad() {
      var open = store.list('tasks', function (t) { return !t.done; });
      var byStaff = u.groupBy(open, function (t) { return t.assignedTo || '__none'; });
      var keys = Object.keys(byStaff).sort(function (a, b) { return byStaff[b].length - byStaff[a].length; });
      var max = keys.length ? byStaff[keys[0]].length : 0;
      el.querySelector('#taskLoad').innerHTML = keys.length ? '<ul class="task-load">' + keys.map(function (k) {
        var list = byStaff[k];
        var overdue = list.filter(function (t) { return bucketOf(t) === 'overdue'; }).length;
        return '<li><button type="button" data-assignee="' + k + '"><span>' + u.esc(k === '__none' ? 'Unassigned' : staffName(k) || 'Former staff') + '</span>' +
          '<b>' + list.length + (overdue ? ' <em class="text-danger">(' + overdue + ' late)</em>' : '') + '</b></button>' +
          ui.progress(list.length, max, overdue ? 'danger' : 'primary') + '</li>';
      }).join('') + '</ul>' : '<p class="muted">No open tasks.</p>';
    }

    function refresh() {
      renderStats();
      renderGroups();
      renderLoad();
    }

    function moreMenu(anchor, t) {
      var items = [
        { label: t.done ? 'Mark as open' : 'Mark as done', icon: 'check', onClick: function () { toggleDone(t); refresh(); } },
        { label: 'Edit', icon: 'edit', onClick: function () { openTaskForm(t, refresh); } },
        { label: 'Duplicate', icon: 'copy', onClick: function () {
          var c = u.deepClone(t); delete c.id; delete c.createdAt; delete c.updatedAt; delete c.spawnedNext;
          c.done = false; c.completedAt = null;
          store.insert('tasks', c); refresh();
        } },
        { divider: true }
      ];
      if (!t.done) {
        items.push({ label: 'Snooze 1 day', icon: 'clock', onClick: function () {
          store.update('tasks', t.id, { dueDate: u.isoDate(u.addDays(t.dueDate && u.diffDays(t.dueDate, new Date()) >= 0 ? t.dueDate : new Date(), 1)) });
          refresh();
        } });
        items.push({ label: 'Move to next week', icon: 'calendar', onClick: function () {
          store.update('tasks', t.id, { dueDate: u.isoDate(u.addDays(u.startOfWeek(new Date(), store.getSettings().weekStartsOn), 7)) });
          refresh();
        } });
        PRIORITIES.forEach(function (p) {
          if (p.value !== t.priority) items.push({ label: p.label + ' priority', icon: 'flag', onClick: function () { store.update('tasks', t.id, { priority: p.value }); refresh(); } });
        });
        items.push({ divider: true });
      }
      items.push({ label: 'Delete', icon: 'trash', danger: true, onClick: function () {
        store.remove('tasks', t.id);
        ui.toast('Task deleted', 'success');
        refresh();
      } });
      ui.dropdown(anchor, items);
    }

    el.querySelector('#quickAdd').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var input = ev.target.querySelector('input');
      var text = input.value.trim();
      if (!text) return;
      var parsed = parseQuick(text);
      if (!parsed.title) { ui.toast('Task needs a title', 'warning'); return; }
      if (!parsed.assignedTo && state.me) parsed.assignedTo = state.me;
      store.insert('tasks', Object.assign({ done: false }, parsed));
      input.value = '';
      ui.toast('Added: ' + parsed.title + (parsed.dueDate ? ' (due ' + u.fmtDate(parsed.dueDate, 'short') + ')' : ''), 'success');
      refresh();
    });

    el.addEventListener('click', function (ev) {
      var a = ev.target.closest('[data-action]');
      if (a) {
        var act = a.getAttribute('data-action');
        var t = a.getAttribute('data-id') ? store.get('tasks', a.getAttribute('data-id')) : null;
        if (act === 'add') openTaskForm(null, refresh);
        else if (act === 'clear-done') {
          var n = store.count('tasks', function (x) { return x.done; });
          if (!n) { ui.toast('No completed tasks to clear', 'info'); return; }
          ui.confirm('Delete ' + u.pluralize(n, 'completed task') + '?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (!ok) return;
            store.removeWhere('tasks', function (x) { return x.done; });
            refresh();
          });
        } else if (act === 'toggle' && t) {
          var li = a.closest('.task-item');
          var done = toggleDone(t);
          if (li) li.classList.toggle('done', done);
          setTimeout(refresh, 180);
        } else if (act === 'edit' && t) openTaskForm(t, refresh);
        else if (act === 'more' && t) moreMenu(a, t);
        return;
      }
      var ab = ev.target.closest('[data-assignee]');
      if (ab) {
        state.assignee = ab.getAttribute('data-assignee');
        renderFilters();
        renderGroups();
        return;
      }
      var title = ev.target.closest('.task-title');
      if (title) {
        var row = title.closest('.task-item');
        var task = store.get('tasks', row.getAttribute('data-task'));
        if (task) openTaskForm(task, refresh);
      }
    });

    el.addEventListener('change', function (ev) {
      var f = ev.target.getAttribute('data-filter');
      if (!f) return;
      if (f === 'me') { state.me = ev.target.value; setMe(state.me); }
      else state[f] = ev.target.value;
      GM.router.setQuery({ assignee: state.assignee, priority: state.priority });
      renderGroups();
    });

    el.addEventListener('input', u.debounce(function (ev) {
      if (ev.target.getAttribute('data-f') !== 'search') return;
      state.search = ev.target.value.trim();
      renderGroups();
    }, 150));

    renderFilters();
    refresh();
  });

  GM.tasks = { openTaskForm: openTaskForm, parseQuick: parseQuick, bucketOf: bucketOf };
})(window.GM);
