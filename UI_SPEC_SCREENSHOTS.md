# QuickDine UI Spec — SCREENSHOT-VERIFIED (source of truth)
From 4 screenshots the user took of https://quickdine-gs.vercel.app/ in his own browser, 2026-12-09 23:17-23:18 IST.
This spec OVERRIDES both UI_SPEC.md (quickdineout.com browser report) and UI_SPEC_VERCEL.md (second Vercel browser report) wherever they differ.

WHY: both browser text inspections got the homepage wrong in different ways. The screenshots are direct pixel evidence and win. Do NOT re-derive the design from either browser report.

## Global
- White page, black text, black primary buttons, gold/amber accent (eyebrows, stars, icons). Serif display headings (Playfair Display-like), clean sans body/labels. Uppercase letter-spaced small gold eyebrows.
- Navbar: TRANSPARENT over the hero (white logo/text, white SIGN UP button with black text), turns WHITE with black text after scrolling past the hero. Left: cloche icon + "QuickDine" serif wordmark. Centre: Discover (underlined — gold underline on white bg, white underline on hero), Restaurants, My Bookings. Right: "Sign In" text + "SIGN UP" button (black bg on white navbar, white bg on hero).
- Footer: light grey bg. 4 columns: (1) logo + "Connecting discerning palates with the world's most exceptional culinary experiences." + social icons; (2) COMPANY — About Us, Partner with Us, Careers; (3) LEGAL — Terms of Service, Privacy Policy, Cookies; (4) CONTACT — support@example.com + 3 icon links (globe, share, mail). Bottom bar: "(c) 2026 QuickDine. All rights reserved." left; "Terms" / "Privacy" right.

## 1. Homepage hero (full screen)
- Full-screen restaurant photo (omakase counter, diners) with dark overlay. White centred text.
- Eyebrow (gold, letter-spaced): EXQUISITE DINING EXPERIENCES
- H1 (large white serif, centred, 2 lines): Curation for the Discerning Palette
- Search bar: white rectangular bar, 4 fields + black button, icons before each field:
  Search cuisines, restaurants... (magnifier) | Location (e.g. Manhattan) (pin) | Date mm/dd/yyyy (calendar) | 2 Guests dropdown (people icon) | FIND A TABLE (black button, white uppercase)
- NO Time field. NO gold search button.

## 2. Browse by Cuisine (white bg)
- Eyebrow (gold): CURATED SELECTION
- H2 (serif, black, left): Browse by Cuisine
- Right-aligned gold link: EXPLORE ALL ->
- 6 white cards in ONE row, minimal thin line icons, uppercase labels, NO counts shown:
  ITALIAN (fork/knife icon), SUSHI (fish icon), FRENCH (croissant icon), ROOFTOP (building icon), STEAKHOUSE (steak icon), VEGETARIAN (leaf icon)
- Clicking a card goes to /search filtered by that cuisine. NOTE: our seed data has Indian cuisines only (North Indian, Hyderabadi, South Indian, Street Food, Mughlai, Vegetarian) — only VEGETARIAN matches a real restaurant today. Do NOT rename the tiles; show an honest "no restaurants found" empty state for the others unless the user approves adding matching seed restaurants.

## 3. Trending Fine Dining (very light grey bg)
- Eyebrow (gold): CURRENTLY TRENDING
- H2 (serif, black, left): Trending Fine Dining
- Right-aligned gold link: VIEW ALL ->
- 3 restaurant image cards in a row (photo top ~16:9, cuisine pill top-left, star rating pill top-right, serif name, grey cuisine/price line, address with pin, VIEW DETAILS + Reserve buttons, Quick Reservation slot pills on at least the first card — per phase-2 card design, which the screenshot's cut-off cards do not contradict).

## 4. Premium Club (white bg, TWO columns: image LEFT, content RIGHT)
- Left: large dining-room photo (dark room, white orchids, set table).
- Right content: eyebrow (gold): PREMIUM CLUB MEMBERSHIP; H2 (serif): Access the Exquisite Chef's Table.
- Body text (keep EXACTLY as in the original, including the odd brand name): "Join GourmetReserve and receive priority access to seasonal chef collaborations, private dining club events, and table guarantees at high-demand tables." — "GourmetReserve" is a leftover brand name IN THE ORIGINAL SITE; keep it verbatim, do not "fix" it.
- Benefits with gold icons (2 visible in the screenshot; a third may exist below the fold — do NOT invent it):
  Last-Minute Reservations — "Unlock tables held exclusively for club members during peak weekends."
  Curated Tasting Invites — "Receive personalized invitations to private kitchen tasting sessions."
- NOT a dark/black panel. NOT text-left/image-right. NO "JOIN THE CLUB" button is visible in the screenshot — do not add one.

## 5. Newsletter (FULL-WIDTH BLACK section)
- Centred H2 (white serif): Join the Culinary Inner Circle
- Subhead (grey): "Subscribe to receive first access to new openings and seasonal tasting menus."
- Email input (dark grey field, placeholder "Email Address") + white SUBSCRIBE button (black text).
- Local success message only — no fake subscription.

## 6. Other pages — NOT covered by the screenshots, treat as UNVERIFIED
- /search, restaurant detail, auth (modal vs pages), My Bookings, Owner, Admin: the screenshots show none of these. The earlier browser inspection of them is DISCREDITED (same inspection got the homepage wrong). Keep the phase-2 implementations (from UI_SPEC.md) for these pages — they are the best available approximation — and DO NOT claim they match Vercel pixel-for-pixel. If the user sends screenshots of those pages, correct them then.

## 7. Restaurants / Search page — /search (SCREENSHOT-VERIFIED 2026-12-09 23:32-23:33 IST)
Screenshots 1-3 of /search + exact data from the reference's public read-only API (https://quickdine-server.vercel.app/api/restaurants, saved as REFERENCE_DATA_VERCEL.json). The 6 restaurants, in order: L'Artiste (French, $$$$, 4.9, 124 reviews), Kuro Omakase (Japanese, $$$$, 4.8, 92), Terraza Cielo (Italian, $$$, 4.7, 205), Ember Grille (Steakhouse, $$$$, 4.6, 142), Flora Garden (Vegetarian, $$$, 4.8, 110), L'Essence (French, $$$$, 4.9, 88). ALL are Manhattan, NY. Exact images downloaded from the reference site into frontend/public/images/: restaurant_1.png (Ember), restaurant_2.jpg (Kuro), restaurant_3.jpg (Terraza), restaurant_4.png (L'Artiste), restaurant_5.png (L'Essence), restaurant_6.png (Flora), hero_bg_img.png, membership_section_img.png.
- Navbar: white, Restaurants active (gold). Search row directly below navbar (white bg, bottom border): input "Search cuisine or name..." (magnifier), input "Location..." (pin), black UPDATE button.
- Main area: very light grey bg. Left sidebar (~220-250px): serif heading "Filters" + gold "CLEAR ALL" (right). "CUISINE" label + 5 rows, checkbox on the RIGHT: Italian, French, Japanese, Steakhouse, Vegetarian. "PRICE RANGE" label + 4 toggle buttons: $, $$, $$$, $$$$.
- Right content: header row — "6 Restaurants Available" (grey, left) + "SORT BY:" + dropdown "Default (Newest)" (right). 2-column grid, 3 rows, gap ~32px.
- Card (white, rounded, subtle shadow): large image top (~16:10); badges overlaid bottom-left of image — EXCLUSIVE (gold bg, white text) ONLY when exclusive:true (L'Artiste, Kuro Omakase), RECOMMENDED (black bg, white text) on ALL cards; below image: cuisine label (gold, uppercase, small) left + price + gold star + rating right (e.g. "$$$$ • ★ 4.9"); restaurant name (large serif); location with pin icon (grey, "Manhattan, NY"); thin horizontal separator; "QUICK RESERVATION" (small grey uppercase); "ALL SLOTS" button (white bg, thin border, gold/brown text). Clicking a card goes to /restaurant/:slug (detail route). ALL SLOTS goes to the detail page too.
- Footer after the full listing, same as homepage.
- NOTE: screenshot readings of ratings showed 4.8 everywhere, but the API data (authoritative) gives 4.9/4.8/4.7/4.6/4.8/4.9 — use the API values.
- Seed data now = these 6 exact restaurants (replaces the Indian seed; old seed recoverable from /tmp/quickdine3.tar.gz). Homepage cuisine tiles map: ITALIAN→Italian, SUSHI→Japanese, FRENCH→French, STEAKHOUSE→Steakhouse, VEGETARIAN→Vegetarian, ROOFTOP→no filter (Terraza Cielo is the rooftop restaurant but its cuisine is Italian; tile shows all).

## 8. Auth modal (SCREENSHOT-VERIFIED 2026-12-09 23:54 IST — Sign In tab)
Screenshot of the modal open over /search. Dark full-screen overlay, background page blurred/dimmed. White centred modal (~560px wide, rounded corners ~8-10px).
- Tab bar at top: "SIGN IN" (active, black text, black underline, left half) | "SIGN UP" (grey text, right half); X close button top-right.
- Sign In tab: serif heading centred "Welcome to QuickDine"; subhead centred grey "Access your exclusive reservations and curated dining profile." Fields: "EMAIL ADDRESS" (small uppercase label) + input with envelope icon, placeholder "you@example.com", UNDERLINE-ONLY input (bottom border, no box); "PASSWORD" + lock icon, placeholder dots, underline-only. Black full-width button "LOGIN" (uppercase, letter-spaced). Footer note centred: "By signing in, you agree to our Terms of Service." (Terms of Service underlined/link). NO forgot-password link, NO social login visible.
- Sign Up tab (NOT in the screenshot — base on the earlier modal description, corroborated because the Sign In tab matched it exactly): heading "Create Your Account", subhead "Join QuickDine to unlock exclusive dining experiences.", fields FULL NAME (John Doe), EMAIL ADDRESS, PASSWORD, black CREATE ACCOUNT button, same terms note. PLUS the user's required addition: Confirm Password field. The Admin/Customer registration choice that was previously specified here was REMOVED from the modal per the 2026-12-10 security instruction — the modal offers customer sign-up only (owner sign-up is available via the /register flow); there is no admin registration anywhere in the UI. SECURITY.md governs.
- SECURITY (verified in backend/controllers/authController.js): POST /api/auth/register coerces role to owner/customer ONLY — admin can NEVER be created via the endpoint (admin accounts exist only via seed / POST /api/admin/users by an existing admin). The Admin/Customer registration choice in this modal was REMOVED entirely per the 2026-12-10 security instruction (SECURITY.md governs): the modal offers customer sign-up only, and there is no admin-registration option anywhere in the UI. Do NOT re-add it, and do NOT invent an invite-code or admin-creation endpoint.
- Behaviour: modal opens ON TOP of the current page (URL unchanged) from navbar Sign In, navbar SIGN UP, My Bookings while logged out (opens on SIGN UP tab), and detail-page reserve buttons while logged out. Close via X, overlay click, Escape. After successful login, go to the stored intended destination (e.g. /my-bookings) or stay on the current page. Auto-logout opens the modal (SIGN IN tab) with the reason message instead of navigating to /login. /login and /register routes render the same modal as fallbacks — no separate plain auth pages as the default experience. Password visibility toggle (small eye icon, not in the screenshot but explicitly required). Scoped modal CSS only — do not touch other pages' styling.
- CONSEQUENCE (flag to user): the modal offers customer sign-up only (the Admin/Customer choice was removed 2026-12-10); the /register page offers an Owner role, so new restaurant owners self-register from there.

## What was wrong before (for the record)
- UI_SPEC.md (quickdineout.com report) got these wrong vs the screenshots: hero eyebrow (said THE ART OF FINE DINING, real is EXQUISITE DINING EXPERIENCES), cuisine eyebrow/categories/counts (said FIND YOUR FLAVOR + French/Japanese/Italian/Indian/Mexican/Chinese with counts, real is CURATED SELECTION + Italian/Sushi/French/Rooftop/Steakhouse/Vegetarian, no counts), trending eyebrow (said CURATED FOR YOU, real is CURRENTLY TRENDING), club (said dark panel, text-left/image-right, 3 different benefits, JOIN THE CLUB button; real is white bg, image-left, 2 benefits), newsletter (said white "Stay in the Culinary Loop"; real is black "Join the Culinary Inner Circle").
- UI_SPEC_VERCEL.md (second Vercel report) was worse: invented a different hero ("Dine Extraordinary."), gold SEARCH TABLES with Time field, image cuisine cards, "Most Booked This Week", black club panel. The frontend was wrongly rebuilt to it on 2026-12-09 23:10-23:15 and has now been RESTORED to the phase-2 base (from /tmp/quickdine3.tar.gz) so it can be corrected against THIS spec.
