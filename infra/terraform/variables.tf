variable "project_id" {
  description = "Google Cloud project to deploy into."
  type        = string
}

variable "region" {
  description = "Region for Cloud Run, API Gateway, buckets and Artifact Registry."
  type        = string
  default     = "us-west1"
}

variable "firestore_location" {
  description = "Firestore location. nam5 is the US multi-region."
  type        = string
  default     = "nam5"
}

variable "app_domain" {
  description = "Where the dashboard is served, e.g. app.makanamarketing.com."
  type        = string
}

variable "api_domain" {
  description = "Where the API and sign-in service are served, e.g. api.makanamarketing.com."
  type        = string
}

variable "main_domain" {
  description = "Makana's own website. The bare site_domain (and its www) redirect here."
  type        = string
  default     = "makanamarketing.com"
}

variable "site_domain" {
  description = "Free customer site addresses are <handle>.<site_domain>, e.g. kona.makana.marketing. Makana itself lives on makanamarketing.com."
  type        = string
  default     = "makana.marketing"
}

variable "image_tag" {
  description = "Tag of the api, auth and edge images in Artifact Registry (e.g. the git commit)."
  type        = string
}

variable "mail_from" {
  description = "Sender address for sign-in codes and invitations. Must be a verified sender in SendGrid."
  type        = string
}

variable "sendgrid_signin_template" {
  description = "Optional SendGrid dynamic template id for sign-in codes."
  type        = string
  default     = ""
}

variable "trusted_proxy_hops" {
  description = "How many X-Forwarded-For entries our own proxies append (see clientIp in packages/platform). Check the header on the first deploy and adjust."
  type        = number
  default     = 1
}

variable "stripe_publishable_key" {
  description = "Makana's Stripe publishable key (pk_live_… or pk_test_…), for Stripe Elements on guest pages and point of sale."
  type        = string
}
