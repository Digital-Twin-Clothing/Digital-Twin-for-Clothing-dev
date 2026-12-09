# State lives in the same bucket as dev (made by infra/bootstrap), under its own
# prefix. Cloud Storage locks the state on every run.
terraform {
  backend "gcs" {
    bucket = "digital-twin-clothing-tfstate"
    prefix = "prod"
  }
}
