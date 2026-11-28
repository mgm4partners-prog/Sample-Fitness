/* ==========================================================================
   GymFlow - modules/help.js
   Searchable in-app help center: guides, per-area articles, FAQ, keyboard
   shortcuts and a map of every page with deep links.
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils, ui = GM.ui, icon = GM.icons.get;

  /* Articles use a tiny markup: paragraphs separated by blank lines, lines
     starting with "- " become bullets, "1. " numbered steps, "## " headings,
     and [label](#/route) becomes an in-app link. */
  var ARTICLES = [
    { id: 'getting-started', cat: 'Getting started', title: 'Getting started with GymFlow', route: '/dashboard', icon: 'home',
      keywords: 'intro setup first steps overview',
      body: 'GymFlow runs completely in your browser. There is no server and no installation: data is stored in this browser\'s local storage.\n\n' +
        '## First steps\n1. Open [Settings](#/settings) and enter your gym name, currency, tax rate and opening hours.\n' +
        '2. Review membership [Plans](#/plans) and adjust prices.\n3. Add your [Trainers](#/trainers) and [Staff](#/staff).\n' +
        '4. Build the weekly class timetable in [Classes](#/classes).\n5. Start checking members in from the [Check-in](#/checkin) desk.\n\n' +
        '## Demo data\nThe first launch loads fictional demo data so you can explore. When you are ready to go live, use Settings → Data → Clear all, then add your own records.\n\n' +
        '## Back up regularly\nBecause data lives in one browser, export a JSON backup from [Settings](#/settings?tab=data) at least weekly.' },
    { id: 'members', cat: 'People', title: 'Managing members', route: '/members', icon: 'users',
      keywords: 'member add edit freeze import export csv bulk profile',
      body: 'The [Members](#/members) page lists everyone with filters for status, plan and trainer.\n\n' +
        '## Adding members\n- Click New member and fill in contact details, plan and start date. The end date is calculated from the plan length.\n' +
        '- Each member gets a barcode used at the check-in desk and kiosk.\n\n' +
        '## Import and export\n- Import a CSV from the members page. You will see a preview before anything is saved and duplicates are skipped.\n- Export the current filtered list to CSV at any time.\n\n' +
        '## Freezing and cancelling\nOpen a member profile to freeze, unfreeze, renew or cancel. Frozen members cannot check in until unfrozen.\n\n' +
        '## Bulk actions\nTick several rows to activate, freeze, assign a trainer, export or delete them together.' },
    { id: 'checkin', cat: 'Front desk', title: 'Checking members in', route: '/checkin', icon: 'login',
      keywords: 'check in out kiosk barcode front desk door',
      body: 'Use [Check-in](#/checkin) at reception. Type a name, phone number or barcode and press Enter.\n\n' +
        '## What gets checked\n- Expired, frozen or cancelled memberships and unpaid balances raise a warning.\n- Staff can override a block; the reason is recorded in the activity log.\n\n' +
        '## Kiosk mode\nOpen [Kiosk mode](#/checkin/kiosk) on a tablet near the entrance. Members enter their barcode on the keypad.\n\n' +
        '## Currently in the gym\nThe live list shows who is inside and for how long. Check members out to keep visit durations accurate.' },
    { id: 'schedule', cat: 'Schedule', title: 'Classes and the timetable', route: '/schedule', icon: 'calendar',
      keywords: 'class booking waitlist roster capacity room trainer conflict timetable',
      body: 'Classes are weekly templates: a name, day, time, room, trainer and capacity. The [Schedule](#/schedule) shows them as a timetable.\n\n' +
        '## Bookings and waitlist\n- Open a class to see the roster for a date and book members.\n- When a class is full, new bookings join the waitlist and are promoted automatically if someone cancels.\n\n' +
        '## Conflicts\nGymFlow warns when two classes share a room or trainer at overlapping times.\n\n' +
        '## Personal training\nBook one-to-one sessions in [PT Sessions](#/pt). Trainer double-bookings are blocked.' },
    { id: 'billing', cat: 'Billing', title: 'Invoices and payments', route: '/invoices', icon: 'file',
      keywords: 'invoice payment refund partial overdue aging tax print',
      body: '[Invoices](#/invoices) hold line items, tax and a due date. Statuses move from draft → sent → paid, or overdue when the due date passes.\n\n' +
        '## Recording payments\n- Open an invoice and record a payment. Partial payments are allowed; the invoice becomes paid when the balance reaches zero.\n- All payments and POS sales appear in the [Payments](#/payments) ledger.\n\n' +
        '## Refunds\nRefund a payment from the ledger. The linked invoice status is recalculated.\n\n' +
        '## Aging\nThe invoices page groups outstanding balances into 0–30, 31–60, 61–90 and 90+ day buckets so you can chase the oldest first.' },
    { id: 'pos', cat: 'Billing', title: 'Point of sale and inventory', route: '/pos', icon: 'cart',
      keywords: 'pos sale cart receipt stock product inventory reorder sku',
      body: 'Sell drinks, supplements and merchandise from [Point of Sale](#/pos).\n\n' +
        '1. Tap products or scan a SKU to add them to the cart.\n2. Optionally attach a member and apply a discount.\n3. Choose a payment method and complete the sale.\n\n' +
        'Stock is reduced automatically. When a product reaches its reorder level it appears in the low-stock filter on [Inventory](#/inventory), where you can receive new stock or export a reorder list.' },
    { id: 'reports', cat: 'Insights', title: 'Reports and the dashboard', route: '/reports', icon: 'chart',
      keywords: 'report revenue retention churn attendance export csv print dashboard kpi',
      body: 'The [Dashboard](#/dashboard) shows today at a glance with trends against the previous period.\n\n' +
        '[Reports](#/reports) go deeper: revenue, membership growth and churn, attendance patterns, class fill rates, retail margins and trainer performance.\n\n' +
        '- Choose a date range preset or a custom range.\n- Every report table can be exported to CSV or printed.' },
    { id: 'growth', cat: 'Growth', title: 'Leads and campaigns', route: '/leads', icon: 'target',
      keywords: 'lead pipeline convert campaign email sms template audience outbox',
      body: 'Track prospects on the [Leads](#/leads) board. Drag cards between stages and convert a lead into a member when they join.\n\n' +
        '[Campaigns](#/campaigns) let you message groups of members using templates with placeholders like {{firstName}}.\n\n' +
        '## Important\nGymFlow does not connect to an email or SMS provider. Campaigns are recorded in a local outbox with simulated engagement figures so you can plan and review messaging.' },
    { id: 'waivers', cat: 'People', title: 'Waivers and signatures', route: '/waivers', icon: 'clipboard',
      keywords: 'waiver liability consent signature sign version',
      body: 'Create liability and consent documents in [Waivers](#/waivers). Members sign on screen with a finger, stylus or mouse.\n\n' +
        '- Editing a waiver publishes a new version. Earlier signatures stay attached to the text that was actually signed.\n' +
        '- The Missing tab lists active members who still need to sign a required waiver.\n- Open any signed record to print a copy.' },
    { id: 'backup', cat: 'Data', title: 'Backing up and restoring data', route: '/settings', icon: 'database',
      keywords: 'backup restore export import json reset clear storage privacy',
      body: 'All records are stored in this browser only. Clearing browser data or switching devices will lose them unless you have a backup.\n\n' +
        '## Export a backup\n1. Go to [Settings → Data](#/settings?tab=data).\n2. Click Export backup to download a JSON file.\n3. Keep the file somewhere safe.\n\n' +
        '## Restore\nImport the JSON file on the same page. Restoring replaces all current data, so you will be asked to confirm.\n\n' +
        '## Privacy\nNothing is sent to any server. Treat backup files as confidential because they contain member contact details.' },
    { id: 'staff', cat: 'Operations', title: 'Staff, equipment and tasks', route: '/staff', icon: 'briefcase',
      keywords: 'staff shift roster timesheet equipment maintenance service task todo',
      body: '- [Staff](#/staff): directory, weekly roster and timesheets with labour cost.\n' +
        '- [Equipment](#/equipment): asset register with service dates and a maintenance log. Items due for service raise a notification.\n' +
        '- [Tasks](#/tasks): shared to-do list with priorities and due dates. Quick add understands !high, @tomorrow and #name.' }
  ];

  var FAQ = [
    ['Is my data stored online?', 'No. Everything is saved in this browser\'s local storage. Use Settings → Data to export a backup file.'],
    ['Can several computers share the same data?', 'Not automatically. Each browser has its own copy. You can move data between computers by exporting a backup and importing it elsewhere.'],
    ['Do campaigns really send emails or texts?', 'No. Campaigns are a planning tool: messages are written to a local outbox with simulated delivery figures.'],
    ['How do I remove the demo data?', 'Go to Settings → Data and choose Clear all. You will be asked to type DELETE to confirm.'],
    ['Why is a member shown as expired?', 'A member becomes expired automatically when their membership end date has passed. Renew the membership from their profile.'],
    ['How are invoice numbers generated?', 'They use the prefix and next number set in Settings → General and increase by one each time.'],
    ['Can I print invoices, receipts and waivers?', 'Yes. Open the record and use Print. The print layout hides the app navigation.'],
    ['Which browsers are supported?', 'Current versions of Chrome, Edge, Firefox and Safari. Very old browsers may not display every style correctly.']
  ];

  var SHORTCUTS = [
    ['/', 'Focus the global search'],
    ['Alt + D', 'Dashboard'], ['Alt + M', 'Members'], ['Alt + C', 'Check-in'], ['Alt + S', 'Schedule'],
    ['Alt + I', 'Invoices'], ['Alt + P', 'Point of sale'], ['Alt + R', 'Reports'],
    ['↑ / ↓ then Enter', 'Move through and open search results'],
    ['Esc', 'Close dialogs and search results'],
    ['Tab / Shift + Tab', 'Move between fields (focus stays inside open dialogs)']
  ];

  var PAGE_DESCRIPTIONS = {
    '/dashboard': 'Today’s KPIs, charts, expiring memberships and activity.',
    '/reports': 'Revenue, membership, attendance, class, sales and trainer reports.',
    '/members': 'Member directory, filters, import and export.',
    '/trainers': 'Trainer profiles, classes taught and utilisation.',
    '/waivers': 'Liability and consent documents with signatures.',
    '/schedule': 'Weekly class timetable and conflicts.',
    '/classes': 'Class templates, rosters and waitlists.',
    '/pt': 'One-to-one personal training sessions.',
    '/calendar': 'Month view of classes, shifts, tasks and due dates.',
    '/checkin': 'Front-desk check-in and live occupancy.',
    '/attendance': 'Visit history, peak hours and at-risk members.',
    '/pos': 'Sell products and print receipts.',
    '/invoices': 'Create, send and collect invoices.',
    '/payments': 'Payment ledger, refunds and reconciliation.',
    '/plans': 'Membership plans and pricing.',
    '/staff': 'Staff directory, roster and timesheets.',
    '/equipment': 'Assets, service schedule and maintenance log.',
    '/inventory': 'Products, stock levels and reorder list.',
    '/tasks': 'Shared to-do list.',
    '/leads': 'Sales pipeline and lead conversion.',
    '/campaigns': 'Email/SMS templates and campaigns (simulated outbox).',
    '/notifications': 'Notification inbox and activity log.',
    '/settings': 'Gym profile, lists, appearance and data backup.',
    '/help': 'This help center.'
  };

  /* ------------------------------------------------------------ markup */
  function inline(text) {
    return u.esc(text)
      .replace(/\[([^\]]+)\]\((#\/[^)\s]*)\)/g, '<a href="$2">$1</a>')
      .replace(/\{\{(\w+)\}\}/g, '<code>{{$1}}</code>');
  }

  function renderMarkup(src) {
    return src.split(/\n{2,}/).map(function (block) {
      var lines = block.split('\n');
      var out = '';
      var list = null;
      lines.forEach(function (line) {
        var m;
        if ((m = /^## (.*)$/.exec(line))) {
          if (list) { out += '</' + list + '>'; list = null; }
          out += '<h3>' + inline(m[1]) + '</h3>';
        } else if ((m = /^- (.*)$/.exec(line))) {
          if (list !== 'ul') { if (list) out += '</' + list + '>'; out += '<ul>'; list = 'ul'; }
          out += '<li>' + inline(m[1]) + '</li>';
        } else if ((m = /^\d+\. (.*)$/.exec(line))) {
          if (list !== 'ol') { if (list) out += '</' + list + '>'; out += '<ol>'; list = 'ol'; }
          out += '<li>' + inline(m[1]) + '</li>';
        } else if (line.trim()) {
          if (list) { out += '</' + list + '>'; list = null; }
          out += '<p>' + inline(line) + '</p>';
        }
      });
      if (list) out += '</' + list + '>';
      return out;
    }).join('');
  }

  function plain(src) { return src.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^[#\-\d. ]+/gm, ''); }

  function search(term) {
    term = term.trim().toLowerCase();
    if (!term) return { articles: ARTICLES, faq: FAQ.map(function (f, i) { return i; }) };
    var words = term.split(/\s+/);
    function score(text, weight) {
      text = text.toLowerCase();
      return words.reduce(function (s, w) { return s + (text.indexOf(w) !== -1 ? weight : 0); }, 0);
    }
    var scored = ARTICLES.map(function (a) {
      return { a: a, s: score(a.title, 5) + score(a.keywords, 3) + score(a.cat, 2) + score(plain(a.body), 1) };
    }).filter(function (x) { return x.s > 0; });
    scored.sort(function (x, y) { return y.s - x.s; });
    return {
      articles: scored.map(function (x) { return x.a; }),
      faq: FAQ.map(function (f, i) { return { i: i, s: score(f[0], 2) + score(f[1], 1) }; }).filter(function (x) { return x.s > 0; }).map(function (x) { return x.i; })
    };
  }

  function excerpt(a, term) {
    var text = plain(a.body).replace(/\s+/g, ' ');
    var w = term.trim().toLowerCase().split(/\s+/)[0];
    var i = w ? text.toLowerCase().indexOf(w) : -1;
    var start = Math.max(0, i - 50);
    var snippet = (start ? '…' : '') + text.slice(start, start + 150) + (start + 150 < text.length ? '…' : '');
    var html = u.esc(snippet);
    if (w) html = html.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>');
    return html;
  }

  /* -------------------------------------------------------------- page */
  function render(ctx) {
    var el = ctx.el;
    var articleId = ctx.params.id;
    var term = ctx.query.q || '';

    el.innerHTML = ui.pageHeader({ title: 'Help center', subtitle: 'Guides, answers and shortcuts for every part of GymFlow.', back: articleId ? '/help' : null }) +
      '<div class="hp-search"><div class="search-box hp-search-box">' + icon('search', 18) +
      '<input type="search" class="input" placeholder="Search help — e.g. refund, waitlist, backup" value="' + u.esc(term) + '" aria-label="Search help"></div></div>' +
      '<div class="hp-layout"><nav class="hp-side" aria-label="Help topics"></nav><div class="hp-main"></div></div>';

    var side = el.querySelector('.hp-side');
    var main = el.querySelector('.hp-main');
    var input = el.querySelector('.hp-search input');

    var cats = u.groupBy(ARTICLES, 'cat');
    side.innerHTML = Object.keys(cats).map(function (c) {
      return '<div class="hp-side-group"><div class="hp-side-title">' + u.esc(c) + '</div>' + cats[c].map(function (a) {
        return '<a class="hp-side-link' + (a.id === articleId ? ' active' : '') + '" href="#/help/' + a.id + '">' + u.esc(a.title) + '</a>';
      }).join('') + '</div>';
    }).join('') +
      '<div class="hp-side-group"><div class="hp-side-title">More</div>' +
      '<a class="hp-side-link" href="#/help?section=faq">FAQ</a>' +
      '<a class="hp-side-link" href="#/help?section=shortcuts">Keyboard shortcuts</a>' +
      '<a class="hp-side-link" href="#/help?section=pages">All pages</a></div>';

    function drawHome() {
      var res = search(term);
      var html = '';
      if (term) {
        html += '<p class="muted">' + u.pluralize(res.articles.length, 'article') + ' and ' + u.pluralize(res.faq.length, 'FAQ answer') + ' match “' + u.esc(term) + '”.</p>';
        html += res.articles.length ? '<div class="hp-results">' + res.articles.map(function (a) {
          return '<a class="hp-result" href="#/help/' + a.id + '">' + icon(a.icon, 18) + '<div><b>' + u.esc(a.title) + '</b><small>' + u.esc(a.cat) + '</small><p>' + excerpt(a, term) + '</p></div></a>';
        }).join('') + '</div>' : '';
        if (!res.articles.length && !res.faq.length) html += ui.emptyState({ icon: 'search', title: 'No help found', message: 'Try different words, or browse the topics on the left.' });
      } else {
        html += '<div class="hp-cards">' + ARTICLES.map(function (a) {
          return '<a class="hp-card" href="#/help/' + a.id + '"><span class="hp-card-icon">' + icon(a.icon, 20) + '</span><b>' + u.esc(a.title) + '</b><small>' + u.esc(a.cat) + '</small></a>';
        }).join('') + '</div>';
      }
      html += faqHTML(res.faq) + shortcutsHTML() + pagesHTML();
      main.innerHTML = html;
      if (ctx.query.section) {
        var target = main.querySelector('#hp-' + ctx.query.section);
        if (target) setTimeout(function () { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
      }
    }

    function drawArticle(a) {
      var idx = ARTICLES.indexOf(a);
      var prev = ARTICLES[idx - 1], next = ARTICLES[idx + 1];
      var related = ARTICLES.filter(function (x) { return x !== a && x.cat === a.cat; });
      main.innerHTML = '<article class="hp-article card"><header><span class="hp-card-icon">' + icon(a.icon, 22) + '</span><div><small class="muted">' + u.esc(a.cat) + '</small><h2>' + u.esc(a.title) + '</h2></div>' +
        (a.route ? '<a class="btn btn-secondary btn-sm" href="#' + a.route + '">' + icon('arrowRight', 14) + '<span>Open page</span></a>' : '') + '</header>' +
        '<div class="hp-body">' + renderMarkup(a.body) + '</div>' +
        '<footer class="hp-article-foot"><span class="muted">Was this helpful?</span>' +
        '<button class="btn btn-ghost btn-sm" data-helpful="yes">' + icon('check', 14) + 'Yes</button>' +
        '<button class="btn btn-ghost btn-sm" data-helpful="no">' + icon('x', 14) + 'No</button></footer></article>' +
        (related.length ? '<h4 class="hp-related-title">Related</h4><div class="hp-cards hp-cards-sm">' + related.map(function (r) {
          return '<a class="hp-card" href="#/help/' + r.id + '"><span class="hp-card-icon">' + icon(r.icon, 18) + '</span><b>' + u.esc(r.title) + '</b></a>';
        }).join('') + '</div>' : '') +
        '<div class="hp-pager">' + (prev ? '<a class="btn btn-ghost" href="#/help/' + prev.id + '">' + icon('chevronLeft', 14) + u.esc(prev.title) + '</a>' : '<span></span>') +
        (next ? '<a class="btn btn-ghost" href="#/help/' + next.id + '">' + u.esc(next.title) + icon('chevronRight', 14) + '</a>' : '') + '</div>';
      main.querySelector('.hp-article-foot').addEventListener('click', function (e) {
        var b = e.target.closest('[data-helpful]');
        if (!b) return;
        e.currentTarget.innerHTML = '<span class="muted">' + (b.getAttribute('data-helpful') === 'yes' ? 'Thanks for the feedback!' : 'Thanks — try searching above or check the FAQ below.') + '</span>';
      });
    }

    function faqHTML(indexes) {
      if (!indexes.length) return '';
      return '<section class="hp-section" id="hp-faq"><h3>Frequently asked questions</h3><div class="hp-faq">' + indexes.map(function (i) {
        return '<details class="hp-faq-item"' + (term && indexes.length <= 3 ? ' open' : '') + '><summary>' + u.esc(FAQ[i][0]) + icon('chevronDown', 16) + '</summary><p>' + u.esc(FAQ[i][1]) + '</p></details>';
      }).join('') + '</div></section>';
    }

    function shortcutsHTML() {
      return '<section class="hp-section" id="hp-shortcuts"><h3>Keyboard shortcuts</h3><table class="data-table hp-keys"><tbody>' + SHORTCUTS.map(function (s) {
        return '<tr><td>' + s[0].split(' ').map(function (k) {
          var separator = k === '+' || k === 'then' || (k === '/' && s[0].length > 1);
          return separator ? '<span class="muted">' + u.esc(k) + '</span>' : '<kbd>' + u.esc(k) + '</kbd>';
        }).join(' ') + '</td><td>' + u.esc(s[1]) + '</td></tr>';
      }).join('') + '</tbody></table></section>';
    }

    function pagesHTML() {
      var items = GM.nav.items();
      var bySection = u.groupBy(items, 'section');
      return '<section class="hp-section" id="hp-pages"><h3>What’s on each page</h3><div class="hp-pages">' +
        Object.keys(bySection).map(function (sec) {
          return '<div class="hp-pages-group"><div class="hp-side-title">' + u.esc(sec) + '</div>' + bySection[sec].map(function (it) {
            return '<a class="hp-page-link" href="#' + it.path + '">' + icon(it.icon, 16) + '<span><b>' + u.esc(it.label) + '</b><small>' +
              u.esc(PAGE_DESCRIPTIONS[it.path] || 'Open ' + it.label + '.') + '</small></span></a>';
          }).join('') + '</div>';
        }).join('') + '</div></section>';
    }

    if (articleId) {
      var a = ARTICLES.filter(function (x) { return x.id === articleId; })[0];
      if (a) drawArticle(a);
      else main.innerHTML = ui.emptyState({ icon: 'alert', title: 'Article not found', action: '<a class="btn btn-primary" href="#/help">Back to help</a>' });
    } else drawHome();

    input.addEventListener('input', u.debounce(function () {
      term = input.value;
      if (articleId) { GM.router.navigate('/help', { q: term }); return; }
      GM.router.setQuery({ q: term, section: '' });
      ctx.query.section = '';
      drawHome();
    }, 180));
    if (!articleId && term) input.focus();
  }

  GM.router.register('/help', render);
  GM.router.register('/help/:id', render);
  GM.nav.add({ path: '/help', label: 'Help', icon: 'info', section: 'System', order: 30 });

  GM.help = { articles: function () { return ARTICLES.slice(); }, search: search };
})(window.GM);
