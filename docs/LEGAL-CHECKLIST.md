# Legal checklist

For whoever runs the business, and the lawyer and accountant who help them. It lists what to decide and what the software does today. **It is not legal advice.**

How far to trust it: on 24 December 2026 the official pages below could not be opened from the machine this was written on, so the law here comes from search results that quote them. Every link goes to the page to check. What it says about the software was read from the code.

## Fill these in first

Until `reviewed` is `true`, the terms, privacy and prohibited pages carry a notice that says "This is a draft".

- [ ] Business name, ABN, postal address, and the state whose law applies: `LEGAL` in `src/config.ts`
- [ ] A mailbox somebody reads: `SUPPORT_EMAIL`
- [ ] The name. "Fettle" is a working name and nobody has searched for it. Check [trade marks](https://search.ipaustralia.gov.au/trademarks/search/quick), business names and the domain
- [ ] The commission. 10% is a placeholder: `PLATFORM_FEE_BPS`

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

- New South Wales: possessing a digital file for making a firearm is a crime, up to 14 years. The [AFP has charged people](https://www.afp.gov.au/news-centre/media-release/man-charged-nsw-jctt-possessing-plans-firearms). Tasmania has a similar law. We could not confirm the other states
- Trading in goods with Nazi or listed terrorist symbols is a [federal crime](https://www.ag.gov.au/crime/publications/prohibited-hate-symbols-offences)

Then decide: if somebody uploads a gun file, are **we** in possession of it? Must we report it? Who does that, and how fast? Today a maker can flag a job, which stops it and puts it in front of staff. **Nothing scans files automatically.**

### 8. Product safety

- Toys for children up to 36 months have a [mandatory standard](https://www.productsafety.gov.au/products/babies-kids/toys/baby-toys) about small parts. It applies to anyone who supplies them. The site warns customers about small parts and does not stop them ordering a toy. Is that enough?
- 3D-printed medical devices are [regulated like any other](https://www.tga.gov.au/resources/guidance/understanding-personalised-medical-devices-rules-including-3d-printed-devices). They are on the prohibited list
- Who runs a recall if a listed design turns out to be dangerous? Staff can find every order of a design, but there is no button that emails those customers

### 9. Privacy

The [privacy page](../src/app/privacy/page.tsx) describes what the code does, including which decisions a program makes by itself. Rules about [explaining those decisions](https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information) started on 10 December 2026.

- Does the Privacy Act apply to us yet? Many businesses under $3 million a year are exempt. The page promises to follow it anyway
- Stripe and Resend handle data outside Australia. Is one sentence about that enough?
- Who decides whether a data breach has to be reported, and who does it?
- We promise an answer to a request within 30 days. [RUNBOOK.md](RUNBOOK.md#when-someone-asks-about-their-data) says how

### 10. Smaller things

- **Under 18s.** The terms say a parent has to order, and that people who earn here are 18 or older. Makers and designers confirm that when they send their profile for checking. Nobody asks for proof. The age is our choice, to keep contracts with minors out of it
- **Prices.** A listed price is for one print from the cheapest maker. Beside it the site says what that maker's delivery starts at, and whether collecting is free. Every charge is its own line before payment. Check that against the [ACCC's rules on price displays](https://www.accc.gov.au/consumers/pricing/price-displays), which want unavoidable charges in the total
- **Email.** The site only sends messages about a person's own orders, projects and account. One of them, the reminder about an unfinished order, is probably [marketing](https://www.acma.gov.au/avoid-sending-spam). It goes only to people who ticked a box, once, and has a link that stops it. The email itself records when they asked, and is kept for a year. Every email ends with who sent it, taken from `LEGAL`
- **Reviews.** Only people with a finished order can write one. Staff can hide one, and must record why

## For the accountant

- [ ] **GST on prints.** Makers say whether they are registered. If so, the customer sees how much GST the price includes. The site does **not** issue tax invoices. Who should, and does our receipt need to say more?
- [ ] **GST on our commission,** and what we send makers each month to claim it back
- [ ] **Designers** have nowhere to enter an ABN or GST yet. Add it before one who is registered joins
- [ ] **Reporting to the ATO.** Platforms report what sellers earn [twice a year](https://www.ato.gov.au/businesses-and-organisations/preparing-lodging-and-paying/third-party-reporting/sharing-economy-reporting-regime). It probably applies to us. The data is in the database, but there is no export for it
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
