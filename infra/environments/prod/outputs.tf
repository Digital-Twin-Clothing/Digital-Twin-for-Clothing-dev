output "site_url" {
  description = "Prod site on Cloud Run"
  value       = module.app.url
}

output "app_bucket" {
  value = local.app_bucket
}

output "tryon_bucket" {
  value = local.tryon_bucket
}

output "gpu_worker_enabled" {
  value = var.gpu_worker_enabled
}
