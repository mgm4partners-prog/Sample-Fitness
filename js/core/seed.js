/* ==========================================================================
   GymFlow - core/seed.js
   Generates deterministic, entirely fictional demo data on first launch.
   Emails use the reserved example.com domain and phones use the 555 range,
   so no real personal information is ever created.
   GM.seed.run()   - populate empty store
   GM.seed.reset() - wipe everything and populate again
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, store = GM.store;

  var FIRST = ['Alex', 'Jordan', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Jamie', 'Avery', 'Quinn', 'Parker',
    'Drew', 'Reese', 'Skyler', 'Rowan', 'Emerson', 'Finley', 'Harper', 'Hayden', 'Kendall', 'Logan',
    'Marlowe', 'Nova', 'Oakley', 'Peyton', 'Sage', 'Tatum', 'Blair', 'Cameron', 'Dakota', 'Ellis',
    'Frankie', 'Gray', 'Indigo', 'Jules', 'Kai', 'Lane', 'Milan', 'Noel', 'Remy', 'Shay'];
  var LAST = ['Rivera', 'Brooks', 'Hayes', 'Foster', 'Bennett', 'Coleman', 'Dalton', 'Ellison', 'Fleming', 'Garner',
    'Holloway', 'Irwin', 'Jennings', 'Kessler', 'Lambert', 'Mercer', 'Norris', 'Oakes', 'Prescott', 'Quill',
    'Ramsey', 'Sutton', 'Thornton', 'Underwood', 'Vance', 'Whitaker', 'Yardley', 'Zimmer', 'Ashford', 'Barlow'];
  var STREETS = ['Maple Ave', 'Oak St', 'Cedar Ln', 'Pine Rd', 'Elm Ct', 'Birch Way', 'Willow Dr', 'Aspen Blvd'];
  var TAGS = ['student', 'corporate', 'senior', 'referral', 'early-bird', 'night-owl', 'competitor', 'rehab'];

  function email(first, last, n) {
    return (first + '.' + last + (n ? n : '')).toLowerCase() + '@example.com';
  }
  function phone(rng) { return '(555) 01' + u.pad(rng.int(0, 99)) + '-' + u.pad(rng.int(0, 9999), 4); }

  function run() {
    var rng = u.createRng(20261128);
    var today = u.startOfDay(new Date());
    var iso = u.isoDate;

    /* --------------------------------------------------------- plans */
    var plans = store.insertMany('plans', [
      { name: 'Basic Monthly', price: 39, durationDays: 30, billing: 'monthly', signupFee: 25, classCredits: 4, active: true, color: '#0891b2', features: ['Gym floor access', '4 classes / month', 'Locker room'] },
      { name: 'Premium Monthly', price: 69, durationDays: 30, billing: 'monthly', signupFee: 0, classCredits: 0, active: true, color: '#4f46e5', features: ['Unlimited classes', 'Gym floor access', 'Sauna & pool', '1 PT intro session'] },
      { name: 'Quarterly Saver', price: 179, durationDays: 90, billing: 'quarterly', signupFee: 0, classCredits: 0, active: true, color: '#059669', features: ['Unlimited classes', 'Gym floor access', 'Sauna & pool'] },
      { name: 'Annual Elite', price: 649, durationDays: 365, billing: 'annual', signupFee: 0, classCredits: 0, active: true, color: '#d97706', features: ['Everything in Premium', 'Monthly body scan', 'Guest passes (12/yr)', 'Towel service'] },
      { name: 'Student', price: 29, durationDays: 30, billing: 'monthly', signupFee: 0, classCredits: 8, active: true, color: '#db2777', features: ['Valid student ID', 'Gym floor access', '8 classes / month'] },
      { name: '10-Visit Pass', price: 99, durationDays: 120, billing: 'one-time', signupFee: 0, classCredits: 10, active: true, color: '#7c3aed', features: ['10 visits within 4 months', 'Any class or gym floor'] }
    ]);

    /* ------------------------------------------------------ trainers */
    var specialties = [['Strength', 'Powerlifting'], ['Yoga', 'Mobility'], ['HIIT', 'Boxing'], ['Cycling', 'Endurance'],
      ['Pilates', 'Rehab'], ['Dance', 'Cardio'], ['Aquatics', 'Swimming'], ['Nutrition', 'Weight loss']];
    var trainers = store.insertMany('trainers', specialties.map(function (sp, i) {
      var f = FIRST[i * 3 % FIRST.length], l = LAST[(i * 7 + 3) % LAST.length];
      return {
        firstName: f, lastName: l, email: email(f, l, 't'), phone: phone(rng), specialties: sp,
        hourlyRate: 35 + rng.int(0, 6) * 5, active: true, color: u.PALETTE[i % u.PALETTE.length],
        hireDate: iso(u.addDays(today, -rng.int(120, 1600))),
        bio: 'Certified coach focused on ' + sp.join(' and ').toLowerCase() + '. Loves helping members hit new goals.'
      };
    }));

    /* --------------------------------------------------------- staff */
    var staffRoles = ['Manager', 'Front Desk', 'Front Desk', 'Front Desk', 'Sales', 'Cleaner', 'Maintenance'];
    var staff = store.insertMany('staff', staffRoles.map(function (role, i) {
      var f = FIRST[(i * 5 + 11) % FIRST.length], l = LAST[(i * 3 + 17) % LAST.length];
      return {
        firstName: f, lastName: l, role: role, email: email(f, l, 's'), phone: phone(rng),
        hireDate: iso(u.addDays(today, -rng.int(60, 1400))),
        hourlyWage: role === 'Manager' ? 32 : role === 'Sales' ? 22 : 18 + rng.int(0, 3),
        status: 'active', color: u.PALETTE[(i + 3) % u.PALETTE.length]
      };
    }));

    /* ------------------------------------------------------- shifts */
    var shifts = [];
    var weekStart = u.startOfWeek(today, 1);
    [-7, 0, 7].forEach(function (offset) {
      for (var d = 0; d < 7; d++) {
        var date = iso(u.addDays(weekStart, offset + d));
        staff.forEach(function (s, si) {
          if (s.role === 'Manager' && d >= 5) return;
          if ((si + d) % 4 === 3) return;
          var morning = (si + d) % 2 === 0;
          shifts.push({
            staffId: s.id, date: date,
            start: morning ? '06:00' : '14:00', end: morning ? '14:00' : '22:00',
            area: s.role === 'Front Desk' ? 'Reception' : s.role === 'Cleaner' ? 'Locker rooms' : s.role === 'Maintenance' ? 'Main Floor' : 'Office',
            notes: ''
          });
        });
      }
    });
    store.insertMany('shifts', shifts);

    /* ------------------------------------------------------- classes */
    var CLASS_DEFS = [
      ['Sunrise Yoga', 'Yoga', 1, 'Studio A', '06:30', 60, 20, 'all'],
      ['HIIT Blast', 'HIIT', 2, 'Main Floor', '07:00', 45, 24, 'intermediate'],
      ['Power Cycle', 'Cycling', 3, 'Cycle Room', '12:15', 45, 22, 'all'],
      ['Strength Foundations', 'Strength', 0, 'Main Floor', '17:30', 60, 14, 'beginner'],
      ['Core Pilates', 'Pilates', 4, 'Studio B', '09:00', 50, 16, 'all'],
      ['Boxing Bootcamp', 'Boxing', 2, 'Studio A', '18:30', 60, 18, 'intermediate'],
      ['Dance Cardio', 'Dance', 5, 'Studio B', '19:00', 50, 25, 'all'],
      ['Aqua Fit', 'Aquatics', 6, 'Pool', '10:00', 45, 15, 'beginner'],
      ['Mobility Flow', 'Mobility', 1, 'Studio A', '20:00', 40, 20, 'all'],
      ['Olympic Lifting', 'Strength', 0, 'Main Floor', '19:00', 75, 10, 'advanced'],
      ['Spin Express', 'Cycling', 3, 'Cycle Room', '06:00', 30, 22, 'intermediate'],
      ['Vinyasa Flow', 'Yoga', 1, 'Studio B', '18:00', 60, 20, 'intermediate']
    ];
    var DAYS_FOR = [[1, 3, 5], [1, 2, 4], [2, 4], [1, 3], [2, 6], [3, 5], [4], [6, 0], [1, 4], [2, 5], [1, 3, 5], [0, 3]];
    var classRecords = [];
    CLASS_DEFS.forEach(function (c, i) {
      DAYS_FOR[i].forEach(function (day) {
        classRecords.push({
          name: c[0], category: c[1], trainerId: trainers[c[2]].id, room: c[3], dayOfWeek: day,
          startTime: c[4], durationMin: c[5], capacity: c[6], level: c[7], active: true,
          color: trainers[c[2]].color,
          description: c[0] + ' — a ' + c[5] + '-minute ' + c[1].toLowerCase() + ' session for ' + (c[7] === 'all' ? 'all levels' : c[7] + ' members') + '.'
        });
      });
    });
    var classes = store.insertMany('classes', classRecords);

    /* ------------------------------------------------------- members */
    var members = [];
    var usedNames = {};
    for (var i = 0; i < 160; i++) {
      var f = rng.pick(FIRST), l = rng.pick(LAST);
      var key = f + l;
      usedNames[key] = (usedNames[key] || 0) + 1;
      var plan = rng.pick(plans);
      var joinDate = u.addDays(today, -rng.int(5, 720));
      var start = u.addDays(today, -rng.int(0, plan.durationDays - 1));
      if (start < joinDate) start = joinDate;
      var end = u.addDays(start, plan.durationDays);
      var roll = rng.next();
      var status = 'active';
      if (roll < 0.08) { status = 'expired'; end = u.addDays(today, -rng.int(3, 90)); start = u.addDays(end, -plan.durationDays); }
      else if (roll < 0.13) status = 'frozen';
      else if (roll < 0.17) status = 'cancelled';
      members.push({
        firstName: f, lastName: l,
        email: email(f, l, usedNames[key] > 1 ? usedNames[key] : ''),
        phone: phone(rng),
        dob: iso(u.addDays(today, -rng.int(18 * 365, 68 * 365))),
        gender: rng.pick(['female', 'male', 'non-binary', 'prefer not to say']),
        address: rng.int(10, 9800) + ' ' + rng.pick(STREETS) + ', Springfield',
        joinDate: iso(joinDate), status: status, planId: plan.id,
        membershipStart: iso(start), membershipEnd: iso(end),
        trainerId: rng.chance(0.35) ? rng.pick(trainers).id : '',
        emergencyName: rng.pick(FIRST) + ' ' + l, emergencyPhone: phone(rng),
        notes: rng.chance(0.15) ? rng.pick(['Prefers morning sessions.', 'Recovering from knee injury.', 'Training for a half marathon.', 'Interested in nutrition coaching.']) : '',
        tags: rng.chance(0.4) ? rng.sample(TAGS, rng.int(1, 2)) : [],
        barcode: String(100000 + i * 7 + rng.int(0, 6)),
        createdAt: joinDate.toISOString()
      });
    }
    members = store.insertMany('members', members);
    var activeMembers = members.filter(function (m) { return m.status === 'active'; });

    /* ------------------------------------------------------ checkins */
    var checkins = [];
    for (var d = 120; d >= 0; d--) {
      var day = u.addDays(today, -d);
      var dow = day.getDay();
      var visits = Math.round((dow === 0 ? 25 : dow === 6 ? 35 : 48) * (0.8 + rng.next() * 0.4) * (d === 0 ? 0.5 : 1));
      var pool = rng.sample(activeMembers, Math.min(visits, activeMembers.length));
      pool.forEach(function (m) {
        var hour = rng.pick([6, 6, 7, 7, 8, 9, 10, 12, 12, 13, 16, 17, 17, 18, 18, 18, 19, 19, 20, 21]);
        if (d === 0 && hour >= new Date().getHours()) return;
        var t = new Date(day); t.setHours(hour, rng.int(0, 59), 0, 0);
        var out = new Date(t.getTime() + rng.int(35, 110) * 60000);
        var stillIn = d === 0 && out > new Date();
        checkins.push({
          memberId: m.id, timestamp: t.toISOString(), method: rng.pick(['desk', 'card', 'card', 'app', 'kiosk']),
          checkout: stillIn ? null : out.toISOString(), createdAt: t.toISOString()
        });
      });
    }
    store.insertMany('checkins', checkins);

    /* ------------------------------------------------------ bookings */
    var bookings = [];
    for (var bd = -28; bd <= 7; bd++) {
      var bday = u.addDays(today, bd);
      classes.filter(function (c) { return c.dayOfWeek === bday.getDay(); }).forEach(function (c) {
        var n = Math.round(c.capacity * (0.45 + rng.next() * 0.55));
        rng.sample(activeMembers, n).forEach(function (m) {
          var status = 'booked';
          if (bd < 0) status = rng.next() < 0.85 ? 'attended' : rng.chance(0.5) ? 'no-show' : 'cancelled';
          bookings.push({ classId: c.id, memberId: m.id, date: iso(bday), status: status });
        });
      });
    }
    store.insertMany('bookings', bookings);

    /* --------------------------------------------- invoices & payments */
    var settings = store.getSettings();
    var invNo = settings.nextInvoiceNumber || 1001;
    var invoices = [], payments = [];
    members.forEach(function (m) {
      var plan = plans.filter(function (p) { return p.id === m.planId; })[0];
      var cycles = Math.min(6, Math.max(1, Math.floor(u.diffDays(today, m.joinDate) / plan.durationDays) + 1));
      for (var c = cycles - 1; c >= 0; c--) {
        var issue = u.addDays(today, -c * plan.durationDays - rng.int(0, 10));
        if (issue < u.toDate(m.joinDate)) continue;
        var due = u.addDays(issue, 14);
        var inv = {
          id: u.uid('inv'), number: (settings.invoicePrefix || 'INV-') + (invNo++), memberId: m.id,
          items: [{ description: plan.name + ' membership', qty: 1, unitPrice: plan.price }],
          issueDate: iso(issue), dueDate: iso(due), taxRate: settings.taxRate, notes: '', createdAt: issue.toISOString()
        };
        var total = plan.price * (1 + settings.taxRate / 100);
        var r = rng.next();
        if (c === 0 && r < 0.12) inv.status = u.diffDays(due, today) < 0 ? 'overdue' : 'sent';
        else if (c === 0 && r < 0.15) inv.status = 'draft';
        else {
          inv.status = 'paid';
          var pd = u.addDays(issue, rng.int(0, 10));
          if (pd > today) pd = today;
          payments.push({
            memberId: m.id, invoiceId: inv.id, amount: u.round(total, 2),
            method: rng.pick(['card', 'card', 'card', 'bank', 'cash', 'online']),
            date: iso(pd), status: 'paid', description: 'Payment for ' + inv.number, createdAt: pd.toISOString()
          });
        }
        invoices.push(inv);
      }
    });
    store.insertMany('invoices', invoices);
    store.insertMany('payments', payments);
    store.setSettings({ nextInvoiceNumber: invNo });

    /* ------------------------------------------------------ products */
    var products = store.insertMany('products', [
      ['SUP-001', 'Whey Protein 2lb', 'Supplements', 44.99, 24, 18, 6], ['SUP-002', 'Pre-Workout Citrus', 'Supplements', 34.99, 17, 9, 5],
      ['SUP-003', 'Creatine 300g', 'Supplements', 24.99, 11, 14, 5], ['SUP-004', 'BCAA Berry', 'Supplements', 27.99, 13, 4, 5],
      ['DRK-001', 'Sparkling Water', 'Drinks', 1.99, 0.6, 96, 24], ['DRK-002', 'Electrolyte Drink', 'Drinks', 3.49, 1.2, 60, 24],
      ['DRK-003', 'Cold Brew Coffee', 'Drinks', 4.5, 1.6, 30, 12], ['DRK-004', 'Protein Shake (RTD)', 'Drinks', 4.99, 2.1, 8, 12],
      ['SNK-001', 'Protein Bar Choc', 'Snacks', 2.99, 1.1, 72, 24], ['SNK-002', 'Trail Mix Pack', 'Snacks', 2.49, 0.9, 40, 15],
      ['SNK-003', 'Rice Cakes', 'Snacks', 1.99, 0.7, 25, 10], ['APP-001', 'GymFlow T-Shirt', 'Apparel', 24, 8, 35, 10],
      ['APP-002', 'Training Hoodie', 'Apparel', 49, 18, 12, 6], ['APP-003', 'Sports Socks (3pk)', 'Apparel', 12, 4, 3, 8],
      ['ACC-001', 'Shaker Bottle', 'Accessories', 9.99, 3, 44, 12], ['ACC-002', 'Lifting Straps', 'Accessories', 14.99, 5, 16, 6],
      ['ACC-003', 'Microfiber Towel', 'Accessories', 11.99, 4, 22, 8], ['ACC-004', 'Padlock', 'Accessories', 7.99, 2.5, 5, 10],
      ['ACC-005', 'Resistance Band Set', 'Accessories', 19.99, 7, 18, 6], ['ACC-006', 'Jump Rope', 'Accessories', 12.99, 4, 0, 5]
    ].map(function (p) {
      return { sku: p[0], name: p[1], category: p[2], price: p[3], cost: p[4], stock: p[5], reorderLevel: p[6], active: true };
    }));

    /* --------------------------------------------------------- sales */
    var sales = [];
    for (var sd = 60; sd >= 0; sd--) {
      var sday = u.addDays(today, -sd);
      var nSales = rng.int(3, 11);
      for (var s = 0; s < nSales; s++) {
        var items = rng.sample(products, rng.int(1, 3)).map(function (p) {
          return { productId: p.id, name: p.name, qty: rng.int(1, 2), price: p.price };
        });
        var subtotal = u.round(u.sumBy(items, function (it) { return it.qty * it.price; }), 2);
        var tax = u.round(subtotal * settings.taxRate / 100, 2);
        var st = new Date(sday); st.setHours(rng.int(6, 21), rng.int(0, 59));
        if (st > new Date()) continue;
        sales.push({
          items: items, memberId: rng.chance(0.6) ? rng.pick(activeMembers).id : '',
          subtotal: subtotal, discount: 0, tax: tax, total: u.round(subtotal + tax, 2),
          method: rng.pick(['card', 'card', 'cash']), date: st.toISOString(), createdAt: st.toISOString()
        });
      }
    }
    store.insertMany('sales', sales);

    /* ----------------------------------------------------- equipment */
    var EQUIP = [
      ['Treadmill T1', 'Cardio', 'Main Floor', 4200], ['Treadmill T2', 'Cardio', 'Main Floor', 4200], ['Treadmill T3', 'Cardio', 'Main Floor', 4200],
      ['Elliptical E1', 'Cardio', 'Main Floor', 3100], ['Rowing Machine R1', 'Cardio', 'Main Floor', 1100], ['Rowing Machine R2', 'Cardio', 'Main Floor', 1100],
      ['Spin Bike Set (20)', 'Cardio', 'Cycle Room', 18000], ['Squat Rack 1', 'Strength', 'Main Floor', 1600], ['Squat Rack 2', 'Strength', 'Main Floor', 1600],
      ['Cable Crossover', 'Strength', 'Main Floor', 5200], ['Leg Press', 'Strength', 'Main Floor', 3900], ['Lat Pulldown', 'Strength', 'Main Floor', 2400],
      ['Dumbbell Set 2-50kg', 'Free Weights', 'Main Floor', 6500], ['Olympic Bars (6)', 'Free Weights', 'Main Floor', 1800], ['Kettlebell Set', 'Free Weights', 'Studio A', 900],
      ['Battle Ropes', 'Functional', 'Studio A', 250], ['Plyo Boxes', 'Functional', 'Studio A', 480], ['Pool Pump', 'Aquatic', 'Pool', 7800],
      ['Sound System Studio B', 'Other', 'Studio B', 1300], ['Ski Erg', 'Cardio', 'Main Floor', 1000]
    ];
    var equipment = store.insertMany('equipment', EQUIP.map(function (e, i) {
      var purchased = u.addDays(today, -rng.int(90, 1800));
      var last = u.addDays(today, -rng.int(10, 170));
      var r = rng.next();
      return {
        name: e[0], category: e[1], location: e[2], cost: e[3], serial: 'SN-' + (24000 + i * 37),
        purchaseDate: iso(purchased), lastService: iso(last), nextService: iso(u.addDays(last, 180)),
        status: r < 0.08 ? 'out-of-order' : r < 0.18 ? 'maintenance' : 'operational', notes: ''
      };
    }));
    var maint = [];
    equipment.forEach(function (e) {
      var n = rng.int(0, 3);
      for (var k = 0; k < n; k++) {
        maint.push({
          equipmentId: e.id, date: iso(u.addDays(today, -rng.int(10, 500))),
          type: rng.pick(['inspection', 'service', 'repair']), cost: rng.int(0, 12) * 25,
          technician: rng.pick(['FitFix Services', 'In-house', 'ProGym Repairs']), notes: rng.pick(['Routine check', 'Replaced belt', 'Lubricated parts', 'Calibrated sensors']),
          status: 'completed'
        });
      }
    });
    store.insertMany('maintenance', maint);

    /* --------------------------------------------------------- leads */
    var leadStatuses = ['new', 'new', 'contacted', 'contacted', 'trial', 'won', 'lost'];
    var leads = [];
    for (var li = 0; li < 34; li++) {
      var lf = rng.pick(FIRST), ll = rng.pick(LAST);
      var created = u.addDays(today, -rng.int(0, 60));
      leads.push({
        firstName: lf, lastName: ll, email: email(lf, ll, 'lead' + li), phone: phone(rng),
        source: rng.pick(settings.leadSources), status: rng.pick(leadStatuses),
        interest: rng.pick(['Weight loss', 'Strength', 'Classes', 'Personal training', 'Swimming', 'General fitness']),
        followUp: iso(u.addDays(today, rng.int(-5, 10))), notes: '', assignedTo: staff[4].id,
        value: rng.pick(plans).price * 12, createdAt: created.toISOString()
      });
    }
    store.insertMany('leads', leads);

    /* --------------------------------------------------- PT sessions */
    var pts = [];
    for (var pd2 = -21; pd2 <= 14; pd2++) {
      var pday = u.addDays(today, pd2);
      if (pday.getDay() === 0) continue;
      var nPt = rng.int(1, 4);
      for (var q = 0; q < nPt; q++) {
        var tr = rng.pick(trainers);
        pts.push({
          trainerId: tr.id, memberId: rng.pick(activeMembers).id, date: iso(pday),
          time: u.pad(rng.pick([7, 8, 9, 11, 13, 15, 16, 17, 18])) + ':00', durationMin: rng.pick([30, 45, 60, 60]),
          status: pd2 < 0 ? (rng.next() < 0.85 ? 'completed' : rng.chance(0.5) ? 'cancelled' : 'no-show') : 'scheduled',
          price: rng.pick([45, 60, 75]), notes: ''
        });
      }
    }
    store.insertMany('ptSessions', pts);

    /* --------------------------------------------------------- tasks */
    store.insertMany('tasks', [
      { title: 'Call members with expiring memberships', dueDate: iso(today), done: false, priority: 'high', assignedTo: staff[4].id },
      { title: 'Restock drinks fridge', dueDate: iso(today), done: false, priority: 'medium', assignedTo: staff[1].id },
      { title: 'Book treadmill T2 service', dueDate: iso(u.addDays(today, 2)), done: false, priority: 'medium', assignedTo: staff[6].id },
      { title: 'Plan summer challenge event', dueDate: iso(u.addDays(today, 10)), done: false, priority: 'low', assignedTo: staff[0].id },
      { title: 'Deep clean Studio B mats', dueDate: iso(u.addDays(today, -1)), done: false, priority: 'high', assignedTo: staff[5].id },
      { title: 'Update class timetable poster', dueDate: iso(u.addDays(today, -3)), done: true, priority: 'low', assignedTo: staff[2].id }
    ]);

    /* ------------------------------------------------- notifications */
    store.insertMany('notifications', [
      { type: 'success', title: 'Welcome to GymFlow', message: 'Demo data has been loaded. Explore the dashboard to get started.', read: false, link: '/dashboard' },
      { type: 'info', title: 'Tip: quick search', message: 'Press / anywhere to search members, classes and invoices.', read: false, link: '' }
    ]);

    store.markSeeded();
    store.flush();
  }

  function reset() {
    store.clearAll();
    run();
  }

  GM.seed = { run: run, reset: reset };
})(window.GM);
