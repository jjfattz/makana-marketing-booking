# API Gateway in front of the API and sign-in services. The load balancer sends api.<domain> here.
resource "google_api_gateway_api" "main" {
  provider     = google-beta
  api_id       = "makana"
  display_name = "Makana API"
  depends_on   = [google_project_service.apis]
}

# Each gateway API gets its own managed service, which has to be enabled.
resource "google_project_service" "gateway_managed" {
  service            = google_api_gateway_api.main.managed_service
  disable_on_destroy = false
}

resource "google_api_gateway_api_config" "main" {
  provider             = google-beta
  api                  = google_api_gateway_api.main.api_id
  api_config_id_prefix = "makana-"
  openapi_documents {
    document {
      path = "openapi.yaml"
      contents = base64encode(templatefile("${path.module}/openapi.yaml.tftpl", {
        api_url  = google_cloud_run_v2_service.svc["api"].uri
        auth_url = google_cloud_run_v2_service.svc["auth"].uri
      }))
    }
  }
  gateway_config {
    backend_config {
      google_service_account = google_service_account.sa["gateway"].email
    }
  }
  lifecycle {
    create_before_destroy = true
  }
}

resource "google_api_gateway_gateway" "main" {
  provider     = google-beta
  region       = var.region
  gateway_id   = "makana"
  api_config   = google_api_gateway_api_config.main.id
  display_name = "Makana"
  depends_on   = [google_project_service.gateway_managed]
}

resource "google_cloud_run_v2_service_iam_member" "gateway_invokes" {
  for_each = toset(["api", "auth"])
  name     = google_cloud_run_v2_service.svc[each.key].name
  location = var.region
  role     = "roles/run.invoker"
  member   = google_service_account.sa["gateway"].member
}
