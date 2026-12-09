# The compute that runs the app: one Cloud Run service that scales to zero.
# Terraform owns its settings; the app pipeline only rolls out new images.

resource "google_service_account" "app" {
  account_id   = var.runtime_account_id
  display_name = "Runtime account of the ${var.environment} web app"
}

resource "google_secret_manager_secret_iam_member" "app_reads" {
  for_each = toset(var.readable_secret_ids)

  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.app.email}"
}

# The app saves and reads avatar photos in this one bucket, and nowhere else.
resource "google_storage_bucket_iam_member" "app_photos" {
  bucket = var.storage_bucket
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.app.email}"
}

# The try-on service keeps its avatars and build state in its own private bucket.
resource "google_storage_bucket_iam_member" "tryon_data" {
  bucket = var.tryon_bucket
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.app.email}"
}

# Note: the Firestore permission (roles/datastore.user) is project-wide, so it is
# granted in infra/bootstrap, which a project Owner runs. The pipeline account
# is not allowed to change project-level access.

resource "google_cloud_run_v2_service" "app" {
  name                = var.service_name
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false

  template {
    service_account = google_service_account.app.email

    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instances
    }

    # Direct VPC egress: private traffic (to the data VM) goes through our subnet.
    vpc_access {
      network_interfaces {
        network    = var.network_name
        subnetwork = var.subnet_name
      }
      egress = "PRIVATE_RANGES_ONLY"
    }

    containers {
      name  = "web"
      image = var.initial_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle = true
      }

      env {
        name  = "APP_ENV"
        value = var.environment
      }

      env {
        name  = "AUTH_TRUST_HOST"
        value = "true"
      }

      # Only set when the environment has a data VM (dev does; prod does not).
      dynamic "env" {
        for_each = var.database_host == "" ? [] : [var.database_host]
        content {
          name  = "DATABASE_HOST"
          value = env.value
        }
      }

      env {
        name  = "GCP_PROJECT_ID"
        value = var.project_id
      }

      env {
        name  = "GCS_BUCKET"
        value = var.storage_bucket
      }

      env {
        name  = "APP_URL"
        value = var.site_url
      }

      env {
        name  = "AUTH_URL"
        value = var.site_url
      }

      env {
        name = "RESEND_API_KEY"
        value_source {
          secret_key_ref {
            secret  = var.resend_api_key_secret_id
            version = "latest"
          }
        }
      }

      env {
        name  = "AUTH_GOOGLE_ID"
        value = var.google_client_id
      }

      env {
        name = "AUTH_GOOGLE_SECRET"
        value_source {
          secret_key_ref {
            secret  = var.google_client_secret_secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "AUTH_SECRET"
        value_source {
          secret_key_ref {
            secret  = var.auth_secret_id
            version = "latest"
          }
        }
      }

      # The photo-to-3D worker (used by the upload flow already live on main).
      # Left out when twin_worker_url is empty: the try-on service then builds a
      # labelled stand-in body instead of calling the GPU worker.
      dynamic "env" {
        for_each = var.twin_worker_url == "" ? [] : [var.twin_worker_url]
        content {
          name  = "TWIN_WORKER_URL"
          value = env.value
        }
      }

      dynamic "env" {
        for_each = var.twin_worker_url == "" ? [] : [var.twin_worker_token_secret_id]
        content {
          name = "TWIN_WORKER_TOKEN"
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }

      # The try-on service runs in the same instance (second container below), so the
      # web app reaches it on localhost and it is never exposed on its own.
      env {
        name  = "TRYON_API_URL"
        value = "http://127.0.0.1:8000"
      }

      # Extra plain settings for one environment only (none in dev).
      dynamic "env" {
        for_each = var.web_extra_env
        content {
          name  = env.key
          value = env.value
        }
      }

      depends_on = ["tryon"]
    }

    # The try-on service: builds the person's 3D body through the GPU worker, keeps the
    # finished avatars, and fits clothes. It shares the instance with the web container.
    containers {
      name  = "tryon"
      image = var.tryon_initial_image

      resources {
        limits = {
          cpu    = "1"
          memory = var.tryon_memory
        }
        cpu_idle = true
      }

      env {
        name  = "PORT"
        value = "8000"
      }

      dynamic "env" {
        for_each = var.twin_worker_url == "" ? [] : [var.twin_worker_url]
        content {
          name  = "ML1_API_URL"
          value = env.value
        }
      }

      dynamic "env" {
        for_each = var.twin_worker_url == "" ? [] : [var.twin_worker_token_secret_id]
        content {
          name = "ML1_API_TOKEN"
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }

      volume_mounts {
        name       = "tryon-data"
        mount_path = "/app/tryon-service/fitted_outputs"
      }

      startup_probe {
        tcp_socket {
          port = 8000
        }
        period_seconds    = 2
        failure_threshold = 30
      }
    }

    # Avatars and build state live in the storage bucket, so they survive restarts and are
    # shared by every instance.
    volumes {
      name = "tryon-data"
      gcs {
        bucket    = var.tryon_bucket
        read_only = false
      }
    }
  }

  lifecycle {
    # The app pipeline rolls out a new image on every merge into main,
    # so Terraform does not reset the image or the deploy tool fields.
    ignore_changes = [
      template[0].containers[0].image,
      template[0].containers[1].image,
      client,
      client_version,
    ]
  }

  depends_on = [
    google_secret_manager_secret_iam_member.app_reads,
    google_storage_bucket_iam_member.app_photos,
    google_storage_bucket_iam_member.tryon_data,
  ]
}

# Anyone can open the site (no custom domain needed).
resource "google_cloud_run_v2_service_iam_member" "public" {
  name     = google_cloud_run_v2_service.app.name
  location = google_cloud_run_v2_service.app.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}
