# Deploying Makana to Google Cloud

**Status: written and checked locally, never applied.** `terraform validate` passes and all three images build and
start, but nothing here has been run against a Google Cloud project yet. Expect to adjust things on the first deploy.

## What gets created

```
                           ┌───────── global HTTPS load balancer (one IP, Certificate Manager) ─────────┐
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
| APIs, Artifact Registry, Firestore, Firebase Auth, buckets, secrets, service accounts and their permissions | `terraform/main.tf` |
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

Add the records from `dns_records` at your DNS provider: A and AAAA records for the app, API and site domains
(including `*.makana.marketing`) pointing at the load balancer, and the CNAMEs that let Certificate Manager issue the certificate.
Certificates usually take 15–60 minutes after the records resolve.

### Stripe

Makana is a Stripe Connect platform: each business gets an Express connected account, and Makana sets the pricing
for connected accounts (needed for separate charges and transfers). In the Stripe dashboard:

1. Turn on Connect with Express accounts, and set the platform's branding, which Stripe shows during onboarding.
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
same way as above.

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
- **Form rate limits are per instance.** The edge's host cache and the form limiter live in memory. That's fine at
  launch; they move to a shared store if instances multiply.
