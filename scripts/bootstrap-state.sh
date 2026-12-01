#!/usr/bin/env bash
set -euo pipefail
REGION="${AWS_REGION:-eu-north-1}"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
BUCKET="cloud-lab3-tfstate-${ACCOUNT}"

if ! aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION" \
    --create-bucket-configuration LocationConstraint="$REGION" >/dev/null
  aws s3api put-bucket-versioning --bucket "$BUCKET" --versioning-configuration Status=Enabled
  aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  echo "Створено бакет $BUCKET"
fi

cat > "$(dirname "$0")/../terraform/backend.hcl" <<HCL
bucket       = "${BUCKET}"
key          = "cloud-lab3/terraform.tfstate"
region       = "${REGION}"
encrypt      = true
use_lockfile = true
HCL
echo "Готово: terraform -chdir=terraform init -backend-config=backend.hcl"
