# Site inspector — lessons

Mistakes made before, on real sites, and what is right instead. Read these before inspecting a site, and do not
repeat them. New lessons are added at the end: by hand, and each time the admin undoes an inspection in Agent Upload.

## Shared parts are kept once per top bar

- **A page that shares a top bar keeps none of its own copies.** A site's top bar, its menus and its footer repeat on
  every page; the library keeps each once, on the first page of that top bar. About and Pricing on Uxcel share Home's
  bar: their missing top bar, menus and footer are right, not lost. Putting them back made duplicates (Uxcel,
  2026-12-05).
- **A part of the site with its own top bar keeps its own.** Uxcel's Blog and Teams pages have their own bars, with
  other menus ("Categories, Stories, Learn, Product" on the Blog). Their bar and menus belong on their own page, even
  when a menu has the same name as one on Home (Teams' "Resources" menu shows customer stories and webinars; Home's
  shows blog and glossary). Tell bars apart by their menus, not by the picture: two bars with the same logo and
  button look 90% alike whatever their links (`compare` prints both bars' menus).
- **A part's menus never sit on Home.** Uxcel's Blog and Teams menus were all moved onto Home by the review; they
  belong on their own bar's first page (2026-12-05).

## Blank and broken pieces

- **A piece cut from the wrong place comes out blank.** Uxcel's Navigation piece was cut 65 px below the bar and saved
  as plain white. `measure` says "BLANK" for such a piece (under 0.02% drawn). A very plain footer (pale links under
  a lot of white, Duolingo's investor site) is about 0.3% drawn: it is not blank.

## Before removing or adding

- **Two logo strips on one page can both be right.** Uxcel's Home has two. Compare them before deciding one is a repeat.
- **Prove it before fixing it.** Use `measure` and `compare` on the pieces, and open the pictures: a repeat is about
  90% alike and up, a different menu with the same name 40% or less.

## Footers

- **A footer in another colour is its page's own.** Phantom's About, Blog and Careers have Home's links on a grey card
  over cream, where Home's is a white card on purple; Antimetal's Blog footer is light, Home's dark. Keep each colour
  once. Removing Antimetal's Blog footer as "only the colour differs" was wrong (2026-12-12): `remove` now refuses it.
- **A much smaller footer can be its page's own.** Cosmos's Sequence ends in one line of links ("COSMOS © 2026,
  Connect, More"), where Home's footer is a big sign-up block with a QR code. It matched the bottom line of Home's, so
  it went as a repeat and the page showed Home's big footer (2026-12-12). The list marks such footers LOOK: open both.
- **A footer with only a line or two is still a footer.** Stripe's About page ends in its own small footer —
  "India (English)", "© 2026 Stripe, LLC." and the logo — not Home's big link footer. It went as a "leftover strip"
  and the page showed Home's big footer (2026-12-12): wrong. If the page really ends that way, it is its own: restore it.
- **…but not every smaller one.** Luma's Home footer piece holds the "Your next unforgettable memory awaits" call to
  action above the footer row; Pricing's is only the row — the same footer. Leave that one, with a note.

## Top bars with a row of their own

- **A bar with an extra row under it is its page's own.** Swap's Blog has the main bar plus a row of blog categories
  (All, Agentic Commerce, AI, Tariffs…) and a search box; MasterClass's Articles has "Articles" in the bar and a row
  of categories under it. Both went as copies of Home's bar, so the row was lost (2026-12-12). The list marks such
  bars LOOK (much taller than the kept bar): restore them. A bar that is taller only because a slice of the page sits
  under it (MasterClass's Cyber Monday page: photos of its hero) is still a copy.
- **A different background is not a different bar.** Mercury, Duna, Luffu and Stripe show the same bar over another
  page top; Teachable's Careers shows it black. Same links and menus: the same bar.
