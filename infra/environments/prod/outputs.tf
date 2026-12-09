output "site_url" {
  description = "Prod site on Cloud Run"
  value       = module.app.url
}

output "app_bucket" {
  value = google_storage_bucket.app_storage.name
}

output "tryon_bucket" {
  value = google_storage_bucket.tryon_data.name
}

output "gpu_worker_enabled" {
  value = var.gpu_worker_enabled
}
