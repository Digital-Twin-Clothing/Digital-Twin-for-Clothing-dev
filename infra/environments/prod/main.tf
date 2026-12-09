# The prod environment. It reuses the dev modules and runs in the same Google Cloud
# project as dev (the separate prod project is not available to the team). Prod has
# its own Cloud Run service, runtime account and subnet.
#
# Prod uses dev's data: the Firestore database (the app reads only a project ID, so
# it cannot be split), and with it dev's secrets and buckets. Splitting only the
# buckets would leave accounts in the shared database pointing at photos and avatars
# in the other environment's bucket, and deleting an account on one site would leave
# its files behind in the other. Dev's Terraform owns those secrets and buckets; prod
# only gets read and write access to them.
#
# Not managed here: the database, dev's secrets and buckets (dev's Terraform), and
# the GPU worker VM (shared with dev, created outside Terraform).
#
# One-time step after the first apply, by a project Owner (project-wide roles are
# not granted by the pipeline, the same as for dev in infra/bootstrap):
#   gcloud projects add-iam-policy-binding digital-twin-clothing \
#     --member=serviceAccount:web-app-prod@digital-twin-clothing.iam.gserviceaccount.com \
#     --role=roles/datastore.user

locals {
  # Owned by infra/environments/dev.
  auth_secret_id                 = "auth-secret-dev"
  resend_api_key_secret_id       = "resend-api-key-dev"
  google_client_secret_secret_id = "google-oauth-client-secret-dev"
  app_bucket                     = "${var.project_id}-dev-app-storage"
  tryon_bucket                   = "${var.project_id}-dev-tryon-data"
}

data "google_compute_network" "shared" {
  name = var.network_name
}

# Prod's own subnet in the shared network. Cloud Run sends private traffic (to the
# GPU worker) through it.
resource "google_compute_subnetwork" "prod" {
  name                     = var.subnet_name
  ip_cidr_range            = var.subnet_cidr
  region                   = var.region
  network                  = data.google_compute_network.shared.id
  private_ip_google_access = true
}

# Only prod's subnet may reach the GPU worker, and only on its API port.
resource "google_compute_firewall" "worker_from_prod" {
  name        = "avatar-worker-prod-ingress"
  network     = data.google_compute_network.shared.name
  description = "Prod Cloud Run (europe-west1) to the avatar GPU worker"

  allow {
    protocol = "tcp"
    ports    = ["8000"]
  }

  source_ranges = [var.subnet_cidr]
  target_tags   = ["avatar-worker"]
}

module "app" {
  source = "../../modules/cloud_run"

  service_name       = var.service_name
  region             = var.region
  environment        = var.environment
  runtime_account_id = "web-app-${var.environment}"
  network_name       = data.google_compute_network.shared.name
  subnet_name        = google_compute_subnetwork.prod.name
  initial_image      = var.initial_image
  auth_secret_id     = local.auth_secret_id
  readable_secret_ids = [
    local.auth_secret_id,
    local.resend_api_key_secret_id,
    local.google_client_secret_secret_id,
    var.twin_worker_token_secret_id,
  ]

  # Empty URL = no GPU: the try-on service builds the labelled stand-in body.
  twin_worker_url             = var.gpu_worker_enabled ? var.twin_worker_url : ""
  twin_worker_token_secret_id = var.twin_worker_token_secret_id
  tryon_initial_image         = var.tryon_initial_image
  tryon_bucket                = local.tryon_bucket

  project_id               = var.project_id
  storage_bucket           = local.app_bucket
  site_url                 = var.site_url
  resend_api_key_secret_id = local.resend_api_key_secret_id

  google_client_id               = var.google_client_id
  google_client_secret_secret_id = local.google_client_secret_secret_id

  web_extra_env = {
    COMMIT_SHA = var.commit_sha
  }
}
