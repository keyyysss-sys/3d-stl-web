# Running the marketplace

For whoever keeps the site up. [INTEGRATIONS.md](INTEGRATIONS.md) covers each outside account, [ARCHITECTURE.md](ARCHITECTURE.md) how it works inside.

To look at the marketplace before putting it anywhere, start the demo in the [README](../README.md#see-it-on-your-own-computer). It has its own made-up people and never touches the real one.

## The first deploy

You need a machine that runs Docker, and a domain. Four processor cores and 8 GB of memory are a sensible start: one slicer run took up to 0.9 GB and three cores in our tests, and the worker does two at once. Have at least 20 GB of disk free. On its first day the worker copies NASA's free models, with their pictures, and the first 65 of them took almost half a gigabyte in our test. A full disk stops uploads and prices, so set an alarm on it.

1. Point the domain at the machine, and open ports 80 and 443.

2. Copy the settings and fill them in. `.env.example` explains each one. You need at least `APP_URL`, `AUTH_SECRET`, `POSTGRES_PASSWORD` and `SUPPORT_EMAIL`. Set `COMPOSE_PROFILES=https` as well: it gives the site HTTPS, with a certificate that renews itself.

   ```bash
   cp .env.example .env
   ```

3. Fill in who runs the business under `LEGAL` in `src/config.ts`, and check the name in `BRAND`. Until `reviewed` is true, the legal pages say they are drafts.

4. Build and start. The `release` step prepares the database and lists the original designs, then everything else starts.

   ```bash
   docker compose up --build -d
   ```

5. Sign up on the site, then make yourself the first administrator. `--confirmed` is only needed while email is not connected yet. After this, use **People** on the staff pages.

   ```bash
   docker compose exec worker node dist/grant-role.js you@your.domain admin --confirmed
   ```

6. Open **System** on the staff pages. The slicer line should name OrcaSlicer 2.5.4 and its profiles, and the list of background tasks that gave up should be empty.

**If something in front already speaks HTTPS**, such as nginx or a load balancer, leave `COMPOSE_PROFILES` empty and send its traffic to port 3000. Only the machine itself can reach that port, so for a load balancer elsewhere set `WEB_ADDRESS=0.0.0.0` and let your firewall keep everybody else out. What stands in front must **set** `X-Forwarded-For` to the visitor's address or add it at the end, and `TRUSTED_PROXIES` says how many such hops there are. If it is wrong, all visitors share one rate limit, or can fake their way around it.

Without Docker, the same steps are `npm ci`, `npm run setup`, `npm run build` and `npm start`, with `npm run build:worker` and `npm run start:worker` for the worker. They read their settings from the environment, or from `.env.local`.

### Opening to makers first

A shop needs somebody who prints before it needs customers, and this can start without card payments. Leave `PAYMENTS=off` and `SHOW_DEMO=false`. Makers and designers can then join, add their printers and be checked by you, and visitors can look around and see prices. The strip on top says that nobody can order yet, and so does every place where they would pay.

It does need **working email**: a maker can only send a printer for checking after they confirm their address. So set up [Resend](INTEGRATIONS.md) first, on your own domain. When there are makers, connect Stripe and set `PAYMENTS=stripe`. Each maker then sets up their payouts, which they cannot do before.

## With the site on Netlify

Netlify can build the site and serve its pages. It cannot run the marketplace, because three parts have to live somewhere else:

| Part | Why not on Netlify |
| --- | --- |
| The worker. It prices uploads, sends email, offers orders to makers, keeps deadlines and pays people | It runs all the time, and OrcaSlicer alone is 640 MB. A function there [may be 250 MB at most and stops after 60 seconds](https://docs.netlify.com/build/functions/configuration/), or [15 minutes in the background](https://docs.netlify.com/build/functions/background-functions/) |
| The files | Nothing that a function writes to disk is kept. They need a [bucket](INTEGRATIONS.md#file-storage) |
| The database | Any Postgres 16 will do, as long as the site and the worker can both reach it over the internet. An address that goes through a pooler works |

So you need a machine for the worker either way, and that machine can run everything. **The short way is to leave Netlify out and do [the first deploy](#the-first-deploy) above.** If you want the site on Netlify all the same:

1. Make the database and the bucket.
2. On the machine for the worker, fill in `.env` as above, with that database in `DATABASE_URL` and the `S3_…` settings. Then start the worker by itself. It prepares the database first.

   ```bash
   docker compose -f compose.worker.yaml up --build -d
   ```

3. Give the Netlify project the same settings, `AUTH_SECRET` included, and add `VISITOR_ADDRESS_HEADER=x-nf-client-connection-ip`. Without that one, all visitors share one rate limit. Give them to **production only**: Netlify also builds a copy of the site for every pull request, and with these settings that copy would work on real orders.
4. Deploy again. Until everything the site needs is there, each page says what is missing.
5. Choose where the functions run. [Netlify starts in Ohio](https://docs.netlify.com/build/functions/configuration/). A page asks the database several things in turn, so with the database in Sydney every page would cross the Pacific several times. What people type passes through there too. The privacy page already says that some of the companies we use handle details in the United States.

When you update, do the worker's machine first, because that is what brings the database up to date. The old site works with the new database, and not the other way round. Netlify puts a new version of the site online by itself after every merge, so turn that off or be quick.

What we tried: the build on Netlify, and on one machine the site with its database behind a pooler, its files in a bucket and the worker apart. We have not seen the site take an order on Netlify itself, so buy something there yourself before you open.

## Before real customers

- [ ] At least one maker is approved and taking work. Until then every page says that nobody is taking print orders yet, and a customer can only ask you to keep looking. The first maker who can do such a job is asked by itself, or the price appears by itself
- [ ] The walk-through in [INTEGRATIONS.md](INTEGRATIONS.md#stripe) passes in Stripe's test mode
- [ ] Your own payouts are set to **manual** in Stripe's live mode. The staff **Money** page shows no warning
- [ ] A real email arrives, and is not in spam
- [ ] Somebody reads the `SUPPORT_EMAIL` mailbox every working day
- [ ] A lawyer has been through [LEGAL-CHECKLIST.md](LEGAL-CHECKLIST.md)
- [ ] You have chosen the commission in `PLATFORM_FEE_BPS`. 10% is a placeholder, and [loses money on small orders](STATUS.md#what-is-left-on-a-small-order)
- [ ] `SHOW_DEMO` is `false`
- [ ] You have restored a backup once, somewhere else
- [ ] At least one maker near your first customers is live, and has printed a real order from start to finish
- [ ] You have printed the 18 original designs. They pass every check a computer can do, but nobody has held one yet

## Updating

Take a backup, get the new code, then:

```bash
docker compose build && docker compose up -d
```

`npm audit` lists four moderate findings. They are one issue in a tool used only while developing, `drizzle-kit`, and nothing of it is in the images. Do not run `npm audit fix --force`: it would swap that tool for a much older one.

The release step runs first, and every part of it is safe to repeat. Orders being priced or emailed carry on, because work waits in the database.

To go back, start the images from before. That works as long as the new version's migrations only added things. Keep to that: stop using a column in one release and drop it in a later one.

## Growing

What gives way first is the slicer, not the pages. Measured on one machine with four cores, with the database, the site and the visitors all on it:

| | What it takes | Before it is too much |
| --- | --- | --- |
| Looking around | 13 to 24 ms of server time a page | 1,000 people clicking at the same moment all had their pages. Half of the answers took under 0.02 seconds, the slowest twentieth 0.6 |
| Pages for somebody who has saved, asked for or bought something | 30 to 45 ms a page, because each is made for one person | About 100 pages a second. With 1,000 people at once, of whom 300 were like this and 100 uploaded a file, nothing failed. Half of these pages came within 0.9 seconds and the slowest twentieth took 2.6 to 3.4 |
| Ordering a listed design, from opening it to the order page | About 180 ms of server time | Five new buyers a second is comfortable: each step took under 0.3 seconds, the slowest twentieth aside. Above eight a second a queue builds up. When 1,000 came within 20 seconds, nothing failed, and half of them waited over 14 seconds after pressing **Pay** |
| A price for an uploaded part | About 9 seconds of slicing, three at a time | **About 20 slicer runs a minute.** One price needs one run, and the other makers' prices beside it up to five more. First prices go first |

So a busy hour is about workers. In this order:

- **More slicing:** add workers, each on a machine of its own with `compose.worker.yaml`. They share the queue, so nothing needs to be told about them. `WORKER_KINDS=slice.run,model.analyse` makes one that only does the heavy work. Keep at least one with it empty, because that one also keeps time. Each four cores add about 20 runs a minute. When the queue is long people still get their price, only later, and the page keeps looking by itself.
- **More copies of the site on one machine:** nothing to do. The site starts one copy per core, up to four, and shares visitors out between them. `WEB_COPIES` sets another number. Count half a gigabyte for each, and up to 0.9 on a busy day.
- **More site servers:** move files to a bucket first (`STORAGE_DRIVER=s3`), then put a load balancer in front and set `TRUSTED_PROXIES`. Copies on one machine tell each other about every change. Different machines do not, so there a design that was taken down can stay on a list for a few minutes and its page for up to one. Its files and its price close at once everywhere.
- **Database connections:** each copy of the site and each worker uses up to ten, and Postgres allows 100 unless you change it. Eight copies and one worker fit. For more, raise `max_connections` or put a pooler in front.
- **A shared cache such as Redis:** only worth it once there are several site machines. On one machine the site already keeps what everybody sees in memory. When 1,000 people opened the list of designs at the same moment, the database was asked 21 times.
- **A CDN in front:** let it follow our `Cache-Control` headers and keep the whole address, with everything after the `?`, as the key. Then raise `TRUSTED_PROXIES` by one. Do not tell it to keep pages for longer than we say.

## Backups

Three things, and you need all of them: the database, the files, and `AUTH_SECRET`. The database points at the files, and guest links in emails stop working without the secret.

```bash
docker compose exec -T db pg_dump -U fettle -Fc fettle > fettle-$(date +%F).dump
```

```bash
docker compose exec -T worker tar -C /files -cf - . > fettle-files-$(date +%F).tar
```

Do both every day, one after the other, and keep them on another machine. With a managed database and bucket, turn on point-in-time recovery and versioning instead. A backup also holds people's details, so delete old ones on a schedule.

**Try a restore before you need one.** This puts a copy in a database of its own, next to the real one, and changes nothing else:

```bash
docker compose exec -T db createdb -U fettle fettle_copy
```

```bash
docker compose exec -T db pg_restore -U fettle -d fettle_copy --no-owner < fettle-2027-01-31.dump
```

To use it, on this machine or a new one, change `fettle` at the end of `DATABASE_URL` in `compose.yaml` to `fettle_copy` and run `docker compose up -d`. Files go back with `docker compose exec -T worker tar -C /files -xf - < fettle-files-2027-01-31.tar`.

## Is it healthy?

| Ask | Good answer |
| --- | --- |
| `GET /api/health` on the site | `200`. It can reach its database |
| `GET :3001/` on the worker | `200`. It has done something in the last ten minutes |
| The first staff page | Nothing overdue. It lists everything that needs a person, and how long the oldest has waited |

Point an uptime checker at the first. Compose does not open the worker's port to the outside, so on the machine itself `docker compose ps` says whether each part is healthy. The app's own log lines are one line of JSON each, without email addresses or keys. Next.js prints its own in plain text.

## When something is wrong

| What you see | Likely reason | What to do |
| --- | --- | --- |
| Prices stay on "Working out your price" | No worker is running, or it has too much to do | Check the worker's health and **System → Everything the worker does**. Add a worker |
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

The privacy page promises an answer within 30 days. Make sure the request comes from the address it is about.

**What do you hold about me?** Find them under **People**. Their page lists their orders, and each order page shows the rest.

**Close my account.** This first shows what it would do:

```bash
docker compose exec worker node dist/close-account.js person@example.com
```

Add `--yes` to do it. There is no way back. It refuses while an order, refund or payment to them is open. It also works for guests. Amounts, dates and order codes stay, because tax records have to be kept for five years, and so do the business name and ABN of someone you paid. Tell the person that.

**I never gave you an email.** Then there is nothing to find them by. Somebody who only asked for a price or sent a brief is known by a cookie in their browser. They can take back a brief on its own page, and clear the list under **Your things**. What is left is deleted once it has been quiet for 60 days.

If they paid for something in the last few months, think before you wipe their address: a bank can still ask you to prove it was delivered.

A backup taken before still has their details until it is deleted.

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
