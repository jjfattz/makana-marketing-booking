# Makana dashboard mockup

A clickable mockup of the Makana admin dashboard, used to try out layout and flows before building the real thing. It's plain HTML, CSS and JavaScript with no build step, the same way the real dashboard will be served from a Cloud Storage bucket.

## Run it

Open `index.html` in a browser, or serve the folder:

```sh
npx serve mockup        # or: python3 -m http.server -d mockup 8080
```

Every view has its own URL hash, so you can link straight to a screen, for example `index.html#tour-sunset`, `#pos`, `#site-kona` or `#hq-requests`.

## What's in it

| Area | Hash | Notes |
|---|---|---|
| Overview | `#home` | Today's departures, revenue, setup checklist, live activity feed |
| Point of sale | `#pos` | Phone booking flow; "Send link" plays out the payment-link status |
| Orders / order detail | `#orders`, `#order-4604` | Shopify-style numbers from #1001. Channel shows the website, rep or partner. The ⋯ menu has receipt, invoice, duplicate, tags, archive and cancel |
| Bookings / booking detail | `#bookings`, `#booking-4604-1` | Manifests by day, or every booking in a sortable table. Booking pages show guests, answers, waivers, ticket QR and activity |
| Customers | `#customers` | Click a row for the profile drawer |
| Tours / tour editor | `#tours`, `#tour-sunset` | Tabs: content (subtitle, FAQ, know before you book, pickups, photo alt text, custom fields), availability (bulk schedules), pricing, add-ons, checkout questions, booking rules, disclaimers & policies, pages & SEO, resale |
| Categories | `#categories` | Category pages, slugs, optional main image and gallery |
| Partners & resale | `#network` | Suppliers you resell, resellers who sell you, network marketplace |
| Websites / site | `#websites`, `#site-main`, `#site-kona` | Pages & URLs (pages, menus, redirects), Design (theme library, uploads, GitHub, theme updates), domain + DNS + SSL wizard, embeds, deploys |
| Website editor | `#editor-main` | Full-screen theme editor. Visual: section tree, live preview with click-to-edit and inline text, Styles, desktop/tablet/phone. Code: every theme file, compare and revert |
| Promotions, reports, notifications | `#promotions`, `#reports`, `#notifications` | Promo codes, automatic discounts and gift cards; revenue by website |
| Settings | `#account`, `#profile`, `#team`, `#emails`, `#payments`, `#taxes`, `#alerts`, `#policies`, `#developers`, `#billing`, `#audit` | |
| Makana HQ (staff) | `#hq`, `#hq-requests`, `#hq-accounts`, `#hq-infra`, `#hq-support`, `#hq-plans`, `#hq-audit` | Approve requests, support mode, domains & services |
| Sign in, request access, first-run setup | `#login`, `#request-access`, `#welcome` | Email one-time code sign-in; any 6 digits work |

The Makana logo sits at the top of the sidebar. Switch between business workspaces and Makana HQ from the workspace button at the top right of every page, next to New. On large screens the sidebar is collapsed to icons by default and opens as an overlay on hover; the pin button or `[` keeps it open, and the choice is saved in `localStorage`. The profile button at the bottom opens your menu (profile, notifications, team, shortcuts, sign out). There is one light style only, with no dark mode. `⌘K` (or `/`) opens search, `?` lists shortcuts, and the sparkle button opens the AI panel preview.

### Website design: three levels

1. **Customize** (anyone). Open a page in the editor, click any part of the preview and change its text, photos, colours, spacing and layout. Type straight onto the page when a section is selected. Add sections from the library (with live previews), drag to reorder, hide per device, save a section to reuse it. Styles sets colours, five colour schemes, fonts, buttons, page width and custom CSS for the whole site. Tour and category pages are templates: one layout fills in from each tour, and you can preview it with any tour or make a variant for some tours.
2. **Customize one section's code**. “Customize code” on a section opens just that Liquid file. Saving makes your own copy of that one file, marked “customized”. Theme updates keep applying to every other file and list customized files for review.
3. **Edit every file** (developers). Code view lists the whole theme (layout, templates, sections, blocks, snippets, assets, config, locales) with new files, compare and revert. Template JSON and `settings_data.json` stay in sync with the visual editor. Themes can also be uploaded as a .zip, synced from a GitHub branch or pushed with the Makana CLI, always into a draft theme that you preview before publishing.

New pages start from a preset (blank, landing, about, contact, FAQ, tour collection or your own starter) and open straight in the editor.

Buttons that would open a form in the product open that form here too (adding availability, editing a schedule or session, questions, add-ons, gift cards and so on). Changes stay in memory until you reload.

## Files

- `assets/app.css`: design tokens, layout and components, plus the styles of the previewed customer site
- `assets/ui.js`: icons, tour scene art, formatting and component helpers
- `assets/data.js`: sample data. Every business, person, domain and number is invented
- `assets/app.js`: shell, hash router, drawers, modals, command palette, AI panel, charts
- `assets/pages-tours.js`: the tour editor and its dialogs
- `assets/pages-builder.js`: the website editor, theme library, pages and menus
- `assets/pages-*.js`: one file per area. Each page is `MK.routes[name] = { title, render(param), mount?() }` and click handlers live in `MK.A[action]`, triggered by `data-act="action"` on any element
