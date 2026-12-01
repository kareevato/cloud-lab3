variable "aws_region" {
  type    = string
  default = "eu-north-1"
}

variable "project" {
  type    = string
  default = "cloud-lab3"
}

variable "max_receive_count" {
  type    = number
  default = 3
}

variable "processor_max_concurrency" {
  type    = number
  default = 3
}

variable "log_retention_days" {
  type    = number
  default = 7
}

variable "upload_url_ttl" {
  type    = number
  default = 300
}

variable "read_url_ttl" {
  type    = number
  default = 600
}
