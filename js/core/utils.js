/* ==========================================================================
   GymFlow - core/utils.js
   General purpose helpers. Exposed as GM.utils (and GM.u shorthand).
   ========================================================================== */
window.GM = window.GM || {};

(function (GM) {
  'use strict';

  var DAY_MS = 24 * 60 * 60 * 1000;
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ---------------------------------------------------------------- ids */
  function uid(prefix) {
    var s = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return (prefix ? prefix + '_' : '') + s;
  }

  /* ------------------------------------------------------------ strings */
  function esc(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function capitalize(str) {
    if (!str) return '';
    str = String(str);
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function titleCase(str) {
    return String(str || '').replace(/[-_]+/g, ' ').replace(/\w\S*/g, function (w) {
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    });
  }

  function initials(first, last) {
    var a = (first || '').trim().charAt(0);
    var b = (last || '').trim().charAt(0);
    return (a + b).toUpperCase() || '?';
  }

  function fullName(p) {
    if (!p) return 'Unknown';
    return ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || p.name || 'Unnamed';
  }

  function truncate(str, n) {
    str = String(str || '');
    return str.length > n ? str.slice(0, n - 1) + '…' : str;
  }

  function slugify(str) {
    return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function pad(n, width) {
    var s = String(n);
    while (s.length < (width || 2)) s = '0' + s;
    return s;
  }

  function pluralize(n, word, plural) {
    return n + ' ' + (n === 1 ? word : (plural || word + 's'));
  }

  /* ------------------------------------------------------------- numbers */
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  function round(v, d) {
    var m = Math.pow(10, d || 0);
    return Math.round((Number(v) || 0) * m) / m;
  }

  function toNumber(v, fallback) {
    var n = parseFloat(v);
    return isNaN(n) ? (fallback === undefined ? 0 : fallback) : n;
  }

  function currencySymbol() {
    var s = GM.store && GM.store.getSettings ? GM.store.getSettings() : null;
    return (s && s.currencySymbol) || '$';
  }

  function fmtMoney(v, opts) {
    opts = opts || {};
    var n = Number(v) || 0;
    var neg = n < 0;
    var fixed = Math.abs(n).toFixed(opts.decimals === undefined ? 2 : opts.decimals);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + currencySymbol() + parts.join('.');
  }

  function fmtNumber(v, decimals) {
    var n = Number(v) || 0;
    var fixed = n.toFixed(decimals || 0);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  function fmtPercent(v, decimals) {
    return (Number(v) || 0).toFixed(decimals === undefined ? 1 : decimals) + '%';
  }

  function fmtCompact(v) {
    var n = Number(v) || 0;
    var abs = Math.abs(n);
    if (abs >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (abs >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(Math.round(n));
  }

  /* --------------------------------------------------------------- dates */
  function toDate(d) {
    if (d instanceof Date) return new Date(d.getTime());
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      var p = d.split('-');
      return new Date(+p[0], +p[1] - 1, +p[2]);
    }
    if (d === undefined || d === null || d === '') return new Date();
    return new Date(d);
  }

  function isoDate(d) {
    d = toDate(d);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function todayISO() { return isoDate(new Date()); }

  function nowISO() { return new Date().toISOString(); }

  function addDays(d, n) {
    var x = toDate(d);
    x.setDate(x.getDate() + n);
    return x;
  }

  function addMonths(d, n) {
    var x = toDate(d);
    var day = x.getDate();
    x.setDate(1);
    x.setMonth(x.getMonth() + n);
    var last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
    x.setDate(Math.min(day, last));
    return x;
  }

  function startOfDay(d) { var x = toDate(d); x.setHours(0, 0, 0, 0); return x; }

  function endOfDay(d) { var x = toDate(d); x.setHours(23, 59, 59, 999); return x; }

  function startOfWeek(d, weekStartsOn) {
    var x = startOfDay(d);
    var ws = weekStartsOn === undefined ? 1 : weekStartsOn;
    var diff = (x.getDay() - ws + 7) % 7;
    x.setDate(x.getDate() - diff);
    return x;
  }

  function startOfMonth(d) { var x = startOfDay(d); x.setDate(1); return x; }

  function endOfMonth(d) {
    var x = startOfMonth(d);
    x.setMonth(x.getMonth() + 1);
    x.setDate(0);
    x.setHours(23, 59, 59, 999);
    return x;
  }

  function diffDays(a, b) {
    return Math.round((startOfDay(a) - startOfDay(b)) / DAY_MS);
  }

  function sameDay(a, b) { return isoDate(a) === isoDate(b); }

  function isBetween(d, from, to) {
    var t = toDate(d).getTime();
    return t >= toDate(from).getTime() && t <= toDate(to).getTime();
  }

  function fmtDate(d, style) {
    if (!d) return '—';
    var x = toDate(d);
    if (isNaN(x.getTime())) return '—';
    switch (style) {
      case 'short': return MONTH_SHORT[x.getMonth()] + ' ' + x.getDate();
      case 'long': return DAY_NAMES[x.getDay()] + ', ' + MONTH_NAMES[x.getMonth()] + ' ' + x.getDate() + ', ' + x.getFullYear();
      case 'month': return MONTH_NAMES[x.getMonth()] + ' ' + x.getFullYear();
      case 'monthShort': return MONTH_SHORT[x.getMonth()] + ' ' + String(x.getFullYear()).slice(2);
      case 'iso': return isoDate(x);
      default: return MONTH_SHORT[x.getMonth()] + ' ' + x.getDate() + ', ' + x.getFullYear();
    }
  }

  function fmtTime(t) {
    if (!t) return '';
    var h, m;
    if (t instanceof Date) { h = t.getHours(); m = t.getMinutes(); }
    else if (typeof t === 'string' && /^\d{1,2}:\d{2}/.test(t)) {
      var p = t.split(':'); h = +p[0]; m = +p[1];
    } else { var d = new Date(t); h = d.getHours(); m = d.getMinutes(); }
    var ampm = h >= 12 ? 'PM' : 'AM';
    var hh = h % 12 || 12;
    return hh + ':' + pad(m) + ' ' + ampm;
  }

  function fmtDateTime(d) {
    if (!d) return '—';
    return fmtDate(d) + ' ' + fmtTime(new Date(d));
  }

  function timeToMinutes(t) {
    if (!t) return 0;
    var p = String(t).split(':');
    return (+p[0]) * 60 + (+p[1] || 0);
  }

  function minutesToTime(min) {
    min = ((min % 1440) + 1440) % 1440;
    return pad(Math.floor(min / 60)) + ':' + pad(min % 60);
  }

  function relativeTime(d) {
    var diff = (Date.now() - toDate(d).getTime()) / 1000;
    var future = diff < 0;
    diff = Math.abs(diff);
    var out;
    if (diff < 45) out = 'just now';
    else if (diff < 3600) out = Math.round(diff / 60) + 'm';
    else if (diff < 86400) out = Math.round(diff / 3600) + 'h';
    else if (diff < 86400 * 30) out = Math.round(diff / 86400) + 'd';
    else if (diff < 86400 * 365) out = Math.round(diff / (86400 * 30)) + 'mo';
    else out = Math.round(diff / (86400 * 365)) + 'y';
    if (out === 'just now') return out;
    return future ? 'in ' + out : out + ' ago';
  }

  function age(dob) {
    if (!dob) return null;
    var b = toDate(dob), n = new Date();
    var a = n.getFullYear() - b.getFullYear();
    var m = n.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && n.getDate() < b.getDate())) a--;
    return a;
  }

  function dateRange(from, to) {
    var out = [];
    var d = startOfDay(from), end = startOfDay(to);
    while (d <= end) { out.push(isoDate(d)); d = addDays(d, 1); }
    return out;
  }

  function monthKey(d) { var x = toDate(d); return x.getFullYear() + '-' + pad(x.getMonth() + 1); }

  function lastNMonths(n, ref) {
    var out = [];
    var base = startOfMonth(ref || new Date());
    for (var i = n - 1; i >= 0; i--) out.push(monthKey(addMonths(base, -i)));
    return out;
  }

  /* ------------------------------------------------------------- arrays */
  function groupBy(arr, keyFn) {
    var fn = typeof keyFn === 'function' ? keyFn : function (o) { return o[keyFn]; };
    return (arr || []).reduce(function (acc, item) {
      var k = fn(item);
      (acc[k] = acc[k] || []).push(item);
      return acc;
    }, {});
  }

  function countBy(arr, keyFn) {
    var g = groupBy(arr, keyFn), out = {};
    Object.keys(g).forEach(function (k) { out[k] = g[k].length; });
    return out;
  }

  function sumBy(arr, keyFn) {
    var fn = typeof keyFn === 'function' ? keyFn : function (o) { return o[keyFn]; };
    return (arr || []).reduce(function (s, x) { return s + (Number(fn(x)) || 0); }, 0);
  }

  function avgBy(arr, keyFn) {
    if (!arr || !arr.length) return 0;
    return sumBy(arr, keyFn) / arr.length;
  }

  function sortBy(arr, keyFn, dir) {
    var fn = typeof keyFn === 'function' ? keyFn : function (o) { return o[keyFn]; };
    var mult = dir === 'desc' ? -1 : 1;
    return (arr || []).slice().sort(function (a, b) {
      var va = fn(a), vb = fn(b);
      if (va === vb) return 0;
      if (va === undefined || va === null || va === '') return 1;
      if (vb === undefined || vb === null || vb === '') return -1;
      if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * mult;
      return (va < vb ? -1 : 1) * mult;
    });
  }

  function uniq(arr) {
    var seen = {}, out = [];
    (arr || []).forEach(function (x) { var k = typeof x + ':' + x; if (!seen[k]) { seen[k] = 1; out.push(x); } });
    return out;
  }

  function indexBy(arr, key) {
    var out = {};
    (arr || []).forEach(function (x) { out[x[key || 'id']] = x; });
    return out;
  }

  function chunk(arr, size) {
    var out = [];
    for (var i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  }

  function range(n, start) {
    var out = [];
    for (var i = 0; i < n; i++) out.push((start || 0) + i);
    return out;
  }

  function deepClone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }

  function matchesSearch(obj, term, keys) {
    if (!term) return true;
    term = String(term).toLowerCase();
    return keys.some(function (k) {
      var v = typeof k === 'function' ? k(obj) : obj[k];
      return v !== undefined && v !== null && String(v).toLowerCase().indexOf(term) !== -1;
    });
  }

  /* ----------------------------------------------------------- functions */
  function debounce(fn, wait) {
    var t;
    return function () {
      var ctx = this, args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, wait || 200);
    };
  }

  function throttle(fn, wait) {
    var last = 0;
    return function () {
      var now = Date.now();
      if (now - last >= wait) { last = now; fn.apply(this, arguments); }
    };
  }

  /* ------------------------------------------------------ seeded random */
  function createRng(seed) {
    var s = seed >>> 0 || 1;
    function next() {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    }
    return {
      next: next,
      int: function (min, max) { return Math.floor(next() * (max - min + 1)) + min; },
      pick: function (arr) { return arr[Math.floor(next() * arr.length)]; },
      chance: function (p) { return next() < p; },
      shuffle: function (arr) {
        var a = arr.slice();
        for (var i = a.length - 1; i > 0; i--) {
          var j = Math.floor(next() * (i + 1));
          var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
        }
        return a;
      },
      sample: function (arr, n) { return this.shuffle(arr).slice(0, n); }
    };
  }

  /* ---------------------------------------------------------------- csv */
  function toCSV(rows, columns) {
    var cols = columns || (rows[0] ? Object.keys(rows[0]).map(function (k) { return { key: k, label: k }; }) : []);
    function cell(v) {
      if (v === null || v === undefined) return '';
      if (Array.isArray(v)) v = v.join('; ');
      else if (typeof v === 'object') v = JSON.stringify(v);
      v = String(v);
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var lines = [cols.map(function (c) { return cell(c.label || c.key); }).join(',')];
    rows.forEach(function (r) {
      lines.push(cols.map(function (c) {
        return cell(c.value ? c.value(r) : r[c.key]);
      }).join(','));
    });
    return lines.join('\r\n');
  }

  function parseCSV(text) {
    var rows = [], row = [], field = '', inQ = false, i = 0;
    text = String(text || '').replace(/^﻿/, '');
    while (i < text.length) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
        } else field += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += ch;
      i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    if (!rows.length) return [];
    var head = rows.shift();
    return rows.filter(function (r) { return r.join('').trim() !== ''; }).map(function (r) {
      var o = {};
      head.forEach(function (h, idx) { o[h.trim()] = r[idx] !== undefined ? r[idx] : ''; });
      return o;
    });
  }

  function download(filename, content, mime) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 100);
  }

  function readFileAsText(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = reject;
      r.readAsText(file);
    });
  }

  /* -------------------------------------------------------------- colors */
  var PALETTE = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#2563eb', '#65a30d', '#ea580c'];

  function colorFor(key) {
    var s = String(key || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  function hexToRgba(hex, alpha) {
    hex = String(hex).replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(hex, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + (alpha === undefined ? 1 : alpha) + ')';
  }

  /* ----------------------------------------------------------------- dom */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function on(root, event, selector, handler) {
    root.addEventListener(event, function (e) {
      var t = e.target.closest ? e.target.closest(selector) : null;
      if (t && root.contains(t)) handler.call(t, e, t);
    });
  }

  function html(strings) {
    // tagged template helper: html`<p>${x}</p>` escapes interpolations unless wrapped by raw()
    var out = strings[0];
    for (var i = 1; i < arguments.length; i++) {
      var v = arguments[i];
      if (v && v.__raw) out += v.value;
      else if (Array.isArray(v)) out += v.map(function (x) { return x && x.__raw ? x.value : esc(x); }).join('');
      else out += esc(v);
      out += strings[i];
    }
    return out;
  }

  function raw(value) { return { __raw: true, value: value === undefined || value === null ? '' : String(value) }; }

  function createEl(tag, attrs, children) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  /* ---------------------------------------------------------- validation */
  var validators = {
    required: function (v) { return v !== undefined && v !== null && String(v).trim() !== ''; },
    email: function (v) { return !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); },
    phone: function (v) { return !v || /^[+()\d\s.-]{7,20}$/.test(v); },
    number: function (v) { return v === '' || v === undefined || !isNaN(parseFloat(v)); },
    positive: function (v) { return v === '' || v === undefined || parseFloat(v) >= 0; },
    date: function (v) { return !v || !isNaN(toDate(v).getTime()); },
    time: function (v) { return !v || /^\d{1,2}:\d{2}$/.test(v); }
  };

  GM.utils = {
    DAY_MS: DAY_MS, DAY_NAMES: DAY_NAMES, DAY_SHORT: DAY_SHORT, MONTH_NAMES: MONTH_NAMES, MONTH_SHORT: MONTH_SHORT,
    PALETTE: PALETTE,
    uid: uid, esc: esc, capitalize: capitalize, titleCase: titleCase, initials: initials, fullName: fullName,
    truncate: truncate, slugify: slugify, pad: pad, pluralize: pluralize,
    clamp: clamp, round: round, toNumber: toNumber, fmtMoney: fmtMoney, fmtNumber: fmtNumber,
    fmtPercent: fmtPercent, fmtCompact: fmtCompact, currencySymbol: currencySymbol,
    toDate: toDate, isoDate: isoDate, todayISO: todayISO, nowISO: nowISO, addDays: addDays, addMonths: addMonths,
    startOfDay: startOfDay, endOfDay: endOfDay, startOfWeek: startOfWeek, startOfMonth: startOfMonth,
    endOfMonth: endOfMonth, diffDays: diffDays, sameDay: sameDay, isBetween: isBetween, fmtDate: fmtDate,
    fmtTime: fmtTime, fmtDateTime: fmtDateTime, timeToMinutes: timeToMinutes, minutesToTime: minutesToTime,
    relativeTime: relativeTime, age: age, dateRange: dateRange, monthKey: monthKey, lastNMonths: lastNMonths,
    groupBy: groupBy, countBy: countBy, sumBy: sumBy, avgBy: avgBy, sortBy: sortBy, uniq: uniq, indexBy: indexBy,
    chunk: chunk, range: range, deepClone: deepClone, matchesSearch: matchesSearch,
    debounce: debounce, throttle: throttle, createRng: createRng,
    toCSV: toCSV, parseCSV: parseCSV, download: download, readFileAsText: readFileAsText,
    colorFor: colorFor, hexToRgba: hexToRgba,
    $: $, $$: $$, on: on, html: html, raw: raw, createEl: createEl,
    validators: validators
  };
  GM.u = GM.utils;
})(window.GM);
