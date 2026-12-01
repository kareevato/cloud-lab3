resource "random_password" "api_key" {
  length  = 40
  special = false
}

resource "aws_ssm_parameter" "api_key" {
  name  = "/${local.name}/api-key"
  type  = "SecureString"
  value = random_password.api_key.result
}

resource "random_password" "db" {
  length           = 32
  special          = true
  override_special = "-_"
}

resource "aws_ssm_parameter" "db_password" {
  name  = "/${local.name}/db-password"
  type  = "SecureString"
  value = random_password.db.result
}
