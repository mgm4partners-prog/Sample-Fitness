/* ==========================================================================
   GymFlow - modules/programs.js
   Training programs: list, builder (days + exercises with sets/reps/rest),
   duplication, member assignments with session logging and completion %,
   and a printable program sheet.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;
  var GOALS = ['General fitness', 'Strength', 'Muscle gain', 'Weight loss', 'Endurance', 'Mobility', 'Sport performance', 'Rehab'];
  var LEVELS = ['beginner', 'intermediate', 'advanced'];
  var ASSIGN_KIND = { active: 'success', paused: 'warning', completed: 'info' };

  /* --------------------------------------------------------- helpers */
  function totalSessions(p) { return Math.max(1, (Number(p.weeks) || 1) * Math.max(1, (p.days || []).length)); }

  function exerciseCount(p) {
    return u.sumBy(p.days || [], function (d) { return (d.exercises || []).length; });
  }

  function assignmentsFor(programId) {
    return store.list('programAssignments', function (a) { return a.programId === programId; });
  }

  function completion(a, p) {
    p = p || store.get('programs', a.programId);
    if (!p) return 0;
    return u.clamp(Math.round(((a.completedSessions || []).length / totalSessions(p)) * 100), 0, 100);
  }

  function nextDayIndex(a, p) {
    var sessions = a.completedSessions || [];
    if (!p || !(p.days || []).length) return 0;
    if (!sessions.length) return 0;
    return (sessions[sessions.length - 1].dayIndex + 1) % p.days.length;
  }

  function currentWeek(a, p) {
    var w = Math.floor(u.diffDays(new Date(), a.startDate) / 7) + 1;
    return u.clamp(w, 1, Number(p.weeks) || 1);
  }

  function estimateMinutes(day) {
    // ~40s per set of work plus prescribed rest, plus a 10 minute warm-up.
    var secs = u.sumBy(day.exercises || [], function (x) {
      var sets = Number(x.sets) || 1;
      return sets * 40 + Math.max(0, sets - 1) * (Number(x.restSec) || 0);
    });
    return Math.round(secs / 60) + 10;
  }

  function exName(id) { var e = store.get('exercises', id); return e ? e.name : 'Removed exercise'; }

  function programFields() {
    return [
      { name: 'name', label: 'Program name', required: true },
      { name: 'goal', label: 'Goal', type: 'select', options: GOALS, required: true, col: 'half' },
      { name: 'level', label: 'Level', type: 'select', options: LEVELS.map(function (l) { return { value: l, label: u.titleCase(l) }; }), required: true, col: 'half' },
      { name: 'weeks', label: 'Duration (weeks)', type: 'number', min: 1, max: 52, required: true, col: 'half' },
      { name: 'trainerId', label: 'Author / coach', type: 'select', options: ui.trainerOptions(), col: 'half' },
      { name: 'description', label: 'Description', type: 'textarea', rows: 3 },
      { name: 'active', label: 'Available for assignment', type: 'checkbox' }
    ];
  }

  function openProgramForm(p, onSaved) {
    ui.formModal({
      title: p ? 'Edit program details' : 'New program',
      fields: programFields(),
      values: p || { weeks: 6, level: 'beginner', goal: 'General fitness', active: true },
      onSubmit: function (v) {
        var saved;
        if (p) saved = store.update('programs', p.id, v);
        else {
          v.days = [{ name: 'Day 1', exercises: [] }];
          saved = store.insert('programs', v);
        }
        ui.toast(p ? 'Program updated' : 'Program created', 'success');
        if (onSaved) onSaved(saved, !p);
      }
    });
  }

  function duplicateProgram(p) {
    var copy = u.deepClone(p);
    delete copy.id; delete copy.createdAt; delete copy.updatedAt;
    copy.name = p.name + ' (copy)';
    var saved = store.insert('programs', copy);
    ui.toast('Program duplicated', 'success');
    GM.router.navigate('/programs/' + saved.id);
  }

  function deleteProgram(p) {
    var n = assignmentsFor(p.id).length;
    ui.confirm('Delete "' + p.name + '"' + (n ? ' and its ' + n + ' member assignment(s)' : '') + '? This cannot be undone.', { danger: true, okLabel: 'Delete' })
      .then(function (ok) {
        if (!ok) return;
        store.removeWhere('programAssignments', function (a) { return a.programId === p.id; });
        store.remove('programs', p.id);
        ui.toast('Program deleted', 'success');
        GM.router.navigate('/programs');
      });
  }

  /* ----------------------------------------------------- assignment */
  function assignProgram(p, onDone) {
    if (!(p.days || []).length || !exerciseCount(p)) { ui.toast('Add at least one exercise before assigning', 'warning'); return; }
    ui.memberPicker({
      title: 'Assign "' + p.name + '" to…',
      filter: function (m) { return m.status === 'active'; },
      onPick: function (m) {
        var existing = store.list('programAssignments', function (a) { return a.programId === p.id && a.memberId === m.id && a.status !== 'completed'; });
        if (existing.length) { ui.toast(u.fullName(m) + ' already has this program', 'warning'); return; }
        ui.formModal({
          title: 'Assign to ' + u.fullName(m), size: 'sm',
          fields: [{ name: 'startDate', label: 'Start date', type: 'date', required: true }],
          values: { startDate: u.todayISO() },
          submitLabel: 'Assign',
          onSubmit: function (v) {
            store.insert('programAssignments', { programId: p.id, memberId: m.id, startDate: v.startDate, status: 'active', completedSessions: [] });
            store.notify('Program assigned', u.fullName(m) + ' started ' + p.name + '.', 'success', '/programs/' + p.id);
            ui.toast('Program assigned', 'success');
            if (onDone) onDone();
          }
        });
      }
    });
  }

  function logSession(a, p, onDone) {
    ui.formModal({
      title: 'Log session — ' + store.memberName(a.memberId), size: 'sm',
      fields: [
        { name: 'dayIndex', label: 'Workout', type: 'select', required: true,
          options: p.days.map(function (d, i) { return { value: String(i), label: d.name }; }) },
        { name: 'date', label: 'Date', type: 'date', required: true }
      ],
      values: { dayIndex: String(nextDayIndex(a, p)), date: u.todayISO() },
      submitLabel: 'Log session',
      onSubmit: function (v) {
        var sessions = (a.completedSessions || []).concat([{ date: v.date, dayIndex: parseInt(v.dayIndex, 10) }]);
        sessions = u.sortBy(sessions, 'date');
        var patch = { completedSessions: sessions };
        if (sessions.length >= totalSessions(p)) {
          patch.status = 'completed';
          store.notify('Program completed', store.memberName(a.memberId) + ' finished ' + p.name + '!', 'success', '/programs/' + p.id);
        }
        store.update('programAssignments', a.id, patch);
        ui.toast(patch.status === 'completed' ? 'Session logged — program complete!' : 'Session logged', 'success');
        if (onDone) onDone();
      }
    });
  }

  function sessionHistory(a, p, onDone) {
    var sessions = (a.completedSessions || []).slice().reverse();
    var body = u.createEl('div', { class: 'pg-history' });
    function render() {
      body.innerHTML = sessions.length ? '<ul class="pg-history-list">' + sessions.map(function (s, i) {
        return '<li><span>' + icon('checkCircle', 14) + ' <strong>' + u.esc((p.days[s.dayIndex] || {}).name || 'Workout') + '</strong></span>' +
          '<span class="muted">' + u.fmtDate(s.date) + '</span>' + ui.iconButton('trash', { action: 'rm', id: String(i), title: 'Remove', danger: true }) + '</li>';
      }).join('') + '</ul>' : '<p class="muted pad">No sessions logged yet.</p>';
    }
    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action="rm"]');
      if (!b) return;
      sessions.splice(+b.getAttribute('data-id'), 1);
      var ordered = sessions.slice().reverse();
      store.update('programAssignments', a.id, {
        completedSessions: ordered,
        status: a.status === 'completed' && ordered.length < totalSessions(p) ? 'active' : a.status
      });
      render();
      if (onDone) onDone();
    });
    render();
    ui.modal({ title: 'Session history — ' + store.memberName(a.memberId), body: body, size: 'sm', actions: [{ label: 'Close', kind: 'primary' }] });
  }

  /* ---------------------------------------------------------- print */
  function printSheet(p, memberId) {
    var s = store.getSettings();
    var html = '<div class="pg-sheet">' +
      '<div class="pg-sheet-head"><div><h2>' + u.esc(p.name) + '</h2><p>' + u.esc(p.goal) + ' · ' + u.esc(u.titleCase(p.level)) + ' · ' + p.weeks + ' weeks · ' +
      p.days.length + ' sessions / week</p>' + (memberId ? '<p><strong>Member:</strong> ' + u.esc(store.memberName(memberId)) + '</p>' : '') + '</div>' +
      '<div class="pg-sheet-brand"><strong>' + u.esc(s.gymName) + '</strong><small>Coach: ' + u.esc(store.trainerName(p.trainerId)) + '</small></div></div>' +
      (p.description ? '<p class="pg-sheet-desc">' + u.esc(p.description) + '</p>' : '') +
      p.days.map(function (d) {
        return '<div class="pg-sheet-day"><h3>' + u.esc(d.name) + ' <small>~' + estimateMinutes(d) + ' min</small></h3>' +
          '<table class="pg-sheet-table"><thead><tr><th>#</th><th>Exercise</th><th>Sets</th><th>Reps</th><th>Rest</th><th>Notes</th>' +
          u.range(4).map(function (w) { return '<th class="pg-log">Wk ' + (w + 1) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          d.exercises.map(function (x, i) {
            return '<tr><td>' + (i + 1) + '</td><td>' + u.esc(exName(x.exerciseId)) + '</td><td>' + u.esc(x.sets) + '</td><td>' + u.esc(x.reps) + '</td><td>' +
              (x.restSec ? x.restSec + 's' : '—') + '</td><td>' + u.esc(x.notes || '') + '</td>' + u.range(4).map(function () { return '<td class="pg-log"></td>'; }).join('') + '</tr>';
          }).join('') + '</tbody></table></div>';
      }).join('') + '</div>';
    ui.modal({
      title: 'Program sheet', body: html, size: 'lg',
      actions: [{ label: 'Close', kind: 'ghost' }, { label: 'Print', kind: 'primary', icon: 'printer', onClick: function () { window.print(); } }]
    });
  }

  /* ------------------------------------------------------- list page */
  function renderList(ctx) {
    var el = ctx.el;
    if (!GM.training || !GM.training.guard(el)) return;
    var state = { q: '', goal: ctx.query.goal || '', level: '', showArchived: false };

    var assignments = store.all('programAssignments');
    var activeA = assignments.filter(function (a) { return a.status === 'active'; });
    var avgCompletion = activeA.length ? Math.round(u.avgBy(activeA, function (a) { return completion(a); })) : 0;
    var completed = assignments.filter(function (a) { return a.status === 'completed'; }).length;

    el.innerHTML =
      ui.pageHeader({
        title: 'Programs', subtitle: 'Structured training plans you can assign to members',
        actions: ui.button('Exercise library', { icon: 'dumbbell', action: 'library' }) + ui.button('New program', { icon: 'plus', kind: 'primary', action: 'new' })
      }) +
      '<div class="grid-4 stat-strip">' +
      ui.statCard({ label: 'Programs', value: store.count('programs', function (p) { return p.active !== false; }), icon: 'list', color: '#4f46e5' }) +
      ui.statCard({ label: 'Active assignments', value: activeA.length, icon: 'users', color: '#059669' }) +
      ui.statCard({ label: 'Avg. completion', value: avgCompletion + '%', icon: 'target', color: '#d97706' }) +
      ui.statCard({ label: 'Programs completed', value: completed, icon: 'award', color: '#7c3aed' }) +
      '</div>' +
      '<div class="pg-filters card"><div class="search-box">' + icon('search', 16) + '<input type="search" class="input" placeholder="Search programs…"></div>' +
      ui.filterSelect('goal', 'All goals', GOALS, state.goal) +
      ui.filterSelect('level', 'All levels', LEVELS.map(function (l) { return { value: l, label: u.titleCase(l) }; }), '') +
      '<label class="checkbox"><input type="checkbox" data-archived><span>Show archived</span></label></div>' +
      '<div class="pg-grid"></div>';

    var grid = el.querySelector('.pg-grid');

    function render() {
      var rows = u.sortBy(store.list('programs', function (p) {
        return (state.showArchived || p.active !== false) && (!state.goal || p.goal === state.goal) && (!state.level || p.level === state.level) &&
          u.matchesSearch(p, state.q, ['name', 'goal', 'description']);
      }), 'name');
      grid.innerHTML = rows.length ? rows.map(function (p) {
        var as = assignmentsFor(p.id);
        var act = as.filter(function (a) { return a.status === 'active'; });
        var avg = act.length ? Math.round(u.avgBy(act, function (a) { return completion(a, p); })) : 0;
        return '<a class="pg-card' + (p.active === false ? ' archived' : '') + '" href="#/programs/' + p.id + '">' +
          '<div class="pg-card-head"><span class="pg-goal">' + u.esc(p.goal || '') + '</span>' + ui.statusBadge(p.level) + '</div>' +
          '<h3>' + u.esc(p.name) + '</h3><p class="muted">' + u.esc(u.truncate(p.description || '', 110)) + '</p>' +
          '<div class="pg-card-stats"><span>' + icon('calendar', 14) + p.weeks + ' wks</span><span>' + icon('layers', 14) + (p.days || []).length + ' days/wk</span>' +
          '<span>' + icon('dumbbell', 14) + exerciseCount(p) + ' exercises</span></div>' +
          '<div class="pg-card-foot"><span>' + icon('users', 14) + act.length + ' active</span>' +
          (act.length ? '<span class="pg-card-progress">' + ui.progress(avg, 100, 'primary') + '<small>' + avg + '%</small></span>' : '') +
          (p.active === false ? ui.badge('Archived', 'neutral') : '') + '</div></a>';
      }).join('') : ui.emptyState({ icon: 'list', title: 'No programs found', message: 'Create a program to start assigning structured training.' });
    }

    el.querySelector('input[type=search]').addEventListener('input', u.debounce(function (e) { state.q = e.target.value.trim(); render(); }, 150));
    u.$$('[data-filter]', el).forEach(function (s) { s.addEventListener('change', function () { state[s.getAttribute('data-filter')] = s.value; render(); }); });
    el.querySelector('[data-archived]').addEventListener('change', function (e) { state.showArchived = e.target.checked; render(); });
    el.querySelector('.page-actions').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.getAttribute('data-action') === 'new') openProgramForm(null, function (p) { GM.router.navigate('/programs/' + p.id); });
      if (b.getAttribute('data-action') === 'library') GM.router.navigate('/exercises');
    });
    render();
  }

  /* ----------------------------------------------------- detail page */
  function renderDetail(ctx) {
    var el = ctx.el;
    if (!GM.training || !GM.training.guard(el)) return;
    var id = ctx.params.id;
    var p = store.get('programs', id);
    if (!p) {
      el.innerHTML = ui.emptyState({ icon: 'alert', title: 'Program not found', action: '<a class="btn btn-primary" href="#/programs">Back to programs</a>' });
      return;
    }
    var tabsApi;

    function save(days) {
      p = store.update('programs', p.id, { days: u.deepClone(days) });
    }

    function header() {
      p = store.get('programs', id);
      el.querySelector('.pg-header').innerHTML = ui.pageHeader({
        title: p.name, back: '/programs',
        subtitle: u.esc(p.goal) + ' · ' + u.esc(u.titleCase(p.level)) + ' · ' + p.weeks + ' weeks · coach ' + u.esc(store.trainerName(p.trainerId)) +
          (p.active === false ? ' · ' + ui.badge('Archived', 'neutral') : ''),
        subtitleHTML: true,
        actions: ui.button('Print', { icon: 'printer', action: 'print' }) + ui.button('Duplicate', { icon: 'copy', action: 'duplicate' }) +
          ui.iconButton('more', { action: 'more', title: 'More actions' }) + ui.button('Assign', { icon: 'userPlus', kind: 'primary', action: 'assign' })
      }) + (p.description ? '<p class="pg-desc">' + u.esc(p.description) + '</p>' : '');
    }

    el.innerHTML = '<div class="pg-header"></div><div class="pg-tabs"></div>';
    header();

    el.querySelector('.pg-header').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'print') printSheet(p);
      if (a === 'duplicate') duplicateProgram(p);
      if (a === 'assign') assignProgram(p, function () { tabsApi.show('assignments'); });
      if (a === 'more') {
        ui.dropdown(b, [
          { label: 'Edit details', icon: 'edit', onClick: function () { openProgramForm(p, function () { header(); tabsApi.show(tabsApi.active()); }); } },
          { label: p.active === false ? 'Restore program' : 'Archive program', icon: 'inbox', onClick: function () {
            store.update('programs', p.id, { active: p.active === false });
            ui.toast(p.active === false ? 'Program restored' : 'Program archived', 'success');
            header();
          } },
          { divider: true },
          { label: 'Delete program', icon: 'trash', danger: true, onClick: function () { deleteProgram(p); } }
        ]);
      }
    });

    /* ------------------------------------------------ builder tab */
    function renderBuilder(panel) {
      var days = u.deepClone(p.days || []);
      panel.innerHTML = '<div class="pg-builder"></div><div class="pg-builder-foot">' +
        ui.button('Add day', { icon: 'plus', action: 'add-day' }) +
        '<span class="muted">' + days.length + ' day(s) · ' + u.sumBy(days, function (d) { return d.exercises.length; }) + ' exercises · ' +
        totalSessions(p) + ' total sessions</span></div>';
      var wrap = panel.querySelector('.pg-builder');

      function render() {
        wrap.innerHTML = days.length ? days.map(function (d, di) {
          return '<section class="pg-day card" data-day="' + di + '">' +
            '<div class="pg-day-head"><input class="input pg-day-name" value="' + u.esc(d.name) + '" data-field="dayName" aria-label="Day name">' +
            '<span class="muted pg-day-time">' + icon('clock', 14) + ' ~' + estimateMinutes(d) + ' min</span>' +
            '<div class="pg-day-actions">' +
            ui.iconButton('chevronUp', { action: 'day-up', title: 'Move day up' }) + ui.iconButton('chevronDown', { action: 'day-down', title: 'Move day down' }) +
            ui.iconButton('copy', { action: 'day-dup', title: 'Duplicate day' }) + ui.iconButton('trash', { action: 'day-del', title: 'Delete day', danger: true }) +
            '</div></div>' +
            (d.exercises.length ? '<div class="table-scroll"><table class="data-table pg-ex-table"><thead><tr><th>#</th><th>Exercise</th><th>Sets</th><th>Reps</th><th>Rest (s)</th><th>Notes</th><th></th></tr></thead><tbody>' +
              d.exercises.map(function (x, xi) {
                var ex = store.get('exercises', x.exerciseId);
                return '<tr data-ex="' + xi + '"><td class="muted">' + (xi + 1) + '</td>' +
                  '<td><button type="button" class="link-btn" data-action="ex-info">' + u.esc(ex ? ex.name : 'Removed exercise') + '</button>' +
                  (ex ? '<small class="pg-ex-meta">' + u.esc(ex.muscleGroup + ' · ' + ex.equipment) + '</small>' : '') + '</td>' +
                  '<td><input class="input input-sm pg-num" type="number" min="1" max="20" data-field="sets" value="' + u.esc(x.sets) + '"></td>' +
                  '<td><input class="input input-sm pg-reps" data-field="reps" value="' + u.esc(x.reps) + '"></td>' +
                  '<td><input class="input input-sm pg-num" type="number" min="0" step="15" data-field="restSec" value="' + u.esc(x.restSec) + '"></td>' +
                  '<td><input class="input input-sm" data-field="notes" value="' + u.esc(x.notes || '') + '" placeholder="Tempo, load…"></td>' +
                  '<td class="pg-row-actions">' + ui.iconButton('chevronUp', { action: 'ex-up', title: 'Move up' }) + ui.iconButton('chevronDown', { action: 'ex-down', title: 'Move down' }) +
                  ui.iconButton('x', { action: 'ex-del', title: 'Remove', danger: true }) + '</td></tr>';
              }).join('') + '</tbody></table></div>'
              : '<p class="muted pad">No exercises yet.</p>') +
            '<div class="pg-day-foot">' + ui.button('Add exercises', { icon: 'plus', size: 'sm', action: 'ex-add' }) + '</div></section>';
        }).join('') : ui.emptyState({ icon: 'layers', title: 'No training days', message: 'Add a day to start building this program.' });
        var foot = panel.querySelector('.pg-builder-foot .muted');
        if (foot) foot.textContent = days.length + ' day(s) · ' + u.sumBy(days, function (d) { return d.exercises.length; }) + ' exercises · ' + totalSessions(p) + ' total sessions';
      }

      function move(arr, i, dir) {
        var j = i + dir;
        if (j < 0 || j >= arr.length) return false;
        var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        return true;
      }

      wrap.addEventListener('change', function (e) {
        var input = e.target.closest('[data-field]');
        if (!input) return;
        var dayEl = input.closest('[data-day]');
        var d = days[+dayEl.getAttribute('data-day')];
        var field = input.getAttribute('data-field');
        if (field === 'dayName') { d.name = input.value.trim() || 'Untitled day'; save(days); return; }
        var row = input.closest('[data-ex]');
        var x = d.exercises[+row.getAttribute('data-ex')];
        if (field === 'sets') x.sets = u.clamp(parseInt(input.value, 10) || 1, 1, 20);
        else if (field === 'restSec') x.restSec = Math.max(0, parseInt(input.value, 10) || 0);
        else x[field] = input.value.trim();
        save(days);
        var t = dayEl.querySelector('.pg-day-time');
        if (t) t.innerHTML = icon('clock', 14) + ' ~' + estimateMinutes(d) + ' min';
      });

      wrap.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action]');
        if (!b) return;
        var a = b.getAttribute('data-action');
        var dayEl = b.closest('[data-day]');
        var di = dayEl ? +dayEl.getAttribute('data-day') : -1;
        var row = b.closest('[data-ex]');
        var xi = row ? +row.getAttribute('data-ex') : -1;
        var changed = false;
        if (a === 'day-up') changed = move(days, di, -1);
        else if (a === 'day-down') changed = move(days, di, 1);
        else if (a === 'day-dup') { var c = u.deepClone(days[di]); c.name += ' (copy)'; days.splice(di + 1, 0, c); changed = true; }
        else if (a === 'day-del') {
          var dname = days[di].name;
          ui.confirm('Remove "' + dname + '" and its ' + days[di].exercises.length + ' exercise(s)?', { danger: true, okLabel: 'Remove' }).then(function (ok) {
            if (!ok) return;
            days.splice(di, 1); save(days); render();
          });
          return;
        }
        else if (a === 'ex-up') changed = move(days[di].exercises, xi, -1);
        else if (a === 'ex-down') changed = move(days[di].exercises, xi, 1);
        else if (a === 'ex-del') { days[di].exercises.splice(xi, 1); changed = true; }
        else if (a === 'ex-info') { var ex = store.get('exercises', days[di].exercises[xi].exerciseId); if (ex) GM.training.showExercise(ex); return; }
        else if (a === 'ex-add') {
          GM.training.pickExercises({
            title: 'Add exercises to ' + days[di].name,
            onPick: function (list) {
              list.forEach(function (ex) {
                var strength = ex.category === 'strength';
                days[di].exercises.push({
                  exerciseId: ex.id, sets: ex.category === 'cardio' ? 1 : 3,
                  reps: ex.category === 'cardio' ? '10 min' : ex.category === 'mobility' ? '8/side' : strength ? '10' : '8',
                  restSec: ex.category === 'mobility' ? 0 : strength ? 90 : 45, notes: ''
                });
              });
              save(days); render();
              ui.toast('Added ' + list.length + ' exercise(s)', 'success');
            }
          });
          return;
        }
        if (changed) { save(days); render(); }
      });

      panel.querySelector('[data-action="add-day"]').addEventListener('click', function () {
        days.push({ name: 'Day ' + (days.length + 1), exercises: [] });
        save(days); render();
        var last = wrap.querySelector('.pg-day:last-child .pg-day-name');
        if (last) { last.focus(); last.select(); }
      });

      render();
    }

    /* -------------------------------------------- assignments tab */
    function renderAssignments(panel) {
      var rows = u.sortBy(assignmentsFor(p.id), 'startDate', 'desc');
      var counts = u.countBy(rows, 'status');
      panel.innerHTML =
        '<div class="pg-assign-summary">' +
        ['active', 'paused', 'completed'].map(function (s) {
          return '<div class="pg-assign-pill"><span>' + u.titleCase(s) + '</span><strong>' + (counts[s] || 0) + '</strong></div>';
        }).join('') +
        '<div class="pg-assign-pill"><span>Avg. completion</span><strong>' +
        (rows.length ? Math.round(u.avgBy(rows, function (a) { return completion(a, p); })) : 0) + '%</strong></div></div>' +
        '<div class="card"><div class="pg-assign-table"></div></div>';
      ui.table({
        el: panel.querySelector('.pg-assign-table'), rows: rows, pageSize: 12,
        searchKeys: [function (a) { return store.memberName(a.memberId); }],
        searchPlaceholder: 'Search members…',
        toolbar: ui.button('Assign member', { icon: 'userPlus', kind: 'primary', size: 'sm', action: 'assign-member' }),
        empty: 'No members are on this program yet',
        columns: [
          { key: 'memberId', label: 'Member', sortValue: function (a) { return store.memberName(a.memberId); },
            render: function (a) { var m = store.get('members', a.memberId); return ui.personCell(m, m ? m.email : '', m ? '#/members/' + m.id : null); } },
          { key: 'startDate', label: 'Started', render: function (a) { return u.fmtDate(a.startDate); } },
          { key: 'week', label: 'Week', sortable: false, render: function (a) { return a.status === 'completed' ? '—' : currentWeek(a, p) + ' / ' + p.weeks; } },
          { key: 'progress', label: 'Progress', sortValue: function (a) { return completion(a, p); }, render: function (a) {
            var pct = completion(a, p);
            return '<div class="pg-progress-cell">' + ui.progress(pct, 100, pct >= 100 ? 'success' : 'primary') + '<small>' +
              (a.completedSessions || []).length + '/' + totalSessions(p) + '</small></div>';
          } },
          { key: 'last', label: 'Last session', sortValue: function (a) { var s = a.completedSessions || []; return s.length ? s[s.length - 1].date : ''; },
            render: function (a) { var s = a.completedSessions || []; return s.length ? u.relativeTime(s[s.length - 1].date) : '<span class="muted">Never</span>'; } },
          { key: 'status', label: 'Status', render: function (a) { return ui.badge(u.titleCase(a.status), ASSIGN_KIND[a.status] || 'neutral'); } },
          { key: 'actions', label: '', sortable: false, align: 'right', render: function (a) {
            return (a.status === 'active' ? ui.button('Log', { icon: 'check', size: 'sm', action: 'log', id: a.id }) : '') +
              ui.iconButton('more', { action: 'a-more', id: a.id, title: 'More' });
          } }
        ]
      });
      panel.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action]');
        if (!b) return;
        var a = b.getAttribute('data-action');
        var refresh = function () { tabsApi.show('assignments'); };
        if (a === 'assign-member') { assignProgram(p, refresh); return; }
        var asg = store.get('programAssignments', b.getAttribute('data-id'));
        if (!asg) return;
        if (a === 'log') logSession(asg, p, refresh);
        if (a === 'a-more') {
          ui.dropdown(b, [
            { label: 'Session history', icon: 'list', onClick: function () { sessionHistory(asg, p, refresh); } },
            { label: 'Print member sheet', icon: 'printer', onClick: function () { printSheet(p, asg.memberId); } },
            asg.status === 'paused'
              ? { label: 'Resume', icon: 'play', onClick: function () { store.update('programAssignments', asg.id, { status: 'active' }); refresh(); } }
              : asg.status === 'active'
                ? { label: 'Pause', icon: 'pause', onClick: function () { store.update('programAssignments', asg.id, { status: 'paused' }); refresh(); } }
                : { label: 'Restart', icon: 'refresh', onClick: function () { store.update('programAssignments', asg.id, { status: 'active', startDate: u.todayISO(), completedSessions: [] }); refresh(); } },
            asg.status !== 'completed' ? { label: 'Mark completed', icon: 'checkCircle', onClick: function () { store.update('programAssignments', asg.id, { status: 'completed' }); refresh(); } } : null,
            { divider: true },
            { label: 'Remove assignment', icon: 'trash', danger: true, onClick: function () {
              ui.confirm('Remove ' + store.memberName(asg.memberId) + ' from this program?', { danger: true, okLabel: 'Remove' }).then(function (ok) {
                if (ok) { store.remove('programAssignments', asg.id); refresh(); }
              });
            } }
          ].filter(Boolean));
        }
      });
    }

    /* ----------------------------------------------- overview tab */
    function renderOverview(panel) {
      var muscles = {};
      var sets = 0;
      (p.days || []).forEach(function (d) {
        d.exercises.forEach(function (x) {
          var ex = store.get('exercises', x.exerciseId);
          if (!ex) return;
          var n = Number(x.sets) || 0;
          sets += n;
          muscles[ex.muscleGroup] = (muscles[ex.muscleGroup] || 0) + n;
        });
      });
      var labels = Object.keys(muscles).sort(function (a, b) { return muscles[b] - muscles[a]; });
      panel.innerHTML = '<div class="grid-2">' +
        ui.card('Weekly sets by muscle group', '<div class="pg-muscle-chart"></div>') +
        ui.card('At a glance', ui.keyValue([
          ['Goal', p.goal], ['Level', u.titleCase(p.level)], ['Duration', p.weeks + ' weeks'],
          ['Sessions per week', (p.days || []).length], ['Total sessions', totalSessions(p)],
          ['Weekly working sets', sets],
          ['Avg. session length', (p.days || []).length ? Math.round(u.avgBy(p.days, estimateMinutes)) + ' min' : '—'],
          ['Members on program', assignmentsFor(p.id).filter(function (a) { return a.status !== 'completed'; }).length],
          ['Last updated', u.fmtDate(p.updatedAt)]
        ])) + '</div>';
      var chartEl = panel.querySelector('.pg-muscle-chart');
      var draw = function () {
        GM.charts.bar(chartEl, { labels: labels, height: 240, series: [{ name: 'Sets / week', values: labels.map(function (l) { return muscles[l]; }) }] });
      };
      draw();
    }

    var tabEl = el.querySelector('.pg-tabs');
    tabsApi = ui.tabs(tabEl, [
      { id: 'builder', label: 'Builder', render: renderBuilder },
      { id: 'assignments', label: 'Assignments', count: assignmentsFor(p.id).length, render: renderAssignments },
      { id: 'overview', label: 'Overview', render: renderOverview }
    ], ctx.query.tab || 'builder', function (t) { GM.router.setQuery({ tab: t === 'builder' ? '' : t }); });
  }

  GM.programs = {
    completion: completion, totalSessions: totalSessions, assign: assignProgram, printSheet: printSheet,
    activeFor: function (memberId) {
      return store.list('programAssignments', function (a) { return a.memberId === memberId && a.status === 'active'; });
    }
  };

  GM.router.register('/programs', renderList);
  GM.router.register('/programs/:id', renderDetail);
  GM.nav.add({ path: '/programs', label: 'Programs', icon: 'list', section: 'Growth', order: 40 });
})(window.GM);
