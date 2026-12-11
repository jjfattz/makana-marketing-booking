# Working on Makana (for coding agents)

Read `docs/build-plan.md` before you start. It holds the status, what's left, the conventions and the decisions, and
it is the context every later session starts from.

## Always update the docs in your pull request

**Every pull request updates the docs. There are no exceptions.** Before you open a pull request, or push more
commits to one, change the docs so that the next session, which starts knowing nothing, can carry on from where you
stopped. If the change really needs no doc change, say so in the PR description and give the reason.

What to update, in the same pull request as the code:

- **`docs/build-plan.md`**
  - **Status**: the date in the heading, the row for the area you changed (what's built, what's labelled planned),
    and the test count when `npm run check` reports a new one.
  - **What's left**: strike through finished items (`~~Item~~ Done (#n).`), add work you found but didn't do, with
    its issue number, and change the order if priorities moved.
  - **Conventions** and **Decisions made for the build**: any new rule, pattern, data shape, trade-off or decision
    the user made, with the reason, so nobody undoes it by accident.
  - Anything you left unfinished, faked or estimated: what it is, where it is, and what finishing it needs.
- **`docs/product-notes.md`**: product decisions, domains, pricing, and anything else the user decided about the
  product.
- **`README.md`**: changes to running, seeding, checking or the folder layout.
- **`infra/README.md`**: new environment variables, Google Cloud resources, Stripe or SendGrid settings, and deploy
  steps.
- **Code comments**: the file header and the comments on anything that isn't obvious from the code.

Write for a reader with no context: plain words, file paths, issue numbers, absolute dates (2026-12-11, never
"yesterday"). Keep each doc current rather than adding to it: replace what's out of date instead of piling notes on
top.

## Other rules

- Start from the GitHub issue, and close it in the pull request that finishes it (`Closes #n`).
- `npm run check` must pass before you open a pull request.
- The honesty rule: where something isn't real yet, the product says "planned" instead of faking it.
- The dashboard is a faithful port of the mockup in `mockup/`; see "Comparing with the mockup" in the build plan.
