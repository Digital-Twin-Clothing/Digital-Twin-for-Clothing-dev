# Prod's own secrets, the same way as dev (infra/environments/dev/secrets.tf).
# The sign-in secret is generated here. The Resend key and the Google client secret
# start as placeholders; a project Owner copies the real values from dev once,
# without printing them:
#   gcloud secrets versions access latest --secret=resend-api-key-dev | gcloud secrets versions add resend-api-key-prod --data-file=-
#   gcloud secrets versions access latest --secret=google-oauth-client-secret-dev | gcloud secrets versions add google-oauth-client-secret-prod --data-file=-
# Terraform ignores later changes to those values, so it will not overwrite them.

resource "random_password" "auth_secret" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret" "auth_secret" {
  secret_id = "auth-secret-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "auth_secret" {
  secret      = google_secret_manager_secret.auth_secret.id
  secret_data = random_password.auth_secret.result
}

resource "google_secret_manager_secret" "resend_api_key" {
  secret_id = "resend-api-key-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "resend_api_key" {
  secret      = google_secret_manager_secret.resend_api_key.id
  secret_data = "placeholder-replace-with-real-key"

  lifecycle {
    ignore_changes = [secret_data]
  }
}

resource "google_secret_manager_secret" "google_client_secret" {
  secret_id = "google-oauth-client-secret-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "google_client_secret" {
  secret      = google_secret_manager_secret.google_client_secret.id
  secret_data = "placeholder-replace-with-real-secret"

  lifecycle {
    ignore_changes = [secret_data]
  }
}
