# The GeoParquet and CSV game files, and the job that writes them and lists them in STAC.

resource "google_storage_bucket" "games" {
  project                     = var.project_id
  name                        = "${var.project_id}-fwl-games"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = var.public ? "inherited" : "enforced"
  # The files can be written again from the database at any time.
  force_destroy = true

  # Lets notebooks and DuckDB in a browser read parts of a file.
  cors {
    origin          = ["*"]
    method          = ["GET", "HEAD"]
    response_header = ["Content-Type", "Content-Range", "Accept-Ranges", "Range"]
    max_age_seconds = 3600
  }
}

resource "google_storage_bucket_iam_member" "writer" {
  bucket = google_storage_bucket.games.name
  role   = "roles/storage.objectUser"
  member = google_service_account.this["app"].member
}

resource "google_storage_bucket_iam_member" "public" {
  count = var.public ? 1 : 0

  bucket = google_storage_bucket.games.name
  role   = "roles/storage.objectViewer"
  member = "allUsers"
}

# One pass: creates the game's tables, pulls sites and readings, loads the past weeks,
# and writes the files. Run it with `gcloud run jobs execute fwl-ingest`.
resource "google_cloud_run_v2_job" "ingest" {
  project             = var.project_id
  name                = "fwl-ingest"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.this["app"].email
      timeout         = "3600s"
      max_retries     = 0

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [local.connection]
        }
      }

      containers {
        image   = "${local.images}/fwl-api:${var.image_tag}"
        command = ["sh", "-c", "alembic upgrade head && python -m app.ingest"]

        resources {
          limits = {
            cpu    = "1"
            memory = "1Gi"
          }
        }

        env {
          name  = "EXPORT_URL"
          value = "gs://${google_storage_bucket.games.name}"
        }

        env {
          name  = "EXPORT_HREF"
          value = "https://storage.googleapis.com/${google_storage_bucket.games.name}"
        }

        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.this["database-url"].secret_id
              version = "latest"
            }
          }
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }
  }

  # The setup job makes the login it uses.
  depends_on = [
    terraform_data.setup,
    google_storage_bucket_iam_member.writer,
  ]
}
