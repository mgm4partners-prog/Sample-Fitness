# GymFlow — Gym Management Web App

GymFlow is a gym management app that runs entirely in the browser. It uses plain HTML, CSS and JavaScript. There's **no build step, no npm and no server**.

## Run it

Open `index.html` in a modern browser. You can also serve the folder with any static file server, for example:

```
python -m http.server 8080
```

The first time it opens, the app loads **fictional demo data**. Emails use the reserved `example.com` domain and phone numbers use the `555` range. All data is saved in your browser's `localStorage`. To export, import or reset it, go to **Settings → Data**.

## Features

| Area | What it does |
| --- | --- |
| Dashboard | KPIs with trends, revenue chart, today's classes, expiring memberships, activity feed |
| Members | List and grid views, filters, bulk actions, CSV import and export, full member profile, digital membership card |
| Plans | Pricing cards, MRR per plan, a plan comparison table, and a features editor |
| Trainers / PT | Trainer profiles, utilization, PT session booking with conflict checks |
| Classes / Schedule | Class templates, weekly timetable, rosters, waitlist, room and trainer conflict detection |
| Check-in | Front-desk check-in, a kiosk mode with a keypad, and a live "in the gym" list |
| Attendance | Heatmaps, peak hours, at-risk members |
| Invoices / Payments | Line-item invoices, partial payments, aging buckets, refunds, printable invoices |
| POS / Inventory | Product grid, cart, receipts, stock adjustments, low-stock alerts |
| Staff | Directory, weekly shift roster, labor cost, timesheet export |
| Equipment | Asset register, maintenance log, service-due tracking, depreciation |
| Leads | Drag-and-drop pipeline, convert a lead to a member, funnel charts |
| Tasks / Notifications | To-dos, a notification center and an activity log |
| Reports | Revenue, membership, attendance, class, sales and trainer reports, each with CSV export |
| Training | Exercise library, program builder and assignments, member measurements, goals and leaderboards |
| Promotions | Promo codes with a validator, plus gift cards with redemption history |
| Lockers / Guests | Locker grid with rentals, plus guest passes with waivers and conversion to leads |
| Campaigns / Waivers | Email and SMS templates with audience building (simulated local outbox only), versioned waivers with a signature pad |
| Help | Searchable guides, FAQ and keyboard shortcuts |
| Settings | Gym profile, editable lists, light/dark theme, backup and restore |

## Keyboard shortcuts

- `/` focuses the global search.
- `Alt + D / M / C / S / I / P / R` opens Dashboard, Members, Check-in, Schedule, Invoices, POS or Reports.

## Project structure

```
index.html
css/            base, layout, components, per-area page styles, print
js/core/        utils, store (localStorage), router, icons, ui kit, charts, seed
js/modules/     one file per feature area (registers its own routes + nav)
js/app.js       app shell (sidebar, top bar, search, notifications, theme)
```
