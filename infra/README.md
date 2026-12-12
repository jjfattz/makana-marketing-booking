# Deploying Makana to Google Cloud

**Status: written and checked locally, never applied.** `terraform validate` passes and all three images build and
start, but nothing here has been run against a Google Cloud project yet. Expect to adjust things on the first deploy.

## What gets created

```
                           ┌───────── global HTTPS load balancer (one IP, Certificate Manager) ─────────┐
makanamarketing.com ─────▶ │ website bucket    (Cloud CDN, apps/website; www. 301s to it)               │
app.makanamarketing.com ─▶ │ dashboard bucket  (Cloud CDN, static React build)                          │
api.makanamarketing.com ─▶ │ API Gateway ──▶ Cloud Run makana-api   (/v1/*, /preview/*, /pay/*, /b/*)   │
                           │             └─▶ Cloud Run makana-auth  (/v1/auth/*)                        │
*.makana.marketing ──────▶ │ Cloud Run makana-edge (Cloud CDN) ──▶ sites bucket (published static sites)│
customers' own domains ──▶ │   (same edge; their certificates are added to the certificate map)        │
makana.marketing ────────▶ │ 301 to https://makanamarketing.com                                         │
                           └────────────────────────────────────────────────────────────────────────────┘
Firestore (data) · content bucket (media, theme files) · Secret Manager · Artifact Registry · Firebase Auth
```

| Piece | File |
|---|---|
| APIs, Artifact Registry, Firestore, Firebase Auth, buckets (content, sites, dashboard, website), secrets, service accounts and their permissions | `terraform/main.tf` |
| The three Cloud Run services | `terraform/run.tf` |
| API Gateway and its routes | `terraform/gateway.tf`, `terraform/openapi.yaml.tftpl` |
| Load balancer, CDN, certificates, HTTP→HTTPS | `terraform/lb.tf` |
| Service image (one Dockerfile, `SERVICE=api\|auth\|edge`) and its Cloud Build step | `Dockerfile`, `cloudbuild.yaml` |
| Cloud Scheduler job for scheduled work (every 5 minutes) | `terraform/run.tf` |

Each service runs as its own service account with only what it needs: the edge can read published sites and look up
host names, but can't write anything or send email; only the API and sign-in service can read the SendGrid key.

**Scheduled work.** Guest reminders (24 h and 2 h before), thank-you emails, expired payment-link alerts, teammates'
daily summaries, webhook retries and websites that publish catalog changes automatically (#20) run in
`services/api/src/jobs.ts`. Cloud Scheduler (`makana-jobs`) calls
`POST /internal/jobs` on the API's Cloud Run address every 5 minutes with an OIDC token from its own service account,
which is the only extra identity allowed to invoke the API. API Gateway never forwards `/internal`, and the route
answers only when `JOBS_ENABLED=1` (set on the API service). Every step marks its work first, so overlapping runs are
safe. Locally, `npm run dev` runs the same jobs every minute. Because of the 5-minute schedule, an automatic publish
reaches a live site 2 to 7 minutes after the last tour or category edit.

**Published builds** live in the sites bucket as `<site>/v<version>/…`. Only the newest 10 versions per site are kept
(older folders are deleted after each publish, so a rollback can only go that far back). Nothing to set up.

**Guest pages.** API Gateway forwards `/pay/*` (payment links) and `/b/*` (the signed "manage booking" page linked
from every guest email) to the API.

**Stripe's events** arrive at `/v1/stripe/webhook` (public, checked with the endpoint signing secrets in
`stripe-webhook-secret`). See "Stripe" below.

## First deploy

Run from the repository root. `PROJECT` is the Google Cloud project, with billing turned on.

```sh
export PROJECT=your-project REGION=us-west1 TAG=$(git rev-parse --short HEAD)
gcloud config set project $PROJECT

# 1. A bucket for Terraform's state, created once.
gcloud storage buckets create gs://$PROJECT-tfstate --location=$REGION --uniform-bucket-level-access
cd infra/terraform
terraform init -backend-config="bucket=$PROJECT-tfstate" -backend-config="prefix=makana"

# 2. Settings. Keep this file out of git (it's ignored).
cat > terraform.tfvars <<EOF
project_id = "$PROJECT"
region     = "$REGION"
app_domain = "app.makanamarketing.com"
api_domain = "api.makanamarketing.com"
site_domain = "makana.marketing"
mail_from  = "hello@makanamarketing.com"
stripe_publishable_key = "pk_live_..."
image_tag  = "$TAG"
EOF

# 3. The registry and secrets come first: Cloud Run needs images and secret values to start.
terraform apply -target=google_project_service.apis -target=google_artifact_registry_repository.images -target=google_secret_manager_secret.secrets

printf %s "$SENDGRID_API_KEY"                 | gcloud secrets versions add sendgrid-api-key --data-file=-
openssl rand -base64 48 | tr -d '\n'          | gcloud secrets versions add auth-code-secret --data-file=-
openssl rand -base64 48 | tr -d '\n'          | gcloud secrets versions add preview-secret   --data-file=-
printf %s "$STRIPE_SECRET_KEY"                | gcloud secrets versions add stripe-secret-key --data-file=-
printf %s "whsec_placeholder"                 | gcloud secrets versions add stripe-webhook-secret --data-file=-

# 4. Build and push the images (Cloud Build, so nothing needs Docker locally).
cd ../..
for s in api auth edge; do
  gcloud builds submit --region=$REGION --config=infra/cloudbuild.yaml \
    --substitutions=_SERVICE=$s,_IMAGE=$REGION-docker.pkg.dev/$PROJECT/makana/$s:$TAG .
done

# 5. Everything else.
cd infra/terraform && terraform apply
terraform output dns_records
```

Add the records from `dns_records` at your DNS provider: A and AAAA records for `makanamarketing.com` and its `www`,
the app, API and site domains (including `*.makana.marketing`) pointing at the load balancer, and the CNAMEs that let
Certificate Manager issue the certificate. Both domains are at Namecheap: the exact steps are in "DNS at Namecheap"
below. Certificates usually take 15–60 minutes after the records resolve.

### Email: makanamarketing.com in SendGrid

Sign-in codes, invitations and every notice are sent through SendGrid from `MAIL_FROM` (`hello@makanamarketing.com`,
the Terraform `mail_from`). Do this **before the first deploy**: without it nobody can sign in. It only touches
SendGrid and the DNS of `makanamarketing.com`, so it can be done while nothing else is deployed. (#31)

1. **Authenticate the domain.** SendGrid → Settings → Sender Authentication → **Authenticate Your Domain**. DNS host:
   Namecheap. Brand links with this domain: **Yes**. Domain: `makanamarketing.com`. Leave "Use automated security"
   on. SendGrid then shows records to add, all CNAMEs: `em<number>.makanamarketing.com` (the return path, which carries
   SPF), `s1._domainkey` and `s2._domainkey` (DKIM), and for link branding `url<number>` and `<number>`. Keep the page
   open.
2. **Add them at Namecheap.** Domain List → `makanamarketing.com` → Manage → **Advanced DNS** → Host Records → Add New
   Record → CNAME Record, one per row. Namecheap's Host field takes the name *without* the domain: SendGrid's
   `s1._domainkey.makanamarketing.com` is Host `s1._domainkey`. Paste the Value exactly; TTL Automatic.
3. **DMARC.** Add a TXT Record, Host `_dmarc`, Value `v=DMARC1; p=none; rua=mailto:hello@makanamarketing.com; fo=1`.
   `p=none` only reports. After 2–4 weeks of reports showing SendGrid passing, change it to `p=quarantine`.
4. **Verify.** Back in SendGrid choose Verify. Namecheap usually publishes within 30 minutes; if it says a record is
   missing, wait and try again, and check with `dig +short CNAME s1._domainkey.makanamarketing.com`.
5. **A mailbox for replies.** Replies to codes and support emails go to `hello@makanamarketing.com`, so it must reach
   someone. The free way: Namecheap → `makanamarketing.com` → Manage → **Advanced DNS** → Mail Settings → **Email
   Forwarding**, then Domain → Redirect Email → add alias `hello` forwarding to your own inbox. That adds Namecheap's
   MX records and an SPF TXT record for forwarding; neither conflicts with SendGrid, whose SPF is on the `em<number>`
   name. (A paid mailbox such as Google Workspace works too; then use its MX and SPF records instead.)
6. **Sender identity.** The authenticated domain lets SendGrid send from any `@makanamarketing.com` address; a Single
   Sender verification isn't needed. If SendGrid still asks for one, verify `hello@makanamarketing.com` (the
   forward from step 5 receives the email).
7. **The API key** for the `sendgrid-api-key` secret: Settings → API Keys → Create → **Restricted Access** with only
   Mail Send on. Settings → Tracking: turn **click tracking off**, so the links in booking emails aren't rewritten.
8. **Test it** (expects `202`, and the email in your inbox):

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' https://api.sendgrid.com/v3/mail/send \
     -H "Authorization: Bearer $SENDGRID_API_KEY" -H 'Content-Type: application/json' \
     -d '{"personalizations":[{"to":[{"email":"YOUR-OWN-ADDRESS"}]}],"from":{"email":"hello@makanamarketing.com","name":"Makana"},"subject":"SendGrid test","content":[{"type":"text/plain","value":"It works."}]}'
   ```

   In Gmail, ⋮ → Show original should say SPF, DKIM and DMARC: PASS. Then reply to it and check the reply arrives.

To undo, delete the records at Namecheap and the domain in SendGrid; nothing else depends on them yet.

### DNS at Namecheap

Run `terraform output dns_records` after the full `terraform apply`. Every record goes in Namecheap's Advanced DNS
for its domain (Domain List → the domain → Manage → Advanced DNS → Host Records), with the domain left off the Host:

| Record from `dns_records` | Domain at Namecheap | Host | Type |
|---|---|---|---|
| `makanamarketing.com` | makanamarketing.com | `@` | A and AAAA |
| `www.makanamarketing.com` | makanamarketing.com | `www` | A and AAAA |
| `app.makanamarketing.com` | makanamarketing.com | `app` | A and AAAA |
| `api.makanamarketing.com` | makanamarketing.com | `api` | A and AAAA |
| `makana.marketing` | makana.marketing | `@` | A and AAAA |
| `*.makana.marketing` | makana.marketing | `*` | A and AAAA |
| `_acme-challenge.<host>.` (Certificate Manager) | the host's domain | e.g. `_acme-challenge.app`, `_acme-challenge` for an apex | CNAME, value as given |

- **First delete Namecheap's parking records**: a new domain comes with a `CNAME www → parkingpage.namecheap.com` and a
  `URL Redirect Record` on `@`. They clash with the A records and must go. Don't delete the SendGrid, `_dmarc` or
  email-forwarding records from the email steps above.
- Each record's value is the load balancer's IPv4 (A) or IPv6 (AAAA) address from the output.
- Check: `dig +short app.makanamarketing.com` returns the IPv4 address. The certificate turns ACTIVE in Certificate
  Manager 15–60 minutes after all the CNAMEs resolve (`gcloud certificate-manager certificates describe makana`).
- To undo, delete the records; the domains go back to resolving nowhere.

### Firebase Auth

Terraform adds `app.makanamarketing.com` to Firebase Auth's authorized domains (`google_identity_platform_config` in
`terraform/main.tf`). After the apply, check it in the Firebase console → Authentication → Settings → Authorized
domains. The website doesn't sign anyone in, so `makanamarketing.com` doesn't need to be there.

### Stripe

Makana is a Stripe Connect platform: each business gets an Express connected account, and Makana sets the pricing
for connected accounts (needed for separate charges and transfers). In the Stripe dashboard:

1. Turn on Connect with Express accounts, and set the platform's branding (name Makana, the crown icon from
   `apps/dashboard/public/apple-touch-icon.png`, a square PNG, which Stripe takes; navy `#13283f`), which Stripe shows during onboarding. In the account's
   business and public details, set the website to `https://makanamarketing.com`, the support email to
   `hello@makanamarketing.com`, and the privacy policy and terms to `https://makanamarketing.com/privacy` and
   `https://makanamarketing.com/terms`. The terms include the Stripe Connected Account Agreement wording Stripe asks
   platforms for.
2. Add two webhook endpoints, both at `https://api.makanamarketing.com/v1/stripe/webhook`:
   - **Your account**: `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, and for plan billing
     `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`,
     `customer.subscription.paused`, `customer.subscription.resumed`, `customer.subscription.trial_will_end`,
     `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`,
     `invoice.voided`, `invoice.marked_uncollectible`.
   - **Connected accounts**: `account.updated`, `payout.paid`, `payout.failed`.
3. Put both signing secrets in the secret, comma-separated, and redeploy the API:
   `printf %s "whsec_one,whsec_two" | gcloud secrets versions add stripe-webhook-secret --data-file=-`.
4. **Plan billing** (Stripe Billing on the same platform account; see `services/api/src/billing.ts`). Nothing needs
   creating by hand: the API makes a product per plan (`makana-plan-<id>`), a monthly price per amount (lookup key
   `makana-plan-<id>-<cents>`) and staff coupons the first time they're used. In Billing settings:
   - **Subscriptions and emails → Manage failed payments**: Smart Retries (Stripe's recommended 4 tries over 2
     weeks are fine), then **cancel the subscription**. Makana tells the owner about each failure itself.
   - **Customer emails**: turn on "Successful payments" (receipts) and turn off the failed-payment and
     trial-ending emails, which Makana sends. Leave the customer portal off: the owner manages the plan in Settings →
     Makana plan.
   - Stripe Billing costs 0.7% of billing volume (pay as you go, no monthly fee) on top of card processing; confirm on
     stripe.com/billing/pricing.

Use test keys (`sk_test_…`, `pk_test_…`) first: Stripe's test onboarding accepts its test data, and the test card
`4000 0027 6000 3184` exercises 3D Secure. For plan billing, Stripe's test clocks can run a subscription through its
trial, renewals and failed payments (card `4000 0000 0000 0341` saves but declines every charge).

### The dashboard

```sh
eval "$(terraform output -json dashboard_build_env | jq -r 'to_entries[] | "export \(.key)=\(.value)"')"
cd ../.. && npm ci && npm run build
B=gs://$(cd infra/terraform && terraform output -raw dashboard_bucket)
gcloud storage rsync --recursive --delete-unmatched-destination-objects apps/dashboard/dist $B
gcloud storage objects update $B/index.html --cache-control="no-cache"
gcloud storage objects update "$B/assets/**" --cache-control="public, max-age=31536000, immutable"
```

### The public website

`makanamarketing.com` is plain static files in `apps/website` (no build step): the home page, `/help`, `/support`,
`/docs/themes/harbor`, `/privacy`, `/terms` and `404.html`. They're served from the website bucket through the load
balancer, like the dashboard. `www.makanamarketing.com` redirects to the bare domain, and `/request-access`,
`/sign-in` and `/login` redirect to the dashboard (URL map in `terraform/lb.tf`). Preview locally with
`npm run website`.

```sh
B=gs://$(cd infra/terraform && terraform output -raw website_bucket)
gcloud storage rsync --recursive --delete-unmatched-destination-objects apps/website $B
# Each page again without "/index.html", so /help is served as it is instead of redirecting to /help/.
(cd apps/website && find . -mindepth 2 -name index.html | while read -r f; do p=${f#./}; \
  gcloud storage cp "$f" "$B/${p%/index.html}" --content-type="text/html; charset=utf-8"; done)
gcloud storage objects update "$B/**" --cache-control="public, max-age=300"
```

Pages are cached by the CDN for up to 5 minutes. Run the same commands after changing the site.

### The first person in

There's no public sign-up. Make yourself Makana staff, then create businesses from Makana HQ in the dashboard:

```sh
MAKANA_ENV=prod GOOGLE_CLOUD_PROJECT=$PROJECT CONTENT_BUCKET=$PROJECT-content SITES_BUCKET=$PROJECT-sites \
DASHBOARD_URL=https://app.makanamarketing.com API_URL=https://api.makanamarketing.com \
  node scripts/make-staff.ts you@makanamarketing.com "Your Name"
```

This uses your own `gcloud auth application-default login` credentials, so your account needs Firestore access.

### Custom domains

Businesses connect their own domains from Websites → Domains & SSL. The API (`services/api/src/domains.ts`) tells
them to point the domain at the load balancer (`LB_IPV4`, `LB_IPV6`, set from the two global addresses), checks DNS
through public resolvers every 5 minutes, and then creates a DNS authorization, a Google-managed certificate and a
certificate map entry in `CERT_MAP` (the `makana` map), using `roles/certificatemanager.editor` on the API's service
account. Nothing per domain touches the URL map: unknown hosts already go to the edge. Plain HTTP for customer hosts
also goes to the edge, which redirects to HTTPS unless the business turned off Force HTTPS.

Certificate Manager's default quotas allow plenty of certificates and map entries for launch; check them in the
console before there are thousands of domains. On the first deploy, connect one real domain end to end.

### Service health in Makana HQ

HQ's Domains & services page (and the Services card on the platform overview) reads Cloud Monitoring for the three
Cloud Run services (`makana-api`, `makana-auth`, `makana-edge`): p95 request latency and the share of 5xx responses
over the last hour, and the instances running now. Cloud Run reports these on its own; nothing is added to the
services. The API's service account has `roles/monitoring.viewer`, `monitoring.googleapis.com` is enabled, and
`REGION` (set on every service from `var.region`) is shown next to the numbers. The API reads Cloud Monitoring at most
once a minute (`CloudMonitoring` in `packages/platform/src/monitoring.ts`). If it can't, HQ says why and shows the
services as Unknown. Locally there's no Cloud Monitoring, so the page shows sample numbers labelled "Sample".

## Later deploys

Build and push images with a new tag, then `terraform apply -var image_tag=<tag>`. Rebuild and sync the dashboard the
same way as above, and copy the public website again if `apps/website` changed.

## Check on the first deploy

- **API Gateway behind the load balancer.** The load balancer reaches API Gateway through a serverless network
  endpoint group. Check it's offered in your region; if not, point `api.makanamarketing.com` straight at the gateway's own
  hostname (`terraform output gateway_hostname`) instead.
- **Client IPs for rate limits.** Sign-in and form rate limits use `X-Forwarded-For`. Log the header once in
  production and set `trusted_proxy_hops` so `clientIp()` in `packages/platform` picks the caller's address, not a
  proxy's.
- **The sign-in header.** API Gateway sends its own identity token to Cloud Run and moves the dashboard's token to
  `X-Forwarded-Authorization`; the API reads that header first. A tested request through the gateway confirms it.
- **Upload sizes.** Cloud Run and API Gateway accept request bodies up to 32 MB, so theme .zip files are capped at
  30 MB and photos at 20 MB.
- **Custom domains against real Certificate Manager.** The REST calls (`GoogleCertificates` in
  `packages/platform/src/domains.ts`) have only run against the local stand-in. Connect one real domain, watch the
  certificate go from PROVISIONING to ACTIVE, and remove it again to see the cleanup finish.
- **Service health from Cloud Monitoring.** `CloudMonitoring` has only run against a stand-in in the tests. Open HQ →
  Domains & services after the first deploy and compare the numbers with Cloud Run's Metrics tab for each service.
- **The public website's addresses.** `curl -sI https://makanamarketing.com/help` should answer `200`, not a `301`
  to `/help/` (that's what the extra copies in "The public website" are for); `curl -sI
  https://www.makanamarketing.com/help` a `301` to `https://makanamarketing.com/help`; and `curl -sI
  https://makanamarketing.com/request-access` a `301` to the dashboard's form. An unknown path should get the 404 page
  with status `404`.
- **Form rate limits are per instance.** The edge's host cache and the form limiter live in memory. That's fine at
  launch; they move to a shared store if instances multiply.
