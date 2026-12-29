# Design system

The tokens live in [`src/app/globals.css`](../src/app/globals.css) and the shared parts in [`src/ui`](../src/ui). This page says what they are for. If the two disagree, the code is right and this page needs fixing.

## The idea

Hobbyists helping hobbyists. No page says so in words. The design has to make it plain instead.

So the site is laid out on the one thing nearly every hobbyist has on the desk: a **cutting mat**, green, with a grid of centimetres. Parts lie on it at their real size, and beside them are **name tags**, like the ones people wear at a club night: what somebody does, their name in marker pen, and what they are into. Who somebody is comes first. Their printer, prices and delivery come after.

It keeps the site honest too. Nothing on a mat can look bigger than it is, because the squares give it away.

The working name is Fettle (to fettle: to trim, mend and put in order). It is set once, in [`src/config.ts`](../src/config.ts), and has not been checked against the trade marks register.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `ink` | `#000` | Text, rules, borders, the black band at the top and bottom |
| `paper` | `#fff` | Pages, panels and name tags |
| `ash` | `#565b60` | Secondary text. 6.9:1 on paper, 6.0:1 on desk |
| `mist` | `#8a8f94` | Borders of controls that are not chosen. Never text |
| `line` | `#cfd2d5` | Hairlines between rows |
| `desk` | `#eff0f1` | Notices, the chosen row, a quiet band across a page |
| `bed` | `#d5d7d9` | Behind product pictures, matching the renders |
| `go` | `#ffc800` | **The one thing to do next.** Also keyboard focus on dark areas and in fields |
| `stop` | `#bd1a1a` | **Problems only** |
| `mat`, `print` | From the mat | The surface things lie on, and the pale ink its lines are printed in |

### Mats

Everybody who works here picks a mat: green, blue, teal, pink, rust or black ([`src/lib/mats.ts`](../src/lib/mats.ts)). Their page, their name tag, their pin on the map and the panel of an order they are working on all take its colour, so a customer can tell at a glance whose job something is. `matStyle(id)` sets the two colours for everything inside.

The site itself is green. Blue is for drawing: getting a part designed, or a broken one remade. Black is for staff and for what we will not print.

White is at least 6.0:1 on every mat, and the printed ink at least 4.6:1. A test checks this, so a new colour that is hard to read does not get in.

Rules that keep it working:

- One yellow button per screen. When someone has to choose between equal things, such as two makers' prices, none of them is yellow.
- Status is black (happening), outlined (waiting for somebody), red (needs fixing) or grey (off). Never green, never colour without words. A mat's colour says whose something is, never how it is going.
- The stock Tailwind palette, shadows, radii and sizes are switched off in `@theme`, so nothing off-system can slip in.
- Light only. Product renders are lit for a light page.

## Type

| Face | Token | Use |
| --- | --- | --- |
| National Park | `font-main` | Headings, controls, tables, nearly everything. Weight 800 for headings, 700 for labels |
| Source Serif 4 | `font-text` | Anything longer than a line or two, and anything a person wrote: bios, messages, notes |
| Shantell Sans | `font-marker` | **People's names** on their tags, and nothing else |
| Drawing lettering | `font-drawing` | Sizes, on drawings and beside parts on a mat |

National Park was drawn from the path a router takes when it cuts a wooden sign, so its strokes are as wide as the tool and end round, the way a printed line does. All four are served from this site under the Open Font License (texts in `src/app/fonts`), so no visitor's address goes to a font host.

Sizes run `xs` 13, `sm` 15, `base` 17, `lg` 20, `xl` 25 pixels, then `2xl` to `4xl`, which grow with the window. Headings are tight (−0.02em, −0.035em from `3xl`) and balanced. Prose stops at 38rem, about 70 characters. Prices, sizes and dates use `figures`, which lines digits up in columns.

Only large text sits straight on the grid. Anything smaller gets a patch of plain mat behind it (`bg-mat`), so no line runs through the words.

## Space and shape

- `wrap` sets the page width: 85rem with a fluid margin. The lines of a mat hang from its left edge, so text and parts line up with them on every screen.
- `--cm` is the scale of a mat, and `cm(n)` in [`src/ui/mat.tsx`](../src/ui/mat.tsx) turns centimetres into a length on it. Everything that lies on a mat is sized and placed with it.
- Breakpoints are where layouts break, not device names: `sm` 40rem, `md` 52rem, `lg` 66rem, `xl` 80rem.
- Corners: 4px on pictures, 6px on controls, 9px on name tags, 10px and 12px on mats. Nothing else is rounded.
- Shadows only under things that lie on a mat (`lying`), falling to the bottom right as they do in the pictures of the parts. On a white page things are separated by a rule or by space.
- Controls are at least 44px tall, and 52px for anything important.

## Parts

- **Mat** (`MatBand` across the window, `mat` as an object): a surface to lay real things on. Never wallpaper behind ordinary text.
- **Thing**: a part from the library seen from above, at its true size on whatever mat it lies on, with its width beside it. The pictures come from [`scripts/originals/tops.mjs`](../scripts/originals/tops.mjs).
- **Name tag** (`NameTag`): what they do and where on the coloured band, the name in marker, then what they are into. A name is written as big as fits on one line. `BlankTag` is one waiting for somebody: "You?". In lists and tables, where a whole tag would not fit, `NameStrip` is the name on a strip of its owner's mat.
- **Sheet** (`sheet`, `sheet-flush`): paper with the edge of the mat showing all round, ticked in centimetres. It marks the thing the page is about: the price, the bag total, what happens next with an order. One or two to a page. It is not a card, and lists are never made of it.
- **Outline**: a dashed line where a part would be. It means "not made yet" or "nothing here".
- **Buttons**: `btn-go`, `btn-plain`, `btn-stop`, `btn-quiet`. A button says what happens, and the same action keeps its name all the way through: "Send for checking" leads to "Sent for checking".
- **Choice**: press anywhere on it. The chosen one gets the heavy border and a filled mark, so it never depends on colour.
- **Docket**: the price, line by line. Postage always has its own line. A discount, fee or surcharge that is not on the docket does not exist.
- **Notice**: a thick bar on the left. Black for something to know, red for something to fix.
- **Data table** (`data`): rules, not boxes. Scrolls sideways inside itself on a phone.
- **Working**: a moving stripe. It says "busy" and never guesses how far along it is.
- **Empty**: says what would be here and offers the way to fill it.

## What people are into

There is one list of hobbies, in [`src/lib/hobbies.ts`](../src/lib/hobbies.ts). A maker, a designer and a design mean the same thing by the same word, so `/into/bikes` can show what to print for bikes and who else is into them.

- People pick up to five for themselves. Nobody has to.
- Hobbies help people find each other. They **never decide who gets a job**: that goes by distance, and by whose printer can do it. The form, the hobby pages and the privacy page all say so, and a test holds it to that.
- Nothing is guessed about customers. We do not ask them, and we do not work it out from what they buy.

## Layouts

Each kind of page has its own shape, on purpose.

| Page | What makes it itself |
| --- | --- |
| Home | A desk: parts lying about at true size, the name tags of people nearby, and paper with three ways in: find, upload, have designed |
| A hobby | Its own parts on the mat, designs for it, then the people who are into it too, with a place for you |
| Designs | Pictures first, on the bed colour, no boxes round them |
| A design | The picture and the price side by side. "Print this design" is the first thing to press. Further down it lies on a mat beside a bank card |
| Quote | The part in 3D, and a sheet in the maker's colour that starts with who prints it |
| Find a printer | A map with a pin in everybody's own colour, then their tags with the plastic they have on the shelf |
| A maker | Their mat: tag, plastics, and their print bed outlined at true size with real parts on it. The numbers come below |
| Find a designer | One wide mat each, with their work laid out on it like photographs |
| Fix or replace | A photo with a ruler in it, which is what the designer needs |
| How it works | Two tags, "You" and "Your maker", taking turns down a mat |
| Sell printing services | A blank name tag you can write on before you have an account. The page takes the colour you pick |
| Offer design services | A drawing sheet with a title block, lying on a blue mat |
| An order or a project | A sheet in the colour of whoever is working on it, their tag, and the part |
| Maker and designer desks | A strip of their own mat with their name in marker, tabs on its edge, dense tables. No card grids |
| Staff | What is waiting for a person, oldest first, on black |
| Lost pages and errors | An empty mat with the outline of a part that is not there |

## Pictures

- Product pictures are drawn from the slicer's own toolpath for that file, layer by layer, in the colour named. The caption says so: "Drawn from the slicer's own toolpath for this file. Not a photo: we have not printed this one yet." Take the second half off a design once somebody has printed it.
- No stock photos and no generated people. People are shown by a name tag, what they are into and what they make, so nobody needs a stand-in face.
- Creators are asked for a photo of a real print, because it sells best. A render is accepted.
- On a mat, a part is seen from straight above and is as big as it is in life. The home page says that these are drawn, not photographed.
- Pictures in lists sit on `bed`, or on the shade the picture itself was made with, so the edges disappear.

## Movement

Buttons press down one pixel. A mat changes colour the moment you pick another. The working stripe moves and loading blocks breathe. Parts in 3D turn when they are dragged, never by themselves. A new page fades in over 150 milliseconds and can be used from the first frame. A filter, a search, a refresh and the back button do not fade. Everything stops when the visitor asks for less motion.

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

## Making the pictures again

| What | How |
| --- | --- |
| Numbers along the mats, and the browser tab's icon | `python3 scripts/make-mat.py` |
| The picture shown when somebody shares the site, and the icon for a phone's home screen | `npx tsx scripts/make-share.ts`. Do both after changing the name |
| Parts seen from above | `scripts/originals/tops.mjs` says how at the top. It needs Blender |
