output "load_balancer_ip" {
  description = "Point A records for the main domain and its www, the app, API and site domains (and *.site_domain) here."
  value       = google_compute_global_address.lb.address
}

output "load_balancer_ipv6" {
  description = "Point AAAA records here. Customers' own domains are told to use both addresses."
  value       = google_compute_global_address.lb_v6.address
}

locals {
  # Every host name that points at the load balancer.
  lb_hosts = [var.main_domain, "www.${var.main_domain}", var.app_domain, var.api_domain, var.site_domain, "*.${var.site_domain}"]
}

output "dns_records" {
  description = "Every DNS record to create."
  value = concat(
    [for h in local.lb_hosts : { name = h, type = "A", data = google_compute_global_address.lb.address }],
    [for h in local.lb_hosts : { name = h, type = "AAAA", data = google_compute_global_address.lb_v6.address }],
    [for d in google_certificate_manager_dns_authorization.domains : { name = d.dns_resource_record[0].name, type = d.dns_resource_record[0].type, data = d.dns_resource_record[0].data }],
  )
}

output "registry" {
  description = "Push the api, auth and edge images here."
  value       = local.registry
}

output "dashboard_bucket" {
  value = google_storage_bucket.dashboard.name
}

output "website_bucket" {
  description = "Makana's public website (apps/website) is copied here; see The public website in infra/README.md."
  value       = google_storage_bucket.website.name
}

output "dashboard_build_env" {
  description = "Environment for building the dashboard (npm run build)."
  value = {
    VITE_API_URL              = local.api_url
    VITE_FIREBASE_API_KEY     = data.google_firebase_web_app_config.dashboard.api_key
    VITE_FIREBASE_AUTH_DOMAIN = data.google_firebase_web_app_config.dashboard.auth_domain
    VITE_FIREBASE_PROJECT_ID  = var.project_id
  }
}

output "gateway_hostname" {
  description = "API Gateway's own address, for checking it directly before DNS is set up."
  value       = google_api_gateway_gateway.main.default_hostname
}
