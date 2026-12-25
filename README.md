# King Chingaya Design — local website

## Current state — café heading and owner palette, 23 December 2026

The homepage opens on the café photograph with the studio name cut out of it; the owner's section drawing is
in Working Together and the house model with its two people is in Services. Where the older sections below describe another heading, colour, menu, layout, footer or image
size, this section wins.

- **Inquiry form.** Three pages with a progress bar (`.form-page`): contact, spaces, details. Services, spaces, budget, timing and up to ten photos (made smaller in the browser). Sending is
  described under "Inquiry sending" below. Where it is not connected, the form opens an email to Heather with the answers.
- **Palette.** Dry Sage `#A9B18F`, Stone Brown `#5C574F`, Ivory `#FBFFF1`, Powder Blue `#B4C5E4`, Graphite `#3B3A38`, set
  once in `:root` of `styles.css`. `scripts/recolor_logo.py` makes the logo in these colours from the untouched original.
- **Layout.** The menu is always displayed (one line on phones, no logo, no drop-down). Photographs are plain rectangles; only the
  café heading and the closing band have a wave. Working Together and Services share `.kc-scene` and `.kc-glass`; text on
  the glass must keep 4.5:1 over the photo, which `browser_probe` measures.
- **Lightweight images.** Pages show the WebP copies in `assets/web/`, never the masters in `assets/film/`,
  `assets/brand/` or `assets/people/`. After changing a displayed master run `python3 scripts/pack_web_images.py --write`,
  then `python3 scripts/build_scene_overlays.py --write`; a new image also needs adding to `PHOTOS` in the first script.
  The homepage downloads about 3.9 MB in full (37 MB before). Lato is served as WOFF2.
- **Walking people.** Only each person's seated pose loads with the page. `app.js` requests the walking frames once the
  page has loaded, and never under reduced motion or data saving. If they arrive while the couple is already in view, the
  couple stays seated and the walk plays the next time the scene comes into view.
- **Inquiry messages** appear inside the field they are about and are scrolled into view. The page only says an inquiry
  arrived after the mail server accepted it.
- **Cache versions.** After editing `styles.css`, `app.js` or `inquiry.js`, update its `?v=` (first 12 characters of its
  SHA-256) in both pages; `tests/test_site.py` names the expected value.

### Inquiry sending

Built and tested locally on 24 December 2026; **not yet public.** A login-protected test copy runs in the Vercel project
`king-chingaya-design`, and the owner confirmed a real inquiry through it that day. The browser makes photos
smaller and sends them one at a time to `api/photo.mjs`, which keeps each in private Vercel Blob storage. `api/inquiry.mjs`
then sends one email to heather@kingchingaya.com through Gmail with Nodemailer, photos attached and the visitor as the reply
address, and deletes the stored copies. The storage deletes anything forgotten after a day. The recipient is fixed in
`server/inquiry.mjs`. Limits: 10 photos, 4 MB each after shrinking, 18 MB together.

At each "Next", `api/progress.mjs` keeps the answers so far in the same private storage and sets a 30-minute timer
(`PATIENCE_MINUTES`, Vercel Queues). When it runs out, `api/unfinished.mjs` emails them to Heather as "Unfinished inquiry …
(page 1 of 3)", unless the inquiry was finished or a newer page was saved meanwhile. A finished inquiry also leaves the time of sending under the
hashed address for a day, so answers kept before a reload are not reported. The timer's note holds no answers. A waiting
reminder stays with the deployment that set it, so after a changed Gmail password only new ones use it. Photos
go only with a finished inquiry. If keeping the answers fails, the visitor is not held up and nothing is claimed.

`scripts/build_site.mjs` copies only the files the pages use to `public/` and switches direct sending on when the project has
all of these settings; otherwise the form keeps opening the visitor's own email:

| Setting on Vercel | What it is |
| --- | --- |
| `GMAIL_USER` | The Gmail or Google Workspace address that sends the messages |
| `GMAIL_APP_PASSWORD` | An app password for that account (needs 2-Step Verification). Never put it in this repository or a chat |
| `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN` | Added by Vercel when a **private** Blob store is connected to the project |

The two Gmail names also work in small letters. A setting has to cover the environment that is deployed (Preview for a test
copy), and changing one needs a new deployment. Before opening the form to the public, add a firewall rate limit for `/api/` in the
project (the limit in the code only covers one running copy) and send yourself a real inquiry with photos. Vercel's free plan
is for non-commercial use. Dependabot proposes package updates once `.github/dependabot.yml` is on the default branch.

`npm ci`, then `npm run test:inquiry` and `node tests/inquiry_delivery_probe.mjs` run the real code against local stand-ins for
Gmail and the storage. Passing them is not evidence that an email reached a real inbox.

Checks, with `python3 scripts/preview_server.py --port 4184` running and `PLAYWRIGHT_MODULE` set to an installed
Playwright `index.mjs` if it is not found on its own: `python3 tests/test_site.py`, `python3 tests/test_latest_layout.py`,
`python3 tests/test_preview_server.py`, then `node tests/<name>.mjs` for `browser_probe`, `green_motion_probe`,
`latest_feedback_probe` and `inquiry_delivery_probe`. `docs/design/history/check-20261108.py` compares the site with the approved drawings
and needs the local registry `.git/design-current.json`; the café layout is newer than the last drawing in this repository.

An HTML/CSS/JavaScript website whose pages have no dependencies, updated from Heather’s supplied PDF
and subsequent feedback. The visual direction is **Feedback 1** (`Feedback 1.pdf`, 3 October 2026),
which supersedes Feedback 3 and Feedback 2 by explicit user confirmation. It is
recorded, with the earlier rounds, in [`docs/approved-brief.md`](docs/approved-brief.md).
The current design is the owner-approved film direction of 8 November 2026 in
`docs/design/history/film-direction.html` and `docs/design/history/film-inquiry.html`. Radlush Bold headings,
Lato body text, green copy and logo, warm stone panels, a compact footer, and alternating
image/text sections carry the site. The 2:1 hero preserves the original model and uses
subtle tree distortion and original water texture across the full L-shaped pool.

Ten image-only gallery frames glide continuously: three across on desktop, two on tablet,
and a swipe preview on phones. A resting finger, keyboard focus, a modal, a hidden or offscreen gallery
or reduced motion pauses animation. The owner had the footer motion button removed on 24 December 2026. The full-image viewer
retains keyboard navigation and uncropped images. Film-style images are AI-edited derivatives
of supplied renders, not claims of completed-project photography; provenance is in
`assets/film/provenance.json`. The later warmth and bedroom-crop refinements are recorded
in the owning drawing. Kind Words from Clients was removed for now on 23 December 2026.

About Heather has two paragraphs. Working Together keeps its image fixed. Services are
Room Refresh, Renovations, New Builds, Commercial Interiors, Decor + Styling,
and Hourly Consultation. The owner had all prices removed on 24 December 2026. Get in touch (Contact in the phone menu) opens `start-a-project.html`.

The design registry is `.git/design-current.json`; `docs/design/rulings.json` records the owner’s
approval and later direct asset/color instructions. `python3 docs/design/history/check-20261108.py` verifies shared
tokens and exact carried header/main/footer/CSS. Dark theme is a design-review aid, not a
website preference. Changes are local, not published.

## Current local verification — film direction, 8 November 2026

The real static-site browser gate passes **543/543** checks at five widths, including
navigation, every viewer image, keyboard focus, no-JavaScript fallback, scene animation,
form validation/review/edit and truthful unconfigured delivery. No page errors or external
requests occurred. Eight whole-page light/dark text audits have zero contrast failures;
water and tree rendered pixels move on the real clock. Exact design carry, original asset
integrity, standalone plan and preview-server tests pass. Service-response injection checks
cover offline, rejected, malformed, unconfirmed and successful responses (15 assertions);
these are mechanism tests and do not establish actual email delivery. The real-clock
green/motion suite passes 70 checks, including full-pool coverage and negative controls
for the former square-only pool and blank repeated gallery frames.

## Previous green-motion verification — superseded candidate

Final actual-site acceptance: **596/596** existing browser checks and **61/61** green/motion
checks pass. Coverage includes five screen widths, all viewer images, local inquiry validation,
keyboard/touch navigation, reduced motion, no JavaScript, actual timed carousel advance/pause/
resume/wrap, rendered pool motion, stable accordion imagery and a compact phone footer.
No browser errors or external requests. Static asset/generator and exact design-carry checks pass.
The fixed-image negative control restores the old stretch behavior and proves the regression
assertion rejects it. Earlier reported passes below belong to their prior candidates.

Local serving: `python3 scripts/preview_server.py --port 4184` wraps the existing
standard-library static server with the platform socket backlog. The older Python 3.9
CLI server's five-connection queue reset 10 of 24 concurrent asset requests in the
real loopback probe; the replacement served 24/24 exact-byte responses without retries.
This uses the same default adopted by Python 3.15 ([socketserver documentation](https://docs.python.org/3/library/socketserver.html)).
Regression: `python3 tests/test_preview_server.py`. Run browser checks serially.

## Approved palette verification — 8 November 2026

Final actual-site browser run: **586/586 passed**, with no console/page/network failures.
Static structure/assets/generator, JavaScript syntax and design/flow checks also pass.
The full run covers five widths, reduced motion, keyboard/lightbox paths, inquiry validation,
review/edit/confirmation/reset, hashes, no-JavaScript content and the standalone floor plan.
This verifies the approved palette plus the gallery loading repair, not the pending editorial layout.
The CSS repair removes `aspect-ratio:auto` from gallery images so HTML dimensions reserve
space before lazy decoding. Its real-browser regression failed before and passed after.
An existing footer test referenced an undefined measured rectangle; that instrument is fixed.
Earlier failed runs are preserved in the local evidence folder; final report is
`verification/latest/browser-report.json`. Preview-server regression and its negative control
verify the local connection-capacity repair described above.

## Earlier heading verification — 8 November 2026

Static structure/asset/generator gate, JavaScript syntax and design/flow check pass.
The full browser run completed in 74.67 seconds: 561/567 passed. Its only six failures
were the new heading test using getBoundingClientRect on SVG mask text (zero screen
bounds despite correct rendering). Corrected to getBBox scaled by the SVG viewport;
`PROBE_ONLY=photo-heading node tests/browser_probe.mjs` then passed 44/44 checks across
all five widths plus reduced motion. Product code did not change between these runs.
The original failed report and focused recovery are preserved in the local heading
and brand-direction evidence folders; `verification/latest/` holds the current run. This is combined
full-run and focused-recovery evidence, not a second full-suite green run.

Local browser smoke also exercised the inquiry validation/review/edit/confirm/reset at
1440/390/320px with zero overflow or page/network errors. Screenshots in `docs/design/`
match the approved photo-heading reference. The form remains local-only.

Returning-visitor verification also caught stale cached app.js in the existing review
tab. The HTML now pins app.js and styles.css with content hashes in their URLs. The
static gate enforces those hashes; after editing either asset, update its `?v=` value
to the first 12 hexadecimal characters of its SHA-256. This prevents a new document
from executing an incompatible cached entrance controller.

## Historical design (Feedback 1; superseded where noted above)

- **Opening screen: plan-only entrance & oval Enter cursor.** The first screen displays the conceptual Dallas
  residence floor plan. The former "Step inside" button has been completely removed. The floor-plan link
  (`a.enter-plan`) is the sole entrance control for pointer, touch, keyboard, and no-JS fallback. On desktop
  fine-pointer devices, a custom oval `.enter-cursor` (104×52px, noticeably width > height) appears when hovering
  over the plan, hiding the native cursor only while the replacement is active; `pointerleave` restores the native
  cursor immediately. Hovering does not trigger site entry; clicking the plan enters `#main`. Keyboard navigation
  (`Tab` + `Enter`, `ArrowDown`), mouse wheel scrolling (`deltaY > 0`), and touch gestures retain native interaction
  and full accessibility without any replacement cursor.
- **Staged entrance reveal.** Under `prefers-reduced-motion: no-preference` and script enhancement,
  the floor-plan elements reveal progressively: walls and trees appear at start (0s), fixtures and
  flooring after 0.55s, and furniture after 1.65s. All finite reveal animations conclude within
  4.5s, leaving clean static vectors without continuous loops. Under reduced motion or without
  JavaScript, the complete diagram displays statically from the start.
- **Inline SVG entry contract.** The entrance plan is staged between `<!-- FLOOR_PLAN_START -->`
  and `<!-- FLOOR_PLAN_END -->` as an inline `<svg class="floor-plan" aria-hidden="true" focusable="false">`
  with viewBox (typically 1600×1200 or derived) and stage groups `.plan-shell`, `.plan-fixtures`,
  and `.plan-furniture`. During model and generator integration, a placeholder `<img>` is safely
  accommodated until the generator phase runs.
- **Header logo placeholder and brand section.** In the top header navigation, the former black text
  wordmark is replaced with an explicit, elegant `[ LOGO ]` placeholder (`a.wordmark.logo-placeholder[data-placeholder="logo"]`)
  with an accessible home link brand label (`aria-label="King Chingaya Design, home"` and screen-reader text).
  Section `#brand` features the expanded sage band (`#78926d` / `--sage-band`), where the large live white title
  “King Chingaya Design” sits almost touching the bottom of the band within bounds readable with no unintended
  clipping at all widths (`padding: max(64px, 12vw) 0 max(4px, 0.5vw)`).
- **Stronger green typography & delicate black gallery titles.** Main page text uses a bolder, stronger green
  (`--ink: #1c4424;` font-weight 500 for body, 600 for headings and nav links). Computed WCAG contrast (relative
  luminance, same formula as `tests/test_site.py`): 10.1:1 on paper `#f8f5ee`, 8.9:1 on the pale sage process band
  `#e2e9d9`. As an intentional exception, gallery image titles are styled in delicate black (`#111111`, 17.3:1 on paper,
  font-weight 350, fine letterforms) with refined thin rules.
- **Scene people in EVERY scene with 64-frame hero walk/chat and 32-frame interior motion.** By the user's
  explicit direction (3 October 2026), animated realistic, diverse people appear across EVERY scene on the
  website: the hero architectural model and all nine gallery studies. Each scene receives a generated decorative
  inline SVG overlay (`.scene-overlay`, `aria-hidden="true"`, `focusable="false"`) produced deterministically by
  `scripts/build_scene_overlays.py` from `assets/people/scenes.json`:
  - **Hero visualization (study-1):** In the top home intro section, the hero image "Architecture in miniature"
    (`assets/brief/architectural-model.webp`, 1800×1092, raster unchanged) spans the page at top with its own aspect
    ratio. Its overlay uses `preserveAspectRatio="xMidYMid slice"` matching the image's `object-fit: cover`. Nathan
    and Carla arrive together in the backyard: during the first half of the sequence (`move_until: 0.5`, 2.2s of 4.4s),
    they walk east into the backyard; at 2.2s they stop, turn toward each other, and chat for the remaining 2.2s
    while holding position (zero position change after stop while chat frames continue). Their strips hold 64 distinct
    frames rendered in Blender from licensed Renderpeople scans (Nathan animated 003 and Carla rigged 001).
  - **Gallery studies 1–9:** Inside each `a.study-image`, a matching `.scene-overlay` uses `preserveAspectRatio="xMidYMid meet"`
    to align precisely with the photo raster. Interior studies feature 32-frame motion strips at 192×256 or 256×384,
    animating seated and standing figures (both Nathan and Carla appear across the studies for a diverse group).
  - **Placement & occlusions:** Each actor is nested as `<g class="scene-actor"><g class="actor-move"><svg class="actor-sprite"><g class="actor-frames"><image class="actor-strip">`,
    scaled by `body_height / visible_body_height` with ground shadow ellipses under foot anchors and stationary
    occluder clips via `visible_path` evenodd clipPaths defined outside the moving group so architectural occluders
    (tables, railings) stay fixed while figures move behind them.
  - **Lightbox integration:** In `#study-viewer`, `.viewer-stage` clones the active study's generated overlay with
    `xMidYMid meet` letterboxing matching `#viewer-image`'s `object-fit: contain`, rewriting all IDs and clipPaths
    with a `viewer-` prefix to prevent collisions. Opening or changing studies replays the scene once as an explicit
    user interaction; closing the viewer cleans up the overlay and stops animations while the gallery thumbnails remain in their finished state.
  - **Runtime & accessibility:** Each overlay plays its single 4.4s sequence once when it actually intersects the
    viewport (IntersectionObserver, threshold 0.15; gated on `.motion-ready`). Hiding the page pauses animations in place
    (`.document-hidden`), resuming without restart. Without JavaScript or under `prefers-reduced-motion: reduce`,
    all figures rest statically on their LAST frame at their END position (chat rest pose), ensuring complete visibility
    without missing content.
- **Restaurant studies cluster.** Gallery studies 7, 8, and 9 (`restaurant-window.png`, `restaurant-booths.png`,
  `restaurant-counter.png`) are arranged into a coherent cluster: studies 7 and 8 sit side by side with a slight
  vertical offset, and study 9 sits wider underneath centered, closer grouped than unrelated gallery works,
  transitioning to a tidy contiguous stack on mobile without caption collisions.
- **See-through arrow affordances.** Image open arrows in the gallery are 44px hit targets on a mostly transparent
  disc (`rgba(248, 245, 238, .35)`, no backdrop blur) with a thin arrow (`font-weight: 300`) and a hairline edge; the
  disc becomes near-opaque on hover and keyboard focus so it stays findable without distracting from the image.
- **Refined vine and flower clusters.** A single finer, thinner jasmine strand passes through the
  letters of the brand name using front and back layering of `assets/brand/jasmine-vines-v1.png`.
  Hanging flower clusters bloom dynamically along the strand without fixed cluster count
  assumptions. Continuous sway animations have been removed to prevent infinite loops once settled.
- **Marketing DOM cleanup.** The "View full floor plan" link, pause-motion control (`.motion-toggle`), and
  the entrance "Step inside" button have been excised completely from the marketing page DOM, stylesheets, and
  scripts, keeping the presentation uncluttered.
- **Standalone full plan for review.** `floor-plan.html` is retained as an unlinked review artifact.
  It renders the complete architectural plan unrotated and uncropped at its natural aspect ratio
  (derived dynamically from the SVG viewBox), providing links to inspect the raw SVG, download it,
  and return to `index.html#main`.
- **Section headings and copy (8 November 2026).** Large plain-text headings retain the existing
  styling and section order: `01 Design Philosophy`, `Gallery`, `02 About Heather`,
  `03 Working Together`, `04 Services`, and `Start a project`. The five process rows run
  from `01 | Listen` through `05 | Live`. The supplied philosophy opening and collaborative
  Imagine copy are restored; Room Refresh is the sole service, starting at $350.
  The form button reads `Submit` and retains the local-only review flow.
  The older poetic subheadings and philosophy taglines remain removed.
- **Floor-plan model and space planning.** Architectural planning integrates a single-storey Dallas residence
  with sixteen named spaces (`assets/brand/floor-plan-model.json`): central courtyard, kitchen with a narrower pantry
  and a laundry/utility room entered directly from the kitchen, dining room, living room with coat closet and direct
  entry, a three-bedroom program (primary bedroom with primary bath and dressing, guest bedroom, and a second guest
  bedroom in the former gallery, both guest rooms with closets, sharing a guest bath), and two hallway/sitting
  spaces. The kitchen island seats three stools; the plan workflow maintains the aisle and clearance measurements.
  Dimensional flexibility confirmed by the user resolves prior measurement blockers.
- **Inquiry delivery (supersedes local-preview-only behavior).** The separate page reviews
  name, email, optional phone, project type and details. (Superseded on 24 December 2026: see "Inquiry sending".)
  Until activation, it refuses to claim delivery and retains a direct email fallback.


Five process steps and the Room Refresh service remain. Logo and portrait spaces are reserved.
Instrument Sans is a bundled stand-in for the reference face.

## Run locally

```sh
python3 scripts/preview_server.py --port 4184
```

Open <http://127.0.0.1:4184/>. The standalone review plan is at <http://127.0.0.1:4184/floor-plan.html>.

**Publication status.** Feedback 2 was verified and opened as a draft pull request:
<https://github.com/sweetcheeks72/heatherkingchingaya-design/pull/1>. **Feedback 1 and Feedback 3
are local only.** They have not been pushed, published or deployed. The original checkout is
preserved.

## Render the people sprites (coordinator step, before the gates)

The shared all-scenes contract (`research-people/all-scenes-contract.txt`) defines `assets/people/scenes.json` (contract version 1, duration 4.4s) across study-1 through study-9:
- **Hero scene (study-1):** Nathan and Carla walk into the backyard during the first half (`move_until: 0.5`, 2.2s of 4.4s), then stop, turn, and chat for the remaining 2.2s. Renders 64 frames per strip at 192×256 with measured foot anchors and body boxes.
- **Interior gallery scenes (studies 2–9):** 32-frame motion strips at 192×256 or 256×384 animating seated and standing figures (diverse figures across Nathan and Carla) in the raster's pixel space.
- **Provenance & safety:** Only rendered PNG sprites and JSON metadata live in `assets/people/scenes/`. Raw 3D models (FBX, textures, `.blend`) remain strictly outside the site in `research-people/` and are never published.

After rendering the strips, the deterministic generator builds or verifies the SVG overlay blocks:
```sh
# Generate and inject scene overlay SVG blocks into index.html
python3 scripts/build_scene_overlays.py --write

# Verify that index.html matches the generated output (byte-identical)
python3 scripts/build_scene_overlays.py --check
```

## Verify

```sh
python3 tests/test_site.py                 # static gate; requires Pillow
# or: python3 -m pytest tests/test_site.py
node --check app.js
node --check tests/browser_probe.mjs
node --check tests/green_motion_probe.mjs
SITE_URL=http://127.0.0.1:4184 node tests/browser_probe.mjs
SITE_URL=http://127.0.0.1:4184 node tests/green_motion_probe.mjs
```

**Historical verification (before the November copy update): All 774/774 sandboxed Chrome checks passed across 1440, 1024, 768, 390 and 320 pixel widths. Strict static checks, both deterministic generators, 267 geometry checks, 10 program checks and 96 rendered-asset checks passed. All nine scene compositions and the desktop/mobile opening sequence were visually reviewed.**
Both the static gate (`tests/test_site.py`) and the comprehensive browser gate (`tests/browser_probe.mjs`)
have been fully adapted to the Feedback 1 requirements. The suite verifies:

- **Static structure and semantics:**
  - Approved numbered headings and five numbered process rows, with Gallery and Start a project unnumbered
  - One Room Refresh offering, requested copy and Submit label; old taglines and poetic subheadings stay absent
  - Green header and nav with WCAG contrast verification (≥ 4.5:1 small text, ≥ 3:1 brand name)
  - Expanded green band and thinner vine geometry
  - Clean excision of `.motion-toggle` and `.floor-plan-link` from marketing DOM, styles, and script
  - Safe inline SVG entrance contract (`<!-- FLOOR_PLAN_START -->` / `<!-- FLOOR_PLAN_END -->`, stage groups `.plan-shell`, `.plan-fixtures`, `.plan-furniture`)
  - Floor-plan model integration (`assets/brand/floor-plan-model.json`): required rooms, geometry and routes
  - Standalone `floor-plan.html` structure and return links
  - Scene people in EVERY scene: generated SVG overlays in the raster's pixel space across the hero and all nine
    gallery studies (`study-1` .. `study-9`), figures placed from measured metadata (`scale = body_height / visible_body_height`),
    finite single 4.4s sequence gated on `.motion-ready` and `.scene-active`, observer trigger and hidden-page pause wiring in `app.js`,
    ground shadow ellipses under foot anchors, stationary occluder clips via `visible_path` evenodd clipPaths outside moving groups,
    and base transforms resting on LAST frame at END position for no-JS and reduced motion
  - Lightbox integration: `#study-viewer .viewer-stage` clones the active study's generated overlay with
    `xMidYMid meet` letterboxing matching `#viewer-image`'s `object-fit: contain`, rewriting all IDs and clipPaths
    with a `viewer-` prefix to prevent collisions, replaying the sequence once on open/change, and removing the clone on close
  - See-through gallery arrow (alpha .30–.40, no blur, 44px)
- **Browser probe execution (headless Chromium with sandbox enabled):**
  - Viewports: 1440×900, 1024×768, 768×1024, 390×844, 320×700
  - Custom `.enter-cursor` on desktop fine pointers; absence of replacement cursor on touch/mobile
  - Entrance via mouse click, keyboard navigation (`ArrowDown`, `Tab` + `Enter`), mouse wheel, and touch swipe
  - Staged reveal animation timings (0s, 0.55s, 1.65s, complete ≤ 4.5s) without infinite sway loops
  - Scene people overlays at every viewport (figure height in source pixels, raster alignment, observer trigger,
    strip dimensions, diverse cast with both Nathan and Carla across scenes)
  - Hero walk and chat sequence pass (1440×900): static until the stage intersects (precondition), first-half walk into the
    backyard (move and frames change), midpoint arrival at 2.2s, second-half stationary chat with ZERO position change while
    frames continue to advance, pause and resume-in-place when the page is hidden (`.document-hidden`), finished state within 4.5s;
    captures 3 hero timepoint screenshots (`hero-scene-t0`, `hero-scene-t2200`, `hero-scene-t4400`) and the 9 gallery scene screenshots
  - Standalone `floor-plan.html` verified directly with dynamic aspect ratio derived from SVG viewBox
  - Gallery editorial layout: uncropped image aspect ratios, white space, varied positioning, overlap ≤ 15%, no caption/image or caption/caption collisions
  - Visual artifact prevention: screenshots captured from document top (`(0, 0)`) with document-coordinate clipping to prevent offscreen fixed skip-link artifacts
  - Inquiry isolation, local mailto link, zero network leaks, no cookies/storage, and 44px tap targets

Browser reports and screenshots are output **only** to `verification/latest/`. Prior evidence in
`verification/feedback-2/` and `verification/feedback-3/` remains untouched.

*Model attribution:* Claude Code Opus 5.5 implemented the initial UI redesign and static gate. Fable 5.1 authored the earlier real-person render pipelines, scene overlay generator, runtime/lightbox integration and initial tests. Following Fable's CLI session-limit diagnostic, the user explicitly authorized AGY Gemini 3.8 Flash (High), which authored the all-scenes Blender renderer and placement manifest and finished the browser checks and documentation. Coordinator receipts distinguish completed and interrupted runs.

*Historical (Feedback 3 and Feedback 2, not proof of this revision):* Feedback 3 previously passed
504/504 browser checks (`verification/feedback-3/browser-report.json`); Feedback 2 passed 276/276
checks (`verification/feedback-2/`).

## Inquiry and content status

See "Inquiry sending" at the top. Real delivery and public hosting remain unverified.

Gallery descriptions are accessible alt text. The floor plan is
a dimensioned architectural concept drawn from a feet-based model; no code compliance or
permit-readiness claim is made. Asset provenance and integrity hashes are in
`assets/brief/manifest.json`, `assets/brief/feedback-2-manifest.json` and
`assets/brand/manifest.json`.

## Links page (/links), 24 December 2026

`links.html` is the page for social profiles; it is not in the menu. `links.js` asks `/links-data`
(`api/links.mjs`, `server/links.mjs`) for the three newest Substack posts and the shopping links in the owner's
Google Sheet. The sheet needs the columns Name and Link; Photo, Note, Group and Show (No hides a row) are optional.
Its code goes in `SHEET` in `server/links.mjs`; while that is empty, the shopping section stays hidden.
`/links-data` is outside `/api/` on purpose, so visits to this page never use up the form's spam limit.
`/instagram` and `/tiktok` show the same page for the two profiles, fed by the same sheet. They mark their Substack links
(`utm_source`) and the way to the form (`?from=`; nothing is stored in the browser), so an inquiry starts with "Came from: Instagram links page".
Test: `node --test tests/links.test.mjs`.

## Motion, 24 December 2026

- Opening: the whole photo is there first; the spare photo around the letters slowly disappears
  from left to right (`cutting`
  in `app.js`, a canvas); outlines by `scripts/build_cutout_letters.py`. The page rests on the finished heading.
  It plays again whenever a reader scrolls back up to it.
- People in the exterior model: start when they are properly on screen, sit, and begin again in a continuous loop.
- Heron: flies in from the right on slow, unbroken wingbeats each time the Working Together drawing is scrolled to and settles into its own place (`flight` in `app.js`); frames cut from
  the owner's drawing by `scripts/build_heron_flight.py`.
- Texts and photos of each section rise softly into view the first time they are scrolled to (`emerge` in `app.js`).
- None of it plays when a device asks for reduced motion.

## Visit counts, 24 December 2026

Vercel Web Analytics is switched on for the project (free plan: 50,000 events a month, 30 days of history). The build adds its
script to the pages of the public site only (`scripts/build_site.mjs`). `/instagram`, `/tiktok` and `/links` count separately.
