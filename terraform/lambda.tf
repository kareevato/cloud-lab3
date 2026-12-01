locals {
  dist = "${path.module}/../functions/dist"

  db_env = {
    DB_HOST             = aws_db_instance.postgres.address
    DB_PORT             = tostring(aws_db_instance.postgres.port)
    DB_NAME             = aws_db_instance.postgres.db_name
    DB_USER             = aws_db_instance.postgres.username
    DB_PASSWORD         = random_password.db.result
    NODE_EXTRA_CA_CERTS = "/var/runtime/ca-cert.pem"
  }

  functions = {
    processor = {
      timeout = 10
      vpc     = true
      env = merge(local.db_env, {
        RAW_TABLE = aws_dynamodb_table.raw.name
        BUCKET    = aws_s3_bucket.camera.bucket
      })
    }
    history = {
      timeout = 10
      vpc     = true
      env = merge(local.db_env, {
        RAW_TABLE    = aws_dynamodb_table.raw.name
        BUCKET       = aws_s3_bucket.camera.bucket
        READ_URL_TTL = tostring(var.read_url_ttl)
      })
    }
    upload-url = {
      timeout = 5
      vpc     = false
      env = {
        BUCKET         = aws_s3_bucket.camera.bucket
        UPLOAD_URL_TTL = tostring(var.upload_url_ttl)
      }
    }
    db-query = {
      timeout = 10
      vpc     = true
      env     = local.db_env
    }
  }
}

data "archive_file" "fn" {
  for_each    = local.functions
  type        = "zip"
  source_dir  = "${local.dist}/${each.key}"
  output_path = "${path.module}/build/${each.key}.zip"
}

resource "aws_cloudwatch_log_group" "fn" {
  for_each          = local.functions
  name              = "/aws/lambda/${local.name}-${each.key}"
  retention_in_days = var.log_retention_days
}

resource "aws_lambda_function" "fn" {
  for_each         = local.functions
  function_name    = "${local.name}-${each.key}"
  role             = aws_iam_role.fn[each.key].arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.fn[each.key].output_path
  source_code_hash = data.archive_file.fn[each.key].output_base64sha256
  memory_size      = 256
  timeout          = each.value.timeout

  environment {
    variables = each.value.env
  }

  dynamic "vpc_config" {
    for_each = each.value.vpc ? [1] : []
    content {
      subnet_ids         = aws_subnet.private[*].id
      security_group_ids = [aws_security_group.lambda.id]
    }
  }

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.fn[each.key].name
  }

  depends_on = [aws_iam_role_policy.fn, aws_iam_role_policy_attachment.vpc]
}

resource "aws_lambda_event_source_mapping" "processor" {
  event_source_arn                   = aws_sqs_queue.measurements.arn
  function_name                      = aws_lambda_function.fn["processor"].arn
  batch_size                         = 10
  maximum_batching_window_in_seconds = 1
  function_response_types            = ["ReportBatchItemFailures"]

  scaling_config {
    maximum_concurrency = var.processor_max_concurrency
  }
}
