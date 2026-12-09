# These three were first created by hand on 8 Dec 2026 (prod deployment). Importing
# them puts them under Terraform without recreating them, so the prod address stays
# the same. The import blocks can be removed after the first successful apply.

import {
  to = module.app.google_cloud_run_v2_service.app
  id = "projects/${var.project_id}/locations/${var.region}/services/${var.service_name}"
}

import {
  to = google_compute_subnetwork.prod
  id = "projects/${var.project_id}/regions/${var.region}/subnetworks/${var.subnet_name}"
}

import {
  to = google_compute_firewall.worker_from_prod
  id = "projects/${var.project_id}/global/firewalls/avatar-worker-prod-ingress"
}
