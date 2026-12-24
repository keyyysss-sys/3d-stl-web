# Architecture

## In one picture

```
 browser ──► site (Next.js) ──► Postgres ◄── worker (Node + OrcaSlicer)
    │            │                 ▲             │
    │            └── file store ───┼─────────────┘
    └── Stripe's payment page      │
 Stripe, Resend ── webhooks ──► site ── queue row ──► worker
```

- **The site** answers people. It never runs the slicer and never makes a slow outside call while someone waits, apart from opening a Stripe page or reading a live postage price.
- **The worker** does everything slow or repeatable: measuring files, slicing, offering jobs to makers, sending email, moving money, importing designs. Run as many as you like.
- **Postgres** is the only thing they share, besides files. It is also the queue, so a job exists exactly when the change that needed it was saved.

There is no Redis, no separate queue service and no microservices. One database transaction covers an order, its history, its email and its next job, which is what makes the rest simple. If slicing outgrows one machine, start more workers with `WORKER_KINDS=slice.run,model.analyse`; nothing else changes.

## Stack

Next.js 16 (App Router, React 19), TypeScript, Tailwind 4 with our own tokens, PostgreSQL 16 through Drizzle, Better Auth for accounts, Stripe, Resend, OrcaSlicer 2.5.4, three.js for the 3D view.

The brief suggested Supabase "where suitable". The app needs only standard Postgres and S3-style storage, both of which Supabase provides, so it runs there or anywhere else. It does not use Supabase Auth or row-level security: every read and write goes through our server, where the rules are tested. No key of any kind reaches the browser.

## Where things are

```
src/app            pages, and server actions in src/app/actions
src/ui             shared components
src/server         everything that touches data. Pages call this; it never imports from pages
  orders/          the life of an order: checkout, offering, making, finishing
  matching/        which printer can make a part, and how far away it is
  quotes/          prices, by slicer and by hand
  slicing/         OrcaSlicer, its profiles and reading its answer
  mesh/            reading and measuring files
  payments/        Stripe, refunds, transfers, disputes and the money split
  delivery/        postage, parcels, working days
  people/          makers and designers
  requests/        design briefs, quotes and projects
  catalogue/       designs and the sources they come from
  jobs/            the queue, what each job does, and the every-minute housekeeping
  admin/           what staff see and do
worker             the process that runs jobs
db/migrations      the schema, in order
db/reference       facts: printers, materials, licences, suburbs. Every printer fact has a source and a date
scripts            set-up, release and demo data
tests, e2e         see Testing
```

## The main flows

### A file becomes a price

1. The browser asks for an upload slot, sends the bytes straight to storage, then says it is done. The server checks what really arrived.
2. `model.analyse` reads the file in a **separate process** with memory and time limits, because parsers meet hostile files. It records size, volume, gaps and pieces, and saves a clean copy.
3. The quote picks the nearest printer that `canPrint` the part, then asks for a slicer run on **that printer's** machine, process and filament profiles.
4. `slice.run` starts OrcaSlicer with no window, no secrets in its environment and a time limit. We read print time and grams from its output. If either is missing, the run failed. Nothing is ever estimated in its place.
5. The price is grams × the maker's price per kilogram, plus hours × their hourly rate, plus their set-up fee, up to their minimum. Postage is its own line.

A run is stored under the contents of the mesh and the exact profiles and settings, so the same part on the same printer is sliced once. Each profile is stored by content hash and never changed, and each price keeps its slicer run, so any price can be traced to the settings that made it.

If a file cannot be sliced, up to three makers nearby are asked for a price by hand. That price holds only for the suburb and the choices it was given for.

### Paying

One payment can cover several prints from different makers, each its own order. The server works the total out again and refuses if it is not what the customer saw. An order is **only** marked paid by a signed Stripe webhook, or by asking Stripe directly when the customer comes back first. Every webhook is stored once by its Stripe id, then processed by a job, so repeats and late arrivals do no harm.

Money follows Stripe's *separate charges and transfers*: the customer pays us, and we transfer the maker's share when the order finishes. This fits one payment for several makers, and a job that changes maker. The cost is that refunds, disputes and Stripe's fee fall on the platform first. It is **not** escrow, and the site never says it is.

`payments/split.ts` is the only place that divides an order's money.

### Finding a maker

```
paid ─► offered to the chosen or nearest maker ─► accepted ─► printing ─► ready or posted ─► delivered ─► finished
              │ says no, or 12 hours pass
              ▼
        next nearest who can print it, sliced again on their printer
              │ costs more than was paid, or nobody is left
              ▼
        the customer decides: wait, choose, or a full refund
```

Offers go out one at a time, up to six. Someone who already said no is not asked again in the same search. A new maker is paid at least what they would have charged; if that is more than the first maker's share, the gap comes out of our commission and never out of the customer's pocket. Every step is written to the order's history, and the customer sees it happen. If nobody can do it, the order waits on a list or is refunded. There is no hidden fallback.

### A design project

Brief ─► the customer sees designers who suit it and asks some ─► they quote ─► customer picks and pays ─► files delivered ─► approved, or changes asked for ─► designer paid ─► "Print this" opens a price with the approved file already in it.

Designers who are not picked lose access to the files. Seven quiet days after a delivery count as approval, and the customer is told so beforehand.

## Rules that must not break

Each of these has tests.

1. **`canPrint` is the only rule for "can this printer make this part".** Quotes, listings and reassignment all use it. Size, material, stock, nozzle, enclosure and filtration all have to pass.
2. **Orders move only along `orders/state.ts`.** Each move names who may make it. The database refuses impossible rows too: `0001_rules.sql` holds the constraints.
3. **Money is whole cents.** No floating point, and every rounding happens once.
4. **A maker's street address never leaves the server** except to a customer who is collecting an accepted, paid order. Everyone else gets a point moved 300 to 700 metres in a fixed direction, and the suburb. The direction is keyed to a secret, so it cannot be undone by averaging.
5. **A customer's name and address** reach a maker only after they accept, and only while they need it.
6. **No claim without a source.** Printer facts carry a URL and a date. Demo people are labelled everywhere and have no ratings. Ratings come from finished orders only.
7. **Switched off means it says so.** Without a Resend key, emails are `held`, and no page says "we sent you an email".

## Things that look odd but are on purpose

- **Pages are built ahead of time and filled in as people ask.** `src/server/public.ts` holds the cached reads. Anything about a person is read inside `<Suspense>`. Building needs no database, and `await io()` marks where a page has to wait for a real request.
- **Each site process has its own cache.** After staff publish a design, the process that handled it shows it at once and any others within a minute or two.
- **The slicer is told the bed is a textured PEI sheet.** Its default is a cold plate that refuses PETG, ABS and nylon.
- **The Anycubic Kobra 3 profile is changed in one place**, because the shipped one makes the command line refuse every part. The reason is in `slicing/manifest.ts`, and the change is part of the hash.
- **OrcaSlicer sometimes crashes on a mesh.** The worker tries its other support method once, then sends the part to people.
- **Scripts are allowed inline** in the content policy, because pages built ahead cannot carry a fresh nonce. Everything typed by people is escaped by React and never inserted as HTML.
- **Dates are `YYYY-MM-DD` strings** wherever a day is meant, so no time zone can move them. Working days follow the maker's state for making and the customer's state for delivery.

## Choices and what they cost

| Choice | Why | What it costs |
| --- | --- | --- |
| Postgres as the queue | Jobs are saved with the change that needs them, and there is one thing fewer to run | Not load-tested. If the jobs table itself ever becomes the slow part, a real queue |
| Separate charges and transfers | One payment, many makers, and makers can change | We carry refunds and disputes. Needs Stripe's agreement for Australia, see [INTEGRATIONS.md](INTEGRATIONS.md) |
| Makers pay for their own postage from what the customer paid | No carrier account needed to start | Makers must set sensible prices |
| Slicing on real profiles | Prices can be defended | Seconds instead of instant, and a worker with the slicer on it |
| Guest checkout with private links in emails | No account before buying | Whoever has the email has the order. Links open that order and nothing else |
| No phone numbers | Less to lose | Makers and customers talk through the site |

## Testing

| Command | What it covers | Needs |
| --- | --- | --- |
| `npm test` | Matching, money, dates, measuring files, wording | Nothing |
| `npm run test:integration` | Orders, reassignment, refunds, disputes, webhooks, access rules, projects, the real slicer. Stripe is a local stand-in that checks what we send | Postgres and OrcaSlicer |
| `npm run e2e` | Every journey in the brief, in a browser, against the production build, on a desktop and a phone. Plus accessibility on every page | Both, and Chromium |
| `npm run originals:check` | That each of our own designs is watertight and fits the smallest printer we support | Nothing |

The integration and browser tests make databases named `fettle_test*` and `fettle_e2e*` on the local server, and never delete them. The browser tests say when old ones are piling up; `dropdb NAME` removes one.
