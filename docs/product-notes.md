# Makana: product notes from the mockup

Notes on choices made in the mockup (`mockup/`), to review while we iterate. Nothing here is built yet.

## Domains

Decided by the owner on 2026-12-11. Both domains are registered at Namecheap.

| Address | What it is |
|---|---|
| `makanamarketing.com` | Makana's main domain: the public website, help center (`/help`) and theme docs |
| `app.makanamarketing.com` | The dashboard (and Makana HQ inside it) |
| `api.makanamarketing.com` | The API and sign-in service, including the Stripe webhook (`/v1/stripe/webhook`) |
| `makanamarketing.com` email | Sign-in codes and invitations, e.g. `hello@makanamarketing.com`, sent through SendGrid with SPF, DKIM and DMARC on this domain |
| `<handle>.makana.marketing` | Each business's free website address, e.g. `kona-night-dives.makana.marketing` |

Customer websites live on a separate domain from Makana's own on purpose. Those sites run each business's theme code,
so keeping them apart means a bad site can't get `makanamarketing.com` flagged by Google Safe Browsing or spam
filters, and the sites can't share cookies with the dashboard. It's the same split as Shopify (`myshopify.com`) and
GitHub (`github.io`).

In code, these come from `DASHBOARD_URL`, `API_URL`, `SITE_DOMAIN` and `WEBSITE_URL` (`packages/platform`) and the
Terraform variables `app_domain`, `api_domain`, `site_domain`, `main_domain` and `mail_from`. Sample people and businesses keep invented
`.example` addresses (`jordan@makana.example`, `kaiocean.example`) so seed data can never email a real inbox.

Done in #7: the bare `makana.marketing` and `www.makana.marketing` redirect (301) to `https://makanamarketing.com`
(load balancer host rules, and the edge as a fallback), and handles that would look like Makana's own (`www`, `app`,
`api`, `admin`, `help`, `support`, `mail`, `status`, `login`, `makana`, `makana-help` and the rest of
`RESERVED_HANDLES` in `packages/core/src/util.ts`) can't be chosen as a free address.

**The public website** (#31, 2026-12-11) is `apps/website`: static pages (home, `/help`, `/support`,
`/docs/themes/harbor`, `/privacy`, `/terms`) on a bucket behind the same load balancer, not a site built on Makana.
That choice keeps Makana's own front door working even if the site-hosting part of the product breaks, and needs no
account or theme of its own. `www.makanamarketing.com` redirects to the bare domain; `/request-access` and `/sign-in`
redirect to the dashboard. The home page sends businesses to the request-access form (Makana is invite-only, with a
30-day trial and no public pricing yet). Support is by Help & support in the dashboard or `hello@makanamarketing.com`.

Still to do before launch (#66), all by the owner from the steps in `infra/README.md`:
- Authenticate `makanamarketing.com` in SendGrid (SPF, DKIM, DMARC) and set up the `hello@` forward ("Email:
  makanamarketing.com in SendGrid").
- Add the deploy's DNS records at Namecheap ("DNS at Namecheap"), Stripe's branding and public details ("Stripe"),
  and check Firebase Auth's authorized domains.
- **Have the privacy policy and terms reviewed by a lawyer.** They're plain-language drafts written from what the
  product really does (data, providers, the Stripe Connected Account Agreement wording), and they leave out what only
  the owner can decide: the legal entity's name and address, governing law and where disputes go, and exact retention
  periods after an account closes.

## Brand

The logo, chosen by the owner on 2026-12-11: a gold crown with a white hibiscus inside its centre peak and a teal
wave under it, over **MAKANA** in navy capitals and **MARKETING** in spaced small capitals between two gold rules.
The dashboard shows the crown with the white MAKANA MARKETING wordmark beside it in the open sidebar, the crown
alone in small spots, and the whole lockup on the sign-in and request-access pages
(see "The Makana logo" in `docs/build-plan.md`). The product is still called Makana in the dashboard's wording.
The designer's file is `docs/brand/makana-logo-source.png`. The owner asked for a vector version on 2026-12-11:
`docs/brand/makana-logo.svg` and the other SVGs (including a square crown for app icons) are traced from that PNG by
`scripts/make-logo-svg.py`. The public website uses them; the dashboard still uses the PNGs. A vector straight from the
designer would still be the most exact master if one ever turns up.

## Platform admin: one app, a separate workspace

Recommendation: build the super admin area into the same dashboard as a separate **Makana HQ** workspace, not as a second app.

- Staff switch between HQ and any customer account from the workspace menu. Customers never see HQ.
- Gate it with a `platform_admin` custom claim, and check that claim in the API too (separate API Gateway routes for `/platform/*`). Hiding the menu is not security.
- Staff sign in with Google Workspace SSO and MFA, not the customer email-code flow.
- **Support mode** opens a customer's account as they see it. It is meant to be read-only by default, show a banner, and write start/stop and every change to both the platform audit log and the customer's audit log. Built so far (#13): the banner, sessions (start in both logs, end with its length in the platform log, shown live on HQ's Support page). Still planned (#40): read-only by default, a reason before any change, and each change in the customer's log; today support mode has Admin access.
- One codebase and one design system means every customer screen is automatically available to support.

## New account workflow

1. The business fills in the public **Request access** form (`#request-access`).
2. It lands in **HQ → Access requests** with automatic checks: website reachable, email domain matches, phone valid, state business registry lookup.
3. Staff approve, ask for info, or decline. Staff can also **create an account manually** for businesses they've spoken to.
4. Approving starts a provisioning job (Cloud Run job or Workflows) that retries each step: create the workspace and owner, create a Stripe Express connected account, reserve `name.makana.marketing`, load starter templates and tax defaults, then email the owner a sign-in code.
5. The owner lands on a **first-run checklist** (`#welcome`): connect Stripe, add a tour, check taxes, launch the site, invite the team.

## Sign-in with an emailed code

Firebase Auth / Identity Platform has passwordless *email links* but not 6-digit email codes, so Makana sends its own codes through the existing **SendGrid** account:

- A small Cloud Run `auth` service creates the code, stores only its hash in Firestore with a 10-minute TTL and a 5-attempt limit, and sends it with a SendGrid dynamic template from a Makana sending domain (SPF, DKIM and DMARC set up).
- On a correct code it mints a Firebase custom token, and the dashboard signs in with `signInWithCustomToken`.
- Rate-limit by email and by IP. Codes are single-use, and a new code cancels older ones.
- The SendGrid API key lives in Secret Manager. SendGrid event webhooks (bounce, block) flag the address so support can see why a code didn't arrive.
- The same SendGrid account can send guest emails (confirmations, reminders) from each operator's own authenticated domain later.

## Hosted customer websites

- Sites are rendered to static HTML at publish time and uploaded to Cloud Storage, one folder per site and version. Only the calendar, cart and checkout run live, as web components that call the API.
- **Rolling back and auto-publish** (#20): rolling back points the site at an earlier build's files (no rebuild), and the site can be rolled forward again. "Publish catalog changes automatically" is on for new sites: tour and category edits republish the site a few minutes after the last one, but only when nothing else (pages, theme, menus, settings) is waiting, so an owner's half-finished page edits never go live on their own; it pauses while an older version is rolled back to.
- Custom domains go through **Certificate Manager certificate maps** with Google-managed certificates. They are built for large numbers of customer domains; the classic per-load-balancer SSL certificates are not. DNS authorization can issue the certificate before the customer switches their A record.
- Routing `Host → site folder`: URL map host rules with a path-prefix rewrite work while the site count is small, but URL maps have quotas. At scale, put a small Cloud Run "site edge" service behind the load balancer that maps the host to the folder, with Cloud CDN caching in front.
- The domain wizard in the mockup (`#site-kona`) shows the flow: add domain → records to add → ownership check → certificate → live, with a nameserver option for people who'd rather not edit records.
- Changing a slug creates a 301 redirect automatically.

### Site design and themes

- **Theme model**: copy the structure theme developers already know from Shopify's Online Store 2.0. A theme is `layout/`, JSON `templates/` that list a page's sections and their settings, Liquid `sections/` with a `{% schema %}` block, plus `blocks/`, `snippets/`, `assets/`, `config/` (`settings_schema.json`, `settings_data.json`) and `locales/`. Each regular page gets its own `templates/page.<handle>.json`; tour and category pages share `tour.json` and `category.json`, with variants such as `tour.private-charter.json` that a tour can opt into.
- **Template language: Liquid**, rendered at publish time with LiquidJS on Cloud Run (or Cloud Build for full-site builds). Liquid is sandboxed (no server code), familiar to Shopify developers, and lets the schema drive the visual editor. Booking, cart and checkout stay Makana web components (`<makana-calendar>`, `<makana-book>`, `<makana-cart>`), and checkout itself can't be themed in code, which keeps payments PCI-scoped to Makana.
- **The visual editor writes the same files a developer edits**: changing a section in the editor rewrites the page's template JSON; Styles writes `settings_data.json` and `assets/custom.css`. So the two modes never drift.
- **Customizing part of a theme**: store theme files as an overlay. The base theme version is read-only; a business's edits are saved as per-file overrides on top. "Customize code" on one section creates an override for that file only. Updating to a new theme version swaps the base and keeps overrides; when the new version also changed an overridden file, show a three-way diff and ask before publishing. Update into a draft copy by default.
- **Bringing your own theme**: .zip upload, GitHub sync (a GitHub App with push webhooks; two-way if they want saves to commit back), or `makana theme dev/push` with a CLI. All of them land in a draft theme. Every upload runs a theme check (Liquid errors, required files, schema validity, alt text and heading order, size budgets); errors block publishing, warnings don't.
- **Storage**: theme files in Cloud Storage keyed by account/theme/version, metadata and override index in Firestore, every save versioned for 90 days, and the newest 10 published versions kept for rolling back (#20). Draft previews are signed preview URLs that expire after 7 days.
- **Roles**: a Designer role that can edit themes, pages and menus but can't see orders or customers.
- **Sanitizing**: Custom Liquid sections and custom CSS are allowed, but scripts only go in theme assets, so a business owner pasting HTML can't break checkout or inject tracking into it.

## Payments and resale

- Each business connects a **Stripe Express** account. For a direct sale, use destination charges with an `application_fee_amount` for the Makana fee.
- Resale splits one payment between the reseller and the supplier, which destination charges can't do. Use **separate charges and transfers**: transfer the supplier their net and the reseller their commission, keep the platform fee, and reverse the transfers on refund. Built with `on_behalf_of` set to the seller (the business the guest bought from); confirm that merchant-of-record choice with Stripe before going live.
- The same tour can therefore be own inventory for one account and resold inventory for another, with availability read live from the supplier.
- **Plan subscriptions** (decided 2026-12-11): Stripe Billing on Makana's platform account, with the business's card
  on file, a 30-day trial without a card, prorated upgrades, downgrades at renewal and staff coupons. The per-booking
  platform fee stays on Stripe Connect. Taking the plan fee from payouts was considered and not chosen.
- With separate charges and transfers the charge sits on Makana's platform account. Makana pays the card processing fee on those charges and is on the hook for refunds and chargebacks, then recovers them through the split. Price the resale fee with that in mind.

### Cost of Stripe Connect, and alternatives (checked Dec 2026)

- Connect has no subscription. If Stripe sets processing pricing for connected accounts, the platform pays no Connect fees. If Makana controls pricing (needed for separate charges and transfers with Express accounts), Stripe's US page lists **$2 per monthly active account** plus **0.25% + 25¢ per payout**. Both are usage fees, not a monthly plan. Confirm current numbers on stripe.com/connect/pricing.
- **Resolve Pay** is not a fit for this. It offers B2B net terms (Net 30/60/90) with advances to the seller, aimed at manufacturers and wholesalers. It doesn't split a guest's card payment between operators. It could matter later only if hotels or agencies want to buy on invoice terms.
- **PayPal Complete Payments** (the marketplace product) can split payments with partner fees. Platform pricing is set by PayPal rather than published, so it would need a sales conversation. Worth offering later as a guest payment method, not as the payout system.
- Recommendation: stay on Stripe Connect Express.

## Availability that can't oversell

- Model **sessions** (date, time, capacity) separately from tours, plus **resources** (a boat, a van, a guide) that several tours share. In the mockup, Sunset Sail and Whale Watch share one catamaran.
- Reserve seats in a Firestore transaction across session and resource. Carts and payment links create **holds** that expire (10 to 15 minutes); expiry releases the seats.
- Push changes to open calendars with Firestore listeners, so the dashboard and booking widgets update live.

## Catalog that grows past tours

Tours, products, appointments and rentals are all one `catalog_item` with a `type`. Pricing, taxes, promo codes, channels, cart and checkout are shared; only availability differs (sessions, stock or staff calendars). Products and appointments were taken out of the mockup; keep the data model ready for them.

## Decisions from the second round

- **Order numbers** work like Shopify: plain numbers counting up from #1001 per account, with an optional prefix or suffix. Bookings inside an order are `#4604-1`, `#4604-2`, and tickets, vouchers and manifests all use that number.
- **Channel** is stored with its source, never just "Website": which hosted site (plus landing page and UTM), which phone rep, which reseller, or which partner embed. Reports have Revenue by website.
- **Orders vs bookings**: an order is the payment; a booking is one tour on one date inside it. Bookings have their own list (sortable by booking date and created date) and their own detail page.
- **Every table sorts** by any column. Sort choice is kept per table for the session.
- **Availability** is set up as *schedules* (date range, days of the week, start times, seats, resource) that generate sessions for months or years at once, with no end date rolling forward. Single sessions can then be edited, closed or added. Bulk edit changes many sessions at once and never bumps booked guests.
- **Checkout questions** are per booking, per guest, or per guest of one ticket type, with types including weight and height (units and limits), choices, yes/no, date, file upload and agreements. Answers attach to each guest and show on manifests.
- **Add-ons** live in a shared library and are switched on per tour. Policies (disclaimer, cancellation, privacy) default from the account and can be overridden per tour with their own title and content.
- **Website analytics** (#17): a business can add its Google Analytics 4 and Meta pixel IDs to each website, and the checkout reports purchases to them. **No cookie banner for now** (decided 2026-12-11): the guests are mostly in the US. Revisit if EU or UK visitors matter.
- **Embeds on other websites** (#19): the booking components only run on a business's Makana sites and the domains it lists under Websites → a site → Embeds → Allowed sites (one list for the whole account). A domain can be credited to a reseller partner, whose commission then applies to bookings made there.
- **Design**: one light style, no dark mode or theme switching. Near-black sidebar with large icons and text that collapses to icons (opens as an overlay on hover, preference saved); everything else white and light grey, dark grey primary buttons, and blue only for selection, focus and charts.

## Sections added beyond the original list

Partners & resale, promotions (codes, automatic discounts, gift cards), reports, customer profiles, check-in manifests, policies & waivers, developer API keys and webhooks, Makana plan billing, audit logs, and embeds for sites Makana doesn't host.

## Where AI fits later

The mockup marks the spots: one assistant panel that reads live data (sparkle button), "Write with AI" on tour descriptions, SEO, emails and guest messages, and demand-based price suggestions on the pricing tab.

## Open questions

- Pricing: the plans and fees in the mockup are placeholders (Starter $49 / 2%, Growth $149 / 1.5%, Pro $399 / 1%). Staff can change them, add plans and set the fee rules in HQ → Plans & fees (#14) once the real numbers are decided.
- SMS provider and number registration (A2P 10DLC in the US). Email is SendGrid.
- Which languages and currencies are needed at launch.
- Whether resellers can set their own retail price or must sell at the supplier's price.
