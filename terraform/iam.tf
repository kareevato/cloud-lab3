data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "fn" {
  for_each           = local.functions
  name               = "${local.name}-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy_attachment" "vpc" {
  for_each   = { for k, f in local.functions : k => f if f.vpc }
  role       = aws_iam_role.fn[each.key].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}

data "aws_iam_policy_document" "fn" {
  for_each = local.functions

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fn[each.key].arn}:*"]
  }

  dynamic "statement" {
    for_each = each.key == "ingest" ? [1] : []
    content {
      sid       = "SendToQueue"
      actions   = ["sqs:SendMessage"]
      resources = [aws_sqs_queue.measurements.arn]
    }
  }

  dynamic "statement" {
    for_each = contains(["ingest", "upload-url", "history"], each.key) ? [1] : []
    content {
      sid       = "ReadApiKey"
      actions   = ["ssm:GetParameter"]
      resources = [aws_ssm_parameter.api_key.arn]
    }
  }

  dynamic "statement" {
    for_each = each.key == "processor" ? [1] : []
    content {
      sid       = "ConsumeQueue"
      actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
      resources = [aws_sqs_queue.measurements.arn]
    }
  }

  dynamic "statement" {
    for_each = each.key == "processor" ? [1] : []
    content {
      sid       = "WriteRaw"
      actions   = ["dynamodb:PutItem"]
      resources = [aws_dynamodb_table.raw.arn]
    }
  }

  dynamic "statement" {
    for_each = each.value.vpc ? [1] : []
    content {
      sid       = "ReadDbPassword"
      actions   = ["ssm:GetParameter"]
      resources = [aws_ssm_parameter.db_password.arn]
    }
  }

  dynamic "statement" {
    for_each = each.key == "history" ? [1] : []
    content {
      sid       = "ReadRaw"
      actions   = ["dynamodb:Query"]
      resources = [aws_dynamodb_table.raw.arn]
    }
  }

  dynamic "statement" {
    for_each = each.key == "upload-url" ? [1] : []
    content {
      sid       = "PresignPut"
      actions   = ["s3:PutObject"]
      resources = ["${aws_s3_bucket.camera.arn}/images/*"]
    }
  }

  dynamic "statement" {
    for_each = contains(["processor", "history"], each.key) ? [1] : []
    content {
      sid       = "ReadSnapshots"
      actions   = ["s3:GetObject"]
      resources = ["${aws_s3_bucket.camera.arn}/images/*"]
    }
  }
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.functions
  name     = "permissions"
  role     = aws_iam_role.fn[each.key].id
  policy   = data.aws_iam_policy_document.fn[each.key].json
}
