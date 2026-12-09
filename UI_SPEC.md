# QuickDine UI Spec — from live site https://quickdineout.com (checked 2026-12-09)
Source of truth for the frontend rebuild. User strict rule: frontend must match this site / the video, not a generic design.

## Identity
- Title: QuickDine | Premium Restaurant Booking & Fine Dining Club
- Logo: cloche/bell icon + "QuickDine" in black serif, top-left.
- Style: luxury minimal fine-dining. White page, black text, black primary buttons, warm gold/olive accent, light-grey section backgrounds, dark charcoal premium panel. Serif display headings (Playfair Display-like), clean sans body. Small section labels uppercase, letter-spaced, gold/olive.

## Navbar (sticky, white, thin bottom border)
- Left: logo. Links: Discover, Restaurants, My Bookings.
- Right: "Sign In" text link + solid black rectangular "SIGN UP" button (white uppercase).

## Homepage sections in order
1. Hero — full-width dark food photo, dimmed, white centred text.
   - Eyebrow gold uppercase: THE ART OF FINE DINING
   - H1 large white serif: Curation for the Discerning Palette
   - Search bar: white rounded card, 4 fields + black button:
     Search cuisines, restaurants... | Location (e.g. Manhattan) | Date picker | 2 Guests select | FIND A TABLE (black, white uppercase)
2. Browse by Cuisine — white bg.
   - Eyebrow: FIND YOUR FLAVOR. H2 serif: Browse by Cuisine.
   - 6 cards in a row, centred line-icon, cuisine name + restaurant count (French 12, Japanese 8, Italian 10, Indian 6, Mexican 9, Chinese 7). Hover: card inverts to black bg, white text.
3. Trending Fine Dining — very light grey bg.
   - Eyebrow: CURATED FOR YOU. H2: Trending Fine Dining.
   - 3 restaurant cards in a row. First card shows a "Quick Reservation" time-slot row.
4. Premium club — dark charcoal/black rounded panel, 2 columns (text left, image right).
   - Eyebrow: PREMIUM CLUB. H2 white serif: Access the Exquisite Chef's Table.
   - Body: priority reservations, chef's tasting menus, private dining at sought-after tables.
   - 3 benefit rows with gold circular icon + bold title + description:
     Priority Reservations — skip the waitlist at fully booked restaurants.
     Exclusive Tasting Menus — chef's table and seasonal tasting menus.
     Private Dining — curated private rooms for intimate gatherings.
   - Gold/olive button: JOIN THE CLUB.
5. Newsletter — white, centred.
   - H2 serif: Stay in the Culinary Loop. Subtext: subscribe for dining offers, new openings, chef's table invitations.
   - Email input "Enter your email address" + black SUBSCRIBE button.
6. Footer — white, top border, 4 columns + bottom bar.
   - Col 1: logo + tagline about connecting discerning palates with exceptional culinary experiences + social icons.
   - COMPANY: About Us, Partner with Us, Careers. LEGAL: Terms of Service, Privacy Policy, Cookies. CONTACT: support@example.com.
   - Bottom: (c) 2026 QuickDine. All rights reserved. + Terms, Privacy links.

## Restaurant card (Trending)
- White, rounded, subtle shadow/border; top image ~16:9.
- Top-left over image: small black pill, cuisine white uppercase (FRENCH / SPANISH / JAPANESE).
- Top-right over image: white pill, gold star + rating (e.g. 4.8).
- Body: name in large serif, then grey line "French • $$$", then address line with location pin.
- Bottom row: black pill button VIEW DETAILS (left), white/outlined pill button Reserve (right).
- Quick Reservation strip: small grey uppercase label + time-slot pill buttons (7:00 PM, 8:30 PM).

## Restaurant detail page
- Hero: full-width food photo, cuisine tag top-left; H1 restaurant name; meta line: rating star gold, review count, Price: $$$$.
- Info strip, 3 columns: CHEF, CUISINE, OPENING (e.g. 5:00 PM - 11:00 PM).
- About the Dining Room (H3) + description paragraph.
- Address line.
- Guest Experiences (H3): review cards, reviewer name, Visited date, 5-gold-star row.
- Book a Table panel (white card): H3 Book a Table; PARTY SIZE select (default 2 Guests, options 1/2/4/6/8 Guests); DATE input; AVAILABLE TIMES label; full-width black button LOGIN TO RESERVE (when logged out) / Reserve when logged in; note: No reservation fee. Cancel for free up to 24 hours prior.

## Rules for our rebuild
- Use this layout, copy, order, and visual language on every page (Home, Restaurants, Detail, MyBookings, Owner, Admin, Login/Register). Dashboards must look as premium as public pages.
- Do NOT copy the live site's restaurant data (L'Essence etc.) — use our own seeded Indian restaurants and real API data. Only the design/copy pattern is matched.
- No purple gradients, no generic SaaS hero, no glowing cards.
