# One global HTTPS load balancer, on one IPv4 and one IPv6 address:
#   app.<domain>                 -> dashboard bucket (Cloud CDN)
#   api.<domain>                 -> API Gateway -> api and auth on Cloud Run
#   <site_domain>, www.<site_domain> -> 301 to https://<main_domain> (no business owns the bare domain)
#   everything else              -> the edge on Cloud Run (Cloud CDN): <handle>.<site_domain> and customers' own
#                                   domains. The API adds each custom domain's certificate to the certificate map
#                                   below (services/api/src/domains.ts); no URL map change is needed per domain.

resource "google_compute_global_address" "lb" {
  name       = "makana-lb"
  depends_on = [google_project_service.apis]
}

# Custom domains' AAAA records point here.
resource "google_compute_global_address" "lb_v6" {
  name       = "makana-lb-v6"
  ip_version = "IPV6"
  depends_on = [google_project_service.apis]
}

resource "google_compute_region_network_endpoint_group" "edge" {
  name                  = "makana-edge"
  region                = var.region
  network_endpoint_type = "SERVERLESS"
  cloud_run {
    service = google_cloud_run_v2_service.svc["edge"].name
  }
}

resource "google_compute_region_network_endpoint_group" "gateway" {
  provider              = google-beta
  name                  = "makana-gateway"
  region                = var.region
  network_endpoint_type = "SERVERLESS"
  serverless_deployment {
    platform = "apigateway.googleapis.com"
    resource = google_api_gateway_gateway.main.gateway_id
  }
}

resource "google_compute_backend_service" "edge" {
  name                  = "makana-edge"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  enable_cdn            = true
  # The edge sets Cache-Control: pages for minutes, theme assets for a year.
  cdn_policy {
    cache_mode        = "USE_ORIGIN_HEADERS"
    negative_caching  = true
    serve_while_stale = 86400
    # Every customer site shares this backend, so the host name must be part of the cache key.
    cache_key_policy {
      include_host         = true
      include_protocol     = true
      include_query_string = true
    }
  }
  backend {
    group = google_compute_region_network_endpoint_group.edge.id
  }
}

resource "google_compute_backend_service" "gateway" {
  name                  = "makana-api"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  backend {
    group = google_compute_region_network_endpoint_group.gateway.id
  }
}

resource "google_compute_backend_bucket" "dashboard" {
  name        = "makana-dashboard"
  bucket_name = google_storage_bucket.dashboard.name
  enable_cdn  = true
}

resource "google_compute_url_map" "main" {
  name            = "makana"
  default_service = google_compute_backend_service.edge.id

  host_rule {
    hosts        = [var.app_domain]
    path_matcher = "dashboard"
  }
  host_rule {
    hosts        = [var.api_domain]
    path_matcher = "api"
  }
  host_rule {
    hosts        = [var.site_domain, "www.${var.site_domain}"]
    path_matcher = "makana-website"
  }
  path_matcher {
    name            = "dashboard"
    default_service = google_compute_backend_bucket.dashboard.id
  }
  path_matcher {
    name            = "api"
    default_service = google_compute_backend_service.gateway.id
  }
  path_matcher {
    name = "makana-website"
    default_url_redirect {
      host_redirect          = var.main_domain
      path_redirect          = "/"
      https_redirect         = true
      strip_query            = true
      redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    }
  }
}

# ---------- certificates (Certificate Manager, DNS authorization so the wildcard works) ----------

resource "google_certificate_manager_dns_authorization" "domains" {
  for_each   = toset([var.app_domain, var.api_domain, var.site_domain])
  name       = "makana-${replace(each.value, ".", "-")}"
  domain     = each.value
  depends_on = [google_project_service.apis]
}

resource "google_certificate_manager_certificate" "main" {
  name = "makana"
  managed {
    domains            = [var.app_domain, var.api_domain, var.site_domain, "*.${var.site_domain}"]
    dns_authorizations = [for d in google_certificate_manager_dns_authorization.domains : d.id]
  }
}

resource "google_certificate_manager_certificate_map" "main" {
  name = "makana"
}

resource "google_certificate_manager_certificate_map_entry" "primary" {
  name         = "makana-primary"
  map          = google_certificate_manager_certificate_map.main.name
  certificates = [google_certificate_manager_certificate.main.id]
  matcher      = "PRIMARY"
}

resource "google_compute_target_https_proxy" "main" {
  name            = "makana"
  url_map         = google_compute_url_map.main.id
  certificate_map = "//certificatemanager.googleapis.com/${google_certificate_manager_certificate_map.main.id}"
}

resource "google_compute_global_forwarding_rule" "https" {
  for_each              = { v4 = google_compute_global_address.lb.id, v6 = google_compute_global_address.lb_v6.id }
  name                  = each.key == "v4" ? "makana-https" : "makana-https-v6"
  target                = google_compute_target_https_proxy.main.id
  ip_address            = each.value
  port_range            = "443"
  load_balancing_scheme = "EXTERNAL_MANAGED"
}

# Plain HTTP: Makana's own hosts redirect to HTTPS here. Customer sites go to the edge, which redirects to HTTPS
# unless the business turned off Force HTTPS (it sees X-Forwarded-Proto: http).
resource "google_compute_url_map" "http_redirect" {
  name            = "makana-http"
  default_service = google_compute_backend_service.edge.id

  host_rule {
    hosts        = [var.app_domain, var.api_domain]
    path_matcher = "to-https"
  }
  host_rule {
    hosts        = [var.site_domain, "www.${var.site_domain}"]
    path_matcher = "makana-website"
  }
  path_matcher {
    name = "to-https"
    default_url_redirect {
      https_redirect         = true
      strip_query            = false
      redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    }
  }
  path_matcher {
    name = "makana-website"
    default_url_redirect {
      host_redirect          = var.main_domain
      path_redirect          = "/"
      https_redirect         = true
      strip_query            = true
      redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    }
  }
}

resource "google_compute_target_http_proxy" "http_redirect" {
  name    = "makana-http"
  url_map = google_compute_url_map.http_redirect.id
}

resource "google_compute_global_forwarding_rule" "http" {
  for_each              = { v4 = google_compute_global_address.lb.id, v6 = google_compute_global_address.lb_v6.id }
  name                  = each.key == "v4" ? "makana-http" : "makana-http-v6"
  target                = google_compute_target_http_proxy.http_redirect.id
  ip_address            = each.value
  port_range            = "80"
  load_balancing_scheme = "EXTERNAL_MANAGED"
}
