locals {
  services = toset([
    "run.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com",
    "firestore.googleapis.com",
    "storage.googleapis.com",
    "secretmanager.googleapis.com",
    "apigateway.googleapis.com",
    "servicemanagement.googleapis.com",
    "servicecontrol.googleapis.com",
    "compute.googleapis.com",
    "certificatemanager.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "firebase.googleapis.com",
    "identitytoolkit.googleapis.com",
    "cloudscheduler.googleapis.com",
    "monitoring.googleapis.com",
  ])
  registry      = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.images.repository_id}"
  dashboard_url = "https://${var.app_domain}"
  api_url       = "https://${var.api_domain}"
}

resource "google_project_service" "apis" {
  for_each           = local.services
  service            = each.value
  disable_on_destroy = false
}

# ---------- images ----------

resource "google_artifact_registry_repository" "images" {
  repository_id = "makana"
  location      = var.region
  format        = "DOCKER"
  description   = "api, auth and edge images"
  depends_on    = [google_project_service.apis]
}

# ---------- data ----------

resource "google_firestore_database" "main" {
  name                    = "(default)"
  location_id             = var.firestore_location
  type                    = "FIRESTORE_NATIVE"
  delete_protection_state = "DELETE_PROTECTION_ENABLED"
  depends_on              = [google_project_service.apis]
}

# Website visit counts (accounts/*/sites/*/stats/{day}) keep a map of up to 200 page paths a day. Nothing queries
# inside it, so its keys aren't indexed.
resource "google_firestore_field" "stats_pages" {
  project    = var.project_id
  database   = google_firestore_database.main.name
  collection = "stats"
  field      = "pages"
  index_config {}
}

# Firebase Authentication, for the custom tokens the sign-in service issues.
resource "google_firebase_project" "main" {
  provider   = google-beta
  project    = var.project_id
  depends_on = [google_project_service.apis]
}

resource "google_identity_platform_config" "auth" {
  project = var.project_id
  # Sign-in happens with emailed codes in our own service; no password or email-link sign-in in Firebase.
  sign_in {
    allow_duplicate_emails = false
  }
  authorized_domains = [var.app_domain]
  depends_on         = [google_firebase_project.main]
}

resource "google_firebase_web_app" "dashboard" {
  provider     = google-beta
  project      = var.project_id
  display_name = "Makana dashboard"
  depends_on   = [google_firebase_project.main]
}

data "google_firebase_web_app_config" "dashboard" {
  provider   = google-beta
  project    = var.project_id
  web_app_id = google_firebase_web_app.dashboard.app_id
}

# ---------- buckets ----------

# Theme files, uploads and media. Anyone can read an object whose name they know (media URLs are public),
# but nobody can list the bucket.
resource "google_storage_bucket" "content" {
  name                        = "${var.project_id}-content"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "inherited"
  cors {
    origin          = ["*"]
    method          = ["GET", "HEAD"]
    response_header = ["Content-Type"]
    max_age_seconds = 3600
  }
  depends_on = [google_project_service.apis]
}

resource "google_storage_bucket_iam_member" "content_public_read" {
  bucket = google_storage_bucket.content.name
  role   = "roles/storage.legacyObjectReader"
  member = "allUsers"
}

# Published customer sites. Private: only the edge reads it, and only the API writes it.
resource "google_storage_bucket" "sites" {
  name                        = "${var.project_id}-sites"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  versioning {
    enabled = false
  }
  depends_on = [google_project_service.apis]
}

# The dashboard's static files, served through the load balancer and Cloud CDN.
resource "google_storage_bucket" "dashboard" {
  name                        = "${var.project_id}-dashboard"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "inherited"
  website {
    main_page_suffix = "index.html"
    # The dashboard routes in the browser, so unknown paths load the app.
    not_found_page = "index.html"
  }
  depends_on = [google_project_service.apis]
}

resource "google_storage_bucket_iam_member" "dashboard_public_read" {
  bucket = google_storage_bucket.dashboard.name
  role   = "roles/storage.objectViewer"
  member = "allUsers"
}

# Makana's public website at makanamarketing.com (apps/website, #31): static pages, served through the load balancer
# and Cloud CDN like the dashboard. Each page is also uploaded without "/index.html" (help/index.html as "help"), so
# /help is served as it is instead of being redirected to /help/; see "The public website" in infra/README.md.
resource "google_storage_bucket" "website" {
  name                        = "${var.project_id}-website"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "inherited"
  website {
    main_page_suffix = "index.html"
    not_found_page   = "404.html"
  }
  depends_on = [google_project_service.apis]
}

resource "google_storage_bucket_iam_member" "website_public_read" {
  bucket = google_storage_bucket.website.name
  role   = "roles/storage.objectViewer"
  member = "allUsers"
}

# ---------- secrets (values are added by hand, never in Terraform) ----------

resource "google_secret_manager_secret" "secrets" {
  for_each  = toset(["sendgrid-api-key", "auth-code-secret", "preview-secret", "stripe-secret-key", "stripe-webhook-secret"])
  secret_id = each.value
  replication {
    auto {}
  }
  depends_on = [google_project_service.apis]
}

# ---------- service accounts ----------

resource "google_service_account" "sa" {
  for_each     = toset(["api", "auth", "edge", "gateway", "scheduler"])
  account_id   = "makana-${each.value}"
  display_name = "Makana ${each.value}"
}

resource "google_project_iam_member" "firestore" {
  for_each = { api = "roles/datastore.user", auth = "roles/datastore.user", edge = "roles/datastore.viewer" }
  project  = var.project_id
  role     = each.value
  member   = google_service_account.sa[each.key].member
}

resource "google_storage_bucket_iam_member" "api_content" {
  bucket = google_storage_bucket.content.name
  role   = "roles/storage.objectAdmin"
  member = google_service_account.sa["api"].member
}

resource "google_storage_bucket_iam_member" "api_sites" {
  bucket = google_storage_bucket.sites.name
  role   = "roles/storage.objectAdmin"
  member = google_service_account.sa["api"].member
}

resource "google_storage_bucket_iam_member" "edge_sites" {
  bucket = google_storage_bucket.sites.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.sa["edge"].member
}

# Custom domains: the API creates DNS authorizations, certificates and certificate map entries for customers'
# own domains (services/api/src/domains.ts). Nothing else may change certificates.
resource "google_project_iam_member" "api_certificates" {
  project = var.project_id
  role    = "roles/certificatemanager.editor"
  member  = google_service_account.sa["api"].member
}

# Makana HQ's Domains & services page reads Cloud Run's latency, request and instance metrics
# (packages/platform/src/monitoring.ts). Read-only.
resource "google_project_iam_member" "api_monitoring" {
  project = var.project_id
  role    = "roles/monitoring.viewer"
  member  = google_service_account.sa["api"].member
}

# Firebase custom tokens are signed with the service's own account.
resource "google_service_account_iam_member" "auth_sign_tokens" {
  service_account_id = google_service_account.sa["auth"].name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = google_service_account.sa["auth"].member
}

resource "google_secret_manager_secret_iam_member" "access" {
  for_each = {
    "api/sendgrid-api-key"  = ["api", "sendgrid-api-key"]
    "api/preview-secret"    = ["api", "preview-secret"]
    "api/stripe-secret-key"     = ["api", "stripe-secret-key"]
    "api/stripe-webhook-secret" = ["api", "stripe-webhook-secret"]
    "auth/sendgrid-api-key" = ["auth", "sendgrid-api-key"]
    "auth/auth-code-secret" = ["auth", "auth-code-secret"]
  }
  secret_id = google_secret_manager_secret.secrets[each.value[1]].id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.sa[each.value[0]].member
}
