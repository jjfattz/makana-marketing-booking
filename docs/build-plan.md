# Makana: build plan

The real product, built from the mockup in `mockup/` and the decisions in `docs/product-notes.md`. The template language is Liquid.
**Domains**: Makana is `makanamarketing.com` (`app.` for the dashboard, `api.` for the API); free customer websites are
`<handle>.makana.marketing`. Details in "Domains" in `docs/product-notes.md`.
**The goal for the dashboard is a faithful port of the mockup**: same markup, class names, wording and layout, filled with
real data. Where a mockup feature isn't real yet, the product says so ("planned") instead of pretending.

## Repository

| Folder | What it is | Runs on |
|---|---|---|
| `packages/core` | Domain types and validation (accounts, roles, tours, orders, bookings, settings, sites, themes), pricing and tax maths, sample tours | everywhere (only `@makana/core/calc` and `@makana/core/roles` are safe in the browser) |
| `packages/platform` | Adapters for Firestore, Cloud Storage, SendGrid, Stripe, Twilio, Certificate Manager, Cloud Monitoring and sign-in tokens, each with a local version for development and tests | services |
| `packages/themes` | The Liquid theme engine, theme check, publishing, and **Harbor**, the default theme | services |
| `services/auth` | Email one-time codes (SendGrid) and Firebase custom tokens | Cloud Run behind API Gateway |
| `services/api` | The dashboard API, guest booking on websites (`routes/book.ts`, and the `<makana-*>` components in `src/embed/v1.js`), guest payment and booking pages (`/pay/*`, `/b/*`), scheduled jobs (`jobs.ts`), webhooks (`webhooks.ts`) | Cloud Run behind API Gateway |
| `services/edge` | Serves published customer sites by host name from Cloud Storage | Cloud Run behind the load balancer and Cloud CDN |
| `apps/dashboard` | The admin dashboard (React + Vite), built to static files for a bucket | Cloud Storage behind the load balancer |
| `apps/website` | Makana's public website at makanamarketing.com (#31): plain HTML and `site.css`, no build step | Cloud Storage behind the load balancer |
| `infra/` | Terraform, the service Dockerfile and the deploy guide for Google Cloud | |
| `scripts/` | `dev.ts` (everything locally on one port, plus the job runner), `seed.ts` (sample business), `make-staff.ts`, `website.ts` (`npm run website`, previews `apps/website` on :8790; its test is `scripts/test/website.test.ts`), `make-logo-svg.py` (the vector logo, traced from the PNG), `compare/` (mockup screenshots), `make-logo-assets.py` (cuts the logo files from the designer's PNG) | your machine |

TypeScript throughout. Services run their `.ts` files directly on Node 24 (type stripping, so only erasable syntax;
relative imports end in `.ts`). Locally everything runs in one process with an in-memory database saved to `.data/`.

## Status (2026-12-11)

Nothing is deployed. Everything runs locally with `npm run seed && npm run dev`. `npm run check` passes (130 tests).

| Area | State |
|---|---|
| Brand: the Makana crown logo | Built (2026-12-11). In the open sidebar, the crown mark followed by the white MAKANA MARKETING wordmark (`.brand-word` in `App.tsx`, added the same day at the owner's request); in the icon rail, the crown alone. The crown mark (`Logo` in `apps/dashboard/src/ui.tsx`) also in the workspace switcher, the HQ menu item and the setup page; the full MAKANA MARKETING lockup (`LogoFull`) on the sign-in page (white lettering, over the photo) and the request-access page; the crown as the favicon and Apple touch icon. Same in the mockup. Vector (SVG) versions of every file, traced from the PNG, are in `apps/dashboard/public/brand/` and used by the public website (`scripts/make-logo-svg.py`). See "The Makana logo" under Decisions |
| Sign-in, workspaces, roles and permissions | Built. Email codes, 7 roles, per-area view/edit levels (`packages/core/src/roles.ts`), API keys (`sk_test_…`/`sk_live_…`) that act as a role |
| Tours (list, editor with all tabs), categories, media | Built and compared with the mockup. Categories (#22, `apps/dashboard/src/pages/Categories.tsx`) has the mockup's table (drag handle, category with main image, tour count and gallery photo count, page address, Published / Hidden), the URL pattern card and the callout; dragging a row or pressing ↑ / ↓ on its handle sets the order websites list categories in; the drawer has the mockup's main image and gallery. See "Category order, gallery and URL prefix" below |
| Websites: sites, pages, menus, redirects, Liquid themes, visual and code editors, publishing, edge | Built (milestone 1). The list is the mockup's preview cards (#16, `Websites` in `apps/dashboard/src/pages/Websites.tsx`): a browser frame in the main theme's colours with the home page's hero art (`themePreview` in `packages/themes/src/preview.ts`, sent as `preview` by `GET /sites`), name, Live / Setting up, the address with a lock or the domain's SSL / DNS pill, pages in the live build (`deploy.pages`), visits and booking rate for 30 days (#8), version and when published, and the "Add a website" card, which opens the same create dialog as before. Analytics (#17): Google Analytics 4 and Meta pixel IDs per site on the site page's Overview tab (the mockup's Analytics card), their tags in the `<head>` of every published page, and a purchase event with the order's value from the Makana checkout (see "Website analytics" below). The site page (#18, `SitePage` in `Websites.tsx`) has the mockup's header (Live / Setting up and SSL pills above the name; the address, live version and when; Visit site; "Publish N changes" from `GET /sites/:s/status`) and opens on the **Overview tab**: KPIs (visits, booking rate and revenue for 30 days with the change from the 30 days before; Largest paint labelled Planned), visits per day, top pages, the Health card from real checks and the Analytics card; a site that isn't live gets the mockup's callout pointing to Domains & SSL, and opens on Domains & SSL while its domain is still connecting (see "Website Overview tab" below). The **Embeds tab** (#19, `EmbedsTab` in `Websites.tsx`): the script tag with the account handle, the calendar and book button with copyable snippets (the tour grid and cart are labelled Planned, #55), a live preview of the real `<makana-calendar>` in the site's theme colours, and **Allowed sites** (add a domain, optionally credited to a reseller partner; remove), which the booking API enforces (see "Embeds and allowed sites" below). The **Deploys tab** (#20, `DeploysTab` in `Websites.tsx`; it was called Publishing): every build with its Live or Failed pill, what it changed and who (or "Auto · tour change"), the build time and when; **Roll back** and **Roll forward** with the mockup's confirm dialog on the newest 10 builds, which point the site's addresses at that build's files without rebuilding; and the **Publish catalog changes automatically** toggle. The header's Publish button opens the **publish dialog**, which follows the build's real steps. Menus are a card on Pages & URLs now (the mockup has no Menus tab); `?tab=menus` and `?tab=publishing` still land on the right tabs. See "Deploys, rollbacks and auto-publish" below. The **visual editor** (#21, `apps/dashboard/src/editor/Editor.tsx`) was compared with the mockup's `#editor-main`: with nothing selected the right panel is the mockup's page panel (title, address, visibility Published / Draft with Password labelled planned, SEO title, meta description, Hide from search engines and a search-result preview; tour and category templates point to each tour's Pages & SEO tab); the desktop preview lays out at 1280 px and is scaled to fit, so Harbor shows its full header instead of the ☰ button; and the editor saves by itself, with the mockup's "Saving…" / "All changes saved" in the top bar instead of a Save button (see "The visual editor saves by itself" below) |
| Custom domains (`services/api/src/domains.ts`, Domains & SSL tab) | Built (#7). Connect a domain (and its www), the records to add with found / not found per record, Check again, "Email these to my web person", checks every few minutes from the job runner, then a Google-managed certificate in the load balancer's certificate map, then live. Domains table (primary, redirects, free address) with SSL and DNS status, Make primary, Remove, Force HTTPS and HSTS. "Domain or SSL problem" alerts; HQ's domain list and Retry API. Locally DNS and certificates are simulated (see "Custom domains" below). Planned: pointing nameservers to Makana. Never run against real Certificate Manager yet |
| Website visits (`services/api/src/visits.ts`) | Built (#8). Every published page sends one cookie-free beacon with its path; bots, headless browsers, framed pages (editor, previews) and pages not served from the site's own live hosts don't count. Counted in memory and written in batches per site and day (`stats/{day}` with `pages`). Booking rate is website orders ÷ visits, per site and per page (the page the guest booked on). `GET /sites/traffic` (Websites list columns) and `GET /sites/:s/traffic` (KPIs, visits per day, top pages, for the Overview tab, #18). Reports' "By website" reads the same days. Sample history from the seed. Unique visitors and referrers aren't counted |
| Orders, order page, bookings, calendar, manifests, check-in, customers (with import) | Built. Small fixes from the mockup comparison (#23): Customers sorts by most recent activity ("Last booking" is when they last ordered, see below) and the seed tags customers Repeat, VIP and Kamaʻāina; the order page's tax line names the rate ("Hawaii GET 4.712%", `taxLabel`) and phone orders show the business's line under Channel; the Orders tabs sit flush on the toolbar; relative times come from one helper (`timeAgo`). Held seats show on departure rows ("36/300 · 2 held"), and a fresh seed has two guests mid-checkout to show it |
| Guest booking on websites | Built (#5). `<makana-calendar>` (dates, times, prices, seats left) and `<makana-book>` (a button) from one script, `/v1/embed.js`, added to every hosted page and to editor and share previews (checkout is off in previews). The overlay takes tickets and add-ons, holds the seats, asks the tour's checkout questions, pickup, waiver signature and policy agreement, then takes the card (Stripe Elements on the connected account; test cards locally) and places the order through `placeOrder`. Tours paid by deposit charge the deposit; "pay on arrival" tours book without a charge. 3D Secure challenges are handled (the overlay and the payment page). Planned: file uploads at checkout, waiver signing for the other guests, pickup fees, request-to-book and waitlists. Allowed sites and partner credit for embeds are built (#19): the components only run on the business's Makana sites and the domains it allows, and orders from a domain credited to a reseller carry that partner |
| Point of sale, payment links (`/pay/:token`), refunds, cancellations, reschedules, receipts | Built. Card payments use Stripe in production and test cards locally |
| Stripe Connect (`services/api/src/connect.ts`, `routes/stripe.ts`) | Built (#6). Express accounts made by HQ provisioning or "Connect with Stripe", onboarding through account links (Settings → Payments & payouts and the welcome checklist), status synced on return and from `account.updated`. Destination charges with Makana's fee; resale with a supplier on Makana is a platform charge plus transfers (supplier net, seller the rest less the fee), reversed on refunds. Payout, refund-in-Stripe and dispute events. HQ "Send Stripe onboarding link" API (`POST /hq/accounts/:id/stripe-link`); the button waits on the Accounts drawer (#10). Never run against real Stripe: test keys first (see `infra/README.md`). "Recent payouts" in Settings is still an estimate from orders |
| Makana plan billing (`services/api/src/billing.ts`, Settings → Makana plan) | Built (#9). Stripe Billing on Makana's platform account; the per-booking fee stays on Stripe Connect. Every new account starts a 30-day trial with no card (a provisioning step); without a card Stripe pauses it and adding one charges the first month. Card on file (Stripe's card field with a SetupIntent, 3D Secure handled), upgrades charged the prorated difference at once (nothing changes if declined), downgrades at the end of the paid month (or cancelled by choosing the current plan), real invoices with Paid / Due / Failed, "Pay now", failed-payment and trial-ending notices by dashboard and email, start again after Stripe cancels. HQ: "Waive the first month", plan changes now or at renewal and coupons (`PATCH /hq/accounts/:id`, `/hq/coupons`), real MRR and trials (`/hq/overview`, `/hq/plans`), "Plan payment failing" and "Trial ended without a card" attention items. Locally a fake Stripe keeps its state in `devBilling/` and the job runner lets its time pass (renewals, retries). Never run against real Stripe yet |
| Partners & resale (resellers, suppliers, commissions, payouts) | Built for partners inside one account. A supplier partner linked to its Makana account (`partner.accountId`, set by Makana or the seed, never by the account) is paid by Stripe transfer. The cross-account network directory, which would set that link, is planned |
| Promotions (promo codes, automatic discounts, gift cards) | Built and applied to orders: promo code and gift card fields in Point of sale, automatic discounts in every quote, uses and limits counted, gift cards redeemed as payment. Website checkout has promo code and gift card fields too. "Selected days" automatic discounts have no days to pick yet, so they never match |
| Reports, Notifications | Built |
| Settings: business, profile, team & roles, email & SMS, payments, taxes & fees, notification rules, policies & waivers, developers & API, plan, audit log | Built and compared with the mockup section by section |
| Webhooks | Built. Signed events for orders, bookings, check-in, customers and availability (list and payloads at the top of `services/api/src/webhooks.ts`), retries, 7-day success rate and Healthy / Retrying / Failing in Settings → Developers. The seed's two endpoints and the retrying Zapier send are sample data |
| Guest emails and texts | Templates with real variables (guests, meeting point, check-in time, signed "manage booking" link to `/b/:token`) |
| Scheduled jobs (`services/api/src/jobs.ts`) | 24 h and 2 h reminders, thank-you emails, expired payment-link alerts, daily summaries, webhook retries. Cloud Scheduler every 5 min in production; every minute in `npm run dev` |
| Alerts | Per-teammate rules for dashboard, email and text (quiet hours respected). Raised for: new booking, booking over $500, cancellation/refund, departure 90% full, payment link expired, website publish failed |
| Taxes | Rates can apply to all tours or only chosen tours (those tours use their own rate instead); mixed orders tax each line at its own rate |
| Onboarding | Request access form (linked from the sign-in page), review and approval in Makana HQ, welcome checklist |
| Makana HQ | **Every HQ page is built: Platform overview, Access requests, Accounts, Domains & services, Support, Plans & fees and Audit log** (`apps/dashboard/src/pages/Hq.tsx`). Requests: Open / Approved / All, the request drawer (checks, plan, free address, internal note), Ask for info, Decline, and Approve, which shows what each provisioning step actually did. Accounts (#10): the mockup's columns (account with owner · since, type, plan, Stripe, status, sites, bookings 30 d), search by business, owner or domain, status and plan filters, and the account drawer (KPIs, owner, Stripe with what it still needs, the owner's last sign-in, subscription) with Open in support mode (logged), Send Stripe onboarding link, Resend owner sign-in invite, Change plan (plan, when, coupon, audit note) and Suspend / Reactivate. Status words come from `accountStats` in `routes/hq.ts`: Active, Onboarding, Attention (Stripe restricted), Suspended. Planned and labelled so: texting the Stripe link, a message to the owner and a second admin's approval when suspending. Platform overview (#11, `HqOverview`, `GET /hq/overview`): headline and KPIs (gross bookings and platform fees for 30 days with the change from the 30 days before, MRR with paying and trial counts, live websites with those made in 30 days, certificate problems), gross bookings by week, the 90-day onboarding funnel (requests, then the accounts made in those 90 days) with its biggest drop and domains waiting on DNS over 3 days, services, needs attention (failing plan payments, trials ended without a card, Stripe restricted, domain and certificate problems, waiting requests, high and urgent tickets), accounts by plan and account types. Platform fees are labelled Estimate: each account's plan percentage of its bookings, with cash sales and refunded fees not taken off. The real fee of each card charge is on `order.charges[].fee`, but the seed's orders have no charges, so switching needs seeded charges too. Domains & services (#12, `HqInfra`, `/hq/infra`): the custom domains table (every business's own domains, not free addresses, with certificate status in the mockup's words: Active, Waiting on DNS, Provisioning, Failed: <Google's reason>, Problem: <reason> for a live domain whose records broke; expiry; Retry, which re-checks now and replaces a failed certificate), the Services table (api, auth and edge on Cloud Run with p95 latency, 5xx share and instances over the last hour from Cloud Monitoring; then Firestore, SendGrid, Twilio, Stripe and Certificate Manager, which are only checked for being set up and say Configured or Not set up), and "How requests flow", rewritten to Makana's real architecture. Locally the Cloud Run numbers are sample numbers labelled Sample (on the overview's Services card too). The Status page button is labelled Planned (#38). Never run against real Cloud Monitoring yet. Support (#13, `HqSupport`, `/hq/support`): the tickets table (ticket with number and account, priority, status, assignee, age), the ticket drawer (assignee and status change at once, the conversation with internal notes, Reply, which emails the ticket's address and moves it to Waiting on customer, or adds an internal note when it starts with /note, and Open account in support mode), New ticket (`?new=1`, from the New menu and command palette; account, subject, priority, assignee, details, email the owner a copy), `?open=S-…` from the overview's attention items, the Active support sessions card (real sessions, refreshed every minute; the seed's one, Alana in Kona Reef Co., shows for 30 minutes after `npm run seed`, then ends as idle like any other) and the callout. Planned and labelled so: answers by email coming back into the ticket, and read-only support mode (#40; the card says Admin access and the callout says what's true). Plans & fees (#14, `HqPlans`, `/hq/plans`): the plans table (monthly, platform fee, websites, seats, accounts, MRR; ∞ for 1000 or more), a row opens the plan dialog (`?plan=<id>`, `?plan=new` for New plan: name, monthly price, fee, websites, team seats, Includes), Fee rules toggles that save at once, and Trials and coupons (the 30-day trial, active coupons with how many accounts have each, New coupon and Remove). Plan saves and fee-rule changes go in HQ's audit log with what changed. Planned and labelled so: the annual discount and "Visible on the pricing page" (there's no public pricing page). Audit log (#15, `HqAudit`, `/hq/audit`): When / Who / Action for the newest 500 entries, search (person, action or account, on the server) and Export, a CSV of everything the search finds (`GET /hq/audit?q=…&format=csv`). Every staff action writes an entry (see "HQ's audit log" below), and certificate events are written as `System`. Planned and labelled so: the nightly export to BigQuery (#45) |
| Public website, makanamarketing.com (`apps/website`) | Built (#31), not deployed. Home page (what Makana does, how to join, Request access and Sign in to `app.makanamarketing.com`), `/help` (help center: getting started, tours, bookings, payments, websites, domains, embeds, team and roles, plan, API), `/support` (Help & support in the dashboard, or `hello@makanamarketing.com`; theme support; guests go to the tour company), `/docs/themes/harbor` (every theme setting and section with its settings, and a developer reference), `/privacy`, `/terms`, `404.html`, `robots.txt`, `sitemap.xml`. No cookies or analytics. Served from a bucket behind the same load balancer (`infra/terraform/lb.tf`); `www.` 301s to the bare domain, `/request-access`, `/sign-in` and `/login` 301 to the dashboard. `scripts/test/website.test.ts` checks every page, every link, every makanamarketing.com link in the product and that the Harbor docs list every setting. The privacy policy and terms are drafts waiting on a lawyer and on the owner's legal details (see "The public website" below). SendGrid, Namecheap DNS, Stripe and Firebase setup are written up in `infra/README.md` for the owner to do (#66) |
| Deployment | `infra/` validated, never applied (the website's Terraform from #31 wasn't run through `terraform validate`: Terraform isn't installed where it was written). Includes the Cloud Scheduler job and gateway routes for `/pay/*` and `/b/*` |

## What's left, in order

Every item has a GitHub issue with the details, file pointers and a checklist: start from the issue, and close it in
the PR that finishes it. The list below came from comparing every dashboard page with the mockup on 2026-12-10.
For each dashboard page: screenshot it next to the mockup (below), port the mockup's markup, seed whatever data makes
it look right, and keep the honesty rule. Issues labelled `beta` are needed before the beta launch.

**Already matching the mockup** (only data differences): Overview, the Websites list, the website page's header, Overview, Embeds and Deploys tabs, Point of sale, Orders, the order page, Bookings,
Customers, Tours, Categories (#22), Partners & resale, Promotions, Reports, Notifications, Request access, HQ Platform overview, Access requests, Accounts, Domains & services, Support, Plans & fees and Audit log, the website editor (#21), and Settings and the tour
editor (checked earlier).

### Beta blockers
1. ~~Apply discounts to orders~~ Done (#3).
2. ~~HQ Access requests page~~ Done (#4). Approval now creates the Stripe Express account too (#6).
3. ~~Guest booking on customer websites~~ Done (#5). Allowed sites and partner credit done (#19).
4. ~~Stripe Connect Express for real~~ Done (#6). Before launch: run it once with Stripe test keys, confirm the
   merchant-of-record choice for resale (`on_behalf_of` = the seller) with Stripe. HQ's Accounts drawer has the "Send
   Stripe onboarding link" button (#10).
5. ~~Custom domains~~ Done (#7), with the bare `makana.marketing` redirect and reserved handles. Before launch: try
   one real domain against Certificate Manager on the first deploy (see "Custom domains" in `infra/README.md`).
6. ~~Count website visits~~ Done (#8). The site cards (#16) use `/sites/traffic`; the Overview tab (#18) uses
   `/sites/:s/traffic`.
7. ~~Makana plan billing~~ Done (#9): Stripe Billing for subscriptions, Stripe Connect for the booking fee (the
   owner's decision, 2026-12-11). Before launch: set up Billing in Stripe as in "Stripe" in `infra/README.md` and
   run a subscription through a test clock. HQ's Accounts drawer changes plans and coupons (#10); the overview shows MRR and trials (#11); Plans & fees edits plans, fee rules and coupons (#14).
8. ~~Set up makanamarketing.com: the public website~~ Done (#31): `apps/website`, its bucket and load balancer routes,
   and step-by-step owner instructions in `infra/README.md`. **Still for the owner before launch**: SendGrid domain
   authentication, DMARC and the `hello@` forward ("Email: makanamarketing.com in SendGrid"; sign-in codes need it),
   the DNS records at Namecheap with the first deploy ("DNS at Namecheap"), Stripe branding and public details, the
   Firebase authorized-domain check, copying the site to the bucket ("The public website"), and a lawyer's review of
   `/privacy` and `/terms` with the legal entity, governing law and retention periods filled in. Checklist: #66.

### Makana HQ (staff)
9. ~~Accounts page~~ Done (#10): the mockup's columns, filters and drawer with its actions.
10. ~~Platform overview~~ Done (#11). ~~Domains & services~~ Done (#12); a public status page for its button is #38. ~~Support~~ Done (#13); read-only support mode is #40. ~~Plans & fees~~ Done (#14). ~~Audit log~~ Done (#15); its BigQuery export
   and retention period are #45. The
   "Create account manually" drawer and provisioning dialog in `Hq.tsx` are shared by Accounts and Access requests.
11. Enforce plan limits: websites and team seats are only checked when an owner downgrades, so a business can add
    more than its plan allows; the text allowance is hard-coded by plan id. #43

### Websites
12. ~~Websites list: the mockup's preview cards~~ Done (#16).
13. ~~Google Analytics 4 and Meta pixel~~ Done (#17). Follow-up: show when saved IDs aren't on the live
    site yet (#48). No cookie banner for now (the owner's decision, 2026-12-11; see "Website analytics" below).
14. ~~Website page Overview tab: stats, health, top pages~~ Done (#18). Still planned there: page speed (Largest
    paint) and the CDN's cache hit rate, which need real measurements (Chrome UX Report or the site's own beacon,
    and Cloud CDN logs or Monitoring).
15. ~~Website page Embeds tab: script, components, allowed sites~~ Done (#19). The tour grid and cart components
    are still planned (#55).
16. ~~Deploy history with Roll back and auto-publish~~ Done (#20). Follow-ups: Pages & URLs in the mockup's two-column
    layout, with the URL structure card (#57); purge the CDN after a publish or rollback, so changes are live in seconds
    rather than within 5 minutes (#58).
17. ~~Editor: page settings panel, and render the desktop preview at desktop width~~ Done (#21). Small differences
    left from the comparison, no issue yet: the mockup's Header and Footer groups have no drag handles or "Add
    section"; its sections show a `{ }` badge when their code is customized, and its section panel has "Save as
    reusable section" and a theme switcher in the top bar (none of these exist in the product yet). Password-protected
    pages are labelled planned in the page panel; they need a password on the page and a check in `services/edge`.

### Catalog and polish
18. ~~Categories: drag to reorder, URL pattern, page address column~~ Done (#22). Small differences left from the
    comparison, no issue yet: the mockup's drawer puts Sort tours by and Visibility side by side and has drag handles
    and thumbnails on the tours in a category (the product uses ↑ / ↓ buttons), and its Sort options include "Best
    selling", which the product doesn't have.
19. ~~Small fixes from the comparison (customer sort, relative times, tax label, spacing)~~ Done (#23). Left as is:
    Overview's Today's departures lists the day's first 7 departures, so by afternoon it shows ones that have left
    and a hold on a later departure only shows on Bookings; the mockup's list looks the same. Phone lines: the product
    knows one business number, so phone orders say "Main line · <Settings → Business phone>"; telling several lines
    apart needs call tracking, which isn't planned yet (no issue).

### Later
20. **A polished, complete, SEO'd, fast, mobile-first makanamarketing.com** to replace the #31 placeholder: product,
    pricing (with real prices from the plans), comparison, help-article, developer-docs and blog pages, all static on
    Cloud Storage, with Lighthouse budgets. The owner's decisions (2026-12-11) are in the issue. #68
21. Website forms (Harbor's Inquiry form and Newsletter signup) are only saved (`accounts/{a}/submissions`): nothing
    emails inquiries to the section's "Send inquiries to" address, signups don't reach Customers, and no dashboard page
    lists them. The Harbor docs say so. #65
22. Public status page at status.makanamarketing.com, which HQ's Domains & services button will open. #38
23. Nightly export of the audit logs to BigQuery, a retention period, and the staff member's user id on each HQ
    entry. The page labels the export Planned. #45
24. Read-only support mode: staff in a business's account can only look until they give a reason, and each change
    goes in the business's audit log with it. Today support mode has Admin access. #40
25. ~~Logo source files: a vector logo and a square crown version~~ Done: traced from the PNG by
    `scripts/make-logo-svg.py` (see "The Makana logo" below). Not yet used by the dashboard and mockup, which keep the
    PNGs; switching them is a small change if wanted. A designer's own vector would still be more exact than a trace.
26. **Planned features shown as planned in the UI** (search the dashboard for "planned"): Slack delivery, sending email
    from the business's own domain, Stripe Tax, custom roles, profile photos, the network directory, extra tour
    policies, annual plan billing and a public pricing page (HQ's plan dialog), and AI (rewrite, suggestions, assistant). Supplier and reseller-request alerts arrive with the network.
27. **Docs and deploy**: every pull request updates this file and any other doc it touches (see "Keeping the docs
    current" below). After opening a pull request, wait for the merge and pull it into local `main` (see "After you
    open a pull request" in `AGENTS.md`); deploying and anything else risky is done by the user from detailed steps.

## Keeping the docs current

**Every pull request updates the docs, always.** This file is the context each new session starts from, so a pull
request isn't finished until the docs say what it changed: the Status row and date, What's left (strike through what's
done, add what you found), new Conventions and Decisions with their reasons, and anything left unfinished, faked or
estimated. `README.md`, `docs/product-notes.md` and `infra/README.md` change in the same pull request when it touches
what they cover. If nothing needs changing, the PR description says why. The full checklist is in `AGENTS.md`, which
`CLAUDE.md` loads; the pull request template repeats it.

**After a pull request is open**, the session finishes its turn first, with its summary, so the user sees the task is
done; the merge checks (every 30 seconds for 2 minutes) run as a background command that wakes the session when
they end, never in the foreground, where the session would look busy and the user wouldn't merge (the user's rule,
2026-12-11). If it hasn't merged by then, the session waits for the user to say "merged". Once it's merged, it pulls
`main` into the local checkout and runs the safe follow-up steps. When the
sample data changed, the session reseeds the `main` checkout itself (`npm run seed -- --reset`, stopping and restarting
`npm run dev` around it) instead of only recommending it. Risky steps, such as deploying, go to the user as detailed
instructions. Details in `AGENTS.md`.

## Comparing with the mockup

```sh
npm run dev   # with the sample data from npm run seed
SHOTS='[["dash-orders","dash:/orders"],["mock-orders","mock:#orders"]]' node scripts/compare/cdp.mjs scripts/compare/shoot.mjs
# Makana HQ pages: sign in as staff and use the /hq path as it is
WHO=jordan@makana.example SHOTS='[["dash-req","dash:/hq/requests"],["mock-req","mock:#hq-requests"]]' node scripts/compare/cdp.mjs scripts/compare/shoot.mjs
```

Pictures land in `.compare/` (ignored). Use `true` as the fourth item for a full-page shot. If another dev server
already has :8787 and :5173, run your own on other ports and point the script at it: `PORT=8797
DASHBOARD_URL=http://localhost:5183 npm run seed`, the same two variables for `node scripts/dev.ts --no-dashboard`,
`VITE_API_URL=http://localhost:8797 npx vite --port 5183` in `apps/dashboard`, then `DASH=http://localhost:5183` for
the screenshots. Needs Google Chrome (set
`CHROME` if it isn't at the macOS default path). Mockup routes are the `R.<name>` keys in `mockup/assets/pages-*.js`.

## Conventions

- Money is in cents; tax rates are fractions (`0.04712`); fee `amount` is cents, or a plain percent when `per` is `pct`.
- Days are `YYYY-MM-DD` in the account's time zone (Pacific/Honolulu for the sample). Order numbers start at #1001.
- `PATCH /settings` merges one level deep: send whole nested sections (`payments`, `taxes`, `policies`).
- The dashboard must not import values from `@makana/core` (it pulls in `node:crypto`); use `import type`, or values
  from `@makana/core/calc` and `@makana/core/roles`.
- Mockup CSS is ported verbatim into `apps/dashboard/src/app.css`; dashboard-only additions go in `dashboard.css`.
- One light visual style only: no dark mode and no system-theme switching.
- The seed (`scripts/seed.ts`) is the place to add data that makes a page look like the mockup. Some of it only shows
  for a while after seeding, like the real thing would: the active support session (30 minutes) and two guests'
  website checkout holds on today's later departures (the account's hold time, 15 minutes; #23). `npm run seed -- --reset`
  starts over; stop `npm run dev` first.

## Decisions made for the build

- **Hono** for the HTTP services: small, fast, typed, and the same code runs on Cloud Run or locally.
- **Zod** validates every request body against the domain schemas in `packages/core`.
- **One small document-store interface** with a Firestore version (production) and an in-memory version (development and tests). Paths mirror Firestore: `accounts/{id}/tours/{id}`.
- **Theme files**: base themes are read-only file sets in Cloud Storage. A business's edits are per-file overrides on top, indexed on the theme document, so updates can tell which files were customized.
- **Template JSON follows Shopify's format** (`sections`, `order`, `blocks`, `block_order`, `disabled`), so theme developers can bring what they know.
- **Liquid limits**: render time, parse size and memory limits, and own-property-only lookups, so a customer's template can't slow down or reach outside its data.
- **React** for the dashboard, reusing the mockup's stylesheet and class names so the product looks like the mockup the team approved.
- **The collapsed sidebar (icon rail) opens on hover, on keyboard focus and while the account menu is open, nothing
  else** (`body.rail .side` in `apps/dashboard/src/app.css` and `mockup/assets/app.css`). It used to open on
  `:focus-within`, so a link clicked with the mouse kept focus and held the sidebar open over the page after the
  pointer left; the user asked on 2026-12-11 for it to close again. It now uses `:has(:focus-visible)`, which browsers
  match for Tab but not for a mouse click, plus `:has([aria-expanded="true"])` so the account menu's sidebar stays put
  while that menu is open. Don't switch back to `:focus-within`.
- **The Makana logo** (added 2026-12-11 from the owner's "Makana Marketing Crown Logo": a gold crown with a white
  hibiscus and a teal wave over navy MAKANA MARKETING lettering). The designer's file is kept as
  `docs/brand/makana-logo-source.png`; `scripts/make-logo-assets.py` cuts it into transparent PNGs in
  `apps/dashboard/public/brand/` (copied to `mockup/assets/brand/`) plus `favicon.png` and `apple-touch-icon.png`.
  Its header says how to run it (Pillow and NumPy in a throwaway venv; the project doesn't depend on Python).
  - **The vector logo** (2026-12-11, at the owner's request; the designer never sent one). `scripts/make-logo-svg.py`
    traces the same PNG layer by layer into SVG: the gold crown (a metallic linear gradient whose stops are sampled
    from the original along the angle that fits its sheen best, 60°), the white hibiscus, the teal wave (gradient),
    the navy lettering and the gold rules. Outlines are rebuilt, not just traced: long edges become exact straight
    lines meeting in sharp corners (near-horizontal and near-vertical ones snapped to 0° / 90°), tiny steps at corners
    are collapsed, and curves are smooth; MARKETING's R and G use potrace's own curves. Files:
    `docs/brand/makana-logo.svg` (master), and in `apps/dashboard/public/brand/` `makana-logo.svg`,
    `makana-logo-reversed.svg`, `makana-mark.svg`, `makana-mark-square.svg` (the square version the designer was asked
    for) and `makana-wordmark-white.svg`, plus `apps/dashboard/public/favicon.svg`; copies go to `apps/website/`. 5–16 KB
    each. It's a faithful trace, not the designer's master: the gold has a little less contrast than the PNG's sheen,
    and the 41px-tall MARKETING letters are slightly soft when zoomed far in. The public website uses the SVGs; the
    dashboard and mockup still use the PNGs. Re-run it (Pillow, NumPy and potracer in a throwaway venv) if the source
    PNG changes.
  - **Versions by size.** The stacked lockup is too wide and its lettering too small for the 38px sidebar slot (and
    the icon rail is 76px wide), so small spots use the **crown mark**, and the **full lockup** is used only where
    there's room: the sign-in page and the request-access pages. The setup checklist page keeps the mark and
    "Makana · business name" (on white, where the white wordmark wouldn't show).
  - **The open sidebar** shows the crown, then the designer's **white wordmark** (MAKANA MARKETING with the gold
    rules, 150px wide, `brand/makana-wordmark-white.png`, cropped from `docs/brand/makana-wordmark-white-source.png`)
    in place of the "Makana · Booking & sites" / "Makana · Platform admin" text; the owner asked for it on
    2026-12-11. It has the `fade` class, so the icon rail shows the crown alone. The wordmark's alt text is "Makana".
  - **The crown sits straight on the background**, with no white tile behind it (the old "M" glyph had one). Its
    gold reads on the near-black sidebar and on white. The tiles in the workspace switcher and the HQ menu item keep
    their `--hq` navy background in HQ mode, which still marks HQ; the sidebar's light-blue HQ tile is gone (HQ still
    has the "Makana HQ" nav heading and workspace switcher, the support banner and the blue active-item bar; the
    sidebar's "Platform admin" subtitle went with the wordmark).
  - **Navy lettering only on light backgrounds.** Over a photo or a dark panel use `LogoFull reversed`
    (`makana-logo-reversed.png`, white lettering); on the sign-in photo it also gets a soft drop shadow.
  - The hibiscus stays white (it's kept opaque inside the inner gold triangle), so it shows on the dark sidebar.
    The tagline under the sign-in logo replaced the old "Makana · Booking & sites" there.
- **The editor preview is sandboxed.** The visual editor renders pages through the API and shows them in an iframe without same-origin access, so a theme's JavaScript can't read the dashboard's sign-in. Clicks in the preview and selections in the editor travel by `postMessage`.
- **The visual editor saves by itself** (#21; the issue left the choice open, and this matches the mockup). A second after the
  last change, `save()` in `Editor.tsx` writes the template, section groups, theme settings and custom CSS (theme
  files) and the page's own settings (`PATCH /sites/:s/pages/:id`); the top bar shows "Saving…", "All changes saved",
  or "Not saved" with Retry. ⌘S saves at once. Leaving, switching pages or opening Code saves first and only asks if
  that fails. This is safe because saving never changes the live site: only Publish does, and auto-publish skips a
  site with theme or page changes waiting (`autoPublish` in `services/api/src/sites.ts`). A page's **address is only
  sent when you leave the field or press Enter**, since each change adds a 301 redirect; a refused address (taken or
  not allowed) goes back to the saved one. After a 409 (someone else saved the theme) autosave stops and the link says
  Reload. Saves run one at a time; a save asked for during another waits, then saves what changed meanwhile.
- **The desktop preview renders at 1280 px and is scaled to fit** (`DESKTOP_WIDTH` and `PreviewFrames` in
  `Editor.tsx`), so a theme's desktop breakpoints apply even on a narrow canvas (Harbor collapses its header below
  990 px). Tablet (768 px) and phone (390 px) render at their real widths.
- **Saves are guarded by a theme revision number.** Every save sends the revision it started from; if someone else saved in between, the save is refused (409) instead of overwriting their work.
- **Upload limits follow Cloud Run's 32 MB request limit**: theme .zip files up to 30 MB, photos up to 20 MB, single theme files up to 4 MB.
- **API Gateway forwards the caller's token in `X-Forwarded-Authorization`**, which the API reads first.
- **API keys** are hashed (SHA-256) and found through an index document; a read key acts as an Accountant, a write key as a Sales rep, and a key can only reach its own account.
- **Scheduled work runs in the API**, triggered by Cloud Scheduler with an OIDC identity on a route the gateway never forwards. Each step records what it did before sending (`booking.sent`, `payLink.expiredNoticeAt`, `accounts/{a}/jobs/daily-{day}`), so repeats are harmless.
- **Guest "manage booking" links** are HMAC-signed tokens (key derived from `PREVIEW_SECRET`) valid for 400 days; no guest account or sign-in.
- **Per-tour tax rates replace, not add to, the general rates** for those tours. An order stores one `taxRate`; a line stores its own only when it differs.
  Since #23 an order also stores `taxes` (each rate's name and rate when it was placed, from the quote), so the tax
  line reads "Hawaii GET 4.712%" even if the rate is renamed later. `taxLabel` in `packages/core/src/calc.ts` makes
  the label for the order page and the receipt: the names and rates joined with " + ", "Tax" when lines are taxed at
  different rates, and "Tax 4.712%" for orders placed before `taxes` existed.
- **A customer's "Last booking" is when they last placed an order** (#23): `refreshCustomer` in
  `services/api/src/booking.ts` sets `customer.lastBooking` to their newest order's `createdAt` (an ISO time), not the
  date of their latest tour, which used to sort trips booked for next month first ("In 14 d"). The Customers list sorts
  by it (most recent activity, like the mockup) and shows "Today" / "3 d ago" in the account's time zone; the drawer
  shows the day. Older data stored a day key there; `dayOfIso` passes a bare day through unchanged, and a reseed
  replaces it.
- **One relative-time helper**: `timeAgo` in `packages/core/src/calc.ts` ("just now", "14 min ago", "4 hr ago",
  "3 d ago") is used by the API (Overview's Needs attention) and is the dashboard's `rel` in `kit.tsx`, so the same
  moment never reads "251 min ago" in one place and "4 hr ago" in another. Use it for new "… ago" text. (`ago` in
  `ui.tsx` still switches to a date after 30 days, for lists where that reads better.)
- **Alerts** are stored once per account with the events they belong to; each teammate's dashboard hides events they turned off, and email/text go out per teammate.
- **Webhooks** never wait on the endpoint during a sale: the first send runs in the background, and the job runner retries anything unfinished after 1 min, 5 min, 30 min, 2 h and 8 h.
  Events are sent from the booking service (`booking.ts`) and the session routes, so every way in (dashboard, API keys,
  guest pages) sends them; a failed send never fails the change that raised it. Orders the seed places are `quiet` and send nothing.
  `booking.updated` carries a `change` (`confirmed`, `rescheduled`, `cancelled`, `details`), since there is no separate cancelled event.
- **Discounts** (`discountsFor` in `packages/core/src/calc.ts`, applied in `quote`): they come off tickets, add-ons and
  pricing rules, never fees, and tax is charged after them. Only the biggest automatic discount applies; a promo code
  is added to it when that discount "combines with codes", otherwise whichever saves more wins (the order is placed
  without the code and the quote says why). Booked-ahead, group-size and not-filling discounts look at each booking;
  more-than-one-tour and first-booking ones at the whole order. A fixed amount comes off each matching booking, or once
  for the order. Each discount is its own line on the order (`order.discounts`); the order keeps that discount through
  reschedules, and lines added to an order later get none. A code is counted when the order is placed (in a
  transaction, so the last use of a limited code can't be taken twice) and given back if the card is declined.
- **Gift cards are a payment, not a discount**: tax is unchanged, and the amount is part of `paid`
  (`order.giftcards`). Cards are checked, the card charged for the rest, then the balances taken in one transaction;
  a failure undoes the steps before it. Refunds go back to the card or cash first and the rest back onto the gift
  cards. Turning off Gift cards in Settings → Payments stops redeeming them.
- **Guest booking** (`services/api/src/routes/book.ts`) is public, with CORS open to any site, and goes through the same
  `quote` and `placeOrder` as point of sale, so discounts, gift cards, emails, alerts, webhooks and reports all apply.
  On top of point of sale's rules it only sells what's marked for websites (tickets, add-ons, sessions), keeps to the
  tour's cut-off, booking window and guest limits, and checks required answers, the waiver signature and the terms box.
  Accounts and tours can be named by id or by handle and slug. Orders from a hosted site are `website` with the site;
  from anywhere else `embed`, with the page's host as the customer's source.
- **Seat holds** are documents (`accounts/{a}/holds/{id}`) that `departures` counts as held until they expire (the
  account's hold time, 15 min by default). The guest's own hold is ignored when their order is placed, then deleted;
  closing the overlay or leaving the page releases it. Tours with "Hold seats during checkout" off get no hold.
- **The components** are one plain script (`services/api/src/embed/v1.js`, served at `/v1/embed.js`) using shadow DOM,
  so a site's CSS can't break them; they take the page's `--button`, `--text`, `--line` and `--radius` (or `--mk-*`)
  colours. Stripe's card field sits in the page's own DOM and is slotted into the overlay. The theme engine adds the
  script to every hosted page with the account and site in its URL; other sites use `data-account` on the tag, and
  only work once the business allows them (see "Embeds and allowed sites" below).
- **Account provisioning reports each step.** `createAccount` (`services/api/src/routes/hq.ts`) returns what each step
  did (`done`, `failed`, `skipped` or `planned`), and HQ shows exactly that. Only creating the workspace can fail the
  whole call; a website or email that fails leaves a working account. Approving a request checks the free address
  first, so a taken one creates nothing. Account handles taken from a business name get a number added. Opening a
  New request in HQ moves it to In review.
- **Stripe Connect** (`services/api/src/connect.ts`). Every card payment is a PaymentIntent on Makana's platform
  account; Stripe Elements on guest pages and point of sale use the platform key, never the connected account. A
  direct sale is a destination charge (`transfer_data[destination]`, `on_behalf_of` the business) with Makana's fee as
  `application_fee_amount`. An order with resold tours whose supplier partner is linked to a Makana account with
  Stripe enabled is a platform charge (`transfer_group`, `on_behalf_of` the seller) followed by transfers with
  `source_transaction`: the supplier gets the line total less the seller's commission (`resale.earn`), in step with
  what's been paid, and the seller the rest less the fee. Each order keeps its charges and transfers
  (`order.charges`); `stripePayments/{pi}` and `stripeAccounts/{acct}` map Stripe's ids back. A transfer that fails is
  noted on the order and retried by the job runner (`stripePendingTransfers`).
  - **Makana's fee**: the plan's `feePct` of each charge, plus `feeFixed` on an order's first charge, at least 50¢ a
    booking when HQ's "Minimum fee" rule is on, never more than the charge; none on resale when "Charge platform fee
    on reseller sales" is off. Refunds take newest charges first; destination refunds use `reverse_transfer` and give
    the fee back only on a full refund with "Refund platform fee" on. Resale refunds reverse the supplier's transfer
    in proportion and the seller's for the rest, so Makana keeps its fee unless the refund is full and the rule is on.
  - **Onboarding**: Stripe's account links expire within minutes and would let anyone holding one change the payout
    bank, so they're made per visit and never emailed. Return and refresh both land on Settings → Payments &
    payouts (`?stripe=return` syncs the status, `?stripe=refresh` makes a new link); HQ's email links there too.
  - **3D Secure**: PaymentIntents use manual confirmation. When the bank asks for a challenge the API answers 402 with
    `details.action = 'authenticate'` and a client secret; the page runs `stripe.handleCardAction` and sends the same
    request with `paymentIntent`, which the API checks (amount, account) and confirms. Point of sale is MOTO, so exempt.
  - **Events** (`POST /v1/stripe/webhook`): signatures checked against `STRIPE_WEBHOOK_SECRET` (comma-separated, one per
    endpoint), each event id handled once. Refunds made in Stripe's dashboard are recorded from `charge.refunded` by
    comparing `amount_refunded` with what the order already has.
  - Locally `FakePayments` does all of this in memory: account links return straight to Settings with onboarding
    finished, `pm_card_authenticationRequired` asks for 3D Secure, and the seed's accounts keep their seeded status.
- **Custom domains** (`services/api/src/domains.ts`; adapters in `packages/platform/src/domains.ts`). A business's
  domain points at the same load balancer as `*.makana.marketing`: an apex gets A and AAAA records at the load
  balancer's addresses (`LB_IPV4`, `LB_IPV6`; AAAA is recommended, not required), a subdomain such as www a CNAME to
  the site's free address. A TXT record (`_makana.<domain>` = `makana-verify=<token>`, one per domain and its www)
  proves ownership, so nobody can claim a domain that already points at Makana. Each host gets a Certificate Manager
  DNS authorization (its `_acme-challenge` CNAME is shown with the other records), a managed certificate and an entry
  in the load balancer's certificate map (`CERT_MAP`); the URL map already sends unknown hosts to the edge.
  - **States**: `pending-dns` → (every required record found) `issuing-certificate` → (Google issues it)
    `active`, when `hosts/<host>` is written and the edge serves it. `error` is a failed certificate, or a live domain
    whose records stopped pointing at Makana for 3 checks in a row (one bad lookup never takes a site down). A live
    domain with a problem stays served. The TXT record may be removed after verification; the certificate CNAME must
    stay (renewals use it).
  - **Checks**: pending domains every job run (every 5 minutes; hourly after 3 days), issuing ones every run, live
    ones hourly. "Check again" and HQ's Retry check at once and replace a failed certificate. Records with extra
    values (an old host's A record) count as not found and say what to remove.
  - **Primary**: a new domain becomes primary once live (the free address until then); the edge 301s every other
    host of the site to the primary. Removing the primary falls back to the free address. Removed domains' certificates
    are deleted in the background (`domainCleanup/<host>`), retried by the job runner.
  - **Force HTTPS and HSTS** are per site and travel on the host records. Plain HTTP for customer hosts reaches the
    edge (Makana's own hosts redirect at the load balancer), which redirects unless Force HTTPS is off.
  - **Alerts** ("Domain or SSL problem"): a failed certificate, a live domain that broke, and once when a domain is
    still waiting on DNS after 3 days. Going live is a dashboard notification for everyone.
  - **Locally** DNS answers come from `devDns/<name>` documents and certificates are issued a minute after they're
    requested (`LocalDns`, `LocalCertificates`). `POST http://localhost:8787/dev/dns {"host":"<the domain>"}` adds the
    records a connected domain asks for; `DEV_DNS=system` looks up real DNS instead. The seed connects the sample
    domains through the same API.
- **Reserved handles**: free addresses that look like Makana's own (`RESERVED_HANDLES`, plus `makana-<reserved>`) are
  refused when creating a site and when HQ approves a request, and skipped when a handle is made from a name.
- **Website visits** (`services/api/src/visits.ts`). The CDN caches pages, so the edge never sees most views; instead
  `buildSite` adds a beacon to every page (not the 404 page): `navigator.sendBeacon(<api>/v1/visit/<a>/<s>?p=<path>)`,
  skipped when `navigator.webdriver` is set or the page is in a frame. No cookies, no visitor id, nothing about the
  visitor stored, so it's page views, not unique visitors. The API drops bot and script user agents, more than 120
  beacons a minute from one network per site, and any beacon whose Origin isn't a live host of that site (`hosts/<host>`,
  cached a minute), which rules out previews and copies of a page elsewhere. Counts wait in memory (`VisitCounter`) and
  are written one transaction per site-day: when the oldest is 15 s old (inside a beacon request, since Cloud Run gives
  CPU only during requests), from the job runner, from a timer, and on SIGTERM. A crash loses at most those seconds.
  `stats/{day}` = `{ day, visits, pages: { path: n } }`, at most 200 paths a day, the rest in `(other)`. Pages
  published before paths were sent still count for the site. A page's booking rate counts the website orders whose
  `landing` (the page the guest booked on) is that page; revenue is hidden from roles that can't see orders.
- **Website cards** (#16; `card` in `services/api/src/routes/sites.ts`, `themePreview` in
  `packages/themes/src/preview.ts`). `GET /sites` adds `preview` (`brand`, `accent`, `scene`, `image`) and `pages` to
  each site. The preview is read from the **main theme as it is now**, not the live build, so an editor save shows on
  the card at once. Brand is the background of the first dark colour scheme (Harbor's "Brand"), or the first scheme's
  link colour; accent is the first scheme's button colour; the hero is the first home-page section with an image
  picker or a `placeholder` setting (its image if one is chosen, else its placeholder art). These rules work for any
  theme without new theme settings; a broken file falls back to Harbor's look. `pages` is the number of pages in the
  live build, stored on the deploy at publish (`deploy.pages`); builds from before #16 are counted from their
  `_makana/site.json`. An unpublished site shows "Setting up" and "Not published yet" with no page count, rather than
  guessing what a build would contain. The address on the card is the custom domain once one is connected (primary
  first, then the apex), with the domain's SSL / DNS pill from `sslPill` while it isn't active; otherwise the free
  address. The seed gives Whale Season and Kona Night Dives their own colours and hero art (`setLook` in
  `scripts/seed.ts`) through the theme editor's API, matching the mockup.
- **Makana plan billing** (`services/api/src/billing.ts`; adapter `packages/platform/src/billing.ts`). Plan
  subscriptions are Stripe Billing on Makana's platform account, separate from Connect (the per-booking fee). Each
  account is a Stripe customer (`stripeCustomers/{cus}` maps it back) with one subscription; products are
  `makana-plan-<id>` and prices are found by lookup key `makana-plan-<id>-<cents>`, so changing a plan's price in HQ
  makes a new price for new changes while existing subscribers keep theirs until they change plan. Makana's copy is
  `accounts/{a}/config/billing` (`PlanBilling`) and `accounts/{a}/invoices/{id}`, written from Stripe's answers and
  events; `account.plan` stays the source of truth for limits and the booking fee.
  - **Trial**: 30 days, no card, `trial_settings.end_behavior.missing_payment_method = pause`. Saving a card on a
    paused subscription resumes it with a new billing anchor today (first month charged). A second subscription
    after one ended has no trial (`trialUsed`).
  - **Plan changes**: during the trial or while paused, free and at once. Upgrades: `always_invoice` proration with
    `pending_if_incomplete`, so a declined card changes nothing. Downgrades: the Stripe price changes at once with no
    proration (the next invoice is at the new price) and `billing.pending` switches `account.plan` when the paid month
    ends (job runner, or the renewal's subscription event). A pending downgrade is undone (back to `pending.from`)
    before any other change, so Stripe prorates from what was paid. Staff can also downgrade "now" (a credit).
  - **Coupons** are HQ's (`hqCoupons/{ID}`, also the Stripe coupon id; `FIRSTMONTH` is built in for "Waive the first
    month"). Stripe counts a coupon's months from when it's applied, so a coupon given during the trial waits
    (`coupon.waits`) and the job runner applies it 3 days before the trial ends.
  - **Failed payments**: Stripe's Smart Retries, then it cancels. Makana marks `failingSince`, notifies everyone in
    the dashboard and emails the owners on the first and last failure, and shows HQ attention items. Nothing is
    suspended automatically; that stays a staff decision. MRR counts active and past-due subscriptions after coupons.
- **Service health** (`packages/platform/src/monitoring.ts`, `services()` in `services/api/src/routes/hq.ts`). The
  numbers come from Cloud Monitoring, which Cloud Run fills on its own: `run.googleapis.com/request_latencies` (p95,
  per service), `request_count` by `response_code_class` (errors are the 5xx share, two decimals) and
  `container/instance_count` (now), over the last hour, read at most once a minute. A service is Degraded at 1% errors
  or more, which also raises a "needs attention" item on the overview (never for sample numbers). This replaced the
  API's in-process request timer (`metrics.ts`, removed), which only ever saw one instance. Locally and in tests
  `SampleMonitoring` returns fixed numbers with `sample: true`, and HQ labels them Sample, as #12 asked. Firestore,
  SendGrid, Twilio, Stripe and Certificate Manager aren't measured: their rows say only whether they're set up
  (Configured / Not set up) and show "—" for latency and errors rather than a made-up 0. API Gateway has no row yet:
  its metrics names haven't been checked against a real gateway.
- **"How requests flow" shows Makana's real architecture**, not the mockup's (which had Cloud Functions, Pub/Sub and
  separate checkout and email services that were never built). Change `FLOWS` in `Hq.tsx` when the infrastructure
  changes.
- **Support tickets** (`services/api/src/support.ts`, routes in `routes/hq.ts` and `routes/settings.ts`). Every way
  of opening one (Help & support, closing the account, HQ's New ticket) goes through `createTicket`, which takes the
  number from `hqCounters/tickets` in a transaction (`S-2300` up), so two tickets never share a number. A ticket keeps
  `email`, where staff replies go: the teammate who wrote in, or the account owner for tickets staff open. Messages
  carry `staff` (Makana's side) and `internal` (a reply that starts with `/note`: never emailed, kept as the status
  was). A reply that isn't a note sets Waiting on customer. Replies are signed with the staff member's name and sent
  from `MAIL_FROM`, so answers by email land in that inbox, not in the ticket: bringing them in needs inbound email
  (SendGrid Inbound Parse), labelled Planned in the drawer. Assignees are staff names (`GET /hq/staff`), as before.
- **Support sessions** (`hqSupportSessions/{uid}`, one per staff member, in `support.ts`). `withAccount` calls
  `touchSession` whenever staff use an account they aren't a member of, so opening an account by its URL counts as
  much as HQ's button (`POST /hq/accounts/:id/support`). It starts a session when there's none for that account
  (logged as "Viewed account in support mode" in the business's audit log and "Support mode · <account> · started"
  in HQ's), and otherwise moves `lastSeenAt` on at most once a minute per instance. A session ends on Exit in the
  banner (`POST /hq/support/end`), on opening another account, or after 30 minutes with no request; the end is logged
  in HQ's audit log with its length ("· 12 min · ended" or "· idle"). Idle sessions are tidied when HQ's Support page
  lists them, or when that staff member starts another. Support mode still acts as an Admin; read-only is #40.
- **Plans** (`plans/{id}`, `DEFAULT_PLANS` in `services/api/src/connect.ts` until the first save in HQ copies them
  into the database). 1000 websites or seats means unlimited (∞ in HQ, "Unlimited" in the plan dialog). A plan's
  `features` are the lines on its card in Settings → Makana plan: HQ's plan dialog writes the limit lines first ("5
  websites", "10 team seats", made from the limits so they always match), then the checked Includes. Includes are only
  words on the card; nothing is switched on or off by them. Changing a plan's price doesn't touch existing
  subscriptions: Stripe Billing gets a new Price (lookup key `makana-plan-<id>-<cents>`) the next time an account
  starts or changes to that plan. Changing the fee applies to every account on the plan from its next charge, since
  `feeFor` reads the plan each time. Two plans can't share a name (409). The fixed fee per order (`feeFixed`) has no
  field in the dialog (the mockup has none); it's kept as it is and shown in the table when set. Plans can't be
  deleted yet, since accounts point at them by id.
- **HQ's audit log** (`hqAudit/{id}`, written by `hqAudit` in `services/api/src/support.ts`). Every staff action in
  `routes/hq.ts` writes one line, `who` being the staff member's name: approving, declining and asking about requests,
  and what changed when a request is edited (status, internal note, checks); creating accounts, plan changes, coupons,
  suspending and reactivating (with the note), invites and Stripe links; support sessions starting and ending; domain
  retries; tickets opened, edited (status, assignee, priority), replied to and noted; plans, fee rules and coupons.
  A new staff action must add its own `hqAudit` call. Certificate events from `checkDomain` (`domains.ts`) are
  written as `System`: "Certificate issued · <host>" when a domain goes live, and the alert's title and reason when a
  certificate fails or a live domain breaks. Entries are never deleted and `uid` is empty (#45). Entries made in the
  same millisecond can list in either order. The business's log (Settings → Audit log) and HQ's are read by one
  helper, `auditLog` in `services/api/src/booking.ts`: newest 2000, `q` searches who, action and IP, `format=csv`
  downloads every match with any cell starting with `=`, `+`, `-` or `@` prefixed by `'` so a spreadsheet never runs
  it as a formula. The seed writes the mockup's older staff actions; its certificate lines come from connecting the
  sample domains.
- **Website analytics** (#17). Each site stores `analytics: { ga4, metaPixel }` (`SiteAnalytics` in
  `packages/core/src/schemas.ts`), '' when not connected, saved with `PATCH /sites/:s` (send both fields: the patch
  replaces the whole object). Only exact formats are accepted, because the IDs are written into a script: GA4 is
  `G-` and 6 to 12 letters or digits (stored in capitals), the pixel 10 to 20 digits. The dashboard repeats both
  patterns (it can't import core's values). Sites made before #17 have no field and get no tags.
  - **Tags**: `analyticsTags` in `packages/themes/src/build.ts` writes Google's gtag.js snippet and Meta's pixel base
    code (each sends a page view) at the end of `<head>` on every page `buildSite` makes, the 404 page included. So
    they reach the live site at the next publish, not on save (the save toast says so; a "not live yet" state is
    #48). The editor, its previews and share links render through `ThemeRenderer` and never get them, so editing a site
    never counts as traffic. Unlike Makana's own visit beacon, these tags set the providers' cookies. **No cookie
    banner for now**: the owner's decision on 2026-12-11, since the sites' guests are mostly in the US. Don't add one
    without asking. If EU or UK visitors become a concern, it's Google Consent Mode and Meta's `fbq('consent', …)`.
  - **Purchase event**: `trackPurchase` in `services/api/src/embed/v1.js` runs once when the checkout places an order
    and calls `gtag('event','purchase', …)` and `fbq('track','Purchase', …)` if the page has them. That covers
    Makana-hosted sites (tags from the IDs above) and any other site with its own GA4 or pixel where the components are
    embedded. Value is the order total the guest agreed to, tax and fees included, in the account's currency, even
    when only a deposit or nothing (pay on arrival) was charged; GA4 also gets `tax` and one item (the tour, quantity =
    guests, price = total less tax ÷ guests). The order number is GA4's `transaction_id` and Meta's `eventID`
    (`makana-<number>`), which they use to drop duplicates. The checkout response carries `order.tax` and
    `order.currency` for this, and the `makana:booked` DOM event now has them too, for Tag Manager setups.
  - **Not done**: a server-side Meta Conversions API or GA4 Measurement Protocol send (which would survive ad
    blockers), other ecommerce events (`begin_checkout`, `add_payment_info`), and Google Tag Manager containers.
  - The seed gives Kai Ocean Adventures `G-SAMPLE0001` (the mockup shows a GA4 ID and no pixel), a made-up ID so
    pages viewed locally don't report to anyone's real property. The owner approved it over the mockup's ID
    (2026-12-11).
- **Website Overview tab** (#18; `SitePage`, `OverviewTab` and `HealthCard` in `apps/dashboard/src/pages/Websites.tsx`,
  `GET /sites/:s/status` in `services/api/src/routes/sites.ts`).
  - **Numbers**: `GET /sites/:s/traffic?days=30` (visits.ts). Changes are against the 30 days before. Revenue is
    hidden for roles that can't see orders. The table shows the top 5 pages, as the mockup does (the API sends 10).
  - **Health card, real checks only**: SSL and DNS come from the site's domains (Makana's certificate and DNS for a
    site on its free address only). The booking widget row times a request from the browser to the public
    availability API the calendar uses (`/v1/book/:acct/tours/:tour/sessions`, for the first tour the site sells).
    Search indexing counts the `<url>`s in the live build's `sitemap.xml`, which `robots.txt` links. Submitting the
    sitemap to Google Search Console isn't done, so the row doesn't claim it. CDN says "cache hit rate planned".
    Largest paint is a KPI labelled Planned.
  - **"Publish N changes"** (`pendingChanges` in `services/api/src/sites.ts`) counts from timestamps after the live
    deploy's `createdAt`: pages (a new page's own template file is part of it; a draft only when the live build has its
    path, meaning it's being taken off), main-theme files (a revert, which removes the file's entry, counts once
    through the theme's time), a different main theme, redirects, and the site's tours and categories (their names
    and photos are built into pages). Menus, site settings that go into the pages (name, tours, URL prefixes,
    locale, analytics; not Force HTTPS or HSTS, which go to the edge at once) and deleted pages and redirects leave
    no timestamp, so the routes note them in `site.edits` (key → when, via `noteEdit`). It's a count of edited
    things, not a diff: saving a page twice counts once, and an edit undone by hand still counts until the next
    publish. A deleted page's template file stays in the theme and counts too.
  - **Default tab**: Overview, except a site that isn't live while a custom domain is still connecting opens on
    Domains & SSL, as the mockup does for Kona Night Dives.
  - **Not-live sites** get the mockup's callout (finish the domain in Domains & SSL, or publish) and still show the
    Health and Analytics cards below it, so the IDs can be set before the first publish. The mockup shows only the
    callout.
  - The seed edits the main site after publishing it (a redirect, the Private events page made public, a search
    description on the FAQ), so its button says "Publish 3 changes" like the mockup.
- **Embeds and allowed sites** (#19; `EmbedsTab` in `apps/dashboard/src/pages/Websites.tsx`, `/sites/:s/embeds` in
  `services/api/src/routes/sites.ts`, `embedAccess` in `services/api/src/routes/book.ts`).
  - **Per account, not per site**: the list is `settings.embeds.allowed` (`AllowedSite` in
    `packages/core/src/booking.ts`: `domain`, `partnerId`, `addedAt`, `addedBy`), because the script only names the
    account. Every site's Embeds tab shows and edits the same list, and says so. It's changed only through
    `POST /sites/:s/embeds/allowed` and `DELETE /sites/:s/embeds/allowed/:domain` (websites full access, written to the
    audit log); `PATCH /settings` could also replace it, as with any settings section.
  - **Strict by default**: an empty list means the components run only on the business's Makana sites. Nothing is
    deployed, so no existing embed breaks.
  - **The check is on the Origin header** of every `/v1/book/*` request. Allowed: the dashboard and API hosts (from
    `config.dashboardUrl` and `config.apiUrl`), every domain of every site of the account (`<handle>.localhost` too
    outside production), and allowed domains with their subdomains (`hostCovered` in `packages/core/src/util.ts`).
    No Origin (servers, curl) goes through: the goal is that other websites can't show or sell the tours, not to
    hide public availability. Origin `null` (sandboxed frames, such as the theme editor's preview) may read tours,
    sessions and quotes but not hold seats or check out. Refusals are 403 with `details.reason = 'not-allowed'`; the
    components then hide themselves and log the reason to the console once (`refused` in `embed/v1.js`).
  - **Domains** are cleaned by `embedDomain` (scheme, path and port dropped; test names such as `.example` and
    `.localhost` accepted, IP addresses not). Makana's own domains (`makana.marketing`, which would let every free
    site sell the tours, and makanamarketing.com) and the account's own site domains are refused with a reason.
  - **Partner credit**: an allowed domain can name a reseller partner. Checkout from it sends `partnerId` to
    `placeOrder`, so the order gets the partner, its commission, and the reseller's per-tour blocks and seat caps; the
    customer's source is "<partner> (embed)". Only an **active** reseller is credited; a paused or pending one leaves
    the site allowed but the order uncredited (the dialog says "not credited until active").
  - **Caching**: booking responses carry `Vary: Origin`, so a cached tour (its details are `max-age=60`) is never
    handed from an allowed site to a refused one. A guest's browser may keep showing the calendar for up to a
    minute after a domain is removed; holds and checkout are refused at once.
  - **The script tag shows the real URL**, `${API_URL}/v1/embed.js` with `data-account`, not the mockup's
    `embed.makanamarketing.com/v1.js`, which doesn't exist. The tour editor's "Booking button for other sites"
    snippet (`TourTabs.tsx`) was fixed the same way.
  - **Snippets and preview** use the site's tours: own tours before resold ones, most reviewed first (Turtle Canyon
    and Sunset Sail in the sample, as in the mockup). The preview loads the real script into the dashboard with
    `?preview=1`, so checkout is off there. The tour grid and cart are labelled Planned with no Copy button (#55).
  - The seed allows `halekaihotel.example` (Halekai Hotel) and `alohaconcierge.example` (Aloha Concierge), made-up
    domains, as the mockup lists them. The mockup's `kaioceanhawaii.com` row shows as a Makana site instead.
  - **Testing locally**: serve a page on another host name such as `http://hotel.localhost:5203` (Chrome resolves
    `*.localhost`) with the script tag from the tab, and allow `hotel.localhost`.
- **Deploys, rollbacks and auto-publish** (#20; `publishSite`, `restoreVersion`, `pruneVersions`, `pendingList` and
  `autoPublish` in `services/api/src/sites.ts`, `DeploysTab` and `PublishDialog` in
  `apps/dashboard/src/pages/Websites.tsx`).
  - **What a deploy records** (`Deploy` in `packages/core/src/schemas.ts`): `changes`, the labels of what it put live
    ("About us page", "Sunset Sail & Mai Tai Cruise", "Main menu", "Redirect /old", "New theme: Reef"; the first 20,
    with `changeCount` for all), worked out by `pendingList` before the build; `null` for a site's first publish and
    missing on deploys from before #20 (the tab shows "<theme> theme" for those). `byName` (the teammate) or
    `by: 'auto'` with `auto: 'tour' | 'category'`; `durationMs` from the start to live (local builds take under a
    second, so they show "<1 s"); `restored` (who made it live again, and when); `pruned`.
  - **"Publish N changes"** is now `pendingList(...).length`; the count and the rules didn't change (see "Website
    Overview tab" above).
  - **Rolling back or forward** (`POST /sites/:s/deploys/:d/restore`, websites full access) sets `site.liveVersion` to
    that build, marks it live and the old live one superseded, and rewrites the edge's host records. Nothing is
    rebuilt: live prices and availability come from the API anyway. Only a superseded build whose files are still kept
    can be restored (live and failed ones get 400, pruned ones 409). Rolling marks `publishedAt` as now, so the header
    says "v3 · just now". "Publish N changes" then counts from the restored build's time, so the edits made since
    show as waiting again. (In the seed, v1–v3 are dated back days while the sample catalog is stamped "now", so a
    rollback there shows a big count; with real data it counts real edits.)
  - **The newest 10 versions are kept** (`KEPT_VERSIONS`). After each publish, `pruneVersions` deletes the files of
    older builds (failed ones too, which may have uploaded part of a build) and marks them `pruned`; the tab says "Not
    kept" instead of offering them. The mockup's "kept for 90 days" isn't true, so the footer says 10 versions.
  - **Fixed with #20**: the old code deleted `<site>/v<n-10>` as a bare prefix, and on Cloud Storage `<site>/v1` also
    matches `v10`–`v19` and `v100` on, so publishing v11 would have deleted the live build. Prefixes now end in `/`.
  - **Auto-publish** (`site.autoPublish`, the tab's toggle, `PATCH /sites/:s`): the job runner (every minute locally,
    every 5 minutes in production) republishes a live site when its only waiting changes are tours and categories it
    shows, the newest is 2 minutes old (`AUTO_PUBLISH_QUIET_MS`, so a burst of edits makes one deploy), the live
    version is the newest good build (a rollback pauses it until the next publish by hand, and the tab says so), and
    the last automatic try didn't already fail on the same edits. Pages, theme files, menus and settings are never
    published for you: when any of them is waiting, the catalog edits wait too and go out with the next publish by
    hand. On for new sites, as in the mockup; sites made before #20 have no field, which means off. A failed automatic
    publish raises the "Website publish failed" alert like any other.
  - **The publish dialog** starts the build when it opens and polls `GET /sites/:s/deploys?limit=1` every half
    second; `publishSite` writes `step` (`render`, `upload`, `switch`) on the deploy as it goes, so the steps are real.
    A failed deploy keeps the step it stopped at; a theme error stops before there's a deploy, at "Check the theme",
    with the issues listed. The mockup's "Optimize 118 images" and "Purge CDN cache" steps are left out because the
    build does neither: photos are uploaded as they are, and Cloud CDN keeps HTML for up to 5 minutes (#58). Closing
    the dialog doesn't stop the publish.
  - **Menus moved into Pages & URLs** as the mockup's Menus card (one row per menu: "5 links · 3 in dropdowns", Edit).
    The rest of that tab's layout is still one column (#57).
  - The seed gives the main site a history like the mockup's, by real publishes: v1 first publish, v2 the FAQ page by
    Marcus Bell, v3 a Whale Watch Cruise edit published automatically, v4 (live) the Sunset Sail tour and About page by
    Leilani. v1–v3 are dated 6 days, 3 days and 26 hours back.
- **Category order, gallery and URL prefix** (#22; `Categories.tsx`, `/categories/*` in
  `services/api/src/routes/catalog.ts`, `keepOldAddress` and `movePrefix` in `services/api/src/sites.ts`).
  - **Order**: each category has `position` (0 first). A new category goes last; `POST /categories/order` with
    `{ ids }` (first to last) rewrites positions, and writes only the categories whose place changed, so a drag counts
    as changes to those categories for "Publish N changes" and auto-publish. `sortCategories` in
    `packages/core/src/schemas.ts` (position, then name) is used by `GET /categories`, `siteData` (so themes'
    `categories`, tiles and filters follow it), the main menu made for a new site and the editor's link list.
    Existing menus aren't reordered: menus are edited by hand, so the callout says "on your websites" rather than the
    mockup's "in site navigation". Categories saved before #22 have no `position`, which sorts as 0, then by name.
  - **Gallery**: `category.gallery` (up to 24 photos), `category.images` in themes; Harbor's Category section shows it
    as a carousel strip (setting "Show the category's gallery", on by default). Alt text comes from the photo in
    Media; the drawer says how many are missing it.
  - **URL prefix**: still per website (`site.categoryPrefix`). The card on Categories shows one field when every
    website uses the same prefix (saving sets it on all of them, one `PATCH /sites/:s` each) and one per website when
    they differ. Only teammates with Websites edit access can change it. `GET /categories/prefixes` gives each site's
    prefixes with catalog access alone, so the Page address column (the first website's prefix) works for every role.
    Changing `tourPrefix` or `categoryPrefix` on `PATCH /sites/:s` now redirects every tour or category page's old
    address to the new one and repoints menu links (`movePrefix`); the two prefixes must differ and the new one can't
    already hold one of the site's own pages. `keepOldAddress` also drops a redirect away from the new address, so
    changing a prefix or slug back and forth never leaves a page unreachable.
- **The public website** (#31; `apps/website`, `scripts/website.ts`, `scripts/test/website.test.ts`, the `website`
  bucket in `infra/terraform/main.tf` and its routes in `lb.tf`).
  - **Static files on a bucket, not a site built on Makana.** The issue left this open. A bucket behind the same load
    balancer is the dashboard's pattern, costs nothing extra, needs no Makana account or theme, and keeps Makana's front
    door up even if site hosting breaks. Moving it onto Makana later is possible; nothing links to the bucket itself.
  - **No build step.** Each page is a whole HTML file with the same header and footer copied in; `site.css` is shared.
    Links between pages are root-relative (`/help`), so they work from the 404 page at any path. Links to the dashboard
    are absolute (`https://app.makanamarketing.com/` and `/request-access`), so the local preview opens the real
    address. A new page needs its folder with an `index.html`, a line in `sitemap.xml`, and the header and footer.
  - **Clean addresses.** The product links to `/help`, `/support` and `/docs/themes/harbor` without a trailing slash.
    A Cloud Storage website bucket redirects `/help` to `/help/` when only `help/index.html` exists, so the deploy also
    uploads each page as an object without `/index.html` (`help`), with `Content-Type: text/html` ("The public website"
    in `infra/README.md`). This hasn't been tried on a real bucket yet; it's on the first-deploy checklist.
  - **Redirects** are in the URL map, not the files: `www.` → bare domain (same path), `/request-access` → the dashboard's
    form (same path; the mockup's HQ "Share request form" used this address), `/sign-in` and `/login` → the dashboard.
    `WEBSITE_REDIRECTS` in `scripts/website.ts` must list the same paths; the test compares them with `lb.tf`.
  - **The tests keep it honest.** Every page has one title, description, canonical URL and h1; every link resolves;
    every `https://makanamarketing.com/...` link anywhere in `apps/dashboard/src`, `packages` and `services` has a page
    (so a new link in the product fails the check until the page exists); and the Harbor docs mention every theme
    setting (`<strong>Label</strong>`) and every section with each of its own settings in its table row (labels with a
    bracketed note are matched without it; Colour scheme, Space above / below and Show on are covered once). Changing a
    Harbor section's settings means updating `apps/website/docs/themes/harbor/index.html`.
  - **Wording follows the product.** The help center and docs use the dashboard's real labels (tour editor tabs,
    Settings sections, Domains & SSL, Customize, Download .zip) and claim only what's built. Where something isn't, it
    says planned: inquiry emails and newsletter signups (#65). If a label changes in the dashboard, change it here too.
  - **Privacy and terms are drafts.** Written from the code (what's stored, IPs on forms and the audit log, cookie-free
    visit counting, Google Cloud, Stripe, SendGrid and Twilio, data in the US, closing an account by request), with
    Stripe's Connected Account Agreement paragraph. They don't name the legal entity, governing law or retention
    periods, which only the owner can decide; a lawyer should review them before launch. Update them when the product
    starts collecting something new.
  - **Brand files** are the vector logo's SVGs (mark, white wordmark, reversed lockup and `favicon.svg`), copied into
    `apps/website/` by `scripts/make-logo-svg.py`, plus `favicon.png` and `apple-touch-icon.png` copied from
    `apps/dashboard/public/`. Colours come from the logo (navy `#13283f`,
    gold `#c9a24a`, teal `#1f8a8a`); fonts are the dashboard's (Inter, Schibsted Grotesk, from Google Fonts, which the
    privacy policy mentions).
- **Text-message usage** is counted per month (`accounts/{a}/usage/{YYYY-MM}`) whenever any text is sent.
