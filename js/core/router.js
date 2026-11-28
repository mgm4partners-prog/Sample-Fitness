/* ==========================================================================
   GymFlow - core/router.js
   Hash based router + navigation registry.

   Usage from a module:
     GM.router.register('/members', function (ctx) { ... });
     GM.router.register('/members/:id', function (ctx) { ctx.params.id ... });
     GM.nav.add({ path: '/members', label: 'Members', icon: 'users', section: 'People', order: 10 });

   A route handler receives ctx = { el, params, query, path } where `el` is the
   page container. It may return a cleanup function that runs on navigation.
   ========================================================================== */
(function (GM) {
  'use strict';

  var routes = [];
  var currentCleanup = null;
  var current = { path: '', params: {}, query: {} };
  var beforeHooks = [];
  var afterHooks = [];

  function compile(pattern) {
    var keys = [];
    var re = pattern.replace(/\//g, '\\/').replace(/:(\w+)/g, function (_, k) {
      keys.push(k);
      return '([^\\/]+)';
    });
    return { regex: new RegExp('^' + re + '\\/?$'), keys: keys };
  }

  function register(pattern, handler, meta) {
    var c = compile(pattern);
    routes.push({ pattern: pattern, regex: c.regex, keys: c.keys, handler: handler, meta: meta || {} });
  }

  function parseQuery(qs) {
    var out = {};
    (qs || '').split('&').forEach(function (pair) {
      if (!pair) return;
      var p = pair.split('=');
      out[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' '));
    });
    return out;
  }

  function buildQuery(obj) {
    var parts = [];
    Object.keys(obj || {}).forEach(function (k) {
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]));
      }
    });
    return parts.length ? '?' + parts.join('&') : '';
  }

  function parseHash() {
    var h = location.hash.replace(/^#/, '') || '/dashboard';
    var qi = h.indexOf('?');
    var path = qi === -1 ? h : h.slice(0, qi);
    var query = qi === -1 ? {} : parseQuery(h.slice(qi + 1));
    return { path: path || '/dashboard', query: query };
  }

  function match(path) {
    for (var i = 0; i < routes.length; i++) {
      var m = routes[i].regex.exec(path);
      if (m) {
        var params = {};
        routes[i].keys.forEach(function (k, idx) { params[k] = decodeURIComponent(m[idx + 1]); });
        return { route: routes[i], params: params };
      }
    }
    return null;
  }

  function resolve() {
    var parsed = parseHash();
    var old = document.getElementById('page');
    if (!old) return;

    if (typeof currentCleanup === 'function') {
      try { currentCleanup(); } catch (e) { console.error(e); }
    }
    currentCleanup = null;

    var m = match(parsed.path);
    current = { path: parsed.path, params: m ? m.params : {}, query: parsed.query };
    beforeHooks.forEach(function (fn) { fn(current); });

    // Swap in a fresh container so listeners bound by the previous page never accumulate.
    var el = old.cloneNode(false);
    el.className = 'page';
    old.parentNode.replaceChild(el, old);
    window.scrollTo(0, 0);

    if (!m) {
      el.innerHTML = '<div class="empty-state"><div class="empty-icon">' + GM.icons.get('alert') +
        '</div><h2>Page not found</h2><p>The page <code>' + GM.utils.esc(parsed.path) +
        '</code> does not exist.</p><a class="btn btn-primary" href="#/dashboard">Back to dashboard</a></div>';
    } else {
      try {
        var ret = m.route.handler({ el: el, params: m.params, query: parsed.query, path: parsed.path, meta: m.route.meta });
        if (typeof ret === 'function') currentCleanup = ret;
      } catch (err) {
        console.error(err);
        el.innerHTML = '<div class="empty-state"><div class="empty-icon">' + GM.icons.get('alert') +
          '</div><h2>Something went wrong</h2><p>' + GM.utils.esc(err.message) + '</p></div>';
      }
    }
    afterHooks.forEach(function (fn) { fn(current); });
  }

  function navigate(path, query) {
    var target = '#' + path + buildQuery(query);
    if (location.hash === target) resolve();
    else location.hash = target;
  }

  /* Replace query params without adding history entries or re-rendering. */
  function setQuery(query, rerender) {
    var parsed = parseHash();
    var merged = Object.assign({}, parsed.query, query);
    var url = '#' + parsed.path + buildQuery(merged);
    try {
      if (history.replaceState) history.replaceState(null, '', url);
    } catch (e) { /* some file:// contexts reject replaceState; in-memory query still updates */ }
    current.query = merged;
    if (rerender) resolve();
  }

  function refresh() { resolve(); }

  function start() {
    window.addEventListener('hashchange', resolve);
    resolve();
  }

  GM.router = {
    register: register, navigate: navigate, refresh: refresh, start: start, setQuery: setQuery,
    current: function () { return current; },
    beforeEach: function (fn) { beforeHooks.push(fn); },
    afterEach: function (fn) { afterHooks.push(fn); },
    buildQuery: buildQuery
  };

  /* ---------------------------------------------------------------- nav */
  var navItems = [];
  var SECTION_ORDER = ['Overview', 'People', 'Schedule', 'Front Desk', 'Billing', 'Operations', 'Growth', 'System'];

  GM.nav = {
    add: function (item) {
      navItems.push(Object.assign({ section: 'Overview', order: 100, icon: 'circle' }, item));
    },
    items: function () {
      return navItems.slice().sort(function (a, b) {
        var sa = SECTION_ORDER.indexOf(a.section), sb = SECTION_ORDER.indexOf(b.section);
        if (sa === -1) sa = 99;
        if (sb === -1) sb = 99;
        return sa - sb || a.order - b.order;
      });
    },
    sections: function () { return SECTION_ORDER.slice(); }
  };
})(window.GM);
