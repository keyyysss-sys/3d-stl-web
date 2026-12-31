# Running the marketplace

For whoever keeps the site up. [INTEGRATIONS.md](INTEGRATIONS.md) covers each outside account, [ARCHITECTURE.md](ARCHITECTURE.md) how it works inside.

To look at the marketplace before putting it anywhere, start the demo in the [README](../README.md#see-it-on-your-own-computer). It has its own made-up people and never touches the real one.

## The first deploy

You need a [Supabase](https://supabase.com) project for the database and the files, a machine that runs Docker for the site and the worker, and a domain. Supabase does not run the site itself. For the machine, four processor cores and 8 GB of memory are a sensible start: one slicer run took up to 0.9 GB and three cores for ordinary parts, up to 1.6 GB for a very detailed one, and is stopped at 2.5 GB (`FILE_MEMORY_MB`). The worker does two at once, so with less than 8 GB set `WORKER_CONCURRENCY` to 1. Have at least 20 GB of disk free for the program and the slicer, and room for a [copy of every file](#backups) that people send.

1. **Set up Supabase**, in Sydney (`ap-southeast-2`). In its dashboard:
   - **Database → Settings:** reset the database password and keep it somewhere safe. Switch on "Enforce SSL".
   - **Connect → Transaction pooler:** copy the address. It ends in `pooler.supabase.com:6543/postgres`. Put your password in it. If the password has characters such as `@` or `/`, [write them as codes](https://supabase.com/docs/guides/database/connecting-to-postgres).
   - **API settings → Data API:** switch it off. The site does not use it. We also take every right away from it ourselves, each time the database is updated, so this is a second lock.
   - **Storage:** make a private bucket and an S3 key, as [INTEGRATIONS.md](INTEGRATIONS.md#file-storage) says.

2. Point the domain at your machine, and open ports 80 and 443.

3. Copy the settings and fill them in. `.env.example` explains each one. You need at least `APP_URL`, `AUTH_SECRET`, `DATABASE_URL`, the `S3_…` settings with `STORAGE_DRIVER=s3`, and `SUPPORT_EMAIL`. On Supabase's Free plan set `MAX_UPLOAD_MB=50`. Set `COMPOSE_PROFILES=https` as well: it gives the site HTTPS, with a certificate that renews itself.

   ```bash
   cp .env.example .env
   ```

4. Fill in who runs the business under `LEGAL` in `src/config.ts`, and check the name in `BRAND`. Until `reviewed` is true, the legal pages say they are drafts.

5. Build and start. The `release` step prepares the database, shuts Supabase's public address for it and lists the original designs. Then everything else starts.

   ```bash
   docker compose up --build -d
   ```

6. Sign up on the site, then make yourself the first administrator. `--confirmed` is only needed while email is not connected yet. After this, use **People** on the staff pages.

   ```bash
   docker compose exec worker node dist/grant-role.js you@your.domain admin --confirmed
   ```

7. Open **System** on the staff pages. The slicer line should name OrcaSlicer 2.5.4 and its profiles, and the list of background tasks that gave up should be empty.

**What the Free plan does not do.** It [pauses a project that has been quiet for a week](https://supabase.com/docs/guides/platform/free-project-pausing), holds 500 MB, takes no file over 50 MB, and [makes no backups](https://supabase.com/docs/guides/platform/backups). It is fine for trying things out. Do not take real money on it.

**Without Supabase**, two lines in `.env` start a database of its own beside the site: `COMPOSE_FILE=compose.yaml:compose.postgres.yaml` and a `POSTGRES_PASSWORD`, which only takes letters, digits, `-` and `_`. The site signs in to it as `fettle`, which owns its own tables and may do nothing else. With `STORAGE_DRIVER=local` the files stay on that machine too. Then the disk fills faster: on its first day the worker copies NASA's free models, and the first 65 took almost half a gigabyte. A full disk stops uploads and prices, so set an alarm on it.

**If something in front already speaks HTTPS**, such as nginx or a load balancer, leave `COMPOSE_PROFILES` empty and send its traffic to port 3000. Only the machine itself can reach that port, so for a load balancer elsewhere set `WEB_ADDRESS=0.0.0.0` and let your firewall keep everybody else out. What stands in front must **set** `X-Forwarded-For` to the visitor's address or add it at the end, and `TRUSTED_PROXIES` says how many such hops there are. If it is wrong, all visitors share one rate limit, or can fake their way around it.

Without Docker, the same steps are `npm ci`, `npm run setup`, `npm run build` and `npm start`, with `npm run build:worker` and `npm run start:worker` for the worker. They read their settings from the environment, or from `.env.local`.

### Opening to makers first

A shop needs somebody who prints before it needs customers, and this can start without card payments. Leave `PAYMENTS=off` and `SHOW_DEMO=false`. Makers and designers can then join, add their printers and be checked by you, and visitors can look around and see prices. The strip on top says that nobody can order yet, and so does every place where they would pay.

It does need **working email**: a maker can only send a printer for checking after they confirm their address. So set up [Resend](INTEGRATIONS.md) first, on your own domain. When there are makers, connect Stripe and set `PAYMENTS=stripe`. Each maker then sets up their payouts, which they cannot do before.

## The site and the worker on different machines

The worker prices uploads, sends email, offers orders to makers, keeps deadlines and pays people. It runs all the time, so it needs a real machine. The site itself can be somewhere else, as long as both have the same settings, `AUTH_SECRET` included, and the same database and bucket.

On the machine for the worker, start that and the two that make [backups](#backups). It prepares the database first:

```bash
docker compose up --build -d worker backup copies
```

When you update, do the worker's machine first. The old site works with the new database, and not the other way round. A host that puts its own address in front of visitors' needs `TRUSTED_PROXIES` or `VISITOR_ADDRESS_HEADER`, or everybody shares one rate limit. On Netlify the header is `x-nf-client-connection-ip`.

## Before real customers

- [ ] At least one maker is approved and taking work. Until then every page says that nobody is taking print orders yet, and a customer can only ask you to keep looking. The first maker who can do such a job is asked by itself, or the price appears by itself
- [ ] The walk-through in [INTEGRATIONS.md](INTEGRATIONS.md#stripe) passes in Stripe's test mode
- [ ] Your own payouts are set to **manual** in Stripe's live mode. The staff **Money** page shows no warning
- [ ] A real email arrives, and is not in spam
- [ ] Somebody reads the `SUPPORT_EMAIL` mailbox every working day
- [ ] A lawyer has been through [LEGAL-CHECKLIST.md](LEGAL-CHECKLIST.md)
- [ ] You have chosen the commission in `PLATFORM_FEE_BPS`. 10% is a placeholder, and [loses money on small orders](STATUS.md#what-is-left-on-a-small-order)
- [ ] `SHOW_DEMO` is `false`
- [ ] You have put a [copy of the database](#backups) back once, somewhere else, and fetched the copies to another computer
- [ ] At least one maker near your first customers is live, and has printed a real order from start to finish
- [ ] You have printed the 18 original designs. They pass every check a computer can do, but nobody has held one yet

## Updating

Copy the database first:

```bash
docker compose exec backup sh /backup.sh now
```

Get the new code, then:

```bash
docker compose build && docker compose up -d
```

`npm audit` lists four moderate findings. They are one issue in a tool used only while developing, `drizzle-kit`, and nothing of it is in the images. Do not run `npm audit fix --force`: it would swap that tool for a much older one.

The release step runs first, and every part of it is safe to repeat. Orders being priced or emailed carry on, because work waits in the database.

To go back, start the images from before. That works as long as the new version's migrations only added things. Keep to that: stop using a column in one release and drop it in a later one. `0019_rules_the_database_keeps.sql` is the one exception: it drops a column and an empty table, because nobody was running the site yet. So a version from before it does not run on a database from after it.

That migration also checks each row that is there by itself. If one breaks a rule, it stops with the name of the rule and changes nothing. The rules about several rows, such as a refund and its order, only look at what is written from then on.

## Growing

What gives way first is the slicer, not the pages. Measured on one machine with four cores, with the database, the site and the visitors all on it:

| | What it takes | Before it is too much |
| --- | --- | --- |
| Looking around | 13 to 24 ms of server time a page | 1,000 people clicking at the same moment all had their pages. Half of the answers took under 0.02 seconds, the slowest twentieth 0.6 |
| Pages for somebody who has saved, asked for or bought something | 30 to 45 ms a page, because each is made for one person | About 100 pages a second. With 1,000 people at once, of whom 300 were like this and 100 uploaded a file, nothing failed. Half of these pages came within 0.9 seconds and the slowest twentieth took 2.6 to 3.4 |
| Ordering a listed design, from opening it to the order page | About 180 ms of server time | Five new buyers a second is comfortable: each step took under 0.3 seconds, the slowest twentieth aside. Above eight a second a queue builds up. When 1,000 came within 20 seconds, nothing failed, and half of them waited over 14 seconds after pressing **Pay** |
| A price for an uploaded part | About 9 seconds of slicing, three at a time | **About 20 slicer runs a minute.** One price needs one run, and the other makers' prices beside it up to five more. First prices go first |

So a busy hour is about workers. In this order:

- **More slicing:** add workers, each on a machine of its own with `docker compose up --build -d worker`. They share the queue, so nothing needs to be told about them. `WORKER_KINDS=slice.run,model.analyse` makes one that only does the heavy work. Keep at least one with it empty, because that one also keeps time. Each four cores add about 20 runs a minute. When the queue is long people still get their price, only later, and the page keeps looking by itself.
- **More copies of the site on one machine:** nothing to do. The site starts one copy per core, up to four, and shares visitors out between them. `WEB_COPIES` sets another number. Count half a gigabyte for each, and up to 0.9 on a busy day.
- **More site servers:** move files to a bucket first (`STORAGE_DRIVER=s3`), then put a load balancer in front and set `TRUSTED_PROXIES`. Copies on one machine tell each other about every change. Different machines do not, so there a design that was taken down can stay on a list for a few minutes and its page for up to one. Its files and its price close at once everywhere.
- **Database connections:** each copy of the site and each worker uses up to ten, and Postgres allows 100 unless you change it. Eight copies and one worker fit. For more, raise `max_connections` or put a pooler in front. Supabase already has one: its smallest size lets 200 connections in and gives the database 15 at a time.
- **A shared cache such as Redis:** only worth it once there are several site machines. On one machine the site already keeps what everybody sees in memory. When 1,000 people opened the list of designs at the same moment, the database was asked 21 times.
- **A CDN in front:** see the next part. Somebody who only looks around is then no work for the site at all, or nearly.

### A crowd on one day

For a launch or a mention on television. **One server cannot carry 100,000 people at the same moment.** A CDN can, if it may keep the pages, and here it may: whoever only looks around gets no cookie, and the same page as everybody else.

A hundred thousand people who each open a page every half minute are about 3,300 pages a second. What of that reaches your server:

| Who | What the server does | How much to have |
| --- | --- | --- |
| Those who look around, usually nearly all | About 9 pages a second, to renew the CDN's copies, and one small message from each visit that counts it. With 100,000 on the site that was half of one processor. A real CDN has many places that each ask by themselves, and those get a copy from memory | A small server |
| Those who have uploaded, saved or bought something. Their pages are theirs alone, so no CDN may keep them | Draws each one. This machine managed about 70 a second beside the database and the visitors, or 15 to 28 ms of one processor for each | If they are 5 in 100, that is about 170 pages a second: 4 to 6 processors for the site alone. Twice that to be safe |
| Those who upload a part | One to six slicer runs each | 20 runs a minute for every 4 processors. **If 1 in 100 uploads something in the first hour, that is 1,000 parts and at least 50 minutes of one worker.** People see how many are ahead of them and may close the page |
| Those who pay | About 180 ms from opening a design to the order | Five new buyers a second on 4 processors. They go in front of everybody who only looks |

If it is still too much, the site says so. Each copy draws four pages at a time and lets 200 wait. Everybody after that gets a small page that tries again by itself in 10 to 24 seconds.

**CloudFront.** Set these on the behaviour for everything (`*`):

- Cache policy: `UseOriginCacheControlHeaders-QueryStrings`. It [follows our headers and keeps answers apart by address and by cookie](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html)
- Origin request policy: `AllViewer`, or the site cannot tell a page from a part of a page
- Allowed methods: all of them. Compress: on

**Cloudflare.** It [does not keep pages unless told to](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/), and it does not look at cookies by itself. So it needs two [cache rules](https://developers.cloudflare.com/cache/how-to/cache-rules/), in this order:

1. When the address does not start with `/api/`: **Eligible for cache**, with the edge and browser times left to our headers
2. When the cookie contains `fettle`: **Bypass cache**. [Their own example](https://developers.cloudflare.com/cache/how-to/cache-rules/examples/bypass-cache-on-cookie/) shows how. The last rule that fits wins, so this one has to be last. **Without it, somebody who is signed in sees the page of a stranger who is not.** Nobody ever sees somebody else's page: those are never offered to a CDN

**Any CDN:** raise `TRUSTED_PROXIES` by one, or everybody counts as one visitor and is told that they tried too often. Let only the CDN reach the server, or somebody can go around it and claim any address. Do not tell it to keep pages for longer than we say.

**Then look whether it works.** Ask for the same page three times. The third answer should say that it came from the CDN: `x-cache: Hit from cloudfront`, or `cf-cache-status: HIT`.

```bash
for i in 1 2 3; do curl -s -o /dev/null -D - -H "accept-encoding: gzip" https://YOUR-ADDRESS/designs | grep -i -E "cache|^HTTP"; done
```

With a cookie it must never be a hit:

```bash
curl -s -o /dev/null -D - -H "accept-encoding: gzip" -H "cookie: fettle_visitor=3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5c" https://YOUR-ADDRESS/designs | grep -i -E "cache|^HTTP"
```

**Supabase's Free plan is too small for this.** It [holds](https://supabase.com/docs/guides/platform/billing-on-supabase) 1 GB of files, 500 MB of database and 5 GB of traffic a month. One file may have 50 MB there, so twenty big ones fill it. It also has no backups. The first paid plan includes 100 GB, 8 GB and 250 GB.

None of this was tried with a real CDN. It was tried with nginx in its place, on one machine: see [STATUS](STATUS.md#what-was-run).

## Backups

You need three things to start again somewhere else: the database, the files, and `AUTH_SECRET`. **Keep the whole `.env` file in your password manager.** Without the secret, the links in emails already sent stop working.

**The rest is copied by itself**, from the first `docker compose up` on:

| What | How often | Where | Kept |
| --- | --- | --- | --- |
| The database | Every night after midnight, Sydney's winter time. Each copy is read back to the end before it counts | The `backups` volume on your server | 14 days |
| The files in the bucket, wherever it is. No plan at Supabase backs them up | Every six hours, only what is new | The `copies` volume on your server, which needs as much room as the bucket holds | Up to 14 days after somebody deletes them |

When a copy of either kind does not come, `SUPPORT_EMAIL` gets an email, at most one a day, and `docker compose ps` shows `backup` as unhealthy. The [paid plans at Supabase](https://supabase.com/docs/guides/platform/backups) also keep a week of the database themselves. The Free plan keeps nothing, so there these copies are the only ones.

**Once a week, fetch the copies to a computer that is not the server.** If the site has a database of its own, or keeps its files with `STORAGE_DRIVER=local`, this is not optional: everything is then on one disk, and that disk can break. Run it on your own computer, with your server's address and folder in it:

```bash
ssh you@your.server "cd fettle && docker compose exec -T backup tar -C /backups -cf - ." > fettle-databases.tar
```

Files that are kept on the server's own disk are not copied by itself. This fetches them:

```bash
ssh you@your.server "cd fettle && docker compose exec -T worker tar -C /files -cf - ." > fettle-files.tar
```

These copies hold names and street addresses. Keep them where only you can open them, and delete the old ones: the privacy page says that a copy is gone after 14 days.

### Putting the database back

Everything that happened after the copy is lost. First look whether you can mend what is wrong instead.

1. Stop the site, and make a copy of how things are now:

   ```bash
   docker compose stop web worker copies && docker compose exec backup sh /backup.sh now
   ```

2. Choose a copy:

   ```bash
   docker compose exec backup ls -lh /backups
   ```

3. Put it back. It goes in as a whole or, if anything is wrong with it, not at all:

   ```bash
   docker compose exec backup sh /backup.sh restore fettle-2027-01-31.dump
   ```

4. Start again. The release step brings an older copy up to date and shuts Supabase's public address for it:

   ```bash
   docker compose up -d
   ```

5. Compare the last orders with the payments in Stripe. Somebody who paid after the copy was made is only there now. Whoever deleted their account since is back as well, so delete it again. The emails `account-closed` in Resend say who.

**Try this before you need it.** For a database of its own, make an empty one beside the real one and put a copy in it. The real one stays as it is:

```bash
docker compose exec db createdb -U postgres -O fettle fettle_try
```

```bash
docker compose exec backup sh -c 'DATABASE_URL="${DATABASE_URL%/fettle}/fettle_try" sh /backup.sh restore fettle-2027-01-31.dump'
```

At Supabase, make a second, empty project instead, and put its address in place of the one in quotes.

**A file from the bucket** is in the `copies` container under the same name as in the bucket. This takes all of them out, and any S3 program puts them back:

```bash
docker compose cp copies:/copies ./files-from-the-copies
```

## Is it healthy?

| Ask | Good answer |
| --- | --- |
| `GET /api/health` on the site | `200`. It can reach its database |
| `GET /api/health/worker` on the site | `200`. Nothing that should start within seconds has waited more than ten minutes. `503` means that the worker has stopped or cannot keep up, or that the database is away |
| `GET :3001/` on the worker | `200`. It has read its queue in the last ten minutes |
| The first staff page | Nothing overdue. It lists everything that needs a person, and how long the oldest has waited |

**Point an uptime checker at the first two, and have it reach you by text message or by an email of its own.** The worker sends all our emails, so when it stops, no email from the site can tell you. A load balancer should look only at the first: a stopped worker is no reason to take the site away. Compose does not open the worker's port to the outside, so on the machine itself `docker compose ps` says whether each part is healthy. The app's own log lines are one line of JSON each, without email addresses or keys. Next.js prints its own in plain text.

## When something is wrong

| What you see | Likely reason | What to do |
| --- | --- | --- |
| Prices stay on "Working out your price" | No worker is running, or it has too much to do | Check the worker's health and **System → Everything the worker does**. Add a worker |
| "Background tasks nobody is doing" on the first staff page | The worker has stopped, or has far too much to do. Customers can still pay, but no email, offer to a maker or payment goes out | `docker compose ps` and `docker compose logs worker` on the server. Start it again, and it catches up by itself |
| Somebody mentions a code like E-7K3M9Q | Something broke on our side while they used the site | Search the site's log for the code. That line says what happened |
| Every part needs a price by hand | No slicer profiles, or no live printer that suits | **System** says how many profiles there are. If none, run the release step again |
| An email says Stripe's messages are not reaching us, or one could not be handled | The address or a secret in Stripe is wrong. Orders are still marked paid, because the site asks Stripe itself, but slower. Refunds, disputes and payouts that change in Stripe are not noticed | Stripe's dashboard shows failed deliveries, and **System** shows any we refused. Usually a wrong `STRIPE_WEBHOOK_SECRETS`. Fix it and have Stripe send them again |
| Somebody who paid is told to wait | The worker is stopped, or Stripe is not answering | Check the worker. The order catches up by itself |
| "Our records do not agree" on **Money** | Money moved in Stripe that the site did not start | Each line says what it found. If a refund there does not match one order, there is no button for it yet: sort it out with the customer, and refund from the order's page next time |
| No maker takes an order | Nobody suitable is free, or nobody will do it for what was paid | The order's staff page says which. The site keeps looking every hour and the customer can have their money back at any time. **Find another maker** starts the search again at once, or refund it. An order that ran out of makers is on the first staff page at once, one that is still asking after two days |
| A payment to a maker failed | Our Stripe balance is too low, or their Stripe account has a problem. **Money** shows Stripe's reason | Fix the reason. The site tries every hour for two weeks, and **Try again now** does it at once. It cannot pay twice |
| A refund did not go through | Stripe refused it, or the customer's bank sent it back, sometimes weeks later | Press **Send it again**. If it fails again, look in Stripe that it really did not go out, ask the customer how to pay them, do that, then press **They got it another way**. The maker waits until this is settled |
| "Money to take back" on **Money** | A customer was refunded after the maker was paid, and the maker's Stripe balance is empty | Nothing at first: it is tried every hour, and their next sale fills the balance. If they have stopped selling, write to them |
| "Stripe holds less than we owe" | The balance went to your bank, or a dispute took money out | Set payouts to **manual** in Stripe and leave new sales where they are. Payments and refunds catch up by themselves |
| An order was paid for months ago and is still open | Somebody stopped halfway | Finish it or refund it. Stripe lets an Australian business hold customers' money for [90 days](https://docs.stripe.com/connect/account-balances) |
| The database was restarted, or dropped out for a moment | Updates, or a move to another machine | Nothing. The site and the worker connect again by themselves within about a second. Background work that was cut off in the middle starts again after 15 minutes |
| "Something broke on our side" wherever people, prices or orders are shown, while the terms and the menu still work | The site cannot reach its database. `GET /api/health` answers `503` | See that the database runs, and that `DATABASE_URL` is right. Nothing has to be restarted afterwards |
| Emails say "held" | Resend is not connected | Connect it, then send the ones that still matter from **System** |
| "We cannot take any more files right now", and an email that the disk is nearly full | Less than 1 GB is free on the server's disk. The database needs the rest | Free some space or get a bigger disk |
| "A lot of prints went to the payment page from your internet connection" | Payment pages that nobody paid hold makers' places, so one address may hold 60 at once | Nothing: it ends after ten minutes. If a whole school orders at once, raise `placesAtOnce` in `src/config.ts` |
| People are told they tried too often, all at once | The site thinks they are one person | Check `TRUSTED_PROXIES` and the proxy's `X-Forwarded-For`, or `VISITOR_ADDRESS_HEADER` if you set it |
| Every page says "not open yet" | A setting is missing | The page names it. Set it where the site runs, then deploy again |
| Big files and the 3D view do not open, small ones do | The bucket does not allow browsers to fetch files | Its CORS rule needs `GET` as well |
| An email says that the backups need somebody, or `backup` is unhealthy | The database was away in the night, the disk is nearly full, or the file store does not answer | `docker compose logs backup copies` says which. It tries again by itself, the database every ten minutes and the files every six hours |
| "Not open yet" on every page, with "APP_URL with https://" on it | Without HTTPS, anybody on the way can read passwords | Set `COMPOSE_PROFILES=https` and an `https://` address, then build again |
| "self-signed certificate in certificate chain" in the log | The database signs with a certificate of its own | Download it from your provider and add `sslrootcert=/path/to/it.crt` to `DATABASE_URL` |
| Uploads stop with "interrupted" | The bucket does not allow browsers to send files | Its CORS rule, in [INTEGRATIONS.md](INTEGRATIONS.md#file-storage) |

Refund from the order's staff page, never from Stripe. That way the maker's share comes back too.

## Taking something down

**A design.** Take it down under **Designs**, or from the report. Its files close and nobody can order it, not even with a price they already have. Two things are left for you:

- **Orders that were already paid for carry on.** Before you confirm, the site says how many are still to be posted. Under **Designs → Not listed** there is a link to them. If they must not be printed, refund each one from its page.
- **Copies.** A browser may show a picture it already has for up to an hour. If you use a CDN, clear the address there. A maker who downloaded the file to print it still has it, so write to them.

**A maker or a designer.** Suspend them under **People**. What happens at once:

- Their page and pictures disappear, and they can open customers' files only for work they have already taken on.
- A maker's unanswered jobs go to somebody else, and prices they gave by hand can no longer be paid.
- A designer's quotes can no longer be accepted. Customers who were about to pay them find the payment page closed, and money that still arrives goes back by itself. If nobody else is looking at a brief, its customer is told to ask somebody else.

What they have already taken on they still finish. If they should not, settle each order from its page.

## When someone asks about their data

Most people never have to ask. Under **Settings** they download everything we hold and delete their account themselves. The rest write to you, and the privacy page promises to confirm within ten working days and to answer within 30. Make sure the request comes from the address it is about. If somebody asks for another person, ask that person whether they agree.

**What do you hold about me?** Somebody with an account can download it. For a guest, find them under **People**. Their page lists their orders, and each order page shows the rest.

**Delete everything.** For a guest, or somebody who cannot sign in. This first shows what it would do:

```bash
docker compose exec worker node dist/close-account.js person@example.com
```

Add `--yes` to do it. There is no way back. It refuses while an order, refund, bank dispute or payment to them is open. Amounts, dates and order codes stay, because tax records have to be kept for five years, and so do the business name and ABN of someone you paid. The same goes for the name and ABN of a maker or designer you suspended: when somebody joins again under either, **Checks** says so. Tell the person that.

**I never gave you an email.** Then there is nothing to find them by. Somebody who only asked for a price or sent a brief is known by a cookie in their browser. Under **Your things** they can delete a price with its file, take back a brief, and clear the list. What is left is deleted once it has been quiet for 60 days.

**It is about a child.** The site is for adults, so delete it with the command above. Do not wait for an order to finish: refund it first.

If they paid for something in the last few months, think before you wipe their address: a bank can still ask you to prove it was delivered.

The [copies](#backups) made before still have their details for up to 14 days. Stripe and Resend keep records of their own.

## When a print hurts somebody

A customer who picks "It hurt somebody, or could have" sets off an email to `SUPPORT_EMAIL`. The same goes for anything you hear another way: a message, a review, a phone call, a maker.

**You have two days.** Whoever supplies a product has to [tell the ACCC](https://www.productsafety.gov.au/business/make-a-mandatory-report/when-you-must-report-an-incident) within two days of anybody in the business learning that it may have caused a death, a serious injury or a serious illness. It does not matter whether you agree that the print caused it. Whether that duty is yours, the maker's or both is a question for your lawyer. Until you know, report.

1. Make the report on the ACCC's site.
2. Ask the customer to stop using the print and to keep it. Ask for photos.
3. If the design is listed here, take it down under **Designs**, and find the other orders of it under **Orders**.
4. Tell the maker, and tell your insurer before you admit anything.

## When personal details get out

For example: a password to the database on a public page, a stolen laptop, a letter with somebody else's address.

1. **Close the hole.** Change what was exposed: the database password and the S3 key in Supabase, `AUTH_SECRET` (this signs everybody out and stops old email links), the keys at Stripe and Resend.
2. **Write down** what happened, when, whose details and which ones. Look at Supabase's logs before they run out.
3. **Decide whether it could seriously harm anybody.** If the Privacy Act covers you, you have [30 days at most](https://www.oaic.gov.au/privacy/notifiable-data-breaches/preventing-preparing-for-and-responding-to-data-breaches/data-breach-preparation-and-response/part-4-notifiable-data-breach-ndb-scheme) to find out. If it could, tell the Office of the Australian Information Commissioner and the people it is about as soon as you can. The privacy page promises this whether or not the law makes you.
4. Tell people what got out, what they should do, and what you did. Leave out guesses.

## When a file or a message is against the law

Take it down first. **Do not download it, copy it or send it to anybody**, because having it can be a crime in itself.

- **Sexual material with a child, or that looks like one:** report it to the [Australian Centre to Counter Child Exploitation](https://www.accce.gov.au/report) and to [eSafety](https://www.esafety.gov.au/report). If a child is in danger now, call 000.
- **A gun, a part of one, or a file for one:** tell the police where the person is, or the [Australian Federal Police](https://www.afp.gov.au). New South Wales, Tasmania and South Australia punish having such a file. Ask your lawyer what to do with the copy on the server before you touch it.
- **Hate symbols, threats, terrorism:** the police.

Suspend the person under **People**. Write down what you saw, when, and whom you told.

## Twice a year: the tax office

Under **Money**, at the bottom, an administrator downloads what each maker and designer was paid per quarter. Reports for July to December are due by 31 January, and those for January to June by 31 July. Work done for somebody, such as drawing a design, looks like it has to be reported. Selling goods does not, so prints may be left out. **Let your accountant decide that**, once, and do the same each time. Date of birth and bank details are at Stripe, not here.

## When somebody cannot get into their account

**They forgot the password.** They can choose a new one from the sign-in page. It goes by email.

**They cannot read the old mailbox any more.** Somebody who can still sign in changes their email under **Settings**. For somebody who cannot, send the link yourself:

```bash
docker compose exec worker node dist/move-account.js old@example.com new@example.com
```

Nothing changes until they press the button behind that link. Then they choose a new password from the sign-in page. Make sure first that it is really them, because whoever holds the email holds the account. Ask what they ordered, when, and where it went.

**Somebody else got in.** When the email of an account changes, the old address is told and asked to answer if it was not them. Look for that address under **People**: the search also knows the ones people used before, and shows which account it is now. Send a link to the old address with the same command, and have them choose a new password at once. That signs everybody else out.

## Students

Designers who say they study give a school email that ends in `.edu.au`, and are listed first once they have pressed the button in the message sent there. It has to be done again every year. The site reminds them two weeks before, and lists them with everybody else if they do not answer.

- **It proves a mailbox, not enrolment.** Staff and former students can have such an address too. If you find out that somebody is not studying, ask them to change it on their page. If they do not, suspend them.
- **Their school uses another ending.** Check it yourself, then set `school_email` and `school_confirmed_at` on their row in `designers`. There is no button for it.
- **Every July,** Fair Work raises the minimum wage. Put the new casual rate and its end date in `CASUAL_WAGE` in `src/config.ts`. If you forget, the site stops showing the old one by itself.

## Changing things

| To change | Look in |
| --- | --- |
| The name, how long prices last, when orders finish by themselves | `src/config.ts`. After a new name, make [the icons and the sharing picture](DESIGN.md#making-the-pictures-again) again |
| The commission, how long makers have to answer | `.env` |
| Printer models and what they can do | `db/reference/printers.ts`. Every fact there has a source and a date. Then `npm run setup` |
| Plastics, categories, licences, where designs come from | `db/reference/catalogue.ts`. Then `npm run setup` |
| The words in emails | `src/server/email/outbox.ts` |
| Colours, type and spacing | `src/app/globals.css`, explained in [DESIGN.md](DESIGN.md) |
| What people can be into, and the mats they can pick | `src/lib/hobbies.ts` and `src/lib/mats.ts`. One you take out disappears from every page, and nobody's profile breaks |
| Tables | `src/server/db/schema.ts`, then `npm run db:generate` |

## Tests

```bash
npm run lint && npm run typecheck && npm test
```

```bash
npm run test:integration
```

```bash
npm run e2e
```

The first needs nothing. The second needs Postgres on this machine and OrcaSlicer in `/opt/orcaslicer`: it prices real files with the real slicer, against a stand-in for Stripe. Each different part goes through the slicer once in a run, and tests that need the same part again get that same answer. The third builds the site and walks every journey in a browser on a desktop, and what a small screen can break on a phone as well. Its first run prepares a database with sample orders, which takes several minutes. Later runs reuse it.

Both make databases named `fettle_test*` and `fettle_e2e*`, and never delete them. `dropdb NAME` removes one.
