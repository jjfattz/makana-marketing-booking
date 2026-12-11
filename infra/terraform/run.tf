locals {
  common_env = {
    MAKANA_ENV           = "prod"
    GOOGLE_CLOUD_PROJECT = var.project_id
    REGION               = var.region
    CONTENT_BUCKET       = google_storage_bucket.content.name
    SITES_BUCKET         = google_storage_bucket.sites.name
    DASHBOARD_URL        = local.dashboard_url
    API_URL              = local.api_url
    SITE_DOMAIN          = var.site_domain
    WEBSITE_URL          = "https://${var.main_domain}"
    TRUSTED_PROXY_HOPS   = tostring(var.trusted_proxy_hops)
  }
  run = {
    # The API and sign-in service are reached only through API Gateway, which calls them with its own identity.
    api = {
      ingress = "INGRESS_TRAFFIC_ALL"
      memory  = "1Gi"
      min     = 1
      env = {
        DASHBOARD_ORIGINS      = local.dashboard_url
        MAIL_FROM              = var.mail_from
        JOBS_ENABLED           = "1"
        STRIPE_PUBLISHABLE_KEY = var.stripe_publishable_key
        # Custom domains: the records businesses add point here, and their certificates go in this map.
        LB_IPV4  = google_compute_global_address.lb.address
        LB_IPV6  = google_compute_global_address.lb_v6.address
        CERT_MAP = google_certificate_manager_certificate_map.main.name
      }
      secrets = { SENDGRID_API_KEY = "sendgrid-api-key", PREVIEW_SECRET = "preview-secret", STRIPE_SECRET_KEY = "stripe-secret-key", STRIPE_WEBHOOK_SECRET = "stripe-webhook-secret" }
    }
    auth = {
      ingress = "INGRESS_TRAFFIC_ALL"
      memory  = "512Mi"
      min     = 0
      env     = { DASHBOARD_ORIGINS = local.dashboard_url, MAIL_FROM = var.mail_from, SENDGRID_SIGNIN_TEMPLATE = var.sendgrid_signin_template }
      secrets = { SENDGRID_API_KEY = "sendgrid-api-key", AUTH_CODE_SECRET = "auth-code-secret" }
    }
    # The edge serves customer sites to everyone, but only through the load balancer (and its CDN).
    edge = {
      ingress = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
      memory  = "512Mi"
      min     = 1
      env     = {}
      secrets = {}
    }
  }
}

resource "google_cloud_run_v2_service" "svc" {
  for_each            = local.run
  name                = "makana-${each.key}"
  location            = var.region
  ingress             = each.value.ingress
  deletion_protection = false

  template {
    service_account                  = google_service_account.sa[each.key].email
    max_instance_request_concurrency = 80
    timeout                          = "120s"
    scaling {
      min_instance_count = each.value.min
      max_instance_count = 20
    }
    containers {
      image = "${local.registry}/${each.key}:${var.image_tag}"
      resources {
        limits            = { cpu = "1", memory = each.value.memory }
        startup_cpu_boost = true
      }
      dynamic "env" {
        for_each = merge(local.common_env, each.value.env)
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = each.value.secrets
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets[env.value].secret_id
              version = "latest"
            }
          }
        }
      }
    }
  }

  depends_on = [google_project_service.apis, google_secret_manager_secret_iam_member.access]
}

resource "google_cloud_run_v2_service_iam_member" "edge_public" {
  name     = google_cloud_run_v2_service.svc["edge"].name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# ---------- scheduled work ----------
# Reminders, thank-yous, expired payment links and daily summaries. Cloud Scheduler calls the API's Cloud Run
# address directly with its own identity; API Gateway never forwards /internal, so no one else can reach it.

resource "google_cloud_run_v2_service_iam_member" "scheduler_invokes" {
  name     = google_cloud_run_v2_service.svc["api"].name
  location = var.region
  role     = "roles/run.invoker"
  member   = google_service_account.sa["scheduler"].member
}

resource "google_cloud_scheduler_job" "jobs" {
  name             = "makana-jobs"
  region           = var.region
  schedule         = "*/5 * * * *"
  time_zone        = "Etc/UTC"
  attempt_deadline = "300s"
  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.svc["api"].uri}/internal/jobs"
    oidc_token {
      service_account_email = google_service_account.sa["scheduler"].email
      audience              = google_cloud_run_v2_service.svc["api"].uri
    }
  }
  retry_config {
    retry_count = 0
  }
  depends_on = [google_project_service.apis, google_cloud_run_v2_service_iam_member.scheduler_invokes]
}
