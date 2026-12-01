resource "aws_api_gateway_rest_api" "api" {
  name        = "${local.name}-api"
  description = "IoT ingest and history API"

  endpoint_configuration {
    types = ["REGIONAL"]
  }
}

resource "aws_api_gateway_model" "measurement" {
  rest_api_id  = aws_api_gateway_rest_api.api.id
  name         = "Measurement"
  content_type = "application/json"
  schema = jsonencode({
    "$schema"            = "http://json-schema.org/draft-04/schema#"
    type                 = "object"
    required             = ["sensor_id", "sensor_type", "value", "unit", "location", "measured_at"]
    additionalProperties = false
    properties = {
      sensor_id   = { type = "string", pattern = "^[A-Za-z0-9_.-]{1,64}$" }
      sensor_type = { type = "string", enum = ["temperature", "humidity", "illuminance", "camera"] }
      value       = { type = "number" }
      unit        = { type = "string", minLength = 1, maxLength = 16 }
      location = {
        type                 = "object"
        required             = ["lat", "lon"]
        additionalProperties = false
        properties = {
          lat = { type = "number", minimum = -90, maximum = 90 }
          lon = { type = "number", minimum = -180, maximum = 180 }
        }
      }
      measured_at = {
        type    = "string"
        pattern = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,9})?(Z|\\+00:00)$"
      }
      object_key = { type = "string", pattern = "^camera/", maxLength = 256 }
    }
  })
}

resource "aws_api_gateway_request_validator" "body" {
  rest_api_id           = aws_api_gateway_rest_api.api.id
  name                  = "body"
  validate_request_body = true
}

resource "aws_api_gateway_request_validator" "params" {
  rest_api_id                 = aws_api_gateway_rest_api.api.id
  name                        = "params"
  validate_request_parameters = true
}

resource "aws_api_gateway_gateway_response" "bad_body" {
  rest_api_id   = aws_api_gateway_rest_api.api.id
  response_type = "BAD_REQUEST_BODY"
  status_code   = "400"
  response_templates = {
    "application/json" = "{\"message\": $context.error.messageString, \"errors\": \"$context.error.validationErrorString\"}"
  }
}

resource "aws_api_gateway_resource" "ingest" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  parent_id   = aws_api_gateway_rest_api.api.root_resource_id
  path_part   = "ingest"
}

resource "aws_api_gateway_method" "ingest" {
  rest_api_id          = aws_api_gateway_rest_api.api.id
  resource_id          = aws_api_gateway_resource.ingest.id
  http_method          = "POST"
  authorization        = "NONE"
  api_key_required     = true
  request_validator_id = aws_api_gateway_request_validator.body.id
  request_models       = { "application/json" = aws_api_gateway_model.measurement.name }
}

resource "aws_api_gateway_integration" "ingest" {
  rest_api_id             = aws_api_gateway_rest_api.api.id
  resource_id             = aws_api_gateway_resource.ingest.id
  http_method             = aws_api_gateway_method.ingest.http_method
  type                    = "AWS"
  integration_http_method = "POST"
  uri                     = "arn:aws:apigateway:${var.aws_region}:sqs:path/${local.account_id}/${aws_sqs_queue.measurements.name}"
  credentials             = aws_iam_role.apigw_sqs.arn
  passthrough_behavior    = "NEVER"

  request_parameters = {
    "integration.request.header.Content-Type" = "'application/x-www-form-urlencoded'"
  }

  request_templates = {
    "application/json" = join("&", [
      "Action=SendMessage",
      "MessageBody=$util.urlEncode($input.body)",
      "MessageAttribute.1.Name=sensor_type",
      "MessageAttribute.1.Value.DataType=String",
      "MessageAttribute.1.Value.StringValue=$util.urlEncode($input.path('$.sensor_type'))",
    ])
  }
}

resource "aws_api_gateway_method_response" "ingest_202" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  resource_id = aws_api_gateway_resource.ingest.id
  http_method = aws_api_gateway_method.ingest.http_method
  status_code = "202"
}

resource "aws_api_gateway_method_response" "ingest_500" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  resource_id = aws_api_gateway_resource.ingest.id
  http_method = aws_api_gateway_method.ingest.http_method
  status_code = "500"
}

resource "aws_api_gateway_integration_response" "ingest_202" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  resource_id = aws_api_gateway_resource.ingest.id
  http_method = aws_api_gateway_method.ingest.http_method
  status_code = aws_api_gateway_method_response.ingest_202.status_code

  response_templates = {
    "application/json" = "{\"message_id\": \"$input.path('$.SendMessageResponse.SendMessageResult.MessageId')\"}"
  }

  depends_on = [aws_api_gateway_integration.ingest]
}

resource "aws_api_gateway_integration_response" "ingest_500" {
  rest_api_id       = aws_api_gateway_rest_api.api.id
  resource_id       = aws_api_gateway_resource.ingest.id
  http_method       = aws_api_gateway_method.ingest.http_method
  status_code       = aws_api_gateway_method_response.ingest_500.status_code
  selection_pattern = "[45]\\d{2}"

  response_templates = {
    "application/json" = "{\"message\": \"queue error\"}"
  }

  depends_on = [aws_api_gateway_integration.ingest]
}

resource "aws_api_gateway_resource" "uploads" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  parent_id   = aws_api_gateway_rest_api.api.root_resource_id
  path_part   = "uploads"
}

resource "aws_api_gateway_method" "uploads" {
  rest_api_id      = aws_api_gateway_rest_api.api.id
  resource_id      = aws_api_gateway_resource.uploads.id
  http_method      = "POST"
  authorization    = "NONE"
  api_key_required = true
}

resource "aws_api_gateway_integration" "uploads" {
  rest_api_id             = aws_api_gateway_rest_api.api.id
  resource_id             = aws_api_gateway_resource.uploads.id
  http_method             = aws_api_gateway_method.uploads.http_method
  type                    = "AWS_PROXY"
  integration_http_method = "POST"
  uri                     = aws_lambda_function.fn["upload-url"].invoke_arn
}

resource "aws_api_gateway_resource" "sensors" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  parent_id   = aws_api_gateway_rest_api.api.root_resource_id
  path_part   = "sensors"
}

resource "aws_api_gateway_resource" "sensor" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  parent_id   = aws_api_gateway_resource.sensors.id
  path_part   = "{sensor_id}"
}

resource "aws_api_gateway_resource" "history" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  parent_id   = aws_api_gateway_resource.sensor.id
  path_part   = "history"
}

resource "aws_api_gateway_method" "history" {
  rest_api_id          = aws_api_gateway_rest_api.api.id
  resource_id          = aws_api_gateway_resource.history.id
  http_method          = "GET"
  authorization        = "NONE"
  api_key_required     = true
  request_validator_id = aws_api_gateway_request_validator.params.id

  request_parameters = {
    "method.request.path.sensor_id"     = true
    "method.request.querystring.from"   = false
    "method.request.querystring.to"     = false
    "method.request.querystring.limit"  = false
    "method.request.querystring.source" = false
  }
}

resource "aws_api_gateway_integration" "history" {
  rest_api_id             = aws_api_gateway_rest_api.api.id
  resource_id             = aws_api_gateway_resource.history.id
  http_method             = aws_api_gateway_method.history.http_method
  type                    = "AWS_PROXY"
  integration_http_method = "POST"
  uri                     = aws_lambda_function.fn["history"].invoke_arn
}

resource "aws_lambda_permission" "api" {
  for_each      = toset(["upload-url", "history"])
  statement_id  = "AllowApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn[each.key].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.api.execution_arn}/*/*"
}

resource "aws_api_gateway_deployment" "api" {
  rest_api_id = aws_api_gateway_rest_api.api.id

  triggers = {
    redeploy = sha1(jsonencode([
      aws_api_gateway_model.measurement.schema,
      aws_api_gateway_gateway_response.bad_body.response_templates,
      aws_api_gateway_method.ingest.id,
      aws_api_gateway_integration.ingest.request_templates,
      aws_api_gateway_integration_response.ingest_202.response_templates,
      aws_api_gateway_integration_response.ingest_500.response_templates,
      aws_api_gateway_method.uploads.id,
      aws_api_gateway_integration.uploads.uri,
      aws_api_gateway_method.history.request_parameters,
      aws_api_gateway_integration.history.uri,
    ]))
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_api_gateway_stage" "v1" {
  rest_api_id   = aws_api_gateway_rest_api.api.id
  deployment_id = aws_api_gateway_deployment.api.id
  stage_name    = "v1"
}

resource "aws_api_gateway_method_settings" "all" {
  rest_api_id = aws_api_gateway_rest_api.api.id
  stage_name  = aws_api_gateway_stage.v1.stage_name
  method_path = "*/*"

  settings {
    metrics_enabled        = true
    throttling_rate_limit  = 100
    throttling_burst_limit = 200
  }
}

resource "aws_api_gateway_api_key" "emulator" {
  name  = "${local.name}-emulator"
  value = random_password.api_key.result
}

resource "aws_api_gateway_usage_plan" "emulator" {
  name = "${local.name}-emulator"

  api_stages {
    api_id = aws_api_gateway_rest_api.api.id
    stage  = aws_api_gateway_stage.v1.stage_name
  }

  throttle_settings {
    rate_limit  = 100
    burst_limit = 200
  }

  quota_settings {
    limit  = 500000
    period = "MONTH"
  }
}

resource "aws_api_gateway_usage_plan_key" "emulator" {
  key_id        = aws_api_gateway_api_key.emulator.id
  key_type      = "API_KEY"
  usage_plan_id = aws_api_gateway_usage_plan.emulator.id
}
