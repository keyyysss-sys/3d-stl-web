# Legal checklist

For whoever runs the business, and the lawyer and accountant who help them. It lists what to decide and what the software does today. **It is not legal advice.**

How far to trust it: on 24 and 27 December 2026 the official pages below could not be opened from the machine this was written on, so the law here comes from search results that quote them. Every link goes to the page to check. What it says about the software was read from the code.

## Which rules, and what the site does

"Applies" is our reading, not a lawyer's.

| Rule | Applies? | What the site does | What is left for you |
| --- | --- | --- | --- |
| [Privacy Act](https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/small-business) (Australia) | Perhaps not yet: most businesses under $3 million a year are exempt | Follows it anyway. Privacy page with everything the law lists, decisions by a program included. Buttons to download everything and to delete the account. Files private, details deleted when no longer needed | Answer requests in 30 days. Tell people about a serious leak: [RUNBOOK](RUNBOOK.md#when-personal-details-get-out) |
| [Children's Online Privacy Code](https://www.oaic.gov.au/privacy/privacy-registers/privacy-codes/childrens-online-privacy-code) (Australia, from 10 December 2027) | Only if the Privacy Act does, and children are likely to use the site | Adults only, said when signing up | Look again before it starts, because students are welcome here and some are under 18 |
| [CCPA](https://oag.ca.gov/privacy/ccpa) (California) | Very likely not. It starts at $26.6 million a year, or the details of 100,000 Californians bought, sold or shared | Gives everybody the same rights anyway: know, copy, correct, delete, no worse treatment, somebody else may ask for you. Nothing is sold or shared for ads, so there is no opt-out to offer | Confirm a request within 10 working days |
| [COPPA](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) (United States, under 13) | Only once you know that a child is using the site | Adults only. Asks nobody's age, and collects nothing to find out | Delete a child's details when you learn of them |
| GDPR (Europe) | Only if you aim the site at people there. It sells in Australia, in dollars | The same buttons and rights. Somebody who only looks around gets no cookie at all, and the [cookies page](../src/app/cookies/page.tsx) lists the four there are. Each is needed for something the person asked for, so there is no banner | Look again before you sell to Europe |
| [Australian Consumer Law](https://www.accc.gov.au/consumers/buying-products-and-services/consumer-rights-and-guarantees) | Yes | Terms keep every guarantee, and a [refunds page](../src/app/refunds/page.tsx) says in plain words when money comes back. Our own 18 designs say that nobody has printed or load-tested them. Delivery is shown beside the price and before paying. Only real buyers can review | Section 1 and 2 below |
| [Unfair trading practices](https://mccullough.com.au/2026/07/03/unfair-trading-practices-laws-australia-2027/) (from 1 July 2027) | Yes | No countdowns, no boxes ticked in advance, no fee that turns up late. Deleting an account takes two clicks and a password | Have the lawyer read the checkout before it starts |
| [Reporting injuries](https://www.productsafety.gov.au/business/make-a-mandatory-report/when-you-must-report-an-incident) within two days | Yes, for whoever supplies the product | "It hurt somebody, or could have" on every order, which emails you at once | Make the report: [RUNBOOK](RUNBOOK.md#when-a-print-hurts-somebody) |
| [Spam Act](https://www.acma.gov.au/dealing-with-spam) | Yes | Only messages about somebody's own orders. The one reminder is asked for and has a link that stops it. Each email says who sent it | Fill in `LEGAL`, or the sender's address is missing |
| [Tax office reporting](https://www.ato.gov.au/businesses-and-organisations/preparing-lodging-and-paying/third-party-reporting/sharing-economy-reporting-regime/what-is-the-serr) | Design work, probably. Prints, probably not, because they are goods | A list of what each person was paid per quarter, under **Money** | Send it in twice a year. Ask the accountant which rows |
| [Online safety codes](https://www.esafety.gov.au/sites/default/files/2026-09/Online-Safety-Codes-and-Standards-Regulatory-Guidance-September2026.pdf) | Probably, because people can upload files and write to each other. We found no exemption for small sites | A list of what is forbidden, a report button on designs and reviews, staff who can take things down and suspend people | Act on reports: [RUNBOOK](RUNBOOK.md#when-a-file-or-a-message-is-against-the-law). Ask whether you need a written risk assessment |
| Files for guns ([NSW](https://www.afp.gov.au/news-centre/media-release/man-charged-nsw-jctt-possessing-plans-firearms), [South Australia](https://www.police.sa.gov.au/services-and-events/firearms-and-weapons/new-legislation-3d-digital-blueprints-for-firearms), Tasmania) | Yes | Forbidden, and a maker can flag one. **Nothing scans for them** | Section 7 below |
| Card security (PCI DSS) | Yes, in its lightest form | People pay on Stripe's own page, so no card number reaches the site | Fill in Stripe's yearly questionnaire |
| [Accessibility](https://humanrights.gov.au/resource-hub/by-resource-type/guidelines-and-standards/guides-and-standards-disability-rights/guidelines-equal-access-digital-goods-and-services) (Disability Discrimination Act) | Yes | Every page is checked by a program in each test run, on a big and a small screen | A program finds only some problems. Have somebody who uses a screen reader try it |

## Fill these in first

Until `reviewed` is `true`, the terms, privacy, refunds, cookies, contact and prohibited pages carry a notice that says "This is a draft".

- [ ] Business name, ABN, postal address, and the state whose law applies: `LEGAL` in `src/config.ts`
- [ ] A mailbox somebody reads: `SUPPORT_EMAIL`. The contact page shows it, and says so while it is missing
- [ ] The name. "Fettle" is a working name and nobody has searched for it. Check [trade marks](https://search.ipaustralia.gov.au/trademarks/search/quick), business names and the domain
- [ ] The commission. 10% is a placeholder: `PLATFORM_FEE_BPS`

## The 20 points somebody asked about

Checked on the running site on 29 December 2026. "By a program" means that the browser walks check it each time.

| Point | How it stands | What it rests on |
| --- | --- | --- |
| Privacy policy, terms, refunds, cookies | There. **Drafts** until `LEGAL` is filled in and a lawyer has read them | `/privacy`, `/terms`, `/refunds`, `/cookies` |
| Asking before setting cookies | Not needed as we read it: somebody who looks around gets none | By a program: a walk through the shop ends with no cookie. Somebody who did everything has the four that `/cookies` lists |
| Agreeing in forms | A line beside the button says what somebody agrees to, with links, wherever they pay, upload, send a brief or join. No box is ticked for them | `src/ui/agree.tsx` |
| Only what is needed | A price needs no name, looking around needs nothing, an email is asked for at the checkout, a phone number never | See [who gives what](#9-privacy) |
| Counting visits | Our own, without a cookie or an address. A browser that says "do not track" is not counted | `src/ui/track.tsx` |
| Things from other sites in our pages | None: all 27 public pages asked only our own address. Stripe's page opens by itself, after pressing **Pay** | By a program |
| Accessibility, contrast, words for pictures, keyboard | No failures by a program on any page. Tried once with a script of our own: 6,141 pieces of text measured for contrast, one mended, and everything that can be pressed is reached with the Tab key on 27 pages and shows where you are | Nobody who depends on a screen reader has tried it |
| Button labels | Read one by one. "Go", "Ask for this", "Read the licence" and "2 people have one" now say what for | |
| Made-up reviews | None in a real shop. Only somebody with a finished order can write one, and the database refuses the rest. The made-up makers of a test shop are marked Demo and stay hidden unless `SHOW_DEMO=true` | A test |
| Claims we cannot prove | 14 of our own 18 designs promised things nobody had tried, such as "will sit in full sun for years". Reworded, and each says that nobody has printed it yet | `scripts/originals/models.ts` |
| Business details | A contact page and a line in the footer. **Empty** until you fill in `LEGAL` and `SUPPORT_EMAIL` | |
| Rights to the pictures | Drawn by us from our own designs, a map we drew from GeoNames places, and four fonts under the Open Font License. No stock photos. Makers' and NASA's pictures name their source | `npm run originals:check`, `scripts/make-map.ts`, `src/app/fonts` |
| Local law, other risks | The table above, and the questions below | A lawyer |

## For the lawyer

### 1. Who is the seller?

The terms say makers and designers do the work and agree with the customer to do it well, and that we run the site, take the payment and help. The customer pays us, and we pay the maker when the order finishes.

- Does the [consumer guarantee](https://www.accc.gov.au/consumers/buying-products-and-services/consumer-rights-and-guarantees) duty sit with the maker, with us, or both? Does our name on the receipt change that?
- Who is the manufacturer of a printed part, if one hurts somebody?

### 2. Are the terms fair to both sides?

Since 9 November 2023 a business can be fined for *using* an unfair term in a standard contract with a consumer or a small business. Makers and designers count as small businesses. See the [ACCC on contracts](https://www.accc.gov.au/business/selling-products-and-services/contracts).

Look hardest at these clauses in `src/app/terms/page.tsx`:

- **Cancelling.** Full refund until printing starts, then none for a change of mind. A customer cannot cancel a paid design project themselves; staff decide
- **When we step in.** We can hold, cancel or refund an order, take down a listing and suspend somebody
- **What we are responsible for**, and **changes to the terms**
- **Reprints.** A maker reprints a bad part at their own cost
- **Lost disputes.** If a bank takes the money back, staff decide whether the maker is still paid

### 3. Holding other people's money

Between payment and the end of an order the money sits in our Stripe balance. The site never calls this escrow, because it is not.

- Do we need a financial services licence, or does an exemption cover us? The rules are [being rewritten](https://treasury.gov.au/policy-topics/banking-and-finance/payments-licensing-reforms). A draft law came out in [March 2026](https://consult.treasury.gov.au/c2026-746108), and one law firm's guide names marketplace platforms among the businesses it covers. We could not find out whether it has passed
- Stripe lists Australia for this way of paying sellers, and lets an Australian business hold customers' money for [90 days](https://docs.stripe.com/connect/account-balances). Its advice is to ask a lawyer about holding money at all. The site points out orders still open after 75 days

### 4. Are makers and designers contractors?

They set their own prices and hours, and can refuse any job. But the site offers them jobs, sets a deadline to answer, and can suspend them.

- Could any be ["employee-like" workers](https://www.fairwork.gov.au/find-help-for/regulated-workers/employee-like-workers) on a digital platform? If so, there are [rules for removing them](https://www.fwc.gov.au/job-loss-or-dismissal/unfair-deactivation-or-termination-regulated-workers/unfair-deactivation)
- What the software does: only an administrator can suspend. They have to give a reason, which the person gets by email and on their page. There is no notice period
- **Students make this question sharper.** One of the four signs is being paid no more than an employee would get for similar work, and students tend to charge little. So the site shows a designer what their price comes to an hour, beside the casual minimum wage. It does not stop a low price. Ask whether it should
- **Never call it a job or employment** in what you write about it. The pages say paid work, and that people work for themselves
- **Student visas** cap paid work at 48 hours a fortnight in term. We could not find an official answer on how work for yourself counts, so the page says to ask Home Affairs. Ask your lawyer as well
- **Students are listed first.** The site says so wherever they are listed, and that it is not a mark of quality. Ask whether treating people differently because they study is a problem anywhere you work

### 5. Who owns a design made for a customer?

The terms say: whatever the quote says. If it says nothing, the designer keeps the copyright and the customer may use, change and print the files for good. Confirm that this works as written, and that the customer's permission survives if the designer's account closes.

### 6. Copies, repairs and listed designs

- Replacing a broken part is a large part of what this site is for. The Designs Act has an [exemption for repairs](https://www8.austlii.edu.au/cgi-bin/viewdoc/au/legis/cth/consol_act/da200391/s72.html) in section 72, but it is about restoring how a product *looks*. Does it cover a part printed by a maker for a customer, or a part inside the product? What about patents, copyright and logos on the part?
- Anyone can report a listed design. Staff look and can hide it. Is that enough, or do we need a formal notice procedure?
- NASA's models are listed under NASA's [media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/), which describe United States law. Is selling prints of them fine here?

### 7. Things nobody may print

The [list](../src/app/prohibited/page.tsx) covers weapons, parts a life depends on, hate symbols, copied brands and more. It says these things about the law. Check each one:

- New South Wales: possessing a digital file for making a firearm is a crime, up to 14 years. The [AFP has charged people](https://www.afp.gov.au/news-centre/media-release/man-charged-nsw-jctt-possessing-plans-firearms). Tasmania has a similar law, and South Australia has one since 19 February 2026. We could not confirm the other states
- Trading in goods with Nazi or listed terrorist symbols is a [federal crime](https://www.ag.gov.au/crime/publications/prohibited-hate-symbols-offences)

Then decide: if somebody uploads a gun file, are **we** in possession of it? Must we report it? Who does that, and how fast? Today a maker can flag a job, which stops it and puts it in front of staff. **Nothing scans files automatically.**

### 8. Product safety

- Toys for children up to 36 months have a [mandatory standard](https://www.productsafety.gov.au/products/babies-kids/toys/baby-toys) about small parts. It applies to anyone who supplies them. The site warns customers about small parts and does not stop them ordering a toy. Is that enough?
- 3D-printed medical devices are [regulated like any other](https://www.tga.gov.au/resources/guidance/understanding-personalised-medical-devices-rules-including-3d-printed-devices). They are on the prohibited list
- Who runs a recall if a listed design turns out to be dangerous? Staff can find every order of a design, but there is no button that emails those customers

### 9. Privacy

The [privacy page](../src/app/privacy/page.tsx) describes what the code does, including which decisions a program makes by itself. Rules about [explaining those decisions](https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information) started on 10 December 2026.

- Does the Privacy Act apply to us yet? Many businesses under $3 million a year are exempt. The page promises to follow it anyway
- Stripe and Resend handle data outside Australia. The database and the files are at Supabase in Sydney, but it is a foreign company. Is one sentence about that enough?
- Who decides whether a data breach has to be reported, and who does it?
- People download and delete their own details under Settings. For everybody else we promise an answer within 30 days. [RUNBOOK.md](RUNBOOK.md#when-someone-asks-about-their-data) says how

### 10. Smaller things

- **Under 18s.** The terms say that only people of 18 or older may have an account, order or earn here, and that a parent can order for somebody younger. Everybody says so when they sign up, and makers and designers again when they send their profile for checking. Nobody asks for proof. The age is our choice, to keep contracts with minors out of it
- **Prices.** A listed price is for one print from the cheapest maker. Beside it the site says what that maker's delivery starts at, and whether collecting is free. Every charge is its own line before payment. Check that against the [ACCC's rules on price displays](https://www.accc.gov.au/consumers/pricing/price-displays), which want unavoidable charges in the total
- **Email.** The site only sends messages about a person's own orders, projects and account. One of them, the reminder about an unfinished order, is probably [marketing](https://www.acma.gov.au/avoid-sending-spam). It goes only to people who ticked a box, once, and has a link that stops it. The email itself records when they asked, and is kept for a year. Every email ends with who sent it, taken from `LEGAL`
- **Reviews.** Only people with a finished order can write one. Staff can hide one, and must record why

## For the accountant

- [ ] **GST on prints.** Makers say whether they are registered. If so, the customer sees how much GST the price includes. The site does **not** issue tax invoices. Who should, and does our receipt need to say more?
- [ ] **GST on our commission,** and what we send makers each month to claim it back
- [ ] **Designers** have nowhere to enter an ABN or GST yet. Add it before one who is registered joins
- [ ] **Reporting to the ATO.** Platforms report what sellers earn [twice a year](https://www.ato.gov.au/businesses-and-organisations/preparing-lodging-and-paying/third-party-reporting/sharing-economy-reporting-regime). It probably applies to design work. An administrator downloads the list under **Money**. Decide which rows go in, and whether postage and our commission count
- [ ] **How long to keep records.** The privacy page says at least five years, which is the [ATO's rule](https://www.ato.gov.au/businesses-and-organisations/preparing-lodging-and-paying/record-keeping-for-business/overview-of-record-keeping-rules-for-business). A company has to keep them for seven. Finished orders are never deleted automatically

## Insurance

- [ ] Public and product liability for the business
- [ ] Decide whether makers must have their own. The terms say they look after it. The site does not ask for proof

## Software and data we use

| What | Licence | What we do about it |
| --- | --- | --- |
| [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer) | AGPL 3.0 | Runs unmodified as a separate program. We link to it in the footer, and do not copy its files into this repository. The container image does contain it. **Ask what that means if you give the image to somebody else** |
| [GeoNames](https://www.geonames.org), for suburbs | CC BY 4.0 | Credited in the footer |
| [date-holidays](https://github.com/commenthol/date-holidays), for public holidays | Code ISC, data CC BY-SA 4.0 | Credited in the footer |
| National Park, Shantell Sans, Source Serif 4 and the drawing font | Open Font License | Licence texts are in `src/app/fonts` |
| Code libraries | Mostly MIT and Apache 2.0. `package-lock.json` states each one | Two parts of the image library sharp and the STEP reader `occt-import-js` are LGPL, used unmodified |
