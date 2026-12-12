# Makana

Tour booking and websites for tour operators and resellers. This repository holds the product (TypeScript, Node 24,
React) and the clickable mockup it was designed from (`mockup/`).

Makana's own address is **makanamarketing.com** (dashboard at `app.`, API at `api.`). Each business's free website is
`<handle>.makana.marketing`. See "Domains" in `docs/product-notes.md`.

## Run it locally

Needs Node 24 or later. No Google Cloud project, emulator or Docker is needed.

```sh
npm install
npm run seed      # a sample business, Kai Ocean Adventures, with tours, a team and a published website
npm run dev       # API, sign-in and customer sites on :8787, the dashboard on :5173
```

- Dashboard: http://localhost:5173. Sign in as `leilani@kaiocean.example` (owner), `tina@kaiocean.example` (sales),
  `ikaika@kaiocean.example` (captain), `dana@kaiocean.example` (designer) or `jordan@makana.example` (Makana staff).
  Locally the 6-digit code is shown on the sign-in screen.
- The sample website: http://kai-ocean.localhost:8787
- Emails and texts are printed in the `npm run dev` output instead of being sent. The scheduled jobs (reminders,
  expired payment links, daily summaries, webhook retries) run every minute; `npm run dev -- --no-jobs` turns them off.

Makana's own public website (`makanamarketing.com`: home, help center, support, Harbor theme docs, privacy and
terms) is static files in `apps/website`. `npm run website` previews it at http://localhost:8790.

Custom domains are simulated locally: after connecting one in Websites → Domains & SSL, `curl -X POST
localhost:8787/dev/dns -d '{"host":"<the domain>"}'` adds the records it asks for, and the certificate is issued a
minute later.

Data is kept in `.data/`. Stop `npm run dev` before `npm run seed -- --reset`, which starts over.

## Where the build stands

`docs/build-plan.md` has the current status, a prioritized list of what's left, the conventions and the decisions.
Start there. **Every pull request updates the docs** with whatever the next session needs to know (see `AGENTS.md`).
To compare a dashboard page with the mockup, see "Comparing with the mockup" in that file
(`scripts/compare/`).

## Check it

```sh
npm run check     # typecheck (services and dashboard) and tests
npm run build     # the dashboard's static build, in apps/dashboard/dist
```

## Where things are

| Folder | |
|---|---|
| `apps/website` | Makana's public website at makanamarketing.com: plain HTML and one stylesheet, no build step (`npm run website` to preview) |
| `apps/dashboard` | The admin dashboard: overview, point of sale, orders, bookings, customers, tours, categories, partners, websites and the theme editors, promotions, reports, notifications, settings, Makana HQ |
| `services/api` | Dashboard API, guest payment and booking pages, scheduled jobs, webhooks, theme storage and editor endpoints, publishing, preview links, site forms |
| `services/auth` | Emailed sign-in codes |
| `services/edge` | Serves published customer sites by host name |
| `packages/core` | Domain types, validation, roles, pricing and tax maths |
| `packages/platform` | Firestore, Cloud Storage, SendGrid, Stripe, Twilio and token adapters, with local versions |
| `packages/themes` | The Liquid theme engine, theme check, publishing, and the Harbor theme |
| `infra` | Google Cloud deployment (Terraform, Dockerfile). Not applied yet: see `infra/README.md` |
| `docs` | `build-plan.md` (status, what's left, conventions, decisions), `product-notes.md`. Agent rules are in `AGENTS.md` (loaded by `CLAUDE.md`) |
| `scripts` | `dev.ts`, `seed.ts`, `make-staff.ts`, `website.ts` (previews `apps/website`; its test is in `scripts/test/`), `compare/` (screenshots of dashboard pages next to the mockup), `make-logo-assets.py` (cuts the logo PNGs out of `docs/brand/makana-logo-source.png`), `make-logo-svg.py` (traces the same PNG into the SVG logo files) |
| `mockup` | The original clickable mockup (vanilla JS) |
