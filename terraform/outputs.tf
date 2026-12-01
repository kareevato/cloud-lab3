output "api_url" {
  value = aws_api_gateway_stage.v1.invoke_url
}

output "ingest_url" {
  value = "${aws_api_gateway_stage.v1.invoke_url}/ingest"
}

output "api_key_command" {
  value = "aws ssm get-parameter --name ${aws_ssm_parameter.api_key.name} --with-decryption --query Parameter.Value --output text"
}

output "queue_url" {
  value = aws_sqs_queue.measurements.url
}

output "dlq_url" {
  value = aws_sqs_queue.dlq.url
}

output "raw_table" {
  value = aws_dynamodb_table.raw.name
}

output "camera_bucket" {
  value = aws_s3_bucket.camera.bucket
}

output "db_endpoint" {
  value = aws_db_instance.postgres.address
}

output "function_names" {
  value = { for k, f in aws_lambda_function.fn : k => f.function_name }
}
