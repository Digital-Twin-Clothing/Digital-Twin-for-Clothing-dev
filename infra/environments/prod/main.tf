# The prod environment. It reuses the dev modules and runs in the same Google Cloud
# project as dev (the separate prod project is not available to the team), with its
# own runtime account, secrets, buckets and subnet. The app code is built and rolled
# out by the prod repository's Cloud Build trigger; Terraform owns the settings.
#
# Not managed here: the Firestore database (shared with dev; the app reads only a
# project ID) and the GPU worker VM (shared with dev, created outside Terraform).
#
# One-time step after the first apply, by a project Owner (project-wide roles are
# not granted by the pipeline, the same as for dev in infra/bootstrap):
#   gcloud projects add-iam-policy-binding digital-twin-clothing \
#     --member=serviceAccount:web-app-prod@digital-twin-clothing.iam.gserviceaccount.com \
#     --role=roles/datastore.user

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
  auth_secret_id     = google_secret_manager_secret.auth_secret.secret_id
  readable_secret_ids = [
    google_secret_manager_secret.auth_secret.secret_id,
    google_secret_manager_secret.resend_api_key.secret_id,
    google_secret_manager_secret.google_client_secret.secret_id,
    var.twin_worker_token_secret_id,
  ]

  # Empty URL = no GPU: the try-on service builds the labelled stand-in body.
  twin_worker_url             = var.gpu_worker_enabled ? var.twin_worker_url : ""
  twin_worker_token_secret_id = var.twin_worker_token_secret_id
  tryon_initial_image         = var.tryon_initial_image
  tryon_bucket                = google_storage_bucket.tryon_data.name

  project_id               = var.project_id
  storage_bucket           = google_storage_bucket.app_storage.name
  site_url                 = var.site_url
  resend_api_key_secret_id = google_secret_manager_secret.resend_api_key.secret_id

  google_client_id               = var.google_client_id
  google_client_secret_secret_id = google_secret_manager_secret.google_client_secret.secret_id

  web_extra_env = {
    COMMIT_SHA = var.commit_sha
  }

  # The app must not start before its secrets have a value.
  depends_on = [
    google_secret_manager_secret_version.auth_secret,
    google_secret_manager_secret_version.resend_api_key,
    google_secret_manager_secret_version.google_client_secret,
  ]
}

# Private storage for photos (web app) and avatars (try-on service), separate from dev.
resource "google_storage_bucket" "app_storage" {
  name                        = "${var.project_id}-${var.environment}-app-storage"
  location                    = upper(var.region)
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
}

resource "google_storage_bucket" "tryon_data" {
  name                        = "${var.project_id}-${var.environment}-tryon-data"
  location                    = upper(var.region)
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
}
