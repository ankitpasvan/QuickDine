# QuickDine UI Spec — PRIMARY reference: https://quickdine-gs.vercel.app/
Inspected live 2026-12-09 23:07-23:08 IST, logged out, no sign-in/booking made.
This spec OVERRIDES UI_SPEC.md (quickdineout.com) where they differ — user said Vercel is the primary visual reference.

## Global
- White / light-grey background, black text, black primary buttons, gold/amber accent (eyebrows, stars, LIVE / EXCLUSIVE CLUB pills, CTA text). Serif display headings, clean sans body/labels. Uppercase letter-spaced small labels throughout.
- Navbar (sticky, white, all pages): cloche icon + "QuickDine" serif wordmark left; centre "Discover", "Restaurants", "My Bookings"; right "Sign In" text + black "SIGN UP" button. Active page shown in gold. Logo links home.
- Footer (all pages, pale grey): logo + tagline about connecting discerning palates; COMPANY — About Us, Partner with Us, Careers; LEGAL — Terms of Service, Privacy Policy, Cookies; CONTACT — support@example.com + icon links. Bottom bar: "(c) 2026 QuickDine. All rights reserved." left; "Terms" / "Privacy" right.
- No clearly visible card hover lift was verified on /search — do not invent a strong hover effect.

## 1. Homepage — /
- Hero: moody restaurant interior photo, white centred text.
  - Eyebrow: FINE DINING, PERFECTED
  - H1: Dine Extraordinary. ("Extraordinary." in gold italic serif)
  - Subhead: discover and reserve exceptional tables at sought-after restaurants; next unforgettable meal is one click away.
  - Trust row: 4.9 stars, 12,400+ Happy Diners, 500+ Partner Restaurants, 24/7 Concierge Support.
  - Search bar (white pill card over hero): label FIND YOUR TABLE; fields Location (placeholder "City or neighborhood"), Search restaurants/cuisines, Date, Time (default 7:00 PM), Guests (default 2 Guests); gold button SEARCH TABLES.
- Browse by Cuisine: eyebrow EXPLORE THE WORLD'S FLAVORS; H2 "Browse by Cuisine"; subheads about a culinary journey / tap a cuisine to find your table. 6 image cards, each photo + cuisine name + restaurant count + white circular arrow button. Categories on Vercel: French, Japanese, Italian, Indian, American, Mediterranean (counts shown are Vercel demo counts — use OUR real counts from our API data, not Vercel's numbers).
- Trending Now: eyebrow TRENDING THIS WEEK; H2 "Most Booked This Week"; subhead about tables everyone is talking about. Restaurant cards with left/right carousel arrows + "View All Restaurants" link. Card: large photo, top-left cuisine pill, top-right gold star + rating, serif name, grey location line, price tier ($$$$) + black pill button "Book Now"; one card may show an EXCLUSIVE tag.
- Exclusive Access / The Chef's Table: black/dark panel. Eyebrow MEMBERSHIP; H2 "Join the Chef's Table"; copy about priority bookings, exclusive tastings, members-only events. Bullets: Priority reservations at 500+ restaurants; Exclusive chef's table experiences; Members-only events & tastings; Complimentary concierge service. Gold button "Become a Member". Right side: MEMBERSHIP card with gold cloche icon and three rows: PRIORITY ACCESS / Reserve at any time; EXCLUSIVE EVENTS / Chef's table invitations; NO FEES / Free cancellation anytime.
- Newsletter: H2 "Stay in the Loop"; subhead about joining 25,000+ food lovers for weekly recommendations and offers. Email field + black "Subscribe" button (local success message only, no fake subscription).
- Footer as above.

## 2. Search / Restaurants — /search (Vercel route; keep /restaurants as redirect to /search)
- H1 centred serif: "Find Your Table"; subhead about discovering dining experiences curated for you.
- Filter row: Search field, All Cuisines dropdown, All Locations dropdown, Any Price dropdown, Sort: Recommended dropdown.
- Results header: "N restaurants found" (show loading spinner briefly while fetching, then count).
- Cards: 3-column grid, same card layout as Trending (photo, cuisine pill, star rating, serif name, grey location, price + black "Book Now" pill).
- Vercel demo results were 6 Manhattan/US restaurants — DO NOT copy those names/data. Use our own seeded Indian restaurants from our API.

## 3. Restaurant Detail — /restaurant/:id (Vercel route; keep /restaurants/:id as alias)
- Hero: full-width food photo; overlaid pills cuisine (white) + EXCLUSIVE CLUB (gold, only when applicable); H1 restaurant name; meta line: rating • N Reviews • Price: $$$$.
- Facts row, 3 columns: CHEF (use owner name), CUISINE, OPENING (5:00 PM - 11:00 PM).
- About the Dining Room (serif H3) + description paragraph + address line.
- Guest Experiences (H3): review cards in a row — reviewer name (serif), Visited date, gold stars, quote. Use REAL reviews from our API; if none, show empty state, never invent reviewer names/quotes.
- Right-side sticky "Book a Table" card (white, rounded, shadow): PARTY SIZE dropdown (2 Guests default; options 1, 2, 4, 6, 8 Guests), DATE field with calendar picker, AVAILABLE TIMES heading (show real time-slot pills from our tables/bookings when logged in; show none when logged out, as Vercel does), black full-width button "AUTHENTICATE TO RESERVE" when logged out / "Reserve" when logged in, note: "No reservation fee. Cancel for free up to 24 hours prior."
- Same navbar + footer.

## 4. Auth — modal dialog (NOT a separate page on Vercel)
- Opens from navbar Sign In / SIGN UP, URL does not change. Centred white modal over dimmed/blurred page, X close top-right, tabs SIGN IN (active, black underline) / SIGN UP (grey).
- Sign In tab: serif heading "Welcome to QuickDine"; subhead about signing in to book tables and manage reservations. Fields: EMAIL ADDRESS (envelope icon, placeholder you@example.com), PASSWORD (lock icon, placeholder dots). Black full-width button LOGIN. Footer note: by continuing you agree to Terms of Service. No forgot-password link or social login was visible on Vercel — do not add them.
- Sign Up tab: heading "Create Your Account"; subhead about joining to unlock experiences. Fields: FULL NAME (John Doe), EMAIL ADDRESS, PASSWORD. Black full-width button CREATE ACCOUNT. Same terms note.
- Our app: implement this modal as the primary auth UI (Navbar opens it). Keep /login and /register routes as fallbacks that open the same modal / redirect home — do not leave them as separate plain pages. Role choice (customer/owner) must still work on Sign Up — add a small role selector in the modal (Vercel has no roles; ours needs it for owner/admin flows, keep it subtle).

## 5. My Bookings — LOGIN-GATED on Vercel (could NOT be inspected logged out)
- Clicking My Bookings while logged out reopened the auth dialog (defaulting to SIGN UP tab). No bookings page content was visible. Do NOT invent a Vercel My Bookings layout.
- Our My Bookings page: keep our existing content (bookings list, payment status, mock Pay Now, cancel) but restyle it to this visual system (white cards, black buttons, serif headings, gold accents). It stays behind login, as on Vercel.

## 6. Owner / Admin dashboards — NOT visible on Vercel logged out
- No owner/admin pages were inspectable on Vercel without an account. Do NOT invent their Vercel layout.
- Our Owner/Admin dashboards: keep all existing functionality (menu, reviews, waitlist, payments, approvals, stats) and restyle to this visual system only.

## Differences from quickdineout.com spec (UI_SPEC.md) — Vercel wins
- Hero eyebrow/H1: Vercel = FINE DINING, PERFECTED / Dine Extraordinary. (quickdineout = THE ART OF FINE DINING / Curation for the Discerning Palette) — use Vercel.
- Search button: Vercel = gold SEARCH TABLES, with a Time field. (quickdineout = black FIND A TABLE, no Time field) — use Vercel.
- Cuisine tiles: Vercel = French/Japanese/Italian/Indian/American/Mediterranean, image cards with arrow. (quickdineout = French/Japanese/Italian/Indian/Mexican/Chinese, icon cards) — use Vercel categories, counts from OUR data.
- Trending: Vercel = "Trending Now / Most Booked This Week", carousel arrows, Book Now button. (quickdineout = "Trending Fine Dining", VIEW DETAILS + Reserve) — use Vercel.
- Club: Vercel = "Exclusive Access / Join the Chef's Table", 4 bullets + membership card. (quickdineout = "Access the Exquisite Chef's Table", 3 benefits) — use Vercel.
- Newsletter: Vercel = "Stay in the Loop". (quickdineout = "Stay in the Culinary Loop") — use Vercel.
- Detail booking button logged out: Vercel = AUTHENTICATE TO RESERVE. (quickdineout = LOGIN TO RESERVE) — use Vercel.
- Auth: Vercel = modal dialog. (quickdineout = separate pages, inferred) — use Vercel modal.
