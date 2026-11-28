/* ==========================================================================
   GymFlow - core/ui.js
   Shared UI components. Everything returns HTML strings or DOM nodes.

   GM.ui.toast(message, type)                         type: info|success|warning|danger
   GM.ui.modal({title, body, size, actions, onOpen})  -> {el, close}
       body: html string or Node. actions: [{label, kind, onClick(close, el)}]
   GM.ui.confirm(message, {title, okLabel, danger})   -> Promise<boolean>
   GM.ui.prompt(message, defaultValue)                -> Promise<string|null>
   GM.ui.formModal({title, fields, values, submitLabel, onSubmit(values, close), size})
   GM.ui.formFields(fields, values)                   -> html string
   GM.ui.readForm(formEl, fields)                     -> {values, errors}
       field: {name, label, type:'text'|'email'|'tel'|'number'|'date'|'time'|'select'|'textarea'|
               'checkbox'|'color'|'tags'|'password'|'hidden', options:[{value,label}]|[str],
               required, placeholder, min, max, step, col:'half'|'third'|'full', help, rows}
   GM.ui.table({el, columns, rows, searchKeys, pageSize, onRowClick, empty, toolbar, rowClass, initialSort})
       column: {key, label, render(row)->html, sortValue(row), sortable(default true), align, width}
       returns {update(rows), getRows(), setSearch(term)}
   GM.ui.pageHeader({title, subtitle, actions:html, back:path})
   GM.ui.badge(text, kind) / statusBadge(status)
   GM.ui.avatar(person, size)
   GM.ui.statCard({label, value, icon, trend, trendLabel, color, href})
   GM.ui.emptyState({icon, title, message, action})
   GM.ui.tabs(el, tabs:[{id,label,render(el)}], activeId, onChange)
   GM.ui.dropdown(anchorBtn, items:[{label, icon, onClick, danger, divider}])
   GM.ui.optionsHTML(options, selected)
   GM.ui.progress(value, max, kind)
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils;
  var icon = function (n, s) { return GM.icons.get(n, s); };

  /* ------------------------------------------------------------- toast */
  function toast(message, type, timeout) {
    var host = document.getElementById('toasts');
    if (!host) {
      host = u.createEl('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite' });
      document.body.appendChild(host);
    }
    type = type || 'info';
    var iconName = { success: 'checkCircle', danger: 'alert', warning: 'alert', info: 'info' }[type] || 'info';
    var el = u.createEl('div', { class: 'toast toast-' + type, role: 'status' });
    el.innerHTML = icon(iconName) + '<span>' + u.esc(message) + '</span><button class="toast-close" aria-label="Dismiss">' + icon('x', 14) + '</button>';
    host.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    var close = function () {
      el.classList.remove('show');
      setTimeout(function () { el.remove(); }, 250);
    };
    el.querySelector('.toast-close').addEventListener('click', close);
    setTimeout(close, timeout || 3200);
  }

  /* ------------------------------------------------------------- modal */
  var openModals = [];

  function modal(opts) {
    opts = opts || {};
    var backdrop = u.createEl('div', { class: 'modal-backdrop' });
    var dialog = u.createEl('div', {
      class: 'modal modal-' + (opts.size || 'md'), role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title || 'Dialog'
    });
    dialog.innerHTML =
      '<div class="modal-header"><h3>' + u.esc(opts.title || '') + '</h3>' +
      '<button class="icon-btn modal-close" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="modal-body"></div>' +
      (opts.actions && opts.actions.length ? '<div class="modal-footer"></div>' : '');
    var body = dialog.querySelector('.modal-body');
    if (typeof opts.body === 'string') body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);

    var lastFocus = document.activeElement;
    var closed = false;
    function close(result) {
      if (closed) return;
      closed = true;
      backdrop.classList.remove('show');
      document.removeEventListener('keydown', onKey);
      var idx = openModals.indexOf(api);
      if (idx !== -1) openModals.splice(idx, 1);
      setTimeout(function () { backdrop.remove(); }, 180);
      if (lastFocus && lastFocus.focus) lastFocus.focus();
      if (opts.onClose) opts.onClose(result);
    }

    if (opts.actions && opts.actions.length) {
      var footer = dialog.querySelector('.modal-footer');
      opts.actions.forEach(function (a) {
        var b = u.createEl('button', { class: 'btn btn-' + (a.kind || 'secondary'), type: a.type || 'button' });
        b.innerHTML = (a.icon ? icon(a.icon, 16) : '') + '<span>' + u.esc(a.label) + '</span>';
        b.addEventListener('click', function () {
          if (a.onClick) a.onClick(close, dialog);
          else close();
        });
        footer.appendChild(b);
      });
    }

    function onKey(e) {
      if (e.key === 'Escape' && openModals[openModals.length - 1] === api && !opts.persistent) close();
      if (e.key === 'Tab') trapFocus(e, dialog);
    }

    dialog.querySelector('.modal-close').addEventListener('click', function () { close(); });
    backdrop.addEventListener('mousedown', function (e) {
      if (e.target === backdrop && !opts.persistent) close();
    });
    document.addEventListener('keydown', onKey);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);
    requestAnimationFrame(function () { backdrop.classList.add('show'); });

    var api = { el: dialog, body: body, close: close };
    openModals.push(api);

    setTimeout(function () {
      var f = dialog.querySelector('[autofocus], input:not([type=hidden]), select, textarea, .btn-primary');
      if (f) f.focus();
    }, 50);
    if (opts.onOpen) opts.onOpen(dialog, close);
    return api;
  }

  function trapFocus(e, root) {
    var f = u.$$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
      .filter(function (x) { return x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function confirm(message, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var answered = false;
      modal({
        title: opts.title || 'Please confirm',
        size: 'sm',
        body: '<p class="confirm-text">' + u.esc(message) + '</p>',
        actions: [
          { label: opts.cancelLabel || 'Cancel', kind: 'ghost', onClick: function (close) { answered = true; resolve(false); close(); } },
          { label: opts.okLabel || 'Confirm', kind: opts.danger ? 'danger' : 'primary', onClick: function (close) { answered = true; resolve(true); close(); } }
        ],
        onClose: function () { if (!answered) resolve(false); }
      });
    });
  }

  function prompt(message, defaultValue, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var answered = false;
      var m = modal({
        title: opts.title || 'Input',
        size: 'sm',
        body: '<label class="field"><span class="field-label">' + u.esc(message) + '</span>' +
          '<input class="input" type="' + (opts.type || 'text') + '" value="' + u.esc(defaultValue || '') + '"></label>',
        actions: [
          { label: 'Cancel', kind: 'ghost', onClick: function (close) { answered = true; resolve(null); close(); } },
          { label: opts.okLabel || 'OK', kind: 'primary', onClick: function (close, el) { answered = true; resolve(el.querySelector('input').value); close(); } }
        ],
        onClose: function () { if (!answered) resolve(null); }
      });
      m.el.querySelector('input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { answered = true; resolve(e.target.value); m.close(); }
      });
    });
  }

  /* ------------------------------------------------------------- forms */
  function normalizeOptions(options) {
    if (typeof options === 'function') options = options();
    return (options || []).map(function (o) {
      return typeof o === 'object' ? o : { value: o, label: o };
    });
  }

  function optionsHTML(options, selected, placeholder) {
    var out = placeholder !== undefined ? '<option value="">' + u.esc(placeholder) + '</option>' : '';
    var sel = Array.isArray(selected) ? selected.map(String) : [String(selected === undefined || selected === null ? '' : selected)];
    normalizeOptions(options).forEach(function (o) {
      out += '<option value="' + u.esc(o.value) + '"' + (sel.indexOf(String(o.value)) !== -1 ? ' selected' : '') + '>' + u.esc(o.label) + '</option>';
    });
    return out;
  }

  function fieldHTML(f, value) {
    var id = 'f_' + f.name + '_' + Math.random().toString(36).slice(2, 7);
    var v = value === undefined || value === null ? (f.default !== undefined ? f.default : '') : value;
    var req = f.required ? ' required' : '';
    var attrs = (f.placeholder ? ' placeholder="' + u.esc(f.placeholder) + '"' : '') +
      (f.min !== undefined ? ' min="' + f.min + '"' : '') +
      (f.max !== undefined ? ' max="' + f.max + '"' : '') +
      (f.step !== undefined ? ' step="' + f.step + '"' : '') +
      (f.readonly ? ' readonly' : '') + (f.disabled ? ' disabled' : '') + req;
    var input;
    switch (f.type) {
      case 'hidden':
        return '<input type="hidden" name="' + f.name + '" value="' + u.esc(v) + '">';
      case 'select':
        input = '<select class="input" id="' + id + '" name="' + f.name + '"' + attrs + (f.multiple ? ' multiple' : '') + '>' +
          optionsHTML(f.options, v, f.multiple ? undefined : (f.placeholder !== undefined ? f.placeholder : (f.required ? undefined : '— None —'))) + '</select>';
        break;
      case 'textarea':
        input = '<textarea class="input" id="' + id + '" name="' + f.name + '" rows="' + (f.rows || 3) + '"' + attrs + '>' + u.esc(v) + '</textarea>';
        break;
      case 'checkbox':
        return '<div class="field field-' + (f.col || 'full') + '"><label class="checkbox"><input type="checkbox" name="' + f.name + '"' +
          (v === true || v === 'true' || v === 1 ? ' checked' : '') + '><span>' + u.esc(f.label) + '</span></label>' +
          (f.help ? '<small class="field-help">' + u.esc(f.help) + '</small>' : '') + '</div>';
      case 'tags':
        input = '<input class="input" id="' + id + '" name="' + f.name + '" type="text" value="' + u.esc(Array.isArray(v) ? v.join(', ') : v) + '"' + attrs + '>';
        break;
      case 'checkboxes':
        var selected = Array.isArray(v) ? v : [];
        input = '<div class="checkbox-group">' + normalizeOptions(f.options).map(function (o) {
          return '<label class="checkbox"><input type="checkbox" name="' + f.name + '" value="' + u.esc(o.value) + '"' +
            (selected.indexOf(o.value) !== -1 ? ' checked' : '') + '><span>' + u.esc(o.label) + '</span></label>';
        }).join('') + '</div>';
        break;
      default:
        input = '<input class="input" id="' + id + '" name="' + f.name + '" type="' + (f.type || 'text') + '" value="' + u.esc(v) + '"' + attrs + '>';
    }
    return '<div class="field field-' + (f.col || 'full') + '">' +
      '<label class="field-label" for="' + id + '">' + u.esc(f.label || f.name) + (f.required ? ' <span class="req">*</span>' : '') + '</label>' +
      input + (f.help ? '<small class="field-help">' + u.esc(f.help) + '</small>' : '') +
      '<small class="field-error"></small></div>';
  }

  function formFields(fields, values) {
    values = values || {};
    return '<div class="form-grid">' + fields.map(function (f) {
      if (f.type === 'section') return '<div class="form-section field-full"><h4>' + u.esc(f.label) + '</h4></div>';
      return fieldHTML(f, values[f.name]);
    }).join('') + '</div>';
  }

  function readForm(form, fields) {
    var values = {}, errors = {};
    fields.forEach(function (f) {
      if (f.type === 'section') return;
      var els = form.querySelectorAll('[name="' + f.name + '"]');
      if (!els.length) return;
      var el = els[0], v;
      if (f.type === 'checkbox') v = el.checked;
      else if (f.type === 'checkboxes') v = Array.prototype.filter.call(els, function (x) { return x.checked; }).map(function (x) { return x.value; });
      else if (f.type === 'number') v = el.value === '' ? '' : parseFloat(el.value);
      else if (f.type === 'tags') v = el.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      else if (f.type === 'select' && f.multiple) v = Array.prototype.filter.call(el.options, function (o) { return o.selected; }).map(function (o) { return o.value; });
      else v = typeof el.value === 'string' ? el.value.trim() : el.value;
      values[f.name] = v;

      var err = null;
      if (f.required && (v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length))) err = 'Required';
      else if (f.type === 'email' && !u.validators.email(v)) err = 'Invalid email';
      else if (f.type === 'tel' && !u.validators.phone(v)) err = 'Invalid phone';
      else if (f.type === 'number' && v !== '' && f.min !== undefined && v < f.min) err = 'Must be ≥ ' + f.min;
      else if (f.type === 'number' && v !== '' && f.max !== undefined && v > f.max) err = 'Must be ≤ ' + f.max;
      else if (f.validate) err = f.validate(v, values) || null;
      if (err) errors[f.name] = err;
    });
    return { values: values, errors: errors };
  }

  function showErrors(form, errors) {
    u.$$('.field', form).forEach(function (fld) { fld.classList.remove('has-error'); var e = fld.querySelector('.field-error'); if (e) e.textContent = ''; });
    Object.keys(errors).forEach(function (name) {
      var input = form.querySelector('[name="' + name + '"]');
      if (!input) return;
      var fld = input.closest('.field');
      if (!fld) return;
      fld.classList.add('has-error');
      var e = fld.querySelector('.field-error');
      if (e) e.textContent = errors[name];
    });
    var first = form.querySelector('.has-error .input');
    if (first) first.focus();
  }

  function formModal(opts) {
    var form = u.createEl('form', { class: 'form', novalidate: true });
    form.innerHTML = formFields(opts.fields, opts.values) + (opts.extraHTML || '');
    function submit(close) {
      var r = readForm(form, opts.fields);
      if (Object.keys(r.errors).length) { showErrors(form, r.errors); return; }
      var result = opts.onSubmit(r.values, close, form);
      if (result === false) return;
      if (result && typeof result === 'object' && result.errors) { showErrors(form, result.errors); return; }
      close();
    }
    var m = modal({
      title: opts.title, size: opts.size || 'md', body: form,
      actions: (opts.extraActions || []).concat([
        { label: 'Cancel', kind: 'ghost' },
        { label: opts.submitLabel || 'Save', kind: 'primary', onClick: function (close) { submit(close); } }
      ]),
      onOpen: opts.onOpen
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); submit(m.close); });
    return m;
  }

  /* ------------------------------------------------------------ badges */
  var STATUS_KIND = {
    active: 'success', paid: 'success', operational: 'success', attended: 'success', completed: 'success', won: 'success', done: 'success', 'in-stock': 'success',
    pending: 'warning', frozen: 'info', maintenance: 'warning', sent: 'info', booked: 'info', scheduled: 'info', contacted: 'info', trial: 'purple', draft: 'neutral', waitlist: 'purple',
    expired: 'danger', overdue: 'danger', failed: 'danger', 'out-of-order': 'danger', 'no-show': 'danger', lost: 'danger', 'low-stock': 'warning', 'out-of-stock': 'danger',
    cancelled: 'neutral', void: 'neutral', refunded: 'neutral', retired: 'neutral', inactive: 'neutral', new: 'primary'
  };

  function badge(text, kind) {
    return '<span class="badge badge-' + (kind || 'neutral') + '">' + u.esc(text) + '</span>';
  }

  function statusBadge(status) {
    return badge(u.titleCase(status || 'unknown'), STATUS_KIND[status] || 'neutral');
  }

  function avatar(p, size) {
    var name = p ? u.fullName(p) : '?';
    var color = (p && p.color) || u.colorFor(p ? p.id || name : name);
    var s = size || 36;
    return '<span class="avatar" style="width:' + s + 'px;height:' + s + 'px;font-size:' + Math.round(s * 0.38) + 'px;background:' +
      u.hexToRgba(color, 0.15) + ';color:' + color + '" title="' + u.esc(name) + '">' +
      u.esc(p ? u.initials(p.firstName || name.split(' ')[0], p.lastName || name.split(' ')[1]) : '?') + '</span>';
  }

  function personCell(p, sub, href) {
    if (!p) return '<span class="muted">—</span>';
    var inner = avatar(p, 32) + '<div class="person-text"><div class="person-name">' + u.esc(u.fullName(p)) + '</div>' +
      (sub ? '<div class="person-sub">' + u.esc(sub) + '</div>' : '') + '</div>';
    return href ? '<a class="person" href="' + href + '">' + inner + '</a>' : '<div class="person">' + inner + '</div>';
  }

  function progress(value, max, kind) {
    var pct = max ? u.clamp(value / max * 100, 0, 100) : 0;
    if (!kind) kind = pct >= 90 ? 'danger' : pct >= 70 ? 'warning' : 'primary';
    return '<div class="progress" title="' + Math.round(pct) + '%"><div class="progress-bar progress-' + kind + '" style="width:' + pct + '%"></div></div>';
  }

  /* ------------------------------------------------------------- layout */
  function pageHeader(o) {
    return '<header class="page-header">' +
      '<div class="page-title-wrap">' +
      (o.back ? '<a class="icon-btn back-btn" href="#' + o.back + '" aria-label="Back">' + icon('arrowLeft') + '</a>' : '') +
      '<div><h1 class="page-title">' + u.esc(o.title) + '</h1>' +
      (o.subtitle ? '<p class="page-subtitle">' + (o.subtitleHTML ? o.subtitle : u.esc(o.subtitle)) + '</p>' : '') + '</div></div>' +
      (o.actions ? '<div class="page-actions">' + o.actions + '</div>' : '') +
      '</header>';
  }

  function button(label, opts) {
    opts = opts || {};
    return '<button type="button" class="btn btn-' + (opts.kind || 'secondary') + (opts.size ? ' btn-' + opts.size : '') + '"' +
      (opts.action ? ' data-action="' + opts.action + '"' : '') +
      (opts.id ? ' data-id="' + u.esc(opts.id) + '"' : '') +
      (opts.title ? ' title="' + u.esc(opts.title) + '"' : '') +
      (opts.disabled ? ' disabled' : '') + '>' +
      (opts.icon ? icon(opts.icon, 16) : '') + (label ? '<span>' + u.esc(label) + '</span>' : '') + '</button>';
  }

  function iconButton(iconName, opts) {
    opts = opts || {};
    return '<button type="button" class="icon-btn' + (opts.danger ? ' danger' : '') + '"' +
      (opts.action ? ' data-action="' + opts.action + '"' : '') +
      (opts.id ? ' data-id="' + u.esc(opts.id) + '"' : '') +
      ' title="' + u.esc(opts.title || iconName) + '" aria-label="' + u.esc(opts.title || iconName) + '">' + icon(iconName, 16) + '</button>';
  }

  function statCard(o) {
    var trend = '';
    if (o.trend !== undefined && o.trend !== null && !isNaN(o.trend)) {
      var up = o.trend >= 0;
      var good = o.invertTrend ? !up : up;
      trend = '<span class="stat-trend ' + (good ? 'up' : 'down') + '">' + icon(up ? 'trending' : 'trendingDown', 14) +
        Math.abs(o.trend).toFixed(1) + '%</span>' + (o.trendLabel ? '<span class="stat-trend-label">' + u.esc(o.trendLabel) + '</span>' : '');
    }
    var tag = o.href ? 'a' : 'div';
    return '<' + tag + ' class="stat-card"' + (o.href ? ' href="' + o.href + '"' : '') + '>' +
      '<div class="stat-icon" style="background:' + u.hexToRgba(o.color || '#4f46e5', 0.12) + ';color:' + (o.color || '#4f46e5') + '">' + icon(o.icon || 'activity', 20) + '</div>' +
      '<div class="stat-body"><div class="stat-label">' + u.esc(o.label) + '</div>' +
      '<div class="stat-value">' + u.esc(o.value) + '</div>' +
      (trend || o.sub ? '<div class="stat-meta">' + trend + (o.sub ? '<span class="stat-sub">' + u.esc(o.sub) + '</span>' : '') + '</div>' : '') +
      '</div></' + tag + '>';
  }

  function emptyState(o) {
    o = o || {};
    return '<div class="empty-state">' +
      '<div class="empty-icon">' + icon(o.icon || 'inbox', 28) + '</div>' +
      '<h3>' + u.esc(o.title || 'Nothing here yet') + '</h3>' +
      (o.message ? '<p>' + u.esc(o.message) + '</p>' : '') +
      (o.action || '') + '</div>';
  }

  function card(title, body, opts) {
    opts = opts || {};
    return '<section class="card' + (opts.class ? ' ' + opts.class : '') + '">' +
      (title ? '<div class="card-header"><h3 class="card-title">' + u.esc(title) + '</h3>' + (opts.actions ? '<div class="card-actions">' + opts.actions + '</div>' : '') + '</div>' : '') +
      '<div class="card-body' + (opts.flush ? ' flush' : '') + '">' + body + '</div></section>';
  }

  function keyValue(pairs) {
    return '<dl class="kv">' + pairs.filter(Boolean).map(function (p) {
      return '<dt>' + u.esc(p[0]) + '</dt><dd>' + (p[2] ? p[1] : u.esc(p[1] === undefined || p[1] === null || p[1] === '' ? '—' : p[1])) + '</dd>';
    }).join('') + '</dl>';
  }

  /* -------------------------------------------------------------- tabs */
  function tabs(el, items, activeId, onChange) {
    var active = activeId || items[0].id;
    el.innerHTML = '<div class="tabs" role="tablist">' + items.map(function (t) {
      return '<button class="tab" role="tab" data-tab="' + t.id + '">' + u.esc(t.label) +
        (t.count !== undefined ? '<span class="tab-count">' + t.count + '</span>' : '') + '</button>';
    }).join('') + '</div><div class="tab-panel"></div>';
    var panel = el.querySelector('.tab-panel');
    function show(id) {
      active = id;
      u.$$('.tab', el).forEach(function (b) {
        var on = b.getAttribute('data-tab') === id;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      var fresh = panel.cloneNode(false);
      panel.parentNode.replaceChild(fresh, panel);
      panel = fresh;
      var t = items.filter(function (x) { return x.id === id; })[0] || items[0];
      t.render(panel);
      if (onChange) onChange(id);
    }
    el.querySelector('.tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.tab');
      if (b) show(b.getAttribute('data-tab'));
    });
    show(active);
    return { show: show, active: function () { return active; } };
  }

  /* ----------------------------------------------------------- dropdown */
  var openDropdown = null;
  function closeDropdown() { if (openDropdown) { openDropdown.remove(); openDropdown = null; } }
  document.addEventListener('click', function (e) {
    if (openDropdown && !openDropdown.contains(e.target)) closeDropdown();
  });
  window.addEventListener('resize', closeDropdown);

  function dropdown(anchor, items) {
    closeDropdown();
    var menu = u.createEl('div', { class: 'dropdown-menu', role: 'menu' });
    items.forEach(function (it) {
      if (it.divider) { menu.appendChild(u.createEl('div', { class: 'dropdown-divider' })); return; }
      var b = u.createEl('button', { class: 'dropdown-item' + (it.danger ? ' danger' : ''), role: 'menuitem', type: 'button' });
      b.innerHTML = (it.icon ? icon(it.icon, 16) : '') + '<span>' + u.esc(it.label) + '</span>';
      b.addEventListener('click', function (e) { e.stopPropagation(); closeDropdown(); it.onClick && it.onClick(); });
      menu.appendChild(b);
    });
    document.body.appendChild(menu);
    var r = anchor.getBoundingClientRect();
    var mw = menu.offsetWidth, mh = menu.offsetHeight;
    var left = Math.min(r.right - mw, window.innerWidth - mw - 8);
    var top = r.bottom + 4;
    if (top + mh > window.innerHeight - 8) top = r.top - mh - 4;
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = Math.max(8, top + window.scrollY) + 'px';
    setTimeout(function () { openDropdown = menu; }, 0);
  }

  /* -------------------------------------------------------------- table */
  function table(opts) {
    var state = {
      rows: opts.rows || [],
      search: opts.search || '',
      sortKey: opts.initialSort ? opts.initialSort.key : null,
      sortDir: opts.initialSort ? opts.initialSort.dir || 'asc' : 'asc',
      page: 1,
      pageSize: opts.pageSize || 15,
      selected: {}
    };
    var root = opts.el;
    root.classList.add('data-table-wrap');
    root.innerHTML =
      (opts.searchKeys || opts.toolbar ? '<div class="table-toolbar">' +
        (opts.searchKeys ? '<div class="search-box">' + icon('search', 16) + '<input type="search" class="input" placeholder="' + u.esc(opts.searchPlaceholder || 'Search…') + '" value="' + u.esc(state.search) + '"></div>' : '') +
        '<div class="table-toolbar-extra">' + (opts.toolbar || '') + '</div></div>' : '') +
      '<div class="table-scroll"><table class="data-table"><thead></thead><tbody></tbody></table></div>' +
      '<div class="table-footer"></div>';

    var thead = root.querySelector('thead');
    var tbody = root.querySelector('tbody');
    var footer = root.querySelector('.table-footer');
    var searchInput = root.querySelector('.table-toolbar input[type=search]');

    function filtered() {
      var rows = state.rows;
      if (state.search && opts.searchKeys) {
        rows = rows.filter(function (r) { return u.matchesSearch(r, state.search, opts.searchKeys); });
      }
      if (state.sortKey) {
        var col = opts.columns.filter(function (c) { return c.key === state.sortKey; })[0];
        var fn = col && col.sortValue ? col.sortValue : function (r) { return r[state.sortKey]; };
        rows = u.sortBy(rows, fn, state.sortDir);
      }
      return rows;
    }

    function renderHead() {
      thead.innerHTML = '<tr>' + opts.columns.map(function (c) {
        var sortable = c.sortable !== false && c.key;
        var active = state.sortKey === c.key;
        return '<th' + (c.width ? ' style="width:' + c.width + '"' : '') + ' class="' + (c.align ? 'align-' + c.align : '') +
          (sortable ? ' sortable' : '') + (active ? ' sorted' : '') + '"' + (sortable ? ' data-sort="' + c.key + '"' : '') + '>' +
          u.esc(c.label || '') + (active ? icon(state.sortDir === 'asc' ? 'chevronUp' : 'chevronDown', 12) : '') + '</th>';
      }).join('') + '</tr>';
    }

    function renderBody() {
      var rows = filtered();
      var pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
      if (state.page > pages) state.page = pages;
      var start = (state.page - 1) * state.pageSize;
      var pageRows = rows.slice(start, start + state.pageSize);
      if (!pageRows.length) {
        tbody.innerHTML = '<tr class="empty-row"><td colspan="' + opts.columns.length + '">' +
          (state.search ? 'No results for “' + u.esc(state.search) + '”' : (opts.empty || 'No records yet')) + '</td></tr>';
      } else {
        tbody.innerHTML = pageRows.map(function (r) {
          return '<tr data-id="' + u.esc(r.id) + '"' + (opts.onRowClick ? ' class="clickable ' + (opts.rowClass ? opts.rowClass(r) : '') + '"' : (opts.rowClass ? ' class="' + opts.rowClass(r) + '"' : '')) + '>' +
            opts.columns.map(function (c) {
              var val = c.render ? c.render(r) : u.esc(r[c.key] === undefined || r[c.key] === null || r[c.key] === '' ? '—' : r[c.key]);
              return '<td class="' + (c.align ? 'align-' + c.align : '') + (c.class ? ' ' + c.class : '') + '"' + (c.label ? ' data-label="' + u.esc(c.label) + '"' : '') + '>' + val + '</td>';
            }).join('') + '</tr>';
        }).join('');
      }
      footer.innerHTML = rows.length ?
        '<span class="muted">Showing ' + (start + 1) + '–' + Math.min(start + state.pageSize, rows.length) + ' of ' + rows.length + '</span>' +
        (pages > 1 ? '<div class="pager">' +
          '<button class="icon-btn" data-page="prev"' + (state.page === 1 ? ' disabled' : '') + ' aria-label="Previous page">' + icon('chevronLeft', 16) + '</button>' +
          '<span>Page ' + state.page + ' / ' + pages + '</span>' +
          '<button class="icon-btn" data-page="next"' + (state.page === pages ? ' disabled' : '') + ' aria-label="Next page">' + icon('chevronRight', 16) + '</button></div>' : '')
        : '';
    }

    thead.addEventListener('click', function (e) {
      var th = e.target.closest('th[data-sort]');
      if (!th) return;
      var k = th.getAttribute('data-sort');
      if (state.sortKey === k) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      else { state.sortKey = k; state.sortDir = 'asc'; }
      renderHead(); renderBody();
    });
    footer.addEventListener('click', function (e) {
      var b = e.target.closest('[data-page]');
      if (!b) return;
      state.page += b.getAttribute('data-page') === 'next' ? 1 : -1;
      renderBody();
    });
    if (opts.onRowClick) {
      tbody.addEventListener('click', function (e) {
        if (e.target.closest('button, a, input, select, label')) return;
        var tr = e.target.closest('tr[data-id]');
        if (!tr) return;
        var id = tr.getAttribute('data-id');
        var row = state.rows.filter(function (r) { return String(r.id) === id; })[0];
        if (row) opts.onRowClick(row, e);
      });
    }
    if (searchInput) {
      searchInput.addEventListener('input', u.debounce(function () {
        state.search = searchInput.value.trim();
        state.page = 1;
        renderBody();
        if (opts.onSearch) opts.onSearch(state.search);
      }, 150));
    }

    renderHead();
    renderBody();

    return {
      update: function (rows) { state.rows = rows || []; renderBody(); },
      getRows: function () { return filtered(); },
      setSearch: function (t) { state.search = t; if (searchInput) searchInput.value = t; state.page = 1; renderBody(); },
      el: root
    };
  }

  /* -------------------------------------------------------- filter bar */
  function filterSelect(name, label, options, selected) {
    return '<label class="filter-select"><span class="sr-only">' + u.esc(label) + '</span><select class="input input-sm" data-filter="' + name + '">' +
      optionsHTML(options, selected, label) + '</select></label>';
  }

  function segmented(name, options, selected) {
    return '<div class="segmented" data-segment="' + name + '">' + normalizeOptions(options).map(function (o) {
      return '<button type="button" class="seg' + (String(o.value) === String(selected) ? ' active' : '') + '" data-value="' + u.esc(o.value) + '">' +
        (o.icon ? icon(o.icon, 14) : '') + u.esc(o.label) + '</button>';
    }).join('') + '</div>';
  }

  function bindSegmented(root, name, onChange) {
    var seg = root.querySelector('[data-segment="' + name + '"]');
    if (!seg) return;
    seg.addEventListener('click', function (e) {
      var b = e.target.closest('.seg');
      if (!b) return;
      u.$$('.seg', seg).forEach(function (x) { x.classList.toggle('active', x === b); });
      onChange(b.getAttribute('data-value'));
    });
  }

  /* --------------------------------------------------------- lookups */
  function memberOptions(filterFn) {
    return u.sortBy(GM.store.list('members', filterFn), function (m) { return u.fullName(m); })
      .map(function (m) { return { value: m.id, label: u.fullName(m) }; });
  }
  function trainerOptions() {
    return u.sortBy(GM.store.list('trainers', function (t) { return t.active !== false; }), function (t) { return u.fullName(t); })
      .map(function (t) { return { value: t.id, label: u.fullName(t) }; });
  }
  function planOptions() {
    return GM.store.list('plans', function (p) { return p.active !== false; })
      .map(function (p) { return { value: p.id, label: p.name + ' — ' + u.fmtMoney(p.price) }; });
  }
  function staffOptions() {
    return GM.store.list('staff', function (s) { return s.status !== 'inactive'; })
      .map(function (s) { return { value: s.id, label: u.fullName(s) + ' (' + s.role + ')' }; });
  }

  /* -------------------------------------------------- member picker */
  function memberPicker(opts) {
    // modal with searchable member list; opts.onPick(member)
    var body = u.createEl('div', { class: 'picker' });
    body.innerHTML = '<div class="search-box">' + icon('search', 16) + '<input type="search" class="input" placeholder="Search name, email, phone or barcode…" autofocus></div><div class="picker-list"></div>';
    var listEl = body.querySelector('.picker-list');
    var input = body.querySelector('input');
    var members = GM.store.list('members', opts && opts.filter);
    function render() {
      var t = input.value.trim();
      var rows = members.filter(function (m) {
        return u.matchesSearch(m, t, ['firstName', 'lastName', 'email', 'phone', 'barcode', function (x) { return u.fullName(x); }]);
      }).slice(0, 50);
      listEl.innerHTML = rows.length ? rows.map(function (m) {
        return '<button type="button" class="picker-item" data-id="' + m.id + '">' + personCell(m, m.email) + statusBadge(GM.store.membershipState(m)) + '</button>';
      }).join('') : '<p class="muted pad">No members found.</p>';
    }
    input.addEventListener('input', u.debounce(render, 100));
    var m = modal({ title: (opts && opts.title) || 'Select member', body: body, size: 'md' });
    listEl.addEventListener('click', function (e) {
      var b = e.target.closest('.picker-item');
      if (!b) return;
      var mem = GM.store.get('members', b.getAttribute('data-id'));
      m.close();
      if (opts && opts.onPick) opts.onPick(mem);
    });
    render();
    return m;
  }

  GM.ui = {
    toast: toast, modal: modal, confirm: confirm, prompt: prompt,
    formModal: formModal, formFields: formFields, readForm: readForm, showErrors: showErrors, fieldHTML: fieldHTML,
    optionsHTML: optionsHTML, normalizeOptions: normalizeOptions,
    badge: badge, statusBadge: statusBadge, avatar: avatar, personCell: personCell, progress: progress,
    pageHeader: pageHeader, button: button, iconButton: iconButton, statCard: statCard, emptyState: emptyState,
    card: card, keyValue: keyValue, tabs: tabs, dropdown: dropdown, closeDropdown: closeDropdown,
    table: table, filterSelect: filterSelect, segmented: segmented, bindSegmented: bindSegmented,
    memberOptions: memberOptions, trainerOptions: trainerOptions, planOptions: planOptions, staffOptions: staffOptions,
    memberPicker: memberPicker, STATUS_KIND: STATUS_KIND,
    icon: icon
  };
})(window.GM);
