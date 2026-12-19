output "stac_url" {
  value = google_cloud_run_v2_service.stac.uri
}

output "games_bucket" {
  value = google_storage_bucket.games.name
}
