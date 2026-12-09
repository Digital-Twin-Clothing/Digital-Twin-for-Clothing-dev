variable "service_name" {
  type = string
}

variable "region" {
  type = string
}

variable "environment" {
  type = string
}

variable "runtime_account_id" {
  type = string
}

variable "network_name" {
  type = string
}

variable "subnet_name" {
  type = string
}

variable "initial_image" {
  description = "Image used only when the service is first created; the app pipeline replaces it"
  type        = string
}

variable "max_instances" {
  type    = number
  default = 2
}

variable "database_host" {
  description = "Private address of the data VM; empty when the environment has none"
  type        = string
  default     = ""
}

variable "auth_secret_id" {
  type = string
}

variable "readable_secret_ids" {
  description = "Secret Manager secrets the app may read"
  type        = list(string)
}

variable "project_id" {
  description = "Google Cloud project ID, used by the app to reach Firestore and Cloud Storage"
  type        = string
}

variable "storage_bucket" {
  description = "Private bucket where the app saves uploaded avatar photos"
  type        = string
}

variable "site_url" {
  description = "Public URL of the site, used in the links of verification emails"
  type        = string
}

variable "resend_api_key_secret_id" {
  description = "Secret Manager secret that holds the Resend API key for verification emails"
  type        = string
}

variable "google_client_id" {
  description = "Client ID of the Google OAuth client used for sign in with Google (not a secret)"
  type        = string
}

variable "google_client_secret_secret_id" {
  description = "Secret Manager secret that holds the Google OAuth client secret"
  type        = string
}

variable "twin_worker_url" {
  description = "Private URL of the GPU avatar worker (the web app's photo upload flow and the try-on service call it); empty to use the labelled stand-in body"
  type        = string
  default     = ""
}

variable "twin_worker_token_secret_id" {
  description = "Secret Manager secret that holds the avatar worker's bearer token"
  type        = string
  default     = ""
}

variable "tryon_initial_image" {
  description = "Try-on service image used only when the container is first created; the app pipeline replaces it"
  type        = string
}

variable "tryon_memory" {
  description = "Memory of the try-on service container"
  type        = string
  default     = "2Gi"
}

variable "tryon_bucket" {
  description = "Private bucket where the try-on service keeps avatars and build state"
  type        = string
}

variable "web_extra_env" {
  description = "Extra plain environment variables for the web container"
  type        = map(string)
  default     = {}
}
