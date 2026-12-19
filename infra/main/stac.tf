# The STAC API: stac-fastapi over pgSTAC. Read only.

resource "google_cloud_run_v2_service" "stac" {
  project             = var.project_id
  name                = "fwl-stac"
  location            = var.region
  deletion_protection = false

  # Skips the allUsers binding, which an organization policy on sharing would refuse.
  invoker_iam_disabled = var.public

  template {
    service_account                  = google_service_account.this["stac"].email
    max_instance_request_concurrency = 40
    timeout                          = "60s"

    # The shared instance has a limited number of connections, so this stays small:
    # at most DB_MAX_CONN_SIZE for each instance.
    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [local.connection]
      }
    }

    containers {
      image = "${local.images}/fwl-stac:${var.image_tag}"

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      dynamic "env" {
        for_each = {
          # It goes into a URL, so the socket's path has to be encoded.
          PGHOST             = urlencode(local.socket)
          PGPORT             = "5432"
          PGUSER             = "fwl_stac"
          PGDATABASE         = google_sql_database.fwl.name
          DB_MAX_CONN_SIZE   = "4"
          ENABLED_EXTENSIONS = "query,sort,fields,filter,pagination,collection_search"

          STAC_FASTAPI_TITLE       = "Fantasy Water League"
          STAC_FASTAPI_DESCRIPTION = "Games played with New Mexico water monitoring sites, as GeoParquet and CSV."
          STAC_FASTAPI_LANDING_ID  = "fantasy-water-league"
        }
        content {
          name  = env.key
          value = env.value
        }
      }

      env {
        name = "PGPASSWORD"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.this["db-stac-password"].secret_id
            version = "latest"
          }
        }
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }

      startup_probe {
        http_get {
          path = "/_mgmt/ping"
        }
        period_seconds    = 3
        failure_threshold = 20
      }
    }
  }

  depends_on = [
    terraform_data.setup,
    google_project_iam_member.sql_client,
    google_secret_manager_secret_iam_member.this,
  ]
}
