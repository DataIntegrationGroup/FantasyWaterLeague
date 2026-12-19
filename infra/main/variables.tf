variable "project_id" {
  type        = string
  description = "GCP project that holds the dataservices Cloud SQL instance."
}

variable "region" {
  type        = string
  description = "Same region as the dataservices instance, so nothing crosses regions."
  default     = "us-west4"
}

variable "sql_instance" {
  type        = string
  description = "The shared Cloud SQL instance. Terraform reads it and never changes it."
  default     = "dataservices"
}

variable "image_tag" {
  type        = string
  description = "Tag of the fwl-stac and fwl-api images to run, pushed beforehand."
}

variable "public" {
  type        = bool
  description = "Let anyone read the STAC API and the game files. Otherwise only people and services granted access can."
  default     = false
}
