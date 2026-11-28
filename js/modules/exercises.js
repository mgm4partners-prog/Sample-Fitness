/* ==========================================================================
   GymFlow - modules/exercises.js
   Exercise library: searchable catalogue, CRUD, CSV import/export and a
   muscle-group distribution chart. Also owns GM.training, the shared helpers
   and lazy demo seeding for the training collections (exercises, programs,
   programAssignments, measurements, goals).
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core', 'Full Body', 'Cardio'];
  var EQUIPMENT = ['Barbell', 'Dumbbell', 'Kettlebell', 'Cable', 'Machine', 'Bodyweight', 'Bands', 'Rower', 'Bike', 'Treadmill', 'Box', 'Medicine Ball'];
  var CATEGORIES = ['strength', 'cardio', 'mobility', 'plyometric'];
  var DIFFICULTY = ['beginner', 'intermediate', 'advanced'];
  var CATEGORY_COLOR = { strength: '#4f46e5', cardio: '#dc2626', mobility: '#059669', plyometric: '#d97706' };

  /* name, muscle group, equipment, category, difficulty, instructions */
  var LIBRARY = [
    ['Barbell Back Squat', 'Quads', 'Barbell', 'strength', 'intermediate', 'Bar on upper back, brace, sit hips back and down to parallel, drive up through mid-foot.'],
    ['Front Squat', 'Quads', 'Barbell', 'strength', 'advanced', 'Bar racked on front delts, elbows high, squat upright keeping the torso vertical.'],
    ['Goblet Squat', 'Quads', 'Kettlebell', 'strength', 'beginner', 'Hold the bell at the chest, squat between the knees, keep the chest tall.'],
    ['Leg Press', 'Quads', 'Machine', 'strength', 'beginner', 'Feet shoulder-width on the platform, lower until knees reach 90 degrees, press without locking out.'],
    ['Walking Lunge', 'Quads', 'Dumbbell', 'strength', 'beginner', 'Step forward, lower the back knee toward the floor, push through the front heel into the next step.'],
    ['Bulgarian Split Squat', 'Quads', 'Dumbbell', 'strength', 'intermediate', 'Rear foot elevated on a bench, lower straight down, keep the front knee tracking over toes.'],
    ['Leg Extension', 'Quads', 'Machine', 'strength', 'beginner', 'Extend the knees fully, pause, lower under control.'],
    ['Conventional Deadlift', 'Hamstrings', 'Barbell', 'strength', 'intermediate', 'Bar over mid-foot, hinge and grip, brace, push the floor away keeping the bar close.'],
    ['Romanian Deadlift', 'Hamstrings', 'Barbell', 'strength', 'intermediate', 'Soft knees, hinge at the hips sliding the bar down the thighs until a hamstring stretch, then drive hips forward.'],
    ['Lying Leg Curl', 'Hamstrings', 'Machine', 'strength', 'beginner', 'Curl heels toward glutes, squeeze, lower slowly.'],
    ['Nordic Hamstring Curl', 'Hamstrings', 'Bodyweight', 'strength', 'advanced', 'Ankles anchored, lower the torso forward as slowly as possible, push back up with the hands.'],
    ['Hip Thrust', 'Glutes', 'Barbell', 'strength', 'intermediate', 'Upper back on a bench, bar over hips, drive hips up to full extension, squeeze glutes.'],
    ['Glute Bridge', 'Glutes', 'Bodyweight', 'strength', 'beginner', 'Lie on your back, feet flat, lift hips until the body forms a straight line.'],
    ['Cable Kickback', 'Glutes', 'Cable', 'strength', 'beginner', 'Ankle strap attached, kick the leg back without arching the lower back.'],
    ['Standing Calf Raise', 'Calves', 'Machine', 'strength', 'beginner', 'Rise onto the balls of the feet, pause at the top, lower into a full stretch.'],
    ['Seated Calf Raise', 'Calves', 'Machine', 'strength', 'beginner', 'Knees under the pad, raise heels as high as possible, lower slowly.'],
    ['Barbell Bench Press', 'Chest', 'Barbell', 'strength', 'intermediate', 'Shoulder blades pinched, lower the bar to mid-chest, press up and slightly back.'],
    ['Incline Dumbbell Press', 'Chest', 'Dumbbell', 'strength', 'beginner', 'Bench at 30 degrees, press dumbbells up and together, lower to upper chest.'],
    ['Push-Up', 'Chest', 'Bodyweight', 'strength', 'beginner', 'Hands under shoulders, body rigid, lower chest to the floor, press back up.'],
    ['Cable Fly', 'Chest', 'Cable', 'strength', 'beginner', 'Slight elbow bend, sweep the handles together in front of the chest.'],
    ['Dips', 'Triceps', 'Bodyweight', 'strength', 'intermediate', 'Lower until the shoulders are just below the elbows, press back to lockout.'],
    ['Pull-Up', 'Back', 'Bodyweight', 'strength', 'intermediate', 'Hang with an overhand grip, pull the chest toward the bar, lower to full hang.'],
    ['Lat Pulldown', 'Back', 'Cable', 'strength', 'beginner', 'Pull the bar to the upper chest, drive elbows down, control the return.'],
    ['Barbell Row', 'Back', 'Barbell', 'strength', 'intermediate', 'Hinge to 45 degrees, row the bar to the lower ribs, keep the spine neutral.'],
    ['Single-Arm Dumbbell Row', 'Back', 'Dumbbell', 'strength', 'beginner', 'Hand and knee on a bench, row the dumbbell toward the hip.'],
    ['Seated Cable Row', 'Back', 'Cable', 'strength', 'beginner', 'Sit tall, pull the handle to the stomach, squeeze shoulder blades together.'],
    ['Face Pull', 'Shoulders', 'Cable', 'strength', 'beginner', 'Rope at eye height, pull toward the face with elbows high, rotate the hands out.'],
    ['Overhead Press', 'Shoulders', 'Barbell', 'strength', 'intermediate', 'Brace, press the bar overhead in a straight line, move the head through at the top.'],
    ['Dumbbell Shoulder Press', 'Shoulders', 'Dumbbell', 'strength', 'beginner', 'Seated or standing, press dumbbells overhead without arching the back.'],
    ['Lateral Raise', 'Shoulders', 'Dumbbell', 'strength', 'beginner', 'Raise the dumbbells out to the sides to shoulder height, lead with the elbows.'],
    ['Arnold Press', 'Shoulders', 'Dumbbell', 'strength', 'intermediate', 'Start palms facing you, rotate as you press overhead.'],
    ['Barbell Curl', 'Biceps', 'Barbell', 'strength', 'beginner', 'Elbows pinned at the sides, curl the bar up, lower slowly.'],
    ['Hammer Curl', 'Biceps', 'Dumbbell', 'strength', 'beginner', 'Neutral grip, curl the dumbbells keeping the wrists straight.'],
    ['Cable Curl', 'Biceps', 'Cable', 'strength', 'beginner', 'Face the stack, curl the bar to the shoulders, keep the elbows still.'],
    ['Triceps Pushdown', 'Triceps', 'Cable', 'strength', 'beginner', 'Elbows tucked, push the bar down to full extension.'],
    ['Skull Crusher', 'Triceps', 'Barbell', 'strength', 'intermediate', 'Lying on a bench, lower the bar toward the forehead by bending the elbows, extend back up.'],
    ['Overhead Triceps Extension', 'Triceps', 'Dumbbell', 'strength', 'beginner', 'Hold one dumbbell overhead with both hands, lower behind the head, extend.'],
    ['Plank', 'Core', 'Bodyweight', 'strength', 'beginner', 'Forearms under shoulders, body in a straight line, brace and breathe.'],
    ['Side Plank', 'Core', 'Bodyweight', 'strength', 'beginner', 'Stack the feet, lift the hips so the body forms a straight line.'],
    ['Hanging Leg Raise', 'Core', 'Bodyweight', 'strength', 'advanced', 'Hang from a bar, raise straight legs to hip height without swinging.'],
    ['Cable Woodchop', 'Core', 'Cable', 'strength', 'intermediate', 'Rotate through the torso pulling the handle diagonally across the body.'],
    ['Dead Bug', 'Core', 'Bodyweight', 'mobility', 'beginner', 'On your back, extend opposite arm and leg while keeping the lower back pressed down.'],
    ['Ab Wheel Rollout', 'Core', 'Bodyweight', 'strength', 'advanced', 'From kneeling, roll forward as far as you can control, pull back with the abs.'],
    ['Russian Twist', 'Core', 'Medicine Ball', 'strength', 'beginner', 'Seated with feet raised, rotate the ball from side to side.'],
    ['Kettlebell Swing', 'Full Body', 'Kettlebell', 'plyometric', 'intermediate', 'Hinge and hike the bell back, snap the hips forward to float it to chest height.'],
    ['Thruster', 'Full Body', 'Barbell', 'strength', 'advanced', 'Front squat into an overhead press in one fluid motion.'],
    ['Burpee', 'Full Body', 'Bodyweight', 'plyometric', 'intermediate', 'Drop to a push-up, jump the feet in, explode up with a jump.'],
    ['Turkish Get-Up', 'Full Body', 'Kettlebell', 'mobility', 'advanced', 'From lying to standing while holding a bell locked out overhead, then reverse.'],
    ['Farmer Carry', 'Full Body', 'Dumbbell', 'strength', 'beginner', 'Heavy weights at the sides, walk tall with short quick steps.'],
    ['Box Jump', 'Quads', 'Box', 'plyometric', 'intermediate', 'Swing the arms, jump onto the box landing softly, step down.'],
    ['Medicine Ball Slam', 'Full Body', 'Medicine Ball', 'plyometric', 'beginner', 'Lift the ball overhead and slam it into the floor as hard as possible.'],
    ['Jump Squat', 'Quads', 'Bodyweight', 'plyometric', 'beginner', 'Quarter squat then jump as high as possible, land softly.'],
    ['Rowing Intervals', 'Cardio', 'Rower', 'cardio', 'intermediate', 'Alternate hard 250m pieces with easy recovery strokes.'],
    ['Assault Bike Sprint', 'Cardio', 'Bike', 'cardio', 'advanced', 'All-out 20-second efforts with 40 seconds easy pedalling.'],
    ['Steady-State Cycling', 'Cardio', 'Bike', 'cardio', 'beginner', 'Hold a conversational pace for the full duration.'],
    ['Treadmill Incline Walk', 'Cardio', 'Treadmill', 'cardio', 'beginner', 'Brisk walk at 8-12% incline without holding the rails.'],
    ['Treadmill Intervals', 'Cardio', 'Treadmill', 'cardio', 'intermediate', 'Run fast for 1 minute, walk for 1 minute, repeat.'],
    ['Jump Rope', 'Cardio', 'Bodyweight', 'cardio', 'beginner', 'Small hops on the balls of the feet, turn the rope with the wrists.'],
    ['World’s Greatest Stretch', 'Full Body', 'Bodyweight', 'mobility', 'beginner', 'Lunge, place the hand inside the foot, rotate and reach to the ceiling.'],
    ['Hip 90/90 Switch', 'Glutes', 'Bodyweight', 'mobility', 'beginner', 'Seated with both knees at 90 degrees, rotate the legs from side to side.'],
    ['Cat-Cow', 'Back', 'Bodyweight', 'mobility', 'beginner', 'On hands and knees, alternate arching and rounding the spine with the breath.'],
    ['Band Pull-Apart', 'Shoulders', 'Bands', 'mobility', 'beginner', 'Arms straight, pull the band apart until it touches the chest.'],
    ['Couch Stretch', 'Quads', 'Bodyweight', 'mobility', 'beginner', 'Rear knee against a wall, squeeze the glute to open the hip flexor.']
  ];

  /* ---------------------------------------------------------- seeding */
  function hasCollection(name) { return store.COLLECTIONS.indexOf(name) !== -1; }

  function findExercise(name) {
    return store.list('exercises', function (e) { return e.name === name; })[0];
  }

  function seedPrograms(trainers) {
    var defs = [
      { name: 'Beginner Full Body', goal: 'General fitness', level: 'beginner', weeks: 6, desc: 'Three full-body sessions per week to build a base of strength and confidence.',
        days: [
          ['Day A', [['Goblet Squat', 3, '10', 90], ['Push-Up', 3, '8-12', 60], ['Seated Cable Row', 3, '12', 60], ['Plank', 3, '30s', 45]]],
          ['Day B', [['Romanian Deadlift', 3, '10', 90], ['Dumbbell Shoulder Press', 3, '10', 60], ['Lat Pulldown', 3, '12', 60], ['Dead Bug', 3, '10/side', 45]]],
          ['Day C', [['Walking Lunge', 3, '10/leg', 60], ['Incline Dumbbell Press', 3, '10', 60], ['Single-Arm Dumbbell Row', 3, '10/arm', 60], ['Farmer Carry', 3, '30m', 60]]]
        ] },
      { name: 'Strength 5x5', goal: 'Strength', level: 'intermediate', weeks: 12, desc: 'Classic linear progression on the big compound lifts.',
        days: [
          ['Workout A', [['Barbell Back Squat', 5, '5', 180], ['Barbell Bench Press', 5, '5', 180], ['Barbell Row', 5, '5', 150]]],
          ['Workout B', [['Barbell Back Squat', 5, '5', 180], ['Overhead Press', 5, '5', 180], ['Conventional Deadlift', 1, '5', 240]]]
        ] },
      { name: 'Fat Loss Conditioning', goal: 'Weight loss', level: 'intermediate', weeks: 8, desc: 'Metabolic circuits paired with steady cardio to maximise calorie burn.',
        days: [
          ['Circuit 1', [['Kettlebell Swing', 4, '15', 30], ['Burpee', 4, '10', 30], ['Medicine Ball Slam', 4, '12', 30], ['Rowing Intervals', 1, '10 min', 60]]],
          ['Circuit 2', [['Thruster', 4, '10', 45], ['Box Jump', 4, '8', 45], ['Jump Rope', 4, '60s', 30], ['Treadmill Intervals', 1, '15 min', 60]]],
          ['Recovery Cardio', [['Treadmill Incline Walk', 1, '30 min', 0], ['World’s Greatest Stretch', 2, '5/side', 30]]]
        ] },
      { name: 'Hypertrophy Upper/Lower', goal: 'Muscle gain', level: 'intermediate', weeks: 10, desc: 'Four-day split with moderate reps for muscle growth.',
        days: [
          ['Upper 1', [['Barbell Bench Press', 4, '8', 120], ['Barbell Row', 4, '8', 120], ['Lateral Raise', 3, '15', 60], ['Barbell Curl', 3, '12', 60], ['Triceps Pushdown', 3, '12', 60]]],
          ['Lower 1', [['Barbell Back Squat', 4, '8', 150], ['Romanian Deadlift', 3, '10', 120], ['Leg Extension', 3, '15', 60], ['Standing Calf Raise', 4, '12', 45]]],
          ['Upper 2', [['Incline Dumbbell Press', 4, '10', 90], ['Pull-Up', 4, '6-10', 120], ['Arnold Press', 3, '10', 60], ['Hammer Curl', 3, '12', 60], ['Skull Crusher', 3, '10', 60]]],
          ['Lower 2', [['Hip Thrust', 4, '10', 90], ['Bulgarian Split Squat', 3, '10/leg', 90], ['Lying Leg Curl', 3, '12', 60], ['Hanging Leg Raise', 3, '10', 60]]]
        ] },
      { name: 'Mobility & Core Reset', goal: 'Mobility', level: 'beginner', weeks: 4, desc: 'Short daily routines to restore range of motion and core control.',
        days: [
          ['Flow A', [['Cat-Cow', 2, '10', 0], ['Hip 90/90 Switch', 2, '8/side', 0], ['Dead Bug', 3, '8/side', 30], ['Side Plank', 3, '20s/side', 30]]],
          ['Flow B', [['World’s Greatest Stretch', 2, '5/side', 0], ['Couch Stretch', 2, '45s/side', 0], ['Band Pull-Apart', 3, '15', 30], ['Plank', 3, '40s', 30]]]
        ] }
    ];
    return store.insertMany('programs', defs.map(function (d, i) {
      return {
        name: d.name, goal: d.goal, level: d.level, weeks: d.weeks, description: d.desc, active: true,
        trainerId: trainers.length ? trainers[i % trainers.length].id : '',
        days: d.days.map(function (day) {
          return {
            name: day[0],
            exercises: day[1].map(function (x) {
              var ex = findExercise(x[0]);
              return { exerciseId: ex ? ex.id : '', sets: x[1], reps: x[2], restSec: x[3], notes: '' };
            }).filter(function (x) { return x.exerciseId; })
          };
        })
      };
    }));
  }

  function ensureSeed() {
    var needed = ['exercises', 'programs', 'programAssignments', 'measurements', 'goals'];
    for (var i = 0; i < needed.length; i++) if (!hasCollection(needed[i])) return false;
    var rng = u.createRng(424242);
    var today = u.startOfDay(new Date());

    if (!store.count('exercises')) {
      store.insertMany('exercises', LIBRARY.map(function (e) {
        return { name: e[0], muscleGroup: e[1], equipment: e[2], category: e[3], difficulty: e[4], instructions: e[5], videoNote: '' };
      }));
    }
    var active = store.list('members', function (m) { return m.status === 'active'; });
    if (!store.count('programs')) {
      var programs = seedPrograms(store.list('trainers', function (t) { return t.active !== false; }));
      var assignments = [];
      rng.sample(active, Math.min(18, active.length)).forEach(function (m) {
        var p = rng.pick(programs);
        var start = u.addDays(today, -rng.int(3, p.weeks * 7));
        var total = p.weeks * p.days.length;
        var elapsedDays = u.diffDays(today, start);
        var done = Math.min(total, Math.floor(elapsedDays / 7 * p.days.length * (0.5 + rng.next() * 0.5)));
        var sessions = [];
        for (var s = 0; s < done; s++) {
          sessions.push({ date: u.isoDate(u.addDays(start, Math.floor(s * 7 / p.days.length))), dayIndex: s % p.days.length });
        }
        assignments.push({
          programId: p.id, memberId: m.id, startDate: u.isoDate(start),
          status: done >= total ? 'completed' : rng.chance(0.1) ? 'paused' : 'active', completedSessions: sessions
        });
      });
      store.insertMany('programAssignments', assignments);
    }
    if (!store.count('measurements')) {
      var rows = [], goals = [];
      rng.sample(active, Math.min(30, active.length)).forEach(function (m, idx) {
        var losing = rng.chance(0.65);
        var weight = rng.int(55, 110) + rng.next();
        var bf = rng.int(14, 34) + rng.next();
        var waist = rng.int(68, 105);
        var hr = rng.int(58, 80);
        var points = rng.int(4, 7);
        for (var k = points - 1; k >= 0; k--) {
          var date = u.addDays(today, -k * 28 - rng.int(0, 6));
          rows.push({
            memberId: m.id, date: u.isoDate(date), weight: u.round(weight, 1), bodyFat: u.round(bf, 1),
            chest: rng.int(85, 115), waist: u.round(waist, 1), hips: rng.int(88, 112), arms: rng.int(27, 40), thighs: rng.int(48, 64),
            restingHR: hr, notes: k === points - 1 ? 'Baseline assessment' : ''
          });
          weight += losing ? -(0.4 + rng.next() * 1.4) : (rng.next() * 0.9 - 0.2);
          bf += losing ? -(0.2 + rng.next() * 0.8) : -(rng.next() * 0.4);
          waist += losing ? -(0.3 + rng.next() * 1.2) : (rng.next() * 0.6 - 0.3);
          hr = Math.max(48, hr - rng.int(0, 2));
        }
        if (idx % 3 !== 2) {
          var first = rows[rows.length - points];
          var metric = losing ? 'weight' : 'bodyFat';
          var startValue = first[metric];
          goals.push({
            memberId: m.id, metric: metric,
            title: losing ? 'Lose ' + Math.round(startValue * 0.08) + ' kg' : 'Drop body fat to ' + Math.round(startValue - 4) + '%',
            startValue: startValue, target: losing ? u.round(startValue * 0.92, 1) : u.round(startValue - 4, 1),
            deadline: u.isoDate(u.addDays(today, rng.int(-20, 120))), status: 'active'
          });
        }
      });
      store.insertMany('measurements', rows);
      store.insertMany('goals', goals);
    }
    return true;
  }

  function guard(el) {
    if (ensureSeed()) return true;
    el.innerHTML = ui.emptyState({
      icon: 'database', title: 'Training data not available',
      message: 'The training collections are not registered in the data store yet.'
    });
    return false;
  }

  /* --------------------------------------------------------- helpers */
  function exerciseFields() {
    return [
      { name: 'name', label: 'Exercise name', required: true },
      { name: 'muscleGroup', label: 'Muscle group', type: 'select', options: MUSCLES, required: true, col: 'half' },
      { name: 'equipment', label: 'Equipment', type: 'select', options: EQUIPMENT, required: true, col: 'half' },
      { name: 'category', label: 'Category', type: 'select', options: CATEGORIES.map(function (c) { return { value: c, label: u.titleCase(c) }; }), required: true, col: 'half' },
      { name: 'difficulty', label: 'Difficulty', type: 'select', options: DIFFICULTY.map(function (c) { return { value: c, label: u.titleCase(c) }; }), required: true, col: 'half' },
      { name: 'instructions', label: 'Coaching instructions', type: 'textarea', rows: 4 },
      { name: 'videoNote', label: 'Video / reference note', placeholder: 'e.g. Demo video on the studio tablet, folder 3' }
    ];
  }

  function openExerciseForm(ex, onSaved) {
    ui.formModal({
      title: ex ? 'Edit exercise' : 'New exercise',
      fields: exerciseFields(),
      values: ex || { category: 'strength', difficulty: 'beginner' },
      onSubmit: function (v) {
        var dup = store.list('exercises', function (e) { return e.name.toLowerCase() === v.name.toLowerCase() && (!ex || e.id !== ex.id); });
        if (dup.length) return { errors: { name: 'An exercise with this name already exists' } };
        var saved = ex ? store.update('exercises', ex.id, v) : store.insert('exercises', v);
        ui.toast(ex ? 'Exercise updated' : 'Exercise added', 'success');
        if (onSaved) onSaved(saved);
      }
    });
  }

  function programsUsing(exId) {
    return store.list('programs', function (p) {
      return (p.days || []).some(function (d) { return (d.exercises || []).some(function (x) { return x.exerciseId === exId; }); });
    });
  }

  function categoryBadge(cat) {
    return '<span class="ex-cat" style="--c:' + (CATEGORY_COLOR[cat] || '#64748b') + '">' + u.esc(u.titleCase(cat || '')) + '</span>';
  }

  function difficultyDots(d) {
    var n = DIFFICULTY.indexOf(d) + 1;
    return '<span class="ex-diff" title="' + u.esc(u.titleCase(d || '')) + '">' +
      [1, 2, 3].map(function (i) { return '<i class="' + (i <= n ? 'on' : '') + '"></i>'; }).join('') + '</span>';
  }

  function showDetail(ex, onChange) {
    var used = programsUsing(ex.id);
    var body =
      '<div class="ex-detail">' +
      '<div class="ex-detail-head"><div class="ex-detail-icon" style="--c:' + (CATEGORY_COLOR[ex.category] || '#64748b') + '">' + icon('dumbbell', 26) + '</div>' +
      '<div><div class="ex-tags">' + categoryBadge(ex.category) + ui.badge(ex.muscleGroup, 'primary') + ui.badge(ex.equipment, 'neutral') + '</div>' +
      '<div class="ex-detail-diff">Difficulty: ' + difficultyDots(ex.difficulty) + ' ' + u.esc(u.titleCase(ex.difficulty)) + '</div></div></div>' +
      '<h4>How to perform</h4><p class="ex-instructions">' + u.esc(ex.instructions || 'No instructions yet.') + '</p>' +
      (ex.videoNote ? '<p class="muted">' + icon('play', 14) + ' ' + u.esc(ex.videoNote) + '</p>' : '') +
      '<h4>Used in programs (' + used.length + ')</h4>' +
      (used.length ? '<ul class="ex-used">' + used.map(function (p) {
        return '<li><a href="#/programs/' + p.id + '">' + u.esc(p.name) + '</a> <span class="muted">' + u.esc(p.goal || '') + '</span></li>';
      }).join('') + '</ul>' : '<p class="muted">Not part of any program yet.</p>') +
      '</div>';
    ui.modal({
      title: ex.name, body: body, size: 'md',
      actions: [
        { label: 'Delete', kind: 'ghost', icon: 'trash', onClick: function (close) {
          var msg = used.length ? 'This exercise is used in ' + used.length + ' program(s); it will be removed from them. Delete anyway?' : 'Delete this exercise?';
          ui.confirm(msg, { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (!ok) return;
            used.forEach(function (p) {
              store.update('programs', p.id, {
                days: p.days.map(function (d) {
                  return { name: d.name, exercises: d.exercises.filter(function (x) { return x.exerciseId !== ex.id; }) };
                })
              });
            });
            store.remove('exercises', ex.id);
            ui.toast('Exercise deleted', 'success');
            close();
            if (onChange) onChange();
          });
        } },
        { label: 'Edit', kind: 'primary', icon: 'edit', onClick: function (close) { close(); openExerciseForm(ex, onChange); } }
      ]
    });
  }

  /* -------------------------------------------------------------- CSV */
  var CSV_COLUMNS = [
    { key: 'name', label: 'name' }, { key: 'muscleGroup', label: 'muscleGroup' }, { key: 'equipment', label: 'equipment' },
    { key: 'category', label: 'category' }, { key: 'difficulty', label: 'difficulty' }, { key: 'instructions', label: 'instructions' },
    { key: 'videoNote', label: 'videoNote' }
  ];

  function exportCSV(rows) {
    u.download('exercises-' + u.todayISO() + '.csv', u.toCSV(rows, CSV_COLUMNS), 'text/csv;charset=utf-8');
    ui.toast('Exported ' + rows.length + ' exercises', 'success');
  }

  function normalizeImported(r) {
    function val(keys) {
      for (var i = 0; i < keys.length; i++) {
        var k = Object.keys(r).filter(function (x) { return x.toLowerCase().replace(/[\s_]/g, '') === keys[i]; })[0];
        if (k && r[k] !== '') return String(r[k]).trim();
      }
      return '';
    }
    var cat = val(['category', 'type']).toLowerCase();
    var diff = val(['difficulty', 'level']).toLowerCase();
    var muscle = val(['musclegroup', 'muscle', 'bodypart']);
    var equip = val(['equipment', 'gear']);
    return {
      name: val(['name', 'exercise', 'exercisename']),
      muscleGroup: MUSCLES.filter(function (m) { return m.toLowerCase() === muscle.toLowerCase(); })[0] || muscle || 'Full Body',
      equipment: EQUIPMENT.filter(function (m) { return m.toLowerCase() === equip.toLowerCase(); })[0] || equip || 'Bodyweight',
      category: CATEGORIES.indexOf(cat) !== -1 ? cat : 'strength',
      difficulty: DIFFICULTY.indexOf(diff) !== -1 ? diff : 'beginner',
      instructions: val(['instructions', 'description', 'cues']),
      videoNote: val(['videonote', 'video', 'link'])
    };
  }

  function importCSV(onDone) {
    var body = u.createEl('div', { class: 'ex-import' });
    body.innerHTML =
      '<p class="muted">Columns: <code>name, muscleGroup, equipment, category, difficulty, instructions, videoNote</code>. Existing names are skipped.</p>' +
      '<input type="file" accept=".csv,text/csv" class="input">' +
      '<div class="ex-import-preview"></div>';
    var parsed = [];
    var m = ui.modal({
      title: 'Import exercises', body: body, size: 'lg',
      actions: [
        { label: 'Download template', kind: 'ghost', icon: 'download', onClick: function () {
          u.download('exercise-template.csv', u.toCSV([{ name: 'Example Squat', muscleGroup: 'Quads', equipment: 'Barbell', category: 'strength', difficulty: 'beginner', instructions: 'Describe the movement', videoNote: '' }], CSV_COLUMNS), 'text/csv');
        } },
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Import', kind: 'primary', onClick: function (close) {
          var fresh = parsed.filter(function (r) { return r._status === 'new'; }).map(function (r) {
            var c = Object.assign({}, r); delete c._status; return c;
          });
          if (!fresh.length) { ui.toast('Nothing new to import', 'warning'); return; }
          store.insertMany('exercises', fresh);
          ui.toast('Imported ' + fresh.length + ' exercises', 'success');
          close();
          if (onDone) onDone();
        } }
      ]
    });
    body.querySelector('input[type=file]').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      u.readFileAsText(file).then(function (text) {
        var existing = {};
        store.all('exercises').forEach(function (x) { existing[x.name.toLowerCase()] = 1; });
        var seen = {};
        parsed = u.parseCSV(text).map(normalizeImported).map(function (r) {
          var key = r.name.toLowerCase();
          r._status = !r.name ? 'invalid' : existing[key] ? 'exists' : seen[key] ? 'duplicate' : 'new';
          seen[key] = 1;
          return r;
        });
        var counts = u.countBy(parsed, '_status');
        m.body.querySelector('.ex-import-preview').innerHTML =
          '<div class="ex-import-summary">' + ui.badge((counts['new'] || 0) + ' new', 'success') + ' ' +
          ui.badge((counts.exists || 0) + ' already exist', 'neutral') + ' ' +
          ui.badge(((counts.invalid || 0) + (counts.duplicate || 0)) + ' skipped', 'warning') + '</div>' +
          '<div class="table-scroll"><table class="data-table"><thead><tr><th>Name</th><th>Muscle</th><th>Equipment</th><th>Category</th><th>Status</th></tr></thead><tbody>' +
          parsed.slice(0, 100).map(function (r) {
            return '<tr><td>' + u.esc(r.name || '—') + '</td><td>' + u.esc(r.muscleGroup) + '</td><td>' + u.esc(r.equipment) + '</td><td>' +
              u.esc(r.category) + '</td><td>' + ui.badge(r._status, r._status === 'new' ? 'success' : r._status === 'exists' ? 'neutral' : 'warning') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }).catch(function () { ui.toast('Could not read that file', 'danger'); });
    });
  }

  /* ------------------------------------------------------------- page */
  function renderLibrary(ctx) {
    var el = ctx.el;
    if (!guard(el)) return;
    var state = {
      q: ctx.query.q || '', muscle: ctx.query.muscle || '', equipment: ctx.query.equipment || '',
      category: ctx.query.category || '', difficulty: ctx.query.difficulty || '', view: ctx.query.view || 'grid'
    };
    var cleanup = [];

    function filtered() {
      return u.sortBy(store.list('exercises', function (e) {
        return (!state.muscle || e.muscleGroup === state.muscle) &&
          (!state.equipment || e.equipment === state.equipment) &&
          (!state.category || e.category === state.category) &&
          (!state.difficulty || e.difficulty === state.difficulty) &&
          u.matchesSearch(e, state.q, ['name', 'muscleGroup', 'equipment', 'instructions']);
      }), 'name');
    }

    el.innerHTML =
      ui.pageHeader({
        title: 'Exercise Library', subtitle: store.count('exercises') + ' exercises available to programs and coaches',
        actions: ui.button('Import', { icon: 'upload', action: 'import' }) + ui.button('Export', { icon: 'download', action: 'export' }) +
          ui.button('New exercise', { icon: 'plus', kind: 'primary', action: 'new' })
      }) +
      '<div class="ex-layout">' +
      '<div class="ex-main">' +
      '<div class="ex-filters card"><div class="search-box">' + icon('search', 16) +
      '<input type="search" class="input" data-f="q" placeholder="Search exercises…" value="' + u.esc(state.q) + '"></div>' +
      ui.filterSelect('muscle', 'All muscles', MUSCLES, state.muscle) +
      ui.filterSelect('equipment', 'All equipment', EQUIPMENT, state.equipment) +
      ui.filterSelect('category', 'All categories', CATEGORIES.map(function (c) { return { value: c, label: u.titleCase(c) }; }), state.category) +
      ui.filterSelect('difficulty', 'All levels', DIFFICULTY.map(function (c) { return { value: c, label: u.titleCase(c) }; }), state.difficulty) +
      ui.segmented('view', [{ value: 'grid', label: 'Grid', icon: 'grid' }, { value: 'table', label: 'Table', icon: 'list' }], state.view) +
      '</div><div class="ex-results"></div></div>' +
      '<aside class="ex-side">' +
      ui.card('By muscle group', '<div class="ex-chart"></div>') +
      ui.card('By category', '<div class="ex-cat-chart"></div>') +
      '</aside></div>';

    var results = el.querySelector('.ex-results');

    function renderResults() {
      var rows = filtered();
      if (state.view === 'table') {
        results.innerHTML = '<div class="card"><div class="ex-table"></div></div>';
        ui.table({
          el: results.querySelector('.ex-table'), rows: rows, pageSize: 20,
          columns: [
            { key: 'name', label: 'Exercise', render: function (r) { return '<strong>' + u.esc(r.name) + '</strong>'; } },
            { key: 'muscleGroup', label: 'Muscle' },
            { key: 'equipment', label: 'Equipment' },
            { key: 'category', label: 'Category', render: function (r) { return categoryBadge(r.category); } },
            { key: 'difficulty', label: 'Level', sortValue: function (r) { return DIFFICULTY.indexOf(r.difficulty); }, render: function (r) { return difficultyDots(r.difficulty); } },
            { key: 'used', label: 'Programs', align: 'right', sortValue: function (r) { return programsUsing(r.id).length; }, render: function (r) { return String(programsUsing(r.id).length); } }
          ],
          onRowClick: function (r) { showDetail(r, refresh); },
          empty: 'No exercises match these filters'
        });
      } else {
        results.innerHTML = rows.length ? '<div class="ex-grid">' + rows.map(function (e) {
          return '<button type="button" class="ex-card" data-id="' + e.id + '" style="--c:' + (CATEGORY_COLOR[e.category] || '#64748b') + '">' +
            '<div class="ex-card-top">' + categoryBadge(e.category) + difficultyDots(e.difficulty) + '</div>' +
            '<div class="ex-card-name">' + u.esc(e.name) + '</div>' +
            '<div class="ex-card-meta">' + icon('target', 13) + u.esc(e.muscleGroup) + '<span>·</span>' + u.esc(e.equipment) + '</div>' +
            '<p class="ex-card-desc">' + u.esc(u.truncate(e.instructions, 90)) + '</p></button>';
        }).join('') + '</div>' : ui.emptyState({ icon: 'search', title: 'No exercises found', message: 'Try clearing a filter or adding a new exercise.' });
      }
    }

    function renderCharts() {
      var all = store.all('exercises');
      var counts = u.countBy(all, 'muscleGroup');
      var labels = MUSCLES.filter(function (m) { return counts[m]; });
      GM.charts.bar(el.querySelector('.ex-chart'), {
        labels: labels.map(function (l) { return l.split(' ')[0]; }), height: 220,
        series: [{ name: 'Exercises', values: labels.map(function (l) { return counts[l]; }), color: '#4f46e5' }]
      });
      var cc = u.countBy(all, 'category');
      GM.charts.donut(el.querySelector('.ex-cat-chart'), {
        height: 180, centerLabel: 'exercises',
        items: CATEGORIES.map(function (c) { return { label: u.titleCase(c), value: cc[c] || 0, color: CATEGORY_COLOR[c] }; })
      });
    }

    function refresh() {
      el.querySelector('.page-subtitle').textContent = store.count('exercises') + ' exercises available to programs and coaches';
      renderResults();
      renderCharts();
    }

    function syncQuery() {
      GM.router.setQuery({ q: state.q, muscle: state.muscle, equipment: state.equipment, category: state.category, difficulty: state.difficulty, view: state.view === 'grid' ? '' : state.view });
    }

    el.querySelector('[data-f="q"]').addEventListener('input', u.debounce(function (e) {
      state.q = e.target.value.trim(); syncQuery(); renderResults();
    }, 150));
    u.$$('[data-filter]', el).forEach(function (s) {
      s.addEventListener('change', function () { state[s.getAttribute('data-filter')] = s.value; syncQuery(); renderResults(); });
    });
    ui.bindSegmented(el, 'view', function (v) { state.view = v; syncQuery(); renderResults(); });
    results.addEventListener('click', function (e) {
      var card = e.target.closest('.ex-card');
      if (card) showDetail(store.get('exercises', card.getAttribute('data-id')), refresh);
    });
    el.querySelector('.page-actions').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'new') openExerciseForm(null, refresh);
      if (a === 'export') exportCSV(filtered());
      if (a === 'import') importCSV(refresh);
    });

    renderResults();
    renderCharts();
    cleanup.push(GM.charts.autoResize(el.querySelector('.ex-chart'), renderCharts));
    return function () { cleanup.forEach(function (fn) { fn(); }); };
  }

  /* ---------------------------------------------- exercise picker */
  function pickExercises(opts) {
    // Multi-select picker used by the program builder. opts.onPick(arrayOfExercises)
    opts = opts || {};
    var chosen = [];
    var body = u.createEl('div', { class: 'ex-picker' });
    body.innerHTML =
      '<div class="ex-picker-bar"><div class="search-box">' + icon('search', 16) +
      '<input type="search" class="input" placeholder="Search exercises…" autofocus></div>' +
      ui.filterSelect('muscle', 'All muscles', MUSCLES, '') +
      ui.filterSelect('category', 'All categories', CATEGORIES.map(function (c) { return { value: c, label: u.titleCase(c) }; }), '') + '</div>' +
      '<div class="ex-picker-list"></div><div class="ex-picker-chosen muted">No exercises selected</div>';
    var list = body.querySelector('.ex-picker-list');
    var input = body.querySelector('input[type=search]');
    function render() {
      var muscle = body.querySelector('[data-filter="muscle"]').value;
      var cat = body.querySelector('[data-filter="category"]').value;
      var rows = u.sortBy(store.list('exercises', function (e) {
        return (!muscle || e.muscleGroup === muscle) && (!cat || e.category === cat) &&
          u.matchesSearch(e, input.value.trim(), ['name', 'muscleGroup', 'equipment']);
      }), 'name');
      list.innerHTML = rows.length ? rows.map(function (e) {
        var on = chosen.indexOf(e.id) !== -1;
        return '<button type="button" class="ex-pick' + (on ? ' selected' : '') + '" data-id="' + e.id + '">' +
          '<span class="ex-pick-check">' + (on ? icon('check', 14) : '') + '</span>' +
          '<span class="ex-pick-name">' + u.esc(e.name) + '<small>' + u.esc(e.muscleGroup + ' · ' + e.equipment) + '</small></span>' +
          categoryBadge(e.category) + '</button>';
      }).join('') : '<p class="muted pad">No matches.</p>';
    }
    function renderChosen() {
      body.querySelector('.ex-picker-chosen').innerHTML = chosen.length
        ? '<strong>' + chosen.length + ' selected:</strong> ' + chosen.map(function (id) { return u.esc((store.get('exercises', id) || {}).name || ''); }).join(', ')
        : 'No exercises selected';
    }
    input.addEventListener('input', u.debounce(render, 120));
    u.$$('[data-filter]', body).forEach(function (s) { s.addEventListener('change', render); });
    list.addEventListener('click', function (e) {
      var b = e.target.closest('.ex-pick');
      if (!b) return;
      var id = b.getAttribute('data-id');
      var i = chosen.indexOf(id);
      if (i === -1) chosen.push(id); else chosen.splice(i, 1);
      render(); renderChosen();
    });
    ui.modal({
      title: opts.title || 'Add exercises', body: body, size: 'lg',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Add selected', kind: 'primary', icon: 'plus', onClick: function (close) {
          if (!chosen.length) { ui.toast('Select at least one exercise', 'warning'); return; }
          close();
          opts.onPick(chosen.map(function (id) { return store.get('exercises', id); }).filter(Boolean));
        } }
      ]
    });
    render();
  }

  GM.training = {
    MUSCLES: MUSCLES, EQUIPMENT: EQUIPMENT, CATEGORIES: CATEGORIES, DIFFICULTY: DIFFICULTY, CATEGORY_COLOR: CATEGORY_COLOR,
    ensureSeed: ensureSeed, guard: guard, pickExercises: pickExercises, showExercise: showDetail,
    categoryBadge: categoryBadge, difficultyDots: difficultyDots, openExerciseForm: openExerciseForm
  };

  GM.router.register('/exercises', renderLibrary);
  GM.nav.add({ path: '/exercises', label: 'Exercise Library', icon: 'dumbbell', section: 'Growth', order: 30 });
})(window.GM);
