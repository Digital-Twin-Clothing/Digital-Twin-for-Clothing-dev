variable "project_id" {
  description = "Google Cloud project ID (prod runs in the same project as dev)"
  type        = string
}

variable "environment" {
  description = "Environment name, used in labels and resource names"
  type        = string
}

variable "project_label" {
  description = "Value of the project label on every resource"
  type        = string
}

variable "region" {
  description = "Region for all regional resources of prod"
  type        = string
}

variable "network_name" {
  description = "Existing VPC network that prod joins (created by the dev environment)"
  type        = string
}

variable "subnet_name" {
  description = "Prod's own subnet in that network, in the prod region"
  type        = string
}

variable "subnet_cidr" {
  type = string
}

variable "service_name" {
  description = "Cloud Run service that runs prod (deployed by the prod repository's Cloud Build trigger)"
  type        = string
}

variable "initial_image" {
  description = "Web image used only if the service has to be created from scratch"
  type        = string
}

variable "tryon_initial_image" {
  description = "Try-on image used only if the container has to be created from scratch"
  type        = string
}

variable "site_url" {
  description = "Public URL of the prod site, used in sign-in and email links"
  type        = string
}

variable "google_client_id" {
  description = "Client ID of the Google OAuth client for sign in with Google (not a secret)"
  type        = string
}

variable "gpu_worker_enabled" {
  description = "Send avatar builds to the shared GPU worker. Turn on only while the GPU VM is running; when off, prod builds a labelled stand-in body"
  type        = bool
  default     = false
}

variable "twin_worker_url" {
  description = "Private URL of the shared GPU avatar worker VM (created outside Terraform)"
  type        = string
}

variable "twin_worker_token_secret_id" {
  description = "Secret Manager secret with the GPU worker's bearer token (created with the worker, shared with dev)"
  type        = string
}

variable "commit_sha" {
  description = "Prod commit that is live; shown by /api/health (the Cloud Build image does not carry it)"
  type        = string
}
