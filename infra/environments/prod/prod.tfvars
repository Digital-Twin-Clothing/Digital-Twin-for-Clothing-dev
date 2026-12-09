# Non-secret settings for prod. Secrets are generated or added by hand (secrets.tf).
project_id    = "digital-twin-clothing"
environment   = "prod"
project_label = "digital-twin-for-clothing"
region        = "europe-west1"

# Prod joins the dev network with its own subnet, so it can reach the shared GPU worker.
network_name = "digital-twin-dev-vpc"
subnet_name  = "digital-twin-prod-europe-west1"
subnet_cidr  = "10.20.0.0/24"

service_name        = "digital-twin-for-clothing-prod-git"
initial_image       = "europe-west1-docker.pkg.dev/digital-twin-clothing/cloud-run-source-deploy/digital-twin-clothing-digital-twin-for-clothing-prod/digital-twin-for-clothing-prod-git:f12ac5e1f23c79d36b9fa2812919756f7e908489"
tryon_initial_image = "us-east4-docker.pkg.dev/digital-twin-clothing/digital-twin-dev/tryon:571bc34eb83cb0ef45490fe9a30ef9458be8a295"
commit_sha          = "f12ac5e1f23c79d36b9fa2812919756f7e908489"

site_url         = "https://digital-twin-for-clothing-prod-git-878155745446.europe-west1.run.app"
google_client_id = "878155745446-b7ah5bedg15crtkdakkqmuebv78js452.apps.googleusercontent.com"

# The GPU worker VM is shared with dev and is usually switched off to save cost.
# Set gpu_worker_enabled = true (in a pull request) only while it is running.
gpu_worker_enabled          = false
twin_worker_url             = "http://10.12.0.5:8000"
twin_worker_token_secret_id = "avatar-worker-token-dev"
