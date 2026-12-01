#!/usr/bin/env bash
LAB3_TF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/../terraform" && pwd)"
tf_out() { terraform -chdir="$LAB3_TF_DIR" output -raw "$1"; }
export AWS_REGION="${AWS_REGION:-eu-north-1}"
export API_URL="$(tf_out api_url)"
export API_KEY="$(eval "$(tf_out api_key_command)")"
export QUEUE_URL="$(tf_out queue_url)"
export DLQ_URL="$(tf_out dlq_url)"
export RAW_TABLE="$(tf_out raw_table)"
export BUCKET="$(tf_out camera_bucket)"
echo "API_URL=$API_URL"
