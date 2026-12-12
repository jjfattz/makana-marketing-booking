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

## After you open a pull request: wait for the merge, then update local main

A pull request isn't the end of the task. Once it's open (or you've pushed more commits to it):

1. **Wait and check every 30 seconds, for 2 minutes**: `gh pr view <n> --json state,mergedAt`, 4 checks in all. Run the
   loop in the background or with a monitor if the shell won't sleep in the foreground.
2. **Not merged after 2 minutes?** Stop checking. Say the pull request is waiting, and do nothing more until the user
   tells you it's "merged". Then check once yourself and carry on from step 3.
3. **Once it's merged**, bring it into local `main`:
   - Find the checkout that has `main` (`git worktree list`; usually the main folder of the repository). If it's clean,
     run `git -C <that folder> pull --ff-only origin main`. If it has uncommitted changes or the pull isn't a
     fast-forward, don't touch it: tell the user what you found and ask.
   - Then, in that checkout, run whatever the change needs that is **safe**: `npm install` when `package.json` or
     `package-lock.json` changed, `npm run check`, `npm run build` if the dashboard changed. Report the results,
     failures included.
   - **Reseed it yourself whenever you'd recommend reseeding** (the user's rule, 2026-12-11), for example when the
     change touched `scripts/seed.ts` or the sample data's shape. Don't hand the user the steps. In the `main`
     checkout: stop its `npm run dev` if it's running (gracefully, SIGTERM, so it writes its pending visits), run
     `npm run seed -- --reset`, then start `npm run dev` again if it was running. Say that you did it, and that a dev
     server started from your session may stop when the session ends. This covers only the local sample data in
     `.data/`.
4. **Anything risky, the user does, from your steps.** Don't run it yourself. Instead, write out very detailed steps:
   each exact command, the folder to run it in, what it changes, what the output should look like, and how to undo it
   or what to do if it fails. Risky means:
   - anything that touches production or real services: deploying (Terraform, `gcloud`, Cloud Run, the dashboard
     bucket), DNS, real Stripe, SendGrid or Twilio settings, secrets;
   - anything that deletes or overwrites data the user may care about, such as deleting files outside `.data/` or
     the user's own uncommitted work (reseeding the sample data is the exception: you do it, see step 3);
   - anything that costs money or can't easily be undone.

   When you're unsure whether a step is risky, treat it as risky.

## Other rules

- Start from the GitHub issue, and close it in the pull request that finishes it (`Closes #n`).
- `npm run check` must pass before you open a pull request.
- The honesty rule: where something isn't real yet, the product says "planned" instead of faking it.
- The dashboard is a faithful port of the mockup in `mockup/`; see "Comparing with the mockup" in the build plan.
