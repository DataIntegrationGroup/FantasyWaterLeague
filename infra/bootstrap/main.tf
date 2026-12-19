# What has to exist before infra/main can run: the Google APIs, somewhere to keep its
# state, and somewhere to push images. A person applies it once.

terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }

  # It creates the state bucket, so its own state stays local. Keep a copy somewhere safe.
}

provider "google" {
  project = var.project_id
  region  = var.region
}

variable "project_id" {
  type        = string
  description = "GCP project that holds the dataservices Cloud SQL instance."
}

variable "region" {
  type        = string
  description = "Same region as the dataservices instance, so nothing crosses regions."
  default     = "us-west4"
}

resource "google_project_service" "this" {
  for_each = toset([
    "artifactregistry.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "sqladmin.googleapis.com",
    "storage.googleapis.com",
  ])

  project = var.project_id
  service = each.value
  # The project is shared with other applications.
  disable_on_destroy = false
}

resource "google_storage_bucket" "tfstate" {
  project  = var.project_id
  name     = "${var.project_id}-fwl-tfstate"
  location = var.region
  # State holds the generated database passwords.
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false

  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      num_newer_versions = 20
      with_state         = "ARCHIVED"
    }
    action {
      type = "Delete"
    }
  }
}

resource "google_artifact_registry_repository" "images" {
  project       = var.project_id
  location      = var.region
  repository_id = "fwl"
  format        = "DOCKER"
  description   = "Fantasy Water League images"

  depends_on = [google_project_service.this]
}

output "state_bucket" {
  value = google_storage_bucket.tfstate.name
}

output "image_repository" {
  value = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.images.repository_id}"
}
