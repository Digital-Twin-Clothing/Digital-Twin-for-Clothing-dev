output "internal_ip" {
  description = "Private address of the avatar worker"
  value       = google_compute_instance.worker.network_interface[0].network_ip
}
