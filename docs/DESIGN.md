# Design system

The tokens live in [`src/app/globals.css`](../src/app/globals.css) and the shared parts in [`src/ui`](../src/ui). This page says what they are for. If the two disagree, the code is right and this page needs fixing.

## The idea

People come here to get an object from A to B: from a file, a photo or a broken part to something in their hands. So the site is signposted like an Australian road. White enamel plates with a black line set in from the edge, highway lettering, one yellow, distances in kilometres.

The motto is **"Hobbyists helping hobbyists."** It is large on the home page and small at the bottom of every page, and is not repeated anywhere else. The rest of the site should sound like it instead: one person with a printer or a pencil, helping another. The line under it says what the site does, because plenty of people with a broken part would never call themselves a hobbyist.

It also keeps the site honest. A sign states a place, a distance and a direction. It has no room for "loved by thousands of makers".

The working name is Fettle (to fettle: to trim, mend and put in order). It is set once, in [`src/config.ts`](../src/config.ts), and has not been checked against the trade marks register.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `ink` | `#000` | Text, rules, borders, the black band at the top and bottom |
| `paper` | `#fff` | Pages and signs |
| `ash` | `#565b60` | Secondary text. 6.9:1 on paper, 6.0:1 on road |
| `mist` | `#8a8f94` | Borders of controls that are not chosen. Never text |
| `line` | `#cfd2d5` | Hairlines between rows |
| `road` | `#eff0f1` | Notices, the chosen row, the work bar on dashboards |
| `bed` | `#d5d7d9` | Behind product pictures, matching the renders |
| `go` | `#ffc800` | **The one thing to do next.** Also keyboard focus on dark areas and in fields |
| `stop` | `#bd1a1a` | **Problems only**, and the prohibition sign on "What we will not print" |

Rules that keep it working:

- One yellow button per screen. When someone has to choose between equal things, such as two makers' prices, none of them is yellow.
- Status is black (happening), outlined (waiting for somebody), red (needs fixing) or grey (off). Never green, never colour without words.
- The stock Tailwind palette, shadows, radii and sizes are switched off in `@theme`, so nothing off-system can slip in.
- Light only. A road sign does not have a dark mode, and product renders are lit for a light page.

## Type

| Face | Token | Use |
| --- | --- | --- |
| Overpass | `font-sign` | Headings, controls, tables, nearly everything. Weight 800 for headings, 700 for labels |
| Source Serif 4 | `font-text` | Anything longer than a line or two, and anything a person wrote: bios, messages, notes |
| Drawing lettering | `font-drawing` | Dimensions on drawings and nowhere else |

Overpass descends from Highway Gothic, the lettering on road signs. All three are served from this site under the Open Font License (texts in `src/app/fonts`), so no visitor's address goes to a font host.

Sizes run `xs` 13, `sm` 15, `base` 17, `lg` 20, `xl` 25 pixels, then `2xl` to `4xl`, which grow with the window. Headings are tight (−0.02em, −0.035em from `3xl`) and balanced. Prose stops at 38rem, about 70 characters. Prices, sizes and dates use `figures`, which lines digits up in columns.

## Space and shape

- `wrap` sets the page width: 85rem with a fluid margin.
- Breakpoints are where layouts break, not device names: `sm` 40rem, `md` 52rem, `lg` 66rem, `xl` 80rem.
- Corners: 4px on pictures, 6px on controls, 14px on signs. Nothing else is rounded.
- No shadows. Things are separated by a rule or by space.
- Controls are at least 44px tall, and 52px for anything important.

## Parts

- **Sign** (`sign`, `sign-flush`): a white plate with an inset black line. It marks the thing the page is about: the price, the search on the home page, the bag total. One or two to a page. It is not a card, and lists are never made of it.
- **Buttons**: `btn-go`, `btn-plain`, `btn-stop`, `btn-quiet`. A button says what happens, and the same action keeps its name all the way through: "Send for checking" leads to "Sent for checking".
- **Choice**: press anywhere on it. The chosen one gets the heavy border and a filled mark, so it never depends on colour.
- **Docket**: the price, line by line. Postage always has its own line. A discount, fee or surcharge that is not on the docket does not exist.
- **Notice**: a thick bar on the left. Black for something to know, red for something to fix.
- **Data table** (`data`): rules, not boxes. Scrolls sideways inside itself on a phone.
- **Working**: a moving hazard stripe. It says "busy" and never guesses how far along it is.
- **Empty**: says what would be here and offers the way to fill it.

## Layouts

Each kind of page has its own shape, on purpose.

| Page | What makes it itself |
| --- | --- |
| Home | The motto and a sign over a full-width picture of a real part, with three ways in: find, upload, have designed |
| Designs | Pictures first, on the bed colour, no boxes round them |
| A design | The picture and the price sign side by side. "Print this design" is the first thing to press |
| Quote | The part in 3D on the left, the sign with the price and payment beside it. On a phone the sign follows the picture |
| Find a printer | A black map of Australia, distances like a highway sign |
| A maker | Their printers as a table: material, size, what each cannot do |
| A designer | Their work, large, with drawing-style captions |
| Fix or replace | A photo becomes a drawing with dimension lines |
| Sell printing services | A shop sign hanging in a window that flips from closed to open |
| Offer design services | A drawing sheet with a title block |
| Your account | A distance sign: what is coming, and how far away it is |
| Maker and designer desks | Grey work bar, tabs like index cards on one line, dense tables. No card grids |
| Staff | A departures board: what is waiting for a person, oldest first |
| Lost pages and errors | A big sign on two posts: "No through road" |

## Pictures

- Product pictures are drawn from the slicer's own toolpath for that file, layer by layer, in the colour named. The caption says so: "Drawn from the slicer's own toolpath for this file. Not a photo."
- No stock photos and no generated people. Makers are shown by their printers and designers by their work, so nobody needs a stand-in face.
- Creators are asked for a photo of a real print, because it sells best. A render is accepted.
- Pictures sit on `bed`, or on the shade the picture itself was made with, so the edges disappear.

## Movement

Buttons press down one pixel. The shop sign flips. The working stripe moves and loading blocks breathe. Parts in 3D turn when they are dragged, never by themselves. Everything stops when the visitor asks for less motion.

## States

Every screen that loads something has all of these, and they are part of the design rather than an afterthought.

- **Loading**: grey blocks the size of what is coming, so nothing jumps.
- **Chosen**: shows the moment it is pressed. The price follows when the server has answered.
- **Error**: what happened and what to do, next to where it happened. The form keeps what was typed.
- **Empty**: an invitation, not an apology.
- **Switched off**: when a service is not connected, the page says so in plain words.
- **Demo**: made-up people carry a "Demo" tag everywhere they appear, and have no ratings.
- **Student**: the word in bold, then the course and the school, in ordinary text. It is not a badge, because it says who somebody is and not how good they are. Wherever students come first, the page says so.

## Words

- Short, common words. "Post", not "dispatch your shipment". "Maker" is a person with a printer; the company that built the printer is the "manufacturer".
- Sentence case. Australian spelling. Dollars, millimetres, grams, kilometres.
- Errors never blame. "We could not read this file" beats "Invalid file".
- Never say escrow, or that we hold money for someone. The terms say what really happens.
- Estimates are called estimates.

## Checks

`npm run e2e` opens every public and signed-in page on a desktop and a phone, and fails on WCAG 2.2 AA problems (axe), sideways scrolling or anything written to the console. Automated checks catch perhaps a third of accessibility problems, so a pass with a screen reader is still worth doing before launch.
