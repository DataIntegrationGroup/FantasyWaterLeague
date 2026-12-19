# One database on the shared dataservices instance. The instance belongs to Data
# Services and holds other applications' data, so it is only looked up here.

data "google_sql_database_instance" "shared" {
  project = var.project_id
  name    = var.sql_instance
}

locals {
  connection = data.google_sql_database_instance.shared.connection_name
  socket     = "/cloudsql/${local.connection}"
  images     = "${var.region}-docker.pkg.dev/${var.project_id}/fwl"
}

resource "google_sql_database" "fwl" {
  project  = var.project_id
  instance = data.google_sql_database_instance.shared.name
  name     = "fwl"

  lifecycle {
    prevent_destroy = true
  }
}

# The instance requires all four kinds of character. These two special ones are safe in a
# connection URL.
resource "random_password" "db" {
  for_each = toset(["admin", "app", "stac"])

  length           = 32
  min_lower        = 1
  min_upper        = 1
  min_numeric      = 1
  min_special      = 1
  override_special = "-_"
}

# Cloud SQL makes this an administrator of the whole instance, which installing
# extensions and pgSTAC needs. Only the setup job uses it. The setup job creates the two
# everyday logins, fwl_app and fwl_stac, which can reach this database and no other.
resource "google_sql_user" "admin" {
  project  = var.project_id
  instance = data.google_sql_database_instance.shared.name
  name     = "fwl_admin"
  password = random_password.db["admin"].result
}

# --------------------------------------------------------------------------- identities

resource "google_service_account" "this" {
  for_each = {
    setup = "prepares the database"
    app   = "runs the game's jobs"
    stac  = "serves the STAC API"
  }

  project      = var.project_id
  account_id   = "fwl-${each.key}"
  display_name = "Fantasy Water League: ${each.value}"
}

# There is no narrower grant: connecting through the Cloud SQL socket is a project role.
resource "google_project_iam_member" "sql_client" {
  for_each = google_service_account.this

  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = each.value.member
}

# --------------------------------------------------------------------------- secrets

locals {
  secrets = {
    db-admin-password = {
      value   = random_password.db["admin"].result
      readers = ["setup"]
    }
    db-app-password = {
      value   = random_password.db["app"].result
      readers = ["setup"]
    }
    db-stac-password = {
      value   = random_password.db["stac"].result
      readers = ["setup", "stac"]
    }
    database-url = {
      value   = "postgresql+psycopg://fwl_app:${random_password.db["app"].result}@/${google_sql_database.fwl.name}?host=${local.socket}"
      readers = ["app"]
    }
  }
  secret_readers = merge([
    for key, secret in local.secrets : {
      for reader in secret.readers : "${key}/${reader}" => { secret = key, reader = reader }
    }
  ]...)
}

resource "google_secret_manager_secret" "this" {
  for_each = local.secrets

  project   = var.project_id
  secret_id = "fwl-${each.key}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "this" {
  for_each = local.secrets

  secret      = google_secret_manager_secret.this[each.key].id
  secret_data = each.value.value
}

resource "google_secret_manager_secret_iam_member" "this" {
  for_each = local.secret_readers

  project   = var.project_id
  secret_id = google_secret_manager_secret.this[each.value.secret].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.this[each.value.reader].member
}

# --------------------------------------------------------------------------- setup

# Installs or upgrades pgSTAC and makes the logins. See stac/setup_db.py.
resource "google_cloud_run_v2_job" "setup" {
  project             = var.project_id
  name                = "fwl-setup"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.this["setup"].email
      timeout         = "900s"
      max_retries     = 0

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [local.connection]
        }
      }

      containers {
        image   = "${local.images}/fwl-stac:${var.image_tag}"
        command = ["python", "setup_db.py"]

        dynamic "env" {
          for_each = {
            PGHOST     = local.socket
            PGUSER     = google_sql_user.admin.name
            PGDATABASE = google_sql_database.fwl.name
          }
          content {
            name  = env.key
            value = env.value
          }
        }

        dynamic "env" {
          for_each = {
            PGPASSWORD    = "db-admin-password"
            APP_PASSWORD  = "db-app-password"
            STAC_PASSWORD = "db-stac-password"
          }
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = google_secret_manager_secret.this[env.value].secret_id
                version = "latest"
              }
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

  depends_on = [
    google_project_iam_member.sql_client,
    google_secret_manager_secret_iam_member.this,
    google_secret_manager_secret_version.this,
  ]
}

# The STAC API won't start without pgSTAC, so the setup job runs before it, and again
# for each new image. Needs gcloud, signed in, where Terraform runs.
resource "terraform_data" "setup" {
  triggers_replace = [
    google_cloud_run_v2_job.setup.template[0].template[0].containers[0].image,
    [for version in google_secret_manager_secret_version.this : version.name],
  ]

  provisioner "local-exec" {
    command = "gcloud run jobs execute ${google_cloud_run_v2_job.setup.name} --project=${var.project_id} --region=${var.region} --wait"
  }
}
