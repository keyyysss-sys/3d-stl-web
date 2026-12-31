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
- **Two small helpers make the backups.** `scripts/backup.sh` copies the database every night, in a container that has its address and nothing else. `scripts/copies.ts` copies new files out of the bucket, and writes to `SUPPORT_EMAIL` when either kind did not come. The site and the worker cannot reach the copies: the worker opens files from strangers, and somebody who broke into it should not be able to delete them. The [runbook](RUNBOOK.md#backups) says how to put one back.

There is no Redis, no separate queue service and no microservices. One database transaction covers an order, its history, its email and its next job, which is what makes the rest simple. If slicing outgrows one machine, start more workers with `WORKER_KINDS=slice.run,model.analyse`; nothing else changes.

## Stack

Next.js 16 (App Router, React 19), TypeScript, Tailwind 4 with our own tokens, PostgreSQL 16 through Drizzle, Better Auth for accounts, Stripe, Resend, OrcaSlicer 2.5.4, three.js for the 3D view.

The database and the files live at Supabase. The app uses it as standard Postgres and S3-style storage, so it runs anywhere else too. It does not use Supabase Auth or its public API: every read and write goes through our server, where the rules are tested. Supabase puts that API in front of every database, and by default anybody with the project's public key can read and change each table through it. So each update of the database takes all of its rights away and locks the rows as well (`src/server/db/closed.ts`). The connection is always encrypted and checked against Supabase's own root certificates (`src/server/db/address.ts`). No key of any kind reaches the browser.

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

1. The browser asks for an upload slot, sends the bytes straight to storage, then says it is done. The server checks what really arrived and moves it to a place no address was ever given out for. The address for sending works for an hour, so without that a small part could be priced and then swapped for a big one. An upload never brings more bytes than it said it would, and one that nobody finishes is cleared away. Photos are recognised by their first bytes and turned away by their size in pixels before they are unpacked (`files/pictures.ts`), because 3 KB can unpack to gigabytes.
2. `model.analyse` reads the file in a **separate process** with memory and time limits, because parsers meet hostile files. It records size, volume, gaps and pieces, and saves a clean copy.
3. The quote picks the nearest printer that `canPrint` the part, then asks for a slicer run on **that printer's** machine, process and filament profiles.
4. `slice.run` starts OrcaSlicer with no window, no secrets in its environment, and a limit on time and memory. We read print time and grams from its output. If either is missing, the run failed. Nothing is ever estimated in its place.
5. The price is grams × the maker's price per kilogram, plus hours × their hourly rate, plus their set-up fee, up to their minimum. Postage is its own line.

A run is stored under the contents of the mesh and the exact profiles and settings, so the same part on the same printer is sliced once. Each profile is stored by content hash and never changed, and each price keeps its slicer run, so any price can be traced to the settings that made it.

If a file cannot be sliced, makers nearby are asked for a price by hand: three, and three more each day until somebody gives one or nine have been asked. A price holds only for the suburb and the choices it was given for, only while its maker can still take the job, and never past its date. The customer is told when there is a price, and when nobody is left to ask.

### Paying

One payment can cover several prints from different makers, each its own order. Prints that one maker will post together share a parcel, and its postage is charged once. The server works the total out again and refuses if it is not what the customer saw. An order is **only** marked paid by a signed Stripe webhook, or by asking Stripe directly when the customer comes back first. Every webhook is stored once by its Stripe id, then processed by a job, so repeats and late arrivals do no harm. When Stripe's messages do not arrive at all, the page the customer waits on asks Stripe itself, the worker asks again before it closes a payment page, and staff get an email that the messages are missing.

Money follows Stripe's *separate charges and transfers*: the customer pays us, and we transfer the maker's share when the order finishes. This fits one payment for several makers, and a job that changes maker. The cost is that refunds, disputes and Stripe's fee fall on the platform first. It is **not** escrow, and the site never says it is.

`payments/split.ts` is the only place that divides an order's money.

Money moves in background jobs, never while someone waits and never inside a database transaction. A payment, a refund and a maker's debt are each one row that stays until it is settled, however often it takes:

- **Before sending, look.** Each transfer and refund carries our own id in Stripe. A job looks for it first, so an answer that got lost is found and not paid twice.
- **A refusal and a silence are different.** The request's key changes only after Stripe clearly said no, because it repeats its first answer to an old key. When nothing came back, the same request goes out again.
- **A failed refund is still owed.** The same row goes back to waiting when the customer's bank returns it, and the maker is not paid until it is settled.
- **What was sent and what is due are separate numbers.** When a refund makes them differ, a job takes the difference back.
- **`payments/balance.ts`** works out how much of our Stripe balance belongs to other people.

### One parcel, one job

Prints from the same payment that the same maker will post share a `parcel_id`. Until it is posted, a parcel is **one job**: it is offered, accepted, handed to someone else and posted as a whole, so a maker takes all of it or none. The postage sits on the first print in it. If that print is cancelled, the postage moves to the next, because something still has to be posted. After posting, each print is checked, refunded and reviewed by itself. The rules are in `orders/parcel.ts`.

### Finding a maker

```
paid ─► offered to the chosen or nearest maker ─► accepted ─► printing ─► ready or posted ─► delivered ─► finished
              │ says no, or 12 hours pass
              ▼
        next nearest who can print it, sliced again on their printer
              │ costs more than was paid, or nobody is left
              ▼
        the customer decides: wait, or a full refund
```

Offers go out one at a time, up to six. Someone who already said no is not asked again in the same search. A new maker is paid at least what they would have charged; if that is more than the first maker's share, the gap comes out of our commission and never out of the customer's pocket. Every step is written to the order's history, and the customer sees it happen. If nobody can do it, the customer waits or is refunded. While they wait, the search runs again every hour and as soon as a maker joins, comes back or changes a printer. There is no hidden fallback. The housekeeping also looks every minute for paid orders that have gone quiet, so an order cannot be lost because one message was.

### A design project

Brief ─► the customer sees designers who suit it and asks some ─► they quote ─► customer picks and pays ─► files delivered ─► approved, or changes asked for ─► designer paid ─► "Print this" opens a price with the approved file already in it.

A customer can ask five designers at a time. `requests/asked.ts` works out where each one is up to: they quoted, are looking, went quiet for four days, passed, or may no longer work here. Only the first two take up a place. When nobody is left, the customer is told once, and can ask others with the same brief.

Students are listed before other designers. `src/server/people/students.ts` decides who is one: somebody who confirmed an address ending in `.edu.au` within the last year. It is worked out each time from the date, so nothing has to run when it lapses. The address leaves the database only for its owner and for staff.

Designers who are not picked lose access to the files, and the one who is picked loses it when the project ends. Seven quiet days after a delivery count as approval, and the customer is told so beforehand.

### The queue

`jobs` is a table, and a worker takes the next row that is due. Two rules decide which one:

- **Work somebody is waiting for goes first.** Pricing the catalogue ahead of time, importing designs and the daily tidy-up are marked `background` and wait behind everything else. If a customer asks for a price that is already queued in the background, it moves to the front.
- **Slow work cannot block quick work.** A worker reads and slices `WORKER_CONCURRENCY` files at once, and has one more lane for the rest: payments, offers, emails. One of the slow lanes leaves background work alone, so a customer's file starts at once.
- **Nobody can keep the slicer to themselves.** Every second of reading and slicing counts for the internet address it was asked from. After 15 minutes of it in an hour (`workerSecondsAnHour` in `src/config.ts`), that address waits while anybody else has work in the queue. Work for a paid order never waits.
- **One file cannot use up the machine.** `src/server/capped.ts` starts the slicer and the file reader with a memory limit that Linux itself keeps, `FILE_MEMORY_MB`. A part that needs more goes to people for a price. Before, a 17 MB file made to do harm took 12.9 GB, and Linux began to kill programs to stay alive. The most an honest part took in our tests was 1.6 GB, for 408,000 triangles.

With 114 catalogue prices waiting, an upload had its price 1.3 seconds after the file arrived. Before these rules it took 65 seconds with half as many. (One small part, on four processor cores.)

A job that fails is tried again after 5 seconds, then 20, 80 and so on. After its last try it is on the staff pages with its error and a button to run it again. If a worker dies in the middle of one, it goes back in the queue after 15 minutes. `jobs/lanes.ts` holds the lanes, and `jobs/schedule.ts` what happens every minute.

**When the worker stops, the site has to say so**, because the worker sends the emails. `LEFT_LYING` in `jobs/queue.ts` finds work that should have started within seconds and has waited ten minutes. The first staff page puts it above everything else, and `GET /api/health/worker` answers `503` for an uptime checker. A long line at the slicer does not count, as long as the slicer is working on it. `GET /api/health` stays apart: it is for load balancers, and a stopped worker is no reason to take the site away.

### When somebody leaves halfway

- **Uploads, prices and the bag** live in the database, under a random id in a cookie or under the account. They are still there when the browser is closed and opened again.
- **An unfinished payment** has a private link that puts the same prints back in front of them on any device. We email it only to people who ticked the box, once, 3 to 24 hours later, with a link that stops it.
- **Ordering again** makes a new price from the same file and choices. Nothing is ever charged at an old price.
- **After 60 days** uploads, prices and unfinished payments that nobody used are deleted (`server/retention.ts`), a hundred at a time until none is left. The privacy page says exactly this, so change both together.
- **Changing the email of an account** takes the password and a link sent to the new address (`server/auth/move.ts`). Orders and briefs under way follow, and the old address is told. A new password makes a waiting link useless, so somebody who got in once cannot finish it later.
- **Links that confirm an address** do nothing by themselves. Whoever opens one has to be signed in to the account it belongs to (`server/auth/confirm.ts`). Otherwise somebody could make an account with your address, wait until you press the link out of habit, and find your orders in it.
- **Deleting an account** is a button under Settings, and a command for staff when somebody writes in (`src/server/close-account.ts`, in the [runbook](RUNBOOK.md#when-someone-asks-about-their-data)). It keeps the amounts and dates that tax law asks for and wipes the rest. An account works before its address is confirmed, so somebody can make one with *your* address. When the owner presses the button, orders that only share that address are left alone unless it was confirmed.
- **Downloading everything** is the button above it (`src/server/my-data.ts`). A new table with something about a person in it belongs there, in `close-account.ts` and on the privacy page.

### When an answer does not come back

A connection can drop before a request arrives or after it was carried out, and the browser cannot tell which. Every call to the server from the browser goes through `reach` in `src/ui/reach.ts`. It never throws, because an error there would replace the whole page and everything typed on it. The words it gives never say that nothing has changed.

A form that is sent again after a lost answer carries `again`. Then the server looks for the first try before it sends a brief, a message or a refund, so none of them goes out twice. Only small things that are easy to undo show their outcome before the answer: Save for later, and removing or counting prints in the bag. Prices turn grey until the server has answered, and nothing about paying or hiring runs ahead.

## Rules that must not break

Each of these has tests.

1. **`canPrint` is the only rule for "can this printer make this part".** Quotes, listings and reassignment all use it. Size, material, stock, nozzle, enclosure and filtration all have to pass.
2. **Orders move only along `orders/state.ts`.** Each move names who may make it. The database knows the same moves (`order_may_move`), and a test compares the two.
3. **What must never be true, the database refuses,** whoever asks. See [below](#what-the-database-refuses).
4. **Money is whole cents.** No floating point, and every rounding happens once.
5. **A maker's street address never leaves the server** except to a customer who is collecting an accepted, paid order. Everyone else gets a point moved 300 to 700 metres in a fixed direction, and the suburb. The direction is keyed to a secret, so it cannot be undone by averaging.
6. **A customer's name and address** reach a maker only after they accept, and only while they need it. **Their files** open with the offer and close when the job ends or moves on. They open again while a reported problem is being settled. `needsFiles` in `src/server/orders/core.ts` decides, and the privacy page promises it.
7. **A listing decides about everything that hangs off it.** The picture and 3D file of a listed design are open to everybody, and so are the pictures of designers we list. No file is marked as public: `src/server/files/listed.ts` asks the listing every time. So taking a design down closes its files, stops anybody from ordering it at a price they already have, and takes its picture off old orders.
8. **Closed means closed for browsers too.** Private files are sent with `private, no-cache`, so a browser that still has one must ask again before it shows it. Public pictures may be kept for an hour. The image resizer cannot drop its own copies, so `src/proxy.ts` asks the same question before it answers. It asks through `/api/files/[id]/open`, because some hosts run the proxy where the database driver does not load. Nothing the proxy imports may reach the database.
9. **An answer that hands out a visitor id says `no-store`.** The id is the key to a person's uploads and bag. A CDN that kept such a page would give everybody the same one.
10. **No claim without a source.** Printer facts carry a URL and a date. Demo people are labelled everywhere and have no ratings. Ratings come from finished orders only.
11. **Switched off means it says so.** Without a Resend key, emails are `held`, and no page says "we sent you an email".
12. **Lock first, then read.** Anything that changes an order calls `lockOrder` before it looks at it. That locks the whole parcel, always in the same order, so two people acting at once cannot block each other for good or act on old facts. A maker's places work the same way: whoever gives one away locks the maker, counts again and only then writes. An open payment page keeps its place for `placeKeptMinutes`, because otherwise everybody who pays at the same moment buys the same last place (`matching/query.ts`).
13. **Nobody gets new work or new money after we suspend them,** and no customer is left waiting for somebody who is out. Who is still in is worked out each time from what happened and never stored. Money that arrives a moment too late goes back by itself.
14. **Nothing from outside is read without an end.** Bodies are read through `server/body.ts`, which stops at a limit. What one address may use up in an hour is counted by what it costs, and not only by how often: megabytes sent, seconds spent reading 3D files, places held with makers by unpaid payment pages. `limits.ts` counts them in the database, so the limits hold across every copy of the site.
15. **What people are into never decides who gets a job.** Hobbies are there to find each other by. `findPrinters` reads them only to show them beside a price, and the privacy page promises it.

### What the database refuses

A rule that is only in our code holds until somebody writes a second piece of code. So the tables say no themselves:

- **One row by itself:** `rule()` in `db/schema.ts`. Use it instead of `check()`. Postgres lets a row through when a check comes out as neither true nor false, which is what comparing with nothing does, so `rule()` asks whether it *is true*. For the same reason sizes and weights are compared with `Infinity`: to Postgres, "not a number" is larger than any number.
- **More than one row:** the functions at the end of `0019_rules_the_database_keeps.sql`. An order starts unpaid, moves only as allowed, and starts work only once its payment has arrived. What is on a payment page adds up to its total. A refund comes out of its own payment, and never comes to more than the order cost. A transfer goes to whoever finished the job. Once an order is posted, its price and its maker stay.
- **The list to try them with:** `tests/integration/bad-rows.ts` has a row for everything that must never exist. A test builds a small shop through the site, tries every row on it, and expects the rule that is there for it to refuse. It fails when a check has no row that tries it.

**Adding a table or a column?** Write down what must never be in it, add the rule, and add the row that breaks it.

**One kind of thing is always written down:** what Stripe tells us has already happened, such as a refund somebody made in its dashboard. Refusing that would not bring the money back, and Stripe would send the message again and again.

**These are left to our code, on purpose:**

| What | Why |
| --- | --- |
| The names of jobs, emails, funnel steps and entries in the staff log | They name pieces of code. TypeScript checks them, and in the database each new one would need a migration |
| Stripe's words for a dispute and its reason, and the amounts it pays out | They are Stripe's. A new word must not make us lose the message |
| Which postage was chosen on a price | It can also be a service of Australia Post, which has no row here. The order keeps its own copy of the name and the price |
| Hobbies and mat colours | One we no longer know is left out, or shown in green |
| That each move of an order has a line in its history | `move()` in `orders/core.ts` writes both, and is the only one that does |
| That an accepted order has an accepted offer, and a project the stage that goes with its order | They change one after the other in the same transaction. Pay and refunds go by the order alone |

## Things that look odd but are on purpose

- **Pages are built ahead of time and filled in as people ask.** `src/server/public.ts` holds the cached reads. Anything about a person is read inside `<Suspense>`. Building needs no database, and `await io()` marks where a page has to wait for a real request.
- **The notice above the header has its words in two places.** The first part of a page is made when the site is built, before anybody knows its settings. So `/frame.css` holds exactly the room the notice will take, and nothing jumps when it comes. `src/server/notices.ts` gives both the same words.
- **The footer hides while a placeholder is on screen** (`globals.css`). It would stand in the first screen and be pushed out again. Placeholders come from `src/ui/hold.tsx` and have the shape of what is coming.
- **There are two memories in front of the database, and no Redis.** `src/server/public.ts` keeps lists of designs, makers and designers, which are the same for everybody. In front of Next, `scripts/ready.mjs` keeps whole answers: scripts, fonts and pictures for an hour, and public pages for 20 seconds, only for people who have done nothing but look around. Those people have no cookie of ours at all: `src/proxy.ts` gives the first one when somebody does something, and from then on their pages are made for them alone. `scripts/serve.mjs` runs one copy of the site per core and passes every change on to the others, so a design that is taken down is gone from all of them at once. Copies on other machines hear nothing. There a list can be a few minutes old and a page 60 seconds.
- **A page for many is made twice before a CDN may keep it.** The first copy goes out as private. The second is only offered to a CDN when the first was seen whole, had no fault in it, set no cookie, and nothing odd in the request could have shaped it. It is made without anybody's cookies, and what advertisers add to a link is cut off first. Two headers say how long it may be kept, because Cloudflare and CloudFront read different ones. See `ordinary` and `SHARED` in `scripts/ready.mjs`.
- **Pages wait in a line.** Each copy of the site draws four pages at a time and lets 200 wait. Whoever pays or sends something goes first, and so do pages that many will get. When the line is full, the next person gets a small page that says so and tries again by itself. Without a line, 1,500 people pressing reload got nothing at all, not even the pages that were ready.
- **Visits are counted without a cookie.** The number that ties one visit together lives in the page's memory and is gone when the page is closed. The page sends its steps once, when somebody leaves it, and `src/server/track.ts` writes everything of one second together. A browser that asks not to be tracked is not counted.
- **The fonts are cut.** `scripts/make-fonts.py` leaves the letters of English in the first file and puts the rest in a second one, which a browser only fetches when a name needs it.
- **Links load the next page only when somebody points at them** (`src/ui/link.tsx`). Next would load every link in view, which was 40 requests for four pages.
- **What a maker does all day does not empty those memories.** Only what the public can see does. See `show` in `src/app/actions/making.ts`.
- **First prices go before prices to compare with.** Both are slicer runs. The second kind is marked `soon` in `src/server/jobs/queue.ts`, which puts it behind everything somebody waits for and ahead of the catalogue.
- **"Your things" belongs to a browser until there is an account.** `src/server/whose.ts` decides whose rows a page may show: the account's for somebody signed in, or else what this browser made that no account owns. Signing in moves it all across.
- **The slicer is told the bed is a textured PEI sheet.** Its default is a cold plate that refuses PETG, ABS and nylon.
- **The Anycubic Kobra 3 profile is changed in one place**, because the shipped one makes the command line refuse every part. The reason is in `slicing/manifest.ts`, and the change is part of the hash.
- **OrcaSlicer sometimes crashes on a mesh.** The worker tries its other support method once, then sends the part to people.
- **Scripts are allowed inline** in the content policy, because pages built ahead cannot carry a fresh nonce. Everything typed by people is escaped by React and never inserted as HTML.
- **`src/proxy.ts` refuses some buttons.** Next runs any function whose answers it keeps for whoever names its number, numbers for staff included. Nobody can learn those numbers: they are random, new in every build and on no page. We refuse them anyway.
- **A password is compared with a list in our own code** (`server/auth/common-passwords.ts`) when somebody chooses one, never when they sign in. So nobody is locked out by it, and no password leaves the server to be looked up elsewhere.
- **Dates are `YYYY-MM-DD` strings** wherever a day is meant, so no time zone can move them. Working days follow the maker's state for making and the customer's state for delivery.

## Choices and what they cost

| Choice | Why | What it costs |
| --- | --- | --- |
| Postgres as the queue | Jobs are saved with the change that needs them, and there is one thing fewer to run | If the jobs table itself ever becomes the slow part, a real queue |
| Separate charges and transfers | One payment, many makers, and makers can change | We carry refunds and disputes, and our own payouts must be manual. See [INTEGRATIONS.md](INTEGRATIONS.md#stripe) |
| Makers pay for their own postage from what the customer paid | No carrier account needed to start | Makers must set sensible prices |
| Slicing on real profiles | Prices can be defended | Seconds instead of instant, and a worker with the slicer on it |
| Guest checkout with private links in emails | No account before buying | Whoever has the email has the order. Links open that order and nothing else |
| An email is asked for only when somebody pays | Nobody has to say who they are to see a price or ask a designer | Whoever leaves none finds the answer only by coming back in the same browser. If they clear their cookies, it is gone |
| No phone numbers | Less to lose | Makers and customers talk through the site |

## Testing

| Command | What it covers | Needs |
| --- | --- | --- |
| `npm test` | Matching, money, dates, measuring files, wording | Nothing |
| `npm run test:integration` | Orders, reassignment, refunds, disputes, webhooks, access rules, projects, the real slicer. Stripe, Resend, Australia Post and the file storage are local stand-ins that check what we send | Postgres and OrcaSlicer |
| `npm run e2e` | Every journey in the brief, in a browser, against the production build, on a desktop. Those tagged `@phone` run on a phone too: the ones a small screen can break. Plus accessibility on every page | Both, and Chromium |
| `npm run originals:check` | That each of our own designs is watertight and fits the smallest printer we support | Nothing |

**With the files in a bucket.** A site that runs in several places keeps its files in a bucket. The walks can do that too, with a real S3 server on this machine. Run them this way after changing anything in `src/server/storage` or the upload: it found an upload that every real bucket would have refused and our stand-in took.

```bash
go install github.com/versity/versitygw/cmd/versitygw@latest
```

```bash
versitygw --access walks --secret only-for-the-browser-tests --region ap-southeast-2 --port 127.0.0.1:7070 --cors-allow-origin http://localhost:3100 posix .data
```

```bash
E2E_S3=http://127.0.0.1:7070 npm run e2e
```

`E2E_POSTGRES_URL` points them at another database server on this machine, such as a pooler in front of the usual one. This is how they ran on Supabase's own programs: its `supabase/postgres` image behind PgBouncer, which shares connections the way Supabase's pooler does, and its `supabase/storage-api` image for the files, with a small stand-in for the gateway that answers the browser's CORS question.

The integration and browser tests make databases named `fettle_test*` and `fettle_e2e*` on the local server, and never delete them. The browser tests say when old ones are piling up; `dropdb NAME` removes one.
