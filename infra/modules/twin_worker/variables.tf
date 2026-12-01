variable "project_id" {
  type = string
}

variable "region" {
  type = string
}

variable "zone" {
  type = string
}

variable "subnet_id" {
  type = string
}

variable "worker_name" {
  type = string
}

variable "machine_type" {
  type = string
}

variable "image" {
  type = string
}

variable "registry_repository_id" {
  type = string
}

variable "worker_token_secret_id" {
  type = string
}

variable "model_disk_size_gb" {
  type    = number
  default = 100
}

variable "labels" {
  type = map(string)
}
