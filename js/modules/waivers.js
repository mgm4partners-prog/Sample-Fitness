/* ==========================================================================
   GymFlow - modules/waivers.js
   Waiver documents with versioning, canvas signature capture, missing
   signature tracking and printable signed copies.
   Editing a waiver never changes signed text: it creates a new version and
   retires the previous one, so every signature points at exactly what was
   agreed to.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var DEFAULT_LIABILITY = 'I, {{memberName}}, voluntarily choose to use the facilities, equipment and services of {{gymName}}.\n\n' +
    '1. Assumption of risk. I understand that physical exercise carries an inherent risk of injury. I confirm I am in suitable health to exercise and will stop and inform staff if I feel unwell.\n\n' +
    '2. Rules. I agree to follow posted rules, use equipment as instructed and re-rack weights after use.\n\n' +
    '3. Release. To the extent permitted by law, I release {{gymName}} and its staff from liability for injury or loss arising from ordinary use of the facilities, except where caused by negligence.\n\n' +
    '4. Medical. I authorise staff to call emergency services on my behalf if needed.\n\n' +
    'Signed on {{date}}.';
  var DEFAULT_PHOTO = 'I, {{memberName}}, consent to {{gymName}} using photos or video taken during classes and events in which I may appear, for social media and promotional material.\n\n' +
    'I may withdraw this consent at any time by informing reception. Withdrawal does not affect material already published.\n\nSigned on {{date}}.';

  /* ------------------------------------------------------------------ seed */
  function ensureSeed() {
    if (store.count('waivers')) return;
    var liability = store.insert('waivers', { key: 'liability', title: 'Liability Waiver & Release', version: 1, body: DEFAULT_LIABILITY, active: true, requireSignature: true }, { silent: true });
    store.insert('waivers', { key: 'photo-consent', title: 'Photo & Media Consent', version: 1, body: DEFAULT_PHOTO, active: true, requireSignature: false }, { silent: true });
    // Signatures for a deterministic subset of members so the missing list is meaningful.
    var rng = u.createRng(424242);
    var sigs = [];
    store.all('members').forEach(function (m) {
      if (!rng.chance(0.7)) return;
      var signed = m.joinDate ? u.addDays(m.joinDate, rng.int(0, 2)) : new Date();
      sigs.push({ waiverId: liability.id, memberId: m.id, signedAt: signed.toISOString(), signatureData: squiggle(rng), ip: '' });
    });
    if (sigs.length) store.insertMany('signatures', sigs);
  }

  function squiggle(rng) {
    var x = 30, y = 80, d = 'M' + x + ' ' + y;
    var n = rng.int(6, 10);
    for (var i = 0; i < n; i++) {
      x += rng.int(25, 50);
      var cy = y + rng.int(-45, 45);
      d += ' Q' + (x - 15) + ' ' + cy + ' ' + x + ' ' + (y + rng.int(-15, 15));
    }
    return d;
  }

  /* --------------------------------------------------------------- helpers */
  function currentWaivers() {
    return u.sortBy(store.list('waivers', function (w) { return w.active; }), 'title');
  }

  function versionsOf(key) {
    return u.sortBy(store.list('waivers', function (w) { return w.key === key; }), 'version', 'desc');
  }

  function signatureFor(waiverId, memberId) {
    return store.list('signatures', function (s) { return s.waiverId === waiverId && s.memberId === memberId; })[0] || null;
  }

  function fillText(body, member, date) {
    var s = store.getSettings();
    return String(body || '')
      .replace(/\{\{memberName\}\}/g, member ? u.fullName(member) : '________________')
      .replace(/\{\{gymName\}\}/g, s.gymName)
      .replace(/\{\{date\}\}/g, u.fmtDate(date || new Date(), 'long'));
  }

  function missingFor(w) {
    var signed = {};
    store.list('signatures', function (s) { return s.waiverId === w.id; }).forEach(function (s) { signed[s.memberId] = true; });
    return store.list('members', function (m) {
      var st = store.membershipState(m);
      return (st === 'active' || st === 'frozen') && !signed[m.id];
    });
  }

  function signatureSVG(path, w, h) {
    return '<svg class="wv-sig-svg" viewBox="0 0 500 160" width="' + (w || 250) + '" height="' + (h || 80) + '" preserveAspectRatio="xMidYMid meet">' +
      '<path d="' + u.esc(path || '') + '" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  /* ---------------------------------------------------------------- page */
  function render(ctx) {
    ensureSeed();
    var el = ctx.el;
    var waivers = currentWaivers();
    var required = waivers.filter(function (w) { return w.requireSignature; });
    var missingTotal = u.sumBy(required, function (w) { return missingFor(w).length; });
    var activeMembers = store.count('members', function (m) { var s = store.membershipState(m); return s === 'active' || s === 'frozen'; });
    var sigs = store.all('signatures');
    var recent = sigs.filter(function (s) { return u.diffDays(new Date(), s.signedAt) <= 30; }).length;
    var compliant = required.length ? Math.max(0, activeMembers - u.uniq(required.map(missingFor).reduce(function (a, b) { return a.concat(b.map(function (m) { return m.id; })); }, [])).length) : activeMembers;

    el.innerHTML = ui.pageHeader({
      title: 'Waivers',
      subtitle: 'Liability and consent documents, with signatures captured at the front desk.',
      actions: ui.button('Collect signature', { icon: 'edit', action: 'collect' }) + ui.button('New waiver', { kind: 'primary', icon: 'plus', action: 'new' })
    }) +
      '<div class="grid-4 wv-stats">' +
      ui.statCard({ label: 'Active documents', value: waivers.length, icon: 'file', color: '#4f46e5', sub: required.length + ' required' }) +
      ui.statCard({ label: 'Fully compliant', value: u.fmtPercent(activeMembers ? compliant / activeMembers * 100 : 100, 0), icon: 'checkCircle', color: '#059669', sub: compliant + ' of ' + activeMembers + ' members' }) +
      ui.statCard({ label: 'Missing signatures', value: missingTotal, icon: 'alert', color: missingTotal ? '#dc2626' : '#059669' }) +
      ui.statCard({ label: 'Signed (30 days)', value: recent, icon: 'edit', color: '#0891b2', sub: sigs.length + ' all time' }) +
      '</div><div class="wv-tabs"></div>';

    el.querySelector('.page-actions').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.getAttribute('data-action') === 'new') openEditor(null, refresh);
      if (b.getAttribute('data-action') === 'collect') {
        ui.memberPicker({ title: 'Collect signature for…', onPick: function (m) { pickWaiverAndSign(m, refresh); } });
      }
    });

    var tabsApi = ui.tabs(el.querySelector('.wv-tabs'), [
      { id: 'documents', label: 'Documents', count: waivers.length, render: renderDocuments },
      { id: 'missing', label: 'Missing', count: missingTotal, render: renderMissing },
      { id: 'signed', label: 'Signed records', count: sigs.length, render: renderSigned }
    ], ctx.query.tab || 'documents', function (id) { GM.router.setQuery({ tab: id }); });

    function refresh() { GM.router.setQuery({ tab: tabsApi.active() }); GM.router.refresh(); }

    /* -------------------------------------------------------- documents */
    function renderDocuments(panel) {
      if (!waivers.length) {
        panel.innerHTML = ui.emptyState({ icon: 'file', title: 'No active waivers', message: 'Create a waiver document to start collecting signatures.' });
        return;
      }
      panel.innerHTML = '<div class="wv-docs">' + waivers.map(function (w) {
        var signedCount = store.count('signatures', function (s) { return s.waiverId === w.id; });
        var missing = missingFor(w).length;
        var total = signedCount + missing;
        return '<article class="wv-doc card" data-id="' + w.id + '">' +
          '<header><div><h3>' + u.esc(w.title) + '</h3><small class="muted">Version ' + w.version + ' · updated ' + u.fmtDate(w.updatedAt) + '</small></div>' +
          (w.requireSignature ? ui.badge('Required', 'danger') : ui.badge('Optional', 'neutral')) + '</header>' +
          '<p class="wv-doc-excerpt">' + u.esc(u.truncate(fillText(w.body), 220)) + '</p>' +
          '<div class="wv-doc-progress"><span>' + signedCount + ' signed</span>' + ui.progress(signedCount, total || 1, 'success') +
          '<span class="muted">' + missing + ' missing</span></div>' +
          '<footer>' +
          ui.button('Preview', { size: 'sm', kind: 'ghost', icon: 'eye', action: 'preview', id: w.id }) +
          ui.button('History', { size: 'sm', kind: 'ghost', icon: 'clock', action: 'history', id: w.id }) +
          ui.button('New version', { size: 'sm', kind: 'ghost', icon: 'edit', action: 'edit', id: w.id }) +
          ui.button('Sign', { size: 'sm', kind: 'primary', icon: 'edit', action: 'sign', id: w.id }) +
          ui.iconButton('trash', { action: 'archive', id: w.id, title: 'Archive', danger: true }) +
          '</footer></article>';
      }).join('') + '</div>';

      panel.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action]');
        if (!b) return;
        var w = store.get('waivers', b.getAttribute('data-id'));
        if (!w) return;
        var a = b.getAttribute('data-action');
        if (a === 'preview') previewWaiver(w);
        if (a === 'history') showHistory(w);
        if (a === 'edit') openEditor(w, refresh);
        if (a === 'sign') ui.memberPicker({ title: 'Who is signing “' + w.title + '”?', onPick: function (m) { openSignPad(w, m, refresh); } });
        if (a === 'archive') {
          ui.confirm('Archive “' + w.title + '”? Existing signatures are kept, but members will no longer be asked to sign it.', { okLabel: 'Archive', danger: true })
            .then(function (ok) { if (ok) { store.update('waivers', w.id, { active: false }); ui.toast('Waiver archived', 'success'); refresh(); } });
        }
      });
    }

    /* ---------------------------------------------------------- missing */
    function renderMissing(panel) {
      var rows = [];
      required.forEach(function (w) {
        missingFor(w).forEach(function (m) {
          rows.push({ id: w.id + '__' + m.id, waiverId: w.id, memberId: m.id, member: u.fullName(m), email: m.email, waiver: w.title + ' v' + w.version, joinDate: m.joinDate, m: m });
        });
      });
      if (!rows.length) {
        panel.innerHTML = ui.emptyState({ icon: 'checkCircle', title: 'Everyone is covered', message: 'All active members have signed every required waiver.' });
        return;
      }
      var host = u.createEl('div');
      panel.appendChild(host);
      ui.table({
        el: host, rows: rows, pageSize: 15, searchKeys: ['member', 'email', 'waiver'], initialSort: { key: 'joinDate', dir: 'desc' },
        toolbar: ui.button('Export list', { size: 'sm', icon: 'download', action: 'export' }),
        columns: [
          { key: 'member', label: 'Member', render: function (r) { return ui.personCell(r.m, r.email, '#/members/' + r.memberId); } },
          { key: 'waiver', label: 'Waiver' },
          { key: 'joinDate', label: 'Joined', render: function (r) { return u.fmtDate(r.joinDate); } },
          { key: 'state', label: 'Status', sortable: false, render: function (r) { return ui.statusBadge(store.membershipState(r.m)); } },
          { key: 'act', label: '', sortable: false, align: 'right', render: function (r) {
            return ui.button('Sign now', { size: 'sm', kind: 'primary', action: 'sign-now', id: r.id });
          } }
        ]
      });
      panel.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action]');
        if (!b) return;
        if (b.getAttribute('data-action') === 'export') {
          u.download('missing-waivers-' + u.todayISO() + '.csv', u.toCSV(rows, [
            { key: 'member', label: 'Member' }, { key: 'email', label: 'Email' }, { key: 'waiver', label: 'Waiver' }, { key: 'joinDate', label: 'Joined' }
          ]), 'text/csv');
          return;
        }
        var parts = b.getAttribute('data-id').split('__');
        openSignPad(store.get('waivers', parts[0]), store.get('members', parts[1]), refresh);
      });
    }

    /* ----------------------------------------------------------- signed */
    function renderSigned(panel) {
      var rows = store.all('signatures').map(function (s) {
        var w = store.get('waivers', s.waiverId), m = store.get('members', s.memberId);
        return { id: s.id, sig: s, w: w, m: m, member: m ? u.fullName(m) : 'Deleted member', waiver: w ? w.title : 'Deleted waiver', version: w ? w.version : 0, current: !!(w && w.active), signedAt: s.signedAt };
      });
      var host = u.createEl('div');
      panel.appendChild(host);
      ui.table({
        el: host, rows: rows, pageSize: 15, searchKeys: ['member', 'waiver'], initialSort: { key: 'signedAt', dir: 'desc' },
        empty: 'No signatures collected yet',
        columns: [
          { key: 'member', label: 'Member', render: function (r) { return r.m ? ui.personCell(r.m, r.m.email, '#/members/' + r.m.id) : u.esc(r.member); } },
          { key: 'waiver', label: 'Waiver', render: function (r) { return u.esc(r.waiver) + ' <span class="muted">v' + r.version + '</span>' + (r.current ? '' : ' ' + ui.badge('Superseded', 'warning')); } },
          { key: 'signature', label: 'Signature', sortable: false, render: function (r) { return '<span class="wv-sig-thumb">' + signatureSVG(r.sig.signatureData, 120, 38) + '</span>'; } },
          { key: 'signedAt', label: 'Signed', render: function (r) { return u.fmtDateTime(r.signedAt); } },
          { key: 'act', label: '', sortable: false, align: 'right', render: function (r) {
            return ui.iconButton('printer', { action: 'print', id: r.id, title: 'View / print' }) + ui.iconButton('trash', { action: 'del', id: r.id, title: 'Delete', danger: true });
          } }
        ],
        onRowClick: function (r) { printSigned(r.sig); }
      });
      panel.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action]');
        if (!b) return;
        var s = store.get('signatures', b.getAttribute('data-id'));
        if (!s) return;
        if (b.getAttribute('data-action') === 'print') printSigned(s);
        if (b.getAttribute('data-action') === 'del') {
          ui.confirm('Delete this signature record? The member will need to sign again.', { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (ok) { store.remove('signatures', s.id); refresh(); }
          });
        }
      });
    }
  }

  /* -------------------------------------------------------------- editor */
  function openEditor(existing, onDone) {
    var fields = [
      { name: 'title', label: 'Title', required: true },
      { name: 'body', label: 'Waiver text', type: 'textarea', rows: 12, required: true,
        help: 'Placeholders: {{memberName}}, {{gymName}}, {{date}}. Saving creates a new version; existing signatures keep the old text.' },
      { name: 'requireSignature', label: 'Required for all active members', type: 'checkbox' }
    ];
    ui.formModal({
      title: existing ? 'New version of “' + existing.title + '”' : 'New waiver', size: 'lg', fields: fields,
      values: existing ? existing : { requireSignature: true, body: '' },
      submitLabel: existing ? 'Publish v' + (existing.version + 1) : 'Create waiver',
      onSubmit: function (v) {
        if (existing) {
          if (v.title === existing.title && v.body === existing.body && v.requireSignature === existing.requireSignature) {
            ui.toast('No changes to publish', 'info');
            return;
          }
          // Signature requirement changes alone do not need a new version.
          if (v.title === existing.title && v.body === existing.body) {
            store.update('waivers', existing.id, { requireSignature: v.requireSignature });
            ui.toast('Waiver updated', 'success');
          } else {
            store.update('waivers', existing.id, { active: false });
            store.insert('waivers', { key: existing.key, title: v.title, body: v.body, requireSignature: v.requireSignature, version: existing.version + 1, active: true });
            ui.toast('Version ' + (existing.version + 1) + ' published. Members will be asked to sign again.', 'success');
          }
        } else {
          var key = u.slugify(v.title) || u.uid('w');
          if (store.count('waivers', function (w) { return w.key === key; })) key += '-' + Date.now().toString(36);
          store.insert('waivers', { key: key, title: v.title, body: v.body, requireSignature: v.requireSignature, version: 1, active: true });
          ui.toast('Waiver created', 'success');
        }
        if (onDone) onDone();
      }
    });
  }

  function previewWaiver(w) {
    ui.modal({
      title: w.title + ' — v' + w.version, size: 'lg',
      body: '<div class="wv-text">' + u.esc(fillText(w.body)).replace(/\n/g, '<br>') + '</div>',
      actions: [{ label: 'Close', kind: 'primary' }]
    });
  }

  function showHistory(w) {
    var versions = versionsOf(w.key);
    ui.modal({
      title: 'Version history — ' + w.title, size: 'md',
      body: '<ol class="wv-history">' + versions.map(function (v) {
        var n = store.count('signatures', function (s) { return s.waiverId === v.id; });
        return '<li><div><b>Version ' + v.version + '</b> ' + (v.active ? ui.badge('Current', 'success') : ui.badge('Retired', 'neutral')) +
          '<small class="muted">Created ' + u.fmtDate(v.createdAt) + ' · ' + u.pluralize(n, 'signature') + '</small></div>' +
          '<button class="btn btn-ghost btn-sm" data-view="' + v.id + '">View text</button></li>';
      }).join('') + '</ol>',
      actions: [{ label: 'Close', kind: 'primary' }],
      onOpen: function (el) {
        el.addEventListener('click', function (e) {
          var b = e.target.closest('[data-view]');
          if (b) previewWaiver(store.get('waivers', b.getAttribute('data-view')));
        });
      }
    });
  }

  /* --------------------------------------------------------- signing flow */
  function pickWaiverAndSign(member, onDone) {
    var pending = currentWaivers().filter(function (w) { return !signatureFor(w.id, member.id); });
    if (!pending.length) { ui.toast(u.fullName(member) + ' has signed every current waiver.', 'success'); return; }
    if (pending.length === 1) { openSignPad(pending[0], member, onDone); return; }
    var m = ui.modal({
      title: 'Which waiver?', size: 'sm',
      body: '<div class="wv-pick">' + pending.map(function (w) {
        return '<button type="button" class="wv-pick-item" data-id="' + w.id + '"><b>' + u.esc(w.title) + '</b><small>v' + w.version +
          (w.requireSignature ? ' · required' : '') + '</small></button>';
      }).join('') + '</div>'
    });
    m.el.addEventListener('click', function (e) {
      var b = e.target.closest('.wv-pick-item');
      if (!b) return;
      m.close();
      openSignPad(store.get('waivers', b.getAttribute('data-id')), member, onDone);
    });
  }

  function openSignPad(w, member, onDone) {
    if (!w || !member) return;
    var existing = signatureFor(w.id, member.id);
    var body = u.createEl('div', { class: 'wv-sign' });
    body.innerHTML = '<div class="wv-text wv-text-scroll">' + u.esc(fillText(w.body, member)).replace(/\n/g, '<br>') + '</div>' +
      (existing ? '<div class="wv-note">' + icon('info', 14) + ' Already signed on ' + u.fmtDate(existing.signedAt) + '. Signing again replaces that record.</div>' : '') +
      '<label class="checkbox wv-agree"><input type="checkbox" name="agree"><span>I, <b>' + u.esc(u.fullName(member)) + '</b>, have read and agree to this document.</span></label>' +
      '<div class="wv-pad-wrap"><canvas class="wv-pad" width="500" height="160" aria-label="Signature pad"></canvas>' +
      '<span class="wv-pad-hint">Sign here</span><button type="button" class="btn btn-ghost btn-sm wv-clear">' + icon('refresh', 14) + 'Clear</button></div>' +
      '<small class="wv-err"></small>';
    var pad = createPad(body.querySelector('canvas'), function (hasInk) {
      body.querySelector('.wv-pad-hint').style.display = hasInk ? 'none' : '';
    });
    body.querySelector('.wv-clear').addEventListener('click', pad.clear);

    ui.modal({
      title: 'Sign: ' + w.title, size: 'lg', body: body, persistent: true,
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save signature', kind: 'primary', icon: 'check', onClick: function (close) {
          var err = body.querySelector('.wv-err');
          if (!body.querySelector('[name="agree"]').checked) { err.textContent = 'Please tick the agreement box.'; return; }
          if (pad.isEmpty()) { err.textContent = 'Please sign in the box.'; return; }
          if (existing) store.remove('signatures', existing.id, { silent: true });
          var rec = store.insert('signatures', { waiverId: w.id, memberId: member.id, signedAt: u.nowISO(), signatureData: pad.toPath(), ip: '' });
          store.log('signed', 'members', member.id, w.title + ' v' + w.version);
          ui.toast('Signature saved for ' + u.fullName(member), 'success');
          close();
          if (onDone) onDone(rec);
        } }
      ],
      onClose: function () { pad.destroy(); }
    });
    setTimeout(pad.resize, 60);
  }

  /* Signature pad using pointer events (mouse, pen and touch). Strokes are
     stored in a fixed 500x160 coordinate space so the SVG path is device
     independent. */
  function createPad(canvas, onInk) {
    var W = 500, H = 160;
    var ctx2d = canvas.getContext('2d');
    var strokes = [], current = null;

    function resize() {
      var ratio = window.devicePixelRatio || 1;
      var rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      canvas.width = Math.round(rect.width * ratio);
      canvas.height = Math.round(rect.width * H / W * ratio);
      canvas.style.height = (rect.width * H / W) + 'px';
      redraw();
    }

    function toLocal(e) {
      var r = canvas.getBoundingClientRect();
      return { x: u.clamp((e.clientX - r.left) / r.width * W, 0, W), y: u.clamp((e.clientY - r.top) / r.height * H, 0, H) };
    }

    function redraw() {
      var sx = canvas.width / W, sy = canvas.height / H;
      ctx2d.setTransform(1, 0, 0, 1, 0, 0);
      ctx2d.clearRect(0, 0, canvas.width, canvas.height);
      ctx2d.setTransform(sx, 0, 0, sy, 0, 0);
      ctx2d.lineWidth = 2.5;
      ctx2d.lineCap = 'round';
      ctx2d.lineJoin = 'round';
      ctx2d.strokeStyle = getComputedStyle(canvas).color || '#111827';
      strokes.forEach(function (s) {
        if (!s.length) return;
        ctx2d.beginPath();
        ctx2d.moveTo(s[0].x, s[0].y);
        if (s.length === 1) ctx2d.lineTo(s[0].x + 0.1, s[0].y + 0.1);
        for (var i = 1; i < s.length; i++) {
          var mx = (s[i - 1].x + s[i].x) / 2, my = (s[i - 1].y + s[i].y) / 2;
          ctx2d.quadraticCurveTo(s[i - 1].x, s[i - 1].y, mx, my);
        }
        ctx2d.stroke();
      });
    }

    function down(e) {
      e.preventDefault();
      if (canvas.setPointerCapture && e.pointerId !== undefined) canvas.setPointerCapture(e.pointerId);
      current = [toLocal(e)];
      strokes.push(current);
      onInk(true);
      redraw();
    }
    function move(e) {
      if (!current) return;
      e.preventDefault();
      var p = toLocal(e), last = current[current.length - 1];
      if (Math.abs(p.x - last.x) + Math.abs(p.y - last.y) < 1.5) return;
      current.push(p);
      redraw();
    }
    function up() { current = null; }

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', up);
    window.addEventListener('resize', resize);

    return {
      resize: resize,
      clear: function () { strokes = []; current = null; onInk(false); redraw(); },
      isEmpty: function () { return !strokes.some(function (s) { return s.length > 1; }); },
      toPath: function () {
        return strokes.filter(function (s) { return s.length; }).map(function (s) {
          return 'M' + s.map(function (p) { return p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' L');
        }).join(' ');
      },
      destroy: function () { window.removeEventListener('resize', resize); }
    };
  }

  /* ------------------------------------------------------- printable copy */
  function printSigned(sig) {
    var w = store.get('waivers', sig.waiverId), m = store.get('members', sig.memberId);
    var s = store.getSettings();
    ui.modal({
      title: 'Signed waiver', size: 'lg',
      body: '<div class="wv-print">' +
        '<header><div><h2>' + u.esc(s.gymName) + '</h2><small>' + u.esc(s.tagline || '') + '</small></div>' +
        '<div class="text-right"><b>' + u.esc(w ? w.title : 'Waiver') + '</b><small>Version ' + (w ? w.version : '?') + '</small></div></header>' +
        '<div class="wv-text">' + u.esc(fillText(w ? w.body : '', m, sig.signedAt)).replace(/\n/g, '<br>') + '</div>' +
        '<footer><div class="wv-print-sig">' + signatureSVG(sig.signatureData, 260, 84) + '<div class="wv-line"></div>' +
        '<span>' + u.esc(m ? u.fullName(m) : 'Unknown member') + '</span></div>' +
        '<div class="wv-print-meta">' + ui.keyValue([
          ['Signed', u.fmtDateTime(sig.signedAt)],
          ['Member ID', m ? m.barcode || m.id : sig.memberId],
          ['Record', sig.id]
        ]) + '</div></footer></div>',
      actions: [
        { label: 'Close', kind: 'ghost' },
        { label: 'Print', kind: 'primary', icon: 'printer', onClick: function () { window.print(); } }
      ]
    });
  }

  /* -------------------------------------------------------------- register */
  GM.router.register('/waivers', render);
  GM.nav.add({
    path: '/waivers', label: 'Waivers', icon: 'clipboard', section: 'People', order: 40,
    badge: function () {
      try {
        if (!store.count('waivers')) return '';
        var n = u.sumBy(currentWaivers().filter(function (w) { return w.requireSignature; }), function (w) { return missingFor(w).length; });
        return n ? String(n) : '';
      } catch (e) { return ''; }
    }
  });

  GM.waivers = { openSignPad: openSignPad, pickWaiverAndSign: pickWaiverAndSign, missingFor: missingFor, current: currentWaivers };
})(window.GM);
