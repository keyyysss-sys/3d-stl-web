# Where things stand

30 December 2026, for the owner.

**The marketplace works from start to finish with pretend payments. It has never touched a real card, a real inbox or a real customer.** Two of the thirteen things the brief wanted proven, H and I, ask for Stripe's test mode. That needs your own Stripe account, so those two are only half done.

## The thirteen things that "must actually work"

"Works" means a test walks through it in a real browser, and through what a small screen can break on a phone-sized one as well, against the finished build with the real slicer. Anybody can run them again with `npm run e2e`.

| | What the brief asked for | Result |
| --- | --- | --- |
| A | Browse a permitted design and order it | **Works.** A visitor without an account buys one of our own designs |
| B | Upload an STL, get a price that can be defended or one from a person | **Works.** OrcaSlicer slices the file with the profile of the chosen maker's printer, and the price keeps a link to that run. If it cannot, makers nearby are asked for a price, three at a time until somebody gives one, and the customer can pay it |
| C | Find and pick a nearby printer that can do the job | **Works.** The nearest one that can make the part is already chosen. The customer can change it, and sees for each maker how far away they are, how long the print takes, when it is posted and what the postage is |
| D | A maker who is not available | **Works.** When a maker says no, does not answer, pauses or is suspended, the next one is asked and the customer is told. If nobody is left, the customer waits or has their money back |
| E | Ask for a custom design | **Works.** Photos, sizes, what broke, budget and how urgent. Suitable designers are suggested, students first. It needs a first name, and an email only when somebody is hired. If nobody the customer asked can take it, they are told and can ask others without writing it again |
| F | A designer quotes and delivers | **Works.** Quote, payment, files, a request for changes, approval |
| G | The finished design goes to a printer | **Works.** "Print this" opens a price with the approved file in it |
| H | A maker joins and is paid through Stripe Connect in test mode | **Half.** Joining, checking, listing and earnings work. The part inside Stripe ran only against a stand-in on this machine |
| I | A customer pays through Stripe in test mode | **Half.** The same reason |
| J | Postage shown by itself | **Works.** It has its own line from the first price to the receipt |
| K | Makers can pause printers | **Works.** One printer or everything. Jobs they had not answered move on |
| L | Reviews only after a finished order | **Works.** One per order, from the person who paid. The database refuses anything else |
| M | Staff run the marketplace | **Works.** Checking makers, printers and designers, listing designs, orders, refunds, problems, disputes, reviews, people. Support staff cannot move money |

## What was run

| | Result |
| --- | --- |
| Rules, money, dates, access, every order step, Stripe's messages, email, postage prices, file storage, the real slicer | 582 tests pass, in about 50 seconds |
| 125 rows that must never exist, such as a refund larger than the order, written straight into the database past the site | All 125 are refused. On the version before, a database from an earlier test run took 77 of them, refused 37, and had nothing to try the other 11 on. See [ARCHITECTURE](ARCHITECTURE.md#what-the-database-refuses) |
| The journeys above and every page, in Chrome's engine | 53 walks pass. The phone walks what a small screen can break: 15 of the 53. One walk runs the site without its database, and others cut the connection while somebody is sending something |
| How far a page moves while it loads, on 16 pages, three widths, a fast and a slow connection | At most 0.08, where 0.1 is the limit for a good page. It was up to 1.0 |
| How often the database is asked for the bag, a maker's page and the staff checks | The same number of times for 10 and 20 things: 15, 5 and 17. The bag needed 180 and 350 |
| 51 of these walks on Supabase's own programs, on our machine: its database behind a connection pooler, and its file storage | All 51 pass. A server that only pretends to be Supabase is refused |
| Thirteen pages at two sizes, and a whole purchase of an uploaded file, in Firefox and in the engine Safari uses | No faults. This was Firefox 162 and WebKit, both on Linux and by hand, and is not part of the tests you can run |
| Accessibility, checked by a program on every page | No failures. Nobody has listened to it with a screen reader yet |
| The Docker images as they are now | Built, started the way the [runbook](RUNBOOK.md#the-first-deploy) says on Supabase's own programs, then somebody signed up, sent a file, downloaded what we hold and deleted their account. No faults. Built again on 28 December without any special rights on the machine: both start, the worker slices a part, and it refuses the 17 MB one [below](#what-was-attacked). Earlier versions also took two whole orders and a crowd of 100 with four copies of the site, a backup made and restored, and HTTPS in front |
| The same on 30 December with a database of its own, from exactly the files that are in git | One command, and database, site, worker, backup and copies were all healthy, with the first copy of the database there within seconds. Then the accounts were deleted from the database and put back with the commands in the [runbook](RUNBOOK.md#putting-the-database-back): every table has as many rows as before, and the account is there again |
| Many people looking around at once, four copies of the site on one four-core machine that also ran the visitors | 10, 100 and 1,000 people, each opening the same four pages: 68,000 requests at the most, and none failed. With 1,000, half of the answers came within 0.02 seconds and the slowest twentieth took 0.6 or more. The version before was still not done after 280 seconds |
| A mixed crowd of 10, 100 and 1,000: six in ten look around, three have done something here before, one uploads a 3D file | 4,000 requests with 1,000 people, and none failed. What slows down first is a page made for one person: half of them within 0.9 seconds, the slowest twentieth 2.6 to 3.4 |
| 100,000 people at the same time, each opening a page about every half minute, through a stand-in for a CDN (nginx) on the same machine | 100,200 connections open at once, 202,572 answers in 72 seconds, none failed. Half came within 2 ms, 99 in 100 within 0.1 seconds. Our two copies were asked for 610 pages, and counted 24,149 visits. Of these people 1 in 100 had a bag, and those pages we had to draw ourselves |
| The same with 5 in 100 who have a bag, which is more than one machine can draw | Whoever only looked around got every page. Of the 7,160 pages for people with a bag, 4,428 were the one that says we are too busy and tries again. The version before gave nobody anything once 1,500 people reloaded without pause: not one page in 15 seconds, and 1.6 GB of memory for each copy |
| Slow phone, slow connection: what the first visit downloads | Home 428 KB, from 533. A design 313 KB, from 644. Designs 352, from 484. Makers 395, from 497. The biggest picture on the home page is there after about 1.8 seconds, from 2.8 |
| A crowd ordering the same print, on the same machine: open it, get a price, give an address, pay with test payments | 100 people for the 39 jobs our demo makers have room for: 39 orders, every maker exactly full, and nobody else paid. Before, 25 of 48 people who paid were left without a maker. Five new buyers every second for 40 seconds: each step within 0.3 seconds for all but the slowest twentieth. 1,000 buyers within 20 seconds: nothing failed and no maker got too much, but half of the presses on **Pay** took over 14 seconds |
| What one visit costs the server | 51 to 96 ms for four pages, from 521 to 571. Somebody who has already saved or asked for something costs 105 to 129 |
| A database as it would be after 100,000 people: that many accounts, uploads and prices, 40,000 orders | Every page answers within 0.35 seconds, and all but three of them, the first one opened and two for staff, within 0.13. The number of unread messages, which is on every page of an account, read every conversation on the site. It now takes 2.5 ms instead of 270 |
| Twenty people sending a 100 MB file at once | The site used 411 MB at the most. Six used 1,619 MB before |
| The first day, with nobody signed up yet | The site says so on every page, and lets customers wait for the first maker |

## What was attacked

On 27, 28 and 30 December the site was attacked on this machine, first the way a stranger could, then as somebody with an account, a workshop or a job on the staff. No site is safe from every attack, and nobody outside has looked at this one. These are the holes that were found, what they did, and what happens now. Each has a test.

The first round, by strangers:

| The attack | Before | Now |
| --- | --- | --- |
| Two pictures of 3 KB each that unpack to gigabytes | The site used 2,966 MB of memory | Refused, 194 MB |
| A 400 MB message to the address where Stripe writes | Read to the end, 1,943 MB of memory | Cut off after 6 MB |
| 100 MB sent for a file that was said to be 684 bytes | All of it kept on the disk | Refused, nothing kept |
| Somebody makes an account with your address, and you press "Confirm" in the email out of habit | Your past orders and address were in their account | The link works only for whoever is signed in to that account |
| Wrong passwords for your account from somewhere else | You were locked out after 10 | You get in. Only they are stopped |
| A sign-in link that ends on another site | It went there | It stays here |
| Two designers hired at the same moment | One was paid, the other did the work | The second payment page is refused |
| A maker who orders from themselves and reviews it | Five stars from their own hand | Refused when the account or the email is theirs |
| A checked maker who changes their name to a bank's, or to ours | Nobody noticed | Ours is refused, and every change is in the staff log |
| Payment pages opened and never paid | One browser could hold 800 places for ten minutes at a time. The demo makers have 39 between them | 60 for one internet address |
| A suburb cookie with 15 KB of commas | 0.4 seconds of a processor for every page | Nothing you could measure |
| A new cookie for each request | Reports for staff to read, saved things and counted visits had no limit | Limited by internet address too |
| Our emails used to write to strangers, with a link in the title | Sent | The link is taken apart, and one address gets 40 a day at most |

The second round, mostly by people with an account:

| The attack | Before | Now |
| --- | --- | --- |
| **A 17 MB part made so that slicing it takes all the memory there is** | The slicer took 12.9 GB until Linux killed it. On your server that can take the site and the worker down as well, and anybody could send it, without an account | Stopped at 2.5 GB after 5 seconds. A person gives the price |
| One part asked for in every setting there is | Up to three minutes of slicer for each, with everybody else waiting behind it | After 15 minutes in an hour, everybody else goes first |
| A workshop or a designer called "FettIe" with a capital i, or with a Russian letter in it | Taken. Nothing at all was checked for the names of people | Refused, for people as well |
| A web address in a brief or a message | It was a link in our own email to the designer or the customer | Taken apart in every email that carries words of a stranger |
| A suspended maker deletes their account and joins again | Nothing told staff | The name and ABN are kept, and **Checks** warns |
| Setting up a bank account under an email that was never confirmed | Allowed | Confirm the email first |
| 60 changes of one quote | 39 emails to the customer, which used up what we send one address in a day. Their real news then waited | 10 a day for each quote |
| A file far bigger than was said, sent straight to a bucket (Supabase, AWS) | Kept until it was looked at | The bucket refuses it |
| One request that says a file has 20 GB | Nobody at that internet address could upload for an hour | Refused, and it counts for nothing |
| A name that a spreadsheet runs as a formula, in the tax list | Six ways of writing it got through | None of them does |
| Another website makes an administrator's browser fetch the tax list | It was made and sent to that browser. The other site could not read it | Refused |
| Sending us a file that somebody else has already sent | It told them the title of a design that was still being checked | It says only that we have it |

The third round, on 30 December, went through 16 points one after the other: keys, passwords in the code, the staff pages, signing in, other people's data, every form, bots, HTTPS, stored passwords, the database, backups, debug mode, error messages, packages, unused code. Seven of them held as they were. These are what was wrong with the others:

| What was wrong | Before | Now |
| --- | --- | --- |
| Nothing made a backup | The runbook had commands for you to run every day | The database is copied every night and the files every six hours. An email says when one did not come. A copy was put back over a destroyed database: 59 tables and 22,695 rows, all the same |
| A database of its own beside the site gave the site every power there is | Whoever found a hole in the site could run programs on the database's machine and read its files | The site owns its own tables and nothing else. Both are refused |
| `1234567890` and `password123` as a password | Taken | Refused, with some 2,200 others that people use most |
| The site on an address without HTTPS, or with a secret that stands in this public code | It opened | Every page says "not open yet" and names the setting |
| Saving or reporting something that was taken down | "Something went wrong on our side", and an error in the log each time | "We could not find that any more" |
| A designer who sends a quote twice at the same moment | An error for one of them | One after the other |
| The same price changed in many tabs at once | "Something went wrong on our side" for some of them | "This price is changing in another tab right now" |
| Pressing "Save for later" and leaving the page at once | The button said "Saved" straight away, and it could be lost | It says "Saving" until we have it |
| The page of our widest design on a phone | Wider than the screen, with the text cut off at the right | It fits, down to 320 pixels |
| A web address with a broken character in it | A bare "Internal Server Error" | "This web address is not complete" |

In the second round these turned out to be plain faults, and are mended: a password with a space at its end could not be changed or used to delete the account, an order could reach a maker in the moment they deleted their account, a damaged cookie broke the private links in our emails, and saving postage prices again and again left old rows behind.

None of these let anybody read somebody else's files, take their money or get into their account.

Ten people, from a stranger to an administrator, were also sent to every private page of a finished build, four ways each, and to all 224 stored files. Every private detail in the database carried a mark first. Nobody saw a mark of somebody else's.

What was tried and did not work, before or after: opening somebody else's files, orders, briefs and staff pages, posting from another website, reading files off the server, making the site fetch other addresses, and leaving a poisoned page behind for the next visitor.

What is still open:

- **A flood from many addresses at once.** The limits stop one address, not ten thousand. That takes a service in front, such as Cloudflare.
- **A maker with a second email** can still order from themselves, pay our commission and review themselves.
- **An administrator signs in with a password only.** A second step, such as a code from a phone, would need a change to the database.
- **GitHub does not watch the code.** Its alerts for leaked keys and for packages with holes are switched off, and only the owner of the repository can switch them on. They cost nothing for a public one.
- **Signing up says when an address already has an account.** Somebody can find out that way who is a member.

## When a part of it stops

Tried on 28 December on a copy of the shop on this machine. Each has a test.

| What goes wrong | Before | Now |
| --- | --- | --- |
| The worker stops. Emails, offers to makers and payments stop with it | Everything said that all was well: 43 jobs had waited five hours, the health check answered `200`, and the staff pages did not mention it | It is the first thing on the staff page. `/api/health/worker` answers `503`, so an uptime checker can call you |
| The file store is broken, or its key is wrong | The customer heard that their upload did not finish, and nothing was in the log | They hear that it is our side, and the log says what the store answered |
| The file store takes a request and never answers | The customer waited. We stopped watching after 40 seconds | They hear within 15 seconds |
| More than 1,000 people in a day leave their payment page | Only 1,000 were forgotten each day. The rest of the names and addresses piled up, past the 60 days we promise | All of them go: 2,000 in 1.6 seconds |
| 3,000 old prices in a shop with 100,000 orders | The daily deletion took too long, was cut off, and deleted nothing at all | All of them go, in 1.5 seconds |
| Something breaks while somebody uses a form | "Something went wrong", and no way to find which line in the log was theirs | The message has a code, and the log has the same one |

## What was not checked

- **Stripe, Resend, Australia Post and a cloud provider's own bucket.** The code is written and tested against stand-ins that check what we send. [INTEGRATIONS](INTEGRATIONS.md) says how to connect each one, and has a walk-through for Stripe that proves H and I.
- **A printed object.** Our 18 designs are watertight, and the slicer took them in all 118 pairs of design and printer that the demo needs. Nobody has printed one. Their pictures are drawn from the slicer's own toolpath and say so.
- **Your Supabase project itself.** Every walk ran on Supabase's own database and storage programs, but on our machine, because its servers could not be reached from where this was built. In your project we only tried the part that shuts the public address, through the dashboard's own door: before it a stranger could read and write, after it nobody could.
- **Many people ordering parts of their own at once.** The crowd above ordered a listed design, whose price is known already. A new file has to go through the slicer, and one four-core machine manages about 20 runs a minute, so a rush means waiting, and more workers are the answer. [RUNBOOK](RUNBOOK.md#growing) has the numbers.
- **Security by somebody else.** Everything under [What was attacked](#what-was-attacked) was done by the same hands that built the site. Have somebody independent try before serious money goes through it.
- **Many people on a real server, and a real CDN.** Every number above comes from one machine that did everything, visitors included. The 100,000 went through nginx in place of a CDN, and asked for pages only, not for the pictures and scripts a CDN also carries. The settings for CloudFront and Cloudflare come from their own documentation, and nobody has tried them: [RUNBOOK](RUNBOOK.md#a-crowd-on-one-day).
- **A real iPhone or Mac.** Safari's engine was tried on Linux, which is close and not the same. Buy something on an iPhone yourself before you open.
- **The law.** Nobody who may give legal advice has looked at this site, so nobody can say that it follows every rule. The terms, privacy and prohibited-items pages are drafts and say so. [LEGAL-CHECKLIST](LEGAL-CHECKLIST.md) lists each rule we found, what the site does about it, and the questions for a lawyer.

## Decisions that are yours

These have a sensible value so that everything works. None of them is a recommendation.

| Decision | What it does today | Where |
| --- | --- | --- |
| The name | "Fettle". Nobody has searched the trade marks register | `src/config.ts` |
| Where it runs | Nowhere yet. The database and the files are at Supabase. The site and the worker still need a machine with Docker: a few settings and one command, HTTPS included | [RUNBOOK](RUNBOOK.md#the-first-deploy) |
| Your share | 10% of the print or the design, nothing on postage. Stripe's fee comes out of it, and on [small orders](#what-is-left-on-a-small-order) that fee is more than your share | `PLATFORM_FEE_BPS` |
| When the next maker costs more | Nobody is charged more. The customer chooses: wait for somebody who can do it for that, or have all of it back. Small differences in how a price splits come out of your share | `src/server/orders/assign.ts` |
| Which CDN, if you expect a crowd | None. One server cannot carry 100,000 people at once, and a CDN can | [RUNBOOK](RUNBOOK.md#a-crowd-on-one-day) |
| Supabase's plan | Free. It holds 1 GB of files, which is twenty uploads of the largest size it takes | [RUNBOOK](RUNBOOK.md#a-crowd-on-one-day) |
| How long a maker has to answer | 12 hours, then the next one is asked | `MAKER_RESPONSE_HOURS` |
| How long somebody has to give a price | Makers: a day, then three more are asked, up to nine. Designers: 4 days, then the customer is told to ask somebody else. A late answer still counts | `src/config.ts` |
| When makers are paid | When the customer says it arrived, 3 days after delivery, or 5 days after the latest expected arrival | `src/config.ts` |
| Cancelling | Free until printing starts. A paid design project can only be cancelled by staff | The terms, and `src/server/orders/state.ts` |
| Creators whose designs are printed | They are credited, and get no royalty | Needs new code if you want it |
| Who is listed first among designers | Students who confirmed a school email in the last year, then whoever can start soonest, then the best reviewed. The pages say so | `src/server/people/students.ts` and `designers.ts` |
| Who may earn here | People of 18 or older, by their own word | The terms |
| What people can say they are into | Up to five of 18 hobbies from a fixed list, so that everybody means the same thing. Anybody can leave it out | `src/lib/hobbies.ts` |
| When an email is asked for | When somebody pays. Until then they can ask to be told by email, and most will not, so some will never see their quote | `src/ui/way-back.tsx` |
| A brief nobody was hired for | Deleted with its photos once it has been quiet for 60 days | `POLICY.keepUnusedDays` in `src/config.ts` |
| Who gets an order | The nearest who can make it, then the least busy. Ratings and hobbies play no part | `src/server/matching/query.ts` |

### What is left on a small order

Stripe's fee is on everything the customer pays, postage included. Your share is only on the print. This is what is left with $9.90 postage and a card fee of 1.7% + 30c:

| The print | Your 10% | Stripe's fee | Left for you |
| --- | --- | --- | --- |
| $5.00 | $0.50 | $0.55 | **You lose $0.05** |
| $10.00 | $1.00 | $0.64 | $0.36 |
| $30.00 | $3.00 | $0.98 | $2.02 |

Overseas cards cost more, Stripe charges something for each maker's account as well, and it keeps its fee when you refund. The 1.7% comes from other companies' websites, because Stripe's own price page could not be opened here, so [look up yours](https://stripe.com/au/pricing). Then choose: a higher percentage, a smallest order, or a fixed amount on each order. The first is a setting. The other two need a little code. Makers can already set the least they charge for a job, but that protects them and not you.

## Limits worth knowing

- **MakerWorld and Thingiverse are not sources.** MakerWorld's terms bar automated copying and we found no public way in. Thingiverse's API terms bar selling. Creators can list their own work here, with a link back to the original.
- **Nothing scans uploads** for weapons, copied designs or anything else. A maker can flag a file, which stops the job until staff look at it.
- **A checked maker or designer can change what their page says** without a new check. Only a changed name is written down for staff.
- **A maker can keep a copy.** To print a file they have to download it. The site closes it to them when the job ends and asks them to delete their copy, and your terms say so. Nothing can check.
- **Suburb-level addresses.** Suburbs complete as people type. Street addresses rely on the browser's own autofill, because Google's terms do not fit our own map.
- **Some models crash the slicer, or need more than three minutes or 2.5 GB.** Those go to people for a price.
- **A bank dispute covers a whole payment.** If it paid for prints from two makers, one staff decision applies to both.
- **Before posting, cancelling gives everything back.** Part refunds are for after.
- **You carry a refund until the maker's share comes back.** If they were already paid, Stripe can only take it back while there is money in their Stripe balance. The site keeps trying, and **Money** shows what is still out.
- **No tax invoices**, and designers have no place for an ABN yet. Ask the accountant whether you need them.
- **Deleting an account waits** until orders, jobs, refunds and bank disputes are over and the person has been paid.
- **Phone numbers are never asked for.** Makers and customers write to each other on the site.
- **Public holidays** come from a library, so one a government adds late may be missing from delivery dates.

## Where the result differs from the brief

- **Escrow.** The brief said not to invent it. Money waits in your Stripe balance until an order finishes, and the site never calls that escrow.
- **Supabase.** It holds the database and the files. Its accounts and its public API are not used, because the rules live in our own server, where they are tested.
- **Design skills.** Impeccable, Web Design Guidelines and a Stripe skill were not installed where this was built. `frontend-design` and `dataviz` were, and were used.
- **Google's address lookup** was planned and dropped, for the reason above.

## What to do next, in this order

1. **Set up Supabase and put the site on a server with Stripe's test keys** ([RUNBOOK](RUNBOOK.md#the-first-deploy)), and do the walk-through in [INTEGRATIONS](INTEGRATIONS.md#walk-through-it-in-test-mode). That finishes H and I. Set your own Stripe payouts to manual while you are there, or Stripe sends the makers' money to your bank.
2. **Connect email.** Without it nobody can confirm their address, so no maker can go live.
3. **Take the legal checklist to a lawyer.** Some answers may change how payments work, so do it before you spend on marketing.
4. **Settle your share on [small orders](#what-is-left-on-a-small-order).** Most first orders will be small.
5. **Sign up a handful of makers in one city before looking for customers.** The site can show a customer that nobody nearby can help. It cannot fix it.
6. **Print the 18 designs** and photograph them.
