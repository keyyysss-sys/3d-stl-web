# Outside services

Nothing here is connected yet. The code for each service is written and tested against stand-ins; the accounts and keys have to be yours. Leave a setting empty and that part stays off, and the site says so.

| Service | What happens without it | What it needs from you |
| --- | --- | --- |
| [Stripe](#stripe) | Prices show, nobody can pay | An account with Connect, one key, three webhook destinations |
| [Resend](#resend) | Emails are written and held, not sent. **Nobody can confirm their address, so no maker can go live** | An account, a verified domain, one key, one webhook |
| [File storage](#file-storage) | Files stay on the server's own disk | A private bucket. Needed as soon as there is more than one server |
| [Australia Post](#australia-post) | Makers' own postage prices are used | A free key |
| [NASA 3D Resources](#design-libraries) | Works already, no key | Nothing |

Put keys in the environment of the server, never in the code. `.env.example` lists every setting. The staff page **System** shows which are on. It reads the settings only, so "on" does not mean "tested".

## Stripe

**Tested so far:** every call and message below, against a local stand-in written from Stripe's documentation. It checks what we send, signs what it returns, repeats old answers, loses replies, runs out of money and sends refunds back. **Not tested:** Stripe itself. The first job after adding test keys is the walk-through at the end of this section.

How the money moves: the customer pays the marketplace on Stripe's own page. When an order finishes, the maker's share is sent to their Stripe account, and Stripe pays it to their bank. Our commission is what is left, and Stripe's card fee comes out of it. Stripe calls this [separate charges and transfers](https://docs.stripe.com/connect/separate-charges-and-transfers). The marketplace is the seller as far as the bank is concerned, so refunds and disputes land on us first.

Stripe [lists Australia](https://docs.stripe.com/connect/separate-charges-and-transfers) among the countries where this works, for makers and designers who are in Australia too.

> **Your own payouts must be manual.** Left alone, Stripe sends your [whole balance](https://docs.stripe.com/payouts/minimum-balances-for-automatic-payouts) to your bank by itself. Part of it belongs to makers, designers and customers. Once it has gone, nobody can be paid or refunded, and in Australia putting money back in is a [private preview](https://docs.stripe.com/connect/top-ups) you would have to ask for. Step 2 below switches it off.

### Set up

1. Make a Stripe account for the business and turn on **Connect**. Choose the marketplace kind: you collect the money and pay it out. Fill in the [platform profile](https://dashboard.stripe.com/connect/profile), which Stripe has to approve.
2. Open [Settings → Payouts](https://dashboard.stripe.com/settings/payouts) and set your payouts to **manual**. Do it again for live mode. From then on, send yourself only what the staff **Money** page calls "Yours to take out". That page warns you while the setting is wrong, and the site writes to `SUPPORT_EMAIL` about it once a week.
3. In test mode, copy the secret key (`sk_test_…`) into `STRIPE_SECRET_KEY` and set `PAYMENTS=stripe`.
4. Add three webhook destinations under **Developers → Webhooks**. All three use the address `https://YOUR.DOMAIN/api/webhooks/stripe`. They are separate because Stripe does not mix these kinds of message in one destination.

   | | Events from | Payload | Events |
   | --- | --- | --- | --- |
   | 1 | Your account | Snapshot | `checkout.session.completed` `checkout.session.async_payment_succeeded` `checkout.session.async_payment_failed` `checkout.session.expired` `refund.created` `refund.updated` `refund.failed` `charge.dispute.created` `charge.dispute.updated` `charge.dispute.closed` |
   | 2 | Your account | Thin | `v2.core.account[configuration.recipient].capability_status_updated` `v2.core.account[requirements].updated` |
   | 3 | Connected accounts | Snapshot | `payout.created` `payout.updated` `payout.paid` `payout.failed` `payout.canceled` |

5. Each destination has its own signing secret (`whsec_…`). Put all three in `STRIPE_WEBHOOK_SECRETS`, separated by commas.
6. Under payment methods, start with **cards only** (Apple Pay and Google Pay come with them). Others work, but some take days to clear and have their own refund rules.
7. Set your business name, logo and the name on card statements, so customers recognise the charge.
8. Set `SUPPORT_EMAIL` to a mailbox that somebody reads. The site does not start with `PAYMENTS=stripe` without it, because that is where it writes when a payment needs a person.
9. Restart the site and the worker.

These steps come from Stripe's documentation as it was in December 2026. Nobody has followed them in a real account yet, so a label in the dashboard may be called something else.

### Walk through it in test mode

Use any future date and any three digits with these [test cards](https://docs.stripe.com/testing). Start with the first: its money can be used at once, and refunds need that.

1. Order a design with card `4000 0000 0000 0077`. The order must turn from "Waiting for payment" to "Waiting for the maker to accept" by itself.
2. As a maker, open **Earnings → Set up payouts** and finish Stripe's test form. For the bank account use [routing `110000`, account `000123456`](https://docs.stripe.com/connect/testing?accounts-namespace=v2).
3. Accept, print, post, then confirm delivery as the customer. The money must show under **Earnings**, and in Stripe.
4. Refund part of an order from its staff page. Check the customer's refund, and that the maker's transfer went down.
5. Pay with `4000 0000 0000 5126`, refund it, and wait a few minutes. Stripe sends this refund back. The staff **Money** page must say it did not go through, and the order must tell the customer you still owe them.
6. Pay with `4000 0000 0000 0259`, which opens a dispute. It must appear on **Money**, and the maker's pay must wait.
7. Stop the worker, pay for something, start it again. The order must catch up.
8. Compare **Our Stripe balance** on **Money** with Stripe's own figure.

Only then swap in the live key, make three live destinations, and set live payouts to manual. Test and live secrets are different.

### Good to know

- **Refund from the order's staff page, not from Stripe.** Then the maker's share comes back too. If someone does refund in Stripe, the marketplace notices and puts it on the order. It can only do that when the amount fits one order; anything else shows as "Our records do not agree" on **Money**.
- An order is only ever marked paid by a signed message from Stripe, or by asking Stripe directly.
- **Trying again cannot pay twice.** Before it sends money, the site looks in Stripe for its own note about that payment. If Stripe never answered, the next try repeats the same request, and Stripe carries it out once. If Stripe clearly refused, the next try is a new request, because Stripe [repeats its first answer](https://docs.stripe.com/api/idempotent_requests) to an old one.
- **A refund can come back.** For up to [30 days](https://docs.stripe.com/refunds) a bank can return it, for example when the card was closed. The customer is then owed it again, and the maker waits until staff send it again or pay it some other way.
- **Do not sit on an order.** Stripe lets a business in Australia hold customers' money for [90 days](https://docs.stripe.com/connect/account-balances). The first staff page says so when an order is still open 75 days after it was paid.
- **Work out your share on small orders.** Stripe's fee is on everything the customer pays, postage included, and your share is not. See [Decisions that are yours](STATUS.md#decisions-that-are-yours).
- Accounts use Stripe's newer [Accounts v2](https://docs.stripe.com/connect/accounts-v2) with their Express dashboard. Stripe collects identity and bank details. We never see them.
- `PAYMENTS=simulated` is for development. It moves no money, says so on every page, and a production server refuses to start with it.

## Resend

**Tested so far:** what we send, retries, lost answers, held emails and signed delivery reports, against a stand-in that follows [Resend's own API description](https://github.com/resend/resend-openapi). **Not tested:** a real delivery.

1. Make an account at [resend.com](https://resend.com) and add your domain. It gives you DNS records that prove you may send from it. Wait until it says verified.
2. Make a key that can only send, and put it in `RESEND_API_KEY`.
3. Set `EMAIL_FROM` to an address on that domain, such as `"Fettle <orders@your.domain>"`, and `SUPPORT_EMAIL` to a mailbox somebody reads. Replies go there, and so does the warning when a customer disputes a payment.
4. Add a webhook to `https://YOUR.DOMAIN/api/webhooks/resend` with `email.delivered`, `email.bounced`, `email.suppressed`, `email.complained` and `email.failed`. Put its secret in `RESEND_WEBHOOK_SECRET`.
5. Restart the site and the worker, sign up with your own address, and check that the email arrives and is not in spam.

Once the key is set, the payment page also offers a box: "Email me once if I do not finish". It is never ticked in advance, because Australian law wants the person to do it.

Emails written while Resend was off are kept as "held". Staff can send them one by one from **System**, so an old one is never sent by surprise. Links that work like a password are wiped from our copy once sent.

## File storage

`STORAGE_DRIVER=local` keeps files in a folder. It is fine for one machine, as long as the site and the worker share the folder and you back it up.

`STORAGE_DRIVER=s3` works with anything that speaks S3: AWS, Cloudflare R2, Supabase Storage. People's browsers send files straight to the bucket with an address that is good for one file for an hour. They arrive under `incoming/`, and the site moves each one as soon as it has checked it. What somebody leaves there halfway is deleted after about an hour. Files over 4 MB come straight from the bucket too: the site checks that the person may have the file, then sends them to an address that is good for a minute.

**With Supabase:**

1. **Storage → New bucket.** Leave "Public bucket" off. Set its limit to what `MAX_UPLOAD_MB` says. On the Free plan that is 50 MB at most.
2. **Storage → S3:** switch the S3 connection on, and make an access key. The secret is shown once. This key opens every bucket in the project, so keep nothing else in it.
3. Fill in the settings. The page in step 2 shows the endpoint and the region.

   ```bash
   STORAGE_DRIVER=s3
   S3_ENDPOINT=https://PROJECT.storage.supabase.co/storage/v1/s3
   S3_REGION=ap-southeast-2
   S3_BUCKET=files
   ```

4. Upload a file on the site, and open it in 3D.

**With AWS or Cloudflare:**

1. Make a **private** bucket, in Sydney if you can (`ap-southeast-2`).
2. Make a key that can read, write and delete in that bucket only. Fill in the `S3_…` settings. The endpoint is `https://s3.ap-southeast-2.amazonaws.com` for AWS, and `https://ACCOUNT.r2.cloudflarestorage.com` with the region `auto` for Cloudflare.
3. Allow browsers to send and fetch files from your site. This is the CORS rule:

   ```json
   [{ "AllowedOrigins": ["https://YOUR.DOMAIN"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
   ```

4. Upload a file on the site. If it stops at "The upload was interrupted", the CORS rule is the usual reason.

The address we give a browser is signed for one file of one size, so nobody can fill your store with something bigger than they said.

- **Tested so far:** every journey, with the files in Supabase's own storage program running on our machine, and before that in another S3 server. Both check each signature, and both refuse a file of another size than was signed.
- **Not tested:** the storage of your Supabase project itself, AWS or Cloudflare. They could not be reached from where this was built. Upload one small and one big file, and look at both in 3D.

## Australia Post

Set `AUSPOST_API_KEY` to a key from Australia Post's [developer centre](https://developers.auspost.com.au/content/apis/pac/getting-started.html). It is the one for calculating postage, called PAC. Customers then also see live Parcel Post and Express Post prices for that parcel between those two postcodes.

- These are retail counter prices. A business account with Australia Post is cheaper, and needs a different connection.
- If the service is slow or down, the choice disappears for a moment. A price is never guessed.
- The maker gets the postage the customer paid and buys the label. We do not make labels.
- **Tested so far:** the sizes and weight we send, a service that is down, and what the customer sees, against a stand-in that answers the way their public guide describes. **Not tested:** the live service. Check one parcel against the calculator on their site.

Another carrier is one more file like `src/server/delivery/auspost.ts`, offered in `src/server/delivery/shipping.ts`.

## Location

There is no outside map or address service, on purpose.

- Suburbs, postcodes and their middles come from [GeoNames](https://www.geonames.org) (CC BY 4.0), stored in our own database. The map of Australia is drawn by us.
- A maker can press "Use where I am now" at their printer, and their own device gives the exact spot. Customers see a point moved 300 to 700 metres.
- Customers are placed by suburb. "Use my location" sends a position rounded to about a kilometre, and only the suburb is kept.

**Do not connect Google's address lookup.** Its [terms](https://cloud.google.com/maps-platform/terms) bar using its results with a map that is not Google's, and ours is not. The free public OpenStreetMap server does not want this kind of use either. If you need street-level lookup later, pick a service whose terms let you **keep** the coordinates **and show them on your own map**. It belongs in `src/server/geo/index.ts`, next to `suburbPoint`, saved with the precision `address`.

## Design libraries

| Source | How it is used | Why |
| --- | --- | --- |
| Our own designs | 18 designs drawn in code in `scripts/originals` | We own them |
| Creators | People upload their own work and choose its licence. Staff check each one | The owner gave permission |
| [NASA 3D Resources](https://github.com/nasa/NASA-3D-Resources) | Brought in from its public repository once a day. Logos left out, no suggestion that NASA endorses us | NASA's [media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/). They cover the United States; how copyright applies elsewhere is a question for the lawyer |
| Thingiverse | Not connected | Its [API terms](https://www.thingiverse.com/legal/api) bar selling or passing on the content |
| MakerWorld | Not connected | Its [terms](https://makerworld.com/en/user-agreement) bar automated copying, and we found no public way in |

The compliant way to get designs from those two is to ask their creators to list here themselves. "Sell your designs" is that page, and it has a field for a link back to the original.

A new source is one adapter with the shape in `src/server/catalogue/sync.ts`: list what there is, and say what each thing's licence is. Scheduling, caching, duplicates, failures and the staff page come with it. Only licences marked as sellable in `db/reference/catalogue.ts` can get a "Print this design" button.

## The slicer

OrcaSlicer 2.5.4 runs in the worker without a window. The Docker image takes it from a pinned community build, and its printer profiles come from the [OrcaSlicer repository](https://github.com/OrcaSlicer/OrcaSlicer) at the matching commit.

- It is licensed under the AGPL. We run it as a separate program, unmodified, and do not copy its profiles into this repository. Have the lawyer confirm that suits you.
- To move to a new version: change the version and commit in `src/server/slicing/manifest.ts` and the image in the `Dockerfile`, run `npm run profiles`, then `npm run test:integration`. Old prices keep the profiles they were made with. New ones use the new.
