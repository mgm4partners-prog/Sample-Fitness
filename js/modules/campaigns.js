/* ==========================================================================
   GymFlow - modules/campaigns.js
   Member messaging: templates, audience builder, campaigns and a local outbox.
   NOTE: nothing is ever delivered. "Sending" records the campaign in a local
   outbox and produces simulated, deterministic engagement statistics.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, store = GM.store, icon = GM.icons.get;

  var PLACEHOLDERS = [
    { key: 'firstName', label: 'First name' },
    { key: 'lastName', label: 'Last name' },
    { key: 'planName', label: 'Plan' },
    { key: 'membershipEnd', label: 'Membership end' },
    { key: 'trainerName', label: 'Trainer' },
    { key: 'gymName', label: 'Gym name' }
  ];
  var CATEGORIES = ['Onboarding', 'Retention', 'Renewal', 'Promotion', 'Announcement', 'Win-back'];
  var SMS_LIMIT = 160;

  /* --------------------------------------------------------------- seed */
  function ensureSeed() {
    if (store.count('templates')) return;
    store.insertMany('templates', [
      { name: 'Welcome aboard', channel: 'email', category: 'Onboarding', subject: 'Welcome to {{gymName}}, {{firstName}}!',
        body: 'Hi {{firstName}},\n\nWelcome to {{gymName}}! Your {{planName}} membership is active.\n\nBook your free intro session at the front desk, and check the class schedule to find something you love.\n\nSee you on the floor,\nThe {{gymName}} team' },
      { name: 'Renewal reminder', channel: 'email', category: 'Renewal', subject: 'Your membership ends on {{membershipEnd}}',
        body: 'Hi {{firstName}},\n\nYour {{planName}} membership ends on {{membershipEnd}}. Renew before then to keep your rate and class bookings.\n\nReply to this message or stop by reception to renew.\n\nThanks,\n{{gymName}}' },
      { name: 'We miss you', channel: 'email', category: 'Win-back', subject: 'We miss you at {{gymName}}',
        body: 'Hi {{firstName}},\n\nWe noticed you have not been in for a while. Everything OK?\n\nCome back this week and your next class is on us. Your trainer {{trainerName}} would love to help you get back on track.\n\n{{gymName}}' },
      { name: 'Class reminder SMS', channel: 'sms', category: 'Retention', subject: '',
        body: '{{gymName}}: Hi {{firstName}}, a reminder that your class is coming up. Reply STOP to opt out.' },
      { name: 'Expiry SMS', channel: 'sms', category: 'Renewal', subject: '',
        body: '{{gymName}}: Hi {{firstName}}, your {{planName}} ends {{membershipEnd}}. Renew at the desk to keep training!' },
      { name: 'New class launch', channel: 'email', category: 'Announcement', subject: 'New on the timetable at {{gymName}}',
        body: 'Hi {{firstName}},\n\nWe have added new classes to the weekly schedule. Check the timetable and grab a spot before they fill up.\n\nSee you soon,\n{{gymName}}' }
    ]);
  }

  /* ------------------------------------------------------------ helpers */
  function lastVisitMap() {
    var map = {};
    store.all('checkins').forEach(function (c) {
      if (!map[c.memberId] || c.timestamp > map[c.memberId]) map[c.memberId] = c.timestamp;
    });
    return map;
  }

  function matchAudience(a, visits) {
    a = a || {};
    visits = visits || lastVisitMap();
    var today = u.todayISO();
    return store.list('members', function (m) {
      var state = store.membershipState(m);
      if (a.status && state !== a.status) return false;
      if (a.planId && m.planId !== a.planId) return false;
      if (a.tag && (m.tags || []).indexOf(a.tag) === -1) return false;
      if (a.inactiveDays) {
        var lv = visits[m.id];
        if (lv && u.diffDays(today, lv) < Number(a.inactiveDays)) return false;
      }
      if (a.expiringDays) {
        if (!m.membershipEnd) return false;
        var d = u.diffDays(m.membershipEnd, today);
        if (d < 0 || d > Number(a.expiringDays)) return false;
      }
      if (a.channel === 'email' && !m.email) return false;
      if (a.channel === 'sms' && !m.phone) return false;
      return true;
    });
  }

  function audienceSummary(a) {
    a = a || {};
    var parts = [];
    if (a.status) parts.push(u.titleCase(a.status));
    if (a.planId) parts.push(store.planName(a.planId));
    if (a.tag) parts.push('#' + a.tag);
    if (a.inactiveDays) parts.push('No visit ' + a.inactiveDays + 'd+');
    if (a.expiringDays) parts.push('Expiring ≤ ' + a.expiringDays + 'd');
    return parts.length ? parts.join(' · ') : 'All members';
  }

  function mergeFields(member) {
    var s = store.getSettings();
    var plan = member ? store.get('plans', member.planId) : null;
    return {
      firstName: member ? member.firstName : 'Alex',
      lastName: member ? member.lastName : 'Sample',
      planName: plan ? plan.name : 'Premium Monthly',
      membershipEnd: member && member.membershipEnd ? u.fmtDate(member.membershipEnd) : u.fmtDate(u.addDays(new Date(), 30)),
      trainerName: member && member.trainerId ? store.trainerName(member.trainerId) : 'our coaching team',
      gymName: s.gymName
    };
  }

  function merge(text, member) {
    var f = mergeFields(member);
    return String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, function (all, k) {
      return f[k] !== undefined ? f[k] : all;
    });
  }

  function unknownPlaceholders(text) {
    var known = PLACEHOLDERS.map(function (p) { return p.key; });
    var out = [];
    String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, function (all, k) {
      if (known.indexOf(k) === -1 && out.indexOf(k) === -1) out.push(k);
      return all;
    });
    return out;
  }

  function hashString(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h || 1;
  }

  // Deterministic simulated engagement so numbers stay stable across reloads.
  function simulateStats(campaign, channel) {
    var n = (campaign.recipients || []).length;
    var rng = u.createRng(hashString(campaign.id + ':' + n));
    var delivered = n - Math.floor(n * (0.01 + rng.next() * 0.03));
    var openRate = channel === 'sms' ? 0.85 + rng.next() * 0.1 : 0.32 + rng.next() * 0.25;
    var opened = Math.round(delivered * openRate);
    var clicked = Math.round(opened * (0.08 + rng.next() * 0.2));
    return { delivered: delivered, opened: opened, clicked: clicked };
  }

  function sendCampaign(c) {
    var tpl = store.get('templates', c.templateId);
    var channel = tpl ? tpl.channel : 'email';
    var recipients = matchAudience(Object.assign({}, c.audience, { channel: channel })).map(function (m) { return m.id; });
    var patch = { status: 'sent', sentAt: u.nowISO(), recipients: recipients, channel: channel };
    var updated = store.update('campaigns', c.id, patch);
    store.update('campaigns', c.id, { stats: simulateStats(updated, channel) }, { silent: true });
    store.notify('Campaign sent (simulated)', '“' + c.name + '” queued to ' + recipients.length + ' recipients in the local outbox.', 'success', '/campaigns?tab=outbox');
    return recipients.length;
  }

  function processScheduled() {
    var today = u.todayISO();
    var sent = 0;
    store.list('campaigns', function (c) { return c.status === 'scheduled' && c.scheduledFor && c.scheduledFor <= today; })
      .forEach(function (c) { sendCampaign(c); sent++; });
    return sent;
  }

  function rate(part, whole) { return whole ? (part / whole * 100) : 0; }

  /* --------------------------------------------------------------- page */
  function render(ctx) {
    ensureSeed();
    var autoSent = processScheduled();
    var el = ctx.el;
    var campaigns = store.all('campaigns');
    var sent = campaigns.filter(function (c) { return c.status === 'sent'; });
    var totalRecipients = u.sumBy(sent, function (c) { return (c.recipients || []).length; });
    var delivered = u.sumBy(sent, function (c) { return c.stats ? c.stats.delivered : 0; });
    var opened = u.sumBy(sent, function (c) { return c.stats ? c.stats.opened : 0; });
    var clicked = u.sumBy(sent, function (c) { return c.stats ? c.stats.clicked : 0; });

    el.innerHTML = ui.pageHeader({
      title: 'Campaigns',
      subtitle: 'Message members by email or SMS using templates and audience rules.',
      actions: ui.button('New template', { icon: 'file', action: 'new-template' }) +
        ui.button('New campaign', { kind: 'primary', icon: 'send', action: 'new-campaign' })
    }) +
      '<div class="eg-sim-note">' + icon('info', 16) + '<span><b>Simulation mode.</b> No email or SMS is actually delivered. ' +
      'Sent campaigns go to a local outbox and engagement numbers are simulated.</span></div>' +
      '<div class="grid-4 eg-stats">' +
      ui.statCard({ label: 'Campaigns sent', value: u.fmtNumber(sent.length), icon: 'send', color: '#4f46e5', sub: campaigns.length - sent.length + ' draft / scheduled' }) +
      ui.statCard({ label: 'Messages', value: u.fmtNumber(totalRecipients), icon: 'mail', color: '#0891b2', sub: u.fmtNumber(delivered) + ' delivered' }) +
      ui.statCard({ label: 'Open rate', value: u.fmtPercent(rate(opened, delivered)), icon: 'eye', color: '#059669' }) +
      ui.statCard({ label: 'Click rate', value: u.fmtPercent(rate(clicked, delivered)), icon: 'zap', color: '#d97706' }) +
      '</div><div class="eg-tabs"></div>';

    if (autoSent) ui.toast(autoSent + ' scheduled campaign(s) were sent to the outbox.', 'info');

    el.querySelector('.page-actions').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.getAttribute('data-action') === 'new-campaign') openWizard(null, refresh);
      if (b.getAttribute('data-action') === 'new-template') openTemplateEditor(null, refresh);
    });

    var tabsEl = el.querySelector('.eg-tabs');
    var tabsApi = ui.tabs(tabsEl, [
      { id: 'campaigns', label: 'Campaigns', count: campaigns.length, render: renderCampaignsTab },
      { id: 'templates', label: 'Templates', count: store.count('templates'), render: renderTemplatesTab },
      { id: 'outbox', label: 'Outbox', count: totalRecipients, render: renderOutboxTab }
    ], ctx.query.tab || 'campaigns', function (id) { GM.router.setQuery({ tab: id }); });

    function refresh() { GM.router.setQuery({ tab: tabsApi.active() }); GM.router.refresh(); }

    /* ----------------------------------------------------- campaigns tab */
    function renderCampaignsTab(panel) {
      var rows = u.sortBy(store.all('campaigns'), function (c) { return c.sentAt || c.scheduledFor || c.createdAt; }, 'desc');
      if (!rows.length) {
        panel.innerHTML = ui.emptyState({ icon: 'send', title: 'No campaigns yet', message: 'Create a campaign to message a group of members.',
          action: ui.button('New campaign', { kind: 'primary', icon: 'plus', action: 'new' }) });
        panel.addEventListener('click', function (e) { if (e.target.closest('[data-action="new"]')) openWizard(null, refresh); });
        return;
      }
      var host = u.createEl('div');
      panel.appendChild(host);
      var tableApi = ui.table({
        el: host, rows: rows, pageSize: 12, searchKeys: ['name', 'status'],
        toolbar: ui.filterSelect('status', 'All statuses', ['draft', 'scheduled', 'sent'].map(function (s) { return { value: s, label: u.titleCase(s) }; }), ''),
        columns: [
          { key: 'name', label: 'Campaign', render: function (c) {
            var t = store.get('templates', c.templateId);
            return '<div class="eg-camp-name"><b>' + u.esc(c.name) + '</b><small>' + u.esc(t ? t.name : 'Missing template') + '</small></div>';
          } },
          { key: 'channel', label: 'Channel', render: function (c) {
            var t = store.get('templates', c.templateId);
            var ch = c.channel || (t && t.channel) || 'email';
            return '<span class="eg-channel eg-ch-' + ch + '">' + icon(ch === 'sms' ? 'phone' : 'mail', 14) + ch.toUpperCase() + '</span>';
          } },
          { key: 'audience', label: 'Audience', sortable: false, render: function (c) { return '<span class="muted">' + u.esc(audienceSummary(c.audience)) + '</span>'; } },
          { key: 'recipients', label: 'Recipients', align: 'right', sortValue: function (c) { return c.status === 'sent' ? (c.recipients || []).length : matchAudience(c.audience).length; },
            render: function (c) { return c.status === 'sent' ? u.fmtNumber((c.recipients || []).length) : '<span class="muted">~' + matchAudience(c.audience).length + '</span>'; } },
          { key: 'openRate', label: 'Opened', align: 'right', sortValue: function (c) { return c.stats ? rate(c.stats.opened, c.stats.delivered) : -1; },
            render: function (c) { return c.stats ? u.fmtPercent(rate(c.stats.opened, c.stats.delivered)) : '—'; } },
          { key: 'status', label: 'Status', render: function (c) { return ui.statusBadge(c.status); } },
          { key: 'date', label: 'Date', sortValue: function (c) { return c.sentAt || c.scheduledFor || ''; }, render: function (c) {
            if (c.sentAt) return u.fmtDateTime(c.sentAt);
            if (c.scheduledFor) return 'Scheduled ' + u.fmtDate(c.scheduledFor);
            return '<span class="muted">—</span>';
          } },
          { key: 'actions', label: '', sortable: false, align: 'right', render: function (c) {
            return ui.iconButton('more', { action: 'menu', id: c.id, title: 'Actions' });
          } }
        ],
        onRowClick: function (c) { openCampaignDetail(c, refresh); }
      });
      var filter = host.querySelector('[data-filter="status"]');
      filter.addEventListener('change', function () {
        var v = filter.value;
        tableApi.update(v ? rows.filter(function (r) { return r.status === v; }) : rows);
      });
      panel.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action="menu"]');
        if (!b) return;
        var c = store.get('campaigns', b.getAttribute('data-id'));
        if (!c) return;
        var items = [{ label: 'View details', icon: 'eye', onClick: function () { openCampaignDetail(c, refresh); } }];
        if (c.status !== 'sent') {
          items.push({ label: 'Edit', icon: 'edit', onClick: function () { openWizard(c, refresh); } });
          items.push({ label: 'Send now', icon: 'send', onClick: function () { confirmSend(c, refresh); } });
        }
        if (c.status === 'scheduled') items.push({ label: 'Unschedule', icon: 'pause', onClick: function () {
          store.update('campaigns', c.id, { status: 'draft', scheduledFor: '' }); refresh();
        } });
        items.push({ label: 'Duplicate', icon: 'copy', onClick: function () {
          store.insert('campaigns', { name: c.name + ' (copy)', templateId: c.templateId, audience: u.deepClone(c.audience || {}), status: 'draft', scheduledFor: '', recipients: [], stats: null });
          ui.toast('Campaign duplicated', 'success'); refresh();
        } });
        items.push({ divider: true });
        items.push({ label: 'Delete', icon: 'trash', danger: true, onClick: function () {
          ui.confirm('Delete campaign “' + c.name + '”? Its outbox entries will also be removed.', { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (ok) { store.remove('campaigns', c.id); ui.toast('Campaign deleted', 'success'); refresh(); }
          });
        } });
        ui.dropdown(b, items);
      });
    }

    /* ----------------------------------------------------- templates tab */
    function renderTemplatesTab(panel) {
      var templates = u.sortBy(store.all('templates'), 'name');
      var usage = u.countBy(store.all('campaigns'), 'templateId');
      panel.innerHTML = '<div class="eg-tpl-toolbar"><div class="search-box">' + icon('search', 16) +
        '<input type="search" class="input" placeholder="Search templates…"></div>' +
        ui.segmented('channel', [{ value: '', label: 'All' }, { value: 'email', label: 'Email', icon: 'mail' }, { value: 'sms', label: 'SMS', icon: 'phone' }], '') +
        '</div><div class="eg-tpl-grid"></div>';
      var grid = panel.querySelector('.eg-tpl-grid');
      var term = '', channel = '';
      function draw() {
        var list = templates.filter(function (t) {
          return (!channel || t.channel === channel) && u.matchesSearch(t, term, ['name', 'subject', 'body', 'category']);
        });
        grid.innerHTML = list.length ? list.map(function (t) {
          return '<article class="eg-tpl-card" data-id="' + t.id + '">' +
            '<header><span class="eg-channel eg-ch-' + t.channel + '">' + icon(t.channel === 'sms' ? 'phone' : 'mail', 14) + t.channel.toUpperCase() + '</span>' +
            ui.badge(t.category || 'General', 'neutral') + '</header>' +
            '<h4>' + u.esc(t.name) + '</h4>' +
            (t.subject ? '<p class="eg-tpl-subject">' + u.esc(merge(t.subject)) + '</p>' : '') +
            '<p class="eg-tpl-body">' + u.esc(u.truncate(merge(t.body), 140)) + '</p>' +
            '<footer><small class="muted">Used in ' + u.pluralize(usage[t.id] || 0, 'campaign') + '</small><div>' +
            ui.iconButton('edit', { action: 'edit', id: t.id, title: 'Edit' }) +
            ui.iconButton('copy', { action: 'dup', id: t.id, title: 'Duplicate' }) +
            ui.iconButton('trash', { action: 'del', id: t.id, title: 'Delete', danger: true }) +
            '</div></footer></article>';
        }).join('') : ui.emptyState({ icon: 'file', title: 'No templates match', message: 'Try another search or create a template.' });
      }
      panel.querySelector('input[type=search]').addEventListener('input', u.debounce(function (e) { term = e.target.value.trim(); draw(); }, 120));
      ui.bindSegmented(panel, 'channel', function (v) { channel = v; draw(); });
      grid.addEventListener('click', function (e) {
        var b = e.target.closest('[data-action]');
        var card = e.target.closest('.eg-tpl-card');
        if (!card) return;
        var t = store.get('templates', card.getAttribute('data-id'));
        if (!b) { openTemplateEditor(t, refresh); return; }
        var a = b.getAttribute('data-action');
        if (a === 'edit') openTemplateEditor(t, refresh);
        if (a === 'dup') {
          var copy = u.deepClone(t); delete copy.id; delete copy.createdAt; copy.name += ' (copy)';
          store.insert('templates', copy); ui.toast('Template duplicated', 'success'); refresh();
        }
        if (a === 'del') {
          if (usage[t.id]) { ui.toast('This template is used by ' + u.pluralize(usage[t.id], 'campaign') + ' and cannot be deleted.', 'warning'); return; }
          ui.confirm('Delete template “' + t.name + '”?', { danger: true, okLabel: 'Delete' }).then(function (ok) {
            if (ok) { store.remove('templates', t.id); refresh(); }
          });
        }
      });
      draw();
    }

    /* -------------------------------------------------------- outbox tab */
    function renderOutboxTab(panel) {
      var rows = [];
      store.list('campaigns', function (c) { return c.status === 'sent'; }).forEach(function (c) {
        var tpl = store.get('templates', c.templateId);
        var rng = u.createRng(hashString(c.id));
        var stats = c.stats || { delivered: 0, opened: 0, clicked: 0 };
        var n = (c.recipients || []).length || 1;
        (c.recipients || []).forEach(function (mid) {
          var m = store.get('members', mid);
          var r = rng.next();
          var state = r < 1 - stats.delivered / n ? 'bounced' : r < 1 - stats.delivered / n + stats.clicked / n ? 'clicked' : r < 1 - stats.delivered / n + stats.opened / n ? 'opened' : 'delivered';
          rows.push({
            id: c.id + '__' + mid, campaignId: c.id, memberId: mid, campaign: c.name,
            member: m ? u.fullName(m) : 'Deleted member', to: m ? (c.channel === 'sms' ? m.phone : m.email) : '',
            channel: c.channel || (tpl && tpl.channel) || 'email', sentAt: c.sentAt, state: state
          });
        });
      });
      panel.innerHTML = '<p class="eg-sim-inline muted">' + icon('info', 14) + ' Outbox is a local record only — nothing left this browser.</p><div class="eg-outbox"></div>';
      if (!rows.length) {
        panel.querySelector('.eg-outbox').innerHTML = ui.emptyState({ icon: 'inbox', title: 'Outbox is empty', message: 'Sent campaigns will appear here, one row per recipient.' });
        return;
      }
      var STATE_KIND = { delivered: 'info', opened: 'success', clicked: 'purple', bounced: 'danger' };
      ui.table({
        el: panel.querySelector('.eg-outbox'), rows: rows, pageSize: 20,
        searchKeys: ['member', 'campaign', 'to', 'state'], searchPlaceholder: 'Search recipient or campaign…',
        initialSort: { key: 'sentAt', dir: 'desc' },
        toolbar: ui.button('Export CSV', { icon: 'download', action: 'export', size: 'sm' }),
        columns: [
          { key: 'member', label: 'Recipient', render: function (r) {
            return '<a href="#/members/' + u.esc(r.memberId) + '">' + u.esc(r.member) + '</a><div class="muted small">' + u.esc(r.to || '') + '</div>';
          } },
          { key: 'campaign', label: 'Campaign' },
          { key: 'channel', label: 'Channel', render: function (r) { return r.channel.toUpperCase(); } },
          { key: 'state', label: 'Result', render: function (r) { return ui.badge(u.titleCase(r.state), STATE_KIND[r.state]); } },
          { key: 'sentAt', label: 'Sent', render: function (r) { return u.fmtDateTime(r.sentAt); } }
        ],
        onRowClick: function (r) { viewMessage(r); }
      });
      panel.addEventListener('click', function (e) {
        if (!e.target.closest('[data-action="export"]')) return;
        u.download('outbox-' + u.todayISO() + '.csv', u.toCSV(rows, [
          { key: 'member', label: 'Recipient' }, { key: 'to', label: 'Address' }, { key: 'campaign', label: 'Campaign' },
          { key: 'channel', label: 'Channel' }, { key: 'state', label: 'Result' }, { key: 'sentAt', label: 'Sent at' }
        ]), 'text/csv');
      });
    }
  }

  /* ---------------------------------------------------- message preview */
  function previewHTML(tpl, member) {
    if (!tpl) return '<p class="muted">Choose a template to preview.</p>';
    var body = merge(tpl.body, member);
    if (tpl.channel === 'sms') {
      return '<div class="eg-phone"><div class="eg-bubble">' + u.esc(body).replace(/\n/g, '<br>') + '</div>' +
        '<small class="muted">' + body.length + ' characters · ' + Math.max(1, Math.ceil(body.length / SMS_LIMIT)) + ' SMS segment(s)</small></div>';
    }
    return '<div class="eg-email"><div class="eg-email-head"><div><small>To</small> ' + u.esc(member ? member.email : 'member@example.com') + '</div>' +
      '<div><small>Subject</small> <b>' + u.esc(merge(tpl.subject, member)) + '</b></div></div>' +
      '<div class="eg-email-body">' + u.esc(body).replace(/\n/g, '<br>') + '</div></div>';
  }

  function viewMessage(row) {
    var c = store.get('campaigns', row.campaignId);
    var tpl = c ? store.get('templates', c.templateId) : null;
    var m = store.get('members', row.memberId);
    ui.modal({
      title: 'Message to ' + row.member, size: 'md',
      body: '<p class="muted">' + u.esc(row.campaign) + ' · ' + u.fmtDateTime(row.sentAt) + ' · simulated</p>' + previewHTML(tpl, m),
      actions: [{ label: 'Close', kind: 'primary' }]
    });
  }

  /* ---------------------------------------------------- campaign detail */
  function openCampaignDetail(c, onChange) {
    var tpl = store.get('templates', c.templateId);
    var s = c.stats;
    var recipients = c.status === 'sent' ? (c.recipients || []).map(function (id) { return store.get('members', id); }).filter(Boolean)
      : matchAudience(Object.assign({}, c.audience, { channel: tpl ? tpl.channel : 'email' }));
    var funnel = s ? [
      ['Sent', (c.recipients || []).length], ['Delivered', s.delivered], ['Opened', s.opened], ['Clicked', s.clicked]
    ] : null;
    var max = funnel ? funnel[0][1] || 1 : 1;
    var body = '<div class="eg-detail">' +
      ui.keyValue([
        ['Status', ui.statusBadge(c.status), true],
        ['Template', tpl ? tpl.name : '—'],
        ['Channel', (c.channel || (tpl && tpl.channel) || 'email').toUpperCase()],
        ['Audience', audienceSummary(c.audience)],
        c.sentAt ? ['Sent', u.fmtDateTime(c.sentAt)] : null,
        c.scheduledFor && c.status === 'scheduled' ? ['Scheduled for', u.fmtDate(c.scheduledFor, 'long')] : null
      ]) +
      (funnel ? '<h4>Engagement <small class="muted">(simulated)</small></h4><div class="eg-funnel">' + funnel.map(function (f) {
        return '<div class="eg-funnel-row"><span>' + f[0] + '</span><div class="eg-funnel-bar"><i style="width:' + (f[1] / max * 100) + '%"></i></div><b>' +
          u.fmtNumber(f[1]) + '</b><small>' + u.fmtPercent(rate(f[1], max), 0) + '</small></div>';
      }).join('') + '</div>' : '') +
      '<h4>' + (c.status === 'sent' ? 'Recipients' : 'Would reach') + ' (' + recipients.length + ')</h4>' +
      '<div class="eg-recipient-list">' + recipients.slice(0, 60).map(function (m) {
        return '<a href="#/members/' + m.id + '" class="eg-recipient">' + ui.avatar(m, 26) + '<span>' + u.esc(u.fullName(m)) + '</span></a>';
      }).join('') + (recipients.length > 60 ? '<span class="muted">+' + (recipients.length - 60) + ' more</span>' : '') + '</div>' +
      '<h4>Message</h4>' + previewHTML(tpl, recipients[0]) + '</div>';
    var actions = [{ label: 'Close', kind: 'ghost' }];
    if (c.status !== 'sent') {
      actions.push({ label: 'Edit', kind: 'secondary', icon: 'edit', onClick: function (close) { close(); openWizard(c, onChange); } });
      actions.push({ label: 'Send now', kind: 'primary', icon: 'send', onClick: function (close) { close(); confirmSend(c, onChange); } });
    }
    var m = ui.modal({ title: c.name, size: 'lg', body: body, actions: actions });
    m.el.addEventListener('click', function (e) { if (e.target.closest('.eg-recipient')) m.close(); });
  }

  function confirmSend(c, onChange) {
    var tpl = store.get('templates', c.templateId);
    if (!tpl) { ui.toast('This campaign has no template. Edit it first.', 'warning'); return; }
    var n = matchAudience(Object.assign({}, c.audience, { channel: tpl.channel })).length;
    if (!n) { ui.toast('No members match this audience.', 'warning'); return; }
    ui.confirm('Send “' + c.name + '” to ' + u.pluralize(n, 'member') + '? This is a simulation — messages go to the local outbox only.',
      { okLabel: 'Send', title: 'Send campaign' }).then(function (ok) {
      if (!ok) return;
      var count = sendCampaign(store.get('campaigns', c.id));
      ui.toast('Sent to ' + count + ' recipients (simulated)', 'success');
      if (onChange) onChange();
    });
  }

  /* ----------------------------------------------------- campaign wizard */
  var STEPS = ['Details', 'Audience', 'Preview', 'Send'];

  function openWizard(existing, onDone) {
    ensureSeed();
    var draft = existing ? u.deepClone(existing) : {
      name: '', templateId: '', audience: { status: 'active' }, status: 'draft', scheduledFor: '', recipients: [], stats: null
    };
    draft.audience = draft.audience || {};
    var step = 0;
    var sampleId = '';
    var visits = lastVisitMap();
    var body = u.createEl('div', { class: 'eg-wizard' });
    var m = ui.modal({ title: existing ? 'Edit campaign' : 'New campaign', size: 'lg', body: body });

    function tpl() { return store.get('templates', draft.templateId); }
    function recipients() { return matchAudience(Object.assign({}, draft.audience, { channel: tpl() ? tpl().channel : 'email' }), visits); }

    function stepper() {
      return '<ol class="eg-steps">' + STEPS.map(function (s, i) {
        return '<li class="' + (i < step ? 'done' : i === step ? 'current' : '') + '"><span>' + (i < step ? icon('check', 12) : i + 1) + '</span>' + s + '</li>';
      }).join('') + '</ol>';
    }

    function readStep() {
      var get = function (n) { var x = body.querySelector('[name="' + n + '"]'); return x ? x.value.trim() : undefined; };
      if (step === 0) { draft.name = get('name'); draft.templateId = get('templateId'); }
      if (step === 1) {
        draft.audience = {
          status: get('status') || '', planId: get('planId') || '', tag: get('tag') || '',
          inactiveDays: get('inactiveDays') ? Number(get('inactiveDays')) : '',
          expiringDays: get('expiringDays') ? Number(get('expiringDays')) : ''
        };
      }
      if (step === 3) {
        var mode = body.querySelector('[name="mode"]:checked');
        draft.mode = mode ? mode.value : 'now';
        draft.scheduledFor = get('scheduledFor') || '';
      }
    }

    function validate() {
      if (step === 0) {
        if (!draft.name) return 'Give the campaign a name.';
        if (!draft.templateId) return 'Choose a template.';
      }
      if (step === 1 && !recipients().length) return 'No members match this audience. Loosen the filters.';
      if (step === 3 && draft.mode === 'schedule') {
        if (!draft.scheduledFor) return 'Pick a date to schedule.';
        if (draft.scheduledFor < u.todayISO()) return 'The scheduled date is in the past.';
      }
      return null;
    }

    function stepBody() {
      if (step === 0) {
        var templates = u.sortBy(store.all('templates'), 'name');
        return ui.formFields([
          { name: 'name', label: 'Campaign name', required: true, placeholder: 'e.g. Spring renewal push' }
        ], draft) +
          '<div class="field-label eg-mt">Template</div><div class="eg-tpl-pick">' + templates.map(function (t) {
            return '<label class="eg-tpl-option' + (t.id === draft.templateId ? ' selected' : '') + '">' +
              '<input type="radio" name="templateId" value="' + t.id + '"' + (t.id === draft.templateId ? ' checked' : '') + '>' +
              '<span class="eg-channel eg-ch-' + t.channel + '">' + t.channel.toUpperCase() + '</span><b>' + u.esc(t.name) + '</b>' +
              '<small>' + u.esc(t.category || '') + '</small></label>';
          }).join('') + '</div>';
      }
      if (step === 1) {
        var tags = u.uniq([].concat.apply([], store.all('members').map(function (x) { return x.tags || []; }))).sort();
        return '<div class="eg-aud">' + '<div class="eg-aud-form">' + ui.formFields([
          { name: 'status', label: 'Membership status', type: 'select', col: 'half', placeholder: 'Any status',
            options: ['active', 'expired', 'frozen', 'cancelled'].map(function (x) { return { value: x, label: u.titleCase(x) }; }) },
          { name: 'planId', label: 'Plan', type: 'select', col: 'half', placeholder: 'Any plan',
            options: store.all('plans').map(function (p) { return { value: p.id, label: p.name }; }) },
          { name: 'tag', label: 'Tag', type: 'select', col: 'half', placeholder: 'Any tag', options: tags },
          { name: 'inactiveDays', label: 'No visit for at least (days)', type: 'number', col: 'half', min: 0, placeholder: 'e.g. 21' },
          { name: 'expiringDays', label: 'Membership ends within (days)', type: 'number', col: 'half', min: 0, placeholder: 'e.g. 14' }
        ], draft.audience) +
          '<div class="eg-presets"><span class="muted small">Presets:</span>' +
          '<button type="button" class="chip" data-preset="lapsing">Lapsing (no visit 21d)</button>' +
          '<button type="button" class="chip" data-preset="expiring">Expiring in 14d</button>' +
          '<button type="button" class="chip" data-preset="winback">Expired (win-back)</button>' +
          '<button type="button" class="chip" data-preset="all">All active</button></div></div>' +
          '<aside class="eg-aud-count"></aside></div>';
      }
      if (step === 2) {
        var list = recipients();
        if (!sampleId || !list.some(function (x) { return x.id === sampleId; })) sampleId = list[0] ? list[0].id : '';
        var issues = tpl() ? unknownPlaceholders(tpl().subject + ' ' + tpl().body) : [];
        return '<div class="eg-preview-head"><label class="field-label">Preview as</label><select class="input input-sm" name="sample">' +
          ui.optionsHTML(list.slice(0, 200).map(function (x) { return { value: x.id, label: u.fullName(x) }; }), sampleId) + '</select></div>' +
          (issues.length ? '<div class="eg-warn">' + icon('alert', 14) + ' Unknown placeholder(s): ' + issues.map(function (k) { return '{{' + u.esc(k) + '}}'; }).join(', ') + ' — they will be sent as-is.</div>' : '') +
          '<div class="eg-preview">' + previewHTML(tpl(), store.get('members', sampleId)) + '</div>';
      }
      var n = recipients().length;
      return '<div class="eg-send">' +
        '<p>Ready to send <b>' + u.esc(draft.name) + '</b> using <b>' + u.esc(tpl() ? tpl().name : '') + '</b> to <b>' + u.pluralize(n, 'member') + '</b> (' + u.esc(audienceSummary(draft.audience)) + ').</p>' +
        '<label class="eg-radio"><input type="radio" name="mode" value="now"' + (draft.mode !== 'schedule' && draft.mode !== 'draft' ? ' checked' : '') + '><span><b>Send now</b><small>Writes messages to the local outbox immediately.</small></span></label>' +
        '<label class="eg-radio"><input type="radio" name="mode" value="schedule"' + (draft.mode === 'schedule' || draft.status === 'scheduled' ? ' checked' : '') + '><span><b>Schedule</b><small>Sent automatically the first time the app is opened on or after this date.</small>' +
        '<input class="input input-sm" type="date" name="scheduledFor" min="' + u.todayISO() + '" value="' + u.esc(draft.scheduledFor || u.isoDate(u.addDays(new Date(), 1))) + '"></span></label>' +
        '<label class="eg-radio"><input type="radio" name="mode" value="draft"' + (draft.mode === 'draft' ? ' checked' : '') + '><span><b>Save as draft</b><small>Keep editing later.</small></span></label>' +
        '<p class="eg-sim-inline muted">' + icon('info', 14) + ' Simulation: nothing is delivered to real inboxes or phones.</p></div>';
    }

    function updateCount() {
      var box = body.querySelector('.eg-aud-count');
      if (!box) return;
      readStep();
      var list = recipients();
      var total = store.count('members');
      box.innerHTML = '<div class="eg-count-num">' + u.fmtNumber(list.length) + '</div><div class="muted">of ' + total + ' members match</div>' +
        ui.progress(list.length, total, 'primary') +
        '<div class="eg-count-sample">' + list.slice(0, 6).map(function (x) {
          return '<div class="eg-count-row">' + ui.avatar(x, 22) + '<span>' + u.esc(u.fullName(x)) + '</span></div>';
        }).join('') + (list.length > 6 ? '<small class="muted">and ' + (list.length - 6) + ' more…</small>' : '') + '</div>';
    }

    function draw() {
      body.innerHTML = stepper() + '<div class="eg-step-body">' + stepBody() + '</div>' +
        '<div class="eg-wizard-foot"><span class="eg-err"></span>' +
        (step > 0 ? ui.button('Back', { kind: 'ghost', action: 'back', icon: 'chevronLeft' }) : ui.button('Cancel', { kind: 'ghost', action: 'cancel' })) +
        (step < STEPS.length - 1 ? ui.button('Next', { kind: 'primary', action: 'next' }) : ui.button('Finish', { kind: 'primary', action: 'finish', icon: 'check' })) +
        '</div>';
      if (step === 1) updateCount();
    }

    var debouncedCount = u.debounce(updateCount, 80);
    body.addEventListener('input', function (e) {
      if (step === 1 && e.target.closest('.eg-aud-form')) debouncedCount();
    });
    body.addEventListener('change', function (e) {
      if (step === 0 && e.target.name === 'templateId') {
        u.$$('.eg-tpl-option', body).forEach(function (o) { o.classList.toggle('selected', o.querySelector('input').checked); });
      }
      if (step === 1) updateCount();
      if (step === 2 && e.target.name === 'sample') {
        sampleId = e.target.value;
        body.querySelector('.eg-preview').innerHTML = previewHTML(tpl(), store.get('members', sampleId));
      }
    });
    body.addEventListener('click', function (e) {
      var preset = e.target.closest('[data-preset]');
      if (preset) {
        var p = preset.getAttribute('data-preset');
        draft.audience = p === 'lapsing' ? { status: 'active', inactiveDays: 21 } : p === 'expiring' ? { status: 'active', expiringDays: 14 }
          : p === 'winback' ? { status: 'expired' } : { status: 'active' };
        draw();
        return;
      }
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      var err = body.querySelector('.eg-err');
      if (a === 'cancel') { m.close(); return; }
      if (a === 'back') { readStep(); step--; draw(); return; }
      readStep();
      var problem = validate();
      if (problem) { err.textContent = problem; return; }
      if (a === 'next') { step++; draw(); return; }
      if (a === 'finish') finish();
    });

    function finish() {
      var record = {
        name: draft.name, templateId: draft.templateId, audience: draft.audience,
        status: draft.mode === 'schedule' ? 'scheduled' : 'draft',
        scheduledFor: draft.mode === 'schedule' ? draft.scheduledFor : '',
        recipients: [], stats: null
      };
      var saved = existing ? store.update('campaigns', existing.id, record) : store.insert('campaigns', record);
      m.close();
      if (draft.mode === 'now') {
        var n = sendCampaign(saved);
        ui.toast('Campaign sent to ' + n + ' recipients (simulated)', 'success');
      } else if (draft.mode === 'schedule') {
        ui.toast('Scheduled for ' + u.fmtDate(draft.scheduledFor), 'success');
        if (draft.scheduledFor <= u.todayISO()) sendCampaign(saved);
      } else ui.toast('Draft saved', 'success');
      if (onDone) onDone();
    }

    draw();
  }

  /* ---------------------------------------------------- template editor */
  function openTemplateEditor(existing, onDone) {
    var t = existing ? u.deepClone(existing) : { name: '', channel: 'email', category: 'Announcement', subject: '', body: '' };
    var body = u.createEl('div', { class: 'eg-editor' });
    body.innerHTML = '<form class="form eg-editor-form" novalidate>' +
      ui.formFields([
        { name: 'name', label: 'Template name', required: true, col: 'half' },
        { name: 'category', label: 'Category', type: 'select', col: 'third', options: CATEGORIES, required: true },
        { name: 'channel', label: 'Channel', type: 'select', col: 'third', required: true, options: [{ value: 'email', label: 'Email' }, { value: 'sms', label: 'SMS' }] },
        { name: 'subject', label: 'Subject', placeholder: 'Shown in the inbox' },
        { name: 'body', label: 'Message', type: 'textarea', rows: 9, required: true }
      ], t) +
      '<div class="eg-ph"><span class="muted small">Insert:</span>' + PLACEHOLDERS.map(function (p) {
        return '<button type="button" class="chip" data-ph="' + p.key + '">' + u.esc(p.label) + '</button>';
      }).join('') + '</div><small class="eg-charcount muted"></small></form>' +
      '<aside class="eg-editor-preview"><div class="field-label">Live preview <small class="muted">(sample member)</small></div><div class="eg-live"></div></aside>';
    var form = body.querySelector('form');
    var lastFocused = null;
    var sample = store.list('members', function (x) { return store.membershipState(x) === 'active'; })[0];
    var FIELDS = [
      { name: 'name', label: 'Template name', required: true },
      { name: 'category', label: 'Category', type: 'select', required: true },
      { name: 'channel', label: 'Channel', type: 'select', required: true },
      { name: 'subject', label: 'Subject' },
      { name: 'body', label: 'Message', type: 'textarea', required: true, validate: function (v, vals) {
        if (vals.channel === 'sms' && v.length > SMS_LIMIT * 3) return 'SMS is limited to ' + SMS_LIMIT * 3 + ' characters (3 segments).';
        return null;
      } }
    ];

    function live() {
      var r = ui.readForm(form, FIELDS).values;
      var subj = form.querySelector('[name="subject"]').closest('.field');
      subj.style.display = r.channel === 'sms' ? 'none' : '';
      var len = (r.body || '').length;
      body.querySelector('.eg-charcount').textContent = r.channel === 'sms'
        ? len + ' characters · ' + Math.max(1, Math.ceil(len / SMS_LIMIT)) + ' segment(s)'
        : len + ' characters';
      body.querySelector('.eg-live').innerHTML = previewHTML(r, sample);
    }

    form.addEventListener('focusin', function (e) {
      if (e.target.name === 'subject' || e.target.name === 'body') lastFocused = e.target;
    });
    form.addEventListener('input', live);
    form.addEventListener('change', live);
    form.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ph]');
      if (!b) return;
      var target = lastFocused || form.querySelector('[name="body"]');
      var token = '{{' + b.getAttribute('data-ph') + '}}';
      var s = target.selectionStart || target.value.length, en = target.selectionEnd || target.value.length;
      target.value = target.value.slice(0, s) + token + target.value.slice(en);
      target.focus();
      target.selectionStart = target.selectionEnd = s + token.length;
      live();
    });

    ui.modal({
      title: existing ? 'Edit template' : 'New template', size: 'lg', body: body,
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save template', kind: 'primary', onClick: function (close) {
          var r = ui.readForm(form, FIELDS);
          if (r.values.channel === 'email' && !r.values.subject) r.errors.subject = 'Email templates need a subject';
          if (Object.keys(r.errors).length) { ui.showErrors(form, r.errors); return; }
          if (r.values.channel === 'sms') r.values.subject = '';
          if (existing) store.update('templates', existing.id, r.values);
          else store.insert('templates', r.values);
          ui.toast('Template saved', 'success');
          close();
          if (onDone) onDone();
        } }
      ]
    });
    live();
  }

  /* ------------------------------------------------------------ register */
  GM.router.register('/campaigns', render);
  GM.nav.add({ path: '/campaigns', label: 'Campaigns', icon: 'send', section: 'Growth', order: 60 });

  GM.campaigns = {
    matchAudience: matchAudience, merge: merge, send: sendCampaign, openWizard: openWizard,
    openTemplateEditor: openTemplateEditor, audienceSummary: audienceSummary
  };
})(window.GM);
