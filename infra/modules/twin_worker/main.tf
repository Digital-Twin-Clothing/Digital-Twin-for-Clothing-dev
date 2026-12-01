resource "google_service_account" "worker" {
  account_id   = "${var.worker_name}-runtime"
  display_name = "Runtime account for ${var.worker_name}"
}

resource "google_secret_manager_secret_iam_member" "worker_token" {
  secret_id = var.worker_token_secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.worker.email}"
}

resource "google_artifact_registry_repository_iam_member" "worker_image" {
  project    = var.project_id
  location   = var.region
  repository = var.registry_repository_id
  role       = "roles/artifactregistry.reader"
  member     = "serviceAccount:${google_service_account.worker.email}"
}

resource "google_compute_disk" "models" {
  name = "${var.worker_name}-models"
  type = "pd-balanced"
  zone = var.zone
  size = var.model_disk_size_gb

  labels = var.labels
}

resource "google_compute_instance" "worker" {
  name                      = var.worker_name
  machine_type              = var.machine_type
  zone                      = var.zone
  tags                      = ["twin-worker"]
  allow_stopping_for_update = true

  labels = var.labels

  boot_disk {
    initialize_params {
      image = "projects/deeplearning-platform-release/global/images/family/common-cu129-ubuntu-2204-nvidia-580"
      size  = 100
      type  = "pd-balanced"
    }
  }

  attached_disk {
    source      = google_compute_disk.models.id
    device_name = "avatar-models"
    mode        = "READ_WRITE"
  }

  network_interface {
    subnetwork = var.subnet_id
  }

  service_account {
    email  = google_service_account.worker.email
    scopes = ["cloud-platform"]
  }

  scheduling {
    automatic_restart   = true
    on_host_maintenance = "TERMINATE"
    provisioning_model  = "STANDARD"
  }

  metadata = {
    enable-oslogin         = "TRUE"
    block-project-ssh-keys = "TRUE"
  }

  metadata_startup_script = templatefile("${path.module}/startup.sh.tftpl", {
    project_id             = var.project_id
    worker_token_secret_id = var.worker_token_secret_id
    worker_image           = var.image
  })

  depends_on = [
    google_secret_manager_secret_iam_member.worker_token,
    google_artifact_registry_repository_iam_member.worker_image,
  ]
}
