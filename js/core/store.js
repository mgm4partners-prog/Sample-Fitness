/* ==========================================================================
   GymFlow - core/store.js
   Tiny persistent document store backed by localStorage.

   Collections and record shapes (all records have id, createdAt, updatedAt):
     members      {firstName,lastName,email,phone,dob,gender,address,joinDate,
                   status:'active'|'frozen'|'expired'|'cancelled',planId,
                   membershipStart,membershipEnd,trainerId,emergencyName,
                   emergencyPhone,notes,tags:[],barcode}
     plans        {name,price,durationDays,billing:'monthly'|'quarterly'|'annual'|'one-time',
                   features:[],classCredits,signupFee,active,color}
     trainers     {firstName,lastName,email,phone,specialties:[],hourlyRate,bio,active,color,hireDate}
     classes      {name,category,trainerId,room,dayOfWeek(0-6),startTime'HH:MM',
                   durationMin,capacity,level:'beginner'|'intermediate'|'advanced'|'all',color,active,description}
     bookings     {classId,memberId,date'YYYY-MM-DD',status:'booked'|'attended'|'cancelled'|'no-show'|'waitlist'}
     checkins     {memberId,timestamp(ISO),method:'desk'|'card'|'app'|'kiosk',checkout(ISO|null)}
     invoices     {number,memberId,items:[{description,qty,unitPrice}],issueDate,dueDate,
                   status:'draft'|'sent'|'paid'|'overdue'|'void',taxRate,notes}
     payments     {memberId,invoiceId,amount,method:'card'|'cash'|'bank'|'online',date,
                   status:'paid'|'pending'|'failed'|'refunded',description}
     products     {sku,name,category,price,cost,stock,reorderLevel,active}
     sales        {items:[{productId,name,qty,price}],memberId,subtotal,tax,total,method,date(ISO)}
     equipment    {name,category,serial,location,purchaseDate,cost,
                   status:'operational'|'maintenance'|'out-of-order'|'retired',lastService,nextService,notes}
     maintenance  {equipmentId,date,type:'inspection'|'repair'|'service'|'replacement',cost,technician,notes,status}
     staff        {firstName,lastName,role,email,phone,hireDate,hourlyWage,status:'active'|'inactive',color}
     shifts       {staffId,date,start'HH:MM',end'HH:MM',area,notes}
     leads        {firstName,lastName,email,phone,source,status:'new'|'contacted'|'trial'|'won'|'lost',
                   interest,followUp,notes,assignedTo,value}
     ptSessions   {trainerId,memberId,date,time,durationMin,status:'scheduled'|'completed'|'cancelled'|'no-show',price,notes}
     notifications{type:'info'|'success'|'warning'|'danger',title,message,read,link}
     activity     {action,entity,entityId,details}
     tasks        {title,dueDate,done,priority,assignedTo}
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils;
  var PREFIX = 'gymflow.v1.';
  var COLLECTIONS = ['members', 'plans', 'trainers', 'classes', 'bookings', 'checkins', 'invoices',
    'payments', 'products', 'sales', 'equipment', 'maintenance', 'staff', 'shifts', 'leads',
    'ptSessions', 'notifications', 'activity', 'tasks',
    'exercises', 'programs', 'programAssignments', 'measurements', 'goals',
    'promoCodes', 'giftCards', 'lockers', 'guestPasses',
    'templates', 'campaigns', 'waivers', 'signatures'];

  var DEFAULT_SETTINGS = {
    gymName: 'GymFlow Fitness',
    tagline: 'Strong body, strong mind',
    currencySymbol: '$',
    taxRate: 8,
    invoicePrefix: 'INV-',
    nextInvoiceNumber: 1001,
    weekStartsOn: 1,
    openTime: '05:00',
    closeTime: '23:00',
    rooms: ['Studio A', 'Studio B', 'Cycle Room', 'Main Floor', 'Pool'],
    classCategories: ['Yoga', 'HIIT', 'Cycling', 'Strength', 'Pilates', 'Boxing', 'Dance', 'Aquatics', 'Mobility'],
    productCategories: ['Supplements', 'Drinks', 'Snacks', 'Apparel', 'Accessories'],
    equipmentCategories: ['Cardio', 'Strength', 'Free Weights', 'Functional', 'Aquatic', 'Other'],
    leadSources: ['Walk-in', 'Website', 'Referral', 'Social Media', 'Event', 'Phone'],
    staffRoles: ['Manager', 'Front Desk', 'Cleaner', 'Sales', 'Maintenance'],
    theme: 'system',
    density: 'comfortable',
    lowStockAlerts: true,
    expiryReminderDays: 14,
    maxBookingsPerDay: 3,
    cancellationHours: 4,
    sidebarCollapsed: false
  };

  var cache = {};
  var listeners = [];
  var memoryFallback = {};
  var storageOk = (function () {
    try {
      var k = PREFIX + '__test';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return true;
    } catch (e) { return false; }
  })();

  function readRaw(key) {
    try {
      if (storageOk) return localStorage.getItem(PREFIX + key);
    } catch (e) { /* ignore */ }
    return memoryFallback[key] === undefined ? null : memoryFallback[key];
  }

  function writeRaw(key, value) {
    try {
      if (storageOk) { localStorage.setItem(PREFIX + key, value); return; }
    } catch (e) {
      if (GM.ui && GM.ui.toast) GM.ui.toast('Storage is full. Export your data and clear old records.', 'danger');
    }
    memoryFallback[key] = value;
  }

  function removeRaw(key) {
    try { if (storageOk) localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ }
    delete memoryFallback[key];
  }

  function load(name) {
    if (cache[name]) return cache[name];
    var rawVal = readRaw(name);
    var data = [];
    if (rawVal) {
      try { data = JSON.parse(rawVal) || []; } catch (e) { data = []; }
    }
    cache[name] = data;
    return data;
  }

  var persistTimers = {};
  function persist(name) {
    clearTimeout(persistTimers[name]);
    persistTimers[name] = setTimeout(function () {
      writeRaw(name, JSON.stringify(cache[name] || []));
    }, 30);
  }

  function flush() {
    Object.keys(persistTimers).forEach(function (name) {
      clearTimeout(persistTimers[name]);
      writeRaw(name, JSON.stringify(cache[name] || []));
    });
    persistTimers = {};
  }
  window.addEventListener('beforeunload', flush);

  function emit(evt) {
    listeners.slice().forEach(function (l) {
      if (!l.collection || l.collection === evt.collection) {
        try { l.fn(evt); } catch (e) { console.error(e); }
      }
    });
  }

  function assertCollection(name) {
    if (COLLECTIONS.indexOf(name) === -1) throw new Error('Unknown collection: ' + name);
  }

  /* ------------------------------------------------------------ CRUD */
  function all(name) { assertCollection(name); return load(name); }

  function list(name, filterFn) {
    var data = all(name);
    return filterFn ? data.filter(filterFn) : data.slice();
  }

  function get(name, id) {
    if (!id) return null;
    var data = all(name);
    for (var i = 0; i < data.length; i++) if (data[i].id === id) return data[i];
    return null;
  }

  function insert(name, record, opts) {
    var data = all(name);
    var now = u.nowISO();
    var rec = Object.assign({}, record);
    if (!rec.id) rec.id = u.uid(name.slice(0, 3));
    if (!rec.createdAt) rec.createdAt = now;
    rec.updatedAt = now;
    data.push(rec);
    persist(name);
    if (!(opts && opts.silent)) {
      emit({ type: 'insert', collection: name, record: rec });
      if (name !== 'activity' && name !== 'notifications') log('created', name, rec.id);
    }
    return rec;
  }

  function insertMany(name, records) {
    var data = all(name);
    var now = u.nowISO();
    var out = records.map(function (r) {
      var rec = Object.assign({}, r);
      if (!rec.id) rec.id = u.uid(name.slice(0, 3));
      if (!rec.createdAt) rec.createdAt = now;
      rec.updatedAt = rec.updatedAt || now;
      data.push(rec);
      return rec;
    });
    persist(name);
    emit({ type: 'bulk', collection: name });
    return out;
  }

  function update(name, id, patch, opts) {
    var rec = get(name, id);
    if (!rec) return null;
    var before = u.deepClone(rec);
    Object.keys(patch || {}).forEach(function (k) { if (k !== 'id') rec[k] = patch[k]; });
    rec.updatedAt = u.nowISO();
    persist(name);
    if (!(opts && opts.silent)) {
      emit({ type: 'update', collection: name, record: rec, before: before });
      if (name !== 'activity' && name !== 'notifications') log('updated', name, id);
    }
    return rec;
  }

  function upsert(name, record) {
    if (record.id && get(name, record.id)) return update(name, record.id, record);
    return insert(name, record);
  }

  function remove(name, id, opts) {
    var data = all(name);
    for (var i = 0; i < data.length; i++) {
      if (data[i].id === id) {
        var rec = data.splice(i, 1)[0];
        persist(name);
        if (!(opts && opts.silent)) {
          emit({ type: 'remove', collection: name, record: rec });
          if (name !== 'activity' && name !== 'notifications') log('deleted', name, id);
        }
        return rec;
      }
    }
    return null;
  }

  function removeWhere(name, fn) {
    var data = all(name);
    var kept = data.filter(function (r) { return !fn(r); });
    var removed = data.length - kept.length;
    cache[name] = kept;
    persist(name);
    if (removed) emit({ type: 'bulk', collection: name });
    return removed;
  }

  function count(name, fn) { return fn ? all(name).filter(fn).length : all(name).length; }

  function replaceAll(name, records) {
    assertCollection(name);
    cache[name] = records.slice();
    persist(name);
    emit({ type: 'bulk', collection: name });
  }

  /* -------------------------------------------------------- settings */
  var settingsCache = null;
  function getSettings() {
    if (settingsCache) return settingsCache;
    var rawVal = readRaw('settings');
    var s = {};
    if (rawVal) { try { s = JSON.parse(rawVal) || {}; } catch (e) { s = {}; } }
    settingsCache = Object.assign({}, u.deepClone(DEFAULT_SETTINGS), s);
    return settingsCache;
  }

  function setSettings(patch) {
    var s = getSettings();
    Object.assign(s, patch);
    writeRaw('settings', JSON.stringify(s));
    emit({ type: 'settings', collection: 'settings', record: s });
    return s;
  }

  function nextInvoiceNumber() {
    var s = getSettings();
    var n = s.nextInvoiceNumber || 1001;
    setSettings({ nextInvoiceNumber: n + 1 });
    return (s.invoicePrefix || 'INV-') + n;
  }

  /* -------------------------------------------------------- activity */
  var LABELS = {
    members: 'member', plans: 'plan', trainers: 'trainer', classes: 'class', bookings: 'booking',
    checkins: 'check-in', invoices: 'invoice', payments: 'payment', products: 'product', sales: 'sale',
    equipment: 'equipment', maintenance: 'maintenance record', staff: 'staff member', shifts: 'shift',
    leads: 'lead', ptSessions: 'PT session', tasks: 'task',
    exercises: 'exercise', programs: 'program', programAssignments: 'program assignment',
    measurements: 'measurement', goals: 'goal', promoCodes: 'promo code', giftCards: 'gift card',
    lockers: 'locker', guestPasses: 'guest pass', templates: 'template', campaigns: 'campaign',
    waivers: 'waiver', signatures: 'signature'
  };

  function log(action, entity, entityId, details) {
    var data = all('activity');
    data.push({
      id: u.uid('act'), action: action, entity: entity, entityId: entityId,
      label: LABELS[entity] || entity, details: details || '', createdAt: u.nowISO()
    });
    if (data.length > 500) data.splice(0, data.length - 500);
    persist('activity');
  }

  function notify(title, message, type, link) {
    return insert('notifications', {
      title: title, message: message || '', type: type || 'info', read: false, link: link || ''
    });
  }

  /* --------------------------------------------------------- events */
  function subscribe(collectionOrFn, fn) {
    var l = typeof collectionOrFn === 'function'
      ? { collection: null, fn: collectionOrFn }
      : { collection: collectionOrFn, fn: fn };
    listeners.push(l);
    return function () {
      var i = listeners.indexOf(l);
      if (i !== -1) listeners.splice(i, 1);
    };
  }

  /* ------------------------------------------------ import / export */
  function exportAll() {
    flush();
    var out = { app: 'GymFlow', version: 1, exportedAt: u.nowISO(), settings: getSettings(), data: {} };
    COLLECTIONS.forEach(function (c) { out.data[c] = all(c); });
    return out;
  }

  function importAll(payload) {
    if (!payload || !payload.data) throw new Error('Invalid backup file');
    COLLECTIONS.forEach(function (c) {
      cache[c] = Array.isArray(payload.data[c]) ? payload.data[c] : [];
      writeRaw(c, JSON.stringify(cache[c]));
    });
    if (payload.settings) {
      settingsCache = Object.assign({}, u.deepClone(DEFAULT_SETTINGS), payload.settings);
      writeRaw('settings', JSON.stringify(settingsCache));
    }
    emit({ type: 'reset', collection: null });
  }

  function clearAll() {
    COLLECTIONS.forEach(function (c) { cache[c] = []; removeRaw(c); });
    removeRaw('settings');
    removeRaw('seeded');
    settingsCache = null;
    emit({ type: 'reset', collection: null });
  }

  function storageUsage() {
    var bytes = 0;
    COLLECTIONS.concat(['settings']).forEach(function (c) {
      var v = readRaw(c);
      if (v) bytes += v.length * 2;
    });
    return bytes;
  }

  function isSeeded() { return readRaw('seeded') === '1'; }
  function markSeeded() { writeRaw('seeded', '1'); }

  /* ------------------------------------------------ domain helpers */
  function memberName(id) { return u.fullName(get('members', id)); }
  function trainerName(id) { var t = get('trainers', id); return t ? u.fullName(t) : 'Unassigned'; }
  function planName(id) { var p = get('plans', id); return p ? p.name : 'No plan'; }

  function membershipState(m) {
    if (!m) return 'unknown';
    if (m.status === 'cancelled' || m.status === 'frozen') return m.status;
    if (m.membershipEnd && u.diffDays(m.membershipEnd, new Date()) < 0) return 'expired';
    return m.status || 'active';
  }

  function invoiceTotals(inv) {
    var subtotal = u.sumBy(inv.items || [], function (i) { return (Number(i.qty) || 0) * (Number(i.unitPrice) || 0); });
    var tax = subtotal * (Number(inv.taxRate) || 0) / 100;
    var paid = u.sumBy(list('payments', function (p) { return p.invoiceId === inv.id && p.status === 'paid'; }), 'amount');
    return { subtotal: subtotal, tax: tax, total: subtotal + tax, paid: paid, balance: subtotal + tax - paid };
  }

  GM.store = {
    COLLECTIONS: COLLECTIONS, DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    all: all, list: list, get: get, insert: insert, insertMany: insertMany, update: update, upsert: upsert,
    remove: remove, removeWhere: removeWhere, count: count, replaceAll: replaceAll,
    getSettings: getSettings, setSettings: setSettings, nextInvoiceNumber: nextInvoiceNumber,
    log: log, notify: notify, subscribe: subscribe,
    exportAll: exportAll, importAll: importAll, clearAll: clearAll, storageUsage: storageUsage, flush: flush,
    isSeeded: isSeeded, markSeeded: markSeeded,
    memberName: memberName, trainerName: trainerName, planName: planName,
    membershipState: membershipState, invoiceTotals: invoiceTotals
  };
})(window.GM);
